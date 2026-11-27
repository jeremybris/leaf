// Run with: node --test
// The tabs under LIBRARIES in the sidebar: the library folders of this computer and of the library it is connected to or shows, one tab for a name (src/renderer/library-tabs.js, src/main/host-connection.cjs, and how main.cjs and src.js use them).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { libraryTabs, booksOfLibraryTab } from '../src/renderer/library-tabs.js';

const require = createRequire(import.meta.url);
const hostConnection = require('../src/main/host-connection.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');
const book = (folder, extra = {}) => ({ id: Math.random().toString(16).slice(2), folder, ...extra });

test('a tab for each library folder of this computer and of the host, one tab for a name, with the number of books of both', () => {
  const books = [book('Manga'), book('Manga/Naruto'), book('Novels'), book('Manga', { remote: true }), book('Manga/Bleach', { remote: true }), book('Comics', { remote: true }), book('Comics/DC', { remote: true }), book('Mangaka', { remote: true })];
  const tabs = libraryTabs({ paths: ['C:\\Lib\\Manga', 'C:\\Lib\\Novels'], folderNames: { 'C:\\Lib\\Manga': 'Manga' }, roots: ['Manga', 'Novels'], hostRoots: ['Manga', 'Comics', 'Mangaka'], books, pathName: value => value.split('\\').at(-1) });
  assert.deepEqual(tabs.map(tab => [tab.name, tab.local, tab.count]), [['Manga', true, 4], ['Novels', true, 1], ['Comics', false, 2], ['Mangaka', false, 1]], 'own folders first, then the ones only the host has; a name is a whole folder name, not the start of another');
  assert.equal(tabs[0].path, 'C:\\Lib\\Manga'); assert.equal(tabs[2].path, '', 'a folder of the host has no place on this computer');
});

test('with no host the tabs are what they were; a browser (no folders of its own) gets the tabs of the library it shows; nothing odd makes a tab', () => {
  const books = [book('Novels'), book('Novels/Old')];
  assert.deepEqual(libraryTabs({ paths: ['/lib/Novels'], folderNames: {}, roots: ['Novels'], hostRoots: [], books, pathName: value => value.split('/').at(-1) }).map(tab => [tab.name, tab.local, tab.count]), [['Novels', true, 2]]);
  assert.deepEqual(libraryTabs({ paths: [], folderNames: {}, roots: ['Novels', 'Manga'], hostRoots: [], books }).map(tab => [tab.name, tab.local, tab.count]), [['Novels', false, 2], ['Manga', false, 0]], 'a browser: the folders of the library that sent the page');
  assert.deepEqual(libraryTabs({ paths: [], roots: [null, '', 5, 'A', 'A'], hostRoots: undefined, books: undefined }).map(tab => tab.name), ['A']);
  assert.deepEqual(libraryTabs({}), []);
});

test('a host book keeps the folder the host has it in, as a clean name; the names of the host\'s library folders come from its list, or from the first folder of its books', async () => {
  assert.equal(hostConnection.cleanFolder('Manga/Naruto'), 'Manga/Naruto'); assert.equal(hostConnection.cleanFolder('/Manga//Naruto/'), 'Manga/Naruto'); assert.equal(hostConnection.cleanFolder('..\\..\\x/../Y'), 'x/Y', 'no way up and no backslash: it is only a name to show');
  assert.equal(hostConnection.cleanFolder('a\u0000b/\u0007c'), 'ab/c'); assert.equal(hostConnection.cleanFolder(undefined), ''); assert.equal(hostConnection.cleanFolder('x'.repeat(900)).length, 500);
  assert.deepEqual(hostConnection.hostRoots({ libraryRoots: ['Manga', 'Comics', 'Manga', '', 'Novels/Old'], books: [{ folder: 'Other' }] }), ['Manga', 'Comics', 'Novels'], 'the list of the host, once each (an empty one is a host with no library folder: nothing is guessed)');
  assert.deepEqual(hostConnection.hostRoots({ libraryRoots: [], books: [{ folder: 'Other' }] }), []);
  assert.deepEqual(hostConnection.hostRoots({ books: [{ folder: 'Manga/Naruto' }, { folder: 'Manga' }, { folder: 'Novels' }, { folder: '' }, null, {}] }), ['Manga', 'Novels'], 'a host from before the list: the first folder of each book');
  assert.deepEqual(hostConnection.hostRoots(null), []); assert.equal(hostConnection.hostRoots({ libraryRoots: Array.from({ length: 300 }, (_, i) => 'F' + i) }).length, 100);
});

