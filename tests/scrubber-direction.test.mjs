// Run with: node --test
// The line at the foot of the reader that shows where the reader is in the book (1.9.6):
//  - the number over the circle names both pages of a spread ("4–5") in the two-page layouts and one page everywhere else, and the cover alone ("1") also where it is shown beside page 2;
//  - in the Manga orientations (2 Pages - Manga, 2 Pages - Manga Offset, 1 Page - Manga, Animation Mode - Manga) the line runs right to left: the circle goes from the right end to the left as the pages go on,
//    and the number over the circle, the chapter ticks and the search marks stand on the same line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
const line = start => { const found = reader.split('\n').find(text => text.startsWith(start)); assert.ok(found, 'reader.js no longer has a line starting ' + start); return found; };
const block = (start, end) => { const a = reader.indexOf(start); assert.ok(a >= 0, 'start: ' + start); const b = reader.indexOf(end, a); assert.ok(b > a, 'end: ' + end); return reader.slice(a, b + end.length); };

const SOURCE = [
  line('function isManga(){'), line('function isAnimation(){'), line('function isSingleLayout(){'), block('function pageGroup(total,current){', 'return start+1<=total?[start,start+1]:[start];\n}'),
  line('function visiblePageRangeFor(page){'), line('function readerPageLabel(page){'), line('function scrubPageLabel(page){'), line('function scrubShare(share){'),
  line('function placeScrubBubble(){'), line('function renderChapterTicks(){'), block('function renderSearchMarks(){', "if(index===searchCursor)mark.classList.add('current');});}"),
  block('function updateReaderScrubber(page,total=readerPageCount){', "updateChapterButtons(current);\n}"), line('function previewReaderPage(page){'),
].join('\n');

// A reader on a book of `count` pages in `layout`; `format` PDF (with a numbering of its own when `numbered`), CBZ or EPUB.
function reader_({ layout = 'single-fit', count = 20, format = 'PDF', numbered = false, current = 1, chapters = [], matches = [], track = { offsetLeft: 13, clientWidth: 512 }, room = 540 } = {}) {
  const elements = {}, element = id => elements[id] || (elements[id] = { id, textContent: '', value: '', style: { removeProperty() {}, setProperty() {} }, hidden: true, disabled: false, children: [], classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); return child; }, removeProperty() {}, setProperty() {}, ...(id === 'reader-scrub-track' ? { offsetLeft: track.offsetLeft, clientWidth: track.clientWidth } : {}), ...(id === 'reader-scrubber' ? { clientWidth: room } : {}), ...(id === 'reader-scrub-chapter' ? { offsetWidth: 90 } : {}) });
  const document_ = { createElement: () => ({ style: {}, className: '', classList: { classes: new Set(), add(name) { this.classes.add(name); } } }) };
  const factory = new Function('$', 'document', 'printedLabel', 'queueMicrotask', 'syncNextBookButton', 'updateScrubChapterLabel', 'updateReaderHeadings', 'syncPenButton', 'updateChapterButtons', 'isVisualFormat', `
    let readerLayout=${JSON.stringify(layout)},currentBook={format:${JSON.stringify(format)}},pdfDoc=${format === 'PDF' ? `{numPages:${count}}` : 'null'},comicPages=${format === 'CBZ' ? JSON.stringify(Array(count).fill(0)) : '[]'},pdfPageNumbering=${numbered ? '{}' : 'null'},
        readerPageCount=${count},readerScrubCurrent=${current},readerScrubbing=false,chapterCursor=null,readerChapters=${JSON.stringify(chapters)},searchMatches=${JSON.stringify(matches)},searchCursor=-1;
    ${SOURCE}
    return {scrubPageLabel,scrubShare,placeScrubBubble,renderChapterTicks,renderSearchMarks,updateReaderScrubber,previewReaderPage,setLayout:value=>{readerLayout=value;},current:()=>readerScrubCurrent};`);
  const api = factory(element, document_, (numbering, page) => 'p' + (page + 10), fn => fn(), () => {}, () => {}, () => {}, () => {}, () => {}, name => name === 'CBZ');
  return { ...api, element, elements };
}

const SINGLE = ['single', 'single-height', 'single-width', 'single-fit', 'manga-single', 'reading-mode', 'manga-reading-mode', 'continuous', 'puzzle'];

