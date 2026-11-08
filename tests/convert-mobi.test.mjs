// Run with: node --test
// MOBI 6 files written from the common model, read back by a reader that follows foliate-js (the reader Leaf uses).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
import { readMobi, decompressPalmDoc } from './helpers/mobi-reader.mjs';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const { writeMobi, compressPalmDoc } = require('../src/main/convert/mobi-write.cjs');
const { emptyDoc, docText } = require('../src/main/convert/docmodel.cjs');

const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAUEBAQEAwUEBAQGBQUGCA0ICAcHCBALDAkNExAUExIQEhIUFx0ZFBYcFhISGiMaHB4fISEhFBkkJyQgJh0gISD/2wBDAQUGBggHCA8ICA8gFRIVICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICD/wAARCAAQABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDw+x8KdP3f6V01j4U6fuv0r1Kx8KdP3f6V01j4U6fuv0r01j4U6fu/wBK9PFcQeZ81kPFO3vHltj4U6fuv0or3mx8KdP3f6UV8zV4g97c/bsDxT+5XvH/2Q==', 'base64');
const png = () => { const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(zipio.crc32(body), 8 + data.length); return o; }; const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(40, 0); ihdr.writeUInt32BE(30, 4); ihdr[8] = 8; ihdr[9] = 2; const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(120, 200)]); return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(30).fill(row)))), chunk('IEND', Buffer.alloc(0))]); };
const P = (...runs) => ({ t: 'para', runs: runs.map(r => (typeof r === 'string' ? { text: r } : r)) });

test('PalmDOC compression: what is compressed decompresses to the same bytes (text, UTF-8, binary-looking data, runs, every byte value), and text gets smaller', () => {
  const samples = [Buffer.from('The quick brown fox jumps over the lazy dog. '.repeat(80)), Buffer.from('Café 中文 😀 naïve '.repeat(120), 'utf8'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37 + (i >> 3)) & 255)), Buffer.alloc(4096, 0x41), Buffer.from(Array.from({ length: 256 }, (_, i) => i)), Buffer.from(' A B C  D'), Buffer.alloc(0), Buffer.from('x')];
  for (const sample of samples) { const packed = compressPalmDoc(sample); assert.ok(Buffer.from(decompressPalmDoc(packed)).equals(sample), 'round trip of ' + sample.length + ' bytes'); }
  assert.ok(compressPalmDoc(samples[0].subarray(0, 4096)).length < 2000, 'repeated text shrinks'); assert.ok(compressPalmDoc(samples[3]).length < 900, 'a run of one byte: two bytes per ten');
  for (let n = 0; n < 40; n++) { const random = Buffer.from(Array.from({ length: 1 + (n * 211) % 4096 }, (_, i) => ((i * 2654435761) >>> (n % 7)) & 255)); assert.ok(Buffer.from(decompressPalmDoc(compressPalmDoc(random))).equals(random), 'random ' + n); }
});

const sample = () => {
  const doc = emptyDoc(); doc.meta = { title: 'Mobi Test é', authors: ['Ann Author', 'Bob'], language: 'en', publisher: 'Press', description: 'About <it>', date: '2020-01-02' };
  doc.resources.set('cover', { type: 'image/jpeg', data: JPEG }); doc.resources.set('pic', { type: 'image/png', data: png() }); doc.resources.set('webp', { type: 'image/webp', data: Buffer.from('RIFF....WEBPVP8 ') }); doc.cover = 'cover';
  doc.sections.push({ id: 's0', title: 'One', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Chapter One' }] },
    P('Plain, ', { text: 'bold', b: true }, ' and ', { text: 'italic', i: true }, ' and ', { text: 'link', href: 'https://example.com/?a=1&b=2' }, ' café 中文 😀.'),
    { t: 'list', ordered: false, items: [{ blocks: [P('first item')] }, { blocks: [P('second item')] }] },
    { t: 'image', key: 'pic', alt: 'a pic' }, { t: 'image', key: 'webp', alt: 'skipped' },
  ] }, { id: 's1', title: 'Two', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Chapter Two' }] }, { t: 'heading', level: 2, runs: [{ text: 'A section' }] },
    { t: 'quote', blocks: [P('Quoted words')] }, { t: 'table', rows: [[{ blocks: [P('H1')], header: true }, { blocks: [P('H2')], header: true }], [{ blocks: [P('c1')] }, { blocks: [P('c2')] }]] },
    ...Array.from({ length: 500 }, (_, i) => P('Filler paragraph number ' + i + ' with some words éèà to make the text span many records.')),
  ] });
  return doc;
};

