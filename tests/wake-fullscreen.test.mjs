// Run with: node --test
// 1) A book that Leaf reopens where it was left opens fullscreen: across two monitors, else on the one monitor, with no message for the missing monitor.
// 2) The window is kept the way the person chose it across a sleep, a lock, a wake and monitors that come and go: across two monitors when there are two (in the orientation it had), the window's own fullscreen when there
//    is one, and a second monitor that comes up late turns that into the span. No single signal is trusted (Modern Standby may send no power event at all): power events, display events, the window being shown, a program that
//    was frozen (its heartbeat comes late) and the lock all start the same look.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFullscreenController, controllerFor, isChanging, orientationOf, planSpan, setLog } = require('../src/main/window-span.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), srcjs = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../README.md');
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));

const display = (id, x, y, width, height) => ({ id, bounds: { x, y, width, height } });
const portrait = () => [display(1, 0, 0, 1080, 1920), display(2, 1080, 0, 1080, 1920)];
const landscape = () => [display(1, 0, 0, 1920, 1080), display(2, 1920, 0, 1920, 1080)];

function fakeScreen(displays) {
  const screen = new EventEmitter(); screen.displays = displays;
  screen.getAllDisplays = () => screen.displays;
  return screen;
}
class FakeWindow extends EventEmitter {
  constructor() {
    super();
    this.bounds = { x: 100, y: 80, width: 1000, height: 700 }; this.normal = { ...this.bounds }; this.content = { x: 108, y: 111, width: 984, height: 661 };
    this.fullscreen = false; this.onTop = false; this.minimized = false; this.visible = true; this.ignoreContent = false; this.calls = []; this.sent = [];
    this.webContents = Object.assign(new EventEmitter(), { send: (...args) => this.sent.push(args), isDestroyed: () => false });
  }
  isDestroyed() { return false; } isFullScreen() { return this.fullscreen; } isMaximized() { return false; } isMinimized() { return this.minimized; } isVisible() { return this.visible; }
  restore() { this.calls.push(['restore']); this.minimized = false; this.emit('restore'); }
  setFullScreen(on) { this.calls.push(['setFullScreen', on]); this.fullscreen = on; this.emit(on ? 'enter-full-screen' : 'leave-full-screen'); }
  getBounds() { return { ...this.bounds }; } getNormalBounds() { return { ...this.normal }; } getContentBounds() { return { ...this.content }; }
  setBounds(rect) { this.bounds = { ...rect }; this.normal = { ...rect }; this.content = { x: rect.x + 8, y: rect.y + 31, width: rect.width - 16, height: rect.height - 39 }; }
  setContentBounds(rect) { this.calls.push(['setContentBounds', rect]); if (this.ignoreContent) return; this.content = { ...rect }; this.bounds = { x: rect.x - 8, y: rect.y - 31, width: rect.width + 16, height: rect.height + 39 }; }
  isMenuBarVisible() { return true; } setMenuBarVisibility() {} isResizable() { return true; } setResizable() {} isMovable() { return true; } setMovable() {}
  isAlwaysOnTop() { return this.onTop; } setAlwaysOnTop(on) { this.onTop = on; } focus() { this.calls.push(['focus']); }
  covers() { return this.calls.filter(call => call[0] === 'setContentBounds').map(call => call[1]); }
  fullscreens() { return this.calls.filter(call => call[0] === 'setFullScreen').map(call => call[1]); }
  told() { return this.sent.filter(args => args[0] === 'leaf:fullscreen-changed').map(args => args[1]); }
}
const WAKE = { poll: 10, patience: 250, grace: 150, giveUp: 500, beat: 0, disturbance: 120, fallback: 400 };   // (the heartbeat is off unless a test turns it on)
async function spanned(displays, extra = {}) {
  const screen = fakeScreen(displays), win = new FakeWindow(), power = extra.power || new EventEmitter();
  const controller = createFullscreenController(win, screen, { debounceMs: 5, power, wake: { ...WAKE, ...(extra.wake || {}) }, log: extra.log });
  const answer = await controller.set('span'); assert.equal(answer.mode, 'span'); win.calls.length = 0; win.sent.length = 0;
  return { screen, win, power, controller };
}
const show = (screen, displays, event = 'display-metrics-changed') => { screen.displays = displays; screen.emit(event); };
const BOTH_PORTRAIT = { x: 0, y: 0, width: 2160, height: 1920 };

test('orientation of two monitors: portrait, landscape, or mixed; and the plan says which', () => {
  assert.equal(orientationOf(portrait().map(d => d.bounds)), 'portrait'); assert.equal(orientationOf(landscape().map(d => d.bounds)), 'landscape');
  assert.equal(orientationOf([{ width: 1080, height: 1920 }, { width: 1920, height: 1080 }]), 'mixed');
  assert.equal(planSpan(fakeScreen(portrait()), new FakeWindow()).orientation, 'portrait'); assert.equal(planSpan(fakeScreen(landscape()), new FakeWindow()).orientation, 'landscape');
});

