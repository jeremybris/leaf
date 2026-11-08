// Run with: node --test
// The Convert tab's service: chosen files, conversions from bytes (in a worker thread and in process), names that never overwrite, sessions for comics, pictures and PDFs, and cancelling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const zipPath = ['../src/main/zip/zip-reader.cjs', '../../src/src/main/zip/zip-reader.cjs'].map(p => path.resolve(here, p)).find(p => fs.existsSync(p));
const { createZipReader } = require(zipPath);
const zipio = require('../src/main/convert/zip.cjs');
const { createConvertService, ServiceError } = require('../src/main/convert/service.cjs');
const { createWorkerRunner, inProcessRunner } = require('../src/main/convert/runner.cjs');
const formats = require('../src/main/convert/formats.cjs');
const { writeEpub } = require('../src/main/convert/epub-write.cjs');
const { readEpub } = require('../src/main/convert/epub-read.cjs');
const { writeDocx } = require('../src/main/convert/docx-write.cjs');
const { readDocx } = require('../src/main/convert/docx-read.cjs');
const { writeRtf } = require('../src/main/convert/rtf-write.cjs');
const { readDoc } = require('../src/main/convert/doc-read.cjs');
const { writeMobi } = require('../src/main/convert/mobi-write.cjs');
const { emptyDoc, docText } = require('../src/main/convert/docmodel.cjs');
const { kepubToEpub, isKepub } = require('../src/main/convert/kepub.cjs');
const { PdfFileWriter } = require('../src/main/convert/pdf-write.cjs');

