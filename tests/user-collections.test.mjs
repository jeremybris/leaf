// Run with: node --test
// Collections the person makes (⋮ on a cover > Add to Collection): the model, the routes, what the sidebar and the menu are made from, and how the page is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { collectionView, collectionIdOfView, findCollection, collectionHas, collectionsByName, recentCollections, collectionBooks, MENU_COLLECTIONS } from '../src/renderer/user-collections.js';

const require = createRequire(import.meta.url);
const model = require('../src/main/user-collections.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');
let counter = 0; const makeId = () => 'c' + (++counter);

// ---------------------------------------------------------------------------------------------------- the model
test('a collection gets the name the person typed (tidied), starts empty, and is listed', () => {
  const list = []; const made = model.create(list, '  Sci-Fi   to\tread  ', 1000, makeId);
  assert.equal(made.collection.name, 'Sci-Fi to read'); assert.deepEqual(made.collection.bookIds, []); assert.equal(made.collection.createdAt, 1000); assert.equal(made.collection.updatedAt, 1000); assert.deepEqual(list, [made.collection]);
});

test('names: empty, too long and taken (any case) are refused with a message; a name made of control characters is empty', () => {
  const list = []; model.create(list, 'Favourites 2026', 1, makeId);
  assert.match(model.create(list, '   ', 2, makeId).error, /Type a name/); assert.match(model.create(list, '\u0007\n', 2, makeId).error, /Type a name/);
  assert.match(model.create(list, 'x'.repeat(61), 2, makeId).error, /at most 60/); assert.ok(model.create(list, 'x'.repeat(60), 2, makeId).collection);
  assert.match(model.create(list, 'FAVOURITES   2026', 2, makeId).error, /already a collection named/); assert.equal(list.length, 2, 'nothing was made by a refusal');
  assert.equal(model.nameError(list, 'Favourites 2026', list[0].id), null, 'a collection may keep its own name when renamed');
});

test('adding a book changes the collection (and when); adding it again changes nothing', () => {
  const list = []; const { collection } = model.create(list, 'A', 10, makeId);
  assert.deepEqual(model.addBook(list, collection.id, 'b1', 20), { collection, added: true }); assert.equal(collection.updatedAt, 20); assert.deepEqual(collection.bookIds, ['b1']);
  assert.equal(model.addBook(list, collection.id, 'b1', 30).added, false); assert.equal(collection.updatedAt, 20, 'not changed, so not "recently changed"');
  assert.equal(model.addBook(list, 'nope', 'b1', 30), null);
});

test('taking a book out, renaming, deleting; a book taken out of the library leaves every collection', () => {
  const list = []; const a = model.create(list, 'A', 1, makeId).collection, b = model.create(list, 'B', 1, makeId).collection;
  model.addBook(list, a.id, 'x', 2); model.addBook(list, b.id, 'x', 3); model.addBook(list, b.id, 'y', 3);
  assert.equal(model.removeBook(list, a.id, 'x', 9).removed, true); assert.equal(a.updatedAt, 9); assert.equal(model.removeBook(list, a.id, 'x', 10).removed, false); assert.equal(a.updatedAt, 9);
  assert.equal(model.rename(list, b.id, 'a', 11).error !== undefined, true, 'taken by another collection (any case)');
  assert.equal(model.rename(list, b.id, 'Bee', 12).collection.name, 'Bee'); assert.equal(b.updatedAt, 12); assert.equal(model.rename(list, 'nope', 'Z', 1), null);
  assert.equal(model.dropBook(list, 'x'), true); assert.deepEqual(b.bookIds, ['y']); assert.equal(model.dropBook(list, 'x'), false);
  assert.equal(model.remove(list, a.id), true); assert.equal(model.remove(list, a.id), false); assert.deepEqual(list.map(c => c.name), ['Bee']);
});

test('a marked up copy goes where its original was, and the original stays listed', () => {
  const list = []; const a = model.create(list, 'A', 1, makeId).collection; model.create(list, 'B', 1, makeId);
  model.addBook(list, a.id, 'orig', 2);
  assert.equal(model.copyMembership(list, 'orig', 'copy'), true); assert.deepEqual(a.bookIds, ['orig', 'copy']); assert.equal(model.copyMembership(list, 'orig', 'copy'), false); assert.deepEqual(list[1].bookIds, []);
});

