// Run with: node --test
// Books opened from Windows: a double-click in File Explorer ("Leaf Book Library.exe" "<book>"), "Open with", a path after the program's name, while Leaf is closed or already running.
// The command line (src/main/open-files.cjs), how a file becomes a book (library book, or opened from where it is), the single-instance hand-over, the page's side, and the installer's
// registry entries (scripts/installer.nsh: Leaf is registered as able to open the formats, never made the default). main.cjs needs Electron, so its functions are cut out of the
// source text and run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { pickFile, candidateArguments } = require('../src/main/open-files.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), reader = read('../src/renderer/reader.js'), srcjs = read('../src/renderer/src.js'), nsh = read('../scripts/installer.nsh'), readme = read('../docs/DETAILS.md');
const pkg = JSON.parse(read('../package.json'));
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' exists in main.cjs');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('unbalanced ' + name);
}
const supported = new Set([...main.match(/const supported = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/'([^']+)'/g)].map(match => match[1]));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-open-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const make = (name, content = 'x') => { const file = path.join(dir, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); return file; };
const EXE = path.join(dir, 'Leaf Book Library.exe');

// ---------------------------------------------------------------------------------------------------- the command line
test('a packaged app: the file Explorer passes after the program is the book', () => {
  const file = make('Dune.epub');
  assert.deepEqual(pickFile([EXE, file], { supported }), { file });
});

test('paths with spaces, accents, symbols and non-latin letters come through untouched', () => {
  const file = make('Café Ünïcode ☃ 日本語 (2nd ed) [v1.2] #1 & more.pdf');
  assert.deepEqual(pickFile([EXE, file], { supported }), { file });
  const deep = make('Mijn boeken\\Fantasie & SF\\De Hobbit – Tolkien.epub');
  assert.deepEqual(pickFile([EXE, deep], { supported }), { file: deep });
});

test('started as "electron . <file>" the app folder after the program is not taken for a book', () => {
  const file = make('Dev.cbz');
  assert.deepEqual(pickFile([EXE, '.', file], { supported, defaultApp: true }), { file });
  assert.equal(pickFile([EXE, '.'], { supported, defaultApp: true }), null, 'only the app folder: nothing was asked');
  // a running Leaf is handed the command line of the second start with the switches moved in front of the other arguments (found by the sandbox run)
  assert.deepEqual(pickFile([EXE, '--user-data-dir=C:\\Temp\\leaflab', '--remote-debugging-port=9399', '.', file], { supported, defaultApp: true, cwd: dir }), { file });
  assert.deepEqual(pickFile([EXE, '--inspect=9230', '.', file], { supported, defaultApp: true }), { file }, 'and the switches of the first start');
  assert.equal(pickFile([EXE, '--user-data-dir=C:\\x', '.'], { supported, defaultApp: true }), null, 'the app folder is not a bad file when it is the only argument');
  const note = make('Notes2.txt'); assert.match(pickFile([EXE, '--user-data-dir=C:\\x', '.', note], { supported, defaultApp: true }).error, /cannot read "\.txt" files/, 'the problem told is the file\'s, not the app folder\'s');
});

test('switches (Chromium\'s and the sandbox\'s) are never taken for files; a plain start asks for nothing', () => {
  const file = make('Switches.fb2');
  assert.deepEqual(pickFile([EXE, '--user-data-dir=C:\\Temp\\leaflab', '--remote-debugging-port=9333', '--inspect=9230', file], { supported }), { file });
  assert.equal(pickFile([EXE], { supported }), null);
  assert.equal(pickFile([EXE, '--user-data-dir=C:\\x', '--disable-features=CalculateNativeWinOcclusion'], { supported }), null);
  assert.equal(pickFile(undefined, { supported }), null);
  assert.equal(pickFile([EXE, '', '   '], { supported }), null);
  assert.deepEqual(candidateArguments([EXE, '-x', '--y', 'a.pdf'], false), ['a.pdf']);
});

test('a relative path is taken from the folder the second Leaf was started in', () => {
  const file = make('Shelf\\Relative.pdf');
  assert.deepEqual(pickFile([EXE, 'Relative.pdf'], { supported, cwd: path.dirname(file) }), { file });
  assert.deepEqual(pickFile([EXE, path.join('Shelf', 'Relative.pdf')], { supported, cwd: dir }), { file });
});

test('a file: address is understood', () => {
  const file = make('Url Book.pdf');
  const url = 'file:///' + file.replace(/\\/g, '/').replace(/ /g, '%20');
  assert.deepEqual(pickFile([EXE, url], { supported }), { file: path.resolve(file) });
});

test('every format Leaf reads is accepted, in any letter case', () => {
  for (const ext of supported) {
    const file = make('Case\\Book' + ext.toUpperCase());
    assert.deepEqual(pickFile([EXE, file], { supported }), { file }, ext);
  }
});

test('a file Leaf cannot read, a missing file and a folder are explained, not opened', () => {
  const text = make('Notes.txt'), folder = path.join(dir, 'A folder.pdf'); fs.mkdirSync(folder, { recursive: true });
  assert.match(pickFile([EXE, text], { supported }).error, /cannot read "\.txt" files.*PDF, EPUB/);
  assert.match(pickFile([EXE, path.join(dir, 'Gone.epub')], { supported }).error, /could not find "Gone\.epub".*moved or deleted/);
  assert.match(pickFile([EXE, folder], { supported }).error, /"A folder\.pdf" is a folder/);
  assert.match(pickFile([EXE, make('Noext')], { supported }).error, /cannot read a file like "Noext"/);
});

test('with several arguments the first book Leaf can open wins; a bad one before it does not stop it', () => {
  const a = make('First.epub'), b = make('Second.pdf'), bad = make('Bad.txt');
  assert.deepEqual(pickFile([EXE, a, b], { supported }), { file: a });
  assert.deepEqual(pickFile([EXE, bad, b], { supported }), { file: b });
  assert.match(pickFile([EXE, bad, path.join(dir, 'nothing.pdf')], { supported }).error, /cannot read "\.txt" files/, 'the first problem is the one told');
});

// ---------------------------------------------------------------------------------------------------- the book
function bookHarness({ catalog = [], looseBooks = new Map(), files = {}, real = file => file, limit = 30, layouts = ['single-height', 'spread', 'manga'], defaultLayout = 'single-height' } = {}) {
  const log = { persisted: 0, fsCalls: [], clock: 1000 };
  const fsStandIn = { realpathSync: { native: file => { log.fsCalls.push('realpath'); return real(file); } } };
  const fspStandIn = { stat: async file => { const entry = files[path.resolve(file)]; if (!entry) { const error = new Error('ENOENT'); error.code = 'ENOENT'; throw error; } return { size: entry.size ?? 10, mtimeMs: entry.mtimeMs ?? 5 }; } };   // no other file call exists: any copy, move or delete would throw
  const code = ['samePath', 'openedBookFor', 'buildOpenRequest', 'catalogBook', 'bookById'].map(functionSource).join('\n') + '\nconst audioFiles = { isAudioName: () => false };' + '\nconst foreignCopyById = () => undefined;' + '\nconst annotationsOfScannedFile = (file, name, old) => (Array.isArray(old?.annotations) ? old.annotations : []);\nreturn { openedBookFor, buildOpenRequest, bookById };';
  const api = new Function('path', 'fs', 'fsp', 'catalog', 'looseBooks', 'LOOSE_BOOK_LIMIT', 'idFor', 'filenameMeta', 'readEpub', 'readingLayouts', 'defaultReadingLayout', 'persist', 'Date', 'localRequest',
    code)(path, fsStandIn, fspStandIn, catalog, looseBooks, limit, file => 'id:' + path.resolve(file).toLowerCase(),
    file => ({ title: path.basename(file, path.extname(file)).replace(/[._]+/g, ' '), author: '', isbn: '', genres: [] }), file => (file.toLowerCase().endsWith('.epub') ? { title: 'The Real Title', author: 'An Author' } : {}),
    new Set(layouts), defaultLayout, () => { log.persisted++; }, { now: () => ++log.clock }, req => !req || req.local !== false);
  return { ...api, catalog, looseBooks, log };
}

test('a book that is in the library opens as that library book, however its path is spelled', async () => {
  const lib = { id: 'a1', path: 'C:\\Books\\Fantasy\\Dune.pdf', title: 'Dune', progress: { value: 0.4, page: 12 } };
  const h = bookHarness({ catalog: [lib] });
  assert.equal(await h.openedBookFor('c:\\books\\fantasy\\DUNE.PDF'), lib, 'case does not matter on Windows');
  assert.equal(await h.openedBookFor('C:\\Books\\Fantasy\\..\\Fantasy\\Dune.pdf'), lib, 'nor does a path with .. in it');
  assert.equal(h.looseBooks.size, 0); assert.equal(h.log.persisted, 0, 'nothing is written for a library book');
});

test('a file reached by a short (8.3) name or a link is the library\'s book too', async () => {
  const lib = { id: 'a1', path: 'C:\\Books\\A Long Folder Name\\Dune.pdf' };
  const h = bookHarness({ catalog: [lib], real: file => file.replace('ALONGF~1', 'A Long Folder Name') });
  assert.equal(await h.openedBookFor('C:\\Books\\ALONGF~1\\Dune.pdf'), lib);
});

test('a file that is not in the library opens from where it is: not copied, moved, renamed, deleted or added', async () => {
  const file = path.resolve('D:\\Downloads\\Some Book.pdf');
  const h = bookHarness({ files: { [file]: { size: 12345, mtimeMs: 99 } } });
  const record = await h.openedBookFor(file);
  assert.equal(record.path, file); assert.equal(record.loose, true); assert.equal(record.format, 'PDF'); assert.equal(record.filename, 'Some Book.pdf'); assert.equal(record.title, 'Some Book');
  assert.equal(record.bytes, 12345); assert.deepEqual(record.progress, { value: 0, locator: null, page: 1 }); assert.equal(record.layout, 'single-height'); assert.equal(record.folder, '');
  assert.equal(h.catalog.length, 0, 'the library is not changed'); assert.equal(h.looseBooks.get(record.id), record); assert.ok(h.log.persisted >= 1, 'remembered');
});

test('an EPUB opened from outside takes its title and author from the book', async () => {
  const file = path.resolve('E:\\x\\ebook.epub'), h = bookHarness({ files: { [file]: {} } });
  const record = await h.openedBookFor(file);
  assert.equal(record.title, 'The Real Title'); assert.equal(record.author, 'An Author'); assert.equal(record.format, 'EPUB');
});

test('opened again, such a book is on the page it was left on, with its layout and page count', async () => {
  const file = path.resolve('D:\\Downloads\\Again.pdf'), h = bookHarness({ files: { [file]: {} } });
  const first = await h.openedBookFor(file);
  first.progress = { value: 0.5, locator: null, page: 77, updatedAt: 5 }; first.layout = 'spread'; first.layoutSet = true; first.pageCount = 150; first.annotations = [{ text: "a" }];
  const second = await h.openedBookFor(file);
  assert.equal(second.progress.page, 77); assert.equal(second.layout, 'spread'); assert.equal(second.pageCount, 150); assert.deepEqual(second.annotations, [{ text: "a" }]);
  assert.equal(h.looseBooks.size, 1, 'still one entry');
  second.layout = 'not-a-layout'; assert.equal((await h.openedBookFor(file)).layout, 'single-height', 'a layout that no longer exists falls back to the default');
});

test('only the last few books opened from outside are remembered', async () => {
  const files = {}, list = [1, 2, 3, 4, 5].map(n => { const file = path.resolve('D:\\x\\book' + n + '.pdf'); files[file] = {}; return file; });
  const h = bookHarness({ files, limit: 3 });
  for (const file of list) await h.openedBookFor(file);
  assert.deepEqual([...h.looseBooks.values()].map(item => item.filename).sort(), ['book3.pdf', 'book4.pdf', 'book5.pdf']);
  await h.openedBookFor(list[2]);   // book3 is the most recent now, book4 the oldest
  const sixth = path.resolve('D:\\x\\book6.pdf'); files[sixth] = {}; await h.openedBookFor(sixth);
  assert.deepEqual([...h.looseBooks.values()].map(item => item.filename).sort(), ['book3.pdf', 'book5.pdf', 'book6.pdf'], 'the one that was opened longest ago goes');
});

test('a file that has gone since Windows asked is explained', async () => {
  const h = bookHarness();
  const request = await h.buildOpenRequest({ file: path.resolve('D:\\Gone\\Missing.pdf') });
  assert.match(request.error, /could not open "Missing\.pdf"\. It may have been moved or deleted/);
  assert.deepEqual(await h.buildOpenRequest({ error: 'Because.' }), { error: 'Because.' });
  const file = path.resolve('D:\\x\\ok.pdf'), ok = bookHarness({ files: { [file]: {} } });
  const good = await ok.buildOpenRequest({ file }); assert.equal(good.book.path, file); assert.equal(good.error, undefined);
});

test('a book opened from outside is served to this computer only, never to a computer reading the shared library', async () => {
  const lib = { id: 'lib1', path: 'C:\\L\\a.pdf' }, file = path.resolve('D:\\x\\loose.pdf'), h = bookHarness({ catalog: [lib], files: { [file]: {} } });
  const loose = await h.openedBookFor(file);
  assert.equal(h.bookById(lib.id), lib); assert.equal(h.bookById(lib.id, { local: false }), lib, 'a library book is served to everyone it was before');
  assert.equal(h.bookById(loose.id), loose, 'this computer (IPC has no request)'); assert.equal(h.bookById(loose.id, { local: true }), loose);
  assert.equal(h.bookById(loose.id, { local: false }), undefined, 'another computer cannot read a file that is not in the library');
});

// ---------------------------------------------------------------------------------------------------- the hand-over
function windowHarness() {
  const sent = [], marks = [];
  const webContents = { id: 1, send: (channel, payload) => sent.push([channel, payload]), isDestroyed: () => false };
  const win = { webContents, destroyed: false, isDestroyed() { return this.destroyed; }, minimized: false, isMinimized() { return this.minimized; }, restore() { marks.push('restore'); this.minimized = false; }, show() { marks.push('show'); }, focus() { marks.push('focus'); } };
  const appWindows = new Set([win]), openRequests = { pending: [], ready: new WeakSet() };
  return { sent, marks, webContents, win, appWindows, openRequests };
}

test('a request that comes before the page asks waits; the page gets it when it asks, and later ones are sent as they come', () => {
  const h = windowHarness();
  const code = ['sendOpenRequest', 'readyForFiles'].map(functionSource).join('\n') + '\nreturn { sendOpenRequest, readyForFiles };';
  const api = new Function('BrowserWindow', 'appWindows', 'openRequests', code)({ fromWebContents: contents => (contents === h.webContents ? h.win : null) }, h.appWindows, h.openRequests);
  api.sendOpenRequest(h.win, { book: { id: 'first' } });
  assert.deepEqual(h.sent, [], 'the page is still loading');
  assert.deepEqual(api.readyForFiles({ sender: h.webContents }), [{ book: { id: 'first' } }], 'it asks and gets what waited');
  assert.deepEqual(api.readyForFiles({ sender: h.webContents }), [], 'only once');
  api.sendOpenRequest(h.win, { book: { id: 'second' } });
  assert.deepEqual(h.sent, [['leaf:open-file', { book: { id: 'second' } }]], 'after that it is sent at once');
  h.openRequests.ready.delete(h.webContents);   // the page loads again (did-start-loading)
  api.sendOpenRequest(h.win, { book: { id: 'third' } });
  assert.equal(h.sent.length, 1, 'a page that is loading again waits for its question');
  assert.deepEqual(api.readyForFiles({ sender: h.webContents }), [{ book: { id: 'third' } }]);
});

test('a window that is gone, and a window that is not the library window, get nothing', () => {
  const h = windowHarness();
  const code = ['sendOpenRequest', 'readyForFiles'].map(functionSource).join('\n') + '\nreturn { sendOpenRequest, readyForFiles };';
  const stranger = { id: 2 }, api = new Function('BrowserWindow', 'appWindows', 'openRequests', code)({ fromWebContents: contents => (contents === stranger ? { remote: true } : h.win) }, h.appWindows, h.openRequests);
  assert.deepEqual(api.readyForFiles({ sender: stranger }), [], 'a shared library\'s window is not asked');
  assert.equal(h.openRequests.ready.has(stranger), false);
  h.win.destroyed = true; api.sendOpenRequest(h.win, { book: {} });
  assert.deepEqual(h.sent, []); assert.deepEqual(h.openRequests.pending, [], 'nothing is queued for a window that is gone');
});

function secondInstance({ win = windowHarness().win, hasWindow = true, defaultApp = false, books = {}, resume = null } = {}) {
  const log = { sent: [], created: 0, requests: [], reloaded: [], hostWaits: [] };
  let release; const appStarted = new Promise(resolve => { release = resolve; });
  const code = "const START_HIDDEN_ARG = '--hidden';\n" + functionSource('handleSecondInstance') + '\nreturn handleSecondInstance;';
  const created = { ...win, isMinimized: win.isMinimized.bind(win), restore: win.restore.bind(win), show: win.show.bind(win), focus: win.focus.bind(win) };
  const buildOpenRequest = async asked => { log.requests.push(asked); return books[asked.file] || (asked.error ? { error: asked.error } : { book: { path: asked.file } }); };
  // what a first start asks of its window (see startupRequests in main.cjs): the asked book, or else the book that was being read
  const startupRequests = async asked => { const requests = []; let opening = null; if (asked) { opening = await buildOpenRequest(asked); requests.push(opening); } if (!opening?.book && resume) requests.push(resume); return requests; };
  const handle = new Function('appStarted', 'openFiles', 'process', 'supported', 'libraryWindow', 'createWindow', 'sendOpenRequest', 'buildOpenRequest', 'startupRequests', 'reloadIfGone', 'beginHostResume', code)(
    appStarted, require('../src/main/open-files.cjs'), { defaultApp }, supported, () => (hasWindow ? win : null), () => { log.created++; return created; },
    (target, request) => log.sent.push([target === win || target === created ? 'window' : 'other', request]), buildOpenRequest, startupRequests, target => log.reloaded.push(target === win ? 'window' : 'other'), requests => log.hostWaits.push(requests));
  return { handle, release, log, win, created };
}

test('a second Leaf waits for the first to finish starting, then brings the window forward and opens the book', async () => {
  const file = make('Second.epub'), w = windowHarness(); w.win.minimized = true;
  const s = secondInstance({ win: w.win }); let done = false;
  const pending = s.handle([EXE, file], dir).then(() => { done = true; });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(done, false, 'the first Leaf is still starting (no server, no window yet)'); assert.deepEqual(s.log.sent, []);
  s.release(); await pending;
  assert.deepEqual(w.marks, ['restore', 'show', 'focus'], 'a minimized window is restored and brought to the front');
  assert.deepEqual(s.log.sent, [['window', { book: { path: file } }]]);
});

test('a second start with no book (the shortcut clicked again) only brings the window forward', async () => {
  const w = windowHarness(), s = secondInstance({ win: w.win }); s.release();
  await s.handle([EXE, '--user-data-dir=C:\\x'], dir);
  assert.deepEqual(w.marks, ['show', 'focus']); assert.deepEqual(s.log.sent, []); assert.equal(s.log.created, 0);
});

test('with no library window left (only a shared library\'s) a new one is made for the book', async () => {
  const file = make('Third.pdf'), w = windowHarness(), s = secondInstance({ win: w.win, hasWindow: false }); s.release();
  await s.handle([EXE, file], dir);
  assert.equal(s.log.created, 1); assert.deepEqual(s.log.sent, [['window', { book: { path: file } }]]);
});

test('a library window made by a second start (only a shared library\'s window was left) opens the book that was being read, unless a book was asked for; a running library window is left as it is', async () => {
  const resume = { book: { path: 'D:\\Books\\Reading.epub' }, resumed: true }, file = make('Fourth.pdf');
  const none = secondInstance({ hasWindow: false, resume }); none.release(); await none.handle([EXE], dir);
  assert.equal(none.log.created, 1); assert.deepEqual(none.log.sent, [['window', resume]], 'the new window starts as Leaf does: where the reader stopped');
  assert.deepEqual(none.log.hostWaits, [[resume]], 'and, like a first start, begins to wait for a host library\'s book (given what was just sent: a book of this computer among it means no wait)');
  const asked = secondInstance({ hasWindow: false, resume }); asked.release(); await asked.handle([EXE, file], dir);
  assert.deepEqual(asked.log.sent, [['window', { book: { path: file } }]], 'a book from Explorer replaces it'); assert.deepEqual(asked.log.hostWaits, [[{ book: { path: file } }]]);
  const bad = secondInstance({ hasWindow: false, resume }); bad.release(); await bad.handle([EXE, make('Nope2.txt')], dir);
  assert.equal(bad.log.sent.length, 2); assert.match(bad.log.sent[0][1].error, /cannot read/); assert.deepEqual(bad.log.sent[1], ['window', resume], 'the message first, then the old book');
  const running = secondInstance({ hasWindow: true, resume }); running.release(); await running.handle([EXE], dir);
  assert.deepEqual(running.log.sent, [], 'a running library window (the shortcut clicked again) is not made to open anything'); assert.equal(running.log.created, 0); assert.deepEqual(running.log.hostWaits, [], 'and waits for nothing: it started long ago');
});

test('a second start naming something Leaf cannot open says why, and a relative path is read from the folder it was started in', async () => {
  const w = windowHarness(), s = secondInstance({ win: w.win }); s.release();
  const bad = make('Nope.txt'); await s.handle([EXE, bad], dir);
  assert.match(s.log.sent[0][1].error, /cannot read "\.txt" files/);
  const rel = make('Where\\Rel.cbz'); await s.handle([EXE, 'Rel.cbz'], path.dirname(rel));
  assert.deepEqual(s.log.requests.at(-1), { file: rel });
});

test('in the development copy ("electron . <book>") the app folder is skipped for the second start too', async () => {
  const file = make('Dev2.pdf'), w = windowHarness(), s = secondInstance({ win: w.win, defaultApp: true }); s.release();
  await s.handle([EXE, '--user-data-dir=C:\\x', '.', file], dir);
  assert.deepEqual(s.log.requests, [{ file }]);
  // with nothing but the app folder (the shortcut of the development copy clicked again) nothing is asked and nothing is said ...
  const w2 = windowHarness(), plain = secondInstance({ win: w2.win, defaultApp: true }); plain.release();
  await plain.handle([EXE, '--user-data-dir=C:\\x', '.'], dir);
  assert.deepEqual(plain.log.requests, [], 'the app folder is not a book that was asked for'); assert.deepEqual(plain.log.sent, []); assert.deepEqual(w2.marks, ['show', 'focus']);
  // ... while a packaged Leaf has no app folder, so a folder named on its command line is a mistake worth saying
  const w3 = windowHarness(), packaged = secondInstance({ win: w3.win, defaultApp: false }); packaged.release();
  await packaged.handle([EXE, '--user-data-dir=C:\\x', dir], dir);
  assert.match(packaged.log.requests[0].error, /is a folder, not a book/);
});

// ---------------------------------------------------------------------------------------------------- wiring in main.cjs and the preload
test('wired: one Leaf per profile, the book on a cold start is read before the window is made, a running Leaf is handed the file', () => {
  const lock = main.indexOf('app.requestSingleInstanceLock()'), ready = main.indexOf('app.whenReady()'), second = main.indexOf("app.on('second-instance'");
  assert.ok(lock > 0 && lock < ready, 'the lock is asked for before the app is ready');
  assert.match(main, /if \(!singleInstance\) app\.quit\(\);/);
  assert.ok(second > 0 && second < ready, 'second-instance is listened for from the start');
  assert.match(main, /app\.whenReady\(\)\.then\(async \(\) => \{\n  if \(!singleInstance\) return;/, 'a second Leaf does nothing else while it quits');
  const startup = main.slice(main.indexOf('await startServer();\n  const asked'));
  assert.ok(startup.indexOf('openFiles.pickFile(process.argv') > 0 && startup.indexOf('openFiles.pickFile(process.argv') < startup.indexOf('createWindow();'), 'the command line is read before the window is made');
  assert.ok(startup.indexOf('openRequests.pending.push(...await startupRequests(asked))') > 0 && startup.indexOf('startupRequests(asked)') < startup.indexOf('createWindow();'), 'what the first window opens (the asked book, or the one that was being read) is decided before the window is made');
  assert.ok(startup.indexOf('appStartedDone();') > startup.indexOf('createWindow();'), 'a second start is let in after the first has its window');
  assert.match(main, /app\.on\('second-instance', \(_event, argv, workingDirectory\) => \{ handleSecondInstance\(argv, workingDirectory\)\.catch\(/);
  assert.match(main, /win\.webContents\.on\('did-start-navigation', \(\.\.\.args\) => \{\n    if \(!openFiles\.startsNewPage\(\.\.\.args\)\) return;[^\n]*\n(?:    keepAwake[^\n]*\n)?    openRequests\.ready\.delete\(win\.webContents\);/, 'a page that loads again asks again');
  assert.doesNotMatch(main, /did-start-loading/, 'did-start-loading also fires for a frame inside the page (an EPUB\'s page, a MOBI section): it would lose the hand-over once a book had been read (found by the review, reproduced on the sandbox)');
  assert.match(main, /ipcMain\.handle\('leaf:ready-for-files', readyForFiles\)/);
  assert.match(main, /openFiles\.pickFile\(process\.argv, \{ defaultApp: process\.defaultApp, cwd: process\.cwd\(\), supported \}\)/, 'the cold start skips the app folder of "electron ."');
  assert.match(main, /openFiles\.pickFile\(argv, \{ defaultApp: process\.defaultApp, cwd: workingDirectory, supported \}\)/, 'and so does a second start');
  assert.match(main, /appStartedDone\(\);\n\}\)\.catch\(error => \{[\s\S]{0,400}?dialog\.showErrorBox\('Leaf could not start'[\s\S]{0,120}?app\.exit\(1\);\n\}\);/, 'a Leaf that fails to start ends (and lets go of the lock) instead of staying behind with no window');
});

test('a frame loading inside the page does not make the page forget the hand-over; a new page does', () => {
  const { startsNewPage } = require('../src/main/open-files.cjs');
  assert.equal(startsNewPage({ isMainFrame: true, isSameDocument: false }), true, 'a load or a reload');
  assert.equal(startsNewPage({ isMainFrame: false, isSameDocument: false }), false, 'a page frame of an EPUB, a MOBI section');
  assert.equal(startsNewPage({ isMainFrame: true, isSameDocument: true }), false, 'a change of address inside the page');
  assert.equal(startsNewPage({}, 'https://x', false, true), true, 'the older arguments: (event, url, isInPlace, isMainFrame)');
  assert.equal(startsNewPage({}, 'https://x', false, false), false); assert.equal(startsNewPage({}, 'https://x', true, true), false); assert.equal(startsNewPage(undefined), false);
  // the window made by createWindow() uses it on the real event
  const listeners = {}, appWindows = new Set(), openRequests = { pending: [], ready: new WeakSet() };
  class FakeWindow { constructor() { this.webContents = { setWindowOpenHandler() {}, on: (name, fn) => { listeners[name] = fn; }, getURL: () => '' }; } loadURL() {} on() {} }
  const create = new Function('BrowserWindow', 'path', '__dirname', 'watchMinimumSize', 'require', 'appWindows', 'openRequests', 'openFiles', 'shell', 'origin', 'pagesLoaded', 'setLastReading', 'convertService', 'hidePageItems', 'keepAwake', functionSource('createWindow') + '\nreturn createWindow;')(
    FakeWindow, path, 'X:\\app\\src\\main', () => {}, () => ({ screen: {}, watch() {} }), appWindows, openRequests, require('../src/main/open-files.cjs'), { openExternal() {} }, 'http://127.0.0.1:1', new WeakSet(), () => {}, { cancel() {} }, () => {}, { reading() {}, hidden() {}, forget() {} });   // (require: './titlebar.cjs' is asked for watch (1.9.65), 'electron' for screen; keepAwake: 1.9.67)
  const win = create(); assert.ok(win instanceof FakeWindow, 'createWindow returns the window'); assert.equal(appWindows.has(win), true);
  openRequests.ready.add(win.webContents); listeners['did-start-navigation']({ isMainFrame: false, isSameDocument: false });
  assert.equal(openRequests.ready.has(win.webContents), true, 'a frame inside the page loaded: the page is still the one that asked');
  listeners['did-start-navigation']({ isMainFrame: true, isSameDocument: true }); assert.equal(openRequests.ready.has(win.webContents), true);
  listeners['did-start-navigation']({ isMainFrame: true, isSameDocument: false }); assert.equal(openRequests.ready.has(win.webContents), false, 'the page loads again: it will ask again');
});

test('wired: every route and handler the reader uses for a book finds a book opened from outside', () => {
  for (const route of ["web.post('/api/book/:id/open', (req, res) => { const b = bookById(req.params.id, req);", "web.get('/api/book/:id/file', (req, res) => { const b = bookById(req.params.id, req);", "web.post('/api/book/:id/progress', (req, res) => { const b = bookById(req.params.id, req);",
    "web.put('/api/book/:id/layout', (req, res) => { const b = bookById(req.params.id, req);", "web.put('/api/book/:id/page-count', (req, res) => { const b = bookById(req.params.id, req);", "web.put('/api/book/:id/annotations', async (req, res) => { const b = bookById(req.params.id, req);"]) assert.ok(main.includes(route), route.slice(0, 70));
  assert.match(main, /web\.post\('\/api\/book\/:id\/annotated'[^\n]*\n    const b = bookById\(req\.params\.id, req\);/, 'the pen\'s copy');
  assert.match(main, /async function bookHandle\(id, known = null\) \{\n  let entry = bookHandles\.get\(id\);\n  if \(entry\) \{ clearTimeout\(entry\.timer\); \}\n  else \{\n    const book = known \|\| bookById\(id\);/, 'the byte-range reads over IPC');
  assert.match(main, /if \(b\.loose\) return res\.json\(annotatedReply\(\)\);/, 'pen markings of such a book are saved beside it and add nothing to the library');
  assert.match(main, /for \(const book of next\) looseBooks\.delete\(book\.id\);/, 'a scan that finds the file makes it a library book');
  assert.match(main, /const old = prior \|\| oldByPath\.get\(full\) \|\| looseBooks\.get\(id\)/, 'and it keeps the page');
  assert.match(main, /openedFiles: \[\.\.\.looseBooks\.values\(\)\]/); assert.match(main, /saved\.openedFiles/);
});

test('wired: the preload hands the page the request and asks only after its listener is in place', () => {
  const on = preload.indexOf("ipcRenderer.on('leaf:open-file', handler)"), ask = preload.indexOf("ipcRenderer.invoke('leaf:ready-for-files')");
  assert.ok(on > 0 && ask > on, 'listener first, then the question (what waited is delivered, nothing is missed)');
  assert.match(preload, /onOpenFile: callback =>/); assert.match(preload, /removeListener\('leaf:open-file', handler\)/);
});

// ---------------------------------------------------------------------------------------------------- the page
test('the page opens the book Windows asked for, or shows why it cannot', () => {
  const start = srcjs.indexOf('window.leaf?.onOpenFile?.('), end = srcjs.indexOf(');\n', start);
  assert.ok(start >= 0); const arrow = srcjs.slice(start + 'window.leaf?.onOpenFile?.('.length, end);
  const log = [], handler = new Function('toast', 'closeControls', 'openReaderFromOutside', 'return (' + arrow + ');')(text => log.push(['toast', text]), () => log.push(['closeControls']), book => log.push(['open', book.id]));
  handler({ book: { id: 'b1' } }); handler({ book: { id: 'r1' }, resumed: true }); handler({ error: 'Leaf could not find “x.pdf”.' }); handler(undefined); handler({});
  assert.deepEqual(log, [['closeControls'], ['open', 'b1'], ['closeControls'], ['open', 'r1'], ['toast', 'Leaf could not find “x.pdf”.'], ['toast', 'Leaf could not open that file.'], ['toast', 'Leaf could not open that file.']]);
  assert.match(srcjs, /const openReaderFromOutside=book=>withReader\(reader=>reader\.openReaderFromOutside\(book\)\);/);
});

function outsideHarness({ open, strokes }) {
  const log = [], timers = [], state = { open, strokes };
  const code = reader.slice(reader.indexOf('let outsideBook=null;'), reader.indexOf('// ---- The pen ----')).replace('export function', 'function') + '\nreturn { openReaderFromOutside, openPendingOutsideBook };';
  let api;
  const closeReader = () => { log.push('closeReader'); state.open = false; api.openPendingOutsideBook(); };   // what the real closeReader does at its end (pinned below)
  api = new Function('$', 'pdfInk', 'hasMarkup', 'closeReader', 'requestCloseReader', 'openReader', 'setTimeout', code)(
    () => ({ classList: { contains: () => state.open } }), { hasStrokes: () => state.strokes }, () => state.strokes,
    closeReader, () => { log.push('requestCloseReader'); }, book => { log.push('openReader:' + book.id); }, fn => timers.push(fn));
  return { api, log, timers, state, closeReader, run: () => { while (timers.length) timers.shift()(); } };
}

test('a book from Windows while the reader is closed opens at once', () => {
  const h = outsideHarness({ open: false, strokes: false });
  h.api.openReaderFromOutside({ id: 'new' }); assert.deepEqual(h.log, ['openReader:new']);
});

test('a book from Windows while another is open closes that one first, then opens', () => {
  const h = outsideHarness({ open: true, strokes: false });
  h.api.openReaderFromOutside({ id: 'new' }); h.run();
  assert.deepEqual(h.log, ['closeReader', 'openReader:new'], 'closing saves the page and the layout of the book that was open');
});

test('with pen markings waiting, the question comes first and the book opens after the answer; a newer request replaces the waiting one', () => {
  const h = outsideHarness({ open: true, strokes: true });
  h.api.openReaderFromOutside({ id: 'one' }); h.api.openReaderFromOutside({ id: 'two' });
  assert.deepEqual(h.log, ['requestCloseReader', 'requestCloseReader'], 'the reader is not closed over the question'); h.run();
  assert.deepEqual(h.log, ['requestCloseReader', 'requestCloseReader'], 'nothing opens until the question is answered');
  h.log.length = 0;
  h.closeReader(); h.run();   // the answer ("Yes" or "No") ends in closeReader
  assert.deepEqual(h.log, ['closeReader', 'openReader:two'], 'the newest request is the one that opens, once');
  h.log.length = 0; h.state.open = true; h.closeReader(); h.run(); assert.deepEqual(h.log, ['closeReader'], 'and not again at the next close');
});

test('a request that waited for the pen question, which was then cancelled (Esc), does not open later or beat a newer request', () => {
  const h = outsideHarness({ open: true, strokes: true });
  h.api.openReaderFromOutside({ id: 'cancelled' });      // the question appears; the person presses Esc and stays in the book (that clears the request: pinned below)
  h.state.strokes = false;                                // ... and undoes all the strokes; then another book is opened from Explorer
  h.log.length = 0; h.api.openReaderFromOutside({ id: 'newer' }); h.run();
  assert.deepEqual(h.log, ['closeReader', 'openReader:newer'], 'only the newer request opens: an old one is never opened under it or after it');
  const esc = reader.indexOf("if(inkDialogOpen()){if(event.key==='Escape'){event.preventDefault();hideInkDialog();outsideBook=null;}");
  assert.ok(esc > 0, 'Esc on the question puts the waiting request away (the book stays open, nothing opens later)');
});

test('wired: closing the reader (also by the answer to the pen question) opens the book that waited', () => {
  assert.match(reader, /currentBook=null;layoutChangedThisSession=false;lastSaveKey='';reportReading\(null\);readerRotation=0;pendingRotation=null;bookLoaded=false;turnedPicture=null;reportRotatable\(\);openPendingOutsideBook\(\);\n\}/);
});

// A book that is still loading when another is opened (several books selected in Explorer, or a double-click while a big comic is being unpacked) must not draw into the reader afterwards.
function loadingHarness() {
  const code = 'let readerGeneration=0,readerRotation=0,turnedPicture=null;const bump=()=>{readerGeneration++;};\n' + reader.slice(reader.indexOf('async function readArchiveBook(book){'), reader.indexOf('async function showComicPages(')) + '\nreturn { readArchiveBook, readImage, bump };';
  const log = { shown: [], stages: [], subtitles: [], scans: [] }, gates = {};
  const gate = name => new Promise(resolve => { gates[name] = resolve; });
  const subtitle = { set textContent(value) { log.subtitles.push(value); } };
  const api = new Function('$', 'setLoadStage', 'openArchive', 'extractArchiveImages', 'showComicPages', 'fetch', 'currentBookBlob', 'currentBookFileUrl', 'turnPicture', 'scanComicContents', code)(
    () => subtitle, stage => log.stages.push(stage), async () => { await gate('open'); return {}; },
    async (_archive, progress) => { await gate('extract'); progress(1, 2); return [{ name: '1.png', data: new Uint8Array(1) }]; },
    async (book, records) => { log.shown.push([book.id, records.length]); }, async () => { await gate('fetch'); return { ok: true, blob: async () => { await gate('blob'); return new Blob(['x']); } }; }, null, '/api/book/x/file', async blob => blob, async generation => { log.scans.push(generation); });
  return { ...api, log, gates, tick: () => new Promise(resolve => setTimeout(resolve, 5)) };
}

test('a comic that finishes unpacking after another book was opened does not take the reader over', async () => {
  const h = loadingHarness();
  const done = h.readArchiveBook({ id: 'comic', format: 'CBZ', filename: 'a.cbz' });
  await h.tick(); h.gates.open(); await h.tick(); h.bump(); h.log.stages.length = 0; h.log.subtitles.length = 0;   // another book is opened while the pages are being unpacked
  h.gates.extract(); await done;
  assert.deepEqual(h.log.shown, [], 'its pages are never shown'); assert.deepEqual(h.log.stages, [], 'and it no longer reports its progress over the new book'); assert.deepEqual(h.log.subtitles, []); assert.deepEqual(h.log.scans, [], 'and its contents page is not looked for');
  const fine = loadingHarness(), ok = fine.readArchiveBook({ id: 'comic2', format: 'CBZ', filename: 'b.cbz' });
  await fine.tick(); fine.gates.open(); await fine.tick(); fine.gates.extract(); await ok;
  assert.deepEqual(fine.log.shown, [['comic2', 1]], 'a comic nobody replaced is shown as before'); assert.deepEqual(fine.log.scans, [0], 'and its contents page is looked for, in the background, for the reading that showed it');
});

test('an image that arrives after another book was opened does not take the reader over', async () => {
  const h = loadingHarness(), done = h.readImage({ id: 'img', format: 'PNG', filename: 'x.png' });
  await h.tick(); h.bump(); h.gates.fetch(); await done; assert.deepEqual(h.log.shown, [], 'replaced while the file was being fetched');
  const g = loadingHarness(), late = g.readImage({ id: 'img2', format: 'PNG', filename: 'y.png' });
  await g.tick(); g.gates.fetch(); await g.tick(); g.bump(); g.gates.blob(); await late; assert.deepEqual(g.log.shown, [], 'replaced while the bytes were being read');
  const ok = loadingHarness(), shown = ok.readImage({ id: 'img3', format: 'PNG', filename: 'z.png' });
  await ok.tick(); ok.gates.fetch(); await ok.tick(); ok.gates.blob(); await shown; assert.deepEqual(ok.log.shown, [['img3', 1]]);
});

test('a page view that throws when it is closed does not stop the next book from opening (found by the sandbox: a foliate view of a book that never finished opening)', () => {
  const start = reader.indexOf('function quietly(action){'), end = reader.indexOf('\n', start);
  const warned = [], quietly = new Function('console', reader.slice(start, end) + '\nreturn quietly;')({ warn: (...args) => warned.push(args[0]) });
  let ran = 0; assert.doesNotThrow(() => quietly(() => { ran++; throw new TypeError("Cannot read properties of undefined (reading 'destroy')"); })); assert.equal(ran, 1); assert.equal(warned.length, 1);
  assert.doesNotThrow(() => quietly(() => { ran++; })); assert.equal(ran, 2);
  const clean = reader.slice(reader.indexOf('function cleanReader(){'), reader.indexOf('\n', reader.indexOf('function cleanReader(){') + 40) + 400);
  assert.ok(clean.includes('quietly(()=>rendition?.destroy());rendition=null;quietly(()=>epub?.destroy());epub=null;quietly(()=>foliateReader?.close());quietly(()=>foliateReader?.remove());foliateReader=null;'), 'every view is closed quietly and then forgotten, whatever it throws');
  assert.doesNotMatch(clean, /(?<!=>)foliateReader\?\.close\(\)/, 'no bare close() that could stop the rest of cleanReader');
});

test('wired: a book that is no longer the one being opened never writes the reader\'s globals (the cache lookup and the "open" request are waited for first)', () => {
  assert.ok(reader.includes("const cachedBlob=await getCachedBookBlob(book.id);if(generation!==readerGeneration)return;currentBookBlob=cachedBlob;"), 'the cached copy is not assigned by an older open');
  assert.ok(reader.includes("catch(error){openError=error;}if(generation!==readerGeneration)return;if(openError&&!currentBookBlob)throw openError;"), 'nor the book the library answered');
});

// ---------------------------------------------------------------------------------------------------- the installer
test('the installer registers every format Leaf reads, and only those', () => {
  const body = nsh.slice(nsh.indexOf('!macro leafEachBookType'), nsh.indexOf('!macroend', nsh.indexOf('!macro leafEachBookType')));
  const listed = [...body.matchAll(/!insertmacro \$\{MACRO\} "([^"]+)"/g)].map(match => '.' + match[1]);
  assert.deepEqual([...listed].sort(), [...supported].sort(), 'scripts/installer.nsh and the "supported" list of main.cjs name the same formats');
  assert.equal(new Set(listed).size, listed.length, 'each once');
});

test('the installer makes Leaf able to open books, never the default: no extension default value, no UserChoice, no electron-builder fileAssociations', () => {
  const lines = nsh.split('\n').filter(line => /^\s*(WriteReg|DeleteReg)/.test(line));
  assert.ok(lines.length >= 10);
  for (const line of lines) assert.ok(/\$\{LEAF_(CLASSES|VENDOR_KEY|REGISTERED_APPS)\}/.test(line), 'only paths of its own (or the extension\'s OpenWithProgids) are written: ' + line.trim());
  assert.doesNotMatch(nsh, /WriteRegStr\s+SHELL_CONTEXT\s+"\$\{LEAF_CLASSES\}\\\.\$\{EXT\}"/, 'the default value of an extension (".pdf") is never written');
  assert.doesNotMatch(lines.join('\n'), /UserChoice|FileExts|setAsDefault|ftype|assoc /i);
  assert.match(nsh, /WriteRegNone SHELL_CONTEXT "\$\{LEAF_CLASSES\}\\\.\$\{EXT\}\\OpenWithProgids" "\$\{LEAF_PROGID\}"/);
  assert.match(nsh, /shell\\open\\command" "" `"\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}" "%1"`/, 'the command is the program and the file in quotes');
  assert.ok(!('fileAssociations' in pkg.build) && !('fileAssociations' in (pkg.build.win || {})), 'electron-builder\'s fileAssociations would write the default value of every extension');
  assert.equal(pkg.build.nsis.include, 'scripts/installer.nsh'); assert.ok(fs.existsSync(new URL('../scripts/installer.nsh', import.meta.url)));
  assert.doesNotMatch(main, /setAsDefaultProtocolClient/, 'the app does not change Windows settings either');
  assert.equal((main.match(/setLoginItemSettings\(/g) || []).length, 1, 'the one Windows setting the app touches is its own startup entry (Settings > Application > Start Leaf on Startup), from applyStartOnLogin alone');
  assert.match(main, /function applyStartOnLogin\(\) \{[\s\S]*?app\.setLoginItemSettings\(\{ openAtLogin: startOnLogin,/, 'and only as the setting says');
});

test('the installer never takes a key that has something of another program in it, and leaves entries alone while updating', () => {
  assert.doesNotMatch(nsh.split('\n').filter(line => !/^\s*;/.test(line)).join('\n'), /DeleteRegKey\s+\/ifempty/, 'NSIS\'s /ifempty looks at subkeys only and deletes a key that has values (found by the registry test: it took another program\'s .pdf default)');
  assert.match(nsh, /EnumRegValue \$0 SHELL_CONTEXT "\$\{LEAF_CLASSES\}\\\.\$\{EXT\}" 0/); assert.match(nsh, /EnumRegKey \$1 SHELL_CONTEXT "\$\{LEAF_CLASSES\}\\\.\$\{EXT\}" 0/);
  assert.match(nsh, /!macro customUnInstall\n  \$\{ifNot\} \$\{isUpdated\}\n    !insertmacro leafUnregisterBookTypes\n  \$\{endIf\}\n!macroend/);
  assert.match(nsh, /!macro customInstall\n(?:  ;[^\n]*\n)+  \$\{if\} \$installMode == "all"\n    SetShellVarContext current\n    !insertmacro leafUnregisterBookTypes\n    SetShellVarContext all\n  \$\{endIf\}\n  !insertmacro leafRegisterBookTypes\n!macroend/,
    'installing for all users over a per-user install takes the per-user registration away first (an "updated" uninstall keeps it, and it would win over the new one)');
  assert.match(nsh, /DeleteRegKey SHELL_CONTEXT "\$\{LEAF_CLASSES\}\\\$\{LEAF_PROGID\}"/); assert.match(nsh, /DeleteRegValue SHELL_CONTEXT "\$\{LEAF_REGISTERED_APPS\}" "Leaf Book Library"/);
});

test('the README explains opening a book from File Explorer, that Leaf is not made the default, and what happens to files outside the library', () => {
  assert.match(readme, /### Opening a book from File Explorer/);
  assert.match(readme, /It does not make Leaf the default for anything and changes nothing you already chose/);
  assert.match(readme, /\*\*Open with > Choose another app\*\*, pick \*\*Leaf Book Library\*\* and tick \*\*Always\*\*/);
  assert.match(readme, /when Leaf is already running \(there is only one Leaf at a time\) the running Leaf comes to the front and opens it/);
  assert.match(readme, /Leaf does not copy, move, rename, delete or add the file/);
  assert.match(readme, /Uninstalling Leaf removes the entries the installer made/);
  assert.match(readme, new RegExp('Leaf Book Library Setup ' + pkg.version.replace(/\./g, '\\.') + '\\.exe'));
});
