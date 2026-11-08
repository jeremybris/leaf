// Duplicate books. Two rules find them; a book that meets either one is a duplicate of the other, and books linked by either rule end up in one group.
//
// 1. Same title, same length: two files with the same title (once release tags, punctuation and case are set aside) and about the same number of pages (within ten)
//    are copies of one book. Numbered series are not duplicates of one another, because the number is part of the title: "Batman 1" and "Batman 2" have different
//    titles, however alike their page counts. A book whose page count is not known yet cannot be judged by this rule and is left out until the count arrives.
//    Two such books whose file names nevertheless differ (the title of each is only part of its name: "Age of Rebellion - Grand Moff Tarkin" and "Age of Rebellion -
//    Princess Leia", where the part after the dash was taken for an author) are copies only when their covers are the same picture: a different name and a different
//    cover together tell two books apart, while either alone does not ("The Hobbit" and "The Hobbit - Tolkien" are one book under two names; two editions of one book
//    with different cover art are still one book). Covers are compared only within such a cluster of alike titles, never across the whole library. Whether two covers
//    are the same picture is asked of the caller (`coverAlike`); while it does not know yet, the pair is not linked and its books are reported as `wanted`.
//
// 2. Similar size, similar name: two files whose sizes on the drive differ by no more than 5 MB and whose file names share at least three words (each of at least three
//    characters) are copies of one book even when the names are not the same, as "Britannica Illustrated Science Library (16 Vol Set) by Encyclopaedia Britannica
//    Editorial (z-lib.org).pdf" and "Britannica Illustrated Science Library (Encyclopaedia Britannica Editorial) (z-lib.org).pdf" (the same size to the byte) are.
//    It needs no page count. How much the names must agree depends on how close the sizes are, because a library is full of books that look alike (every "Nintendo
//    Players Guide", every issue of a comic) and differ by a little in size:
//      - the same size to the byte: three shared words are enough (the same file under two names);
//      - within half a percent: the shorter name must be contained in the longer one (at least 90% of its words are in it);
//      - otherwise (up to 5 MB): the names must be almost the same (at least 90% of all their words are shared).
//    Release tags ("(z-lib.org)", "Retail", "PDF", "Vol", "Set"...) and small grammar words are not counted as words. Unless the sizes are identical, two names that carry
//    numbers must carry the same ones ("Vol 1" and "Vol 2", "part 1 of 2" and "part 2 of 2", "Racing" and "Racing 2", "2016" and "2021" are different books).
import { displayTitle } from './collections.js';

export const PAGE_TOLERANCE = 10;
export const SIZE_TOLERANCE = 5 * 1024 * 1024;      // "plus or minus 5 megabytes"
export const CLOSE_SIZE_FRACTION = 0.005;            // "within half a percent" of the larger file
export const MIN_SHARED_WORDS = 3, MIN_WORD_LENGTH = 3;
const CONTAINED = 0.9, ALMOST_SAME = 0.9;
const NAMES_AGREE = 0.9;                             // a name is the other's (or part of it) when this share of its words is in the other
const COMMON_WORD_LIMIT = 400;                       // a word in more books than this is too common to start a comparison from

// "The Hobbit (2nd Edition) [Retail]" and "hobbit, the" compare equal; "Batman 001" and "Batman 1" compare equal.
export function duplicateKey(book) {
  let text = displayTitle(book).toLowerCase();
  text = text.replace(/\s*(?:\([^()]*\)|\[[^\]]*\])/g, match => /(?:19|20)\d\d/.test(match) ? ' ' + match.replace(/[^\d]/g, ' ') : ' ');
  text = text.replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  text = text.replace(/^(?:the|a|an)\s+/, '').replace(/,?\s+(?:the|a|an)$/, '');
  text = text.replace(/\b0+(\d)/g, '$1');
  return text.replace(/\s+/g, ' ').trim();
}

const pagesOf = book => { const pages = Number(book?.pageCount); return Number.isInteger(pages) && pages > 0 ? pages : null; };
const bytesOf = book => { const bytes = Number(book?.bytes); return Number.isFinite(bytes) && bytes > 0 ? bytes : null; };

// ---- rule 2: the words of a file name -----------------------------------------------------------------------------------
// Web addresses in a name ("z-lib.org", "libgen.is", "1lib.sk") are release tags, not part of the title.
const WEB_ADDRESS = /\b[\w-]+\.(?:org|com|net|info|io|to|cc|ru|me|ws|gs|su|is|li|rs|sk|lu|cn|pw|link|xyz)\b/gi;
// "16 Vol Set", "3 volumes", "12 pages": how much there is of it, not which one it is.
const QUANTITY = /\b\d+\s*(?:vols?|volumes?|sets?|pages?|pp|books)\b/gi;
// "(2)", "(3)": the mark a download gives a second copy of a file, not part of the title.
const COPY_MARK = /\(\s*\d{1,2}\s*\)/g;
// Roman numerals in a name are numbers ("Breath of Fire II", "Heroes of Might & Magic V"); a lone "I" is left alone, as it is often just a letter.
const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20 };
// Words that say nothing about which book it is: grammar, formats, release and packaging words.
const SKIPPED_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'are', 'was', 'has', 'its', 'not', 'you', 'vol', 'vols', 'volume', 'volumes', 'set', 'edition', 'ebook', 'ebooks', 'book', 'books', 'pdf', 'epub', 'mobi', 'azw', 'azw3', 'kepub', 'cbz', 'cbr', 'fb2', 'retail', 'digital', 'scan', 'scanned', 'ocr', 'complete', 'collection', 'full', 'version', 'copy', 'free', 'download', 'zlib', 'libgen', 'lib', 'org', 'com', 'www']);

