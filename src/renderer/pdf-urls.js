// Where the PDF.js parse worker and its WebAssembly helpers are (2.0): the cover threads need the two addresses too, and must not bring PDF.js into the window for them.
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
export { pdfWorkerUrl };
export const pdfWasmUrl = new URL('pdfjs/wasm/', document.baseURI).href;
export const pdfWorkerSrc = new URL(pdfWorkerUrl, document.baseURI).href;
