'use strict';
// The book on screen comes first (1.9.19). While the book that is open in the reader works for itself — its contents and chapters, its puzzles, its panels, its colouring, which begins again with
// every page that is turned — the work that goes on behind it waits: the hidden window's work for the favorites (the contents, the puzzles, a whole book coloured), the colour engine's pages for
// that work, and the favorites' own next step. When the book's own work is over (a moment after the last of it: the next page turn brings more) the background goes on from where it stopped.
//   The reader says it (tell(true) when its work begins and again every few seconds while it lasts, tell(false) when it is over); the hidden window asks before every page it takes up (whenIdle);
//   the colour engine asks whether a page of the background may be painted (busy); the work on the favorites asks before it begins the next step (busy) and is woken when it is over (onIdle).
// A reader that goes without saying so (its window was closed, the page crashed) is not waited for for long: what was said is good for `ttlMs`.
function createReadingPriority({ now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, ttlMs = 9000 } = {}) {
  let since = 0, last = 0, ttlTimer = null; const waiters = new Set(), listeners = [];
  const busy = () => since > 0 && now() - last < ttlMs;
  function settle() {
    if (busy()) return;
    clearTimer(ttlTimer); ttlTimer = null; since = 0;
    for (const waiter of [...waiters]) { waiters.delete(waiter); waiter.done(true); }
    for (const listener of listeners) { try { listener(); } catch {} }
  }
  // The reader's word: working (true) or not (false).
  function tell(working) {
    if (working === true) { if (!since) since = now(); last = now(); clearTimer(ttlTimer); ttlTimer = setTimer(settle, ttlMs + 50); ttlTimer.unref?.(); return busy(); }
    since = 0; settle(); return false;
  }
  // Resolves true as soon as the book on screen is not working, false when `maxMs` has passed and it still is.
  function whenIdle(maxMs = 0) {
    if (!busy()) return Promise.resolve(true);
    return new Promise(resolve => { let timer = null; const waiter = { done: value => { clearTimer(timer); resolve(value); } }; timer = setTimer(() => { waiters.delete(waiter); resolve(false); }, Math.max(0, maxMs)); timer.unref?.(); waiters.add(waiter); });
  }
  const onIdle = listener => { listeners.push(listener); };
  const status = () => ({ busy: busy(), since });
  return { tell, busy, whenIdle, onIdle, status };
}

module.exports = { createReadingPriority };
