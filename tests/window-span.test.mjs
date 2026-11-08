// Run with: node --test
// Fullscreen across two monitors: choosing the two monitors, the rectangle to cover, and the window controller (with a stand-in window and screen).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const { chooseSpanPair, spanRect, planSpan, sharedEdge, reachableBounds, createFullscreenController, controllerFor, fitMinimumSize, fitSizeToArea, refit, watchMinimumSize, MESSAGES } = createRequire(import.meta.url)('../src/main/window-span.cjs');

const display = (id, x, y, width, height) => ({ id, bounds: { x, y, width, height } });
const settle = (ms = 40) => new Promise(resolve => setTimeout(resolve, ms));

// A screen whose scaled units (DIP) are `scale` screen pixels each.
function fakeScreen(displays, scale = 1) {
  const screen = new EventEmitter();
  screen.displays = displays;
  screen.getAllDisplays = () => screen.displays;
  screen.getDisplayMatching = rect => screen.displays.find(d => rect.x + rect.width / 2 >= d.bounds.x && rect.x + rect.width / 2 < d.bounds.x + d.bounds.width) || screen.displays[0];
  screen.dipToScreenRect = (_window, rect) => ({ x: Math.round(rect.x * scale), y: Math.round(rect.y * scale), width: Math.round(rect.width * scale), height: Math.round(rect.height * scale) });
  screen.screenToDipRect = (_window, rect) => ({ x: Math.round(rect.x / scale), y: Math.round(rect.y / scale), width: Math.round(rect.width / scale), height: Math.round(rect.height / scale) });
  return screen;
}

// A window with a frame (8 px at the sides and bottom, a 31 px title bar) that reports its state the way Electron's does.
class FakeWindow extends EventEmitter {
  constructor({ bounds = { x: 100, y: 80, width: 1000, height: 700 }, maximized = false, fullscreen = false } = {}) {
    super();
    this.bounds = { ...bounds }; this.normal = { ...bounds }; this.maximized = maximized; this.fullscreen = fullscreen;
    this.content = { x: bounds.x + 8, y: bounds.y + 31, width: bounds.width - 16, height: bounds.height - 39 };
    this.menu = true; this.resizable = true; this.movable = true; this.onTop = false; this.destroyed = false; this.ignoreContent = false;
    this.calls = []; this.sent = [];
    this.webContents = Object.assign(new EventEmitter(), { send: (...args) => this.sent.push(args), isDestroyed: () => false });
  }
  isDestroyed() { return this.destroyed; }
  isFullScreen() { return this.fullscreen; }
  setFullScreen(on) { this.calls.push(['setFullScreen', on]); this.fullscreen = on; setImmediate(() => this.emit(on ? 'enter-full-screen' : 'leave-full-screen')); }
  isMaximized() { return this.maximized; }
  isMinimized() { return this.minimized === true; }
  unmaximize() { this.calls.push(['unmaximize']); this.maximized = false; setImmediate(() => this.emit('unmaximize')); }
  maximize() { this.calls.push(['maximize']); this.maximized = true; }
  getBounds() { return this.maximized ? { x: 0, y: 0, width: 1920, height: 1080 } : { ...this.bounds }; }          // a maximized window reports the whole screen; its normal bounds are kept apart
  getNormalBounds() { return { ...this.normal }; }
  getContentBounds() { return { ...this.content }; }
  // `rounding` makes setBounds land a little larger than asked (Electron rounds outwards at a fractional scale); `misscale` makes the next call land that much too wide once (a move between monitors of different scales).
  setBounds(rect) {
    this.calls.push(['setBounds', rect]);
    const extra = this.misscale || 0; this.misscale = 0;
    const least = this.enforceMinimum && this.minimum ? this.minimum : [0, 0];                       // enforceMinimum: a window cannot be made smaller than its minimum size
    const actual = { x: rect.x, y: rect.y, width: Math.max(rect.width, least[0]) + (this.rounding || 0) + extra, height: Math.max(rect.height, least[1]) + (this.rounding || 0) };
    this.bounds = actual; this.normal = { ...actual }; this.content = { x: actual.x + 8, y: actual.y + 31, width: actual.width - 16, height: actual.height - 39 };
  }
  setContentBounds(rect) {
    this.calls.push(['setContentBounds', rect]);
    if (this.ignoreContent) return;
    if (this.ignoreFirst > 0) { this.ignoreFirst--; return; }                                   // the first try after a change of frame lands nowhere
    const size = { ...rect, width: rect.width + (this.oversize || 0), height: rect.height + (this.oversize || 0) };   // oversize: lands a little large
    this.content = size; this.bounds = { x: size.x - 8, y: size.y - 31, width: size.width + 16, height: size.height + 39 };
  }
  isMenuBarVisible() { return this.menu; } setMenuBarVisibility(on) { this.calls.push(['setMenuBarVisibility', on]); this.menu = on; }
  isResizable() { return this.resizable; } setResizable(on) { this.calls.push(['setResizable', on]); this.resizable = on; }
  isMovable() { return this.movable; } setMovable(on) { this.calls.push(['setMovable', on]); this.movable = on; }
  isAlwaysOnTop() { return this.onTop; } setAlwaysOnTop(on, level) { this.calls.push(['setAlwaysOnTop', on, level]); this.onTop = on; }
  focus() { this.calls.push(['focus']); }
  setMinimumSize(width, height) { this.calls.push(['setMinimumSize', width, height]); this.minimum = [width, height]; }
  called(name) { return this.calls.filter(call => call[0] === name); }
}

// Windows remembers the rectangle a window enters fullscreen from and puts it back on leaving; the leave event comes just before the window is back.
class WindowsFullscreenWindow extends FakeWindow {
  setFullScreen(on) {
    this.calls.push(['setFullScreen', on]);
    if (on) { this.before = { ...this.bounds }; this.fullscreen = true; setImmediate(() => this.emit('enter-full-screen')); }
    else setImmediate(() => { this.emit('leave-full-screen'); this.fullscreen = false; this.bounds = { ...this.before }; });
  }
}

const left = display(1, 0, 0, 1920, 1080), right = display(2, 1920, 0, 1920, 1080);

// ---- choosing the two monitors --------------------------------------------------------------------------------------------

test('one monitor, or none: there is nothing to stretch over', () => {
  assert.equal(chooseSpanPair([left], { x: 0, y: 0, width: 800, height: 600 }), null);
  assert.equal(chooseSpanPair([], { x: 0, y: 0, width: 800, height: 600 }), null);
  assert.equal(chooseSpanPair(undefined, { x: 0, y: 0, width: 800, height: 600 }), null);
});

test('two monitors side by side: the window\'s own monitor first, then its neighbour', () => {
  const onLeft = chooseSpanPair([left, right], { x: 100, y: 100, width: 800, height: 600 });
  assert.deepEqual(onLeft.map(d => d.id), [1, 2]);
  const onRight = chooseSpanPair([left, right], { x: 2100, y: 100, width: 800, height: 600 });
  assert.deepEqual(onRight.map(d => d.id), [2, 1]);
  // a window across both belongs to the one holding most of it
  const mostlyRight = chooseSpanPair([left, right], { x: 1700, y: 100, width: 1000, height: 600 });
  assert.equal(mostlyRight[0].id, 2);
});

test('three monitors in a row: the window\'s neighbour with the longest shared edge is the second one', () => {
  const row = [display(1, 0, 0, 1920, 1080), display(2, 1920, 0, 1920, 1080), display(3, 3840, 0, 1920, 1080)];
  assert.deepEqual(chooseSpanPair(row, { x: 2000, y: 100, width: 800, height: 600 }).map(d => d.id), [2, 1], 'the middle monitor: equal neighbours, the one further left');
  assert.deepEqual(chooseSpanPair(row, { x: 100, y: 100, width: 800, height: 600 }).map(d => d.id), [1, 2]);
  assert.deepEqual(chooseSpanPair(row, { x: 4000, y: 100, width: 800, height: 600 }).map(d => d.id), [3, 2]);
  // a small monitor hanging off the side shares less edge than the big one next to it
  const small = [display(1, 0, 0, 1920, 1080), display(2, 1920, 0, 1920, 1080), display(3, 1920, 1080, 800, 600)];
  assert.deepEqual(chooseSpanPair(small, { x: 100, y: 100, width: 800, height: 600 }).map(d => d.id), [1, 2]);
});

