// Scrolling documents. Some PDFs are not books at all but web pages printed one after another: the "eGuide" game
// guides are the common case (each "page" is a web page, so every page is exactly the same width and wildly
// different in height, from a few hundred points to tens of thousands). Fitted to the screen one page at a time,
// the tall ones shrink to a sliver and zooming lands in the wrong place. Such a document is meant to be read as
// one long column: every page fitted to the width, joined end to end, one continuous scroll.
//
// It is recognised by the shape of its pages, not by its size or its maker (the size is no clue: most are a few
// hundred megabytes). A survey of the 2,210 PDFs in one library flagged 167: all 166 merged-web-page guides
// and one web-style InDesign guide (1024 wide, 768 to 3,655 tall), which reads better as a column too. No
// ordinary book, scan or comic matched: those have pages of one size, or widths that differ, while these have
// pages of one width (to within 2%), a different height on almost every page, and a wide spread of heights. Sizes are sampled from twelve pages spread over the book, so recognising one costs a few page
// lookups, not a pass over the file.

export const GEOMETRY_SAMPLES = 12;
export const GEOMETRY_VERSION = 2;
// Widths may differ by this share of the usual width and still count as one width.
const SAME_WIDTH = 0.02;
// The usual tall page (90th percentile) against the usual short page (10th percentile): 1 for a book of one page
// size and at most 1.09 for any ordinary book surveyed; the weakest scrolling document surveyed was at 1.53.
const HEIGHT_SPREAD = 1.35;
// A page height that keeps recurring (a book with a cover size and a body size, or landscape spreads) is a book's
// habit; a web page has a height of its own. At least half of the sampled pages must differ in height.
const DISTINCT_SHARE = 0.5;
// Pages that are all taller than this many times their width are better read as a column even when they are alike.
const TALL_PAGE = 2.2;
const MIN_SAMPLES = 3;

// The page numbers to look at: all of them for a short book, otherwise `count` spread from the first to the last.
export function sampleIndexes(total, count = GEOMETRY_SAMPLES) {
  total = Math.max(0, Math.floor(Number(total) || 0));
  if (total <= count) return Array.from({ length: total }, (_, index) => index + 1);
  const numbers = new Set();
  for (let index = 0; index < count; index++) numbers.add(1 + Math.round(index * (total - 1) / (count - 1)));
  return [...numbers];
}

const median = list => { const sorted = list.slice().sort((a, b) => a - b), middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };

// `sizes` are page sizes in points as {w, h} (rotation already applied). Returns {scroll, reason, widthSpread, heightSpread, medianAspect}.
export function classifyPageSizes(sizes) {
  const usable = (sizes || []).filter(size => size && Number.isFinite(size.w) && Number.isFinite(size.h) && size.w > 0 && size.h > 0);
  const none = { scroll: false, reason: 'too few pages measured', widthSpread: null, heightSpread: null, medianAspect: null, distinctHeights: null };
  if (usable.length < MIN_SAMPLES) return none;
  const widths = usable.map(size => size.w), heights = usable.map(size => size.h).sort((a, b) => a - b);
  const widthSpread = (Math.max(...widths) - Math.min(...widths)) / median(widths);
  const low = heights[Math.floor((heights.length - 1) * 0.1)], high = heights[Math.ceil((heights.length - 1) * 0.9)];
  const heightSpread = high / low, medianAspect = median(usable.map(size => size.h / size.w));
  const distinctHeights = new Set(heights.map(height => Math.round(height))).size, enoughDistinct = distinctHeights >= Math.max(MIN_SAMPLES, Math.ceil(DISTINCT_SHARE * usable.length));
  const facts = { widthSpread, heightSpread, medianAspect, distinctHeights };
  if (widthSpread > SAME_WIDTH) return { scroll: false, reason: 'pages are not all one width', ...facts };
  if (heightSpread >= HEIGHT_SPREAD && enoughDistinct) return { scroll: true, reason: 'pages share one width and each has a height of its own', ...facts };
  if (medianAspect >= TALL_PAGE) return { scroll: true, reason: 'pages share one width and are much taller than wide', ...facts };
  return { scroll: false, reason: 'pages are of ordinary, similar shapes', ...facts };
}
