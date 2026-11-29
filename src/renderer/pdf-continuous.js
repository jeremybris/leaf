// The continuous reader for scrolling documents (see page-geometry.js): every page is fitted to the width of the
// reader and the pages are joined end to end, so the whole book is one long scroll.
//
// A book may have a thousand pages, some of them tens of thousands of points tall, so nothing is drawn until it
// is near the screen:
//  - every page has a placeholder of the right height (the true height once the page has been looked at, an
//    estimate from the pages already seen until then); when a page turns out taller or shorter than estimated
//    the pages above the screen change size and the scroll position is corrected, so the text on screen stays put;
//  - a page is drawn in tiles (at most 4096 device pixels tall), only those close to the screen, and tiles that
//    are far away are dropped again, so memory stays small however far the reader scrolls;
//  - looking at pages and drawing tiles are done a few at a time, the ones nearest the screen first.
// Links and search hits are laid over each page by `buildLayer`, supplied by the reader.

import './pdf-continuous.css';

const TILE_PIXELS = 4096, MAX_CANVAS_WIDTH = 5000, RENDER_MARGIN = 1400, KEEP_MARGIN = 4500, MAX_MEASURES = 3, MAX_RENDERS = 2, FIRST_PAINT_WAIT_MS = 20000;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function createContinuousViewer({ viewer, doc, sizes, getZoom, isStale, onPosition, buildLayer, page: startPage = 1, fraction: startFraction = 0 }) {
  const total = doc.numPages, known = new Map(), active = new Set(), pending = new Map(), running = { measure: 0, render: 0 }, waiters = [];
  for (const size of sizes || []) if (size && size.w > 0 && size.h > 0) known.set(size.n, { w: size.w, h: size.h });
  let pages = [], container = null, width = 0, ratio = 1, tileHeight = 2730, token = 0, destroyed = false, frame = 0, estimate = 1.4, lastGoTo = 0;
  // Nothing has been reported yet, so the first look at the screen always reports where it is (even page 1, top).
  let position = { page: 0, fraction: -1 };

  const median = list => { const sorted = list.slice().sort((a, b) => a - b), middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
  const refreshEstimate = () => { const aspects = [...known.values()].map(size => size.h / size.w); if (aspects.length) estimate = median(aspects); };
  const heightOf = n => { const size = known.get(n); return Math.max(1, Math.round(width * (size ? size.h / size.w : estimate))); };
  const pageTop = n => container.offsetTop + pages[n].el.offsetTop;
  // The page that holds the vertical position `y` (the last page that starts at or above it).
  function pageAt(y) {
    let low = 1, high = total;
    while (low < high) { const middle = (low + high + 1) >> 1; if (pageTop(middle) <= y) low = middle; else high = middle - 1; }
    return low;
  }
  const stale = () => destroyed || isStale();

  function makeTiles(page) {
    page.tiles = [];
    for (let top = 0, index = 0; top < page.h; top += tileHeight, index++) {
      const tile = { index, top, height: Math.min(tileHeight, page.h - top), el: document.createElement('div'), canvas: null, task: null, state: 'idle' };
      tile.el.className = 'pdf-tile'; tile.el.style.top = top + 'px'; tile.el.style.height = tile.height + 'px';
      page.el.prepend(tile.el); page.tiles.push(tile);
    }
  }
  function dropTiles(page) {
    for (const tile of page.tiles || []) { tile.task?.cancel?.(); tile.task = null; if (tile.canvas) { tile.canvas.width = tile.canvas.height = 0; tile.canvas = null; } tile.el.remove(); }
    page.tiles = null; removeGhost(page);
  }
  function removeGhost(page) {
    if (!page.ghost) return;
    for (const canvas of page.ghost.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
    page.ghost.remove(); page.ghost = null;
  }
  // A ghost tile that lies inside the span (shares of the page's height) of a tile that is painted now, or was painted more recently, is hidden under it and is of no use: it goes (its canvas is let go at once).
  function dropCoveredGhosts(page, from, to) {
    if (!page.ghost) return;
    for (const child of [...page.ghost.children]) {
      const span = child._span;
      if (span && span[0] >= from - 0.002 && span[1] <= to + 0.002) { for (const canvas of child.querySelectorAll('canvas')) canvas.width = canvas.height = 0; child.remove(); }
    }
  }
  function releasePage(page) {
    for (const tile of page.tiles || []) {
      tile.task?.cancel?.(); tile.task = null;
      if (tile.canvas) { tile.canvas.width = tile.canvas.height = 0; tile.canvas = null; tile.el.replaceChildren(); }
      tile.state = 'idle';
    }
    page.proxy?.cleanup?.(); page.proxy = null; active.delete(page.n); removeGhost(page);
  }
  function cancelWork() { pending.clear(); for (const n of [...active]) if (pages[n]) releasePage(pages[n]); }

  // Lays the whole book out: one placeholder per page, the page at the top of the screen kept where it is.
  function build(anchorPage, anchorFraction) {
    token++; cancelWork(); refreshEstimate();
    viewer.classList.add('pdf-continuous-mode');
    // One pixel short of the space beside the scrollbar: at a fractional display scale a column exactly as wide as
    // the space overflows it by a device pixel and a horizontal scrollbar appears for nothing.
    width = Math.max(320, Math.floor(Math.max(321, viewer.clientWidth) * getZoom() / 100) - 1);
    ratio = clamp(Math.min(1.5, window.devicePixelRatio || 1, MAX_CANVAS_WIDTH / width), 0.5, 1.5);
    tileHeight = Math.max(512, Math.floor(TILE_PIXELS / ratio));
    container = document.createElement('div'); container.className = 'pdf-continuous'; container.style.width = width + 'px';
    pages = new Array(total + 1);
    const fragment = document.createDocumentFragment();
    for (let n = 1; n <= total; n++) {
      const el = document.createElement('div'); el.className = 'pdf-cpage pdf-page-wrap'; el.dataset.pageNumber = String(n);
      const h = heightOf(n); el.style.height = h + 'px';
      pages[n] = { n, el, h, tiles: null, layer: false, proxy: null };
      fragment.append(el);
    }
    container.append(fragment); viewer.replaceChildren(container);
    scrollToPage(anchorPage, anchorFraction);
    if (viewer.scrollWidth > viewer.clientWidth) viewer.scrollLeft = (viewer.scrollWidth - viewer.clientWidth) / 2;
    update();
  }
  function scrollToPage(n, fraction) {
    n = clamp(Math.floor(Number(n)) || 1, 1, total);
    viewer.scrollTop = pageTop(n) + clamp(Number(fraction) || 0, 0, 1) * pages[n].h;
  }

  // The pages are laid out again at a new width (the zoom or the window changed) without taking away what is painted. What is painted on a page becomes a ghost: the same tiles, kept at their share of the page (so they
  // stretch with it), under the tiles that are drawn next; each new tile covers what it replaces, and a page that is all drawn again lets its ghost go. Links, search hits and pen lines were laid out for the old width: they are built again.
  function ghostTiles(page) {
    if (!page.tiles) return;
    for (const tile of page.tiles) {
      tile.task?.cancel?.(); tile.task = null;
      if (tile.canvas && page.h > 0) {
        if (!page.ghost) { page.ghost = document.createElement('div'); page.ghost.className = 'pdf-ghost'; page.el.prepend(page.ghost); }
        tile.el.style.top = (tile.top / page.h * 100) + '%'; tile.el.style.height = (tile.height / page.h * 100) + '%';
        dropCoveredGhosts(page, tile.top / page.h, (tile.top + tile.height) / page.h);
        tile.el._span = [tile.top / page.h, (tile.top + tile.height) / page.h];
        page.ghost.append(tile.el);
      } else tile.el.remove();
    }
    if (page.ghost) active.add(page.n);   // (a page with a ghost is looked at by update(): far from the screen it is released, ghost and all)
    while (page.ghost && page.ghost.children.length > 12) { const old = page.ghost.firstElementChild; for (const canvas of old.querySelectorAll('canvas')) canvas.width = canvas.height = 0; old.remove(); }
    page.tiles = null; page.proxy?.cleanup?.(); page.proxy = null; page.layer = false; page.el.leafViewport = null;
    for (const child of [...page.el.children]) if (!child.classList.contains('pdf-ghost')) child.remove();
  }
  // The point of the book in the middle of the screen: where it is in the pages (container coordinates) and where it is on the screen. A pinch is shown scaled about that point, and the pages are laid out again with it
  // at the same place on the screen.
  let previewAnchor = null;
  function anchorAtMiddle() {
    return { x: viewer.scrollLeft + viewer.clientWidth / 2 - container.offsetLeft, y: viewer.scrollTop + viewer.clientHeight / 2 - container.offsetTop, screenX: viewer.clientWidth / 2, screenY: viewer.clientHeight / 2 };
  }
  function relayoutSoft(anchor) {
    refreshEstimate();
    const nextWidth = Math.max(320, Math.floor(Math.max(321, viewer.clientWidth) * getZoom() / 100) - 1);
    if (nextWidth === width) return;
    token++; pending.clear(); active.clear(); width = nextWidth;
    ratio = clamp(Math.min(1.5, window.devicePixelRatio || 1, MAX_CANVAS_WIDTH / width), 0.5, 1.5);
    tileHeight = Math.max(512, Math.floor(TILE_PIXELS / ratio));
    for (let n = 1; n <= total; n++) ghostTiles(pages[n]);
    container.style.width = width + 'px';
    for (let n = 1; n <= total; n++) { const page = pages[n], h = heightOf(n); page.h = h; page.el.style.height = h + 'px'; }
    if (anchor.middle) {
      viewer.scrollTop = Math.max(0, pageTop(anchor.page) + anchor.fraction * pages[anchor.page].h - anchor.screenY);
      if (viewer.scrollWidth > viewer.clientWidth) viewer.scrollLeft = Math.max(0, container.offsetLeft + anchor.across * width - anchor.screenX);
    } else {
      scrollToPage(anchor.page, anchor.fraction);
      if (viewer.scrollWidth > viewer.clientWidth) viewer.scrollLeft = (viewer.scrollWidth - viewer.clientWidth) / 2;
    }
    update();
  }

  // A page's true size is applied. A page above the screen changes height, so the screen is moved to match and the
  // text stays put; the page at the top of the screen keeps the same share of itself above the top edge.
  function applySize(n) {
    const page = pages[n]; if (!page) return;
    const h = heightOf(n); if (h === page.h) return;
    const top = pageTop(n), was = page.h, scroll = viewer.scrollTop;
    page.h = h; page.el.style.height = h + 'px'; dropTiles(page); active.delete(n);
    if (top + was <= scroll + 0.5) viewer.scrollTop = scroll + (h - was);
    else if (top <= scroll) viewer.scrollTop = top + (scroll - top) / was * h;
  }

  function update() {
    frame = 0; if (destroyed || !container) return;
    const top = viewer.scrollTop, view = viewer.clientHeight, bottom = top + view, middle = (top + bottom) / 2;
    const current = pageAt(top + 2), fraction = clamp((top - pageTop(current)) / pages[current].h, 0, 1);
    const atBottom = bottom >= viewer.scrollHeight - 2;   // (the very end of the document is on screen: a last page that is shorter than the window never reaches the top of it)
    if (current !== position.page || Math.abs(fraction - position.fraction) > 0.0005 || atBottom !== position.atBottom) { position = { page: current, fraction, atBottom }; onPosition?.(position); }
    const low = top - RENDER_MARGIN, high = bottom + RENDER_MARGIN, first = pageAt(low), last = pageAt(high), want = new Map();
    for (let n = first; n <= last; n++) {
      const page = pages[n], base = pageTop(n);
      if (!known.has(n)) { want.set('m' + n, { kind: 'measure', n, distance: Math.abs(base + page.h / 2 - middle) }); continue; }
      if (!page.tiles) makeTiles(page);
      for (const tile of page.tiles) {
        const from = base + tile.top, to = from + tile.height;
        if (to < low || from > high || tile.state !== 'idle') continue;
        want.set('t' + n + ':' + tile.index, { kind: 'tile', n, tile, distance: Math.abs((from + to) / 2 - middle) });
      }
    }
    pending.clear(); for (const [key, job] of want) pending.set(key, job);
    for (const n of [...active]) { const base = pageTop(n); if (base + pages[n].h < top - KEEP_MARGIN || base > bottom + KEEP_MARGIN) releasePage(pages[n]); }
    pump();
  }
  const requestUpdate = () => { if (!frame && !destroyed) frame = requestAnimationFrame(update); };

  function pump() {
    for (;;) {
      let best = null, bestKey = null;
      for (const [key, job] of pending) {
        if (job.kind === 'measure' ? running.measure >= MAX_MEASURES : running.render >= MAX_RENDERS) continue;
        if (!best || job.distance < best.distance) { best = job; bestKey = key; }
      }
      if (!best) return;
      pending.delete(bestKey);
      if (best.kind === 'measure') void measure(best.n); else void draw(best.n, best.tile);
    }
  }

  async function measure(n) {
    const mine = token; running.measure++;
    try { const proxy = await doc.getPage(n), view = proxy.getViewport({ scale: 1 }); if (mine !== token || stale()) return; known.set(n, { w: view.width, h: view.height }); applySize(n); }
    catch (error) { if (mine === token && !stale()) { console.warn('Page ' + n + ' could not be measured:', error); known.set(n, { w: 612, h: Math.round(612 * estimate) }); applySize(n); } }
    finally { running.measure--; requestUpdate(); }
  }

  async function draw(n, tile) {
    const mine = token, page = pages[n]; tile.state = 'busy'; running.render++;
    try {
      const proxy = await doc.getPage(n); if (mine !== token || stale() || page.tiles?.[tile.index] !== tile) { tile.state = 'idle'; return; }
      page.proxy = proxy; active.add(n);
      const size = known.get(n), viewport = proxy.getViewport({ scale: width / size.w });
      const canvas = document.createElement('canvas'); canvas.width = Math.ceil(width * ratio); canvas.height = Math.ceil(tile.height * ratio);
      const context = canvas.getContext('2d', { alpha: false }); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
      tile.task = proxy.render({ canvasContext: context, viewport, transform: [ratio, 0, 0, ratio, 0, -tile.top * ratio] });
      await tile.task.promise; tile.task = null;
      if (mine !== token || stale() || page.tiles?.[tile.index] !== tile || tile.state !== 'busy') { canvas.width = canvas.height = 0; if (tile.state === 'busy') tile.state = 'idle'; return; }
      tile.el.replaceChildren(canvas); tile.canvas = canvas; tile.state = 'done';
      if (page.ghost) { dropCoveredGhosts(page, tile.top / page.h, (tile.top + tile.height) / page.h); if (!page.ghost.children.length || page.tiles.every(other => other.state === 'done')) removeGhost(page); }
      if (!page.layer) { page.layer = true; page.el.leafViewport = viewport; void Promise.resolve(buildLayer(page.el, proxy, n, viewport, () => mine !== token || stale())).catch(error => console.warn('Page ' + n + ' links could not be added:', error)); }
      for (const waiter of waiters.splice(0)) if (waiter.n === n) waiter.resolve(); else waiters.push(waiter);
    } catch (error) {
      tile.task = null; tile.state = 'idle';
      if (error?.name !== 'RenderingCancelledException' && mine === token && !stale()) { console.warn('Page ' + n + ' could not be drawn:', error); tile.state = 'failed'; }
    } finally { running.render--; requestUpdate(); }
  }

  async function ensureSize(n) {
    if (known.has(n)) return known.get(n);
    const proxy = await doc.getPage(n), view = proxy.getViewport({ scale: 1 }); known.set(n, { w: view.width, h: view.height }); return known.get(n);
  }

  // Moves to a page: to its top, to a fraction of the way down it, or to a distance in points from its top.
  // Resolves once something of the page is on screen (or after a while).
  async function goTo(target, { fraction = 0, points = null } = {}) {
    if (destroyed || !container) return;
    const n = clamp(Math.floor(Number(target)) || 1, 1, total), mine = token, turn = ++lastGoTo;
    // The page is looked at first, so "a fraction of the way down" means the page as it really is, not as estimated.
    try { const size = await ensureSize(n); if (points !== null) fraction = points / size.h; } catch { if (points !== null) fraction = 0; }
    if (mine !== token || turn !== lastGoTo || destroyed) return;
    applySize(n); scrollToPage(n, fraction); update();
    // A page already painted has something on screen now: no new paint is coming to wait for.
    if (pages[n]?.tiles?.some(tile => tile.state === 'done')) return;
    await new Promise(resolve => { const waiter = { n, resolve }; waiters.push(waiter); setTimeout(resolve, FIRST_PAINT_WAIT_MS); });
  }

  const onScroll = () => requestUpdate();
  viewer.addEventListener('scroll', onScroll, { passive: true });
  build(startPage, startFraction);

  return {
    goTo,
    position: () => ({ ...position }),
    // The page the reader is on: the one across the middle of the window (a match scrolled to the middle of the screen is on the page it belongs to,
    // even when the top of the window still shows the bottom of the page before).
    centerPage: () => (destroyed || !container ? position.page : pageAt(viewer.scrollTop + viewer.clientHeight / 2)),
    pageCount: () => total,
    // The pages are laid out again (the window or the zoom changed) with the page on screen kept in view.
    // With keepCenter (the end of a pinch) the middle of the screen stays where it was; otherwise the page at the top of the screen is kept in view. What is painted stays on screen meanwhile (see ghostTiles).
    relayout: ({ keepCenter = false } = {}) => {
      if (destroyed || !container) return;
      if (container.style.transform) { container.style.transform = ''; container.style.transformOrigin = ''; }
      let anchor = { middle: false, page: position.page, fraction: position.fraction };
      if (keepCenter || previewAnchor) {
        const at = previewAnchor || anchorAtMiddle(), page = pageAt(at.y + container.offsetTop);
        anchor = { middle: true, page, fraction: clamp((at.y + container.offsetTop - pageTop(page)) / pages[page].h, 0, 1), across: width > 0 ? at.x / width : 0.5, screenX: at.screenX, screenY: at.screenY };
      }
      previewAnchor = null;
      relayoutSoft(anchor);
    },
    // While the fingers of a pinch are down the pages are shown scaled about the point between them (focus: { x, y } in the viewer; none: the middle of the screen), and follow that point when the fingers move.
    preview: (scale, focus = null) => {
      if (destroyed || !container) return;
      const at = focus || { x: viewer.clientWidth / 2, y: viewer.clientHeight / 2 };
      if (!container.style.transform) { previewAnchor = { x: viewer.scrollLeft + at.x - container.offsetLeft, y: viewer.scrollTop + at.y - container.offsetTop, screenX: at.x, screenY: at.y, startX: at.x, startY: at.y }; }
      previewAnchor.screenX = at.x; previewAnchor.screenY = at.y;
      container.style.transformOrigin = previewAnchor.x + 'px ' + previewAnchor.y + 'px';
      container.style.transform = 'translate(' + (at.x - previewAnchor.startX).toFixed(2) + 'px, ' + (at.y - previewAnchor.startY).toFixed(2) + 'px) scale(' + scale + ')';
    },
    scrollBy: dy => viewer.scrollBy(0, dy),
    destroy() {
      destroyed = true; cancelAnimationFrame(frame); viewer.removeEventListener('scroll', onScroll); cancelWork();
      for (const page of pages) if (page) dropTiles(page);
      container?.remove(); container = null; pages = []; viewer.classList.remove('pdf-continuous-mode');
      for (const waiter of waiters.splice(0)) waiter.resolve();
    },
  };
}