test('the number over the circle: one page in the one-page layouts and in Animation Mode (also its Manga one)', () => {
  for (const layout of SINGLE) { const r = reader_({ layout }); assert.equal(r.scrubPageLabel(4), '4', layout); assert.equal(r.scrubPageLabel(1), '1', layout); assert.equal(r.scrubPageLabel(20), '20', layout); }
});

test('the number over the circle: both pages of the spread ("4–5") in the four two-page layouts, the one page where the spread has one', () => {
  for (const layout of ['spread', 'manga']) {
    const r = reader_({ layout });
    assert.equal(r.scrubPageLabel(1), '1', layout + ': the cover is one page, also where it is shown beside page 2'); assert.equal(r.scrubPageLabel(2), '1', layout + ': the same spread'); assert.equal(r.scrubPageLabel(3), '3–4', layout); assert.equal(r.scrubPageLabel(4), '3–4', layout + ': a page in the right half of its spread is shown with its spread'); assert.equal(r.scrubPageLabel(19), '19–20', layout);
    assert.equal(reader_({ layout, count: 21 }).scrubPageLabel(21), '21', layout + ': the last page of an odd book stands alone');
  }
  for (const layout of ['spread-offset', 'manga-offset']) {
    const r = reader_({ layout });
    assert.equal(r.scrubPageLabel(1), '1', layout + ': the cover stands alone'); assert.equal(r.scrubPageLabel(2), '2–3', layout); assert.equal(r.scrubPageLabel(4), '4–5', layout); assert.equal(r.scrubPageLabel(5), '4–5', layout); assert.equal(r.scrubPageLabel(20), '20', layout + ': the last page of an even book stands alone');
    assert.equal(reader_({ layout, count: 21 }).scrubPageLabel(21), '20–21', layout);
  }
});

test('the number over the circle uses the book\'s own page numbers once they are known, for both pages; a comic archive gets it too; a text book keeps its one page', () => {
  const numbered = reader_({ layout: 'spread-offset', numbered: true }); assert.equal(numbered.scrubPageLabel(4), 'p14–p15'); assert.equal(numbered.scrubPageLabel(1), 'p11'); assert.equal(reader_({ layout: 'spread', numbered: true }).scrubPageLabel(1), 'p11', 'the cover alone, by the book\'s own number');
  const comic = reader_({ layout: 'manga', format: 'CBZ' }); assert.equal(comic.scrubPageLabel(5), '5–6'); assert.equal(comic.scrubPageLabel(1), '1');
  const epub = reader_({ layout: 'spread', format: 'EPUB' }); assert.equal(epub.scrubPageLabel(5), '5', 'a text book has no spread');
  const animation = reader_({ layout: 'reading-mode', format: 'CBZ' }); assert.equal(animation.scrubPageLabel(5), '5');
});

test('the circle\'s share of the line: from the left end as it was, from the right end in the four Manga orientations', () => {
  for (const layout of ['single-fit', 'spread', 'spread-offset', 'reading-mode', 'continuous']) { const r = reader_({ layout }); assert.deepEqual([0, .25, 1].map(r.scrubShare), [0, .25, 1], layout); }
  for (const layout of ['manga', 'manga-offset', 'manga-single', 'manga-reading-mode']) { const r = reader_({ layout }); assert.deepEqual([0, .25, 1].map(r.scrubShare), [1, .75, 0], layout); }
  const r = reader_({ layout: 'manga' }); assert.equal(r.scrubShare(NaN), 1); assert.equal(r.scrubShare(-3), 1); assert.equal(r.scrubShare(7), 0); assert.equal(reader_({}).scrubShare(7), 1);
});

