// Puzzle books (1.8.89). A puzzle book keeps its answers at the back: a last chapter called "Solutions" or "Answers", or the word on page after page
// among the last sixteen (ten until 1.9.5). Leaf tells such a book apart when it opens (reader.js: the `puzzle` finding, worked out on the host for a shared book) and
// matches every solution to its puzzle, so that the "Puzzle Book" layout can show a puzzle on the left and the page with its solution on the right,
// under a black cover that "Reveal Solution" lifts.
//
// What is in a solutions section: entries, one a puzzle, each starting with a number ("12 - 3", "12. 3", "12) 3"), under headings that group them
// ("LEVEL 3", "Chapter 2") or name a page ("Page 12"). The numbers are either the puzzles' own numbers or the pages the puzzles are on — the two are
// told apart by how they repeat: a page's number comes several times in a row (every puzzle on that page), a puzzle's number comes once, or once in
// each group when the numbering starts again with every chapter. With page numbers, the solution of a page is found through the book's printed page
// numbers; with puzzle numbers, the puzzles' pages are read for their numbers (the "N PUZZLE" badge beside each puzzle: a label word and the number
// by it), and the puzzles are counted along the pages in the order the solutions list them, so that a number the recognizer misread does not throw
// the matching off. Everything here is arithmetic on recognized words and lines; the pages are rendered and read in reader.js.

export const PUZZLE_VERSION = 1;
export const LOOK = 2;   // the look a finding was made with: 2 (1.9.10) also looks for answers between the puzzles; a finding without the stamp is older
// The look a finding is made with that has the solutions numbered by the pages ('pages') or not at all ('none'): 1 (1.9.18) also looks for pages that carry their own number (a riddle, its clue, its answer); one without the stamp is older.
export const ITEM_LOOK = 1;
// The look a finding with answers between the puzzles ('between') is made with: 1 (Android port) keeps an answer at the left margin beside a diagram's numbers; one without the stamp that matched puzzles is made again once.
export const BETWEEN_LOOK = 1;
export const TAIL_PAGES = 16;   // the pages at the back looked at for the word (ten until 1.9.5)
// The pages looked at for the word, the last page first: the last TAIL_PAGES of the book, but none before its middle (a puzzle book keeps its solutions at the back, and a short book would else be looked at from its first page).
export function tailPages(total) { const pages = []; for (let page = total; page > Math.max(0, total - TAIL_PAGES) && page >= Math.ceil(total / 2); page--) pages.push(page); return pages; }
export const SOLUTION_WORD = /\b(?:solutions?|answers?)\b/i;
export const SOLUTION_HEADING = /^\s*(?:the\s+)?(?:solutions?|answers?)(?:\s+(?:and\s+\w+|to\b.*|for\b.*|key))?\s*$/i;
const GROUP_HEADER = /^\s*(level|levels|chapter|section|part|round|set|stage|day|week|unit|book)\b[\s:.\-]*([0-9]{1,3}|[ivxlc]{1,6})?[^A-Za-z0-9]*$/i;   // ("LEVEL", "Chapter 3", "LEVEL @" — the number in its circle read as a sign)
const PAGE_HEADER = /^\s*(?:page|pages|pg\.?|p\.|pp\.)\s*[:.\-]?\s*([0-9]{1,4})\b/i;
const ENTRY = /^\s*(?:(?:puzzle|problem|question|no\.?|number|#|q)\s*)?([0-9]{1,4})\s*(?:[-–—.:)\]]+|(?=\s))\s*(.*)$/i;
export const LABEL_WORD = /^(?:puzzle|puzzles|problem|question|riddle|exercise|brainteaser|teaser)$/i;   // (the word on a puzzle's badge; not "No." or "Q", which the puzzles themselves are full of)

// ---- The solutions section

// Whether a page's text carries the word (SOLUTIONS, Answers...).
export const hasSolutionWord = text => SOLUTION_WORD.test(String(text || ''));

// The section from the book's chapters: the last chapter named Solutions or Answers, from its page to the end of the book; null when there is none.
export function sectionFromChapters(chapters, total) {
  const list = (chapters || []).filter(chapter => chapter && Number(chapter.page) >= 1).sort((a, b) => Number(a.page) - Number(b.page));
  if (!list.length) return null;
  const last = list[list.length - 1], label = String(last.label || last.title || '');
  if (!SOLUTION_HEADING.test(label)) return null;
  const from = Math.max(1, Math.min(total, Math.round(Number(last.page))));
  return from < total ? { from, to: total, how: 'chapter' } : null;
}
// How many of the texts (the last pages of the book) carry the word: two or more make a puzzle book.
export function countSolutionPages(texts) { let count = 0; for (const text of texts.values()) if (hasSolutionWord(text)) count++; return count; }
export const isPuzzleBook = texts => countSolutionPages(texts) >= 2;
// Whether a finding kept for the book stands: made by this version of the analysis, whole (not half done), of a book of this many pages — and, when it found the book NOT to be a puzzle book,
// from a look at no fewer pages at the back than today's TAIL_PAGES (a verdict from a narrower look, ten pages until 1.9.5, is made again; a book found to be a puzzle book stays one,
// unless 1.9.5 searched for its section from the last page of the book and that came to nothing - no solutions, or the last page alone - which is made again once: its new finding carries the stamp).
const emptyOldSection = value => value.puzzle !== false && !(Number(value.tail) >= TAIL_PAGES) && value.section?.how === 'word' && (value.kind === 'none' || Number(value.section.from) >= Number(value.section.to));
// A finding that matched puzzle NUMBERS before 1.9.8 (kind 'puzzle', no `numbering`) is made again once too: a book whose numbers lie beyond its pages is matched by the headings of its puzzle pages now, and the
// badges it was matched by before gave it a part of its solutions only.
const oldMatching = value => value.puzzle !== false && value.kind === 'puzzle' && value.numbering === undefined;
// A finding from before 1.9.10 (without the stamp) that put a quarter of the pages before its section or fewer next to a solution is made again once, as is every verdict that a book is NOT a puzzle book: a book whose answers
// stand between its puzzles ("The Giant Book of IQ Puzzles") had its word in the 'Clues' at the back, and the section there matched a handful of its pages, or none was looked for at all.
const poorMatching = value => value.puzzle !== false && !(Number(value.look) >= LOOK) && Object.keys(value.map || {}).length < Math.max(0, Number(value.section?.from) - 1) * 0.25;
// A finding that took the solutions for the pages' numbers ('pages') or found no numbers ('none') before 1.9.18 (no `itemLook`) is made again once: a book whose pages begin with their own number ("100 Interactive Riddles and Brain Teasers":
// the clue and the answer of riddle 39 are the pages that begin "39.") had the riddle on page 98 answered by the clue of riddle 98.
const oldNumbered = value => value.puzzle !== false && (value.numbering === 'pages' || value.numbering === 'none') && !(Number(value.itemLook) >= ITEM_LOOK);
const oldBetween = value => value.puzzle !== false && value.numbering === 'between' && value.section == null && Object.keys(value.map || {}).length > 0 && !(Number(value.betweenLook) >= BETWEEN_LOOK);
export const findingStands = (value, total) => Boolean(value && value.version === PUZZLE_VERSION && !value.partial && value.pages === total && (value.puzzle === false ? Number(value.tail) >= TAIL_PAGES && Number(value.look) >= LOOK : !emptyOldSection(value) && !oldMatching(value) && !poorMatching(value) && !oldNumbered(value) && !oldBetween(value)));
// Whether a page is one of the solutions: after the start of the section at the back, or one of the answers pages found between the puzzles (1.9.10).
export const onSolutionsPage = (result, page) => Boolean(result && ((result.section && page >= Number(result.section.from)) || (Array.isArray(result.answerPages) && result.answerPages.includes(page))));
// The first page of the section, from the pages' texts (a Map page → text, holding the pages read so far; `read(page)` reads another when it is needed):
// going back from the last page that carries the word (the last page of the book, unless the book ends with pages that do not: advertisements, a note from the author)
// while the pages carry the word, past one page without it (a page of pictures), and no further than the middle of the book.
// The last page of the texts read (the back of the book: never before its middle) that carries the word; 0 when none does.
export function lastWordPage(texts, total) {
  const middle = Math.max(1, Math.ceil(total / 2)); let top = 0;
  for (const [number, text] of texts) if (number <= total && number >= middle && number > top && hasSolutionWord(text)) top = number;
  return top;
}
// The section from the book's own chapter called Solutions or Answers, when the book was found to be a puzzle book by the word and that chapter (in the back half of the book) holds the pages that carry it:
// from its first page to the page before the next chapter (Credits, Index, About the author...), or the end. The pages before it may mention "solution" too (a puzzle called SQUARE SOLUTION, "answer on page 314"), which
// the search going back from the last page cannot tell from the section; null when the book has no such chapter, or it does not hold the last page that carries the word.
export function answersChapter(chapters, total, wordPage) {
  const middle = Math.max(1, Math.ceil(total / 2)), list = (chapters || []).filter(chapter => chapter && Number(chapter.page) >= 1).map(chapter => ({ label: String(chapter.label || chapter.title || ''), page: Math.round(Number(chapter.page)) })).sort((a, b) => a.page - b.page);
  let at = -1; list.forEach((chapter, index) => { if (SOLUTION_HEADING.test(chapter.label) && chapter.page >= middle && chapter.page < total) at = index; });
  if (at < 0) return null;
  const from = list[at].page, next = list.slice(at + 1).find(chapter => chapter.page > from), to = next ? next.page - 1 : total;
  if (wordPage && (from > wordPage || to < wordPage)) return null;
  return { from, to: Math.max(from, Math.min(total, to)), how: 'word' };
}
export async function sectionStart(texts, total, read) {
  const wordOn = async page => { if (!texts.has(page)) texts.set(page, await read(page)); return hasSolutionWord(texts.get(page)); };
  const middle = Math.max(1, Math.ceil(total / 2)), top = lastWordPage(texts, total);   // (among the pages read so far, the last ones of the book)
  let from = top || total, misses = 0, page = from;
  while (page >= middle) {
    if (await wordOn(page)) { from = page; misses = 0; } else if (++misses > 1) break;
    page--;
  }
  return from;
}

// ---- The entries of the solutions

const lineText = line => (line.words || []).map(word => String(word.text || '').trim()).filter(Boolean).join(' ');
const romanValue = text => { const map = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let total = 0; const s = String(text).toLowerCase(); for (let i = 0; i < s.length; i++) { const v = map[s[i]] || 0, next = map[s[i + 1]] || 0; total += v < next ? -v : v; } return total || null; };
// The lines of a solutions page read as entries, in reading order: {number, text} for a solution, {header: {kind, number}} for a heading that starts a
// group, {pageHeader: n} for one that names a page. A bare number on a line of its own is an entry only when it is the one expected next (the dash
// after it was lost to the recognizer); anything else is a line of the answer before it and is added to it.
export function parseSolutionLines(lines, state = { last: 0 }) {
  const out = [];
  for (const line of lines || []) {
    const text = lineText(line); if (!text) continue;
    const header = GROUP_HEADER.exec(text);
    if (header && (line.words || []).length <= 3) { out.push({ header: { kind: header[1].toLowerCase(), number: header[2] ? (/^\d+$/.test(header[2]) ? Number(header[2]) : romanValue(header[2])) : null } }); state.last = 0; continue; }
    const pageHeader = PAGE_HEADER.exec(text);
    if (pageHeader && (line.words || []).length <= 3) { out.push({ pageHeader: Number(pageHeader[1]) }); continue; }
    const entry = ENTRY.exec(text);
    if (entry) {
      const number = Number(entry[1]), rest = (entry[2] || '').trim(), afterNumber = text.slice(text.indexOf(entry[1]) + entry[1].length).trimStart(), separated = /^[-–—.:)\]]/.test(afterNumber);
      const plausible = number === state.last + 1 && rest.split(/\s+/).filter(Boolean).length <= 4 && !/^[a-z]/.test(rest);   // (the dash lost: "12 3" — but not a line of the answer above that happens to begin with the next number)
      if (separated || plausible) { out.push({ number, text: rest }); state.last = number; continue; }
    }
    const previous = out.length ? out[out.length - 1] : null;
    if (previous && typeof previous.number === 'number') previous.text = (previous.text ? previous.text + ' ' : '') + text;
  }
  return out;
}
// The lines of a page in the order they are read: column by column (the solutions stand in two or three columns), top to bottom in each. The recognizer
// gives the lines with their boxes but, now and then, a column's blocks out of order; the columns are found again from the lines' left edges (lines
// that start within `tolerance` of the page's width of one another share a column), a line as wide as half the page (the running head) coming first.
export function orderLines(lines, width, { tolerance = 0.08 } = {}) {
  const list = (lines || []).filter(line => line && line.box), span = Math.max(1, Number(width) || Math.max(...list.map(line => line.box.x1), 1)), columns = [];
  for (const line of list.slice().sort((a, b) => a.box.x0 - b.box.x0)) {
    if (line.box.x1 - line.box.x0 > span * 0.5) { line.__column = -1; continue; }
    const column = columns.find(entry => Math.abs(entry.x0 - line.box.x0) <= span * tolerance);
    if (column) { column.lines.push(line); column.x0 = (column.x0 * (column.lines.length - 1) + line.box.x0) / column.lines.length; } else columns.push({ x0: line.box.x0, lines: [line] });
  }
  columns.sort((a, b) => a.x0 - b.x0); columns.forEach((column, index) => { for (const line of column.lines) line.__column = index; });
  const ordered = list.slice().sort((a, b) => (a.__column - b.__column) || (a.box.y0 - b.box.y0));
  for (const line of ordered) delete line.__column;
  return ordered;
}
// The entries of every solutions page in order: [{page, number, text}] with the group they fall in (`group`, from 0) and the page a heading named (`printed`). Each page: {page, lines, width}.
export function solutionEntries(pages) {
  const entries = []; let group = 0, printed = null, headers = 0; const state = { last: 0 };
  for (const item of pages) {
    for (const piece of parseSolutionLines(item.width ? orderLines(item.lines, item.width) : item.lines, state)) {
      if (piece.header) { if (entries.length || headers) group++; headers++; printed = null; continue; }
      if (piece.pageHeader !== undefined) { printed = piece.pageHeader; continue; }
      entries.push({ page: item.page, number: piece.number, text: piece.text, group, printed });
    }
  }
  return entries;
}

