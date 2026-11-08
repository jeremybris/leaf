'use strict';
// Writes a MOBI (the Kindle's older "MOBI 6" format, in a Palm database) from the common document model: the text as the HTML dialect MOBI 6 reads (headings, paragraphs, bold, italic, underline, lists, tables, links, pictures by record number),
// split into 4096-byte records that are compressed PalmDOC-style, the pictures (JPEG, PNG, GIF) as records of their own, a contents page whose links point into the text by byte offset (filepos), a Kindle "guide" that names it,
// and the book's details in an EXTH block (author, publisher, description, language, cover). This is a plain MOBI 6 file: it opens in Kindle apps, Calibre and Leaf; it has no KF8 part, no fonts and no layout beyond what MOBI 6 knows.
const crypto = require('node:crypto');
const xml = require('./xml.cjs');
const { sniffImage, runsText } = require('./docmodel.cjs');

const RECORD = 4096;
const e = xml.escapeText, a = xml.escapeAttr;
const EMBEDDABLE = new Set(['image/jpeg', 'image/png', 'image/gif']);

// PalmDOC compression of one block (at most 4096 bytes): back references of 3 to 10 bytes within 2047 bytes, a space followed by a letter as one byte, and runs of bytes that have no short code (1-8 and 128-255) as counted literals.
function compressPalmDoc(block) {
  const out = [], n = block.length, heads = new Map();
  let i = 0;
  const key = at => (block[at] << 16) | (block[at + 1] << 8) | block[at + 2];
  const remember = at => { if (at + 2 < n) { const k = key(at); let list = heads.get(k); if (!list) { list = []; heads.set(k, list); } list.push(at); if (list.length > 24) list.shift(); } };
  let literal = [];
  const flush = () => { while (literal.length) { const part = literal.splice(0, 8); out.push(part.length, ...part); } };
  while (i < n) {
    let bestLength = 0, bestAt = -1;
    if (i + 2 < n) {
      const list = heads.get(key(i));
      if (list) for (let k = list.length - 1; k >= 0; k--) {
        const at = list[k]; if (i - at > 2047) break;
        let length = 0; while (length < 10 && i + length < n && block[at + length] === block[i + length]) length++;
        if (length > bestLength) { bestLength = length; bestAt = at; if (length === 10) break; }
      }
    }
    if (bestLength >= 3) {
      flush();
      const code = 0x8000 | (((i - bestAt) << 3) & 0x3ff8) | (bestLength - 3);
      out.push(code >> 8, code & 0xff);
      for (let k = 0; k < bestLength; k++) remember(i + k);
      i += bestLength; continue;
    }
    const ch = block[i];
    if (ch === 0x20 && i + 1 < n && block[i + 1] >= 0x40 && block[i + 1] <= 0x7f) { flush(); out.push(block[i + 1] ^ 0x80); remember(i); remember(i + 1); i += 2; continue; }
    if (ch === 0 || (ch >= 9 && ch <= 0x7f)) { flush(); out.push(ch); remember(i); i++; continue; }
    literal.push(ch); remember(i); i++;
    if (literal.length === 8) flush();
  }
  flush();
  return Buffer.from(out);
}

// ---- HTML
function runHtml(run, ctx) {
  if (run.br) return '<br/>';
  if (run.image) { const n = ctx.imageNumber(run.image.key); return n ? '<img recindex="' + String(n).padStart(5, '0') + '" alt="' + a(run.image.alt || '') + '"/>' : ''; }
  if (run.text === undefined) return '';
  let out = e(run.text);
  if (run.code) out = '<tt>' + out + '</tt>';
  if (run.sub) out = '<sub>' + out + '</sub>';
  if (run.sup) out = '<sup>' + out + '</sup>';
  if (run.s) out = '<strike>' + out + '</strike>';
  if (run.u) out = '<u>' + out + '</u>';
  if (run.i) out = '<i>' + out + '</i>';
  if (run.b) out = '<b>' + out + '</b>';
  if (run.href) out = '<a href="' + a(run.href) + '">' + out + '</a>';
  return out;
}
const runsHtml = (runs, ctx) => runs.map(run => runHtml(run, ctx)).join('');
const alignAttr = align => (align === 'center' || align === 'right' || align === 'justify' ? ' align="' + (align === 'justify' ? 'justify' : align) + '"' : '');

