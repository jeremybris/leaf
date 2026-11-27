// Run with: node --test
// Two looks at a book. The first look asks the fast sources (Open Library, Audible, Apple, Google ...), and what they say is written at once and marked partial; the later look asks every source, the shops too
// (Amazon, Goodreads, Kobo, Libro.fm: each answers a request every few seconds), and writes the whole record over the first. The fast sources are not held up by the shops, and the end is what one look at every
// source would have made.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const match = require('../src/main/metadata/match.cjs');
const { createMetadataMatcher } = require('../src/main/metadata/index.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const respond = (body, { status = 200, type = 'application/json' } = {}) => ({ ok: status < 400, status, headers: { get: name => (name.toLowerCase() === 'content-type' ? type : null) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body), arrayBuffer: async () => new Uint8Array(Buffer.from(String(body))).buffer });
test.afterEach(() => { http.setSpacing(null); http.setFetch(null); });

const amazonPage = (title, rating = '4.7', count = '89,774') => '<html>' + ('<div data-component-type="s-search-result" data-asin="0441013597"><h2><a><span>' + title + '</span></a></h2><div class="a-row a-size-base a-color-secondary"><span>by </span><a>Frank Herbert</a><span>, </span><span class="a-size-base a-color-secondary a-text-normal">Aug 2, 2005</span></div><span class="a-icon-alt">' + rating + ' out of 5 stars</span><span class="a-size-base s-underline-text">' + count + '</span><img class="s-image" src="https://m.media-amazon.com/images/I/81ym3QUd3KL._AC_UY218_.jpg"></div>').padEnd(4000, ' ') + '</html>';
// A world of stand-in sites. Titles that start with "Both" are known to Open Library and to Amazon, "Fast" to Open Library only, "Shop" to Amazon only; every other title to nobody.
function world({ settings = {}, count = 6, names, amazonDelay = 0, limits } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-looks-')), config = { covers: false, keys: {}, amazonDomain: 'com', disabled: ['apple', 'audible', 'goodreads', 'kobo', 'librofm'], ...settings }, requests = [];
  http.setFetch(async url => {
    const host = new URL(url).host, title = decodeURIComponent((/[?&](?:title|k)=([^&]+)/.exec(url) || [0, ''])[1]).replace(/\s+Frank Herbert$/, ''); requests.push({ host, title, url, search: /\/search\.json|\/s\?k=/.test(url) });
    if (host === 'openlibrary.org' && url.includes('/works/')) return respond({ description: 'The description from Open Library, a plain one of some length.', subjects: ['Fiction'] });
    if (host === 'openlibrary.org') return /^(Both|Fast)/.test(title) ? respond({ docs: [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965, publisher: ['Ace'], isbn: ['9780441013593'], number_of_pages_median: 412, subject: ['Fiction'] }] }) : respond({ docs: [] });
    if (host === 'www.amazon.com') { if (amazonDelay) await sleep(amazonDelay); return respond(/^(Both|Shop)/.test(title) ? amazonPage(title) : '<html>' + 'x'.repeat(3000) + '</html>', { type: 'text/html' }); }
    return respond({});
  });
  const books = (names || Array.from({ length: count }, (_, i) => 'Both Title ' + (i + 1))).map((title, i) => ({ id: 'b' + (i + 1), title, author: '', format: 'EPUB', genres: [] }));
  const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist() {}, logPath: () => path.join(dir, 'match.log'), settings: () => config, isOnline: () => true, findBook: id => books.find(book => book.id === id), limits });
  const log = () => (fs.existsSync(path.join(dir, 'match.log')) ? fs.readFileSync(path.join(dir, 'match.log'), 'utf8') : '');
  const wait = async () => { while (matcher.status().running) await sleep(5); };
  return { matcher, books, requests, log, wait, config, dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('the first look writes what the fast sources say at once, and the later look completes it with the shops\' ratings: the book is then whole, and no longer partial', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 150 }); const w = world({ count: 6 });
  w.matcher.run(w.books, { reason: 'test' }); let sawPartial = 0, sawBoth = 0;
  while (w.matcher.status().running) { sawPartial += w.books.filter(book => book.metadata?.partial === true && !book.metadata.rating).length; sawBoth += w.books.filter(book => book.metadata?.status === 'matched' && !book.metadata.partial && book.metadata.rating).length; await sleep(10); }
  assert.ok(sawPartial > 0, 'books were seen with their first look only (a description, no rating yet)');
  for (const book of w.books) { const meta = book.metadata; assert.equal(meta.status, 'matched'); assert.equal(meta.partial, undefined, 'the later look completed it'); assert.equal(meta.rating.sourceName, 'Amazon'); assert.equal(meta.rating.stars, 4.7); assert.ok(meta.ratings.length >= 1); assert.equal(meta.filled, undefined); assert.equal(book.author, 'Frank Herbert'); assert.equal(book.publisher, 'Ace'); assert.match(book.description, /Open Library/); }
  assert.equal(w.log().split('\n').filter(line => /FIRST LOOK/.test(line)).length, 6, 'one first look each'); assert.equal(w.log().split('\n').filter(line => /^[^ ]+ [^ ]+  MATCHED/.test(line)).length, 6);
  assert.equal(w.matcher.status().matched, 6); assert.deepEqual(w.matcher.status().later, { total: 6, done: 6 }); assert.equal(w.matcher.status().done, 6); w.done();
});
test('the first looks are over before the shops have answered for the books, which wait for them in a queue of their own', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 200 }); const w = world({ count: 8 });
  w.matcher.run(w.books, { reason: 'test' }); let atFirstLooksOver = null;
  while (w.matcher.status().running) { const status = w.matcher.status(); if (!atFirstLooksOver && status.done >= status.total) atFirstLooksOver = { partial: w.books.filter(book => book.metadata?.partial === true).length, laterDone: status.later.done, amazon: w.requests.filter(request => request.host === 'www.amazon.com').length }; await sleep(5); }
  assert.ok(atFirstLooksOver, 'seen'); assert.ok(atFirstLooksOver.partial >= 4, 'most books had only their first look when the first looks were over: ' + JSON.stringify(atFirstLooksOver)); assert.ok(atFirstLooksOver.laterDone < 8);
  assert.equal(w.books.filter(book => book.metadata.status === 'matched' && !book.metadata.partial).length, 8); w.done();
});
test('a book that the fast sources do not know has no first look: the later look, which asks the shops too, decides, and a book nobody knows is not found', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Shop One', 'Nobody Knows This', 'Fast Two', 'Both Three'] });
  w.matcher.run(w.books, { reason: 'test' }); await w.wait();
  assert.deepEqual(w.books.map(book => book.metadata.status), ['matched', 'none', 'matched', 'matched']); assert.equal(w.books[0].metadata.source, 'amazon'); assert.equal(w.books[0].metadata.partial, undefined);
  const first = w.log().split('\n').filter(line => /FIRST LOOK/.test(line)); assert.equal(first.length, 2, first.join('|')); assert.ok(!first.some(line => /Shop One/.test(line)) && first.some(line => /Fast Two/.test(line)) && first.some(line => /Both Three/.test(line)));
  assert.match(w.log(), /NOT FOUND  "Nobody Knows This"/); assert.equal(w.matcher.needsMatch(w.books[1]), true, 'tried again at the next search'); assert.equal(w.matcher.needsMatch(w.books[0]), false); w.done();
});
test('a person who wants the shops asked only about the books nothing else knows is not made to wait for them for a book that is known', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Shop One', 'Fast Two', 'Both Three', 'Fast Four'], settings: { allShops: false } });
  w.matcher.run(w.books, { reason: 'test' }); await w.wait();
  assert.deepEqual(w.books.map(book => book.metadata.status), ['matched', 'matched', 'matched', 'matched']); assert.ok(w.books.every(book => book.metadata.partial === undefined), 'none left partial');
  assert.deepEqual(w.requests.filter(request => request.host === 'www.amazon.com' && request.search).map(request => request.title), ['Shop One'], 'the shop was asked about the one book that the fast sources did not know'); assert.equal(w.books[2].metadata.rating, null, 'and gave no rating to the others');
  assert.equal(w.matcher.status().matched, 4); w.done();
});
test('a search that ends early leaves the first looks partial, and the next search makes the later look only: the fast sources are not asked for the first look again', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 300 }); const w = world({ count: 6, limits: { min: 2, max: 8, backlogMs: 100 } });
  w.matcher.run(w.books, { reason: 'test' }); while (w.matcher.status().done < 6) await sleep(5); w.matcher.stop(); await w.wait();
  const partial = w.books.filter(book => book.metadata?.partial === true); assert.ok(partial.length >= 3, 'first looks stand: ' + partial.length); assert.ok(partial.every(book => w.matcher.needsMatch(book)), 'and they are looked up again');
  const firstLooks = w.log().split('\n').filter(line => /FIRST LOOK/.test(line)).length, openLibrary = w.requests.filter(request => request.host === 'openlibrary.org').length;
  w.requests.length = 0; w.matcher.run(w.books, { reason: 'test' }); await w.wait();
  assert.ok(w.books.every(book => book.metadata.status === 'matched' && book.metadata.partial === undefined && book.metadata.rating?.sourceName === 'Amazon'), 'all whole now');
  assert.equal(w.log().split('\n').filter(line => /FIRST LOOK/.test(line)).length, firstLooks, 'no first look again: ' + firstLooks); w.done();
});
test('what the person typed is never replaced, by either look; what the first look filled in is replaced by the later look\'s, unless the person changed it meanwhile', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 0 }); const { matcher } = w;
  const first = { matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'T', authors: ['A'], publisher: 'First Press', releaseDate: '1965', pageCount: 100, isbn: '9780441013593', description: 'first description', genres: ['One'], rating: null, ratings: [], sources: [], covers: [] };
  const later = { ...first, publisher: 'Later Press', releaseDate: '1965-08-01', description: 'the later and longer description', genres: ['Two', 'Three'], isbn: '9780000000002', rating: { source: 'amazon', sourceName: 'Amazon', stars: 4.5 }, ratings: [{ source: 'amazon', stars: 4.5 }] };
  const plain = { id: 'p', title: 'T', filename: 'T.epub', author: '', publisher: '', releaseDate: '', description: '', isbn: '', genres: [], format: 'TXT' };
  const typed = { id: 't', title: 'T', filename: 'T.epub', author: 'Mine', authorEdited: true, publisher: 'My Press', releaseDate: '2001', description: 'my own words', isbn: '1234567890', isbnEdited: true, genres: ['Mine'], genresEdited: true, format: 'TXT' };
  const changed = { id: 'c', title: 'T', filename: 'T.epub', author: '', publisher: '', releaseDate: '', description: '', isbn: '', genres: [], format: 'TXT' };
  for (const book of [plain, typed, changed]) await matcher.apply(book, first, { partial: true });
  assert.equal(plain.publisher, 'First Press'); assert.deepEqual(plain.metadata.filled.sort(), ['description', 'isbn', 'publisher', 'releaseDate']); assert.equal(plain.metadata.partial, true); assert.deepEqual(typed.metadata.filled, undefined, 'nothing of the first look is the book\'s own'); assert.equal(typed.publisher, 'My Press');
  changed.publisher = 'Typed Press'; changed.description = 'typed after the first look';
  for (const book of [plain, typed, changed]) await matcher.apply(book, later);
  assert.equal(plain.publisher, 'Later Press'); assert.equal(plain.releaseDate, '1965-08-01'); assert.equal(plain.description, 'the later and longer description'); assert.equal(plain.isbn, '9780000000002'); assert.deepEqual(plain.genres, ['Two', 'Three']); assert.equal(plain.metadata.partial, undefined); assert.equal(plain.metadata.filled, undefined); assert.equal(plain.metadata.rating.stars, 4.5);
  assert.deepEqual([typed.author, typed.publisher, typed.releaseDate, typed.description, typed.isbn, typed.genres], ['Mine', 'My Press', '2001', 'my own words', '1234567890', ['Mine']], 'nothing typed was touched');
  assert.equal(changed.publisher, 'Typed Press', 'changed by the person after the first look'); assert.equal(changed.description, 'typed after the first look'); assert.equal(changed.releaseDate, '1965-08-01', 'what was not changed is completed'); assert.equal(changed.isbn, '9780000000002');
  const own = { id: 'o', title: 'T', filename: 'T.epub', author: '', publisher: 'Ace', releaseDate: '', description: '', isbn: '', genres: [], format: 'TXT' }; await matcher.apply(own, { ...first, publisher: 'Ace' }, { partial: true }); await matcher.apply(own, { ...later, publisher: 'Ace Books' });
  assert.equal(own.publisher, 'Ace', 'a publisher the file had is not the first look\'s, though the catalogue said the same'); w.done();
});
test('the cover chosen after the first look stands for the later look (the page count it was judged by is the same); another page count settles it again', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 0 });
  const result = pages => ({ matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'T', authors: [], publisher: '', releaseDate: '', pageCount: pages, isbn: '', description: '', genres: [], rating: null, ratings: [], sources: [], covers: [{ url: 'https://example.test/c.jpg', source: 'Open Library' }] });
  const book = { id: 'k', title: 'T', filename: 'T.pdf', author: '', genres: [], format: 'PDF', pageCount: 100, firstPage: { words: 3, hasTitle: true, textSource: 'layer' } };
  await w.matcher.apply(book, result(99), { partial: true, wait: true }); assert.equal(book.metadata.coverDecision.choice, 'local'); const decidedAt = book.metadata.coverDecision.at; const covers = () => w.log().split('\n').filter(line => /COVER /.test(line)).length; assert.equal(covers(), 1);
  await sleep(5); await w.matcher.apply(book, result(99), { wait: true }); assert.equal(book.metadata.coverDecision.at, decidedAt, 'the same decision'); assert.equal(covers(), 1, 'not made again'); assert.equal(book.metadata.partial, undefined);
  const other = { id: 'l', title: 'T', filename: 'T.pdf', author: '', genres: [], format: 'PDF', pageCount: 100, firstPage: { words: 3, hasTitle: true, textSource: 'layer' } };
  await w.matcher.apply(other, result(99), { partial: true, wait: true }); await w.matcher.apply(other, result(120), { wait: true }); assert.equal(covers(), 3, 'a different page count: settled again'); w.done();
});
test('a book whose first look was made and whose slow sources are all left out finishes with one look: nothing is waited for', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 4, limits: { min: 1, max: 1, backlogMs: 5000 } });
  for (let i = 0; i < 3; i++) w.matcher.breaker.failure('amazon', 'x');   // (a search starts with every source in; the sources that are left out are only so by what happens in the search)
  w.matcher.run(w.books, { reason: 'test' }); await w.wait();
  assert.ok(w.requests.filter(request => request.host === 'www.amazon.com').length >= 1, 'a new search asks every source again: the shop is tried by the books');
  assert.equal(w.books.filter(book => book.metadata.status === 'matched').length, 4); w.done();
});
test('one look is what a book asked for by hand gets, at every source, and what it gets is whole', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 1 });
  await w.matcher.matchOne(w.books[0], { force: true });
  assert.equal(w.books[0].metadata.status, 'matched'); assert.equal(w.books[0].metadata.partial, undefined); assert.equal(w.books[0].metadata.rating.sourceName, 'Amazon'); assert.equal(w.log().includes('FIRST LOOK'), false); w.done();
});
test('the later look gives the result that one look at every source would give', async () => {
  const names = ['Both Alpha', 'Shop Beta', 'Fast Gamma', 'Both Delta', 'Nobody Epsilon', 'Both Zeta'];
  http.setSpacing({ '*': 5 }); const lanes = world({ names }); lanes.matcher.run(lanes.books, { reason: 'test' }); await lanes.wait();
  http.setSpacing({ '*': 5 }); const single = world({ names }); for (const book of single.books) await single.matcher.matchOne(book, { force: true });
  const strip = metadata => { const copy = JSON.parse(JSON.stringify(metadata || {})); for (const key of ['checkedAt', 'partial', 'filled', 'coverDecision']) delete copy[key]; return copy; };
  for (let i = 0; i < names.length; i++) {
    assert.deepEqual(strip(lanes.books[i].metadata), strip(single.books[i].metadata), names[i]);
    for (const field of ['author', 'publisher', 'releaseDate', 'description', 'isbn', 'genres']) assert.deepEqual(lanes.books[i][field], single.books[i][field], names[i] + ' ' + field);
  }
  lanes.done(); single.done();
});
test('wired: the settings carry the choice about the shops, the window tells the later look, and the README names both looks', () => {
  const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');
  assert.ok(main.includes("allShops: true") && main.includes("allShops: typeof given.allShops === 'boolean' ? given.allShops : base.allShops"));
  assert.ok(src.includes("allShops:$('metadata-all-shops').checked") && html.includes('id="metadata-all-shops"'));
  assert.ok(src.includes('Adding ratings and details from the shops'), 'the status bar says what the later look is');
  assert.ok(readme.includes('first look') && readme.includes('later look'));
});
