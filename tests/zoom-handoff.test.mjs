// Run with: node --test
// The zoom (rebuilt in 2.0.6): what is under the point of a zoom (the middle of the two fingers, the pointer, the middle of the window) stays under it, while the fingers are down and when the page drawn again
// at its new size replaces the picture; and a pinch is as fine as the fingers, not in steps of ten (the real functions of reader.js against stand-ins).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
function slice(from, to) { const start = reader.indexOf(from), end = reader.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return reader.slice(start, end); }

const ZOOM = slice('const ZOOM_STOP_PAUSE_MS=', '\nfunction applyEpubZoom(');
const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

// A viewer with a spread in it: a node with a style, matches(), its own box (as laid out, before any preview) and its pictures (page boxes).
function node(kind, pictures, own = pictures[0] || box(0, 0, 0, 0)) { return { kind, style: {}, matches: selector => selector.split(',').includes('.' + kind), getBoundingClientRect: () => own, querySelectorAll: () => pictures.map(rect => ({ getBoundingClientRect: () => rect })) }; }
function page({ format = 'PDF', layout = 'single-height', continuous = false, spreads = [], area = box(0, 0, 1200, 800), scroll = { width: 3000, height: 3000, client: [1200, 800] } } = {}) {
  const classes = new Set(), dataset = { renderedZoom: '100' }, calls = [], timers = [];
  const viewer = { children: spreads, firstElementChild: spreads[0] || null, dataset, scrollLeft: 0, scrollTop: 0, classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), add: n => classes.add(n), remove: n => classes.delete(n), contains: n => classes.has(n) }, getBoundingClientRect: () => area, scrollTo: (x, y) => calls.push(['scrollTo', x, y]), scrollWidth: scroll.width, scrollHeight: scroll.height, clientWidth: scroll.client[0], clientHeight: scroll.client[1] };
  const timer = { set: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, clear: () => {} };
  const factory = new Function('$', 'document', 'updateZoomUi', 'requestAnimationFrame', 'updateViewerPanMode', 'showControls', 'showPdfPage', 'renderComicSpread', 'applyEpubZoom', 'isVisualFormat', 'setTimeout', 'clearTimeout', 'Date', 'pdfPage', 'continuousCalls',
    `let readerLayout=${JSON.stringify(layout)},pdfContinuous=${continuous ? '{relayout(options){continuousCalls.push(["relayout",options]);},preview(scale,focus){continuousCalls.push(["preview",scale,focus]);}}' : 'null'},readerZoom=100,currentBook={format:${JSON.stringify(format)}};
function isAnimation(){return readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';}
function isReflowableText(){return typeof textBook!=='undefined'&&textBook;}
${ZOOM}
return {setZoom,pageBox,pageCentre,zoomFocusOf,previewOf,settleAfterRender,zoom:()=>readerZoom,handoff:()=>zoomHandoff,setHandoff:value=>{zoomHandoff=value;}};`);
  const api = factory(id => id === 'viewer' ? viewer : {}, {}, () => {}, fn => calls.push(['raf']), () => calls.push(['panMode']), () => calls.push(['controls']), () => calls.push(['showPdfPage']), () => calls.push(['renderComicSpread']), () => calls.push(['applyEpubZoom']), f => ['CBZ', 'CBR'].includes(f), timer.set, timer.clear, { now: () => 5000 }, 1, calls);
  return { ...api, viewer, classes, dataset, calls, timers };
}
// Where a point of the node's own layout is on the screen under the preview that is on it.
function shown(p, spread, x, y) { const was = p.previewOf(spread), own = spread.getBoundingClientRect(); return { x: own.left + was.x + was.scale * (x - own.left), y: own.top + was.y + was.scale * (y - own.top) }; }
const near = (a, b, message) => assert.ok(Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05, (message || '') + ' ' + JSON.stringify(a) + ' ≠ ' + JSON.stringify(b));

