// Writes sample files for checking in Word: node tests/make-wordfx.mjs <folder>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const { writeDocx } = require('../src/main/convert/docx-write.cjs');
const { writeRtf } = require('../src/main/convert/rtf-write.cjs');
const { emptyDoc } = require('../src/main/convert/docmodel.cjs');
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const png = () => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(zipio.crc32(body), 8 + data.length); return o; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(120, 0); ihdr.writeUInt32BE(80, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = []; for (let y = 0; y < 80; y++) { const row = Buffer.alloc(1 + 120 * 3); for (let x = 0; x < 120; x++) { row[1 + x * 3] = (x * 2) & 255; row[2 + x * 3] = (y * 3) & 255; row[3 + x * 3] = 120; } rows.push(row); }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
};
const P = (...runs) => ({ t: 'para', runs: runs.map(r => (typeof r === 'string' ? { text: r } : r)) });
const doc = emptyDoc(); doc.meta = { title: 'Word Check', authors: ['Ann Author'], language: 'en-US' };
doc.resources.set('pic', { type: 'image/png', data: png() });
doc.sections.push({ id: 's0', title: 'Intro', blocks: [
  { t: 'heading', level: 1, runs: [{ text: 'Introduction' }] },
  P('Plain ', { text: 'bold', b: true }, ' ', { text: 'italic', i: true }, ' ', { text: 'underlined', u: true }, ' and a ', { text: 'link', href: 'https://example.com/' }, '. Café 中文.'),
  { t: 'list', ordered: false, items: [{ blocks: [P('bullet one'), { t: 'list', ordered: false, items: [{ blocks: [P('nested bullet')] }] }] }, { blocks: [P('bullet two')] }] },
  { t: 'list', ordered: true, items: [{ blocks: [P('step one')] }, { blocks: [P('step two')] }] },
  { t: 'quote', blocks: [P('A quotation.')] }, { t: 'image', key: 'pic', alt: 'gradient' },
] }, { id: 's1', title: 'Data', blocks: [
  { t: 'heading', level: 1, runs: [{ text: 'Data' }] }, { t: 'heading', level: 2, runs: [{ text: 'A table' }] },
  { t: 'table', rows: [[{ blocks: [P('Name')], header: true }, { blocks: [P('Value')], header: true }], [{ blocks: [P('alpha')] }, { blocks: [P('1'), P('second paragraph')] }], [{ blocks: [P('wide cell')], colspan: 2 }]] },
  P('After the table.'),
] });
fs.writeFileSync(path.join(out, 'mine.docx'), writeDocx(doc));
fs.writeFileSync(path.join(out, 'mine-rtf.doc'), writeRtf(doc));
console.log('written to', out);