const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAUEBAQEAwUEBAQGBQUGCA0ICAcHCBALDAkNExAUExIQEhIUFx0ZFBYcFhISGiMaHB4fISEhFBkkJyQgJh0gISD/2wBDAQUGBggHCA8ICA8gFRIVICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICD/wAARCAAQABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDw+x8KdP3f6V01j4U6fuv0r1Kx8KdP3f6V01j4U6fuv0r01j4U6fu/wBK9PFcQeZ81kPFO3vHltj4U6fuv0or3mx8KdP3f6UV8zV4g97c/bsDxT+5XvH/2Q==', 'base64');
const GIF = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
const png = (width = 60, height = 40) => { const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(zipio.crc32(body), 8 + data.length); return o; }; const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2; const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 150)]); return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]); };
const P = text => ({ t: 'para', runs: [{ text }] });
const book = () => { const doc = emptyDoc(); doc.meta = { title: 'Service Test', authors: ['Ann'], language: 'en' }; doc.sections.push({ id: 's0', title: 'One', blocks: [{ t: 'heading', level: 1, runs: [{ text: 'One' }] }, P('Hello there. This is the first chapter.')] }, { id: 's1', title: 'Two', blocks: [{ t: 'heading', level: 1, runs: [{ text: 'Two' }] }, P('And the second chapter has more words.')] }); return doc; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-svc-'));
const service = (over = {}) => createConvertService({ tmpRoot: tmp(), runner: inProcessRunner, zipReader: createZipReader(), ...over });
const put = (dir, name, data) => { const file = path.join(dir, name); fs.writeFileSync(file, data); return file; };

test('formats: the sixteen conversions, each with its engine; options only where they apply; file names of the kinds', () => {
  assert.deepEqual(formats.CONVERSIONS.map(c => c.id), ['doc-epub', 'doc-kepub', 'docx-epub', 'docx-kepub', 'epub-doc', 'epub-docx', 'epub-kepub', 'kepub-doc', 'kepub-docx', 'kepub-epub', 'kepub-mobi', 'mobi-kepub', 'pdf-cbz', 'pdf-images', 'cbz-pdf', 'images-pdf']);
  assert.deepEqual(formats.CONVERSIONS.filter(c => c.engine !== 'bytes').map(c => c.id), ['mobi-kepub', 'pdf-cbz', 'pdf-images', 'cbz-pdf', 'images-pdf']);
  assert.deepEqual(formats.cleanOptions(formats.conversionById('pdf-cbz'), { dpi: 999, imageFormat: 'png', evil: 1 }), { dpi: 150, imageFormat: 'png' }); assert.deepEqual(formats.cleanOptions(formats.conversionById('doc-epub'), { dpi: 300 }), {}); assert.deepEqual(formats.cleanOptions(formats.conversionById('epub-kepub'), { kepubName: 'kepub' }), { kepubName: 'kepub' });
  assert.equal(formats.formatOfName('A Book.KEPUB.EPUB', 'kepub'), 'kepub'); assert.equal(formats.formatOfName('a.kepub', 'kepub'), 'kepub'); assert.equal(formats.formatOfName('a.epub', 'kepub'), ''); assert.equal(formats.baseName('Dune.kepub.epub', 'kepub'), 'Dune'); assert.equal(formats.baseName('A.b.docx', 'docx'), 'A.b');
  assert.equal(formats.outputExtension('kepub', { kepubName: 'kepub' }), '.kepub'); assert.equal(formats.outputExtension('kepub', {}), '.kepub.epub'); assert.equal(formats.outputExtension('doc', {}), '.doc');
  const d = formats.describe(); assert.equal(d.conversions.length, 16); assert.ok(d.formats.images.extensions.includes('.webp'));
});

test('files: only existing files of the right kind are taken (a .kepub.epub too), each gets a token, and a file is not listed twice', async () => {
  const dir = tmp(), svc = service(); const a = put(dir, 'Dune.kepub.epub', 'x'), b = put(dir, 'Other.epub', 'x'); fs.mkdirSync(path.join(dir, 'folder'));
  const result = await svc.addPaths([a, b, path.join(dir, 'missing.epub'), path.join(dir, 'folder')], 'kepub');
  assert.equal(result.added.length, 1); assert.equal(result.added[0].name, 'Dune.kepub.epub'); assert.equal(svc.sourcePath(result.added[0].token), a); assert.equal(result.rejected.length, 3); assert.match(result.rejected.find(r => r.name === 'Other.epub').reason, /not a KEPUB/);
  const again = await svc.addPaths([a], 'kepub'); assert.equal(again.added[0].token, result.added[0].token); assert.equal(svc.status().files, 1); svc.forget([again.added[0].token]); assert.equal(svc.sourcePath(again.added[0].token), null);
  assert.equal(svc.sourcePath('nope'), null);
});

test('run: a conversion is written next to the original under its name with the new extension, never over a file that is there; a chosen folder is used; wrong requests are refused', async () => {
  const dir = tmp(), out = tmp(), svc = service(); const epub = put(dir, 'My Book.epub', writeEpub(book()));
  const { added } = await svc.addPaths([epub], 'epub'), token = added[0].token;
  const first = await svc.run({ conversion: 'epub-docx', token, output: { mode: 'beside' } }); assert.equal(first.output, path.join(dir, 'My Book.docx')); assert.ok(docText(readDocx(fs.readFileSync(first.output))).includes('the first chapter'));
  const second = await svc.run({ conversion: 'epub-docx', token, output: { mode: 'beside' } }); assert.equal(second.name, 'My Book (2).docx'); assert.equal(fs.readdirSync(dir).filter(n => n.endsWith('.docx')).length, 2); assert.ok(!fs.readdirSync(dir).some(n => n.endsWith('.leaf-part')), 'no temporary file is left');
  const doc = await svc.run({ conversion: 'epub-doc', token, output: { mode: 'folder', folder: out } }); assert.equal(doc.output, path.join(out, 'My Book.doc')); assert.ok(docText(readDoc(fs.readFileSync(doc.output))).includes('second chapter'), 'the .doc is read back by the .doc reader (as RTF)');
  const kep = await svc.run({ conversion: 'epub-kepub', token, output: { mode: 'folder', folder: out } }); assert.equal(kep.name, 'My Book.kepub.epub'); assert.equal(isKepub(fs.readFileSync(kep.output)), true);
  const plain = await svc.run({ conversion: 'epub-kepub', token, output: { mode: 'folder', folder: out }, options: { kepubName: 'kepub' } }); assert.equal(plain.name, 'My Book.kepub');
  const mobi = await svc.run({ conversion: 'kepub-mobi', token: (await svc.addPaths([kep.output], 'kepub')).added[0].token, output: { mode: 'folder', folder: out } }); assert.equal(mobi.name, 'My Book.mobi'); assert.equal(fs.readFileSync(mobi.output).toString('latin1', 60, 68), 'BOOKMOBI');
  const back = await svc.run({ conversion: 'kepub-epub', token: (await svc.addPaths([kep.output], 'kepub')).added[0].token, output: { mode: 'folder', folder: out } }); assert.equal(back.name, 'My Book.epub'); assert.equal(isKepub(fs.readFileSync(back.output)), false);
  assert.equal(svc.isOutput(first.output), true); assert.equal(svc.isOutput(epub), false);
  await assert.rejects(() => svc.run({ conversion: 'pdf-cbz', token }), /cannot be run this way/); await assert.rejects(() => svc.run({ conversion: 'epub-docx', token: 'nope' }), /not in the list/); await assert.rejects(() => svc.run({ conversion: 'epub-docx', token, output: { mode: 'folder', folder: path.join(out, 'gone') } }), /does not exist/);
});

test('run: Word documents, Word 97-2003 files (binary and RTF) and EPUBs of every kind convert both ways; a file that is not what it says is refused with a plain sentence', async () => {
  const dir = tmp(), svc = service(); const make = async (name, data, from) => (await svc.addPaths([put(dir, name, data)], from)).added[0].token;
  const docx = await make('Letter.docx', writeDocx(book()), 'docx'), rtfdoc = await make('Old.doc', writeRtf(book()), 'doc');
  for (const [conversion, token, ext, check] of [['docx-epub', docx, '.epub', buf => readEpub(buf)], ['docx-kepub', docx, '.kepub.epub', buf => readEpub(buf)], ['doc-epub', rtfdoc, '.epub', buf => readEpub(buf)], ['doc-kepub', rtfdoc, '.kepub.epub', buf => readEpub(buf)]]) {
    const result = await svc.run({ conversion, token, output: { mode: 'beside' } }); assert.ok(result.name.endsWith(ext), result.name); assert.ok(docText(check(fs.readFileSync(result.output))).includes('And the second chapter'), conversion);
  }
  const bad = await make('Bad.docx', Buffer.from('this is not a zip file at all, really'), 'docx'); await assert.rejects(() => svc.run({ conversion: 'docx-epub', token: bad, output: { mode: 'beside' } }), /not a ZIP|could not be read|not look like/);
  const empty = await make('Empty.epub', Buffer.alloc(0), 'epub'); await assert.rejects(() => svc.run({ conversion: 'epub-docx', token: empty, output: { mode: 'beside' } }), /empty/);
  const word = await make('Prot.doc', Buffer.from('plain text pretending to be a doc'), 'doc'); await assert.rejects(() => svc.run({ conversion: 'doc-epub', token: word, output: { mode: 'beside' } }), /not a Word 97-2003/);
  assert.deepEqual(fs.readdirSync(dir).filter(n => /^(Bad|Empty|Prot)\./.test(n)).sort(), ['Bad.docx', 'Empty.epub', 'Prot.doc'], 'a failed conversion writes nothing (only the three files that were chosen are there)');
});

test('run in a worker thread: the same conversion gives the same file, a bad file is reported from the thread, and cancel ends the thread', async () => {
  const dir = tmp(), runner = createWorkerRunner({ workerPath: path.resolve(here, '../src/main/convert/worker.cjs') }), svc = service({ runner });
  const token = (await svc.addPaths([put(dir, 'W.epub', writeEpub(book()))], 'epub')).added[0].token;
  const result = await svc.run({ conversion: 'epub-docx', token, output: { mode: 'beside' } }); assert.ok(docText(readDocx(fs.readFileSync(result.output))).includes('first chapter'));
  const bad = (await svc.addPaths([put(dir, 'B.epub', Buffer.from('nope, not an epub'))], 'epub')).added[0].token; await assert.rejects(() => svc.run({ conversion: 'epub-docx', token: bad, output: { mode: 'beside' } }), /not a ZIP/);
  let stopped = false; const slow = service({ runner: ({ job }) => new Promise((resolve, reject) => { job.stop = () => { stopped = true; reject(new Error('x')); }; }) });
  const t2 = (await slow.addPaths([put(dir, 'S.epub', writeEpub(book()))], 'epub')).added[0].token; const running = slow.run({ conversion: 'epub-docx', token: t2, output: { mode: 'beside' } }).catch(error => error);
  await new Promise(r => setTimeout(r, 30)); assert.equal(slow.status().running, true); await assert.rejects(() => slow.run({ conversion: 'epub-docx', token: t2, output: { mode: 'beside' } }), /already running/); slow.cancel(); const error = await running; assert.equal(stopped, true); assert.equal(error.code, 'cancelled'); assert.equal(slow.status().running, false);
});

test('session pdf -> comic: pages arrive in order and the CBZ is written whole at the end; out-of-order pages, a missing page and an abort leave nothing behind', async () => {
  const dir = tmp(), svc = service(); const pdf = put(dir, 'Comic Book.pdf', '%PDF-1.4 fake'), token = (await svc.addPaths([pdf], 'pdf')).added[0].token;
  const s = await svc.begin({ conversion: 'pdf-cbz', tokens: [token], output: { mode: 'beside' }, pageCount: 3 }); assert.equal(s.kind, 'cbz');
  await assert.rejects(() => svc.putPage(s.id, 1, JPEG, 'jpg'), /in order/); await svc.putPage(s.id, 0, JPEG, 'jpg'); await svc.putPage(s.id, 1, png(), 'png'); await assert.rejects(() => svc.finish(s.id), /Not every page/);
  assert.equal(fs.readdirSync(dir).some(n => n.endsWith('.cbz')), false, 'nothing yet under the final name');
  const s2 = await svc.begin({ conversion: 'pdf-cbz', tokens: [token], output: { mode: 'beside' }, pageCount: 3 }); for (let i = 0; i < 3; i++) await svc.putPage(s2.id, i, i === 1 ? png() : JPEG, i === 1 ? 'png' : 'jpg');
  const done = await svc.finish(s2.id); assert.equal(done.name, 'Comic Book.cbz'); const zip = zipio.readZip(fs.readFileSync(done.output)); assert.deepEqual(zip.names, ['001.jpg', '002.png', '003.jpg']); assert.ok(zip.read('001.jpg').equals(JPEG));
  assert.deepEqual(fs.readdirSync(dir).filter(n => n.endsWith('.leaf-part')), [], 'no temporary file'); const s3 = await svc.begin({ conversion: 'pdf-cbz', tokens: [token], output: { mode: 'beside' }, pageCount: 2 }); await svc.putPage(s3.id, 0, JPEG, 'jpg'); await svc.abortSession(s3.id); assert.deepEqual(fs.readdirSync(dir).sort(), ['Comic Book.cbz', 'Comic Book.pdf']);
  await assert.rejects(() => svc.begin({ conversion: 'pdf-cbz', tokens: [token], pageCount: 0 }), /no pages/); await assert.rejects(() => svc.putPage('nope', 0, JPEG, 'jpg'), /not running/);
});

test('session pdf -> pictures: a folder of numbered pictures next to the PDF, named like it (never over a folder that is there)', async () => {
  const dir = tmp(), svc = service(); const token = (await svc.addPaths([put(dir, 'Book.pdf', '%PDF-')], 'pdf')).added[0].token;
  for (const folder of ['Book', 'Book (2)']) { const s = await svc.begin({ conversion: 'pdf-images', tokens: [token], output: { mode: 'beside' }, pageCount: 2 }); await svc.putPage(s.id, 0, png(), 'png'); await svc.putPage(s.id, 1, png(), 'png'); const done = await svc.finish(s.id); assert.equal(done.name, folder); assert.deepEqual(fs.readdirSync(done.output), ['001.png', '002.png']); assert.equal(done.folder, true); }
  const s = await svc.begin({ conversion: 'pdf-images', tokens: [token], output: { mode: 'beside' }, pageCount: 2 }); await svc.putPage(s.id, 0, png(), 'png'); await svc.abortSession(s.id); assert.deepEqual(fs.readdirSync(dir).sort(), ['Book', 'Book (2)', 'Book.pdf'], 'an aborted conversion removes its folder');
});

test('session comic -> PDF: pictures are listed in natural order with what the PDF can take as it is; the ones it cannot are replaced by the window; the PDF has every page', async () => {
  const dir = tmp(), svc = service(); const writer = await zipio.ZipFileWriter.create(path.join(dir, 'Story.cbz'));
  await writer.add('page10.png', png(20, 30)); await writer.add('page2.jpg', JPEG); await writer.add('page1.gif', GIF); await writer.add('__MACOSX/page1.jpg', JPEG); await writer.add('notes.txt', 'x'); await writer.add('Thumbs.db', 'x'); await writer.close();
  const token = (await svc.addPaths([path.join(dir, 'Story.cbz')], 'cbz')).added[0].token;
  const s = await svc.begin({ conversion: 'cbz-pdf', tokens: [token], output: { mode: 'beside' }, options: { pageSize: 'image' } }); assert.equal(s.kind, 'pdf'); assert.equal(s.count, 3);
  const list = await svc.images(s.id); assert.deepEqual(list.map(i => i.name), ['page1.gif', 'page2.jpg', 'page10.png']); assert.deepEqual(list.map(i => i.embeddable), [false, true, true]); assert.match(list[0].reason, /GIF/);
  await assert.rejects(() => svc.finish(s.id), /GIF/); await assert.rejects(() => svc.finish(s.id), /not running/, 'a finished session is gone, even when it failed');
  const s2 = await svc.begin({ conversion: 'cbz-pdf', tokens: [token], output: { mode: 'beside' } }); await svc.images(s2.id); assert.ok((await svc.image(s2.id, 0)).equals(GIF));
  await assert.rejects(() => svc.replaceImage(s2.id, 0, GIF), /cannot go into a PDF/); await svc.replaceImage(s2.id, 0, png(10, 10)); assert.equal((await svc.images(s2.id))[0].embeddable, true);
  const done = await svc.finish(s2.id); assert.equal(done.name, 'Story.pdf'); assert.equal(done.pages, 3); const bytes = fs.readFileSync(done.output); assert.equal(bytes.toString('latin1', 0, 8), '%PDF-1.5'); assert.equal((bytes.toString('latin1').match(/\/Type \/Page /g) || []).length, 3);
  assert.deepEqual(fs.readdirSync(dir).filter(n => n.endsWith('.leaf-part')), []);
});

test('session pictures -> PDF: the chosen pictures become one PDF named after their folder, in natural order; a picture that cannot be read is reported', async () => {
  const dir = tmp(), svc = service(), sub = path.join(dir, 'Holiday'); fs.mkdirSync(sub);
  const tokens = []; for (const [name, data] of [['b10.png', png()], ['b2.jpg', JPEG], ['b1.png', png(30, 30)]]) tokens.push((await svc.addPaths([put(sub, name, data)], 'images')).added[0].token);
  const s = await svc.begin({ conversion: 'images-pdf', tokens, output: { mode: 'folder', folder: dir }, options: { pageSize: 'a4' } }); const list = await svc.images(s.id); assert.deepEqual(list.map(i => i.name), ['b1.png', 'b2.jpg', 'b10.png']);
  const done = await svc.finish(s.id); assert.equal(done.name, 'Holiday.pdf'); assert.equal(done.output, path.join(dir, 'Holiday.pdf')); assert.equal(done.pages, 3);
  const gone = put(sub, 'gone.png', png()), t = (await svc.addPaths([gone], 'images')).added[0].token; fs.rmSync(gone); const s2 = await svc.begin({ conversion: 'images-pdf', tokens: [t], output: { mode: 'folder', folder: dir } }); const l2 = await svc.images(s2.id); assert.equal(l2[0].broken, true); await assert.rejects(() => svc.finish(s2.id), /could not be put into the PDF|ENOENT|unreadable/);
});

test('session pictures -> PDF, one picture at a time ("one PDF" unchecked): each PDF is named after its picture, not after the folder, and a name that is taken gets "(2)"', async () => {
  const dir = tmp(), svc = service(), sub = path.join(dir, 'Loose'); fs.mkdirSync(sub);
  const names = [];
  for (const name of ['one.png', 'two.jpg']) { const token = (await svc.addPaths([put(sub, name, name.endsWith('jpg') ? JPEG : png())], 'images')).added[0].token; const s = await svc.begin({ conversion: 'images-pdf', tokens: [token], output: { mode: 'beside' }, options: {} }); names.push((await svc.finish(s.id)).name); }
  const again = (await svc.addPaths([path.join(sub, 'one.png')], 'images')).added[0].token, s3 = await svc.begin({ conversion: 'images-pdf', tokens: [again], output: { mode: 'beside' }, options: {} });
  names.push((await svc.finish(s3.id)).name);
  assert.deepEqual(names, ['one.pdf', 'two.pdf', 'one (2).pdf']); assert.deepEqual(fs.readdirSync(sub).sort(), ['one (2).pdf', 'one.pdf', 'one.png', 'two.jpg', 'two.pdf']);
});

test('session mobi -> kepub: the window hands over the text and pictures of a MOBI and the program writes a KEPUB that reads back with them', async () => {
  const dir = tmp(), svc = service(); const token = (await svc.addPaths([put(dir, 'Kindle Book.mobi', writeMobi(book()))], 'mobi')).added[0].token;
  const s = await svc.begin({ conversion: 'mobi-kepub', tokens: [token], output: { mode: 'beside' } }); assert.equal(s.kind, 'package');
  await svc.putResource(s.id, 'img0001.png', 'image/png', png()); svc.putPackage(s.id, { meta: { title: 'From Mobi', authors: ['Zed'], language: 'en' }, sections: [{ title: 'Start', html: '<h1>Start</h1><p>Hello from the Kindle book. It has a picture: <img src="../images/img0001.png" alt="p"/></p>' }, { title: 'End', html: '<h1>End</h1><p>The last words.</p>' }], toc: [{ title: 'Start', level: 1, section: 0 }, { title: 'End', level: 1, section: 1 }], cover: 'img0001.png' });
  const done = await svc.finish(s.id); assert.equal(done.name, 'Kindle Book.kepub.epub'); const data = fs.readFileSync(done.output); assert.equal(isKepub(data), true);
  const doc = readEpub(data); assert.equal(doc.meta.title, 'From Mobi'); assert.ok(docText(doc).includes('The last words.')); assert.ok(doc.cover, 'the cover'); assert.equal(doc.sections.flatMap(x => x.blocks).filter(b => b.t === 'image' || (b.runs || []).some(r => r.image)).length >= 1, true, 'the picture');
  const empty = await svc.begin({ conversion: 'mobi-kepub', tokens: [token], output: { mode: 'beside' } }); svc.putPackage(empty.id, { sections: [{ title: 'x', html: '<p> </p>' }] }); await assert.rejects(() => svc.finish(empty.id), /no text/);
});

test('dispose: running sessions are abandoned and the temporary folder goes; stale temporary folders of programs that are gone are swept', async () => {
  const root = tmp(), svc = service({ tmpRoot: root }), dir = tmp(); const token = (await svc.addPaths([put(dir, 'x.cbz', 'x')], 'cbz')).added[0].token;
  fs.mkdirSync(path.join(root, '99999999'), { recursive: true }); fs.writeFileSync(path.join(root, '99999999', 'junk'), 'x'); fs.mkdirSync(path.join(root, String(process.pid)), { recursive: true });
  await svc.sweepStale(); assert.equal(fs.existsSync(path.join(root, '99999999')), false, 'a dead program\'s folder is swept'); assert.equal(fs.existsSync(path.join(root, String(process.pid))), true, 'this program\'s is not');
  const pdf = (await svc.addPaths([put(dir, 'a.pdf', '%PDF')], 'pdf')).added[0].token; const s = await svc.begin({ conversion: 'pdf-cbz', tokens: [pdf], output: { mode: 'beside' }, pageCount: 2 }); await svc.putPage(s.id, 0, JPEG, 'jpg');
  await svc.dispose(); assert.equal(svc.status().sessions, 0); assert.equal(fs.existsSync(path.join(root, String(process.pid))), false); assert.deepEqual(fs.readdirSync(dir).filter(n => n.endsWith('.cbz') && n !== 'x.cbz'), []); await assert.rejects(() => svc.begin({ conversion: 'pdf-cbz', tokens: [pdf], pageCount: 1 }), /closing/); void token; void kepubToEpub; void PdfFileWriter; void ServiceError;
});
