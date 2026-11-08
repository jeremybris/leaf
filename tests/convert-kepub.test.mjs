// Run with: node --test
// EPUB <-> KEPUB: sentences wrapped in koboSpan spans and the body in book-columns/book-inner, and undone again exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const xml = require('../src/main/convert/xml.cjs');
const kepub = require('../src/main/convert/kepub.cjs');
const { readEpub } = require('../src/main/convert/epub-read.cjs');
const { writeEpub } = require('../src/main/convert/epub-write.cjs');
const { emptyDoc, docText } = require('../src/main/convert/docmodel.cjs');

const PAGE = '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>T. Title</title><style>p { color: red; }</style></head><body class="x"><h1 id="a">Chapter. One</h1><p>First sentence. Second one! Third? &quot;Quoted.&quot; Mr. Smith left&#8230; Then <em>emphasis here.</em> And <span class="plain">a span</span> end.</p><!-- a comment. with dots. --><script>if (a < b) { x = "<p>. </p>"; }</script><ul><li>Item one. Item two.</li></ul><pre>keep   this. as is</pre><p><img src="a.png" alt="An. image"/></p><table><tr><td>Cell. Two.</td></tr></table></body></html>';

test('kepub: sentences are wrapped in spans with numbered ids, the body in book-columns/book-inner; markup, scripts, comments and attributes are left alone', () => {
  const out = kepub.toKepubDocument(PAGE);
  assert.match(out, /<body class="x"><div id="book-columns"><div id="book-inner">/); assert.match(out, /<\/div><\/div><\/body>/); assert.match(out, /<style type="text\/css" id="kobostylehacks">/);
  const ids = [...out.matchAll(/<span class="koboSpan" id="kobo\.(\d+)\.(\d+)">/g)].map(m => [Number(m[1]), Number(m[2])]);
  assert.ok(ids.length >= 12, ids.length + ' spans'); assert.equal(new Set(ids.map(i => i.join('.'))).size, ids.length, 'every id once');
  assert.deepEqual(ids[0], [1, 1], 'the heading is paragraph 1'); assert.deepEqual(ids[1], [1, 2], 'two sentences in it'); assert.deepEqual(ids[2], [2, 1], 'the next paragraph starts again at sentence 1'); assert.deepEqual(ids[3], [2, 2]);
  assert.ok(out.includes('<script>if (a < b) { x = "<p>. </p>"; }</script>'), 'a script is untouched'); assert.ok(out.includes('<!-- a comment. with dots. -->')); assert.ok(out.includes('<img src="a.png" alt="An. image"/>'), 'attribute text is not text');
  assert.ok(out.includes('<title>T. Title</title>'), 'the title in the head is not wrapped'); assert.ok(/<pre>keep   this\. as is<\/pre>/.test(out) === false, 'text in <pre> is wrapped like other text, whitespace kept'); assert.ok(out.includes('>keep   this. </span>') && out.includes('>as is</span>'));
  assert.ok(out.includes('<span class="plain">') && out.includes('a span'), 'other spans stay');
  const sentencesInP = xml.findAll(xml.parse(out), n => n.name === 'span' && n.attrs.class === 'koboSpan').map(n => xml.textOf(n));
  assert.ok(sentencesInP.includes('First sentence. ') && sentencesInP.includes('Second one! ') && sentencesInP.includes('Third? '), 'sentences with their following space');
  assert.equal(kepub.toKepubDocument(out), out, 'a document that is a KEPUB already is not wrapped again');
});

test('kepub: unwrapping gives the original document back, character for character; other spans and divs stay', () => {
  assert.equal(kepub.toEpubDocument(kepub.toKepubDocument(PAGE)), PAGE);
  const mixed = kepub.toKepubDocument('<html><head></head><body><div class="keep"><span class="a">x. y.</span></div><div><div>inner. text.</div></div></body></html>');
  assert.equal(kepub.toEpubDocument(mixed), '<html><head></head><body><div class="keep"><span class="a">x. y.</span></div><div><div>inner. text.</div></div></body></html>');
  assert.equal(kepub.toEpubDocument('<p>nothing to undo.</p>'), '<p>nothing to undo.</p>');
});

const book = () => {
  const doc = emptyDoc(); doc.meta = { title: 'Kobo Test', authors: ['A. Writer'], language: 'en' };
  doc.sections.push({ id: 's0', title: 'One', blocks: [{ t: 'heading', level: 1, runs: [{ text: 'One' }] }, { t: 'para', runs: [{ text: 'Hello there. This is a test! Does it work? Yes.' }] }] });
  doc.sections.push({ id: 's1', title: 'Two', blocks: [{ t: 'heading', level: 1, runs: [{ text: 'Two' }] }, { t: 'para', runs: [{ text: 'More text. And more.' }] }] });
  return writeEpub(doc);
};

test('kepub: a whole EPUB becomes a KEPUB that reads back with the same text, keeps its other files byte for byte and its mimetype first, and goes back to the same text', () => {
  const epub = book(), made = kepub.epubToKepub(epub), zip = zipio.readZip(made.data), original = zipio.readZip(epub);
  assert.equal(zip.names[0], 'mimetype'); assert.equal(made.data.readUInt16LE(8), 0); assert.ok(made.changed >= 2, 'the two text files were rewritten');
  assert.match(zip.read('OEBPS/text/s0001.xhtml').toString(), /koboSpan/); assert.match(zip.read('OEBPS/text/s0002.xhtml').toString(), /book-inner/);
  for (const name of ['OEBPS/content.opf', 'OEBPS/toc.ncx', 'OEBPS/style.css', 'OEBPS/nav.xhtml', 'META-INF/container.xml']) assert.ok(zip.read(name).equals(original.read(name)), name + ' is unchanged');
  assert.equal(kepub.isKepub(made.data), true); assert.equal(kepub.isKepub(epub), false);
  const docA = readEpub(epub), docB = readEpub(made.data); assert.equal(docText(docB), docText(docA), 'the KEPUB reads as the same book');
  const back = kepub.kepubToEpub(made.data), backZip = zipio.readZip(back.data);
  for (const name of original.names) assert.ok(backZip.read(name).equals(original.read(name)), name + ' is as it was');
});

test('kepub: a book that is not an EPUB, or has nothing to convert, is reported; the reader of the Kobo display options file is dropped on the way back', () => {
  assert.throws(() => kepub.epubToKepub(Buffer.from('nope, not a zip file whatsoever')), /not a ZIP/);
  const made = kepub.epubToKepub(book());
  const withOptions = zipio.readZip(made.data), entries = withOptions.names.map(name => ({ name, data: withOptions.read(name), store: name === 'mimetype' })); entries.push({ name: 'META-INF/com.kobobooks.display-options.xml', data: '<display_options/>' });
  const back = kepub.kepubToEpub(zipio.buildZip(entries)); assert.ok(!zipio.readZip(back.data).has('META-INF/com.kobobooks.display-options.xml'));
});
