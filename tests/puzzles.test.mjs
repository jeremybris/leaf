// Run with: node --test
// Puzzle books (1.8.89, puzzles.js): the solutions section found at the back, its entries read and grouped, page numbers told from puzzle
// numbers, the badges on the puzzle pages counted and numbered along the book, and every solution matched to its puzzle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PUZZLE_VERSION, TAIL_PAGES, tailPages, findingStands, answersChapter, lastWordPage, solutionPointers, pointedPages, refineWithPointers, wholeNumbers, entryNumbers, answerNumbers, answerNumberRun, answerNumberRuns, beyondPages, samplePage, headingRange, orderedHeadings, answerPageRanges, matchByHeadings, hasSolutionWord, sectionFromChapters, isPuzzleBook, countSolutionPages, sectionStart, parseSolutionLines, solutionEntries, orderLines, classifySolutions, cleanedNumbers, groupSize, pageRanges, solutionPageFor, puzzleLabels, numberRegion, assignPuzzleNumbers, matchSolutions, flipDarkBlobs, toGray, fromGray, LABEL_WORD } from '../src/renderer/puzzles.js';

const line = (text, y = 0, x = 0) => { const words = text.split(/\s+/).filter(Boolean); let at = x; return { words: words.map(word => { const box = { x0: at, y0: y, x1: at + word.length * 8, y1: y + 12 }; at += word.length * 8 + 6; return { text: word, box }; }), box: { x0: x, y0: y, x1: at, y1: y + 12 } }; };

test('the word on the last pages makes a puzzle book: two or more of the last sixteen pages (ten until 1.9.5), Solutions or Answers, however written', () => {
  assert.equal(PUZZLE_VERSION, 1); assert.equal(TAIL_PAGES, 16);
  assert.ok(hasSolutionWord('SOLUTIONS') && hasSolutionWord('The answers to chapter 3') && hasSolutionWord('Answer key') && hasSolutionWord('solution'));
  assert.ok(!hasSolutionWord('He answered.') && !hasSolutionWord('resolutions') && !hasSolutionWord(''));
  const texts = new Map([[201, 'SOLUTIONS 1 - 6'], [202, 'more text'], [203, 'Solutions'], [204, '']]);
  assert.equal(countSolutionPages(texts), 2); assert.ok(isPuzzleBook(texts));
  assert.ok(!isPuzzleBook(new Map([[201, 'Solutions'], [202, 'nothing']])), 'once is a chapter title mentioned, not a section');
});

test('the section begins at the last chapter called Solutions or Answers, when the book has one', () => {
  assert.deepEqual(sectionFromChapters([{ label: 'Level 1', page: 8 }, { label: 'Level 20', page: 183 }, { label: 'Solutions', page: 189 }], 210), { from: 189, to: 210, how: 'chapter' });
  assert.deepEqual(sectionFromChapters([{ label: 'Puzzles', page: 3 }, { title: 'The Answers', page: 90 }], 100), { from: 90, to: 100, how: 'chapter' });
  assert.equal(sectionFromChapters([{ label: 'Solutions', page: 20 }, { label: 'Index', page: 95 }], 100), null, 'not when another chapter follows');
  assert.equal(sectionFromChapters([], 100), null); assert.equal(sectionFromChapters([{ label: 'Answers', page: 100 }], 100), null, 'a chapter on the very last page has no room for solutions');
});

test('the section start is found by going back from the end while the pages carry the word, past one page without it, never beyond the middle', async () => {
  const words = page => (page >= 190 && page !== 195) || page === 60 ? 'SOLUTIONS level 3' : 'puzzle page ' + page;
  const read = []; const texts = new Map(); for (let page = 201; page <= 210; page++) texts.set(page, words(page));
  const from = await sectionStart(texts, 210, async page => { read.push(page); return words(page); });
  assert.equal(from, 190, 'page 195 without the word (a picture) is passed over');
  assert.ok(read.includes(200) && read.includes(190) && read.includes(188) && !read.includes(150), 'the pages are read on demand, two misses end the search: ' + read.join(','));
  assert.equal(await sectionStart(new Map(), 20, async () => 'answers'), 10, 'no further back than the middle of the book');
});

test('the lines of a solutions page: entries by their number and dash, group headings, page headings, continuation lines added to the answer before', () => {
  const pieces = parseSolutionLines([line('LEVEL'), line('1 - 6'), line('In each square the bottom'), line('segment equals the sum.'), line('2 - C'), line('3 71'), line('4 segments are left'), line('4 - 23'), line('Chapter 2'), line('1. Yes'), line('Page 12'), line('2) No'), line('LEVEL @'), line('As the water level rises the')]);
  assert.deepEqual(pieces, [
    { header: { kind: 'level', number: null } }, { number: 1, text: '6 In each square the bottom segment equals the sum.' }, { number: 2, text: 'C' }, { number: 3, text: '71 4 segments are left' }, { number: 4, text: '23' },
    { header: { kind: 'chapter', number: 2 } }, { number: 1, text: 'Yes' }, { pageHeader: 12 }, { number: 2, text: 'No' }, { header: { kind: 'level', number: null } },
  ]);
  // ("3 71": the dash lost, the next number expected; "4 segments are left": the next number too, but a sentence — part of the answer before it, which keeps the real "4 - 23" as the entry)
  assert.deepEqual(parseSolutionLines([line('Puzzle 12: B'), line('No. 13 - A'), line('Section III'), line('14) 5')]), [{ number: 12, text: 'B' }, { number: 13, text: 'A' }, { header: { kind: 'section', number: 3 } }, { number: 14, text: '5' }]);
});

test('lines are put back in column order from their left edges, the running head first', () => {
  const head = line('SOLUTIONS', 10, 100); head.box.x1 = 800;
  const lines = [line('7 - 2', 300, 300), head, line('1 - 6', 100, 20), line('13 - 1', 100, 600), line('2 - C', 130, 24), line('8 - X', 100, 302)];
  assert.deepEqual(orderLines(lines, 900).map(item => item.words.map(word => word.text).join(' ')), ['SOLUTIONS', '1 - 6', '2 - C', '8 - X', '7 - 2', '13 - 1']);
});

