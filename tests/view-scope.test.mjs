// Run with: node --test
// A page opened from a tab that shows only some of the books (the Favorites tab, the tab of a library folder, the tab of the host's library) holds the books of that tab: a collection of series opened from a card, a folder opened from a folder card.
// Reported: two of the three "Legend of Zelda, The" guides had a heart; the Favorites tab showed them as one collection of 2 books, and opening it listed all three (the one without a heart too).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { seriesView, parseSeriesView, folderView, parseFolderView, scopeRoot } from '../src/renderer/view-scope.js';
import { inFolder } from '../src/renderer/book-folders.js';
import { backFallback, createViewHistory } from '../src/renderer/view-history.js';
import { groupIntoCollections, seriesOf } from '../src/renderer/collections.js';
import { collectionIdOfView, findCollection } from '../src/renderer/user-collections.js';
import { hasKind } from '../src/renderer/filters.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');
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
const constLine = name => { const start = src.indexOf('const ' + name + '='); assert.ok(start >= 0, name + ' is in src.js'); return src.slice(start, src.indexOf('\n', start)); };

const book = (id, title, extra = {}) => ({ id, title, filename: title + '.pdf', folder: '', ...extra });
const ZELDA = [book('prima', 'Legend of Zelda, The - Ocarina of Time - Prima'), book('versus', 'Legend of Zelda, The - Ocarina of Time - Versus'), book('wind', 'Legend of Zelda, The - Wind Waker - Nintendo Players Guide')];

test('the name of a collection page carries the tab it was opened from, and reads back', () => {
  assert.equal(seriesView('saga'), 'collection:saga', 'from All Books: the name it always had');
  assert.equal(seriesView('saga', ''), 'collection:saga');
  assert.equal(seriesView('legend of zelda the', 'Favorites'), 'collection:legend%20of%20zelda%20the@Favorites');
  assert.deepEqual(parseSeriesView('collection:legend%20of%20zelda%20the'), { key: 'legend of zelda the', scope: '' });
  assert.deepEqual(parseSeriesView('collection:legend%20of%20zelda%20the@Favorites'), { key: 'legend of zelda the', scope: 'Favorites' });
  for (const scope of ['Favorites', 'host', 'folder:Manga', 'folder:' + encodeURIComponent('Manga/Naruto Vol 1'), folderView('A@B/C&D', 'Favorites'), '']) {
    for (const key of ['saga', 'naruto shippuden', 'a@b', '100% bullets', 'café マンガ', 'x/y', '#1 hit', 'tom & jerry']) {
      assert.deepEqual(parseSeriesView(seriesView(key, scope)), { key, scope }, JSON.stringify([key, scope]));
    }
  }
  assert.equal(parseSeriesView('Favorites'), null); assert.equal(parseSeriesView('folder:Manga'), null); assert.equal(parseSeriesView('ucoll:3'), null); assert.equal(parseSeriesView(''), null); assert.equal(parseSeriesView(undefined), null);
  assert.equal(parseSeriesView('collection:%E0%A4%A'), null, 'an address that cannot be read does not throw');
});

test('the name of a folder page carries the tab it was opened from, and reads back; a library folder\'s tab keeps the name it always had', () => {
  assert.equal(folderView('Manga'), 'folder:Manga'); assert.equal(folderView('Manga/Naruto'), 'folder:Manga%2FNaruto'); assert.equal(folderView('Manga', ''), 'folder:Manga');
  assert.equal(folderView('Zelda Guides', 'Favorites'), 'folder:Zelda%20Guides@Favorites'); assert.equal(folderView('Manga/Naruto', 'host'), 'folder:Manga%2FNaruto@host');
  assert.deepEqual(parseFolderView('folder:Manga%2FNaruto'), { path: 'Manga/Naruto', scope: '' }); assert.deepEqual(parseFolderView('folder:Manga%2FNaruto@Favorites'), { path: 'Manga/Naruto', scope: 'Favorites' }); assert.deepEqual(parseFolderView('folder:'), { path: '', scope: '' });
  for (const path of ['Manga', 'Manga/Naruto Vol 1', 'A@B/C&D', 'café/マンガ', '100% real', '#1']) for (const scope of ['', 'Favorites', 'host']) assert.deepEqual(parseFolderView(folderView(path, scope)), { path, scope }, JSON.stringify([path, scope]));
  assert.equal(parseFolderView('Favorites'), null); assert.equal(parseFolderView('collection:saga'), null); assert.equal(parseFolderView(null), null); assert.equal(parseFolderView('folder:%E0%A4%A'), null, 'a bad address does not throw');
});

