// Run with: node --test
// favorite-work.cjs (1.9.16): the scheduler of the work done in the background on the books that are given a heart (and the books to be coloured all together): what it asks for and in which order, what it never asks for, what survives a
// closing of the program (the ledger, with a running step asked for again), failures and their waits, the heart taken away and given again, a replaced file, the copy that stands in for a book, the room on the disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createFavoriteWork, planOf, isMonochrome, fingerprintOf, RETRY_MS } = require('../src/main/favorite-work.cjs');

const idOf = n => ('a' + String(n)).padEnd(20, '0');
// The world the scheduler sees: books, hearts, findings kept, a line of work, the colouring, the clock.
function world(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-favwork-')), state = { clock: 1000000, books: new Map(), hearts: new Map(), kept: new Map(), asked: [], pending: 0, coloured: new Set(), colourJobs: new Map(), colourStarted: [], timers: [], standIns: new Map(), free: null, ready: true, nextItem: 1 };
  const add = (n, extra = {}) => { const book = { id: idOf(n), title: 'Book ' + n, filename: 'book' + n + '.pdf', format: 'PDF', bytes: 1000 + n, modified: 5000 + n, path: path.join(dir, 'book' + n + '.pdf'), pageCount: 20, ...extra }; state.books.set(book.id, book); return book; };
  const heart = (n, at = state.clock) => { state.hearts.set(idOf(n), at); };
  const file = path.join(dir, 'favorite-work.json');
  const options = {
    file, now: () => state.clock, log: () => {}, startDelayMs: 0, tickMs: 1000,
    setTimer: (fn, ms) => { const timer = { fn, ms, unref() {} }; state.timers.push(timer); return timer; }, clearTimer: timer => { const at = state.timers.indexOf(timer); if (at >= 0) state.timers.splice(at, 1); },
    favorites: () => [...state.hearts].map(([id, favoriteAt]) => ({ book: state.books.get(id), favoriteAt })).filter(item => item.book),
    current: id => state.books.get(id) || null, standIn: book => state.standIns.get(book.id) || book, isColoured: book => /\(in colour/.test(book.path || ''),
    findings: { ask: job => { const item = { id: state.nextItem++, ...job }; state.asked.push(item); return item; }, get: async (id, kind) => state.kept.get(id + '|' + kind) || null, pending: () => state.pending },
    colour: { start: async (book, opts) => { state.colourStarted.push({ id: book.id, opts }); const job = { bookId: book.id, state: 'queued' }; state.colourJobs.set(book.id, job); return job; }, status: id => state.colourJobs.get(id) || null },
    freeSpace: async () => state.free, ready: () => state.ready, ...overrides
  };
  const make = () => createFavoriteWork(options);
  // a job of the worker that ends well: the finding is kept, the scheduler is told, the moment after is waited for
  const finish = async (work, item, value = {}) => { state.kept.set(item.bookId + '|' + item.kind, { value }); work.jobDone(item, null); for (const timer of [...state.timers]) { if (timer.ms === 1500) { state.timers.splice(state.timers.indexOf(timer), 1); await timer.fn(); await new Promise(resolve => setImmediate(resolve)); } } };
  return { dir, file, state, add, heart, options, make, finish, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('the kinds a book is looked at for: a PDF its contents and puzzles, a comic its contents and puzzles, a picture only its colour, any other book nothing; black and white as the reader decides', () => {
  assert.deepEqual(planOf({ format: 'PDF' }), { mono: 'mono', index: 'pdf-index', puzzle: 'puzzle' }); assert.deepEqual(planOf({ format: 'CBZ' }), { mono: 'mono', index: 'comic-index', puzzle: 'puzzle' }); assert.deepEqual(planOf({ format: 'PNG' }), { mono: 'mono' });
  assert.equal(planOf({ format: 'EPUB' }), null); assert.equal(planOf(null), null);
  assert.equal(isMonochrome([true, true, false, false]), true); assert.equal(isMonochrome([true, false, false, false]), false); assert.equal(isMonochrome([true, null, null]), true, 'two pages that could not be read do not count'); assert.equal(isMonochrome([]), false); assert.equal(isMonochrome(undefined), false);
  assert.equal(fingerprintOf({ bytes: 5, modified: 7 }), '5|7');
});

test('a book given a heart is looked at, its contents found, its puzzles found - one thing at a time, the newest heart first - and a book already in the line of work waits for it', async () => {
  const w = world(); const a = w.add(1), b = w.add(2); w.heart(1, 100); w.heart(2, 200);
  const work = w.make(); work.load();
  w.state.pending = 1; await work.tick(); assert.equal(w.state.asked.length, 0, 'the worker has other work: the favorites do not queue behind it, nor hold it up');
  w.state.pending = 0; await work.tick();
  assert.deepEqual(w.state.asked.map(item => [item.bookId, item.kind]), [[b.id, 'mono']], 'the newest heart first, the colour look first of its steps');
  await work.tick(); assert.equal(w.state.asked.length, 1, 'one at a time: nothing more is asked until the job is done');
  await w.finish(work, w.state.asked[0], { verdicts: [true, true, true, true] }); assert.equal(work.ledger().books[b.id].bw, true); assert.equal(work.ledger().books[b.id].steps.mono.state, 'done');
  await work.tick(); await w.finish(work, w.state.asked[1]); await work.tick(); await w.finish(work, w.state.asked[2]);
  assert.deepEqual(w.state.asked.map(item => [item.bookId, item.kind]), [[b.id, 'mono'], [b.id, 'pdf-index'], [b.id, 'puzzle']], 'mono, contents, puzzles');
  await work.tick(); assert.deepEqual(w.state.asked.at(-1).bookId, a.id, 'then the next book');
  assert.equal(work.status().working.id, a.id); assert.equal(work.status().favorites, 2);
  w.cleanup();
});

test('books that already had a heart when this came are looked at but not coloured; a book that is given a heart afterwards is; the earlier ones are coloured when the person says so', async () => {
  const w = world(); const old = w.add(1); w.heart(1, 100);
  const work = w.make(); work.load(); await work.tick();   // (the first look: the earlier hearts are the baseline)
  for (const kind of ['mono', 'pdf-index', 'puzzle']) { const item = w.state.asked.at(-1); assert.equal(item.kind, kind); await w.finish(work, item, { verdicts: [true, true, true] }); await work.tick(); }
  assert.equal(work.ledger().books[old.id].baseline, true); assert.equal(w.state.colourStarted.length, 0, 'an earlier favorite is not coloured of itself'); assert.equal(work.status().earlier, 1);
  const fresh = w.add(2); w.heart(2, 300); await work.tick();   // a heart given now
  assert.equal(work.ledger().books[fresh.id].baseline, false);
  for (const kind of ['mono', 'pdf-index', 'puzzle']) { const item = w.state.asked.at(-1); assert.equal(item.bookId, fresh.id); assert.equal(item.kind, kind); await w.finish(work, item, { verdicts: [true, true, true] }); await work.tick(); }
  assert.deepEqual(w.state.colourStarted, [{ id: fresh.id, opts: { auto: true } }], 'the new favorite is coloured (it is black and white), as an automatic job');
  assert.equal(work.adoptEarlier(), 1); await work.tick();
  assert.equal(w.state.colourStarted.length, 1, 'one colouring is running at a time');
  w.state.colourJobs.get(fresh.id).state = 'done'; await work.tick(); await work.tick();
  assert.deepEqual(w.state.colourStarted.map(item => item.id), [fresh.id, old.id], 'the earlier favorite after it, once the person asked');
  w.cleanup();
});

test('a book in colour is never coloured, a book that cannot be coloured is skipped, an EPUB is not looked at at all', async () => {
  const w = world(); const colour = w.add(1), epub = w.add(2, { format: 'EPUB' }), text = w.add(3); w.heart(1, 300); w.heart(2, 200); w.heart(3, 100);
  const work = w.make(); work.load(); work.refresh();
  for (const entry of Object.values(work.ledger().books)) entry.baseline = false;
  await work.tick(); const first = w.state.asked.at(-1); assert.equal(first.bookId, colour.id);
  await w.finish(work, first, { verdicts: [false, false, false, false] }); work.ledger().books[colour.id].steps.index = { state: 'done', tries: 0, nextAt: 0, error: '' }; work.ledger().books[colour.id].steps.puzzle = { state: 'done', tries: 0, nextAt: 0, error: '' };
  await work.tick(); assert.equal(w.state.asked.at(-1).bookId, text.id, 'the next book: a colour book has nothing to colour');
  assert.equal(work.ledger().books[epub.id].steps.mono.state, 'skipped'); assert.ok(!w.state.asked.some(item => item.bookId === epub.id), 'nothing is asked for an EPUB');
  work.jobsLost([w.state.asked.at(-1)]); for (const name of ['mono', 'index', 'puzzle']) work.ledger().books[text.id].steps[name] = { state: 'done', tries: 0, nextAt: 0, error: '' }; work.ledger().books[text.id].bw = false;
  await work.tick(); assert.equal(work.ledger().books[colour.id].steps.colour.state, 'skipped'); assert.equal(work.ledger().books[text.id].steps.colour.state, 'skipped'); assert.equal(w.state.colourStarted.length, 0, 'nothing is coloured');
  w.cleanup();
});

test('the ledger is a file of its own: written whole, read again by the next start; a step that was running is asked for again; the hearts, not the ledger, say what is wanted', async () => {
  const w = world(); const a = w.add(1); w.heart(1, 100);
  const work = w.make(); work.load(); await work.tick(); assert.equal(work.ledger().books[a.id].steps.mono.state, 'running'); work.flush();
  assert.ok(fs.existsSync(w.file)); const saved = JSON.parse(fs.readFileSync(w.file, 'utf8')); assert.equal(saved.version, 1); assert.equal(saved.books[a.id].steps.mono.state, 'running'); assert.ok(!fs.readdirSync(w.dir).some(name => /\.tmp$/.test(name)), 'no temporary file is left');
  /* the program closed in the middle of it, and started again */
  const again = w.make(); again.load(); assert.equal(again.ledger().books[a.id].steps.mono.state, 'pending', 'asked for again, not counted as a failure'); assert.equal(again.ledger().books[a.id].steps.mono.tries, 0); assert.equal(again.ledger().books[a.id].baseline, true, 'and what was an earlier favorite still is');
  w.state.asked.length = 0; await again.tick(); assert.deepEqual(w.state.asked.map(item => item.kind), ['mono']);
  fs.writeFileSync(w.file, '{ not json'); const broken = w.make(); broken.load(); assert.deepEqual(broken.ledger().books, {}, 'a damaged file is a new ledger, the work is found again from the hearts');
  fs.writeFileSync(w.file, JSON.stringify({ version: 99, books: { x: 1 } })); const future = w.make(); future.load(); assert.deepEqual(future.ledger().books, {});
  w.cleanup();
});

test('a step that fails is tried again later (5 minutes, then 30), the third failure is the last, and a failure never holds up the other books', async () => {
  const w = world(); const a = w.add(1), b = w.add(2); w.heart(1, 200); w.heart(2, 100);
  const work = w.make(); work.load(); await work.tick(); const item = w.state.asked.at(-1); assert.equal(item.bookId, a.id);
  work.jobDone(item, 'the page could not be read'); assert.equal(work.ledger().books[a.id].steps.mono.state, 'pending'); assert.equal(work.ledger().books[a.id].steps.mono.tries, 1); assert.equal(work.ledger().books[a.id].steps.mono.nextAt, w.state.clock + RETRY_MS[0]);
  await work.tick(); assert.equal(w.state.asked.at(-1).bookId, b.id, 'the other book goes on while this one waits');
  await w.finish(work, w.state.asked.at(-1), { verdicts: [true] }); await work.tick(); await w.finish(work, w.state.asked.at(-1)); await work.tick(); await w.finish(work, w.state.asked.at(-1));
  w.state.clock += RETRY_MS[0] + 1; await work.tick(); assert.equal(w.state.asked.at(-1).bookId, a.id, 'after the wait it is asked for again');
  work.jobDone(w.state.asked.at(-1), 'again'); assert.equal(work.ledger().books[a.id].steps.mono.nextAt, w.state.clock + RETRY_MS[1]);
  w.state.clock += RETRY_MS[1] + 1; await work.tick(); work.jobDone(w.state.asked.at(-1), 'and again'); assert.equal(work.ledger().books[a.id].steps.mono.state, 'failed', 'the third time is the last');
  const monoAsks = () => w.state.asked.filter(item => item.bookId === a.id && item.kind === 'mono').length; assert.equal(monoAsks(), 3); assert.equal(work.status().failed, 1);
  w.state.clock += 1e9; await work.tick(); assert.equal(w.state.asked.at(-1).kind, 'pdf-index', 'the look at the colour failed: the contents of the same book are found all the same'); assert.equal(monoAsks(), 3, 'and a step that failed is not tried again (until the file is replaced or the person asks)');
  work.jobsLost([w.state.asked.at(-1)]); assert.equal(work.recheck(), 2, 'asking to look at the favorites again begins them anew'); assert.equal(work.ledger().books[a.id].steps.mono, undefined);
  w.cleanup();
});

test('a job that ends without keeping what it was asked for counts as a failure; a worker that went is not the book\'s fault; a job nobody answered is given up after a long time', async () => {
  const w = world(); const a = w.add(1); w.heart(1, 100);
  const work = w.make(); work.load(); await work.tick(); const item = w.state.asked.at(-1);
  work.jobDone(item, null); for (const timer of [...w.state.timers]) if (timer.ms === 1500) { await timer.fn(); await new Promise(resolve => setImmediate(resolve)); }
  assert.equal(work.ledger().books[a.id].steps.mono.tries, 1, 'done, but nothing was kept: not a success'); assert.equal(work.ledger().books[a.id].steps.mono.state, 'pending');
  w.state.clock += RETRY_MS[0] + 1; await work.tick(); const second = w.state.asked.at(-1); work.jobsLost([second]); assert.equal(work.ledger().books[a.id].steps.mono.state, 'pending'); assert.equal(work.ledger().books[a.id].steps.mono.tries, 1, 'the window went: asked for again, no failure counted');
  await work.tick(); const third = w.state.asked.at(-1); w.state.clock += 26 * 60 * 1000; await work.tick(); assert.equal(work.ledger().books[a.id].steps.mono.tries, 2, 'no answer for 25 minutes: given up for now'); assert.equal(work.inflight(), null); assert.ok(third);
  w.cleanup();
});

test('a heart taken away stops the asking and keeps everything that was found; given again, the book is a new favorite (and is coloured); a replaced file begins again; a book gone from the library is forgotten', async () => {
  const w = world(); const a = w.add(1); w.heart(1, 100);
  const work = w.make(); work.load(); await work.tick(); await w.finish(work, w.state.asked.at(-1), { verdicts: [true, true, true] });
  w.state.hearts.delete(a.id); const before = w.state.asked.length; await work.tick(); await work.tick(); assert.equal(w.state.asked.length, before, 'the heart is gone: nothing more is asked for'); assert.equal(work.ledger().books[a.id].heart, false); assert.equal(work.ledger().books[a.id].steps.mono.state, 'done', 'what was found is not undone'); assert.ok(w.state.kept.has(a.id + '|mono'), 'the caches stay');
  assert.equal(work.ledger().books[a.id].baseline, false);
  w.state.hearts.set(a.id, w.state.clock + 5); await work.tick(); assert.equal(work.ledger().books[a.id].heart, true); assert.equal(w.state.asked.at(-1).kind, 'pdf-index', 'it goes on with what was not done');
  a.modified += 1; await work.tick(); assert.deepEqual(work.ledger().books[a.id].steps, { }, 'the file was replaced: its findings are not these');
  w.state.books.delete(a.id); w.state.hearts.delete(a.id); await work.tick(); assert.equal(work.ledger().books[a.id], undefined);
  w.cleanup();
});

test('the colouring: asked for as an automatic job when a book is black and white; followed to its end (done, already in colour, cut short, failed); the room on the disk is looked at; the worker that went is not a failure', async () => {
  const w = world(); const a = w.add(1, { bytes: 10 * 1024 * 1024 }), b = w.add(2); w.heart(1, 200); w.heart(2, 100);
  const work = w.make(); work.load(); work.refresh(); for (const entry of Object.values(work.ledger().books)) { entry.baseline = false; entry.bw = true; for (const name of ['mono', 'index', 'puzzle']) entry.steps[name] = { state: 'done', tries: 0, nextAt: 0, error: '' }; }
  w.state.free = 1024 ** 3; await work.tick(); assert.equal(w.state.colourStarted.length, 0, 'not enough room on the disk: it waits'); assert.match(work.ledger().books[a.id].steps.colour.error, /room/); assert.ok(work.ledger().books[a.id].steps.colour.nextAt > w.state.clock);
  w.state.free = 50 * 1024 ** 3; w.state.clock += 61 * 60 * 1000; await work.tick(); assert.deepEqual(w.state.colourStarted, [{ id: a.id, opts: { auto: true } }]); assert.equal(work.status().working.step, 'colouring');
  await work.tick(); assert.equal(w.state.colourStarted.length, 1, 'while it runs nothing else is started');
  w.state.colourJobs.get(a.id).state = 'interrupted'; await work.tick(); assert.equal(work.ledger().books[a.id].steps.colour.tries, 0, 'cut short: not a failure'); assert.equal(w.state.colourStarted.length, 2, 'asked for again at once: it goes on from the pages kept (colour-copies.cjs)');
  w.state.colourJobs.get(a.id).state = 'done'; await work.tick(); assert.equal(work.ledger().books[a.id].steps.colour.state, 'done');
  await work.tick(); assert.equal(w.state.colourStarted.at(-1).id, b.id); w.state.colourJobs.get(b.id).state = 'failed'; w.state.colourJobs.get(b.id).error = 'no model'; await work.tick(); assert.equal(work.ledger().books[b.id].steps.colour.tries, 1); assert.equal(work.ledger().books[b.id].steps.colour.state, 'pending');
  w.cleanup();
});

test('the findings of an original are given to the copy that stands in for it (a coloured copy, a copy with pen markings), once, and not to a copy whose pages were changed', async () => {
  const w = world(); const a = w.add(1), copy = w.add(2, { path: path.join(w.dir, 'book1 (in colour).pdf'), filename: 'book1 (in colour).pdf' }), changed = w.add(3, { pageCount: 19, path: path.join(w.dir, 'book1 (with pen markings).pdf') });
  w.heart(1, 100); const work = w.make(); work.load(); work.refresh(); work.ledger().books[a.id].baseline = true;
  for (const name of ['mono', 'index', 'puzzle']) work.ledger().books[a.id].steps[name] = { state: 'done', tries: 0, nextAt: 0, error: '' };
  w.state.standIns.set(a.id, copy); await work.tick(); const job = w.state.asked.at(-1); assert.deepEqual([job.bookId, job.kind, job.original.id, job.key], [copy.id, 'copy-findings', a.id, copy.id + '|copy-findings']);
  work.jobDone(job, null); assert.equal(work.ledger().books[a.id].synced[copy.id], undefined); for (const timer of [...w.state.timers]) if (timer.ms === 1500) { await timer.fn(); await new Promise(resolve => setImmediate(resolve)); }
  assert.equal(work.ledger().books[a.id].synced[copy.id], true); const count = w.state.asked.length; await work.tick(); assert.equal(w.state.asked.length, count, 'once');
  w.state.standIns.set(a.id, changed); await work.tick(); assert.equal(w.state.asked.length, count, 'pages changed: nothing is given'); assert.equal(work.ledger().books[a.id].synced[changed.id], true);
  w.cleanup();
});

test('colouring books together (Colorize all books): they are queued for good, one at a time, after the cheap work; the batch is counted (done, already in colour, failed); only books that can be coloured', async () => {
  const w = world(); const a = w.add(1), b = w.add(2), epub = w.add(3, { format: 'EPUB' }), remote = w.add(4, { remote: true });
  const work = w.make(); work.load();
  assert.deepEqual(work.addColour([a.id, b.id, epub.id, remote.id, 'ffffffffffffffffffff']), { added: 2, already: 0, skipped: 3 }); assert.deepEqual(work.addColour([a.id]), { added: 0, already: 1, skipped: 0 });
  await work.tick(); assert.deepEqual(w.state.colourStarted.map(item => item.id), [a.id], 'first come, first served'); assert.deepEqual(work.status().bulk, { total: 2, done: 0, inColour: 0, failed: 0, startedAt: w.state.clock, active: true });
  work.flush(); const again = w.make(); again.load(); assert.deepEqual(Object.keys(again.ledger().bulk).sort(), [a.id, b.id].sort(), 'the books given to be coloured survive a closing of the program');
  w.state.colourJobs.get(a.id).state = 'in-colour'; await work.tick(); await work.tick(); w.state.colourJobs.get(b.id).state = 'done'; await work.tick();
  assert.deepEqual(work.status().bulk, { total: 2, done: 1, inColour: 1, failed: 0, startedAt: w.state.clock, active: false }); assert.deepEqual(w.state.colourStarted.map(item => item.id), [a.id, b.id]);
  work.clearBatch(); assert.equal(work.status().bulk, null);
  const c = w.add(5); work.addColour([c.id]); assert.equal(work.status().bulk.total, 1, 'a new batch starts counting afresh');
  w.cleanup();
});

test('the person can switch it off; nothing runs while the program is not ready (a connected computer\'s request holds the library); a quit writes the ledger', async () => {
  const w = world(); const a = w.add(1); w.heart(1, 100);
  const work = w.make(); work.load(); assert.equal(work.setEnabled(false), false); await work.tick(); assert.equal(w.state.asked.length, 0, 'switched off'); assert.equal(work.status().enabled, false);
  work.setEnabled(true); w.state.ready = false; await work.tick(); assert.equal(w.state.asked.length, 0, 'not ready'); w.state.ready = true; await work.tick(); assert.equal(w.state.asked.length, 1);
  work.stop(); const saved = JSON.parse(fs.readFileSync(w.file, 'utf8')); assert.equal(saved.enabled, true); assert.ok(saved.books[a.id]); assert.equal(saved.books[a.id].steps.mono.state, 'running', 'the ledger is written at the quit; a running step is asked for again at the next start');
  await work.tick(); assert.equal(w.state.asked.length, 1, 'stopped for good');
  w.cleanup();
});

test('a failure inside the scheduler cools it down instead of making it loop', async () => {
  const w = world({ colour: { start: async () => { throw new Error('boom'); }, status: () => null } }); const a = w.add(1); w.heart(1, 100);
  const work = w.make(); work.load(); work.refresh(); const entry = work.ledger().books[a.id]; entry.baseline = false; entry.bw = true; for (const name of ['mono', 'index', 'puzzle']) entry.steps[name] = { state: 'done', tries: 0, nextAt: 0, error: '' };
  await work.tick(); assert.equal(w.state.asked.length, 0); await work.tick(); await work.tick(); assert.equal(work.inflight(), null);
  w.cleanup();
});

test('while the book on screen works for itself nothing new is begun and what is in hand is not called unanswered; its jobs are the background\'s; when the book on screen is done the work goes on (1.9.19)', async () => {
  const reading = { on: false }, w = world({ foregroundBusy: () => reading.on }); w.add(1); w.heart(1, 100); const work = w.make(); work.load();
  reading.on = true; await work.tick(); assert.equal(w.state.asked.length, 0, 'nothing is begun while the book on screen works');
  reading.on = false; await work.tick(); assert.equal(w.state.asked.length, 1); assert.equal(w.state.asked[0].background, true, 'a job of the background: the hidden window waits for the book on screen before each page');
  reading.on = true; w.state.clock += 5000; await work.tick(); w.state.clock += 40 * 60 * 1000; await work.tick(); assert.equal(work.inflight()?.name, 'mono', 'forty minutes of waiting for the book on screen is not "the work was not answered"');
  reading.on = false; await work.tick(); assert.ok(work.inflight(), 'it was waited for, not given up'); w.state.clock += 20 * 60 * 1000; await work.tick(); assert.ok(work.inflight(), 'the wait does not count against it: twenty minutes of its own');
  w.state.clock += 10 * 60 * 1000; await work.tick(); assert.equal(work.inflight(), null, 'a step that is not answered in its own time (25 minutes) is still given up'); w.cleanup();
});
