import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/renderer/theme-color.js';

const near = (a, b, e = 1e-3, msg) => assert.ok(Math.abs(a - b) <= e, (msg || '') + ' ' + a + ' vs ' + b);

test('parse/format hex: shorthand, alpha, case', () => {
  assert.deepEqual(K.parseHex('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(K.parseHex('#F0a8'), { r: 255, g: 0, b: 170, a: 0x88 / 255 });
  assert.equal(K.normHex('#ABCDEF'), '#abcdef');
  assert.equal(K.normHex('#ffffff44'), '#ffffff44');
  assert.equal(K.normHex('#fff4'), '#ffffff44');
  assert.equal(K.normHex('#101317d9'), '#101317d9');
  assert.throws(() => K.parseHex('red'));
  assert.throws(() => K.parseHex('#12345'));
  assert.throws(() => K.parseHex('#gg0000'));
  assert.equal(K.isHex6('#10151b'), true);
  assert.equal(K.isHex6('#10151b00'), false);
  assert.equal(K.isHex6('10151b'), false);
});

test('OKLab reference values (Ottosson)', () => {
  const w = K.hexToOklab('#ffffff'), k = K.hexToOklab('#000000');
  near(w.L, 1, 1e-6); near(w.a, 0, 1e-4); near(w.b, 0, 1e-4);
  near(k.L, 0, 1e-9);
  const r = K.hexToOklab('#ff0000'); near(r.L, 0.62796, 1e-4); near(r.a, 0.22486, 1e-4); near(r.b, 0.12585, 1e-4);
  const g = K.hexToOklab('#00ff00'); near(g.L, 0.86644, 1e-4); near(g.a, -0.23389, 1e-4); near(g.b, 0.1795, 1e-4);
  const b = K.hexToOklab('#0000ff'); near(b.L, 0.45201, 1e-4); near(b.a, -0.03246, 1e-4); near(b.b, -0.31153, 1e-4);
  // grey axis: L = cbrt(Y) for neutral colours
  const g5 = K.hexToOklab('#808080'); near(g5.L, Math.cbrt(K.srgbToLinear(128 / 255)), 1e-4); near(g5.a, 0, 1e-4);
});

test('hex to oklab to hex is exact: every grey, 20000 random colours, every default colour', () => {
  for (let v = 0; v < 256; v++) { const h = '#' + [v, v, v].map((n) => n.toString(16).padStart(2, '0')).join(''); assert.equal(K.labToHex(K.hexToOklab(h)), h); }
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 20000; i++) {
    const h = K.toHex({ r: Math.floor(rnd() * 256), g: Math.floor(rnd() * 256), b: Math.floor(rnd() * 256) });
    assert.equal(K.labToHex(K.hexToOklab(h)), h, h);
    assert.equal(K.lchToHex(K.hexToOklch(h)), h, h);
  }
  for (const h of ['#10151b', '#080b0f', '#171e26', '#2a3541', '#f1f3f1', '#94a1ad', '#b9e5c9', '#101317', '#e7e4dd', '#a9dfb9', '#ffb8af', '#d9b36b', '#ffffff', '#000000']) assert.equal(K.labToHex(K.hexToOklab(h)), h);
});

test('alpha is carried through formatting, never through the maths', () => {
  assert.equal(K.labToHex(K.hexToOklab('#101317'), 0.85), '#101317d9');
  assert.equal(K.lchToHex(K.hexToOklch('#ffffff'), 0.2667), '#ffffff44');
});

test('gamut mapping: out-of-gamut colours land inside, keep L and hue, never throw', () => {
  for (const L of [0.15, 0.2, 0.5, 0.75, 0.95]) for (let h = 0; h < 360; h += 15) {
    const lab = K.lchToLab({ L, C: 0.4, h });
    const rgb = K.labToRgb(lab);
    for (const c of [rgb.r, rgb.g, rgb.b]) assert.ok(c >= 0 && c <= 255);
    const back = K.labToLch(K.rgbToOklab(rgb));
    near(back.L, L, 0.03, 'L kept at L=' + L + ' h=' + h);
    if (back.C > 0.02 && L >= 0.2) { const dh = Math.abs(((back.h - h + 540) % 360) - 180); assert.ok(dh < 6, 'hue kept ' + dh + ' at L=' + L + ' h=' + h); }
  }
  assert.deepEqual(K.labToRgb({ L: 1.2, a: 0.3, b: 0.3 }), { r: 255, g: 255, b: 255 });
  assert.deepEqual(K.labToRgb({ L: -0.2, a: 0.3, b: 0.3 }), { r: 0, g: 0, b: 0 });
  assert.deepEqual(K.labToRgb({ L: NaN, a: 0, b: 0 }), { r: 0, g: 0, b: 0 });
});

test('gamut mapping by chroma reduction keeps tiers apart where per-channel clipping would not', () => {
  // A saturated blue at two close lightness steps must not collapse to the same hex.
  const a = K.lchToHex({ L: 0.50, C: 0.35, h: 265 }), b = K.lchToHex({ L: 0.52, C: 0.35, h: 265 });
  assert.notEqual(a, b);
});

test('maxChroma is monotone-ish and zero at the ends', () => {
  assert.equal(K.maxChroma(0, 100), 0); assert.equal(K.maxChroma(1, 100), 0);
  assert.ok(K.maxChroma(0.7, 145) > K.maxChroma(0.97, 145));
});

test('WCAG contrast', () => {
  near(K.contrast('#000000', '#ffffff'), 21, 1e-9);
  near(K.contrast('#ffffff', '#ffffff'), 1, 1e-12);
  near(K.contrast('#777777', '#ffffff'), 4.48, 0.01);
  near(K.contrast('#767676', '#ffffff'), 4.54, 0.01);
  assert.equal(K.contrast('#123456', '#abcdef'), K.contrast('#abcdef', '#123456'));
  // today's default pairs
  near(K.contrast('#f1f3f1', '#10151b'), 16.44, 0.01);
});

test('over(): composites like a browser (gamma-encoded)', () => {
  assert.equal(K.over('#ffffff80', '#000000'), '#808080');
  assert.equal(K.over('#00000000', '#10151b'), '#10151b');
  assert.equal(K.over('#10151b', '#ffffff'), '#10151b');
});

test('mix(): endpoints and midpoint lightness', () => {
  assert.equal(K.mix('#10151b', '#f1f3f1', 0), '#10151b');
  assert.equal(K.mix('#10151b', '#f1f3f1', 1), '#f1f3f1');
  const m = K.hexToOklab(K.mix('#000000', '#ffffff', 0.5)); near(m.L, 0.5, 1e-3);
});

test('isLight: threshold at relLuminance 0.18', () => {
  assert.equal(K.isLight('#10151b'), false);
  assert.equal(K.isLight('#f4f1ea'), true);
  assert.equal(K.isLight('#ffffff'), true);
  assert.equal(K.isLight('#808080'), true); // Y=0.2159
  assert.equal(K.isLight('#777777'), true); // Y=0.1845 is just above 0.18
  assert.equal(K.isLight('#707070'), false); // Y=0.162
});
test('isLight: pure black and white have equal contrast at the threshold', () => {
  // find the grey where contrast(black) == contrast(white)
  let best = 0, bd = 9;
  for (let v = 0; v < 256; v++) { const h = '#' + [v, v, v].map((n) => n.toString(16).padStart(2, '0')).join(''); const d = Math.abs(K.contrast(h, '#000000') - K.contrast(h, '#ffffff')); if (d < bd) { bd = d; best = v; } }
  const y = K.relLuminance('#' + [best, best, best].map((n) => n.toString(16).padStart(2, '0')).join(''));
  near(y, 0.179, 0.01);
  assert.ok(Math.abs(y - K.LIGHT_Y) < 0.01);
});

test('solveMix: reaches the target with the smallest t, reports unreachable', () => {
  const r = K.solveMix('#808080', '#ffffff', '#10151b', 7);
  assert.ok(r.ok && r.ratio >= 7 && r.ratio < 7.2, JSON.stringify(r));
  const un = K.solveMix('#808080', '#101010', '#10151b', 7);
  assert.equal(un.ok, false);
  const same = K.solveMix('#f1f3f1', '#ffffff', '#10151b', 7);
  assert.equal(same.t, 0);
});

test('solveLightness: keeps hue, hits target, best effort when impossible', () => {
  const r = K.solveLightness('#94a1ad', '#10151b', 7, +1);
  assert.ok(r.ok && r.ratio >= 7);
  const h0 = K.hexToOklch('#94a1ad').h, h1 = K.hexToOklch(r.hex).h;
  assert.ok(Math.abs(h0 - h1) < 4);
  const dark = K.solveLightness('#94a1ad', '#808080', 21, -1);
  assert.equal(dark.ok, false); assert.equal(dark.hex, '#000000');
});



test('labLuminance equals relLuminance of the exact colour and is unquantised', () => {
  for (const h of ['#10151b', '#f1f3f1', '#b9e5c9', '#ffffff', '#000000']) near(K.labLuminance(K.hexToOklab(h)), K.relLuminance(h), 2e-5, h);
  const a = K.labLuminance({ L: 0.5, a: 0, b: 0 }), b = K.labLuminance({ L: 0.5001, a: 0, b: 0 });
  assert.ok(b > a && b - a < 1e-3); // strictly monotone and finer than 8-bit
});

test('solveLchLightness: smallest move, chroma and hue come from the arguments (not from a quantised start)', () => {
  const r = K.solveLchLightness({ C: 0.07, h: 155 }, 0.97, '#ffffff', 5, -1);
  assert.ok(r.ok && r.ratio >= 5 && r.ratio < 5.2, JSON.stringify(r));
  const c = K.hexToOklch(r.hex); near(c.h, 155, 6); assert.ok(c.C > 0.05, 'kept its chroma ' + c.C);
  const un = K.solveLchLightness({ C: 0.07, h: 155 }, 0.6, '#808080', 21, -1);
  assert.equal(un.ok, false); assert.equal(un.hex, '#000000');
  assert.equal(K.solveLchLightness({ C: 0.07, h: 155 }, 0.2, '#ffffff', 3, -1).t, undefined);
});

test('mixUntil: smallest t reaching the target on EVERY surface; best effort otherwise', () => {
  const r = K.mixUntil('#f4f1ea', '#000000', ['#f4f1ea', '#e5e5e0'], 13);
  assert.ok(r.ok && K.contrast(r.hex, '#f4f1ea') >= 13 && K.contrast(r.hex, '#e5e5e0') >= 13);
  assert.ok(r.t > 0 && r.t < 1);
  const un = K.mixUntil('#808080', '#101010', ['#808080'], 12); assert.equal(un.ok, false);
  assert.equal(K.mixUntil('#000000', '#ffffff', ['#10151b'], 1).t, 0);
});
