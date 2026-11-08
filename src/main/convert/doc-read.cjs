'use strict';
// Reads a Word 97-2003 document (.doc, the binary format in an OLE2 "compound file") into the common document model: its text, in paragraphs, with tables, and its details. Fonts, bold and italic, pictures and the rest of
// the formatting live in structures that are not read here: the text is what is converted. A .doc file that is really RTF (WordPad, LibreOffice, Leaf's own) is read as RTF, with its formatting, and one that is an HTML or Word 2003 XML
// page is read as text from its markup.
const { emptyDoc, trimRuns, hasContent } = require('./docmodel.cjs');
const { readRtf } = require('./rtf-read.cjs');
const xml = require('./xml.cjs');

class DocError extends Error { constructor(message) { super(message); this.name = 'DocError'; } }
const FREESECT = 0xffffffff, ENDOFCHAIN = 0xfffffffe;
const SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

// The streams of an OLE2 compound file: Map(name -> Buffer).
function readCompound(buffer) {
  if (buffer.length < 512 || !buffer.subarray(0, 8).equals(SIGNATURE)) throw new DocError('This is not a Word 97-2003 document.');
  const sectorShift = buffer.readUInt16LE(30), miniShift = buffer.readUInt16LE(32), sectorSize = 1 << sectorShift, miniSize = 1 << miniShift;
  if (sectorShift < 7 || sectorShift > 16) throw new DocError('The document is damaged (sector size).');
  if (miniShift < 1 || miniShift > sectorShift) throw new DocError('The document is damaged (small sector size).');
  const fatCount = buffer.readUInt32LE(44), dirStart = buffer.readUInt32LE(48), miniCutoff = buffer.readUInt32LE(56), miniFatStart = buffer.readUInt32LE(60), miniFatCount = buffer.readUInt32LE(64), difatStart = buffer.readUInt32LE(68), difatCount = buffer.readUInt32LE(72);
  // Nothing in a compound file is bigger than the file: a sector is used by one chain once, so no chain has more sectors than the file has. A damaged file whose chains run in a circle (or that lists one sector many times) is
  // refused at once instead of being followed for millions of turns and piled up in memory.
  const sectorCount = Math.ceil(buffer.length / sectorSize);
  const LOOP = 'The document is damaged (its sectors run in a circle).';
  const sectorAt = index => (index + 1) * sectorSize;
  const sector = index => { const start = sectorAt(index); if (index > 0xfffffffa || start + sectorSize > buffer.length + sectorSize) throw new DocError('The document is damaged (a sector is missing).'); return buffer.subarray(start, Math.min(start + sectorSize, buffer.length)); };
  const difat = [];
  for (let i = 0; i < 109; i++) { const v = buffer.readUInt32LE(76 + i * 4); if (v !== FREESECT) difat.push(v); }
  let next = difatStart; const difatSeen = new Set(), wanted = Math.min(fatCount, sectorCount);
  for (let i = 0; i < difatCount && difat.length < wanted && next !== ENDOFCHAIN && next !== FREESECT; i++) {
    const s = sector(next);
    if (difatSeen.has(next)) throw new DocError(LOOP);
    difatSeen.add(next);
    for (let k = 0; k < sectorSize / 4 - 1; k++) { const v = s.readUInt32LE(k * 4); if (v !== FREESECT) difat.push(v); }
    next = s.readUInt32LE(sectorSize - 4);
  }
  // The FAT, as bytes (4 per sector number); a sector listed twice is read once; a sector that is cut short leaves free entries.
  const fatSectors = [...new Set(difat)].slice(0, wanted);
  const fat = Buffer.alloc(fatSectors.length * sectorSize, 0xff), fatLength = fat.length >> 2;
  fatSectors.forEach((index, k) => { sector(index).copy(fat, k * sectorSize); });
  // A chain of sectors as one buffer. `stamp[sector] === round` means "already followed in this chain".
  const stamp = new Int32Array(sectorCount + 1); let round = 0;
  const chain = (start, limit = Infinity) => {
    const parts = []; let at = start; round++;
    while (at !== ENDOFCHAIN && at !== FREESECT && at < fatLength) {
      const s = sector(at);
      if (stamp[at] === round) throw new DocError(LOOP);
      stamp[at] = round; parts.push(s);
      if (parts.length * sectorSize >= limit) break;
      at = fat.readUInt32LE(at * 4);
    }
    return Buffer.concat(parts);
  };
  // All the streams together may not be much more than the file itself (a damaged directory can point many streams at the same sectors).
  let handedOut = 0; const budget = buffer.length * 3 + (16 << 20);
  const spend = bytes => { handedOut += bytes; if (handedOut > budget) throw new DocError('The document is damaged (its streams overlap).'); };
  const dirData = chain(dirStart); spend(dirData.length);
  const entries = [];
  for (let at = 0; at + 128 <= dirData.length; at += 128) {
    const nameLength = dirData.readUInt16LE(at + 64), type = dirData[at + 66];
    if (type === 0) continue;
    entries.push({ name: dirData.toString('utf16le', at, at + Math.max(0, Math.min(nameLength, 64) - 2)), type, start: dirData.readUInt32LE(at + 116), size: Number(dirData.readBigUInt64LE(at + 120) & 0xffffffffn) });
  }
  const root = entries.find(entry => entry.type === 5);
  let miniStream = null, miniFat = null;
  const loadMini = () => {
    if (miniStream) return;
    if (root) spend(Math.min(root.size, buffer.length));
    miniStream = root ? chain(root.start, root.size).subarray(0, root.size) : Buffer.alloc(0);
    miniFat = chain(miniFatStart, miniFatCount * sectorSize);
  };
  const miniFatLength = () => miniFat.length >> 2;
  const streams = new Map();
  for (const entry of entries) {
    if (entry.type !== 2 || streams.has(entry.name)) continue;
    spend(Math.min(entry.size, buffer.length));
    if (entry.size < miniCutoff) {
      loadMini();
      const parts = [], seen = new Set(); let at = entry.start, got = 0;
      while (at !== ENDOFCHAIN && at !== FREESECT && at < miniFatLength() && got < entry.size) {
        if (seen.has(at)) throw new DocError(LOOP);
        seen.add(at); parts.push(miniStream.subarray(at * miniSize, (at + 1) * miniSize)); got += miniSize;
        at = miniFat.readUInt32LE(at * 4);
      }
      streams.set(entry.name, Buffer.concat(parts).subarray(0, entry.size));
    } else streams.set(entry.name, chain(entry.start, entry.size).subarray(0, entry.size));
  }
  return streams;
}

