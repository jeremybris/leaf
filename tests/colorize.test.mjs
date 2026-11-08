// Run with: node --test
// Colouring black-and-white comics (1.8.82): a book whose middle four pages are black and white (two or more of them) is coloured as it is read by
// the manga-colorization-v2 model, run in a process of its own from the main process (colorizer.cjs); the page on screen first, then two ahead and
// two behind; the painting laid over the page at full size with the balloons left black and white and the colours drawn toward the cover's
// (colorize.js); ten painted pages a book kept on disk; the paintbrush left of "Show contents" turns it off and on for the book, a choice kept with
// the book for the profile and shared with the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { monoStats, isMonochromePage, middlePages, bookIsMonochrome, colorWindow, oldestBeyond, workingSize, coverStats, matchPalette, applyColor, keepBoxes, scaleKeep, markBalloon, MONO_OPTIONS } from '../src/renderer/colorize.js';

const require = createRequire(import.meta.url);
const colorizerModule = require('../src/main/colorizer.cjs');
const copySync = require('../src/main/copy-sync.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

// RGBA pixels of a w x h picture filled by `fill(x, y) → [r, g, b]`.
function picture(w, h, fill) { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = fill(x, y), p = (y * w + x) * 4; data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255; } return data; }

test('a page is black and white when next to none of its pixels have colour: grey pages, a scan with a faint tint and JPEG fringes are; a page with a coloured patch is not', () => {
  assert.equal(isMonochromePage(picture(100, 100, (x, y) => [x * 2, x * 2, x * 2]), 100, 100), true, 'greys');
  assert.equal(isMonochromePage(picture(100, 100, (x, y) => [x * 2, x * 2 - 4, x * 2 - 8]), 100, 100), true, 'a faint warm tint (8 of 255) is not colour');
  const fringed = picture(100, 100, (x, y) => x === 50 ? [200, 120, 120] : [230, 230, 230]);   // one column of colour fringe: 1%
  assert.equal(isMonochromePage(fringed, 100, 100), true, 'a few fringed pixels');
  const patch = picture(100, 100, (x, y) => x < 10 ? [220, 60, 60] : [230, 230, 230]);   // a red strip: 10%
  const stats = monoStats(patch, 100, 100); assert.equal(stats.mono, false); assert.ok(stats.share > 0.09 && stats.share < 0.11, 'share ' + stats.share);
  assert.equal(isMonochromePage(picture(100, 100, () => [0, 0, 0]), 100, 100), true, 'black (nothing to judge by) counts as black and white');
  assert.equal(isMonochromePage(picture(100, 100, () => [8, 28, 8]), 100, 100), true, 'dark noise is not colour');
  assert.equal(MONO_OPTIONS.maxShare, 0.02);
});

test('the middle four pages of a book, and the two-of-four rule', () => {
  assert.deepEqual(middlePages(233), [115, 116, 117, 118]); assert.deepEqual(middlePages(4), [1, 2, 3, 4]); assert.deepEqual(middlePages(3), [1, 2, 3]); assert.deepEqual(middlePages(1), [1]); assert.deepEqual(middlePages(0), []); assert.deepEqual(middlePages(10), [4, 5, 6, 7]);
  assert.equal(bookIsMonochrome([true, true, true, true]), true, '4 of 4'); assert.equal(bookIsMonochrome([true, true, true, false]), true, '3 of 4'); assert.equal(bookIsMonochrome([false, true, false, true]), true, '2 of 4');
  assert.equal(bookIsMonochrome([true, false, false, false]), false, '1 of 4: in colour'); assert.equal(bookIsMonochrome([false, false, false, false]), false, '0 of 4');
  assert.equal(bookIsMonochrome([true, false]), true, 'a two-page book: one of two'); assert.equal(bookIsMonochrome([false, true, true]), true, 'two of three'); assert.equal(bookIsMonochrome([true, false, false]), false, 'one of three');
  assert.equal(bookIsMonochrome([null, true, undefined, true]), true, 'pages that could not be looked at do not count'); assert.equal(bookIsMonochrome([]), false); assert.equal(bookIsMonochrome(null), false);
});