// Chunks of text and anchors (so that the offsets of the anchors can be found when the pieces are put together): { text } | { anchor: id } | { text, links: true } (a link whose filepos is filled in later).
function blockChunks(block, ctx, out) {
  switch (block.t) {
    case 'heading': { const level = Math.min(6, Math.max(1, block.level || 1)), id = ctx.headingAnchor(block); if (id) out.push({ anchor: id }); out.push({ text: '<h' + level + alignAttr(block.align) + '>' + runsHtml(block.runs, ctx) + '</h' + level + '>' }); break; }
    case 'para': out.push({ text: '<p' + alignAttr(block.align) + (block.indent ? ' height="1em"' : '') + '>' + (block.code ? '<tt>' : '') + runsHtml(block.runs, ctx) + (block.code ? '</tt>' : '') + '</p>' }); break;
    case 'list': {
      out.push({ text: block.ordered ? '<ol>' : '<ul>' });
      for (const item of block.items) {
        out.push({ text: '<li>' });
        const [first, ...rest] = item.blocks;
        if (first && first.t === 'para') out.push({ text: runsHtml(first.runs, ctx) }); else if (first) blockChunks(first, ctx, out);
        for (const block2 of rest) blockChunks(block2, ctx, out);
        out.push({ text: '</li>' });
      }
      out.push({ text: block.ordered ? '</ol>' : '</ul>' }); break;
    }
    case 'quote': out.push({ text: '<blockquote>' }); for (const inner of block.blocks) blockChunks(inner, ctx, out); out.push({ text: '</blockquote>' }); break;
    case 'table':
      out.push({ text: '<table border="1">' });
      for (const row of block.rows) { out.push({ text: '<tr>' }); for (const cell of row) { out.push({ text: '<' + (cell.header ? 'th' : 'td') + (cell.colspan > 1 ? ' colspan="' + cell.colspan + '"' : '') + '>' }); for (const inner of cell.blocks) blockChunks(inner, ctx, out); out.push({ text: '</' + (cell.header ? 'th' : 'td') + '>' }); } out.push({ text: '</tr>' }); }
      out.push({ text: '</table>' }); break;
    case 'image': { const n = ctx.imageNumber(block.key); if (n) out.push({ text: '<p align="center"><img recindex="' + String(n).padStart(5, '0') + '" alt="' + a(block.alt || '') + '"/></p>' }); break; }
    case 'rule': out.push({ text: '<hr/>' }); break;
    case 'pagebreak': out.push({ text: '<mbp:pagebreak/>' }); break;
    default: break;
  }
}

