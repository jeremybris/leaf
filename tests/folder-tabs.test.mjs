// Run with: node --test
// The sidebar's folder tabs are All Books limited to one library folder (and the folders inside it). The real functions are cut out of src.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseFolderView, parseSeriesView } from '../src/renderer/view-scope.js';
import { inFolder } from '../src/renderer/book-folders.js';
import { booksOfLibraryTab } from '../src/renderer/library-tabs.js';

const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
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

const book = (id, folder, extra = {}) => ({ id, folder, format: 'PDF', ...extra });
const LIBRARY = [book('a', 'Manga'), book('b', 'Manga/Naruto'), book('c', 'Manga/Naruto/Vol 1'), book('d', 'Manga Extra'), book('e', 'Novels'), book('f', 'Novels/Old'), book('g', '')];

function page({ view, books = LIBRARY, favorites = [], unread = [], duplicateGroups = [] }) {
  const state = { view, books, favorites: new Set(favorites), filters: [], duplicateGroups, duplicateIds: new Set(duplicateGroups.flatMap(group => group.books.map(item => item.id))), libraryPaths: ['C:/books'] };
  const sets = { unread: new Set(unread), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set(books.map(item => item.id))]]), length: new Map() };
  const body = [
    "const allBooksScrollStoragePrefix='test:';",
    constLine('browseFolder'), constLine('folderScope'), constLine('isBrowseView'), constLine('bookInFolder'), constLine('scopeTest'), constLine('bookInScopeView'), constLine('scopeView'), constLine('scopeName'), constLine('scopeBooks'), functionSource('duplicateIdsHere'), constLine('isDownloaded'), functionSource('matchesFilter'), constLine('filterCount'), functionSource('allBooksScrollStorageKey'),
    'return { browseFolder, isBrowseView, scopeName, scopeBooks, filterCount, matchesFilter, allBooksScrollStorageKey, duplicateIdsHere };',
  ].join('\n');
  return new Function('state', 'filterSets', 'isLocalApp', 'parseFolderView', 'parseSeriesView', 'inFolder', body)(state, () => sets, true, parseFolderView, parseSeriesView, inFolder);
}
const ids = list => list.map(item => item.id).sort().join('');

test('a folder tab holds the books of its folder and of the folders inside it, and no folder that only starts with the same letters', () => {
  assert.equal(ids(page({ view: 'folder:Manga' }).scopeBooks()), 'abc', 'Manga Extra is another folder');
  assert.equal(ids(page({ view: 'folder:' + encodeURIComponent('Manga/Naruto') }).scopeBooks()), 'bc');
  assert.equal(ids(page({ view: 'All books' }).scopeBooks()), 'abcdefg', 'All Books is every book');
  for (const name of ['Manga', 'Novels', 'Manga Extra']) assert.equal(ids(booksOfLibraryTab(LIBRARY, { name })), ids(page({ view: 'folder:' + encodeURIComponent(name) }).scopeBooks()), name + ': the books of a library tab (what Rename books based on covers reads, 1.9.89) are the books its page shows');
  const tab = page({ view: 'folder:Novels' });
  assert.ok(tab.isBrowseView() && page({ view: 'All books' }).isBrowseView(), 'the same view of the page');
  assert.ok(page({ view: 'Favorites' }).isBrowseView() && page({ view: 'host' }).isBrowseView() && !page({ view: 'collection:x' }).isBrowseView() && !page({ view: 'Home' }).isBrowseView() && !page({ view: 'Collections' }).isBrowseView(), 'Favorites and the tab of the host are the same view of the page too (1.8.68); a collection and Home are not');
});

