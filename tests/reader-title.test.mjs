// Run with: node --test
// The title in the reader's top bar: at most 26 characters, then "..." in place of the rest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readerTitle, READER_TITLE_LIMIT } from '../src/renderer/reader-title.js';

test('a title of 26 characters or fewer is shown whole', () => {
  assert.equal(READER_TITLE_LIMIT, 26);
  assert.equal(readerTitle('Dune'), 'Dune');
  assert.equal(readerTitle('The Elder Scrolls V Skyrim'), 'The Elder Scrolls V Skyrim');   // exactly 26
  assert.equal(readerTitle('The Elder Scrolls V Skyrim').length, 26);
  assert.equal(readerTitle('a'.repeat(26)), 'a'.repeat(26));
});

test('a title of 27 characters or more keeps its first 26 and ends in "..."', () => {
  assert.equal(readerTitle('a'.repeat(27)), 'a'.repeat(26) + '...');
  assert.equal(readerTitle('Elder Scrolls V Skyrim Special Edition eGuide'), 'Elder Scrolls V Skyrim Spe...');
  assert.equal(readerTitle('Elder Scrolls V Skyrim Special Edition eGuide').length, 29);
  assert.equal(readerTitle('Harry Potter and the Philosopher’s Stone'), 'Harry Potter and the Philo...');
  assert.equal(readerTitle('Harry Potter and the Philo').length, 26);
});

test('the 26 characters are counted as a reader sees them (accents and emoji are not cut in half)', () => {
  const accented = 'é'.repeat(30);                       // 30 letters "é" written as e + combining accent
  assert.equal(readerTitle(accented), 'é'.repeat(26) + '...');
  const emoji = '\u{1F4D6}'.repeat(30);                        // 30 books, two UTF-16 units each
  assert.equal(readerTitle(emoji), '\u{1F4D6}'.repeat(26) + '...');
  assert.equal(readerTitle('\u{1F4D6}'.repeat(26)), '\u{1F4D6}'.repeat(26));
});

test('odd input: empty, missing, stray white space', () => {
  assert.equal(readerTitle(''), '');
  assert.equal(readerTitle(undefined), '');
  assert.equal(readerTitle(null), '');
  assert.equal(readerTitle(12345), '12345');
  assert.equal(readerTitle('   Dune   \n Messiah  '), 'Dune Messiah');
});
