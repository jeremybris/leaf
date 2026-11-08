// Customization (1.9.14), main.cjs: the page with the colours in its head, the route that saves them (this computer only), the colour of the window, the way back (--default-colors).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), pkg = JSON.parse(read('../package.json')), indexHtml = read('../src/renderer/index.html'), openFilesTest = read('./open-files.test.mjs');
const store = require('../src/main/theme.cjs');

const PAGE = '<html><head><link rel="stylesheet" href="/a.css">\n</head><body></body></html>';
function world({ local = true, theme = store.sanitize(null), failWrite = false, html = PAGE } = {}) {
  const start = main.indexOf("  web.get(['/', '/index.html'], async (req, res, next) => {"), end = main.indexOf('  web.use(express.static(path.join(__dirname');
  assert.ok(start > 0 && end > start, 'the page route and the colours route stand in front of the files');
  const handlers = {}, state = { theme, written: [], painted: [] };
  const web = { get(url, fn) { handlers['GET ' + [].concat(url).join(' ')] = fn; }, put(url, fn) { handlers['PUT ' + url] = fn; } };
  const themeStore = { ...store, write: (folder, body) => { if (failWrite) throw new Error('disk full'); state.written.push([folder, body]); return store.sanitize(body); } };
  const fsp = { readFile: async file => { state.readFrom = file; if (html === null) throw new Error('missing'); return html; } };
  new Function('web', 'localRequest', 'themeStore', 'fsp', 'path', '__dirname', 'BrowserWindow', 'statePath', 'paintWindow', 'state', 'let theme = state.theme;\n' + main.slice(start, end) + '\nstate.read = () => theme;')(
    web, () => local, themeStore, fsp, path, 'X:\\app\\src\\main', { getAllWindows: () => [{ id: 1 }, { id: 2 }] }, path.join('C:', 'data', 'library.json'), win => state.painted.push(win.id), state);
  const res = () => ({ code: 200, headers: {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; }, set(name, value) { this.headers[name] = value; return this; }, type(value) { this.contentType = value; return this; }, send(body) { this.sent = body; return this; } });
  const page = async url => { const response = res(); let nextCalled = false; await handlers['GET / /index.html']({ url }, response, () => { nextCalled = true; }); return { response, nextCalled }; };
  const put = body => { const response = res(); handlers['PUT /api/settings/theme']({ body }, response); return response; };
  return { state, handlers, page, put };
}
const themed = store.sanitize({ colors: { bg: '#f4efe6' }, root: '--t-bg-10151b:#f4efe6;', engine: 2 });

