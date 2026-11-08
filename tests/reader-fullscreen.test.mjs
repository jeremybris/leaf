// Run with: node --test
// The page side of the two fullscreen buttons: the real code of reader.js (cut out of the source text) run against a stand-in window.leaf, plus the preload bridge.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const preload = fs.readFileSync(new URL('../src/preload/preload.cjs', import.meta.url), 'utf8');
const windowSpan = fs.readFileSync(new URL('../src/main/window-span.cjs', import.meta.url), 'utf8');

function between(text, from, to, inclusive = true) {
  const start = text.indexOf(from), end = text.indexOf(to, start);
  assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from);
  return inclusive ? text.slice(start, end + to.length) : text.slice(start + from.length, end);
}
const BLOCK = between(reader, 'function currentFullscreenMode(){', "function toggleFullscreen(enabled){return setReaderFullscreen(enabled===undefined?'toggle':enabled?'single':'off');}");
const HANDLER = between(reader, 'window.leaf.onFullscreenChanged(', ");$('viewer').addEventListener('dblclick'", false);

// A page with the real fullscreen functions, stand-in elements, a stand-in toast and the given window.leaf.
function page({ leaf, open = true } = {}) {
  const made = new Map(), toasts = [], shown = { open };
  const element = id => {
    if (!made.has(id)) {
      const classes = new Set();
      const item = { id, title: '', textContent: '', attrs: {}, setAttribute(name, value) { item.attrs[name] = value; }, classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) } };
      made.set(id, item);
    }
    return made.get(id);
  };
  element('reader-backdrop').classList.contains = name => name === 'open' && shown.open;
  const factory = new Function('$', 'toast', 'window', `let readerFullscreen=false,readerFullscreenSpan=false,fullscreenQueue=Promise.resolve(),fullscreenWanted='off',fullscreenPending=0,bookOpening=false;
${BLOCK}
const onChanged=${HANDLER};
return {setReaderFullscreen,toggleFullscreen,onChanged,get:()=>({readerFullscreen,readerFullscreenSpan,fullscreenWanted,fullscreenPending,queue:fullscreenQueue})};`);
  const api = factory(element, message => toasts.push(message), { leaf });
  return { ...api, element, toasts, shown, one: element('reader-fullscreen'), two: element('reader-fullscreen-2'), reader: element('reader') };
}
const leafWith = (answer = mode => ({ ok: true, mode }), delay = 0) => {
  const calls = [];
  return { calls, setFullscreen: async mode => { calls.push(mode); if (delay) await new Promise(resolve => setTimeout(resolve, delay)); return answer(mode); } };
};

test('the "2" button turns the span on, then off; its title, pressed state and the page\'s class follow', async () => {
  const leaf = leafWith(), p = page({ leaf });
  await p.setReaderFullscreen('toggle-span');
  assert.deepEqual(leaf.calls, ['span']);
  assert.deepEqual([p.two.title, p.two.attrs['aria-pressed'], p.one.attrs['aria-pressed'], p.one.title, p.reader.classList.contains('fullscreen-mode')], ['Exit fullscreen', 'true', 'false', 'Fullscreen on one monitor', true]);
  await p.setReaderFullscreen('toggle-span');
  assert.deepEqual(leaf.calls, ['span', 'off']);
  assert.deepEqual([p.two.title, p.two.attrs['aria-pressed'], p.one.title, p.reader.classList.contains('fullscreen-mode')], ['Fullscreen across 2 monitors', 'false', 'Enter fullscreen', false]);
  assert.equal(p.two.attrs['aria-label'], undefined, 'its accessible name is the constant one from the page, not rewritten with its state');
});

test('the Fullscreen button turns one-monitor fullscreen on and off; while spanning it moves over to one monitor', async () => {
  const leaf = leafWith(), p = page({ leaf });
  await p.setReaderFullscreen('toggle-single'); await p.setReaderFullscreen('toggle-single');
  assert.deepEqual(leaf.calls, ['single', 'off']);
  await p.setReaderFullscreen('toggle-span'); await p.setReaderFullscreen('toggle-single');
  assert.deepEqual(leaf.calls.slice(2), ['span', 'single'], 'from the span to one monitor, not off');
  assert.deepEqual([p.one.title, p.one.attrs['aria-pressed'], p.two.attrs['aria-pressed']], ['Exit fullscreen', 'true', 'false']);
  await p.setReaderFullscreen('toggle-span');
  assert.equal(leaf.calls.at(-1), 'span', 'and "2" moves it back');
});

