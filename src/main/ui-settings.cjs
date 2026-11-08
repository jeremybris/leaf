'use strict';
// Settings of the window itself, as opposed to settings of a library: for now where the slider for the size of the book covers stands (and when it was put there).
// They are kept in a small file of their own beside library.json (ui-settings.json). library.json holds every book and is written whole, so a slider that moves
// often must not rewrite it; and a damaged or missing small file only costs the default size, never the library. Only Node's built-in modules are used.
const nodeFs = require('node:fs');
const path = require('node:path');

const FILE = 'ui-settings.json';
const RENAME_TRIES = 5;

// Where the slider stands, as a whole step of 5 from 0 to 100 (50, the middle, is the size the covers had before there was a slider). Accepts a number or a text that is a number;
// anything else is "never set", null. src/renderer/cover-zoom.js (parseCoverZoom) reads a place in the same way.
function savedCoverZoom(value) {
  if (typeof value === 'string') value = /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? Number(value) : null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value / 5) * 5));
}

// The time (milliseconds since 1970) a place was chosen: anything that is not a time after 1970 is 0, older than every real one. The window compares it with the time it has kept the place itself.
function savedTime(value) {
  const at = typeof value === 'number' || typeof value === 'string' ? Number(value) : 0;
  return Number.isFinite(at) && at > 0 ? at : 0;
}

// The settings in the folder (the app's own data folder); a file that is missing, damaged or of another shape gives the settings of a window that never changed anything.
function read(folder, io = { fs: nodeFs }) {
  try {
    const saved = JSON.parse(io.fs.readFileSync(path.join(folder, FILE), 'utf8'));
    return { coverZoom: savedCoverZoom(saved && saved.coverZoom), coverZoomAt: savedTime(saved && saved.coverZoomAt) };
  } catch { return { coverZoom: null, coverZoomAt: 0 }; }
}

const waiter = new Int32Array(new SharedArrayBuffer(4));
const sleep = milliseconds => { Atomics.wait(waiter, 0, 0, milliseconds); };

// Written whole to a file beside it first and moved over the old one, so that a write that stops half way leaves the old settings, not a damaged file. On Windows a move over a file that something else
// has open for a moment (a virus scanner, the search indexer) is refused with EPERM, EBUSY or EACCES: it is tried again a few times, and when it keeps failing the file is written where it is. Throws when it cannot write at all.
function write(folder, settings, io = { fs: nodeFs, sleep }) {
  const fs = io.fs, file = path.join(folder, FILE), temporary = file + '.tmp';
  const text = JSON.stringify({ coverZoom: savedCoverZoom(settings && settings.coverZoom), coverZoomAt: savedTime(settings && settings.coverZoomAt) }, null, 2);
  fs.writeFileSync(temporary, text, 'utf8');
  for (let attempt = 1; ; attempt++) {
    try { fs.renameSync(temporary, file); return; } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error && error.code)) throw error;
      if (attempt < RENAME_TRIES) { (io.sleep || sleep)(15 * attempt); continue; }
      fs.writeFileSync(file, text, 'utf8');
      try { fs.unlinkSync(temporary); } catch {}
      return;
    }
  }
}

module.exports = { FILE, RENAME_TRIES, savedCoverZoom, savedTime, read, write };
