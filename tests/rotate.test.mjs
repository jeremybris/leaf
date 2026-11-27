// Run with: node --test
// Edit > Rotate: the menu item, the app's side (on only while a PDF or a picture is open), the page's side (every page looked at through a turned viewport, the turn survives the reopening, a turned book
// is "marked up": the close asks, the copy carries the turn), the copy of a turned picture, and the build-time pdf.js patch that writes the turn into the saved PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const controls = require('../src/main/controls.cjs'), markedUp = require('../src/main/marked-up-copies.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), srcjs = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), patch = read('../scripts/patch-pdfjs-large-files.mjs'), readme = read('../docs/DETAILS.md');

// ---------------------------------------------------------------------------------------------------- the menu item
class FakeItem { constructor(options) { Object.assign(this, options); if (options.submenu) this.submenu = new FakeMenu(options.submenu.map(entry => (entry instanceof FakeItem ? entry : new FakeItem(entry)))); } }
class FakeMenu { constructor(items = []) { this.items = items; } append(item) { this.items.push(item); } insert(at, item) { this.items.splice(at, 0, item); } getMenuItemById(id) { const find = items => { for (const item of items) { if (item.id === id) return item; const found = item.submenu && find(item.submenu.items); if (found) return found; } return null; }; return find(this.items); } }
const edit = (...labels) => new FakeItem({ role: 'editMenu', label: 'Edit', submenu: labels.map(label => ({ label })) });

test('Rotate is added to the end of the Edit menu, switched off, once', () => {
  const menu = new FakeMenu([new FakeItem({ role: 'fileMenu', label: 'File' }), edit('Undo', 'Redo', 'Copy'), new FakeItem({ role: 'help', label: 'Help' })]), clicks = [];
  controls.addRotateToEdit(menu, FakeItem, window => clicks.push(window));
  const items = menu.items[1].submenu.items; assert.deepEqual(items.map(item => item.label || item.type), ['Undo', 'Redo', 'Copy', undefined, 'Rotate'].map((value, i) => (i === 3 ? 'separator' : value)), 'after what was there, behind a separator');
  const rotate = menu.getMenuItemById('leaf-rotate'); assert.equal(rotate.label, 'Rotate'); assert.equal(rotate.enabled, false, 'off until a book that can be turned is open'); assert.equal(rotate.accelerator, 'CommandOrControl+Alt+R');
  rotate.click(null, 'the window'); assert.deepEqual(clicks, ['the window']);
  controls.addRotateToEdit(menu, FakeItem, () => {}); assert.equal(menu.items[1].submenu.items.filter(item => item.id === 'leaf-rotate').length, 1, 'asking twice adds nothing');
});

test('an application menu with no Edit menu gets one, after File', () => {
  const menu = new FakeMenu([new FakeItem({ role: 'fileMenu', label: 'File' }), new FakeItem({ role: 'help', label: 'Help' })]);
  controls.addRotateToEdit(menu, FakeItem, () => {});
  assert.deepEqual(menu.items.map(item => item.label), ['File', '&Edit', 'Help']); assert.equal(menu.getMenuItemById('leaf-rotate').enabled, false);
  const bare = new FakeMenu([]); controls.addRotateToEdit(bare, FakeItem, () => {}); assert.equal(bare.items.length, 1);
});

