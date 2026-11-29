// Whole books coloured in the background (1.8.87): colour-copies.cjs gathers the pages the hidden window colours and saves them beside the original as its coloured copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createColourCopies, colourable, extensionOf } = require('../src/main/colour-copies.cjs');
const { ZipFileWriter, readZip } = require('../src/main/convert/zip.cjs');
const { PdfFileWriter } = require('../src/main/convert/pdf-write.cjs');
const { markedUpCopyName, originalNameOfCopy } = require('../src/main/marked-up-copies.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-colour-'));
// A small valid JPEG (1x1, from a known-good byte sequence) and PNG, for the pages.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

function harness({ format = 'CBZ', saveFails = false } = {}) {
  const dir = tempDir(), asked = [], saved = [], library = path.join(dir, 'library'); fs.mkdirSync(library);
  const book = { id: 'b1', title: 'Shomin', filename: 'Shomin.' + format.toLowerCase(), format, path: path.join(library, 'Shomin.' + format.toLowerCase()) }; fs.writeFileSync(book.path, 'original');
  const copies = createColourCopies({ dir: path.join(dir, 'colorizing'), zipWriter: ZipFileWriter, pdfWriter: PdfFileWriter, ask: job => asked.push(job),
    saveCopy: async (b, ext, kind, write) => { if (saveFails) throw new Error('disk full'); const target = path.join(library, markedUpCopyName(path.basename(b.path), 1, ext, kind)); await write(target); saved.push({ ext, kind, target }); return { path: target, name: path.basename(target), id: 'copy1' }; } });
  return { dir, book, copies, asked, saved };
}

test('what can be coloured whole, and the name a page keeps in the copy', () => {
  assert.ok(colourable({ format: 'CBZ' }) && colourable({ format: 'PDF' }) && colourable({ format: 'RAR5' }) && colourable({ format: 'PNG' })); assert.ok(!colourable({ format: 'EPUB' }) && !colourable(null));
  assert.equal(extensionOf('image/jpeg'), 'jpg'); assert.equal(extensionOf('image/png'), 'png'); assert.equal(extensionOf('image/webp'), 'webp'); assert.equal(extensionOf(''), 'jpg');
  const { copies } = harness();
  assert.equal(copies.entryName({ name: 'Shomin Sample Volume 01 026.png', ext: 'jpg' }), 'Shomin Sample Volume 01 026.jpg', 'a coloured page is a JPEG whatever it was; the stem keeps the order');
  assert.equal(copies.entryName({ name: 'vol1/pages/007.webp', ext: 'webp' }), '007.webp', 'a folder inside the archive is left behind');
  assert.equal(markedUpCopyName('Shomin.cbr', 1, 'cbz', 'colour'), 'Shomin (in colour).cbz'); assert.equal(markedUpCopyName('Book.pdf', 3, '', 'colour'), 'Book (in colour 3).pdf'); assert.equal(originalNameOfCopy('Shomin (in colour).cbz'), 'Shomin.cbz'); assert.equal(originalNameOfCopy('Book (in colour 3).pdf'), 'Book.pdf');
  assert.equal(originalNameOfCopy('A (with pen markings).pdf'), 'A.pdf', 'the older copies as before');
});

