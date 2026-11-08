'use strict';
// The common shape that the readers (EPUB, DOCX, DOC, RTF) hand to the writers (EPUB, DOCX, RTF-as-DOC, MOBI): a book as sections of blocks, with its details, a cover and its pictures.
//
//   doc = { meta: { title, authors: [], language, identifier, publisher, description, date },
//           cover: 'resource key' | null,
//           sections: [{ id, title, blocks: [Block] }],
//           toc: [{ title, section: index, level: 1.. , anchor?: 'id' }],
//           resources: Map('resource key' -> { type: 'image/png', data: Buffer }),
//           notes: [string] }    (soft problems of the reading, as short plain sentences: "2 chapters could not be read and were left out."; the conversion reports them to the user)
//
//   Block = { t: 'heading', level: 1-6, runs, align? } | { t: 'para', runs, align?, indent?, code? } | { t: 'list', ordered, items: [{ blocks: [Block] }] }
//         | { t: 'quote', blocks: [Block] } | { t: 'table', rows: [[{ blocks: [Block], header?: boolean, colspan?: number }]] } | { t: 'image', key, alt, width?, height? }
//         | { t: 'rule' } | { t: 'pagebreak' }
//   Run   = { text, b?, i?, u?, s?, sup?, sub?, code?, href?, anchor? } | { br: true } | { image: { key, alt, width?, height? } } | { anchor: 'id' }
//
// Pictures are named by a key that is only a name inside the model; the writers give them their own file names.

const emptyDoc = () => ({ meta: { title: '', authors: [], language: '', identifier: '', publisher: '', description: '', date: '' }, cover: null, sections: [], toc: [], resources: new Map(), notes: [] });

const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.avif': 'image/avif' };
const EXTENSIONS = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/bmp': '.bmp', 'image/svg+xml': '.svg', 'image/avif': '.avif' };
const extOf = name => { const m = /\.[A-Za-z0-9]+$/.exec(String(name)); return m ? m[0].toLowerCase() : ''; };
const typeFromName = name => IMAGE_TYPES[extOf(name)] || '';
const extensionForType = type => EXTENSIONS[String(type).toLowerCase()] || '';

// The kind and size of a picture from its first bytes: { type, width, height } or null.
function sniffImage(data) {
  if (!Buffer.isBuffer(data) || data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8) {
    let at = 2;
    while (at + 9 < data.length) {
      if (data[at] !== 0xff) { at++; continue; }
      const marker = data[at + 1];
      if (marker === 0xff) { at++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
      const length = data.readUInt16BE(at + 2);
      if ((marker >= 0xc0 && marker <= 0xcf) && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'image/jpeg', height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7), components: data[at + 9], progressive: marker === 0xc2 };
      }
      at += 2 + length;
    }
    return { type: 'image/jpeg', width: 0, height: 0 };
  }
  if (data.length >= 29 && data.readUInt32BE(0) === 0x89504e47 && data.readUInt32BE(4) === 0x0d0a1a0a) return { type: 'image/png', width: data.readUInt32BE(16), height: data.readUInt32BE(20), bitDepth: data[24], colorType: data[25], interlace: data[28] };
  if (data.toString('latin1', 0, 3) === 'GIF') return { type: 'image/gif', width: data.readUInt16LE(6), height: data.readUInt16LE(8) };
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    const kind = data.toString('latin1', 12, 16);
    if (kind === 'VP8 ' && data.length >= 30) return { type: 'image/webp', width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L' && data.length >= 25) { const b = data.readUInt32LE(21); return { type: 'image/webp', width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X' && data.length >= 30) return { type: 'image/webp', width: (data[24] | (data[25] << 8) | (data[26] << 16)) + 1, height: (data[27] | (data[28] << 8) | (data[29] << 16)) + 1 };
    return { type: 'image/webp', width: 0, height: 0 };
  }
  if (data[0] === 0x42 && data[1] === 0x4d && data.length >= 26) return { type: 'image/bmp', width: Math.abs(data.readInt32LE(18)), height: Math.abs(data.readInt32LE(22)) };
  if (data.toString('latin1', 4, 8) === 'ftyp' && /avif|avis/.test(data.toString('latin1', 8, 16))) return { type: 'image/avif', width: 0, height: 0 };
  return null;
}

// Adjacent runs with the same look are joined; empty runs go.
const FORMAT_KEYS = ['b', 'i', 'u', 's', 'sup', 'sub', 'code', 'href', 'smallCaps'];
function sameLook(a, b) { return FORMAT_KEYS.every(key => (a[key] || false) === (b[key] || false)); }
function normalizeRuns(runs) {
  const out = [];
  for (const run of runs) {
    if (run.text !== undefined) {
      if (run.text === '') continue;
      const last = out[out.length - 1];
      if (last && last.text !== undefined && sameLook(last, run) && !last.anchor && !run.anchor) last.text += run.text; else out.push({ ...run });
    } else out.push(run);
  }
  return out;
}
// Trims the space at the start and at the end of a paragraph's runs.
function trimRuns(runs) {
  const out = normalizeRuns(runs);
  while (out.length && ((out[0].text !== undefined && /^\s*$/.test(out[0].text) && !out[0].anchor) || out[0].br)) out.shift();
  while (out.length && ((out[out.length - 1].text !== undefined && /^\s*$/.test(out[out.length - 1].text) && !out[out.length - 1].anchor) || out[out.length - 1].br)) out.pop();
  if (out.length && out[0].text !== undefined) out[0] = { ...out[0], text: out[0].text.replace(/^\s+/, '') };
  if (out.length && out[out.length - 1].text !== undefined) out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text.replace(/\s+$/, '') };
  return out;
}
const runsText = runs => runs.map(run => (run.text !== undefined ? run.text : run.br ? '\n' : '')).join('');
const hasContent = runs => runs.some(run => (run.text !== undefined && run.text.trim() !== '') || run.image || run.br);

// All the text of some blocks, one paragraph per line (used by tests and by the plain-text fallbacks).
function blocksText(blocks, out = []) {
  for (const block of blocks) {
    if (block.t === 'heading' || block.t === 'para') out.push(runsText(block.runs));
    else if (block.t === 'list') for (const item of block.items) blocksText(item.blocks, out);
    else if (block.t === 'quote') blocksText(block.blocks, out);
    else if (block.t === 'table') for (const row of block.rows) out.push(row.map(cell => blocksText(cell.blocks, []).join(' ')).join('\t'));
  }
  return out;
}
const docText = doc => doc.sections.flatMap(section => blocksText(section.blocks)).join('\n');

// A file-system friendly name for a title.
function safeFileName(text, fallback = 'Book') {
  const cleaned = String(text || '').replace(/[\u0000-\u001f<>:"\/\\|?*]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 120);
  return cleaned || fallback;
}

module.exports = { emptyDoc, sniffImage, normalizeRuns, trimRuns, runsText, hasContent, blocksText, docText, typeFromName, extensionForType, extOf, safeFileName, IMAGE_TYPES, EXTENSIONS };
