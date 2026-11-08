'use strict';
// Work done in the background on the books that are given a heart (1.9.16), and on the books the person asks to have coloured (Colorize all books).
//
// A book with a heart is: looked at to see whether it is black and white (the finding `mono`), its contents and chapters found (`pdf-index` for a PDF, `comic-index` for a comic), whether it is a puzzle book and where the answers
// of its puzzles are found (`puzzle`), and, when it is black and white, coloured whole (the colouring of 1.8.87: a copy "<name> (in colour)" that stands in for it). Every one of these is a process that was there before: this only
// asks for them, one at a time, in the background, with the hidden worker window of the findings (findings.cjs, main.cjs) doing the work. When the colouring has made a copy that stands in for the book, the findings of the original
// are handed to the copy (the job `copy-findings`), which is the book the person will open.
//
// The list of what is to be done is not stored as a queue: it is worked out again, from the hearts (this computer's and its connected computers' profiles, whatever way a heart came) and from a small ledger that keeps only what
// cannot be worked out: which steps are finished for which file (a replaced file starts again), how often a step failed and when it may be tried again, the books given to be coloured, and the choice of the person. The ledger
// is a file of its own (favorite-work.json), written whole and put in place (never in library.json). A step that was running when the program was closed is simply asked for again at the next start; each process keeps what
// it did itself (a finding is kept when it is whole, a coloured page is kept when it is whole and the colouring goes on from the pages that are there), so nothing is lost or damaged by closing the program, and
// the work goes on where it was left. Taking the heart away stops asking for more; what was found and made stays.
//
// The books that already had a heart when this came are looked at and have their contents and puzzles found, but are not coloured unless the person says so (adoptEarlier): colouring takes hours of the graphics card and room on the disk.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LEDGER_VERSION = 1, TICK_MS = 10000, START_DELAY_MS = 45000, STALE_MS = 25 * 60 * 1000, SPACE_RETRY_MS = 60 * 60 * 1000, RETRY_MS = [5 * 60 * 1000, 30 * 60 * 1000], MIN_FREE_BYTES = 3 * 1024 ** 3, JOB_AGE_MS = 6 * 60 * 60 * 1000;
const ARCHIVES = new Set(['CBR', 'CBZ', 'ZIP', 'RAR', 'RAR5', '7Z']), PICTURES = new Set(['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF']);
const FINAL = new Set(['done', 'skipped', 'failed']);

// The findings asked for a kind of book: a PDF's contents, a comic's contents, whether it is a puzzle book; a picture is only looked at for colour; any other book (EPUB, MOBI...) has nothing to find this way.
const planOf = book => book && book.format === 'PDF' ? { mono: 'mono', index: 'pdf-index', puzzle: 'puzzle' } : book && ARCHIVES.has(book.format) ? { mono: 'mono', index: 'comic-index', puzzle: 'puzzle' } : book && PICTURES.has(book.format) ? { mono: 'mono' } : null;
const colourableFormat = book => Boolean(book && (book.format === 'PDF' || ARCHIVES.has(book.format) || PICTURES.has(book.format)));
// A book is black and white when two (or half) of the pages looked at are (colorize.js bookIsMonochrome).
function isMonochrome(verdicts) { const list = (Array.isArray(verdicts) ? verdicts : []).filter(v => typeof v === 'boolean'); if (!list.length) return false; return list.filter(Boolean).length >= Math.min(2, Math.ceil(list.length / 2)); }
const fingerprintOf = book => (Number(book && book.bytes) || 0) + '|' + (Number(book && book.modified) || 0);
const emptyLedger = () => ({ version: LEDGER_VERSION, enabled: true, baselineTaken: false, books: {}, bulk: {}, batch: null });
const newStep = () => ({ state: 'pending', tries: 0, nextAt: 0, error: '' });

