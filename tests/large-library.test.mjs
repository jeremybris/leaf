// Run with: node --test
// A library of thousands of books (1.8.78): the list of covers is laid out with stand-ins and only the cards near the window are built (lazy-cards.js, run for real against a fake page that has a height for every element);
// a few of the functions of src.js and main.cjs that make it fast are cut out of their text and run against stand-ins, and the places they are wired in are pinned.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCardWindow, firstShownIndex, WINDOW_THRESHOLD } from '../src/renderer/lazy-cards.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), css = read('../src/renderer/style.css');
function functionSource(text, name) {
  const start = text.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in the source');
  let depth = 0, i = text.indexOf('{', start), quote = null;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}

// ---------------------------------------------------------------------------------------------------- a page with heights: one column, elements one under the other
function page({ innerHeight = 800, scrollY = 0 } = {}) {
  const env = { scrollY, innerHeight, builds: 0, scrolls: [], frames: [], listeners: {} };
  class El {
    constructor(height) { this.height = height; this.parent = null; this.style = {}; this.classes = new Set(); this.kids = []; this.focus = false; }
    get isConnected() { return !!this.parent && this.parent.connected; }
    getClientRects() { return this.isConnected ? [{}] : []; }
    size() { return this.style.height ? parseFloat(this.style.height) : this.height; }
    getBoundingClientRect() { let y = 0; for (const sibling of this.parent.kids) { if (sibling === this) break; y += sibling.size(); } return { top: y - env.scrollY, bottom: y + this.size() - env.scrollY, height: this.size() }; }
    replaceWith(other) { const at = this.parent.kids.indexOf(this); this.parent.kids[at] = other; other.parent = this.parent; this.parent = null; }
    get classList() { return { contains: name => this.classes.has(name) }; }
    contains(other) { return other === this; }
  }
  const grid = new El(0); grid.connected = true;
  const doc = { createDocumentFragment: () => ({ kids: [], appendChild(el) { this.kids.push(el); } }), activeElement: null };
  grid.appendChild = fragment => { for (const el of fragment.kids) { el.parent = grid; grid.kids.push(el); } };
  grid.append = (...els) => { for (const el of els) { el.parent = grid; grid.kids.push(el); } };
  const view = { get innerHeight() { return env.innerHeight; }, requestAnimationFrame: fn => { env.frames.push(fn); return env.frames.length; }, cancelAnimationFrame() {}, addEventListener(name, fn) { env.listeners[name] = fn; }, scrollBy(options) { env.scrolls.push(options.top); env.scrollY += options.top; } };
  const stubHeight = 300, cardHeight = 280;
  const batch = { make: item => { env.builds++; const card = new El(cardHeight); card.item = item; card.built = true; return card; }, stub: item => { const stub = new El(stubHeight); stub.item = item; return stub; }, release() {} };
  const windowOf = options => createCardWindow({ doc, view, ...options });
  const frame = () => { const run = env.frames.splice(0); run.forEach(fn => fn()); };
  const scrollTo = y => { env.scrollY = y; env.listeners.scroll(); frame(); };
  const built = () => grid.kids.filter(el => el.built), at = index => grid.kids[index];
  return { env, grid, doc, view, batch, windowOf, frame, scrollTo, built, at, El };
}
const items = n => Array.from({ length: n }, (_, i) => ({ id: 'b' + i }));

test('a list of 400 cards or fewer is built whole, as it always was; one more and it is laid out with stand-ins', () => {
  assert.equal(WINDOW_THRESHOLD, 400);
  const p = page(), w = p.windowOf();
  assert.equal(w.begin(400), false); w.append(p.grid, items(400), p.batch); w.finish();
  assert.equal(p.grid.kids.length, 400); assert.equal(p.built().length, 400, 'every card is built'); assert.equal(p.env.listeners.scroll !== undefined, true);
  const q = page(), v = q.windowOf();
  assert.equal(v.begin(401), true); v.append(q.grid, items(401), q.batch);
  assert.equal(q.grid.kids.length, 401); assert.equal(q.built().length, 0, 'before the list is on show nothing is built'); v.finish();
  assert.ok(q.built().length > 0 && q.built().length < 20, 'only the cards in and near the window are built: ' + q.built().length);
});