test('while the fingers are down, what is under the middle of them stays under it wherever the page drawn again could be scrolled to; it follows the fingers when they move', () => {
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  // at 150% the page (918 wide) still fits across the viewer (1200): it stays in the middle across, as the page drawn again will be; down, it is longer than the viewer and follows the fingers
  p.setZoom(150, false, 100, false, { x: 700, y: 600 });
  assert.equal(spread.style.transformOrigin, '0 0'); assert.deepEqual(p.previewOf(spread), { x: -153, y: -298, scale: 1.5 });
  assert.equal(Math.round(shown(p, spread, 294, 4).x), 141, 'in the middle across: (1200 - 918) / 2'); assert.ok(Math.abs(shown(p, spread, 700, 600).y - 600) < 0.05, 'the place under the fingers has not moved down or up');
  p.setZoom(300, false, 100, false, { x: 700, y: 600 }); near(shown(p, spread, 700, 600), { x: 700, y: 600 }, 'three times the size, larger than the viewer both ways: the place under the fingers is under them');
  p.setZoom(220, false, 100, false, { x: 800, y: 400 }); near(shown(p, spread, 700, 600), { x: 800, y: 400 }, 'the fingers moved: the same place of the page is under them');
  assert.ok(p.classes.has('pinch-settling'), 'no scroll bars come and go under the fingers');
});

test('the preview is never where the page drawn again could not be: no gap at an edge of the viewer, and at 100% the page does not move at all (the jump at the lift of the fingers)', () => {
  // the fingers on the top left corner of the page, zooming to 200%: the corner cannot stay under them (the page would leave the right and the bottom of the viewer empty of nothing, but its corner inside it): it goes to the corner of the viewer
  const corner = node('pdf-spread', [box(294, 4, 612, 792)]), q = page({ spreads: [corner] });
  q.setZoom(200, false, 100, false, { x: 294, y: 4 }); near(shown(q, corner, 294, 4), { x: 0, y: 0 }, 'the corner of the page at the corner of the viewer, as scrolled all the way');
  // dragged far to the right while zoomed: the left edge of the page stops at the left edge of the viewer
  q.setZoom(200, false, 100, false, { x: 1100, y: 700 }); near(shown(q, corner, 294, 4), { x: 0, y: 0 });
  // dragged far to the left: the right edge of the page (1224 wide) stops at the right edge of the viewer
  q.setZoom(200, false, 100, false, { x: -900, y: -900 }); near(shown(q, corner, 294, 4), { x: 1200 - 1224, y: 800 - 1584 });
  // a page at 100%, the fingers pinching in (which cannot make it smaller) and moving about: it stays exactly where it is
  const still = node('pdf-spread', [box(294, 4, 612, 792)]), s = page({ spreads: [still] });
  for (const at of [{ x: 100, y: 100 }, { x: 900, y: 700 }, { x: 600, y: 20 }]) { s.setZoom(60, false, 100, false, at); assert.deepEqual(s.previewOf(still), { x: 0, y: 0, scale: 1 }, 'not moved'); assert.equal(s.zoom(), 100); }
  // zooming out from 200% to 100% with the fingers in a corner: the page comes back to its own place, not to the corner
  const back = node('pdf-spread', [box(294, 4, 612, 792)]), b = page({ spreads: [back] }); b.dataset.renderedZoom = '100';
  b.setZoom(200, false, 100, false, { x: 600, y: 400 }); b.setZoom(100, false, 200, false, { x: 80, y: 60 }); assert.deepEqual(b.previewOf(back), { x: 0, y: 0, scale: 1 });
  assert.ok(reader.includes('function previewPlace(move,start,size,from,room){if(size<=room+1)return from+(room-size)/2-start;const most=from-start,least=from+room-size-start;return Math.max(least,Math.min(most,move));}'));
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes('body.is-android .viewer{scrollbar-width:none}body.is-android .viewer::-webkit-scrollbar{width:0;height:0}@media (pointer:coarse){.viewer{scrollbar-width:none}.viewer::-webkit-scrollbar{width:0;height:0}}'), 'no scroll bars where a finger scrolls: they made the page drawn again a little smaller than the picture the fingers had left');
});

