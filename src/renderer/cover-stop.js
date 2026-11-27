// Stopping the cover scan from the Cancel at the right end of its bar at the foot of the window (1.8.74).
// The scan stops taking books. The covers in hand finish and are kept (each cover is saved as it is made, so nothing that was done is lost), and what the scan had not finished is remembered here as left alone:
// the starts of a scan that nobody asked for (the library read again while a search for metadata runs, a change that the library reports) pass those books by, so the scan does not start again by itself.
// The memory belongs to this session: the Scan library button and the next start of Leaf take those books up again.

// A book is left alone only as long as it is the same book: a new cover stamp (its cover was taken away or put back) or a new time of adding (the copy was removed and downloaded again) makes it a book the scan should look at.
const stampOf = book => (book.coverStamp || 0) + '|' + (book.addedAt || 0);

export function createCoverStop() {
  const left = new Map();
  let stopping = false, again = false;
  return {
    get stopping() { return stopping; },
    // Cancel was pressed: these books (all that the scan has not finished) are left alone from now on, and the scan takes no more.
    stop(books) { for (const book of books) left.set(book.id, stampOf(book)); stopping = true; again = false; },
    isLeft(book) {
      const stamp = left.get(book.id);
      if (stamp === undefined) return false;
      if (stamp !== stampOf(book)) { left.delete(book.id); return false; }
      return true;
    },
    // One book is to be looked at again (its cover was put back to the book's own).
    forget(id) { left.delete(id); },
    // The Scan library button: every book is looked at again. While the scan is still stopping, it starts again as soon as it has stopped.
    resume() { left.clear(); if (stopping) again = true; },
    // The scan has stopped (its last cover is done). True when it should start again.
    settled() { const restart = again; stopping = false; again = false; return restart; },
    size: () => left.size,
  };
}

// What the cover bar says. total: the books of this computer; completed: those with a cover or given up on; failures: those given up on;
// left: those that Cancel left alone (still without a cover); sweeping: a scan is under way; stopping: Cancel was pressed and the scan is finishing the covers in hand.
export function coverBarState({ total, completed, failures, left, sweeping, stopping }) {
  const done = completed >= total, stoppedOut = !sweeping && left > 0 && completed + left >= total && !done;
  const unavailable = failures ? ' · ' + failures + ' unavailable' : '';
  let label;
  if (sweeping && stopping) label = 'Stopping the cover scan…';
  else if (stoppedOut) label = 'Cover scan stopped' + unavailable;
  else if (done) label = 'Cover scan complete' + unavailable;
  else label = 'Finding cover images…';
  return {
    hidden: (done || stoppedOut) && failures === 0,
    label,
    log: (done || stoppedOut) && failures > 0,
    cancel: sweeping ? (stopping ? 'stopping' : 'cancel') : 'none',
  };
}
