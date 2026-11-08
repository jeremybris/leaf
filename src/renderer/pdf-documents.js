import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
import { appendDocumentData, INFO_KEYS } from './pdf-restore.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
export const pdfWasmUrl = new URL('pdfjs/wasm/', document.baseURI).href;
export const pdfWorkerSrc = new URL(pdfWorkerUrl, document.baseURI).href;
export { pdfjsLib };

// Opening a PDF over HTTP range requests costs hundreds of small requests: the cross-reference table
// and the page tree are read piece by piece. On a first open the reader, the page-count job and the
// cover generator each used to open their own copy of the same file, and the cover sweep opened one
// document per CPU thread on top of that. The resulting flood made Chromium refuse fetches, which
// PDF.js took for a damaged file and answered by scanning the whole document, so a large book could
// sit on "Loading" for minutes. Every consumer now shares one document per file, only a couple of
// documents load at a time, and the reader is served before background jobs.
const MAX_LOADING = 2, IDLE_CLOSE_MS = 4000, DEFAULTS = { rangeChunkSize: 65536, disableStream: true, disableAutoFetch: true, useWorkerFetch: true };
const LARGE_PDF_THRESHOLD = 64 * 1024 * 1024, VERY_LARGE_PDF_THRESHOLD = 2 * 1024 * 1024 * 1024, LARGE_PDF_RANGE_CHUNK_SIZE = 1024 * 1024;
// Over HTTP, every object PDF.js visits while opening a book costs a whole chunk: a flat page tree of 200 pages
// read in 1 MiB chunks moved 200 MB before the first page showed (20 s for a 257 MB book); 256 KiB chunks open
// the same book in 2 s and still fetch a page's image in a handful of requests.
const HTTP_RANGE_CHUNK_SIZE = 256 * 1024;

// In the desktop app the file is read through the main process instead of the local web server. PDF.js
// asks for byte ranges through this transport; each answer is a direct read of the file on disk rather
// than a browser network request, which is what made large PDFs slow to open.
const LOCAL_BOOK = /^\/api\/book\/([a-f0-9]+)\/file$/;
const toArrayBuffer = chunk => chunk instanceof ArrayBuffer ? chunk : (chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength ? chunk.buffer : chunk.slice().buffer);
// A range PDF.js asks for can be large (a page's images, or the whole file when it rebuilds a damaged
// cross-reference table). It is read from disk in pieces of a few megabytes and handed to PDF.js in one
// go: its range reader expects the range it asked for, not parts of it.
const MAX_PIECE = 4 * 1024 * 1024;
// Above 2 GiB a request for this much at once means PDF.js has given up on the book's own index and wants the whole
// file to rebuild it. It cannot be held in memory (a 3.6 GB request once took the reader to 7 GB and left the loader
// stuck for good), so it is refused: the book fails to open with a message and the loader is free again.
const MAX_TRANSPORT_RANGE = 1024 * 1024 * 1024;
// Byte ranges in flight, for the reader's slow-loading log.
const pendingRanges = new Map();
let rangeCounter = 0, rangeTotals = { count: 0, bytes: 0 };
class IpcRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  constructor(bookId, length, initialData, maxRange = Infinity) { super(length, initialData, false); this.bookId = bookId; this.maxRange = maxRange; this.failure = null; this.onFailure = null; }
  async requestDataRange(begin, end) {
    if (end - begin > this.maxRange) {
      this.failure = new Error('This PDF could not be opened: its index cannot be read and rebuilding it would mean loading all ' + (Math.round(this.length / 1e8) / 10) + ' GB of the file at once.');
      console.warn('PDF range too large to read (' + begin + '-' + end + '):', this.failure.message); this.onFailure?.(this.failure); return;
    }
    const ticket = ++rangeCounter; pendingRanges.set(ticket, { bookId: this.bookId, begin, end, started: performance.now() });
    try {
      const pieces = [];
      for (let start = begin; start < end && !this.failure; start += MAX_PIECE) {
        const chunk = await window.leaf.readBookRange(this.bookId, start, Math.min(end, start + MAX_PIECE));
        pieces.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
      }
      if (this.failure) return;
      let data;
      if (pieces.length === 1) data = toArrayBuffer(pieces[0]);
      else { const joined = new Uint8Array(pieces.reduce((total, piece) => total + piece.byteLength, 0)); let offset = 0; for (const piece of pieces) { joined.set(piece, offset); offset += piece.byteLength; } data = joined.buffer; }
      rangeTotals.count++; rangeTotals.bytes += end - begin;
      this.onDataRange(begin, data);
    } catch (error) { console.warn('PDF range read failed (' + begin + '-' + end + '):', error); this.failure = error; this.onFailure?.(error); }
    finally { pendingRanges.delete(ticket); }
  }
}
async function documentParameters(source) {
  const bookId = LOCAL_BOOK.exec(String(source?.url || ''))?.[1];
  if (!bookId || !window.leaf?.openBookFile || !window.leaf?.readBookRange) return { ...source };
  const info = await window.leaf.openBookFile(bookId);
  if (!info?.ok) throw new Error(info?.error || 'Could not open this book file.');
  // Keep ordinary large files on PDF.js's HTTP range reader. For files above 2 GiB, use the
  // main-process range bridge: Chromium can fail while allocating large response buffers even
  // when the server supports ranges. This bridge only transfers the 1 MiB ranges PDF.js asks for.
  if (Number(info.size) > VERY_LARGE_PDF_THRESHOLD) {
    const initialData = toArrayBuffer(await window.leaf.readBookRange(bookId, 0, Math.min(info.size, LARGE_PDF_RANGE_CHUNK_SIZE)));
    const transport = new IpcRangeTransport(bookId, info.size, new Uint8Array(initialData), MAX_TRANSPORT_RANGE);
    return { range: transport, length: info.size, rangeChunkSize: LARGE_PDF_RANGE_CHUNK_SIZE };
  }
  if (Number(info.size) > LARGE_PDF_THRESHOLD) {
    return { ...source, rangeChunkSize: HTTP_RANGE_CHUNK_SIZE, disableStream: true, disableAutoFetch: true };
  }
  const initialData = toArrayBuffer(await window.leaf.readBookRange(bookId, 0, Math.min(info.size, DEFAULTS.rangeChunkSize)));
  const transport = new IpcRangeTransport(bookId, info.size, new Uint8Array(initialData));
  return { range: transport, length: info.size };
}
const documents = new Map();
let loading = 0;
const waiting = [];

