'use strict';
// What Leaf finds out about a book as it is read — the panels and balloons of a comic's pages, a PDF's or a comic's contents page and chapters, a PDF's
// page numbering, the text of the pages for searching, whether the book is black and white, and the model's colouring of a page — is work that need be
// done once. Since 1.8.84 a computer that shares its library (the host) keeps these findings for its books and hands them to the computers connected to it
// (the clients), which do not work them out again; and a client keeps what it was handed (the downloaded findings) in a folder of its own, which
// Settings > Library can empty. One store serves both: the host's own findings under userData/findings, a client's downloaded ones under userData/downloaded.
//
// A finding is kept as the window keeps it (its IndexedDB record, offline-store.js): under its key — `kind:bookId:bytes:modified` for a finding about the
// whole book, `kind:bookId:bytes:modified:page:vN` for one about a page (panel-cache.js) — so the size and modification time of the book's file travel with
// it, and a replaced file's findings are not served. A coloured page is kept as the PNG the model made (a blob, under its own kind).
//
// The host also keeps the line of work its clients ask for (ask / next / done): a finding a client asks for that is not kept yet is a job for the host's
// hidden worker window (main.cjs), which works it out as the reader would and posts it here; a client waiting for it (want) is answered as it arrives.
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');

// The findings a host hands out, and the ones a client asks for: by kind, whether it is about a page or the whole book.
const PAGE_KINDS = new Set(['panels', 'balloons']);
const BOOK_KINDS = new Set(['pdf-index', 'comic-index', 'pdf-pages', 'pdf-text', 'comic-text', 'mono', 'puzzle']);   // (puzzle: a puzzle book's solutions matched to its puzzles, 1.8.89)
const KINDS = new Set([...PAGE_KINDS, ...BOOK_KINDS]);
// The two caches Settings > Library can let go of together (1.9.7): the finding of panels (the panels of a comic's pages and the balloons read on them) and the indexes (a book's contents page and chapters).
const PANEL_FINDING_KINDS = ['panels', 'balloons'], INDEX_FINDING_KINDS = ['pdf-index', 'comic-index'];
const JOB_TIMEOUT_MS = 20 * 60 * 1000;   // a job the worker never reported done (its window went) is let go after this, so that it can be asked for again

const safeName = value => { const text = String(value ?? ''); const clean = text.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80) || '_'; return text.length > 80 || clean !== text ? clean + '-' + crypto.createHash('sha1').update(text).digest('hex').slice(0, 8) : clean; };
// A record's key taken apart: {kind, id, bytes, modified, page (null for the whole book), version}; null when it is not a key.
function parseKey(key) {
  const parts = String(key || '').split(':');
  if (parts.length < 4) return null;
  const [kind, id, bytes, modified] = parts; if (!kind || !id || !/^[a-z-]+$/.test(kind) || !/^h?[a-f0-9]{8,64}$/.test(id) || !/^\d+(?:\.\d+)?$/.test(bytes) || !/^\d+(?:\.\d+)?$/.test(modified)) return null;   // (a file's modification time may carry a fraction of a millisecond)
  if (parts.length === 4) return { kind, id, bytes: Number(bytes), modified: Number(modified), page: null, version: 0 };
  const last = parts[parts.length - 1], versioned = parts.length >= 6 && /^v\d+$/.test(last), page = parts.slice(4, versioned ? -1 : undefined).join(':');
  return { kind, id, bytes: Number(bytes), modified: Number(modified), page, version: versioned ? Number(last.slice(1)) : 0 };
}