test('a pinch is as fine as the fingers; the buttons, the wheel and the slider go in steps of ten', () => {
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  const sizes = []; for (const asked of [100.4, 101.26, 102.3, 103.94, 137.5]) { p.setZoom(asked, false, 100, false, { x: 600, y: 400 }); sizes.push(p.zoom()); }
  assert.deepEqual(sizes, [100.4, 101.3, 102.3, 103.9, 137.5], 'in tenths of a per cent: steps of ten were the stutter of a slow pinch');
  p.setZoom(p.zoom(), true, 0, true, { x: 600, y: 400 }); assert.equal(p.zoom(), 137.5, 'the lift keeps the size the fingers left: the picture does not snap to a step');
  p.setZoom(p.zoom() + 10, true); assert.equal(p.zoom(), 150, 'a button from there goes to a step of ten');
  p.setZoom(144, true); assert.equal(p.zoom(), 140); p.setZoom(999, true); assert.equal(p.zoom(), 300); p.setZoom(120, false, 300, false, { x: 1, y: 1 }); p.setZoom(40, false, 300, false, { x: 1, y: 1 }); assert.equal(p.zoom(), 100, 'never under 100%');
  // a hair under 100% at the start of a pinch is not "zoom out at 100%": the interface comes only for a real pinch in
  const calm = page({ spreads: [node('pdf-spread', [box(294, 4, 612, 792)])] });
  calm.setZoom(98.7, false, 100, false, { x: 600, y: 400 }); assert.ok(!calm.calls.some(call => call[0] === 'controls')); calm.setZoom(93, false, 100, false, { x: 600, y: 400 }); assert.ok(calm.calls.some(call => call[0] === 'controls'));
});

test('a second pinch begun while the preview of the first is still on the screen starts from where the picture is', () => {
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  p.setZoom(200, false, 100, false, { x: 600, y: 400 }); p.setZoom(200, true, 0, true, { x: 600, y: 400 });
  assert.match(spread.style.transform, /^translate\(-?[\d.]+px, -?[\d.]+px\) scale\(2\)$/, 'the preview stays until the new page arrives');
  // the node's box as the screen shows it now (its layout box moved and scaled by the preview)
  const was = p.previewOf(spread), laid = box(294, 4, 612, 792); spread.getBoundingClientRect = () => box(laid.left + was.x, laid.top + was.y, laid.width * was.scale, laid.height * was.scale); spread.querySelectorAll = () => [{ getBoundingClientRect: spread.getBoundingClientRect }];
  const place = { x: 800, y: 500 }, onPage = { x: laid.left + (place.x - (laid.left + was.x)) / was.scale, y: laid.top + (place.y - (laid.top + was.y)) / was.scale };
  p.setZoom(250, false, 200, false, place); const now = p.previewOf(spread);
  near({ x: laid.left + now.x + now.scale * (onPage.x - laid.left), y: laid.top + now.y + now.scale * (onPage.y - laid.top) }, place, 'the place under the new fingers stays under them');
  assert.equal(now.scale, 2.5, 'against the picture that is drawn (100%), not against the preview');
});

