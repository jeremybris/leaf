// Run with: node --test
// All Books: several filters on at once (a tick beside each; a click on one that is on turns it off), and the filters over a library that is streamed from another computer.
// filters.js is tested as it is; the functions of src.js are cut out of its text and run against stand-ins for the page.
import test from 'node:test';
import { parseFolderView, parseSeriesView } from '../src/renderer/view-scope.js';
import { inFolder } from '../src/renderer/book-folders.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as F from '../src/renderer/filters.js';
import { readStatus } from '../src/renderer/read-state.js';
import { pagesOf } from '../src/renderer/duplicates.js';
import { firstShownIndex } from '../src/renderer/lazy-cards.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css');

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
function lineStartingWith(text) { const start = src.indexOf(text); assert.ok(start >= 0, text + ' is in src.js'); return src.slice(start, src.indexOf('\n', start)); }
const constLine = name => lineStartingWith('const ' + name + '=');

const on = (kind, value = null) => ({ kind, value });

// ---------------------------------------------------------------------------------------------------- filters.js
test('a click turns a filter on (last), and a click on one that is on turns it off; the list that was given is never changed', () => {
  const none = []; let list = F.toggleFilter(none, 'unread'); assert.deepEqual(list, [on('unread')]); assert.deepEqual(none, []);
  const two = F.toggleFilter(list, 'favorites'); assert.deepEqual(two, [on('unread'), on('favorites')]); assert.deepEqual(list, [on('unread')]);
  assert.deepEqual(F.toggleFilter(two, 'unread'), [on('favorites')], 'off again'); assert.deepEqual(F.toggleFilter(F.toggleFilter(two, 'unread'), 'unread'), [on('favorites'), on('unread')], 'and on again, last');
  assert.deepEqual(F.toggleFilter(two, 'favorites', 'ignored'), [on('unread')], 'a value on a filter that has none is not part of it');
  list = F.toggleFilter(F.toggleFilter([], 'format', 'PDF'), 'format', 'EPUB'); assert.deepEqual(list, [on('format', 'PDF'), on('format', 'EPUB')], 'two formats are two filters'); assert.deepEqual(F.toggleFilter(list, 'format', 'PDF'), [on('format', 'EPUB')]);
  assert.deepEqual(F.toggleFilter([on('format', 'PDF')], 'length', '1-20 Pages'), [on('format', 'PDF'), on('length', '1-20 Pages')], 'a format and a length');
});
test('what is not a filter is no filter: an unknown kind, "all", a format or a length with no name, or a name the menu does not have', () => {
  const start = [on('unread')];
  for (const [kind, value] of [['all', null], ['nonsense', null], ['format', null], ['format', ''], ['format', 5], ['length', undefined], ['__proto__', null], ['constructor', null], ['toString', null], [['unread'], null], [{}, null], [5, null], [null, null]]) assert.deepEqual(F.toggleFilter(start, kind, value), start, String(kind) + ' ' + value);
  assert.deepEqual(F.normalizeFilters([{ kind: ['unread'] }, { kind: { toString: () => 'unread' } }, { kind: 'unread' }]), [on('unread')], 'a kind that only turns into a known name when it is made a text is not a kind');
  assert.deepEqual(F.toggleFilter(start, 'format', 'Nope', (kind, value) => value === 'PDF'), start); assert.deepEqual(F.toggleFilter(start, 'format', 'PDF', (kind, value) => value === 'PDF'), [on('unread'), on('format', 'PDF')]);
});
test('hasFilter and hasKind tell what is on', () => {
  const list = [on('unread'), on('format', 'PDF')];
  assert.equal(F.hasFilter(list, 'unread'), true); assert.equal(F.hasFilter(list, 'reading'), false); assert.equal(F.hasFilter(list, 'format', 'PDF'), true); assert.equal(F.hasFilter(list, 'format', 'EPUB'), false); assert.equal(F.hasFilter(list, 'format'), false, 'a format with no name is none of them');
  assert.equal(F.hasKind(list, 'format'), true); assert.equal(F.hasKind(list, 'length'), false); assert.equal(F.hasKind([], 'unread'), false);
});
test('what was saved comes back as filters: a list, the one filter of earlier versions, or nothing; unknown things and repeats are dropped', () => {
  assert.deepEqual(F.normalizeFilters([on('unread'), on('format', 'PDF')]), [on('unread'), on('format', 'PDF')]);
  assert.deepEqual(F.normalizeFilters({ kind: 'favorites', value: 'x' }), [on('favorites')], 'earlier versions saved one filter');
  assert.deepEqual(F.normalizeFilters({ kind: 'all', value: null }), []); assert.deepEqual(F.normalizeFilters(undefined), []); assert.deepEqual(F.normalizeFilters(null), []); assert.deepEqual(F.normalizeFilters('unread'), []); assert.deepEqual(F.normalizeFilters(7), []);
  assert.deepEqual(F.normalizeFilters([on('unread'), on('unread'), on('format', 'PDF'), on('format', 'PDF'), null, 5, 'x', { kind: 'bogus' }, on('format'), on('length', 'NoSuch')], (kind, value) => value !== 'NoSuch'), [on('unread'), on('format', 'PDF')]);
  assert.equal(F.normalizeFilters(Array.from({ length: 100 }, (_, i) => on('format', 'F' + i))).length, 40, 'no more than the menu could have');
});
test('a book passes when it passes every group that has a filter on, and one filter of a group is enough', () => {
  const books = {
    a: { status: 'unread', fav: true, dup: false, format: 'PDF', length: '1-20 Pages' }, b: { status: 'unread', fav: false, dup: true, format: 'EPUB', length: '100-200 Pages' }, c: { status: 'reading', fav: true, dup: true, format: 'PDF', length: '100-200 Pages' },
    d: { status: 'finished', fav: true, dup: false, format: 'CBZ', length: '1-20 Pages' }, e: { status: 'reading', fav: false, dup: false, format: 'EPUB', length: null },
  };
  const test = book => filter => ({ unread: book.status === 'unread', reading: book.status === 'reading', favorites: book.fav, duplicates: book.dup, format: book.format === filter.value, length: book.length === filter.value })[filter.kind];
  const shown = filters => Object.keys(books).filter(id => F.matchesFilters(filters, test(books[id]))).join('');
  assert.equal(shown([]), 'abcde', 'nothing on: every book');
  assert.equal(shown([on('unread')]), 'ab'); assert.equal(shown([on('reading')]), 'ce'); assert.equal(shown([on('favorites')]), 'acd'); assert.equal(shown([on('duplicates')]), 'bc');
  assert.equal(shown([on('unread'), on('reading')]), 'abce', 'Unread and Currently Reading: either');
  assert.equal(shown([on('unread'), on('favorites')]), 'a', 'different groups: both'); assert.equal(shown([on('favorites'), on('duplicates')]), 'c'); assert.equal(shown([on('unread'), on('favorites'), on('duplicates')]), '', 'nothing is all three');
  assert.equal(shown([on('format', 'PDF'), on('format', 'EPUB')]), 'abce', 'two formats: either'); assert.equal(shown([on('format', 'PDF'), on('format', 'EPUB'), on('favorites')]), 'ac');
  assert.equal(shown([on('length', '1-20 Pages'), on('length', '100-200 Pages')]), 'abcd', 'two lengths: either (a book with no length is in none)'); assert.equal(shown([on('unread'), on('format', 'PDF'), on('length', '1-20 Pages')]), 'a');
  assert.equal(shown([on('favorites'), on('unread'), on('reading')]), 'ac', 'the order of the clicks does not matter'); assert.equal(shown([on('reading'), on('unread'), on('favorites')]), 'ac');
});
test('the chip says "All", the name of the one filter, or how many; the tooltip lists them', () => {
  const label = filter => filter.kind + (filter.value ? ':' + filter.value : '');
  assert.equal(F.describeFilters([], label), 'All'); assert.equal(F.describeFilters([on('unread')], label), 'unread'); assert.equal(F.describeFilters([on('format', 'PDF')], label), 'format:PDF');
  assert.equal(F.describeFilters([on('unread'), on('favorites')], label), '2 Filters'); assert.equal(F.describeFilters([on('unread'), on('favorites'), on('format', 'PDF')], label), '3 Filters');
  assert.equal(F.listFilters([on('unread'), on('format', 'PDF')], label), 'unread, format:PDF'); assert.equal(F.listFilters([], label), '');
});
test('the groups: each kind is in one group, and only format and length take a name', () => {
  assert.deepEqual(F.FILTER_GROUPS, { unread: 'status', reading: 'status', finished: 'status', duplicates: 'duplicates', favorites: 'favorites', downloaded: 'downloaded', format: 'format', length: 'length' });
  assert.deepEqual(F.toggleFilter([], 'downloaded', 'x'), [on('downloaded')], 'Downloaded has no name'); assert.deepEqual(F.normalizeFilters([{ kind: 'downloaded', value: 'x' }]), [on('downloaded')]);
  const passes = (flags, filters) => F.matchesFilters(filters, filter => flags[filter.kind]);
  assert.equal(passes({ downloaded: true, favorites: false }, [on('downloaded'), on('favorites')]), false, 'Downloaded is a group of its own: it is asked together with Favorites'); assert.equal(passes({ downloaded: true, favorites: true }, [on('downloaded'), on('favorites')]), true); assert.equal(passes({ downloaded: false, unread: true }, [on('downloaded'), on('unread')]), false);
});

