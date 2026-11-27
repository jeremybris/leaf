// Rename books based on covers (1.9.78, Settings > Metadata). The catalogues match a book by its name, and a book named after its file ("scan0042",
// "book 3 final") is matched badly or not at all. The front cover knows better: its largest words are the title, a line of two or three names by it
// is the author, and what else it says — "a novel", "with the original illustrations" — is a few words of description. The cover is read by the text
// recognizer (first-page.js gives the lines with the size and place of each word), and these functions, which have no page and no engine of their own,
// turn the lines into a name:
//   - the title is the text in the largest letters, taking in a second and third line of nearly the same size (a title that wraps), and is put right by
//     the words of the file's name and its folder's (a word the recognizer read one letter wrong is replaced by the file's spelling of it);
//   - the author is a line of two or three capitalized words by the title, not words of English (Leaf's dictionary says which are: a surname is not
//     in it; "the", "and" and the other little words are known here, since the dictionary leaves them out), not a number, not a word a cover uses of
//     itself ("Edition", "Presents"), and not a publisher;
//   - the description is the rest of what was read with some confidence, in the order of the page.
// Nothing is guessed: a cover whose title cannot be read with confidence, or whose largest text is a publisher's name or too small to be a title,
// gives no title; a cover without a line that is a name gives no author; and a book whose file name already holds the words of the cover's title
// keeps its name (the recognizer reads less than the file says, not more).

export const COVER_NAMES_VERSION = 1;
// Words the dictionary does not list but every reader knows (Open English WordNet has no function words).
export const LITTLE_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'to', 'for', 'at', 'by', 'from', 'with', 'as', 'is', 'are', 'was', 'were', 'be', 'it', 'its', 'this', 'that', 'these', 'those', 'his', 'her', 'their', 'our', 'your', 'my', 'he', 'she', 'they', 'we', 'you', 'i', 'not', 'no', 'but', 'if', 'so', 'than', 'then', 'into', 'over', 'under', 'all', 'who', 'what', 'when', 'where', 'how', 'why', 'which', 'about', 'after', 'before', 'between', 'up', 'down', 'out', 'off', 'vs', 'de', 'la', 'le', 'el', 'der', 'die', 'das', 'et', 'du', 'des', 'y']);
// Words a cover says of itself, never a title or a name on their own.
export const COVER_WORDS = new Set(['edition', 'volume', 'vol', 'issue', 'presents', 'special', 'collectors', 'collector', 'item', 'first', 'new', 'free', 'comic', 'comics', 'book', 'books', 'day', 'stories', 'story', 'novel', 'graphic', 'illustrated', 'illustrations', 'complete', 'series', 'chapter', 'part', 'original', 'official', 'adaptation', 'movie', 'film', 'magazine', 'inside', 'poster', 'bestseller', 'bestselling', 'author', 'international', 'national', 'bonus', 'exclusive', 'direct', 'collection', 'anniversary', 'deluxe', 'omnibus', 'annual', 'number', 'no', 'variant', 'cover', 'preview', 'sampler', 'also', 'featuring', 'thriller', 'mystery', 'romance', 'fantasy', 'horror', 'adventure', 'tales', 'trade', 'paperback', 'hardcover', 'reprint', 'printing', 'copy', 'copyright', 'rights', 'reserved', 'written', 'art', 'cover', 'colors', 'colours', 'letters', 'editor', 'pencils', 'inks', 'inker', 'penciller', 'writer', 'artist', 'translated', 'translation']);
// Publishers and imprints that put their names on covers in large letters.
export const PUBLISHERS = new Set(['marvel', 'dc', 'image', 'dark', 'horse', 'bongo', 'nickelodeon', 'scholastic', 'penguin', 'random', 'house', 'harpercollins', 'harper', 'collins', 'macmillan', 'hachette', 'vertigo', 'idw', 'boom', 'dynamite', 'archie', 'viz', 'kodansha', 'shueisha', 'tokyopop', 'yen', 'press', 'oni', 'fantagraphics', 'drawn', 'quarterly', 'titan', 'valiant', 'aftershock', 'vault', 'graphix', 'puffin', 'vintage', 'bantam', 'ballantine', 'tor', 'orbit', 'gollancz', 'simon', 'schuster', 'knopf', 'doubleday', 'arcturus', 'usborne', 'ladybird', 'dover', 'wordsworth', 'oxford', 'cambridge', 'university']);

