// oklab.mjs - dependency-free colour maths for Leaf's theme engine (copy into src/renderer/theme-color.js).
// sRGB <-> linear <-> OKLab <-> OKLCH, gamut mapping by chroma reduction, WCAG contrast, alpha compositing, OKLab mixing,
// and a polarity (isLight) rule. Pure functions, no DOM, no Node APIs.
//
// Conventions
//  * "hex" is a string '#rgb' '#rgba' '#rrggbb' '#rrggbbaa' (any case). All outputs are lower-case '#rrggbb' or '#rrggbbaa'.
//  * rgb = {r,g,b} integers 0..255, a = alpha 0..1 (kept separate, never part of the maths of lab).
//  * lab = {L,a,b}  (L 0..1, a/b about -0.4..0.4); lch = {L,C,h} (h in degrees 0..360).
//  * Every function that returns a colour clamps to the sRGB gamut by CHROMA REDUCTION at constant L and h (never by
//    per-channel clipping, which shifts hue and collapses distinct tiers).

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- parsing / formatting
export function parseHex(str) {
  if (typeof str !== 'string') throw new TypeError('colour must be a string');
  let h = str.trim().toLowerCase();
  if (h[0] !== '#') throw new TypeError('not a hex colour: ' + str);
  h = h.slice(1);
  if (!/^[0-9a-f]+$/.test(h)) throw new TypeError('not a hex colour: ' + str);
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  if (h.length !== 6 && h.length !== 8) throw new TypeError('not a hex colour: ' + str);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
    a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
  };
}
const h2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
export function toHex({ r, g, b, a = 1 }, withAlpha = a < 1) {
  return '#' + h2(r) + h2(g) + h2(b) + (withAlpha ? h2(a * 255) : '');
}
export const normHex = (str) => toHex(parseHex(str), parseHex(str).a < 1);
export const isHex6 = (s) => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);

// ---------------------------------------------------------------- sRGB transfer
export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const linearToSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

