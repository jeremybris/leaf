// Text recognition for pages that have no text layer (scanned or rasterised pages), used to find a
// contents page and its entries. The engine (tesseract.js) runs in its own worker and is loaded from
// the app's own files, so it works offline. It is started on first use and kept for the session. While pages wait for it (the first pages of many books are read in a search), more engines are started (see poolLimit), each on its own thread;
// they are let go when the work is done.
import Tesseract from 'tesseract.js/dist/tesseract.esm.min.js';
import { weighLines, usableWords } from './ocr-text.js';
export { ocrItems, ocrNumberText, ocrQuality, weighLines } from './ocr-text.js';
const { createWorker, PSM } = Tesseract;

const ASSETS = new URL('tesseract/', document.baseURI).href;
// Small WebAssembly module using a SIMD instruction; validating it tells whether the faster core can be used.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
let failed = null;

function core() { let simd = false; try { simd = WebAssembly.validate(SIMD); } catch {} return ASSETS + (simd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'); }

// How many engines may run at once: a thread each, and about 100 MB each. Half the processors, between one and four, and two at most on a computer that says it has 4 GB or less.
export function poolLimit(cores = navigator.hardwareConcurrency, memory = navigator.deviceMemory) {
  const half = Math.max(1, Math.min(4, Math.floor((Number(cores) || 4) / 2)));
  return Number(memory) > 0 && Number(memory) <= 4 ? Math.min(2, half) : half;
}
const IDLE_MS = 30000;
const pool = [], waiting = [];   // pool: { worker, mode, digits, busy }; waiting: the pages that no engine has taken yet
let starting = 0, capacity = Infinity, idleTimer = null;

// Sparse-text segmentation finds words scattered over pictures (a contents list printed on a photo); the DPI hint
// keeps the engine's size heuristics right for a page rendered at about 1400 pixels wide.
function startEngine() {
  starting++;
  createWorker('eng', 1, { workerPath: ASSETS + 'worker.min.js', corePath: core(), langPath: ASSETS, gzip: true, cacheMethod: 'none', logger: () => {}, errorHandler: () => {} })
    .then(async worker => { await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '300' }); return worker; })
    .then(worker => { starting--; pool.push({ worker, mode: 'sparse', digits: false, dpi: 300, busy: false }); pump(); })
    .catch(error => {
      starting--;
      // The first engine that cannot start is the end of text recognition (as it always was); a later one only means that fewer run at once.
      if (!pool.length && !starting) { failed = error instanceof Error ? error : new Error('The text recognition engine could not be started.'); while (waiting.length) waiting.shift().reject(failed); }
      else { capacity = Math.min(capacity, pool.length + starting); pump(); }
    });
}
function pump() {
  clearTimeout(idleTimer); idleTimer = null;
  while (waiting.length) {
    const free = pool.find(entry => !entry.busy);
    if (free) { start(free, waiting.shift()); continue; }
    // No engine is free: another is started, while there is room for it, for as many pages as are waiting.
    if (pool.length + starting < Math.min(poolLimit(), capacity) && starting < waiting.length) startEngine();
    break;
  }
  if (!waiting.length && pool.length > 1 && pool.every(entry => !entry.busy)) idleTimer = setTimeout(releaseSpare, IDLE_MS);
}
function releaseSpare() {
  idleTimer = null;
  while (pool.length > 1 && !waiting.length) { const spare = pool.findLast(entry => !entry.busy); if (!spare) break; pool.splice(pool.indexOf(spare), 1); spare.worker.terminate().catch(() => {}); }
}

// Segmentation modes: "sparse" finds words scattered over a picture (a whole page); "block" reads a small crop
// as one block of text, which catches a lone number that sparse mode dismisses as noise.
// "auto" lets the engine find the blocks and paragraphs of a page of prose, for reading a page's text to summarize it.
// "word" and "line" read a crop that holds one word, or one line, and nothing else (a page number cut out of a column of them).
const MODES = { sparse: PSM.SPARSE_TEXT, block: PSM.SINGLE_BLOCK, auto: PSM.AUTO, word: PSM.SINGLE_WORD, line: PSM.SINGLE_LINE };