test('what was saved is made safe: bad entries, repeated ids and names, non-text book ids and an absurd size are dropped', () => {
  const big = Array.from({ length: 5 }, (_, i) => 'b' + i);
  const clean = model.sanitize([null, 5, { id: 'a', name: ' Keep ', createdAt: 5, bookIds: ['x', 'x', 7, null, 'y'] }, { id: 'a', name: 'Same id' }, { id: 'b', name: 'keep' }, { id: 'c', name: '' }, { id: '', name: 'No id' }, { id: 'd', name: 'x'.repeat(80) }, { id: 'e', name: 'Fine', createdAt: -4, updatedAt: 'soon', bookIds: 'nope' }, { id: 'f', name: 'Big', bookIds: big }]);
  assert.deepEqual(clean.map(c => c.name), ['Keep', 'Fine', 'Big']); assert.deepEqual(clean[0].bookIds, ['x', 'y']); assert.equal(clean[0].updatedAt, 5, 'no updatedAt: the creation time'); assert.deepEqual(clean[1].bookIds, []); assert.equal(clean[1].createdAt, 0);
  assert.deepEqual(model.sanitize(undefined), []); assert.deepEqual(model.sanitize({ not: 'a list' }), []);
});

// ---------------------------------------------------------------------------------------------------- the routes
function routes({ local = true, books = ['b1', 'b2'], catalog: given = null } = {}) {
  const start = main.indexOf('// Collections the person makes'), end = main.indexOf("web.put('/api/folder/rename'"); assert.ok(start > 0 && end > start);
  const table = {}, web = {}; for (const method of ['get', 'post', 'put', 'delete']) web[method] = (path, handler) => { table[method.toUpperCase() + ' ' + path] = handler; };
  const state = { persisted: 0, userCollections: [] };
  new Function('web', 'localRequest', 'userCollectionsModel', 'crypto', 'catalog', 'persist', 'state', 'hostConn', 'let userCollections = state.userCollections;\n' + main.slice(start, end) + '\nstate.get = () => userCollections;')(
    web, () => local, model, { randomBytes: () => ({ toString: () => 'ab12' + (++counter) }) }, given || books.map(id => ({ id })), () => { state.persisted++; }, state, { hasBook: () => false });
  const call = (key, { params = {}, body = {} } = {}) => { const res = { code: 200, json(value) { this.body = value; return this; }, status(code) { this.code = code; return this; } }; table[key]({ params, body }, res); return res; };
  return { call, state, table };
}

test('routes: create (with the book that was being added), add, take out, rename, delete', () => {
  const r = routes();
  let res = r.call('POST /api/collections', { body: { name: 'Read soon', bookId: 'b1' } }); assert.equal(res.code, 200); const id = res.body.collection.id; assert.deepEqual(res.body.collection.bookIds, ['b1']); assert.equal(res.body.userCollections.length, 1); assert.equal(r.state.persisted, 1);
  res = r.call('POST /api/collections', { body: { name: 'read SOON' } }); assert.equal(res.code, 400); assert.match(res.body.error, /already a collection/); assert.equal(r.state.persisted, 1, 'a refusal saves nothing');
  res = r.call('POST /api/collections/:id/books', { params: { id }, body: { bookId: 'b2' } }); assert.equal(res.body.added, true); assert.deepEqual(res.body.collection.bookIds, ['b1', 'b2']);
  res = r.call('POST /api/collections/:id/books', { params: { id }, body: { bookId: 'b2' } }); assert.equal(res.body.added, false); assert.equal(r.state.persisted, 2, 'adding it again saves nothing');
  res = r.call('POST /api/collections/:id/books', { params: { id }, body: { bookId: 'gone' } }); assert.equal(res.code, 404); assert.match(res.body.error, /no longer in the library/);
  res = r.call('POST /api/collections/:id/books', { params: { id: 'nope' }, body: { bookId: 'b1' } }); assert.equal(res.code, 404); assert.match(res.body.error, /no longer exists/);
  res = r.call('DELETE /api/collections/:id/books/:bookId', { params: { id, bookId: 'b1' } }); assert.equal(res.body.removed, true); assert.deepEqual(res.body.collection.bookIds, ['b2']);
  res = r.call('PUT /api/collections/:id', { params: { id }, body: { name: 'Later' } }); assert.equal(res.body.collection.name, 'Later'); res = r.call('PUT /api/collections/:id', { params: { id: 'nope' }, body: { name: 'x' } }); assert.equal(res.code, 404);
  res = r.call('DELETE /api/collections/:id', { params: { id } }); assert.equal(res.body.removed, true); assert.deepEqual(res.body.userCollections, []); assert.equal(r.call('DELETE /api/collections/:id', { params: { id } }).code, 404);
});