test('only the cards within 1.5 windows of the window are built; scrolling far builds the new place and sends the old cards back to stand-ins of the height they had', () => {
  const p = page(), w = p.windowOf(); w.begin(5000); w.append(p.grid, items(5000), p.batch); w.finish();
  const first = p.built().length; assert.equal(first, 7, 'the 7 cards from the top to 1.5 windows below (800 + 1200 = 2000 px of 300 px stand-ins)');
  assert.equal(p.at(0).built, true); assert.equal(p.at(7).built, undefined, 'the stand-ins after them are not built');
  p.scrollTo(100000);
  const nowBuilt = p.built().map(el => p.grid.kids.indexOf(el)); assert.ok(nowBuilt.length >= 6 && nowBuilt.length < 40, 'cards around the new place: ' + nowBuilt.length);
  assert.ok(nowBuilt.every(index => index > 300), 'the old cards are gone: ' + nowBuilt.slice(0, 3));
  assert.equal(p.at(0).built, undefined, 'the first card is a stand-in again'); assert.equal(p.at(0).style.height, '280px', 'of the height the card had (not the guess), so nothing below it moves');
  assert.equal(p.grid.kids.length, 5000, 'the list is as long as it was');
  const inWindow = p.grid.kids.filter(el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < 800; });
  assert.ok(inWindow.length > 0 && inWindow.every(el => el.built), 'what is in the window is built');
});

test('a wheel that turns very fast does not make one frame build every card: the builds stop after a few milliseconds, the cards in the window come first, and the rest follow in the next frames', () => {
  const p = page(); let clock = 0; const slow = { ...p.batch, make: item => { clock += 4; return p.batch.make(item); } };
  const w = p.windowOf({ now: () => clock, budget: 10 }); w.begin(5000); w.append(p.grid, items(5000), slow); w.finish();
  assert.equal(p.built().length, 3, 'three cards (4 ms each) fit in the 10 ms: the three that are in the window (300 px each in 800)'); assert.deepEqual(p.built().map(el => el.item.id), ['b0', 'b1', 'b2']);
  assert.equal(p.env.frames.length, 1, 'the rest is asked for in the next frame');
  for (let guard = 0; guard < 20 && p.env.frames.length; guard++) p.frame();
  assert.ok(p.built().length >= 7 && p.built().length <= 9, 'all that are wanted (about seven: to 1.5 windows below; a built card is shorter than its stand-in, so one more comes into reach) are built after a few frames: ' + p.built().length); assert.equal(p.env.frames.length, 0, 'and nothing more is asked for');
});

test('a card that is being used (its menu is open, the keyboard is in it) is kept when the window goes far away; the others go', () => {
  const p = page(), w = p.windowOf(); w.begin(2000); w.append(p.grid, items(2000), p.batch); w.finish();
  const open = p.at(2), focused = p.at(3); open.classes.add('book-menu-open'); p.doc.activeElement = focused; focused.contains = other => other === focused;
  p.scrollTo(80000);
  assert.equal(open.built, true, 'the open menu stays'); assert.equal(p.grid.kids.includes(open), true); assert.equal(p.grid.kids.includes(focused), true, 'the focused card stays');
  assert.equal(p.at(0).built, undefined); assert.equal(p.at(1).built, undefined, 'the cards nobody uses went');
});

test('cards built above the window (scrolling up) move what is in the window: the page is moved back by as much, so the first card in the window keeps its place', () => {
  const p = page({ scrollY: 60000 }), w = p.windowOf(); w.begin(2000); w.append(p.grid, items(2000), p.batch); w.finish();
  const anchorBefore = p.grid.kids.find(el => el.getBoundingClientRect().bottom > 0);
  const top = el => el.getBoundingClientRect().top, was = top(anchorBefore);
  p.scrollTo(p.env.scrollY - 2400);   // up eight stand-ins' worth: the cards built there are 20 px shorter than the stand-ins were
  const nowAnchor = p.grid.kids.find(el => el.getBoundingClientRect().bottom > 0);
  assert.ok(p.env.scrolls.length > 0, 'the page was moved to put it right'); assert.ok(p.env.scrolls.every(by => Math.abs(by) < 400));
  assert.ok(nowAnchor, 'a card is in the window'); assert.ok(Math.abs(top(nowAnchor)) < 300, 'and it is where the scroll put it, not carried away');
});