test('when the fingers are lifted the picture keeps its place and size until the new page replaces it, and the new page is put where the picture was', () => {
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  p.setZoom(300, false, 100, false, { x: 700, y: 600 });
  // what the screen shows at the lift: the page three times as large, the place under the fingers still at (700, 600)
  const was = p.previewOf(spread), preview = box(294 + was.x, 4 + was.y, 612 * 3, 792 * 3); spread.querySelectorAll = () => [{ getBoundingClientRect: () => preview }];
  p.setZoom(300, true, 0, true, { x: 700, y: 600 });
  assert.match(spread.style.transform, /scale\(3\)$/, 'still scaled'); assert.ok(p.calls.some(call => call[0] === 'showPdfPage'), 'the new page is being drawn');
  assert.equal(p.dataset.renderedZoom, '100', 'the picture on the screen is still the one drawn for 100% (the new page says 300% when it arrives)');
  const handoff = p.handoff(); assert.deepEqual([handoff.x, handoff.y, handoff.at], [700, 600, 5000]); assert.ok(Math.abs(handoff.fx - (700 - 294) / 612) < 1e-6 && Math.abs(handoff.fy - (600 - 4) / 792) < 1e-6, 'the place of the page: as fractions of its box');
  assert.equal(p.timers.length, 1); assert.equal(p.timers[0][1], 4000);
  // the new page, drawn at 300%, begins at the corner of the viewer
  const fresh = node('pdf-spread', [box(0, 0, 1836, 2376)]); p.viewer.firstElementChild = fresh; p.calls.length = 0;
  p.settleAfterRender(true);
  assert.deepEqual(p.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0], ['scrollTo', Math.round((700 - 294) / 612 * 1836 - 700), Math.round((600 - 4) / 792 * 2376 - 600)]], 'scrolled so that the same place of the page is under (700, 600)');
  assert.ok(p.calls.some(call => call[0] === 'panMode'), 'panning is switched on before the picture is painted, not a frame later'); assert.equal(p.handoff(), null, 'used once');
  const lost = page({ spreads: [node('pdf-spread', [box(294, 4, 612, 792)])] }); lost.setZoom(200, false, 100, false, { x: 600, y: 400 }); lost.setZoom(200, true, 0, true, { x: 600, y: 400 });
  lost.timers[0][0](); assert.equal(lost.viewer.children[0].style.transform, '', 'if no new page ever arrives, the preview is not left on the screen for good');
});

test('a comic spread is put where the fingers were too (it used to jump to its top left corner); the buttons keep the middle of the window, the wheel the pointer', () => {
  const comic = node('comic-spread', [box(300, 0, 600, 800)], box(0, 0, 1200, 800)), c = page({ format: 'CBZ', spreads: [comic] });   // (a comic spread is as large as the viewer, its page in the middle of it)
  c.setZoom(200, false, 100, false, { x: 750, y: 600 }); const was = c.previewOf(comic); comic.querySelectorAll = () => [{ getBoundingClientRect: () => box(was.x + 2 * 300, was.y, 1200, 1600) }];
  c.setZoom(200, true, 0, true, { x: 750, y: 600 });
  assert.match(comic.style.transform, /scale\(2\)$/); assert.ok(c.calls.some(call => call[0] === 'renderComicSpread')); assert.equal(c.dataset.renderedZoom, '100');
  const fresh = node('comic-spread', [box(0, 0, 1200, 1600)]); c.viewer.firstElementChild = fresh; c.calls.length = 0; c.settleAfterRender(true);
  assert.deepEqual(c.calls.filter(call => call[0] === 'scrollTo').at(-1), ['scrollTo', 150, 600], 'three quarters across and three quarters down the page is under (750, 600) again');
  assert.ok(reader.includes('viewer.replaceChildren(spread);settleAfterRender(true);viewer.dataset.renderedZoom=String(readerZoom);save(pages[pages.length-1]/comicPages.length'), 'the comic spread asks for it');
  // a button: no point given, so the middle of the window (600, 400) is kept
  const b = page({ spreads: [node('pdf-spread', [box(294, 4, 612, 792)])] }); b.setZoom(200, true);
  assert.deepEqual([b.handoff().x, b.handoff().y], [600, 400]); assert.ok(Math.abs(b.handoff().fx - 0.5) < 1e-6 && Math.abs(b.handoff().fy - 0.5) < 1e-6);
  assert.ok(reader.includes('setZoom(readerZoom+(event.deltaY<0?10:-10),true,0,false,{x:event.clientX,y:event.clientY});'), 'Ctrl and the wheel zoom about the pointer');
});

