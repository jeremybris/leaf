// The book area while the window is stretched over two monitors of different sizes (window-span.cjs sends 'leaf:span-layout' with the margins, as percents of the window's width: the same at any zoom and at any display scale). The window covers both monitors, but the
// reader's book area is narrowed by a margin on each side so that it is the box centred on the edge between the monitors: the middle of a two-page spread then falls where the monitors meet and each page is on its own monitor,
// instead of one page being cut by the edge. What is left of the larger monitor is the reader's own background. No margins (monitors of one width, a window that is not stretched) is the book area as it always was.

// A margin as the page takes it: a percent of 0 or more (to a thousandth, and never more than 90), nothing else.
export function cleanMargins(layout) {
  const clean = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 1000) / 1000, 90) : 0; };
  return { left: clean(layout && layout.left), right: clean(layout && layout.right) };
}

// Puts the margins on the page (custom properties of the root and a class of the reader, see style.css) and has the open book laid out again, once, when they changed. `relayout` is what the page does to lay a book out afresh:
// the window's own resize event, which the PDF reader, the EPUB reader and the others already follow.
export function createSpanLayout({ root = document.documentElement, reader = document.getElementById('reader'), relayout = () => window.dispatchEvent(new Event('resize')) } = {}) {
  let applied = '0,0';
  return {
    apply(layout) {
      const margins = cleanMargins(layout), key = margins.left + ',' + margins.right;
      if (key === applied) return false;
      applied = key;
      root.style.setProperty('--span-left', margins.left + '%'); root.style.setProperty('--span-right', margins.right + '%');
      if (reader) reader.classList.toggle('span-margins', margins.left > 0 || margins.right > 0);
      relayout();
      return true;
    },
    current: () => applied,
  };
}

// Listens for the margins from the app (nothing happens in a browser, which has no window of its own to stretch).
export function watchSpanLayout(leaf = typeof window === 'undefined' ? undefined : window.leaf) {
  if (!leaf || typeof leaf.onSpanLayout !== 'function') return null;
  const layout = createSpanLayout(); leaf.onSpanLayout(margins => layout.apply(margins)); return layout;
}