// ---------------------------------------------------------------------------------------------------- the page: menu, chip, restore
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.className = ''; this.textContent = ''; this.title = ''; this.hidden = false; this.classes = new Set(); this.classList = { toggle: (name, onOff) => { if (onOff === undefined ? !this.classes.has(name) : onOff) this.classes.add(name); else this.classes.delete(name); }, add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name) }; this.focused = 0; }
  appendChild(child) { this.children.push(child); return child; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  querySelectorAll(selector) { const attribute = { '[data-count-of]': 'data-count-of', '[data-group-of]': 'data-group-of' }[selector]; return attribute ? this.children.filter(child => child.attributes && child.attributes[attribute] !== undefined) : []; }
  querySelector(selector) { if (selector === '[data-groups-divider]') return this.children.find(child => child.attributes && child.attributes['data-groups-divider'] !== undefined) || null; return selector === '.filter-amount' ? this.children.flatMap(side => side.children || []).find(part => part.className === 'filter-amount') || null : null; }
  focus(options) { this.focused++; this.focusOptions = options; this.ownerDocument.activeElement = this; }
  get childNodes() { return this.children; }
}
function page({ books = [], favorites = [], filters = [], sets = null, storage = new Map(), duplicateIds = [], cached = [], local = true } = {}) {
  const calls = { rendered: 0, order: [], pageCounts: [], duplicates: 0, closed: 0 };
  const document = { activeElement: null, querySelector: () => null, createElement: tag => { const element = new Element(tag); element.ownerDocument = document; return element; } };
  const elements = new Map(), $ = id => { if (!elements.has(id)) { const element = document.createElement('div'); if (id === 'filter-menu') element.hidden = false; elements.set(id, element); } return elements.get(id); };
  const state = { books, favorites: new Set(favorites), filters, duplicateIds: new Set(duplicateIds), sort: 'title', view: 'All books', libraryPaths: ['C:/books'], libraryPath: 'C:/books', libraryLabel: '' };
  const filterSets = sets || { unread: new Set(), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set()], ['EPUB', new Set()]]), length: new Map([['1-20 Pages', new Set()]]) };
  const localStorage = { getItem: key => (storage.has(key) ? storage.get(key) : null), setItem: (key, value) => storage.set(key, String(value)) };
  const body = [
    "const FORMAT_FILTERS=[['PDF',['PDF']],['EPUB',['EPUB']]];const LENGTH_FILTERS=[['1-20 Pages',1,20]];const allBooksScrollStoragePrefix='test:';let filterMenuLevel='root';",
    constLine('browseFolder'), constLine('folderScope'), constLine('isBrowseView'), constLine('bookInFolder'), constLine('scopeTest'), constLine('bookInScopeView'), constLine('scopeView'), constLine('scopeName'), constLine('scopeBooks'), functionSource('duplicateIdsHere'),
    constLine('filterValueExists'), functionSource('filterLabel'), constLine('matchesActiveFilters'), constLine('onlyFilter'), functionSource('matchesFilter'), constLine('filterCount'), constLine('isDownloaded'), constLine('filterRowShown'), constLine('filterGroupShown'), constLine('menuFocusIndex'), functionSource('applyFilters'), functionSource('scrollToResults'), functionSource('redrawFilterMenu'), functionSource('refreshFilterMenuCounts'), constLine('toggleFilterOn'), constLine('clearFilters'),
    'const pageCountStreamed=new Set();let pageCountStreamedBusy=0;', constLine('countsWanted'), constLine('streamedCountsLeft'), constLine('requestCountsForFilters'),
    functionSource('buildFilterMenu'), functionSource('updateFilterBar'), functionSource('restoreAllBooksFilter'), functionSource('allBooksScrollStorageKey'), functionSource('captureAllBooksScrollPosition'), functionSource('readAllBooksScrollPosition'), functionSource('closeFilterMenu'),
    'return { filterLabel, matchesFilter, matchesActiveFilters, filterCount, applyFilters, toggleFilterOn, clearFilters, buildFilterMenu, updateFilterBar, restoreAllBooksFilter, captureAllBooksScrollPosition, closeFilterMenu, level: () => filterMenuLevel };',
  ].join('\n');
  const names = ['state', '$', 'filterSets', 'closeSortMenu', 'closeShelfMenu', 'validShelf', 'shelfLabel', 'requestPageCount', 'refreshDuplicates', 'render', 'validSort', 'sortLabel', 'sortArrow', 'isAllBooksBrowseVisible', 'localStorage', 'window', 'document', 'isLocalApp', 'isBookCached', 'firstShownIndex', 'parseFolderView', 'parseSeriesView', 'inFolder', ...Object.keys(F)];
  const values = { firstShownIndex, parseFolderView, parseSeriesView, inFolder, isLocalApp: local, isBookCached: id => cached.includes(id), state, $, filterSets: () => filterSets, sortLabel: () => 'By Title', sortArrow: reverse => (reverse ? 'U' : 'D'), closeSortMenu: () => {}, closeShelfMenu: () => {}, validShelf: shelf => shelf === 'folders' ? 'folders' : 'books', shelfLabel: shelf => (shelf === 'folders' ? 'Folders' : 'Books'), requestPageCount: (book, bulk) => { calls.pageCounts.push([book.id, Boolean(bulk)]); }, refreshDuplicates: () => { calls.duplicates++; }, render: () => { calls.rendered++; calls.order.push('render'); }, validSort: sort => sort || 'title', isAllBooksBrowseVisible: () => true, localStorage, window: { scrollTo: () => { calls.order.push('scroll'); }, scrollY: 0, innerHeight: 800 }, document, ...F };
  const api = new Function(...names, body)(...names.map(name => values[name]));
  return { ...api, calls, $, state, sets: filterSets, document, storage };
}
const book = (id, extra = {}) => ({ id, title: id, format: 'PDF', ...extra });
const rows = menu => menu.children.filter(child => child.tag === 'button').map(child => ({ hidden: child.hidden, label: child.children[0].textContent, on: child.className.includes('is-selected'), tick: Boolean(child.children[1]?.children.some(part => part.className === 'filter-check')), arrow: Boolean(child.children[1]?.children.some(part => part.className === 'filter-arrow')), count: child.children[1]?.children.find(part => part.className === 'filter-amount')?.textContent ?? null, role: child.attributes.role, checked: child.attributes['aria-checked'], button: child }));
const row = (p, label) => rows(p.$('filter-menu')).find(item => item.label === label);
const click = (p, label) => { row(p, label).button.onclick({ stopPropagation() {} }); };
const ticked = p => rows(p.$('filter-menu')).filter(item => item.tick).map(item => item.label);

