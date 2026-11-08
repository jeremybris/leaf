// Colorization of black-and-white comics (1.8.82). When a comic (an archive of pictures, a PDF, a picture) is opened, its middle four pages are
// looked at: a page whose pixels have no colour (a few at most, as a scan's tint or a JPEG's fringes leave) is black and white, and a book with two
// or more such pages among the four is a black-and-white book. Such a book is coloured as it is read: the model (manga-colorization-v2, run by the
// main process through ONNX Runtime — see colorizer.cjs) paints a small copy of the page, and that colour is laid over the page itself at full
// size, so that the lines and the lettering stay as crisp as they are (applyColor); the balloons and caption boxes are left as they are, black and
// white; the colours are drawn toward the cover's (coverStats / matchPalette), so that every page of a book is coloured alike. The page on screen is
// coloured first, then two pages on, two back, and so on, eight pages each way (colorWindow); every painted page is kept on disk, under its book.
// These are the decisions; reader.js (the pages, the button) and colorizer.cjs (the model, the cache) do the work.

// ---- is a page black and white? ----
export const MONO_OPTIONS = {
  chroma: 28,        // a pixel whose channels differ by more than this (of 255) has colour...
  minLum: 24,        // ...when it is not near black (a dark pixel's channel noise is not colour)...
  maxLum: 245,       // ...nor near white
  maxShare: 0.02,    // a page with colour on more than this share of its pixels is in colour
};
// Whether RGBA pixels are black and white: {mono, share} — share is the share of pixels that have colour.
export function monoStats(data, w, h, options = {}) {
  const o = { ...MONO_OPTIONS, ...options };
  let seen = 0, coloured = 0;
  for (let p = 0; p < w * h; p++) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (hi < o.minLum || lo > o.maxLum) continue;
    seen++; if (hi - lo > o.chroma) coloured++;
  }
  const share = seen ? coloured / seen : 0;
  return { mono: share <= o.maxShare, share, seen };
}
export const isMonochromePage = (data, w, h, options) => monoStats(data, w, h, options).mono;

// The pages to look at: the middle four of a book (fewer when the book has fewer), as page numbers from 1.
export function middlePages(total, count = 4) {
  total = Math.max(0, Math.floor(Number(total) || 0)); count = Math.max(1, Math.min(count, total));
  if (!total) return [];
  const first = Math.max(1, Math.floor((total - count) / 2) + 1);
  return Array.from({ length: count }, (_, i) => first + i);
}
// Whether a book is black and white, from the verdicts on its middle pages (true for a black-and-white page): two or more of four, and the same
// share of fewer (one of one, one of two, two of three); nothing to go by, no.
export function bookIsMonochrome(verdicts) {
  const list = (verdicts || []).filter(v => typeof v === 'boolean');
  if (!list.length) return false;
  const mono = list.filter(Boolean).length;
  return mono >= Math.min(2, Math.ceil(list.length / 2));
}

// ---- the size the model paints at ----
// The model's working size for a page: an upright page 576 wide, a wide page 864 tall (the original pipeline's resize_pad: size 576, and 1.5 times
// that for a landscape page). The main process pads the result to multiples of 32.
export function workingSize(width, height, size = 576) {
  if (!(width > 0) || !(height > 0)) return { width: size, height: size };
  if (width < height) return { width: size, height: Math.max(32, Math.ceil(height * size / width)) };
  const tall = Math.round(size * 1.5); return { width: Math.max(32, Math.ceil(width * tall / height)), height: tall };
}

// ---- which pages to colour, and in what order ----
// The pages to colour, in order (indexes from 0): the pages on screen (`shown`: the one page, or the two of a two-page layout; a number is one page), then
// the two pages on from the last of them, the two back from the first, the two further on, the two further back, and so on, two at a time, as far as
// `ahead` pages past the last shown and `behind` before the first (eight each way, since 1.8.85): with pages 10 and 11 on screen, 10 11 | 12 13 | 9 8 |
// 14 15 | 7 6 | 16 17 | 5 4 | 18 19 | 3 2.
export function colorWindow(shown, total, { ahead = 8, behind = 8, step = 2 } = {}) {
  const pages = [...new Set((Array.isArray(shown) ? shown : [shown]).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < total))].sort((a, b) => a - b);
  if (!(total > 0) || !pages.length) return [];
  const out = pages.slice(), first = pages[0], last = pages[pages.length - 1];
  for (let k = 0; k * step < Math.max(ahead, behind); k++) {
    for (let d = k * step + 1; d <= Math.min(ahead, (k + 1) * step); d++) if (last + d < total) out.push(last + d);
    for (let d = k * step + 1; d <= Math.min(behind, (k + 1) * step); d++) if (first - d >= 0) out.push(first - d);
  }
  return out;
}
// Which of the kept pages ({page, createdAt}) to let go so that at most `max` remain: the oldest made. (The painted pages were kept ten a book until 1.8.85; now every page of a book is kept, see colorizer.cjs.)
export function oldestBeyond(entries, max = 10) {
  const list = (entries || []).filter(entry => entry && Number.isFinite(Number(entry.createdAt)));
  if (list.length <= max) return [];
  return list.slice().sort((a, b) => Number(a.createdAt) - Number(b.createdAt) || String(a.page).localeCompare(String(b.page))).slice(0, list.length - max);
}