export const MIN_TITLE_SHARE = 0.04;   // the title's letters are at least this share of the page's height (a line of small print is not it, however sure the recognizer is)
const TITLE_CONFIDENCE = 70, LINE_CONFIDENCE = 60, DESCRIPTION_CONFIDENCE = 70, WORD_CONFIDENCE = 40;

// ---- words

const PUNCTUATION = /[^\p{L}\p{N}'’.&-]+/gu;
// A word as it compares: lower case, no accents or marks, letters and digits only.
export const plain = word => String(word || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// The words of a name (a file's name without its extension and bracketed notes, a folder's name), plain.
export function nameWords(text) {
  return String(text || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[([{][^)\]}]*[)\]}]/g, ' ').split(/[\s_\-–—.,:;!?/\\]+/).map(plain).filter(Boolean);
}
const isNumeric = word => /^[0-9]+$/.test(plain(word));
const letters = word => plain(word).replace(/[0-9]/g, '').length;
// Whether two plain words are the same but for one letter (or two in a long word): read wrong by the recognizer, or spelt differently in the file.
export function nearlySame(a, b) {
  if (a === b) return true;
  const longer = Math.max(a.length, b.length); if (longer < 4 || Math.abs(a.length - b.length) > 2) return false;
  const allowed = longer >= 8 ? 2 : 1;
  if (a.length === b.length) { let differences = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differences++; return differences <= allowed; }
  // one inserted or dropped letter (two in a long word)
  let i = 0, j = 0, differences = 0; const [short, long] = a.length < b.length ? [a, b] : [b, a];
  while (i < short.length && j < long.length) { if (short[i] === long[j]) { i++; j++; } else { j++; differences++; if (differences > allowed) return false; } }
  return differences + (long.length - j) <= allowed;
}

// ---- the lines of a cover

// The recognizer's lines made ready: each with its words (text, confidence, box), its text, the height of its letters (the median word height), its place
// (top, left), its mean confidence, and whether it is in capitals. Words the recognizer had no confidence in, and lone letters and signs, are left out.
export function coverLines(lines, { wordConfidence = WORD_CONFIDENCE } = {}) {
  const out = [];
  for (const line of lines || []) {
    const words = (line.words || []).filter(word => { const box = word.box || word.bbox; return box && Number(word.confidence) >= wordConfidence && (letters(word.text) >= 2 || (isNumeric(word.text) && plain(word.text).length <= 4) || /^[&+]$/.test(String(word.text).trim()) || (/^[AaIi]$/.test(String(word.text).trim()) && Number(word.confidence) >= 80)); })   /* (a lone letter is a picture's stroke, unless it is a sure "A" or "I") */.map(word => ({ text: String(word.text).trim(), confidence: Number(word.confidence) || 0, box: word.box || word.bbox }));
    if (!words.length) continue;
    const heights = words.map(word => word.box.y1 - word.box.y0).sort((a, b) => a - b), height = heights[Math.floor(heights.length / 2)];
    const text = words.map(word => word.text).join(' ');
    if (letters(text) < 3) continue;
    out.push({ words, text, height, top: Math.min(...words.map(word => word.box.y0)), bottom: Math.max(...words.map(word => word.box.y1)), left: Math.min(...words.map(word => word.box.x0)), right: Math.max(...words.map(word => word.box.x1)), confidence: words.reduce((sum, word) => sum + word.confidence, 0) / words.length, caps: text === text.toUpperCase() && /\p{L}/u.test(text) });
  }
  // (the cover is read more than once — as it is and smaller — so a line read both times is kept once, the surer reading)
  const kept = [];
  for (const line of out.sort((a, b) => b.confidence - a.confidence)) { const key = line.words.map(word => plain(word.text)).join(' '); if (!kept.some(other => other.words.map(word => plain(word.text)).join(' ') === key && Math.abs(other.top - line.top) < Math.max(other.height, line.height) && Math.abs(other.left - line.left) < Math.max(other.height, line.height) * 2)) kept.push(line); }
  return kept.sort((a, b) => a.top - b.top || a.left - b.left);
}
// Letters on the cover larger than `height` that could not be read: words of three letters or more at any confidence, two of them or one of four letters (a title in display
// lettering the recognizer makes nothing of). The largest readable text is then not the title, and no title is given.
export function largerUnread(lines, height) {
  const words = [];
  for (const line of lines || []) for (const word of line.words || []) { const box = word.box || word.bbox; if (box && letters(word.text) >= 3 && box.y1 - box.y0 >= height * 1.5) words.push(word); }
  return words.length >= 2 || words.some(word => letters(word.text) >= 4);
}
// The words a cover's lines hold, plain and without repeats: the ones to ask the dictionary about.
export function wordsToCheck(lines) { const set = new Set(); for (const line of coverLines(lines)) for (const word of line.words) for (const p of plainParts(word.text)) { if (p && !isNumeric(p) && !LITTLE_WORDS.has(p)) set.add(p); } return [...set]; }
// The plain parts of a word: "Mind-benders" is "mind" and "benders" (each a word of its own to the dictionary), "A.A." one part.
export const plainParts = text => String(text || '').split(/[-–—/]/).map(plain).filter(Boolean);