test('routes: nothing can be changed from another computer', () => {
  const r = routes({ local: false });
  for (const [key, options] of [['POST /api/collections', { body: { name: 'x' } }], ['PUT /api/collections/:id', { params: { id: 'a' }, body: { name: 'x' } }], ['DELETE /api/collections/:id', { params: { id: 'a' } }], ['POST /api/collections/:id/books', { params: { id: 'a' }, body: { bookId: 'b1' } }], ['DELETE /api/collections/:id/books/:bookId', { params: { id: 'a', bookId: 'b1' } }]]) {
    const res = r.call(key, options); assert.equal(res.code, 403, key); assert.match(res.body.error, /only be changed on the computer/);
  }
  assert.equal(r.state.persisted, 0); assert.deepEqual(r.state.get(), []);
});

test('wired in the app: saved with the library, loaded safely, sent only to this computer, kept in step when a book is removed or a marked up copy is made; "split" still comes first', () => {
  assert.match(main, /userCollectionsModel = require\('\.\/user-collections\.cjs'\)/);
  assert.match(main, /splitCollections, userCollections, duplicates, filterCache, hostConnection: hostConn\.persisted\(\), remoteFavorites: \[\.\.\.remoteFavorites\], books: catalog,/); assert.match(main, /userCollections = userCollectionsModel\.sanitize\(saved\.userCollections\);/);
  assert.match(main, /splitCollections, userCollections: local \? userCollections : \[\], duplicates, filterCache \};/);
  assert.match(main, /userCollectionsModel\.dropBook\(userCollections, book\.id\);/); assert.match(main, /userCollectionsModel\.syncFamilies\(userCollections, next\);/, 'a scan that links copies by name joins them to their original\u2019s collections'); assert.match(main, /userCollectionsModel\.copyMembership\(userCollections, copy\.id, original\.id\);[^\n]*userCollectionsModel\.dropBook\(userCollections, copy\.id\);/, 'Remove Local Copy hands the collections back'); assert.match(main, /if \(original\) \{ Object\.assign\(original, markedUp\.readingStateOf\(copy\)\); userCollectionsModel\.copyMembership\(userCollections, copy\.id, original\.id\); \}\s*userCollectionsModel\.dropBook\(userCollections, copy\.id\); catalog\.splice\(i, 1\)/, 'a copy deleted outside Leaf hands them back'); assert.match(main, /const joined = userCollectionsModel\.syncFamilies\(userCollections, catalog\);/); assert.match(main, /userCollectionsModel\.copyMembership\(userCollections, original\.id, copyId\);/);
  assert.ok(main.indexOf("web.put('/api/collections/split'") < main.indexOf("web.put('/api/collections/:id'"), 'a route with a parameter must not catch /split');
});

// ---------------------------------------------------------------------------------------------------- what the page is made from
const c = (id, name, updatedAt, createdAt = updatedAt, bookIds = []) => ({ id, name, createdAt, updatedAt, bookIds });

test('the collections are listed alphabetically on the Collections page and in the pop-up (numbers as numbers, case ignored)', () => {
  assert.deepEqual(collectionsByName([c('1', 'zebra', 1), c('2', 'Apple', 1), c('3', 'item 10', 1), c('4', 'Item 2', 1), c('5', 'banana', 1)]).map(x => x.name), ['Apple', 'banana', 'Item 2', 'item 10', 'zebra']);
  assert.deepEqual(collectionsByName(undefined), []);
});

