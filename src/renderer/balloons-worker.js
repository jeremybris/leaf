// Finds the balloons of a comic page off the main thread (1.8.81): given the lines the text recognizer read (in the pixels of the page drawn at the
// lettering width) and the page itself — its file, decoded and drawn at that width here, or a bitmap already drawn — keeps the lines that are
// lettering and finds the shape around each group of them (balloons.js). The shape search floods and thins the page around every balloon, which
// took the window's own thread one to four seconds a page; here it takes nobody's.
import { letteringLines, groupLettering, pageBalloons } from './balloons.js';

self.onmessage = async event => {
  const { id, blob, bitmap, width, height, lines } = event.data || {};
  let image = bitmap || null;
  try {
    if (!image) image = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(Math.max(1, width), Math.max(1, height)), ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(image, 0, 0, canvas.width, canvas.height); image.close(); image = null;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data, kept = letteringLines(lines || [], pixels, canvas.width, canvas.height);
    self.postMessage({ id, balloons: pageBalloons(groupLettering(kept), pixels, canvas.width, canvas.height) });
  } catch (error) { self.postMessage({ id, error: String(error?.message || error || 'The balloons could not be found.') }); }
  finally { image?.close(); }
};
