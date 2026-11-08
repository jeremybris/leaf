// Run with: node --test
// The text helpers of the metadata matcher: titles and names compared the way catalogues write them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const text = require('../src/main/metadata/text.cjs');

test('titles match across subtitles, editions and punctuation', () => {
  assert.ok(text.titleSimilarity('Dune', 'Dune (Dune Chronicles, Book 1)') >= 0.9);
  assert.ok(text.titleSimilarity('The Four Testaments', 'Four Testaments: Tao Te Ching, Analects, Dhammapada, Bhagavad Gita') >= 0.8);
  assert.ok(text.titleSimilarity('Timelines of Science [DK] (z-lib)', 'Timelines of Science') >= 0.95);
  assert.ok(text.titleSimilarity('Harry Potter and the Philosopher’s Stone', "Harry Potter and the Philosopher's Stone") >= 0.99);
  assert.ok(text.titleSimilarity('Batman 1', 'Batman 2') < 0.6, 'different numbers are different books');
  assert.ok(text.titleSimilarity('The Hobbit', 'The Silmarillion') < 0.5);
});
test('authors match across name order and initials, not across families', () => {
  assert.equal(text.authorSimilarity('Brian Arthur Brown', 'Brown, Brian Arthur'), 1);
  assert.ok(text.authorSimilarity('J. R. R. Tolkien', 'J.R.R. Tolkien') >= 0.9);
  assert.ok(text.authorSimilarity('Brian Brown', 'B. A. Brown') >= 0.85);
  assert.equal(text.authorSimilarity('Brian Brown', 'Dan Brown') < 0.7, true);
  assert.equal(text.authorSimilarity('Frank Herbert', 'Ursula Le Guin'), 0);
  assert.equal(text.authorsSimilarity(['Frank Herbert'], ['Herbert, Frank', 'Someone Else']), 1);
  assert.equal(text.authorsSimilarity([], ['Frank Herbert']), null);
});
test('years, ISBNs and genres are tidied', () => {
  assert.equal(text.yearOf('2013-05-01'), 2013); assert.equal(text.yearOf('May 2013'), 2013); assert.equal(text.yearOf(''), null); assert.equal(text.yearOf('12345'), null);
  assert.equal(text.isbn13('0-316-76948-7'), '9780316769488'); assert.equal(text.isbn13('9780316769488'), '9780316769488'); assert.equal(text.isbn13('nope'), '');
  assert.deepEqual(text.tidyGenres(['Fiction / Fantasy / Epic', 'Fiction', 'fantasy', 'Science Fiction & Fantasy']), ['Fantasy', 'Epic', 'Science Fiction & Fantasy']);
  assert.equal(text.htmlToText('<p>One &amp; <b>two</b></p><p>Three</p>'), 'One & two\nThree');
  assert.equal(text.cleanTitle('Dune (Unabridged) [Kindle Edition]'), 'Dune');
});