test('wired: the host sends the names of its library folders (never their places), the client takes them in and lists them, the tabs of a host have no edit pencil, a folder of a host only has no menu', () => {
  assert.ok(main.includes("libraryRoots: Object.values(libraryFolderNameMap()), hostLibraryRoots: local ? hostConn.roots() : [], libraryName: name,"), 'names go out for everyone who asks (a place only to this computer)');
  assert.ok(/libraryPaths: local \? libraryPaths : \[\],/.test(main) && /libraryFolderNames: local \? libraryFolderNameMap\(\) : \{\},/.test(main), 'the places of the folders still go to this computer only');
  assert.equal((src.match(/state\.libraryRoots=data\.libraryRoots\|\|\[\];state\.hostLibraryRoots=data\.hostLibraryRoots\|\|\[\];/g) || []).length, 2, 'both ways the window takes the state in');
  assert.ok(src.includes("import { libraryTabs, booksOfLibraryTab } from './library-tabs.js';") && src.includes('return libraryTabs({paths:state.libraryPaths,folderNames:state.libraryFolderNames,roots:state.libraryRoots,hostRoots:state.hostLibraryRoots,books:state.books,pathName,hideEmpty:true});'));
  assert.ok(src.includes("if(!root.local||!isLocalApp){entry.classList.add('library-root-shared');"), 'only a folder of this computer is edited here');
  assert.ok(src.includes("if(!contents.some(book=>!book.remote&&!hostPlaced(book,folder))){card.append(main);return card;}"), 'a folder that only the host has (its books, and the copies of them that were downloaded) is opened, nothing more');
  assert.ok(readme.includes('The tabs under LIBRARIES are the same on every computer (1.8.67).'));
});

test('a library folder with no books has no tab (1.8.70): hideEmpty leaves out a folder with nothing in it, of this computer or of the host, and keeps one whose only books are in a folder inside it', () => {
  const books = [book('Novels'), book('Series/Vol 1'), book('Comics', { remote: true })];
  const all = libraryTabs({ paths: ['/lib/Empty', '/lib/Novels', '/lib/Series', '/lib/Unused'], folderNames: {}, roots: ['Empty', 'Novels', 'Series', 'Unused'], hostRoots: ['Comics', 'HostEmpty'], books, pathName: value => value.split('/').at(-1) });
  assert.deepEqual(all.map(tab => [tab.name, tab.count]), [['Empty', 0], ['Novels', 1], ['Series', 1], ['Unused', 0], ['Comics', 1], ['HostEmpty', 0]], 'as before, every folder is listed with its number');
  const shown = libraryTabs({ paths: ['/lib/Empty', '/lib/Novels', '/lib/Series', '/lib/Unused'], folderNames: {}, roots: ['Empty', 'Novels', 'Series', 'Unused'], hostRoots: ['Comics', 'HostEmpty'], books, pathName: value => value.split('/').at(-1), hideEmpty: true });
  assert.deepEqual(shown.map(tab => tab.name), ['Novels', 'Series', 'Comics'], 'no tab for a folder without books; Series has its book in a folder inside it');
  assert.deepEqual(libraryTabs({ paths: ['/lib/Empty'], roots: ['Empty'], books: [], pathName: value => value.split('/').at(-1), hideEmpty: true }), [], 'only empty folders: no tab at all (and the heading is not shown)');
  assert.equal(libraryTabs({ paths: ['/lib/Empty'], roots: ['Empty'], books: [book('Empty')], pathName: value => value.split('/').at(-1), hideEmpty: true })[0].name, 'Empty', 'the tab is there as soon as a book is');
  assert.ok(src.includes('books:state.books,pathName,hideEmpty:true});'), 'the sidebar asks for it');
  assert.ok(readme.includes('A library folder with no books has no tab (1.8.70).'));
});

test('the books of a tab (1.9.89): the books in its folder and in the folders inside it, the very books its number counts; a tab without a name has none', () => {
  const books = [book('Manga'), book('Manga/Naruto'), book('Novels'), book('Manga', { remote: true }), book('Mangaka', { remote: true }), book('Downloads', { hostFolder: 'Manga/Bleach' }), book('')];
  const tabs = libraryTabs({ paths: ['C:\\Lib\\Manga', 'C:\\Lib\\Novels'], folderNames: {}, roots: ['Manga', 'Novels'], hostRoots: ['Manga', 'Mangaka'], books, pathName: value => value.split('\\').at(-1) });
  assert.deepEqual(tabs.map(tab => [tab.name, tab.count]), [['Manga', 4], ['Novels', 1], ['Mangaka', 1]]);
  for (const tab of tabs) assert.equal(booksOfLibraryTab(books, tab).length, tab.count, tab.name + ': as many books as the tab says');
  assert.deepEqual(booksOfLibraryTab(books, { name: 'Manga' }), [books[0], books[1], books[3], books[5]], 'the folder, the folders inside it, the books the host has in a folder of that name and a book downloaded from it; not a folder that only begins with the name');
  assert.deepEqual(booksOfLibraryTab(books, tabs[1]), [books[2]]);
  for (const none of [undefined, null, {}, { name: '' }, { name: 5 }]) assert.deepEqual(booksOfLibraryTab(books, none), [], JSON.stringify(none) + ': a tab without a name stands for no folder, not for the whole library');
  assert.deepEqual(booksOfLibraryTab(undefined, { name: 'Manga' }), []); assert.deepEqual(booksOfLibraryTab(null, { name: 'Manga' }), []);
  assert.ok(src.includes('const books=booksOfLibraryTab(state.books,root).filter(coverRenameable);'), 'Rename books based on covers takes its books from it (cover-names.test.mjs)');
});
