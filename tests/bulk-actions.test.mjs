// Run with: node --test
// bulk-actions.js (1.9.16): the two items of a collection's ⋮ menu (Download all books, Colorize all books), the bar at the foot of the window for downloading books, the words said about them, and the Settings lines about the favorites.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hostBooksOf, colourableBooksOf, downloadBarState, downloadSummary, colourStartText, colourBatchText, favoriteStatusText, createBulkActions } from '../src/renderer/bulk-actions.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs');
const hid = n => 'h' + String(n).padStart(8, 'b');
const local = (n, format = 'CBZ') => ({ id: String(n).padStart(8, 'c') + 'cccc', title: 'Local ' + n, format });
const remote = (n, format = 'CBZ') => ({ id: hid(n), title: 'Host ' + n, format, remote: true, hostId: String(n).padStart(8, 'b') });
const isColourable = book => ['PDF', 'CBZ', 'CBR', 'PNG'].includes(book.format);

test('the books of a collection that are on the host (not downloaded yet) and the books that can be coloured, each once', () => {
  const books = [local(1), remote(2), remote(2), remote(3, 'EPUB'), local(4, 'EPUB'), { id: 'x', remote: true }, null, undefined];
  assert.deepEqual(hostBooksOf(books).map(book => book.id), [hid(2), hid(3)], 'only the host\'s own books, the same one once'); assert.deepEqual(hostBooksOf(undefined), []);
  assert.deepEqual(colourableBooksOf(books, isColourable).map(book => book.id), [local(1).id, hid(2)], 'a comic or PDF, on this computer or the host\'s; not an EPUB'); assert.deepEqual(colourableBooksOf(null, isColourable), []);
});

test('the bar: hidden when nothing is waiting; the host, the book in hand and how far; the place in the line; waiting for the host; looking at the books before a colouring', () => {
  assert.equal(downloadBarState(null).hidden, true); assert.equal(downloadBarState({ waiting: 0, total: 5 }).hidden, true); assert.equal(downloadBarState({ waiting: 2, halted: true }).hidden, true, 'stopped: gone');
  const running = downloadBarState({ waiting: 9, total: 12, done: 3, failed: 0, host: 'Desktop', current: { id: hid(4), title: 'Akira 4', received: 50, total: 100, stage: 'downloading' } });
  assert.deepEqual([running.hidden, running.label, running.count, running.percent, running.cancel], [false, 'Downloading books from Desktop · Akira 4', '4 / 12', 29, 'cancel']);
  assert.match(running.valueText, /^3 books of 12, 29%$/);
  assert.equal(downloadBarState({ waiting: 1, total: 1, done: 0, host: '', current: null }).label, 'Downloading books from the shared library…'); assert.equal(downloadBarState({ waiting: 1, total: 1, done: 0 }).percent, 0);
  assert.equal(downloadBarState({ waiting: 5, total: 5, host: 'Desktop', paused: true, current: null }).label, 'Waiting for Desktop to be reachable again…');
  assert.equal(downloadBarState({ waiting: 3, total: 4, done: 1, host: 'Desktop', current: { title: 'B', stage: 'looking', received: 0, total: 0 } }).label, 'Looking at the books of Desktop for color · B');
  assert.equal(downloadBarState({ waiting: 1, total: 2, done: 2, failed: 1 }).count, '2 / 2', 'the count never goes past the total'); assert.equal(downloadBarState({ waiting: 1, total: 4, done: 4, current: { received: 1, total: 1 } }).percent, 100);
});

