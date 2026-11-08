import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '@cantoo/pdf-lib';
import { matchersFor, searchRanges, createSearcher, PRESETS, LIMITS } from '../src/renderer/redact-search.js';
import { flattenResources, itemRect, offsets, pageModel, wordsOf, keptWords, textLayerOps, findInPage, redactPdf, elsewhere } from '../src/renderer/pdf-redact.js';
import { countBoxes, boxText } from '../src/renderer/pdf-redact-view.js';
import { redactOptions, redactPagesOptions, propertiesOptions, sanitizeOptions, PROPERTY_FIELDS, SANITIZE_KINDS } from '../src/renderer/pdf-tools-plan.js';

const ranges = (text, form) => { const found = matchersFor(form); assert.ok(found.matchers, found.error); return searchRanges(text, found.matchers).map(([a, b]) => text.slice(a, b)); };

test('the words to cover: one per line, phrases over spaces and line ends, capitals, whole words; mistakes are told', () => {
  assert.deepEqual(ranges('John Smith met john\nsmith and Smithson', { terms: 'john smith\nSmith' }), ['John Smith', 'john\nsmith', 'Smith'], 'a phrase matches over a line end; capitals do not matter; matches that overlap are one; Smithson contains Smith');
  assert.deepEqual(ranges('John Smith met john smith and Smithson', { terms: 'Smith', matchCase: true, wholeWord: true }), ['Smith']);
  assert.deepEqual(ranges('a.b a+b', { terms: 'a.b\na+b' }), ['a.b', 'a+b'], 'a word is not a pattern');
  assert.deepEqual(ranges('ID 123-45 and 99', { terms: '\\d+-\\d+', pattern: true }), ['123-45']);
  assert.match(matchersFor({ terms: '(' , pattern: true }).error, /not valid/); assert.match(matchersFor({ terms: 'a*', pattern: true }).error, /matches nothing at all/); assert.match(matchersFor({ terms: '' }).error, /Type the words/);
  assert.match(matchersFor({ terms: 'x'.repeat(LIMITS.termLength + 1) }).error, /too long/); assert.match(matchersFor({ terms: Array.from({ length: LIMITS.terms + 1 }, (_, i) => 'w' + i).join('\n') }).error, /too many/); assert.match(matchersFor({ terms: 'a', presets: ['nothing'] }).error, /not known/);
});

test('the kinds of text: email addresses, web addresses, phone numbers and long numbers are found; ordinary numbers are not', () => {
  const text = 'Write to anna.k@example.org or see https://example.org/a?b=1 or call (555) 123-4567 or +44 20 7946 0958; account 1234 5678 9012 3456, year 2024, page 12.';
  const kind = id => ranges(text, { terms: '', presets: [id] });
  assert.deepEqual(kind('email'), ['anna.k@example.org']); assert.deepEqual(kind('url'), ['https://example.org/a?b=1']);
  assert.ok(kind('phone').some(match => match.includes('555') && match.includes('4567')), 'a phone number with brackets'); assert.ok(kind('phone').some(match => match.includes('7946')), 'an international number');
  assert.deepEqual(kind('long-number').filter(match => /1234/.test(match)), ['1234 5678 9012 3456']); assert.ok(!kind('long-number').some(match => match.includes('2024') && match.length < 8));
  assert.equal(PRESETS.length, 4);
});

test('the search is stopped when a pattern never ends (the worker is ended), and runs here when there is no worker', async () => {
  let ended = false; const stuck = createSearcher({ timeoutMs: 40, makeWorker: () => ({ postMessage() {}, terminate() { ended = true; } }) });
  await assert.rejects(stuck.search('aaaa', [{ source: 'a', flags: 'g' }]), /took too long/); assert.ok(ended, 'the worker was ended');
  const here = createSearcher({ makeWorker: null }); assert.deepEqual(await here.search('one two one', [{ source: 'one', flags: 'g' }]), [[0, 3], [8, 11]]);
  const replies = createSearcher({ timeoutMs: 500, makeWorker: () => ({ postMessage(message) { setTimeout(() => this.onmessage({ data: { id: message.id, ranges: [[1, 2]] } }), 1); }, terminate() {} }) });
  assert.deepEqual(await replies.search('abc', []), [[1, 2]]);
  assert.deepEqual(searchRanges('aaa', [{ source: 'a', flags: 'g' }, { source: 'aa', flags: 'g' }]), [[0, 3]], 'matches that touch are joined');
});