test('monitors one above the other are paired too', () => {
  const pair = chooseSpanPair([display(1, 0, 0, 1920, 1080), display(2, 0, 1080, 1920, 1080)], { x: 10, y: 10, width: 800, height: 600 });
  assert.deepEqual(pair.map(d => d.id), [1, 2]);
});

test('mirrored or overlapping monitors show one picture: they are not a second monitor', () => {
  assert.equal(chooseSpanPair([display(1, 0, 0, 1920, 1080), display(2, 0, 0, 1920, 1080)], { x: 0, y: 0, width: 800, height: 600 }), null);
  assert.equal(chooseSpanPair([display(1, 0, 0, 1920, 1080), display(2, 1000, 0, 1920, 1080)], { x: 0, y: 0, width: 800, height: 600 }), null);
});

test('a window that is on no monitor goes by the monitor nearest to it; a monitor left of the main one (negative x) works', () => {
  const pair = chooseSpanPair([display(1, -1920, 0, 1920, 1080), display(2, 0, 0, 1920, 1080)], { x: -5000, y: 0, width: 400, height: 300 });
  assert.deepEqual(pair.map(d => d.id), [1, 2]);
});

test('monitors that only meet at a corner are still paired when nothing else is there', () => {
  const pair = chooseSpanPair([display(1, 0, 0, 1920, 1080), display(2, 1920, 1080, 1920, 1080)], { x: 10, y: 10, width: 800, height: 600 });
  assert.deepEqual(pair.map(d => d.id), [1, 2]);
  assert.equal(sharedEdge(pair[0].bounds, pair[1].bounds), 0);
});

// ---- the rectangle to cover -----------------------------------------------------------------------------------------------

test('two monitors of the same size: the window covers both completely', () => {
  assert.deepEqual(spanRect(left.bounds, right.bounds), { x: 0, y: 0, width: 3840, height: 1080 });
  assert.deepEqual(spanRect(right.bounds, left.bounds), { x: 0, y: 0, width: 3840, height: 1080 });
  assert.deepEqual(spanRect({ x: -1920, y: 0, width: 1920, height: 1080 }, { x: 0, y: 0, width: 1920, height: 1080 }), { x: -1920, y: 0, width: 3840, height: 1080 });
  assert.deepEqual(spanRect({ x: 0, y: 0, width: 1920, height: 1080 }, { x: 0, y: 1080, width: 1920, height: 1080 }), { x: 0, y: 0, width: 1920, height: 2160 });
});

test('monitors of different heights: the window covers the height both have, so its footer is never where there is no screen', () => {
  assert.deepEqual(spanRect({ x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 0, width: 2560, height: 1440 }), { x: 0, y: 0, width: 4480, height: 1080 });
  // the second one starts lower: only the rows both have
  assert.deepEqual(spanRect({ x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 200, width: 1920, height: 1080 }), { x: 0, y: 200, width: 3840, height: 880 });
  // stacked monitors of different widths: the width both have
  assert.deepEqual(spanRect({ x: 0, y: 0, width: 1920, height: 1080 }, { x: 0, y: 1080, width: 2560, height: 1440 }), { x: 0, y: 0, width: 1920, height: 2520 });
});

test('monitors that only meet at a corner: everything both cover', () => {
  assert.deepEqual(spanRect({ x: 0, y: 0, width: 1920, height: 1080 }, { x: 1920, y: 1080, width: 1920, height: 1080 }), { x: 0, y: 0, width: 3840, height: 2160 });
});

test('the plan is made in the screen\'s own pixels, from monitors given in scaled units', () => {
  const screen = fakeScreen([display(1, 0, 0, 1280, 720), display(2, 1280, 0, 1280, 720)], 1.5);
  const plan = planSpan(screen, new FakeWindow({ bounds: { x: 50, y: 50, width: 900, height: 600 } }));
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.target, { x: 0, y: 0, width: 3840, height: 1080 });
  assert.deepEqual(plan.ids, [1, 2]);
});

test('no plan with one monitor or mirrored ones, and the reasons read well', () => {
  const one = planSpan(fakeScreen([left]), new FakeWindow());
  assert.deepEqual([one.ok, one.reason], [false, 'one-display']);
  const mirrored = planSpan(fakeScreen([display(1, 0, 0, 1920, 1080), display(2, 0, 0, 1920, 1080)]), new FakeWindow());
  assert.deepEqual([mirrored.ok, mirrored.reason], [false, 'no-neighbour']);
  for (const reason of ['one-display', 'no-neighbour', 'failed']) assert.ok(MESSAGES[reason].length > 20 && /monitors/i.test(MESSAGES[reason]), reason);
  assert.match(MESSAGES['one-display'], /^Fewer than 2 monitors detected/);
  assert.match(MESSAGES['no-neighbour'], /^Fewer than 2 monitors detected/);
  const broken = planSpan({ getAllDisplays() { throw new Error('no screen'); } }, new FakeWindow());
  assert.equal(broken.reason, 'failed');
});

// ---- the controller -------------------------------------------------------------------------------------------------------

test('two monitors: the window is stretched over both, menu and title bar out of sight, above the taskbar', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow();
  const controller = createFullscreenController(win, screen, { debounceMs: 0 });
  const answer = await controller.set('span');
  assert.deepEqual([answer.ok, answer.mode], [true, 'span']);
  assert.equal(controller.mode(), 'span');
  assert.deepEqual(win.content, { x: 0, y: 0, width: 3840, height: 1080 }, 'the client area sits on the two monitors');
  assert.ok(win.bounds.y < 0, 'the title bar is above the top of the screen');
  assert.equal(win.menu, false); assert.equal(win.resizable, false); assert.equal(win.movable, false);
  assert.deepEqual([win.onTop, win.called('setAlwaysOnTop').at(-1)[2]], [true, 'screen-saver']);
  assert.equal(win.called('setFullScreen').length, 0, 'the window\'s own fullscreen is not used (it cannot be stretched)');
  assert.equal((await controller.set('span')).mode, 'span'); assert.equal(win.called('setContentBounds').length, 1, 'asking again changes nothing');
});

test('one monitor: the answer says why, and the window is left exactly as it was', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left]), { debounceMs: 0 });
  const answer = await controller.set('span');
  assert.deepEqual([answer.ok, answer.mode, answer.reason], [false, 'off', 'one-display']);
  assert.match(answer.message, /^Fewer than 2 monitors detected/, 'and says so, for the page to show');
  assert.deepEqual(win.calls, []);
});

test('turning it off puts the window back where it was, with its menu, frame and stacking', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  const before = win.getBounds();
  await controller.set('span');
  const answer = await controller.set('off');
  assert.deepEqual([answer.ok, answer.mode], [true, 'off']);
  assert.deepEqual(win.getBounds(), before);
  assert.deepEqual([win.menu, win.resizable, win.movable, win.onTop, win.maximized], [true, true, true, false, false]);
  assert.equal(win.listenerCount('blur') + win.listenerCount('focus') + win.listenerCount('enter-full-screen'), 0, 'no span listener left on the window');
  assert.equal(win.listenerCount('closed'), 1, 'only the controller\'s own (the span\'s hook is gone)');
});

test('a maximized window is restored from maximized and is maximized again afterwards', async () => {
  const win = new FakeWindow({ maximized: true }), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  const normal = win.getNormalBounds();
  await controller.set('span');
  assert.equal(win.called('unmaximize').length, 1);
  assert.equal(win.maximized, false);
  await controller.set('off');
  assert.equal(win.maximized, true);
  assert.deepEqual(win.called('setBounds').at(-1)[1], normal, 'its normal size is put back before it is maximized');
});

