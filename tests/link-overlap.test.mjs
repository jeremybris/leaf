// Run with: node --test
// One rectangle per contents entry (1.8.33): on a contents page whose PDF carries links of its own, an entry Leaf found over the same text is not laid
// on top of the publisher's link (the two lit up one over the other, in two colours and two sizes, under the pointer); the publisher's link stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boxOf, coveredBy } from '../src/renderer/link-overlap.js';

test('a rectangle given in either order becomes a box', () => {
  assert.deepEqual(boxOf([10, 20, 30, 40]), { left: 10, top: 20, right: 30, bottom: 40 });
  assert.deepEqual(boxOf([30, 40, 10, 20]), { left: 10, top: 20, right: 30, bottom: 40 }, 'a PDF rectangle converted to the viewport comes with its corners swapped');
});

test('Natural Wonders of the World: DK\'s link box over INTRODUCTION (142 x 51 at 369, 309) covers Leaf\'s (135 x 50 at 375, 307), so Leaf\'s entry is left out', () => {
  const dk = [boxOf([369, 309, 511, 360]), boxOf([369, 370, 504, 387]), boxOf([514, 313, 648, 377])];
  assert.equal(coveredBy(boxOf([375, 307, 510, 357]), dk), true, 'the chapter title');
  assert.equal(coveredBy(boxOf([381, 371, 500, 386]), dk), true, 'a section under it');
  assert.equal(coveredBy(boxOf([520, 320, 640, 370]), dk), true, 'the next column');
});

test('an entry is kept where the PDF has no link over it, or only a sliver of one', () => {
  const links = [boxOf([369, 309, 511, 360])];
  assert.equal(coveredBy(boxOf([369, 400, 511, 420]), links), false, 'below the link');
  assert.equal(coveredBy(boxOf([505, 350, 640, 400]), links), false, 'a corner in common: 6 x 10 of 135 x 50 is not half');
  assert.equal(coveredBy(boxOf([369, 309, 511, 360]), []), false, 'a PDF with no links of its own');
  assert.equal(coveredBy(boxOf([369, 309, 511, 360]), [null, undefined]), false);
  assert.equal(coveredBy(null, links), false);
});

test('the share: half of the entry under one link counts, two links each under a third do not; an entry of no area counts when it lies inside', () => {
  const entry = boxOf([0, 0, 100, 10]);
  assert.equal(coveredBy(entry, [boxOf([50, 0, 100, 10])]), true, 'exactly half');
  assert.equal(coveredBy(entry, [boxOf([51, 0, 100, 10])]), false, 'a hair under half');
  assert.equal(coveredBy(entry, [boxOf([0, 0, 33, 10]), boxOf([33, 0, 66, 10])]), false, 'two links each covering a third: neither alone covers half');
  assert.equal(coveredBy(entry, [boxOf([0, 0, 100, 10])], 1), true, 'a share of all of it');
  assert.equal(coveredBy(entry, [boxOf([1, 0, 100, 10])], 1), false);
  assert.equal(coveredBy(boxOf([5, 5, 5, 5]), [boxOf([0, 0, 10, 10])]), true, 'a point inside');
  assert.equal(coveredBy(boxOf([50, 5, 50, 5]), [boxOf([0, 0, 10, 10])]), false, 'a point outside');
});

test('wired: the reader keeps the boxes of the PDF\'s own links as it lays them and skips a contents entry that lies under one; the publisher\'s links are laid first, so they are the ones that stand', () => {
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.ok(reader.includes("import { boxOf, coveredBy } from './link-overlap.js';"));
  const laid = reader.indexOf('const laid=[];'), publisher = reader.indexOf("link.className='pdf-link';"), pushed = reader.indexOf('layer.appendChild(link);laid.push(boxOf(rect));}'), skipped = reader.indexOf('if(coveredBy(boxOf(rect),laid))continue;const link=document.createElement(\'a\');link.className=\'pdf-link pdf-link-index\';');
  assert.ok(laid > 0 && publisher > laid && pushed > publisher && skipped > pushed, 'in that order, inside addPdfPageOverlays');
  assert.ok(skipped < reader.indexOf('async function showPdfPage('), 'before the next function');
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.pdf-link:hover{background:#4d80ff22;outline:1px solid #4d80ff66}') && css.includes('.pdf-link-index:hover{background:#ffd35a2e;outline:1px solid #ffd35a99}'), 'the two colours stay: a link of the PDF\'s own is blue, an entry of Leaf\'s own is yellow');
});
