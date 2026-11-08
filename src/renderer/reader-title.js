// The title shown in the reader's top bar (only there: cards, dialogs and the library keep the whole title).
// A title of more than 26 characters shows its first 26 and "..." in place of the rest.
export const READER_TITLE_LIMIT = 26;

// Characters as a reader sees them: an accented letter written as two code points, or an emoji, counts once and is never cut in half.
const characters = text => {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), part => part.segment);
  return Array.from(text);
};

export function readerTitle(title, limit = READER_TITLE_LIMIT) {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim(), letters = characters(text);
  return letters.length > limit ? letters.slice(0, limit).join('') + '...' : text;
}