// What the main document of a Word 97-2003 file is made of, read from the FIB and the piece table (CLX) of the table stream: its text (paragraph ends are character 13, cell and row ends character 7), and where each piece of text
// lies in the WordDocument stream (the paragraph properties are found by those positions).
function wordPieces(streams) {
  const word = streams.get('WordDocument');
  if (!word || word.length < 0x1a8) throw new DocError('This is not a Word 97-2003 document (it has no text stream).');
  if (word.readUInt16LE(0) !== 0xa5ec) throw new DocError('This is not a Word 97-2003 document.');
  const nFib = word.readUInt16LE(2), flags = word.readUInt16LE(10);
  if (nFib < 0x00c1) throw new DocError('This is a Word 6 / Word 95 document, which cannot be read here. Open it in Word and save it as .docx.');
  if (flags & 0x0100) throw new DocError('This Word document is password protected.');
  const table = streams.get((flags & 0x0200) ? '1Table' : '0Table');
  if (!table) throw new DocError('The document is damaged (its table stream is missing).');
  const csw = word.readUInt16LE(32), fibRgLwOffset = 32 + 2 + csw * 2 + 2, ccpText = word.readInt32LE(fibRgLwOffset + 12);
  const cslw = word.readUInt16LE(32 + 2 + csw * 2), blobOffset = fibRgLwOffset + cslw * 4 + 2;
  const fcClx = word.readUInt32LE(blobOffset + 33 * 8), lcbClx = word.readUInt32LE(blobOffset + 33 * 8 + 4);
  if (!lcbClx || fcClx + lcbClx > table.length) throw new DocError('The document is damaged (no piece table).');
  let at = fcClx; const end = fcClx + lcbClx;
  while (at < end && table[at] === 0x01) at += 3 + table.readUInt16LE(at + 1);
  if (table[at] !== 0x02) throw new DocError('The document is damaged (piece table).');
  const plcLength = table.readUInt32LE(at + 1), plcStart = at + 5, pieceCount = Math.floor((plcLength - 4) / 12);
  if (plcStart + plcLength > table.length) throw new DocError('The document is damaged (piece table).');
  const cps = []; for (let i = 0; i <= pieceCount; i++) cps.push(table.readUInt32LE(plcStart + i * 4));
  let out = '';
  const pieces = [];
  for (let i = 0; i < pieceCount; i++) {
    const count = cps[i + 1] - cps[i];
    if (count <= 0) continue;
    const pcd = plcStart + (pieceCount + 1) * 4 + i * 8, fcRaw = table.readUInt32LE(pcd + 2), compressed = (fcRaw & 0x40000000) !== 0, fc = compressed ? (fcRaw & 0x3fffffff) >>> 1 : fcRaw;
    const piece = compressed ? new TextDecoder('windows-1252').decode(word.subarray(fc, fc + count)) : word.toString('utf16le', fc, fc + count * 2);
    pieces.push({ offset: out.length, length: piece.length, fc, compressed });
    out += piece;
    if (out.length > 200_000_000) throw new DocError('This document is too big to be converted.');
  }
  return { text: out.slice(0, Math.max(0, ccpText) || out.length), word, table, blobOffset, pieces, extra: streams.get('Data') || null };
}
// The text of the main document, as the characters it is made of.
const wordText = streams => wordPieces(streams).text;