test('the Controls text explains Rotate, and the app wires the menu, the page\'s on/off message and the click', () => {
  assert.ok(controls.SECTIONS.some(section => /Rotating the Pages/.test(section.heading) && section.items.some(([name, text]) => name === 'Rotate' && /Ctrl\+Alt\+R/.test(text) && /for PDF books; for any other book it is not shown/.test(text) && /original file is never changed/.test(text))));
  assert.match(main, /controlsHelp\.addRotateToEdit\(base, MenuItem, rotateFromMenu\)/); assert.match(main, /rotateItem = pdfMenu\.getMenuItemById\('leaf-rotate'\);/);
  assert.match(main, /ipcMain\.on\('leaf:rotatable', rotatableChanged\)/);
  assert.match(preload, /onRotate: callback =>[^\n]*ipcRenderer\.on\('leaf:rotate'/); assert.match(preload, /rotatable: flag => ipcRenderer\.send\('leaf:rotatable', flag === true\)/);
  assert.match(srcjs, /window\.leaf\?\.onRotate\?\.\(\(\)=>\{rotateBook\(\);\}\);/);
});

test('the menu item is switched on and off only by the library window; the click goes to the library window', () => {
  const start = main.indexOf('let insertPagesItem = null'), end = main.indexOf('function setLastReading('); assert.ok(start > 0 && end > start);
  const item = { enabled: false }, sent = [], win = { isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (...args) => sent.push(args) } }, remote = {};
  const run = new Function('BrowserWindow', 'appWindows', 'libraryWindow', 'item', main.slice(start, end) + '\nrotateItem = item;\nreturn { rotatableChanged, rotateFromMenu };')({ fromWebContents: contents => contents.win ?? null, getFocusedWindow: () => remote }, new Set([win]), () => win, item);
  run.rotatableChanged({ sender: { win } }, true); assert.equal(item.enabled, true);
  run.rotatableChanged({ sender: { win } }, 'yes'); assert.equal(item.enabled, false, 'only an exact true switches it on');
  run.rotatableChanged({ sender: { win } }, true); run.rotatableChanged({ sender: { win: remote } }, false); run.rotatableChanged({ sender: {} }, false); assert.equal(item.enabled, true, 'a window of a shared library, or none, cannot change it');
  run.rotateFromMenu(win); run.rotateFromMenu(remote); run.rotateFromMenu(null); assert.equal(sent.length, 3); assert.ok(sent.every(([channel]) => channel === 'leaf:rotate'), 'always to the library window');
});

// ---------------------------------------------------------------------------------------------------- the page: a turned viewport for every page
function turnHarness(rotation = 0) {
  const start = reader.indexOf('const turnedPages=new WeakMap();'), end = reader.indexOf('async function turnPicture(');
  assert.ok(start > 0 && end > start);
  const api = new Function(`let readerRotation=${rotation};\n` + reader.slice(start, end) + '\nreturn { turnedPage, turnedDocument, set: value => { readerRotation = value; } };')();
  const calls = [];
  const page = { rotate: 0, view: [0, 0, 612, 792], getViewport(parameters) { calls.push(parameters); return { rotation: parameters.rotation, scale: parameters.scale }; }, async render() { return this === page ? 'bound' : 'not bound'; }, number: 3 };
  const doc = { numPages: 9, annotationStorage: { kind: 'storage' }, getPage: async number => (number === 3 ? page : { ...page, rotate: 90, getViewport: page.getViewport }), saveDocument: async function () { return this === doc ? 'saved' : 'unbound'; } };
  return { ...api, page, doc, calls };
}

test('every page is looked at through a viewport turned by the reader\'s turn on top of the page\'s own rotation', async () => {
  const h = turnHarness(0), turned = h.turnedDocument(h.doc);
  assert.equal(turned.numPages, 9); assert.deepEqual(turned.annotationStorage, { kind: 'storage' });
  const page = await turned.getPage(3);
  assert.equal(page.getViewport({ scale: 1.5 }).rotation, 0, 'no turn: the page as it is'); assert.equal(h.calls.at(-1).scale, 1.5, 'the other parameters pass through');
  h.set(90); assert.equal(page.getViewport({ scale: 1 }).rotation, 90, 'the turn is read when the viewport is asked for');
  h.set(270); assert.equal(page.getViewport({ scale: 1 }).rotation, 270);
  const own = await turned.getPage(4); assert.equal(own.rotate, 90, 'the page\'s own properties are read through'); h.set(90); assert.equal(own.getViewport({ scale: 1 }).rotation, 180, 'a page that is turned already is turned further');
  h.set(270); assert.equal(own.getViewport({ scale: 1 }).rotation, 0, '90 + 270 is a full turn'); assert.equal(own.getViewport({ scale: 1, rotation: 180 }).rotation, 90, 'an explicit rotation is turned too');
  assert.equal(await page.render(), 'bound', 'methods keep working'); assert.equal(await turned.saveDocument(), 'saved', 'and so does saving');
});

