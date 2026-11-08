// Run with: node --test
// Puzzle books with the answers between the puzzles (1.9.10, "The Giant Book of IQ Puzzles"): a round of ten puzzles, one to a page and not numbered, then the round's answers on the next
// pages, numbered on from round to round. The pure parts (puzzles.js) are run over a book built like that one, the reader's look (reader.js analyzeInterleaved) with stand-ins for the pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { markedNumbers, consecutiveRuns, likelyAnswersPage, markRuns, answerChain, answerBlocks, interleavedMatch, interleavedAnswers, onSolutionsPage, findingStands, LOOK, INTERLEAVED_MAX_PAGES } from '../src/renderer/puzzles.js';
import * as P_MODULE from '../src/renderer/puzzles.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');

// A book like the Giant one: two pages of front matter, then rounds of 14 pages: a score page, ten puzzle pages (puzzle k of round r on page s+k), and three answers pages holding
// 1-4, 5-8 and 9-10 of the round's numbers, marked "N." at the left margin (x about 40). The score page of the next round, right after the answers, carries a table of the next round's numbers
// (bare, at x 70), and a stray "5." stands on one puzzle page of each round. `drop`: numbers the text layer did not give; `dropPages`: answers pages it gave nothing for.
function giantLike({ rounds = 12, drop = [], dropPages = [], scoreTable = true, split = [[1, 4], [5, 8], [9, 10]] } = {}) {
  const period = 14, per = 10, total = 2 + rounds * period + 5, pages = Array.from({ length: total }, (_, i) => ({ page: i + 1, marks: [] })), truth = {};
  for (let r = 1; r <= rounds; r++) {
    const s = 3 + (r - 1) * period, base = (r - 1) * per;
    split.forEach(([a, b], i) => {
      const page = s + 11 + i;
      for (let k = a; k <= b; k++) { const n = base + k; truth[n] = { puzzle: s + k, answers: page }; if (!drop.includes(n) && !dropPages.includes(page)) pages[page - 1].marks.push({ value: n, x: 38 + (n % 5) }); }
    });
    if (scoreTable && r < rounds) for (let k = 1; k <= per; k++) pages[s + period - 1].marks.push({ value: base + per + k, x: 70 });
    pages[s + 5 - 1].marks.push({ value: 5, x: 230 });
  }
  return { pages, total, truth };
}
const agrees = (found, truth, numbers) => numbers.every(n => { const s = found.solutions.find(item => item.puzzle.number === n); return s && s.puzzle.page === truth[n].puzzle && s.puzzle.group === 1 && s.name === 'Solution ' + n; });

test('the marked numbers of a page: a number with its full stop, bracket or colon, and where it stands', () => {
  const line = (...words) => ({ words: words.map(([text, x]) => ({ text, box: { x0: x, y0: 0, x1: x + 10, y1: 10 } })) });
  assert.deepEqual(markedNumbers([line(['91.', 40], ['The', 60], ['answer', 80]), line(['12)', 41]), line(['3:', 39], ['2024', 90]), line(['100.', 38])]), [{ value: 91, x: 40 }, { value: 12, x: 41 }, { value: 3, x: 39 }, { value: 100, x: 38 }]);
  assert.deepEqual(markedNumbers([line(['91', 40], ['1.5', 50], ['12345.', 60], ['a.', 70], ['.', 80], ['(3)', 90])]), [], 'bare numbers, decimals, five digits and letters are not marked numbers');
  assert.deepEqual(markedNumbers(null), []); assert.deepEqual(markedNumbers([{ words: [{ text: '7.' }] }]), [{ value: 7, x: 0 }], 'a word with no box stands nowhere');
});

