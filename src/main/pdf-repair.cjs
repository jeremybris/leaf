'use strict';
// Repairs the cross-reference table of a damaged PDF in memory, so the reader can open it page by page.
//
// A PDF ends with a table giving the byte offset of every object, and a "startxref" pointer to that table.
// Some writers get the pointer or the offsets wrong. A reader that notices has to rebuild the table by reading
// the whole file front to back, which for a large scanned book means hundreds of megabytes through the
// renderer before the first page appears (and, in the app, a byte range far too large to hand over at once).
//
// This module checks the table once when a book is opened. A wrong pointer to an intact table is corrected in
// the bytes served to the reader; a broken table is replaced by one built from a single pass over the file,
// appended after the file's real end. The file on disk is never changed, and a rebuilt table is kept on disk
// under the app's data folder so the pass is not repeated.
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const PROBE = 64, TAIL = 2048, TABLE_LIMIT = 16 * 1024 * 1024, SEARCH_WINDOW = 64 * 1024 * 1024, SCAN_CHUNK = 8 * 1024 * 1024, OVERLAP = 64, MAX_OBJECTS = 2000000;
const OBJECT_HEADER = /(\d{1,10})\s+(\d{1,5})\s+obj\b/g;

async function readAt(handle, offset, length) {
  const buffer = Buffer.alloc(Math.max(0, length));
  if (!buffer.length) return buffer;
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
  return bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead);
}

// The balanced "<< ... >>" dictionary that starts at `from` in `text`, or null.
function dictionaryAt(text, from) {
  const start = text.indexOf('<<', from);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '<' && text[i + 1] === '<') { depth++; i++; }
    else if (text[i] === '>' && text[i + 1] === '>') { depth--; i++; if (depth === 0) return text.slice(start, i + 1); }
  }
  return null;
}
const reference = (dict, key) => { const match = new RegExp('/' + key + '\\s+(\\d+)\\s+(\\d+)\\s+R').exec(dict || ''); return match ? { number: Number(match[1]), generation: Number(match[2]) } : null; };
const rawValue = (dict, key) => { const match = new RegExp('/' + key + '\\s*(\\[[^\\]]*\\]|\\([^)]*\\)|<[^<>]*>|[^\\s/>]+)').exec(dict || ''); return match ? match[1] : null; };

// Parses a classic table at `offset`: {sections:[{start, entries:[{offset, generation, free}]}], trailer, end} or null.
async function parseTable(handle, size, offset) {
  const text = (await readAt(handle, offset, Math.min(size - offset, TABLE_LIMIT))).toString('latin1');
  const head = /^\s*xref\s+/.exec(text);
  if (!head) return null;
  let position = head[0].length;
  const sections = [];
  for (;;) {
    const section = /^(\d+)\s+(\d+)\s*/.exec(text.slice(position, position + 40));
    if (!section) break;
    position += section[0].length;
    const start = Number(section[1]), count = Number(section[2]), entries = [];
    for (let i = 0; i < count; i++) {
      const entry = /^\s*(\d{1,10})\s+(\d{1,5})\s+([nf])\s*/.exec(text.slice(position, position + 24));
      if (!entry) return null;
      position += entry[0].length;
      entries.push({ offset: Number(entry[1]), generation: Number(entry[2]), free: entry[3] === 'f' });
    }
    sections.push({ start, entries });
    if (position >= text.length) return null;
  }
  const trailerAt = text.indexOf('trailer', position);
  if (!sections.length || trailerAt < 0) return null;
  return { sections, trailer: dictionaryAt(text, trailerAt) || '', end: offset + position };
}
function tableEntry(table, number) {
  for (const section of table.sections) if (number >= section.start && number < section.start + section.entries.length) return section.entries[number - section.start];
  return null;
}
async function objectAt(handle, size, offset, number) {
  if (!Number.isInteger(offset) || offset < 0 || offset >= size) return false;
  const text = (await readAt(handle, offset, Math.min(PROBE, size - offset))).toString('latin1');
  const match = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(text);
  return Boolean(match) && (number === undefined || Number(match[1]) === number);
}
// A table is trusted when the objects it points at (the catalog and a few others) really start where it says.
async function tableIsSound(handle, size, table) {
  const root = reference(table.trailer, 'Root');
  const checks = [];
  if (root) { const entry = tableEntry(table, root.number); if (!entry || entry.free) return false; checks.push({ number: root.number, offset: entry.offset }); }
  const used = [];
  for (const section of table.sections) section.entries.forEach((entry, index) => { if (!entry.free && entry.offset > 0) used.push({ number: section.start + index, offset: entry.offset }); });
  if (!used.length) return false;
  for (const fraction of [0.1, 0.5, 0.9]) checks.push(used[Math.min(used.length - 1, Math.floor(used.length * fraction))]);
  for (const check of checks) if (!(await objectAt(handle, size, check.offset, check.number))) return false;
  return true;
}

