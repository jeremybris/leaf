// Run with: node --test
// A page that is opened starts at its top: setView of src/renderer/src.js run with stand-ins for the page (a collection from All books, the Collections tab, a genre), except All books and the folder tabs, which come back to the place they remembered.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
function functionSource(name) {
  const start = src.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is there');
  let depth = 0, i = src.indexOf(') {', start) + 2, quote = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}

function world(saved) {
  const log = [], state = { view: 'Home', query: '', shelf: 'books' };
  const code = functionSource('setView') + '\nreturn setView;';
  const setView = new Function('state', '$', 'isAllBooksBrowseVisible', 'captureAllBooksScrollPosition', 'clearTimeout', 'allBooksScrollSaveTimer', 'isBrowseView', 'restoreAllBooksFilter', 'validShelf', 'saveAllBooksShelf', 'document', 'render', 'readAllBooksScrollPosition', 'restoreAllBooksScrollPosition', 'window', 'viewHistory', 'viewGoingBack', code)(
    state, () => ({ value: '' }), () => false, () => log.push('capture'), () => {}, 0, () => state.view === 'All books' || state.view.startsWith('folder:'), () => {}, value => value, () => {}, { querySelectorAll: () => [] }, () => log.push('render:' + state.view), () => saved, () => log.push('restore'), { scrollTo: (x, y) => log.push('scrollTo:' + x + ',' + y) }, { push() {} }, false);
  return { setView, log, state };
}

test('a collection (automatic or of the Collections tab), the Collections tab and the other tabs open at their top, after the page is drawn', () => {
  for (const view of ['collection:naruto', 'collection-9', 'Collections', 'Home', 'Favorites', 'host', 'genre:Fantasy']) {
    const w = world({ scrollY: 6000, bookId: 'x', offset: 10 }); w.setView(view);
    assert.deepEqual(w.log, ['render:' + view, 'scrollTo:0,0'], view + ': drawn, then at the top, and the place All books remembered is not used');
  }
});

test('All books and the folder tabs come back to the place they remembered; a place never remembered is the top', () => {
  for (const view of ['All books', 'folder:Manga%2FNaruto']) {
    const w = world({ scrollY: 6000, bookId: 'x', offset: 10 }); w.setView(view); assert.deepEqual(w.log, ['render:' + view, 'restore'], view + ': the remembered place');
    const none = world(null); none.setView(view); assert.deepEqual(none.log, ['render:' + view, 'scrollTo:0,0'], view + ': nothing remembered, the top');
  }
});

test('wired: the genre chips start at the top too, and the left tabs, the collection cards and the crumbs all go through setView', () => {
  assert.ok(src.includes("document.querySelectorAll('.nav').forEach(n=>n.classList.remove('active'));render();window.scrollTo(0,0);};return btn;"), 'a genre');
  assert.ok(src.includes("const open=()=>{if(parseSeriesView(state.view))return;setView(seriesView(collection.key,isBrowseView()&&scopeName()?state.view:''));};") && src.includes('const open=()=>{guardCollectionClicks();setView(collectionView(collection.id));};') && src.includes("document.querySelectorAll('.nav[data-view]').forEach(n=>n.addEventListener('click',()=>setView(n.dataset.view)));"), 'an automatic collection, one of the Collections tab, a left tab');
});
