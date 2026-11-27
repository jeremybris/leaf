// Run with: node --test
// The red x in the reader: directly right of the button that closes the book, the same button with a bold red x; it closes the application: exits it, or, with Minimize to Tray checked, puts the window away so that Leaf keeps running in the tray.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { withColors } from './theme-css.mjs';

const require = createRequire(import.meta.url);
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = withColors(read('../src/renderer/style.css')), reader = read('../src/renderer/reader.js'), preload = read('../src/preload/preload.cjs'), main = read('../src/main/main.cjs'), srcjs = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');

test('the exit button sits directly right of the close-book button, with the same look (same class, same x)', () => {
  const close = /<button class="reader-button" id="reader-close" title="Close Reader">([^<]*)<\/button>(<button[^>]*>)([^<]*)<\/button>/.exec(html);
  assert.ok(close, 'the exit button follows the close button immediately');
  assert.match(close[2], /class="reader-button reader-quit" id="reader-quit"/, 'a reader-button like the other, with its own class on top');
  assert.equal(close[3], close[1], 'the same x glyph');
  assert.match(close[2], /title="Exit Leaf"/); assert.match(close[2], /aria-label="Exit Application"/);
});

test('its x is bold (a stroke) and red, and nothing else is changed (no size, padding or border of its own)', () => {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*\.reader-quit[^{}]*)\{([^}]*)\}/g)].map(match => [match[1].trim(), match[2].trim()]);
  const own = rules.find(([selector]) => selector.startsWith('.reader-quit,')); assert.ok(own);
  assert.match(own[1], /-webkit-text-stroke:1\.2px currentColor/, 'bold: a stroke round the x, which does not change the size of the button'); assert.match(own[1], /color:#ff3b30/); assert.doesNotMatch(own[1], /font-weight/, 'a heavier font weight would make the button larger than the close button');
  const looks = rules.filter(([selector]) => !selector.includes('[hidden]')).map(([, body]) => body).join(';');
  assert.deepEqual([...looks.matchAll(/([a-z-]+):/g)].map(match => match[1]).filter((name, i, all) => all.indexOf(name) === i).sort(), ['-webkit-text-stroke', 'color'], 'only the stroke and the colour differ from the close button');
  assert.doesNotMatch(css, /#reader-close\s*\{/, 'the close button has no rule of its own that the exit button would miss');
});

test('the button closes the application: preload message, the app\'s handler (library window only; the tray rule decides between exiting and putting the window away), hidden where there is no app', () => {
  assert.match(preload, /quitApp: \(\) => ipcRenderer\.send\('leaf:quit-app'\)/);
  assert.match(main, /ipcMain\.on\('leaf:quit-app', quitFromReader\)/);
  const start = main.indexOf('function quitFromReader(event) {'), end = main.indexOf('\n}', start) + 2; assert.ok(start > 0);
  let quits = 0;
  const hidden = [], rule = [];
  const run = (windows, { enabled = false, quitting = false, ready = true, gone = [] } = {}) => new Function('BrowserWindow', 'appWindows', 'app', 'goneRenderers', 'trayModule', 'minimizeToTray', 'quitting', 'trayController', 'hideToTray', main.slice(start, end) + '\nreturn quitFromReader;')({ fromWebContents: contents => contents.win ?? null }, new Set(windows), { quit: () => { quits++; } }, new Set(gone), { shouldHideOnClose: args => { rule.push(args); return tray.shouldHideOnClose(args); } }, enabled, quitting, { ready: () => ready }, win => hidden.push(win));
  const tray = require('../src/main/tray.cjs');
  const library = {}, remote = {};
  run([library])({ sender: { win: library } }); assert.equal(quits, 1, 'the library window may exit the application'); assert.equal(hidden.length, 0, 'with the setting off nothing is put away');
  run([library])({ sender: { win: remote } }); run([library])({ sender: {} }); assert.equal(quits, 1, 'a window of a shared library, or no window, may not');
  run([library], { enabled: true })({ sender: { win: library } }); assert.equal(quits, 1, 'with Minimize to Tray checked the application is not ended'); assert.deepEqual(hidden, [library], 'the window is put away instead');
  run([library], { enabled: true })({ sender: { win: remote } }); run([library], { enabled: true })({ sender: {} }); assert.deepEqual(hidden, [library], 'a window of a shared library, or no window, still may not');
  run([library], { enabled: true, ready: false })({ sender: { win: library } }); assert.equal(quits, 2, 'without a tray icon there is no way back, so it exits'); assert.equal(hidden.length, 1);
  run([library], { enabled: true, gone: [library] })({ sender: { win: library } }); assert.equal(quits, 3, 'a window whose page has crashed exits (nothing to put away)'); assert.equal(hidden.length, 1);
  run([library], { enabled: true, quitting: true })({ sender: { win: library } }); assert.equal(quits, 4, 'while the program is already ending it ends'); assert.equal(hidden.length, 1);
  assert.deepEqual(rule[rule.length - 1], { enabled: true, quitting: true, trayReady: true }, 'the rule is asked with the setting, the quitting flag and the tray');
  assert.ok(reader.includes("if(window.leaf?.quitApp)$('reader-quit').onclick=()=>window.leaf.quitApp();else $('reader-quit').hidden=true;"));
  assert.ok(reader.indexOf("$('reader-close').onclick=requestCloseReader;") < reader.indexOf("$('reader-quit').onclick"));
});

test('the button says what it does: Exit Leaf, or, with Minimize to Tray checked, that it closes Leaf into the tray', () => {
  const start = srcjs.indexOf('function syncQuitButton(){'), end = srcjs.indexOf('\n', start); assert.ok(start > 0);
  const button = { title: '', attrs: {}, setAttribute(name, value) { this.attrs[name] = value; } }, state = { minimizeToTray: false };
  const sync = new Function('$', 'state', srcjs.slice(start, end) + '\nreturn syncQuitButton;')(id => id === 'reader-quit' ? button : null, state);
  sync(); assert.equal(button.title, 'Exit Leaf'); assert.equal(button.attrs['aria-label'], 'Exit Application');
  state.minimizeToTray = true; sync(); assert.match(button.title, /keeps running in the tray/); assert.match(button.attrs['aria-label'], /keeps running in the tray/);
  state.minimizeToTray = false; sync(); assert.equal(button.title, 'Exit Leaf', 'turning the setting off puts the plain words back');
  assert.ok(new Function('$', 'state', srcjs.slice(start, end) + '\nreturn syncQuitButton;')(() => null, state)() === undefined, 'no button, nothing to do');
  assert.equal((srcjs.match(/state\.minimizeToTray=!!(?:data|done)\.minimizeToTray;(?:syncQuitButton\(\);|\})?/g) || []).length, 3, 'the three places the page learns the setting');
  assert.equal((srcjs.match(/syncQuitButton\(\)/g) || []).length, 4, 'defined once, called after each of the three');
});

test('the README describes the button', () => {
  assert.match(readme, /- Exit button\. In the reader, directly right of the × that closes the book, a second × \(bold, red\) closes the whole application, as closing the window does \(it exits Leaf, or, with Minimize to Tray checked, puts the window away so that Leaf keeps running in the tray\)/);
});