test('sizes in scaled units are turned into the screen\'s pixels and back', async () => {
  const screen = fakeScreen([display(1, 0, 0, 1280, 720), display(2, 1280, 0, 1280, 720)], 1.5), win = new FakeWindow({ bounds: { x: 100, y: 80, width: 1000, height: 700 } });
  const controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span');
  assert.deepEqual(win.called('setContentBounds')[0][1], { x: 0, y: 0, width: 2560, height: 720 }, 'in scaled units: the two monitors together');
  await controller.set('off');
  assert.deepEqual(win.getBounds(), { x: 100, y: 80, width: 1000, height: 700 });
});

test('a window put back at a fractional scale does not grow: what setBounds rounds up is asked for again (found on a real 175% monitor, 2 px a trip)', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  const before = win.getBounds();
  win.rounding = 1;
  for (let trip = 0; trip < 4; trip++) { await controller.set('span'); await controller.set('off'); assert.deepEqual(win.getBounds(), before, 'trip ' + (trip + 1)); }
});

test('a window that comes back at the wrong size on the first try (monitors of different scales) is corrected', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  const before = win.getBounds();
  await controller.set('span');
  win.misscale = 57;
  await controller.set('off');
  assert.deepEqual(win.getBounds(), before);
  assert.ok(win.called('setBounds').length <= 5, 'it does not go on asking: ' + win.called('setBounds').length);
});

test('from the window\'s own fullscreen to a span: it leaves fullscreen first, then stretches', async () => {
  const win = new FakeWindow({ fullscreen: true }), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  assert.equal(controller.mode(), 'single');
  const answer = await controller.set('span');
  assert.deepEqual([answer.ok, answer.mode, win.fullscreen], [true, 'span', false]);
  assert.deepEqual(win.called('setFullScreen'), [['setFullScreen', false]]);
});

test('from a span to the window\'s own fullscreen, and from fullscreen to off', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  await controller.set('span');
  const single = await controller.set('single');
  assert.deepEqual([single.ok, single.mode, win.fullscreen, win.resizable, win.menu, win.onTop], [true, 'single', true, true, true, false]);
  const off = await controller.set('off');
  assert.deepEqual([off.ok, off.mode, win.fullscreen], [true, 'off', false]);
  assert.equal((await controller.set(true)).mode, 'single', 'true asks for the window\'s own fullscreen');
  assert.equal((await controller.set('nonsense')).mode, 'off', 'anything unknown asks for off');
});

test('the window is above the taskbar only while it is the one in use', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  await controller.set('span');
  win.emit('blur'); assert.equal(win.onTop, false, 'another program was clicked: it lets go');
  win.emit('focus'); assert.equal(win.onTop, true); assert.equal(win.called('setAlwaysOnTop').at(-1)[2], 'screen-saver');
  await controller.set('off');
  win.emit('blur'); win.emit('focus');
  assert.equal(win.onTop, false, 'once it is off, blur and focus do nothing');
});

test('a monitor unplugged during a span: the window goes fullscreen on the monitor that is left and the page is told', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  const before = win.getBounds();
  await controller.set('span');
  screen.displays = [left]; screen.emit('display-removed');
  await settle();
  assert.equal(controller.mode(), 'single', 'one monitor: the window\'s own fullscreen, not a normal window');
  assert.deepEqual(win.getBounds(), before);
  assert.deepEqual(win.sent, [['leaf:fullscreen-changed', 'single']]);
  assert.equal(screen.listenerCount('display-removed') + screen.listenerCount('display-added') + screen.listenerCount('display-metrics-changed'), 3, 'the screen is listened to only by the controller (the three display events, in every mode): the span\'s hooks are gone');
});

test('monitors rearranged during a span: the window moves over the new place', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span');
  screen.displays = [left, display(2, 1920, 0, 2560, 1440)]; screen.emit('display-metrics-changed');
  await settle();
  assert.equal(controller.mode(), 'span');
  assert.deepEqual(win.content, { x: 0, y: 0, width: 4480, height: 1080 });
  screen.emit('display-metrics-changed'); await settle();
  assert.equal(win.called('setContentBounds').length, 2, 'a change that moves nothing does not move the window');
});

test('if the window will not take the place, the span fails cleanly and everything is put back', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  win.ignoreContent = true;
  const before = win.getBounds();
  const answer = await controller.set('span');
  assert.deepEqual([answer.ok, answer.mode, answer.reason], [false, 'off', 'failed']);
  assert.equal(answer.message, MESSAGES.failed);
  assert.deepEqual(win.getBounds(), before);
  assert.deepEqual([win.menu, win.resizable, win.movable, win.onTop], [true, true, true, false]);
  assert.equal(win.listenerCount('blur'), 0);
});

test('the window\'s own fullscreen switched on during a span (the menu) ends the span without moving the window', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  await controller.set('span');
  const setBoundsBefore = win.called('setBounds').length;
  win.fullscreen = true; win.emit('enter-full-screen');
  assert.equal(controller.mode(), 'single');
  assert.equal(win.called('setBounds').length, setBoundsBefore, 'the window is not moved while it is fullscreen');
  assert.deepEqual([win.resizable, win.menu, win.onTop], [true, true, false]);
  assert.deepEqual(win.sent.at(-1), ['leaf:fullscreen-changed', 'single']);
});

test('changes are made one at a time, in the order asked', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  const first = controller.set('span'), second = controller.set('off'), third = controller.set('span');
  const answers = await Promise.all([first, second, third]);
  assert.deepEqual(answers.map(a => a.mode), ['span', 'off', 'span']);
  assert.equal(controller.mode(), 'span');
});

test('a closed window: nothing is touched, and a closing window lets go of the screen', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span');
  win.emit('closed');
  assert.equal(screen.listenerCount('display-removed'), 0);
  assert.equal(controller.mode(), 'off');
  const gone = new FakeWindow(); gone.destroyed = true;
  const answer = await createFullscreenController(gone, screen).set('span');
  assert.equal(answer.ok, false); assert.deepEqual(gone.calls, []);
});

test('stretching a window that started on the right monitor still covers both', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow({ bounds: { x: 2200, y: 100, width: 900, height: 600 } }), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span');
  assert.deepEqual(win.content, { x: 0, y: 0, width: 3840, height: 1080 });
  await controller.set('off');
  assert.deepEqual(win.getBounds(), { x: 2200, y: 100, width: 900, height: 600 });
});

// ---- found by the review: real 175% layouts, a monitor unplugged, reloads, the window's own fullscreen ------------------------------------------------------------------

test('monitors whose scaled sizes overlap by a rounding are still neighbours (a real layout at 175%: 1098 wide, the next one starting at 1097)', () => {
  const a = display(1, 0, 0, 1098, 618), b = display(2, 1097, 0, 1098, 618), window = { x: 10, y: 10, width: 800, height: 500 };
  assert.deepEqual(chooseSpanPair([a, b], window).map(d => d.id), [1, 2]);
  assert.deepEqual(spanRect(a.bounds, b.bounds), { x: 0, y: 0, width: 2195, height: 618 });
  assert.ok(chooseSpanPair([display(1, 0, 0, 1098, 618), display(2, 1096, 0, 1098, 618)], window), 'two units of overlap are still a rounding');
  assert.equal(chooseSpanPair([display(1, 0, 0, 1098, 618), display(2, 1095, 0, 1098, 618)], window), null, 'three are a mirror');
});

