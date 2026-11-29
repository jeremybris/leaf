// Run with: node --test
// Download All Colorized Books (2.0.12): the host colours each book of a collection, as a copy on the host, and this computer downloads the coloured copies. The line of books (host-downloads.cjs, `hostColour` and `prepare`), what the
// bar and the summary say of it (bulk-actions.js), the item of a collection's menu and the round buttons beside Back, the asking of the host itself (main.cjs hostColouredCopy, run here with a stand-in for the connection), and the wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { hostBooksOf, colourableHostBooksOf, downloadBarState, downloadSummary, createBulkActions } from '../src/renderer/bulk-actions.js';

const require = createRequire(import.meta.url);
const { createHostDownloads, AWAY } = require('../src/main/host-downloads.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css');
const TOO_OLD = main.match(/HOST_COLOUR_TOO_OLD = '([^']+)'/)[1];

// ---------------------------------------------------------------------------------------------------- the line of books (host-downloads.cjs)
const idOf = n => 'h' + String(n).padStart(8, 'a');
function world(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-hostcolour-')), state = { listed: new Set(), connected: true, calls: [], results: new Map(), gates: new Map(), prepared: [], answers: new Map(), prepGates: new Map(), timers: [], notified: 0, clock: 1 };
  const file = path.join(dir, 'host-downloads.json');
  const options = {
    file, hostName: () => 'Desktop', hostKey: () => 'desktop-key', titleOf: id => 'Title ' + id, now: () => state.clock, awayMs: 5000,
    setTimer: (fn, ms) => { const timer = { fn, ms, unref() {} }; state.timers.push(timer); return timer; }, clearTimer: timer => { const at = state.timers.indexOf(timer); if (at >= 0) state.timers.splice(at, 1); },
    list: () => [...state.listed].map(id => ({ id })), connected: () => state.connected, notify: () => { state.notified++; },
    download: async (id, report, settings) => {
      state.calls.push({ id, settings });
      const gate = state.gates.get(id); if (gate) await new Promise(resolve => { state.gates.set(id, { release: resolve, report, signal: settings.signal }); settings.signal?.addEventListener('abort', resolve); });
      if (settings.signal?.aborted) return { ok: false, cancelled: true, error: 'The download was stopped.' };
      report(50, 100); report(100, 100);
      return state.results.get(id) || { ok: true, id: 'copy' + id.slice(1), name: id + '.cbz' };
    },
    // The host is asked to colour the book: what it answers is what the test put in `answers` (the book itself, in colour already, when nothing was put).
    prepare: async (id, report, settings) => {
      state.prepared.push({ id, settings });
      const gate = state.prepGates.get(id); if (gate) await new Promise(resolve => { state.prepGates.set(id, { release: resolve, report, signal: settings.signal }); settings.signal?.addEventListener('abort', resolve); });
      const answer = state.answers.get(id); return typeof answer === 'function' ? answer() : answer || { id, coloured: false };
    },
    ...overrides
  };
  const make = () => createHostDownloads(options);
  const flush = async () => { for (let n = 0; n < 8; n++) await new Promise(resolve => setImmediate(resolve)); };
  const retry = () => { const timer = state.timers.find(item => item.ms === 5000); state.timers.splice(state.timers.indexOf(timer), 1); timer.fn(); };
  return { dir, file, state, options, make, flush, retry, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }), list: (...ns) => ns.forEach(n => state.listed.add(idOf(n))) };
}

test('the host colours each book first and its coloured copy is what is downloaded; a book in colour already is downloaded as it is; the counts say how many the host had to colour', async () => {
  const w = world(); w.list(1, 2, 3); w.state.answers.set(idOf(1), { id: idOf(11), coloured: true }); w.state.answers.set(idOf(2), { id: idOf(2), coloured: false }); w.state.answers.set(idOf(3), { id: idOf(13), coloured: true });
  const dl = w.make(), first = dl.start([idOf(1), idOf(2), idOf(3)], { hostColour: true }); assert.equal(first.added, 3); assert.equal(first.hostColour, true, 'the batch is one of coloured books');
  await w.flush();
  assert.deepEqual(w.state.prepared.map(item => item.id), [idOf(1), idOf(2), idOf(3)], 'the host is asked about each book, one at a time, in order'); assert.ok(w.state.prepared.every(item => item.settings.signal), 'with a way to stop the asking');
  assert.deepEqual(w.state.calls.map(call => call.id), [idOf(11), idOf(2), idOf(13)], 'the coloured copy is downloaded, not the black-and-white book; the book in colour as it is'); assert.ok(w.state.calls.every(call => call.settings.quiet === true));
  const status = dl.status(); assert.deepEqual([status.total, status.done, status.coloured, status.notColourable, status.failed, status.hostColour, status.finished, status.running], [3, 3, 2, 0, 0, true, true, false]);
  assert.equal(fs.existsSync(w.file), false, 'nothing is kept for the next start when nothing is left'); dl.seen(); assert.equal(dl.status().hostColour, false, 'seen: the next batch starts afresh'); assert.equal(dl.status().coloured, 0);
  w.cleanup();
});

test('while the host colours a book the bar is told the pages coloured so far (stage "coloring"); the download of the copy then counts its own bytes from nothing', async () => {
  const w = world(); w.list(1); w.state.prepGates.set(idOf(1), {}); w.state.gates.set(idOf(11), {}); w.state.answers.set(idOf(1), { id: idOf(11), coloured: true });
  const dl = w.make(); dl.start([idOf(1)], { hostColour: true }); await w.flush();
  assert.deepEqual(dl.status().current, { id: idOf(1), title: 'Title ' + idOf(1), received: 0, total: 0, stage: 'coloring', hostColour: true }); assert.equal(w.state.calls.length, 0, 'nothing is downloaded while the host colours'); assert.equal(dl.status().running, true); assert.equal(dl.status().waiting, 1);
  w.state.prepGates.get(idOf(1)).report(3, 24); assert.deepEqual([dl.status().current.received, dl.status().current.total, dl.status().current.stage], [3, 24, 'coloring'], 'page 3 of 24');
  w.state.prepGates.get(idOf(1)).report(24, 24); w.state.prepGates.get(idOf(1)).release(); await w.flush();
  assert.deepEqual(dl.status().current, { id: idOf(1), title: 'Title ' + idOf(1), received: 0, total: 0, stage: 'downloading', hostColour: true }, 'the copy is being downloaded: the pages coloured are not taken for bytes'); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(11)]);
  w.state.gates.get(idOf(11)).report(30, 90); assert.deepEqual([dl.status().current.received, dl.status().current.total], [30, 90]);
  w.state.gates.get(idOf(11)).release(); await w.flush(); assert.deepEqual([dl.status().done, dl.status().coloured, dl.status().finished, dl.status().current], [1, 1, true, null]);
  w.cleanup();
});

