// Run with: node --test
// 1.8.74: a Cancel at the right end of the progress bars at the foot of the window. The cover scan ("Finding cover images") stops taking books, finishes the covers in hand and keeps everything it made; what it had not finished is left alone until Scan library or the next
// start (nothing starts it again by itself); the covers of a shared library stop coming in the same way; the search for metadata (which has had a Cancel since 1.8.37) starts no new cover work after Cancel and the covers it did not decide are taken up again by the next search.
// The real code is cut out of src.js and run on its own, with a fake page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createCoverStop, coverBarState } from '../src/renderer/cover-stop.js';
import { withColors } from './theme-css.mjs';

const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = withColors(read('../src/renderer/style.css')), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
const tick = () => new Promise(resolve => setImmediate(resolve));
const settle = async (times = 8) => { for (let i = 0; i < times; i++) await tick(); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async (check, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (check()) return true; await sleep(10); } return false; };

// ---- cover-stop.js
const bk = (id, extra = {}) => ({ id, coverStamp: 0, addedAt: 100, ...extra });
test('the books a Cancel left alone are left alone only while they are the same books; Scan library takes them all up again, and starts the scan again if it is still stopping', () => {
  const stop = createCoverStop(); assert.equal(stop.stopping, false); assert.equal(stop.isLeft(bk('a')), false, 'nothing is left alone before a Cancel');
  stop.stop([bk('a'), bk('b')]); assert.equal(stop.stopping, true); assert.equal(stop.isLeft(bk('a')), true); assert.equal(stop.isLeft(bk('b')), true); assert.equal(stop.isLeft(bk('c')), false, 'a book that came later is not');
  assert.equal(stop.isLeft(bk('a', { coverStamp: 5 })), false, 'its cover was taken away or put back: a new book for the scan'); assert.equal(stop.isLeft(bk('a')), false, 'and it stays forgotten');
  assert.equal(stop.isLeft(bk('b', { addedAt: 200 })), false, 'a copy that was removed and downloaded again is a new book');
  stop.stop([bk('d')]); stop.forget('d'); assert.equal(stop.isLeft(bk('d')), false, 'one book put back by hand');
  assert.equal(stop.settled(), false, 'a stop that nobody interrupted does not start the scan again'); assert.equal(stop.stopping, false);
  stop.stop([bk('e')]); stop.resume(); assert.equal(stop.isLeft(bk('e')), false, 'Scan library: everything is looked at again'); assert.equal(stop.stopping, true, 'but the scan is still finishing the covers in hand'); assert.equal(stop.settled(), true, 'and starts again as soon as it has stopped'); assert.equal(stop.settled(), false, 'once');
  const idle = createCoverStop(); idle.resume(); assert.equal(idle.settled(), false, 'Scan library with no stop in the way has nothing to start again here (the caller starts the scan)');
});

test('the cover bar: what it says while the scan runs, while it is stopping, after a stop, and when it is done', () => {
  const bar = (over = {}) => coverBarState({ total: 10, completed: 4, failures: 0, left: 0, sweeping: true, stopping: false, ...over });
  assert.deepEqual(bar(), { hidden: false, label: 'Finding cover images…', log: false, cancel: 'cancel' });
  assert.deepEqual(bar({ stopping: true }), { hidden: false, label: 'Stopping the cover scan…', log: false, cancel: 'stopping' }, 'Cancel was pressed: the covers in hand finish');
  assert.deepEqual(bar({ sweeping: false, left: 6 }), { hidden: true, label: 'Cover scan stopped', log: false, cancel: 'none' }, 'stopped, every book that is not done was left alone: no bar, nothing to cancel');
  assert.deepEqual(bar({ sweeping: false, left: 5 }), { hidden: false, label: 'Finding cover images…', log: false, cancel: 'none' }, 'a book that is neither done nor left alone is still to be done');
  assert.deepEqual(bar({ sweeping: false, left: 6, failures: 2 }), { hidden: false, label: 'Cover scan stopped · 2 unavailable', log: true, cancel: 'none' }, 'books given up on keep the bar, and its View log, as they always did');
  assert.deepEqual(bar({ completed: 10, sweeping: false }), { hidden: true, label: 'Cover scan complete', log: false, cancel: 'none' });
  assert.deepEqual(bar({ completed: 10, sweeping: false, failures: 3 }), { hidden: false, label: 'Cover scan complete · 3 unavailable', log: true, cancel: 'none' });
  assert.deepEqual(bar({ completed: 10, sweeping: true }), { hidden: true, label: 'Cover scan complete', log: false, cancel: 'cancel' }, 'the last cover is in but the scan has not ended: the bar is hidden anyway');
  assert.equal(bar({ left: 6, sweeping: true }).label, 'Finding cover images…', 'while a scan runs, the books left alone do not make it "stopped"');
});

