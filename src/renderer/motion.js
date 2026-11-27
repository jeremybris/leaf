// Animations (Settings > Application): whether the windows, menus, covers and messages of Leaf move as they open, close and change.
// The choice is kept by the window (localStorage: a browser on another computer has nothing else), like "Open the Next Book of a Collection"
// (src.js, NEXT_BOOK_KEY). The page says it to the style sheets with one attribute on <html>, data-motion="on" or "off"; the style sheets
// move nothing while the attribute is not "on" (ui/motion.css), so a page that has not said anything yet (the first picture of a start)
// is still: no movement ever has to be taken back, and a start is never slowed by one.
// A person who never chose follows the computer: with the animations of Windows turned off (prefers-reduced-motion) the box starts unchecked.
// Pure but for the last line; every piece of the page it uses can be handed in (the tests run it without a page).
export const MOTION_KEY = 'leaf-animations';

// What is wanted: the saved choice ('1' or '0'), else what the computer prefers. The hidden worker window (?worker=1) moves nothing.
export function motionWanted({ storage = globalThis.localStorage, media = globalThis.matchMedia, search = globalThis.location?.search || '' } = {}) {
  if (/[?&]worker=1(?:&|$)/.test(search)) return false;
  let saved = null;
  try { saved = storage.getItem(MOTION_KEY); } catch {}
  if (saved === '1') return true;
  if (saved === '0') return false;
  try { return !media('(prefers-reduced-motion: reduce)').matches; } catch { return true; }
}

// The attribute the style sheets read.
export function applyMotion(on, doc = globalThis.document) { doc.documentElement.setAttribute('data-motion', on ? 'on' : 'off'); return on; }

// The box in Settings: kept, and on the page at once.
export function setMotion(on, { storage = globalThis.localStorage, doc = globalThis.document } = {}) {
  try { storage.setItem(MOTION_KEY, on === true ? '1' : '0'); } catch {}
  return applyMotion(on === true, doc);
}

// Whether things move now: for the few places where the page itself moves something (a smooth scroll, the fade of a new view).
export const motionOn = (doc = globalThis.document) => doc?.documentElement?.getAttribute('data-motion') === 'on';

// For code that must go on when a movement of `element` is over: at once when nothing moves (no transitionend or animationend ever comes
// for a movement of no length), and never later than `ms` (an event that does not come: the element was taken away, the window is hidden).
// Resolves true when the movement ended, false when it was not waited for or the time ran out.
export function afterMotion(element, ms, { doc = globalThis.document, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  return new Promise(resolve => {
    if (!element || !motionOn(doc)) { resolve(false); return; }
    let timer = 0;
    const done = moved => { clearTimer(timer); element.removeEventListener('transitionend', ended); element.removeEventListener('animationend', ended); resolve(moved); };
    const ended = event => { if (event.target === element) done(true); };
    element.addEventListener('transitionend', ended); element.addEventListener('animationend', ended);
    timer = setTimer(() => done(false), ms);
  });
}

// The one movement the style sheets cannot make by themselves: when the library shows another view (Home, All Books, a collection, a
// folder) what it shows fades in, once. It hangs on the name of the view, not on the cards: the lists are drawn again whenever a page
// count or a cover comes in, and a movement tied to a card being made would play again each time. Only the opacity moves, so nothing
// that is measured or pinned to the window is displaced while it lasts.
export const VIEW_FADE_MS = 170;
export function watchViews({ doc = globalThis.document, Observer = globalThis.MutationObserver } = {}) {
  const name = doc?.getElementById?.('crumb'), library = doc?.getElementById?.('library');
  if (!name || !library || typeof Observer !== 'function') return null;
  let shown = name.textContent;
  const observer = new Observer(() => {
    const now = name.textContent;
    if (now === shown) return;
    shown = now;
    if (motionOn(doc) && typeof library.animate === 'function') library.animate([{ opacity: 0 }, { opacity: 1 }], { duration: VIEW_FADE_MS, easing: 'ease-out' });
  });
  observer.observe(name, { childList: true, characterData: true, subtree: true });
  return observer;
}

// When the module is loaded (among the first of the page's modules to run, before anything is drawn): the page says what is wanted.
if (globalThis.document?.documentElement) { applyMotion(motionWanted()); watchViews(); }
