// Run with: node --test
// 1.8.73: two monitors of different sizes. The window is stretched over both; the book area is the box centred on the edge between them, so that each page of a two-page spread falls on its own monitor and none is cut by the edge
// (src/main/window-span.cjs spanMargins + the 'leaf:span-layout' message, src/renderer/span-layout.js, style.css).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { cleanMargins, createSpanLayout, watchSpanLayout } from '../src/renderer/span-layout.js';

const require = createRequire(import.meta.url);
const { spanMargins, createFullscreenController, planSpan } = require('../src/main/window-span.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), css = read('../src/renderer/style.css'), preload = read('../src/preload/preload.cjs'), readme = read('../docs/DETAILS.md');
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
const px = (x, y, width, height) => ({ x, y, width, height });

test('monitors of different widths side by side: the box is centred on the edge between them, as wide as the smaller one on each side (this PC: 1800 x 2880 and 1200 x 1920 pixels)', () => {
  const target = px(0, 0, 3000, 1920);
  assert.deepEqual(spanMargins([px(0, 0, 1800, 2880), px(1800, 0, 1200, 1920)], target), { left: 600, right: 0 }, 'the larger monitor is on the left: 600 pixels of it are margin');
  assert.deepEqual(spanMargins([px(0, 0, 1200, 1920), px(1200, 0, 1800, 2880)], target), { left: 0, right: 600 }, 'the larger monitor on the right');
  assert.deepEqual(spanMargins([px(1800, 0, 1200, 1920), px(0, 0, 1800, 2880)], target), { left: 600, right: 0 }, 'in whatever order the monitors are given');
  const wide = spanMargins([px(0, 0, 2560, 1440), px(2560, 0, 1920, 1080)], px(0, 0, 4480, 1080)); assert.deepEqual(wide, { left: 640, right: 0 }, 'landscape monitors too');
});

test('no margins where the monitors are of one width, where only the heights differ, where one is above the other, or where there are not two', () => {
  assert.deepEqual(spanMargins([px(0, 0, 1080, 1920), px(1080, 0, 1080, 1920)], px(0, 0, 2160, 1920)), { left: 0, right: 0 }, 'two of a size');
  assert.deepEqual(spanMargins([px(0, 0, 1080, 2400), px(1080, 0, 1080, 1920)], px(0, 0, 2160, 1920)), { left: 0, right: 0 }, 'the same width, different heights: the window is as high as the lower one');
  assert.deepEqual(spanMargins([px(0, 0, 1080, 1920), px(1085, 0, 1080, 1920)], px(0, 0, 2165, 1920)), { left: 0, right: 0 }, 'a gap of a few pixels is rounding');
  assert.deepEqual(spanMargins([px(0, 0, 1920, 1080), px(0, 1080, 2560, 1440)], px(0, 0, 1920, 2520)), { left: 0, right: 0 }, 'one above the other: the pages of a spread are side by side, the edge runs across them');
  assert.deepEqual(spanMargins([px(0, 0, 1080, 1920), px(1080, 0, 1087, 1920)], px(0, 0, 2167, 1920)), { left: 0, right: 0 }, 'widths 7 pixels apart: rounding');
  assert.deepEqual(spanMargins([px(0, 0, 1080, 1920), px(1080, 0, 1100, 1920)], px(0, 0, 2180, 1920)), { left: 0, right: 20 }, 'widths 20 apart: a margin');
  assert.deepEqual(spanMargins([px(0, 0, 1080, 1920)], px(0, 0, 1080, 1920)), { left: 0, right: 0 }); assert.deepEqual(spanMargins(null, null), { left: 0, right: 0 }); assert.deepEqual(spanMargins([px(0, 0, 10, 10), null], px(0, 0, 10, 10)), { left: 0, right: 0 });
  assert.deepEqual(spanMargins([px(0, 0, 1000, 1000), px(5000, 0, 1000, 1000)], px(0, 0, 6000, 1000)), { left: 0, right: 0 }, 'monitors that do not touch: nothing to centre on');
});

const display = (id, x, y, width, height) => ({ id, bounds: { x, y, width, height } });
function fakeScreen(displays, scale = 1) {
  const screen = new EventEmitter(); screen.displays = displays; screen.getAllDisplays = () => screen.displays;
  screen.dipToScreenRect = (_window, rect) => ({ x: Math.round(rect.x * scale), y: Math.round(rect.y * scale), width: Math.round(rect.width * scale), height: Math.round(rect.height * scale) });
  screen.screenToDipRect = (_window, rect) => ({ x: Math.round(rect.x / scale), y: Math.round(rect.y / scale), width: Math.round(rect.width / scale), height: Math.round(rect.height / scale) });
  return screen;
}
class FakeWindow extends EventEmitter {
  constructor() { super(); this.bounds = { x: 100, y: 80, width: 1000, height: 700 }; this.content = { x: 108, y: 111, width: 984, height: 661 }; this.fullscreen = false; this.onTop = false; this.sent = []; this.webContents = Object.assign(new EventEmitter(), { send: (...args) => this.sent.push(args), isDestroyed: () => false }); }
  isDestroyed() { return false; } isFullScreen() { return this.fullscreen; } isMaximized() { return false; } isMinimized() { return false; } isVisible() { return true; }
  setFullScreen(on) { this.fullscreen = on; this.emit(on ? 'enter-full-screen' : 'leave-full-screen'); }
  getBounds() { return { ...this.bounds }; } getNormalBounds() { return { ...this.bounds }; } getContentBounds() { return { ...this.content }; }
  setBounds(rect) { this.bounds = { ...rect }; this.content = { x: rect.x + 8, y: rect.y + 31, width: rect.width - 16, height: rect.height - 39 }; }
  setContentBounds(rect) { this.content = { ...rect }; this.bounds = { x: rect.x - 8, y: rect.y - 31, width: rect.width + 16, height: rect.height + 39 }; }
  isMenuBarVisible() { return true; } setMenuBarVisibility() {} isResizable() { return true; } setResizable() {} isMovable() { return true; } setMovable() {}
  isAlwaysOnTop() { return this.onTop; } setAlwaysOnTop(on) { this.onTop = on; } focus() {}
  layouts() { return this.sent.filter(args => args[0] === 'leaf:span-layout').map(args => args[1]); }
}
const WAKE = { poll: 10, patience: 250, grace: 150, giveUp: 500, beat: 0, disturbance: 120, fallback: 400 };
const make = (displays, scale = 1) => { const screen = fakeScreen(displays, scale), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE }); return { screen, win, controller }; };