test('the filters are turned on one after the other, each with a tick; the menu stays open and shows the ticks and the numbers again', () => {
  const p = page({ books: [book('a'), book('b')], favorites: ['a'] }); p.buildFilterMenu('root');
  assert.deepEqual(ticked(p), ['All'], 'nothing on: All has the tick');
  click(p, 'Unread Books'); assert.deepEqual(p.state.filters, [on('unread')]); assert.deepEqual(ticked(p), ['Unread Books']); assert.equal(p.$('filter-menu').hidden, false, 'still open');
  click(p, 'Favorites'); assert.deepEqual(p.state.filters, [on('unread'), on('favorites')]); assert.deepEqual(ticked(p), ['Unread Books', 'Favorites'], 'both ticked, All not');
  assert.equal(row(p, 'Favorites').count, '1', 'the numbers are as they were: how many books each filter has by itself');
  click(p, 'Unread Books'); assert.deepEqual(p.state.filters, [on('favorites')], 'a click on a filter that is on turns it off'); assert.deepEqual(ticked(p), ['Favorites']);
  click(p, 'Favorites'); assert.deepEqual(p.state.filters, []); assert.deepEqual(ticked(p), ['All'], 'everything off: All is ticked again');
  assert.equal(p.calls.rendered, 4, 'the books are drawn again at each click'); assert.deepEqual(p.calls.order.slice(0, 3), ['scroll', 'render', 'scroll'], 'from the top, as before');
});
test('the items say what they are to a screen reader: a filter is a checkbox that is checked or not; All and the rows that open a submenu are plain items', () => {
  const p = page({ books: [book('a')] }); p.buildFilterMenu('root'); click(p, 'Duplicates');
  for (const label of ['Duplicates', 'Unread Books', 'Currently Reading', 'Favorites']) assert.equal(row(p, label).role, 'menuitemcheckbox', label);
  assert.equal(row(p, 'Duplicates').checked, 'true'); assert.equal(row(p, 'Unread Books').checked, 'false');
  for (const label of ['All', 'Format', 'Length']) { assert.equal(row(p, label).role, 'menuitem', label); assert.equal(row(p, label).checked, undefined, label); }
});
test('"All" turns everything off and is ticked when nothing is on; it does nothing to a menu that has nothing on', () => {
  const p = page({ books: [book('a')], filters: [on('unread'), on('format', 'PDF'), on('favorites')] }); p.buildFilterMenu('root'); assert.deepEqual(ticked(p), ['Unread Books', 'Favorites', 'Format']);
  click(p, 'All'); assert.deepEqual(p.state.filters, []); assert.deepEqual(ticked(p), ['All']); assert.equal(p.$('filter-menu').hidden, false);
  click(p, 'All'); assert.deepEqual(p.state.filters, []);
});
test('the formats and the lengths are turned on and off in their submenus, which stay open at their level; the row that opens a submenu is ticked, with its arrow, when something in it is on', () => {
  const p = page({ books: [book('a')], sets: formatSets() }); p.buildFilterMenu('root'); click(p, 'Format'); assert.equal(p.level(), 'format'); assert.deepEqual(rows(p.$('filter-menu')).map(item => item.label), ['‹  Format', 'PDF', 'EPUB']);
  click(p, 'PDF'); assert.deepEqual(p.state.filters, [on('format', 'PDF')]); assert.equal(p.level(), 'format', 'the submenu stays'); assert.deepEqual(ticked(p), ['PDF']); assert.equal(row(p, 'PDF').checked, 'true');
  click(p, 'EPUB'); assert.deepEqual(p.state.filters, [on('format', 'PDF'), on('format', 'EPUB')]); assert.deepEqual(ticked(p), ['PDF', 'EPUB']);
  click(p, 'PDF'); assert.deepEqual(p.state.filters, [on('format', 'EPUB')]); assert.deepEqual(ticked(p), ['EPUB']);
  click(p, '‹  Format'); assert.equal(p.level(), 'root'); let format = row(p, 'Format'); assert.ok(format.on && format.tick && format.arrow, 'ticked, with its arrow'); assert.equal(row(p, 'Length').tick, false); assert.equal(row(p, 'All').tick, false);
  click(p, 'Format'); click(p, 'EPUB'); click(p, '‹  Format'); format = row(p, 'Format'); assert.equal(format.tick, false, 'nothing in it is on: no tick'); assert.equal(format.arrow, true); assert.deepEqual(ticked(p), ['All']);
  click(p, 'Length'); click(p, '1-20 Pages'); assert.deepEqual(p.state.filters, [on('length', '1-20 Pages')]); assert.equal(p.level(), 'length');
});
test('each click is remembered with the scroll position at once (the lists, in the order they were turned on), and the ticks are right in each submenu and on each row', () => {
  const p = page({ books: [book('a')] }), saved = () => JSON.parse(p.storage.get('test:c:/books')).filters; p.buildFilterMenu('root');
  click(p, 'Unread Books'); assert.deepEqual(saved(), [on('unread')]); click(p, 'Currently Reading'); assert.deepEqual(saved(), [on('unread'), on('reading')]); assert.deepEqual(ticked(p), ['Unread Books', 'Currently Reading'], 'in the order of the menu, Currently Reading has its tick');
  click(p, 'Unread Books'); assert.deepEqual(saved(), [on('reading')]); click(p, 'Currently Reading'); assert.deepEqual(saved(), []);
  click(p, 'Length'); click(p, '1-20 Pages'); assert.deepEqual(ticked(p), ['1-20 Pages'], 'a length that is on has its tick'); assert.deepEqual(saved(), [on('length', '1-20 Pages')]);
  click(p, '‹  Length'); assert.deepEqual(ticked(p), ['Length'], 'the Length row has its tick, and not the Format row'); assert.equal(row(p, 'Length').arrow, true); assert.equal(row(p, 'Format').tick, false);
});
test('Length asks for page counts like Duplicates does, a book at a time for a shared library (bulk)', () => {
  const p = page({ books: [book('a'), book('b', { remote: true })] }); p.buildFilterMenu('root'); click(p, 'Length'); click(p, '1-20 Pages');
  assert.deepEqual(p.calls.pageCounts, [['a', true], ['b', true]], 'every book, in bulk (requestPageCount leaves out the books of a shared library when it is called in bulk)');
});
test('the chip says what is on: All, the one name, or how many; the ✕ shows when anything is on and the tooltip lists the filters', () => {
  const p = page({ books: [book('a')] }), bar = () => ({ label: p.$('filter-label').textContent, title: p.$('filter-button').title, lit: p.$('filter-button').classes.has('is-active'), clear: !p.$('filter-clear').hidden });
  p.updateFilterBar(true, 1); assert.deepEqual(bar(), { label: 'All', title: 'Filter the Books Shown', lit: false, clear: false });
  p.state.filters = [on('unread')]; p.updateFilterBar(true, 1); assert.deepEqual(bar(), { label: 'Unread Books', title: 'Filters on: Unread Books', lit: true, clear: true });
  p.state.filters = [on('unread'), on('format', 'PDF')]; p.updateFilterBar(true, 1); assert.deepEqual(bar(), { label: '2 Filters', title: 'Filters on: Unread Books, PDF', lit: true, clear: true });
  p.state.filters = [on('unread'), on('favorites'), on('format', 'EPUB')]; p.updateFilterBar(true, 1); assert.equal(p.$('filter-label').textContent, '3 Filters');
  p.state.filters = []; p.updateFilterBar(true, 1); assert.deepEqual(bar(), { label: 'All', title: 'Filter the Books Shown', lit: false, clear: false });
  assert.ok(src.includes("$('filter-clear').onclick=()=>{closeFilterMenu();clearFilters();};"), 'the ✕ turns every filter off and closes the menu');
});
test('the keyboard stays on the item that was clicked when the menu is drawn again', () => {
  const p = page({ books: [book('a')] }); p.buildFilterMenu('root'); const favorites = row(p, 'Favorites').button; p.document.activeElement = favorites; click(p, 'Favorites');
  const again = row(p, 'Favorites').button; assert.notEqual(again, favorites, 'a new item'); assert.equal(again.focused, 1, 'with the keyboard on it'); assert.equal(p.document.activeElement, again);
  p.document.activeElement = null; click(p, 'Duplicates'); assert.equal(rows(p.$('filter-menu')).reduce((total, item) => total + item.button.focused, 0), 0, 'a click that did not leave the keyboard in the menu does not put it there');
});
test('the books that pass: the filters that are on are asked together (unread and favorites; two formats; unread and reading)', () => {
  const sets = { unread: new Set(['a', 'b']), reading: new Set(['c']), finished: new Set(), format: new Map([['PDF', new Set(['a', 'c'])], ['EPUB', new Set(['b'])]]), length: new Map([['1-20 Pages', new Set()]]) };
  const books = ['a', 'b', 'c', 'd'].map(id => book(id)), p = page({ books, favorites: ['a', 'c', 'd'], sets }), shown = filters => { p.state.filters = filters; return books.filter(item => p.matchesActiveFilters(item)).map(item => item.id).join(''); };
  assert.equal(shown([]), 'abcd'); assert.equal(shown([on('unread'), on('favorites')]), 'a'); assert.equal(shown([on('unread'), on('reading')]), 'abc'); assert.equal(shown([on('format', 'PDF'), on('format', 'EPUB')]), 'abc'); assert.equal(shown([on('format', 'PDF'), on('favorites')]), 'ac');
  assert.equal(shown([on('unread'), on('format', 'EPUB'), on('favorites')]), '', 'b is unread and EPUB but has no heart');
});
test('Duplicates and Length ask for page counts (a shared library\'s books are not all counted at once); the others do not; turning one off does not forget the other', () => {
  const p = page({ books: [book('a'), book('b')] }); p.buildFilterMenu('root'); click(p, 'Unread Books'); assert.deepEqual(p.calls.pageCounts, []); assert.equal(p.calls.duplicates, 0);
  click(p, 'Duplicates'); assert.deepEqual(p.calls.pageCounts, [['a', true], ['b', true]], 'bulk'); assert.equal(p.calls.duplicates, 1);
  p.calls.pageCounts.length = 0; click(p, 'Unread Books'); assert.deepEqual(p.state.filters, [on('duplicates')]); assert.equal(p.calls.pageCounts.length, 2, 'still counted: Duplicates is on'); assert.equal(p.calls.duplicates, 2);
  click(p, 'Duplicates'); p.calls.pageCounts.length = 0; click(p, 'Format'); click(p, 'PDF'); assert.deepEqual(p.calls.pageCounts, [], 'a format needs none');
});
test('the filters are saved with the scroll position and come back, the one filter of earlier versions too; what the menu does not have is dropped', () => {
  const storage = new Map(), first = page({ books: [book('a')], filters: [on('unread'), on('format', 'PDF'), on('favorites')], storage }), position = first.captureAllBooksScrollPosition();
  assert.deepEqual(position.filters, [on('unread'), on('format', 'PDF'), on('favorites')]); assert.equal('filter' in position, false);
  const second = page({ books: [book('a')], storage }); second.restoreAllBooksFilter(); assert.deepEqual(second.state.filters, [on('unread'), on('format', 'PDF'), on('favorites')]);
  const old = new Map([['test:c:/books', JSON.stringify({ scrollY: 0, filter: { kind: 'format', value: 'EPUB' } })]]), third = page({ books: [book('a')], storage: old }); third.restoreAllBooksFilter(); assert.deepEqual(third.state.filters, [on('format', 'EPUB')]);
  const odd = new Map([['test:c:/books', JSON.stringify({ scrollY: 0, filters: [{ kind: 'format', value: 'Betamax' }, { kind: 'bogus' }, { kind: 'reading' }] })]]), fourth = page({ books: [book('a')], storage: odd }); fourth.restoreAllBooksFilter(); assert.deepEqual(fourth.state.filters, [on('reading')]);
  const fifth = page({ books: [book('a')] }); fifth.restoreAllBooksFilter(); assert.deepEqual(fifth.state.filters, []);
});
test('the second click of a double click is ignored (it lands on the row that the first click drew under the pointer): Format does not turn on KEPUB, Unread Books is not turned on and off again', () => {
  const p = page({ books: [book('a')], sets: formatSets() }); p.buildFilterMenu('root');
  row(p, 'Format').button.onclick({ stopPropagation() {}, detail: 1 }); assert.equal(p.level(), 'format'); row(p, 'PDF').button.onclick({ stopPropagation() {}, detail: 2 }); assert.deepEqual(p.state.filters, [], 'the second click of the double click');
  row(p, 'PDF').button.onclick({ stopPropagation() {}, detail: 1 }); assert.deepEqual(p.state.filters, [on('format', 'PDF')], 'a click on its own');
  row(p, 'PDF').button.onclick({ stopPropagation() {}, detail: 3 }); assert.deepEqual(p.state.filters, [on('format', 'PDF')], 'a triple click does nothing more');
  row(p, 'PDF').button.onclick({ stopPropagation() {}, detail: 0 }); assert.deepEqual(p.state.filters, [], 'the keyboard (Enter, Space) and a script have no click count: it works');
  row(p, '‹  Format').button.onclick({ stopPropagation() {}, detail: 2 }); assert.equal(p.level(), 'format', 'the way back is a click too');
  click(p, '‹  Format'); assert.equal(p.level(), 'root');
});
test('the numbers beside the rows follow what is counted while the menu stays open, without drawing the rows again (a click that was on its way would be lost)', () => {
  const p = page({ books: [book('a'), book('b')], favorites: [] }); p.buildFilterMenu('root'); const favorites = row(p, 'Favorites').button; assert.equal(row(p, 'Favorites').count, '0');
  p.state.favorites.add('a'); p.sets.unread.add('a'); p.state.favorites.add('b'); p.updateFilterBar(true, 2);
  assert.equal(row(p, 'Favorites').count, '2'); assert.equal(row(p, 'Unread Books').count, '1'); assert.equal(row(p, 'All').count, '2'); assert.equal(row(p, 'Favorites').button, favorites, 'the same row, not a new one');
  p.buildFilterMenu('format'); p.sets.format.get('PDF').add('a'); p.updateFilterBar(true, 2); assert.equal(row(p, 'PDF').count, '1', 'and in a submenu');
  p.$('filter-menu').hidden = true; p.sets.format.get('PDF').add('b'); p.updateFilterBar(true, 2); assert.equal(row(p, 'PDF').count, '1', 'a menu that is closed is not touched');
});
function layout({ scrollY, browserTop = 400, topbar = 64, bar = 56, open = true }) {
  const calls = [], rect = (top, height = 0) => ({ getBoundingClientRect: () => ({ top, height }) });
  const elements = { 'filter-menu': { hidden: !open }, 'all-books-browser': rect(browserTop - scrollY), 'filter-bar': rect(0, bar) };
  const window = { scrollY, scrollTo: (x, y) => calls.push([x, y]) }, document = { querySelector: selector => (selector === '.topbar' ? rect(0, topbar) : null) };
  new Function('$', 'window', 'document', functionSource('scrollToResults') + '\nscrollToResults();')(id => elements[id], window, document);
  return calls;
}
test('the page does not jump while the menu is open: it goes up only to where the pinned bar sits right above the first book (400 - 64 - 56 - 6), and stays where it is when it is above that; a closed menu goes to the top', () => {
  assert.deepEqual(layout({ scrollY: 5000 }), [[0, 274]], 'far down: the list starts under the pinned bar'); assert.deepEqual(layout({ scrollY: 274 }), [[0, 274]]);
  assert.deepEqual(layout({ scrollY: 120 }), [[0, 120]], 'not yet pinned: where it is'); assert.deepEqual(layout({ scrollY: 0 }), [[0, 0]]);
  assert.deepEqual(layout({ scrollY: 5000, open: false }), [[0, 0]], 'a menu that is closed: the top, as it always was'); assert.deepEqual(layout({ scrollY: 5000, browserTop: 100 }), [[0, 0]], 'never above the top');
  const none = []; new Function('$', 'window', 'document', functionSource('scrollToResults') + '\nscrollToResults();')(id => ({ 'filter-menu': { hidden: false } })[id], { scrollY: 900, scrollTo: (x, y) => none.push([x, y]) }, { querySelector: () => null }); assert.deepEqual(none, [[0, 0]], 'a page that cannot say where things are goes to the top');
});
// The real page-count queue of src.js with stand-ins: the books of a shared library are counted for a filter, two at a time, and let go of when the filter is off.
function counting({ books = [], filters = [], sort = 'title', view = 'All books' } = {}) {
  const log = { counted: [], renders: 0, timers: [], saved: [], labels: [] }, state = { books, filters, sort, view }, waiting = new Map(); let now = 5000000;
  const getBookPageCount = book => new Promise((resolve, reject) => { log.counted.push(book.id); waiting.set(book.id, { resolve, reject }); });
  const body = [
    'const pageCountQueue=[],pageCountQueued=new Set(),pageCountFailed=new Set(),pageCountStreamed=new Set(),pageCountRetryAt=new Map();let pageCountWorkers=0,pageCountStreamedBusy=0;', constLine('pageCountRetryWait'), 'let sortRenderTimer=null;', constLine('browseFolder'), constLine('folderScope'), constLine('isBrowseView'), constLine('bookInFolder'), constLine('scopeTest'), constLine('bookInScopeView'), constLine('scopeView'), constLine('scopeName'), constLine('scopeBooks'), constLine('countsShapeView'), functionSource('scheduleSortRender'),
    constLine('countsWanted'), constLine('streamedCountsLeft'), functionSource('dropStreamedCounts'), functionSource('runPageCountQueue'), functionSource('requestPageCount'),
    'return { requestPageCount, dropStreamedCounts, scheduleSortRender, streamedCountsLeft, countsWanted, countsShapeView, queued: pageCountQueued, queue: pageCountQueue, streamed: pageCountStreamed, retry: pageCountRetryAt, failed: pageCountFailed, workers: () => pageCountWorkers, busy: () => pageCountStreamedBusy, timer: () => sortRenderTimer };',
  ].join('\n');
  const names = ['state', 'validSort', 'render', 'setTimeout', 'getBookPageCount', 'updatePageCountLabels', 'request', 'document', 'bookPageLabel', 'Date', 'parseFolderView', 'parseSeriesView', 'inFolder'];
  const api = new Function(...names, body)(state, sort => sort || 'title', () => { log.renders++; }, (fn, ms) => { log.timers.push({ fn, ms }); return log.timers.length; }, getBookPageCount, found => { state.books = state.books.map(item => (item.id === found.id ? { ...item, pageCount: found.pageCount } : item)); log.labels.push(found.id + ':' + found.pageCount); },
    (url, init) => { log.saved.push(url); return Promise.resolve({ id: url.split('/')[3], pageCount: JSON.parse(init.body).pageCount }); }, { querySelectorAll: () => [] }, () => 'label', { now: () => now }, parseFolderView, parseSeriesView, inFolder);
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return { ...api, state, log, waiting, advance: ms => { now += ms; }, settle, done: async (id, pages) => { waiting.get(id).resolve(pages); await settle(); await settle(); }, fail: async id => { waiting.get(id).reject(new Error('no')); await settle(); await settle(); } };
}
const remote = (id, extra = {}) => ({ id: 'h' + id, hostId: id, remote: true, title: id, format: 'EPUB', ...extra }), localBook = (id, extra = {}) => ({ id, title: id, format: 'PDF', ...extra });
test('a filter that needs page counts has the books of a shared library counted too (an order does not), two at a time, with a count of what is left; a card that comes into view takes its book out of the filter\'s list', async () => {
  const books = [localBook('l1'), remote('r1'), remote('r2'), remote('r3'), remote('r4'), remote('r5')], c = counting({ books, filters: [on('length', '1-20 Pages')] });
  for (const item of books) c.requestPageCount(item, true); assert.deepEqual(c.log.counted, ['l1'], 'in bulk without the flag (an order): only the books of this computer'); assert.equal(c.streamed.size, 0);
  for (const item of books) c.requestPageCount(item, true, true); assert.deepEqual(c.log.counted, ['l1', 'hr1'], 'two at a time'); assert.equal(c.workers(), 2); assert.deepEqual([...c.streamed], ['hr2', 'hr3', 'hr4', 'hr5'], 'hr1 is being counted, the rest wait'); assert.equal(c.busy(), 1); assert.equal(c.streamedCountsLeft(), 5);
  c.requestPageCount(books[3]); assert.ok(!c.streamed.has('hr3'), 'a card that is in view wants hr3: it stays whatever the filter does'); assert.equal(c.streamedCountsLeft(), 4);
  await c.done('l1', 50); assert.deepEqual(c.log.counted, ['l1', 'hr1', 'hr2'], 'a worker is free: the next one'); assert.equal(c.log.saved[0], '/api/book/l1/page-count');
  c.state.filters = []; assert.equal(c.countsWanted(), false); c.dropStreamedCounts();
  assert.deepEqual([...c.streamed], [], 'the filter is off: the ones not taken are let go'); assert.deepEqual(c.queue.map(item => item.id), ['hr3'], 'but the one that a card wants, and the ones being counted, are not');
  await c.done('hr1', 40); await c.done('hr2', 41); assert.deepEqual(c.log.counted, ['l1', 'hr1', 'hr2', 'hr3']); assert.equal(c.streamedCountsLeft(), 0, 'hr3 was not asked for by a filter: it is not in the count');
  assert.equal(c.state.books.find(item => item.id === 'hr1').pageCount, 40, 'the count is in the book');
});
test('a book that was let go of when the filter was turned off is counted when the filter is turned on again', async () => {
  const books = [remote('r1'), remote('r2'), remote('r3'), remote('r4')], c = counting({ books, filters: [on('length', '1-20 Pages')] });
  for (const item of books) c.requestPageCount(item, true, true); assert.deepEqual(c.log.counted, ['hr1', 'hr2']); c.state.filters = []; c.dropStreamedCounts(); assert.equal(c.queue.length, 0);
  await c.done('hr1', 7); await c.done('hr2', 8); assert.deepEqual(c.log.counted, ['hr1', 'hr2'], 'nothing more was taken');
  c.state.filters = [on('length', '1-20 Pages')]; for (const item of c.state.books) c.requestPageCount(item, true, true); assert.deepEqual(c.log.counted, ['hr1', 'hr2', 'hr3', 'hr4'], 'the two that were let go are counted now (and the two that were counted are not asked again)');
  assert.deepEqual([...c.streamed], [], 'both are being counted'); assert.equal(c.busy(), 2);
  const late = counting({ books: [remote('a1'), remote('a2'), remote('a3')], filters: [on('length', '1-20 Pages')] }); for (const item of late.state.books) late.requestPageCount(item, true, true);
  late.state.books = late.state.books.map(item => (item.id === 'ha3' ? { ...item, pageCount: 9 } : item));   // (its count came by another way while it waited)
  await late.done('ha1', 3); await late.done('ha2', 4); assert.deepEqual(late.log.counted, ['ha1', 'ha2'], 'a book that is counted already is not counted again'); assert.equal(late.queued.size, 0, 'and nothing is left marked as waiting'); assert.equal(late.queue.length, 0);
});
test('a menu that is closed is not drawn again by a click on the ✕ or by the page counts', () => {
  const p = page({ books: [book('a')], filters: [on('unread')] }); p.buildFilterMenu('root'); const rowsBefore = p.$('filter-menu').children.slice(); p.$('filter-menu').hidden = true;
  p.clearFilters(); assert.deepEqual(p.state.filters, []); assert.equal(p.$('filter-menu').children.length, rowsBefore.length); assert.ok(p.$('filter-menu').children.every((child, i) => child === rowsBefore[i]), 'the same rows: nothing was built');
});
test('a streamed book whose count fails is tried again after ten minutes, not at every redraw; a book of this computer is not tried again; the count of what is left goes down when one fails', async () => {
  const books = [remote('r1'), localBook('l1')], c = counting({ books, filters: [on('duplicates')] });
  c.requestPageCount(books[0], true, true); c.requestPageCount(books[1], true, true); assert.equal(c.busy(), 1); await c.fail('hr1'); assert.equal(c.busy(), 0); assert.equal(c.streamedCountsLeft(), 0); assert.equal(c.log.counted.filter(id => id === 'hr1').length, 1);
  c.requestPageCount(books[0], true, true); c.requestPageCount(books[0]); assert.equal(c.log.counted.filter(id => id === 'hr1').length, 1, 'not again at once, by a filter or by a card');
  c.advance(599000); c.requestPageCount(books[0]); assert.equal(c.log.counted.filter(id => id === 'hr1').length, 1, 'ten minutes are not over'); c.advance(2000); c.requestPageCount(books[0]); assert.equal(c.log.counted.filter(id => id === 'hr1').length, 2, 'now it is');
  await c.fail('l1'); assert.ok(c.failed.has('l1')); c.requestPageCount(books[1]); c.requestPageCount(books[1], true); assert.equal(c.log.counted.filter(id => id === 'l1').length, 1, 'a book of this computer that cannot be counted is not tried again');
  assert.equal(c.retry.has('l1'), false);
});
test('the view is drawn again as counts come in (not more than once a second, three for an order) and once more when the counting is over; only when counts shape the view', async () => {
  const books = [localBook('l1'), localBook('l2')], c = counting({ books, filters: [on('length', '1-20 Pages')] });
  for (const item of books) c.requestPageCount(item, true); assert.equal(c.log.timers.length, 0, 'counting has just begun');
  c.scheduleSortRender(); c.scheduleSortRender(); c.scheduleSortRender(); assert.equal(c.log.timers.length, 1, 'one timer, however many counts'); assert.equal(c.log.timers[0].ms, 1000);
  c.log.timers[0].fn(); assert.equal(c.log.renders, 1); assert.equal(c.timer(), null, 'and the next count may ask again'); c.scheduleSortRender(); assert.equal(c.log.timers.length, 2);
  c.log.timers[1].fn(); await c.done('l1', 5); assert.equal(c.log.timers.length, 2, 'one is still being counted: no extra render yet'); await c.done('l2', 6); assert.equal(c.log.timers.length, 3, 'all counted: one more, so that the last counts show'); c.log.timers[2].fn(); assert.equal(c.log.renders, 3);
  const sorted = counting({ books: [localBook('x')], sort: 'pages' }); sorted.scheduleSortRender(); assert.equal(sorted.log.timers[0].ms, 3000, 'the list of an order is long');
  const plain = counting({ books: [localBook('x')] }); plain.scheduleSortRender(); assert.equal(plain.log.timers.length, 0, 'no filter or order that counts shape: nothing to draw'); const away = counting({ books: [localBook('x')], filters: [on('duplicates')], view: 'Home' }); away.scheduleSortRender(); assert.equal(away.log.timers.length, 0); assert.equal(away.countsWanted(), false);
  const reading = counting({ books: [localBook('x')], filters: [on('unread'), on('format', 'PDF')] }); reading.scheduleSortRender(); assert.equal(reading.log.timers.length, 0, 'an Unread or a Format filter does not depend on counts');
});
test('a line beside the filters says how many streamed books are being counted, only while Length or Duplicates is on', () => {
  const p = page({ books: [book('a')], filters: [on('length', '1-20 Pages')] }), note = () => ({ hidden: p.$('filter-note').hidden, text: p.$('filter-note').textContent });
  p.updateFilterBar(true, 1); assert.deepEqual(note(), { hidden: true, text: '' }, 'nothing to count');
  assert.ok(src.includes("const left=countsWanted()?streamedCountsLeft():0,note=$('filter-note');if(note){note.hidden=!left;note.textContent=left?'Counting the pages of '+left.toLocaleString()+' streamed book'+(left===1?'':'s')+' for the filters. They join the list as they are counted.':'';}"));
  assert.ok(html.includes('<span id="filter-note" class="filter-note" role="status" hidden></span>'), 'the page has the line'); assert.ok(/\.filter-note\[hidden\]\{display:none\}/.test(css));
});
test('wired: the keyboard leaving the menu closes it, a page count that comes from a position synced after the host was away puts the book in its place, and the ✕ sits beside the chip so that the menu does not move', () => {
  assert.ok(src.includes("{const anchor=$('filter-menu')?.parentElement;anchor?.addEventListener('focusout',event=>{if(event.relatedTarget&&!anchor.contains(event.relatedTarget))closeFilterMenu();});}"));
  assert.ok(src.includes("state.books=state.books.map(candidate=>candidate.id===item.id?updated:candidate);updateFilterCacheForBook(updated);changed=true;"), 'the filters follow a position that was kept while the host was out of reach');
  assert.ok(src.includes('if(pageCountStreamed.size&&!countsWanted())dropStreamedCounts();'), 'the render lets go of what a filter that is off asked for');
  const chip = html.indexOf('id="filter-button"'), clear = html.indexOf('id="filter-clear"'), menu = html.indexOf('id="filter-menu"'); assert.ok(chip > 0 && chip < clear && clear < menu, 'the ✕ is in the anchor of the chip, after it'); assert.ok(/\.filter-anchor\{position:relative;display:flex;align-items:center;gap:10px\}/.test(css));
});
test('wired: the filters that are on are saved and drawn from the first card, the menu is drawn again, and what a filter asks of the page counts is streamed for Length and Duplicates only', () => {
  assert.ok(src.includes("const focused=menuFocusIndex();state.filters=filters;requestCountsForFilters();\n  if(filters.some(filter=>filter.kind==='duplicates'))refreshDuplicates();\n  scrollToResults();render();scrollToResults();captureAllBooksScrollPosition();\n  redrawFilterMenu(focused);"));
  assert.ok(src.includes("const requestCountsForFilters=()=>{if(countsWanted())for(const book of scopeBooks())requestPageCount(book,true,true);};"));
  assert.ok(src.includes("(position&&position.filters!==undefined?position.filters:position?.filter,filterValueExists);requestCountsForFilters();}"), 'and the restored filters too');
  assert.ok(src.includes("if(!adoptSavedFilterCache(data.filterCache))buildFilterCache();requestCountsForFilters();render();"), 'when the library is loaded');
  assert.ok(src.includes("if(!adoptSavedFilterCache(data.filterCache))buildFilterCache();requestCountsForFilters();scheduleDuplicateRefresh();}"), 'and when it changes (a scan, the host\'s list): the new books are counted too');
  assert.ok(src.includes("if(state.sort==='pages'||state.sort==='progress')for(const book of scopeBooks())requestPageCount(book,true);"), 'an order: not the streamed books');
  assert.ok(src.includes("button.onclick=event=>{event.stopPropagation();if(event.detail>1)return;filterClicksOffUntil=Date.now()+450;onSelect();};"));
});
test('wired: the filters are one list in the page\'s state, a heart taken off while Favorites is among them makes the card leave, and nothing still reads the one filter', () => {
  assert.ok(src.includes('duplicateGroups:[], filters:[], sort:'));
  assert.ok(src.includes("const heartRemovesCard=()=>(isBrowseView()&&hasKind(state.filters,'favorites'))||scopeRoot(state.view)==='Favorites';"));
  assert.ok(src.includes("import { hasFilter, hasKind, toggleFilter, normalizeFilters, matchesFilters, describeFilters, listFilters } from './filters.js';"));
  assert.equal(/state\.filter\b/.test(src), false, 'no state.filter left'); assert.equal(/\bsetFilter\(/.test(src), false, 'no setFilter left');
  assert.ok(html.includes('title="Turn All Filters Off and Show All Books"'));
  assert.ok(/\.filter-menu-item\.is-selected \.filter-check\{[^}]*\}/.test(css), 'the tick is drawn for every selected item');
});
test('the README says it', () => {
  for (const text of ['Any number of filters can be on at once', 'a click on a filter that is on turns it off', 'the menu stays open for the next click', '"All" is ticked when nothing is on', 'one filter of a group is enough', 'Unread Books, Currently Reading and Finished are one group (two on: either)', 'Unread Books, Favorites and PDF together list the unread favorites that are PDF', '"3 Filters"', 'Duplicates, Favorites and Downloaded are one group each', '(a click outside it, or Esc, closes it)', 'The Format and Length rows are ticked when something in their submenu is on', '(PDF and EPUB on: either)', 'remembered with the scroll position', 'the menu does not move when the ✕ comes and goes', 'the second click of a double click is ignored', 'with a line beside the filters saying how many are left', 'a book whose count fails is tried again after ten minutes', 'The cache holds the books of this computer only', 'sorted into the filters again from the host\'s list every time the library is loaded', 'The filters chosen in All Books are remembered']) assert.ok(readme.includes(text), text);
});

