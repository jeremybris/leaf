// Sections: the parts of a chapter.
//
// They are found where the chapters are found: the contents page of a PDF, or its bookmarks (a text book's sections come
// with its chapters from its navigation, see text-chapters.js). Chapters are decided by chapters.js; a section is then every other entry of that index, on one condition: it
// sits inside a chapter. Whether a set of sections can be believed is decided as strictly as for chapters:
//   - a book without confident chapters has no sections (sections are parts of chapters), and neither has a book whose
//     chapter titles are garbled (a scan read badly);
//   - every section lies inside its chapter: at or after the chapter's first page, before the next chapter starts, and
//     comes after that chapter in the order the index is read;
//   - a heading set like the chapters that is not one of them (an appendix, a part with no page number, a "Chapter 7"
//     line whose page could not be read) ends the chapter before it: what follows belongs to a chapter that was
//     missed, so it is not attached to the wrong one;
//   - the sections run on in page order (the longest run that does is kept; entries that break it are set aside);
//   - entries whose title is garbled by a bad text layer, or is only the second line of a wrapped title, are set aside;
//   - at most a quarter of the candidates may be set aside, or the list is not trusted at all;
//   - there are at least MIN_SECTIONS of them, spread over at least two chapters (many sections in one chapter that
//     is not the last are believed too);
//   - a navigation that can only say which file a section is in, so that the sections of a chapter are "at" the
//     chapter's own first page, cannot tell where one section ends and the next begins and is not believed.
// When any of that fails there are no sections rather than doubtful ones. Several sections may begin on one page.

import { MIN_CHAPTERS, isFrontOrBackMatter, hasChapterKeyword, looksLikeFileName, normalizeLabel, outlineChapterLevel } from './chapters.js';

export const MIN_SECTIONS = 4;
export const MIN_SECTION_PARENTS = 2;
export const MAX_SET_ASIDE = 0.25;
// Many sections under a single chapter (a walkthrough of thirty teams) are believed when hardly anything (a tenth) is set aside.
export const LONE_PARENT_MIN_SECTIONS = 12;
// Sections standing on their chapter's own first page (beyond the first) may be this share of all sections.
export const MAX_STUCK_ON_CHAPTER_PAGE = 0.25;
// Chapters with garbled titles (share of them) make the whole index untrustworthy.
export const MAX_BROKEN_CHAPTERS = 0.25;

const FUNCTION_WORDS = new Set(['and', 'or', 'of', 'the', 'with', 'to', 'in', 'on', 'for', 'a', 'an', 'at', 'by', 'from', 'as', 'but', 'into', 'over', 'is', 'are', 'your', 'its', 'their', 'our']);
// (a title ending "in", "on", "to", "a" is left alone: "Sign In", "Vitamin A" are titles)
const DANGLING_END = /\b(?:and|or|of|the|with|for|from|into|but)$|[:,&/-]$/i;
// Headings that end what came before them whatever their type: the back matter and its like.
const STRONG_BACK_MATTER = /^(?:appendix|appendices|index|glossary|bibliography|credits|acknowledge?ments?|afterword|epilogue|colophon|references|about the (?:authors?|editors?))\b/i;
// Front matter that a contents page may show anywhere (running headers of the page itself): never a boundary.
// A part, book or unit divider set like a chapter: it is not a part of the chapter before it.
const DIVIDER = /^(?:part|book|unit|volume)\s+(?:\d{1,3}|[ivxlcdm]{1,8}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?!\w)/i;
// Lines a publisher prints on a contents page (imprint, address, web address, copyright): set like headings but not headings.
const IMPRINT = /\d{3,}|www\.|\.com\b|©|@|copyright|isbn|all rights|\binc\b|\bltd\b|\bllc\b|publish|division of|random house|prima games|primagames|bradygames|official (?:game )?guide|strategy guide|piggyback|future press/i;
const PAGE_FURNITURE = /^(?:contents|table of contents|foreword|preface|copyright|dedication|title page|half[- ]title|imprint|cover)\b/i;

const letterCount = text => (text.match(/\p{L}/gu) || []).length;
// Chinese, Japanese and Korean titles are often two characters long.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