test('the plan carries the two monitors in pixels', () => {
  const screen = fakeScreen([display(1, 0, 0, 800, 1280), display(2, 800, 0, 687, 1098)], 2.25), plan = planSpan(screen, new FakeWindow());
  assert.equal(plan.ok, true); assert.equal(plan.rects.length, 2); assert.deepEqual(plan.rects[0], { x: 0, y: 0, width: 1800, height: 2880 });
});

test('the page is told its box before the span is there, once, and zeros when the span ends; a span over monitors of one width tells nothing', async () => {
  const { win, controller } = make([display(1, 0, 0, 1800, 2880), display(2, 1800, 0, 1200, 1920)]);
  const answer = await controller.set('span'); assert.equal(answer.mode, 'span');
  assert.deepEqual(win.layouts(), [{ left: 20, right: 0 }], 'one message: 600 of the 3000 pixels of the window, as a percent of its width');
  const firstSpan = win.sent.findIndex(args => args[0] === 'leaf:span-layout'); assert.ok(firstSpan >= 0);
  await controller.set('span'); assert.equal(win.layouts().length, 1, 'asking again says nothing new');
  await controller.set('off'); assert.deepEqual(win.layouts(), [{ left: 20, right: 0 }, { left: 0, right: 0 }], 'and when the span ends the page gets its whole area back');
  const equal = make([display(1, 0, 0, 1080, 1920), display(2, 1080, 0, 1080, 1920)]); await equal.controller.set('span'); await equal.controller.set('off');
  assert.deepEqual(equal.win.layouts(), [], 'two monitors of a size: nothing to say, the page is as it always was');
});

test('the margins are shares of the window\'s width (the same at any display scale and at any page zoom), and follow monitors that are rearranged or changed during the span', async () => {
  const { screen, win, controller } = make([display(1, 0, 0, 1200, 1920), display(2, 1200, 0, 800, 1280)], 1.5);
  await controller.set('span'); assert.deepEqual(win.layouts(), [{ left: 20, right: 0 }], '600 of 3000 pixels, whatever the scale of the display');
  screen.displays = [display(1, 0, 0, 1200, 1920), display(2, 1200, 0, 1200, 1920)]; screen.emit('display-metrics-changed'); await wait(100);
  assert.deepEqual(win.layouts().at(-1), { left: 0, right: 0 }, 'the second monitor became as wide as the first: no margin any more');
  screen.displays = [display(1, 0, 0, 1200, 1920), display(2, 1200, 0, 1600, 2560)]; screen.emit('display-metrics-changed'); await wait(100);
  assert.deepEqual(win.layouts().at(-1), { left: 0, right: 14.286 }, 'a wider one on the right now: 2400 pixels against 1800, 600 of the 4200 pixels of the window');
});

test('a page that is reloaded while the span lasts starts without margins, and the menu\'s own fullscreen ends the margins too', async () => {
  const { win, controller } = make([display(1, 0, 0, 1800, 2880), display(2, 1800, 0, 1200, 1920)]);
  await controller.set('span'); win.fullscreen = true; win.emit('enter-full-screen'); await wait(20);
  assert.deepEqual(win.layouts().at(-1), { left: 0, right: 0 }, 'the span ended by the window\'s own fullscreen: the page is told');
  const again = make([display(1, 0, 0, 1800, 2880), display(2, 1800, 0, 1200, 1920)]); await again.controller.set('span'); const before = again.win.layouts().length;
  again.win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); await wait(50);
  assert.deepEqual(again.win.layouts().at(-1), { left: 0, right: 0 }, 'a navigation that starts and never replaces the page (a file dropped on it) must not leave it with its margins: zeros are sent'); assert.ok(again.win.layouts().length > before);
});

