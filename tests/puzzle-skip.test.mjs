// Run with: node --test
// The Puzzle Book layout shows no answers page: every page onSolutionsPage() says is a solution is skipped (the section at the back, the answers pages between the
// puzzles), the reader landing on the nearest puzzle page in the direction of travel. The pure parts (puzzles.js); the reader's wiring (reader.js) by its text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { skippedPages, skipLanding, nextShownPage, shownEnds, onSolutionsPage } from '../src/renderer/puzzles.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
// A book with answers between its puzzles: rounds of ten puzzle pages and three answers pages (pages 11-13, 24-26, ...), 100 pages; one with its solutions at the back.
const BETWEEN = { puzzle: true, section: null, answerPages: [11, 12, 13, 24, 25, 26, 37, 38, 39, 50, 51, 52, 98, 99, 100] };
const BACK = { puzzle: true, section: { from: 91, to: 100 } };

test('the pages skipped: the solutions of a puzzle book; none without a finding, for another book, or when every page would be skipped', () => {
  const skipped = skippedPages(BETWEEN, 100); assert.equal(skipped.size, 15);
  for (let page = 1; page <= 100; page++) assert.equal(skipped.has(page), onSolutionsPage(BETWEEN, page));
  assert.equal(skippedPages(BACK, 100).size, 10);
  assert.equal(skippedPages(null, 100), null); assert.equal(skippedPages({ puzzle: false }, 100), null); assert.equal(skippedPages({ puzzle: true, answerPages: [] }, 100), null);
  assert.equal(skippedPages({ puzzle: true, section: { from: 1, to: 40 } }, 40), null, 'a book wrongly found never traps the reader');
});

test('the page shown: on past the answers, back past them, the next puzzle page without a direction, and the last puzzle page is the end', () => {
  const skipped = skippedPages(BETWEEN, 100), back = skippedPages(BACK, 100);
  assert.equal(skipLanding(skipped, 100, 11, 1), 14); assert.equal(skipLanding(skipped, 100, 13, -1), 10); assert.equal(skipLanding(skipped, 100, 12, 0), 14);
  assert.equal(skipLanding(skipped, 100, 10, 1), 10, 'a puzzle page is itself');
  assert.equal(skipLanding(skipped, 100, 98, 1), 97); assert.deepEqual(shownEnds(skipped, 100), { first: 1, last: 97 });
  assert.equal(skipLanding(back, 100, 95, 0), 90); assert.equal(nextShownPage(back, 100, 90, 1), 0); assert.deepEqual(shownEnds(back, 100), { first: 1, last: 90 });
  assert.equal(skipLanding(null, 100, 12, 1), 12); assert.deepEqual(shownEnds(null, 100), { first: 1, last: 100 });
  let page = 1; const seen = [page]; for (;;) { const next = skipLanding(skipped, 100, page + 1, 1); if (next === page) break; page = next; seen.push(page); }
  assert.deepEqual(seen, Array.from({ length: 100 }, (_, i) => i + 1).filter(n => !skipped.has(n)), 'every puzzle page once, no answers page');
});

test('the reader: a PDF and a comic land on the page shown, from the page shown before; the buttons, the end of the book, the search and the pages read ahead follow', () => {
  for (const text of [
    "requested=puzzleLand(requested,pdfPage);",
    "comicIndex=puzzleLand(comicIndex+1,puzzleComicShown.generation===readerGeneration?puzzleComicShown.page:0)-1;",
    "{const ends=puzzleEnds(total);$('reader-prev').disabled=pages[0]<=ends.first;$('reader-next').disabled=pages[pages.length-1]>=ends.last;}",
    "return pages[pages.length-1]>=puzzleEnds(pdfDoc.numPages).last;", "return pages[pages.length-1]>=puzzleEnds(comicPages.length).last;",
    "total:puzzleClosingEnds(pdfDoc.numPages).last};", "const page=puzzleAhead(center,step,total),",
    "function puzzleSkipped(){if(!isPuzzleLayout()||pdfContinuous||isAnimation())return null;",
  ]) assert.ok(reader.includes(text), text);
});
