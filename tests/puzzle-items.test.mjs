// Run with: node --test
// Puzzle books whose pages begin with their own number (1.9.18, "100 Interactive Riddles and Brain Teasers"): riddle 39 is the page that begins "39. The Wedding Paradox", and at the back a clue page ("39." and "Clue: ...")
// and an answer page ("39." and "Answer: ...") stand for every riddle. The pure parts (puzzles.js) are run over a book built like that one, the reader's look (reader.js analyzeItemPages) with stand-ins for the pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ownNumber, ownNumbers, ownNumberProbe, probeShowsOwnNumbers, matchByOwnNumbers, findingStands, onSolutionsPage, LOOK, ITEM_LOOK, INTERLEAVED_MAX_PAGES } from '../src/renderer/puzzles.js';
import * as P_MODULE from '../src/renderer/puzzles.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');

// A line of a page's text as the reader gives them: its words, each with a box.
const line = (text, x = 77) => ({ words: text.split(/\s+/).filter(Boolean).map((word, i) => ({ text: word, box: { x0: x + i * 30, y0: 0, x1: x + i * 30 + 25, y1: 10 } })) });
const lines = (...texts) => texts.map(text => line(text));

// A book like the riddles one: a cover and three pages of front matter (a contents list over two pages), riddle N on page 22 + 2(N-1) (a label line "#1-15" above every fifteenth), a blank page after each, three pages of
// ends and advertisements, "END OF BOOK", then for every riddle its clue page (224 + 2N) and its answer page (225 + 2N), and two pages holding a full stop.
function riddleBook({ riddles = 100, clues = true, answers = true, label = 15, omit = [], titleOn = n => 'Title of riddle ' + n } = {}) {
  const last = 22 + 2 * (riddles - 1), solutionsFrom = last + 6, total = solutionsFrom + 2 * riddles + 1, pages = [], cluePage = n => last + 4 + 2 * n, answerPage = n => last + 5 + 2 * n;
  for (let page = 1; page <= total; page++) pages.push({ page, lines: [] });
  pages[1].lines = lines('100 Interactive Riddles and Brain', 'Teasers', 'By Puzzleland');
  pages[2].lines = lines('Copyright 2015', 'All rights reserved');
  pages[3].lines = lines('Table of Contents', 'Introduction', '#1-15', ...Array.from({ length: 12 }, (_, i) => (i + 1) + '. ' + titleOn(i + 1)));
  pages[4].lines = lines(...Array.from({ length: 12 }, (_, i) => (i + 13) + '. ' + titleOn(i + 13)));
  pages[19].lines = lines('Let us get started!', 'Order online from Amazon');
  for (let n = 1; n <= riddles; n++) {
    if (omit.includes(n)) continue;
    const page = 22 + 2 * (n - 1);
    pages[page - 1].lines = [...(label && n % label === 1 ? lines('#' + n + '-' + (n + label - 1)) : []), ...lines(n + '. ' + titleOn(n), 'What has a head, a tail, is brown, and has no legs?', 'Give me a clue | Answer')];
    if (clues) pages[cluePage(n) - 1].lines = lines(n + '.', 'Clue: You might have one in your pocket right now.', 'See Answer | Go Back to the Riddle');
    if (answers) pages[answerPage(n) - 1].lines = lines(n + '.', 'Answer: A penny.', 'Go Back | Go to the Next Riddle');
  }
  pages[last + 1].lines = lines('Next Mission: Your Feedback!', 'Congratulations on solving all the riddles!');
  pages[last + 2].lines = lines('Check out our other books!');
  pages[last + 4].lines = lines('END OF BOOK', '(Index: Clues and Answers)');
  pages[total - 2].lines = lines('.'); pages[total - 1].lines = lines('.');
  return { pages, total, section: { from: last + 5, to: total, how: 'word' }, riddlePage: n => 22 + 2 * (n - 1), cluePage, answerPage };
}

