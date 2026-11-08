// engine.mjs - reference theme engine: token FIT (from the default hex only), DERIVED bases, token VALUES.
// Pure ES module on top of oklab.mjs (no DOM, no Node API).
// PROFILES, so that the design and the corrections can be measured against each other:
//   'design' = section 2 of DESIGN-1914.md taken literally: S = dL + chroma ratio + dHue about the family base with a hard L clamp,
//              T/M = plain OKLab mix with a fitted t and NO residual, A = the text colour at the same alpha, derived roles by polarity only.
//   'rec'    = this review's corrections. Each one is a flag (all on by default) so the ablation table can switch them off one by one:
//     exact    additive chroma for S, exact residuals for M, polar tint for T, neutral extreme for A   (identity at the defaults, stable for neutral bases)
//     compress order-preserving headroom compression of the shade tiers (never compresses the default offsets)
//     ceil     the tier ceiling toward the text: tiers never get closer to the zone ink than 4.5:1, and flip away from it when there is no room
//     floor    text tokens never fall below min(default ratio, ratio of the ink itself) on any surface they sit on
//     follow   derived inks (muted/accent/danger/warn) follow the polarity of the derived text and relax their target on mid-tone backgrounds
//     zoneInk  an ink is mirrored in a zone whose surface it cannot read on (dark sidebar on a light page)
//     tintInk  the tier ceiling of a hover/selected TINT is taken against the accent/alert ink read on it, not against the text (DOM audit: avatar 7.2 -> 3.2:1 on paper)
import * as K from './theme-color.js';

export const DEFAULTS = {
  bg: '#10151b', side: '#080b0f', panel: '#171e26', line: '#2a3541', text: '#f1f3f1', muted: '#94a1ad', accent: '#b9e5c9',
  reader: '#101317', readerText: '#e7e4dd', readerAccent: '#a9dfb9', danger: '#ffb8af', warn: '#d9b36b',
};
export const ROLES = Object.keys(DEFAULTS);
export const SURF_ROLE = { bg: 'bg', side: 'side', panel: 'panel', reader: 'reader' };
export const FLAGS = ['exact', 'compress', 'ceil', 'floor', 'follow', 'zoneInk', 'tintInk', 'decay'];
// OKLab distance at which the default residual of a tint/text token has faded out completely
export const DECAY_D = 0.12;
const dist = (x, y) => Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
const fade = (d) => clamp(1 - d / DECAY_D, 0, 1);
const deg = (x) => (x * 180) / Math.PI, rad = (x) => (x * Math.PI) / 180;
const wrap180 = (d) => ((d + 540) % 360) - 180;
const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const Lab = (hex) => K.hexToOklab(hex.slice(0, 7));
const Lch = (hex) => K.labToLch(Lab(hex));
export const alphaOf = (hex) => (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1);
const withAlpha = (hex6, a) => (a < 1 ? hex6 + Math.round(a * 255).toString(16).padStart(2, '0') : hex6);
// headroom limits of derived surfaces and compressed tiers
const LMAX = 0.985, LMIN = 0.045;
// An anchor darker than the darkest default surface (the left menu, #080b0f) is worked from this lightness: the tiers and the derived surfaces are offsets in OKLab lightness, and below this they all quantise to black (an OLED black page).
export const ANCHOR_FLOOR = 0.14;
const labAnchor = (hex) => { const v = Lab(hex); return v.L < ANCHOR_FLOOR ? { ...v, L: ANCHOR_FLOOR } : v; };
// tint chroma follows the hue anchor's chroma up to this factor
export const TINT_GAIN_MAX = 1.5;
// tiers never get closer to the zone ink than this (default tiers are exempt)
export const TIER_CMIN = 7;
// tints keep the accent/alert ink at >= 4.5:1 (AA) ; surface tiers keep the text at >= TIER_CMIN
export const TINT_CMIN = 4.5;
// ... and the room toward the ink is measured at this ratio to decide whether a family flips
export const FLIP_CMIN = 4.5;
// absolute room (OKLab L) toward the ink below which a mid-tone family flips away from it
export const FLIP_ROOM = 0.14;
const Y = (hex) => K.relLuminance(hex.slice(0, 7));
export const DEFAULT_LIGHT = Object.fromEntries(ROLES.map((r) => [r, K.isLight(DEFAULTS[r])]));