// ---- the real sweep, bar and Cancel, cut out of src.js
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + from.length); assert.ok(a > 0 && b > a, from); return src.slice(a, b); };
const barText = cut('function showHostCoverProgress(panel){', '// The cards show the covers that came in'), sweepText = cut('const WHOLE_FILE_COVER_FORMATS=', 'function logCoverEvent(');
const threadCountLine = read('../src/renderer/pdf-cover-pool.js').split('\n').find(line => line.startsWith('export const coverThreadCount')).replace('export ', '');
const MIB = 1024 * 1024;
function world({ books, cpus = 2, hostCovers = null, hostConnection = null }) {
  const w = { toasts: [], saved: [], started: [], gates: new Map(), posts: [], requests: [], elements: new Map(), intervals: 0 };
  const state = { books: books.map(item => ({ coverGenerated: false, coverStamp: 0, addedAt: 1, bytes: 1000, ...item })), hostCovers, hostConnection };
  const sets = { coverAttempts: new Set(), coverCompletedIds: new Set(), coverFailures: new Set(), coverFailureReasons: new Map() }, coverStop = createCoverStop();
  const element = id => { if (!w.elements.has(id)) w.elements.set(id, { id, hidden: false, disabled: false, textContent: '', title: '', style: {}, attrs: {}, setAttribute(name, value) { this.attrs[name] = value; }, after() {} }); return w.elements.get(id); };
  const createFirstPageCover = book => new Promise((resolve, reject) => { w.started.push(book.id); w.gates.set(book.id, { resolve: () => resolve('data:image/jpeg;base64,' + book.id), reject }); });
  const request = async (url, options) => {
    w.requests.push([url, options?.method]);
    const cover = url.match(/^\/api\/book\/([^/]+)\/cover$/); if (cover) { const updated = { ...state.books.find(item => item.id === cover[1]), coverGenerated: true }; w.saved.push(updated.id); return updated; }
    if (url === '/api/cover-log') { w.posts.push(JSON.parse(options.body)); return { ok: true }; }
    if (url === '/api/host-covers/cancel') return { ...state.hostCovers, halted: true };
    return {};
  };
  const body = 'let coverSweepPromise=null;\nconst cardsInView=()=>[];\n' + threadCountLine + '\n' + barText + '\n' + sweepText + '\nreturn { coverSweep, cancelCoverScan, updateCoverProgress, settleCoverStop, sweeping: () => coverSweepPromise };';
  const api = new Function('isLocalApp', '$', 'state', 'window', 'document', 'innerHeight', 'navigator', 'request', 'toast', 'coverAttempts', 'coverCompletedIds', 'coverFailures', 'coverFailureReasons', 'coverStop', 'coverBarState', 'createFirstPageCover', 'logCoverEvent', 'queueCoverRefresh', 'flushCoverRefresh', 'setInterval', 'console', body)(
    true, element, state, { leaf: { openCoverLog() {} } }, { querySelectorAll: () => [], createElement: () => element('created-' + w.elements.size) }, 800, { hardwareConcurrency: cpus }, request, text => w.toasts.push(text),
    sets.coverAttempts, sets.coverCompletedIds, sets.coverFailures, sets.coverFailureReasons, coverStop, coverBarState, createFirstPageCover, () => {}, () => {}, () => {}, () => { w.intervals++; return 0; }, { warn() {} });
  const finishAll = async () => { for (let guard = 0; guard < 200 && api.sweeping(); guard++) { for (const [id, gate] of [...w.gates]) { w.gates.delete(id); gate.resolve(); } await settle(3); } };
  return { ...w, state, ...sets, coverStop, api, element, finishAll };
}
const pdfs = count => Array.from({ length: count }, (_, i) => ({ id: 'p' + String(i).padStart(2, '0'), format: 'PDF', title: 'Book ' + i, filename: 'Book ' + i + '.pdf' }));
const release = (w, ids) => { for (const id of ids) { const gate = w.gates.get(id); w.gates.delete(id); gate.resolve(); } };