test('portrait: the monitors go away in sleep and come back; after the wake the window is stretched over both again, and the page was never told it ended', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('suspend');
  show(screen, [portrait()[0]], 'display-removed'); await wait(30);                      // a monitor goes while the computer sleeps
  assert.equal(controller.mode(), 'span', 'the span is not given up for that'); assert.deepEqual(win.told(), []); assert.deepEqual(win.covers(), [], 'and nothing is laid out over a half-awake desktop');
  show(screen, portrait(), 'display-added'); power.emit('resume'); await wait(80);
  assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'back over both portrait monitors'); assert.equal(controller.mode(), 'span'); assert.deepEqual(win.told(), []);
});

test('landscape: the same, in landscape', async () => {
  const { screen, win, power, controller } = await spanned(landscape());
  power.emit('suspend'); show(screen, [landscape()[1]], 'display-removed'); await wait(20); show(screen, landscape(), 'display-added'); power.emit('resume'); await wait(80);
  assert.deepEqual(win.covers().at(-1), { x: 0, y: 0, width: 3840, height: 1080 }); assert.equal(controller.mode(), 'span');
});

test('the monitors wake in another orientation first and settle back: the window waits and is stretched over the portrait pair, never over the landscape one', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('suspend'); power.emit('resume');
  show(screen, landscape()); await wait(60);                                              // the driver brings them up in the default orientation first
  show(screen, portrait()); await wait(80);
  assert.ok(win.covers().length >= 1 && win.covers().every(rect => rect.width === 2160 && rect.height === 1920), JSON.stringify(win.covers()));
  assert.equal(controller.mode(), 'span');
});

test('monitors that stay in another orientation (turned while the computer slept) are accepted once the wait is over', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('suspend'); power.emit('resume'); show(screen, landscape()); await wait(WAKE.patience + 500);
  assert.deepEqual(win.covers().at(-1), { x: 0, y: 0, width: 3840, height: 1080 }); assert.equal(controller.mode(), 'span');
  assert.deepEqual(win.told(), []);
});

test('with three monitors the window comes back over the same two it was on, not over whichever pair it happens to be nearest after the wake', async () => {
  const three = [display(1, 0, 0, 1080, 1920), display(2, 1080, 0, 1080, 1920), display(3, 2160, 0, 1080, 1920)];
  const { win, power, controller } = await spanned(three);
  const first = win.covers().length; assert.ok(controller.mode() === 'span');
  win.bounds = { x: 2300, y: 100, width: 800, height: 600 };                   // after the wake Windows has put the window on the third monitor
  power.emit('suspend'); power.emit('resume'); await wait(60);
  const target = win.covers().at(-1);
  assert.ok(first >= 0 && target && target.width === 2160 && target.x < 2160 && target.x + target.width <= 2160 + 2160, JSON.stringify(target));
  assert.deepEqual(target, BOTH_PORTRAIT, 'monitors 1 and 2, the pair it was on');
});

test('a wake with no sleep event first (a lock, a driver reset) also re-stretches the window', async () => {
  const { screen, win, power } = await spanned(portrait());
  show(screen, portrait()); power.emit('resume'); await wait(60); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
  win.calls.length = 0; power.emit('lock-screen'); power.emit('unlock-screen'); await wait(60); assert.ok(win.covers().length >= 1, 'unlocking looks again');
});

test('monitors that do not come back: after the grace the window goes fullscreen on the monitor there is (never to a normal window), and the page is told; a monitor that comes later takes it back over both', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('suspend'); show(screen, [portrait()[0]], 'display-removed'); power.emit('resume'); await wait(WAKE.giveUp + 300);
  assert.equal(controller.mode(), 'single'); assert.deepEqual(win.told(), ['single']); assert.equal(win.onTop, false); assert.equal(controller.wantedMode(), 'span', 'two monitors are still wanted');
  show(screen, portrait(), 'display-added'); await wait(300);
  assert.equal(controller.mode(), 'span', 'the second monitor was a long time coming'); assert.deepEqual(win.told(), ['single', 'span']); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
});

test('the person leaves the span (button, Esc) while the monitors are still coming back: nothing stretches the window afterwards', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('suspend'); show(screen, [portrait()[0]], 'display-removed'); power.emit('resume'); await wait(20);
  await controller.set('off'); show(screen, portrait(), 'display-added'); await wait(WAKE.patience + 100);
  assert.deepEqual(win.covers(), [], 'no cover after "off"'); assert.equal(controller.mode(), 'off'); assert.equal(controller.wantedMode(), 'off');
});

