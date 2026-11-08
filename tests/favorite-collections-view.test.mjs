// Run with: node --test
// Favorite collections and "Change reading orientation for all books" (1.9.11), the page: the rules of favorite-collections.js and bulk-layout.js, and the real functions cut out of src.js and run against stand-ins
// (what the Favorites tab and the Favorites filter let through, the heart of a collection, the change of many books); the menus, the pop-up and the README are pinned.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as fav from '../src/renderer/favorite-collections.js';
import * as bulk from '../src/renderer/bulk-layout.js';
import * as filtersModule from '../src/renderer/filters.js';
import { scopeRoot } from '../src/renderer/view-scope.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), readme = read('../README.md');

// ---------------------------------------------------------------------------------------------------- the rules
test('favorite collections: the keys the computer sends, series and collections of the person\'s apart', () => {
  assert.deepEqual([...fav.adoptFavoriteCollections(['s:batman', 'u:c1', 'x:no', 5, null, 's:', 'u:'])].sort(), ['s:batman', 'u:c1']); assert.equal(fav.adoptFavoriteCollections(undefined).size, 0); assert.equal(fav.adoptFavoriteCollections('s:a').size, 0);
  const set = fav.adoptFavoriteCollections(['s:batman', 'u:c1']);
  assert.ok(fav.isFavoriteSeries(set, 'batman') && !fav.isFavoriteSeries(set, 'c1') && !fav.isFavoriteSeries(set, '') && !fav.isFavoriteSeries(set, undefined) && !fav.isFavoriteSeries(new Set(), 'batman') && !fav.isFavoriteSeries(undefined, 'batman'));
  assert.ok(fav.isFavoriteCollection(set, 'c1') && !fav.isFavoriteCollection(set, 'batman') && !fav.isFavoriteCollection(null, 'c1')); assert.equal(fav.seriesFavoriteKey('batman'), 's:batman'); assert.equal(fav.collectionFavoriteKey('c1'), 'u:c1');
});

test('the Favorites filter with a filter on: only the favorite series become collection cards, the books of the others stay one by one; a favorite series of one book is that book', () => {
  const seriesOf = book => (book.series ? { key: book.series } : null), group = (books, split) => {
    const by = new Map(); for (const book of books) { if (!seriesOf(book) || split.has(seriesOf(book).key)) continue; if (!by.has(book.series)) by.set(book.series, []); by.get(book.series).push(book); }
    const collections = [...by].filter(([, list]) => list.length >= 2).map(([key, list]) => ({ key, name: key, books: list })), grouped = new Set(collections.flatMap(item => item.books));
    return { collections, singles: books.filter(book => !grouped.has(book)) };
  };
  const books = [{ id: 'b1', series: 'batman' }, { id: 'b2', series: 'batman' }, { id: 'z1', series: 'zelda' }, { id: 'z2', series: 'zelda' }, { id: 'l1', series: 'lone' }, { id: 'x' }];
  const result = fav.groupFavoriteSeries(books, new Set(['s:batman', 's:lone']), new Set(), seriesOf, group);
  assert.deepEqual(result.collections.map(item => [item.key, item.books.map(book => book.id)]), [['batman', ['b1', 'b2']]], 'batman is a card; zelda (not a favorite) is not');
  assert.deepEqual(result.singles.map(book => book.id).sort(), ['l1', 'x', 'z1', 'z2'], 'the books of zelda one by one, the lone book of a favorite series as it is');
  assert.deepEqual(fav.groupFavoriteSeries(books, new Set(['s:batman']), new Set(['batman']), seriesOf, group).collections, [], 'a series that was split apart is not a card');
  assert.deepEqual(fav.groupFavoriteSeries(books, new Set(), new Set(), seriesOf, group).collections, []); assert.deepEqual(fav.groupFavoriteSeries(null, new Set(['s:a']), new Set(), seriesOf, group), { collections: [], singles: [] });
});

