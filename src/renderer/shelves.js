// Shelves (Settings > Customization, 2.0.12): whether the covers of the books stand on shelves - the look of 2.0.9 and after (a shelf under every
// row, square covers that throw a shadow, and what is written about a book on and above its cover) - or look as they did before it (rounded covers
// with the name, the pages and the tags of a book under them, no shelf). It is only the look of the covers: everything else that came since
// (the per cent badge, the place of the buttons, the fanned collections, the menus) is the same either way.
// The choice is kept by the window (localStorage), like Animations (motion.js). The page says it to the style sheets with one class on <body>,
// shelves-on: the rules of the shelves in style.css are all inside `body.shelves-on { ... }`. Checked by default.
export const SHELVES_KEY = 'leaf-shelves';

// What is wanted: the saved choice ('1' or '0'), else shelves.
export function shelvesWanted({ storage = globalThis.localStorage } = {}) {
  let saved = null;
  try { saved = storage.getItem(SHELVES_KEY); } catch {}
  return saved !== '0';
}

// The class the style sheets read.
export function applyShelves(on, doc = globalThis.document) { doc.body.classList.toggle('shelves-on', on === true); return on === true; }

// The box in Settings: kept, and on the page at once.
export function setShelves(on, { storage = globalThis.localStorage, doc = globalThis.document } = {}) {
  try { storage.setItem(SHELVES_KEY, on === true ? '1' : '0'); } catch {}
  return applyShelves(on === true, doc);
}

export const shelvesOn = (doc = globalThis.document) => Boolean(doc?.body?.classList?.contains('shelves-on'));