test('without a sleep a monitor that goes (unplugging) puts the window fullscreen on the other at once; a window that was never made fullscreen ignores sleep entirely', async () => {
  const unplugged = await spanned(portrait()); show(unplugged.screen, [portrait()[0]], 'display-removed'); await wait(60);
  assert.equal(unplugged.controller.mode(), 'single'); assert.deepEqual(unplugged.win.told(), ['single']);
  const screen = fakeScreen(portrait()), win = new FakeWindow(), power = new EventEmitter(); const idle = createFullscreenController(win, screen, { power, wake: WAKE });
  power.emit('suspend'); power.emit('resume'); show(screen, [portrait()[0]], 'display-removed'); await wait(60); assert.deepEqual(win.covers(), []); assert.deepEqual(win.fullscreens(), []); assert.equal(idle.mode(), 'off');
});

// ---------------------------------------------------------------------------------------------------- the lid: the monitors change with no sleep, Windows puts the window on one screen
test('laptop lid closed and opened (monitors go and come back, no power event): the window is fullscreen on the one monitor meanwhile, and comes back over both by itself', async () => {
  const { screen, win, controller } = await spanned(portrait());
  show(screen, [portrait()[0]], 'display-removed'); await wait(40);
  assert.equal(controller.mode(), 'single'); assert.deepEqual(win.told(), ['single']);
  show(screen, portrait(), 'display-added'); await wait(250);
  assert.equal(controller.mode(), 'span'); assert.deepEqual(win.told(), ['single', 'span'], 'and the page is told it is back'); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
});

test('Windows brings the monitors back with new identities, and in the default orientation first: the window waits for portrait', async () => {
  const { screen, win, controller } = await spanned(portrait());
  show(screen, [portrait()[0]], 'display-removed'); await wait(40);
  show(screen, [display(11, 0, 0, 1920, 1080), display(12, 1920, 0, 1920, 1080)], 'display-added'); await wait(50);          // landscape first, other ids
  show(screen, [display(11, 0, 0, 1080, 1920), display(12, 1080, 0, 1080, 1920)]); await wait(250);
  assert.equal(controller.mode(), 'span'); assert.ok(win.covers().every(rect => rect.width === 2160 && rect.height === 1920), JSON.stringify(win.covers()));
});

test('what the person ended stays ended: the buttons, a reload of the page, the menu\'s own fullscreen, a window that never stretched', async () => {
  const ended = await spanned(portrait()); await ended.controller.set('off'); show(ended.screen, portrait(), 'display-added'); await wait(60);
  assert.equal(ended.controller.mode(), 'off', 'turned off with the button');
  const single = await spanned(portrait()); await single.controller.set('single'); show(single.screen, portrait(), 'display-added'); await wait(60);
  assert.deepEqual(single.win.covers(), [], 'the one-monitor fullscreen button ended it'); assert.equal(single.controller.mode(), 'single');
  const reloaded = await spanned(portrait()); reloaded.win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); await wait(30);
  show(reloaded.screen, portrait(), 'display-added'); await wait(60); assert.equal(reloaded.controller.mode(), 'off', 'the page started again knowing nothing of the span'); assert.equal(reloaded.controller.wantedMode(), 'off');
  const never = new FakeWindow(), screen = fakeScreen(portrait()); const c = createFullscreenController(never, screen, { debounceMs: 5, wake: WAKE, power: new EventEmitter() });
  show(screen, portrait(), 'display-added'); await wait(60); assert.equal(c.mode(), 'off'); assert.deepEqual(never.covers(), []);
  const menu = await spanned(portrait()); menu.win.fullscreen = true; menu.win.emit('enter-full-screen'); await wait(20);
  show(menu.screen, portrait(), 'display-added'); await wait(60); assert.deepEqual(menu.win.covers(), [], 'the window\'s own fullscreen (the menu) is what the person chose'); assert.equal(menu.controller.wantedMode(), 'single');
});

test('a wake after the stretch was lost (the lid) stretches the window again; with only one monitor it is fullscreen on it, and it keeps looking until the monitors come', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  show(screen, [portrait()[0]], 'display-removed'); await wait(40); assert.equal(controller.mode(), 'single');
  power.emit('resume'); await wait(60); assert.equal(controller.mode(), 'single', 'one monitor: fullscreen on it, not a normal window');
  show(screen, portrait(), 'display-added'); await wait(200); assert.equal(controller.mode(), 'span'); assert.deepEqual(win.told(), ['single', 'span']);
  // and the wake alone is enough when the monitors came back without a word (no display event was heard)
  show(screen, [portrait()[0]], 'display-removed'); await wait(200); assert.equal(controller.mode(), 'single');
  screen.displays = portrait(); power.emit('resume'); await wait(200); assert.equal(controller.mode(), 'span', 'the wake itself looks for two monitors');
});

