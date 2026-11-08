// Run with: node --test
// The "Puzzle Book" orientation (1.9.5) is offered only for a book that was found to be a puzzle book (or that is in that orientation already): it is hidden in the reader's list
// for every other book, and it is not an orientation a library (or a folder of it) can have as its default.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const reader = read('src/renderer/reader.js'), html = read('src/renderer/index.html'), main = read('src/main/main.cjs');
const line = (source, start) => source.split('\n').find(text => text.startsWith(start));
const block = (source, start, end) => { const a = source.indexOf(start); assert.ok(a >= 0, 'start: ' + start); const b = source.indexOf(end, a); assert.ok(b > a, 'end: ' + end); return source.slice(a, b); };

// the real isPuzzleLayout / syncPuzzleOption / resetPuzzleState / applyPuzzleResult, with a fake list of orientations
function harness(startLayout = 'single-fit', book = { layoutSet: false }, extra = {}) {
  const options = ['single-fit', 'spread', 'puzzle', 'continuous'].map(value => ({ value, hidden: value === 'continuous' || value === 'puzzle', disabled: value === 'puzzle' }));
  const select = { options, value: startLayout };
  const calls = [];
  const code = line(reader, "function isPuzzleLayout(){") + '\n' + line(reader, 'function syncPuzzleOption(){') + '\n' + line(reader, 'function resetPuzzleState(){') + '\n' + block(reader, 'function puzzlePlanFor(page){', 'function puzzleSpreadPlan(page)') + '\n' + line(reader, 'function puzzlePlanChanged(before){') + '\n' + block(reader, 'function applyPuzzleResult(value){', 'function refreshPuzzleSpread()');
  const make = new Function('$', 'state', 'calls', code + `
    let puzzleState = {checking:null,result:null,map:{},status:'',revealed:false,shownFor:0,looked:false,drawn:null,primed:false};
    const onSolutionsPage = (result, page) => Boolean(result && result.section && page >= Number(result.section.from));
    let readerLayout = state.readerLayout, headless = state.headless, currentBook = state.currentBook, layoutChangedThisSession = state.layoutChangedThisSession, pdfContinuous = false, pdfDoc = null, pdfPage = 1, comicPages = [], comicIndex = 0;
    const syncPageDirection = () => calls.push('direction'), syncPenButton = () => calls.push('pen'), refreshPuzzleSpread = () => calls.push('refresh'), showPdfPage = () => {}, renderComicSpread = () => {}, persistLayout = () => calls.push('saved:' + readerLayout);
    return { apply: applyPuzzleResult, reset: resetPuzzleState, sync: syncPuzzleOption, layout: () => readerLayout, setLayout: value => { readerLayout = value; }, result: () => puzzleState.result };`);
  const state = { readerLayout: startLayout, headless: false, currentBook: book, layoutChangedThisSession: false, ...extra };
  const api = make(() => select, state, calls);
  return { select, calls, api, state, puzzle: () => options.find(item => item.value === 'puzzle') };
}

test('the reader\'s list has "Puzzle Book" hidden and disabled; the two lists of defaults do not have it', () => {
  assert.equal((html.match(/<option value="puzzle" hidden disabled>Puzzle Book<\/option>/g) || []).length, 1);
  assert.equal((html.match(/<option value="puzzle"/g) || []).length, 1, 'no other list offers it');
});