test('mobi: the file has the Palm database, PalmDOC and MOBI headers, EXTH details and cover, pictures as records, and the text reads back through the steps foliate-js takes', () => {
  const data = writeMobi(sample()), mobi = readMobi(data);
  assert.equal(data.toString('latin1', 60, 68), 'BOOKMOBI', 'the signature isMOBI looks for'); assert.equal(mobi.pdb.type, 'BOOK'); assert.equal(mobi.pdb.creator, 'MOBI'); assert.match(mobi.pdb.name, /^Mobi_Test/);
  assert.equal(mobi.palmdoc.compression, 2); assert.equal(mobi.palmdoc.recordSize, 4096); assert.equal(mobi.palmdoc.encryption, 0); assert.equal(mobi.mobi.version, 6); assert.equal(mobi.mobi.encoding, 65001); assert.equal(mobi.mobi.length, 232); assert.equal(mobi.mobi.trailingFlags, 1); assert.equal(mobi.mobi.indx, 0xffffffff);
  assert.equal(mobi.title, 'Mobi Test é'); assert.deepEqual(mobi.exthText(100), ['Ann Author', 'Bob']); assert.deepEqual(mobi.exthText(101), ['Press']); assert.deepEqual(mobi.exthText(103), ['About <it>']); assert.deepEqual(mobi.exthText(524), ['en']); assert.deepEqual(mobi.exthText(503), ['Mobi Test é']);
  assert.equal(mobi.mobi.localeLanguage, 9, 'English'); assert.equal(mobi.palmdoc.textLength, mobi.bytes.length, 'the text length in the header is the length of the text');
  assert.equal(mobi.images.length, 2, 'the JPEG cover and the PNG (the WebP is not a kind MOBI 6 holds)'); assert.ok(mobi.images[0].equals(JPEG)); assert.equal(mobi.exthNumber(201), 0, 'the cover is picture 0'); assert.equal(mobi.mobi.resourceStart, mobi.palmdoc.numTextRecords + 1);
  assert.ok(mobi.palmdoc.numTextRecords > 5, 'many records: ' + mobi.palmdoc.numTextRecords);
  const text = mobi.text; assert.match(text, /^<html><head><guide>/); assert.ok(text.includes('<mbp:pagebreak/>')); for (const part of ['Chapter One', '<b>bold</b>', '<i>italic</i>', 'href="https://example.com/?a=1&amp;b=2"', 'café 中文 😀.', '<li>first item</li>', '<img recindex="00001"', '<img recindex="00002" alt="a pic"/>', '<blockquote>', '<th><p>H1</p></th>', 'Filler paragraph number 499']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('skipped'), 'the WebP picture is left out');
  // the multibyte characters that straddle records came out whole
  assert.ok(!text.includes('�'), 'no broken characters');
});

test('mobi: the links of the contents page and the guide point at byte offsets in the text where the headings and sections begin', () => {
  const mobi = readMobi(writeMobi(sample())), bytes = mobi.bytes;
  const at = offset => bytes.toString('utf8', offset, offset + 40);
  const guide = [...mobi.text.matchAll(/<reference type="(\w+)" title="([^"]*)" filepos=(\d{10})/g)].map(m => ({ type: m[1], title: m[2], at: Number(m[3]) }));
  assert.deepEqual(guide.map(g => g.type), ['toc', 'text']); assert.ok(at(guide[0].at).startsWith('<mbp:pagebreak/><h2>Contents</h2>') || at(guide[0].at).startsWith('<h2>Contents</h2>'), at(guide[0].at)); assert.ok(at(guide[1].at).startsWith('<h1>Chapter One</h1>') || at(guide[1].at).startsWith('<mbp:pagebreak/>') === false, at(guide[1].at));
  const links = [...mobi.text.matchAll(/<a filepos=(\d{10})>([^<]*)<\/a>/g)].map(m => ({ title: m[2], at: Number(m[1]) }));
  assert.deepEqual(links.map(l => l.title), ['Chapter One', 'Chapter Two', 'A section']);
  for (const link of links) { const level = link.title === 'A section' ? 2 : 1; assert.ok(bytes.toString('utf8', link.at, link.at + 60).startsWith('<h' + level + '>' + link.title + '</h' + level + '>'), link.title + ' -> ' + at(link.at)); }
  assert.ok(Buffer.byteLength(mobi.text) === bytes.length);
});

test('mobi: a book without pictures, headings, or authors is still a valid MOBI; a very short one has one text record', () => {
  const doc = emptyDoc(); doc.sections.push({ id: 's', title: '', blocks: [P('Just a sentence.')] });
  const mobi = readMobi(writeMobi(doc)); assert.equal(mobi.title, 'Untitled'); assert.equal(mobi.palmdoc.numTextRecords, 1); assert.equal(mobi.images.length, 0); assert.equal(mobi.mobi.resourceStart, 0xffffffff); assert.ok(mobi.text.includes('Just a sentence.')); assert.ok(!mobi.text.includes('reference type="toc"'), 'no contents page when there is nothing to list');
  const empty = emptyDoc(); empty.sections.push({ id: 's', title: '', blocks: [] }); assert.doesNotThrow(() => readMobi(writeMobi(empty)));
});
