'use strict';
// Several books downloaded from the shared library this computer is connected to (1.9.16): "Download all books" in the ⋮ menu of a collection, and the books of "Colorize all books" that are on the host. A line of books is
// taken one at a time, in the background, by the download that was there before (main.cjs downloadHostBook, with `quiet`: it does not fetch the host's list again, and does not send the whole library back for every book); the window
// asks how it goes (status) and shows it in the bar at the foot of the window, and can stop it (cancel: the book in hand is let go at once and what it had written is taken away; the books that are in the library already stay).
// A book that is already downloaded is counted and left. When the host is away (not connected, cut off) the line waits and goes on when it is back, also after the program was closed: the books that were still to come are
// kept in a small file (host-downloads.json) and taken up again at the next start, once the host is connected.
// With `colour` a book is looked at first - the host's finding `mono`, asked of the host without downloading the book - and only downloaded (to be coloured, `onDownloaded`) when it is black and white.
// With `hostColour` (2.0.12, "Download All Colorized Books") the HOST colours the book and this computer downloads the coloured copy: `prepare(id, report, { signal })` asks the host and waits (report(done, total): the pages coloured so
// far), and answers { id: the book to download (the coloured copy, or the book itself when it is in colour already), coloured: true when the host had to colour it }, { skip: true } for a book that cannot be coloured, or
// { error, fatal? } (fatal: the host cannot do it at all - the line stops).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FATAL = /Add a library folder|not enough free space|cannot be kept in the library|too many files|could not be updated/i;
const AWAY = /not connected|cannot be reached|connection to the host was cut|did not answer|belongs to a shared library/i;
const CLIENT_ID = /^h[a-f0-9]{8,64}$/;