test('the tab a page belongs to is followed through the pages it was opened from', () => {
  assert.equal(scopeRoot('Favorites'), 'Favorites'); assert.equal(scopeRoot('host'), 'host'); assert.equal(scopeRoot('All books'), 'All books'); assert.equal(scopeRoot('Home'), 'Home');
  assert.equal(scopeRoot('folder:Manga'), 'folder:Manga', 'the tab of a library folder is its own'); assert.equal(scopeRoot('folder:Manga%2FNaruto'), 'folder:Manga%2FNaruto');
  assert.equal(scopeRoot(folderView('Zelda', 'Favorites')), 'Favorites'); assert.equal(scopeRoot(folderView('Zelda', 'host')), 'host');
  assert.equal(scopeRoot('collection:saga'), 'collection:saga', 'a collection of All Books is its own page'); assert.equal(scopeRoot(seriesView('saga', 'Favorites')), 'Favorites'); assert.equal(scopeRoot(seriesView('saga', 'host')), 'host'); assert.equal(scopeRoot(seriesView('saga', 'folder:Manga')), 'folder:Manga');
  assert.equal(scopeRoot(seriesView('saga', folderView('Zelda', 'Favorites'))), 'Favorites', 'a collection opened from a folder opened from Favorites');
  assert.equal(scopeRoot(''), ''); assert.equal(scopeRoot(undefined), '');
});

test('the page above a page opened from a tab is that tab (or the folder above it in that tab); the arrow of the pages of All Books still goes where it went', () => {
  assert.deepEqual(backFallback('collection:saga'), { view: 'All books', shelf: null });
  assert.deepEqual(backFallback(seriesView('saga', 'Favorites')), { view: 'Favorites', shelf: null }); assert.deepEqual(backFallback(seriesView('saga', 'host')), { view: 'host', shelf: null });
  assert.deepEqual(backFallback(seriesView('saga', 'folder:Manga')), { view: 'folder:Manga', shelf: null }); assert.deepEqual(backFallback(seriesView('saga', folderView('Zelda', 'Favorites'))), { view: folderView('Zelda', 'Favorites'), shelf: null });
  assert.deepEqual(backFallback('collection:%E0%A4%A'), { view: 'All books', shelf: null }, 'a bad address does not throw');
  assert.deepEqual(backFallback('folder:Manga'), { view: 'All books', shelf: null }, 'the top folder of a library: All Books'); assert.deepEqual(backFallback('folder:' + encodeURIComponent('Manga/Naruto'), 'folders'), { view: 'folder:Manga', shelf: 'folders' }, 'the folder above, in the layout it was seen in');
  assert.deepEqual(backFallback(folderView('Zelda', 'Favorites'), 'folders'), { view: 'Favorites', shelf: 'folders' }, 'a folder opened from Favorites: the Favorites tab, in the layout it was seen in');
  assert.deepEqual(backFallback(folderView('Zelda/Disc 1', 'Favorites'), 'folders'), { view: folderView('Zelda', 'Favorites'), shelf: 'folders' }, 'and the folder above it stays in the tab');
  assert.deepEqual(backFallback(folderView('Manga', 'host')), { view: 'host', shelf: null });
  assert.deepEqual(backFallback('folder:%E0%A4%A'), { view: 'All books', shelf: null }, 'a bad address does not throw');
  const history = createViewHistory(); history.push({ view: 'Favorites' });
  assert.deepEqual(history.back(seriesView('saga', 'Favorites'), { fallback: backFallback }), { view: 'Favorites', shelf: null }, 'the arrow goes back through the history');
  assert.deepEqual(history.back(seriesView('saga', 'Favorites'), { fallback: backFallback }), { view: 'Favorites', shelf: null }, 'and with none left to the tab the page was opened from');
});

