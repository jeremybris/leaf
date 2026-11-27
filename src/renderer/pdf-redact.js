// Redaction of PDF pages. A page with something covered is drawn by the window (pdf.js) as a picture with the covered places filled in, and the page of the file is REPLACED by that picture: the text, the pictures and the drawings
// that were under the colour are not in the new file at all. The words that are not covered stay findable (an invisible layer of text, word by word, without any word that touches a covered place), and the new file is read again by pdf.js
// to prove that none of the covered words came through. Pages with nothing covered are not touched.
import * as C from '@cantoo/pdf-lib';
import { sweep } from './pdf-compress.js';

const N = C.PDFName.of;
export const FILL_COLORS = { black: '#000000', white: '#ffffff', gray: '#808080' };
const MAX_PIXELS = 80e6, MAX_SIDE = 16000, SLACK = 2, JPEG_QUALITY = 0.82;
const PAGE_KEYS = ['CropBox', 'Rotate', 'Annots', 'Thumb', 'Metadata', 'PieceInfo', 'AA', 'B', 'BleedBox', 'TrimBox', 'ArtBox', 'StructParents', 'Group', 'LastModified', 'UserUnit', 'Tabs', 'VP', 'ID', 'PZ', 'SeparationInfo'];

const num = value => { const text = (Math.abs(value) < 5e-4 ? 0 : value).toFixed(3).replace(/\.?0+$/, ''); return text === '-0' || text === '' ? '0' : text; };
const escapeText = text => text.replace(/[\\()]/g, match => '\\' + match);
const hits = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const area = r => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);

// pdf.js paints a page in slices and waits for an animation frame between two of them; a window that is minimized or covered gets none, so the slices are separated by a message.
let sliceChannel = null; const slicesWaiting = [];
export const continueSoon = resume => {
  if (typeof MessageChannel !== 'function') return resume();
  if (!sliceChannel) { sliceChannel = new MessageChannel(); sliceChannel.port1.onmessage = () => { const next = slicesWaiting.shift(); if (next) next(); }; }
  slicesWaiting.push(resume); sliceChannel.port2.postMessage(0);
};