test('the touching tolerance: 2 units apart are neighbours, 3 are not (side by side and stacked)', () => {
  const a = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.deepEqual(spanRect(a, { x: 1922, y: 0, width: 1920, height: 1440 }), { x: 0, y: 0, width: 3842, height: 1080 });
  assert.deepEqual(spanRect(a, { x: 1923, y: 0, width: 1920, height: 1440 }), { x: 0, y: 0, width: 3843, height: 1440 });
  assert.ok(sharedEdge(a, { x: 1922, y: 0, width: 1920, height: 1440 }) > 0);
  assert.equal(sharedEdge(a, { x: 1923, y: 0, width: 1920, height: 1440 }), 0);
  assert.deepEqual(spanRect(a, { x: 0, y: 1082, width: 2560, height: 1440 }), { x: 0, y: 0, width: 1920, height: 2522 });
  assert.deepEqual(spanRect(a, { x: 0, y: 1083, width: 2560, height: 1440 }), { x: 0, y: 0, width: 2560, height: 2523 });
  assert.deepEqual(spanRect(a, { x: 100, y: 1080, width: 1920, height: 1080 }), { x: 100, y: 0, width: 1820, height: 2160 }, 'stacked with different left edges: the width both have');
});

test('choosing among several monitors: the longest shared edge, then the nearest, and a window on none goes by the nearest monitor', () => {
  const window = { x: 100, y: 100, width: 800, height: 500 };
  // equal shared edges: the nearer one
  assert.deepEqual(chooseSpanPair([display(1, 0, 0, 1920, 1080), display(2, 1920, 0, 1920, 1080), display(3, -1000, 0, 1000, 1080)], window).map(d => d.id), [1, 3]);
  // a stacked neighbour with the whole edge beats a nearer, partial one at the side
  assert.deepEqual(chooseSpanPair([display(1, 0, 0, 1920, 1080), display(2, 1920, 900, 500, 300), display(3, 0, 1080, 1920, 1080)], window).map(d => d.id), [1, 3]);
  // a window on none: the nearest monitor is its own, though another is listed first
  assert.deepEqual(chooseSpanPair([display(9, 5000, 0, 1920, 1080), display(2, 0, 0, 1920, 1080), display(3, 1920, 0, 1920, 1080)], { x: -3000, y: 0, width: 400, height: 300 }).map(d => d.id), [2, 3]);
  // a monitor without a size is not a monitor
  assert.equal(chooseSpanPair([display(1, 0, 0, 1920, 1080), display(9, 1920, 0, 0, 0)], window), null);
});

test('where a window goes back to: its own place while it can be reached, else the middle of the nearest monitor', () => {
  const one = fakeScreen([left]);
  assert.deepEqual(reachableBounds(one, { x: 100, y: 80, width: 1000, height: 700 }), { x: 100, y: 80, width: 1000, height: 700 });
  assert.deepEqual(reachableBounds(one, { x: 2200, y: 100, width: 900, height: 600 }), { x: 510, y: 240, width: 900, height: 600 }, 'the monitor it was on is gone');
  assert.deepEqual(reachableBounds(one, { x: 1880, y: 100, width: 900, height: 600 }), { x: 510, y: 240, width: 900, height: 600 }, '40 units of it on a monitor is not enough to grab it by');
  assert.deepEqual(reachableBounds(one, { x: 1000, y: 100, width: 2000, height: 1500 }), { x: 1000, y: 100, width: 2000, height: 1500 }, 'a big window hanging over an edge can still be reached');
  assert.deepEqual(reachableBounds(one, { x: 5000, y: 5000, width: 3000, height: 2000 }), { x: 0, y: 0, width: 1920, height: 1080 }, 'too big for the monitor: the size of the monitor');
  const bar = fakeScreen([{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]);
  assert.deepEqual(reachableBounds(bar, { x: 4000, y: 0, width: 800, height: 600 }), { x: 560, y: 220, width: 800, height: 600 }, 'centred in the work area (the taskbar is not in it)');
  assert.deepEqual(reachableBounds({ getAllDisplays() { throw new Error('none'); } }, { x: 5, y: 5, width: 10, height: 10 }), { x: 5, y: 5, width: 10, height: 10 });
});

test('a monitor unplugged during a span takes a window that stood on it to the monitor that is left', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow({ bounds: { x: 2200, y: 100, width: 900, height: 600 } }), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span');
  screen.displays = [left]; screen.emit('display-removed'); await settle();
  assert.equal(controller.mode(), 'single');
  assert.deepEqual(win.getBounds(), { x: 510, y: 240, width: 900, height: 600 }, 'not left on coordinates that no longer exist');
});

test('the window\'s own fullscreen switched on during a span (the menu) gives the window back its old place when it is left, by the controller or by itself', async () => {
  for (const how of ['controller', 'itself']) {
    const win = new WindowsFullscreenWindow({ bounds: { x: 100, y: 80, width: 1000, height: 700 } }), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
    const original = win.getBounds();
    await controller.set('span');
    win.before = { ...win.bounds }; win.fullscreen = true; win.emit('enter-full-screen');      // the menu's Toggle Full Screen
    assert.equal(controller.mode(), 'single'); assert.deepEqual(win.sent.at(-1), ['leaf:fullscreen-changed', 'single']);
    if (how === 'controller') await controller.set('off'); else { win.setFullScreen(false); await settle(200); }
    assert.equal(controller.mode(), 'off', how);
    assert.deepEqual(win.getBounds(), original, how + ': back where it was, not on the stretched rectangle');
    assert.deepEqual([win.resizable, win.menu, win.onTop], [true, true, false]);
  }
});

test('the page is told "single" outright when the window enters its own fullscreen during a span, even if the window has not caught up with its own event', async () => {
  const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  await controller.set('span');
  win.emit('enter-full-screen');                                   // isFullScreen() is still false here
  assert.deepEqual(win.sent.at(-1), ['leaf:fullscreen-changed', 'single']);
});

test('asking for the window\'s own fullscreen while spanning first puts the window back, so leaving fullscreen does not return it to the stretched rectangle', async () => {
  const win = new WindowsFullscreenWindow({ bounds: { x: 100, y: 80, width: 1000, height: 700 } }), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  const original = win.getBounds();
  await controller.set('span');
  assert.equal((await controller.set('single')).mode, 'single');
  assert.deepEqual(win.before, original, 'fullscreen was entered from the original place');
  assert.equal((await controller.set('off')).mode, 'off');
  assert.deepEqual(win.getBounds(), original);
});

test('the window is put back asking only as often as needed', async () => {
  const trips = async setup => {
    const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
    await controller.set('span'); setup(win);
    const before = win.called('setBounds').length; await controller.set('off');
    return win.called('setBounds').length - before;
  };
  assert.equal(await trips(() => {}), 1, 'exact at once: asked once');
  assert.equal(await trips(win => { win.misscale = 57; }), 3, 'wrong once: asked again for the difference, then right');
  assert.equal(await trips(win => { win.setBounds = function (rect) { this.calls.push(['setBounds', rect]); }; }), 3, 'a window that does not move at all: asked twice, not four times (and a third time by the fit that follows, for the size the monitor has room for: the span left its frame above the screen)');
  assert.equal(await trips(win => { const set = win.setBounds.bind(win); win.setBounds = rect => set({ ...rect, width: Math.max(rect.width, 1200) }); }), 2, 'a window with a minimum size: once more, then it is left');
});

test('placing the window over the monitors tolerates 8 units of rounding, retries once, and gives up beyond that', async () => {
  const run = async setup => { const win = new FakeWindow(), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 }); setup(win); return { win, answer: await controller.set('span'), controller }; };
  assert.equal((await run(win => { win.oversize = 8; })).answer.ok, true, '8 over is within the tolerance');
  assert.equal((await run(win => { win.oversize = 9; })).answer.ok, false, '9 over is not');
  const retried = await run(win => { win.ignoreFirst = 1; });
  assert.equal(retried.answer.ok, true, 'the first try lands nowhere, the second is right');
  assert.equal(retried.win.called('setContentBounds').length, 2);
  // a change of monitors that leaves the window inside the tolerance does not move it again
  const still = await run(win => { win.oversize = 5; });
  still.win.webContents.emit('did-start-navigation', { isMainFrame: false });
  const screen = fakeScreen([left, right]), win = new FakeWindow(); win.oversize = 5;
  const controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span'); screen.emit('display-metrics-changed'); await settle();
  assert.equal(win.called('setContentBounds').length, 1);
});

