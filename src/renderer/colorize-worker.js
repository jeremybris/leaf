// The pixel work of colouring a page, off the main thread (1.8.82): whether a page is black and white, the colours of a cover, and the laying of
// the model's painting over a page (colorize.js). Pages come as files (Blob) and are decoded here.
import { monoStats, coverStats, matchPalette, applyColor, scaleKeep } from './colorize.js';

// A page decoded and drawn: at its own size, at `width` x `height`, or scaled to fit `size` pixels on its longer side. On the graphics card when the person wants it used (`gpu`, from Settings > Application;
// the pixels are then read back once), else on a canvas the processor keeps.
async function pixels(blob, { width = 0, height = 0, size = 0, gpu = false } = {}) {
  const bitmap = await createImageBitmap(blob), naturalWidth = bitmap.width, naturalHeight = bitmap.height, k = size ? Math.min(1, size / Math.max(naturalWidth, naturalHeight)) : 1;
  const w = width || Math.max(1, Math.round(naturalWidth * k)), h = height || Math.max(1, Math.round(naturalHeight * k)), canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d', { willReadFrequently: !gpu });
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bitmap, 0, 0, w, h); bitmap.close();
  return { canvas, ctx, data: ctx.getImageData(0, 0, w, h), w, h, naturalWidth, naturalHeight };
}
const small = (blob, size = 320, gpu = false) => pixels(blob, { size, gpu });

self.onmessage = async event => {
  const { id, kind, gpu = false } = event.data || {};
  try {
    if (kind === 'mono') { const page = await small(event.data.blob, 320, gpu); self.postMessage({ id, result: monoStats(page.data.data, page.w, page.h) }); }
    else if (kind === 'cover') { const page = await small(event.data.blob, 480, gpu); self.postMessage({ id, result: coverStats(page.data.data, page.w, page.h) }); }
    else if (kind === 'apply') {
      const { blob, color, keep, cover, strength, type, quality } = event.data;   // (keep: the balloons as {width, height, boxes} in the pixels they were read in, see keepBoxes; or none)
      const page = await pixels(blob, { gpu }), painting = await pixels(color, { gpu }), balloons = keep?.boxes ? scaleKeep(keep.boxes, keep.width, keep.height, page.w, page.h) : Array.isArray(keep) ? keep : [];
      if (cover && !cover.mono) matchPalette(painting.data.data, painting.w, painting.h, cover, strength ?? 0.5);
      applyColor(page.data.data, page.w, page.h, painting.data.data, painting.w, painting.h, balloons);
      page.ctx.putImageData(page.data, 0, 0);
      const out = await page.canvas.convertToBlob({ type: type || 'image/webp', quality: quality ?? 0.9 });
      page.canvas.width = page.canvas.height = 1; painting.canvas.width = painting.canvas.height = 1;
      self.postMessage({ id, result: out, width: page.w, height: page.h });
    }
    else if (kind === 'scale') {   // a page scaled to the model's working size, as a JPEG
      const { blob, width, height, quality } = event.data, page = await pixels(blob, { width, height, gpu });
      const out = await page.canvas.convertToBlob({ type: 'image/jpeg', quality: quality ?? 0.92 }); page.canvas.width = page.canvas.height = 1;
      self.postMessage({ id, result: out, naturalWidth: page.naturalWidth, naturalHeight: page.naturalHeight });
    }
    else throw new Error('Unknown job: ' + kind);
  } catch (error) { self.postMessage({ id, error: String(error?.message || error || 'The page could not be worked on.') }); }
};