test('the Favorites tab holds the books with a heart and the tab of the host the books of the host; each has its own numbers, duplicates and remembered place (1.8.68)', () => {
  const mixed = [...LIBRARY, book('h', 'Host', { remote: true }), book('i', 'Host/Sub', { remote: true })];
  assert.equal(ids(page({ view: 'Favorites', favorites: ['a', 'e', 'i'], books: mixed }).scopeBooks()), 'aei', 'the hearts, of this computer and of the host');
  assert.equal(ids(page({ view: 'host', books: mixed }).scopeBooks()), 'hi', 'only the books of the host');
  assert.deepEqual(['All books', 'folder:Manga', 'Favorites', 'host', 'Home'].map(view => page({ view }).scopeName()), ['', 'folder:Manga', 'favorites', 'host', '']);
  const keys = ['All books', 'folder:Manga', 'Favorites', 'host'].map(view => page({ view }).allBooksScrollStorageKey()); assert.deepEqual(keys, ['test:c:/books', 'test:c:/books::folder::Manga', 'test:c:/books::favorites', 'test:c:/books::host'], 'each tab keeps its own place, filters, order and layout; the first two as they were');
  const options = { favorites: ['a', 'e', 'f'], unread: ['a', 'b', 'd', 'e'] }, fav = page({ view: 'Favorites', ...options }), all = page({ view: 'All books', ...options });
  assert.deepEqual(['all', 'favorites', 'unread'].map(kind => fav.filterCount(kind, null)), [3, 3, 2], 'the numbers of the filter menu in the Favorites tab count its books');
  assert.deepEqual(['all', 'favorites', 'unread'].map(kind => all.filterCount(kind, null)), [7, 3, 4], 'in All Books they are as they were');
  const groups = [{ books: [{ id: 'a' }, { id: 'e' }] }, { books: [{ id: 'b' }, { id: 'd' }] }];
  assert.deepEqual([...page({ view: 'Favorites', favorites: ['a', 'e', 'b'], duplicateGroups: groups }).duplicateIdsHere()].sort(), ['a', 'e'], 'duplicates in Favorites: the copies that are both in it (b has a twin that is not a favorite)');
  assert.deepEqual([...page({ view: 'All books', favorites: ['a'], duplicateGroups: groups }).duplicateIdsHere()].sort(), ['a', 'b', 'd', 'e'], 'in All Books every twin is one');
});

test('the numbers of the filter menu in a folder tab count that folder only; in All Books they are as they were', () => {
  const options = { favorites: ['a', 'e', 'f'], unread: ['a', 'b', 'd', 'e'] };
  const manga = page({ view: 'folder:Manga', ...options }), all = page({ view: 'All books', ...options });
  assert.deepEqual(['all', 'favorites', 'unread'].map(kind => manga.filterCount(kind, null)), [3, 1, 2]);
  assert.deepEqual(['all', 'favorites', 'unread'].map(kind => all.filterCount(kind, null)), [7, 3, 4]);
  assert.equal(manga.filterCount('format', 'PDF'), 3, 'a format counts the books of the folder');
});

test('duplicates in a folder tab are the copies that are both inside the folder', () => {
  const groups = [{ title: 'One', books: [{ id: 'a' }, { id: 'b' }] }, { title: 'Two', books: [{ id: 'c' }, { id: 'e' }] }, { title: 'Three', books: [{ id: 'e' }, { id: 'f' }] }];
  const manga = page({ view: 'folder:Manga', duplicateGroups: groups }), novels = page({ view: 'folder:Novels', duplicateGroups: groups }), all = page({ view: 'All books', duplicateGroups: groups });
  assert.equal(ids([...manga.duplicateIdsHere()].map(id => ({ id }))), 'ab', 'c has its twin in Novels: not a duplicate in Manga');
  assert.equal(ids([...novels.duplicateIdsHere()].map(id => ({ id }))), 'ef');
  assert.equal(all.duplicateIdsHere().size, 5, 'All Books: every copy');
  assert.equal(manga.filterCount('duplicates', null), 2);
  assert.ok(manga.matchesFilter(LIBRARY[0], { kind: 'duplicates' }) && !manga.matchesFilter(LIBRARY[2], { kind: 'duplicates' }));
});

test('each folder tab remembers its own filters, order, layout and place; All Books keeps the place it always had', () => {
  const keyOf = view => page({ view }).allBooksScrollStorageKey();
  assert.equal(keyOf('All books'), 'test:c:/books', 'unchanged for All Books');
  const keys = [keyOf('folder:Manga'), keyOf('folder:Novels'), keyOf('All books')];
  assert.equal(new Set(keys).size, 3);
  assert.ok(keys[0].startsWith(keys[2]) && keys[0].endsWith('Manga'));
});

test('wired: the folder tab draws as All Books does, and opening a folder from the folders keeps the Folders layout', () => {
  assert.ok(src.includes("const allBooksView=!query&&isBrowseView(),"), 'the list, letters and bar are those of All Books');
  assert.ok(src.includes("updateFilterBar(isBrowseView(),visible.length);"), 'the filter bar shows');
  assert.ok(src.includes("if(isBrowseView()){restoreAllBooksFilter();if(shelf){state.shelf=validShelf(shelf);saveAllBooksShelf();}}"), 'the remembered view of the folder comes back');
  assert.ok(src.includes("main.onclick=()=>setView(folderView(folder,pageTab()),{shelf:'folders'});") && src.includes("setView(folderView(crumbPath,tab),{shelf:'folders'});"), 'down the folders stays in the folders (and in the tab the folder card is in: view-scope.test.mjs)');
  assert.ok(src.includes("(here!==null&&(here===root.name||here.startsWith(root.name+'/'))?' active':'')"), 'the tab of the folder is lit, also inside a folder of it');
  assert.ok(!/state\.view==='All books'/.test(src.replace(/const isBrowseView=[^\n]*/, '')), 'nothing else is All Books only');
});
