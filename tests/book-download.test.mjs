// Run with: node --test
// "Download" for a book that is streamed from a shared library this computer is connected to: the connection writes the host's file to a file of this computer (host-connection.cjs, tested against a real
// small HTTP server that behaves like a host), and main.cjs puts it in the library as a marked up copy that stands in for the streamed book (its functions are cut out of the source text and run with stand-ins
// and a real folder), until "Remove local copy" brings the streamed book back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hostModule = require('../src/main/host-connection.cjs'), markedUp = require('../src/main/marked-up-copies.cjs'), userCollectionsModel = require('../src/main/user-collections.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), preload = read('../src/preload/preload.cjs'), readme = read('../docs/DETAILS.md');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-dl-'));

// ---------------------------------------------------------------------------------------------------- the connection: a file of the host to a file of this computer
const FILE = Buffer.alloc(300000, 7);
function fakeHost(options = {}) {
  const host = { pin: 'ABCD1234', session: 's1', file: FILE, status: 200, cutAfter: 0, lengthLie: 0, expire: false, hits: [], ...options, server: null, port: 0 };
  const books = [{ id: 'aaaaaaaaaaaaaaaaaaaa', title: 'Dune', filename: 'Dune.pdf', format: 'PDF', bytes: FILE.length, path: 'D:\\Secret\\Dune.pdf', progress: { value: 0.25, page: 20, updatedAt: 5 } }];
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  host.server = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const url = new URL(req.url, 'http://x'); host.hits.push(req.method + ' ' + url.pathname);
      if (url.pathname === '/api/remote/login') { if (JSON.parse(Buffer.concat(chunks).toString() || '{}').pin !== host.pin) return json(res, 401, { error: 'no' }); res.setHeader('Set-Cookie', 'leaf_session=' + host.session + '; Path=/'); return json(res, 200, { ok: true }); }
      if (!(req.headers.cookie || '').includes('leaf_session=' + host.session)) return json(res, 401, { error: 'PIN' });
      if (url.pathname === '/api/remote/ping') return json(res, 200, { ok: true, revision: 1, name: 'Host', books: 1 });
      if (url.pathname === '/api/state') return json(res, 200, { libraryName: 'Books', books });
      if (/\/file$/.test(url.pathname)) {
        if (host.expire) { host.expire = false; host.session = 's2'; return json(res, 401, { error: 'PIN' }); }
        if (host.status !== 200) return json(res, host.status, { error: 'gone' });
        if (host.chunkedEnd) { res.writeHead(200, { 'Content-Type': 'application/pdf' }); res.write(host.file.subarray(0, host.chunkedEnd)); return res.end(); }   // (no length: the answer ends cleanly, short)
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': host.file.length + host.lengthLie });
        if (host.hold) { res.write(host.file.subarray(0, 50000)); return host.hold.then(() => { try { res.end(host.file.subarray(50000)); } catch {} }); }   // (the host sends a part and waits: a download can be stopped while it is under way)
        if (host.cutAfter) { res.write(host.file.subarray(0, host.cutAfter)); return setTimeout(() => res.destroy(), 20); }
        return res.end(host.file);
      }
      json(res, 404, { error: 'not found' });
    });
  });
  host.start = () => new Promise(resolve => host.server.listen(0, '127.0.0.1', () => { host.port = host.server.address().port; resolve(host); }));
  host.stop = () => new Promise(resolve => { host.server.close(() => resolve()); host.server.closeAllConnections?.(); });
  return host;
}
async function connected(host) {
  const conn = hostModule.create({ onChange() {}, persist() {}, setTimer: () => ({ unref() {} }), clearTimer() {} });
  await conn.connect('http://127.0.0.1:' + host.port, host.pin); return conn;
}
const exists = file => { try { fs.statSync(file); return true; } catch { return false; } };

