// Run with: node --test
// The matcher behind "Search for Metadata": nothing without a connection, blanks filled and typed values kept, a book
// no catalogue knows marked as checked and asked about again at the next search, and the cover settled apart from
// the match — the first page kept when it is cover art, the catalogue's art used when it is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const { createMetadataMatcher, WORD_LIMIT } = require('../src/main/metadata/index.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-meta-'));
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 1)]);
const respond = (body, type = 'application/json', status = 200) => ({ ok: status < 400, status, headers: { get: name => name.toLowerCase() === 'content-type' ? type : null }, text: async () => typeof body === 'string' ? body : JSON.stringify(body), json: async () => body, arrayBuffer: async () => Buffer.isBuffer(body) ? body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) : new ArrayBuffer(0) });
let connected = true, coverDownloads = 0;
const volume = { id: 'g1', volumeInfo: { title: 'Dune', authors: ['Frank Herbert'], publisher: 'Ace', publishedDate: '1965-08-01', description: 'A desert planet and a boy named Paul, in a story long enough to be a proper description of the book and its many characters and events.', pageCount: 412, categories: ['Fiction / Science Fiction'], imageLinks: { thumbnail: 'https://books.google.com/dune.jpg' }, industryIdentifiers: [{ type: 'ISBN_13', identifier: '9780441013593' }], averageRating: 4.5, ratingsCount: 320 } };
http.setFetch(async url => {
  if (!connected) throw new Error('getaddrinfo ENOTFOUND');
  if (url.includes('googleapis.com/books') && url.includes('isbn:9780000000000')) return respond({ totalItems: 0 });
  if (url.includes('googleapis.com/books')) return respond(url.includes('Nowhere') ? { items: [] } : { items: [volume] });
  if (url.includes('dune.jpg')) { coverDownloads++; return respond(jpeg, 'image/jpeg'); }
  return respond({ docs: [], results: [], products: [] });
});
let persisted = 0; const books = []; const settings = { covers: true, keys: { google: 'test-key' }, amazonDomain: 'com', disabled: ['openlibrary', 'apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] };
const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist: () => { persisted++; }, logPath: () => path.join(dir, 'match.log'), settings: () => settings, isOnline: () => connected, findBook: id => books.find(book => book.id === id) });
const wait = async () => { while (matcher.status().running || matcher.status().covers) await new Promise(resolve => setTimeout(resolve, 20)); };
const log = () => fs.readFileSync(path.join(dir, 'match.log'), 'utf8');