test('the runs the numbers of a page make: each within two of the one before, a number the text did not give does not end a run', () => {
  assert.deepEqual(consecutiveRuns([3, 4, 6, 20, 21]), [{ lo: 3, hi: 6, count: 3 }, { lo: 20, hi: 21, count: 2 }]);
  assert.deepEqual(consecutiveRuns([5, 5, 5]), [{ lo: 5, hi: 5, count: 1 }], 'the same number again is one'); assert.deepEqual(consecutiveRuns([]), []); assert.deepEqual(consecutiveRuns([0, 10000, 2.5]), []);
  assert.ok(likelyAnswersPage([91, 92, 93])); assert.ok(likelyAnswersPage([91, 93])); assert.ok(!likelyAnswersPage([5])); assert.ok(!likelyAnswersPage([5, 40, 90]));
  assert.deepEqual(markRuns([{ value: 8, x: 47 }, { value: 9, x: 46 }, { value: 10, x: 46 }, { value: 2, x: 119 }]), [{ lo: 2, hi: 2, count: 1, x: 119 }, { lo: 8, hi: 10, count: 3, x: 46 }], 'a run stands at the leftmost of its marks');
});

test('a book built like the Giant one: every number goes to the puzzle page of its round and the answers page that holds it; the score pages\' tables and the stray numbers are let alone', () => {
  const { pages, total, truth } = giantLike();
  const found = interleavedAnswers(pages, total);
  assert.ok(found, 'found'); assert.equal(found.solutions.length, 120); assert.equal(found.blocks, 12); assert.equal(found.size, 120);
  assert.ok(agrees(found, truth, Array.from({ length: 120 }, (_, i) => i + 1)), 'all 120 puzzles on the page of their round');
  for (let n = 1; n <= 120; n++) assert.equal(found.pages[truth[n].puzzle], truth[n].answers, 'puzzle ' + n + ' answers page'), assert.equal(found.solutions.find(s => s.puzzle.number === n).solution.page, truth[n].answers);
  assert.deepEqual(found.answerPages, Array.from({ length: 12 }, (_, r) => [3 + r * 14 + 11, 3 + r * 14 + 12, 3 + r * 14 + 13]).flat(), 'the answers pages, three to a round');
  assert.equal(found.solutions.length, new Set(found.solutions.map(s => s.puzzle.page)).size, 'a puzzle to a page');
});

test('the example of the request: puzzles 91 to 95 are on pages 144 to 148 and answered on page 154 (a round of ten puzzles starting at page 143 whose answers begin at 154)', () => {
  // the same shape shifted: round 10 of the real book has its score page at 143, the puzzles 144-153, the answers 154-156 (91-95 on 154, 96-99 on 155, 100 on 156)
  const period = 14, rounds = 10, shift = 143 - (3 + 9 * period);
  const shifted = giantLike({ rounds, split: [[1, 5], [6, 9], [10, 10]] }).pages.map(item => ({ ...item, page: item.page + shift })), front = Array.from({ length: shift }, (_, i) => ({ page: i + 1, marks: [] }));
  const found = interleavedAnswers([...front, ...shifted], 2 + rounds * period + 5 + shift);
  const of = n => found.solutions.find(s => s.puzzle.number === n);
  assert.deepEqual([91, 92, 93, 94, 95].map(n => of(n).puzzle.page), [144, 145, 146, 147, 148]); assert.deepEqual([91, 92, 93, 94, 95].map(n => of(n).solution.page), [154, 154, 154, 154, 154]);
  assert.deepEqual([96, 97, 98, 99].map(n => of(n).solution.page), [155, 155, 155, 155]); assert.equal(of(100).puzzle.page, 153); assert.equal(of(100).solution.page, 156);
});

test('numbers the text layer did not give, at the edge of a block or inside it, do not move a puzzle; a page it gave nothing for is filled', () => {
  const { pages, total, truth } = giantLike({ drop: [1, 11, 20, 24, 25, 36, 70, 71, 72] });
  const found = interleavedAnswers(pages, total);
  assert.ok(found && found.solutions.length === 120, 'all 120 numbers were put right by the blocks around them'); assert.ok(agrees(found, truth, Array.from({ length: 120 }, (_, i) => i + 1)), 'every puzzle on its page');
  assert.equal(found.pages[truth[11].puzzle], truth[11].answers, 'the first answer of a round that was not read'); assert.equal(found.pages[truth[20].puzzle], truth[20].answers, 'the last');
  // the middle page of round 3 (numbers 25-28) has no text: the answers 25-28 are on the page between the pages that have 21-24 and 29-30
  const gap = giantLike({ dropPages: [3 + 2 * 14 + 12] }), got = interleavedAnswers(gap.pages, gap.total);
  assert.ok(got && agrees(got, gap.truth, Array.from({ length: 120 }, (_, i) => i + 1)), 'the puzzles of every round');
  for (let n = 25; n <= 28; n++) assert.equal(got.solutions.find(s => s.puzzle.number === n).solution.page, gap.truth[n].answers, 'puzzle ' + n + ' is answered on the page the text gave nothing for');
  assert.ok(got.answerPages.includes(3 + 2 * 14 + 12), 'and that page is an answers page');
});