// ---- Page numbers or puzzle numbers

// What the entries' numbers are. 'page': several entries in a row share a number (the puzzles of one page), or headings name pages — each entry's number
// is the printed page its puzzle is on. 'puzzle': the numbers are the puzzles' own; `groups` are the runs of them — one for each heading ("LEVEL 3") the
// section has, or, without headings, one for each place the numbering falls back to the start. The recognizer misreads a number now and then (32 as 92,
// 15 as 45) and reads a page's columns in an order of its own, so a group's numbers are not trusted one by one: each page of the group is given the
// range of numbers read on it (pageRanges), and a number finds its page by the range it falls in. Returns {kind, groups: [{entries, size, ranges}], entries}.
export function classifySolutions(entries) {
  const list = entries.filter(entry => Number.isFinite(entry.number));
  if (!list.length) return { kind: 'none', groups: [], entries: list };
  if (list.some(entry => entry.printed !== null && entry.printed !== undefined)) return { kind: 'page', groups: [{ entries: list.map(entry => ({ ...entry, number: entry.printed ?? entry.number })) }], entries: list };
  let adjacentRepeats = 0;
  for (let i = 1; i < list.length; i++) if (list[i].number === list[i - 1].number) adjacentRepeats++;
  if (adjacentRepeats >= Math.max(2, Math.floor(list.length * 0.15))) return { kind: 'page', groups: [{ entries: list }], entries: list };
  const cleaned = cleanedNumbers(list), runs = [];
  let current = null;
  for (let i = 0; i < list.length; i++) {
    const entry = list[i], fallsBack = i > 0 && cleaned[i] < cleaned[i - 1], restart = !current || (fallsBack && ((cleaned[i] <= 3 && cleaned[i - 1] >= 6) || entry.group !== list[i - 1].group));   // (the numbering starts again: at a heading, or on its own)
    if (restart) { current = []; runs.push(current); }
    current.push(entry);
  }
  return { kind: 'puzzle', groups: runs.map(run => ({ entries: run, size: groupSize(run), ranges: pageRanges(run) })), entries: list };
}
// The numbers as the sequence implies them: each one the median of itself, the one before it plus one and the one after it less one, so that a lone
// misread (25 read as 2) does not look like the numbering starting again, while a true start (…31, 32, 1, 2, 3…) still does.
export function cleanedNumbers(entries) {
  const values = entries.map(entry => entry.number);
  return values.map((value, i) => { const candidates = [value]; if (i > 0) candidates.push(values[i - 1] + 1); if (i + 1 < values.length) candidates.push(values[i + 1] - 1); if (candidates.length < 3) return value; candidates.sort((a, b) => a - b); return candidates[1]; });   // (the first and the last have one neighbour only: no majority, their own value stands)
}
// How many puzzles a group has: the largest number read in it that the others bear out — most of the numbers up to it were read, and the one or two
// just below it too (a misread far above the rest, 15 read as 45, stands alone; the true last number has its neighbours, however many entries were missed).
export function groupSize(entries) {
  const cleaned = cleanedNumbers(entries), numbers = new Set(cleaned); let size = 0;   // (a lone misread between its neighbours is put right first)
  for (const value of numbers) { if (value <= size) continue; const below = cleaned.filter(number => number <= value).length; if (below >= Math.ceil(value * 0.6) && (value === below || numbers.has(value - 1) || numbers.has(value - 2))) size = value; }
  return size || entries.length;
}
// The numbers each page of a group holds, [{page, lo, hi}] in page order: of the numbers read on a page, the ones near their median (within the count
// of entries on the page) make its range; a lone misread does not stretch it.
export function pageRanges(entries) {
  const byPage = new Map(); for (const entry of entries) { if (!byPage.has(entry.page)) byPage.set(entry.page, []); byPage.get(entry.page).push(entry.number); }
  const ranges = [];
  for (const [page, numbers] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
    const sorted = numbers.slice().sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)], kept = sorted.filter(value => Math.abs(value - median) <= Math.max(3, numbers.length));
    ranges.push({ page, lo: kept[0], hi: kept[kept.length - 1], count: numbers.length });
  }
  for (let i = 1; i < ranges.length; i++) if (ranges[i].lo <= ranges[i - 1].hi) ranges[i].lo = ranges[i - 1].hi + 1;   // (the pages follow one another: a number is on one of them)
  return ranges;
}
// The page of a group's solution `number`: the page whose range holds it, else the nearest range (a number the recognizer never read sits between them); null for an empty group.
export function solutionPageFor(group, number) {
  const ranges = group?.ranges || []; if (!ranges.length) return null;
  const inside = ranges.find(range => number >= range.lo && number <= range.hi); if (inside) return inside.page;
  let best = null, distance = Infinity;
  for (const range of ranges) { const d = number < range.lo ? range.lo - number : number - range.hi; if (d < distance) { distance = d; best = range.page; } }
  return best;
}
// The entry of a group's `number` as it was read (its answer's text), when one was read as that number on the page the number belongs to.
export function solutionEntryFor(group, number) { const page = solutionPageFor(group, number); return (group?.entries || []).find(entry => entry.number === number && entry.page === page) || (group?.entries || []).find(entry => entry.number === number) || null; }

