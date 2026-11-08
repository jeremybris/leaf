// Run with: node --test
// Contents pages that put the page number before the title, in columns set close together, with the chapters counted
// by display numerals ("Timelines of Science": a large 1, 2, 3… over each chapter title, "010 BEFORE SCIENCE BEGAN"
// beneath, then "Features" and "016 Early Metallurgy"), and flat bookmark lists that write the chapters in capitals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContentsEntries, attachStackedNumbers, chaptersFromContentsEntries, chaptersFromOutline, outlineChapterLevel, stripLeadingPageNumbers, isCapitals, contentsPageScore, pageNumberOf } from '../src/renderer/chapters.js';
import { sectionsFromOutline } from '../src/renderer/sections.js';

const PAGE_WIDTH = 714;
const FONTS = { light: { name: 'DINPro-Light', bold: false }, bold: { name: 'DINPro-Bold', bold: true }, regular: { name: 'DINPro-Regular', bold: false } };
const item = (str, x, y, size, fontName, width = str.length * size * 0.55) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, fontName });

// One chapter column of the Timelines contents page: the numeral, a span of years, the chapter title on two lines with
// its page number in front, "Features", and the features with their page numbers in front.
function column(x, ordinal, years, title, number, features) {
  const [first, ...rest] = title.split('|');
  const items = [item(String(ordinal), x, 535, 120, 'bold', 60), item(years, x + 10, 509, 20, 'light'),
    item(String(number).padStart(3, '0'), x + 10, 431, 15, 'light', 22), item(first, x + 36, 431, 15, 'bold')];
  rest.forEach((line, index) => items.push(item(line, x + 10, 414 - index * 17, 15, 'bold')));
  items.push(item('Features', x + 10, 374, 10, 'bold'));
  features.forEach(([label, page], index) => { items.push(item(String(page).padStart(3, '0'), x + 10, 357 - index * 18, 10, 'bold', 16), item(label, x + 32, 357 - index * 18, 10, 'regular')); });
  return items;
}
const page8 = [
  ...column(226, 1, '2.5 MYA–799 CE', 'BEFORE|SCIENCE BEGAN', 10, [['Early Metallurgy', 16], ['The Story of The Wheel', 20], ['The Story of Geometry', 26]]),
  ...column(382, 2, '800–1542', 'THE EUROPEAN|AND ISLAMIC|RENAISSANCE', 44, [['Understanding Stars', 54], ['The Story of Gears', 62]]),
  ...column(534, 3, '1543–1788', 'THE AGE|OF DISCOVERY', 74, [['The Story of Anatomy', 78], ['Measuring Instruments', 84], ['Medicine', 90]]),
  item('CONTENTS', 79, 107, 75, 'bold'),
];
const page9 = [
  ...column(30, 4, '1789–1894', 'THE AGE|OF REVOLUTIONS', 158, [['Fossils', 164], ['The Story of the Engine', 170], ['Surgery', 212]]),
  ...column(180, 5, '1895–1945', 'THE ATOMIC|AGE', 230, [['Flying Machines', 240], ['Understanding Relativity', 244]]),
  ...column(330, 6, '1946–2013', 'THE|INFORMATION AGE', 276, [['Understanding DNA', 284], ['Communication', 316]]),
  ...column(480, 7, '', 'REFERENCE', 350, [['Measurements and Units', 352], ['Physics', 355], ['Glossary', 375]]),
];
function entriesOf(...pages) {
  const entries = [];
  pages.forEach((items, index) => { const found = extractContentsEntries(items, FONTS, PAGE_WIDTH, { columnGap: 3 }); attachStackedNumbers(found); for (const entry of found) { entry.pageNumber = index + 8; entries.push(entry); } });
  return entries;
}

test('all seven chapters are found: the titles under the numerals, the "Reference" chapter among them', () => {
  const chapters = chaptersFromContentsEntries(entriesOf(page8, page9));
  assert.deepEqual(chapters.map(chapter => [chapter.number, chapter.label]), [[10, 'BEFORE SCIENCE BEGAN'], [44, 'THE EUROPEAN AND ISLAMIC RENAISSANCE'], [74, 'THE AGE OF DISCOVERY'], [158, 'THE AGE OF REVOLUTIONS'], [230, 'THE ATOMIC AGE'], [276, 'THE INFORMATION AGE'], [350, 'REFERENCE']]);
});

test('a page number before the next title on the same line begins that title; a title wrapped under its number continues', () => {
  const entries = entriesOf(page8);
  const labels = entries.filter(entry => entry.label && entry.number !== null).map(entry => [entry.number, entry.label]);
  assert.deepEqual(labels.filter(([, label]) => /EUROPEAN|AGE|BEFORE/.test(label)), [[10, 'BEFORE SCIENCE BEGAN'], [44, 'THE EUROPEAN AND ISLAMIC RENAISSANCE'], [74, 'THE AGE OF DISCOVERY']]);
  assert.ok(labels.some(([number, label]) => number === 20 && label === 'The Story of The Wheel'), 'a feature keeps its own number');
  assert.ok(!labels.some(([, label]) => /\d{3}/.test(label)), 'no title swallows the page number of the next column');
});