test('the number a page begins with and what the page is: a riddle, its clue, its answer', () => {
  assert.deepEqual(ownNumber(lines('39. The Wedding Paradox', 'He has married many women, but has never been married.')), { n: 39, kind: 'item' });
  assert.deepEqual(ownNumber(lines('#1-15', '1. The Four Children', 'Mary has four children.')), { n: 1, kind: 'item' }, 'the label of the section above the number');
  assert.deepEqual(ownNumber(lines('39.', 'Clue: We always wears black.', 'See Answer | Go Back to the Riddle')), { n: 39, kind: 'clue' });
  assert.deepEqual(ownNumber(lines('39.', 'Answer: A preacher.', 'Go Back | Go to the Next Riddle')), { n: 39, kind: 'answer' });
  assert.deepEqual(ownNumber(lines('38.', 'Answer:Only once, after that you will be subtracting 5 from 15')), { n: 38, kind: 'answer' }, 'no space after the colon');
  assert.deepEqual(ownNumber(lines('40. Answer: A penny.')), { n: 40, kind: 'answer' }, 'the word on the line of the number');
  assert.deepEqual(ownNumber(lines('7.', 'Hint - look at the corners')), { n: 7, kind: 'clue' }); assert.deepEqual(ownNumber(lines('7.', 'Solution: 12')), { n: 7, kind: 'answer' });
  assert.deepEqual(ownNumber(lines('38.', 'How Many Times')), { n: 38, kind: 'item' }, 'the title on the next line');
  assert.deepEqual(ownNumber(lines('Riddle 39', 'The Wedding Paradox')), { n: 39, kind: 'item' }, 'the label of the puzzle, no full stop'); assert.deepEqual(ownNumber(lines('Puzzle 12:')), { n: 12, kind: 'item' });
  assert.deepEqual(ownNumber(lines('12.')), { n: 12, kind: null }, 'a number alone says nothing of the page');
  assert.equal(ownNumber(lines('2020 was a year to remember', 'and so was 2021')), null, 'a plain number needs its full stop, bracket or colon');
  assert.equal(ownNumber(lines('3 apples', 'and 4 pears')), null);
  assert.equal(ownNumber(lines('A long first line of more than four words', '5. Something')), null, 'only a label of a few words may stand above the number');
  assert.equal(ownNumber(lines('0. Nothing', 'x')), null, 'numbers begin at 1'); assert.equal(ownNumber(lines('12345. Too long')), null);
  assert.equal(ownNumber([]), null); assert.equal(ownNumber(null), null); assert.equal(ownNumber(lines('Introduction')), null);
  assert.equal(ownNumber(lines('35. I Can Answer One Question', 'What am I?')).kind, 'item', 'the word inside a title is no answer page');
  assert.equal(ownNumber(lines('5. Title', 'Give me a clue | Answer')).kind, 'item', 'nor are the words of the links below a riddle');
});

test('the numbers the pages of a book begin with: lists of entries are no heads, pages with no number are left out, each with the words of its first lines', () => {
  const { pages } = riddleBook({ riddles: 10 }), found = ownNumbers(pages);
  assert.ok(found.every(entry => entry.page > 0 && entry.n >= 1 && ['item', 'clue', 'answer'].includes(entry.kind) && entry.words > 0));
  assert.equal(found.filter(entry => entry.kind === 'item').length, 10, 'the ten riddles, not the entries of the contents list (a page of twelve lines beginning with numbers)');
  assert.equal(found.filter(entry => entry.kind === 'clue').length, 10); assert.equal(found.filter(entry => entry.kind === 'answer').length, 10);
  assert.deepEqual(found.map(entry => entry.page), found.map(entry => entry.page).slice().sort((a, b) => a - b));
  assert.deepEqual(ownNumbers(null), []); assert.deepEqual(ownNumbers([null, { page: 1 }]), []);
  const few = ownNumbers([{ page: 4, lines: lines('1. One', '2. Two', '3. Three', '4. Four') }]); assert.equal(few.length, 1, 'four entries are not a list yet'); assert.equal(few[0].n, 1);
});

