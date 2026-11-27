// Run with: node --test
// Export Text (the first item of the reader's ⓘ menu): the words of the page on screen saved as "<book> <page>.txt" in the folder of the book; a name that is taken is refused; the download button under the ⓘ
// while the book has such files. The module that names and writes the files (src/main/text-export.cjs) is run on a real folder, the routes of main.cjs against a stand-in server, and the functions of the reader
// are cut out of reader.js and run against stand-ins (as the reader's other tests do), so that what is pinned is what happens.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { roughWordCount } from '../src/renderer/summary-text.js';

const require = createRequire(import.meta.url);
const textExport = require('../src/main/text-export.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), reader = read('../src/renderer/reader.js'), css = read('../src/renderer/style.css'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
const folderWith = (files = {}) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-export-')); for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text); return dir; };
const bookIn = (dir, name = 'Moby Dick.epub') => ({ id: 'b1', path: path.join(dir, name), format: 'EPUB' });

// ---------------------------------------------------------------------------------------------------- the names
test('a page is a number or lowercase roman numerals; one page is "12", two are "12-13"; nothing else is a page', () => {
  assert.equal(textExport.pageSpec('12'), '12'); assert.equal(textExport.pageSpec('12', '12'), '12'); assert.equal(textExport.pageSpec(12, 13), '12-13'); assert.equal(textExport.pageSpec('iv', 'v'), 'iv-v'); assert.equal(textExport.pageSpec('IV', 'iv'), 'IV', 'the same page whatever its case');
  assert.equal(textExport.pageSpec(' 7 '), '7', 'spaces around it do not count'); assert.equal(textExport.pageSpec('9999999'), '9999999'); assert.equal(textExport.pageSpec('1', '2'), '1-2');
  for (const bad of ['', ' ', 'a1', '12.5', '../x', 'A-1', '1 2', '12345678', 'ivxlcdmivxlcdm', null, undefined, {}, ['1', '2']]) assert.equal(textExport.pageSpec(bad), null, JSON.stringify(bad));
  assert.equal(textExport.pageSpec('1', 'x2'), null, 'both ends must be pages'); assert.equal(textExport.pageSpec('1', ''), null);
  assert.equal(textExport.pageSpec('3'), '3', 'a second page that is left out is the same page');
  assert.equal(textExport.pageSpec('p12'), 'p12', 'a page that the book numbers in another way is named by its place in the file'); assert.equal(textExport.pageSpec('P7', 'p8'), 'P7-p8'); assert.equal(textExport.pageSpec('p7', 'P7'), 'p7'); assert.equal(textExport.pageSpec('12', 'p13'), '12-p13');
  for (const bad of ['p', 'P', 'pi', 'p12345678', 'pp1', 'p-1', 'p1.5']) assert.equal(textExport.pageSpec(bad), null, bad);
  assert.equal(textExport.pageSpec('1234567'), '1234567'); assert.equal(textExport.pageSpec('ivxlcdmivxlc'), 'ivxlcdmivxlc', '12 roman letters'); assert.equal(textExport.pageSpec('ivxlcdmivxlcd'), null, '13 are too many'); assert.equal(textExport.pageSpec('IVXLCDMIVXLC'), 'IVXLCDMIVXLC', 'in capitals too');
});
test('the file is named after the book (its file name without the kind of file) and the page numbers, and gets no name that would be too long', () => {
  const dir = path.join(os.tmpdir(), 'x'), at = name => ({ path: path.join(dir, name) });
  assert.equal(textExport.exportFileName(at('Moby Dick.epub'), '12'), 'Moby Dick 12.txt'); assert.equal(textExport.exportFileName(at('Moby Dick.epub'), '12', '13'), 'Moby Dick 12-13.txt');
  assert.equal(textExport.exportFileName(at('Book.v2.pdf'), 3), 'Book.v2 3.txt', 'only the last kind of file is taken off'); assert.equal(textExport.exportFileName(at('War and Peace (1869).cbz'), 'iv'), 'War and Peace (1869) iv.txt');
  assert.equal(textExport.exportFileName(at('Book'), 3), 'Book 3.txt', 'a book without an extension');
  assert.equal(textExport.exportFileName(at('Moby Dick.epub'), 'x1'), null, 'not a page'); assert.equal(textExport.exportFileName({ path: '' }, '1'), null, 'no book'); assert.equal(textExport.exportFileName(null, '1'), null); assert.equal(textExport.exportFileName({}, '1'), null);
  const name = length => 'a'.repeat(length - 6) + '.epub';   // (a name of `length` letters + " 12.txt" is 7 more)
  assert.equal(textExport.exportFileName(at(name(233 + 6)), '12')?.length, 240, '240 characters is the longest'); assert.equal(textExport.exportFileName(at(name(234 + 6)), '12'), null, '241 is too long');
  assert.equal(textExport.exportFilePath(at('Moby Dick.epub'), 'Moby Dick 12.txt'), path.join(dir, 'Moby Dick 12.txt'), 'in the folder of the book');
});
test('a marked up copy (pen markings, annotations) stands in for its book in the library: it is named after the book, so the book and its copies share their text files', () => {
  const at = name => ({ path: path.join(os.tmpdir(), 'x', name) });
  for (const copy of ['Dune (with pen markings).pdf', 'Dune (with pen markings 2).pdf', 'Dune (with pen markings 12).pdf', 'Dune (with annotations).epub', 'Dune (with annotations 3).mobi', 'dune (WITH ANNOTATIONS).EPUB']) assert.equal(textExport.exportFileName(at(copy), '12'), copy.startsWith('dune') ? 'dune 12.txt' : 'Dune 12.txt', copy);
  for (const own of ['Dune (with notes).epub', 'Dune (with annotations) extra.epub', 'Dune with annotations.epub', '(with annotations).epub']) assert.notEqual(textExport.exportFileName(at(own), '12'), 'Dune 12.txt', own + ' is a book of its own');
  assert.equal(textExport.exportFileName(at('Dune (with annotations).kepub.epub'), '12'), textExport.exportFileName(at('Dune.kepub.epub'), '12'), 'a KEPUB and its copy agree'); assert.equal(textExport.baseNameOf(at('Dune (with pen markings).pdf')), 'Dune'); assert.equal(textExport.baseNameOf(at('Dune.pdf')), 'Dune'); assert.equal(textExport.baseNameOf({}), ''); assert.equal(textExport.baseNameOf(null), '');
});
test('the text of the file: trailing blanks go in one pass (a long run of blanks inside the text is not a stall)', () => {
  const text = 'start' + ' '.repeat(100000) + 'x' + ' '.repeat(100000), began = Date.now(); const made = textExport.asFileText(text); assert.equal(made, '\uFEFFstart' + ' '.repeat(100000) + 'x\r\n'); assert.ok(Date.now() - began < 1500, 'took ' + (Date.now() - began) + ' ms');
});
test('the text of the file: a byte order mark (so that Notepad reads it as UTF-8), Windows line ends, nothing trailing but one line end', () => {
  assert.equal(textExport.asFileText('one\ntwo'), '\uFEFFone\r\ntwo\r\n'); assert.equal(textExport.asFileText('a\r\nb\rc\n\nd'), '\uFEFFa\r\nb\r\nc\r\n\r\nd\r\n'); assert.equal(textExport.asFileText('end  \n\n  \n'), '\uFEFFend\r\n', 'trailing blanks go'); assert.equal(textExport.asFileText('  lead'), '\uFEFF  lead\r\n', 'what leads stays');
  assert.equal(textExport.BOM, '\uFEFF');
});

// ---------------------------------------------------------------------------------------------------- the files
test('planning: where the file would be, and whether it is there already (a file or anything else of that name)', async () => {
  const dir = folderWith({ 'Moby Dick 12.txt': 'x' }), book = bookIn(dir);
  assert.deepEqual(await textExport.planExport(book, '12'), { name: 'Moby Dick 12.txt', file: path.join(dir, 'Moby Dick 12.txt'), exists: true });
  assert.deepEqual(await textExport.planExport(book, '13'), { name: 'Moby Dick 13.txt', file: path.join(dir, 'Moby Dick 13.txt'), exists: false });
  assert.equal((await textExport.planExport(book, '12', '13')).exists, false, 'two pages are another file');
  assert.equal(await textExport.planExport(book, 'q'), null, 'not a page');
  fs.mkdirSync(path.join(dir, 'Moby Dick 5.txt')); assert.equal((await textExport.planExport(book, '5')).exists, true, 'a folder of that name is in the way too');
  assert.equal((await textExport.planExport(bookIn(path.join(dir, 'gone')), '1')).exists, false, 'a folder that is gone: nothing is there');
});
test('writing: the file is made new, with the words; a name that is taken is never written over, however the checks came out; an empty page is no file', async () => {
  const dir = folderWith(), book = bookIn(dir);
  const first = await textExport.writeExport(book, '12', '12', 'First line\nSecond line');
  assert.deepEqual([first.ok, first.name], [true, 'Moby Dick 12.txt']); assert.equal(fs.readFileSync(path.join(dir, 'Moby Dick 12.txt'), 'utf8'), '\uFEFFFirst line\r\nSecond line\r\n');
  const again = await textExport.writeExport(book, '12', '12', 'Other words');
  assert.deepEqual([again.ok, again.code, again.name, again.error], [false, 'exists', 'Moby Dick 12.txt', 'The text file already exists: Moby Dick 12.txt']); assert.equal(fs.readFileSync(path.join(dir, 'Moby Dick 12.txt'), 'utf8'), '\uFEFFFirst line\r\nSecond line\r\n', 'what was there is as it was');
  const results = await Promise.all([textExport.writeExport(book, '20', '21', 'a'), textExport.writeExport(book, '20', '21', 'b')]);
  assert.deepEqual(results.map(result => result.ok).sort(), [false, true], 'two at once: one is made, the other is refused'); assert.equal(results.find(result => !result.ok).code, 'exists');
  assert.deepEqual((await textExport.writeExport(book, '30', '30', '  \n ')).code, 'empty'); assert.equal((await textExport.writeExport(book, '30', '30', undefined)).code, 'empty'); assert.equal((await textExport.writeExport(book, '30', '30', null)).code, 'empty'); assert.equal(fs.existsSync(path.join(dir, 'Moby Dick 30.txt')), false, 'no file for no words');
  assert.equal((await textExport.writeExport(book, 'zz', 'zz', 'text')).code, 'name'); assert.equal((await textExport.writeExport({ path: '' }, '1', '1', 'text')).code, 'name');
  const lost = await textExport.writeExport(bookIn(path.join(dir, 'gone')), '1', '1', 'text'); assert.deepEqual([lost.ok, lost.code, lost.error], [false, 'folder', 'The folder of this book is no longer available.']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Moby Dick 12.txt', 'Moby Dick 20-21.txt']);
});
test('writing: a file that could not be written to the end is not left half made; any other trouble is told', async () => {
  const dir = folderWith(), book = bookIn(dir), realOpen = fs.promises.open;
  try {
    fs.promises.open = async (...args) => { const handle = await realOpen(...args); return new Proxy(handle, { get: (target, key) => key === 'writeFile' ? async () => { throw new Error('disk full'); } : typeof target[key] === 'function' ? target[key].bind(target) : target[key] }); };
    const failed = await textExport.writeExport(book, '1', '1', 'words'); assert.deepEqual([failed.ok, failed.code], [false, 'write']); assert.match(failed.error, /^The text file could not be saved: disk full\.$/); assert.equal(fs.existsSync(path.join(dir, 'Moby Dick 1.txt')), false, 'no half file');
    fs.promises.open = async () => { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }); };
    const denied = await textExport.writeExport(book, '2', '2', 'words'); assert.deepEqual([denied.ok, denied.code], [false, 'write']); assert.equal(denied.error, 'The text file could not be saved: Leaf is not allowed to write in the folder of this book.', 'in plain words, with no path');
    for (const [code, reason] of [['EPERM', 'Leaf is not allowed to write in the folder of this book'], ['EROFS', 'the folder of this book cannot be written to'], ['ENOSPC', 'the disk is full'], ['ENAMETOOLONG', 'the name of the file is too long for this folder']]) { fs.promises.open = async () => { throw Object.assign(new Error(code + ': something'), { code }); }; assert.equal((await textExport.writeExport(book, '3', '3', 'words')).error, 'The text file could not be saved: ' + reason + '.', code); }
    fs.promises.open = async () => { throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' }); }; assert.equal((await textExport.writeExport(book, '4', '4', 'words')).error, 'The text file could not be saved: EBUSY: resource busy.', 'any other reason as the system gives it');
    fs.promises.open = async () => { throw {}; }; assert.equal((await textExport.writeExport(book, '5', '5', 'words')).error, 'The text file could not be saved: unknown error.');
  } finally { fs.promises.open = realOpen; }
});
test('writing: a link of that name (even a dangling one) is in the way too: nothing is written through it', async () => {
  const dir = folderWith({ 'real.txt': 'kept' }), book = bookIn(dir); let made = true;
  try { fs.symlinkSync(path.join(dir, 'nowhere.txt'), path.join(dir, 'Moby Dick 1.txt')); fs.symlinkSync(path.join(dir, 'real.txt'), path.join(dir, 'Moby Dick 2.txt')); } catch { made = false; }
  if (!made) return;   // (a computer that does not let this account make links: nothing to try)
  for (const page of ['1', '2']) { const done = await textExport.writeExport(book, page, page, 'words'); assert.deepEqual([done.ok, done.code], [false, 'exists'], 'page ' + page); assert.equal((await textExport.planExport(book, page)).exists, true); }
  assert.equal(fs.existsSync(path.join(dir, 'nowhere.txt')), false, 'the target of a dangling link is not made'); assert.equal(fs.readFileSync(path.join(dir, 'real.txt'), 'utf8'), 'kept', 'and the target of a link is not written over');
});
test('listing: the text files this book has in its folder (named by this module), the newest first; no other text file, no other book\'s', async () => {
  const dir = folderWith({ 'Moby Dick 12.txt': 'a', 'Moby Dick 12-13.txt': 'b', 'moby dick IV.txt': 'c', 'Moby Dick iv-v.txt': 'd', 'Moby Dick notes.txt': 'n', 'Moby Dick 12.pdf': 'p', 'Other 12.txt': 'o', 'Moby Dick 2 5.txt': 'two', 'Moby Dick  7.txt': 'sp', 'Moby Dick 1234567890.txt': 'long', 'Moby Dick.txt': 'bare', 'Moby Dick 3.TXT': 'upper' });
  fs.mkdirSync(path.join(dir, 'Moby Dick 7.txt'));
  const times = { 'Moby Dick 12.txt': 1000, 'Moby Dick 12-13.txt': 5000, 'moby dick IV.txt': 3000, 'Moby Dick iv-v.txt': 2000, 'Moby Dick 3.TXT': 4000 };
  for (const [name, seconds] of Object.entries(times)) fs.utimesSync(path.join(dir, name), seconds, seconds);
  const files = await textExport.listExports(bookIn(dir)); assert.deepEqual(files.map(file => file.name), ['Moby Dick 12-13.txt', 'Moby Dick 3.TXT', 'moby dick IV.txt', 'Moby Dick iv-v.txt', 'Moby Dick 12.txt'], 'by time, newest first');
  assert.ok(files.every(file => typeof file.modified === 'number' && file.modified > 0));
  assert.deepEqual(await textExport.listExports(bookIn(path.join(dir, 'gone'))), [], 'no folder, no files'); assert.deepEqual(await textExport.listExports({ path: '' }), []); assert.deepEqual(await textExport.listExports(null), []); assert.deepEqual(await textExport.listExports({}), []);
  assert.deepEqual((await textExport.listExports(bookIn(dir, 'Other.pdf'))).map(file => file.name), ['Other 12.txt'], 'another book of the folder has its own');
  const marked = folderWith({ 'Dune 12.txt': 'a', 'Dune p3.txt': 'b', 'Dune (with annotations) 7.txt': 'c' }); assert.deepEqual((await textExport.listExports(bookIn(marked, 'Dune (with annotations).epub'))).map(file => file.name).sort(), ['Dune 12.txt', 'Dune p3.txt'], 'a copy lists the files of its book');
  assert.deepEqual((await textExport.listExports(bookIn(marked, 'Dune.epub'))).map(file => file.name).sort(), ['Dune 12.txt', 'Dune p3.txt'], 'and the book those of its copy');
  assert.equal((await textExport.planExport(bookIn(marked, 'Dune (with pen markings 2).pdf'), '12')).exists, true, 'a page that was exported from the book is refused for its copy'); assert.equal((await textExport.planExport(bookIn(marked, 'Dune (with pen markings 2).pdf'), '12')).name, 'Dune 12.txt');
  const dotted = folderWith({ '\u0130stanbul 1.txt': 'a', '\u0130stanbul 3-4.txt': 'b', '\u0130stanbul 12.txt': 'c', 'istanbul 5.txt': 'd', '\u0130stanbul notes.txt': 'n' });
  assert.deepEqual((await textExport.listExports(bookIn(dotted, '\u0130stanbul.pdf'))).map(file => file.name).sort(), ['\u0130stanbul 1.txt', '\u0130stanbul 12.txt', '\u0130stanbul 3-4.txt'], 'a name with a letter that is two letters once lower-cased (the capital I with a dot) is listed whole');
  const written = await textExport.writeExport(bookIn(dotted, '\u0130stanbul.pdf'), '7', '7', 'words'); assert.equal(written.ok, true); assert.ok((await textExport.listExports(bookIn(dotted, '\u0130stanbul.pdf'))).some(file => file.name === '\u0130stanbul 7.txt'), 'and a file just written is in the list');
  const same = folderWith({ 'A 1.txt': 'x', 'A 2.txt': 'y' }); fs.utimesSync(path.join(same, 'A 1.txt'), 100, 100); fs.utimesSync(path.join(same, 'A 2.txt'), 100, 100);
  assert.deepEqual((await textExport.listExports(bookIn(same, 'A.pdf'))).map(file => file.name), ['A 1.txt', 'A 2.txt'], 'the same time: by name');
});

// ---------------------------------------------------------------------------------------------------- the routes of main.cjs
function routesHarness({ local = true, shown = [] } = {}) {
  const start = main.indexOf('  const exportBook = (req, res)'), end = main.indexOf('  // The voice reader (the speaker button at the bottom left of the reader)');
  assert.ok(start > 0 && end > start, 'the routes are in main.cjs');
  const routes = new Map(), web = { get: (route, handler) => routes.set('GET ' + route, handler), post: (route, handler) => routes.set('POST ' + route, handler) };
  const books = new Map(), shell = { showItemInFolder: file => shown.push(file) };
  new Function('web', 'localRequest', 'bookById', 'textExport', 'shell', main.slice(start, end))(web, () => local, id => books.get(id), textExport, shell);
  const call = async (route, { id = 'b1', query = {}, body, remote = null } = {}) => {
    const handler = routes.get(route); assert.ok(handler, route); let status = 200, payload; const res = { status(code) { status = code; return this; }, json(value) { payload = value; return this; } };
    await handler({ params: { id }, query, body, socket: { remoteAddress: remote } }, res); return { status, payload };
  };
  return { routes, books, call, shown };
}
test('the routes: four, for this computer only, each for a book that is here', async () => {
  const { routes, books, call } = routesHarness(); assert.deepEqual([...routes.keys()].sort(), ['GET /api/book/:id/export-text', 'GET /api/book/:id/exported-text', 'POST /api/book/:id/export-text', 'POST /api/book/:id/exported-text/show']);
  for (const route of routes.keys()) { const answer = await call(route, { query: { first: '1' }, body: { first: '1', text: 'x' } }); assert.equal(answer.status, 404, route + ': no such book'); assert.match(answer.payload.error, /not on this computer/); }
  books.set('b0', { id: 'b0' }); assert.equal((await call('GET /api/book/:id/exported-text', { id: 'b0' })).status, 404, 'a book without a file of its own');
  const away = routesHarness({ local: false }); away.books.set('b1', bookIn(folderWith()));
  for (const route of away.routes.keys()) { const answer = await away.call(route, { query: { first: '1' }, body: { first: '1', text: 'x' } }); assert.equal(answer.status, 403, route + ': not for another computer'); assert.match(answer.payload.error, /runs Leaf/); }
});
test('the routes: the name is asked first, then the file is written, and a taken name is a 409 that says the text file already exists', async () => {
  const dir = folderWith({ 'Moby Dick 12.txt': 'there' }), { books, call } = routesHarness(); books.set('b1', bookIn(dir));
  assert.deepEqual((await call('GET /api/book/:id/export-text', { query: { first: '12', last: '12' } })).payload, { name: 'Moby Dick 12.txt', exists: true });
  assert.deepEqual((await call('GET /api/book/:id/export-text', { query: { first: '13' } })).payload, { name: 'Moby Dick 13.txt', exists: false }, 'one page when the last is left out');
  assert.deepEqual((await call('GET /api/book/:id/export-text', { query: { first: '12', last: '13' } })).payload, { name: 'Moby Dick 12-13.txt', exists: false });
  for (const query of [{}, { first: 'q' }, { first: '1', last: 'y' }, { first: ['1', '2'] }, { first: '../1' }]) { const answer = await call('GET /api/book/:id/export-text', { query }); assert.equal(answer.status, 400, JSON.stringify(query)); assert.match(answer.payload.error, /file name/); }
  const made = await call('POST /api/book/:id/export-text', { body: { first: '13', last: '14', text: 'Some words\nmore' } }); assert.equal(made.status, 200); assert.deepEqual([made.payload.ok, made.payload.name], [true, 'Moby Dick 13-14.txt']); assert.deepEqual(made.payload.files.map(file => file.name).sort(), ['Moby Dick 12.txt', 'Moby Dick 13-14.txt']);
  assert.equal(fs.readFileSync(path.join(dir, 'Moby Dick 13-14.txt'), 'utf8'), '\uFEFFSome words\r\nmore\r\n');
  const one = await call('POST /api/book/:id/export-text', { body: { first: 15, text: 'single' } }); assert.equal(one.status, 200); assert.equal(one.payload.name, 'Moby Dick 15.txt', 'a last page that is left out: the same page, and a number is a page');
  const taken = await call('POST /api/book/:id/export-text', { body: { first: '12', last: '12', text: 'again' } }); assert.equal(taken.status, 409); assert.deepEqual([taken.payload.code, taken.payload.error, taken.payload.name], ['exists', 'The text file already exists: Moby Dick 12.txt', 'Moby Dick 12.txt']); assert.equal(fs.readFileSync(path.join(dir, 'Moby Dick 12.txt'), 'utf8'), 'there');
  assert.equal((await call('POST /api/book/:id/export-text', { body: { first: '20', text: '   ' } })).status, 400, 'no words: no file'); assert.equal((await call('POST /api/book/:id/export-text', { body: { first: 'q', text: 'x' } })).status, 400); assert.equal((await call('POST /api/book/:id/export-text', {})).status, 400, 'no body at all');
  const lost = routesHarness(); lost.books.set('b1', bookIn(path.join(dir, 'gone'))); const answer = await lost.call('POST /api/book/:id/export-text', { body: { first: '1', text: 'x' } }); assert.equal(answer.status, 404); assert.equal(answer.payload.code, 'folder');
});
test('the routes: the files a book has, and the button that shows the newest of them (or the one asked for, if it is one of them) in File Explorer', async () => {
  const dir = folderWith({ 'Moby Dick 1.txt': 'a', 'Moby Dick 2.txt': 'b', 'Notes.txt': 'n' }); fs.utimesSync(path.join(dir, 'Moby Dick 1.txt'), 9000, 9000); fs.utimesSync(path.join(dir, 'Moby Dick 2.txt'), 1000, 1000);
  const { books, call, shown } = routesHarness(); books.set('b1', bookIn(dir));
  assert.deepEqual((await call('GET /api/book/:id/exported-text')).payload.files.map(file => file.name), ['Moby Dick 1.txt', 'Moby Dick 2.txt']);
  let answer = await call('POST /api/book/:id/exported-text/show', { body: {} }); assert.deepEqual([answer.status, answer.payload], [200, { ok: true, name: 'Moby Dick 1.txt' }]); assert.deepEqual(shown, [path.join(dir, 'Moby Dick 1.txt')], 'the newest, in its folder');
  answer = await call('POST /api/book/:id/exported-text/show', { body: { name: 'Moby Dick 2.txt' } }); assert.equal(answer.payload.name, 'Moby Dick 2.txt'); assert.equal(shown.at(-1), path.join(dir, 'Moby Dick 2.txt'), 'the one asked for');
  for (const name of ['Notes.txt', '..\\..\\evil.txt', '../x.txt', 'C:\\Windows\\win.ini', 'Moby Dick 9.txt', 42, null]) { answer = await call('POST /api/book/:id/exported-text/show', { body: { name } }); assert.equal(answer.payload.name, 'Moby Dick 1.txt', JSON.stringify(name) + ': only a file of this book is ever shown'); assert.equal(shown.at(-1), path.join(dir, 'Moby Dick 1.txt')); }
  answer = await call('POST /api/book/:id/exported-text/show', {}); assert.equal(answer.status, 200, 'no body: the newest');
  const count = shown.length; for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name)); answer = await call('POST /api/book/:id/exported-text/show', { body: {} });
  assert.deepEqual([answer.status, answer.payload.error], [404, 'There is no exported text file for this book.']); assert.equal(shown.length, count, 'with no file nothing is opened'); assert.deepEqual((await call('GET /api/book/:id/exported-text')).payload, { files: [] });
});
test('main.cjs: the module is required, the routes sit with the summaries', () => {
  assert.ok(main.includes("textExport = require('./text-export.cjs');")); assert.ok(main.indexOf("web.get('/api/book/:id/export-text'") > main.indexOf("web.get('/api/summary/:id'"));
  assert.ok(main.includes("shell.showItemInFolder(textExport.exportFilePath(b, file.name))"), 'File Explorer opens on the folder with the file selected');
});