// ---- the colours of the cover ----
// The colours of a picture, as the mean and spread of its chroma (the U and V of YUV, -128..127 scale) over the pixels that have colour; `mono`
// when it has none to speak of (a black-and-white cover: the model's own guess colours the cover then, and that is the reference).
export function coverStats(data, w, h, options = {}) {
  const o = { ...MONO_OPTIONS, chroma: 12, ...options };
  let n = 0, su = 0, sv = 0, suu = 0, svv = 0;
  for (let p = 0; p < w * h; p++) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (hi < o.minLum || lo > o.maxLum || hi - lo <= o.chroma) continue;
    const u = -0.14713 * r - 0.28886 * g + 0.436 * b, v = 0.615 * r - 0.51499 * g - 0.10001 * b;
    n++; su += u; sv += v; suu += u * u; svv += v * v;
  }
  const stats = monoStats(data, w, h, options);
  if (n < Math.max(50, w * h * 0.01)) return { mono: true, n, meanU: 0, meanV: 0, stdU: 0, stdV: 0, share: stats.share };
  const meanU = su / n, meanV = sv / n;
  return { mono: false, n, meanU, meanV, stdU: Math.sqrt(Math.max(0, suu / n - meanU * meanU)), stdV: Math.sqrt(Math.max(0, svv / n - meanV * meanV)), share: stats.share };
}
// The chroma of a coloured picture drawn toward the cover's: its mean and spread matched to the cover's by `strength` (0: as the model painted it,
// 1: the cover's chroma wholly), on the pixels that have colour; in place, on RGBA.
export function matchPalette(data, w, h, cover, strength = 0.5) {
  if (!cover || cover.mono || !(strength > 0)) return data;
  const own = coverStats(data, w, h);
  if (own.mono) return data;
  const k = Math.min(1, Math.max(0, strength));
  const scaleU = own.stdU > 1 ? 1 + k * (Math.min(2, Math.max(0.5, cover.stdU / own.stdU)) - 1) : 1, scaleV = own.stdV > 1 ? 1 + k * (Math.min(2, Math.max(0.5, cover.stdV / own.stdV)) - 1) : 1;
  const shiftU = k * (cover.meanU - own.meanU) * 0.5, shiftV = k * (cover.meanV - own.meanV) * 0.5;   // (half the way: the page keeps its own subjects' colours)
  for (let p = 0; p < w * h; p++) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (hi - lo <= 4) continue;   // (grey stays grey)
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    let u = -0.14713 * r - 0.28886 * g + 0.436 * b, v = 0.615 * r - 0.51499 * g - 0.10001 * b;
    u = (u - own.meanU) * scaleU + own.meanU + shiftU; v = (v - own.meanV) * scaleV + own.meanV + shiftV;
    data[p * 4] = clamp(y + 1.13983 * v); data[p * 4 + 1] = clamp(y - 0.39465 * u - 0.58060 * v); data[p * 4 + 2] = clamp(y + 2.03211 * u);
  }
  return data;
}
const clamp = value => value < 0 ? 0 : value > 255 ? 255 : Math.round(value);

