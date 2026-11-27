// Run with: node --test
// The pen button is shown only where the pen can be used: a PDF shown as pages. For a comic, an EPUB, an FB2 or any other book, in Animation Mode and while the pages are turned it is not shown at all
// (it is shown, but cannot be pressed yet, while a PDF is still opening). The real functions are cut out of reader.js and run against a small stand-in for the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8'), html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'), readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');
const between = (text, from, to) => { const start = text.indexOf(from), end = text.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return text.slice(start, end + to.length); };
const ANIMATION = "function isAnimation(){return readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';}";
const AVAILABLE = "function penAvailable(){return currentBook?.format==='PDF'&&!!pdfDoc&&!isAnimation()&&readerRotation===0;}";
const BLOCK = between(reader, 'function penShown(){', 'pdfInk.setActive(false);syncAnnotationControls();}');   // (syncPenButton ends by bringing the Annotations button in line: a PDF is annotated while the pen is off)
const FAILED = "bookLoaded=false;bookFailed=true;syncPenButton();reportRotatable();finishLoadWatch('failed',error);";
assert.ok(reader.includes(ANIMATION) && reader.includes(AVAILABLE));

// The reader's state is whatever the test sets: the book (its format), whether the PDF has opened, the layout, the rotation, and whether the pen is on.
function reading({ format = 'PDF', opened = true, layout = 'single-height', rotation = 0, active = false, failed = false } = {}) {
  const button = { hidden: true, disabled: true, title: '' }, ink = { on: active, isActive: () => ink.on, setActive: value => { ink.on = value; } };
  const factory = new Function('$', 'pdfInk', `let currentBook=null,pdfDoc=null,readerLayout='single-height',readerRotation=0,bookFailed=false;const syncAnnotationControls=()=>{};
${ANIMATION}
${AVAILABLE}
${BLOCK}
return {set:state=>{currentBook=state.format?{format:state.format}:null;pdfDoc=state.opened?{}:null;readerLayout=state.layout;readerRotation=state.rotation;bookFailed=Boolean(state.failed);},syncPenButton,penShown,penAvailable};`);
  const page = factory(id => { assert.equal(id, 'reader-pen'); return button; }, ink);
  page.set({ format, opened, layout, rotation, failed }); return { ...page, button, ink };
}
const state = ({ button }) => ({ shown: !button.hidden, usable: !button.disabled });

