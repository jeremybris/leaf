// Run with: node --test
// Scoring a book against catalogue candidates, and folding the kept candidates into one record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { score, subjectOf, merge, agreement, matchBook } = require('../src/main/metadata/match.cjs');
const { candidate } = require('../src/main/metadata/providers.cjs');

const book = { title: 'Dune', author: 'Frank Herbert', format: 'EPUB', pageCount: 412, isbn: '' };
const right = candidate({ source: 'google', sourceName: 'Google Books', title: 'Dune', authors: ['Frank Herbert'], publisher: 'Ace', releaseDate: '1965-08-01', pageCount: 412, isbn: '9780441013593', description: 'x'.repeat(300), genres: ['Fiction / Science Fiction'], coverUrl: 'https://img/dune.jpg', rating: { stars: 4.3, count: 1200, url: 'https://g' } });
const wrongAuthor = candidate({ source: 'openlibrary', sourceName: 'Open Library', title: 'Dune', authors: ['Someone Else'], pageCount: 410 });
const other = candidate({ source: 'apple', sourceName: 'Apple Books', title: 'Dune Messiah', authors: ['Frank Herbert'], pageCount: 256 });

test('the right record is accepted, a wrong author or another book is not', () => {
  const subject = subjectOf(book);
  assert.equal(subject.kind, 'book'); assert.deepEqual(subject.authors, ['Frank Herbert']);
  assert.equal(score(subject, right).accepted, true);
  assert.equal(score(subject, wrongAuthor).accepted, false);
  assert.equal(score(subject, other).accepted, false);
  assert.ok(score(subject, right).value > score(subject, other).value);
});
test('an ISBN that agrees is decisive, one that disagrees rules the record out', () => {
  const subject = subjectOf({ ...book, isbn: '0441013597' });
  assert.equal(score(subject, candidate({ source: 'x', title: 'Dune: 50th Anniversary Edition', authors: [], isbn: '9780441013593' })).accepted, true);
  assert.equal(score(subject, candidate({ source: 'x', title: 'Dune', authors: ['Frank Herbert'], isbn: '9780000000002' })).accepted, false);
});
test('without an author the title must be nearly exact', () => {
  const subject = subjectOf({ title: 'Dune', format: 'PDF' });
  assert.equal(score(subject, candidate({ source: 'x', title: 'Dune', authors: ['Frank Herbert'] })).accepted, true);
  assert.equal(score(subject, candidate({ source: 'x', title: 'Dune Messiah', authors: ['Frank Herbert'] })).accepted, false);
});
test('comics are told from books by their format', () => {
  assert.equal(subjectOf({ title: 'Batman 001 (2016)', format: 'CBZ' }).kind, 'comic');
  assert.equal(subjectOf({ title: 'Batman 001 (2016)', format: 'CBZ' }).year, 2016);
});
test('merging takes the best record first and fills the blanks from the others, ratings ordered by trust', () => {
  const subject = subjectOf(book);
  const amazon = candidate({ source: 'amazon', sourceName: 'Amazon', title: 'Dune', authors: ['Frank Herbert'], coverUrl: 'https://img/amazon.jpg', rating: { stars: 4.7, count: 90000, url: 'https://a' } });
  const goodreads = candidate({ source: 'goodreads', sourceName: 'Goodreads', title: 'Dune', authors: ['Frank Herbert'], description: 'y'.repeat(900), genres: ['Classics', 'Science Fiction'], rating: { stars: 4.26, count: 1300000, url: 'https://gr' } });
  const kept = [right, amazon, goodreads].map(item => ({ ...item, score: score(subject, item) }));
  agreement(kept);
  const merged = merge(subject, kept[0], kept);
  assert.equal(merged.publisher, 'Ace'); assert.equal(merged.releaseDate, '1965-08-01'); assert.equal(merged.isbn, '9780441013593');
  assert.equal(merged.description, 'x'.repeat(300), 'the best record keeps its own proper description');
  assert.deepEqual(merged.rating, { source: 'amazon', sourceName: 'Amazon', stars: 4.7, count: 90000, url: 'https://a' });
  assert.deepEqual(merged.ratings.map(rating => rating.source), ['amazon', 'goodreads', 'google']);
  assert.ok(merged.genres.includes('Science Fiction') && merged.genres.includes('Classics'));
  assert.equal(merged.covers[0].source, 'Google Books', 'catalogue covers come before shop covers');
});
test('matchBook asks the providers it is given and reports the best or nothing', async () => {
  const good = { id: 'one', kinds: ['book'], search: async () => [right, other] }, silent = { id: 'two', kinds: ['book'], search: async () => { throw new Error('down'); } };
  const found = await matchBook(book, { providers: [good, silent] });
  assert.equal(found.matched, true); assert.equal(found.best.source, 'google'); assert.equal(found.failures.length, 1);
  const none = await matchBook({ title: 'Something Else Entirely', author: 'Nobody', format: 'PDF' }, { providers: [good] });
  assert.equal(none.matched, false); assert.equal(none.considered.length, 2);
});
test('an author taken from the file name that the catalogues contradict is set aside for a title-only match', async () => {
  const provider = { id: 'p', kinds: ['book'], search: async ctx => ctx.author ? [] : [right] };
  const found = await matchBook({ title: 'Dune', author: 'Part One', format: 'EPUB' }, { providers: [provider] });
  assert.equal(found.matched, true); assert.equal(found.subject.authorDropped, true);
  const typed = await matchBook({ title: 'Dune', author: 'Part One', authorEdited: true, format: 'EPUB' }, { providers: [provider] });
  assert.equal(typed.matched, false, 'an author the person typed is kept');
});
