// Run with: node --test
// The layout of All Books (1.8.34): a "Books" button between the filter button and the order button, with a menu of two. "Books" is the list that was
// always there; "Folders" hides the other two buttons and shows the folder cards a library's tab shows (the same code draws both). The choice is
// remembered with the filters and the order, so it is the same when the app is opened again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHELF_MODES, DEFAULT_SHELF, validShelf, shelfLabel, allBooksFolderRoot } from '../src/renderer/shelf-mode.js';

const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');

test('two layouts, Books first and by default; anything else is Books', () => {
  assert.deepEqual(SHELF_MODES, [['books', 'Books'], ['folders', 'Folders']]); assert.equal(DEFAULT_SHELF, 'books');
  assert.equal(validShelf('folders'), 'folders'); assert.equal(validShelf('books'), 'books');
  for (const odd of [undefined, null, '', 'Folders', 'list', 3]) assert.equal(validShelf(odd), 'books', String(odd));
  assert.equal(shelfLabel('folders'), 'Folders'); assert.equal(shelfLabel('books'), 'Books'); assert.equal(shelfLabel(undefined), 'Books');
});

test('the folder All Books opens on: the top with several library folders (a card for each), the one library folder itself when there is only one', () => {
  assert.equal(allBooksFolderRoot(['Books', 'Comics']), '', 'two library folders: a card for each');
  assert.equal(allBooksFolderRoot(['Books']), 'Books', 'one library folder: its folders and books straight away');
  assert.equal(allBooksFolderRoot(['Books', 'Books']), 'Books', 'the same name twice is one');
  assert.equal(allBooksFolderRoot([]), ''); assert.equal(allBooksFolderRoot(undefined), ''); assert.equal(allBooksFolderRoot(['', null]), '');
});

test('wired: the Books button sits between the All button and the By Title button, with its menu; Folders hides the other two and the count', () => {
  const filter = html.indexOf('<div class="filter-anchor" id="filter-anchor"><button type="button" id="filter-button"'), shelf = html.indexOf('<div class="filter-anchor" id="shelf-anchor"><button type="button" id="shelf-button" class="filter-chip" aria-haspopup="menu" aria-expanded="false" title="Show the Books as a List, or as the Folders They Are In"><span id="shelf-label">Books</span>'), sort = html.indexOf('<div class="filter-anchor" id="sort-anchor"><button type="button" id="sort-button"');
  assert.ok(filter > 0 && shelf > filter && sort > shelf, 'in that order');
  assert.ok(html.includes('<div id="shelf-menu" class="filter-menu" role="menu" hidden></div></div><div class="filter-anchor" id="sort-anchor">'), 'its menu, like the others');
  assert.ok(src.includes("import { SHELF_MODES, validShelf, shelfLabel, allBooksFolderRoot } from './shelf-mode.js';"));
  assert.ok(src.includes("$('shelf-button').onclick=event=>{event.stopPropagation();toggleShelfMenu();};"));
  assert.ok(src.includes("const folders=validShelf(state.shelf)==='folders';$('shelf-label').textContent=shelfLabel(state.shelf);$('shelf-button').classList.toggle('is-active',folders);$('filter-anchor').hidden=folders;$('sort-anchor').hidden=folders;$('filter-count').hidden=folders;if(folders){closeFilterMenu();closeSortMenu();}"), 'Folders hides the All and By Title buttons');
  assert.ok(css.includes('.filter-anchor[hidden],.filter-count[hidden]{display:none}'), 'hidden means not shown');
  assert.ok(src.includes("closeSortMenu();closeShelfMenu();closeBookMenus();buildFilterMenu('root');") && src.includes("closeFilterMenu();closeShelfMenu();closeBookMenus();buildSortMenu();") && src.includes("closeFilterMenu();closeSortMenu();closeBookMenus();buildShelfMenu();"), 'opening one menu closes the others');
  assert.ok(src.includes("if(!event.target.closest('.filter-anchor')){closeSortMenu();closeShelfMenu();}") && src.includes("if(!$('shelf-menu')?.hidden){closeShelfMenu();$('shelf-button').focus();}"), 'a press outside and Escape close it');
});

test('wired: Folders draws All Books with the folder browser of a library tab, at the top (or the one library folder), counting every book; Books is the list as before', () => {
  assert.ok(src.includes("allBooksFolders=allBooksView&&validShelf(state.shelf)==='folders',allBooksList=allBooksView&&!allBooksFolders,filtering=isBrowseView()&&!allBooksFolders&&state.filters.length>0;"), 'the filters do not apply to the folders');
  assert.ok(src.includes("const folderBrowser=!query&&allBooksFolders,browserPath=selectedFolder!==null?selectedFolder:allBooksFolders?allBooksFolderRoot(libraryRootFolders().map(root=>root.name)):'';"));
  assert.ok(src.includes("$('all-books-browser').hidden=!allBooksList;\n  $('shelf').hidden=allBooksList;"));
  assert.ok(src.includes("if(allBooksList){const sort=validSort(state.sort),duplicates=hasKind(state.filters,'duplicates');"), 'the list, its letters and orders, as before');
  assert.ok(src.includes("else if(folderBrowser){const directBooks=visible.slice().sort(byTitleName);renderFolderBrowser(browserPath,directBooks,childFolders);}"), 'the same folder browser as a library tab');
  assert.ok(src.includes("(allBooksFolders?scopeBooks().length:visible.length)+' '+((allBooksFolders?scopeBooks().length:visible.length)===1?'book':'books')"), 'All Books counts all its books (a folder tab, those inside the folder)');
  assert.ok(src.includes("const hasVisibleContent=allBooksList?visible.length>0||favoritePosterList.length>0:overview?collectionsList.length>0:visible.length>0||childFolders.length>0;"));
});

test('wired: the choice is remembered with the filters and the order (and by itself when the folders are shown, since there is no list position to capture)', () => {
  assert.ok(src.includes("sort:'title', shelf:'books', userCollections:[]"), 'Books by default');
  assert.ok(src.includes("sort:validSort(state.sort),reverse:state.sortReverse===true,shelf:validShelf(state.shelf)};"), 'captured with the position');
  assert.ok(src.includes("state.sort=validSort(position?.sort);state.sortReverse=position?.reverse===true;state.shelf=validShelf(position?.shelf);"), 'restored with it');
  assert.ok(src.includes("function saveAllBooksShelf(){try{const position=readAllBooksScrollPosition()||{scrollY:0,bookId:null,offset:0,filters:[],sort:'title'};position.shelf=validShelf(state.shelf);localStorage.setItem(allBooksScrollStorageKey(),JSON.stringify(position));}catch{}}"));
  assert.ok(src.includes("function setShelf(mode){closeShelfMenu();if(isAllBooksBrowseVisible())captureAllBooksScrollPosition();state.shelf=validShelf(mode);saveAllBooksShelf();window.scrollTo(0,0);render();window.scrollTo(0,0);if(state.shelf==='books')captureAllBooksScrollPosition();}"));
});