// ---- where the text of a page is
// The place of part of a text item, from the fraction f0 to f1 of its advance, as [x0, y0, x1, y1] in the viewport's pixels; pad is added along the line on both sides (in the page's units).
export function itemRect(viewport, item, f0, f1, pad = 0) {
  const [a, b, c, d, e, f] = item.transform, length = Math.hypot(a, b) || 1, ux = a / length, uy = b / length, size = item.height || Math.hypot(c, d) || length, width = Number(item.width) || 0;
  const sx = e + ux * (width * f0 - pad), sy = f + uy * (width * f0 - pad), ex = e + ux * (width * f1 + pad), ey = f + uy * (width * f1 + pad), nx = -uy, ny = ux, below = size * 0.24, above = size * 0.96;
  const points = [[sx - nx * below, sy - ny * below], [ex - nx * below, ey - ny * below], [ex + nx * above, ey + ny * above], [sx + nx * above, sy + ny * above]].map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// Where each character of a text item is: the share (0 to 1) of the item's width that comes before character i, as an array of length + 1. measure(text, monospace) -> the widths of the characters; with none every character is as wide as the others.
export function offsets(text, monospace, measure) {
  const length = text.length; if (!length) return [0, 1];
  let widths = null; if (!monospace && typeof measure === 'function') { try { widths = measure(text); } catch { widths = null; } }
  if (!widths || widths.length !== length || !widths.every(w => Number.isFinite(w) && w >= 0) || !widths.some(w => w > 0)) widths = new Array(length).fill(1);
  const total = widths.reduce((sum, w) => sum + w, 0), out = [0]; let sum = 0;
  for (const w of widths) { sum += w; out.push(sum / total); }
  return out;
}
// The text of a page as one string (so that a phrase over two items, or two lines, is found) and where each item sits in it.
export function pageModel(content) {
  const spans = []; let text = '', previous = null;
  for (const item of content.items) {
    if (typeof item.str !== 'string') continue;
    const normal = item.str.normalize('NFKC'), str = normal.length === item.str.length ? normal : item.str;
    if (previous) text += separator(previous, item);
    spans.push({ item, start: text.length, str, monospace: /mono/i.test(String(content.styles?.[item.fontName]?.fontFamily || '')) }); text += str; previous = item;
  }
  return { text, spans };
}
function separator(a, b) {
  if (a.hasEOL) return '\n';
  const [p, q, , , e, f] = a.transform, length = Math.hypot(p, q) || 1, ux = p / length, uy = q / length, [, , , , e2, f2] = b.transform;
  const dx = e2 - (e + ux * (Number(a.width) || 0)), dy = f2 - (f + uy * (Number(a.width) || 0)), along = dx * ux + dy * uy, across = -dx * uy + dy * ux, size = a.height || length;
  if (Math.abs(across) > size * 0.6) return '\n';
  return along < size * 0.15 && along > -size * 0.5 ? '' : ' ';
}

// ---- finding the places of the words
// -> { rects: [[x0, y0, x1, y1]...], matched: [strings] } for one page, in the pixels of the viewport at scale 1
export async function findInPage(page, matchers, searcher, measure) {
  const viewport = page.getViewport({ scale: 1 }), model = pageModel(await page.getTextContent()), rects = [], matched = [];
  if (!model.text.trim()) return { rects, matched };
  const ranges = await searcher.search(model.text, matchers);
  for (const [a, b] of ranges) {
    matched.push(model.text.slice(a, b).replace(/\s+/g, ' ').trim());
    for (const span of model.spans) {
      const from = Math.max(a, span.start), to = Math.min(b, span.start + span.str.length); if (to <= from) continue;
      const marks = offsets(span.str, span.monospace, measure), size = span.item.height || Math.hypot(span.item.transform[0], span.item.transform[1]) || 10;
      rects.push(itemRect(viewport, span.item, marks[from - span.start], marks[to - span.start], Math.max(1.2, size * 0.1)));
    }
  }
  return { rects, matched: matched.filter(Boolean) };
}

// ---- the words that stay
// Every word of the page with its place: { str, rect, item, f0, f1 }
export function wordsOf(content, viewport, measure) {
  const words = [];
  for (const item of content.items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const monospace = /mono/i.test(String(content.styles?.[item.fontName]?.fontFamily || '')), marks = offsets(item.str, monospace, measure), pattern = /\S+/g; let match;
    while ((match = pattern.exec(item.str))) {
      const f0 = marks[match.index], f1 = marks[match.index + match[0].length];
      words.push({ str: match[0], item, f0, f1, rect: itemRect(viewport, item, f0, f1, SLACK) });
    }
  }
  return words;
}
// The words kept as text: those that touch no covered place, and only plain ones (letters, digits and signs of the standard font).
export function keptWords(words, rects) { return words.filter(word => /^[\x21-\x7e]+$/.test(word.str) && !rects.some(rect => hits(word.rect, rect))); }
// The operators of the invisible text over the picture; the coordinates are the page's own (the caller sets the matrix of the page first). width(text, size) says how wide the standard font writes a text.
export function textLayerOps(kept, width) {
  let ops = 'BT 3 Tr\n';
  for (const word of kept) {
    const [a, b, , , e, f] = word.item.transform, length = Math.hypot(a, b) || 1, ux = a / length, uy = b / length, advance = (Number(word.item.width) || 0) * (word.f1 - word.f0);
    const natural = width(word.str, length), scale = natural > 0 && advance > 0 ? Math.max(10, Math.min(400, advance / natural * 100)) : 100;
    const x = e + ux * (Number(word.item.width) || 0) * word.f0, y = f + uy * (Number(word.item.width) || 0) * word.f0;
    ops += '/LeafT ' + num(length) + ' Tf ' + num(scale) + ' Tz ' + [ux, uy, -uy, ux, x, y].map(num).join(' ') + ' Tm (' + escapeText(word.str) + ') Tj\n';
  }
  return ops + 'ET\n';
}
const lower = text => text.toLowerCase();
const countWords = (list, into = new Map()) => { for (const word of list) into.set(lower(word), (into.get(lower(word)) || 0) + 1); return into; };
const splitWords = text => String(text || '').split(/\s+/).filter(Boolean);

// ---- the browser's part
export function browserMeasure() {   // the widths of the characters of a text in a font like the page's (the page's own font is not known to the window)
  let context = null;
  return text => { context = context || document.createElement('canvas').getContext('2d'); context.font = '100px Arial, Helvetica, sans-serif'; return Array.from(text, ch => context.measureText(ch).width); };
}
export function helveticaWidth() {   // how wide the standard Helvetica writes a text of a size
  let context = null;
  return (text, size) => { context = context || document.createElement('canvas').getContext('2d'); context.font = '100px Helvetica, Arial, sans-serif'; return context.measureText(text).width / 100 * size; };
}
// The page as a picture with the places filled in: -> { jpeg: Uint8Array, width, height } in pixels.
export async function browserRender(page, viewport, rects, fill, scale) {
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  try {
    const painting = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)', annotationMode: 3 }); painting.onContinue = continueSoon; await painting.promise;
    context.fillStyle = FILL_COLORS[fill] || FILL_COLORS.black;
    for (const [x0, y0, x1, y1] of rects) { const left = Math.floor(x0 * scale), top = Math.floor(y0 * scale); context.fillRect(left, top, Math.ceil(x1 * scale) - left, Math.ceil(y1 * scale) - top); }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)); if (!blob) throw new Error('A page could not be made into a picture.');
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } finally { page.cleanup(); canvas.width = canvas.height = 0; }
}