// ---- Puzzles numbered beyond the pages (1.9.8)
//
// Some books number the answers by the puzzles (1 to 1000, in order, a puzzle page holding "PUZZLES 21-25" in its running head) and not by the pages of the puzzles. One answers page tells which:
// the numbers on it run on from one another (744, 745, 746…) and are ten or more above the highest page number of the book, so they cannot be pages. Then no badge has to be read on the puzzle pages:
// each puzzle page's heading gives its puzzles' numbers, each answers page's numbers say which puzzles it answers, and a puzzle finds its answer by its number.

// The whole numbers the words of some lines hold on their own ("744", "12.", "12)"; not "[36]" or "(3)", which are inside an answer), each with where it stands: [{value, x}], in reading order.
export function wholeNumbers(lines) {
  const out = [];
  for (const line of lines || []) for (const word of line.words || []) { const m = /^([0-9]{1,4})[.:)]?$/.exec(String(word.text || '').trim()); if (m) out.push({ value: Number(m[1]), x: Number(boxOf(word).x0) || 0 }); }
  return out;
}
// The entry numbers among them: an entry's number stands at the left edge of its column, so the numbers that share a place there (`bin` wide, at least `least` of them) are the entries' and the ones inside
// the answers ("43", "9", a total) are not; when no place is shared that way, all of them are taken. The values, in reading order.
export function entryNumbers(tokens, { bin = 6, least = 3 } = {}) {
  const list = tokens || [], places = new Map();
  for (const token of list) { const key = Math.round(token.x / bin); places.set(key, (places.get(key) || 0) + 1); }
  const shared = list.filter(token => { const key = Math.round(token.x / bin); return (places.get(key) || 0) + (places.get(key - 1) || 0) >= least || (places.get(key) || 0) + (places.get(key + 1) || 0) >= least; });
  return (shared.length ? shared : list).map(token => token.value);
}
// The numbers of an answers page as its entries' numbers: wholeNumbers, then entryNumbers.
export const answerNumbers = lines => entryNumbers(wholeNumbers(lines));
// The runs of numbers on ONE answers page: among its whole numbers (taken in order, the different ones), each run is numbers that are each within `gap` of the one before — the entries' numbers, one after
// another, a few missed; the numbers inside the answers ("43", "9"), the page's own number and a crossword's clue numbers stand apart or make runs of their own. [{lo, hi, count}] of the runs of at least `least`.
export function answerNumberRuns(numbers, { gap = 8, least = 4 } = {}) {
  const sorted = [...new Set((numbers || []).filter(value => Number.isInteger(value) && value >= 1 && value <= 9999))].sort((a, b) => a - b), runs = [];
  let start = 0;
  for (let i = 1; i <= sorted.length; i++) {
    if (i < sorted.length && sorted[i] - sorted[i - 1] <= gap) continue;
    if (i - start >= least) runs.push({ lo: sorted[start], hi: sorted[i - 1], count: i - start });
    start = i;
  }
  return runs;
}
// The longest of them (null when there is none).
export const answerNumberRun = (numbers, options) => answerNumberRuns(numbers, options).reduce((best, run) => (!best || run.count > best.count ? run : best), null);
// Whether the numbers of an answers page are puzzle numbers beyond the pages: some run of at least `least` numbers on it (`runs`, answerNumberRuns; or one run) lies wholly ten or more above the highest page
// number of the book (`pageCount`) — no page has such a number, so the entries are numbered by the puzzles.
export const beyondPages = (runs, pageCount, { margin = 10, least = 4 } = {}) => [].concat(runs || []).some(run => run && run.count >= least && run.lo >= Number(pageCount) + margin);
// The answers page to look at: the 16th before the last page of the book, kept inside the answers (`section`: {from, to}).
export const samplePage = (section, total) => Math.min(section.to, Math.max(section.from + 1, total - 16));