test('Cancel: the books in hand finish and are kept, no other is started, and the scan is not started again by the starts nobody asked for; Scan Library goes on with the rest', async () => {
  const w = world({ books: pdfs(12) });
  w.api.coverSweep(); await settle(); assert.equal(w.started.length, 4, 'four PDF workers on a two-core computer (two threads and two to keep them fed)');
  w.api.updateCoverProgress(); assert.equal(w.element('cover-cancel').hidden, false, 'the Cancel is there while the scan runs'); assert.equal(w.element('cover-cancel').disabled, false); assert.equal(w.element('cover-cancel').textContent, 'Cancel');
  await w.api.cancelCoverScan(); assert.equal(w.coverStop.stopping, true);
  assert.equal(w.element('cover-progress-label').textContent, 'Stopping the cover scan…'); assert.equal(w.element('cover-cancel').disabled, true); assert.equal(w.element('cover-cancel').textContent, 'Stopping…');
  await w.api.cancelCoverScan(); assert.equal(w.toasts.length, 0, 'a second click while it stops changes nothing');
  const inHand = [...w.started]; release(w, inHand); await w.api.sweeping(); await settle();
  assert.deepEqual(w.saved.sort(), inHand.sort(), 'the covers in hand were made and saved'); assert.equal(w.started.length, 4, 'and no other book was started'); assert.equal(w.coverAttempts.size, 4);
  assert.equal(w.coverStop.stopping, false); assert.equal(w.api.sweeping(), null);
  assert.equal(w.toasts.length, 1); assert.match(w.toasts[0], /Cover scan stopped: the covers made so far are kept\. Scan Library goes on with the other 8 books\./);
  assert.equal(w.element('cover-progress-panel').hidden, true, 'the bar is gone: every book that is not done was left alone'); assert.equal(w.element('cover-cancel').hidden, true);
  const summary = w.posts.find(post => post.event === 'summary'); assert.ok(summary, 'the log is told'); assert.equal(summary.left, 8, 'how many books were not scanned'); assert.equal(summary.scanned, 4);
  // the starts nobody asked for: the library read again while a search for metadata runs, a change the library reports, a window loaded again
  for (let i = 0; i < 3; i++) { w.api.coverSweep(); await settle(); } assert.equal(w.started.length, 4, 'nothing starts the scan again by itself'); assert.equal(w.toasts.length, 1, 'and a sweep that does nothing toasts nothing (only a stopped scan says it was stopped)');
  w.state.books = w.state.books.concat([{ id: 'new1', format: 'PDF', coverGenerated: false, coverStamp: 0, addedAt: 9, bytes: 1000 }]); w.api.coverSweep(); await settle(); assert.deepEqual(w.started.slice(4), ['new1'], 'but a book that is new meanwhile gets its cover');
  await w.finishAll(); assert.equal(w.started.length, 5);
  // Scan library
  w.coverStop.resume(); w.api.coverSweep(); await settle(); assert.equal(w.started.length, 9, 'the eight that were left are taken up: four at a time'); await w.finishAll(); assert.equal(w.started.length, 13, 'every book once (12 and the one that came later)'); assert.equal(new Set(w.started).size, w.started.length, 'no book twice');
  assert.equal(w.element('cover-progress-panel').hidden, true, 'and the library is done');
});

test('Cancel while big archives wait for their place: the ones waiting are not started when their turn comes, and are given back to the scan', async () => {
  const big = Array.from({ length: 5 }, (_, i) => ({ id: 'z' + i, format: 'CBZ', bytes: 100 * MIB, title: 'Z' + i, filename: 'z' + i + '.cbz' }));
  const w = world({ books: big, cpus: 4 });
  w.api.coverSweep(); await settle(); assert.equal(w.started.length, 2, 'two big archives at a time; two more wait for a place');
  await w.api.cancelCoverScan(); release(w, [...w.started]); await w.api.sweeping(); await settle();
  assert.equal(w.started.length, 2, 'the two that waited were not started'); assert.equal(w.coverAttempts.size, 2, 'and are not marked as tried, so the next scan takes them');
  assert.match(w.toasts.at(-1), /the other 3 books/);
  w.coverStop.resume(); w.api.coverSweep(); await settle(); assert.equal(w.started.length, 4, 'after Scan library the gate still lets two in at a time'); await w.finishAll(); assert.equal(w.started.length, 5);
});

test('Scan library pressed while the scan is still stopping: it starts again as soon as it has stopped, and says nothing about a stop', async () => {
  const w = world({ books: pdfs(10) });
  w.api.coverSweep(); await settle(); await w.api.cancelCoverScan();
  w.coverStop.resume(); const same = w.api.coverSweep(); assert.ok(w.api.sweeping(), 'the sweep that is finishing is the one that answers (no second one is started beside it)'); assert.equal(w.started.length, 4);
  release(w, [...w.started]); await same; await settle(); assert.equal(w.started.length > 4, true, 'the scan started again by itself'); assert.equal(w.toasts.length, 0);
  const first = w.posts.find(post => post.event === 'summary'); assert.equal(first.left, 6, 'the log of the interrupted scan says how many books were not scanned (6), not that the scan finished');
  assert.equal(w.element('cover-cancel').disabled, false, 'the new scan has a Cancel that works at once (not "Stopping…")'); assert.equal(w.element('cover-progress-label').textContent, 'Finding cover images…');
  await w.finishAll(); assert.equal(w.started.length, 10);
});