test('the display numerals and the spans of years are not page numbers', () => {
  const entries = entriesOf(page8);
  assert.equal(pageNumberOf('800–1542'), null); assert.equal(pageNumberOf('26-27'), 26); assert.equal(pageNumberOf('.40'), 40);
  assert.ok(!entries.some(entry => entry.label && /MYA|\d{4}$/.test(entry.label) && entry.number !== null), 'the years take no numeral as their page');
  const numerals = entries.filter(entry => entry.bareNumber !== null && !entry.label && entry.size >= 100).map(entry => entry.bareNumber);
  assert.deepEqual(numerals, [1, 2, 3]);
});

test('a list that puts the number last still splits where a number is followed by the next column’s title', () => {
  const y = 700, items = [item('GEOGRAPHY', 84, y, 11, 'regular'), item('16', 180, y, 11, 'regular', 12), item('MOONS', 210, y, 11, 'regular'), item('64', 300, y, 11, 'regular', 12)];
  const entries = extractContentsEntries(items, FONTS, PAGE_WIDTH, { columnGap: 3 }).filter(entry => entry.label);
  assert.deepEqual(entries.map(entry => [entry.label, entry.number]), [['GEOGRAPHY', 16], ['MOONS', 64]]);
});

test('a chapter number in front of a title ("3  The Sea ..... 45") does not split the title from its page number', () => {
  const y = 700, items = [item('3', 84, y, 11, 'regular', 7), item('The Sea', 100, y, 11, 'regular'), item('.........', 150, y, 11, 'regular', 27), item('45', 300, y, 11, 'regular', 12)];
  const entries = extractContentsEntries(items, FONTS, PAGE_WIDTH, { columnGap: 3 }).filter(entry => entry.label);
  assert.deepEqual(entries.map(entry => [entry.label, entry.number]), [['3 The Sea', 45]]);
});

test('the word "contents" inside small print is not the heading of a contents page', () => {
  const items = [item('All rights reserved. Reproduction of the whole or any part of the contents', 421, 493, 10, 'regular'), item('without permission is prohibited. Founded in 1888', 421, 480, 10, 'regular'), item('Copyright 2009', 421, 460, 10, 'regular')];
  const entries = extractContentsEntries(items, FONTS, PAGE_WIDTH); attachStackedNumbers(entries);
  const score = contentsPageScore({ text: items.map(i => i.str).join(' '), links: 0, entries, maxNumber: 452 });
  assert.equal(score.heading, false); assert.equal(score.isContents, false);
  const heading = extractContentsEntries([item('CONTENTS', 79, 107, 75, 'bold')], FONTS, PAGE_WIDTH);
  assert.equal(contentsPageScore({ text: 'CONTENTS', links: 0, entries: heading }).heading, true);
});

// The book's bookmarks: one flat list, chapters in capitals, every title with its printed page number in front.
const bookmarks = [['6 Contents', 8], ['010 BEFORE SCIENCE BEGAN', 13], ['016 Early Metallurgy', 18], ['020 The Story of The Wheel', 23], ['044 THE EUROPEAN AND ISLAMIC RENAISSANCE', 47], ['054 Understanding Stars', 56],
  ['074 THE AGE OF DISCOVERY', 77], ['078 The Story of Anatomy', 81], ['090 Medicine', 93], ['158 THE AGE OF REVOLUTIONS', 161], ['164 Fossils', 167], ['230 THE ATOMIC AGE', 233], ['240 Flying Machines', 243],
  ['276 THE INFORMATION AGE', 279], ['284 Understanding DNA', 287], ['350 REFERENCE', 353], ['355 Physics', 358], ['375 Glossary', 378], ['382 Index', 385]].map(([label, page]) => ({ label, page, depth: 0 }));

test('a flat bookmark list: the entries in capitals are the chapters, the printed page numbers come off the titles', () => {
  const rows = stripLeadingPageNumbers(bookmarks);
  assert.equal(rows[1].label, 'BEFORE SCIENCE BEGAN'); assert.equal(rows[0].label, 'Contents');
  const chapters = chaptersFromOutline(rows, { totalPages: 402 });
  assert.deepEqual(chapters.map(chapter => [chapter.page, chapter.label]), [[13, 'BEFORE SCIENCE BEGAN'], [47, 'THE EUROPEAN AND ISLAMIC RENAISSANCE'], [77, 'THE AGE OF DISCOVERY'], [161, 'THE AGE OF REVOLUTIONS'], [233, 'THE ATOMIC AGE'], [279, 'THE INFORMATION AGE'], [353, 'REFERENCE']]);
  assert.equal(outlineChapterLevel(rows, { totalPages: 402 }).flat, true);
  const sections = sectionsFromOutline(rows, { totalPages: 402 });
  assert.ok(sections.some(section => section.label === 'Early Metallurgy' && section.page === 18), 'the other entries are sections of the chapter before them');
  assert.ok(!sections.some(section => section.label === 'Contents'), 'an entry before the first chapter is not a section');
});

test('capitals are judged without a leading page number, and need letters', () => {
  assert.equal(isCapitals('010 BEFORE SCIENCE BEGAN'), true); assert.equal(isCapitals('016 Early Metallurgy'), false); assert.equal(isCapitals('123'), false); assert.equal(isCapitals('THE ATOMIC AGE'), true);
});

test('bookmarks without a page-number habit keep their titles as they are', () => {
  const rows = stripLeadingPageNumbers([{ label: '1 The Sea', page: 3, depth: 0 }, { label: 'Introduction', page: 1, depth: 0 }, { label: 'Notes', page: 90, depth: 0 }]);
  assert.deepEqual(rows.map(row => row.label), ['1 The Sea', 'Introduction', 'Notes']);
});
