// Run with: node --test
// Starting where you stopped: Leaf closed while a book is open in the reader starts with that book, on the page it was left on; a book that Windows asks for (File Explorer) replaces it.
// The page tells the app which book is open (preload `reading`), the app remembers it (lastReading in library.json), the window's last words are written synchronously as it closes
// (`saveProgressSync`), and the next start builds the first window's request (startupRequests). main.cjs needs Electron, so its functions are cut out of the source text and run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), reader = read('../src/renderer/reader.js'), readme = read('../docs/DETAILS.md');
const pkg = JSON.parse(read('../package.json'));
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' exists in main.cjs');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('unbalanced ' + name);
}

function harness({ catalog = [], looseBooks = new Map(), last = null, existing = null, appWindow = true, persistFails = false, openRequest = async asked => (asked.error ? { error: asked.error } : { book: { id: 'asked', path: asked.file } }) } = {}) {
  const log = { persisted: 0, warned: [] };
  const win = {}, other = {}, appWindows = new Set(appWindow ? [win] : []);
  const code = 'let lastReading = init, hostResume = null;\nconst foreignCopyById = () => null, keepAwake = { reading() {} };\n' + ['setLastReading', 'readingChanged', 'resumeRequest', 'startupRequests', 'cleanProgress', 'saveProgressNow', 'applyProgress', 'catalogBook', 'bookById', 'cancelHostResume'].map(functionSource).join('\n')
    + '\nreturn { setLastReading, readingChanged, resumeRequest, startupRequests, cleanProgress, saveProgressNow, applyProgress, bookById, last: () => lastReading };';
  const api = new Function('BrowserWindow', 'appWindows', 'persist', 'fileMayExist', 'catalog', 'looseBooks', 'pageEditBooks', 'localRequest', 'buildOpenRequest', 'hostConn', 'init', 'Date', 'console', 'readState', code)(
    { fromWebContents: contents => (contents === win ? win : contents === other ? other : null) }, appWindows, () => { if (persistFails) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); log.persisted++; }, file => (existing ? existing.has(file) : true), catalog, looseBooks, { get: () => undefined }, req => !req || req.local !== false, openRequest, { hasBook: () => false, publicState: () => ({ url: '' }) }, last, { now: () => 4242 }, { warn: (...args) => log.warned.push(args[0]) }, require('../src/main/read-state.cjs'));
  return { ...api, log, from: { app: { sender: win }, stranger: { sender: other }, gone: { sender: {} } } };
}
const lib = (id, extra = {}) => ({ id, path: 'C:\\Books\\' + id + '.pdf', title: id, progress: { value: 0.2, page: 7 }, ...extra });

// ---------------------------------------------------------------------------------------------------- what is remembered
test('the book that is open is remembered, once per change, and forgotten when the reader closes', () => {
  const h = harness({ catalog: [lib('a'), lib('b')] });
  assert.equal(h.last(), null);
  h.setLastReading('a'); assert.deepEqual(h.last(), { id: 'a' }); assert.equal(h.log.persisted, 1, 'written to library.json');
  h.setLastReading('a'); assert.equal(h.log.persisted, 1, 'the same book again changes nothing');
  h.setLastReading('b'); assert.deepEqual(h.last(), { id: 'b' }); assert.equal(h.log.persisted, 2);
  h.setLastReading(null); assert.equal(h.last(), null); assert.equal(h.log.persisted, 3);
  h.setLastReading(null); assert.equal(h.log.persisted, 3, 'nothing to forget: nothing written');
});

test('only the library window can say which book is open, and only about a book Leaf has', () => {
  const h = harness({ catalog: [lib('a')], looseBooks: new Map([['loose1', { id: 'loose1', path: 'D:\\x\\l.epub', loose: true }]]) });
  h.readingChanged(h.from.app, 'a'); assert.deepEqual(h.last(), { id: 'a' });
  h.readingChanged(h.from.app, 'loose1'); assert.deepEqual(h.last(), { id: 'loose1' }, 'a book opened from outside the library counts too');
  h.readingChanged(h.from.app, 'nope'); assert.deepEqual(h.last(), { id: 'loose1' }, 'an id that is no book is ignored');
  for (const bad of [42, {}, ['a'], undefined, true]) { h.readingChanged(h.from.app, bad); assert.deepEqual(h.last(), { id: 'loose1' }, JSON.stringify(bad)); }
  h.readingChanged(h.from.stranger, null); h.readingChanged(h.from.gone, null); assert.deepEqual(h.last(), { id: 'loose1' }, 'a window that is not the library window (a shared library\'s) cannot change it');
  h.readingChanged(h.from.app, null); assert.equal(h.last(), null, 'the reader was closed');
});