test('a page is the same stand-in every time (caches keyed by the page keep working)', async () => {
  const h = turnHarness(0), turned = h.turnedDocument(h.doc); assert.equal(await turned.getPage(3), await turned.getPage(3)); assert.equal(h.turnedPage(h.page), h.turnedPage(h.page));
});

// ---------------------------------------------------------------------------------------------------- the page: what can be turned, the turn, the close
function rotateHarness(state = {}) {
  const start = reader.indexOf('function canRotate(){'), end = reader.indexOf('// The time a book is read for is counted'); assert.ok(start > 0 && end > start);
  const log = [], model = { bookLoaded: true, currentBook: { id: 'b', format: 'PDF' }, open: true, strokes: false, readerRotation: 0, pendingRotation: null, ...state };
  const code = 'return function(model, $, pdfInk, isImageFormat, window, toast, openReader){ let bookLoaded, currentBook, readerRotation, pendingRotation, rotatingBook = false; const sync=()=>{({bookLoaded,currentBook,readerRotation,pendingRotation}=model);}; sync();\n'
    + reader.slice(start, end).replace('export async function rotateBook', 'async function rotateBook').replace(/\bbookLoaded\b/g, 'model.bookLoaded').replace(/\bcurrentBook\b/g, 'model.currentBook').replace(/\breaderRotation\b/g, 'model.readerRotation').replace(/\bpendingRotation\b/g, 'model.pendingRotation')
    + '\nreturn { canRotate, reportRotatable, hasMarkup, rotateBook }; }';
  const api = new Function(code)()(model, () => ({ classList: { contains: () => model.open } }), { hasStrokes: () => model.strokes }, format => ['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF'].includes(format),
    { leaf: { rotatable: flag => log.push(['rotatable', flag]) } }, text => log.push(['toast', text]), async book => { log.push(['openReader', book.id, model.pendingRotation]); });
  return { ...api, model, log };
}

test('only a PDF or a picture that is open and has loaded can be turned; the app is told', () => {
  const ok = rotateHarness(); assert.equal(ok.canRotate(), true); ok.reportRotatable(); assert.deepEqual(ok.log, [['rotatable', true]]);
  for (const book of [{ format: 'EPUB' }, { format: 'MOBI' }, { format: 'FB2' }, { format: 'CBZ' }, { format: 'CBR' }, { format: 'ZIP' }]) assert.equal(rotateHarness({ currentBook: { id: 'x', ...book } }).canRotate(), false, book.format);
  for (const format of ['JPG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF']) assert.equal(rotateHarness({ currentBook: { id: 'x', format } }).canRotate(), true, format);
  assert.equal(rotateHarness({ bookLoaded: false }).canRotate(), false, 'still loading'); assert.equal(rotateHarness({ open: false }).canRotate(), false, 'closed'); assert.equal(rotateHarness({ currentBook: null }).canRotate(), false);
});

test('Rotate turns the book a quarter more each time, by reopening it; a book with pen markings is not turned', async () => {
  const h = rotateHarness(); await h.rotateBook(); assert.deepEqual(h.log.filter(([kind]) => kind === 'openReader'), [['openReader', 'b', 90]], 'reopened with a turn of 90');
  h.model.readerRotation = 90; h.model.pendingRotation = null; await h.rotateBook(); assert.deepEqual(h.log.filter(([kind]) => kind === 'openReader').at(-1), ['openReader', 'b', 180]);
  h.model.readerRotation = 270; h.model.pendingRotation = null; await h.rotateBook(); assert.deepEqual(h.log.filter(([kind]) => kind === 'openReader').at(-1), ['openReader', 'b', 0], 'a full turn is no turn');
  const inked = rotateHarness({ strokes: true }); await inked.rotateBook(); assert.deepEqual(inked.log.filter(([kind]) => kind === 'openReader'), []); assert.ok(inked.log.some(([kind, text]) => kind === 'toast' && /pen markings/.test(text)));
  const epub = rotateHarness({ currentBook: { id: 'e', format: 'EPUB' } }); await epub.rotateBook(); assert.deepEqual(epub.log, [], 'nothing for an EPUB');
});