// ---------------------------------------------------------------- OKLab (Ottosson; coefficients as in CSS Color 4)
export function linearToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}
export function oklabToLinear({ L, a, b }) {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
export function rgbToOklab({ r, g, b }) {
  return linearToOklab(srgbToLinear(r / 255), srgbToLinear(g / 255), srgbToLinear(b / 255));
}
export const hexToOklab = (hex) => rgbToOklab(parseHex(hex));
export const labToLch = ({ L, a, b }) => {
  const C = Math.hypot(a, b);
  let h = (Math.atan2(b, a) / DEG + 360) % 360;
  if (C < 1e-7) h = 0;
  return { L, C, h };
};
export const lchToLab = ({ L, C, h }) => ({ L, a: C * Math.cos(h * DEG), b: C * Math.sin(h * DEG) });
export const hexToOklch = (hex) => labToLch(hexToOklab(hex));

// ---------------------------------------------------------------- gamut mapping
const EPS = 1e-6;
const inGamutLinear = (v) => v[0] >= -EPS && v[0] <= 1 + EPS && v[1] >= -EPS && v[1] <= 1 + EPS && v[2] >= -EPS && v[2] <= 1 + EPS;
function linToRgb8(v) {
  return { r: clamp(Math.round(linearToSrgb(clamp(v[0], 0, 1)) * 255), 0, 255), g: clamp(Math.round(linearToSrgb(clamp(v[1], 0, 1)) * 255), 0, 255), b: clamp(Math.round(linearToSrgb(clamp(v[2], 0, 1)) * 255), 0, 255) };
}
// Gamut-mapped LINEAR sRGB of an OKLab colour (no rounding): L<=0 black, L>=1 white, else chroma is reduced at constant hue (28 bisection steps).
export function labToLinearGamut(lab) {
  const L = lab.L;
  if (!(L > 0)) return [0, 0, 0];
  if (L >= 1) return [1, 1, 1];
  let v = oklabToLinear(lab);
  if (!inGamutLinear(v)) {
    const C = Math.hypot(lab.a, lab.b);
    if (C >= 1e-9) {
      const ux = lab.a / C, uy = lab.b / C;
      let lo = 0, hi = C;
      for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (inGamutLinear(oklabToLinear({ L, a: ux * mid, b: uy * mid }))) lo = mid; else hi = mid; }
      v = oklabToLinear({ L, a: ux * lo, b: uy * lo });
    }
  }
  return [clamp(v[0], 0, 1), clamp(v[1], 0, 1), clamp(v[2], 0, 1)];
}
// Unquantised relative luminance of an OKLab colour after gamut mapping (use this, not relLuminance(labToHex()), when solving for Y).
export function labLuminance(lab) { const v = labToLinearGamut(lab); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }
// Map an OKLab colour into sRGB: L is clamped to [0,1] (L>=1 -> white, L<=0 -> black), then chroma is reduced at constant
// hue until the colour fits (bisection, 28 steps). Returns {r,g,b} integers.
export function labToRgb(lab) {
  const L = lab.L;
  if (!(L > 0)) return { r: 0, g: 0, b: 0 };
  if (L >= 1) return { r: 255, g: 255, b: 255 };
  let v = oklabToLinear(lab);
  if (!inGamutLinear(v)) {
    const C = Math.hypot(lab.a, lab.b);
    if (C < 1e-9) return linToRgb8(v);
    const ux = lab.a / C, uy = lab.b / C;
    let lo = 0, hi = C;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (inGamutLinear(oklabToLinear({ L, a: ux * mid, b: uy * mid }))) lo = mid; else hi = mid;
    }
    v = oklabToLinear({ L, a: ux * lo, b: uy * lo });
  }
  return linToRgb8(v);
}
export const labToHex = (lab, alpha = 1) => toHex({ ...labToRgb(lab), a: alpha }, alpha < 1);
export const lchToHex = (lch, alpha = 1) => labToHex(lchToLab(lch), alpha);
// Largest chroma <= C that is displayable at (L,h); handy for picking "as saturated as possible" tints.
export function maxChroma(L, h) {
  if (!(L > 0) || L >= 1) return 0;
  let lo = 0, hi = 0.5;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (inGamutLinear(oklabToLinear(lchToLab({ L, C: mid, h })))) lo = mid; else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------- WCAG
export function relLuminance(hex) {
  const { r, g, b } = typeof hex === 'string' ? parseHex(hex) : hex;
  return 0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255);
}
export function contrast(a, b) {
  const x = relLuminance(a), y = relLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// Composite a (possibly translucent) foreground over an opaque background, in gamma-encoded sRGB like a browser does.
export function over(fg, bg) {
  const f = typeof fg === 'string' ? parseHex(fg) : fg, b = typeof bg === 'string' ? parseHex(bg) : bg;
  const a = f.a === undefined ? 1 : f.a;
  return toHex({ r: f.r * a + b.r * (1 - a), g: f.g * a + b.g * (1 - a), b: f.b * a + b.b * (1 - a), a: 1 }, false);
}

// ---------------------------------------------------------------- mixing / lightness helpers
export function mix(hexA, hexB, t) {
  const A = hexToOklab(hexA), B = hexToOklab(hexB);
  return labToHex({ L: A.L + (B.L - A.L) * t, a: A.a + (B.a - A.a) * t, b: A.b + (B.b - A.b) * t });
}
export function withL(hex, L) {
  const c = hexToOklch(hex);
  return lchToHex({ L, C: c.C, h: c.h });
}

// ---------------------------------------------------------------- polarity
// isLight: is a dark glyph better than a light glyph on this surface?  The equal-contrast luminance of pure black/white is
// Y = sqrt(1.05*0.05) - 0.05 = 0.1791.  Default text colours of Leaf (#f1f3f1 / #14181d) cross at Y = 0.1835.  Both are
// <= 0.02 apart in Y, so the single constant below is used everywhere.
export const LIGHT_Y = 0.18;
export const isLight = (hex, threshold = LIGHT_Y) => relLuminance(hex) > threshold;

// ---------------------------------------------------------------- contrast solving
// Find the colour on the OKLab segment from `from` toward `to` (t in [0,1], or beyond up to tMax for extrapolation) whose WCAG
// contrast with `against` is >= target, returning the SMALLEST t that reaches it, or the best reachable colour (t=tMax).
// Contrast is monotone along such a segment when `to` is the extreme on the far side of `against`.
export function solveMix(from, to, against, target, steps = 24) {
  if (contrast(from, against) >= target) return { hex: normHex(from), t: 0, ok: true, ratio: contrast(from, against) };
  const end = contrast(to, against);
  if (end < target) return { hex: normHex(to), t: 1, ok: false, ratio: end };
  let lo = 0, hi = 1;
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(mix(from, to, mid), against) >= target) hi = mid; else lo = mid;
  }
  const hex = mix(from, to, hi);
  return { hex, t: hi, ok: true, ratio: contrast(hex, against) };
}
// Same idea in lightness only: keep hue/chroma of `hex` (chroma gamut-reduced), move OKLab L away from `against` until the target
// contrast is reached. dir = +1 lighter, -1 darker. Returns the best effort if the target is unreachable.
export function solveLightness(hex, against, target, dir) {
  const c = hexToOklch(hex);
  const at = (L) => lchToHex({ L: clamp(L, 0, 1), C: c.C, h: c.h });
  const end = dir > 0 ? 1 : 0;
  if (contrast(at(c.L), against) >= target) return { hex: at(c.L), ok: true, ratio: contrast(at(c.L), against) };
  if (contrast(at(end), against) < target) return { hex: at(end), ok: false, ratio: contrast(at(end), against) };
  let lo = c.L, hi = end;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(at(mid), against) >= target) hi = mid; else lo = mid;
  }
  return { hex: at(hi), ok: true, ratio: contrast(at(hi), against) };
}