// A /Resources on a node of the page tree is inherited by the pages below it, and what it names (fonts, pictures) would stay in the file for ever. Every page is given its own, the nodes lose theirs.
export function flattenResources(doc) {
  const key = N('Resources'), parents = new Set();
  for (const page of doc.getPages()) {
    let node = page.node.lookupMaybe(N('Parent'), C.PDFDict), found = page.node.has(key) ? null : undefined, guard = 0;
    while (node && guard++ < 200) { parents.add(node); if (found === undefined && node.has(key)) found = node.get(key); node = node.lookupMaybe(N('Parent'), C.PDFDict); }
    if (found) page.node.set(key, found);
  }
  let had = false; for (const node of parents) if (node.has(key)) { node.delete(key); had = true; }
  return had;
}

// ---- the redaction
// source: the bytes of the PDF; pdf: the same PDF opened by pdf.js; perPage: Map(page position from 0 -> [rects]) in the pixels of the viewport at scale 1; options: { fill, dpi, keepText }
// deps: { render(page, viewport, rects, fill, scale), measure, width, openBytes(bytes) -> pdf.js document (to read the result again), isCancelled(), onProgress(done, total) }
// -> { bytes, pages, marks, words (the words that were covered), notes }
export async function redactPdf(source, pdf, perPage, options, deps) {
  let doc;
  try { doc = await C.PDFDocument.load(source, { updateMetadata: false }); }
  catch (error) { throw new Error(C.EncryptedPDFError && error instanceof C.EncryptedPDFError || /encrypt/i.test(String(error?.message)) ? 'This PDF is protected, so it cannot be changed here. Unlock PDF takes the protection away.' : 'This PDF cannot be read (' + String(error?.message || 'it may be damaged').slice(0, 100) + '). Repair PDF may be able to read it.'); }
  if (doc.getPageCount() !== pdf.numPages) throw new Error('The list of pages in this PDF is damaged (' + doc.getPageCount() + ' of ' + pdf.numPages + ' pages can be told apart), so the pages might not be the ones you see. Repair PDF first.');
  const sharedResources = flattenResources(doc);
  const context = doc.context, pages = doc.getPages(), order = [...perPage.keys()].filter(index => perPage.get(index)?.length).sort((a, b) => a - b);
  if (!order.length) throw new Error('There is nothing to cover.');
  const keepText = options.keepText !== false, expectedByPage = new Map(), covered = [], intended = [...(options.needles || [])];
  let marks = 0, k = 0;
  for (const index of order) {
    if (deps.isCancelled?.()) throw Object.assign(new Error('Stopped.'), { name: 'Cancelled' });
    deps.onProgress?.(k++, order.length);
    const rects = perPage.get(index), page = await pdf.getPage(index + 1), base = page.getViewport({ scale: 1 }), want = (Number(options.dpi) || 150) / 72;
    const scale = Math.max(0.5, Math.min(want, MAX_SIDE / Math.max(base.width, base.height), Math.sqrt(MAX_PIXELS / Math.max(1, base.width * base.height)))), viewport = page.getViewport({ scale });
    const content = await page.getTextContent(), words = wordsOf(content, base, deps.measure), kept = keepText ? keptWords(words, rects) : [];
    for (const word of words) if (rects.some(rect => area(word.rect) > 0 && overlap(word.rect, rect) / area(word.rect) >= 0.5)) intended.push(word.str);
    const keptSet = new Set(kept); for (const word of words) if (!keptSet.has(word)) covered.push(word.str);
    expectedByPage.set(index, countWords(kept.map(word => word.str)));
    const { jpeg, width: pixelsWide, height: pixelsHigh } = await deps.render(page, viewport, rects, options.fill || 'black', scale);
    const W = base.width, H = base.height, node = pages[index].node, t = base.transform, toDisplay = [t[0], -t[1], t[2], -t[3], t[4], H - t[5]];
    const body = 'q ' + [W, 0, 0, H, 0, 0].map(num).join(' ') + ' cm /LeafImg Do Q\n' + (kept.length ? 'q ' + toDisplay.map(num).join(' ') + ' cm\n' + textLayerOps(kept, deps.width) + 'Q\n' : '');
    const image = context.register(C.PDFRawStream.of(context.obj({ Type: 'XObject', Subtype: 'Image', Width: pixelsWide, Height: pixelsHigh, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }), jpeg));
    const resources = context.obj({ XObject: { LeafImg: image } }); if (kept.length) resources.set(N('Font'), context.obj({ LeafT: context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }) }));
    node.set(N('Contents'), context.register(context.flateStream(body))); node.set(N('Resources'), resources); node.set(N('MediaBox'), context.obj([0, 0, W, H]));
    for (const key of PAGE_KEYS) node.delete(N(key));
    node.set(N('Rotate'), context.obj(0)); node.set(N('CropBox'), context.obj([0, 0, W, H]));   // (explicit: the ones a /Pages node hands down would turn and cut the picture a second time)
    marks += rects.length;
  }
  deps.onProgress?.(order.length, order.length);
  // what the file says about its pages elsewhere can hold the words of a page
  let tags = false; for (const key of ['StructTreeRoot', 'MarkInfo']) if (doc.catalog.has(N(key))) { doc.catalog.delete(N(key)); tags = true; }
  sweep(doc);
  const bytes = await doc.save();
  // the new file is read again: no word that was covered may be in the text of the pages that were changed
  const check = await deps.openBytes(bytes), leaks = [];
  try {
    for (const index of order) {
      const text = (await (await check.getPage(index + 1)).getTextContent()).items.map(item => item.str).join(' '), found = countWords(splitWords(text)), allowed = expectedByPage.get(index) || new Map();
      for (const [word, count] of found) if (count > (allowed.get(word) || 0) && !leaks.includes(word)) leaks.push(word);
    }
  } finally { try { await check.destroy(); } catch {} }
  if (leaks.length) throw new Error('The new PDF still has covered words in its text (' + leaks.slice(0, 5).join(', ') + '), so it was not written. Nothing was changed.');
  const notes = [];
  notes.push('Links and notes on the pages that were changed were taken out with the rest of what was on them.');
  if (sharedResources) notes.push('This PDF keeps the fonts and pictures of its pages in one list shared by all of them. Pictures that a changed page used may still be in the file, because other pages are allowed to use them.');
  if (tags) notes.push('The tags of the PDF (they tell a screen reader what is on a page) were taken out, because they can hold the words of the pages.');
  if (keepText) notes.push('The pages that were changed are pictures now. The words that were not covered can still be found on them, but only plain letters, digits and signs: words with accents or in other alphabets are no longer text.');
  else notes.push('The pages that were changed are pictures now, without any text.');
  const form = (() => { try { return doc.catalog.has(N('AcroForm')); } catch { return false; } })();
  if (form) notes.push('This PDF has form fields. What was typed into them stays in the file: Sanitize Document takes the form fields out.');
  const elsewhereIn = elsewhere(doc, intended);
  if (elsewhereIn.length) notes.push('Some of the covered words are also written in ' + elsewhereIn.join(', ') + '. Sanitize Document takes those out.');
  return { bytes, pages: order.length, marks, words: covered, intended, notes };
}

