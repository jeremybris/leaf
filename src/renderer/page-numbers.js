// Printed page numbers. A PDF counts its cover and front matter as pages, so the number printed on a page
// (its folio) is usually smaller than its position in the file. The reader finds the folios on a few pages in
// the middle of the book, works out the constant difference, and then shows the book's own page numbers and
// sends contents-page links to the right page. When no folios can be found the file's own count is used.
//
// A numbering is {offset} (printed number = page - offset) or {labels: [...]} (the PDF's own page labels), or null.

const BARE_NUMBER = /^\s*(\d{1,4})\s*$/;

// Six pages spread over the middle of the book (35%–65%). Front and back matter often carry no folio and
// chapter openers sometimes drop it, so the samples are spread out rather than taken in a row.
export function samplePages(total, count = 6) {
  total = Math.max(0, Math.floor(Number(total) || 0));
  if (total <= count) return Array.from({ length: total }, (_, index) => index + 1);
  const first = Math.max(1, Math.round(total * 0.35)), last = Math.min(total, Math.round(total * 0.65)), pages = [];
  for (let index = 0; index < count; index++) {
    const page = Math.round(first + (last - first) * index / (count - 1));
    if (!pages.includes(page)) pages.push(page);
  }
  return pages;
}

// Bare numbers printed along the edges of a page (folios), from PDF.js text items: in the top or bottom
// margin anywhere across the page, or in the outer side margins.
export function marginNumbers(items, pageHeight, pageWidth = 0) {
  const numbers = [];
  for (const item of items || []) {
    if (!item?.str || !Array.isArray(item.transform)) continue;
    const match = BARE_NUMBER.exec(item.str);
    if (!match) continue;
    const x = Number(item.transform[4]), y = Number(item.transform[5]), width = Number(item.width) || 0;
    const topOrBottom = y <= pageHeight * 0.12 || y >= pageHeight * 0.88, side = pageWidth > 0 && (x + width <= pageWidth * 0.08 || x >= pageWidth * 0.92);
    if (topOrBottom || side) numbers.push(Number(match[1]));
  }
  return numbers;
}

// Tallies the difference between each sampled page's position and the numbers found on it. `samples` are
// {pageNumber, numbers}. The numbering is accepted when the pages agree: three or more pages with the same
// difference, or two that agree while at most as many stray numbers point elsewhere.
export function offsetFromSamples(samples) {
  const votes = new Map();
  let total = 0;
  for (const sample of samples || []) for (const printed of new Set(sample.numbers || [])) {
    const offset = sample.pageNumber - printed;
    votes.set(offset, (votes.get(offset) || 0) + 1);
    total++;
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]), best = ranked[0], second = ranked[1]?.[1] || 0;
  if (!best) return null;
  if (best[1] >= 3 && best[1] > total / 3) return { offset: best[0], votes: best[1] };
  if (best[1] >= 2 && best[1] >= second * 2 && best[1] >= total / 3) return { offset: best[0], votes: best[1] };
  return null;
}

// The PDF's own page labels, when they say more than the page positions do.
export function numberingFromLabels(labels) {
  if (!Array.isArray(labels) || !labels.length) return null;
  const strings = labels.map(label => String(label ?? '').trim());
  if (strings.every((label, index) => !label || label === String(index + 1))) return null;
  if (!strings.some(label => /^\d+$/.test(label))) return null;
  // A scanner or a converter sometimes gives every page the same label ("1" on all 148 pages). That says nothing about the pages, and shown as their numbers the foot of the reader reads "1 / 1".
  const counts = new Map(); let most = 0;
  for (const label of strings) if (label) { const n = (counts.get(label) || 0) + 1; counts.set(label, n); if (n > most) most = n; }
  if (most * 2 > strings.length) return null;
  return { labels: strings };
}

