// Run with: node --test
// All Books: the "Favorites" entry in the filter menu shows only the books with a heart. The real functions are cut out of src.js and run against stand-ins for the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as filtersModule from '../src/renderer/filters.js';
import { firstShownIndex } from '../src/renderer/lazy-cards.js';
import { seriesView, folderView, scopeRoot, parseFolderView, parseSeriesView } from '../src/renderer/view-scope.js';
import { inFolder } from '../src/renderer/book-folders.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md'), html = read('../src/renderer/index.html');

// The source text of `function name(...) {...}` (the braces are matched, strings and comments skipped).
function functionSource(name) {
  const start = src.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in src.js');
  let depth = 0, i = src.indexOf('{', start), quote = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}
// The one line that starts with `text` (a const, a let).
function lineStartingWith(text) { const start = src.indexOf(text); assert.ok(start >= 0, text + ' is in src.js'); return src.slice(start, src.indexOf('\n', start)); }
const constLine = name => lineStartingWith('const ' + name + '=');

// A page that only knows what the filter code touches.
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.className = ''; this.textContent = ''; this.hidden = false; this.classes = new Set(); this.classList = { toggle: (name, on) => { if (on === undefined ? !this.classes.has(name) : on) this.classes.add(name); else this.classes.delete(name); }, add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name) }; }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  querySelectorAll() { return []; }
  get childNodes() { return this.children; }
}
function load({ books = [], favorites = [], saved = null, filters = [], view = 'All books', storage = null, sets: givenSets = null, duplicateIds = [] } = {}) {
  const calls = { rendered: 0, closed: 0, pageCounts: [], bulk: [], order: [], duplicates: 0 };
  const elements = new Map(), $ = id => { if (!elements.has(id)) elements.set(id, new Element('div')); return elements.get(id); };
  const state = { books, favorites: new Set(favorites), filters, duplicateIds: new Set(duplicateIds), sort: 'title', view, libraryPaths: ['C:/books'], libraryPath: 'C:/books', libraryLabel: '' };
  const sets = givenSets || { unread: new Set(), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set()]]), length: new Map([['1-20 Pages', new Set()]]) };
  const memory = storage || new Map(), localStorage = { getItem: key => (memory.has(key) ? memory.get(key) : null), setItem: (key, value) => memory.set(key, String(value)) };
  const body = [
    "const FORMAT_FILTERS=[['PDF',['PDF']]];const LENGTH_FILTERS=[['1-20 Pages',1,20]];const allBooksScrollStoragePrefix='test:';",
    constLine('browseFolder'), constLine('folderScope'), constLine('isBrowseView'), constLine('bookInFolder'), constLine('scopeTest'), constLine('bookInScopeView'), constLine('scopeView'), constLine('scopeName'), constLine('scopeBooks'), functionSource('duplicateIdsHere'),
    constLine('filterValueExists'), functionSource('filterLabel'), constLine('matchesActiveFilters'), constLine('onlyFilter'), functionSource('matchesFilter'), constLine('filterCount'), constLine('isDownloaded'), constLine('filterRowShown'), constLine('filterGroupShown'), constLine('menuFocusIndex'), constLine('countsWanted'), constLine('requestCountsForFilters'), functionSource('applyFilters'), functionSource('scrollToResults'), functionSource('redrawFilterMenu'), constLine('toggleFilterOn'), constLine('clearFilters'), functionSource('setSort'), functionSource('buildFilterMenu'), functionSource('restoreAllBooksFilter'),
    functionSource('allBooksScrollStorageKey'), functionSource('captureAllBooksScrollPosition'), functionSource('readAllBooksScrollPosition'),
    'let filterMenuLevel="root";',
    'return { filterLabel, matchesFilter, matchesActiveFilters, filterCount, applyFilters, toggleFilterOn, clearFilters, setSort, buildFilterMenu, restoreAllBooksFilter, captureAllBooksScrollPosition, state };',
  ].join('\n');
  const names = ['state', '$', 'filterSets', 'closeFilterMenu', 'closeSortMenu', 'buildSortMenu', 'sortArrow', 'closeShelfMenu', 'validShelf', 'shelfLabel', 'requestPageCount', 'refreshDuplicates', 'render', 'validSort', 'isAllBooksBrowseVisible', 'localStorage', 'window', 'document', 'isLocalApp', 'isBookCached', 'firstShownIndex', 'parseFolderView', 'parseSeriesView', 'inFolder', ...Object.keys(filtersModule)];
  const values = [state, $, () => sets, () => { calls.closed++; }, () => {}, () => {}, reverse => (reverse ? 'U' : 'D'), () => {}, shelf => (shelf === 'folders' ? 'folders' : 'books'), shelf => (shelf === 'folders' ? 'Folders' : 'Books'), (book, bulk) => { calls.pageCounts.push(book.id); calls.bulk.push(Boolean(bulk)); }, () => { calls.duplicates++; }, () => { calls.rendered++; calls.order.push('render'); }, sort => sort || 'title', () => true, localStorage,
    { scrollTo: () => { calls.order.push('scroll'); }, scrollY: 0, innerHeight: 800 }, { createElement: tag => new Element(tag), querySelector: () => null, activeElement: null }, true, () => false, firstShownIndex, parseFolderView, parseSeriesView, inFolder, ...Object.values(filtersModule)];
  const api = new Function(...names, body)(...values);
  if (saved) memory.set('test:c:/books', JSON.stringify({ scrollY: 0, bookId: null, offset: 0, sort: 'title', ...saved }));   // (what the page saved with the scroll position of All Books)
  return { ...api, calls, $, sets, state, memory };
}const book = (id, extra = {}) => ({ id, title: id, format: 'PDF', ...extra });
const menuItems = menu => menu.children.filter(child => child.tag === 'button' && !child.hidden).map(child => ({ label: child.children[0].textContent, selected: child.className.includes('is-selected') || child.classes.has('is-selected'), count: child.children[1]?.children.find(side => side.className === 'filter-amount')?.textContent ?? null, arrow: Boolean(child.children[1]?.children.some(side => side.className === 'filter-arrow')), check: Boolean(child.children[1]?.children.some(side => side.className === 'filter-check')), button: child }));

