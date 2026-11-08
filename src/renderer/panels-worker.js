// Runs comic panel detection off the main thread so page turns stay responsive while pages are analysed.
// A page comes either as pixels already scaled for analysis ({ data, width, height }) or, since 1.8.81, as the page's file ({ blob, analysisWidth }):
// the page is then decoded and scaled down here, off the main thread, which used to decode the whole page (a few megabytes of pixels) and draw it
// small itself before every analysis. The page is scaled with the smooth (box) filter: the default filter samples the page coarsely and leaves
// specks and broken lines in the scaled copy, which the detector then reads as pieces of their own.
import { detectPanels, ANALYSIS_WIDTH } from './panels.js';

async function pixelsOf(blob, analysisWidth) {
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width, height = bitmap.height, scale = Math.min(1, (analysisWidth || ANALYSIS_WIDTH) / Math.max(1, width)), canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))), ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { imageData: ctx.getImageData(0, 0, canvas.width, canvas.height), width, height, scale };
  } finally { bitmap.close(); }
}

self.onmessage = async event => {
  const { id, data, width, height, blob, analysisWidth, options } = event.data || {};
  try {
    if (blob) { const page = await pixelsOf(blob, analysisWidth); self.postMessage({ id, result: detectPanels(page.imageData.data, page.imageData.width, page.imageData.height, options || {}), width: page.width, height: page.height, scale: page.scale }); }
    else self.postMessage({ id, result: detectPanels(new Uint8ClampedArray(data), width, height, options || {}) });
  } catch (error) { self.postMessage({ id, error: String(error?.message || error || 'Panel detection failed.') }); }
};
