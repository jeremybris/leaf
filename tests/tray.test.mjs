// Run with: node --test
// Settings > Minimize to Tray: the tray icon, the rule for a closing window, the tray controller, the setting's route and how main.cjs and the Settings page are wired to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { trayIconFile, trayIconPng, shouldHideOnClose, createTrayController } = require('../src/main/tray.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');

// ---------------------------------------------------------------------------------------------------- the icon
function decode(png) {
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a PNG');
  let at = 8, width = 0, height = 0; const idat = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at), type = png.subarray(at + 4, at + 8).toString('latin1'), data = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); assert.equal(data[8], 8); assert.equal(data[9], 6, 'RGBA'); }
    if (type === 'IDAT') idat.push(data);
    at += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = width * 4 + 1; assert.equal(raw.length, stride * height);
  const pixel = (x, y) => { assert.equal(raw[y * stride], 0, 'filter none'); const i = y * stride + 1 + x * 4; return [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]]; };
  return { width, height, pixel };
}

test('the tray icon is the app icon: a valid 64 px PNG of the round open-book picture (transparent corners, a purple circle, yellow pages), read from its file', () => {
  const { width, height, pixel } = decode(trayIconPng()); assert.deepEqual([width, height], [64, 64]);
  for (const [x, y] of [[0, 0], [63, 63], [0, 63], [63, 0], [2, 2]]) assert.equal(pixel(x, y)[3], 0, 'the corner (' + x + ',' + y + ') is transparent');
  const rim = pixel(6, 32); assert.equal(rim[3], 255); assert.ok(rim[2] > rim[1] + 50 && rim[0] < 120, 'a purple circle ' + rim);
  const page = pixel(40, 30); assert.equal(page[3], 255); assert.ok(page[0] > 200 && page[1] > 150 && page[2] < 150, 'a yellow page ' + page);
  assert.deepEqual(trayIconPng(), fs.readFileSync(trayIconFile), 'what the tray gets is the file'); assert.ok(trayIconFile.replace(/\\/g, '/').endsWith('/src/main/assets/tray-icon.png'));
  assert.doesNotMatch(read('../src/main/tray.cjs'), /iconPixels|makeIconPng|asterisk/, 'the old drawn mark is gone');
});

// ---------------------------------------------------------------------------------------------------- the rule
test('a closing window is put away only while the setting is on, Leaf is not quitting, and the tray icon really exists', () => {
  const rule = shouldHideOnClose;
  assert.equal(rule({ enabled: true, quitting: false, trayReady: true }), true);
  assert.equal(rule({ enabled: false, quitting: false, trayReady: true }), false, 'off: closing closes (the default)');
  assert.equal(rule({ enabled: true, quitting: true, trayReady: true }), false, 'quitting for real is never held back');
  assert.equal(rule({ enabled: true, quitting: false, trayReady: false }), false, 'no icon means no way back: the window just closes');
  for (const odd of [undefined, null, 'yes', 1]) assert.equal(rule({ enabled: odd, quitting: false, trayReady: true }), false, String(odd));
  assert.equal(rule({}), false);
});

// ---------------------------------------------------------------------------------------------------- the controller
function fakes({ failTray = false } = {}) {
  const log = [], handlers = {};
  class Tray { constructor(image) { if (failTray) throw new Error('no tray'); this.image = image; this.destroyed = false; log.push('new Tray'); } setToolTip(text) { this.tip = text; } setContextMenu(menu) { this.menu = menu; } on(name, fn) { handlers[name] = fn; } destroy() { this.destroyed = true; log.push('destroy'); } isDestroyed() { return this.destroyed; } }
  const Menu = { buildFromTemplate: template => ({ template }) }, nativeImage = { createFromBuffer: buffer => ({ buffer }) };
  return { log, handlers, Tray, Menu, nativeImage, last: () => null };
}