test('page numbers are told from puzzle numbers: a number several entries in a row share is a page, headings naming pages make pages, the rest are puzzles', () => {
  const page = classifySolutions([{ page: 90, number: 8, text: 'a', group: 0, printed: null }, { page: 90, number: 8, text: 'b', group: 0, printed: null }, { page: 90, number: 8, text: 'c', group: 0, printed: null }, { page: 90, number: 9, text: 'd', group: 0, printed: null }, { page: 91, number: 9, text: 'e', group: 0, printed: null }, { page: 91, number: 10, text: 'f', group: 0, printed: null }]);
  assert.equal(page.kind, 'page');
  const headed = classifySolutions([{ page: 90, number: 1, text: 'a', group: 0, printed: 12 }, { page: 90, number: 2, text: 'b', group: 0, printed: 12 }]);
  assert.equal(headed.kind, 'page'); assert.deepEqual(headed.groups[0].entries.map(entry => entry.number), [12, 12], 'under "Page 12" both entries are page 12\'s');
  const puzzles = classifySolutions([1, 2, 3, 4, 5, 6, 8, 7, 9, 10].map((number, i) => ({ page: 100 + Math.floor(i / 5), number, text: '', group: 0, printed: null })));
  assert.equal(puzzles.kind, 'puzzle'); assert.equal(puzzles.groups.length, 1); assert.equal(puzzles.groups[0].size, 10);
  assert.equal(classifySolutions([]).kind, 'none');
});

test('groups: one for each heading, and where the numbering starts again on its own; a misread number does not start one (the sequence is cleaned first)', () => {
  const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 2, 26, 27, 28, 29, 30, 3, 5, 6, 1, 2, 3, 4, 5];
  const entries = numbers.map((number, i) => ({ page: 100 + Math.floor(i / 20), number, text: '', group: i >= 12 ? 1 : 0, printed: null }));
  assert.deepEqual(cleanedNumbers([{ number: 24 }, { number: 2 }, { number: 26 }]), [24, 25, 26], '25 read as 2');
  assert.deepEqual(cleanedNumbers([{ number: 31 }, { number: 32 }, { number: 1 }, { number: 2 }]), [31, 32, 1, 2], 'a true start stays a start');
  const classified = classifySolutions(entries);
  assert.equal(classified.kind, 'puzzle');
  assert.deepEqual(classified.groups.map(group => group.entries.length), [12, 33, 5], 'the heading starts the second group, the fall back to 1 the third; "2" for 25 and "3, 5, 6" do not');
  assert.deepEqual(classified.groups.map(group => group.size), [12, 30, 5]);
  assert.equal(groupSize([{ number: 1 }, { number: 2 }, { number: 92 }, { number: 4 }]), 4, 'a number far above what the count allows (32 read as 92) is not the size');
});

test('a group\'s pages carry ranges of numbers; a number finds its page by them, a lone misread notwithstanding', () => {
  const entries = [...Array.from({ length: 14 }, (_, i) => ({ page: 190, number: i + 1 })), { page: 190, number: 92 }, ...Array.from({ length: 10 }, (_, i) => ({ page: 191, number: i + 16 })), { page: 191, number: 2 }, ...Array.from({ length: 11 }, (_, i) => ({ page: 192, number: i + 27 }))];
  const ranges = pageRanges(entries);
  assert.deepEqual(ranges.map(range => [range.page, range.lo, range.hi]), [[190, 1, 14], [191, 16, 25], [192, 27, 37]]);
  const group = { entries, ranges };
  assert.equal(solutionPageFor(group, 7), 190); assert.equal(solutionPageFor(group, 15), 190, 'never read: the nearest range'); assert.equal(solutionPageFor(group, 26), 191); assert.equal(solutionPageFor(group, 37), 192); assert.equal(solutionPageFor(group, 50), 192);
  assert.equal(solutionPageFor({ entries: [], ranges: [] }, 1), null);
});

test('the badges on a puzzle page: a label word with its number above it or beside it; the word inside a sentence is not one', () => {
  const words = [{ text: '1', box: { x0: 300, y0: 60, x1: 316, y1: 84 } }, { text: 'PUZZLE', box: { x0: 270, y0: 90, x1: 350, y1: 110 } }, { text: 'Puzzle', box: { x0: 500, y0: 400, x1: 560, y1: 420 } }, { text: '12', box: { x0: 570, y0: 400, x1: 590, y1: 420 } }, { text: 'PUZZLE', box: { x0: 270, y0: 600, x1: 350, y1: 620 } }, { text: '7', box: { x0: 100, y0: 600, x1: 110, y1: 620 } }];
  const labels = puzzleLabels(words);
  assert.deepEqual(labels.map(label => [label.number, label.where]), [[1, 'above'], [12, 'beside'], [null, 'none']], 'the 7 far to the left is not the third badge\'s');
  const prose = [line('Which number completes the puzzle?', 200, 100), line('PUZZLE', 50, 300)];
  assert.deepEqual(puzzleLabels(prose.flatMap(item => item.words), prose).length, 1);
  assert.ok(LABEL_WORD.test('Problem') && LABEL_WORD.test('puzzles') && !LABEL_WORD.test('No') && !LABEL_WORD.test('Q'));
  const region = numberRegion({ box: { x0: 270, y0: 90, x1: 350, y1: 110 } }, 900, 1100);
  assert.ok(region.y < 90 && region.y + region.h >= 90 && region.x < 270 && region.x + region.w > 350, JSON.stringify(region));
});