test('the controller lets go of the screen and the power events when its window is closed', async () => {
  const { win, power, screen } = await spanned(portrait());
  assert.equal(power.listenerCount('resume'), 1); assert.equal(screen.listenerCount('display-added'), 1);
  win.emit('closed'); assert.equal(power.listenerCount('resume') + power.listenerCount('suspend') + power.listenerCount('lock-screen') + power.listenerCount('unlock-screen'), 0);
  assert.equal(screen.listenerCount('display-added') + screen.listenerCount('display-removed') + screen.listenerCount('display-metrics-changed'), 0);
  assert.equal(win.listenerCount('show') + win.listenerCount('restore') + win.listenerCount('leave-full-screen'), 0, 'and nothing is left on the window');
});

test('wired: the app gives the controller the computer\'s power events', () => {
  assert.match(main, /controllerFor\(target, require\('electron'\)\.screen, \{ power: require\('electron'\)\.powerMonitor \}\)\.set\(requested\)/);
});

// ---------------------------------------------------------------------------------------------------- the window's own fullscreen across a wake, and the other signals
test('the window\'s own fullscreen (the 1 button) is kept across a wake: a window still in it is left alone; one that the system took out of it at the wake is put back', async () => {
  const screen = fakeScreen(portrait()), win = new FakeWindow(), power = new EventEmitter();
  const controller = createFullscreenController(win, screen, { debounceMs: 5, power, wake: WAKE });
  await controller.set('single'); assert.equal(controller.mode(), 'single'); win.calls.length = 0; win.sent.length = 0;
  power.emit('suspend'); power.emit('resume'); await wait(60);
  assert.deepEqual(win.fullscreens(), [], 'still fullscreen: nothing is done');
  win.fullscreen = false; win.emit('leave-full-screen'); await wait(120);                   // the system took it out, right at the wake
  assert.equal(controller.mode(), 'single', 'put back'); assert.equal(win.told().at(-1), 'single'); assert.deepEqual(win.fullscreens(), [true]);
});

test('a fullscreen that the person leaves (the menu), a while after anything happened, is left: it is not put back', async () => {
  const screen = fakeScreen(portrait()), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  await controller.set('single'); await wait(WAKE.disturbance + 100); win.calls.length = 0;
  win.fullscreen = false; win.emit('leave-full-screen'); await wait(100);
  assert.equal(controller.wantedMode(), 'off'); assert.equal(controller.mode(), 'off'); assert.deepEqual(win.fullscreens(), []);
});

test('a book opened on one monitor (the span is refused, the page asks for the window\'s own fullscreen at once) takes the second monitor when it comes up; the 1 button and a refused 2 button do not', async () => {
  const screen = fakeScreen([portrait()[0]]), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  assert.equal((await controller.set('span')).ok, false); await controller.set('single');   // the page's two requests, one after the other
  assert.equal(controller.mode(), 'single'); assert.equal(controller.wantedMode(), 'span', 'a book opens across two monitors when there are two');
  show(screen, portrait(), 'display-added'); await wait(250);
  assert.equal(controller.mode(), 'span'); assert.equal(win.told().at(-1), 'span');
  const chosen = fakeScreen([portrait()[0]]), one = new FakeWindow(), c1 = createFullscreenController(one, chosen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  await c1.set('single'); show(chosen, portrait(), 'display-added'); await wait(100); assert.equal(c1.mode(), 'single', 'the 1 button: one monitor is what was asked for'); assert.deepEqual(one.covers(), []);
  const later = fakeScreen([portrait()[0]]), two = new FakeWindow(), c2 = createFullscreenController(two, later, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  assert.equal((await c2.set('span')).ok, false); await wait(WAKE.fallback + 100); await c2.set('single');
  assert.equal(c2.wantedMode(), 'single', 'the 2 button was refused and the 1 button pressed afterwards: that is a choice'); show(later, portrait(), 'display-added'); await wait(100); assert.equal(c2.mode(), 'single');
});

test('after a wake with one monitor the window waits for a second one for the grace, then is fullscreen on the one it has; the page is never told "off"', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('suspend'); show(screen, [portrait()[0]], 'display-removed'); power.emit('resume');
  await wait(60); assert.equal(controller.mode(), 'span', 'a second monitor may still come up: the window is left as it is for the grace'); assert.deepEqual(win.told(), []);
  await wait(400); assert.equal(controller.mode(), 'single'); assert.deepEqual(win.told(), ['single']);
});

test('no sleep event and no display event at all, but the program was frozen (its heartbeat comes late): that is a wake, and the window is put back', async () => {
  const { win } = await spanned(portrait(), { wake: { beat: 10, gap: 60 } });
  win.content = { x: 300, y: 200, width: 700, height: 500 };                    // Windows moved the window while nothing ran
  const end = Date.now() + 130; while (Date.now() < end) { /* the process is frozen: its timers come late */ }
  await wait(150);
  assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
});

test('nothing is laid out while the computer is locked, not even the fall back to one monitor; unlocking puts the window back', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  power.emit('lock-screen'); show(screen, [portrait()[0]], 'display-removed'); await wait(WAKE.grace + 150);
  assert.equal(controller.mode(), 'span'); assert.deepEqual(win.told(), []); assert.deepEqual(win.covers(), []);
  show(screen, portrait(), 'display-added'); power.emit('unlock-screen'); await wait(100);
  assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT); assert.equal(controller.mode(), 'span');
});