// ---------------------------------------------------------------------------------------------------- the next start
test('the next start opens the book that was open, with its saved page; not a book that is gone', () => {
  const book = lib('a', { progress: { value: 0.37, page: 31 } });
  const h = harness({ catalog: [book], last: { id: 'a' } });
  const request = h.resumeRequest(); assert.equal(request.book, book, 'the library\'s record, with its page'); assert.equal(request.resumed, true); assert.equal(request.book.progress.page, 31);
  assert.equal(harness({ catalog: [book], last: null }).resumeRequest(), null, 'the reader was closed: nothing to reopen');
  assert.equal(harness({ catalog: [], last: { id: 'a' } }).resumeRequest(), null, 'removed from the library');
  assert.equal(harness({ catalog: [book], last: { id: 'a' }, existing: new Set() }).resumeRequest(), null, 'its file has gone');
  const loose = { id: 'l1', path: 'D:\\x\\Outside.epub', loose: true, progress: { value: 0.5, locator: 'epubcfi(/6/8)' } };
  assert.equal(harness({ looseBooks: new Map([['l1', loose]]), last: { id: 'l1' } }).resumeRequest().book, loose, 'a book opened from outside the library comes back too');
  assert.equal(harness({ looseBooks: new Map([['l1', loose]]), last: { id: 'l1' }, existing: new Set() }).resumeRequest(), null);
});

test('a book Windows asks for replaces the one that was being read; if it cannot be opened the old one still opens, after the message', async () => {
  const a = lib('a'), h = harness({ catalog: [a], last: { id: 'a' } });
  assert.deepEqual(await h.startupRequests(null), [{ book: a, resumed: true }], 'a plain start: where the reader stopped');
  assert.deepEqual(await h.startupRequests({ file: 'D:\\Downloads\\New.pdf' }), [{ book: { id: 'asked', path: 'D:\\Downloads\\New.pdf' } }], 'Explorer asked for a book: only that one');
  const bad = await h.startupRequests({ error: 'Leaf cannot read “.txt” files.' }); assert.deepEqual(bad, [{ error: 'Leaf cannot read “.txt” files.' }, { book: a, resumed: true }], 'the message first, then the old book');
  const failing = harness({ catalog: [a], last: { id: 'a' }, openRequest: async () => ({ error: 'Leaf could not open “x.pdf”.' }) });
  assert.deepEqual(await failing.startupRequests({ file: 'D:\\x.pdf' }), [{ error: 'Leaf could not open “x.pdf”.' }, { book: a, resumed: true }], 'a file that fails when it is opened is treated the same');
  assert.deepEqual(await harness({ catalog: [a], last: null }).startupRequests(null), [], 'nothing was open and nothing was asked: the library');
  assert.deepEqual(await harness({ catalog: [a], last: null }).startupRequests({ error: 'No.' }), [{ error: 'No.' }]);
});