// Reads the pointer at the end of the file: {claimed, tailOffset, tail, digitsAt, digits} or null.
async function readPointer(handle, size) {
  const tailOffset = Math.max(0, size - TAIL), tail = await readAt(handle, tailOffset, size - tailOffset), text = tail.toString('latin1');
  const keyword = text.lastIndexOf('startxref');
  if (keyword < 0) return null;
  const pointer = /^startxref\s+(\d+)/.exec(text.slice(keyword));
  if (!pointer) return null;
  return { claimed: Number(pointer[1]), tailOffset, tail, digitsAt: keyword + pointer[0].length - pointer[1].length, digits: pointer[1].length };
}

// The last classic table in the final part of the file, by its "xref" keyword: its offset, or -1.
async function findLastTable(handle, size) {
  const windowLength = Math.min(size, SEARCH_WINDOW), window = await readAt(handle, size - windowLength, windowLength), text = window.toString('latin1'), base = size - windowLength;
  let found = -1;
  for (const match of text.matchAll(/(?:^|[\r\n])xref[\r\n\s]/g)) found = base + match.index + (/[\r\n]/.test(match[0][0]) ? 1 : 0);
  return found;
}

// One pass over the file collecting object headers and the last trailer dictionary.
// Returns {objects: Map(number -> {offset, generation}), trailer, objectStreams} or null.
async function scanObjects(handle, size) {
  const objects = new Map();
  let trailer = '', carry = '', objectStreams = false;
  for (let position = 0; position < size; position += SCAN_CHUNK) {
    const chunk = (await readAt(handle, position, Math.min(SCAN_CHUNK, size - position))).toString('latin1');
    const text = carry + chunk, base = position - carry.length;
    for (const match of text.matchAll(OBJECT_HEADER)) {
      const before = match.index > 0 ? text[match.index - 1] : '\n';
      if (before !== '\n' && before !== '\r' && before !== ' ' && before !== '>') continue;
      if (match.index + match[0].length > text.length - OVERLAP && position + SCAN_CHUNK < size) continue; // completed in the next chunk
      objects.set(Number(match[1]), { offset: base + match.index, generation: Number(match[2]) });
    }
    if (/\/Type\s*\/ObjStm\b/.test(text) || /\/Type\s*\/XRef\b/.test(text)) objectStreams = true;
    let at = text.lastIndexOf('trailer');
    if (at >= 0) { const dict = dictionaryAt(text, at); if (dict) trailer = dict; }
    carry = text.slice(-OVERLAP);
  }
  return { objects, trailer, objectStreams };
}

