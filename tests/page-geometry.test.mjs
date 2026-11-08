// Run with: node --test
// Which PDFs are "scrolling documents" (web pages printed one after another, such as the eGuide game guides)?
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPageSizes, sampleIndexes } from '../src/renderer/page-geometry.js';

const sizes = (list, width) => list.map(entry => Array.isArray(entry) ? { w: entry[0], h: entry[1] } : { w: width, h: entry });

// Twelve pages sampled from real files (points).
const SKYRIM_EGUIDE = sizes([2778, 3245, 1168.1, 4539.1, 2656.1, 2952, 2497.9, 859, 4723.9, 4081, 28732.1, 18211.9], 612);
const FALLOUT_76_EGUIDE_LIKE = sizes([1900, 780, 1200, 2300, 900, 3100, 1500, 700, 1100, 5100, 800, 2000], 612);

test('the Skyrim eGuide (one width, heights from 860 to 28,700 points) is a scrolling document', () => {
  const result = classifyPageSizes(SKYRIM_EGUIDE);
  assert.equal(result.scroll, true);
  assert.equal(result.widthSpread, 0);
  assert.ok(result.heightSpread > 10);
});

test('eGuides whose pages differ less are still recognised', () => {
  assert.equal(classifyPageSizes(FALLOUT_76_EGUIDE_LIKE).scroll, true);
});

// More real cases from the survey: an InDesign web-style guide (one 1024-wide page size class, pages from 768 to 3,655 tall),
// a merged-web-page eGuide with only mildly different pages, and two landscape picture books with two page shapes.
test('the Dark Souls mini-guide (1024 wide, 768 to 3,655 tall) is one too', () => {
  const list = sizes([768, 768, 3655.5, 1653.4, 773.5, 773.4, 927.5, 1367.3, 2401.3, 1983.5, 1433.5, 768], 1024);
  assert.equal(classifyPageSizes(list).scroll, true);
});

test('an eGuide whose pages differ only mildly (heights 1.5 times apart) is recognised', () => {
  assert.equal(classifyPageSizes(sizes([950, 1010, 1130, 990, 1240, 1080, 1170, 1300, 1020, 1400, 960, 1210], 612)).scroll, true);
});

test('landscape picture books with two page shapes are not (a height that keeps recurring is a book’s habit)', () => {
  assert.equal(classifyPageSizes(sizes([800, 1550, 800, 1550, 800, 800, 1550, 800, 1550, 800, 800, 1550], 1600)).scroll, false);
});

test('an ordinary book, every page one size, is not', () => {
  assert.equal(classifyPageSizes(sizes(Array(12).fill([612, 792]))).scroll, false);
  assert.equal(classifyPageSizes(sizes(Array(12).fill([1600, 2400]))).scroll, false);
});

test('a book with a few page sizes (cover, plates, inserts) is not', () => {
  assert.equal(classifyPageSizes(sizes([[612, 792], [612, 792], [612, 792], [612, 1008], [612, 792], [612, 792], [612, 792], [612, 792], [612, 1008], [612, 792], [612, 792], [612, 792]])).scroll, false);
});

test('pages of different widths (a scan or a mixed file) are not', () => {
  assert.equal(classifyPageSizes(sizes([[400, 1600], [700, 900], [612, 3000], [500, 500], [612, 792], [900, 400], [612, 5000], [300, 300]])).scroll, false);
});

test('one odd tall page in an otherwise ordinary document does not turn it into a scroll', () => {
  const list = Array(12).fill([612, 792]); list[7] = [612, 6000];
  assert.equal(classifyPageSizes(sizes(list)).scroll, false);
});

test('a document of pages that are all very tall is one, even if the pages are alike', () => {
  assert.equal(classifyPageSizes(sizes(Array(12).fill([612, 1800]))).scroll, true);
});

test('spread pages (double width) are not mistaken for it', () => {
  assert.equal(classifyPageSizes(sizes([[612, 792], [1224, 792], [612, 792], [1224, 792], [612, 792], [1224, 792]])).scroll, false);
});

test('too few pages measured means no decision', () => {
  assert.equal(classifyPageSizes(sizes([[612, 792], [612, 8000]])).scroll, false);
  assert.equal(classifyPageSizes([]).scroll, false);
  assert.equal(classifyPageSizes(undefined).scroll, false);
  assert.equal(classifyPageSizes([{ w: 0, h: 5 }, { w: NaN, h: 3 }, null]).scroll, false);
});

test('twelve pages are sampled from the first to the last', () => {
  assert.deepEqual(sampleIndexes(971), [1, 89, 177, 266, 354, 442, 530, 618, 706, 795, 883, 971]);
  assert.deepEqual(sampleIndexes(5), [1, 2, 3, 4, 5]);
  assert.deepEqual(sampleIndexes(12), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.deepEqual(sampleIndexes(13).length <= 12 && sampleIndexes(13)[0] === 1 && sampleIndexes(13).at(-1) === 13, true);
  assert.deepEqual(sampleIndexes(0), []);
});