// a page 595 x 842 points with one line of text, as pdf.js tells it
const SIZE = { width: 595, height: 842 };
const viewportOf = scale => ({ width: SIZE.width * scale, height: SIZE.height * scale, scale, transform: [scale, 0, 0, -scale, 0, SIZE.height * scale], convertToViewportPoint: (x, y) => [x * scale, (SIZE.height - y) * scale] });
const fakePage = (items, styles = {}) => ({ getViewport: ({ scale }) => viewportOf(scale), getTextContent: async () => ({ items, styles }), cleanup() {} });
const line = (str, x, y, width = str.length * 6, extra = {}) => ({ str, transform: [12, 0, 0, 12, x, y], width, height: 12, fontName: 'f', hasEOL: false, ...extra });

test('where the text is: the page as one string, the place of part of an item, characters of different widths', () => {
  const model = pageModel({ items: [line('Hel', 50, 700, 18), line('lo', 68, 700, 12), line('world', 90, 700, 30), line('next line', 50, 680, 54, {})], styles: {} });
  assert.equal(model.text, 'Hello world\nnext line', 'items that touch are one word, a gap is a space, a new line is a line end');
  const rect = itemRect(viewportOf(1), line('abcd', 100, 500, 40), 0.25, 0.75); assert.ok(Math.abs(rect[0] - 110) < 1e-9 && Math.abs(rect[2] - 130) < 1e-9, 'the middle half of an item 40 wide at x 100'); assert.ok(rect[1] < 842 - 500 && rect[3] > 842 - 500, 'around the line');
  assert.deepEqual(offsets('ab', false, null), [0, 0.5, 1]); assert.deepEqual(offsets('iW', false, text => Array.from(text, ch => (ch === 'i' ? 1 : 3))), [0, 0.25, 1]); assert.deepEqual(offsets('iW', true, text => [1, 3]), [0, 0.5, 1], 'a monospaced font is even');
  assert.deepEqual(offsets('ab', false, () => [0, 0]), [0, 0.5, 1], 'widths that say nothing fall back to even ones');
});

test('Find text: the places of the words, the words that touch them are not kept, the others are', async () => {
  const page = fakePage([line('Hello secret world', 50, 700, 108)]), searcher = createSearcher({ makeWorker: null });
  const found = await findInPage(page, matchersFor({ terms: 'secret' }).matchers, searcher, null);
  assert.equal(found.rects.length, 1); assert.deepEqual(found.matched, ['secret']); assert.ok(found.rects[0][0] <= 50 + 108 * 6 / 18 && found.rects[0][2] >= 50 + 108 * 12 / 18, 'the box covers the word');
  const base = page.getViewport({ scale: 1 }), words = wordsOf(await page.getTextContent(), base, null);
  assert.deepEqual(words.map(word => word.str), ['Hello', 'secret', 'world']); assert.deepEqual(keptWords(words, found.rects).map(word => word.str), ['Hello', 'world']);
  assert.deepEqual(keptWords(wordsOf({ items: [line('café ok', 50, 700, 42)], styles: {} }, base, null), []).map(word => word.str), ['ok'], 'a word that is not plain is not kept as text');
  const ops = textLayerOps(keptWords(words, found.rects), (text, size) => text.length * size * 0.5); assert.match(ops, /^BT 3 Tr\n/); assert.ok(/\(Hello\) Tj/.test(ops) && /\(world\) Tj/.test(ops) && !/secret/.test(ops));
});

async function sampleBytes() {
  const doc = await C.PDFDocument.create(), font = await doc.embedFont(C.StandardFonts.Helvetica);
  for (const text of ['Hello secret world', 'Second page']) doc.addPage([595, 842]).drawText(text, { x: 50, y: 700, font, size: 12 });
  const note = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: C.PDFHexString.fromText('a secret note') })); doc.getPages()[0].node.set(C.PDFName.of('Annots'), doc.context.obj([note]));
  doc.setTitle('The secret file'); doc.catalog.set(C.PDFName.of('StructTreeRoot'), doc.context.register(doc.context.obj({ Type: 'StructTreeRoot' })));
  return doc.save();
}
const decodedStreams = async bytes => { const doc = await C.PDFDocument.load(bytes), out = []; for (const [, object] of doc.context.enumerateIndirectObjects()) { try { if (object instanceof C.PDFRawStream) out.push(Buffer.from(C.decodePDFRawStream(object).decode()).toString('latin1').replace(/<([0-9A-Fa-f]{4,})>/g, (all, hex) => Buffer.from(hex, 'hex').toString('latin1'))); } catch {} } return out.join('\n'); };
const textDoc = textsByPage => ({ numPages: textsByPage.length, getPage: async n => ({ getTextContent: async () => ({ items: textsByPage[n - 1].map(str => ({ str })) }) }), destroy: async () => {} });