// ---------------------------------------------------------------------------------------------------- the filters over a library that is streamed from another computer
// The real cache functions of src.js against a stand-in for the main process that answers the way main.cjs does (the books of a shared library are never saved).
function client({ books, saved = null, local = true } = {}) {
  const sent = [], timers = [], state = { books };
  const names = ['state', 'readStatus', 'pagesOf', 'isLocalApp', 'request', 'setTimeout', 'clearTimeout'];
  const body = [
    constLine('FORMAT_FILTERS'), constLine('LENGTH_FILTERS'), lineStartingWith('const reading = b =>'), 'let filterCache=null,filterCacheSaveTimer=null;', constLine('ownBooks'), constLine('formatLabelFor'), constLine('lengthLabelFor'), constLine('bookFilterSignature'),
    ...['librarySignature', 'emptyFilterSets', 'addBookToFilterSets', 'removeBookFromFilterSets', 'buildFilterCache', 'adoptSavedFilterCache', 'filterSets', 'updateFilterCacheForBook', 'dropBookFromFilterCache', 'scheduleFilterCacheSave'].map(functionSource),
    'return { librarySignature, buildFilterCache, adoptSavedFilterCache, filterSets, updateFilterCacheForBook, dropBookFromFilterCache, scheduleFilterCacheSave, cache: () => filterCache };',
  ].join('\n');
  const api = new Function(...names, body)(state, readStatus, pagesOf, local, (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return Promise.resolve({}); }, fn => { timers.push(fn); return timers.length; }, () => {});
  return { ...api, state, sent, flush: () => { const run = timers.splice(0); run.forEach(fn => fn()); }, timers };
}
// What main.cjs keeps of what the page sends: the lists without the ids of a shared library's books (the same test as its route).
const mainKeeps = body => { const ids = list => (Array.isArray(list) ? list : []).map(String).filter(value => !/^h[a-f0-9]{8,64}$/.test(value)); const lists = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {}).map(([label, list]) => [label, ids(list)])); return { signature: body.signature, unread: ids(body.unread), reading: ids(body.reading), format: lists(body.format), length: lists(body.length) }; };
const own = (id, extra = {}) => ({ id, title: id, format: 'PDF', progress: { value: 0 }, pageCount: 10, ...extra });
const streamed = (id, extra = {}) => ({ id: 'h' + id, hostId: id, remote: true, title: id, format: 'EPUB', progress: { value: 0 }, pageCount: 150, ...extra });
const hex = n => String(n).padStart(20, '0').replace(/[^0-9]/g, '0');
const ids = set => [...set].sort();