test('the collections of the person\'s that are favorites stand in the list: all of them, or with other filters on those with a book that passes', () => {
  const collections = [{ id: 'c1', name: 'A' }, { id: 'c2', name: 'B' }, { id: 'c3', name: 'C' }], favorites = new Set(['u:c1', 'u:c3', 's:c2']), books = { c1: [{ id: 1, read: true }], c2: [{ id: 2, read: false }], c3: [{ id: 3, read: false }, { id: 4, read: true }] };
  const booksOf = collection => books[collection.id];
  assert.deepEqual(fav.favoritePosters(collections, favorites).map(item => item.id), ['c1', 'c3'], 'a series key is not a collection of the person\'s'); assert.deepEqual(fav.favoritePosters(collections, new Set()), []); assert.deepEqual(fav.favoritePosters(null, favorites), []); assert.deepEqual(fav.favoritePosters(collections, undefined), []);
  assert.deepEqual(fav.favoritePosters(collections, favorites, { booksOf, passes: book => !book.read }).map(item => item.id), ['c3'], 'with "Unread" on: the collection with an unread book');
  assert.deepEqual(fav.favoritePosters(collections, favorites, { booksOf, passes: () => true }).map(item => item.id), ['c1', 'c3']); assert.deepEqual(fav.favoritePosters([{ id: 'c1', name: 'A' }], favorites, { booksOf: () => [], passes: () => true }), [], 'an empty collection has nothing that passes');
});

test('bulk layout: the twelve orientations as the reader lists them, the one to start on, the host\'s books apart, what to tell the person', () => {
  const options = [...html.matchAll(/<option value="([a-z-]+)"[^>]*>([^<]+)<\/option>/g)].map(match => [match[1], match[2]]), readerList = html.match(/<select class="reader-layout" id="reader-layout"[^>]*>([\s\S]*?)<\/select>/)[1];
  const chooseable = [...readerList.matchAll(/<option value="([a-z-]+)"(?![^>]*hidden)[^>]*>([^<]+)<\/option>/g)].map(match => [match[1], match[2]]);
  assert.deepEqual(bulk.ORIENTATIONS.map(item => item[0]), chooseable.map(item => item[0]), 'the same ten, in the same order, with the same names, as the reader\'s list (without Puzzle Book and the scrolling layout)'); assert.ok(options.length >= 12); assert.equal(bulk.ORIENTATIONS.length, 12);
  assert.equal(bulk.orientationLabel('manga-offset'), '2 Pages - Manga Offset'); assert.equal(bulk.orientationLabel('nope'), 'nope'); assert.ok(bulk.isOrientation('spread') && !bulk.isOrientation('puzzle') && !bulk.isOrientation('single') && !bulk.isOrientation('continuous'));
  const chosen = layout => ({ layout, layoutSet: true });
  assert.equal(bulk.commonOrientation([chosen('manga'), chosen('manga')]), 'manga'); assert.equal(bulk.commonOrientation([chosen('manga'), chosen('spread')]), '', 'they differ'); assert.equal(bulk.commonOrientation([chosen('manga'), { layout: 'manga', layoutSet: false }]), '', 'one was never given a layout: what it shows is a default');
  assert.equal(bulk.commonOrientation([chosen('puzzle')]), '', 'Puzzle Book is not offered'); assert.equal(bulk.commonOrientation([]), ''); assert.equal(bulk.commonOrientation(undefined), '');
  assert.deepEqual(bulk.splitBookIds([{ id: 'a1' }, { id: 'hdeadbeef12345678' }, { id: 'a1' }, { id: 'b2' }, { id: 'h12' }, null, {}]), { local: ['a1', 'b2', 'h12'], hosted: ['hdeadbeef12345678'] }, 'a shared library\'s id is h and eight hex digits or more');
  assert.equal(bulk.orientationNote([{ format: 'EPUB' }, { format: 'pdf' }, { format: 'MOBI' }], 'reading-mode'), '2 books are text books and have no pages to read picture by picture: they will show in Fit to Height.'); assert.equal(bulk.orientationNote([{ format: 'FB2' }], 'manga-reading-mode'), '1 book is a text book and has no pages to read picture by picture: it will show in Fit to Height.');
  assert.equal(bulk.orientationNote([{ format: 'EPUB' }], 'spread'), '', 'only the Animation Modes need pictures'); assert.equal(bulk.orientationNote([{ format: 'PDF' }, { format: 'CBZ' }], 'reading-mode'), '');
  assert.equal(bulk.changeSummary('2 Pages', 3, 0), 'Reading orientation of 3 books changed to 2 Pages.'); assert.equal(bulk.changeSummary('2 Pages', 1, 0), 'Reading orientation of 1 book changed to 2 Pages.'); assert.equal(bulk.changeSummary('2 Pages', 2, 1), 'Reading orientation of 2 books changed to 2 Pages. 1 book could not be changed.'); assert.equal(bulk.changeSummary('2 Pages', 0, 3), 'No book could be changed (3 books could not be reached).');
});