test('a book that cannot be coloured is counted as such and not downloaded; a book the host could not colour (or that it gave no copy of) is a failure with its reason; neither stops the others', async () => {
  const w = world(); w.list(1, 2, 3, 4, 5); w.state.answers.set(idOf(1), { skip: true }); w.state.answers.set(idOf(2), { error: 'The host could not color this book.' }); w.state.answers.set(idOf(3), {}); w.state.answers.set(idOf(4), () => { throw new Error('The answer of the host could not be read.'); });
  const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3), idOf(4), idOf(5)], { hostColour: true }); await w.flush();
  const status = dl.status(); assert.deepEqual([status.total, status.done, status.notColourable, status.failed, status.coloured, status.finished, status.halted], [5, 1, 1, 3, 0, true, false]);
  assert.deepEqual(w.state.calls.map(call => call.id), [idOf(5)], 'only the last one is downloaded');
  assert.deepEqual(status.failures, [{ id: idOf(2), error: 'The host could not color this book.' }, { id: idOf(3), error: 'The book could not be colored.' }, { id: idOf(4), error: 'The answer of the host could not be read.' }]);
  w.cleanup();
});

test('a host that goes away while it is asked to colour does not fail the book: the book is put back, the line waits and the host is asked again when it is back', async () => {
  const w = world(); w.list(1, 2); w.state.answers.set(idOf(1), { error: 'The shared library cannot be reached right now.' });
  const dl = w.make(); dl.start([idOf(1), idOf(2)], { hostColour: true }); await w.flush();
  let status = dl.status(); assert.deepEqual([status.paused, status.failed, status.waiting, status.running, status.finished, status.current], [true, 0, 2, true, false, null]); assert.equal(w.state.calls.length, 0); assert.ok(w.state.timers.some(timer => timer.ms === 5000), 'it looks again in a few seconds');
  assert.deepEqual(dl.queue().map(item => [item.id, item.hostColour]), [[idOf(1), true], [idOf(2), true]], 'the book that was in hand is first in the line again');
  w.state.answers.set(idOf(1), { id: idOf(11), coloured: true }); w.retry(); await w.flush();
  status = dl.status(); assert.deepEqual([status.paused, status.done, status.coloured, status.failed, status.finished], [false, 2, 1, 0, true]); assert.deepEqual(w.state.prepared.map(item => item.id), [idOf(1), idOf(1), idOf(2)]); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(11), idOf(2)]);
  for (const reason of ['This book belongs to a shared library that is not connected right now.', 'This computer is not connected to a shared library right now.', 'The connection to the host was cut.', 'The host did not answer.']) assert.match(reason, AWAY, 'a host that is away: ' + reason);
  assert.doesNotMatch(TOO_OLD, AWAY, 'a host too old to colour is not a host that is away');
  w.cleanup();
});

test('a host that cannot colour books at all (an older Leaf) stops the whole line with its reason: no other book is asked for, nothing is downloaded', async () => {
  const w = world(); w.list(1, 2, 3); w.state.answers.set(idOf(1), { error: TOO_OLD, fatal: true });
  const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3)], { hostColour: true }); await w.flush();
  const status = dl.status(); assert.deepEqual([status.halted, status.message, status.failed, status.waiting, status.finished, status.running, status.current], [true, TOO_OLD, 1, 0, true, false, null]);
  assert.deepEqual(w.state.prepared.map(item => item.id), [idOf(1)], 'the second and third are never asked for'); assert.equal(w.state.calls.length, 0); assert.deepEqual(status.failures, [{ id: idOf(1), error: TOO_OLD }]);
  assert.equal(downloadSummary(status), '1 book could not be downloaded. ' + TOO_OLD, 'and the window says why');
  dl.flush(); assert.equal(fs.existsSync(w.file), false, 'nothing is kept for the next start');
  dl.seen(); w.state.answers.delete(idOf(1)); dl.start([idOf(2)], { hostColour: true }); await w.flush(); assert.equal(dl.status().done, 1, 'a new batch can be asked for afterwards');
  w.cleanup();
});

test('Cancel while the host colours: the asking is let go at once (its signal), the book is not downloaded, the books to come are dropped, nothing is kept for the next start', async () => {
  const w = world(); w.list(1, 2, 3); w.state.prepGates.set(idOf(2), {}); w.state.answers.set(idOf(2), { id: idOf(12), coloured: true });
  const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3)], { hostColour: true }); await w.flush();
  assert.equal(dl.status().current.id, idOf(2)); assert.equal(dl.status().current.stage, 'coloring'); const signal = w.state.prepGates.get(idOf(2)).signal; assert.equal(signal.aborted, false);
  dl.flush(); assert.deepEqual(JSON.parse(fs.readFileSync(w.file, 'utf8')).pending, [{ id: idOf(2), colour: false, hostColour: true }, { id: idOf(3), colour: false, hostColour: true }], 'until then the book in hand and the one after it are kept');
  const status = dl.cancel(); assert.equal(signal.aborted, true, 'the asking of the host is stopped'); assert.equal(status.halted, true); await w.flush();
  assert.deepEqual(w.state.calls.map(call => call.id), [idOf(1)], 'the copy of the second is not downloaded although the host answered, the third never asked for'); assert.deepEqual(w.state.prepared.map(item => item.id), [idOf(1), idOf(2)]);
  assert.deepEqual([dl.status().running, dl.status().current, dl.status().done, dl.status().coloured, dl.status().failed, dl.status().message, dl.status().waiting], [false, null, 1, 0, 0, 'stopped', 0]); assert.equal(fs.existsSync(w.file), false);
  assert.equal(downloadSummary(dl.status()), 'Stopped downloading books from Desktop: the books already downloaded are kept.');
  w.cleanup();
});