test('the puzzles are counted along the pages, group after group, the numbers read on a page correcting the count when they agree', () => {
  const groups = [{ size: 8 }, { size: 6 }];
  const pages = [{ page: 5, count: 0, reads: [] }, { page: 9, count: 4, reads: [1, 2, null, null] }, { page: 10, count: 4, reads: [5, 0, null, 8] }, { page: 11, count: 3, reads: [1, null, 3] }, { page: 12, count: 3, reads: [null, null, null] }];
  const placed = assignPuzzleNumbers(pages, groups);
  assert.deepEqual(placed.map(item => [item.page, item.group, item.numbers.map(entry => entry.number).join(',')]), [[9, 0, '1,2,3,4'], [10, 0, '5,6,7,8'], [11, 1, '1,2,3'], [12, 1, '4,5,6']]);
  const drifted = assignPuzzleNumbers([{ page: 9, count: 3, reads: [1, 2, 3] }, { page: 10, count: 4, reads: [5, 6, 7, 8] }, { page: 11, count: 2, reads: [null, null] }], [{ size: 10 }]);
  assert.deepEqual(drifted.map(item => item.numbers.map(entry => entry.number).join(',')), ['1,2,3', '5,6,7,8', '9,10'], 'a badge the recognizer missed on page 9: the reads on page 10 put the count right');
  const early = assignPuzzleNumbers([{ page: 9, count: 4, reads: [1, 2, 3, 4] }, { page: 10, count: 2, reads: [1, 2] }], [{ size: 6 }, { size: 4 }]);
  assert.deepEqual(early.map(item => [item.group, item.numbers.map(entry => entry.number).join(',')]), [[0, '1,2,3,4'], [1, '1,2']], 'two reads agreeing on 1 start the next group though the count says 5');
  const straddle = assignPuzzleNumbers([{ page: 9, count: 4, reads: [null, null, null, null] }], [{ size: 2 }, { size: 5 }]);
  assert.deepEqual(straddle[0].numbers, [{ group: 0, number: 1 }, { group: 0, number: 2 }, { group: 1, number: 1 }, { group: 1, number: 2 }], 'a page with the end of one group and the start of the next');
});

test('solutions matched to puzzles, named Solution 1, Solution 2…, and the page each puzzle page is answered on', () => {
  const entries = [{ page: 190, number: 1, text: '6', group: 0 }, { page: 190, number: 2, text: 'C', group: 0 }, { page: 191, number: 3, text: '71', group: 0 }, { page: 191, number: 1, text: 'K', group: 1 }, { page: 192, number: 2, text: 'J', group: 1 }].map(entry => ({ ...entry, printed: null }));
  const classified = classifySolutions(entries);
  assert.deepEqual(classified.groups.map(group => group.entries.map(entry => entry.number)), [[1, 2, 3], [1, 2]]);
  const matched = matchSolutions(classified, [{ page: 9, group: 0, numbers: [{ group: 0, number: 1 }, { group: 0, number: 2 }] }, { page: 10, group: 0, numbers: [{ group: 0, number: 3 }, { group: 1, number: 1 }] }, { page: 11, group: 1, numbers: [{ group: 1, number: 2 }] }]);
  assert.deepEqual(matched.solutions.map(solution => [solution.name, solution.puzzle.page, solution.puzzle.group + ':' + solution.puzzle.number, solution.solution?.page, solution.solution?.text]), [['Solution 1', 9, '1:1', 190, '6'], ['Solution 2', 9, '1:2', 190, 'C'], ['Solution 3', 10, '1:3', 191, '71'], ['Solution 4', 10, '2:1', 191, 'K'], ['Solution 5', 11, '2:2', 192, 'J']]);
  assert.deepEqual(matched.pages, { 9: 190, 10: 191, 11: 192 });
  // page numbers: the puzzle pages with their printed numbers find their entries by them
  const byPage = classifySolutions([{ page: 50, number: 8, text: 'a', group: 0, printed: null }, { page: 50, number: 8, text: 'b', group: 0, printed: null }, { page: 50, number: 8, text: 'c', group: 0, printed: null }, { page: 51, number: 9, text: 'd', group: 0, printed: null }, { page: 51, number: 9, text: 'e', group: 0, printed: null }, { page: 51, number: 9, text: 'f', group: 0, printed: null }]);
  const pageMatched = matchSolutions(byPage, [{ page: 9, printed: 8 }, { page: 10, printed: 9 }, { page: 11, printed: 10 }]);
  assert.deepEqual(pageMatched.pages, { 9: 50, 10: 51 }); assert.equal(pageMatched.solutions.length, 6); assert.deepEqual(pageMatched.solutions[3], { name: 'Solution 4', puzzle: { page: 10, number: 1, printed: 9 }, solution: { page: 51, text: 'd' } });
});

test('a solid dark shape is turned over for the recognizer (white text on a black badge becomes black on white), thin strokes are left alone', () => {
  const width = 40, height = 20, gray = new Uint8ClampedArray(width * height).fill(255);
  for (let y = 4; y < 16; y++) for (let x = 4; x < 24; x++) gray[y * width + x] = 0;   // the badge
  gray[10 * width + 14] = 255; gray[10 * width + 15] = 255;   // its white letter
  for (let y = 2; y < 18; y++) gray[y * width + 38] = 0;   // a thin line, and letters: strokes with white between them
  for (let x = 32; x < 36; x++) { gray[6 * width + x] = 0; gray[9 * width + x] = 0; }
  const out = flipDarkBlobs(gray, width, height, { radius: 3 });
  assert.equal(out[8 * width + 8], 255, 'the badge is white now'); assert.equal(out[10 * width + 14], 0, 'its letter black'); assert.equal(out[10 * width + 38], 0, 'the thin line as it was'); assert.equal(out[7 * width + 33], 255, "the white between strokes as it was"); assert.equal(out[6 * width + 33], 0, "the strokes as they were"); assert.equal(out[0], 255);
  const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 100, 150, 200, 255]);
  assert.deepEqual([...toGray(rgba, 3, 1)], [0, 255, 141]);
  assert.deepEqual([...fromGray(new Uint8ClampedArray([7, 9]), new Uint8ClampedArray(8))], [7, 7, 7, 255, 9, 9, 9, 255]);
});

