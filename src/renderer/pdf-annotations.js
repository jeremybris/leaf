// Annotations of a PDF (1.9.51): the passage of a page's text that a reader marked in a colour, as the text books have them (see annotations.js).
// A PDF page is a picture, so the text is found the way the summaries and the search find it: PDF.js gives the text items of the page, and
// pageTextFromItems (search-text.js) makes the page's text of them. Over the page goes a transparent layer with one span for each item, so that
// the text can be selected with the mouse; a selection is turned back into offsets into the page's text, and the offsets into boxes on the page
// (in the page's own coordinates, as the pen's strokes are, so that a highlight stays where it was at every zoom, layout and window size).
//
// An annotation of a PDF has the engine 'pdf' and a locator that is a short piece of JSON:
//   { v: 1, p: page, s: start, e: end, r: [[x0, y0, x1, y1], ...], q: the first words, pre: text before, suf: text after, src: 'text' | 'ocr' }
// `s` and `e` are offsets into the page's text, `r` the boxes (one for each line of the passage), the rest is there to find the passage again if the
// page's text is ever read differently.
import { pageTextFromItems, spansCovering } from './search-text.js';

export const PDF_ENGINE = 'pdf';
const LOCATOR_VERSION = 1, MAX_RECTS = 80, CONTEXT = 24, MAX_QUOTE = 120, MAX_LOCATOR = 4096;
const round1 = value => Math.round(value * 10) / 10;

// The text of a page (from its items) and where each item's text is in it.
export function pageModel(items, source = 'text') {
  const { text, spans } = pageTextFromItems(items);
  return { items: items || [], text, spans, byIndex: new Map(spans.map(span => [span.index, span])), source };
}

// The words that text recognition read on a page (the engine's lines of words, with their boxes in the pixels of the picture it was given: the page drawn through `viewport`)
// as text items in the page's own coordinates, as PDF.js would give them for a page that has text, so that a scanned page is selected, annotated and found again like any other.
// A word that is not the last of its line carries the space after it; the last carries the end of its line.
export function ocrWordItems(lines, viewport) {
  const items = [];
  for (const line of lines || []) {
    const words = (line?.words || []).filter(word => word && String(word.text || '').trim() && (word.box || word.bbox) && (word.confidence === undefined || word.confidence >= 30));
    words.forEach((word, index) => {
      const box = word.box || word.bbox, text = String(word.text).trim(), last = index === words.length - 1;
      const [ox, oy] = viewport.convertToPdfPoint(box.x0, box.y1), [rx, ry] = viewport.convertToPdfPoint(box.x1, box.y1), [tx, ty] = viewport.convertToPdfPoint(box.x0, box.y0);
      const run = Math.hypot(rx - ox, ry - oy), rise = Math.hypot(tx - ox, ty - oy);
      if (!(run > 0) || !(rise > 0)) return;
      const h = rise / 1.2, ux = (rx - ox) / run, uy = (ry - oy) / run, vx = (tx - ox) / rise, vy = (ty - oy) / rise;
      items.push({ str: last ? text : text + ' ', transform: [round1(ux * h * 100) / 100, round1(uy * h * 100) / 100, round1(vx * h * 100) / 100, round1(vy * h * 100) / 100, round1(ox + vx * h * 0.2), round1(oy + vy * h * 0.2)], width: round1(last ? run : run * (text.length + 1) / text.length), height: round1(h), hasEOL: last, ocr: true });
    });
  }
  return items;
}

