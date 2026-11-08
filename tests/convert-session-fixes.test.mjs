// Run with: node --test
// 1.8.75, after the review of the Convert tab: a JPEG that the camera stored turned, a PNG that lies about its size, sessions that are cancelled while they write, temporary files that must not be left, an EPUB made of MOBI sections that is well-formed whatever it was
// made of and whose contents point at the right file, MOBI contents that point at the right chapter, and the small pure helpers of the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { readMobi } from './helpers/mobi-reader.mjs';
import { notesText, mobiEncryption, MAX_PICTURE_PIXELS } from '../src/renderer/convert-plan.js';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const pdf = require('../src/main/convert/pdf-write.cjs');
const output = require('../src/main/convert/output.cjs');
const { createConvertService } = require('../src/main/convert/service.cjs');
const { inProcessRunner } = require('../src/main/convert/runner.cjs');
const { writeEpubFromSections, writeEpub } = require('../src/main/convert/epub-write.cjs');
const { writeMobi } = require('../src/main/convert/mobi-write.cjs');
const { emptyDoc } = require('../src/main/convert/docmodel.cjs');
const here = path.dirname(fileURLToPath(import.meta.url)), zipReaderPath = ['../src/main/zip/zip-reader.cjs', '../../src/src/main/zip/zip-reader.cjs'].map(p => path.resolve(here, p)).find(p => fs.existsSync(p));
const { createZipReader } = require(zipReaderPath);

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-fix-'));
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(zipio.crc32(body), 8 + data.length); return o; };
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function png(width = 12, height = 8, colorType = 2, idat = null) {
  const channels = { 2: 3, 6: 4 }[colorType], row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * channels, 120)]);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = colorType;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', idat || zlib.deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAUEBAQEAwUEBAQGBQUGCA0ICAcHCBALDAkNExAUExIQEhIUFx0ZFBYcFhISGiMaHB4fISEhFBkkJyQgJh0gISD/2wBDAQUGBggHCA8ICA8gFRIVICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICD/wAARCAAQABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDw+x8KdP3f6V01j4U6fuv0r1Kx8KdP3f6V01j4U6fuv0r01j4U6fu/wBK9PFcQeZ81kPFO3vHltj4U6fuv0or3mx8KdP3f6UV8zV4g97c/bsDxT+5XvH/2Q==', 'base64');