test('the page: this computer is given it with the colours in its head (not cached); another computer, and this one when nothing was changed, is given the file as it is', async () => {
  let w = world({ theme: themed }); let r = await w.page('/');
  assert.equal(r.nextCalled, false); assert.equal(r.response.headers['Cache-Control'], 'no-store'); assert.equal(r.response.contentType, 'html'); assert.equal(r.response.sent, store.inject(PAGE, themed)); assert.match(r.response.sent, /<style id="leaf-theme">html:root\{--t-bg-10151b:#f4efe6;\}<\/style>/);
  assert.equal(w.state.readFrom, path.join('X:\\app\\src\\main', '../../dist/renderer/index.html'), 'the built page, next to the files that are served');
  w = world({ theme: themed, local: false }); r = await w.page('/'); assert.equal(r.nextCalled, true, 'another computer: the next handler (the file)'); assert.equal(r.response.sent, undefined);
  w = world(); r = await w.page('/'); assert.equal(r.nextCalled, true, 'nothing changed: the file, with its own cache headers'); assert.equal(r.response.sent, undefined);
  w = world({ theme: themed, html: null }); r = await w.page('/'); assert.equal(r.nextCalled, true, 'a page that cannot be read is left to the file handler to answer');
});

test('the route: this computer only; an object that says its colours is checked and saved in the data folder and answered, anything else is refused, colours that could not be saved are not taken; every library window gets the colour', () => {
  let w = world(); let res = w.put({ colors: { bg: '#f4efe6', evil: '#ff0000' }, root: '--t-bg-10151b:#f4efe6;}body{display:none', engine: 3 });
  assert.equal(res.code, 200); assert.deepEqual(res.body, { v: 1, engine: 0, colors: { bg: '#f4efe6' }, root: '', side: '' }); assert.deepEqual(w.state.read(), res.body); assert.equal(w.state.written.length, 1); assert.equal(w.state.written[0][0], path.join('C:', 'data'), 'beside library.json'); assert.deepEqual(w.state.painted, [1, 2]);
  res = w.put({ colors: {} }); assert.equal(res.code, 200); assert.deepEqual(w.state.read(), store.sanitize(null), 'Default Colors then Save: nothing changed');
  w = world({ theme: themed }); const before = w.state.read();
  for (const bad of [undefined, null, 'x', 5, [], {}, { root: 'x' }, { colors: null }, { colors: [] }, { colors: 'red' }, { colors: 5 }]) { res = w.put(bad); assert.equal(res.code, 400, JSON.stringify(bad)); }
  assert.equal(w.state.written.length, 0); assert.deepEqual(w.state.read(), before, 'nothing was written, nothing changed'); assert.deepEqual(w.state.painted, []);
  w = world({ theme: themed, failWrite: true }); res = w.put({ colors: { bg: '#010203' } }); assert.equal(res.code, 500); assert.match(res.body.error, /could not be saved: disk full/); assert.deepEqual(w.state.read(), themed, 'colours that could not be saved are not taken'); assert.deepEqual(w.state.painted, []);
  w = world({ local: false, theme: themed }); res = w.put({ colors: { bg: '#010203' } }); assert.equal(res.code, 403); assert.equal(w.state.written.length, 0); assert.deepEqual(w.state.read(), themed, 'another computer cannot change it');
  assert.ok(!w.handlers['GET /api/settings/theme'], 'and there is nothing to read: the page has the colours from its head');
});

test('wired in the app: required, read from the data folder before library.json, put back by --default-colors (first start and a second start), only this computer is told, not part of library.json', () => {
  assert.ok(main.includes("const themeStore = require('./theme.cjs');\nlet theme = themeStore.sanitize(null);"));
  const readAt = main.indexOf('themeStore.wantsDefaultColors(process.argv) ? resetTheme() : themeStore.read(path.dirname(statePath))');
  assert.ok(readAt > main.indexOf('= uiSettings.read(path.dirname(statePath))') && readAt < main.indexOf("JSON.parse(await fsp.readFile(statePath, 'utf8'))"), 'right after the other small file, before the library');
  assert.ok(main.indexOf('await startServer();') > readAt, 'the page route answers with colours the moment the server is listening');
  assert.match(main, /app\.on\('second-instance', \(_event, argv\) => \{ if \(themeStore\.wantsDefaultColors\(argv\)\) appStarted\.then\(putColorsBack\)/, 'Leaf was already running (put away in the tray, too)');
  const handle = main.slice(main.indexOf('async function handleSecondInstance('), main.indexOf('async function handleSecondInstance(') + 900); assert.ok(!/theme|Colors/.test(handle), 'handleSecondInstance is run by open-files.test.mjs with a fixed list of names: the colours have a listener of their own');
  assert.ok(openFilesTest.includes("'reloadIfGone', 'beginHostResume', code)"), 'that list');
  const persist = main.slice(main.indexOf('function persist('), main.indexOf('function rootFolderName(')); assert.ok(persist.length > 100 && !/theme/i.test(persist), 'library.json does not hold it');
  const reply = main.slice(main.indexOf('function libraryReply('), main.indexOf('function libraryReply(') + 4000); assert.ok(!/theme/i.test(reply), 'it is not in what every client is told about the library');
  assert.ok(pkg.build.files.includes('src/main/**/*'), 'the file of the module is packaged');
});

test('order in startServer: the colours body is read small before the general one; the page route comes before the files; the routes are outside the slices that cover-zoom.test.mjs and tray.test.mjs cut out and run', () => {
  const server = main.slice(main.indexOf('async function startServer()'));
  const small = server.indexOf("web.use('/api/settings/theme', express.json({ limit: '64kb' }));"), general = server.indexOf('web.use(express.json({ limit:'), pageRoute = server.indexOf("web.get(['/', '/index.html'],"), files = server.indexOf('web.use(express.static(path.join(__dirname');
  assert.ok(small > 0 && small < general, 'a body of more than 64 KB is refused before the general parser reads two megabytes'); assert.ok(pageRoute > 0 && pageRoute < files);
  const zoom = [main.indexOf("  web.get('/api/settings/cover-size'"), main.indexOf("  web.put('/api/settings/tray'")], tray = [zoom[1], main.indexOf("  web.post('/api/settings/cache-trash/empty'")];
  for (const marker of ["web.put('/api/settings/theme'", "web.get(['/', '/index.html']"]) { const at = main.indexOf(marker); assert.ok(at > 0 && !(at > zoom[0] && at < zoom[1]) && !(at > tray[0] && at < tray[1]), marker + ' is outside both slices'); }
  assert.ok(main.includes("web.use(express.static(path.join(__dirname, '../../dist/renderer'), { setHeaders"), 'reader-fonts.test.mjs pins the files line');
  assert.equal((indexHtml.match(/<\/head>/gi) || []).length, 1, 'the colours go in front of the one end of the head');
});

test('the window: it is made as before (the literal stays, createWindow is run by tests with a fixed list of names); the library windows get the saved colour a moment later, before their page has painted, and again when the colours are saved', () => {
  assert.ok(main.includes("minHeight: 620, backgroundColor: '#10151b', title: 'Leaf Book Library'"));
  const create = main.slice(main.indexOf('function createWindow()'), main.indexOf('// ---- Books that Windows asks Leaf to open')); assert.ok(!/themeStore|paintWindow|theme\b/.test(create));
  assert.match(main, /function paintWindow\(win\) \{ try \{ if \(appWindows\.has\(win\) && !win\.isDestroyed\(\)\) win\.setBackgroundColor\(themeStore\.windowBackground\(theme\)\); \} catch \{\} \}/, 'only a colour that passed the check goes to Electron (it makes any other white), only to the windows of the library');
  assert.match(main, /app\.on\('browser-window-created', \(_event, win\) => \{ setImmediate\(\(\) => paintWindow\(win\)\); \}\);/, 'a tick later, when createWindow has put the window in appWindows');
  assert.ok(!/did-start-loading/.test(main), 'open-files.test.mjs: did-start-loading also fires for a frame inside the page');
});