// ---------------------------------------------------------------------------------------------------- the window's last words
test('what the reader reports about a position is cleaned: only the known fields, in range', () => {
  const h = harness();
  assert.deepEqual(h.cleanProgress({ value: 0.5, page: 12, scene: 0, offset: 0.25, locator: 'epubcfi(/6/4)' }), { value: 0.5, page: 12, scene: 0, offset: 0.25, locator: 'epubcfi(/6/4)' });
  assert.deepEqual(h.cleanProgress({ value: 7, page: 3 }), { value: 0.999, page: 3 }, 'a position is never past the last page');
  assert.deepEqual(h.cleanProgress({ value: -1 }), { value: 0 });
  assert.deepEqual(h.cleanProgress({ value: 0.1, locator: null }), { value: 0.1, locator: null }, 'a book that has no place in its text yet');
  assert.deepEqual(h.cleanProgress({ value: 0.2, status: 'Finished', title: 'x', updatedAt: 1, __proto__: { polluted: true }, locator: 'a'.repeat(5000), page: 'nine', offset: NaN }), { value: 0.2 }, 'nothing else is taken, and too long or wrong-typed fields are dropped');
  for (const bad of [null, undefined, 'x', 5, [], {}, { value: 'half' }, { value: NaN }, { value: Infinity }, { page: 3 }]) assert.equal(h.cleanProgress(bad), null, JSON.stringify(bad));
});

test('a window that is closing has its last position written at once, for the library\'s books and for books opened from outside', () => {
  const book = lib('a'), loose = { id: 'l1', path: 'D:\\x\\Out.pdf', loose: true, progress: { value: 0, page: 1 }, status: 'Unread' };
  const h = harness({ catalog: [book], looseBooks: new Map([['l1', loose]]) });
  // Electron answers the page on the FIRST assignment of returnValue: the stand-in does too, and a second assignment is a failure
  const call = (who, id, data) => { const answers = [], event = { ...h.from[who] }; Object.defineProperty(event, 'returnValue', { set: value => answers.push(value) }); h.saveProgressNow(event, id, data); assert.equal(answers.length, 1, 'answered exactly once'); return answers[0]; };
  assert.equal(call('app', 'a', { value: 0.4, page: 33 }), true);
  assert.equal(book.progress.page, 33); assert.equal(book.progress.value, 0.4); assert.equal(book.progress.updatedAt, 4242); assert.equal(book.status, 'Reading'); assert.equal(h.log.persisted, 1, 'written to library.json before the app ends');
  assert.equal(call('app', 'l1', { value: 1, page: 90 }), true); assert.equal(loose.progress.page, 90); assert.equal(loose.status, 'Finished');
  const before = JSON.stringify([book, loose]), persisted = h.log.persisted;
  assert.equal(call('stranger', 'a', { value: 0.9, page: 1 }), false, 'not the library window'); assert.equal(call('gone', 'a', { value: 0.9 }), false);
  assert.equal(call('app', 'unknown', { value: 0.9 }), false); assert.equal(call('app', 7, { value: 0.9 }), false); assert.equal(call('app', 'a', { value: 'x' }), false); assert.equal(call('app', 'a', null), false);
  assert.equal(JSON.stringify([book, loose]), before, 'nothing changed by those'); assert.equal(h.log.persisted, persisted);
});

test('a library.json that cannot be written (antivirus, a full disk) never becomes an error box in the main process, at quit or when a book opens', () => {
  const book = lib('a'), h = harness({ catalog: [book], persistFails: true });
  assert.doesNotThrow(() => h.setLastReading('a')); assert.deepEqual(h.last(), { id: 'a' }, 'remembered in memory all the same'); assert.equal(h.log.warned.length, 1);
  assert.doesNotThrow(() => h.readingChanged(h.from.app, 'a')); assert.doesNotThrow(() => h.readingChanged(h.from.app, null)); assert.equal(h.last(), null);
  const answers = [], event = { ...h.from.app }; Object.defineProperty(event, 'returnValue', { set: value => answers.push(value) });
  assert.doesNotThrow(() => h.saveProgressNow(event, 'a', { value: 0.5, page: 9 })); assert.deepEqual(answers, [false], 'answered once, and "not written"');
  assert.ok(h.log.warned.length >= 3);
});