const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32BE(value >>> 0, 0); return b; };
const exthRecord = (type, data) => { const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'); return Buffer.concat([u32(type), u32(8 + body.length), body]); };

function writeMobi(doc) {
  // pictures (only the kinds MOBI 6 holds)
  const images = [], imageIndex = new Map();
  const imageNumber = key => {
    if (!key) return 0;
    if (imageIndex.has(key)) return imageIndex.get(key);
    const resource = doc.resources.get(key), info = resource && resource.data ? sniffImage(resource.data) : null;
    let number = 0;
    if (info && EMBEDDABLE.has(info.type) && resource.data.length > 0 && resource.data.length < 4 * 1024 * 1024 * 16) { images.push(resource.data); number = images.length; }
    imageIndex.set(key, number);
    return number;
  };
  let anchorCounter = 0;
  const anchorsOfHeadings = new Map();
  const ctx = { imageNumber, headingAnchor: block => { const id = 'a' + (++anchorCounter); anchorsOfHeadings.set(block, id); return id; } };
  const coverNumber = doc.cover ? imageNumber(doc.cover) : 0;

  // the contents entries: [{ title, level, anchor }] and the body
  const body = [], sectionAnchor = [], blockAnchors = new Set();
  doc.sections.forEach((section, index) => {
    body.push({ text: '<mbp:pagebreak/>' });
    const id = 'a' + (++anchorCounter); sectionAnchor[index] = id; body.push({ anchor: id });
    for (const block of section.blocks) {
      if (block.id) { const key = 'b' + index + ':' + block.id; body.push({ anchor: key }); blockAnchors.add(key); }
      blockChunks(block, ctx, body);
    }
  });
  const entries = [];
  if (doc.toc && doc.toc.length) {
    for (const entry of doc.toc) {
      if (sectionAnchor[entry.section] === undefined || !entry.title) continue;
      const key = 'b' + entry.section + ':' + entry.anchor;
      entries.push({ title: entry.title, level: entry.level || 1, anchor: entry.anchor && blockAnchors.has(key) ? key : sectionAnchor[entry.section] });
    }
  }
  if (!entries.length) {
    for (const [index, section] of doc.sections.entries()) {
      const headings = section.blocks.filter(block => block.t === 'heading' && block.level <= 2 && anchorsOfHeadings.has(block));
      if (headings.length) for (const block of headings) entries.push({ title: runsText(block.runs).replace(/\s+/g, ' ').trim(), level: block.level, anchor: anchorsOfHeadings.get(block) });
      else if (section.title) entries.push({ title: section.title, level: 1, anchor: sectionAnchor[index] });
    }
  }
  const title = doc.meta.title || 'Untitled';
  const head = [], contents = [];
  head.push({ text: '<html><head><guide>' });
  const tocAnchor = 'toc', startAnchor = sectionAnchor.length ? sectionAnchor[0] : null;
  if (entries.length) head.push({ text: '<reference type="toc" title="Contents" filepos=0000000000 />', link: tocAnchor });
  if (startAnchor) head.push({ text: '<reference type="text" title="Beginning" filepos=0000000000 />', link: startAnchor });
  head.push({ text: '</guide></head><body>' });
  if (coverNumber) head.push({ text: '<p align="center"><img recindex="' + String(coverNumber).padStart(5, '0') + '" alt="Cover"/></p>' });
  head.push({ text: '<h1 align="center">' + e(title) + '</h1>' + ((doc.meta.authors || []).length ? '<p align="center">' + e(doc.meta.authors.join(', ')) + '</p>' : '') });
  if (entries.length) {
    contents.push({ text: '<mbp:pagebreak/>' }, { anchor: tocAnchor }, { text: '<h2>Contents</h2>' });
    for (const entry of entries) contents.push({ text: '<p>' + '&#160;&#160;&#160;'.repeat(Math.max(0, entry.level - 1)) + '<a filepos=0000000000>' + e(entry.title) + '</a></p>', link: entry.anchor });
  }
  const chunks = [...head, ...contents, ...body, { text: '</body></html>' }];
  // offsets of the anchors, then the links filled in
  const offsets = new Map(); let at = 0;
  for (const chunk of chunks) { if (chunk.anchor !== undefined) offsets.set(chunk.anchor, at); else { chunk.bytes = Buffer.from(chunk.text, 'utf8'); at += chunk.bytes.length; } }
  const parts = chunks.filter(chunk => chunk.bytes).map(chunk => {
    if (!chunk.link) return chunk.bytes;
    const offset = offsets.get(chunk.link) || 0;
    return Buffer.from(chunk.bytes.toString('utf8').replace('filepos=0000000000', 'filepos=' + String(offset).padStart(10, '0')), 'utf8');
  });
  const text = Buffer.concat(parts);

  // text records: 4096 bytes each, compressed, each followed by the bytes of a character that runs over into the next record and one byte that says how many
  const textRecords = [];
  for (let start = 0; start < text.length; start += RECORD) {
    const block = text.subarray(start, Math.min(text.length, start + RECORD));
    let lead = block.length - 1; while (lead >= 0 && (block[lead] & 0xc0) === 0x80) lead--;
    let overlap = Buffer.alloc(0);
    if (lead >= 0 && block[lead] >= 0xc0) { const need = block[lead] >= 0xf0 ? 4 : block[lead] >= 0xe0 ? 3 : 2, have = block.length - lead; if (have < need) overlap = text.subarray(start + block.length, start + block.length + (need - have)); }
    textRecords.push(Buffer.concat([compressPalmDoc(block), overlap, Buffer.from([overlap.length])]));
  }
  if (!textRecords.length) textRecords.push(Buffer.concat([compressPalmDoc(Buffer.from(' ')), Buffer.from([0])]));

  // record 0
  const uid = crypto.randomBytes(4).readUInt32BE(0);
  const exth = [];
  for (const author of doc.meta.authors || []) exth.push(exthRecord(100, author));
  if (doc.meta.publisher) exth.push(exthRecord(101, doc.meta.publisher));
  if (doc.meta.description) exth.push(exthRecord(103, doc.meta.description.slice(0, 2000)));
  if (doc.meta.date) exth.push(exthRecord(106, doc.meta.date));
  exth.push(exthRecord(108, 'Leaf Book Library'), exthRecord(501, 'EBOK'), exthRecord(503, title), exthRecord(204, u32(201)), exthRecord(205, u32(2)), exthRecord(206, u32(9)), exthRecord(207, u32(0)));
  if (doc.meta.language) exth.push(exthRecord(524, doc.meta.language));
  if (coverNumber) exth.push(exthRecord(201, u32(coverNumber - 1)), exthRecord(202, u32(coverNumber - 1)));
  const exthBody = Buffer.concat(exth), exthLength = 12 + exthBody.length, exthPad = (4 - (exthLength % 4)) % 4;
  const exthBlock = Buffer.concat([Buffer.from('EXTH'), u32(exthLength), u32(exth.length), exthBody, Buffer.alloc(exthPad)]);
  const firstImage = images.length ? textRecords.length + 1 : 0xffffffff, flisIndex = 1 + textRecords.length + images.length, fcisIndex = flisIndex + 1;
  const header = Buffer.alloc(0xf8);
  header.writeUInt16BE(2, 0x00); header.writeUInt32BE(text.length, 0x04); header.writeUInt16BE(textRecords.length, 0x08); header.writeUInt16BE(RECORD, 0x0a);
  header.write('MOBI', 0x10, 'latin1'); header.writeUInt32BE(232, 0x14); header.writeUInt32BE(2, 0x18); header.writeUInt32BE(65001, 0x1c); header.writeUInt32BE(uid, 0x20); header.writeUInt32BE(6, 0x24);
  for (let o = 0x28; o < 0x50; o += 4) header.writeUInt32BE(0xffffffff, o);
  header.writeUInt32BE(1 + textRecords.length, 0x50);
  const nameOffset = 0xf8 + exthBlock.length; header.writeUInt32BE(nameOffset, 0x54); header.writeUInt32BE(Buffer.byteLength(title), 0x58);
  header.writeUInt32BE(0x409, 0x5c); header.writeUInt32BE(0x409, 0x60); header.writeUInt32BE(0x409, 0x64); header.writeUInt32BE(6, 0x68); header.writeUInt32BE(firstImage, 0x6c);
  header.writeUInt32BE(0x40, 0x80);
  header.writeUInt32BE(0xffffffff, 0xa4); header.writeUInt32BE(0xffffffff, 0xa8);
  header.writeUInt16BE(1, 0xc0); header.writeUInt16BE(textRecords.length + images.length, 0xc2); header.writeUInt32BE(1, 0xc4);
  header.writeUInt32BE(fcisIndex, 0xc8); header.writeUInt32BE(1, 0xcc); header.writeUInt32BE(flisIndex, 0xd0); header.writeUInt32BE(1, 0xd4);
  header.writeUInt32BE(0xffffffff, 0xe0); header.writeUInt32BE(0xffffffff, 0xec); header.writeUInt32BE(1, 0xf0);
  header.writeUInt32BE(0xffffffff, 0xf4);
  const nameBytes = Buffer.from(title, 'utf8');
  const record0 = Buffer.concat([header, exthBlock, nameBytes, Buffer.alloc(8 + ((4 - ((nameBytes.length + 8) % 4)) % 4))]);
  const flis = Buffer.from('464c4953' + '00000008' + '0041' + '000000000000' + 'ffffffff' + '0001' + '0003' + '00000003' + '00000001' + 'ffffffff', 'hex');
  const fcis = Buffer.concat([Buffer.from('46434953' + '00000014' + '00000010' + '00000001' + '00000000', 'hex'), u32(text.length), Buffer.from('00000000' + '00000020' + '00000008' + '0001' + '0001' + '00000000', 'hex')]);
  const records = [record0, ...textRecords, ...images, flis, fcis, Buffer.from([0xe9, 0x8e, 0x0d, 0x0a])];

  // the Palm database
  const pdbName = title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 27) || 'Book';
  const list = Buffer.alloc(records.length * 8);
  let offset = 78 + list.length + 2;
  records.forEach((record, index) => { list.writeUInt32BE(offset, index * 8); list.writeUInt8(0, index * 8 + 4); list.writeUIntBE(2 * index, index * 8 + 5, 3); offset += record.length; });
  const pdb = Buffer.alloc(78); pdb.write(pdbName, 0, 'latin1');
  const now = Math.floor(Date.now() / 1000) + 2082844800;
  pdb.writeUInt32BE(now, 36); pdb.writeUInt32BE(now, 40); pdb.write('BOOK', 60, 'latin1'); pdb.write('MOBI', 64, 'latin1'); pdb.writeUInt32BE(2 * records.length - 1, 68); pdb.writeUInt16BE(records.length, 76);
  return Buffer.concat([pdb, list, Buffer.alloc(2), ...records]);
}

module.exports = { writeMobi, compressPalmDoc };
