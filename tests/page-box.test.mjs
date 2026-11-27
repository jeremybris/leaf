// Run with: node --test
// The foot of the reader: the box in which a page number can be typed (set from "21 / 84", sent with Enter, put back otherwise) and the name of the section (else the chapter) over the circle of the scrubber.
// The real functions of reader.js against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { printedToPage } from '../src/renderer/page-numbers.js';
import { headingsForPage } from '../src/renderer/sections.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
import { withColors } from './theme-css.mjs';
const css = withColors(fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'));
function slice(text, from, to) { const start = text.indexOf(from), end = text.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return text.slice(start, end); }

const BOX = slice(reader, 'let pageIndicatorText=', 'function pageIndicator(pages,total){');
const LABEL = (() => { const start = reader.indexOf('function updateScrubChapterLabel(page){'), place = reader.indexOf('function placeScrubBubble(){'); assert.ok(start >= 0 && place > start); return reader.slice(start, reader.indexOf('\n', place)); })();

// ---- the box
function foot({ count = 84, current = 21, format = 'PDF', numbering = null } = {}) {
  const focus = { on: false }, blurred = [], navigated = [];
  const make = extra => ({ hidden: false, textContent: '', dataset: {}, style: {}, value: '', ...extra });
  const input = make({ hidden: true, blur() { focus.on = false; blurred.push('blur'); } });
  const elements = { 'page-indicator': make(), 'page-input': input, 'page-extra': make({ hidden: true }), 'page-rest': make() };
  const document = { get activeElement() { return focus.on ? input : null; } };
  const factory = new Function('$', 'document', 'printedToPage', 'navigateToPage', 'readerPageLabel', `let readerPageCount=${count},readerScrubCurrent=${current},currentBook={format:${JSON.stringify(format)}},pdfPageNumbering=${JSON.stringify(numbering)};
function voiceViewChanged(){}   // (the voice reader is told of every change of the indicator; it is not under test here)
${BOX}
return {setPageIndicator,pageForTypedNumber,revertPageInput,commitPageInput,fitPageInput,shown:()=>pageInputShown,text:()=>pageIndicatorText,vars:o=>{if('current' in o)readerScrubCurrent=o.current;if('count' in o)readerPageCount=o.count;}};`);
  const api = factory(id => elements[id], document, printedToPage, page => navigated.push(page), page => String(page));
  return { ...api, elements, input, focus, blurred, navigated };
}

test('the indicator is cut at the last slash: a box for the page, what follows it, or just a text', () => {
  const f = foot();
  f.setPageIndicator('21 / 84');
  assert.deepEqual([f.input.hidden, f.input.value, f.elements['page-extra'].hidden, f.elements['page-rest'].textContent, f.elements['page-indicator'].dataset.text], [false, '21', true, '/ 84', '21 / 84']);
  f.setPageIndicator('21–22 / 84');
  assert.deepEqual([f.input.value, f.elements['page-rest'].textContent], ['21–22', '/ 84'], 'two pages: both numbers are in the box');
  f.setPageIndicator('5 · 2/3 / 84');
  assert.deepEqual([f.input.value, f.elements['page-extra'].hidden, f.elements['page-extra'].textContent, f.elements['page-rest'].textContent], ['5', false, ' · 2/3', '/ 84'], 'a panel: the page is in the box, the panel is shown after it');
  f.setPageIndicator('xii / 340');
  assert.equal(f.input.value, 'xii', 'a printed roman number is shown (it cannot be typed: only numbers can)');
  for (const text of ['37%', 'Analyzing panels…', '']) { f.setPageIndicator(text); assert.deepEqual([f.input.hidden, f.elements['page-extra'].hidden, f.elements['page-rest'].textContent, f.shown()], [true, true, text, ''], JSON.stringify(text)); }
});

test('while a number is being typed the box is left alone, and what it goes back to is the newest page', () => {
  const f = foot();
  f.setPageIndicator('21 / 84'); f.focus.on = true; f.input.value = '4';
  f.setPageIndicator('22 / 84');
  assert.equal(f.input.value, '4', 'the typed text is not overwritten');
  assert.equal(f.shown(), '22');
  f.revertPageInput(); assert.equal(f.input.value, '22');
});

test('which page a typed number means: whole numbers within the book, nothing else', () => {
  const f = foot();
  for (const [typed, page] of [['40', 40], [' 40 ', 40], ['1', 1], ['84', 84], ['007', 7]]) assert.equal(f.pageForTypedNumber(typed), page, JSON.stringify(typed));
  for (const typed of ['85', '9999', '0', '00', '-3', '-0', '+5', '3.5', '3,5', '1e2', 'abc', '12a', 'a12', '', '   ', '１２', '12345678', '٣', null, undefined]) assert.equal(f.pageForTypedNumber(typed), null, JSON.stringify(typed));
  assert.equal(foot({ count: 1 }).pageForTypedNumber('1'), 1); assert.equal(foot({ count: 1 }).pageForTypedNumber('2'), null);
});

test('a book that counts its pages by their printed numbers: a typed number is a printed number', () => {
  const offset = foot({ count: 100, numbering: { offset: 10 } });
  assert.equal(offset.pageForTypedNumber('1'), 11, 'printed 1 is the 11th page'); assert.equal(offset.pageForTypedNumber('90'), 100, 'the last page is printed 90');
  assert.equal(offset.pageForTypedNumber('91'), null, 'there is no printed 91'); assert.equal(offset.pageForTypedNumber('0'), null);
  const labels = foot({ count: 6, numbering: { labels: ['i', 'ii', '1', '2', '3', '4'] } });
  assert.equal(labels.pageForTypedNumber('2'), 4); assert.equal(labels.pageForTypedNumber('5'), null); assert.equal(labels.pageForTypedNumber('ii'), null);
  const plain = foot({ count: 6, format: 'CBZ', numbering: { offset: 10 } });
  assert.equal(plain.pageForTypedNumber('5'), 5, 'only a PDF has printed numbers');
});

test('Enter with a good number goes to that page and puts the box away; the box then shows the page the reader reports', () => {
  const f = foot();
  f.setPageIndicator('21 / 84'); f.focus.on = true; f.input.value = '40'; f.commitPageInput();
  assert.deepEqual(f.navigated, [40]); assert.equal(f.blurred.length, 1, 'the focus goes back to the reader (the arrow keys work again)'); assert.equal(f.focus.on, false);
  f.setPageIndicator('40 / 84'); assert.equal(f.input.value, '40');
});

test('Enter with the page it is already on, or with something that is no page, goes nowhere and puts the old number back', () => {
  const f = foot();
  f.setPageIndicator('21 / 84');
  for (const typed of ['21', 'abc', '85', '-4', '0', '', '3.5', '2 1']) { f.focus.on = true; f.input.value = typed; f.commitPageInput(); assert.equal(f.input.value, '21', JSON.stringify(typed) + ' goes back to 21'); }
  assert.deepEqual(f.navigated, [], 'no page was ever gone to');
});

test('leaving the box without Enter (a click elsewhere, Escape) puts the old number back', () => {
  const f = foot();
  f.setPageIndicator('21 / 84'); f.focus.on = true; f.input.value = '40';
  f.revertPageInput(); assert.equal(f.input.value, '21'); assert.deepEqual(f.navigated, []);
  assert.match(reader, /\$\('page-input'\)\.addEventListener\('blur',revertPageInput\);/, 'losing the focus is what puts it back');
  assert.match(reader, /event\.key==='Escape'\)\{event\.preventDefault\(\);event\.stopPropagation\(\);revertPageInput\(\);event\.target\.blur\(\);\}/, 'Escape too, and it does not close the book');
  assert.match(reader, /if\(event\.key==='Enter'\)\{event\.preventDefault\(\);event\.stopPropagation\(\);commitPageInput\(\);\}/);
});

