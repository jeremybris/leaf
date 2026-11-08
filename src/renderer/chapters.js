// Chapter detection for the PDF reader (a contents page read off the page, or the PDF's bookmarks). A text book — an
// EPUB, KEPUB, MOBI, AZW3, AZW or FB2 — takes its chapters from its own navigation instead (text-chapters.js).
//
// Rules (from the product requirements):
//   - a book usually has at least 5 chapters;
//   - chapters are typically 10 or more pages apart (on average);
//   - on a contents page, chapters are typically set in a bigger font, and
//     sometimes in bold, a different font, or highlighted;
//   - sections can sit inside a chapter and must not be mistaken for chapters;
//   - when chapters cannot be identified with certainty, none are generated.

export const MIN_CHAPTERS = 5;
export const MIN_MEAN_CHAPTER_GAP = 10;

const FRONT_BACK_MATTER = /^(?:cover|table of contents|contents|foreword|preface|glossary|index|epigraph|also by|praise for|about th(?:e|is) book|how to use th(?:e|is) book|reading group guide|discussion questions|landmarks|acknowledge?ments?|bibliography|references?|(?:end|foot)?notes|(?:picture |photo(?:graphy)? |image |illustration )?credits|about the (?:authors?|editors?|illustrators?)|copyright|further reading|dedication|appendix|appendices|colophon|list of (?:figures|tables|illustrations|maps|plates)|abbreviations|title page|half[- ]title|imprint|resources|useful (?:addresses|websites|contacts))\b/i;
const CHAPTER_WORD = /^(?:chapter|chapitre|kapitel|cap[ií]tulo|capitolo|part|book|unit|lesson|lecture|section|module|day|week|step)\s+(?:\d{1,3}|[ivxlcdm]{1,8}|\||one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)(?!\w)/i;
// The word "chapter" itself (in a few languages) at the start of an entry: the surest sign of a chapter on a contents page.
const CHAPTER_KEYWORD = /^(?:chapter|chapitre|kapitel|cap[ií]tulo|capitolo)\b/i;
export const hasChapterKeyword = label => CHAPTER_KEYWORD.test(String(label || '').trim());
const LEADING_NUMBER = /^(?:\d{1,3}|[ivxlcdm]{1,8})[.:)]?\s+[^\d\s.]/i;
// A page number may arrive with a few leader dots stuck to its front (".40").
const BARE_NUMBER = /^\s*[.․…·•_]{0,3}\s*(\d{1,4})\s*$/;
// "26-27": a spread, or a short run of pages; the entry starts on the first page of the range. A span of years
// ("800–1542", "1946–2013") is a date, not a page number. A range that runs backwards ("72-13") is a page range
// whose second number was misread, and still begins on its first page.
const PAGE_RANGE = /^\s*[.․…·•_]{0,3}\s*(\d{1,4})\s*[-\u2013\u2014]\s*(\d{1,4})\s*$/;
export function pageNumberOf(text) { const bare = BARE_NUMBER.exec(text || ''); if (bare) return Number(bare[1]); const range = PAGE_RANGE.exec(text || ''); if (!range) return null; const from = Number(range[1]), to = Number(range[2]); return to < from || to - from <= 20 ? from : null; }
const isPageNumber = text => pageNumberOf(text) !== null;
const LEADER = /^[\s.․…·•_\-–—]*$/;
// A title item that ends in its own run of leader dots ("LIFE-FORMS......"), after which the page number follows as an item of its own.
const TRAILING_LEADER = /[.․…·•_]{2,}\s*$/;
// A run of leader dots (or a wide blank) between a title and its page number, when a PDF keeps the whole
// "Title ........ 23" line in one text item.
const LEADER_RUN = '(?:[.․…·•_](?:\\s*[.․…·•_])+|\\s{3,})';
const TITLE_LEADER_NUMBER = new RegExp('^(.*?)(\\s*' + LEADER_RUN + '\\s*)(\\d{1,4}(?:\\s*[-\\u2013\\u2014]\\s*\\d{1,4})?)\\s*$');
const WORD_ORDINALS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50 };

// "ABCDEF+Helvetica-BoldOblique" -> "helvetica": weight and style are tracked separately from the family.
export const fontFamily = name => String(name || '').replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/\s*(?:bold|black|heavy|semibold|demibold|light|medium|italic|oblique|regular|roman|condensed|narrow)\s*/gi, '').trim().toLowerCase();

function romanValue(text) {
  const values = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
  const letters = String(text).toLowerCase();
  let total = 0;
  for (let i = 0; i < letters.length; i++) {
    const value = values[letters[i]] || 0, next = values[letters[i + 1]] || 0;
    total += value < next ? -value : value;
  }
  return total;
}

// The ordinal of an explicitly numbered chapter label ("Chapter 3", "Part IV", "7 The Sea"), or null.
export function chapterOrdinal(label) {
  const text = String(label || '').trim();
  const word = CHAPTER_WORD.exec(text);
  const token = word ? word[0].split(/\s+/).pop() : (LEADING_NUMBER.test(text) ? text.split(/[\s.:)]/)[0] : '');
  if (!token) return null;
  // Recognised text reads a plain-stroke digit 1 as a bar or a lowercase L ("CHAPTER |." / "Chapter l.").
  if (token === '|' || token === 'l') return 1;
  if (/^\d+$/.test(token)) return Number(token);
  if (/^[ivxlcdm]+$/i.test(token)) return romanValue(token);
  return WORD_ORDINALS[token.toLowerCase()] ?? null;
}

export const isFrontOrBackMatter = label => FRONT_BACK_MATTER.test(String(label || '').trim());

// Bookmarks are sometimes left with the names of the production files that made the book ("F3_GoY_Ch05A-I",
// "ch03_final.indd") rather than titles. Such labels are code-like: no spaces, letters and digits joined by
// underscores or hyphens, or a document file extension.
export function looksLikeFileName(label) {
  const text = String(label || '').trim();
  if (!text) return false;
  if (/\.(?:indd|idml|qxd|qxp|pdf|docx?|ai|psd|eps|tiff?|txt|xml|html?)$/i.test(text)) return true;
  if (/\s/.test(text)) return false;
  return /[_-]/.test(text) && /\d/.test(text) && /[a-z]/i.test(text);
}
export const mostLabelsLookLikeFileNames = rows => (rows || []).length > 0 && rows.filter(row => looksLikeFileName(row.label)).length >= rows.length * 0.6;
// "F3_GoY_Ch05A-I" -> "Chapter 5": the chapter number buried in a file name, when the contents page gives nothing better.
export function chapterLabelFromFileName(label) {
  const match = /(?:^|[^a-z])ch(?:apter|ap|p)?[\s_.-]*0*(\d{1,3})(?!\d)/i.exec(String(label || ''));
  return match ? 'Chapter ' + Number(match[1]) : '';
}
export const looksLikeNumberedChapter = label => CHAPTER_WORD.test(String(label || '').trim()) || LEADING_NUMBER.test(String(label || '').trim());

export function normalizeLabel(text) {
  let label = String(text || '').replace(/\s+/g, ' ').trim();
  // Collapse letter-spaced words ("A N I M A L" -> "ANIMAL") while leaving real one-letter words alone.
  label = label.replace(/(?:^|(?<=\s))(?:[^\W\d_]\s){2,}[^\W\d_](?=\s|$)/g, match => match.replace(/\s+/g, ''));
  label = label.replace(/[\s.․…·•_\-–—]+$/g, '').replace(/^[\s.․…·•_\-–—]+/g, '').trim();
  // A bullet, a leader dot or a stray mark read as a lone lowercase letter or symbol in front of a capitalised
  // title ("o HUMAN MIGRATION", "z CHAPTER 2").
  return label.replace(/^(?:\p{Ll}|[^\p{L}\p{N}\s]{1,2})\s+(?=\p{Lu})/u, '').trim();
}

function meanGap(pages) {
  if (pages.length < 2) return 0;
  return (pages[pages.length - 1] - pages[0]) / (pages.length - 1);
}

