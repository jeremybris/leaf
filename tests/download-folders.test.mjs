// Run with: node --test
// A book that is downloaded from the shared library stays in the folder the host keeps it in (the Folders layout, the library's tabs, the host's tab) and is shown once: the downloaded book, never the streamed book beside it.
// Reported: "When a book is downloaded, the book becomes no longer a part of the collection it was previously in" - the folder of the host (12 books, Manga with 4) lost the book to "Downloaded from ..." when it was downloaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { foldersOf, inFolder, atFolder, hostPlaced as placedUnder } from '../src/renderer/book-folders.js';
import { libraryTabs } from '../src/renderer/library-tabs.js';
import { parseFolderView, parseSeriesView, scopeRoot, folderView } from '../src/renderer/view-scope.js';
import { downloadedCopyRecord } from '../src/main/marked-up-copies.cjs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
function functionSource(text, name) {
  const start = text.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in the source');
  let depth = 0, i = text.indexOf('{', start), quote = null;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}
const constLine = name => { const start = src.indexOf('const ' + name + '='); assert.ok(start >= 0, name + ' is in src.js'); return src.slice(start, src.indexOf('\n', start)); };

const SAGA1 = { id: 'h1', title: 'Saga 01', folder: 'Library/Manga', remote: true }, SAGA3 = { id: 'h3', title: 'Saga 03', folder: 'Library/Manga', remote: true }, EXTRA = { id: 'h4', title: 'Saga 04', folder: 'Library/Manga/Extras', remote: true }, OTHER = { id: 'h9', title: 'Guide', folder: 'Library', remote: true };
const COPY = { id: 'c2', title: 'Saga 02', folder: 'Mine/Downloaded from Library', hostFolder: 'Library/Manga', hostCopy: true, markedUp: true }, MINE = { id: 'm1', title: 'My own', folder: 'Mine' };
const titles = list => list.map(book => book.title).sort().join(', ');

test('a book is in the folder of its file and, when it was downloaded, in the folder the host keeps it in too; in the host\'s pages only in the host\'s', () => {
  assert.deepEqual(foldersOf(COPY), ['Mine/Downloaded from Library', 'Library/Manga']); assert.deepEqual(foldersOf(COPY, true), ['Library/Manga']);
  assert.deepEqual(foldersOf(SAGA1), ['Library/Manga']); assert.deepEqual(foldersOf(SAGA1, true), ['Library/Manga']); assert.deepEqual(foldersOf(MINE), ['Mine']); assert.deepEqual(foldersOf({ id: 'x' }), ['']);
  assert.deepEqual(foldersOf({ folder: 'A', hostFolder: 'A' }), ['A'], 'the same folder is one folder'); assert.deepEqual(foldersOf({ folder: 'A', hostFolder: '' }), ['A']); assert.deepEqual(foldersOf(null), ['']);
  assert.equal(inFolder(COPY, 'Library'), true, 'in the host\'s folder Library (it is in Library/Manga)'); assert.equal(inFolder(COPY, 'Library/Manga'), true); assert.equal(inFolder(COPY, 'Mine'), true, 'and in the folder of its file'); assert.equal(inFolder(COPY, 'Mine/Downloaded from Library'), true);
  assert.equal(inFolder(COPY, 'Lib'), false, 'not a folder that only starts with the same letters'); assert.equal(inFolder(COPY, 'Library/Manga/Extras'), false); assert.equal(inFolder(COPY, ''), true, 'the library itself holds every book');
  assert.equal(inFolder(COPY, 'Mine', true), false, 'the host\'s pages: not in the folder of its file'); assert.equal(inFolder(COPY, 'Library', true), true);
  assert.equal(atFolder(COPY, 'Library/Manga'), true); assert.equal(atFolder(COPY, 'Library'), false, 'directly in: only the folder itself'); assert.equal(atFolder(COPY, 'Mine/Downloaded from Library'), true); assert.equal(atFolder(COPY, 'Mine/Downloaded from Library', true), false);
  assert.equal(placedUnder(COPY, 'Library/Manga'), true); assert.equal(placedUnder(COPY, 'Library'), true, 'listed in Library because of where its host keeps it'); assert.equal(placedUnder(COPY, 'Mine'), false, 'not because of its own file'); assert.equal(placedUnder(MINE, 'Mine'), false); assert.equal(placedUnder(SAGA1, 'Library'), false);
});

