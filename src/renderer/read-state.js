// Whether a book is READ, as the page shows it (the check mark on the cover, the Finished list, the filters). A book's reading position (book.progress) carries
//   read   true: the book is marked as read (by the person, or because it was closed within its last ten pages) and stays so until the person marks it as unread (false);
//   atEnd  true: the saved position is the last page.
// Coming to the last page does not mark a book (1.9.17): only closing it within its last ten pages does (the reader says so as it closes the book).
// A book whose position was saved before these existed has neither: it counts as read from 98% on, as it always did. The same rules, and the ones for writing a position, are in
// src/main/read-state.cjs; tests/read-state.test.mjs holds the two to one table.
export const FINISHED_AT = 0.98;
export const LAST_PAGES = 10;   // (a book closed in its last LAST_PAGES pages is read: reader.js nearEndOfBook)
const number = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

// 'Finished' (read), 'Reading' or 'Unread' for a reading position.
export function readStatus(progress) {
  const value = number(progress && progress.value);
  const read = progress && progress.read, atEnd = progress && progress.atEnd;
  if (read === true) return 'Finished';
  if (read === false) return value > 0 && atEnd !== true && !(atEnd === undefined && value >= FINISHED_AT) ? 'Reading' : 'Unread';
  if (atEnd === true || atEnd === false) return value > 0 ? 'Reading' : 'Unread';
  return value >= FINISHED_AT ? 'Finished' : value > 0 ? 'Reading' : 'Unread';
}
export const isRead = book => readStatus(book && book.progress) === 'Finished';
// The per cent of the book that is read, as the cover says it (2.0.7): 100 for a book that is read, 0 for one not begun (no badge), and from 1 to 99 for one being read (a book just begun says 1%, never 0%; one not yet marked as read never says 100%).
export const percentRead = book => { const status = readStatus(book && book.progress); return status === 'Finished' ? 100 : status === 'Reading' ? Math.max(1, Math.min(99, Math.round(number(book.progress.value) * 100))) : 0; };
// How much of the book counts as read when books are put in order by progress: a book that is read is all of it.
export const progressShare = book => (isRead(book) ? 1 : Math.max(0, Math.min(1, number(book && book.progress && book.progress.value))));