// ---- the places outside the pages where covered words may still be written: the details of the PDF, the bookmarks, the notes on the pages, the form fields -> the names of the places
export function elsewhere(doc, needles) {
  const words = [...new Set(needles.map(text => lower(String(text)).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(text => text.length >= 3))].slice(0, 500); if (!words.length) return [];
  const context = doc.context, places = [], textOf = value => { try { return value && typeof value.decodeText === 'function' ? value.decodeText() : ''; } catch { return ''; } };
  const has = text => { const hay = lower(text); return words.some(word => hay.includes(word)); };
  const info = doc.getInfoDict ? (() => { try { return doc.getInfoDict(); } catch { return null; } })() : null;
  if (info && [...info.entries()].some(([, value]) => has(textOf(context.lookup(value))))) places.push('the details of the PDF');
  try {
    const xmp = context.lookup(doc.catalog.get(N('Metadata')));
    if (xmp && typeof xmp.getContents === 'function') { const raw = xmp instanceof C.PDFRawStream ? C.decodePDFRawStream(xmp).decode() : xmp.getContents(); if (has(new TextDecoder().decode(raw))) places.push('the XMP details'); }
  } catch {}
  try {
    const seen = new Set(); let found = false;
    const walk = (ref, depth) => { if (found || depth > 5000 || !(ref instanceof C.PDFRef) || seen.has(ref.tag)) return; seen.add(ref.tag); const item = context.lookup(ref); if (!(item instanceof C.PDFDict)) return; if (has(textOf(context.lookup(item.get(N('Title')))))) { found = true; return; } walk(item.get(N('First')), depth + 1); walk(item.get(N('Next')), depth + 1); };
    const outlines = context.lookup(doc.catalog.get(N('Outlines'))); if (outlines instanceof C.PDFDict) walk(outlines.get(N('First')), 0);
    if (found) places.push('the bookmarks');
  } catch {}
  try {
    let found = false;
    for (const page of doc.getPages()) { const annots = page.node.lookupMaybe(N('Annots'), C.PDFArray); if (!annots) continue; for (const ref of annots.asArray()) { const annot = context.lookup(ref); if (annot instanceof C.PDFDict && ['Contents', 'T', 'Subj', 'V'].some(key => has(textOf(context.lookup(annot.get(N(key))))))) found = true; } }
    if (found) places.push('the notes and form fields on the pages');
  } catch {}
  return places;
}