test('the tray controller makes the icon once, with a tooltip and a menu (Open, Quit), takes it away, and says when it cannot be made', () => {
  const f = fakes(), calls = []; let made = null; const Tray = class extends f.Tray { constructor(image) { super(image); made = this; } };
  const tray = createTrayController({ Tray, Menu: f.Menu, nativeImage: f.nativeImage, onOpen: () => calls.push('open'), onQuit: () => calls.push('quit') });
  assert.equal(tray.ready(), false); assert.equal(tray.show(), true); assert.equal(tray.ready(), true); assert.equal(tray.show(), true); assert.equal(f.log.filter(x => x === 'new Tray').length, 1, 'once');
  assert.equal(made.tip, 'Leaf Book Library'); assert.ok(Buffer.isBuffer(made.image.buffer) && made.image.buffer.length > 100 && made.image.buffer.equals(trayIconPng()), 'the app icon');
  assert.deepEqual(made.menu.template.map(item => item.label || item.type), ['Open Leaf Book Library', 'separator', 'Quit']);
  made.menu.template[0].click(); made.menu.template[2].click(); f.handlers.click(); f.handlers['double-click'](); assert.deepEqual(calls, ['open', 'quit', 'open', 'open']);
  tray.hide(); assert.equal(tray.ready(), false); assert.ok(made.destroyed); tray.hide(); assert.equal(f.log.filter(x => x === 'destroy').length, 1, 'taking it away twice does nothing');
  assert.equal(tray.show(), true); assert.equal(f.log.filter(x => x === 'new Tray').length, 2, 'it can be made again');
  const broken = fakes({ failTray: true }), warned = []; const none = createTrayController({ Tray: broken.Tray, Menu: broken.Menu, nativeImage: broken.nativeImage, onOpen() {}, onQuit() {}, log: (...a) => warned.push(a) });
  assert.equal(none.show(), false, 'reported, not thrown'); assert.equal(none.ready(), false); assert.equal(warned.length, 1);
  const lost = fakes(), complaints = []; const noFile = createTrayController({ Tray: lost.Tray, Menu: lost.Menu, nativeImage: lost.nativeImage, onOpen() {}, onQuit() {}, log: (...a) => complaints.push(a), iconPng: () => { throw new Error('ENOENT: no such file'); } });
  assert.equal(noFile.show(), false, 'an icon file that cannot be read is reported like a tray that cannot be made, not thrown'); assert.equal(noFile.ready(), false); assert.equal(complaints.length, 1); assert.equal(lost.log.length, 0, 'no tray was made without a picture');
});

// ---------------------------------------------------------------------------------------------------- the route
function route({ local = true } = {}) {
  const start = main.indexOf("  web.put('/api/settings/tray', (req, res) => {"), end = main.indexOf("  web.post('/api/settings/cache-trash/empty', async (_req, res) => {"); assert.ok(start > 0 && end > start);
  const state = { minimizeToTray: false, persisted: [], applied: 0, ready: true, failSave: false }; let handler;
  new Function('web', 'localRequest', 'persist', 'applyTray', 'trayController', 'state', 'let minimizeToTray = state.minimizeToTray;\n' + main.slice(start, end).replace("web.put('/api/settings/tray', ", 'handler = (') .replace(/\)\s*=>\s*\{/, ') => {') + '\nstate.get = () => minimizeToTray; state.handler = handler;')(
    { put() {} }, () => local, flag => { if (state.failSave) throw new Error('disk full'); state.persisted.push(flag); }, () => { state.applied++; }, { ready: () => state.ready }, state);
  const call = body => { const res = { code: 200, status(c) { this.code = c; return this; }, json(v) { this.body = v; return this; } }; state.handler({ body }, res); return res; };
  return { state, call };
}

