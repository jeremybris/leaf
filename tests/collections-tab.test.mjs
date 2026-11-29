// Run with: node --test
// The collections of the person, one tab: the "Collections" tab with a poster for each collection (Open / Rename / Delete on its cover), "Remove from ›" in a book's menu, and "View All Collections" with its scrollable pop-up.
// The real functions of src.js are cut out of the source text and run against a small stand-in page (capture-aware key listeners, timers, selectors).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { collectionView, collectionIdOfView, findCollection, collectionHas, collectionsByName, recentCollections, collectionBooks, collectionsWithBook, needsViewAll, MENU_COLLECTIONS } from '../src/renderer/user-collections.js';
import { collageBooks, fanShape, FAN_SHAPES } from '../src/renderer/collections.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');

function cutFunction(source, name) {
  let start = source.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in the source');
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  let paren = 0, at = source.indexOf('(', start);   // (the parameters first: they may hold braces, as a destructured argument does)
  for (; at < source.length; at++) { if (source[at] === '(') paren++; else if (source[at] === ')' && --paren === 0) break; }
  let depth = 0; at = source.indexOf('{', at);
  for (; at < source.length; at++) { const ch = source[at]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break; }
  return source.slice(start, at + 1);
}

// ---------------------------------------------------------------------------------------------------- a small stand-in page
class El {
  constructor(tag, page) { this.tagName = String(tag).toUpperCase(); this.page = page; this.children = []; this.parentElement = null; this.attrs = {}; this.dataset = {}; this.own = ''; this.hidden = false; this.listeners = {}; this.style = {}; this.type = ''; this.title = ''; this.onclick = null; this.disabled = false; this.className = ''; this.onmousedown = null; this.isConnected = true; this.offsetWidth = 210; this.offsetHeight = 120; this.tabIndex = -1; this.value = ''; }
  get classList() { const el = this, list = () => el.className.split(/\s+/).filter(Boolean); return { add: (...names) => { el.className = [...new Set([...list(), ...names])].join(' '); }, remove: (...names) => { el.className = list().filter(n => !names.includes(n)).join(' '); }, contains: name => list().includes(name), toggle: (name, force) => { const on = force === undefined ? !list().includes(name) : !!force; if (on) el.classList.add(name); else el.classList.remove(name); return on; } }; }
  get textContent() { return this.own + this.children.map(c => c.textContent).join(''); }
  set textContent(value) { this.own = String(value); this.children = []; }
  setAttribute(name, value) { this.attrs[name] = String(value); } getAttribute(name) { return this.attrs[name] ?? null; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  appendChild(node) { if (node.tagName === '#FRAGMENT') { for (const child of [...node.children]) this.appendChild(child); node.children = []; return node; } if (node.parentElement) node.parentElement.children = node.parentElement.children.filter(c => c !== node); node.parentElement = this; this.children.push(node); return node; }
  replaceChildren(...nodes) { for (const child of this.children) child.parentElement = null; this.children = []; this.own = ''; for (const node of nodes) this.appendChild(node); }
  replaceWith(node) { const parent = this.parentElement; if (!parent) return; const at = parent.children.indexOf(this); parent.children[at] = node; node.parentElement = parent; this.parentElement = null; }
  get previousElementSibling() { const siblings = this.parentElement?.children || [], at = siblings.indexOf(this); return at > 0 ? siblings[at - 1] : null; }
  all() { return this.children.flatMap(child => [child, ...child.all()]); }
  has(attr) { return attr === 'hidden' ? !!this.hidden : attr.startsWith('data-') ? attr.slice(5) in this.dataset : this.attrs[attr] !== undefined; }
  attr(name) { return name.startsWith('data-') ? this.dataset[name.slice(5)] : this.attrs[name]; }
  matches(selector) {
    return selector.split(',').some(part => {
      const m = /^([a-z]*)((?:\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:not\(\[[\w-]+\]\))*)$/i.exec(part.trim()); if (!m) throw new Error('selector not supported: ' + part);
      if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
      for (const token of m[2].match(/\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]|:not\(\[[\w-]+\]\)/g) || []) {
        if (token[0] === '.') { if (!this.classList.contains(token.slice(1))) return false; }
        else if (token.startsWith(':not(')) { if (this.has(token.slice(6, -2))) return false; }
        else { const [, name, value] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(token); if (value === undefined ? !this.has(name) : String(this.attr(name)) !== value) return false; }
      }
      return true;
    });
  }
  querySelectorAll(selector) { return this.all().filter(el => el.matches(selector)); } querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { for (let el = this; el; el = el.parentElement) if (el.matches(selector)) return el; return null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); } removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
  fire(type, event = {}) { for (const fn of [...(this.listeners[type] || [])]) fn(event); }
  select() {} focus() { this.page.document.activeElement = this; this.page.log.push('focus ' + (this.id || this.className || this.tagName)); }
  getBoundingClientRect() { return { left: 100, right: 300, top: 50, bottom: 70, width: 200, height: 20 }; }
}