// ---------------------------------------------------------------------------------------------------- the page
test('the ⓘ menu: Export Text above Summarize Page; the download button right under the ⓘ button, hidden until the book has a text file', () => {
  const row = html.slice(html.indexOf('<div class="reader-title-row">'), html.indexOf('<div class="reader-chapter"'));
  const items = [...row.matchAll(/<button type="button" role="menuitem" data-(export|summary)="(\w+)">([^<]+)</g)].map(m => [m[1], m[2], m[3]]); assert.deepEqual(items, [['export', 'text', 'Export Text'], ['summary', 'page', 'Summarize Page'], ['summary', 'section', 'Summarize Section'], ['summary', 'chapter', 'Summarize Chapter']]);
  const stack = row.slice(row.indexOf('<div class="reader-info-stack">'), row.indexOf('<div class="reader-info-menu"')); assert.ok(stack.indexOf('id="reader-info"') > 0 && stack.indexOf('id="reader-info"') < stack.indexOf('id="reader-export-open"'), 'the ⓘ first, the download button after it (under it)');
  assert.match(stack, /<button class="reader-info reader-export-open" id="reader-export-open" type="button" title="Show the Exported Text in Its Folder" aria-label="Show the Exported Text in Its Folder" hidden>/, 'hidden until there is a file'); assert.match(stack, /<path d="M12 7v7\.2m0 0-3-3m3 3 3-3M8\.2 17\.2h7\.6"/, 'a download arrow in a circle'); assert.ok(stack.endsWith('</button></div>'), 'the stack holds the two buttons');
  assert.match(css, /\.reader-info-stack\{flex:0 0 auto;display:flex;flex-direction:column;align-items:center;gap:4px\}/, 'one under the other'); assert.match(css, /\.reader-export-open\[hidden\]\{display:none\}/);
  assert.match(css, /\.reader-title-row\{align-items:flex-start\}\.reader-title-row \.reader-title\{line-height:22px\}/, 'the title stays level with the ⓘ though the row is taller now');
  assert.ok(css.includes('.toast{overflow-wrap:anywhere;pointer-events:none}.reader-warning{overflow-wrap:anywhere}'), 'a long name wraps inside the message; the toast does not take the clicks meant for the controls under it'); assert.ok(css.includes('@media(max-width:780px){.reader-warning{top:160px}}'), 'in a narrow window the reader\'s pop-up comes under the tall top bar, not over its search box');
  assert.ok(css.lastIndexOf('.toast{overflow-wrap:anywhere;pointer-events:none}') > css.lastIndexOf('.toast{position:fixed'), 'after the rule of the toast it adds to');
  assert.ok(reader.includes("$('reader-export-open').onclick=event=>{event.stopPropagation();void showExportedText();};") && reader.includes("$('reader-info-menu').querySelector('[data-export]').onclick=event=>{event.stopPropagation();void exportText();};"), 'wired');
  assert.ok(reader.includes("menu.querySelector('[data-summary]')?.focus();void refreshExportedText();"), 'the menu still opens on Summarize Page (a key press there does what it did), and looks again for files');
  assert.ok(reader.includes("setReaderTitle(book.title||book.filename);void refreshExportedText();"), 'a book looks for its files when it is opened'); assert.ok(reader.includes("hideReaderWarning();readerOutlineRows=[];exportedText=[];exportingText=false;syncExportButton();"), 'and forgets them when it is closed');
});
test('the README says what Export Text does', () => {
  for (const text of ['Export Text (1.8.45)', 'a marked up copy shares the names', '`Moby Dick p7.txt`', '**Export Text** above Summarize Page', '`Moby Dick 12.txt`', '`Moby Dick 12-13.txt` for two pages', 'the same folder as the book', 'The text file already exists'.toLowerCase(), 'a download button', 'opens File Explorer on that folder', 'A book streamed from another computer']) assert.ok(readme.includes(text) || readme.toLowerCase().includes(text), text);
});

