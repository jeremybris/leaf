// Run with: node --test
// A pinch: the picture the fingers scaled stays on the screen until the page drawn again at its new size replaces it, and the new page takes the place of the preview (the real functions of reader.js against stand-ins).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
function slice(from, to) { const start = reader.indexOf(from), end = reader.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return reader.slice(start, end); }

const ZOOM = slice('const ZOOM_STOP_PAUSE_MS=', '\n}') + '\n}';
const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

// A viewer with a spread in it: a node with a style, matches() and its pictures (page boxes).
function node(kind, pictures) { return { kind, style: {}, matches: selector => selector.split(',').includes('.' + kind), querySelectorAll: () => pictures.map(rect => ({ getBoundingClientRect: () => rect })) }; }
function page({ format = 'PDF', layout = 'single-height', continuous = false, spreads = [], area = box(0, 0, 1200, 800), scroll = { width: 3000, height: 3000, client: [1200, 800] } } = {}) {
  const classes = new Set(), dataset = { renderedZoom: '100' }, calls = [], timers = [];
  const viewer = { children: spreads, firstElementChild: spreads[0] || null, dataset, classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), add: n => classes.add(n), remove: n => classes.delete(n), contains: n => classes.has(n) }, getBoundingClientRect: () => area, scrollTo: (x, y) => calls.push(['scrollTo', x, y]), scrollWidth: scroll.width, scrollHeight: scroll.height, clientWidth: scroll.client[0], clientHeight: scroll.client[1] };
  const timer = { set: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clear: () => {} };
  const factory = new Function('$', 'document', 'updateZoomUi', 'requestAnimationFrame', 'updateViewerPanMode', 'showControls', 'showPdfPage', 'renderComicSpread', 'applyEpubZoom', 'isVisualFormat', 'setTimeout', 'clearTimeout', 'Date', 'pdfPage', 'continuousCalls',
    `let readerLayout=${JSON.stringify(layout)},pdfContinuous=${continuous ? '{relayout(options){continuousCalls.push(["relayout",options]);},preview(scale){continuousCalls.push(["preview",scale]);}}' : 'null'},readerZoom=100,currentBook={format:${JSON.stringify(format)}};
function isAnimation(){return readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';}
function isReflowableText(){return typeof textBook!=='undefined'&&textBook;}
${ZOOM}
return {setZoom,pageCentre,settleAfterRender,zoom:()=>readerZoom,handoff:()=>zoomHandoff,setHandoff:value=>{zoomHandoff=value;}};`);
  const api = factory(id => id === 'viewer' ? viewer : {}, {}, () => {}, fn => calls.push(['raf']), () => calls.push(['panMode']), () => {}, () => calls.push(['showPdfPage']), () => calls.push(['renderComicSpread']), () => calls.push(['applyEpubZoom']), f => ['CBZ', 'CBR'].includes(f), timer.set, timer.clear, { now: () => 5000 }, 1, calls);
  return { ...api, viewer, classes, dataset, calls, timers };
}

test('while the fingers are down the picture is scaled by what they have asked for, the page of an EPUB from its top left corner', () => {
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  p.setZoom(300, false, 100); assert.equal(spread.style.transform, 'scale(3)'); assert.equal(spread.style.transformOrigin, undefined, 'a PDF page is scaled about its middle');
  const view = node('epub-view', []), e = page({ format: 'EPUB', spreads: [view] });
  e.setZoom(200, false, 100); assert.equal(view.style.transform, 'scale(2)'); assert.equal(view.style.transformOrigin, 'top left', 'it is laid out from its top left corner when the zoom is set: the preview is scaled the same way, so it does not jump');
});

test('when the fingers are lifted a PDF page keeps the size the pinch gave it until the new page replaces it (it is not put back to its old size)', () => {
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  p.setZoom(300, false, 100); p.setZoom(300, true, 0, true);
  assert.equal(spread.style.transform, 'scale(3)', 'still scaled');
  assert.ok(p.calls.some(call => call[0] === 'showPdfPage'), 'the new page is being drawn');
  assert.equal(p.dataset.renderedZoom, '100', 'the picture on the screen is still the one drawn for 100% (the new page says 300% when it arrives)');
  assert.equal(p.timers.length, 1); assert.equal(p.timers[0][1], 4000);
  p.timers[0][0](); assert.equal(spread.style.transform, '', 'if no new page ever arrives, the preview is not left on the screen for good');
});