// A title that a bad text layer or recognition run has garbled ("OfATH fACTORY", a run of the alphabet, leader dots and
// stray marks), a line of running prose, or a title that is only the second line of a wrapped one ("and Colonization").
export function labelLooksBroken(label) {
  const text = String(label || '').trim();
  if (!text || letterCount(text) < (CJK.test(text) ? 2 : 3)) return true;
  if (text.length > 100 || text.split(/\s+/).length > 14) return true;
  if (/[.·•_~=]{4,}|[-–—]{3,}/.test(text)) return true;
  if (letterCount(text) < 0.55 * text.replace(/\s+/g, '').length) return true;
  // a run of the alphabet, forwards or backwards ("zyxwvutsrqp"), as some text layers carry
  const lower = text.toLowerCase().replace(/[^a-z]/g, '');
  for (let i = 0; i + 6 <= lower.length; i++) {
    let up = true, down = true;
    for (let k = 1; k < 6; k++) { if (lower.charCodeAt(i + k) !== lower.charCodeAt(i) + k) up = false; if (lower.charCodeAt(i + k) !== lower.charCodeAt(i) - k) down = false; }
    if (up || down) return true;
  }
  // words of capitals with a stray lowercase letter inside ("HfADOUARHRS"): capitals read as small letters
  const tokens = text.split(/\s+/), noisy = tokens.filter(token => {
    const only = token.replace(/[^\p{L}]/gu, ''), upper = (only.match(/\p{Lu}/gu) || []).length, lowerCount = only.length - upper;
    return only.length >= 4 && lowerCount >= 1 && upper / only.length >= 0.7 && !/^\p{Lu}+s$/u.test(only);
  }).length;
  if (noisy >= 1 && noisy / tokens.length >= 0.25) return true;
  // the second line of a wrapped title: it begins in the middle of a sentence or is left hanging
  const first = tokens[0].replace(/^[("'“‘]+/, '');
  if (/^[)\],.;:]/.test(text) || /^\(/.test(text)) return true;
  if (/^\p{Ll}+$/u.test(first) && (first.length <= 4 || FUNCTION_WORDS.has(first))) return true;
  if (DANGLING_END.test(text)) return true;
  return false;
}

const plausibleLabel = label => (label.length >= 3 || CJK.test(label)) && label.length <= 120 && /\p{L}{2}/u.test(label) && !/^\d+$/.test(label);

// The longest run of candidates whose pages do not go back (patience sorting: O(n log n), so a huge outline does not freeze the reader).
function longestRun(items) {
  const tails = [], previous = new Array(items.length).fill(-1);
  for (let i = 0; i < items.length; i++) {
    let low = 0, high = tails.length;
    while (low < high) { const middle = (low + high) >> 1; if (items[tails[middle]].page <= items[i].page) low = middle + 1; else high = middle; }
    if (low > 0) previous[i] = tails[low - 1];
    tails[low] = i;
  }
  const run = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = previous[i]) run.unshift(items[i]);
  return run;
}

// Candidates {label, page, parent, broken, row} in reading order; `parent` indexes `chapters` (sorted by page). Returns the
// rows of the sections that can be believed, in page order, or [].
function settleSections(candidates, chapters, totalPages, report) {
  const inside = candidates.filter(candidate => {
    if (candidate.broken) return false;
    const chapter = chapters[candidate.parent];
    if (!chapter) return false;
    const next = chapters[candidate.parent + 1]?.page ?? ((Number(totalPages) || Infinity) + 1);
    return candidate.page >= chapter.page && candidate.page < next;
  });
  if (report) { report.candidates = candidates.length; report.broken = candidates.filter(candidate => candidate.broken).length; report.inside = inside.length; }
  // The longest run of sections whose pages do not go back: an entry that breaks the order (a misread number, an item
  // from another list) is the one set aside. Several sections on one page are fine.
  let kept = longestRun(inside);
  // Sections on their chapter's own first page stand only when a later section of that chapter follows: a lone one (an anchor at the
  // end of a chapter file) would be shown over the whole chapter.
  const later = new Set(kept.filter(candidate => candidate.page > chapters[candidate.parent].page).map(candidate => candidate.parent));
  kept = kept.filter(candidate => candidate.page > chapters[candidate.parent].page || later.has(candidate.parent));
  const parentSet = new Set(kept.map(candidate => candidate.parent)), parents = parentSet.size;
  // Sections "at" their own chapter's first page, beyond the first of each chapter, cannot be told apart by page.
  const atStart = new Map();
  for (const candidate of kept) if (candidate.page === chapters[candidate.parent].page) atStart.set(candidate.parent, (atStart.get(candidate.parent) || 0) + 1);
  let stuck = 0; for (const count of atStart.values()) stuck += Math.max(0, count - 1);
  if (report) { report.run = kept.length; report.kept = kept.length; report.parents = parents; report.stuck = stuck; }
  const fail = verdict => { if (report) report.verdict = verdict; return []; };
  if (kept.length < MIN_SECTIONS) return fail('too few');
  if (kept.length < candidates.length * (1 - MAX_SET_ASIDE)) return fail('too many set aside');
  if (stuck > kept.length * MAX_STUCK_ON_CHAPTER_PAGE) return fail('pages too coarse');
  if (parents < MIN_SECTION_PARENTS) {
    // one chapter only: believed for a long list that lost nothing and does not run to the end of the book
    const lone = [...parentSet][0];
    if (!(kept.length >= LONE_PARENT_MIN_SECTIONS && kept.length >= candidates.length * 0.9 && lone < chapters.length - 1)) return fail('one chapter only');
  }
  if (report) report.verdict = 'accepted';
  return kept.map(candidate => ({ ...candidate.row, label: candidate.label, page: candidate.page }));
}

const prominence = entry => (Number(entry.size) || 0) * (entry.bold ? 1.15 : 1);
const readingOrder = (a, b) => (Number(a.pageNumber) || 0) - (Number(b.pageNumber) || 0) || (a.rotated - b.rotated) || ((Number.isFinite(a.column) ? a.column : a.start) - (Number.isFinite(b.column) ? b.column : b.start)) || (a.order - b.order);
const median = list => { if (!list.length) return 0; const sorted = list.slice().sort((a, b) => a - b), middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };

// Sections from the entries of a contents page. `entries` are all the entries extractContentsEntries found (in their
// pages), `chapterEntries` the ones chaptersFromContentsEntries chose as chapters (the same objects), and
// `resolve(entry)` the book page an entry points to. An entry that is not a chapter is a section when it comes after a
// chapter in the order the contents are read (each page, left column to right, top to bottom) and is not set more
// prominently than the chapters. Front and back matter and entries without a page are never sections; entries that
// say "chapter" are not either when the chapters themselves say it (they are chapters whose page could not be read,
// and end the chapter before them). `report`, when given, is filled with how the entries were sorted.
export function sectionsFromContentsEntries(entries, chapterEntries, { resolve, totalPages = 0, report } = {}) {
  if (!Array.isArray(entries) || !Array.isArray(chapterEntries) || typeof resolve !== 'function') return [];
  if (report) report.skipped = { beforeFirstChapter: 0, label: 0, frontBack: 0, keyword: 0, moreProminent: 0, noPage: 0, boundary: 0, afterBoundary: 0, duplicate: 0, restart: 0 };
  const chapterRows = chapterEntries.map(entry => ({ entry, page: resolve(entry) })).filter(row => Number.isFinite(row.page)).sort((a, b) => a.page - b.page);
  if (chapterRows.length < MIN_CHAPTERS) { if (report) report.verdict = 'no chapters'; return []; }
  if (chapterRows.filter(row => labelLooksBroken(normalizeLabel(row.entry.label))).length > chapterRows.length * MAX_BROKEN_CHAPTERS) { if (report) report.verdict = 'chapter titles garbled'; return []; }
  const indexOf = new Map(chapterRows.map((row, index) => [row.entry, index])), isChapter = new Set(chapterEntries);
  const chapterProminence = Math.min(...chapterRows.map(row => prominence(row.entry))), chapterSize = Math.min(...chapterRows.map(row => Number(row.entry.size) || 0));
  // An indented entry is a heading of a lower level: only a bigger size (not bold alone) sets it above chapters that are not bold.
  const tooProminent = entry => entry.indented ? (Number(entry.size) || 0) > chapterSize * 1.05 + 0.01 : prominence(entry) > chapterProminence + 0.01;
  const chaptersSayChapter = chapterEntries.filter(entry => hasChapterKeyword(normalizeLabel(entry.label))).length >= chapterEntries.length * 0.5;
  // Chapters set apart by their type from what is listed under them: a heading in the chapters' own type that is not a
  // chapter is then a chapter that was missed. (When the chapters are told by the word "chapter" alone, that word is the sign.)
  const others = entries.filter(entry => entry && entry.label && !isChapter.has(entry) && Number.isFinite(resolve(entry)));
  const othersProminence = median(others.map(prominence)), distinct = chapterProminence > othersProminence * 1.05;
  // Back matter (a glossary, an index) set exactly like the sections, with a page number of its own, is listed like them: a part of the last chapter
  // as far as the scrubber is concerned. Set apart from them (bigger, bolder, unnumbered) it ends the chapter before it.
  const setLikeSections = entry => Number.isFinite(resolve(entry)) && Math.abs(prominence(entry) - othersProminence) <= Math.max(0.5, othersProminence * 0.05);
  const styles = [...new Set(chapterEntries.map(entry => (entry.bold ? 'b' : 'r') + '|' + (Math.round((Number(entry.size) || 0) * 2) / 2)))].map(key => { const [weight, size] = key.split('|'); return { bold: weight === 'b', size: Number(size) }; });
  const chapterLike = entry => !entry.indented && styles.some(style => Boolean(entry.bold) === style.bold && Math.abs((Number(entry.size) || 0) - style.size) <= Math.max(0.5, style.size * 0.05));
  // A brief contents (chapters only) followed by the full one lists each chapter twice: the repeat is the chapter again.
  const twins = new Map(chapterRows.map((row, index) => [normalizeLabel(row.entry.label).toLowerCase() + '|' + row.page, index]));
  const candidates = [], seen = new Set();
  let parent = -1;
  for (const entry of entries.filter(entry => entry && entry.label).sort(readingOrder)) {
    // A chapter whose page cannot be told leaves what follows it without a parent.
    if (isChapter.has(entry)) { parent = indexOf.has(entry) ? indexOf.get(entry) : -1; continue; }
    const twin = twins.get(normalizeLabel(entry.label).toLowerCase() + '|' + resolve(entry));
    if (twin !== undefined) { parent = twin; continue; }
    const label = normalizeLabel(entry.label), skip = reason => { if (report) report.skipped[reason]++; };
    const readable = plausibleLabel(label), plainBackMatter = STRONG_BACK_MATTER.test(label) && setLikeSections(entry);
    if (readable && !PAGE_FURNITURE.test(label) && ((chaptersSayChapter && hasChapterKeyword(label)) || (distinct && chapterLike(entry) && !IMPRINT.test(label)) || (((STRONG_BACK_MATTER.test(label) && !plainBackMatter) || DIVIDER.test(label)) && !entry.indented))) { if (parent >= 0) skip('boundary'); parent = -1; continue; }
    if (parent < 0) { skip('beforeFirstChapter'); continue; }
    if (!readable) { skip('label'); continue; }
    if (isFrontOrBackMatter(label) && !plainBackMatter) { skip('frontBack'); continue; }
    if (hasChapterKeyword(label) && chaptersSayChapter) { skip('keyword'); continue; }
    if (tooProminent(entry)) { skip('moreProminent'); continue; }
    const page = resolve(entry);
    if (!Number.isFinite(page)) { skip('noPage'); continue; }
    // A contents list repeated on several pages of the book lists each entry once.
    const key = label.toLowerCase() + '@' + page;
    if (seen.has(key)) { skip('duplicate'); continue; }
    seen.add(key);
    candidates.push({ label, page, parent, broken: labelLooksBroken(label), row: {} });
  }
  // After the last chapter, two entries in a row that point before that chapter begins are another list starting (the figures
  // or tables that follow a contents page): it, and what follows it, are not parts of the last chapter.
  const lastIndex = chapterRows.length - 1, lastPage = chapterRows[lastIndex].page;
  for (let i = 0; i + 1 < candidates.length; i++) {
    if (candidates[i].parent === lastIndex && candidates[i].page < lastPage && candidates[i + 1].parent === lastIndex && candidates[i + 1].page < lastPage) { if (report) report.skipped.restart = candidates.length - i; candidates.length = i; break; }
  }
  return settleSections(candidates, chapterRows.map(row => ({ page: row.page })), totalPages, report);
}

// Sections from an outline (PDF bookmarks, EPUB or MOBI navigation): `rows` are {label, page, depth, ...} in outline
// order. The chapters are what chaptersFromOutline finds; the sections are the rows of the next level down, each under
// a chapter row (a part of a front-matter or back-matter entry, an appendix for instance, is not a part of a chapter).
export function sectionsFromOutline(rows, options = {}) {
  const level = outlineChapterLevel(rows, options), report = options.report;
  if (!level) { if (report) report.verdict = 'no chapters'; return []; }
  const chapters = level.chapters, indexOfPage = new Map(chapters.map((chapter, index) => [chapter.page, index]));
  // Bookmarks named after the files a book was made from (its chapters are then titled from the contents page, see the reader) are not garbled
  // titles: the sections under them keep their own titles, which are still checked one by one.
  const fileNamed = chapters.filter(chapter => looksLikeFileName(chapter.label)).length >= chapters.length * 0.6;
  if (!fileNamed && chapters.filter(chapter => labelLooksBroken(normalizeLabel(chapter.label))).length > chapters.length * MAX_BROKEN_CHAPTERS) { if (report) report.verdict = 'chapter titles garbled'; return []; }
  // A flat outline (chapters and sections at one depth, the chapters told apart by their writing): every other entry is a
  // section of the chapter that last began before it.
  if (level.flat) {
    const candidates = [];
    let parent;
    for (const row of rows || []) {
      const page = Math.round(Number(row.page)), label = normalizeLabel(row.label);
      if (indexOfPage.has(page) && chapters[indexOfPage.get(page)].label === label) { parent = indexOfPage.get(page); continue; }
      if (parent === undefined || !plausibleLabel(label) || !Number.isFinite(page) || page < 1) continue;
      candidates.push({ label, page, parent, broken: labelLooksBroken(label), row });
    }
    return settleSections(candidates, chapters, Number(options.totalPages) || 0, report);
  }
  const below = [...new Set((rows || []).map(row => Number(row.depth) || 0).filter(depth => depth > level.depth))].sort((a, b) => a - b)[0];
  if (below === undefined) { if (report) report.verdict = 'no level below chapters'; return []; }
  const stack = [], candidates = [];
  for (const row of rows || []) {
    const depth = Number(row.depth) || 0;
    while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
    const above = stack[stack.length - 1]?.row;
    stack.push({ depth, row });
    if (depth !== below || !above) continue;
    const parent = indexOfPage.get(Math.round(Number(above.page)));
    const label = normalizeLabel(row.label), page = Math.round(Number(row.page));
    // (a "Further reading" or "Notes" bookmark under a chapter is a section of it: leaving it out would let the section before it name its pages)
    if (parent === undefined || !plausibleLabel(label) || !Number.isFinite(page) || page < 1) continue;
    candidates.push({ label, page, parent, broken: labelLooksBroken(label), row });
  }
  return settleSections(candidates, chapters, Number(options.totalPages) || 0, report);
}

// The chapter and the section a page belongs to: the last chapter that has begun and, inside it, the section that
// began last (the first of them when several begin on that page). Either may be missing (a page before the first
// chapter; a chapter page before its first section).
export function headingsForPage(chapters, sections, page) {
  let chapter = null;
  for (const candidate of chapters || []) { if (candidate.page > page) break; chapter = candidate; }
  if (!chapter) return { chapter: null, section: null };
  let section = null;
  for (const candidate of sections || []) { if (candidate.page > page) break; if (candidate.page >= chapter.page && (!section || candidate.page > section.page)) section = candidate; }
  return { chapter, section };
}

// The chapters with their sections beneath them, as nested items (label, page, kind, subitems) for the contents panel.
export function contentsTree(chapters, sections) {
  return (chapters || []).map((chapter, index) => {
    const next = chapters[index + 1]?.page ?? Infinity;
    return { ...chapter, kind: 'chapter', subitems: (sections || []).filter(section => section.page >= chapter.page && section.page < next).map(section => ({ ...section, kind: 'section' })) };
  });
}