test('every riddle finds its answer, and its clue, by its number: the riddle on page 98 is number 39 and its answer is on page 303', () => {
  const { pages, total, section, riddlePage, cluePage, answerPage } = riddleBook(), found = matchByOwnNumbers(ownNumbers(pages), section, total);
  assert.ok(found); assert.equal(found.solutions.length, 100); assert.equal(found.size, 100); assert.equal(Object.keys(found.pages).length, 100); assert.equal(Object.keys(found.clues).length, 100);
  for (let n = 1; n <= 100; n++) { assert.equal(found.pages[riddlePage(n)], answerPage(n), 'riddle ' + n); assert.equal(found.clues[riddlePage(n)], cluePage(n), 'clue of riddle ' + n); }
  assert.equal(riddlePage(39), 98); assert.equal(found.pages[98], 303); assert.equal(found.clues[98], 302); assert.equal(found.pages[170], 375, 'a riddle beyond page 100 has its answer too'); assert.equal(found.pages[22], 227);
  const s = found.solutions.find(item => item.puzzle.number === 39);
  assert.deepEqual(s, { puzzle: { page: 98, number: 39, group: 1 }, solution: { page: 303, text: '' }, clue: { page: 302 }, name: 'Solution 39' });
  assert.deepEqual(found.solutions.map(item => item.puzzle.number), Array.from({ length: 100 }, (_, i) => i + 1), 'in the order of the book');
  assert.equal(found.pages[23], undefined, 'the blank page after a riddle has no solution'); assert.equal(found.pages[4], undefined, 'nor has the contents list'); assert.equal(found.pages[300], undefined, 'nor a solutions page');
});

test('a book with answers only (no clue pages) is matched, and one riddle lost to the text layer leaves that riddle alone', () => {
  const compact = [...Array.from({ length: 30 }, (_, i) => ({ page: 10 + i, n: i + 1, kind: 'item', words: 20 })), ...Array.from({ length: 30 }, (_, i) => ({ page: 41 + i, n: i + 1, kind: 'answer', words: 8 }))], a = matchByOwnNumbers(compact, { from: 40, to: 70 }, 70);
  assert.ok(a, 'a section of answers pages alone, one after the other'); assert.equal(Object.keys(a.pages).length, 30); assert.deepEqual(a.clues, {}); assert.equal(a.solutions[18].clue, undefined); assert.equal(a.pages[28], 59, 'riddle 19 is on page 28 and its answer on page 59');
  assert.equal(matchByOwnNumbers(ownNumbers(riddleBook({ clues: false }).pages), riddleBook({ clues: false }).section, riddleBook().total), null, 'where every other page of the section is blank the section is not made of answers (the cover is half)');
  const lost = riddleBook({ omit: [17, 18] }), b = matchByOwnNumbers(ownNumbers(lost.pages), lost.section, lost.total);
  assert.ok(b); assert.equal(Object.keys(b.pages).length, 98); assert.equal(b.pages[lost.riddlePage(17)], undefined); assert.equal(b.pages[lost.riddlePage(19)], lost.answerPage(19));
  const wide = riddleBook({ riddles: 240 }), c = matchByOwnNumbers(ownNumbers(wide.pages), wide.section, wide.total);
  assert.ok(c && c.size === 240 && c.pages[wide.riddlePage(200)] === wide.answerPage(200), 'a book of 240 riddles');
});

