// Run with: node --test
// All Books: the sort button beside the filter button (By Title, Recently Read, Number of Pages, Progress, Time Read), and the clock that counts the time a book is read for.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SORTS, sortLabel, validSort, sortBooks, sortArrow } from '../src/renderer/book-sort.js';
import { createReadClock, MAX_STEP, REPORT_AFTER } from '../src/renderer/read-clock.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), reader = read('../src/renderer/reader.js'), html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');
const ids = list => list.map(book => book.id);
const book = (id, extra = {}) => ({ id, title: id, ...extra });

test('the menu has the five orders, in this order, By Title first', () => {
  assert.deepEqual(SORTS.map(([, label]) => label), ['By Title', 'Recently Read', 'Number of Pages', 'Progress', 'Time Read']);
  assert.equal(validSort('nonsense'), 'title'); assert.equal(validSort(undefined), 'title'); assert.equal(validSort('time'), 'time'); assert.equal(sortLabel('pages'), 'Number of Pages'); assert.equal(sortLabel('x'), 'By Title');
});

test('By Title is alphabetical (numbers as numbers, case ignored)', () => {
  assert.deepEqual(ids(sortBooks([book('b10'), book('B2'), book('a')], 'title')), ['a', 'B2', 'b10']);
});

test('Recently Read: the most recently read first; books never read last', () => {
  const books = [book('old', { lastOpenedAt: 100 }), book('never'), book('saved', { progress: { updatedAt: 300 } }), book('new', { lastOpenedAt: 500 })];
  assert.deepEqual(ids(sortBooks(books, 'recent')), ['new', 'saved', 'old', 'never']);
});

test('Number of Pages: the fewest first, then more; books with no count yet last', () => {
  const books = [book('long', { pageCount: 900 }), book('unknown'), book('short', { pageCount: 12 }), book('mid', { pageCount: 300 }), book('also-mid', { pageCount: 300 })];
  assert.deepEqual(ids(sortBooks(books, 'pages')), ['short', 'also-mid', 'mid', 'long', 'unknown']);
});

test('Progress: the most read first, then less; unstarted books last', () => {
  const books = [book('quarter', { progress: { value: .25 }, pageCount: 100 }), book('none', { progress: { value: 0 } }), book('done', { progress: { value: 1 } }), book('half-long', { progress: { value: .5 }, pageCount: 800 }), book('half-short', { progress: { value: .5 }, pageCount: 80 }), book('missing')];
  assert.deepEqual(ids(sortBooks(books, 'progress')), ['done', 'half-long', 'half-short', 'quarter', 'missing', 'none'], 'a tie goes to the book with more pages read; "missing" and "none" are both unstarted, by title');
});

test('Time Read: the longest first; books with no time last; a tie goes to the one read last', () => {
  const books = [book('a', { readSeconds: 60 }), book('none'), book('b', { readSeconds: 3600 }), book('c', { readSeconds: 60, lastOpenedAt: 9 }), book('zero', { readSeconds: 0 })];
  assert.deepEqual(ids(sortBooks(books, 'time')), ['b', 'c', 'a', 'none', 'zero']);
});

test('sorting never changes the list it is given', () => {
  const list = [book('b', { pageCount: 2 }), book('a', { pageCount: 1 })], copy = list.slice(); sortBooks(list, 'pages'); assert.deepEqual(list, copy);
});

// ---- the clock
function clockHarness({ activeNow = true, id = 'b1' } = {}) {
  const state = { time: 0, active: activeNow, id }, sent = [];
  const clock = createReadClock({ now: () => state.time, active: () => state.active, bookId: () => state.id, send: (bookId, seconds) => sent.push([bookId, seconds]) });
  return { state, sent, clock, advance: (seconds, tick = true) => { state.time += seconds * 1000; if (tick) clock.tick(); } };
}

test('time is counted only while a book is open and showing, and reported after half a minute', () => {
  const h = clockHarness();
  for (let i = 0; i < 5; i++) h.advance(5); assert.deepEqual(h.sent, [], '25 s: not reported yet');
  h.advance(5); assert.deepEqual(h.sent, [['b1', 30]], '30 s: reported, and the count starts again');
  h.state.active = false; h.advance(10); h.advance(10); h.clock.settle(); assert.deepEqual(h.sent, [['b1', 30]], 'a closed book or a hidden page adds nothing');
});