function grantSlot() { if (loading >= MAX_LOADING || !waiting.length) return; loading++; waiting.shift()(); }
// The reader (priority) never queues behind background jobs: a cover or page-count job that hangs must not keep a book from opening.
function waitForSlot(priority) { if (priority) { loading++; return Promise.resolve(); } return new Promise(resolve => { waiting.push(resolve); grantSlot(); }); }
function releaseSlot() { loading = Math.max(0, loading - 1); grantSlot(); }
function retain(entry) { entry.refs++; clearTimeout(entry.idleTimer); entry.idleTimer = null; return entry.promise; }

// `key` identifies the file (its URL); `source` holds the PDF.js document parameters.
// The returned document stays open until every holder has called releasePdfDocument for the key.
export async function acquirePdfDocument(key, source, { priority = false } = {}) {
  let entry = documents.get(key);
  if (entry) return retain(entry);
  await waitForSlot(priority);
  entry = documents.get(key);
  if (entry) { releaseSlot(); return retain(entry); }
  entry = { task: null, refs: 1, idleTimer: null, promise: null, started: performance.now(), loaded: false, key };
  entry.promise = (async () => {
    const parameters = await documentParameters(source), task = pdfjsLib.getDocument({ ...DEFAULTS, wasmUrl: pdfWasmUrl, ...parameters });
    entry.task = task;
    if (parameters.range) parameters.range.onFailure = () => task.destroy().catch(() => {});
    // When the range bridge gave the book up, its own message says why; PDF.js would only report "Loading aborted".
    let document; try { document = await task.promise; } catch (error) { throw parameters.range?.failure || error; }
    entry.loaded = true; return document;
  })().finally(releaseSlot);
  documents.set(key, entry);
  try { return await entry.promise; }
  catch (error) { if (documents.get(key) === entry) documents.delete(key); entry.task?.destroy().catch(() => {}); throw error; }
}

