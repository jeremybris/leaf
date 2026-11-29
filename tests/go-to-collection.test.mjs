// "Go to Collection" in the ⋮ menu of a cover (2.0.11): the collection Leaf made of a book and the others of its series, opened; not there for a book that is in none.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
function functionSource(name) { const start = src.indexOf('function ' + name + '('); assert.ok(start >= 0, name); const end = src.indexOf('\n', start); return src.slice(start, end); }

// The real autoCollectionOf against a small library: a series is the word before the number of a title here.
function page({ books, split = [], scope = null }) {
  const seriesOf = book => { const found = /^(.*?)\s+\d+$/.exec(book.title); return found ? { key: found[1].toLowerCase(), name: found[1] } : null; };
  const state = { books, splitCollections: new Set(split) };
  const make = new Function('state', 'seriesOf', 'scopeBooks', functionSource('autoCollectionOf') + '\n' + functionSource('collectionName') + '\nreturn autoCollectionOf;');
  return make(state, seriesOf, () => (scope ? books.filter(scope) : books));
}
const book = (title, extra = {}) => ({ id: title, title, ...extra });

test('a book of a series that has another book in the library is in a collection: its key, its name, and whether the tab that is open holds the collection too', () => {
  const books = [book('Lantern Fox Courier 01', { favorite: true }), book('Lantern Fox Courier 02'), book('Midnight Ramen Detective 01'), book('Dune')];
  const of = page({ books });
  assert.deepEqual(of(books[0]), { key: 'lantern fox courier', name: 'Lantern Fox Courier', inScope: true }); assert.deepEqual(of(books[1]), { key: 'lantern fox courier', name: 'Lantern Fox Courier', inScope: true });
  assert.equal(of(books[2]), null, 'the only book of its series: no collection'); assert.equal(of(books[3]), null, 'a book of no series');
  assert.equal(page({ books, split: ['lantern fox courier'] })(books[0]), null, 'a collection that was taken apart is not one');
  assert.deepEqual(page({ books, scope: item => item.favorite })(books[0]), { key: 'lantern fox courier', name: 'Lantern Fox Courier', inScope: false }, 'on a tab that shows only one of its books (Favorites): the collection is opened from all the books');
});

test('wired: the item is right under "Add to Collection", hidden when there is no collection or on the page of that collection, and opens its page', () => {
  assert.ok(src.includes("goCollection.textContent='Go to Collection';const ownCollection=autoCollectionOf(book);goCollection.hidden=!ownCollection||parseSeriesView(state.view)?.key===ownCollection.key;"), 'not shown for a book in no collection, nor on the collection\'s own page');
  assert.ok(src.includes("if(ownCollection)goCollection.title='Open the '+ownCollection.name+' Collection';"), 'the tooltip names the collection');
  assert.ok(src.includes("goCollection.onclick=event=>{event.stopPropagation();closeBookMenus();const found=autoCollectionOf(book);if(!found)return;setView(seriesView(found.key,found.inScope&&isBrowseView()&&scopeName()?state.view:''));};"), 'its page: of the tab that is open when that tab holds the collection, else of all the books');
  assert.ok(src.includes('menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,collectionItems.remove,markedUpFolder,removeLocal,regroup,remove);'));
});