test('a score page whose table of numbers runs on like answers do is let alone by the left margin the answers stand at, and by the chain going by pages; without the margin what is given is never on a wrong page', () => {
  const { pages, total, truth } = giantLike({ rounds: 8 }), chain = answerChain(pages);
  assert.ok(chain.every(entry => entry.x < 60), 'no run of the score pages (x 70) in the chain'); assert.equal(chain.length, 24, 'three answers pages to a round');
  assert.ok(answerChain(pages, { margin: 1000 }).length >= 24, 'without the margin the chain still has the answers pages of every round');
  const loose = interleavedAnswers(pages, total, { margin: 1000 }); assert.ok(loose === null || loose.solutions.every(s => s.puzzle.page === truth[s.puzzle.number].puzzle), 'and what it gives is never on a wrong page');
});

test('blocks: the pages that follow one another, joined across one page the text gave nothing for when together they make a usual block; sound unless the puzzles cannot be there', () => {
  const { blocks, usual } = answerBlocks(answerChain(giantLike({ rounds: 5 }).pages)); assert.equal(usual, 10); assert.equal(blocks.length, 5);
  assert.deepEqual(blocks.map(b => [b.first, b.lo, b.hi, b.pages.length, b.sound]), [[14, 1, 10, 3, true], [28, 11, 20, 3, true], [42, 21, 30, 3, true], [56, 31, 40, 3, true], [70, 41, 50, 3, true]]);
  const entry = (page, lo, hi) => ({ page, lo, hi, count: hi - lo + 1, x: 40 });
  const over = answerBlocks([entry(20, 1, 10), entry(22, 11, 20), entry(45, 21, 30)]).blocks; assert.deepEqual(over.map(b => b.sound), [true, false, true], 'the second block\'s puzzles would be on the first\'s answers page');
  assert.equal(answerBlocks([entry(5, 1, 10)]).blocks[0].sound, false, 'ten puzzles do not fit before page 5'); assert.equal(answerBlocks([entry(50, 1, 50)]).blocks[0].sound, false, 'more than forty to a block'); assert.deepEqual(answerBlocks([]).blocks, []);
});

test('not this kind of book: the answers all at the back, footnotes, too few rounds, nothing', () => {
  const all = (from, to, per) => { const out = []; for (let page = from, n = 1; page <= to; page++) { const marks = []; for (let k = 0; k < per; k++, n++) marks.push({ value: n, x: 40 }); out.push({ page, marks }); } return out; };
  const blank = Array.from({ length: 200 }, (_, i) => ({ page: i + 1, marks: [] }));
  const atBack = blank.map(item => item.page >= 150 && item.page <= 190 ? all(150, 190, 6).find(x => x.page === item.page) : item);
  assert.equal(interleavedAnswers(atBack, 200), null, 'forty pages of answers in a row: one block of 240 numbers');
  const noteAt = [10, 14, 15, 22, 30, 31, 33, 40, 47, 48, 49, 57, 60, 66, 71, 72, 80, 85, 91, 97], sizes = [2, 3, 2, 2, 3, 2, 2, 3, 2, 2, 3, 2, 2, 3, 2, 2, 3, 2, 2, 3];
  let n = 1; const notes = blank.map(item => { const at = noteAt.indexOf(item.page); if (at < 0) return item; const marks = []; for (let k = 0; k < sizes[at]; k++) marks.push({ value: n++, x: 40 }); return { page: item.page, marks }; });
  assert.equal(interleavedAnswers(notes, 200), null, 'footnotes that run on over the pages');
  assert.equal(interleavedAnswers(giantLike({ rounds: 2 }).pages, 35), null, 'two rounds are not enough'); assert.equal(interleavedAnswers(blank, 200), null); assert.equal(interleavedAnswers([], 0), null); assert.equal(interleavedAnswers(undefined, 5), null);
  assert.equal(interleavedMatch([], 10), null); assert.equal(interleavedMatch(undefined, 10), null);
});

