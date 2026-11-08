// A cover under the pointer rises a little and stays risen (style.css: .book-card:hover .book-cover). When the list of covers is drawn again while the pointer rests on one (the page counts that
// come in, a cover that was made, a book that was coloured in the background, any change of the library) the card under the pointer is a NEW element: it begins at rest, and the page only finds out
// that the pointer is over it a moment later (the browser looks again at what is under a pointer that has not moved some tenths of a second after the page changed), so the cover falls and rises
// again, and with a long list that is redrawn again and again (200 pairs of duplicates, whose page counts come in for minutes) it bobs for as long as that goes on (1.9.20).
//   before() is called as the list is about to be drawn again: it notes the card the pointer is over. after(note) is called when it is drawn: the card that stands in the old one's place (the same
// book, the same collection) is held as if the pointer were over it (class hover-hold: the same look, with no animation) until the browser says it is hovered, the pointer moves, or a moment has passed.
export const HOLD_MS = 900;

export function createHoverHold({ doc = globalThis.document, frame = fn => globalThis.requestAnimationFrame(fn), setTimer = setTimeout, clearTimer = clearTimeout, holdMs = HOLD_MS } = {}) {
  let held = null, timer = null;   // (the card that is held, and the timer that lets it go)
  const keyOf = card => !card ? '' : card.dataset?.id ? 'id:' + card.dataset.id : card.dataset?.collection ? 'collection:' + card.dataset.collection : '';
  const isCard = card => card && !card.classList.contains('card-stub');
  function release() { clearTimer(timer); timer = null; if (held) { try { held.classList.remove('hover-hold'); } catch {} held = null; } }
  // The real pointer moving: what it is over is known to the page now, so the card is let go (it keeps the look the browser's own hover gives it).
  try { doc.addEventListener('pointermove', () => { if (held) release(); }, { passive: true, capture: true }); } catch {}

  function find(key) { for (const card of doc.querySelectorAll('.book-card')) if (isCard(card) && keyOf(card) === key) return card; return null; }
  function hold(card) {
    release(); held = card; card.classList.add('hover-hold');
    const started = Date.now(), check = () => {
      if (held !== card) return;
      if (!card.isConnected || card.matches(':hover') || Date.now() - started >= holdMs) { release(); return; }
      frame(check);
    };
    timer = setTimer(release, holdMs); timer.unref?.(); frame(check);
  }
  return {
    // The card under the pointer, as a note for after(): null when the pointer is over none.
    before() {
      let card = null; try { card = doc.querySelector('.book-card:hover'); } catch {}
      if (!isCard(card)) return null;
      const key = keyOf(card); return key ? { key, card } : null;
    },
    // The list has been drawn: the card that took the place of the one under the pointer is held. A list that builds its cards a few at a time (a long list) may not have it yet: it is looked for each frame for a moment.
    after(note) {
      if (!note || note.card.isConnected) return;
      const started = Date.now(), look = () => {
        if (held && held.dataset && keyOf(held) === note.key) return;
        const card = find(note.key);
        if (card) { if (!card.matches(':hover')) hold(card); return; }
        if (Date.now() - started < holdMs) frame(look);
      };
      look();
    },
    release,
    isHolding: () => Boolean(held),
  };
}