test('closing settles what is pending, in whole seconds; under a second is dropped', () => {
  const h = clockHarness(); h.advance(5); h.advance(4.4); h.clock.settle(); assert.deepEqual(h.sent, [['b1', 9]]);
  const quick = clockHarness(); quick.advance(.4); quick.clock.settle(); assert.deepEqual(quick.sent, []);
});

test('a long gap (sleep, a stalled page) counts for at most 10 seconds', () => {
  assert.equal(MAX_STEP, 10); const h = clockHarness(); h.advance(8 * 3600); h.clock.settle(); assert.deepEqual(h.sent, [['b1', MAX_STEP]]);
});

test('switching to another book reports the first book\'s time to the first book', () => {
  const h = clockHarness(); h.advance(5); h.advance(5); h.state.id = 'b2'; h.advance(5); h.clock.settle(); assert.deepEqual(h.sent, [['b1', 10], ['b2', 5]]);
  assert.equal(REPORT_AFTER, 30);
});

// ---- the page, the reader, the server
test('wired: the button sits right of the All button, with the menu, remembering, and the other menu closing', () => {
  assert.match(html, /<div id="shelf-menu" class="filter-menu" role="menu" hidden><\/div><\/div><div class="filter-anchor" id="sort-anchor"><button type="button" id="sort-button" class="filter-chip"[^>]*><span id="sort-label">By Title<\/span>/, 'right of the Books button (1.8.34), which is right of the All button');
  assert.match(html, /<div id="sort-menu" class="filter-menu" role="menu" hidden><\/div><\/div><span id="filter-count"/);
  assert.match(src, /import \{ SORTS, sortLabel, validSort, sortArrow, sortBooks as orderBooks \} from '\.\/book-sort\.js';/);
  assert.ok(src.includes("$('sort-button').onclick=event=>{event.stopPropagation();toggleSortMenu();};"));
  assert.ok(src.includes("closeSortMenu();closeShelfMenu();closeBookMenus();buildFilterMenu('root');") && src.includes("closeFilterMenu();closeShelfMenu();closeBookMenus();buildSortMenu();"), 'opening one menu closes the others');
  assert.ok(src.includes("sort:validSort(state.sort),reverse:state.sortReverse===true,shelf:validShelf(state.shelf)};") && src.includes("const position=readAllBooksScrollPosition();state.sort=validSort(position?.sort);"), 'the order is remembered with the filters');
  assert.ok(src.includes("$('sort-label').textContent=sortLabel(state.sort)+' '+sortArrow(state.sortReverse===true);"));
});

test('wired: By Title keeps the lettered view, the other orders are drawn without the letters; Recently Read is in day sections', () => {
  assert.ok(src.includes("$('alphabet-scroll').hidden=sort!=='title'||duplicates;if(duplicates)renderDuplicateGroups(visible);else if(sort==='title')renderAlphabeticalBooks(visible,{collections:!filtering,favorites:favoritesList,posters:favoritePosterList,reverse:state.sortReverse===true});else{renderSortedBooks(visible,sort);drawFavoritePosters(favoritePosterList);}"), 'the Duplicates filter sets the order aside (the copies of a book side by side)');
  const draw = src.slice(src.indexOf('function renderSortedBooks'), src.indexOf('function renderAlphabeticalBooks'));
  assert.match(draw, /orderBooks\(books,sort,state\.sortReverse===true\)/); assert.match(draw, /if\(sort==='recent'\)\{content\.replaceChildren\(\.\.\.daySections\(ordered,'Not Read Yet',state\.sortReverse===true\)\);return;\}/);
  assert.match(css, /\.alphabet-scroll\[hidden\]\{display:none\}/);
  assert.ok(src.includes("scheduleSortRender();state.books="), 'pages arriving put the list in order again');
});

