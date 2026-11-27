// The Print menu of the reader (the printer button at the bottom right, or Ctrl+P): what the person types for "pages", and how a page is sized. Kept apart from the reader so it can be tested on its own.
export const MAX_PRINT_PAGES = 300;
// The long side, in pixels, of a page that is rendered for the printer (200 dots per inch on a Letter or A4 page).
export const PRINT_LONG_SIDE = 2200;

// "5", "5-7", "1, 3, 7-9" -> the pages, each once, in order. typed numbers go through resolve(number) (the book's own numbering to the page's place in the file; null when there is no such page).
// Returns { pages } or { error } (the message to show). An empty text is an error: there is nothing to print.
export function parsePageRanges(text, { resolve = number => number, max = Infinity, limit = MAX_PRINT_PAGES } = {}) {
  const source = String(text ?? '').replace(/[‐-―−]/g, '-').trim();
  if (!source) return { error: 'Type the pages to print, for example 5 or 3-6 or 1, 4, 8-9.' };
  const found = new Set();
  for (const part of source.split(/[,;]+/)) {
    const token = part.trim(); if (!token) continue;
    const match = /^(\d{1,7})(?:\s*-\s*(\d{1,7}))?$/.exec(token);
    if (!match) return { error: '"' + token + '" is not a page number or a range such as 3-6.' };
    const first = Number(match[1]), last = match[2] === undefined ? first : Number(match[2]);
    if (last < first) return { error: 'The range ' + token + ' goes backwards; write it as ' + match[2] + '-' + match[1] + '.' };
    if (last - first + 1 > limit) return { error: 'That is more than ' + limit + ' pages. Print fewer pages at a time.' };
    for (let number = first; number <= last; number++) {
      const page = resolve(number);
      if (!Number.isInteger(page) || page < 1 || page > max) return { error: 'The book has no page ' + number + '.' };
      found.add(page);
      if (found.size > limit) return { error: 'That is more than ' + limit + ' pages. Print fewer pages at a time.' };
    }
  }
  if (!found.size) return { error: 'Type the pages to print, for example 5 or 3-6 or 1, 4, 8-9.' };
  return { pages: [...found].sort((a, b) => a - b) };
}

// [5, 6, 7, 9] -> "5-7, 9"
export function formatPageList(pages) {
  const list = [...new Set(pages)].sort((a, b) => a - b), parts = [];
  for (let i = 0; i < list.length;) { let j = i; while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++; parts.push(j > i ? list[i] + '-' + list[j] : String(list[i])); i = j + 1; }
  return parts.join(', ');
}

// A page that is wider than it is tall is printed across the paper, any other the long way.
export const orientationFor = (width, height) => (Number(width) > Number(height) ? 'landscape' : 'portrait');

// ---- the preview of the printed sheet (the Print menu)
// The printed document (printing.cjs, buildHtml) puts one picture on each sheet, inside a margin of this many inches on every side, never cut, and never larger than its own pixels (a CSS pixel is 1/96 inch). The preview follows the same rules.
export const PRINT_MARGIN_INCHES = 0.25, CSS_PIXELS_PER_INCH = 96;
// The long side, in pixels, of the picture that is drawn for the preview (the picture that is printed has PRINT_LONG_SIDE, or its own size when that is smaller).
export const PREVIEW_LONG_SIDE = 1000;
const PAPERS = { letter: { name: 'Letter', widthIn: 8.5, heightIn: 11 }, a4: { name: 'A4', widthIn: 210 / 25.4, heightIn: 297 / 25.4 } };
// The printer's own paper is not known until it prints, so the preview is drawn on the paper that is usual where the computer is: Letter in the Americas (and the Philippines), A4 everywhere else.
const LETTER_REGIONS = new Set(['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'CR', 'GT', 'PA', 'SV', 'NI', 'HN', 'DO', 'PR', 'BZ']);
export function paperForLocale(locale) {
  const text = String(locale || ''), region = /[-_]([A-Za-z]{2})(?![A-Za-z])/.exec(text);
  if (region) return LETTER_REGIONS.has(region[1].toUpperCase()) ? 'letter' : 'a4';
  return /^en$/i.test(text.trim()) ? 'letter' : 'a4';
}
// The sheet in the chosen orientation, in inches: { paper: 'Letter' | 'A4', widthIn, heightIn, marginIn }.
export function sheetGeometry(orientation, paper = 'letter') {
  const found = PAPERS[paper] || PAPERS.letter, landscape = orientation === 'landscape';
  return { paper: found.name, widthIn: landscape ? found.heightIn : found.widthIn, heightIn: landscape ? found.widthIn : found.heightIn, marginIn: PRINT_MARGIN_INCHES };
}
// Where a picture of pictureWidth x pictureHeight pixels lies on the sheet: the largest size that fits inside the margins with its own proportions, but not larger than its own size, in the middle of the sheet.
// Returns inches (widthIn, heightIn, leftIn, topIn) and the same as percentages of the sheet (width, height, left, top), which is what the preview's CSS uses.
export function pictureOnSheet(sheet, pictureWidth, pictureHeight) {
  const areaWidth = Math.max(0.01, sheet.widthIn - 2 * sheet.marginIn), areaHeight = Math.max(0.01, sheet.heightIn - 2 * sheet.marginIn);
  const naturalWidth = Math.max(1, Number(pictureWidth) || 1) / CSS_PIXELS_PER_INCH, naturalHeight = Math.max(1, Number(pictureHeight) || 1) / CSS_PIXELS_PER_INCH;
  const scale = Math.min(1, areaWidth / naturalWidth, areaHeight / naturalHeight), widthIn = naturalWidth * scale, heightIn = naturalHeight * scale;
  const leftIn = (sheet.widthIn - widthIn) / 2, topIn = (sheet.heightIn - heightIn) / 2;
  return { widthIn, heightIn, leftIn, topIn, width: widthIn / sheet.widthIn * 100, height: heightIn / sheet.heightIn * 100, left: leftIn / sheet.widthIn * 100, top: topIn / sheet.heightIn * 100 };
}

// The size to render a page at so that its long side is `longSide` pixels (never smaller than 1).
export function printSize(width, height, longSide = PRINT_LONG_SIDE) {
  const w = Math.max(1, Number(width) || 1), h = Math.max(1, Number(height) || 1), scale = longSide / Math.max(w, h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
}