// The puzzle numbers a puzzle page's running head names: "PUZZLES 21-25", "PUZZLE 889" (also Problems, Questions, Riddles, Exercises…), looked for in the first lines of the page. {from, to} or null.
export const HEADING_WORD = /\b(?:puzzles?|problems?|questions?|riddles?|exercises?|brainteasers?|teasers?)\s*[:.#]?\s*([0-9]{1,4})(?:\s*[-–—]\s*([0-9]{1,4}))?/i;
// A row of badges ("12 PUZZLE 13 PUZZLE": a number, its label, the next number, its label) is not the head of a page: the number before a label is the badge's own.
const BADGE_ROW = /\b[0-9]{1,4}\s+(?:puzzles?|problems?|questions?|riddles?|exercises?|brainteasers?|teasers?)\s*[:.#]?\s*[0-9]{1,4}\s+(?:puzzles?|problems?|questions?|riddles?|exercises?|brainteasers?|teasers?)\b/i;
export function headingRange(lines, { top = 4 } = {}) {
  const text = (lines || []).slice(0, top).map(line => (line.words || []).map(word => word.text).join(' ')).join(' | '), found = [...text.matchAll(new RegExp(HEADING_WORD.source, 'gi'))];
  if (!found.length || BADGE_ROW.test(text)) return null;
  if (found.length > 1 && new Set(found.map(m => m[1] + '-' + (m[2] || ''))).size > 1) return null;   // (a row of badges, not the head of the page)
  const m = found[0], from = Number(m[1]), to = m[2] === undefined ? from : Number(m[2]);
  return from >= 1 && to >= from && to - from <= 40 ? { from, to } : null;
}
// The headings of the puzzle pages put in order: `raw` [{page, heading}] (heading null where none was read). A page whose head is the one puzzle the head before ended with goes on with that puzzle
// ({same: true}). Of the other heads the ones that follow one another are the longest chain whose numbers rise (a misread head, or a stretch of pages with none, does not turn the heads after it away); each head's
// last number is cut below the next head's first; the numbers a run of pages without a head lacks, between the heads around it, are shared out among those pages. Returns [{page, from, to}] for the pages that
// have puzzles.
export function orderedHeadings(raw) {
  const list = (raw || []).map((item, index) => ({ index, page: item.page, head: item.heading && item.heading.from >= 1 && item.heading.to >= item.heading.from ? item.heading : null }));
  const continues = new Map(); let before = null;
  for (const item of list) { if (!item.head) continue; if (before && item.head.from === item.head.to && item.head.from === before.head.to) continues.set(item.index, before.index); else before = item; }
  const heads = list.filter(item => item.head && !continues.has(item.index)), best = heads.map(() => 1), previous = heads.map(() => -1), starts = heads.map(item => item.head.from); let end = -1;
  for (let i = 0; i < heads.length; i++) {
    for (let j = 0; j < i; j++) if (heads[j].head.from < heads[i].head.from && best[j] + 1 > best[i]) { best[i] = best[j] + 1; previous[i] = j; starts[i] = starts[j]; }
    if (end < 0 || best[i] > best[end] || (best[i] === best[end] && starts[i] < starts[end])) end = i;   // (of equal chains the one that begins lowest: the puzzles begin near 1)
  }
  const chain = []; for (let i = end; i >= 0; i = previous[i]) chain.unshift(heads[i]);
  const kept = new Map(chain.map((item, i) => [item.index, { page: item.page, from: item.head.from, to: Math.max(item.head.from, Math.min(item.head.to, i + 1 < chain.length ? chain[i + 1].head.from - 1 : item.head.to)) }]));
  const out = []; let last = null, run = [];
  const flush = after => {
    if (run.length && last && after) { const lacking = after.from - last.to - 1; let next = last.to + 1; run.forEach((entry, i) => { const share = Math.floor(lacking / run.length) + (i < lacking % run.length ? 1 : 0); if (share > 0) { out.push({ page: entry.page, from: next, to: next + share - 1 }); next += share; } }); }
    run = [];
  };
  for (const item of list) {
    if (kept.has(item.index)) { const heading = kept.get(item.index); flush(heading); out.push(heading); last = heading; continue; }
    if (!last) continue;
    if (continues.has(item.index) && kept.has(continues.get(item.index)) && !run.length) { out.push({ page: item.page, from: last.to, to: last.to, same: true }); continue; }
    run.push({ page: item.page });
  }
  return out;
}

// The numbers each answers page answers, [{page, lo, hi}] in page order, from `items` [{page, numbers}] (the entry numbers read on each page): of the runs a page holds the one that goes on from the page before
// is taken — it ends above where the last one ended and begins within `jump` of it (at least `jump`, and eight times the span of a page so far: a few pages of pictures do not end the answers), the nearest first,
// the longer first among equals; the first page's begins within `jump` of the start (1). A page with no such run (the notes, the credits, a picture's numbers) is let go; the numbers between two pages' runs
// are shared at the middle.
export function answerPageRanges(items, { jump = 100, ...options } = {}) {
  const out = []; let last = 0; const spans = [];
  for (const item of items || []) {
    const allowed = spans.length >= 3 ? Math.max(jump, 8 * spans.slice().sort((a, b) => a - b)[Math.floor(spans.length / 2)]) : jump;
    const fits = answerNumberRuns(item.numbers, options).filter(run => run.hi > last && run.lo <= last + allowed).sort((a, b) => (Math.max(0, a.lo - last - 1) - Math.max(0, b.lo - last - 1)) || (b.count - a.count));
    if (!fits.length) continue;
    const run = fits[0]; out.push({ page: item.page, lo: Math.max(run.lo, last + 1), hi: run.hi }); spans.push(run.hi - run.lo + 1); last = run.hi;
  }
  for (let i = 0; i + 1 < out.length; i++) { const a = out[i], b = out[i + 1]; if (b.lo > a.hi + 1) { const middle = Math.floor((a.hi + b.lo) / 2); a.hi = middle; b.lo = middle + 1; } }
  return out;
}
// The solutions matched to their puzzles by number: each puzzle number the headings give finds its answers page in `ranges`, as matchSolutions gives them: {solutions (named by the puzzle's number), pages
// (puzzle page → the answers page that holds most of its puzzles' answers, the first puzzle's page among equals; a page that goes on with the last puzzle has the same page), size (the highest puzzle number)}.
export function matchByHeadings(headings, ranges) {
  const group = { ranges: ranges || [] }, solutions = [], pages = {}; let size = 0, lastPage = null;
  for (const heading of headings || []) {
    if (heading.same) { if (lastPage !== null) pages[heading.page] = lastPage; continue; }
    const counts = new Map();
    for (let number = heading.from; number <= heading.to; number++) {
      const page = solutionPageFor(group, number); solutions.push({ puzzle: { page: heading.page, number, group: 1 }, solution: page ? { page, text: '' } : null, name: 'Solution ' + number }); size = Math.max(size, number);
      if (page) counts.set(page, (counts.get(page) || 0) + 1);
    }
    let best = null; for (const [page, count] of counts) if (best === null || count > counts.get(best)) best = page;
    if (best !== null) { pages[heading.page] = best; lastPage = best; }
  }
  return { solutions, pages, size };
}
// The pointers a puzzle page prints ("SOLUTION ON PAGE 291": the word SOLUTION may be unreadable, white on black): the page numbers after "on page", in reading order.
export function solutionPointers(lines) {
  const text = (lines || []).map(line => (line.words || []).map(word => word.text).join(' ')).join(' ');
  return [...text.matchAll(/\bon\s+pages?\s*([0-9]{1,4})\b/gi)].map(m => Number(m[1]));
}
// The pages those pointers name, [file pages] in reading order for each puzzle page: `pointers` {page: [printed numbers]}, `labelToPage` Map (the printed number of each answers page → the page); a number that is no
// answers page's is let go.
export function pointedPages(pointers, labelToPage) {
  const out = {};
  for (const [page, numbers] of Object.entries(pointers || {})) { const pages = numbers.map(number => labelToPage.get(String(number))).filter(target => target !== undefined); if (pages.length) out[page] = pages; }
  return out;
}
// The page map with the pointers the puzzle pages print put in: each page that has some takes the answers page most of its pointers name (the first among equals). Used only when the pointers bear out the numbers:
// enough puzzle pages have them (`cover` of the `headed` pages, at least three), and on most of the pages that have both (`agree`) the pointed page IS the one the numbers gave, and on nearly all (`near`) it is within
// one page of it — so that a book whose page numbers were not known (the pointers off by the cover) is not taken for what it is not. Among equals the lowest page wins: the first puzzle's answer is on the lowest. `pages`: the map the numbers gave; returns the map to use.
export function refineWithPointers(pages, pointed, headed, { agree = 0.8, near: nearly = 0.95, cover = 0.3 } = {}) {
  const have = Object.keys(pointed || {}); if (have.length < Math.max(3, Math.ceil((headed || 0) * cover))) return pages;
  const choice = {};
  for (const page of have) { const counts = new Map(); for (const target of pointed[page]) counts.set(target, (counts.get(target) || 0) + 1); let best = pointed[page][0]; for (const target of pointed[page]) if (counts.get(target) > counts.get(best) || (counts.get(target) === counts.get(best) && target < best)) best = target; choice[page] = best; }
  const compared = have.filter(page => pages[page] !== undefined), same = compared.filter(page => choice[page] === pages[page]), near = compared.filter(page => Math.abs(choice[page] - pages[page]) <= 1);
  if (compared.length < 3 || same.length < compared.length * agree || near.length < compared.length * nearly) return pages;
  return { ...pages, ...choice };
}

// ---- Answers between the puzzles (1.9.10)
//
// "The Giant Book of IQ Puzzles" is a carnival of rounds: a round's ten puzzles, one to a page and not numbered, then the round's answers on the next few pages, numbered "91.", "92."… on from round to round. There is
// no answers section at the back (the "Clues" there, numbered the same way and saying "answer", are not answers). The answers pages are found by their numbers: the marked numbers ("91.") at the left of a page that
// run on from one another, and go on from the page before, one block of pages after another through the book. Each block's puzzles are the pages just before its first page (as many as it has numbers).

// The pages a book is probed at for answers between its puzzles: `count` of them spread through the book from its third page (the front matter has numbered lists too) to the last, at the steps of the golden ratio, so that
// no stride of a book (a round of 14 pages, a score page every 7) can step over all its answers pages.
export function probePages(total, count = 96) {
  if (!(total >= 1)) return [];
  const first = Math.min(3, total), room = total - first + 1;
  if (room <= count) return Array.from({ length: Math.max(0, room) }, (_, i) => first + i);
  const pages = new Set();
  for (let i = 0; i < count; i++) pages.add(first + Math.floor((((i + 0.5) * 0.6180339887498949) % 1) * room));
  return [...pages].sort((a, b) => a - b);
}
// Whether the probe found it worth reading every page: the runs of marked numbers that were found on the pages probed (`runs`: [{page, lo, hi, count}], from markRuns) make a rising chain of three or more — each run above
// the one before, as the answers of round after round do — over a fourth of the book or more (not the answers all at the back, not numbered lists that start again at 1 on every page).
export function probeShowsAnswers(runs, total, { span = 0.25, least = 3, reach = 400 } = {}) {
  const list = (runs || []).filter(run => run && run.count >= 2).slice().sort((a, b) => a.page - b.page || a.lo - b.lo), best = [];
  for (let i = 0; i < list.length; i++) {
    best[i] = { length: 1, first: list[i].page };
    for (let j = 0; j < i; j++) if (list[j].page < list[i].page && list[i].lo > list[j].hi && list[i].lo <= list[j].hi + reach && (best[j].length + 1 > best[i].length || (best[j].length + 1 === best[i].length && best[j].first < best[i].first))) best[i] = { length: best[j].length + 1, first: best[j].first };
    if (best[i].length >= least && list[i].page - best[i].first >= total * span) return true;
  }
  return false;
}
export const INTERLEAVED_MAX_PAGES = 1500;   // (a book of more pages is not read through for them)
// The marked numbers of some lines ("91.", "12)", "3:" — a number with its full stop, bracket or colon, as an entry begins), each with where it stands: [{value, x}], in reading order.
export function markedNumbers(lines) {
  const out = [];
  for (const line of lines || []) for (const word of line.words || []) { const m = /^([0-9]{1,4})[.:)]$/.exec(String(word.text || '').trim()); if (m) out.push({ value: Number(m[1]), x: Number(boxOf(word).x0) || 0 }); }
  return out;
}
// The runs the different numbers of a page make, [{lo, hi, count}]: each number within `gap` of the one before (a number the text did not give does not end a run).
export function consecutiveRuns(values, { gap = 2 } = {}) {
  const sorted = [...new Set((values || []).filter(value => Number.isInteger(value) && value >= 1 && value <= 9999))].sort((a, b) => a - b), runs = [];
  let start = 0;
  for (let i = 1; i <= sorted.length; i++) { if (i < sorted.length && sorted[i] - sorted[i - 1] <= gap) continue; runs.push({ lo: sorted[start], hi: sorted[i - 1], count: i - start }); start = i; }
  return sorted.length ? runs : [];
}
// Whether a page looks like an answers page: two numbers or more on it run on from one another.
export const likelyAnswersPage = values => consecutiveRuns(values).some(run => run.count >= 2);
// The marks that stand with the answers of a page: the marks stand in columns (the entries of a page at one left margin, or two), and a mark far from them (a "11." in the text of an answer) is let go. Marks are of one
// column when each is within `link` of the one before; a column of fewer than `share` of the biggest one's marks is let go. A mark with no place stays.
function dominantMarks(list, link = 30, share = 0.3) {
  const known = list.filter(mark => Number(mark.x) > 0).sort((a, b) => a.x - b.x);
  if (known.length < 2) return list;
  const columns = []; for (const mark of known) { const last = columns[columns.length - 1]; if (last && mark.x - last[last.length - 1].x <= link) last.push(mark); else columns.push([mark]); }
  const biggest = Math.max(...columns.map(column => column.length)), top = columns.findIndex(column => column.length === biggest), ceiling = Math.max(...columns[top].map(mark => mark.value));
  const margin = top > 0 && columns[0].every(mark => mark.value > ceiling) ? columns[0] : null;   // (Android port: the answers at the left margin beside a diagram's labels "1. 2. 3.")
  const keep = new Set(columns.filter(column => column.length >= biggest * share || column === margin).flat());
  return list.filter(mark => !(Number(mark.x) > 0) || keep.has(mark));
}
// The runs the marked numbers of a page make, [{lo, hi, count, x}]: as consecutiveRuns, and `x` is the leftmost place the run's marks stand at (0 when it is not known).
export function markRuns(marks, options) {
  const list = dominantMarks((marks || []).filter(mark => mark && Number.isInteger(mark.value)));
  return consecutiveRuns(list.map(mark => mark.value), options).map(run => {
    const xs = list.filter(mark => mark.value >= run.lo && mark.value <= run.hi).map(mark => Number(mark.x) || 0).filter(x => x > 0);
    return { ...run, x: xs.length ? Math.min(...xs) : 0 };
  });
}
const pageMarks = item => item.marks || (item.values || []).map(value => ({ value, x: 0 }));
const PAGE_WORTH = 1e6;   // (a chain is worth its pages first and its numbers second)
// The answers pages of a book: `pages` [{page, marks: [{value, x}]}] (the marked numbers of each page; `values` alone also does). Of all the runs on all the pages the longest chain in which each run goes on from the one
// before (above it, on a later page, at the same left margin within `margin`; the chain with the most pages, then the most numbers) and the first begins near the start (within `startMax`). A run goes on from the one before when it begins within `slack` numbers above its end
// (a few answers the text did not give), within `slack` + 8 when a page lies between (a whole answers page the text gave nothing for), or, when it is a run of three or more at least two pages on, within `jump` (a round
// that was let go). A single number must be on the page right after the one before (the last answer of a block), and within `soloMargin` of its margin. Numbers that run on by chance (a list, a diagram, a score page's table) do not make a chain
// that goes through the book. [{page, lo, hi, count, x}].
export function answerChain(pages, { slack = 4, startMax = 20, margin = 25, soloMargin = 18, jump = 60 } = {}) {
  const nodes = [];
  for (const item of pages || []) for (const run of markRuns(pageMarks(item))) nodes.push({ page: item.page, ...run });
  nodes.sort((a, b) => a.page - b.page || a.lo - b.lo);
  const best = [], from = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]; best[i] = -1; from[i] = -1;
    if (node.count >= 2 && node.lo <= startMax) best[i] = PAGE_WORTH + node.count;
    for (let j = 0; j < i; j++) {
      const before = nodes[j]; if (best[j] < 0 || before.page >= node.page) continue;
      const gap = node.lo - (before.hi + 1), pages = node.page - before.page; if (gap < 0) continue;
      if (gap > slack + (pages === 2 ? 8 : 0) && !(gap <= jump && node.count >= 3 && pages >= 2)) continue;
      if (node.count < 2 && pages !== 1) continue;
      if (node.x && before.x && Math.abs(node.x - before.x) > (node.count < 2 ? soloMargin : margin)) continue;
      if (best[j] + PAGE_WORTH + node.count > best[i]) { best[i] = best[j] + PAGE_WORTH + node.count; from[i] = j; }
    }
  }
  let end = -1; for (let i = 0; i < nodes.length; i++) if (best[i] >= 0 && (end < 0 || best[i] > best[end])) end = i;
  const chain = []; for (let i = end; i >= 0; i = from[i]) chain.unshift(nodes[i]);
  return chain;
}
const commonValue = values => { const count = new Map(); for (const value of values) count.set(value, (count.get(value) || 0) + 1); let top = values[0]; for (const [value, times] of count) if (times > count.get(top) || (times === count.get(top) && value > top)) top = value; return top; };
// The blocks of a chain (its pages that follow one another, or with one page between that the text gave nothing for when together they make a usual block) with the puzzles of each: a block's answers' numbers (the
// numbers a block begins or ends with that the text did not give are put right by the block before and after it, shared out by what each lacks of the usual size: the numbers go on from block to block) are its puzzles'
// numbers, and the puzzles are the pages just before its first answers page, the last number on the last of them. A block is `unsound` (its puzzles are not given) when they cannot be there (before the book, over
// the answers, over the block before), when the blocks of the book are mostly of one size and this is not (a number the text lost at its end would put every puzzle of the round a page off), or when numbers were handed to its
// start and it has fewer answers pages than the usual block (the first answers page may be one the text gave nothing for, just before it). {blocks: [{first, lo, hi, pages, sound}], usual, usualPages}.
export function answerBlocks(chain, { maxPerBlock = 40, slack = 4, regular = 0.35 } = {}) {
  const blocks = [];
  for (const entry of chain || []) { const last = blocks[blocks.length - 1]; if (last && entry.page === last.pages[last.pages.length - 1].page + 1) last.pages.push(entry); else blocks.push({ pages: [entry] }); }
  const shape = () => { for (const block of blocks) { block.first = block.pages[0].page; block.lo = block.pages[0].lo; block.hi = block.pages[block.pages.length - 1].hi; } };
  shape(); let usual = commonValue(blocks.map(block => block.hi - block.lo + 1));
  for (let i = 1; usual >= 2 && i < blocks.length; ) {
    const before = blocks[i - 1], block = blocks[i], last = before.pages[before.pages.length - 1].page;
    if (block.first - last !== 2 || block.lo < before.hi + 1 || block.lo > before.hi + 1 + slack || block.hi - before.lo + 1 > usual) { i++; continue; }
    if (block.lo > before.hi + 1) before.pages.push({ page: last + 1, lo: before.hi + 1, hi: block.lo - 1, count: 0, x: 0, filled: true });
    before.pages.push(...block.pages); before.hi = block.hi; blocks.splice(i, 1);
  }
  shape(); usual = commonValue(blocks.map(block => block.hi - block.lo + 1));
  if (blocks.length && blocks[0].lo > 1 && blocks[0].lo <= 1 + slack && blocks[0].hi - blocks[0].lo + 1 < usual) blocks[0].lo = 1;
  for (let i = 1; i < blocks.length; i++) {
    const before = blocks[i - 1], block = blocks[i], missing = block.lo - before.hi - 1; if (missing <= 0 || missing > slack) continue;
    const beforeNeeds = Math.max(0, usual - (before.hi - before.lo + 1)), blockNeeds = Math.max(0, usual - (block.hi - block.lo + 1));
    let toBefore = Math.min(missing, beforeNeeds), toBlock = missing - toBefore;
    if (toBlock > blockNeeds && beforeNeeds > toBefore) { const more = Math.min(toBlock - blockNeeds, beforeNeeds - toBefore); toBefore += more; toBlock -= more; }
    before.hi += toBefore; block.lo -= toBlock; if (toBlock > 0) block.startShared = true;
  }
  usual = commonValue(blocks.map(block => block.hi - block.lo + 1)); const usualPages = commonValue(blocks.map(block => block.pages.length));
  const mostlyUsual = blocks.length >= 3 && blocks.filter(block => block.hi - block.lo + 1 === usual).length >= blocks.length * regular;
  const answerPageSet = new Set((chain || []).map(entry => entry.page)); let previousLast = 0;
  for (const block of blocks) {
    const c = block.hi - block.lo + 1, firstPuzzle = block.first - c;
    block.sound = c >= 1 && c <= maxPerBlock && firstPuzzle >= 1 && firstPuzzle > previousLast && !(mostlyUsual && c !== usual) && !(block.startShared && block.pages.length < usualPages);
    for (let page = firstPuzzle; block.sound && page < block.first; page++) if (answerPageSet.has(page)) block.sound = false;
    previousLast = block.pages[block.pages.length - 1].page;
  }
  return { blocks, usual, usualPages };
}
// The solutions matched to their puzzles in a book with the answers between the puzzles, from the sound blocks of a chain: {answerPages, solutions (as matchSolutions gives them), pages (puzzle page → the answers page
// that holds its answer), size, blocks}; null unless the book has the shape: at least `minBlocks` sound blocks, `minNumbers` numbers, most of the blocks sound, half of them the usual size, and the puzzles and answers
// of the sound blocks filling `fill` of the pages from the first puzzle to the last answers page (footnotes on one page in ten do not).
export function interleavedMatch(chain, total, { minBlocks = 3, minNumbers = 30, sound = 0.8, usual: share = 0.5, fill = 0.6, ...options } = {}) {
  const { blocks, usual } = answerBlocks(chain, options); if (!blocks.length) return null;
  const solutions = [], pages = {}; let good = 0, size = 0, numbers = 0, regular = 0, covered = 0, firstPage = Infinity, lastPage = 0;
  for (const block of blocks) {
    if (!block.sound) continue;
    const c = block.hi - block.lo + 1;
    good++; numbers += c; if (c === usual) regular++; covered += c + block.pages.length; firstPage = Math.min(firstPage, block.first - c); lastPage = Math.max(lastPage, block.pages[block.pages.length - 1].page);
    for (let n = block.lo; n <= block.hi; n++) {
      const puzzlePage = block.first - (block.hi - n + 1);
      let entry = block.pages.find(item => n >= item.lo && n <= item.hi), nearest = Infinity;
      if (!entry) for (const item of block.pages) { const d = n < item.lo ? item.lo - n : n - item.hi; if (d < nearest) { nearest = d; entry = item; } }
      solutions.push({ puzzle: { page: puzzlePage, number: n, group: 1 }, solution: { page: entry.page, text: '' }, name: 'Solution ' + n }); pages[puzzlePage] = entry.page; size = Math.max(size, n);
    }
  }
  if (good < minBlocks || numbers < minNumbers || good < blocks.length * sound || regular < good * share || !(covered >= (lastPage - firstPage + 1) * fill)) return null;
  return { answerPages: [...new Set(blocks.filter(block => block.sound).flatMap(block => block.pages.map(entry => entry.page)))].sort((a, b) => a - b), solutions, pages, size, blocks: good };
}
// The answers pages and puzzles of a book, from `pages` [{page, marks}]: the chain is made, and when a block of it cannot be (a page of numbers that run on like answers do, a table of scores) its odd page is left out and
// the chain is made again (the whole block when no page helps or the block is longer than a block can be), up to `rounds` times and `budget` chains; then interleavedMatch. A book with more than `runs` runs of marked
// numbers (numbered paragraphs on every page) is not worked at. Null when the book is not of this shape.
export function interleavedAnswers(pages, total, options = {}) {
  const budget = options.budget || 60, longest = options.maxPerBlock || 40; let used = 0;
  if ((pages || []).reduce((sum, item) => sum + markRuns(pageMarks(item)).length, 0) > (options.runs || 3000)) return null;
  const evaluate = candidates => { used++; const chain = answerChain(candidates, options), shape = answerBlocks(chain, options); return { chain, blocks: shape.blocks, score: shape.blocks.filter(block => block.sound).reduce((sum, block) => sum + block.hi - block.lo + 1, 0) }; };
  let candidates = pages || [], current = evaluate(candidates);
  for (let round = 0; round < (options.rounds || 40) && used < budget; round++) {
    const unsound = current.blocks.find(block => !block.sound); if (!unsound || !current.chain.length) break;
    let best = null;
    if (unsound.pages.length <= longest) for (const entry of unsound.pages) { if (entry.filled || used >= budget) continue; const without = candidates.filter(item => item.page !== entry.page), next = evaluate(without); if (!best || next.score > best.next.score) best = { without, next }; }
    if (best && best.next.score > current.score) { candidates = best.without; current = best.next; continue; }
    const gone = new Set(unsound.pages.map(entry => entry.page)); candidates = candidates.filter(item => !gone.has(item.page)); current = evaluate(candidates);
  }
  const found = interleavedMatch(current.chain, total, options);
  return found && { ...found, betweenLook: BETWEEN_LOOK };
}