// ---- laying the colour over the page ----
// The page (RGBA, `w` x `h`, black and white) coloured with `color` (RGBA, `cw` x `ch`: the model's painting of a small copy of the page): each
// pixel takes its chroma from the painting (sampled bilinearly, the painting being smaller) and its luminance from the darker of the two — the
// page's own ink and tone stay, the painting's shade comes where the page is paper. Inside the balloons given as `keep` (keepBoxes: a box each,
// with the words' box as `seed`) the balloon's paper — the pale patch the words stand in, found from the words out to the balloon's outline
// (markBalloon) — stays as it is, white; the rest of the box is coloured like the page around it, so that no box shows around a balloon. In
// place, on `data`; returns it.
export const KEEP_OPTIONS = {
  paperLum: 160,   // a pixel this light (luminance of 255) is paper a balloon's patch may run through; the outline and the words are darker
};
export function applyColor(data, w, h, color, cw, ch, keep = [], options = {}) {
  const kx = cw / w, ky = ch / h, inside = new Uint8Array(w * h), o = { ...KEEP_OPTIONS, ...options };
  for (const box of keep || []) markBalloon(inside, data, w, h, box, o);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(ch - 1, Math.max(0, (y + 0.5) * ky - 0.5)), y0 = Math.floor(sy), y1 = Math.min(ch - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const p = y * w + x; if (inside[p]) continue;
      const sx = Math.min(cw - 1, Math.max(0, (x + 0.5) * kx - 0.5)), x0 = Math.floor(sx), x1 = Math.min(cw - 1, x0 + 1), fx = sx - x0;
      const a = (y0 * cw + x0) * 4, b = (y0 * cw + x1) * 4, c = (y1 * cw + x0) * 4, d = (y1 * cw + x1) * 4;
      const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
      const cr = color[a] * wa + color[b] * wb + color[c] * wc + color[d] * wd, cg = color[a + 1] * wa + color[b + 1] * wb + color[c + 1] * wc + color[d + 1] * wd, cb = color[a + 2] * wa + color[b + 2] * wb + color[c + 2] * wc + color[d + 2] * wd;
      const r = data[p * 4], g = data[p * 4 + 1], bl = data[p * 4 + 2], yPage = 0.299 * r + 0.587 * g + 0.114 * bl, yColor = 0.299 * cr + 0.587 * cg + 0.114 * cb;
      const yOut = Math.min(yPage, yColor), u = -0.14713 * cr - 0.28886 * cg + 0.436 * cb, v = 0.615 * cr - 0.51499 * cg - 0.10001 * cb;
      // (dark ink keeps little colour: the chroma fades with the page's darkness, so lines stay black rather than turning brown)
      const ink = yPage < 96 ? yPage / 96 : 1, uu = u * ink, vv = v * ink;
      data[p * 4] = clamp(yOut + 1.13983 * vv); data[p * 4 + 1] = clamp(yOut - 0.39465 * uu - 0.58060 * vv); data[p * 4 + 2] = clamp(yOut + 2.03211 * uu);
    }
  }
  return data;
}
// A balloon's paper marked in `inside` (a byte a pixel of the page): the paper (pixels lighter than paperLum) that can be reached from the paper
// among the words (`box.seed`; the middle of the box when there is none) without crossing ink, within the balloon's box — the balloon's outline
// closes it in. The words themselves are ink and keep no colour anyway (applyColor fades the chroma on dark pixels).
export function markBalloon(inside, data, w, h, box, options = {}) {
  const o = { ...KEEP_OPTIONS, ...options }, x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(w, Math.ceil(box.x + box.w)), y1 = Math.min(h, Math.ceil(box.y + box.h));
  if (x1 <= x0 || y1 <= y0) return 0;
  const paper = p => 0.299 * data[p * 4] + 0.587 * data[p * 4 + 1] + 0.114 * data[p * 4 + 2] >= o.paperLum;
  const seed = box.seed || { x: box.x + box.w * 0.25, y: box.y + box.h * 0.25, w: box.w * 0.5, h: box.h * 0.5 };
  const stack = []; let marked = 0;
  // (the paper among the words; a word's box that is all ink — one solid word — is grown by half a line, then a line, to reach the paper around it)
  for (const grow of [0, 0.5, 1]) {
    const g = Math.max(2, seed.h * grow) * (grow > 0 ? 1 : 0), sx0 = Math.max(x0, Math.floor(seed.x - g)), sy0 = Math.max(y0, Math.floor(seed.y - g)), sx1 = Math.min(x1, Math.ceil(seed.x + seed.w + g)), sy1 = Math.min(y1, Math.ceil(seed.y + seed.h + g));
    for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) { const p = y * w + x; if (!inside[p] && paper(p)) { inside[p] = 1; marked++; stack.push(p); } }
    if (marked) break;
  }
  while (stack.length) {
    const p = stack.pop(), x = p % w, y = (p - x) / w;
    for (const q of [x > x0 ? p - 1 : -1, x + 1 < x1 ? p + 1 : -1, y > y0 ? p - w : -1, y + 1 < y1 ? p + w : -1]) { if (q < 0 || inside[q] || !paper(q)) continue; inside[q] = 1; marked++; stack.push(q); }
  }
  return marked;
}
// The balloons to keep black and white, from a page's balloons record ({width, height, balloons}, as reader.js keeps them, in the pixels of the
// picture the balloons were read from): the balloons whose outline was found (`shape`), each as its box with the words' box as the `seed` the
// balloon's paper is found from (markBalloon). Words with no outline around them stand on the art, which is coloured, and are left out — they are
// ink and stay black themselves. In the record's pixels; scaleKeep brings them to the page's. (The pockets of paper with lettering in them that
// the panel detector finds are not used: on a screentoned page they are everywhere, and keeping them left a page full of grey boxes.)
export function keepBoxes(record) {
  const out = [];
  for (const balloon of record?.balloons || []) {
    const shape = balloon?.shape, words = balloon?.box; if (!shape || !(shape.w > 0) || !(shape.h > 0)) continue;
    out.push({ x: shape.x, y: shape.y, w: shape.w, h: shape.h, seed: words && words.w > 0 && words.h > 0 ? { x: words.x, y: words.y, w: words.w, h: words.h } : null });
  }
  return out;
}
// The kept boxes scaled from the pixels they were found in (`fromWidth` x `fromHeight`) to the page's (`toWidth` x `toHeight`).
export function scaleKeep(keep, fromWidth, fromHeight, toWidth, toHeight) {
  const kx = fromWidth > 0 ? toWidth / fromWidth : 1, ky = fromHeight > 0 ? toHeight / fromHeight : 1, scale = box => box ? { x: box.x * kx, y: box.y * ky, w: box.w * kx, h: box.h * ky } : null;
  return (keep || []).map(box => ({ ...scale(box), seed: scale(box.seed) }));
}