// The look of a paragraph's properties that matters for tables: the sprms of a PAPX (a list of 2-byte codes, each with an operand whose size follows from the top three bits of the code; 6 means "the first byte is the size", except
// for the table definition 0xd608, whose operand starts with a 2-byte size): in a table (0x2416), ends a row (0x2417), how deep tables are nested (0x6649).
const SPRM_SIZE = [1, 1, 2, 4, 2, 2, 0, 3];
function paragraphFlags(data) {
  const flags = { inTable: false, rowEnd: false, depth: 0 };
  let at = 0;
  while (at + 2 <= data.length) {
    const code = data.readUInt16LE(at), kind = code >> 13; at += 2;
    let size = SPRM_SIZE[kind];
    if (kind === 6) {
      if (code === 0xd608 && at + 2 <= data.length) size = data.readUInt16LE(at) + 1;
      else if (at < data.length && !(code === 0xc615 && data[at] === 255)) size = data[at] + 1;
      else break;
    }
    if (at + size > data.length) break;
    if (code === 0x2416) flags.inTable = data[at] === 1; else if (code === 0x2417) flags.rowEnd = data[at] === 1; else if (code === 0x6649) flags.depth = data.readUInt32LE(at); else if (code === 0x6646) flags.huge = data.readUInt32LE(at);
    at += size;
  }
  return flags;
}

