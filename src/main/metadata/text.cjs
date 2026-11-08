// Text helpers for matching a book to a catalogue record: normalised forms of titles and names, similarity
// between them, and the small parsers the providers share (years, ISBNs, HTML snippets).

const DIACRITICS = /[̀-ͯ]/g;
const PUNCTUATION = /[^\p{L}\p{N}\s]+/gu;
const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'and', '&', 'in', 'on', 'to', 'for', 'de', 'la', 'le', 'der', 'die', 'das', 'el', 'los', 'las', 'il', 'lo']);
// What a file name or a catalogue appends to a title that is not part of it: an edition, a format, a release tag.
const TITLE_NOISE = /\b(?:unabridged|abridged|audiobook|audio book|ebook|e-book|kindle edition|paperback|hardcover|large print|illustrated edition|annotated edition|special edition|collector'?s edition|anniversary edition|deluxe edition|revised edition|updated edition|international edition|\d+(?:st|nd|rd|th) edition|first edition|second edition|third edition|a novel|a memoir|the complete series|complete edition|retail|epub|pdf|mobi|azw3?|digital|scan|c2c|hq|webrip)\b/gi;
const BRACKETED = /\s*[([{][^)\]}]*[)\]}]\s*/g;

// Lower case, no accents, no punctuation, one space between words.
function normalize(text) {
  return String(text || '').normalize('NFKD').replace(DIACRITICS, '').toLowerCase().replace(/[’'`]/g, '').replace(PUNCTUATION, ' ').replace(/\s+/g, ' ').trim();
}
// The title as a catalogue would hold it: bracketed notes and edition words dropped, a subtitle after a colon or dash set aside.
function cleanTitle(title) {
  const text = String(title || '').replace(BRACKETED, ' ').replace(TITLE_NOISE, ' ').replace(/\s+/g, ' ').trim();
  return text.replace(/^[\s\-–—:;,.]+|[\s\-–—:;,.]+$/g, '');
}
// The part of a title before its subtitle ("Dune: Part One" -> "Dune"); the whole title when it has none.
function mainTitle(title) {
  const text = cleanTitle(title), cut = text.search(/\s*[:–—]\s+|\s+-\s+|,\s+or\s+|\s+\(or\s+/i);
  return cut > 0 ? text.slice(0, cut).trim() : text;
}
const words = text => normalize(text).split(' ').filter(Boolean);
const significantWords = text => words(text).filter(word => !STOP_WORDS.has(word));

// How alike two strings are, 0..1: the share of words they have in common (Dice), with the order of the words
// counted a little through their longest common run. Numbers must agree exactly ("Vol. 2" is not "Vol. 3").
function similarity(a, b) {
  const first = words(a), second = words(b);
  if (!first.length || !second.length) return 0;
  if (first.join(' ') === second.join(' ')) return 1;
  const counts = new Map();
  for (const word of first) counts.set(word, (counts.get(word) || 0) + 1);
  let shared = 0;
  for (const word of second) { const left = counts.get(word) || 0; if (left) { shared++; counts.set(word, left - 1); } }
  const dice = (2 * shared) / (first.length + second.length);
  // How much of each side's significant words the other side has: a title that adds a word of its own
  // ("Dune Messiah" against "Dune") is another book, however well the rest agrees.
  const coverage = (from, into) => { const significant = significantWords(from.join(' ')), set = new Set(into); return significant.length ? significant.filter(word => set.has(word)).length / significant.length : 1; };
  const numbersA = first.filter(word => /^\d+$/.test(word)), numbersB = second.filter(word => /^\d+$/.test(word));
  const numbersAgree = !numbersA.length || !numbersB.length || numbersA.some(number => numbersB.includes(number));
  return Math.max(0, Math.min(1, (dice * 0.5 + coverage(first, second) * 0.25 + coverage(second, first) * 0.25) * (numbersAgree ? 1 : 0.5)));
}
// Titles are compared on their main part and on the whole, whichever reads closer.
function titleSimilarity(a, b) {
  return Math.max(similarity(cleanTitle(a), cleanTitle(b)), similarity(mainTitle(a), mainTitle(b)) * 0.97, similarity(mainTitle(a), cleanTitle(b)) * 0.9, similarity(cleanTitle(a), mainTitle(b)) * 0.9);
}
// Authors are written in several ways ("Brown, Brian Arthur", "B. A. Brown", "Brian Brown"): the family name must agree and the rest counts.
function authorSimilarity(a, b) {
  const first = personWords(a), second = personWords(b);
  if (!first.length || !second.length) return 0;
  const lastA = first[first.length - 1], lastB = second[second.length - 1];
  if (lastA !== lastB && !(lastA.length > 3 && lastB.length > 3 && (lastA.startsWith(lastB) || lastB.startsWith(lastA)))) return first.some(word => word.length > 3 && second.includes(word)) ? 0.4 : 0;
  const restA = first.slice(0, -1), restB = second.slice(0, -1);
  if (!restA.length || !restB.length) return 0.8;
  if (restA.join(' ') === restB.join(' ')) return 1;
  // Given names against initials ("Brian Arthur" and "B. A."): the initials must agree, the first one at least.
  const initials = list => list.map(word => word[0]).join('');
  if (initials(restA) === initials(restB) || (restA[0][0] === restB[0][0] && (restA.some(word => word.length === 1) || restB.some(word => word.length === 1)))) return 0.9;
  if (restA[0][0] === restB[0][0]) return 0.7;
  return 0.6;
}
// "Brown, Brian Arthur" -> ["brian", "arthur", "brown"]; initials kept as single letters, suffixes dropped.
function personWords(name) {
  let text = String(name || '').trim();
  if (text.includes(',')) { const [family, given] = text.split(',', 2); text = (given || '') + ' ' + family; }
  return normalize(text.replace(/\b(?:jr|sr|phd|md|dr|mr|mrs|ms|ed|eds|editor|illustrator|translator|et al)\b\.?/gi, ' ')).split(' ').filter(Boolean);
}
// The best agreement between two lists of authors.
function authorsSimilarity(listA, listB) {
  const a = (Array.isArray(listA) ? listA : [listA]).map(String).filter(Boolean), b = (Array.isArray(listB) ? listB : [listB]).map(String).filter(Boolean);
  if (!a.length || !b.length) return null;
  let best = 0;
  for (const x of a) for (const y of b) best = Math.max(best, authorSimilarity(x, y));
  return best;
}

// The four-digit year in a date or a string ("2013-05-01", "May 2013", "c2013"), or null.
function yearOf(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return value >= 1000 && value <= 2200 ? value : null;
  const match = /(?:^|\D)((?:1[5-9]|20|21)\d\d)(?!\d)/.exec(String(value));
  return match ? Number(match[1]) : null;
}
// ISBN-10 and ISBN-13 digits only; ISBN-10s are turned into ISBN-13s so that catalogues can be compared.
function isbn13(value) {
  const digits = String(value || '').replace(/[^\dXx]/g, '').toUpperCase();
  if (digits.length === 13 && /^\d{13}$/.test(digits)) return digits;
  if (digits.length !== 10) return '';
  const core = '978' + digits.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
  return core + String((10 - (sum % 10)) % 10);
}
const isIsbn = value => { const digits = String(value || '').replace(/[^\dXx]/g, ''); return digits.length === 10 || digits.length === 13; };

// Text from an HTML fragment: tags dropped, entities decoded, white space settled.
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™' };
function decodeEntities(text) {
  return String(text || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') { const number = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10); return Number.isFinite(number) ? String.fromCodePoint(number) : match; }
    const named = ENTITIES[code.toLowerCase()]; return named === undefined ? match : named;
  });
}
function htmlToText(html) {
  return decodeEntities(String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|h\d|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
// A short, tidy description for the library: paragraphs kept, length capped.
const tidyDescription = (text, max = 6000) => htmlToText(text).replace(/\n{3,}/g, '\n\n').slice(0, max).trim();

// Genres from a catalogue's subjects: BISAC paths split ("Fiction / Fantasy / Epic"), duplicates dropped, at most `max`.
function tidyGenres(list, max = 8) {
  const seen = new Set(), out = [];
  for (const item of Array.isArray(list) ? list : [list]) {
    for (const part of String(item || '').split(/\s*[/>|]\s*/)) {
      const genre = part.replace(/\s+/g, ' ').trim();
      if (!genre || genre.length > 40 || /^\d+$/.test(genre)) continue;
      const key = normalize(genre);
      if (!key || seen.has(key) || /^(?:general|fiction|nonfiction|non fiction|other|misc|miscellaneous)$/.test(key)) continue;
      seen.add(key); out.push(genre);
      if (out.length >= max) return out;
    }
  }
  return out;
}

module.exports = { normalize, cleanTitle, mainTitle, similarity, titleSimilarity, authorSimilarity, authorsSimilarity, personWords, yearOf, isbn13, isIsbn, decodeEntities, htmlToText, tidyDescription, tidyGenres };
