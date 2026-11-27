// What the text of a book's first page says about whether that page is cover art (see first-page.js and the
// matcher's settleCover): how many words are on it, and whether the book's title is among them. Pure functions,
// so they can be tested without a page or an engine.

export const EXAMINABLE_FORMATS = new Set(['PDF', 'EPUB', 'KEPUB', 'CBZ', 'CBR', 'CB7', 'CBT', 'ZIP', 'RAR', 'RAR5', '7Z', 'JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF']);   // (2.0: here, in the module that imports nothing, so that the library can know the formats without loading the tools that read them)
export const WORD_LIMIT = 20;   // more words than this and the page is a page of text, not a cover
const STOP = new Set(['the', 'a', 'an', 'of', 'and', '&', 'in', 'on', 'to', 'for', 'at', 'by', 'or', 'de', 'la', 'le', 'der', 'die', 'das', 'el', 'los', 'las', 'il', 'lo', 'vol', 'volume', 'edition', 'ed']);

// Lower case, no accents, letters and digits only, one space between words.
export function wordsOf(text) {
  return String(text || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}\s]+/gu, ' ').split(/\s+/).filter(Boolean);
}
// The words on a page that are words: two letters or more, or a number (a lone letter is usually noise from a picture).
export function countWords(text) {
  return wordsOf(text).filter(word => /\p{L}{2,}|^\d+$/u.test(word)).length;
}
// The title without what a file name or an edition adds to it: bracketed notes, a subtitle after a colon or dash, and the file's extension.
export function titleForms(title) {
  const base = String(title || '').replace(/\.[a-z0-9]{1,5}$/i, '').replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const forms = [base];
  const cut = base.search(/\s*[:–—]\s+|\s+-\s+|,\s+or\s+/i);
  if (cut > 0) forms.push(base.slice(0, cut).trim());
  // "Author - Title" file names: the part after the dash is the title.
  const dash = base.indexOf(' - ');
  if (dash > 0) forms.push(base.slice(dash + 3).trim());
  return [...new Set(forms.filter(Boolean))];
}
// Whether a word of the title is on the page: as it is, or near it (a plural; a word the engine read with one letter off,
// or clipped by a letter at either end, as a large decorated initial often is). Numbers must agree in value ("001" is "1").
function wordOnPage(word, pageWords) {
  if (pageWords.has(word)) return true;
  if (/^\d+$/.test(word)) { const value = Number(word); for (const candidate of pageWords) if (/^\d+$/.test(candidate) && Number(candidate) === value) return true; return false; }
  if (word.length < 4) return false;
  for (const candidate of pageWords) {
    if (candidate.length < 4 || Math.abs(candidate.length - word.length) > 2) continue;
    if (candidate.startsWith(word) || word.startsWith(candidate)) return true;
    if (Math.min(candidate.length, word.length) >= 5 && (candidate.endsWith(word) || word.endsWith(candidate))) return true;
    if (word.length >= 6 && candidate.length === word.length) { let differences = 0; for (let i = 0; i < word.length && differences < 2; i++) if (word[i] !== candidate[i]) differences++; if (differences <= 1) return true; }
  }
  return false;
}
// Whether the book's title is on the page: the significant words of the title (or of its main part) are nearly all there.
export function titleOnPage(title, text) {
  const pageWords = new Set(wordsOf(text));
  if (!pageWords.size) return false;
  for (const form of titleForms(title)) {
    const all = wordsOf(form);
    // The words that carry the title: not the little words, and not a number (an issue or volume number is written many ways on a cover).
    let significant = all.filter(word => !STOP.has(word) && word.length >= 2 && !/^\d+$/.test(word));
    if (!significant.length) significant = all.filter(word => !STOP.has(word));
    if (!significant.length) significant = all;
    if (!significant.length) continue;
    const found = significant.filter(word => wordOnPage(word, pageWords)).length;
    if (significant.length <= 2 ? found === significant.length : found / significant.length >= 0.75) return true;
  }
  return false;
}
// The facts the matcher reads, from a page's text (and whether the book itself names the page as its cover). When the
// engine read the page, `counted` holds only the words it was sure of, so that specks of a picture are not counted as text.
export function firstPageFacts(title, text, { textSource = 'layer', declared = false, pageCount = null, counted = text } = {}) {
  const words = countWords(counted);
  return { words, hasTitle: titleOnPage(title, text), declared: Boolean(declared), textSource: words || countWords(text) ? textSource : 'none', pageCount: Number.isInteger(pageCount) && pageCount > 0 ? pageCount : null };
}