test('a turned book is marked up (the close asks); turned back to where it was it is not', () => {
  assert.equal(rotateHarness().hasMarkup(), false); assert.equal(rotateHarness({ readerRotation: 90 }).hasMarkup(), true); assert.equal(rotateHarness({ readerRotation: 270 }).hasMarkup(), true);
  assert.equal(rotateHarness({ strokes: true }).hasMarkup(), true, 'pen markings still count'); assert.equal(rotateHarness({ readerRotation: 90, open: false }).hasMarkup(), false, 'a closed book has nothing to ask about');
  assert.ok(reader.includes("if(!hasMarkup()){closeReader();return;}") && reader.includes("if(open&&hasMarkup()){outsideBook=book;requestCloseReader();return;}"), 'the close and a book replacing it ask whenever there is markup');
});

test('wired: the turn survives the reopening, ends with the book, the pen waits, and the copy carries the turn', () => {
  assert.ok(reader.includes("reportReading(book.id);readerRotation=pendingRotation||0;pendingRotation=null;bookLoaded=false;bookFailed=false;turnedPicture=null;reportRotatable();"), 'a reopening takes the turn that was asked for, any other opening none');
  assert.ok(reader.includes("if(generation===readerGeneration){finishLoadWatch('loaded');bookLoaded=true;reportRotatable();syncNextBookButton();}"), 'turning is possible once the book has loaded');
  assert.ok(reader.includes("pdfDocumentKey=key;pdfDoc=turnedDocument(documentProxy);"), 'the reader holds the turned stand-in, not the shared document');
  assert.ok(reader.includes("function penAvailable(){return currentBook?.format==='PDF'&&!!pdfDoc&&!isAnimation()&&readerRotation===0;}"));
  assert.ok(reader.includes("if(readerRotation)storage.setValue('leaf-page-rotation',readerRotation);bytes=await pdfDoc.saveDocument();}finally{for(const {key} of entries)storage.remove(key);storage.remove('leaf-page-rotation');}"), 'the copy of a PDF carries the turn, which is taken out of the storage again');
  assert.ok(reader.includes("if(!entries.length&&!readerRotation)throw new Error('There are no markings to save.');"), 'a turn alone is something to save');
  assert.ok(reader.includes("if(currentBook&&isImageFormat(currentBook.format)&&turnedPicture)return saveTurnedPicture();"));
  assert.ok(reader.includes("const blob=await response.blob();if(generation!==readerGeneration)return;let shown=blob;turnedPicture=null;if(readerRotation){shown=await turnPicture(blob,readerRotation);"), 'a picture is turned in pixels: what is shown is what is saved');
});

// ---------------------------------------------------------------------------------------------------- the copy of a turned book
test('the copy of a picture keeps its kind of file; a PDF\'s copy is a PDF; both are found again by their names', () => {
  assert.equal(markedUpCopyName('Scan.PNG'), 'Scan (with pen markings).png'); assert.equal(markedUpCopyName('Photo.jpg', 2), 'Photo (with pen markings 2).jpg'); assert.equal(markedUpCopyName('Dune.pdf'), 'Dune (with pen markings).pdf');
  assert.equal(markedUpCopyName('Old.gif', 1, 'png'), 'Old (with pen markings).png', 'a GIF that was turned is saved as a PNG'); assert.equal(markedUpCopyName('noext'), 'noext (with pen markings).pdf');
  assert.equal(markedUp.originalNameOfCopy('Scan (with pen markings).png'), 'Scan.png'); assert.equal(markedUp.originalNameOfCopy('Photo (with pen markings 3).JPG'), 'Photo.jpg'); assert.equal(markedUp.originalNameOfCopy('Book (with pen markings).txt'), null, 'only the kinds of file a copy can be');
  const original = { path: 'D:\\Pics\\Scan.png', title: 'Scan' }, copy = { path: 'D:\\Pics\\Scan (with pen markings).png' };
  markedUp.linkMarkedUpCopies([original, copy]); assert.deepEqual(original.markedUpCopies, [copy.path]); assert.equal(copy.markedUpFrom, original.path, 'a turned picture\'s copy stands in for it in the library, like a PDF\'s');
});
function markedUpCopyName(...args) { return markedUp.markedUpCopyName(...args); }