test('wired: the reader counts the time and the library adds it', () => {
  assert.match(reader, /import \{ createReadClock, TICK_MS \} from '\.\/read-clock\.js';/);
  assert.ok(reader.includes("active:()=>(!document.hidden||!!audioPlayer?.isPlaying())&&!!currentBook&&$('reader-backdrop').classList.contains('open')"));
  assert.ok(reader.includes("readClock.settle();commitContinuousProgress();flushSave();finishLoadWatch('closed');"), 'closing settles the time');
  assert.ok(reader.includes("readClock.settle();captureReadingPosition();commitContinuousProgress();flushSave();cleanReader();"), 'opening another book settles the first one\'s');
  assert.match(reader, /window\.addEventListener\('beforeunload',\(\)=>readClock\.settle\(\)\)/);
  assert.ok(src.includes("window.addEventListener('leaf-read-time',e=>"));
  assert.match(main, /web\.post\('\/api\/book\/:id\/read-time'/); assert.match(main, /b\.readSeconds = \(Number\(b\.readSeconds\) \|\| 0\) \+ Math\.min\(seconds, 600\)/);
  assert.match(main, /lastOpenedAt: old\?\.lastOpenedAt \|\| 0, readSeconds: old\?\.readSeconds \|\| 0,/, 'a scan keeps it');
  assert.match(read('../src/main/marked-up-copies.cjs'), /'lastOpenedAt', 'readSeconds', 'annotations'/, 'a marked up copy carries it');
});

test('the README describes the sort button', () => {
  assert.match(readme, /- Order of All Books\. Beside the filter button/); assert.match(readme, /By Title, Recently Read, Number of Pages, Progress and Time Read/);
});

test('1.9.83: a second click on the order that is on turns it round: the arrow points down for the first direction and up for the other; books with nothing still come last', () => {
  assert.equal(sortArrow(false), String.fromCharCode(8595)); assert.equal(sortArrow(true), String.fromCharCode(8593));
  const titles = [book('b', { title: 'Beta' }), book('z', { title: 'Zulu' }), book('n', { title: '12 Monkeys' }), book('a', { title: 'Alpha' })];
  assert.deepEqual(ids(sortBooks(titles, 'title')), ['n', 'a', 'b', 'z']); assert.deepEqual(ids(sortBooks(titles, 'title', true)), ['z', 'b', 'a', 'n'], 'By Title turned round starts at Z');
  const pages = [book('big', { pageCount: 300 }), book('none'), book('small', { pageCount: 20 }), book('mid', { pageCount: 100 })];
  assert.deepEqual(ids(sortBooks(pages, 'pages')), ['small', 'mid', 'big', 'none']); assert.deepEqual(ids(sortBooks(pages, 'pages', true)), ['big', 'mid', 'small', 'none']);
  const read = [book('old', { lastOpenedAt: 100 }), book('never'), book('new', { lastOpenedAt: 900 })];
  assert.deepEqual(ids(sortBooks(read, 'recent')), ['new', 'old', 'never']); assert.deepEqual(ids(sortBooks(read, 'recent', true)), ['old', 'new', 'never']);
  const timed = [book('a', { readSeconds: 50 }), book('b'), book('c', { readSeconds: 500 })];
  assert.deepEqual(ids(sortBooks(timed, 'time')), ['c', 'a', 'b']); assert.deepEqual(ids(sortBooks(timed, 'time', true)), ['a', 'c', 'b']);
});

test('1.9.83: the page keeps the direction: the same order clicked again turns it round, another order starts again at the first direction; the letters run Z to A with the number sign last; it is kept with the place of the tab', () => {
  assert.ok(src.includes("const again=validSort(sort)===validSort(state.sort);state.sort=validSort(sort);state.sortReverse=again?state.sortReverse!==true:false;"));
  assert.ok(src.includes("check.textContent=sortArrow(state.sortReverse===true);"));
  assert.ok(src.includes("(reverse?-1:1)*compareNames(a.name,b.name)") && src.includes("a==='#'?1:b==='#'?-1:(reverse?-1:1)*a.localeCompare(b)"));
  assert.ok(src.includes("reverse:state.sortReverse===true,shelf:validShelf(state.shelf)") && src.includes("state.sortReverse=position?.reverse===true;"));
  assert.ok(src.includes("orderBooks(books,sort,state.sortReverse===true)") && src.includes("daySections(ordered,'Not Read Yet',state.sortReverse===true)"));
});