// ---- the name

// Capitals made a title: "BART SIMPSON" → "Bart Simpson", the little words lower-case but at the start; mixed case is left as it is.
export function titleCase(text) {
  const caps = text === text.toUpperCase(), source = caps ? text.toLowerCase() : text;
  return source.split(/(\s+|-)/).map((piece, index) => { if (!/\p{L}/u.test(piece)) return piece; if (index > 0 && LITTLE_WORDS.has(piece.toLowerCase()) && piece.length <= 3) return caps ? piece.toLowerCase() : piece; return piece.charAt(0).toUpperCase() + piece.slice(1); }).join('');   // (mixed case keeps its capitals; a word in small letters gets its first: "winnie the Pooh" → "Winnie the Pooh")
}
// A description in capitals brought down to sentence case: "FIRST ISSUE! HE'S HERE..." → "First issue! He's here..."; mixed case is left as it is.
export function sentenceCase(text) {
  if (!text || text !== text.toUpperCase() || !/\p{L}/u.test(text)) return text;
  return text.toLowerCase().replace(/(^|[.!?]\s+|\s·\s)(\p{L})/gu, (match, before, letter) => before + letter.toUpperCase()).replace(/\bi\b/g, 'I');
}
const tidyTitle = text => text.replace(/[|_~^*]+/g, ' ').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}"'(]+|[^\p{L}\p{N}"')!?.]+$/gu, '').trim();
const significant = words => words.filter(word => !LITTLE_WORDS.has(word) && !isNumeric(word) && word.length >= 2);

