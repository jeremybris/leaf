// Run with: node --test
// Opening a puzzle book in the Puzzle Book orientation (1.9.14): the finding kept for the book is read before the first spread is drawn, so the page with the solution is known - and drawn beside the page in
// one pass - and "No page with the solution of this page was found." is never said while the finding is still on its way; the spread is drawn again only when what it says has changed; the pages with the
// solutions of the next puzzle pages are drawn ahead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PUZZLE_VERSION, LOOK, TAIL_PAGES, findingStands, onSolutionsPage } from '../src/renderer/puzzles.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const line = start => { const found = reader.split('\n').find(text => text.startsWith(start)); assert.ok(found, 'line: ' + start); return found; };
const block = (start, end) => { const a = reader.indexOf(start); assert.ok(a >= 0, 'start: ' + start); const b = reader.indexOf(end, a); assert.ok(b > a, 'end: ' + end); return reader.slice(a, b); };

const standing = (pages = 60, map = { 5: 40, 6: 41 }) => ({ version: PUZZLE_VERSION, look: LOOK, puzzle: true, pages, tail: TAIL_PAGES, section: { from: 38, to: pages, how: 'word' }, kind: 'puzzle', numbering: 'badges', groups: [30], solutions: [], map });
function harness(over = {}) {
  const code = block('function puzzlePlanFor(page){', 'function puzzleSpreadPlan(page)') + '\n' + block('function puzzleSpreadPlan(page){', '// The spread dressed for a Puzzle Book') + '\n' + block('async function primePuzzleState(', '// Whether what the right-hand side') + '\n' + line('function puzzlePlanChanged(before){');
  const make = new Function('state', 'findingStands', 'onSolutionsPage', 'readerGeneration', code + `
    return { plan: puzzleSpreadPlan, planFor: puzzlePlanFor, changed: puzzlePlanChanged, prime: primePuzzleState, state: () => puzzleState, setGeneration: value => { readerGeneration = value; } };`);
  const puzzleState = { checking: null, result: null, map: {}, status: '', revealed: false, shownFor: 0, looked: false, drawn: null, primed: false, ...over.puzzleState };
  const env = { puzzleState, pdfDoc: over.pdfDoc === undefined ? { numPages: 60 } : over.pdfDoc, pdfPage: over.pdfPage ?? 5, comicPages: over.comicPages || [], comicIndex: over.comicIndex ?? 0, synced: 0 };
  // the names the real functions use from the reader
  const wrapped = new Function('env', 'findingStands', 'onSolutionsPage', 'generation', `
    let { puzzleState, pdfDoc, pdfPage, comicPages, comicIndex } = env; let readerGeneration = generation; const syncPuzzleOption = () => { env.synced++; };
    ${code}
    return { plan: puzzleSpreadPlan, planFor: puzzlePlanFor, changed: puzzlePlanChanged, prime: primePuzzleState, state: () => puzzleState, setPage: value => { pdfPage = value; }, setGeneration: value => { readerGeneration = value; } };`)(env, findingStands, onSolutionsPage, 1);
  return { ...wrapped, env };
}

test('the right-hand side says "No page with the solution" only once the book has been looked at; before, it says it is looking', () => {
  const t = harness();
  assert.equal(t.planFor(5).note, 'Looking for the page with the solution…', 'the finding has not come yet');
  assert.equal(t.plan(5).note, 'Looking for the page with the solution…'); assert.equal(t.plan(5).solution, 0);
  t.state().looked = true; assert.equal(t.planFor(5).note, 'No page with the solution of this page was found.', 'looked at, and there is none');
  t.state().map = { 5: 40 }; assert.deepEqual(t.planFor(5), { solution: 40, note: '' });
  t.state().result = { puzzle: true, section: { from: 38 } }; assert.equal(t.planFor(39).note, 'This is a page of the solutions.');
  t.state().result = { puzzle: false }; assert.equal(t.planFor(7).note, 'This book was not found to be a puzzle book: no solutions were found at its back.');
  t.state().checking = Promise.resolve(); t.state().status = 'Reading the solutions…'; assert.equal(t.planFor(7).note, 'Reading the solutions…', 'while it is being worked out, what is being done');
  t.state().status = ''; assert.equal(t.planFor(7).note, 'Looking for the page with the solution…');
});