test('entries over pages, with the group of each from the headings and the printed page from page headings', () => {
  const pages = [{ page: 190, lines: [line('SOLUTIONS'), line('LEVEL'), line('1 - 6'), line('2 - C')] }, { page: 191, lines: [line('3 - 71'), line('LEVEL 2'), line('1 - K')] }];
  assert.deepEqual(solutionEntries(pages).map(entry => [entry.page, entry.number, entry.group]), [[190, 1, 0], [190, 2, 0], [191, 3, 0], [191, 1, 1]]);
  assert.deepEqual(solutionEntries([{ page: 50, lines: [line('Answers'), line('Page 8'), line('1. a'), line('2. b'), line('Page 9'), line('1. c')] }]).map(entry => [entry.number, entry.printed]), [[1, 8], [2, 8], [1, 9]]);
});

test('the pages looked at: the last sixteen, none before the middle of the book (1.9.6)', () => {
  assert.deepEqual(tailPages(100).slice(0, 2), [100, 99]); assert.equal(tailPages(100).length, 16); assert.equal(tailPages(100).at(-1), 85);
  assert.deepEqual(tailPages(20), [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10], 'a book of 20 pages: its back half, not the front pages');
  assert.deepEqual(tailPages(3), [3, 2], 'the middle of 3 pages is page 2'); assert.deepEqual(tailPages(1), [1]); assert.deepEqual(tailPages(2), [2, 1]); assert.deepEqual(tailPages(0), []);
  assert.equal(tailPages(31).length, 16, 'from 31 pages the sixteen are all in the back half'); assert.equal(tailPages(30).length, 16); assert.equal(tailPages(29).length, 15);
});

test('the sixteen pages at the back: the 16th page from the end is one of them, the 17th is not (1.9.6)', () => {
  const total = 100, tail = tailPages(total);
  assert.equal(tail.length, 16); assert.equal(tail[tail.length - 1], 85, 'page 85 is the 16th from the end of 100 pages'); assert.ok(!tail.includes(84));
  const texts = pages => new Map(tail.map(page => [page, pages.includes(page) ? 'SOLUTIONS' : 'text']));
  assert.ok(isPuzzleBook(texts([85, 86])), 'the word on the 16th and the 15th page from the end');
  assert.ok(!isPuzzleBook(texts([84, 83])), 'two pages further back are not looked at');
  assert.ok(!isPuzzleBook(texts([85])), 'once is a chapter title mentioned');
});

test('a finding kept stands when it is of this version, whole, of a book of this many pages; a "not a puzzle book" from a look at fewer than 16 last pages does not (1.9.6)', () => {
  const positive = { version: 1, puzzle: true, pages: 100, solutions: [] }, negative = { version: 1, puzzle: false, pages: 100 };
  assert.ok(findingStands(positive, 100), 'a puzzle book found with the look of ten pages stays one');
  assert.ok(!findingStands(negative, 100), 'not a puzzle book from a look at ten pages (no "tail"): made again');
  assert.ok(!findingStands({ ...negative, tail: 10 }, 100));
  assert.ok(findingStands({ ...negative, tail: 16, look: 2 }, 100) && findingStands({ ...negative, tail: 20, look: 2 }, 100), 'a look at 16 pages or more stands (1.9.10: made with the look that also reads for answers between the puzzles)');
  assert.ok(!findingStands({ ...negative, tail: 16 }, 100) && !findingStands({ ...negative, tail: 20, look: 1 }, 100), 'a verdict from before 1.9.10 has not looked for answers between the puzzles: made again once');
  assert.ok(!findingStands({ ...positive, pages: 99 }, 100) && !findingStands({ ...positive, version: 2 }, 100) && !findingStands({ ...positive, partial: true }, 100) && !findingStands(null, 100) && !findingStands(undefined, 100));
  assert.ok(!findingStands({ version: 1, partial: true, pages: 100, section: { from: 90, to: 100 } }, 100), 'a half-done analysis is carried on, not taken for the finding');
  // a puzzle book found by 1.9.5 whose section was searched for from the last page and came to nothing is made again once (the new finding carries the stamp)
  const oneLastPage = { ...positive, section: { from: 100, to: 100, how: 'word' }, kind: 'none', groups: [], map: {} };
  assert.ok(!findingStands(oneLastPage, 100), 'the last page alone, nothing matched');
  assert.ok(!findingStands({ ...oneLastPage, section: { from: 100, to: 100, how: 'word' }, kind: 'page' }, 100), 'a section of the last page alone');
  assert.ok(!findingStands({ ...oneLastPage, section: { from: 90, to: 100, how: 'word' }, kind: 'none' }, 100), 'a section with no kind of solutions');
  assert.ok(findingStands({ ...oneLastPage, tail: 16, look: 2 }, 100), 'the same result made by 1.9.10 stands (it is what the book comes to)');
  assert.ok(!findingStands({ ...oneLastPage, tail: 16 }, 100), 'made by 1.9.6: nothing matched to the pages before the section, made again once with the new look (1.9.10)');
  const mapped = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, 80 + (i % 20)]));
  assert.ok(findingStands({ ...positive, section: { from: 80, to: 100, how: 'word' }, kind: 'puzzle', numbering: 'badges', map: mapped }, 100) && findingStands({ ...positive, section: { from: 90, to: 100, how: 'chapter' }, kind: 'none', map: mapped }, 100), 'a good section, or one from a chapter, stays');
  assert.ok(!findingStands({ ...positive, section: { from: 80, to: 100, how: 'word' }, kind: 'puzzle', numbering: 'badges', map: { 3: 80 } }, 100), 'a finding from before 1.9.10 with a quarter of the pages before its section or fewer matched is made again once');
  assert.ok(findingStands({ ...positive, section: { from: 80, to: 100, how: 'word' }, kind: 'puzzle', numbering: 'badges', map: { 3: 80 }, look: 2 }, 100), 'one made with the new look stands');
});