test('the host\'s file is written to a file of this computer, a chunk at a time, with the progress told; the bytes are the host\'s', async () => {
  const host = await fakeHost().start(), conn = await connected(host), dir = temp(), target = path.join(dir, 'Dune.pdf'), seen = [];
  try {
    const size = await conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', target, { onProgress: (received, total) => seen.push([received, total]), expected: FILE.length });
    assert.equal(size, FILE.length); assert.ok(Buffer.compare(fs.readFileSync(target), FILE) === 0, 'the same bytes'); assert.deepEqual(seen.at(-1), [FILE.length, FILE.length], 'the last report is the whole file'); assert.ok(seen.length >= 1 && seen.every(([received, total]) => received <= total && total === FILE.length));
  } finally { conn.destroy(); await host.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a session the host forgot is made again once; a file that is not there, a connection that is cut, and a file that is short are errors that leave no file behind', async () => {
  const host = await fakeHost().start(), conn = await connected(host), dir = temp();
  try {
    host.expire = true; const again = path.join(dir, 'again.pdf'); assert.equal(await conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', again), FILE.length, 'the host restarted: a new session, the same book'); assert.ok(host.hits.filter(hit => hit === 'POST /api/remote/login').length >= 2);
    host.status = 404; const missing = path.join(dir, 'missing.pdf'); await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', missing), /no longer has this book file/); assert.equal(exists(missing), false);
    host.status = 200; host.cutAfter = 50000; const cut = path.join(dir, 'cut.pdf'); await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', cut), error => /cut|reach|connection|stopped|closed/i.test(error.message)); assert.equal(exists(cut), false, 'what was written is not kept');
    host.cutAfter = 0; host.lengthLie = 100; const lie = path.join(dir, 'lie.pdf'); await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', lie)); assert.equal(exists(lie), false, 'a file that is short is not kept');
    host.lengthLie = 0; const taken = path.join(dir, 'taken.pdf'); fs.writeFileSync(taken, 'mine'); await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', taken)); assert.equal(fs.readFileSync(taken, 'utf8'), 'mine', 'a file that is there is never overwritten');
  } finally { conn.destroy(); await host.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the host\'s own fields that are private stay out of the list (a downloaded copy on the host is just a book)', async () => {
  const host = await fakeHost().start(), conn = await connected(host);
  try { const [book] = conn.list(); assert.equal(book.path, undefined); assert.equal(book.id, 'haaaaaaaaaaaaaaaaaaaa'); assert.equal(book.hostId, 'aaaaaaaaaaaaaaaaaaaa'); assert.equal(book.remote, true); assert.equal(book.bytes, FILE.length); assert.equal(book.filename, 'Dune.pdf'); } finally { conn.destroy(); await host.stop(); }
  assert.ok(read('../src/main/host-connection.cjs').includes("const PRIVATE_FIELDS = ['path', 'markedUpCopies', 'markedUpFrom', 'downloadedFrom', 'downloaded', 'folder'];"));
});

// ---------------------------------------------------------------------------------------------------- the library of this computer
function cut(name) {
  const at = main.indexOf('function ' + name + '('); assert.ok(at >= 0, name + ' is in main.cjs');
  const start = main.slice(Math.max(0, at - 6), at) === 'async ' ? at - 6 : at;
  // the parameters first (a default value may hold braces), then the body
  let i = main.indexOf('(', at), depth = 0;
  for (; i < main.length; i++) { if (main[i] === '(') depth++; else if (main[i] === ')' && --depth === 0) break; }
  i = main.indexOf('{', i); depth = 0; let quote = null;
  for (; i < main.length; i++) { const c = main[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; } if (c === '"' || c === "'" || c === '`') { quote = c; continue; } if (c === '/' && main[i + 1] === '/') { i = main.indexOf('\n', i); continue; } if (c === '{') depth++; else if (c === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('no end for ' + name);
}
const line = text => { const at = main.indexOf(text); assert.ok(at >= 0, text); return main.slice(at, main.indexOf('\n', at)); };

function library({ roots = true, hostBooks, trashFails = false, linkFails = '', rmFails = false } = {}) {
  const base = temp(), root = path.join(base, 'Books'), bin = path.join(base, 'bin'); fs.mkdirSync(root, { recursive: true }); fs.mkdirSync(bin);
  const log = { downloads: [], progress: [], persisted: 0, scans: 0, trashed: [], toldHost: [], refreshes: 0 };
  const supported = new Set(['.pdf', '.epub', '.cbz', '.cbr', '.png']);
  const hostBook = { id: 'hdddddddddddddddddddd', hostId: 'dddddddddddddddddddd', remote: true, title: 'Dune', author: 'Frank Herbert', filename: 'Dune.pdf', format: 'PDF', bytes: 12, genres: ['SF'], progress: { value: 0.25, page: 20, updatedAt: 5 }, favorite: false, pageCount: 80, hostName: 'Host' };
  const hosts = hostBooks || [hostBook];
  const state = { catalog: [], libraryPaths: roots ? [root] : [], remoteFavorites: new Set(), userCollections: [], excluded: new Set(), failDownload: null, name: 'Library on HOST', hostList: hosts, connected: true };
  const hostConn = {
    list: () => (state.connected === false ? [] : state.hostList), shown: () => (state.connected === false ? [] : state.hostList), hasBook: id => state.connected !== false && state.hostList.some(item => item.id === id), publicState: () => ({ name: state.name }), supportsFavorites: () => false, isFavoriteChanged() {}, async refresh() { log.refreshes++; if (state.refreshFails) throw new Error('slow'); state.hostList = state.hostListAfterRefresh || state.hostList; return 1; },
    async downloadTo(hostPath, file, options) { log.downloads.push([hostPath, file, options.expected]); (log.signals ||= []).push(options.signal); if (state.failDownload) throw state.failDownload; if (state.failAfterWrite) { fs.writeFileSync(file, 'HALF', { flag: 'wx' }); throw state.failAfterWrite; } if (state.raceName) fs.writeFileSync(path.join(path.dirname(file), state.raceName), 'someone else'); fs.writeFileSync(file, 'BOOKBYTES' + hostPath, { flag: 'wx' }); options.onProgress(12, 12); return 12; },
    async bookCall(method, hostPath, body) { log.toldHost.push([method, hostPath, body]); return { status: 200, json: {} }; },
  };
  const body = [
    "const fileGone = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';", cut('fileMayExist'), cut('existingMarkedUpCopies'), cut('localCopyFiles'), cut('removeLocalCopies'), cut('reconcileMarkedUpCopies'),
    line('const downloadsRunning = new Set();'), line('const pendingCopies = new Map();'), line('const WINDOWS_RESERVED ='), cut('safeName'), line('const hostNameNow ='), line('const copyOfThisHost ='), cut('hostBooksShown'), cut('giveBackToHost'), cut('sendBackProgress'), cut('downloadHostBook'), cut('keepHostMarkedUpCopy'),
    'let catalog = state.catalog; const libraryPaths = state.libraryPaths, remoteFavorites = state.remoteFavorites, userCollections = state.userCollections, excludedBookIds = state.excluded;',
    // the scan: gives a record that was just written the rest of what a scan makes of a file, and forgets the records whose file is gone
    'const idFor = file => crypto.createHash("sha1").update(file.toLowerCase()).digest("hex").slice(0, 20); const coverPathFor = id => path.join(root, "covers", id + ".jpg");',
    'const isPathInside = (parent, child) => { const relative = path.relative(parent, child); return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep)); };',
    'const listFiles = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? listFiles(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);',
    'async function scanLibrary() { log.scans++; if (state.loseCatalogBeforeScan) { catalog = []; state.loseCatalogBeforeScan = false; } const next = []; for (const rootDir of libraryPaths.filter(item => fs.existsSync(item))) for (const full of listFiles(rootDir)) { if (!supported.has(path.extname(full).toLowerCase()) || excludedBookIds.has(idFor(full))) continue; const old = catalog.find(book => book.path === full) || pendingCopies.get(full); next.push({ id: idFor(full), filename: path.basename(full), format: path.extname(full).slice(1).toUpperCase(), title: path.basename(full), progress: { value: 0, locator: null, page: 1 }, ...(old || {}), path: full }); } catalog = next; for (const book of next) pendingCopies.delete(book.path); state.catalog = catalog; }',
    'const libraryReply = () => ({ books: catalog.concat(hostBooksShown()) }); const persist = () => { log.persisted++; };',
    'const shell = { trashItem: async file => { if (trashFails) throw new Error("no bin"); log.trashed.push(file); fs.renameSync(file, path.join(bin, path.basename(file))); } };',
    'return { downloadHostBook, keepHostMarkedUpCopy, hostBooksShown, removeLocalCopies, reconcileMarkedUpCopies, giveBackToHost, safeName, getCatalog: () => catalog, downloadsRunning, pendingCopies };',
  ].join('\n');
  const fspUsed = { ...fs.promises, async statfs(dir) { return state.space || fs.promises.statfs(dir); }, async link(from, to) { if (linkFails) throw Object.assign(new Error('no links here'), { code: linkFails }); return fs.promises.link(from, to); }, async rm(file, options) { if (rmFails && /\.part$/.test(file)) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return fs.promises.rm(file, options); } };
  const api = new Function('fs', 'fsp', 'path', 'crypto', 'supported', 'hostConn', 'markedUp', 'annotationCopies', 'userCollectionsModel', 'state', 'log', 'root', 'bin', 'trashFails', 'console', 'bookMetadata', body)(fs, fspUsed, path, crypto, supported, hostConn, markedUp, { copyFiles: file => [file] }, userCollectionsModel, state, log, root, bin, trashFails, { error() {}, warn() {} }, createRequire(import.meta.url)('../src/main/book-metadata.cjs'));
  return { ...api, state, log, root, bin, hostBook, done: () => fs.rmSync(base, { recursive: true, force: true }), at: file => path.join(root, file) };
}

test('a streamed book is downloaded into a folder of the library as a marked up copy: details, reading state, where it came from; the streamed book is left out of the list', async () => {
  const lib = library();
  try {
    const events = []; const result = await lib.downloadHostBook('hdddddddddddddddddddd', (received, total) => events.push([received, total]));
    assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(result.folder, lib.at('Downloaded from Library on HOST'), 'in the first library folder'); assert.equal(result.name, 'Dune.pdf'); assert.deepEqual(events, [[12, 12]], 'the progress goes on');
    assert.equal(lib.log.downloads.length, 1); assert.equal(lib.log.downloads[0][0], '/api/book/dddddddddddddddddddd/file', 'asked for the host\'s file'); assert.ok(/\.part$/.test(lib.log.downloads[0][1]), 'written to a temporary name first');
    assert.equal(fs.readdirSync(result.folder).join(), 'Dune.pdf', 'no temporary file is left'); assert.equal(fs.readFileSync(path.join(result.folder, 'Dune.pdf'), 'utf8'), 'BOOKBYTES/api/book/dddddddddddddddddddd/file');
    const [copy] = lib.getCatalog(); assert.equal(copy.path, path.join(result.folder, 'Dune.pdf')); assert.deepEqual(copy.downloadedFrom, { id: 'dddddddddddddddddddd', name: 'Library on HOST', folder: '' }); assert.equal(copy.markedUpFrom, undefined, 'its original is not a file of this computer');
    assert.equal(copy.title, 'Dune'); assert.equal(copy.titleEdited, true, 'the title of the host is kept (a scan would take the file name)'); assert.equal(copy.author, 'Frank Herbert'); assert.deepEqual(copy.genres, ['SF']); assert.deepEqual(copy.progress, { value: 0.25, page: 20, updatedAt: 5 }); assert.equal(copy.pageCount, 80);
    assert.deepEqual(result.library.books.map(book => book.id), [copy.id], 'the list has the copy and not the streamed book'); assert.equal(lib.hostBooksShown().length, 0);
    assert.ok(lib.log.scans === 1 && lib.log.persisted >= 1);
    const again = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(again.already, true); assert.equal(again.folder, result.folder); assert.equal(lib.log.downloads.length, 1, 'a second download makes no second copy'); assert.equal(lib.getCatalog().length, 1);
  } finally { lib.done(); }
});

test('the host is asked for its list first: the copy starts with the page and the mark the host has now; a host that does not answer is taken as it was', async () => {
  const lib = library(); lib.state.hostListAfterRefresh = [{ ...lib.hostBook, progress: { value: 0.7, page: 56, read: true, updatedAt: 70 } }];
  try { const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true); assert.equal(lib.log.refreshes, 1); assert.deepEqual(lib.getCatalog()[0].progress, { value: 0.7, page: 56, read: true, updatedAt: 70 }, 'the host\'s book as it is now'); } finally { lib.done(); }
  const slow = library(); slow.state.refreshFails = true;
  try { const result = await slow.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, 'the download goes on'); assert.deepEqual(slow.getCatalog()[0].progress, { value: 0.25, page: 20, updatedAt: 5 }, 'with what this computer knew'); } finally { slow.done(); }
  const gone = library(); gone.state.hostList = []; try { assert.match((await gone.downloadHostBook('hdddddddddddddddddddd')).error, /not connected right now/); assert.equal(gone.log.refreshes, 0, 'a book that is not there is not asked about'); } finally { gone.done(); }
});
test('the heart and the collections of the streamed book go to the copy; the read mark of the streamed book comes with its reading state', async () => {
  const lib = library(); lib.state.remoteFavorites.add('dddddddddddddddddddd'); lib.hostBook.progress = { value: 0.4, read: true, updatedAt: 9 };
  lib.state.userCollections.push({ id: 'c1', name: 'Mine', bookIds: ['hdddddddddddddddddddd'] });
  try {
    const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true); const [copy] = lib.getCatalog();
    assert.equal(copy.favorite, true, 'the heart'); assert.equal(copy.progress.read, true, 'the read mark'); assert.ok(lib.state.userCollections[0].bookIds.includes(copy.id) && lib.state.userCollections[0].bookIds.includes('hdddddddddddddddddddd'), 'in the same collection (the streamed book too)');
  } finally { lib.done(); }
});

test('what a host calls a book cannot take the download out of the folder or onto a name Windows does not allow', async () => {
  const names = [['..\\..\\evil.pdf', 'evil.pdf'], ['../../../evil.pdf', 'evil.pdf'], ['CON.pdf', '_CON.pdf'], ['nul.pdf', '_nul.pdf'], ['a<b>c:d"e|f?g*.pdf', 'a_b_c_d_e_f_g_.pdf'], ['name with dots...pdf', 'name with dots.pdf'], ['  .hidden.pdf', 'hidden.pdf'], ['..pdf', '.pdf'], ['x'.repeat(300) + '.pdf', 'x'.repeat(150) + '.pdf']];
  for (const [given, expected] of names) {
    const lib = library(); lib.state.hostList[0] = { ...lib.hostBook, filename: given };
    try {
      const result = await lib.downloadHostBook('hdddddddddddddddddddd'); if (given === '..pdf') { assert.ok(!result.ok || path.dirname(lib.getCatalog()[0].path).startsWith(lib.root)); continue; }
      assert.equal(result.ok, true, given + ' ' + JSON.stringify(result)); const file = lib.getCatalog()[0].path; assert.equal(path.dirname(file), lib.at('Downloaded from Library on HOST'), 'in its own folder: ' + given); assert.equal(path.basename(file), expected, given);
      assert.ok(file.startsWith(lib.root + path.sep), 'inside the library folder'); assert.equal(fs.readdirSync(lib.root).join(), 'Downloaded from Library on HOST');
    } finally { lib.done(); }
  }
  const lib = library(); lib.state.name = '..\\..\\Elsewhere:*'; try { const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true); assert.equal(path.dirname(path.dirname(lib.getCatalog()[0].path)), lib.root, 'the folder of the host\'s name is one folder'); assert.ok(path.basename(path.dirname(lib.getCatalog()[0].path)).startsWith('Downloaded from ')); } finally { lib.done(); }
});

test('a name that is taken gets a number, and a file that is there is never overwritten', async () => {
  const lib = library(); fs.mkdirSync(lib.at('Downloaded from Library on HOST')); fs.writeFileSync(lib.at('Downloaded from Library on HOST/Dune.pdf'), 'someone else'); fs.writeFileSync(lib.at('Downloaded from Library on HOST/Dune (2).pdf'), 'another');
  try { const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true); assert.equal(result.name, 'Dune (3).pdf'); assert.equal(fs.readFileSync(lib.at('Downloaded from Library on HOST/Dune.pdf'), 'utf8'), 'someone else'); assert.equal(fs.readFileSync(lib.at('Downloaded from Library on HOST/Dune (2).pdf'), 'utf8'), 'another'); } finally { lib.done(); }
});

test('what cannot be downloaded says why, and leaves nothing behind: no library folder, an unknown book, a file of a kind the library does not keep, a connection that fails, a book that is being downloaded', async () => {
  let lib = library({ roots: false }); try { const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, false); assert.match(result.error, /Add a library folder first/); assert.equal(lib.log.downloads.length, 0); } finally { lib.done(); }
  lib = library(); try {
    assert.match((await lib.downloadHostBook('hnothere')).error, /not connected right now/);
    lib.state.hostList[0] = { ...lib.hostBook, filename: 'Dune.exe', format: 'EXE' }; assert.match((await lib.downloadHostBook('hdddddddddddddddddddd')).error, /cannot be kept in the library/); assert.equal(lib.log.downloads.length, 0);
    lib.state.hostList[0] = lib.hostBook; lib.state.failDownload = Object.assign(new Error('Could not reach the host (ECONNRESET).'), { kind: 'unreachable' });
    const failed = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(failed.ok, false); assert.match(failed.error, /cannot be reached/); assert.equal(lib.getCatalog().length, 0, 'no record'); assert.equal(fs.readdirSync(lib.at('Downloaded from Library on HOST')).length, 0, 'no file');
    lib.state.failDownload = null; lib.downloadsRunning.add('hdddddddddddddddddddd'); assert.match((await lib.downloadHostBook('hdddddddddddddddddddd')).error, /already being downloaded/); lib.downloadsRunning.delete('hdddddddddddddddddddd');
    assert.equal((await lib.downloadHostBook('hdddddddddddddddddddd')).ok, true, 'and the next try works'); assert.equal(lib.downloadsRunning.size, 0, 'nothing is left marked as running');
  } finally { lib.done(); }
});

