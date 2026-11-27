// Run with: node --test
// The sidebar of 1.8.35: no "leaf" name and picture at the top (the tabs start at the top), no Finished tab (its list is now the Finished filter of
// All Books, in the status group with Unread Books and Currently Reading), and the tab of a library folder has its icon centred like the others when
// the sidebar is closed: the room kept for its ✎ button is only kept while the sidebar is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FILTER_GROUPS, toggleFilter, matchesFilters, normalizeFilters, hasFilter } from '../src/renderer/filters.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');

test('the name and the picture at the top of the sidebar are gone, with their styles; the browser tab keeps the icon', () => {
  assert.ok(!html.includes('class="brand"') && !html.includes('brand-mark'), 'no brand block');
  assert.ok(!css.includes('.brand'), 'no brand rules');
  assert.match(html, /<aside class="sidebar">\n\s*<div class="side-label">Your Space<\/div>\n\s*<button class="nav active" data-view="Home"/, 'the tabs come first');
  assert.match(html, /<link rel="icon" type="image\/png" href="\/app-icon\.png">/);
});

test('the Finished tab is gone from the sidebar and from the views; its list is the Finished filter', () => {
  assert.ok(!html.includes('data-view="Finished"'), 'no tab');
  assert.ok(!src.includes("state.view === 'Finished'"), 'no view');
  assert.equal(FILTER_GROUPS.finished, 'status', 'in the status group with Unread Books and Currently Reading');
  assert.ok(src.includes("if(filter.kind==='finished')return 'Finished';"), 'its name on the chip');
  assert.ok(src.includes("case 'finished':return sets.finished.has(book.id);"), 'a book passes it when it is read');
  assert.ok(src.includes("if(status==='Finished')sets.finished.add(book.id);") && src.includes("finished:new Set(),format:") && src.includes("sets.finished.delete(id);"), 'the set of finished books, kept like the others');
  assert.ok(src.includes("for(const id of take(saved.finished))sets.finished.add(id);") && src.includes("finished:keep(sets.finished),") && main.includes("finished: ids(body.finished),"), 'saved with the filter cache and read back');
  assert.ok(src.includes("if(kind==='finished')return sets.finished.size;"), 'its count in the menu');
  assert.ok(src.includes("row('reading',null,'Currently Reading');row('finished',null,'Finished');row('favorites',null,'Favorites');"), 'the row sits under Currently Reading, above Favorites');
  assert.ok(src.includes("onlyFilter('finished')?'No finished books yet.'"), 'an empty list is explained');
});

test('the Finished filter behaves like the other status filters: on and off, either with Unread, kept when saved', () => {
  const sets = { unread: new Set(['u']), reading: new Set(['r']), finished: new Set(['f']) };
  const test = book => filter => (filter.kind === 'finished' ? sets.finished.has(book) : filter.kind === 'unread' ? sets.unread.has(book) : filter.kind === 'reading' ? sets.reading.has(book) : true);
  let filters = toggleFilter([], 'finished'); assert.deepEqual(filters, [{ kind: 'finished', value: null }]);
  assert.equal(matchesFilters(filters, test('f')), true); assert.equal(matchesFilters(filters, test('u')), false); assert.equal(matchesFilters(filters, test('r')), false);
  filters = toggleFilter(filters, 'unread'); assert.equal(matchesFilters(filters, test('f')), true); assert.equal(matchesFilters(filters, test('u')), true, 'either'); assert.equal(matchesFilters(filters, test('r')), false);
  filters = toggleFilter(filters, 'finished'); assert.equal(hasFilter(filters, 'finished'), false, 'off again');
  assert.deepEqual(normalizeFilters([{ kind: 'finished' }, { kind: 'finished', value: 'x' }]), [{ kind: 'finished', value: null }], 'saved and read back as one filter without a value');
});

test('the tab of a library folder keeps room for its ✎ button only while the sidebar is open, so its icon is centred like the others when it is closed', () => {
  assert.doesNotMatch(css, /(^|[};])\.library-root-entry \.library-root-tab\{padding-right:42px\}/, 'the old rule, which applied closed too, is gone');
  assert.ok(css.includes('.sidebar:hover .library-root-entry .library-root-tab{padding-right:42px}'), 'the room is kept while the pointer is in the sidebar');
  assert.ok(css.includes('.sidebar .nav{width:100%;height:42px;justify-content:flex-start;gap:12px;padding:11px 16px;'), 'closed, every tab\'s icon sits 16 px in, the middle of the sidebar (since 1.8.39 the same padding open and closed)');
  assert.ok(css.includes('.library-root-edit{position:absolute;right:6px;top:7px;'), 'the button sits in that room');
  assert.ok(css.includes('overflow:auto;padding-right:0}.sidebar:hover .library-root-tabs{padding-right:2px}'), 'the room kept clear of the scrollbar, likewise (closed, it put the icon a pixel left of the others)');
});

test('the README says it', () => {
  for (const text of ['The sidebar (1.8.35): the "leaf" name and its picture at the top are gone', 'the Finished tab is gone too (its list is the Finished filter of All Books)', 'has its bookshelf icon centred like the other icons when the sidebar is closed', 'Currently Reading, Finished (the books that are read', 'Unread Books, Currently Reading and Finished are one group (two on: either)']) assert.ok(readme.includes(text), text);
});
