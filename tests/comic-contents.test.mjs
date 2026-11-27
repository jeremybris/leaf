// Run with: node --test
// The contents page of a comic: the real code of reader.js (cut out of its source) run against stand-ins for the page, the cache and the text recognizer; the recognizer's "text" is what it really read from pages of a 607-page comic omnibus (tests/fixtures).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { contentsRunOf, contentsPageScore, extractContentsEntries, attachStackedNumbers, repairOcrNumbers } from '../src/renderer/chapters.js';
import { artPage, itemsOf } from './helpers/ocr-page.mjs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8'), readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/comic-ocr-star-wars.json', import.meta.url), 'utf8'));
const block = reader.slice(reader.indexOf('// ---- The contents page of a comic ----'), reader.indexOf('async function pdfOutlineRows('));
// the fixture's pages, and two that no real book at hand gives: artwork with lettering (digits beside words) and a long strip of a webtoon
const pages = { ...fixture, art: artPage(), strip: { width: 800, height: 20000, lines: [] } };

// A comic of \`count\` pages in which page \`contents\` (1-based; 0 for none) is the fixture's contents page and the page after it the fixture's list of more issues; page 1 is a cover, page 2 a title page, the others pages of story. \`broken\`: pages that cannot be drawn.
function makePage({ count = 40, contents = 3, cache = undefined, generation = 7, pageCount = count, queued = () => 0, broken = [], story = ['p6', 'p10'], ocrFailed = false, book = { id: 'book1', bytes: 100, modified: 5 }, onRead = null } = {}) {
  const kinds = Array.from({ length: count }, (_, i) => { const n = i + 1; if (broken.includes(n)) return 'broken'; if (contents && n === contents) return 'p3'; if (contents && n === contents + 1) return 'p4'; if (n === 1) return 'p1'; if (n === 2) return 'p2'; return story[n % 2]; });
  const state = { book, generation, comicPages: kinds.map((fixtureName, i) => ({ name: 'page-' + (i + 1) + '.jpg', fixtureName })), pageCount, recognized: [], navigated: [], cached: [], waits: 0, clock: 1000, caches: new Map(), warnings: [], closed: 0 };
  if (cache !== undefined) state.caches.set('comic-index:book1:100:5', cache);
  const button = { hidden: true, title: '', onclick: null };
  const document = { createElement: () => { const canvas = { width: 0, height: 0, fixtureName: null, number: 0, getContext: () => ({ fillStyle: '', fillRect() {}, drawImage: bitmap => { canvas.fixtureName = bitmap.fixtureName; canvas.number = bitmap.number; } }) }; return canvas; } };
  const factory = new Function('env', `
    let comicPages = env.state.comicPages, readerGeneration = env.state.generation, readerPageCount = env.state.pageCount, currentBook = env.state.book;
    const { document, readerCacheKey, getReaderCache, setReaderCache, keepFinding, hostFinding, $, navigateToPage, comicRecordBlob, createImageBitmap, readTextOnCanvas, ocrStatus, extractContentsEntries, attachStackedNumbers, repairOcrNumbers, contentsPageScore, contentsRunOf, console, setTimeout, Date } = env;
    ${block}
    return { computeComicIndex, scanComicContents, recognizeComicPage, waitForTextRecognition, setGeneration: value => { readerGeneration = value; }, setPages: value => { comicPages = value; } };`);
  const api = factory({
    state, document, console: { warn: (...a) => state.warnings.push(a.join(' ')) }, setTimeout: (fn, ms) => { state.waits += ms; state.clock += ms; fn(); return 0; }, Date: { now: () => state.clock },
    readerCacheKey: (kind, book) => kind + ':' + book.id + ':' + book.bytes + ':' + book.modified, getReaderCache: async key => state.caches.get(key), setReaderCache: async (key, value) => { state.caches.set(key, value); state.cached.push([key, value]); }, keepFinding: (key, value) => { state.caches.set(key, value); state.cached.push([key, value]); }, hostFinding: async () => null,
    $: id => { assert.equal(id, 'reader-return-toc'); return button; }, navigateToPage: page => state.navigated.push(page),
    comicRecordBlob: async record => ({ fixtureName: record.fixtureName, number: Number(/(\d+)/.exec(record.name)[1]) }),
    createImageBitmap: async blob => { if (blob.fixtureName === 'broken') throw new Error('The image could not be decoded'); const page = pages[blob.fixtureName]; return { width: page.width, height: page.height, fixtureName: blob.fixtureName, number: blob.number, close() { state.closed++; } }; },
    readTextOnCanvas: async (canvas, scale, height) => { state.recognized.push({ number: canvas.number, fixtureName: canvas.fixtureName, width: canvas.width, scale, height }); onRead?.(api); return itemsOf(pages[canvas.fixtureName]); },
    ocrStatus: () => ({ started: true, failed: ocrFailed, busy: false, queued: queued(state) }), extractContentsEntries, attachStackedNumbers, repairOcrNumbers, contentsPageScore, contentsRunOf,
  });
  return { api, state, button };
}
const numbers = state => state.recognized.map(read => read.number);