// The functions of src.js that decide which books a page holds, run against stand-ins for the page.
function loadPage({ view = 'All books', books = [], favorites = [], hostName = '', libraryName = '', duplicateGroups = [] } = {}) {
  const state = { view, books, favorites: new Set(favorites), hostConnection: hostName ? { name: hostName, status: 'connected' } : null, libraryName, userCollections: [], libraryPaths: ['C:/books'], duplicateGroups, duplicateIds: new Set(duplicateGroups.flatMap(group => group.books.map(item => item.id))) };
  const body = ["const allBooksScrollStoragePrefix='test:';", constLine('browseFolder'), constLine('folderScope'), constLine('isBrowseView'), constLine('bookInFolder'), constLine('scopeTest'), constLine('bookInScopeView'), constLine('scopeView'), constLine('scopeName'), constLine('scopeBooks'), constLine('scopeLabel'), constLine('pageTab'), functionSource('viewStillExists'), functionSource('duplicateIdsHere'), functionSource('allBooksScrollStorageKey'),
    'return { browseFolder, folderScope, isBrowseView, bookInScopeView, scopeView, scopeName, scopeBooks, scopeLabel, pageTab, viewStillExists, scopeTest, duplicateIdsHere, allBooksScrollStorageKey };'].join('\n');
  return { state, ...new Function('state', 'parseSeriesView', 'parseFolderView', 'seriesOf', 'collectionIdOfView', 'findCollection', 'inFolder', body)(state, parseSeriesView, parseFolderView, seriesOf, collectionIdOfView, findCollection, inFolder) };
}
const ids = list => list.map(item => item.id).join('');

test('a book is in the tab of the Favorites, of the host, of a folder (and the folders inside it), of a folder opened from Favorites or the host, and every book is in All Books', () => {
  const books = [book('a', 'A', { folder: 'Manga' }), book('b', 'B', { folder: 'Manga/Naruto' }), book('c', 'C', { folder: 'Manga Extra' }), book('d', 'D', { folder: 'Novels' }), book('h', 'H', { folder: 'Host', remote: true }), book('i', 'I', { folder: 'Manga', remote: true })];
  const page = loadPage({ books, favorites: ['a', 'h', 'b'] }), inTab = view => ids(books.filter(item => page.bookInScopeView(item, view)));
  assert.equal(inTab(''), 'abcdhi', 'All Books: every book'); assert.equal(inTab('Favorites'), 'abh', 'the books with a heart, of this computer and of the host'); assert.equal(inTab('host'), 'hi');
  assert.equal(inTab('folder:Manga'), 'abi', 'the folder and the folders inside it, not "Manga Extra"'); assert.equal(inTab('folder:' + encodeURIComponent('Manga/Naruto')), 'b'); assert.equal(inTab('folder:Novels'), 'd');
  assert.equal(inTab(folderView('Manga', 'Favorites')), 'ab', 'a folder opened from Favorites: the hearts in it, not the other books of the folder'); assert.equal(inTab(folderView('Manga', 'host')), 'i', 'a folder opened from the host\'s tab: the host\'s books in it, not the books of this computer');
  assert.equal(inTab(folderView('Manga/Naruto', 'Favorites')), 'b'); assert.equal(inTab(folderView('Novels', 'Favorites')), '');
  assert.equal(inTab('Home'), 'abcdhi', 'a name that is not a tab limits nothing');
});

test('the tab a page shows is the one scopeName and scopeBooks give: the books of the page, a library folder\'s tab as before', () => {
  const books = [book('a', 'A', { folder: 'Manga' }), book('b', 'B', { folder: 'Manga/Naruto' }), book('c', 'C', { folder: 'Manga Extra' }), book('h', 'H', { folder: 'Host', remote: true })];
  const at = view => loadPage({ view, books, favorites: ['a', 'b', 'h'] });
  assert.deepEqual(['All books', 'folder:Manga', 'Favorites', 'host', 'Home', folderView('Manga', 'Favorites'), folderView('Host', 'host'), seriesView('saga', 'Favorites'), seriesView('saga')].map(view => at(view).scopeName()), ['', 'folder:Manga', 'favorites', 'host', '', 'folder@Favorites:Manga', 'folder@host:Host', 'favorites', '']);
  assert.equal(ids(at('All books').scopeBooks()), 'abch'); assert.equal(at('All books').scopeBooks(), books, 'All Books is the list itself');
  assert.equal(ids(at('folder:Manga').scopeBooks()), 'ab'); assert.equal(ids(at('Favorites').scopeBooks()), 'abh'); assert.equal(ids(at('host').scopeBooks()), 'h');
  assert.equal(ids(at(folderView('Manga', 'Favorites')).scopeBooks()), 'ab'); assert.equal(ids(at(folderView('Manga/Naruto', 'Favorites')).scopeBooks()), 'b'); assert.equal(ids(at(folderView('Host', 'host')).scopeBooks()), 'h');
  assert.equal(at(folderView('Manga', 'Favorites')).isBrowseView(), true, 'a folder opened from Favorites has the bar of All Books like any folder');
  assert.equal(at(folderView('Manga/Naruto', 'Favorites')).browseFolder(), 'Manga/Naruto'); assert.equal(at(folderView('Manga', 'Favorites')).folderScope(), 'Favorites'); assert.equal(at('folder:Manga').folderScope(), ''); assert.equal(at('Favorites').browseFolder(), null);
  assert.equal(at('Favorites').pageTab(), 'Favorites'); assert.equal(at('host').pageTab(), 'host'); assert.equal(at(folderView('Manga', 'Favorites')).pageTab(), 'Favorites', 'the folders inside a folder opened from Favorites are opened from Favorites'); assert.equal(at('folder:Manga').pageTab(), '', 'the folders inside a library folder are inside it'); assert.equal(at('All books').pageTab(), '');
});

