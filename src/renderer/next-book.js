// The rules for "go on to the next book" (reader.js): when a forward turn at the very end of a book counts, and what the reader says. Pure, so that the table can be tested.

// Whether a press of "forward" is the deliberate one that opens the next book. `sincePress` is the time since the last forward turn of any kind (ms): a held key repeats every few ms, the second click of a double click comes right after
// the first, and the press that brought the book to its last page was just before: none of these may open the next book.
export const PRESS_GAP_MS = 350;
export function shouldGoOn({ atEnd, sincePress, reading = false, hopping = false, coolingDown = false }) {
  if (!atEnd || reading || hopping || coolingDown) return false;
  return sincePress >= PRESS_GAP_MS;
}

// What to say and do for the book that was just finished, from what nextInSeries found ({ book, last, name }) and the state of the reader.
//   'open'     : open found.book
//   'last'     : say once that this was the last book of the collection
//   'markup'   : the book has pen markings or turned pages that are not saved: say so, do not leave it
//   'nothing'  : not in a collection, a collection taken apart, the order is not clear, or the setting is off
export function nextBookAction(found, { markup = false, toldLast = false } = {}) {
  if (found && found.book) return markup ? 'markup' : 'open';
  if (found && found.last && !toldLast) return 'last';
  return 'nothing';
}