test('a placement that fails when the monitors are rearranged puts everything back (the window goes fullscreen on its monitor) and tells the page', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  const before = win.getBounds();
  await controller.set('span');
  win.ignoreContent = true;
  screen.displays = [left, display(2, 1920, 0, 2560, 1440)]; screen.emit('display-metrics-changed');
  await settle(200);
  assert.equal(controller.mode(), 'single');
  assert.deepEqual(win.getBounds(), before);
  assert.deepEqual(win.sent.at(-1), ['leaf:fullscreen-changed', 'single']);
  assert.deepEqual([win.menu, win.resizable, win.movable, win.onTop], [true, true, true, false]);
});

test('a monitor plugged in during a span is noticed, and a burst of changes moves the window once, after the default wait', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen);   // the default wait
  await controller.set('span');
  assert.equal(screen.listenerCount('display-added') + screen.listenerCount('display-removed') + screen.listenerCount('display-metrics-changed'), 3, 'the controller\'s three (the span has none of its own)');
  screen.displays = [left, display(2, 1920, 0, 2560, 1080)];
  screen.emit('display-added'); screen.emit('display-metrics-changed'); screen.emit('display-metrics-changed');
  await settle(120); assert.equal(win.called('setContentBounds').length, 1, 'not yet: it waits for the burst to end');
  await settle(450); assert.equal(win.called('setContentBounds').length, 2, 'once, for the whole burst');
  assert.deepEqual(win.content, { x: 0, y: 0, width: 4480, height: 1080 });
});

test('a page that is reloaded or crashes ends the span (it would start again knowing nothing of it); a frame, a same-page change or the window\'s own fullscreen are left alone', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  const before = win.getBounds();
  await controller.set('span');
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true }); await settle();
  win.webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false }); await settle();
  assert.equal(controller.mode(), 'span', 'an address change within the page, or a frame, is not a reload');
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); await settle();
  assert.equal(controller.mode(), 'off'); assert.deepEqual(win.getBounds(), before); assert.deepEqual(win.sent.at(-1), ['leaf:fullscreen-changed', 'off']);
  await controller.set('span'); win.webContents.emit('render-process-gone'); await settle();
  assert.equal(controller.mode(), 'off', 'a crashed page');
  await controller.set('span'); win.webContents.emit('did-start-navigation', {}, 'http://127.0.0.1/', false, true); await settle();
  assert.equal(controller.mode(), 'off', 'the older positional form of the event');
  const plain = new FakeWindow({ fullscreen: true }); createFullscreenController(plain, screen, { debounceMs: 0 });
  plain.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); await settle();
  assert.deepEqual(plain.calls, [], 'the window\'s own fullscreen stays as it is across a reload');
  win.emit('closed');
  assert.equal(win.webContents.listenerCount('did-start-navigation') + win.webContents.listenerCount('render-process-gone'), 0, 'no listener is left behind');
});

test('a window that started with a hidden menu, fixed size and always on top comes back exactly so (what was saved is put back, not the defaults)', async () => {
  const win = new FakeWindow(); win.menu = false; win.resizable = false; win.movable = false; win.onTop = true;
  const controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  await controller.set('span');
  assert.deepEqual([win.menu, win.resizable, win.movable], [false, false, false]);
  await controller.set('off');
  assert.deepEqual([win.menu, win.resizable, win.movable, win.onTop], [false, false, false, true]);
  assert.deepEqual(win.called('setAlwaysOnTop').at(-1), ['setAlwaysOnTop', true, undefined], 'and the "screen-saver" level is not left behind');
});

test('a maximized window is put back by its normal bounds, not by the whole-screen rectangle it reports while maximized', async () => {
  const win = new FakeWindow({ maximized: true, bounds: { x: 100, y: 80, width: 1000, height: 700 } }), controller = createFullscreenController(win, fakeScreen([left, right]), { debounceMs: 0 });
  assert.deepEqual(win.getBounds(), { x: 0, y: 0, width: 1920, height: 1080 });
  await controller.set('span'); await controller.set('off');
  assert.deepEqual(win.called('setBounds').at(-1)[1], { x: 100, y: 80, width: 1000, height: 700 });
  assert.equal(win.maximized, true);
});

test('a window has one controller, and each window its own', () => {
  const screen = fakeScreen([left, right]), a = new FakeWindow(), b = new FakeWindow();
  assert.equal(controllerFor(a, screen), controllerFor(a, screen));
  assert.notEqual(controllerFor(a, screen), controllerFor(b, screen));
});

// ---- a portrait monitor is narrower than the window's 850 px minimum ---------------------------------------------------------------------------------------------------

test('the smallest a window may be is never more than the monitor has room for (two portrait panels at 175% are 686 wide)', () => {
  const win = new FakeWindow();
  const at = (displays, full) => { fitMinimumSize(win, fakeScreen(displays), full); return win.called('setMinimumSize').at(-1).slice(1); };
  assert.deepEqual(at([{ id: 1, bounds: { x: 0, y: 0, width: 686, height: 1098 }, workArea: { x: 0, y: 0, width: 686, height: 1058 } }]), [686, 620], 'a portrait monitor: its own width');
  assert.deepEqual(at([left]), [850, 620], 'an ordinary monitor: the usual minimum');
  assert.deepEqual(at([display(1, 0, 0, 500, 400)]), [500, 400], 'a very small one: its own size both ways');
  assert.deepEqual(at([left], { width: 900, height: 700 }), [900, 700], 'other wanted sizes are respected');
  assert.deepEqual(at([{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 800, height: 600 } }]), [800, 600], 'the room is the work area (not under the taskbar)');
  const before = win.calls.length;
  const gone = new FakeWindow(); gone.destroyed = true; fitMinimumSize(gone, fakeScreen([left])); assert.deepEqual(gone.calls, []);
  assert.doesNotThrow(() => fitMinimumSize(win, { getDisplayMatching() { throw new Error('no screen'); } }));
  assert.equal(win.calls.length, before, 'and a screen that fails changes nothing');
});