test('nothing is laid out between the sleep and the wake: a window that Windows has moved stays where it is until the wake, and is put back then', async () => {
  const { win, power } = await spanned(portrait());
  power.emit('suspend'); win.content = { x: 100, y: 120, width: 700, height: 600 }; await wait(100);
  assert.deepEqual(win.covers(), [], 'asleep: left alone');
  power.emit('resume'); await wait(100); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'awake: put back');
});
test('the system\'s own word for a locked session counts too (a lock that sent no event), and ending it starts a look', async () => {
  let idle = 'locked'; const power = Object.assign(new EventEmitter(), { getSystemIdleState: () => idle });
  const { screen, win, controller } = await spanned(portrait(), { power, wake: { beat: 10, gap: 100000, watch: 100 } });
  show(screen, [portrait()[0]], 'display-removed'); await wait(WAKE.grace + 150); assert.equal(controller.mode(), 'span', 'locked: nothing is done');
  show(screen, portrait(), 'display-added'); idle = 'active'; await wait(120);
  assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
});

test('a window that was reset with no word (the watchdog): measured every few beats against what was chosen, and put right after two wrong measures', async () => {
  const { win } = await spanned(portrait(), { wake: { beat: 10, gap: 100000, watch: 2 } });
  win.content = { x: 400, y: 300, width: 600, height: 400 };
  await wait(300); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'the span is put back');
  const screen = fakeScreen(portrait()), fs1 = new FakeWindow(), controller = createFullscreenController(fs1, screen, { debounceMs: 5, power: new EventEmitter(), wake: { ...WAKE, beat: 10, gap: 100000, watch: 2 } });
  await controller.set('single'); fs1.fullscreen = false; await wait(300); assert.equal(fs1.fullscreen, true, 'and a fullscreen that was lost without an event is entered again');
  const rightWindow = await spanned(portrait(), { wake: { beat: 10, gap: 100000, watch: 2 } }); await wait(200); assert.deepEqual(rightWindow.win.covers(), [], 'a window that is right is never touched');
});

test('what is not possible is not tried for ever: a window that will not take the place is tried a few seconds apart, then at growing intervals, is left fullscreen on its monitor, and is not tried again once the look is over; a new change looks again', async () => {
  const { screen, win } = await spanned(portrait(), { wake: { giveUp: 300 } });
  win.ignoreContent = true;
  show(screen, [display(1, 0, 0, 1080, 1920), display(2, 1080, 0, 1080, 1200)]); await wait(900);          // rearranged: the span must move, and the window will not take it
  const tries = win.covers().length; assert.ok(tries >= 4 && tries <= 14, 'tried ' + tries + ' times'); assert.equal(win.fullscreen, true, 'and left fullscreen on its monitor');
  await wait(400); assert.equal(win.covers().length, tries, 'and not again by itself once the look is over');
  win.ignoreContent = false; show(screen, portrait()); await wait(150); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'a new change looks again');
});

test('the look ends: a minute and a half after the last disturbance (500 ms here) it stops, and a window that is right is not touched in between', async () => {
  const { screen, win } = await spanned(portrait());
  show(screen, portrait()); await wait(WAKE.giveUp + 400); const calls = win.calls.length;
  await wait(300); assert.equal(win.calls.length, calls, 'nothing more happens'); assert.deepEqual(win.covers(), [], 'and a change that moves nothing moved nothing');
});

test('a minimized or hidden window is left alone; showing it looks again', async () => {
  const { screen, win, power, controller } = await spanned(portrait());
  win.minimized = true; power.emit('suspend'); show(screen, [portrait()[0]], 'display-removed'); power.emit('resume'); await wait(WAKE.grace + 200);
  assert.equal(controller.mode(), 'span'); assert.deepEqual(win.told(), []);
  win.minimized = false; show(screen, portrait(), 'display-added'); win.emit('restore'); await wait(100);
  assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
});