test('page 3 of a comic that has a "Table of Contents..." page there is found: the first pages are read in order, the pages after it are checked for a continuation, and reading then stops', async () => {
  const { api, state } = makePage(); const index = await api.computeComicIndex(7);
  assert.deepEqual(index, { version: 1, contentsPage: 3, failed: 0 }); assert.deepEqual(numbers(state), [1, 2, 3, 4, 5], 'pages 1 to 5: the contents page and the two pages after it, then no more');
});

test('a comic without a contents page in its first 15 pages is read for those 15 pages and has none; a short comic is read to its end; page 15 is the last that is looked at', async () => {
  const none = makePage({ contents: 0 }); assert.deepEqual(await none.api.computeComicIndex(7), { version: 1, contentsPage: null, failed: 0 }); assert.deepEqual(numbers(none.state), Array.from({ length: 15 }, (_, i) => i + 1));
  const short = makePage({ count: 4, contents: 0 }); assert.deepEqual(await short.api.computeComicIndex(7), { version: 1, contentsPage: null, failed: 0 }); assert.deepEqual(numbers(short.state), [1, 2, 3, 4]);
  assert.equal((await makePage({ contents: 16 }).api.computeComicIndex(7)).contentsPage, null, 'page 16 is past the pages that are looked at');
  const last = makePage({ contents: 15 }); assert.equal((await last.api.computeComicIndex(7)).contentsPage, 15);
  const first = makePage({ contents: 1 }); assert.equal((await first.api.computeComicIndex(7)).contentsPage, 1); assert.deepEqual(numbers(first.state), [1, 2, 3], 'a contents page on page 1: the pages after it are looked at, then reading stops');
});

test('a page is drawn at the size the recognizer likes (about 1400 pixels wide), read with the scale of that drawing and the picture\'s own height, and the picture is let go', async () => {
  const { api, state } = makePage(); const read = await api.recognizeComicPage(state.comicPages, 2);
  assert.equal(read.width, 1988); assert.equal(read.height, 3056); assert.ok(read.items.length > 20, 'the items of the page'); assert.equal(state.recognized[0].width, 1400); assert.ok(Math.abs(state.recognized[0].scale - 1400 / 1988) < 1e-9); assert.equal(state.recognized[0].height, 3056); assert.equal(state.closed, 1, 'the bitmap is closed');
  assert.equal(await api.recognizeComicPage(state.comicPages, 99), null, 'no such page');
});

test('the home button: shown at the contents page once it is found ("Jump to Page 3"), going there; the outcome is kept with the book', async () => {
  const { api, state, button } = makePage(); await api.scanComicContents(7);
  assert.equal(button.hidden, false); assert.equal(button.title, 'Jump to Page 3'); button.onclick(); assert.deepEqual(state.navigated, [3]);
  assert.deepEqual(state.cached, [['comic-index:book1:100:5', { version: 1, contentsPage: 3 }]]); assert.ok(state.waits >= 1500, 'the first page of the book comes first');
});

