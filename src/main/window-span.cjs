'use strict';
// Fullscreen for the reader, in three modes:
//   'off'    the window as it was
//   'single' the window's own fullscreen, on the monitor it is on
//   'span'   one borderless-looking window stretched across two monitors that sit side by side (or one above the other)
//
// Electron's own fullscreen is tied to one monitor: while a window is fullscreen, setBounds() is ignored. So a span is an ordinary window whose CLIENT area is moved over
// the two monitors; its title bar ends up just above the top edge of the screen (where nothing can see it) and its menu bar is hidden. While it is the window in use it is
// kept above the taskbar, and when another program is used it is let go, as a fullscreen window is.
//
// Which two monitors: the one the window is mostly on, and the monitor next to it that shares the longest edge with it. Where the two are not the same size the window
// covers the stretch both have (two monitors side by side of different heights: the shorter height), so that nothing of the window, the footer above all, falls where
// there is no screen. Mirrored monitors show one picture and count as one.

const EDGE_TOUCH = 2;            // two monitors are next to each other when their edges are this many pixels apart or less
const EVENT_WAIT = 1500;         // the longest wait for the window to report that it has entered or left a state
const SETTLE = 60;               // a moment for the window to finish changing state before it is measured
const SIZE_TOLERANCE = 8;        // how far, in pixels, the window may be from the place asked for before the stretch counts as failed
// After a disturbance (sleep, wake, a lock, monitors coming or going): `poll` how often the window is looked at, `patience` how long the monitors are waited for in the orientation they had, `grace` how long a second monitor is
// waited for before the window goes fullscreen on the one there is, `giveUp` how long the looking goes on after the last disturbance; `beat` the heartbeat, `gap` the lateness of a beat that means the program was frozen (a sleep),
// `watch` how many beats between two measures of the window against what was chosen, `disturbance` how long after a disturbance a fullscreen that ends is taken as the system's doing and not the person's.
const WAKE = { poll: 1000, patience: 15000, grace: 8000, giveUp: 90000, beat: 1000, gap: 5000, watch: 5, disturbance: 10000, fallback: 3000 };   // (allback: a 'single' asked for this soon after a span was refused is the page's fallback for it)
let sharedLog = null;            // where every controller writes what it hears and does (main.cjs: wake-log.txt), unless it is given a log of its own
function setLog(log) { sharedLog = typeof log === 'function' ? log : null; }

// Shown by the page as a pop-up when the button is pressed and there are not two monitors to stretch over (one monitor, or monitors that are mirrored or not side by side), or when a window
// will not take the place on the two that are there.
const MESSAGES = {
  'one-display': 'Fewer than 2 monitors detected. Connect a second monitor and extend the desktop to it (not mirror it) to use this button.',
  'no-neighbour': 'Fewer than 2 monitors detected side by side. Extend the desktop across both monitors (not mirror them) to use this button.',
  failed: 'The reader could not be stretched across two monitors.'
};

const right = r => r.x + r.width, bottom = r => r.y + r.height;
const overlap = (a1, a2, b1, b2) => Math.min(a2, b2) - Math.max(a1, b1);
const intersectionArea = (a, b) => Math.max(0, overlap(a.x, right(a), b.x, right(b))) * Math.max(0, overlap(a.y, bottom(a), b.y, bottom(b)));
const centre = r => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const distance = (a, b) => { const p = centre(a), q = centre(b); return Math.hypot(p.x - q.x, p.y - q.y); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Two monitors that overlap by more than a rounding (a pixel or two, where scaled sizes are rounded up) are showing the same picture.
const sameScreenArea = (a, b) => overlap(a.x, right(a), b.x, right(b)) > EDGE_TOUCH && overlap(a.y, bottom(a), b.y, bottom(b)) > EDGE_TOUCH;
const sideBySide = (a, b) => Math.abs(right(a) - b.x) <= EDGE_TOUCH || Math.abs(right(b) - a.x) <= EDGE_TOUCH;
const stacked = (a, b) => Math.abs(bottom(a) - b.y) <= EDGE_TOUCH || Math.abs(bottom(b) - a.y) <= EDGE_TOUCH;

// How long the edge the two share is (0 when they do not touch along an edge).
function sharedEdge(a, b) {
  let shared = 0;
  if (sideBySide(a, b)) shared = Math.max(shared, overlap(a.y, bottom(a), b.y, bottom(b)));
  if (stacked(a, b)) shared = Math.max(shared, overlap(a.x, right(a), b.x, right(b)));
  return Math.max(0, shared);
}

// The display the window is mostly on; a window that is on none of them (minimised, moved off) goes by the display nearest to it.
function displayOf(displays, windowRect) {
  let best = null;
  for (const display of displays) {
    const held = intersectionArea(display.bounds, windowRect);
    if (!best || held > best.held || (held === best.held && held === 0 && distance(display.bounds, windowRect) < best.gap)) best = { display, held, gap: distance(display.bounds, windowRect) };
  }
  return best.display;
}

// Where a window goes back to: its own place, unless too little of it is on a monitor that is still there (the monitor it was on has been unplugged, say); then it is centred on
// the nearest monitor, as large as it was if that fits. Enough is "reachable" when 100 x 40 units of it (its title bar) lie on a monitor.
function reachableBounds(screen, wanted) {
  let displays;
  try { displays = screen.getAllDisplays(); } catch { return wanted; }
  if (!Array.isArray(displays) || !displays.length) return wanted;
  const home = displayOf(displays, wanted), area = home.workArea || home.bounds;
  if (overlap(wanted.x, right(wanted), area.x, right(area)) >= 100 && overlap(wanted.y, bottom(wanted), area.y, bottom(area)) >= 40) return wanted;
  const width = Math.min(wanted.width, area.width), height = Math.min(wanted.height, area.height);
  return { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width, height };
}

// The two displays to stretch over: [the window's own, its neighbour], or null when there is no second monitor to stretch over.
function chooseSpanPair(displays, windowRect) {
  const list = (Array.isArray(displays) ? displays : []).filter(display => display && display.bounds && display.bounds.width > 0 && display.bounds.height > 0);
  if (list.length < 2) return null;
  const current = displayOf(list, windowRect || list[0].bounds);
  let best = null;
  for (const other of list) {
    if (other === current || sameScreenArea(current.bounds, other.bounds)) continue;              // a mirrored or overlapping display shows the same picture
    const candidate = { other, shared: sharedEdge(current.bounds, other.bounds), gap: distance(current.bounds, other.bounds) };
    const better = !best || candidate.shared > best.shared
      || (candidate.shared === best.shared && (candidate.gap < best.gap
        || (candidate.gap === best.gap && (other.bounds.x < best.other.bounds.x || (other.bounds.x === best.other.bounds.x && other.bounds.y < best.other.bounds.y)))));
    if (better) best = candidate;
  }
  return best ? [current, best.other] : null;
}

// The rectangle the window covers over two monitors' rectangles (see the top of this file for why it is not always the whole of both).
function spanRect(a, b) {
  const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y), far = Math.max(right(a), right(b)), low = Math.max(bottom(a), bottom(b));
  if (sideBySide(a, b) && overlap(a.y, bottom(a), b.y, bottom(b)) > 0) {
    const y = Math.max(a.y, b.y);
    return { x: left, y, width: far - left, height: Math.min(bottom(a), bottom(b)) - y };
  }
  if (stacked(a, b) && overlap(a.x, right(a), b.x, right(b)) > 0) {
    const x = Math.max(a.x, b.x);
    return { x, y: top, width: Math.min(right(a), right(b)) - x, height: low - top };
  }
  return { x: left, y: top, width: far - left, height: low - top };     // only touching at a corner, or with a gap: everything both cover
}