test('the tab is named as its own page names it', () => {
  const page = loadPage({ hostName: 'Desktop library', libraryName: 'My books' });
  assert.equal(page.scopeLabel(''), 'All Books'); assert.equal(page.scopeLabel('Favorites'), 'Favorites'); assert.equal(page.scopeLabel('host'), 'Desktop library');
  assert.equal(page.scopeLabel('folder:' + encodeURIComponent('Manga/Naruto')), 'Naruto'); assert.equal(page.scopeLabel(folderView('Manga/Naruto', 'Favorites')), 'Naruto'); assert.equal(page.scopeLabel('folder:'), 'My books');
  assert.equal(loadPage().scopeLabel('host'), 'Host Library', 'without a connection');
});

test('the reported case: two of the three Zelda guides have a heart; the Favorites tab shows them as one collection of 2, and the page opened from it holds those 2 only', () => {
  const page = loadPage({ books: ZELDA, favorites: ['prima', 'versus'], view: 'Favorites' });
  const inFavorites = ZELDA.filter(item => page.bookInScopeView(item, 'Favorites'));
  const { collections, singles } = groupIntoCollections(inFavorites);
  assert.equal(singles.length, 0); assert.equal(collections.length, 1); assert.equal(collections[0].books.length, 2, 'the card says 2 books'); assert.equal(collections[0].name, 'Legend of Zelda, The');
  const opened = parseSeriesView(seriesView(collections[0].key, 'Favorites')), held = ZELDA.filter(item => seriesOf(item).key === opened.key && page.bookInScopeView(item, opened.scope));
  assert.deepEqual(held.map(item => item.id).sort(), ['prima', 'versus'], 'the page holds the two, not Wind Waker');
  const fromAll = parseSeriesView(seriesView(collections[0].key)); assert.equal(ZELDA.filter(item => seriesOf(item).key === fromAll.key && page.bookInScopeView(item, fromAll.scope)).length, 3, 'opened from All Books it holds all three');
});

test('a series split over two library folders: the tab of one folder shows its part, and the page opened from it holds that part', () => {
  const books = [book('s1', 'Saga 01', { folder: 'Manga' }), book('s2', 'Saga 02', { folder: 'Manga' }), book('s3', 'Saga 03', { folder: 'Novels' })];
  const page = loadPage({ books }), tab = 'folder:Manga';
  const { collections } = groupIntoCollections(books.filter(item => page.bookInScopeView(item, tab))); assert.equal(collections[0].books.length, 2);
  const opened = parseSeriesView(seriesView(collections[0].key, tab)); assert.deepEqual(books.filter(item => seriesOf(item).key === opened.key && page.bookInScopeView(item, opened.scope)).map(item => item.id), ['s1', 's2']);
});

test('a collection opened from a folder that was opened from Favorites holds the hearts of that folder', () => {
  const books = [book('s1', 'Saga 01', { folder: 'Manga' }), book('s2', 'Saga 02', { folder: 'Manga' }), book('s3', 'Saga 03', { folder: 'Manga' }), book('s4', 'Saga 04', { folder: 'Novels' })];
  const page = loadPage({ books, favorites: ['s1', 's2', 's4'] }), scope = folderView('Manga', 'Favorites');
  const opened = parseSeriesView(seriesView('saga', scope)); assert.equal(opened.scope, scope);
  assert.deepEqual(books.filter(item => seriesOf(item).key === 'saga' && page.bookInScopeView(item, opened.scope)).map(item => item.id), ['s1', 's2']);
  assert.equal(scopeRoot(seriesView('saga', scope)), 'Favorites');
});