// ---- Pages that carry their own number (1.9.18)
//
// "100 Interactive Riddles and Brain Teasers" is an ebook turned into a PDF: riddle 39 is the page that begins "39. The Wedding Paradox", and at the back every riddle has a page for its clue ("39." and "Clue: ...") and a page for
// its answer ("39." and "Answer: ..."). The numbers are the riddles' own, not the pages' (the riddle on page 98 is number 39, and the page numbered 98 at the back holds the clue of riddle 98), and the three pages of a riddle are
// found by the number they begin with. The answer is the solution under the cover; the clue is kept beside it.

const OWN_NUMBER = /^(?:(?:puzzle|riddle|problem|question|exercise|brainteaser|teaser)\s*[:.#]?\s*)?([0-9]{1,4})\s*([.):\-–—])?\s*(.*)$/i;
const OWN_KEYWORD = /^(clue|hint|answer|solution)s?\s*[:\-–—]/i;
const hasWords = text => /[A-Za-zÀ-ɏ]{2}/.test(String(text || ''));
const wordsOf = lines => (lines || []).reduce((sum, line) => sum + (line.words || []).length, 0);
// A page that is a list of entries ("38. How Many Times" a line, five or more), a contents page: none of its lines is the head of a page.
const isEntryList = lines => (lines || []).filter(line => /^[0-9]{1,4}\s*[.):]\s*\S/.test(lineText(line))).length >= 5;
// The number a page begins with and what the page is: { n, kind } where kind is 'clue' / 'answer' (the word follows the number, on its line or the next two: "39." and "Answer: A preacher."), 'item' (a title or text follows:
// "39. The Wedding Paradox", or the label of the puzzle — "Riddle 39") or null (the number stands alone); null when the page does not begin with a number. The number is on the first line, or on the second when the first is a
// label of a few words above it ("#1-15"); a plain number needs its full stop, bracket or colon ("2020 was a year" is no number).
export function ownNumber(lines) {
  const texts = (lines || []).slice(0, 4).map(lineText);
  for (let at = 0; at < Math.min(2, texts.length); at++) {
    if (at === 1 && texts[0].split(/\s+/).filter(Boolean).length > 4) break;
    const found = OWN_NUMBER.exec(texts[at]);
    if (!found || (!found[2] && !/^[A-Za-z]/.test(texts[at]))) continue;
    const n = Number(found[1]), rest = found[3].trim();
    if (n < 1) continue;
    for (const text of [rest, texts[at + 1] || '', texts[at + 2] || '']) { const word = OWN_KEYWORD.exec(text); if (word) return { n, kind: /^(clue|hint)/i.test(word[1]) ? 'clue' : 'answer' }; }
    return { n, kind: hasWords(rest) || hasWords(texts[at + 1]) || /^[A-Za-z]/.test(texts[at]) ? 'item' : null };
  }
  return null;
}
// The numbers the pages begin with: `pages` [{page, lines}] -> [{page, n, kind, words}] in page order (kind 'item' / 'clue' / 'answer'; the words of the page's first lines, to tell two pages with the same number apart).
export function ownNumbers(pages) {
  const out = [];
  for (const item of pages || []) {
    if (!item || isEntryList(item.lines)) continue;
    const found = ownNumber(item.lines); if (found && found.kind) out.push({ page: item.page, ...found, words: wordsOf((item.lines || []).slice(0, 8)) });
  }
  return out.sort((a, b) => a.page - b.page);
}
// The longest chain of `list` [{n}], in the order given, whose numbers rise.
function risingChain(list) {
  const best = [], from = []; let end = -1;
  for (let i = 0; i < list.length; i++) {
    best[i] = 1; from[i] = -1;
    for (let j = 0; j < i; j++) if (list[j].n < list[i].n && best[j] + 1 > best[i]) { best[i] = best[j] + 1; from[i] = j; }
    if (end < 0 || best[i] > best[end]) end = i;
  }
  const chain = []; for (let i = end; i >= 0; i = from[i]) chain.unshift(list[i]);
  return chain;
}
// The pages to look at to see whether the pages of the solutions begin with numbers and their word: `count` of them spread through the section `{from, to}`.
export function ownNumberProbe(section, total, count = 12) {
  const from = Math.max(1, Math.round(Number(section?.from)) || 1), to = Math.min(total, Math.round(Number(section?.to)) || total), room = to - from + 1, pages = [];
  if (room < 1) return pages;
  for (let k = 0; k < Math.min(count, room); k++) { const page = from + Math.floor((k + 0.5) * room / Math.min(count, room)); if (!pages.includes(page)) pages.push(page); }
  return pages;
}
// Whether the probe found it worth reading the book through: `numbers` (ownNumbers of the probed pages) hold a clue or an answer on `share` of `count` pages or more.
export const probeShowsOwnNumbers = (numbers, count, share = 0.4) => count > 0 && (numbers || []).filter(entry => entry.kind === 'clue' || entry.kind === 'answer').length >= Math.max(2, count * share);
// The solutions matched to their puzzles by the numbers the pages begin with: `numbers` as ownNumbers gives them for the whole book, `section` {from, to}: the solutions' pages (a clue page and an answer page for each puzzle)
// are at the back, from `section.from`, and the puzzles' pages before it. A puzzle's answer is the page that begins with its number and "Answer:", its clue the one with "Clue:". Null unless the book has the shape: at least
// `least` puzzle pages whose numbers rise through the book (a number that stands on two pages belongs to the one with twice the words of the other, or none), answers for `share` of them, no answer for a number that
// is no puzzle's (`share` of the answers belong to puzzles), answers that rise through the book, and `cover` of the section's pages clues or answers. {solutions, pages (puzzle page → answer page), clues (puzzle page → clue page), size}.
export function matchByOwnNumbers(numbers, section, total, { least = 8, share = 0.8, cover = 0.5 } = {}) {
  const from = Math.round(Number(section?.from)) || 0; if (from < 2 || !(total >= from)) return null;
  const found = new Map(), answers = new Map(), clues = new Map();
  for (const entry of (numbers || []).slice().sort((a, b) => a.page - b.page)) {
    if (entry.page > total) continue;
    if (entry.page < from) { if (entry.kind === 'item') { if (!found.has(entry.n)) found.set(entry.n, []); found.get(entry.n).push(entry); } continue; }
    const into = entry.kind === 'answer' ? answers : entry.kind === 'clue' ? clues : null;
    if (into && !into.has(entry.n)) into.set(entry.n, entry.page);
  }
  const items = [];
  for (const [n, list] of found) { const ranked = list.slice().sort((a, b) => b.words - a.words); if (ranked.length === 1 || ranked[0].words >= 2 * ranked[1].words) items.push({ page: ranked[0].page, n }); }
  items.sort((a, b) => a.page - b.page);
  const chain = risingChain(items), answerChain = risingChain([...answers].map(([n, page]) => ({ n, page })).sort((a, b) => a.page - b.page));
  const matched = chain.filter(item => answers.has(item.n));
  if (chain.length < least || chain.length < items.length * 0.9 || matched.length < Math.max(least, chain.length * share)) return null;
  if (answerChain.length < answers.size * 0.9 || matched.length < answers.size * share || answers.size + clues.size < (total - from + 1) * cover) return null;
  const solutions = [], pages = {}, cluePages = {}; let size = 0;
  for (const item of matched) {
    const solution = { puzzle: { page: item.page, number: item.n, group: 1 }, solution: { page: answers.get(item.n), text: '' }, name: 'Solution ' + item.n };
    if (clues.has(item.n)) { solution.clue = { page: clues.get(item.n) }; cluePages[item.page] = clues.get(item.n); }
    solutions.push(solution); pages[item.page] = answers.get(item.n); size = Math.max(size, item.n);
  }
  return { solutions, pages, clues: cluePages, size };
}

// ---- Puzzle pages: the badges, and the numbers by them

const boxOf = word => word.box || word.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 };
const overlapX = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
const isNumberWord = word => /^[0-9]{1,3}$/.test(String(word.text || '').replace(/[^0-9]/g, '')) && /[0-9]/.test(String(word.text || ''));
// The labels on a page ("PUZZLE", "Problem"...) with the number by each: above it (the badge), or just before or after it on its line. {box, number, where}.
export function puzzleLabels(words, lines = null) {
  const labels = [], lineOf = new Map(); for (const line of lines || []) for (const word of line.words || []) lineOf.set(word, line);
  for (const word of words || []) {
    const clean = String(word.text || '').replace(/[^A-Za-z]/g, '');
    if (!LABEL_WORD.test(clean)) continue;
    const line = lineOf.get(word); if (line && (line.words || []).filter(other => !isNumberWord(other) && !LABEL_WORD.test(String(other.text || '').replace(/[^A-Za-z]/g, ''))).length >= 2) continue;   // (the word in a sentence — "completes the puzzle?" — is not a badge; a badge's line holds labels and numbers and little else)
    const box = boxOf(word), height = Math.max(1, box.y1 - box.y0);
    let number = null, where = 'none', best = Infinity;
    for (const other of words) {
      if (other === word || !isNumberWord(other)) continue;
      const b = boxOf(other), digits = Number(String(other.text).replace(/[^0-9]/g, ''));
      const above = b.y1 <= box.y0 + height * 0.35 && b.y1 >= box.y0 - height * 2.6 && overlapX(b, box) > 0;
      const sameLine = Math.abs((b.y0 + b.y1) / 2 - (box.y0 + box.y1) / 2) < height * 0.7 && (Math.abs(b.x0 - box.x1) < height * 2 || Math.abs(box.x0 - b.x1) < height * 2);
      if (!above && !sameLine) continue;
      const distance = above ? box.y0 - b.y1 : Math.min(Math.abs(b.x0 - box.x1), Math.abs(box.x0 - b.x1));
      if (distance < best) { best = distance; number = digits; where = above ? 'above' : 'beside'; }
    }
    labels.push({ box, number, where });
  }
  const rowHeight = Math.max(1, ...labels.map(label => (label.box.y1 - label.box.y0) * 2)), row = label => Math.round(label.box.y0 / rowHeight);   // (badges side by side are one row, read left to right, whatever pixel one sits higher by)
  labels.sort((a, b) => (row(a) - row(b)) || (a.box.x0 - b.box.x0));
  return labels;
}
// The region over a label where its number sits (the badge's half circle), for reading when no number word was found: in the page's pixels.
export function numberRegion(label, width, height) {
  const box = label.box, h = Math.max(1, box.y1 - box.y0), pad = Math.round(h * 0.5);
  return { x: Math.max(0, Math.round(box.x0 - pad)), y: Math.max(0, Math.round(box.y0 - h * 2.4)), w: Math.min(width, Math.round(box.x1 + pad)) - Math.max(0, Math.round(box.x0 - pad)), h: Math.max(1, Math.round(box.y0 + h * 0.15) - Math.max(0, Math.round(box.y0 - h * 2.4))) };
}

