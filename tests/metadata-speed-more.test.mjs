// More tests for the faster matching (1.8.16): the waiting of the queues, the breaker, the books that are admitted, the looks of a book, the cover that stands.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const match = require('../src/main/metadata/match.cjs');
const { createBreaker } = require('../src/main/metadata/breaker.cjs');
const { createMetadataMatcher } = require('../src/main/metadata/index.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const respond = (body, { status = 200, type = 'application/json', headers = {} } = {}) => ({ ok: status < 400, status, headers: { get: name => (name.toLowerCase() === 'content-type' ? type : headers[name.toLowerCase()] ?? null) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body), arrayBuffer: async () => new Uint8Array(Buffer.from(String(body))).buffer });
test.afterEach(() => { http.setSpacing(null); http.setFetch(null); });
const amazonPage = (title, rating = '4.7', count = '89,774') => '<html>' + ('<div data-component-type="s-search-result" data-asin="0441013597"><h2><a><span>' + title + '</span></a></h2><div class="a-row a-size-base a-color-secondary"><span>by </span><a>Frank Herbert</a><span>, </span><span class="a-size-base a-color-secondary a-text-normal">Aug 2, 2005</span></div><span class="a-icon-alt">' + rating + ' out of 5 stars</span><span class="a-size-base s-underline-text">' + count + '</span></div>').padEnd(4000, ' ') + '</html>';
function world({ settings = {}, count = 6, names, limits, olLatency = 0, olDocs, amazonLatency = 0, hosts = {}, online = true, authors = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-extra-')), config = { covers: false, keys: {}, amazonDomain: 'com', disabled: ['apple', 'audible', 'goodreads', 'kobo', 'librofm'], ...settings }, requests = [], flight = { ol: 0, olMost: 0, amazon: 0, amazonMost: 0 };
  http.setFetch(async url => {
    const host = new URL(url).host, title = decodeURIComponent((/[?&](?:title|k)=([^&]+)/.exec(url) || [0, ''])[1]).replace(/\s+Frank Herbert$/, '').replace(/&author=.*$/, ''); requests.push({ host, title, url });
    if (hosts[host]) return hosts[host](url, title);
    if (host === 'openlibrary.org') {
      flight.ol++; flight.olMost = Math.max(flight.olMost, flight.ol); try { if (olLatency) await sleep(olLatency); } finally { flight.ol--; }
      if (url.includes('/works/')) return respond({ description: 'The description from Open Library, a plain one of some length.', subjects: ['Fiction'] });
      const docs = olDocs ? olDocs(title, url) : [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965, publisher: ['Ace'], isbn: ['9780441013593'] }];
      return respond({ docs });
    }
    if (host === 'www.amazon.com') { flight.amazon++; flight.amazonMost = Math.max(flight.amazonMost, flight.amazon); try { if (amazonLatency) await sleep(amazonLatency); } finally { flight.amazon--; } return respond(amazonPage(title), { type: 'text/html' }); }
    return respond({});
  });
  const books = (names || Array.from({ length: count }, (_, i) => 'Both Title ' + (i + 1))).map((title, i) => ({ id: 'b' + (i + 1), title, author: authors[title] || '', format: 'EPUB', genres: [] }));
  const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist() {}, logPath: () => path.join(dir, 'match.log'), settings: () => config, isOnline: () => online, findBook: id => books.find(book => book.id === id), limits });
  const log = () => (fs.existsSync(path.join(dir, 'match.log')) ? fs.readFileSync(path.join(dir, 'match.log'), 'utf8') : '');
  const wait = async (ms = 8000) => { const until = Date.now() + ms; while (matcher.status().running && Date.now() < until) await sleep(5); return !matcher.status().running; };
  return { matcher, books, requests, flight, log, wait, config, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// ---------------------------------------------------------------------------------------------- http
test('a request that waited in the queue when the site said "slow down for 30 seconds" fails at once; it does not wait the 30 seconds out', async () => {
  http.setSpacing({ '*': 150 }); let calls = 0;
  http.setFetch(async () => { calls++; return calls === 1 ? respond('', { status: 429, type: 'text/html', headers: { 'retry-after': '30' } }) : respond({}); });
  const t0 = Date.now(), first = http.fetchJson('https://slow.test/1').catch(error => error), second = http.fetchJson('https://slow.test/2').catch(error => error), third = http.fetchJson('https://slow.test/3').catch(error => error);
  const all = await Promise.race([Promise.all([first, second, third]), sleep(3000).then(() => 'still waiting')]);
  assert.notEqual(all, 'still waiting', 'the queued requests are not held for the 30 seconds'); assert.equal(all[1].kind, 'busy'); assert.equal(all[2].kind, 'busy'); assert.equal(calls, 1); assert.ok(Date.now() - t0 < 2000);
});
test('a Retry-After of an hour is not obeyed for an hour (two minutes at most); a short pause counts in the backlog', async () => {
  http.setSpacing({ '*': 5 }); http.setFetch(async () => respond('', { status: 503, type: 'text/html', headers: { 'retry-after': '3600' } }));
  await http.fetchJson('https://down.test/1').catch(() => {}); const busy = await http.fetchJson('https://down.test/2').catch(error => error);
  assert.equal(busy.kind, 'busy'); assert.ok(busy.retryAfter <= 120, 'clamped: ' + busy.retryAfter);
  http.setFetch(async () => respond('', { status: 429, type: 'text/html', headers: { 'retry-after': '5' } })); await http.fetchJson('https://brief.test/1').catch(() => {});
  const backlog = http.backlogMs(host => host === 'brief.test'); assert.ok(backlog > 3500 && backlog <= 5000, 'a pause of 5 s is a queue 5 s long: ' + backlog);
  assert.equal(http.backlogMs(host => host === 'other.test'), 0, 'and only for its own host');
});
test('backlogMs(include) looks only at the hosts it is asked about', async () => {
  http.setSpacing({ 'a.test': 200, 'b.test': 10 }); http.setFetch(async () => respond({}));
  const calls = [1, 2, 3].map(i => http.fetchJson('https://a.test/' + i)); http.fetchJson('https://b.test/1');
  assert.ok(http.backlogMs(host => host === 'b.test') < 50); assert.ok(http.backlogMs(host => host === 'a.test') > 300); assert.ok(http.backlogMs() > 300); await Promise.all(calls);
});
// ---------------------------------------------------------------------------------------------- breaker
test('after a source has been welcomed back, its next time out is the short one again', () => {
  let clock = 0; const times = []; const breaker = createBreaker({ now: () => clock, base: 60000, max: 240000, onOpen: (id, reason, ms) => times.push(ms) });
  for (let i = 0; i < 3; i++) breaker.failure('s', 'x'); clock += 61000; breaker.allow('s'); breaker.failure('s', 'x'); assert.deepEqual(times, [60000, 120000]);
  clock += 121000; breaker.allow('s'); breaker.success('s'); for (let i = 0; i < 3; i++) breaker.failure('s', 'x'); assert.equal(times.at(-1), 60000, 'not 240000');
});
// ---------------------------------------------------------------------------------------------- matcher
test('first looks are admitted by the fast sites\' queues only: with more books than the most at once, a shop that lets a request through every 1.5 s does not slow them', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 1500 }); const w = world({ count: 12, olLatency: 100, limits: { min: 1, max: 4, backlogMs: 400 } });
  const started = Date.now(); w.matcher.run(w.books, { reason: 'test' }); while (w.matcher.status().done < 12) await sleep(5); const took = Date.now() - started;
  assert.ok(took < 1500, '12 first looks, 4 at a time: ' + took + ' ms'); w.matcher.stop(); await w.wait(); w.done();
});
test('the later looks run several at a time (the shop answers in 300 ms, a request goes out every 100 ms)', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 100 }); const w = world({ count: 12, amazonLatency: 300 });
  w.matcher.run(w.books, { reason: 'test' }); await w.wait(); assert.ok(w.flight.amazonMost >= 2, 'shop requests in flight at most: ' + w.flight.amazonMost); w.done();
});
test('with no limits given, books are started while the queue is under five seconds (the defaults)', async () => {
  http.setSpacing({ '*': 5, 'openlibrary.org': 1000 }); const w = world({ count: 20 });
  w.matcher.run(w.books, { reason: 'test' }); await sleep(400); const backlog = http.backlogMs(); w.matcher.stop(); await w.wait(); w.done();
  assert.ok(backlog >= 4000 && backlog <= 7000, 'about five seconds of queue: ' + backlog);
});
test('at least two books are started however long the queue is', async () => {
  http.setSpacing({ '*': 5, 'openlibrary.org': 8000 }); const w = world({ count: 6 });
  w.matcher.run(w.books, { reason: 'test' }); await sleep(300); const backlog = http.backlogMs(); w.matcher.stop(); await w.wait(); w.done();
  assert.ok(backlog >= 7000, 'two requests are in the queue: ' + backlog);
});
test('a new search asks the fast sources again, and so does a book asked for by hand', async () => {
  http.setSpacing({ '*': 5 }); let known = false;
  const w = world({ settings: { disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, names: ['Both One', 'Both Two'], olDocs: title => (known ? [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965 }] : []) });
  w.matcher.run(w.books, { reason: 'test' }); await w.wait(); assert.deepEqual(w.books.map(book => book.metadata.status), ['none', 'none']);
  const firstStatus = w.books.map(book => book.metadata.status); known = true;
  w.matcher.run(w.books, { reason: 'test' }); await w.wait(); assert.deepEqual(w.books.map(book => book.metadata.status), ['matched', 'matched'], 'second search after a first that found nothing (' + firstStatus + ')');
  w.done();
  http.setSpacing({ '*': 5 }); known = false; const v = world({ settings: { disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, names: ['Both Three'], olDocs: title => (known ? [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965 }] : []) });
  v.matcher.run(v.books, { reason: 'test' }); await v.wait(); known = true; await v.matcher.matchOne(v.books[0], { force: true }); assert.equal(v.books[0].metadata.status, 'matched', 'by hand: asked again'); v.done();
});
test('stopping with books still waiting for their first look ends the search; stopping with first looks on their way does too', async () => {
  http.setSpacing({ '*': 5 }); const a = world({ count: 10, olLatency: 80, limits: { min: 1, max: 1, backlogMs: 5000 } });
  a.matcher.run(a.books, { reason: 'test' }); while (a.matcher.status().done < 1) await sleep(5); a.matcher.stop();
  assert.equal(await a.wait(3000), true, 'the search is over'); assert.ok(a.books.filter(book => a.matcher.needsMatch(book)).length >= 5, 'the books that were not reached are left for the next search'); a.done();
  http.setSpacing({ '*': 5 }); const b = world({ count: 6, olLatency: 150, limits: { min: 6, max: 6, backlogMs: 5000 } });
  b.matcher.run(b.books, { reason: 'test' }); await sleep(60); b.matcher.stop(); assert.equal(await b.wait(3000), true, 'the search is over although first looks were on their way'); b.done();
});
test('the counts of the later looks start again with each search', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 3 });
  w.matcher.run(w.books, { reason: 'test' }); await w.wait(); assert.deepEqual(w.matcher.status().later, { total: 3, done: 3 });
  const more = [{ id: 'z1', title: 'Both Zed', author: '', format: 'EPUB', genres: [] }, { id: 'z2', title: 'Both Zee', author: '', format: 'EPUB', genres: [] }]; w.books.push(...more);
  w.matcher.run(more, { reason: 'test' }); await w.wait(); assert.deepEqual(w.matcher.status().later, { total: 2, done: 2 }); w.done();
});
test('a later look that finds nothing leaves the first look as it was', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Both Solo'], olDocs: () => [], hosts: { 'www.amazon.com': () => respond('<html>' + 'x'.repeat(3000) + '</html>', { type: 'text/html' }) } });
  const book = w.books[0]; const result = { matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'Both Solo', authors: ['A'], publisher: 'P', releaseDate: '1965', pageCount: 100, isbn: '', description: 'first description', genres: ['One'], rating: null, ratings: [], sources: [], covers: [] };
  await w.matcher.apply(book, result, { partial: true });
  w.matcher.run([book], { reason: 'test' }); await w.wait(); assert.equal(book.metadata.status, 'matched', 'still the first look\'s'); assert.equal(book.metadata.partial, true); assert.equal(w.matcher.needsMatch(book), true); assert.match(w.log(), /the first look stays/); w.done();
});
test('the later look asks what a single look would: the author the file gave, or the one the person typed since, not the one the first look found', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Both Solo', 'Both Duo'] });
  const result = title => ({ matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title, authors: ['Frank Herbert'], publisher: '', releaseDate: '', pageCount: 100, isbn: '', description: '', genres: [], rating: null, ratings: [], sources: [], covers: [] });
  const [file, typed] = w.books; file.author = 'F. Herbert'; typed.author = 'Somebody';
  await w.matcher.apply(file, result('Both Solo'), { partial: true }); await w.matcher.apply(typed, result('Both Duo'), { partial: true });
  assert.equal(file.author, 'Frank Herbert'); typed.author = 'Typed Name'; typed.authorEdited = true;
  w.matcher.run(w.books, { reason: 'test' }); await w.wait();
  const amazon = w.requests.filter(request => request.host === 'www.amazon.com').map(request => decodeURIComponent(request.url));
  assert.ok(amazon.some(url => /Both[ +]Solo/.test(url) && /F\.[ +]Herbert/.test(url)), 'the file\'s author: ' + amazon.join(' | ')); assert.ok(amazon.some(url => /Both[ +]Duo/.test(url) && /Typed[ +]Name/.test(url)), 'the typed author: ' + amazon.join(' | ')); w.done();
});
// ---------------------------------------------------------------------------------------------- the cover
test('a cover decision that stands carries its picture and its source with it; it stands only while the page count and the first picture of the list are the same; a pending one is made now', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 0, settings: { covers: true } });
  const result = covers => ({ matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'T', authors: [], publisher: '', releaseDate: '', pageCount: 99, isbn: '', description: '', genres: [], rating: null, ratings: [], sources: [], covers });
  const picture = [{ url: 'https://example.test/c.jpg', source: 'Open Library' }], online = book => { book.metadata.coverUrl = 'https://example.test/c.jpg'; book.metadata.coverSource = 'Open Library'; book.metadata.coverDecision = { choice: 'online', reason: 'x', source: 'Open Library', at: 1 }; };
  const fresh = id => ({ id, title: 'T', filename: 'T.pdf', author: '', genres: [], format: 'PDF', pageCount: 100, firstPage: { words: 3, hasTitle: true, textSource: 'layer' } });
  const stands = fresh('k1'); await w.matcher.apply(stands, result(picture), { partial: true, wait: true }); online(stands);
  await w.matcher.apply(stands, result(picture)); assert.equal(stands.metadata.coverUrl, 'https://example.test/c.jpg'); assert.equal(stands.metadata.coverSource, 'Open Library'); assert.equal(stands.metadata.coverDecision.choice, 'online', 'the same first picture: the decision stands');
  const other = fresh('k2'); await w.matcher.apply(other, result(picture), { partial: true, wait: true }); online(other);
  await w.matcher.apply(other, result([{ url: 'https://example.test/other.jpg', source: 'Amazon' }]), { wait: true }); assert.notEqual(other.metadata.coverUrl, 'https://example.test/c.jpg', 'another first picture: settled again'); assert.notEqual(other.metadata.coverDecision.choice, 'online');
  const pending = fresh('k3'); delete pending.firstPage; await w.matcher.apply(pending, result(picture), { partial: true, wait: true }); assert.equal(pending.metadata.coverDecision.choice, 'pending', 'the page has not been examined');
  pending.firstPage = { words: 3, hasTitle: true, textSource: 'layer' }; await w.matcher.apply(pending, result(picture), { wait: true }); assert.notEqual(pending.metadata.coverDecision?.choice, 'pending', 'the later look settles it now that the page is known'); w.done();
});
// ---------------------------------------------------------------------------------------------- what the review of this version asked for
const providers = require('../src/main/metadata/providers.cjs');
const covers = require('../src/main/metadata/covers.cjs');
const subjectBook = { title: 'Dune', author: '', format: 'EPUB', genres: [] };
const fake = (id, search, extra = {}) => ({ id, name: id.toUpperCase(), kinds: ['book'], search, ...extra });
const hit = (source, title = 'Dune') => providers.candidate({ source, sourceName: source, id: source + '1', title, authors: ['Frank Herbert'], releaseDate: '1965' });
test('the later look asks with an ISBN that the person typed after the first look, and with the author the file gave when the person did not touch it', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Both Solo'] }), book = w.books[0];
  const first = { matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'Both Solo', authors: ['Frank Herbert'], publisher: 'Ace', releaseDate: '1965', pageCount: 100, isbn: '9780441172719', description: 'first', genres: [], rating: null, ratings: [], sources: [], covers: [] };
  await w.matcher.apply(book, first, { partial: true, wait: true }); assert.equal(book.isbn, '9780441172719', 'the first look filled the ISBN in');
  book.isbn = '9780441013593'; book.isbnEdited = true;   // (the person typed another one)
  w.requests.length = 0; w.matcher.run([book], { reason: 'test' }); await w.wait();
  assert.ok(w.requests.some(request => decodeURIComponent(request.url).includes('9780441013593')), 'the typed ISBN is asked with: ' + w.requests.map(request => request.url).join(' | ')); assert.equal(book.isbn, '9780441013593', 'and it is kept'); w.done();
});test('a source whose answer is in the cache is used whatever the breaker says, and that answer is no news of the source', async () => {
  const breaker = createBreaker({ now: () => 0 }), cache = match.createAnswerCache({ now: () => 0 }); let asked = 0, mode = 'ok';
  const quick = fake('quick', async () => { asked++; if (mode === 'fail') throw new Error('down'); return [hit('quick')]; }, { cacheable: true });
  assert.equal((await match.matchBook(subjectBook, { providers: [quick], breaker, cache })).matched, true); assert.equal(asked, 1);
  for (let i = 0; i < 3; i++) breaker.failure('quick', 'down');   // (the source has failed since: it is left out)
  assert.equal(breaker.isOpen('quick'), true);
  const again = await match.matchBook(subjectBook, { providers: [quick], breaker, cache }); assert.equal(again.matched, true, 'the answer that was kept is used'); assert.equal(asked, 1, 'and nothing is asked'); assert.deepEqual(again.skipped, []);
  assert.equal(breaker.isOpen('quick'), true, 'a kept answer does not welcome the source back');
  const other = await match.matchBook({ ...subjectBook, title: 'Emma' }, { providers: [quick], breaker, cache }); assert.equal(other.matched, false); assert.deepEqual(other.skipped, ['quick'], 'another book: the source is still left out');
  const broken = createBreaker({ now: () => 0 }), cache2 = match.createAnswerCache({ now: () => 0 }); mode = 'fail';
  await match.matchBook(subjectBook, { providers: [quick], breaker: broken, cache: cache2 }); assert.equal(broken.state().find(item => item.id === 'quick').failures, 1); await match.matchBook(subjectBook, { providers: [quick], breaker: broken, cache: cache2 });
  assert.equal(broken.state().find(item => item.id === 'quick').failures, 2, 'a refusal is not kept, so it is asked and counted again');
});
test('a book whose record was made anew by a scan while it waited is written to the new record, and a book that was removed does not stop the search', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ count: 4, olLatency: 60, limits: { min: 1, max: 1, backlogMs: 5000 } });
  const old = w.books[2], gone = w.books[3];
  w.matcher.run(w.books, { reason: 'test' });
  await sleep(20); const fresh = { id: old.id, title: old.title, author: '', format: 'EPUB', genres: [], fresh: true }; w.books[2] = fresh; w.books.splice(3, 1);
  await w.wait(); assert.equal(fresh.metadata?.status, 'matched', 'the new record has the match'); assert.equal(old.metadata?.status === 'matched', false, 'the old record, which the library no longer has, was left alone');
  assert.equal(w.matcher.status().running, false); assert.equal(w.matcher.status().failed, 0, 'nothing failed: ' + (gone.metadata?.status || 'no record')); w.done();
});
test('without a connection the books are marked "offline" except the ones that are matched; busy sites are no sign of a missing connection', async () => {
  http.setSpacing({ '*': 5 }); const off = world({ count: 3, online: false });
  off.books[1].metadata = { status: 'matched', checkedAt: 1, title: 'kept', source: 'openlibrary', sourceName: 'Open Library' }; off.books[1].metadataChecked = true;
  off.matcher.run(off.books, { reason: 'test', force: true }); await off.wait();
  assert.deepEqual(off.books.map(book => book.metadata.status), ['offline', 'matched', 'offline']); assert.equal(off.matcher.status().offline, true); assert.equal(off.books[1].metadata.title, 'kept'); off.done();
  http.setSpacing({ '*': 5 });   const on = world({ count: 2, hosts: { 'openlibrary.org': url => { if (url.includes('q=leaf')) throw new TypeError('fetch failed'); return respond({ docs: [] }); } } });
  http.pauseHost('www.googleapis.com', 60000);
  on.matcher.run(on.books, { reason: 'test' }); await on.wait(); assert.equal(on.matcher.status().offline, false, 'a site that asks for a pause is a site that is there (the other one does not answer)'); on.done();
});
test('a book whose first look was made by a search that ended early gets its one look now when no slow source applies: partial goes, nothing is asked twice', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Both Solo'], settings: { disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] } });
  const book = w.books[0], first = { matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'Both Solo', authors: ['Somebody Else'], publisher: 'First Press', releaseDate: '1999', pageCount: 100, isbn: '', description: 'first description', genres: ['One'], rating: null, ratings: [], sources: [], covers: [] };
  await w.matcher.apply(book, first, { partial: true, wait: true }); assert.equal(book.metadata.partial, true); assert.equal(w.matcher.needsMatch(book), true);
  w.matcher.run([book], { reason: 'test' }); await w.wait();
  assert.equal(book.metadata.status, 'matched'); assert.equal(book.metadata.partial, undefined, 'finished'); assert.equal(book.author, 'Frank Herbert', 'the catalogue\'s author, not the first look\'s'); assert.equal(w.matcher.needsMatch(book), false); assert.equal(w.requests.filter(request => request.host === 'openlibrary.org' && !request.url.includes('/works/')).length, 1, 'one search'); w.done();
});
test('the first look does not drop the author when nothing is found with it (the later look does): a wrong author in a file name does not give a first look that is another book', async () => {
  http.setSpacing({ '*': 5 }); const w = world({ names: ['Both Wrong'], authors: { 'Both Wrong': 'Nobody Known' }, olDocs: (title, url) => (/[?&]author=/.test(url) ? [] : [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965 }]) });
  w.matcher.run(w.books, { reason: 'test' }); await w.wait();
  assert.doesNotMatch(w.log(), /FIRST LOOK/, 'the first look asked with the author only and found nothing');
  assert.equal(w.books[0].metadata.status, 'matched', 'the later look asked without the author'); w.done();
});
test('Apple: the ebook that is this book ends the search; an ebook that is another book does not; the pace is the one Apple allows (about 27 a minute)', async () => {
  http.setSpacing(null); assert.equal(http.hostGap('itunes.apple.com'), 2200);
  const ctx = { title: 'Dune', author: 'Frank Herbert', authors: ['Frank Herbert'], isbn: '', kind: 'book', keys: {}, amazonDomain: 'com' }, asked = [];
  const serve = ebook => { asked.length = 0; http.setSpacing({ '*': 1 }); http.clearMemo(); http.setFetch(async url => { const media = /media=(\w+)/.exec(url)[1]; asked.push(media); return respond({ results: media === 'ebook' ? ebook : [{ collectionId: 2, collectionName: 'Dune', artistName: 'Frank Herbert' }] }); }); };
  serve([{ trackId: 1, trackName: 'Dune: A Novel', artistName: 'Frank Herbert' }]); await providers.appleBooks.search(ctx); assert.deepEqual(asked, ['ebook'], 'the same book: one request');
  serve([{ trackId: 3, trackName: 'The Dune Encyclopedia of Sand and Time Volume Nine', artistName: 'Somebody' }]); await providers.appleBooks.search(ctx); assert.deepEqual(asked, ['ebook', 'audiobook'], 'another book of the same word: the audiobook is looked for too');
});
test('the cover sources of last resort (Apple, AudiobookCovers, DuckDuckGo) are asked only when fewer than two covers were known and none of them worked', async () => {
  http.setSpacing({ '*': 1 }); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-extra-cover-')), jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 7)]);
  const image = bytes => ({ ok: true, status: 200, headers: { get: name => (name.toLowerCase() === 'content-type' ? 'image/jpeg' : null) }, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), text: async () => '', json: async () => ({}) });
  let seen = []; http.setFetch(async url => { seen.push(url); if (url.startsWith('https://img.test/good')) return image(jpeg); if (url.startsWith('https://img.test/')) return respond('', { status: 404, type: 'text/html' }); if (url.includes('itunes.apple.com')) return respond({ results: [{ trackName: 'T', artworkUrl100: 'https://img.test/good-apple/100x100bb.jpg' }] }); return respond({}); });
  const book = { id: 'c1', title: 'T', filename: 'T.pdf', author: '', genres: [], format: 'PDF', pageCount: 100, firstPage: { words: 400, hasTitle: false, textSource: 'layer' } };
  const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist() {}, logPath: () => path.join(dir, 'match.log'), settings: () => ({ covers: true, keys: {}, disabled: [] }), isOnline: () => true, findBook: () => book });
  const result = list => ({ matched: true, subject: { kind: 'book' }, best: { source: 'openlibrary', sourceName: 'Open Library', url: '', score: 0.9 }, title: 'T', authors: [], publisher: '', releaseDate: '', pageCount: 100, isbn: '', description: '', genres: [], rating: null, ratings: [], sources: [], covers: list.map(url => ({ url, source: 'Open Library' })) });
  const run = async list => { seen = []; http.clearMemo(); delete book.metadata; await matcher.apply(book, result(list), { wait: true }); return { decision: book.metadata.coverDecision, apple: seen.filter(url => url.includes('itunes.apple.com')).length }; };
  let out = await run(['https://img.test/good-one']); assert.equal(out.decision.choice, 'online'); assert.equal(out.apple, 0, 'a cover that works: the last resort is not asked');
  out = await run(['https://img.test/bad-1', 'https://img.test/bad-2']); assert.equal(out.decision.choice, 'local'); assert.equal(out.apple, 0, 'two were known and none worked: not asked');
  out = await run(['https://img.test/bad-1']); assert.equal(out.decision.choice, 'online'); assert.equal(out.apple, 1, 'one was known and failed: Apple\'s artwork is asked, once'); assert.equal(book.metadata.coverSource.length > 0, true);
  out = await run([]); assert.equal(out.decision.choice, 'online'); assert.equal(out.apple, 1, 'none known: asked'); fs.rmSync(dir, { recursive: true, force: true });
});test('a book whose record was made anew between its first look and its later look gets the later look in the new record', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 800 }); const w = world({ count: 3, limits: { min: 3, max: 3, backlogMs: 100 } });
  const queue = [1, 2].map(i => http.fetchJson('https://www.amazon.com/queue/' + i).catch(() => {}));   // (the shop's queue is 0.8 s long: one later look is admitted at once, the others wait for it)
  w.matcher.run(w.books, { reason: 'test' }); const until = Date.now() + 5000; while (!w.books.every(book => book.metadata?.partial) && Date.now() < until) await sleep(2);
  assert.ok(w.books.every(book => book.metadata?.partial), 'the first looks are written'); const olds = [...w.books], fresh = olds.map(old => ({ id: old.id, title: old.title, author: '', format: 'EPUB', genres: [] })); w.books.splice(0, 3, ...fresh);
  await w.wait(15000); await Promise.all(queue);
  const waiting = olds.map((old, index) => ({ old, record: fresh[index] })).filter(pair => pair.old.metadata.partial === true);
  assert.ok(waiting.length >= 2, 'the later looks that had not begun when the records were replaced: ' + waiting.length);
  for (const { old, record } of waiting) { assert.equal(record.metadata?.status, 'matched', 'the new record has the whole match'); assert.equal(record.metadata.partial, undefined); assert.equal(old.metadata.partial, true, 'the old record is left as it was'); } w.done();
});test('the later looks are admitted by the shops\' queue, not by the fast sites\': while a fast site\'s queue is long, several later looks still go out together', async () => {
  http.setSpacing({ '*': 5, 'openlibrary.org': 100, 'www.amazon.com': 80, 'fast.test': 2500 }); const w = world({ count: 6, amazonLatency: 2500, limits: { min: 2, max: 4, backlogMs: 100 } });
  const queue = [1, 2, 3].map(i => http.fetchJson('https://fast.test/' + i).catch(() => {}));   // (a fast site with a queue of five seconds)
  w.matcher.run(w.books, { reason: 'test' }); let together = 0; for (const until = Date.now() + 2300; Date.now() < until;) { together = Math.max(together, w.flight.amazon); await sleep(15); }   // (the fast site's queue is not over yet)
  assert.ok(together >= 3, 'shop requests in flight together while the fast site\'s queue lasts: ' + together); await w.wait(30000); await Promise.all(queue); assert.equal(w.books.filter(book => book.metadata?.status === 'matched').length, 6); w.done();
});test('the sites\' queues shorten with time: more books are started a little later although none has finished', async () => {
  http.setSpacing({ '*': 5, 'openlibrary.org': 250 }); const w = world({ count: 8, olLatency: 1200, settings: { disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, limits: { min: 1, max: 8, backlogMs: 300 } });
  w.matcher.run(w.books, { reason: 'test' }); await sleep(950); const searches = w.requests.filter(request => request.host === 'openlibrary.org' && !request.url.includes('/works/')).length;
  w.matcher.stop(); await w.wait(15000); w.done(); assert.ok(searches >= 4, 'books started in the first second although no look was over: ' + searches);
});test('the same address asked twice is asked once (Apple\'s search, then its artwork search); an answer that failed is not kept; a new search and a book asked for by hand ask again', async () => {
  http.setSpacing({ '*': 5 }); let calls = 0, fail = true;
  http.setFetch(async () => { calls++; if (fail) throw new TypeError('fetch failed'); return respond({ n: calls }); });
  await assert.rejects(http.fetchJsonOnce('https://a.test/x')); const base = calls; fail = false;
  const [one, two] = await Promise.all([http.fetchJsonOnce('https://a.test/x'), http.fetchJsonOnce('https://a.test/x')]); assert.equal(calls, base + 1, 'two askers, one request'); assert.deepEqual(one, two);
  assert.equal((await http.fetchJsonOnce('https://a.test/x')).n, one.n, 'and a third later'); assert.equal(calls, base + 1); await http.fetchJsonOnce('https://a.test/y'); assert.equal(calls, base + 2, 'another address is another request'); http.clearMemo(); await http.fetchJsonOnce('https://a.test/x'); assert.equal(calls, base + 3);
  const itunes = []; http.setFetch(async url => { if (url.includes('itunes.apple.com')) itunes.push(url); return respond(url.includes('media=ebook') ? { results: [{ trackId: 7, trackName: 'Dune', artistName: 'Frank Herbert', artworkUrl100: 'https://is1.mzstatic.com/x/100x100bb.jpg' }] } : { results: [] }); });
  const ctx = { title: 'Dune', author: 'Frank Herbert', authors: ['Frank Herbert'], isbn: '', kind: 'book', keys: {}, amazonDomain: 'com' };
  await providers.appleBooks.search(ctx); const art = await covers.appleArtwork({ title: 'Dune', author: 'Frank Herbert', kind: 'book' }); assert.equal(itunes.length, 1, 'the cover search is answered by the details search'); assert.equal(art.length, 1);
  await covers.appleArtwork({ title: 'Dune', author: 'Someone Else', kind: 'book' }); assert.equal(itunes.length, 2, 'another author is another question');
  const w = world({ names: ['Both Once'], olDocs: () => [], settings: { disabled: ['audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, hosts: { 'itunes.apple.com': url => { itunes.push(url); return respond({ results: [] }); } } }); itunes.length = 0;
  w.matcher.run(w.books, { reason: 'test' }); await w.wait(); const first = itunes.length; assert.equal(first, 2, 'the ebook and the audiobook'); assert.equal(w.books[0].metadata.status, 'none'); w.matcher.run(w.books, { reason: 'again' }); await w.wait(); assert.equal(itunes.length, first * 2, 'a new search asks again');
  await w.matcher.matchOne(w.books[0], { force: true }); assert.equal(itunes.length, first * 3, 'a book asked for by hand too'); w.done();
});test('an answer that is kept for the same address is kept for ten minutes, not for ever', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 }); http.setSpacing({ '*': 0 }); let calls = 0; http.setFetch(async () => { calls++; return respond({ n: calls }); });
  await http.fetchJsonOnce('https://a.test/x'); t.mock.timers.tick(9 * 60 * 1000); await http.fetchJsonOnce('https://a.test/x'); assert.equal(calls, 1, 'nine minutes: the same answer');
  t.mock.timers.tick(2 * 60 * 1000); await http.fetchJsonOnce('https://a.test/x'); assert.equal(calls, 2, 'eleven minutes: asked again');
});test('the cover search of Apple asks for the artwork of the kind of book it is: ebooks for a book, audiobooks for an audiobook; never both', async () => {
  http.setSpacing({ '*': 1 }); const media = []; http.setFetch(async url => { media.push(/media=(\w+)/.exec(url)[1]); return respond({ results: [] }); });
  http.clearMemo(); assert.deepEqual(await covers.appleArtwork({ title: 'Dune', author: 'Frank Herbert', kind: 'book' }), []); assert.deepEqual(media, ['ebook'], 'a book: the ebooks');
  media.length = 0; http.clearMemo(); await covers.appleArtwork({ title: 'Dune', author: 'Frank Herbert', kind: 'audiobook' }); assert.deepEqual(media, ['audiobook'], 'an audiobook: the audiobooks');
  media.length = 0; http.clearMemo(); await covers.appleArtwork({ title: 'Dune', author: 'Frank Herbert', kind: 'comic' }); assert.deepEqual(media, ['ebook'], 'anything else: the ebooks');
});