// A JPEG with an EXIF block that says how the camera was held (1 to 8), in either byte order.
function withOrientation(jpeg, orientation, little = true) {
  const w16 = value => { const b = Buffer.alloc(2); little ? b.writeUInt16LE(value) : b.writeUInt16BE(value); return b; }, w32 = value => { const b = Buffer.alloc(4); little ? b.writeUInt32LE(value) : b.writeUInt32BE(value); return b; };
  const tiff = Buffer.concat([Buffer.from(little ? 'II' : 'MM'), w16(42), w32(8), w16(1), w16(0x0112), w16(3), w32(1), w16(orientation), w16(0), w32(0)]);
  const body = Buffer.concat([Buffer.from('Exif\x00\x00'), tiff]), segment = Buffer.concat([Buffer.from([0xff, 0xe1]), Buffer.from([(body.length + 2) >> 8, (body.length + 2) & 255]), body]);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

test('a JPEG that the camera stored turned (EXIF orientation 2 to 8, either byte order) cannot go into a PDF as it is: the window upright-s it; orientation 1 and no EXIF go in', async () => {
  assert.equal(pdf.classifyImage(JPEG).embeddable, true); assert.equal(pdf.jpegOrientation(JPEG), 1);
  for (const little of [true, false]) {
    assert.equal(pdf.classifyImage(withOrientation(JPEG, 1, little)).embeddable, true, 'orientation 1 is upright');
    for (const orientation of [2, 3, 4, 5, 6, 7, 8]) { const info = pdf.classifyImage(withOrientation(JPEG, orientation, little)); assert.equal(info.embeddable, false, 'orientation ' + orientation); assert.equal(info.orientation, orientation); assert.equal(info.kind, 'jpeg'); assert.match(info.reason, /stored turned/); }
  }
  const odd = withOrientation(JPEG, 6); odd[odd.indexOf(Buffer.from('Exif')) + 6 + 8 + 2 + 8] = 99; assert.equal(pdf.jpegOrientation(odd) === 1 || pdf.jpegOrientation(odd) === 6, true, 'a damaged EXIF block does not throw');
  const truncated = withOrientation(JPEG, 6).subarray(0, 30); assert.doesNotThrow(() => pdf.jpegOrientation(truncated));
  const dir = tmp(), writer = await pdf.PdfFileWriter.create(path.join(dir, 'x.pdf'));
  await assert.rejects(() => writer.addPage(withOrientation(JPEG, 6)), /stored turned/); await writer.abort();
});

test('a PNG with alpha whose picture data is far larger than its header says is refused quickly, without inflating it (a deflate bomb)', async () => {
  const bomb = zlib.deflateSync(Buffer.alloc(300 * 1024 * 1024, 0), { level: 9 });
  assert.ok(bomb.length < 1024 * 1024, 'the bomb is small on disk (' + bomb.length + ' bytes)');
  const data = png(10, 10, 6, bomb), info = pdf.classifyImage(data); assert.equal(info.embeddable, true, 'the header looks fine');
  const dir = tmp(), writer = await pdf.PdfFileWriter.create(path.join(dir, 'bomb.pdf')), before = process.memoryUsage().arrayBuffers;
  await assert.rejects(() => writer.addPage(data), /larger than its size says/);
  assert.ok(process.memoryUsage().arrayBuffers - before < 64 * 1024 * 1024, 'nothing like 300 MB was made');
  await writer.abort();
});

test('what a session keeps of a picture is its summary: no picture data, no palette (a comic of many PNG pages is not held in memory while it waits); the writer still gets the data', async () => {
  const lean = pdf.classifyImage(png(30, 20, 2)), full = pdf.classifyFull(png(30, 20, 2));
  assert.equal(lean.embeddable, true); assert.ok(!('idat' in lean) || lean.idat === null); assert.ok(!Buffer.isBuffer(lean.palette));
  assert.ok(Buffer.isBuffer(full.idat) && full.idat.length > 0);
  const dir = tmp(), writer = await pdf.PdfFileWriter.create(path.join(dir, 'ok.pdf')); await writer.addPage(png(30, 20, 2)); await writer.close();
  assert.match(fs.readFileSync(path.join(dir, 'ok.pdf')).toString('latin1'), /\/Predictor 15/);
  assert.ok(MAX_PICTURE_PIXELS === 48e6, 'the window and the program agree on how large a picture may be');
});

const service = (over = {}) => createConvertService({ tmpRoot: tmp(), runner: inProcessRunner, zipReader: createZipReader(), ...over });
const put = (dir, name, data) => { const file = path.join(dir, name); fs.writeFileSync(file, data); return file; };

test('Cancel while the PDF is being written (pictures -> PDF): the write stops, nothing is left (no PDF, no temporary file), the cancel is reported', async () => {
  const dir = tmp(), svc = service(), tokens = [];
  for (let i = 0; i < 300; i++) tokens.push((await svc.addPaths([put(dir, 'p' + String(i).padStart(3, '0') + '.png', png(40, 30))], 'images')).added[0].token);
  const session = await svc.begin({ conversion: 'images-pdf', tokens, output: { mode: 'beside' }, options: {} });
  await svc.images(session.id);
  const finishing = svc.finish(session.id).then(result => ({ ok: true, result }), error => ({ ok: false, error }));
  await new Promise(resolve => setImmediate(resolve)); svc.cancel();
  const outcome = await finishing;
  assert.equal(outcome.ok, false, 'a cancelled PDF is not reported as done'); assert.match(outcome.error.message, /Stopped/);
  assert.deepEqual(fs.readdirSync(dir).filter(name => /\.pdf$|leaf-part/.test(name)), [], fs.readdirSync(dir).filter(name => !/\.png$/.test(name)).join(', '));
  assert.equal(svc.status().sessions, 0);
});

test('Cancel while a page of PDF -> pictures is being written: the folder of pictures is gone afterwards, every time (the write in hand is finished first, then the folder is taken away)', async () => {
  for (let delay = 0; delay < 8; delay++) {
    const dir = tmp(), svc = service(), token = (await svc.addPaths([put(dir, 'Book.pdf', '%PDF-1.4')], 'pdf')).added[0].token;
    const session = await svc.begin({ conversion: 'pdf-images', tokens: [token], output: { mode: 'beside' }, options: {}, pageCount: 40 });
    const writes = []; for (let page = 0; page < 3; page++) writes.push(svc.putPage(session.id, page, png(200, 200), 'png').catch(() => {}));
    for (let i = 0; i < delay; i++) await new Promise(resolve => setImmediate(resolve));
    await svc.abortSession(session.id); await Promise.all(writes);
    assert.deepEqual(fs.readdirSync(dir), ['Book.pdf'], 'delay ' + delay + ': ' + fs.readdirSync(dir).join(', '));
  }
});

test('a PDF that is written but cannot be given its name (the rename is refused) leaves no temporary file behind', async () => {
  const dir = tmp(), refusing = { ...fs, promises: { ...fs.promises, link: async () => { throw Object.assign(new Error('not allowed'), { code: 'EPERM' }); }, rename: async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } } };
  const svc = service({ fsImpl: refusing }), token = (await svc.addPaths([put(dir, 'a.png', png(20, 20))], 'images')).added[0].token;
  const session = await svc.begin({ conversion: 'images-pdf', tokens: [token], output: { mode: 'beside' }, options: {} });
  await assert.rejects(() => svc.finish(session.id), /busy|EBUSY/);
  assert.deepEqual(fs.readdirSync(dir), ['a.png'], fs.readdirSync(dir).join(', '));
});