// Final confidence gate. `rows` are {label, page, ...} where page is a 1-based reader page.
export function passesChapterRules(rows, { totalPages = 0, minCount = MIN_CHAPTERS, minMeanGap = MIN_MEAN_CHAPTER_GAP } = {}) {
  if (!rows || rows.length < minCount) return false;
  const pages = rows.map(row => Number(row.page));
  for (let i = 1; i < pages.length; i++) if (!(pages[i] > pages[i - 1])) return false;
  if (meanGap(pages) < minMeanGap) return false;
  if (totalPages > 0) {
    if (pages[pages.length - 1] > totalPages) return false;
    // Chapters span most of a book; a list confined to a small slice is a set of sections.
    if ((pages[pages.length - 1] - pages[0]) < Math.min(totalPages, Math.max(minCount * minMeanGap, totalPages * 0.25))) return false;
  }
  return true;
}

function cleanRows(rows, totalPages, { keepBackMatter = false } = {}) {
  const valid = (rows || [])
    .filter(row => row && Number.isFinite(Number(row.page)) && Number(row.page) >= 1 && (!totalPages || Number(row.page) <= totalPages))
    .map(row => ({ ...row, label: normalizeLabel(row.label), page: Math.round(Number(row.page)) }))
    .filter(row => row.label.length >= 2 && row.label.length <= 160 && !/^\d+$/.test(row.label) && (keepBackMatter || !isFrontOrBackMatter(row.label)))
    .sort((a, b) => a.page - b.page || (Number(a.depth) || 0) - (Number(b.depth) || 0));
  const seen = new Set(), unique = [];
  for (const row of valid) {
    if (seen.has(row.page)) continue;
    seen.add(row.page);
    unique.push(row);
  }
  return unique;
}

// Structured outlines (PDF bookmarks, EPUB navigation): rows carry `depth`. The chapter level is the
// shallowest depth (cumulatively) that produces at least MIN_CHAPTERS entries which satisfy the rules.
// Parent levels (parts) are kept alongside the chapters, matching how a contents page presents them.
// {depth, chapters}: the depth of the outline that holds the chapters (rows deeper than it are the parts of a chapter, see
// sections.js) and the chapters themselves; null when the outline does not give a confident chapter list.
export function outlineChapterLevel(rows, options = {}) {
  const totalPages = Number(options.totalPages) || 0, minCount = options.minCount || MIN_CHAPTERS;
  const depths = [...new Set((rows || []).map(row => Number(row.depth) || 0))].sort((a, b) => a - b);
  for (const depth of depths) {
    const candidates = cleanRows((rows || []).filter(row => (Number(row.depth) || 0) <= depth), totalPages);
    if (candidates.length >= minCount) {
      // A flat outline lists chapters and their sections at one depth. The chapters are then the entries written
      // in capitals among entries that are not ("010 BEFORE SCIENCE BEGAN" above "016 Early Metallurgy"), or the
      // entries that begin with the word "chapter"; the rest are their sections.
      if (depths.length === 1) {
        const all = (rows || []).filter(row => (Number(row.depth) || 0) <= depth);
        for (const pick of [row => isCapitals(row.label), row => hasChapterKeyword(row.label)]) {
          const chosen = all.filter(pick);
          if (chosen.length < minCount || chosen.length >= all.length * 0.8) continue;
          const chapters = cleanRows(chosen, totalPages, { keepBackMatter: true });
          if (chapters.length >= minCount && passesChapterRules(chapters, { ...options, totalPages })) return { depth, chapters, flat: true };
        }
      }
      return passesChapterRules(candidates, { ...options, totalPages }) ? { depth, chapters: candidates } : null;
    }
  }
  return null;
}
// A label set in capitals: letters, and none of them lowercase (a leading page number or numeral does not count).
export const isCapitals = label => { const text = String(label || '').replace(/^\s*\d{1,4}\s+/, ''); return /\p{Lu}{2}/u.test(text) && !/\p{Ll}/u.test(text); };
// Outlines that write the printed page number in front of every title ("010 BEFORE SCIENCE BEGAN"): the titles without the numbers.
export function stripLeadingPageNumbers(rows) {
  const list = rows || [], numbered = list.filter(row => /^\s*\d{1,4}\s+\S/.test(String(row.label || '')));
  if (list.length < 3 || numbered.length < list.length * 0.6) return list;
  // The number taken off a title is kept as `printed`: the page the book itself says the entry begins on.
  return list.map(row => { const match = /^\s*(\d{1,4})\s+/.exec(String(row.label || '')); return match ? { ...row, label: String(row.label).slice(match[0].length), printed: Number(match[1]) } : { ...row }; });
}
export function chaptersFromOutline(rows, options = {}) {
  return outlineChapterLevel(rows, options)?.chapters || [];
}

// --- Contents-page text analysis (PDF) -------------------------------------------------------

const sizeOf = item => Math.hypot(Number(item.transform?.[0]) || 0, Number(item.transform?.[1]) || 0) || Number(item.height) || 0;
const angleOf = item => Math.atan2(Number(item.transform?.[1]) || 0, Number(item.transform?.[0]) || 1);
const round = (value, step) => Math.round(value / step) * step;
const unionBox = boxes => ({ left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)), bottom: Math.min(...boxes.map(box => box.bottom)), top: Math.max(...boxes.map(box => box.top)) });