test('updateReaderScrubber puts the label and the circle: left to right in a normal layout, right to left in a Manga one', () => {
  // (updateScrubChapterLabel, which puts the bubble in pixels, is a stand-in here: the share it first writes in per cent is what is looked at, then placeScrubBubble)
  const place = r => { r.placeScrubBubble(); return parseFloat(r.element('reader-scrub-page').style.left); };
  const normal = reader_({ layout: 'spread-offset' }); normal.updateReaderScrubber(4, 20);
  assert.equal(normal.element('reader-scrub-page-number').textContent, '4–5'); assert.equal(normal.element('reader-scrub-page').style.left, (3 / 19) * 100 + '%', 'near the left end'); assert.equal(place(normal), 13 + 6 + (3 / 19) * (512 - 12));
  assert.equal(normal.element('reader-scrub-start').textContent, '1'); assert.equal(normal.element('reader-scrub-total').textContent, '20');
  const manga = reader_({ layout: 'manga-offset' }); manga.updateReaderScrubber(4, 20);
  assert.equal(manga.element('reader-scrub-page-number').textContent, '4–5');   // (an offset layout: 4 and 5) assert.equal(manga.element('reader-scrub-page').style.left, (1 - 3 / 19) * 100 + '%', 'near the right end'); assert.equal(place(manga), 13 + 6 + (1 - 3 / 19) * (512 - 12));
  manga.updateReaderScrubber(1, 20); const first = place(manga);
  manga.updateReaderScrubber(20, 20); const last = place(manga);
  assert.equal(first, 13 + 6 + 500); assert.equal(last, 13 + 6); assert.ok(last < first, 'the circle goes from right to left as the pages go on');
  const ltr = reader_({ layout: 'spread' }); ltr.updateReaderScrubber(1, 20); const a = place(ltr); ltr.updateReaderScrubber(20, 20); assert.ok(place(ltr) > a, 'left to right as before');
});

test('while the circle is dragged the label names the spread it would land on, on the same line', () => {
  const r = reader_({ layout: 'manga' }); r.updateReaderScrubber(1, 20); r.previewReaderPage(7);
  assert.equal(r.element('reader-scrub-page-number').textContent, '7–8'); assert.equal(r.current(), 7);
  assert.equal(r.element('reader-scrub-page').style.left, ((1 - 6 / 19) * 100) + '%');
  const single = reader_({ layout: 'manga-single' }); single.updateReaderScrubber(1, 20); single.previewReaderPage(7); assert.equal(single.element('reader-scrub-page-number').textContent, '7');
});

test('the chapter ticks and the search marks stand on the line the circle runs along, mirrored in a Manga orientation', () => {
  const chapters = [{ label: 'One', page: 1 }, { label: 'Two', page: 11 }, { label: 'Three', page: 20 }], matches = [{ position: 1 }, { position: 20 }];
  const lefts = r => r.element('reader-chapter-ticks').children.map(tick => parseFloat(tick.style.left)), marks = r => r.element('reader-search-marks').children.map(mark => parseFloat(mark.style.left));
  const normal = reader_({ layout: 'spread', chapters, matches }); normal.renderChapterTicks(); normal.renderSearchMarks();
  const mirrored = reader_({ layout: 'manga', chapters, matches }); mirrored.renderChapterTicks(); mirrored.renderSearchMarks();
  assert.deepEqual(lefts(normal), [6, 6 + (10 / 19) * 500, 506]); assert.deepEqual(lefts(mirrored), [506, 6 + (1 - 10 / 19) * 500, 6], 'chapter 1 at the right end, the last chapter at the left');
  assert.deepEqual(marks(normal), [6, 506]); assert.deepEqual(marks(mirrored), [506, 6]);
});

test('the line itself is turned round by the style sheet in a Manga orientation: the first page at the right end, the slider running right to left', () => {
  assert.match(css, /\.reader\.manga-direction \.reader-scrub-line\{flex-direction:row-reverse\}/);
  assert.match(css, /\.reader\.manga-direction \.reader-scrub-line input\{direction:rtl\}/);
  assert.ok(!/(?<!manga-direction )\.reader-scrub-line\{[^}]*flex-direction/.test(css), 'the ordinary line is not reversed');
});

test('wired: the label comes from scrubPageLabel in both places, the line is put right when the direction changes and on a resize', () => {
  assert.equal((reader.match(/\$\('reader-scrub-page-number'\)\.textContent=scrubPageLabel\(current\);/g) || []).length, 2, 'updateReaderScrubber and previewReaderPage');
  assert.ok(!reader.includes("$('reader-scrub-page-number').textContent=readerPageLabel("), 'no write of one page number is left');
  assert.ok(reader.includes("$('reader-next').textContent=manga?'←':'→';placeScrubBubble();renderChapterTicks();renderSearchMarks();}"), 'syncPageDirection');
  assert.ok(reader.includes("window.addEventListener('resize',renderChapterTicks);window.addEventListener('resize',placeScrubBubble);"));
});