// Which paragraph marks are in a table and which of those end a row. The text alone cannot tell a cell mark from a row mark (both are character 7); the paragraph properties can. They are kept in pages of 512 bytes (FKPs) of the
// WordDocument stream, found through the PlcBtePapx of the table stream; every paragraph has an entry with the range of file positions it covers. Result: a byte per character of the text, 1 for a mark outside any table, 2 a cell
// mark, 3 a row mark, 4 a paragraph mark inside a cell, 5 a mark inside a table that lies in a cell (it is read as a paragraph mark of the cell); other characters 0. null when anything does not add up (the caller then guesses).
function paragraphMarks(parsed) {
  const { text, word, table, blobOffset, pieces, extra } = parsed;
  const fcPlc = word.readUInt32LE(blobOffset + 13 * 8), lcbPlc = word.readUInt32LE(blobOffset + 13 * 8 + 4);
  if (lcbPlc < 12 || fcPlc + lcbPlc > table.length) return null;
  const pages = Math.floor((lcbPlc - 4) / 8), runs = [];
  for (let k = 0; k < pages; k++) {
    const page = (table.readUInt32LE(fcPlc + (pages + 1) * 4 + k * 4) & 0x3fffff) * 512;
    if (page + 512 > word.length) return null;
    const crun = word[page + 511];
    if ((crun + 1) * 4 + crun * 13 > 511) return null;
    for (let j = 0; j < crun; j++) {
      const where = word[page + (crun + 1) * 4 + j * 13] * 2;
      let flags = { inTable: false, rowEnd: false, depth: 0 };
      if (where) {
        const cb = word[page + where], header = cb ? 1 : 2, size = cb ? cb * 2 - 1 : word[page + where + 1] * 2;
        if (where + header + size > 512) return null;
        if (size >= 2) flags = paragraphFlags(word.subarray(page + where + header + 2, page + where + header + size));
        // A paragraph with too many properties for the page keeps them in the Data stream (2-byte size, then the properties); this one only points there. The row mark of a wide table is such a paragraph.
        if (flags.huge !== undefined) {
          if (!extra || flags.huge + 2 > extra.length || flags.huge + 2 + extra.readUInt16LE(flags.huge) > extra.length) return null;
          flags = paragraphFlags(extra.subarray(flags.huge + 2, flags.huge + 2 + extra.readUInt16LE(flags.huge)));
        }
      }
      runs.push({ start: word.readUInt32LE(page + j * 4), end: word.readUInt32LE(page + j * 4 + 4), ...flags });
    }
  }
  const marks = new Uint8Array(text.length);
  let piece = 0, cells = 0, rowEnds = 0;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code !== 7 && code !== 13) continue;
    while (piece < pieces.length && at >= pieces[piece].offset + pieces[piece].length) piece++;
    if (piece >= pieces.length) return null;
    const p = pieces[piece], fc = p.fc + (at - p.offset) * (p.compressed ? 1 : 2);
    let low = 0, high = runs.length - 1, found = null;
    while (low <= high) { const mid = (low + high) >> 1; if (runs[mid].end <= fc) low = mid + 1; else if (runs[mid].start > fc) high = mid - 1; else { found = runs[mid]; break; } }
    if (!found) return null;
    if (!found.inTable && !found.depth) marks[at] = 1;
    else if (found.depth > 1) marks[at] = 5;
    else if (found.rowEnd) { marks[at] = 3; rowEnds++; }
    else if (code === 7) { marks[at] = 2; cells++; }
    else marks[at] = 4;
  }
  return cells && !rowEnds ? null : marks;
}

// The rows of a table when only the cell marks are known (a text without the paragraph properties). Every cell ends with a mark and so does every row, right after its last cell: a row mark looks like an empty cell, and an empty
// cell looks like a row mark. Of the ways to cut the cells into rows (each row ending in an empty one), the one whose rows have the most alike number of cells wins, since a table is mostly a grid; a row of merged cells comes
// out with fewer cells. items: [{ blocks }] in order, the last one being the mark that ends the last row.
function cutRows(items) {
  const empty = items.map(item => item.blocks.length === 0);
  if (!empty[empty.length - 1]) { items = [...items, { blocks: [] }]; empty.push(true); }
  const total = items.length, MAX_CELLS = 70;
  // The cheapest way to cut all the cells into rows of about k cells: the price of a row is how far its number of cells is from k. cost[n] is the price of the first n cells cut into whole rows, from[n] where the last row begins.
  const parse = k => {
    const cost = new Float64Array(total + 1).fill(Infinity), from = new Int32Array(total + 1);
    cost[0] = 0;
    for (let s = 0; s < total; s++) {
      if (cost[s] === Infinity) continue;
      for (let e = s + 1; e < total && e - s <= MAX_CELLS; e++) if (empty[e]) { const c = cost[s] + Math.abs(e - s - k); if (c < cost[e + 1]) { cost[e + 1] = c; from[e + 1] = s; } }
    }
    return { cost: cost[total], from };
  };
  // The width of a row is one of the places of the first empty cells. Small tables try every one of them. For a big table (the work grows with its size times the number of candidates) the one that fits the most rows one after the other wins.
  const candidates = [];
  for (let e = 1; e < total - 1 && e <= MAX_CELLS; e++) if (empty[e]) candidates.push(e);
  const rowsInARow = k => { let at = 0, rows = 0; while (at + k < total && empty[at + k] && rows < 500) { at += k + 1; rows++; } return rows; };
  let width = 0, best = Infinity;
  for (const k of candidates) {
    const price = total <= 20000 ? parse(k).cost : -rowsInARow(k);
    if (price < best) { best = price; width = k; }
  }
  const rows = [];
  if (width) {
    const { cost, from } = parse(width);
    if (cost < Infinity) { for (let at = total; at > 0; at = from[at]) rows.push(items.slice(from[at], at - 1)); return rows.reverse(); }
  }
  // No row can be told from the rest: every empty cell that follows a cell ends a row.
  let row = [];
  for (const item of items) { if (item.blocks.length === 0 && row.length) { rows.push(row); row = []; } else row.push(item); }
  if (row.length) rows.push(row);
  return rows;
}