test('the progress route and the window\'s last words apply a position the same way', () => {
  const h = harness(), b = { progress: { value: 0.1, page: 5, locator: 'old' }, status: 'Reading' };
  h.applyProgress(b, { value: 0.5, page: 9 }); assert.deepEqual(b.progress, { value: 0.5, page: 9, locator: 'old', updatedAt: 4242 }); assert.equal(b.status, 'Reading');
  h.applyProgress(b, { value: 0.98 }); assert.equal(b.status, 'Finished'); h.applyProgress(b, { value: 0 }); assert.equal(b.status, 'Finished', 'a book that was finished stays read until it is marked unread: the first position written after it was finished makes that lasting'); assert.equal(b.progress.read, true);
  assert.match(main, /web\.post\('\/api\/book\/:id\/progress', \(req, res\) => \{ const b = bookById\(req\.params\.id, req\); if \(!b\) return res\.sendStatus\(404\); const wasRead = readState\.isRead\(b\.progress\); applyProgress\(b, req\.body\); shareReadingState\(b\); if \(readState\.isRead\(b\.progress\) !== wasRead\) persist\(true\); else saveSoon\(1500\); remoteWrote\(req\); noteCopyChange\(b, req\); res\.json\(b\); \}\);/);
});

// ---------------------------------------------------------------------------------------------------- wiring in the app
test('wired: lastReading is saved and loaded, dropped when its book is removed, and the page reloading ends the reader', () => {
  assert.match(main, /openedFiles: \[\.\.\.looseBooks\.values\(\)\], lastReading, minimizeToTray, useGpu, autoColorize \}/); assert.match(main, /lastReading = saved\.lastReading && typeof saved\.lastReading\.id === 'string' \? \(typeof saved\.lastReading\.host === 'string' && saved\.lastReading\.host \? \{ id: saved\.lastReading\.id, host: saved\.lastReading\.host \} : \{ id: saved\.lastReading\.id \}\) : null;/);
  assert.match(main, /excludedBookIds\.add\(book\.id\); userCollectionsModel\.dropBook\(userCollections, book\.id\); if \(lastReading\?\.id === book\.id\) lastReading = null; persist\(\);/, '"Remove from library" forgets it');
  assert.match(main, /ipcMain\.on\('leaf:reading', readingChanged\); ipcMain\.on\('leaf:quit-app', quitFromReader\); ipcMain\.on\('leaf:rotatable', rotatableChanged\); ipcMain\.on\('leaf:save-progress-sync', saveProgressNow\);/);
  assert.match(main, /openRequests\.pending\.push\(\.\.\.await startupRequests\(asked\)\);\n  registerPrintingHandlers\(\);\n  hostConn\.start\(\);[^\n]*\n  const firstWindow = createWindow\(\{ hidden: backgroundStart \}\);/);
  assert.match(main, /const asked = openFiles\.pickFile\(process\.argv,/, 'the command line is read first: Explorer\'s book overrides');
});

test('a window\'s first page keeps what the last start left (the reader is about to reopen); a page that loads again (reload) has no reader open any more', () => {
  const calls = [], menus = [], listeners = {}, appWindows = new Set(), openRequests = { pending: [], ready: new WeakSet() };
  class FakeWindow { constructor() { this.webContents = { setWindowOpenHandler() {}, on: (name, fn) => { listeners[name] = fn; } }; } loadURL() {} on() {} }
  const create = new Function('BrowserWindow', 'path', '__dirname', 'watchMinimumSize', 'require', 'appWindows', 'openRequests', 'openFiles', 'shell', 'origin', 'pagesLoaded', 'setLastReading', 'convertService', 'hidePageItems', 'keepAwake', functionSource('createWindow') + '\nreturn createWindow;')(
    FakeWindow, path, 'X:\\app', () => {}, () => ({ screen: {}, watch() {} }), appWindows, openRequests, require('../src/main/open-files.cjs'), { openExternal() {} }, 'http://127.0.0.1:1', new WeakSet(), id => calls.push(id), { cancel() {} }, () => menus.push('plain'), { reading() {}, hidden() {}, forget() {} });   // (require: './titlebar.cjs' is asked for watch (1.9.65), 'electron' for screen; keepAwake: 1.9.67)
  create(); const page = { isMainFrame: true, isSameDocument: false };
  listeners['did-start-navigation'](page); assert.deepEqual(calls, [], 'the first load');
  listeners['did-start-navigation']({ isMainFrame: false, isSameDocument: false }); listeners['did-start-navigation']({ isMainFrame: true, isSameDocument: true }); assert.deepEqual(calls, [], 'a frame, or a change of address inside the page');
  menus.length = 0; listeners['did-start-navigation']({ isMainFrame: false, isSameDocument: false }); assert.deepEqual(menus, [], 'a frame inside the page does not take the menu of a PDF away');
  listeners['did-start-navigation'](page); assert.deepEqual(calls, [null], 'a reload: the reader is gone with the page'); assert.deepEqual(menus, ['plain'], 'and so is the menu of its PDF (Rotate, Insert Pages, Delete Pages, Move Pages)');
  listeners['render-process-gone'](); assert.deepEqual(calls, [null, null], 'a page that crashed is not reopened at the next start (a book that crashes it would crash it at every start)'); assert.deepEqual(menus, ['plain', 'plain'], 'a page that crashed has no PDF open either');
});