function createHostDownloads({ file, download, list, connected, hostName = () => '', hostKey = () => '', titleOf = () => '', check = null, prepare = null, onDownloaded = () => {}, notify = () => {}, now = Date.now, log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout, awayMs = 5000 } = {}) {
  let queue = [], current = null, batch = null, halted = false, pumping = false, paused = false, controller = null, retryTimer = null, saveTimer = null, notifyTimer = null, stopped = false;
  const newBatch = () => ({ total: 0, done: 0, already: 0, failed: 0, notBlackAndWhite: 0, unknown: 0, notColourable: 0, coloured: 0, hostColour: false, failures: [], message: '', startedAt: now(), finished: false });

  function saveNow() {
    clearTimer(saveTimer); saveTimer = null; if (!file) return;
    const pending = [...(current ? [{ id: current.id, colour: Boolean(current.colour), hostColour: Boolean(current.hostColour) }] : []), ...queue.map(item => ({ id: item.id, colour: Boolean(item.colour), hostColour: Boolean(item.hostColour) }))];
    const text = JSON.stringify({ version: 1, host: hostKey(), pending, at: now() });
    const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); if (!pending.length) { fs.rmSync(file, { force: true }); return; } fs.writeFileSync(temp, text, 'utf8'); fs.renameSync(temp, file); }
    catch (error) { try { fs.rmSync(temp, { force: true }); } catch {} try { fs.writeFileSync(file, text, 'utf8'); } catch (cause) { log('the books still to be downloaded could not be kept: ' + (cause && cause.message || error && error.message)); } }
  }
  function save() { if (stopped || saveTimer) return; saveTimer = setTimer(() => { saveTimer = null; try { saveNow(); } catch {} }, 600); saveTimer.unref?.(); }
  // The books that were still to come when the program was closed (of this host only): back in the line.
  function load() {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')); if (!saved || saved.version !== 1 || String(saved.host || '') !== String(hostKey() || '')) return 0;
      let added = 0; for (const item of Array.isArray(saved.pending) ? saved.pending : []) if (item && CLIENT_ID.test(String(item.id)) && !queue.some(other => other.id === item.id)) { queue.push({ id: String(item.id), colour: item.colour === true, hostColour: item.hostColour === true }); added++; }
      if (added) { batch = newBatch(); batch.total = added; batch.hostColour = queue.some(item => item.hostColour); }
      return added;
    } catch { return 0; }
  }
  function tell() { if (notifyTimer) return; notifyTimer = setTimer(() => { notifyTimer = null; try { notify(); } catch {} }, 3000); notifyTimer.unref?.(); }

  // The books asked for: those the host lists that are not in the line yet. (A book that is downloaded already is not listed by the host any more: it needs no download.)
  function start(ids, { colour = false, hostColour = false } = {}) {
    if (stopped) return status();
    const listed = new Set((list() || []).map(item => item.id)); let added = 0, skipped = 0;
    for (const id of Array.isArray(ids) ? ids : []) {
      if (!CLIENT_ID.test(String(id)) || !listed.has(String(id))) { skipped++; continue; }
      if (queue.some(item => item.id === id) || (current && current.id === id)) { const had = queue.find(item => item.id === id); if (had && colour) had.colour = true; if (had && hostColour) had.hostColour = true; continue; }
      queue.push({ id: String(id), colour: colour === true, hostColour: hostColour === true }); added++;
    }
    if (added) { halted = false; if (!batch || batch.finished) batch = newBatch(); batch.total += added; batch.finished = false; if (hostColour) batch.hostColour = true; save(); pump().catch(() => {}); }
    return { ...status(), added, skipped };
  }
  function cancel() {
    if (!batch && !queue.length && !current) return status();
    halted = true; queue = []; if (controller) { try { controller.abort(); } catch {} } clearTimer(retryTimer); retryTimer = null; paused = false; current = null;
    if (batch) { batch.finished = true; batch.message = 'stopped'; }
    saveNow(); tell(); return status();
  }
  function forget() { queue = []; current = null; batch = null; halted = true; if (controller) { try { controller.abort(); } catch {} } clearTimer(retryTimer); retryTimer = null; paused = false; saveNow(); }
  function kick() { if (stopped || halted || pumping || !queue.length) return; clearTimer(retryTimer); retryTimer = null; pump().catch(() => {}); }
  function waitAway() { paused = true; clearTimer(retryTimer); retryTimer = setTimer(() => { retryTimer = null; kick(); }, awayMs); retryTimer.unref?.(); }

  async function pump() {
    if (pumping) return; pumping = true;
    try {
      while (!halted && queue.length && !stopped) {
        if (!connected()) { waitAway(); return; }
        paused = false;
        if (!(list() || []).some(entry => entry.id === queue[0].id)) { queue.shift(); batch = batch || newBatch(); batch.already++; save(); continue; }   // (the host does not list it: it is downloaded already, or gone)
        const item = queue.shift(); current = { id: item.id, title: titleOf(item.id), received: 0, total: 0, colour: item.colour, hostColour: item.hostColour === true, stage: item.hostColour && prepare ? 'coloring' : item.colour ? 'looking' : 'downloading' };
        if (!batch) batch = newBatch();
        if (item.colour && check) {
          let mono = null; try { mono = await check(item.id); } catch { mono = null; }
          if (halted || stopped) { queue.unshift(item); break; }
          if (mono !== true) { if (mono === false) batch.notBlackAndWhite++; else batch.unknown++; current = null; save(); tell(); continue; }
          current.stage = 'downloading';
        }
        // The host colours the book first (2.0.12): what is downloaded is its coloured copy.
        let target = item.id;
        if (item.hostColour && prepare) {
          controller = typeof AbortController === 'function' ? new AbortController() : null;
          let ready; try { ready = await prepare(item.id, (done, total) => { if (current) { current.received = Number(done) || 0; current.total = Number(total) || 0; } }, { signal: controller && controller.signal }); } catch (error) { ready = { error: error && error.message || 'The book could not be colored.' }; }
          controller = null;
          if (halted) { current = null; break; }
          if (stopped) { queue.unshift(item); break; }
          const reason = String(ready && ready.error || '');
          if (reason && AWAY.test(reason)) { queue.unshift(item); current = null; waitAway(); return; }
          if (ready && ready.fatal) { batch.message = reason; batch.failed++; batch.failures.push({ id: item.id, error: reason }); queue = []; halted = true; current = null; break; }
          if (ready && ready.skip) { batch.notColourable++; current = null; save(); tell(); continue; }
          if (!ready || !ready.id) { batch.failed++; if (batch.failures.length < 20) batch.failures.push({ id: item.id, error: reason || 'The book could not be colored.' }); current = null; save(); tell(); continue; }
          if (ready.coloured) batch.coloured++;
          target = String(ready.id); current.stage = 'downloading'; current.received = 0; current.total = 0;
        }
        controller = typeof AbortController === 'function' ? new AbortController() : null;
        let result; try { result = await download(target, (received, total) => { if (current) { current.received = Number(received) || 0; current.total = Number(total) || 0; } }, { quiet: true, signal: controller && controller.signal }); } catch (error) { result = { ok: false, error: error && error.message || 'The book could not be downloaded.' }; }
        controller = null;
        if (result && result.ok) { if (result.already) batch.already++; else batch.done++; if (item.colour && result.id) { try { onDownloaded(result.id, item); } catch {} } current = null; save(); tell(); continue; }
        if (result && result.cancelled) { current = null; break; }
        const message = String(result && result.error || 'The book could not be downloaded.');
        if (AWAY.test(message)) { queue.unshift(item); current = null; waitAway(); return; }
        if (FATAL.test(message)) { batch.message = message; batch.failed++; batch.failures.push({ id: item.id, error: message }); queue = []; halted = true; current = null; break; }
        batch.failed++; if (batch.failures.length < 20) batch.failures.push({ id: item.id, error: message }); current = null; save(); tell();
      }
    } finally {
      pumping = false; current = null;
      if (!queue.length && batch && !paused) batch.finished = true;
      save(); tell();
    }
  }

  function status() {
    const waiting = queue.length + (current ? 1 : 0), running = !halted && (pumping || waiting > 0);
    return { running, paused: paused && waiting > 0, halted, host: hostName() || '', total: batch ? batch.total : 0, done: batch ? batch.done + batch.already : 0, failed: batch ? batch.failed : 0, notBlackAndWhite: batch ? batch.notBlackAndWhite : 0, unknown: batch ? batch.unknown : 0, notColourable: batch ? batch.notColourable : 0, coloured: batch ? batch.coloured : 0, hostColour: Boolean(batch && batch.hostColour), waiting, current: current ? { id: current.id, title: current.title, received: current.received, total: current.total, stage: current.stage, hostColour: current.hostColour === true } : null, message: batch ? batch.message : '', finished: Boolean(batch && batch.finished && !waiting), failures: batch ? batch.failures.slice(0, 5) : [] };
  }
  function seen() { if (batch && batch.finished && !queue.length && !current) batch = null; return status(); }
  function stop() { stopped = true; clearTimer(retryTimer); clearTimer(notifyTimer); try { saveNow(); } catch {} if (controller) { try { controller.abort(); } catch {} } }

  return { start, cancel, forget, kick, load, status, seen, stop, flush: saveNow, queue: () => queue.slice(), isRunning: () => pumping };
}

module.exports = { createHostDownloads, FATAL, AWAY, CLIENT_ID };