// Groups pdf.js text items of one page into entries: {label, number, size, bold, fontName, box, ...}.
// Each entry is a horizontal (or rotated) run of text that belongs together; the page number is the bare
// number immediately before or after the label on the same baseline.
// `columnGap` is the gap (in multiples of the text size) that separates columns; recognised text arrives as
// single words, so a smaller gap than for PDF text runs is used for it.
export function extractContentsEntries(items, fonts = {}, pageWidth = 612, { columnGap = 3 } = {}) {
  const glyphs = (items || [])
    .filter(item => item && typeof item.str === 'string' && item.str.trim() && Array.isArray(item.transform) && item.transform.length >= 6)
    .flatMap(item => {
      const size = sizeOf(item), angle = angleOf(item), sin = Math.sin(angle), rotated = Math.abs(sin) > 0.7, font = fonts[item.fontName] || {};
      const x = Number(item.transform[4]), y = Number(item.transform[5]), width = Number(item.width) || 0, direction = rotated ? Math.sign(sin) || 1 : 1;
      const fontName = fontFamily(font.name || item.fontName || ''), bold = Boolean(item.bold || font.bold || font.black || /bold|black|heavy|semibold|demibold/i.test(font.name || item.fontName || ''));
      return splitLeaderNumber(item.str, width).map(part => {
        const start = part.offset, extent = part.extent, px = rotated ? x : x + start, py = rotated ? y + start * direction : y;
        return {
          str: part.str, size, rotated, x: px, y: py, extent, fontName, bold, joined: part.joined,
          // "main" runs along the reading direction, "cross" across lines, "order" grows from the first line downwards.
          main: rotated ? py * direction : px, cross: rotated ? px : py, order: rotated ? px * direction : -py,
          box: rotated ? { left: px - size, right: px + size, bottom: Math.min(py, py + extent * direction), top: Math.max(py, py + extent * direction) } : { left: px, right: px + extent, bottom: py, top: py + size },
        };
      });
    });
  const lines = [];
  for (const glyph of glyphs.sort((a, b) => (a.rotated - b.rotated) || (a.order - b.order) || (a.main - b.main))) {
    // The nearest line that fits takes the glyph: a stray mark just above a row must not draw in the wide leader dots of the row beneath it.
    let line = null, nearest = Infinity;
    for (const candidate of lines) {
      const distance = Math.abs(candidate.cross - glyph.cross);
      // The tolerance follows the smaller of the two sizes: a display numeral set in 120-point type does not take the small text beside it onto its line.
      if (candidate.rotated === glyph.rotated && distance <= Math.max(1.5, 0.35 * Math.min(candidate.size, glyph.size)) && distance < nearest) { line = candidate; nearest = distance; }
    }
    // A line's position is the average of its glyphs' baselines weighted by their width, so a long run of text sets
    // where the line is and a stray mark that happened to come first cannot pull the rest of the line away from it.
    if (line) { const weight = Math.max(glyph.extent, 1); line.cross = (line.cross * line.weight + glyph.cross * weight) / (line.weight + weight); line.order = (line.order * line.weight + glyph.order * weight) / (line.weight + weight); line.weight += weight; line.glyphs.push(glyph); line.size = Math.max(line.size, glyph.size); }
    else lines.push({ rotated: glyph.rotated, cross: glyph.cross, order: glyph.order, size: glyph.size, weight: Math.max(glyph.extent, 1), glyphs: [glyph] });
  }
  // The lines cut into entries: once as they come, and once more with the page's columns known (from the entries that carry
  // a page number), so that a line of large type that runs close up to the next column's margin — "INTRODUCTION" with "NORTH"
  // of the column beside it — is cut there, where the segments are too close for the gap to tell.
  const segmentLines = columns => {
    const entries = [];
    for (const line of lines) {
      line.glyphs.sort((a, b) => a.main - b.main);
      // Split the line into segments at large gaps (separate columns). Leader dots stay in for now: they bridge
      // the gap between a title and its page number. A page number reached across leader dots ends its entry,
      // so that the next column's title on the same line (which may follow after only a small gap) starts a new one.
      const segments = [];
      const isText = glyph => glyph && !LEADER.test(glyph.str) && !isPageNumber(glyph.str);
      for (let i = 0; i < line.glyphs.length; i++) {
        const glyph = line.glyphs[i], next = line.glyphs[i + 1];
        const last = segments[segments.length - 1], leader = LEADER.test(glyph.str), number = !leader && isPageNumber(glyph.str);
        let gapLimit = Math.max(columnGap * Math.max(glyph.size, last?.size || 0), columnGap >= 3 ? 24 : 10);
        // Numerals standing on their own in a row (the display numbers that count a book's chapters) are separate unless they nearly touch.
        if (!leader && isPageNumber(glyph.str) && last && last.glyphs.every(item => LEADER.test(item.str) || isPageNumber(item.str))) gapLimit = Math.min(gapLimit, Math.max(glyph.size, last.size) * 0.6);
        // A lone glyph followed by a gap wider than a word space (a page number of the column to the left, a stray
        // mark in the margin) does not begin the text that follows it.
        const afterLoneGlyph = last && last.glyphs.length === 1 && !leader && !LEADER.test(last.glyphs[0].str) && glyph.main - last.end > 1.5 * Math.min(glyph.size, last.size);
        // Columns set close together put one entry's page number right before the next entry's title on the same
        // line. When the title text continues after this number, the number belongs to one of the two entries: in a
        // list that puts the number first ("010 BEFORE SCIENCE BEGAN  044 THE EUROPEAN…") it begins the next entry;
        // in a list that puts it last ("GEOGRAPHY 16  MOONS 64") it ends the one before.
        const textFollows = number && isText(next) && next.main - (glyph.main + glyph.extent) <= gapLimit;
        const lastHasText = last && last.glyphs.some(isText), lastFirst = last && last.glyphs.find(item => !LEADER.test(item.str));
        const beginsNextEntry = textFollows && lastHasText && lastFirst && isPageNumber(lastFirst.str) && last.glyphs.length >= 2;
        // A glyph standing at another column's margin, clear of the text before it, begins that column's entry.
      const atMargin = columns && !leader && columns.some(margin => Math.abs(glyph.main - margin) <= Math.max(2, glyph.size * 0.15)) && last && Math.abs(glyph.main - last.start) > Math.max(2, glyph.size * 0.15) && glyph.main - last.end >= Math.min(glyph.size, last.size) * 0.4;
      if (last && glyph.main - last.end <= gapLimit && (!last.closed || leader) && !afterLoneGlyph && !beginsNextEntry && !atMargin) {
          const previous = last.glyphs[last.glyphs.length - 1];
          last.glyphs.push(glyph); last.end = Math.max(last.end, glyph.main + glyph.extent); last.size = Math.max(last.size, glyph.size);
          if (leader) last.leader = true;
          else if (number && lastHasText && (glyph.joined || LEADER.test(previous.str) || TRAILING_LEADER.test(previous.str) || textFollows)) last.closed = true;
        }
        else segments.push({ glyphs: [glyph], start: glyph.main, end: glyph.main + glyph.extent, size: glyph.size, leader, closed: false });
      }
      for (const segment of segments) { segment.glyphs = segment.glyphs.filter(glyph => !LEADER.test(glyph.str)); if (segment.glyphs.length) segment.start = segment.glyphs[0].main; }
      const kept = segments.filter(segment => segment.glyphs.length);
      // A bare number sitting right-aligned after a label (classic "Title       23") joins that label. A label
      // that already ends in a number of its own ("China 2200 B.C.-A.D. 500 ...... 72") still takes a bare number
      // that follows closely: the page number is the one at the end of the line.
      for (let i = kept.length - 1; i > 0; i--) {
        const segment = kept[i], previous = kept[i - 1];
        // An entry that already reached its page number across leader dots is complete: a number further along the line (the folio in the margin) is not its own.
        if (previous.closed || segment.glyphs.length !== 1 || !isPageNumber(segment.glyphs[0].str) || !previous.glyphs.some(glyph => !isPageNumber(glyph.str))) continue;
        // A number standing at another column's margin is that column's (a page number stacked under a title there), not this line's.
        if (columns && columns.some(margin => Math.abs(segment.start - margin) <= Math.max(2, segment.size * 0.15)) && Math.abs(segment.start - previous.start) > Math.max(2, segment.size * 0.15)) continue;
        const gap = segment.start - previous.end, numbered = segmentNumber(previous);
        // (a label that begins with a number of its own, "3 The Sea", takes the bare number at the end of its line as its page as well)
        if ((!numbered && gap <= pageWidth * 0.85) || (numbered && (numbered.glyph === previous.glyphs[previous.glyphs.length - 1] || numbered.glyph === previous.glyphs[0]) && previous.glyphs.length >= 2 && gap <= pageWidth * 0.25)) {
          previous.glyphs.push(...segment.glyphs); previous.end = segment.end; previous.leader = previous.leader || segment.leader; kept.splice(i, 1);
        }
      }
      for (const segment of kept) entries.push(segmentEntry(segment, line));
    }
    return entries;
  };
  const first = assignIndents(mergeStackedTitles(segmentLines(null)), pageWidth), margins = columnMargins(first, pageWidth);
  return margins.length >= 2 ? assignIndents(mergeStackedTitles(segmentLines(margins)), pageWidth) : first;
}

// Chapters on a contents page start at the margin of their column; the sections beneath them are indented.
// Entries are grouped into columns by where they start (starts far apart belong to different columns), and
// each entry learns how far it sits from its column's margin: `indent` in points, `indented` when that is
// more than a small step. Only entries with a title count; a page number standing on its own does not.
// The columns of a contents page: the margins at which its entries start (see assignIndents), left to right, one per column.
export function columnMargins(entries, pageWidth = 612) { return columnsOf(entries, pageWidth).filter(column => !column.rotated).map(column => column.margin); }
function columnsOf(entries, pageWidth = 612) {
  // Columns are laid out from the positions where at least two entries with a page number start; a stray mark
  // read off a picture, which rarely carries a number and never shares its position, cannot found a column.
  const listed = entries.filter(entry => entry.label && Number.isFinite(entry.number) && Number.isFinite(entry.start));
  const stops = [];
  for (const entry of listed.slice().sort((a, b) => (a.rotated - b.rotated) || (a.start - b.start))) {
    const stop = stops[stops.length - 1];
    if (stop && stop.rotated === entry.rotated && entry.start - stop.start <= Math.max(3, entry.size * 0.3)) stop.count++;
    else stops.push({ rotated: entry.rotated, start: entry.start, count: 1 });
  }
  const shared = stops.filter(stop => stop.count >= 2), columns = [];
  for (const stop of shared.length ? shared : stops) {
    const column = columns[columns.length - 1];
    if (column && column.rotated === stop.rotated && stop.start - column.last <= pageWidth * 0.15) column.last = stop.start;
    else columns.push({ rotated: stop.rotated, margin: stop.start, last: stop.start });
  }
  // A column with a single chapter in it has that chapter alone at its margin: a lone start a little to the
  // left of a column's first shared position is the column's margin.
  for (const stop of stops.filter(stop => stop.count < 2)) {
    const index = columns.findIndex(column => column.rotated === stop.rotated && stop.start < column.margin && column.margin - stop.start <= pageWidth * 0.15);
    if (index < 0) continue;
    const previous = columns[index - 1];
    if (previous && previous.rotated === stop.rotated && stop.start - previous.last <= pageWidth * 0.15) continue;
    columns[index].margin = stop.start;
  }
  return columns;
}
export function assignIndents(entries, pageWidth = 612) {
  const columns = columnsOf(entries, pageWidth);
  for (const entry of entries) {
    if (!entry.label || !Number.isFinite(entry.start)) continue;
    let column = null;
    for (const candidate of columns) if (candidate.rotated === entry.rotated && (!column || Math.abs(candidate.margin - entry.start) < Math.abs(column.margin - entry.start))) column = candidate;
    entry.column = column ? column.margin : entry.start;
    entry.indent = column ? Math.max(0, entry.start - column.margin) : 0;
    entry.indented = entry.indent > Math.max(entry.size * 0.8, 5);
  }
  return entries;
}

