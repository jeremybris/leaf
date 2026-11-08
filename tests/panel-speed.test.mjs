// Run with: node --test
// Faster panels (1.8.81). The panel detector measures a page's skew coarse to fine (a quarter of the work, the same answer), takes a skew only when
// the page gives evidence for it, turns the page the right way to take it out (it turned it the wrong way before), and says where the page's
// lettering can be (the pockets of paper closed in by ink, the loose words on the paper); the reader has the text recognizer read only crops around
// those places, not the whole page (lettering-crops.js), decodes and scales the page for analysis in the worker, keeps every page's panels and
// balloons between sessions (panel-cache.js), looks at the rest of the book while the reader reads, and reads the balloons of the three pages ahead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectPanels, _internals as I } from '../src/renderer/panels.js';
import { letteringCrops, CROP_OPTIONS } from '../src/renderer/lettering-crops.js';
import { PANELS_VERSION, BALLOONS_VERSION, panelCacheKey, packAnalysis, unpackAnalysis, packBalloons, unpackBalloons } from '../src/renderer/panel-cache.js';
import { balloonShape, DEFAULT_SHAPE_OPTIONS } from '../src/renderer/balloons.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const worker = fs.readFileSync(new URL('../src/renderer/panels-worker.js', import.meta.url), 'utf8');

// ---- the skew, coarse to fine ----
const W = 800, H = 600;
// A page of six filled panels (ink is 1; the clean lines are the gutters between them) turned by `degrees` — the angle the detector reports, and takes out with rotateMask(-degrees).
function skewed(degrees) {
  const straight = new Uint8Array(W * H);
  for (const [x, y, w, h] of [[30, 30, 230, 250], [290, 30, 230, 250], [550, 30, 220, 250], [30, 320, 230, 250], [290, 320, 230, 250], [550, 320, 220, 250]]) for (let yy = y; yy < y + h; yy++) straight.fill(1, yy * W + x, yy * W + x + w);
  return I.rotateMask(straight, W, H, degrees);
}
// What the detector did before: every quarter degree, every second line (with the same tie to the smaller angle).
function bruteSkew(mask, maxDegrees) { let best = 0, bestScore = -1; for (let degrees = -maxDegrees; degrees <= maxDegrees + 1e-9; degrees += 0.25) { const score = I.cleanLinesAt(mask, W, H, degrees, 2); if (score > bestScore || (score === bestScore && Math.abs(degrees) < Math.abs(best))) { bestScore = score; best = degrees; } } return Math.abs(best) < 1e-9 ? 0 : best; }