test('a page that was opened from a tab is passed over on the way back when none of its books is in the tab any more', () => {
  const books = [...ZELDA]; const page = loadPage({ books, favorites: ['prima'] }), key = seriesOf(ZELDA[0]).key;
  assert.equal(page.viewStillExists(seriesView(key)), true, 'All Books: the series is there'); assert.equal(page.viewStillExists(seriesView(key, 'Favorites')), true, 'one heart is left');
  page.state.favorites.clear(); assert.equal(page.viewStillExists(seriesView(key, 'Favorites')), false, 'no heart is left: nothing to go back to'); assert.equal(page.viewStillExists(seriesView(key)), true);
  assert.equal(page.viewStillExists(seriesView('no such series')), false); assert.equal(page.viewStillExists('Favorites'), true); assert.equal(page.viewStillExists('folder:Manga'), true);
  assert.equal(page.viewStillExists('ucoll:9'), false, 'a collection of the person that is gone');
});

test('a collection page opened from a tab is of that tab: its books are the tab\'s (the Duplicate label, the numbers of "Group Into Collection Again"), a collection of All Books is of no tab', () => {
  const twinA = book('ta', 'Twin', { folder: 'Manga' }), twinB = book('tb', 'Twin', { folder: 'Novels' }), other = book('o', 'Other', { folder: 'Manga' });
  const books = [twinA, twinB, other], duplicateGroups = [{ books: [twinA, twinB] }], at = view => loadPage({ view, books, favorites: ['ta', 'o'], duplicateGroups });
  assert.equal(at('All books').duplicateIdsHere().size, 2, 'All Books: the twins are twins');
  assert.equal(at('Favorites').duplicateIdsHere().size, 0, 'Favorites: only one of them has a heart');
  assert.equal(at(seriesView('x', 'Favorites')).duplicateIdsHere().size, 0, 'the page opened from Favorites: the same, not the whole library');
  assert.equal(at(seriesView('x', 'folder:Manga')).duplicateIdsHere().size, 0, 'the page opened from the Manga tab: the twin is in Novels'); assert.equal(at('folder:Manga').duplicateIdsHere().size, 0);
  assert.equal(at(seriesView('x')).duplicateIdsHere().size, 2, 'the page opened from All Books: the whole library, as before');
  assert.equal(ids(at(seriesView('x', 'Favorites')).scopeBooks()), 'tao', 'the books of the page\'s tab: the hearts');
  assert.equal(at(seriesView('x', 'Favorites')).scopeName(), 'favorites'); assert.equal(at(seriesView('x')).scopeName(), ''); assert.equal(at(seriesView('x', 'folder:Manga')).scopeName(), 'folder:Manga'); assert.equal(at(seriesView('x', folderView('Manga', 'Favorites'))).scopeName(), 'folder@Favorites:Manga');
});

test('two pages never share a remembered place or a duplicates memo: a folder named "Zelda@Favorites" and the folder "Zelda" opened from Favorites', () => {
  const books = [book('a', 'A', { folder: 'Zelda@Favorites' }), book('b', 'B', { folder: 'Zelda' })];
  const keys = ['folder:' + encodeURIComponent('Zelda@Favorites'), folderView('Zelda', 'Favorites'), 'folder:Zelda', folderView('Zelda', 'host'), 'Favorites', 'host', 'All books'].map(view => loadPage({ view, books, favorites: ['a', 'b'] }));
  assert.equal(new Set(keys.map(page => page.allBooksScrollStorageKey())).size, keys.length, 'seven pages, seven places');
  assert.equal(new Set(keys.slice(0, 6).map(page => page.scopeName())).size, 6, 'six names for the memo');
  assert.equal(keys[2].allBooksScrollStorageKey(), 'test:c:/books::folder::Zelda', 'a library folder\'s tab keeps the place it always had');
});

test('a folder page opened from a tab is passed over on the way back when none of its books is in the tab any more', () => {
  const books = [book('a', 'A', { folder: 'Zelda' })], page = loadPage({ books, favorites: ['a'] });
  assert.equal(page.viewStillExists(folderView('Zelda', 'Favorites')), true); assert.equal(page.viewStillExists(folderView('Zelda', 'host')), false, 'no book of the host in it'); assert.equal(page.viewStillExists(folderView('Other', 'Favorites')), false);
  page.state.favorites.clear(); assert.equal(page.viewStillExists(folderView('Zelda', 'Favorites')), false, 'no heart in it any more'); assert.equal(page.viewStillExists('folder:Zelda'), true, 'a folder of the library is a page as it always was');
});

