// The covers of the PDFs in a library are made on threads of their own (pdf-cover-worker.js), several at once, and not in the window.
// Painting the first page of a PDF took about 100 ms of the window's one thread; a library of hundreds of PDFs kept that thread (and with it the whole window) busy for a minute while the rest of the computer idled.
// Anything that goes wrong here - no module workers, a thread that stops or does not start, a page a thread cannot paint faithfully - comes back to the caller as a rejection, and the caller makes that cover in the window instead.
import { pdfWorkerSrc, pdfWasmUrl } from './pdf-documents.js';

export const COVER_WIDTH = 380, COVER_HEIGHT = 540, COVER_MAX_SCALE = 1.2, COVER_JPEG_QUALITY = 0.84;
const JOB_TIMEOUT_MS = 30000, IDLE_CLOSE_MS = 30000, RETRY_AFTER_MS = 60000;
// Two threads at least, eight at most, and two cores' worth left for the window and the program that reads the books from disk.
export const coverThreadCount = cores => Math.max(2, Math.min(8, (Number(cores) || 4) - 2));

let slots = [], jobCounter = 0, idleTimer = null, brokenUntil = 0;
const queue = [];

function startSlot() {
  const slot = { worker: new Worker(new URL('./pdf-cover-worker.js', import.meta.url), { type: 'module' }), up: false, job: null, timer: null, started: null, ready: null };
  slot.ready = new Promise((resolve, reject) => { slot.started = { resolve, reject }; });
  slot.ready.catch(() => {});
  slot.worker.onmessage = event => onMessage(slot, event.data || {});
  slot.worker.onerror = event => { event.preventDefault?.(); fail(slot, event.message || 'The cover thread stopped.'); };
  slot.worker.postMessage({ type: 'init', workerSrc: pdfWorkerSrc, wasmUrl: pdfWasmUrl });
  return slot;
}
function onMessage(slot, message) {
  if (message.type === 'ready') { if (message.error) fail(slot, 'The cover thread could not start: ' + message.error); else { slot.up = true; slot.started.resolve(); } return; }
  if (message.type === 'cover' && slot.job && slot.job.id === message.id) finish(slot, message.error ? new Error(message.error) : null, message.blob);
}
// A thread that is gone takes its job with it; one that never got going means threads are not to be counted on for a while.
function fail(slot, text) {
  if (!slot.up) brokenUntil = Date.now() + RETRY_AFTER_MS;
  slot.started.reject(new Error(text));
  const job = slot.job; slot.job = null; retire(slot);
  if (job) job.reject(new Error(text));
  pump();
}
function retire(slot) {
  clearTimeout(slot.timer); slots = slots.filter(item => item !== slot);
  try { slot.worker.terminate(); } catch {}
}
function finish(slot, error, blob) {
  const job = slot.job; if (!job) return;
  clearTimeout(slot.timer); slot.job = null;
  if (error) job.reject(error); else job.resolve(blob);
  pump();
}

function pump() {
  clearTimeout(idleTimer); idleTimer = null;
  const unavailable = brokenUntil > Date.now();
  if (unavailable) while (queue.length) queue.shift().reject(new Error('Cover threads are not available just now.'));
  while (!unavailable && queue.length) {
    let slot = slots.find(item => !item.job);
    if (!slot && slots.length < coverThreadCount(navigator.hardwareConcurrency)) {
      try { slot = startSlot(); slots.push(slot); }
      catch (error) { brokenUntil = Date.now() + RETRY_AFTER_MS; while (queue.length) queue.shift().reject(error); break; }
    }
    if (!slot) return;
    const job = queue.shift(); job.id = ++jobCounter; slot.job = job;
    slot.timer = setTimeout(() => { if (slot.job !== job) return; slot.job = null; retire(slot); job.reject(new Error('The cover thread timed out.')); pump(); }, JOB_TIMEOUT_MS);
    slot.ready.then(() => { if (slot.job === job) slot.worker.postMessage({ type: 'cover', id: job.id, url: job.url, width: COVER_WIDTH, height: COVER_HEIGHT, maxScale: COVER_MAX_SCALE, quality: COVER_JPEG_QUALITY }); }, () => {});
  }
  // Threads that have nothing to do for a while are let go (all of them at once: this is one timer for the pool): each holds a copy of pdf.js, a parse thread and fonts.
  if (slots.length && !slots.some(item => item.job)) idleTimer = setTimeout(() => { idleTimer = null; for (const slot of [...slots]) retire(slot); }, IDLE_CLOSE_MS);
}

const dataUrlOf = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error || new Error('The cover could not be read back.'));
  reader.readAsDataURL(blob);
});

// Resolves to a JPEG data URL for the first page of the PDF at `url`; rejects when no cover thread can make it.
export async function pdfCoverOnThread(url) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('Cover threads are not available.');
  const blob = await new Promise((resolve, reject) => { queue.push({ url: new URL(url, document.baseURI).href, resolve, reject, id: 0 }); pump(); });
  return dataUrlOf(blob);
}