// Characters to paragraphs: fields (code between character 19 and 20, result between 20 and 21) keep only the result; cells and rows become tables. `marks` (see paragraphMarks) says which marks are in a table and which end a
// row; without it the rows are worked out from the cell marks alone.
function documentFromText(raw, marks) {
  const doc = emptyDoc();
  const blocks = [];
  const para = line => { const runs = trimRuns([{ text: line.replace(/\s+/g, ' ') }]); return hasContent(runs) ? { t: 'para', runs } : null; };
  // With marks: the row being filled (row) and the finished rows (rows). Without: every cell so far (items), cut into rows when the table ends.
  let line = '', inCell = [], row = [], rows = [], items = [];
  const closeTable = () => {
    if (row.length) { rows.push(row); row = []; }
    if (rows.length) { blocks.push({ t: 'table', rows }); rows = []; }
    if (items.length) { const cut = cutRows(items); if (cut.length) blocks.push({ t: 'table', rows: cut }); items = []; }
    if (inCell.length) { blocks.push(...inCell); inCell = []; }
  };
  const paragraphMark = mark => {
    const block = para(line); line = '';
    if (mark === 4 || mark === 5) { if (block) inCell.push(block); return; }
    // Without marks, a paragraph belongs to the table when the cell before it was not empty (a row ends with an empty one) or when the cell has more paragraphs already.
    if (!mark && items.length && (inCell.length || items[items.length - 1].blocks.length)) { if (block) inCell.push(block); return; }
    closeTable();
    if (block) blocks.push(block);
  };
  const cellMark = mark => {
    if (mark === 3) { line = ''; inCell = []; if (row.length) { rows.push(row); row = []; } return; }
    if (mark === 2 || !mark) {
      const last = para(line), cell = { blocks: [...inCell, ...(last ? [last] : [])] };
      inCell = []; line = '';
      if (mark === 2) row.push(cell); else items.push(cell);
      return;
    }
    paragraphMark(mark);
  };
  let depth = 0; const hide = [];
  for (let at = 0; at < raw.length; at++) {
    let ch = raw[at];
    const code = raw.charCodeAt(at);
    if (code === 19) { depth++; hide[depth] = true; continue; }
    if (code === 20) { if (depth) hide[depth] = false; continue; }
    if (code === 21) { if (depth) depth--; continue; }
    if (depth && hide.slice(1, depth + 1).some(Boolean)) continue;
    if (code === 7) { cellMark(marks ? marks[at] : 0); continue; }
    if (code === 13) { paragraphMark(marks ? marks[at] : 0); continue; }
    // 1, 2, 5, 8: picture, note number, comment mark, drawing anchor; 31: optional hyphen. 11 and 12 are line and page breaks, 30 a hyphen that does not break, 160 a space that does not break.
    if (code === 1 || code === 2 || code === 5 || code === 8 || code === 31) continue;
    if (code === 11 || code === 12) ch = '\n'; else if (code === 30) ch = String.fromCharCode(0x2011); else if (code === 160) ch = ' ';
    line += ch;
  }
  closeTable();
  const tail = para(line); if (tail) blocks.push(tail);
  // Split long text into sections of about 60 paragraphs? No headings are known, so: one section per 400 blocks keeps the files of an EPUB small.
  const SECTION = 400;
  for (let i = 0; i < blocks.length; i += SECTION) doc.sections.push({ id: 's' + doc.sections.length, title: '', blocks: blocks.slice(i, i + SECTION) });
  if (doc.sections.length > 1) doc.sections.forEach((section, index) => { section.title = 'Part ' + (index + 1); });
  return doc;
}

