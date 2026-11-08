import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { topMenus, overlayOptions, OVERLAY_HEIGHT, register } = require('../src/main/titlebar.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('the menus of the application menu that the strip shows: the visible ones with a submenu, by their place', () => {
  const menu = { items: [{ label: '&File', submenu: {} }, { label: 'Hidden', visible: false, submenu: {} }, { label: 'No menu below', submenu: null }, { label: 'Edit', submenu: {} }, { label: 'Help', visible: true, submenu: {} }] };
  assert.deepEqual(topMenus(menu), [{ index: 0, label: 'File' }, { index: 3, label: 'Edit' }, { index: 4, label: 'Help' }]);
  assert.deepEqual(topMenus(null), []); assert.deepEqual(topMenus({ items: [] }), []);
});

test('the overlay is told only real colours', () => {
  assert.deepEqual(overlayOptions({ color: '#080b0f', symbolColor: '#F1F3F1' }), { color: '#080b0f', symbolColor: '#F1F3F1', height: OVERLAY_HEIGHT });
  for (const bad of [null, {}, { color: 'red', symbolColor: '#ffffff' }, { color: '#fff', symbolColor: '#ffffff' }, { color: '#080b0f' }, { color: 'url(x)', symbolColor: '#000000' }]) assert.equal(overlayOptions(bad), null, JSON.stringify(bad));
});

test('the handlers: menus listed, a menu popped up under its button only for a Leaf window, colours applied', async () => {
  const handlers = new Map(), popups = [], overlays = [];
  const win = { isDestroyed: () => false, setTitleBarOverlay: options => overlays.push(options) };
  const entry = { label: 'Edit', submenu: { popup: options => popups.push(options) } };
  const Menu = { getApplicationMenu: () => ({ items: [{ label: 'File', submenu: {} }, entry] }) };
  register({ ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, Menu, BrowserWindow: { fromWebContents: sender => (sender === 'leaf' ? win : null) }, isAppWindow: item => item === win });
  assert.deepEqual(await handlers.get('leaf:menu-labels')(), [{ index: 0, label: 'File' }, { index: 1, label: 'Edit' }]);
  assert.equal(await handlers.get('leaf:menu-popup')({ sender: 'leaf' }, { index: 1, x: 40.4, y: 36 }), true); assert.deepEqual(popups, [{ window: win, x: 40, y: 36 }]);
  assert.equal(await handlers.get('leaf:menu-popup')({ sender: 'leaf' }, { index: 7, x: 0, y: 0 }), false, 'no such menu'); assert.equal(await handlers.get('leaf:menu-popup')({ sender: 'other' }, { index: 1, x: 0, y: 0 }), false, 'not a Leaf window');
  assert.equal(await handlers.get('leaf:title-bar-colors')({ sender: 'leaf' }, { color: '#112233', symbolColor: '#ffffff' }), true); assert.deepEqual(overlays, [{ color: '#112233', symbolColor: '#ffffff', height: OVERLAY_HEIGHT }]);
  assert.equal(await handlers.get('leaf:title-bar-colors')({ sender: 'leaf' }, { color: 'blue', symbolColor: '#ffffff' }), false); assert.equal(overlays.length, 1);
});

test('wired: a hidden title bar with the overlay in the colour of the sidebar, the strip in the page, the page below it, no raw colours in its style', () => {
  const main = read('../src/main/main.cjs'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), src = read('../src/renderer/src.js'), preload = read('../src/preload/preload.cjs');
  assert.ok(main.includes("titleBarStyle: 'hidden', titleBarOverlay: { color: '#080b0f', symbolColor: '#f1f3f1', height: 36 }") && main.includes("require('./titlebar.cjs').register({ ipcMain, Menu, BrowserWindow"), 'the window and the handlers');
  assert.ok(html.includes('<div class="titlebar" id="titlebar" hidden><nav class="titlebar-menu" id="titlebar-menu"') && src.includes("import { setupTitleBar } from './titlebar.js';") && src.includes('setupTitleBar();'), 'the strip and its set-up');
  for (const name of ['menuLabels', 'menuPopup', 'setTitleBarColors']) assert.ok(preload.includes(name + ':'), name);
  const start = css.indexOf('/* The title bar as part of the page'), end = css.indexOf('/* The ', start + 10), block = css.slice(start, end > 0 ? end : undefined); assert.ok(block.length > 300, 'the style is there'); assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(block.replace(/\/\*[\s\S]*?\*\//g, '')), 'the strip takes its colours from the page\'s tokens');
  for (const rule of ['body.has-titlebar .sidebar,body.has-titlebar .backdrop{top:var(--tb)}', 'body.has-titlebar{padding-top:var(--tb)}', 'html{scroll-padding-top:var(--tb)}']) assert.ok(block.includes(rule), rule);
  assert.ok(main.includes("require('./titlebar.cjs').watch(win);") && preload.includes('onTitleBarFullscreen'), 'a window in fullscreen tells the page');
  const script = read('../src/renderer/titlebar.js'); assert.ok(script.includes('onTitleBarFullscreen') && script.includes('navigator.windowControlsOverlay') && script.includes("'--tb'") && script.includes("'--tb-bg'") && script.includes('geometrychange'), 'it follows the overlay and the colours');
});