test('after the page is loaded again, the books of a shared library are in Unread Books, Currently Reading, Format and Length as they were before (they were all missing: 0 books in Unread Books)', () => {
  const books = [own(hex(1)), own(hex(2), { progress: { value: 0.4 } }), streamed(hex(11)), streamed(hex(12), { progress: { value: 0.5 } }), streamed(hex(13), { format: 'PDF', pageCount: 15 }), streamed(hex(14), { progress: { value: 0.99, read: true } })];
  const first = client({ books }); first.buildFilterCache(); first.flush(); assert.equal(first.sent.length, 1); const saved = mainKeeps(first.sent[0].body);
  assert.deepEqual(saved.unread, [hex(1)], 'only the books of this computer are saved'); assert.ok(!JSON.stringify(saved).includes('"h'), 'no id of a streamed book');
  const sets = first.filterSets(); assert.deepEqual(ids(sets.unread), [hex(1), 'h' + hex(11), 'h' + hex(13)].sort(), 'in memory they are all there'); assert.deepEqual(ids(sets.reading), [hex(2), 'h' + hex(12)].sort());
  const second = client({ books }), adopted = second.adoptSavedFilterCache(saved); assert.equal(adopted, true, 'what was saved is still good');
  const after = second.filterSets(); assert.deepEqual(ids(after.unread), ids(sets.unread), 'Unread Books: the same books'); assert.deepEqual(ids(after.reading), ids(sets.reading));
  assert.deepEqual(ids(after.format.get('EPUB')), ids(sets.format.get('EPUB'))); assert.deepEqual(ids(after.format.get('PDF')), ids(sets.format.get('PDF')), 'Format: the streamed PDF is in PDF'); assert.deepEqual(ids(after.length.get('1-20 Pages')), ids(sets.length.get('1-20 Pages')));
  assert.deepEqual(ids(after.length.get('100-200 Pages')), ids(sets.length.get('100-200 Pages'))); assert.ok(after.length.get('100-200 Pages').has('h' + hex(11)), 'Length: a streamed book with 150 pages');
});
test('the signature is the books of this computer: the host\'s list coming and going does not make what was saved wrong, and it is never what was saved by 1.8.18 (all books, with the host\'s ids left out of the lists)', () => {
  const mine = [own(hex(1)), own(hex(2))], a = client({ books: mine }), alone = a.librarySignature();
  assert.equal(client({ books: [...mine, streamed(hex(11))] }).librarySignature(), alone, 'a streamed book is not in it'); assert.equal(client({ books: [...mine, streamed(hex(11)), streamed(hex(12), { progress: { value: 1 } })] }).librarySignature(), alone);
  assert.notEqual(client({ books: [own(hex(1))] }).librarySignature(), alone, 'a book of this computer is');
  const withHost = client({ books: [...mine, streamed(hex(11))] }); withHost.buildFilterCache(); withHost.flush(); const saved = mainKeeps(withHost.sent[0].body);
  const later = client({ books: [...mine, streamed(hex(11)), streamed(hex(12))] }); assert.equal(later.adoptSavedFilterCache(saved), true, 'a book was added to the host: still good'); assert.ok(later.filterSets().unread.has('h' + hex(12)), 'and the new one is in Unread Books');
  const hostGone = client({ books: mine }); assert.equal(hostGone.adoptSavedFilterCache(saved), true); assert.deepEqual(ids(hostGone.filterSets().unread), [hex(1), hex(2)], 'the host went: only its own');
  const wasSaved = { signature: '3-1a2b3c', unread: [hex(1)], reading: [], format: {}, length: {} }; assert.equal(client({ books: [...mine, streamed(hex(11))] }).adoptSavedFilterCache(wasSaved), false, 'a signature that counted the host\'s books (3 of them) is not this library: it is built again');
  assert.equal(client({ books: mine }).adoptSavedFilterCache({ ...saved, signature: 'x' }), false); assert.equal(client({ books: mine }).adoptSavedFilterCache(null), false);
});
test('what was saved for a streamed book is not believed: its place in the filters is the host\'s list as it is now', () => {
  const books = [own(hex(1)), streamed(hex(11), { progress: { value: 0.5 } })], p = client({ books }), probe = client({ books: [books[0]] }); probe.buildFilterCache(); probe.flush(); const saved = mainKeeps(probe.sent[0].body);
  const stale = { ...saved, signature: p.librarySignature(), unread: [...saved.unread, 'h' + hex(11)], reading: [...saved.reading, 'h' + hex(99)] };   // (what the main process would never keep, but an older or other page might have sent)
  assert.equal(p.adoptSavedFilterCache(stale), true); assert.ok(!p.filterSets().unread.has('h' + hex(11)), 'it is being read now'); assert.ok(p.filterSets().reading.has('h' + hex(11))); assert.ok(!p.filterSets().reading.has('h' + hex(99)), 'and a book the host does not have is not in it');
});
test('a streamed book changing (read on, finished, counted) changes its place in the filters at once and saves nothing; a book of this computer changing saves, without the streamed books', () => {
  const books = [own(hex(1)), streamed(hex(11)), streamed(hex(12))], p = client({ books }); p.buildFilterCache(); p.flush(); p.sent.length = 0;
  p.state.books = books.map(item => (item.id === 'h' + hex(11) ? { ...item, progress: { value: 0.3 } } : item)); p.updateFilterCacheForBook(p.state.books[1]);
  assert.ok(!p.filterSets().unread.has('h' + hex(11)) && p.filterSets().reading.has('h' + hex(11)), 'moved from Unread Books to Currently Reading'); p.flush(); assert.equal(p.sent.length, 0, 'nothing is saved: it is the host\'s book');
  const before = p.cache().signature; p.state.books = p.state.books.map(item => (item.id === 'h' + hex(12) ? { ...item, pageCount: 15 } : item)); p.updateFilterCacheForBook(p.state.books[2]); assert.ok(p.filterSets().length.get('1-20 Pages').has('h' + hex(12))); assert.equal(p.cache().signature, before, 'the signature is the same'); p.flush(); assert.equal(p.sent.length, 0);
  p.state.books = p.state.books.map(item => (item.id === hex(1) ? { ...item, progress: { value: 0.2 } } : item)); p.updateFilterCacheForBook(p.state.books[0]); assert.notEqual(p.cache().signature, before); p.flush();
  assert.equal(p.sent.length, 1); assert.equal(p.sent[0].url, '/api/filter-cache'); assert.deepEqual(p.sent[0].body.reading, [hex(1)], 'only the book of this computer'); assert.deepEqual(p.sent[0].body.unread, []); assert.equal(p.sent[0].body.signature, p.cache().signature);
  const sentAll = JSON.stringify(p.sent[0].body); assert.ok(!sentAll.includes('"h'), 'no id of a streamed book is sent');
});
test('a book of the shared library that is gone from the host leaves the filters when the library is loaded again; a browser (no streamed books) works as it always did', () => {
  const books = [own(hex(1)), streamed(hex(11)), streamed(hex(12))], p = client({ books }); p.buildFilterCache(); p.flush(); const saved = mainKeeps(p.sent[0].body);
  const next = client({ books: [books[0], books[1]] }); assert.equal(next.adoptSavedFilterCache(saved), true); assert.deepEqual(ids(next.filterSets().unread), [hex(1), 'h' + hex(11)].sort());
  const browser = client({ books: [own(hex(1)), own(hex(2), { progress: { value: 0.5 } })], local: false }); browser.buildFilterCache(); browser.flush(); assert.equal(browser.sent.length, 0, 'a browser saves nothing'); assert.deepEqual(ids(browser.filterSets().unread), [hex(1)]);
  const phone = client({ books: [own(hex(1)), own(hex(2), { progress: { value: 0.5 } })], local: false }); const hostSaved = { signature: client({ books: phone.state.books }).librarySignature(), unread: [hex(1)], reading: [hex(2)], format: { PDF: [hex(1), hex(2)] }, length: { '1-20 Pages': [hex(1), hex(2)] } };
  assert.equal(phone.adoptSavedFilterCache(hostSaved), true, 'the cache the host saved is used by a browser'); assert.deepEqual(ids(phone.filterSets().reading), [hex(2)]);
});
test('wired: the cache is signed and saved for the books of this computer, the streamed ones are put in when the saved cache is taken, and the host\'s ids are still left out where main.cjs keeps it', () => {
  assert.ok(src.includes("const ownBooks=()=>state.books.filter(book=>!book.remote);"));
  assert.ok(src.includes("function librarySignature(){const own=ownBooks();"));
  assert.ok(src.includes("for(const book of state.books)if(book.remote)addBookToFilterSets(sets,book);"));
  assert.ok(src.includes("if(current?.remote)return;filterCache.signature=null;scheduleFilterCacheSave();}"));   // (signed when the cache is saved: a signature of 14,000 books at every page count was too much)
  assert.ok(src.includes("const {sets}=filterCache,own=new Set(ownBooks().map(book=>book.id)),keep=set=>[...set].filter(id=>own.has(id))"));
  assert.ok(main.includes("filter(value => !/^h[a-f0-9]{8,64}$/.test(value))"), 'main keeps the host\'s ids out of the saved cache, so the page must not count on them');
});