test('wired: the server writes the copy of a turned picture (kind of file checked, name keeps the kind) and of a PDF as before', () => {
  assert.match(main, /const extension = String\(req\.query\.ext \|\| ''\)\.toLowerCase\(\), isPicture = \['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF'\]\.includes\(b\.format\);/);
  assert.match(main, /if \(b\.format !== 'PDF' && !isPicture\) return res\.status\(400\)/);
  assert.match(main, /!pictureTypes\[extension\] \|\| !Buffer\.isBuffer\(bytes\) \|\| bytes\.length < 16 \|\| !pictureTypes\[extension\]\.every\(\(value, index\) => bytes\[index\] === value\)/, 'bytes that are not that kind of picture are refused');
  assert.match(main, /markedUp\.markedUpCopyName\(path\.basename\(b\.path\), n, b\.format === 'PDF' \? '' : extension\)/);
  assert.ok(main.includes("if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-')") || main.includes("bytes.subarray(0, 5).toString('latin1') !== '%PDF-'"));
});

// ---------------------------------------------------------------------------------------------------- the pdf.js patch, the docs
test('the build patches pdf.js to write each page\'s turned /Rotate as an incremental update', () => {
  assert.match(patch, /annotationStorage\.get\("leaf-page-rotation"\)/);
  assert.match(patch, /leafRotated\.set\("Rotate", \(\(page\.rotate \+ leafTurn\) % 360 \+ 360\) % 360\);/);
  assert.match(patch, /changes\.put\(page\.ref, \{ data: leafRotated \}\);/); assert.match(patch, /'saving page rotation'/);
  assert.match(patch, /leafTurn % 90 === 0 && leafTurn % 360 !== 0/, 'only real quarter turns write anything');
});

test('the README describes Edit > Rotate', () => {
  assert.match(readme, /- Rotate\. Under Edit at the top of the application, Rotate \(Ctrl\+Alt\+R\)/);
  assert.match(readme, /It works for PDF books: since 1\.9\.15 it is in the menu only while a PDF is open/); assert.match(readme, /the original file is never changed/);
});

// ---------------------------------------------------------------------------------------------------- Rotate leaves the window as it is
test('Rotate does not make the window fullscreen; opening a book still does', async () => {
  const start = reader.indexOf('let rotatingBook=false,enteringBook=null;'), end = reader.indexOf('// --- Slow-loading log');
  assert.ok(start > 0 && end > start);
  const run = async (rotating) => {
    const calls = [];
    const api = new Function('window', 'fullscreenWanted', 'setReaderFullscreen', 'currentFullscreenMode', 'fullscreenQueue', reader.slice(start, end) + '\nreturn { enterBookFullscreen, set: value => { rotatingBook = value; } };')(
      { leaf: { setFullscreen() {} } }, 'off', async (mode, flag) => { calls.push([mode, flag]); }, () => 'off', Promise.resolve());
    api.set(rotating); await api.enterBookFullscreen(); return calls;
  };
  assert.deepEqual(await run(false), [['span', true], ['single', true]], 'a book opened from the library goes fullscreen');
  assert.deepEqual(await run(true), [], 'a book reopened by Rotate does not');
  assert.ok(reader.includes('rotatingBook=true;\n  try{await openReader(currentBook);}finally{rotatingBook=false;}') || reader.includes('rotatingBook=true;\r\n  try{await openReader(currentBook);}finally{rotatingBook=false;}'), 'Rotate sets it for the reopening only');
});