test('the pages coloured, in order (1.8.85): the pages on screen, the two after them, the two before, two further on, two further back... eight each way', () => {
  assert.deepEqual(colorWindow([10, 11], 233), [10, 11, 12, 13, 9, 8, 14, 15, 7, 6, 16, 17, 5, 4, 18, 19, 3, 2], 'a two-page layout: the spread, then two on, two back...');
  assert.deepEqual(colorWindow(10, 233), [10, 11, 12, 9, 8, 13, 14, 7, 6, 15, 16, 5, 4, 17, 18, 3, 2], 'one page on screen'); assert.deepEqual(colorWindow([11, 10], 233).slice(0, 4), [10, 11, 12, 13], 'in page order whatever the order given');
  assert.deepEqual(colorWindow(0, 233), [0, 1, 2, 3, 4, 5, 6, 7, 8], 'the start of the book: only on'); assert.deepEqual(colorWindow(232, 233), [232, 231, 230, 229, 228, 227, 226, 225, 224], 'the end: only back'); assert.deepEqual(colorWindow([0, 1], 6), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(colorWindow(5, 233, { ahead: 2, behind: 2 }), [5, 6, 7, 4, 3], 'a narrower window'); assert.deepEqual(colorWindow(0, 0), []); assert.deepEqual(colorWindow(9, 5), []); assert.deepEqual(colorWindow([-1, 2.5], 5), []);
  const kept = Array.from({ length: 12 }, (_, i) => ({ page: 'p' + i, createdAt: 1000 + i * 10 }));
  assert.deepEqual(oldestBeyond(kept, 10).map(e => e.page), ['p0', 'p1']); assert.deepEqual(oldestBeyond(kept.slice(0, 10), 10), []); assert.deepEqual(oldestBeyond([]), []);
  assert.deepEqual(oldestBeyond([{ page: 'b', createdAt: 5 }, { page: 'a', createdAt: 5 }, { page: 'c', createdAt: 6 }], 2).map(e => e.page), ['a'], 'the same moment: by name');
});

test('the model paints an upright page 576 wide and a wide page 864 tall', () => {
  assert.deepEqual(workingSize(1810, 2558), { width: 576, height: 815 }); assert.deepEqual(workingSize(3620, 2558), { width: 1223, height: 864 }); assert.deepEqual(workingSize(0, 0), { width: 576, height: 576 });
  assert.deepEqual(colorizerModule.paddedSize(576, 815), { width: 576, height: 832 }); assert.deepEqual(colorizerModule.paddedSize(1223, 864), { width: 1248, height: 864 }); assert.deepEqual(colorizerModule.paddedSize(576, 832), { width: 576, height: 832 });
});

test('the cover\'s colours, and a painting drawn toward them', () => {
  const red = picture(60, 60, () => [200, 60, 60]), grey = picture(60, 60, (x) => [x * 4, x * 4, x * 4]);
  const cover = coverStats(red, 60, 60); assert.equal(cover.mono, false); assert.ok(cover.meanV > 40, 'red: a high V ' + cover.meanV); assert.ok(Math.abs(cover.meanU) < 40);
  assert.equal(coverStats(grey, 60, 60).mono, true, 'a black-and-white cover');
  const painting = picture(60, 60, (x, y) => y < 30 ? [80, 80, 200] : [230, 230, 230]);   // a blue half on paper
  const before = coverStats(painting, 60, 60), after = coverStats(matchPalette(painting, 60, 60, cover, 1), 60, 60);
  assert.ok(after.meanV > before.meanV + 10, 'drawn toward the red: V ' + before.meanV + ' → ' + after.meanV);
  assert.deepEqual([painting[(45 * 60 + 5) * 4], painting[(45 * 60 + 5) * 4 + 1], painting[(45 * 60 + 5) * 4 + 2]], [230, 230, 230], 'grey stays grey');
  const untouched = picture(10, 10, () => [80, 80, 200]), copy = new Uint8ClampedArray(untouched);
  assert.deepEqual(matchPalette(untouched, 10, 10, { mono: true }, 1), copy, 'a black-and-white cover gives nothing to draw toward'); assert.deepEqual(matchPalette(untouched, 10, 10, cover, 0), copy, 'strength 0: as painted');
});

test('the painting laid over the page: paper takes the painting\'s colour and shade, ink stays black, the page\'s own tone shows through, and the kept boxes stay as they are', () => {
  const w = 40, h = 40, page = picture(w, h, (x, y) => y === 20 ? [0, 0, 0] : x >= 30 ? [128, 128, 128] : [255, 255, 255]);   // white paper, a black line, a grey tone on the right
  const painting = picture(4, 4, () => [100, 140, 220]);   // the model: blue everywhere (its luminance about 135)
  applyColor(page, w, h, painting, 4, 4, [{ x: 0, y: 0, w: 10, h: 10 }]);
  const at = (x, y) => [page[(y * w + x) * 4], page[(y * w + x) * 4 + 1], page[(y * w + x) * 4 + 2]];
  assert.deepEqual(at(2, 2), [255, 255, 255], 'inside a kept box: the paper as it was');
  const paper = at(15, 5); assert.ok(paper[2] > paper[0] + 60 && paper[2] > paper[1] + 30, 'paper is blue: ' + paper); assert.ok(Math.abs(0.299 * paper[0] + 0.587 * paper[1] + 0.114 * paper[2] - 135) < 6, 'at the painting\'s shade');
  const line = at(15, 20); assert.ok(line[0] < 8 && line[1] < 8 && line[2] < 8, 'ink stays black: ' + line);
  const tone = at(35, 5), toneY = 0.299 * tone[0] + 0.587 * tone[1] + 0.114 * tone[2]; assert.ok(toneY < 132 && toneY > 120, 'the page\'s grey tone (128) shows through, darker than the painting: ' + tone); assert.ok(tone[2] > tone[0] + 30, 'and in the painting\'s colour');
});

test('the balloons left black and white: those whose outline was found, each as its box with the words\' box as the seed; words with no outline stand on the art and are left out', () => {
  const record = { width: 100, height: 200, balloons: [{ box: { x: 1, y: 2, w: 3, h: 4 }, shape: { x: 0, y: 0, w: 10, h: 10 } }, { box: { x: 5, y: 6, w: 7, h: 8 }, shape: null }, { box: null, shape: { x: 20, y: 20, w: 5, h: 5 } }] };
  assert.deepEqual(keepBoxes(record), [{ x: 0, y: 0, w: 10, h: 10, seed: { x: 1, y: 2, w: 3, h: 4 } }, { x: 20, y: 20, w: 5, h: 5, seed: null }]);
  assert.deepEqual(keepBoxes(null), []); assert.deepEqual(keepBoxes({ balloons: [] }), []);
  assert.deepEqual(scaleKeep([{ x: 10, y: 20, w: 30, h: 40, seed: { x: 12, y: 22, w: 4, h: 6 } }], 100, 200, 200, 600), [{ x: 20, y: 60, w: 60, h: 120, seed: { x: 24, y: 66, w: 8, h: 18 } }], 'scaled to the page, each way');
  assert.deepEqual(scaleKeep([{ x: 1, y: 1, w: 1, h: 1, seed: null }], 0, 0, 50, 50), [{ x: 1, y: 1, w: 1, h: 1, seed: null }], 'no size to scale from: as they are');
});

test('a balloon\'s paper is what stays white: the paper reached from the words within the outline, not the box — the rest of the box is coloured like the page', () => {
  // A 60 x 40 page: paper, with a balloon drawn as a black rectangle outline from (10,5) to (40,30) with a word (a black bar) inside it at y 15..17, x 18..32.
  const w = 60, h = 40, page = picture(w, h, (x, y) => (x === 10 || x === 40) && y >= 5 && y <= 30 || (y === 5 || y === 30) && x >= 10 && x <= 40 ? [0, 0, 0] : y >= 15 && y <= 17 && x >= 18 && x <= 32 ? [0, 0, 0] : [255, 255, 255]);
  const painting = picture(6, 4, () => [100, 140, 220]);   // blue everywhere
  const inside = new Uint8Array(w * h), marked = markBalloon(inside, page, w, h, { x: 8, y: 3, w: 36, h: 30, seed: { x: 18, y: 15, w: 15, h: 3 } });
  assert.equal(marked, 29 * 24 - 15 * 3, 'the paper inside the outline (29 x 24, less the word\'s 15 x 3) and nothing beyond it: ' + marked);
  assert.ok(inside[20 * w + 25] && inside[8 * w + 12] && !inside[4 * w + 9] && !inside[20 * w + 42] && !inside[16 * w + 25], 'inside: paper near the word and in a corner; outside: the margin of the box beyond the outline; the word itself is ink');
  applyColor(page, w, h, painting, 6, 4, [{ x: 8, y: 3, w: 36, h: 30, seed: { x: 18, y: 15, w: 15, h: 3 } }]);
  const at = (x, y) => [page[(y * w + x) * 4], page[(y * w + x) * 4 + 1], page[(y * w + x) * 4 + 2]];
  assert.deepEqual(at(25, 20), [255, 255, 255], 'the balloon\'s paper: white as it was'); assert.deepEqual(at(12, 8), [255, 255, 255]);
  const margin = at(9, 4); assert.ok(margin[2] > margin[0] + 60, 'the box\'s margin beyond the outline is coloured: ' + margin); const beyond = at(50, 20); assert.ok(beyond[2] > beyond[0] + 60);
  const word = at(25, 16); assert.ok(word[0] < 8 && word[1] < 8 && word[2] < 8, 'the word stays black'); const line = at(10, 20); assert.ok(line[0] < 8 && line[2] < 8, 'the outline stays black');
  // With no seed, the middle of the box seeds the paper; a box with no paper in it marks nothing.
  const again = new Uint8Array(w * h); assert.ok(markBalloon(again, page, w, h, { x: 8, y: 3, w: 36, h: 30 }) > 0 && again[20 * w + 25] && !again[20 * w + 42]);
  assert.equal(markBalloon(new Uint8Array(w * h), page, w, h, { x: 10, y: 5, w: 1, h: 26, seed: { x: 10, y: 5, w: 1, h: 26 } }), 0, "a box with no paper in it (the outline's own line) marks nothing");
});

// ---- the main process's side: the painted pages kept, the model files, the worker process ----
// A fake worker process: answers 'load' with an engine and 'paint' with a flat colour; counts what it was sent.
function fakeWorker({ engine = 'cpu', fail = false } = {}) {
  const child = new EventEmitter(); child.sent = []; child.stderr = new EventEmitter(); child.stdout = new EventEmitter(); child.kill = () => child.emit('exit', 0, null); child.killed = 0;
  child.send = message => { child.sent.push(message); setImmediate(() => { if (message.kind === 'exit') { child.emit('exit', 0, null); return; } if (fail) { child.emit('message', { id: message.id, error: 'no model' }); return; } if (message.kind === 'load') child.emit('message', { id: message.id, result: { engine, denoiser: Boolean(message.denoiserPath) } }); else if (message.kind === 'paint') { const rgb = new Uint8Array(message.width * message.height * 3); for (let p = 0; p < message.width * message.height; p++) { rgb[p * 3] = 200; rgb[p * 3 + 1] = 100; rgb[p * 3 + 2] = 50; } child.emit('message', { id: message.id, result: { width: message.width, height: message.height, rgb } }); } }); };
  return child;
}
// A fake nativeImage: a "file" is a small JSON of its size; a PNG is the bitmap with a header.
const fakeNativeImage = { createFromBuffer: buffer => { const info = JSON.parse(buffer.toString()); return { isEmpty: () => false, getSize: () => ({ width: info.width, height: info.height }), toBitmap: () => Buffer.alloc(info.width * info.height * 4, 240) }; }, createFromBitmap: (pixels, { width, height }) => ({ toPNG: () => Buffer.concat([Buffer.from('PNG:' + width + 'x' + height + ':'), pixels]) }) };
const page = (width, height) => Buffer.from(JSON.stringify({ width, height }));

test('a page is painted by the worker process once and kept on disk under its book — every page of the book (1.8.85), measured and let go; the model loads once; the files are put in place and taken away', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-colorizer-')), dir = path.join(root, 'models'), cacheDir = path.join(root, 'colorized'), logs = [];
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'manga-colorizer.onnx'), 'model');
  const child = fakeWorker({ engine: 'gpu' }), colorizer = colorizerModule.createColorizer({ dir, cacheDir, nativeImage: fakeNativeImage, platform: 'win32', log: m => logs.push(m), spawn: () => child, runtimePath: '/x/onnxruntime-node' });
  assert.equal(colorizer.status().installed, true); assert.equal(colorizer.status().engine, null);
  const png = await colorizer.colorize(page(576, 814), { book: 'b1', page: '101.jpg' });
  assert.ok(png.toString().startsWith('PNG:576x814:'), 'a PNG of the page\'s size'); assert.equal(png[12 + 2], 200, 'B of the first pixel... the painting\'s R in BGRA at offset 2'); assert.equal(png[12], 50, 'the painting\'s B first');
  assert.equal(child.sent[0].kind, 'load'); assert.deepEqual(child.sent[0].providers, [['dml'], ['cpu']], 'Windows: the graphics card first');
  { const cpuOnly = colorizerModule.createColorizer({ dir, cacheDir, nativeImage: fakeNativeImage, platform: 'win32', spawn: () => fakeWorker({ engine: 'cpu' }), runtimePath: '/x/onnxruntime-node', useGpu: () => false }); assert.equal(cpuOnly.status().gpuWanted, false); assert.deepEqual((await cpuOnly.load()).engine, 'cpu'); } assert.equal(child.sent[0].modulePath, '/x/onnxruntime-node'); assert.equal(child.sent[1].kind, 'paint'); assert.equal(child.sent[1].rgb.length, 576 * 814 * 3);
  assert.equal(colorizer.status().engine, 'gpu'); assert.ok(logs.some(m => /graphics card/.test(m)));
  assert.ok(fs.existsSync(path.join(cacheDir, 'b1', '101.jpg.png')), 'kept under the book');
  const again = await colorizer.colorize(page(576, 814), { book: 'b1', page: '101.jpg' }); assert.deepEqual(again, png); assert.equal(child.sent.filter(m => m.kind === 'paint').length, 1, 'painted once');
  for (let i = 0; i < 12; i++) { await colorizer.colorize(page(32, 32), { book: 'b1', page: 'p' + i }); const file = path.join(cacheDir, 'b1', 'p' + i + '.png'); fs.utimesSync(file, new Date(1000000 + i * 1000), new Date(1000000 + i * 1000)); }
  await colorizer.colorize(page(32, 32), { book: 'b1', page: 'last' });
  const kept = await colorizer.kept('b1'); assert.equal(kept.length, 14, 'every page kept (ten at most before 1.8.85): ' + kept); assert.ok(kept.includes('p0') && kept.includes('last') && kept.includes('p11') && kept.includes('101.jpg'));
  await colorizer.colorize(page(32, 32), { book: 'b2', page: 'x' }); const size = await colorizer.cacheSize(); assert.equal(size.files, 15); assert.equal(size.books, 2); assert.ok(size.bytes > 15 * 12, 'measured: ' + JSON.stringify(size));
  await colorizer.forget(); assert.deepEqual(await colorizer.cacheSize(), { bytes: 0, files: 0, books: 0 }, 'all of it let go');
  assert.equal(child.sent.filter(m => m.kind === 'load').length, 1, 'the model loaded once');
  assert.equal(colorizerModule.safeName('Sisters/04.jpg'), 'Sisters_04.jpg'); assert.equal(colorizerModule.safeName(''), '_'); assert.equal(colorizerModule.safeName('pdf7'), 'pdf7');
  await colorizer.forget('b1'); assert.deepEqual(await colorizer.kept('b1'), []);
  // The files.
  const source = path.join(root, 'from', 'manga-colorizer.onnx'); fs.mkdirSync(path.dirname(source)); fs.writeFileSync(source, 'model2'); fs.writeFileSync(path.join(root, 'from', 'manga-denoiser.onnx'), 'den');
  let status = await colorizer.install(source); assert.equal(fs.readFileSync(path.join(dir, 'manga-colorizer.onnx'), 'utf8'), 'model2'); assert.equal(status.engine, null, 'the model is loaded afresh after a new file');
  status = await colorizer.install(path.join(root, 'from', 'manga-denoiser.onnx')); assert.equal(status.denoiser, true, 'a file named as a denoiser goes in as the denoiser');
  await assert.rejects(colorizer.install(path.join(root, 'from', 'notes.txt')), /\.onnx/);
  status = await colorizer.remove(); assert.equal(status.installed, false); assert.equal(status.denoiser, false);
  await assert.rejects(colorizer.colorize(page(32, 32), { book: 'b1', page: 'x' }), /not installed/);
  fs.rmSync(root, { recursive: true, force: true });
});