// The name a cover gives a book. `lines`: the recognizer's lines (see coverLines); `height`: the page's height in the same pixels; `fileName`, `folder`:
// the file's name and its folder's, whose words help; `known(word)`: whether a plain word is in the dictionary. Returns
// { title, author, description, found: { title, author, description }, why } — each of title, author and description '' when it was not found.
export function coverName(lines, { height = 0, fileName = '', folder = '', known = () => false } = {}) {
  const all = coverLines(lines), pageHeight = Math.max(1, Number(height) || Math.max(...all.map(line => line.bottom), 1));
  const fileWords = nameWords(fileName), folderWords = nameWords(folder), hints = new Set([...fileWords, ...folderWords]);
  const english = word => LITTLE_WORDS.has(word) || known(word);
  const why = [];
  // --- the title: the largest letters among the lines read with confidence, and their neighbours of nearly the same size
  const sure = all.filter(line => line.confidence >= LINE_CONFIDENCE && line.height >= pageHeight * MIN_TITLE_SHARE && !isPublisherLine(line) && !isCoverTalk(line));
  let titleLines = [], title = '';
  if (sure.length) {
    const biggest = sure.reduce((best, line) => line.height > best.height ? line : best, sure[0]);
    titleLines = all.filter(line => line.height >= biggest.height * 0.6 && line.height <= biggest.height * 1.25 && Math.abs(line.top - biggest.top) <= biggest.height * 4 && !isPublisherLine(line) && !isCoverTalk(line)).sort((a, b) => a.top - b.top || a.left - b.left);   // (a line of the title read with less confidence — "-the-" between "Winnie" and "Pooh" — comes along)
    const joined = titleLines.map(line => line.text).join(' ');
    const words = joined.split(/\s+/).map(word => word.replace(/^[^\p{L}\p{N}"'(]+|[^\p{L}\p{N}"')!?.]+$/gu, '')).filter(Boolean), confidence = titleLines.reduce((sum, line) => sum + line.confidence, 0) / titleLines.length;   // (each word without the marks the recognizer hung on it: "_the-" is "the")
    const corrected = words.map(word => { const p = plain(word); if (!p) return word; if (hints.has(p) || english(p)) return word; const hint = [...hints].find(candidate => candidate.length >= 4 && nearlySame(p, candidate)); return hint ? matchCase(hint, word) : word; });
    const plainWords = corrected.map(plain).filter(Boolean), meaningful = significant(plainWords);
    const credible = meaningful.some(word => word.length >= 4 && (english(word) || hints.has(word))) || (meaningful.length >= 2 && meaningful.every(word => hints.has(word)));
    if (!meaningful.length) why.push('the largest text has no word in it');
    else if (largerUnread(lines, biggest.height)) why.push('larger letters on the cover could not be read');
    else if (confidence < TITLE_CONFIDENCE && !meaningful.every(word => hints.has(word))) why.push('the largest text was not read with confidence');
    else if (!credible) why.push('the largest text is not made of words');
    else {
      const inFile = meaningful.filter(word => fileWords.includes(word) || fileWords.some(candidate => nearlySame(word, candidate))).length;
      if (inFile >= Math.ceil(meaningful.length / 2)) { why.push('the file name already holds the title'); title = ''; }
      else title = titleCase(tidyTitle(corrected.join(' ')));
    }
  } else why.push(all.length ? 'no text large enough to be a title was read with confidence' : 'no text was read');
  const titleSet = new Set(titleLines);
  // --- the author: a line of two or three names near the title (smaller than it), one at least not a word of English
  const rest = all.filter(line => !titleSet.has(line) && line.confidence >= LINE_CONFIDENCE);
  const biggest = titleLines.length ? Math.max(...titleLines.map(line => line.height)) : Infinity;
  const names = rest.filter(line => line.height < biggest * 0.8).map(line => ({ line, name: nameOf(line, english) })).filter(item => item.name);
  names.sort((a, b) => (Number(b.name.by) - Number(a.name.by)) || (b.line.height - a.line.height));
  const author = names.length ? names[0].name.text : '';
  // --- the description: everything else that was read well, in the order of the page
  const used = new Set([...titleLines, ...(names.length ? [names[0].line] : [])]);
  const pieces = all.filter(line => !used.has(line) && line.confidence >= DESCRIPTION_CONFIDENCE && !isPublisherLine(line) && line.words.length >= 2 && letters(line.text) >= Math.ceil(line.text.replace(/\s/g, '').length * 0.6) && readsAsWords(line, english, hints)).map(line => tidyTitle(line.text)).filter(piece => letters(piece) >= 5);
  const description = sentenceCase(pieces.join(pieces.every(piece => /[.!?”"]$/.test(piece)) ? ' ' : ' · ')).slice(0, 300).trim();
  return { title, author, description, found: { title: Boolean(title), author: Boolean(author), description: Boolean(description) }, why: why.join('; ') };
}
// The file's spelling of a word, in the case of the word read ("WINNIE" stays capitals).
function matchCase(hint, read) { return read === read.toUpperCase() && /\p{L}/u.test(read) ? hint.toUpperCase() : read.charAt(0) === read.charAt(0).toUpperCase() ? hint.charAt(0).toUpperCase() + hint.slice(1) : hint; }
// A line that is only a publisher's name (or the publisher and a word it uses of itself).
function isPublisherLine(line) { const words = line.words.map(word => plain(word.text)).filter(Boolean); return words.length > 0 && words.length <= 3 && words.every(word => PUBLISHERS.has(word) || COVER_WORDS.has(word)) && words.some(word => PUBLISHERS.has(word)); }
// A line a cover says of itself: every word a cover word or a number ("FIRST ISSUE COLLECTOR'S ITEM", "FREE COMIC BOOK DAY", "#1").
function isCoverTalk(line) { const words = line.words.map(word => plain(word.text)).filter(Boolean); return words.length > 0 && words.every(word => COVER_WORDS.has(word) || isNumeric(word) || LITTLE_WORDS.has(word)) && (words.some(word => COVER_WORDS.has(word)) || words.every(isNumeric)); }   // (a line of little words alone — "of the" between two lines of a title — is not it)
// A line that reads as words: of its words of three letters or more, at least one and at least half are words of English or of the file's name (a line of
// credits or of letters the recognizer made of a picture is neither).
function readsAsWords(line, english, hints = new Set()) { const words = line.words.flatMap(word => plainParts(word.text)).filter(word => word && !isNumeric(word) && word.length >= 3 && !LITTLE_WORDS.has(word)); if (!words.length) return false; const good = words.filter(word => english(word) || hints.has(word)).length; return good >= 1 && good * 2 >= words.length; }
// A line that is a person's name: "by" and the name, or two or three words with capitals, one at least not a word of English (a surname), none a number,
// none a word a cover uses of itself, none a publisher. Returns { text, by } or null.
export function nameOf(line, english = () => false) {
  let words = line.words.map(word => word.text.replace(/^[^\p{L}.]+|[^\p{L}.]+$/gu, '')).filter(Boolean);
  let by = false;
  if (words.length && /^(by|written)$/i.test(words[0])) { by = true; words = words.slice(1); if (words.length && /^by$/i.test(words[0])) words = words.slice(1); }
  if (words.length < 2 || words.length > 3) return null;
  const plainWords = words.map(plain);
  if (plainWords.some(word => !word || isNumeric(word) || COVER_WORDS.has(word) || PUBLISHERS.has(word) || LITTLE_WORDS.has(word))) return null;
  if (!words.every(word => /^\p{Lu}/u.test(word))) return null;   // (each word starts with a capital: "A.A. Milne", "JOE CAMERON")
  const isInitials = word => /^(?:\p{Lu}\.){1,3}$/u.test(word) || /^\p{Lu}$/u.test(word), initials = words.filter(isInitials).length;
  if (initials === words.length) return null;
  if (!words.every(word => isInitials(word) || (letters(word) >= 3 && /[aeiouy]/i.test(plain(word))))) return null;   // (a name is said with vowels; "JF KE" is a picture read as letters)
  if (!words.some(word => letters(word) >= 4)) return null;
  if (!plainWords.some((word, index) => !english(word) && !(initials && index < words.length - 1 && word.length <= 2))) return null;   // (one of them not English: Milne, Cameron)
  if (plainWords.some(word => word.length > 16)) return null;
  const text = words.map(word => /^(?:\p{Lu}\.)+$/u.test(word) || word.length <= 2 || word !== word.toUpperCase() ? word : word.charAt(0) + word.slice(1).toLowerCase()).join(' ');   // ("JOE CAMERON" → "Joe Cameron"; "A.A." stays)
  return { text, by };
}