test('a kept outcome is used without reading anything: with a contents page the button appears at once, without one nothing is shown and nothing is read; an outcome of an older kind of reading, or a damaged one, is made again', async () => {
  const kept = makePage({ cache: { version: 1, contentsPage: 3 } }); await kept.api.scanComicContents(7); assert.equal(kept.button.hidden, false); assert.equal(kept.state.recognized.length, 0); assert.equal(kept.state.cached.length, 0);
  const none = makePage({ cache: { version: 1, contentsPage: null } }); await none.api.scanComicContents(7); assert.equal(none.button.hidden, true); assert.equal(none.state.recognized.length, 0);
  for (const stale of [{ version: 0, contentsPage: 9 }, { contentsPage: 3 }, 'junk', { version: 1 }, null]) { const again = makePage({ cache: stale }); await again.api.scanComicContents(7); assert.equal(again.button.hidden, false, JSON.stringify(stale)); assert.equal(again.button.title, 'Jump to Page 3'); assert.ok(again.state.recognized.length > 0); assert.equal(again.state.cached.length, 1); }
});

test('a page number the book does not have is not offered (the kept outcome belongs to a book that has changed)', async () => {
  const { api, button, state } = makePage({ count: 40, pageCount: 2, cache: { version: 1, contentsPage: 3 } }); await api.scanComicContents(7); assert.equal(button.hidden, true); assert.equal(state.navigated.length, 0);
  const zero = makePage({ cache: { version: 1, contentsPage: 0 } }); await zero.api.scanComicContents(7); assert.equal(zero.button.hidden, true);
  const negative = makePage({ cache: { version: 1, contentsPage: -3 } }); await negative.api.scanComicContents(7); assert.equal(negative.button.hidden, true, 'a damaged outcome offers no page before the first'); assert.equal(negative.state.navigated.length, 0);
});

test('closing the book (or opening another) stops the reading, and nothing is shown or kept for the book that is gone', async () => {
  const { api } = makePage(); const racing = api.computeComicIndex(7); api.setGeneration(8); assert.equal(await racing, null, 'the generation changed before the first page was read');
  const third = makePage(); const run = third.api.scanComicContents(7); third.api.setGeneration(9); await run; assert.equal(third.button.hidden, true); assert.equal(third.state.cached.length, 0, 'nothing is kept for a book that has gone');
  const fourth = makePage({ cache: { version: 1, contentsPage: 3 } }); const keptRun = fourth.api.scanComicContents(7); fourth.api.setGeneration(9); await keptRun; assert.equal(fourth.button.hidden, true, 'not even a kept outcome is shown for another book');
  const during = makePage({ count: 1, contents: 0, onRead: api => api.setGeneration(8) }); assert.equal(await during.api.computeComicIndex(7), null, 'the book was closed while its last page was being read: no outcome is made of it');
  const midway = makePage({ onRead: api => { if (midway.state.recognized.length === 2) api.setGeneration(8); } }); assert.equal(await midway.api.computeComicIndex(7), null); assert.deepEqual(numbers(midway.state), [1, 2], 'and no page is read after that');
});

test('the pages of another comic that has been opened meanwhile are not read: the scan ends when the comic it began on is no longer the one on the screen', async () => {
  const { api, state } = makePage(); const racing = api.computeComicIndex(7); api.setPages([{ name: 'other-1.jpg', fixtureName: 'p6' }]); assert.equal(await racing, null); assert.equal(state.recognized.length, 0);
});

test('reading waits while somebody else is waiting for the recognizer (a quarter of a second at a time, six seconds at most), and goes on when the queue is empty', async () => {
  let polls = 0; const { api, state } = makePage({ queued: () => (polls++ < 4 ? 3 : 0) });
  const index = await api.computeComicIndex(7); assert.equal(index.contentsPage, 3); assert.ok(polls > 4, 'it looked at the queue'); assert.ok(state.waits >= 250 * 4 && state.waits < 250 * 6, 'and waited a quarter of a second each time: ' + state.waits);
  const busy = makePage({ queued: () => 5 }); await busy.api.waitForTextRecognition(() => true); assert.ok(busy.state.waits >= 6000 && busy.state.waits <= 6250, 'but not for ever: ' + busy.state.waits);
  const gone = makePage({ queued: () => 5 }); await gone.api.waitForTextRecognition(() => false); assert.equal(gone.state.waits, 0, 'and not at all once the book is gone');
});

test('a page that cannot be read does not end the search: it is noted and the next page is tried', async () => {
  const { api, state } = makePage({ broken: [2] }); const index = await api.computeComicIndex(7);
  assert.equal(index.contentsPage, 3); assert.deepEqual(numbers(state), [1, 3, 4, 5], 'page 2 could not be drawn'); assert.ok(state.warnings.some(line => /page 2/.test(line) && /could not be decoded/.test(line)), JSON.stringify(state.warnings));
  const unreadable = makePage({ contents: 0, broken: Array.from({ length: 15 }, (_, i) => i + 1) }); assert.deepEqual(await unreadable.api.computeComicIndex(7), { version: 1, contentsPage: null, failed: 15 }); assert.equal(unreadable.state.warnings.length, 15);
});