test('the section start goes back from the last page that carries the word: a book that ends with advertisements still has its section found (1.9.6)', async () => {
  const words = page => (page >= 85 && page <= 90) ? 'SOLUTIONS level 3' : 'puzzle page ' + page;
  const texts = new Map(); for (let page = 100; page > 84; page--) texts.set(page, words(page));
  assert.equal(await sectionStart(texts, 100, async page => words(page)), 85, 'pages 91 to 100 are advertisements: the section is 85 to the end, not the last page alone');
  assert.equal(await sectionStart(new Map([[100, 'ads'], [99, 'ads']]), 100, async () => 'ads'), 100, 'no page with the word among those read: from the last page, as before');
  assert.equal(await sectionStart(new Map([[100, 'x'], [99, 'x'], [30, 'a stray answers page']]), 100, async () => 'x'), 100, 'a page with the word before the middle of the book is not a start');
  const full = new Map(); for (let page = 100; page > 84; page--) full.set(page, 'Answers'); assert.equal(await sectionStart(full, 100, async () => 'Answers'), 50, 'all the pages carry the word: back to the middle of the book at most');
});

// ---- 1.9.7: the book "The Amazing 1000 Puzzle Challenge" (328 pages, a scan with a text layer): "ANSWERS" runs at the top of the pages of the back, its outline says Answers from page 287 and Credits from page 326,
// and the puzzle pages before the answers say "SQUARE SOLUTION" and "ANSWER ON PAGE 314" in their titles, so the search going back from the last page does not stop at page 287.
const AMAZING = [{ label: 'Cover', page: 1 }, { label: 'Back Cover', page: 2 }, { label: 'Title', page: 5 }, { label: 'How to Solve Puzzles', page: 6 }, { label: 'Introduction', page: 7 }, { label: 'Puzzles', page: 9 }, { label: 'Answers', page: 287 }, { label: 'Credits', page: 326 }];

test('the last page of the back of the book that carries the word, among the texts read', () => {
  const texts = new Map([[328, ''], [327, ''], [326, 'PICTURE CREDITS'], [319, 'ANSWERS 317'], [318, '316 ANSWERS'], [200, 'a stray answer']]);
  assert.equal(lastWordPage(texts, 328), 319); assert.equal(lastWordPage(new Map([[328, 'x']]), 328), 0); assert.equal(lastWordPage(new Map([[30, 'solutions']]), 100), 0, 'not before the middle of the book'); assert.equal(lastWordPage(new Map(), 10), 0);
});

test('the section of a puzzle book found by the word starts at the book\'s own Answers chapter and ends before the next chapter (1.9.7)', () => {
  assert.deepEqual(answersChapter(AMAZING, 328, 319), { from: 287, to: 325, how: 'word' }, 'from the Answers chapter to the page before Credits');
  assert.deepEqual(answersChapter(AMAZING.slice(0, 7), 328, 319), { from: 287, to: 328, how: 'word' }, 'the last chapter: to the end of the book');
  assert.deepEqual(answersChapter([{ label: 'The Answers', page: 90 }, { title: 'Index', page: 98 }], 100, 95), { from: 90, to: 97, how: 'word' }, 'the title may be the name of the chapter');
  assert.deepEqual(answersChapter([{ label: 'Hints and Tips', page: 90 }], 100, 0), null, 'a name that is not a solutions heading');
  assert.deepEqual(answersChapter([{ label: 'Answers to Chapter 3', page: 90 }], 100, 95), { from: 90, to: 100, how: 'word' }, 'a heading the section rule accepts');
});

test('the Answers chapter is used only when it fits the pages that carry the word', () => {
  assert.equal(answersChapter([{ label: 'Puzzles', page: 3 }], 100, 95), null, 'no such chapter');
  assert.equal(answersChapter([{ label: 'Answers', page: 20 }, { label: 'Epilogue', page: 60 }], 100, 95), null, 'a chapter in the first half of the book is not the back');
  assert.equal(answersChapter([{ label: 'Answers', page: 90 }, { label: 'Index', page: 93 }], 100, 97), null, 'the chapter ends before the last page that carries the word');
  assert.equal(answersChapter([{ label: 'Answers', page: 99 }], 100, 95), null, 'the chapter begins after it');
  assert.equal(answersChapter([{ label: 'Answers', page: 100 }], 100, 0), null, 'a chapter on the very last page has no room');
  assert.equal(answersChapter([], 100, 95), null); assert.equal(answersChapter(null, 100, 95), null);
  assert.deepEqual(answersChapter([{ label: 'Answers', page: 90 }, { label: 'Credits', page: 90 }, { label: 'Index', page: 96 }], 100, 95), { from: 90, to: 95, how: 'word' }, 'a chapter that starts on the same page does not end it');
  assert.deepEqual(answersChapter([{ label: 'Answers', page: 90 }], 100, 0), { from: 90, to: 100, how: 'word' }, 'no page with the word known: the chapter stands');
});

test('the book: the word on its last pages finds the book, and the back-to-front search alone would have started at the puzzle pages, the chapter puts it right (1.9.7)', async () => {
  // page text as the text layer gives it: the answers carry the running head, the puzzle pages before them say SOLUTION in their titles, the pages of the credits and notes do not
  const text = page => page >= 287 && page <= 319 ? (page % 2 ? 'ANSWERS ' : '') + page + ' ' + (page % 2 ? '' : 'ANSWERS ') + 'puzzle answers' : page >= 255 && page <= 286 ? 'PUZZLES SQUARE SOLUTION ANSWER ON PAGE 314' : page === 313 || page === 315 ? '827 Mel Gibson' : 'nothing to say';
  const tail = tailPages(328); assert.equal(tail.length, 16); assert.equal(tail[0], 328); assert.equal(tail.at(-1), 313);
  const texts = new Map(tail.map(page => [page, text(page)]));
  assert.ok(isPuzzleBook(texts), 'two or more of the last 16 pages carry the word: 314 to 319');
  assert.equal(lastWordPage(texts, 328), 319);
  const walked = await sectionStart(texts, 328, async page => text(page));
  assert.ok(walked < 287, 'the search alone goes back into the puzzle pages (' + walked + ')');
  assert.deepEqual(answersChapter(AMAZING, 328, lastWordPage(texts, 328)), { from: 287, to: 325, how: 'word' });
});