test('a book is matched when asked: blanks filled, typed values kept, the log says so; the cover waits for the first page', async () => {
  const dune = { id: 'a', title: 'Dune', author: '', format: 'EPUB', pageCount: 410, genres: [], description: '', publisher: '', releaseDate: '', isbn: '', coverGenerated: true };
  const edited = { id: 'b', title: 'Dune', author: 'My Own Author', authorEdited: true, format: 'EPUB', genres: ['My Genre'], genresEdited: true, description: 'My summary', customCover: true };
  books.push(dune, edited);
  const started = matcher.run(books, { reason: 'test' }); assert.equal(started.added, 2); await wait();
  assert.equal(dune.metadata.status, 'matched'); assert.equal(dune.metadata.source, 'google'); assert.equal(dune.author, 'Frank Herbert'); assert.equal(dune.publisher, 'Ace'); assert.equal(dune.releaseDate, '1965-08-01'); assert.deepEqual(dune.genres, ['Science Fiction']); assert.equal(dune.isbn, '9780441013593');
  assert.ok(dune.description.startsWith('A desert planet')); assert.equal(dune.metadata.rating.stars, 4.5); assert.equal(dune.metadata.pageCount, 412);
  assert.equal(dune.metadata.coverDecision.choice, 'pending', 'the first page has not been looked at: the cover is not decided'); assert.equal(dune.metadataCover, undefined); assert.equal(coverDownloads, 0, 'nothing is downloaded before the decision');
  assert.deepEqual(dune.metadata.covers, [{ url: 'https://books.google.com/dune.jpg', source: 'Google Books' }], 'the catalogue cover is remembered for the decision');
  assert.equal(edited.author, 'My Own Author'); assert.deepEqual(edited.genres, ['My Genre']); assert.equal(edited.description, 'My summary'); assert.equal(edited.metadata.status, 'none', 'an author typed by the person that the catalogue contradicts is no match');
  assert.ok(persisted >= 1); assert.match(log(), /MATCHED  "Dune" → Google Books/);
  assert.equal(matcher.needsMatch(dune), false, 'a matched book is not asked about again');
});
test('the first page is kept when it is cover art: the title on it, or one more page than the catalogue counts', async () => {
  const dune = books[0];
  dune.firstPage = { words: 4, hasTitle: true, declared: false, textSource: 'layer' };
  const decision = await matcher.settleCover(dune); await wait();
  assert.equal(decision.choice, 'local'); assert.match(decision.reason, /title is on the first page/); assert.equal(coverDownloads, 0); assert.equal(dune.metadataCover, undefined); assert.match(log(), /COVER    "Dune" — first page kept: the title is on the first page/);
  const pdf = { id: 'p', title: 'Dune', author: '', format: 'PDF', pageCount: 413, coverGenerated: true, firstPage: { words: 0, hasTitle: false, textSource: 'none' } };
  books.push(pdf); matcher.run([pdf], { reason: 'test' }); await wait();
  assert.equal(pdf.metadata.coverDecision.choice, 'local'); assert.match(pdf.metadata.coverDecision.reason, /one page more than the catalogue counts \(413 against 412\)/); assert.equal(coverDownloads, 0);
  const epub = { id: 'q', title: 'Dune', author: '', format: 'EPUB', pageCount: 413, coverGenerated: true, firstPage: { words: 0, hasTitle: false, textSource: 'none', declared: true } };
  books.push(epub); matcher.run([epub], { reason: 'test' }); await wait();
  assert.equal(epub.metadata.coverDecision.choice, 'local', 'an EPUB page count is not a count of pages, but a declared cover is a cover'); assert.match(epub.metadata.coverDecision.reason, /names it as its cover/);
});
test('the catalogue cover is used when the first page is not cover art: too many words, or no title on it', async () => {
  const text = { id: 'r', title: 'Dune', author: '', format: 'PDF', pageCount: 412, coverGenerated: true, firstPage: { words: WORD_LIMIT + 1, hasTitle: true, textSource: 'layer' } };
  books.push(text); matcher.run([text], { reason: 'test' }); await wait();
  assert.equal(text.metadata.coverDecision.choice, 'online'); assert.match(text.metadata.coverDecision.reason, /21 words on the first page/); assert.equal(text.metadataCover, true); assert.equal(text.coverGenerated, true); assert.ok(fs.existsSync(path.join(dir, 'r.jpg'))); assert.equal(text.metadata.coverSource, 'Google Books'); assert.equal(coverDownloads, 1);
  assert.match(log(), /COVER    "Dune" — cover art from Google Books: 21 words on the first page/);
  const untitled = { id: 's', title: 'Dune', author: '', format: 'PDF', pageCount: 412, coverGenerated: true, firstPage: { words: 5, hasTitle: false, textSource: 'ocr' } };
  books.push(untitled); matcher.run([untitled], { reason: 'test' }); await wait();
  assert.equal(untitled.metadata.coverDecision.choice, 'online'); assert.match(untitled.metadata.coverDecision.reason, /title is not on the first page/);
  const blank = { id: 't', title: 'Dune', author: '', format: 'PDF', pageCount: 412, coverGenerated: true, firstPage: { words: 0, hasTitle: false, textSource: 'none' } };
  books.push(blank); matcher.run([blank], { reason: 'test' }); await wait();
  assert.equal(blank.metadata.coverDecision.choice, 'online'); assert.match(blank.metadata.coverDecision.reason, /no text could be read/);
  // A later look that finds the title puts the first page back: the catalogue's picture goes and the cover scan makes the page's again.
  untitled.firstPage = { words: 5, hasTitle: true, textSource: 'ocr' };
  await matcher.settleCover(untitled); await wait();
  assert.equal(untitled.metadata.coverDecision.choice, 'local'); assert.equal(untitled.metadataCover, false); assert.equal(untitled.coverGenerated, false); assert.ok(!fs.existsSync(path.join(dir, 's.jpg')));
});
test('a format Leaf makes no cover from takes the catalogue cover; a chosen picture and the setting are respected; no cover online keeps the first page', async () => {
  const mobi = { id: 'u', title: 'Dune', author: '', format: 'MOBI' };
  books.push(mobi); matcher.run([mobi], { reason: 'test' }); await wait();
  assert.equal(mobi.metadata.coverDecision.choice, 'online'); assert.match(mobi.metadata.coverDecision.reason, /no cover from MOBI files/); assert.equal(mobi.metadataCover, true);
  const chosen = { id: 'v', title: 'Dune', author: '', format: 'PDF', customCover: true, firstPage: { words: 100, hasTitle: false, textSource: 'layer' } };
  books.push(chosen); matcher.run([chosen], { reason: 'test' }); await wait();
  assert.equal(chosen.metadata.status, 'matched'); assert.equal(chosen.metadata.coverDecision, null, 'a picture the person chose is left alone'); assert.equal(chosen.metadataCover, undefined);
  settings.covers = false;
  const off = { id: 'w', title: 'Dune', author: '', format: 'PDF', coverGenerated: true, firstPage: { words: 100, hasTitle: false, textSource: 'layer' } };
  books.push(off); matcher.run([off], { reason: 'test' }); await wait();
  assert.equal(off.metadata.coverDecision.choice, 'local'); assert.match(off.metadata.coverDecision.reason, /turned off in Settings/); assert.equal(off.metadataCover, undefined);
  settings.covers = true;
  const before = coverDownloads; http.setFetch(async url => { if (url.includes('googleapis.com/books')) return respond({ items: [{ ...volume, volumeInfo: { ...volume.volumeInfo, imageLinks: undefined } }] }); throw new Error('no such host'); });
  const none = { id: 'x', title: 'Dune', author: '', format: 'PDF', coverGenerated: true, firstPage: { words: 100, hasTitle: false, textSource: 'layer' } };
  books.push(none); matcher.run([none], { reason: 'test' }); await wait();
  assert.equal(none.metadata.coverDecision.choice, 'local'); assert.match(none.metadata.coverDecision.reason, /no cover was found online/); assert.equal(none.coverGenerated, true); assert.equal(coverDownloads, before);
  assert.match(log(), /COVER    "Dune" — first page kept, no cover found online/);
});
test('a book no catalogue knows is marked, and asked about again at the next search', async () => {
  http.setFetch(async url => { if (!connected) throw new Error('getaddrinfo ENOTFOUND'); if (url.includes('isbn:9780000000000')) return respond({ totalItems: 0 }); if (url.includes('googleapis.com/books')) return respond(url.includes('Nowhere') ? { items: [] } : { items: [volume] }); if (url.includes('dune.jpg')) return respond(jpeg, 'image/jpeg'); return respond({ docs: [], results: [], products: [] }); });
  const nowhere = { id: 'c', title: 'Nowhere Book', author: 'Nobody', format: 'PDF' };
  books.push(nowhere); matcher.run([nowhere], { reason: 'test' }); await wait();
  assert.equal(nowhere.metadata.status, 'none'); assert.equal(matcher.needsMatch(nowhere), true, 'pressing the button again asks about it again');
  assert.match(log(), /NOT FOUND  "Nowhere Book"/);
});
test('without a connection nothing is looked up and the books are tried again at the next search', async () => {
  connected = false;
  const fresh = { id: 'd', title: 'Dune', author: '', format: 'EPUB' };
  books.push(fresh); matcher.run([fresh], { reason: 'test' }); await wait();
  assert.equal(fresh.metadata.status, 'offline'); assert.equal(fresh.author, ''); assert.equal(matcher.status().offline, true); assert.equal(matcher.needsMatch(fresh), true);
  connected = true;
  matcher.run([fresh], { reason: 'test' }); await wait();
  assert.equal(fresh.metadata.status, 'matched');
});