test('the menu lists the five that changed last, the latest first; fewer when there are fewer, none when there are none', () => {
  assert.equal(MENU_COLLECTIONS, 5);
  const seven = Array.from({ length: 7 }, (_, i) => c('id' + i, 'C' + i, 100 + i));
  assert.deepEqual(recentCollections(seven).map(x => x.name), ['C6', 'C5', 'C4', 'C3', 'C2']);
  assert.deepEqual(recentCollections(seven.slice(0, 3)).map(x => x.name), ['C2', 'C1', 'C0']); assert.deepEqual(recentCollections([]), []); assert.deepEqual(recentCollections(undefined), []);
  assert.deepEqual(recentCollections([c('a', 'Old', 5, 1), c('b', 'Just made', 5, 9)]).map(x => x.name), ['Just made', 'Old'], 'same time of change: the newer collection first');
});

test('a collection\'s books are the ones that are in the library; views and ids', () => {
  const books = [{ id: 'a' }, { id: 'b' }, { id: 'c' }], coll = c('x', 'X', 1, 1, ['c', 'gone', 'a']);
  assert.deepEqual(collectionBooks(books, coll).map(b => b.id), ['a', 'c']); assert.equal(collectionHas(coll, 'gone'), true); assert.equal(collectionHas(null, 'a'), false);
  assert.equal(collectionView('x1'), 'ucoll:x1'); assert.equal(collectionIdOfView('ucoll:x1'), 'x1'); assert.equal(collectionIdOfView('collection:x1'), null); assert.equal(collectionIdOfView('Home'), null); assert.equal(collectionIdOfView(undefined), null);
  assert.equal(findCollection([coll], 'x'), coll); assert.equal(findCollection([coll], 'y'), null); assert.equal(findCollection(undefined, 'y'), null);
});