// A part of an item (from the fraction `from` of its width to `to`) as a box in the page's coordinates: [x0, y0, x1, y1]. The item's own axes are
// followed, so that text that runs up the page or across it at a slant gets a box that covers it.
export function itemBox(item, from = 0, to = 1) { return itemGeometry(item, from, to).box; }
// The same, with whether the text runs up or down the page (its lines are then columns).
function itemGeometry(item, from = 0, to = 1) {
  const t = Array.isArray(item?.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
  const a = Number(t[0]) || 0, b = Number(t[1]) || 0, c = Number(t[2]) || 0, d = Number(t[3]) || 0, e = Number(t[4]) || 0, f = Number(t[5]) || 0;
  const width = Number(item?.width) || 0, height = Number(item?.height) || Math.hypot(c, d) || Math.hypot(a, b) || 10;
  const run = Math.hypot(a, b) || 1, rise = Math.hypot(c, d) || 1, ux = a / run, uy = b / run;
  let vx = c / rise, vy = d / rise;
  if (!rise || (!c && !d)) { vx = -uy; vy = ux; }
  const x0 = e + ux * width * from - vx * height * 0.2, y0 = f + uy * width * from - vy * height * 0.2;
  const x1 = x0 + ux * width * (to - from), y1 = y0 + uy * width * (to - from);
  const corners = [[x0, y0], [x1, y1], [x1 + vx * height * 1.2, y1 + vy * height * 1.2], [x0 + vx * height * 1.2, y0 + vy * height * 1.2]];
  return { box: [Math.min(...corners.map(p => p[0])), Math.min(...corners.map(p => p[1])), Math.max(...corners.map(p => p[0])), Math.max(...corners.map(p => p[1]))], vertical: Math.abs(uy) > Math.abs(ux) };
}

// Boxes that follow each other on one line become one; the rest stay as they are (a passage of ten lines is ten boxes).
// A box may carry a fifth value, true for text that runs up or down the page: its lines are columns, so it is put side by side with the others in the frame of the text (x and y swapped).
const frameOf = (box, vertical) => (vertical ? [box[1], box[0], box[3], box[2]] : [box[0], box[1], box[2], box[3]]);
export function mergeBoxes(boxes) {
  const out = [];
  for (const raw of boxes) {
    const vertical = raw[4] === true, box = frameOf(raw, vertical), last = out[out.length - 1];
    if (last && last.vertical === vertical) {
      const f = last.f, height = Math.min(f[3] - f[1], box[3] - box[1]) || 1, overlap = Math.min(f[3], box[3]) - Math.max(f[1], box[1]);
      const gap = Math.max(box[0] - f[2], f[0] - box[2]);
      if (overlap >= height * 0.5 && gap <= height * 0.8) { f[0] = Math.min(f[0], box[0]); f[1] = Math.min(f[1], box[1]); f[2] = Math.max(f[2], box[2]); f[3] = Math.max(f[3], box[3]); continue; }
    }
    out.push({ f: [...box], vertical });
  }
  const plain = out.map(entry => frameOf(entry.f, entry.vertical));
  // Over the cap, the two neighbouring boxes that are nearest each other are made one, until it is held (the tail is not folded into one big box).
  while (plain.length > MAX_RECTS) {
    let at = 0, nearest = Infinity;
    for (let i = 0; i + 1 < plain.length; i++) { const a = plain[i], b = plain[i + 1], d = Math.hypot((a[0] + a[2]) / 2 - (b[0] + b[2]) / 2, (a[1] + a[3]) / 2 - (b[1] + b[3]) / 2); if (d < nearest) { nearest = d; at = i; } }
    const a = plain[at], b = plain[at + 1]; plain.splice(at, 2, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
  }
  return plain.map(box => box.map(round1));
}

// The boxes of the passage [start, end) of the page's text.
// `partOf(str, a, b)` says where the characters a to b of an item's text are across the item, as two fractions (the reader measures the text; without it every character
// counts the same). Right-to-left text starts at the right of its item.
export function rectsForRange(model, start, end, partOf = null) {
  const boxes = [];
  for (const span of spansCovering(model.spans, start, end - start)) {
    const item = model.items[span.index], length = Math.max(1, span.end - span.start);
    const a = Math.max(0, start - span.start), b = Math.min(length, end - span.start);
    if (b <= a) continue;
    let [from, to] = partOf ? partOf(item.str, a, b) : [a / length, b / length];
    if (item.dir === 'rtl') [from, to] = [1 - to, 1 - from];
    if (to > from) { const g = itemGeometry(item, from, to); boxes.push([...g.box, g.vertical]); }
  }
  return mergeBoxes(boxes);
}

// The passage with white space made single, as a title or a list would show it.
export const passageOf = (model, start, end) => model.text.slice(start, end).replace(/\s+/g, ' ').trim();

export function makeLocator({ page, start, end, model, rects = null, partOf = null }) {
  const r = rects || rectsForRange(model, start, end, partOf);
  const quote = passageOf(model, start, end).slice(0, MAX_QUOTE);
  const locator = JSON.stringify({ v: LOCATOR_VERSION, p: page, s: start, e: end, r, q: quote, pre: model.text.slice(Math.max(0, start - CONTEXT), start), suf: model.text.slice(end, end + CONTEXT), src: model.source || 'text' });
  return locator.length <= MAX_LOCATOR ? locator : '';
}
export function parseLocator(value) {
  try {
    const data = JSON.parse(String(value || ''));
    if (!data || data.v !== LOCATOR_VERSION || !Number.isInteger(data.p) || data.p < 1 || !Array.isArray(data.r)) return null;
    const r = data.r.slice(0, MAX_RECTS).filter(box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite));
    return { page: data.p, start: Number(data.s) || 0, end: Number(data.e) || 0, rects: r, quote: String(data.q || ''), prefix: String(data.pre || ''), suffix: String(data.suf || ''), source: data.src === 'ocr' ? 'ocr' : 'text' };
  } catch { return null; }
}
// The annotations of a PDF that are on the page, with their boxes.
export function annotationsOnPage(annotations, page) {
  const out = [];
  for (const item of Array.isArray(annotations) ? annotations : []) { if (item?.engine !== PDF_ENGINE) continue; const place = parseLocator(item.locator); if (place && place.page === page) out.push({ item, place }); }
  return out;
}
// The annotation whose box holds the point (in the page's coordinates); the one made last when several do.
export function annotationAt(annotations, page, x, y, slack = 1) {
  let found = null;
  for (const { item, place } of annotationsOnPage(annotations, page)) {
    if (place.rects.some(([x0, y0, x1, y1]) => x >= Math.min(x0, x1) - slack && x <= Math.max(x0, x1) + slack && y >= Math.min(y0, y1) - slack && y <= Math.max(y0, y1) + slack) && (!found || (item.createdAt || 0) >= (found.createdAt || 0))) found = item;
  }
  return found;
}

// ---- the selectable text over a page ----------------------------------------------------------------------------------------------------------------

const multiply = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
let measure = null;
function measureText(text, size) {
  if (!measure) { const canvas = document.createElement('canvas'); measure = canvas.getContext('2d'); measure.font = '100px sans-serif'; const m = measure.measureText('Hxg'); measure.ascent = (m.fontBoundingBoxAscent || 90) / 100; measure.descent = (m.fontBoundingBoxDescent || 22) / 100; }
  measure.font = Math.max(1, size) + 'px sans-serif';
  return measure.measureText(text).width;
}

// Where the characters a to b of `str` are across it, as fractions of its width, from the widths of the letters (a narrow i is not as wide as an m).
export function measuredPart(str, a, b) {
  const text = String(str || ''), count = Math.max(1, text.length);
  if (!text || typeof document === 'undefined') return [a / count, b / count];
  measureText('x', 100); measure.font = '100px sans-serif';
  const total = measure.measureText(text).width;
  if (!(total > 0)) return [a / count, b / count];
  return [measure.measureText(text.slice(0, a)).width / total, measure.measureText(text.slice(0, b)).width / total];
}
// The character of the text layer nearest a point of the screen, as a place for a selection (a text node and an offset in it); the spans of this layer only.
export function charAtPoint(layer, x, y) {
  let best = null, bestDistance = Infinity;
  for (const span of layer.querySelectorAll('span[data-i]')) {
    /* the line of the text counts first: a point beside the end of a line belongs to that line, not to a nearer word of another (the lines of turned text are columns) */
    const r = span.getBoundingClientRect(), across = r.height > r.width * 1.5, dx = Math.max(r.left - x, 0, x - r.right), dy = Math.max(r.top - y, 0, y - r.bottom);
    /* a span on the line of the point comes before any other (the one nearest along the line); otherwise the nearest, the line counting three times as much as the distance along it */
    const online = across ? dx === 0 : dy === 0, distance = (online ? 0 : 1e6) + (online ? (across ? dy : dx) : across ? Math.hypot(dx * 3, dy) : Math.hypot(dx, dy * 3));
    if (distance < bestDistance) { bestDistance = distance; best = span; if (!distance) break; }
  }
  const text = best?.firstChild;
  if (!text || text.nodeType !== 3) return null;
  const m = /matrix\(([^)]+)\)/.exec(best.style.transform || ''), parts = m ? m[1].split(',').map(Number) : [1, 0], run = Math.hypot(parts[0], parts[1]) || 1, ux = (parts[0] || 0) / run, uy = (parts[1] || 0) / run;
  const range = document.createRange();
  let pick = 0, pickDistance = Infinity, before = true;
  for (let i = 0; i < text.data.length; i++) {
    range.setStart(text, i); range.setEnd(text, i + 1);
    const r = range.getBoundingClientRect(), cx = (r.left + r.right) / 2, cy = (r.top + r.bottom) / 2, distance = Math.hypot(cx - x, cy - y);
    if (distance < pickDistance) { pickDistance = distance; pick = i; before = (x - cx) * ux + (y - cy) * uy < 0; }
  }
  return { node: text, offset: before ? pick : pick + 1 };
}