export function flagsOf(opts = {}) {
  const rec = (opts.profile || 'rec') === 'rec', f = { rec };
  for (const k of FLAGS) f[k] = rec && opts[k] !== false;
  return f;
}

// ================================================================================================ FIT
export function fitToken(e) {
  const hex = e.hex, base = hex.slice(0, 7), v = Lab(base), p = { alpha: alphaOf(hex) };
  if (e.type === 'S') {
    const A0 = Lab(DEFAULTS[e.anchor]);
    p.dL = v.L - A0.L; p.da = v.a - A0.a; p.db = v.b - A0.b;
    const vc = K.labToLch(v), ac = K.labToLch(A0); // 'design' profile: chroma ratio + hue delta
    p.cRatio = ac.C > 0.004 ? vc.C / ac.C : null; p.dHue = ac.C > 0.004 ? wrap180(vc.h - ac.h) : null; p.C = vc.C; p.h = vc.h;
  } else if (e.type === 'T') {
    const S0 = Lab(DEFAULTS[SURF_ROLE[e.surf]]), H0 = Lab(DEFAULTS[e.hue]), H0c = K.labToLch(H0);
    p.dL = v.L - S0.L;
    const da = v.a - S0.a, db = v.b - S0.b;
    p.m = Math.hypot(da, db); p.phi = deg(Math.atan2(db, da)); p.h0 = H0c.h; p.C0 = H0c.C; // 'rec': offset vector that follows the hue anchor
    p.t = clamp((v.L - S0.L) / (H0.L - S0.L), -0.3, 1.4); // 'design': mix(surface, hue anchor, t)
    p.tra = v.a - (S0.a + p.t * (H0.a - S0.a)); p.trb = v.b - (S0.b + p.t * (H0.b - S0.b)); // 'rec decay': residual of that mix, faded out as the anchors leave their defaults
  } else if (e.type === 'M') {
    const I0 = Lab(DEFAULTS[e.ink]);
    const fit = (P0hex) => { const P = Lab(P0hex), t = clamp((v.L - P.L) / (I0.L - P.L), -0.3, 1.45); return { t, rL: v.L - (P.L + t * (I0.L - P.L)), ra: v.a - (P.a + t * (I0.a - P.a)), rb: v.b - (P.b + t * (I0.b - P.b)) }; };
    Object.assign(p, fit(DEFAULTS[SURF_ROLE[e.surf]])); // against the zone base surface ('design' profile and rec without 'floor')
    const q = fit(e.primary0 || DEFAULTS[SURF_ROLE[e.surf]]); // against the surface the token really sits on (rec)
    p.tp = q.t; p.rLp = q.rL; p.rap = q.ra; p.rbp = q.rb;  } else if (e.type === 'O') {
    const vc = K.labToLch(v); p.isDark = v.L < 0.5; p.L = vc.L; p.C = vc.C; p.h = vc.h;
    p.fill0 = e.fill && e.fill.var ? DEFAULTS.accent : e.fill && e.fill.hex ? e.fill.hex.slice(0, 7) : null;
  }
  return { ...e, base, p };
}