// Recognised page numbers lose their first digit when it stands against the leader dots ("....I28" is read
// as 28, "....262" as 62). Numbers run upwards down a column of a contents page, so a number that breaks
// that order is given back a first digit: the smallest one that makes it fit between its neighbours.
export function repairOcrNumbers(entries) {
  // Only entries with a real title take part: stray marks with a number of their own would mislead their neighbours.
  const listed = (entries || []).filter(entry => entry.label && /\p{L}{2}/u.test(entry.label) && Number.isFinite(entry.number) && Number.isFinite(entry.start));
  // Entries are compared with their neighbours in the same column (indented sections included), as assignIndents laid the columns out.
  const columns = [];
  for (const entry of listed.slice().sort((a, b) => (a.rotated - b.rotated) || (a.start - b.start))) {
    const key = Number.isFinite(entry.column) ? entry.column : entry.start, column = columns.find(candidate => candidate.rotated === entry.rotated && Math.abs(candidate.start - key) <= 40);
    if (column) column.entries.push(entry);
    else columns.push({ rotated: entry.rotated, start: key, entries: [entry] });
  }
  for (const column of columns) {
    const list = column.entries.sort((a, b) => a.order - b.order);
    for (let i = 0; i < list.length; i++) {
      const previous = list[i - 1]?.number ?? null, number = list[i].number;
      // The next number to fit under is the first one after this entry that is not itself broken (below the previous one).
      const next = list.slice(i + 1).find(entry => previous === null || entry.number >= previous)?.number ?? null;
      const outOfOrder = (previous !== null && number < previous) || (next !== null && number > next && previous !== null && next >= previous);
      if (!outOfOrder || number >= 1000) continue;
      // With a neighbour on one side only, the repaired number must stay close to it; otherwise one wrong
      // number would drag every number after it along.
      for (let digit = 1; digit <= 9; digit++) {
        const repaired = Number(String(digit) + number);
        const fits = (previous === null || repaired >= previous) && (next === null || repaired <= next) && (previous === null || next === null ? (previous !== null ? repaired - previous : next - repaired) <= 60 : true);
        if (fits) { list[i].number = repaired; list[i].numberRepaired = true; break; }
      }
    }
  }
  return entries;
}

// Page numbers that lost their leading digits, whoever read them: a typeface that draws the 1 as a plain stroke
// leaves it out of the text layer a PDF carries ("INSECTS ..... 150" arrives as 50, "118" as 8), just as the
// recognition run here does. A contents list runs upwards, page by page and column by column (the left column
// from top to bottom, then the next column, then the next page), so a number that breaks that order is given back
// the digits that make it fit. The fewest changes that put the whole list in order are made, and a change is kept only when
//   - numbers that stand as read hold it in place on both sides (a list that merely restarts, at the end of the
//     contents or after a gap, is left as it is),
//   - one answer fits: the lowest and the highest way of ordering the list give the same number, and
//   - two digits are only put in front of a number whose neighbours in the list both stand as read.
// Digits go missing far more often than they turn up, so setting a number aside as unreliable costs much more than
// giving it its digits back. A list that is already in order is not touched. `maxNumber` (the book's page count)
// rules out numbers that cannot exist. Returns the entries (mutated) for chaining.
const KEEP_COST = 0, ONE_DIGIT_COST = 2, TWO_DIGIT_COST = 3, IGNORE_COST = 10, TIE_STEP = 1e-8;
export function repairNumbersByOrder(entries, { maxNumber = 9999 } = {}) {
  const limit = Math.min(9999, Math.max(1, Math.floor(Number(maxNumber)) || 9999));
  const column = entry => Number.isFinite(entry.column) ? entry.column : entry.start;
  const listed = (entries || []).filter(entry => entry.label && /\p{L}{2}/u.test(entry.label) && Number.isInteger(entry.number) && entry.number >= 0 && entry.number <= limit && Number.isFinite(entry.start) && Number.isFinite(entry.order))
    .sort((a, b) => (Number(a.pageNumber) || 0) - (Number(b.pageNumber) || 0) || (a.rotated - b.rotated) || (column(a) - column(b)) || (a.order - b.order));
  if (listed.length < 3) return entries;
  // What each number may have been: as read, or with one or two digits in front of it.
  const candidates = listed.map(entry => {
    const options = [{ value: entry.number, cost: KEEP_COST }];
    if (entry.number > 0) for (let prefix = 1; prefix <= 99; prefix++) {
      const value = Number(String(prefix) + String(entry.number));
      if (value <= limit) options.push({ value, cost: prefix < 10 ? ONE_DIGIT_COST : TWO_DIGIT_COST });
    }
    return options;
  });
  // Cheapest way to put the list in order, entry by entry. State: the value of the last entry taken into the order
  // (slot 0 is "none yet", slot v + 1 is "v"); an entry is either given one of its possible values, not lower than
  // the last, or set aside (left as read, outside the order). `bias` breaks ties towards lower (+) or higher (-) numbers.
  const solve = bias => {
    const size = limit + 2, steps = [];
    let cost = new Float64Array(size).fill(Infinity);
    cost[0] = 0;
    for (let i = 0; i < listed.length; i++) {
      const lowest = new Float64Array(size), lowestAt = new Int16Array(size);
      let best = Infinity, at = 0;
      for (let slot = 0; slot < size; slot++) { if (cost[slot] < best) { best = cost[slot]; at = slot; } lowest[slot] = best; lowestAt[slot] = at; }
      const next = new Float64Array(size), from = new Int16Array(size), chose = new Int16Array(size);
      for (let slot = 0; slot < size; slot++) { next[slot] = cost[slot] + IGNORE_COST; from[slot] = slot; chose[slot] = -1; }
      candidates[i].forEach((option, index) => {
        const slot = option.value + 1, total = lowest[slot] + option.cost + bias * TIE_STEP * option.value;
        if (total < next[slot]) { next[slot] = total; from[slot] = lowestAt[slot]; chose[slot] = index; }
      });
      steps.push({ from, chose });
      cost = next;
    }
    let slot = 0;
    for (let s = 1; s < cost.length; s++) if (cost[s] < cost[slot]) slot = s;
    const picked = new Array(listed.length).fill(-1);
    for (let i = listed.length - 1; i >= 0; i--) { picked[i] = steps[i].chose[slot]; slot = steps[i].from[slot]; }
    return picked;
  };
  const low = solve(1), high = solve(-1);
  const kept = [];
  listed.forEach((entry, i) => { if (low[i] === 0 && high[i] === 0) kept.push(i); });
  if (!kept.length) return entries;
  const standing = new Set(kept);
  listed.forEach((entry, i) => {
    if (i <= kept[0] || i >= kept[kept.length - 1] || low[i] <= 0 || high[i] <= 0) return;
    const chosen = candidates[i][low[i]];
    if (chosen.value !== candidates[i][high[i]].value) return;
    if (chosen.cost === TWO_DIGIT_COST && !(standing.has(i - 1) && standing.has(i + 1))) return;
    entry.numberRead = entry.number; entry.number = chosen.value; entry.numberRepaired = true;
  });
  return entries;
}