// ---------------------------------------------------------------------------------------------------- the functions of the reader, run against stand-ins
const lineFrom = prefix => { const at = reader.indexOf(prefix); assert.ok(at >= 0, prefix); return reader.slice(at, reader.indexOf('\n', at)); };
function readerHarness({ local = true } = {}) {
  const start = reader.indexOf('const exportLabel='), end = reader.indexOf("$('reader-export-open').onclick="); assert.ok(start > 0 && end > start, 'the export functions are in reader.js');
  const code = `let warningTimer=0,summaryRun=0,summaryJobId=null,summaryPoll=0,summaryCurrent=null,exportedText=[],exportingText=false,currentBook=null,bookLoaded=true;const SUMMARIES_LOCAL=${local},WARNING_MS=5000;
${lineFrom('function readerWarning(')}
${lineFrom('function hideReaderWarning(')}
${lineFrom('function setSummaryStatus(')}
${lineFrom('function closeSummaryDialog(')}
${reader.slice(start, end)}
return {exportText,showExportedText,refreshExportedText,exportLabel,syncExportButton,readerWarning,hideReaderWarning,setSummaryStatus,closeSummaryDialog,
  get:()=>({summaryRun,exportingText,exportedText,warningTimer,currentBook}),set:patch=>{if('currentBook' in patch)currentBook=patch.currentBook;if('bookLoaded' in patch)bookLoaded=patch.bookLoaded;if('exportedText' in patch)exportedText=patch.exportedText;if('exportingText' in patch)exportingText=patch.exportingText;if('summaryJobId' in patch)summaryJobId=patch.summaryJobId;}};`;
  const log = { fetches: [], toasts: [], menu: [], timers: [], cleared: [], reads: [] }, elements = new Map();
  const $ = id => { if (!elements.has(id)) elements.set(id, { id, hidden: id === 'reader-warning' || id === 'summary-backdrop' || id === 'reader-export-open' ? true : false, textContent: '', dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, focus() {}, setAttribute() {} }); return elements.get(id); };
  const state = { routes: () => ({ status: 200, body: {} }), words: 'Hello there words', range: { first: 12, last: 13 }, label: page => String(page), source: null };
  const fetch = async (url, options = {}) => { log.fetches.push({ url, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null }); const answer = await state.routes(url, options); return { ok: answer.status < 400, status: answer.status, json: async () => answer.body }; };
  const summarySource = async (kind, run) => { log.reads.push({ kind, run, warning: $('reader-warning').hidden ? '' : $('reader-warning').textContent, timers: log.timers.length }); if (state.source) return state.source(kind, run, api); return { kind: 'page', label: 'page', text: state.words }; };
  const api = new Function('$', 'fetch', 'toast', 'setTimeout', 'clearTimeout', 'showSummaryMenu', 'visiblePageRange', 'readerPageLabel', 'summarySource', code)($, fetch, text => log.toasts.push(text), (fn, ms) => { log.timers.push({ fn, ms }); return log.timers.length; }, id => log.cleared.push(id), show => log.menu.push(show), () => state.range, page => state.label(page), summarySource);
  const warning = () => ($('reader-warning').hidden ? '' : $('reader-warning').textContent);
  return { api, log, state, $, warning, book: (extra = {}) => { const book = { id: 'b1', title: 'Moby Dick', format: 'PDF', ...extra }; api.set({ currentBook: book }); return book; } };
}
const routesFor = ({ exists = false, name = 'Moby Dick 12-13.txt', files = [{ name: 'Moby Dick 12-13.txt', modified: 1 }], post = null } = {}) => (url, options) => url.includes('/export-text?') ? { status: 200, body: { name, exists } } : url.endsWith('/export-text') ? (post || { status: 200, body: { ok: true, name, files } }) : url.endsWith('/exported-text') ? { status: 200, body: { files } } : url.endsWith('/exported-text/show') ? { status: 200, body: { ok: true } } : { status: 404, body: {} };

