// Run with: node --test
// The letters on the right of "All books" must all fit in what the window leaves free.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { railLayout, LETTER_MAX, LETTER_MIN } from '../src/renderer/alphabet-rail.js';

const total = (layout, count) => count * layout.letterHeight + (count - 1) * layout.gap;

test('with room to spare the letters keep their full height', () => {
  const layout = railLayout({ viewportHeight: 1000, stickyTop: 140, pageTop: 150, covered: 0, count: 10 });
  assert.equal(layout.letterHeight, LETTER_MAX); assert.equal(layout.top, 140); assert.ok(layout.fits);
});

test('27 letters in a small window shrink to fit between the header and the bottom (the case that was cut off)', () => {
  for (const [viewportHeight, covered] of [[624, 0], [624, 52], [620, 52], [760, 52], [900, 0], [700, 52]]) {
    const layout = railLayout({ viewportHeight, stickyTop: 140, pageTop: 145, covered, count: 27 });
    assert.ok(layout.fits, viewportHeight + '/' + covered);
    assert.ok(layout.letterHeight >= LETTER_MIN && layout.letterHeight <= LETTER_MAX);
    assert.ok(145 + total(layout, 27) <= viewportHeight - covered, 'the last letter ends above the window bottom / progress bar (' + viewportHeight + '/' + covered + ')');
  }
  assert.equal(railLayout({ viewportHeight: 624, stickyTop: 140, pageTop: 145, covered: 0, count: 27 }).letterHeight, 16);
});

test('where the rail starts lower than the header (top of the page) that is what counts; once stuck it sticks just under the header', () => {
  const low = railLayout({ viewportHeight: 700, stickyTop: 140, pageTop: 300, covered: 0, count: 27 });
  const high = railLayout({ viewportHeight: 700, stickyTop: 140, pageTop: 0, covered: 0, count: 27 });
  assert.ok(low.letterHeight < high.letterHeight, 'a rail that starts lower gets smaller letters');
  assert.equal(low.top, 140); assert.equal(high.top, 140);
});

test('when even the smallest letters do not fit level with the list, the rail starts under the header from the top of the page', () => {
  const tall = railLayout({ viewportHeight: 500, stickyTop: 140, pageTop: 293, covered: 0, count: 27 });
  assert.equal(tall.follow, false); assert.ok(tall.fits, 'and then they fit');
  assert.ok(140 + total(tall, 27) <= 500 - 12);
  assert.equal(railLayout({ viewportHeight: 900, stickyTop: 140, pageTop: 293, covered: 0, count: 27 }).follow, true);
});

test('a window too small for every letter at the smallest size lets the rail scroll inside its own box instead of growing past the window', () => {
  const layout = railLayout({ viewportHeight: 400, stickyTop: 140, pageTop: 145, covered: 52, count: 27 });
  assert.equal(layout.letterHeight, LETTER_MIN); assert.equal(layout.fits, false);
  assert.equal(layout.maxHeight, 400 - 140 - 52 - 12);
});

test('no letters, a tiny or a huge window never give nonsense', () => {
  assert.equal(railLayout({ viewportHeight: 800, stickyTop: 140, count: 0 }).letterHeight, LETTER_MAX);
  assert.ok(railLayout({ viewportHeight: 50, stickyTop: 140, pageTop: 0, covered: 0, count: 5 }).maxHeight >= 0);
  assert.equal(railLayout({ viewportHeight: 5000, stickyTop: 140, count: 27 }).letterHeight, LETTER_MAX);
});

test('the rail is wired to the window: measured after every render, on resize, and when the header or the progress bar changes size', () => {
  const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.match(src, /import \{ railLayout \} from '\.\/alphabet-rail\.js';/);
  assert.match(src, /return button;\}\)\);requestAnimationFrame\(fitAlphabetRail\);/);
  assert.match(src, /window\.addEventListener\('resize',refit\)/);
  assert.match(src, /\[document\.querySelector\('\.topbar'\),\$\('filter-bar'\),\$\('all-books-browser'\),\$\('cover-progress-panel'\)\]/);
  assert.match(css, /\.alphabet-scroll\{position:fixed;z-index:3;gap:var\(--alpha-gap,2px\)\}/, 'fixed to the window, not sticky');
  assert.match(src, /function placeAlphabetRail\(\)/);
  assert.match(src, /rail\.style\.top=Math\.round\(railStick\.follow\?Math\.max\(railStick\.top,box\.top\):railStick\.top\)\+'px'/, 'never above the header, starts where the list starts when everything fits there');
  assert.match(src, /window\.addEventListener\('scroll',\(\)=>requestAnimationFrame\(\(\)=>\{placeAlphabetRail\(\);updateAlphabetPosition\(\);\}\),\{passive:true\}\)/);
  assert.match(css, /\.alphabet-letter\{height:var\(--alpha-letter-h,25px\)/);
});