test('F11 and the old callers: toggleFullscreen(true/false) and toggleFullscreen() keep their meaning', async () => {
  const leaf = leafWith(), p = page({ leaf });
  await p.toggleFullscreen(true); await p.toggleFullscreen(false); await p.toggleFullscreen(); await p.toggleFullscreen();
  assert.deepEqual(leaf.calls, ['single', 'off', 'single', 'off']);
});

test('a refusal (fewer than 2 monitors) pops up its message, leaves everything off, and an answer that was fine shows nothing', async () => {
  const refuse = mode => mode === 'span' ? { ok: false, mode: 'off', reason: 'one-display', message: 'Fewer than 2 monitors detected. Connect a second monitor.' } : { ok: true, mode };
  const leaf = leafWith(refuse), p = page({ leaf });
  await p.setReaderFullscreen('toggle-span');
  assert.deepEqual(p.toasts, ['Fewer than 2 monitors detected. Connect a second monitor.']);
  assert.deepEqual([p.two.attrs['aria-pressed'], p.reader.classList.contains('fullscreen-mode'), p.get().fullscreenWanted, p.get().readerFullscreenSpan], ['false', false, 'off', false]);
  await p.setReaderFullscreen('toggle-single');
  assert.equal(p.toasts.length, 1, 'no pop-up for a fullscreen that worked');
  // refused while on one monitor: it stays on one monitor
  const p2 = page({ leaf: leafWith(mode => mode === 'span' ? { ok: false, mode: 'single', reason: 'one-display', message: 'Fewer than 2 monitors detected.' } : { ok: true, mode }) });
  await p2.setReaderFullscreen('toggle-single'); await p2.setReaderFullscreen('toggle-span');
  assert.deepEqual([p2.get().readerFullscreen, p2.get().readerFullscreenSpan, p2.one.attrs['aria-pressed'], p2.two.attrs['aria-pressed']], [true, false, 'true', 'false']);
});

test('two quick clicks are two changes, made in order', async () => {
  const leaf = leafWith(undefined, 15), p = page({ leaf });
  p.setReaderFullscreen('toggle-span'); await p.setReaderFullscreen('toggle-span');
  assert.deepEqual(leaf.calls, ['span', 'off']);
  assert.equal(p.get().readerFullscreen, false);
});

test('Esc, F11 or closing the book straight after a click still act on what was asked, before the window has moved', async () => {
  const leaf = leafWith(undefined, 25), p = page({ leaf });
  p.setReaderFullscreen('toggle-span');
  assert.equal(p.get().fullscreenWanted, 'span', 'wanted at once');
  assert.equal(p.get().readerFullscreen, false, 'the window itself has not changed yet');
  await p.toggleFullscreen(false);                                   // what Esc / closing the book does when fullscreenWanted is not off
  assert.deepEqual(leaf.calls, ['span', 'off']);
  const f11 = page({ leaf: leafWith(undefined, 25) });
  f11.setReaderFullscreen('toggle-single');
  await f11.toggleFullscreen(f11.get().fullscreenWanted === 'off');   // F11 while the first is still being made
  assert.deepEqual(f11.get().fullscreenWanted, 'off');
});

test('a book closed while the window was being changed leaves nothing stretched behind', async () => {
  const leaf = leafWith(undefined, 25), p = page({ leaf });
  p.setReaderFullscreen('toggle-span');
  p.shown.open = false;                                              // the reader was closed before the answer came
  await p.get().queue; await new Promise(resolve => setTimeout(resolve, 60)); await p.get().queue;
  assert.deepEqual(leaf.calls, ['span', 'off']);
  assert.equal(p.get().readerFullscreen, false);
});

test('in a browser (no window.leaf, or one that fails) Fullscreen still toggles the page as it always did', async () => {
  const p = page({ leaf: undefined });
  await p.setReaderFullscreen('toggle-single');
  assert.deepEqual([p.get().readerFullscreen, p.reader.classList.contains('fullscreen-mode'), p.one.title], [true, true, 'Exit fullscreen']);
  await p.setReaderFullscreen('toggle-single');
  assert.equal(p.get().readerFullscreen, false);
  const rejecting = page({ leaf: { setFullscreen: () => Promise.reject(new Error('no')) } });
  await rejecting.setReaderFullscreen('toggle-single');
  assert.equal(rejecting.get().readerFullscreen, true, 'a rejected request falls back to what was asked');
});

