// Run with: node --test
// The converters' common parts: the XML reader, the ZIP reader and writer, and the EPUB reader and writer round trip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const xml = require('../src/main/convert/xml.cjs');
const zipio = require('../src/main/convert/zip.cjs');
const { readEpub } = require('../src/main/convert/epub-read.cjs');
const { writeEpub } = require('../src/main/convert/epub-write.cjs');
const { emptyDoc, docText, blocksText } = require('../src/main/convert/docmodel.cjs');
const AdmZip = require('adm-zip');

const png = () => { // a 2x2 red PNG
  const crc = zipio.crc32;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255, 0, 0]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw.subarray(0, 14))), chunk('IEND', Buffer.alloc(0))]);
};

test('xml: a forgiving reader (stray end tags, entities, CDATA, comments, void tags) and a writer that escapes', () => {
  const tree = xml.parse('<?xml version="1.0"?><!DOCTYPE html><div a="1 &amp; 2" b=\'x\' c><!-- no --><p>Tom &amp; Jerry &lt;3 &eacute; &#233; &#x41;<![CDATA[ <raw> ]]></p></span><br/></div>');
  const div = tree.children[0]; assert.equal(div.name, 'div'); assert.deepEqual(div.attrs, { a: '1 & 2', b: 'x', c: '' });
  assert.equal(xml.textOf(div), 'Tom & Jerry <3 é é A <raw> ', 'entities, numeric references and CDATA; the stray </span> is ignored');
  const html = xml.parse('<P>one<P>two<br>three<img src=x>four<ul><li>a<li>b</ul>', { html: true });
  assert.deepEqual(html.children.map(n => n.name), ['p', 'p', 'ul'], 'an implied end of <p>: by the next <p>, and by the list that starts (a list is not part of a paragraph)'); assert.equal(xml.findAll(html, n => n.name === 'li').length, 2); assert.ok(xml.findAll(html, n => n.name === 'br').length === 1 && xml.findAll(html, n => n.name === 'img').length === 1);
  assert.equal(xml.serialize(xml.parse('<p class="a&quot;b">x &lt; y<br/><img src="a.png"/><i></i></p>')), '<p class="a&quot;b">x &lt; y<br/><img src="a.png"/><i></i></p>', 'void tags self-close, other empty tags keep their end tag');
  assert.equal(xml.escapeText('a\u0001b&<>'), 'ab&amp;&lt;&gt;', 'characters XML cannot hold are dropped');
});

test('zip: what is written can be read back by this reader and by adm-zip; the stored mimetype comes first; names keep their accents', () => {
  const data = zipio.buildZip([{ name: 'mimetype', data: 'application/epub+zip', store: true }, { name: 'a/été.txt', data: 'x'.repeat(5000) }, { name: 'empty.txt', data: '' }, { name: 'b.bin', data: Buffer.from([1, 2, 3]) }]);
  const zip = zipio.readZip(data); assert.deepEqual(zip.names, ['mimetype', 'a/été.txt', 'empty.txt', 'b.bin']);
  assert.equal(zip.read('mimetype').toString(), 'application/epub+zip'); assert.equal(zip.read('a/été.txt').length, 5000); assert.equal(zip.read('empty.txt').length, 0); assert.deepEqual([...zip.read('b.bin')], [1, 2, 3]); assert.equal(zip.has('A/ÉTÉ.TXT'), true, 'found without the case');
  assert.equal(data.readUInt16LE(8), 0, 'the first entry is stored'); assert.equal(data.toString('latin1', 30, 38), 'mimetype');
  const adm = new AdmZip(data); assert.equal(adm.getEntries().length, 4); assert.equal(adm.readAsText('a/été.txt').length, 5000);
  assert.throws(() => zipio.readZip(Buffer.from('not a zip file at all, no')), /not a ZIP/);
});

