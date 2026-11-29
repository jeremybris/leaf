// Collections: books whose names begin the same way and carry a number are one series. The name of the series
// is the part of the title before its first number ("Bart Simpson 002 (2000)" and "Bart Simpson 003 (2001) 34p
// (c2c)" both begin "Bart Simpson", so they are the "Bart Simpson" collection); whatever follows the number
// (years, page counts, release tags) does not matter. Names that differ before the number stay apart ("Batman:
// The Dark Knight 1" is not part of "Batman"), a title without a number is a book on its own (unless a dash
// gives it a subtitle, see below), and a series of one is not a series.
//
// A year (1900 up to next year) standing on its own is the year the book came out, not part of the name, so
// "Batman (2016) 001" is still "Batman". A number that starts the name orders files ("01 - Batman"): the name
// is what follows it.

import { compareNames } from './collate.js';

const LAST_YEAR = new Date().getFullYear() + 1;
const isYear = text => /^\d{4}$/.test(text) && Number(text) >= 1900 && Number(text) <= LAST_YEAR;
// A year on its own: bare ("Samurai Jack 005 2014"), in brackets ("(2014)", "[2013]") or with a month ("2014-06").
const YEAR_TOKEN = /(^|[\s_\-–—(\[])(?:\(\s*|\[\s*)?((?:19|20)\d\d)(?:[-–—/.]\d{1,2}(?:[-–—/.]\d{1,2})?)?(?:\s*\)|\s*\])?(?=$|[\s_\-–—)\],.:;])/g;
// A number that orders files at the start of a name: "01 - Batman", "1. Batman", "#3 Batman".
const LEADING_NUMBER = /^\s*#?\s*\d{1,4}(?:[.,]\d{1,3})?\s*[-–—.:)\]]?\s*/;
// Words that introduce a number and are not part of the name: "Saga Vol. 3", "The Walking Dead #12", "North & South - Part 1".
const TRAILING_MARKER = /(?:^|[\s\-–—:#(\[])(?:vol(?:ume)?|v|no|nr|number|issue|chapter|ch|part|pt|book|bk|episode|ep|tome)\.?\s*$/i;

// Years are taken out of a title before it is looked at.
export function withoutYears(title) {
  return String(title || '').replace(YEAR_TOKEN, (match, before, year) => isYear(year) ? before + ' ' : match);
}

export function displayTitle(book) {
  const title = String(book?.title || '').trim();
  if (title) return title;
  return String(book?.filename || '').replace(/\.[a-z0-9]{1,5}$/i, '').trim();
}

const cleanTitle = title => withoutYears(String(title || '').replace(/[_]+/g, ' ')).replace(/\s+/g, ' ').trim();
const trimEdges = text => String(text || '').replace(/^[\s\-–—:;,.#]+|[\s\-–—:;,.#]+$/g, '').trim();

// The name shown for a series: bracketed notes (release tags such as "(Digital)") are not part of it.
export const seriesDisplayName = name => trimEdges(String(name || '').replace(/\s*(?:\([^()]*\)|\[[^\]]*\])/g, ' ').replace(/\s+/g, ' ')) || trimEdges(name);

// Books with the same key share a name: case, punctuation and bracketed tags are set aside.
export const seriesKey = name => seriesDisplayName(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// The part of a title before its first number, tidied: the name of the series a numbered book belongs to.
// Null when the title has no number, or nothing but a number.
export function leadingName(title) {
  let text = cleanTitle(title);
  if (!/\d/.test(text)) return null;
  const lead = LEADING_NUMBER.exec(text);
  if (lead && lead[0].length < text.length) text = text.slice(lead[0].length);
  const index = text.search(/\d/);
  let name = index < 0 ? text : text.slice(0, index);
  name = trimEdges(name.replace(TRAILING_MARKER, ' '));
  name = trimEdges(name.replace(/[(\[{]\s*$/, ''));   // a bracket the number sat in ("Batman (" from "Batman (#1)")
  name = seriesDisplayName(name);
  return name && /\p{L}/u.test(name) ? name : null;
}

// A subtitle after a dash ("Star Wars Age of Republic - Obi-Wan Kenobi Full"): the part before the dash names the
// series the book belongs to, even when the title carries no number.
const SUBTITLE_SEPARATOR = /\s+[-–—]\s+/;
export function seriesFromSubtitle(title) {
  const text = cleanTitle(title), index = text.search(SUBTITLE_SEPARATOR);
  if (index <= 0) return null;
  const head = seriesDisplayName(text.slice(0, index));
  return head && /\p{L}/u.test(head) ? head : null;
}

// The name of the series a book belongs to, or null for a book that stands alone.
export const seriesNameOf = title => leadingName(title) || seriesFromSubtitle(title);

// A book is sorted by the sort title set in the book editor, or by its title when there is none.
export const sortTitleOf = book => String(book?.sortTitle || '').trim() || displayTitle(book);

// The series a book belongs to, or null for a book that stands alone: {key, name}. A collection named in the book
// editor comes first ({explicit: true}): books given the same name are one collection, whatever their titles say.
function worksOutSeries(book) {
  const chosen = String(book?.collection || '').trim(), chosenKey = chosen ? seriesKey(chosen) : '';
  if (chosenKey) return { key: chosenKey, name: seriesDisplayName(chosen) || chosen, explicit: true };
  const name = seriesNameOf(displayTitle(book));
  if (!name) return null;
  const key = seriesKey(name);
  return key ? { key, name } : null;
}
// The series of a book is kept with the book (for as long as its title, file name and collection are what they were): All Books asks for it of every book each time it is drawn, and it is worked out with a dozen patterns.
// Callers read the answer and do not change it.
const seriesMemo = new WeakMap();
export function seriesOf(book) {
  if (!book || typeof book !== 'object') return worksOutSeries(book);
  const hit = seriesMemo.get(book);
  if (hit && hit.collection === book.collection && hit.title === book.title && hit.filename === book.filename) return hit.value;
  const value = worksOutSeries(book);
  seriesMemo.set(book, { collection: book.collection, title: book.title, filename: book.filename, value });
  return value;
}

const byTitle = (a, b) => compareNames(sortTitleOf(a), sortTitleOf(b));

// Splits `books` into collections and the books that stand alone. `split` holds the keys of collections the
// reader has taken apart. Collections are {key, name, books} with the books in reading order.
export function groupIntoCollections(books, split = new Set()) {
  const groups = new Map(), singles = [];
  for (const book of books || []) {
    const series = seriesOf(book);
    if (!series || split.has(series.key)) { singles.push(book); continue; }
    if (!groups.has(series.key)) groups.set(series.key, { key: series.key, name: series.name, books: [], explicit: false });
    const group = groups.get(series.key);
    if (series.explicit && !group.explicit) { group.explicit = true; group.name = series.name; }
    group.books.push(book);
  }
  const collections = [];
  for (const group of groups.values()) {
    if (group.books.length < 2) { singles.push(...group.books); continue; }
    group.books.sort(byTitle);
    if (!group.explicit) group.name = seriesNameOf(displayTitle(group.books[0])) || group.name;
    collections.push(group);
  }
  return { collections, singles };
}

// The four covers shown on a collection's card: the first four books, with the first book standing in for
// any empty places when the collection is smaller.
// How the covers of a collection are fanned out (2.0.7): one of FAN_SHAPES ways, picked by the collection's own name or key, so that it looks picked at random and is the same every time the collection is drawn.
export const FAN_SHAPES = 3;
export function fanShape(key) { let sum = 0; for (const letter of String(key || '')) sum = (sum * 31 + letter.codePointAt(0)) >>> 0; return sum % FAN_SHAPES; }
export function collageBooks(collection) {
  const books = collection.books.slice(0, 4);
  while (books.length < 4) books.push(collection.books[0]);
  return books;
}

// ---- The next book of a series (reader.js: a forward turn at the very end of a book) ----
// The number a title is ordered by: its first number once the years are set aside ("Batman (2016) 003" is 3, "Saga Vol. 12" is 12, "01 - Batman" is 1, "Batman 1.5" is 1.5); null when it has none.
export function orderNumber(book) {
  const match = /\d+(?:[.,]\d+)?/.exec(cleanTitle(displayTitle(book)));
  return match ? Number(match[0].replace(',', '.')) : null;
}

// The book that follows `book` in its series, among `books` (every book that is shown): { book, last, name }. `book` is null when there is none, and `last` says it is because this is the last book of the series (and not because nothing is clear).
// Nothing follows a book that stands alone, one of a series that was taken apart (`split`), or one of a series of one. The order is the one the collection is shown in. Twins (the same number: two formats of one issue, "Batman 001" and "Batman 1") are one place.
// Where the numbers do not say plainly what comes next (no number, a year or a decimal that breaks the order: 1.5 and then 1.10) nothing follows: the book stays on its last page, as it always did. A collection named in the book editor goes by the order of its titles.
// All the numbers of a title, in order, once the years are set aside ("Naruto Vol 2 Chapter 10" is [2, 10], "S02E01" is [2, 1], "100 Bullets 3" is [100, 3]): a place in a series is the whole list, not its first number.
export function numbersOf(book) {
  return (cleanTitle(displayTitle(book)).match(/\d+(?:[.,]\d+)?/g) || []).map(text => Number(text.replace(',', '.')));
}
const compareNumbers = (a, b) => {
  for (let at = 0; at < Math.min(a.length, b.length); at++) if (a[at] !== b[at]) return a[at] < b[at] ? -1 : 1;
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1;
};
export function nextInSeries(book, books, split = new Set()) {
  const series = seriesOf(book), none = { book: null, last: false, name: '' };
  if (!series || (split && split.has(series.key))) return none;
  const members = (Array.isArray(books) ? books : []).filter(item => item && seriesOf(item)?.key === series.key);
  const list = members.some(item => item.id === book.id) ? members : [...members, book];
  if (list.length < 2) return none;
  const sorted = list.slice().sort(byTitle), at = sorted.findIndex(item => item.id === book.id);
  if (at < 0) return none;
  const explicit = list.some(item => seriesOf(item)?.explicit), name = explicit ? series.name : (seriesNameOf(displayTitle(sorted[0])) || series.name);   // (named as the collection is: by its first book)
  const result = (next, last) => ({ book: next, last, name }), after = sorted.slice(at + 1);
  if (explicit) {   // a collection named in the book editor: the order of its titles, a title that sorts as the same is the same place
    const next = after.find(item => byTitle(book, item) !== 0) || null;
    return result(next, !next);
  }
  const mine = numbersOf(book);
  if (!mine.length) return result(null, false);
  // Two ways to find the next book must agree: the smallest list of numbers above this one, and the first book after this one in the order the collection is shown in that is not a twin of it.
  let byNumber = null;
  for (const item of list) {
    if (item.id === book.id) continue;
    const numbers = numbersOf(item);
    if (numbers.length && compareNumbers(numbers, mine) > 0 && (!byNumber || compareNumbers(numbers, byNumber.numbers) < 0)) byNumber = { item, numbers };
  }
  const byOrder = after.find(item => compareNumbers(numbersOf(item), mine) !== 0) || null;
  if (!byNumber && !byOrder) return result(null, true);
  if (!byNumber || !byOrder) return result(null, false);
  return compareNumbers(numbersOf(byOrder), byNumber.numbers) === 0 ? result(byOrder, false) : result(null, false);
}
