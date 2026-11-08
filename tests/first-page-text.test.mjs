// Run with: node --test
// What a first page's text says about whether the page is cover art: the words counted, the title found on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, titleOnPage, titleForms, firstPageFacts, WORD_LIMIT } from '../src/renderer/first-page-text.js';

test('words are counted as words: two letters or more, or a number; punctuation and lone letters are not words', () => {
  assert.equal(countWords('DUNE\nFrank Herbert'), 3);
  assert.equal(countWords('A · B — 2'), 1);
  assert.equal(countWords(''), 0);
  assert.equal(countWords('The quick brown fox jumps over the lazy dog, and then the dog gets up and runs after the fox for a while until both are tired.'), 26, 'the lone "a" is not counted');
  assert.equal(WORD_LIMIT, 20);
});
test('the title is found on the page as a whole, as its main part, or after an "Author - " prefix; accents and case do not matter', () => {
  assert.equal(titleOnPage('Dune', 'DUNE  Frank Herbert'), true);
  assert.equal(titleOnPage('Dune', 'Frank Herbert  Chapter One'), false);
  assert.equal(titleOnPage('The Lord of the Rings: The Fellowship of the Ring', 'THE LORD OF THE RINGS  J.R.R. Tolkien'), true, 'the main title alone is enough');
  assert.equal(titleOnPage('Frank Herbert - Dune Messiah', 'DUNE MESSIAH'), true, 'the title after the author');
  assert.equal(titleOnPage('Timelines of Science (DK)', 'TIMELINES of SCIENCE'), true, 'bracketed notes are not part of the title');
  assert.equal(titleOnPage('Les Misérables', 'LES MISERABLES Victor Hugo'), true);
  assert.deepEqual(titleForms('Frank Herbert - Dune Messiah.pdf'), ['Frank Herbert - Dune Messiah', 'Frank Herbert', 'Dune Messiah']);
});
test('a title of several words needs most of them; a word read with one letter off, or a plural, still counts', () => {
  assert.equal(titleOnPage('A Brief History of Time', 'A BRIEF HISTORY OF TIME  Stephen Hawking'), true);
  assert.equal(titleOnPage('A Brief History of Time', 'A BRIEF HISTORY'), false, 'the title is not just its first words');
  assert.equal(titleOnPage('The Hunger Games', 'THE HUNGER GAME'), true, 'games/game');
  assert.equal(titleOnPage('Mastering Regular Expressions', 'MASTERlNG REGULAR EXPRESSI0NS'), true, 'what the engine misread by a letter');
  assert.equal(titleOnPage('Dune Messiah', 'DUNE'), false, 'a two-word title needs both words');
  assert.equal(titleOnPage('Dune', ''), false);
});
test('the facts the matcher reads: words, the title, the declared cover, the page count, and no text source when there is no text', () => {
  assert.deepEqual(firstPageFacts('Dune', 'DUNE Frank Herbert', { textSource: 'layer', pageCount: 412 }), { words: 3, hasTitle: true, declared: false, textSource: 'layer', pageCount: 412 });
  assert.deepEqual(firstPageFacts('Dune', '', { textSource: 'ocr', declared: true }), { words: 0, hasTitle: false, declared: true, textSource: 'none', pageCount: null });
  assert.deepEqual(firstPageFacts('Dune', 'Chapter 1', { textSource: 'ocr', pageCount: 0 }), { words: 2, hasTitle: false, declared: false, textSource: 'ocr', pageCount: null });
});
test('a decorated initial the engine missed, and an issue number written another way, do not hide the title; only sure words are counted', () => {
  assert.equal(titleOnPage('Timelines of Science', 'SMITHSONIAN IMELINES RE SCIENCE, THE VISUAL GUIDE'), true, '"IMELINES" for TIMELINES');
  assert.equal(titleOnPage('Samurai Jack 001', 'SAMURAI JACK #1'), true, 'the number is not needed');
  assert.equal(titleOnPage('Batman 1', 'BATMAN'), true);
  assert.equal(titleOnPage('Vol 3', 'Vol. 3'), true, 'a title that is only a number needs that number');
  assert.equal(titleOnPage('Vol 3', 'Vol. 4'), false);
  assert.deepEqual(firstPageFacts('Dune', 'ae DUNE lll ft Frank Herbert', { textSource: 'ocr', counted: 'DUNE Frank Herbert' }), { words: 3, hasTitle: true, declared: false, textSource: 'ocr', pageCount: null });
  assert.equal(firstPageFacts('Dune', 'ae lll', { textSource: 'ocr', counted: '' }).textSource, 'ocr', 'something was read, if nothing sure');
});
