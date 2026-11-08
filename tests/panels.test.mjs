// Run with: node --test
// Panel detection for Animation Mode (panels.js), on pages drawn here: a plain grid; the same grid scanned with
// a black border and cropped through the panels' borders (a scan of a printed comic); a banner fused with the
// panel below it and clouds across that panel; a full-bleed picture with an inset drawn over it; a borderless
// panel drawn straight on the paper; a panel with the bars of a window in it; two panels sharing one border
// line. Each must give the panels a reader would count, and nothing inside them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPanels } from '../src/renderer/panels.js';

const W = 800, H = 1100;
function page(paper = [255, 255, 255]) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let p = 0; p < W * H; p++) { data[p * 4] = paper[0]; data[p * 4 + 1] = paper[1]; data[p * 4 + 2] = paper[2]; data[p * 4 + 3] = 255; }
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; };
  const rect = (x, y, w, h, c) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, c); };
  const ellipse = (cx, cy, rx, ry, c) => { for (let yy = cy - ry; yy <= cy + ry; yy++) for (let xx = cx - rx; xx <= cx + rx; xx++) if (((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1) put(xx, yy, c); };
  // A bordered panel: a black frame around a picture of a flat colour with a few darker shapes in it.
  const panel = (x, y, w, h, fill = [120, 170, 220]) => { rect(x, y, w, h, [0, 0, 0]); rect(x + 4, y + 4, w - 8, h - 8, fill); ellipse(x + w / 2, y + h / 2, w / 4, h / 4, [40, 60, 90]); rect(x + 10, y + 10, w / 3, 10, [20, 20, 20]); };
  // Random-looking scribble: many short dark dashes in a band, as the outlines of clouds or lettering are to the mask.
  const scribble = (x, y, w, h, seed = 7) => { let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; for (let yy = y; yy < y + h; yy += 2) for (let xx = x; xx < x + w; xx += 14) if (rnd() < 0.7) rect(xx + Math.floor(rnd() * 4), yy, 5 + Math.floor(rnd() * 4), 2, [10, 10, 10]); };
  return { data, rect, ellipse, panel, scribble };
}
const boxes = result => result.panels.map(p => [p.x, p.y, p.w, p.h]);
const covers = (box, x, y, w, h, slack = 14) => box[0] <= x + slack && box[1] <= y + slack && box[0] + box[2] >= x + w - slack && box[1] + box[3] >= y + h - slack;
const within = (box, x, y, w, h, slack = 14) => box[0] >= x - slack && box[1] >= y - slack && box[0] + box[2] <= x + w + slack && box[1] + box[3] <= y + h + slack;
const grid = [[40, 40, 350, 320], [410, 40, 350, 320], [40, 390, 350, 320], [410, 390, 350, 320], [40, 740, 350, 320], [410, 740, 350, 320]];

test('a grid of six bordered panels on white paper gives six scenes, one per panel, in reading order', () => {
  const pg = page(); for (const [x, y, w, h] of grid) pg.panel(x, y, w, h);
  const result = detectPanels(pg.data, W, H);
  assert.equal(result.confident, true); assert.equal(result.panels.length, 6);
  boxes(result).forEach((box, i) => { const [x, y, w, h] = grid[i]; assert.ok(covers(box, x, y, w, h) && within(box, x, y, w, h), 'scene ' + (i + 1) + ' is panel ' + (i + 1) + ': ' + JSON.stringify(box)); });
});

test('the same grid scanned: a black border around the page, cropped through the outer panel borders', () => {
  // The scan holds the panels only: the page is cut at x=44..756, y=44..1056 (inside the borders) and set in 36 px of black.
  const pg = page(); for (const [x, y, w, h] of grid) pg.panel(x, y, w, h);
  const scan = page([8, 8, 8]);
  for (let y = 44; y < 1056; y++) for (let x = 44; x < 756; x++) { const from = (y * W + x) * 4, to = ((y - 44 + 36) * W + (x - 44 + 36)) * 4; scan.data[to] = pg.data[from]; scan.data[to + 1] = pg.data[from + 1]; scan.data[to + 2] = pg.data[from + 2]; }
  const result = detectPanels(scan.data, W, H);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 6, JSON.stringify(boxes(result)));
  assert.ok(result.debug.border.x >= 30 && result.debug.border.y >= 30, 'the black border is trimmed first: ' + JSON.stringify(result.debug.border));
  assert.equal(result.background.dark, false, 'the paper is read inside the border, not from it');
  const shifted = grid.map(([x, y, w, h]) => [x - 8, y - 8, w, h]);
  boxes(result).forEach((box, i) => { const [x, y, w, h] = shifted[i]; assert.ok(covers(box, x, y, w, h, 20) && within(box, x, y, w, h, 20), 'scene ' + (i + 1) + ' is panel ' + (i + 1) + ': ' + JSON.stringify(box)); });
});

