// Run with: node --test
// The chapters of a text book (1.8.30): an EPUB, KEPUB, MOBI, AZW3, AZW or FB2 book's chapters on the scrubber are the ones its own navigation names — the
// same entries the contents panel shows — not what the chapter rules for a PDF's contents page make of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { navigationChapters, chapterDepth, looksLikeChapter } from '../src/renderer/text-chapters.js';

const rows = list => list.map(([depth, label, page]) => ({ label, page, depth, href: 'f' + page + '.html' }));

test('Don Quixote: a lone top entry (the book\'s title) holds 137 entries — every one of them is a chapter, the title is not', () => {
  const list = [[0, 'Don Quixote', 1], [1, 'Title Page', 1], [1, 'Copyright Page', 2], [1, 'Introduction', 3], [1, 'PART I', 40]];
  for (let n = 1; n <= 74; n++) list.push([1, 'CHAPTER ' + 'I'.repeat(Math.min(n, 3)) + ' - Concerning what happened next', 40 + n * 12]);
  list.push([1, 'NOTES', 950], [1, 'FOR THE BEST IN PAPERBACKS, LOOK FOR THE', 990]);
  const { chapters, sections, level } = navigationChapters(rows(list), { totalPages: 1000 });
  assert.equal(level, 1); assert.equal(chapters.length, list.length - 1); assert.equal(sections.length, 0);
  assert.equal(chapters[0].label, 'Title Page'); assert.equal(chapters[4].label, 'CHAPTER I - Concerning what happened next'); assert.equal(chapters.at(-1).label, 'FOR THE BEST IN PAPERBACKS, LOOK FOR THE');
  assert.ok(!chapters.some(chapter => chapter.label === 'Don Quixote'), 'the wrapper is not a chapter');
});

test('Winnie-the-Pooh: a flat navigation — every entry is a chapter, the introduction and the map included', () => {
  const list = [[0, 'Cover Page', 86], [0, 'Title Page', 1], [0, 'Copyright', 2], [0, 'To Her', 3], [0, 'Introduction', 4], [0, 'Map', 6], [0, 'Chapter One', 7], [0, 'Chapter Two', 15], [0, 'Chapter Three', 21], [0, 'Chapter Four', 26], [0, 'Chapter Five', 32], [0, 'Chapter Six', 42], [0, 'Chapter Seven', 52], [0, 'Chapter Eight', 63], [0, 'Chapter Nine', 74], [0, 'Chapter Ten', 84]];
  const { chapters, sections } = navigationChapters(rows(list), { totalPages: 90 });
  assert.deepEqual(chapters.map(chapter => chapter.label), list.map(([, label]) => label)); assert.deepEqual(sections, []);
});

test('parts over chapters: the chapters are the level named like chapters, the parts are marks too; sections are what lies below', () => {
  const list = [[0, 'Part One', 10], [1, 'Chapter 1', 10], [1, 'Chapter 2', 30], [1, 'Chapter 3', 50], [0, 'Part Two', 80], [1, 'Chapter 4', 80], [2, 'A section', 85], [1, 'Chapter 5', 100]];
  const { chapters, sections, level } = navigationChapters(rows(list), { totalPages: 120 });
  assert.equal(level, 1);
  assert.deepEqual(chapters.map(chapter => chapter.label), ['Part One', 'Chapter 1', 'Chapter 2', 'Chapter 3', 'Part Two', 'Chapter 4', 'Chapter 5']);
  assert.deepEqual(sections.map(section => section.label), ['A section']);
});

test('without chapter names: two parts of many entries have their chapters a level down; ten entries with sections under them are the chapters', () => {
  const parts = [[0, 'The First Book', 1], [1, 'The Boy', 1], [1, 'The Letters', 20], [1, 'The Keeper', 40], [0, 'The Second Book', 60], [1, 'The Car', 60], [1, 'The Burrow', 75]];
  assert.deepEqual(navigationChapters(rows(parts), { totalPages: 100 }).chapters.map(chapter => chapter.label), ['The First Book', 'The Boy', 'The Letters', 'The Keeper', 'The Second Book', 'The Car', 'The Burrow']);
  const textbook = [[0, 'Sound', 1], [1, 'Waves', 2], [1, 'Pitch', 8], [0, 'Light', 20], [1, 'Lenses', 22], [1, 'Colour', 30], [0, 'Heat', 40], [1, 'Flames', 42], [0, 'Motion', 60], [1, 'Speed', 61]];
  const { chapters, sections, level } = navigationChapters(rows(textbook), { totalPages: 80 });
  assert.equal(level, 0); assert.deepEqual(chapters.map(chapter => chapter.label), ['Sound', 'Light', 'Heat', 'Motion']); assert.deepEqual(sections.map(section => section.label), ['Waves', 'Pitch', 'Lenses', 'Colour', 'Flames', 'Speed']);
});

test('odds and ends: no navigation, one entry, entries beyond the book\'s pages, the chapter-like names', () => {
  assert.deepEqual(navigationChapters([], { totalPages: 10 }), { chapters: [], sections: [], level: 0 });
  assert.deepEqual(navigationChapters(rows([[0, 'The whole book', 1]]), { totalPages: 10 }).chapters.map(chapter => chapter.label), ['The whole book']);
  assert.deepEqual(navigationChapters(rows([[0, 'One', 1], [0, 'Two', 5], [0, 'Lost', 0], [0, 'Beyond', 11]]), { totalPages: 10 }).chapters.map(chapter => chapter.label), ['One', 'Two']);
  assert.deepEqual(chapterDepth(rows([[0, 'Book', 1], [1, 'Part', 1], [2, 'Chapter 1', 1], [2, 'Chapter 2', 9]])), { top: 2, level: 2 }, 'two wrappers');
  for (const label of ['CHAPTER XXXIX - In which Trifaldi continues her stupendous and memorable history', 'Chapter One', 'Capítulo 3', '12. The Sea', 'XIV The Return', 'Twenty Thousand Leagues']) assert.ok(looksLikeChapter(label), label);
  for (const label of ['Title Page', 'Introduction', 'NOTES', 'The Boy Who Lived']) assert.ok(!looksLikeChapter(label), label);
});

test('wired: an EPUB and a MOBI, AZW3, AZW or FB2 book take their chapters and sections from their navigation; a PDF keeps the chapter rules', () => {
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.ok(reader.includes("import { navigationChapters } from './text-chapters.js';"));
  assert.ok(reader.includes("readerOutlineRows=epubRows;{const {chapters,sections}=navigationChapters(epubRows,{totalPages:readerPageCount});setReaderChapters(chapters,sections);}"), 'an EPUB');
  assert.ok(reader.includes("readerOutlineRows=tocRows;{const {chapters,sections}=navigationChapters(tocRows,{totalPages:readerPageCount});setReaderChapters(chapters,sections);}"), 'a foliate book');
  assert.equal(reader.split('chaptersFromOutline(').length - 1, 4, 'the chapter rules stay for a PDF\'s bookmarks and outline');
  assert.ok(reader.includes("sectionsFromOutline(rows,{totalPages:readerPageCount})"));
});