// ---- 1.9.8: puzzles numbered beyond the pages. Real data of "The Amazing 1000 Puzzle Challenge" (328 pages): [value, x] of the whole numbers on answers pages 312 and 310 (four columns of entries, and on 312 a
// crossword's clue numbers 1-25 in two columns of their own), and the first lines of some puzzle pages.
const tokens = list => list.map(([value, x]) => ({ value, x }));
const PAGE_312 = tokens([[310, 8], [815, 351], [12, 463], [4, 437], [804, 32], [816, 351], [7, 521], [817, 351], [810, 191], [34, 191], [823, 511], [2, 191], [43, 252], [34, 303], [811, 191], [806, 31], [1, 33], [1, 121], [2, 120], [15, 32], [3, 120], [17, 31], [4, 120], [18, 31], [5, 120], [19, 31], [6, 120], [20, 31], [7, 120], [22, 31], [8, 120], [23, 31], [9, 120], [24, 31], [10, 120], [25, 31], [11, 120], [12, 120], [14, 120], [21, 120], [807, 31], [813, 191], [1, 300], [3, 250], [2, 208], [4, 230], [821, 351], [808, 31], [814, 190]]);
const PAGE_310 = tokens([[308, 13], [770, 516], [744, 37], [763, 356], [745, 37], [764, 356], [746, 37], [0, 146], [747, 37], [748, 37], [749, 36], [750, 36], [13, 37], [759, 195], [751, 36], [772, 516], [752, 36], [760, 195], [753, 36], [767, 355], [754, 36], [768, 355], [755, 36], [769, 355], [9, 355], [762, 195], [16, 196]]);
const heading = text => [{ words: text.split(' ').map(word => ({ text: word, box: { x0: 0, y0: 0, x1: 1, y1: 1 } })) }];

test('the whole numbers of a line\'s words, with where they stand; the entry numbers are the ones that share a place at the left of a column', () => {
  const lines = [{ words: [{ text: '744', box: { x0: 37 } }, { text: 'A', box: { x0: 60 } }, { text: '(3)', box: { x0: 80 } }, { text: '[36]', box: { x0: 90 } }, { text: '12.', box: { x0: 99 } }, { text: '9)', box: { x0: 110 } }, { text: '5x', box: { x0: 120 } }, { text: '12345', box: { x0: 140 } }, { text: '7%', box: { x0: 150 } }] }];
  assert.deepEqual(wholeNumbers(lines), [{ value: 744, x: 37 }, { value: 12, x: 99 }, { value: 9, x: 110 }], 'a number inside an answer, in brackets, is not an entry\'s');
  assert.deepEqual(wholeNumbers(null), []);
  const page = tokens([[308, 13], [744, 37], [745, 37], [746, 37], [9, 211], [747, 37], [43, 251], [748, 36]]);
  assert.deepEqual(entryNumbers(page), [744, 745, 746, 747, 748], 'a number inside an answer and the page\'s own number are not entries');
  assert.deepEqual(entryNumbers(tokens([[5, 10], [900, 80], [31, 140]])), [5, 900, 31], 'no place is shared: all of them');
  assert.deepEqual(entryNumbers([]), []);
});

test('the runs of numbers of one answers page: the entries\' own, a crossword\'s clue numbers beside them, the numbers inside the answers apart', () => {
  const runs = answerNumberRuns(answerNumbers([{ words: PAGE_312.map(token => ({ text: String(token.value), box: { x0: token.x } })) }]));
  assert.equal(runs.length, 2); const entries = runs.find(run => run.lo >= 800), clues = runs.find(run => run.hi < 30);
  assert.deepEqual(entries, { lo: 804, hi: 821, count: 12 });   // (823 stands alone at the right: no place shared, not an entry here)
   assert.ok(clues && clues.count >= 20, 'the clue numbers are the longer run on this page');
  assert.deepEqual(answerNumberRun([744, 745, 746, 747, 748, 749, 750, 13, 9]), { lo: 744, hi: 750, count: 7 }); assert.equal(answerNumberRun([5, 99, 300]), null, 'no run of four');
  assert.deepEqual(answerNumberRuns([1, 2, 3, 4, 40, 41, 42, 43, 44]), [{ lo: 1, hi: 4, count: 4 }, { lo: 40, hi: 44, count: 5 }], 'a gap of more than eight starts another run');
});

test('ONE answers page tells whether the numbers are puzzle numbers beyond the pages: a run ten or more above the highest page number of the book', () => {
  const runs312 = answerNumberRuns(entryNumbers(PAGE_312)), runs310 = answerNumberRuns(entryNumbers(PAGE_310));
  assert.ok(beyondPages(runs312, 328), 'page 312 of the 328 pages: 804 to 823 cannot be pages, though 1 to 25 on it could'); assert.ok(beyondPages(runs310, 326));
  assert.ok(!beyondPages(runs312, 800), 'in a book of 800 pages they could be pages'); assert.ok(beyondPages(runs312, 794) && !beyondPages(runs312, 795), 'ten or more above: 804 is 10 above 794');
  assert.ok(!beyondPages(answerNumberRuns([21, 22, 23, 24, 25]), 328), 'page numbers 21 to 25: pages'); assert.ok(!beyondPages(null, 328) && !beyondPages([], 328) && !beyondPages(answerNumberRuns([900, 901]), 328), 'a run of two is no run');
  assert.equal(samplePage({ from: 287, to: 328 }, 328), 312, 'the 16th before the last page'); assert.equal(samplePage({ from: 300, to: 310 }, 310), 301, 'kept inside the answers'); assert.equal(samplePage({ from: 20, to: 30 }, 30), 21);
});

