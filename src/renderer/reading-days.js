// "Reading now": the books being read, the one read most recently first, in a section for each day they were read on (local time, newest day first).
// A book's time is when it was last opened, else when its progress was last saved; a book with neither goes in a last section of its own.
export const readTime = book => Number(book?.lastOpenedAt || book?.progress?.updatedAt) || 0;

const pad = value => String(value).padStart(2, '0');
export function dayKey(time) { const date = new Date(time); return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()); }
// "Friday, October 2" (the year is added for a day in another year than the one it is now)
export function dayLabel(time, now = Date.now()) {
  const date = new Date(time), sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
export function readingDays(books, now = Date.now(), unknownLabel = 'Earlier', oldestFirst = false) {
  const sorted = books.map((book, index) => ({ book, index, time: readTime(book) })).sort((a, b) => (oldestFirst ? (a.time === 0) - (b.time === 0) || a.time - b.time : b.time - a.time) || a.index - b.index);
  const days = [], byKey = new Map();
  for (const { book, time } of sorted) {
    const key = time > 0 ? dayKey(time) : 'unknown';
    if (!byKey.has(key)) { const day = { key, label: time > 0 ? dayLabel(time, now) : unknownLabel, books: [] }; byKey.set(key, day); days.push(day); }
    byKey.get(key).books.push(book);
  }
  return days;
}