test('the chip says "Favorites" for the favorites filter, and every other name is as it was', () => {
  const page = load();
  assert.equal(page.filterLabel({ kind: 'favorites', value: null }), 'Favorites');
  assert.deepEqual(['all', 'duplicates', 'unread', 'reading'].map(kind => page.filterLabel({ kind, value: null })), ['All', 'Duplicates', 'Unread Books', 'Currently Reading']);
  assert.equal(page.filterLabel({ kind: 'format', value: 'PDF' }), 'PDF'); assert.equal(page.filterLabel({ kind: 'length', value: '1-20 Pages' }), '1-20 Pages');
});

test('the favorites filter keeps the books with a heart and drops everything else; the other filters are not touched by hearts', () => {
  const books = [book('a'), book('b'), book('c'), book('d')], page = load({ books, favorites: ['b', 'd'] });
  assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'favorites', value: null })).map(item => item.id), ['b', 'd']);
  assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'all', value: null })).map(item => item.id), ['a', 'b', 'c', 'd'], 'All shows every book');
  page.sets.unread.add('a'); assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'unread', value: null })).map(item => item.id), ['a'], 'Unread Books ignores the hearts');
  page.state.favorites.delete('b'); assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'favorites', value: null })).map(item => item.id), ['d'], 'a heart that is taken off leaves the view at once: nothing is cached');
  page.state.favorites.add('a'); assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'favorites', value: null })).map(item => item.id), ['a', 'd'], 'and a heart that is given shows at once');
  assert.equal(load({ books }).matchesFilter(book('x'), { kind: 'favorites', value: null }), false, 'no hearts: nothing');
});

test('the number beside Favorites counts the books of the library with a heart (a heart of a book that is gone does not count)', () => {
  const page = load({ books: [book('a'), book('b'), book('c')], favorites: ['a', 'c', 'gone'] });
  assert.equal(page.filterCount('favorites'), 2); assert.equal(page.filterCount('all'), 3);
  assert.equal(load({ books: [book('a')] }).filterCount('favorites'), 0);
});

