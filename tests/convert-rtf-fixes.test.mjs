// Run with: node --test
// Review fixes for the RTF writer and reader: a link address with letters outside ASCII, lists and rules inside table cells, damaged pictures, and pictures in Word-saved RTF ({\*\shppict} with a {\nonshppict} copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const { writeRtf } = require('../src/main/convert/rtf-write.cjs');
const { readRtf } = require('../src/main/convert/rtf-read.cjs');
const { emptyDoc, docText, blocksText } = require('../src/main/convert/docmodel.cjs');

const png = (width = 40, height = 30) => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zipio.crc32(body), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 200)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};
const P = (...runs) => ({ t: 'para', runs: runs.map(r => (typeof r === 'string' ? { text: r } : r)) });
const docOf = (...blocks) => { const doc = emptyDoc(); doc.meta = { title: 'T', authors: [] }; doc.sections.push({ id: 's0', title: '', blocks }); return doc; };
const list = (...items) => ({ t: 'list', ordered: false, items: items.map(text => ({ blocks: [P(text)] })) });
const table = (...cells) => ({ t: 'table', rows: [cells.map(blocks => ({ blocks }))] });
// How deep the braces are at the end, and how low they went: both must be 0 (a brace after a backslash is a letter, not a brace).
const braces = bytes => { let depth = 0, lowest = 0; for (let i = 0; i < bytes.length; i++) { const c = bytes[i]; if (c === 0x5c) { i++; continue; } if (c === 0x7b) depth++; else if (c === 0x7d) { depth--; lowest = Math.min(lowest, depth); } } return { depth, lowest }; };
const links = doc => doc.sections.flatMap(s => s.blocks).flatMap(b => b.runs || []).filter(r => r.href);

// ---- 18: a link address outside ASCII
test('rtf writer: a link address with letters above U+00FF is written as \\uN? escapes - pure ASCII, braces balanced, and it reads back the same', () => {
  const hrefs = ['http://pl.wikipedia.org/wiki/Żółw', 'http://example.org/Ž', 'http://example.org/Ŝ', 'http://example.org/日本語/ключ', 'http://example.org/😀'];
  const doc = docOf(...hrefs.map((href, i) => P('Link ' + i + ' ', { text: 'target ' + i, href }, ' end')));
  const data = writeRtf(doc);
  for (const byte of data) assert.ok(byte < 0x80, 'every byte is 7-bit ASCII');
  assert.deepEqual(braces(data), { depth: 0, lowest: 0 });
  const rtf = data.toString('ascii');
  assert.ok(rtf.includes('HYPERLINK "http://pl.wikipedia.org/wiki/\\u379?\\u243?\\u322?w"'), 'the Polish address is escaped letter by letter');
  assert.ok(rtf.includes('HYPERLINK "http://example.org/\\u381?"') && rtf.includes('HYPERLINK "http://example.org/\\u348?"'), 'letters whose low byte is a brace or a backslash');
  assert.ok(rtf.includes('\\u-10179?\\u-8704?'), 'a letter outside the first plane is a surrogate pair of two signed 16-bit numbers');
  assert.deepEqual(links(readRtf(data)).map(r => r.href), hrefs);
});

test('rtf writer: quote, backslash and braces in a link address cannot end the field or unbalance the braces', () => {
  const doc = docOf(P({ text: 'odd', href: 'http://example.org/a"b\\c{d}e f' }), P({ text: 'control', href: 'http://example.org/x\ny\tz' }));
  const data = writeRtf(doc);
  assert.deepEqual(braces(data), { depth: 0, lowest: 0 });
  const rtf = data.toString('ascii');
  assert.ok(rtf.includes('HYPERLINK "http://example.org/a%22b%5Cc\\{d\\}e f"'), rtf.slice(rtf.indexOf('HYPERLINK')));
  assert.ok(rtf.includes('HYPERLINK "http://example.org/xyz"'), 'control characters have no place in an address');
  assert.deepEqual(links(readRtf(data)).map(r => r.href), ['http://example.org/a%22b%5Cc{d}e f', 'http://example.org/xyz']);
});

test('rtf reader: a letter written as \\uN? inside a field instruction reads back without the "?" that stands in for it', () => {
  const rtf = '{\\rtf1\\ansi{\\field{\\*\\fldinst{HYPERLINK "http://x.example/\\u233?a\\\'e9b"}}{\\fldrslt{\\ul text}}} after\\par}';
  const found = links(readRtf(Buffer.from(rtf, 'latin1')));
  assert.equal(found.length, 1); assert.equal(found[0].href, 'http://x.example/\u00e9a\u00e9b'); assert.equal(found[0].text, 'text');
});

