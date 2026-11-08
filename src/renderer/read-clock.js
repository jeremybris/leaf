// How long a book has been read for (All Books sorted by "Time Read"). While a book is open in the reader and the page is showing, every tick adds the time since the last tick; the total is
// handed to send(bookId, seconds) every REPORT_AFTER seconds, when the book changes, and when flush() is called (closing the book, hiding or closing the window).
// A tick counts for at most MAX_STEP seconds, so a computer that went to sleep with the book open does not add the whole night.
export const TICK_MS = 5000, MAX_STEP = 10, REPORT_AFTER = 30;
export function createReadClock({ now = () => Date.now(), active, bookId, send }) {
  let last = now(), pending = 0, pendingId = null;
  const flush = () => {
    const seconds = Math.round(pending), id = pendingId; pending = 0; pendingId = null;
    if (id && seconds >= 1) send(id, seconds);
  };
  const tick = () => {
    const time = now(), step = Math.max(0, (time - last) / 1000); last = time;
    if (!active()) return;
    const id = bookId(); if (!id) return;
    if (pendingId && pendingId !== id) flush();
    pendingId = id; pending += Math.min(step, MAX_STEP);
    if (pending >= REPORT_AFTER) flush();
  };
  // Time since the last tick belongs to the book that was open then, so closing or switching a book settles it first.
  const settle = () => { tick(); flush(); };
  return { tick, flush, settle };
}
