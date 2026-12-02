'use strict';
// Marked up copies: the new file the reader writes beside a PDF when a book with pen markings is closed and "Yes" is chosen
// ("<name> (with pen markings).pdf", then "<name> (with pen markings 2).pdf" and so on when that name is taken), and beside a
// text book (an EPUB, KEPUB, MOBI, AZW3, AZW or FB2) as soon as it is annotated ("<name> (with annotations).epub"; see
// annotation-copies.cjs for what the copy carries).
//
// While such a copy is in the library it stands in for the original: it takes over the original's title, author, cover and reading state, and the
// original is left out of what the library shows (see clientBooks in main.cjs), so a book never appears twice. The ⋮ menu of the copy's cover can open its
// folder and remove it ("Remove local copy"); removing it brings the original back. Only Node's built-in modules are used.
const path = require('node:path');

const COPY_NAME = /^(.+) \((?:with (?:pen markings|annotations)|in colour)(?: (\d+))?\)(\.(?:pdf|cbz|jpe?g|png|webp|kepub\.epub|epub|kepub|mobi|azw3|azw|fb2))$/i;   // ("(in colour)": a whole book coloured, 1.8.87 — colour-copies.cjs)
const at = (file, name) => path.dirname(file).toLowerCase() + '\u0000' + name.toLowerCase();
const clone = value => (value !== null && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value);

// The name of the copy of a book file; n = 1 is the plain name, 2 and up are used when the earlier ones are taken. A PDF's copy is a .pdf and a picture's copy keeps its extension
// (`extension` names another one: a GIF that was turned is saved as a PNG); a text book's copy keeps its extension too, a ".kepub.epub" whole. `kind` is what the copy
// carries: 'pen markings' (the default), 'annotations', or 'colour' ("<name> (in colour).cbz": every page coloured, 1.8.87).
function markedUpCopyName(originalFilename, n = 1, extension = '', kind = 'pen markings') {
  const name = String(originalFilename || ''), own = /(\.kepub\.epub|\.[A-Za-z0-9]{1,8})$/i.exec(name), stem = own ? name.slice(0, -own[1].length) : name;
  const ext = extension ? '.' + String(extension).replace(/^\./, '').toLowerCase() : own ? own[1].toLowerCase() : '.pdf';
  return stem + (kind === 'colour' ? ' (in colour' : ' (with ' + (kind === 'annotations' ? 'annotations' : 'pen markings')) + (n > 1 ? ' ' + n : '') + ')' + ext;
}
// The file name a copy was made from, or null when the name is not a copy's ("A (with pen markings 2).pdf" -> "A.pdf").
function originalNameOfCopy(filename) {
  const match = COPY_NAME.exec(String(filename || ''));
  return match ? match[1] + match[3].toLowerCase() : null;
}
const isMarkedUpCopyName = filename => originalNameOfCopy(filename) !== null;

// What a copy takes over from its original: the details that make it the same book (an edit the copy already carries is kept).
function applyOriginalMetadata(copy, original) {
  for (const [key, edited] of [['title', 'titleEdited'], ['author', 'authorEdited'], ['isbn', 'isbnEdited'], ['genres', 'genresEdited']])
    if (!copy[edited] && original[key] !== undefined) { copy[key] = clone(original[key]); copy[edited] = true; }
  for (const key of ['description', 'cover', 'sortTitle', 'releaseDate', 'tagline', 'publication', 'collection', 'customCover', 'coverStamp', 'metadataChecked'])
    if (!copy[key] && original[key]) copy[key] = original[key];
  for (const key of ['authors', 'countries'])
    if ((!Array.isArray(copy[key]) || !copy[key].length) && Array.isArray(original[key]) && original[key].length) copy[key] = [...original[key]];
  return copy;
}
const mangaVerdict = value => value === 'yes' || value === 'no';
const READING_STATE = ['status', 'favorite', 'favoriteAt', 'progress', 'lastOpenedAt', 'readSeconds', 'annotations', 'text'];
// The record a new copy starts with (the scan fills in the rest from the file): the original's details and reading state.
function copyRecord(original, copyPath) {
  const record = { path: copyPath, markedUpFrom: original.path };
  for (const key of [...READING_STATE, 'pageCount', 'layout', 'layoutSet', 'layoutAt']) if (original[key] !== undefined) record[key] = clone(original[key]);
  if (mangaVerdict(original.manga)) { record.manga = original.manga; if (original.mangaManual === true) record.mangaManual = true; }   // (2.0.14: Manga or not is the book's, not the file's: a coloured copy is not black and white, and would be found Not Manga)
  if (isDownloadedBook(original)) record.downloaded = true;   // (the copy of a book that was downloaded stands in for it: it is a book that has a copy saved here too)
  return applyOriginalMetadata(record, original);
}
// A book that was downloaded from a shared library, or a copy made from such a book (it carries `downloaded` instead of the link to the host, which belongs to the downloaded file).
const isDownloadedBook = book => Boolean(book && (book.downloadedFrom || book.downloaded === true));
// The record a book that was DOWNLOADED from a shared library starts with (the scan fills in the rest from the file): the host's details and reading state, and where it came from. It is a marked up copy of the
// host's book in the sense that it stands in for it in the list; its original is not a file of this computer, so there is no markedUpFrom.
function downloadedCopyRecord(hostBook, copyPath, hostName) {
  const record = { path: copyPath, downloadedFrom: { id: String(hostBook.hostId || ''), name: String(hostName || '').slice(0, 80), folder: String(hostBook.folder || '').slice(0, 500) } };   // (the folder the host keeps the book in: a download stays there, see hostPlaced in main.cjs)
  for (const key of [...READING_STATE, 'pageCount', 'layout', 'layoutSet', 'layoutAt']) if (hostBook[key] !== undefined) record[key] = clone(hostBook[key]);
  // (2.0.14) Manga or not, as the host has it: there the book may be in a folder called Manga, or have been found Manga before it was coloured; the downloaded file is in neither case (it is in "Downloaded from ...", and may be in colour).
  if (mangaVerdict(hostBook.manga)) { record.manga = hostBook.manga; record.mangaFromHost = hostBook.manga; }
  return applyOriginalMetadata(record, hostBook);
}
// The reading state a copy hands back to its original when it is removed, so the book keeps the page and favourite it had.
function readingStateOf(copy) {
  const state = {};
  for (const key of READING_STATE) if (copy[key] !== undefined) state[key] = clone(copy[key]);
  return state;
}