test('the pages that are read: no book of more than 1500 pages (the probe and its rules are tested in puzzle-interleaved-review.test.mjs)', () => {
  assert.equal(INTERLEAVED_MAX_PAGES, 1500);
});

test('a finding with answers between the puzzles: the pages of its answers are pages of the solutions, as the pages at the back of an ordinary one are (onSolutionsPage)', () => {
  const between = { puzzle: true, section: null, answerPages: [26, 27, 28, 40, 41] }, back = { puzzle: true, section: { from: 287, to: 328 } };
  assert.ok(onSolutionsPage(between, 27) && onSolutionsPage(between, 41) && !onSolutionsPage(between, 29) && !onSolutionsPage(between, 300));
  assert.ok(onSolutionsPage(back, 287) && onSolutionsPage(back, 328) && !onSolutionsPage(back, 100)); assert.ok(!onSolutionsPage(null, 5) && !onSolutionsPage({}, 5) && !onSolutionsPage({ puzzle: false, section: null }, 5));
  assert.ok(findingStands({ version: 1, look: LOOK, puzzle: true, pages: 520, tail: 16, section: null, answerPages: [26], kind: 'puzzle', numbering: 'between', map: {} }, 520), 'such a finding stands (no section to be empty)');
});

// ---- the reader's look, run for real with stand-ins for the pages
function reading({ total = 100, pages = [], pdf = true, stale = () => false, maxPage = total } = {}) {
  const start = reader.indexOf('async function puzzlePagesInOrder('), endOrder = reader.indexOf('  return true;}', start) + '  return true;}'.length;
  const first = reader.indexOf('async function analyzeInterleaved('), last = reader.indexOf('async function analyzePuzzleBook(', first);
  assert.ok(start > 0 && endOrder > start && first > 0 && last > first);
  const code = reader.slice(start, endOrder) + '\n' + reader.slice(first, last), calls = { read: [], statuses: [] }, state = { status: '' };
  const make = new Function('P', 'readerPageLabel', 'puzzleState', 'puzzleParallel', 'puzzleTextLines', 'pdfDoc', 'PUZZLE_VERSION', 'LOOK', 'TAIL_PAGES', 'INTERLEAVED_MAX_PAGES',
    'const {markedNumbers,markRuns,interleavedAnswers,probePages,probeShowsAnswers}=P;\n' + code + '\nreturn analyzeInterleaved;');
  const textLines = async (number, least) => { calls.read.push(number); const item = pages.find(p => p.page === number); return item && item.marks.length >= Math.min(least, 1) ? { lines: [{ words: item.marks.map(mark => ({ text: mark.value + '.', box: { x0: mark.x, y0: 0, x1: mark.x + 10, y1: 10 } })) }], width: 339 } : null; };
  const run = make(P_MODULE, String, state, () => 4, textLines, pdf ? {} : null, 1, 2, 16, INTERLEAVED_MAX_PAGES);
  return { run: () => run(maxPage, stale), calls, state };
}

test('the look: the probe reads a few dozen pages, and when it finds answers pages far apart every page; the finding says how it was matched and has no section', async () => {
  const { pages, total, truth } = giantLike({ rounds: 33 }), t = reading({ total, pages, maxPage: total });
  const result = await t.run();
  assert.equal(result.numbering, 'between'); assert.equal(result.look, 2); assert.equal(result.version, 1); assert.equal(result.puzzle, true); assert.equal(result.kind, 'puzzle'); assert.equal(result.section, null); assert.equal(result.pages, total); assert.equal(result.tail, 16);
  assert.equal(result.solutions.length, 330); assert.deepEqual(result.groups, [330]); assert.equal(Object.keys(result.map).length, 330); assert.equal(result.answerPages.length, 99);
  assert.equal(result.map[truth[91].puzzle], truth[91].answers); assert.equal(result.map[truth[330].puzzle], truth[330].answers);
  assert.ok(t.calls.read.length >= total + 70 && t.calls.read.length <= total + 96, 'the probe pages, then every page: ' + t.calls.read.length); assert.ok(t.calls.statuses.length === 0 && /^Reading the answers between the puzzles \(page \d+\)…$/.test(t.state.status));
});

