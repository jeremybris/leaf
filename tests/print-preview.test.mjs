// Run with: node --test
// The preview of the printed sheet in the Print menu: its layout rules (print-pages.js), that they are the rules of the printed document (printing.cjs), and how the dialog is built (markup, styles, wiring).
// What the preview does inside the dialog (pictures, arrows, orientation, stale answers, cleanup) is tested with the real dialog code in tests/print-dialog.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PRINT_MARGIN_INCHES, CSS_PIXELS_PER_INCH, PREVIEW_LONG_SIDE, PRINT_LONG_SIDE, paperForLocale, sheetGeometry, pictureOnSheet } from '../src/renderer/print-pages.js';

const require = createRequire(import.meta.url);
const { buildHtml } = require('../src/main/printing.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), reader = read('../src/renderer/reader.js'), readme = read('../docs/DETAILS.md');
const near = (actual, expected, label, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, (label || '') + ': ' + actual + ' is not ' + expected);

// ---------------------------------------------------------------------------------------------------- the paper
test('the paper of the preview is the usual one where the computer is: Letter in the Americas and the Philippines, A4 elsewhere (and for a locale that says nothing)', () => {
  for (const locale of ['en-US', 'en_US', 'es-MX', 'fr-CA', 'en-CA', 'es-CL', 'es-CO', 'en-PH', 'es-419-MX', 'EN-us']) assert.equal(paperForLocale(locale), 'letter', locale);
  for (const locale of ['en-GB', 'de-DE', 'fr-FR', 'ja-JP', 'zh-Hans-CN', 'pt-BR', 'es-ES', 'en-AU', 'it-IT', 'sv-SE', 'ru-RU', 'xx', '', undefined, null, 42]) assert.equal(paperForLocale(locale), 'a4', String(locale));
  assert.equal(paperForLocale('en'), 'letter', 'plain English: the region is not known; Letter, as most English-speaking computers are set');
});

test('the sheet in inches: Letter 8.5 x 11 and A4 210 x 297 mm, turned for landscape, with the quarter-inch margin; an unknown paper is Letter', () => {
  const portrait = sheetGeometry('portrait', 'letter'), landscape = sheetGeometry('landscape', 'letter');
  assert.deepEqual(portrait, { paper: 'Letter', widthIn: 8.5, heightIn: 11, marginIn: 0.25 }); assert.deepEqual(landscape, { paper: 'Letter', widthIn: 11, heightIn: 8.5, marginIn: 0.25 });
  const a4 = sheetGeometry('portrait', 'a4'); assert.equal(a4.paper, 'A4'); near(a4.widthIn * 25.4, 210, 'A4 width in mm'); near(a4.heightIn * 25.4, 297, 'A4 height in mm'); near(sheetGeometry('landscape', 'a4').widthIn * 25.4, 297, 'A4 landscape');
  assert.deepEqual(sheetGeometry('portrait', 'nonsense'), portrait); assert.deepEqual(sheetGeometry('sideways', 'letter'), portrait, 'anything but landscape is portrait'); assert.deepEqual(sheetGeometry(), portrait);
  assert.equal(PRINT_MARGIN_INCHES, 0.25); assert.equal(CSS_PIXELS_PER_INCH, 96);
});

// ---------------------------------------------------------------------------------------------------- where the picture lies
test('a page picture (the printed ones are PRINT_LONG_SIDE = 2200 px long) is fitted inside the margins with its own proportions, in the middle: the area of a Letter sheet is 8 x 10.5 inches', () => {
  const sheet = sheetGeometry('portrait', 'letter'), at = pictureOnSheet(sheet, 1700, 2200);   // a Letter PDF page at 2200 px
  const naturalW = 1700 / 96, naturalH = 2200 / 96, scale = Math.min(8 / naturalW, 10.5 / naturalH);
  near(at.widthIn, naturalW * scale, 'width'); near(at.heightIn, naturalH * scale, 'height'); near(at.widthIn / at.heightIn, 1700 / 2200, 'its own proportions');
  assert.ok(at.widthIn <= 8 + 1e-9 && at.heightIn <= 10.5 + 1e-9, 'inside the margins'); assert.ok(at.leftIn >= 0.25 - 1e-9 && at.topIn >= 0.25 - 1e-9 && at.leftIn + at.widthIn <= 8.25 + 1e-9 && at.topIn + at.heightIn <= 10.75 + 1e-9);
  near(at.leftIn, (8.5 - at.widthIn) / 2, 'centred across'); near(at.topIn, (11 - at.heightIn) / 2, 'centred down');
  near(at.left, at.leftIn / 8.5 * 100, 'left %'); near(at.top, at.topIn / 11 * 100, 'top %'); near(at.width, at.widthIn / 8.5 * 100, 'width %'); near(at.height, at.heightIn / 11 * 100, 'height %');
  near(at.left * 2 + at.width, 100, 'symmetric across'); near(at.top * 2 + at.height, 100, 'symmetric down');
});

test('a picture that is small is NOT enlarged (a CSS pixel is 1/96 inch): 600 x 900 px is 6.25 x 9.375 inches in the middle of the sheet, not filling it', () => {
  const sheet = sheetGeometry('portrait', 'letter'), at = pictureOnSheet(sheet, 600, 900);
  near(at.widthIn, 600 / 96, 'its own width'); near(at.heightIn, 900 / 96, 'its own height'); near(at.leftIn, (8.5 - 6.25) / 2, 'left'); near(at.topIn, (11 - 9.375) / 2, 'top'); near(at.width, 6.25 / 8.5 * 100, 'width %');
  const tiny = pictureOnSheet(sheet, 96, 96); near(tiny.widthIn, 1, 'a 96 px square is one inch'); near(tiny.heightIn, 1);
  const exact = pictureOnSheet(sheet, 8 * 96, 10.5 * 96); near(exact.widthIn, 8); near(exact.heightIn, 10.5); near(exact.leftIn, 0.25); near(exact.topIn, 0.25, 'a picture that is exactly the size of the area fills it');
});

test('landscape turns the sheet: the same page picture is smaller on it (the sheet is lower), a wide picture fills it', () => {
  const portrait = pictureOnSheet(sheetGeometry('portrait', 'letter'), 1700, 2200), landscape = pictureOnSheet(sheetGeometry('landscape', 'letter'), 1700, 2200);
  near(landscape.heightIn, 8, 'a tall page on a landscape sheet is as tall as the area'); near(landscape.widthIn, 8 * 1700 / 2200, 'and its width follows'); assert.ok(landscape.widthIn < portrait.widthIn);
  const wide = pictureOnSheet(sheetGeometry('landscape', 'letter'), 3300, 2269); near(wide.widthIn, 10.5, 'a wide picture fills the width of the area'); assert.ok(wide.heightIn <= 8 + 1e-9);
  const a4 = pictureOnSheet(sheetGeometry('portrait', 'a4'), 1700, 2200); near(a4.widthIn, a4.heightIn * 1700 / 2200, 'A4: the same rules'); assert.ok(a4.leftIn >= 0.25 - 1e-9);
});

test('odd sizes do not break it: nothing, zero, negative or not a number count as one pixel; a very wide strip is as wide as the area; the area is never negative', () => {
  const sheet = sheetGeometry('portrait', 'letter');
  for (const size of [[0, 0], [NaN, NaN], [undefined, undefined], [-5, -5], ['x', null]]) { const at = pictureOnSheet(sheet, size[0], size[1]); assert.ok(Number.isFinite(at.widthIn) && at.widthIn > 0 && at.heightIn > 0, JSON.stringify(size)); near(at.widthIn, 1 / 96, JSON.stringify(size)); }
  const strip = pictureOnSheet(sheet, 20000, 100); near(strip.widthIn, 8, 'a strip fills the width of the area'); near(strip.widthIn / strip.heightIn, 200);
  const squeezed = pictureOnSheet({ widthIn: 0.4, heightIn: 0.4, marginIn: 0.25 }, 500, 500); assert.ok(Number.isFinite(squeezed.widthIn) && squeezed.widthIn > 0, 'a sheet with no room inside its margins still gives a number');
});

// ---------------------------------------------------------------------------------------------------- the same rules as the printed document
test('PARITY: the printed document (printing.cjs) lays a picture out by the rules the preview is built on: a quarter-inch margin on every side, the picture in the middle, contained and never cut, no enlarging', () => {
  const printed = buildHtml(['page-001.jpg'], false);
  assert.match(printed, new RegExp('\\.sheet\\{box-sizing:border-box;width:100vw;height:100vh;padding:\\.25in;display:flex;align-items:center;justify-content:center;overflow:hidden;'), 'a sheet as big as the page, with the margin as padding, the picture in the middle');
  assert.match(printed, /\.sheet img\{display:block;max-width:100%;max-height:100%;object-fit:contain\}/, 'the picture at its own size, never larger than the area inside the margin, with its proportions kept (no width or height of its own: that is what "not enlarged" is)');
  const margin = /padding:(\.?\d*\.?\d+)in/.exec(printed); assert.ok(margin, 'the margin is in inches'); near(Number(margin[1]), PRINT_MARGIN_INCHES, 'the margin the preview uses is the printed one');
  assert.doesNotMatch(printed, /\.sheet img\{[^}]*(?:(?<![-\w])width:\s*\d|(?<![-\w])height:\s*\d|min-width|min-height|transform|zoom|scale)/, 'nothing in the picture\'s rule can enlarge it (no width or height of its own, no minimum, no scaling)');
  assert.match(buildHtml(['a.jpg'], true), /@page\{size:landscape;margin:0\}/); assert.match(buildHtml(['a.jpg'], false), /@page\{size:portrait;margin:0\}/, 'the direction is the only thing @page says: the paper is the printer\'s own');
  assert.ok(PRINT_LONG_SIDE === 2200 && PREVIEW_LONG_SIDE < PRINT_LONG_SIDE, 'the preview is drawn smaller than the print, and placed by the size of the print');
});

// ---------------------------------------------------------------------------------------------------- the dialog's markup, styles and wiring
test('the markup: the controls and the preview side by side in one layout, the preview (sheet with its picture and a message, the arrows with their words, the paper note) before the buttons, nothing that was there is gone', () => {
  const dialog = html.slice(html.indexOf('id="print-backdrop"'), html.indexOf('id="controls-backdrop"'));
  const order = ['id="print-x"', 'id="print-heading"', 'class="print-layout"', 'class="print-form"', 'id="print-printer"', 'id="print-portrait"', 'id="print-landscape"', 'id="print-pages"', 'id="print-hint"', 'id="print-error"', 'id="print-progress"', 'class="print-preview"', 'id="print-sheet"', 'id="print-preview-img"', 'id="print-preview-empty"', 'id="print-preview-prev"', 'id="print-preview-caption"', 'id="print-preview-next"', 'id="print-preview-note"', 'class="dialog-actions"', 'id="print-cancel"', 'id="print-go"'];
  let at = -1; for (const piece of order) { const found = dialog.indexOf(piece); assert.ok(found > at, piece + ' is there, after the one before'); at = found; }
  assert.match(dialog, /<img id="print-preview-img" alt="" hidden>/, 'no picture until there is one'); assert.match(dialog, /<button class="btn secondary print-step" id="print-preview-prev" type="button" aria-label="Previous Page in the Preview" hidden>←<\/button>/); assert.match(dialog, /<button class="btn secondary print-step" id="print-preview-next" type="button" aria-label="Next Page in the Preview" hidden>→<\/button>/);
  assert.match(dialog, /<span class="print-preview-caption" id="print-preview-caption" role="status" aria-live="polite"><\/span>/, 'the page the preview shows is announced when it changes'); assert.match(dialog, /<p class="print-preview-empty" id="print-preview-empty">Preparing the preview…<\/p>/);
  assert.match(dialog, /<\/p><\/div><div class="print-preview">/, 'the controls close before the preview opens'); assert.match(dialog, /<\/p><\/div><\/div><div class="dialog-actions">/, 'the preview and the layout close before the buttons');
});

test('the styles: a wider menu, controls left and sheet right (stacked in a narrow window), a white sheet sized from the paper in the chosen orientation, the picture placed in percentages, and hidden things really hidden', () => {
  assert.ok(css.includes('.print-backdrop{z-index:13}.print-dialog{width:min(800px,100%)}'));
  assert.ok(css.includes('.print-layout{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 28px;align-items:start}'));
  assert.ok(css.includes('.print-sheet{--sheet-w:8.5;--sheet-h:11;position:relative;flex:none;box-sizing:border-box;width:calc(var(--box) * min(1, var(--sheet-w) / var(--sheet-h)));height:calc(var(--box) * min(1, var(--sheet-h) / var(--sheet-w)));background:#e4e8ea;'), 'the long side of the sheet is --box whatever the paper and the direction; the sheet is a light grey so that a white page can be seen lying on it');
  assert.ok(css.includes('.print-preview{--box:min(42vh,330px);'), 'and --box follows the height of the window'); assert.ok(css.includes('.print-sheet img{position:absolute;display:block;max-width:none;box-shadow:0 1px 5px #00000040;'), 'the picture is placed by the script, in percentages of the sheet, with a soft shadow so that its edge shows on the sheet');
  assert.ok(css.includes('.print-sheet img[hidden]{display:none}') && css.includes('.print-preview-empty[hidden]{display:none}') && css.includes('.print-step[hidden]{display:none}'), 'a hidden picture, message or arrow is hidden even though their rules set display');
  assert.ok(css.includes('@media(max-width:700px){.print-layout{grid-template-columns:minmax(0,1fr)}'), 'in a narrow window the preview goes under the controls'); assert.ok(css.includes('.print-sheet.loading img{opacity:.35}'));
});

test('the wiring in the reader: the Pages box, the orientation and the arrows drive the preview; the preview shares the page rendering with the print; the menu cleans up; nothing extra goes to the printer', () => {
  assert.ok(reader.includes("import { parsePageRanges, formatPageList, orientationFor, printSize, PRINT_LONG_SIDE, MAX_PRINT_PAGES, PREVIEW_LONG_SIDE, paperForLocale, sheetGeometry, pictureOnSheet } from './print-pages.js';"));
  assert.ok(reader.includes("$('print-pages').addEventListener('input',()=>{printError('');schedulePrintPreview();});"), 'typing waits a moment, then redraws');
  assert.ok(reader.includes("$('print-portrait').addEventListener('change',previewSheetUpdate);$('print-landscape').addEventListener('change',previewSheetUpdate);"), 'the orientation reshapes the sheet at once');
  assert.ok(reader.includes("$('print-preview-prev').onclick=()=>stepPrintPreview(-1);$('print-preview-next').onclick=()=>stepPrintPreview(1);"));
  assert.ok(reader.includes('async function renderForPrint(target,number,job,previewLong=0){'), 'one function draws a page for the print and for the preview'); assert.ok(reader.includes('const made=await renderForPrint(state.target,number,null,PREVIEW_LONG_SIDE)'));
  assert.ok(reader.includes('{const picture=await renderForPrint(target,parsed.pages[index],job);pages.push({type:picture.type,data:picture.data});}'), 'what goes to the printer is the picture, as before, and nothing else');
  assert.ok(reader.includes("if(busy)$('print-preview-prev').disabled=$('print-preview-next').disabled=true;else if(printState)previewNavUpdate(printState);"), 'the arrows rest while the pages are being sent, and are right again after');
  assert.ok(reader.includes('  previewCleanup(printState);\n  $(\'print-backdrop\').classList.remove(\'open\');'), 'the pictures are let go when the menu closes');
  assert.ok(reader.includes('async function photographScreen(job){'), 'the picture of the screen is taken by one function, for the preview and for the print');
});

test('the README describes the preview', () => {
  assert.match(readme, /Next to the controls the menu shows a preview of the sheet: the first page to be printed, laid out the way it will print \(in the chosen orientation, inside the quarter-inch margin, never cut; a picture that is small is not enlarged, so it sits in the middle of the sheet\), with arrows under it to step through the other pages when several are chosen\./);
  assert.match(readme, /It is drawn on Letter paper \(A4 outside the Americas\), because the printer's own paper is not known until it prints\./);
});