// ---------------------------------------------------------------------------------------------------- the real functions, cut out of src.js
function functionSource(name, prefix = 'function ') {
  const start = src.indexOf(prefix + name + '('); assert.ok(start >= 0, name + ' is in src.js');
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
function lineStartingWith(text) { const start = src.indexOf(text); assert.ok(start >= 0, text + ' is in src.js'); return src.slice(start, src.indexOf('\n', start)); }
const constLine = name => lineStartingWith('const ' + name + '=');
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.className = ''; this.textContent = ''; this.hidden = false; this.classes = new Set(); this.dataset = {}; this.classList = { toggle: (name, on) => { if (on === undefined ? !this.classes.has(name) : on) this.classes.add(name); else this.classes.delete(name); }, add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name) }; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
}
function load({ books = [], favorites = [], collectionFavorites = [], noField = false, filters = [], view = 'All books', local = true, userCollections = [], requestImpl = null, dialog = null } = {}) {
  const calls = { rendered: 0, requests: [], toasts: [], dialogs: [] }, series = book => (book.series ? { key: book.series } : null);
  const state = { books, favorites: new Set(favorites), filters, view, userCollections, ...(noField ? {} : { favoriteCollections: new Set(collectionFavorites) }) };
  const request = async (url, options) => { calls.requests.push([options?.method || 'GET', url, options?.body ? JSON.parse(options.body) : undefined]); if (requestImpl) return requestImpl(url, options, state); return {}; };
  const body = [
    constLine('scopeTest'), 'const parseFolderView=()=>null;const bookInFolder=()=>true;', functionSource('matchesFilter'), constLine('filterCount'), constLine('isDownloaded'), 'const filterSets=()=>({unread:new Set(),reading:new Set(),finished:new Set(),format:new Map(),length:new Map()});', 'const duplicateIdsHere=()=>new Set();',
    'let heartClicksOffUntil=0;', constLine('heartRemovesCard'), functionSource('toggleCollectionFavorite'), functionSource('makeCollectionHeart'),
    constLine('booksNowOf'), functionSource('changeOrientationOf', 'async function '), functionSource('changeOrientationForAll', 'async function '),
    'return { scopeTest, matchesFilter, filterCount, toggleCollectionFavorite, makeCollectionHeart, booksNowOf, changeOrientationOf, changeOrientationForAll, state, setOff: ms => { heartClicksOffUntil = Date.now() + ms; } };',
  ].join('\n');
  const names = ['state', 'seriesOf', 'isLocalApp', 'hasKind', 'scopeRoot', 'isBrowseView', 'render', 'request', 'toast', 'document', 'openOrientationDialog', 'splitBookIds', 'orientationLabel', 'changeSummary', 'scopeName', 'scopeBooks'];
  const values = [state, series, local, filtersModule.hasKind, scopeRoot, () => true, () => { calls.rendered++; }, request, text => calls.toasts.push(text), { createElement: tag => new Element(tag) }, async options => { calls.dialogs.push(options.name + ':' + options.books.map(book => book.id).join()); return dialog; }, bulk.splitBookIds, bulk.orientationLabel, bulk.changeSummary, () => '', () => state.books];
  const api = new Function(...names, body)(...values);
  return { ...api, calls, state };
}
const book = (id, extra = {}) => ({ id, title: id, format: 'PDF', ...extra });