test('the heading of a puzzle page, from the first lines: "PUZZLES 207-209", "PUZZLE 889", with the page number beside it or the title after it', () => {
  assert.deepEqual(headingRange([{ words: [{ text: '7' }] }, ...heading('PUZZLES 1-3'), ...heading('Wm DODGY DICE')]), { from: 1, to: 3 });
  assert.deepEqual(headingRange(heading('PUZZLES 207-209 65')), { from: 207, to: 209 }); assert.deepEqual(headingRange(heading('12 PUZZLES 19–20 we PHONE FRENZY')), { from: 19, to: 20 }, 'an en dash');
  assert.deepEqual(headingRange(heading('PUZZLE 889 257 ere PATTERN POSER')), { from: 889, to: 889 }, 'one puzzle'); assert.deepEqual(headingRange(heading('Problems 12-14')), { from: 12, to: 14 });
  assert.equal(headingRange(heading('12 PUZZLE 13 PUZZLE')), null, 'a row of badges names more than one number'); assert.deepEqual(headingRange(heading('PUZZLES 4-7 | PUZZLES 4-7')), { from: 4, to: 7 }, 'the same head twice is one'); assert.deepEqual(headingRange(heading('12 PUZZLES 19-20 we PHONE FRENZY')), { from: 19, to: 20 }, 'the number of the page before the head is not a badge');
  assert.equal(headingRange(heading('bie TILE TROUBLE ba NUMBER NONSENSE')), null); assert.equal(headingRange([]), null); assert.equal(headingRange(heading('PUZZLES 9-3')), null, 'backwards'); assert.equal(headingRange(heading('PUZZLES 1-999')), null, 'not a range of one page');
  assert.equal(headingRange([...heading('a'), ...heading('b'), ...heading('c'), ...heading('d'), ...heading('PUZZLES 5-7')]), null, 'only the first lines of the page');
});

test('the headings in order: one that does not follow is misread, a repeat is the same puzzle, the numbers a run of pages without a heading lacks are shared out among them', () => {
  const raw = [[2, null], [3, { from: 1, to: 3 }], [4, { from: 4, to: 7 }], [5, null], [6, { from: 12, to: 14 }], [7, { from: 90, to: 92 }], [8, { from: 15, to: 18 }], [9, { from: 18, to: 18 }], [10, null], [11, null], [12, { from: 25, to: 27 }], [13, null]].map(([page, h]) => ({ page, heading: h }));
  assert.deepEqual(orderedHeadings(raw), [
    { page: 3, from: 1, to: 3 }, { page: 4, from: 4, to: 7 }, { page: 5, from: 8, to: 11 }, { page: 6, from: 12, to: 14 }, { page: 8, from: 15, to: 18 }, { page: 9, from: 18, to: 18, same: true }, { page: 10, from: 19, to: 21 }, { page: 11, from: 22, to: 24 }, { page: 12, from: 25, to: 27 }], 'the stray 90-92 is left out; page 9 goes on with puzzle 18');
  assert.deepEqual(orderedHeadings([{ page: 1, heading: { from: 500, to: 502 } }, { page: 2, heading: { from: 1, to: 3 } }]), [{ page: 2, from: 1, to: 3 }], 'of two chains of one head the one that begins lowest: a stray 500 is no start');
  assert.deepEqual(orderedHeadings([{ page: 1, heading: { from: 1, to: 3 } }, { page: 2, heading: null }, { page: 3, heading: { from: 4, to: 6 } }]), [{ page: 1, from: 1, to: 3 }, { page: 3, from: 4, to: 6 }], 'a page between that lacks no number has none');
  assert.deepEqual(orderedHeadings([]), []); assert.deepEqual(orderedHeadings(null), []);
});

test('the numbers each answers page answers: the run that goes on from the page before; notes, credits and a crossword\'s clue numbers are let go; the numbers between two pages are shared at the middle', () => {
  const run = (lo, hi, step = 1) => { const out = []; for (let n = lo; n <= hi; n += step) out.push(n); return out; };
  const items = [
    { page: 287, numbers: [285, ...run(1, 34), 9, 12] }, { page: 288, numbers: [286, ...run(36, 60)] }, { page: 289, numbers: [4, 5, 6, 7, 8, 9] }, { page: 290, numbers: [...run(1, 25), ...run(63, 100)] },
    { page: 291, numbers: [...run(101, 125)] }, { page: 292, numbers: [3, 4, 5, 6, 33, 140, 143, 146] },
  ];
  assert.deepEqual(answerPageRanges(items), [{ page: 287, lo: 1, hi: 35 }, { page: 288, lo: 36, hi: 61 }, { page: 290, lo: 62, hi: 100 }, { page: 291, lo: 101, hi: 125 }], 'the credits (33, 140…) and the pages of a picture do not make a range; the numbers 61 and 62 between 60 and 63 are shared at the middle');
  assert.deepEqual(answerPageRanges([{ page: 1, numbers: [500, 501, 502, 503, 504] }]), [], 'the first page begins near 1: 500 is not a start');
  assert.deepEqual(answerPageRanges([]), []);
});

test('the answers by number: a puzzle number finds its answers page by the ranges, a puzzle page its first puzzle\'s; puzzle 209 of the book is on page 67 and its answer on page 293', () => {
  const ranges = [{ page: 287, lo: 1, hi: 36 }, { page: 293, lo: 205, hi: 236 }, { page: 312, lo: 804, hi: 824 }];
  const matched = matchByHeadings([{ page: 9, from: 1, to: 3 }, { page: 67, from: 207, to: 209 }, { page: 231, from: 802, to: 806 }], ranges);
  assert.equal(matched.size, 806); assert.equal(matched.solutions.length, 3 + 3 + 5);
  assert.deepEqual(matched.solutions.find(solution => solution.puzzle.number === 209), { puzzle: { page: 67, number: 209, group: 1 }, solution: { page: 293, text: '' }, name: 'Solution 209' });
  assert.deepEqual(matched.pages, { 9: 287, 67: 293, 231: 312 }, 'puzzle 802 lies below the range 804-824: it goes to that page, the nearest; a puzzle page maps to the page of its first puzzle');
  assert.deepEqual(matchByHeadings([], ranges), { solutions: [], pages: {}, size: 0 }); assert.deepEqual(matchByHeadings([{ page: 5, from: 1, to: 2 }], []).pages, {});
});

