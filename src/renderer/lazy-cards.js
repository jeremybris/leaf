// A library of thousands of books must not put thousands of finished covers on the page. A card is some thirty elements (and the page's observers, image loaders and styles work on every one of them
// whether it is seen or not), so with 14,000 books the page started slowly, switching to All Books took seconds, scrolling stuttered and the sidebar opened in jerks.
//
// A list longer than WINDOW_THRESHOLD cards is laid out with a light stand-in (a "stub": one empty element the size of a card) for each card. The stubs keep the grid exactly as long as the real list
// (so the scroll bar, the letters on the right and a remembered place all work), the cards that come within BUILD_AHEAD window heights of the window are built from the book as it is NOW, and a card
// that has gone farther than KEEP_AHEAD window heights away goes back to a stub of the same height it had, so nothing below it moves. A shorter list is built whole, as it always was.
export const WINDOW_THRESHOLD = 400;
export const BUILD_AHEAD = 1.5;
export const KEEP_AHEAD = 4;
export const BUILD_BUDGET_MS = 10;

export function createCardWindow({ doc = globalThis.document, view = globalThis.window, threshold = WINDOW_THRESHOLD, ahead = BUILD_AHEAD, keep = KEEP_AHEAD, budget = BUILD_BUDGET_MS, now = () => globalThis.performance.now() } = {}) {
  const entries = [], built = new Set(), heights = new Map();   // (heights: what a card measured, by its grid and its key, for the stand-ins of a list that is drawn again)
  let windowed = false, updating = false, queued = 0, cardWidth = 0;

  // The first entry whose bottom edge is below `line` (window coordinates), by halving: the entries run down the page in the order they were added.
  const firstEndingAfter = line => { let low = 0, high = entries.length; while (low < high) { const mid = (low + high) >> 1; if (entries[mid].el.getBoundingClientRect().bottom > line) high = mid; else low = mid + 1; } return low; };
  // The last entry whose top edge is above `line`.
  const lastStartingBefore = line => { let low = -1, high = entries.length - 1; while (low < high) { const mid = (low + high + 1) >> 1; if (entries[mid].el.getBoundingClientRect().top < line) low = mid; else high = mid - 1; } return low; };

  function build(entry) {
    let card; try { card = entry.batch.make(entry.item); } catch { return; }
    if (!card) return;
    entry.el.replaceWith(card); entry.el = card; entry.built = true; built.add(entry);
  }
  // A card in use (the keyboard is in it, or its menu is open) stays, whatever its distance.
  const inUse = el => { try { return el.classList.contains('book-menu-open') || el.contains(doc.activeElement); } catch { return false; } };
  function release(entry, height) {
    const card = entry.el;
    try { entry.batch.release?.(card); } catch {}
    const stub = entry.batch.stub(entry.item); if (height > 0) { stub.style.height = Math.round(height * 100) / 100 + 'px'; if (entry.hkey) heights.set(entry.hkey, height); }
    card.replaceWith(stub); entry.el = stub; entry.built = false; built.delete(entry);
  }

  function update() {
    if (!windowed || !entries.length || updating) return;
    const first = entries[0].el; if (!first.isConnected || !first.getClientRects().length) return;
    updating = true;
    try {
      const sample = built.values().next().value;   // (the cards are another width than they were: the sizes that were measured are no more)
      if (sample) { const width = sample.el.getBoundingClientRect().width; if (cardWidth && Math.abs(width - cardWidth) > 0.5) forgetSizes(); cardWidth = width; }
      // (everything is read first and written after, so the page is laid out once)
      const height = view.innerHeight || 800;
      const from = firstEndingAfter(-height * ahead), to = lastStartingBefore(height * (1 + ahead));
      const far = [];
      if (built.size > 0) {
        const keepFrom = firstEndingAfter(-height * keep), keepTo = lastStartingBefore(height * (1 + keep));
        for (const entry of built) if ((entry.index < keepFrom || entry.index > keepTo) && !inUse(entry.el)) far.push([entry, entry.el.getBoundingClientRect().height]);
      }
      // The place the window keeps: the first card that reaches into it. A card built above it has its own height, not the guess its stand-in had, and everything below moves by the difference: the page is moved back by as much, so that what is in the window stays where it was.
      const anchorAt = firstEndingAfter(0), anchorBefore = anchorAt < entries.length ? entries[anchorAt].el.getBoundingClientRect().top : 0;
      let changed = false, unfinished = false;
      // The cards in the window come first, then the ones below it, then the ones above (the way a page is scrolled), and no more are built in one go than fit in a few milliseconds: a wheel that turns very fast finds a few stand-ins for a frame or two longer rather than a frame that takes a tenth of a second.
      const shownFrom = Math.max(from, firstEndingAfter(0)), shownTo = Math.min(to, lastStartingBefore(height)), started = now();
      const wanted = []; for (let at = shownFrom; at <= shownTo; at++) wanted.push(at); for (let at = shownTo + 1; at <= to; at++) wanted.push(at); for (let at = shownFrom - 1; at >= from; at--) wanted.push(at);
      for (const at of wanted) { if (entries[at].built) continue; if (changed && now() - started > budget) { unfinished = true; break; } build(entries[at]); changed = true; }
      for (const [entry, size] of far) { release(entry, size); changed = true; }
      if (unfinished) schedule();
      if (changed && anchorAt < entries.length && view.scrollBy) {
        const moved = entries[anchorAt].el.getBoundingClientRect().top - anchorBefore;
        if (Math.abs(moved) >= 1) view.scrollBy({ top: moved, left: 0, behavior: 'instant' });
      }
    } finally { updating = false; }
  }
  function schedule() { if (!windowed || queued) return; queued = view.requestAnimationFrame(() => { queued = 0; update(); }); }
  // The cards are another size (the window, or the size of the covers, changed): what was measured is no more, and the stand-ins are the size of a card again by the shape of a cover.
  function forgetSizes() { heights.clear(); for (const entry of entries) if (!entry.built && entry.el.style && entry.el.style.height) entry.el.style.height = ''; }
  function layoutChanged() { forgetSizes(); schedule(); }
  if (view && view.addEventListener) { view.addEventListener('scroll', schedule, { passive: true }); view.addEventListener('resize', layoutChanged); }

  return {
    // A new list is about to be put on the page: `total` cards in all. Whether they are windowed is decided here, once for the whole list.
    begin(total) {
      // (the cards that are built now are about to be thrown away with the list: their sizes are kept for the stand-ins of the list that replaces it, so a list that is drawn again has the layout it had and the page does not move)
      for (const entry of built) { if (!entry.hkey || !entry.el.isConnected) continue; const size = entry.el.getBoundingClientRect().height; if (size > 0) heights.set(entry.hkey, size); }
      entries.length = 0; built.clear(); cardWidth = 0; windowed = total > threshold; if (queued) { view.cancelAnimationFrame?.(queued); queued = 0; } return windowed; },
    // Puts `items` into `grid`: a stub for each when the list is windowed, else the cards themselves. batch = { make(item) -> the card, stub(item) -> its stand-in, release(card) -> optional, called before a card goes back to a stub }.
    append(grid, items, batch) {
      if (!windowed) { grid.append(...items.map(item => batch.make(item))); return; }
      const fragment = doc.createDocumentFragment();
      const gridKind = grid.className;
      for (const item of items) { const el = batch.stub(item), key = batch.keyOf ? batch.keyOf(item) : '', hkey = key ? gridKind + '|' + key : '', known = hkey ? heights.get(hkey) : 0; if (known > 0) el.style.height = Math.round(known * 100) / 100 + 'px'; entries.push({ item, batch, el, built: false, index: entries.length, hkey }); fragment.appendChild(el); }
      grid.appendChild(fragment);
    },
    // The list is on the page: the cards in and around the window are built at once.
    finish() { update(); },
    refresh: schedule,
    layoutChanged,
    isWindowed: () => windowed,
    stats: () => ({ windowed, entries: entries.length, built: built.size }),
    // The index of the first entry that reaches into the window (the place a remembered position is taken from), or -1.
    firstInView() { if (!windowed || !entries.length) return -1; const at = firstEndingAfter(0); return at < entries.length ? at : -1; },
    entryAt: index => entries[index] || null,
  };
}

// The first element of `nodes` (in page order) whose bottom edge is below the top of the window: by halving, for a list that is long.
export function firstShownIndex(nodes) {
  let low = 0, high = nodes.length;
  while (low < high) { const mid = (low + high) >> 1; if (nodes[mid].getBoundingClientRect().bottom > 0) high = mid; else low = mid + 1; }
  return low;
}
