// Run with: node --test
// RTF (what the "Word 97-2003" output of Leaf is) written and read back; Word-style RTF read; the binary .doc reader on a compound file built by the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const { writeRtf, rtfText } = require('../src/main/convert/rtf-write.cjs');
const { readRtf } = require('../src/main/convert/rtf-read.cjs');
const { readDoc, readCompound, DocError } = require('../src/main/convert/doc-read.cjs');
const { emptyDoc, docText, blocksText } = require('../src/main/convert/docmodel.cjs');

const png = () => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zipio.crc32(body), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(40, 0); ihdr.writeUInt32BE(30, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(40 * 3, 200)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(30).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};
const P = (...runs) => ({ t: 'para', runs: runs.map(r => (typeof r === 'string' ? { text: r } : r)) });
const sample = () => {
  const doc = emptyDoc(); doc.meta = { title: 'Rtf Test {braces} \\ é', authors: ['Ann Author'] };
  doc.resources.set('pic', { type: 'image/png', data: png() });
  doc.sections.push({ id: 's0', title: 'Intro', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Intro — café' }] },
    P('Plain ', { text: 'bold', b: true }, ' ', { text: 'italic', i: true }, ' ', { text: 'under', u: true }, ' ', { text: 'strike', s: true }, ' x', { text: '2', sup: true }, ' H', { text: '2', sub: true }, 'O ', { text: 'code()', code: true }, ' ', { text: 'a link', href: 'https://example.com/a?b=1' }, '. 中文 😀 {x} \\y'),
    { t: 'list', ordered: false, items: [{ blocks: [P('bullet one'), { t: 'list', ordered: false, items: [{ blocks: [P('nested bullet')] }] }] }, { blocks: [P('bullet two')] }] },
    { t: 'list', ordered: true, items: [{ blocks: [P('step one')] }, { blocks: [P('step two')] }] },
    { t: 'quote', blocks: [P('A quotation.')] }, { t: 'image', key: 'pic', alt: '' }, { t: 'rule' },
    { t: 'para', runs: [{ text: 'centered' }], align: 'center' },
  ] }, { id: 's1', title: 'Data', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Data' }] }, { t: 'heading', level: 2, runs: [{ text: 'A table' }] },
    { t: 'table', rows: [[{ blocks: [P('Name')], header: true }, { blocks: [P('Value')], header: true }], [{ blocks: [P('alpha')] }, { blocks: [P('1'), P('second paragraph')] }]] },
    P('After the table.'),
  ] });
  return doc;
};

test('rtf: special characters and everything outside ASCII are written so that they read back (including characters outside the first plane)', () => {
  assert.equal(rtfText('a{b}c\\d\te'), 'a\\{b\\}c\\\\d\\tab e'); assert.equal(rtfText('é中'), '\\u233?\\u20013?'); assert.equal(rtfText('😀'), '\\u-10179?\\u-8704?');
  const doc = emptyDoc(); doc.sections.push({ id: 's', title: '', blocks: [P('café 中文 😀 {x} \\y — "q" “q”')] });
  assert.equal(docText(readRtf(writeRtf(doc))), 'café 中文 😀 {x} \\y — "q" “q”');
});