// Details from the SummaryInformation stream (title, author).
function summary(streams) {
  const out = { title: '', author: '' };
  const data = streams.get('\u0005SummaryInformation');
  if (!data || data.length < 48) return out;
  try {
    const sectionOffset = data.readUInt32LE(44), count = data.readUInt32LE(sectionOffset + 4);
    for (let i = 0; i < Math.min(count, 40); i++) {
      const id = data.readUInt32LE(sectionOffset + 8 + i * 8), offset = sectionOffset + data.readUInt32LE(sectionOffset + 12 + i * 8);
      if (id !== 2 && id !== 4) continue;
      const type = data.readUInt16LE(offset), length = data.readUInt32LE(offset + 4);
      let value = '';
      if (type === 0x1e) value = data.toString('latin1', offset + 8, offset + 8 + Math.max(0, length - 1)); else if (type === 0x1f) value = data.toString('utf16le', offset + 8, offset + 8 + Math.max(0, length * 2 - 2));
      value = value.replace(/\u0000[\s\S]*$/, '').trim();
      if (id === 2) out.title = value; else out.author = value;
    }
  } catch { return out; }
  return out;
}

// ---- a .doc that is really a web page or Word 2003 XML (what the "Export to Word" button of a web site makes)
// The text of such a file: a byte order mark decides first (UTF-8, UTF-16), then the charset the file names for itself (xml declaration or meta tag), then UTF-8 when the bytes are valid UTF-8, else Windows-1252, which is what
// these pages usually are when they say nothing.
function decodeMarkup(buffer) {
  let from = 0, label = '';
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) { from = 3; label = 'utf-8'; }
  else if (buffer[0] === 0xff && buffer[1] === 0xfe) { from = 2; label = 'utf-16le'; }
  else if (buffer[0] === 0xfe && buffer[1] === 0xff) { from = 2; label = 'utf-16be'; }
  const body = buffer.subarray(from);
  if (!label) { const head = body.subarray(0, 2048).toString('latin1'), named = /<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head) || /<meta[^>]*?charset\s*=\s*["']?([\w.:-]+)/i.exec(head); label = named ? named[1].toLowerCase() : ''; }
  if (label && label !== 'utf-8' && label !== 'utf8') { try { return new TextDecoder(label).decode(body); } catch { /* a charset name that is not known here: the guess below */ } }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(body); } catch { return new TextDecoder('windows-1252').decode(body); }
}
const MARKUP_START = /^\s*(<\?xml|<\?mso|<!DOCTYPE html|<!--|<(html|head|body|meta|table|div|p|span|h[1-6]|ul|ol|w:wordDocument)\b)/i;
const SKIPPED = /^(script|style|head|title|meta|link|xml|object|svg|noscript|template)$/;
const inlineText = node => (node.type === 'text' ? node.text : node.type !== 'element' || SKIPPED.test(node.name) ? '' : node.name === 'br' ? ' ' : (node.children || []).map(inlineText).join(''));
const squeeze = text => text.replace(/\s+/g, ' ').trim();

// A web page: every block element with text of its own is a paragraph, and so is text that stands between or outside blocks (up to a <br>).
function readHtml(text) {
  const tree = xml.parse(text, { html: true });
  const body = xml.findFirst(tree, node => node.name === 'body') || tree;
  const doc = emptyDoc(), blocks = [];
  const hasBlock = node => !!xml.findFirst(node, n => xml.BLOCKS.has(n.name));
  const walk = node => {
    let loose = '';
    const flush = () => { const line = squeeze(loose); loose = ''; if (line) blocks.push({ t: 'para', runs: [{ text: line }] }); };
    for (const child of node.children || []) {
      if (child.type === 'text') { loose += child.text; continue; }
      if (child.type !== 'element' || SKIPPED.test(child.name)) continue;
      if (child.name === 'br') { flush(); continue; }
      const container = hasBlock(child);
      if (!container && !xml.BLOCKS.has(child.name)) { loose += inlineText(child); continue; }
      flush();
      if (container) walk(child); else { const line = squeeze(inlineText(child)); if (line) blocks.push({ t: 'para', runs: [{ text: line }] }); }
    }
    flush();
  };
  walk(body);
  if (!blocks.length) throw new DocError('This document has no text that could be read.');
  doc.sections.push({ id: 's0', title: '', blocks });
  return doc;
}

