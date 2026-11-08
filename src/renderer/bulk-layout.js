// "Change reading orientation for all books" (1.9.11): on the ⋮ menu of a collection (a series Leaf formed, or one of the person's) a pop-up lets the person choose a reading orientation for every book in it. The ten
// orientations a person can choose are listed here as the reader's list has them (not Puzzle Book, which a book is shown in only when it was found to be a puzzle book, and not the scrolling layout, which is never saved);
// the rest are plain rules for the pop-up (which one to start on, what to tell the person) and for sending the choice (the books of a shared library are changed on the host, one by one).
export const ORIENTATIONS = [
  ['single-fit', '1 Page - Fit Both'], ['single-height', '1 Page - Fit to Height'], ['single-width', '1 Page - Fit to Width'], ['manga-single-fit', '1 Page - Fit Both Manga'], ['manga-single-height', '1 Page - Fit to Height Manga'], ['manga-single-width', '1 Page - Fit to Width Manga'],
  ['spread', '2 Pages'], ['spread-offset', '2 Pages - Offset'], ['manga', '2 Pages - Manga'], ['manga-offset', '2 Pages - Manga Offset'],
  ['reading-mode', 'Animation Mode'], ['manga-reading-mode', 'Animation Mode - Manga'],
];
export const orientationLabel = value => (ORIENTATIONS.find(([key]) => key === value) || [value, String(value || '')])[1];
export const isOrientation = value => ORIENTATIONS.some(([key]) => key === value);

// The orientation to start the pop-up on: the one every book was given (chosen: layoutSet), when they all agree; '' when they do not, or when a book was never given one (what it shows is the library's default).
export function commonOrientation(books) {
  const list = (books || []).filter(Boolean);
  if (!list.length || !list.every(book => book.layoutSet === true && isOrientation(book.layout))) return '';
  return list.every(book => book.layout === list[0].layout) ? list[0].layout : '';
}

// A book of a shared library: its id begins with h and its orientation is kept by the host (for this computer's profile).
export const isHostBookId = id => /^h[a-f0-9]{8,64}$/.test(String(id || ''));
// The ids of the books, none twice, as the computer that has the library changes them (`local`) and as the host does (`hosted`).
export function splitBookIds(books) {
  const seen = new Set(), local = [], hosted = [];
  for (const book of books || []) { const id = book && book.id; if (!id || seen.has(id)) continue; seen.add(id); (isHostBookId(id) ? hosted : local).push(id); }
  return { local, hosted };
}

// The Animation Modes read a page picture by picture: a text book (EPUB, KEPUB, MOBI, AZW3, AZW, FB2) has none, and the reader shows it in Fit to Height (the choice is kept, and used if the book ever is a PDF or a comic).
const TEXT_FORMATS = new Set(['EPUB', 'KEPUB', 'MOBI', 'AZW3', 'AZW', 'FB2']);
// What to tell the person about the choice, under the list ('' when there is nothing to say).
export function orientationNote(books, value) {
  if (value !== 'reading-mode' && value !== 'manga-reading-mode') return '';
  const text = (books || []).filter(book => TEXT_FORMATS.has(String(book.format || '').toUpperCase())).length;
  return text ? (text === 1 ? '1 book is a text book' : text + ' books are text books') + ' and ' + (text === 1 ? 'has' : 'have') + ' no pages to read picture by picture: ' + (text === 1 ? 'it' : 'they') + ' will show in Fit to Height.' : '';
}

// The sentence for the toast when it is done: how many books were changed to what, and how many could not be.
export function changeSummary(label, changed, failed) {
  const done = changed === 1 ? '1 book' : changed + ' books';
  if (!changed && failed) return 'No book could be changed' + (failed === 1 ? ' (1 book could not be reached).' : ' (' + failed + ' books could not be reached).');
  return 'Reading orientation of ' + done + ' changed to ' + label + '.' + (failed ? ' ' + (failed === 1 ? '1 book' : failed + ' books') + ' could not be changed.' : '');
}