test('the bar and its Cancel are there as soon as a scan starts (no cover has to be finished first); a book that arrives while the scan is stopping is picked up when it has stopped', async () => {
  const w = world({ books: pdfs(8) });
  w.api.updateCoverProgress(); assert.equal(w.element('cover-cancel').hidden, true, 'nothing runs yet');
  w.api.coverSweep(); await settle(); assert.equal(w.element('cover-cancel').hidden, false, 'a scan started: the Cancel is shown without anything finished'); assert.equal(w.element('cover-cancel').textContent, 'Cancel');
  await w.api.cancelCoverScan(); w.state.books = w.state.books.concat([{ id: 'late1', format: 'PDF', coverGenerated: false, coverStamp: 0, addedAt: 7, bytes: 1000 }]); w.api.coverSweep();
  release(w, [...w.started]); await w.api.sweeping(); await settle();
  assert.ok(w.started.includes('late1'), 'the book that came while the scan was stopping got its turn once it had stopped'); assert.equal(w.started.filter(id => id.startsWith('p')).length, 4, 'and the books that were left are still left'); await w.finishAll();
  assert.equal(w.element('cover-progress-panel').hidden, true, 'at the end nothing is shown: every book that is not done was left alone');
});

test('Cancel with nothing to stop does nothing; a scan that had just finished says so', async () => {
  const w = world({ books: pdfs(2) });
  await w.api.cancelCoverScan(); assert.deepEqual(w.requests, []); assert.deepEqual(w.toasts, []);
  w.api.coverSweep(); await settle(); await w.api.cancelCoverScan(); await w.finishAll(); await settle(); assert.equal(w.toasts.length, 1);
  assert.equal(w.toasts[0], 'The cover scan had just finished.');
});

test('the covers of a shared library: the same Cancel stops their downloading (the host is told), "Stopping…" until it has, and a second click does nothing', async () => {
  const w = world({ books: [{ id: 'h1', remote: true, format: 'PDF' }], hostCovers: { running: true, done: 2, total: 9 }, hostConnection: { name: 'Library on D' } });
  w.api.updateCoverProgress(); assert.equal(w.element('cover-progress-label').textContent, 'Downloading covers from Library on D'); assert.equal(w.element('cover-cancel').hidden, false); assert.equal(w.element('cover-cancel').textContent, 'Cancel'); assert.match(w.element('cover-cancel').title, /already downloaded are kept/);
  await w.api.cancelCoverScan(); assert.deepEqual(w.requests.at(-1), ['/api/host-covers/cancel', 'POST']); assert.equal(w.state.hostCovers.halted, true);
  assert.match(w.toasts.at(-1), /Stopped downloading covers from Library on D: the covers already downloaded are kept/); assert.equal(w.element('cover-cancel').disabled, true); assert.equal(w.element('cover-cancel').textContent, 'Stopping…');
  const asked = w.requests.length; await w.api.cancelCoverScan(); assert.equal(w.requests.length, asked, 'it is stopping already');
  w.state.hostCovers = { running: false, halted: true, done: 5, total: 9 }; w.api.updateCoverProgress(); assert.equal(w.element('cover-progress-panel').hidden, true, 'the bar goes when the downloading has stopped');
  assert.equal(w.intervals, 1, 'the page asks the host-cover count every few seconds as before');
});

test('the own scan has the bar when both run; after its Cancel the bar shows the downloading of the shared library, with a Cancel of its own', async () => {
  const w = world({ books: pdfs(6).concat([{ id: 'h1', remote: true, format: 'PDF' }]), hostCovers: { running: true, done: 1, total: 4 }, hostConnection: { name: 'Library on D' } });
  w.api.coverSweep(); await settle(); w.api.updateCoverProgress(); assert.equal(w.element('cover-progress-label').textContent, 'Finding cover images…');
  await w.api.cancelCoverScan(); release(w, [...w.started]); await w.api.sweeping(); await settle(); w.api.updateCoverProgress();
  assert.equal(w.element('cover-progress-label').textContent, 'Downloading covers from Library on D', 'what is still going on is shown, not hidden'); assert.equal(w.element('cover-cancel').hidden, false);
});

