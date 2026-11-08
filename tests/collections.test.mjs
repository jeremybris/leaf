// Run with: node --test tests/
// Collections named in the book editor, and the sort title.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupIntoCollections, seriesOf, sortTitleOf } from '../src/renderer/collections.js';

const book = (id, title, extra = {}) => ({ id, title, filename: title + '.pdf', ...extra });

test('books given the same collection name are one collection, whatever their titles say', () => {
  const books = [book('a', 'The Princess and the Goblin', { collection: 'Fairy Tales' }), book('b', 'Sleeping Beauty', { collection: ' fairy  tales ' }), book('c', 'Moby Dick')];
  const { collections, singles } = groupIntoCollections(books);
  assert.equal(collections.length, 1);
  assert.equal(collections[0].name, 'Fairy Tales');
  assert.deepEqual(collections[0].books.map(item => item.id).sort(), ['a', 'b']);
  assert.deepEqual(singles.map(item => item.id), ['c']);
});

test('a collection of one is not shown as a collection', () => {
  const { collections, singles } = groupIntoCollections([book('a', 'Alone', { collection: 'Nobody Else' })]);
  assert.equal(collections.length, 0);
  assert.equal(singles.length, 1);
});

test('a chosen collection joins the automatic series of the same name, and keeps its own name', () => {
  const books = [book('a', 'Bart Simpson 001'), book('b', 'Bart Simpson 002'), book('c', 'Something Else', { collection: 'Bart Simpson' })];
  const { collections } = groupIntoCollections(books);
  assert.equal(collections.length, 1);
  assert.equal(collections[0].books.length, 3);
  assert.equal(collections[0].name, 'Bart Simpson');
});

test('a book without a chosen collection is grouped by its title as before', () => {
  assert.equal(seriesOf(book('a', 'Saga Vol. 1')).name, 'Saga');
  assert.equal(seriesOf(book('a', 'Saga Vol. 1')).explicit, undefined);
  assert.equal(seriesOf(book('b', 'Moby Dick')), null);
});

test('books inside a collection follow their sort titles', () => {
  const books = [book('a', 'The Zebra', { collection: 'Animals', sortTitle: 'Zebra, The' }), book('b', 'An Apple', { collection: 'Animals', sortTitle: 'Apple' }), book('c', 'Mouse', { collection: 'Animals' })];
  const [collection] = groupIntoCollections(books).collections;
  assert.deepEqual(collection.books.map(item => item.id), ['b', 'c', 'a']);
});

test('the sort title is the title when none is set', () => {
  assert.equal(sortTitleOf(book('a', 'The Book')), 'The Book');
  assert.equal(sortTitleOf(book('a', 'The Book', { sortTitle: '  Book, The ' })), 'Book, The');
  assert.equal(sortTitleOf({ filename: 'Loose File.epub' }), 'Loose File');
});