test('a result that was written and linked counts as made even when the temporary name cannot be taken away (a virus scanner holding it): no "(2)", no failure', async () => {
  const dir = tmp(), temp = path.join(dir, '.x.leaf-part'); fs.writeFileSync(temp, 'data');
  const holding = { ...fs, promises: { ...fs.promises, rm: async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } } };
  const target = await output.commit(temp, dir, 'Name', '.epub', holding);
  assert.equal(path.basename(target), 'Name.epub'); assert.equal(fs.readFileSync(target, 'utf8'), 'data');
  assert.equal(fs.existsSync(path.join(dir, 'Name (2).epub')), false);
});

test('at the end of the program (disposeSync) a conversion in progress is taken away at once: its temporary comic file, its half-filled folder of pictures, its session folder', async () => {
  const dir = tmp(), svc = service({ tmpRoot: path.join(tmp(), 'leaf-convert') }), a = (await svc.addPaths([put(dir, 'Comic.pdf', '%PDF-1.4')], 'pdf')).added[0].token, b = (await svc.addPaths([put(dir, 'Pages.pdf', '%PDF-1.4')], 'pdf')).added[0].token;
  const one = await svc.begin({ conversion: 'pdf-cbz', tokens: [a], output: { mode: 'beside' }, options: {}, pageCount: 5 });
  const two = await svc.begin({ conversion: 'pdf-images', tokens: [b], output: { mode: 'beside' }, options: {}, pageCount: 5 });
  await svc.putPage(one.id, 0, png(30, 30), 'png'); await svc.putPage(two.id, 0, png(30, 30), 'png');
  assert.ok(fs.readdirSync(dir).some(name => /leaf-part$/.test(name)) && fs.existsSync(path.join(dir, 'Pages')));
  svc.disposeSync();
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Comic.pdf', 'Pages.pdf']);
});

// ---- EPUB from sections (what the window gets out of a MOBI)
// A strict check of what an XML parser would say: every tag closed in order, no prefix that is not declared, no character that XML forbids.
function strictXml(text) {
  const body = text.replace(/<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/g, ''), stack = [];
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body), 'a character that XML does not allow');
  for (const match of body.matchAll(/<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>/g)) {
    const [, closing, name, attrs, selfClosing] = match;
    if (name.includes(':') && !/^(epub|xml|dc|opf)/.test(name)) assert.fail('an undeclared prefix: ' + name);
    if (closing) assert.equal(stack.pop(), name, 'a closing tag that does not match: ' + name); else if (!selfClosing) stack.push(name);
  }
  assert.deepEqual(stack, [], 'tags left open');
}
const xhtmlFiles = zip => zip.names.filter(name => /\.xhtml$/.test(name) && !/nav\.xhtml$|cover\.xhtml$/.test(name));