test('a comic spread keeps its preview too; an EPUB, a scrolling document and a panel are not replaced and are cleared at once', () => {
  const comic = node('comic-spread', []), c = page({ format: 'CBZ', spreads: [comic] });
  c.setZoom(200, false, 100); c.setZoom(200, true, 0, true);
  assert.equal(comic.style.transform, 'scale(2)'); assert.ok(c.calls.some(call => call[0] === 'renderComicSpread')); assert.equal(c.dataset.renderedZoom, '100');
  assert.equal(c.handoff(), null, 'a comic spread is scaled from its top left corner, like its new page: no handoff is needed');
  const view = node('epub-view', []), e = page({ format: 'EPUB', spreads: [view] });
  e.setZoom(200, false, 100); e.setZoom(200, true, 0, true);
  assert.equal(view.style.transform, '', 'cleared at once (applyEpubZoom sets the final scale in the same moment)'); assert.ok(e.calls.some(call => call[0] === 'applyEpubZoom')); assert.equal(e.dataset.renderedZoom, '200');
  const strip = node('pdf-spread', [box(0, 0, 100, 100)]), s = page({ continuous: true, spreads: [strip] });
  s.setZoom(200, false, 100); s.setZoom(200, true, 0, true); assert.equal(strip.style.transform, '', 'a scrolling document lays itself out again at once'); assert.equal(s.dataset.renderedZoom, '200');
  assert.deepEqual(s.calls.filter(call => call[0] === 'preview' || call[0] === 'relayout'), [['preview', 2], ['relayout', { keepCenter: true }]], 'it shows the pinch live (scaled about the middle of the screen) and lays itself out again with the middle where it was');
  s.setZoom(150, true); assert.deepEqual(s.calls.filter(call => call[0] === 'relayout').at(-1), ['relayout', { keepCenter: false }], 'a zoom that is not a pinch keeps the page at the top of the screen, as before');
  const panel = node('pdf-spread', [box(0, 0, 100, 100)]), r = page({ layout: 'reading-mode', spreads: [panel] });
  r.setZoom(200, false, 100); r.setZoom(200, true, 0, true); assert.equal(panel.style.transform, '', 'a panel view draws itself at once'); assert.equal(r.dataset.renderedZoom, '200');
});

test('the middle of the page is where it was on the screen: noted at the lift of a pinch, set when the new page arrives', () => {
  // the preview: a 612 x 792 page, scaled 3 times about its middle, is 1836 x 2376 with its middle in the middle of the window
  const preview = node('pdf-spread', [box(-324, -796, 1836, 2376)]), p = page({ spreads: [preview] });
  p.setZoom(300, false, 100); p.setZoom(300, true, 0, true);
  assert.deepEqual(p.handoff(), { x: 594, y: 392, at: 5000 }, 'the middle of the preview');
  // the new page, drawn at 300%, begins at the corner of the viewer: its middle is at (918, 1188)
  const fresh = node('pdf-spread', [box(0, 0, 1836, 2376)]); p.viewer.firstElementChild = fresh; p.calls.length = 0;
  p.settleAfterRender(true);
  assert.deepEqual(p.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0], ['scrollTo', 324, 796]], 'scrolled by 918 - 594 and 1188 - 392: the middle is under the same place as before');
  assert.ok(p.calls.some(call => call[0] === 'panMode'), 'panning is switched on before the picture is painted, not a frame later');
  assert.equal(p.handoff(), null, 'used once');
});