test('the preload hands the page the two calls, as plain messages to the app', () => {
  const sent = [], answers = [true, false, 'yes', undefined];
  let exposed;
  new Function('require', preload)(() => ({ contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api; } }, ipcRenderer: { send: (...args) => sent.push(['send', ...args]), sendSync: (...args) => { sent.push(['sendSync', ...args]); return answers.shift(); }, invoke() { return Promise.resolve([]); }, on() {}, removeListener() {} } }));
  exposed.reading(12); exposed.reading(null); exposed.reading(undefined); exposed.reading('abc');
  assert.deepEqual(sent.splice(0), [['send', 'leaf:reading', '12'], ['send', 'leaf:reading', null], ['send', 'leaf:reading', null], ['send', 'leaf:reading', 'abc']]);
  assert.equal(exposed.saveProgressSync(7, { value: 0.5, page: 3 }), true); assert.equal(exposed.saveProgressSync(7, { value: 0.5 }), false, 'not written');
  assert.equal(exposed.saveProgressSync(7, { value: 0.5 }), false, 'only a true answer counts'); assert.equal(exposed.saveProgressSync(7, { value: 0.5 }), false);
  assert.deepEqual(sent[0], ['sendSync', 'leaf:save-progress-sync', '7', { value: 0.5, page: 3 }]);
});

// ---------------------------------------------------------------------------------------------------- the reader
function readerHarness({ api, book = { id: 'b1', format: 'PDF' }, open = true, rendition = null, foliate = null } = {}) {
  const start = reader.indexOf('function epubAtEnd('), end = reader.indexOf("window.addEventListener('beforeunload',flushReadingForQuit);");
  assert.ok(start > 0 && end > start);
  const log = [];
  const code = 'let currentBook=book,rendition=rendition0,foliateReader=foliate0,pendingSave=null,unconfirmedSave=null,audioPlayer=null;\n'
    + 'const save=(value,extra)=>{log.push(["save",value,extra]);unconfirmedSave={value,...extra};};const commitContinuousProgress=()=>{log.push(["commit"]);if(extraCommit)save(extraCommit.value,extraCommit.extra);};\n'
    + reader.slice(start, end) + '\nreturn { captureReadingPosition, reportReading, flushReadingForQuit, set: state => { ({ currentBook = currentBook, unconfirmedSave = unconfirmedSave } = state); } };';
  const box = { extraCommit: null };
  const fn = new Function('book', 'rendition0', 'foliate0', '$', 'window', 'log', 'console', 'extraCommit', code);
  const make = extraCommit => fn(book, rendition, foliate, () => ({ classList: { contains: () => open } }), { leaf: api }, log, { warn: (...args) => log.push(['warn', args[0]]) }, extraCommit || null);
  return { log, make, box };
}