test('a number that is just what the box shows is no change, even when the book\'s page labels make that number mean another page', () => {
  const f = foot({ count: 6, current: 1, numbering: { labels: ['', 'i', 'ii', '1', '2', '3'] } });
  f.setPageIndicator('1 / 3'); f.focus.on = true; f.input.value = '1'; f.commitPageInput();
  assert.deepEqual(f.navigated, [], 'the cover is shown as 1 (the label is blank); typing 1 would mean page 4, but it is what the box says');
  f.focus.on = true; f.input.value = ' 1 '; f.commitPageInput(); assert.deepEqual(f.navigated, [], 'spaces do not make it a change');
  f.focus.on = true; f.input.value = '2'; f.commitPageInput(); assert.deepEqual(f.navigated, [5], 'another number is a change');
});

test('Animation Mode: when the printed page numbers are found the box follows them, panel and all', () => {
  const REFRESH = slice(reader, 'function refreshPdfPageDisplay(){', '\n');
  const written = [], run = (layout, text) => new Function('pdfDoc', 'currentBook', 'readerLayout', 'isAnimation', 'pageIndicator', 'pageGroup', 'pdfPage', 'pageIndicatorText', 'setPageIndicator', 'readerPageLabel', 'updateReaderScrubber', `${REFRESH}\nreturn refreshPdfPageDisplay;`)({ numPages: 100 }, { format: 'PDF' }, layout, () => layout === 'reading-mode' || layout === 'manga-reading-mode', () => 'PLAIN', () => [11], 11, text, value => written.push(value), page => String(page - 10), () => {})();
  run('reading-mode', '11 / 100'); run('reading-mode', '11 · 2/3 / 100'); run('reading-mode', 'Analyzing panels…'); run('single-height', '11 / 100');
  assert.deepEqual(written, ['1 / 90', '1 · 2/3 / 90', 'PLAIN'], 'printed numbers in Animation Mode (a text with no slash is left alone), the usual indicator elsewhere');
});