// The puzzles' numbers along the pages. `pages`: [{page, count, reads}] in order (count: the badges on the page; reads: the numbers read by them,
// null where none was). `groups`: the groups the solutions list, [{size}] in order. The puzzles are counted page after page: a page's puzzles are the
// next `count` numbers, the numbering starting again at 1 with each new group once a group's puzzles are all placed; a number read on the page that
// disagrees moves the count when the reads on the page agree among themselves (the recognizer is trusted over the count, the count over one odd read).
// Returns [{page, group, numbers}] for the pages that have puzzles.
export function assignPuzzleNumbers(pages, groups) {
  const sizes = groups.map(group => Math.max(1, Number(group.size) || group.entries?.length || 1)), out = [];
  let g = 0, next = 1;
  for (const item of pages) {
    const count = Math.max(0, Number(item.count) || 0); if (!count) continue;
    const reads = Array.isArray(item.reads) ? item.reads : [];
    const consistent = reads.map((value, i) => Number.isFinite(value) ? value - i : null).filter(value => value !== null);
    if (consistent.length) {   // the first number the reads imply, when they agree (two reads a page apart that fit, or one read within reach of the count)
      const start = consistent[0], agree = consistent.filter(value => value === start).length;
      if (agree >= 2 || (consistent.length === 1 && Math.abs(start - next) <= 3 && start >= 1)) {
        if (start === 1 && next > Math.max(2, sizes[g] * 0.6) && g + 1 < sizes.length) { g++; next = 1; }
        else if (start >= 1 && start <= (sizes[g] || Infinity) && Math.abs(start - next) <= Math.max(3, Math.ceil(count * 1.5))) next = start;
      }
    }
    const numbers = []; let group = g;
    for (let i = 0; i < count; i++) {
      if (next > sizes[g] && g + 1 < sizes.length) { g++; next = 1; if (!numbers.length) group = g; }
      numbers.push({ group: g, number: next }); next++;
    }
    out.push({ page: item.page, group, numbers });
    if (next > sizes[g] && g + 1 < sizes.length) { g++; next = 1; }
  }
  return out;
}