test('the models ship with the program: used from the program\'s folder when the person chose none, a chosen file standing in for them, the built-in taken up again when it is removed', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-colorizer-')), dir = path.join(root, 'chosen'), shipped = path.join(root, 'resources', 'models');
  fs.mkdirSync(shipped, { recursive: true }); fs.writeFileSync(path.join(shipped, 'manga-colorizer.onnx'), 'built-in'); fs.writeFileSync(path.join(shipped, 'manga-denoiser.onnx'), 'den');
  const child = fakeWorker(), colorizer = colorizerModule.createColorizer({ dir, cacheDir: path.join(root, 'c'), builtinDirs: [path.join(root, 'nowhere'), shipped], nativeImage: fakeNativeImage, platform: 'win32', spawn: () => child, runtimePath: 'x' });
  let status = colorizer.status(); assert.equal(status.installed, true); assert.equal(status.builtin, true); assert.equal(status.modelPath, path.join(shipped, 'manga-colorizer.onnx')); assert.equal(status.denoiser, true);
  await colorizer.colorize(page(32, 32), { book: 'b', page: 'p' }); assert.equal(child.sent[0].modelPath, path.join(shipped, 'manga-colorizer.onnx')); assert.equal(child.sent[0].denoiserPath, path.join(shipped, 'manga-denoiser.onnx'));
  const mine = path.join(root, 'mine.onnx'); fs.writeFileSync(mine, 'chosen');
  status = await colorizer.install(mine); assert.equal(status.builtin, false); assert.equal(status.modelPath, path.join(dir, 'manga-colorizer.onnx')); assert.equal(status.denoiser, true, 'the shipped denoiser still serves');
  status = await colorizer.remove(); assert.equal(status.builtin, true); assert.equal(status.installed, true, 'the shipped model again');
  fs.rmSync(root, { recursive: true, force: true });
});