// ---- 23: every paragraph in a cell has \intbl
test('rtf writer: lists, rules, quotes, code and headings inside table cells all carry \\intbl, and the table reads back whole', () => {
  const doc = docOf(P('Before table'), table([P('c1')], [P('Intro'), list('item one', 'item two'), { t: 'rule' }, P('below')], [list('only one'), { t: 'quote', blocks: [P('quoted')] }, { t: 'para', code: true, runs: [{ text: 'code()' }] }], [{ t: 'rule' }], [{ t: 'heading', level: 2, runs: [{ text: 'Head' }] }, { t: 'list', ordered: true, items: [{ blocks: [P('outer'), list('inner')] }] }]), P('After table'));
  const data = writeRtf(doc), rtf = data.toString('ascii');
  const region = rtf.slice(rtf.indexOf('\\trowd'), rtf.indexOf('\\row')).split('\n');
  const paragraphs = region.filter(line => line.startsWith('\\pard'));
  assert.ok(paragraphs.length >= 11, 'all the paragraphs of the cells were found: ' + paragraphs.length);
  for (const line of paragraphs) assert.ok(line.startsWith('\\pard\\intbl'), 'inside a cell: ' + line);
  const back = readRtf(data), top = back.sections.flatMap(s => s.blocks);
  assert.deepEqual(top.map(b => b.t), ['para', 'table', 'para'], 'nothing fell out of the table');
  const cells = top[1].rows[0];
  assert.equal(cells.length, 5);
  assert.deepEqual(cells[1].blocks.map(b => b.t), ['para', 'list', 'para'], 'the rule has no text, so it reads back as nothing');
  assert.deepEqual(blocksText(cells[1].blocks), ['Intro', 'item one', 'item two', 'below']);
  assert.equal(cells[2].blocks[0].t, 'list'); assert.deepEqual(blocksText(cells[2].blocks), ['only one', 'quoted', 'code()']);
  assert.deepEqual(cells[3].blocks, []);
  assert.equal(cells[4].blocks[0].t, 'heading'); assert.equal(cells[4].blocks[1].t, 'list'); assert.equal(cells[4].blocks[1].ordered, true);
  assert.ok(cells.every(cell => cell.blocks.every(b => b.list === undefined)), 'no list marker is left on a paragraph');
  assert.equal(docText(back).includes('After table'), true);
});

test('rtf writer: a table inside a table cell is written as paragraphs of that cell, not as rows that end the outer cell', () => {
  const doc = docOf(table([P('c1')], [P('outer'), table([P('n1')], [P('n2')]), P('after nested')]), P('After'));
  const data = writeRtf(doc), rtf = data.toString('ascii');
  assert.equal(rtf.split('\\trowd').length - 1, 1, 'only one table row is written');
  const back = readRtf(data), top = back.sections.flatMap(s => s.blocks);
  assert.deepEqual(top.map(b => b.t), ['table', 'para']);
  assert.equal(top[0].rows.length, 1); assert.equal(top[0].rows[0].length, 2);
  assert.deepEqual(blocksText(top[0].rows[0][1].blocks), ['outer', 'n1', 'n2', 'after nested']);
});

// ---- 29: a damaged picture is skipped
test('rtf reader: a PNG that stops inside its header is skipped with a note, and the text and the other pictures are kept', () => {
  const good = png(), goodHex = good.toString('hex');
  for (let length = 12; length <= 28; length++) {
    const stub = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]), Buffer.alloc(16)]).subarray(0, length);
    const doc = readRtf(Buffer.from('{\\rtf1\\ansi Hello world.\\par {\\pict\\pngblip ' + stub.toString('hex') + '}\\par After the picture.\\par}', 'latin1'));
    assert.equal(docText(doc).includes('Hello world.') && docText(doc).includes('After the picture.'), true, 'text kept at ' + length + ' bytes');
    assert.ok(doc.resources.size <= 1, 'a stub of ' + length + ' bytes is either skipped or a picture that sniffImage can read');
    if (length < 24) assert.deepEqual(doc.notes, ['1 picture could not be read and was left out.'], 'stub of ' + length + ' bytes');
  }
  const mixed = readRtf(Buffer.from('{\\rtf1\\ansi One\\par {\\pict\\pngblip 89504e470d0a1a0a0000000d49}\\par Two\\par {\\pict\\pngblip ' + goodHex + '}\\par {\\pict\\jpegblip ffd8}\\par Three\\par}', 'latin1'));
  assert.equal(mixed.resources.size, 1); assert.deepEqual(mixed.notes, ['2 pictures could not be read and were left out.']);
  assert.equal([...mixed.resources.values()][0].data.equals(good), true);
  assert.deepEqual(blocksText(mixed.sections[0].blocks).filter(Boolean), ['One', 'Two', 'Three']);
});