test('redaction: the page is replaced by a picture with the place filled in, the covered words are in no stream of the new file, the other page is untouched, the new file is read again to prove it', async () => {
  const source = new Uint8Array(await sampleBytes()), page0 = fakePage([line('Hello secret world', 50, 700, 108)]), pdf = { numPages: 2, getPage: async n => (n === 1 ? page0 : fakePage([line('Second page', 50, 700, 66)])) };
  const found = await findInPage(page0, matchersFor({ terms: 'secret' }).matchers, createSearcher({ makeWorker: null }), null), drawn = [];
  const deps = { render: async (page, viewport, rects, fill, scale) => { drawn.push({ rects, fill, scale }); return { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) }; }, measure: null, width: (text, size) => text.length * size * 0.5, isCancelled: () => false, onProgress() {}, openBytes: async () => textDoc([['Hello', 'world'], ['Second page']]) };
  const result = await redactPdf(source, pdf, new Map([[0, found.rects]]), { fill: 'black', dpi: 150, keepText: true, needles: found.matched }, deps);
  assert.equal(result.pages, 1); assert.equal(result.marks, 1); assert.equal(drawn.length, 1); assert.equal(drawn[0].fill, 'black'); assert.ok(Math.abs(drawn[0].scale - 150 / 72) < 1e-9);
  const all = await decodedStreams(result.bytes); assert.ok(!/secret/i.test(all), 'the covered word is in no stream'); assert.ok(/Second page/.test(all), 'the other page keeps its text'); assert.match(all, /\/LeafImg Do/); assert.ok(/\(Hello\) Tj/.test(all) && /\(world\) Tj/.test(all));
  const again = await C.PDFDocument.load(result.bytes), first = again.getPages()[0].node;
  assert.ok(!first.has(C.PDFName.of('Annots')), 'the note of the changed page is gone'); assert.ok(!again.catalog.has(C.PDFName.of('StructTreeRoot')), 'the tags are gone'); assert.deepEqual(again.getPages()[0].getMediaBox(), { x: 0, y: 0, width: 595, height: 842 });
  assert.ok(result.notes.some(note => /findable|can still be found/.test(note))); assert.ok(result.notes.some(note => /details of the PDF/.test(note)), 'the title that still says secret is told: ' + result.notes.join(' | '));
});

test('redaction: a covered word that comes through is caught and nothing is returned; a damaged list of pages, a protected PDF and nothing to cover are told', async () => {
  const source = new Uint8Array(await sampleBytes()), page0 = fakePage([line('Hello secret world', 50, 700, 108)]), pdf = { numPages: 2, getPage: async () => page0 };
  const found = await findInPage(page0, matchersFor({ terms: 'secret' }).matchers, createSearcher({ makeWorker: null }), null);
  const deps = openBytes => ({ render: async () => ({ jpeg: new Uint8Array([1]), width: 1, height: 1 }), measure: null, width: () => 5, openBytes, isCancelled: () => false });
  await assert.rejects(redactPdf(source, pdf, new Map([[0, found.rects]]), { keepText: true }, deps(async () => textDoc([['Hello', 'secret', 'world'], []]))), /still has covered words in its text \(secret\)/);
  await assert.rejects(redactPdf(source, pdf, new Map([[0, found.rects]]), { keepText: false }, deps(async () => textDoc([['Hello'], []]))), /still has covered words/, 'with no text kept, any text at all is a leak');
  await assert.rejects(redactPdf(source, { ...pdf, numPages: 5 }, new Map([[0, found.rects]]), {}, deps(async () => textDoc([[]]))), /list of pages in this PDF is damaged/);
  await assert.rejects(redactPdf(source, pdf, new Map(), {}, deps(async () => textDoc([[]]))), /nothing to cover/); await assert.rejects(redactPdf(new Uint8Array([1, 2, 3]), pdf, new Map([[0, found.rects]]), {}, deps(async () => textDoc([[]]))), /cannot be read/);
  await assert.rejects(redactPdf(source, pdf, new Map([[0, found.rects]]), {}, { ...deps(async () => textDoc([[], []])), isCancelled: () => true }), /Stopped/);
});

test('words that remain elsewhere: the details of the PDF, the bookmarks, the notes and the XMP are searched for the covered words', async () => {
  const doc = await C.PDFDocument.load(await sampleBytes()); assert.deepEqual(elsewhere(doc, ['secret']), ['the details of the PDF', 'the notes and form fields on the pages']);
  assert.deepEqual(elsewhere(doc, ['nothing here', 'xx']), []); assert.deepEqual(elsewhere(doc, []), []);
});