// A numbering kept from an earlier look at a book that is no good: page labels that say nothing (see numberingFromLabels). The numbers of the book are looked for again.
export function isUselessNumbering(numbering) { return Array.isArray(numbering?.labels) && numberingFromLabels(numbering.labels) === null; }

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
export function romanNumeral(value) {
  let n = Math.max(0, Math.floor(Number(value) || 0)), out = '';
  for (const [amount, letters] of ROMAN) while (n >= amount) { out += letters; n -= amount; }
  return out || '0';
}

// What the book calls a page: its printed number, or lowercase roman numerals for the pages before page 1
// (the cover and front matter), the way books number them.
export function printedLabel(numbering, page) {
  page = Math.max(1, Math.floor(Number(page) || 1));
  if (!numbering) return String(page);
  if (Array.isArray(numbering.labels)) return numbering.labels[page - 1] || String(page);
  const printed = page - (Number(numbering.offset) || 0);
  return printed >= 1 ? String(printed) : romanNumeral(page);
}

// The page a printed number refers to, or null when it falls outside the book.
export function printedToPage(numbering, printed, total) {
  if (!numbering || !Number.isFinite(printed)) return null;
  let page;
  if (Array.isArray(numbering.labels)) { const index = numbering.labels.findIndex(label => /^\d+$/.test(label) && Number(label) === printed); if (index < 0) return null; page = index + 1; }
  else page = printed + (Number(numbering.offset) || 0);
  return page >= 1 && page <= total ? page : null;
}

export const numberingKey = numbering => !numbering ? 'none' : Array.isArray(numbering.labels) ? 'labels:' + numbering.labels.length + ':' + numbering.labels.slice(0, 40).join('|') : 'offset:' + numbering.offset;

// Where folios sit: along the edges of the page. The bottom and top margins are covered in full, in three
// overlapping pieces (the outer corners first, where most books put the number, then the middle), and the
// left and right margins last. Each region is {x, y, width, height} in pixels of a page rendered at `width` x `height`.
export function folioRegions(width, height) {
  const cornerWidth = Math.round(width * 0.36), bandHeight = Math.round(height * 0.09), middleWidth = Math.round(width * 0.32), middleX = Math.round((width - middleWidth) / 2), sideWidth = Math.round(width * 0.09);
  return [
    { name: 'bottom-left', x: 0, y: height - bandHeight, width: cornerWidth, height: bandHeight },
    { name: 'bottom-right', x: width - cornerWidth, y: height - bandHeight, width: cornerWidth, height: bandHeight },
    { name: 'top-left', x: 0, y: 0, width: cornerWidth, height: bandHeight },
    { name: 'top-right', x: width - cornerWidth, y: 0, width: cornerWidth, height: bandHeight },
    { name: 'bottom-middle', x: middleX, y: height - bandHeight, width: middleWidth, height: bandHeight },
    { name: 'top-middle', x: middleX, y: 0, width: middleWidth, height: bandHeight },
    { name: 'left-side', x: 0, y: bandHeight, width: sideWidth, height: height - 2 * bandHeight },
    { name: 'right-side', x: width - sideWidth, y: bandHeight, width: sideWidth, height: height - 2 * bandHeight },
  ];
}

// Local (adaptive) thresholding of a rendered crop, shared with the contents-page recognition.
export { thresholdImage as localThreshold } from './ocr-text.js';

// Folio candidates among recognised words: a short number on its own line (a year inside a copyright line is
// not one), read with confidence, at the size of a page number rather than a display figure.
// `scale` converts recognised pixel sizes to PDF points.
export function folioWords(result, scale, { minConfidence = 80 } = {}) {
  const numbers = [];
  for (const line of result?.lines || []) {
    if (line.words.length > 3) continue;
    for (const word of line.words) {
      const match = /^(\d{1,4})[.,]?$/.exec(word.text);
      if (!match || word.confidence < minConfidence) continue;
      const height = (word.box.y1 - word.box.y0) / scale;
      if (height < 4 || height > 24) continue;
      numbers.push({ value: Number(match[1]), confidence: word.confidence });
    }
  }
  return numbers;
}