// Recognises the text on a canvas. Returns words with their boxes in canvas pixels, grouped by line.
// Each engine reads one page at a time, so that a mode change always applies to the recognition that asked for it; with several engines, several pages are read at once.
// With `weigh`, each line is also weighed (see weighLines) so bold lines can be told from the rest: `true` weighs
// the lines on `canvas`, a canvas weighs them there instead (the page as rendered, when `canvas` is a thresholded copy).
// With `digits`, only the characters 0-9 are recognised. With `raw`, every word is kept, whatever its confidence, as { text, confidence, box } (a crop of one number or one title is read
// with no page around it to judge it by, and the caller weighs the words); when the engine finds no line at all, the plain text it made of the crop is returned as one word.
// With `urgent`, the page goes ahead of the pages waiting (what the reader shows or says now, before pages read ahead for later). With `group` (any
// string), the page can be brought to the front later with expedite(group): the crops of a comic page read ahead for later carry the page's name, and
// go to the front the moment that page is the one on screen (1.8.81).
// With `dpi`, the engine is told how large the page's pixels are (its default here is 300, right for a page rendered about 1400 pixels wide; a page rendered smaller
// says so, else its ordinary text is taken for specks and passed over — 1.8.89).
export function recognizeCanvas(canvas, { mode = 'sparse', weigh = false, digits = false, raw = false, urgent = false, group = null, dpi = 300 } = {}) {
  if (failed) return Promise.reject(failed);
  return new Promise((resolve, reject) => { const job = { canvas, mode, weigh, digits, raw, group, dpi: Math.max(70, Math.min(600, Math.round(Number(dpi) || 300))), resolve, reject }; if (urgent) waiting.unshift(job); else waiting.push(job); pump(); });
}
// The pages waiting under `group` go to the front of the line, in their order; returns how many did.
export function expedite(group) {
  if (!group) return 0;
  const picked = waiting.filter(job => job.group === group);
  if (!picked.length) return 0;
  for (const job of picked) waiting.splice(waiting.indexOf(job), 1);
  waiting.unshift(...picked);
  return picked.length;
}
// For the reader's slow-loading log.
export function ocrStatus() { return { started: pool.length > 0 || starting > 0, failed: Boolean(failed), busy: pool.some(entry => entry.busy), queued: waiting.length }; }
// (The engine is free again before the page's reader is told: its next page, asked for at once, finds this engine and does not start another.)
// A page that an engine has not answered in this long is given up on (1.9.85): an engine that was lost on a page (its thread stopped answering) held its page, and everything that waited for the answer, for ever. The engine is let go
// (a new one takes its place when pages wait), and the page is asked again once, of another engine; a second silence is an error for whoever asked.
const RECOGNIZE_LIMIT_MS = 60000;
function start(entry, job) {
  entry.busy = true;
  let over = false;
  const timer = setTimeout(() => {
    over = true; const at = pool.indexOf(entry); if (at >= 0) pool.splice(at, 1); entry.worker.terminate().catch(() => {});
    if (!job.retried) { job.retried = true; waiting.unshift(job); } else job.reject(new Error('The text recognition engine did not answer in time.'));
    pump();
  }, RECOGNIZE_LIMIT_MS);
  recognize(entry, job.canvas, job.mode, job.weigh, job.digits, job.raw, job.dpi).then(value => { clearTimeout(timer); if (over) return; entry.busy = false; job.resolve(value); pump(); }, error => { clearTimeout(timer); if (over) return; entry.busy = false; job.reject(error); pump(); });
}
async function recognize(entry, canvas, mode, weigh, digits, raw, dpi = 300) {
  const worker = entry.worker;
  if (mode !== entry.mode || digits !== entry.digits || dpi !== (entry.dpi || 300)) { await worker.setParameters({ tessedit_pageseg_mode: MODES[mode] || PSM.SPARSE_TEXT, tessedit_char_whitelist: digits ? '0123456789' : '', user_defined_dpi: String(dpi) }); entry.mode = mode; entry.digits = digits; entry.dpi = dpi; }
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: raw });
  const lines = [];
  let paragraphIndex = 0;
  for (const block of data.blocks || []) for (const paragraph of block.paragraphs || []) {
    for (const line of paragraph.lines || []) {
      const words = raw ? (line.words || []).filter(word => String(word.text || '').trim() && word.bbox).map(word => ({ text: String(word.text).trim(), confidence: word.confidence, box: word.bbox })) : usableWords(line.words);
      if (words.length) lines.push({ words, box: line.bbox, baseline: line.baseline ? (line.baseline.y0 + line.baseline.y1) / 2 : line.bbox.y1, rowHeight: line.rowAttributes?.rowHeight || (line.bbox.y1 - line.bbox.y0), confidence: line.confidence, paragraph: paragraphIndex });
    }
    paragraphIndex++;   // (which paragraph of the page a line belongs to, for reading the page as prose)
  }
  if (raw && !lines.length && data.text && data.text.trim()) lines.push({ words: [{ text: data.text.trim(), confidence: 0, box: { x0: 0, y0: 0, x1: canvas.width, y1: canvas.height } }], box: { x0: 0, y0: 0, x1: canvas.width, y1: canvas.height }, baseline: canvas.height, rowHeight: canvas.height, confidence: 0, paragraph: 0 });
  const source = weigh === true ? canvas : weigh;
  if (source) { try { weighLines(source, lines); } catch (error) { console.warn('Text weight could not be measured:', error); } }
  return { lines, confidence: data.confidence };
}

