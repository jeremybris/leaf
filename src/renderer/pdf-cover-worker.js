// Makes the cover of a PDF on a thread of its own: opens the book, paints its first page on an OffscreenCanvas and hands back the JPEG.
// (The window's own thread paints the pages of the book being read; this one is for the cover scan, which paints one page of every PDF in the library.)
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

// A book whose page tree is flat (a thousand pages side by side) makes pdf.js ask for hundreds of byte ranges at the same moment; the browser turns most of them away ("Failed to fetch"), pdf.js takes that for a damaged file and starts reading all of it, and a cover that takes a second takes half a minute.
// A thread therefore has at most six requests out at a time (what the browser allows one address anyway); the others wait here, in the order they were asked for, and one that pdf.js has given up on by then is never sent.
const MAX_FETCHES = 6;
const nativeFetch = self.fetch.bind(self), fetchesWaiting = [];
let fetchesOut = 0;
function sendWaitingFetches() {
  while (fetchesOut < MAX_FETCHES && fetchesWaiting.length) {
    const { input, init, resolve, reject } = fetchesWaiting.shift();
    if (init?.signal?.aborted) { reject(init.signal.reason || new DOMException('The request was cancelled.', 'AbortError')); continue; }
    fetchesOut++;
    nativeFetch(input, init).then(resolve, reject).finally(() => { fetchesOut--; sendWaitingFetches(); });
  }
}
self.fetch = (input, init) => new Promise((resolve, reject) => { fetchesWaiting.push({ input, init, resolve, reject }); sendWaitingFetches(); });

let options = null, parseWorker = null;
// pdf.js draws its scratch canvases through a factory; in a worker there is no document to ask for them.
class OffscreenCanvasFactory {
  create(width, height) {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size');
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }
  reset({ canvas }, width, height) { if (!canvas) throw new Error('Canvas is not specified'); canvas.width = width; canvas.height = height; }
  destroy(canvasAndContext) { const { canvas } = canvasAndContext; if (!canvas) throw new Error('Canvas is not specified'); canvas.width = canvas.height = 0; canvasAndContext.canvas = null; canvasAndContext.context = null; }
}
// pdf.js asks the page's SVG filters to read a soft mask (a picture that fades into the page, a title behind a glass pane) or to apply an image's transfer function; a worker has no page to put an SVG filter in, so such a cover cannot be painted here faithfully:
// it is noticed, and the cover is made in the window instead. (The high-contrast filters are not used for a cover.)
let filterWanted = false;
class NoFilterFactory {
  addFilter() { filterWanted = true; return 'none'; }
  addHCMFilter() { return 'none'; }
  addAlphaFilter() { filterWanted = true; return 'none'; }
  addLuminosityFilter() { filterWanted = true; return 'none'; }
  addHighlightHCMFilter() { return 'none'; }
  destroy() {}
}

async function coverOf({ url, width, height, maxScale, quality }) {
  filterWanted = false;
  const task = pdfjsLib.getDocument({
    url: new URL(url), worker: parseWorker, rangeChunkSize: 256 * 1024, disableStream: true, disableAutoFetch: true, useWorkerFetch: true, wasmUrl: options.wasmUrl,
    ownerDocument: { fonts: self.fonts }, CanvasFactory: OffscreenCanvasFactory, FilterFactory: NoFilterFactory, isOffscreenCanvasSupported: true,
  });
  try {
    const documentProxy = await task.promise, page = await documentProxy.getPage(1), base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(maxScale, width / base.width, height / base.height) });
    const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height)), context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    try { await page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)', intent: 'print' }).promise; } finally { page.cleanup(); }
    if (filterWanted) throw new Error('needs-window: this page uses a soft mask or a transfer function.');
    return await canvas.convertToBlob({ type: 'image/jpeg', quality });
  } finally { await task.destroy().catch(() => {}); }
}

self.onmessage = async event => {
  const message = event.data;
  if (message.type === 'init') {
    options = message; pdfjsLib.GlobalWorkerOptions.workerSrc = message.workerSrc;
    // pdf.js starts a parse thread of its own when it can, but in a thread it looks for window.location first, fails, and parses in this very thread: painting and parsing would share one processor core. The parse thread is made here instead (and goes with this thread when this one is stopped).
    try { parseWorker = new pdfjsLib.PDFWorker({ port: new Worker(message.workerSrc, { type: 'module' }) }); self.postMessage({ type: 'ready' }); } catch (error) { self.postMessage({ type: 'ready', error: String(error?.message || error) }); }
    return;
  }
  if (message.type === 'cover') {
    try { self.postMessage({ type: 'cover', id: message.id, blob: await coverOf(message) }); }
    catch (error) { self.postMessage({ type: 'cover', id: message.id, error: String(error?.message || error) }); }
  }
};