test('the setting: a true/false from this computer only, kept with the library, the tray follows it, and a tray that cannot be made is reported', () => {
  const r = route(); assert.equal(r.state.get(), false, 'off by default');
  let res = r.call({ enabled: true }); assert.equal(res.code, 200); assert.deepEqual(res.body, { minimizeToTray: true, trayWorks: true }); assert.equal(r.state.get(), true); assert.deepEqual(r.state.persisted, [false], 'saved without counting as a library change'); assert.equal(r.state.applied, 1);
  res = r.call({ enabled: false }); assert.deepEqual(res.body, { minimizeToTray: false, trayWorks: true }); assert.equal(r.state.applied, 2);
  r.state.ready = false; res = r.call({ enabled: true }); assert.equal(res.body.trayWorks, false, 'turned on but no icon: the page says closing will still exit');
  for (const bad of [{ enabled: 'true' }, { enabled: 1 }, {}, null]) { const before = r.state.get(); res = r.call(bad); assert.equal(res.code, 400, JSON.stringify(bad)); assert.equal(r.state.get(), before); }
  r.state.ready = true; r.state.failSave = true; const before = r.state.get(), applied = r.state.applied; res = r.call({ enabled: !before });
  assert.equal(res.code, 500); assert.match(res.body.error, /could not be saved: disk full/); assert.equal(r.state.get(), before, 'a setting that could not be saved is not changed'); assert.equal(r.state.applied, applied, 'and the tray is left as it was');
  const other = route({ local: false }); res = other.call({ enabled: true }); assert.equal(res.code, 403); assert.equal(other.state.get(), false, 'another computer cannot change it');
});

