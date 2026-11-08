// The mouse pointer while reading (1.9.66): with a book open, the pointer disappears when the mouse has been still, with no button pressed and no wheel turned, for 3 seconds, and comes back with the next movement,
// press or turn of the wheel. Only the mouse does it (a finger or a pen has no pointer to hide). The hiding is a class on the page's body (and on the page frames of an EPUB or another text book, which are documents
// of their own), and the style sheet does the rest (cursor: none while the reader is open). The timing is createCursorHider, which has no page in it.
export const CURSOR_HIDE_MS = 3000;

export function createCursorHider({ delay = CURSOR_HIDE_MS, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id), apply = () => {} } = {}) {
  let hidden = false, timer = 0, enabled = false, last = null;
  const show = () => { if (hidden) { hidden = false; apply(false); } };
  const arm = () => { if (timer) clearTimer(timer); timer = setTimer(() => { timer = 0; if (enabled && !hidden) { hidden = true; apply(true); } }, delay); };
  return {
    enable() { if (enabled) return; enabled = true; last = null; arm(); },
    disable() { enabled = false; if (timer) clearTimer(timer); timer = 0; last = null; show(); },
    /* the mouse is at (x, y) on the screen: only a different place is movement (a page that is laid out again under a still pointer makes the browser send a move that moved nothing) */
    move(x, y) { if (!enabled) return; if (last && last.x === x && last.y === y) return; last = { x, y }; show(); arm(); },
    /* a button pressed or the wheel turned */
    use() { if (!enabled) return; show(); arm(); },
    hidden: () => hidden,
    enabled: () => enabled
  };
}

const STYLE = 'html.leaf-cursor-hidden,html.leaf-cursor-hidden *{cursor:none !important}';
// Hooks the pointer events of a document and the hider together; for the page itself and for each page frame of a text book
function listen(doc, hider) {
  const view = doc.defaultView; if (!view) return;
  doc.addEventListener('pointermove', event => { if (event.pointerType === 'mouse') hider.move(event.screenX, event.screenY); }, true);
  doc.addEventListener('pointerdown', event => { if (event.pointerType === 'mouse') hider.use(); }, true);
  doc.addEventListener('wheel', () => hider.use(), { capture: true, passive: true });
}

let hider = null; const frames = new Set();
function setHidden(on) {
  document.documentElement.classList.toggle('leaf-cursor-hidden', on);
  for (const doc of [...frames]) { if (!doc.defaultView) { frames.delete(doc); continue; } try { doc.documentElement.classList.toggle('leaf-cursor-hidden', on); } catch { frames.delete(doc); } }
}
// Called once; follows the reader being open (body.reader-open)
export function setupCursorHide() {
  if (hider) return hider;
  hider = createCursorHider({ apply: setHidden });
  const style = document.createElement('style'); style.textContent = STYLE; document.head.append(style);
  listen(document, hider);
  const follow = () => { if (document.body.classList.contains('reader-open')) hider.enable(); else hider.disable(); };
  new MutationObserver(follow).observe(document.body, { attributes: true, attributeFilter: ['class'] }); follow();
  return hider;
}
// A page frame of a text book (an EPUB's, a foliate book's): its pointer is hidden and brought back with the page's
export function watchCursorDoc(doc) {
  if (!hider || !doc || frames.has(doc) || !doc.defaultView) return;
  try {
    const style = doc.createElement('style'); style.textContent = STYLE; (doc.head || doc.documentElement).append(style);
    frames.add(doc); listen(doc, hider); if (hider.hidden()) doc.documentElement.classList.add('leaf-cursor-hidden');
  } catch { frames.delete(doc); }
}