test('a comic coloured whole: the job asked of the worker, the pages gathered in order, a .cbz of them saved beside the original as its coloured copy, the pages swept up', async () => {
  const { book, copies, asked, saved } = harness();
  const job = await copies.start(book); assert.equal(job.state, 'queued'); assert.equal(asked.length, 1); assert.equal(asked[0].kind, 'colorize-book'); assert.equal(asked[0].bookId, 'b1');
  assert.equal((await copies.start(book)).state, 'queued', 'asked again while it runs: the same job'); assert.equal(asked.length, 1);
  await copies.page('b1', { index: 1, total: 3, name: 'p002.png', type: 'image/jpeg' }, JPEG);
  await copies.page('b1', { index: 0, total: 3, name: 'p001.png', type: 'image/png' }, PNG);   // (a page in colour already: kept as it came)
  assert.deepEqual([copies.status('b1').state, copies.status('b1').done, copies.status('b1').total], ['colouring', 2, 3]); assert.equal(copies.running(), 1);
  await copies.page('b1', { index: 2, total: 3, name: 'p003.jpg', type: 'image/jpeg' }, JPEG);
  const done = await copies.finish(book, { total: 3 });
  assert.equal(done.state, 'done'); assert.equal(done.copy.name, 'Shomin (in colour).cbz'); assert.equal(saved[0].ext, 'cbz'); assert.equal(saved[0].kind, 'colour');
  const zip = readZip(fs.readFileSync(saved[0].target)); assert.deepEqual(zip.names, ['p001.png', 'p002.jpg', 'p003.jpg'], 'in page order, the coloured pages as JPEGs, the colour page as it was'); assert.deepEqual(zip.read('p001.png'), PNG);
  assert.ok(!fs.existsSync(path.join(copies.dir, 'b1')), 'the pages swept up'); assert.equal(copies.running(), 0); assert.equal(copies.all().length, 1);
  assert.equal((await copies.start(book)).state, 'queued', 'done: a new job can be begun');
});

test('a PDF coloured whole becomes a PDF of its coloured pages; a picture stays a picture', async () => {
  const pdf = harness({ format: 'PDF' });
  await pdf.copies.start(pdf.book); await pdf.copies.page('b1', { index: 0, total: 2, name: 'page-0001.jpg', type: 'image/jpeg' }, JPEG); await pdf.copies.page('b1', { index: 1, total: 2, name: 'page-0002.jpg', type: 'image/jpeg' }, JPEG);
  const done = await pdf.copies.finish(pdf.book, { total: 2 }); assert.equal(done.state, 'done'); assert.equal(done.copy.name, 'Shomin (in colour).pdf');
  const bytes = fs.readFileSync(pdf.saved[0].target); assert.equal(bytes.subarray(0, 5).toString(), '%PDF-'); assert.match(bytes.toString('latin1'), /\/Count 2/);
  const picture = harness({ format: 'PNG' });
  await picture.copies.start(picture.book); await picture.copies.page('b1', { index: 0, total: 1, name: 'Shomin.png', type: 'image/jpeg' }, JPEG);
  const one = await picture.copies.finish(picture.book, { total: 1 }); assert.equal(one.copy.name, 'Shomin (in colour).jpg'); assert.deepEqual(fs.readFileSync(picture.saved[0].target), JPEG);
});

test('a book in color already is not coloured, and says so; a failure, a short count and a copy that cannot be saved are reported; a text book is refused', async () => {
  const { book, copies } = harness();
  await copies.start(book); const inColour = await copies.finish(book, { inColour: true, total: 10 }); assert.equal(inColour.state, 'in-colour'); assert.match(inColour.error, /already in color/);
  await copies.start(book); await copies.page('b1', { index: 0, total: 3, name: 'a.jpg', type: 'image/jpeg' }, JPEG); const short = await copies.finish(book, { total: 3 }); assert.equal(short.state, 'failed'); assert.match(short.error, /Only 1 of 3/);
  await copies.start(book); const failed = await copies.finish(book, { error: 'no model' }); assert.equal(failed.state, 'failed'); assert.equal(failed.error, 'no model');
  const broken = harness({ saveFails: true }); await broken.copies.start(broken.book); await broken.copies.page('b1', { index: 0, total: 1, name: 'a.jpg', type: 'image/jpeg' }, JPEG); const lost = await broken.copies.finish(broken.book, { total: 1 }); assert.equal(lost.state, 'failed'); assert.match(lost.error, /disk full/);
  assert.equal((await copies.start({ id: 'e1', format: 'EPUB' })).state, 'not-colourable');
  assert.equal(await copies.page('nobody', { index: 0 }, JPEG), null); assert.equal(await copies.finish({ id: 'nobody' }, {}), null);
});

