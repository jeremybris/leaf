// The chapters and sections of a text book (an EPUB, KEPUB, MOBI, AZW3, AZW or FB2): the book's own navigation, as the
// contents panel shows it. A text book says what its chapters are, so the chapter rules of chapters.js (written for a
// contents page read off a PDF, which ask for chapters of a certain number and length and judge each entry's title) are
// not applied to it; the scrubber at the foot of the reader shows every chapter the navigation names.
//   - A lone entry at the top that holds the whole navigation (the book's title, with every chapter under it) is a
//     wrapper, not a chapter.
//   - The level of the navigation that holds the chapters is the one whose entries are named like chapters ("CHAPTER
//     XXXIX - In which...", "Capítulo 3", "12. The Sea"), when at least half of some level's entries are; otherwise the
//     shallowest level with three entries or more (a book of two parts, each of many chapters, has its chapters one
//     level down; a book of ten chapters with sections under them has them at the top); otherwise the top level.
//   - Every entry at that level or above it is a chapter (a part is a mark on the scrubber too); every entry below it
//     is a section of the chapter before it. The order is the navigation's.
// Rows are the navigation flattened: [{label, page, depth, href, goTo}], in the navigation's order.

const CHAPTER_LIKE = /^\s*(?:chapter|chap\.?|chapitre|kapitel|cap[ií]tulo|capitolo|глава|rozdział|hoofdstuk|kapittel|第[一二三四五六七八九十百零〇\d]+[章回話话])\b|^\s*(?:\d{1,3}|[ivxlcdm]{1,8})\s*[.:)\-–—]?\s+\S|^\s*(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/i;
export const looksLikeChapter = label => CHAPTER_LIKE.test(String(label || ''));

// The depth whose entries are the chapters, and the depth above which entries are wrappers: { top, level }.
export function chapterDepth(rows) {
  const entries = (rows || []).filter(row => row && Number.isFinite(Number(row.depth)));
  if (!entries.length) return { top: 0, level: 0 };
  const count = depth => entries.filter(row => Number(row.depth) === depth).length;
  const deepest = Math.max(...entries.map(row => Number(row.depth)));
  let top = Math.min(...entries.map(row => Number(row.depth)));
  while (count(top) === 1 && top < deepest) top++;   // (a lone entry holding the rest is a wrapper)
  const depths = []; for (let depth = top; depth <= deepest; depth++) if (count(depth)) depths.push(depth);
  const named = depths.find(depth => { const at = entries.filter(row => Number(row.depth) === depth); return at.length >= 2 && at.filter(row => looksLikeChapter(row.label)).length * 2 >= at.length; });
  const level = named ?? depths.find(depth => count(depth) >= 3) ?? depths[0];
  return { top, level };
}

// The chapters and the sections: { chapters, sections, level }, each entry as it came (label, page, href, goTo), in the navigation's order.
export function navigationChapters(rows, { totalPages = 0 } = {}) {
  const entries = (rows || []).filter(row => row && String(row.label || '').trim() && Number.isFinite(Number(row.page)));
  const { top, level } = chapterDepth(entries);
  const within = row => !totalPages || (Number(row.page) >= 1 && Number(row.page) <= totalPages);
  const chapters = entries.filter(row => Number(row.depth) >= top && Number(row.depth) <= level && within(row));
  const sections = entries.filter(row => Number(row.depth) > level && within(row));
  return { chapters, sections, level };
}