test('the skew is found coarse to fine: eleven angles at every fourth line, then three at every second — fourteen measurements, not twenty-one of the fine kind', () => {
  for (const degrees of [0, -0.75, 1.25, -2, 2.5]) {
    const mask = skewed(degrees), trace = [], found = I.estimateSkew(mask, W, H, 2.5, trace);
    assert.equal(found, degrees, 'the page\'s skew is found: ' + found + ' for ' + degrees);
    assert.equal(found, bruteSkew(mask, 2.5), 'the same answer as trying every quarter degree, at ' + degrees + '°');
    const coarse = trace.filter(([, sample]) => sample === 4), fine = trace.filter(([, sample]) => sample === 2);
    assert.equal(coarse.length, 11, 'every half degree from -2.5 to 2.5'); assert.ok(fine.length >= 2 && fine.length <= 4, 'a quarter degree each side of the best half degree (and 0°, to compare): ' + JSON.stringify(fine));
    assert.ok(fine.filter(([angle]) => angle !== 0).every(([angle]) => Math.abs(angle - found) <= 0.5 + 1e-9), 'the fine pass is around the coarse answer, which the answer is within a quarter degree of: ' + JSON.stringify(fine));
  }
  assert.equal(I.estimateSkew(new Uint8Array(W * H), W, H, 2.5), 0, 'a page with nothing to go by is not turned');
});
test('a skew is taken only when the page gives evidence for it: at the angle found, a fair share of the lines are clean, and clearly more than with the page as it is', () => {
  // Three thin lines on an otherwise empty page, turned by a degree: nearly every line is clean at any angle — the angle is noise, and the page is left alone.
  const thin = new Uint8Array(W * H); for (const y of [100, 300, 500]) thin.fill(1, (y * W) + 20, (y * W) + W - 20);
  assert.equal(I.estimateSkew(I.rotateMask(thin, W, H, 1), W, H, 2.5), 0);
  // A page full of ink with no gutters (a full-page picture): no line is clean at any angle — left alone too.
  const full = new Uint8Array(W * H).fill(1); for (let p = 0; p < W * H; p += 7) full[p] = 0;
  assert.equal(I.estimateSkew(I.rotateMask(full, W, H, 1.5), W, H, 2.5), 0);
  assert.equal(I.estimateSkew(skewed(1.5), W, H, 2.5), 1.5, 'gutters: evidence');
});
test('the straightening turns the page the right way: the panels of a page turned by two degrees come out where they are, not loosened by a turn the other way', () => {
  const PW = 800, PH = 1100, data = new Uint8ClampedArray(PW * PH * 4).fill(255), grid = [[40, 40, 350, 320], [410, 40, 350, 320], [40, 390, 350, 320], [410, 390, 350, 320], [40, 740, 350, 320], [410, 740, 350, 320]];
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= PW || y >= PH) return; const i = (y * PW + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; };
  for (const [x, y, w, h] of grid) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, xx < x + 4 || yy < y + 4 || xx >= x + w - 4 || yy >= y + h - 4 ? [0, 0, 0] : [120, 170, 220]); for (let yy = y + 10; yy < y + 20; yy++) for (let xx = x + 10; xx < x + w / 3; xx++) put(xx, yy, [20, 20, 20]); }
  const deg = 2, r = -deg * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r), cx = PW / 2, cy = PH / 2, turned = new Uint8ClampedArray(PW * PH * 4).fill(255);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) { const dx = x - cx, dy = y - cy, sx = Math.round(cx + dx * cos - dy * sin), sy = Math.round(cy + dx * sin + dy * cos); if (sx >= 0 && sx < PW && sy >= 0 && sy < PH) { const a = (y * PW + x) * 4, b = (sy * PW + sx) * 4; turned[a] = data[b]; turned[a + 1] = data[b + 1]; turned[a + 2] = data[b + 2]; } }
  const result = detectPanels(turned, PW, PH);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 6); assert.equal(result.debug.skew, deg);
  // Each panel's box is about the turned panel's own box (the box around the turned rectangle), within a dozen pixels; turned the wrong way it came out some 30 px too big.
  const rr = deg * Math.PI / 180, c2 = Math.cos(rr), s2 = Math.sin(rr);
  result.panels.forEach((panel, i) => { const [x, y, w, h] = grid[i], pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) => [cx + (px - cx) * c2 - (py - cy) * s2, cy + (px - cx) * s2 + (py - cy) * c2]), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), ex = Math.min(...xs), ey = Math.min(...ys), ew = Math.max(...xs) - ex, eh = Math.max(...ys) - ey; assert.ok(Math.abs(panel.w - ew) <= 14 && Math.abs(panel.h - eh) <= 14 && Math.abs(panel.x - ex) <= 14 && Math.abs(panel.y - ey) <= 14, 'panel ' + (i + 1) + ': ' + JSON.stringify(panel) + ' for ' + JSON.stringify([ex, ey, ew, eh].map(Math.round))); });
});

// ---- where the lettering can be ----
// A mask: 0 paper, 1 ink; drawn with rectangles.
function mask(w, h) { const m = new Uint8Array(w * h); const rect = (x, y, rw, rh, v = 1) => { for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) if (xx >= 0 && yy >= 0 && xx < w && yy < h) m[yy * w + xx] = v; }; const frame = (x, y, rw, rh, t = 2) => { rect(x, y, rw, t); rect(x, y + rh - t, rw, t); rect(x, y, t, rh); rect(x + rw - t, y, t, rh); }; return { m, rect, frame }; }
const frameAll = { x: 0, y: 0, w: W, h: H };

