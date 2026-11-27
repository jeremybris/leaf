// Run with: node --test
// Minimize to Tray and fullscreen: a book that was open in fullscreen (one monitor, or across two) when Leaf was put away in the tray (the red x in the reader, the window's close button, Alt+F4) comes back fullscreen when the
// window is shown again: across two monitors when two are connected, else fullscreen on one. The real code is cut out of main.cjs and reader.js and run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const trayModule = require('../src/main/tray.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), preload = read('../src/preload/preload.cjs'), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');

function cutFunction(source, name) {
  let start = source.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in the source');
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  let depth = 0, at = source.indexOf('{', start);
  for (; at < source.length; at++) { const ch = source[at]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break; }
  return source.slice(start, at + 1);
}

// ---------------------------------------------------------------------------------------------------- main: the page is told when the window goes away and when it comes back
const tellTraySource = main.match(/const tellTray = [^\n]*\n/)?.[0]; assert.ok(tellTraySource, 'main.cjs has tellTray');
const hidingSource = main.match(/const hidingToTray = new WeakSet\(\);[^\n]*\n/)?.[0]; assert.ok(hidingSource, 'main.cjs has hidingToTray');
const hideSource = cutFunction(main, 'hideToTray');
const hideFactory = new Function('controllerFor', 'require', 'powerMonitor', 'trayModule', 'minimizeToTray', 'quitting', 'trayController', 'hiddenToTray', tellTraySource + '\n' + hidingSource + hideSource + '\nreturn { hideToTray, tellTray };');
function fakeWindow(log) {
  const win = { destroyed: false, isDestroyed() { return this.destroyed; }, hide() { log.push('hide'); }, webContents: { destroyed: false, isDestroyed() { return this.destroyed; }, send: (channel, ...args) => log.push(['send', channel, ...args].join(' ')) } };
  return win;
}
function hider({ enabled = true, trayReady = true, onSet } = {}) {
  const log = [], win = fakeWindow(log), hiddenToTray = new WeakSet();
  const api = hideFactory(() => ({ set: async mode => { log.push('set ' + mode); if (onSet) onSet(win); } }), () => ({ screen: {} }), {}, trayModule, enabled, false, { ready: () => trayReady }, hiddenToTray);
  return { ...api, win, log, hiddenToTray };
}