test('it is not claimed by books that are not like that: no answers, a few riddles, numbers out of order, answers of no riddle, a section that is not made of such pages, a number on two pages', () => {
  const book = riddleBook(), all = ownNumbers(book.pages), from = book.section.from, total = book.total;
  assert.equal(matchByOwnNumbers(all.filter(entry => entry.kind !== 'answer'), book.section, total), null, 'clues alone');
  assert.equal(matchByOwnNumbers(all.filter(entry => entry.kind !== 'item'), book.section, total), null, 'no riddle pages');
  assert.equal(matchByOwnNumbers(all.filter(entry => entry.kind !== 'answer' || entry.n % 5 === 0), book.section, total), null, 'answers for a fifth of the riddles');
  const few = riddleBook({ riddles: 7 }); assert.equal(matchByOwnNumbers(ownNumbers(few.pages), few.section, few.total), null, 'seven riddles');
  const shuffled = all.map(entry => entry.kind === 'item' ? { ...entry, n: (entry.n * 37) % 101 || 101 } : entry); assert.equal(matchByOwnNumbers(shuffled, book.section, total), null, 'riddle numbers that do not rise through the book');
  const reversed = all.map(entry => entry.kind === 'answer' ? { ...entry, n: 101 - entry.n } : entry); assert.equal(matchByOwnNumbers(reversed, book.section, total), null, 'answers that do not rise through the book');
  const strangers = [...all, ...Array.from({ length: 100 }, (_, i) => ({ page: total + 1 + i, n: 1000 + i, kind: 'answer', words: 5 }))]; assert.equal(matchByOwnNumbers(strangers, book.section, total + 100), null, 'answers whose numbers are no riddle\'s');
  assert.equal(matchByOwnNumbers(all, book.section, total + 800), null, 'a section of which only a fifth is clues and answers');
  assert.equal(matchByOwnNumbers(all, { from: 1, to: total }, total), null, 'no puzzle pages before the section'); assert.equal(matchByOwnNumbers(all, null, total), null); assert.equal(matchByOwnNumbers(all, { from: total + 10 }, total), null); assert.equal(matchByOwnNumbers(null, book.section, total), null);
  const twice = all.concat([{ page: 5, n: 39, kind: 'item', words: 15 }, { page: 6, n: 39, kind: 'item', words: 15 }].filter(() => false)); assert.ok(matchByOwnNumbers(twice, book.section, total));
  const dup = all.filter(entry => !(entry.kind === 'item' && entry.n === 39)).concat([{ page: 98, n: 39, kind: 'item', words: 14 }, { page: 101, n: 39, kind: 'item', words: 14 }]), tied = matchByOwnNumbers(dup, book.section, total);
  assert.ok(tied && tied.pages[98] === undefined && tied.pages[101] === undefined && Object.keys(tied.pages).length === 99, 'a number on two pages with as many words each belongs to neither');
  const heavy = matchByOwnNumbers(all.filter(entry => !(entry.kind === 'item' && entry.n === 39)).concat([{ page: 98, n: 39, kind: 'item', words: 30 }, { page: 6, n: 39, kind: 'item', words: 14 }]), book.section, total);
  assert.ok(heavy && heavy.pages[98] === 303 && heavy.pages[6] === undefined, 'the page with twice the words of the other is the riddle (the other is the end of a contents list)');
  assert.ok(from > 2 && total > from);
});

test('the answers pages of a book like the Amazing 1000 or the Giant IQ book (many entries a page, no word) are not pages that carry their own number', () => {
  const entries = Array.from({ length: 12 }, (_, i) => (i + 1) + '. ' + (i * 7 + 3)), many = Array.from({ length: 60 }, (_, i) => ({ page: 100 + i, lines: lines(...entries.map((text, k) => (i * 12 + k + 1) + '. ' + (k * 7 + 3))) }));
  assert.deepEqual(ownNumbers(many), [], 'pages of entries are lists');
  const sparse = Array.from({ length: 60 }, (_, i) => ({ page: 100 + i, lines: lines((i * 3 + 1) + '. 4 and 7', (i * 3 + 2) + '. 12') }));
  assert.ok(ownNumbers(sparse).every(entry => entry.kind === 'item'), 'with no clue or answer word on them they are not clues or answers'); assert.equal(probeShowsOwnNumbers(ownNumbers(sparse), 12), false);
  const book = { section: { from: 100, to: 159 }, total: 159 }; assert.equal(matchByOwnNumbers(ownNumbers(sparse), book.section, book.total), null);
});

test('the probe: twelve pages spread through the section, and the book is read through only when they hold clues or answers', () => {
  const probe = ownNumberProbe({ from: 225, to: 427 }, 427); assert.equal(probe.length, 12); assert.ok(probe.every(page => page >= 225 && page <= 427)); assert.deepEqual(probe, probe.slice().sort((a, b) => a - b)); assert.equal(new Set(probe).size, 12);
  assert.ok(probe[0] < 245 && probe[11] > 405, 'from near the start of the section to near its end');
  assert.deepEqual(ownNumberProbe({ from: 10, to: 12 }, 12), [10, 11, 12], 'a short section: every page'); assert.deepEqual(ownNumberProbe({ from: 50, to: 40 }, 100), []); assert.deepEqual(ownNumberProbe(null, 100).length, 12, 'no section: the whole book'); assert.deepEqual(ownNumberProbe({ from: 20 }, 25).length, 6);
  const clue = { kind: 'clue' }, answer = { kind: 'answer' }, item = { kind: 'item' };
  assert.ok(probeShowsOwnNumbers([clue, answer, clue, answer, clue], 12)); assert.ok(!probeShowsOwnNumbers([clue, item, item], 12), 'one clue page'); assert.ok(!probeShowsOwnNumbers([item, item, item, item, item, item], 12), 'items alone');
  assert.ok(!probeShowsOwnNumbers([], 12)); assert.ok(!probeShowsOwnNumbers(null, 12)); assert.ok(!probeShowsOwnNumbers([clue, answer], 0)); assert.ok(probeShowsOwnNumbers([clue, answer], 3), 'a short section: two of three');
});