// One transparent span for each item with text, set where the item is on the page (through the viewport the page is drawn with), as wide as the item is, in the order of
// the items, so that dragging the mouse across them selects the text in reading order. The span's `data-i` is the item's place in the page's items.
export function buildTextLayer(wrap, viewport, model) {
  const layer = document.createElement('div');
  layer.className = 'pdf-text-layer'; layer.dataset.page = wrap.dataset.pageNumber || '';
  measureText('x', 10);
  const base = measure.ascent, descent = measure.descent, offsetEm = (1 - (base + descent)) / 2 + base, fragment = document.createDocumentFragment();
  model.items.forEach((item, index) => {
    const str = typeof item?.str === 'string' ? item.str : '';
    if (!str || !str.trim() || !model.byIndex.has(index)) return;
    const [a, b, c, d, e, f] = multiply(viewport.transform, item.transform), size = Math.hypot(c, d), run = Math.hypot(a, b);
    if (!(size > 0.5) || !(run > 0)) return;
    const natural = measureText(str, size), target = (Number(item.width) || 0) * viewport.scale, k = natural > 0 && target > 0 ? target / natural : 1;
    const topLeftX = e + (c / size) * offsetEm * size, topLeftY = f + (d / size) * offsetEm * size;
    const span = document.createElement('span');
    span.dataset.i = String(index); span.textContent = str;
    span.style.fontSize = round1(size) + 'px';
    span.style.transform = 'matrix(' + [(a / run) * k, (b / run) * k, -c / size, -d / size, topLeftX, topLeftY].map(value => Math.round(value * 1000) / 1000).join(',') + ')';
    fragment.appendChild(span);
  });
  layer.appendChild(fragment);
  return layer;
}