// The pages before the first page with a number read by a badge are the front matter (a title page with "Puzzles" in the book's name), left out of the count
// when any page has a number read at all. `pages`: [{page, count, reads}].
export function trimFrontMatter(pages) {
  const first = pages.findIndex(item => (item.reads || []).some(value => Number.isFinite(value)));
  return first > 0 ? pages.slice(first) : pages;
}

// ---- Putting them together

// The solutions matched to their puzzles: [{name: "Solution 1", puzzle: {page, number, group}, solution: {page, text}}], the puzzles in the order of the book,
// and `pages` (puzzle page → the page of its first puzzle's solution) for the layout. `placed`: what assignPuzzleNumbers gave (kind 'puzzle'), or
// [{page, printed}] — the puzzle pages with their printed page numbers (kind 'page').
export function matchSolutions(classified, placed) {
  const solutions = [], pages = {};
  if (classified.kind === 'page') {
    const byPrinted = new Map(); for (const entry of classified.entries) { const key = String(entry.printed ?? entry.number); if (!byPrinted.has(key)) byPrinted.set(key, []); byPrinted.get(key).push(entry); }
    for (const item of placed) {
      const entries = byPrinted.get(String(item.printed)); if (!entries) continue;
      entries.forEach((entry, i) => solutions.push({ puzzle: { page: item.page, number: i + 1, printed: item.printed }, solution: { page: entry.page, text: entry.text || '' } }));
      pages[item.page] = entries[0].page;
    }
  } else if (classified.kind === 'puzzle') {
    for (const item of placed) {
      let first = null;
      for (const { group, number } of item.numbers) {
        const page = solutionPageFor(classified.groups[group], number), entry = page ? solutionEntryFor(classified.groups[group], number) : null;
        solutions.push({ puzzle: { page: item.page, number, group: group + 1 }, solution: page ? { page, text: entry?.text || '' } : null });
        if (first === null && page) first = page;
      }
      if (first !== null) pages[item.page] = first;
    }
  }
  solutions.forEach((solution, i) => { solution.name = 'Solution ' + (i + 1); });
  return { solutions, pages };
}