// Walk OKLab lightness away from `against` at the GIVEN chroma and hue (chroma is gamut-reduced per step, never read back from a quantised hex)
// from lightness fromL toward 1 (dir +1) or 0 (dir -1) until the contrast target is met. Returns the SMALLEST move (the most chromatic result).
export function solveLchLightness({ C, h }, fromL, against, target, dir, steps = 28) {
  const at = (L) => lchToHex({ L: clamp(L, 0, 1), C, h });
  const end = dir > 0 ? 1 : 0;
  if (contrast(at(fromL), against) >= target) return { hex: at(fromL), ok: true, ratio: contrast(at(fromL), against) };
  if (contrast(at(end), against) < target) return { hex: at(end), ok: false, ratio: contrast(at(end), against) };
  let lo = fromL, hi = end;
  for (let i = 0; i < steps; i++) { const mid = (lo + hi) / 2; if (contrast(at(mid), against) >= target) hi = mid; else lo = mid; }
  return { hex: at(hi), ok: true, ratio: contrast(at(hi), against) };
}
// Smallest t in [0,1] such that mix(from, to, t) has >= target contrast with EVERY surface (best effort: t = 1).
export function mixUntil(from, to, surfaces, target, steps = 24) {
  const ok = (h) => surfaces.every((s) => contrast(h, s) >= target);
  if (ok(from)) return { hex: normHex(from), t: 0, ok: true };
  if (!ok(to)) return { hex: normHex(to), t: 1, ok: false };
  let lo = 0, hi = 1;
  for (let i = 0; i < steps; i++) { const mid = (lo + hi) / 2; if (ok(mix(from, to, mid))) hi = mid; else lo = mid; }
  return { hex: mix(from, to, hi), t: hi, ok: true };
}
