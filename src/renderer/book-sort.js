// The order of All Books (the sort button beside the filter button). "title" is the alphabetical view with its letters and collections; "recent" is drawn in day sections (see reading-days.js);
// the others are one list. Books with nothing to go by (no page count yet, never opened, no time read) come last, in title order.
import { readTime } from './reading-days.js';
import { progressShare } from './read-state.js';
import { compareNames } from './collate.js';

export const SORTS = [['title', 'By Title'], ['recent', 'Recently Read'], ['pages', 'Number of Pages'], ['progress', 'Progress'], ['time', 'Time Read']];
export const sortLabel = sort => (SORTS.find(([key]) => key === sort) || SORTS[0])[1];
export const validSort = sort => SORTS.some(([key]) => key === sort) ? sort : 'title';

const pagesOf = book => { const pages = Number(book?.pageCount); return Number.isFinite(pages) && pages > 0 ? pages : 0; };
const progressOf = progressShare;   // (a book that is read is all of it)
const secondsOf = book => Math.max(0, Number(book?.readSeconds) || 0);
const titleOf = book => String(book?.title || book?.filename || '');
const byTitle = (a, b) => compareNames(titleOf(a), titleOf(b));
// Largest first, books with nothing (0) last.
const biggestFirst = value => (a, b) => (value(a) === 0) - (value(b) === 0) || value(b) - value(a);

// The same, the other way round (1.9.83): smallest first, books with nothing (0) still last.
const smallestFirst = value => (a, b) => (value(a) === 0) - (value(b) === 0) || value(a) - value(b);
// Each order has a first direction (the arrow points down: By Title A to Z, Recently Read newest first, Number of Pages fewest first, Progress and Time Read most first) and, with reverse on, the other. Books with nothing to go by come last either way, in title order.
export function sortBooks(books, sort, reverse = false) {
  const list = books.slice(), sign = reverse ? -1 : 1;
  if (sort === 'pages') return list.sort((a, b) => (reverse ? biggestFirst(pagesOf) : smallestFirst(pagesOf))(a, b) || byTitle(a, b));
  if (sort === 'progress') return list.sort((a, b) => (reverse ? smallestFirst(progressOf) : biggestFirst(progressOf))(a, b) || sign * (pagesOf(b) * progressOf(b) - pagesOf(a) * progressOf(a)) || byTitle(a, b));
  if (sort === 'time') return list.sort((a, b) => (reverse ? smallestFirst(secondsOf) : biggestFirst(secondsOf))(a, b) || sign * (readTime(b) - readTime(a)) || byTitle(a, b));
  if (sort === 'recent') return list.sort((a, b) => (reverse ? smallestFirst(readTime) : biggestFirst(readTime))(a, b) || byTitle(a, b));
  return list.sort((a, b) => sign * byTitle(a, b));
}
// The arrow beside the order that is on: down for the first direction, up for the other.
export const sortArrow = reverse => (reverse ? '↑' : '↓');