// Documents linger briefly after their last holder lets go, so a cover job that follows a page count
// (or a reopened book) does not pay the opening cost twice.
export function releasePdfDocument(key) {
  const entry = documents.get(key);
  if (!entry) return;
  entry.refs = Math.max(0, entry.refs - 1);
  if (entry.refs) return;
  clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => { if (entry.refs || documents.get(key) !== entry) return; documents.delete(key); entry.task?.destroy().catch(() => {}); }, IDLE_CLOSE_MS);
}

// What the loader is doing right now, for the reader's slow-loading log.
export function pdfLoaderStatus() {
  const now = performance.now(), entries = [...documents.values()];
  const stillLoading = entries.filter(entry => !entry.loaded).map(entry => entry.key.replace(/^\/api\/book\//, '').replace(/\/file$/, '') + ' (' + Math.round((now - entry.started) / 100) / 10 + ' s)');
  const ranges = [...pendingRanges.values()].sort((a, b) => a.started - b.started);
  const oldest = ranges[0];
  return {
    open: entries.length, loading, waiting: waiting.length, stillLoading,
    pendingRanges: ranges.length, oldestRange: oldest ? { begin: oldest.begin, end: oldest.end, waitedMs: Math.round(now - oldest.started) } : null,
    rangesRead: rangeTotals.count, bytesRead: rangeTotals.bytes,
  };
}

// ---- Edit > Delete Pages / Move Pages (1.9.13). The pages are changed on a copy of the WHOLE file held in memory: PDF.js's extractPages cannot run on the reader's own document, which is read piece by piece
// (it fails with "missing data" on a large book). `pageInfos` comes from page-edit.js (pageInfosFor). The answer is the bytes of the new PDF.
export async function readWholeBook(bookId, limit = 0) {
  if (!window.leaf?.openBookFile || !window.leaf?.readBookRange) throw new Error('The pages of a book can only be changed in the Leaf app.');
  const info = await window.leaf.openBookFile(String(bookId));
  if (!info?.ok) throw new Error(info?.error || 'Could not open this book file.');
  const size = Number(info.size);
  if (!(size > 0)) throw new Error('This book file is empty.');
  if (limit && size > limit) throw new Error('This book is too large to change its pages.');
  const bytes = new Uint8Array(size);
  for (let start = 0; start < size; start += MAX_PIECE) bytes.set(new Uint8Array(toArrayBuffer(await window.leaf.readBookRange(String(bookId), start, Math.min(size, start + MAX_PIECE)))), start);
  return bytes;
}
// What PDF.js leaves out of a merge (Edit > Insert Pages, 1.9.15: the page labels and the Info strings of the book) is put back (pdf-restore.js) and the result is read back with PDF.js - the pages, the labels, a title - before it is used; if it does not hold, the book is as PDF.js made it.
// A book of more than 256 MB is not opened a second time in memory: its new end has been checked on the bytes.
const VERIFY_LIMIT = 256 * 1024 * 1024;
export async function restoreDocumentData(bytes, data, pages) {
  let patched = null; try { patched = appendDocumentData(bytes, data); } catch { patched = null; }
  if (!patched) return bytes;
  if (patched.length > VERIFY_LIMIT) return patched;
  let document = null;
  try {
    document = await pdfjsLib.getDocument({ ...DEFAULTS, wasmUrl: pdfWasmUrl, data: patched.slice() }).promise;
    const labels = data.labels ? await document.getPageLabels() : null, info = (await document.getMetadata())?.info || {};
    const labelsHold = !data.labels || (Array.isArray(labels) && labels.length === pages && labels.every((label, at) => label === String(data.labels[at] ?? '')));
    const infoHolds = INFO_KEYS.every(key => !data.info?.[key]?.trim() || (typeof info[key] === 'string' && info[key].length > 0));
    return document.numPages === pages && labelsHold && infoHolds ? patched : bytes;
  } catch { return bytes; }
  finally { await document?.destroy().catch(() => {}); }
}
export async function extractPdfPages(bytes, pageInfos) {
  const document = await pdfjsLib.getDocument({ ...DEFAULTS, wasmUrl: pdfWasmUrl, data: bytes }).promise;
  try {
    const changed = await document.extractPages(pageInfos);
    if (!changed || !changed.length) throw new Error('The pages of this PDF could not be changed.');
    return changed instanceof Uint8Array ? changed : new Uint8Array(changed);
  } finally { await document.destroy().catch(() => {}); }
}