test('the minimum follows the window: when it is made, moved to another monitor, fullscreen or maximized, and when the monitors change; not while stretched over two', async () => {
  const narrow = display(1, 0, 0, 686, 1098), wide = display(2, 686, 0, 1920, 1080);
  const screen = fakeScreen([narrow, wide]), win = new FakeWindow({ bounds: { x: 10, y: 10, width: 600, height: 700 } });
  const last = () => win.called('setMinimumSize').at(-1).slice(1);
  watchMinimumSize(win, screen);
  assert.deepEqual(last(), [686, 620], 'made on the narrow monitor');
  win.bounds = { x: 900, y: 10, width: 1000, height: 700 }; win.emit('moved');
  assert.deepEqual(last(), [850, 620], 'moved to the wide one');
  win.bounds = { x: 10, y: 10, width: 600, height: 700 };
  for (const event of ['moved', 'enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize']) { win.minimum = null; win.emit(event); assert.deepEqual(win.minimum, [686, 620], event); }
  screen.displays = [wide]; win.bounds = { x: 900, y: 10, width: 1000, height: 700 }; win.minimum = null;
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) { win.minimum = null; screen.emit(event); assert.deepEqual(win.minimum, [850, 620], event); }
  // stretched over two monitors: left alone
  screen.displays = [left, right]; win.bounds = { x: 100, y: 80, width: 1000, height: 700 };
  const controller = controllerFor(win, screen, { debounceMs: 0 });
  await controller.set('span');
  const count = win.called('setMinimumSize').length;
  win.emit('moved'); screen.emit('display-metrics-changed');
  assert.equal(win.called('setMinimumSize').length, count, 'no change while spanning');
  await controller.set('off');
  assert.equal(win.called('setMinimumSize').length, count + 1, 'the window is fitted when it has been put back (the monitors may have changed meanwhile)');
  win.emit('moved');
  assert.equal(win.called('setMinimumSize').length, count + 2, 'and again at the next move once it is over');
  win.emit('closed');
  assert.equal(screen.listenerCount('display-added') + screen.listenerCount('display-removed') + screen.listenerCount('display-metrics-changed'), 0, 'no listener left on the screen');
});
test('a window larger than the room its monitor has (1440 x 960 made on a monitor turned to portrait) is made to fit it and moved back inside; a window that fits, or is maximized, fullscreen or minimized, is left alone', () => {
  const portrait = { id: 1, bounds: { x: 0, y: 0, width: 686, height: 1098 }, workArea: { x: 0, y: 0, width: 686, height: 1058 } }, screen = fakeScreen([portrait]);
  const win = new FakeWindow({ bounds: { x: 0, y: 0, width: 1440, height: 960 } });
  fitSizeToArea(win, screen); assert.deepEqual(win.called('setBounds').at(-1)[1], { x: 0, y: 0, width: 686, height: 960 }, 'as wide as the monitor, as high as it was');
  const tall = new FakeWindow({ bounds: { x: 30, y: 200, width: 600, height: 1400 } }); fitSizeToArea(tall, screen); assert.deepEqual(tall.called('setBounds').at(-1)[1], { x: 30, y: 0, width: 600, height: 1058 }, 'too high: as high as the work area (under the taskbar is not room), moved up so that it is inside');
  const edge = new FakeWindow({ bounds: { x: 400, y: 10, width: 600, height: 700 } }); fitSizeToArea(edge, screen); assert.equal(edge.called('setBounds').length, 0, 'a window that is not too large is not touched even when it hangs over the side (it is the person\'s to move)');
  const fits = new FakeWindow({ bounds: { x: 20, y: 20, width: 686, height: 1058 } }); fitSizeToArea(fits, screen); assert.equal(fits.called('setBounds').length, 0, 'exactly the room: nothing to do');
  for (const [name, set] of [['maximized', w => { w.maximized = true; }], ['fullscreen', w => { w.fullscreen = true; }], ['minimized', w => { w.minimized = true; }], ['destroyed', w => { w.destroyed = true; }]]) { const other = new FakeWindow({ bounds: { x: 0, y: 0, width: 1440, height: 960 } }); set(other); fitSizeToArea(other, screen); assert.equal(other.called('setBounds').length, 0, name); }
  const second = { id: 2, bounds: { x: 686, y: 0, width: 1920, height: 1080 }, workArea: { x: 686, y: 0, width: 1920, height: 1040 } }, both = fakeScreen([portrait, second]);
  const onSecond = new FakeWindow({ bounds: { x: 700, y: 10, width: 1440, height: 960 } }); fitSizeToArea(onSecond, both); assert.equal(onSecond.called('setBounds').length, 0, 'on the wide monitor 1440 x 960 is fine');
  const stretched = new FakeWindow({ bounds: { x: 100, y: 20, width: 3000, height: 900 } }); fitSizeToArea(stretched, fakeScreen([left, right])); assert.equal(stretched.called('setBounds').length, 0, 'stretched over two monitors by the person: larger than one monitor but inside the room of both, so it is left alone');
  const hanging = new FakeWindow({ bounds: { x: 100, y: 20, width: 4500, height: 900 } }); fitSizeToArea(hanging, fakeScreen([left, right])); assert.deepEqual(hanging.called('setBounds').at(-1)[1], { x: 1920, y: 20, width: 1920, height: 900 }, 'larger than both together: cut off at the side of every monitor, so it is made to fit the monitor its middle is on (and moved onto it)');
  const away = new FakeWindow({ bounds: { x: 400, y: 10, width: 1440, height: 960 } }); fitSizeToArea(away, screen); assert.deepEqual(away.called('setBounds').at(-1)[1], { x: 0, y: 10, width: 686, height: 960 }, 'made narrower, it is moved left so that its right edge is inside too');
  const twoWide = fakeScreen([left, right]), farLeft = new FakeWindow({ bounds: { x: -400, y: 20, width: 2500, height: 900 } }); fitSizeToArea(farLeft, twoWide); assert.deepEqual(farLeft.called('setBounds').at(-1)[1], { x: 0, y: 20, width: 1920, height: 900 }, 'hangs out to the left of every monitor (and is larger than the one it is mostly on): made to fit it and moved inside');
  const farUp = new FakeWindow({ bounds: { x: 100, y: -400, width: 2500, height: 900 } }); fitSizeToArea(farUp, twoWide); assert.deepEqual(farUp.called('setBounds').at(-1)[1], { x: 0, y: 0, width: 1920, height: 900 }, 'hangs out above every monitor: the same');
  const farDown = new FakeWindow({ bounds: { x: 100, y: 500, width: 2500, height: 900 } }); fitSizeToArea(farDown, twoWide); assert.deepEqual(farDown.called('setBounds').at(-1)[1], { x: 0, y: 180, width: 1920, height: 900 }, 'hangs out below every monitor: moved up until it is inside');
  const snapped = new FakeWindow({ bounds: { x: -8, y: 0, width: 702, height: 1066 } }); fitSizeToArea(snapped, screen); assert.equal(snapped.called('setBounds').length, 0, 'the invisible borders of a window that fills the monitor (8 px each side) are not a window that is cut off');
  const over = new FakeWindow({ bounds: { x: -8, y: 0, width: 720, height: 1066 } }); fitSizeToArea(over, screen); assert.equal(over.called('setBounds').length, 1, 'but 17 px or more past the edge is');  const noDisplayArea = fakeScreen([{ id: 3, bounds: { x: 0, y: 0, width: 800, height: 600 } }]), plain = new FakeWindow({ bounds: { x: 0, y: 0, width: 1000, height: 700 } }); fitSizeToArea(plain, noDisplayArea); assert.deepEqual(plain.called('setBounds').at(-1)[1], { x: 0, y: 0, width: 800, height: 600 }, 'without a work area the whole monitor is the room');
  const before = win.calls.length; assert.doesNotThrow(() => fitSizeToArea(win, { getDisplayMatching() { throw new Error('no screen'); } })); assert.equal(win.calls.length, before, 'a screen that fails changes nothing');
});

test('the window is fitted to its monitor when it is made, when it is moved, and when the monitors change (a monitor that was turned while the window was open); not while it is stretched over two', async () => {
  const portrait = { id: 1, bounds: { x: 0, y: 0, width: 686, height: 1098 }, workArea: { x: 0, y: 0, width: 686, height: 1058 } }, wide = display(2, 686, 0, 1920, 1080);
  const screen = fakeScreen([wide, portrait]), win = new FakeWindow({ bounds: { x: 800, y: 20, width: 1440, height: 960 } });
  watchMinimumSize(win, screen); assert.equal(win.called('setBounds').length, 0, 'made on the wide monitor: it fits');
  screen.displays = [portrait]; win.bounds = { x: 0, y: 0, width: 1440, height: 960 }; screen.emit('display-metrics-changed');
  assert.deepEqual(win.called('setBounds').at(-1)[1], { x: 0, y: 0, width: 686, height: 960 }, 'the monitor was turned: the window is made to fit it');
  screen.displays = [wide, portrait]; win.bounds = { x: 100, y: 20, width: 1440, height: 960 }; win.emit('moved'); const count = win.called('setBounds').length; assert.equal(count, 1, 'moved to the wide monitor: it fits');
  win.bounds = { x: 0, y: 0, width: 600, height: 700 }; win.emit('moved'); assert.equal(win.called('setBounds').length, count, 'a window that fits is not touched');
  const made = new FakeWindow({ bounds: { x: 0, y: 0, width: 1440, height: 960 } }); watchMinimumSize(made, fakeScreen([portrait])); assert.deepEqual(made.called('setBounds').at(-1)[1], { x: 0, y: 0, width: 686, height: 960 }, 'made too large for its monitor: made to fit at once');
  const spanning = fakeScreen([left, right]), wide2 = new FakeWindow({ bounds: { x: 100, y: 80, width: 1000, height: 700 } }); watchMinimumSize(wide2, spanning); const controller = controllerFor(wide2, spanning, { debounceMs: 0 }); await controller.set('span');
  const calls = wide2.called('setBounds').length; wide2.bounds = { x: 0, y: 0, width: 3840, height: 1080 }; wide2.emit('moved'); spanning.emit('display-metrics-changed'); assert.equal(wide2.called('setBounds').length, calls, 'not while it is stretched over two monitors');
});

