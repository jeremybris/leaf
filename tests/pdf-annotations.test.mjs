import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pageModel, itemBox, mergeBoxes, rectsForRange, makeLocator, parseLocator, annotationAt, annotationsOnPage, selectionOffsets, passageOf, ocrWordItems, measuredPart } from '../src/renderer/pdf-annotations.js';
import { makeAnnotation } from '../src/renderer/annotations.js';

const require = createRequire(import.meta.url);
const annotationCopies = require('../src/main/annotation-copies.cjs');
const copySync = require('../src/main/copy-sync.cjs');
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
const ink = fs.readFileSync(new URL('../src/renderer/ink.js', import.meta.url), 'utf8');

// A line of text as PDF.js gives it: [size, 0, 0, size, x, y], the width of the string, the size as the height.
const item = (str, x, y, width, size = 12, extra = {}) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, ...extra });
const page = pageModel([item('The quick brown fox', 72, 700, 100), item('jumps over', 72, 686, 60), item('the lazy dog.', 72, 672, 80)]);

test('the page text is built from the items and a passage is turned into one box for each line', () => {
  assert.equal(page.text, 'The quick brown fox jumps over the lazy dog.');
  const rects = rectsForRange(page, 4, 9);   // "quick"
  assert.equal(rects.length, 1);
  const [x0, y0, x1, y1] = rects[0], per = 100 / 19;
  assert.ok(Math.abs(x0 - (72 + per * 4)) < 0.2 && Math.abs(x1 - (72 + per * 9)) < 0.2, JSON.stringify(rects));
  assert.ok(y0 < 700 && y1 > 700 + 12 * 0.9, 'the box covers the line from below the baseline to above the letters');
  const three = rectsForRange(page, 10, 35);
  assert.equal(three.length, 3, 'a passage over three lines is three boxes');
  assert.equal(passageOf(page, 10, 35), 'brown fox jumps over the');
});

test('items that follow each other on one line become one box; a gap or another line keeps them apart', () => {
  const a = itemBox(item('ab', 72, 700, 20), 0, 1), b = itemBox(item('cd', 93, 700, 20), 0, 1), c = itemBox(item('ef', 72, 650, 20), 0, 1), far = itemBox(item('gh', 300, 700, 20), 0, 1);
  assert.equal(mergeBoxes([a, b, c]).length, 2);
  assert.equal(mergeBoxes([a, far]).length, 2, 'text far away on the same line stays apart');
  const many = Array.from({ length: 120 }, (_, i) => itemBox(item('x', 72, 700 - i * 14, 10), 0, 1));
  assert.ok(mergeBoxes(many).length <= 80, 'a very long passage is held to 80 boxes');
});

test('text that runs up the page gets a box that covers it', () => {
  const up = { str: 'vertical', transform: [0, 12, -12, 0, 100, 100], width: 48, height: 12 };
  const [x0, y0, x1, y1] = itemBox(up, 0, 1);
  assert.ok(y1 - y0 > 45 && y1 - y0 < 52 && x1 - x0 > 12 && x1 - x0 < 18, JSON.stringify([x0, y0, x1, y1]));
});

test('a locator keeps the page, the offsets, the boxes and a little of the text around; it is short enough to be kept', () => {
  const locator = makeLocator({ page: 5, start: 4, end: 9, model: page });
  assert.ok(locator.length > 0 && locator.length <= 4096);
  const place = parseLocator(locator);
  assert.equal(place.page, 5); assert.equal(place.start, 4); assert.equal(place.end, 9); assert.equal(place.quote, 'quick'); assert.equal(place.prefix, 'The '); assert.equal(place.suffix, ' brown fox jumps over th');
  assert.equal(place.rects.length, 1);
  assert.equal(parseLocator('/epubcfi(/6/4)'), null, 'a text book\'s locator is not a PDF\'s');
  assert.equal(parseLocator('{"v":2,"p":1,"r":[]}'), null);
});