test('the look goes on as it did (undefined) for a book with no answers pages in the probe, the answers all at the back, a book that is not a PDF or too long; a book closed meanwhile gives null', async () => {
  const blank = Array.from({ length: 200 }, (_, i) => ({ page: i + 1, marks: [] })), none = reading({ total: 200, pages: blank, maxPage: 200 });
  assert.equal(await none.run(), undefined); assert.ok(none.calls.read.length <= 96, 'only the probe was read: ' + none.calls.read.length);
  const back = blank.map(item => item.page >= 170 && item.page <= 195 ? { page: item.page, marks: [{ value: (item.page - 170) * 4 + 1, x: 40 }, { value: (item.page - 170) * 4 + 2, x: 40 }, { value: (item.page - 170) * 4 + 3, x: 40 }] } : item);
  const atBack = reading({ total: 200, pages: back, maxPage: 200 }); assert.equal(await atBack.run(), undefined, 'a fifth of the book, all together: not between the puzzles'); assert.ok(atBack.calls.read.length <= 96, 'and the probe did not ask for the rest: ' + atBack.calls.read.length);
  const { pages, total } = giantLike({ rounds: 12 });
  const notPdf = reading({ total, pages, pdf: false, maxPage: total }); assert.equal(await notPdf.run(), undefined); assert.equal(notPdf.calls.read.length, 0, 'a comic is not read');
  assert.equal(await reading({ total: 20, pages, maxPage: 20 }).run(), undefined, 'a book of fewer than 30 pages'); assert.equal(await reading({ total: 1501, pages, maxPage: 1501 }).run(), undefined, 'more than 1500');
  assert.equal(await reading({ total, pages, maxPage: total, stale: () => true }).run(), null, 'the book was closed');
  let calls = 0; const closed = reading({ total, pages, maxPage: total, stale: () => calls++ > 150 }); assert.equal(await closed.run(), null, 'closed while the pages were being read');
});

test('wired: the analysis looks for answers between the puzzles first (a book closed midway and carried on does not), every finding says the look it was made with, and the cover knows the answers pages', () => {
  assert.ok(reader.includes("let section=partial?.section||null;\n  if(!partial){const between=await analyzeInterleaved(total,stale);if(stale())return null;if(between)return between;"), 'asked before the section at the back is looked for');
  assert.ok(reader.includes("return {version:PUZZLE_VERSION,look:LOOK,puzzle:false,pages:total,tail:TAIL_PAGES};") && reader.includes("look:LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,section,kind:'puzzle',numbering:'headings'") && reader.includes("look:LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,section,kind:classified.kind"), 'a verdict, a finding by the headings and one by the badges');
  assert.ok(reader.includes("section:null,answerPages:found.answerPages,kind:'puzzle',numbering:'between',groups:[found.size],solutions:found.solutions,map:found.pages};"));
  assert.ok(reader.includes("if(!pdfDoc||total<30||total>INTERLEAVED_MAX_PAGES)return undefined;") && reader.includes("const got=await puzzleTextLines(number,1);return got?markedNumbers(got.lines).map("), 'PDFs only, the text layer only');
  assert.ok(reader.includes("!onSolutionsPage(puzzleState.result,page)&&puzzleState.status") && reader.includes("onSolutionsPage(puzzleState.result,page)?'This is a page of the solutions.':"), 'the note on the cover and the matching progress');
  assert.ok(!reader.includes("section&&page>=section.from"), 'no spread reads the section alone any more');
  assert.ok(/^import \{[^}]*\bLOOK\b[^}]*\bonSolutionsPage\b[^}]*\} from '\.\/puzzles\.js';/m.test(reader));
});