test('what the controller hears and does is written to a log (its own, or the one the app sets), for a wake that does not go well to be understood', async () => {
  const lines = [], { screen, power } = await spanned(portrait(), { log: (kind, data) => lines.push([kind, data]) });
  const win2 = new FakeWindow(), screen2 = fakeScreen(portrait()), power2 = new EventEmitter(), shared = [];
  setLog((kind, data) => shared.push(kind));
  try {
    const c = createFullscreenController(win2, screen2, { debounceMs: 5, power: power2, wake: WAKE });
    await c.set('span'); power2.emit('resume'); show(screen2, [portrait()[0]], 'display-removed'); await wait(WAKE.giveUp + 300);
    assert.ok(shared.includes('asked') && shared.includes('resume') && shared.includes('put back'), JSON.stringify(shared));
  } finally { setLog(null); }
  power.emit('resume'); show(screen, [portrait()[0]], 'display-removed'); await wait(300);
  const kinds = lines.map(line => line[0]); assert.ok(kinds.includes('resume') && kinds.includes('monitors changed'), JSON.stringify(kinds));
  assert.ok(lines.every(line => typeof line[1] === 'object') && lines.some(line => line[1].displays), 'with the monitors as they were then');
});

// ---------------------------------------------------------------------------------------------------- what the review of the controller found
test('a rotation of the monitors while the computer is awake (the same monitors, turned) refits the span at once; a change of WHICH monitors are there waits for the orientation it had', async () => {
  const { screen, win } = await spanned(landscape());
  show(screen, [display(1, 0, 0, 1080, 1920), display(2, 1080, 0, 1080, 1920)]); await wait(80);           // both turned to portrait, the same identities: only display-metrics-changed
  assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'refitted at once (the wait for an orientation is 250 ms here)');
  const other = await spanned(landscape());
  show(other.screen, [display(7, 0, 0, 1080, 1920), display(8, 1080, 0, 1080, 1920)], 'display-added'); await wait(80);   // other identities: monitors came, they were not turned
  assert.deepEqual(other.win.covers(), [], 'they may be waking in their default orientation: it waits');
});

test('a span that was refused because the window would not take the place is not wished for later: the single the page asks next is a choice (only a missing second monitor is waited for)', async () => {
  const screen = fakeScreen(portrait()), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  win.ignoreContent = true; const answer = await controller.set('span'); assert.equal(answer.reason, 'failed'); win.ignoreContent = false;
  await controller.set('single'); assert.equal(controller.wantedMode(), 'single');
  const before = win.covers().length; show(screen, portrait(), 'display-added'); await wait(100); assert.equal(controller.mode(), 'single'); assert.equal(win.covers().length, before, 'nothing stretches it by itself later');
});

test('a refusal that lasts a few seconds after a wake is outlived: the span is tried again at growing intervals and takes the window once the refusal is over', async () => {
  const kinds = [], { win, power, controller } = await spanned(portrait(), { wake: { giveUp: 1500 }, log: kind => kinds.push(kind) });
  win.content = { x: 100, y: 120, width: 700, height: 600 }; win.ignoreContent = true; power.emit('suspend'); power.emit('resume'); await wait(150);      // Windows moved the window and will not take it back yet
  assert.ok(kinds.includes('cover missed') && kinds.includes('put back'), 'the first try was refused: ' + kinds.join(', ')); assert.ok(win.fullscreens().includes(true), 'and the window was left fullscreen on its monitor'); win.ignoreContent = false;
  await wait(1200); assert.equal(controller.mode(), 'span'); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT);
});

test('the window that the watchdog cannot put right is retried twice, not for ever (a real disturbance starts the count again)', async () => {
  const { screen, win } = await spanned(portrait(), { wake: { beat: 10, gap: 100000, watch: 2, giveUp: 100 } });
  win.ignoreContent = true; win.content = { x: 400, y: 300, width: 600, height: 400 };
  await wait(1500); const first = win.covers().length; assert.ok(first >= 2 && first <= 60, 'tried ' + first + ' covers');
  await wait(600); assert.equal(win.covers().length, first, 'and no more');
  win.ignoreContent = false; show(screen, portrait()); await wait(300); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'a new change starts again');
});