test('rtf: a model is written as RTF and read back with its headings, styles, link, nested lists, quote, picture, table, alignment and details', () => {
  const data = writeRtf(sample()); assert.ok(data.toString('ascii', 0, 6) === '{\\rtf1'); for (const byte of data) assert.ok(byte < 128, 'pure ASCII');
  const back = readRtf(data);
  assert.equal(back.meta.title, 'Rtf Test {braces} \\ é'); assert.deepEqual(back.meta.authors, ['Ann Author']); assert.deepEqual(back.sections.map(s => s.title), ['Intro — café', 'Data']);
  const para = back.sections[0].blocks.find(b => b.t === 'para' && b.runs.some(r => r.b));
  const has = (key, word) => para.runs.filter(r => r[key]).map(r => r.text).includes(word);
  assert.ok(has('b', 'bold') && has('i', 'italic') && has('u', 'under') && has('s', 'strike') && has('sup', '2') && has('sub', '2') && has('code', 'code()'), JSON.stringify(para.runs));
  assert.equal(para.runs.find(r => r.href).href, 'https://example.com/a?b=1'); assert.ok(para.runs.map(r => r.text).join('').endsWith('. 中文 😀 {x} \\y'));
  const lists = back.sections[0].blocks.filter(b => b.t === 'list'); assert.equal(lists.length, 2); assert.equal(lists[0].ordered, false); assert.equal(lists[1].ordered, true); assert.equal(lists[0].items[0].blocks[1].t, 'list', 'a nested list'); assert.deepEqual(blocksText(lists[1].items.flatMap(i => i.blocks)), ['step one', 'step two']);
  assert.ok(docText(back).includes('A quotation.')); assert.equal(back.sections[0].blocks.filter(b => b.t === 'image').length, 1); assert.equal([...back.resources.values()][0].type, 'image/png');
  assert.equal(back.sections[0].blocks.find(b => b.t === 'para' && b.runs[0].text === 'centered').align, 'center');
  const table = back.sections[1].blocks.find(b => b.t === 'table'); assert.equal(table.rows.length, 2); assert.deepEqual(blocksText(table.rows[1][1].blocks), ['1', 'second paragraph']); assert.ok(blocksText(back.sections[1].blocks).includes('After the table.'));
  assert.ok(back.sections[1].blocks.some(b => b.t === 'heading' && b.level === 2), 'outline levels give heading levels');
});

