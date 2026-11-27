// Run with: node --test
// Edit > Delete Pages and Edit > Move Pages, the app's side: the changed book as a file and a record of its own (page-edits.cjs), where "Yes" puts it, the two menu items, and how everything is wired (main.cjs, preload, reader.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pageEdits = require('../src/main/page-edits.cjs'), controls = require('../src/main/controls.cjs'), markedUp = require('../src/main/marked-up-copies.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), docs = read('../docs/DETAILS.md');
const idFor = file => crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 20);
const pdf = (extra = '') => Buffer.from('%PDF-1.7\n' + 'x'.repeat(100) + extra + '\n%%EOF\n', 'latin1');
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-page-edits-'));
const base = { id: 'abc123', filename: 'Guide.pdf', title: 'The Guide', author: 'An Author', layout: 'spread', layoutSet: true, status: 'Reading', path: 'C:\\Books\\Guide.pdf' };

test('the changed book: a PDF file in Leaf\'s own folder and a record in memory that opens like a book opened from outside the library', async () => {
  const root = tempDir(); const store = pageEdits.createStore({ root, idFor });
  const record = await store.create(base, pdf(), { pages: 82, page: 7 });
  assert.equal(path.dirname(record.path), path.join(root, 'page-edits')); assert.match(path.basename(record.path), /^[a-f0-9]{16}\.pdf$/); assert.ok(fs.existsSync(record.path));
  assert.match(record.id, /^[a-f0-9]{20}$/, 'an id the reader reads through the fast path (hex)'); assert.equal(record.id, idFor(record.path));
  assert.equal(record.pageEditOf, 'abc123'); assert.equal(record.loose, true, 'it has no card in the library'); assert.equal(record.format, 'PDF');
  assert.deepEqual([record.title, record.author, record.filename, record.layout, record.layoutSet, record.pageCount], ['The Guide', 'An Author', 'Guide.pdf', 'spread', true, 82]);
  assert.equal(record.progress.page, 7); assert.ok(Math.abs(record.progress.value - 7 / 82) < 1e-9); assert.equal(record.bytes, fs.statSync(record.path).size);
  assert.equal(store.get(record.id), record); assert.equal(store.has(record.id), true);
  assert.equal((await store.create(base, pdf('2'), { pages: 10, page: 99, layout: 'manga' })).progress.page, 10, 'a page the book does not have is the last page');
  const withLayout = await store.create({ ...base, layoutSet: false }, pdf('3'), { pages: 10, page: 1, layout: 'single-fit' }); assert.deepEqual([withLayout.layout, withLayout.layoutSet], ['single-fit', true], 'the layout on the screen is kept');
  assert.equal(await store.remove(record.id), true); assert.equal(fs.existsSync(record.path), false); assert.equal(store.get(record.id), undefined); assert.equal(await store.remove(record.id), false);
  store.sweepSync(); assert.equal(fs.existsSync(path.join(root, 'page-edits')), false, 'a sweep leaves nothing'); assert.equal(store.list().length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test('only a PDF is kept, and no more than a few changed books at once (the oldest goes, with its file)', async () => {
  const root = tempDir(); const store = pageEdits.createStore({ root: () => root, idFor });
  await assert.rejects(store.create(base, Buffer.from('not a pdf at all, but long enough to pass the length check of sixty-four bytes in total'), { pages: 3, page: 1 }), error => error.status === 400);
  await assert.rejects(store.create(base, {}, { pages: 3, page: 1 }), error => error.status === 400);
  const first = await store.create(base, pdf('0'), { pages: 3, page: 1 }); const later = [];
  for (let n = 1; n <= pageEdits.MAX_EDITS; n++) later.push(await store.create(base, pdf(String(n)), { pages: 3, page: 1 }));
  assert.equal(store.list().length, pageEdits.MAX_EDITS); assert.equal(store.has(first.id), false); assert.equal(fs.existsSync(first.path), false, 'the file of the oldest is gone'); assert.ok(later.every(record => fs.existsSync(record.path)));
  assert.equal(fs.readdirSync(path.join(root, 'page-edits')).length, pageEdits.MAX_EDITS);
  store.sweepSync(); fs.rmSync(root, { recursive: true, force: true });
});

test('a changed book keeps the read mark of the book (and does not make one at the last page); what it read goes to the book that keeps it, with the status', async () => {
  const root = tempDir(); const store = pageEdits.createStore({ root, idFor });
  const unread = await store.create({ ...base, progress: { value: 0, page: 1 } }, pdf('a'), { pages: 80, page: 80 });
  assert.equal(unread.progress.atEnd, false, 'landing on the last page is not reading to it'); assert.equal(require('../src/main/read-state.cjs').readStatus(unread.progress), 'Reading', 'not Finished');
  const finished = await store.create({ ...base, progress: { value: .99, read: true, page: 84 } }, pdf('b'), { pages: 82, page: 7 }); assert.equal(finished.progress.read, true); assert.equal(require('../src/main/read-state.cjs').readStatus(finished.progress), 'Finished');
  const heldUnread = await store.create({ ...base, progress: { value: .99, read: false, page: 84 } }, pdf('c'), { pages: 82, page: 7 }); assert.equal(heldUnread.progress.read, false);
  const target = { status: 'Unread', progress: { value: 0, page: 1 } }; pageEdits.carryReading(unread, target); assert.equal(target.status, 'Reading'); assert.equal(target.progress.page, 80);
  const done = { status: 'Unread' }; pageEdits.carryReading({ ...unread, progress: { value: .999, page: 80, atEnd: true, read: true } }, done); assert.equal(done.status, 'Finished', 'read to the end in the changed book: finished');
  store.sweepSync(); fs.rmSync(root, { recursive: true, force: true });
});

test('"Yes" goes over the marked up copy that is there: the book that is the copy, or the copy of the original that is open; a new copy only when there is none', () => {
  const original = { id: 'o', path: 'C:\\B\\Guide.pdf' }, copy = { id: 'c', path: 'C:\\B\\Guide (with pen markings).pdf', markedUpFrom: 'C:\\B\\Guide.pdf' };
  assert.deepEqual(pageEdits.chooseTarget(copy, copy), { kind: 'copy', book: copy }, 'the open book is the copy: it is written over');
  assert.deepEqual(pageEdits.chooseTarget(original, copy), { kind: 'copy', book: copy }, 'the original is open but has a copy: the copy is written over');
  assert.deepEqual(pageEdits.chooseTarget(original, original), { kind: 'new' }, 'no copy yet: a new one');
  assert.deepEqual(pageEdits.chooseTarget(original, undefined), { kind: 'new' });
  assert.deepEqual(pageEdits.chooseTarget(copy, undefined), { kind: 'copy', book: copy });
  const coloured = { id: 'k', path: 'C:\\B\\Guide (in colour).pdf', markedUpFrom: 'C:\\B\\Guide.pdf' };
  assert.deepEqual(pageEdits.chooseTarget(original, coloured), { kind: 'new' }, 'a book coloured as a whole is not written over with the uncoloured pages of the original');
  assert.deepEqual(pageEdits.chooseTarget(coloured, coloured), { kind: 'copy', book: coloured }, 'the coloured copy itself, edited, is written over');
});

test('a book opened from outside the library has no card: its copy is found by name beside it, written over when it is there', () => {
  const book = path.join('D:\\Docs', 'Guide.pdf'), copy1 = path.join('D:\\Docs', 'Guide (with pen markings).pdf'), copy2 = path.join('D:\\Docs', 'Guide (with pen markings 2).pdf');
  const none = pageEdits.chooseLooseTarget({ path: book }, markedUp, () => false); assert.equal(none.file, undefined); assert.equal(none.name(1), 'Guide (with pen markings).pdf'); assert.equal(none.name(2), 'Guide (with pen markings 2).pdf');
  assert.deepEqual(pageEdits.chooseLooseTarget({ path: book }, markedUp, file => file === copy1), { file: copy1 });
  assert.deepEqual(pageEdits.chooseLooseTarget({ path: book }, markedUp, file => file === copy1 || file === copy2), { file: copy2 }, 'the last of the copies');
  assert.deepEqual(pageEdits.chooseLooseTarget({ path: copy1 }, markedUp, () => true), { file: copy1 }, 'the file that is open is itself a marked up copy');
});

test('what the changed book read goes to the book that keeps it: its place, the time read, its layout and its page count', () => {
  const target = { progress: { value: .9, page: 80 }, readSeconds: 100, lastOpenedAt: 5, pageCount: 84, layout: 'single-fit', layoutSet: false };
  pageEdits.carryReading({ progress: { value: .1, page: 7, locator: null }, readSeconds: 20, lastOpenedAt: 9, pageCount: 82, layout: 'spread', layoutSet: true }, target);
  assert.equal(target.progress.page, 7); assert.equal(target.progress.value, .1); assert.ok(target.progress.updatedAt > 0); assert.equal(target.readSeconds, 120); assert.equal(target.lastOpenedAt, 9); assert.equal(target.pageCount, 82); assert.deepEqual([target.layout, target.layoutSet], ['spread', true]);
  const keep = { layout: 'single-fit', layoutSet: false }; pageEdits.carryReading({ layout: 'spread', layoutSet: false, progress: { page: 1 } }, keep); assert.deepEqual([keep.layout, keep.layoutSet], ['single-fit', false], 'a layout nobody chose is not carried');
});

test('Edit gets "Insert Pages…", "Delete Pages…" and "Move Pages…" under Rotate, off until a PDF is open; once, and in a menu without Edit nothing is made up', () => {
  class Item { constructor(options) { Object.assign(this, options); } }
  class Submenu { constructor(items) { this.items = items; } append(item) { this.items.push(item); } insert(at, item) { this.items.splice(at, 0, item); } }
  const edit = () => new Item({ role: 'editMenu', submenu: new Submenu([new Item({ label: 'Undo' }), new Item({ label: 'Copy' }), new Item({ type: 'separator' }), new Item({ id: 'leaf-rotate', label: 'Rotate' })]) });
  const menu = { items: [new Item({ role: 'fileMenu' }), edit(), new Item({ role: 'help' })] }, clicks = [];
  assert.equal(controls.addPageEditsToEdit(menu, Item, (kind, window) => clicks.push([kind, window])), menu);
  const items = menu.items[1].submenu.items; assert.deepEqual(items.map(item => item.id || item.label || item.type), ['Undo', 'Copy', 'separator', 'leaf-rotate', 'leaf-insert-pages', 'leaf-delete-pages', 'leaf-move-pages']);
  assert.deepEqual(items.slice(4).map(item => [item.label, item.enabled]), [['Insert Pages\u2026', false], ['Delete Pages\u2026', false], ['Move Pages\u2026', false]]);
  items[4].click({}, 'w0'); items[5].click({}, 'w1'); items[6].click({}, 'w2'); assert.deepEqual(clicks, [['insert', 'w0'], ['delete', 'w1'], ['move', 'w2']], 'each asks the window it was clicked in');
  controls.addPageEditsToEdit(menu, Item, () => {}); assert.equal(menu.items[1].submenu.items.length, 7, 'asking twice does not add them twice');
  const bare = { items: [new Item({ role: 'fileMenu' }), new Item({ role: 'help' })], append() { throw new Error('nothing is made up'); }, insert() { throw new Error('nothing is made up'); } };
  assert.equal(controls.addPageEditsToEdit(bare, Item, () => {}), bare); assert.equal(bare.items.length, 2);
  const noRotate = { items: [new Item({ label: '&Edit', submenu: new Submenu([new Item({ label: 'Copy' })]) })] }; controls.addPageEditsToEdit(noRotate, Item, () => {}); assert.deepEqual(noRotate.items[0].submenu.items.map(item => item.id || item.label || item.type), ['Copy', 'separator', 'leaf-insert-pages', 'leaf-delete-pages', 'leaf-move-pages']);
  assert.ok(!/accelerator/.test(controls.addPageEditsToEdit.toString()), 'no keys: Delete is the key of text, Ctrl+Alt+letter is AltGr');
});

test('wired in the app: the menu is added around Rotate, the page says when the items are on, and only a window of the app and only this computer may change a book\'s pages', () => {
  assert.ok(main.includes('controlsHelp.addControlsToHelp(Menu.buildFromTemplate(controlsHelp.fallbackTemplate()), MenuItem, showControls)') && main.includes('controlsHelp.addPageEditsToEdit(controlsHelp.addRotateToEdit(base, MenuItem, rotateFromMenu), MenuItem, pageEditFromMenu)'), 'two menus, made from the one Electron makes');
  assert.ok(main.includes("insertPagesItem = pdfMenu.getMenuItemById('leaf-insert-pages'); deletePagesItem = pdfMenu.getMenuItemById('leaf-delete-pages'); movePagesItem = pdfMenu.getMenuItemById('leaf-move-pages');") && main.includes('applyPageItemStates(); Menu.setApplicationMenu(plainMenu);'));
  assert.ok(main.includes("ipcMain.on('leaf:save-progress-sync', saveProgressNow); ipcMain.on('leaf:pages-editable', pagesEditableChanged); ipcMain.on('leaf:pdf-open', pdfOpenChanged); ipcMain.handle('leaf:pick-insert-pictures', pickInsertPictures);"));
  assert.match(main, /function pagesEditableChanged\(event, flag\) \{\s*const win = BrowserWindow\.fromWebContents\(event\.sender\);\s*if \(!win \|\| !appWindows\.has\(win\)\) return;\s*pageItemState\.editable = flag === true; applyPageItemStates\(\);/);
  assert.ok(main.includes("target.webContents.send('leaf:page-edit', kind === 'move' ? 'move' : kind === 'insert' ? 'insert' : 'delete');"));
  assert.match(preload, /onPageEdit: callback =>[^\n]*ipcRenderer\.on\('leaf:page-edit', handler\)[^\n]*ipcRenderer\.removeListener\('leaf:page-edit', handler\)/); assert.match(preload, /pagesEditable: flag => ipcRenderer\.send\('leaf:pages-editable', flag === true\)/); assert.match(preload, /pdfOpen: flag => ipcRenderer\.send\('leaf:pdf-open', flag === true\)/); assert.match(preload, /pickInsertPictures: \(\) => ipcRenderer\.invoke\('leaf:pick-insert-pictures'\)/);
  for (const route of ["web.post('/api/page-edit', express.raw", "web.delete('/api/page-edit/:id', async", "web.post('/api/page-edit/:id/save', express.raw"]) {
    const at = main.indexOf(route); assert.ok(at > 0, route); assert.match(main.slice(at, at + 400), /if \(!localRequest\(req\)\) return res\.(status\(403\)\.json|sendStatus\(403\))/, route + ' is for this computer only');
  }
  assert.ok(main.includes("(!req || localRequest(req) ? looseBooks.get(id) || pageEditBooks.get(id) : undefined)"), 'the changed book is found by its id, for this computer only');
  assert.ok(main.includes("pageEditBooks.sweepSync();   // (changed pages that were never kept") && main.includes("app.on('before-quit', () => { pageEditBooks.sweepSync(); });"), 'what was never kept is swept at a start and at a quit');
  assert.ok(main.includes("if (typeof id === 'string' && bookById(id)) setLastReading(pageEditBooks.get(id)?.pageEditOf || id);"), 'a changed book that is open stands for the book it came from in "the book to reopen at the next start"');
  assert.ok(!/looseBooks\.set\([^)]*pageEdit/.test(main) && !/openedFiles: \[\.\.\.looseBooks\.values\(\), /.test(main), 'a changed book is never remembered with the books opened from outside');
});

test('wired in the save: Yes puts the changed book (and a pen marking or turn made since) over the marked up copy; No throws it away; the window knows when the menu may be used', () => {
  assert.ok(reader.includes("function hasMarkup(){return pdfInk.hasStrokes()||(readerRotation!==0&&canRotate())||(!!currentBook?.pageEditOf&&$('reader-backdrop').classList.contains('open'));}"), 'a changed book is marked up (even while it is loading): the close asks');
  assert.ok(reader.includes("function canEditPages(){return canRotate()&&currentBook.format==='PDF'&&!currentBook.remote&&!String(currentBook.id).startsWith('h');}"), 'a PDF of this computer');
  assert.ok(reader.includes("function isPdfOpen(){return canRotate()&&currentBook.format==='PDF';}") && reader.includes("window.leaf?.pdfOpen?.(isPdfOpen());window.leaf?.rotatable?.(isPdfOpen());window.leaf?.pagesEditable?.(canEditPages());"), 'the four items are in the menu only while a PDF is open');
  assert.ok(reader.includes("if(currentBook?.pageEditOf)return savePageEdits();"));
  assert.match(reader, /\$\('ink-dialog-no'\)\.onclick=\(\)=>\{const edit=currentBook\?\.pageEditOf\?currentBook\.id:'',base=currentBook\?\.pageEditOf\|\|'',layout=edit&&layoutChangedThisSession&&validLayouts\.has\(readerLayout\)\?readerLayout:'';hideInkDialog\(\);closeReader\(\);if\(edit\)discardPageEdit\(edit,\{carry:true,base,layout\}\);\};/, 'No: the book closes and the changed file is thrown away (its time read and its layout go to the book)');
  assert.ok(reader.includes("if(currentBook?.id!==made.id||!$('reader-backdrop').classList.contains('open')){discardPageEdit(made.id);return;}"), 'a book closed or replaced while the changed one loads: nothing is left over');
  assert.ok(reader.includes("if(book.pageEditOf){readerWarning('The pages of this book were changed"), 'the text of a changed book is not exported beside the temporary file');
  assert.ok(reader.includes("readClock.settle();captureReadingPosition();commitContinuousProgress();flushSave();await new Promise(resolve=>setTimeout(resolve,250));"), 'what was read is reported before the changed book is kept');
  assert.ok(reader.includes("yes.disabled=error?.noRetry===true;"), 'a changed book that is gone cannot be tried again');
  assert.ok(reader.includes("fetch('/api/page-edit/'+encodeURIComponent(currentBook.id)+'/save',"), 'Yes: the app is told to keep it');
  assert.ok(reader.includes("storage.setValue('leaf-page-rotation',readerRotation);bytes=await pdfDoc.saveDocument();}finally{for(const {key} of entries)storage.remove(key);storage.remove('leaf-page-rotation');}}"), 'a pen marking or a turn is written by PDF.js into the bytes sent');
  assert.ok(reader.includes("note.textContent=edited?'Saving the changes\u2026':'Saving a copy with your pen markings"));
  assert.ok(html.includes('<p class="ink-dialog-text" id="ink-dialog-text">Do you want to save the changes?</p>'), 'the question as asked for');
  assert.ok(reader.includes("closePageOrganizer(true);\n  readerGeneration++;"), 'the window for the pages goes when the book does');
  assert.ok(src.includes("window.leaf?.onPageEdit?.(kind=>{startPageEdit(kind,showMessage);});") && src.includes("const startPageEdit=(...args)=>withReader(reader=>reader.startPageEdit(...args));"));
  assert.ok(reader.includes("rotatingBook=true;try{await openReader(made);}finally{rotatingBook=false;}"), 'the window is left as it is when the changed book is opened (no fullscreen again)');
  assert.ok(reader.includes("if(pdfInk.hasStrokes()){toast('Save or take away the pen markings before changing the pages.');return;}"), 'pen markings are by page of the book as it is now');
});

test('the window for the pages is in the page, above the reader, and the README says what it does', () => {
  for (const id of ['pages-backdrop', 'pages-heading', 'pages-intro', 'pages-pages', 'pages-before', 'pages-pick-pages', 'pages-pick-place', 'pages-grid', 'pages-summary', 'pages-hint', 'pages-error', 'pages-progress', 'pages-cancel', 'pages-go', 'pages-x']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(read('../src/renderer/style.css'), /\.pages-backdrop\{z-index:13\}/, 'above the reader, like the Print menu');
  assert.match(docs, /Delete Pages/); assert.match(docs, /Move Pages/);
});
