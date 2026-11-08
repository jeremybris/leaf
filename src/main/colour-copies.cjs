'use strict';
// A whole book coloured (1.8.87): "Colorize entire book" in a cover's ⋮ menu, and every book that is given a heart. The colouring is done in the
// background by the hidden worker window (src.js with ?worker=1, reader.js prepareFindings: the job kind 'colorize-book'), which first looks whether
// the book is black and white at all — one that is in colour already cannot be coloured, and the menu says so — then paints and composes every page as
// the reader does and posts each here (page). When the last has come (finish) the pages are put together into a new file beside the original: a .cbz
// of the coloured pages for a comic (an archive of any kind, or a single picture), a PDF of them for a PDF — written by the `saveCopy` the program
// gives, which names it "<name> (in colour).cbz" (marked-up-copies.cjs) and registers it as a marked up copy of the original, so that it stands in
// for the original in the library as a copy with pen markings does. The pages wait in `dir` meanwhile, one file each, and are swept up afterwards.
// A colouring that is cut short (the program is closed, the worker window goes: 1.9.16) is not lost: each page is written whole (a temporary name, then renamed), the folder of the pages keeps a note of the file they were made from
// and of the names of the pages, and the next start of the same book's colouring goes on from the pages that are there (`have` tells the worker which to leave out) instead of making them all again.
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');