test('the Favorites tab and the Favorites filter let the books of a favorite series through, with no heart on them; the other books only with a heart', () => {
  const books = [book('b1', { series: 'batman' }), book('b2', { series: 'batman' }), book('z1', { series: 'zelda' }), book('h1', { series: 'zelda' }), book('x')];
  const page = load({ books, favorites: ['h1'], collectionFavorites: ['s:batman', 'u:c1'] }), tab = page.scopeTest('Favorites');
  assert.deepEqual(books.filter(tab).map(item => item.id), ['b1', 'b2', 'h1'], 'the two books of batman (no heart) and the book with a heart'); assert.ok(books.every(item => !page.state.favorites.has(item.id) || item.id === 'h1'), 'no heart was given to the books of batman');
  assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'favorites', value: null })).map(item => item.id), ['b1', 'b2', 'h1'], 'the filter lets the same through');
  const plain = load({ books, favorites: ['h1'], noField: true }); assert.deepEqual(books.filter(plain.scopeTest('Favorites')).map(item => item.id), ['h1'], 'a page that has no favorite collections (the field is not there yet): hearts only');
  const empty = load({ books, favorites: ['h1'], collectionFavorites: [] }); assert.deepEqual(books.filter(empty.scopeTest('Favorites')).map(item => item.id), ['h1']);
  assert.deepEqual(books.filter(load({ books, collectionFavorites: ['s:zelda'] }).scopeTest('Favorites')).map(item => item.id), ['z1', 'h1'], 'a book with no series is never "s:undefined"');
});

test('a series whose key is "undefined" is a series, and a book that is in no series is not that one', () => {
  const books = [book('u1', { series: 'undefined' }), book('u2', { series: 'undefined' }), book('x')], page = load({ books, collectionFavorites: ['s:undefined'] });
  assert.deepEqual(books.filter(page.scopeTest('Favorites')).map(item => item.id), ['u1', 'u2'], 'the two books of the series called undefined'); assert.deepEqual(books.filter(item => page.matchesFilter(item, { kind: 'favorites', value: null })).map(item => item.id), ['u1', 'u2']);
  const none = load({ books: [book('x'), book('y')], collectionFavorites: ['s:undefined'] }); assert.deepEqual(none.state.books.filter(none.scopeTest('Favorites')), [], 'a book of no series is never "s:undefined"');
});

test('a favorite collection of yours with no book in the library is still in the list when no other filter is on (and only then is it asked for a book that passes)', () => {
  const collections = [{ id: 'c1', name: 'Empty' }, { id: 'c2', name: 'Full' }], favorites = new Set(['u:c1', 'u:c2']), booksOf = collection => (collection.id === 'c2' ? [{ id: 'b', read: false }] : []);
  assert.deepEqual(fav.favoritePosters(collections, favorites, {}).map(item => item.id), ['c1', 'c2'], 'no other filter: both, the empty one too');
  assert.deepEqual(fav.favoritePosters(collections, favorites, { booksOf, passes: book => !book.read }).map(item => item.id), ['c2'], 'with a filter on: the one with a book that passes');
  assert.ok(src.includes("favoritePosters(state.userCollections,state.favoriteCollections,otherFilters.length?{booksOf:collection=>collectionBooks(state.books,collection),passes:book=>matchesFilters(otherFilters,filter=>matchesFilter(book,filter))}:{})"));
});

test('the count of the Favorites filter: the books it lets through and the favorite collections of the person\'s (only on the computer that has them), so that the row is there when only a collection is a favorite', () => {
  const books = [book('b1', { series: 'batman' }), book('b2', { series: 'batman' }), book('h1')], userCollections = [{ id: 'c1' }, { id: 'c2' }];
  assert.equal(load({ books, favorites: ['h1'], collectionFavorites: ['s:batman', 'u:c1'], userCollections }).filterCount('favorites'), 4, '2 books of batman + 1 heart + 1 collection');
  assert.equal(load({ books, favorites: ['h1'], collectionFavorites: ['s:batman', 'u:c1'], userCollections, local: false }).filterCount('favorites'), 3, 'a phone browser has no collections of the person\'s');
  assert.equal(load({ books, collectionFavorites: ['u:c2'], userCollections }).filterCount('favorites'), 1, 'only a collection is a favorite: the row is there'); assert.equal(load({ books, favorites: ['h1'], userCollections, noField: true }).filterCount('favorites'), 1); assert.equal(load({ books }).filterCount('favorites'), 0);
  assert.equal(load({ books, collectionFavorites: ['u:gone'], userCollections }).filterCount('favorites'), 0, 'a collection that is gone is not counted');
});