// ---- the fit, after the review of 1.8.44 -------------------------------------------------------------------------------------
const narrowA = { id: 1, bounds: { x: 0, y: 0, width: 686, height: 1098 }, workArea: { x: 0, y: 0, width: 686, height: 1058 } }, narrowB = { id: 2, bounds: { x: 686, y: 0, width: 687, height: 1098 }, workArea: { x: 686, y: 0, width: 687, height: 1058 } };

test('a window larger than its monitor is cut to it unless each of its four corners is on a monitor (it was the box around all the monitors: next to a bigger monitor the empty desktop under a smaller one counted as room)', () => {
  const laptop = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 816 } }, big = { id: 2, bounds: { x: 1536, y: 0, width: 2560, height: 1440 }, workArea: { x: 1536, y: 0, width: 2560, height: 1400 } };
  const dragged = new FakeWindow({ bounds: { x: 40, y: 20, width: 1440, height: 960 } }); fitSizeToArea(dragged, fakeScreen([laptop, big]));
  assert.deepEqual(dragged.called('setBounds').at(-1)[1], { x: 40, y: 0, width: 1440, height: 816 }, 'a laptop beside a taller monitor: the bottom of the window is over empty desktop, so it is cut to the laptop (it hung 164 px under the edge)');
  const tallA = { id: 1, bounds: { x: 0, y: 0, width: 1000, height: 1000 } }, shortB = { id: 2, bounds: { x: 1000, y: 0, width: 1000, height: 600 } };
  const gap = new FakeWindow({ bounds: { x: 200, y: 100, width: 1600, height: 900 } }); fitSizeToArea(gap, fakeScreen([tallA, shortB]));
  assert.deepEqual(gap.called('setBounds').at(-1)[1], { x: 1000, y: 0, width: 1000, height: 600 }, 'its bottom right corner is under the shorter monitor, on nothing: cut to the monitor its middle is on');
  const fine = new FakeWindow({ bounds: { x: 200, y: 100, width: 1600, height: 500 } }); fitSizeToArea(fine, fakeScreen([tallA, shortB])); assert.equal(fine.called('setBounds').length, 0, 'the same window, not as high: all four corners are on a monitor, so the person has stretched it over both');
  // four monitors of 1000 x 600 in two rows: a window over all of them is left alone; with any one of them gone, the corner that was on it is on nothing and the window is cut
  const grid = [[1, 0, 0], [2, 1000, 0], [3, 0, 600], [4, 1000, 600]].map(([id, x, y]) => ({ id, bounds: { x, y, width: 1000, height: 600 } }));
  const over = () => new FakeWindow({ bounds: { x: 300, y: 100, width: 1400, height: 800 } });
  const all = over(); fitSizeToArea(all, fakeScreen(grid)); assert.equal(all.called('setBounds').length, 0, 'over four monitors');
  for (const [missing, corner] of [[1, 'top left'], [2, 'top right'], [3, 'bottom left'], [4, 'bottom right']]) {
    const cut = over(); fitSizeToArea(cut, fakeScreen(grid.filter(each => each.id !== missing)));
    assert.equal(cut.called('setBounds').length, 1, 'the ' + corner + ' corner is on no monitor: cut'); const [{ width, height }] = cut.called('setBounds').map(call => call[1]); assert.deepEqual([width, height], [1000, 600], corner);
  }
  // the edge: 16 px outside a monitor is still on it (the invisible borders), 17 is not
  const screen = fakeScreen([narrowA]), at = (x, y, width, height) => { const w = new FakeWindow({ bounds: { x, y, width, height } }); fitSizeToArea(w, screen); return w.called('setBounds').length; };
  assert.equal(at(-16, 0, 718, 1058), 0, 'right edge 16 px past the room, left edge 16 px past');
  assert.equal(at(-16, 0, 719, 1058), 1, 'right edge 17 px past');
  assert.equal(at(-17, 0, 719, 1058), 1, 'left edge 17 px past');
  assert.equal(at(0, -16, 700, 1090), 0, 'top 16 px past, bottom 16 px past');
  assert.equal(at(0, -16, 700, 1091), 1, 'bottom 17 px past');
  assert.equal(at(0, -17, 700, 1090), 1, 'top 17 px past');
});

test('the fit also runs for a move or resize that the person did not make with the title bar, a moment after the last of them and never in the middle of a drag; and when the window is shown, brought back from the taskbar or resized', async () => {
  const screen = fakeScreen([narrowA]), win = new FakeWindow({ bounds: { x: 0, y: 0, width: 600, height: 700 } }); watchMinimumSize(win, screen, undefined, 15);
  let want = 0; const expectCalls = (more, message) => { want += more; assert.equal(win.called('setBounds').length, want, message); }, tooBig = () => { win.bounds = { x: 0, y: 0, width: 1440, height: 960 }; };
  tooBig(); win.emit('move'); win.emit('resize'); win.emit('move'); expectCalls(0, 'not at once');
  await settle(60); expectCalls(1, 'a moment after the last one');
  tooBig(); win.emit('move'); await settle(60); expectCalls(1, 'a move alone');
  tooBig(); win.emit('resize'); await settle(60); expectCalls(1, 'a resize alone');
  tooBig(); win.emit('will-move'); win.emit('move'); await settle(60); expectCalls(0, 'not while the person is dragging the window');
  win.emit('moved'); expectCalls(1, 'at once when they let go');
  tooBig(); win.emit('move'); await settle(60); expectCalls(1, 'and what is moved after that is not a drag any more');
  tooBig(); win.emit('will-resize'); win.emit('resize'); await settle(60); expectCalls(0, 'nor while they drag an edge');
  win.emit('resized'); expectCalls(1, 'at once when they let go of it');
  tooBig(); win.emit('resize'); await settle(60); expectCalls(1, 'and a resize after that is not a drag any more');
  await settle(60); expectCalls(0, 'and what was waiting has nothing to do');
  const realNow = Date.now; try {
    let now = 1e12; Date.now = () => now; tooBig(); win.emit('will-move'); win.emit('move'); now += 2900; await settle(60); expectCalls(0, 'a drag that was stopped for less than 3 seconds is still a drag');
    now += 300; await settle(60); expectCalls(1, 'one that has said nothing for longer is over (its end was missed)');
  } finally { Date.now = realNow; }
  win.minimized = true; tooBig(); screen.emit('display-metrics-changed'); expectCalls(0, 'minimized: left alone');
  win.minimized = false; win.emit('restore'); expectCalls(1, 'brought back from the taskbar: fitted then');
  tooBig(); win.emit('show'); expectCalls(1, 'shown');
  tooBig(); win.emit('move'); win.emit('closed'); await settle(60); expectCalls(0, 'a window that has been closed is not fitted');
  const slow = new FakeWindow({ bounds: { x: 0, y: 0, width: 600, height: 700 } }); watchMinimumSize(slow, screen, undefined, 80);
  slow.bounds = { x: 0, y: 0, width: 1440, height: 960 }; slow.emit('move'); await settle(50); slow.emit('move'); await settle(50);
  assert.equal(slow.called('setBounds').length, 0, 'every new move starts the wait again (100 ms after the first, 50 after the second: not yet)');
  await settle(100); assert.equal(slow.called('setBounds').length, 1, 'and it is fitted once, when they have stopped');
});