test('what is said when a batch is over, when it was stopped, when "Colorize All Books" starts and ends, and what Settings says of the favorites', () => {
  assert.equal(downloadSummary({ finished: false }), null);
  assert.equal(downloadSummary({ finished: true, done: 11, failed: 1, host: 'Desktop' }), '11 books downloaded; 1 book could not be downloaded.'); assert.equal(downloadSummary({ finished: true, done: 1 }), '1 book downloaded.');
  assert.equal(downloadSummary({ finished: true, done: 0, failed: 0 }), 'Nothing was left to download.'); assert.equal(downloadSummary({ finished: true, message: 'stopped', host: 'Desktop' }), 'Stopped downloading books from Desktop: the books already downloaded are kept.');
  assert.equal(downloadSummary({ finished: true, done: 2, notBlackAndWhite: 3, unknown: 1, message: 'There is not enough free space on this computer for this book (900 MB).' }), '2 books downloaded; 3 books were in color already and not downloaded; 1 book could not be looked at. There is not enough free space on this computer for this book (900 MB).');
  assert.equal(colourStartText({ reply: { queued: 12, alreadyColoured: 2 } }), 'Coloring 12 books in the background (the black-and-white ones; a book in color is left as it is). 2 books have a colored copy already.');
  assert.equal(colourStartText({ reply: { queued: 0 }, hostBooks: 3 }), '3 books of the shared library are looked at first and downloaded to be colored when black and white.'); assert.equal(colourStartText({ reply: { queued: 0, notColourable: 2 } }), 'Only comics, pictures and PDFs can be colored.'); assert.equal(colourStartText({}), 'There is nothing to color here.');
  assert.equal(colourBatchText({ done: 9, inColour: 2, failed: 1 }), 'Coloring is finished: 9 books colored, 2 books were in color already, 1 book could not be colored.'); assert.equal(colourBatchText({}), 'Coloring is finished.');
  assert.match(favoriteStatusText({ enabled: false }), /^Switched off/); assert.match(favoriteStatusText({ enabled: true, favorites: 0 }), /^No favorite books yet/);
  assert.equal(favoriteStatusText({ enabled: true, favorites: 5, working: { title: 'Akira', step: 'finding the contents' }, waiting: 3, earlier: 2, failed: 1 }), 'Working on "Akira": finding the contents · 3 books are waiting. 2 earlier favorites are not colored of itself: only books given a heart from now on are. 1 book could not be finished; it will not be tried again until you look at the favorites again.');
  assert.equal(favoriteStatusText({ enabled: true, favorites: 1, waiting: 0, working: null }), 'All 1 favorite book is looked after.'); assert.equal(favoriteStatusText({ enabled: true, favorites: 4, waiting: 4 }), '4 favorite books are waiting for the application to be quiet.'); assert.equal(favoriteStatusText(null), '');
});

