// Selecting text with a finger (1.9.62). A finger held on the page for longer than half a second (and not moved more than a few pixels) turns text selection on: the word under the finger is selected, dragging the finger
// takes the selection along, and letting go ends it (the Copy / Annotate menu of the reader opens, as it does after a mouse selection). This file is the part that has no page in it: the timing and the
// bookkeeping of one finger, with the engine of the book (a PDF's text layer, an EPUB's or a foliate book's page frame) handed in as `engine`:
//   engine.begin({ x, y, target })  -> a context for this press, or null when the press is where nothing can be selected (or annotations are off: the pen is on, a comic...)
//   engine.activate(context, x, y)  -> true when the word under the finger is selected (false: nothing there, selecting stays off)
//   engine.extend(context, x, y)    the selection reaches the place under the finger
//   engine.finish(context, x, y)    the finger is lifted: the selection is final
//   engine.abort(context)           the press ended without a selection (moved, lifted early, a second finger)
export const TOUCH_HOLD_MS = 500, TOUCH_HOLD_SLOP = 10;

const WORD = /[\p{L}\p{N}'’-]/u;
// The word that surrounds an offset of a text (the offset is between two characters; the character after it counts first): [start, end], or null when the place is blank or punctuation
export function wordBounds(text, offset) {
  const s = String(text ?? ''), at = Math.max(0, Math.min(s.length, Number(offset) || 0));
  let probe = -1;
  if (at < s.length && WORD.test(s[at]) && !/^[-'’]$/.test(s[at])) probe = at;
  else if (at > 0 && WORD.test(s[at - 1]) && !/^[-'’]$/.test(s[at - 1])) probe = at - 1;
  if (probe < 0) return null;
  let start = probe, end = probe + 1;
  while (start > 0 && WORD.test(s[start - 1])) start--;
  while (end < s.length && WORD.test(s[end])) end++;
  while (start < end && /^[-'’]$/.test(s[start])) start++;
  while (end > start && /^[-'’]$/.test(s[end - 1])) end--;
  return end > start ? [start, end] : null;
}

export function createTouchSelect({ engine, holdMs = TOUCH_HOLD_MS, slop = TOUCH_HOLD_SLOP, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id), onChange = () => {} } = {}) {
  let phase = 'idle', press = null, timer = 0;   // phase: idle, waiting (finger down, not yet half a second), selecting
  const stop = () => { if (timer) { clearTimer(timer); timer = 0; } };
  const settle = next => { const was = phase; phase = next; if (was !== next) onChange(next); };
  function end(abort) { stop(); const held = press; press = null; if (held && abort) { try { engine.abort(held.context); } catch {} } settle('idle'); }
  function down({ id, x, y, target, touches = 1 }) {
    if (touches > 1) { if (phase !== 'idle') cancel(); return false; }
    if (phase !== 'idle') end(true);
    let context = null; try { context = engine.begin({ x, y, target }); } catch { context = null; }
    if (!context) return false;
    press = { id, x, y, context }; settle('waiting');
    timer = setTimer(() => {
      timer = 0; if (!press || phase !== 'waiting') return;
      let ok = false; try { ok = engine.activate(press.context, press.x, press.y); } catch { ok = false; }
      if (ok) settle('selecting'); else end(true);
    }, holdMs);
    return true;
  }
  function move({ id, x, y }) {
    if (!press || press.id !== id) return false;
    if (phase === 'waiting') { if (Math.hypot(x - press.x, y - press.y) > slop) end(true); return false; }
    if (phase === 'selecting') { press.at = { x, y }; try { engine.extend(press.context, x, y); } catch {} return true; }
    return false;
  }
  function up({ id, x, y }) {
    if (!press || press.id !== id) return false;
    if (phase === 'selecting') { const held = press; press = null; stop(); try { engine.finish(held.context, x, y); } catch {} settle('idle'); return true; }
    end(true); return false;
  }
  // a second finger (a pinch) or anything else that takes the press away: a waiting press is dropped, a selection in progress is ended where it is
  function cancel() { if (phase === 'selecting' && press) { const held = press; press = null; stop(); const at = held.at || held; try { engine.finish(held.context, at.x, at.y); } catch {} settle('idle'); return; } end(true); }
  return { down, move, up, cancel, phase: () => phase, selecting: () => phase === 'selecting', waiting: () => phase === 'waiting' };
}
