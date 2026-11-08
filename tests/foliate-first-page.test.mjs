// Run with: node --test
// 1.8.75: a MOBI, AZW or FB2 book is shown when it is opened (the reader never said where to start, so nothing was on the page until a page was turned), and its text is light on the dark page like an EPUB's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const foliate = fs.readFileSync(new URL('../node_modules/foliate-js/view.js', import.meta.url), 'utf8');

test('opening a foliate book: the saved place, or else the start of the text, is shown', () => {
  assert.ok(reader.includes("  if(book.progress?.locator)await box.goTo(book.progress.locator).catch(()=>{});else{try{await box.goToTextStart();}catch{}}\n  $('reader-prev').onclick=()=>box.prev();"));
  assert.ok(/goToTextStart\(\) \{\s*return this\.goTo\(this\.book\.landmarks/.test(foliate), 'foliate-js still has goToTextStart (the library: its landmark "text", else its first section)');
  assert.ok(!/await box\.open\(file\)[^]*goToTextStart[^]*await box\.open\(file\)/.test(reader), 'asked once, after the book is open');
  assert.ok(reader.indexOf('try{await box.open(file);}finally') < reader.indexOf('await box.goToTextStart()'), 'after the book is open');
});

test('foliate pages get the dark page and light text of the EPUB reader only when the book has no page colour of its own (looked at before the style is added); a book that paints its own page keeps its colours', () => {
  assert.ok(reader.includes("function foliateDarkPage(){const paper=bookPaper();return 'html{background:'+paper.page+';color:'+paper.text+'}body{color:'+paper.text+'}a{color:'+paper.link+'}';}"), 'the dark page, from the colours of Settings > Customization (#171b20, #e7e4dd and #a9d7b8 while none was chosen: tests/theme.test.mjs)');
  assert.ok(reader.includes("const bare=!docHasOwnBackground(doc);let style=doc.querySelector('style[data-leaf-reader-style]');"), 'decided before the style element is made');
  assert.ok(reader.includes("style.textContent=styleText+(bare?foliateDarkPage():'');"));
  assert.ok(reader.indexOf('const bare=!docHasOwnBackground(doc)') < reader.indexOf("style=doc.createElement('style');style.dataset.leafReaderStyle"), 'before the page has this style');
  assert.ok(/function docHasOwnBackground\(doc\)\{if\(ownBackgroundDocs\.has\(doc\)\)return ownBackgroundDocs\.get\(doc\);/.test(reader), 'remembered per page: the style that is added later does not count as the book own');
  assert.ok(reader.includes("'color':paper.text,'background':paper.page") && reader.includes("'a':{'color':paper.link}"), 'the same colours as the EPUB reader default theme: both come from bookPaper()');
});