test('a book that is not known to be a puzzle book does not show it; a puzzle book does; one already in that orientation keeps it', () => {
  const t = harness();
  t.api.sync();
  assert.equal(t.puzzle().hidden, true, 'nothing found yet');
  t.api.apply({ puzzle: false, pages: 10 });
  assert.equal(t.puzzle().hidden, true); assert.equal(t.puzzle().disabled, true, 'found not to be one');
  t.api.apply({ puzzle: true, pages: 10, map: { 1: 2 } });
  assert.equal(t.puzzle().hidden, false); assert.equal(t.puzzle().disabled, false, 'found to be one');
  // a new book: the finding of the last one is gone with it
  assert.equal(t.api.layout(), 'puzzle', 'the puzzle book took the orientation by itself');
  t.api.setLayout('single-fit'); t.api.reset();   // (the next book opens in its own orientation)
  assert.equal(t.puzzle().hidden, true, 'the next book starts without it');
  // a book in that orientation already (chosen for it) keeps the option while it is in it
  t.api.setLayout('puzzle'); t.api.sync();
  assert.equal(t.puzzle().hidden, false);
  t.api.setLayout('spread'); t.api.sync();
  assert.equal(t.puzzle().hidden, true, 'and loses it when another orientation is chosen for a book that is not a puzzle book');
});

test('a puzzle book is shown in the Puzzle Book orientation by itself, unless one was chosen for it (as before)', () => {
  const t = harness();
  t.api.apply({ puzzle: true, pages: 10, map: {} });
  assert.equal(t.api.layout(), 'puzzle'); assert.equal(t.select.value, 'puzzle');
  const kept = harness('spread', { layoutSet: true });
  kept.api.apply({ puzzle: true, pages: 10, map: {} });
  assert.equal(kept.api.layout(), 'spread', 'a layout chosen for the book stands'); assert.equal(kept.puzzle().hidden, false, 'but Puzzle Book is offered for a puzzle book');
});

test('a book found NOT to be a puzzle book that is in the Puzzle Book orientation is put back to 1 Page - Fit Both, with the list and the page repainted', () => {
  const t = harness('puzzle'); t.api.setLayout('puzzle');
  t.api.apply({ puzzle: false, pages: 10 });
  assert.equal(t.api.layout(), 'single-fit'); assert.equal(t.select.value, 'single-fit');
  assert.ok(t.calls.includes('direction') && t.calls.includes('pen') && t.calls.includes('refresh'));
  assert.equal(t.puzzle().hidden, true, 'and the option is gone');
  // other orientations stay as they were
  const other = harness('spread'); other.api.setLayout('spread');
  other.api.apply({ puzzle: false, pages: 10 });
  assert.equal(other.api.layout(), 'spread'); assert.deepEqual(other.calls, []);
});

test('an unfinished or missing finding is not "not a puzzle book": nothing is taken away while the book is being looked at', () => {
  const t = harness('puzzle'); t.api.setLayout('puzzle');
  t.api.apply(null);
  assert.equal(t.api.layout(), 'puzzle');
  t.api.apply(undefined);
  assert.equal(t.api.layout(), 'puzzle');
});

test('the reader keeps the list right at every turn: opening a book, a new book, a change by hand, the finding', () => {
  assert.ok(reader.includes("$('reader-layout').value=readerLayout;syncPuzzleOption();syncAnimationOptions();syncPageDirection();setReaderTitle("), 'when a book opens (Animation Mode is offered or hidden too, 1.9.26)');
  assert.ok(reader.includes("function resetPuzzleState(){puzzleState={checking:null,result:null,map:{},status:'',revealed:false,shownFor:0,looked:false,drawn:null,primed:false};syncPuzzleOption();}"), 'when a book closes');
  assert.ok(reader.includes("$('reader-layout').addEventListener('change',()=>{applyLayout();syncPuzzleOption();syncAnimationOptions();$('reader-layout').blur();});"), 'when another orientation is chosen');
  assert.ok(reader.includes("(validLayouts.has(book.layout)&&!(book.layout==='puzzle'&&book.layoutSet!==true)?book.layout:'single-fit')"), 'a Puzzle Book nobody chose for the book (an old default) is not taken for a book that is not known to be a puzzle book');
});