function createFavoriteWork({ file, now = Date.now, log = () => {}, favorites, current, standIn, isColoured, findings, colour, freeSpace = async () => null, ready = () => true, foregroundBusy = () => false, setTimer = setTimeout, clearTimer = clearTimeout, startDelayMs = START_DELAY_MS, tickMs = TICK_MS } = {}) {
  let ledger = emptyLedger(), inflight = null, ticking = false, tickTimer = null, saveTimer = null, started = false, stopped = false, coolUntil = 0;

  // ---- the ledger: a file of its own, written whole and put in place
  function sanitize(saved) {
    const out = emptyLedger(); if (!saved || typeof saved !== 'object' || saved.version !== LEDGER_VERSION) return out;
    out.enabled = saved.enabled !== false; out.baselineTaken = saved.baselineTaken === true;
    for (const [id, entry] of Object.entries(saved.books && typeof saved.books === 'object' ? saved.books : {})) {
      if (!/^[a-f0-9]{8,64}$/.test(id) || !entry || typeof entry !== 'object') continue;
      const steps = {}; for (const [name, step] of Object.entries(entry.steps && typeof entry.steps === 'object' ? entry.steps : {})) { if (!['mono', 'index', 'puzzle', 'colour'].includes(name) || !step || typeof step !== 'object') continue; steps[name] = { state: ['pending', 'running', 'done', 'skipped', 'failed'].includes(step.state) ? (step.state === 'running' ? 'pending' : step.state) : 'pending', tries: Number(step.tries) || 0, nextAt: Number(step.nextAt) || 0, error: String(step.error || '').slice(0, 200) }; }
      out.books[id] = { fp: String(entry.fp || ''), title: String(entry.title || '').slice(0, 200), addedAt: Number(entry.addedAt) || 0, favoriteAt: Number(entry.favoriteAt) || 0, heart: entry.heart === true, baseline: entry.baseline === true, bw: entry.bw === true ? true : entry.bw === false ? false : null, steps, synced: entry.synced && typeof entry.synced === 'object' ? Object.fromEntries(Object.keys(entry.synced).filter(key => /^[a-f0-9]{8,64}$/.test(key)).map(key => [key, true])) : {} };
    }
    for (const [id, item] of Object.entries(saved.bulk && typeof saved.bulk === 'object' ? saved.bulk : {})) { if (!/^[a-f0-9]{8,64}$/.test(id) || !item || typeof item !== 'object') continue; out.bulk[id] = { addedAt: Number(item.addedAt) || 0, title: String(item.title || '').slice(0, 200), state: ['pending', 'running', 'done', 'skipped', 'failed'].includes(item.state) ? (item.state === 'running' ? 'pending' : item.state) : 'pending', tries: Number(item.tries) || 0, nextAt: Number(item.nextAt) || 0, error: String(item.error || '').slice(0, 200), inColour: item.inColour === true }; }
    if (saved.batch && typeof saved.batch === 'object') out.batch = { total: Number(saved.batch.total) || 0, done: Number(saved.batch.done) || 0, inColour: Number(saved.batch.inColour) || 0, failed: Number(saved.batch.failed) || 0, startedAt: Number(saved.batch.startedAt) || 0 };
    return out;
  }
  function load() { try { ledger = sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { ledger = emptyLedger(); } return ledger; }
  function writeNow() {
    clearTimer(saveTimer); saveTimer = null; if (!file) return false;
    const text = JSON.stringify(ledger); let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(temp, text, 'utf8'); fs.renameSync(temp, file); return true; }
      catch (error) { lastError = error; try { fs.rmSync(temp, { force: true }); } catch {} if (!['EPERM', 'EBUSY', 'EACCES'].includes(error && error.code)) break; }
    }
    try { fs.writeFileSync(file, text, 'utf8'); return true; } catch (error) { log('the ledger of the favorites could not be written: ' + (error && error.message || lastError && lastError.message)); return false; }
  }
  function save() { if (saveTimer) return; saveTimer = setTimer(() => { saveTimer = null; try { writeNow(); } catch {} }, 800); saveTimer.unref?.(); }

  const stepOf = (entry, name) => entry.steps[name] || (entry.steps[name] = newStep());
  const dueStep = step => step.state === 'pending' && step.nextAt <= now();
  function failStep(step, error) { step.tries++; step.error = String(error || 'it did not work').slice(0, 200); if (step.tries >= RETRY_MS.length + 1) step.state = 'failed'; else { step.state = 'pending'; step.nextAt = now() + RETRY_MS[step.tries - 1]; } }

  // ---- what is wanted: the hearts (as the program tells them), kept in the ledger
  function refresh() {
    const hearts = favorites(), seen = new Set();
    for (const { book, favoriteAt } of hearts) {
      if (!book || !book.id) continue; seen.add(book.id);
      let entry = ledger.books[book.id];
      if (!entry) { entry = ledger.books[book.id] = { fp: fingerprintOf(book), title: String(book.title || book.filename || '').slice(0, 200), addedAt: now(), favoriteAt: Number(favoriteAt) || 0, heart: true, baseline: !ledger.baselineTaken, bw: null, steps: {}, synced: {} }; }
      else if (entry.fp !== fingerprintOf(book)) { entry.fp = fingerprintOf(book); entry.steps = {}; entry.synced = {}; entry.bw = null; }
      entry.heart = true; entry.favoriteAt = Number(favoriteAt) || entry.favoriteAt || 0; entry.title = String(book.title || book.filename || entry.title).slice(0, 200);
    }
    ledger.baselineTaken = true;
    for (const [id, entry] of Object.entries(ledger.books)) {
      if (seen.has(id)) continue;
      if (!current(id)) { delete ledger.books[id]; continue; }   // (the book is gone from the library)
      entry.heart = false; entry.baseline = false;   // (a heart taken away: nothing more is asked for; given again, the book is a new favorite, and is coloured too)
    }
    for (const id of Object.keys(ledger.bulk)) if (!current(id) && FINAL.has(ledger.bulk[id].state)) delete ledger.bulk[id];
  }

  // ---- what is done next: the cheap things first (newest heart first), then a colouring
  function wantedBooks() { return Object.entries(ledger.books).filter(([, entry]) => entry.heart).sort((a, b) => b[1].favoriteAt - a[1].favoriteAt || b[1].addedAt - a[1].addedAt); }
  function pickCheap() {
    for (const [id, entry] of wantedBooks()) {
      const book = current(id); if (!book) continue; const plan = planOf(book);
      if (!plan) { for (const name of ['mono', 'index', 'puzzle']) { const step = stepOf(entry, name); if (!FINAL.has(step.state)) { step.state = 'skipped'; step.error = 'nothing is found in this kind of book'; } } continue; }
      for (const name of ['mono', 'index', 'puzzle']) {
        if (!plan[name]) { const step = stepOf(entry, name); if (!FINAL.has(step.state)) step.state = 'skipped'; continue; }
        const step = stepOf(entry, name); if (dueStep(step)) return { type: 'find', id, entry, book, name, kind: plan[name], step };
        if (!FINAL.has(step.state)) break;   // (waiting to be tried again: this book's later steps wait for it, the next book goes on)
      }
      const target = standIn(book);
      if (target && target.id !== book.id && !entry.synced[target.id] && ['index', 'puzzle'].every(name => !plan[name] || FINAL.has(stepOf(entry, name).state))) return { type: 'sync', id, entry, book, target };
    }
    return null;
  }
  function pickColour() {
    for (const [id, entry] of wantedBooks()) {
      if (entry.baseline) continue; const book = current(id); if (!book || !colourableFormat(book)) continue;
      const mono = stepOf(entry, 'mono'), step = stepOf(entry, 'colour');
      if (mono.state !== 'done' && !(mono.state === 'skipped')) continue;
      if (entry.bw !== true) { if (!FINAL.has(step.state)) { step.state = 'skipped'; step.error = 'not a black-and-white book'; } continue; }
      if (dueStep(step)) return { type: 'colour', id, entry, step, book, target: standIn(book) || book };
    }
    const waiting = Object.entries(ledger.bulk).filter(([, item]) => item.state === 'pending' && item.nextAt <= now()).sort((a, b) => a[1].addedAt - b[1].addedAt)[0];
    if (waiting) { const book = current(waiting[0]); if (book) return { type: 'colour', id: waiting[0], bulk: waiting[1], step: waiting[1], book, target: book }; waiting[1].state = 'skipped'; waiting[1].error = 'the book is gone'; }
    return null;
  }

  async function issueFind(work) {
    const item = findings.ask({ bookId: work.id, kind: work.kind, page: null, book: work.book, background: true });
    work.step.state = 'running'; inflight = { type: 'find', id: work.id, name: work.name, kind: work.kind, itemId: item && item.id, startedAt: now(), title: work.entry.title };
  }
  async function issueSync(work) {
    const book = work.book, target = work.target, pages = Number(book.pageCount) || 0, copyPages = Number(target.pageCount) || 0;
    if (pages && copyPages && pages !== copyPages) { work.entry.synced[target.id] = true; return; }   // (a copy whose pages were changed is not the same book: what was found about the original does not fit it)
    const item = findings.ask({ bookId: target.id, kind: 'copy-findings', page: null, book: target, original: book, key: target.id + '|copy-findings', background: true });
    inflight = { type: 'sync', id: work.id, name: 'sync', kind: 'copy-findings', targetId: target.id, itemId: item && item.id, startedAt: now(), title: work.entry.title };
  }
  async function issueColour(work) {
    const target = work.target, step = work.step;
    if (isColoured(target)) { step.state = 'skipped'; step.error = 'already in colour'; if (work.bulk) { work.bulk.state = 'skipped'; work.bulk.inColour = true; bumpBatch('inColour'); } return; }
    const free = await freeSpace(path.dirname(String(target.path || '')));
    if (free !== null && free !== undefined && free < Math.max(MIN_FREE_BYTES, 3 * (Number(target.bytes) || 0))) { step.nextAt = now() + SPACE_RETRY_MS; step.error = 'waiting for room on the disk'; return; }
    const job = await colour.start(target, { auto: true });
    if (!job) { step.state = 'skipped'; step.error = 'this book cannot be coloured here'; if (work.bulk) bumpBatch('failed'); return; }
    if (job.state === 'done') { step.state = 'done'; if (work.bulk) bumpBatch('done'); return; }
    if (job.state === 'in-colour') { step.state = 'skipped'; step.error = 'already in colour'; if (work.bulk) bumpBatch('inColour'); return; }
    if (job.state === 'not-colourable') { step.state = 'skipped'; step.error = job.error || 'not a book that can be coloured'; if (work.bulk) bumpBatch('failed'); return; }
    if (job.state === 'failed') { failStep(step, job.error); if (work.bulk && step.state === 'failed') bumpBatch('failed'); return; }
    step.state = 'running'; inflight = { type: 'colour', id: work.id, name: 'colour', targetId: target.id, bulk: Boolean(work.bulk), startedAt: now(), title: (work.entry && work.entry.title) || (work.bulk && work.bulk.title) || String(target.title || '') };
  }
  function bumpBatch(what) { if (ledger.batch && what in ledger.batch) ledger.batch[what]++; }

  // ---- what happened to the job in flight
  function observeColour() {
    const flight = inflight, job = colour.status(flight.targetId), step = flight.bulk ? ledger.bulk[flight.id] : (ledger.books[flight.id] && stepOf(ledger.books[flight.id], 'colour'));
    if (!step) { inflight = null; return; }
    const finish = state => { step.state = state; inflight = null; };
    if (!job) { step.state = 'pending'; inflight = null; return; }   // (nothing is known of the job any more: it is asked for again)
    if (job.state === 'queued' || job.state === 'colouring') { if (!flight.pausedAt && now() - flight.startedAt > JOB_AGE_MS) { failStep(step, 'it was never finished'); inflight = null; } return; }
    if (job.state === 'done') { finish('done'); if (flight.bulk) bumpBatch('done'); return; }
    if (job.state === 'in-colour') { step.error = 'already in colour'; finish('skipped'); if (flight.bulk) { step.inColour = true; bumpBatch('inColour'); } return; }
    if (job.state === 'interrupted') { step.state = 'pending'; inflight = null; return; }   // (the work was cut short: it goes on from the pages kept)
    failStep(step, job.error); inflight = null; if (flight.bulk && step.state === 'failed') bumpBatch('failed');
  }
  async function verify(flight) {
    const entry = ledger.books[flight.id]; if (!entry) { inflight = null; return; }
    const book = current(flight.id), step = flight.type === 'sync' ? null : stepOf(entry, flight.name);
    try {
      if (flight.type === 'sync') { entry.synced[flight.targetId] = true; }
      else if (!book) { step.state = 'pending'; }
      else {
        const record = await findings.get(book.id, flight.kind, null, book);
        if (!record || (flight.kind === 'puzzle' && record.value && record.value.partial === true)) failStep(step, 'nothing was found');
        else { step.state = 'done'; step.error = ''; if (flight.name === 'mono') entry.bw = isMonochrome(record.value && record.value.verdicts); }
      }
    } catch (error) { if (step) failStep(step, error && error.message); }
    inflight = null; save();
  }
  // The worker reports a job done (main.cjs: findings.onDone): a finding is told to the program just after, so it is looked for a moment later.
  function jobDone(item, error) {
    const flight = inflight; if (!flight || flight.type === 'colour' || flight.itemId !== (item && item.id)) return;
    if (error) { const entry = ledger.books[flight.id], step = entry && flight.type === 'find' ? stepOf(entry, flight.name) : null; if (flight.type === 'sync') { if (entry) entry.synced[flight.targetId] = true; } else if (step) failStep(step, error); inflight = null; save(); return; }
    flight.verifying = true; const wait = setTimer(() => { verify(flight).catch(() => { inflight = null; }); }, 1500); wait.unref?.();
  }
  // The worker window went with its job: it is asked for again, and does not count against the book.
  function jobsLost(items) {
    const flight = inflight; if (!flight || flight.type === 'colour') return;
    if (!(items || []).some(item => item && item.id === flight.itemId)) return;
    const entry = ledger.books[flight.id]; if (entry && flight.type === 'find') { const step = stepOf(entry, flight.name); step.state = 'pending'; }
    inflight = null; save();
  }

  async function tick() {
    if (stopped || !ledger.enabled || ticking || now() < coolUntil) return; if (!ready()) return;
    ticking = true;
    try {
      refresh();
      const reading = foregroundBusy();   // (the book on screen is working for itself, 1.9.19: what is in hand waits for it, and nothing new is begun until it is over)
      if (inflight) {
        if (reading) { if (!inflight.pausedAt) inflight.pausedAt = now(); } else if (inflight.pausedAt) { inflight.startedAt += now() - inflight.pausedAt; inflight.pausedAt = 0; }   // (the time spent waiting is not time the work took: it is not "never answered")
        if (inflight.type === 'colour') observeColour();
        else if (!inflight.verifying && !inflight.pausedAt && now() - inflight.startedAt > STALE_MS) { const entry = ledger.books[inflight.id]; if (entry && inflight.type === 'find') failStep(stepOf(entry, inflight.name), 'the work was not answered'); else if (entry && inflight.type === 'sync') entry.synced[inflight.targetId] = true; inflight = null; }
        if (inflight) return;
      }
      if (reading) return;
      if (findings.pending() > 0) return;   // (the worker has other work, asked by the reader or by a connected computer: the favorites wait, and never hold it up)
      const cheap = pickCheap();
      if (cheap) { if (cheap.type === 'find') await issueFind(cheap); else await issueSync(cheap); return; }
      const colouring = pickColour(); if (colouring) await issueColour(colouring);
    } catch (error) { log('the work on the favorites stopped: ' + (error && error.message || error)); inflight = null; coolUntil = now() + 60000; }
    finally { ticking = false; save(); }
  }

  // ---- the person's side
  function addColour(ids) {
    let added = 0, already = 0, skipped = 0;
    for (const id of Array.isArray(ids) ? ids : []) {
      const book = current(String(id)); if (!book || !colourableFormat(book) || book.remote || book.loose) { skipped++; continue; }
      if (ledger.bulk[book.id] && !FINAL.has(ledger.bulk[book.id].state)) { already++; continue; }
      ledger.bulk[book.id] = { addedAt: now(), title: String(book.title || book.filename || '').slice(0, 200), state: 'pending', tries: 0, nextAt: 0, error: '', inColour: false }; added++;
    }
    if (added) { const open = Object.values(ledger.bulk).filter(item => !FINAL.has(item.state)).length; if (!ledger.batch || open === added) ledger.batch = { total: added, done: 0, inColour: 0, failed: 0, startedAt: now() }; else ledger.batch.total += added; save(); kick(2000); }
    return { added, already, skipped };
  }
  function adoptEarlier() { let count = 0; for (const entry of Object.values(ledger.books)) if (entry.baseline) { entry.baseline = false; count++; } if (count) { save(); kick(2000); } return count; }
  function recheck() { let count = 0; for (const [id, entry] of Object.entries(ledger.books)) { if (inflight && inflight.id === id) continue; entry.steps = {}; entry.synced = {}; entry.bw = null; count++; } if (count) { save(); kick(2000); } return count; }
  function setEnabled(flag) { ledger.enabled = flag === true; save(); if (ledger.enabled) kick(2000); return ledger.enabled; }
  function clearBatch() { ledger.batch = null; save(); }

  function status() {
    const books = Object.values(ledger.books).filter(entry => entry.heart);
    let finished = 0, failed = 0, earlier = 0;
    for (const entry of books) { const steps = ['mono', 'index', 'puzzle'].map(name => entry.steps[name]); const colourStep = entry.steps.colour; const all = steps.every(step => step && FINAL.has(step.state)) && (entry.baseline || entry.bw === false || (colourStep && FINAL.has(colourStep.state))); if (all) finished++; if (steps.some(step => step && step.state === 'failed')) failed++; if (entry.baseline) earlier++; }
    const open = Object.values(ledger.bulk).filter(item => !FINAL.has(item.state)).length, waiting = Math.max(0, books.length - finished) + open;
    return { enabled: ledger.enabled, favorites: books.length, finished, failed, earlier, waiting: Math.max(0, waiting - (inflight ? 1 : 0)), working: inflight ? { id: inflight.id, title: inflight.title, step: inflight.name === 'mono' ? 'looking at the pages' : inflight.name === 'index' ? 'finding the contents' : inflight.name === 'puzzle' ? 'looking for puzzles and their answers' : inflight.name === 'sync' ? 'giving the findings to the copy' : 'colouring' } : null, bulk: ledger.batch ? { ...ledger.batch, active: open > 0 || Boolean(inflight && inflight.bulk) } : null };
  }

  function kick(delay = 1500) { if (stopped || !started) return; const wait = setTimer(() => { tick().catch(() => {}); }, delay); wait.unref?.(); }
  function start() {
    if (started) return; started = true; if (!ledger.books || !Object.keys(ledger.books).length) load();
    const first = setTimer(() => { tick().catch(() => {}); loop(); }, startDelayMs); first.unref?.(); tickTimer = first;
  }
  function loop() { if (stopped) return; tickTimer = setTimer(() => { tick().catch(() => {}); loop(); }, tickMs); tickTimer.unref?.(); }
  // The program is closing: what is known is written now. (What was running is asked for again at the next start; the processes keep what they did themselves.)
  function stop() { stopped = true; clearTimer(tickTimer); tickTimer = null; try { writeNow(); } catch {} }

  return { load, start, stop, tick, refresh, status, jobDone, jobsLost, addColour, adoptEarlier, recheck, setEnabled, clearBatch, flush: writeNow, kick, ledger: () => ledger, inflight: () => inflight };
}

module.exports = { createFavoriteWork, planOf, isMonochrome, colourableFormat, fingerprintOf, emptyLedger, LEDGER_VERSION, RETRY_MS, MIN_FREE_BYTES };