// ---------------------------------------------------------------------------------------------------- wiring
test('wired in the app: off unless saved as true, saved and loaded, told to the page, a closing window is put away only through the rule, real quits are never held back', () => {
  assert.match(main, /minimizeToTray = false, useGpu = true, gpuInfo = null, autoColorize = true, libraryRevision/); assert.match(main, /minimizeToTray = saved\.minimizeToTray === true;/, 'anything but a saved true is off');
  assert.match(main, /openedFiles: \[\.\.\.looseBooks\.values\(\)\], lastReading, minimizeToTray, useGpu, autoColorize \}/); assert.match(main, /minimizeToTray: local \? minimizeToTray : false,/, 'other computers are told nothing');
  assert.match(main, /win\.on\('close', event => \{\s*if \(goneRenderers\.has\(win\) \|\| !trayModule\.shouldHideOnClose\(\{ enabled: minimizeToTray, quitting, trayReady: trayController\.ready\(\) \}\)\) return;[^\n]*\n\s*event\.preventDefault\(\); hideToTray\(win\);/);
  assert.match(main, /win\.on\('session-end', \(\) => \{ quitting = true; \}\);/, 'Windows shutting down is not held up');
  assert.match(main, /app\.on\('before-quit', \(\) => \{ quitting = true; trayController\.hide\(\);/, 'every way of quitting passes here first');
  assert.match(main, /createWindow\(\{ hidden: backgroundStart \}\);[^\n]*installApplicationMenu\(\); if \(!backgroundStart\) applyTray\(\);/, 'the icon is there from the start when the setting was on');
  assert.match(main, /function quitFromReader\(event\) \{\n\s*const win = [^\n]*\n\s*if \(!win \|\| !appWindows\.has\(win\)\) return;\n\s*if \(!goneRenderers\.has\(win\) && trayModule\.shouldHideOnClose\(\{ enabled: minimizeToTray, quitting, trayReady: trayController\.ready\(\) \}\)\) \{ hideToTray\(win\); return; \}\n\s*app\.quit\(\);/, 'the reader\'s red x is closing the window: through the same rule, and it exits when the setting is off');
  assert.match(main, /onOpen: \(\) => showFromTray\(\), onQuit: \(\) => app\.quit\(\)/);
  assert.match(main, /win\.webContents\.send\('leaf:fullscreen-changed', 'off'\);/, 'the page is told when the window stops being full screen');
  assert.match(main, /if \(trayModule\.shouldHideOnClose\(\{ enabled: minimizeToTray, quitting, trayReady: trayController\.ready\(\) \}\)\) \{ hiddenToTray\.add\(win\); win\.hide\(\); \}/, 'the rule is asked again after the wait');
  assert.match(main, /if \(away && hiddenToTray\.has\(away\)\) showFromTray\(\);[^\n]*\n\s*trayController\.hide\(\);/, 'turning the setting off brings a put-away window back before the icon goes');
  assert.match(main, /function reloadIfGone\(win\) \{ if \(!goneRenderers\.has\(win\)\) return; goneRenderers\.delete\(win\); openRequests\.ready\.delete\(win\.webContents\); win\.loadURL\(origin\)/, 'a crashed page is loaded again when the window is opened');
  assert.match(main, /function showFromTray\(\) \{\s*const win = libraryWindow\(\) \|\| createWindow\(\);\s*reloadIfGone\(win\);/, 'from the tray');
  assert.match(main, /const existing = libraryWindow\(\), win = existing \|\| createWindow\(\);\s*reloadIfGone\(win\);\s*if \(win\.isMinimized\(\)\) win\.restore\(\);\s*win\.show\(\); win\.focus\(\);/, 'and by starting Leaf again: before the window is shown');
  assert.match(main, /function showFromTray\(\) \{\s*const win = libraryWindow\(\) \|\| createWindow\(\);[^\n]*\n[^\n]*\n\s*if \(win\.isMinimized\(\)\) win\.restore\(\);\s*win\.show\(\); win\.focus\(\);/);
  assert.match(main, /controllerFor\(win, require\('electron'\)\.screen, \{ power: powerMonitor \}\)\.set\('off'\)/, 'a full screen or two-monitor window is put back first');
  assert.ok(main.indexOf("const trayModule = require('./tray.cjs')") < main.indexOf('function createWindow('), 'defined before the window is made');
});

test('wired in the Settings page: a checkbox "Minimize to Tray", unchecked unless the setting is on, saved with Save, and only a change of it asks for anything', () => {
  assert.match(html, /id="library-settings-backdrop"[\s\S]*<input type="checkbox" id="minimize-to-tray"><span>Minimize to Tray<\/span>[\s\S]*Off by default\.[\s\S]*id="library-settings-save"/, 'in the Settings dialog, before Save');
  assert.ok(!/id="minimize-to-tray"[^>]*checked/.test(html), 'not checked in the markup');
  assert.match(html, /id="help-minimize-to-tray" hidden>When this is checked, closing Leaf \(with the window's close button, Alt\+F4, or the red × in the reader\) does not end the program[^<]*File &gt; Quit|id="help-minimize-to-tray" hidden>When this is checked, closing Leaf \(with the window's close button, Alt\+F4, or the red × in the reader\) does not end the program[^<]*File > Quit/, 'the description says that the red × in the reader is covered too');
  assert.doesNotMatch(html, /The red × in the reader still exits Leaf/);
  assert.ok(src.includes("$('minimize-to-tray').checked=!!state.minimizeToTray;"), 'the box shows the setting when Settings opens');
  assert.ok(src.includes("const trayWanted=$('minimize-to-tray').checked,trayChanged=trayWanted!==!!state.minimizeToTray;") && src.includes("if(!trayChanged&&JSON.stringify(settingsDraftLibraryPaths)"), 'nothing to save when nothing changed');
  assert.ok(src.includes("request('/api/settings/tray',{method:'PUT',body:JSON.stringify({enabled:trayWanted})})") && src.includes("if(trayWanted&&!done.trayWorks){trayWarning='The system tray is not available on this computer, so closing the window will still exit Leaf.';toast(trayWarning);}"));
  assert.ok(src.includes("state.minimizeToTray=!!data.minimizeToTray;") && src.includes("minimizeToTray:false"), 'default off in the page state');
  assert.ok(src.includes("if(!settingsDraftChangesLibrary()){cancelLibrarySettings();return;}"), 'only the setting changed: the library is not rescanned');
  assert.ok(src.includes("toast('Library folders saved. Files remain on your computer.'+(trayWarning?' '+trayWarning:''))"), 'a tray that is not available is not hidden behind the folders toast');
});

test('the README describes Minimize to Tray', () => {
  assert.match(readme, /- Minimize to Tray\. /); assert.match(readme, /off by default/i); assert.match(readme, /closing Leaf \(the window's own close button, Alt\+F4, or the red × in the reader\) does not end the program/); assert.match(readme, /Leaf still really exits from File > Quit, the tray's Quit/); assert.doesNotMatch(readme, /really exits from the red/);
});