test('a title banner fused with the panel below it, and clouds across that panel: two scenes, cut at the shared line', () => {
  // A solid red banner whose black bottom edge is the panel's top border (no gutter), a tall panel below with big lettering
  // in a white sky and then a band of "clouds" (a jumble of short dark strokes across the whole width) that the mask reads as
  // paper with specks; the scan is cropped through the panel's side borders and set in black.
  const pg = page([8, 8, 8]);
  pg.rect(36, 36, 728, 1028, [255, 255, 255]);
  pg.rect(36, 36, 728, 240, [200, 30, 30]); pg.rect(36, 266, 728, 12, [0, 0, 0]);   // the banner and its black edge, which is also the panel's top border
  pg.rect(36, 278, 728, 786, [0, 0, 0]); pg.rect(36, 278, 728, 140, [255, 255, 255]); pg.rect(36, 418, 728, 70, [255, 255, 255]); pg.rect(36, 488, 728, 570, [90, 150, 90]);
  pg.rect(76, 300, 648, 104, [10, 10, 10]);   // big lettering across the white sky, the clouds right under it
  pg.scribble(36, 418, 728, 70);   // the clouds' outlines, across the panel between the sky and the picture
  pg.ellipse(400, 760, 150, 180, [230, 200, 60]);
  const result = detectPanels(pg.data, W, H);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 2, JSON.stringify(boxes(result)));
  const [banner, panelBox] = boxes(result);
  assert.ok(covers(banner, 36, 36, 728, 240) && within(banner, 36, 36, 728, 250), 'the banner: ' + JSON.stringify(banner));
  assert.ok(covers(panelBox, 36, 300, 728, 758) && within(panelBox, 36, 262, 728, 802), 'the whole panel, clouds and sky and all: ' + JSON.stringify(panelBox));
});

test('a picture running off the page with an inset drawn over it: the picture is one scene and the inset another', () => {
  // Pale "snow" over the whole page with rocks along the sides and the bottom (no paper margin there), a dark ship and
  // three figures on the snow, and a black-bordered inset across the bottom. The ship and the figures are not panels of their own.
  const pg = page([236, 238, 246]);
  pg.rect(0, 0, W, 40, [200, 205, 240]);
  for (let y = 0; y < H; y += 60) { pg.ellipse(10, y + 30, 28, 34, [120, 130, 200]); pg.ellipse(W - 10, y + 30, 28, 34, [120, 130, 200]); }
  for (let x = 0; x < W; x += 60) pg.ellipse(x + 30, H - 8, 34, 26, [120, 130, 200]);
  pg.ellipse(420, 150, 220, 90, [40, 50, 80]); pg.rect(380, 40, 20, 100, [40, 50, 80]);   // the ship
  for (const cx of [180, 330, 560]) { pg.ellipse(cx, 380, 40, 70, [60, 80, 140]); pg.ellipse(cx, 300, 22, 26, [60, 80, 140]); }   // figures, well apart
  pg.rect(40, 540, 720, 500, [0, 0, 0]); pg.rect(46, 546, 708, 488, [150, 180, 230]); pg.ellipse(400, 790, 200, 150, [70, 90, 130]);   // the inset
  const result = detectPanels(pg.data, W, H);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 2, JSON.stringify(boxes(result)));
  const [picture, inset] = boxes(result);
  assert.ok(covers(picture, 140, 40, 520, 410) && picture[1] + picture[3] <= 560, 'the ship and the figures together: ' + JSON.stringify(picture));
  assert.ok(covers(inset, 40, 540, 720, 500) && within(inset, 40, 540, 720, 500), 'the inset: ' + JSON.stringify(inset));
  assert.ok(result.debug.bleed >= 3 && result.debug.backgroundScene, JSON.stringify(result.debug));
});

