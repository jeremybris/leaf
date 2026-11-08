'use strict';
// The main program's way to the RAR reader: requests go to a worker thread (started when first needed, stopped after a while without requests to give its memory back), the pages read last are kept
// (a page that is asked for twice, e.g. when the page's decoder asks again, is not unpacked twice), and when a worker cannot be started, or dies before it has ever answered, the same reader runs in the main thread instead.
const fs = require('node:fs');
const { RarReadError } = require('./rar-reader.cjs');

const LEAKS_BEFORE_NEW_WORKER = 25, LEAKS_AT_ONCE = 400;

function createRarClient({ spawn, makeReader, fsImpl = fs, idleMs = 2 * 60 * 1000, cachePages = 12, cacheBytes = 96 * 1024 * 1024, log = () => {} }) {
  let worker = null, inThread = null, mainThreadOnly = false, nextId = 1, idleTimer = null, leaks = 0;
  const pending = new Map(), inflight = new Map(), pages = new Map(); let pageBytes = 0;
  // what identifies the file as it is now (a changed file is not answered from what was kept); a file that is gone is a 'missing' error, like everywhere else
  const stampOf = file => {
    try { const stat = fsImpl.statSync(file); return file + '|' + stat.size + '|' + stat.mtimeMs; }
    catch (error) { throw error && (error.code === 'ENOENT' || error.code === 'ENOTDIR') ? new RarReadError('This book file is no longer available.', 'missing') : error; }
  };

  const reader = () => { inThread = inThread || makeReader(); return inThread; };
  const inThreadCall = request => request.op === 'list' ? reader().list(request.file) : reader().read(request.file, request.position);
  // the worker rests when nothing has been asked of it for idleMs and nothing is in flight; every request and every answer starts the wait again
  const armIdle = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (worker && !pending.size) stopWorker(); else if (worker) armIdle(); }, idleMs); if (idleTimer.unref) idleTimer.unref(); };
  const stopWorker = () => { clearTimeout(idleTimer); idleTimer = null; const old = worker; worker = null; if (old) { try { old.terminate(); } catch {} } };
  const settleAll = (owner, error) => { for (const [id, request] of pending) if (request.owner === owner) { pending.delete(id); request.reject(error); } };

  function startWorker() {
    if (worker) return worker;
    const fresh = spawn(); if (!fresh) return null;
    let answered = false;
    fresh.on('message', message => {
      answered = true;
      const waiting = pending.get(message.id); if (!waiting) return; pending.delete(message.id);
      if (message.ok) waiting.resolve(message.result); else waiting.reject(new RarReadError(message.error && message.error.message || 'The RAR reader failed.', message.error && message.error.code || 'failed'));
      if (!message.ok && message.error && message.error.leaky) leaks++;
      // a worker whose engine has been leaking is replaced as soon as nothing else is waiting for it (at once when it has leaked a great deal)
      if (worker === fresh && leaks >= LEAKS_BEFORE_NEW_WORKER && (!pending.size || leaks >= LEAKS_AT_ONCE)) { leaks = 0; log('The RAR worker is replaced: its engine has been leaking.'); stopWorker(); settleAll(fresh, new RarReadError('The RAR reader stopped.', 'failed')); return; }
      if (worker === fresh) armIdle();
    });
    // A worker that is gone fails only the requests that were given to IT (a later one may already be with its replacement). One that was never heard from (a module that is missing, a file that cannot be loaded)
    // is not tried again: from then on the reader runs in the main thread, and what was waiting is asked of it.
    const lost = error => {
      if (worker === fresh) worker = null;
      const mine = [...pending.entries()].filter(([, request]) => request.owner === fresh);
      if (!answered && !mainThreadOnly) {
        mainThreadOnly = true; log('The RAR worker could not run, reading in the main thread instead:', error);
        for (const [id, request] of mine) { pending.delete(id); inThreadCall(request).then(request.resolve, request.reject); }
        return;
      }
      settleAll(fresh, new RarReadError('The RAR reader stopped.', 'failed', error && error.message));
    };
    fresh.on('error', error => { log('The RAR reader stopped:', error); lost(error); }); fresh.on('exit', () => lost(null));
    worker = fresh; return fresh;
  }
  function call(op, file, position) {
    const request = { op, file, position, owner: null };
    let target = null;
    if (!mainThreadOnly) { try { target = startWorker(); } catch (error) { mainThreadOnly = true; log('A RAR worker could not be started, reading in the main thread:', error); } }
    if (!target) return inThreadCall(request);
    return new Promise((resolve, reject) => {
      const id = nextId++; request.owner = target; request.resolve = resolve; request.reject = reject; pending.set(id, request); armIdle();
      try { target.postMessage({ id, op, file, position }); } catch (error) { pending.delete(id); reject(error); }
    });
  }
  const once = (key, start) => { if (inflight.has(key)) return inflight.get(key); const run = Promise.resolve().then(start).finally(() => inflight.delete(key)); inflight.set(key, run); return run; };
  const remember = (key, page) => {
    if (page.bytes.length > cacheBytes) return;   // a page bigger than the whole keep is not kept
    pages.set(key, page); pageBytes += page.bytes.length;
    while (pages.size > cachePages || (pageBytes > cacheBytes && pages.size > 1)) { const oldest = pages.keys().next().value, gone = pages.get(oldest); pages.delete(oldest); pageBytes -= gone.bytes.length; }
  };
  return {
    async list(file) { const key = 'list|' + stampOf(file); return once(key, () => call('list', file)); },
    async read(file, position) {
      const key = 'page|' + stampOf(file) + '|' + position, kept = pages.get(key);
      if (kept) { pages.delete(key); pages.set(key, kept); return kept; }
      return once(key, async () => { const raw = await call('read', file, position), page = { name: raw.name, bytes: Buffer.isBuffer(raw.bytes) ? raw.bytes : Buffer.from(raw.bytes.buffer, raw.bytes.byteOffset, raw.bytes.byteLength) }; remember(key, page); return page; });
    },
    close() { const old = worker; stopWorker(); settleAll(old, new RarReadError('Leaf is closing.', 'failed')); pages.clear(); pageBytes = 0; },
    _state: () => ({ worker: !!worker, pending: pending.size, cached: pages.size, cachedBytes: pageBytes, mainThreadOnly }),
  };
}

module.exports = { createRarClient };
