// Remembering what was found on a comic page (1.8.81). Finding the panels of a page takes a decoding of the page and a tenth of a second of
// analysis; finding its balloons takes the text recognizer seconds. Both used to be done again every time the page came round — every time
// the book was opened, and again when the page left the window of pages kept around the one on screen. Now each page's panels and balloons are
// kept in the reader's cache (the IndexedDB store the PDF indexes are kept in) under the book's identity, the page's, and the version of the
// detector that found them, and a page is only analysed once: when the detector or the balloon reading changes, PANELS_VERSION goes up, and
// every page is found afresh. This module shapes what is kept and checks what comes back; reader.js does the keeping.
import { readerCacheKey } from './offline-store.js';

export const BALLOONS_VERSION = 1;   // (the balloons are read as before 1.9.30: their records stay)
export const PANELS_VERSION = 3;   // (3, 1.9.32: pieces and scenes of a page are found again where a border line cuts the whole page; 2, 1.9.30: scenes nested in another scene are dropped)

const finite = value => Number.isFinite(Number(value));
const isBox = box => box && typeof box === 'object' && finite(box.x) && finite(box.y) && finite(box.w) && finite(box.h) && box.w >= 0 && box.h >= 0;
const plainBox = box => ({ x: Number(box.x), y: Number(box.y), w: Number(box.w), h: Number(box.h) });

// The key a page's record is kept under: `kind` is 'panels' or 'balloons'; `page` names the page (an archive page's file name, a PDF page's number).
export function panelCacheKey(kind, book, page) { return readerCacheKey(kind, book) + ':' + String(page) + ':v' + (kind === 'balloons' ? BALLOONS_VERSION : PANELS_VERSION); }

// A page's analysis as kept: its size, its panels (and the panels as found, `cores`, when they were grown to hold the balloons), whether they are
// fitted to the balloons already, and where the lettering can be (boxes of the analysed image, `analysisWidth` wide). Null for nothing worth keeping.
export function packAnalysis(analysis) {
  if (!analysis || !finite(analysis.width) || !finite(analysis.height) || !Array.isArray(analysis.panels) || !analysis.panels.every(isBox)) return null;
  const packed = { version: PANELS_VERSION, width: Number(analysis.width), height: Number(analysis.height), confident: Boolean(analysis.confident), fitted: Boolean(analysis.fitted), panels: analysis.panels.map(plainBox) };
  if (Array.isArray(analysis.cores) && analysis.cores.every(isBox)) packed.cores = analysis.cores.map(plainBox);
  if (Array.isArray(analysis.lettering)) packed.lettering = analysis.lettering.filter(isBox).map(region => ({ ...plainBox(region), kind: region.kind === 'loose' ? 'loose' : 'enclosure' }));
  if (finite(analysis.analysisWidth) && analysis.analysisWidth > 0) packed.analysisWidth = Number(analysis.analysisWidth);
  return packed;
}
// What was kept, as the reader uses it; null when it is not from this version of the detector, or not whole.
export function unpackAnalysis(saved) {
  if (!saved || typeof saved !== 'object' || saved.version !== PANELS_VERSION || !finite(saved.width) || !finite(saved.height) || !Array.isArray(saved.panels) || !saved.panels.length || !saved.panels.every(isBox)) return null;
  const analysis = { width: saved.width, height: saved.height, confident: Boolean(saved.confident), fitted: Boolean(saved.fitted), panels: saved.panels.map(plainBox) };
  if (Array.isArray(saved.cores) && saved.cores.length && saved.cores.every(isBox)) analysis.cores = saved.cores.map(plainBox);
  if (Array.isArray(saved.lettering)) analysis.lettering = saved.lettering.filter(isBox).map(region => ({ ...plainBox(region), kind: region.kind === 'loose' ? 'loose' : 'enclosure' }));
  if (finite(saved.analysisWidth) && saved.analysisWidth > 0) analysis.analysisWidth = Number(saved.analysisWidth);
  return analysis;
}

// A page's balloons as kept: {width, height, balloons}, each balloon its words' box, its shape (or null), its parts (the words as read from the page,
// with the recognizer's confidence) and, once it has been read again from its own crop, that reading (`refined`: null until then) and whether it
// turned out to be no balloon (`junk`). The reading in progress (`refining`, a promise) is not kept.
export function packBalloons(record) {
  if (!record || !finite(record.width) || !finite(record.height) || !Array.isArray(record.balloons)) return null;
  const balloons = [];
  for (const balloon of record.balloons) {
    if (!balloon || !isBox(balloon.box) || !Array.isArray(balloon.parts)) return null;
    const packed = { box: plainBox(balloon.box), shape: isBox(balloon.shape) ? plainBox(balloon.shape) : null, parts: balloon.parts.filter(part => part && isBox(part.box)).map(part => ({ text: String(part.text ?? ''), confidence: finite(part.confidence) ? Number(part.confidence) : 0, box: plainBox(part.box) })), refined: typeof balloon.refined === 'string' ? balloon.refined : null };
    if (balloon.junk) packed.junk = true;
    balloons.push(packed);
  }
  return { version: BALLOONS_VERSION, width: Number(record.width), height: Number(record.height), balloons };
}
export function unpackBalloons(saved) {
  if (!saved || typeof saved !== 'object' || saved.version !== BALLOONS_VERSION || !finite(saved.width) || !finite(saved.height) || !Array.isArray(saved.balloons)) return null;
  const balloons = [];
  for (const balloon of saved.balloons) {
    if (!balloon || !isBox(balloon.box) || !Array.isArray(balloon.parts)) return null;
    balloons.push({ box: plainBox(balloon.box), shape: isBox(balloon.shape) ? plainBox(balloon.shape) : null, parts: balloon.parts.filter(part => part && isBox(part.box)).map(part => ({ text: String(part.text ?? ''), confidence: Number(part.confidence) || 0, box: plainBox(part.box) })), refined: typeof balloon.refined === 'string' ? balloon.refined : null, ...(balloon.junk ? { junk: true } : {}) });
  }
  return { width: Number(saved.width), height: Number(saved.height), balloons };
}