test('a source that does not answer is noted once per search in the log, with the reason Google gave when its key is refused (and the key is not in it)', async () => {
  connected = true;
  const DISABLED = { error: { code: 403, message: 'Books API has not been used in project 123456789012 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }], status: 'PERMISSION_DENIED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'SERVICE_DISABLED', domain: 'googleapis.com', metadata: { containerInfo: '123456789012' } }] } };
  http.setFetch(async url => (url.includes('isbn:9780000000000') ? respond({ totalItems: 0 }) : url.includes('googleapis.com/books') ? respond(DISABLED, 'application/json', 403) : respond({ docs: [], results: [], products: [] })));
  const one = { id: 'n1', title: 'Refused One', author: '', format: 'EPUB', genres: [] }, two = { id: 'n2', title: 'Refused Two', author: '', format: 'EPUB', genres: [] };
  books.push(one, two); const before = log().length; matcher.run([one, two], { reason: 'test' }); await wait();
  const added = log().slice(before), notes = added.split('\n').filter(line => /NOTE     a source did not answer/.test(line));
  assert.equal(notes.length, 1, 'once for the two books, and for the second round of each'); assert.match(notes[0], /Google Books refused the look-up \(HTTP 403\): the Books API is switched off for the key's project\./); assert.ok(!added.includes('test-key'), 'the key is not in the log');
  assert.match(added, /NO ANSWER  "Refused One"/);
  const three = { id: 'n3', title: 'Refused Three', author: '', format: 'EPUB', genres: [] }; books.push(three); const mark = log().length; matcher.run([three], { reason: 'test' }); await wait();
  assert.equal(log().slice(mark).split('\n').filter(line => /NOTE     a source did not answer/.test(line)).length, 1, 'the next search tells it again: it is once per search, not once for ever');
});