test('the books still to be coloured are kept for the next start as books to be coloured by the host, the one in hand too; a line kept by an older Leaf is a plain download', async () => {
  const w = world(); w.list(1, 2); w.state.prepGates.set(idOf(1), {}); const dl = w.make(); dl.start([idOf(1), idOf(2)], { hostColour: true }); await w.flush();
  dl.stop(); await w.flush(); const saved = JSON.parse(fs.readFileSync(w.file, 'utf8'));
  assert.deepEqual(saved.pending, [{ id: idOf(1), colour: false, hostColour: true }, { id: idOf(2), colour: false, hostColour: true }]); assert.equal(saved.host, 'desktop-key'); assert.equal(w.state.calls.length, 0, 'closing the program does not download what was being coloured');
  w.state.prepGates.clear(); w.state.prepared.length = 0; w.state.answers.set(idOf(1), { id: idOf(11), coloured: true });
  const again = w.make(); assert.equal(again.load(), 2); assert.equal(again.status().hostColour, true, 'the bar says colored books again'); assert.deepEqual(again.queue(), [{ id: idOf(1), colour: false, hostColour: true }, { id: idOf(2), colour: false, hostColour: true }]);
  again.kick(); await w.flush(); assert.deepEqual(w.state.prepared.map(item => item.id), [idOf(1), idOf(2)], 'the host is asked again: a copy that is made already is named at once'); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(11), idOf(2)]); assert.deepEqual([again.status().done, again.status().coloured], [2, 1]);
  fs.writeFileSync(w.file, JSON.stringify({ version: 1, host: 'desktop-key', pending: [{ id: idOf(1), colour: false }, { id: idOf(2), colour: false, hostColour: 'yes' }] })); w.state.prepared.length = 0; w.state.calls.length = 0;
  const older = w.make(); assert.equal(older.load(), 2); assert.equal(older.status().hostColour, false); older.kick(); await w.flush(); assert.equal(w.state.prepared.length, 0, 'only a book kept with hostColour: true is coloured by the host'); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(1), idOf(2)]);
  w.cleanup();
});

test('a plain Download All Books never asks the host to colour; asking for colored copies of books already in the line turns them into books to be coloured; with nothing to ask the host with, the book is downloaded as it is', async () => {
  const w = world(); w.list(1, 2, 3); w.state.gates.set(idOf(1), {}); const dl = w.make();
  const plain = dl.start([idOf(1), idOf(2)]); assert.equal(plain.hostColour, false); await w.flush(); assert.equal(dl.status().current.stage, 'downloading'); assert.equal(dl.status().current.hostColour, false);
  const more = dl.start([idOf(2), idOf(3)], { hostColour: true }); assert.equal(more.added, 1, 'the second was in the line already'); assert.equal(more.hostColour, true); assert.deepEqual(dl.queue().map(item => [item.id, item.hostColour]), [[idOf(2), true], [idOf(3), true]]);
  w.state.gates.get(idOf(1)).release(); await w.flush(); assert.deepEqual(w.state.prepared.map(item => item.id), [idOf(2), idOf(3)], 'the first, a plain download, was never asked about'); assert.equal(dl.status().done, 3);
  const bare = world({ prepare: null }); bare.list(1); const old = bare.make(); old.start([idOf(1)], { hostColour: true }); await bare.flush(); assert.deepEqual(bare.state.calls.map(call => call.id), [idOf(1)]); assert.deepEqual([old.status().done, old.status().coloured], [1, 0]);
  w.cleanup(); bare.cleanup();
});

// ---------------------------------------------------------------------------------------------------- what the window shows and says (bulk-actions.js)
const hid = n => 'h' + String(n).padStart(8, 'b');
const local = (n, format = 'CBZ') => ({ id: String(n).padStart(8, 'c') + 'cccc', title: 'Local ' + n, format });
const remote = (n, format = 'CBZ') => ({ id: hid(n), title: 'Host ' + n, format, remote: true, hostId: String(n).padStart(8, 'b') });
const isColourable = book => ['PDF', 'CBZ', 'CBR', 'PNG'].includes(book.format);

test('the books the host is asked to colour: those of the collection that are on the host and can be coloured (comics, pictures, PDFs), each once', () => {
  const books = [local(1), remote(2), remote(2), remote(3, 'EPUB'), remote(4, 'PDF'), local(5, 'PDF'), { id: 'x', remote: true, format: 'CBZ' }, null, undefined];
  assert.deepEqual(colourableHostBooksOf(books, isColourable).map(book => book.id), [hid(2), hid(4)], 'not a book on this computer, not an EPUB, not a thing that is not the host\'s'); assert.deepEqual(hostBooksOf(books).map(book => book.id), [hid(2), hid(3), hid(4)]);
  assert.deepEqual(colourableHostBooksOf(null, isColourable), []); assert.deepEqual(colourableHostBooksOf([local(1), local(2, 'PDF')], isColourable), [], 'the computer that shares its library has no book of a host');
  assert.deepEqual(colourableHostBooksOf([remote(1)], () => { throw new Error('no'); }), [], 'a check that fails says no'); assert.deepEqual(colourableHostBooksOf([remote(1)], () => 'yes'), [], 'only a plain yes counts');
});

test('the bar while the host colours: "Coloring on <host>", the book and its page; the colouring is four fifths of a book\'s part of the bar and its download the last fifth', () => {
  const colouring = downloadBarState({ waiting: 2, total: 2, done: 0, host: 'Desktop', hostColour: true, current: { id: hid(1), title: 'Akira 1', received: 5, total: 10, stage: 'coloring', hostColour: true } });
  assert.deepEqual([colouring.hidden, colouring.label, colouring.count, colouring.percent, colouring.cancel], [false, 'Coloring on Desktop · Akira 1 (page 5 of 10)', '1 / 2', 20, 'cancel'], 'half coloured: 40% of the first of two books'); assert.equal(colouring.valueText, '0 books of 2, 20%');
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: 'Desktop', hostColour: true, current: { title: 'Akira 1', received: 10, total: 10, stage: 'coloring', hostColour: true } }).percent, 80, 'every page coloured: the download is still to come');
  const downloading = downloadBarState({ waiting: 2, total: 2, done: 0, host: 'Desktop', hostColour: true, current: { id: hid(1), title: 'Akira 1', received: 50, total: 100, stage: 'downloading', hostColour: true } });
  assert.deepEqual([downloading.label, downloading.percent], ['Downloading colored books from Desktop · Akira 1', 45], 'half downloaded: 80% + 10% of the first of two books');
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: 'Desktop', hostColour: true, current: { title: 'Akira 1', received: 0, total: 0, stage: 'downloading', hostColour: true } }).percent, 80, 'the bar does not go back when the download begins');
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: 'Desktop', hostColour: true, current: { title: 'Akira 1', received: 100, total: 100, stage: 'downloading', hostColour: true } }).percent, 100);
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: 'Desktop', hostColour: true, current: { title: 'Akira 1', received: 0, total: 0, stage: 'coloring', hostColour: true } }).label, 'Coloring on Desktop · Akira 1', 'no page is named before the host says how many there are');
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: 'Desktop', hostColour: true, current: { title: 'Akira 1', received: 12, total: 10, stage: 'coloring', hostColour: true } }).label, 'Coloring on Desktop · Akira 1 (page 10 of 10)', 'never a page past the last');
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: '', hostColour: true, current: { title: '', received: 0, total: 0, stage: 'coloring', hostColour: true } }).label, 'Coloring on the shared library…');
  assert.equal(downloadBarState({ waiting: 1, total: 1, host: 'Desktop', hostColour: true, current: null }).label, 'Downloading colored books from Desktop…', 'between two books');
  assert.equal(downloadBarState({ waiting: 2, total: 2, host: 'Desktop', hostColour: true, paused: true, current: null }).label, 'Waiting for Desktop to be reachable again…', 'a host that is away is said first');
  assert.equal(downloadBarState({ waiting: 1, total: 2, done: 1, host: 'Desktop', hostColour: true, halted: true }).hidden, true, 'a line that was stopped has no bar');
  const plain = downloadBarState({ waiting: 1, total: 1, host: 'Desktop', current: { title: 'B', received: 50, total: 100, stage: 'downloading', hostColour: false } }); assert.deepEqual([plain.label, plain.percent], ['Downloading books from Desktop · B', 50], 'a plain download is as it was');
});