test('putting the window away: the page is told first (it notes whether a book is open in fullscreen), then the window leaves fullscreen, the page is told it is off, and the window is hidden', async () => {
  const h = hider(); await h.hideToTray(h.win);
  assert.deepEqual(h.log, ['send leaf:tray-visibility hidden', 'set off', 'send leaf:fullscreen-changed off', 'hide']); assert.equal(h.hiddenToTray.has(h.win), true);
});
test('if the setting was turned off, or the tray icon is gone, while the window was being put back, it stays and the page is told to take its fullscreen back', async () => {
  for (const options of [{ enabled: false }, { trayReady: false }]) { const h = hider(options); await h.hideToTray(h.win); assert.deepEqual(h.log, ['send leaf:tray-visibility hidden', 'set off', 'send leaf:fullscreen-changed off', 'send leaf:tray-visibility shown']); assert.equal(h.hiddenToTray.has(h.win), false); }
});
test('a window that is gone, or a page that is gone, is not written to and does not crash', async () => {
  const gone = hider({ onSet: win => { win.destroyed = true; } }); await gone.hideToTray(gone.win); assert.deepEqual(gone.log, ['send leaf:tray-visibility hidden', 'set off']);
  const dead = hider(); dead.win.webContents.destroyed = true; await dead.hideToTray(dead.win); assert.deepEqual(dead.log, ['set off', 'hide']);
  const throwing = hider(); throwing.win.webContents.send = () => { throw new Error('page is gone'); }; await assert.doesNotReject(throwing.hideToTray(throwing.win));
});
test('shown again after being put away: the page is told once; a window that was never put away says nothing', () => {
  const line = main.match(/  win\.on\('show', \(\) => \{ if \(hiddenToTray\.delete\(win\)\) \{ tellTray\(win, 'shown'\); if \(!minimizeToTray\) applyTray\(\); \} \}\);/)?.[0]; assert.ok(line, 'createWindow tells the page when a put-away window is shown');
  assert.ok(main.indexOf('function createWindow(') > 0 && main.indexOf(line) > main.indexOf('function createWindow(') && main.indexOf(line) < main.indexOf('  win.loadURL(origin);\n  return win;'), 'in createWindow');
  const events = new EventEmitter(), told = [], hiddenToTray = new WeakSet(), win = events; win.on = events.on.bind(events);
  new Function('win', 'hiddenToTray', 'tellTray', 'minimizeToTray', 'applyTray', line)(win, hiddenToTray, (target, state) => told.push(state), true, () => { throw new Error('with Minimize to Tray on, the icon is left as it is'); });   // (1.9.87: with the setting off the icon that a start in the background made goes when the window shows: start-hidden.test.mjs)
  events.emit('show'); assert.deepEqual(told, [], 'shown without having been put away');
  hiddenToTray.add(win); events.emit('show'); assert.deepEqual(told, ['shown']); events.emit('show'); assert.deepEqual(told, ['shown'], 'once');
});
test('the preload hands the page what main tells it about the tray, on the channel main sends on, and can be unsubscribed', () => {
  const exposed = {}, ipc = new EventEmitter(); ipc.invoke = () => Promise.resolve();
  new Function('require', preload)(id => ({ contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } }, ipcRenderer: ipc }));
  const heard = [], off = exposed.leaf.onTrayVisibility(state => heard.push(state));
  for (const sent of ['hidden', 'shown', 'weird']) ipc.emit('leaf:tray-visibility', {}, sent);
  assert.deepEqual(heard, ['hidden', 'shown', 'shown']); off(); ipc.emit('leaf:tray-visibility', {}, 'hidden'); assert.equal(heard.length, 3, 'nothing after it is unsubscribed');
  assert.match(main, /send\('leaf:tray-visibility', state\)/);
});

// ---------------------------------------------------------------------------------------------------- the page: a book open in fullscreen goes fullscreen again when the window is shown
function between(text, from, to) { const start = text.indexOf(from), end = text.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return text.slice(start, end + to.length); }
const FULLSCREEN = between(reader, 'function currentFullscreenMode(){', "function toggleFullscreen(enabled){return setReaderFullscreen(enabled===undefined?'toggle':enabled?'single':'off');}");
const ENTER = cutFunction(reader, 'enterBookFullscreen');
const CHANGED = between(reader, 'if(window.leaf?.onFullscreenChanged)window.leaf.onFullscreenChanged(', 'syncFullscreenButtons();});');
const TRAY = reader.match(/let resumeFullscreenAfterTray=false;\nif\(window\.leaf\?\.onTrayVisibility\)[\s\S]*?\n\}\);/)?.[0]; assert.ok(TRAY, 'reader.js has the tray block');
const factory = new Function('$', 'toast', 'window', "let readerFullscreen=false,readerFullscreenSpan=false,fullscreenQueue=Promise.resolve(),fullscreenWanted='off',fullscreenPending=0,bookOpening=false;let rotatingBook=false,enteringBook=null;let hopping=false;function syncFullscreenButtonsStub(){}\n"
  + FULLSCREEN + '\n' + ENTER + '\n' + CHANGED + '\n' + TRAY + "\nreturn { setReaderFullscreen, enterBookFullscreen, setBookOpening: value => { bookOpening = value; }, state: () => ({ readerFullscreen, readerFullscreenSpan, fullscreenWanted, bookOpening }) };");