test('fillEnclosedPaper reports the pockets of paper that could hold lettering: a balloon with words (its body, not its tail), not an empty pocket, a pocket of hatching or a sliver', () => {
  const { m, rect, frame } = mask(W, H);
  frame(100, 100, 200, 80);                                   // a balloon: a closed outline...
  for (const x of [120, 150, 180, 210, 240]) rect(x, 130, 20, 8);   // ...with a line of words
  rect(190, 180, 6, 60); rect(170, 180, 2, 60);               // ...and a tail: two strokes down to the speaker, 18 px of paper between (open at the tip: the tail's paper joins the page's — so it is drawn closed below)
  rect(170, 240, 26, 2);                                      //    (sealed at the tip, so the tail is part of the pocket)
  rect(176, 178, 14, 4, 0);                                   //    (the outline opened where the tail leaves)
  frame(400, 100, 200, 80);                                   // an empty balloon: nothing to read
  frame(100, 300, 200, 100); for (let y = 304; y < 396; y += 4) rect(104, y, 192, 3);   // a pocket full of hatching
  frame(400, 300, 300, 10);                                   // a sliver: a gutter sealed at both ends
  const enclosures = [];
  I.fillEnclosedPaper(m, W, H, frameAll, enclosures);
  assert.equal(enclosures.length, 1, JSON.stringify(enclosures));
  const [body] = enclosures;
  assert.ok(body.x >= 100 && body.x <= 104 && body.y >= 100 && body.y <= 104 && body.x + body.w >= 296 && body.y + body.h <= 182, 'the balloon\'s body: ' + JSON.stringify(body));
  assert.ok(body.y + body.h < 200, 'without its tail');
  assert.equal(I.fillEnclosedPaper(m, W, H, frameAll).length, W * H, 'with no list to fill, as before');
});

test('letteringRegions: pockets kept, loose pieces gathered into words and lines, a lone speck dropped, a region inside another dropped, a big piece gathers only what touches it', () => {
  const enclosures = [{ x: 100, y: 100, w: 200, h: 80 }];
  const loose = [
    { x: 400, y: 100, w: 6, h: 8 }, { x: 408, y: 100, w: 6, h: 8 }, { x: 416, y: 100, w: 6, h: 8 },   // a word
    { x: 400, y: 112, w: 6, h: 8 }, { x: 408, y: 112, w: 6, h: 8 },                                   // the line under it (4 px below: one region)
    { x: 600, y: 300, w: 2, h: 2 },                                                                   // a speck
    { x: 150, y: 120, w: 20, h: 8 },                                                                  // words inside the balloon's pocket: the pocket covers them
    { x: 100, y: 400, w: 300, h: 120 }, { x: 420, y: 400, w: 6, h: 8 },                               // a big borderless piece, and a letter 20 px from it: not gathered (the reach is 12 px at most), a region of its own
    { x: 100, y: 522, w: 6, h: 8 },                                                                   // a letter 2 px under it: gathered
  ];
  const regions = I.letteringRegions(enclosures, loose, W, H);
  assert.deepEqual(regions.map(region => [region.kind, region.x, region.y, region.w, region.h]), [
    ['enclosure', 100, 100, 200, 80],
    ['loose', 400, 100, 22, 20],
    ['loose', 100, 400, 300, 130],
    ['loose', 420, 400, 6, 8],
  ], JSON.stringify(regions));
  assert.deepEqual(I.letteringRegions([], [{ x: 10, y: 10, w: 5, h: 9 }], W, H), [{ x: 10, y: 10, w: 5, h: 9, kind: 'loose' }], 'one piece big enough to be a word is a region on its own');
  assert.deepEqual(I.letteringRegions([], [{ x: 10, y: 10, w: 4, h: 6 }], W, H), [], 'one small piece is not');
});

test('detectPanels says where the lettering is, in the page\'s own frame: a balloon in a panel is an enclosure, words on the paper between panels are loose', () => {
  const PW = 800, PH = 1100, data = new Uint8ClampedArray(PW * PH * 4).fill(255);
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= PW || y >= PH) return; const i = (y * PW + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; };
  const rect = (x, y, w, h, c) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, c); };
  const panel = (x, y, w, h) => { rect(x, y, w, h, [0, 0, 0]); rect(x + 4, y + 4, w - 8, h - 8, [120, 170, 220]); };
  panel(40, 40, 720, 480); panel(40, 580, 720, 480);
  rect(100, 100, 240, 90, [0, 0, 0]); rect(104, 104, 232, 82, [255, 255, 255]);   // a caption box in the first panel...
  for (const x of [120, 160, 200, 240, 280]) rect(x, 130, 28, 10, [0, 0, 0]);       // ...with a line of words
  for (const x of [300, 340, 380, 420]) rect(x, 545, 28, 10, [0, 0, 0]);            // words on the paper between the panels
  const result = detectPanels(data, PW, PH);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 2);
  assert.ok(Array.isArray(result.lettering) && result.lettering.length >= 2, JSON.stringify(result.lettering));
  const caption = result.lettering.find(region => region.kind === 'enclosure' && region.x >= 100 && region.x <= 108 && region.y >= 100 && region.y <= 108 && region.x + region.w >= 332 && region.y + region.h >= 182);
  assert.ok(caption, 'the caption box\'s paper: ' + JSON.stringify(result.lettering));
  const loose = result.lettering.find(region => region.kind === 'loose' && region.x === 300 && region.y === 545 && region.w === 148 && region.h === 10);
  assert.ok(loose, 'the loose words, gathered: ' + JSON.stringify(result.lettering));
  assert.ok(result.lettering.every(region => region.x >= 0 && region.y >= 0 && region.x + region.w <= PW && region.y + region.h <= PH), 'within the page');
});