test('sections of sloppy HTML (Word and Mobipocket tags, control characters, tags left open, loose text) become well-formed XHTML', () => {
  const html = '<h1 id="x1">One</h1><p>Hello <o:p></o:p>world ' + String.fromCharCode(1) + String.fromCharCode(11) + ' ctrl<br>next <mbp:nu>wrapped</mbp:nu> <st1:place>Paris</st1:place><img recindex="00001" src="../images/img0001.jpg"><font color="red">red</font></p><p>Second paragraph left open<blockquote>quoted</blockquote>loose text <a filepos="0000000123">dead link</a> <a href="http://example.com/?a=1&b=2">live</a>';
  const zip = zipio.readZip(writeEpubFromSections({ meta: { title: 'T' }, sections: [{ title: 'One', html }], resources: [{ name: 'img0001.jpg', type: 'image/jpeg', data: JPEG }], toc: [], cover: '' }));
  const files = xhtmlFiles(zip); assert.ok(files.length >= 1);
  for (const name of files) {
    const text = zip.read(name).toString('utf8'); strictXml(text);
    assert.ok(!/o:p|mbp:|st1:|filepos|recindex|<font/.test(text), 'junk markup is gone: ' + text.slice(text.indexOf('<body>'), text.indexOf('<body>') + 200));
    assert.match(text, /Hello world/); assert.match(text, /Paris/); assert.match(text, /wrapped/); assert.match(text, /loose text/); assert.match(text, /dead link/); assert.match(text, /href="http:\/\/example\.com\/\?a=1&amp;b=2"/);
    assert.match(text, /<img src="\.\.\/images\/img0001\.jpg" alt=""\/>/);
  }
});

test('a long section is cut at the boundaries of elements: every file is well-formed, a container that is too big is cut inside and copied (its id only once), and nothing is lost', () => {
  const filler = 'x'.repeat(1000), paragraphs = Array.from({ length: 700 }, (_, i) => '<p id="p' + i + '">' + i + ' ' + filler + '</p>').join('');
  const zip = zipio.readZip(writeEpubFromSections({ meta: { title: 'Big' }, sections: [{ title: 'Big', html: '<div id="wrap" class="book">' + paragraphs + '</div>' }], resources: [], toc: [], cover: '' }));
  const files = xhtmlFiles(zip); assert.ok(files.length >= 3, 'cut in ' + files.length + ' files');
  let seen = 0, wraps = 0;
  for (const name of files) { const text = zip.read(name).toString('utf8'); strictXml(text); assert.ok(Buffer.byteLength(text) <= 310 * 1024, name + ' is ' + Buffer.byteLength(text)); seen += (text.match(/<p id="p\d+">/g) || []).length; wraps += (text.match(/id="wrap"/g) || []).length; assert.match(text, /<div class="book"|<div id="wrap" class="book"/, 'each piece is in a copy of the container'); }
  assert.equal(seen, 700, 'no paragraph lost or doubled'); assert.equal(wraps, 1, 'the id of the container is only once in the book');
});