// ================================================================================================ helpers on surfaces and inks
export const mirror = (hex) => { const c = K.hexToOklch(hex); return K.lchToHex({ L: 1 - c.L, C: c.C, h: c.h }); };
const minC = (hex, surfaces) => Math.min(...surfaces.map((s) => K.contrast(hex, s)));
const worst = (hex, surfaces) => surfaces.reduce((w, s) => (K.contrast(hex, s) < K.contrast(hex, w) ? s : w), surfaces[0]);
const maxContrastWith = (bg) => Math.max(K.contrast('#ffffff', bg), K.contrast('#000000', bg));
// range of neutral surface lightness (OKLab L = cbrt(Y)) on which `ink` still has `cmin`:1
export function surfaceRange(inkHex, cmin = 4.5) {
  const yi = Y(inkHex);
  if (yi > 0.18) return { lo: LMIN, hi: Math.cbrt(Math.max(0, (yi + 0.05) / cmin - 0.05)) };
  return { lo: Math.cbrt(Math.max(0, cmin * (yi + 0.05) - 0.05)), hi: LMAX };
}
// ================================================================================================ DERIVED BASES
// A derived surface = a shade of bg. Direction: away from bg's polarity like the default, flipped when there is no room toward the text.
function deriveSurface(bgHex, role, f, inkHex) {
  const A = labAnchor(bgHex), A0 = Lab(DEFAULTS.bg), V0 = Lab(DEFAULTS[role]);
  const dL = V0.L - A0.L;
  let o = (K.isLight(bgHex) ? -1 : 1) * dL;
  if (f.rec) {
    let room = o > 0 ? LMAX - A.L : A.L - LMIN;
    if (f.ceil && inkHex) { const r = surfaceRange(inkHex, TIER_CMIN), toward = Lab(inkHex).L > A.L ? 1 : -1; if (Math.sign(o) === toward) room = Math.min(room, toward > 0 ? r.hi - A.L : A.L - r.lo); }
    if (room < Math.abs(o) * 0.5) o = -o;
  }
  const L = f.rec ? clamp(A.L + o, LMIN, LMAX) : clamp(A.L + o, 0, 1);
  return K.labToHex({ L, a: V0.a + (A.a - A0.a), b: V0.b + (A.b - A0.b) });
}
// chromatic ink on a surface: keep hue and chroma, move OKLab L away from the surface to reach the target (best effort).
// The default is kept when it already reads (pastel on dark); otherwise the SMALLEST move away from the surface is taken (most chroma kept).
function chromaticInk(c0, surfaces, target, lighter, f) {
  const bg = surfaces[0], w = (hex) => minC(hex, surfaces);
  const cap = f.follow ? clamp(0.62 * maxContrastWith(bg), 3, target) : target;
  if (w(c0) >= cap && (K.isLight(c0) === lighter || !f.follow)) return c0;
  const c = K.hexToOklch(c0), bl = Lab(bg).L;
  if (!f.follow) return K.solveLightness(c0, worst(c0, surfaces), target, lighter ? 1 : -1).hex;
  const ws = worst(lighter ? c0 : '#000000', surfaces);
  return K.solveLchLightness({ C: c.C, h: c.h }, clamp(Lab(ws).L + (lighter ? 0.02 : -0.02), 0, 1), ws, cap, lighter ? 1 : -1).hex;
}export const CHROMA_TARGET = 7; // accent/alert inks on a derived background: 7:1 on the page leaves >= 4.5:1 on the darkest hover tint (-0.15 L)
export const TEXT_TARGET = 13, TEXT_KEEP = 9; // dark ink built to 13:1 on light surfaces; the default light ink is kept while it reads >= 9:1
// Primary text on a derived background: the default ink when it reaches the target on every surface; otherwise (light surfaces) the SOFTEST
// ink on the segment surface -> black that reaches it (a warm dark grey on paper, not #000), or the default pushed toward white (dark mid-tones).
export function softInk(c0, bg, surfaces, target) {
  if (K.isLight(bg)) return K.mixUntil(bg, '#000000', surfaces, target).hex;
  return minC(c0, surfaces) >= TEXT_KEEP ? c0 : K.mixUntil(c0, '#ffffff', surfaces, TEXT_KEEP).hex;
}
// The effective bases: picks win; the rest is derived. bg picked -> side/panel/line/text/muted/accent/danger/warn re-derive;
// reader picked -> readerText/readerAccent re-derive (independent of the library). A pick of text/muted/accent never re-derives another role
// (tested: letting muted follow a picked text made weak text picks worse, 37 vs 4 pairs under 4.5:1 for #ff4081).
// The result also carries a NON-ENUMERABLE `plan`: the ink roles as they would be WITHOUT the user's own ink picks. Tier ceilings are planned
// against it, so that picking a text/accent colour moves text/accent only (single-picker independence), never the surfaces.
export function effectiveBases(colors = {}, opts = {}) {
  const d = DEFAULTS, f = flagsOf(opts), b = { ...d };
  const pick = (r) => (colors[r] ? colors[r].toLowerCase() : null);
  const bgPicked = !!pick('bg') && pick('bg') !== d.bg, readerPicked = !!pick('reader') && pick('reader') !== d.reader;
  b.bg = pick('bg') || d.bg; b.reader = pick('reader') || d.reader;
  const light = K.isLight(b.bg);
  const provText = !bgPicked ? d.text : !f.rec ? (light ? '#1d2430' : d.text) : softInk(d.text, b.bg, [b.bg], TEXT_TARGET);
  const derived = {};
  for (const r of ['side', 'panel', 'line']) derived[r] = bgPicked ? deriveSurface(b.bg, r, f, r === 'line' ? null : provText) : d[r];
  for (const r of ['side', 'panel', 'line']) b[r] = pick(r) || derived[r];
  const S = [b.bg, derived.side, derived.panel]; // surfaces the derived inks must read on (derived from bg only: an explicit side/panel is the user's business)
  const D = { text: d.text, muted: d.muted, accent: d.accent, danger: d.danger, warn: d.warn, readerText: d.readerText, readerAccent: d.readerAccent }; // derived-or-default inks
  if (bgPicked) {
    D.text = !f.rec ? (light ? '#1d2430' : d.text) : softInk(d.text, b.bg, S, TEXT_TARGET);
    if (!f.rec) D.muted = light ? '#5b6572' : d.muted;
    else if (!f.follow) D.muted = light ? deriveMirror(d.muted, S, 6) : d.muted;
    else {
      // muted = the default's position between bg and text (OKLab L fraction), lifted to >= min(6, .85 x the text ratio)
      const txt = pick('text') || D.text;
      const t = (Lab(d.muted).L - Lab(d.bg).L) / (Lab(d.text).L - Lab(d.bg).L), target = Math.min(6, Math.max(3, 0.85 * minC(txt, S)));
      let m = K.mix(b.bg, txt, t);
      if (minC(m, S) < target) m = K.solveMix(m, txt, worst(m, S), target).hex;
      D.muted = m;
    }
    for (const [r, tg] of [['accent', CHROMA_TARGET], ['danger', CHROMA_TARGET], ['warn', CHROMA_TARGET]]) {
      if (!f.rec) { if (light) { const c = K.hexToOklch(d[r]); D[r] = K.lchToHex({ L: 0.45, C: c.C, h: c.h }); } continue; }
      D[r] = chromaticInk(d[r], S, tg, !light, f);
    }
  }
  if (readerPicked) {
    const rl = K.isLight(b.reader), RS = [b.reader];
    if (!f.rec) { D.readerText = rl ? '#282720' : d.readerText; if (rl) { const c = K.hexToOklch(d.readerAccent); D.readerAccent = K.lchToHex({ L: 0.45, C: c.C, h: c.h }); } }
    else { D.readerText = softInk(d.readerText, b.reader, RS, TEXT_TARGET); D.readerAccent = chromaticInk(d.readerAccent, RS, CHROMA_TARGET, !rl, f); }
  }
  for (const r of Object.keys(D)) b[r] = pick(r) || D[r];
  Object.defineProperty(b, 'plan', { value: { ...b, ...D }, enumerable: false });
  return b;
}function deriveMirror(c0, S, target) { // only for the 'follow' ablation: independent polarity per ink
  const alt = mirror(c0), pickc = minC(c0, S) >= minC(alt, S) ? c0 : alt;
  if (minC(pickc, S) >= target) return pickc;
  const w = worst(pickc, S), lighter = Lab(pickc).L > Lab(w).L;
  return K.solveMix(pickc, lighter ? '#ffffff' : '#000000', w, target).hex;
}
// ================================================================================================ VALUE
const pct = (arr, q) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))]; };
// per ladder: up/down = the 80th percentile of the shade offsets above / below the anchor (the scale tiers are compressed by; outliers such as
// borders 0.4 above the panel are clipped at the room instead of shrinking every hover tint), maxUp = the largest one (what the flip decision needs)
function ladderExtents(list) {
  const ups = list.filter((d) => d > 0), downs = list.filter((d) => d < 0).map((d) => -d);
  return { up: Math.max(pct(ups, 0.8), 0.05), down: Math.max(pct(downs, 0.8), 0.03), maxUp: Math.max(0, ...ups), maxDown: Math.max(0, ...downs) };
}
export function extentsOf(table) { // per anchor: S and T tokens together
  const g = {};
  for (const e of table) { const a = e.type === 'S' ? e.anchor : e.type === 'T' ? SURF_ROLE[e.surf] : null; if (a) (g[a] = g[a] || []).push(e.p.dL); }
  return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, ladderExtents(v)]));
}
// The colour of an ink role as seen on a zone surface: mirrored if that reads clearly better (dark sidebar on a light page, ...)
export function inkOn(bases, ink, surfRole, zoneInk = true) {
  const c0 = bases[ink];
  if (!zoneInk) return c0;
  const alt = mirror(c0), S = bases[surfRole];
  if (!(K.contrast(alt, S) > K.contrast(c0, S) * 1.25)) return c0;
  // (the mirror of a derived ink is a mid-tone: it is lifted until it reads at ZONE_INK_TARGET on the surface it is read on)
  return K.contrast(alt, S) >= ZONE_INK_TARGET ? alt : K.solveLightness(alt, S, ZONE_INK_TARGET, K.isLight(S) ? -1 : 1).hex;
}
export const ZONE_INK_TARGET = 7;
// the inks that are read in more than one zone: an accent or an alert colour of a token is the one that reads on the token's own surface
const ZONE_INKS = new Set(['accent', 'danger', 'warn']);
const DIALOG = 'S:panel:panel:#192129';
export function resolveRef(ref, bases, vals) {
  let hex;
  if (ref.role) hex = bases[ref.role];
  else if (ref.key) hex = vals.get(ref.key);
  else if (ref.lit) hex = ref.lit;
  else if (ref.surf) hex = ref.surf === 'panel' ? vals.get(DIALOG) : bases[ref.surf];
  if (!hex) return null;
  if (hex.length === 9) {
    const parent = ref.alphaOver === 'panel' ? vals.get(DIALOG) : bases[ref.alphaOver || 'bg'];
    return K.over(K.parseHex(hex), parent);
  }
  return hex;
}