// ---------------------------------------------------------------------------------------------------- the page
test('wired: the menu item is right under "Open Containing Folder", with an arrow, and the submenu is the list and "Create New Collection…" (and "View All Collections…" above them when there are more than five)', () => {
  assert.ok(src.includes('menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,collectionItems.remove,markedUpFolder,'), 'beneath Open Containing Folder, and Mark Book as Read right under Add to Collection');
  assert.ok(src.includes("makeMenuSub('Add to Collection'") && src.includes("label.textContent=labelText;const arrow=document.createElement('span');arrow.className='book-menu-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='\u203A';"), 'a right arrow at the end');
  assert.ok(src.includes("for(const collection of recentCollections(state.userCollections,MENU_COLLECTIONS))") && src.includes("create.textContent='Create New Collection…';"));
  assert.ok(src.includes("wrap.addEventListener('mouseenter'") && src.includes("parent.onclick=event=>{event.stopPropagation();open(false);};"), 'opens on hover and on click');
  assert.ok(src.includes('let left=menu.right+2;if(left+width>room-8)left=Math.max(8,menu.left-width-2);'), 'directly to the right of the menu, on the left only when there is no room');
  assert.ok(src.includes('add.wrap.hidden=!isLocalApp;remove.wrap.hidden=!(isLocalApp&&'), 'other computers cannot change the library');
  assert.match(css, /\.book-submenu\{position:fixed;/);
});

test('wired: the one Collections tab is under Favorites; a collection is a view with its own name, heading buttons and empty message', () => {
  assert.ok(html.indexOf('data-view="Favorites"') < html.indexOf('id="collections-tab"') && html.indexOf('id="collections-tab"') < html.indexOf('id="library-root-label"'));
  assert.ok(src.includes("  tabs.replaceChildren(...roots.map(makeLibraryRootTab));\n  renderCollectionsTab();renderHostStatus();\n}") || src.includes("  tabs.replaceChildren(...roots.map(makeLibraryRootTab));\r\n  renderCollectionsTab();renderHostStatus();\r\n}"));
  assert.ok(src.includes("if (userCollection&&!userCollectionIds.has(b.id)) return false;") && src.includes(': userCollection ? userCollection.name : state.view === \'Collections\''));
  assert.ok(src.includes("state.userCollections=Array.isArray(data.userCollections)?data.userCollections:[];") && src.includes("if(Array.isArray(data.userCollections))state.userCollections=data.userCollections;"));
  assert.ok(src.includes("'This collection is empty.'") && src.includes("$('user-collection-actions').hidden=!(isLocalApp&&userCollection);"));
  assert.ok(src.includes("the collection that was open is gone"));
  assert.match(html, /<div class="backdrop" id="collection-backdrop">[\s\S]*aria-labelledby="collection-heading"[\s\S]*id="collection-name" type="text" maxlength="60"[\s\S]*id="collection-error" role="alert"/);
});

test('the README describes Add to Collection', () => {
  assert.match(readme, /- Collections of your own\. /); assert.match(readme, /Add to Collection/); assert.match(readme, /Create New Collection/);
});

// ---------------------------------------------------------------------------------------------------- after the review
test('names: accents are written one way, characters that show nothing are dropped, so look-alike names are the same name', () => {
  const list = []; const nfc = 'Caf\u00e9', nfd = 'Cafe\u0301';
  assert.equal(model.cleanName(nfd), nfc); assert.ok(model.create(list, nfc, 1, makeId).collection); assert.match(model.create(list, nfd, 2, makeId).error, /already a collection/);
  assert.equal(model.cleanName('a\u200bb\u00adc\ufeff'), 'abc'); assert.match(model.create(list, '\u200b\u200c\u200d\u2060', 3, makeId).error, /Type a name/); assert.match(model.create(list, 'Caf\u200be\u0301', 3, makeId).error, /already a collection/);
  assert.equal(model.sanitize([{ id: 'a', name: nfc }, { id: 'b', name: nfd }]).length, 1, 'such duplicates do not survive a reload either');
});

test('the limits hold: 500 collections, 64-character ids, 100000 books in a collection', () => {
  const many = Array.from({ length: 520 }, (_, i) => ({ id: 'id' + i, name: 'Name ' + i }));
  assert.equal(model.sanitize(many).length, model.MAX_COLLECTIONS);
  const full = model.sanitize(many.slice(0, 500)); assert.match(model.create(full, 'One too many', 1, makeId).error, /too many collections/); assert.equal(full.length, 500);
  assert.deepEqual(model.sanitize([{ id: 'x'.repeat(65), name: 'Long id' }, { id: 'y'.repeat(64), name: 'Fine id', bookIds: ['b'.repeat(65), 'b'.repeat(64)] }]).map(c => [c.name, c.bookIds.length]), [['Fine id', 1]]);
  const ids = Array.from({ length: model.MAX_BOOKS + 5 }, (_, i) => 'b' + i), loaded = model.sanitize([{ id: 'c', name: 'Huge', bookIds: ids }]);
  assert.equal(loaded[0].bookIds.length, model.MAX_BOOKS); const done = model.addBook(loaded, 'c', 'one-more', 5); assert.equal(done.added, false); assert.match(done.error, /full/);
});

const original = { id: 'o', path: 'D:\\B\\Dune.pdf', markedUpCopies: ['D:\\B\\Dune (with pen markings).pdf', 'D:\\B\\Dune (with pen markings 2).pdf'] };
const copy1 = { id: 'c1', path: 'D:\\B\\Dune (with pen markings).pdf', markedUpFrom: original.path }, copy2 = { id: 'c2', path: 'D:\\B\\Dune (with pen markings 2).pdf', markedUpFrom: original.path }, other = { id: 'x', path: 'D:\\B\\Other.pdf' };

test('a book and its marked-up copies are one family; a book with no copy has none', () => {
  const map = model.families([original, copy1, copy2, other]);
  for (const id of ['o', 'c1', 'c2']) assert.deepEqual([...map.get(id)].sort(), ['c1', 'c2', 'o'], id); assert.equal(map.has('x'), false);
  assert.equal(model.families([{ id: 'a', path: 'p' }, { id: 'b', path: 'q' }]).size, 0); assert.equal(model.families([copy1]).size, 0, 'a copy whose original is not in the library has no family');
  assert.deepEqual([...model.families([{ id: 'o', path: 'P', markedUpCopies: [] }, { id: 'c', path: 'Q', markedUpFrom: 'P' }]).get('o')].sort(), ['c', 'o'], 'linked only by the copy\u2019s markedUpFrom');
});

test('syncFamilies: whoever of a family is in a collection, they all are; nothing else changes (not even the time)', () => {
  const list = [{ id: 'k1', name: 'K1', createdAt: 1, updatedAt: 7, bookIds: ['c1', 'x'] }, { id: 'k2', name: 'K2', createdAt: 1, updatedAt: 8, bookIds: ['o'] }, { id: 'k3', name: 'K3', createdAt: 1, updatedAt: 9, bookIds: ['x'] }];
  assert.equal(model.syncFamilies(list, [original, copy1, copy2, other]), true);
  assert.deepEqual([...list[0].bookIds].sort(), ['c1', 'c2', 'o', 'x']); assert.deepEqual([...list[1].bookIds].sort(), ['c1', 'c2', 'o']); assert.deepEqual(list[2].bookIds, ['x']); assert.deepEqual(list.map(c => c.updatedAt), [7, 8, 9]);
  assert.equal(model.syncFamilies(list, [original, copy1, copy2, other]), false, 'a second pass finds nothing to do'); assert.equal(model.syncFamilies(list, []), false);
});

test('routes: adding or taking out a marked up copy does the same to its original (so it survives the copy being removed)', () => {
  const r = routes({ catalog: [{ ...original }, { ...copy1 }, { ...other }] });
  const made = r.call('POST /api/collections', { body: { name: 'Study' } }).body.collection.id;
  let res = r.call('POST /api/collections/:id/books', { params: { id: made }, body: { bookId: 'c1' } }); assert.equal(res.body.added, true); assert.deepEqual([...res.body.collection.bookIds].sort(), ['c1', 'o']);
  res = r.call('POST /api/collections/:id/books', { params: { id: made }, body: { bookId: 'o' } }); assert.equal(res.body.added, false, 'already there, both of them');
  res = r.call('DELETE /api/collections/:id/books/:bookId', { params: { id: made, bookId: 'c1' } }); assert.equal(res.body.removed, true); assert.deepEqual(res.body.collection.bookIds, [], 'taken out of the visible copy: the hidden original goes too, so it does not come back later');
  res = r.call('POST /api/collections/:id/books', { params: { id: made }, body: { bookId: 'x' } }); assert.deepEqual(res.body.collection.bookIds, ['x'], 'a book with no copy is just itself');
  res = r.call('POST /api/collections', { body: { name: 'Made from the copy', bookId: 'c1' } }); assert.deepEqual([...res.body.collection.bookIds].sort(), ['c1', 'o'], 'a collection made from a menu on the visible copy starts with the pair');
});

test('routes: a full collection answers with its own message', () => {
  const r = routes(); const made = r.call('POST /api/collections', { body: { name: 'Huge' } }).body.collection.id;
  r.state.get().find(c => c.id === made).bookIds.push(...Array.from({ length: model.MAX_BOOKS }, (_, i) => 'z' + i));
  const res = r.call('POST /api/collections/:id/books', { params: { id: made }, body: { bookId: 'b1' } }); assert.equal(res.code, 400); assert.match(res.body.error, /full/);
});

test('wired in the page: the dialog is not closed by a drag or a double click, focus goes back to the \u22EE button, the toast tells the truth, long names are cut', () => {
  assert.ok(src.includes("backdrop.onmousedown=event=>{pressedOnBackdrop=event.target===backdrop;};") && src.includes("const clean=pressedOnBackdrop&&event.target===backdrop&&Date.now()-openedAt>400;"));
  assert.ok(src.includes("const trigger=add.wrap.parentElement?.previousElementSibling||null;closeBookMenus();createCollectionFor(book,trigger);") && src.includes("previous=returnTo||document.activeElement"));
  assert.ok(src.includes("(book&&reply.collection.bookIds.includes(book.id)?' and added '+quoted(title)+'.':'.')"));
  assert.match(css, /\.book-submenu\{position:fixed;z-index:40;display:grid;grid-template-columns:minmax\(0,1fr\);/);
});