// ---------------------------------------------------------------------------------------------------- tests added after the review of the tests (mutants that survived)
const kinds = [on('unread'), on('reading'), on('duplicates'), on('favorites'), on('format', 'PDF'), on('format', 'EPUB'), on('length', '1-20 Pages'), on('length', '100-200 Pages')];
const spec = (filters, b) => {
  const has = f => filters.some(x => x.kind === f.kind && x.value === f.value);
  const pass = list => { const on_ = list.filter(has); return on_.length === 0 || on_.some(f => ({ unread: b.status === 'unread', reading: b.status === 'reading', duplicates: b.dup, favorites: b.fav, format: b.format === f.value, length: b.length === f.value })[f.kind]); };
  return pass([kinds[0], kinds[1]]) && pass([kinds[2]]) && pass([kinds[3]]) && pass([kinds[4], kinds[5]]) && pass([kinds[6], kinds[7]]);
};
test('all 256 subsets of 8 filters against a book for each combination of the five groups (Format AND Length, Duplicates/Favorites AND Length, four or more filters)', () => {
  const books = [];
  for (const status of ['unread', 'reading', 'finished']) for (const dup of [false, true]) for (const fav of [false, true]) for (const format of ['PDF', 'EPUB', 'CBZ']) for (const length of ['1-20 Pages', '100-200 Pages', '500-1000 Pages', null]) books.push({ status, dup, fav, format, length });
  const test_ = b => f => ({ unread: b.status === 'unread', reading: b.status === 'reading', duplicates: b.dup, favorites: b.fav, format: b.format === f.value, length: b.length === f.value })[f.kind];
  let checked = 0;
  for (let mask = 0; mask < 256; mask++) { const filters = kinds.filter((_, i) => mask & (1 << i)); for (const b of books) { assert.equal(F.matchesFilters(filters, test_(b)), spec(filters, b), JSON.stringify(filters) + ' ' + JSON.stringify(b)); checked++; } }
  assert.ok(checked > 20000);
});
test('the menu: every row shows its own count (distinct numbers) and the Length submenu is made of checkboxes with counts and a tick glyph', () => {
  const sets = { unread: new Set(['a']), reading: new Set(['b', 'c']), finished: new Set(), format: new Map([['PDF', new Set(['a', 'b', 'c', 'd'])], ['EPUB', new Set(['e'])]]), length: new Map([['1-20 Pages', new Set(['a', 'b', 'c', 'd', 'e', 'f'])]]) };
  const p = page({ books: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(id => book(id)), favorites: ['a', 'b', 'c', 'd', 'e'], sets }); p.state.duplicateIds = new Set(['a', 'b', 'c']); p.buildFilterMenu('root');
  assert.deepEqual(['All', 'Duplicates', 'Unread Books', 'Currently Reading', 'Favorites'].map(label => row(p, label).count), ['7', '3', '1', '2', '5']);
  click(p, 'Length'); assert.equal(row(p, '1-20 Pages').count, '6'); assert.equal(row(p, '1-20 Pages').role, 'menuitemcheckbox'); assert.equal(row(p, '1-20 Pages').checked, 'false'); click(p, '1-20 Pages'); assert.equal(row(p, '1-20 Pages').checked, 'true');
  const glyph = rows(p.$('filter-menu')).find(item => item.label === '1-20 Pages').button.children[1].children.find(part => part.className === 'filter-check'); assert.equal(glyph.textContent, '✓', 'the tick is a tick');
});
test('the menu: while the menu stays open every number follows what is counted (Duplicates, Currently Reading, Length too)', () => {
  const p = page({ books: [book('a'), book('b')] }); p.buildFilterMenu('root');
  p.state.duplicateIds = new Set(['a', 'b']); p.sets.reading.add('a'); p.sets.unread.add('b'); p.updateFilterBar(true, 2);
  assert.equal(row(p, 'Duplicates').count, '2'); assert.equal(row(p, 'Currently Reading').count, '1'); assert.equal(row(p, 'Unread Books').count, '1');
  p.buildFilterMenu('length'); p.sets.length.get('1-20 Pages').add('a'); p.updateFilterBar(true, 2); assert.equal(row(p, '1-20 Pages').count, '1', 'Length rows follow too');
});
test('Duplicates and Length are asked of the right sets', () => {
  const sets = { unread: new Set(), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set(['a'])]]), length: new Map([['1-20 Pages', new Set(['b'])]]) };
  const books = [book('a'), book('b'), book('c')], p = page({ books, sets }); p.state.duplicateIds = new Set(['c']);
  const shown = filters => { p.state.filters = filters; return books.filter(item => p.matchesActiveFilters(item)).map(item => item.id).join(''); };
  assert.equal(shown([on('duplicates')]), 'c'); assert.equal(shown([on('length', '1-20 Pages')]), 'b'); assert.equal(shown([on('format', 'PDF')]), 'a'); assert.equal(shown([on('duplicates'), on('length', '1-20 Pages')]), '');
});
test('the keyboard stays on All (the first row) when All is chosen', () => {
  const p = page({ books: [book('a')], filters: [on('unread')] }); p.buildFilterMenu('root'); const all = row(p, 'All').button; p.document.activeElement = all; click(p, 'All');
  const again = row(p, 'All').button; assert.notEqual(again, all); assert.equal(again.focused, 1); assert.equal(p.document.activeElement, again);
});
test('onlyFilter is true only for exactly one filter of that kind', () => {
  const line = lineStartingWith('const onlyFilter='); const make = filters => new Function('state', line + '\nreturn onlyFilter;')({ filters });
  assert.equal(make([on('favorites')])('favorites'), true); assert.equal(make([on('unread'), on('favorites')])('favorites'), false); assert.equal(make([on('favorites'), on('unread')])('favorites'), false); assert.equal(make([on('duplicates'), on('favorites')])('duplicates'), false); assert.equal(make([])('favorites'), false);
});
test('the cache: signature follows page count / format / reading of own books and not their order; dropBookFromFilterCache removes, re-signs and saves', () => {
  const a = own(hex(1)), b = own(hex(2)); const base = client({ books: [a, b] }).librarySignature();
  assert.notEqual(client({ books: [a, { ...b, pageCount: 99 }] }).librarySignature(), base, 'page count'); assert.notEqual(client({ books: [a, { ...b, format: 'EPUB' }] }).librarySignature(), base, 'format'); assert.equal(client({ books: [b, a] }).librarySignature(), base, 'order');
  const p = client({ books: [a, b] }); p.buildFilterCache(); p.flush(); p.sent.length = 0; const before = p.cache().signature; p.state.books = [a]; p.dropBookFromFilterCache(hex(2));
  assert.ok(!p.filterSets().unread.has(hex(2)), 'gone from Unread'); assert.ok(!p.filterSets().format.get('PDF').has(hex(2)), 'gone from PDF'); assert.notEqual(p.cache().signature, before, 'new signature'); p.flush(); assert.equal(p.sent.length, 1, 'saved'); assert.deepEqual(p.sent[0].body.unread, [hex(1)]);
});
test('an outside pointer press and Esc close the filter menu, a press inside its anchor does not; a hidden filter bar closes it', () => {
  const pointer = lineStartingWith("document.addEventListener('pointerdown',"), esc = lineStartingWith("document.addEventListener('keydown',event=>{if(event.key==='Escape')");
  const handlers = {}, calls = [], doc = { addEventListener: (name, fn) => { handlers[name] = fn; }, querySelector: () => null }, menus = { 'filter-menu': { hidden: false }, 'sort-menu': { hidden: true } };
  const $ = id => ({ ...menus[id], focus: () => calls.push('focus ' + id) });
  new Function('document', 'closeBookMenus', 'closeFilterMenu', 'closeSortMenu', 'closeShelfMenu', '$', 'let filterClicksOffUntil=0;\n' + pointer + '\n' + esc)(doc, () => {}, () => calls.push('closeFilter'), () => calls.push('closeSort'), () => calls.push('closeShelf'), $);
  handlers.pointerdown({ target: { closest: () => null } }); assert.ok(calls.includes('closeFilter'), 'outside press closes'); calls.length = 0;
  handlers.pointerdown({ target: { closest: s => (s === '.filter-anchor' ? {} : null) } }); assert.deepEqual(calls, [], 'press inside does nothing');
  handlers.keydown({ key: 'Escape' }); assert.ok(calls.includes('closeFilter') && calls.includes('focus filter-button'), 'Esc closes and returns to the chip');
  const p = page({ books: [book('a')] }); p.buildFilterMenu('root'); assert.equal(p.$('filter-menu').hidden, false); p.updateFilterBar(false, 0); assert.equal(p.$('filter-menu').hidden, true, 'a filter bar that is hidden takes the menu with it');
});
test('a card that asks for a book nobody queued is not a filter\'s count (it stays when the filter lets go); the books that were let go can be asked for again; Duplicates also redraws as counts come in', async () => {
  const books = [remote('r1'), remote('r2'), remote('r3'), remote('r4'), remote('r5')], c = counting({ books, filters: [on('length', '1-20 Pages')] });
  c.requestPageCount(books[0], true, true); c.requestPageCount(books[1], true, true); c.requestPageCount(books[2], true, true);
  c.requestPageCount(books[4]); assert.ok(!c.streamed.has('hr5'), 'a card, not a filter, wants hr5'); assert.equal(c.streamedCountsLeft(), 3, 'hr1 and hr2 being counted, hr3 waiting: hr5 is not in the count');
  c.state.filters = []; c.dropStreamedCounts(); assert.deepEqual(c.queue.map(item => item.id), ['hr5'], 'the card\'s book is not let go, the filter\'s waiting one is');
  c.state.filters = [on('length', '1-20 Pages')]; c.requestPageCount(books[2], true, true); assert.ok(c.streamed.has('hr3') || c.log.counted.includes('hr3') || c.queue.some(item => item.id === 'hr3'), 'hr3 can be asked for again after it was let go');
  const dup = counting({ books: [localBook('x')], filters: [on('duplicates')] }); dup.scheduleSortRender(); assert.equal(dup.log.timers.length, 1, 'Duplicates shapes the view too'); assert.equal(dup.log.timers[0].ms, 1000);
});
test('a streamed book in its ten minutes of waiting says the count is unavailable, not that it is being calculated', () => {
  const make = (failed, wait) => new Function('pageCountFailed', 'pageCountRetryWait', functionSource('bookPageLabel') + '\nreturn bookPageLabel;')(new Set(failed), () => wait);
  assert.equal(make([], true)({ id: 'hx', remote: true }), 'Page count unavailable.'); assert.equal(make([], false)({ id: 'hx', remote: true }), 'Calculating page count…'); assert.equal(make(['x'], false)({ id: 'x' }), 'Page count unavailable.');
});

