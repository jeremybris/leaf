'use strict';
// Crop PDF: the visible box of a page (its /CropBox) is made smaller; nothing of the page's content is removed, so a crop can be undone by anyone with a PDF editor. Two ways to say how much:
// margins (millimetres to take off each side of the page as it is shown, turned pages included) or boxes found by the window from the pages' pictures (the white margins around the ink, in the page's own units).
const stamp = require('./stamp.cjs');
const { parseRange } = require('./ranges.cjs');
const MM = 72 / 25.4, MIN_SIDE = 20;
class CropError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const finite = (value, name) => { const n = Number(value); if (!Number.isFinite(n) || n < 0 || n > 2000) throw new CropError('The ' + name + ' margin must be a number of millimetres (0 or more).'); return n; };

// The display rectangle [left, bottom, right, top] of a page (origin at the bottom left of the page as it is shown), as a box in the page's own units.
function userBox(page, rect) {
  const { m } = stamp.displayInfo(page), at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], a = at(rect[0], rect[1]), b = at(rect[2], rect[3]);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
}
function setBox(page, box) { page.setCropBox(box[0], box[1], box[2] - box[0], box[3] - box[1]); }

function cropByMargins(doc, options) {
  const margins = { top: finite(options.top ?? 0, 'top'), bottom: finite(options.bottom ?? 0, 'bottom'), left: finite(options.left ?? 0, 'left'), right: finite(options.right ?? 0, 'right') };
  if (!margins.top && !margins.bottom && !margins.left && !margins.right) throw new CropError('Give a margin to take off at least one side.');
  const pages = doc.getPages(), chosen = parseRange(options.pages, pages.length), firsts = stamp.firstOccurrences(pages); let cropped = 0, tooSmall = 0;
  for (const index of chosen) {
    if (!firsts.has(index)) continue;
    const page = pages[index], info = stamp.displayInfo(page), unit = stamp.unitOf(page);
    const rect = [margins.left * MM / unit, margins.bottom * MM / unit, info.w - margins.right * MM / unit, info.h - margins.top * MM / unit];
    if (rect[2] - rect[0] < MIN_SIDE || rect[3] - rect[1] < MIN_SIDE) { tooSmall++; continue; }
    setBox(page, userBox(page, rect)); cropped++;
  }
  if (!cropped) throw new CropError('The margins are larger than the pages, so nothing was cropped.');
  return { cropped, notes: tooSmall ? [tooSmall + (tooSmall === 1 ? ' page was left as it was: the margins are larger than it.' : ' pages were left as they were: the margins are larger than they are.')] : [] };
}

// boxes: [{ page: index counted from 0, box: [x0, y0, x1, y1] }] found by the window; padding (millimetres) is added around each, never beyond the visible page.
function cropByBoxes(doc, options) {
  const pages = doc.getPages(), padMm = Math.max(0, Math.min(50, Number(options.padding ?? 3))), list = Array.isArray(options.boxes) ? options.boxes.slice(0, 100000) : [], firsts = stamp.firstOccurrences(pages);
  let cropped = 0, blank = 0;
  for (const item of list) {
    const index = Number(item?.page), page = pages[index], box = item?.box; if (!page || !firsts.has(index)) continue;
    const pad = padMm * MM / stamp.unitOf(page);
    if (!Array.isArray(box) || box.length !== 4 || box.some(value => !Number.isFinite(Number(value)))) continue;
    const visible = stamp.visibleBox(page), x0 = Math.max(visible.x0, Number(box[0]) - pad), y0 = Math.max(visible.y0, Number(box[1]) - pad), x1 = Math.min(visible.x0 + visible.w, Number(box[2]) + pad), y1 = Math.min(visible.y0 + visible.h, Number(box[3]) + pad);
    if (x1 - x0 < MIN_SIDE || y1 - y0 < MIN_SIDE) { blank++; continue; }
    setBox(page, [x0, y0, x1, y1]); cropped++;
  }
  const empty = (options.blank || 0) + blank;
  if (!cropped) throw new CropError('No page had anything to crop around.');
  return { cropped, notes: empty ? [empty + (empty === 1 ? ' blank page was left as it was.' : ' blank pages were left as they were.')] : [] };
}

// listing: { listed, declared } from stamp.repairPageTree. A page list that the file itself contradicts cannot be trusted for "pages 5-9", and the boxes found in the window are counted the reader's way.
function crop(doc, options = {}, listing = null) {
  const mismatch = listing && listing.declared > 0 && listing.declared !== listing.listed;
  if (mismatch && (options.mode === 'boxes' || String(options.pages ?? '').trim().replace(/^all$/i, ''))) throw new CropError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the pages you chose might not be the ones you see. Crop all the pages by margins, or repair the PDF first.');
  const result = options.mode === 'boxes' ? cropByBoxes(doc, options) : cropByMargins(doc, options);
  if (mismatch) result.notes = [...(result.notes || []), 'The list of pages in this PDF is damaged (' + listing.listed + ' of ' + listing.declared + ' pages could be read); the others were left as they were.'];
  return result;
}
module.exports = { crop, cropByMargins, cropByBoxes, userBox };