test('a borderless panel drawn straight on the paper â€” two fists, a figure between them, a balloon above â€” is one scene', () => {
  // A framed panel across the top and a tall framed one down the right; on the paper at the bottom left, two big
  // fists held up either side of a figure, and a balloon (a ring with lettering in it, and a tail) over the figure's
  // head. No band of paper parts the four pieces, and none of them ends in a straight edge.
  const pg = page();
  pg.panel(40, 40, 720, 300); pg.panel(640, 500, 120, 560);
  pg.ellipse(150, 760, 90, 120, [50, 50, 60]); pg.ellipse(520, 760, 90, 120, [50, 50, 60]);   // the fists
  pg.rect(300, 730, 90, 310, [60, 120, 70]); pg.ellipse(345, 712, 30, 28, [40, 30, 20]);   // the figure: body and head
  pg.ellipse(330, 560, 110, 50, [0, 0, 0]); pg.ellipse(330, 560, 105, 45, [255, 255, 255]); pg.scribble(240, 535, 180, 50, 3);   // the balloon
  for (let t = 0; t < 100; t++) pg.rect(300 - Math.round(t * 0.5), 605 + t, 3, 1, [0, 0, 0]);   // its tail, down towards the head
  const result = detectPanels(pg.data, W, H);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 3, JSON.stringify(boxes(result)));
  const [top, picture, right] = boxes(result);
  assert.ok(covers(top, 40, 40, 720, 300) && within(top, 40, 40, 720, 300), 'the top panel: ' + JSON.stringify(top));
  assert.ok(covers(picture, 60, 510, 550, 530) && within(picture, 60, 510, 550, 530), 'fists, figure and balloon together: ' + JSON.stringify(picture));
  assert.ok(covers(right, 640, 500, 120, 560) && within(right, 640, 500, 120, 560), 'the right panel: ' + JSON.stringify(right));
  assert.equal(result.debug.groups, 1);
});

test('the bars of a window inside a panel are not borders: the panel stays whole', () => {
  const pg = page();
  pg.panel(40, 40, 720, 500, [180, 200, 230]); for (let x = 120; x < 700; x += 90) pg.rect(x, 44, 6, 492, [0, 0, 0]);   // six bars across the panel
  pg.panel(40, 580, 720, 480);
  const result = detectPanels(pg.data, W, H);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 2, JSON.stringify(boxes(result)));
  assert.ok(covers(boxes(result)[0], 40, 40, 720, 500), JSON.stringify(boxes(result)[0]));
});

test('two panels that share one border line, with no gutter, are still two', () => {
  const pg = page();
  pg.panel(40, 40, 720, 500); pg.panel(40, 536, 720, 500);   // the lower panel's top border lies on the upper one's bottom border
  const result = detectPanels(pg.data, W, H);
  assert.equal(result.confident, true, result.reason); assert.equal(result.panels.length, 2, JSON.stringify(boxes(result)));
  assert.ok(within(boxes(result)[0], 40, 40, 720, 500) && within(boxes(result)[1], 40, 530, 720, 510), JSON.stringify(boxes(result)));
});