test('contents entries find the file that holds their anchor, also when the section was cut; an entry without an anchor goes to the start of its section; levels that skip one are brought to one step', () => {
  const body = i => '<p>' + 'y'.repeat(1000) + '</p><h2 id="c' + i + '">Chapter ' + i + '</h2>';
  const html = Array.from({ length: 700 }, (_, i) => body(i)).join('');
  const toc = [{ title: 'First', level: 1, section: 0, anchor: 'c0' }, { title: 'Middle', level: 4, section: 0, anchor: 'c350' }, { title: 'Last', level: 4, section: 0, anchor: 'c699' }, { title: 'Whole', level: 1, section: 1 }];
  const zip = zipio.readZip(writeEpubFromSections({ meta: { title: 'T' }, sections: [{ title: 'Long', html }, { title: 'Second', html: '<p>short</p>' }], resources: [], toc, cover: '' }));
  const nav = zip.read('OEBPS/nav.xhtml').toString('utf8'), links = [...nav.matchAll(/<a href="([^"#]+)(?:#([^"]*))?">([^<]*)<\/a>/g)].map(m => ({ file: m[1], id: m[2], title: m[3] }));
  assert.deepEqual(links.map(l => l.title), ['First', 'Middle', 'Last', 'Whole']);
  for (const link of links.slice(0, 3)) { const text = zip.read('OEBPS/' + link.file).toString('utf8'); assert.ok(text.includes('id="' + link.id + '"'), link.title + ' points at ' + link.file + '#' + link.id + ' which is not in that file'); }
  assert.notEqual(links[0].file, links[2].file, 'the chapters really are in different files');
  assert.equal(links[3].id, undefined); assert.match(links[3].file, /text\/s000\d\.xhtml/);
  assert.match(nav, /<li><a href="[^"]*">First<\/a><ol><li><a href="[^"]*">Middle<\/a>/, 'level 4 under level 1 is one step down'); assert.ok(!/<ol><li><ol>/.test(nav));
  const ncx = zip.read('OEBPS/toc.ncx').toString('utf8'); assert.match(ncx, /name="dtb:depth" content="3"/, 'the depth the contents really have: 1, then 4 as one step down (2), then 4 again under that one (3)');
});

test('a heading that starts a new file is listed in that file, not in the one before (EPUB made from a document)', () => {
  const doc = emptyDoc(); doc.meta = { title: 'Split' };
  const blocks = []; for (let i = 0; i < 400; i++) { blocks.push({ t: 'heading', level: 1, id: 'h' + i, runs: [{ text: 'Head ' + i }] }); blocks.push({ t: 'para', runs: [{ text: 'z'.repeat(2000) }] }); }
  doc.sections.push({ id: 's', title: 'S', blocks });
  const zip = zipio.readZip(writeEpub(doc)), nav = zip.read('OEBPS/nav.xhtml').toString('utf8');
  const links = [...nav.matchAll(/<a href="([^"#]+)#([^"]*)">/g)].map(m => ({ file: m[1], id: m[2] }));
  assert.ok(links.length >= 100);
  for (const link of links) assert.ok(zip.read('OEBPS/' + link.file).toString('utf8').includes('id="' + link.id + '"'), link.id + ' is not in ' + link.file);
});

test('MOBI contents of a book with several chapters in one file point at the chapters, not all at the start of the file', () => {
  const doc = emptyDoc(); doc.meta = { title: 'One File' };
  doc.sections.push({ id: 's0', title: 'All', blocks: [1, 2, 3].flatMap(n => [{ t: 'heading', level: 2, id: 'c' + n, runs: [{ text: 'Chapter ' + n }] }, { t: 'para', runs: [{ text: 'Words of chapter ' + n + '. '.repeat(1) + 'w '.repeat(300) }] }]) });
  doc.toc = [1, 2, 3].map(n => ({ title: 'Chapter ' + n, level: 1, section: 0, anchor: 'c' + n }));
  const mobi = readMobi(writeMobi(doc)), links = [...mobi.text.matchAll(/<a filepos=(\d{10})>([^<]*)<\/a>/g)].map(m => ({ at: Number(m[1]), title: m[2] }));
  assert.deepEqual(links.map(l => l.title), ['Chapter 1', 'Chapter 2', 'Chapter 3']); assert.equal(new Set(links.map(l => l.at)).size, 3, 'three different places');
  for (const link of links) assert.ok(mobi.bytes.toString('utf8', link.at, link.at + 40).includes('<h2>' + link.title + '</h2>'), link.title + ' lands on ' + mobi.bytes.toString('utf8', link.at, link.at + 40));
  const without = emptyDoc(); without.meta = { title: 'Plain' }; without.sections.push({ id: 's', title: 'Only', blocks: [{ t: 'para', runs: [{ text: 'text' }] }] }); without.toc = [{ title: 'Only', level: 1, section: 0 }];
  assert.doesNotThrow(() => readMobi(writeMobi(without)), 'an entry without an anchor still goes to the start of its section');
});

test('the page helpers: notes of a run are listed (a few lines, with a count of the rest), a MOBI says in its header whether it is protected', () => {
  const rows = [{ state: 'done', name: 'a.docx', notes: ['Equations were left out.'] }, { state: 'error', name: 'b.docx', notes: ['not shown'] }, { state: 'done', name: 'c.docx' }];
  assert.deepEqual(notesText(rows), ['a.docx: Equations were left out.']);
  const many = [{ state: 'done', name: 'x', notes: Array.from({ length: 9 }, (_, i) => 'n' + i) }]; const lines = notesText(many); assert.equal(lines.length, 6); assert.equal(lines[5], '... and 4 more notes.');
  const header = encryption => { const b = new Uint8Array(200); const view = new DataView(b.buffer); b.set(Buffer.from('BOOKMOBI'), 60); view.setUint16(76, 2); view.setUint32(78, 100); view.setUint16(100 + 12, encryption); return b; };
  assert.equal(mobiEncryption(header(0)), 0); assert.equal(mobiEncryption(header(1)), 1); assert.equal(mobiEncryption(header(2)), 2);
  assert.equal(mobiEncryption(new Uint8Array(10)), 0); assert.equal(mobiEncryption(new Uint8Array(200)), 0, 'not a MOBI: not for this check to say');
  const real = writeMobi(Object.assign(emptyDoc(), { meta: { title: 'Real' }, sections: [{ id: 's', title: 'S', blocks: [{ t: 'para', runs: [{ text: 'x' }] }] }] })); assert.equal(mobiEncryption(new Uint8Array(real.buffer, real.byteOffset, Math.min(real.length, 16384))), 0, 'the file Leaf writes is not protected');
});