test('the tabs of the sidebar count a download in both: the library folder it was saved in and the host\'s folder it came from', () => {
  const books = [SAGA1, SAGA3, EXTRA, OTHER, COPY, MINE], tabs = libraryTabs({ paths: ['/m'], folderNames: { '/m': 'Mine' }, roots: ['Mine'], hostRoots: ['Library'], books, hideEmpty: true });
  assert.deepEqual(tabs.map(tab => [tab.name, tab.count]), [['Mine', 2], ['Library', 5]], 'Mine: its own book and the copy; Library: the host\'s four and the copy');
  const before = libraryTabs({ paths: ['/m'], folderNames: { '/m': 'Mine' }, roots: ['Mine'], hostRoots: ['Library'], books: [{ ...COPY, id: 'h2', remote: true, folder: 'Library/Manga', hostFolder: undefined, hostCopy: undefined }, SAGA1, SAGA3, EXTRA, OTHER, MINE], hideEmpty: true });
  assert.equal(before.find(tab => tab.name === 'Library').count, 5, 'the host\'s folder holds the same number of books before the download and after it');
  const onlyDownloads = libraryTabs({ paths: ['/d'], folderNames: { '/d': 'Downloaded Books' }, roots: ['Downloaded Books'], hostRoots: [], books: [{ ...COPY, folder: 'Downloaded Books/Downloaded from Library' }], hideEmpty: true });
  assert.deepEqual(onlyDownloads.map(tab => [tab.name, tab.count]), [['Downloaded Books', 1]], 'a library folder that holds only downloads keeps its tab, with the host away');
});

test('a downloaded copy records the folder the host keeps the book in', () => {
  const record = downloadedCopyRecord({ hostId: 'abc', folder: 'Library/Manga', title: 'Saga 02', filename: 'Saga 02.pdf' }, 'C:/m/Downloaded from Library/Saga 02.pdf', 'Library');
  assert.deepEqual(record.downloadedFrom, { id: 'abc', name: 'Library', folder: 'Library/Manga' });
  assert.equal(downloadedCopyRecord({ hostId: 'abc', title: 'x' }, 'C:/m/x.pdf', 'Library').downloadedFrom.folder, '', 'a host that did not say: none');
  assert.equal(downloadedCopyRecord({ hostId: 'abc', folder: 'F'.repeat(900) }, 'C:/m/x.pdf', 'Library').downloadedFrom.folder.length, 500);
});

// ---- what the library hands to its own window (main.cjs hostPlaced)
function loadHostPlaced({ catalog = [], thisHost = 'Library' } = {}) {
  const body = [functionSource(main, 'hostPlaced'), functionSource(main, 'markedUpRoot'), 'return hostPlaced;'].join('\n');
  return new Function('catalog', 'copyOfThisHost', body)(catalog, copy => Boolean(copy.downloadedFrom && copy.downloadedFrom.id && String(copy.downloadedFrom.name || '') === thisHost));
}
test('the window\'s list places a download in the host\'s folder (and the host\'s tab) without changing the folder of its file', () => {
  const copy = { id: 'c', path: '/m/D/Saga 02.pdf', folder: 'Mine/D', downloadedFrom: { id: 'x', name: 'Library', folder: 'Library/Manga' } }, plain = { id: 'p', path: '/m/p.pdf', folder: 'Mine' };
  const placed = loadHostPlaced({ catalog: [copy, plain] });
  assert.equal(placed(plain), plain, 'a book that is not a download is the very same object'); assert.deepEqual(placed(copy), { ...copy, hostFolder: 'Library/Manga', hostCopy: true }); assert.equal(copy.hostFolder, undefined, 'the catalog is not changed'); assert.equal(placed(copy).folder, 'Mine/D');
  const sameFolder = { ...copy, folder: 'Library/Manga' }; assert.deepEqual(placed(sameFolder), { ...sameFolder, hostCopy: true }, 'the folder of its file is the host\'s folder: nothing to add but the host\'s tab');
  const old = { ...copy, downloadedFrom: { id: 'x', name: 'Library' } }; assert.equal(placed(old), old, 'a copy downloaded before the folder was kept: left as it is until the host says (the next copy sync)');
  const other = { ...copy, downloadedFrom: { id: 'x', name: 'Another library', folder: 'Another/Dir' } }; assert.deepEqual(placed(other), { ...other, hostFolder: 'Another/Dir' }, 'a copy of another host stays in that host\'s folder, but is not in the tab of the host that is connected');
  const pen = { id: 'pen', path: '/m/D/Saga 02 (with pen markings).pdf', folder: 'Mine/D', markedUpFrom: copy.path, downloaded: true };
  assert.deepEqual(loadHostPlaced({ catalog: [copy, pen] })(pen), { ...pen, hostFolder: 'Library/Manga', hostCopy: true }, 'a pen copy of a download is placed like the download it stands in for');
});