// ---- scenes nested in another scene (1.9.30) --------------------------------------------------------------------
import { _internals as panelInternals } from '../src/renderer/panels.js';
import fs from 'node:fs';
test('a scene lying inside another scene is dropped; an inset, the picture it is drawn over, and scenes that only touch stay (page 17 of Shomin Sample Volume 02)', () => {
  const { dropNestedScenes } = panelInternals, box = (x, y, w, h, extra = {}) => ({ x, y, w, h, ...extra });
  const page17 = [box(46, 0, 895, 693), box(44, 701, 222, 628), box(258, 700, 254, 700), box(503, 863, 438, 537), box(506, 700, 435, 272), box(737, 861, 204, 475)];
  assert.deepEqual(dropNestedScenes(page17), page17.slice(0, 5), 'the narrow scene inside the whole panel goes, the order of the others is kept');
  assert.equal(dropNestedScenes(page17).length, 5);
  const inset = box(100, 100, 80, 80, { framed: true }), picture = box(0, 0, 400, 400, { background: true }), loose = box(120, 120, 60, 60);
  assert.deepEqual(dropNestedScenes([picture, inset]), [picture, inset], 'an inset over its picture stays');
  assert.deepEqual(dropNestedScenes([box(0, 0, 400, 400), inset]), [box(0, 0, 400, 400), inset], 'a framed scene is never taken for a copy');
  assert.deepEqual(dropNestedScenes([picture, loose]), [picture, loose], 'the picture itself is not the "other scene"');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(0, 0, 100, 100)]).length, 1, 'two equal boxes: one is kept');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(10, 10, 100, 100)]).length, 2, 'overlapping, but each mostly outside the other');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(90, 0, 100, 100)]).length, 2, 'touching panels');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(8, 8, 92, 92)]).length, 1, 'wholly inside (to its edge)');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(40, 40, 100, 100)]).length, 2, 'half outside: stays');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(0, 0, 100, 100, { framed: true })]).length, 2);
  assert.deepEqual(dropNestedScenes([]), []);
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(10, 10, 50, 50)], 0.9, () => false).length, 2, 'not one picture: both stay (a big scene grown over panels of its own)');
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(10, 10, 50, 50)], 0.9, () => true).length, 1);
  assert.equal(dropNestedScenes([box(0, 0, 100, 100), box(10, 10, 50, 50), box(50, 50, 30, 30)], 0.9, (small, big) => small.x === 10).length, 2, 'the test is made for each pair');
});
test('the page finder drops nested scenes at the end, and the pages found before are found afresh', () => {
  const src = fs.readFileSync(new URL('../src/renderer/panels.js', import.meta.url), 'utf8'), cache = fs.readFileSync(new URL('../src/renderer/panel-cache.js', import.meta.url), 'utf8');
  assert.ok(src.includes('scenes = dropNestedScenes(scenes, o.nestedShare, (small, big) => nestedIsOnePicture(small, big, mask, w, h));\n  const coverage = panels.reduce(') && src.includes('nestedShare: 0.9,'), 'after the merging, before the coverage and the checks');
  assert.match(cache, /export const PANELS_VERSION = 3;/);
});