// ---- the crops ----
test('letteringCrops: each place grown for its outline (a pocket a little, loose words more), scaled to the page, at least 32 px each way, overlapping crops made one, in reading order', () => {
  const crops = letteringCrops([{ x: 100, y: 100, w: 200, h: 80, kind: 'enclosure' }, { x: 400, y: 100, w: 22, h: 20, kind: 'loose' }, { x: 10, y: 500, w: 8, h: 6, kind: 'loose' }], 800, 1600, 2400);
  assert.deepEqual(crops, [
    { x: 176, y: 176, w: 448, h: 208 },   // the pocket: 6% of 200 = 12 px each side, times 2
    { x: 780, y: 180, w: 84, h: 80 },     // the words: 35% of 22 is under the 10 px floor: 10 px each side, times 2
    { x: 0, y: 980, w: 56, h: 52 },       // the small piece: 10 px each side, clamped at the page's left edge
  ], JSON.stringify(crops));
  assert.deepEqual(letteringCrops([{ x: 10, y: 10, w: 6, h: 4, kind: 'enclosure' }], 100, 100, 100), [{ x: 0, y: 0, w: 32, h: 32 }], 'never smaller than 32 px each way');
  const merged = letteringCrops([{ x: 100, y: 100, w: 100, h: 50, kind: 'enclosure' }, { x: 205, y: 110, w: 100, h: 50, kind: 'enclosure' }, { x: 600, y: 600, w: 50, h: 50, kind: 'enclosure' }], 800, 800, 1200);
  assert.equal(merged.length, 2, 'two pockets 5 px apart, grown by 6 px each, overlap: one crop; the third stands alone: ' + JSON.stringify(merged));
  assert.deepEqual(merged[0], { x: 94, y: 94, w: 217, h: 72 });
});
test('letteringCrops: the whole page is read when there is nothing to crop to, or too much', () => {
  assert.equal(letteringCrops([], 800, 1600, 2400), null); assert.equal(letteringCrops(undefined, 800, 1600, 2400), null); assert.equal(letteringCrops([{ x: 1, y: 1, w: 0, h: 5, kind: 'loose' }], 800, 1600, 2400), null);
  assert.equal(letteringCrops([{ x: 0, y: 0, w: 600, h: 500, kind: 'enclosure' }], 800, 800, 800), null, 'crops covering more than half the page');
  const many = Array.from({ length: 41 }, (_, i) => ({ x: (i % 8) * 100 + 10, y: Math.floor(i / 8) * 100 + 10, w: 20, h: 12, kind: 'enclosure' }));
  assert.equal(letteringCrops(many, 800, 800, 800), null, 'more than ' + CROP_OPTIONS.maxCrops + ' crops');
  assert.equal(letteringCrops(many.slice(0, 40), 800, 800, 800).length, 40);
});
// ---- the shape search at half size ----
test('a big window of the shape search is worked at half size: the same shape, a pixel or two wider at most, in a quarter of the work; a thin slanted outline still holds the flood', () => {
  const cw = 2400, ch = 1600, data = new Uint8ClampedArray(cw * ch * 4).fill(255);
  const put = (x, y) => { if (x < 0 || y < 0 || x >= cw || y >= ch) return; const i = (y * cw + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; };
  const rect = (x, y, w, h) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy); };
  // A balloon: an ellipse outline 3 px thick around a block of words, with a tail of two strokes down to a mouth, open at the tip.
  const cx = 800, cy = 700, rx = 420, ry = 260;
  for (let a = 0; a < 6000; a++) { const t = a / 6000 * 2 * Math.PI, x = cx + rx * Math.cos(t), y = cy + ry * Math.sin(t); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) put(Math.round(x + dx), Math.round(y + dy)); }
  for (let y = 940; y < 1100; y++) { put(1000 + Math.round((y - 940) * 0.3), y); put(1001 + Math.round((y - 940) * 0.3), y); put(1040 - Math.round((y - 940) * 0.2), y); put(1041 - Math.round((y - 940) * 0.2), y); }   // the tail, open at the tip
  for (let dx = -8; dx <= 8; dx++) for (let dy = 0; dy < 4; dy++) put(1000 + dx, 950 + dy); rect(995, 950, 48, 4);   // (the outline is open where the tail leaves — the tail's strokes close it)
  for (let yy = 948; yy < 958; yy++) for (let xx = 1002; xx < 1040; xx++) { const i = (yy * cw + xx) * 4; data[i] = data[i + 1] = data[i + 2] = 255; }
  for (const [lx, ly, lw] of [[560, 560, 480], [540, 640, 520], [580, 720, 440], [620, 800, 360]]) for (let x = lx; x < lx + lw; x += 36) rect(x, ly, 26, 40);   // the words
  const text = { x: 540, y: 560, w: 520, h: 280 };
  const full = balloonShape(data, cw, ch, text, { halfFrom: Infinity }), half = balloonShape(data, cw, ch, text, {});
  assert.ok(full && half, 'a shape both ways: ' + JSON.stringify([full, half]));
  for (const side of ['x', 'y', 'w', 'h']) assert.ok(Math.abs(full[side] - half[side]) <= 6, side + ': ' + full[side] + ' vs ' + half[side]);
  assert.ok(half.x <= cx - rx + 4 && half.x + half.w >= cx + rx - 4 && half.y <= cy - ry + 4 && half.y + half.h >= cy + ry - 4, 'the whole ellipse: ' + JSON.stringify(half));
  assert.ok(half.y + half.h < 1000, 'without the tail (cut where it is narrow): ' + JSON.stringify(half));
  assert.equal(DEFAULT_SHAPE_OPTIONS.halfFrom, 250000, 'a window of more than a quarter of a million pixels is worked at half size');
  // A thin outline on a slant (2 px, at 30°) around words: half size does not let the flood through between its cells.
  const data2 = new Uint8ClampedArray(cw * ch * 4).fill(255), put2 = (x, y) => { if (x < 0 || y < 0 || x >= cw || y >= ch) return; const i = (y * cw + x) * 4; data2[i] = data2[i + 1] = data2[i + 2] = 0; };
  const corners = [[-300, -200], [300, -200], [300, 200], [-300, 200]].map(([x, y]) => { const c = Math.cos(Math.PI / 6), s2 = Math.sin(Math.PI / 6); return [1200 + x * c - y * s2, 800 + x * s2 + y * c]; });
  for (let k = 0; k < 4; k++) { const [ax, ay] = corners[k], [bx, by] = corners[(k + 1) % 4]; for (let t = 0; t <= 1; t += 1 / 3000) { const x = ax + (bx - ax) * t, y = ay + (by - ay) * t; put2(Math.round(x), Math.round(y)); put2(Math.round(x) + 1, Math.round(y)); put2(Math.round(x), Math.round(y) + 1); } }
  for (let x = 1100; x < 1300; x += 36) for (let dy = 0; dy < 40; dy++) for (let dx = 0; dx < 26; dx++) put2(x + dx, 780 + dy);
  const slanted = balloonShape(data2, cw, ch, { x: 1100, y: 780, w: 200, h: 40 }, {});
  assert.ok(slanted && slanted.w < 1000 && slanted.h < 700, 'held by the slanted outline, not the window: ' + JSON.stringify(slanted));
});

