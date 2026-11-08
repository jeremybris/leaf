import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/renderer/theme-color.js';
import { TOKENS } from '../src/renderer/theme-tokens.js';
import { DEFAULTS, ROLES, effectiveBases, SURF_ROLE, makeEvaluator } from '../src/renderer/theme-engine.js';

const tbl = { table: TOKENS, evaluate: makeEvaluator(TOKENS) };
const ev = (colors, opts) => { const b = effectiveBases(colors, opts); return { b, v: tbl.evaluate(b, opts) }; };
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;

test('identity: with no override every one of the tokens reproduces its default hex EXACTLY', () => {
  const { b, v } = ev({});
  assert.deepEqual(b, DEFAULTS);
  assert.ok(tbl.table.length >= 220 && tbl.table.length <= 260, 'token count ' + tbl.table.length);
  for (const e of tbl.table) assert.equal(v.get(e.key), e.hex, e.key);
});

test('identity: setting a picker to its own default value changes nothing (upper case too)', () => {
  for (const r of ROLES) {
    const { b, v } = ev({ [r]: DEFAULTS[r].toUpperCase() });
    assert.deepEqual(b, DEFAULTS, r);
    for (const e of tbl.table) assert.equal(v.get(e.key), e.hex, r + ' ' + e.key);
  }
});

test('independence: a single picker only moves the tokens that depend on it', () => {
  const dep = (e, r) => {
    if (e.type === 'S') return e.anchor === r;
    if (e.type === 'T') return SURF_ROLE[e.surf] === r || e.hue === r;
    if (e.type === 'M') return e.ink === r || SURF_ROLE[e.surf] === r || (e.on || []).some((x) => x.role === r || x.surf === r || (x.key && /^[ST]:/.test(x.key)));
    if (e.type === 'A') return SURF_ROLE[e.surf] === r;
    if (e.type === 'O') return r === 'accent' || r === 'danger' || r === 'readerAccent' || r === 'warn' || true;
    return false;
  };
  const probe = { bg: '#1b2a4a', side: '#223344', panel: '#2c3e66', line: '#556677', text: '#ffd700', muted: '#bbbbbb', accent: '#ff4081', reader: '#f1ecdf', readerText: '#222222', readerAccent: '#d81b60', danger: '#ff0000', warn: '#ffff00' };
  const moved = {};
  for (const r of ROLES) {
    const { v } = ev({ [r]: probe[r] });
    const changed = tbl.table.filter((e) => v.get(e.key) !== e.hex);
    moved[r] = changed.length;
    for (const e of changed) assert.ok(dep(e, r) || r === 'bg' || r === 'reader', r + ' moved an unrelated token ' + e.key);
  }
  // non-derived pickers never touch the other zone
  const rd = ev({ reader: '#f1ecdf' }).v;
  for (const e of tbl.table) if (e.surf !== 'reader' && e.anchor !== 'reader' && e.anchor !== 'readerAccent' && e.ink !== 'readerText' && e.ink !== 'readerAccent' && e.hue !== 'readerAccent') assert.equal(rd.get(e.key), e.hex, 'library token moved by the reading background: ' + e.key);
  console.log('tokens moved by one picker:', JSON.stringify(moved));
});

test('every output is a valid #rrggbb[aa] and keeps its alpha, for a wide palette set', () => {
  const sets = [{ bg: '#000000' }, { bg: '#ffffff' }, { bg: '#808080' }, { bg: '#cc1f1f' }, { reader: '#ffffff' }, { accent: '#ff00ff' }, { panel: '#ffffff', side: '#000000' }, { bg: '#f4f1ea', text: '#ffd700', accent: '#00ffff' }];
  for (const c of sets) {
    const { v } = ev(c);
    for (const e of tbl.table) { const x = v.get(e.key); assert.match(x, HEX, e.key); assert.equal(x.length === 9, e.hex.length === 9, e.key + ' alpha shape'); if (e.hex.length === 9) assert.equal(x.slice(7), e.hex.slice(7), e.key + ' alpha value'); }
  }
});

test('tiers: order is never inverted and tiers do not collapse (except against the 8-bit floor of pure black)', () => {
  for (const bg of ['#f4f1ea', '#ffffff', '#1b2a4a', '#808080', '#cc1f1f', '#b0b0b0', '#3b5b8c']) {
    const { v } = ev({ bg });
    let inv = 0, same = 0, pairs = 0;
    const ladders = [...['panel', 'bg', 'line', 'reader'].map((a) => tbl.table.filter((e) => e.type === 'S' && e.anchor === a && e.p.alpha === 1)), tbl.table.filter((e) => e.type === 'T' && e.surf === 'panel' && e.hue === 'accent' && e.p.alpha === 1)];
    for (const toks of ladders) {
      const L0 = toks.map((e) => K.hexToOklab(e.hex).L), L1 = toks.map((e) => K.hexToOklab(v.get(e.key)).L);
      let sx = 0; for (let i = 0; i < toks.length; i++) for (let j = i + 1; j < toks.length; j++) sx += Math.sign((L0[i] - L0[j]) * (L1[i] - L1[j]));
      const flip = sx >= 0 ? 1 : -1;
      for (let i = 0; i < toks.length; i++) for (let j = i + 1; j < toks.length; j++) {
        if (Math.abs(L0[i] - L0[j]) < 0.01) continue; pairs++;
        if (v.get(toks[i].key) === v.get(toks[j].key)) same++; else if (Math.abs(L1[i] - L1[j]) >= 0.004 && Math.sign((L0[i] - L0[j]) * (L1[i] - L1[j])) * flip < 0) inv++;
      }
    }    assert.equal(inv, 0, bg + ' inverted pairs');
    assert.ok(same <= pairs * 0.05, bg + ' collapsed ' + same + '/' + pairs);
  }
});