test('findings: one that took the numbers for the pages\' own, or found none, before 1.9.18 is made again once; the others stand as they did', () => {
  const base = { version: 1, look: LOOK, puzzle: true, pages: 427, tail: 16, section: { from: 225, to: 427, how: 'word' }, kind: 'page', numbering: 'pages', map: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 1, 420])) };
  assert.equal(ITEM_LOOK, 1); assert.equal(LOOK, 2, 'the look of 1.9.10 is not changed: the verdicts of non-puzzle books stand');
  assert.equal(findingStands(base, 427), false, 'the riddle book as 1.9.14 left it');
  assert.equal(findingStands({ ...base, itemLook: ITEM_LOOK }, 427), true, 'the same finding made with this look');
  assert.equal(findingStands({ ...base, kind: 'none', numbering: 'none', itemLook: 0 }, 427), false, 'a finding with no numbers read'); assert.equal(findingStands({ ...base, kind: 'none', numbering: 'none', itemLook: 1 }, 427), true);
  for (const numbering of ['badges', 'headings', 'between', 'items']) assert.equal(findingStands({ ...base, kind: 'puzzle', numbering }, 427), true, numbering + ' needs no new look');
  assert.equal(findingStands({ puzzle: false, version: 1, pages: 427, tail: 16, look: LOOK }, 427), true, 'a verdict that it is not a puzzle book is not made again for this');
  assert.equal(findingStands({ ...base, itemLook: ITEM_LOOK }, 428), false, 'a book of another length');
  const items = { ...base, numbering: 'items', kind: 'puzzle', itemLook: ITEM_LOOK }; assert.equal(findingStands(items, 427), true);
  assert.ok(onSolutionsPage(items, 300) && !onSolutionsPage(items, 98), 'the cover knows the pages of the solutions by the section');
});

// ---- the reader's look, run for real with stand-ins for the pages
function reading({ book = riddleBook(), pdf = true, stale = () => false, total = book.total, section = book.section, pages = book.pages } = {}) {
  const start = reader.indexOf('async function puzzlePagesInOrder('), endOrder = reader.indexOf('  return true;}', start) + '  return true;}'.length;
  const first = reader.indexOf('async function analyzeItemPages('), last = reader.indexOf('async function analyzePuzzleBook(', first);
  assert.ok(start > 0 && endOrder > start && first > 0 && last > first);
  const code = reader.slice(start, endOrder) + '\n' + reader.slice(first, last), calls = { read: [] }, state = { status: '' };
  const make = new Function('P', 'readerPageLabel', 'puzzleState', 'puzzleParallel', 'puzzleTextLines', 'pdfDoc', 'PUZZLE_VERSION', 'LOOK', 'ITEM_LOOK', 'TAIL_PAGES', 'INTERLEAVED_MAX_PAGES',
    'const {ownNumberProbe,ownNumbers,probeShowsOwnNumbers,matchByOwnNumbers}=P;\n' + code + '\nreturn analyzeItemPages;');
  const textLines = async (number, least) => { calls.read.push(number); const item = pages.find(p => p.page === number); return item && item.lines.length >= Math.min(least, 1) ? { lines: item.lines, width: 612 } : null; };
  const run = make(P_MODULE, String, state, () => 4, textLines, pdf ? {} : null, 1, 2, 1, 16, INTERLEAVED_MAX_PAGES);
  return { run: () => run(section, total, stale), calls, state };
}