export function makeEvaluator(table) {
  const ext = extentsOf(table); // S and T tokens together (decides the flip)
  const gS = {}, gT = {};
  for (const e of table) { if (e.type === 'S') (gS[e.anchor] = gS[e.anchor] || []).push(e.p.dL); if (e.type === 'T') { const k = e.surf + '|' + e.hue; (gT[k] = gT[k] || []).push(e.p.dL); } }
  const extS = Object.fromEntries(Object.entries(gS).map(([k, v]) => [k, ladderExtents(v)])); // S tokens only (compression of the surface tiers)
  const extT = Object.fromEntries(Object.entries(gT).map(([k, v]) => [k, ladderExtents(v)])); // tints per (surface, hue ink): the ink read on a tint is the accent/alert colour, not the text
  const S_T = table.filter((e) => e.type === 'S' || e.type === 'T' || e.type === 'A');
  const Ms = table.filter((e) => e.type === 'M');
  const Os = table.filter((e) => e.type === 'O');
  return function tokenValues(bases, opts = {}) {
    const f = flagsOf(opts), rec = f.rec;
    const pb = bases.plan || bases; // tier ceilings are planned against the inks WITHOUT the user's ink picks (single-picker independence)
    const inkAt = (anchorRole) => { // the ink the tiers of this anchor are read with
      if (anchorRole === 'reader') return pb.readerText;
      if (['bg', 'side', 'panel', 'line'].includes(anchorRole)) return f.zoneInk && anchorRole !== 'line' ? inkOn(pb, 'text', anchorRole, true) : pb.text;
      return null;
    };
    // Tier plan of one anchor: the direction s the default offsets are applied in (+1 = like the default, -1 = mirrored) and a compression factor per direction.
    //  * s follows the polarity of the anchor (a light anchor mirrors the offsets);
    //  * with `ceil`, tiers never come closer to the zone ink than TIER_CMIN:1 (the default offsets are exempt), and a family whose room TOWARD the ink is
    //    both small in absolute terms (< FLIP_ROOM) and small against what it needs (< 40%) flips to the other side of the anchor: mid-tone backgrounds.
    const planFor = (role, A, ink, x, xFlip, sFixed, cmin = TIER_CMIN) => {
      const A0L = Lab(DEFAULTS[role]).L, flipPolar = K.isLight(bases[role]) !== DEFAULT_LIGHT[role];
      let s = flipPolar ? -1 : 1, hiL = LMAX, loL = LMIN;
      if (f.ceil && ink) {
        const r = surfaceRange(ink, cmin); hiL = r.hi; loL = r.lo;
        const sToward = Lab(ink).L > A.L ? 1 : -1;
        if (sFixed !== undefined) s = sFixed;
        else if (role === 'line') s = flipPolar ? -1 : 1;
        else {
          const rf = surfaceRange(ink, FLIP_CMIN); // the flip is decided on the hard readability limit (4.5:1), the compression on the comfortable one
          const roomToward = sToward > 0 ? rf.hi - A.L : A.L - rf.lo, roomAway = sToward > 0 ? A.L - LMIN : LMAX - A.L;
          s = roomToward < FLIP_ROOM && roomToward < 0.4 * xFlip.maxUp && roomAway > roomToward ? -sToward : sToward;
        }
      } else if (sFixed !== undefined) s = sFixed;
      const exempt = s > 0 && !flipPolar; // the default offsets are exempt from the ceiling only in the default orientation (never compress the defaults)
      const top = exempt ? Math.max(hiL, A0L + x.maxUp) : hiL, bot = exempt ? Math.min(loL, A0L - x.maxDown) : loL;
      const posMax = s > 0 ? x.up : x.down, negMax = s > 0 ? x.down : x.up;
      const roomPos = Math.max(0, top - A.L), roomNeg = Math.max(0, A.L - bot);
      return { s, kPos: posMax > 0 ? Math.min(1, roomPos / posMax) : 1, kNeg: negMax > 0 ? Math.min(1, roomNeg / negMax) : 1, roomPos, roomNeg };
    };
    const out = new Map(), plans = {};
    const planOf = (role, hue) => {
      const key = hue ? role + '|' + hue : role;
      if (plans[key]) return plans[key];
      const A = labAnchor(bases[role]), flipPolar = K.isLight(bases[role]) !== DEFAULT_LIGHT[role];
      if (!(rec && f.compress)) return (plans[key] = { s: flipPolar ? -1 : 1, kPos: 1, kNeg: 1, hard: true });
      const inkS = inkAt(role), inkDefS = role === 'reader' ? DEFAULTS.readerText : DEFAULTS.text;
      if (!hue) {
        if (bases[role] === DEFAULTS[role] && (!inkS || inkS === inkDefS)) return (plans[key] = { s: 1, kPos: 1, kNeg: 1 }); // identity: the defaults are never re-planned
        return (plans[key] = planFor(role, A, inkS, extS[role] || { up: 0, down: 0 }, ext[role] || { up: 0, down: 0 }));
      }
      const base = planOf(role); // a tint moves the same way as the surface tiers of its family ...
      const inkT = f.tintInk ? inkOn(pb, hue, role, f.zoneInk) : inkS, inkDefT = f.tintInk ? DEFAULTS[hue] : inkDefS;
      if (bases[role] === DEFAULTS[role] && (!inkT || inkT === inkDefT)) return (plans[key] = { s: 1, kPos: 1, kNeg: 1 });
      return (plans[key] = planFor(role, A, inkT, extT[role + '|' + hue] || { up: 0, down: 0 }, ext[role] || { up: 0, down: 0 }, base.s, TINT_CMIN)); // ... but is compressed against the accent/alert ink read on it
    };
    // (zoneSign: an accent or alert colour that is the anchor of a token is shaded away from the surface the token is on - lighter on a dark one, darker on a light one - whatever the colour is, a chosen dark amber on the dark reading page included)
    const shadeL = (role, A, dL, hue, zoneSign) => {
      const pl = planOf(role, hue), o = (zoneSign || pl.s) * dL;
      if (pl.hard) return clamp(A.L + o, 0, 1);
      return o >= 0 ? A.L + Math.min(o * pl.kPos, pl.roomPos === undefined ? Infinity : pl.roomPos) : A.L - Math.min(-o * pl.kNeg, pl.roomNeg === undefined ? Infinity : pl.roomNeg);
    };    for (const e of S_T) {
      const p = e.p; let hex6;
      if (e.type === 'S') {
        const Ahex = ZONE_INKS.has(e.anchor) ? inkOn(bases, e.anchor, SURF_ROLE[e.surf], f.zoneInk) : bases[e.anchor], A = labAnchor(Ahex), A0 = Lab(DEFAULTS[e.anchor]);
        const L = shadeL(e.anchor, A, p.dL, undefined, ZONE_INKS.has(e.anchor) ? (K.isLight(bases[SURF_ROLE[e.surf]]) ? -1 : 1) : 0);
        if (f.exact) hex6 = K.labToHex({ L, a: p.da + A0.a + (A.a - A0.a), b: p.db + A0.b + (A.b - A0.b) });
        else { const Ac = K.labToLch(A); hex6 = K.lchToHex({ L, C: p.cRatio === null ? p.C : Ac.C * p.cRatio, h: p.dHue === null ? p.h : Ac.h + p.dHue }); }
      } else if (e.type === 'T') {
        const sr = SURF_ROLE[e.surf], S = labAnchor(bases[sr]), Hhex = ZONE_INKS.has(e.hue) ? inkOn(bases, e.hue, sr, f.zoneInk) : bases[e.hue];
        const L = shadeL(sr, S, p.dL, e.hue);
        if (f.exact && f.decay) {
          const Hl = Lab(Hhex), S0 = Lab(DEFAULTS[sr]), H0 = Lab(DEFAULTS[e.hue]);
          const w = fade(Math.max(dist(S, S0), dist(Hl, H0)));
          hex6 = K.labToHex({ L, a: S.a + p.t * (Hl.a - S.a) + w * p.tra, b: S.b + p.t * (Hl.b - S.b) + w * p.trb });
        } else if (f.exact) {
          const H = Lch(Hhex), g = clamp(H.C / p.C0, 0, TINT_GAIN_MAX), ang = rad(p.phi + wrap180(H.h - p.h0));
          hex6 = K.labToHex({ L, a: S.a + g * p.m * Math.cos(ang), b: S.b + g * p.m * Math.sin(ang) });
        } else { const I = Lab(Hhex); hex6 = K.labToHex({ L: S.L + p.t * (I.L - S.L), a: S.a + p.t * (I.a - S.a), b: S.b + p.t * (I.b - S.b) }); }
      } else { // A
        const light = K.isLight(bases[SURF_ROLE[e.surf]]);
        hex6 = f.exact ? (light ? '#000000' : '#ffffff') : bases[e.surf === 'reader' ? 'readerText' : 'text'];
      }
      out.set(e.key, withAlpha(hex6, p.alpha));
    }
    for (const e of Ms) {
      const p = e.p, sr = SURF_ROLE[e.surf];
      const Ihex = f.zoneInk ? inkOn(bases, e.ink, sr, true) : bases[e.ink];
      const hasOn = e.on && e.on.length;
      const surfs = hasOn ? e.on.map((r) => resolveRef(r, bases, out)) : [];
      const usePrim = f.floor && hasOn && surfs[0];
      const prim = usePrim ? surfs[0] : bases[sr];
      const S = Lab(prim), I = Lab(Ihex);
      const wR = f.decay ? fade(Math.max(dist(S, Lab(usePrim ? (e.primary0 || DEFAULTS[sr]) : DEFAULTS[sr])), dist(I, Lab(DEFAULTS[e.ink])))) : 1;
      const t0 = usePrim ? p.tp : p.t, rL = wR * (usePrim ? p.rLp : p.rL), ra = wR * (usePrim ? p.rap : p.ra), rb = wR * (usePrim ? p.rbp : p.rb);
      const build = (u) => {
        const L = S.L + u * (I.L - S.L), a = S.a + u * (I.a - S.a), b = S.b + u * (I.b - S.b);
        return K.labToHex(f.exact ? { L: L + rL, a: a + ra, b: b + rb } : { L, a, b });
      };
      const u0 = t0;      let hex6 = build(u0);
      if (f.floor && hasOn) {
        const floors = e.defRatios.map((r0, j) => (surfs[j] ? Math.min(r0, K.contrast(Ihex, surfs[j])) : 0));
        const ok = (h) => surfs.every((s, j) => !s || K.contrast(h, s) >= floors[j] - 0.02);
        if (!ok(hex6)) {
          let lo = u0, hi = Math.max(1.0, u0), best = null;
          const cand = build(hi);
          if (ok(cand)) { for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (ok(build(mid))) hi = mid; else lo = mid; } best = build(hi); }
          else best = cand; // the ink itself cannot reach the floor: nearest we can do
          hex6 = best;
        }
      }
      out.set(e.key, withAlpha(hex6, p.alpha));
    }
    for (const e of Os) {
      const p = e.p; let fill = null;
      if (e.fill && e.fill.var) fill = bases.accent; else if (e.fillKey) fill = (out.get(e.fillKey) || '').slice(0, 7);
      if (!fill || !p.fill0) { out.set(e.key, e.hex); continue; }
      const fc = Lch(fill), f0 = Lch(p.fill0), hOff = wrap180(p.h - f0.h);
      const own = K.lchToHex({ L: p.L, C: p.C, h: fc.h + hOff });
      const other = p.isDark ? K.lchToHex({ L: 0.97, C: 0.012, h: fc.h }) : K.lchToHex({ L: 0.24, C: 0.022, h: fc.h });
      let pickO = K.contrast(own, fill) >= K.contrast(other, fill) ? own : other;
      if (f.rec && K.contrast(pickO, fill) < 4.5) { // mid-tone fills: toward the extreme that reaches it (the one on the label's own side first, the other when that one cannot)
        const first = Lab(pickO).L < Lab(fill).L ? '#000000' : '#ffffff', second = first === '#000000' ? '#ffffff' : '#000000';
        const a = K.mixUntil(pickO, first, [fill], 4.5), b = a.ok ? null : K.mixUntil(pickO, second, [fill], 4.5);
        pickO = (b && K.contrast(b.hex, fill) > K.contrast(a.hex, fill) ? b : a).hex;
      }
      out.set(e.key, pickO);
    }
    return out;
  };
}


























