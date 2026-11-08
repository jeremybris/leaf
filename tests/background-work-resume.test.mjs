// Run with: node --test
// 1.9.16: work done in the background is kept when Leaf is closed and goes on at the next start - the pages of a book being coloured (colour-copies.cjs), and the line of work with its hooks (findings.cjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createColourCopies, intactPage, fingerprintOf } = require('../src/main/colour-copies.cjs');
const { createFindings } = require('../src/main/findings.cjs');
const { ZipFileWriter, readZip } = require('../src/main/convert/zip.cjs');
const { PdfFileWriter } = require('../src/main/convert/pdf-write.cjs');
const { markedUpCopyName } = require('../src/main/marked-up-copies.cjs');
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-resume-'));
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// A "run" of the program: its own colour-copies over the same folder. A new run after a quit knows nothing of the old one except what is on the disk.
function run(root, book, library) {
  const asked = [], saved = [];
  const copies = createColourCopies({ dir: path.join(root, 'colorizing'), zipWriter: ZipFileWriter, pdfWriter: PdfFileWriter, ask: job => asked.push(job),
    saveCopy: async (b, ext, kind, write) => { const target = path.join(library, markedUpCopyName(path.basename(b.path), 1, ext, kind)); await write(target); saved.push(target); return { path: target, name: path.basename(target), id: 'copy1' }; } });
  return { copies, asked, saved };
}
function setup(extra = {}) {
  const root = tempDir(), library = path.join(root, 'library'); fs.mkdirSync(library);
  const book = { id: 'b1', title: 'Akira', filename: 'Akira.cbz', format: 'CBZ', path: path.join(library, 'Akira.cbz'), bytes: 4000, modified: 1700000000000, ...extra }; fs.writeFileSync(book.path, 'original');
  return { root, library, book };
}

test('a page is whole only when it has its end: a JPEG its FFD9, a PNG its IEND, a WebP its RIFF length', () => {
  assert.ok(intactPage(JPEG, 'jpg') && intactPage(PNG, 'png')); assert.ok(!intactPage(JPEG.subarray(0, JPEG.length - 4), 'jpg') && !intactPage(PNG.subarray(0, PNG.length - 6), 'png'), 'cut by the end of the program');
  assert.ok(!intactPage(Buffer.alloc(0), 'jpg') && !intactPage(null, 'png') && !intactPage(Buffer.from('tiny'), 'jpg'));
  const webp = Buffer.alloc(30); webp.write('RIFF', 0, 'latin1'); webp.writeUInt32LE(22, 4); webp.write('WEBP', 8, 'latin1'); assert.ok(intactPage(webp, 'webp')); webp.writeUInt32LE(900, 4); assert.ok(!intactPage(webp, 'webp'), 'the file is shorter than it says');
  assert.equal(fingerprintOf({ id: 'a', bytes: 5, modified: 7 }), 'a|5|7');
});

test('a colouring cut short by closing Leaf goes on at the next start from the pages that were kept: the pages are not made again, the copy has every page in order', async () => {
  const { root, library, book } = setup(), first = run(root, book, library);
  await first.copies.start(book); await first.copies.page('b1', { index: 0, total: 4, name: 'p001.png', type: 'image/jpeg' }, JPEG); await first.copies.page('b1', { index: 2, total: 4, name: 'p003.png', type: 'image/jpeg' }, JPEG);
  assert.deepEqual(first.copies.have('b1'), [0, 2]);
  // (Leaf is closed: a page being written was cut, and nothing else of the run is left)
  const folder = path.join(first.copies.dir, 'b1'); fs.writeFileSync(path.join(folder, '00001.jpg'), JPEG.subarray(0, JPEG.length - 3)); fs.writeFileSync(path.join(folder, '00003.jpg.1a2b3c4d.part'), 'half');
  const second = run(root, book, library), job = await second.copies.start(book);
  assert.deepEqual([job.state, job.done, job.total], ['queued', 2, 4], 'the pages that were whole are counted'); assert.deepEqual(second.copies.have('b1'), [0, 2]); assert.equal(second.asked.length, 1, 'the worker is asked for the rest'); assert.ok(!fs.existsSync(path.join(folder, '00001.jpg')), 'the cut page is let go, to be made again');
  await second.copies.page('b1', { index: 1, total: 4, name: 'p002.png', type: 'image/jpeg' }, JPEG); await second.copies.page('b1', { index: 3, total: 4, name: 'p004.png', type: 'image/jpeg' }, JPEG);
  const done = await second.copies.finish(book, { total: 4 }); assert.equal(done.state, 'done');
  assert.deepEqual(readZip(fs.readFileSync(second.saved[0])).names, ['p001.jpg', 'p002.jpg', 'p003.jpg', 'p004.jpg'], 'the names of the pages kept came back with them'); assert.ok(!fs.existsSync(folder), 'swept up when put together');
});

