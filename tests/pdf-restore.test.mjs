// Run with: node --test
// pdf-restore.js (1.9.15): what PDF.js leaves out when pictures are merged into a book (the page labels and the Info strings) put back as an update after the end of the PDF it wrote, run on what the real PDF.js writes;
// and everything it must refuse to do (a PDF it does not know, nothing to put back, a damaged end).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { pdfTextString, insertLabels, labelsDictionary, readLastXref, appendDocumentData, checkAppended, INFO_KEYS } from '../src/renderer/pdf-restore.js';
import { picturesPdf } from '../src/renderer/pictures-pdf.js';
import { insertPageInfos } from '../src/renderer/page-edit.js';
import { labelledPdf } from './pdf-fixtures.mjs';

async function loadPdfjs() {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  let pdfjs; try { pdfjs = await import(pathToFileURL(path.join(root, 'pdf.mjs')).href); } catch { return null; }
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'pdf.worker.mjs')).href; return pdfjs;
}
const open = (pdfjs, bytes) => pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false }).promise;
const latin = bytes => Buffer.from(bytes).toString('latin1');
// what PDF.js writes when one picture is merged into the labelled book after its page 2 (the Info and the labels are gone)
async function merged(pdfjs, total = 6) {
  const book = await open(pdfjs, labelledPdf(total));
  const pictures = await picturesPdf([{ name: 'a 1.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 612, height: 792 }), decode: async () => ({ width: 1, height: 1, rgba: Uint8Array.of(0, 0, 0, 255) }) });
  return { book, bytes: await book.extractPages(insertPageInfos(pictures, 3)) };
}
const INFO = { Title: 'My Book Title', Author: 'Some Author', Subject: 'A subject', Keywords: 'k1, k2' };

test('texts for the PDF: plain ASCII in parentheses (with the three characters that need a backslash), anything else as UTF-16 in hex', () => {
  assert.equal(pdfTextString('My Book'), '(My Book)'); assert.equal(pdfTextString('a (b) c\\d'), '(a \\(b\\) c\\\\d)'); assert.equal(pdfTextString(''), '()'); assert.equal(pdfTextString(null), '()');
  assert.equal(pdfTextString('ü'), '<FEFF00FC>'); assert.equal(pdfTextString('—'), '<FEFF2014>'); assert.equal(pdfTextString('日本'), '<FEFF65E5672C>');
  assert.equal(pdfTextString('x'.repeat(5000)).length, 2002, 'no more than 2000 characters');
});

test('the labels of the new book: the labels of the book with an empty one for each picture put in front of the page', () => {
  assert.deepEqual(insertLabels(['i', 'ii', '1', '2'], 3, 2), ['i', 'ii', '', '', '1', '2']); assert.deepEqual(insertLabels(['i', 'ii'], 1, 1), ['', 'i', 'ii'], 'at the front'); assert.deepEqual(insertLabels(['i', 'ii'], 3, 1), ['i', 'ii', ''], 'at the end');
  assert.equal(insertLabels(null, 3, 1), null, 'a book without labels has none'); assert.equal(insertLabels([], 1, 1), null); assert.deepEqual(insertLabels([1, null], 1, 0), ['1', ''], 'every label is a text');
  assert.equal(labelsDictionary(['i', 'ii', '', '', '1', '1']), '<< /Nums [0 << /P (i) >> 1 << /P (ii) >> 2 << /P () >> 4 << /P (1) >>] >>', 'pages in a row with the same label share an entry');
});

test('with the real PDF.js: the labels and the Info strings that a merge leaves out come back; the bytes PDF.js wrote are not touched; the update is a cross-reference stream that leads back to the old one', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const { book, bytes } = await merged(pdfjs); const lost = await open(pdfjs, bytes);
  assert.equal(await lost.getPageLabels(), null); assert.equal((await lost.getMetadata()).info.Title, undefined);
  const labels = insertLabels(await book.getPageLabels(), 3, 1), patched = appendDocumentData(bytes, { info: INFO, labels });
  assert.ok(patched && patched.length > bytes.length); assert.deepEqual([...patched.subarray(0, bytes.length)], [...bytes], 'the PDF as PDF.js wrote it comes first, unchanged');
  const before = readLastXref(bytes), after = readLastXref(patched, { partial: true }); assert.equal(after.prev, before.at, '/Prev leads to the cross-reference that was there'); assert.ok(after.at >= bytes.length && checkAppended(patched, bytes.length));
  assert.match(latin(patched.subarray(bytes.length)), /^1 0 obj\n<< \/Type \/Catalog[^]*\/PageLabels << \/Nums \[0 << \/P \(i\) >> 1 << \/P \(ii\) >> 2 << \/P \(\) >> 3 << \/P \(1\) >>[^]*endobj\n2 0 obj\n<< \/CreationDate[^]*\/Title \(My Book Title\)[^]*startxref\n\d+\n%%EOF\n$/);
  const doc = await open(pdfjs, patched), info = (await doc.getMetadata()).info;
  assert.equal(doc.numPages, 7); assert.deepEqual(await doc.getPageLabels(), ['i', 'ii', '', '1', '2', '3', '4']);
  assert.deepEqual(INFO_KEYS.map(key => info[key]), ['My Book Title', 'Some Author', 'A subject', 'k1, k2']); assert.equal(info.Producer, 'Firefox', 'what PDF.js wrote for the producer stays');
  const pagesOnly = await open(pdfjs, patched); assert.deepEqual((await (await pagesOnly.getPage(4)).getTextContent()).items.map(item => item.str).join(''), 'Page 3', 'the pages are as they were');
});

test('with the real PDF.js: a title and an author with characters outside ASCII, a subject with parentheses; only some of the strings; labels only; strings only', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const { bytes } = await merged(pdfjs);
  const fancy = await open(pdfjs, appendDocumentData(bytes, { info: { Title: 'Ünï — 日本', Author: 'A (B) \\ C', Subject: ' ', Keywords: 5 }, labels: null })), info = (await fancy.getMetadata()).info;
  assert.equal(info.Title, 'Ünï — 日本'); assert.equal(info.Author, 'A (B) \\ C'); assert.equal(info.Subject, undefined, 'a blank string is not written'); assert.equal(info.Keywords, undefined, 'a number is not a string'); assert.equal(await fancy.getPageLabels(), null);
  const labelsOnly = await open(pdfjs, appendDocumentData(bytes, { info: null, labels: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })); assert.deepEqual(await labelsOnly.getPageLabels(), ['a', 'b', 'c', 'd', 'e', 'f', 'g']); assert.equal((await labelsOnly.getMetadata()).info.Title, undefined);
  const stringsOnly = await open(pdfjs, appendDocumentData(bytes, { info: { Title: 'T' }, labels: undefined })); assert.equal((await stringsOnly.getMetadata()).info.Title, 'T');
});

test('with the real PDF.js: a book that has no Info object at all (the strings go in a new one), and one with a long run of labels', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const { bytes } = await merged(pdfjs);
  const text = latin(bytes), noInfo = Buffer.from(text.replace(/\/Info \d+ 0 R /, ''), 'latin1');   // (the xref stream dictionary is plain text: the /Info entry is taken out, the same length is not needed: only the offsets of the objects before it matter, and they come first)
  assert.equal(readLastXref(new Uint8Array(noInfo)).info, 0, 'the fixture has no /Info');
  const added = appendDocumentData(new Uint8Array(noInfo), { info: { Title: 'New Title' }, labels: null }); assert.ok(added, 'a new object is made for the Info');
  assert.match(latin(added.subarray(noInfo.length)), /\/Info \d+ 0 R/); const doc = await open(pdfjs, added); assert.equal((await doc.getMetadata()).info.Title, 'New Title');
  const many = Array.from({ length: 7 }, (_x, at) => (at < 3 ? 'front' : String(at - 2))); assert.deepEqual(await (await open(pdfjs, appendDocumentData(bytes, { info: null, labels: many }))).getPageLabels(), many);
});

test('nothing is done (null: the book stays as PDF.js made it) when there is nothing to put back, for a PDF that is not what PDF.js writes, or one that has labels already', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const { bytes } = await merged(pdfjs);
  assert.equal(appendDocumentData(bytes, { info: null, labels: null }), null); assert.equal(appendDocumentData(bytes, { info: {}, labels: [] }), null); assert.equal(appendDocumentData(bytes, { info: { Title: '  ' }, labels: ['', ''] }), null, 'only blanks');
  assert.equal(appendDocumentData(bytes, undefined), null);
  assert.equal(appendDocumentData(labelledPdf(), { info: INFO, labels: ['a'] }), null, 'a classic cross-reference table is not read (this is not what PDF.js writes)');
  assert.equal(appendDocumentData(new Uint8Array([1, 2, 3]), { info: INFO }), null); assert.equal(appendDocumentData(new Uint8Array(0), { info: INFO }), null); assert.equal(readLastXref(new TextEncoder().encode('%PDF-1.7\nstartxref\n999\n%%EOF\n')), null, 'startxref beyond the file');
  const compressed = Buffer.from(latin(bytes).replace(/\/Type \/XRef /, '/Type /XRef /Filter /FlateDecode '), 'latin1'); assert.equal(appendDocumentData(new Uint8Array(compressed), { info: INFO }), null, 'a compressed cross-reference stream is not read');
  const first = appendDocumentData(bytes, { info: INFO, labels: ['x', 'y', 'z', 'u', 'v', 'w', 'q'] }); assert.ok(first);
  const second = appendDocumentData(first, { info: { Title: 'Other' }, labels: ['1', '2', '3', '4', '5', '6', '7'] }); assert.equal(second, null, 'labels and a title are there already (and a second update would not be read: the last cross-reference names only what it changed)');
  const doc = await open(pdfjs, first); assert.equal((await doc.getMetadata()).info.Title, 'My Book Title'.length ? 'My Book Title' : '');
});

test('the end of the update is checked: an offset that leads nowhere, a /Prev that is not the old cross-reference, or a cut file are refused', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const { bytes } = await merged(pdfjs), good = appendDocumentData(bytes, { info: INFO, labels: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }); assert.ok(good && checkAppended(good, bytes.length));
  assert.equal(checkAppended(good, bytes.length + 10), false, 'an object of the update that starts before the end of the original'); assert.equal(checkAppended(good.subarray(0, good.length - 12), bytes.length), false, 'a cut end');
  const broken = Buffer.from(good); const prev = latin(good).lastIndexOf('/Prev ') + 6; broken[prev] = broken[prev] === 0x39 ? 0x31 : broken[prev] + 1; assert.equal(checkAppended(new Uint8Array(broken), bytes.length), false, '/Prev changed');
  assert.equal(checkAppended(bytes, bytes.length), false, 'no update at all');
});