test('a list that is drawn again (the duplicates were looked at again, a heart was given) has the layout it had: the stand-ins take the size their cards measured, so the page does not jump; a change of the window forgets those sizes', () => {
  const p = page({ scrollY: 60000 }), w = p.windowOf(), keyed = { ...p.batch, keyOf: item => item.id }; w.begin(2000); w.append(p.grid, items(2000), keyed); w.finish();
  const builtIds = p.built().map(el => el.item.id); assert.ok(builtIds.length > 0 && builtIds.length < 30);
  const again = page({ scrollY: 60000 }); again.grid.kids.length = 0;
  // the same window object draws the list again into a new grid (what render() does): the built cards are measured as the list is let go, then the new stand-ins are made
  const grid2 = new p.El(0); grid2.connected = true; grid2.appendChild = fragment => { for (const el of fragment.kids) { el.parent = grid2; grid2.kids.push(el); } };
  w.begin(2000); w.append(grid2, items(2000), keyed);
  const sizeOf = id => grid2.kids.find(el => el.item.id === id).style.height;
  assert.ok(builtIds.every(id => sizeOf(id) === '280px'), 'a card that was built (280 px, not the 300 px guess) has a stand-in of 280 px'); assert.equal(sizeOf('b0'), undefined, 'a book that was never seen has the guess');
  p.env.listeners.resize(); w.begin(2000); const grid3 = new p.El(0); grid3.connected = true; grid3.appendChild = fragment => { for (const el of fragment.kids) { el.parent = grid3; grid3.kids.push(el); } };
  w.append(grid3, items(2000), keyed); assert.ok(builtIds.every(id => grid3.kids.find(el => el.item.id === id).style.height === undefined), 'after the window changed size nothing is remembered');
  assert.ok(src.includes('keyOf:book=>book.id') && src.includes("keyOf:item=>item.poster?'u:'+item.poster.id:item.collection?'c:'+item.collection.key:item.book.id"), 'the lists of the page give each card its key');
});

test('firstShownIndex finds the first element reaching into the window by halving, in a list of thousands; and an empty list is 0', () => {
  const p = page({ scrollY: 30000 }), cards = Array.from({ length: 5000 }, () => new p.El(300)); for (const card of cards) { card.parent = p.grid; p.grid.kids.push(card); }
  let reads = 0; const spy = cards.map(card => ({ getBoundingClientRect: () => { reads++; return card.getBoundingClientRect(); } }));
  assert.equal(firstShownIndex(spy), 100, 'the card whose bottom passes 30,000 px'); assert.ok(reads < 20, 'by halving: ' + reads + ' looks, not 5000');
  assert.equal(firstShownIndex([]), 0);
});

// ---------------------------------------------------------------------------------------------------- the page
test('the page: the Home page does not draw the list of every book, the lists go through the card window, and the menu of a card is made when it is opened', () => {
  assert.ok(src.includes("import { createCardWindow, firstShownIndex } from './lazy-cards.js';"));
  assert.match(src, /if\(!homeView\)\{cardWindow\.begin\(visible\.length\);cardWindow\.append\(shelf,visible,bookCards\);\}/, 'Home draws no list of every book');
  assert.match(src, /cardWindow\.finish\(\);renderFolders\(\);/); assert.ok(src.includes('cardWindow.begin(0);'));
  for (const call of ['cardWindow.append(grid,groups.get(letter),shelfCards)', 'cardWindow.append(grid,ordered,bookCards)', 'cardWindow.append(grid,day.books,bookCards)', 'cardWindow.append(grid,copies,bookCards)']) assert.ok(src.includes(call), call);
  assert.ok(src.includes('const fillMenu=()=>{') && src.includes('if(open)fillMenu();'), 'the ⋮ menu is made when it opens');
  assert.ok(!src.includes('grid.append(...ordered.map(makeCard))') && !src.includes('visible.map(makeCard)'), 'no list of thousands is built whole');
  assert.ok(css.includes('.book-card.card-stub::before') && css.includes('aspect-ratio:.68/1'), 'the stand-in has the shape of a cover');
  assert.ok(!/overflow-anchor\s*:\s*none/.test(css), 'the browser\'s own anchoring stays on: it keeps what is in the window in place when the words of a card above change (a page count arrives); the card window corrects only what it builds');
  assert.ok(src.includes("behavior:cardWindow.isWindowed()||!motionOn()?'instant':'smooth'"), 'a jump to a letter of a long list is at once (the cards on the way are never built)');
  assert.ok(src.includes("const drawLibraryAgain=()=>{if(document.body.classList.contains('reader-open')){drawWhenReaderCloses=true;return;}render();};") && src.includes("if(drawWhenReaderCloses&&!document.body.classList.contains('reader-open')){drawWhenReaderCloses=false;render();}"), 'with a book open the library behind it waits to be drawn until the book is closed');
  for (const event of ["window.addEventListener('leaf-progress',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);updateFilterCacheForBook(e.detail);drawLibraryAgain();});", "window.addEventListener('leaf-opened',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);updateFilterCacheForBook(e.detail);drawLibraryAgain();});", "validSort(state.sort)==='time')drawLibraryAgain();});"]) assert.ok(src.includes(event), event.slice(0, 60));
});