test('a PDF shown as pages has the pen button, ready to use', () => {
  const page = reading(); page.syncPenButton(); assert.deepEqual(state(page), { shown: true, usable: true }); assert.equal(page.button.title, 'Pen: write and erase on the page');
});
test('a PDF that is still opening shows the button, which cannot be pressed yet', () => {
  const page = reading({ opened: false }); page.syncPenButton(); assert.deepEqual(state(page), { shown: true, usable: false }); assert.equal(page.button.title, 'Pen: write and erase on the page', 'with the same words as when it can be pressed');
  page.set({ format: 'PDF', opened: true, layout: 'single-height', rotation: 0 }); page.syncPenButton(); assert.deepEqual(state(page), { shown: true, usable: true }, 'and can once it has opened');
});
test('a PDF that could not be opened has no pen button: the greyed-out button of a PDF that is still opening does not stay on the error screen', () => {
  const page = reading({ opened: false }); page.syncPenButton(); assert.equal(page.button.hidden, false, 'while it opens');
  page.set({ format: 'PDF', opened: false, layout: 'single-height', rotation: 0, failed: true }); page.syncPenButton(); assert.deepEqual(state(page), { shown: false, usable: false }, 'once it has failed');
  const next = reading({ opened: false, failed: true }); next.set({ format: 'PDF', opened: false, layout: 'single-height', rotation: 0, failed: false }); next.syncPenButton(); assert.equal(next.button.hidden, false, 'and the next book that opens starts again');
});
test('a scrolling document whose saved layout was Animation Mode has the button once it opens as a scrolling document (the layout is then continuous)', () => {
  const page = reading({ layout: 'reading-mode' }); page.syncPenButton(); assert.equal(page.button.hidden, true, 'under the saved layout');
  page.set({ format: 'PDF', opened: true, layout: 'continuous', rotation: 0 }); page.syncPenButton(); assert.deepEqual(state(page), { shown: true, usable: true });
});
test('every other book has no pen button at all: a comic (CBZ, CBR, a picture), an EPUB, a KEPUB, an FB2, a MOBI, and no book at all', () => {
  for (const format of ['CBZ', 'CBR', 'ZIP', 'RAR', '7Z', 'IMAGE', 'EPUB', 'KEPUB', 'FB2', 'MOBI', 'AZW3', 'TXT', null]) {
    const page = reading({ format, opened: false }); page.syncPenButton(); assert.deepEqual(state(page), { shown: false, usable: false }, String(format));
    const ready = reading({ format, opened: true }); ready.syncPenButton(); assert.deepEqual(state(ready), { shown: false, usable: false }, String(format) + ' once it is open');
  }
});
test('a PDF in Animation Mode, or with its pages turned, has no pen button either, and has it again when it can be used', () => {
  for (const layout of ['reading-mode', 'manga-reading-mode']) { const page = reading({ layout }); page.syncPenButton(); assert.deepEqual(state(page), { shown: false, usable: false }, layout); }
  for (const rotation of [90, 180, 270]) { const page = reading({ rotation }); page.syncPenButton(); assert.deepEqual(state(page), { shown: false, usable: false }, 'turned ' + rotation); }
  const page = reading({ layout: 'reading-mode' }); page.syncPenButton(); page.set({ format: 'PDF', opened: true, layout: 'spread', rotation: 0 }); page.syncPenButton(); assert.deepEqual(state(page), { shown: true, usable: true });
});
test('a book changed for another: the button follows the book (a PDF, then a comic, then a PDF again)', () => {
  const page = reading(); page.syncPenButton(); assert.equal(page.button.hidden, false);
  page.set({ format: 'CBZ', opened: false, layout: 'single-height', rotation: 0 }); page.syncPenButton(); assert.equal(page.button.hidden, true, 'the comic has none');
  page.set({ format: 'PDF', opened: false, layout: 'single-height', rotation: 0 }); page.syncPenButton(); assert.equal(page.button.hidden, false); assert.equal(page.button.disabled, true);
});
test('the pen that is on is put away when the button goes', () => {
  const page = reading({ active: true }); page.syncPenButton(); assert.equal(page.ink.on, true, 'it stays on while it can be used');
  page.set({ format: 'PDF', opened: true, layout: 'reading-mode', rotation: 0 }); page.syncPenButton(); assert.equal(page.ink.on, false, 'Animation Mode puts it away');
  const comic = reading({ format: 'CBZ', active: true }); comic.syncPenButton(); assert.equal(comic.ink.on, false);
});
test('the button is hidden in the page itself until the reader has looked at the book, the stylesheet lets the hidden attribute work, and the reader looks when a book opens and when the layout changes', () => {
  const tag = /<button[^>]*id="reader-pen"[^>]*>/.exec(html); assert.ok(tag && /\shidden[\s>]/.test(tag[0]), 'hidden in index.html');
  assert.ok(css.includes('.reader-pen[hidden]{display:none}'), 'a rule that out-specifies the button\'s own display');
  assert.ok(reader.includes('readerZoom=100;zoomStoppedAt=0;syncPenButton();const prefs=textPreferences();'), 'when a book opens');
  assert.ok(reader.includes('layoutChangedThisSession=true;syncPageDirection();syncPenButton();if(isAnimation())'), 'when the layout changes');
  assert.ok(reader.includes(FAILED), 'when a book fails to open, and the failure is forgotten when the next book opens');
  assert.ok(reader.includes('readerRotation=pendingRotation||0;pendingRotation=null;bookLoaded=false;bookFailed=false;'), 'the failure is forgotten when the next book opens');
  assert.ok(reader.includes("readerLayout='continuous';lockLayoutToContinuous();syncPageDirection();syncPenButton();readerZoom=100;"), 'when a PDF opens as a scrolling document');
  assert.equal(reader.split('syncPenButton()').length - 1, 9, 'its definition, the four above, the update of the progress bar, the Puzzle Book layout taken by itself (1.8.89), and left again by a book that is not a puzzle book (1.9.5), and a book found to be Manga taking its orientation (1.9.26)');
});
test('the README says when the button is shown', () => {
  assert.match(readme, /shown only where the pen can be used: a PDF shown as pages; for any other book format/); assert.match(readme, /in Animation Mode and while the pages are turned the button is not shown at all/); assert.ok(!/greyed out for other book formats/.test(readme));
});
test('the pen button still comes first of the controls (the order in the reader bar is unchanged)', () => {
  const controls = html.slice(html.indexOf('class="reader-controls"'), html.indexOf('</div>', html.indexOf('class="reader-controls"')));
  assert.ok(controls.indexOf('id="reader-pen"') >= 0 && controls.indexOf('id="reader-pen"') < controls.indexOf('id="reader-toc-toggle"'));
});