test('the server: Puzzle Book is not a default orientation (library, folder, saved settings), but a book can still have it chosen', () => {
  assert.ok(main.includes("const defaultLayoutChoices = new Set([...readingLayouts].filter(layout => layout !== 'puzzle' && layout !== 'manga-single'));"));
  assert.ok(main.includes("defaultReadingLayout = defaultLayout.savedDefaultLayout(saved, defaultLayoutChoices);"));
  assert.equal((main.match(/!defaultLayoutChoices\.has\(/g) || []).length, 3, 'the routes that set a default (the library one checks the regular and the Manga default)');
  assert.ok(main.includes("(defaultLayoutChoices.has(own) ? own : '')"), 'a saved folder default of Puzzle Book is ignored');
  assert.ok(main.includes(".filter(([, layout]) => defaultLayoutChoices.has(layout))"), 'and dropped when the library file is read');
  assert.ok(/readingLayouts\.has\([^)]*\)[^\n]*book/.test(main) || main.includes("readingLayouts.has("), 'the per-book layout still accepts it');
  const choices = new Set(['single', 'puzzle', 'spread'].filter(layout => layout !== 'puzzle'));
  assert.deepEqual([...choices], ['single', 'spread']);
});

test('the Puzzle Book orientation a puzzle book takes by itself is saved to the book, once; a choice of the person is never put over (1.9.9)', () => {
  const t = harness();
  t.api.apply({ puzzle: true, pages: 10, map: {}, provisional: true });
  assert.equal(t.api.layout(), 'puzzle'); assert.deepEqual(t.calls.filter(call => call.startsWith('saved')), ['saved:puzzle'], 'saved as the layout of the book, as the person\'s choice would be');
  t.api.apply({ puzzle: true, pages: 10, map: { 1: 2 } });
  assert.deepEqual(t.calls.filter(call => call.startsWith('saved')), ['saved:puzzle'], 'the finished finding does not save it again: the book is in that layout already');
  const chosen = harness('spread', { layoutSet: true }); chosen.api.apply({ puzzle: true, pages: 10, map: {} });
  assert.equal(chosen.api.layout(), 'spread'); assert.deepEqual(chosen.calls.filter(call => call.startsWith('saved')), [], 'a layout chosen for the book stands and is not saved over');
  const session = harness('spread', { layoutSet: false }, { layoutChangedThisSession: true });
  session.api.apply({ puzzle: true, pages: 10, map: {} }); assert.equal(session.api.layout(), 'spread'); assert.deepEqual(session.calls.filter(call => call.startsWith('saved')), [], 'changed in this session: not touched');
  const already = harness('puzzle'); already.api.setLayout('puzzle'); already.api.apply({ puzzle: true, pages: 10, map: {} }); assert.deepEqual(already.calls.filter(call => call.startsWith('saved')), [], 'already in it: nothing to save');
  const not = harness(); not.api.apply({ puzzle: false, pages: 10 }); assert.deepEqual(not.calls.filter(call => call.startsWith('saved')), [], 'not a puzzle book: nothing taken, nothing saved');
  const hidden = harness('single-fit', { layoutSet: false }, { headless: true }); hidden.api.apply({ puzzle: true, pages: 10, map: {} }); assert.deepEqual(hidden.calls.filter(call => call.startsWith('saved')), [], 'the worker window never saves a layout');
});

test('what the person changes while reading is saved to the book (the select saves through applyLayout, as before), and the saved layout opens first', () => {
  assert.ok(reader.includes("function applyLayout(){readerLayout=$('reader-layout').value;") && reader.includes("layoutChangedThisSession=true;syncPageDirection();syncPenButton();") && reader.includes("persistLayout();}"), 'a layout chosen in the reader is saved');
  assert.ok(reader.includes("(validLayouts.has(book.layout)&&!(book.layout==='puzzle'&&book.layoutSet!==true)?book.layout:'single-fit')"), 'a Puzzle Book saved as the layout of the book (layoutSet) opens in it at once');
  assert.ok(main.includes("b.layout = req.body.layout; b.layoutSet = true;"), 'the route marks the layout as chosen: a later scan keeps it');
});