// Chapter labels whose number the recognition could not read ("CHAPTER é. THE HUMAN WORLD", "CHAPTER |.")
// are given the number their place between the readable ones implies.
const ORDINAL_TOKEN = /^((?:chapter|chapitre|kapitel|cap[ií]tulo|capitolo)\s+)(\S+?)([.:)\-–—]?)(\s|$)/i;
export function repairChapterOrdinals(chapters) {
  const list = chapters.slice().sort((a, b) => a.number - b.number);
  for (let i = 0; i < list.length; i++) {
    const entry = list[i], match = ORDINAL_TOKEN.exec(entry.label);
    // A readable number, roman numeral or number word is left as the book prints it; only an unreadable token changes.
    if (!match || (chapterOrdinal(entry.label) !== null && !/^[|l]$/.test(match[2]))) continue;
    const before = i > 0 ? chapterOrdinal(list[i - 1].label) : null, after = i + 1 < list.length ? chapterOrdinal(list[i + 1].label) : null;
    const implied = before !== null && after !== null ? (after - before === 2 ? before + 1 : null) : before !== null ? before + 1 : after !== null && after > 1 ? after - 1 : null;
    if (implied === null) continue;
    entry.label = match[1] + implied + match[3] + entry.label.slice(match[0].length - match[4].length);
  }
  return chapters;
}

// "Chapter 5: Main Quest ........ 149" held in one text item becomes three glyphs (title, leader, number) so the
// number is found the same way as when the PDF keeps them apart. Widths are shared out by character, with
// leader dots and blanks counted as narrow. Items with nothing to split come back as they are.
const LEADER_CHAR = /[\s.․…·•_]/;
function splitLeaderNumber(str, width) {
  const match = TITLE_LEADER_NUMBER.exec(str);
  if (!match || !match[3]) return [{ str, offset: 0, extent: width, joined: false }];
  const pieces = [match[1], match[2], match[3]].filter(piece => piece.length);
  const weight = text => [...text].reduce((sum, char) => sum + (LEADER_CHAR.test(char) ? 0.45 : 1), 0), total = weight(str) || 1;
  const parts = [];
  let offset = 0;
  for (const piece of pieces) {
    const extent = width * weight(piece) / total;
    parts.push({ str: piece, offset, extent, joined: true });
    offset += extent;
  }
  return parts;
}

function dominantSize(glyphs) {
  const sorted = glyphs.slice().sort((a, b) => a.size - b.size), total = sorted.reduce((sum, glyph) => sum + Math.max(glyph.extent, 0.1), 0);
  let covered = 0;
  for (const glyph of sorted) { covered += Math.max(glyph.extent, 0.1); if (covered >= total / 2) return glyph.size; }
  return sorted[sorted.length - 1]?.size || 0;
}

function segmentNumber(segment) {
  const first = segment.glyphs[0], last = segment.glyphs[segment.glyphs.length - 1];
  if (segment.glyphs.length >= 2 && isPageNumber(last.str)) return { value: pageNumberOf(last.str), glyph: last };
  if (segment.glyphs.length >= 2 && isPageNumber(first.str)) return { value: pageNumberOf(first.str), glyph: first };
  return null;
}

function segmentEntry(segment, line) {
  const glyphs = segment.glyphs, last = glyphs[glyphs.length - 1];
  const only = glyphs.length === 1 && isPageNumber(glyphs[0].str) ? pageNumberOf(glyphs[0].str) : null;
  const number = only === null ? segmentNumber(segment) : null;
  // Lowercase roman folios ("Preface ..... iv") are dropped from the label; single capitals are kept (they may be letter-spaced words).
  const words = glyphs.filter(glyph => glyph !== number?.glyph && !LEADER.test(glyph.str) && !(glyph === last && glyphs.length >= 2 && /^\s*[ivxlcdm]{1,8}\s*$/.test(glyph.str)));
  const label = only === null ? normalizeLabel(words.map(glyph => glyph.str).join(' ')) : '';
  const styled = words.filter(glyph => !isPageNumber(glyph.str));
  // The size of the entry is the size most of its title is set in (a recognised text layer sizes odd words differently).
  const size = styled.length ? dominantSize(styled) : segment.size;
  const lead = styled.filter(glyph => glyph.size >= size * 0.92);
  const labelBox = words.length ? unionBox(words.map(glyph => glyph.box)) : null, numberBox = number ? number.glyph.box : null;
  // A number far to the side of its label (no leader dots between them) may belong to a title stacked under it instead.
  const numberDetached = Boolean(number && !number.glyph.joined && !segment.leader && labelBox && (numberBox.left - labelBox.right > size * 3 || labelBox.left - numberBox.right > size * 3) && !glyphs.some(glyph => /\.{2,}/.test(glyph.str)));
  return {
    label, number: number ? number.value : null, numberSize: number ? round(number.glyph.size, 0.5) : null, bareNumber: only, numberBox, numberDetached, size: round(size, 0.5),
    // Lists that put the page number before the title ("010 BEFORE SCIENCE BEGAN") wrap the title under itself without a number.
    numberFirst: Boolean(number && number.glyph === glyphs[0]), labelStart: words.length ? Math.min(...words.map(glyph => glyph.main)) : segment.start,
    // Bold when most of the title is bold (a recognised text layer may set the odd word in another font).
    bold: lead.length > 0 && lead.filter(glyph => glyph.bold).reduce((sum, glyph) => sum + glyph.extent, 0) >= lead.reduce((sum, glyph) => sum + glyph.extent, 0) * 0.5, fontName: lead.map(glyph => glyph.fontName).sort()[0] || '',
    rotated: line.rotated, order: line.order, start: segment.start, box: unionBox(glyphs.map(glyph => glyph.box)), glyphs,
  };
}

// Stacked title lines with no page number ("ANIMAL" over "KINGDOM") become one entry, and so does a title that
// wraps onto a second line which carries the page number ("Chapter 7: Tour of the" over "Capital Wasteland ... 303").
// On a page set in columns the line above an entry is not always the previous entry, so the recent ones are searched.
const sameStyle = (a, b) => a.fontName === b.fontName && a.bold === b.bold && Math.abs(a.size - b.size) <= 0.5;
function mergeStackedTitles(entries) {
  const merged = [];
  const sorted = entries.slice().sort((a, b) => (a.rotated - b.rotated) || (a.order - b.order) || (a.start - b.start));
  for (const entry of sorted) {
    let partner = -1;
    if (entry.label && entry.bareNumber === null) {
      // Only the nearest earlier line of the same column can be the line above; entries on that line from other
      // columns are passed over.
      for (let i = merged.length - 1; i >= 0 && i >= merged.length - 12; i--) {
        const last = merged[i], reach = Math.max(last.size, entry.size), gap = entry.order - last.order;
        if (last.rotated !== entry.rotated || gap <= 0) continue;
        if (Math.abs(last.start - entry.start) > reach * 1.5 && Math.abs((last.labelStart ?? last.start) - entry.start) > reach * 1.5) continue;
        if (gap > reach * 1.6 || !last.label || last.bareNumber !== null || (last.number !== null && !last.numberFirst)) break;
        const display = i === merged.length - 1 && entry.number === null && last.number === null && Math.max(last.size, entry.size) >= Math.min(last.size, entry.size) * 1.3;
        const wrapped = entry.number !== null && !entry.numberDetached && last.number === null && sameStyle(last, entry) && !/[.!?]$/.test(last.label) && (last.label + ' ' + entry.label).length <= 120;
        // "010 BEFORE" over "SCIENCE BEGAN": the line beneath a number-first entry, in its style and without a number of its own, is the rest of its title.
        const continued = entry.number === null && last.number !== null && last.numberFirst && sameStyle(last, entry) && !/[.!?]$/.test(last.label) && (last.label + ' ' + entry.label).length <= 120;
        if (display || wrapped || continued) partner = i;
        break;
      }
    }
    if (partner >= 0) {
      const last = merged[partner], bigger = entry.size > last.size ? entry : last;
      const keepsNumber = entry.number === null && last.number !== null;
      merged[partner] = { ...bigger, label: normalizeLabel(last.label + ' ' + entry.label), parts: [...(last.parts || [last.label]), ...(entry.parts || [entry.label])], number: keepsNumber ? last.number : entry.number, numberSize: keepsNumber ? last.numberSize : entry.numberSize, numberBox: keepsNumber ? last.numberBox : entry.numberBox, numberDetached: keepsNumber ? last.numberDetached : entry.numberDetached, numberFirst: keepsNumber ? last.numberFirst : false, labelStart: last.labelStart ?? last.start, start: last.start, order: entry.order, glyphs: [...last.glyphs, ...entry.glyphs], box: unionBox([last.box, entry.box]) };
      continue;
    }
    merged.push(entry);
  }
  return merged;
}

