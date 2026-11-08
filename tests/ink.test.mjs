// Run with: node --test
// Pen markings: stroke geometry, and writing strokes into a copy of a PDF through pdf.js (the copy must open again with the ink annotations in it).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { distanceToSegment, strokeTouches, hexToRgb, inkAnnotations, countStrokes, farEnough } from '../src/renderer/ink.js';

const stroke = (points, color = '#e03131', width = 3) => ({ color, width, points });

test('distance from a point to a segment', () => {
  assert.equal(distanceToSegment(5, 3, 0, 0, 10, 0), 3);
  assert.equal(distanceToSegment(-4, 3, 0, 0, 10, 0), 5);      // beyond the end: distance to the end point
  assert.equal(distanceToSegment(3, 4, 0, 0, 0, 0), 5);        // a zero-length segment
});

test('the eraser touches a stroke within its radius plus half the line width', () => {
  const line = stroke([[0, 0], [100, 0]], '#000', 4);
  assert.equal(strokeTouches(line, 50, 5, 3), true);           // 5 <= 3 + 2
  assert.equal(strokeTouches(line, 50, 5.5, 3), false);
  assert.equal(strokeTouches(line, 120, 0, 3), false);
  const dot = stroke([[10, 10]], '#000', 4);
  assert.equal(strokeTouches(dot, 12, 10, 1), true);
  assert.equal(strokeTouches(dot, 20, 10, 1), false);
  assert.equal(strokeTouches({ width: 2, points: [] }, 0, 0, 5), false);
});

test('points closer than half a point are not kept', () => {
  assert.equal(farEnough([0, 0], [0.2, 0.2]), false);
  assert.equal(farEnough([0, 0], [1, 0]), true);
});

test('colours are read from hex', () => {
  assert.deepEqual(hexToRgb('#e03131'), [224, 49, 49]);
  assert.deepEqual(hexToRgb('1c7ed6'), [28, 126, 214]);
  assert.deepEqual(hexToRgb('nonsense'), [27, 27, 27]);
});

test('strokes become one ink annotation per page and pen', () => {
  const pages = new Map([[3, [stroke([[100, 500], [150, 540], [200, 500]]), stroke([[100, 400], [300, 400]]), stroke([[50, 50], [60, 60]], '#1c7ed6', 6)]], [7, [stroke([[10, 10]])]], [9, []]]);
  assert.equal(countStrokes(pages), 4);
  const entries = inkAnnotations(pages);
  assert.equal(entries.length, 3);                              // page 3 red, page 3 blue, page 7 red (page 9 is empty)
  assert.ok(entries.every(e => e.key.startsWith('pdfjs_internal_editor_')));
  const red3 = entries.find(e => e.value.pageIndex === 2 && e.value.thickness === 3).value;
  assert.equal(red3.annotationType, 15);
  assert.deepEqual(red3.color, [224, 49, 49]);
  assert.equal(red3.paths.points.length, 2);
  assert.deepEqual(red3.paths.points[1], [100, 400, 300, 400]);
  assert.ok(Number.isNaN(red3.paths.lines[0][0]) && red3.paths.lines[0][4] === 100 && red3.paths.lines[0][5] === 500);
  assert.deepEqual(red3.rect, [100 - 4, 400 - 4, 300 + 4, 540 + 4]);
  const dot = entries.find(e => e.value.pageIndex === 6).value;
  assert.deepEqual(dot.paths.points[0], [10, 10, 10, 10]);      // a dot is drawn as a line of one point twice
  assert.deepEqual(inkAnnotations(new Map()), []);
  assert.deepEqual(inkAnnotations(undefined), []);
});

// ---- pdf.js writes the strokes into a copy of a PDF that opens again with them ----
function tinyPdf(pages = 4) {
  const objs = [], add = body => objs.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => (3 + i) + ' 0 R').join(' ')}] /Count ${pages} >>`);
  for (let i = 0; i < pages; i++) add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>');
  let out = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

test('pdf.js saves the pen markings into a copy that opens again, the original bytes untouched', async () => {
  const root = path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  let pdfjs; try { pdfjs = await import(pathToFileURL(path.join(root, 'pdf.mjs')).href); } catch { return; }   // (the test needs the installed pdf.js)
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'pdf.worker.mjs')).href;
  const original = tinyPdf(), doc = await pdfjs.getDocument({ data: original.slice(), verbosity: 0, isEvalSupported: false }).promise;
  const pages = new Map([[2, [stroke([[100, 500], [150, 540], [200, 500], [250, 540]]), stroke([[100, 400], [300, 400]], '#1c7ed6', 6)]], [4, [stroke([[72, 72]])]]]);
  const entries = inkAnnotations(pages);
  for (const { key, value } of entries) doc.annotationStorage.setValue(key, value);
  const saved = await doc.saveDocument();
  for (const { key } of entries) doc.annotationStorage.remove(key);
  assert.equal(doc.annotationStorage.size, 0);
  assert.ok(saved.length > original.length);
  assert.deepEqual(Array.from(saved.slice(0, original.length)), Array.from(original), 'the original bytes come first, unchanged (an incremental update)');
  const again = await pdfjs.getDocument({ data: new Uint8Array(saved), verbosity: 0, isEvalSupported: false }).promise;
  const ink = async n => (await (await again.getPage(n)).getAnnotations()).filter(a => a.subtype === 'Ink');
  const two = await ink(2), four = await ink(4);
  assert.equal(two.length, 2);
  assert.deepEqual(two.map(a => a.inkLists.length).sort(), [1, 1]);
  assert.deepEqual(two.map(a => a.borderStyle.width).sort((a, b) => a - b), [3, 6]);
  assert.equal(four.length, 1);
  assert.equal((await ink(1)).length + (await ink(3)).length, 0);
  const red = two.find(a => a.borderStyle.width === 3);
  assert.deepEqual(Array.from(red.inkLists[0]).slice(0, 4), [100, 500, 150, 540]);
});