test('a click on the cover of a collection card is handled by the cover and then by the card: the second finds the page open and must not open it again from the page', () => {
  const line = src.slice(src.indexOf("const open=()=>{if(parseSeriesView(state.view))return;"), src.indexOf('\n', src.indexOf("const open=()=>{if(parseSeriesView(state.view))return;")));
  assert.ok(line.length > 60);
  for (const [from, expected] of [['Favorites', 'collection:saga@Favorites'], ['All books', 'collection:saga'], ['folder:Manga', 'collection:saga@folder%3AManga'], ['host', 'collection:saga@host'], [folderView('Zelda', 'Favorites'), 'collection:saga@folder%3AZelda%40Favorites']]) {
    const page = loadPage({ view: from, books: [], favorites: [] }), setView = view => { page.state.view = view; };
    const open = new Function('state', 'setView', 'seriesView', 'parseSeriesView', 'isBrowseView', 'scopeName', 'collection', line + '\nreturn open;')(page.state, setView, seriesView, parseSeriesView, page.isBrowseView, page.scopeName, { key: 'saga' });
    open(); open();   // the cover, then the card
    assert.equal(page.state.view, expected, 'from ' + from);
  }
});

test('a heart given or taken off makes a new set of the hearts, so the duplicates of the Favorites tab follow it even when the number of hearts is the same', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => book(id, id.toUpperCase()));
  const page = loadPage({ view: 'Favorites', books: [a, b, c, d], favorites: ['a', 'b', 'c'], duplicateGroups: [{ books: [a, b] }, { books: [c, d] }] });
  const toggle = new Function('state', 'render', 'request', 'toast', 'Date', 'hasKind', 'scopeRoot', 'isBrowseView', 'let heartClicksOffUntil=0;\n' + constLine('heartRemovesCard') + '\n' + functionSource('toggleFavorite') + '\nreturn toggleFavorite;')(page.state, () => {}, () => Promise.resolve({}), () => {}, { now: () => 1000 }, hasKind, scopeRoot, page.isBrowseView);
  assert.deepEqual([...page.duplicateIdsHere()].sort(), ['a', 'b'], 'a and b are twins and both have a heart');
  page.state.view = 'Home'; toggle(a); toggle(d); page.state.view = 'Favorites';
  assert.equal(page.state.favorites.size, 3); assert.deepEqual([...page.duplicateIdsHere()].sort(), ['c', 'd'], 'now c and d are the twins that both have a heart');
});