test('the heart of a collection: filled when it is a favorite, a click on it makes it one (or not) and is saved; it does not open the collection; another computer cannot press it', () => {
  const page = load(); let stopped = 0;
  const off = page.makeCollectionHeart('s:batman', 'Batman'); assert.equal(off.textContent, '♡'); assert.equal(off.className, 'favorite-btn collection-favorite-btn'); assert.equal(off.attributes['aria-pressed'], 'false'); assert.match(off.title, /Make the Batman collection a favorite/); assert.equal(off.hidden, false); assert.equal(off.attributes['aria-label'], off.title);
  off.onclick({ stopPropagation() { stopped++; } }); assert.equal(stopped, 1, 'the click stops here: the card behind it is not opened'); assert.deepEqual([...page.state.favoriteCollections], ['s:batman']); assert.equal(page.calls.rendered, 1); assert.deepEqual(page.calls.requests, [['PUT', '/api/favorite-collections', { key: 's:batman', favorite: true }]]);
  const on = page.makeCollectionHeart('s:batman', 'Batman'); assert.equal(on.textContent, '♥'); assert.ok(on.classes.has('is-favorite')); assert.equal(on.attributes['aria-pressed'], 'true'); assert.match(on.title, /Take the Batman collection off the favorites/);
  assert.equal(load({ local: false }).makeCollectionHeart('s:batman', 'Batman').hidden, true, 'a phone browser cannot change the favorites of the collections'); assert.equal(load({ noField: true }).makeCollectionHeart('u:c1', 'Mine').attributes['aria-pressed'], 'false', 'a page without the field yet');
});

test('toggling a collection: a new set each time, not the books\' hearts, taken off at once in a favorites-only list (the next click is ignored), put back when the computer refuses', async () => {
  const page = load({ collectionFavorites: ['s:a'], favorites: ['h1'], view: 'Favorites' }), before = page.state.favoriteCollections, hearts = page.state.favorites;
  page.toggleCollectionFavorite('u:c1'); assert.notEqual(page.state.favoriteCollections, before, 'a new set (the memo of the duplicates looks at it)'); assert.deepEqual([...page.state.favoriteCollections].sort(), ['s:a', 'u:c1']); assert.equal(page.state.favorites, hearts, 'the hearts of books are not touched'); assert.deepEqual([...page.state.favorites], ['h1']);
  page.toggleCollectionFavorite('s:a'); assert.deepEqual([...page.state.favoriteCollections], ['u:c1'], 'taken off'); assert.equal(page.calls.rendered, 2); assert.deepEqual(page.calls.requests.map(item => item[2]), [{ key: 'u:c1', favorite: true }, { key: 's:a', favorite: false }]);
  page.toggleCollectionFavorite('u:c1'); assert.deepEqual([...page.state.favoriteCollections], ['u:c1'], 'a second click at once is ignored (the card under the pointer is the next one)'); assert.equal(page.calls.requests.length, 2);
  const list = load({ collectionFavorites: ['s:a'], view: 'All books', filters: [{ kind: 'unread', value: null }] }); list.toggleCollectionFavorite('s:a'); list.toggleCollectionFavorite('s:b'); assert.deepEqual([...list.state.favoriteCollections], ['s:b'], 'no favorites-only list: no pause');
  const refused = load({ collectionFavorites: [], requestImpl: async () => { throw new Error('The favorite collections can only be changed on the computer that has the library.'); } }); refused.toggleCollectionFavorite('s:z'); await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(refused.state.favoriteCollections.has('s:z'), false, 'put back'); assert.equal(refused.calls.rendered, 2); assert.deepEqual(refused.calls.toasts, ['The favorite collections can only be changed on the computer that has the library.']);
});