const everySet = () => ({ unread: new Set(['a']), reading: new Set(['c']), finished: new Set(), format: new Map([['PDF', new Set(['a', 'b', 'c'])]]), length: new Map([['1-20 Pages', new Set(['a'])]]) });   // (every filter has a book: every row is shown)
test('the filter menu lists Favorites after Currently Reading, with its count and no arrow, one tick when chosen, and choosing it filters from the top without page counts', () => {
  const books = [book('a'), book('b'), book('c', { downloadedFrom: { id: 'x', name: 'Host' } })], page = load({ books, favorites: ['b'], sets: everySet(), duplicateIds: ['a', 'b'] }), menu = page.$('filter-menu');
  page.buildFilterMenu('root'); let items = menuItems(menu);
  assert.deepEqual(items.map(item => item.label), ['All', 'Duplicates', 'Unread Books', 'Currently Reading', 'Favorites', 'Downloaded', 'Format', 'Length'], 'Downloaded is the line after Favorites, nothing else moved');
  const favorites = items.find(item => item.label === 'Favorites'); assert.equal(favorites.count, '1'); assert.equal(favorites.selected, false); assert.equal(favorites.arrow, false, 'no arrow: it is not a submenu'); assert.ok(items.find(item => item.label === 'All').selected);
  assert.equal(menu.children.filter(child => child.className === 'filter-menu-divider').length, 1, 'one divider');
  assert.equal(menu.children.indexOf(items.find(item => item.label === 'Downloaded').button) + 1, menu.children.findIndex(child => child.className === 'filter-menu-divider'), 'and it is right after Downloaded (Format and Length are under it)');
  assert.deepEqual(items.filter(item => item.selected).map(item => item.label), ['All']);
  favorites.button.onclick({ stopPropagation() {} });
  assert.deepEqual(page.state.filters, [{ kind: 'favorites', value: null }]); assert.equal(page.calls.rendered, 1); assert.equal(page.calls.closed, 0, 'the menu stays open for the next filter');
  assert.deepEqual(page.calls.order, ['scroll', 'render', 'scroll'], 'the page goes to the top BEFORE the view is drawn (render keeps the place of the first card), and again after');
  assert.deepEqual(page.calls.pageCounts, [], 'no page counts are worked out for it'); assert.equal(page.calls.duplicates, 0);
  page.buildFilterMenu('root'); items = menuItems(menu); assert.deepEqual(items.filter(item => item.selected).map(item => item.label), ['Favorites'], 'one item is ticked, and it is Favorites'); assert.equal(items.find(item => item.label === 'Favorites').check, true); assert.equal(items.find(item => item.label === 'All').check, false);
  assert.equal(items.find(item => item.label === 'Format').arrow && items.find(item => item.label === 'Length').arrow, true, 'Format and Length keep their arrows');
});

test('a filter and an order both start at the top, and go there before the view is drawn', () => {
  const page = load({ books: [book('a')] });
  page.toggleFilterOn('unread'); assert.deepEqual(page.calls.order, ['scroll', 'render', 'scroll']);
  page.calls.order.length = 0; page.setSort('recent'); assert.deepEqual(page.calls.order, ['scroll', 'render', 'scroll']);
  assert.ok(src.includes('window.scrollTo(0,0);render();window.scrollTo(0,0);captureAllBooksScrollPosition();'));
});

test('the other levels of the menu are as they were', () => {
  const page = load({ books: [book('a')], sets: everySet() });
  page.buildFilterMenu('format'); assert.deepEqual(menuItems(page.$('filter-menu')).map(item => item.label), ['‹  Format', 'PDF']);
  page.buildFilterMenu('length'); assert.deepEqual(menuItems(page.$('filter-menu')).map(item => item.label), ['‹  Length', '1-20 Pages']);
});

test('coming back to All Books restores the favorites filter without asking for page counts (a filter that is not known is All)', () => {
  const restored = saved => { const page = load({ books: [book('a'), book('b')], saved }); page.restoreAllBooksFilter(); return { filters: page.state.filters, pageCounts: page.calls.pageCounts }; };
  assert.deepEqual(restored({ filter: { kind: 'favorites', value: null } }), { filters: [{ kind: 'favorites', value: null }], pageCounts: [] }, 'what an earlier version saved: the one filter');
  assert.deepEqual(restored({ filters: [{ kind: 'favorites', value: null }] }), { filters: [{ kind: 'favorites', value: null }], pageCounts: [] });
  assert.deepEqual(restored({ filter: { kind: 'favorites', value: 'x' } }).filters, [{ kind: 'favorites', value: null }], 'a favorites filter has no value');
  assert.deepEqual(restored({ filter: { kind: 'unread' } }), { filters: [{ kind: 'unread', value: null }], pageCounts: [] });
  assert.deepEqual(restored({ filter: { kind: 'reading' } }).pageCounts, []);
  assert.deepEqual(restored({ filter: { kind: 'format', value: 'PDF' } }).filters, [{ kind: 'format', value: 'PDF' }]);
  assert.deepEqual(restored({ filter: { kind: 'format' } }).filters, []);
  assert.deepEqual(restored({ filter: { kind: 'format', value: 'NoSuchFormat' } }).filters, [], 'a format that is not in the menu is no filter');
  assert.deepEqual(restored({ filter: { kind: 'nonsense' } }).filters, []);
  assert.deepEqual(restored({ filter: { kind: 'all', value: null } }).filters, [], 'All is no filter');
  assert.deepEqual(restored(null).filters, []);
  assert.deepEqual(restored({ filter: { kind: 'duplicates' } }).pageCounts, ['a', 'b'], 'Duplicates and Length still need the page counts (the control)'); assert.deepEqual(restored({ filter: { kind: 'length', value: '1-20 Pages' } }).pageCounts, ['a', 'b']);
  const bulk = load({ books: [book('a')], saved: { filters: [{ kind: 'duplicates' }] } }); bulk.restoreAllBooksFilter(); assert.deepEqual(bulk.calls.bulk, [true], 'counted the way a click on the filter counts them: a shared library\'s books are not all counted at once');
});