function boxDistance(box, x, y) {
  const dx = x < box.left ? box.left - x : x > box.right ? x - box.right : 0;
  const dy = y < box.bottom ? box.bottom - y : y > box.top ? y - box.top : 0;
  return Math.hypot(dx, dy);
}

// Big display titles that carry their page number in a nearby badge (a circled number) claim the nearest free one.
export function attachNearbyNumbers(entries, bodySize = bodyStyle(entries)?.size || 0) {
  if (!bodySize) return entries;
  // A badge is set near the size of the text; the display numerals that count the chapters of a book are not badges.
  const free = entries.filter(entry => entry.bareNumber !== null && !entry.label && entry.size <= bodySize * 2.5).map(entry => ({ value: entry.bareNumber, size: entry.size, x: (entry.box.left + entry.box.right) / 2, y: (entry.box.bottom + entry.box.top) / 2, used: false }));
  const titles = entries.filter(entry => entry.label && entry.number === null && entry.size >= bodySize * 1.5).sort((a, b) => b.size - a.size);
  for (const title of titles) {
    const radius = Math.max(3 * title.size, 50);
    let best = null;
    for (const badge of free) {
      if (badge.used) continue;
      const distance = boxDistance(title.box, badge.x, badge.y);
      if (distance <= radius && (!best || distance < best.distance)) best = { badge, distance };
    }
    if (best) { best.badge.used = true; title.number = best.badge.value; title.numberSize = best.badge.size ?? null; title.numberFromBadge = true; }
  }
  return entries;
}

// Contents laid out as a page number on one line and the title beneath (or above) it: each title without a
// number claims the bare number that sits directly next to it, aligned with it, and no further away than
// about one line. Every number is used once. Returns the entries (mutated) for chaining.
export function attachStackedNumbers(entries) {
  const numbers = (entries || []).filter(entry => entry.bareNumber !== null && !entry.label).map(entry => ({ entry, value: entry.bareNumber, box: entry.box, order: entry.order, x: (entry.box.left + entry.box.right) / 2 }));
  for (const entry of entries || []) if (entry.label && entry.numberDetached && entry.numberBox) numbers.push({ entry, value: entry.number, box: entry.numberBox, order: entry.order, x: (entry.numberBox.left + entry.numberBox.right) / 2, detached: true });
  if (!numbers.length) return entries;
  const titles = (entries || []).filter(entry => entry.label && entry.number === null);
  // Numbers pick their titles (nearest aligned title, the one beneath preferred) so a heading above a number
  // does not take it away from the entry the number belongs to.
  for (const number of numbers.sort((a, b) => a.order - b.order)) {
    let best = null;
    for (const title of titles) {
      if (title.number !== null || title === number.entry || title.rotated !== number.entry.rotated) continue;
      // A number stacked with its title is set near the title's size; a display numeral many times larger counts chapters and is not a page number.
      if (number.entry.size > Math.max(title.size, 8) * 2.5) continue;
      const reach = Math.max(title.size, 8) * 1.8, vertical = title.order - number.order, distance = Math.abs(vertical);
      if (distance < 0.5 || distance > reach) continue;
      const centre = (title.box.left + title.box.right) / 2, overlap = Math.min(number.box.right, title.box.right) - Math.max(number.box.left, title.box.left);
      if (!(overlap > 0 || Math.abs(number.x - centre) <= Math.max(title.size, 8) * 2.5)) continue;
      const score = distance + (vertical > 0 ? 0 : reach * 0.5);
      if (!best || score < best.score) best = { title, score };
    }
    if (!best) continue;
    const title = best.title;
    title.number = number.value; title.numberSize = number.entry.size ?? null; title.numberFromStack = true; title.numberBox = number.box; title.box = unionBox([title.box, number.box]);
    if (number.detached) { const donor = number.entry; donor.number = null; donor.numberBox = null; donor.numberDetached = false; donor.box = donor.glyphs?.length ? unionBox(donor.glyphs.filter(glyph => !isPageNumber(glyph.str)).map(glyph => glyph.box)) : donor.box; }
  }
  mergeStackedTitleLines(entries);
  return entries;
}
// A title set over several lines with its number beneath the last ("CENTRAL &" / "SOUTH" / "AMERICA" / "82"): the lines above
// the one the number went to, in its style and column, close above it and with no number of their own, are the rest of
// its title. They are joined into it, top to bottom, and taken out of the list.
function mergeStackedTitleLines(entries) {
  const taken = new Set();
  for (const title of entries) {
    if (!title.numberFromStack || !title.label || taken.has(title)) continue;
    const lines = [];
    let below = title;
    for (;;) {
      let above = null;
      for (const entry of entries) {
        if (entry === title || taken.has(entry) || !entry.label || entry.number !== null || entry.bareNumber !== null || entry.rotated !== below.rotated || !sameStyle(entry, below)) continue;
        const gap = below.order - entry.order, reach = Math.max(entry.size, below.size);
        if (gap <= 0 || gap > reach * 1.6 || Math.abs(entry.start - below.start) > reach * 1.5) continue;
        if (!above || entry.order > above.order) above = entry;
      }
      if (!above || (above.label + ' ' + title.label).length > 120) break;
      lines.unshift(above); taken.add(above); below = above;
    }
    if (!lines.length) continue;
    const parts = [...lines.map(line => line.label), title.label];
    title.label = parts.join(' ').replace(/\s+/g, ' ').trim(); title.parts = parts; title.order = lines[0].order; title.start = Math.min(title.start, ...lines.map(line => line.start)); title.labelStart = Math.min(title.labelStart ?? title.start, ...lines.map(line => line.labelStart ?? line.start));
    title.box = unionBox([title.box, ...lines.map(line => line.box)]); title.glyphs = [...lines.flatMap(line => line.glyphs || []), ...(title.glyphs || [])];
  }
  for (let i = entries.length - 1; i >= 0; i--) if (taken.has(entries[i])) entries.splice(i, 1);
}

// An entry's style: the size, weight and typeface of its title, and the size its page number is set in (to the point).
const styleKey = entry => `${entry.size}|${entry.bold ? 'b' : 'r'}|${entry.fontName}|${Number.isFinite(entry.numberSize) ? Math.round(entry.numberSize) : '-'}`;

function styleGroups(entries) {
  const styles = new Map();
  for (const entry of entries) {
    const key = styleKey(entry);
    if (!styles.has(key)) styles.set(key, { key, size: entry.size, bold: entry.bold, fontName: entry.fontName, entries: [] });
    styles.get(key).entries.push(entry);
  }
  // The size the page numbers of the style are set in (the middle value), where the entries carry one.
  for (const style of styles.values()) { const sizes = style.entries.map(entry => entry.numberSize).filter(size => Number.isFinite(size) && size > 0).sort((a, b) => a - b); style.numberSize = sizes.length ? sizes[Math.floor(sizes.length / 2)] : null; }
  return [...styles.values()];
}

// The most common style among entries that carry a page number is the body (section) style.
const hasLetters = label => /\p{L}{2}/u.test(String(label || ''));
export function bodyStyle(entries) {
  const usable = (entries || []).filter(entry => hasLetters(entry.label) && Number.isFinite(entry.number) && entry.number > 0);
  return styleGroups(usable).sort((a, b) => b.entries.length - a.entries.length || (a.size * (a.bold ? 1.15 : 1)) - (b.size * (b.bold ? 1.15 : 1)))[0] || null;
}