test('the window closing: the open book\'s position is taken from the page view and written at once', () => {
  const written = [];
  const h = readerHarness({ api: { saveProgressSync: (id, data) => { written.push([id, data]); return true; } }, book: { id: 'e1', format: 'EPUB' }, rendition: { currentLocation: () => ({ start: { percentage: 0.42, cfi: 'epubcfi(/6/10)' } }) } });
  const r = h.make(); r.flushReadingForQuit();
  assert.deepEqual(h.log.slice(0, 2), [['save', 0.42, { locator: 'epubcfi(/6/10)', atEnd: false }], ['commit']], 'the EPUB\'s place is taken (it is not saved at every turn), then a scrolling PDF\'s');
  assert.deepEqual(written, [['e1', { value: 0.42, locator: 'epubcfi(/6/10)', atEnd: false }]]);
  const pdf = readerHarness({ api: { saveProgressSync: (id, data) => { written.push([id, data]); return true; } } }).make({ value: 0.3, extra: { page: 5, offset: 0.5 } }); pdf.flushReadingForQuit();
  assert.deepEqual(written.at(-1), ['b1', { value: 0.3, page: 5, offset: 0.5 }], 'a scrolling document: how far down the page it is');
});

test('the window closing writes a position that was saved but not yet confirmed by the library (it may not have arrived)', () => {
  const written = [], h = readerHarness({ api: { saveProgressSync: (id, data) => { written.push([id, data]); return true; } } }), r = h.make();
  r.set({ unconfirmedSave: { value: 0.6, page: 51 } }); r.flushReadingForQuit(); assert.deepEqual(written, [['b1', { value: 0.6, page: 51 }]]);
});

test('nothing is written when no book is open, nothing was read, or there is no app to tell (a phone), and the guards (not a swallowed error) are what stops it; a failing write never stops the window closing', () => {
  const written = [], api = { saveProgressSync: (...args) => { written.push(args); return true; } };
  const noWarning = harness => assert.ok(!harness.log.some(entry => entry[0] === 'warn'), 'stopped by a guard: the error handler never ran');
  const c = readerHarness({ api, open: false }), closed = c.make(); closed.set({ unconfirmedSave: { value: 0.5 } }); closed.flushReadingForQuit(); assert.deepEqual(written, [], 'the reader is closed'); noWarning(c);
  const n = readerHarness({ api }), none = n.make(); none.flushReadingForQuit(); assert.deepEqual(written, [], 'no position yet'); noWarning(n);
  const nb = readerHarness({ api }), nobook = nb.make(); nobook.set({ currentBook: null, unconfirmedSave: { value: 0.5 } }); nobook.flushReadingForQuit(); assert.deepEqual(written, []); noWarning(nb);
  const ph = readerHarness({ api: undefined }), phone = ph.make(); phone.set({ unconfirmedSave: { value: 0.5 } }); assert.doesNotThrow(() => phone.flushReadingForQuit()); noWarning(ph);
  const broken = readerHarness({ api: { saveProgressSync: () => { throw new Error('the app is gone'); } } }); const b = broken.make(); b.set({ unconfirmedSave: { value: 0.5 } });
  assert.doesNotThrow(() => b.flushReadingForQuit()); assert.ok(broken.log.some(entry => entry[0] === 'warn'));
});

// The real save(), flushSave() and saveProgressToHost() with the page's other parts stood in: what is "unconfirmed" follows what the library has answered.
function realSaveHarness({ foliate = null, book = { id: 'm1', format: 'MOBI' }, written = [] } = {}) {
  const slice = (from, to) => { const s = reader.indexOf(from), e = reader.indexOf(to, s); assert.ok(s > 0 && e > s, from); return reader.slice(s, e); };
  const code = 'let currentBook=book,rendition=null,foliateReader=foliate0,pendingSave=null,unconfirmedSave=null,lastSaveKey=\'\',saveTimer=null,audioPlayer=null;\n'
    + 'const timers=[],cancelled=new Set(),setTimeout=fn=>{timers.push(fn);return timers.length;},clearTimeout=id=>{cancelled.add(id);},commitContinuousProgress=()=>{};\n'
    + slice('function save(value,extra){', 'function isManga(){') + '\n' + slice('function saveProgressToHost(bookId,data){', '\n') + '\n'
    + slice('function epubAtEnd(', "window.addEventListener('beforeunload',flushReadingForQuit);")
    + '\nreturn { save, flushSave, foliatePosition, captureReadingPosition, flushReadingForQuit, runTimers: () => { timers.forEach((fn, i) => { if (!cancelled.has(i + 1)) fn(); }); timers.length = 0; cancelled.clear(); }, state: () => ({ pendingSave, unconfirmedSave }) };';
  const posts = [];
  const api = new Function('book', 'foliate0', '$', 'window', 'savePendingProgress', 'clearPendingProgress', 'api', 'CustomEvent', 'console', code)(
    book, foliate, () => ({ textContent: '', classList: { contains: () => true } }), { leaf: { saveProgressSync: (id, data) => { written.push([id, data]); return true; } }, dispatchEvent() {} }, () => Promise.resolve(), () => Promise.resolve(),
    (url, data) => new Promise(resolve => { posts.push({ url, data, answer: () => resolve({ id: book.id }) }); }), class { constructor(type, init) { this.type = type; this.detail = init?.detail; } }, { warn() {} });
  return { ...api, written, posts, settle: () => new Promise(resolve => setTimeout(resolve, 5)), confirmAll: async () => { posts.splice(0).forEach(post => post.answer()); await new Promise(resolve => setTimeout(resolve, 5)); } };
}