// A page with a reader (open or not), a window that can be stretched over two monitors (or not), and what main would send.
function makePage({ open = true, twoMonitors = true, delay = 0 } = {}) {
  const made = new Map(), toasts = [], calls = [], done = [], listeners = {}, shown = { open };
  const element = id => { if (!made.has(id)) { const classes = new Set(), item = { id, title: '', textContent: '', attrs: {}, setAttribute(name, value) { item.attrs[name] = value; }, classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name), add: name => classes.add(name), remove: name => classes.delete(name) } }; made.set(id, item); } return made.get(id); };
  element('reader-backdrop').classList.contains = name => name === 'open' && shown.open;
  const leaf = {
    setFullscreen: async mode => { calls.push(mode); if (delay) await new Promise(resolve => setTimeout(resolve, delay)); done.push(mode); if (mode === 'span') return twoMonitors ? { ok: true, mode: 'span' } : { ok: false, mode: 'off', reason: 'one-display', message: 'Fewer than 2 monitors detected' }; return { ok: true, mode }; },
    onFullscreenChanged: callback => { listeners.fullscreen = callback; }, onTrayVisibility: callback => { listeners.tray = callback; },
  };
  const api = factory(element, message => toasts.push(message), { leaf });
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
  return { ...api, calls, done, toasts, shown, settle, hidden: () => listeners.tray('hidden'), back: () => listeners.tray('shown'), told: mode => listeners.fullscreen(mode) };
}
// What happens in the app when the red x is pressed in fullscreen: the page is told 'hidden', then the window is made a normal one and the page is told 'off'; later the window is shown.
async function putAway(p) { p.hidden(); p.told('off'); await p.settle(); }

test('a book that was open across two monitors comes back across two monitors', async () => {
  const p = makePage(); await p.setReaderFullscreen('span', true); assert.equal(p.state().readerFullscreenSpan, true);
  await putAway(p); assert.equal(p.state().fullscreenWanted, 'off'); p.calls.length = 0;
  p.back(); await p.settle(); assert.deepEqual(p.calls, ['span']); assert.equal(p.state().readerFullscreenSpan, true); assert.deepEqual(p.toasts, []);
});
test('a book that was open in fullscreen on one monitor comes back across two monitors when two are connected now', async () => {
  const p = makePage(); await p.setReaderFullscreen('single', true); await putAway(p); p.calls.length = 0;
  p.back(); await p.settle(); assert.deepEqual(p.calls, ['span']); assert.equal(p.state().readerFullscreenSpan, true);
});
test('with no second monitor (it was never there, or was unplugged while Leaf was away) the book comes back fullscreen on the one monitor, with no message', async () => {
  const p = makePage({ twoMonitors: false }); await p.setReaderFullscreen('single', true); await putAway(p); p.calls.length = 0;
  p.back(); await p.settle(); assert.deepEqual(p.calls, ['span', 'single']); assert.deepEqual([p.state().readerFullscreen, p.state().readerFullscreenSpan], [true, false]); assert.deepEqual(p.toasts, [], 'no "fewer than 2 monitors" pop-up');
});
test('a book that was not fullscreen when Leaf was put away comes back as it was (a normal window)', async () => {
  const p = makePage(); assert.equal(p.state().fullscreenWanted, 'off'); await putAway(p); p.back(); await p.settle(); assert.deepEqual(p.calls, []);
  const left = makePage(); await left.setReaderFullscreen('span', true); left.told('off'); await left.settle(); await putAway(left); left.calls.length = 0; left.back(); await left.settle(); assert.deepEqual(left.calls, [], 'Esc had left fullscreen before the red x: it stays left');
});
test('with no book open nothing is made fullscreen when the window is shown, and neither when the book is closed or still opening in the meantime', async () => {
  const library = makePage({ open: false }); await putAway(library); library.back(); await library.settle(); assert.deepEqual(library.calls, []);
  const closed = makePage(); await closed.setReaderFullscreen('span', true); await putAway(closed); closed.calls.length = 0; closed.shown.open = false; closed.back(); await closed.settle(); assert.deepEqual(closed.calls, [], 'the book was closed while the window was away');
  const opening = makePage(); await opening.setReaderFullscreen('span', true); await putAway(opening); opening.calls.length = 0; opening.setBookOpening(true); opening.back(); await opening.settle(); assert.deepEqual(opening.calls, [], 'a book that is being opened makes its own fullscreen');
});
test('a window shown without having been put away by the page\'s knowledge, or shown twice, does nothing more', async () => {
  const p = makePage(); await p.setReaderFullscreen('span', true); p.back(); await p.settle(); assert.deepEqual(p.calls, ['span'], 'only the one that opened the book: no "hidden" came first');
  await putAway(p); p.calls.length = 0; p.back(); await p.settle(); assert.deepEqual(p.calls, ['span']); p.back(); await p.settle(); assert.deepEqual(p.calls, ['span'], 'the wish is used up once');
  await p.setReaderFullscreen('off', true); p.calls.length = 0; p.back(); await p.settle(); assert.deepEqual(p.calls, [], 'the person left fullscreen (Esc) after it came back: a later "shown" does not take them back in');
});
test('put away again and shown again: each time it comes back fullscreen', async () => {
  const p = makePage({ twoMonitors: false }); await p.setReaderFullscreen('single', true);
  for (let round = 0; round < 3; round++) { await putAway(p); p.calls.length = 0; p.back(); await p.settle(); assert.deepEqual(p.calls, ['span', 'single'], 'round ' + round); }
});