test('"no contents page" is kept with the book only when most of the pages could be read: with the recognizer out of order (or the pages undecodable) it is looked for again the next time; a contents page that was found is always kept', async () => {
  const down = makePage({ contents: 0, broken: Array.from({ length: 15 }, (_, i) => i + 1) }); await down.api.scanComicContents(7); assert.equal(down.state.cached.length, 0, 'nothing is kept after a reading that failed on all 15 pages'); assert.equal(down.button.hidden, true);
  const mostly = makePage({ contents: 0, broken: [1, 2, 3, 4, 5, 6, 7, 8] }); await mostly.api.scanComicContents(7); assert.equal(mostly.state.cached.length, 0, 'eight of fifteen failed: the reading is not to be trusted'); const half = makePage({ contents: 0, broken: [1, 2, 3, 4, 5, 6, 7] }); await half.api.scanComicContents(7); assert.equal(half.state.cached.length, 1, 'seven of fifteen failed: more than half were read');
  const some = makePage({ contents: 0, broken: [2, 9] }); await some.api.scanComicContents(7); assert.deepEqual(some.state.cached, [['comic-index:book1:100:5', { version: 1, contentsPage: null }]], 'two pages that cannot be drawn do not make the reading worthless');
  const found = makePage({ contents: 3, broken: [1, 2] }); await found.api.scanComicContents(7); assert.deepEqual(found.state.cached, [['comic-index:book1:100:5', { version: 1, contentsPage: 3 }]], 'what was found is kept whatever else failed'); assert.equal(found.button.hidden, false);
});
test('the persistence rules at their edges: a short comic whose pages all fail is not trusted, a contents page found among failures is kept, and a book that has no identity keeps nothing', async () => {
  const shortDown = makePage({ count: 4, contents: 0, broken: [1, 2, 3, 4] }); await shortDown.api.scanComicContents(7); assert.equal(shortDown.state.cached.length, 0, 'four of four pages failed: half of the pages the book has, not of fifteen');
  const shortFine = makePage({ count: 4, contents: 0, broken: [1] }); await shortFine.api.scanComicContents(7); assert.equal(shortFine.state.cached.length, 1, 'one of four failed: the rest were read');
  const late = makePage({ contents: 15, broken: [1, 2, 3, 4, 5, 6, 7, 8] }); await late.api.scanComicContents(7); assert.deepEqual(late.state.cached, [['comic-index:book1:100:5', { version: 1, contentsPage: 15 }]], 'found on the last page looked at, kept though eight pages before it failed'); assert.equal(late.button.title, 'Jump to Page 15');
  const nameless = makePage({ book: {} }); await nameless.api.scanComicContents(7); assert.equal(nameless.state.cached.length, 0, 'nothing to keep it under'); assert.equal(nameless.button.title, 'Jump to Page 3', 'but the page is still found and offered');
});

test('the button at the edges of the book: the first page and the last page are pages that can be offered', async () => {
  const first = makePage({ contents: 1 }); await first.api.scanComicContents(7); assert.equal(first.button.hidden, false); assert.equal(first.button.title, 'Jump to Page 1'); first.button.onclick(); assert.deepEqual(first.state.navigated, [1]);
  const last = makePage({ count: 3, contents: 3 }); await last.api.scanComicContents(7); assert.equal(last.button.hidden, false); assert.equal(last.button.title, 'Jump to Page 3', 'the contents page is the last page of a book of three');
});

test('artwork is no contents page: pages whose lettering has digits beside it are not taken for a list of page numbers, and the real contents page among them is the one that is found', async () => {
  const none = makePage({ contents: 0, story: ['art', 'art'] }); assert.deepEqual(await none.api.computeComicIndex(7), { version: 1, contentsPage: null, failed: 0 }); assert.equal(numbers(none.state).length, 15);
  await none.api.scanComicContents(7); assert.equal(none.button.hidden, true, 'no wrong button on a comic without a contents page'); assert.deepEqual(none.state.cached, [['comic-index:book1:100:5', { version: 1, contentsPage: null }]]);
  const among = makePage({ contents: 5, story: ['art', 'art'] }); assert.equal((await among.api.computeComicIndex(7)).contentsPage, 5, 'pages 3 and 4 are artwork: not the contents page though they are within two pages of it');
});

