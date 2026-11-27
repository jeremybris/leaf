'use strict';
// The covers of a shared library's books, kept on this computer. A book of a library on another computer (the "host") is shown with the cover the host has for it; asked for one at a time while the person scrolls, over the internet, the covers
// came in too slowly. Here every cover the host has is brought to this computer by itself, in the background, for as long as Leaf is open and covers are missing (a sweep that goes through the host's list, a few covers at once, and starts
// again whenever the list changes or covers come in on the host), and is kept on disk, so the next start has them at once. A cover that the page asks for is served from the disk when it is there, and fetched first (and kept) when it is not;
// the page's own requests go before the sweep's. A cover is kept under a name made of the host's address, the book and the state of its cover (generated, address of the catalogue cover, stamp), so a cover the host replaces is fetched again.
// Only Node's built-in modules (and book-metadata.cjs, for the kind of picture) are used; the host is asked through fetchCover, so the tests run without one.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { imageKind } = require('./book-metadata.cjs');

const EXTENSIONS = { jpeg: '.jpg', png: '.png', webp: '.webp', gif: '.gif' }, TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
const MAX_COVER_BYTES = 8 * 1024 * 1024;
const sha = text => crypto.createHash('sha1').update(String(text)).digest('hex');

function create(options = {}) {
  const o = { dir: '', list: () => [], hostKey: () => '', fetchCover: async () => ({ status: 503, buffer: Buffer.alloc(0) }), concurrency: 4, now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout, log() {}, onProgress() {}, missingMs: 10 * 60 * 1000, retryMs: 15000, idleMs: 60000, ...options };
  let loaded = '', present = new Map(), missing = new Map(), inflight = new Map(), foreground = 0, sweeping = false, again = false, kickTimer = null, idleTimer = null, stopped = false, halted = false, epoch = 0, lastTotals = { total: 0, done: 0 };

  const wants = book => Boolean(book && book.hostId && (book.coverGenerated || book.cover));
  const keyCache = new WeakMap(), keyOf = book => { const text = JSON.stringify([book.hostId, book.coverGenerated ? 1 : 0, book.cover || '', book.coverStamp || 0]), kept = keyCache.get(book); if (kept && kept.text === text) return kept.key; const key = sha(text).slice(0, 24); keyCache.set(book, { text, key }); return key; };   // (2.0: the hash is kept with the book: the count of covers is asked for with every answer about the library)
  const folder = () => path.join(o.dir, sha(o.hostKey() || 'none').slice(0, 12));
  const sleep = ms => new Promise(resolve => o.setTimer(resolve, ms));

  // The folder of the host this computer is connected to: what is in it is known; the folders of other hosts, and half files, are taken away.
  async function load() {
    const here = folder(); if (loaded === here) return here;
    present = new Map(); missing = new Map(); loaded = here;
    try { await fs.promises.mkdir(o.dir, { recursive: true }); } catch {}
    try { for (const entry of await fs.promises.readdir(o.dir, { withFileTypes: true })) if (entry.isDirectory() && path.join(o.dir, entry.name) !== here) await fs.promises.rm(path.join(o.dir, entry.name), { recursive: true, force: true }).catch(() => {}); } catch {}
    try { await fs.promises.mkdir(here, { recursive: true }); for (const name of await fs.promises.readdir(here)) { const ext = path.extname(name); if (name.endsWith('.part')) await fs.promises.rm(path.join(here, name), { force: true }).catch(() => {}); else if (TYPES[ext]) present.set(path.basename(name, ext), ext); } } catch {}
    return here;
  }
  const fileOf = (here, key) => path.join(here, key + present.get(key));

  // The cover of one book: { file, type } from the disk or from the host (and kept), { status } when the host has none, or a thrown error when the host could not be asked.
  async function ensure(book) {
    const here = await load(), key = keyOf(book);
    if (present.has(key)) return { file: fileOf(here, key), type: TYPES[present.get(key)] };
    if ((missing.get(key) || 0) > o.now()) return { status: 404 };
    if (inflight.has(key)) return inflight.get(key);
    const work = (async () => {
      const reply = await o.fetchCover('/api/book/' + book.hostId + '/cover');
      if (reply.status === 404 || reply.status === 410) { missing.set(key, o.now() + o.missingMs); return { status: 404 }; }
      if (reply.status !== 200) { const error = new Error('The host answered ' + reply.status + ' for a cover.'); error.status = reply.status; throw error; }
      const kind = imageKind(reply.buffer);
      if (!kind || reply.buffer.length > MAX_COVER_BYTES) { missing.set(key, o.now() + o.missingMs); return { status: 404 }; }
      const ext = EXTENSIONS[kind], target = path.join(here, key + ext), temp = target + '.' + crypto.randomBytes(3).toString('hex') + '.part';
      await fs.promises.mkdir(here, { recursive: true }); await fs.promises.writeFile(temp, reply.buffer); await fs.promises.rename(temp, target);
      if (here !== folder()) { await fs.promises.rm(target, { force: true }).catch(() => {}); return { status: 404 }; }   // (the host was changed while it came)
      present.set(key, ext); try { o.onProgress(); } catch {}
      return { file: target, type: TYPES[ext] };
    })().finally(() => inflight.delete(key));
    inflight.set(key, work); return work;
  }

  // What the page asks for (GET /api/book/h<id>/cover): answered here when it can be (true), else left to the caller (false: the host's answer is passed on as before).
  // diskOnly: the host is not connected yet (the books of the last list are shown): a cover that is on the disk is sent, any other is not asked of the host (503, not kept by the page; it asks again when the list is new).
  async function onDisk(book) { const here = await load(), key = keyOf(book); return present.has(key) ? { file: fileOf(here, key), type: TYPES[present.get(key)] } : { status: 503 }; }
  async function serve(req, res, book, { diskOnly = false } = {}) {
    if (!book || !book.hostId) return false;
    foreground++;
    try {
      const got = diskOnly ? await onDisk(book) : await ensure(book);
      if (got.status === 503) { res.setHeader('Cache-Control', 'no-store'); res.sendStatus(503); return true; }
      if (got.file) { res.setHeader('Content-Type', got.type); await new Promise(resolve => res.sendFile(got.file, { headers: { 'Cache-Control': 'no-cache' } }, error => { if (error && !res.headersSent) res.sendStatus(404); resolve(); })); return true; }
      res.sendStatus(got.status || 404); return true;
    } catch { return false; }
    finally { foreground--; }
  }

  function totals() {
    const books = o.list(), here = folder(), wanted = books.filter(wants); let done = 0;
    if (loaded === here) for (const book of wanted) if (present.has(keyOf(book))) done++;
    lastTotals = { total: wanted.length, done };
    return lastTotals;
  }
  const status = () => ({ running: sweeping, ...(halted ? { halted: true } : {}), ...totals() });

  // One sweep: the covers the host has and this computer has not, a few at a time, in the order of the list, each worker stepping aside while the page is asking for covers itself. A host that cannot be reached ends the sweep (the next kick tries again).
  async function sweep() {
    if (halted) return;
    if (sweeping) { again = true; return; }
    sweeping = true; const mine = epoch;
    try {
      do {
        again = false; const here = await load(); if (!o.list().length) break;
        const queue = o.list().filter(book => wants(book) && !present.has(keyOf(book)) && (missing.get(keyOf(book)) || 0) <= o.now());
        let broken = false;
        const worker = async () => {
          for (;;) {
            if (stopped || mine !== epoch || broken || here !== folder()) return;
            while (foreground > 0 && !stopped && mine === epoch) await sleep(120);
            if (stopped || mine !== epoch || broken || here !== folder()) return;
            const book = queue.shift(); if (!book) return;
            try { await ensure(book); } catch (error) { broken = true; o.log('The covers of the shared library could not be fetched: ' + (error?.message || error)); return; }
          }
        };
        if (queue.length) { try { o.onProgress(); } catch {} await Promise.all(Array.from({ length: Math.max(1, o.concurrency) }, worker)); }
        if (broken) { again = false; schedule(o.retryMs); break; }
        if (!stopped && mine === epoch && !queue.length && !again) await tidy(here);
      } while (again && !stopped && mine === epoch);
    } finally { sweeping = false; try { o.onProgress(); } catch {} if (again && mine !== epoch && !stopped && !halted) schedule(100); }   // (a sweep asked for while an ended one was still finishing is not lost)
  }
  // Covers that no book of the list asks for any more (a cover the host replaced, a book it removed) are taken away, once a whole sweep has gone through a list that is there.
  async function tidy(here) {
    const books = o.list(); if (!books.length || here !== folder()) return;
    const keep = new Set(books.filter(wants).map(keyOf));
    for (const [key, ext] of [...present]) if (!keep.has(key)) { present.delete(key); await fs.promises.rm(path.join(here, key + ext), { force: true }).catch(() => {}); }
  }

  function schedule(delay) { if (stopped || halted) return; if (kickTimer) o.clearTimer(kickTimer); kickTimer = o.setTimer(() => { kickTimer = null; sweep().catch(error => o.log('Fetching the covers failed: ' + (error?.message || error))); }, delay); kickTimer?.unref?.(); }
  const api = {
    // The list of the host changed, or the connection came up: look again soon.
    kick() { if (halted) return; stopped = false; schedule(400); if (!idleTimer) { idleTimer = o.setTimer(function idleTick() { idleTimer = o.setTimer(idleTick, o.idleMs); idleTimer?.unref?.(); if (o.list().length) schedule(0); }, o.idleMs); idleTimer?.unref?.(); } },
    ensure, serve, status, keyOf, wants,
    // The host was let go: its covers are taken away.
    async forget() { halted = false; epoch++; if (kickTimer) { o.clearTimer(kickTimer); kickTimer = null; } if (idleTimer) { o.clearTimer(idleTimer); idleTimer = null; } present = new Map(); missing = new Map(); loaded = ''; try { await fs.promises.rm(o.dir, { recursive: true, force: true }); } catch {} },
    stop() { stopped = true; epoch++; if (kickTimer) o.clearTimer(kickTimer); if (idleTimer) o.clearTimer(idleTimer); kickTimer = idleTimer = null; },
    // Cancel on the bar "Downloading covers from ..." (1.8.74): the sweep stops where it is (the covers being fetched finish and are kept, so is everything fetched before) and does not start again by itself, not when the host's list changes and not at the idle tick,
    // until resume() (the Scan library button), until the host is let go (forget), or until Leaf is started again. The page's own requests for a cover are still answered, and kept.
    cancel() { halted = true; epoch++; if (kickTimer) { o.clearTimer(kickTimer); kickTimer = null; } if (idleTimer) { o.clearTimer(idleTimer); idleTimer = null; } },
    resume() { if (!halted) return; halted = false; api.kick(); },
    runNow: () => sweep(),
  };
  return api;
}

module.exports = { create, MAX_COVER_BYTES };