function makePage({ local = true, books = [], collections = [], view = 'Home', requestImpl, counting = false } = {}) {
  const log = [], toasts = [], requests = [], elements = new Map(), page = { log }, timers = [];
  const document = { activeElement: null, keydown: [], documentElement: { clientWidth: 1200 }, createElement: tag => new El(tag, page), createDocumentFragment: () => new El('#fragment', page), createElementNS: tag => new El(tag, page),
    addEventListener: (type, fn, capture = false) => { if (type === 'keydown') document.keydown.push({ fn, capture }); },
    removeEventListener: (type, fn, capture = false) => { if (type === 'keydown') document.keydown = document.keydown.filter(h => !(h.fn === fn && h.capture === capture)); },
    querySelectorAll: selector => document.body.querySelectorAll(selector), querySelector: selector => document.body.querySelector(selector) };
  document.body = new El('body', page); page.document = document;
  const $ = id => { if (!elements.has(id)) { const el = new El('div', page); el.id = id; elements.set(id, el); } return elements.get(id); };
  const state = { books, userCollections: collections, view, query: '' };
  const clock = { t: 1000000 }, calls = { views: [], closed: 0, created: [], renders: 0, loadState: 0, covers: [], guarded: 0, withBook: 0, orientation: [], bulk: [], downloads: [] };
  const request = async (url, options) => { requests.push([options?.method || 'GET', url, options?.body ? JSON.parse(options.body) : undefined]); if (requestImpl) return requestImpl(url, options, state); return {}; };
  const setTimeoutStub = (fn, ms) => { const timer = { fn, at: clock.t + ms, live: true }; timers.push(timer); return timer; }, clearTimeoutStub = timer => { if (timer) timer.live = false; };
  const advance = ms => { clock.t += ms; for (const timer of timers) if (timer.live && timer.at <= clock.t) { timer.live = false; timer.fn(); } };
  const countingWithBook = (list, id) => { calls.withBook++; return collectionsWithBook(list, id); };
  const names = ['$', 'document', 'window', 'state', 'isLocalApp', 'request', 'toast', 'Date', 'findCollection', 'collectionHas', 'collectionsByName', 'recentCollections', 'collectionBooks', 'collectionsWithBook', 'needsViewAll', 'MENU_COLLECTIONS', 'collectionView', 'collectionIdOfView', 'collageBooks', 'fanShape',
    'closeBookMenus', 'closeCollectionSubmenus', 'createCollectionFor', 'loadState', 'render', 'setView', 'setCover', 'paletteFor', 'coverUrl', 'byTitleName', 'makeCard', 'makeFolderIcon', 'innerWidth', 'guardCollectionClicks', 'SUBMENU_SWITCH_MS', 'setTimeout', 'clearTimeout', 'CSS', 'booksInside', 'openSubmenus', 'cardWindow', 'bookCards', 'makeCollectionHeart', 'changeOrientationOf', 'bulkActions', 'showCollectionDownloads'];
  const body = ["const quoted=name=>'\"'+name+'\"';const addCollectionProgress=()=>{};"].concat(['addBookToCollection', 'adoptUserCollections', 'renderCollectionsTab', 'makeMenuSub', 'makeCollectionMenuItems', 'removeBookFromCollection', 'openAllCollectionsDialog', 'openCollectionDialog', 'renameUserCollection', 'deleteUserCollection', 'makeCollage', 'alignCoverMenu', 'makeUserCollectionCard', 'renderCollectionsOverview', 'renderUserCollectionBooks', 'updateGeneratedCovers'].map(name => cutFunction(src, name))).join('\n')
    + '\nreturn { addBookToCollection, adoptUserCollections, renderCollectionsTab, makeCollectionMenuItems, removeBookFromCollection, openAllCollectionsDialog, deleteUserCollection, renameUserCollection, makeUserCollectionCard, renderCollectionsOverview, renderUserCollectionBooks, updateGeneratedCovers };';
  const openSubmenus = new Set(), makeCardStandIn = book => { const card = new El('article', page); card.className = 'book-card'; card.dataset.id = book.id; return card; };
  const cardWindow = { begin() {}, append(grid, items, batch) { grid.append(...items.map(item => batch.make(item))); } }, bookCards = { make: makeCardStandIn };   // (lists of this size are built whole)
  const api = new Function(...names, body)($, document, { innerHeight: 800 }, state, local, request, text => toasts.push(text), { now: () => clock.t },
    findCollection, collectionHas, collectionsByName, recentCollections, collectionBooks, counting ? countingWithBook : collectionsWithBook, needsViewAll, MENU_COLLECTIONS, collectionView, collectionIdOfView, collageBooks, fanShape,
    () => { calls.closed++; }, () => { document.body.querySelectorAll('.book-submenu').forEach(sub => { sub.hidden = true; }); openSubmenus.clear(); }, (book, trigger) => { calls.created.push([book?.id, trigger]); }, () => { calls.loadState++; }, () => { calls.renders++; }, view => { calls.views.push(view); state.view = view; },
    (cover, book) => { calls.covers.push(book.id); const mark = new El('img', page); mark.className = 'cover-art'; cover.appendChild(mark); cover.classList.add('has-cover'); return true; }, book => 'palette-' + (String(book.id).charCodeAt(0) % 6 + 1), book => '/cover/' + book.id, (a, b) => String(a.title).localeCompare(String(b.title)),
    makeCardStandIn, () => new El('svg', page), 1200, () => { calls.guarded++; }, 260, setTimeoutStub, clearTimeoutStub, { escape: value => value }, () => [], openSubmenus, cardWindow, bookCards,
    (key, name) => { const heart = new El('button', page); heart.className = 'favorite-btn collection-favorite-btn'; heart.dataset.key = key; heart.dataset.name = name; return heart; }, (name, booksOf, trigger) => { calls.orientation.push([name, booksOf().map(item => item.id), trigger]); }, { menuItems: (menu, booksOf) => { calls.bulk.push(booksOf().map(item => item.id)); return {}; } }, books => { calls.downloads.push((books || []).map(item => item.id)); });   // (Download all books and Colorize all books, 1.9.16: bulk-actions.js has its own test)
  return { ...api, $, document, state, toasts, requests, calls, log, clock, page, advance };
}
const c = (id, name, updatedAt, bookIds = []) => ({ id, name, createdAt: updatedAt, updatedAt, bookIds });
const book = id => ({ id, title: 'Book ' + id, filename: id + '.pdf', coverGenerated: true });
const rowsOf = sub => sub.children.map(child => (child.className.includes('divider') ? '---' : child.querySelector('.book-submenu-name')?.textContent ?? child.textContent.replace(/✓$/, '')));
const settle = () => new Promise(resolve => setImmediate(resolve));
// The two rows of a book's menu, in a menu on the page (after a ⋮ button), and one of them opened as a click does.
function place(items, p) { if (!items.add.parentElement) { const holder = new El('div', p.page), trigger = new El('button', p.page), menu = new El('div', p.page); trigger.className = 'book-more-btn'; menu.className = 'book-menu'; holder.append(trigger, menu); menu.append(items.add, items.remove); p.document.body.appendChild(holder); items.trigger = trigger; } return items; }
const open = (items, which, p) => { place(items, p); items[which].querySelector('button').onclick({ stopPropagation() {} }); return items[which].querySelector('.book-submenu'); };
const keys = (p, name, extra = {}) => { const event = { key: name, repeat: false, shiftKey: false, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...extra }; for (const { fn } of [...p.document.keydown]) fn(event); return event; };

