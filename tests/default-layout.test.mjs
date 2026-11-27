// Run with: node --test
// The default reading orientation is "1 Page - Fit Both" (src/main/default-layout.cjs and where main.cjs, src.js and reader.js use it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const layouts = require('../src/main/default-layout.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), reader = read('../src/renderer/reader.js'), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');
const VALID = new Set(['single', 'single-height', 'single-width', 'single-fit', 'manga-single-fit', 'manga-single-height', 'manga-single-width', 'manga-single', 'reading-mode', 'manga-reading-mode', 'spread', 'spread-offset', 'manga', 'manga-offset', 'puzzle']);

test('the default is "1 Page - Fit Both"; a library file of an earlier Leaf that holds the old default moves to it once, and a choice made after that is kept', () => {
  assert.equal(layouts.DEFAULT_LAYOUT, 'single-fit'); assert.ok(VALID.has(layouts.DEFAULT_LAYOUT)); assert.match(html, /<select id="default-reading-layout"><option value="single-fit">1 Page - Fit Both<\/option><option value="single-height">1 Page - Fit to Height<\/option>/);
  const load = saved => layouts.savedDefaultLayout(saved, VALID);
  assert.equal(load({ defaultReadingLayout: 'single-height' }), 'single-fit', 'a file with the old default and no revision: it was the default, not a choice');
  assert.equal(load({ defaultReadingLayout: 'single-height', defaultLayoutRevision: 0 }), 'single-fit');
  assert.equal(load({ defaultReadingLayout: 'single-height', defaultLayoutRevision: layouts.LAYOUT_REVISION }), 'single-height', 'with the revision it is a choice (Fit to Height chosen again in Settings), and kept');
  assert.equal(load({ defaultReadingLayout: 'single-height', defaultLayoutRevision: 7 }), 'single-height');
  for (const choice of ['spread', 'single-width', 'single-fit', 'reading-mode']) { assert.equal(load({ defaultReadingLayout: choice }), choice, choice + ': a choice of an earlier file is left alone'); assert.equal(load({ defaultReadingLayout: choice, defaultLayoutRevision: 1 }), choice); }
  assert.equal(load({ defaultReadingLayout: 'manga' }), 'single-fit', 'a Manga orientation is never the regular default (1.9.29)');
  const mload = saved => layouts.savedMangaLayout(saved, VALID);
  assert.equal(layouts.DEFAULT_MANGA_LAYOUT, 'manga-offset'); assert.equal(mload({}), 'manga-offset'); assert.equal(mload({ defaultMangaLayout: 'manga-single-width' }), 'manga-single-width');
  assert.equal(mload({ defaultReadingLayout: 'manga' }), 'manga', 'a Manga orientation chosen as the default before 1.9.29 is the Manga default now'); assert.equal(mload({ defaultMangaLayout: 'spread' }), 'manga-offset', 'a regular one is not a Manga default'); assert.equal(mload({ defaultMangaLayout: 'nope', defaultReadingLayout: 'manga-single-fit' }), 'manga-single-fit');
  for (const nothing of [undefined, null, {}, { defaultReadingLayout: 'not-a-layout' }, { defaultReadingLayout: 5 }, { defaultReadingLayout: '' }]) assert.equal(load(nothing), 'single-fit', JSON.stringify(nothing) + ': no default of its own, the new one');
});

test('wired: the library starts with it, writes the revision with the default, answers with it, and reads the saved one through the module', () => {
  assert.ok(main.includes("const defaultLayout = require('./default-layout.cjs');") && main.includes('defaultReadingLayout = defaultLayout.DEFAULT_LAYOUT, defaultMangaLayout = defaultLayout.DEFAULT_MANGA_LAYOUT, deletedLibraryCaches = {},'), 'the library starts with the default');
  assert.ok(main.includes('libraryDefaultLayouts, defaultReadingLayout, defaultMangaLayout, defaultLayoutRevision: defaultLayout.LAYOUT_REVISION, addedFiles, deletedLibraryCaches,'), 'the file says under which revision the default was written');
  assert.ok(main.includes('defaultReadingLayout: local ? defaultReadingLayout : defaultLayout.DEFAULT_LAYOUT, defaultMangaLayout: local ? defaultMangaLayout : defaultLayout.DEFAULT_MANGA_LAYOUT,'), 'what another computer is told');
  assert.ok(main.includes('defaultReadingLayout = defaultLayout.savedDefaultLayout(saved, defaultLayoutChoices); defaultMangaLayout = defaultLayout.savedMangaLayout(saved, defaultLayoutChoices);'), 'the saved one is read through the module');
  assert.ok(!main.includes("'single-height'") || !/defaultReadingLayout[^;]{0,80}'single-height'/.test(main), 'no default of main.cjs is the old one any more');
});

test('wired: the window of the app and the reader start from it and fall back to it, Fit to Height stays what a book of an older "single" is and what Animation Mode falls back to', () => {
  assert.ok(src.includes("defaultReadingLayout:'single-fit', defaultMangaLayout:'manga-offset', cacheTrashCount:0,") && src.includes("state.defaultReadingLayout=data.defaultReadingLayout||'single-fit';") && src.includes("settingsDraftDefaultLayout='single-fit',settingsDraftMangaLayout='manga-offset',editingRootPath='';"), 'the window: its first value, the one a library without one gets, the draft of Settings');
  assert.ok(src.includes("$('default-reading-layout').value=settingsDraftDefaultLayout;") && src.includes('settingsDraftDefaultLayout=state.defaultReadingLayout;'), 'Settings shows what the library says');
  assert.ok(reader.includes("readerLayout='single-fit',layoutChangedThisSession=false,") && reader.includes("if(!validLayouts.has(readerLayout))readerLayout='single-fit';") && reader.includes("readerLayout=book.layout==='single'?'single-height':book.layout==='manga-single'?'manga-single-height':(validLayouts.has(book.layout)&&!(book.layout==='puzzle'&&book.layoutSet!==true)?book.layout:'single-fit');"), 'the reader: a layout that is missing is the default; the old "single" is Fit to Height as it was');
  assert.ok(reader.includes("readerLayout='single-height';$('reader-layout').value=readerLayout;toast('Animation Mode could not identify comic panels in this file. Using Fit to Height.');"), 'Animation Mode that cannot work still says "Using Fit to Height" and does it');
  assert.ok(readme.includes('The default reading orientation is "1 Page - Fit Both" (1.8.66)'));
});