test('the app ending a span by itself (a monitor unplugged) resets the buttons; it is ignored while the reader is not fullscreen', async () => {
  const idle = page({ leaf: leafWith(), open: false }); idle.onChanged('span'); assert.equal(idle.get().readerFullscreen, false, 'the library\'s own fullscreen is none of the reader\'s business');
  const leaf = leafWith(), p = page({ leaf });
  await p.setReaderFullscreen('toggle-span');
  p.onChanged('off');
  assert.deepEqual([p.get().readerFullscreen, p.get().readerFullscreenSpan, p.get().fullscreenWanted, p.two.attrs['aria-pressed'], p.reader.classList.contains('fullscreen-mode')], [false, false, 'off', 'false', false]);
  await p.setReaderFullscreen('toggle-span'); p.onChanged('single');
  assert.deepEqual([p.get().readerFullscreen, p.get().readerFullscreenSpan, p.one.attrs['aria-pressed'], p.two.attrs['aria-pressed']], [true, false, 'true', 'false'], 'the window\'s own fullscreen took over from the span');
  p.onChanged('span');
  assert.deepEqual([p.get().readerFullscreenSpan, p.two.attrs['aria-pressed']], [true, 'true']);
  p.onChanged('off'); p.onChanged('span');
  assert.deepEqual([p.get().readerFullscreenSpan, p.two.attrs['aria-pressed']], [true, 'true'], 'a span that comes back by itself (the monitors returned) is taken up while the book is open');
});

test('Esc, F11, closing a book and opening another act on the wanted mode, and the buttons are wired to the queue', () => {
  assert.match(reader, /else if\(fullscreenWanted!=='off'\)\{toggleFullscreen\(false\);leftFullscreenAt=Date\.now\(\);\}else if\(Date\.now\(\)-leftFullscreenAt>FULLSCREEN_EXIT_GRACE_MS\)requestCloseReader\(\)/, 'Esc leaves fullscreen before it closes the book');
  assert.match(reader, /event\.key==='F11'\)\{event\.preventDefault\(\);toggleFullscreen\(fullscreenWanted==='off'\);return;\}/);
  assert.match(reader, /if\(fullscreenWanted!=='off'\)toggleFullscreen\(false\);else if\(window\.leaf\?\.setFullscreen\)Promise\.resolve\(window\.leaf\.setFullscreen\('off'\)\)\.catch\(\(\)=>\{\}\);cleanReader\(\);/, 'closing the book ends fullscreen, and tells the app the stretch is no longer wanted');
  assert.match(reader, /export async function openReader\(book(?:,options=\{\})?\)\{\s*readClock\.settle\(\);captureReadingPosition\(\);[^\n]*bookOpening=true;await enterBookFullscreen\(\);/, 'opening a book enters fullscreen first (it no longer leaves it)');
  assert.match(reader, /window\.leaf\.setFullscreen\(wanted\)/);
  assert.match(reader, /if\(!quiet&&answer&&answer\.ok===false&&answer\.message\)toast\(answer\.message\)/);
  assert.match(reader, /if\(!window\.leaf\?\.setFullscreen\)\$\('reader-fullscreen-2'\)\.hidden=true/);
});

// ---- the preload bridge --------------------------------------------------------------------------------------------------------------------------------------------------

function loadPreload() {
  const exposed = {}, ipc = new EventEmitter(), invoked = [];
  ipc.invoke = (...args) => { invoked.push(args); return Promise.resolve(); };
  const electron = { contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } }, ipcRenderer: ipc };
  new Function('require', preload)(id => { if (id !== 'electron') throw new Error('unexpected require ' + id); return electron; });
  return { leaf: exposed.leaf, ipc, invoked };
}

test('the preload sends the right mode for what the page asks, on the channel main listens on', () => {
  const { leaf, invoked } = loadPreload();
  for (const [given, sent] of [['span', 'span'], ['single', 'single'], [true, 'single'], [false, 'off'], [undefined, 'off'], ['off', 'off'], ['nonsense', 'off']]) leaf.setFullscreen(given);
  assert.deepEqual(invoked.map(call => call[0]), Array(7).fill('leaf:set-fullscreen'));
  assert.deepEqual(invoked.map(call => call[1]), ['span', 'single', 'single', 'off', 'off', 'off', 'off']);
  assert.match(fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8'), /ipcMain\.handle\('leaf:set-fullscreen'/);
});

test('the preload hands the page what main tells it, on the channel the controller sends on, and can be unsubscribed', () => {
  const { leaf, ipc } = loadPreload(), heard = [];
  const off = leaf.onFullscreenChanged(mode => heard.push(mode));
  for (const sent of ['span', 'single', 'off', 'weird']) ipc.emit('leaf:fullscreen-changed', {}, sent);
  assert.deepEqual(heard, ['span', 'single', 'off', 'off']);
  off(); ipc.emit('leaf:fullscreen-changed', {}, 'span');
  assert.equal(heard.length, 4, 'nothing after it is unsubscribed');
  assert.match(windowSpan, /webContents\.send\('leaf:fullscreen-changed'/, 'the controller sends on the channel the preload listens on');
});