test('the choices of Redact PDF are checked in words; the boxes are counted', () => {
  assert.deepEqual(redactOptions({ fill: 'white', dpi: '200', keepText: false }).options, { fill: 'white', dpi: 200, keepText: false }); assert.match(redactOptions({ fill: 'pink', dpi: '150' }).error, /color/); assert.match(redactOptions({ fill: 'black', dpi: '99' }).error, /sharpness/);
  assert.deepEqual(redactPagesOptions({ pages: '2, 4-5', fill: 'gray' }).options, { pages: '2, 4-5', fill: 'gray' }); assert.match(redactPagesOptions({ pages: '', fill: 'black' }).error, /Say which pages/); assert.match(redactPagesOptions({ pages: 'all', fill: 'black' }).error, /every page/); assert.match(redactPagesOptions({ pages: 'x', fill: 'black' }).error, /not a page/);
  const current = { title: 'Old', author: 'A', subject: '', keywords: '', creator: '', producer: '' }, form = { title: 'Old', author: 'B', subject: '', keywords: '', creator: '', producer: '', keepXmp: true };
  assert.deepEqual(propertiesOptions(current, form).options, { keepXmp: true, author: 'B' }); assert.deepEqual(propertiesOptions(current, { ...form, author: '' }).options, { keepXmp: true, author: '' }, 'an emptied box takes the property away');
  assert.match(propertiesOptions(current, { ...form, author: 'A' }).error, /Change at least one/); assert.match(propertiesOptions(current, { ...form, title: 'x'.repeat(1001) }).error, /too long/); assert.equal(PROPERTY_FIELDS.length, 6);
  assert.deepEqual(sanitizeOptions({ metadata: true, bookmarks: true }).options, { kinds: ['metadata', 'bookmarks'] }); assert.match(sanitizeOptions({}).error, /Choose at least one/); assert.equal(SANITIZE_KINDS.length, 7);
  const boxes = new Map([[0, [[0, 0, 5, 5], [1, 1, 9, 9]]], [3, [[0, 0, 5, 5]]], [4, []]]); assert.deepEqual(countBoxes(boxes), { marks: 3, pages: 2 }); assert.equal(boxText(boxes), '3 places on 2 pages'); assert.equal(boxText(new Map([[0, [[0, 0, 5, 5]]]])), '1 place on 1 page'); assert.equal(boxText(new Map()), 'No place chosen yet.');
});

test('redaction: a rotation or crop handed down by the page tree does not turn or cut the new picture a second time', async () => {
  const source = await C.PDFDocument.load(await sampleBytes()), root = source.catalog.lookup(C.PDFName.of('Pages'), C.PDFDict);
  root.set(C.PDFName.of('Rotate'), C.PDFNumber.of(90)); root.set(C.PDFName.of('CropBox'), source.context.obj([50, 50, 250, 350]));
  const page0 = fakePage([line('Hello secret world', 50, 700, 108)]), pdf = { numPages: 2, getPage: async () => page0 }, found = await findInPage(page0, matchersFor({ terms: 'secret' }).matchers, createSearcher({ makeWorker: null }), null);
  const result = await redactPdf(new Uint8Array(await source.save()), pdf, new Map([[0, found.rects]]), { keepText: true }, { render: async () => ({ jpeg: new Uint8Array([1]), width: 1, height: 1 }), measure: null, width: () => 5, isCancelled: () => false, openBytes: async () => textDoc([['Hello', 'world'], []]) });
  const out = await C.PDFDocument.load(result.bytes), page = out.getPages()[0]; assert.equal(page.getRotation().angle, 0); assert.deepEqual(page.getCropBox(), { x: 0, y: 0, width: 595, height: 842 });
});

test('page tree resources are handed to the pages: each page has its own, the nodes have none', async () => {
  const doc = await C.PDFDocument.load(await sampleBytes()), root = doc.catalog.lookup(C.PDFName.of('Pages'), C.PDFDict), shared = doc.getPages()[0].node.get(C.PDFName.of('Resources'));
  for (const page of doc.getPages()) page.node.delete(C.PDFName.of('Resources')); root.set(C.PDFName.of('Resources'), shared); flattenResources(doc);
  assert.ok(!root.has(C.PDFName.of('Resources'))); assert.ok(doc.getPages().every(page => page.node.has(C.PDFName.of('Resources'))));
});