// ---- the main process
test('host-covers.cjs: Cancel stops the sweep (what came in stays), nothing starts it again by itself, Scan library does, a let-go host clears it, and a sweep asked for while an ended one finishes is not lost', async () => {
  const hostCovers = require('../src/main/host-covers.cjs');
  const jpeg = tag => Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from(String(tag).padEnd(40, '.'))]);
  const books = Array.from({ length: 14 }, (_, i) => ({ id: 'h' + (1000 + i).toString(16), hostId: (1000 + i).toString(16) + '0000', coverGenerated: true, coverStamp: 0 }));
  const make = (idleMs = 600000) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-hcc-')), calls = []; const covers = hostCovers.create({ dir, list: () => books, hostKey: () => 'http://host:1', concurrency: 3, retryMs: 60000, idleMs, fetchCover: async hostPath => { calls.push(hostPath); await sleep(25); return { status: 200, buffer: jpeg(hostPath) }; } }); return { covers, calls, dir }; };
  const files = dir => { const sub = fs.readdirSync(dir)[0]; return sub ? fs.readdirSync(path.join(dir, sub)).filter(name => !name.endsWith('.part')).length : 0; };
  let w = make(); let sweeping = w.covers.runNow(); await waitFor(() => w.calls.length >= 3); w.covers.cancel(); assert.equal(w.covers.status().halted, true); await sweeping;
  const got = w.calls.length; assert.ok(got >= 3 && got < 14, 'stopped part of the way (' + got + ' asked)'); assert.equal(w.covers.status().running, false); assert.equal(w.covers.status().done, got, 'everything that was fetched is kept'); assert.equal(files(w.dir), got);
  w.covers.kick(); await sleep(600); assert.equal(w.calls.length, got, 'the host\'s list changing does not start it again'); await w.covers.runNow(); assert.equal(w.calls.length, got, 'nor does a sweep that is asked for');
  w.covers.resume(); assert.ok(await waitFor(() => w.covers.status().done === 14), 'Scan library: it goes on'); assert.equal(w.calls.length, 14, 'each cover once'); assert.equal(w.covers.status().halted, undefined, 'and the status no longer says halted');
  // the idle tick
  w = make(60); w.covers.kick(); await sleep(30); w.covers.cancel(); const early = w.calls.length; await sleep(400); assert.ok(w.calls.length - early <= 3, 'nothing starts it after Cancel, whatever the timers (the idle timer was armed by kick and cleared by cancel: ' + (w.calls.length - early) + ' more fetches)'); const settled = w.calls.length; await sleep(300); assert.equal(w.calls.length, settled);
  // a let-go host
  w = make(); sweeping = w.covers.runNow(); await waitFor(() => w.calls.length >= 3); w.covers.cancel(); await sweeping; await w.covers.forget(); assert.equal(w.covers.status().halted, undefined, 'a host that is let go clears the stop'); w.covers.kick(); assert.ok(await waitFor(() => w.covers.status().done === 14), 'a new connection brings them all');
  // a worker parked behind a cover that the page asked for does not take one more book after Cancel
  { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-hcp-')), calls = []; const covers = hostCovers.create({ dir, list: () => books, hostKey: () => 'http://host:1', concurrency: 3, retryMs: 60000, idleMs: 600000, fetchCover: async hostPath => { calls.push(hostPath); await sleep(hostPath.includes(books[13].hostId) ? 400 : 25); return { status: 200, buffer: jpeg(hostPath) }; } });
    const running = covers.runNow(); await waitFor(() => calls.length >= 3); const page = covers.serve({}, { setHeader() {}, sendFile(file, options, done) { done(); }, sendStatus() {}, headersSent: false }, books[13]);
    await waitFor(() => calls.length >= 4); covers.cancel(); const atCancel = calls.length; await running; await page; await sleep(500);
    assert.equal(calls.length, atCancel, 'the workers that were waiting for the page\'s request did not fetch another cover after Cancel (' + (calls.length - atCancel) + ' more)'); }
  // cancel and at once resume, while the ended sweep's workers are still fetching: the new sweep is not lost (the idle tick is ten minutes away)
  w = make(); sweeping = w.covers.runNow(); await waitFor(() => w.calls.length >= 3); w.covers.cancel(); w.covers.resume(); w.covers.runNow(); await sweeping; const before = w.calls.length;
  assert.ok(await waitFor(() => w.calls.length > before, 300), 'the sweep that was asked for while the old one finished starts a moment after it (not at the 400 ms of the kick, not at the idle tick)'); assert.ok(await waitFor(() => w.covers.status().done === 14, 6000));
});

// ---- the matcher
const http = require('../src/main/metadata/http.cjs');
const { createMetadataMatcher } = require('../src/main/metadata/index.cjs');
function matcherWorld(settings = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-sc-')), books = [];
  const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist: () => {}, logPath: () => path.join(dir, 'match.log'), settings: () => ({ keys: {}, amazonDomain: 'com', disabled: [], ...settings }), isOnline: () => true, findBook: id => books.find(item => item.id === id) });
  return { matcher, books, dir };
}
const matched = (id, extra = {}, metadata = {}) => ({ id, title: 'Book ' + id, filename: id + '.pdf', format: 'PDF', metadata: { status: 'matched', checkedAt: 1, coverDecision: null, ...metadata }, ...extra });
const answer = result => ({ title: 'T', authors: ['A'], publisher: '', releaseDate: '', pageCount: 100, isbn: '', description: '', genres: [], rating: null, ratings: [], sources: [], covers: [], subject: { kind: 'book' }, best: { source: 'google', sourceName: 'Google Books', url: 'u', score: 0.9 }, matched: true, ...result });