test('a long strip (a webtoon) is not drawn on a canvas of tens of megapixels: it is no contents page, and nothing is read from it', async () => {
  const { api, state } = makePage({ contents: 0, story: ['strip', 'strip'] }); const read = await api.recognizeComicPage(state.comicPages, 2);
  assert.deepEqual(read, { items: [], width: 800, height: 20000 }); assert.equal(state.recognized.length, 0, 'the recognizer was not asked'); assert.equal(state.closed, 1, 'the bitmap is let go');
  const index = await api.computeComicIndex(7); assert.deepEqual(index, { version: 1, contentsPage: null, failed: 0 }); assert.deepEqual(numbers(state), [1, 2], 'only the pages that are not strips were read');
  const tall = makePage({ story: ['p6', 'p10'] }); const page = await tall.api.recognizeComicPage(tall.state.comicPages, 4); assert.ok(page.items.length > 0, 'a page of an ordinary shape is read');
});

test('a recognizer that could not be started is not asked fifteen times: nothing is read, nothing is kept, no button', async () => {
  const { api, state, button } = makePage({ ocrFailed: true }); await api.scanComicContents(7);
  assert.equal(state.recognized.length, 0); assert.equal(state.cached.length, 0); assert.equal(button.hidden, true); assert.equal(state.warnings.length, 0);
});

test('the home button is made ready for the next book when a book is opened: a "Jump to Page 3" of a comic does not stay on the button of an e-book with a contents panel', async () => {
  const { api, button } = makePage(); await api.scanComicContents(7); assert.equal(button.title, 'Jump to Page 3'); assert.equal(typeof button.onclick, 'function');
  const opening = /\{const home=\$\('reader-return-toc'\);home\.hidden=true;home\.onclick=null;home\.title='Table of Contents';\}/.exec(reader); assert.ok(opening, 'the reset is part of opening a book');
  assert.ok(reader.indexOf(opening[0]) > reader.indexOf('async function openReader('), 'in openReader');
  new Function('$', opening[0].slice(1, -1))(() => button); assert.equal(button.hidden, true); assert.equal(button.onclick, null); assert.equal(button.title, 'Table of Contents');
});

test('the reader wires it in: a comic that is on the screen is searched in the background, errors only warned about; the PDF scan shares the reading and the run of pages; the kept PDF outcomes are made again', () => {
  assert.ok(block.includes('contentsPageScore({links:0,entries,maxNumber:total,headingRequired:true})'), 'a page read from a picture needs the heading'); assert.ok(block.includes('contentsPage:best?best.number:null'), 'the page that was found, not the earliest page that lists something');
  assert.ok(reader.includes("await showComicPages(book,records);void scanComicContents(generation).catch(error=>console.warn('The contents page of this comic could not be looked for:',error));"));
  assert.ok(reader.includes('return readTextOnCanvas(canvas,scale,height);') && reader.includes('async function readTextOnCanvas(canvas,scale,pageHeight){'), 'a PDF page and a comic page are read by the same code');
  assert.ok(reader.includes('const contentsRun=best=>contentsRunOf(scanned,best);') && !reader.includes('const listsEntries='), 'the PDF scan uses the shared run of pages');
  assert.ok(reader.includes('const PDF_INDEX_VERSION=11;'), 'a contents spread set in columns, stacked titles and back matter listed like sections (1.8.31); reading a scanned contents page by its column of numbers (and the lists of one level) changed what a PDF scan finds');
  assert.match(reader, /import \{[^}]*\bcontentsRunOf\b[^}]*\} from '\.\/chapters\.js';/);
});

test('the README says how the contents page of a comic is found', () => {
  assert.match(readme, /The contents page of a comic/); assert.match(readme, /Table of Contents\.\.\./); assert.match(readme, /Jump to Page 3/); assert.match(readme, /not turned into chapters/); assert.match(readme, /a comic's page must have the heading/); assert.match(readme, /Back to Table of Contents/); assert.match(readme, /Table des matieres/);
});
