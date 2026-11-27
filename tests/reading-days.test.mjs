// Run with: node --test
// "Reading now": most recently read first, a section for each day (local time), newest day first.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readingDays, dayLabel, dayKey, readTime } from '../src/renderer/reading-days.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const at = (month, day, hour = 12, minute = 0, year = 2026) => new Date(year, month - 1, day, hour, minute).getTime();
const book = (id, lastOpenedAt, progressAt) => ({ id, lastOpenedAt, progress: progressAt ? { value: .3, updatedAt: progressAt } : { value: .3 } });
const NOW = at(10, 3, 15);

test('books are sections by day, the newest day first, and inside a day the book read last first', () => {
  const days = readingDays([book('a', at(10, 2, 9)), book('b', at(10, 3, 8)), book('c', at(10, 2, 22)), book('d', at(10, 3, 14)), book('e', at(9, 30, 23, 59))], NOW);
  assert.deepEqual(days.map(day => [day.label, day.books.map(b => b.id)]), [['Saturday, October 3', ['d', 'b']], ['Friday, October 2', ['c', 'a']], ['Wednesday, September 30', ['e']]]);
});

test('the day changes at local midnight, not at 24 hours', () => {
  const days = readingDays([book('late', at(10, 2, 23, 59)), book('early', at(10, 3, 0, 1))], NOW);
  assert.deepEqual(days.map(day => day.books.map(b => b.id)), [['early'], ['late']]);
  assert.notEqual(dayKey(at(10, 2, 23, 59)), dayKey(at(10, 3, 0, 1)));
});

test('a book\'s time is when it was opened, else when its progress was saved; a book with neither goes last in a section of its own', () => {
  assert.equal(readTime(book('x', 5, 9)), 5); assert.equal(readTime(book('x', 0, 9)), 9); assert.equal(readTime({ id: 'x' }), 0);
  const days = readingDays([{ id: 'never', progress: { value: .2 } }, book('saved', 0, at(10, 1, 10)), book('opened', at(10, 3, 9))], NOW);
  assert.deepEqual(days.map(day => [day.label, day.books.map(b => b.id)]), [['Saturday, October 3', ['opened']], ['Thursday, October 1', ['saved']], ['Earlier', ['never']]]);
});

test('a day in another year names the year; none is made up for an empty list; the input is not changed', () => {
  assert.equal(dayLabel(at(12, 25, 10, 0, 2025), NOW), 'Thursday, December 25, 2025'); assert.equal(dayLabel(at(10, 2, 10), NOW), 'Friday, October 2');
  assert.deepEqual(readingDays([], NOW), []);
  const input = [book('a', at(10, 1)), book('b', at(10, 3))], copy = input.slice(); readingDays(input, NOW); assert.deepEqual(input, copy);
});

test('books read at the same moment keep the order they came in', () => {
  assert.deepEqual(readingDays([book('1', at(10, 3, 9)), book('2', at(10, 3, 9)), book('3', at(10, 3, 9))], NOW)[0].books.map(b => b.id), ['1', '2', '3']);
});

test('wired: only the Reading now view is drawn this way, with the same section look as All Books', () => {
  const src = read('../src/renderer/src.js');
  assert.match(src, /import \{ readingDays \} from '\.\/reading-days\.js';/);
  assert.ok(src.includes("else if(state.view==='Reading'){renderReadingByDay(visible);}else if(overview){"), 'the Reading view, and no other, gets the day sections');
  const draw = src.slice(src.indexOf('function daySections'), src.indexOf('function renderAlphabeticalBooks'));
  assert.match(draw, /readingDays\(books,Date\.now\(\),unknownLabel,oldestFirst\)/); assert.match(draw, /daySections\(books,'Earlier'\)/); assert.match(draw, /section\.className='alphabet-section reading-day'/); assert.match(draw, /heading\.textContent=day\.label/); assert.match(draw, /grid\.className='shelf alphabet-book-grid'/);
  assert.match(read('../docs/DETAILS.md'), /- Reading now\. The Reading now tab lists the books being read with the one read most recently first, in a section for each day/);
});