test('a book that is not a PDF shows the page that was typed at once (its own report comes later); a PDF waits for the report, which comes with the page', () => {
  const epub = foot({ format: 'EPUB' });
  epub.setPageIndicator('10 / 96'); epub.focus.on = true; epub.input.value = '50'; epub.commitPageInput();
  assert.deepEqual(epub.navigated, [50]); assert.equal(epub.input.value, '50');
  const pdf = foot();
  pdf.setPageIndicator('21–22 / 84'); pdf.focus.on = true; pdf.input.value = '22'; pdf.commitPageInput();
  assert.equal(pdf.input.value, '21–22', 'the spread it is on already holds page 22: the box says so');
});

test('wired: every write to the indicator goes through setPageIndicator, the box is in the page, and it is sized to what it holds', () => {
  assert.ok(!/\$\('page-indicator'\)\.textContent=/.test(reader), 'no write to the holder\'s text is left');
  assert.equal((reader.match(/setPageIndicator\(/g) || []).length, 15, 'the 12 writes, the one of Animation Mode when the printed numbers are found, the one of an EPUB once its page count is known, and the definition');
  assert.match(html, /<span id="page-indicator" class="page-indicator"><input id="page-input" class="page-input" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" enterkeyhint="go" maxlength="9" aria-label="Go to Page" title="Type a page number and press Enter\." hidden><span id="page-extra" class="page-extra" hidden><\/span><span id="page-rest" class="page-rest">/);
  assert.match(css, /\.page-input\{[^}]*font:inherit/); assert.match(css, /\.page-input:focus\{[^}]*border-color:#a9dfb9/);
  const f = foot(); f.setPageIndicator('21–22 / 84'); assert.equal(f.input.style.width, '6ch'); f.setPageIndicator('1 / 9'); assert.equal(f.input.style.width, '3ch');
});

// ---- the name over the circle
function scrubber({ chapters = [], sections = [], current = 1, count = 100, track = { offsetLeft: 13, clientWidth: 497 }, room = 528, labelWidth = 100 } = {}) {
  const make = extra => ({ hidden: true, textContent: '', style: { props: {}, removeProperty(name) { delete this.props[name]; }, setProperty(name, value) { this.props[name] = value; } }, ...extra });
  const label = make({ get offsetWidth() { return labelWidth; } }), bubble = make();
  const elements = { 'reader-scrub-chapter': label, 'reader-scrub-page': bubble, 'reader-scrub-track': { ...track }, 'reader-scrubber': { clientWidth: room } };
  const factory = new Function('$', 'visiblePageRangeFor', 'headingsForPage', 'scrubShare', `let readerChapters=${JSON.stringify(chapters)},readerSections=${JSON.stringify(sections)},readerPageCount=${count},readerScrubCurrent=${current};
${LABEL}
return {updateScrubChapterLabel,placeScrubBubble,vars:o=>{if('current' in o)readerScrubCurrent=o.current;if('chapters' in o)readerChapters=o.chapters;if('sections' in o)readerSections=o.sections;}};`);
  return { ...factory(id => elements[id], page => ({ first: page, last: page }), headingsForPage, share => share), label, bubble };   // (scrubShare: the left-to-right line; the right-to-left one is tried in scrubber-direction.test.mjs)
}
const CHAPTERS = [{ label: 'Getting Started', page: 1 }, { label: 'Combat', page: 20 }, { label: 'Secrets', page: 80 }];
const SECTIONS = [{ label: 'Installing the game', page: 2 }, { label: 'Melee weapons', page: 21 }, { label: 'Ranged weapons', page: 30 }];

test('the name over the circle is the section, else the chapter, else nothing', () => {
  const s = scrubber({ chapters: CHAPTERS, sections: SECTIONS });
  const at = page => { s.vars({ current: page }); s.updateScrubChapterLabel(page); return [s.label.hidden, s.label.textContent]; };
  assert.deepEqual(at(1), [false, 'Getting Started'], 'a chapter page before its first section: the chapter');
  assert.deepEqual(at(2), [false, 'Installing the game'], 'inside a section: the section, not the chapter');
  assert.deepEqual(at(25), [false, 'Melee weapons']); assert.deepEqual(at(30), [false, 'Ranged weapons']);
  assert.deepEqual(at(20), [false, 'Combat'], 'the chapter began on this page and its first section has not: the chapter');
  assert.deepEqual(at(85), [false, 'Secrets']);
  const none = scrubber({ chapters: [], sections: [] }); none.updateScrubChapterLabel(5);
  assert.deepEqual([none.label.hidden, none.label.textContent], [true, ''], 'no chapters: nothing');
  const late = scrubber({ chapters: [{ label: 'Chapter One', page: 10 }], sections: [] }); late.updateScrubChapterLabel(3);
  assert.equal(late.label.hidden, true, 'before the first chapter: nothing');
});

test('the page number and the name sit over the circle: its place along the track, the name kept inside the scrubber', () => {
  const s = scrubber({ chapters: CHAPTERS, sections: SECTIONS, count: 100, labelWidth: 100 });
  const place = page => { s.vars({ current: page }); s.updateScrubChapterLabel(page); return [s.bubble.style.left, s.label.style.props['--scrub-label-shift']]; };
  assert.deepEqual(place(1), ['19px', '31px'], 'the first page: the circle is 6px into the track (13 + 6); the name would stick out to the left, so it is moved right');
  assert.deepEqual(place(100), ['504px', '-26px'], 'the last page: 13 + 6 + 485; moved left');
  const middle = place(50); assert.equal(middle[1], '0px', 'in the middle it is just centred'); assert.ok(Math.abs(parseFloat(middle[0]) - (13 + 6 + (49 / 99) * 485)) < 0.01, 'page 50 of 100 is 49/99 of the way along the circle\'s run: ' + middle[0]);
  const hidden = scrubber({ chapters: [], sections: [], count: 100 }); hidden.updateScrubChapterLabel(1);
  assert.equal(hidden.label.style.props['--scrub-label-shift'], undefined, 'no name: nothing to keep inside');
  assert.equal(hidden.bubble.style.left, '19px', 'the number is over the circle all the same');
  const one = scrubber({ chapters: CHAPTERS, count: 1, current: 1 }); one.updateScrubChapterLabel(1); assert.equal(one.bubble.style.left, '19px', 'a book of one page');
  const wide = scrubber({ chapters: CHAPTERS, sections: SECTIONS, room: 90, labelWidth: 300, count: 100 }); wide.updateScrubChapterLabel(1);
  assert.ok(Number.isFinite(Number(wide.label.style.props['--scrub-label-shift'].replace('px', ''))), 'a name wider than the scrubber does not give nonsense');
});

test('the name is always there (it used to show only while scrubbing), in the page, kept up to date and re-placed when the window changes', () => {
  assert.ok(!/\.reader-scrubber\.is-scrubbing \.reader-scrub-chapter/.test(css), 'no rule that shows it only while scrubbing');
  assert.match(css, /\.reader-scrub-chapter\{position:absolute;top:100%;left:50%;transform:translateX\(calc\(-50% \+ var\(--scrub-label-shift,0px\)\)\);display:block;/);
  assert.match(css, /\.reader-scrub-chapter\[hidden\]\{display:none\}/, 'an empty name takes no room (a display rule must not beat [hidden])');
  assert.ok(reader.includes("setHeadingLine('reader-section',section);updateScrubChapterLabel(page);}"), 'whenever the title shows another chapter or section, so does the scrubber');
  assert.ok(reader.includes("window.addEventListener('resize',renderChapterTicks);window.addEventListener('resize',placeScrubBubble);"));
  assert.match(html, /<output class="reader-scrub-page" id="reader-scrub-page"><span id="reader-scrub-page-number">1<\/span><span class="reader-scrub-chapter" id="reader-scrub-chapter" hidden><\/span><\/output>/);
});