test('the choice is saved with the scroll position and comes back: the round trip of Favorites through what the page saves', () => {
  const memory = new Map(), first = load({ books: [book('a')], filters: [{ kind: 'favorites', value: null }], storage: memory }), position = first.captureAllBooksScrollPosition();
  assert.deepEqual(position.filters, [{ kind: 'favorites', value: null }]); assert.equal(memory.size, 1, 'saved');
  const second = load({ books: [book('a')], storage: memory }); second.restoreAllBooksFilter(); assert.deepEqual(second.state.filters, [{ kind: 'favorites', value: null }], 'restored');
});

test('a view with no favorites says so and tells how to make one; the other filters keep their words; a missing library is still a missing library', () => {
  assert.ok(src.includes("filtering ? (onlyFilter('duplicates')?'No duplicate books found.':onlyFilter('favorites')?'No favorite books yet.':onlyFilter('finished')?'No finished books yet.':onlyFilter('downloaded')?'No downloaded books.':state.filters.length>1?'No books match these filters.':'No books match this filter.')"), 'the heading, in its place in the chain (Favorites alone says it; with other filters on it is the common words)');
  assert.ok(src.includes("filtering?(onlyFilter('duplicates')?'Duplicates are books that share a title and have about the same number of pages. Page counts are still being worked out for books that have none yet.':onlyFilter('favorites')?'Clear the filter with the ×, then click the ♡ on a book to make it a favorite.':onlyFilter('finished')?'A book is finished when its last page has been read, or when \"Mark Book as Read\" is chosen in the ⋮ menu of its cover. Clear the filter with the × to show every book.':onlyFilter('downloaded')?'A downloaded book has a copy saved on this computer. Clear the filter with the ×, then open the ⋮ menu of a streamed book and choose Download.':state.filters.length>1?'Turn some of the filters off in the menu, or clear them all with the × to show every book.':'Choose another filter, or clear it with the × to show every book.')"), 'the sentence, in its place in the chain');
  assert.ok(src.includes("$('empty').querySelector('h2').textContent = state.books.length ? (query ?") && src.includes(": 'Your first shelf is waiting.';"), 'with no books at all the first-shelf words still win');
  assert.ok(src.includes("$('empty-choose').hidden=(filtering&&state.books.length>0)||!isLocalApp||!!userCollection||overview||scopeRoot(state.view)==='host';"), 'the "Choose Library Folder…" button is not offered under an empty filter, only when there is no library');
});

