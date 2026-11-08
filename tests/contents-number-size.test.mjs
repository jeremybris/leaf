// Run with: node --test
// Contents pages whose chapter titles are set like the section titles but whose chapter page numbers are set larger:
// the size of the page number beside an entry is a cue of its own ("the largest numbers next to the words").
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContentsEntries, attachStackedNumbers, chaptersFromContentsEntries } from '../src/renderer/chapters.js';

const FONTS = { regular: { name: 'Minion-Regular', bold: false }, bold: { name: 'Minion-Bold', bold: true } };
const item = (str, x, y, size, fontName, width = str.length * size * 0.55) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, fontName });

// Six chapters, each with three sections. Every title is 10 pt regular; the chapters' page numbers are 16 pt, the sections' 10 pt.
function page({ chapterNumberSize = 16, sectionNumberSize = 10 } = {}) {
  const items = [];
  let y = 700, pageNumber = 5;
  for (let chapter = 1; chapter <= 6; chapter++) {
    items.push(item(`The ${['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][chapter - 1]} Age`, 60, y, 10, 'regular'), item(String(pageNumber), 420, y, chapterNumberSize, 'regular', 24));
    y -= 22;
    for (let section = 1; section <= 3; section++) {
      pageNumber += 9;
      items.push(item(`Topic ${chapter}.${section} explained`, 60, y, 10, 'regular'), item(String(pageNumber), 426, y, sectionNumberSize, 'regular', 14));
      y -= 14;
    }
    pageNumber += 9; y -= 10;
  }
  return items;
}
function entriesOf(items) { const entries = extractContentsEntries(items, FONTS, 612); attachStackedNumbers(entries); return entries; }

test('entries whose page numbers are set clearly larger than the others are the chapters', () => {
  const chapters = chaptersFromContentsEntries(entriesOf(page()));
  assert.deepEqual(chapters.map(chapter => chapter.label), ['The First Age', 'The Second Age', 'The Third Age', 'The Fourth Age', 'The Fifth Age', 'The Sixth Age']);
  assert.deepEqual(chapters.map(chapter => chapter.number), [5, 41, 77, 113, 149, 185]);
  assert.ok(chapters.every(chapter => chapter.numberSize === 16), 'the chapters carry the size of their page numbers');
});

test('page numbers of the same size give no hierarchy on their own: sections are not mistaken for chapters', () => {
  // All numbers 10 pt and all titles alike: the list has no chapters that can be told apart; it is 24 entries 9 pages apart,
  // which the single-level rule takes as one flat list of chapters.
  const chapters = chaptersFromContentsEntries(entriesOf(page({ chapterNumberSize: 10 })));
  assert.equal(chapters.length, 24);
});

test('a small difference in number size (jitter) does not make a style stand out', () => {
  const chapters = chaptersFromContentsEntries(entriesOf(page({ chapterNumberSize: 11 })));
  assert.equal(chapters.length, 24);
});

// Bookmarks that write the printed page in front of each title keep that number, so the reader can start a chapter
// where the book says it starts (its opener) when the bookmark itself points at the title page after it.
import { stripLeadingPageNumbers } from '../src/renderer/chapters.js';
test('the page number taken off a bookmark title is kept as the printed page', () => {
  const rows = stripLeadingPageNumbers([{ label: '6 Contents', page: 8 }, { label: '010 BEFORE SCIENCE BEGAN', page: 13 }, { label: '016 Early Metallurgy', page: 18 }]);
  assert.deepEqual(rows.map(row => [row.label, row.page, row.printed]), [['Contents', 8, 6], ['BEFORE SCIENCE BEGAN', 13, 10], ['Early Metallurgy', 18, 16]]);
  const plain = stripLeadingPageNumbers([{ label: 'One', page: 1 }, { label: 'Two', page: 2 }, { label: 'Three', page: 3 }]);
  assert.ok(plain.every(row => row.printed === undefined));
});
