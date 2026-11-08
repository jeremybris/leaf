import { inFolder } from './book-folders.js';

// The tabs under LIBRARIES in the sidebar, one for each library folder that is shown in this window: the library folders of this computer (they can be edited here), the library folders of the library this computer is connected to
// (the host: its folder names come with its list), and, in a browser that shows a shared library, the folders of that library. A folder that has the same name in two libraries is one tab (its books are the books of both), so a tab is present
// wherever its folder is, and the same in every profile. A tab opens All Books limited to the folder (src.js: view 'folder:<name>').

// paths: the library folders of this computer; folderNames: their names (path -> name); roots: the names of the library folders of the library that sent this page (for this computer's own window, its own);
// hostRoots: the names of the library folders of the host this computer is connected to; books: every book that is shown (a book of a host has the host's folder name in `folder`).
// hideEmpty: a library folder with no books in it (nor in the folders inside it) has no tab; it is still a library folder (Settings > Library lists it), and its tab is there as soon as a book is.
export function libraryTabs({ paths = [], folderNames = {}, roots = [], hostRoots = [], books = [], pathName = value => value, hideEmpty = false }) {
  const tabs = [], seen = new Set();
  for (const root of Array.isArray(paths) ? paths : []) { const name = (folderNames && folderNames[root]) || pathName(root); tabs.push({ path: root, name, local: true }); seen.add(name); }
  for (const name of [...(Array.isArray(roots) ? roots : []), ...(Array.isArray(hostRoots) ? hostRoots : [])]) {
    if (typeof name !== 'string' || !name || seen.has(name)) continue;
    seen.add(name); tabs.push({ path: '', name, local: false });
  }
  const list = Array.isArray(books) ? books : [];
  const counted = tabs.map(tab => ({ ...tab, count: list.filter(book => inFolder(book, tab.name)).length }));   // (a book downloaded from the host is in its own folder and in the host's: book-folders.js)
  return hideEmpty ? counted.filter(tab => tab.count > 0) : counted;
}

// (1.9.89) The books a tab shows: the books in its folder or in the folders inside it, the same books its count is made of (Rename books based on covers reads only these).
// A tab without a name stands for no folder: it has no books (inFolder would take '' for the whole library).
export function booksOfLibraryTab(books, tab) {
  const name = typeof tab?.name === 'string' ? tab.name : '';
  if (!name) return [];
  return (Array.isArray(books) ? books : []).filter(book => inFolder(book, name));
}
