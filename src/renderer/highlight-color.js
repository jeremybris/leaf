// The colour of search highlights. They are yellow, which is invisible on a book whose pages are some hue of yellow (parchment,
// cream, a yellowed scan, a yellow theme), so on such a book they are red-violet instead.

export const SEARCH_HIGHLIGHT = '#ffe45c';
export const SEARCH_HIGHLIGHT_ON_YELLOW = '#c71585';   // red-violet ("medium violet red")

// Hue in degrees (0-360), saturation and value (0-1) of an sRGB colour given as 0-255 numbers.
export function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6; else if (max === g) hue = (b - r) / delta + 2; else hue = (r - g) / delta + 4;
    hue *= 60; if (hue < 0) hue += 360;
  }
  return { h: hue, s: max === 0 ? 0 : delta / max, v: max };
}

// Yellow to a reader's eye: from gold through lemon to the greenish yellow of old paper, and pale (cream, parchment, ivory) as well as strong.
// White, grey, brown, orange and green are not; nor is anything dark (a yellow highlight shows on it).
export const YELLOW_HUE = [40, 70], YELLOW_MIN_SATURATION = 0.1, YELLOW_MIN_VALUE = 0.55;
export function isYellowish(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  return h >= YELLOW_HUE[0] && h <= YELLOW_HUE[1] && s >= YELLOW_MIN_SATURATION && v >= YELLOW_MIN_VALUE;
}

// "rgb(244, 236, 216)", "rgba(0, 0, 0, 0)", "#f4ecd8", "#fed": {r, g, b, a} or null.
export function parseCssColor(text) {
  const value = String(text || '').trim().toLowerCase();
  let match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(value);
  if (match) { const alpha = match[4] === undefined ? 1 : match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4]); return { r: +match[1], g: +match[2], b: +match[3], a: alpha }; }
  match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
  if (match) { const hex = match[1].length === 3 ? [...match[1]].map(c => c + c).join('') : match[1]; return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: 1 }; }
  return null;
}

// The background of a page picture: the colour that most pixels share (text and pictures are the minority on a page), taken from
// RGBA pixel data. Returns {r, g, b, share}: the average of the pixels in the most common colour bucket, and how much of the page they are.
export function dominantColor(pixels, bucketBits = 4) {
  const shift = 8 - bucketBits, buckets = new Map();
  let counted = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;   // transparent pixels are not the page
    const key = ((pixels[i] >> shift) << (2 * bucketBits)) | ((pixels[i + 1] >> shift) << bucketBits) | (pixels[i + 2] >> shift);
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, bucket = { n: 0, r: 0, g: 0, b: 0 });
    bucket.n++; bucket.r += pixels[i]; bucket.g += pixels[i + 1]; bucket.b += pixels[i + 2]; counted++;
  }
  let best = null;
  for (const bucket of buckets.values()) if (!best || bucket.n > best.n) best = bucket;
  if (!best || !counted) return null;
  return { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n, share: best.n / counted };
}

// A page is yellow when most of it (at least `minShare`) is one yellowish colour: a picture page that happens to hold some sand does not count.
// A scan whose paper tone drifts from one part of the page to another spreads over several colour buckets and none reaches the share, so the
// pixels are also counted one by one: a page is yellow too when at least half of its pixels are.
export function pixelsAreYellowBackground(pixels, minShare = 0.3, minPixelShare = 0.5) {
  const dominant = dominantColor(pixels);
  if (dominant && dominant.share >= minShare && isYellowish(dominant.r, dominant.g, dominant.b)) return true;
  let opaque = 0, yellow = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) { if (pixels[i + 3] < 128) continue; opaque++; if (isYellowish(pixels[i], pixels[i + 1], pixels[i + 2])) yellow++; }
  return opaque > 0 && yellow / opaque >= minPixelShare;
}

// The colour of a highlight for a book on the given kind of page.
export const searchHighlightColor = onYellow => onYellow ? SEARCH_HIGHLIGHT_ON_YELLOW : SEARCH_HIGHLIGHT;