// ---------------------------------------------------------------------------------------------------- Downloaded, and filters that have no books are not shown
const formatSets = () => ({ unread: new Set(), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set(['a'])], ['EPUB', new Set(['b'])]]), length: new Map([['1-20 Pages', new Set(['a'])]]) });
const shownRows = p => rows(p.$('filter-menu')).filter(item => !item.hidden).map(item => item.label);
const emptySets = () => ({ unread: new Set(), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set()], ['EPUB', new Set()]]), length: new Map([['1-20 Pages', new Set()]]) });
const copyOf = (id) => book(id, { downloadedFrom: { id: 'x', name: 'Host' } });
test('a book is downloaded when a copy of it is saved here: in the app a copy of a streamed book (downloadedFrom), in a browser a copy kept for offline reading; the filter and its count follow', () => {
  const books = [book('a'), copyOf('b'), book('c', { remote: true })];
  const app = page({ books, filters: [on('downloaded')] }); assert.deepEqual(books.filter(item => app.matchesActiveFilters(item)).map(item => item.id), ['b'], 'the app: the copy, not the streamed book, not the book of this computer'); assert.equal(app.filterCount('downloaded'), 1);
  const browser = page({ books, filters: [on('downloaded')], local: false, cached: ['a', 'c'] }); assert.deepEqual(books.filter(item => browser.matchesActiveFilters(item)).map(item => item.id), ['a', 'c'], 'a browser: the books kept for offline reading (downloadedFrom means nothing there)'); assert.equal(browser.filterCount('downloaded'), 2);
  assert.equal(page({ books: [book('a')] }).filterCount('downloaded'), 0); assert.equal(app.filterLabel(on('downloaded')), 'Downloaded');
  app.state.filters = [on('downloaded'), on('favorites')]; assert.deepEqual(books.filter(item => app.matchesActiveFilters(item)).map(item => item.id), [], 'with Favorites too: the downloaded books that have a heart'); app.state.favorites.add('b'); assert.deepEqual(books.filter(item => app.matchesActiveFilters(item)).map(item => item.id), ['b']);
});
test('the Downloaded row is after Favorites, with its count, and turns the filter on and off', () => {
  const p = page({ books: [book('a'), copyOf('b'), copyOf('c')], sets: { unread: new Set(['a']), reading: new Set(), finished: new Set(), format: new Map([['PDF', new Set(['a', 'b', 'c'])], ['EPUB', new Set()]]), length: new Map([['1-20 Pages', new Set()]]) }, favorites: ['a'] }); p.buildFilterMenu('root');
  assert.deepEqual(shownRows(p), ['All', 'Unread Books', 'Favorites', 'Downloaded', 'Format'], 'only the filters that have books, in their places'); assert.equal(row(p, 'Downloaded').count, '2'); assert.equal(row(p, 'Downloaded').role, 'menuitemcheckbox');
  const labels = rows(p.$('filter-menu')).map(item => item.label); assert.equal(labels.indexOf('Downloaded'), labels.indexOf('Favorites') + 1);
  click(p, 'Downloaded'); assert.deepEqual(p.state.filters, [on('downloaded')]); assert.deepEqual(ticked(p), ['Downloaded']); click(p, 'Downloaded'); assert.deepEqual(p.state.filters, []);
});
test('a filter that has no books is not in the menu: with no books in any of them only All is there, with the line above Format and Length gone too', () => {
  const p = page({ books: [book('a')], sets: emptySets() }); p.buildFilterMenu('root');
  assert.deepEqual(shownRows(p), ['All'], 'Duplicates, Unread Books, Currently Reading, Favorites, Downloaded, Format and Length have no books'); assert.equal(row(p, 'All').hidden, false);
  const divider = p.$('filter-menu').children.find(child => child.tag === 'div'); assert.equal(divider.hidden, true, 'and the line that set Format and Length apart');
  assert.equal(page({ books: [], sets: emptySets() }).filterCount('all'), 0); const none = page({ books: [], sets: emptySets() }); none.buildFilterMenu('root'); assert.deepEqual(shownRows(none), ['All'], 'All is not a filter: it is there with no books at all');
  const gone = page({ books: [book('a')], sets: emptySets() }); gone.buildFilterMenu('root'); gone.state.books = []; gone.updateFilterBar(true, 0); assert.deepEqual(shownRows(gone), ['All'], 'and it stays when the last book goes while the menu is open');
});
test('each filter is in the menu from the time it has a book (the rows are decided when the menu opens and after a click): Duplicates, Unread, Reading, Favorites, Downloaded, a format, a length (and Format or Length with it)', () => {
  const sets = emptySets(), p = page({ books: [book('a'), book('b')], sets }); p.buildFilterMenu('root'); const open = () => p.buildFilterMenu('root');
  sets.unread.add('a'); open(); assert.deepEqual(shownRows(p), ['All', 'Unread Books']);
  sets.reading.add('b'); p.state.duplicateIds = new Set(['a', 'b']); p.state.favorites.add('a'); p.state.books[0].downloadedFrom = { id: 'x', name: 'H' }; open(); assert.deepEqual(shownRows(p), ['All', 'Duplicates', 'Unread Books', 'Currently Reading', 'Favorites', 'Downloaded']);
  sets.format.get('EPUB').add('b'); open(); assert.deepEqual(shownRows(p), ['All', 'Duplicates', 'Unread Books', 'Currently Reading', 'Favorites', 'Downloaded', 'Format']); assert.equal(p.$('filter-menu').children.find(child => child.tag === 'div').hidden, false, 'the line is back with Format');
  sets.length.get('1-20 Pages').add('a'); open(); assert.deepEqual(shownRows(p), ['All', 'Duplicates', 'Unread Books', 'Currently Reading', 'Favorites', 'Downloaded', 'Format', 'Length']);
  sets.unread.delete('a'); p.state.favorites.delete('a'); open(); assert.deepEqual(shownRows(p), ['All', 'Duplicates', 'Currently Reading', 'Downloaded', 'Format', 'Length'], 'and they go when their books do');
});
test('while the menu is open the numbers follow in place but no row appears or goes: a row cannot move away from under a pointer that rests on it (the rows are decided again at the next click or the next opening)', () => {
  const sets = emptySets(); sets.unread.add('a'); const p = page({ books: [book('a'), book('b')], sets }); p.buildFilterMenu('root'); const before = p.$('filter-menu').children.slice();
  assert.deepEqual(shownRows(p), ['All', 'Unread Books']);
  p.state.duplicateIds = new Set(['a', 'b']); sets.reading.add('b'); sets.unread.delete('a'); sets.unread.add('b'); sets.unread.add('a'); sets.unread.add('c'); p.updateFilterBar(true, 2);
  assert.deepEqual(shownRows(p), ['All', 'Unread Books'], 'Duplicates and Currently Reading have books now, and are not drawn yet'); assert.equal(row(p, 'Unread Books').count, '3', 'the number of a row that is there follows'); assert.equal(row(p, 'Duplicates').count, '2', 'and the one of a row that is not shown yet is ready');
  assert.ok(p.$('filter-menu').children.every((child, i) => child === before[i]), 'the same rows'); sets.unread.clear(); p.updateFilterBar(true, 2); assert.deepEqual(shownRows(p), ['All', 'Unread Books'], 'a row whose books are gone stays (with 0) until the next click');
  click(p, 'Duplicates'); assert.deepEqual(shownRows(p), ['All', 'Duplicates', 'Currently Reading'], 'a click decides again: Duplicates is on, Currently Reading has a book, Unread Books has none');
});
test('the submenus show the formats and the lengths that have books, decided when they open', () => {
  const sets = emptySets(); sets.format.get('PDF').add('a'); const p = page({ books: [book('a')], sets }); p.buildFilterMenu('format');
  assert.deepEqual(shownRows(p), ['‹  Format', 'PDF'], 'the back row and the format that has a book'); sets.format.get('EPUB').add('b'); p.buildFilterMenu('format'); assert.deepEqual(shownRows(p), ['‹  Format', 'PDF', 'EPUB']);
  p.buildFilterMenu('length'); assert.deepEqual(shownRows(p), ['‹  Length'], 'no length has a book: only the way back (the row that leads here is not shown at the first level)'); sets.length.get('1-20 Pages').add('a'); p.buildFilterMenu('length'); assert.deepEqual(shownRows(p), ['‹  Length', '1-20 Pages']);
});test('a filter that is on stays in the menu even when it has no books (so that it can be turned off, and the empty list is explained); when it is turned off it goes', () => {
  const p = page({ books: [book('a')], sets: emptySets(), filters: [on('favorites'), on('format', 'EPUB'), on('length', '1-20 Pages')] }); p.buildFilterMenu('root');
  assert.deepEqual(shownRows(p), ['All', 'Favorites', 'Format', 'Length'], 'Favorites, and the rows of the formats and lengths that are on'); assert.deepEqual(ticked(p), ['Favorites', 'Format', 'Length']);
  click(p, 'Format'); assert.deepEqual(shownRows(p), ['‹  Format', 'EPUB'], 'in the submenu the format that is on'); click(p, 'EPUB'); assert.equal(p.level(), 'root', 'turned off: nothing is left to show in the submenu, so it closes to the first level');
  assert.deepEqual(shownRows(p), ['All', 'Favorites', 'Length']); click(p, 'Favorites'); assert.deepEqual(shownRows(p), ['All', 'Length']); click(p, 'Length'); click(p, '1-20 Pages'); assert.equal(p.level(), 'root'); assert.deepEqual(shownRows(p), ['All']);
});
test('the line before Format and Length is shown only when one of them is', () => {
  const sets = emptySets(), p = page({ books: [book('a')], sets }); p.buildFilterMenu('root'); const line = () => p.$('filter-menu').children.find(child => child.tag === 'div');
  assert.equal(line().hidden, true); sets.length.get('1-20 Pages').add('a'); p.buildFilterMenu('root'); assert.equal(line().hidden, false); assert.deepEqual(shownRows(p), ['All', 'Length']);
});
test('the keyboard: when the row that was clicked goes with the click (a filter with no books turned off) it goes to the nearest row that is shown; a submenu with nothing left in it goes back to the first level', () => {
  const sets = emptySets(), p = page({ books: [book('a')], sets, filters: [on('favorites')] }); sets.unread.add('a'); p.buildFilterMenu('root');
  const all = rows(p.$('filter-menu')); const favorites = row(p, 'Favorites').button; p.document.activeElement = favorites; click(p, 'Favorites');
  assert.deepEqual(shownRows(p), ['All', 'Unread Books'], 'Favorites has no books and is off: it is gone'); const focusedRow = rows(p.$('filter-menu')).find(item => item.button === p.document.activeElement);
  assert.ok(focusedRow && !focusedRow.hidden, 'the keyboard is on a row that is shown: ' + focusedRow?.label); assert.equal(focusedRow.label, 'Unread Books', 'the one before it'); assert.deepEqual(focusedRow.button.focusOptions, { preventScroll: true }, 'the page does not move to the row');
  const q = page({ books: [book('a')], sets: emptySets(), filters: [on('format', 'EPUB')] }); q.buildFilterMenu('format'); assert.deepEqual(shownRows(q), ['‹  Format', 'EPUB']); q.document.activeElement = row(q, 'EPUB').button; click(q, 'EPUB');
  assert.equal(q.level(), 'root', 'nothing is left in the submenu: back to the first level'); assert.deepEqual(shownRows(q), ['All']); const back = rows(q.$('filter-menu')).find(item => item.button === q.document.activeElement); assert.ok(back && !back.hidden, 'with the keyboard on a row that is shown');
  const r = page({ books: [book('a')], sets: emptySets() }); r.buildFilterMenu('root'); click(r, 'All'); assert.equal(r.document.activeElement, null, 'a menu that the keyboard was not in does not get it');
  const s = page({ books: [book('a')], sets: formatSets(), filters: [on('downloaded')] }); s.buildFilterMenu('root'); assert.deepEqual(shownRows(s), ['All', 'Downloaded', 'Format', 'Length']); s.document.activeElement = row(s, 'Downloaded').button; click(s, 'Downloaded');
  const landed = rows(s.$('filter-menu')).find(item => item.button === s.document.activeElement); assert.equal(landed?.label, 'Format', 'the line under the row is no place for the keyboard: it goes to the next row that is shown');
});test('the cover of a downloaded book has a round mark at the bottom left corner, always shown, like the check mark (bottom middle) and the heart (bottom right); only a downloaded book has it', () => {
  assert.ok(src.includes("cover.appendChild(done);}if(isDownloaded(book)){const got=document.createElement('span');got.className='downloaded-badge';got.innerHTML=DOWNLOADED_ICON;got.title='Downloaded: a copy of this book is saved on this computer';got.setAttribute('role','img');got.setAttribute('aria-label','Downloaded');cover.appendChild(got);}card.append(cover,actions);"));
  const rule = /\.downloaded-badge\{([^}]*)\}/.exec(css)?.[1] || '', heart = /\.favorite-btn\{([^}]*)\}/.exec(css)?.[1] || '', read = /\.read-badge\{([^}]*)\}/.exec(css)?.[1] || ''; assert.ok(rule, 'a style for it');
  for (const part of ['position:absolute', 'left:var(--badge-edge,7px)', 'bottom:calc(var(--badge-edge,7px) + min(29px,var(--badge,29px)) + 4px)' /* (2.0.7: one step up: the options button is under it, at the corner) */, 'width:var(--badge,27px)', 'height:var(--badge,27px)', 'border-radius:50%', 'border:1px solid #ffffff44', 'z-index:2']) assert.ok(rule.includes(part), part); assert.ok(!/pointer-events\s*:\s*none/.test(rule), 'it can be hovered: its tooltip says what it is (a click on it opens the book like a click on the cover)');
  assert.ok(heart.includes('right:var(--badge-edge,7px)') && heart.includes('width:var(--badge,27px)') && read.includes('left:50%') && read.includes('transform:translateX(-50%)'), 'the heart at the right corner, the check mark in the middle, the downloaded mark at the left corner (1.8.43), all the same size');
  assert.ok(!/opacity\s*:\s*0|display\s*:\s*none|visibility\s*:\s*hidden/.test(rule), 'never hidden'); assert.ok(!/:hover\s*\.downloaded-badge|\.downloaded-badge:hover|:not\(:hover\)\s*\.downloaded-badge/.test(css), 'shown without the mouse over the cover');
  assert.ok(/\.downloaded-badge svg\{[^}]*fill:none;stroke:currentColor/.test(css), 'drawn with outlines, like the picture');
  const icon = /const DOWNLOADED_ICON='([^']*)'/.exec(src)?.[1] || ''; assert.ok(icon.startsWith('<svg viewBox="0 0 24 24"') && (icon.match(/<path /g) || []).length === 2, 'an arrow and a tray'); assert.ok(!/<script|onload|onerror|javascript:/i.test(icon));
  const isDownloadedCode = lineStartingWith('const isDownloaded=');
  const isDownloaded = (local, cached, book) => new Function('isLocalApp', 'isBookCached', isDownloadedCode + '\nreturn isDownloaded;')(local, id => cached.includes(id))(book);
  assert.equal(isDownloaded(true, [], { id: 'a', downloadedFrom: { id: 'x', name: 'H' } }), true); assert.equal(isDownloaded(true, [], { id: 'p', markedUpFrom: 'C:\\x.pdf', downloaded: true }), true, 'the pen-marked copy of a downloaded book'); assert.equal(isDownloaded(true, [], { id: 'p', markedUpFrom: 'C:\\x.pdf' }), false, 'a pen-marked copy of one of the person\'s own books'); assert.equal(isDownloaded(false, [], { id: 'a', downloaded: true }), false, 'a browser asks its own copies'); assert.equal(isDownloaded(true, ['a'], { id: 'a' }), false, 'in the app a copy kept for a browser means nothing'); assert.equal(isDownloaded(false, ['a'], { id: 'a' }), true); assert.equal(isDownloaded(false, [], { id: 'a', downloadedFrom: { id: 'x' } }), false);
});
test('the words and the page: the empty list of Downloaded says so, the genres block under the book list shows no sample genres (a genre with no books in it is not shown), the README says it', () => {
  assert.ok(src.includes("onlyFilter('downloaded')?'No downloaded books.'") && src.includes("onlyFilter('downloaded')?'A downloaded book has a copy saved on this computer. Clear the filter with the ×, then open the ⋮ menu of a streamed book and choose Download.'"));
  assert.ok(src.includes("$('genres').parentElement.hidden=!genres.length;") && src.includes("$('genres').replaceChildren(...genres.map(g => {") && !src.includes("'Fantasy','Fiction'"), 'no sample genres');
  assert.ok(/\.filter-menu-item\[hidden\],\.filter-menu-divider\[hidden\]\{display:none\}/.test(css), 'a hidden row is hidden although the rows are flex boxes');
  for (const text of ['Downloaded (the books that have a copy saved on this computer', 'a round mark at the bottom left corner of the cover', 'A filter that has no books in it is not in the menu', 'Browse by Genre', 'on every page but Home', 'only genres that some book has']) assert.ok(readme.includes(text), text);
});
test('the second click of a double click in the menu does not go on to the page: it is stopped (the book under the pointer is not opened), and a press outside the menu does not close it, for a moment after a click in the menu', () => {
  const click = lineStartingWith("document.addEventListener('click',event=>{if(event.detail>1&&Date.now()<filterClicksOffUntil)"), pointer = lineStartingWith("document.addEventListener('pointerdown',");
  let now = 1000; const handlers = {}, calls = [], doc = { addEventListener: (name, fn) => { handlers[name] = fn; } };
  const api = new Function('document', 'Date', 'closeBookMenus', 'closeFilterMenu', 'closeSortMenu', 'closeShelfMenu', 'let filterClicksOffUntil=0;\n' + click + '\n' + pointer + '\nreturn { off: until => { filterClicksOffUntil = until; } };')(doc, { now: () => now }, () => {}, () => calls.push('closeFilter'), () => {}, () => {});
  const press = { target: { closest: () => null } }, repeat = detail => { const event = { detail, stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } }; handlers.click(event); return event; };
  assert.equal(repeat(2).stopped, false, 'no click in the menu a moment ago: nothing is stopped'); handlers.pointerdown(press); assert.deepEqual(calls, ['closeFilter'], 'and a press outside closes the menu');
  calls.length = 0; api.off(now + 450);
  const second = repeat(2); assert.ok(second.stopped && second.prevented, 'the second click of a double click is stopped'); assert.equal(repeat(3).stopped, true); assert.equal(repeat(1).stopped, false, 'a click of its own is not');
  handlers.pointerdown(press); assert.deepEqual(calls, [], 'a press outside, the second press of the double click, does not close the menu'); handlers.pointerdown({ target: { closest: selector => (selector === '.filter-anchor' ? {} : null) } }); assert.deepEqual(calls, []);
  now += 451; assert.equal(repeat(2).stopped, false, 'a moment later it is over'); handlers.pointerdown(press); assert.deepEqual(calls, ['closeFilter'], 'and a press outside closes the menu again');
  assert.ok(src.includes("button.onclick=event=>{event.stopPropagation();if(event.detail>1)return;filterClicksOffUntil=Date.now()+450;onSelect();};"), 'a click in the menu starts the moment');
  assert.ok(src.includes("if(!event.target.closest('.filter-anchor')&&Date.now()>=filterClicksOffUntil)closeFilterMenu();"));
});
test('a browser that comes back to a tab reads which books have a copy kept again (another tab of the same browser may have saved or removed one)', () => {
  assert.ok(src.includes("document.addEventListener('visibilitychange',()=>{if(!document.hidden){syncPendingProgress();if(!isLocalApp)loadCachedBookIds();}});"));
  assert.ok(src.includes("onCachedBooksChange(()=>render());if(!isLocalApp)loadCachedBookIds();"), 'and at the start, and the page is drawn again when it changes');
});
test('the mark can be seen: centred in its circle, a background and a colour that stand out from it, an outline with a width that fits in the circle, made once, and no other rule hides it', () => {
  const rule = /\.downloaded-badge\{([^}]*)\}/.exec(css)?.[1] || '', svgRule = /\.downloaded-badge svg\{([^}]*)\}/.exec(css)?.[1] || '';
  assert.equal(css.split('.downloaded-badge').length - 1, 3, 'a rule for the circle, one for the drawing, and (2.0.10) one that puts it above the name of the book on a cover; no media rule, no hover rule that changes them'); assert.equal(src.split("className='downloaded-badge'").length - 1, 1, 'made in one place');
  assert.ok(rule.includes('display:grid') && rule.includes('place-items:center'), 'the drawing is in the middle of the circle'); assert.ok(!/opacity|filter\s*:|mix-blend/.test(rule + svgRule), 'nothing makes it fainter');
  const hex = text => { const m = /#([0-9a-f]{6})/i.exec(text || ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255) : null; };
  const luminance = rgb => { const [r, g, b] = rgb.map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const background = hex(/background:(#[0-9a-f]+)/i.exec(rule)?.[0]), colour = hex(/(?:^|;)color:(#[0-9a-f]+)/i.exec(rule)?.[0]); assert.ok(background && colour, 'the circle has a background and the drawing a colour');
  const [light, dark] = [luminance(colour), luminance(background)].sort((a, b) => b - a); assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, 'the arrow stands out from the circle');
  assert.ok(svgRule.includes('width:calc(var(--badge,27px) - 7px);height:calc(var(--badge,27px) - 7px)'), 'a drawing 7 px smaller than its circle (20 px in 27 px at the normal size), whatever the size of the circle');
  const stroke = Number(/stroke-width:([\d.]+)/.exec(svgRule)?.[1]); assert.ok(stroke >= 1 && stroke <= 2.5, 'an outline that is seen and leaves the inside of the arrow open'); for (const part of ['display:block', 'fill:none', 'stroke:currentColor', 'stroke-linecap:round', 'stroke-linejoin:round']) assert.ok(svgRule.includes(part), part);
  assert.equal(constLine('DOWNLOADED_ICON'), 'const DOWNLOADED_ICON=\'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.2 2.6h3.6v7.4h3.4L12 16.2 6.8 10h3.4z"/><path d="M4.5 15.8V20h15v-4.2"/></svg>\';', 'the arrow into a tray, hidden from a screen reader (the circle says it)');
});
test('what is downloaded: only a copy that is saved here counts, whatever else a book says about itself; a book with no id is no error', () => {
  const code = lineStartingWith('const isDownloaded='), make = (local, cached) => new Function('isLocalApp', 'isBookCached', code + '\nreturn isDownloaded;')(local, id => cached.includes(id));
  const app = make(true, []); assert.equal(app({ id: 'h1', remote: true, markedUp: true }), false, 'a streamed book that the host says has pen markings'); assert.equal(app({ id: 'p', markedUpFrom: 'C:\\x.pdf' }), false, 'the pen-marked copy of a book of this computer'); assert.equal(app({ id: 'h2', remote: true }), false); assert.equal(app({ id: 'c', downloadedFrom: { id: 'x', name: 'H' } }), true);
  const browser = make(false, ['a']); assert.doesNotThrow(() => browser({ title: 'no id' })); assert.equal(browser({ title: 'no id' }), false); assert.equal(browser({ id: 'a' }), true);
  const unread = page({ books: [copyOf('b')], sets: { ...emptySets(), unread: new Set(['b']) }, filters: [on('downloaded')] }); assert.equal(unread.matchesActiveFilters(unread.state.books[0]), true, 'a downloaded book that is unread is downloaded');
});
test('the menu rows of Downloaded in a browser (the books kept for offline reading), of the line before Format and Length when only one of them is there, and of the submenus', () => {
  const browser = page({ books: [book('a'), book('b')], local: false, cached: ['a'], sets: emptySets() }); browser.buildFilterMenu('root'); assert.deepEqual(shownRows(browser), ['All', 'Downloaded']); assert.equal(row(browser, 'Downloaded').count, '1');
  const app = page({ books: [book('a'), book('b')], local: true, cached: ['a'], sets: emptySets() }); app.buildFilterMenu('root'); assert.deepEqual(shownRows(app), ['All'], 'in the app a copy kept for a browser is nothing');
  const onlyFormat = emptySets(); onlyFormat.format.get('PDF').add('a'); const f = page({ books: [book('a')], sets: onlyFormat }); f.buildFilterMenu('root'); assert.deepEqual(shownRows(f), ['All', 'Format']); assert.equal(f.$('filter-menu').children.find(child => child.tag === 'div').hidden, false, 'Format alone has its line');
  f.buildFilterMenu('format'); assert.equal(f.$('filter-menu').children.find(child => child.tag === 'div').hidden, false, 'and the line under the way back in a submenu is there');
});
test('the genres block under the book list: a genre is listed when some book has it (no more than twelve, none that is empty), and the block goes when no book has one, the chips of an earlier library with it', () => {
  const start = src.indexOf('const genres = []; {const seen = new Set();'); assert.ok(start >= 0, 'the genres are in src.js'); let end = start; for (let i = 0; i < 3; i++) end = src.indexOf('\n', end + 1); const code = src.slice(start, end);
  const asked = []; const nodes = new Map(); const $ = id => { asked.push(id); if (!nodes.has(id)) nodes.set(id, { value: '', parentElement: { hidden: false }, replaceChildren(...children) { this.children = children; } }); return nodes.get(id); };
  const state = { books: [], view: 'All books', query: 'q' }, document = { createElement: () => ({}), querySelectorAll: () => [] }; let rendered = 0;
  const draw = books => { state.books = books; asked.length = 0; new Function('state', '$', 'document', 'render', 'window', code)(state, $, document, () => { rendered++; }, { scrollTo() {} }); return { chips: ($('genres').children || []).map(chip => chip.textContent), hidden: $('genres').parentElement.hidden }; };
  assert.deepEqual(draw([{ genres: ['Fantasy', 'Fiction'] }, { genres: ['Fantasy', ''] }, {}]), { chips: ['Fantasy', 'Fiction'], hidden: false }, 'each genre once, none that is empty');
  assert.equal(draw(Array.from({ length: 15 }, (_, i) => ({ genres: ['G' + i] }))).chips.length, 12, 'twelve at most'); assert.equal(draw([{ genres: ['One'] }]).chips.length, 1);
  assert.deepEqual(draw([{}, { genres: [] }]), { chips: [], hidden: true }, 'no book has a genre: nothing is listed and the block is hidden (the chips of the library before it are gone too)');
  assert.deepEqual([...new Set(asked)], ['genres'], 'only the block of the genres is touched, not the rest of the page');
  draw([{ genres: ['Fantasy'] }]); $('genres').children[0].onclick(); assert.equal(state.view, 'genre:Fantasy'); assert.equal(state.query, ''); assert.equal(rendered > 0, true);
});