const sample = () => {
  const doc = emptyDoc(); doc.meta = { title: 'A Test & Book', authors: ['Ann Author', 'Bob'], language: 'en', identifier: 'urn:x:1', publisher: 'Press', description: 'About <it>', date: '2020' };
  doc.resources.set('pic', { type: 'image/png', data: png() }); doc.cover = 'pic';
  doc.sections.push({ id: 's0', title: 'One', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Chapter One' }] },
    { t: 'para', runs: [{ text: 'Plain, ' }, { text: 'bold', b: true }, { text: ' and ' }, { text: 'italic', i: true }, { text: ' and ' }, { text: 'link', href: 'https://example.com/?a=1&b=2' }, { text: '.' }] },
    { t: 'list', ordered: false, items: [{ blocks: [{ t: 'para', runs: [{ text: 'first item' }] }] }, { blocks: [{ t: 'para', runs: [{ text: 'second item' }] }] }] },
    { t: 'image', key: 'pic', alt: 'a pic' },
  ] }, { id: 's1', title: 'Two', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Chapter Two' }] }, { t: 'heading', level: 2, runs: [{ text: 'A section' }] },
    { t: 'quote', blocks: [{ t: 'para', runs: [{ text: 'Quoted words' }] }] },
    { t: 'table', rows: [[{ blocks: [{ t: 'para', runs: [{ text: 'H1' }] }], header: true }, { blocks: [{ t: 'para', runs: [{ text: 'H2' }] }], header: true }], [{ blocks: [{ t: 'para', runs: [{ text: 'c1' }] }] }, { blocks: [{ t: 'para', runs: [{ text: 'c2' }] }] }]] },
  ] });
  return doc;
};