test('Remove local copy: the file goes to the Recycle Bin, the record goes, the streamed book is back in the list, and it gets the heart, the collections and the (newer) reading state of the copy', async () => {
  const lib = library();
  try {
    const down = await lib.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib.getCatalog(); copy.favorite = true; copy.progress = { value: 0.9, page: 70, read: true, updatedAt: 50 };
    lib.state.userCollections.push({ id: 'c2', name: 'Later', bookIds: [copy.id] });
    const removed = await lib.removeLocalCopies(copy.id); assert.equal(removed.ok, true); assert.equal(removed.removed, 1); await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(lib.log.trashed, [copy.path], 'to the Recycle Bin, not deleted'); assert.equal(fs.existsSync(copy.path), false); assert.equal(lib.getCatalog().length, 0);
    assert.deepEqual(removed.library.books.map(book => book.id), ['hdddddddddddddddddddd'], 'the streamed book is back');
    assert.equal(lib.state.remoteFavorites.has('dddddddddddddddddddd'), true, 'the heart'); assert.ok(lib.state.userCollections.find(item => item.id === 'c2').bookIds.includes('hdddddddddddddddddddd'), 'the collection');
    assert.deepEqual(lib.log.toldHost, [['POST', '/api/book/dddddddddddddddddddd/progress', { value: 0.9, page: 70, read: true, updatedAt: 50 }]], 'the page and the read mark go to the host (the copy was read later than the host\'s book)');
    assert.ok(!lib.state.userCollections.some(item => item.bookIds.includes(copy.id)), 'the copy is in no collection any more');
  } finally { lib.done(); }
  const lib2 = library(); try { await lib2.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib2.getCatalog(); copy.progress = { value: 0.1, updatedAt: 1 }; await lib2.removeLocalCopies(copy.id); await new Promise(resolve => setTimeout(resolve, 40)); assert.deepEqual(lib2.log.toldHost, [], 'a copy read earlier than the host\'s book does not overwrite it (and its mark is the same)'); assert.equal(lib2.state.remoteFavorites.has('dddddddddddddddddddd'), false); } finally { lib2.done(); }
  const lib3 = library({ trashFails: true }); try { await lib3.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib3.getCatalog(); const failed = await lib3.removeLocalCopies(copy.id); assert.equal(failed.ok, false); assert.equal(fs.existsSync(copy.path), true, 'a file that could not be binned is kept'); assert.equal(lib3.getCatalog().length, 1); assert.equal(lib3.hostBooksShown().length, 0, 'and the streamed book stays out of the list'); } finally { lib3.done(); }
});