// Where a book is laid out when the window is stretched over two monitors of different sizes. The window covers both (spanRect), and a book laid out across the whole of it puts the middle of a two-page spread in the middle of
// the window, which is not where the two monitors meet: a page would be cut by the edge between them. The book is given the box that is centred on the edge instead, as wide as the smaller monitor on each side of it, so that each
// page of a spread falls on its own monitor; what is left of the larger monitor is margin (the reader's own background). Returns the margins {left, right} in the screen's pixels (the page is told them as shares of the window's width, which no zoom and no scale can change)
// Zero where the monitors are of one width, where they are one above the other, and where there are not two. `rects` are the two monitors in pixels, `target` the window's.
const MARGIN_LEAST = 8;           // less than this many pixels is rounding, not a difference between two monitors
function spanMargins(rects, target) {
  const none = { left: 0, right: 0 };
  if (!Array.isArray(rects) || rects.length !== 2 || !rects[0] || !rects[1] || !target) return none;
  const [first, second] = rects[0].x <= rects[1].x ? rects : [rects[1], rects[0]];
  if (!sideBySide(first, second) || overlap(first.y, bottom(first), second.y, bottom(second)) <= 0) return none;
  const edge = (right(first) + second.x) / 2, before = edge - target.x, after = target.x + target.width - edge, room = Math.min(before, after);
  if (!(room > 0)) return none;
  const clean = pixels => pixels < MARGIN_LEAST ? 0 : Math.round(pixels);
  return { left: clean(before - room), right: clean(after - room) };
}