// ---- reading order by recursive cuts (1.9.31) --------------------------------------------------------------------
import { readingOrder } from '../src/renderer/panels.js';
test('reading order: page 21 of Shomin Sample Volume 02 (a tall panel beside a stack; the panel below ends 18 px further right than the panel above it)', () => {
  const box = (x, y, w, h) => ({ x, y, w, h }), names = list => list.map(b => b.x + ',' + b.y);
  const app = [box(602, 712, 359, 381), box(529, 60, 414, 641), box(50, 278, 666, 1122)];
  assert.deepEqual(names(readingOrder(app, true)), ['529,60', '602,712', '50,278'], 'manga: the right column from the top down, then the rest (it was: the lower panel first)');
  assert.deepEqual(names(readingOrder(app, false)), ['50,278', '529,60', '602,712'], 'left to right: the tall panel, then the column');
  const detail = [box(50, 0, 376, 1399), box(374, 336, 261, 650), box(389, 1088, 246, 311), box(529, 60, 414, 641), box(602, 712, 359, 381)];
  assert.deepEqual(names(readingOrder(detail, true)), ['529,60', '602,712', '374,336', '389,1088', '50,0'], 'manga: column by column from the right, each from the top');
});
test('reading order: rows first, columns where a tall panel stands beside a stack, overlaps of a few pixels do not matter, the old row order where no cut is found', () => {
  const box = (x, y, w, h) => ({ x, y, w, h }), names = list => list.map(b => b.x + ',' + b.y);
  const grid = [box(110, 110, 100, 100), box(0, 0, 100, 100), box(110, 0, 100, 100), box(0, 110, 100, 100)];
  assert.deepEqual(names(readingOrder(grid, false)), ['0,0', '110,0', '0,110', '110,110']); assert.deepEqual(names(readingOrder(grid, true)), ['110,0', '0,0', '110,110', '0,110']);
  const banner = [box(0, 220, 210, 80), box(110, 110, 100, 100), box(0, 0, 210, 100), box(0, 110, 100, 100)];
  assert.deepEqual(names(readingOrder(banner, true)), ['0,0', '110,110', '0,110', '0,220'], 'a banner above and one below: the rows between them are read from the right');
  const tallRight = [box(0, 0, 100, 100), box(110, 0, 100, 210), box(0, 110, 100, 100)];
  assert.deepEqual(names(readingOrder(tallRight, true)), ['110,0', '0,0', '0,110'], 'manga: the tall panel on the right first, then the stack on the left from the top');
  assert.deepEqual(names(readingOrder(tallRight, false)), ['0,0', '0,110', '110,0'], 'left to right: the stack, then the tall panel');
  const padded = [box(0, 0, 105, 100), box(100, 0, 105, 100), box(0, 98, 105, 100), box(100, 98, 105, 100)];
  assert.deepEqual(names(readingOrder(padded, false)), ['0,0', '100,0', '0,98', '100,98'], 'padded boxes that overlap a little are still rows and columns');
  assert.deepEqual(readingOrder([], true), []); assert.equal(readingOrder([box(1, 2, 3, 4)], true).length, 1);
  const tangle = [box(0, 0, 100, 100), box(50, 50, 100, 100), box(100, 100, 100, 100)];
  assert.equal(readingOrder(tangle, false).length, 3, 'an overlapping tangle is ordered, whatever the way');
});

// ---- page 21 of Shomin Sample Volume 02 (1.9.32): six panels whose borders are shared lines ------------------------
// (the pixels are not in the repository; the pages are checked by lab\t250-panel-steps.cjs and the sweep of the three volumes. Here: the structure of the second reading and the options it is switched by.)
test('the panel finder re-reads a page whose scene lies across a border line that cuts the whole page', () => {
  const src = fs.readFileSync(new URL('../src/renderer/panels.js', import.meta.url), 'utf8');
  for (const piece of ['function readScenes(', 'function judgeReading(', 'function readAgain(', 'function resplitScenes(', 'splitLine: 0.8,', 'resplitMinArea: 0.2,', 'noResplit', 'function blackCutsMakePanels(', 'function thinStrokes(', 'splitLineEdge: 0.5,', 'splitThin: 0.5,', 'resplitCover: 0.5,', 'resplitMerge: 0.05,', "refused = 'lost'", "refused = 'merged'", 'judgeReading(env, fixed, {})']) assert.ok(src.includes(piece), piece);
});
test('a plain grid page is read as before, with the second reading switched on or off', () => {
  const W = 800, H = 1100, data = new Uint8ClampedArray(W * H * 4).fill(255);
  const rect = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const o = (j * W + i) * 4; data[o] = data[o + 1] = data[o + 2] = 90; } };
  for (const [x, y] of [[40, 40], [420, 40], [40, 560], [420, 560]]) rect(x, y, 340, 480);
  const on = detectPanels(data, W, H, {}), off = detectPanels(data, W, H, { noResplit: true });
  assert.deepEqual(on.panels, off.panels, 'nothing to correct: the same scenes'); assert.equal(on.panels.length, 4);
});