test('wired: the filter is drawn by the render, with the chip lit and the ✕ shown; the page has the same filter button; the README says what it does', () => {
  assert.ok(src.includes("filtering=isBrowseView()&&!allBooksFolders&&state.filters.length>0;"), 'any filter that is on makes the view a filtered one (the Folders layout of 1.8.34 sets them aside)');
  assert.ok(src.includes("const active=state.filters.length>0;$('filter-label').textContent=describeFilters(state.filters,filterLabel);$('filter-button').title=active?'Filters on: '+listFilters(state.filters,filterLabel):'Filter the Books Shown';$('filter-button').classList.toggle('is-active',active);$('filter-clear').hidden=!active;"), 'the chip says what is on, is lit, and the ✕ is shown, when any filter is on');
  assert.ok(src.includes('if(filtering&&!matchesActiveFilters(b))return false;'), 'the render asks the filters that are on');
  assert.ok(html.includes('id="filter-menu"') && html.includes('id="filter-clear"'), 'the filter button and its ✕ are the existing ones');
  assert.match(readme, /Duplicates, Unread Books, Currently Reading, Finished \(the books that are read: the Finished tab of earlier versions, now a filter of All Books since 1\.8\.35\), Favorites \(only the books with a filled heart, the same ones the Favorites tab lists; a book that is un-favorited while this filter is on leaves the view at once/);
  assert.match(readme, /second click of a double click is ignored/); assert.match(readme, /refuses is put back/); assert.match(readme, /Unread Books, Currently Reading, Format and Length filters show is kept in a cache/); assert.match(readme, /Favorites is read live from the hearts/);
});

test('the hearts come from the books when the library is loaded and when it is refreshed (each loader has its own line)', () => {
  assert.ok(functionSource('loadState').includes('state.favorites=new Set(state.books.filter(b=>b.favorite).map(b=>b.id));'), 'loadState');
  assert.ok(functionSource('applyLibraryState').includes('state.favorites=new Set(state.books.filter(book=>book.favorite).map(book=>book.id));'), 'applyLibraryState');
});

// ---- the heart of a card ----------------------------------------------------------------------------------
function loadHeart({ books = [], favorites = [], view = 'All books', filters = [], fail = null } = {}) {
  const state = { books, favorites: new Set(favorites), view, filters }, calls = { rendered: 0, requests: [], toasts: [] };
  let now = 1000; const answers = [];
  const request = (url, init) => { calls.requests.push({ url, body: JSON.parse(init.body) }); const index = answers.length; return new Promise((resolve, rejectIt) => { answers.push(() => (Array.isArray(fail) ? fail[index] : fail) ? rejectIt(new Error(Array.isArray(fail) ? 'refused' : fail)) : resolve({})); }); };
  const body = ['let heartClicksOffUntil=0;', constLine('isBrowseView'), constLine('heartRemovesCard'), functionSource('toggleFavorite'), 'return { toggleFavorite, heartRemovesCard };'].join('\n');
  const api = new Function('state', 'render', 'request', 'toast', 'Date', 'hasKind', 'scopeRoot', body)(state, () => { calls.rendered++; }, request, message => calls.toasts.push(message), { now: () => now }, filtersModule.hasKind, scopeRoot);
  return { ...api, state, calls, tick: ms => { now += ms; }, settle: async () => { for (const answer of answers.splice(0)) answer(); await new Promise(resolve => setTimeout(resolve, 0)); } };
}
const flags = (page) => page.state.books.map(item => item.id + ':' + Boolean(item.favorite) + '/' + page.state.favorites.has(item.id)).join(' ');
test('a heart is given and taken off: the set, the book, the view and the server follow', async () => {
  const a = book('a'), page = loadHeart({ books: [a, book('b')] });
  page.toggleFavorite(a); assert.equal(page.state.favorites.has('a'), true); assert.equal(a.favorite, true); assert.equal(page.calls.rendered, 1); assert.deepEqual(page.calls.requests, [{ url: '/api/book/a', body: { favorite: true } }]);
  page.toggleFavorite(a); assert.equal(page.state.favorites.has('a'), false); assert.equal(a.favorite, false); assert.deepEqual(page.calls.requests.at(-1), { url: '/api/book/a', body: { favorite: false } }, 'a double click on one heart in an ordinary view toggles twice, as it always did');
  await page.settle(); assert.deepEqual(page.calls.toasts, [], 'nothing went wrong');
});
test('a heart taken off in a view of favorites only does not let the next click take another heart off: the card that slides under the pointer is not hit by the second click of a double click', async () => {
  for (const [name, options] of [['the Favorites filter', { view: 'All books', filters: [{ kind: 'favorites', value: null }] }], ['the Favorites filter with another one on', { view: 'All books', filters: [{ kind: 'unread', value: null }, { kind: 'favorites', value: null }] }], ['the Favorites tab', { view: 'Favorites' }], ['the page of a collection opened from the Favorites tab', { view: seriesView('saga', 'Favorites') }], ['a folder opened from the Favorites tab', { view: folderView('Manga', 'Favorites') }], ['a collection opened from a folder opened from the Favorites tab', { view: seriesView('saga', folderView('Manga', 'Favorites')) }]]) {
    const a = book('a', { favorite: true }), b = book('b', { favorite: true }), page = loadHeart({ books: [a, b], favorites: ['a', 'b'], ...options });
    page.toggleFavorite(a); assert.equal(page.state.favorites.has('a'), false, name); page.tick(120);
    page.toggleFavorite(b); assert.equal(page.state.favorites.has('b'), true, name + ': the second click, 120 ms later, is ignored'); assert.equal(b.favorite, true); assert.equal(page.calls.requests.length, 1, 'no request for it'); assert.equal(page.calls.rendered, 1);
    page.tick(400); page.toggleFavorite(b); assert.equal(page.state.favorites.has('b'), false, name + ': after the moment a click works again'); assert.equal(page.calls.requests.length, 2);
    await page.settle();
  }
});
test('the moment of ignoring starts only for a heart taken off in such a view: a heart that is given, or taken off in an ordinary view, starts none', () => {
  const a = book('a'), b = book('b', { favorite: true }), c = book('c', { favorite: true });
  const given = loadHeart({ books: [a, b], favorites: ['b'], filters: [{ kind: 'favorites', value: null }] }); given.toggleFavorite(a); given.toggleFavorite(b); assert.equal(given.state.favorites.has('b'), false, 'a heart given first: the next click is not ignored');
  const ordinary = loadHeart({ books: [b, c], favorites: ['b', 'c'] }); ordinary.toggleFavorite(b); ordinary.toggleFavorite(c); assert.equal(ordinary.state.favorites.has('c'), false, 'an ordinary view: both come off');
  const other = loadHeart({ books: [b, c], favorites: ['b', 'c'], view: 'All books', filters: [{ kind: 'unread', value: null }] }); other.toggleFavorite(b); other.toggleFavorite(c); assert.equal(other.state.favorites.has('c'), false, 'another filter: both come off');
  const home = loadHeart({ books: [b, c], favorites: ['b', 'c'], view: 'Home' }); home.toggleFavorite(b); home.toggleFavorite(c); assert.equal(home.state.favorites.has('c'), false, 'Home: both come off');
  for (const [name, view] of [['a collection opened from All Books', seriesView('saga')], ['a collection opened from a folder\'s tab', seriesView('saga', 'folder:Manga')], ['a collection opened from the host\'s tab', seriesView('saga', 'host')], ['a folder opened from the host\'s tab', folderView('Manga', 'host')]]) { const page = loadHeart({ books: [b, c], favorites: ['b', 'c'], view }); page.toggleFavorite(b); page.toggleFavorite(c); assert.equal(page.state.favorites.has('c'), false, name + ': no card leaves, both come off'); }
});
test('a heart that the server refuses is put back (once), unless the person has already changed it again; a heart that the server takes stays', async () => {
  const a = book('a'), refused = loadHeart({ books: [a], fail: 'This can only be changed on the computer that shares the library.' });
  refused.toggleFavorite(a); assert.equal(a.favorite, true); await refused.settle();
  assert.equal(refused.state.favorites.has('a'), false, 'put back'); assert.equal(a.favorite, false); assert.equal(refused.calls.rendered, 2, 'drawn again'); assert.deepEqual(refused.calls.toasts, ['This can only be changed on the computer that shares the library.']);
  const b = book('b', { favorite: true }), gone = loadHeart({ books: [b], favorites: ['b'], fail: 'no connection' });
  gone.toggleFavorite(b); assert.equal(b.favorite, false); await gone.settle(); assert.equal(gone.state.favorites.has('b'), true, 'a heart that was refused coming off is put back on'); assert.equal(b.favorite, true);
  const c = book('c'), again = loadHeart({ books: [c], fail: [true, false] }); again.toggleFavorite(c); again.toggleFavorite(c); await again.settle();
  assert.equal(again.state.favorites.has('c'), false, 'toggled twice, the first answer refused and the second taken: the last word of the person stands'); assert.equal(c.favorite, false); assert.equal(again.calls.rendered, 2, 'and nothing is drawn again for the refusal of the first');
  const d = book('d'), taken = loadHeart({ books: [d] }); taken.toggleFavorite(d); await taken.settle(); assert.equal(d.favorite, true); assert.equal(taken.calls.rendered, 1); assert.deepEqual(taken.calls.toasts, []);
});
test('wired: the heart button hands over to toggleFavorite, and nothing else in the card changes the hearts', () => {
  assert.ok(src.includes("fav.onclick=e=>{e.stopPropagation();toggleFavorite(book);};"));
  assert.equal(src.split('state.favorites.add(').length - 1, 2, 'hearts are given in toggleFavorite (two lines: the rollback is the other)');
});