// Builds the bytes appended after the file: a fresh table for every object found, and a trailer.
function buildTail(size, scan) {
  const numbers = [...scan.objects.keys()];
  if (!numbers.length) return null;
  const highest = Math.max(...numbers);
  if (highest > MAX_OBJECTS) return null;
  let root = reference(scan.trailer, 'Root');
  if (!root) return null;
  const lines = ['xref', '0 ' + (highest + 1)];
  for (let number = 0; number <= highest; number++) {
    const object = scan.objects.get(number);
    lines.push(object ? String(object.offset).padStart(10, '0') + ' ' + String(object.generation).padStart(5, '0') + ' n ' : '0000000000 65535 f ');
  }
  const info = reference(scan.trailer, 'Info'), id = rawValue(scan.trailer, 'ID');
  const trailer = '<< /Size ' + (highest + 1) + ' /Root ' + root.number + ' ' + root.generation + ' R' + (info ? ' /Info ' + info.number + ' ' + info.generation + ' R' : '') + (id && id.startsWith('[') ? ' /ID ' + id : '') + ' >>';
  lines.push('trailer', trailer, 'startxref', String(size + 1), '%%EOF', '');
  return Buffer.from('\n' + lines.join('\n'), 'latin1');
}

function cacheName(filePath, size, mtimeMs) { return crypto.createHash('sha1').update(filePath + '|' + size + '|' + Math.floor(mtimeMs)).digest('hex') + '.xref'; }

// Examines an open PDF. Returns null when the file needs nothing, or a repair:
//   {virtualSize, overlays: [{offset, bytes}], kind: 'pointer' | 'table'}
// `cacheDir` (optional) keeps rebuilt tables between sessions.
async function repairPdf(handle, { path: filePath, size, mtimeMs, cacheDir, log = () => {} }) {
  const pointer = await readPointer(handle, size);
  if (!pointer) return null;
  // 1. The pointer leads to a sound table (or to a cross-reference stream, which is left to the reader): nothing to do.
  if (await objectAt(handle, size, pointer.claimed)) return null;
  const claimedTable = pointer.claimed >= 0 && pointer.claimed < size ? await parseTable(handle, size, pointer.claimed) : null;
  if (claimedTable && await tableIsSound(handle, size, claimedTable)) return null;
  // 2. The pointer is wrong but the last table in the file is sound: correct the pointer.
  const actual = await findLastTable(handle, size);
  if (actual >= 0 && actual !== pointer.claimed) {
    const table = await parseTable(handle, size, actual);
    if (table && await tableIsSound(handle, size, table) && String(actual).length <= pointer.digits) {
      const bytes = Buffer.from(pointer.tail);
      bytes.write(String(actual).padStart(pointer.digits, '0'), pointer.digitsAt, 'latin1');
      log('cross-reference pointer corrected (' + pointer.claimed + ' -> ' + actual + ')');
      return { kind: 'pointer', virtualSize: size, overlays: [{ offset: pointer.tailOffset, bytes }] };
    }
  }
  // 3. The table is broken: rebuild it from the objects in the file (kept on disk for next time).
  const cacheFile = cacheDir ? path.join(cacheDir, cacheName(filePath, size, mtimeMs)) : null;
  let tail = null;
  if (cacheFile && fs.existsSync(cacheFile)) { try { tail = await fsp.readFile(cacheFile); } catch { tail = null; } }
  if (!tail) {
    const started = Date.now(), scan = await scanObjects(handle, size);
    if (scan.objectStreams) { log('cross-reference table is broken and the file uses object streams; leaving the rebuild to the reader'); return null; }
    tail = buildTail(size, scan);
    if (!tail) { log('cross-reference table is broken and could not be rebuilt'); return null; }
    log('cross-reference table rebuilt from ' + scan.objects.size + ' objects in ' + (Date.now() - started) + ' ms');
    if (cacheFile) { try { await fsp.mkdir(cacheDir, { recursive: true }); await fsp.writeFile(cacheFile, tail); } catch {} }
  }
  return { kind: 'table', virtualSize: size + tail.length, overlays: [{ offset: size, bytes: tail }] };
}

// Fills `buffer` (which holds bytes [start, start + buffer.length) of the served file) from the repair's overlays.
function applyRepair(repair, buffer, start) {
  if (!repair) return buffer;
  for (const overlay of repair.overlays) {
    const from = Math.max(start, overlay.offset), to = Math.min(start + buffer.length, overlay.offset + overlay.bytes.length);
    if (to > from) overlay.bytes.copy(buffer, from - start, from - overlay.offset, to - overlay.offset);
  }
  return buffer;
}

module.exports = { repairPdf, applyRepair };