// ---- the second reading leaves a correct first reading alone (1.9.32 review) ----------------------------------------------------
// Lines drawn across a picture are not borders between panels: a panel full of speed lines or blinds, one black bar across it, must not be cut into strips, and must not vanish.
const lowerTwo = (pg, y, h) => { pg.panel(40, y, 340, h); pg.panel(396, y, 364, h); };
test('a wide panel full of speed lines is not cut up or lost by the second reading', () => {
  const pg = page(); pg.panel(40, 40, 720, 480, [235, 235, 235]);
  for (let y = 56; y < 510; y += 18) pg.rect(44, y, 712, 3, [0, 0, 0]);   // 25 black lines across the whole panel
  lowerTwo(pg, 550, 510);
  const on = detectPanels(pg.data, W, H, {}), off = detectPanels(pg.data, W, H, { noResplit: true });
  assert.equal(off.panels.length, 3, 'the first reading has the three panels: ' + JSON.stringify(boxes(off)));
  assert.equal(on.confident, true, on.reason); assert.deepEqual(boxes(on), boxes(off), 'the panel is still there, whole');
});
test('bars across a wide panel that leave strips too narrow to be panels do not cut it', () => {
  for (const bars of [[125], [125, 205, 285, 365], [140, 300]]) {
    const pg = page(); pg.panel(40, 40, 720, 480, [235, 235, 235]);
    const edges = [44, ...bars.flatMap(y => [y, y + 5]), 516];
    for (let i = 0; i < edges.length; i += 2) pg.ellipse(400, Math.round((edges[i] + edges[i + 1]) / 2), 200, Math.round((edges[i + 1] - edges[i]) * 0.35), [60, 60, 60]);   // (a picture: a third of every strip is ink)
    for (const y of bars) pg.rect(44, y, 712, 5, [0, 0, 0]);
    lowerTwo(pg, 550, 510);
    const on = detectPanels(pg.data, W, H, {}), off = detectPanels(pg.data, W, H, { noResplit: true });
    assert.deepEqual(boxes(on), boxes(off), 'bars at ' + bars + ': ' + JSON.stringify(boxes(on)));
  }
});
test('the second reading counts a black line only where its dark is a thin run: a border line is, the dark of a picture is not', () => {
  const w = 60, h = 60, dark = new Uint8Array(w * h);
  for (let x = 5; x < 55; x++) for (let y = 20; y < 23; y++) dark[y * w + x] = 1;     // a line across, 3 rows thick
  for (let y = 5; y < 55; y++) for (let x = 40; x < 43; x++) dark[y * w + x] = 1;     // a line down, 3 columns thick
  for (let y = 30; y < 55; y++) for (let x = 8; x < 30; x++) dark[y * w + x] = 1;     // a block of dark, 25 rows by 22 columns
  const { h: along, v: down } = panelInternals.thinStrokes(dark, w, h, 6);
  assert.equal(along[21 * w + 15], 1, 'the row line is a thin stroke'); assert.equal(along[40 * w + 15], 0, 'the dark block is not (25 rows deep)');
  assert.equal(down[10 * w + 41], 1, 'the column line is a thin stroke'); assert.equal(down[40 * w + 15], 0, 'the dark block is not (22 columns wide)');
  assert.equal(along[21 * w + 41], 0, 'where the two lines cross, each is a long run of the other: a gap as wide as the other line in both'); assert.equal(down[21 * w + 41], 0);
});