test('without the model, or with a worker that cannot load it, the painting fails plainly; the worker is told to go after the work', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-colorizer-')), dir = path.join(root, 'models');
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'manga-colorizer.onnx'), 'model');
  const child = fakeWorker({ fail: true }), colorizer = colorizerModule.createColorizer({ dir, cacheDir: path.join(root, 'c'), nativeImage: fakeNativeImage, platform: 'linux', spawn: () => child });
  await assert.rejects(colorizer.colorize(page(32, 32), { book: 'b', page: 'p' }), /no model/); assert.equal(colorizer.status().error, 'no model'); assert.deepEqual(child.sent[0].providers, [['cpu']], 'not Windows: the processor');
  colorizer.stop(); assert.equal(child.sent[child.sent.length - 1].kind, 'exit');
  assert.equal(colorizerModule.unpacked('C:\\Leaf\\resources\\app.asar\\src\\main\\colorizer-worker.cjs'), 'C:\\Leaf\\resources\\app.asar.unpacked\\src\\main\\colorizer-worker.cjs'); assert.equal(colorizerModule.unpacked('/x/src/main/w.cjs'), '/x/src/main/w.cjs');
  fs.rmSync(root, { recursive: true, force: true });
});

test('the paintbrush\'s choice between a copy and the host: the side that chose last; a side that never chose has nothing to say', () => {
  assert.equal(copySync.colorizeAction({}, {}), null); assert.equal(copySync.colorizeAction({ colorize: false, colorizeAt: 5 }, {}), 'push'); assert.equal(copySync.colorizeAction({}, { colorize: false, colorizeAt: 5 }), 'pull');
  assert.equal(copySync.colorizeAction({ colorize: false, colorizeAt: 5 }, { colorize: false, colorizeAt: 9 }), null, 'the same choice');
  assert.equal(copySync.colorizeAction({ colorize: true, colorizeAt: 9 }, { colorize: false, colorizeAt: 5 }), 'push'); assert.equal(copySync.colorizeAction({ colorize: true, colorizeAt: 5 }, { colorize: false, colorizeAt: 9 }), 'pull'); assert.equal(copySync.colorizeAction({ colorize: true, colorizeAt: 5 }, { colorize: false, colorizeAt: 5 }), 'push');
});

