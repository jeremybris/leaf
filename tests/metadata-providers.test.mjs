// Run with: node --test
// The providers read the catalogues' answers (JSON and pages) into candidates; a fake fetch supplies the answers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const providers = require('../src/main/metadata/providers.cjs');
const covers = require('../src/main/metadata/covers.cjs');

const answers = new Map();
const respond = (body, type = 'application/json', status = 200) => ({ ok: status < 400, status, headers: { get: name => name.toLowerCase() === 'content-type' ? type : null }, text: async () => typeof body === 'string' ? body : JSON.stringify(body), json: async () => typeof body === 'string' ? JSON.parse(body) : body, arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(String(body))).buffer.slice(0) });
const requests = [];
http.setFetch(async (url, options) => { requests.push({ url, options }); for (const [pattern, body] of answers) if (url.includes(pattern)) return typeof body === 'function' ? body(url, options) : respond(body); return respond('not found', 'text/plain', 404); });
const ctx = { title: 'Dune', author: 'Frank Herbert', authors: ['Frank Herbert'], isbn: '', kind: 'book', keys: {}, amazonDomain: 'com' };

test('Google Books volumes become candidates with ISBN, pages, cover and rating', async () => {
  answers.set('googleapis.com/books', { items: [{ id: 'g1', volumeInfo: { title: 'Dune', subtitle: 'Book One', authors: ['Frank Herbert'], publisher: 'Ace', publishedDate: '1965-08-01', description: '<p>Paul Atreides &amp; the desert planet.</p>', pageCount: 412, categories: ['Fiction / Science Fiction'], imageLinks: { thumbnail: 'http://books.google.com/books/content?id=g1&zoom=1&edge=curl' }, industryIdentifiers: [{ type: 'ISBN_10', identifier: '0441013597' }, { type: 'ISBN_13', identifier: '9780441013593' }], averageRating: 4.5, ratingsCount: 320, infoLink: 'https://books.google.com/books?id=g1', language: 'en' } }] });
  const [found] = await providers.googleBooks.search(ctx);
  assert.equal(found.source, 'google'); assert.equal(found.title, 'Dune'); assert.equal(found.subtitle, 'Book One'); assert.equal(found.isbn, '9780441013593'); assert.equal(found.pageCount, 412);
  assert.equal(found.description, 'Paul Atreides & the desert planet.'); assert.deepEqual(found.genres, ['Science Fiction']); assert.equal(found.coverUrl, 'https://books.google.com/books/content?id=g1&zoom=1'); assert.deepEqual(found.rating, { stars: 4.5, count: 320, url: 'https://books.google.com/books?id=g1' });
});
test('Open Library search docs become candidates and the work supplies the description', async () => {
  answers.set('openlibrary.org/search.json', { docs: [{ key: '/works/OL1W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, publisher: ['Chilton'], isbn: ['0441013597', '9780441013593'], number_of_pages_median: 412, subject: ['Science fiction', 'Fiction'], cover_i: 123, ratings_average: 4.2, ratings_count: 50 }] });
  answers.set('/works/OL1W.json', { description: { value: 'A desert planet.' }, subjects: ['Politics'] });
  const [found] = await providers.openLibrary.search(ctx);
  assert.equal(found.isbn, '9780441013593'); assert.equal(found.coverUrl, 'https://covers.openlibrary.org/b/id/123-L.jpg'); assert.equal(found.releaseDate, '1965'); assert.equal(found.rating.stars, 4.2);
  const detail = await found.detail(); assert.equal(detail.description, 'A desert planet.'); assert.deepEqual(detail.genres, ['Politics']);
});
test('Apple Books artwork is asked for at full size; Audible records carry their ASIN and rating', async () => {
  answers.set('itunes.apple.com/search', url => respond(url.includes('media=ebook') ? { results: [{ trackId: 7, trackName: 'Dune', artistName: 'Frank Herbert', description: 'Desc', genres: ['Sci-Fi & Fantasy'], releaseDate: '1965-08-01T00:00:00Z', artworkUrl100: 'https://is1.mzstatic.com/image/thumb/x/100x100bb.jpg', averageUserRating: 4.6, userRatingCount: 900, trackViewUrl: 'https://books.apple.com/us/book/dune/id7' }] } : { results: [] }));
  const [apple] = await providers.appleBooks.search(ctx);
  assert.equal(apple.coverUrl, 'https://is1.mzstatic.com/image/thumb/x/1200x1200bb.jpg'); assert.equal(apple.releaseDate, '1965-08-01'); assert.equal(apple.rating.count, 900);
  answers.set('api.audible.com', { products: [{ asin: 'B002V1A0', title: 'Dune', authors: [{ name: 'Frank Herbert' }], publisher_name: 'Macmillan Audio', release_date: '2007-12-31', publisher_summary: '<p>Summary</p>', product_images: { 500: 'https://m.media-amazon.com/images/I/x.jpg' }, rating: { overall_distribution: { display_average_rating: '4.7', num_ratings: 12000 } }, category_ladders: [{ ladder: [{ name: 'Science Fiction & Fantasy' }, { name: 'Science Fiction' }] }] }] });
  answers.set('api.audnex.us/books/B002V1A0', { summary: 'Longer summary from Audnexus', genres: [{ name: 'Science Fiction', type: 'genre' }, { name: 'Space Opera', type: 'tag' }], publisherName: 'Macmillan Audio' });
  const [audible] = await providers.audible.search(ctx);
  assert.equal(audible.id, 'B002V1A0'); assert.equal(audible.kind, 'audiobook'); assert.equal(audible.rating.stars, 4.7); assert.deepEqual(audible.genres, ['Science Fiction & Fantasy', 'Science Fiction']);
  const detail = await audible.detail(); assert.equal(detail.description, 'Longer summary from Audnexus'); assert.deepEqual(detail.genres, ['Science Fiction']);
});
test('Goodreads search rows give title, author, rating and cover; the book page gives genres and pages', async () => {
  const row = '<tr itemtype="http://schema.org/Book"><td><img class="bookCover" src="https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1555447414l/44767458._SY75_.jpg"></td><td><a class="bookTitle" href="/book/show/44767458-dune?from_search=true"><span itemprop="name" role="heading">Dune</span></a><div><a class="authorName" href="/author/show/58"><span itemprop="name">Frank Herbert</span></a></div><span class="minirating">4.26 avg rating &mdash; 1,312,345 ratings</span><span class="greyText">published 1965</span></td></tr>';
  answers.set('goodreads.com/search', '<html><table>' + row + '</table></html>');
  answers.set('goodreads.com/book/show/44767458-dune', '<html><script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps: { apolloState: { 'Book:1': { __typename: 'Book', description: 'Set on the desert planet Arrakis.', bookGenres: [{ genre: { name: 'Science Fiction' } }, { genre: { name: 'Classics' } }], details: { publisher: 'Ace', numPages: 412, publicationTime: -138672000000, isbn13: '9780441013593' }, imageUrl: 'https://i.gr-assets.com/x.jpg' } } } } }) + '</script></html>');
  const [found] = await providers.goodreads.search(ctx);
  assert.equal(found.title, 'Dune'); assert.deepEqual(found.authors, ['Frank Herbert']); assert.equal(found.rating.stars, 4.26); assert.equal(found.rating.count, 1312345); assert.equal(found.url, 'https://www.goodreads.com/book/show/44767458-dune'); assert.equal(found.releaseDate, '1965');
  assert.equal(found.coverUrl, 'https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1555447414l/44767458.jpg');
  const detail = await found.detail(); assert.equal(detail.publisher, 'Ace'); assert.equal(detail.pageCount, 412); assert.deepEqual(detail.genres, ['Science Fiction', 'Classics']); assert.equal(detail.isbn, '9780441013593'); assert.equal(detail.releaseDate, '1965-08-10');
});
test('Amazon search results give stars and rating counts; a robot check is an error the matcher can count', async () => {
  const result = '<div data-component-type="s-search-result" data-asin="0441013597"><h2><a><span>Dune</span></a></h2><div class="a-row a-size-base a-color-secondary"><span>by </span><a>Frank Herbert</a><span>, </span><span class="a-size-base a-color-secondary a-text-normal">Aug 2, 2005</span></div><span class="a-icon-alt">4.7 out of 5 stars</span><span class="a-size-base s-underline-text">89,774</span><img class="s-image" src="https://m.media-amazon.com/images/I/81ym3QUd3KL._AC_UY218_.jpg"></div>';
  answers.set('amazon.com/s?k=', '<html>' + result.padEnd(3000, ' ') + '</html>');
  const [found] = await providers.amazon.search(ctx);
  assert.equal(found.id, '0441013597'); assert.equal(found.title, 'Dune'); assert.deepEqual(found.authors, ['Frank Herbert']); assert.equal(found.rating.stars, 4.7); assert.equal(found.rating.count, 89774); assert.equal(found.coverUrl, 'https://m.media-amazon.com/images/I/81ym3QUd3KL.jpg'); assert.equal(found.releaseDate, '2005');
  answers.set('amazon.com/s?k=', '<html><title>Robot Check</title>Enter the characters you see below</html>'.padEnd(3000, ' '));
  await assert.rejects(providers.amazon.search(ctx), error => error.blocked === true && /robot check/.test(error.message));
});
test('ComicVine needs a key and reads the issue of a volume', async () => {
  assert.deepEqual(await providers.comicVine.search({ ...ctx, title: 'Batman 003 (2016)', kind: 'comic' }), []);
  answers.set('comicvine.gamespot.com/api/search', { results: [{ id: 91, name: 'Batman', start_year: '2016', publisher: { name: 'DC Comics' }, image: { original_url: 'https://cv/v.jpg' }, description: '<p>Rebirth</p>', site_detail_url: 'https://comicvine.gamespot.com/batman/4050-91/' }] });
  answers.set('comicvine.gamespot.com/api/issues', { results: [{ id: 5, name: 'I Am Gotham, Part Three', issue_number: '3', cover_date: '2016-09-01', description: '<p>Gotham and Gotham Girl.</p>', image: { original_url: 'https://cv/i3.jpg' }, site_detail_url: 'https://comicvine.gamespot.com/batman-3/4000-5/' }] });
  const [found] = await providers.comicVine.search({ ...ctx, title: 'Batman 003 (2016)', kind: 'comic', keys: { comicvine: 'k' } });
  assert.equal(found.title, 'Batman 3'); assert.equal(found.subtitle, 'I Am Gotham, Part Three'); assert.equal(found.publisher, 'DC Comics'); assert.equal(found.releaseDate, '2016-09-01'); assert.equal(found.coverUrl, 'https://cv/i3.jpg'); assert.equal(found.description, 'Gotham and Gotham Girl.');
});
test('the providers that apply to a book follow its kind, the keys entered and its language', () => {
  const ids = (ctx) => providers.providersFor(ctx).map(provider => provider.id);
  assert.ok(!ids({ ...ctx }).includes('google'), 'Google answers nothing without a key: it is left out'); assert.ok(ids({ ...ctx, keys: { google: 'k' } }).includes('google') && !ids({ ...ctx }).includes('comicvine') && !ids({ ...ctx }).includes('hardcover'));
  assert.ok(ids({ ...ctx, kind: 'comic', keys: { comicvine: 'k' } }).includes('comicvine'));
  assert.ok(!providers.PROVIDERS.some(provider => ['aladin', 'lubimyczytac'].includes(provider.id)) && !ids({ ...ctx, title: 'Wiedźmin: Ostatnie życzenie' }).includes('lubimyczytac') && !ids({ ...ctx, title: '해리 포터', keys: { aladin: 'k' } }).includes('aladin'), 'there is no source for Korean or Polish books any more');
  assert.ok(!ids({ ...ctx, disabled: ['amazon'] }).includes('amazon'));
});
test('DuckDuckGo images need the page token, and only portrait pictures are kept', async () => {
  answers.set('duckduckgo.com/?q=', '<html><script>vqd="4-123456789";</script></html>');
  answers.set('duckduckgo.com/i.js', { results: [{ image: 'https://x/wide.jpg', width: 800, height: 400 }, { image: 'https://x/tall.jpg', width: 400, height: 600, title: 'Dune cover' }] });
  const found = await covers.duckDuckGoImages(ctx);
  assert.deepEqual(found.map(item => item.url), ['https://x/tall.jpg']);
  assert.ok(requests.some(item => item.url.includes('vqd=4-123456789')));
});
test('a Google Books key goes on the request; the three key sources are listed with the page that issues each key', async () => {
  answers.set('googleapis.com/books', { items: [] });
  await providers.googleBooks.search({ ...ctx, keys: { google: 'G-KEY' } });
  assert.ok(requests.at(-1).url.includes('&key=G-KEY'), 'the key is sent');
  await providers.googleBooks.search(ctx);
  assert.ok(!requests.at(-1).url.includes('key='), 'and left out when a search is made without one (the matching does not ask Google then)');
  assert.deepEqual(providers.KEY_SOURCES.map(item => [item.id, item.required]), [['google', true], ['hardcover', true], ['comicvine', true]]);
  for (const item of providers.KEY_SOURCES) { assert.match(item.url, /^https:\/\//); assert.ok(item.note.length > 20); assert.ok(item.keyName); }
  assert.equal(providers.KEY_SOURCES.find(item => item.id === 'hardcover').url, 'https://hardcover.app/account/api');
  assert.equal(providers.KEY_SOURCES.find(item => item.id === 'comicvine').url, 'https://comicvine.gamespot.com/api/');
});
test('Test tries a key against its source: accepted, refused, or the source out of reach', async () => {
  assert.deepEqual(await providers.testKey('hardcover', ''), { ok: false, message: 'Enter the API token first.' });
  assert.equal((await providers.testKey('nowhere', 'x')).ok, false);
  answers.set('api.hardcover.app', (url, options) => respond(options.headers.Authorization === 'Bearer good' ? { data: { me: [{ username: 'jeremy' }] } } : { errors: [{ message: 'invalid token' }] }));
  assert.deepEqual(await providers.testKey('hardcover', 'good'), { ok: true, message: 'Connected to Hardcover as jeremy.' });
  assert.deepEqual(await providers.testKey('hardcover', 'Bearer good'), { ok: true, message: 'Connected to Hardcover as jeremy.' }, '"Bearer " in front is fine');
  assert.deepEqual(await providers.testKey('hardcover', 'bad'), { ok: false, message: 'Hardcover refused the token: invalid token' });
  answers.set('comicvine.gamespot.com/api/volumes', url => respond(url.includes('api_key=cv-good') ? { status_code: 1, results: [] } : { status_code: 100, error: 'Invalid API Key' }));
  assert.equal((await providers.testKey('comicvine', 'cv-good')).ok, true); assert.deepEqual(await providers.testKey('comicvine', 'cv-bad'), { ok: false, message: 'ComicVine refused the key: Invalid API Key' });
  answers.set('googleapis.com/books', url => url.includes('key=g-good') ? respond({ items: [] }) : respond({ error: { message: 'API key not valid.' } }, 'application/json', 400));
  assert.equal((await providers.testKey('google', 'g-good')).ok, true); assert.match((await providers.testKey('google', 'g-bad')).message, /^Google Books refused the key \(HTTP 400\)\. Google does not recognize this key\./);
  answers.set('googleapis.com/books', () => respond('<html>forbidden</html>', 'text/html', 403)); assert.deepEqual(await providers.testKey('google', 'g-html'), { ok: false, message: 'Google Books refused the key (HTTP 403).' }, 'an answer that is not Google\'s JSON is the plain refusal');
  answers.delete('api.hardcover.app'); answers.set('api.hardcover.app', () => { throw new Error('getaddrinfo ENOTFOUND'); });
  assert.match((await providers.testKey('hardcover', 'good')).message, /Hardcover could not be reached \(getaddrinfo ENOTFOUND\)/);
});
test('wired: Settings has a block per key source with the link to its key page, a box, Test and a status line; the keys reach the request', async () => {
  const fs = await import('node:fs'); const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs');
  for (const item of providers.KEY_SOURCES) {
    const block = html.match(new RegExp('<div class="settings-key-source" data-source="' + item.id + '">[\\s\\S]*?<div class="settings-key-status" id="metadata-key-status-' + item.id + '"></div></div>'))?.[0];
    assert.ok(block, item.id + ' has a block');
    assert.ok(block.includes('href="' + item.url + '" target="_blank" rel="noopener noreferrer"'), item.id + ' links to its key page, opened outside the app');
    assert.ok(block.includes('<input id="metadata-key-' + item.id + '"'), item.id + ' has a box'); assert.ok(block.includes('data-test-key="' + item.id + '"'), item.id + ' has Test');
    assert.ok(block.includes(item.required ? '>Key Required<' : '>key optional<'));
  }
  assert.ok(src.includes("const KEY_SOURCES=[['google','Google Books',true],['hardcover','Hardcover',true],['comicvine','ComicVine',true]];"));
  assert.ok(src.includes("request('/api/settings/metadata/test',{method:'POST',body:JSON.stringify({source:id,key})})"), 'Test asks the main process');
  assert.ok(main.includes("web.post('/api/settings/metadata/test'") && main.includes("keys: { google: '', comicvine: '', hardcover: '' }"));
  assert.ok(main.includes("win.webContents.setWindowOpenHandler") && main.includes("shell.openExternal(externalUrl.href)"), 'a link with target=_blank opens in the system browser');
});