test('rtf writer: a damaged or unsupported picture in the model is left out with a note and does not fail the file', () => {
  const doc = docOf(P('Start'), { t: 'image', key: 'short' }, { t: 'image', key: 'gif' }, { t: 'image', key: 'good' }, { t: 'image', key: 'missing' }, P('End'));
  doc.resources.set('short', { type: 'image/png', data: Buffer.from('89504e470d0a1a0a0000000d49', 'hex') });
  doc.resources.set('gif', { type: 'image/gif', data: Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(20)]) });
  doc.resources.set('good', { type: 'image/png', data: png() });
  const data = writeRtf(doc), rtf = data.toString('ascii');
  assert.equal(rtf.split('\\pngblip').length - 1, 1, 'only the good picture is written');
  assert.deepEqual(doc.notes, ['2 pictures were left out because only JPEG and PNG pictures can be written to a Word 97-2003 file.']);
  assert.equal(readRtf(data).resources.size, 1);
  const one = docOf(P('x'), { t: 'image', key: 'short' }); one.resources.set('short', { type: 'image/png', data: Buffer.from('89504e470d0a1a0a0000000d49', 'hex') });
  writeRtf(one); assert.deepEqual(one.notes, ['1 picture was left out because only JPEG and PNG pictures can be written to a Word 97-2003 file.']);
});

// ---- 28: Word's picture groups
const wordPicture = (image, extra = '') => '{\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn shapeType}{\\sv 75}}{\\sp{\\sn fFlipH}{\\sv 0}}}\\picscalex100\\picscaley100\\piccropl0\\picw40\\pich30\\picwgoal600\\pichgoal450\\pngblip\\bliptag123456789{\\*\\blipuid 0123456789abcdef0123456789abcdef}' + image.toString('hex') + extra + '}}';
test('rtf reader: a picture Word saved as {\\*\\shppict} is read once (with its picprop and blipuid), and the {\\nonshppict} copy is not read as a second picture', () => {
  const real = png(40, 30), fallback = png(10, 10);
  const rtf = '{\\rtf1\\ansi\\deff0{\\pard Before ' + wordPicture(real) + '{\\nonshppict{\\pict\\picscalex100\\picscaley100\\picw10\\pich10\\pngblip ' + fallback.toString('hex') + '}} after\\par}}';
  const doc = readRtf(Buffer.from(rtf, 'latin1'));
  assert.equal(doc.resources.size, 1, 'one picture, not two'); assert.equal([...doc.resources.values()][0].data.equals(real), true, 'the whole picture, not the picprop text in front of it');
  assert.deepEqual(doc.notes || [], []);
  const para = doc.sections[0].blocks[0];
  assert.deepEqual(para.runs.map(r => (r.image ? 'IMG' : r.text)), ['Before ', 'IMG', ' after']);
  assert.deepEqual([para.runs[1].image.width, para.runs[1].image.height], [40, 30]);
});

test('rtf reader: a plain {\\pict} with a blipuid or a picprop keeps its hex data too', () => {
  const real = png(), uid = '0123456789abcdef0123456789abcdef';
  const a = readRtf(Buffer.from('{\\rtf1\\ansi{\\pict\\picw40\\pich30\\pngblip\\bliptag123{\\*\\blipuid ' + uid + '}' + real.toString('hex') + '}\\par hello\\par}', 'latin1'));
  const b = readRtf(Buffer.from('{\\rtf1\\ansi{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn shapeType}{\\sv 75}}}\\picw40\\pich30\\pngblip ' + real.toString('hex') + '}\\par hello\\par}', 'latin1'));
  for (const doc of [a, b]) { assert.equal(doc.resources.size, 1); assert.equal([...doc.resources.values()][0].data.equals(real), true); assert.deepEqual(doc.sections[0].blocks.map(x => x.t), ['image', 'para']); }
});

test('rtf reader: a picture that cannot be shown (metafile, EMF) is skipped with one note, whether or not Word also wrote a copy of it', () => {
  const wmf = '010009000003';
  const emfOnly = readRtf(Buffer.from('{\\rtf1\\ansi{\\pard Draw ing {\\*\\shppict{\\pict{\\*\\picprop\\shplid1025}\\picw1\\pich1\\emfblip ' + wmf + '}}{\\nonshppict{\\pict\\picw1\\pich1\\wmetafile8 ' + wmf + '}} done\\par}}', 'latin1'));
  assert.equal(emfOnly.resources.size, 0); assert.deepEqual(emfOnly.notes, ['1 picture is in an old Windows or Mac picture format that cannot be shown here and was left out.']);
  assert.equal(docText(emfOnly), 'Draw ing  done');
  const bare = readRtf(Buffer.from('{\\rtf1\\ansi Text\\par {\\pict\\wmetafile8 ' + wmf + '}\\par {\\pict\\macpict ' + wmf + '}\\par More\\par}', 'latin1'));
  assert.equal(bare.resources.size, 0); assert.deepEqual(bare.notes, ['2 pictures are in an old Windows or Mac picture format that cannot be shown here and were left out.']);
  assert.deepEqual(blocksText(bare.sections[0].blocks).filter(Boolean), ['Text', 'More']);
});

test('rtf reader: a picture in a header, a footer or a footnote is still left out without a note (those parts are not read at all)', () => {
  const real = png();
  const doc = readRtf(Buffer.from('{\\rtf1\\ansi{\\header ' + wordPicture(real) + ' head\\par}Body text\\par}', 'latin1'));
  assert.equal(doc.resources.size, 0); assert.deepEqual(doc.notes || [], []); assert.equal(docText(doc), 'Body text');
});
