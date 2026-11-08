import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');

test('1.9.48: EPUB, KEPUB, MOBI, AZW3, AZW and FB2 books are never Manga', () => {
  const helper = main.match(/function isTextBookFile\(name\) \{ return (\/.*?\/i)\.test/);
  assert.ok(helper, 'the helper is in main.cjs');
  const re = eval(helper[1]);
  for (const name of ['a.epub', 'a.kepub', 'a.kepub.epub', 'a.MOBI', 'a.azw3', 'a.AZW', 'a.fb2']) assert.ok(re.test(name), name);
  for (const name of ['a.m4b', 'a.mp3', 'a.opus', 'a.flac']) assert.ok(re.test(name), name + ' (an audiobook is never Manga either, 1.9.52)');
  for (const name of ['a.cbz', 'a.cbr', 'a.pdf', 'a.jpg', 'epub.cbz']) assert.ok(!re.test(name), name);
  assert.ok(main.includes("manga: isTextBookFile(entry.name) || audioInfo ? 'no' : isMangaPath(root, dir)"), 'the scan says no, even in a folder called Manga');
  assert.ok(main.includes("else if (isTextBookFile(b.filename || b.path)) { if (b.manga !== 'no') { b.manga = 'no'; persist(false); } }"), 'a verdict sent for such a book is answered no');
  assert.ok(reader.includes("if(/\\.(epub|kepub|mobi|azw3?|fb2)$/i.test(book.filename||book.path||''))return;\n  const found=await probePanels(book,generation);"), 'the reader does not look at them');
});