test('the plan of a spread is remembered when it is drawn, and a finding that changes nothing on the screen draws nothing again', () => {
  const t = harness({ puzzleState: { looked: true, map: { 5: 40 } } });
  assert.equal(t.changed(null), true, 'no spread yet'); const drawn = { ...t.plan(5) }; delete drawn.revealed; assert.deepEqual(t.state().drawn, { page: 5, solution: 40, note: '' });
  assert.equal(t.changed(t.state().drawn), false, 'the same solution and the same words: no redraw');
  t.state().map = { 5: 40, 9: 44 }; assert.equal(t.changed(t.state().drawn), false, 'a solution for another page does not change this one');
  t.state().map = { 5: 41 }; assert.equal(t.changed(t.state().drawn), true, 'another solution for this page');
  t.state().map = {}; assert.equal(t.changed(t.state().drawn), true, 'the solution is gone: the note says so');
  t.setPage(6); assert.equal(t.changed({ page: 5, solution: 0, note: '' }), true, 'another page is on the screen');
  const early = harness({ puzzleState: { map: {} } }); early.plan(5); early.state().looked = true; assert.equal(early.changed(early.state().drawn), true, '"Looking" became "No page": said');
  const comic = harness({ pdfDoc: null, comicPages: [{}, {}, {}], comicIndex: 4, puzzleState: { looked: true, map: { 5: 40 } } }); comic.plan(5); assert.equal(comic.changed(comic.state().drawn), false, 'a comic: its own page number');
  t.state().revealed = true; assert.equal(t.plan(5).revealed, true); t.plan(6); assert.equal(t.state().revealed, false, 'the cover is down again on another page');
});

test('the finding kept for the book is applied before the first spread: only one that stands, of this book, for a puzzle book; nothing otherwise', async () => {
  const t = harness(); await t.prime(Promise.resolve(standing()), 1);
  assert.equal(t.state().looked, true); assert.equal(t.state().primed, true); assert.deepEqual(t.state().map, { 5: 40, 6: 41 }); assert.equal(t.state().result.puzzle, true); assert.equal(t.env.synced, 1, 'the orientation list follows');
  assert.equal(t.planFor(5).solution, 40, 'the first spread knows its solution');
  const refused = async (value, why, gen = 1) => { const u = harness(); await u.prime(value === undefined ? undefined : Promise.resolve(value), gen); assert.equal(u.state().looked, false, why); assert.deepEqual(u.state().map, {}, why); assert.equal(u.state().result, null, why); };
  await refused(undefined, 'nothing read'); await refused(null, 'nothing kept'); await refused({ ...standing(), partial: true }, 'a half-done finding');
  await refused({ ...standing(), pages: 61 }, 'a finding of a book of another length'); await refused({ ...standing(), version: PUZZLE_VERSION - 1 }, 'a finding of an older way of looking');
  await refused({ ...standing(), puzzle: false, tail: TAIL_PAGES, look: LOOK }, 'a verdict that it is not a puzzle book is the detection\'s to apply');
  await refused(standing(), 'the book was closed meanwhile', 2);
  const failing = harness(); await failing.prime(Promise.reject(new Error('IndexedDB')), 1); assert.equal(failing.state().looked, false, 'a failed read is nothing');
  const comic = harness({ pdfDoc: null, comicPages: new Array(30).fill({}) }); await comic.prime(Promise.resolve(standing(30, { 2: 20 })), 1); assert.deepEqual(comic.state().map, { 2: 20 }, 'a comic: its own page count');
});

test('the reader wires it in: the read starts as the book opens, it is waited for before the first spread of a PDF and of a comic, and a finding that changes nothing is not drawn again', () => {
  assert.ok(reader.includes("async function readPdf(book,generation){\n  const puzzleRead=puzzleCacheRead(book);\n"), 'the read starts first, beside the opening of the document');
  assert.ok(reader.includes("await primePuzzleState(puzzleRead,generation);if(generation!==readerGeneration)return;await showPdfPage(pdfPage,generation);}"), 'a PDF: before its first spread');
  assert.ok(/\{const primeGeneration=readerGeneration;await primePuzzleState\(puzzleCacheRead\(book\),primeGeneration\);if\(primeGeneration!==readerGeneration\)return;\}\n  comicIndex=/.test(reader), 'a comic: before its first spread');
  assert.ok(reader.includes("function puzzleCacheRead(book){return book?.id&&isPuzzleLayout()&&!headless?getReaderCache(readerCacheKey('puzzle',book)).catch(()=>undefined):null;}"), 'only a book that opens in the Puzzle Book layout reads it ahead');
  assert.ok(reader.includes("else if(isPuzzleLayout()&&!headless&&puzzlePlanChanged(drawnBefore))refreshPuzzleSpread();"), 'the finding');
  assert.ok(reader.includes("finally(()=>{if(generation!==readerGeneration)return;puzzleState.checking=null;puzzleState.status='';puzzleState.looked=true;if(isPuzzleLayout()&&!headless&&puzzlePlanChanged(puzzleState.drawn))refreshPuzzleSpread();});"), 'the end of the detection, of the book that is open (one that was closed meanwhile touches nothing)');
  assert.ok(reader.includes("if(generation!==readerGeneration)return;applyPuzzleResult(value);})()"), 'a finding is applied to the book it was found for');
  assert.ok(reader.includes("||pdfContinuous){puzzleState.looked=true;return;}"), 'a book that is not looked at for puzzles is not "being looked at" for ever');
  assert.ok(reader.includes("puzzleState.drawn={page,solution,note};"), 'the plan drawn is kept');
  assert.ok(!reader.includes("puzzleState.status='';if(isPuzzleLayout()&&!headless)refreshPuzzleSpread();});"), 'no unconditional redraw when the detection ends');
});