// The words (letters, three characters or more, tags and filler left out), the short words (two letters: "jr", "dk", kept for the closeness test only) and the numbers in the
// name of a book's file. A number is a number ("2", "007"), an ordinal or other word with a digit in it ("1st", "3d", "vol1"), or a roman numeral ("IV").
export function nameWords(book) {
  const filename = String(book?.filename || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  const text = (filename || displayTitle(book)).replace(WEB_ADDRESS, ' ').replace(QUANTITY, ' ').replace(COPY_MARK, ' ').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const words = new Set(), minor = new Set(), numbers = new Set();
  for (const token of text.split(/[^\p{L}\p{N}]+/u)) {
    if (!token) continue;
    if (/\d/.test(token)) { const ordinal = /^(\d+)(?:st|nd|rd|th)$/.exec(token); numbers.add((ordinal ? ordinal[1] : token).replace(/^0+(?=\d)/, '')); }
    else if (ROMAN[token]) numbers.add(String(ROMAN[token]));
    else if (SKIPPED_WORDS.has(token)) continue;
    else if (token.length >= MIN_WORD_LENGTH) words.add(token);
    else if (token.length === 2) minor.add(token);
  }
  return { words, tokens: new Set([...words, ...minor]), numbers };
}

const sameSet = (x, y) => x.size === y.size && [...x].every(item => y.has(item));

// Do two books, by the names of their files and their sizes, look like one book? a and b are {bytes, names: nameWords(...)}.
export function sizeAndNameMatch(a, b, sizeTolerance = SIZE_TOLERANCE) {
  const difference = Math.abs(a.bytes - b.bytes);
  if (difference > sizeTolerance) return false;
  const small = a.names.words.size <= b.names.words.size ? a.names : b.names, large = small === a.names ? b.names : a.names;
  let shared = 0;
  for (const word of small.words) if (large.words.has(word)) shared++;
  if (shared < MIN_SHARED_WORDS) return false;
  if (difference === 0) return true;                                   // the same file under two names
  if (!sameSet(a.names.numbers, b.names.numbers)) return false;        // "Racing" and "Racing 2", "Vol 1" and "Vol 2"
  if (difference <= Math.max(a.bytes, b.bytes) * CLOSE_SIZE_FRACTION) return shared >= small.words.size * CONTAINED;
  let sharedTokens = 0;
  for (const token of a.names.tokens) if (b.names.tokens.has(token)) sharedTokens++;
  return sharedTokens >= (a.names.tokens.size + b.names.tokens.size - sharedTokens) * ALMOST_SAME;   // shared / all the words of both (two-letter words too)
}

// Do the names of two files say the same book? When the words of the shorter name are (nearly) all in the longer one and their numbers agree: "The Hobbit" and
// "The Hobbit - J.R.R. Tolkien" agree; "Age of Rebellion - Grand Moff Tarkin" and "Age of Rebellion - Princess Leia" do not. Names with no words at all agree.
export function namesAgree(a, b) {
  const x = nameWords(withoutNotes(a)), y = nameWords(withoutNotes(b));
  if (!sameSet(x.numbers, y.numbers)) return false;
  const small = x.words.size <= y.words.size ? x : y, large = small === x ? y : x;
  if (!small.words.size) return !large.words.size || small === large;
  let shared = 0;
  for (const word of small.words) if (large.words.has(word)) shared++;
  return shared >= small.words.size * NAMES_AGREE;
}

// The book with the bracketed notes of its file name set aside ("(2nd Edition)", "[Retail]"), as the title rule sets them aside — a note with a year in it stays, as in the title.
const withoutNotes = book => ({ ...book, filename: String(book?.filename || '').replace(/\s*(?:\([^()]*\)|\[[^\]]*\])/g, match => /(?:19|20)\d\d/.test(match) ? match : ' ') });

// What is worked out from a book's name is kept with the book (by its id, for as long as its file name and title are what they were): the duplicates are looked for again whenever a page count comes in, and with 14,000 books
// the same patterns were run over the same names thousands of times. A value is only shared with callers that do not change it.
const nameCache = new Map(), keyCache = new Map();
function remembered(cache, book, work) {
  if (!book || !book.id) return work(book);
  const token = String(book.filename || '') + '\u0000' + String(book.title || ''), hit = cache.get(book.id);
  if (hit && hit.token === token) return hit.value;
  const value = work(book); cache.set(book.id, { token, value }); return value;
}