test('a downloaded copy that was deleted outside Leaf leaves the library, and the streamed book comes back', async () => {
  const lib = library();
  try {
    await lib.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib.getCatalog(); copy.favorite = true; assert.equal(lib.reconcileMarkedUpCopies(), false, 'nothing to do while the file is there');
    fs.rmSync(copy.path); assert.equal(lib.reconcileMarkedUpCopies(), true); assert.equal(lib.getCatalog().length, 0); assert.equal(lib.hostBooksShown().length, 1, 'the streamed book is listed again'); assert.equal(lib.state.remoteFavorites.has('dddddddddddddddddddd'), true);
  } finally { lib.done(); }
});

test('a copy shown to another computer (when this one shares a library) is just a marked up book: where it came from stays private', () => {
  assert.ok(main.includes("if (local) { shown.push(hostPlaced(b)); continue; }") && main.includes("if (!(b.markedUpCopies || b.markedUpFrom || b.downloadedFrom || b.downloaded)) { shown.push(b); continue; }"), 'this computer\'s window gets the copy placed in the host\'s folder too (download-folders.test.mjs); another computer gets no folder of the host');
  assert.ok(main.includes("shown.push(remoteBookShape(b));") && main.includes("const { markedUpCopies, markedUpFrom, downloadedFrom, downloaded, ...rest } = b, root = markedUpFrom ? markedUpRoot(b) : b, shown = markedUpStandIn(b);") && main.includes("  return { ...rest, ...rootManga, markedUp: !!(markedUpFrom || downloadedFrom), ...(root !== b ? { standsFor: root.id } : {}), ...(shown !== b ? { shownAs: shown.id } : {}) };"), 'no paths; which book a copy stands for, and which copy stands in for a book, are said (1.8.41), so a client with a downloaded copy keeps it in step');
  const fn = new Function('catalog', cut('clientBooks') + '\n' + cut('markedUpRoot') + '\n' + cut('markedUpStandIn') + '\n' + cut('remoteBookShape') + '\n' + cut('hostPlaced') + '\nconst fileMayExist = () => true, copyOfThisHost = () => false;\nreturn clientBooks;'); const copy = { id: 'c', path: 'C:\\b\\Dune.pdf', downloadedFrom: { id: 'x', name: 'Host' } };
  assert.deepEqual(fn([copy])(false), [{ id: 'c', path: 'C:\\b\\Dune.pdf', markedUp: true }]); assert.equal(fn([copy])(true)[0].downloadedFrom.name, 'Host');
});