test('newestBooks: the twenty newest of the library in one pass, the same ones as sorting everything gives (ties keep their order, books with no time are left out unless asked)', () => {
  const newestBooks = new Function(functionSource(src, 'newestBooks') + '\nreturn newestBooks;')();
  const books = Array.from({ length: 300 }, (_, i) => ({ id: i, at: (i * 7919) % 101, never: i % 5 === 0 }));
  const sorted = books.slice().sort((a, b) => b.at - a.at).slice(0, 20).map(book => book.id);
  assert.deepEqual(newestBooks(books, 20, book => book.at, true).map(book => book.id), sorted, 'with ties, as a stable sort gives');
  assert.deepEqual(newestBooks(books, 20, book => (book.never ? 0 : book.at)).map(book => book.id), books.filter(book => !book.never).sort((a, b) => b.at - a.at).slice(0, 20).map(book => book.id), 'a stamp of 0 is left out');
  assert.deepEqual(newestBooks([], 20, () => 1), []); assert.equal(newestBooks(books, 5, book => book.at).length, 5);
});

// ---------------------------------------------------------------------------------------------------- the program
test('a book by its id: found through a table that is checked, and made again when the list changed (a book added, removed or replaced); a missing book is still missing', () => {
  const make = catalog => new Function('catalog', functionSource(main, 'catalogBook') + '\nreturn catalogBook;')(catalog);
  const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' }, catalog = [a, b, c], find = make(catalog);
  assert.equal(find('b'), b); assert.equal(find('zzz'), undefined);
  catalog.push({ id: 'd' }); assert.equal(find('d'), catalog[3], 'a book added');
  catalog.splice(0, 1); assert.equal(find('a'), undefined, 'a book removed'); assert.equal(find('c'), c, 'the places moved: still right');
  catalog[1] = { id: 'x' }; assert.equal(find('x'), catalog[1], 'a book put in the place of another (same length)'); assert.equal(find('c'), undefined);
  const twins = [{ id: 't', n: 1 }, { id: 't', n: 2 }], first = make(twins)('t'); assert.equal(first.n, 1, 'two books with one id: the first, as the old search found');
  assert.ok(main.includes('function bookById(id, req) { return catalogBook(id) ||'), 'every route that finds a book goes through it');
});

test('the scan behind the window does not undo what was done while it ran: a page turned, a heart given or a cover that came is kept on the new record; a book nobody touched, and a new file, are as the scan made them', () => {
  const line = /const INTERACTIVE_KEYS = \[[^\]]*\];/.exec(main)[0];
  const make = catalog => new Function('catalog', line + '\n' + functionSource(main, 'interactiveStamp') + '\n' + functionSource(main, 'keepWhatWasDoneDuringScan') + '\nreturn { interactiveStamp, keepWhatWasDoneDuringScan };')(catalog);
  const a = { path: 'a', progress: { value: 0.1, page: 3, updatedAt: 1 }, status: 'Reading', favorite: false, lastOpenedAt: 5, pageCount: null }, b = { path: 'b', progress: { value: 0, page: 1 }, status: 'Unread' }, c = { path: 'c', coverGenerated: false, progress: { value: 0 } };
  const catalog = [a, b, c], { interactiveStamp, keepWhatWasDoneDuringScan } = make(catalog);
  const stamps = new Map(catalog.map(book => [book.path, interactiveStamp(book)]));
  const next = [{ ...a, title: 'new title' }, { ...b }, { ...c }, { path: 'd', progress: { value: 0 } }];   // (the scan's records, made from the books as they were)
  a.progress = { value: 0.6, page: 40, updatedAt: 9 }; a.status = 'Reading'; a.favorite = true; a.pageCount = 120; a.lastOpenedAt = 99; c.coverGenerated = true;   // (the person went on reading, and a cover came)
  keepWhatWasDoneDuringScan(next, stamps);
  assert.deepEqual(next[0].progress, { value: 0.6, page: 40, updatedAt: 9 }, 'the page that was turned'); assert.equal(next[0].favorite, true); assert.equal(next[0].pageCount, 120); assert.equal(next[0].lastOpenedAt, 99); assert.equal(next[0].title, 'new title', 'what the scan found out stays');
  assert.deepEqual(next[1].progress, { value: 0, page: 1 }, 'a book nobody touched is as the scan made it'); assert.equal(next[2].coverGenerated, true, 'a cover that came meanwhile is kept'); assert.equal(next[3].path, 'd', 'a new file has nothing to keep');
  assert.ok(main.includes('keepWhatWasDoneDuringScan(next, stamps);\n  markedUp.linkMarkedUpCopies(next, fileMayExist, diskCopies);') && main.includes('if (old) stamps.set(full, interactiveStamp(old));'), 'wired in the scan');
});