const ARCHIVES = new Set(['CBR', 'CBZ', 'ZIP', 'RAR', 'RAR5', '7Z']), PICTURES = new Set(['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF']);
const colourable = book => Boolean(book && (book.format === 'PDF' || ARCHIVES.has(book.format) || PICTURES.has(book.format)));
const JOB_AGE_MS = 6 * 60 * 60 * 1000;   // a job that never finished (the window went) is forgotten after this, so the book can be asked for again
// Is this page whole? (a file cut by the end of the program has no end: a JPEG ends with FFD9, a PNG with its IEND chunk, a WebP's length is its RIFF size)
function intactPage(data, ext) {
  if (!data || data.length < 16) return false;
  const tail = data.subarray(data.length - 12);
  if (ext === 'jpg' || ext === 'jpeg') { let end = data.length; while (end > 2 && data[end - 1] === 0) end--; return data[0] === 0xff && data[1] === 0xd8 && data[end - 2] === 0xff && data[end - 1] === 0xd9; }
  if (ext === 'png') return data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && tail.subarray(4).equals(Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]));
  if (ext === 'webp') return data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP' && data.readUInt32LE(4) + 8 <= data.length;
  if (ext === 'gif') return data[data.length - 1] === 0x3b;
  return true;
}
// A file written whole: under a name of its own, then put in its place (the same folder: the rename is one step).
async function writeWhole(file, data) { const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.part'; try { await fsp.writeFile(temp, data); await fsp.rename(temp, file); } catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); throw error; } }
const fingerprintOf = book => String(book?.id) + '|' + (Number(book?.bytes) || 0) + '|' + (Number(book?.modified) || 0);
const extensionOf = type => type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type === 'image/gif' ? 'gif' : type === 'image/bmp' ? 'bmp' : type === 'image/avif' ? 'avif' : 'jpg';

function createColourCopies({ dir, zipWriter, pdfWriter, saveCopy, ask = () => {}, log = () => {}, now = Date.now } = {}) {
  const jobs = new Map();   // bookId → the job
  const pagesDir = id => path.join(dir, String(id).replace(/[^A-Za-z0-9._-]+/g, '_'));
  const publicJob = job => job ? { bookId: job.bookId, state: job.state, done: job.done, total: job.total, error: job.error, auto: job.auto, startedAt: job.startedAt, finishedAt: job.finishedAt, copy: job.copy, title: job.title } : null;

  // A book's colouring started (a job already running, or just finished, is returned as it is): the job, or {state: 'not-colourable'} for a book that is not a comic or a PDF.
  async function start(book, { auto = false } = {}) {
    if (!colourable(book)) return { bookId: book?.id, state: 'not-colourable', error: 'Only comics, pictures and PDFs can be coloured.' };
    const running = jobs.get(book.id);
    if (running && (running.state === 'queued' || running.state === 'colouring') && now() - running.startedAt < JOB_AGE_MS) return publicJob(running);
    const job = { bookId: book.id, title: book.title || book.filename || '', state: 'queued', done: 0, total: 0, error: '', auto, startedAt: now(), finishedAt: 0, copy: null, names: new Map(), fingerprint: fingerprintOf(book) };
    jobs.set(book.id, job);
    try { await resume(book, job); } catch (error) { log('the pages kept could not be read: ' + (error?.message || error)); await fsp.rm(pagesDir(book.id), { recursive: true, force: true }).catch(() => {}); await fsp.mkdir(pagesDir(book.id), { recursive: true }); job.names.clear(); job.done = 0; job.total = 0; }
    try { ask({ bookId: book.id, kind: 'colorize-book', page: null, book, key: book.id + '|colorize-book', background: true }); } catch (error) { job.state = 'failed'; job.error = error?.message || String(error); }
    return publicJob(job);
  }
  // The folder of the pages: new (with the note of the file they are made from) or, when it holds the pages of an earlier run of the same file, those pages that are whole.
  async function resume(book, job) {
    const dirOf = pagesDir(book.id), note = path.join(dirOf, 'book.json'), namesFile = path.join(dirOf, 'names.txt'); let kept = null;
    try { const saved = JSON.parse(await fsp.readFile(note, 'utf8')); if (saved && saved.fingerprint === job.fingerprint) kept = saved; } catch {}
    if (!kept) { await fsp.rm(dirOf, { recursive: true, force: true }).catch(() => {}); await fsp.mkdir(dirOf, { recursive: true }); await writeWhole(note, JSON.stringify({ version: 1, fingerprint: job.fingerprint, total: 0 })); return; }
    job.total = Number(kept.total) || 0;
    const names = new Map(); try { for (const line of (await fsp.readFile(namesFile, 'utf8')).split('\n')) { const tab = line.indexOf('\t'); if (tab > 0 && line.length > tab + 1) names.set(Number(line.slice(0, tab)), line.slice(tab + 1)); } } catch {}
    let entries = []; try { entries = await fsp.readdir(dirOf); } catch {}
    for (const entry of entries) {
      const match = /^(\d{5})\.([a-z0-9]+)$/.exec(entry); if (!match) continue;
      const file = path.join(dirOf, entry), at = Number(match[1]); let data = null; try { data = await fsp.readFile(file); } catch {}
      if (!intactPage(data, match[2])) { await fsp.rm(file, { force: true }).catch(() => {}); continue; }
      job.names.set(at, { file, name: names.get(at) || 'page-' + (at + 1), ext: match[2] });
    }
    job.done = job.names.size;
  }
  // A page of the book, coloured (a JPEG) or left as it was (a page in colour already: its own bytes), kept until the book is put together.
  async function page(bookId, { index, total, name, type }, data) {
    const job = jobs.get(bookId); if (!job || (job.state !== 'queued' && job.state !== 'colouring')) return null;
    job.state = 'colouring'; const wasTotal = job.total; job.total = Math.max(job.total, Number(total) || 0);
    const at = Math.max(0, Math.floor(Number(index) || 0)), ext = extensionOf(type), file = path.join(pagesDir(bookId), String(at).padStart(5, '0') + '.' + ext), label = String(name || 'page-' + (at + 1));
    await writeWhole(file, data);
    try { await fsp.appendFile(path.join(pagesDir(bookId), 'names.txt'), at + '\t' + label.replace(/[\r\n\t]+/g, ' ') + '\n'); if (job.total !== wasTotal) await writeWhole(path.join(pagesDir(bookId), 'book.json'), JSON.stringify({ version: 1, fingerprint: job.fingerprint, total: job.total })); } catch (error) { log('the note of the pages could not be written: ' + (error?.message || error)); }
    job.names.set(at, { file, name: label, ext });
    job.done = job.names.size;
    return publicJob(job);
  }
  // The book finished: in colour already (nothing to do, the menu tells the person), failed, or whole — then put together and saved beside the original.
  async function finish(book, { inColour = false, error = '', total = 0 } = {}) {
    const job = jobs.get(book?.id); if (!job) return null;
    job.finishedAt = now();
    try {
      if (inColour) { job.state = 'in-colour'; job.error = 'This book cannot be colorized because it is already in color.'; return publicJob(job); }
      if (error) { job.state = 'failed'; job.error = String(error).slice(0, 300); return publicJob(job); }
      const count = Math.max(Number(total) || 0, job.total); if (!job.names.size || (count && job.names.size < count)) { job.state = 'failed'; job.error = 'Only ' + job.names.size + ' of ' + count + ' pages were coloured.'; return publicJob(job); }
      const pages = [...job.names.entries()].sort((a, b) => a[0] - b[0]).map(entry => entry[1]);
      const ext = book.format === 'PDF' ? 'pdf' : PICTURES.has(book.format) ? pages[0].ext : 'cbz';
      const copy = await saveCopy(book, ext, 'colour', async temp => {
        if (ext === 'pdf') { const writer = await pdfWriter.create(temp, { title: book.title || '' }); try { for (const item of pages) await writer.addPage(await fsp.readFile(item.file)); await writer.close(); } catch (cause) { await writer.abort(); throw cause; } }
        else if (ext === 'cbz') { const writer = await zipWriter.create(temp); try { for (const item of pages) await writer.add(entryName(item), await fsp.readFile(item.file)); await writer.close(); } catch (cause) { try { await writer.close(); } catch {} throw cause; } }
        else await fsp.copyFile(pages[0].file, temp);
      });
      job.copy = copy || null; job.state = 'done';
      return publicJob(job);
    } catch (cause) { job.state = 'failed'; job.error = 'The coloured copy could not be saved: ' + (cause?.message || cause); log(job.error); return publicJob(job); }
    finally { await fsp.rm(pagesDir(book.id), { recursive: true, force: true }).catch(() => {}); }
  }
  // The name a page keeps in the copy: its own, with the extension of what it is now (a coloured page is a JPEG whatever it was), so the pages stay in their order.
  function entryName(item) { const base = String(item.name).replace(/\\/g, '/').split('/').pop() || 'page', stem = base.replace(/\.[A-Za-z0-9]{1,5}$/, ''); return stem + '.' + item.ext; }
  // The pages that are kept (the worker leaves them out), and a job that the worker window's end cut short (it can be started again: the pages stay).
  const have = bookId => { const job = jobs.get(bookId); return job ? [...job.names.keys()].sort((a, b) => a - b) : []; };
  function interrupted(bookId) { const job = jobs.get(bookId); if (!job || (job.state !== 'queued' && job.state !== 'colouring')) return false; job.state = 'interrupted'; job.error = 'The background work was stopped before the book was finished.'; job.finishedAt = now(); return true; }
  // The folders of colourings that were cut short and not gone on with: older than `maxAgeMs` (two weeks) and not a job of this run.
  async function sweepOld(maxAgeMs = 14 * 24 * 60 * 60 * 1000) {
    let entries; try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return 0; } let removed = 0;
    for (const entry of entries) { if (!entry.isDirectory()) continue; const full = path.join(dir, entry.name); try { if (Date.now() - (await fsp.stat(full)).mtimeMs > maxAgeMs) { await fsp.rm(full, { recursive: true, force: true }); removed++; } } catch {} }
    return removed;
  }
  const status = bookId => publicJob(jobs.get(bookId));
  const all = () => [...jobs.values()].map(publicJob);
  function forget(bookId) { jobs.delete(bookId); }
  function running() { return [...jobs.values()].filter(job => job.state === 'queued' || job.state === 'colouring').length; }
  return { start, page, finish, status, all, forget, running, have, interrupted, sweepOld, colourable, entryName, dir };
}

module.exports = { createColourCopies, colourable, extensionOf, intactPage, fingerprintOf, ARCHIVES, PICTURES };
