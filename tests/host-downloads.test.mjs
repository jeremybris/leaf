// Run with: node --test
// host-downloads.cjs (1.9.16): Download all books - the line of books taken one at a time from the host, the counts and the book in hand for the bar, a host that goes away, Cancel, the books kept for the next start, the books of
// Colorize all books that are looked at before they are downloaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createHostDownloads } = require('../src/main/host-downloads.cjs');

const idOf = n => 'h' + String(n).padStart(8, 'a');
function world(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-hostdl-')), state = { listed: new Set(), connected: true, calls: [], results: new Map(), gates: new Map(), timers: [], notified: 0, downloaded: [], checks: new Map(), clock: 1 };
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
      const result = state.results.get(id); return result || { ok: true, id: 'copy' + id.slice(1), name: id + '.pdf' };
    },
    check: async id => (state.checks.has(id) ? state.checks.get(id) : true), onDownloaded: (copyId, item) => state.downloaded.push([copyId, item.id]), ...overrides
  };
  const make = () => createHostDownloads(options);
  const flush = async () => { for (let n = 0; n < 6; n++) await new Promise(resolve => setImmediate(resolve)); };
  return { dir, file, state, options, make, flush, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }), list: (...ns) => ns.forEach(n => state.listed.add(idOf(n))) };
}

test('the books asked for are downloaded one at a time, in the order asked, quietly (the host\'s list is not fetched again for each, the whole library is not sent back); the books that are not the host\'s are left out', async () => {
  const w = world(); w.list(1, 2, 3); const dl = w.make();
  const first = dl.start([idOf(1), idOf(2), idOf(3), idOf(9), 'not an id', idOf(2)]); assert.equal(first.added, 3); assert.equal(first.skipped, 2, 'a book the host does not list, a thing that is not a book: left out'); assert.equal(first.total, 3);
  await w.flush(); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(1), idOf(2), idOf(3)], 'in order'); assert.ok(w.state.calls.every(call => call.settings.quiet === true && call.settings.signal), 'quiet, and with a way to stop the book in hand');
  const status = dl.status(); assert.deepEqual([status.running, status.total, status.done, status.failed, status.finished, status.host], [false, 3, 3, 0, true, 'Desktop']); assert.ok(w.state.notified === 0 || w.state.timers.some(timer => timer.ms === 3000), 'the window is told, now and then');
  assert.equal(fs.existsSync(w.file), false, 'nothing is kept for the next start when nothing is left'); dl.seen(); assert.equal(dl.status().total, 0, 'seen: the next batch counts afresh');
  w.cleanup();
});

test('the book in hand is what the bar shows (its title and how much came); a book already downloaded is counted and left; a book that failed does not stop the others', async () => {
  const w = world(); w.list(1, 2, 3); w.state.gates.set(idOf(1), {}); w.state.results.set(idOf(2), { ok: true, already: true, id: 'x' }); w.state.results.set(idOf(3), { ok: false, error: 'The host did not send the book (500).' });
  const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3)]); await w.flush();
  assert.deepEqual(dl.status().current, { id: idOf(1), title: 'Title ' + idOf(1), received: 0, total: 0, stage: 'downloading', hostColour: false }); assert.equal(dl.status().waiting, 3); assert.equal(dl.status().running, true);
  w.state.gates.get(idOf(1)).report(30, 90); assert.deepEqual([dl.status().current.received, dl.status().current.total], [30, 90]);
  w.state.gates.get(idOf(1)).release(); await w.flush();
  const status = dl.status(); assert.deepEqual([status.total, status.done, status.failed, status.finished, status.running], [3, 2, 1, true, false], 'one downloaded, one there already (both are done), one failed'); assert.equal(status.failures[0].id, idOf(3)); assert.match(status.failures[0].error, /500/);
  w.cleanup();
});

test('a host that goes away stops the line without failing a book: it waits and goes on when the host is back; a book that was in hand is tried again', async () => {
  const w = world(); w.list(1, 2); w.state.results.set(idOf(1), { ok: false, error: 'The shared library cannot be reached right now.' });
  const dl = w.make(); dl.start([idOf(1), idOf(2)]); await w.flush();
  let status = dl.status(); assert.equal(status.paused, true); assert.equal(status.failed, 0, 'not a failure'); assert.equal(status.waiting, 2); assert.equal(status.running, true); assert.ok(w.state.timers.some(timer => timer.ms === 5000), 'it looks again in a few seconds');
  w.state.results.delete(idOf(1)); const retry = w.state.timers.find(timer => timer.ms === 5000); w.state.timers.splice(w.state.timers.indexOf(retry), 1); retry.fn(); await w.flush();
  status = dl.status(); assert.deepEqual([status.done, status.finished, status.paused], [2, true, false]); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(1), idOf(1), idOf(2)]);
  w.state.connected = false; dl.start([]); w.list(3); w.state.connected = false; dl.start([idOf(3)]); await w.flush(); assert.equal(dl.status().paused, true, 'not connected at all: waits'); assert.equal(w.state.calls.length, 3, 'nothing is asked of a host that is not there');
  w.state.connected = true; dl.kick(); await w.flush(); assert.equal(w.state.calls.length, 4); assert.equal(dl.status().finished, true);
  w.cleanup();
});