test('the annotation under a point of the page is found, the newest when two overlap', () => {
  const first = makeAnnotation({ locator: makeLocator({ page: 5, start: 4, end: 9, model: page }), engine: 'pdf', text: 'quick', page: 5, now: 1000 });
  const second = makeAnnotation({ locator: makeLocator({ page: 5, start: 4, end: 15, model: page }), engine: 'pdf', text: 'quick brown', page: 5, now: 2000 });
  const other = makeAnnotation({ locator: makeLocator({ page: 6, start: 0, end: 3, model: page }), engine: 'pdf', text: 'The', page: 6 });
  const list = [first, second, other];
  assert.equal(first.engine, 'pdf');
  assert.equal(annotationsOnPage(list, 5).length, 2);
  assert.equal(annotationAt(list, 5, 100, 706)?.id, second.id);
  assert.equal(annotationAt(list, 5, 500, 706), null);
  assert.equal(annotationAt(list, 7, 100, 706), null);
});

// A layer with one span for each item, as buildTextLayer makes it, with just enough of the DOM for the offsets.
function fakeLayer(model) {
  const layer = { nodeType: 1, childNodes: [], dataset: {}, parentElement: null, contains(node) { return node === layer || layer.childNodes.some(span => span === node || span.childNodes.includes(node)); } };
  for (const [index, entry] of model.byIndex) {
    const str = model.items[index].str, text = { nodeType: 3, parentElement: null, data: str };
    const span = { nodeType: 1, dataset: { i: String(index) }, parentElement: layer, childNodes: [text], textContent: str };
    text.parentElement = span; layer.childNodes.push(span);
  }
  return layer;
}
const rangeOf = (layer, startNode, startOffset, endNode, endOffset) => ({ collapsed: false, startContainer: startNode, startOffset, endContainer: endNode, endOffset, intersectsNode: node => node === layer });

test('a selection in the text layer becomes offsets into the page text, white space at the ends left out', () => {
  const layer = fakeLayer(page), [first, second, third] = layer.childNodes;
  assert.deepEqual(selectionOffsets(layer, page, rangeOf(layer, first.childNodes[0], 4, first.childNodes[0], 9)), { start: 4, end: 9 });
  const across = selectionOffsets(layer, page, rangeOf(layer, first.childNodes[0], 10, third.childNodes[0], 8));
  assert.equal(passageOf(page, across.start, across.end), 'brown fox jumps over the lazy');
  assert.deepEqual(selectionOffsets(layer, page, rangeOf(layer, first.childNodes[0], 3, first.childNodes[0], 10)), { start: 4, end: 9 }, 'the spaces either side are left out');
  assert.deepEqual(selectionOffsets(layer, page, rangeOf(layer, layer, 0, layer, 3)), { start: 0, end: page.text.length }, 'a range on the layer itself: everything');
  assert.deepEqual(selectionOffsets(layer, page, rangeOf(layer, first, 0, second, 1)), { start: 0, end: page.text.indexOf('jumps over') + 10 });
  assert.equal(selectionOffsets(layer, page, { ...rangeOf(layer, first.childNodes[0], 2, first.childNodes[0], 2), collapsed: true }), null);
});

test('annotations of a PDF are kept like those of a text book: the engine, the copies, the sync', () => {
  const locator = makeLocator({ page: 5, start: 4, end: 9, model: page }), made = makeAnnotation({ locator, engine: 'pdf', text: 'quick', page: 5 });
  const kept = annotationCopies.sanitizeAnnotations([made, { ...made, id: 'x', engine: 'other' }]);
  assert.equal(kept.length, 1); assert.equal(kept[0].engine, 'pdf'); assert.equal(kept[0].locator, locator);
  const action = copySync.annotationsAction({ format: 'PDF', annotations: [made] }, { format: 'PDF', annotations: [] });
  assert.ok(action && action.push && !action.pull, 'a PDF\'s annotations go to the host');
  assert.equal(copySync.annotationsAction({ format: 'CBZ', annotations: [made] }, { annotations: [] }), null, 'a comic has none');
  assert.ok(main.includes("const isPdf = String(book.format || '').toUpperCase() === 'PDF' || audioFiles.isAudioFormat(book.format);") && main.includes('  if (isPdf) return null;\n  if (!copies.length && annotations.length'), 'no copy file is written for a PDF, the list is shared with its copies');
});