test('wired: the menu has Download for the streamed books of the app only; the app asks for it through one call; a scan keeps where a copy came from; the README says it', () => {
  assert.ok(src.includes("download.hidden=isLocalApp&&!(book.remote&&window.leaf?.downloadHostBook)"), 'in the app only for a streamed book');
  assert.ok(src.includes("if(isLocalApp)downloadHostBook(book,download);else downloadBook(book,download);"), 'a browser downloads as it did');
  assert.ok(src.includes("window.leaf?.onDownloadProgress?.(showDownloadProgress);") && src.includes("const result=await window.leaf.downloadHostBook(book.id);"));
  assert.ok(preload.includes("downloadHostBook: id => ipcRenderer.invoke('leaf:download-host-book', String(id)),") && preload.includes("ipcRenderer.on('leaf:download-progress', handler)"));
  assert.ok(main.includes("ipcMain.handle('leaf:download-host-book', async (event, id) => { const win = BrowserWindow.fromWebContents(event.sender); if (!win || !appWindows.has(win))"), 'only the library window');
  assert.ok(main.includes("...(old?.downloadedFrom && typeof old.downloadedFrom === 'object' ? { downloadedFrom: old.downloadedFrom } : {})"), 'a scan keeps where a copy came from');
  assert.ok(main.includes("books: local ? clientBooks(true).concat(hostBooksShown()) : clientBooks(false)"), 'the list of the window leaves out the streamed books that have a copy');
  assert.ok(src.includes("kind=book.markedUpFrom||book.downloadedFrom||book.markedUp||cached?.markedUp?'Marked up':"), 'the tag'); assert.ok(src.includes("ownCopy=!!(isLocalApp&&(book.markedUpFrom||book.downloadedFrom))"), 'the copy\'s own menu items');
  assert.ok(main.includes("return (book.markedUpFrom || book.downloadedFrom) && fileMayExist(book.path) ? [book.path] : [];"));
  for (const text of ['"Download" appears for a book that is streamed', 'Downloaded from <host>', 'Downloading a book twice makes no second copy']) assert.ok(readme.includes(text), text);
});

// ---------------------------------------------------------------------------------------------------- what the review of this version found
const settle = () => new Promise(resolve => setTimeout(resolve, 40));
test('a read mark that was made by hand on the copy goes back to the host (it has no time of its own); a page that was read later goes back whole; one that was read earlier stays here', async () => {
  const lib = library();
  try {
    await lib.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib.getCatalog();
    copy.progress = { ...copy.progress, read: true }; await lib.removeLocalCopies(copy.id); await settle();
    assert.deepEqual(lib.log.toldHost, [['POST', '/api/book/dddddddddddddddddddd/progress', { read: true }]], 'the mark alone: the host\'s page is not touched');
  } finally { lib.done(); }
  const same = library(); same.hostBook.progress = { value: 0.25, page: 20, updatedAt: 5, read: true };
  try { await same.downloadHostBook('hdddddddddddddddddddd'); const [copy] = same.getCatalog(); await same.removeLocalCopies(copy.id); await settle(); assert.deepEqual(same.log.toldHost, [], 'the same mark: nothing to say'); } finally { same.done(); }
  const unmarked = library(); unmarked.hostBook.progress = { value: 0.25, page: 20, updatedAt: 5, read: true };
  try { await unmarked.downloadHostBook('hdddddddddddddddddddd'); const [copy] = unmarked.getCatalog(); copy.progress = { ...copy.progress, read: false }; await unmarked.removeLocalCopies(copy.id); await settle(); assert.deepEqual(unmarked.log.toldHost, [['POST', '/api/book/dddddddddddddddddddd/progress', { read: false }]], 'a book the person marked unread on the copy comes back unread'); } finally { unmarked.done(); }
});

test('the host is asked again before anything is said to it: a page that is older than what the host has now is not sent', async () => {
  const lib = library();
  try {
    await lib.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib.getCatalog(); copy.progress = { value: 0.5, page: 40, updatedAt: 30 };
    lib.state.hostListAfterRefresh = [{ ...lib.hostBook, progress: { value: 0.9, page: 70, updatedAt: 60 } }];   // (read on another computer since)
    const before = lib.log.refreshes; await lib.removeLocalCopies(copy.id); await settle();
    assert.equal(lib.log.refreshes, before + 1, 'asked again'); assert.deepEqual(lib.log.toldHost, [], 'the host\'s page is the later one: it stays');
  } finally { lib.done(); }
});

test('nothing is said to a host that is not connected (its page and mark are the host\'s); the heart and the collections are kept here all the same; a copy of another host hands nothing to this one', async () => {
  const lib = library();
  try {
    await lib.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib.getCatalog(); copy.favorite = true; copy.progress = { value: 0.9, updatedAt: 90, read: true }; lib.state.connected = false;
    await lib.removeLocalCopies(copy.id); await settle(); assert.deepEqual(lib.log.toldHost, [], 'the host is away'); assert.equal(lib.state.remoteFavorites.has('dddddddddddddddddddd'), true, 'the heart stays');
  } finally { lib.done(); }
  const other = library();
  try {
    await other.downloadHostBook('hdddddddddddddddddddd'); const [copy] = other.getCatalog(); copy.favorite = true; copy.progress = { value: 0.9, updatedAt: 90, read: true }; other.state.name = 'Library of SOMEONE ELSE';
    assert.equal(other.hostBooksShown().length, 1, 'a book of another host with the same id is not hidden by this copy');
    await other.removeLocalCopies(copy.id); await settle(); assert.deepEqual(other.log.toldHost, [], 'and this host is told nothing'); assert.equal(other.state.remoteFavorites.size, 0, 'the other host\'s books get no heart');
    other.state.name = 'Library on HOST'; assert.equal(other.hostBooksShown().length, 1, 'the copy is gone: the book is listed again');
  } finally { other.done(); }
  const again = library();
  try { await again.downloadHostBook('hdddddddddddddddddddd'); again.state.name = 'Library of SOMEONE ELSE'; const second = await again.downloadHostBook('hdddddddddddddddddddd'); assert.equal(second.already, undefined, 'another host\'s book of the same id is not "downloaded before"'); assert.equal(second.ok, true); assert.equal(again.getCatalog().length, 2); } finally { again.done(); }
});