test('wired: the ⋮ menu item, the message for a book in colour, the heart, the Library box, the hidden window\'s job, the paintbrush kept with the book', () => {
  const main = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html');
  assert.ok(main.includes("const colourCopies = createColourCopies({ dir: path.join(app.getPath('userData'), 'colorizing'), zipWriter: ZipFileWriter, pdfWriter: PdfFileWriter,") && main.includes("async function startBookColouring(book, { auto = false } = {}) {") && main.includes("web.post('/api/book/:id/colorize-book', async (req, res) => {") && main.includes("web.post('/api/book/:id/colorize-book/page', express.raw({ type: () => true, limit: '80mb' }), async (req, res) => {") && main.includes("web.post('/api/book/:id/colorize-book/finish', async (req, res) => {") && main.includes("web.get('/api/colorize-book', (req, res) => {"), 'the program gathers the pages and saves the copy');
  assert.equal((main.match(/if \(b\.favorite === true\) colourOnHeart\(b\)\.catch\(\(\) => \{\}\);/g) || []).length, 2, 'a heart given either way has the book looked after (colourOnHeart: the favorites work, or the colouring at once)');
  assert.ok(main.includes("web.put('/api/settings/auto-colorize', (req, res) => {") && main.includes("autoColorize = saved.autoColorize !== false;") && main.includes("minimizeToTray, useGpu, autoColorize") && main.includes("autoColorize: local ? autoColorize : undefined,"), 'the Library setting kept');
  assert.ok(reader.includes("if(job.kind==='colorize-book')await colourWholeBook(book,generation);") && reader.includes("async function colourWholeBook(book,generation){") && reader.includes("if(colorState.mono!==true){await post('finish',JSON.stringify({inColour:true,total}),'application/json');return;}") && reader.includes("await post('page?index='+i+'&total='+total+'&name='+encodeURIComponent(name),out,type);"), 'the hidden window colours every page and posts them');
  assert.ok(reader.includes("function colorWanted(){return currentBook?.colorize===true||(currentBook?.colorize!==false&&autoColorizePreferred());}") && reader.includes("function colorEnabled(){return !headless&&colorState.mono===true&&colorWanted();}") && reader.includes("const on=!colorWanted();currentBook.colorize=on;currentBook.colorizeAt=Date.now();") && reader.includes("const on=twin?twin.colored?.id===currentBook?.id:colorWanted();button.setAttribute('aria-pressed',on?'true':'false');"), 'the paintbrush\'s choice is the book\'s own, the library\'s setting otherwise');
  assert.ok(src.includes("export const autoColorizePreferred=()=>state.autoColorize!==false;") && src.includes("colourWhole.textContent=colourJobLabel(colourJob);colourWhole.hidden=!isLocalApp||!isColourable(book);") && src.includes("menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,") && src.includes("showMessage('Cannot colorize this book','This book cannot be colorized because it is already in color.')") && src.includes("$('auto-colorize').onchange=event=>setAutoColorize(event.target.checked);"), 'the menu item, the message, the box');
  assert.ok(main.includes("web.get('/api/book/:id/colorized-page', async (req, res) => {") && main.includes("web.post('/api/book/:id/colorized-page', express.raw({ type: () => true, limit: '40mb' }), async (req, res) => {") && main.includes("'colorized-page': ['GET', 'POST'],") && main.includes("await downloaded.clearKind('coloured'); }") && reader.includes("const kept=await fetch(keptUrl).then(response=>response.ok?response.blob():null).catch(()=>null);") && reader.includes("fetch(keptUrl,{method:'POST',headers:{'Content-Type':result.type||'image/webp'},body:result}).catch(()=>{});"), 'the coloured pages kept on disk until the cache is emptied, and shown again at once');
  assert.ok(html.includes('<div class="backdrop" id="message-backdrop"><section class="dialog message-dialog" role="alertdialog"') && html.includes('<input type="checkbox" id="auto-colorize" checked><span>Automatically Color Black-and-White Books</span>') && /id="default-reading-layout"[^]*id="auto-colorize"[^]*id="cache-charts"/.test(html), 'the pop-up and the box under Library');
});