test('the reader: the menu, the highlights, the pen switches the annotations off', () => {
  assert.ok(reader.includes("import { pageModel, buildTextLayer, selectionOffsets, makeLocator, parseLocator, passageOf, paintHighlights, annotationAt, ocrWordItems, measuredPart, charAtPoint } from './pdf-annotations.js';"));
  assert.ok(reader.includes('function annotationsAllowed(){return isReflowableText()||(isPdfAnnotatable()&&!pdfInk.isActive()&&!currentBook?.pageEditOf);}'), 'one test for "may be annotated": a text book, or a PDF with the pen off that is not a changed copy of another');
  assert.ok(reader.includes('onActiveChange:on=>onPenToggled(on)') && ink.includes('onActiveChange(state.active)') && ink.includes('if (was) onActiveChange(false)'), 'the pen tells the reader when it goes on or off');
  assert.ok(reader.includes("function onPenToggled(on){if(on){touchSelect.cancel();try{window.getSelection()?.removeAllRanges();}catch{}hideSelectionMenu();closeAnnotationSheet();for(const layer of $('viewer').querySelectorAll('.pdf-text-layer'))layer.remove();}syncAnnotationControls();}"), 'the pen on: no selection (a finger\'s selection that is being made is let go too, 1.9.62), no menu, no sheet, no text layer');
  assert.ok(reader.includes('const on=annotationsAllowed();button.hidden=!on;'), 'the Annotations button is hidden while the pen is on');
  assert.ok(reader.includes('wrap.appendChild(layer);pdfInk.attach(wrap,number,viewport);paintHighlights(wrap,viewport,highlightItems(),number,colorHex);') && reader.includes('function highlightItems(){return lexiconFlash&&lexiconFlash.bookId===currentBook?.id?[...annotationsOf(),lexiconFlash]:annotationsOf();}'), 'the highlights are laid with the links of each page, in every layout (the annotations, and since 1.9.69 the word the Lexicon went to, while it is marked)');
  assert.ok(reader.includes('if(pdfAnnotationClick(event))return;if(Date.now()-touchSelectCancelAt<450)return;navigateFromClick('), 'a selection or a click on a highlight turns no page (nor the tap that lets a finger\'s selection go, 1.9.62)');
  assert.ok(reader.includes("if(isReflowableText(book)||book.format==='PDF'||isAudioFormat(book.format))restoreAnnotations(book);"));
  assert.ok(reader.includes("if(item.engine==='pdf'){goToPdfAnnotation(item);return;}"));
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.reader.ink-on .pdf-text-layer{display:none}') && css.includes('.pdf-annotation-hit{'), 'the style');
});

test('the words text recognition read on a scanned page become items like those of a page with text, in the page\'s own coordinates', () => {
  // a page 600 x 800 points drawn at scale 2 (1200 x 1600 pixels), not turned: pixel (x, y) is the point (x / 2, 800 - y / 2)
  const viewport = { convertToPdfPoint: (x, y) => [x / 2, 800 - y / 2] };
  const word = (text, x0, x1, y0 = 100, y1 = 130, confidence = 90) => ({ text, confidence, box: { x0, y0, x1, y1 } });
  const lines = [{ words: [word('Hello', 100, 220), word('there', 240, 360), word('', 380, 400), word('junk', 400, 440, 100, 130, 10)] }, { words: [word('next', 100, 200, 160, 190), word('line.', 220, 320, 160, 190)] }];
  const items = ocrWordItems(lines, viewport);
  assert.deepEqual(items.map(i => i.str), ['Hello ', 'there', 'next ', 'line.'], 'empty and unsure words are left out; a word carries the space after it, the last of a line the end of the line');
  assert.deepEqual(items.map(i => i.hasEOL), [false, true, false, true]);
  const model = pageModel(items, 'ocr');
  assert.equal(model.text, 'Hello there next line. ');   // (the end of the last line is a space)
  const rects = rectsForRange(model, 0, 11);
  assert.equal(rects.length, 1);
  const [x0, y0, x1, y1] = rects[0];
  assert.ok(Math.abs(x0 - 50) < 0.5 && Math.abs(x1 - 180) < 0.5, JSON.stringify(rects));
  assert.ok(Math.abs(y0 - (800 - 65)) < 0.5 && Math.abs(y1 - (800 - 50)) < 0.5, 'the box of the words in the page\'s coordinates: ' + JSON.stringify(rects));
  assert.equal(rectsForRange(model, 12, 22).length, 1);
  assert.equal(makeLocator({ page: 3, start: 0, end: 5, model }).includes('"src":"ocr"'), true);
});

test('text that runs up or down the page: its words are one line, its boxes are one for each column, the cap folds the nearest neighbours', () => {
  // a page turned a quarter: the lines of text are columns, the words of one column differ in y and share x
  const up = (str, y, x = 100) => ({ str, transform: [0, 10, -10, 0, x, y], width: str.length * 5, height: 10 });
  const words = [];
  for (let line = 0; line < 15; line++) for (let k = 0; k < 14; k++) words.push(up('word' + (k % 10), 40 + k * 25, 100 + line * 20));
  const model = pageModel(words);
  assert.ok(model.text.startsWith('word0word1'), 'touching words of a turned line are joined as they are: ' + model.text.slice(0, 24));
  const spaced = pageModel([up('Hel', 100), up('lo', 115), up('world', 140)]);
  assert.equal(spaced.text, 'Hello world', 'the gap is measured along the text, not across the page: ' + JSON.stringify(spaced.text));
  const rects = rectsForRange(model, 0, model.text.length);
  assert.equal(rects.length, 15, 'one box for each column');
  assert.ok(rects.every(([x0, y0, x1, y1]) => y1 - y0 > 300 && x1 - x0 < 30), JSON.stringify(rects[0]));
  const many = Array.from({ length: 200 }, (_, i) => itemBox(item('x', 72 + (i % 2 ? 300 : 0), 700 - Math.floor(i / 2) * 30, 10), 0, 1));
  const held = mergeBoxes(many);
  assert.ok(held.length <= 80 && held.every(box => box[3] - box[1] < 600), 'folded by neighbours, no box that swallows the page');
});

test('right-to-left text starts at the right of its item; a partial highlight follows the widths of the letters; a hostile locator is held to 80 boxes', () => {
  const rtl = { str: 'ABCDEFGHIJ', transform: [10, 0, 0, 10, 100, 100], width: 100, height: 10, dir: 'rtl' };
  const [x0, , x1] = rectsForRange(pageModel([rtl]), 0, 3)[0];
  assert.ok(Math.abs(x0 - 170) < 0.5 && Math.abs(x1 - 200) < 0.5, 'the first three letters are at the right end: ' + [x0, x1]);
  const line = item('The ill-willed million will wait; William I will tell Tim', 72, 700, 270, 10), model = pageModel([line]);
  const plain = rectsForRange(model, 21, 28)[0], measured = rectsForRange(model, 21, 28, (str, a, b) => [a / str.length, b / str.length])[0];
  assert.deepEqual(plain, measured, 'without a measure every letter counts the same');
  assert.deepEqual(measuredPart('', 0, 0), [0, 0]);
  const hostile = JSON.stringify({ v: 1, p: 1, s: 0, e: 1, r: Array.from({ length: 400 }, () => [0, 0, 1, 1]), q: 'x' });
  assert.equal(parseLocator(hostile).rects.length, 80);
});

test('the selection: from where the mouse was pressed to where it was let go, on the page of the press; no text recognition on a mere hover', () => {
  assert.ok(reader.includes('const from=charAtPoint(layer,press.x,press.y),to=charAtPoint(layer,release.x,release.y);'), 'the character nearest each point');
  assert.ok(reader.includes("document.addEventListener('mouseup',event=>{const press=pdfPress;pdfPress=null;"), 'the release anywhere in the window counts');
  assert.ok(reader.includes('if(!onText)void readSparsePage(wrap);') && !/PDF_OCR_DWELL|ocrWait/.test(reader), 'text recognition starts on a press where there is no text, never on a hover');
  assert.ok(reader.includes('if(selectionMenu?.engine!==\'pdf\')return;const selection=window.getSelection();if(!selection||selection.isCollapsed)hideSelectionMenu();'), 'the menu goes with the selection');
  assert.ok(reader.includes('function annotationsAfterSave(sent,saved)') && reader.includes("a library from before 1.9.51 does not know them"), 'a library that does not know the annotations of a PDF does not erase them');
  assert.ok(reader.includes('!event.altKey&&isPdfTextPress(event)'), 'Alt+drag still pans a zoomed page over its text');
  const continuous = fs.readFileSync(new URL('../src/renderer/pdf-continuous.js', import.meta.url), 'utf8');
  assert.ok(continuous.includes('page.layer = false; page.el.leafViewport = null;'), 'a relaid page has no viewport until it is drawn again');
  assert.ok(main.includes('annotationCopies.sanitizeAnnotations(notes.merged)'), 'the two lists made one are kept within bounds');
});
