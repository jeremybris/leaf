// Annotations of a text book (an EPUB, KEPUB, MOBI, AZW3, AZW or FB2) or of a PDF (1.9.51, see pdf-annotations.js): a passage of the text marked in a colour, with a
// note of the reader's own if they wrote one. Each is {id, locator, engine, sectionIndex, text, color, note, page, where,
// chapter, author, createdAt, updatedAt}: `locator` is where the passage is in the book as its reading engine says it (a CFI),
// `engine` which engine ('epub' for an EPUB or KEPUB, 'foliate' for the rest, 'pdf' for a PDF), `text` the passage itself, `color` one of the
// five colours below by name, `page` the page the passage was on when it was made and `where` that page as the reader shows
// it ("Page 109", or "37%" in a book whose pages are not fixed), `chapter` the chapter it was in, `author` who made it.

export const ANNOTATION_COLORS = [
  { name: 'teal', hex: '#2a9d9d', ink: '#0f3d3d' },
  { name: 'green', hex: '#2f9a3a', ink: '#0f3a16' },
  { name: 'olive', hex: '#a3a32c', ink: '#3a3a0f' },
  { name: 'amber', hex: '#b07a2a', ink: '#3d2a0f' },
  { name: 'purple', hex: '#8d2f9a', ink: '#360f3d' },
];
export const DEFAULT_COLOR = 'teal';
const BY_NAME = new Map(ANNOTATION_COLORS.map(color => [color.name, color]));
export const isAnnotationColor = name => BY_NAME.has(String(name || ''));
// The colour's hex (the first colour's for a name that is not one of the five, so an annotation always shows).
export const colorHex = name => (BY_NAME.get(String(name || '')) || ANNOTATION_COLORS[0]).hex;

let counter = 0;
// A new annotation of the passage selected. `page` is the reader's page at the time and `where` its label; `author` who is reading.
export function makeAnnotation({ locator, engine, sectionIndex = null, text = '', color = DEFAULT_COLOR, note = '', page = 0, where = '', chapter = '', author = '', now = Date.now() } = {}) {
  const id = now.toString(36) + '-' + Math.random().toString(36).slice(2, 8) + (++counter).toString(36);
  return {
    id, locator: String(locator || ''), engine: engine === 'foliate' ? 'foliate' : engine === 'pdf' ? 'pdf' : engine === 'audio' ? 'audio' : 'epub', sectionIndex: Number.isInteger(sectionIndex) && sectionIndex >= 0 ? sectionIndex : null,
    text: tidyPassage(text), color: isAnnotationColor(color) ? color : DEFAULT_COLOR, note: String(note || '').trim().slice(0, 4000),
    page: Math.max(0, Math.floor(Number(page) || 0)), where: String(where || '').slice(0, 40), chapter: String(chapter || '').replace(/\s+/g, ' ').trim().slice(0, 200), author: String(author || '').slice(0, 80),
    createdAt: now, updatedAt: now,
  };
}
// The passage as it is kept: one line of spaces, no longer than a long paragraph.
export const tidyPassage = text => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 2000);

// The highlights of earlier versions (a locator and its text, with no colour and no note) carried over as annotations.
export function migrateHighlights(highlights) {
  if (!Array.isArray(highlights)) return [];
  return highlights.filter(item => item && typeof item.locator === 'string' && item.locator).map(item => makeAnnotation({ locator: item.locator, engine: item.engine, sectionIndex: item.sectionIndex, text: item.text, color: 'olive', now: Number(item.createdAt) || Date.now() }));
}

// Two lists of the same book's annotations, as kept on this computer and as the library has them, made one: an annotation is the same by its id (or, from
// before ids, by its locator), and the one changed last is kept. Sorted by the time they were made.
export function mergeAnnotations(host, local) {
  const byKey = new Map();
  for (const item of [...(Array.isArray(host) ? host : []), ...(Array.isArray(local) ? local : [])]) {
    if (!item || typeof item.locator !== 'string' || !item.locator) continue;
    const key = item.id || item.engine + '|' + item.locator, kept = byKey.get(key);
    if (!kept || (Number(item.updatedAt) || 0) >= (Number(kept.updatedAt) || 0)) byKey.set(key, item);
  }
  return [...byKey.values()].sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
}

// The date an annotation was made, as the reader's computer writes dates (10/11/2026 in the United States).
export function annotationDate(timestamp, locale = undefined) {
  const date = new Date(Number(timestamp) || 0);
  try { return date.toLocaleDateString(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }); } catch { return date.toLocaleDateString(); }
}

// The first `max` characters of a passage, cut at a word, with an ellipsis when there is more.
export function excerpt(text, max = 220) {
  const passage = tidyPassage(text);
  if (passage.length <= max) return passage;
  const cut = passage.slice(0, max + 1), at = cut.lastIndexOf(' ');
  return (at >= max * 0.5 ? cut.slice(0, at) : cut.slice(0, max)).trim() + ' …';
}