function createFindings({ dir, log = () => {} } = {}) {
  const waiters = new Map();   // "id|kind|page" → the resolvers of the clients waiting for that finding
  const jobs = [], running = new Map(); let jobId = 0; const jobWaiters = []; let onWork = () => {}, onDone = () => {}, onReset = () => {};
  const slot = (id, kind, page) => id + '|' + kind + '|' + (page === null || page === undefined ? '' : String(page));
  const folder = (id, kind) => path.join(dir, safeName(id), safeName(kind));
  const fileFor = (id, kind, page, ext = 'json') => path.join(folder(id, kind), (page === null || page === undefined ? '_' : safeName(page)) + '.' + ext);
  // (a name of its own: two windows may tell the same finding at once; a folder let go between the mkdir and the write - Settings emptying the caches while the worker saves - is made again: six times at most, each wait twice the last - on Windows a folder that is being let go refuses for longer than two short waits)
  async function writeFile(file, data) {
    for (let attempt = 0; ; attempt++) {
      try { await fsp.mkdir(path.dirname(file), { recursive: true }); const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.part'; await fsp.writeFile(temp, data); await fsp.rename(temp, file); return; }
      catch (error) { if (attempt >= 6 || !['ENOENT', 'ENOTEMPTY', 'EBUSY', 'EPERM', 'EACCES'].includes(error && error.code)) throw error; await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt)); }
    }
  }
  function wake(id, kind, page, found) { const key = slot(id, kind, page), list = waiters.get(key); if (!list) return; waiters.delete(key); for (const resolve of list) { try { resolve(found); } catch {} } }

  // ---- the findings kept
  // A finding kept under its key (a record of the window's reader cache): {key, value}. Returns what was kept, or null for a key that is not one.
  async function put(key, value) {
    const parsed = parseKey(key); if (!parsed || !KINDS.has(parsed.kind)) return null;
    const record = { key, kind: parsed.kind, id: parsed.id, bytes: parsed.bytes, modified: parsed.modified, page: parsed.page, version: parsed.version, at: Date.now(), value };
    try { await writeFile(fileFor(parsed.id, parsed.kind, parsed.page), JSON.stringify(record)); } catch (error) { log('a finding could not be kept: ' + (error?.message || error)); return null; }
    wake(parsed.id, parsed.kind, parsed.page, record);
    return record;
  }
  // The finding kept for a book's page (or the whole book, page null): {key, value, ...} or null. A finding of another size or time of the book's file is not it (the file was replaced).
  async function get(id, kind, page = null, { bytes = 0, modified = 0 } = {}) {
    let record; try { record = JSON.parse(await fsp.readFile(fileFor(id, kind, page), 'utf8')); } catch { return null; }
    if (!record || typeof record !== 'object' || record.kind !== kind || !('value' in record)) return null;
    if (bytes > 0 && record.bytes > 0 && record.bytes !== Number(bytes)) return null;
    if (modified > 0 && record.modified > 0 && record.modified !== Number(modified)) return null;
    return record;
  }
  // The finding, waited for up to `waitMs` when it is not kept yet (put wakes the waiters): the record, or null when the time is up.
  async function want(id, kind, page = null, book = {}, waitMs = 0) {
    const kept = await get(id, kind, page, book); if (kept || !(waitMs > 0)) return kept;
    return new Promise(resolve => {
      const key = slot(id, kind, page), done = found => { clearTimeout(timer); const list = waiters.get(key); if (list) { const at = list.indexOf(done); if (at >= 0) list.splice(at, 1); if (!list.length) waiters.delete(key); } resolve(found && (!(book.bytes > 0) || !(found.bytes > 0) || found.bytes === Number(book.bytes)) ? found : null); };
      const timer = setTimeout(() => done(null), waitMs);
      if (!waiters.has(key)) waiters.set(key, []); waiters.get(key).push(done);
    });
  }
  // A blob kept with a book (a coloured page: kind 'colorized', a PNG), and read back.
  async function putBlob(id, kind, page, data, ext = 'png') { try { await writeFile(fileFor(id, kind, page, ext), data); return true; } catch (error) { log('a file could not be kept: ' + (error?.message || error)); return false; } }
  async function getBlob(id, kind, page, ext = 'png') { try { return await fsp.readFile(fileFor(id, kind, page, ext)); } catch { return null; } }
  // The blobs of a kind kept for a book: at most `keep`, the oldest made let go (ten coloured pages a book, as the colorizer keeps them).
  async function tidyBlobs(id, kind, keep = 10, ext = 'png') {
    const dirOf = folder(id, kind); let names; try { names = await fsp.readdir(dirOf); } catch { return 0; }
    const entries = []; for (const name of names) { if (!name.endsWith('.' + ext)) continue; try { entries.push({ name, at: (await fsp.stat(path.join(dirOf, name))).mtimeMs }); } catch {} }
    entries.sort((a, b) => a.at - b.at); let removed = 0;
    for (const entry of entries.slice(0, Math.max(0, entries.length - keep))) { try { await fsp.rm(path.join(dirOf, entry.name), { force: true }); removed++; } catch {} }
    return removed;
  }
  // What one kind holds over every book (the coloured pages downloaded from the host): {bytes, files, books}; and that kind let go for every book.
  async function sizeOfKind(kind) {
    let bytes = 0, files = 0, books = 0, ids; try { ids = await fsp.readdir(dir, { withFileTypes: true }); } catch { return { bytes, files, books }; }
    for (const entry of ids) { if (!entry.isDirectory()) continue; let names; try { names = await fsp.readdir(path.join(dir, entry.name, safeName(kind))); } catch { continue; } let any = false; for (const name of names) { try { bytes += (await fsp.stat(path.join(dir, entry.name, safeName(kind), name))).size; files++; any = true; } catch {} } if (any) books++; }
    return { bytes, files, books };
  }
  // (a folder the worker is saving into at that moment is tried again; a book's folder that cannot be let go does not keep the others: the first failure is told at the end)
  async function clearKind(kind) {
    let ids; try { ids = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    let failure = null;
    for (const entry of ids) { if (!entry.isDirectory()) continue; try { await fsp.rm(path.join(dir, entry.name, safeName(kind)), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (error) { failure = failure || error; } }
    if (failure) throw failure;
  }
  // Several kinds together: what they hold over every book ({bytes, files}), and all of them let go.
  async function sizeOfKinds(kinds) { let bytes = 0, files = 0; for (const kind of kinds) { const one = await sizeOfKind(kind); bytes += one.bytes; files += one.files; } return { bytes, files }; }
  async function clearKinds(kinds) { const failed = []; for (const kind of kinds) { try { await clearKind(kind); } catch (error) { failed.push(kind + ': ' + (error && error.message || error)); } } if (failed.length) throw new Error(failed.join('; ')); }
  // How much the folder holds: {bytes, files}; and the folder emptied (everything downloaded let go), or one book's findings.
  async function size() {
    let bytes = 0, files = 0;
    async function walk(folder) { let entries; try { entries = await fsp.readdir(folder, { withFileTypes: true }); } catch { return; } for (const entry of entries) { const full = path.join(folder, entry.name); if (entry.isDirectory()) await walk(full); else if (entry.isFile()) { try { bytes += (await fsp.stat(full)).size; files++; } catch {} } } }
    await walk(dir); return { bytes, files };
  }
  async function clear() { await fsp.rm(dir, { recursive: true, force: true }); }
  async function forget(id) { await fsp.rm(path.join(dir, safeName(id)), { recursive: true, force: true }); }

  // ---- the line of work (the host's hidden window takes jobs from it)
  // A job asked for: {bookId, kind, page, book}; one that is already in the line or being done is not added again (`key` names what makes it the same job).
  function ask(job) {
    const key = job.key || job.bookId + '|' + job.kind + '|' + (PAGE_KINDS.has(job.kind) && job.kind !== 'panels' ? String(job.page ?? '') : '');
    for (const [, item] of running) if (item.key === key) { if (Date.now() - item.startedAt > JOB_TIMEOUT_MS) running.delete(item.id); else { if (!job.background) item.background = false; return item; } }
    const queued = jobs.find(item => item.key === key); if (queued) { if (!job.background) queued.background = false; return queued; }   // (a book asked for by a person's reader or a connected computer is not made to wait for the book on screen, whoever asked first)
    const item = { id: ++jobId, key, bookId: job.bookId, kind: job.kind, page: job.page ?? null, from: Number(job.from) || 0, book: job.book || null, original: job.original || null, background: job.background === true, askedAt: Date.now() };
    jobs.push(item); const waiter = liveWaiter(); if (waiter) waiter(takeNext()); try { onWork(item); } catch {}
    return item;
  }
  // The long-poll of the worker that is still there (a window that went, or a request that was dropped, is not given a job: it would be taken and never done).
  function liveWaiter() { for (;;) { const waiter = jobWaiters.shift(); if (!waiter) return null; if (waiter.alive && !waiter.alive()) continue; return waiter; } }
  function takeNext() { const item = jobs.shift(); if (!item) return null; item.startedAt = Date.now(); running.set(item.id, item); return item; }
  // The next job for the worker, waited for up to `waitMs`: the job, or null.
  function next(waitMs = 0, alive = null) {
    if (alive && !alive()) return Promise.resolve(null);
    const item = takeNext(); if (item || !(waitMs > 0)) return Promise.resolve(item);
    return new Promise(resolve => { const timer = setTimeout(() => { const at = jobWaiters.indexOf(give); if (at >= 0) jobWaiters.splice(at, 1); resolve(null); }, waitMs); const give = job => { clearTimeout(timer); resolve(job); }; give.alive = alive; jobWaiters.push(give); });
  }
  // A job that was handed out and cannot be done (the request that carried it was dropped): back at the head of the line.
  function release(id) { const item = running.get(Number(id)); if (!item) return null; running.delete(item.id); delete item.startedAt; jobs.unshift(item); return item; }
  // A job reported done (`more`: the rest of it, to be done after whatever is waiting — the pages of a comic after the one asked for, a batch at a time): the job, or null when it was not running.
  function done(id, error = null, more = null) { const item = running.get(Number(id)); if (!item) return null; running.delete(item.id); if (error) { log('the work on ' + item.kind + ' of ' + item.bookId + ' failed: ' + error); wake(item.bookId, item.kind, item.page, null); } else if (more && typeof more === 'object' && more.kind) ask({ bookId: item.bookId, kind: String(more.kind), page: null, from: more.from, book: item.book, key: item.bookId + '|' + more.kind }); try { onDone(item, error); } catch {} return item; }
  // (the worker window went: what it was doing is asked for again by whoever still wants it; who asked is told what was lost: onReset(items))
  function resetJobs() { const lost = [...running.values()]; running.clear(); if (lost.length) { try { onReset(lost); } catch {} } }
  const pending = () => jobs.length + running.size;
  // The window that works the jobs is alive and waiting for the book on screen to be done (1.9.19: its question is asked every few seconds): what it holds is not "never reported done".
  // A job that is not the background's waits in the line (a person's reader, a connected computer): the background does not hold it up.
  const foregroundWaiting = () => jobs.some(item => item.background !== true);
  function touch() { const at = Date.now(); for (const item of running.values()) item.startedAt = at; }

  return { put, get, want, putBlob, getBlob, tidyBlobs, sizeOfKind, clearKind, sizeOfKinds, clearKinds, size, clear, forget, ask, next, done, release, resetJobs, pending, touch, foregroundWaiting, onWork: callback => { onWork = callback; }, onDone: callback => { onDone = callback; }, onReset: callback => { onReset = callback; }, dir, PAGE_KINDS, BOOK_KINDS, KINDS };
}

module.exports = { createFindings, parseKey, safeName, PAGE_KINDS, BOOK_KINDS, KINDS, PANEL_FINDING_KINDS, INDEX_FINDING_KINDS, JOB_TIMEOUT_MS };