test('the pages of another file are never used: a book replaced since (its size or time differs) starts again from nothing', async () => {
  const { root, library, book } = setup(), first = run(root, book, library);
  await first.copies.start(book); await first.copies.page('b1', { index: 0, total: 3, name: 'a.jpg', type: 'image/jpeg' }, JPEG);
  const changed = { ...book, bytes: 4001 }, second = run(root, changed, library), job = await second.copies.start(changed);
  assert.deepEqual([job.done, job.total], [0, 0]); assert.deepEqual(second.copies.have('b1'), []); assert.ok(!fs.existsSync(path.join(second.copies.dir, 'b1', '00000.jpg')));
});

test('a worker that went (interrupted) can be started again with its pages; a job that is running is not interrupted twice, a finished one is left as it is; old folders nobody went on with are swept', async () => {
  const { root, library, book } = setup(), p = run(root, book, library);
  assert.equal(p.copies.interrupted('b1'), false, 'no job');
  await p.copies.start(book); await p.copies.page('b1', { index: 0, total: 2, name: 'a.jpg', type: 'image/jpeg' }, JPEG);
  assert.equal(p.copies.interrupted('b1'), true); assert.equal(p.copies.status('b1').state, 'interrupted'); assert.equal(p.copies.running(), 0); assert.equal(p.copies.interrupted('b1'), false);
  assert.equal(await p.copies.page('b1', { index: 1, total: 2, name: 'b.jpg', type: 'image/jpeg' }, JPEG), null, 'a page that comes after is not taken');
  const again = await p.copies.start(book); assert.deepEqual([again.state, again.done], ['queued', 1]); assert.equal(p.asked.length, 2);
  const old = path.join(p.copies.dir, 'old-book'); fs.mkdirSync(old); const past = new Date(Date.now() - 15 * 86400000); fs.utimesSync(old, past, past);
  assert.equal(await p.copies.sweepOld(), 1); assert.ok(!fs.existsSync(old) && fs.existsSync(path.join(p.copies.dir, 'b1')), 'the folder of a colouring in hand stays');
});

test('the line of work tells who asked when a job is done and when the worker went; a job is handed only to a long-poll that is still there; release puts a job back at the head; the job keeps where to go on and the original', async () => {
  const dir = tempDir(), findings = createFindings({ dir }), done = [], lost = [];
  findings.onDone((item, error) => done.push([item.kind, item.bookId, error])); findings.onReset(items => lost.push(items.map(item => item.kind)));
  const a = findings.ask({ bookId: 'a'.repeat(8), kind: 'colorize-book', page: null, book: { id: 'a' }, key: 'a|colorize-book', from: 12, original: { id: 'orig' } });
  assert.deepEqual([a.from, a.original], [12, { id: 'orig' }]); assert.equal(findings.ask({ bookId: 'a'.repeat(8), kind: 'colorize-book', key: 'a|colorize-book' }).id, a.id, 'the same job once');
  const taken = await findings.next(0); assert.equal(taken.id, a.id); assert.equal(findings.release(taken.id).id, a.id); assert.equal((await findings.next(0)).id, a.id, 'back at the head, handed again'); assert.equal(findings.release(999), null);
  let alive = true; const gone = findings.next(150, () => alive); alive = false;   // (the window closed while its request waited)
  findings.ask({ bookId: 'b'.repeat(8), kind: 'mono', page: null, book: {} });
  const second = await findings.next(0); assert.equal(second.kind, 'mono', 'the job was not given to the long-poll that is dead'); assert.equal(await gone, null, 'the dead request ends empty-handed at its own timeout');
  assert.equal(await findings.next(100, () => false), null, 'a request that is dead already is given nothing');
  findings.done(a.id, ''); findings.done(second.id, 'no model'); assert.deepEqual(done, [['colorize-book', 'a'.repeat(8), ''], ['mono', 'b'.repeat(8), 'no model']]); assert.equal(findings.done(a.id, ''), null, 'once');
  findings.ask({ bookId: 'c'.repeat(8), kind: 'pdf-index', page: null, book: {} }); findings.ask({ bookId: 'd'.repeat(8), kind: 'puzzle', page: null, book: {} }); await findings.next(0);
  findings.resetJobs(); assert.deepEqual(lost, [['pdf-index']], 'what was being done is told; what was only waiting is still waiting'); assert.equal(findings.pending(), 1); findings.resetJobs(); assert.equal(lost.length, 1, 'nothing lost, nothing told');
  fs.rmSync(dir, { recursive: true, force: true });
});