test('a copy on a drive that is away is not taken for a deleted one; a deleted file in a folder that is there is', async () => {
  const lib = library();
  try {
    await lib.downloadHostBook('hdddddddddddddddddddd'); const [copy] = lib.getCatalog();
    const real = copy.path, nowhere = path.join(lib.root + '-no-such-drive'); copy.path = path.join(nowhere, 'Downloaded from Library on HOST', 'Dune.pdf'); lib.state.libraryPaths[0] = nowhere;   // the library folder is not there: a drive that was taken out
    assert.equal(lib.reconcileMarkedUpCopies(), false, 'nothing is dropped'); assert.equal(lib.getCatalog().length, 1); assert.equal(lib.hostBooksShown().length, 0, 'the copy still stands in for the streamed book');
    copy.path = real; lib.state.libraryPaths[0] = lib.root; fs.rmSync(real); assert.equal(lib.reconcileMarkedUpCopies(), true, 'the drive is back and the file is not'); assert.equal(lib.getCatalog().length, 0); assert.equal(lib.hostBooksShown().length, 1);
  } finally { lib.done(); }
});

test('names are cut by letters and cleaned afterwards: no trailing space or dot, no half of a character', () => {
  const lib = library();
  try {
    const long = 'A'.repeat(63) + ' ' + 'B'.repeat(20); assert.equal(lib.safeName(long, 'x', 64), 'A'.repeat(63), 'the space that the cut leaves is gone');
    assert.equal(lib.safeName('dots' + '.'.repeat(30) + 'end', 'x', 8), 'dots', 'and the dots'); const emoji = 'ab' + '\u{1F600}'.repeat(5); assert.equal(lib.safeName(emoji, 'x', 3), 'ab\u{1F600}', 'a whole character, or none'); assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(lib.safeName(emoji, 'x', 3)), 'no lone half');
    assert.equal(lib.safeName('  ..  ', 'fallback'), 'fallback'); assert.equal(lib.safeName('CON', 'x'), '_CON'); assert.equal(lib.safeName('com5.txt', 'x'), '_com5.txt'); assert.equal(lib.safeName('lpt10', 'x'), 'lpt10', 'LPT10 is a name'); assert.equal(lib.safeName(undefined, 'fallback'), 'fallback'); assert.equal(lib.safeName('a/b\\c', 'x'), 'a_b_c');
  } finally { lib.done(); }
});

test('a drive that cannot make a link gets the file moved instead (any error but "the name is taken"); a temporary file that cannot be removed afterwards does not undo the download', async () => {
  for (const code of ['EXDEV', 'UNKNOWN', 'EISDIR', 'EINVAL', 'EPERM']) {
    const lib = library({ linkFails: code });
    try { const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, code + ' ' + JSON.stringify(result)); assert.equal(fs.readdirSync(result.folder).join(), 'Dune.pdf', code); assert.equal(lib.getCatalog().length, 1); } finally { lib.done(); }
  }
  const stuck = library({ rmFails: true });
  try { const result = await stuck.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(stuck.getCatalog().length, 1, 'the copy is in the library'); assert.equal(stuck.hostBooksShown().length, 0); assert.ok(fs.readdirSync(result.folder).some(name => /\.part$/.test(name)), 'the temporary file stays (it is swept up later)'); } finally { stuck.done(); }
});

test('a copy that was only just written is kept for the scan: the library does not lose it when a scan that was running ends, and forgets it when it has been met', async () => {
  const lib = library();
  try {
    const result = await lib.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true); assert.equal(lib.pendingCopies.size, 0, 'a scan met it');
  } finally { lib.done(); }
  const raced = library(); raced.state.loseCatalogBeforeScan = true;   // (a scan that was running when the copy was pushed has replaced the catalog by the time the scan of the download starts)
  try { const result = await raced.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, JSON.stringify(result)); const [copy] = raced.getCatalog(); assert.deepEqual(copy.downloadedFrom, { id: 'dddddddddddddddddddd', name: 'Library on HOST', folder: '' }, 'the copy still knows where it came from'); assert.equal(copy.title, 'Dune'); assert.equal(raced.hostBooksShown().length, 0, 'and the streamed book is left out'); } finally { raced.done(); }
  assert.ok(main.includes("const old = prior || oldByPath.get(full) || looseBooks.get(id) || pendingCopies.get(full), audioInfo ="), 'the scan asks for it'); assert.ok(main.includes("for (const book of next) pendingCopies.delete(book.path);"), 'and forgets it');
  assert.ok(main.includes("const record = markedUp.downloadedCopyRecord({ ...hostBook, favorite: hostConn.supportsFavorites() ? Boolean(hostBook.favorite) : remoteFavorites.has(hostBook.hostId) }, target, hostName); bookMetadata.applyPack(record, bookMetadata.sanitizePack(hostBook), 0); record.metaLinked = true; record.metaCoverPending = bookMetadata.hasCoverChoice(record); pendingCopies.set(target, record); catalog.push(record);"));
  assert.ok(main.includes("pendingCopies.delete(target); if (at >= 0) catalog.splice(at, 1);"), 'and a copy that could not be listed is forgotten');
});

test('a download that was cut off by the end of the program leaves a temporary file: a scan sweeps it up when it is old, and never while a download runs', () => {
  assert.ok(main.includes("if (/\\.[0-9a-f]{8}\\.part$/i.test(entry.name) && !downloadsRunning.size) { fsp.stat(full).then(stat => { if (Date.now() - stat.mtimeMs > 6 * 3600 * 1000) return fsp.rm(full, { force: true }); }).catch(() => {}); continue; }"));
  const host = read('../src/main/host-connection.cjs'); assert.ok(host.includes("if (total && received > total) { reply.destroy(new HostError('The host sent more than it said it would ("), 'a host that sends more than it said is stopped');
});