test('wired: the book is looked at when it opens, coloured around the page on screen, shown coloured, the paintbrush left of "Show contents", the choice kept with the book for the profile and the host, the model chosen in Settings', () => {
  const reader = read('../src/renderer/reader.js'), main = read('../src/main/main.cjs'), html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), profiles = read('../src/main/profiles.cjs'), css = read('../src/renderer/style.css'), pkg = JSON.parse(read('../package.json')), worker = read('../src/renderer/colorize-worker.js');
  assert.ok(reader.includes("import { middlePages, bookIsMonochrome, colorWindow, keepBoxes, workingSize } from './colorize.js';"));
  assert.ok(reader.includes("window.addEventListener('resize',resizeComicPanel);renderComicSpread();void detectMonochromeBook(readerGeneration);") && reader.includes("if(generation===readerGeneration&&!pdfContinuous){void detectMonochromeBook(generation);void detectPuzzleBook(generation);}"), 'looked at when a comic or a PDF opens');
  assert.ok(reader.includes("for(const number of middlePages(total)){try{const blob=await pageBlobForColor(number,320);") && reader.includes("colorState.mono=bookIsMonochrome(verdicts);syncColorButton();"), 'the middle four pages, the two-of-four rule');
  assert.ok(reader.includes("if(key&&verdicts.some(v=>typeof v==='boolean'))keepFinding(key,{version:MONO_VERSION,pages:total,verdicts});"), 'the verdict kept with the book (and told to the program, 1.8.84)');
  assert.ok(reader.includes("function colorEnabled(){return !headless&&colorState.mono===true&&colorWanted();}"), 'on when wanted: the book\'s own choice, else the library\'s (never in the hidden worker window)');
  assert.ok(reader.includes("function comicPageUrl(index){return colorEnabled()&&colorState.urls.get(index)||comicUrls[index];}") && reader.includes("image.className='comic-page';image.src=comicPageUrl(page-1);") && reader.includes("image.className='comic-panel-image';image.src=comicPageUrl(pageIndex);"), 'the coloured page shown in the page\'s place');
  assert.ok(reader.includes("wanted=colorWindow(comicShownIndexes(),comicPages.length);") && reader.includes("const comicShownIndexes=()=>isAnimation()?[comicIndex]:pageGroup(comicPages.length,comicIndex+1).map(number=>number-1);") && reader.includes("prefetchComicPages(comicIndex);void ensureColorWindow();}"), 'the pages on screen, then two on, two back... eight each way (1.8.85)');
  assert.ok(reader.includes("function pdfColorPages(){if(!pdfDoc)return[];const shown=isAnimation()||pdfContinuous?[pdfPage]:pageGroup(pdfDoc.numPages,pdfPage);return colorWindow(shown.map(number=>number-1),pdfDoc.numPages).map(index=>index+1);}") && reader.includes("const within=pdfColorPages().includes(page.pageNumber),ready=!background||colorState.pdfPainted.has(page.pageNumber);") && reader.includes("async function ensurePdfColorWindow(){") && reader.includes("schedulePdfPrefetch(target,total,slotWidth,maxHeight,fitMode,generation);void ensurePdfColorWindow();") && reader.includes("const painted=await paintPage(blob,'pdf'+number,generation);if(painted)colorState.pdfPainted.add(number);"), 'a PDF the same way: the paintings made ahead in that order');
  assert.ok(html.includes('id="cache-charts"') && !html.includes('id="delete-colorized"') && /id="open-reader-log">Open reader log<\/button><\/div><\/section><section class="settings-panel settings-application-panel"/.test(html) && fs.readFileSync(new URL('../src/renderer/cache-chart.js', import.meta.url), 'utf8').includes("key: 'colorized', name: 'Delete the cache for all colorized books'") && fs.readFileSync(new URL('../src/renderer/cache-chart.js', import.meta.url), 'utf8').includes('Every page the colorization paints is kept on this computer'), 'the coloured pages: a section of the chart in the Library tab (1.9.21)');
  assert.ok(src.includes("request('/api/caches?reader=0')") && src.includes("request('/api/caches/'+encodeURIComponent(kind)+'?reader=0',{method:'DELETE'})") && main.includes("web.get('/api/colorizer/cache', async (req, res) => {") && main.includes("if (req.query.book === undefined) { await downloaded.clearKind('colorized'); await downloaded.clearKind('coloured'); }"), 'how much the coloured pages take, and all of them let go, the host\'s paintings with them');
  assert.ok(reader.includes("const {result:look}=await colorJob({kind:'mono',blob});if(generation!==readerGeneration)return null;if(!look.mono){colorState.urls.set(index,null);return null;}"), 'a page in colour already is left as it is');
  assert.ok(reader.includes("const keep=await colorKeepBoxes(index);") && reader.includes("if(!record?.balloons?.length)return null;const boxes=keepBoxes(record);return boxes.length?{width:record.width,height:record.height,boxes}:null;}") && !reader.includes("lettering:analysis?.lettering"), 'the balloons stay black and white — the read balloons, never the detector\'s pockets of lettering (1.8.83)');
  assert.ok(reader.includes("comicBalloonReady.set(index,record);recolorComicPage(index,record);") && reader.includes("colorState.withBalloons.has(index)||!record?.balloons?.some(balloon=>balloon?.shape))return;colorizeComicPage(index,readerGeneration,true)"), 'a page coloured before its balloons were read is coloured again with them');
  assert.ok(reader.includes("const keep=await pdfColorKeepBoxes(number);if(generation!==readerGeneration)return null;") && reader.includes("pdfBalloonReady.set(number,record);"), 'a PDF page the same way');
  assert.ok(reader.includes("if(result.mono){const painted=await paintPage(blob,'cover',generation);") && reader.includes("colorJob({kind:'apply',blob,color:painted,keep,cover,strength:0.5})"), 'the cover\'s colours — the model\'s guess of them when the cover is black and white');
  assert.ok(reader.includes("const response=await fetch('/api/book/'+encodeURIComponent(currentBook.id)+'/colorize-page?page='+encodeURIComponent(pageKey)+(headless?'&bg=1':''),{method:'POST',headers:{'Content-Type':'image/jpeg'},body:scaled});"), 'painted by the main process');
  assert.ok(reader.includes("if(colorEnabled()&&within&&ready){try{const coloured=await colorizePdfCanvas(canvas,page.pageNumber,generation);if(coloured){coloured.leafColored=true;return coloured;}}") && reader.includes("ready=!background||colorState.pdfPainted.has(page.pageNumber);") && reader.includes("if(entry&&colorEnabled()&&entry.bitmap&&!entry.bitmap.leafColored){entry.bitmap.close();pdfPageBitmaps.delete(key);entry=null;}") && reader.includes("const coloured=await colorizePdfCanvas(canvas,number,generation,{blob:true});if(coloured)shown=coloured;"), 'a PDF page too (within two pages of the one on screen; one drawn ahead beyond that is drawn again when it comes within reach), and in an Animation Mode');
  assert.ok(reader.includes("fetch('/api/book/'+currentBook.id+'/colorize',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({colorize:on,at:currentBook.colorizeAt})})") && reader.includes("$('reader-colorize').onclick=toggleColorize;"), 'the paintbrush');
  assert.ok(html.includes('<button class="reader-button reader-colorize" id="reader-colorize" type="button" title="Colorization" aria-label="Colorization" aria-pressed="false" hidden><svg') && /reader-colorize[^]*?<\/button><button class="reader-button" id="reader-toc-toggle"/.test(html), 'directly left of "Show contents", a brush');
  assert.ok(css.includes('.reader-colorize.is-on{background:#2a9d9d33;border-color:#2a9d9d}'));
  assert.ok(main.includes("web.put('/api/book/:id/colorize', (req, res) => {") && main.includes("['put', '/api/book/:id/colorize'],") && main.includes("const paint = copySync.colorizeAction(mine, host);"), 'kept with the book, sent to the host, synced with a copy');
  assert.ok(profiles.includes("'favorite', 'favoriteAt', 'colorize', 'colorizeAt'];") && main.includes("'firstPage', 'colorize', 'colorizeAt'];"), 'a field of the profile');
  assert.ok(main.includes("const colorizer = createColorizer({ dir: path.join(app.getPath('userData'), 'models'), cacheDir: path.join(app.getPath('userData'), 'colorized'), builtinDirs: [path.join(process.resourcesPath || '', 'models'), path.join(app.getAppPath(), 'models')], nativeImage,") && pkg.build.extraResources.some(entry => entry.from === 'models' && entry.to === 'models') && main.includes("web.post('/api/book/:id/colorize-page', express.raw({ type: () => true, limit: '40mb' }), async (req, res) => {") && main.includes("web.get('/api/colorizer/status',") && main.includes("web.post('/api/colorizer/choose',"), 'the main process paints and keeps');
  assert.ok(html.includes('id="settings-colorizer"') && html.includes('id="colorizer-choose">Choose model file…</button>') && html.includes('data-help="help-settings-colorizer"') && src.includes("async function refreshColorizerStatus(){") && src.includes("$('colorizer-choose').onclick=chooseColorizerModel;"), 'Settings > Application: the model file');
  assert.ok(src.includes("window.addEventListener('leaf-colorize',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);});"));
  assert.ok(pkg.dependencies['onnxruntime-node'] === '1.30.0' && pkg.build.asarUnpack.includes('src/main/colorizer-worker.cjs') && pkg.build.asarUnpack.includes('node_modules/onnxruntime-node/**') && pkg.build.asarUnpack.includes('node_modules/onnxruntime-common/**') && pkg.build.files.includes('!node_modules/onnxruntime-node/bin/napi-v6/linux/**'), 'ONNX Runtime ships unpacked, Windows x64 only');
  assert.ok(worker.includes("import { monoStats, coverStats, matchPalette, applyColor, scaleKeep } from './colorize.js';") && worker.includes("balloons = keep?.boxes ? scaleKeep(keep.boxes, keep.width, keep.height, page.w, page.h) : Array.isArray(keep) ? keep : [];") && worker.includes("convertToBlob({ type: type || 'image/webp', quality: quality ?? 0.9 })"), 'the pixel work in a worker');
});