test('matcher: the covers a stopped search left undecided are taken up again, whether or not a book is left to look up; the ones that are decided, partial, the person\'s own or on a host are not', async () => {
  const { matcher, books } = matcherWorld();
  const a = matched('a', { firstPage: { declared: true } }), b = matched('b', { firstPage: { declared: true } }, { coverDecision: { choice: 'pending', reason: 'waiting' } }), c = matched('c', {}, { coverDecision: { choice: 'pending', reason: 'waiting' } }), d = matched('d', {}, { coverDecision: { choice: 'local', reason: 'x' } });
  const e = matched('e', {}, { partial: true }), f = matched('f', { customCover: true }), g = matched('g', { remote: true }), h = { id: 'h', title: 'H', format: 'PDF', metadata: { status: 'none' } };
  books.push(a, b, c, d, e, f, g, h);
  assert.deepEqual(matcher.coversLeft(books).map(book => book.id), ['a', 'b', 'c', 'e'], 'which books a search takes up: a (never decided), b and c (waiting for a first page), e (its first look was written; the later look has not been made)');
  assert.equal(matcher.resumeCovers(books), 4, 'and they are queued'); await waitFor(() => matcher.status().covers === 0);
  assert.equal(a.metadata.coverDecision.choice, 'local', 'its first page is the book\'s own cover: decided'); assert.equal(b.metadata.coverDecision.choice, 'local'); assert.equal(c.metadata.coverDecision.choice, 'pending', 'no first page seen yet: it waits, as before (the window looks at it)');
  assert.equal(d.metadata.coverDecision.choice, 'local'); assert.equal(e.metadata.coverDecision.choice, 'pending', 'a partial match is taken up too (it waits for its first page like the others); the later look keeps the choice when the page count agrees'); assert.equal(f.metadata.coverDecision, null); assert.equal(g.metadata.coverDecision, null); assert.equal(h.metadata.coverDecision, undefined);
  assert.equal(matcher.resumeCovers([]), 0); assert.equal(matcher.resumeCovers(null), 0);
});

test('matcher: after a stop, books that finish start no cover work (their cover stays undecided for the next search), "stopping" is true only while the stop is being carried out, and cover work that comes later is not taken for part of it', async () => {
  let release = null, gate = new Promise(resolve => { release = resolve; });
  http.setFetch(async url => { const respond = body => ({ ok: true, status: 200, headers: { get: name => (name.toLowerCase() === 'content-type' ? 'application/json' : null) }, text: async () => JSON.stringify(body), json: async () => body, arrayBuffer: async () => Buffer.alloc(0) }); if (url.includes('isbn:9780000000000')) return respond({ totalItems: 0 }); if (url.includes('googleapis.com/books')) { await gate; const title = decodeURIComponent(url).match(/intitle:"?([^"&+]+)/)?.[1] || 'Book'; return respond({ items: [{ id: 'g-' + title, volumeInfo: { title, authors: ['Someone'], publisher: 'Press', publishedDate: '2001', description: 'A description of ' + title + ' that is long enough to be kept as the summary of the book by the matcher, with several clauses in it.', pageCount: 300, industryIdentifiers: [], categories: ['Fiction'] } }] }); } return respond({ docs: [], results: [], products: [] }); });
  const { matcher, books } = matcherWorld({ keys: { google: 'test-key' }, covers: false, disabled: ['openlibrary', 'apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm', 'hardcover', 'comicvine', 'ranobedb'] });
  for (let i = 0; i < 30; i++) books.push({ id: 'b' + i, title: 'Book ' + i, author: '', format: 'EPUB', genres: [], description: '', publisher: '', releaseDate: '', isbn: '' });
  assert.equal(matcher.status().stopping, false); matcher.stop(); assert.equal(matcher.status().stopping, false, 'stopping with nothing to stop changes nothing');
  matcher.run(books, { reason: 'test' }); await sleep(120); matcher.stop(); assert.equal(matcher.status().cancelled, true); assert.equal(matcher.status().stopping, true, 'the books in hand are finishing');
  release(); assert.ok(await waitFor(() => !matcher.status().running && matcher.status().covers === 0)); await sleep(30);
  const done = books.filter(book => book.metadata?.status === 'matched'); assert.ok(done.length >= 1 && done.length < 30, 'some books finished (' + done.length + '), the rest were given up');
  for (const book of done) assert.equal(book.metadata.coverDecision, null, 'a book that finished after the stop has no cover work started for it: ' + book.id);
  assert.equal(matcher.status().stopping, false, 'the stop has been carried out'); assert.equal(matcher.status().cancelled, true, 'and the search still says it was cancelled');
  // a cover chosen after the stop (a cover-only phase) is not "stopping" either
  const early = matched('early', { metadataCover: true, coverGenerated: true, firstPage: { declared: true } }); books.push(early); matcher.resumeCovers([early]); assert.equal(matcher.status().covers, 1); assert.equal(matcher.status().stopping, false, 'cover work after a finished stop is not part of it'); assert.ok(await waitFor(() => matcher.status().covers === 0));
  // the next search takes up the covers
  assert.equal(matcher.resumeCovers(books.filter(book => book !== early)), done.length); assert.ok(await waitFor(() => matcher.status().covers === 0)); for (const book of done) assert.equal(book.metadata.coverDecision.choice, 'local', 'decided now (cover art from the catalogs is off in this test)');
  // cover work that comes later (a first page the window looked at) is not "stopping"
  const late = matched('late', { metadataCover: true, coverGenerated: true, firstPage: { declared: true } }); books.push(late); matcher.resumeCovers([late]); assert.equal(matcher.status().covers, 1, 'in hand'); assert.equal(matcher.status().stopping, false, 'not part of the old stop'); assert.ok(await waitFor(() => matcher.status().covers === 0));
});