test('the new page is not scrolled further than the page goes, and a stale or missing handoff is left alone', () => {
  const fresh = node('pdf-spread', [box(0, 0, 1836, 2376)]), p = page({ spreads: [fresh], scroll: { width: 1836, height: 2376, client: [1200, 800] } });
  p.setHandoff({ x: -2000, y: -2000, at: 5000 }); p.settleAfterRender(true);
  assert.deepEqual(p.calls.filter(call => call[0] === 'scrollTo').at(-1), ['scrollTo', 636, 1576], 'clamped to the end of the page: 1836 - 1200 and 2376 - 800');
  const beginning = page({ spreads: [fresh] }); beginning.setHandoff({ x: 5000, y: 5000, at: 5000 }); beginning.settleAfterRender(true);
  assert.deepEqual(beginning.calls.filter(call => call[0] === 'scrollTo').at(-1), ['scrollTo', 0, 0], 'and not before the beginning of it');
  const q = page({ spreads: [fresh] }); q.setHandoff({ x: 600, y: 400, at: 5000 - 4001 }); q.settleAfterRender(true);
  assert.deepEqual(q.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0]], 'a handoff older than four seconds belongs to something else');
  const none = page({ spreads: [fresh] }); none.settleAfterRender(true); assert.deepEqual(none.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0]], 'no pinch: the page starts at its corner, as always');
  const comic = page({ spreads: [fresh] }); comic.setHandoff({ x: 600, y: 400, at: 5000 }); comic.settleAfterRender(false);
  assert.deepEqual(comic.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0]], 'a comic spread does not use it'); assert.equal(comic.handoff(), null, 'but it is gone');
  const nothing = node('pdf-spread', []); const empty = page({ spreads: [nothing] }); empty.setHandoff({ x: 1, y: 1, at: 5000 }); assert.doesNotThrow(() => empty.settleAfterRender(true));
  assert.equal(page({ spreads: [nothing] }).pageCentre(nothing), null, 'a spread with no picture has no middle');
});

test('a spread of two pages: the middle is the middle of both', () => {
  const two = node('pdf-spread', [box(100, 50, 400, 700), box(500, 50, 400, 700)]);
  assert.deepEqual(page({ spreads: [two] }).pageCentre(two), { x: 500, y: 400, at: 5000 });
});

test('the safety timer of the preview is stopped when the page arrives, when the next pinch begins and when a book is closed', () => {
  assert.ok(reader.includes('function settleAfterRender(usesHandoff){const viewer=$(\'viewer\'),handoff=zoomHandoff;zoomHandoff=null;clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;'), 'the page arrived');
  assert.ok(reader.includes('clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;return;}'), 'a pinch moves again');
  assert.ok(reader.includes('resetReaderSearch();clearTimeout(saveTimer);clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;'), 'the book is closed');
});

test('the scrolling document frees what is stranded: a ghost under a newer tile goes at once, a page with a ghost is looked at by the release loop, a previewed zoom is laid out around its preview', () => {
  const continuous = fs.readFileSync(new URL('../src/renderer/pdf-continuous.js', import.meta.url), 'utf8');
  assert.ok(continuous.includes('function dropCoveredGhosts(page, from, to) {'), 'covered ghosts');
  assert.ok(continuous.includes('if (page.ghost) active.add(page.n);'), 'a page with a ghost is in the set update() releases from');
  assert.ok(continuous.includes("if (page.ghost) { dropCoveredGhosts(page, tile.top / page.h, (tile.top + tile.height) / page.h); if (!page.ghost.children.length || page.tiles.every(other => other.state === 'done')) removeGhost(page); }"), 'a tile that is drawn covers what is under it');
  assert.ok(continuous.includes('if (keepCenter || previewAnchor) {'), 'the slider, which is previewed too, lands where its preview was');
  assert.ok(continuous.includes('page.ghost.children.length > 12'), 'and never more than a dozen ghosts on a page');
});

test('wired: the swap of a PDF page and of a comic spread use it, a pinch\'s lift asks for it, and a closed book forgets it', () => {
  assert.ok(reader.includes('viewer.replaceChildren(spread);settleAfterRender(true);viewer.dataset.renderedZoom=String(readerZoom);schedulePdfPrefetch('), 'a PDF page');
  assert.ok(reader.includes('viewer.replaceChildren(spread);settleAfterRender(false);viewer.dataset.renderedZoom=String(readerZoom);save(pages[pages.length-1]/comicPages.length'), 'a comic spread');
  assert.ok(reader.includes('pinchStart=null;setZoom(readerZoom,true,0,true);lastSwipeAt=Date.now();'), 'the lift of a pinch');
  assert.match(reader, /readerZoom=100;zoomStoppedAt=0;zoomHandoff=null;panStart=null;/, 'closing a book');
  assert.ok(!/viewer\.replaceChildren\(spread\);viewer\.scrollTo\(0,0\)/.test(reader), 'no swap is left that puts the page at its corner without setting the viewer up first');
});