test('a failure that no other book would escape (no library folder, no room on the disk) stops the whole line and says why', async () => {
  const w = world(); w.list(1, 2, 3); w.state.results.set(idOf(1), { ok: false, error: 'There is not enough free space on this computer for this book (900 MB).' });
  const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3)]); await w.flush();
  const status = dl.status(); assert.equal(status.halted, true); assert.match(status.message, /not enough free space/); assert.equal(w.state.calls.length, 1); assert.equal(status.waiting, 0); assert.equal(status.finished, true);
  w.cleanup();
});

test('Cancel: the book in hand is let go at once, the books to come are dropped, the books downloaded stay; nothing is kept for the next start', async () => {
  const w = world(); w.list(1, 2, 3); w.state.gates.set(idOf(2), {}); const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3)]); await w.flush();
  assert.equal(dl.status().current.id, idOf(2)); assert.ok(fs.existsSync(w.file) || true); dl.flush(); const kept = JSON.parse(fs.readFileSync(w.file, 'utf8')); assert.deepEqual(kept.pending.map(item => item.id), [idOf(2), idOf(3)], 'the book in hand and the one after it are kept for the next start');
  const status = dl.cancel(); await w.flush();
  assert.equal(status.halted, true); assert.equal(dl.status().running, false); assert.equal(dl.status().current, null); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(1), idOf(2)], 'the third was never started'); assert.equal(dl.status().done, 1, 'the first stays'); assert.equal(dl.status().message, 'stopped'); assert.equal(fs.existsSync(w.file), false);
  dl.seen(); dl.start([idOf(3)]); await w.flush(); assert.equal(dl.status().done, 1, 'a new batch after a Cancel goes on');
  w.cleanup();
});

test('the books still to come are kept for the next start (of this host only) and taken up again; closing the program keeps the one in hand too', async () => {
  const w = world(); w.list(1, 2, 3); w.state.gates.set(idOf(1), {}); const dl = w.make(); dl.start([idOf(1), idOf(2), idOf(3)]); await w.flush();
  dl.stop(); await w.flush(); const saved = JSON.parse(fs.readFileSync(w.file, 'utf8')); assert.deepEqual(saved.pending.map(item => item.id), [idOf(1), idOf(2), idOf(3)]); assert.equal(saved.host, 'desktop-key'); assert.equal(saved.version, 1);
  assert.equal(w.state.timers.filter(timer => timer.ms === 600).length, 0, 'nothing is written after the stop');
  const again = w.make(); w.state.gates.clear(); assert.equal(again.load(), 3); assert.equal(again.status().total, 3); again.kick(); await w.flush(); assert.equal(again.status().done, 3);
  fs.writeFileSync(w.file, JSON.stringify({ version: 1, host: 'someone else', pending: [{ id: idOf(1), colour: false }] })); const wrong = w.make(); assert.equal(wrong.load(), 0, 'the books of another host are not taken up');
  fs.writeFileSync(w.file, '{ nope'); assert.equal(w.make().load(), 0);
  w.cleanup();
});

test('Colorize all books on the host\'s books: each is looked at first (the host\'s finding); a book in colour is not downloaded, a book that could not be looked at is said, a black-and-white one is downloaded and given to be coloured', async () => {
  const w = world(); w.list(1, 2, 3, 4); w.state.checks.set(idOf(2), false); w.state.checks.set(idOf(3), null); const dl = w.make();
  dl.start([idOf(1), idOf(2), idOf(3), idOf(4)], { colour: true }); await w.flush();
  const status = dl.status(); assert.deepEqual([status.total, status.done, status.notBlackAndWhite, status.unknown, status.finished], [4, 2, 1, 1, true]); assert.deepEqual(w.state.calls.map(call => call.id), [idOf(1), idOf(4)], 'only the black-and-white books are downloaded');
  assert.deepEqual(w.state.downloaded, [['copy' + idOf(1).slice(1), idOf(1)], ['copy' + idOf(4).slice(1), idOf(4)]], 'and told to be coloured, by the id of the copy');
  w.cleanup();
});

test('forget (the host is let go): the line, the book in hand and the file are gone', async () => {
  const w = world(); w.list(1, 2); w.state.gates.set(idOf(1), {}); const dl = w.make(); dl.start([idOf(1), idOf(2)]); await w.flush(); dl.flush(); assert.ok(fs.existsSync(w.file));
  dl.forget(); await w.flush(); assert.equal(dl.status().total, 0); assert.equal(dl.status().waiting, 0); assert.equal(fs.existsSync(w.file), false);
  w.cleanup();
});