test('the Puzzle Book layout draws the solutions of the next puzzle pages ahead, and keeps them although they lie far from the page read', async () => {
  const code = block('let pdfAheadPages=new Set();', 'function cachePdfBitmap(') + block('function schedulePdfPrefetch(', 'async function renderPdfPage(');
  const make = (layout, map) => {
    const calls = []; const run = new Function('calls', 'isPuzzleLayout', 'puzzleState', code + `
      let pdfPrefetchPlan = 0, pdfPage = 10; const puzzleAhead = (center, step) => center + step, pdfPageCacheContext = () => 'ctx', prunePdfPageBitmaps = () => calls.push('prune'), readerGeneration = 1;
      const prefetchPdfPage = async number => { calls.push(number); };
      return { schedule: () => schedulePdfPrefetch(10, 400, 600, 800, 'contain', 1), ahead: () => pdfAheadPages };`);
    return { calls, ...run(calls, () => layout, { map }) };
  };
  const puzzle = make(true, { 11: 200, 12: 201, 9: 199, 10: 150 });
  puzzle.schedule(); await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(puzzle.calls.filter(call => call !== 'prune'), [11, 200, 12, 201, 9, 199, 8, 13, 7, 14, 6], 'the next pages and their solutions first, then the others');
  assert.deepEqual([...puzzle.ahead()].sort((a, b) => a - b), [199, 200, 201], 'the solutions far from the page are kept');
  const plain = make(false, { 11: 200 }); plain.schedule(); await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(plain.calls.filter(call => call !== 'prune'), [11, 9, 12, 8, 13, 7, 14, 6], 'any other layout: the neighbours as before'); assert.equal(plain.ahead().size, 0);
  const near = make(true, { 11: 12, 12: 13 }); near.schedule(); await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(near.ahead().size, 0, 'a solution next door is a neighbour already'); assert.equal(near.calls.filter(call => call === 12).length, 1, 'and is drawn once');
  assert.ok(reader.includes("(Math.abs(number-pdfPage)>4&&!pdfAheadPages.has(number)))bitmap.close();else cachePdfBitmap(key,number,context,bitmap,pdfAheadPages.has(number));"), 'kept when it comes');
  assert.ok(reader.includes("if(entry.context!==context||(Math.abs(entry.number-center)>4&&!pdfAheadPages.has(entry.number))){entry.bitmap.close();pdfPageBitmaps.delete(key);}"), 'and not let go of by the next turn');
  assert.ok(reader.includes("if(!pdfDoc||generation!==readerGeneration||(Math.abs(number-pdfPage)>4&&!pdfAheadPages.has(number)))return;const key=context+'|'+number;"), 'a page far away is drawn ahead when it is one of those');
  assert.ok(reader.includes("plan=++pdfPrefetchPlan,pages=[];pdfAheadPages=new Set();if(isPuzzleLayout())"), 'the list is made again at every turn, and is empty for any other layout');
  assert.ok(reader.includes("cachePdfBitmap(key,number,cacheContext,bitmap,isPuzzleLayout());"), 'the page with the solution that is shown is kept, as before');
  assert.ok(reader.includes("if(Math.abs(number-pdfPage)>4&&!keep){bitmap.close();return;}"), 'a far page is kept only when it was asked for');
});

test('a finding applied before the first spread does not show the work of looking for it again: a page without a solution says so at once, not "Looking..." and then so', async () => {
  const t = harness(); await t.prime(Promise.resolve(standing()), 1); t.state().checking = Promise.resolve(); t.state().status = 'Reading the solutions…';
  assert.equal(t.planFor(9).note, 'No page with the solution of this page was found.', 'the detection that goes through the cache again is not "looking"');
  const fresh = harness({ puzzleState: { looked: true } }); fresh.state().checking = Promise.resolve(); fresh.state().status = 'Reading the solutions…'; assert.equal(fresh.planFor(9).note, 'Reading the solutions…', 'a book that is really being looked at says what is being done');
});
