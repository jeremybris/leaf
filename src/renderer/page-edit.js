// Edit > Delete Pages and Edit > Move Pages: which pages of a PDF stay, and in which order. Kept apart from the reader so it can be tested on its own.
// An "order" is the new book as a list: each entry is the place (1 = first page of the file) that the page had in the book before the change, so [1, 2, 3, 6, 7] is a book whose pages 4 and 5 were taken out.
import { parsePageRanges, formatPageList } from './print-pages.js';

export { formatPageList };
export const EMPTY_PAGES_MESSAGE = 'Type the pages, for example 5 or 3-6 or 1, 4, 8-9.';
// The pages of a book larger than this are not changed: the file is held in memory several times over while PDF.js rewrites it (a 500 MB book took 18 s and about 3.7 GB).
export const MAX_EDIT_BYTES = 512 * 1024 * 1024;
// The most a changed book may be (the app keeps no more: page-edits.cjs MAX_BYTES); the pictures put in a book have to leave room for it.
export const MAX_CHANGED_BYTES = 1024 ** 3;

// "7-8, 12" -> { pages: [7, 8, 12] } (each once, in order) or { error } (the message to show). The numbers are places in the file, from 1 to `total`.
export function parsePageList(text, total) {
  const source = String(text ?? '').normalize('NFKC').trim();   // (full-width digits and commas are the same as the others)
  if (!source) return { error: EMPTY_PAGES_MESSAGE };
  const result = parsePageRanges(source, { max: Math.max(0, Math.floor(Number(total)) || 0), limit: Infinity });
  return result.error && /^Type the pages to print/.test(result.error) ? { error: EMPTY_PAGES_MESSAGE } : result;
}

// Where the moved pages go, as the person says it: a page number ("before page 12") or the end of the book. "end", "last" and "the end" mean the end; a number is a page of the book or the place after its last page.
export function parseDestination(text, total) {
  const source = String(text ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!source) return { error: 'Type the page the moved pages go before, or “end”.' };
  if (/^(end|last|the end|(the )?end of (the )?book)$/.test(source)) return { before: total + 1 };
  const match = /^(\d{1,7})$/.exec(source);
  if (!match) return { error: '“' + String(text).trim() + '” is not a page number. Type a page number, or “end”.' };
  const number = Number(match[1]);
  if (number < 1 || number > total + 1) return { error: 'The book has no page ' + number + '. Type a page from 1 to ' + total + ', or “end”.' };
  return { before: number };
}

const uniqueSorted = (pages, total) => [...new Set(pages)].filter(page => Number.isInteger(page) && page >= 1 && page <= total).sort((a, b) => a - b);

// The book after the pages are taken out. A book keeps at least one page.
export function deleteOrder(total, pages) {
  const chosen = uniqueSorted(pages, total);
  if (!chosen.length) return { error: 'Choose the pages to delete.' };
  if (chosen.length >= total) return { error: 'A book needs at least one page. Leave at least one page in the book.' };
  const gone = new Set(chosen);
  const order = []; for (let page = 1; page <= total; page++) if (!gone.has(page)) order.push(page);
  return { order, pages: chosen };
}

// The book after the pages are moved in front of the page `before` (a page that is not one of them; total + 1 = the end of the book). The moved pages keep the order they had, and the pages in between move up to fill the place they left.
export function moveOrder(total, pages, before) {
  const chosen = uniqueSorted(pages, total);
  if (!chosen.length) return { error: 'Choose the pages to move.' };
  if (!Number.isInteger(before) || before < 1 || before > total + 1) return { error: 'Choose the page the moved pages go before.' };
  const moving = new Set(chosen);
  if (moving.has(before)) return { error: 'Page ' + before + ' is one of the pages being moved. Choose another page to put them before.' };
  const order = [];
  const addMoved = () => { for (const page of chosen) order.push(page); };
  for (let page = 1; page <= total; page++) { if (page === before) addMoved(); if (!moving.has(page)) order.push(page); }
  if (before === total + 1) addMoved();
  if (isIdentity(order, total)) return { error: 'The pages are already there. Choose a different place for them.' };
  return { order, pages: chosen, before };
}

// Is the book the same as before the change?
export function isIdentity(order, total) { return order.length === total && order.every((page, index) => page === index + 1); }

// The place in the new book of a page of the old one (0 when the page was taken out).
export function newPlaceOf(order, oldPage) { return order.indexOf(oldPage) + 1; }

// The page the reader opens on after the change: for an insertion the first page that was put in, for a deletion the page that took the first gap (the last page when the gap was at the end), for a move the first page that was moved.
export function landingPage(kind, order, pages) {
  if (kind === 'insert') return Math.max(1, pages[0] || 1);   // (the first picture that was put in)
  const first = pages.reduce((least, page) => Math.min(least, page), Infinity);
  if (kind === 'move') return Math.max(1, order.indexOf(first) + 1);
  return Math.max(1, Math.min(order.length, first));
}

// What PDF.js's extractPages is asked for: ONE entry. `includePages` holds the pages that stay (as runs of consecutive pages, from 0 and inclusive), `pageIndices` the place in the new book of each page that stays, taken in the order of the old book.
// Several entries would give the right order but lose the bookmarks that point across them, the links and the page labels (checked with PDF.js 5.7.284).
export function pageInfosFor(order, total) {
  const kept = [...new Set(order)].sort((a, b) => a - b), runs = [];
  for (let at = 0; at < kept.length;) { let end = at; while (end + 1 < kept.length && kept[end + 1] === kept[end] + 1) end++; runs.push([kept[at] - 1, kept[end] - 1]); at = end + 1; }
  const places = []; order.forEach((old, index) => { places[old] = index; });
  const entry = { document: null, pageIndices: kept.map(old => places[old]) };
  if (kept.length !== total) entry.includePages = runs;
  return [entry];
}

