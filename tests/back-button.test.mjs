// Run with: node --test
// The big arrow back at the top left of a collection or a folder (src/renderer/view-history.js and how src.js uses it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createViewHistory, backFallback } from '../src/renderer/view-history.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');

test('back goes to the page that was shown before, one page at a time, and going back is not a new page', () => {
  const history = createViewHistory();
  assert.equal(history.back('collection:x'), null, 'nothing before it and no page above: nothing');
  history.push({ view: 'Home', shelf: null }); history.push({ view: 'All books', shelf: 'list' }); history.push({ view: 'folder:a', shelf: 'folders' });
  assert.equal(history.size(), 3);
  assert.deepEqual(history.back('folder:a/b'), { view: 'folder:a', shelf: 'folders' }); assert.equal(history.size(), 2, 'what was gone back to is taken out');
  assert.deepEqual(history.back('folder:a'), { view: 'All books', shelf: 'list' });
  assert.deepEqual(history.back('All books'), { view: 'Home', shelf: null }); assert.equal(history.size(), 0);
  assert.equal(history.back('Home'), null);
});

test('the same page twice in a row is kept once; a page that is this very page, or is gone, is passed over; a long history keeps the last 60', () => {
  const history = createViewHistory();
  history.push({ view: 'All books' }); history.push({ view: 'All books' }); assert.equal(history.size(), 1);
  history.push({ view: 'ucoll:7' }); history.push({ view: 'Home' }); history.push(null); history.push({ view: '' }); history.push({}); assert.equal(history.size(), 3);
  assert.deepEqual(history.back('collection:y', { exists: view => view !== 'ucoll:7' && view !== 'Home' }), { view: 'All books', shelf: null }, 'the collection that was deleted is passed over, and so is a page that is gone');
  history.push({ view: 'Home' }); history.push({ view: 'collection:y' });
  assert.deepEqual(history.back('collection:y'), { view: 'Home', shelf: null }, 'the page itself is not "before" itself');
  const long = createViewHistory({ limit: 60 }); for (let i = 0; i < 100; i++) long.push({ view: 'folder:' + i }); assert.equal(long.size(), 60); assert.equal(long.back('x').view, 'folder:99'); for (let i = 0; i < 58; i++) long.back('x'); assert.equal(long.back('x').view, 'folder:40'); assert.equal(long.size(), 0);
});

test('with no page before, the arrow goes to the page above: All books for a series collection, the Collections page for one of yours, the folder above (or All books for a top folder)', () => {
  const history = createViewHistory(), up = view => history.back(view, { fallback: backFallback });
  assert.deepEqual(up('collection:harry-potter'), { view: 'All books', shelf: null });
  assert.deepEqual(up('ucoll:3'), { view: 'Collections', shelf: null });
  assert.deepEqual(up('folder:Naruto'), { view: 'All books', shelf: null });
  assert.deepEqual(up('folder:' + encodeURIComponent('Naruto/Vol 1')), { view: 'folder:Naruto', shelf: null });
  assert.deepEqual(history.back('folder:' + encodeURIComponent('A/B/C'), { fallback: view => backFallback(view, 'folders') }), { view: 'folder:' + encodeURIComponent('A/B'), shelf: 'folders' }, 'in the folders layout the folder above is shown in it too');
  assert.deepEqual(backFallback('Favorites'), { view: 'Home', shelf: null }); assert.deepEqual(backFallback('folder:%E0%A4%A'), { view: 'All books', shelf: null }, 'a bad address does not throw');
  assert.equal(up('Home'), null, 'Home has nothing above it');
});

test('wired: the arrow is the black disc with the white arrow, hidden until a collection or a folder is open, and replaces the text there; setView keeps the history; the arrow goes back', () => {
  const button = html.slice(html.indexOf('<button id="back-btn"'), html.indexOf('</button>', html.indexOf('<button id="back-btn"')));
  assert.ok(button.includes('class="back-btn"') && button.includes('aria-label="Back"') && button.includes('title="Back"') && button.includes(' hidden>') && button.includes('<circle cx="50" cy="50" r="49" fill="#000" stroke="#d9dde0" stroke-width="2"/>') && button.includes('fill="#fff"') && button.includes(' C58 23.5 72 31 71 47.5 ') && button.includes('stroke-linejoin="round"'), 'a button, hidden, with the disc and the arrow');
  assert.ok(html.indexOf('id="back-btn"') < html.indexOf('id="breadcrumb"') && html.includes('<div class="breadcrumb" id="breadcrumb">Your Library <span>/</span> <b id="crumb">Home</b></div>'), 'the arrow is before the text, which is still there for the other pages');
  for (const rule of ['.back-btn{flex:none;width:46px;height:46px;margin:-5px 0;', 'border-radius:50%;background:#000;line-height:0;', '.back-btn:focus-visible{outline:', '.back-btn[hidden],.breadcrumb[hidden]{display:none}']) assert.ok(css.includes(rule), rule);
  assert.ok(src.includes("import { createViewHistory, backFallback } from './view-history.js';") && src.includes('const viewHistory=createViewHistory();let viewGoingBack=false;'));
  assert.ok(src.includes("if(!viewGoingBack&&view!==state.view)viewHistory.push({view:state.view,shelf:isBrowseView()?state.shelf:null});state.view=view;"), 'a page that is left is kept, once, and not when going back');
  assert.ok(src.includes("function goBack(){const target=viewHistory.back(state.view,{exists:viewStillExists,fallback:view=>backFallback(view,isBrowseView()?state.shelf:null)});if(!target)return;viewGoingBack=true;try{setView(target.view,target.shelf?{shelf:target.shelf}:{});}finally{viewGoingBack=false;}}") && src.includes("$('back-btn').onclick=goBack;"));
  assert.ok(src.includes("const showBack=selectedFolder!==null||selectedCollection!==null||!!userCollection;$('back-btn').hidden=!showBack;$('breadcrumb').hidden=showBack;"), 'the arrow for a folder, a series collection and a collection of yours');
  assert.ok(src.includes("$('crumb').textContent = selectedFolder!==null"), 'the text is still made (for the pages that show it)');
  assert.ok(readme.includes('A big arrow back (1.8.65)'));
});