test('closing the window on a MOBI / AZW3 / FB2 book writes where the last page turn was, never a value of 0 (found by the review: it made the book "Unread" at every quit)', () => {
  const here = { fraction: 0.375, section: { current: 7, total: 20 }, cfi: 'epubcfi(/6/14)' }, foliate = { book: { sections: { length: 20 } }, lastLocation: here, renderer: { atEnd: false } };
  const h = realSaveHarness({ foliate });
  const turn = h.foliatePosition(foliate, here); h.save(turn.progress, { locator: turn.locator, page: turn.scrubPage, atEnd: turn.atEnd });   // what the page's relocate handler does
  h.runTimers(); assert.equal(h.state().pendingSave, null, 'the 450 ms save has been sent (nothing is pending): the case that wrote 0');
  h.flushReadingForQuit();
  assert.deepEqual(h.written.map(([id, { updatedAt, ...data }]) => [id, data]), [['m1', { value: 0.375, locator: 'epubcfi(/6/14)', page: 376, atEnd: false }]], 'the same numbers as the page turn');
  assert.ok(h.written.every(([, data]) => data.value > 0), 'never 0 for a book that is 37% read');
  assert.equal(turn.progress, 0.375); assert.equal(turn.scrubPage, 376);
  assert.ok(reader.includes('const {progress,scrubPage,locator,atEnd}=foliatePosition(box,event.detail||{});'), 'the page turn and the closing use the same function');
});

test('a position the library has confirmed is not sent again as the window closes (another computer may have moved the book on since)', async () => {
  const here = { fraction: 0.32, section: { current: 3, total: 10 }, cfi: 'epubcfi(/6/8)' }, foliate = { book: { sections: { length: 10 } }, lastLocation: here, renderer: { atEnd: false } };
  const h = realSaveHarness({ foliate }), turn = h.foliatePosition(foliate, here);
  h.save(turn.progress, { locator: turn.locator, page: turn.scrubPage }); h.runTimers(); await h.settle();
  assert.ok(h.state().unconfirmedSave, 'sent to the library, not yet answered'); assert.equal(h.posts.length, 1);
  await h.confirmAll(); assert.equal(h.state().unconfirmedSave, null, 'the library answered: nothing is left to send');
  h.flushReadingForQuit(); assert.deepEqual(h.written, [], 'closing sends nothing: the position was delivered, and the library may have a newer one from a phone');
  foliate.lastLocation = { fraction: 0.91, section: { current: 9, total: 10 }, cfi: 'epubcfi(/6/30)' };   // a page is turned after that (the view's location moves)
  const next = h.foliatePosition(foliate, foliate.lastLocation); h.save(next.progress, { locator: next.locator, page: next.scrubPage });
  h.flushReadingForQuit(); assert.equal(h.written.length, 1, 'a page turned after that, and not yet sent, is sent'); assert.equal(h.written[0][1].value, next.progress); assert.equal(h.written[0][1].locator, 'epubcfi(/6/30)');
});