test('epub: a model is written as a valid EPUB (mimetype first and stored, container, package, nav, ncx, cover page, pictures renamed) and reads back with the same text, styles and details', () => {
  const doc = sample(), data = writeEpub(doc), zip = zipio.readZip(data);
  assert.equal(zip.names[0], 'mimetype'); assert.equal(data.readUInt16LE(8), 0); assert.equal(zip.read('mimetype').toString(), 'application/epub+zip');
  for (const name of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/style.css', 'OEBPS/text/cover.xhtml', 'OEBPS/text/s0001.xhtml', 'OEBPS/text/s0002.xhtml', 'OEBPS/images/img0001.png']) assert.ok(zip.has(name), name);
  for (const name of zip.names.filter(n => /\.(xhtml|opf|ncx|xml)$/.test(n))) assert.doesNotThrow(() => { const tree = xml.parse(zip.read(name).toString()); assert.ok(tree.children.length); }, name);
  const opf = zip.read('OEBPS/content.opf').toString(); assert.match(opf, /<dc:title>A Test &amp; Book<\/dc:title>/); assert.match(opf, /properties="cover-image"/); assert.match(opf, /<meta name="cover" content="img0001"\/>/); assert.match(opf, /<itemref idref="coverpage"/);
  const nav = zip.read('OEBPS/nav.xhtml').toString(); assert.match(nav, /Chapter One/); assert.match(nav, /A section/); assert.match(nav, /<nav epub:type="toc"/);
  const back = readEpub(data);
  assert.equal(back.meta.title, 'A Test & Book'); assert.deepEqual(back.meta.authors, ['Ann Author', 'Bob']); assert.equal(back.meta.language, 'en'); assert.equal(back.meta.publisher, 'Press'); assert.equal(back.meta.description, 'About <it>');
  assert.ok(back.cover && back.resources.get(back.cover).type === 'image/png', 'the cover is found again');
  const text = docText(back); for (const part of ['Chapter One', 'first item', 'second item', 'Chapter Two', 'A section', 'Quoted words', 'H1\tH2', 'c1\tc2', 'Plain, bold and italic and link.']) assert.ok(text.includes(part), part);
  const para = back.sections.find(s => s.blocks.some(b => b.t === 'para' && b.runs.some(r => r.b))).blocks.find(b => b.t === 'para' && b.runs.some(r => r.b));
  assert.deepEqual(para.runs.filter(r => r.b).map(r => r.text), ['bold']); assert.deepEqual(para.runs.filter(r => r.i).map(r => r.text), ['italic']); assert.equal(para.runs.find(r => r.href).href, 'https://example.com/?a=1&b=2');
  assert.ok(back.toc.some(t => t.title === 'Chapter One') && back.toc.some(t => t.title === 'A section' && t.level === 2), 'the contents come back, nested');
  assert.equal(back.sections.flatMap(s => s.blocks).filter(b => b.t === 'image').length, 1, 'the picture in the text');
  const adm = new AdmZip(data); assert.equal(adm.getEntries()[0].entryName, 'mimetype');
});

test('epub: a long section is cut into several files, the contents point at the first; a book without a cover or headings still gets contents', () => {
  const doc = emptyDoc(); doc.meta.title = 'Long';
  doc.sections.push({ id: 's0', title: 'Everything', blocks: Array.from({ length: 3000 }, (_, i) => ({ t: 'para', runs: [{ text: 'Paragraph number ' + i + ' ' + 'with enough words to make the file grow past its limit. '.repeat(4) }] })) });
  const zip = zipio.readZip(writeEpub(doc)); const texts = zip.names.filter(n => /text\/s\d+\.xhtml$/.test(n)); assert.ok(texts.length >= 3, texts.length + ' files'); for (const n of texts) assert.ok(zip.read(n).length < 360 * 1024, n);
  assert.match(zip.read('OEBPS/nav.xhtml').toString(), /Everything/);
  const back = readEpub(writeEpub(doc)); assert.equal(back.sections.length, texts.length); assert.ok(docText(back).includes('Paragraph number 2999'));
});

test('epub reader: EPUB 2 (ncx, meta cover, relative paths with %20 and ../), css classes for italics, hidden things, a missing picture', () => {
  const css = '.it { font-style: italic } .b { font-weight: 700 } .hid { display: none } p.note { font-weight: bold }';
  const data = zipio.buildZip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/content.opf"/></rootfiles></container>' },
    { name: 'book/content.opf', data: '<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Old</dc:title><dc:creator opf:role="aut">Zed</dc:creator><meta name="cover" content="c"/></metadata><manifest><item id="c" href="img/cover%20art.png" media-type="image/png"/><item id="n" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="text/a.html" media-type="application/xhtml+xml"/><item id="s" href="css/s.css" media-type="text/css"/></manifest><spine toc="n"><itemref idref="a"/></spine></package>' },
    { name: 'book/toc.ncx', data: '<ncx><navMap><navPoint id="1"><navLabel><text>The Start</text></navLabel><content src="text/a.html#x"/></navPoint></navMap></ncx>' },
    { name: 'book/css/s.css', data: css },
    { name: 'book/img/cover art.png', data: png() },
    { name: 'book/text/a.html', data: '<html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="stylesheet" href="../css/s.css"/></head><body><p id="x">Say <span class="it">what</span> <span class="b">now</span>.</p><p class="hid">secret</p><p class="note">Noted</p><p><img src="../img/missing.png" alt="x"/>After</p><script>var a = 1;</script></body></html>' },
  ]);
  const doc = readEpub(data); assert.equal(doc.meta.title, 'Old'); assert.deepEqual(doc.meta.authors, ['Zed']); assert.ok(doc.cover, 'the cover named in a <meta>, with %20 in its address');
  assert.equal(doc.sections[0].title, 'The Start'); const [p1, p3, p4] = doc.sections[0].blocks.filter(b => b.t === 'para'); assert.deepEqual(p1.runs.map(r => [r.text, !!r.i, !!r.b]), [['Say ', false, false], ['what', true, false], [' ', false, false], ['now', false, true], ['.', false, false]]);
  assert.ok(!docText(doc).includes('secret') && !docText(doc).includes('var a'), 'hidden text and scripts are left out'); assert.ok(p3.runs.every(r => r.b) && p3.runs[0].text === 'Noted', 'p.note'); assert.ok(p4.runs.map(r => r.text).join('') === 'After', 'a missing picture is just left out');
});

test('epub reader: DRM (an encryption.xml that is not font obfuscation) is refused plainly; a damaged file says so', () => {
  const data = zipio.buildZip([{ name: 'mimetype', data: 'application/epub+zip', store: true }, { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>' }, { name: 'META-INF/encryption.xml', data: '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>' }, { name: 'c.opf', data: '<package/>' }]);
  assert.throws(() => readEpub(data), /protected \(DRM\)/);
  const fonts = zipio.buildZip([{ name: 'mimetype', data: 'application/epub+zip', store: true }, { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>' }, { name: 'META-INF/encryption.xml', data: '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></EncryptedData></encryption>' }, { name: 'c.opf', data: '<package><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>' }, { name: 'a.xhtml', data: '<html><body><p>Hello</p></body></html>' }]);
  assert.ok(docText(readEpub(fonts)).includes('Hello'), 'obfuscated fonts are no DRM');
  assert.throws(() => readEpub(Buffer.from('this is not an epub at all, not even a zip')), /not a ZIP/);
});