test('a finding that matched puzzle numbers by badges before 1.9.8 is matched again once; one made since stands (1.9.8)', () => {
  const old = { version: 1, puzzle: true, pages: 328, tail: 16, section: { from: 287, to: 328, how: 'word' }, kind: 'puzzle', groups: [92, 2, 10], solutions: [{}], map: { 3: 287 } };
  assert.ok(!findingStands(old, 328), 'the 1.9.7 result of that book: 260 solutions of 1000');
  const mapped = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i + 1, 287 + (i % 40)]));
  assert.ok(findingStands({ ...old, numbering: 'badges', map: mapped }, 328) && findingStands({ ...old, numbering: 'headings', map: mapped }, 328));
  assert.ok(findingStands({ ...old, kind: 'page', map: mapped }, 328), 'page numbers: not touched'); assert.ok(findingStands({ ...old, kind: 'none', map: mapped }, 328));
});

test('the heads in order are not turned away after a misread or a long stretch with none (1.9.8 review)', () => {
  const mk = (pages, head) => pages.map(page => ({ page, heading: head(page) }));
  // twelve pages without a head in the middle of a book (a chapter with another kind of head): the heads after them are still taken, the numbers they lack are shared out
  const raw = mk(Array.from({ length: 40 }, (_, i) => i + 1), page => page <= 10 ? { from: 1 + 4 * (page - 1), to: 4 * page } : page <= 22 ? null : { from: 1 + 4 * (page - 1), to: 4 * page });
  const out = orderedHeadings(raw); assert.equal(out.length, 40); assert.deepEqual(out[0], { page: 1, from: 1, to: 4 }); assert.deepEqual(out[11], { page: 12, from: 45, to: 48 }, 'the missing pages 11 to 22 have their own four each'); assert.deepEqual(out[39], { page: 40, from: 157, to: 160 });
  for (let i = 1; i < out.length; i++) assert.equal(out[i].from, out[i - 1].to + 1, 'page ' + out[i].page);
  // a head whose last number was misread upward (21-25 read as 21-35): cut below the next head
  const cut = orderedHeadings([{ page: 1, heading: { from: 16, to: 20 } }, { page: 2, heading: { from: 21, to: 35 } }, { page: 3, heading: { from: 26, to: 30 } }, { page: 4, heading: { from: 31, to: 33 } }]);
  assert.deepEqual(cut, [{ page: 1, from: 16, to: 20 }, { page: 2, from: 21, to: 25 }, { page: 3, from: 26, to: 30 }, { page: 4, from: 31, to: 33 }]);
  // one number misread low in the middle does not end the chain
  const low = orderedHeadings([{ page: 1, heading: { from: 1, to: 5 } }, { page: 2, heading: { from: 6, to: 10 } }, { page: 3, heading: { from: 2, to: 4 } }, { page: 4, heading: { from: 11, to: 15 } }]);
  assert.deepEqual(low.map(entry => entry.page), [1, 2, 4]);
});

test('the puzzles of a page: the answers page that holds most of their answers; a page that goes on has the same; the solutions are named by the puzzle\'s number (1.9.8 review)', () => {
  const ranges = [{ page: 100, lo: 1, hi: 206 }, { page: 101, lo: 207, hi: 400 }];
  const matched = matchByHeadings([{ page: 5, from: 205, to: 209 }, { page: 6, from: 209, to: 209, same: true }, { page: 7, from: 205, to: 207 }, { page: 8, from: 206, to: 207 }], ranges);
  assert.equal(matched.pages[5], 101, '207, 208, 209 are on 101: more than 205 and 206 on 100'); assert.equal(matched.pages[6], 101, 'the page that goes on with 209'); assert.equal(matched.pages[7], 100, 'two of three on 100'); assert.equal(matched.pages[8], 100, 'one each: the first puzzle\'s page');
  assert.equal(matched.solutions.length, 5 + 3 + 2); assert.ok(matched.solutions.every(solution => solution.name === 'Solution ' + solution.puzzle.number)); assert.equal(matched.size, 209);
});

test('the pointers a puzzle page prints ("SOLUTION ON PAGE 291") name the answers page; used when they bear out the numbers, refused when they do not (1.9.8 review)', () => {
  assert.deepEqual(solutionPointers(heading('LO)RUuETe} ON PAGE 285 Can you wheel? ON PAGE286 turn on page 12')), [285, 286, 12], 'the word SOLUTION may be unreadable; the number may touch the word'); assert.deepEqual(solutionPointers(heading('nothing to see on this page')), []); assert.deepEqual(solutionPointers(null), []);
  const labels = new Map([['285', 287], ['286', 288], ['287', 289]]);
  assert.deepEqual(pointedPages({ 9: [285, 285, 12], 10: [999], 11: [286, 285] }, labels), { 9: [287, 287], 11: [288, 287] }, 'a number that is no answers page\'s is let go');
  const pages = { 10: 287, 11: 287, 12: 288, 13: 288, 14: 289, 15: 289 }, pointed = { 10: [287], 11: [287], 12: [288], 13: [288], 14: [290, 289], 15: [289] };
  assert.deepEqual(refineWithPointers(pages, pointed, 6), { ...pages, 14: 289 }, 'applied; among equals the lowest page');
  assert.deepEqual(refineWithPointers(pages, { ...pointed, 14: [290] }, 6), { ...pages, 14: 290 }, 'a page one off is taken from the pointers');
  assert.equal(refineWithPointers(pages, { 10: [288], 11: [288], 12: [289], 13: [289], 14: [290], 15: [290] }, 6), pages, 'all one page off: the page numbers were not known; refused');
  assert.equal(refineWithPointers(pages, { 10: [287], 11: [287] }, 6), pages, 'fewer than three pages have them'); assert.equal(refineWithPointers(pages, { 10: [287], 11: [287], 12: [288] }, 20), pages, 'under a third of the headed pages');
  assert.equal(refineWithPointers(pages, { 10: [287], 11: [287], 12: [291] , 13: [288], 14: [289], 15: [289] }, 6), pages, 'one in six far from the numbers: refused');
  assert.equal(refineWithPointers(pages, {}, 6), pages); assert.equal(refineWithPointers(pages, null, 6), pages);
});