// Sets book.markedUpCopies (file paths of the copies made from a book) and book.markedUpFrom (the original a copy was made from) on the books that have them,
// and removes both from the ones that do not. A link is known when it was recorded when the copy was written, or when a file named like a copy sits beside the
// original: copies made before that was recorded, copies found by a scan, and (diskCopies: paths of such files that are not in the list, for instance because
// they were taken out of the library) copies left out of the library. Files that no longer exist (exists(file) is false) are dropped. The first time a
// copy is found only by its name, it takes over its original's details. Returns how many books have a copy.
function linkMarkedUpCopies(books, exists = () => true, diskCopies = []) {
  const originals = new Map(), copiesOf = new Map(), originalOf = new Map();
  for (const book of books) if (book && typeof book.path === 'string') originals.set(at(book.path, path.basename(book.path)), book);
  const find = (file, copyBook) => {
    const name = originalNameOfCopy(path.basename(file)); if (!name) return;
    const target = originals.get(at(file, name)); if (!target || target === copyBook) return;
    if (!copiesOf.has(target)) copiesOf.set(target, []);
    copiesOf.get(target).push(file);
    if (copyBook) originalOf.set(copyBook, target);
  };
  for (const book of books) if (book && typeof book.path === 'string') find(book.path, book);
  for (const file of diskCopies) if (typeof file === 'string') find(file, null);
  const bookAt = file => originals.get(at(file, path.basename(file)));
  const originalBookOf = book => originalOf.get(book) || (typeof book.markedUpFrom === 'string' && book.markedUpFrom ? bookAt(book.markedUpFrom) : null);
  const comesFromDownload = (book, from) => { let hops = 0; for (let original = bookAt(from); original && original !== book && hops < 8; original = originalBookOf(original), hops++) if (isDownloadedBook(original)) return true; return false; };
  let linked = 0;
  for (const book of books) {
    if (!book) continue;
    const recorded = Array.isArray(book.markedUpCopies) ? book.markedUpCopies.filter(file => typeof file === 'string' && file) : [];
    const merged = [...new Set([...recorded, ...(copiesOf.get(book) || [])])].filter(file => exists(file));
    if (merged.length) { book.markedUpCopies = merged; linked++; } else delete book.markedUpCopies;
    const recordedFrom = typeof book.markedUpFrom === 'string' && book.markedUpFrom && exists(book.markedUpFrom) ? book.markedUpFrom : null;
    const derived = originalOf.get(book), from = recordedFrom || (derived && exists(derived.path) ? derived.path : null);
    if (from) { if (!recordedFrom && derived) applyOriginalMetadata(book, derived); if (comesFromDownload(book, from)) book.downloaded = true; book.markedUpFrom = from; } else delete book.markedUpFrom;
  }
  return linked;
}

// Manga or not is the book's, not the file's (2.0.14). A copy made from a book says what the book says: a coloured copy is not black and white, so the look at its pages (the reader, the first time it is opened) found it Not Manga.
// Run when the copies are linked (the start, every scan): a copy whose book has a verdict takes it (and the orientation that goes with it, `layoutOf`, when nobody chose one); a coloured copy found Not Manga whose book was never
// looked at is undecided again, so the reader looks once more (it now knows a coloured copy was black and white). The Manga button pressed on the copy (`mangaManual`) is never overruled. Returns how many copies changed.
const COLOUR_COPY = / \(in colour(?: \d+)?\)\.[a-z0-9.]+$/i;
function inheritManga(books, layoutOf) {
  const byPath = new Map(); for (const book of books) if (book && typeof book.path === 'string') byPath.set(book.path, book);
  let changed = 0;
  for (const copy of books) {
    if (!copy || typeof copy.markedUpFrom !== 'string' || copy.mangaManual === true) continue;
    let from = copy, hops = 0; while (typeof from.markedUpFrom === 'string' && hops++ < 8) { const up = byPath.get(from.markedUpFrom); if (!up) break; from = up; }
    if (from === copy) continue;
    if (mangaVerdict(from.manga)) { if (copy.manga !== from.manga) { copy.manga = from.manga; if (!copy.layoutSet && typeof layoutOf === 'function') copy.layout = layoutOf(copy); changed++; } }
    else if (copy.manga === 'no' && COLOUR_COPY.test(path.basename(String(copy.path || '')))) { delete copy.manga; changed++; }
  }
  return changed;
}

module.exports = { inheritManga, markedUpCopyName, originalNameOfCopy, isMarkedUpCopyName, applyOriginalMetadata, copyRecord, downloadedCopyRecord, isDownloadedBook, readingStateOf, linkMarkedUpCopies };