test('rtf reader: Word-style RTF - code page characters, \\u with a fallback, heading styles, list text, fields, bookmarks, skipped groups; and bad input says so', () => {
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0\fswiss Arial;}{\f1\fmodern Courier New;}}{\colortbl;\red0\green0\blue0;}{\stylesheet{\s1\sbasedon0 heading 1;}{\s2 heading 2;}}{\info{\title My Doc}{\author Bob}}
\pard\s1 Chapter\~One\par
\pard Caf\'e9 ${'\\u'}8364?uro \u233 e\'e9.\par
\pard\ls1\ilvl0{\*\listtext\f0 1.\tab}first\par\pard\ls1\ilvl0{\*\listtext\f0 2.\tab}second\par
\pard{\*\listtext\f0\'b7\tab}\pard\ls2{\*\listtext\f1 舦?\tab}bullet\par
\pard\s2 Sub head\par
\pard {\field{\*\fldinst{HYPERLINK "http://x.example/"}}{\fldrslt{\ul link text}}} {\*\bkmkstart abc}after{\*\bkmkend abc}\par
\pard\f1 mono\f0  normal {\b bold \i both}\par}`;
  const doc = readRtf(Buffer.from(rtf, 'latin1'));
  assert.equal(doc.meta.title, 'My Doc'); assert.deepEqual(doc.meta.authors, ['Bob']); assert.equal(doc.sections[0].title, 'Chapter One');
  const text = docText(doc); assert.ok(text.includes('Café €uro éé.'), text); assert.ok(text.includes('first') && text.includes('second') && text.includes('bullet') && text.includes('after'));
  const lists = doc.sections[0].blocks.filter(b => b.t === 'list'); assert.equal(lists[0].ordered, true); assert.equal(lists.at(-1).ordered, false);
  assert.ok(doc.sections[0].blocks.some(b => b.t === 'heading' && b.level === 2 && b.runs[0].text === 'Sub head'));
  const linkPara = doc.sections[0].blocks.find(b => b.t === 'para' && b.runs.some(r => r.href)); assert.equal(linkPara.runs.find(r => r.href).href, 'http://x.example/'); assert.equal(linkPara.runs.find(r => r.href).text, 'link text'); assert.ok(linkPara.runs.find(r => r.href).u);
  const last = doc.sections[0].blocks.at(-1); assert.ok(last.runs[0].code && last.runs[0].text === 'mono'); assert.ok(last.runs.some(r => r.b && r.i && r.text === 'both'));
  assert.throws(() => readRtf(Buffer.from('plain text, no rtf')), /not a Rich Text/); assert.throws(() => readRtf(Buffer.from('{\\rtf1\\ansi{\\fonttbl}}')), /no text/);
});

// ---- a compound file with a Word 97-2003 text stream, built by the test
function compound(streams) {
  const SECTOR = 512, MINI = 64, FREE = 0xffffffff, END = 0xfffffffe, FATSECT = 0xfffffffd;
  const entries = []; let big = [], miniStreamData = [], miniFat = [];
  const sectors = [];   // data sectors in order; first is directory later
  const place = data => { const start = sectors.length; const count = Math.max(1, Math.ceil(data.length / SECTOR)); for (let i = 0; i < count; i++) sectors.push({ data: data.subarray(i * SECTOR, (i + 1) * SECTOR), next: i === count - 1 ? END : sectors.length + 1 }); return start; };
  const miniPlace = data => { const start = miniFat.length; const count = Math.max(1, Math.ceil(data.length / MINI)); for (let i = 0; i < count; i++) { miniStreamData.push(Buffer.concat([data.subarray(i * MINI, (i + 1) * MINI), Buffer.alloc(MINI)]).subarray(0, MINI)); miniFat.push(i === count - 1 ? END : miniFat.length + 1); } return start; };
  for (const [name, data] of streams) { if (data.length < 4096) entries.push({ name, size: data.length, start: miniPlace(data) }); else entries.push({ name, size: data.length, start: place(data) }); }
  const miniStream = Buffer.concat(miniStreamData); let rootStart = END; if (miniStream.length) rootStart = place(miniStream);
  let miniFatStart = END, miniFatCount = 0; if (miniFat.length) { const raw = Buffer.alloc(Math.ceil(miniFat.length * 4 / SECTOR) * SECTOR, 0xff); miniFat.forEach((v, i) => raw.writeUInt32LE(v, i * 4)); miniFatStart = place(raw); miniFatCount = raw.length / SECTOR; }
  const dirEntries = [{ name: 'Root Entry', type: 5, start: rootStart, size: miniStream.length }, ...entries.map(e => ({ ...e, type: 2 }))];
  const dir = Buffer.alloc(Math.ceil(dirEntries.length / 4) * 512); dirEntries.forEach((e, i) => { const at = i * 128, name = Buffer.from(e.name, 'utf16le'); name.copy(dir, at); dir.writeUInt16LE(name.length + 2, at + 64); dir[at + 66] = e.type; dir[at + 67] = 1; dir.writeUInt32LE(FREE, at + 68); dir.writeUInt32LE(FREE, at + 72); dir.writeUInt32LE(FREE, at + 76); dir.writeUInt32LE(e.start, at + 116); dir.writeBigUInt64LE(BigInt(e.size), at + 120); });
  const dirStart = place(dir);
  const fatSectors = Math.ceil((sectors.length + 1) / 127); const fatIndex = sectors.length; for (let i = 0; i < fatSectors; i++) sectors.push({ data: Buffer.alloc(0), next: FATSECT });
  const fat = Buffer.alloc(fatSectors * SECTOR, 0xff); sectors.forEach((s, i) => fat.writeUInt32LE(s.next, i * 4));
  const header = Buffer.alloc(512); Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(header); header.writeUInt16LE(0x3e, 24); header.writeUInt16LE(3, 26); header.writeUInt16LE(0xfffe, 28); header.writeUInt16LE(9, 30); header.writeUInt16LE(6, 32);
  header.writeUInt32LE(fatSectors, 44); header.writeUInt32LE(dirStart, 48); header.writeUInt32LE(4096, 56); header.writeUInt32LE(miniFatStart, 60); header.writeUInt32LE(miniFatCount, 64); header.writeUInt32LE(END, 68); header.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i < fatSectors ? fatIndex + i : FREE, 76 + i * 4);
  const body = Buffer.concat(sectors.map((s, i) => (i >= fatIndex ? fat.subarray((i - fatIndex) * SECTOR, (i - fatIndex + 1) * SECTOR) : Buffer.concat([s.data, Buffer.alloc(SECTOR)]).subarray(0, SECTOR))));
  return Buffer.concat([header, body]);
}
function wordStreams(text, { compressed = true, table1 = true, flags = 0, nFib = 0x00c1 } = {}) {
  const content = compressed ? Buffer.from(text, 'latin1') : Buffer.from(text, 'utf16le');
  const textStart = 0x800, word = Buffer.alloc(textStart + content.length + 16);
  word.writeUInt16LE(0xa5ec, 0); word.writeUInt16LE(nFib, 2); word.writeUInt16LE((table1 ? 0x0200 : 0) | flags, 10);
  word.writeUInt16LE(14, 32); word.writeUInt16LE(22, 62); word.writeInt32LE(text.length, 64 + 12); word.writeUInt16LE(93, 152);
  const clx = Buffer.alloc(1 + 4 + 8 + 8); clx[0] = 2; clx.writeUInt32LE(8 + 8, 1); clx.writeUInt32LE(0, 5); clx.writeUInt32LE(text.length, 9);
  clx.writeUInt16LE(0, 13); clx.writeUInt32LE(compressed ? (textStart * 2) | 0x40000000 : textStart, 15); clx.writeUInt16LE(0, 19);
  word.writeUInt32LE(0, 154 + 33 * 8); word.writeUInt32LE(clx.length, 154 + 33 * 8 + 4); content.copy(word, textStart);
  return [['WordDocument', word], [table1 ? '1Table' : '0Table', clx]];
}

test('doc: the text of a Word 97-2003 file (8-bit and Unicode pieces, 0Table and 1Table), its paragraphs, tables, fields and line breaks; a compound file that is not Word, a Word 6 file and a protected one are refused', () => {
  const text = 'Title line\rA second paragraph with a field \u0013 HYPERLINK "x" \u0014visible\u0015 end.\rLine\u000bbreak\rCell A\u0007Cell B\u0007\u0007Cell C\u0007\u0007\u0007Last paragraph\r';
  for (const [compressed, table1] of [[true, true], [true, false], [false, true]]) {
    const doc = readDoc(compound(wordStreams(text.replace(/—/g, '-'), { compressed, table1 })));
    const out = docText(doc); assert.ok(out.includes('Title line') && out.includes('A second paragraph with a field visible end.') && out.includes('Line\nbreak'.replace('\n', ' ')) && out.includes('Last paragraph'), JSON.stringify(out));
    assert.ok(!out.includes('HYPERLINK'), 'field codes are not text');
    const table = doc.sections[0].blocks.find(b => b.t === 'table'); assert.ok(table, 'a table'); assert.deepEqual(table.rows.map(r => r.map(c => blocksText(c.blocks).join(''))), [['Cell A', 'Cell B'], ['Cell C', '']]);
  }
  assert.equal(docText(readDoc(compound(wordStreams('Café à la carte\r', { compressed: false })))), 'Café à la carte'); assert.equal(docText(readDoc(compound(wordStreams('Café\r', { compressed: true })))), 'Café', '8-bit pieces are Windows-1252');
  assert.throws(() => readDoc(compound(wordStreams('x\r', { nFib: 0x0065 }))), /Word 6 \/ Word 95/); assert.throws(() => readDoc(compound(wordStreams('x\r', { flags: 0x0100 }))), /password protected/);
  assert.throws(() => readDoc(compound([['Other', Buffer.from('hello')]])), DocError); assert.throws(() => readDoc(Buffer.from('this is not a word document')), /not a Word 97-2003/);
  assert.equal(docText(readDoc(Buffer.from(String.raw`{\rtf1\ansi Hello\par}`))), 'Hello', 'a .doc that is RTF is read as RTF');
  assert.ok(docText(readDoc(Buffer.from('<html><body><h1>Head</h1><p>Some <b>html</b> text</p></body></html>'))).includes('Some html text'), 'a .doc that is a web page is read as text');
});

test('doc: a long document is cut into parts of 400 paragraphs, and streams of any size (mini stream and big ones) are read', () => {
  const lines = Array.from({ length: 1000 }, (_, i) => 'Paragraph ' + i).join('\r') + '\r';
  const doc = readDoc(compound(wordStreams(lines))); assert.equal(doc.sections.length, 3); assert.deepEqual(doc.sections.map(s => s.title), ['Part 1', 'Part 2', 'Part 3']); assert.equal(doc.sections.flatMap(s => s.blocks).length, 1000);
  const streams = readCompound(compound([...wordStreams('x\r'), ['Big', Buffer.alloc(10000, 7)], ['Small', Buffer.from('tiny')]])); assert.equal(streams.get('Big').length, 10000); assert.equal(streams.get('Big')[9999], 7); assert.equal(streams.get('Small').toString(), 'tiny');
});