test('a window that was maximized before a span, whose normal size is too large for the monitors that are left, has a normal size that fits (it is fitted before it is maximized again)', async () => {
  const screen = fakeScreen([narrowA, narrowB]), win = new FakeWindow({ bounds: { x: 0, y: 0, width: 1385, height: 1000 }, maximized: true }), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  assert.equal((await controller.set('span')).mode, 'span'); screen.displays = [narrowA]; screen.emit('display-removed'); await settle(80);
  assert.equal(controller.mode(), 'single'); assert.equal(win.maximized, true, 'maximized again'); assert.equal(win.getNormalBounds().width, 686, 'and the size it comes back to when it is made smaller fits the monitor');
});

test('a window put back at the end of a span is fitted to the monitors that are left (the other monitor went away during the span and the window had been stretched by hand across both)', async () => {
  const screen = fakeScreen([narrowA, narrowB]), win = new FakeWindow({ bounds: { x: 0, y: 0, width: 1385, height: 1000 } });
  watchMinimumSize(win, screen); assert.equal(win.called('setBounds').length, 0, 'stretched across both by the person: left alone');
  const controller = controllerFor(win, screen, { debounceMs: 0 }); assert.equal((await controller.set('span')).mode, 'span');
  screen.displays = [narrowA]; screen.emit('display-removed'); await settle(80);
  assert.equal(controller.mode(), 'single'); assert.deepEqual(win.getBounds(), { x: 0, y: 0, width: 686, height: 1000 }, 'no wider than the monitor that is left');
  assert.deepEqual(win.minimum, [686, 620], 'and it may not be made wider than that');
});

test('a window put back when the window\'s own fullscreen ends (switched on during a span) is fitted to the monitors that are left too', async () => {
  const screen = fakeScreen([narrowA, narrowB]), win = new WindowsFullscreenWindow({ bounds: { x: 0, y: 0, width: 1385, height: 1000 } }), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span'); win.before = { ...win.bounds }; win.fullscreen = true; win.emit('enter-full-screen');
  assert.equal(controller.mode(), 'single'); screen.displays = [narrowA];
  await controller.set('off'); assert.equal(controller.mode(), 'off'); assert.deepEqual(win.getBounds(), { x: 0, y: 0, width: 686, height: 1000 }, 'no wider than the monitor that is left');
});
test('the minimum is lowered before the size is cut (a window cannot be made smaller than its minimum size: cut first, it stays as wide as the old minimum)', () => {
  const screen = fakeScreen([narrowA]), win = new FakeWindow({ bounds: { x: 0, y: 0, width: 1440, height: 960 } }); win.minimum = [850, 620]; win.enforceMinimum = true;
  refit(win, screen); assert.deepEqual([win.getBounds().width, win.minimum[0]], [686, 686], 'as wide as the monitor, and not made wider by the old minimum');
  const plain = new FakeWindow({ bounds: { x: 0, y: 0, width: 600, height: 700 } }); plain.enforceMinimum = true; plain.minimum = [700, 620]; plain.setBounds({ x: 0, y: 0, width: 600, height: 700 }); assert.equal(plain.getBounds().width, 700, 'the stand-in holds a window to its minimum');
});
test('a maximized window whose own fullscreen (switched on during a span) ends on fewer monitors has a normal size that fits too (it is fitted before it is maximized again)', async () => {
  const screen = fakeScreen([narrowA, narrowB]), win = new WindowsFullscreenWindow({ bounds: { x: 0, y: 0, width: 1385, height: 1000 }, maximized: true }), controller = createFullscreenController(win, screen, { debounceMs: 0 });
  await controller.set('span'); win.before = { ...win.bounds }; win.fullscreen = true; win.emit('enter-full-screen'); screen.displays = [narrowA];
  await controller.set('off'); assert.equal(controller.mode(), 'off'); assert.equal(win.maximized, true, 'maximized again'); assert.equal(win.getNormalBounds().width, 686, 'with a normal size that fits the monitor');
});
// ---- the controller's own wait for two monitors ---------------------------------------------------------------------------

const FAST = { poll: 10, patience: 250, giveUp: 500 };   // how often it looks, how long it holds out for the same orientation, when it gives up: quickened

test('a span the person asked for and did not get is not wanted for later: a display event afterwards does not stretch the window or tell the page', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0, wake: FAST });
  win.ignoreContent = true;
  const answer = await controller.set('span');
  assert.deepEqual([answer.ok, answer.mode, answer.reason], [false, 'off', 'failed']);
  const tries = win.called('setContentBounds').length;
  win.ignoreContent = false;
  screen.emit('display-added'); screen.emit('display-metrics-changed');
  await settle(150);
  assert.equal(controller.mode(), 'off', 'the person was told it failed; it does not happen by itself afterwards');
  assert.equal(win.called('setContentBounds').length, tries, 'the window is not touched again');
  assert.deepEqual(win.sent, [], 'and the page is told nothing');
  assert.equal((await controller.set('span')).mode, 'span', 'asking again still works');
});

test('the wait for two monitors keeps trying when an attempt fails (the window still settling after a wake or a hot-plug), and ends in a span', async () => {
  const screen = fakeScreen([left, right]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 0, wake: FAST });
  await controller.set('span');
  screen.displays = [left]; screen.emit('display-removed');
  await settle();
  assert.equal(controller.mode(), 'single', 'one monitor left: the window\'s own fullscreen, and the two monitors are still wanted');
  assert.deepEqual(win.sent, [['leaf:fullscreen-changed', 'single']]);
  const before = win.called('setContentBounds').length;
  win.ignoreFirst = 2;
  screen.displays = [left, right]; screen.emit('display-added');
  await settle(300);
  assert.equal(controller.mode(), 'span', 'the first attempt failed, the next one was made');
  assert.equal(win.called('setContentBounds').length - before, 3, 'the failed attempt (its try and its second try), then the one that worked');
  assert.deepEqual(win.content, { x: 0, y: 0, width: 3840, height: 1080 });
  assert.equal(win.sent[0][1], 'single'); assert.deepEqual(win.sent.at(-1), ['leaf:fullscreen-changed', 'span'], 'and the page is told once it is back (a failed attempt in between puts the window back on its monitor and says so)');
});

// ---- the wiring -----------------------------------------------------------------------------------------------------------

test('the app wires the buttons to the controller: main, preload and the reader', () => {
  const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
  const preload = fs.readFileSync(new URL('../src/preload/preload.cjs', import.meta.url), 'utf8');
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.match(main, /require\('\.\/window-span\.cjs'\)/);
  assert.match(main, /ipcMain\.handle\('leaf:set-fullscreen'[\s\S]{0,600}controllerFor\(target, require\('electron'\)\.screen, \{ power: require\('electron'\)\.powerMonitor \}\)\.set\(requested\)/, 'the controller hears the computer sleep and wake');
  assert.match(main, /BrowserWindow\.fromWebContents\(event\.sender\)/, 'the window that asked, not just any');
  assert.equal(main.split("watchMinimumSize(win, require('electron').screen)").length - 1, 1, 'the library window keeps its minimum within the monitor (a shared library is shown in that same window: there is no second one)');
  assert.match(main, /\{ controllerFor, watchMinimumSize \} = require\('\.\/window-span\.cjs'\)/);
  assert.match(preload, /setFullscreen: mode => ipcRenderer\.invoke\('leaf:set-fullscreen', mode === 'span' \? 'span'/);
  assert.match(preload, /onFullscreenChanged/);
  assert.match(reader, /\$\('reader-fullscreen-2'\)\.onclick=\(\)=>setReaderFullscreen\('toggle-span'\)/);
  assert.match(reader, /\$\('reader-fullscreen'\)\.onclick=\(\)=>setReaderFullscreen\('toggle-single'\)/);
  assert.match(reader, /if\(!window\.leaf\?\.setFullscreen\)\$\('reader-fullscreen-2'\)\.hidden=true/, 'a browser has no such button');
  assert.match(reader, /window\.leaf\.setFullscreen\(wanted\)/);
  assert.match(reader, /toast\(answer\.message\)/, 'a refusal is shown to the reader of the book');
});