test('wired: the card opens the page from the tab it is shown in (once), the page is limited to that tab, named and left through it', () => {
  assert.ok(src.includes("import { seriesView, parseSeriesView, folderView, parseFolderView, scopeRoot } from './view-scope.js';"));
  assert.ok(src.includes("const open=()=>{if(parseSeriesView(state.view))return;setView(seriesView(collection.key,isBrowseView()&&scopeName()?state.view:''));};"), 'the cover and then the card handle one click: the second finds the page open and leaves it');
  assert.ok(src.includes("collectionPage=parseSeriesView(state.view),selectedCollection=collectionPage?collectionPage.key:null,collectionScope=collectionPage?collectionPage.scope:'',collectionScopeTest=collectionScope?scopeTest(collectionScope):null;"), 'render reads the key and the tab from the name');
  assert.ok(src.includes("if(selectedCollection!==null&&(seriesOf(b)?.key!==selectedCollection||(collectionScopeTest&&!collectionScopeTest(b))))return false;"), 'the books of the page: the series, in the tab');
  assert.ok(src.includes("if(folderScopeTest&&!folderScopeTest(b))return false;"), 'a folder opened from a tab: the books of the tab in it');
  assert.ok(src.includes("const selectedFolder=browseFolder(),hostOnlyPage=hostPage(),folderScopeValue=selectedFolder!==null?folderScope():'',folderScopeTest=folderScopeValue?scopeTest(folderScopeValue):null,"));
  assert.ok(src.includes("scopeLabel(collectionScope)+' / '+collectionName(selectedCollection)") && src.includes("[scopeLabel(folderScopeValue),...selectedFolder.split('/').filter(Boolean)].join(' / ')"), 'the text breadcrumbs name the tab');
  assert.ok(src.includes("renderCollectionBrowser(selectedCollection,visible.slice().sort(byTitleName),collectionScope);") && src.includes("function renderCollectionBrowser(key,books,scope=''){") && src.includes("root.textContent=scopeLabel(scope);root.onclick=()=>setView(scope||'All books');"), 'the first crumb of a collection is the tab and goes back to it');
  assert.ok(src.includes("const directBooks=visible.slice().sort(byTitleName);"), 'the books of the folder in the Folders layout are the books of the tab in it (they were every book of the folder)');
  assert.ok(src.includes("main.onclick=()=>setView(folderView(folder,pageTab()),{shelf:'folders'});"), 'a folder card of Favorites or of the host\'s tab opens the folder in that tab');
  assert.ok(src.includes("const tab=pageTab(),root=document.createElement('button');root.type='button';root.textContent=scopeLabel(tab);root.onclick=()=>setView(tab||'All books',{shelf:'folders'});") && src.includes("crumb.onclick=()=>setView(folderView(crumbPath,tab),{shelf:'folders'});"), 'and so do its crumbs');
  assert.ok(src.includes("function viewStillExists(view){const page=parseSeriesView(view);if(page)return state.books.some(book=>seriesOf(book)?.key===page.key&&bookInScopeView(book,page.scope));"));
  assert.ok(src.includes("||scopeRoot(state.view)==='Favorites';"), 'a heart taken off in a page of the Favorites tab takes the card off like in the tab');
  assert.ok(src.includes("if(scopeRoot(state.view)==='host'&&state.hostConnection?.status!=='connected'){state.view='Home';"), 'the connection is gone: its pages are not shown either');
  assert.ok(src.includes("n.classList.toggle('active',n.dataset.view===scopeRoot(view))"), 'the tab of the sidebar that lights up is the one the page was opened from');
  assert.ok(src.includes("const here=parseFolderView(scopeRoot(state.view))?.path??null;"), 'the tab of a library folder lights up for its folders and the collections opened from it, not for a folder opened from Favorites');
  assert.ok(src.includes("(folder?(folderScope()?'::folder@'+folderScope()+'::':'::folder::')+folder:") && src.includes("page&&page.path?(page.scope?'folder@'+page.scope+':':'folder:')+page.path:"), 'a folder opened from a tab remembers its own place');
  assert.ok(src.includes("host-library-tab'+(scopeRoot(state.view)==='host'?' active':'')"), 'the host tab stays lit on the pages opened from it'); assert.ok(src.includes("||!!userCollection||overview||scopeRoot(state.view)==='host';"), 'and they have no \"Choose Library Folder…\" button either');
  assert.ok(src.includes("const folder=parseFolderView(view);if(folder&&folder.scope)return state.books.some(book=>bookInScopeView(book,view));"), 'a folder page of a tab with no book of the tab is passed over on the way back');
  assert.ok(src.includes("const scopeBooks=()=>scopeName()?state.books.filter(scopeTest(scopeView())):state.books;") && src.includes("const scopeView=()=>{const series=parseSeriesView(state.view);return series?series.scope:state.view;};"), 'the books of a page are the books of its tab (a collection page: the tab it was opened from)');
  assert.ok(src.includes("const twinsHere=duplicateIdsHere();if(twinsHere.has(book.id)){") && src.includes("twins=(twinGroup?.books||[]).filter(item=>item.id!==book.id&&twinsHere.has(item.id));"), 'the Duplicate tag and its text are those of the tab');
  assert.ok(src.includes("regroup.hidden=!(series&&state.splitCollections.has(series.key)&&scopeBooks().filter(item=>seriesOf(item)?.key===series.key).length>=2);"), '"Group Into Collection Again" counts the books of the tab');
  assert.ok(src.includes("state.favorites=new Set(state.favorites);   // (a new set, not the same one changed: see duplicateIdsHere)"), 'a heart makes a new set of the hearts');
  assert.equal(src.split("setView('collection:'").length - 1, 0, 'no page of a collection is opened by its bare name'); assert.equal(src.split("startsWith('collection:')").length - 1, 0, 'and none is read by hand'); assert.equal(src.split("slice(7)):null").length - 1, 0, 'no folder page is read by hand');
  assert.match(readme, /opened from the Favorites tab/i);
});