// ---------------------------------------------------------------------------------------------------- helpers
test('the collections a book is in are listed alphabetically; "View All" is wanted only when more than five collections exist', () => {
  const list = [c('1', 'zebra', 1, ['b']), c('2', 'Apple', 2, ['a', 'b']), c('3', 'item 10', 3, ['b']), c('4', 'Item 2', 4, [])];
  assert.deepEqual(collectionsWithBook(list, 'b').map(x => x.name), ['Apple', 'item 10', 'zebra']); assert.deepEqual(collectionsWithBook(list, 'nope'), []); assert.deepEqual(collectionsWithBook(undefined, 'a'), []);
  assert.equal(MENU_COLLECTIONS, 5); const many = n => Array.from({ length: n }, (_, i) => c('id' + i, 'C' + i, i));
  assert.deepEqual([0, 1, 5, 6, 7].map(n => needsViewAll(many(n))), [false, false, false, true, true], 'five fit the short list: View All from the sixth'); assert.equal(needsViewAll(undefined), false);
});
test('the page imports what it uses, and the pop-up\'s elements are in the page', () => {
  assert.ok(src.includes("recentCollections, collectionBooks, collectionsWithBook, needsViewAll } from './user-collections.js';"), 'the import line');
  for (const id of ['all-collections-backdrop', 'all-collections-list', 'all-collections-text', 'all-collections-close', 'all-collections-heading', 'collections-tab', 'collections-count']) assert.ok(html.includes('id="' + id + '"'), id);
});