// The screen's own pixels (what the operating system places windows by) from Electron's scaled units, where Electron can tell them apart; else the same numbers.
function toPixels(screen, rect, win = null) {
  try { if (typeof screen.dipToScreenRect === 'function') { const pixels = screen.dipToScreenRect(win, rect); if (pixels && pixels.width > 0 && pixels.height > 0) return pixels; } } catch {}
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}
function fromPixels(screen, win, rect) {
  try { if (typeof screen.screenToDipRect === 'function') { const scaled = screen.screenToDipRect(win, rect); if (scaled && scaled.width > 0 && scaled.height > 0) return scaled; } } catch {}
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

// 'portrait' when both monitors are taller than wide, 'landscape' when neither is, else 'mixed'.
function orientationOf(rects) {
  const portrait = rects.filter(rect => rect.height > rect.width).length;
  return portrait === rects.length ? 'portrait' : portrait === 0 ? 'landscape' : 'mixed';
}

// Where to put the window: { ok, ids, target, orientation } (target in pixels), or { ok: false, reason }.
function planSpan(screen, win) {
  let displays;
  try { displays = screen.getAllDisplays(); } catch { return { ok: false, reason: 'failed' }; }
  const pair = chooseSpanPair(displays, win.getBounds());
  if (!pair) return { ok: false, reason: (displays || []).length < 2 ? 'one-display' : 'no-neighbour' };
  const [a, b] = pair.map(display => toPixels(screen, display.bounds));
  return { ok: true, ids: pair.map(display => display.id), target: spanRect(a, b), orientation: orientationOf(pair.map(display => display.bounds)), rects: [a, b] };
}

const closeTo = (actual, wanted, tolerance) => ['x', 'y', 'width', 'height'].every(key => Math.abs(actual[key] - wanted[key]) <= tolerance);

// Waits for the window to say it has reached a state, or for a little while, whichever is first.
function waitFor(win, event, limit = EVENT_WAIT) {
  return new Promise(resolve => {
    let timer = null;
    const done = () => { clearTimeout(timer); win.removeListener(event, done); resolve(); };
    timer = setTimeout(done, limit);
    win.once(event, done);
  });
}

// One controller for each window. set('off' | 'single' | 'span') resolves to { ok, mode, reason?, message? }, where mode is what the window is in afterwards.
// Changes are made one at a time, in the order asked. 'leaf:fullscreen-changed' is sent to the page when the window changes mode without being asked (a monitor unplugged, the computer waking).
//
// The controller remembers what the person chose (`wanted`) and keeps the window that way. 'span' (the 2 button, and every book that is opened) means across two monitors when there are two and the window's own
// fullscreen when there is one; 'single' (the 1 button) means the window's own fullscreen; 'off' means nothing is kept. Whatever disturbs the window - the computer sleeping or waking, being locked and unlocked, a monitor
// coming or going, the window being shown again, the whole process having been frozen (a gap in the heartbeat: Modern Standby freezes a program and may send it no power event at all) - starts a look that repeats every
// second for a minute and a half (reconcile): the window is put back the way it was chosen, wherever the monitors allow. Monitors that are not there yet are waited for (grace); with one monitor that stays the window
// goes fullscreen on it, and a second monitor that comes later turns that into the span. Nothing is laid out while the computer is locked.
function createFullscreenController(win, screen, options = {}) {
  const debounce = options.debounceMs === undefined ? 300 : options.debounceMs;     // how long after a disturbance the first look is made (a burst of monitor changes is looked at once)
  const wake = { ...WAKE, ...(options.wake || {}) }, power = options.power || null, note = (kind, data) => { try { const log = typeof options.log === 'function' ? options.log : sharedLog; if (log) log(kind, data); } catch {} };
  let span = null;                  // while spanning: { ids, target, orientation, saved, onBlur, onFocus, onEnterFullscreen, hooked }
  let wanted = 'off';               // what the person asked for and has not ended: 'off', 'single' or 'span'
  let wantedOrientation = null;     // portrait or landscape: what the span was (the monitors are waited for in that orientation for a while after a wake)
  let refusal = null;               // { at, before }: the last span that was refused for want of a second monitor. The 'single' that follows at once is the page's own fallback (a book opens across two monitors, else on one), not a choice
  let queue = Promise.resolve();
  let owed = null;                  // the window as it was before a span, owed back when the window's own fullscreen (switched on during the span, by the menu) is left
  let leaving = false;              // leaveNative() is running: it pays what is owed itself
  let looking = false, lookToken = 0, ticksLeft = 0, since = 0, sinceWake = Infinity, sinceSettle = Infinity;   // the look that follows a disturbance; `since` counts its seconds as they were lived (a sleep does not count), `sinceWake` those since the computer last woke, unlocked or was found frozen, `sinceSettle` those since the monitors last came or went (or the computer woke)
  let lastDisturbance = 0, locked = false, spanFailures = 0, failedTick = 0, nextRetry = 0, slowGap = 8, watchRetries = 0, reentered = false, reasserted = true, minimizedAt = 0, epoch = 0, busy = 0;   // busy: the controller is changing the window's own fullscreen itself (the page is not told of those changes one by one, it is told where they ended)
  let beat = null, lastBeat = Date.now(), beats = 0, drifted = 0, flips = 0, lastIdle = '';   // flips: how many times the window's own fullscreen was switched (the page hears of each, as 'off' or 'single', whatever the controller does next)

  const alive = () => { try { return !win.isDestroyed(); } catch { return false; } };
  const modeNow = () => span ? 'span' : (alive() && win.isFullScreen() ? 'single' : 'off');
  const outcome = (extra = {}) => ({ ok: true, mode: modeNow(), ...extra });
  // Tells the page what the window is now (given outright where the window itself may not have caught up with the event yet).
  const tell = mode => { try { if (alive() && win.webContents && !win.webContents.isDestroyed()) win.webContents.send('leaf:fullscreen-changed', mode || modeNow()); } catch {} noteMode(mode); };
  // (2.0.1) Whoever made the controller hears what the window is now (main.cjs takes the title strip and the window buttons away while it spans two monitors).
  let onMode = typeof options.onMode === 'function' ? options.onMode : null; const noteMode = mode => { try { if (alive() && onMode) onMode(win, mode || modeNow()); } catch {} };
  const displaysNote = () => { try { return screen.getAllDisplays().map(display => [display.id, display.bounds.x, display.bounds.y, display.bounds.width, display.bounds.height].join(',')).join(' | '); } catch { return '?'; } };
  const awayNow = () => { try { return (typeof win.isMinimized === 'function' && win.isMinimized()) || (typeof win.isVisible === 'function' && !win.isVisible()); } catch { return false; } };
  // Not now: the computer is asleep (between its sleep and its wake) or locked (by what Windows says, or by the lock and unlock messages that were heard).
  const lockedNow = () => { try { if (power && typeof power.getSystemIdleState === 'function' && power.getSystemIdleState(600) === 'locked') return true; } catch {} return locked; };

  async function leaveNative() {
    if (!win.isFullScreen()) return;
    const left = waitFor(win, 'leave-full-screen');
    leaving = true; flips++;
    try { win.setFullScreen(false); await left; await sleep(SETTLE); } finally { leaving = false; }
    payOwed();
  }
  // Puts back what a span took, once the window's own fullscreen has been left (Windows would otherwise return the window to the stretched rectangle it entered fullscreen from).
  function payOwed() {
    const saved = owed; owed = null;
    if (!saved || !alive() || span || win.isFullScreen()) return;
    try { putBack(reachableBounds(screen, saved.bounds)); refit(win, screen); if (saved.maximized) win.maximize(); } catch {}
  }
  const leftByItself = () => { if (leaving) return; setTimeout(() => { if (owed) payOwed(); }, SETTLE); };
  async function enterNative() {
    if (win.isFullScreen()) return;
    const entered = waitFor(win, 'enter-full-screen'); flips++;
    win.setFullScreen(true);
    await entered;
  }

  function place(target) {
    win.setContentBounds(fromPixels(screen, win, target));
    return toPixels(screen, win.getContentBounds(), win);
  }
  // Puts the content area over the target rectangle; the first try can land a little off while the window's frame is still changing, so it gets a second.
  async function cover(target) {
    let actual = place(target);
    if (!closeTo(actual, target, SIZE_TOLERANCE)) { await sleep(SETTLE); actual = place(target); }
    const placed = closeTo(actual, target, SIZE_TOLERANCE);
    if (!placed) note('cover missed', { target: [target.x, target.y, target.width, target.height].join(','), got: [actual.x, actual.y, actual.width, actual.height].join(',') });     // (at mixed scales the window can land off: the log says by how much)
    return placed;
  }

  function keepOnTop() { try { win.setAlwaysOnTop(true, 'screen-saver'); } catch {} }
  function unhook() {
    if (!span || !span.hooked) return;
    span.hooked = false;
    try { win.removeListener('blur', span.onBlur); win.removeListener('focus', span.onFocus); win.removeListener('enter-full-screen', span.onEnterFullscreen); win.removeListener('closed', span.onClosed); } catch {}
  }
  // Undoes what the span changed. Bounds are put back unless the window has gone fullscreen on its own.
  function restore(restoreBounds) {
    const held = span; if (!held) return;
    unhook(); span = null; tellLayout();
    if (!alive()) return;
    const saved = held.saved;
    try { win.setAlwaysOnTop(saved.onTop); } catch {}
    try { win.setResizable(saved.resizable); win.setMovable(saved.movable); win.setMenuBarVisibility(saved.menu); } catch {}
    if (restoreBounds) {
      try { putBack(reachableBounds(screen, saved.bounds)); refit(win, screen); } catch {}
      try { if (saved.maximized) win.maximize(); } catch {}
    }
  }
  // Puts the window on the bounds it had. At a fractional scale (125%, 175%) setBounds rounds outwards, so a window put back again and again grows a pixel or two each time, and
  // a window moving between monitors of different scales can land at the wrong size on the first try. So what the window came out as is compared with what was wanted, and it is
  // asked again for the difference (a few times at most; not at all once it has shown it will not move, as with a window that cannot be smaller than its minimum size).
  function putBack(wanted) {
    let request = { ...wanted }, before = null;
    for (let tries = 0; tries < 4; tries++) {
      win.setBounds(request);
      const got = win.getBounds();
      if (closeTo(got, wanted, 0) || (before && closeTo(got, before, 0))) return;
      before = got;
      request = { x: request.x + (wanted.x - got.x), y: request.y + (wanted.y - got.y), width: request.width + (wanted.width - got.width), height: request.height + (wanted.height - got.height) };
    }
  }

  async function enterSpan() {
    const plan = planSpan(screen, win);
    if (!plan.ok) return { ok: false, mode: modeNow(), reason: plan.reason, message: MESSAGES[plan.reason] };
    if (win.isFullScreen()) await leaveNative();
    const saved = { bounds: win.getNormalBounds(), maximized: win.isMaximized(), menu: win.isMenuBarVisible(), resizable: win.isResizable(), movable: win.isMovable(), onTop: win.isAlwaysOnTop() };
    if (saved.maximized) { const unmaximized = waitFor(win, 'unmaximize', 800); win.unmaximize(); await unmaximized; await sleep(SETTLE); }
    win.setMenuBarVisibility(false); win.setResizable(false); win.setMovable(false);
    span = { ids: plan.ids, target: plan.target, orientation: plan.orientation, rects: plan.rects, saved, hooked: false };
    wantedOrientation = plan.orientation;
    if (!await cover(plan.target)) { restore(true); return { ok: false, mode: modeNow(), reason: 'failed', message: MESSAGES.failed }; }
    keepOnTop(); try { win.focus(); } catch {}
    span.onBlur = () => { try { win.setAlwaysOnTop(false); } catch {} };
    span.onFocus = () => keepOnTop();
    span.onEnterFullscreen = () => {                                          // the window's own fullscreen was switched on (the menu): that is now the mode
      wanted = 'single'; owed = span.saved; restore(false);
      win.once('leave-full-screen', leftByItself);
      tell('single');
    };
    span.onClosed = () => { unhook(); span = null; };
    win.on('blur', span.onBlur); win.on('focus', span.onFocus); win.on('enter-full-screen', span.onEnterFullscreen); win.on('closed', span.onClosed);
    span.hooked = true;
    tellLayout();                                                            // (the page hears of its box before it hears that the span is there)
    return outcome();
  }

  // ---- keeping the window the way it was chosen -------------------------------------------------------------------------------------------------------------------
  // The box the page lays the book out in while spanning (see spanMargins): sent to the page when it changes (and as zeros when the span ends), as percents of the window's width.
  let layoutSent = '0,0';
  function tellLayout() {
    noteMode();   // (every beginning and every end of a span comes through here)
    let margins = { left: 0, right: 0 };
    if (span && alive()) { try { const pixels = spanMargins(span.rects, span.target), whole = span.target.width; if (whole > 0) margins = { left: Math.round(pixels.left / whole * 100000) / 1000, right: Math.round(pixels.right / whole * 100000) / 1000 }; } catch {} }     // (percent of the window's width: the same at any zoom and at any scale)
    const key = margins.left + ',' + margins.right;
    if (key === layoutSent) return;
    layoutSent = key;
    try { if (alive() && win.webContents && !win.webContents.isDestroyed()) win.webContents.send('leaf:span-layout', margins); } catch {}
    note('book area', { ...margins });
  }
  // Where the span goes now: over the two monitors it is on when both are still there (so with three monitors it keeps its own pair), else over the pair the window is on (monitors that came back with new identities).
  function planNow() {
    if (span) {
      let displays = []; try { displays = screen.getAllDisplays(); } catch {}
      const pair = span.ids.map(id => displays.find(display => display.id === id));
      if (pair.every(Boolean)) { const rects = pair.map(display => toPixels(screen, display.bounds)); return { ok: true, ids: span.ids, target: spanRect(...rects), orientation: orientationOf(pair.map(display => display.bounds)), rects }; }
    }
    return planSpan(screen, win);
  }
  // A window in its own fullscreen is the size of its monitor; one that is not (the monitor changed under it, and Windows does not fit a fullscreen window again) is made to enter fullscreen again.
  function staleNative() {
    try { if (typeof screen.getDisplayMatching !== 'function') return false; const bounds = win.getBounds(); return !closeTo(bounds, screen.getDisplayMatching(bounds).bounds, SIZE_TOLERANCE); } catch { return false; }
  }
  // A span that failed is tried again three seconds later; after three failures only at longer and longer intervals (8, then 16, then 32 seconds into the look), and a success starts the count again.
  const spanBlocked = () => spanFailures >= 3 ? since < nextRetry : (spanFailures > 0 && since - failedTick < 3);
  function spanFailed() { spanFailures++; failedTick = since; if (spanFailures >= 3) { nextRetry = since + slowGap; slowGap *= 2; } }
  // One look at the window against what was chosen, and whatever puts it right. Resolves to true when nothing is left to wait for.
  async function reconcile() {
    if (!alive() || wanted === 'off') return true;
    if (awayNow() || lockedNow()) return false;                      // not while it is minimized or hidden (showing it looks again), nor while the computer is locked: the monitors are half awake then
    const elapsed = since * wake.poll, plan = planNow(), modeBefore = modeNow(), flipsBefore = flips;
    let goal = 'single', changed = false;
    if (wanted === 'span') {
      if (plan.ok) goal = wantedOrientation && plan.orientation !== wantedOrientation && sinceSettle * wake.poll < wake.patience ? 'wait' : (spanBlocked() ? 'single' : 'span');   // (the monitors wake in their default orientation first and settle back, and a span that failed is tried again a few seconds later; a monitor that is only rotated is refitted at once)
      else goal = sinceWake * wake.poll < wake.grace ? 'wait' : 'single';   // just after a wake a second monitor may still come up; a monitor that goes while the computer is awake is simply gone
    }
    if (goal === 'wait') return false;
    if (goal === 'span') {
      if (span) {
        const placed = closeTo(span.target, plan.target, 0) && closeTo(toPixels(screen, win.getContentBounds(), win), plan.target, SIZE_TOLERANCE);
        span.ids = plan.ids; span.rects = plan.rects;
        if (!placed || !reasserted) {                              // (Windows can leave a window with stale geometry after a wake)
          span.target = plan.target; span.orientation = plan.orientation; wantedOrientation = plan.orientation;
          if (await cover(plan.target)) { reasserted = true; spanFailures = 0; keepOnTop(); try { win.focus(); } catch {} if (!placed) changed = true; }
          else { restore(true); spanFailed(); goal = 'single'; changed = true; }
        }
      } else {
        const answer = await quietly(enterSpan);
        if (answer.ok) { changed = true; watchRetries = 0; spanFailures = 0; } else { spanFailed(); goal = 'single'; }
      }
    }
    if (span) tellLayout();
    if (wanted === 'off') return true;                               // the person ended it while this was going on
    if (goal === 'single') await quietly(async () => {
      if (span) { restore(true); changed = true; }
      if (!win.isFullScreen()) { await enterNative(); changed = true; }
      else if (!reentered && Number.isFinite(sinceWake) && staleNative()) { reentered = true; await leaveNative(); await enterNative(); changed = true; }   // (after a wake: Windows does not fit a fullscreen window to a monitor that changed)
    });
    if (changed && (modeNow() !== modeBefore || flips !== flipsBefore)) tell();     // (the page is told of a change of mode; a span moved over the monitors changes nothing it knows)
    if (changed) { note('put back', { wanted, goal, mode: modeNow(), displays: displaysNote(), seconds: elapsed / 1000 }); }
    return true;
  }
  // The look: every second, for giveUp, after each disturbance. It is cheap when the window is right (one list of the monitors and one measure of the window).
  function look() {
    if (looking) return;
    looking = true; const mine = ++lookToken;
    const step = () => { queue = queue.then(async () => {
      if (mine !== lookToken) return;
      if (!alive() || wanted === 'off') { looking = false; return; }
      since++; sinceWake++; sinceSettle++; ticksLeft--;
      if (ticksLeft <= 0) locked = false;                            // (a lock that was never reported over must not hold the window for good)
      try { await reconcile(); } catch (error) { note('error', { message: String(error && error.message || error) }); }
      if (mine !== lookToken) return;
      if (ticksLeft <= 0) { looking = false; note('look over', { wanted, mode: modeNow(), displays: displaysNote() }); return; }
      setTimeout(step, wake.poll);
    }).catch(() => { if (mine === lookToken) setTimeout(step, wake.poll); }); };
    setTimeout(step, debounce);
  }
  function disturbed(reason, extra = {}, woke = false, settles = false, fromWatch = false) {
    if (!alive() || wanted === 'off') return;
    if (woke) { sinceWake = 0; reasserted = false; }                   // (after a wake the place is asked for again even when the window looks right; after a monitor change only when it is not right)
    if (woke || settles) sinceSettle = 0;
    if (!fromWatch) watchRetries = 0;
    lastDisturbance = Date.now(); since = 0; spanFailures = 0; nextRetry = 0; slowGap = 8; reentered = false;
    if (minimizedAt && lastDisturbance - minimizedAt < wake.disturbance) bringBack();     // (Windows minimized the window just before this was heard)
    ticksLeft = Math.max(ticksLeft, Math.ceil(wake.giveUp / wake.poll));
    note(reason, { wanted, mode: modeNow(), displays: displaysNote(), ...extra });
    look();
  }
  function endLook() { looking = false; lookToken++; ticksLeft = 0; stopBeat(); }

  // The heartbeat: a program that Modern Standby has frozen finds its timers late when it thaws, which is a wake whether or not Windows said so. And every few beats the window is measured against what was chosen,
  // for the case that nothing was said at all (a window that Windows reset): two measures in a row that are wrong start a look.
  function beginBeat() { if (beat || !(wake.beat > 0)) return; lastBeat = Date.now(); beat = setInterval(heartbeat, wake.beat); if (beat.unref) beat.unref(); }
  function stopBeat() { if (beat) clearInterval(beat); beat = null; drifted = 0; }
  function mismatch() {
    if (awayNow() || lockedNow()) return false;
    if (wanted === 'single') return !win.isFullScreen();
    if (wanted !== 'span') return false;
    if (spanFailures >= 3) return false;                              // (it has been tried and cannot be: not a surprise)
    if (span) { const plan = planNow(); return plan.ok && !closeTo(toPixels(screen, win.getContentBounds(), win), plan.target, SIZE_TOLERANCE); }
    if (win.isFullScreen()) { const plan = planSpan(screen, win); return plan.ok; }     // (fullscreen on one monitor while two are there)
    return true;
  }
  function heartbeat() {
    if (!alive() || wanted === 'off') { stopBeat(); return; }
    const now = Date.now(), gap = now - lastBeat; lastBeat = now; beats++;
    if (gap > wake.gap) { locked = false; disturbed('frozen', { seconds: Math.round(gap / 1000) }, true); return; }
    let idle = ''; try { if (power && typeof power.getSystemIdleState === 'function') idle = power.getSystemIdleState(600); } catch {}
    if (idle) { const was = lastIdle; lastIdle = idle; if (was === 'locked' && idle !== 'locked') { locked = false; disturbed('unlocked', {}, true); return; } }     // (an unlock that sent no event)
    if (looking || beats % wake.watch !== 0) return;
    let bad = false; try { bad = mismatch(); } catch {}
    drifted = bad ? drifted + 1 : 0;
    if (drifted >= 2) { drifted = 0; if (watchRetries < 2) { watchRetries++; disturbed('window is not as chosen', { retry: watchRetries }, false, false, true); } }     // (a window that cannot be put right is tried again twice, not for ever: a real disturbance starts the count again)
  }

  // What disturbs the window.
  const onDisplay = event => () => disturbed('monitors changed', { event }, false, event !== 'display-metrics-changed'), onShown = () => disturbed('window shown');
  const onSleep = name => () => { locked = true; disturbed(name, {}, true); };
  const onWake = name => () => { locked = false; disturbed(name, {}, true); };
  // The window's own fullscreen was left. Within moments of a disturbance that is the system's doing (the monitor changed under it) and it is put back; otherwise it is the person's (the menu), and it stays left.
  function onLeft() {
    if (leaving || !alive() || wanted === 'off' || span) return;
    if (Date.now() - lastDisturbance < wake.disturbance) { disturbed('fullscreen left'); return; }
    wanted = 'off'; refusal = null; endLook(); note('ended', { by: 'the window left fullscreen' });
  }
  // Windows 11 minimizes a window whose monitor went away (and the Zenbook Duo's keyboard turns a screen off): a window minimized within moments of a disturbance is the system's doing and is brought back, to be put right
  // like any other; a minimize at any other time is the person's and stays.
  function bringBack() {
    setTimeout(() => { try { if (alive() && wanted !== 'off' && win.isMinimized() && Date.now() - Math.max(lastDisturbance, minimizedAt) < 2 * wake.disturbance) { win.restore(); note('restored from minimized', { wanted }); } } catch {} }, SETTLE);
  }
  function onMinimized() { minimizedAt = Date.now(); if (wanted !== 'off' && Date.now() - lastDisturbance < wake.disturbance) bringBack(); }
  const displayEvents = ['display-added', 'display-removed', 'display-metrics-changed'], displayHandlers = displayEvents.map(event => [event, onDisplay(event)]), windowEvents = ['show', 'restore'];
  const powerHandlers = [['suspend', onSleep('suspend')], ['lock-screen', onSleep('lock-screen')], ['resume', onWake('resume')], ['unlock-screen', onWake('unlock-screen')]];
  try { for (const [event, handler] of displayHandlers) screen.on(event, handler); } catch {}
  try { for (const event of windowEvents) win.on(event, onShown); win.on('leave-full-screen', onLeft); win.on('minimize', onMinimized); } catch {}
  if (power && typeof power.on === 'function') for (const [event, handler] of powerHandlers) power.on(event, handler);
  const letGo = () => {
    endLook();
    try { for (const [event, handler] of displayHandlers) screen.removeListener(event, handler); } catch {}
    try { for (const event of windowEvents) win.removeListener(event, onShown); win.removeListener('leave-full-screen', onLeft); win.removeListener('minimize', onMinimized); } catch {}
    try { if (power && typeof power.removeListener === 'function') for (const [event, handler] of powerHandlers) power.removeListener(event, handler); } catch {}
    try { win.webContents.removeListener('did-start-navigation', navigated); win.webContents.removeListener('render-process-gone', pageGone); } catch {}
  };
  win.once('closed', () => { wanted = 'off'; letGo(); });

  // The page was reloaded (Ctrl+R) or crashed: it starts again knowing nothing of what was chosen (no book is open), so the choice is dropped and a span is ended (a window's own fullscreen is left alone).
  const pageGone = () => { wanted = 'off'; refusal = null; epoch++; endLook(); queue = queue.then(() => { if (span) { restore(true); tell('off'); } }).catch(() => {}); };
  const navigated = (details, ...legacy) => {
    const mainFrame = details && details.isMainFrame !== undefined ? details.isMainFrame : legacy[2], sameDocument = details && details.isSameDocument !== undefined ? details.isSameDocument : legacy[1];
    if (mainFrame && !sameDocument) pageGone();
  };
  try { win.webContents.on('did-start-navigation', navigated); win.webContents.on('render-process-gone', pageGone); } catch {}

  // Changes of the window's own fullscreen that the controller makes itself are not told to the page one by one (main.cjs asks changing()): the page would take the 'off' between leaving fullscreen and stretching for
  // the end of it, and an Esc in that moment closed the book. It hears where the change ended: from the answer to its own request, or from tell().
  async function quietly(fn) { busy++; try { return await fn(); } finally { busy--; } }
  const apply = requested => quietly(() => applyNow(requested));
  async function applyNow(requested) {
    if (!alive()) return { ok: false, mode: 'off', reason: 'failed', message: '' };
    const mine = epoch;                                              // (a page that is reloaded while this goes on has dropped the choice: what this ends in is not the choice any more)
    if (requested === 'span') {
      if (span) { wanted = 'span'; beginBeat(); return outcome(); }
      const before = wanted;
      const answer = await enterSpan();
      // When it is refused (no second monitor, or the window would not take the place) the person is told, and what was chosen before stays as it was; the 'single' the page asks for next is noted as its fallback.
      if (answer.ok) { if (epoch === mine) { wanted = 'span'; refusal = null; spanFailures = 0; watchRetries = 0; beginBeat(); try { const now = planNow(); if (span && now.ok && (!closeTo(span.target, now.target, 0) || JSON.stringify(now.rects) !== JSON.stringify(span.rects))) disturbed('monitors changed while stretching'); } catch {} } }     // (a change that came while the window was being stretched found nothing wanted yet, and was dropped)
      else refusal = { at: Date.now(), before, reason: answer.reason };
      return answer;
    }
    if (requested === 'single') {
      // A book opens across two monitors and, when that is refused, on the one: that 'single' still means "two monitors if there are two", so a second monitor that comes up later (a wake) takes the window.
      const fallback = !!refusal && refusal.before === 'off' && (refusal.reason === 'one-display' || refusal.reason === 'no-neighbour') && Date.now() - refusal.at < wake.fallback;
      refusal = null;
      if (span) restore(true);
      await enterNative();
      if (epoch === mine) { wanted = fallback ? 'span' : 'single'; if (fallback) wantedOrientation = null; beginBeat(); }
      return outcome();
    }
    wanted = 'off'; refusal = null; endLook();
    if (span) restore(true);
    await leaveNative();
    return outcome();
  }

  return {
    set(requested) {
      const mode = requested === 'span' ? 'span' : (requested === 'single' || requested === true) ? 'single' : 'off';
      if (mode === 'off') { wanted = 'off'; refusal = null; epoch++; endLook(); }    // (at once: a look that is under way must not put the window back after the person ended it)
      const run = queue.then(() => apply(mode));
      queue = run.catch(() => {});
      return run.then(answer => { note('asked', { mode, ok: answer.ok, now: answer.mode, wanted, displays: displaysNote() }); noteMode(answer.mode); return answer; }).catch(() => ({ ok: false, mode: modeNow(), reason: 'failed', message: MESSAGES.failed }));
    },
    mode: modeNow,
    wantedMode: () => wanted,
    changing: () => busy > 0,
    disturb: reason => disturbed(reason || 'asked'),
    setOnMode(listener) { if (typeof listener === 'function') onMode = listener; },   // (the controller may have been made by a call that had no listener to give)
    dispose() { wanted = 'off'; letGo(); unhook(); span = null; }
  };
}

// The one controller a window has, made the first time it is asked for.
const controllers = new WeakMap();
// True while the controller of this window is changing the window's own fullscreen itself (main.cjs does not tell the page of the events of that: see quietly).
function isChanging(win) { const controller = controllers.get(win); return !!controller && controller.changing(); }
function controllerFor(win, screen, options) {
  let controller = controllers.get(win);
  if (!controller) { controller = createFullscreenController(win, screen, options); controllers.set(win, controller); }
  else if (options && typeof options.onMode === 'function') controller.setOnMode(options.onMode);
  return controller;
}

// ---- the smallest a window may be ---------------------------------------------------------------------------------------------------------------------------------
// The app wants its windows at least 850 x 620, but a monitor turned to portrait can be narrower than that (two 1920 x 1200 panels at 175% are 686 wide). A window held wider than the
// monitor it is on is cut off, and in fullscreen it always is: fullscreen asks for the monitor's size, the minimum wins, and the right-hand end of the window hangs off the screen (and
// stays that wide afterwards). So the minimum is never more than the monitor's own room: the usual 850 x 620 on an ordinary monitor, less on a narrow one.
function fitMinimumSize(win, screen, full = { width: 850, height: 620 }) {
  try {
    if (win.isDestroyed()) return;
    const display = screen.getDisplayMatching(win.getBounds()), area = display.workArea || display.bounds;
    win.setMinimumSize(Math.min(full.width, area.width), Math.min(full.height, area.height));
  } catch {}
}
// A window that is larger than the room its monitor has (the usual 1440 x 960 on a monitor turned to portrait, or a monitor that was turned while the window was open) has its far side cut off, and every dialog with it. It is
// made no larger than that room and moved back inside it. Not for a window that is maximized, fullscreen or minimized: those are the size of the monitor already (or have none); and not for one that the person has
// stretched over several monitors themselves: that one has each of its four corners on a monitor (a window that hangs out into empty desktop, or past the screens, has a corner on none).
const EDGE_SLACK = 16;   // (a window at the edge of a monitor has invisible borders of about 8 px outside it)
function cornersOnRooms(bounds, rooms) {
  const far = right(bounds), low = bottom(bounds);
  return [[bounds.x, bounds.y], [far, bounds.y], [bounds.x, low], [far, low]].every(([x, y]) => rooms.some(room => x >= room.x - EDGE_SLACK && x <= right(room) + EDGE_SLACK && y >= room.y - EDGE_SLACK && y <= bottom(room) + EDGE_SLACK));
}
function fitSizeToArea(win, screen) {
  try {
    if (win.isDestroyed() || win.isFullScreen() || win.isMaximized() || win.isMinimized()) return;
    const bounds = win.getBounds(), display = screen.getDisplayMatching(bounds), area = display.workArea || display.bounds;
    const width = Math.min(bounds.width, area.width), height = Math.min(bounds.height, area.height);
    if (width === bounds.width && height === bounds.height) return;
    const rooms = (screen.getAllDisplays ? screen.getAllDisplays() : [display]).map(each => each.workArea || each.bounds);
    if (cornersOnRooms(bounds, rooms)) return;
    const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width), y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height);
    win.setBounds({ x, y, width, height });
  } catch {}
}
// The minimum size and the size, in that order (the window cannot be made smaller than its minimum).
function refit(win, screen, full) { fitMinimumSize(win, screen, full); fitSizeToArea(win, screen); }