test('a second "hidden" (a second close while the first is under way, after the window already left fullscreen) does not take the wish away', async () => {
  const p = makePage({ twoMonitors: false }); await p.setReaderFullscreen('single', true);
  p.hidden(); p.told('off'); p.hidden(); p.told('off'); await p.settle(); p.calls.length = 0;
  p.back(); await p.settle(); assert.deepEqual(p.calls, ['span', 'single'], 'hidden, off, hidden, off, shown: it still comes back fullscreen');
});
test('a window put away while its book is still opening (the fullscreen change is on its way, the reader is not open yet) still comes back fullscreen once the book is open', async () => {
  const p = makePage({ open: false }); p.setBookOpening(true); await p.setReaderFullscreen('span', true);
  p.hidden(); p.told('off'); await p.settle();
  p.setBookOpening(false); p.shown.open = true; p.calls.length = 0;   // the book finished opening, in the window that is away
  p.back(); await p.settle(); assert.deepEqual(p.calls, ['span']);
  const still = makePage({ open: false }); still.setBookOpening(true); await still.setReaderFullscreen('span', true); await putAway(still); still.calls.length = 0; still.back(); await still.settle(); assert.deepEqual(still.calls, [], 'shown while the book is still opening: it makes its own fullscreen');
});
test('a book opened from Explorer at the moment the window is shown waits for the window to be fullscreen before it loads (the book is laid out at its final size)', async () => {
  for (const twoMonitors of [true, false]) {
    const p = makePage({ twoMonitors, delay: 40 }); await p.setReaderFullscreen('single', true); await putAway(p); p.calls.length = 0; p.done.length = 0;
    p.back();                                       // main shows the window: the page starts to make it fullscreen
    await p.enterBookFullscreen();                  // the new book's own openReader, a moment later
    assert.deepEqual(p.done, twoMonitors ? ['span'] : ['span', 'single'], 'the book started loading only after the window had reached its fullscreen (' + (twoMonitors ? 'two monitors' : 'one') + ')');
    assert.deepEqual(p.calls, twoMonitors ? ['span'] : ['span', 'single'], 'and the window was asked once, not twice'); assert.equal(p.state().readerFullscreen, true);
  }
});
test('a book that is opened while the window is fullscreen already waits for any change still on its way, and does nothing more', async () => {
  const p = makePage({ delay: 30 }); const change = p.setReaderFullscreen('single', true); await p.enterBookFullscreen(); assert.deepEqual(p.done, ['single'], 'it waited'); await change; assert.deepEqual(p.calls, ['single']);
  await p.enterBookFullscreen(); assert.deepEqual(p.calls, ['single'], 'fullscreen already: nothing is asked');
});

