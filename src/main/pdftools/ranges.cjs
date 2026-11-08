'use strict';
// Which pages a tool works on: "" or "all" is every page; otherwise a list such as "1-3, 5, 8-" (a number, a range, a range that runs to the last page). Pages are counted from 1; the answer is a sorted list of positions counted from 0.
class RangeError2 extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
function parseRange(text, total) {
  const source = String(text ?? '').trim().toLowerCase();
  if (!source || source === 'all') return Array.from({ length: total }, (_, i) => i);
  const wanted = new Set();
  for (const part of source.split(/[,;]+/).map(item => item.trim()).filter(Boolean)) {
    const match = /^(\d+)?\s*(?:-|–|—|to)\s*(\d+)?$/.exec(part) || /^(\d+)$/.exec(part);
    if (!match) throw new RangeError2('“' + part + '” is not a page or a range of pages (write them like 1-3, 5, 8-).');
    const single = match.length === 2, from = Number(match[1] || 1), to = single ? from : Number(match[2] || total);
    if (from < 1 || to < 1) throw new RangeError2('Pages are counted from 1.');
    if (from > total || (!single && match[1] && from > total)) throw new RangeError2('This PDF has ' + total + (total === 1 ? ' page' : ' pages') + ', so page ' + from + ' is not there.');
    if (to < from) throw new RangeError2('“' + part + '” runs backwards.');
    for (let page = from; page <= Math.min(to, total); page++) wanted.add(page - 1);
  }
  if (!wanted.size) throw new RangeError2('No pages were chosen.');
  return [...wanted].sort((a, b) => a - b);
}
module.exports = { parseRange };