test('while the controller changes the window\'s own fullscreen itself it says so (main.cjs does not tell the page of the events of that: an Esc between two of them closed the book); the person\'s own change is not hidden', async () => {
  const screen = fakeScreen(portrait()), win = new FakeWindow(), controller = controllerFor(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  await controller.set('span'); show(screen, [portrait()[0]], 'display-removed'); await wait(80); assert.equal(controller.mode(), 'single'); assert.equal(isChanging(win), false, 'quiet when nothing is going on');
  const seen = []; win.on('leave-full-screen', () => seen.push(['leave', isChanging(win)])); win.on('enter-full-screen', () => seen.push(['enter', isChanging(win)]));
  show(screen, portrait(), 'display-added'); await wait(250);
  assert.equal(controller.mode(), 'span'); assert.ok(seen.length >= 1 && seen.every(entry => entry[1] === true), JSON.stringify(seen)); assert.equal(isChanging(win), false, 'and over');
  const mine = []; await controller.set('single'); win.removeAllListeners('leave-full-screen'); win.on('leave-full-screen', () => mine.push(isChanging(win)));
  await wait(WAKE.disturbance + 100); win.fullscreen = false; win.emit('leave-full-screen'); await wait(50); assert.deepEqual(mine, [false], 'the person\'s own (the menu) is told as it is');
  assert.equal(isChanging(new FakeWindow()), false, 'a window with no controller');
});

test('a page that is reloaded while a request is being answered has dropped the choice: what the request ends in does not bring it back', async () => {
  const screen = fakeScreen(portrait()), win = new FakeWindow(), controller = createFullscreenController(win, screen, { debounceMs: 5, power: new EventEmitter(), wake: WAKE });
  const set = win.setContentBounds.bind(win); win.setContentBounds = rect => { set(rect); win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); };   // the page goes while the window is being stretched
  await controller.set('span'); await wait(80);
  assert.equal(controller.wantedMode(), 'off'); assert.equal(controller.mode(), 'off', 'the span the reloaded page knows nothing of is ended');
});

test('a window that Windows minimized within moments of a disturbance is restored, to be put right like any other; a minimize at any other time is the person\'s and stays', async () => {
  const { win, power, controller } = await spanned(portrait());
  power.emit('suspend'); win.minimized = true; win.emit('minimize'); power.emit('resume'); await wait(200);
  assert.equal(win.minimized, false, 'brought back'); assert.deepEqual(win.calls.filter(call => call[0] === 'restore').length, 1); assert.equal(controller.mode(), 'span');
  await wait(WAKE.disturbance + WAKE.giveUp + 200); win.minimized = true; win.emit('minimize'); await wait(200);
  assert.equal(win.minimized, true, 'the person\'s own minimize is left');
  const late = await spanned(portrait()); late.win.minimized = true; late.win.emit('minimize'); late.power.emit('suspend'); late.power.emit('resume'); await wait(200);
  assert.equal(late.win.minimized, false, 'a disturbance heard just after Windows minimized the window brings it back too');
});

test('an unlock that sent no event is noticed by the heartbeat (the session is not locked any more): the lock that was heard is over, and the window is put back at once', async () => {
  let idle = 'locked'; const power = Object.assign(new EventEmitter(), { getSystemIdleState: () => idle });
  const { win } = await spanned(portrait(), { power, wake: { beat: 10, gap: 100000, watch: 100, giveUp: 5000 } });
  power.emit('lock-screen'); win.content = { x: 100, y: 120, width: 700, height: 600 }; await wait(80); assert.deepEqual(win.covers(), [], 'locked: left alone');
  idle = 'active'; await wait(120); assert.deepEqual(win.covers().at(-1), BOTH_PORTRAIT, 'unlocked: put back at once, not at the end of the look');
});

test('a missed placement is written to the log with where it landed (at mixed scales a window can land off)', async () => {
  const lines = [], { screen, win } = await spanned(portrait(), { log: (kind, data) => lines.push([kind, data]), wake: { giveUp: 100 } });
  win.ignoreContent = true; show(screen, [display(1, 0, 0, 1080, 1920), display(2, 1080, 0, 1080, 1200)]); await wait(300);
  const missed = lines.filter(line => line[0] === 'cover missed'); assert.ok(missed.length >= 1 && missed[0][1].target && missed[0][1].got, JSON.stringify(lines.map(line => line[0])));
});

test('wired: the app keeps wake-log.txt (the last 300 lines) and hands the controller its log; the README says the window is kept across a wake', () => {
  assert.ok(main.includes("const wakeLogPathFor = () => path.join(path.dirname(statePath), 'wake-log.txt');") && main.includes("require('./window-span.cjs').setLog(wakeLog);"));
  assert.ok(main.includes('wakeLogLines.splice(0, wakeLogLines.length - 300)'));
  assert.match(readme, /wake-log\.txt/); assert.match(readme, /\(1\.8\.72\)/);
});