test('the page labels: what the reader shows when it is a number or roman numerals, else the number of the page; never a name that is not a page', () => {
  const { api, state } = readerHarness(); for (const [shown, page, label] of [['12', 12, '12'], ['iv', 4, 'iv'], ['XIV', 14, 'XIV'], ['A-1', 7, 'p7'], ['', 7, 'p7'], ['Cover', 1, 'p1'], ['12.5', 12, 'p12'], ['3a', 3, 'p3'], ['p5', 5, 'p5']]) { state.label = () => shown; assert.equal(api.exportLabel(page), label, JSON.stringify(shown)); }
  state.label = () => 'q'; assert.equal(api.exportLabel(12.6), 'p13', 'a place in the file, in its own form: it cannot be taken for a printed number'); assert.equal(api.exportLabel(0), 'p1'); assert.equal(api.exportLabel(undefined), 'p1'); assert.equal(api.exportLabel('7'), 'p7'); assert.equal(api.exportLabel(NaN), 'p1');
});
test('Export Text: the name is asked first, the words are read by the summary routine (summarySource, for the page), then the file is saved; the button comes, a message says so', async () => {
  const { api, log, state, warning, $, book } = readerHarness(); book(); state.routes = routesFor(); const done = api.exportText(); await done;
  assert.deepEqual(log.fetches.map(each => [each.method, each.url]), [['GET', '/api/book/b1/export-text?first=12&last=13'], ['POST', '/api/book/b1/export-text']], 'ask, then save');
  assert.deepEqual(log.fetches[1].body, { first: '12', last: '13', text: 'Hello there words' }); assert.deepEqual(log.reads.map(read => read.kind), ['page'], 'the page, as Summarize Page reads it'); assert.equal(log.reads[0].run, api.get().summaryRun, 'under this export\'s own run');
  assert.deepEqual(log.toasts, ['Text exported: Moby Dick 12-13.txt']); assert.deepEqual(api.get().exportedText, [{ name: 'Moby Dick 12-13.txt', modified: 1 }]); assert.equal($('reader-export-open').hidden, false, 'the download button is shown'); assert.equal(api.get().exportingText, false); assert.equal(warning(), '', 'no note is left'); assert.deepEqual(log.menu, [false], 'the menu is put away');
  assert.equal(log.reads[0].warning, 'Reading the text…', 'while it works a note says so'); assert.equal(log.reads[0].timers, 0, 'one that stays (nothing puts it away by itself)');
});
test('Export Text: a page whose file is there is refused before anything is read, and nothing is written', async () => {
  const { api, log, state, warning, $, book } = readerHarness(); book(); state.range = { first: 12, last: 12 }; state.routes = routesFor({ exists: true, name: 'Moby Dick 12.txt' }); await api.exportText();
  assert.equal(warning(), 'The text file already exists: Moby Dick 12.txt'); assert.deepEqual(log.fetches.map(each => each.method), ['GET'], 'asked, nothing saved'); assert.deepEqual(log.reads, [], 'and no text was read'); assert.deepEqual(log.toasts, []); assert.equal(log.timers.at(-1).ms, 5000, 'the message goes by itself after five seconds'); assert.equal(api.get().exportingText, false); assert.equal($('reader-export-open').hidden, true);
  assert.equal(log.fetches[0].url, '/api/book/b1/export-text?first=12&last=12');
});
test('Export Text: a page that was turned while the name was asked for is not exported under the old name (the file would hold another page than its name says)', async () => {
  const { api, log, state, warning, book } = readerHarness(); book(); state.routes = (url, options) => { if (url.includes('?')) state.range = { first: 14, last: 15 }; return routesFor()(url, options); }; await api.exportText();
  assert.equal(warning(), 'The page changed. Choose Export Text again.'); assert.deepEqual(log.reads, [], 'nothing was read'); assert.deepEqual(log.fetches.map(each => each.method), ['GET']); assert.equal(api.get().exportingText, false);
  state.routes = routesFor({ name: 'Moby Dick 14-15.txt' }); await api.exportText(); assert.deepEqual(log.fetches.at(-1).body, { first: '14', last: '15', text: 'Hello there words' }, 'asked again: the page that is on screen');
  state.routes = (url, options) => { if (url.includes('?')) state.range = { first: 14, last: 14 }; return routesFor()(url, options); }; state.label = page => page === 15 ? '15' : String(page); log.fetches.length = 0; await api.exportText(); assert.equal(log.fetches.length, 1, 'the second page of the two alone is another page too');
});
test('Export Text: nothing to say is said, and nothing is saved', async () => {
  const { api, log, state, warning, book } = readerHarness(); book(); state.routes = routesFor(); state.words = '  \n '; await api.exportText();
  assert.equal(warning(), 'There is no text on these pages.'); assert.deepEqual(log.fetches.map(each => each.method), ['GET']); state.range = { first: 5, last: 5 }; state.source = () => ({ text: undefined }); await api.exportText(); assert.equal(warning(), 'There is no text on this page.', 'one page'); assert.equal(log.fetches.filter(each => each.method === 'POST').length, 0);
});
test('Export Text: what goes wrong is told in plain words', async () => {
  const { api, log, state, warning, book, $ } = readerHarness(); book(); state.routes = routesFor();
  state.source = () => { throw new Error('This book cannot be summarized.'); }; await api.exportText(); assert.equal(warning(), 'The text of this book cannot be exported.');
  state.source = () => { throw new Error('The page could not be read.'); }; await api.exportText(); assert.equal(warning(), 'The page could not be read.', 'any other reason as it is');
  state.source = () => { throw new Error(''); }; await api.exportText(); assert.equal(warning(), 'The text could not be exported.');
  state.source = null; state.routes = routesFor({ post: { status: 409, body: { error: 'The text file already exists: Moby Dick 12-13.txt', code: 'exists' } } }); await api.exportText(); assert.equal(warning(), 'The text file already exists: Moby Dick 12-13.txt', 'a file that came in meanwhile');
  state.routes = routesFor({ post: { status: 500, body: { error: 'The text file could not be saved: disk full.' } } }); await api.exportText(); assert.equal(warning(), 'The text file could not be saved: disk full.');
  state.routes = routesFor({ post: { status: 500, body: {} } }); await api.exportText(); assert.equal(warning(), 'The text file could not be saved.', 'no reason given');
  state.routes = url => url.includes('?') ? { status: 400, body: {} } : { status: 200, body: {} }; await api.exportText(); assert.equal(warning(), 'The text file could not be named.');
  assert.equal(api.get().exportingText, false, 'free to try again'); assert.deepEqual(log.toasts, []); assert.equal($('reader-export-open').hidden, true);
});
test('Export Text: not for a book on another computer, not before a book is loaded, not twice at once', async () => {
  const { api, log, state, warning, book } = readerHarness(); state.routes = routesFor();
  book({ remote: true, id: 'h1' }); await api.exportText(); assert.match(warning(), /^This book is on another computer\./); assert.deepEqual(log.fetches, []);
  api.hideReaderWarning(); book(); api.set({ bookLoaded: false }); await api.exportText(); assert.deepEqual(log.fetches, [], 'still opening'); assert.equal(warning(), '');
  api.set({ bookLoaded: true, currentBook: null }); await api.exportText(); assert.deepEqual(log.fetches, [], 'no book');
  book(); api.set({ exportingText: true }); await api.exportText(); assert.deepEqual(log.fetches, [], 'one export at a time');
});
test('Export Text: closing the book (or starting a summary) while it reads stops it: nothing is saved, no message, the note goes', async () => {
  const { api, log, state, warning, book } = readerHarness(); book(); state.routes = routesFor();
  state.source = (_kind, _run, handle) => { handle.setSummaryStatus('Reading the page…', true); assert.equal(warning(), 'Reading the page…', 'its progress is the note'); handle.closeSummaryDialog(true); return { text: 'words that arrive too late' }; };   // (closeSummaryDialog is what closing the book and starting a summary both do first)
  await api.exportText(); assert.deepEqual(log.fetches.map(each => each.method), ['GET'], 'nothing saved'); assert.deepEqual(log.toasts, []); assert.equal(warning(), '', 'the note is put away'); assert.equal(api.get().exportingText, false);
  state.source = null; await api.exportText(); assert.equal(log.fetches.filter(each => each.method === 'POST').length, 1, 'and the next export works');
});
test('Export Text: while it works the progress of the reader\'s text routine is shown as a note that stays; outside an export that routine says nothing here', async () => {
  const { api, log, state, warning, book } = readerHarness(); book(); state.routes = routesFor();
  api.setSummaryStatus('Recognizing the text of page 12…', true); assert.equal(warning(), '', 'a summary\'s status is not a note');
  let seen = null; state.source = (_kind, _run, handle) => { handle.setSummaryStatus('Recognizing the text of page 12…', true); seen = [warning(), log.timers.length]; handle.setSummaryStatus('', false); return { text: 'ok words here' }; }; await api.exportText();
  assert.deepEqual(seen, ['Recognizing the text of page 12…', 0], 'shown, and no timer to put it away'); assert.equal(log.toasts.length, 1);
  api.readerWarning('short', false); assert.equal(log.timers.at(-1).ms, 5000, 'an ordinary note goes after five seconds'); const before = log.timers.length; api.readerWarning('long', true); assert.equal(log.timers.length, before, 'a sticky one sets no timer'); assert.equal(warning(), 'long');
});
test('the download button: File Explorer on the folder of the book; a file that has gone takes the button away', async () => {
  const { api, log, state, warning, $, book } = readerHarness(); book(); api.set({ exportedText: [{ name: 'a.txt' }] }); api.syncExportButton(); assert.equal($('reader-export-open').hidden, false);
  state.routes = routesFor(); await api.showExportedText(); assert.deepEqual(log.fetches.map(each => [each.method, each.url, each.body]), [['POST', '/api/book/b1/exported-text/show', {}]]); assert.deepEqual(log.menu, [false]); assert.equal(warning(), ''); assert.equal($('reader-export-open').hidden, false, 'it stays while there is a file');
  state.routes = () => ({ status: 404, body: { error: 'There is no exported text file for this book.' } }); await api.showExportedText(); assert.equal(warning(), 'The exported text file is no longer there.'); assert.deepEqual(api.get().exportedText, []); assert.equal($('reader-export-open').hidden, true, 'the button goes');
  api.set({ exportedText: [{ name: 'a.txt' }] }); state.routes = () => ({ status: 500, body: { error: 'Explorer did not start.' } }); await api.showExportedText(); assert.equal(warning(), 'Explorer did not start.', 'another trouble is told, the button stays'); assert.equal(api.get().exportedText.length, 1);
  state.routes = () => ({ status: 500, body: {} }); await api.showExportedText(); assert.equal(warning(), 'The folder could not be opened.');
  const count = log.fetches.length; api.hideReaderWarning(); api.set({ currentBook: null }); await api.showExportedText(); assert.equal(log.fetches.length, count, 'no book, nothing to open'); assert.equal(warning(), '', 'and nothing said');
});
test('the files of a book are looked for when it opens and when the menu opens: the button follows what is in the folder; a book of another computer has none', async () => {
  const { api, log, state, $, book } = readerHarness(); book(); const files = [{ name: 'Moby Dick 3.txt', modified: 5 }]; state.routes = routesFor({ files }); await api.refreshExportedText();
  assert.deepEqual(log.fetches.map(each => each.url), ['/api/book/b1/exported-text']); assert.deepEqual(api.get().exportedText, files); assert.equal($('reader-export-open').hidden, false);
  state.routes = routesFor({ files: [] }); await api.refreshExportedText(); assert.deepEqual(api.get().exportedText, []); assert.equal($('reader-export-open').hidden, true, 'the file was deleted: the button goes');
  api.set({ exportedText: files }); state.routes = () => ({ status: 500, body: {} }); await api.refreshExportedText(); assert.deepEqual(api.get().exportedText, files, 'the folder could not be looked at: what was known stays');
  state.routes = () => ({ status: 200, body: { files: 'nonsense' } }); await api.refreshExportedText(); assert.deepEqual(api.get().exportedText, files, 'an answer that is not a list is ignored');
  state.routes = async () => { api.set({ currentBook: { id: 'b2', title: 'Other', format: 'PDF' } }); return { status: 200, body: { files: [{ name: 'late.txt' }] } }; }; api.set({ exportedText: [] }); await api.refreshExportedText(); assert.deepEqual(api.get().exportedText, [], 'the answer for a book that is not on show any more is dropped');
  api.set({ exportedText: files }); book({ remote: true, id: 'h9' }); const before = log.fetches.length; await api.refreshExportedText(); assert.equal(log.fetches.length, before, 'a streamed book has no folder here: nothing is asked'); assert.deepEqual(api.get().exportedText, []); assert.equal($('reader-export-open').hidden, true);
  const off = readerHarness({ local: false }); off.book(); off.api.set({ exportedText: files }); await off.api.refreshExportedText(); assert.deepEqual(off.log.fetches, [], 'a browser on another computer'); assert.equal(off.$('reader-export-open').hidden, true);
});
test('a PDF page with a few real words in its text layer keeps them unless the text recognizer finds at least as many (Export Text saves the words of the page, not a worse reading of its picture; a summary is made from the better of the two)', async () => {
  const start = reader.indexOf('async function pdfPagesText('), end = reader.indexOf('async function ocrPdfPage('); assert.ok(start > 0 && end > start, 'pdfPagesText is in reader.js');
  const words = (count, name = 'word') => Array.from({ length: count }, (_, index) => name + index).join(' ');
  const run = async (layers, readings, { limit = 40 } = {}) => {
    const asked = [], warned = [], pages = layers.map((_, index) => index + 1);
    const make = new Function('roughWordCount', 'pageTextFromItems', 'setSummaryStatus', 'readerPageLabel', 'pdfDoc', 'ocrPdfPage', 'SUMMARY_OCR_PAGES', 'console', 'let summaryRun = 0;' + reader.slice(start, end) + 'return pdfPagesText;');
    const doc = { getPage: async number => ({ number, getTextContent: async () => ({ items: layers[number - 1] }) }) }, recognize = async page => { asked.push(page.number); const reading = readings[page.number - 1]; if (reading instanceof Error) throw reading; return reading; };
    const parts = await make(roughWordCount, content => ({ text: content }), () => {}, page => String(page), doc, recognize, limit, { warn: (...args) => warned.push(args[0]) })(pages, 0);
    return { parts, asked, warned };
  };
  let got = await run([words(8)], ['']); assert.deepEqual(got.parts, [{ page: 1, text: words(8) }], 'the recognizer found nothing: the words of the layer are kept (they were thrown away, and the page was said to have no text)'); assert.deepEqual(got.asked, [1], 'it was asked');
  got = await run([words(8)], [words(4, 'poor')]); assert.equal(got.parts[0].text, words(8), 'it found fewer: the layer');
  got = await run([words(8)], [words(10, 'read')]); assert.equal(got.parts[0].text, words(10, 'read'), 'it found more: its reading (the layer was only a part of the page)');
  got = await run([words(8)], [words(8, 'same')]); assert.equal(got.parts[0].text, words(8, 'same'), 'as many: its reading, as before');
  got = await run([''], [words(5, 'scan')]); assert.equal(got.parts[0].text, words(5, 'scan'), 'no layer at all (a scan): the reading');
  got = await run([''], ['']); assert.deepEqual(got.parts, [], 'nothing at all: no part');
  got = await run([words(12)], [words(30, 'more')]); assert.deepEqual([got.asked, got.parts[0].text], [[], words(12)], 'twelve words are a page of text: the recognizer is not asked');
  got = await run([words(8)], [new Error('engine failed')]); assert.deepEqual([got.parts[0].text, got.warned.length], [words(8), 1], 'a recognizer that fails: the layer, and a note in the log');
  got = await run([words(3), words(4), words(5)], [words(1, 'a'), words(1, 'b'), words(1, 'c')], { limit: 2 }); assert.deepEqual(got.asked, [1, 2], 'at most as many pages as the limit are read by the recognizer'); assert.equal(got.parts.length, 3, 'the others keep their layers');
  got = await run([words(11)], [words(30, 'more')]); assert.deepEqual([got.asked, got.parts[0].text], [[1], words(30, 'more')], 'eleven words are still a sparse page');
});

