'use strict';
// The default reading orientation of the library ("Default reading orientation for new books" in Settings, and what a book follows when nobody chose one for it). It is "1 Page - Fit Both"; up to 1.8.65 it was "1 Page - Fit to Height".
// The library file of an earlier Leaf holds 'single-height' only because that was the default: every save wrote it, whether anyone had chosen it or not. So a file that does not say which revision of the default it was written under
// (defaultLayoutRevision) and holds 'single-height' moves to the new default once; from then on the file says the revision, and what is in it is a choice and is kept as it is (Fit to Height can be chosen again in Settings).
const DEFAULT_LAYOUT = 'single-fit';
const OLD_DEFAULT_LAYOUT = 'single-height';
const LAYOUT_REVISION = 1;
// The default for new Manga books (1.9.29): "2 Pages - Manga Offset", as it always was for a book in a folder called Manga. The two defaults are of their own kind: the regular one is never a Manga orientation, this one always is.
const DEFAULT_MANGA_LAYOUT = 'manga-offset';

// The default of a library file that was read (`saved`), among the layouts that exist (`valid`, a Set).
function savedDefaultLayout(saved, valid) {
  const value = saved && saved.defaultReadingLayout;
  if (!valid.has(value) || String(value).startsWith('manga')) return DEFAULT_LAYOUT;   // (a Manga orientation chosen here before 1.9.29 is the Manga default now: savedMangaLayout)
  if (!(saved.defaultLayoutRevision >= LAYOUT_REVISION) && value === OLD_DEFAULT_LAYOUT) return DEFAULT_LAYOUT;
  return value;
}

// The Manga default of a library file that was read: the one saved, else the Manga orientation that was the (regular) default before the two were told apart, else "2 Pages - Manga Offset".
function savedMangaLayout(saved, valid) {
  for (const value of [saved && saved.defaultMangaLayout, saved && saved.defaultReadingLayout]) if (valid.has(value) && String(value).startsWith('manga')) return value;
  return DEFAULT_MANGA_LAYOUT;
}

module.exports = { DEFAULT_LAYOUT, DEFAULT_MANGA_LAYOUT, OLD_DEFAULT_LAYOUT, LAYOUT_REVISION, savedDefaultLayout, savedMangaLayout };