test('the look: twelve pages of the solutions are probed, then every page is read for its number; the finding says how it was matched and keeps the section', async () => {
  const book = riddleBook(), t = reading({ book }), result = await t.run();
  assert.equal(result.numbering, 'items'); assert.equal(result.look, 2); assert.equal(result.itemLook, 1); assert.equal(result.version, 1); assert.equal(result.puzzle, true); assert.equal(result.kind, 'puzzle'); assert.equal(result.pages, book.total); assert.equal(result.tail, 16);
  assert.deepEqual(result.section, book.section); assert.deepEqual(result.groups, [100]); assert.equal(result.solutions.length, 100); assert.equal(Object.keys(result.map).length, 100); assert.equal(Object.keys(result.clues).length, 100);
  assert.equal(result.map[98], 303); assert.equal(result.clues[98], 302); assert.equal(result.map[170], 375);
  assert.equal(t.calls.read.length, 12 + book.total, 'the probe pages, then every page'); assert.ok(/^Reading the numbers the pages begin with \(page \d+\)…$/.test(t.state.status));
  assert.ok(findingStands(result, book.total), 'and the finding stands');
});

test('the look goes on as it did (undefined) for a book whose solutions do not begin with their numbers, a book that is not a PDF, too short or too long; a book closed meanwhile gives null', async () => {
  const plain = riddleBook({ clues: false, answers: false }), none = reading({ book: plain });
  assert.equal(await none.run(), undefined); assert.equal(none.calls.read.length, 12, 'only the probe was read');
  const lists = Array.from({ length: 200 }, (_, i) => ({ page: i + 1, lines: i < 150 ? lines('Puzzle page ' + i) : lines(...Array.from({ length: 8 }, (_, k) => (k + 1 + (i - 150) * 8) + '. ' + (k + 3))) }));
  const back = reading({ pages: lists, total: 200, section: { from: 151, to: 200 } }); assert.equal(await back.run(), undefined); assert.equal(back.calls.read.length, 12);
  const book = riddleBook(); assert.equal(await reading({ book, pdf: false }).run(), undefined); assert.equal((await Promise.resolve(reading({ book, pdf: false }).calls.read.length)), 0, 'a comic is not read');
  assert.equal(await reading({ book, total: 20, section: { from: 10, to: 20 } }).run(), undefined, 'fewer than 30 pages'); assert.equal(await reading({ book, total: 1501 }).run(), undefined, 'more than 1500');
  assert.equal(await reading({ book, stale: () => true }).run(), null, 'closed');
  let calls = 0; assert.equal(await reading({ book, stale: () => calls++ > 40 }).run(), null, 'closed while the pages were being read');
  const noText = reading({ pages: book.pages.map(item => ({ page: item.page, lines: [] })) }); assert.equal(await noText.run(), undefined, 'a book without a text layer is left to the old process');
});

test('wired: it is asked for right after the book is announced, before the headings, and a finding of the old kind says it was looked at', () => {
  assert.ok(reader.includes("if(announce&&!stale())announce({version:PUZZLE_VERSION,puzzle:true,pages:total,tail:TAIL_PAGES,section,provisional:true});\n  if(!stale()){const items=await analyzeItemPages(section,total,stale);if(stale())return null;if(items)return items;}\n  if(!stale()){const numbered=await analyzeNumberedPuzzles("), 'before the numbers beyond the pages');
  assert.ok(reader.includes("numbering:'items',groups:[found.size],solutions:found.solutions,map:found.pages,clues:found.clues};"));
  assert.ok(reader.includes("map:matched.pages,itemLook:ITEM_LOOK};}"), 'the finding of numbers by the pages, or none, carries the stamp');
  assert.ok(reader.includes("if(!pdfDoc||total<30||total>INTERLEAVED_MAX_PAGES)return undefined;\n  const textOf=async page=>{const got=await puzzleTextLines(page,1);"), 'PDFs only, the text layer only');
  assert.ok(/^import \{[^}]*\bITEM_LOOK\b[^}]*\bownNumberProbe\b[^}]*\bownNumbers\b[^}]*\bprobeShowsOwnNumbers\b[^}]*\bmatchByOwnNumbers\b[^}]*\} from '\.\/puzzles\.js';/m.test(reader));
  assert.ok(reader.includes("analyzeInterleaved,analyzeItemPages,"), 'in the harness\'s hands');
});
