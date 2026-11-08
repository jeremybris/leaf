// Run with: node --test
// Puzzle books with the answers between the puzzles (1.9.10), the review's findings: a text layer that is not as clean as the Giant book's (a stray number, a score page's table, a page or a whole round with no text,
// marks lost at random) gives puzzles on the right pages or none, never on a wrong one; a probe that no stride of a book can step over; a footnote book is not taken for a puzzle book; the work is capped; an old
// verdict is given the new look without reading the book again; a half-done record of an older version is not carried on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { markRuns, answerChain, answerBlocks, interleavedMatch, interleavedAnswers, probePages, probeShowsAnswers, findingStands, LOOK } from '../src/renderer/puzzles.js';
import * as P_MODULE from '../src/renderer/puzzles.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');

// The same book as tests/puzzle-interleaved.test.mjs: two pages of front matter, then rounds of 14 pages (a score page, ten puzzle pages, three answers pages), marks "N." at x about 40, the table of the next round's
// numbers (bare, x 70) on each score page, a stray "5." on one puzzle page of each round.
function giantLike({ rounds = 12, drop = [], dropPages = [], scoreTable = true, split = [[1, 4], [5, 8], [9, 10]], tableX = 70 } = {}) {
  const period = 14, per = 10, total = 2 + rounds * period + 5, pages = Array.from({ length: total }, (_, i) => ({ page: i + 1, marks: [] })), truth = {};
  for (let r = 1; r <= rounds; r++) {
    const s = 3 + (r - 1) * period, base = (r - 1) * per;
    split.forEach(([a, b], i) => {
      const page = s + 11 + i;
      for (let k = a; k <= b; k++) { const n = base + k; truth[n] = { puzzle: s + k, answers: page }; if (!drop.includes(n) && !dropPages.includes(page)) pages[page - 1].marks.push({ value: n, x: 38 + (n % 5) }); }
    });
    if (scoreTable && r < rounds) for (let k = 1; k <= per; k++) pages[s + period - 1].marks.push({ value: base + per + k, x: tableX });
    pages[s + 5 - 1].marks.push({ value: 5, x: 230 });
  }
  return { pages, total, truth, rounds };
}
const grade = (found, truth) => { let right = 0, wrong = 0; for (const s of found.solutions) { if (s.puzzle.page === truth[s.puzzle.number].puzzle) right++; else wrong++; } return { right, wrong }; };
const seeded = seed => { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

test('stray marks: a number far from the column the answers stand in is let go; two columns are both kept; a mark with no place stays', () => {
  const mark = (value, x) => ({ value, x });
  assert.deepEqual(markRuns([mark(41, 40), mark(42, 41), mark(43, 40), mark(44, 42), mark(45, 40), mark(11, 208)]), [{ lo: 41, hi: 45, count: 5, x: 40 }], 'a "11." in the text of an answer');
  assert.deepEqual(markRuns([mark(1, 40), mark(2, 40), mark(3, 41), mark(4, 40), mark(5, 40), mark(6, 300), mark(7, 301), mark(8, 300), mark(9, 299), mark(10, 300)]), [{ lo: 1, hi: 10, count: 10, x: 40 }], 'two columns of five');
  assert.deepEqual(markRuns([{ value: 3 }, { value: 4 }, { value: 5 }]).map(run => [run.lo, run.hi, run.x]), [[3, 5, 0]], 'marks with no place');
  assert.deepEqual(markRuns([mark(5, 40), mark(6, 40), mark(7, 41), mark(9, 70)]), [{ lo: 5, hi: 9, count: 4, x: 40 }], 'a column of one in three is kept (a page with three answers and a table row)');
  assert.deepEqual(markRuns(null), []);
});

test('the chain with the most pages wins: a score page\'s table of ten numbers no longer outweighs a round of three answers pages that lost some of theirs, at any margin', () => {
  for (const x of [45, 55, 60, 62, 69, 75]) {
    const { pages, total, truth } = giantLike({ tableX: x }), found = interleavedAnswers(pages, total);
    assert.ok(found, 'tables at x=' + x); assert.deepEqual(grade(found, truth), { right: 120, wrong: 0 }, 'tables at x=' + x);
  }
  const { pages, total, truth } = giantLike({ tableX: 60, dropPages: [3 + 4 * 14 + 12] }), found = interleavedAnswers(pages, total);
  assert.ok(found && grade(found, truth).wrong === 0, 'tables at x=60 and a page the text lost'); assert.ok(grade(found, truth).right >= 100);
});

test('a text layer that lost something: the puzzles it gives are on their pages, never on a wrong one (the lost ones are not given)', () => {
  const firstPage = 3 + 4 * 14 + 11, cases = [
    ['the first answers page of a round has no text', giantLike({ dropPages: [firstPage] }), 110],
    ['the first answers page of a round has one mark', (() => { const book = giantLike(); book.pages[firstPage - 1].marks = book.pages[firstPage - 1].marks.slice(0, 1); return book; })(), 110],
    ['the middle answers page of a round (five numbers) has no text', giantLike({ split: [[1, 3], [4, 8], [9, 10]], dropPages: [3 + 3 * 14 + 12] }), 110],
    ['a whole round has no text', giantLike({ dropPages: [3 + 5 * 14 + 11, 3 + 5 * 14 + 12, 3 + 5 * 14 + 13] }), 110],
    ['the last number of the book is lost', giantLike({ drop: [120] }), 110],
  ];
  for (const [name, book, least] of cases) { const found = interleavedAnswers(book.pages, book.total); assert.ok(found, name); const { right, wrong } = grade(found, book.truth); assert.equal(wrong, 0, name); assert.ok(right >= least, name + ': ' + right); }
  const strays = giantLike(); for (const page of strays.pages) if (page.marks.length >= 2 && page.marks[0].x < 50) page.marks.push({ value: 11, x: 208 });
  assert.deepEqual(grade(interleavedAnswers(strays.pages, strays.total), strays.truth), { right: 120, wrong: 0 }, 'a "11." at the far right of every answers page');
  for (const [seed, lost, least] of [[1, 0.1, 100], [2, 0.2, 60], [3, 0.1, 100], [4, 0.05, 110]]) {
    const book = giantLike({ rounds: 12 }), random = seeded(seed), pages = book.pages.map(page => ({ ...page, marks: page.marks.filter(() => random() > lost) })), found = interleavedAnswers(pages, book.total);
    if (found) { const { right, wrong } = grade(found, book.truth); assert.equal(wrong, 0, 'seed ' + seed + ' lost ' + lost); assert.ok(right >= least, 'seed ' + seed + ' lost ' + lost + ': ' + right); } else assert.ok(lost >= 0.2, 'seed ' + seed + ': a book that lost ' + lost + ' of its marks is still found');
  }
});

test('a chain goes on across a lost page (up to twelve numbers) and across a round that was let go; a block of a size the others are not, or whose first page may be missing, is not trusted', () => {
  const entry = (page, lo, hi, x = 40) => ({ page, lo, hi, count: hi - lo + 1, x }), marks = (page, lo, hi) => ({ page, marks: Array.from({ length: hi - lo + 1 }, (_, i) => ({ value: lo + i, x: 40 })) });
  const across = answerChain([marks(14, 1, 4), marks(15, 5, 8), marks(16, 9, 10), marks(28, 11, 14), marks(30, 25, 28), marks(42, 29, 30)]);
  assert.deepEqual(across.map(item => item.page), [14, 15, 16, 28, 30, 42], 'a page between with ten numbers lost on it');
  const dropped = answerChain([marks(14, 1, 4), marks(15, 5, 8), marks(16, 9, 10), marks(56, 31, 34), marks(57, 35, 38), marks(58, 39, 40)]);
  assert.deepEqual(dropped.map(item => item.page), [14, 15, 16, 56, 57, 58], 'two rounds let go in between (a run of three or more picks the chain up again)');
  const round = (first, lo) => [entry(first, lo, lo + 3), entry(first + 1, lo + 4, lo + 7), entry(first + 2, lo + 8, lo + 9)];
  const odd = answerBlocks([...round(14, 1), ...round(28, 11), ...round(42, 21), ...round(56, 31), entry(70, 41, 44), entry(71, 45, 48), entry(72, 49, 51)]);
  assert.deepEqual(odd.blocks.map(block => block.sound), [true, true, true, true, false], 'a block of 11 among blocks of 10 would put the round a page off: not trusted');
  const few = answerBlocks([...round(14, 1), entry(28, 11, 14), entry(29, 15, 18), entry(30, 19, 21)]);
  assert.deepEqual(few.blocks.map(block => block.sound), [true, true], 'two blocks are not "most" of anything: the rule does not apply');
  const lead = answerBlocks([entry(14, 1, 4), entry(15, 5, 8), entry(16, 9, 10), entry(28, 11, 14), entry(29, 15, 18), entry(30, 19, 20), entry(43, 25, 28), entry(44, 29, 30), entry(56, 31, 34), entry(57, 35, 38), entry(58, 39, 40)]);
  assert.deepEqual(lead.blocks.map(block => [block.first, block.sound, !!block.startShared]), [[14, true, false], [28, true, false], [43, false, true], [56, true, false]], 'numbers 21 to 24 were handed to a block of two pages: its first page may be the one the text gave nothing for');
  assert.equal(lead.usualPages, 3);
});

test('the sound blocks must fill the book between them: footnotes on one page in ten are not a puzzle book, numbered review questions are judged by their pages', () => {
  const notes = Array.from({ length: 500 }, (_, i) => ({ page: i + 1, marks: (i + 1) % 10 === 0 ? [{ value: ((i + 1) / 10) * 2 - 1, x: 40 }, { value: ((i + 1) / 10) * 2, x: 40 }] : [] }));
  assert.equal(interleavedAnswers(notes, 500), null, 'two footnotes on every tenth page, numbered on through the book');
  const chain = answerChain(notes); assert.ok(chain.length > 20); assert.equal(interleavedMatch(chain, 500), null);
  assert.ok(interleavedMatch(answerChain(giantLike().pages), 170), 'the Giant-like book fills 13 of its 14 pages');
  assert.equal(interleavedMatch(answerChain(giantLike().pages), 170, { fill: 0.99 }), null, 'a stricter fill');
});

test('the work is capped: a book with a run of marked numbers on every one of 1500 pages is not worked at for long', () => {
  const pages = Array.from({ length: 1500 }, (_, i) => ({ page: i + 1, marks: [{ value: i + 1, x: 40 }, { value: i + 2, x: 40 }, { value: i + 3, x: 40 }] }));
  const started = Date.now(); assert.equal(interleavedAnswers(pages, 1500), null); assert.ok(Date.now() - started < 3000, 'took ' + (Date.now() - started) + ' ms');
  const many = Array.from({ length: 700 }, (_, i) => ({ page: i + 1, marks: [{ value: 1, x: 40 }, { value: 2, x: 40 }, { value: 50, x: 40 }, { value: 51, x: 40 }, { value: 100, x: 40 }, { value: 101, x: 40 }, { value: 200, x: 40 }, { value: 201, x: 40 }] }));
  assert.equal(interleavedAnswers(many, 700), null, 'more than 3000 runs: not worked at'); assert.equal(interleavedAnswers(many.slice(0, 100), 100, { runs: 100 }), null);
  const long = Array.from({ length: 60 }, (_, i) => ({ page: 10 + i, marks: [{ value: i * 2 + 1, x: 40 }, { value: i * 2 + 2, x: 40 }] }));
  assert.equal(interleavedAnswers(long, 100, { budget: 3 }), null, 'a budget of three chains ends the repair');
});

test('the probe steps by the golden ratio, so that no stride of a book can step over its answers pages; it asks for a rising chain of runs, a fourth of the book apart', () => {
  const probe = probePages(520); assert.ok(probe.length >= 85 && probe.length <= 96, probe.length + ' pages'); assert.ok(probe.every((page, i) => page >= 3 && page <= 520 && (i === 0 || page > probe[i - 1])));
  let widest = 0; for (let i = 1; i < probe.length; i++) widest = Math.max(widest, probe[i] - probe[i - 1]); assert.ok(widest <= 20, 'the widest step: ' + widest);
  assert.deepEqual(probePages(5), [3, 4, 5]); assert.deepEqual(probePages(2), [2]); assert.deepEqual(probePages(0), []); assert.ok(probePages(100).length <= 96 && probePages(30).length <= 28);
  // every book of a family of shapes — rounds of 11 to 16 pages with one or two answers pages, 400 to 560 pages, two or four pages of front matter — is probed on enough of its answers pages
  let shapes = 0, shown = 0;
  for (let total = 400; total <= 560; total += 7) for (let period = 11; period <= 16; period++) for (const answers of [1, 2]) for (const front of [2, 3, 4]) {
    shapes++; const runs = []; let n = 1;
    for (let p = front + 1; p + answers <= total; p += period) { for (let k = 0; k < answers; k++) { runs.push({ page: p + period - answers + k, lo: n, hi: n + 3, count: 4 }); n += 4; } }
    if (probeShowsAnswers(probePages(total).map(page => runs.find(run => run.page === page)).filter(Boolean), total)) shown++;
  }
  assert.ok(shown >= shapes * 0.95, shown + ' of ' + shapes + ' shapes are found by the probe');
  const run = (page, lo, hi) => ({ page, lo, hi, count: hi - lo + 1 });
  assert.ok(probeShowsAnswers([run(30, 1, 4), run(120, 5, 8), run(300, 9, 12)], 520)); assert.ok(!probeShowsAnswers([run(30, 1, 4), run(300, 5, 8)], 520), 'two runs are not a chain of three');
  assert.ok(!probeShowsAnswers([run(30, 1, 4), run(120, 1, 4), run(300, 1, 4)], 520), 'numbering that starts again at 1 (recipes, review questions of every chapter)');
  assert.ok(!probeShowsAnswers([run(490, 1, 4), run(500, 5, 8), run(510, 9, 12)], 520), 'the answers all at the back'); assert.ok(!probeShowsAnswers([{ page: 30, lo: 1, hi: 1, count: 1 }, run(200, 2, 5), run(400, 6, 9)], 520), 'a run of one number is not a run');
  assert.ok(probeShowsAnswers([run(20, 1, 10), run(100, 11, 20), run(200, 21, 30), run(400, 5, 6)], 520), 'a run out of step among the others'); assert.ok(!probeShowsAnswers([], 520) && !probeShowsAnswers(undefined, 520));
});

test('reader: marks are scaled to a page the Giant\'s width, the probe collects runs, an old "not a puzzle book" verdict is only given the new look, a half-done record of an older version is not carried on', async () => {
  assert.ok(reader.includes("got?markedNumbers(got.lines).map(mark=>({value:mark.value,x:got.width>0?mark.x*339/got.width:mark.x})):[]"), 'x as on a page 339 wide');
  assert.ok(reader.includes("for(const run of markRuns(marks))if(run.count>=2)runs.push({page:probe[i],...run})") && reader.includes("if(!probeShowsAnswers(runs,total))return undefined;"));
  assert.ok(reader.includes("setReaderCache(key,{version:PUZZLE_VERSION,look:LOOK,partial:true,pages:total,section,classified,badges});") && reader.includes("saved.partial===true&&saved.pages===total&&Number(saved.look)>=LOOK?saved:null;"), 'a half-done record carries the look and an older one is not resumed');
  // the old verdict, run for real with stand-ins
  const first = reader.indexOf('async function analyzePuzzleBook('), last = reader.indexOf("\nif(new URLSearchParams(location.search).has('debug'))", first); assert.ok(first > 0 && last > first);
  const make = (cache, between = undefined) => { const calls = { cache: [], between: 0, section: 0, read: 0 };
    const run = new Function('analyzeInterleaved', 'getReaderCache', 'pdfDoc', 'comicPages', 'puzzleState', 'PUZZLE_VERSION', 'LOOK', 'TAIL_PAGES', 'readerChapters', 'sectionFromChapters', 'puzzlePagesInOrder', 'tailPages', 'isPuzzleBook', 'puzzlePageLines', 'puzzleTextOf', 'readerGeneration',
      reader.slice(first, last) + '\nreturn analyzePuzzleBook;')(async () => { calls.between++; return between; }, async key => { calls.cache.push(key); return cache; }, { numPages: 200 }, [], { status: '' }, 1, 2, 16, [], () => { calls.section++; return null; }, async () => { calls.read++; return true; }, () => [], () => false, async () => ({ lines: [] }), () => '', 1);
    return { run: (partial = null, key = 'puzzle:b', generation = 1) => run(generation, partial, key, () => {}), calls }; };
  const verdict = { version: 1, puzzle: false, pages: 200, tail: 16 };
  const old = make(verdict); assert.deepEqual(await old.run(), { version: 1, puzzle: false, pages: 200, tail: 16, look: 2 }, 'the old verdict is kept, with the new look'); assert.deepEqual([old.calls.between, old.calls.section, old.calls.read, old.calls.cache], [1, 0, 0, ['puzzle:b']], 'the book was asked about once and its last pages were not read again');
  const stamped = make({ ...verdict, look: 2 }); assert.deepEqual((await stamped.run()).puzzle, false); assert.equal(stamped.calls.section, 1, 'a verdict that has the look is not shortened: the work goes on in full');
  const narrow = make({ ...verdict, tail: 10 }); assert.equal((await narrow.run()).puzzle, false); assert.equal(narrow.calls.section, 1, 'a verdict from fewer than 16 last pages is made again in full');
  const found = make(verdict, { found: true }); assert.deepEqual(await found.run(), { found: true }, 'a book found to have answers between its puzzles is that'); assert.equal(found.calls.cache.length, 0, 'and no record was read');
  const keyless = make(verdict); assert.equal((await keyless.run(null, null)).puzzle, false); assert.equal(keyless.calls.cache.length, 0, 'no key, no record read');
  const resumed = make(verdict); await resumed.run({ section: { from: 150, to: 200 } }).catch(() => {}); assert.equal(resumed.calls.between, 0, 'a book carried on from a half-done record is not asked again');
  assert.equal(await make(verdict).run(null, 'puzzle:b', 2), null, 'a book closed meanwhile');
});

test('findingStands: a verdict with the new look stands; the old ones the review looked at are made again or given the look as shown above', () => {
  assert.ok(findingStands({ version: 1, look: LOOK, puzzle: false, pages: 200, tail: 16 }, 200)); assert.ok(!findingStands({ version: 1, puzzle: false, pages: 200, tail: 16 }, 200));
  assert.ok(P_MODULE.onSolutionsPage({ answerPages: [5] }, 5));
});