// ---------------------------------------------------------------------------------------------------- every book opens fullscreen
// The window is made fullscreen FIRST and the book loads after (a book is laid out at its final size: an EPUB resized after it was shown can land a few pages early).
function openHarness({ answers, leaf = true, throws = false, wanted = 'off' }) {
  const slice = (from, to) => { const s = reader.indexOf(from), e = reader.indexOf(to, s); assert.ok(s > 0 && e > s, from); return reader.slice(s, e); };
  const log = [], state = { mode: wanted };
  const code = slice('let rotatingBook=false,enteringBook=null;', '// --- Slow-loading log') + '\nreturn enterBookFullscreen;';
  const enter = new Function('fullscreenWanted', 'window', 'setReaderFullscreen', 'currentFullscreenMode', 'fullscreenQueue', code)(
    wanted, leaf ? { leaf: { setFullscreen() {} } } : {},
    async (request, quiet) => { log.push(['fullscreen', request, quiet]); if (throws) throw new Error('x'); state.mode = answers.shift(); }, () => state.mode, Promise.resolve());
  return { enter, log, state };
}
// (wantedNow is the page's fullscreenWanted, handed in as a parameter of the same name in the cut function)
const enterWith = opts => { const h = openHarness(opts); return { ...h, run: () => h.enter() }; };

test('a book that is opened is made fullscreen across two monitors', async () => {
  const h = enterWith({ answers: ['span'] }); await h.run();
  assert.deepEqual(h.log, [['fullscreen', 'span', true]]); assert.equal(h.state.mode, 'span');
});

test('with no second monitor (the stretch is refused) it goes fullscreen on the one monitor, and says nothing', async () => {
  const h = enterWith({ answers: ['off', 'single'] }); await h.run();
  assert.deepEqual(h.log, [['fullscreen', 'span', true], ['fullscreen', 'single', true]], 'quiet both times: no pop-up about a second monitor'); assert.equal(h.state.mode, 'single');
});

test('a window that is fullscreen already (a book replaced by another), a page with no app (a phone) and a window that refuses are left alone', async () => {
  const already = enterWith({ answers: [], wanted: 'span' }); await already.run(); assert.deepEqual(already.log, [], 'no change of fullscreen when one book replaces another');
  const phone = enterWith({ answers: [], leaf: false }); await phone.run(); assert.deepEqual(phone.log, []);
  const refuses = enterWith({ answers: ['off', 'off'] }); await refuses.run(); assert.equal(refuses.state.mode, 'off');
});

test('wired: openReader enters fullscreen before it loads; replacing a book keeps it; the tail that ends fullscreen without a book waits for the book to open', () => {
  assert.match(reader, /export async function openReader\(book(?:,options=\{\})?\)\{\n  readClock\.settle\(\);captureReadingPosition\(\);[^\n]*bookOpening=true;await enterBookFullscreen\(\);if\(generation!==readerGeneration\)return;startLoadWatch\(book\);/);
  assert.ok(reader.includes("$('reader-backdrop').classList.add('open');document.body.classList.add('reader-open');bookOpening=false;"), 'the book is open: the tail applies again');
  assert.ok(reader.includes("if(fullscreenWanted!=='off'&&!bookOpening&&!$('reader-backdrop').classList.contains('open'))setReaderFullscreen('off');"));
  assert.ok(reader.includes('if(open)closeReader({keepFullscreen:true});') && reader.includes('bookOpening=false;if(options?.keepFullscreen);else if(fullscreenWanted'), 'a book replaced by another stays fullscreen');
  assert.doesNotMatch(reader, /openResumedBook/); assert.match(srcjs, /closeControls\(\);openReaderFromOutside\(request\.book\);\}\);/);
});

test('the pop-up about too few monitors is only for the button, not for the reopened book', () => {
  const slice = (from, to) => { const s = reader.indexOf(from), e = reader.indexOf(to, s); return reader.slice(s, e); };
  const code = slice('function nextFullscreenMode(', 'function syncFullscreenButtons(') + slice('async function applyFullscreen(', '// Changes are made one after the other') + '\nreturn applyFullscreen;';
  const toasts = [], make = quiet => new Function('window', 'toast', 'readerFullscreen', 'readerFullscreenSpan', 'syncFullscreenButtons', 'currentFullscreenMode', code.replace(/readerFullscreen=mode!=='off';readerFullscreenSpan=mode==='span';/, ''))(
    { leaf: { setFullscreen: async () => ({ ok: false, mode: 'off', message: 'Fewer than 2 monitors detected.' }) } }, text => toasts.push(text), false, false, () => {}, () => 'off');
  return make()('span').then(() => make()('span', true)).then(() => assert.deepEqual(toasts, ['Fewer than 2 monitors detected.'], 'once: the button says it, the reopened book does not'));
});

test('wired: the fullscreen request can be quiet; the README says every book opens fullscreen', () => {
  assert.ok(reader.includes('async function applyFullscreen(request,quiet){') && reader.includes('function setReaderFullscreen(request,quiet){') && reader.includes('applyFullscreen(request,quiet)'));
  assert.match(readme, /Every book opens fullscreen/); assert.match(readme, /after the computer sleeps/);
});