test('matcher: Cancel while only covers are being chosen says "stopping" until they are done, and does not call the search cancelled', async () => {
  const { matcher, books } = matcherWorld();
  const x = matched('x', { metadataCover: true, coverGenerated: true, firstPage: { declared: true } }), y = matched('y', { metadataCover: true, coverGenerated: true, firstPage: { declared: true } });
  books.push(x, y); matcher.resumeCovers(books); assert.ok(matcher.status().covers >= 1);
  matcher.stop(); assert.equal(matcher.status().stopping, true); assert.equal(matcher.status().cancelled, false, 'no search was running');
  assert.ok(await waitFor(() => matcher.status().covers === 0)); assert.equal(matcher.status().stopping, false);
  // a cover that the window's first-page route settles (not the matcher's own queue), stopped in hand, does not make the next one "stopping"
  const r1 = matched('r1', { metadataCover: true, coverGenerated: true, firstPage: { declared: true } }), r2 = matched('r2', { metadataCover: true, coverGenerated: true, firstPage: { declared: true } }); books.push(r1, r2);
  const one = matcher.settleCover(r1); matcher.stop(); assert.equal(matcher.status().stopping, true); await one; const two = matcher.settleCover(r2); assert.equal(matcher.status().stopping, false, 'the stop ended with the cover in hand'); await two;
});

test('the search route: nothing waiting and nothing to match answers at once; covers left by a stop are taken up only when the catalogs can be reached (an offline press settles nothing); then the search runs', async () => {
  const start = main.indexOf("web.post('/api/metadata/search', async (req, res) => {"), end = main.indexOf('// "Cancel search"', start); assert.ok(start > 0 && end > start);
  const build = (over = {}) => {
    const calls = [], handlers = {}, matcher = { status: () => ({ running: false, covers: 0 }), needsMatch: book => book.needs, coversLeft: books => books.filter(book => book.cover), online: async () => true, resumeCovers: () => { calls.push('resume'); }, run: wanted => { calls.push('run:' + wanted.length); return { added: wanted.length, covers: 0 }; }, ...over };
    new Function('web', 'localRequest', 'metadataMatcher', 'catalog', main.slice(start, end) + '\n')({ post: (route, handler) => { handlers[route] = handler; } }, () => true, { ...matcher, online: async () => { calls.push('online'); return (over.online ? over.online() : true); } }, over.catalog || []);
    const reply = {}; const res = { status(code) { reply.status = code; return this; }, json(body) { reply.body = body; return this; } };
    return { calls, reply, press: () => handlers['/api/metadata/search']({}, res) };
  };
  let w = build({ catalog: [{ needs: false }, { needs: false }] }); await w.press(); assert.deepEqual(w.calls, [], 'nothing to do: no connection test, no work'); assert.equal(w.reply.body.added, 0);
  w = build({ catalog: [{ needs: false, cover: true }], online: async () => false }); await w.press(); assert.deepEqual(w.calls, ['online'], 'offline: the covers are not touched'); assert.equal(w.reply.status, 503);
  w = build({ catalog: [{ needs: false, cover: true }] }); await w.press(); assert.deepEqual(w.calls, ['online', 'resume', 'run:0'], 'online: the covers are taken up first, then the (empty) search'); assert.equal(w.reply.status, undefined);
  w = build({ catalog: [{ needs: true }, { needs: false, cover: true }] }); await w.press(); assert.deepEqual(w.calls, ['online', 'resume', 'run:1']);
});

