// 2.0.1: fullscreen across two monitors has no title strip and no window buttons, like fullscreen on one monitor.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const titlebar = require('../src/main/titlebar.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

function fakeWindow() {
  const sent = [], overlays = [], listeners = {}, edges = [];
  const win = { destroyed: false, fullscreen: false, isDestroyed: () => win.destroyed, isFullScreen: () => win.fullscreen, setTitleBarOverlay: options => overlays.push(options), setAccentColor: color => edges.push(color), on: (name, fn) => { listeners[name] = fn; },
    webContents: { isDestroyed: () => false, send: (channel, value) => sent.push([channel, value]) } };
  return { win, sent, overlays, listeners, edges };
}
function registered(win) {
  const handlers = {};
  titlebar.register({ ipcMain: { handle: (name, fn) => { handlers[name] = fn; } }, Menu: { getApplicationMenu: () => null }, BrowserWindow: { fromWebContents: () => win }, isAppWindow: () => true });
  return handlers;
}

test('a window that spans two monitors: the page is told to take its strip away, the window buttons are unseen, and both come back when the span ends', () => {
  const { win, sent, overlays } = fakeWindow(), handlers = registered(win), event = { sender: win.webContents };
  assert.equal(handlers['leaf:title-bar-fullscreen'](event), false, 'an ordinary window has its strip');
  assert.equal(handlers['leaf:title-bar-colors'](event, { color: '#112233', symbolColor: '#ddeeff' }), true); assert.deepEqual(overlays.pop(), { color: '#112233', symbolColor: '#ddeeff', height: titlebar.OVERLAY_HEIGHT });
  assert.equal(titlebar.setSpanning(win, true), true);
  assert.deepEqual(sent.pop(), ['leaf:title-bar-fullscreen', true]); assert.deepEqual(overlays.pop(), titlebar.HIDDEN_OVERLAY); assert.deepEqual(titlebar.HIDDEN_OVERLAY, { color: '#00000000', symbolColor: '#00000000', height: 1 });
  assert.equal(handlers['leaf:title-bar-fullscreen'](event), true, 'a page that is loaded again while the window spans has no strip either');
  assert.equal(titlebar.setSpanning(win, true), false, 'said once'); assert.equal(sent.length, 0);
  assert.equal(handlers['leaf:title-bar-colors'](event, { color: '#445566', symbolColor: '#ffffff' }), true); assert.equal(overlays.length, 0, 'colours chosen while it spans are kept, not shown');
  assert.equal(titlebar.setSpanning(win, false), true);
  assert.deepEqual(sent.pop(), ['leaf:title-bar-fullscreen', false]); assert.deepEqual(overlays.pop(), { color: '#445566', symbolColor: '#ffffff', height: titlebar.OVERLAY_HEIGHT }, 'the buttons come back in the colours last asked for');
  assert.equal(handlers['leaf:title-bar-fullscreen'](event), false);
});

test('the window\'s own fullscreen and a span do not undo each other; a window that never chose colours gets the default buttons back; a closed window is left alone', () => {
  const { win, sent, overlays, listeners } = fakeWindow(); titlebar.watch(win);
  titlebar.setSpanning(win, true); sent.length = 0;
  listeners['leave-full-screen'](); assert.deepEqual(sent.pop(), ['leaf:title-bar-fullscreen', true], 'leaving the window\'s own fullscreen into a span keeps the strip away');
  win.fullscreen = true; titlebar.setSpanning(win, false); assert.deepEqual(sent.pop(), ['leaf:title-bar-fullscreen', true], 'a span that became the window\'s own fullscreen: still no strip');
  assert.deepEqual(overlays.pop(), { color: '#080b0f', symbolColor: '#f1f3f1', height: titlebar.OVERLAY_HEIGHT });
  win.fullscreen = false; listeners['leave-full-screen'](); assert.deepEqual(sent.pop(), ['leaf:title-bar-fullscreen', false]);
  listeners['enter-full-screen'](); assert.deepEqual(sent.pop(), ['leaf:title-bar-fullscreen', true]);
  const closed = fakeWindow(); closed.win.destroyed = true; assert.equal(titlebar.setSpanning(closed.win, true), false); assert.equal(closed.overlays.length, 0);
  assert.equal(titlebar.setSpanning(null, true), false);
});

test('wired: the fullscreen controller says what the window is at every beginning and end of a span, and the app passes it on to the title bar', () => {
  const span = read('../src/main/window-span.cjs'), main = read('../src/main/main.cjs');
  assert.ok(span.includes("const noteMode = mode => { try { if (alive() && onMode) onMode(win, mode || modeNow()); } catch {} };") && span.includes("else if (options && typeof options.onMode === 'function') controller.setOnMode(options.onMode);"), 'a controller that was made without the note gets it at the next call that has one');
  assert.ok(span.includes('  function tellLayout() {\n    noteMode();') && span.includes('noteMode(answer.mode); return answer; })') && span.includes("mode || modeNow()); } catch {} noteMode(mode); };"));
  assert.ok(main.includes("function spanTitleBar(win, mode) { let edge = ''; try { edge = themeStore.windowBackground(theme); } catch {} try { require('./titlebar.cjs').setSpanning(win, mode === 'span', edge); } catch {} }"));
  assert.ok(main.includes("{ power: require('electron').powerMonitor }).setOnMode(spanTitleBar);\n  return controllerFor(target,"), 'every request for fullscreen gives the controller the note first');
});

test('2.0.2: the line Windows draws round the window takes the colour behind the book while the window spans two monitors, and follows the settings of the computer again afterwards', () => {
  const a = fakeWindow(); titlebar.setSpanning(a.win, true, '#f4f1ea'); assert.deepEqual(a.edges, ['#f4f1ea'], 'the background that was chosen in Customization');
  titlebar.setSpanning(a.win, true, '#000000'); assert.equal(a.edges.length, 1, 'said once');
  titlebar.setSpanning(a.win, false); assert.deepEqual(a.edges, ['#f4f1ea', null], 'null: as the computer has it');
  const b = fakeWindow(); titlebar.setSpanning(b.win, true); assert.deepEqual(b.edges, [titlebar.SPAN_EDGE]); assert.equal(titlebar.SPAN_EDGE, '#10151b', 'the background of Leaf when nothing was chosen');
  const c = fakeWindow(); titlebar.setSpanning(c.win, true, 'red; }'); assert.deepEqual(c.edges, [titlebar.SPAN_EDGE], 'only a colour is passed on');
  const old = fakeWindow(); delete old.win.setAccentColor; assert.equal(titlebar.setSpanning(old.win, true, '#112233'), true, 'a window that cannot colour its line is spanned all the same'); assert.deepEqual(old.sent.pop(), ['leaf:title-bar-fullscreen', true]);
});