// ---------------------------------------------------------------------------------------------------- the page
class El {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attrs = {}; this.hidden = false; this.disabled = false; this.textContent = ''; this.className = ''; this.style = {}; this.checked = true; this.listeners = {}; const set = new Set(); this.classList = { add: name => set.add(name), contains: name => set.has(name) }; }
  appendChild(child) { this.children.push(child); return child; } setAttribute(name, value) { this.attrs[name] = value; } addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.listeners[type] || []) fn({ target: this, stopPropagation() {}, ...event }); }
}
function page(options = {}) {
  const elements = new Map(), requests = [], toasts = [], timers = [], log = { closed: 0, loaded: 0 };
  const $ = id => { if (!elements.has(id)) { const el = new El('div'); el.id = id; elements.set(id, el); } return elements.get(id); };
  for (const id of ['download-progress-panel', 'download-cancel']) $(id).hidden = true;
  const state = { hostConnection: options.connected === false ? { saved: false, status: 'none' } : { saved: true, status: 'connected', name: 'Desktop' } };
  const answers = options.answers || {};
  const request = async (url, init = {}) => { const body = init.body ? JSON.parse(init.body) : undefined; requests.push([init.method || 'GET', url, body]); const key = (init.method || 'GET') + ' ' + url; const answer = typeof answers[key] === 'function' ? answers[key](body) : answers[key]; if (answer instanceof Error) throw answer; return answer ?? {}; };
  const actions = createBulkActions({ document: { createElement: tag => new El(tag) }, $, state, request, toast: text => toasts.push(text), isLocalApp: options.local !== false, isColourable, hasDownload: () => options.download !== false, loadState: () => { log.loaded++; }, closeBookMenus: () => { log.closed++; }, setTimer: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, pollMs: 2000 });
  return { $, state, request, requests, toasts, timers, log, actions, answers };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('the three items of a collection\'s menu: made once, hidden until the menu is opened, then shown by what the collection holds at that moment; Download All Books and Download All Colorized Books never on the computer that shares its library', () => {
  const p = page(), menu = new El('div'), more = new El('button'); let books = [local(1)];
  const { download, downloadColoured, colour } = p.actions.menuItems(menu, () => books, more);
  assert.deepEqual(menu.children.map(item => item.textContent), ['Download All Books', 'Download All Colorized Books', 'Colorize All Books', 'Delete All Local Copies']); assert.ok(download.hidden && downloadColoured.hidden && colour.hidden, 'hidden until the menu opens');
  more.fire('click'); assert.equal(download.hidden, true, 'no book of the host in it: nothing to download'); assert.equal(downloadColoured.hidden, true, 'nor to have coloured by the host'); assert.equal(colour.hidden, false);
  books = [local(1), remote(2)]; more.fire('click'); assert.equal(download.hidden, false); assert.equal(downloadColoured.hidden, false, 'a comic of the host: it can be coloured there and downloaded'); assert.equal(colour.hidden, false);
  books = [remote(3, 'EPUB'), local(4, 'EPUB')]; more.fire('click'); assert.equal(colour.hidden, true, 'only EPUBs: nothing to colour'); assert.equal(downloadColoured.hidden, true, 'an EPUB of the host cannot be coloured'); assert.equal(download.hidden, false);
  const off = page({ download: false }), menu2 = new El('div'), more2 = new El('button'), items = off.actions.menuItems(menu2, () => [remote(5)], more2); more2.fire('click'); assert.ok(items.download.hidden && items.downloadColoured.hidden, 'a window that cannot download (a browser)');
  const browser = page({ local: false }), menu3 = new El('div'), more3 = new El('button'), items3 = browser.actions.menuItems(menu3, () => [remote(5), local(6)], more3); more3.fire('click'); assert.ok(items3.download.hidden && items3.downloadColoured.hidden && items3.colour.hidden, 'a browser on another computer has none of them');
  download.onclick({ stopPropagation() {} }); assert.equal(p.log.closed, 1, 'the menu closes');
});

test('Download All Books: the host\'s books of the collection are sent to the program, in the background, and said once; nothing to download is said too; an error is said', async () => {
  const p = page({ answers: { 'POST /api/host-downloads': { running: true, total: 2, waiting: 2, done: 0, added: 2, host: 'Desktop' } } }), menu = new El('div'), items = p.actions.menuItems(menu, () => [local(1), remote(2), remote(3)], null);
  items.download.onclick({ stopPropagation() {} }); await settle();
  assert.deepEqual(p.requests[0], ['POST', '/api/host-downloads', { ids: [hid(2), hid(3)] }]); assert.deepEqual(p.toasts, ['Downloading 2 books from Desktop in the background.']); assert.equal(p.$('download-progress-panel').hidden, false, 'the bar is shown at once');
  const none = page(), items2 = none.actions.menuItems(new El('div'), () => [local(1)], null); items2.download.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(none.requests, []); assert.deepEqual(none.toasts, ['Every book of this collection is on this computer already.']);
  const bad = page({ answers: { 'POST /api/host-downloads': new Error('This computer is not connected to a shared library right now.') } }), items3 = bad.actions.menuItems(new El('div'), () => [remote(1)], null); items3.download.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(bad.toasts, ['This computer is not connected to a shared library right now.']);
});

test('Colorize All Books: the books on this computer go to the program (queued for good), the host\'s books are looked at first and downloaded to be coloured; one message says it', async () => {
  const p = page({ answers: { 'POST /api/books/colorize-book': { queued: 2, alreadyColoured: 1, notColourable: 0 }, 'POST /api/host-downloads': { added: 1, total: 1, waiting: 1, host: 'Desktop', running: true } } });
  const items = p.actions.menuItems(new El('div'), () => [local(1), local(2), local(3, 'EPUB'), remote(4), remote(5, 'EPUB')], null);
  items.colour.onclick({ stopPropagation() {} }); await settle(); await settle();
  assert.deepEqual(p.requests.slice(0, 2), [['POST', '/api/books/colorize-book', { ids: [local(1).id, local(2).id] }], ['POST', '/api/host-downloads', { ids: [hid(4)], colour: true }]], 'the EPUBs are not sent');
  assert.equal(p.toasts[0], 'Coloring 2 books in the background (the black-and-white ones; a book in color is left as it is). 1 book of the shared library is looked at first and downloaded to be colored when black and white. 1 book has a colored copy already.');
  const none = page(), nothing = none.actions.menuItems(new El('div'), () => [local(1, 'EPUB')], null); nothing.colour.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(none.toasts, ['Only comics, pictures and PDFs can be colored.']);
  const failing = page({ answers: { 'POST /api/books/colorize-book': new Error('The coloring could not be started.') } }), items2 = failing.actions.menuItems(new El('div'), () => [local(1)], null); items2.colour.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(failing.toasts, ['The coloring could not be started.']);
});

test('the bar follows the program: shown with the book in hand while the line goes, one summary and "seen" when it is over, the library read again; Cancel stops it and says so', async () => {
  const p = page(); let status = { running: true, waiting: 3, total: 3, done: 0, failed: 0, host: 'Desktop', current: { id: hid(1), title: 'Akira 1', received: 10, total: 100, stage: 'downloading' } };
  p.answers['GET /api/host-downloads'] = () => status; p.answers['POST /api/host-downloads/seen'] = {}; p.answers['POST /api/host-downloads/cancel'] = () => ({ ...status, halted: true, waiting: 0, host: 'Desktop' });
  await p.actions.refreshDownloads(); assert.equal(p.$('download-progress-panel').hidden, false); assert.equal(p.$('download-progress-label').textContent, 'Downloading books from Desktop · Akira 1'); assert.equal(p.$('download-progress-count').textContent, '1 / 3'); assert.equal(p.$('download-progress-fill').style.width, '3%'); assert.equal(p.$('download-progress-track').attrs['aria-valuenow'], '3');
  status = { running: false, waiting: 0, total: 3, done: 2, failed: 1, finished: true, host: 'Desktop', current: null }; await p.actions.refreshDownloads(); await settle();
  assert.equal(p.$('download-progress-panel').hidden, true); assert.deepEqual(p.toasts, ['2 books downloaded; 1 book could not be downloaded.']); assert.ok(p.requests.some(item => item[1] === '/api/host-downloads/seen')); assert.equal(p.log.loaded, 1);
  await p.actions.refreshDownloads(); assert.equal(p.toasts.length, 1, 'said once');
  status = { running: true, waiting: 2, total: 2, done: 0, host: 'Desktop', current: null }; await p.actions.refreshDownloads(); await p.actions.cancelDownloads(); assert.equal(p.$('download-progress-panel').hidden, true); assert.equal(p.toasts.at(-1), 'Stopped downloading books from Desktop: the books already downloaded are kept.'); assert.equal(p.$('download-cancel').disabled, false);
  const idle = page({ connected: false }); idle.answers['GET /api/host-downloads'] = { waiting: 1 }; await idle.actions.refreshDownloads(); assert.deepEqual(idle.requests, [], 'not connected to a host (the computer that shares its library): the program is not even asked');
  const browser = page({ local: false }); await browser.actions.refreshDownloads(); assert.deepEqual(browser.requests, []);
});

test('the books given to be coloured are told as one when they are all done; the Settings lines show how the favorites go and the buttons do what they say', async () => {
  const p = page(); let status = { enabled: true, favorites: 2, working: { title: 'Akira', step: 'colouring' }, waiting: 1, earlier: 1, failed: 0, bulk: { total: 3, done: 1, inColour: 0, failed: 0, active: true } };
  p.answers['GET /api/favorite-work'] = () => status; p.answers['POST /api/favorite-work/batch-seen'] = {};
  await p.actions.refreshColouring(); assert.equal(p.toasts.length, 0); assert.equal(p.$('favorite-work-status').textContent.startsWith('Working on "Akira": colouring'), true); assert.equal(p.$('favorite-work-earlier').hidden, false);
  status = { ...status, working: null, waiting: 0, bulk: { total: 3, done: 2, inColour: 1, failed: 0, active: false } }; await p.actions.refreshColouring(); await settle();
  assert.deepEqual(p.toasts, ['Coloring is finished: 2 books colored, 1 book was in color already.']); assert.ok(p.requests.some(item => item[1] === '/api/favorite-work/batch-seen')); await p.actions.refreshColouring(); assert.equal(p.toasts.length, 1, 'once');
  const q = page({ answers: { 'PUT /api/favorite-work': { enabled: false, favorites: 3 }, 'POST /api/favorite-work/earlier': { count: 2, status: { enabled: true, favorites: 3, earlier: 0, waiting: 3 } }, 'POST /api/favorite-work/recheck': { count: 3, status: { enabled: true, favorites: 3, waiting: 3 } } } });
  q.actions.init(); assert.equal(q.timers.length, 2, 'the bar and the colouring are looked at now and then'); assert.deepEqual(q.timers.map(item => item[1]), [2000, 5000]);
  q.$('favorite-work-enabled').checked = false; q.$('favorite-work-enabled').fire('change', { target: q.$('favorite-work-enabled') }); await settle(); assert.deepEqual(q.requests.find(item => item[0] === 'PUT'), ['PUT', '/api/favorite-work', { enabled: false }]); assert.match(q.$('favorite-work-status').textContent, /^Switched off/);
  q.$('favorite-work-earlier').fire('click'); await settle(); assert.equal(q.toasts.at(-1), '2 earlier favorites are colored too, when black and white.'); q.$('favorite-work-recheck').fire('click'); await settle(); assert.equal(q.toasts.at(-1), 'Looking at 3 favorite books again, in the background.');
  const off = page({ local: false }); off.actions.init(); assert.equal(off.timers.length, 0, 'a browser on another computer does nothing here');
});

test('wired: the markup of the bar (third, after the cover bar, Cancel last), the Settings block, the items in the two card menus, the module started once outside the worker window, the rail keeps clear of three bars, the rules of the stack', () => {
  assert.ok(html.indexOf('id="metadata-progress-panel"') < html.indexOf('id="cover-progress-panel"') && html.indexOf('id="cover-progress-panel"') < html.indexOf('id="download-progress-panel"'), 'the order of the three panels is what the stack rules count on');
  assert.ok(html.includes('<button class="cover-progress-log progress-cancel" id="download-cancel" type="button" title="Cancel Downloading Books: the books already downloaded are kept" aria-label="Cancel Downloading Books">Cancel</button></div>'), 'Cancel is the last of the panel');
  assert.ok(html.includes('id="favorite-work-enabled"') && html.includes('id="favorite-work-status" role="status"') && html.includes('id="favorite-work-earlier"') && html.includes('id="favorite-work-recheck"'));
  assert.ok(src.includes("import { createBulkActions, hostBooksOf, colourableHostBooksOf } from './bulk-actions.js';") && src.includes("bulkActions.menuItems(menu,()=>booksNowOf(collection.books),more);") && src.includes("bulkActions.menuItems(menu,()=>collectionBooks(state.books,collection),more);"));
  assert.ok(src.indexOf("bulkActions.menuItems(menu,()=>booksNowOf(collection.books),more);") < src.indexOf("addOption('Split Apart Collection'") && src.indexOf("const orientation=addOption(") < src.indexOf("bulkActions.menuItems(menu,()=>booksNowOf(collection.books),more);"), 'in the series card: after the orientation item, before Split apart');
  assert.ok(src.includes("const bulkActions=createBulkActions({document,$,state,request,toast,isLocalApp,isColourable,hasDownload:()=>Boolean(window.leaf?.downloadHostBook),localCopies:deleteLocalCopiesBridge(),loadState:()=>loadState(),closeBookMenus});\nif(!workerMode)bulkActions.init();"));
  assert.ok(src.includes("covered:coveredByBars(),count});") && src.includes("function coveredByBars(){") && src.includes("for(const id of ['metadata-progress-panel','download-progress-panel'])if($(id))barObserver.observe($(id));"));
  const css = read('../src/renderer/style.css');
  assert.match(css, /#cover-progress-panel:not\(\[hidden\]\)~#download-progress-panel:not\(\[hidden\]\)\{bottom:58px\}/); assert.match(css, /#metadata-progress-panel:not\(\[hidden\]\)~#cover-progress-panel:not\(\[hidden\]\)~#download-progress-panel:not\(\[hidden\]\)\{bottom:116px\}/); assert.match(css, /body:has\(#download-progress-panel:not\(\[hidden\]\)\) \.main\{padding-bottom:166px\}/);
  assert.ok(main.includes("web.get('/api/host-downloads'") && main.includes("web.post('/api/host-downloads/cancel'") && main.includes("web.post('/api/books/colorize-book'"));
});
