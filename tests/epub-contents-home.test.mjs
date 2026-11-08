// Run with: node --test
// The home button of a text book (1.8.27) goes to the book's own contents page when it names one, not to the panel at the side. (1.8.27 also loosened the
// chapter rules for a short book; 1.8.29 put them back as they were in 1.8.26: ten pages between chapters on average, whatever the book's length, and in a flat
// outline only the entries that say "Chapter" are chapters.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { outlineChapterLevel, passesChapterRules, MIN_MEAN_CHAPTER_GAP } from '../src/renderer/chapters.js';

// Winnie-the-Pooh (A. A. Milne, calibre EPUB): the NCX as the reader turns it into rows (90 locations), the cover entry pointing at the last file.
const POOH = [['Cover Page', 86], ['Title Page', 1], ['Copyright', 2], ['To Her', 3], ['Introduction', 4], ['Map', 6], ['Chapter One', 7], ['Chapter Two', 15], ['Chapter Three', 21], ['Chapter Four', 26], ['Chapter Five', 32], ['Chapter Six', 42], ['Chapter Seven', 52], ['Chapter Eight', 63], ['Chapter Nine', 74], ['Chapter Ten', 84], ['Map', 84]].map(([label, page]) => ({ label, page, depth: 0 }));

test('the chapter rules are those of 1.8.26 again: ten pages between chapters on average, whatever the length of the book', () => {
  assert.equal(MIN_MEAN_CHAPTER_GAP, 10);
  const rows = pages => pages.map((page, i) => ({ label: 'Chapter ' + (i + 1), page }));
  assert.equal(passesChapterRules(rows([3, 9, 15, 21, 27, 33]), { totalPages: 90 }), false, 'six pages apart, in a 90-page book too');
  assert.equal(passesChapterRules(rows([3, 15, 27, 39, 51, 63]), { totalPages: 90 }), true, 'twelve pages apart');
  const level = outlineChapterLevel(POOH, { totalPages: 90 });
  assert.ok(!level || level.chapters.every(chapter => /^Chapter/.test(chapter.label)), 'in a flat outline only the entries that say "Chapter" can be chapters; the introduction and the map are not');
});

test('wired: the home button of an EPUB goes to the contents page the book names (its guide, its landmarks or a Contents entry); a MOBI\'s from its guide; the panel at the side otherwise', () => {
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.ok(reader.includes("async function epubContentsHref(){try{const opf=await epub.load(epub.container.packagePath),references=[...(opf?.getElementsByTagName?.('reference')||[])],toc=references.find(reference=>/^toc$/i.test(reference.getAttribute('type')||''));if(toc?.getAttribute('href'))return toc.getAttribute('href');}catch{}return contentsHrefFromLandmarks(epub.navigation?.landmarks,epub.navigation?.toc);}"), 'the OPF guide first (an EPUB 2), then the landmarks (an EPUB 3), then a Contents entry');
  assert.ok(reader.includes("void epubContentsHref().then(href=>{if(generation!==readerGeneration||!href)return;setContentsPageButton(()=>rendition?.display(href));});"), 'an EPUB');
  assert.ok(reader.includes("{const href=contentsHrefFromLandmarks(box.book?.landmarks,toc);if(href)setContentsPageButton(()=>box.goTo(href));}"), 'a MOBI, AZW3, AZW or FB2');
  assert.ok(reader.includes("function setContentsPageButton(go){const button=$('reader-return-toc');button.hidden=false;button.onclick=go;button.title=button.ariaLabel='Go to the table of contents';}"));
  assert.equal(reader.split("$('reader-return-toc').onclick=()=>$('reader').classList.add('toc-open');").length - 1, 2, 'without a contents page, the panel at the side, as before');
});