// A page number inside the title of an entry, with more words after it ("cod 18 deep-fried cod and chips", "clams 76–7 caldereta Asturiana"): the entry is a cross-reference of an index, not a chapter.
// (a list of entries that begin with the same word is a numbered series - "Level 1 Moonbase", "Level 2 Jungle Run" - and not an index)
const CROSS_REFERENCE = /\s\d{1,3}(?:[–-]\d{1,3})?\s+\p{L}/u;
function looksLikeIndex(list) {
  const matching = list.filter(entry => CROSS_REFERENCE.test(entry.label));
  if (matching.length < list.length * 0.5) return false;
  const first = new Map(); for (const entry of matching) { const word = entry.label.trim().split(/\s+/)[0].toLowerCase(); first.set(word, (first.get(word) || 0) + 1); }
  return Math.max(...first.values()) < matching.length * 0.6;
}
// Decides which contents entries are chapters. `entries` come from extractContentsEntries (possibly several pages).
// Returns rows {label, number, ...} sorted by number, or [] when chapters cannot be identified with certainty.
export function chaptersFromContentsEntries(entries, { minCount = MIN_CHAPTERS } = {}) {
  attachStackedNumbers(entries);
  const body = bodyStyle(entries);
  if (!body) return [];
  attachNearbyNumbers(entries, body.size);
  const usable = (entries || []).filter(entry => hasLetters(entry.label) && Number.isFinite(entry.number) && entry.number > 0 && entry.label.length <= 160);
  if (usable.length < minCount) return [];
  const styles = styleGroups(usable);
  const bodyKey = body.key;
  const prominence = style => style.size * (style.bold ? 1.15 : 1) + (style.fontName && style.fontName !== body.fontName ? 0.01 : 0) + (Number.isFinite(style.numberSize) && Number.isFinite(body.numberSize) && style.numberSize > body.numberSize ? 0.02 : 0);
  // A style stands above the body when its titles are larger, bold where the body is not, in another typeface, or
  // when its page numbers are set clearly larger than the body's ("010" beside a chapter at 15 pt over "016" beside a section at 10 pt).
  const biggerNumbers = style => Number.isFinite(style.numberSize) && Number.isFinite(body.numberSize) && style.numberSize >= body.numberSize * 1.25 && style.size >= body.size * 0.95;
  const moreProminent = style => style.key !== bodyKey && (style.size >= body.size * 1.12 || (style.size >= body.size * 0.95 && style.bold && !body.bold) || (style.size >= body.size * 0.95 && style.fontName && body.fontName && style.fontName !== body.fontName) || biggerNumbers(style));
  const above = styles.filter(moreProminent).sort((a, b) => prominence(b) - prominence(a));
  // Styles that differ only slightly in size (the same heading level set across a spread) form one level.
  const levels = [];
  for (const style of above) {
    const level = levels[levels.length - 1];
    if (level && level.bold === style.bold && level.fontName === style.fontName && level.size <= style.size * 1.1) level.entries.push(...style.entries);
    else levels.push({ size: style.size, bold: style.bold, fontName: style.fontName, entries: style.entries.slice() });
  }
  const dedupe = list => {
    const sorted = list.filter(entry => !isFrontOrBackMatter(entry.label)).sort((a, b) => a.number - b.number), unique = [], seen = new Set();
    for (const entry of sorted) { if (seen.has(entry.number)) continue; seen.add(entry.number); unique.push(entry); }
    return unique;
  };
  // Entries whose ordinals ("Chapter 3", "7 The Sea") run upwards with their page numbers. An entry whose page
  // number falls out of that order (a misread number) is left out rather than placed among the wrong chapters.
  const inOrdinalOrder = (list, { whenAllNumbered = false } = {}) => {
    const known = list.filter(entry => chapterOrdinal(entry.label) !== null);
    if (known.length < 2 || (whenAllNumbered && known.length < list.length)) return list;
    // The longest run of ordinals that rises through the list is kept; entries outside it are the misplaced ones.
    const ordinals = known.map(entry => chapterOrdinal(entry.label)), best = new Array(known.length).fill(1), from = new Array(known.length).fill(-1);
    for (let i = 1; i < known.length; i++) for (let j = 0; j < i; j++) if (ordinals[j] < ordinals[i] && best[j] + 1 > best[i]) { best[i] = best[j] + 1; from[i] = j; }
    let end = 0;
    for (let i = 1; i < known.length; i++) if (best[i] > best[end]) end = i;
    if (best[end] < known.length * 0.7) return null;
    const keep = new Set();
    for (let i = end; i >= 0; i = from[i]) keep.add(known[i]);
    return list.filter(entry => chapterOrdinal(entry.label) === null || keep.has(entry));
  };
  // Entries that begin with the word "chapter" are the chapters when there are enough of them and their
  // numbers run in order; the page's typography then has nothing to add.
  const keyworded = inOrdinalOrder(dedupe(usable.filter(entry => hasChapterKeyword(entry.label))));
  if (keyworded && keyworded.length >= minCount) return repairChapterOrdinals(keyworded);
  // Display numerals counting the chapters (a large 1, 2, 3… above or beside each chapter title): the titled entry
  // beneath each numeral is a chapter, whatever its words (a "Reference" section counted as chapter 7 is one).
  const counted = chaptersUnderNumerals(entries, usable, body.size, minCount);
  if (counted) return counted;
  // Sections sit indented under their chapters. Once enough chapters stand at the margin of their columns,
  // indented entries among them are sections that happened to share the chapters' style.
  const atMargin = list => {
    const margin = list.filter(entry => !entry.indented);
    return margin.length >= minCount && margin.length < list.length && list.some(entry => entry.indented) ? margin : list;
  };
  // Walk from the most prominent level downwards until at least minCount chapters are collected.
  let collected = [];
  for (const level of levels) {
    collected = collected.concat(level.entries);
    const unique = atMargin(dedupe(collected));
    if (unique.length >= minCount) return inOrdinalOrder(unique, { whenAllNumbered: true }) || unique;
  }
  // No usable typographic hierarchy: fall back to explicitly numbered chapter labels ("Chapter 3", "7 The Sea")
  // whose ordinals run upwards through the book.
  const numbered = dedupe(usable.filter(entry => chapterOrdinal(entry.label) !== null));
  if (numbered.length >= minCount) {
    const ordered = inOrdinalOrder(numbered);
    if (ordered && ordered.length >= minCount) return ordered;
  }
  // A single-level list: the entries at the margin of their columns are the chapters when others are indented
  // beneath them. Otherwise nothing sets a section apart from a chapter (no entry is set smaller, bold, in another typeface or indented, and page numbers that lie close together
  // ("Vampires 38", "Creature Guide 41") are no sign of sections without a change of type), so the whole list is the chapter list: when chapters and sections cannot be told apart, they are chapters.
  // (Whether the list is long enough, runs upwards and spans the book is judged afterwards, by passesChapterRules.)
  // (styles that differ only in the size of their page numbers, by less than the cue above needs, are one look)
  // (sizes within the margin of a measurement - the size of a title read from a picture is only as good as the picture - are one size)
  const looks = new Set(styles.map(style => `${style.bold ? 'b' : 'r'}|${style.fontName}`)), sizes = styles.map(style => style.size), sameSize = Math.max(...sizes) <= Math.min(...sizes) * 1.12;
  if (above.length === 0 && looks.size === 1 && sameSize) {
    const unique = dedupe(usable), margin = unique.filter(entry => !entry.indented);
    // (an index of cross-references - an ingredients list with the recipes' pages in its entries - is no list of chapters)
    // A list with indented entries has sections: its margin entries are the chapters, or nothing is. With too few entries at the margin to believe the layers (the indentation of a list read from a picture may be an accident, and the one "Walkthrough" heading above a run of missions is no chapter) the whole list is taken only when its entries are well apart, as before: the indentation was a cue of sections, and pages that lie close together would confirm it.
    if (margin.length < unique.length) {
      if (margin.length >= minCount) { if (!looksLikeIndex(margin)) return margin; }
      else if (unique.length >= minCount && unique.every((entry, index) => index === 0 || entry.number - unique[index - 1].number >= 8) && !looksLikeIndex(unique)) return unique;
    } else if (unique.length >= minCount && !looksLikeIndex(unique)) return unique;
  }
  return [];
}