test('a position whose save was sent but not answered when the window closes is sent again (the answer may never come)', async () => {
  const h = realSaveHarness({ foliate: null, book: { id: 'p1', format: 'PDF' } });
  h.save(0.25, { page: 21 }); h.runTimers(); await h.settle(); assert.equal(h.posts.length, 1, 'the 450 ms save was sent'); assert.equal(h.state().pendingSave, null);
  h.flushReadingForQuit(); assert.deepEqual(h.written.map(([id, { updatedAt, ...data }]) => [id, data]), [['p1', { value: 0.25, page: 21, atEnd: false }]], 'closing in the instant between sending and the answer');
});

test('telling the app which book is open never fails the reader (no app, an app that throws)', () => {
  const told = [], h = readerHarness({ api: { reading: id => told.push(id) } }), r = h.make();
  r.reportReading('b1'); r.reportReading(null); r.reportReading(undefined); assert.deepEqual(told, ['b1', null, null]);
  const phone = readerHarness({ api: undefined }).make(); assert.doesNotThrow(() => phone.reportReading('b1'));
  const bad = readerHarness({ api: { reading: () => { throw new Error('x'); } } }).make(); assert.doesNotThrow(() => bad.reportReading('b1'));
});

test('wired: the reader tells the app which book is being opened and when it is closed or failed, and writes its position when the window closes', () => {
  assert.match(reader, /export async function openReader\(book(?:,options=\{\})?\)\{\n  readClock\.settle\(\);captureReadingPosition\(\);commitContinuousProgress\(\);flushSave\(\);cleanReader\(\);(?:\$\(.reader-prev.\)\.disabled=false;\$\(.reader-next.\)\.disabled=false;)?reportReading\(book\.id\);/, 'a book that is still loading when Leaf is closed is the one to reopen (and an Explorer book overrides at once)');
  assert.match(reader, /catch\(error\)\{if\(generation!==readerGeneration\)return;reportReading\(null\);bookLoaded=false;(?:bookFailed=true;syncPenButton\(\);)?reportRotatable\(\);finishLoadWatch\('failed',error\);/, 'a book that fails to load is not tried again at every start');
  assert.doesNotMatch(reader, /reportReading\(currentBook\?\.id\)/);
  assert.ok(reader.includes("if(unconfirmedSave===data)unconfirmedSave=null;clearPendingProgress(bookId,data.updatedAt)"), 'the library\'s answer makes a position "confirmed"');
  assert.match(reader, /export function closeReader\(options\)\{\n  captureReadingPosition\(\);\n/); assert.match(reader, /lastSaveKey='';reportReading\(null\);readerRotation=0;pendingRotation=null;bookLoaded=false;turnedPicture=null;reportRotatable\(\);openPendingOutsideBook\(\);\n\}/, 'closing the book leaves nothing to reopen');
  assert.ok(reader.includes("window.addEventListener('beforeunload',flushReadingForQuit);"));
  const fn = reader.slice(reader.indexOf('function flushReadingForQuit(){'), reader.indexOf("window.addEventListener('beforeunload',flushReadingForQuit);"));
  assert.doesNotMatch(fn, /return [^;]/, 'a beforeunload handler that returns a value would make the window ask before closing');
  assert.ok(reader.includes("pendingSave=payload;unconfirmedSave=payload;clearTimeout(saveTimer);"), 'every position that is saved is "unconfirmed" until the library answers');
  assert.ok(reader.includes("pendingSave=null;unconfirmedSave=null;lastSaveKey='';quietly(()=>rendition?.destroy());"), 'and forgotten with the book');
});

test('the README explains starting where you stopped, and the README names the installer of this version', () => {
  assert.match(readme, /- Starting where you stopped\. When Leaf is closed while a book is open in the reader/);
  assert.match(readme, /A book that is closed first \(the × button\) leaves nothing to reopen/);
  assert.match(readme, /replaces it: that book opens, and it is the one Leaf will reopen next time/);
  assert.match(readme, /Pen markings that were not saved when the window was closed are not kept/);
  assert.match(readme, /A book that is still loading when Leaf is closed counts as open; a book that failed to load is not reopened, and neither is a book that crashed the page\./);
  assert.match(readme, new RegExp('Leaf Book Library Setup ' + pkg.version.replace(/\./g, '\\.') + '\\.exe')); assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});
