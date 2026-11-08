// Text search shared by the readers: the text of a PDF page built from PDF.js text items, and matching that
// tolerates the ways a book's text differs from what was typed (case, curly quotes, runs of white space).

// Builds a page's text from PDF.js text items in reading order. Items that touch (a word split across two
// items) are joined as they are; a gap of more than a third of the text size, or a line end, becomes a space.
// `spans` maps stretches of the text back to the items they came from, for marking matches on the page.
export function pageTextFromItems(items) {
  let text = '', previous = null;
  const spans = [];
  (items || []).forEach((item, index) => {
    const str = typeof item?.str === 'string' ? item.str : '';
    if (str) {
      if (previous && text && !/\s$/.test(text)) {
        const run = Math.hypot(Number(previous.transform?.[0]) || 0, Number(previous.transform?.[1]) || 0), size = run || 10;
        // along the text (the previous item's own direction: across the page for ordinary text, up it for text that is turned) and across it
        const ux = run ? Number(previous.transform[0]) / run : 1, uy = run ? Number(previous.transform[1]) / run : 0;
        const dx = (Number(item.transform?.[4]) || 0) - (Number(previous.transform?.[4]) || 0), dy = (Number(item.transform?.[5]) || 0) - (Number(previous.transform?.[5]) || 0);
        const sameLine = Math.abs(dy * ux - dx * uy) <= size * 0.5;
        const gap = dx * ux + dy * uy - (Number(previous.width) || 0);
        if (!sameLine || gap > size * 0.3 || gap < -size) text += ' ';
      }
      spans.push({ start: text.length, end: text.length + str.length, index });
      text += str;
      previous = item;
    }
    if (item?.hasEOL && text && !/\s$/.test(text)) text += ' ';
  });
  return { text, spans };
}

// Lower-cases text one character at a time (so offsets stay those of the original) and straightens quotes.
const QUOTES = { '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'", '“': '"', '”': '"', '„': '"', '‟': '"', '″': '"', '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', ' ': ' ' };
export function normalizeText(text) {
  let out = '';
  for (const char of String(text || '')) {
    const mapped = QUOTES[char] || char, lower = mapped.toLowerCase();
    out += lower.length === mapped.length ? lower : mapped;
  }
  return out;
}

// The query as typed, ready for matching: normalised like the text, with runs of white space made single.
export function normalizeQuery(query) { return normalizeText(query).replace(/\s+/g, ' ').trim(); }

// A regular expression that finds the (normalised) query in normalised text, where a space in the query
// matches any run of white space in the text.
export function queryPattern(query) {
  const normalized = normalizeQuery(query);
  if (!normalized) return null;
  const source = normalized.split(' ').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  return new RegExp(source, 'g');
}

// Every place the query occurs in `text` (already normalised), as {offset, length}, up to `limit` of them.
export function findMatches(text, query, limit = Infinity) {
  const pattern = queryPattern(query);
  if (!pattern || !text) return [];
  const matches = [];
  let match;
  while ((match = pattern.exec(text)) && matches.length < limit) {
    if (!match[0].length) { pattern.lastIndex++; continue; }
    matches.push({ offset: match.index, length: match[0].length });
  }
  return matches;
}

// Which items of a page a match covers: the spans overlapping [offset, offset + length).
export function spansCovering(spans, offset, length) {
  const end = offset + length;
  return (spans || []).filter(span => span.start < end && span.end > offset);
}

// A short excerpt around a match, for a title or a list.
export function excerptAround(text, offset, length, radius = 40) {
  const start = Math.max(0, offset - radius), end = Math.min(text.length, offset + length + radius);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '');
}