test('an EPUB, a scrolling document and a panel are not replaced: their preview is cleared at once, and they are put where the fingers were', () => {
  const view = node('epub-view', [], box(100, 0, 1000, 800)), e = page({ format: 'EPUB', spreads: [view] });
  e.setZoom(200, false, 100, false, { x: 600, y: 400 }); assert.deepEqual(e.previewOf(view), { x: -500, y: -400, scale: 2 }); assert.ok(!e.classes.has('pinch-settling'));
  e.setZoom(200, true, 0, true, { x: 600, y: 400 });
  assert.equal(view.style.transform, '', 'cleared at once (applyEpubZoom sets the final scale in the same moment)'); assert.ok(e.calls.some(call => call[0] === 'applyEpubZoom')); assert.equal(e.dataset.renderedZoom, '200');
  assert.deepEqual(e.calls.filter(call => call[0] === 'scrollTo').at(-1), ['scrollTo', 0, 0], 'scrolled to the place (the stand-in view has not grown: the middle of it is already under the fingers)');
  const strip = node('pdf-spread', [box(0, 0, 100, 100)]), s = page({ continuous: true, spreads: [strip] });
  s.setZoom(200, false, 100, false, { x: 300, y: 500 }); s.setZoom(200, true, 0, true, { x: 300, y: 500 }); assert.equal(strip.style.transform, '', 'a scrolling document scales itself'); assert.equal(s.dataset.renderedZoom, '200');
  assert.deepEqual(s.calls.filter(call => call[0] === 'preview' || call[0] === 'relayout'), [['preview', 2, { x: 300, y: 500 }], ['relayout', { keepCenter: true }]], 'it shows the pinch live about the fingers and lays itself out again with that place where it was');
  s.setZoom(150, true); assert.deepEqual(s.calls.filter(call => call[0] === 'relayout').at(-1), ['relayout', { keepCenter: false }], 'a zoom that is not a pinch keeps the page at the top of the screen, as before');
  const panel = node('pdf-spread', [box(0, 0, 100, 100)]), r = page({ layout: 'reading-mode', spreads: [panel] });
  r.setZoom(200, false, 100, false, { x: 50, y: 50 }); r.setZoom(200, true, 0, true, { x: 50, y: 50 }); assert.equal(panel.style.transform, '', 'a panel view draws itself at once'); assert.equal(r.dataset.renderedZoom, '200');
});

test('the new page is not scrolled further than the page goes, and a stale or missing handoff is left alone', () => {
  const fresh = node('pdf-spread', [box(0, 0, 1836, 2376)]), p = page({ spreads: [fresh], scroll: { width: 1836, height: 2376, client: [1200, 800] } });
  p.setHandoff({ x: -2000, y: -2000, fx: 0.5, fy: 0.5, at: 5000 }); p.settleAfterRender(true);
  assert.deepEqual(p.calls.filter(call => call[0] === 'scrollTo').at(-1), ['scrollTo', 636, 1576], 'clamped to the end of the page: 1836 - 1200 and 2376 - 800');
  const beginning = page({ spreads: [fresh] }); beginning.setHandoff({ x: 5000, y: 5000, fx: 0.5, fy: 0.5, at: 5000 }); beginning.settleAfterRender(true);
  assert.deepEqual(beginning.calls.filter(call => call[0] === 'scrollTo').at(-1), ['scrollTo', 0, 0], 'and not before the beginning of it');
  const q = page({ spreads: [fresh] }); q.setHandoff({ x: 600, y: 400, fx: 0.5, fy: 0.5, at: 5000 - 4001 }); q.settleAfterRender(true);
  assert.deepEqual(q.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0]], 'a handoff older than four seconds belongs to something else');
  const none = page({ spreads: [fresh] }); none.settleAfterRender(true); assert.deepEqual(none.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0]], 'no zoom: the page starts at its corner, as always');
  const turned = page({ spreads: [fresh] }); turned.setHandoff({ x: 600, y: 400, fx: 0.5, fy: 0.5, at: 5000 }); turned.settleAfterRender(false);
  assert.deepEqual(turned.calls.filter(call => call[0] === 'scrollTo'), [['scrollTo', 0, 0]], 'a caller that does not use it'); assert.equal(turned.handoff(), null, 'but it is gone');
  const nothing = node('pdf-spread', []); const empty = page({ spreads: [nothing] }); empty.setHandoff({ x: 1, y: 1, fx: 0.5, fy: 0.5, at: 5000 }); assert.doesNotThrow(() => empty.settleAfterRender(true));
  assert.equal(page({ spreads: [nothing] }).pageBox(nothing), null, 'a spread with no picture has no box');
});