test('closing the dialog of a summary also ends an export that is running; closing it with none running does not touch the note', () => {
  const { api, warning, state, book } = readerHarness(); book(); api.set({ exportingText: true }); api.readerWarning('Reading the text…', true); const run = api.get().summaryRun; api.closeSummaryDialog(true);
  assert.equal(api.get().exportingText, false); assert.equal(warning(), ''); assert.equal(api.get().summaryRun, run + 1); api.readerWarning('Something else', false); api.closeSummaryDialog(true); assert.equal(warning(), 'Something else', 'a note that is not an export\'s stays');
  void state;
});

const until = async test => { for (let i = 0; i < 400 && !test(); i++) await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(test(), 'it did not come about'); };
test('names: the first page is looked at as well as the last; a place in the file may have 7 digits', () => {
  assert.equal(textExport.pageSpec('q', '2'), null); assert.equal(textExport.pageSpec('q', 'q'), null); assert.equal(textExport.pageSpec('p1234567'), 'p1234567'); assert.equal(textExport.pageSpec('p1', 'p1234567'), 'p1-p1234567');
});
test('listing: a name with more after the second page is not an export; ties are by name whatever order the folder gives; a file that goes while the list is made is left out; no more than 200 files', async () => {
  const dir = folderWith({ 'Moby Dick 12-notes.txt': 'n', 'Moby Dick 12-13-14.txt': 'm', 'Moby Dick b1.txt': 'x', 'Moby Dick 1.txt': 'a', 'Moby Dick 2.txt': 'b', 'Moby Dick 3.txt': 'c' });
  for (const name of ['Moby Dick 1.txt', 'Moby Dick 2.txt', 'Moby Dick 3.txt']) fs.utimesSync(path.join(dir, name), 500, 500);
  const realReaddir = fs.promises.readdir, realStat = fs.promises.stat;
  try {
    fs.promises.readdir = async (...args) => (await realReaddir(...args)).reverse(); assert.deepEqual((await textExport.listExports(bookIn(dir))).map(file => file.name), ['Moby Dick 1.txt', 'Moby Dick 2.txt', 'Moby Dick 3.txt'], 'the same time: by name, not by the order of the folder');
    fs.promises.readdir = realReaddir; fs.promises.stat = async (file, ...rest) => { if (String(file).endsWith('Moby Dick 2.txt')) throw Object.assign(new Error('gone'), { code: 'ENOENT' }); return realStat(file, ...rest); };
    assert.deepEqual((await textExport.listExports(bookIn(dir))).map(file => file.name), ['Moby Dick 1.txt', 'Moby Dick 3.txt'], 'one that has gone is left out, the others are listed');
  } finally { fs.promises.readdir = realReaddir; fs.promises.stat = realStat; }
  const big = folderWith(); for (let i = 1; i <= 205; i++) { const file = path.join(big, 'Big ' + i + '.txt'); fs.writeFileSync(file, 'x'); fs.utimesSync(file, 1000 + i, 1000 + i); }
  const listed = await textExport.listExports(bookIn(big, 'Big.pdf')); assert.equal(listed.length, 200); assert.equal(listed[0].name, 'Big 205.txt', 'the newest first'); assert.equal(listed.at(-1).name, 'Big 6.txt', 'the 200 newest');
});
test('writing: the file is closed when it is done, and closed once when it could not be written', async () => {
  const dir = folderWith(), book = bookIn(dir), realOpen = fs.promises.open; let closes = 0, failWrite = false;
  try {
    fs.promises.open = async (...args) => { const handle = await realOpen(...args); return new Proxy(handle, { get: (target, key) => key === 'close' ? async () => { closes++; return target.close(); } : key === 'writeFile' && failWrite ? async () => { throw new Error('disk full'); } : typeof target[key] === 'function' ? target[key].bind(target) : target[key] }); };
    assert.equal((await textExport.writeExport(book, '1', '1', 'words')).ok, true); assert.equal(closes, 1, 'closed after it was written');
    failWrite = true; closes = 0; assert.equal((await textExport.writeExport(book, '2', '2', 'words')).ok, false); assert.equal(closes, 1, 'closed once after the failure');
  } finally { fs.promises.open = realOpen; }
});
test('the routes: a file that cannot be written is a 500 with the reason in plain words, and no file', async () => {
  const dir = folderWith(), { books, call } = routesHarness(); books.set('b1', bookIn(dir)); const realOpen = fs.promises.open;
  try { fs.promises.open = async () => { throw Object.assign(new Error('EACCES: permission denied, open ' + dir), { code: 'EACCES' }); }; const answer = await call('POST /api/book/:id/export-text', { body: { first: '1', text: 'words' } }); assert.equal(answer.status, 500); assert.equal(answer.payload.code, 'write'); assert.equal(answer.payload.error, 'The text file could not be saved: Leaf is not allowed to write in the folder of this book.'); }
  finally { fs.promises.open = realOpen; }
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('the page: the download button is a circle with an arrow; the stack is not shown with no button in it; the README says what the files and the pages are', () => {
  const stack = html.slice(html.indexOf('<div class="reader-info-stack">'), html.indexOf('<div class="reader-info-menu"')), second = stack.slice(stack.indexOf('id="reader-export-open"'));
  assert.match(second, /<circle cx="12" cy="12" r="9\.4" fill="none" stroke="currentColor" stroke-width="1\.8"\/><path d="M12 7v7\.2/, 'a circle round the arrow, as the ⓘ has one round its i');
  assert.ok(css.includes('.reader-info-stack:not(:has(> :not([hidden]))){display:none}'), 'no gap in the row of the title when neither button is shown');
  for (const text of ['a file is never written over', 'it goes away when the file is deleted', 'so its text cannot be exported', 'keeps them unless the text recognizer finds at least as many']) assert.ok(readme.includes(text), text);
});
test('Export Text: an export that was cancelled does not unlock another one that is running (the end of the old one leaves the flag alone), and it saves nothing', async () => {
  const { api, log, state, book } = readerHarness(); book(); state.routes = routesFor(); const gates = []; state.source = () => new Promise(resolve => gates.push(resolve));
  const first = api.exportText(); await until(() => gates.length === 1); api.closeSummaryDialog(true); assert.equal(api.get().exportingText, false);
  const second = api.exportText(); await until(() => gates.length === 2); assert.equal(api.get().exportingText, true);
  gates[0]({ text: 'late words for the first' }); await first; assert.equal(api.get().exportingText, true, 'the second is still running'); assert.equal(log.fetches.filter(each => each.method === 'POST').length, 0, 'the first saved nothing');
  gates[1]({ text: 'words of the second' }); await second; assert.equal(api.get().exportingText, false); assert.equal(log.toasts.length, 1); assert.equal(log.fetches.filter(each => each.method === 'POST').length, 1);
});
test('Export Text: when the book is closed (or a summary is started) at any step - after the name, the reading, the saving - nothing more is done and nothing is said, not even a failure', async () => {
  for (const step of ['plan', 'read', 'save', 'save-fails']) {
    const { api, log, state, warning, book } = readerHarness(); book(); const base = routesFor();
    state.routes = (url, options) => { const plan = url.includes('?'), save = !plan && url.endsWith('/export-text'); if ((step === 'plan' && plan) || (step.startsWith('save') && save)) api.closeSummaryDialog(true); return step === 'save-fails' && save ? { status: 500, body: { error: 'It failed' } } : base(url, options); };
    if (step === 'read') state.source = (_kind, _run, handle) => { handle.closeSummaryDialog(true); return { text: 'late words here' }; };
    await api.exportText(); assert.equal(log.toasts.length, 0, step + ': no message of success'); assert.equal(warning(), '', step + ': nothing said'); assert.deepEqual(api.get().exportedText, [], step + ': no file is known');
    assert.equal(log.fetches.map(each => each.method).join(), step === 'plan' || step === 'read' ? 'GET' : 'GET,POST', step); assert.equal(log.reads.length, step === 'plan' ? 0 : 1, step); assert.equal(api.get().exportingText, false, step);
  }
});
test('Export Text: a page turned to another first page (the last page the same) is not exported under the old name; the message of success has the name that was saved; a summary that is running is stopped', async () => {
  const { api, log, state, warning, book } = readerHarness(); book(); state.routes = (url, options) => { if (url.includes('?')) state.range = { first: 13, last: 13 }; return routesFor()(url, options); }; await api.exportText();
  assert.equal(warning(), 'The page changed. Choose Export Text again.'); assert.deepEqual(log.reads, []);
  state.range = { first: 12, last: 13 }; state.routes = routesFor({ name: 'Plan.txt', post: { status: 200, body: { ok: true, name: 'Done.txt', files: [{ name: 'Done.txt', modified: 1 }] } } }); await api.exportText(); assert.deepEqual(log.toasts, ['Text exported: Done.txt']);
  api.set({ summaryJobId: 'job1' }); log.fetches.length = 0; state.routes = routesFor(); await api.exportText(); assert.ok(log.fetches.some(each => each.method === 'DELETE' && each.url === '/api/summary/job1'), 'the summary that was being made is stopped on the server');
});
test('Export Text: the files of a book that is not on show any more are not kept; the page label is never below 1; a book with an odd id is asked for safely', async () => {
  const { api, log, state, $, book } = readerHarness(); book(); state.routes = (url, options) => { if (!url.includes('?') && url.endsWith('/export-text')) api.set({ currentBook: { id: 'b2', title: 'Other', format: 'PDF' } }); return routesFor()(url, options); }; await api.exportText();
  assert.deepEqual(api.get().exportedText, [], 'the other book has no files of this one'); assert.equal(log.toasts.length, 1, 'but the person is told what was saved'); assert.equal($('reader-export-open').hidden, true);
  state.label = () => 'q'; assert.equal(api.exportLabel(-3), 'p1'); assert.equal(api.exportLabel(-0.4), 'p1');
  const odd = readerHarness(); odd.book({ id: 'a/b c#1' }); odd.state.routes = routesFor(); await odd.api.exportText(); assert.ok(odd.log.fetches.every(each => each.url.startsWith('/api/book/a%2Fb%20c%231/')), JSON.stringify(odd.log.fetches.map(each => each.url)));
  await odd.api.showExportedText(); assert.equal(odd.log.fetches.at(-1).url, '/api/book/a%2Fb%20c%231/exported-text/show');
});
test('the button: not shown on another computer even when there are files; hidden again when a book of another computer is opened; a missing book or list does no harm', async () => {
  const off = readerHarness({ local: false }); off.book(); off.api.set({ exportedText: [{ name: 'a.txt' }] }); off.api.syncExportButton(); assert.equal(off.$('reader-export-open').hidden, true, 'a browser on another computer');
  const { api, state, $, book } = readerHarness(); book(); api.set({ exportedText: [{ name: 'a.txt' }] }); api.syncExportButton(); assert.equal($('reader-export-open').hidden, false);
  book({ remote: true, id: 'h2' }); await api.refreshExportedText(); assert.equal($('reader-export-open').hidden, true, 'the button of the book before is gone at once, not left on show');
  api.set({ currentBook: null, exportedText: [{ name: 'a.txt' }] }); api.syncExportButton(); assert.equal($('reader-export-open').hidden, true, 'no book on show: no button, whatever files were known'); await api.refreshExportedText(); assert.deepEqual(api.get().exportedText, [], 'no book: no files, and no error');
  book(); state.routes = routesFor({ post: { status: 200, body: { ok: true, name: 'Moby Dick 12-13.txt' } } }); await api.exportText(); assert.deepEqual(api.get().exportedText, [], 'an answer without a list of files: none, and no error'); assert.equal($('reader-export-open').hidden, true);
});
test('Export Text: a note that stays puts away the timer of the note before it; the end of the progress does not blank the note', async () => {
  const { api, log, $, state, book } = readerHarness(); api.readerWarning('first'); const timer = log.timers.length; api.readerWarning('second', true); assert.equal(log.cleared.at(-1), timer, 'the timer of the first would have hidden the second after five seconds');
  book(); state.routes = routesFor(); let seen = ''; state.source = (_kind, _run, handle) => { handle.setSummaryStatus('Recognizing the text of page 12…', true); handle.setSummaryStatus('', false); seen = $('reader-warning').textContent; return { text: 'ok words here' }; }; await api.exportText();
  assert.equal(seen, 'Recognizing the text of page 12…', 'an empty status leaves the note as it was (it was shown as an empty box)');
});