// ---- the folders and the tabs of the window (src.js)
function loadFolders({ view = 'All books', books = [] } = {}) {
  const state = { view, books, favorites: new Set(), libraryPaths: ['/m'], hostConnection: { name: 'Library', status: 'connected' } };
  const body = [constLine('browseFolder'), constLine('folderScope'), constLine('isBrowseView'), constLine('bookInFolder'), constLine('hostPage'), constLine('scopeTest'), constLine('bookInScopeView'), constLine('scopeView'), constLine('scopeName'), constLine('scopeBooks'),
    functionSource(src, 'booksInside'), functionSource(src, 'childFolderPaths'), 'return { booksInside, childFolderPaths, scopeBooks, scopeName };'].join('\n');
  return new Function('state', 'parseFolderView', 'parseSeriesView', 'inFolder', 'atFolder', 'foldersOf', 'scopeRoot', 'sortBooks', body)(state, parseFolderView, parseSeriesView, inFolder, atFolder, foldersOf, scopeRoot, list => list);
}
const LIBRARY = [SAGA1, SAGA3, EXTRA, OTHER, COPY, MINE];
test('All Books in the Folders layout: the host\'s folders hold the download (the streamed book is not there beside it), and the folder of its file holds it too', () => {
  const page = loadFolders({ books: LIBRARY });
  assert.deepEqual(page.childFolderPaths(''), ['Library', 'Mine']); assert.deepEqual(page.childFolderPaths('Library'), ['Library/Manga']); assert.deepEqual(page.childFolderPaths('Library/Manga'), ['Library/Manga/Extras']); assert.deepEqual(page.childFolderPaths('Mine'), ['Mine/Downloaded from Library']);
  assert.equal(titles(page.booksInside('Library/Manga')), 'Saga 01, Saga 02, Saga 03, Saga 04', 'Manga: the three streamed books, the download in the place of the fourth, and the one in Extras'); assert.equal(titles(page.booksInside('Library')), 'Guide, Saga 01, Saga 02, Saga 03, Saga 04');
  assert.equal(titles(page.booksInside('Mine')), 'My own, Saga 02'); assert.equal(titles(page.booksInside('Mine/Downloaded from Library')), 'Saga 02');
  assert.equal(LIBRARY.filter(book => book.title === 'Saga 02').length, 1, 'one Saga 02 in the list: the download');
});
test('the host\'s tab holds the host\'s books and the downloads of them, only in the host\'s folders', () => {
  const page = loadFolders({ view: 'host', books: LIBRARY });
  assert.equal(titles(page.scopeBooks()), 'Guide, Saga 01, Saga 02, Saga 03, Saga 04', 'the books of the host, the downloaded one among them; not the book of this computer');
  assert.deepEqual(page.childFolderPaths(''), ['Library'], 'no folder of this computer in the host\'s tab'); assert.deepEqual(page.childFolderPaths('Library'), ['Library/Manga']); assert.equal(titles(page.booksInside('Library/Manga')), 'Saga 01, Saga 02, Saga 03, Saga 04');
  const inPage = loadFolders({ view: folderView('Library/Manga', 'host'), books: LIBRARY }); assert.equal(titles(inPage.scopeBooks()), 'Saga 01, Saga 02, Saga 03, Saga 04', 'a folder opened from the host\'s tab');
  assert.equal(titles(loadFolders({ view: folderView('Mine', 'host'), books: LIBRARY }).scopeBooks()), '', 'the folder of its file is not a folder of the host');
});
test('a library folder\'s tab holds the books in the folder of their file and, for the host\'s folders, the downloads', () => {
  assert.equal(titles(loadFolders({ view: 'folder:Mine', books: LIBRARY }).scopeBooks()), 'My own, Saga 02'); assert.equal(titles(loadFolders({ view: 'folder:Library', books: LIBRARY }).scopeBooks()), 'Guide, Saga 01, Saga 02, Saga 03, Saga 04');
  assert.equal(titles(loadFolders({ view: 'folder:' + encodeURIComponent('Library/Manga/Extras'), books: LIBRARY }).scopeBooks()), 'Saga 04');
});

test('wired: the window\'s list, the folder cards, the tabs and the host\'s tab know where a download came from', () => {
  assert.ok(src.includes("import { foldersOf, inFolder, atFolder, hostPlaced } from './book-folders.js';"));
  assert.ok(src.includes("const bookInFolder=(book,folder,hostOnly=false)=>inFolder(book,folder,hostOnly);\nconst hostPage=()=>scopeRoot(state.view)==='host';"));
  assert.ok(src.includes("if(view==='host')return book=>!!(book.remote||book.hostCopy);") && src.includes("return book=>bookInFolder(book,page.path,page.scope==='host')&&inner(book);"), 'the host\'s tab and its folders');
  assert.ok(src.includes("if (state.view==='host'&&!(b.remote||b.hostCopy)) return false;") && src.includes("if(selectedFolder!==null&&selectedFolder&&!inFolder(b,selectedFolder,hostOnlyPage))return false;") && src.includes("if(folderBrowser&&!atFolder(b,browserPath,hostOnlyPage))return false;"), 'the books of a page');
  assert.ok(src.includes("count=shown?state.books.filter(book=>book.remote||book.hostCopy).length:0,key="), 'the number on the host\'s tab does not drop when a book is downloaded');
  assert.ok(src.includes("if(!contents.some(book=>!book.remote&&!hostPlaced(book,folder))){card.append(main);return card;}"), 'the host\'s folder with a download in it is still the host\'s folder: no menu of this computer\'s');
  assert.ok(main.includes("if (local) { shown.push(hostPlaced(b)); continue; }") && main.includes("function hostPlaced(book) {"), 'main: the window\'s list');
  assert.ok(main.includes("if (typeof host.folder === 'string' && host.folder && original.downloadedFrom.folder !== host.folder) { original.downloadedFrom = { ...original.downloadedFrom, folder: host.folder }; changedHere = true; }"), 'a copy downloaded before is told where the host keeps it at the next sync');
  assert.match(readme, /A download stays in the folder it was in/);
});