test('a spread of two pages: its box is the box of both, and its middle the middle of both', () => {
  const two = node('pdf-spread', [box(100, 50, 400, 700), box(500, 50, 400, 700)]), p = page({ spreads: [two] });
  assert.deepEqual(p.pageBox(two), { left: 100, top: 50, width: 800, height: 700 });
  const middle = p.pageCentre(two); assert.deepEqual([middle.x, middle.y, middle.fx, middle.fy], [500, 400, 0.5, 0.5]);
});

test('the safety timer of the preview is stopped when the page arrives, when the next pinch moves and when a book is closed', () => {
  assert.ok(reader.includes('function settleAfterRender(usesHandoff){const viewer=$(\'viewer\'),handoff=zoomHandoff;zoomHandoff=null;clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;'), 'the page arrived');
  assert.ok(reader.includes('clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;return;}'), 'a pinch moves again');
  assert.ok(reader.includes('resetReaderSearch();clearTimeout(saveTimer);clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;'), 'the book is closed');
});

test('the scrolling document frees what is stranded, and its preview is scaled about the fingers and follows them', () => {
  const continuous = fs.readFileSync(new URL('../src/renderer/pdf-continuous.js', import.meta.url), 'utf8');
  assert.ok(continuous.includes('function dropCoveredGhosts(page, from, to) {'), 'covered ghosts');
  assert.ok(continuous.includes('if (page.ghost) active.add(page.n);'), 'a page with a ghost is in the set update() releases from');
  assert.ok(continuous.includes("if (page.ghost) { dropCoveredGhosts(page, tile.top / page.h, (tile.top + tile.height) / page.h); if (!page.ghost.children.length || page.tiles.every(other => other.state === 'done')) removeGhost(page); }"), 'a tile that is drawn covers what is under it');
  assert.ok(continuous.includes('if (keepCenter || previewAnchor) {'), 'the slider, which is previewed too, lands where its preview was');
  assert.ok(continuous.includes('page.ghost.children.length > 12'), 'and never more than a dozen ghosts on a page');
  assert.ok(continuous.includes('preview: (scale, focus = null) => {') && continuous.includes('previewAnchor.screenX = at.x; previewAnchor.screenY = at.y;') && continuous.includes("container.style.transform = 'translate(' + (at.x - previewAnchor.startX).toFixed(2) + 'px, ' + (at.y - previewAnchor.startY).toFixed(2) + 'px) scale(' + scale + ')';"));
});

