'use strict';
// Whether a book is READ, and what a saved reading position does to that. A book's reading position (book.progress) carries two more things:
//   read   true: the book is marked as read (by the person, or because it was closed within its last ten pages) and stays so until the person marks it as unread (false).
//   atEnd  true: the position that was saved is the last page (the reader says so; it knows the format).
// A book is marked as read by itself only when it is CLOSED within its last ten pages (1.9.17): the reader says so in the position it writes as the book closes (closing: true, nearEnd: true),
// and only then. Coming to the last page, or a position saved anywhere in the last ten pages while the book is still open, marks nothing.
// A book whose position was saved before these existed has neither read nor atEnd: it counts as read from 98% on, as it always did, and the first position written for it makes that lasting.
// (A book that is marked unread at its last page is unread: it is not in Reading now, and the position is kept.)
// The same rules are in src/renderer/read-state.js (the page shows the check mark and the lists with them); tests/read-state.test.mjs holds the two to one table.
const FINISHED_AT = 0.98;
const LAST_PAGES = 10;   // (a book closed in its last LAST_PAGES pages is read; the reader counts the pages: reader.js nearEndOfBook)
const number = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

// 'Finished' (read), 'Reading' or 'Unread' for a reading position.
function readStatus(progress) {
  const value = number(progress && progress.value);
  const read = progress && progress.read, atEnd = progress && progress.atEnd;
  if (read === true) return 'Finished';
  if (read === false) return value > 0 && atEnd !== true && !(atEnd === undefined && value >= FINISHED_AT) ? 'Reading' : 'Unread';   // (marked unread at the last page: unread, the page is kept)
  if (atEnd === true || atEnd === false) return value > 0 ? 'Reading' : 'Unread';   // (a position saved by this Leaf: the book is read only when it has been marked, by hand or by closing it near its end)
  return value >= FINISHED_AT ? 'Finished' : value > 0 ? 'Reading' : 'Unread';
}
const isRead = progress => readStatus(progress) === 'Finished';

// The reading position after `body` was written to it. body: what the reader reports (value, page, locator, atEnd...) or what the menu says ({ read: true } / { read: false }).
// - read, atEnd, closing and nearEnd are taken only as true or false; closing and nearEnd are not kept: they are said once, with the position written as the book is closed.
// - A position written as the book is closed (closing true) within its last ten pages (nearEnd true) marks the book read; a mark made by hand is not undone by it, and the book stays marked
//   when it is read from the start again; only { read: false } takes it away. Nothing else marks a book: not coming to the last page, not a position in the last ten pages while the book is open.
// - A book finished before the flag existed (98% or more, no read, no atEnd) is marked read by the first position written for it.
// - A mark made by hand changes nothing else, and does not make the book "recently read".
function mergeProgress(before, body, now = Date.now()) {
  const old = before && typeof before === 'object' && !Array.isArray(before) ? before : {};
  const incoming = {}; for (const key of Object.keys(body && typeof body === 'object' ? body : {})) incoming[key] = body[key];
  if (typeof incoming.read !== 'boolean') delete incoming.read;
  if (typeof incoming.atEnd !== 'boolean') delete incoming.atEnd;
  const closedNearEnd = incoming.closing === true && incoming.nearEnd === true && incoming.value !== undefined;
  delete incoming.closing; delete incoming.nearEnd;
  const next = { ...old, ...incoming };
  if (incoming.value !== undefined && incoming.atEnd === undefined) delete next.atEnd;   // (a position from a Leaf that does not know atEnd says nothing about it: what an earlier write said is not kept)
  const markOnly = incoming.read !== undefined && incoming.value === undefined;
  if (!markOnly) next.updatedAt = Math.max(now, (Number(old.updatedAt) || 0) + 1);   // (never earlier than the last write: a position adopted from another computer, whose clock may run ahead, is still older than the next page read here)
  if (incoming.read === undefined) {
    if (old.read === undefined && old.atEnd === undefined && number(old.value) >= FINISHED_AT) next.read = true;
    else if (closedNearEnd) next.read = true;
  }
  return next;
}

module.exports = { FINISHED_AT, LAST_PAGES, readStatus, isRead, mergeProgress };