test('saveSoon: page counts and reading positions are written a moment later and once for all of them, a pending write is made at once on quit, and a change of the revision is still written at once', () => {
  const body = functionSource(main, 'saveSoon');
  const run = quitting => { const timers = [], writes = []; const saveSoon = new Function('persist', 'setTimeout', 'quitting', 'console', 'let persistTimer = null;\n' + body + '\nreturn saveSoon;')(() => writes.push('write'), (fn, delay) => { timers.push({ fn, delay }); return timers.length; }, quitting, console); return { saveSoon, timers, writes }; };
  const a = run(false); a.saveSoon(); a.saveSoon(); a.saveSoon(); assert.equal(a.timers.length, 1, 'three page counts, one write'); assert.equal(a.timers[0].delay, 3000); assert.equal(a.writes.length, 0, 'not at once'); a.timers[0].fn(); assert.equal(a.writes.length, 1);
  const q = run(true); q.saveSoon(); assert.equal(q.writes.length, 1, 'when the program is closing the file is written at once'); assert.equal(q.timers.length, 0);
  assert.ok(main.includes('b.pageCount = pageCount; saveSoon(); res.json(b);') && main.includes('if (readState.isRead(b.progress) !== wasRead) persist(true); else saveSoon(1500);'));
  assert.ok(main.includes("if (persistTimer) { try { persist(false); } catch {} } });"), 'a write that is waiting is made before the program goes');
  assert.ok(!/JSON\.stringify\(\{ profiles, activeProfile: homeProfile[^]*?minimizeToTray, useGpu, autoColorize \}, null, 2\)/.test(main), 'the library file is not indented any more (a fifth less to write)');
});

test('start-up: the window opens on the saved library and the folders are scanned behind it (the window is told when the scan found something different); the scan itself does not search the old list or the disk for every book', () => {
  assert.match(main, /const fingerprintBefore = catalogFingerprint\(\), startupScan = libraryPaths\.length \? scanLibrary\(\) : null;\n  if \(startupScan\) startupScan\.then\(\(\) => \{ if \(catalogFingerprint\(\) !== fingerprintBefore\) notifyLibraryChanged\(\); \}\)/, 'the scan is started, not waited for, and the window is told when it found something different');
  assert.match(main, /if \(startupScan && !catalog\.length\) await startupScan;\n  registerConvertHandlers\(\);\n  registerPdfToolsHandlers\(\);\n  await startServer\(\);/, 'only a library that was never scanned is waited for');
  assert.ok(main.includes('if (profileSpan || scanRunning) return;'), 'the check of the marked up copies waits while the scan runs');
  const scan = functionSource(main, 'scanLibraryNow');
  for (const part of ['oldByPath.get(full)', 'coverFiles.has(id + \'.jpg\')', 'await statAll(found.map(item => item.full))', 'const folder = group ? displayFolderPath(root, group.dir) : folderLabel,']) assert.ok(scan.includes(part), part);
  assert.ok(!scan.includes('catalog.find(') && !scan.includes('await fsp.stat(full)'), 'no search of the whole list, no file asked one at a time');
  const fingerprint = new Function('catalog', functionSource(main, 'catalogFingerprint') + '\nreturn catalogFingerprint;');
  const books = [{ id: 'a', bytes: 1, modified: 2, coverGenerated: false, title: 'A', author: '', folder: 'x' }, { id: 'b', bytes: 3, modified: 4, coverGenerated: true, title: 'B', author: 'c', folder: 'y' }];
  const same = fingerprint(books)(), changed = [{ ...books[0], coverGenerated: true }, books[1]], added = [...books, { id: 'c', bytes: 1, modified: 1, coverGenerated: false, title: 'C', author: '', folder: '' }];
  assert.equal(fingerprint(books.map(book => ({ ...book })))(), same, 'the same books: the same number'); assert.notEqual(fingerprint(changed)(), same, 'a cover that came: different'); assert.notEqual(fingerprint(added)(), same, 'a book added: different');
});