// A line for the dialog: what the change does.
export function describeChange(kind, order, total, pages, before) {
  const count = pages.length, noun = count === 1 ? 'page' : 'pages', list = formatPageList(pages);
  if (kind === 'delete') return 'Delete ' + count + ' ' + noun + ' (' + list + '). The book will have ' + order.length + (order.length === 1 ? ' page' : ' pages') + '; the pages after them move down to fill the gap.';
  const places = formatPageList(pages.map(page => newPlaceOf(order, page)));
  return 'Move ' + count + ' ' + noun + ' (' + list + ') ' + (before > total ? 'to the end of the book' : 'in front of page ' + before) + '. ' + (count === 1 ? 'It' : 'They') + ' will be ' + (count === 1 ? 'page ' : 'pages ') + places + '.';
}

// ---- Edit > Insert Pages (1.9.15). Pictures become pages of the book. The order of the pictures is the order of the numbers in their names; where they go is the person's choice.
// The numbers in the name of a picture, in the order they stand: "daw 4" -> [4]; "page 2 of 10" -> [2, 10]; "IMG_0007.jpg" -> [7]; "front cover" -> []. The extension and the folder are not part of the name.
export function numbersInName(name) {
  const base = String(name ?? '').normalize('NFKC').replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{1,5}$/, '');
  return (base.match(/\d+/g) || []).map(Number).filter(Number.isFinite);
}
// "daw 4", "sdve 5", "qwd 7" -> the order 4, 5, 7. Numbers are compared as numbers (2 before 10; 007 is 7), the first number of a name before the next one ("page 2 of 10" comes before "page 3 of 10").
function compareNumbers(a, b) {
  for (let at = 0; at < Math.min(a.length, b.length); at++) if (a[at] !== b[at]) return a[at] - b[at];
  return a.length - b.length;
}
// names: the names of the chosen pictures -> { order } (the places in `names` of the pictures, first to last) or { error, unnumbered (the names that have no number), same (groups of names that have the same numbers) }.
export function orderPictures(names) {
  const list = (Array.isArray(names) ? names : []).map(String), numbers = list.map(numbersInName);
  const unnumbered = list.filter((_name, at) => !numbers[at].length);
  if (!list.length) return { error: 'unchosen', unnumbered: [], same: [] };
  if (unnumbered.length) return { error: 'unnumbered', unnumbered, same: [] };
  const order = list.map((_name, at) => at).sort((a, b) => compareNumbers(numbers[a], numbers[b]) || a - b);
  const same = []; for (let at = 1; at < order.length; at++) { if (!compareNumbers(numbers[order[at - 1]], numbers[order[at]])) { const group = same.find(item => item.includes(list[order[at - 1]])); if (group) group.push(list[order[at]]); else same.push([list[order[at - 1]], list[order[at]]]); } }
  if (same.length) return { error: 'same', unnumbered: [], same };
  return { order };
}
export const UNCLEAR_ORDER_TITLE = 'The order of the pictures is unclear';
// What the pop-up says when the order cannot be told (orderPictures answered with an error).
export function unclearOrderMessage(result) {
  const quoted = names => names.map(name => '“' + name + '”').join(', ');
  if (result?.error === 'same') return 'It is unclear in which order the pictures should be placed in the book, because ' + result.same.map(group => quoted(group) + ' have the same number').join(' and ') + '. Give every picture a number of its own in its name (for example “page 4” and “page 5”), then choose the pictures again.';
  const some = result?.unnumbered?.length ? ' These have no number: ' + quoted(result.unnumbered) + '.' : '';
  return 'It is unclear in which order the pictures should be placed in the book, because they are not numbered.' + some + ' Put a number in the name of each picture (for example “page 4” and “page 5”), then choose them again.';
}

// Where the pictures go: in front of the page `before` (1 to total + 1; total + 1 = the end of the book). -> { before, pages (the places of the new pages in the new book), after (PDF.js's insertAfter: the index of the page they go after, -1 = at the front) } or { error }.
export function insertPlan(total, count, before) {
  if (!(count >= 1)) return { error: 'Choose the pictures to put in the book.' };
  if (!Number.isInteger(before) || before < 1 || before > total + 1) return { error: 'Choose the page the pictures go in front of.' };
  return { before, pages: Array.from({ length: count }, (_x, at) => before + at), after: before - 2, total: total + count };
}
// What PDF.js's extractPages is asked for: the book as it is, and the pictures' PDF put in after the page that comes before them (the book's bookmarks and links follow their pages; PDF.js does not keep the page labels and the Info strings of a merge: pdf-restore.js puts them back).
export function insertPageInfos(picturesBytes, before) { return [{ document: null }, { document: picturesBytes, insertAfter: before - 2 }]; }

// A line for the dialog.
export function describeInsert(count, total, before) {
  const noun = count === 1 ? 'picture' : 'pictures', places = formatPageList(Array.from({ length: count }, (_x, at) => before + at));
  return 'Insert ' + count + ' ' + noun + ' ' + (before > total ? 'at the end of the book' : 'in front of page ' + before) + '. ' + (count === 1 ? 'It' : 'They') + ' will be ' + (count === 1 ? 'page ' : 'pages ') + places + '.';
}