// ---- what is kept ----
test('panel-cache: the key names the kind, the book (its id, size and time), the page and the detector\'s version; an analysis and a page\'s balloons go in and come back whole', () => {
  const book = { id: 'b1', bytes: 1234, modified: 99 };
  assert.equal(panelCacheKey('panels', book, 'Sisters/04.jpg'), 'panels:b1:1234:99:Sisters/04.jpg:v' + PANELS_VERSION);
  assert.equal(panelCacheKey('balloons', book, 'pdf7'), 'balloons:b1:1234:99:pdf7:v' + BALLOONS_VERSION);
  const analysis = { width: 1988, height: 3056, confident: true, fitted: true, panels: [{ x: 0, y: 0, w: 1000, h: 1500 }, { x: 1000, y: 0, w: 988, h: 1500 }], cores: [{ x: 10, y: 10, w: 980, h: 1480 }, { x: 1010, y: 10, w: 968, h: 1480 }], lettering: [{ x: 10, y: 10, w: 40, h: 20, kind: 'enclosure' }, { x: 300, y: 300, w: 20, h: 8, kind: 'loose' }], analysisWidth: 800, extra: 'not kept' };
  const packed = packAnalysis(analysis);
  assert.equal(packed.version, PANELS_VERSION); assert.equal(packed.extra, undefined);
  assert.deepEqual(unpackAnalysis(JSON.parse(JSON.stringify(packed))), { width: 1988, height: 3056, confident: true, fitted: true, panels: analysis.panels, cores: analysis.cores, lettering: analysis.lettering, analysisWidth: 800 });
  assert.deepEqual(unpackAnalysis(packAnalysis({ width: 10, height: 20, confident: false, panels: [{ x: 0, y: 0, w: 10, h: 20 }] })), { width: 10, height: 20, confident: false, fitted: false, panels: [{ x: 0, y: 0, w: 10, h: 20 }] }, 'an uncertain page: the whole page, no cores, no lettering');
  assert.equal(packAnalysis(null), null); assert.equal(packAnalysis({ width: 10, height: 20, panels: [{ x: 'a' }] }), null);
  assert.equal(unpackAnalysis({ ...packed, version: PANELS_VERSION + 1 }), null, 'another version of the detector: found afresh');
  assert.equal(unpackAnalysis({ ...packed, panels: [] }), null); assert.equal(unpackAnalysis(undefined), null); assert.equal(unpackAnalysis('x'), null);
  const record = { width: 1988, height: 3056, balloons: [
    { box: { x: 1, y: 2, w: 3, h: 4 }, shape: { x: 0, y: 0, w: 10, h: 10 }, parts: [{ text: 'HELLO', confidence: 91, box: { x: 1, y: 2, w: 3, h: 4 } }], refined: 'HELLO THERE', refining: Promise.resolve() },
    { box: { x: 5, y: 6, w: 7, h: 8 }, shape: null, parts: [{ text: 'IN', confidence: 60, box: { x: 5, y: 6, w: 7, h: 8 } }], refined: null, junk: true },
  ] };
  const kept = JSON.parse(JSON.stringify(packBalloons(record)));
  assert.equal(kept.version, BALLOONS_VERSION); assert.equal('refining' in kept.balloons[0], false, 'a reading in progress is not kept');
  assert.deepEqual(unpackBalloons(kept), { width: 1988, height: 3056, balloons: [
    { box: { x: 1, y: 2, w: 3, h: 4 }, shape: { x: 0, y: 0, w: 10, h: 10 }, parts: [{ text: 'HELLO', confidence: 91, box: { x: 1, y: 2, w: 3, h: 4 } }], refined: 'HELLO THERE' },
    { box: { x: 5, y: 6, w: 7, h: 8 }, shape: null, parts: [{ text: 'IN', confidence: 60, box: { x: 5, y: 6, w: 7, h: 8 } }], refined: null, junk: true },
  ] });
  assert.deepEqual(unpackBalloons(packBalloons({ width: 10, height: 10, balloons: [] })), { width: 10, height: 10, balloons: [] }, 'a page with no balloons is worth keeping too');
  assert.equal(packBalloons({ width: 10, height: 10, balloons: [{ box: null, parts: [] }] }), null); assert.equal(unpackBalloons({ version: BALLOONS_VERSION, width: 10, height: 10, balloons: [{}] }), null); assert.equal(unpackBalloons({ ...kept, version: 0 }), null);
});