test('changing the orientation of many books: the books of this computer in one request, the shared library\'s one by one; what was changed is put in the list in one go, the page is drawn again, the person is told', async () => {
  const hosted = ['h' + 'a'.repeat(8), 'h' + 'b'.repeat(8), 'h' + 'c'.repeat(8)], books = [book('a1', { layout: 'single-fit' }), book('a2', { layout: 'manga', layoutSet: true }), ...hosted.map(id => book(id)), book('other')];
  const page = load({ books, requestImpl: async (url, options) => { const body = JSON.parse(options.body); if (url === '/api/books/layout') return { layout: body.layout, updated: body.ids.filter(id => id !== 'gone').map(id => ({ id, layout: body.layout, layoutSet: true, layoutAt: 777 })), missing: body.ids.filter(id => id === 'gone') }; if (url.endsWith(hosted[1] + '/layout')) throw new Error('The shared library cannot be reached right now.'); return { id: url, layout: body.layout }; } });
  const stateBooks = page.state.books; await page.changeOrientationForAll([books[0], books[1], ...books.slice(2, 5), { id: 'a1' }, { id: 'gone' }], 'spread-offset');
  assert.deepEqual(page.calls.requests.map(item => item[0] + ' ' + item[1]), ['PUT /api/books/layout', ...hosted.map(id => 'PUT /api/book/' + id + '/layout')], 'one request for the books here, one each for the host\'s'); assert.deepEqual(page.calls.requests[0][2], { layout: 'spread-offset', ids: ['a1', 'a2', 'gone'] }, 'no id twice');
  assert.notEqual(page.state.books, stateBooks, 'the list was replaced once'); const byId = Object.fromEntries(page.state.books.map(item => [item.id, item]));
  assert.deepEqual([byId.a1.layout, byId.a1.layoutSet, byId.a1.layoutAt], ['spread-offset', true, 777]); assert.equal(byId.a2.layout, 'spread-offset'); assert.equal(byId[hosted[0]].layout, 'spread-offset'); assert.equal(byId[hosted[2]].layout, 'spread-offset'); assert.equal(byId[hosted[0]].layoutSet, true);
  assert.equal(byId[hosted[1]].layout, undefined, 'a book the host could not be reached for is as it was'); assert.equal(byId.other.layout, undefined, 'a book that was not named is as it was'); assert.equal(stateBooks[0].layout, 'single-fit', 'the old objects are not changed (the cards hold them)');
  assert.equal(page.calls.rendered, 1); assert.deepEqual(page.calls.toasts, ['Reading orientation of 4 books changed to 2 Pages - Offset. 2 books could not be changed.'], 'a1, a2 and two of the host\'s were changed; the one that was missing and the one the host could not be reached for were not');
});

test('more than 2000 books are sent in chunks of 2000, what the computer does not take is counted, a chunk that fails after others went through leaves those changed and counts the rest', async () => {
  const books = Array.from({ length: 4500 }, (_, i) => book('b' + i)), sizes = [];
  const page = load({ books, requestImpl: async (url, options) => { const body = JSON.parse(options.body); sizes.push(body.ids.length); return { layout: body.layout, updated: body.ids.map(id => ({ id, layout: body.layout, layoutAt: 5 })), missing: [] }; } });
  await page.changeOrientationForAll(books, 'manga'); assert.deepEqual(sizes, [2000, 2000, 500]); assert.equal(page.state.books.filter(item => item.layout === 'manga').length, 4500); assert.deepEqual(page.calls.toasts, ['Reading orientation of 4500 books changed to 2 Pages - Manga.']);
  let n = 0; const partial = load({ books, requestImpl: async (url, options) => { if (++n === 2) throw new Error('The connection was lost.'); const body = JSON.parse(options.body); return { updated: body.ids.filter(id => id !== 'b5').map(id => ({ id, layout: 'manga', layoutAt: 5 })), missing: n === 1 ? ['b5'] : [] }; } });
  await partial.changeOrientationForAll(books, 'manga'); assert.equal(partial.state.books.filter(item => item.layout === 'manga').length, 1999 + 500 * 0, 'the first chunk (minus the one the computer did not find) is changed'); assert.deepEqual(partial.calls.toasts, ['Reading orientation of 1999 books changed to 2 Pages - Manga. 2501 books could not be changed.'], '1 not found + the 2500 that were not sent');
  const refused = load({ books, requestImpl: async () => { throw new Error('No.'); } }); await refused.changeOrientationForAll(books.slice(0, 10), 'manga'); assert.deepEqual(refused.calls.toasts, ['No.']);
});