test('hideToTray is not run twice at once, and not for a window that is away already', async () => {
  const h = hider(); await Promise.all([h.hideToTray(h.win), h.hideToTray(h.win), h.hideToTray(h.win)]);
  assert.deepEqual(h.log, ['send leaf:tray-visibility hidden', 'set off', 'send leaf:fullscreen-changed off', 'hide'], 'one put-away for three close requests'); assert.equal(h.hiddenToTray.has(h.win), true);
  await h.hideToTray(h.win); assert.equal(h.log.length, 4, 'a close request to a window that is away does nothing');
  h.hiddenToTray.delete(h.win); h.log.length = 0; await h.hideToTray(h.win); assert.equal(h.log.at(-1), 'hide', 'once it was shown again it can be put away again');
  const failing = hider({ onSet: () => { throw new Error('boom'); } }); await failing.hideToTray(failing.win); await failing.hideToTray(failing.win);
  assert.equal(failing.log.filter(line => line === 'hide').length, 1, 'a failed change does not stop it for good (the guard is released), and a window that is away is left alone');
  const gone = hider({ onSet: win => { win.destroyed = true; } }); await gone.hideToTray(gone.win); gone.win.destroyed = false; await gone.hideToTray(gone.win); assert.equal(gone.log.filter(line => line === 'set off').length, 2, 'the guard is released also when the window is destroyed');
});

test('a window whose page crashed while it was away is loaded again whichever way it is brought back; a book that is asked for waits for the new page', () => {
  const source = cutFunction(main, 'reloadIfGone');
  const make = () => { const goneRenderers = new WeakSet(), ready = new WeakSet(), loaded = [], contents = {}, win = { webContents: contents, loadURL: url => { loaded.push(url); return Promise.resolve(); } }; const reload = new Function('goneRenderers', 'openRequests', 'origin', source + '\nreturn reloadIfGone;')(goneRenderers, { ready }, 'http://127.0.0.1:47391'); return { goneRenderers, ready, loaded, contents, win, reload }; };
  const crashed = make(); crashed.goneRenderers.add(crashed.win); crashed.ready.add(crashed.contents); crashed.reload(crashed.win);
  assert.deepEqual(crashed.loaded, ['http://127.0.0.1:47391']); assert.equal(crashed.goneRenderers.has(crashed.win), false); assert.equal(crashed.ready.has(crashed.contents), false, 'the dead page is no longer "ready" for a book: the request waits for the page that loads now');
  const fine = make(); fine.ready.add(fine.contents); fine.reload(fine.win); assert.deepEqual(fine.loaded, [], 'a page that did not crash is left alone'); assert.equal(fine.ready.has(fine.contents), true);
  const failing = make(); failing.goneRenderers.add(failing.win); failing.win.loadURL = () => Promise.reject(new Error('no')); assert.doesNotThrow(() => failing.reload(failing.win));
});

test('the wiring: the red x and the window\'s close both go through hideToTray, which tells the page; the Settings description and the README say it', () => {
  assert.match(main, /function quitFromReader\(event\) \{[\s\S]*?hideToTray\(win\); return;/); assert.match(main, /event\.preventDefault\(\); hideToTray\(win\);/);
  assert.match(html, /id="help-minimize-to-tray" hidden>When this is checked[^<]*Click the icon to open Leaf again, or right-click it and choose Quit\. A book that was open in fullscreen comes back in fullscreen: across two monitors when two are connected, otherwise on one\./, 'the description, behind the "?" beside the setting since 1.8.40');
  assert.match(readme, /A book that was open in fullscreen, or stretched over two monitors, when Leaf was put away comes back that way when the window is shown: across two monitors when two are connected, otherwise fullscreen on one/);
  assert.doesNotMatch(readme, /comes back as a normal window, and a window whose page crashed/, 'the old sentence is gone');
});