// Keeps it so for the life of the window: when it is made, when it is moved to another monitor, when it goes fullscreen, is maximized, is shown or is brought back from the taskbar, and when the
// monitors change. 'moved' is only sent when the person lets go of the title bar; a move or a resize by anything else (Win+Shift+Arrow, a window manager, a program) sends only 'move' and
// 'resize', so those count too, a moment after the last of them, and not while a drag by the person is going on (its end is 'moved' or 'resized'). Not while it is stretched over two monitors: then it
// is a fixed size and its minimum is not in play (the span puts the window back, and fits it, when it ends).
function watchMinimumSize(win, screen, full, settle = 250) {
  const fit = () => { const controller = controllers.get(win); if (!controller || controller.mode() !== 'span') refit(win, screen, full); };
  const events = ['moved', 'resized', 'enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize', 'restore', 'show'], displayEvents = ['display-added', 'display-removed', 'display-metrics-changed'];
  let timer = null, draggedAt = 0;
  const dragging = () => draggedAt > 0 && Date.now() - draggedAt < 3000;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (dragging()) later(); else fit(); }, settle); };
  fit();
  for (const event of events) win.on(event, fit);
  for (const event of ['moved', 'resized']) win.on(event, () => { draggedAt = 0; });
  for (const event of ['will-move', 'will-resize']) win.on(event, () => { draggedAt = Date.now(); });
  for (const event of ['move', 'resize']) win.on(event, later);
  for (const event of displayEvents) screen.on(event, fit);
  win.once('closed', () => { clearTimeout(timer); for (const event of displayEvents) screen.removeListener(event, fit); });
  return fit;
}

module.exports = { setLog, isChanging, spanMargins, chooseSpanPair, spanRect, orientationOf, planSpan, sharedEdge, reachableBounds, createFullscreenController, controllerFor, fitMinimumSize, fitSizeToArea, refit, watchMinimumSize, MESSAGES, EDGE_TOUCH };