// Word 2003 XML (<w:wordDocument>), or a Word "flat" package (<pkg:package>): the text is in w:t elements of w:p paragraphs, w:tbl tables; headings by their style name.
function readWordXml(tree) {
  const name = node => xml.localName(node.name);
  const elements = (node, wanted) => (node.children || []).filter(child => child.type === 'element' && name(child) === wanted);
  const textOfNode = node => { let out = ''; for (const child of node.children || []) { if (child.type !== 'element') continue; const n = name(child); if (n === 't') out += xml.textOf(child); else if (n === 'tab') out += '\t'; else if (n === 'br' || n === 'cr') out += ' '; else if (n !== 'p') out += textOfNode(child); } return out; };
  const paragraph = p => {
    const text = squeeze(textOfNode(p));
    if (!text) return null;
    const style = xml.findFirst(p, n => name(n) === 'pStyle'), heading = style ? /^heading\s*([1-6])$/i.exec(String(xml.attr(style, 'val') || '')) : null;
    return heading ? { t: 'heading', level: Number(heading[1]), runs: [{ text }] } : { t: 'para', runs: [{ text }] };
  };
  const blocksOf = node => {
    const out = [];
    for (const child of node.children || []) {
      if (child.type !== 'element') continue;
      const n = name(child);
      if (n === 'p') { const block = paragraph(child); if (block) out.push(block); }
      else if (n === 'tbl') { const rows = elements(child, 'tr').map(tr => elements(tr, 'tc').map(tc => ({ blocks: blocksOf(tc) }))).filter(cells => cells.length); if (rows.length) out.push({ t: 'table', rows }); }
      else out.push(...blocksOf(child));
    }
    return out;
  };
  const doc = emptyDoc(), body = xml.findFirst(tree, n => name(n) === 'body') || tree, blocks = blocksOf(body);
  if (!blocks.length) throw new DocError('This document has no text that could be read.');
  const title = xml.findFirst(tree, n => n.name === 'o:Title'), author = xml.findFirst(tree, n => n.name === 'o:Author');
  if (title) doc.meta.title = squeeze(xml.textOf(title)); if (author) doc.meta.authors = squeeze(xml.textOf(author)) ? [squeeze(xml.textOf(author))] : [];
  doc.sections.push({ id: 's0', title: '', blocks });
  return doc;
}

function readDoc(buffer) {
  const mark = buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf ? 3 : 0;
  if (/^\s*\{\\rtf/.test(buffer.subarray(mark, mark + 64).toString('latin1'))) return readRtf(mark ? buffer.subarray(mark) : buffer);
  if (MARKUP_START.test(decodeMarkup(buffer.subarray(0, 1200)).slice(0, 300))) {
    const text = decodeMarkup(buffer);
    // Word 2003 XML: the root element says so (the page may begin with xml declarations and comments); the cheap look comes first because a web page is parsed once, as a web page.
    if (/<(w:wordDocument|pkg:package)\b/.test(text.slice(0, 20000))) {
      const tree = xml.parse(text), root = tree.children.find(child => child.type === 'element');
      if (root && (root.name === 'w:wordDocument' || root.name === 'pkg:package')) return readWordXml(tree);
    }
    return readHtml(text);
  }
  const streams = readCompound(buffer);
  const parsed = wordPieces(streams);
  // The paragraph properties are only needed to tell the rows of a table apart; a text without cell marks does not need them. Should they not add up, the rows are worked out from the text alone.
  let marks = null;
  if (parsed.text.includes(String.fromCharCode(7))) { try { marks = paragraphMarks(parsed); } catch { marks = null; } }
  const doc = documentFromText(parsed.text, marks);
  if (!doc.sections.length) throw new DocError('This Word document has no text.');
  const details = summary(streams);
  doc.meta.title = details.title; doc.meta.authors = details.author ? [details.author] : [];
  return doc;
}

module.exports = { readDoc, readCompound, wordText, wordPieces, paragraphMarks, documentFromText, DocError };
