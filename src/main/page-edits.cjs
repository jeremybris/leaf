'use strict';
// Edit > Delete Pages and Edit > Move Pages (1.9.13). The changed book is a file of its own in Leaf's folder (userData/page-edits) and a record that lives only in memory until the person answers the question on closing:
// "Yes" puts it where the marked up copy of the book is (page-edits.cjs chooses where), "No" throws it away. Nothing here touches the library; main.cjs does that.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readState = require('./read-state.cjs');

const fsp = fs.promises;
const FOLDER = 'page-edits';
// The most a changed book may be, the same limit that is put on a copy with pen markings.
const MAX_BYTES = 1024 ** 3;
// Changed books kept at once (a chain of changes replaces the one before it, so a few is plenty).
const MAX_EDITS = 6;

const isPdfBytes = bytes => Buffer.isBuffer(bytes) && bytes.length >= 64 && bytes.subarray(0, 5).toString('latin1') === '%PDF-';
// How far through the book a page is, the way the reader saves it (the last page of the group over the number of pages, never the whole 100%).
const progressFor = (page, total) => Math.max(0, Math.min(.999, page / total));

// The record of a changed book: the book it was made from (its title, author, layout), the page to open on, and where it came from (`pageEditOf` is the id of the book that gets the changes when they are kept).
function recordFor({ id, file, stat, base, pages, page, layout, now }) {
  const total = Math.max(1, Math.floor(Number(pages)) || 1), at = Math.max(1, Math.min(total, Math.floor(Number(page)) || 1));
  return {
    id, path: file, filename: base.filename, folder: '', format: 'PDF', bytes: stat.size, modified: stat.mtimeMs, addedAt: now, lastOpenedAt: now, pageCount: total,
    title: base.title || base.filename, author: base.author || '', isbn: '', genres: [], description: '', cover: '', coverGenerated: false,
    progress: { value: progressFor(at, total), locator: null, page: at, atEnd: false, ...(readState.isRead(base.progress) ? { read: true } : base.progress && base.progress.read === false ? { read: false } : {}) }, annotations: [], layout: layout || base.layout, layoutSet: layout ? true : base.layoutSet === true, status: base.status || 'Unread', favorite: false, loose: true,
    pageEditOf: String(base.id), readSeconds: 0
  };
}

// `root` is the folder of Leaf's own files, or a function that gives it (the app answers only once it has started).
function createStore({ root, idFor }) {
  const folderOf = () => path.join(typeof root === 'function' ? root() : root, FOLDER), books = new Map();
  async function dropFile(record) { try { await fsp.rm(record.path, { force: true }); } catch {} }
  return {
    get folder() { return folderOf(); },
    get: id => books.get(id),
    has: id => books.has(id),
    list: () => [...books.values()],
    // Writes the changed PDF and makes its record. `base` is the book the changes will belong to; `pages` the number of pages the changed book has; `page` the page it opens on; `layout` the layout the reader was showing (when the person had changed it).
    async create(base, bytes, { pages, page, layout }) {
      if (!isPdfBytes(bytes)) throw Object.assign(new Error('The changed pages did not arrive as a PDF.'), { status: 400 });
      if (bytes.length > MAX_BYTES) throw Object.assign(new Error('This book is too large (over 1 GB) to change its pages.'), { status: 413 });
      const folder = folderOf();
      await fsp.mkdir(folder, { recursive: true });
      const file = path.join(folder, crypto.randomBytes(8).toString('hex') + '.pdf');
      try { await fsp.writeFile(file, bytes); } catch (error) { await fsp.rm(file, { force: true }).catch(() => {}); throw error; }
      let stat; try { stat = await fsp.stat(file); } catch (error) { await fsp.rm(file, { force: true }).catch(() => {}); throw error; }
      const record = recordFor({ id: idFor(file), file, stat, base, pages, page, layout, now: Date.now() });
      books.set(record.id, record);
      while (books.size > MAX_EDITS) { const oldest = books.values().next().value; books.delete(oldest.id); await dropFile(oldest); }
      return record;
    },
    async remove(id) { const record = books.get(id); if (!record) return false; books.delete(id); await dropFile(record); return true; },
    // Everything in the folder goes (a start, a quit): a changed book that was never kept is not kept by the next start either.
    sweepSync() { books.clear(); try { fs.rmSync(folderOf(), { recursive: true, force: true }); } catch {} }
  };
}

// Where "Yes" puts the changed book. `base` is the book that was open when the pages were changed, `standIn` the book of the library that stands in for it (its last marked up copy; the book itself when it has none).
//  - the book is itself a marked up copy: the copy is written over (it is "the marked up copy that already exists");
//  - an original that has a marked up copy: that copy is written over;
//  - otherwise a new marked up copy is made beside the book.
function chooseTarget(base, standIn) {
  if (base?.markedUpFrom) return { kind: 'copy', book: base };
  if (standIn && standIn !== base && !/\(in colour(?: \d+)?\)/i.test(path.basename(String(standIn.path || '')))) return { kind: 'copy', book: standIn };   // (a book that was coloured as a whole is not written over with pages that are not)
  return { kind: 'new' };
}

// For a book opened from outside the library (it has no card, so no record of its copies): the file of its copy, found by name beside it. Returns { file } to write over or { name } for a new copy.
function chooseLooseTarget(base, markedUp, exists = fs.existsSync) {
  const filename = path.basename(base.path);
  if (markedUp.isMarkedUpCopyName(filename)) return { file: base.path };
  let found = null;
  for (let n = 1; n <= 60; n++) { const candidate = path.join(path.dirname(base.path), markedUp.markedUpCopyName(filename, n, '')); if (exists(candidate)) found = candidate; }
  return found ? { file: found } : { name: n => markedUp.markedUpCopyName(filename, n, '') };
}

// The reading time and the place of the changed book go to the book that keeps the changes.
function carryReading(from, to) {
  if (from.progress && typeof from.progress === 'object') { to.progress = { ...from.progress, updatedAt: Date.now() }; to.status = readState.readStatus(to.progress); }
  if (Number(from.readSeconds) > 0) to.readSeconds = (Number(to.readSeconds) || 0) + Number(from.readSeconds);
  if (Number(from.lastOpenedAt) > (Number(to.lastOpenedAt) || 0)) to.lastOpenedAt = from.lastOpenedAt;
  if (from.pageCount) to.pageCount = from.pageCount;
  if (from.layoutSet === true && from.layout) { to.layout = from.layout; to.layoutSet = true; }
}

module.exports = { FOLDER, MAX_BYTES, MAX_EDITS, isPdfBytes, progressFor, recordFor, createStore, chooseTarget, chooseLooseTarget, carryReading };