// ---- wired ----
test('wired: the worker decodes and scales the page; the reader keeps and looks up every page\'s panels and balloons, reads the lettering from crops, looks ahead over the book, and fits the three pages ahead', () => {
  assert.ok(worker.includes("const bitmap = await createImageBitmap(blob);") && worker.includes("new OffscreenCanvas(") && worker.includes("ctx.imageSmoothingQuality = 'high';") && worker.includes("if (blob) { const page = await pixelsOf(blob, analysisWidth); self.postMessage({ id, result: detectPanels(page.imageData.data, page.imageData.width, page.imageData.height, options || {}), width: page.width, height: page.height, scale: page.scale }); }"), 'the page\'s file goes to the worker, which decodes and scales it with the smooth filter');
  assert.ok(worker.includes("else self.postMessage({ id, result: detectPanels(new Uint8ClampedArray(data), width, height, options || {}) });"), 'pixels still go, as before');
  assert.ok(reader.includes("const job=panelJob({blob,analysisWidth:ANALYSIS_WIDTH,options:{rightToLeft:false}});") && reader.includes("if(!reply){const page=await panelPixels(blob);"), 'the reader sends the file; without the worker it decodes the page itself as before');
  assert.ok(reader.includes("return {width,height,confident:true,panels:result.panels.map(rect=>({x:rect.x/scale,y:rect.y/scale,w:rect.w/scale,h:rect.h/scale})),lettering,analysisWidth};"), 'where the lettering is comes with the panels');
  assert.ok(reader.includes("function comicPageKey(kind,index){const record=comicPages[index];return currentBook?.id&&record?panelCacheKey(kind,currentBook,record.name||index):null;}"), 'a page is known by its name in the archive');
  assert.ok(reader.includes("let found=key?unpackAnalysis(await getReaderCache(key)):null;if(!found&&currentBook?.remote){const got=await hostFinding('panels',comicPages[pageIndex]?.name||pageIndex,{wait:PAGE_WAIT_MS});found=unpackAnalysis(got);if(found&&key)setReaderCache(key,got);}if(!found){found=await detectPanelRecord(comicPages[pageIndex]);if(!found)return found;found.fitted=!(found.confident&&found.panels.length>1);rememberComicAnalysis(pageIndex,found,generation);}"), 'the kept analysis first, then the host\'s (1.8.84), the detector only without one — and what it finds is kept');
  assert.ok(reader.includes("result.fitted=true;comicPanelCache.set(pageIndex,result);rememberComicAnalysis(pageIndex,result,generation);}"), 'kept again once fitted to the balloons');
  assert.ok(reader.includes("if(!pending){pending=(async()=>{") && reader.includes("const done=()=>{if(comicPanelPending.get(pageIndex)===pending)comicPanelPending.delete(pageIndex);};pending.then(done,done);}"), 'one analysis per page, however many ask for it at once');
  assert.ok(reader.includes("const key=comicPageKey('balloons',index);let kept=key?unpackBalloons(await getReaderCache(key)):null;if(!kept&&currentBook?.remote){const got=await hostFinding('balloons',comicPages[index]?.name||index,{wait:PAGE_WAIT_MS});kept=unpackBalloons(got);if(kept&&key)setReaderCache(key,got);}if(kept)return kept;"), 'the kept balloons first, then the host\'s');
  assert.ok(reader.includes("async function comicPageBalloons(index,urgent=false){if(comicBalloonCache.has(index)){if(urgent){expedite(comicBalloonGroup(index));expediteBalloons(comicBalloonGroup(index));}return comicBalloonCache.get(index);}"), 'a reading begun for a page read ahead goes to the front of the recognizer\'s line when the page comes on screen');
  assert.ok(reader.includes("({lines}=await recognizeCanvas(whole,{mode:'sparse',urgent,group}));") && reader.includes("const {lines}=await recognizeCanvas(piece,{mode:'sparse',urgent,group});"), 'every job of the reading carries the page\'s name');
  assert.ok(reader.includes("crops=analysis?letteringCrops(analysis.lettering,analysis.analysisWidth,image.naturalWidth,image.naturalHeight):null,record={width:image.naturalWidth,height:image.naturalHeight,balloons:await pageBalloonsFromSource(image,image.naturalWidth,image.naturalHeight,urgent,crops,group,"), 'read from crops around the lettering the analysis found');
  assert.ok(reader.includes("rememberComicBalloons(index,record,generation);return record;})();"), 'and kept');
  assert.ok(reader.includes("await refineBalloons(record,await loadImage(comicUrls[index]));rememberComicBalloons(index,record,generation);}}"), 'kept again with the second reading of each balloon');
  assert.ok(reader.includes("function rememberComicAnalysis(index,analysis,generation){if(generation!==readerGeneration)return;") && reader.includes("function rememberComicBalloons(index,record,generation){if(generation!==readerGeneration)return;"), 'nothing is kept for a book that has been closed meanwhile');
  assert.ok(reader.includes("if(!crops?.length){whole=draw(0,0,pageWidth,pageHeight,width,height);({lines}=await recognizeCanvas(whole,{mode:'sparse',urgent,group}));}"), 'with no crops the page is read whole, as before');
  assert.ok(reader.includes("else lines=(await Promise.all(crops.map(async crop=>{") && reader.includes("piece=draw(x/scale,y/scale,w/scale,h/scale,w,h);"), 'the crops are drawn from the page at the lettering width, and read at once (as many engines as the pool has)');
  assert.ok(reader.includes("return lines.map(line=>({...line,box:shiftBox(line.box,x,y),words:(line.words||[]).map(word=>({...word,box:shiftBox(word.box,x,y)}))}));"), 'what each crop reads is put back in its place on the page');
  assert.ok(reader.includes("const found=await findBalloons(shown,width,height,lines,{urgent,group}),back=box=>box?{x:box.x/scale,y:box.y/scale,w:box.w/scale,h:box.h/scale}:null;"), 'and the rest goes as before, on the whole page, in the balloon worker: the lines kept, the shapes found');
  assert.ok(reader.includes("balloons:await pageBalloonsFromSource(image,image.naturalWidth,image.naturalHeight,urgent,crops,group,{blob:await comicRecordBlob(comicPages[index])})"), 'a comic page goes to the balloon worker as its file, which the worker decodes itself');
  assert.ok(reader.includes("const shown=picture?.blob?picture:{bitmap:await createImageBitmap(whole||(source.width===width&&source.height===height?source:draw(0,0,pageWidth,pageHeight,width,height)))};"), 'a PDF page, drawn here, goes as a bitmap');
  const balloonWorker = fs.readFileSync(new URL('../src/renderer/balloons-worker.js', import.meta.url), 'utf8');
  assert.ok(balloonWorker.includes("import { letteringLines, groupLettering, pageBalloons } from './balloons.js';") && balloonWorker.includes("if (!image) image = await createImageBitmap(blob);") && balloonWorker.includes("self.postMessage({ id, balloons: pageBalloons(groupLettering(kept), pixels, canvas.width, canvas.height) });"), 'the worker keeps the lettering lines and finds the shapes, as the window\'s thread did');
  assert.ok(reader.includes("function balloonJob(message,transfer,{urgent=false,group=null}={}){startBalloonWorker();if(!balloonWorker)return null;") && reader.includes("function expediteBalloons(group){") && reader.includes("if(urgent){expedite(comicBalloonGroup(index));expediteBalloons(comicBalloonGroup(index));}"), 'the balloon jobs wait on the window\'s side, where the page on screen goes first and a page read ahead can be brought forward');
  assert.ok(reader.includes("for(const {index} of around){if(token!==panelWindowToken)return;try{await detectComicPanels(index,false);}catch{}}") && reader.includes("for(const {index,fit} of around){if(token!==panelWindowToken)return;if(fit){try{await detectComicPanels(index,true);}catch{}}}"), 'the window finds every page\'s panels first, then the balloons of the pages ahead');
  assert.ok(reader.includes("key=currentBook?.id?panelCacheKey('panels',currentBook,'pdf'+number):null;let analysis=key?unpackAnalysis(await getReaderCache(key)):null;") && reader.includes("const key=currentBook?.id?panelCacheKey('balloons',currentBook,'pdf'+number):null;let kept=key?unpackBalloons(await getReaderCache(key)):null;if(!kept&&currentBook?.remote){const got=await hostFinding('balloons','pdf'+number,{wait:PAGE_WAIT_MS});kept=unpackBalloons(got);if(kept&&key)setReaderCache(key,got);}if(kept)return kept;"), 'a PDF page\'s panels and balloons are kept too, by the page\'s number');
  assert.ok(reader.includes("around.push({index,fit:index>center?distance<=3:distance<=1});"), 'the balloons of the three pages ahead (and the one behind) are read ahead');
  assert.ok(reader.includes("async function prepareComicBook(generation,center){if(comicPrepareGeneration===generation||!comicPages.length)return;comicPrepareGeneration=generation;") && reader.includes("while(generation===readerGeneration&&(panelWorkBusy()||comicPanelPending.size>0||panelWindowRuns>0))await idlePause(150);"), 'the rest of the book is looked at in the pauses, once per book');
  assert.ok(reader.includes("void ensurePanelWindow(pageIndex);void prepareComicBook(readerGeneration,pageIndex);"), 'started with the first panel shown');
  assert.ok(reader.includes("panelWindowRuns++;\n  try{") && reader.includes("  finally{panelWindowRuns--;}}"), 'the window being filled is what the look ahead waits for');
  assert.ok(reader.includes("comicPanelCache.clear();comicPanelPending.clear();"), 'let go with the book');
});