// ---------------------------------------------------------------------------------------------------- the page
test('the page takes the margins as percents of 0 or more, to a thousandth, nothing else', () => {
  assert.deepEqual(cleanMargins({ left: 20.0004, right: 0 }), { left: 20, right: 0 }); assert.deepEqual(cleanMargins({ left: 14.2857, right: 33.3333 }), { left: 14.286, right: 33.333 });
  assert.deepEqual(cleanMargins({ left: -5, right: 'x' }), { left: 0, right: 0 }); assert.deepEqual(cleanMargins(null), { left: 0, right: 0 }); assert.deepEqual(cleanMargins({ left: 1e9, right: NaN }), { left: 90, right: 0 }, 'never more than 90 percent: the book keeps a box');
});

test('the margins go on the page as custom properties and a class of the reader, the open book is laid out again once when they change, and not when they do not', () => {
  const style = new Map(), classes = new Set(), root = { style: { setProperty: (name, value) => style.set(name, value) } }, reader = { classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); } } };
  let relaid = 0; const layout = createSpanLayout({ root, reader, relayout: () => relaid++ });
  assert.equal(layout.apply({ left: 0, right: 0 }), false); assert.equal(relaid, 0, 'nothing to change at the start');
  assert.equal(layout.apply({ left: 20, right: 0 }), true); assert.deepEqual([style.get('--span-left'), style.get('--span-right'), classes.has('span-margins'), relaid], ['20%', '0%', true, 1]);
  assert.equal(layout.apply({ left: 20, right: 0 }), false); assert.equal(relaid, 1, 'the same again: not laid out again');
  assert.equal(layout.apply({ left: 0, right: 12.5 }), true); assert.deepEqual([style.get('--span-left'), style.get('--span-right'), classes.has('span-margins'), relaid], ['0%', '12.5%', true, 2]);
  assert.equal(layout.apply({ left: 0, right: 0 }), true); assert.deepEqual([classes.has('span-margins'), style.get('--span-right'), relaid, layout.current()], [false, '0%', 3, '0,0'], 'the span ended: the class is gone');
});

test('a browser (no app, so no window to stretch) listens for nothing; the app\'s messages reach the layout', () => {
  assert.equal(watchSpanLayout({}), null); assert.equal(watchSpanLayout(undefined), null);
  const calls = []; let listener; const leaf = { onSpanLayout: callback => { listener = callback; } };
  globalThis.document = { documentElement: { style: { setProperty: (name, value) => calls.push([name, value]) } }, getElementById: () => ({ classList: { toggle: () => {} } }) }; globalThis.window = { dispatchEvent: () => calls.push(['resize']) };
  try { assert.ok(watchSpanLayout(leaf)); listener({ left: 100, right: 0 }); assert.deepEqual(calls.map(call => call[0]), ['--span-left', '--span-right', 'resize']); } finally { delete globalThis.document; delete globalThis.window; }
});

test('wired: the reader listens for the box, the stylesheet narrows the book area by it, the preload hands the message over, and the README says what it does', () => {
  assert.ok(reader.includes("import { watchSpanLayout } from './span-layout.js';") && reader.includes('watchSpanLayout();'));
  assert.ok(css.includes('.reader.span-margins .viewer{left:var(--span-left,0px);right:var(--span-right,0px);width:auto}'));
  assert.ok(preload.includes("ipcRenderer.on('leaf:span-layout', handler)") && preload.includes('onSpanLayout:'));
  assert.match(readme, /two monitors of different sizes/); assert.match(readme, /\(1\.8\.73\)/);
  assert.ok(reader.includes('function resizeComicPanel(){') && reader.includes("window.addEventListener('resize',resizeComicPanel)") && reader.includes("window.removeEventListener('resize',resizeComicPanel)"), 'a comic in Animation Mode is laid out again when the book area changes');
  assert.ok(reader.includes("document.querySelector('.reader-content').addEventListener('click',event=>{if(event.target===event.currentTarget)handlePageClick(event);});"), 'a click on the empty strip beside the book area turns the page as the edge of the box does');
});

test('a monitor change that comes while the span is being made (it found nothing wanted yet) is looked at once the span is there: the box follows', async () => {
  const screen = fakeScreen([display(1, 0, 0, 1800, 2880), display(2, 1800, 0, 1200, 1920)]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  win.fullscreen = true; win.setFullScreen = function (on) { this.fullscreen = on; setTimeout(() => this.emit(on ? 'enter-full-screen' : 'leave-full-screen'), 20); };      // leaving fullscreen takes a moment: the span is being made meanwhile
  const answer = controller.set('span'); await wait(5);
  screen.displays = [display(1, 0, 0, 1500, 2880), display(2, 1500, 0, 1500, 1920)]; screen.emit('display-metrics-changed');       // the monitors are now of one width (the same union)
  assert.equal((await answer).mode, 'span'); await wait(400);
  assert.deepEqual(win.layouts().at(-1), { left: 0, right: 0 }, 'the page was first told 20 percent for monitors that are not there any more, and is told the box that is right now'); assert.ok(win.layouts().length >= 2);
});