// The chapters that display numerals count: bare numbers set at least two and a half times the body size that run
// 1, 2, 3… each claim the nearest titled entry with a page number beneath (or right beside) them. Null unless
// the numerals count at least `minCount` chapters and nearly every numeral found its chapter.
function chaptersUnderNumerals(entries, usable, bodySize, minCount) {
  const numerals = (entries || []).filter(entry => entry.bareNumber !== null && !entry.label && Number.isInteger(entry.bareNumber) && entry.bareNumber >= 1 && entry.bareNumber <= 99 && entry.size >= bodySize * 2.5).sort((a, b) => a.bareNumber - b.bareNumber || a.order - b.order);
  const run = [];
  for (const numeral of numerals) if (numeral.bareNumber === run.length + 1) run.push(numeral);
  if (run.length < minCount) return null;
  const picked = [];
  for (const numeral of run) {
    let best = null;
    for (const entry of usable) {
      if (entry.rotated !== numeral.rotated || picked.includes(entry)) continue;
      const below = entry.order - numeral.order, beside = Math.abs(entry.order - numeral.order) <= numeral.size && entry.box.left >= numeral.box.right - numeral.size * 0.2 && entry.box.left - numeral.box.right <= numeral.size;
      const overlap = Math.min(entry.box.right, numeral.box.right) - Math.max(entry.box.left, numeral.box.left), aligned = overlap > 0 || Math.abs(entry.box.left - numeral.box.left) <= numeral.size;
      const distance = beside ? Math.abs(entry.order - numeral.order) : below;
      if (!((below > 0 && below <= numeral.size * 3 && aligned) || beside)) continue;
      if (!best || distance < best.distance) best = { entry, distance };
    }
    if (best) picked.push(best.entry);
  }
  const sorted = picked.sort((a, b) => a.number - b.number), unique = [], seen = new Set();
  for (const entry of sorted) { if (seen.has(entry.number)) continue; seen.add(entry.number); unique.push(entry); }
  return unique.length >= minCount && unique.length >= run.length * 0.7 ? unique : null;
}

// The heading of a contents page: "Contents", "Table of Contents" (or the word in another language) on a line of its own. What a designer sets around it does not change that: an ellipsis ("Table of Contents..."), a colon, quotes,
// a dash, "(continued)", the accents the text recognizer leaves out ("Table des matieres"). "Table of Contents" may also stand in a short line with a few other words ("Table of Contents - Volume 1"), but not in a sentence and not in a
// link back to the page ("Back to Table of Contents"); and the long phrase read from a picture may have a letter or two wrong ("Tabie of Contenls"), though not into another word ("Table of Constants").
// The single word "contents" must be alone on its line ("any part of the contents" in a page of small print is not a heading); "index" is not a contents heading (it is the alphabetical list at the back).
const HEADING_WORD = /^(?:table of contents|contents|contenidos?|conteudo|inhaltsverzeichnis|inhaltsubersicht|inhalt|table des matieres|sommaire|indice general|indice|sumario|sommario|tabla de contenidos?)$/u, HEADING_PHRASE = 'table of contents';
const NAVIGATION_WORDS = new Set(['back', 'return', 'go', 'goto', 'to', 'see', 'jump', 'click', 'tap', 'press', 'view', 'open', 'next', 'previous', 'prev', 'top', 'home', 'up', 'in', 'on', 'at', 'from', 'by', 'about', 'using', 'use', 'with', 'this', 'your']);
const LOOK_ALIKES = new Set(['constants', 'contexts', 'contacts', 'contests', 'concepts', 'consents']);
const CONTINUED = /\(\s*(?:continued|cont\.?|cont['’]d)\s*\)/gi;
function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = row; }
  return previous[b.length];
}
export function isContentsHeading(label) {
  const bare = normalizeLabel(label).toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(CONTINUED, ' ').replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!bare) return false;
  if (HEADING_WORD.test(bare)) return true;
  const words = bare.split(' '), at = words.findIndex((word, i) => word === 'table' && words[i + 1] === 'of' && words[i + 2] === 'contents');
  if (at >= 0) return words.length <= 5 && !words.slice(0, at).some(word => NAVIGATION_WORDS.has(word));
  return bare.length >= 15 && bare.length <= 19 && editDistance(bare, HEADING_PHRASE) <= 2 && !LOOK_ALIKES.has(words[words.length - 1]);
}
// "Contents (continued)" is a heading, but the page that has it is not the first page of the contents.
export const isContinuedHeading = label => String(label).search(CONTINUED) >= 0;
// Pages that continue a contents page: pages listing entries of their own (a few numbers on the page after the contents, a table, do not count), within two pages of the best page or of each other (a contents list may begin after a title spread,
// or run on across an opening). `scanned` are the pages read: { number, score (from contentsPageScore), links }; `best` is the page the contents were found on.
export const listsEntries = scan => ((scan.score.numbered >= 8) || ((scan.links || []).length >= 8)) && (scan.score.isContents || scan.score.orderly);
export function contentsRunOf(scanned, best) {
  const pages = scanned.filter(scan => scan === best || listsEntries(scan)).map(scan => scan.number).sort((a, b) => a - b), run = new Set([best.number]);
  for (let last = best.number, i = pages.indexOf(best.number) + 1; i < pages.length && pages[i] - last <= 2; i++) { run.add(pages[i]); last = pages[i]; }
  for (let last = best.number, i = pages.indexOf(best.number) - 1; i >= 0 && last - pages[i] <= 2; i--) { run.add(pages[i]); last = pages[i]; }
  return run;
}

// Scores how much a page looks like a contents page.
// `headingRequired` is for pages that were read from pictures (a comic): lettering and artwork leave digits next to words that are no list of entries, so only a heading with a few lines under it makes such a page the contents page.
export function contentsPageScore({ links = 0, entries = [], maxNumber = Infinity, headingRequired = false }) {
  // The heading is on a line of its own (see isContentsHeading); a large heading set over an unnumbered list is merged into it by mergeStackedTitles, so each of the lines a title was made of is looked at.
  const lines = entries.flatMap(entry => entry.label ? (entry.parts || [entry.label]) : []), headings = lines.filter(isContentsHeading);
  const heading = headings.length > 0, first = headings.some(label => !isContinuedHeading(label));
  // A sentence that happens to end near a number (body text beside a table) is not a contents entry, nor is a line ending in a year the book has no page for.
  const listed = entries.filter(entry => hasLetters(entry.label) && Number.isFinite(entry.number) && entry.number <= maxNumber && entry.label.length <= 90 && entry.label.split(/\s+/).length <= 14), numbered = listed.length;
  // An index (the alphabetical list at the back) is full of "Name, 12, 45" lines; one date or "Episodes 4, 5 and 6" is not.
  const commas = entries.filter(entry => entry.label && /\d+,\s*\d+/.test(entry.glyphs?.map(glyph => glyph.str).join(' ') || '')).length, indexLike = commas >= 3 && commas > numbered * 0.5;
  // Page numbers run upwards down each column of a contents page and rarely repeat; a table of figures
  // (statistics, prices, levels) does neither, however many numbers it holds.
  const ascending = ascendingShare(listed), distinct = numbered ? new Set(listed.map(entry => entry.number)).size / numbered : 1;
  const orderly = ascending >= 0.6 && distinct >= 0.6;
  // A heading alone (the word "contents" in running text) ranks below a page that also lists numbered entries; the second page of a contents list ("(continued)") ranks by its entries, below the first.
  const score = (first ? 40 : 0) + (first && (numbered >= 4 || links >= 4) ? 60 : 0) + Math.min(links, 60) * 1.25 + Math.min(numbered, 60) * 1.5 * (heading || orderly ? 1 : ascending * distinct);
  return { score, heading, numbered, ascending, distinct, orderly, indexLike, isContents: !indexLike && (headingRequired ? heading && lines.length >= 4 : heading || ((links >= 10 || numbered >= 10) && orderly)) };
}

// The share of consecutive numbered entries (down each column) whose page numbers do not decrease.
function ascendingShare(entries) {
  const columns = [];
  for (const entry of entries.slice().sort((a, b) => (a.rotated - b.rotated) || (a.start - b.start))) {
    const column = columns[columns.length - 1];
    if (column && column.rotated === entry.rotated && entry.start - column.start <= 40) column.entries.push(entry);
    else columns.push({ rotated: entry.rotated, start: entry.start, entries: [entry] });
  }
  let pairs = 0, rising = 0;
  for (const column of columns) {
    const list = column.entries.sort((a, b) => a.order - b.order);
    for (let i = 1; i < list.length; i++) { pairs++; if (list[i].number >= list[i - 1].number) rising++; }
  }
  return pairs ? rising / pairs : 1;
}