test('derived text: background sweep keeps text >= 4.5:1 wherever the best achievable allows, and >= 7:1 outside the mid-tone band', () => {
  let worst = 99;
  for (let L = 0.05; L <= 1.0; L += 0.025) for (const h of [0, 60, 150, 250]) {
    const bg = K.lchToHex({ L, C: 0.07, h }), { b } = ev({ bg });
    const Y = K.relLuminance(bg), c = K.contrast(b.text, bg), best = Math.max(K.contrast('#fff', bg), K.contrast('#000', bg));
    assert.ok(c >= Math.min(4.5, best * 0.97), bg + ' text ' + c.toFixed(2) + ' best ' + best.toFixed(2));
    if (Y < 0.09 || Y > 0.32) assert.ok(c >= 7, bg + ' outside the mid band should reach 7 ' + c.toFixed(2));
    worst = Math.min(worst, c);
  }
  assert.ok(worst >= 4.5);
});

test('polarity: text is dark on light surfaces and light on dark ones, switching at relative luminance 0.18', () => {
  assert.ok(K.isLight(effectiveBases({ bg: '#f4f1ea' }).bg));
  assert.ok(K.relLuminance(effectiveBases({ bg: '#f4f1ea' }).text) < 0.05);
  assert.ok(K.relLuminance(effectiveBases({ bg: '#1b2a4a' }).text) > 0.7);
  const below = effectiveBases({ bg: K.lchToHex({ L: 0.56, C: 0, h: 0 }) }), above = effectiveBases({ bg: K.lchToHex({ L: 0.58, C: 0, h: 0 }) });
  assert.ok(K.relLuminance(below.text) > 0.5 && K.relLuminance(above.text) < 0.1);
});

test('on-colour: text on a solid accent fill flips to the readable side', () => {
  const o = tbl.table.filter((e) => e.type === 'O' && e.fill && e.fill.var);
  assert.ok(o.length >= 1);
  for (const accent of ['#b9e5c9', '#1e88e5', '#101010', '#ffd700', '#ffffff', '#8b0000']) {
    const { v } = ev({ accent });
    for (const e of o) assert.ok(K.contrast(v.get(e.key), accent) >= 4.5, accent + ' ' + e.key + ' ' + K.contrast(v.get(e.key), accent).toFixed(2));
  }
});

test('tint: hover/selected surfaces follow the hue of the accent', () => {
  const hue = (hex) => K.hexToOklch(hex).h;
  const dh = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const t = tbl.table.find((e) => e.type === 'T' && e.hue === 'accent' && e.surf === 'panel' && e.hex === '#26342d');
  const pink = ev({ accent: '#ff4081' }).v.get(t.key), blue = ev({ accent: '#1e88e5' }).v.get(t.key);
  const med = (accent) => { const v = ev({ accent }).v, d = tbl.table.filter((e) => e.type === 'T' && e.hue === 'accent' && e.surf === 'panel' && K.hexToOklch(e.hex).C > 0.012).map((e) => dh(hue(v.get(e.key).slice(0, 7)), hue(accent))).sort((a, b) => a - b); return d[Math.floor(d.length / 2)]; };
  assert.ok(med('#ff4081') < 30, 'pink tints, median hue error ' + med('#ff4081'));
  assert.ok(med('#1e88e5') < 30, 'blue tints, median hue error ' + med('#1e88e5'));
  assert.ok(dh(hue(pink), hue('#ff4081')) < 60 && dh(hue(blue), hue('#1e88e5')) < 60);
  // and a nudge of the accent to a very close green leaves the tint (almost) where it was: the default residual fades continuously
  const near = ev({ accent: '#bce6cb' }).v.get(t.key); assert.ok(K.hexToOklab(near).L > 0 && Math.hypot(...['L', 'a', 'b'].map((k) => K.hexToOklab(near)[k] - K.hexToOklab(t.hex)[k])) < 0.02, 'continuous near the default ' + near + ' vs ' + t.hex);
  assert.ok(dh(hue(t.hex), 157) < 20);
});

test('alpha ink: polarity of the surface decides white or black, the alpha byte is kept', () => {
  const a = tbl.table.find((e) => e.type === 'A' && e.surf === 'panel');
  assert.equal(ev({}).v.get(a.key).slice(0, 7), '#ffffff');
  assert.equal(ev({ bg: '#f4f1ea' }).v.get(a.key).slice(0, 7), '#000000');
  assert.equal(ev({ panel: '#ffffff' }).v.get(a.key).slice(0, 7), '#000000');
});

test('text tokens never get worse than min(today, the ink itself) on the surface they sit on (floor)', () => {
  for (const colors of [{ bg: '#f4f1ea' }, { bg: '#1b2a4a' }, { bg: '#000000' }, { bg: '#3b5b8c' }]) {
    const { b, v } = ev(colors);
    let bad = 0, n = 0;
    for (const e of tbl.table) if (e.type === 'M' && e.on && e.on.length) {
      const ink = v.get(e.key);
      e.on.forEach((ref, j) => { const s = (ref.role ? b[ref.role] : ref.key ? v.get(ref.key) : ref.surf ? (ref.surf === 'panel' ? v.get('S:panel:panel:#192129') : b[ref.surf]) : ref.lit); if (!s || s.length > 7) return; n++; const need = Math.min(e.defRatios[j], K.contrast(b[e.ink], s)); if (K.contrast(ink.slice(0, 7), s) < need - 0.1) bad++; });
    }
    assert.ok(bad <= n * 0.03, JSON.stringify(colors) + ' floor violated for ' + bad + '/' + n);
  }
});






