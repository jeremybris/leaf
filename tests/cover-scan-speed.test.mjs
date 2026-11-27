// Run with: node --test
// What made the cover scan of a library of two thousand books slow, and stay slow when the window was out of sight:
//  - the window's one thread painted, encoded and listed every cover (and a PDF page is a lot to paint),
//  - every cover that came in rewrote the whole library file and walked every card in the window,
//  - a hidden window is given no animation frames, and pdf.js waited for one between two slices of a page,
// The real code is cut out of src.js, covers.js and main.cjs and run on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
const covers = fs.readFileSync(new URL('../src/renderer/covers.js', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');

// ---- a fake clock
function makeClock() {
  const clock = { now: 0, timers: [], next: 1 };
  clock.setTimeout = (fn, ms = 0) => { const timer = { id: clock.next++, fn, at: clock.now + ms, live: true }; clock.timers.push(timer); return timer.id; };
  clock.clearTimeout = id => { const timer = clock.timers.find(item => item.id === id); if (timer) timer.live = false; };
  clock.advance = ms => { const until = clock.now + ms; for (;;) { const due = clock.timers.filter(timer => timer.live && timer.at <= until).sort((a, b) => a.at - b.at)[0]; if (!due) break; clock.now = Math.max(clock.now, due.at); due.live = false; due.fn(); } clock.now = until; };
  return clock;
}

// ---- the cards of the window: one pass for all the covers of a short while
const refreshStart = src.indexOf('function updateGeneratedCovers(books){'), refreshEnd = src.indexOf('// Archives and EPUBs of 64 MiB or more are covered two at a time');
assert.ok(refreshStart > 0 && refreshEnd > refreshStart, 'the card refresh is in src.js, before the cover gate');
function makeWindow({ cards = [], folders = [], collections = [], booksByFolder = {}, collectionBooks = {} } = {}) {
  const clock = makeClock(), log = { progress: 0, setCover: [], replaced: [], queries: [] };
  const element = () => { const el = { cleared: 0, removed: [], replaceChildren() { el.cleared++; }, querySelectorAll() { el.cleared++; return []; }, classList: { remove: name => el.removed.push(name) } }; return el; };
  const bookCards = cards.map(id => ({ dataset: { id }, cover: element(), querySelector(selector) { return selector === '.book-cover' ? this.cover : null; } }));
  const folderCards = folders.map(folder => ({ dataset: { folder: folder.name }, custom: !!folder.custom, cover: element(), querySelector(selector) { return selector === '.folder-custom-cover' ? (this.custom ? {} : null) : selector === '.folder-card-cover' ? this.cover : null; } }));
  const collectionCards = collections.map(name => ({ dataset: { collection: name }, replaceWith(card) { log.replaced.push({ name, card }); } }));
  const document = { querySelectorAll(selector) { log.queries.push(selector); return selector === '.book-card[data-id]' ? bookCards : selector === '.folder-card[data-folder]' ? folderCards : selector === '.user-collection-card[data-collection]' ? collectionCards : []; } };
  const stand = {
    document, setCover: (cover, book, eager) => log.setCover.push({ cover, id: book.id, eager }), booksInside: folder => booksByFolder[folder] || [], state: { userCollections: collections.map(name => ({ name })) },
    findCollection: (list, name) => list.find(item => item.name === name), collectionHas: (collection, id) => (collectionBooks[collection.name] || []).includes(id), makeUserCollectionCard: collection => ({ rebuilt: collection.name }),
    updateCoverProgress: () => { log.progress++; }, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
  };
  const names = Object.keys(stand);
  const api = new Function(...names, src.slice(refreshStart, refreshEnd) + '\nreturn { updateGeneratedCovers, queueCoverRefresh, flushCoverRefresh, waiting: () => coverRefreshWaiting.size, timer: () => coverRefreshTimer };')(...names.map(name => stand[name]));
  return { ...api, clock, log, bookCards, folderCards, collectionCards };
}
const book = id => ({ id, title: 't' + id });

test('three hundred covers that come in within 100 ms are put on the cards in ONE pass, 150 ms after the first: one progress refresh, each card updated once, never one pass per cover', () => {
  const ids = Array.from({ length: 100 }, (_, index) => 'b' + index);
  const w = makeWindow({ cards: [...ids, 'untouched'] });
  for (let round = 0; round < 3; round++) for (const id of ids) { w.queueCoverRefresh(book(id)); w.clock.advance(0.3); }
  assert.equal(w.log.progress, 0, 'nothing yet'); assert.equal(w.log.queries.length, 0, 'no card was looked at while covers were still coming in');
  w.clock.advance(59); assert.equal(w.log.progress, 0, 'still waiting at 149 ms');
  w.clock.advance(2);
  assert.equal(w.log.progress, 1, 'one progress refresh'); assert.equal(w.log.queries.filter(selector => selector === '.book-card[data-id]').length, 1, 'one pass over the book cards');
  assert.equal(w.log.setCover.length, 100, 'one cover for each of the hundred books, though each was queued three times'); assert.ok(w.log.setCover.every(item => item.eager === true));
  for (const card of w.bookCards.slice(0, 100)) { assert.equal(card.cover.cleared, 1); assert.deepEqual(card.cover.removed, ['has-cover']); }
  assert.equal(w.bookCards[100].cover.cleared, 0, 'a card whose book had no new cover is left alone');
  assert.equal(w.waiting(), 0); assert.equal(w.timer(), 0);
});

test('after a pass the next cover starts a new wait (the pass does not leave the queue stuck)', () => {
  const w = makeWindow({ cards: ['a', 'b'] });
  w.queueCoverRefresh(book('a')); w.clock.advance(200); assert.equal(w.log.progress, 1);
  w.queueCoverRefresh(book('b')); assert.notEqual(w.timer(), 0, 'a new timer'); w.clock.advance(200); assert.equal(w.log.progress, 2); assert.deepEqual(w.log.setCover.map(item => item.id), ['a', 'b']);
});

test('a book that failed (no cover) only brings the progress count up to date; the sweep ends with a pass of its own so the bar and the cards are final', () => {
  const w = makeWindow({ cards: ['a'] });
  w.queueCoverRefresh(); assert.equal(w.waiting(), 0); w.clock.advance(150); assert.equal(w.log.progress, 1); assert.equal(w.log.queries.length, 0, 'no cards looked at: nothing came in');
  w.queueCoverRefresh(book('a')); w.flushCoverRefresh(); assert.equal(w.log.progress, 2, 'flushed at once'); assert.equal(w.log.setCover.length, 1); w.clock.advance(1000); assert.equal(w.log.progress, 2, 'and the timer that was waiting did not run it a second time');
  w.flushCoverRefresh(); assert.equal(w.log.progress, 3, 'flushing with nothing queued is harmless');
});

test('a folder card shows the first book of its folder: it changes only when THAT book got a cover, and a folder with a cover of its own is never touched', () => {
  const w = makeWindow({ folders: [{ name: 'Manga' }, { name: 'Comics' }, { name: 'Mine', custom: true }], booksByFolder: { Manga: [book('m1'), book('m2')], Comics: [book('c1')], Mine: [book('x1')] } });
  w.updateGeneratedCovers([book('m1'), book('x1'), book('m2')]);
  assert.deepEqual(w.log.setCover.map(item => item.id), ['m1'], 'Manga shows m1; m2 is second; Comics has no new cover; Mine has a picture of its own');
  assert.equal(w.folderCards[0].cover.cleared, 1); assert.equal(w.folderCards[1].cover.cleared, 0); assert.equal(w.folderCards[2].cover.cleared, 0);
});

test('a collection card is rebuilt once when any of its books got a cover, and not otherwise (it is a poster of the covers of its books)', () => {
  const w = makeWindow({ collections: ['Space', 'Cooking'], collectionBooks: { Space: ['s1', 's2', 's3'], Cooking: ['k1'] } });
  w.updateGeneratedCovers([book('s1'), book('s2'), book('z')]);
  assert.deepEqual(w.log.replaced.map(item => item.name), ['Space'], 'once, though two of its books are in the batch'); assert.deepEqual(w.log.replaced[0].card, { rebuilt: 'Space' });
  const none = makeWindow({ collections: ['Space'], collectionBooks: { Space: ['s1'] } }); none.updateGeneratedCovers([]); assert.equal(none.log.queries.length, 0, 'an empty batch looks at nothing');
});

test('wired into the sweep: a cover that is saved is queued for the cards, a book that fails is queued for the count, and the sweep ends with a pass of its own before its summary; nothing is painted card by card', () => {
  const sweep = src.slice(src.indexOf('async function coverSweep(){'), src.indexOf('function logCoverEvent('));
  assert.ok(sweep.includes("logCoverEvent(book,'completed',Date.now()-started,stalled?'Finished after the stall threshold.':'');queueCoverRefresh(updated);}"));
  assert.ok(sweep.includes("logCoverEvent(book,'failed',Date.now()-started,reason);queueCoverRefresh();}finally{release();}"));
  assert.ok(sweep.includes('flushCoverRefresh();const activeIds=new Set('), 'a final pass before the summary is written');
  assert.ok(!/updateGeneratedCover\(|updateCoverProgress\(/.test(sweep), 'no per-cover walk over the cards or the whole library from the sweep');
  assert.ok(!/function updateGeneratedCover\(/.test(src), 'the one-book version is gone');
});

// ---- the two lanes of the sweep
const lanesStart = src.indexOf('function coverLanes(pending,cpuCount){'), lanesEnd = src.indexOf('async function coverSweep(){');
assert.ok(lanesStart > 0 && lanesEnd > lanesStart, 'the lanes are in src.js, before the sweep');
const poolText = fs.readFileSync(new URL('../src/renderer/pdf-cover-pool.js', import.meta.url), 'utf8');
const threadCountLine = poolText.split('\n').find(line => line.startsWith('export const coverThreadCount')).replace('export ', '');
function makeLanes(pending, cpuCount = 16, attempted = []) {
  const coverAttempts = new Set(attempted);
  const api = new Function('coverAttempts', threadCountLine + '\n' + src.slice(lanesStart, lanesEnd) + '\nreturn { coverLanes, coverThreadCount };')(coverAttempts);
  return { ...api.coverLanes(pending, cpuCount), coverAttempts, coverThreadCount: api.coverThreadCount };
}
const bookOf = (id, format, extra = {}) => ({ id, format, ...extra });
test('two lanes: a PDF worker is given PDFs and the other workers everything else, each kind in the order it came (the books on the screen are first in it)', () => {
  const pending = [bookOf('c1', 'CBZ'), bookOf('p1', 'PDF'), bookOf('r1', 'cbr'), bookOf('p2', 'pdf'), bookOf('e1', 'EPUB'), bookOf('p3', 'PDF'), bookOf('j1', 'JPG')];
  const lanes = makeLanes(pending);
  assert.deepEqual([lanes.take('pdf'), lanes.take('pdf'), lanes.take('pdf')].map(book => book.id), ['p1', 'p2', 'p3'], 'a PDF worker gets the PDFs, in order (the format in any case)');
  assert.deepEqual([lanes.take('other'), lanes.take('other'), lanes.take('other'), lanes.take('other')].map(book => book.id), ['c1', 'r1', 'e1', 'j1']);
  assert.equal(lanes.take('pdf'), null); assert.equal(lanes.take('other'), null);
});
test('a worker for the other books takes a PDF when nothing else is left; a PDF worker never takes a comic (the window side keeps to one book per core)', () => {
  const lanes = makeLanes([bookOf('p1', 'PDF'), bookOf('c1', 'CBZ'), bookOf('c2', 'CBR'), bookOf('p2', 'PDF')]);
  assert.equal(lanes.take('pdf').id, 'p1'); assert.equal(lanes.take('pdf').id, 'p2'); assert.equal(lanes.take('pdf'), null, 'no PDF left: the PDF worker stops, it does not take the comics');
  assert.equal(lanes.take('other').id, 'c1'); assert.equal(lanes.take('other').id, 'c2'); assert.equal(lanes.take('other'), null);
  const onlyPdfs = makeLanes([bookOf('p1', 'PDF'), bookOf('p2', 'PDF')]); assert.equal(onlyPdfs.take('other').id, 'p1', 'an other-kind worker takes a PDF when there is nothing else'); assert.equal(onlyPdfs.take('other').id, 'p2'); assert.equal(onlyPdfs.take('other'), null);
  const mixed = makeLanes([bookOf('c1', 'CBZ'), bookOf('p1', 'PDF'), bookOf('c2', 'CBZ')]); assert.equal(mixed.take('other').id, 'c1'); assert.equal(mixed.take('other').id, 'c2'); assert.equal(mixed.take('other').id, 'p1', 'the other books first, then the PDFs'); assert.equal(mixed.take('other'), null);
});
test('every book is handed out exactly once however the workers ask, and a book that has a cover by now or was tried is skipped', () => {
  const pending = Array.from({ length: 60 }, (_, index) => bookOf('b' + index, index % 3 === 0 ? 'PDF' : index % 3 === 1 ? 'CBZ' : 'CBR'));
  pending[5].coverGenerated = true; const lanes = makeLanes(pending, 16, ['b7', 'b30']);
  const seen = []; let lane = 0; for (;;) { const book = lanes.take(['pdf', 'other', 'other', 'pdf'][lane++ % 4]); if (!book) { const rest = lanes.take('other'); if (!rest) break; seen.push(rest.id); continue; } seen.push(book.id); }
  assert.equal(new Set(seen).size, seen.length, 'no book twice'); assert.equal(seen.length, 57, 'all but the one with a cover and the two already tried');
  assert.ok(!seen.includes('b5') && !seen.includes('b7') && !seen.includes('b30'));
});
test('how many workers: PDF workers as many as the cover threads and two to keep them fed (never more than there are PDFs); the others one per core, never more than there are books', () => {
  const many = Array.from({ length: 60 }, (_, index) => bookOf('p' + index, 'PDF')).concat(Array.from({ length: 90 }, (_, index) => bookOf('c' + index, 'CBZ')));
  const lanes = makeLanes(many, 16); assert.equal(lanes.workers.filter(lane => lane === 'pdf').length, 10, '8 threads + 2'); assert.equal(lanes.workers.filter(lane => lane === 'other').length, 16);
  const small = makeLanes([bookOf('p1', 'PDF'), bookOf('p2', 'PDF'), bookOf('p3', 'PDF'), bookOf('c1', 'CBZ')], 16); assert.equal(small.workers.filter(lane => lane === 'pdf').length, 3); assert.equal(small.workers.filter(lane => lane === 'other').length, 1);
  assert.deepEqual(makeLanes(many.filter(book => book.format !== 'PDF'), 16).workers, Array(16).fill('other')); assert.deepEqual(makeLanes(many.filter(book => book.format === 'PDF'), 16).workers, Array(10).fill('pdf'));
  const four = makeLanes(many, 4); assert.equal(four.workers.filter(lane => lane === 'pdf').length, 4, '2 threads + 2 on a 4-core computer'); assert.equal(four.workers.filter(lane => lane === 'other').length, 4);
  assert.deepEqual(makeLanes([], 16).workers, []);
});
test('wired into the sweep: the workers are the lanes\' workers, each takes its next book from the lanes, and the book is marked as tried before anything else is done with it', () => {
  const sweep = src.slice(src.indexOf('async function coverSweep(){'), src.indexOf('function logCoverEvent('));
  assert.ok(sweep.includes("const {take,workers}=coverLanes(pending,Math.max(1,Number(navigator.hardwareConcurrency)||4));"));
  assert.ok(sweep.includes("await Promise.all(workers.map(async lane=>{for(;;){if(coverStop.stopping)break;const book=take(lane);if(!book)break;coverAttempts.add(book.id);"));
  assert.ok(!/cursor/.test(sweep), 'one list of books and one cursor is gone');
  assert.match(src, /import \{ coverThreadCount \} from '\.\/pdf-cover-pool\.js';/);
});

// ---- covers.js: where the picture is painted and encoded
test('every cover is painted on a canvas the CPU keeps (willReadFrequently): reading a graphics-card canvas back held the window for 15 ms per cover', () => {
  assert.match(covers, /function coverCanvas\(width,height\)\{const canvas=document\.createElement\('canvas'\);canvas\.width=width;canvas\.height=height;const context=canvas\.getContext\('2d',\{willReadFrequently:true\}\);context\.fillStyle='#fff';context\.fillRect\(0,0,width,height\);return \{canvas,context\};\}/);
  assert.equal((covers.match(/document\.createElement\('canvas'\)/g) || []).length, 1, 'there is one place a cover canvas is made');
  assert.equal((covers.match(/coverCanvas\(/g) || []).length, 3, 'the definition and its two users: the PDF in the window and the picture of a comic');
  assert.match(covers, /const coverData=canvas=>canvas\.toDataURL\('image\/jpeg',\.84\);/);
  assert.ok(!/toBlob|convertToBlob/.test(covers), 'toBlob waits for an idle moment of the window (a second each when it never has one): a cover is encoded at once');
});

test('the EPUB cover that has to be photographed still waits for two animation frames (epub.js waits for frames before that point anyway: this one cover waits for the window, and the README says so)', () => {
  assert.match(covers, /await new Promise\(resolve=>requestAnimationFrame\(\(\)=>requestAnimationFrame\(resolve\)\)\);/); assert.ok(!/setTimeout\(resolve,700\)/.test(covers));
});

// ---- main.cjs: the library file is written once a second while covers come in
const persistStart = main.indexOf('let persistTimer = null;'), persistEnd = main.indexOf('function rootFolderName(');
assert.ok(persistStart > 0 && persistEnd > persistStart, 'persist is in main.cjs');
function makePersist({ failFirstWrite = false, quitting = false } = {}) {
  const clock = makeClock(), state = { writes: 0, written: [], revision: 100, errors: [], quitting };
  const scope = { profiles: [], homeProfile: 'leaf', profileStore: {}, copyOwners: {}, removedProfiles: [], swapDepth: 0, persistLater: null, libraryPath: '', libraryPaths: [], libraryNames: {}, libraryDefaultLayouts: {}, defaultReadingLayout: '', defaultMangaLayout: '', defaultLayout: { DEFAULT_LAYOUT: 'single-fit', LAYOUT_REVISION: 1 }, addedFiles: [], deletedLibraryCaches: [], folderNames: {}, folderCovers: {}, favoriteCollections: {}, splitCollections: [], userCollections: [], duplicates: [], filterCache: null, hostConn: { persisted: () => null }, remoteFavorites: new Set(), catalog: [{ id: 'one' }], excludedBookIds: new Set(), networkEnabled: false, networkLocalOnly: false, networkPin: '', networkLegacyPin: '', serverPort: 1, voiceSettings: {}, metadataSettings: {}, startOnLogin: false, looseBooks: new Map(), lastReading: null, minimizeToTray: false, useGpu: true, autoColorize: true, statePath: 'library.json', fs: { writeFileSync() { state.writes++; if (failFirstWrite && state.writes === 1) throw new Error('disk full'); } }, console: { error: (...args) => state.errors.push(args.join(' ')) }, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, quitting };
  const names = Object.keys(scope);
  const api = new Function(...names, 'let libraryRevision = 100;\n' + main.slice(persistStart, persistEnd) + '\nreturn { persist, persistSoon, revision: () => libraryRevision, pending: () => persistTimer !== null };')(...names.map(name => scope[name]));
  return { ...api, clock, state };
}
test('while covers come in the library file is written once a second at most: five hundred covers are one write, a second after the first', () => {
  const p = makePersist();
  for (let i = 0; i < 500; i++) { p.persistSoon(); p.clock.advance(1); }   // 500 ms
  assert.equal(p.state.writes, 0, 'no write yet'); assert.equal(p.revision(), 600, 'but every cover counts as a change of the library at once (a computer connected to this one asks for the number)');
  p.clock.advance(499); assert.equal(p.state.writes, 0, 'not at 999 ms'); p.clock.advance(1); assert.equal(p.state.writes, 1, 'one write at the second'); assert.equal(p.pending(), false);
  p.clock.advance(5000); assert.equal(p.state.writes, 1, 'and none after');
  assert.equal(p.revision(), 600, 'the write itself is not another change');
});
test('any other save writes the whole library at once and takes the waiting write with it (it holds the same covers); a save that is not a change of the library does not move the number', () => {
  const p = makePersist(); p.persistSoon(); p.persistSoon(); assert.equal(p.pending(), true);
  p.persist(); assert.equal(p.state.writes, 1); assert.equal(p.pending(), false); assert.equal(p.revision(), 103);
  p.clock.advance(5000); assert.equal(p.state.writes, 1, 'the waiting write does not run a second time');
  p.persist(false); assert.equal(p.state.writes, 2); assert.equal(p.revision(), 103);
});
test('a cover that comes in after a write starts a new wait; a write that fails is reported and does not stop the next', () => {
  const p = makePersist({ failFirstWrite: true });
  p.persistSoon(); p.clock.advance(1000); assert.equal(p.state.writes, 1); assert.equal(p.state.errors.length, 1); assert.match(p.state.errors[0], /Could not save the library: disk full/); assert.equal(p.pending(), false, 'not stuck');
  p.persistSoon(); assert.equal(p.pending(), true); p.clock.advance(1000); assert.equal(p.state.writes, 2);
});
test('a cover that arrives while Leaf is closing is written at once (the closing write has been made, nothing would write this one)', () => {
  const p = makePersist({ quitting: true }); p.persistSoon(); assert.equal(p.state.writes, 1, 'written at once'); assert.equal(p.pending(), false, 'and nothing left waiting'); assert.equal(p.revision(), 101);
  const failing = makePersist({ quitting: true, failFirstWrite: true }); failing.persistSoon(); assert.equal(failing.state.errors.length, 1, 'a failed write is reported, not thrown into the cover route');
});
test('wired in: a cover the cover scan made waits for the write (a picture the person chose is saved at once); closing the program writes what is waiting', () => {
  assert.ok(main.includes("if (req.body?.custom === true) { metadataChanged(b); persist(); } else persistSoon(); res.json(b);"));
  const flush = "app.on('before-quit', () => { if (persistTimer) { try { persist(false); } catch {} } });";
  assert.ok(main.includes(flush) && main.indexOf(flush) < main.indexOf("app.on('before-quit', () => { quitting = true;"), 'a listener of its own, ahead of the one that shuts everything down (so nothing there can stop it)');
  assert.match(main, /function persist\(bump = true\) \{ if \(swapDepth\) \{ persistLater = persistLater \|\| \{ bump: false \}; if \(bump\) persistLater\.bump = true; return; \} if \(persistTimer\) \{ clearTimeout\(persistTimer\); persistTimer = null; \} if \(bump\) libraryRevision\+\+; fs\.writeFileSync\(statePath,/);
  assert.match(main, /function persistSoon\(delay = 1000\) \{ libraryRevision\+\+; if \(quitting\) \{ try \{ persist\(false\); \} catch \(error\) \{ console\.error\('Could not save the library:', error\.message\); \} return; \} if \(persistTimer\) return; persistTimer = setTimeout\(\(\) => \{ persistTimer = null; try \{ persist\(false\); \} catch \(error\) \{ console\.error\('Could not save the library:', error\.message\); \} \}, delay\); \}/);
  assert.ok(main.includes("win.on('session-end', () => { if (persistTimer) { try { persist(false); } catch {} } });"), 'Windows shutting down and logoff send session-end, not before-quit');
  const put = main.slice(main.indexOf("web.put('/api/book/:id/cover'"), main.indexOf("web.delete('/api/book/:id/cover'"));
  assert.equal((put.match(/persist\(\)/g) || []).length, 1); assert.equal((put.match(/persistSoon\(\)/g) || []).length, 1);
  assert.ok(!/persist\(\); res\.json\(b\);/.test(put.replace('if (req.body?.custom === true) { metadataChanged(b); persist(); } else persistSoon(); res.json(b);', '')), 'no other save in the cover route');
});

// ---- the README
test('the README says how the cover scan works: threads for PDFs and what stays with the window, no animation frames, the cards in one pass, the library file once a second, six requests at a time', () => {
  const readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');
  assert.match(readme, /### The cover scan/);
  assert.match(readme, /The first page of a PDF is painted on threads of their own \(src\/renderer\/pdf-cover-pool\.js, pdf-cover-worker\.js\): two at least and eight at most, two cores' worth of the computer always left over/);
  assert.match(readme, /a PDF of 1 GiB or more, a page that asks for an SVG filter \(a soft mask, a transfer function/);
  assert.match(readme, /sixteen books STALLED for 45 seconds and then all of them done within the same second/); assert.match(readme, /The window paints a PDF cover as for printing, which leaves out form fields and the layers that are hidden when printed/);
  assert.match(readme, /When no PDF has been asked for in 30 seconds all the threads are let go/);
  assert.match(readme, /put on the cards in one pass every 150 ms/); assert.match(readme, /the library file is written once a second at most while covers come in/);
  assert.match(readme, /at most six requests out at a time/);
  assert.match(readme, /The scan goes on while the Leaf window is minimized, covered by other windows or put away in the tray; the one exception is an EPUB that has no cover picture/);
  assert.match(readme, /Two kinds of book are worked on at the same time: the PDFs, on the cover threads \(below\), and everything else/); assert.match(readme, /A worker for PDFs makes only PDFs; a worker for the other books takes a PDF when there is nothing else left/);
  assert.match(readme, /counting pages, waits until the window is shown again; the cover scan goes on, except for an EPUB whose first page has to be photographed/);
});