test('an empty collection whose books are away says so; the pop-up says "book" for one', async () => {
  const away = load({ books: [], dialog: 'manga' }); await away.changeOrientationOf('Mine', () => [], null, 5); assert.deepEqual(away.calls.toasts, ['The books of this collection are not available now: the library they come from is not connected.']); assert.equal(away.calls.dialogs.length, 0);
  assert.ok(src.includes("count===1?'Choose how the book of '+quoted(name)+' is shown when read.':'Choose how the '+count+' books of '+quoted(name)+' are shown when read.'"));
  assert.ok(src.includes("cover.addEventListener('keydown',event=>{if(event.target&&event.target!==cover)return;if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});"), 'Enter and Space on the heart of a poster are the heart\'s');
  assert.ok(css.includes('max-height:min(52vh,380px);overflow-y:auto;overscroll-behavior:contain;margin-top:14px') && css.includes('.collection-cover .collection-badge{box-sizing:border-box;max-width:calc(100% - var(--badge,27px) - var(--badge-edge,7px) * 3)'), 'the list scrolls in a short window; the badge keeps clear of the heart');
});

test('changing the orientation: nothing is sent when the person cancels, the page is left alone when the computer refuses, and an empty collection says so', async () => {
  const books = [book('a1'), book('a2')], cancelled = load({ books, dialog: null }); await cancelled.changeOrientationOf('Mine', () => cancelled.booksNowOf(books), null); assert.deepEqual(cancelled.calls.dialogs, ['Mine:a1,a2']); assert.equal(cancelled.calls.requests.length, 0); assert.equal(cancelled.calls.rendered, 0);
  const chosen = load({ books, dialog: 'manga', requestImpl: async (url, options) => ({ updated: JSON.parse(options.body).ids.map(id => ({ id, layout: 'manga', layoutAt: 1 })), missing: [] }) }); await chosen.changeOrientationOf('Mine', () => chosen.booksNowOf([{ id: 'a1' }, { id: 'a2' }, { id: 'removed' }]), null);
  assert.deepEqual(chosen.calls.dialogs, ['Mine:a1,a2'], 'the books are the ones that are in the library now'); assert.deepEqual(chosen.calls.requests[0][2], { layout: 'manga', ids: ['a1', 'a2'] }); assert.deepEqual(chosen.calls.toasts, ['Reading orientation of 2 books changed to 2 Pages - Manga.']);
  const refused = load({ books, dialog: 'manga', requestImpl: async () => { throw new Error('Only the computer that has the library can do that.'); } }); await refused.changeOrientationOf('Mine', () => books, null); assert.equal(refused.calls.rendered, 0, 'nothing was changed: nothing is drawn'); assert.deepEqual(refused.calls.toasts, ['Only the computer that has the library can do that.']);
  const none = load({ books: [], dialog: 'manga' }); await none.changeOrientationOf('Empty', () => [], null); assert.deepEqual(none.calls.toasts, ['There are no books in this collection to change.']); assert.equal(none.calls.dialogs.length, 0);
});

// ---------------------------------------------------------------------------------------------------- the menus, the pop-up, the page
test('wired: both kinds of collection card have the heart and the orientation item (the long label wraps, Delete stays last, a phone browser does not see it); the pop-up is in the page', () => {
  assert.ok(src.includes("cover.append(collage,makeCollectionHeart('s:'+collection.key,collection.name));"), 'the series card'); assert.ok(src.includes("cover.append(makeCollectionHeart('u:'+collection.id,collection.name));"), 'the collection of the person\'s');
  assert.ok(src.includes("const orientation=addOption('Change reading orientation for all books',()=>changeOrientationOf(collection.name,()=>booksNowOf(collection.books),more));orientation.classList.add('book-menu-wrap');orientation.hidden=!isLocalApp;"));
  assert.ok(src.includes("addOption('Rename collection','',()=>renameUserCollection(collection,more));addOption('Change reading orientation for all books','book-menu-wrap',()=>changeOrientationOf(collection.name,()=>collectionBooks(state.books,collection),more,Array.isArray(collection.bookIds)?collection.bookIds.length:0));addOption('Delete collection','book-menu-remove',()=>deleteUserCollection(collection,more));"));
  assert.ok(src.indexOf("addOption('Open collection',open);") < src.indexOf("const orientation=addOption(") && src.indexOf("const orientation=addOption(") < src.indexOf("addOption('Split apart collection'"), 'Open, the orientation, Split apart');
  assert.match(html, /<div class="backdrop" id="orientation-backdrop"><section class="dialog orientation-dialog" role="dialog" aria-modal="true" aria-labelledby="orientation-heading">[\s\S]*id="orientation-list" role="radiogroup"[\s\S]*id="orientation-note" role="status" hidden[\s\S]*id="orientation-cancel"[\s\S]*id="orientation-apply" type="button" disabled>Change orientation</);
  assert.ok(css.includes('.orientation-dialog{width:min(460px,100%)}') && css.includes('.orientation-item[aria-checked="true"]') && css.includes('.orientation-note[hidden]{display:none}'));
  assert.ok(src.includes("import { adoptFavoriteCollections, groupFavoriteSeries, favoritePosters } from './favorite-collections.js';") && src.includes("import { ORIENTATIONS, orientationLabel, commonOrientation, orientationNote, splitBookIds, changeSummary } from './bulk-layout.js';"));
});