test('a book that cannot be coloured is a book dealt with: the count and the bar move on', () => {
  const bar = downloadBarState({ waiting: 1, total: 4, done: 1, notColourable: 2, host: 'Desktop', hostColour: true, current: null });
  assert.deepEqual([bar.count, bar.percent, bar.valueText], ['4 / 4', 75, '3 books of 4']);
  assert.equal(downloadBarState({ waiting: 1, total: 4, done: 1, failed: 1, notColourable: 1, host: 'Desktop', hostColour: true, current: { title: 'D', received: 5, total: 10, stage: 'coloring', hostColour: true } }).percent, 85);
});

test('what is said when the colored books are all dealt with: how many were downloaded and how many of them the host colored first, the books that cannot be colored, the failures, and why a line was stopped', () => {
  assert.equal(downloadSummary({ finished: false, hostColour: true, coloured: 2 }), null, 'nothing while it goes on');
  assert.equal(downloadSummary({ finished: true, done: 3, coloured: 2, host: 'Desktop' }), '3 books downloaded (2 colored by Desktop first).'); assert.equal(downloadSummary({ finished: true, done: 1, coloured: 1 }), '1 book downloaded (1 colored by the shared library first).');
  assert.equal(downloadSummary({ finished: true, done: 2, coloured: 0, hostColour: true, host: 'Desktop' }), '2 books downloaded.', 'all were in color already: nothing more to say');
  assert.equal(downloadSummary({ finished: true, done: 0, notColourable: 1, host: 'Desktop' }), '1 book cannot be colored and was not downloaded.'); assert.equal(downloadSummary({ finished: true, done: 0, notColourable: 2 }), '2 books cannot be colored and were not downloaded.');
  assert.equal(downloadSummary({ finished: true, done: 4, coloured: 3, notColourable: 2, failed: 1, host: 'Desktop' }), '4 books downloaded (3 colored by Desktop first); 2 books cannot be colored and were not downloaded; 1 book could not be downloaded.');
  assert.equal(downloadSummary({ finished: true, done: 0, coloured: 0, failed: 1, message: TOO_OLD, host: 'Desktop' }), '1 book could not be downloaded. ' + TOO_OLD); assert.match(TOO_OLD, /2\.0\.12 or newer/);
  assert.equal(downloadSummary({ finished: true, done: 1, coloured: 1, message: 'stopped', host: 'Desktop' }), 'Stopped downloading books from Desktop: the books already downloaded are kept.');
});