// ---------------------------------------------------------------------------------------------------- the survivors of the mutation check
test('an answer that ends cleanly but short is an error that leaves no file (a host that sent no length: what the list said is the length); one that is whole is kept', async () => {
  const host = await fakeHost({ chunkedEnd: 50000 }).start(), conn = await connected(host), dir = temp(), short = path.join(dir, 'short.pdf');
  try {
    await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', short, { expected: FILE.length }), /stopped early \(50000 of 300000 bytes\)/); assert.equal(exists(short), false, 'a short file is not kept');
    host.chunkedEnd = FILE.length; const whole = path.join(dir, 'whole.pdf'); assert.equal(await conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', whole, { expected: FILE.length }), FILE.length); assert.equal(fs.statSync(whole).size, FILE.length);
    host.chunkedEnd = 0; host.lengthLie = 100; const lie = path.join(dir, 'lie.pdf'); await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', lie, { expected: FILE.length })); assert.equal(exists(lie), false, 'the length the host says is the one that counts');
  } finally { conn.destroy(); await host.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a file that is slow to open loses nothing: the answer does not flow until the file is there; a host that says the file moved (410) is answered like one that lost it; progress that fails does not stop the download', async () => {
  const host = await fakeHost().start(), conn = await connected(host), dir = temp(), target = path.join(dir, 'slow.pdf'), open = fs.promises.open;
  fs.promises.open = async (file, ...rest) => { if (file === target) await new Promise(resolve => setTimeout(resolve, 150)); return open.call(fs.promises, file, ...rest); };
  try {
    assert.equal(await conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', target, { onProgress: () => { throw new Error('the page is gone'); } }), FILE.length); assert.ok(Buffer.compare(fs.readFileSync(target), FILE) === 0, 'every byte, although the file took its time');
    host.status = 410; await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', path.join(dir, 'moved.pdf')), /no longer has this book file/);
  } finally { fs.promises.open = open; conn.destroy(); await host.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Download all books can stop the book in hand: stopped while the host is sending, the download ends at once as "cancelled" (not as a host that cannot be reached) and leaves no file; stopped before it begins, the host is not asked', async () => {
  const host = await fakeHost().start(), conn = await connected(host), dir = temp();
  try {
    let release; host.hold = new Promise(resolve => { release = resolve; });
    const controller = new AbortController(), target = path.join(dir, 'stopped.pdf'), seen = [];
    const running = conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', target, { signal: controller.signal, expected: FILE.length, onProgress: received => { seen.push(received); controller.abort(); } });
    await assert.rejects(running, error => error.kind === 'cancelled' && error.name === 'AbortError' && /stopped/.test(error.message)); assert.ok(seen.length >= 1 && seen[0] < FILE.length, 'it was stopped under way'); assert.equal(exists(target), false, 'what was written is taken away');
    release(); host.hold = null;
    const before = new AbortController(); before.abort(); const hits = host.hits.length; await assert.rejects(conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', path.join(dir, 'never.pdf'), { signal: before.signal }), error => error.kind === 'cancelled'); assert.equal(host.hits.length, hits, 'a download already stopped never reaches the host'); assert.equal(exists(path.join(dir, 'never.pdf')), false);
    const whole = path.join(dir, 'whole.pdf'); assert.equal(await conn.downloadTo('/api/book/aaaaaaaaaaaaaaaaaaaa/file', whole, { signal: new AbortController().signal, expected: FILE.length }), FILE.length, 'the next book downloads as before'); assert.ok(Buffer.compare(fs.readFileSync(whole), FILE) === 0);
  } finally { conn.destroy(); await host.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a download for Download all books is quiet (the host\'s list is not asked for again, the answer carries no library) and stoppable: the signal reaches the connection and a stopped download is told as such and leaves nothing', async () => {
  const lib = library(), controller = new AbortController();
  try {
    const result = await lib.downloadHostBook('hdddddddddddddddddddd', undefined, { quiet: true, signal: controller.signal });
    assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(result.library, undefined, 'no list of the whole library for every book'); assert.equal(lib.log.refreshes, 0); assert.equal(lib.log.signals[0], controller.signal);
    const again = await lib.downloadHostBook('hdddddddddddddddddddd', undefined, { quiet: true }); assert.equal(again.already, true); assert.equal(again.library, undefined); assert.equal(lib.log.downloads.length, 1);
  } finally { lib.done(); }
  const loud = library();
  try { const result = await loud.downloadHostBook('hdddddddddddddddddddd'); assert.ok(result.library && loud.log.refreshes === 1, 'a single download from the cover menu is as it was'); } finally { loud.done(); }
  const stopped = library(); stopped.state.failDownload = Object.assign(new Error('The download was stopped.'), { name: 'AbortError', kind: 'cancelled' });
  try {
    const result = await stopped.downloadHostBook('hdddddddddddddddddddd', undefined, { quiet: true }); assert.deepEqual([result.ok, result.cancelled], [false, true]); assert.equal(stopped.getCatalog().length, 0, 'no copy of it');
    const folder = path.join(stopped.root, 'Downloaded from Library on HOST'); assert.ok(!fs.existsSync(folder) || fs.readdirSync(folder).length === 0, 'no file, no temporary file'); assert.equal(stopped.downloadsRunning.size, 0, 'the book is not left as being downloaded');
  } finally { stopped.done(); }
});

test('the books of the host that were not downloaded stay in the list while another one has its copy here', async () => {
  const emma = { id: 'heeeeeeeeeeeeeeeeeeee', hostId: 'eeeeeeeeeeeeeeeeeeee', remote: true, title: 'Emma', filename: 'Emma.pdf', format: 'PDF', bytes: 12, progress: { value: 0 } };
  const lib = library({ hostBooks: [{ id: 'hdddddddddddddddddddd', hostId: 'dddddddddddddddddddd', remote: true, title: 'Dune', filename: 'Dune.pdf', format: 'PDF', bytes: 12, progress: { value: 0.25, page: 20, updatedAt: 5 } }, emma] });
  try { assert.equal(lib.hostBooksShown().length, 2); await lib.downloadHostBook('hdddddddddddddddddddd'); assert.deepEqual(lib.hostBooksShown().map(book => book.id), ['heeeeeeeeeeeeeeeeeeee'], 'Emma is still streamed'); } finally { lib.done(); }
});

test('what the download checks first: free space for the whole book, a library folder that is there (the first may be a drive that is away), and a copy that is not there any more is not "downloaded before"', async () => {
  const full = library(); full.state.space = { bavail: 1, bsize: 1 };
  try { const result = await full.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, false); assert.match(result.error, /not enough free space/); assert.equal(full.log.downloads.length, 0, 'nothing was fetched'); assert.deepEqual(full.log.downloads, []); } finally { full.done(); }
  const roomy = library(); roomy.state.space = { bavail: 1e9, bsize: 4096 };
  try { assert.equal((await roomy.downloadHostBook('hdddddddddddddddddddd')).ok, true); assert.equal(roomy.log.downloads[0][2], 12, 'the list\'s size goes to the connection'); } finally { roomy.done(); }
  const away = library(); away.state.libraryPaths.unshift(path.join(away.root, '..', 'a-drive-that-is-away'));
  try { const result = await away.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(path.dirname(path.dirname(away.getCatalog()[0].path)), away.root, 'in the first folder that is there'); } finally { away.done(); }
  const gone = library();
  try { await gone.downloadHostBook('hdddddddddddddddddddd'); fs.rmSync(gone.getCatalog()[0].path); const again = await gone.downloadHostBook('hdddddddddddddddddddd'); assert.equal(again.already, undefined, 'the file was deleted outside Leaf: it is fetched again'); assert.equal(again.ok, true); assert.equal(gone.log.downloads.length, 2); } finally { gone.done(); }
});

test('a name taken while the book was coming gets the next number and the other file is not touched; a book that was once removed from the library can be downloaded again; the name of a host is cut to 80 letters; a failure after some bytes leaves no temporary file', async () => {
  const race = library(); race.state.raceName = 'Dune.pdf';
  try { const result = await race.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(result.name, 'Dune (2).pdf'); assert.equal(fs.readFileSync(path.join(result.folder, 'Dune.pdf'), 'utf8'), 'someone else'); assert.equal(fs.readdirSync(result.folder).sort().join(), 'Dune (2).pdf,Dune.pdf'); } finally { race.done(); }
  const removed = library(); const idOf = file => crypto.createHash('sha1').update(file.toLowerCase()).digest('hex').slice(0, 20); removed.state.excluded.add(idOf(removed.at('Downloaded from Library on HOST/Dune.pdf')));
  try { const result = await removed.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(removed.state.excluded.size, 0, 'it is wanted again'); assert.equal(removed.getCatalog().length, 1); } finally { removed.done(); }
  const long = library(); long.state.name = 'H'.repeat(200);
  try { const result = await long.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, true); assert.equal(path.basename(result.folder), ('Downloaded from ' + 'H'.repeat(200)).slice(0, 80)); } finally { long.done(); }
  const half = library(); half.state.failAfterWrite = new Error('The connection to the host was cut.');
  try { const result = await half.downloadHostBook('hdddddddddddddddddddd'); assert.equal(result.ok, false); assert.equal(fs.readdirSync(half.at('Downloaded from Library on HOST')).length, 0, 'the half book is not left in the library'); assert.equal(half.getCatalog().length, 0); } finally { half.done(); }
});

test('the window is told how far the download has come, at most a few times a second, and always at the end', () => {
  assert.ok(main.includes("let last = 0; const report = (received, total) => { const now = Date.now(); if (now - last < 400 && received !== total) return; last = now; try { event.sender.send('leaf:download-progress', { id: String(id), received, total }); } catch {} }; return downloadHostBook(String(id), report);"));
});

// ---------------------------------------------------------------------------------------------------- 2.0.1: the marked up copy of a streamed book
test('2.0.1: the marked up copy of a book read from the shared library is kept on this computer, in the folder of downloads, and stands in for the streamed book; nothing is sent to the host', async () => {
  const lib = library(), pdf = Buffer.from('%PDF-1.7\n' + 'x'.repeat(80));
  try {
    const kept = await lib.keepHostMarkedUpCopy('hdddddddddddddddddddd', pdf, '');
    assert.equal(kept.ok, true, JSON.stringify(kept)); assert.equal(kept.folder, lib.at('Downloaded from Library on HOST'), 'in the first library folder of this computer'); assert.equal(kept.name, 'Dune (with pen markings).pdf');
    assert.equal(fs.readdirSync(kept.folder).join(), 'Dune (with pen markings).pdf', 'no temporary file is left'); assert.ok(fs.readFileSync(path.join(kept.folder, kept.name)).equals(pdf), 'the bytes the reader wrote');
    assert.equal(lib.log.downloads.length, 0, 'the host\'s file is not fetched'); assert.deepEqual(lib.log.toldHost, [], 'and the host is told nothing');
    const [copy] = lib.getCatalog(); assert.equal(copy.id, kept.id); assert.deepEqual(copy.downloadedFrom, { id: 'dddddddddddddddddddd', name: 'Library on HOST', folder: '' }, 'it knows which book of the host it is');
    assert.equal(copy.title, 'Dune'); assert.equal(copy.author, 'Frank Herbert'); assert.deepEqual(copy.progress, { value: 0.25, page: 20, updatedAt: 5 }, 'the page the book was at'); assert.equal(copy.pageCount, 80);
    assert.equal(lib.hostBooksShown().length, 0, 'the streamed book is left out of the list while the copy is here'); assert.ok(lib.log.scans === 1 && lib.log.persisted >= 1);
    const second = await lib.keepHostMarkedUpCopy('hdddddddddddddddddddd', pdf, ''); assert.equal(second.ok, true); assert.equal(second.name, 'Dune (with pen markings 2).pdf', 'a second copy gets a number and the first is not touched');
    assert.ok(fs.readFileSync(path.join(kept.folder, kept.name)).equals(pdf));
  } finally { lib.done(); }
});

test('2.0.1: what cannot be kept says why and leaves nothing behind: not a PDF, a book that is not the host\'s, no library folder, a kind that has no markings; a turned picture is kept as a picture', async () => {
  const lib = library(), pdf = Buffer.from('%PDF-1.7\n' + 'x'.repeat(80));
  try {
    assert.deepEqual(await lib.keepHostMarkedUpCopy('hdddddddddddddddddddd', Buffer.from('<html>' + 'x'.repeat(80)), ''), { ok: false, status: 400, error: 'The markings did not arrive as a PDF.' });
    assert.equal((await lib.keepHostMarkedUpCopy('heeeeeeeeeeeeeeeeeeee', pdf, '')).status, 409, 'not a book of the connected host');
    assert.ok(!fs.existsSync(lib.at('Downloaded from Library on HOST')), 'nothing was written');
  } finally { lib.done(); }
  const bare = library({ roots: false });
  try { const answer = await bare.keepHostMarkedUpCopy('hdddddddddddddddddddd', pdf, ''); assert.equal(answer.ok, false); assert.match(answer.error, /Add a library folder first/); } finally { bare.done(); }
  const epub = library({ hostBooks: [{ id: 'hdddddddddddddddddddd', hostId: 'dddddddddddddddddddd', remote: true, title: 'Novel', filename: 'Novel.epub', format: 'EPUB' }] });
  try { assert.equal((await epub.keepHostMarkedUpCopy('hdddddddddddddddddddd', pdf, '')).error, 'Markings can only be saved for PDF books and pictures.'); } finally { epub.done(); }
  const picture = library({ hostBooks: [{ id: 'hdddddddddddddddddddd', hostId: 'dddddddddddddddddddd', remote: true, title: 'Map', filename: 'Map.bmp', format: 'BMP' }] });
  try {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(40)]);
    assert.equal((await picture.keepHostMarkedUpCopy('hdddddddddddddddddddd', png, 'jpg')).error, 'The turned picture did not arrive as a picture.', 'the bytes are not what the name says');
    const kept = await picture.keepHostMarkedUpCopy('hdddddddddddddddddddd', png, 'png'); assert.equal(kept.ok, true, JSON.stringify(kept)); assert.equal(kept.name, 'Map (with pen markings).png');
  } finally { picture.done(); }
});