// ---- Pixels: dark badges turned over

// A page's grey pixels with every solid dark shape (the black badge a puzzle's number is printed on in white) turned over, so that the recognizer, which
// reads dark text on a light ground, reads the white text too; the rest of the page is left as it is. The dark pixels are closed (dilated then eroded,
// `radius` pixels) so that the white letters on a badge fall inside its shape; each shape so found is turned over when it is mostly dark (`solid`, the
// share of its pixels that are dark) and not tiny — a word of ordinary text closes into a shape too, but one that is mostly the white between its
// strokes, and is left as it is. Returns a new Uint8ClampedArray of `width` × `height`.
export function flipDarkBlobs(gray, width, height, { radius = 6, dark = 110, solid = 0.55, minArea = 0 } = {}) {
  const n = width * height, mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = gray[i] < dark ? 1 : 0;
  const closed = boxMin(boxMax(mask, width, height, radius), width, height, radius), out = new Uint8ClampedArray(gray), label = new Int32Array(n), stack = [];
  const least = minArea || (radius * 3) * (radius * 3);
  let next = 0;
  for (let start = 0; start < n; start++) {
    if (!closed[start] || label[start]) continue;
    next++; label[start] = next; stack.push(start); const pixels = []; let darkCount = 0;
    while (stack.length) {   // the shape, pixel by pixel (4-connected)
      const at = stack.pop(); pixels.push(at); darkCount += mask[at];
      const x = at % width, y = (at - x) / width;
      if (x > 0 && closed[at - 1] && !label[at - 1]) { label[at - 1] = next; stack.push(at - 1); }
      if (x + 1 < width && closed[at + 1] && !label[at + 1]) { label[at + 1] = next; stack.push(at + 1); }
      if (y > 0 && closed[at - width] && !label[at - width]) { label[at - width] = next; stack.push(at - width); }
      if (y + 1 < height && closed[at + width] && !label[at + width]) { label[at + width] = next; stack.push(at + width); }
    }
    if (pixels.length >= least && darkCount >= pixels.length * solid) for (const at of pixels) out[at] = 255 - gray[at];
  }
  return out;
}
function boxMax(src, width, height, r) { return boxPass(boxPass(src, width, height, r, true, true), width, height, r, true, false); }
function boxMin(src, width, height, r) { return boxPass(boxPass(src, width, height, r, false, true), width, height, r, false, false); }
// One pass of a running max (or min) over a window of 2r+1 along rows (horizontal) or columns, with a running count of ones (the data is binary).
function boxPass(src, width, height, r, isMax, horizontal) {
  const out = new Uint8Array(src.length), lines = horizontal ? height : width, length = horizontal ? width : height, stride = horizontal ? 1 : width;
  for (let line = 0; line < lines; line++) {
    const base = horizontal ? line * width : line; let ones = 0;
    for (let i = 0; i <= Math.min(length - 1, r); i++) ones += src[base + i * stride];
    for (let i = 0; i < length; i++) {
      const windowLength = Math.min(length - 1, i + r) - Math.max(0, i - r) + 1;
      out[base + i * stride] = isMax ? (ones > 0 ? 1 : 0) : (ones === windowLength ? 1 : 0);
      if (i + r + 1 < length) ones += src[base + (i + r + 1) * stride];
      if (i - r >= 0) ones -= src[base + (i - r) * stride];
    }
  }
  return out;
}
// The grey of RGBA pixels (ImageData.data), one byte a pixel.
export function toGray(rgba, width, height) { const n = width * height, out = new Uint8ClampedArray(n); for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000; return out; }
// Grey back into RGBA pixels, in place in `rgba`.
export function fromGray(gray, rgba) { for (let i = 0, j = 0; i < gray.length; i++, j += 4) { rgba[j] = rgba[j + 1] = rgba[j + 2] = gray[i]; rgba[j + 3] = 255; } return rgba; }

// (Android port) The Puzzle Book layout shows no answers page. The pages skipped for a finding: a Set of the pages onSolutionsPage() says are solutions, or null
// when none is skipped (no finding yet, not a puzzle book, no answers page, or every page would be skipped: a book wrongly found never traps the reader).
export function skippedPages(result, total) {
  const count = Math.floor(Number(total)); if (!result || result.puzzle !== true || !(count >= 1)) return null;
  const skipped = new Set(); for (let page = 1; page <= count; page++) if (onSolutionsPage(result, page)) skipped.add(page);
  return skipped.size && skipped.size < count ? skipped : null;
}
// The first page shown beyond `from` going `direction` (1 on, -1 back), or 0 when there is none.
export function nextShownPage(skipped, total, from, direction) {
  const step = direction < 0 ? -1 : 1, count = Math.floor(Number(total)) || 0;
  for (let page = Math.floor(Number(from)) + step; page >= 1 && page <= count; page += step) if (!skipped || !skipped.has(page)) return page;
  return 0;
}
// The page shown for `requested` (kept within the book): itself unless it is skipped, else the nearest page shown in the direction of travel (1 on, -1 back),
// or on (else back) when there is no direction; none that way: the nearest the other way (the page the reader came from, at the first or last puzzle page).
export function skipLanding(skipped, total, requested, direction = 0) {
  const count = Math.max(1, Math.floor(Number(total)) || 1), page = Math.max(1, Math.min(count, Math.floor(Number(requested)) || 1));
  if (!skipped || !skipped.has(page)) return page;
  const step = direction < 0 ? -1 : 1;
  return nextShownPage(skipped, count, page, step) || nextShownPage(skipped, count, page, -step) || page;
}
// The first and the last page shown: where the book begins and ends in the layout.
export function shownEnds(skipped, total) {
  const count = Math.max(1, Math.floor(Number(total)) || 1);
  return skipped ? { first: nextShownPage(skipped, count, 0, 1) || 1, last: nextShownPage(skipped, count, count + 1, -1) || count } : { first: 1, last: count };
}