// Pairs of books that match by size and name. Only books that share a word are ever compared (through an index of words), so a big library is cheap.
function sizeMatches(books, tolerance) {
  const info = new Map(), index = new Map();
  for (const book of books) {
    const bytes = bytesOf(book); if (bytes === null) continue;
    const names = remembered(nameCache, book, nameWords); if (!names.words.size) continue;
    info.set(book, { bytes, names });
    for (const word of names.words) { if (!index.has(word)) index.set(word, []); index.get(word).push(book); }
  }
  const seen = new Set(), pairs = [];
  for (const list of index.values()) {
    if (list.length < 2 || list.length > COMMON_WORD_LIMIT) continue;
    list.sort((x, y) => info.get(x).bytes - info.get(y).bytes);
    for (let i = 0; i < list.length; i++) {
      const first = info.get(list[i]);
      for (let j = i + 1; j < list.length; j++) {
        const second = info.get(list[j]); if (second.bytes - first.bytes > tolerance) break;
        const key = list[i].id < list[j].id ? list[i].id + '\u0000' + list[j].id : list[j].id + '\u0000' + list[i].id;
        if (seen.has(key)) continue; seen.add(key);
        if (sizeAndNameMatch(first, second, tolerance)) pairs.push([list[i], list[j]]);
      }
    }
  }
  return pairs;
}

// Groups of duplicates: {key, title, books, reason} with two or more books each ('reason' is 'size' when the size-and-name rule links any of them, else 'pages'), the set of
// their ids, and `wanted`: the books whose covers the title rule would need to see (`options.coverAlike(a, b)` answers true, false, or null for not known yet).
export function findDuplicates(books, tolerance = PAGE_TOLERANCE, sizeTolerance = SIZE_TOLERANCE, options = {}) {
  const coverAlike = typeof options.coverAlike === 'function' ? options.coverAlike : () => null, wanted = new Set();
  const all = (books || []).filter(book => book?.id), parent = new Map(), keyOf = new Map(), sizeLinked = new Set();
  for (const book of all) parent.set(book.id, book.id);
  const root = id => { while (parent.get(id) !== id) { parent.set(id, parent.get(parent.get(id))); id = parent.get(id); } return id; };
  const join = (a, b) => { const x = root(a), y = root(b); if (x !== y) parent.set(x, y); };

  // rule 1: same title, about the same number of pages
  const byKey = new Map();
  for (const book of all) {
    if (pagesOf(book) === null) continue;
    const key = remembered(keyCache, book, duplicateKey);
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(book);
  }
  for (const [key, candidates] of byKey) {
    if (candidates.length < 2) continue;
    // Books whose page counts lie within the tolerance of one another form one cluster (chained: 100, 108, 116 are one cluster).
    const sorted = candidates.slice().sort((a, b) => pagesOf(a) - pagesOf(b) || displayTitle(a).localeCompare(displayTitle(b)));   // (only books that share a title: a short list)
    let cluster = [sorted[0]];
    // Within a cluster, a pair is linked when the file names agree, or else when the covers are the same picture (not known yet: the pair waits).
    const flush = () => { if (cluster.length < 2) return; for (let i = 0; i < cluster.length; i++) for (let j = i + 1; j < cluster.length; j++) { const a = cluster[i], b = cluster[j]; let linked = namesAgree(a, b); if (!linked) { const alike = coverAlike(a, b); if (alike === null) { wanted.add(a.id); wanted.add(b.id); } linked = alike === true; } if (linked) { keyOf.set(a.id, key); keyOf.set(b.id, key); join(a.id, b.id); } } };
    for (let i = 1; i < sorted.length; i++) {
      if (pagesOf(sorted[i]) - pagesOf(cluster[cluster.length - 1]) <= tolerance) cluster.push(sorted[i]);
      else { flush(); cluster = [sorted[i]]; }
    }
    flush();
  }

  // rule 2: similar size, similar name
  for (const [a, b] of sizeMatches(all, sizeTolerance)) { join(a.id, b.id); sizeLinked.add(a.id); sizeLinked.add(b.id); }

  const components = new Map();
  for (const book of all) { const id = root(book.id); if (!components.has(id)) components.set(id, []); components.get(id).push(book); }
  const groups = [], ids = new Set();
  for (const members of components.values()) {
    if (members.length < 2) continue;
    members.sort((a, b) => displayTitle(a).localeCompare(displayTitle(b), undefined, { numeric: true, sensitivity: 'base' }) || String(a.id).localeCompare(String(b.id)));
    const reason = members.some(book => sizeLinked.has(book.id)) ? 'size' : 'pages';
    groups.push({ key: reason === 'pages' ? keyOf.get(members[0].id) : 'size:' + members[0].id, title: displayTitle(members[0]), books: members, reason });
    for (const book of members) ids.add(book.id);
  }
  groups.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
  return { groups, ids, wanted: [...wanted] };
}

// The number of pages a book has, or null when it is not known yet.
export { pagesOf };