test('wired: the field is adopted when the library loads and when it is pushed, the split of a series says what is left, the list and the cards know the posters, and no book is hearted for a collection', () => {
  assert.ok(src.includes("favorites: new Set(), favoriteCollections: new Set(), expandedFolders"));
  assert.ok(src.includes("state.favoriteCollections=adoptFavoriteCollections(data.favoriteCollections);if(!adoptSavedFilterCache(data.filterCache))buildFilterCache();requestCountsForFilters();render();refreshDuplicates();") && src.includes("if(Array.isArray(data.favoriteCollections))state.favoriteCollections=adoptFavoriteCollections(data.favoriteCollections);if(!adoptSavedFilterCache"));
  assert.ok(src.includes("if(Array.isArray(result.favoriteCollections))state.favoriteCollections=adoptFavoriteCollections(result.favoriteCollections);render();toast(split?"));
  assert.ok(src.includes("const favoritesList=allBooksList&&!query&&(scopeRoot(state.view)==='Favorites'||(isBrowseView()&&hasKind(state.filters,'favorites')))"), 'in the Favorites tab, on a page opened from it, and with the Favorites filter; no search'); assert.ok(src.includes("(state.view==='Favorites'||scopeView()==='All books')&&!hasKind(state.filters,'duplicates')?favoritePosters(state.userCollections,state.favoriteCollections,otherFilters.length?{booksOf:"), 'the posters: in Favorites and All Books, in every order, not with the duplicates; all of them unless other filters are on');
  assert.ok(src.includes("else{renderSortedBooks(visible,sort);drawFavoritePosters(favoritePosterList);}}") && src.includes("content.prepend(section);"), 'the other orders have the posters in a section above the books');
  assert.ok(src.includes("matchesFilters(otherFilters,filter=>matchesFilter(book,filter))"), 'with other filters on, a collection stays when a book of it passes them'); assert.ok(src.includes("$('book-total').textContent+=' · '+favoritePosterList.length+"));
  assert.ok(src.includes("const grouped=collections?groupIntoCollections(books,state.splitCollections):favorites?groupFavoriteSeries(books,state.favoriteCollections,state.splitCollections,seriesOf,groupIntoCollections):{collections:[],singles:books},items=[...grouped.collections.map(collection=>({name:collection.name,collection})),...posters.map(collection=>({name:collection.name,poster:collection})),...grouped.singles"));
  assert.equal(src.split('state.favorites.add(').length - 1, 2, 'a collection is not a heart: the hearts of books are given in the two places they were'); assert.ok(!/state\.favorites\b/.test(functionSource('toggleCollectionFavorite')), 'and toggleCollectionFavorite never touches state.favorites');
  assert.ok(!functionSource('toggleCollectionFavorite').includes('/api/book/'), 'nor sends a book\'s heart');
  assert.ok(src.includes("memo.favoriteCollections===state.favoriteCollections)return memo.ids;") && src.includes("favorites:state.favorites,size:state.favorites.size,favoriteCollections:state.favoriteCollections,ids};"), 'the duplicates of a tab are worked out again when the favorite collections change');
});

test('README: what the favorite collections and the orientation of a collection are', () => {
  assert.match(readme, /Favorite collections \(1\.9\.11\)/); assert.match(readme, /Change reading orientation for all books/); assert.match(readme, /one card/i);
  for (const phrase of ['Favorites (only the books with a filled heart, the same ones the Favorites tab lists; a book that is un-favorited while this filter is on leaves the view at once', 'second click of a double click is ignored', 'Favorites is read live from the hearts']) assert.ok(readme.includes(phrase), phrase);
});