// The span a node of the text layer belongs to, and the index of the item it shows.
function itemOf(layer, node) {
  let at = node && node.nodeType === 3 ? node.parentElement : node;
  while (at && at !== layer) { if (at.dataset && at.dataset.i !== undefined) return at; at = at.parentElement; }
  return null;
}
// A place in the layer (a node and an offset in it, as a Range has it) as an offset into the page's text; null when the place is not in this layer.
function boundaryOffset(layer, model, node, offset, isEnd) {
  if (!node || !layer.contains(node)) return null;
  let span = null, chars = 0;
  if (node === layer || !itemOf(layer, node)) {
    const children = [...node.childNodes];
    const near = isEnd ? children[offset - 1] : children[offset];
    span = near ? itemOf(layer, near) || (near.dataset && near.dataset.i !== undefined ? near : null) : null;
    chars = isEnd ? (span ? span.textContent.length : 0) : 0;
    if (!span) return isEnd ? 0 : model.text.length;
  } else {
    span = itemOf(layer, node);
    chars = node.nodeType === 3 ? offset : (offset > 0 ? span.textContent.length : 0);
  }
  const entry = model.byIndex.get(Number(span.dataset.i));
  if (!entry) return null;
  return entry.start + Math.max(0, Math.min(entry.end - entry.start, chars));
}
// The passage a Range covers in one page's text layer, as offsets into the page's text (white space at either end left out), or null. A range that runs on into
// the next page ends where this page's text ends.
export function selectionOffsets(layer, model, range) {
  if (!range || range.collapsed || !range.intersectsNode(layer)) return null;
  const start = layer.contains(range.startContainer) ? boundaryOffset(layer, model, range.startContainer, range.startOffset, false) : 0;
  const end = layer.contains(range.endContainer) ? boundaryOffset(layer, model, range.endContainer, range.endOffset, true) : model.text.length;
  if (start === null || end === null) return null;
  let from = Math.min(start, end), to = Math.max(start, end);
  while (from < to && /\s/.test(model.text[from])) from++;
  while (to > from && /\s/.test(model.text[to - 1])) to--;
  return to > from ? { start: from, end: to } : null;
}

// ---- the highlights ----------------------------------------------------------------------------------------------------------------------------------

// The highlights of the page laid in `wrap` (one box for each line of each annotation), in a layer under the page's links. `colorOf` gives an annotation's colour.
export function paintHighlights(wrap, viewport, annotations, page, colorOf) {
  for (const old of wrap.querySelectorAll(':scope > .pdf-annot-layer')) old.remove();
  const here = annotationsOnPage(annotations, page);
  if (!here.length) return null;
  const layer = document.createElement('div');
  layer.className = 'pdf-annot-layer';
  for (const { item, place } of here) {
    for (const box of place.rects) {
      const rect = viewport.convertToViewportRectangle(box), mark = document.createElement('span');
      mark.className = 'pdf-annotation-hit'; mark.dataset.id = item.id; mark.style.background = colorOf(item.color);
      mark.style.left = Math.min(rect[0], rect[2]) + 'px'; mark.style.top = Math.min(rect[1], rect[3]) + 'px';
      mark.style.width = Math.max(2, Math.abs(rect[2] - rect[0])) + 'px'; mark.style.height = Math.max(2, Math.abs(rect[3] - rect[1])) + 'px';
      layer.appendChild(mark);
    }
  }
  const before = wrap.querySelector(':scope > .pdf-link-layer') || wrap.querySelector(':scope > .pdf-text-layer');
  if (before) wrap.insertBefore(layer, before); else wrap.appendChild(layer);
  return layer;
}