// ---- markup, wiring, notes
test('both bars have their Cancel at the right end, level with the bar (a column of its own), and the page, the main process and the notes are wired for it', () => {
  assert.match(html, /<div class="cover-progress-track" id="metadata-progress-track"[^>]*><div id="metadata-progress-fill"><\/div><\/div><button class="cover-progress-log progress-cancel metadata-progress-cancel" id="metadata-cancel" type="button" title="Cancel Searching for Details: the details found so far are kept" aria-label="Cancel the Search for Details">Cancel<\/button><\/div>/, 'the search\'s Cancel: after the bar, the last thing in its panel');
  assert.match(html, /<div class="cover-progress-track" id="cover-progress-track"[^>]*><div id="cover-progress-fill"><\/div><\/div><button class="cover-progress-log progress-cancel" id="cover-cancel" type="button" title="Cancel the Cover Scan: the covers already made are kept" aria-label="Cancel the Cover Scan" hidden>Cancel<\/button><\/div>/, 'the Cover Scan\'s: the same, hidden until a scan runs');
  assert.ok(!/<span id="metadata-progress-count">0 \/ 0<\/span><button/.test(html), 'no longer in the row of the words');
  for (const rule of ['.cover-progress-panel{display:grid;grid-template-columns:minmax(0,1fr);column-gap:14px;align-items:center}', '.cover-progress-panel[hidden]{display:none}', '.cover-progress-panel>.cover-progress-copy{grid-column:1;grid-row:1}', '.cover-progress-panel>.cover-progress-track{grid-column:1;grid-row:2}', '.cover-progress-panel>.progress-cancel{grid-column:2;grid-row:1 / span 2;align-self:center;margin:0;min-width:72px;white-space:nowrap;text-align:center}', '.progress-cancel[hidden]{display:none}', '.progress-cancel:disabled{opacity:.65;cursor:default}', '.progress-cancel:focus-visible{outline:2px solid #82c89b;outline-offset:2px}']) assert.ok(css.includes(rule), rule);
  assert.ok(src.includes("$('metadata-cancel').onclick=cancelMetadataSearch;$('cover-cancel').onclick=cancelCoverScan;"), 'the click');
  assert.ok(src.includes("applyLibraryState(data);render();coverStop.resume();coverSweep();toast(scanSummary(data.scan,state.books.length));"), 'Scan library takes the books up again');
  assert.ok(src.includes('const pending=state.books.filter(book=>!book.remote&&!book.audio&&!book.coverGenerated&&!coverAttempts.has(book.id)&&!coverStop.isLeft(book))') && src.includes('if(!pending.length||coverStop.stopping)break;') && src.includes('})().finally(()=>{coverSweepPromise=null;settleCoverStop();});'), 'the sweep leaves them alone, stops, and settles');
  assert.ok(src.includes("coverStop.forget(updated.id);}"), 'a cover put back to the book\'s own brings the book back to the scan');
  assert.ok(src.includes("stopping=!!(status&&status.stopping)||(examineStop&&!!examineRun);") && src.includes("request('/api/book/'+book.id+'/first-page',{method:'PUT',body:JSON.stringify(examineStop?{...facts,settle:false}:facts)})") && src.includes("if(!started.added&&!(started.covers>0)){"), 'the search: its own word for stopping, first pages looked at after Cancel are not settled now, covers left by a stopped search are taken up');
  assert.ok(main.includes("web.post('/api/host-covers/cancel', (req, res) => { if (!localRequest(req)) return res.status(403)") && main.includes('hostCovers.cancel(); res.json(hostCovers.status());'), 'the host-cover Cancel, for this computer only');
  assert.ok(main.includes('try { hostCovers.resume(); } catch {}') && main.indexOf('try { hostCovers.resume(); } catch {}') > main.indexOf("web.post('/api/scan'"), 'Scan library resumes the host covers');
  assert.ok(main.includes('try { metadataMatcher.resumeCovers(catalog); }') && main.indexOf('metadataMatcher.resumeCovers(catalog)') > main.indexOf('await metadataMatcher.online()'), 'the search takes up the covers once the catalogs can be reached');
  assert.ok(main.includes('if (given.settle === false) return;') && main.indexOf('if (given.settle === false) return;') < main.indexOf('metadataMatcher.settleCover(b).then'), 'the first-page route keeps the facts and settles nothing when asked not to');
  assert.ok(main.includes("COVER SCAN ${left ? 'STOPPED' : 'FINISHED'}") && main.includes("else if (!left) lines.push('Every book has a cover.');"), 'the Cover Scan log tells a stopped scan from a finished one');
  assert.ok(readme.includes('- A Cancel at the right end of the progress bars at the foot of the window (1.8.74).') && readme.includes('COVER SCAN STOPPED') && /Leaf Book Library Setup \d+\.\d+\.\d+\.exe/.test(readme));
});
