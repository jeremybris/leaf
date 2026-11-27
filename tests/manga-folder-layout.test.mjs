// Run with: node --test
// The reading orientation a book starts in when it sits in a folder called Manga: "2 Pages - Manga Offset" (main.cjs, isMangaPath and bookDefaultLayout, cut out of the source and run).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8'), readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');
const line = start => { const at = main.indexOf(start); assert.ok(at >= 0, start + ' is there'); return main.slice(at, main.indexOf('\n', at)); };
function rule(libraryDefaultLayouts = {}, defaultReadingLayout = 'single-height', defaultMangaLayout = 'manga-offset') {
  const defaultLayoutChoices = new Set(['single', 'single-height', 'single-width', 'single-fit', 'manga-single-fit', 'manga-single-height', 'manga-single-width', 'manga-single', 'reading-mode', 'manga-reading-mode', 'spread', 'spread-offset', 'manga', 'manga-offset']);
  return new Function('path', 'libraryDefaultLayouts', 'defaultReadingLayout', 'defaultMangaLayout', 'defaultLayoutChoices', line('function isMangaPath(') + '\n' + line('function bookDefaultLayout(') + '\nreturn bookDefaultLayout;')(path, libraryDefaultLayouts, defaultReadingLayout, defaultMangaLayout, defaultLayoutChoices);
}

test('a book in a folder called Manga (the library folder itself, or any folder below it) starts in "2 Pages - Manga Offset", any other book in the default', () => {
  const root = path.resolve('/library'), layout = rule();
  assert.equal(layout(root, path.join(root, 'Manga')), 'manga-offset');
  assert.equal(layout(root, path.join(root, 'manga', 'Naruto', 'Vol 1')), 'manga-offset', 'any case, any depth below it');
  assert.equal(layout(root, path.join(root, 'Books', 'MANGA')), 'manga-offset');
  assert.equal(layout(path.resolve('/media/Manga'), path.resolve('/media/Manga/Akira')), 'manga-offset', 'a library folder that is itself called Manga');
  assert.equal(layout(root, path.join(root, 'Manga Extra')), 'single-height', 'a folder only starting with the word is not one');
  assert.equal(layout(root, path.join(root, 'Mangaka')), 'single-height'); assert.equal(layout(root, path.join(root, 'Novels')), 'single-height');
  assert.equal(rule({}, 'spread')(root, path.join(root, 'Novels')), 'spread', 'the global default for the others');
  assert.equal(rule({ [root]: 'single-width' })(root, path.join(root, 'Manga')), 'single-width', 'a library with an orientation of its own keeps it, Manga folder or not');
});

test('the layout exists, a book that was given an orientation keeps it and the others follow the rule at every scan', () => {
  assert.ok(main.includes("const readingLayouts = new Set(['single', 'single-height', 'single-width', 'single-fit', 'manga-single-fit', 'manga-single-height', 'manga-single-width', 'manga-single', 'reading-mode', 'manga-reading-mode', 'spread', 'spread-offset', 'manga', 'manga-offset', 'puzzle']);"), 'manga-offset is a layout');
  assert.ok(main.includes("layout: layoutSet && readingLayouts.has(old?.layout) ? old.layout : (old?.manga === 'yes' && !isMangaPath(root, dir) ? defaultMangaLayout : (dirLayout ??= bookDefaultLayout(root, dir))), layoutSet,"), 'chosen: kept; otherwise the rule, at every scan');
  assert.ok(!/'manga' : defaultReadingLayout/.test(main), 'the old orientation is not the rule any more');
  assert.ok(readme.includes('Books in a folder called Manga start in "2 Pages - Manga Offset" (1.8.61)'), 'the README says so');
});