// ---------------------------------------------------------------------------------------------------- the page
class El {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attrs = {}; this.hidden = false; this.disabled = false; this.textContent = ''; this.className = ''; this.style = {}; this.checked = true; this.listeners = {}; const set = new Set(); this.classList = { add: name => set.add(name), contains: name => set.has(name) }; }
  appendChild(child) { this.children.push(child); return child; } setAttribute(name, value) { this.attrs[name] = value; } addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.listeners[type] || []) fn({ target: this, stopPropagation() {}, ...event }); }
}
function page(options = {}) {
  const elements = new Map(), requests = [], toasts = [], log = { closed: 0, loaded: 0 };
  const $ = id => { if (!elements.has(id)) { const el = new El('div'); el.id = id; elements.set(id, el); } return elements.get(id); };
  for (const id of ['download-progress-panel', 'download-cancel']) $(id).hidden = true;
  const state = { hostConnection: options.connected === false ? { saved: false, status: 'none' } : { saved: true, status: 'connected', name: 'Desktop' } };
  const answers = options.answers || {};
  const request = async (url, init = {}) => { const body = init.body ? JSON.parse(init.body) : undefined; requests.push([init.method || 'GET', url, body]); const key = (init.method || 'GET') + ' ' + url; const answer = typeof answers[key] === 'function' ? answers[key](body) : answers[key]; if (answer instanceof Error) throw answer; return answer ?? {}; };
  const actions = createBulkActions({ document: { createElement: tag => new El(tag) }, $, state, request, toast: text => toasts.push(text), isLocalApp: options.local !== false, isColourable, hasDownload: () => options.download !== false, loadState: () => { log.loaded++; }, closeBookMenus: () => { log.closed++; }, setTimer: () => 1, pollMs: 2000 });
  return { $, state, requests, toasts, log, actions, answers };
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const opened = (p, books) => { const menu = new El('div'), more = new El('button'), items = p.actions.menuItems(menu, () => books, more); more.fire('click'); return { menu, more, items }; };

test('"Download All Colorized Books" is the second item of a collection\'s menu, between Download All Books and Colorize All Books, and shown only when the collection holds a book of the host that can be coloured', () => {
  const p = page(), menu = new El('div'), more = new El('button'); let books = [local(1), remote(2)];
  const items = p.actions.menuItems(menu, () => books, more);
  assert.deepEqual(menu.children.map(item => item.textContent), ['Download All Books', 'Download All Colorized Books', 'Colorize All Books', 'Delete All Local Copies']); assert.equal(menu.children[1], items.downloadColoured);
  assert.equal(items.downloadColoured.hidden, true, 'hidden until the menu is opened'); assert.equal(items.downloadColoured.attrs.role, 'menuitem'); assert.ok(items.downloadColoured.classList.contains('book-menu-wrap'), 'its long name may take two lines');
  more.fire('click'); assert.equal(items.downloadColoured.hidden, false);
  books = [remote(3, 'EPUB'), local(4)]; more.fire('click'); assert.equal(items.downloadColoured.hidden, true, 'the only book of the host is an EPUB: nothing the host could colour'); assert.equal(items.download.hidden, false, 'it can still be downloaded'); assert.equal(items.colour.hidden, false, 'and the comic on this computer coloured here');
  books = [remote(3, 'EPUB'), remote(5, 'PDF')]; items.refresh(); assert.equal(items.downloadColoured.hidden, false, 'what the collection holds at the moment the menu is opened');
  books = null; items.refresh(); assert.ok(items.download.hidden && items.downloadColoured.hidden && items.colour.hidden, 'no books: no item');
});

test('the item is never shown on the computer that shares its library (none of its books is a host\'s), nor in a browser, nor in a window that cannot download', () => {
  const host = opened(page({ connected: false }), [local(1), local(2, 'PDF'), local(3, 'EPUB')]);
  assert.equal(host.items.downloadColoured.hidden, true, 'the host: its books are its own'); assert.equal(host.items.download.hidden, true); assert.equal(host.items.colour.hidden, false, 'it colours its own books with Colorize All Books');
  assert.equal(opened(page({ local: false }), [remote(1), local(2)]).items.downloadColoured.hidden, true, 'a browser on another computer');
  assert.equal(opened(page({ download: false }), [remote(1), local(2)]).items.downloadColoured.hidden, true, 'a window that cannot download');
  assert.equal(opened(page(), [remote(1), local(2)]).items.downloadColoured.hidden, false, 'the application, connected to a host, with a comic of the host');
});

test('Download All Colorized Books: the host\'s books that can be coloured are sent to the program with hostColour, the bar is shown at once and one message says what happens; nothing to colour is said; an error is said', async () => {
  const p = page({ answers: { 'POST /api/host-downloads': { running: true, total: 2, waiting: 2, done: 0, added: 2, host: 'Desktop', hostColour: true, current: null } } });
  const { items } = opened(p, [local(1), remote(2), remote(3, 'EPUB'), remote(4, 'PDF'), remote(2)]);
  items.downloadColoured.onclick({ stopPropagation() {} }); await settle();
  assert.equal(p.log.closed, 1, 'the menu closes'); assert.deepEqual(p.requests, [['POST', '/api/host-downloads', { ids: [hid(2), hid(4)], hostColour: true }]], 'not the book on this computer, not the EPUB, each book once; no `colour` (that is Colorize All Books)');
  assert.deepEqual(p.toasts, ['Desktop is coloring 2 books; each colored copy is downloaded when it is done. A book in color already is downloaded as it is.']);
  assert.equal(p.$('download-progress-panel').hidden, false); assert.equal(p.$('download-progress-label').textContent, 'Downloading colored books from Desktop…'); assert.equal(p.actions.lastDownload().hostColour, true);
  const one = page({ answers: { 'POST /api/host-downloads': { waiting: 1, total: 1 } } }); await one.actions.downloadAllColorized(() => [remote(7)]); assert.deepEqual(one.toasts, ['The shared library is coloring 1 book; each colored copy is downloaded when it is done. A book in color already is downloaded as it is.']);
  const none = page(); await none.actions.downloadAllColorized(() => [local(1), remote(3, 'EPUB')]); assert.deepEqual(none.requests, [], 'the program is not asked'); assert.deepEqual(none.toasts, ['This collection has no book of the shared library that can be colored (only comics, pictures and PDFs can).']);
  const bad = page({ answers: { 'POST /api/host-downloads': new Error('This computer is not connected to a shared library right now.') } }); await bad.actions.downloadAllColorized(() => [remote(1)]); assert.deepEqual(bad.toasts, ['This computer is not connected to a shared library right now.']); assert.equal(bad.$('download-progress-panel').hidden, true);
});

test('the bar follows the host\'s colouring and one summary says how it ended', async () => {
  const p = page(); let status = { running: true, waiting: 2, total: 2, done: 0, failed: 0, notColourable: 0, coloured: 0, hostColour: true, host: 'Desktop', current: { id: hid(1), title: 'Akira 1', received: 6, total: 24, stage: 'coloring', hostColour: true } };
  p.answers['GET /api/host-downloads'] = () => status; p.answers['POST /api/host-downloads/seen'] = {};
  await p.actions.refreshDownloads(); assert.equal(p.$('download-progress-label').textContent, 'Coloring on Desktop · Akira 1 (page 6 of 24)'); assert.equal(p.$('download-progress-count').textContent, '1 / 2'); assert.equal(p.$('download-progress-fill').style.width, '10%'); assert.equal(p.$('download-cancel').hidden, false, 'it can be stopped');
  status = { running: false, waiting: 0, total: 2, done: 1, failed: 0, notColourable: 1, coloured: 1, hostColour: true, finished: true, host: 'Desktop', current: null }; await p.actions.refreshDownloads(); await settle();
  assert.equal(p.$('download-progress-panel').hidden, true); assert.deepEqual(p.toasts, ['1 book downloaded (1 colored by Desktop first); 1 book cannot be colored and was not downloaded.']); assert.equal(p.log.loaded, 1, 'the library is read again: the colored copy is on this computer');
});

// ---------------------------------------------------------------------------------------------------- asking the host (main.cjs hostColouredCopy)
const copySource = main.slice(main.indexOf('async function hostColouredCopy('), main.indexOf('const hostDownloads = createHostDownloads({'));
const BOOK = 'haaaaaaa1', HOST_ID = 'aaaaaaa1', COPY = 'cccccccc2';
// A stand-in for the connection to the host: `replies` are its answers in turn (the last one is repeated); `copies` are the books its list gains when it is fetched again.
function hostStandIn(replies, { copies = [COPY], books = [{ id: BOOK, hostId: HOST_ID, title: 'Akira 1' }] } = {}) {
  const calls = [], books_ = books.slice(), log = { refreshed: 0 }; let at = 0;
  const hostConn = {
    list: () => books_.slice(),
    bytesCall: async (method, route, body, type, options) => { calls.push({ method, route, body: body ? body.toString() : null, type, options }); const reply = replies[Math.min(at++, replies.length - 1)]; if (reply instanceof Error) throw reply; return typeof reply === 'function' ? reply() : reply; },
    refresh: async () => { log.refreshed++; for (const id of copies) if (!books_.some(item => item.id === 'h' + id)) books_.push({ id: 'h' + id, hostId: id, title: 'Akira 1 (Colorized)' }); }
  };
  const hostColouredCopy = new Function('hostConn', 'HOST_COLOUR_POLL_MS', 'HOST_COLOUR_TOO_OLD', 'Buffer', 'setTimeout', 'clearTimeout', copySource + '\nreturn hostColouredCopy;')(hostConn, 3000, TOO_OLD, Buffer, setTimeout, clearTimeout);
  return { hostConn, hostColouredCopy, calls, log, asked: () => calls.map(call => call.method) };
}
const ok = json => ({ status: 200, json });
const quick = { pollMs: 1 };

test('the host is asked to colour the book by the id the host knows it by: a book in colour as it is is downloaded as it is, a book that cannot be coloured is skipped, a colouring that failed says why', async () => {
  assert.ok(copySource.startsWith('async function hostColouredCopy(clientId, report = () => {}, { signal = null, pollMs = HOST_COLOUR_POLL_MS } = {}) {') && copySource.length < 5000, 'the function is where the test cuts it out');
  const inColour = hostStandIn([ok({ bookId: HOST_ID, state: 'in-colour', done: 0, total: 0, error: '', existing: false, copy: null })]);
  assert.deepEqual(await inColour.hostColouredCopy(BOOK, () => {}, quick), { id: BOOK, coloured: false });
  assert.equal(inColour.calls.length, 1, 'asked once'); assert.deepEqual([inColour.calls[0].method, inColour.calls[0].route, inColour.calls[0].body, inColour.calls[0].type], ['POST', '/api/book/' + HOST_ID + '/colorize-book', '{}', 'application/json']); assert.equal(inColour.log.refreshed, 0);
  assert.deepEqual(await hostStandIn([ok({ bookId: HOST_ID, state: 'not-colourable' })]).hostColouredCopy(BOOK, () => {}, quick), { skip: true });
  assert.deepEqual(await hostStandIn([ok({ bookId: HOST_ID, state: 'failed', error: 'The picture model is not installed on Desktop.' })]).hostColouredCopy(BOOK, () => {}, quick), { error: 'The picture model is not installed on Desktop.' });
  assert.deepEqual(await hostStandIn([ok({ bookId: HOST_ID, state: 'failed' })]).hostColouredCopy(BOOK, () => {}, quick), { error: 'The host could not color this book.' });
  const gone = hostStandIn([ok({ state: 'in-colour' })], { books: [] }), answer = await gone.hostColouredCopy(BOOK, () => {}, quick);
  assert.match(answer.error, AWAY, 'a book the host does not list (not connected): the line waits'); assert.equal(answer.fatal, undefined); assert.equal(gone.calls.length, 0, 'nothing is asked');
});

test('while the host colours it is asked every few seconds how far it is and the pages are reported; when the copy is made the host\'s list is fetched again and the copy in it, by this computer\'s id for it, is what is downloaded', async () => {
  const working = (done, total) => ok({ bookId: HOST_ID, state: 'working', done, total, error: '', existing: false, copy: null });
  const h = hostStandIn([working(0, 24), working(6, 24), working(18, 24), ok({ bookId: HOST_ID, state: 'done', done: 24, total: 24, error: '', existing: false, copy: { id: COPY, name: 'Akira 1 (Colorized).cbz' } })]);
  const pages = [], answer = await h.hostColouredCopy(BOOK, (done, total) => pages.push([done, total]), quick);
  assert.deepEqual(answer, { id: 'h' + COPY, coloured: true }); assert.deepEqual(h.asked(), ['POST', 'GET', 'GET', 'GET'], 'begun once, then only asked how far'); assert.ok(h.calls.every(call => call.route === '/api/book/' + HOST_ID + '/colorize-book')); assert.deepEqual(h.calls.slice(1).map(call => call.body), [null, null, null]);
  assert.deepEqual(pages, [[0, 24], [6, 24], [18, 24]]); assert.equal(h.log.refreshed, 1, 'the list is fetched again once: the copy is in it');
  assert.ok(h.hostConn.list().some(item => item.id === answer.id), 'the copy is a book of the host\'s list, as a download needs');
  const queued = hostStandIn([ok({ bookId: HOST_ID, state: 'queued', done: 0, total: 0 }), ok({ bookId: HOST_ID, state: 'done', copy: { id: COPY, name: 'x.cbz' } })]);
  assert.deepEqual(await queued.hostColouredCopy(BOOK, () => { throw new Error('a bar that fails'); }, quick), { id: 'h' + COPY, coloured: true }, 'a report that throws does not stop the asking');
});

test('a copy the host has already is named at once and not counted as coloured now; the answer a connected computer gets needs no path of the host', async () => {
  const there = hostStandIn([ok({ bookId: HOST_ID, state: 'done', done: 24, total: 24, error: '', existing: true, copy: { id: COPY, name: 'Akira 1 (Colorized).cbz' } })]);
  assert.deepEqual(await there.hostColouredCopy(BOOK, () => {}, quick), { id: 'h' + COPY, coloured: false }); assert.deepEqual(there.asked(), ['POST']);
  const listed = hostStandIn([ok({ bookId: HOST_ID, state: 'done', existing: true, copy: { id: COPY, name: 'x.cbz' } })], { books: [{ id: BOOK, hostId: HOST_ID }, { id: 'h' + COPY, hostId: COPY }] });
  assert.deepEqual(await listed.hostColouredCopy(BOOK, () => {}, quick), { id: 'h' + COPY, coloured: false }); assert.equal(listed.log.refreshed, 0, 'the copy is in the list this computer has: it is not fetched again');
  assert.deepEqual(await hostStandIn([ok({ bookId: HOST_ID, state: 'done', existing: false, copy: { id: COPY, name: 'x.cbz' } })]).hostColouredCopy(BOOK, () => {}, quick), { id: 'h' + COPY, coloured: true }, 'made a moment ago, for this asking');
  assert.equal(/\bcopy\.path\b|\.path\b/.test(copySource), false, 'where the copy is on the host\'s disk is never read');
  const noCopy = await hostStandIn([ok({ bookId: HOST_ID, state: 'done', copy: null })]).hostColouredCopy(BOOK, () => {}, quick); assert.match(noCopy.error, /did not say where its colored copy is/); assert.equal(noCopy.fatal, undefined);
  const pathOnly = await hostStandIn([ok({ bookId: HOST_ID, state: 'done', copy: { path: 'D:\\Library\\Akira 1 (Colorized).cbz' } })]).hostColouredCopy(BOOK, () => {}, quick); assert.match(pathOnly.error, /did not say where/, 'a path is no use to another computer: only the id of the copy is');
  const never = hostStandIn([ok({ bookId: HOST_ID, state: 'done', copy: { id: COPY, name: 'x.cbz' } })], { copies: [] }), late = await never.hostColouredCopy(BOOK, () => {}, quick);
  assert.match(late.error, /not in the shared library's list yet/); assert.equal(never.log.refreshed, 6, 'the list is fetched a few times before giving up'); assert.equal(late.fatal, undefined, 'the other books go on');
});

test('a host with an older Leaf (it refuses the asking: 403 or 405) cannot colour at all - the line is stopped with a message that says what to update; a book the host no longer has, or an answer that is not one, fails that book only', async () => {
  for (const status of [403, 405]) { const old = hostStandIn([{ status, json: { error: 'This can only be changed on the computer that shares the library.' } }]); assert.deepEqual(await old.hostColouredCopy(BOOK, () => {}, quick), { error: TOO_OLD, fatal: true }); assert.equal(old.calls.length, 1); }
  assert.match(TOO_OLD, /needs Leaf 2\.0\.12 or newer/);
  assert.deepEqual(await hostStandIn([{ status: 404, json: null }]).hostColouredCopy(BOOK, () => {}, quick), { error: 'The shared library no longer has this book.' });
  assert.deepEqual(await hostStandIn([{ status: 500, json: { error: 'The coloring could not be started.' } }]).hostColouredCopy(BOOK, () => {}, quick), { error: 'The coloring could not be started.' });
  assert.deepEqual(await hostStandIn([{ status: 200, json: null }]).hostColouredCopy(BOOK, () => {}, quick), { error: 'The host could not color this book.' });
  assert.deepEqual(await hostStandIn([ok({ bookId: HOST_ID })]).hostColouredCopy(BOOK, () => {}, quick), { error: 'The host could not color this book.' }, 'an answer with no state');
  const later = hostStandIn([ok({ state: 'working', done: 1, total: 4 }), { status: 403, json: null }]); assert.deepEqual(await later.hostColouredCopy(BOOK, () => {}, quick), { error: TOO_OLD, fatal: true }, 'also when it is asked how far it is');
  await assert.rejects(hostStandIn([new Error('The shared library cannot be reached right now.')]).hostColouredCopy(BOOK, () => {}, quick), AWAY, 'a host that cannot be reached: the line (which catches it) waits');
});

test('a host that forgot the job (state "none") is asked to begin again, three askings at most', async () => {
  const none = ok({ bookId: HOST_ID, state: 'none' });
  const forgot = hostStandIn([ok({ state: 'working', done: 2, total: 4 }), none, ok({ state: 'working', done: 3, total: 4 }), ok({ state: 'done', existing: true, copy: { id: COPY, name: 'x.cbz' } })]);
  assert.deepEqual(await forgot.hostColouredCopy(BOOK, () => {}, quick), { id: 'h' + COPY, coloured: true }, 'it was coloured during this asking, whatever the host says of the copy afterwards'); assert.deepEqual(forgot.asked(), ['POST', 'GET', 'POST', 'GET']);
  const stubborn = hostStandIn([none]); assert.deepEqual(await stubborn.hostColouredCopy(BOOK, () => {}, quick), { error: 'The host did not start coloring this book.' }); assert.deepEqual(stubborn.asked(), ['POST', 'POST', 'POST'], 'no more than three');
});

test('stopping (Cancel, or the program closing) ends the asking at once, in the middle of a wait too', async () => {
  const h = hostStandIn([ok({ state: 'working', done: 1, total: 24 })]), controller = new AbortController(), started = Date.now();
  const answer = await h.hostColouredCopy(BOOK, () => { setImmediate(() => controller.abort()); }, { signal: controller.signal, pollMs: 60000 });
  assert.deepEqual(answer, { error: 'Stopped.' }); assert.ok(Date.now() - started < 5000, 'the minute of the wait is not waited out'); assert.deepEqual(h.asked(), ['POST'], 'the host is not asked again');
  const before = new AbortController(); before.abort(); const h2 = hostStandIn([ok({ state: 'done', copy: { id: COPY, name: 'x.cbz' } })]); assert.deepEqual(await h2.hostColouredCopy(BOOK, () => {}, { signal: before.signal, pollMs: 1 }), { error: 'Stopped.' }); assert.equal(h2.log.refreshed, 0);
  assert.doesNotMatch('Stopped.', AWAY);
});

// ---------------------------------------------------------------------------------------------------- wired
test('wired on the host: a connected computer may ask for a book to be coloured and how far it is, and is told the state and the id and name of the copy - never where it is on the host\'s disk; the rest of the colouring stays the host\'s own', () => {
  assert.match(main, /allowedWrite = \/\^\\\/api\\\/book\\\/\[a-f0-9\]\+\\\/\(\?:open\|progress\|layout\|text\|page-count\|annotations\|read-time\|annotated\|metadata\|favorite\|colorize\|colorize-page\|colorize-book\)\$\/\.test\(req\.path\)/, 'the asking is among the few things a connected computer may send');
  const allowed = new RegExp(main.match(/allowedWrite = \/(.+?)\/\.test\(req\.path\)/)[1]);
  assert.ok(allowed.test('/api/book/' + HOST_ID + '/colorize-book')); for (const route of ['/api/book/' + HOST_ID + '/colorize-book/page', '/api/book/' + HOST_ID + '/colorize-book/finish', '/api/books/colorize-book', '/api/colorize-book', '/api/host-downloads']) assert.equal(allowed.test(route), false, route + ' is not for a connected computer');
  const post = main.split('\n').find(line => line.includes("web.post('/api/book/:id/colorize-book',")), get = main.split('\n').find(line => line.includes("web.get('/api/book/:id/colorize-book',"));
  assert.ok(post.includes("res.json(colourJobFor(req, await startBookColouring(b, { auto: false })))") && !post.includes('localRequest'), 'asking: not refused to a connected computer, answered through colourJobFor');
  assert.ok(get.includes("res.json(colourJobFor(req, colourCopies.status(req.params.id)) || { bookId: req.params.id, state: 'none' });") && !get.includes('localRequest'), 'how far: the same');
  assert.ok(main.includes("web.get('/api/colorize-book', (req, res) => { if (!localRequest(req)) return res.sendStatus(403);") && main.includes("web.get('/api/book/:id/colorize-book/have', (req, res) => { if (!localRequest(req)) return res.sendStatus(403);") && main.includes("web.post('/api/book/:id/colorize-book/finish', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403);"), 'every job, the pages kept and the finishing are for the host\'s own window');
  const colourJobFor = new Function('localRequest', main.match(/const colourJobFor = \(req, job\) => [^\n]+?;(?=\n)/)[0] + '\nreturn colourJobFor;')(req => req.local === true);
  const job = { bookId: HOST_ID, state: 'done', done: 24, total: 24, error: '', existing: true, auto: false, dir: 'C:\\Users\\someone\\AppData\\Leaf\\colour\\x', copy: { id: COPY, name: 'Akira 1 (Colorized).cbz', path: 'D:\\Library\\Akira 1 (Colorized).cbz' } };
  assert.equal(colourJobFor({ local: true }, job), job, 'the host\'s own window gets the job as it is');
  const remote = colourJobFor({ local: false }, job); assert.deepEqual(remote, { bookId: HOST_ID, state: 'done', done: 24, total: 24, error: '', existing: true, copy: { id: COPY, name: 'Akira 1 (Colorized).cbz' } }); assert.equal(JSON.stringify(remote).includes('Library'), false, 'no path leaves the host'); assert.equal(JSON.stringify(remote).includes('AppData'), false);
  assert.deepEqual(colourJobFor({ local: false }, { bookId: HOST_ID, state: 'working', done: '3', total: undefined }), { bookId: HOST_ID, state: 'working', done: 3, total: 0, error: '', existing: false, copy: null }); assert.equal(colourJobFor({ local: false }, null), null, 'no job: the route says "none"');
});

test('wired on the connected computer: the line of downloads asks the host through hostColouredCopy, and the program is told hostColour only by a plain true', () => {
  assert.ok(main.includes("check: clientId => hostMonoVerdict(clientId), prepare: (clientId, report, options) => hostColouredCopy(clientId, report, options), onDownloaded:"));
  assert.ok(main.includes("res.json(hostDownloads.start(ids, { colour: req.body?.colour === true, hostColour: req.body?.hostColour === true }));"));
  assert.ok(main.includes("const HOST_COLOUR_POLL_MS = 3000, HOST_COLOUR_TOO_OLD = '") && main.indexOf('const HOST_COLOUR_POLL_MS') < main.indexOf('async function hostColouredCopy(') && main.indexOf('async function hostColouredCopy(') < main.indexOf('const hostDownloads = createHostDownloads({'));
  assert.ok(copySource.includes("hostConn.bytesCall(method, route, method === 'POST' ? Buffer.from('{}') : null, method === 'POST' ? 'application/json' : null, { timeout: 30000, deadline: 60000, maxBytes: 1024 * 1024 })"), 'a small answer, not waited for for ever');
});

test('wired in the window: the two round buttons right after Back, hidden until the page of a collection shows them, an arrow into a tray; they are shown for the books of the host only, and ask for the books of the page', () => {
  const back = html.indexOf('<button id="back-btn"'), all = html.indexOf('<button id="collection-download-all"'), coloured = html.indexOf('<button id="collection-download-colored"'), crumb = html.indexOf('<div class="breadcrumb" id="breadcrumb">');
  assert.ok(back >= 0 && back < all && all < coloured && coloured < crumb, 'Back, Download All Books, Download All Colorized Books, then the breadcrumb'); assert.ok(html.slice(back, all).endsWith('</svg></button>') && html.slice(all, coloured).endsWith('</svg></button>') && html.slice(coloured, crumb).endsWith('</svg></button>'), 'nothing between them');
  assert.match(html.slice(all, coloured), /^<button id="collection-download-all" class="round-download" type="button" title="Download All Books" aria-label="Download All Books of This Collection" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"/);
  assert.match(html.slice(coloured, crumb), /^<button id="collection-download-colored" class="round-download round-download-colored" type="button" title="Download All Colorized Books" aria-label="Download All Colorized Books of This Collection" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"/);
  for (const button of [html.slice(all, coloured), html.slice(coloured, crumb)]) assert.ok(button.includes('<path d="M12 4.5v9.5"/><path d="M7.6 10 12 14.4 16.4 10"/><path d="M5 14.5V19h14v-4.5"/>'), 'the arrow and the tray');
  assert.equal((html.match(/id="collection-download-all"/g) || []).length, 1); assert.equal((html.match(/id="collection-download-colored"/g) || []).length, 1);
  assert.ok(css.includes('.round-download{flex:none;display:grid;place-items:center;width:40px;height:40px;padding:0;border:2px solid var(--muted);border-radius:50%;') && css.includes('.round-download[hidden]{display:none}') && css.includes('.round-download-colored{color:var(--mint);border-color:var(--mint)}'), 'round, and really gone when hidden (display:grid would show it)');
  assert.ok(css.indexOf('.round-download{') > css.length - 1500, 'the rules are the last of the sheet');

  assert.ok(src.includes("import { createBulkActions, hostBooksOf, colourableHostBooksOf } from './bulk-actions.js';"));
  const line = src.split('\n').find(text => text.startsWith('function showCollectionDownloads(books){'));
  const run = ({ local: isLocalApp = true, canDownload = true } = {}) => { const all = { hidden: false }, coloured = { hidden: false }, $ = id => ({ 'collection-download-all': all, 'collection-download-colored': coloured })[id]; const api = new Function('$', 'isLocalApp', 'window', 'hostBooksOf', 'colourableHostBooksOf', 'isColourable', 'let collectionPageBooks=[];' + line + '\nreturn { show: showCollectionDownloads, books: () => collectionPageBooks };')($, isLocalApp, { leaf: canDownload ? { downloadHostBook() {} } : {} }, hostBooksOf, colourableHostBooksOf, isColourable); return { ...api, all, coloured }; };
  const p = run(); p.show([local(1), local(2, 'PDF')]); assert.ok(p.all.hidden && p.coloured.hidden, 'no book of a host (the computer that shares its library): both hidden');
  const mixed = [local(1), remote(2), remote(3, 'EPUB')]; p.show(mixed); assert.deepEqual([p.all.hidden, p.coloured.hidden], [false, false]); assert.equal(p.books(), mixed, 'the books of the page are what a click asks for');
  p.show([remote(3, 'EPUB')]); assert.deepEqual([p.all.hidden, p.coloured.hidden], [false, true], 'an EPUB of the host can be downloaded, not coloured');
  p.show(null); assert.ok(p.all.hidden && p.coloured.hidden, 'another page: both hidden'); assert.deepEqual(p.books(), []);
  const browser = run({ local: false }); browser.show(mixed); assert.ok(browser.all.hidden && browser.coloured.hidden, 'a browser on another computer'); const cannot = run({ canDownload: false }); cannot.show(mixed); assert.ok(cannot.all.hidden && cannot.coloured.hidden, 'a window that cannot download');
  assert.doesNotThrow(() => new Function('$', 'let collectionPageBooks=[];' + line + '\nshowCollectionDownloads([]);')(() => null), 'a page without the buttons');

  const hide = src.indexOf('showCollectionDownloads(null);'), backShown = src.indexOf("$('back-btn').hidden=!showBack;");
  assert.ok(hide > 0 && hide < backShown && backShown - hide < 400, 'every drawing of the page hides them first, just before Back is shown or hidden');
  assert.ok(src.includes("function renderCollectionBrowser(key,books,scope=''){\n  showCollectionDownloads(books);") && src.includes('function renderUserCollectionBooks(collection,books){showCollectionDownloads(books);'), 'the page of a series and the page of a collection made by the person show them for their books');
  assert.ok(src.includes("$('collection-download-all').onclick=()=>bulkActions.downloadAll(()=>collectionPageBooks);$('collection-download-colored').onclick=()=>bulkActions.downloadAllColorized(()=>collectionPageBooks);"));
});
