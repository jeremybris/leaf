// Run with: node --test
// The search arrows (next / previous page with a match) and the highlight colour on yellow books.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageStepMatch } from '../src/renderer/search-step.js';
import { isYellowish, rgbToHsv, parseCssColor, dominantColor, pixelsAreYellowBackground, searchHighlightColor, SEARCH_HIGHLIGHT, SEARCH_HIGHLIGHT_ON_YELLOW } from '../src/renderer/highlight-color.js';

// matches on pages 3, 3, 7, 12, 12, 12, 40
const MATCHES = [3, 3, 7, 12, 12, 12, 40].map((page, i) => ({ page, i }));
const onPages = (first, last = first) => match => match.page < first ? -1 : match.page > last ? 1 : 0;
const forward = (first, last) => pageStepMatch(MATCHES, 1, onPages(first, last));
const backward = (first, last) => pageStepMatch(MATCHES, -1, onPages(first, last));

test('forward: the first match on a later page, never one on the page itself', () => {
  assert.equal(forward(1), 0);      // page 1 -> the first match (page 3)
  assert.equal(forward(3), 2);      // on page 3: skip both matches there -> page 7
  assert.equal(forward(5), 2);
  assert.equal(forward(7), 3);      // -> the first match on page 12
  assert.equal(forward(12), 6);     // skip all three on page 12 -> page 40
  assert.equal(forward(11), 3);
});

test('forward: past the last match it comes round to the first match of the book', () => {
  assert.equal(forward(40), 0);
  assert.equal(forward(90), 0);
});

test('backward: the last match on an earlier page, never one on the page itself', () => {
  assert.equal(backward(90), 6);
  assert.equal(backward(40), 5);    // last match on page 12
  assert.equal(backward(12), 2);    // page 7
  assert.equal(backward(8), 2);
  assert.equal(backward(7), 1);     // last match on page 3
  assert.equal(backward(4), 1);
});

test('backward: before the first match it comes round to the last match of the book', () => {
  assert.equal(backward(3), 6);
  assert.equal(backward(1), 6);
});

test('a spread of two pages counts as the page on screen', () => {
  assert.equal(forward(6, 7), 3);   // pages 6-7 show the match on 7: next is page 12
  assert.equal(backward(7, 8), 1);  // pages 7-8: previous is page 3
  assert.equal(forward(11, 12), 6);
});

test('stepping repeatedly walks every page with a match and loops', () => {
  const walk = (direction, start, steps) => { const seen = []; let current = start; for (let k = 0; k < steps; k++) { const index = pageStepMatch(MATCHES, direction, onPages(current)); current = MATCHES[index].page; seen.push(current); } return seen; };
  assert.deepEqual(walk(1, 1, 6), [3, 7, 12, 40, 3, 7]);
  assert.deepEqual(walk(-1, 90, 6), [40, 12, 7, 3, 40, 12]);
});

test('a single page of matches: both directions come back to it', () => {
  const one = [{ page: 5 }, { page: 5 }];
  assert.equal(pageStepMatch(one, 1, onPages(5)), 0);
  assert.equal(pageStepMatch(one, -1, onPages(5)), 1);
  assert.equal(pageStepMatch([], 1, onPages(5)), -1);
  assert.equal(pageStepMatch(undefined, -1, onPages(5)), -1);
});

// ---- yellow books ----
const px = (r, g, b) => [r, g, b, 255];
const page = (fraction, background, ink = px(20, 20, 20)) => { const out = []; for (let i = 0; i < 1000; i++) out.push(...(i < fraction * 1000 ? background : ink)); return Uint8ClampedArray.from(out); };

test('yellow, cream, parchment and pale yellow are "some hue of yellow"', () => {
  for (const [r, g, b] of [[255, 228, 92], [255, 255, 153], [250, 240, 190], [244, 236, 216], [245, 222, 140], [238, 232, 170], [255, 250, 205], [252, 244, 200], [235, 220, 150]]) assert.equal(isYellowish(r, g, b), true, `rgb(${r},${g},${b}) hue ${rgbToHsv(r, g, b).h.toFixed(0)}`);
});

test('white, grey, dark, brown, orange, green, blue and pink are not', () => {
  for (const [r, g, b] of [[255, 255, 255], [245, 245, 245], [128, 128, 128], [23, 27, 32], [16, 19, 23], [139, 90, 43], [255, 165, 0], [200, 230, 180], [90, 160, 255], [255, 192, 203], [128, 128, 0], [255, 120, 120]]) assert.equal(isYellowish(r, g, b), false, `rgb(${r},${g},${b})`);
});

test('CSS colours are read (rgb, rgba, hex)', () => {
  assert.deepEqual(parseCssColor('rgb(244, 236, 216)'), { r: 244, g: 236, b: 216, a: 1 });
  assert.deepEqual(parseCssColor('rgba(0, 0, 0, 0)'), { r: 0, g: 0, b: 0, a: 0 });
  assert.deepEqual(parseCssColor('#f4ecd8'), { r: 244, g: 236, b: 216, a: 1 });
  assert.deepEqual(parseCssColor('#fed'), { r: 255, g: 238, b: 221, a: 1 });
  assert.equal(parseCssColor('transparent'), null);
  assert.equal(parseCssColor(''), null);
});

test('a page picture is yellow when most of it is one yellowish colour', () => {
  assert.equal(pixelsAreYellowBackground(page(0.9, px(244, 236, 200))), true);        // parchment page with text
  assert.equal(pixelsAreYellowBackground(page(0.9, px(255, 255, 255))), false);       // white page
  assert.equal(pixelsAreYellowBackground(page(0.9, px(16, 19, 23))), false);          // dark page
  assert.equal(pixelsAreYellowBackground(page(0.15, px(244, 236, 200), px(30, 60, 120))), false);   // a blue picture with a little sand
  const d = dominantColor(page(0.8, px(250, 240, 190)));
  assert.ok(d.share > 0.75 && Math.abs(d.r - 250) < 8);
});

test('a scan whose paper tone drifts is still a yellow page', () => {
  const out = []; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 1000; i++) out.push(i < 850 ? [232 + Math.round((rnd() - 0.5) * 12), 216 + Math.round((rnd() - 0.5) * 12), 170 + Math.round((rnd() - 0.5) * 36), 255] : [25, 25, 25, 255]);
  assert.equal(pixelsAreYellowBackground(Uint8ClampedArray.from(out.flat())), true);
  const grey = []; for (let i = 0; i < 1000; i++) grey.push(i < 850 ? [200 + Math.round((rnd() - 0.5) * 20), 200 + Math.round((rnd() - 0.5) * 20), 200 + Math.round((rnd() - 0.5) * 20), 255] : [25, 25, 25, 255]);
  assert.equal(pixelsAreYellowBackground(Uint8ClampedArray.from(grey.flat())), false);
});

test('the highlight is yellow, and red-violet on a yellow book', () => {
  assert.equal(searchHighlightColor(false), SEARCH_HIGHLIGHT);
  assert.equal(searchHighlightColor(true), SEARCH_HIGHLIGHT_ON_YELLOW);
  const violet = parseCssColor(SEARCH_HIGHLIGHT_ON_YELLOW), { h } = rgbToHsv(violet.r, violet.g, violet.b);
  assert.ok(h > 300 && h < 345, 'red-violet hue, got ' + h.toFixed(0));
  assert.equal(isYellowish(violet.r, violet.g, violet.b), false);
});