// ---------------------------------------------------------------------------------------------------- the "Add to Collection" submenu and "View All Collections"
test('Add to Collection: with five collections or fewer there is no "View All Collections…"; with more it is the first row, above a line, then the five that changed last, a line and Create New Collection…', () => {
  for (const count of [0, 3, 5]) {
    const p = makePage({ collections: Array.from({ length: count }, (_, i) => c('id' + i, 'C' + i, 100 + i)) }), items = p.makeCollectionMenuItems(book('a')), sub = open(items, 'add', p);
    const rows = rowsOf(sub); assert.ok(!rows.includes('View All Collections…'), count + ' collections'); assert.equal(rows.at(-1), 'Create New Collection…'); assert.equal(rows.length, count ? count + 2 : 1);
  }
  for (const count of [6, 9]) {
    const p = makePage({ collections: Array.from({ length: count }, (_, i) => c('id' + i, 'C' + i, 100 + i)) }), sub = open(p.makeCollectionMenuItems(book('a')), 'add', p);
    assert.deepEqual(rowsOf(sub), ['View All Collections…', '---', ...[0, 1, 2, 3, 4].map(i => 'C' + (count - 1 - i)), '---', 'Create New Collection…'], count + ' collections');
    assert.ok(sub.children[0].className.includes('book-submenu-viewall'), 'its own look');
  }
});
test('the submenu is made each time it opens: a collection made a moment ago is in it, and the sixth makes "View All Collections…" appear', () => {
  const p = makePage({ collections: ['A', 'B', 'C', 'D', 'E'].map((name, i) => c('k' + i, name, i)) }), items = p.makeCollectionMenuItems(book('x'));
  let sub = open(items, 'add', p); assert.ok(!rowsOf(sub).includes('View All Collections…')); assert.equal(rowsOf(sub).length, 7);
  p.state.userCollections.push(c('k9', 'F', 9)); sub = open(items, 'add', p); assert.equal(rowsOf(sub)[0], 'View All Collections…', 'five to six'); assert.equal(rowsOf(sub)[2], 'F');
  p.state.userCollections.pop(); sub = open(items, 'add', p); assert.ok(!rowsOf(sub).includes('View All Collections…'), 'and back to five');
});
test('Add to Collection: a click on a collection of the short list adds that book to that collection; Create New Collection… asks for a name for that book', async () => {
  const p = makePage({ collections: [c('a', 'Alpha', 1), c('b', 'Beta', 2), c('c', 'Gamma', 3)], books: [book('x')], requestImpl: (url, options, state) => ({ added: true, collection: state.userCollections[1], userCollections: state.userCollections }) }), items = p.makeCollectionMenuItems(book('x')), sub = open(items, 'add', p);
  assert.deepEqual(rowsOf(sub), ['Gamma', 'Beta', 'Alpha', '---', 'Create New Collection…']);
  sub.children[1].onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(p.requests, [['POST', '/api/collections/b/books', { bookId: 'x' }]], 'the second row: Beta'); assert.ok(p.calls.closed >= 1);
  sub.children.at(-1).onclick({ stopPropagation() {} }); assert.deepEqual(p.calls.created.map(entry => entry[0]), ['x']); assert.equal(p.calls.created[0][1], items.trigger, 'the ⋮ button gets the keyboard back');
});
test('"View All Collections…" opens a pop-up with every collection, alphabetical, in a scrolling list; clicking one adds the book that opened it to that collection', async () => {
  const names = ['zulu', 'Alpha', 'Mike', 'bravo', 'Item 10', 'Item 2', 'Kilo'], collections = names.map((name, i) => c('id' + i, name, 10 + i, i === 2 ? ['x'] : []));
  const p = makePage({ collections, books: [book('x'), book('y')], requestImpl: (url, options, state) => { const id = url.split('/')[3]; const target = state.userCollections.find(item => item.id === id); return { added: true, collection: { ...target, bookIds: [...target.bookIds, JSON.parse(options.body).bookId] }, userCollections: state.userCollections.map(item => (item.id === id ? { ...item, bookIds: [...item.bookIds, JSON.parse(options.body).bookId] } : item)) }; } });
  const items = p.makeCollectionMenuItems(book('y')), sub = open(items, 'add', p), viewAll = sub.children[0]; items.trigger.isConnected = true; const focusLog = []; items.trigger.focus = () => focusLog.push('trigger focused');
  const closed = p.calls.closed; viewAll.onclick({ stopPropagation() {} });
  assert.equal(p.calls.closed, closed + 1, 'the book menu is put away');
  const backdrop = p.$('all-collections-backdrop'), list = p.$('all-collections-list'); assert.equal(backdrop.classList.contains('open'), true, 'the pop-up is open');
  assert.match(p.$('all-collections-text').textContent, /"Book y" will be added to the collection you choose\./);
  assert.deepEqual(list.children.map(row => row.querySelector('.all-collections-name').textContent), ['Alpha', 'bravo', 'Item 2', 'Item 10', 'Kilo', 'Mike', 'zulu'], 'every collection, alphabetical (numbers as numbers)');
  assert.deepEqual(list.children.map(row => row.querySelector('.all-collections-meta').textContent), ['0 books', '0 books', '0 books', '0 books', '0 books', '1 book', '0 books'], 'how many books each has');
  assert.equal(p.document.activeElement, list.children[0], 'the keyboard is on the first one');
  const toKilo = list.children.find(row => row.querySelector('.all-collections-name').textContent === 'Kilo'); toKilo.onclick({ stopPropagation() {} }); assert.equal(backdrop.classList.contains('open'), true, 'a click straight after it opened (the second click of a double click) picks nothing'); assert.deepEqual(p.requests, []);
  p.clock.t += 500; toKilo.onclick({ stopPropagation() {} }); await settle();
  assert.equal(backdrop.classList.contains('open'), false, 'the pop-up closes'); assert.deepEqual(p.requests, [['POST', '/api/collections/id6/books', { bookId: 'y' }]], 'that book, that collection, once');
  assert.match(p.toasts.at(-1), /Added "Book y" to "Kilo"\./); assert.equal(p.document.keydown.length, 0); assert.equal(list.children.length, 0, 'the list is emptied');
  assert.match(css, /\.all-collections-list\{display:grid;grid-template-columns:minmax\(0,1fr\);gap:2px;max-height:min\(52vh,380px\);overflow-y:auto/, 'a long list scrolls inside the pop-up, and a long name is cut, not widened');
});
test('the pop-up: a collection the book is in says so; Esc, Cancel and a clean click outside close it without adding anything; keys move through the list; a held Enter picks nothing; its key listener is removed', async () => {
  const collections = ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => c('k' + i, name, i, i === 1 ? ['x'] : [])), p = makePage({ collections, books: [book('x')] }), items = p.makeCollectionMenuItems(book('x'));
  const start = () => { const sub = open(items, 'add', p); sub.children[0].onclick({ stopPropagation() {} }); return p.$('all-collections-list'); };
  let list = start(); const member = list.children[1]; assert.ok(member.classList.contains('is-member')); assert.match(member.querySelector('.all-collections-meta').textContent, /✓ in it/); assert.match(member.attrs['aria-label'], /this book is in it/);
  assert.equal(p.document.keydown.length, 1); assert.equal(p.document.keydown[0].capture, true, 'a capture listener');
  p.clock.t += 500; member.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(p.requests, [], 'nothing is sent for a book that is already there'); assert.match(p.toasts.at(-1), /already in "B"/); assert.equal(p.document.keydown.length, 0, 'closed: its key listener is gone (the capture flag matches)');
  list = start(); assert.equal(p.document.keydown.length, 1);
  assert.equal(p.document.activeElement, list.children[0]); keys(p, 'ArrowDown'); assert.equal(p.document.activeElement, list.children[1]); keys(p, 'End'); assert.equal(p.document.activeElement, list.children[5]); keys(p, 'ArrowDown'); assert.equal(p.document.activeElement, list.children[0], 'it goes round'); keys(p, 'ArrowUp'); assert.equal(p.document.activeElement, list.children[5]); keys(p, 'Home'); assert.equal(p.document.activeElement, list.children[0]);
  const held = keys(p, 'Enter', { repeat: true }); assert.equal(held.prevented, true, 'a held Enter does not activate the row it is on'); assert.deepEqual(p.requests, []);
  p.document.activeElement = p.$('all-collections-close'); const tab = keys(p, 'Tab'); assert.equal(tab.prevented, true); assert.equal(p.document.activeElement, list.children[0], 'Tab from Cancel goes round to the list');
  const esc = keys(p, 'Escape'); assert.equal(esc.prevented, true); assert.equal(p.$('all-collections-backdrop').classList.contains('open'), false); assert.equal(p.document.keydown.length, 0, 'its key listener is gone');
  list = start(); p.$('all-collections-close').onclick(); assert.equal(p.$('all-collections-backdrop').classList.contains('open'), false, 'Cancel'); assert.equal(p.document.keydown.length, 0);
  list = start(); const backdrop = p.$('all-collections-backdrop'); backdrop.onmousedown({ target: backdrop }); backdrop.onclick({ target: backdrop }); assert.equal(backdrop.classList.contains('open'), true, 'a click straight after it opened does not close it');
  p.clock.t += 1000; backdrop.onmousedown({ target: backdrop }); backdrop.onclick({ target: backdrop }); assert.equal(backdrop.classList.contains('open'), false, 'a clean click outside closes it'); assert.deepEqual(p.requests, []); assert.equal(p.document.keydown.length, 0);
  list = start(); p.document.body.classList.add('reader-open'); const ignored = keys(p, 'Escape'); assert.equal(ignored.prevented, false, 'a book that Windows opened covers it: the keys are the reader\'s'); p.document.body.classList.remove('reader-open'); keys(p, 'Escape');
});
test('the pop-up gives the keyboard back to the ⋮ button, or, when that button is gone (the page was drawn again), to the Collections tab', () => {
  const p = makePage({ collections: ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => c('k' + i, name, i)), books: [book('x')] });
  const trigger = { isConnected: false, focus() { p.log.push('old trigger'); } }; p.openAllCollectionsDialog(book('x'), trigger); keys(p, 'Escape'); assert.ok(p.log.includes('focus collections-tab'), 'the tab'); assert.ok(!p.log.includes('old trigger'));
  const live = { isConnected: true, focus() { p.log.push('live trigger'); } }; p.openAllCollectionsDialog(book('x'), live); keys(p, 'Escape'); assert.ok(p.log.includes('live trigger'));
});
test('the submenu and the pop-up scroll when they are long, and the page has them', () => {
  assert.match(css, /\.book-submenu\{max-height:min\(340px,calc\(100vh - 16px\)\);overflow-y:auto/); assert.match(css, /\.all-collections-dialog\{width:min\(460px,100%\)\}/);
  assert.match(html, /<div class="backdrop" id="all-collections-backdrop"><section class="dialog all-collections-dialog" role="dialog" aria-modal="true" aria-labelledby="all-collections-heading">[\s\S]*<div class="all-collections-list" id="all-collections-list" role="menu"[\s\S]*id="all-collections-close"/);
});
test('a scroll inside a submenu (a long list) does not close it; any other scroll does; the arrow keys scroll a row into view', () => {
  const line = src.match(/window\.addEventListener\('scroll',event=>\{[^\n]*\},\{passive:true,capture:true\}\);/)?.[0]; assert.ok(line, 'the scroll listener');
  class Element { constructor(inside) { this.inside = inside; } closest(selector) { return selector === '.book-submenu' && this.inside ? {} : null; } }
  let closed = 0, handler = null; new Function('window', 'Element', 'closeCollectionSubmenus', line)({ addEventListener: (type, fn) => { if (type === 'scroll') handler = fn; } }, Element, () => { closed++; });
  handler({ target: new Element(true) }); assert.equal(closed, 0, 'inside the submenu'); handler({ target: new Element(false) }); assert.equal(closed, 1, 'a shelf'); handler({ target: {} }); assert.equal(closed, 2, 'the page');
  assert.ok(src.includes("items[(at+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();"), 'the focused row scrolls into view');
});
test('the pointer going from "Add to Collection" to its list across "Remove from" does not swap the submenu at once; it does after a short wait, and not if the pointer has gone', () => {
  const p = makePage({ collections: [c('a', 'A', 1, ['x']), c('b', 'B', 2)], books: [book('x')] }), items = p.makeCollectionMenuItems(book('x')); items.refresh(); place(items, p);
  const subAdd = items.add.querySelector('.book-submenu'), subRemove = items.remove.querySelector('.book-submenu');
  items.add.fire('mouseenter'); assert.equal(subAdd.hidden, false, 'nothing else is open: at once');
  items.remove.fire('mouseenter'); assert.equal(subRemove.hidden, true, 'another submenu is open: not at once'); assert.equal(subAdd.hidden, false); p.advance(300); assert.equal(subRemove.hidden, false, 'after the wait it takes its place'); assert.equal(subAdd.hidden, true);
  items.add.fire('mouseenter'); items.remove.fire('mouseleave'); p.advance(300); assert.equal(subAdd.hidden, false, 'it was only passed over');
  items.add.fire('mouseleave'); p.advance(300); assert.equal(subAdd.hidden, true, 'a pointer that leaves closes it after a moment');
  items.add.fire('mouseenter'); items.remove.fire('mouseenter'); items.remove.fire('mouseleave'); p.advance(400); assert.equal(subRemove.hidden, true, 'a pointer that left before the wait opens nothing');
  assert.ok(src.includes('const SUBMENU_SWITCH_MS=260;'));
});

// ---------------------------------------------------------------------------------------------------- "Remove from ›"
test('Remove from: only for a book that is in a collection, made when the menu opens, listing the collections the book is in (alphabetical); a click takes the book out of that one', async () => {
  const collections = [c('a', 'Zeta', 5, ['x']), c('b', 'Alpha', 6, ['x', 'y']), c('c', 'Mid', 7, ['y'])];
  const p = makePage({ collections, books: [book('x'), book('y'), book('z')], requestImpl: (url, options, state) => { const [, , , id, , bookId] = url.split('/'); const next = state.userCollections.map(item => (item.id === id ? { ...item, bookIds: item.bookIds.filter(b => b !== bookId) } : item)); return { removed: true, collection: next.find(item => item.id === id), userCollections: next }; } });
  const x = p.makeCollectionMenuItems(book('x')), z = p.makeCollectionMenuItems(book('z'));
  assert.equal(x.remove.hidden, true, 'not worked out when the card is made'); x.refresh(); z.refresh();
  assert.equal(x.remove.hidden, false); assert.equal(z.remove.hidden, true, 'a book in no collection has no "Remove from"'); assert.equal(x.add.hidden, false);
  assert.equal(x.remove.querySelector('button').textContent, 'Remove From›', 'the words, then a right arrow'); assert.equal(x.remove.querySelector('.book-menu-arrow').textContent, '›'); assert.equal(x.remove.querySelector('button').attrs['aria-haspopup'], 'menu');
  const sub = open(x, 'remove', p); assert.deepEqual(rowsOf(sub), ['Alpha', 'Zeta'], 'the collections the book is in, not the one it is not in');
  sub.children[1].onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(p.requests, [['DELETE', '/api/collections/a/books/x', undefined]], 'the SECOND row takes the book out of the second collection'); assert.match(p.toasts.at(-1), /Removed "Book x" from "Zeta"\./);
  x.refresh(); assert.equal(x.remove.hidden, false, 'still in Alpha'); const again = open(x, 'remove', p); assert.deepEqual(rowsOf(again), ['Alpha']);
  again.children[0].onclick({ stopPropagation() {} }); await settle(); assert.equal(p.requests.at(-1)[1], '/api/collections/b/books/x'); x.refresh(); assert.equal(x.remove.hidden, true, 'taken out of its last collection: the item goes');
  p.state.userCollections = [...p.state.userCollections, c('d', 'Fresh', 9, ['z'])]; assert.equal(z.remove.hidden, true, 'made when the menu opens, not before'); z.refresh(); assert.equal(z.remove.hidden, false, 'a book put in a collection a moment ago has it');
});
test('building a page of covers does not go through the collections for each cover: that is done when a menu opens', () => {
  const p = makePage({ counting: true, collections: Array.from({ length: 40 }, (_, i) => c('k' + i, 'C' + i, i, ['b' + (i % 7)])) });
  const cards = Array.from({ length: 300 }, (_, i) => p.makeCollectionMenuItems(book('b' + i))); assert.equal(p.calls.withBook, 0, '300 covers, no sorting of the 40 collections');
  cards[3].refresh(); assert.equal(p.calls.withBook, 1, 'one, for the cover whose menu was opened');
});
test('Remove from: a failed request says why and reloads the library; other computers have neither item', async () => {
  const p = makePage({ collections: [c('a', 'A', 1, ['x'])], requestImpl: () => { throw new Error('Could not do that.'); } }), items = p.makeCollectionMenuItems(book('x')); items.refresh();
  const sub = open(items, 'remove', p); sub.children[0].onclick({ stopPropagation() {} }); await settle(); assert.equal(p.toasts.at(-1), 'Could not do that.'); assert.equal(p.calls.loadState, 1);
  const remote = makePage({ local: false, collections: [c('a', 'A', 1, ['x'])] }).makeCollectionMenuItems(book('x')); remote.refresh(); assert.equal(remote.add.hidden, true); assert.equal(remote.remove.hidden, true);
});
test('wired: the book menu has Add to Collection, then Remove from, under Open Containing Folder; the menu refreshes them when it opens; the old "Remove from this collection" is gone', () => {
  assert.ok(src.includes('menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,collectionItems.remove,markedUpFolder,'), 'Add to Collection, then Mark Book as Read, then Download (when it is shown), then Remove from');
  assert.ok(src.includes("closeBookMenus();if(open)fillMenu();menu.hidden=!open;") && src.includes("menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,collectionItems.remove,markedUpFolder,removeLocal,regroup,remove);collectionItems.refresh();"), 'the menu is made, and the two rows refreshed, as it opens');
  assert.ok(!src.includes('Remove from this collection'), 'one way to take a book out'); assert.ok(src.includes("makeMenuSub('Add to Collection'") && src.includes("makeMenuSub('Remove From'"));
});

// ---------------------------------------------------------------------------------------------------- the one Collections tab and its posters
test('the sidebar has ONE tab, "Collections", under Favorites; it shows the number of collections and stays lit while a collection is open; other computers do not have it', () => {
  assert.match(html, /<button class="nav" id="collections-tab" data-view="Collections" title="Collections">[\s\S]*<span class="nav-label">Collections<\/span><em id="collections-count">0<\/em><\/button>/);
  assert.ok(html.indexOf('data-view="Favorites"') < html.indexOf('id="collections-tab"') && html.indexOf('id="collections-tab"') < html.indexOf('id="library-root-label"'));
  assert.ok(!html.includes('user-collection-tabs') && !src.includes('user-collection-tab') && !css.includes('user-collection-tab'), 'no tab for each collection any more');
  const p = makePage({ collections: [c('a', 'A', 1), c('b', 'B', 2)], view: 'Home' }), tab = p.$('collections-tab'); p.$('collections-count').textContent = '0';
  p.renderCollectionsTab(); assert.equal(tab.hidden, false); assert.equal(p.$('collections-count').textContent, '2'); assert.equal(tab.classList.contains('active'), false);
  p.state.view = 'Collections'; p.renderCollectionsTab(); assert.equal(tab.classList.contains('active'), true); p.state.view = 'ucoll:a'; p.renderCollectionsTab(); assert.equal(tab.classList.contains('active'), true, 'lit while one of its collections is open'); p.state.view = 'Favorites'; p.renderCollectionsTab(); assert.equal(tab.classList.contains('active'), false);
  const remote = makePage({ local: false, collections: [c('a', 'A', 1)] }); remote.renderCollectionsTab(); assert.equal(remote.$('collections-tab').hidden, true); assert.equal(remote.$('collections-count').textContent, '0');
  assert.match(css, /\.nav\[hidden\]\{display:none\}/);
});
test('the Collections page: a poster for each collection in the grid of the books, alphabetical, with its collage cover, name and number of books; one cover for one book, a folder icon for none', () => {
  const books = ['a', 'b', 'c', 'd', 'e'].map(book), collections = [c('k1', 'zeta', 1, ['a', 'b', 'c']), c('k2', 'Alpha', 2, ['d']), c('k3', 'Empty one', 3, []), c('k4', 'Mid', 4, ['e', 'gone'])];
  const p = makePage({ books, collections }); p.$('shelf').classList.add('folder-browser'); p.renderCollectionsOverview(collectionsByName(collections));
  const shelf = p.$('shelf'), cards = shelf.querySelectorAll('.user-collection-card'); assert.equal(shelf.classList.contains('folder-browser'), false, 'the same grid as the books');
  assert.ok(cards.every(card => card.classList.contains('book-card') && card.classList.contains('collection-card')), 'drawn like the other cards of the library');
  assert.deepEqual(cards.map(card => card.querySelector('.book-title').textContent), ['Alpha', 'Empty one', 'Mid', 'zeta']);
  assert.deepEqual(cards.map(card => card.querySelector('.book-author').textContent), ['1 book', 'No books yet.', '1 book', '3 books'], 'books that are not in the library are not counted');
  assert.ok(cards.every(card => !card.querySelector('.collection-badge')), 'no label of the number of books on the cover (1.9.38)');
  const byName = Object.fromEntries(cards.map(card => [card.querySelector('.book-title').textContent, card.querySelector('.collection-cover')]));
  assert.equal(byName.zeta.querySelectorAll('.collage-tile').length, 4, 'a collage of covers'); assert.equal(byName.Alpha.querySelectorAll('.collage-tile').length, 0); assert.deepEqual(p.calls.covers, ['d', 'e'], 'one book: its own cover');
  assert.ok(byName['Empty one'].classList.contains('is-empty') && byName['Empty one'].querySelector('svg'), 'an empty collection shows a folder');
  assert.equal(byName.zeta.attrs['aria-label'], 'zeta collection, 3 books'); assert.equal(byName['Empty one'].attrs['aria-label'], 'Empty one collection, no books yet');
  p.renderCollectionsOverview([]); assert.equal(shelf.children.length, 0, 'no collections: nothing on the page (the empty message shows)');
});
test('the collage shows the first books by title; a collection whose books are away (a host library that is not connected) says so instead of "Empty"', () => {
  const books = ['c', 'a', 'b', 'd'].map(book), p = makePage({ books, collections: [c('k', 'Mixed', 1, ['d', 'c', 'a', 'b']), c('h', 'On the host', 2, ['hostbook1', 'hostbook2']), c('o', 'One away', 3, ['hostbook3'])] });
  p.renderCollectionsOverview(collectionsByName(p.state.userCollections)); const cards = p.$('shelf').querySelectorAll('.user-collection-card'), by = name => cards.find(card => card.querySelector('.book-title').textContent === name);
  assert.deepEqual(by('Mixed').querySelectorAll('.collage-tile').map(tile => tile.querySelector('img').src), ['/cover/a', '/cover/b', '/cover/c', '/cover/d'], 'sorted by title: the first four books');
  assert.ok(!by('On the host').querySelector('.collection-badge')); assert.equal(by('On the host').querySelector('.book-author').textContent, '2 books not available now'); assert.equal(by('On the host').querySelector('.collection-cover').attrs['aria-label'], 'On the host collection, 2 books not available now');
  assert.equal(by('One away').querySelector('.book-author').textContent, '1 book not available now'); assert.equal(by('Mixed').querySelector('.book-author').textContent, '4 books');
});
test('a click on a poster opens its collection, also on the top band left of the ⋮ (so do Enter and Space on its cover); a click on the ⋮ or its menu does not; the next clicks are ignored for a moment', () => {
  const collections = [c('k1', 'Alpha', 1, ['a'])], p = makePage({ books: [book('a')], collections }); p.renderCollectionsOverview(collections);
  const card = p.$('shelf').querySelector('.user-collection-card'), cover = card.querySelector('.collection-cover'); assert.equal(card.dataset.collection, 'k1'); assert.equal(cover.title, 'Open Alpha'); assert.equal(cover.tabIndex, 0); assert.equal(cover.attrs.role, 'button');
  const clickOn = target => card.fire('click', { target: { closest: selector => (target === 'more' && selector === '.book-more-btn,.book-menu' ? {} : null) } });
  clickOn('cover'); assert.deepEqual(p.calls.views, ['ucoll:k1'], 'a click on the poster'); clickOn('band'); assert.equal(p.calls.views.length, 2, 'the top band of the cover, beside the ⋮ button'); clickOn('more'); assert.equal(p.calls.views.length, 2, 'the ⋮ does not');
  assert.equal(p.calls.guarded, 2, 'each opening makes the next clicks ignored for a moment');
  const space = { key: ' ', prevented: false, preventDefault() { this.prevented = true; } }; cover.fire('keydown', space); assert.equal(space.prevented, true); assert.equal(p.calls.views.length, 3); cover.fire('keydown', { key: 'Enter', preventDefault() {} }); assert.equal(p.calls.views.length, 4); cover.fire('keydown', { key: 'a', preventDefault() {} }); assert.equal(p.calls.views.length, 4);
});
test('after a collection is opened (or the way back to the folders) clicks are ignored for 0.4 s, so a double click does not open the book that is under the pointer', () => {
  const lines = src.match(/let collectionClicksOffUntil=0;const guardCollectionClicks=[^\n]*\ndocument\.addEventListener\('click',[^\n]*,true\);/)?.[0]; assert.ok(lines, 'the guard is in the source');
  let handler = null, now = 5000; const guard = new Function('document', 'Date', lines + '\nreturn guardCollectionClicks;')({ addEventListener: (type, fn, capture) => { assert.equal(type, 'click'); assert.equal(capture, true, 'in the capture phase, before the page\'s own handlers'); handler = fn; } }, { now: () => now });
  const click = () => { const event = { stopped: false, prevented: false, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } }; handler(event); return event; };
  let e = click(); assert.deepEqual([e.stopped, e.prevented], [false, false], 'normally clicks are left alone');
  guard(); now += 100; e = click(); assert.deepEqual([e.stopped, e.prevented], [true, true], 'the second click of a double click'); now += 350; e = click(); assert.deepEqual([e.stopped, e.prevented], [false, false], 'a later click works');
});
test('the ⋮ on a poster has Open, Rename and Delete Collection; a second click on it closes the menu; Delete asks first (the real dialog), then deletes only the collection', async () => {
  const collections = [c('k1', 'Alpha', 1, ['a'])], p = makePage({ books: [book('a')], collections, requestImpl: () => ({ removed: true, userCollections: [] }) }); p.renderCollectionsOverview(collections);
  const card = p.$('shelf').querySelector('.user-collection-card'), more = card.querySelector('.book-more-btn'), menu = card.querySelector('.book-menu'); assert.equal(more.textContent, '⋮'); assert.equal(more.attrs['aria-haspopup'], 'menu'); assert.equal(menu.hidden, true);
  assert.deepEqual(menu.querySelectorAll('button').map(b => b.textContent), ['Open Collection', 'Rename Collection…', 'Change Reading Orientation for All Books…', 'Delete Collection']); assert.ok(menu.querySelectorAll('button')[3].classList.contains('book-menu-remove'), 'Delete looks like the library\'s other removal (and stays last)'); assert.ok(menu.querySelectorAll('button')[2].classList.contains('book-menu-wrap'), 'the long label wraps');
  more.onclick({ stopPropagation() {} }); assert.equal(menu.hidden, false); assert.equal(card.classList.contains('book-menu-open'), true); more.onclick({ stopPropagation() {} }); assert.equal(menu.hidden, true, 'the same button closes it'); assert.equal(card.classList.contains('book-menu-open'), false);
  more.onclick({ stopPropagation() {} }); menu.querySelectorAll('button')[3].onclick({ stopPropagation() {} });
  const dialog = p.$('collection-backdrop'); assert.equal(dialog.classList.contains('open'), true, 'a question first'); assert.equal(p.$('collection-heading').textContent, 'Delete "Alpha"?'); assert.match(p.$('collection-text').textContent, /The books stay in your library; only the collection is taken away\./); assert.equal(p.$('collection-confirm').textContent, 'Delete Collection'); assert.deepEqual(p.requests, [], 'nothing deleted yet');
  keys(p, 'Escape'); assert.equal(dialog.classList.contains('open'), false); assert.deepEqual(p.requests, [], 'Esc keeps the collection');
  more.onclick({ stopPropagation() {} }); menu.querySelectorAll('button')[3].onclick({ stopPropagation() {} }); more.isConnected = false; await p.$('collection-confirm').onclick(); await settle();
  assert.deepEqual(p.requests, [['DELETE', '/api/collections/k1', undefined]]); assert.match(p.toasts.at(-1), /Deleted "Alpha"\./); assert.equal(dialog.classList.contains('open'), false); assert.deepEqual(p.state.userCollections, [], 'the page took the answer');
  assert.ok(p.log.includes('focus collections-tab'), 'the poster is gone with its ⋮: the keyboard goes to the Collections tab');
  more.isConnected = true; menu.querySelectorAll('button')[1].onclick({ stopPropagation() {} }); assert.equal(p.$('collection-heading').textContent, 'Rename Collection', 'Rename opens its dialog'); assert.equal(p.$('collection-name').value, 'Alpha'); keys(p, 'Escape');
  menu.querySelectorAll('button')[0].onclick({ stopPropagation() {} }); assert.equal(p.calls.views.at(-1), 'ucoll:k1', 'Open');
});
test('one collection opened: "Collections ›" and its name above its books; the first goes back to the folders', () => {
  const collections = [c('k1', 'Alpha', 1, ['a', 'b'])], p = makePage({ books: [book('a'), book('b')], collections });
  p.renderUserCollectionBooks(collections[0], [book('a'), book('b')]); const shelf = p.$('shelf'), crumbs = shelf.querySelector('.folder-breadcrumbs').querySelectorAll('button');
  assert.equal(shelf.classList.contains('folder-browser'), true); assert.deepEqual(crumbs.map(b => b.textContent), ['Collections', 'Alpha']); assert.equal(crumbs[1].disabled, true); crumbs[0].onclick(); assert.deepEqual(p.calls.views, ['Collections']); assert.equal(p.calls.guarded, 1);
  assert.deepEqual(shelf.querySelectorAll('.book-card').map(card => card.dataset.id), ['a', 'b']); assert.deepEqual(p.calls.downloads, [['a', 'b']], 'the two round download buttons beside Back are shown (or not) for the books of this collection (2.0.12)');
  p.renderUserCollectionBooks(collections[0], []); assert.equal(p.$('shelf').querySelectorAll('.book-card').length, 0);
});
test('a poster shows the cover of its books as the covers are made', () => {
  const books = [{ id: 'a', title: 'Book a' }, { id: 'b', title: 'Book b' }], collections = [c('k1', 'Mine', 1, ['a']), c('k2', 'Other', 2, ['b'])], p = makePage({ books, collections });
  p.renderCollectionsOverview(collectionsByName(collections)); p.document.body.appendChild(p.$('shelf')); const before = p.$('shelf').querySelectorAll('.user-collection-card');
  p.updateGeneratedCovers([{ id: 'a' }]); const after = p.$('shelf').querySelectorAll('.user-collection-card');
  assert.notEqual(after.find(card => card.dataset.collection === 'k1'), before.find(card => card.dataset.collection === 'k1'), 'the poster of the collection that has the book is made again'); assert.equal(after.find(card => card.dataset.collection === 'k2'), before.find(card => card.dataset.collection === 'k2'), 'the others are left alone');
  assert.ok(src.includes('(a poster shows the covers of its books)'));
});
test('deleting or changing a collection redraws the Collections page and the tab; the page the collection was open on goes back to the folders', () => {
  const p = makePage({ collections: [c('a', 'A', 1)], view: 'Collections' }); p.$('collections-count').textContent = '1';
  p.adoptUserCollections([c('a', 'A', 1), c('b', 'B', 2)]); assert.equal(p.$('collections-count').textContent, '2'); assert.equal(p.calls.renders, 1, 'the folders are drawn again');
  p.state.view = 'Home'; p.adoptUserCollections([]); assert.equal(p.calls.renders, 1, 'a page that does not show collections is left alone');
  assert.ok(src.includes("{state.view='Collections';document.querySelectorAll('.nav').forEach(n=>n.classList.toggle('active',n.dataset.view==='Collections'));}   // the collection that was open is gone"), 'the collection that was open is gone: the folders');
  assert.ok(src.includes('adoptUserCollections(list){if(Array.isArray(list))state.userCollections=list;renderCollectionsTab();if(collectionIdOfView(state.view)!==null||state.view===\'Collections\')render();}'));
});
test('wired in render(): the Collections view has its own title, count, posters and empty message', () => {
  assert.ok(src.includes("const collectionsList=isLocalApp?collectionsByName(state.userCollections):[],overview=!query&&state.view==='Collections';"));
  assert.ok(src.includes("userCollection ? 'Collections / '+userCollection.name :") && src.includes("userCollection ? userCollection.name : state.view === 'Collections' ? 'Collections' : state.view === 'Home'"));
  assert.ok(src.includes("$('book-total').textContent = overview?collectionsList.length+(collectionsList.length===1?' collection':' collections'):folderBrowser?"));
  assert.ok(src.includes("}else if(overview){renderCollectionsOverview(collectionsList);}else if(userCollection){renderUserCollectionBooks(userCollection,visible.slice().sort(byTitleName));}else if(state.view==='host'){"));
  assert.ok(src.includes("overview?collectionsList.length>0:visible.length>0||childFolders.length>0") && src.includes("overview?'No collections yet.':userCollection?") && src.includes("overview?'Open the ⋮ menu on a book, choose Add to Collection, then Create New Collection.':userCollection?"));
  assert.ok(src.includes("||!!userCollection||overview||scopeRoot(state.view)==='host';"), 'no "Choose Library Folder…" button on that page (nor on a page opened from it)');
  assert.ok(src.includes("  renderCollectionsTab();renderHostStatus();\n}") || src.includes("  renderCollectionsTab();renderHostStatus();\r\n}"));
  assert.ok(src.includes("function renderCollectionsOverview(list){\n  const shelf=$('shelf');shelf.classList.remove('grouped','folder-browser');") || src.includes("function renderCollectionsOverview(list){\r\n  const shelf=$('shelf');shelf.classList.remove('grouped','folder-browser');"), 'the grid of the books, not the folder browser');
});
test('the README describes the one tab, the posters with Delete, Remove from and View All Collections…', () => {
  assert.match(readme, /When more than five collections exist that menu starts with "View All Collections…", which opens a pop-up with every collection in alphabetical order \(it scrolls\); clicking one in it puts the book in that collection\./);
  assert.match(readme, /A book that is in a collection also has "Remove From ›" in its menu/); assert.match(readme, /All collections live in ONE tab of the sidebar, "Collections"/); assert.match(readme, /the ⋮ on its cover has Open Collection, Rename Collection… and Delete Collection \(the books stay in the library\)/); assert.match(readme, /drawn like a poster in the same grid as the books/);
  assert.doesNotMatch(readme, /Each collection is a folder tab in the sidebar/); assert.doesNotMatch(readme, /"Remove from this collection" in a book's menu/);
});

test('the covers of a collection are fanned out (2.0.7): the first book in front, the next three behind, in one of three shapes that is the collection\'s own', () => {
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
  assert.ok(FAN_SHAPES >= 3, 'at least three shapes');
  const shapes = new Set(); for (let i = 0; i < 60; i++) { const shape = fanShape('collection ' + i); assert.ok(Number.isInteger(shape) && shape >= 0 && shape < FAN_SHAPES); shapes.add(shape); }
  assert.equal(shapes.size, FAN_SHAPES, 'all of them are handed out'); assert.equal(fanShape('Dragon Ball'), fanShape('Dragon Ball'), 'the same collection always has the same shape'); assert.equal(fanShape(''), 0); assert.equal(fanShape(undefined), 0);
  for (let shape = 0; shape < FAN_SHAPES; shape++) for (let n = 1; n <= 4; n++) assert.ok(css.includes('.fan-' + shape + ' .collage-tile:nth-child(' + n + '){transform:'), 'shape ' + shape + ', cover ' + n);
  assert.ok(css.includes('.collage-tile:nth-child(1){z-index:4}.collage-tile:nth-child(2){z-index:3}.collage-tile:nth-child(3){z-index:2}.collage-tile:nth-child(4){z-index:1}'), 'the first book is in front, the next three behind it in their order');
  assert.ok(css.includes('.book-cover.collection-cover.is-fan{background:none;box-shadow:none;overflow:visible}'), 'no rectangle behind the fan'); assert.ok(!css.includes('grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:2px'), 'the four rectangles are gone');
  assert.ok(src.includes("collage.className='collection-collage fan-'+fanShape(collection.key);") && src.includes("cover.classList.add('is-fan');cover.appendChild(makeCollage(collageBooks({books}),collection.id||collection.name));"), 'the collections Leaf makes and the ones a person makes');
  assert.deepEqual(collageBooks({ books: ['a', 'b', 'c', 'd', 'e'] }), ['a', 'b', 'c', 'd'], 'the first book, then the next three');
});

test('a heart that is not set is not on the cover (2.0.7): it comes with the pointer, like the options button, and stays once it is set', () => {
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.favorite-btn:not(.is-favorite){opacity:0;pointer-events:none;transition:opacity .14s ease}'));
  assert.ok(css.includes('.book-card:hover .favorite-btn,.book-card.hover-hold .favorite-btn,.book-card:focus-within .favorite-btn{opacity:1;pointer-events:auto}'));
});