test('wired: the fingers report many times a frame and the picture is moved once a frame; the lift hands over the last middle of the fingers; a closed book forgets it', () => {
  assert.ok(reader.includes('if(pinchStart&&gesturePointers.size>=2){if(!pinchFrame)pinchFrame=requestAnimationFrame(applyPinch);event.preventDefault();}'), 'one move a frame');
  assert.ok(reader.includes('function applyPinch(){pinchFrame=0;if(!pinchStart||gesturePointers.size<2)return;') && reader.includes('pinchStart.focus=pointerMiddle();setZoom(pinchStart.zoom*distance/pinchStart.distance,false,Math.max(pinchStart.zoom,pinchStart.peak||0),false,pinchStart.focus);pinchStart.peak=Math.max(pinchStart.peak||0,readerZoom);'));
  assert.ok(reader.includes('cancelAnimationFrame(pinchFrame);pinchFrame=0;zoomAnchor=null;zoomPoint=null;pinchStart={distance:pointerDistance(),zoom:readerZoom,focus:pointerMiddle()};'), 'a new pinch starts from what is on the screen');
  assert.ok(reader.includes('const focus=pinchStart.focus;pinchStart=null;setZoom(readerZoom,true,0,true,focus);lastSwipeAt=Date.now();'), 'the lift of a pinch');
  assert.ok(reader.includes('viewer.replaceChildren(spread);settleAfterRender(true);viewer.dataset.renderedZoom=String(readerZoom);schedulePdfPrefetch('), 'a PDF page');
  assert.match(reader, /readerZoom=100;zoomStoppedAt=0;zoomHandoff=null;panStart=null;/, 'closing a book');
  assert.ok(!/viewer\.replaceChildren\(spread\);viewer\.scrollTo\(0,0\)/.test(reader), 'no swap is left that puts the page at its corner without setting the viewer up first');
  assert.ok(fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8').includes('.viewer.pinch-settling{overflow:hidden}.viewer.pinch-settling>*{will-change:transform}'));
});

test('a zoom that ends at the size that is on the screen draws nothing again (2.0.8): the preview is taken off and the page is scrolled to where the preview had it', () => {
  const spread = node('pdf-spread', [box(0, 0, 1836, 2376)]), p = page({ spreads: [spread], scroll: { width: 1836, height: 2376, client: [1200, 800] } }); p.dataset.renderedZoom = '300';
  p.setZoom(300, true); p.calls.length = 0;   // (the page is at 300% now, as drawn)
  p.setZoom(310, false, 300, false, { x: 600, y: 400 }); assert.equal(p.zoom(), 300, 'never over 300%'); p.setZoom(p.zoom(), true, 0, true, { x: 600, y: 400 });
  assert.ok(!p.calls.some(call => call[0] === 'showPdfPage'), 'the same page is not drawn again'); assert.equal(spread.style.transform, '', 'the preview is off'); assert.ok(!p.classes.has('pinch-settling')); assert.equal(p.timers.length, 0, 'no safety timer: nothing is waited for');
  assert.ok(p.calls.some(call => call[0] === 'scrollTo'), 'scrolled to where the fingers left it'); assert.equal(p.handoff(), null);
  const calm = node('comic-spread', [box(300, 0, 600, 800)], box(0, 0, 1200, 800)), c = page({ format: 'CBZ', spreads: [calm] });
  c.setZoom(80, false, 100, false, { x: 200, y: 200 }); c.setZoom(c.zoom(), true, 0, true, { x: 200, y: 200 }); assert.ok(!c.calls.some(call => call[0] === 'renderComicSpread'), 'a pinch in at 100% (which only brings the reading interface up) draws nothing again');
  assert.ok(c.calls.some(call => call[0] === 'controls'), 'and the reading interface came: the page was already at its smallest');
});

test('the reading interface comes only when the page is already at its smallest: a pinch that zoomed in and came back out in one movement stops at 100%', () => {
  assert.ok(reader.includes('setZoom(pinchStart.zoom*distance/pinchStart.distance,false,Math.max(pinchStart.zoom,pinchStart.peak||0),false,pinchStart.focus);pinchStart.peak=Math.max(pinchStart.peak||0,readerZoom);'));
  const spread = node('pdf-spread', [box(294, 4, 612, 792)]), p = page({ spreads: [spread] });
  // the fingers begin at 100%, spread to 140%, and close again past 100%: setZoom is told the largest size of the movement (140), so it only stops
  p.setZoom(140, false, 100, false, { x: 600, y: 400 }); for (const wanted of [120, 100, 85, 60]) p.setZoom(wanted, false, 140, false, { x: 600, y: 400 });
  assert.equal(p.zoom(), 100); assert.ok(!p.calls.some(call => call[0] === 'controls'), 'no reading interface: this movement was a zoom out');
  p.setZoom(p.zoom(), true, 0, true, { x: 600, y: 400 });
  p.setZoom(80, false, 100, false, { x: 600, y: 400 }); assert.ok(p.calls.some(call => call[0] === 'controls'), 'a new pinch in, at 100%: the reading interface');
});
