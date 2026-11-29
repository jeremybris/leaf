'use strict';
// Leaf on Android: Leaf's own program (src/main/main.cjs) runs inside the app, in the Node runtime that comes with it (nodejs-mobile). It was
// written for Electron, so this file stands in for the `electron` module: the parts that make sense on a phone are rebuilt (the window is the
// app's web view, the page's bridge goes over the local web server, the pickers for a folder or for files are drawn by the page), and the
// parts that do not (the tray, the menu bar, the window's size and place, the buttons of Windows) answer quietly that there is nothing to do.
//
// How the page and the program talk here (Electron's IPC is not there):
//   page -> program   POST /__leaf/invoke { channel, args }   -> what ipcMain.handle(channel) answers        (ipcRenderer.invoke)
//                     POST /__leaf/send   { channel, args }   -> ipcMain.on(channel) listeners               (ipcRenderer.send)
//   program -> page   GET  /__leaf/events (server-sent events) <- webContents.send(channel, ...args)          (ipcRenderer.on)
//   GET /__leaf/preload.js is src/preload/preload.cjs itself, wrapped so that its require('electron') is the page's side of the above: the page
//   gets the very same window.leaf as on Windows. Only this computer (127.0.0.1) is answered.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), { EventEmitter } = require('node:events');

const dataDir = process.env.LEAF_ANDROID_DATA || path.join(os.tmpdir(), 'leaf-android-data');
const sharedDir = process.env.LEAF_ANDROID_SHARED || os.homedir();          // where the pickers start: the phone's shared storage
const cacheDir = process.env.LEAF_ANDROID_CACHE || path.join(dataDir, 'cache');
const appRoot = path.join(__dirname, '..', '..');
const pkg = (() => { try { return JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')); } catch { return { version: '0.0.0' }; } })();
for (const dir of [dataDir, cacheDir]) { try { fs.mkdirSync(dir, { recursive: true }); } catch {} }
const log = (...args) => { try { console.log('[leaf-android]', ...args); } catch {} };

// Anything asked of a stand-in that is not written out below: a function that does nothing and answers undefined.
const quiet = (target, name) => new Proxy(target, { get(object, key) { if (key in object) return object[key]; if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') return undefined; return () => undefined; } });

// ---- the page's side: what the program sends, and what the page asks ----
const streams = new Set(), handlers = new Map(), listeners = new EventEmitter(), waiting = new Map();
let backlog = [];   // (what was sent before the page was listening: handed over when it connects)
function sendToPage(channel, args) {
  const line = 'data: ' + JSON.stringify({ channel, args: plain(args) }) + '\n\n';
  if (!streams.size) { if (backlog.length < 200) backlog.push(line); return; }
  for (const res of streams) { try { res.write(line); } catch {} }
}
// Asks the page for something only it can do (draw a picker, ask the app for fullscreen) and waits for its answer.
let nextAsk = 1;
function askPage(kind, detail, timeout = 0) {
  return new Promise(resolve => {
    const id = String(nextAsk++); waiting.set(id, resolve);
    if (timeout) setTimeout(() => { if (waiting.delete(id)) resolve(null); }, timeout).unref?.();
    sendToPage('__leaf-android', [{ id, kind, detail }]);
  });
}

class WebContents extends EventEmitter {
  constructor(win) { super(); this.win = win; this.url = ''; this.loading = false; this.setMaxListeners(50); }
  send(channel, ...args) { if (this.win.worker) return; sendToPage(channel, args); }
  isDestroyed() { return this.win.destroyed; }
  getURL() { return this.url; }
  isLoading() { return this.loading; }
  isLoadingMainFrame() { return this.loading; }
  getOSProcessId() { return process.pid; }
  setWindowOpenHandler() {}
  reloadIgnoringCache() { sendToPage('__leaf-android', [{ id: '', kind: 'reload' }]); }
  async executeJavaScript() { return undefined; }
  async printToPDF() { throw new Error('Printing to a PDF is not available on Android yet.'); }
  print(_options, done) { if (typeof done === 'function') done(false, 'Printing is not available on Android yet.'); }
  async getPrintersAsync() { return []; }
}
const windows = new Set();
let mainWindow = null;
class BrowserWindow extends EventEmitter {
  constructor(options = {}) {
    super(); this.setMaxListeners(60); this.destroyed = false; this.fullscreen = false; this.visible = options.show !== false; this.options = options;
    this.webContents = quiet(new WebContents(this), 'webContents'); windows.add(this);
    setImmediate(() => { try { app.emit('browser-window-created', {}, proxyOf(this)); } catch {} });
    return proxyOf(this);
  }
  loadURL(url) {
    this.webContents.url = String(url); this.worker = /[?&]worker=1/.test(String(url));
    if (!this.worker) { mainWindow = this; this.webContents.loading = true; try { fs.writeFileSync(path.join(dataDir, 'leaf-url.txt'), String(url)); } catch (error) { log('could not note the address', error.message); } log('page at ' + url); }
    return Promise.resolve();
  }
  loadFile() { return Promise.resolve(); }
  isDestroyed() { return this.destroyed; }
  destroy() { if (this.destroyed) return; this.destroyed = true; windows.delete(this); this.emit('closed'); }
  close() { this.destroy(); }
  isFullScreen() { return this.fullscreen; }
  setFullScreen(on) { on = Boolean(on); if (this.fullscreen === on) return; this.fullscreen = on; sendToPage('__leaf-android', [{ id: '', kind: 'fullscreen', detail: on }]); setImmediate(() => this.emit(on ? 'enter-full-screen' : 'leave-full-screen')); }
  isMinimized() { return false; } isMaximized() { return true; } isVisible() { return this.visible; } isResizable() { return false; } isMovable() { return false; } isMenuBarVisible() { return false; } isAlwaysOnTop() { return false; } isFocused() { return true; }
  show() { this.visible = true; } hide() { this.visible = false; }
  getBounds() { return { x: 0, y: 0, width: 1080, height: 1920 }; } getContentBounds() { return this.getBounds(); } getNormalBounds() { return this.getBounds(); }
  getMinimumSize() { return [0, 0]; } getSize() { return [1080, 1920]; } getContentSize() { return [1080, 1920]; }
  static getAllWindows() { return [...windows].map(proxyOf); }
  static getFocusedWindow() { return mainWindow ? proxyOf(mainWindow) : null; }
  static fromWebContents(contents) { for (const win of windows) if (win.webContents === contents || proxyOf(win).webContents === contents) return proxyOf(win); return mainWindow ? proxyOf(mainWindow) : null; }
}
const proxies = new WeakMap(), handedOut = new WeakSet();   // (a window is always handed out as the same stand-in, also when it is asked for through that stand-in)
function proxyOf(win) { if (handedOut.has(win)) return win; let proxy = proxies.get(win); if (!proxy) { proxy = quiet(win, 'window'); proxies.set(win, proxy); handedOut.add(proxy); } return proxy; }

// ---- the app ----
const app = quiet(Object.assign(new EventEmitter(), {
  isPackaged: true,
  commandLine: { appendSwitch() {}, hasSwitch: () => false, getSwitchValue: () => '' },
  getVersion: () => String(pkg.version),
  getName: () => 'Leaf Book Library',
  getAppPath: () => appRoot,
  getPath(name) {
    if (name === 'userData' || name === 'sessionData' || name === 'appData') return dataDir;
    if (name === 'temp') return cacheDir;
    if (name === 'logs') return path.join(dataDir, 'logs');
    if (name === 'downloads') return path.join(sharedDir, 'Download');
    if (name === 'documents') return path.join(sharedDir, 'Documents');
    return sharedDir;   // home, desktop, pictures…
  },
  setPath() {},
  whenReady: () => Promise.resolve(),
  isReady: () => true,
  requestSingleInstanceLock: () => true,
  getLoginItemSettings: () => ({ openAtLogin: false }),
  setLoginItemSettings() {},
  getGPUInfo: async () => ({ gpuDevice: [] }),
  getGPUFeatureStatus: () => ({}),
  quit() { sendToPage('__leaf-android', [{ id: '', kind: 'quit' }]); },
  exit() { sendToPage('__leaf-android', [{ id: '', kind: 'quit' }]); },
  relaunch() {},
}), 'app');
app.setMaxListeners(60);

// ---- what the page asks of the program ----
const ipcMain = { handle(channel, handler) { handlers.set(channel, handler); }, removeHandler(channel) { handlers.delete(channel); }, on(channel, listener) { listeners.on(channel, listener); return ipcMain; }, once(channel, listener) { listeners.once(channel, listener); return ipcMain; }, removeListener(channel, listener) { listeners.removeListener(channel, listener); return ipcMain; } };
const eventFor = () => { const win = mainWindow ? proxyOf(mainWindow) : null; return { sender: win ? win.webContents : quiet(new EventEmitter(), 'sender'), senderFrame: null, reply() {}, returnValue: undefined }; };

// ---- pickers: drawn by the page (android/node/page-bridge.js) from what /__leaf/list says is in a folder ----
const dialog = quiet({
  async showOpenDialog(first, second) {
    const options = (second || (first && !first.webContents ? first : {})) || {}, properties = options.properties || [];
    const answer = await askPage('pick', { title: options.title || '', folder: properties.includes('openDirectory'), many: properties.includes('multiSelections'), extensions: (options.filters || []).flatMap(filter => filter.extensions || []).filter(ext => ext && ext !== '*').map(ext => String(ext).toLowerCase()), start: options.defaultPath || sharedDir });
    const paths = Array.isArray(answer) ? answer.filter(item => typeof item === 'string' && path.isAbsolute(item)) : [];
    return { canceled: !paths.length, filePaths: paths };
  },
  async showSaveDialog() { return { canceled: true, filePath: undefined }; },
  async showMessageBox(first, second) { const options = second || first || {}; const answer = await askPage('message', { message: String(options.message || ''), detail: String(options.detail || ''), buttons: options.buttons || ['OK'] }); return { response: Number.isInteger(answer) ? answer : Number(options.cancelId) || 0, checkboxChecked: false }; },
  showErrorBox(title, content) { log('error box:', title, content); },
}, 'dialog');

// ---- the rest ----
const trashDir = path.join(dataDir, 'Trash');
const shell = quiet({
  async openPath() { return ''; },   // (a folder cannot be shown from here: Leaf says where the file is instead)
  showItemInFolder() {},
  async openExternal(url) { sendToPage('__leaf-android', [{ id: '', kind: 'open-external', detail: String(url) }]); },
  // Android has no Recycle Bin: the file is moved into Leaf's own Trash folder (in its data), never deleted outright.
  async trashItem(file) { await fs.promises.mkdir(trashDir, { recursive: true }); const target = path.join(trashDir, Date.now().toString(36) + '-' + path.basename(file)); try { await fs.promises.rename(file, target); } catch (error) { if (error.code !== 'EXDEV') throw error; await fs.promises.copyFile(file, target); await fs.promises.rm(file, { force: true }); } },
  beep() {},
}, 'shell');
let applicationMenu = null;
// (the menu bar of Windows: its template is kept, nothing shows it on a phone, and the page is told there is none so that it draws no strip for it)
// (whatever is asked of a menu or of one of its items answers with another such nothing: menu.getMenuItemById('x').enabled = false does no harm)
const nothing = () => new Proxy(function () {}, { get(_target, key) { if (key === 'items') return []; if (typeof key === 'symbol' || key === 'then' || key === 'toJSON') return undefined; return nothing(); }, set: () => true, apply: () => nothing() });
const Menu = quiet({ buildFromTemplate: () => nothing(), setApplicationMenu(menu) { applicationMenu = menu; }, getApplicationMenu: () => applicationMenu }, 'Menu');
class MenuItem { constructor(options) { Object.assign(this, options); } }
const safeStorage = { isEncryptionAvailable: () => false, encryptString: text => Buffer.from(String(text)), decryptString: buffer => Buffer.from(buffer).toString() };
const powerMonitor = quiet(new EventEmitter(), 'powerMonitor'); powerMonitor.getSystemIdleState = () => 'active';
const powerSaveBlocker = { start: () => 1, stop() {}, isStarted: () => false };
class Tray extends EventEmitter { constructor() { super(); throw new Error('There is no tray on Android.'); } }
const emptyImage = quiet({ isEmpty: () => true, toPNG: () => Buffer.alloc(0), toJPEG: () => Buffer.alloc(0), toDataURL: () => '', getSize: () => ({ width: 0, height: 0 }), resize() { return emptyImage; } }, 'image');
// (decoding and encoding a picture is asked of the phone, for the colorizer: native-service.cjs; without the app around, there is none)
const nativeService = require('./native-service.cjs');
const nativeImage = { createFromPath: () => emptyImage, createFromBuffer: buffer => (nativeService.available() ? nativeService.nativeImage.createFromBuffer(buffer) : emptyImage), createFromBitmap: (pixels, size) => (nativeService.available() ? nativeService.nativeImage.createFromBitmap(pixels, size) : emptyImage), createEmpty: () => emptyImage, createFromDataURL: () => emptyImage };
const clipboard = quiet({ readText: () => '', readHTML: () => '', readImage: () => emptyImage, writeText() {} }, 'clipboard');
const session = quiet({ fromPartition: () => quiet({ webRequest: quiet({}, 'webRequest'), setPermissionRequestHandler() {}, protocol: quiet({}, 'protocol') }, 'session'), defaultSession: quiet({ webRequest: quiet({}, 'webRequest') }, 'session') }, 'session');
const screen = quiet(Object.assign(new EventEmitter(), { getAllDisplays: () => [], getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0, width: 1080, height: 1920 }, workArea: { x: 0, y: 0, width: 1080, height: 1920 }, workAreaSize: { width: 1080, height: 1920 }, scaleFactor: 1 }), getDisplayMatching() { return this.getPrimaryDisplay(); }, getDisplayNearestPoint() { return this.getPrimaryDisplay(); }, dipToScreenRect: (_win, rect) => rect, screenToDipRect: (_win, rect) => rect }), 'screen');

// ---- the routes of the bridge, put in front of Leaf's own (express is handed out through wrapExpress) ----
const local = req => { const address = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); return address === '::1' || address.startsWith('127.'); };
const readBody = req => new Promise((resolve, reject) => { const chunks = []; let size = 0; req.on('data', chunk => { size += chunk.length; if (size > 64 * 1024 * 1024) { reject(new Error('too much')); req.destroy(); return; } chunks.push(chunk); }); req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (error) { reject(error); } }); req.on('error', reject); });
// What crosses the bridge is JSON. Bytes (a piece of a book's file, a picture) cross as { __leafBytes: base64 } and are bytes again on the other side,
// as they are over Electron's own bridge.
function pack(value, depth = 0) {
  if (value === undefined || value === null || depth > 12) return value === undefined ? null : value;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { __leafBytes: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') };
  if (value instanceof ArrayBuffer) return { __leafBytes: Buffer.from(value).toString('base64'), whole: true };
  if (ArrayBuffer.isView(value)) return { __leafBytes: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') };
  if (Array.isArray(value)) return value.map(item => pack(item, depth + 1));
  if (typeof value === 'object') { if (value instanceof Date) return value.toISOString(); if (value instanceof Map || value instanceof Set) return pack([...value], depth + 1); const out = {}; for (const key of Object.keys(value)) { const item = value[key]; if (typeof item !== 'function' && item !== undefined) out[key] = pack(item, depth + 1); } return out; }
  return typeof value === 'function' || typeof value === 'symbol' ? null : typeof value === 'bigint' ? Number(value) : value;
}
function unpack(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 12) return value;
  if (typeof value.__leafBytes === 'string') { const bytes = Buffer.from(value.__leafBytes, 'base64'); return value.whole ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  if (Array.isArray(value)) return value.map(item => unpack(item, depth + 1));
  for (const key of Object.keys(value)) value[key] = unpack(value[key], depth + 1);
  return value;
}
const plain = value => { try { return pack(value); } catch { return null; } };
function preloadScript() {
  const source = fs.readFileSync(path.join(appRoot, 'src', 'preload', 'preload.cjs'), 'utf8'), bridge = fs.readFileSync(path.join(__dirname, 'page-bridge.js'), 'utf8');
  return bridge + '\n;(function(require, module, exports, process){\n' + source + '\n})(window.__leafAndroid.require, { exports: {} }, {}, { platform: "android", versions: {}, env: {}, argv: [] });\n';
}
async function listFolder(dir) {
  const at = path.resolve(String(dir || sharedDir)), parent = path.dirname(at), entries = [];
  for (const entry of await fs.promises.readdir(at, { withFileTypes: true }).catch(() => [])) { if (entry.name.startsWith('.')) continue; let folder = entry.isDirectory(); if (entry.isSymbolicLink()) { try { folder = (await fs.promises.stat(path.join(at, entry.name))).isDirectory(); } catch { continue; } } entries.push({ name: entry.name, folder }); }
  entries.sort((a, b) => (a.folder === b.folder ? a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }) : a.folder ? -1 : 1));
  return { path: at, parent: parent !== at ? parent : '', home: sharedDir, entries: entries.slice(0, 5000) };
}
function bridgeRoutes(req, res, next) {
  if (!req.url.startsWith('/__leaf/')) { if (mainWindow && req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?') || req.url === '/index.html')) markLoading(); return next(); }
  if (!local(req)) { res.statusCode = 404; return res.end(); }
  const url = new URL(req.url, 'http://127.0.0.1'), json = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
  if (url.pathname === '/__leaf/preload.js') { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); try { return res.end(preloadScript()); } catch (error) { res.statusCode = 500; return res.end('console.error(' + JSON.stringify('Leaf bridge: ' + error.message) + ')'); } }
  if (url.pathname === '/__leaf/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.write(': leaf\n\n');
    streams.add(res); for (const line of backlog) res.write(line); backlog = [];
    const beat = setInterval(() => { try { res.write(': beat\n\n'); } catch {} }, 20000);
    req.on('close', () => { clearInterval(beat); streams.delete(res); });
    return;
  }
  if (url.pathname === '/__leaf/list') return listFolder(url.searchParams.get('dir')).then(body => json(200, body), error => json(500, { error: error.message }));
  if (req.method !== 'POST') return json(405, { error: 'Not allowed.' });
  readBody(req).then(async body => {
    if (url.pathname === '/__leaf/invoke') { const handler = handlers.get(String(body.channel)); if (!handler) return json(404, { error: 'No handler for ' + body.channel }); try { return json(200, { value: plain(await handler(eventFor(), ...(Array.isArray(body.args) ? unpack(body.args) : []))) }); } catch (error) { return json(200, { error: String(error?.message || error) }); } }
    if (url.pathname === '/__leaf/send') { try { listeners.emit(String(body.channel), eventFor(), ...(Array.isArray(body.args) ? unpack(body.args) : [])); } catch (error) { log('send', body.channel, error.message); } return json(200, { ok: true }); }
    if (url.pathname === '/__leaf/answer') { const resolve = waiting.get(String(body.id)); if (resolve) { waiting.delete(String(body.id)); resolve(body.value); } return json(200, { ok: true }); }
    if (url.pathname === '/__leaf/loaded') { if (mainWindow) { mainWindow.webContents.loading = false; setImmediate(() => { try { mainWindow.webContents.emit('did-finish-load'); mainWindow.emit('ready-to-show'); } catch {} }); } return json(200, { ok: true }); }
    if (url.pathname === '/__leaf/fullscreen') { if (mainWindow && mainWindow.fullscreen !== Boolean(body.on)) { mainWindow.fullscreen = Boolean(body.on); mainWindow.emit(body.on ? 'enter-full-screen' : 'leave-full-screen'); } return json(200, { ok: true }); }
    return json(404, { error: 'Not found.' });
  }).catch(error => json(400, { error: error.message }));
}
function markLoading() { if (mainWindow && !mainWindow.webContents.loading) { mainWindow.webContents.loading = true; } }
// index.html gets the bridge as its first script (Electron ran the preload before the page; here the page asks for it).
function withBridge(html) { return String(html).includes('/__leaf/preload.js') ? html : String(html).replace(/<head>/i, '<head><script src="/__leaf/preload.js"></script>'); }
function wrapExpress(real) {
  const made = (...args) => {
    const web = real(...args);
    web.use(bridgeRoutes);
    web.get(['/', '/index.html'], (req, res, next) => { if (!local(req)) return next(); fs.promises.readFile(path.join(appRoot, 'dist', 'renderer', 'index.html'), 'utf8').then(html => { req.leafHtml = withBridge(html); const send = res.send.bind(res); res.send = body => send(typeof body === 'string' && /<head>/i.test(body) ? withBridge(body) : body); const sendFile = res.sendFile.bind(res); void sendFile; next(); }, () => next()); });
    return web;
  };
  Object.setPrototypeOf(made, real); for (const key of Object.getOwnPropertyNames(real)) { if (!(key in Function.prototype) || key === 'static') { try { Object.defineProperty(made, key, Object.getOwnPropertyDescriptor(real, key)); } catch {} } }
  // (Leaf serves index.html from disk with express.static when no colours were chosen: that answer gets the bridge too)
  const realStatic = real.static;
  made.static = (root, options) => { const serve = realStatic(root, options); return (req, res, next) => { if (local(req) && req.method === 'GET' && (req.path === '/' || req.path === '/index.html') && req.leafHtml) { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); return res.end(req.leafHtml); } return serve(req, res, next); }; };
  return made;
}

module.exports = { pack, unpack, electron: { app, BrowserWindow, dialog, ipcMain, shell, Menu, MenuItem, safeStorage, powerMonitor, powerSaveBlocker, Tray, nativeImage, clipboard, session, screen, contextBridge: undefined, ipcRenderer: undefined }, wrapExpress, dataDir, sharedDir, sendToPage, askPage };
