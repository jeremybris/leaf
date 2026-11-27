// Run with: node --test
// "Search for Metadata" is as fast as the sites allow: a source that does not answer is left alone for a while (breaker.cjs), a site that says "slow down" is obeyed (Retry-After) without holding the books up,
// robot checks are told from pages, the books are started by how long the sites' queues are (several at a time), and the library file is written once a second at most, not after every book.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const providers = require('../src/main/metadata/providers.cjs');
const covers = require('../src/main/metadata/covers.cjs');
const match = require('../src/main/metadata/match.cjs');
const { createBreaker } = require('../src/main/metadata/breaker.cjs');
const { createMetadataMatcher } = require('../src/main/metadata/index.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const respond = (body, { status = 200, type = 'application/json', headers = {} } = {}) => ({ ok: status < 400, status, headers: { get: name => (name.toLowerCase() === 'content-type' ? type : headers[name.toLowerCase()] ?? null) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body), arrayBuffer: async () => new Uint8Array(Buffer.from(String(body))).buffer });
test.afterEach(() => { http.setSpacing(null); http.setFetch(null); });

// ---------------------------------------------------------------------------------------------------- the breaker
test('a source that did not answer three times in a row is left alone, tried again by one book when its time is up, and welcomed back when it answers', () => {
  let clock = 1000; const events = [];
  const breaker = createBreaker({ now: () => clock, base: 60000, max: 240000, onOpen: (id, reason, ms, failures) => events.push(['open', id, reason, ms, failures]), onClose: id => events.push(['close', id]) });
  assert.equal(breaker.allow('amazon'), true);
  breaker.failure('amazon', 'a'); breaker.failure('amazon', 'b'); assert.equal(breaker.allow('amazon'), true, 'two are not enough'); assert.deepEqual(events, []);
  breaker.success('amazon'); breaker.failure('amazon', 'c'); breaker.failure('amazon', 'd'); assert.equal(breaker.allow('amazon'), true, 'an answer in between starts the count again');
  breaker.failure('amazon', 'robot check'); assert.deepEqual(events, [['open', 'amazon', 'robot check', 60000, 3]]); assert.equal(breaker.allow('amazon'), false); assert.equal(breaker.isOpen('amazon'), true);
  assert.equal(breaker.allow('goodreads'), true, 'another source is not touched');
  clock += 59000; assert.equal(breaker.allow('amazon'), false, 'not before its time is up');
  clock += 2000; assert.equal(breaker.allow('amazon'), true, 'one book may try again'); assert.equal(breaker.allow('amazon'), false, 'and only one at a time'); assert.equal(breaker.isOpen('amazon'), true);
  breaker.failure('amazon', 'still blocked'); assert.equal(events.at(-1)[3], 120000, 'a failed try doubles the time'); assert.equal(breaker.allow('amazon'), false);
  clock += 121000; assert.equal(breaker.allow('amazon'), true); breaker.failure('amazon', 'again'); assert.equal(events.at(-1)[3], 240000); clock += 241000; breaker.allow('amazon'); breaker.failure('amazon', 'again'); assert.equal(events.at(-1)[3], 240000, 'but not more than the longest time');
  clock += 241000; assert.equal(breaker.allow('amazon'), true); breaker.success('amazon'); assert.deepEqual(events.at(-1), ['close', 'amazon']); assert.equal(breaker.allow('amazon'), true); assert.equal(breaker.allow('amazon'), true, 'a source that answers again is in for every book'); assert.equal(breaker.isOpen('amazon'), false);
  assert.equal(events.filter(event => event[0] === 'close').length, 1);
});
test('a pause the site asked for, a stopped search, and answers that were already on their way are no failures of the source', () => {
  let clock = 0; const events = []; const breaker = createBreaker({ now: () => clock, base: 60000, onOpen: (...args) => events.push(args) });
  for (let i = 0; i < 6; i++) { assert.equal(breaker.allow('apple'), true); breaker.neutral('apple'); } assert.equal(breaker.allow('apple'), true, 'neutral answers never leave it');
  breaker.failure('apple', 'x'); breaker.failure('apple', 'y'); breaker.failure('apple', 'z'); assert.equal(events.length, 1);
  breaker.failure('apple', 'late 1'); breaker.failure('apple', 'late 2'); assert.equal(events.length, 1, 'answers that failed after it was left out change nothing'); clock += 61000; breaker.allow('apple'); breaker.failure('apple', 'probe'); assert.equal(events[1][2], 120000, 'the time doubled once, by the try, not by the late answers');
  clock += 121000; assert.equal(breaker.allow('apple'), true); breaker.neutral('apple'); assert.equal(breaker.allow('apple'), true, 'a try that was no answer lets the next book try');
  breaker.reset(); assert.deepEqual(breaker.state(), []); assert.equal(breaker.isOpen('apple'), false);
});

// ---------------------------------------------------------------------------------------------------- the sites' pace
test('the queue of a site: requests keep their gap, and the backlog says how far ahead the busiest queue reaches', async () => {
  http.setFetch(async () => respond({})); http.setSpacing({ 'a.test': 100, '*': 10 });
  assert.equal(http.backlogMs(), 0); const started = Date.now();
  const all = [1, 2, 3, 4].map(i => http.fetchJson('https://a.test/x' + i)); const backlog = http.backlogMs();
  assert.ok(backlog >= 250 && backlog <= 310, 'three requests wait behind the first: ' + backlog);
  await Promise.all(all); assert.ok(Date.now() - started >= 280, 'they were sent a gap apart'); assert.ok(http.backlogMs() < 20, 'the queue is empty again');
  http.fetchJson('https://b.test/y'); assert.ok(http.backlogMs() < 20, 'another site has its own queue');
});
test('a site that says slow down with a Retry-After is left alone for that long, and the requests that waited come after it, one gap apart', async () => {
  let calls = 0, times = []; http.setSpacing({ '*': 60 });
  http.setFetch(async () => { calls++; times.push(Date.now()); return calls === 1 ? respond({}, { status: 429, headers: { 'retry-after': '0.4' } }) : respond({}); });
  const t0 = Date.now(), first = http.fetchJson('https://slow.test/1').catch(error => error), second = http.fetchJson('https://slow.test/2'), third = http.fetchJson('https://slow.test/3');
  const error = await first; assert.equal(error.status, 429); assert.equal(error.retryAfter, 0.4); await Promise.all([second, third]);
  assert.ok(times[1] - t0 >= 380, 'the second waited out the pause: ' + (times[1] - t0)); assert.ok(times[2] >= times[1] && times[2] - t0 >= 380, 'and the third came after it, after the pause too: ' + (times[2] - t0));
});
test('a pause longer than a book waits for is not waited for: the request fails at once, nobody queues behind it, and other sites are not touched', async () => {
  http.setSpacing({ '*': 10 }); http.setFetch(async url => (url.includes('apple.test') ? respond('', { status: 403, type: 'text/html', headers: { 'retry-after': '30' } }) : respond({})));
  const error = await http.fetchJson('https://apple.test/1').catch(failure => failure); assert.equal(error.status, 403); assert.equal(error.retryAfter, 30);
  const started = Date.now(); const busy = await http.fetchJson('https://apple.test/2').catch(failure => failure);
  assert.equal(busy.kind, 'busy'); assert.ok(busy.retryAfter > 25 && busy.retryAfter <= 30); assert.ok(Date.now() - started < 50, 'at once'); assert.match(busy.message, /apple\.test asked not to be sent anything for \d+ more seconds/);
  assert.ok(http.backlogMs() < 100, 'a paused site is not a queue the books wait for'); await http.fetchJson('https://other.test/1');
  http.setFetch(async () => respond('', { status: 429, type: 'text/html' })); const plain = await http.fetchJson('https://plain.test/1').catch(failure => failure); assert.equal(plain.status, 429); assert.equal(plain.retryAfter, undefined, 'a 429 without a Retry-After says nothing about when'); http.setFetch(async () => respond({})); await http.fetchJson('https://plain.test/2');
  http.setFetch(async () => respond('', { status: 503, type: 'text/html', headers: { 'retry-after': 'soon' } })); const odd = await http.fetchJson('https://odd.test/1').catch(failure => failure); assert.equal(odd.retryAfter, undefined, 'a Retry-After that is not a time is no pause');
  http.setFetch(async () => respond('', { status: 404, type: 'text/html', headers: { 'retry-after': '30' } })); const missing = await http.fetchJson('https://missing.test/1').catch(failure => failure); assert.equal(missing.retryAfter, undefined, 'only 403, 429 and 503 ask for a pause');
  http.setFetch(async () => respond('', { status: 503, type: 'text/html', headers: { 'retry-after': new Date(Date.now() + 3000).toUTCString() } })); const dated = await http.fetchJson('https://dated.test/1').catch(failure => failure); assert.ok(dated.retryAfter > 0 && dated.retryAfter <= 3, 'a date is a time too: ' + dated.retryAfter);
});
test('a robot check or a challenge is an error even when its status is good; a page is a page', async () => {
  http.setSpacing({ '*': 5 });
  http.setFetch(async () => respond('<html>wait</html>', { status: 202, type: 'text/html', headers: { 'x-amzn-waf-action': 'challenge' } }));
  const waf = await http.fetchText('https://waf.test/s?q=1', { browser: true }).catch(error => error); assert.equal(waf.blocked, true); assert.equal(waf.status, 202); assert.match(waf.message, /robot check \(challenge\)/); assert.ok(waf instanceof http.HttpError);
  http.setFetch(async () => respond('<html>x</html>', { type: 'text/html', headers: { 'cf-mitigated': 'challenge' } })); assert.equal((await http.fetchText('https://cf.test/').catch(error => error)).blocked, true);
  http.setFetch(async () => respond('<html>fine</html>', { type: 'text/html', headers: { 'x-amzn-waf-action': 'allow', server: 'awselb/2.0' } })); assert.equal(await http.fetchText('https://ok.test/'), '<html>fine</html>', 'a header that is not a challenge');
});
test('Amazon\'s robot check is an error the breaker can count, not an empty answer', async () => {
  http.setSpacing({ '*': 5 }); http.setFetch(async () => respond('<html><title>Robot Check</title>Enter the characters you see below</html>'.padEnd(3000, ' '), { type: 'text/html' }));
  await assert.rejects(providers.amazon.search({ title: 'Dune', author: '', authors: [], isbn: '', kind: 'book', keys: {}, amazonDomain: 'com' }), error => { assert.equal(error.blocked, true); assert.match(error.message, /Amazon asked for a robot check/); return true; });
});
test('Apple is asked for the ebook, and for the audiobook only when there is no ebook of that name (its search allows about twenty requests a minute); a failure that is all there is is an error', async () => {
  const ctx = { title: 'Dune', author: 'Frank Herbert', authors: ['Frank Herbert'], isbn: '', kind: 'book', keys: {}, amazonDomain: 'com' }, asked = [];
  const answers = { ebook: [{ trackId: 1, trackName: 'Dune', artistName: 'Frank Herbert' }], audiobook: [{ collectionId: 2, collectionName: 'Dune (Audiobook)', artistName: 'Frank Herbert' }] };
  const serve = (override = {}) => { asked.length = 0; http.setSpacing({ '*': 1 }); http.setFetch(async url => { const media = /media=(\w+)/.exec(url)[1]; asked.push(media); const answer = override[media]; if (answer instanceof Error) throw answer; return respond({ results: answer ?? answers[media] }); }); };
  serve(); assert.equal((await providers.appleBooks.search(ctx)).length, 1); assert.deepEqual(asked, ['ebook'], 'one request when the ebook is there');
  serve({ ebook: [] }); const audio = await providers.appleBooks.search(ctx); assert.deepEqual(asked, ['ebook', 'audiobook']); assert.equal(audio.length, 1); assert.equal(audio[0].title, 'Dune (Audiobook)');
  serve({ ebook: new Error('fetch failed') }); assert.equal((await providers.appleBooks.search(ctx)).length, 1, 'the ebook request failed, the audiobook one answered'); assert.deepEqual(asked, ['ebook', 'audiobook']);
  serve({ ebook: [], audiobook: new Error('fetch failed') }); assert.deepEqual(await providers.appleBooks.search(ctx), [], 'an answer with nothing in it, then a failure: nothing found, not a failure of Apple');
  serve({ ebook: new Error('fetch failed one'), audiobook: new Error('fetch failed two') }); await assert.rejects(providers.appleBooks.search(ctx), /fetch failed one/);
  http.setFetch(async () => respond('', { status: 403, type: 'text/html', headers: { 'retry-after': '30' } })); await assert.rejects(providers.appleBooks.search(ctx), error => error.status === 403 || error.kind === 'busy');
});
test('the cover search of Apple is one request when the ebook has a cover, too', async () => {
  const asked = []; http.setSpacing({ '*': 1 });
  http.setFetch(async url => { asked.push(url); if (url.includes('itunes.apple.com')) return respond({ results: url.includes('media=ebook') ? [{ trackName: 'Dune', artworkUrl100: 'https://is1.mzstatic.com/x/100x100bb.jpg' }] : [{ collectionName: 'Dune', artworkUrl100: 'https://is1.mzstatic.com/y/100x100bb.jpg' }] }); return respond('<html></html>', { type: 'text/html' }); });
  const found = await covers.extraCovers({ title: 'Dune', author: 'Frank Herbert', kind: 'book' });
  assert.equal(asked.filter(url => url.includes('itunes.apple.com')).length, 1); assert.ok(found.some(item => item.url.includes('mzstatic.com/x/')) && !found.some(item => item.url.includes('mzstatic.com/y/')));
});

// ---------------------------------------------------------------------------------------------------- matching with the breaker
const subjectBook = { title: 'Dune', author: '', format: 'EPUB', genres: [] };
const fake = (id, search, extra = {}) => ({ id, name: id.toUpperCase(), kinds: ['book'], search, ...extra });
const hit = (source, title = 'Dune') => providers.candidate({ source, sourceName: source, id: source + '1', title, authors: ['Frank Herbert'], releaseDate: '1965' });
test('a source that failed three times in a row is not asked for the fourth book, and the answer says so', async () => {
  const breaker = createBreaker({ now: () => 0 }); let asked = 0;
  const good = fake('good', async () => [hit('good')]), bad = fake('bad', async () => { asked++; throw new Error('HTTP 403 from https://bad.test/s'); });
  for (let i = 0; i < 3; i++) { const result = await match.matchBook(subjectBook, { providers: [good, bad], breaker }); assert.equal(result.matched, true); assert.deepEqual(result.providers, ['good', 'bad']); assert.deepEqual(result.skipped, []); assert.equal(result.failures.length, 1); }
  assert.equal(asked, 3);
  const fourth = await match.matchBook(subjectBook, { providers: [good, bad], breaker });
  assert.equal(asked, 3, 'not asked'); assert.deepEqual(fourth.providers, ['good']); assert.deepEqual(fourth.skipped, ['bad']); assert.deepEqual(fourth.failures, []); assert.equal(fourth.matched, true);
  const without = await match.matchBook(subjectBook, { providers: [good, bad] }); assert.equal(asked, 4, 'without a breaker every source is asked as before'); assert.deepEqual(without.skipped, []);
});
test('what is no failure of the source: a pause the site asked for, a site that is busy, a search that was stopped', async () => {
  const breaker = createBreaker({ now: () => 0 }); const controller = new AbortController();
  const busy = fake('busy', async () => { throw new http.HostBusyError('busy.test', 20000); }), paused = fake('paused', async () => { const error = new Error('HTTP 403'); error.retryAfter = 20; throw error; }), stopped = fake('stopped', async () => { throw new Error('aborted'); }), good = fake('good', async () => [hit('good')]);
  for (let i = 0; i < 5; i++) await match.matchBook(subjectBook, { providers: [good, busy, paused], breaker }); const result = await match.matchBook(subjectBook, { providers: [good, busy, paused], breaker });
  assert.deepEqual(result.skipped, [], 'neither is left out however often it says so'); assert.equal(result.failures.length, 2);
  controller.abort(); for (let i = 0; i < 5; i++) await match.matchBook(subjectBook, { providers: [good, stopped], breaker, signal: controller.signal }); assert.equal((await match.matchBook(subjectBook, { providers: [good, stopped], breaker, signal: controller.signal })).skipped.length, 0, 'a stopped search blames nobody');
});
test('a source that is let through to try again reports back, so it is not held up for ever; a source that answers with no result is answering', async () => {
  let clock = 0; const breaker = createBreaker({ now: () => clock, base: 1000 }); let mode = 'fail', asked = 0;
  const flaky = fake('flaky', async () => { asked++; if (mode === 'fail') throw new Error('down'); return []; }), good = fake('good', async () => [hit('good')]);
  for (let i = 0; i < 3; i++) await match.matchBook(subjectBook, { providers: [good, flaky], breaker }); assert.equal((await match.matchBook(subjectBook, { providers: [good, flaky], breaker })).skipped[0], 'flaky');
  clock = 2000; mode = 'ok'; const probe = await match.matchBook(subjectBook, { providers: [good, flaky], breaker }); assert.deepEqual(probe.providers, ['good', 'flaky'], 'one book tries it'); assert.equal(asked, 4);
  const after = await match.matchBook(subjectBook, { providers: [good, flaky], breaker }); assert.deepEqual(after.providers, ['good', 'flaky'], 'and it is in again, though it found nothing'); assert.equal(asked, 5);
});
test('when every source is being left out the book is not "not found": nothing was asked, so the book is tried again at the next search', async () => {
  const breaker = createBreaker({ now: () => 0 }); const bad = fake('bad', async () => { throw new Error('down'); });
  for (let i = 0; i < 3; i++) await match.matchBook(subjectBook, { providers: [bad], breaker });
  const result = await match.matchBook(subjectBook, { providers: [bad], breaker }); assert.equal(result.matched, false); assert.deepEqual(result.providers, []); assert.deepEqual(result.skipped, ['bad']);
});

// ---------------------------------------------------------------------------------------------------- the matcher
function harness({ settings = {}, limits, hosts = {}, count = 12 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-speed-')), books = [], seen = new Map(), at = [];
  const config = { covers: false, keys: {}, amazonDomain: 'com', disabled: [], ...settings };
  http.setFetch(async url => {
    const host = new URL(url).host; seen.set(host, (seen.get(host) || 0) + 1); at.push([host, Date.now()]);
    const title = decodeURIComponent((/[?&](?:title|q|term|keywords|query|k)=([^&]+)/.exec(url) || [0, 'Unknown'])[1]).replace(/\s+Frank Herbert$/, '');
    if (hosts[host]) return hosts[host](url, title);
    if (host === 'openlibrary.org') return url.includes('/works/') ? respond({ description: 'A description of ' + title }) : respond({ docs: [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965 }] });
    return respond({ results: [], products: [], docs: [] });
  });
  for (let i = 1; i <= count; i++) books.push({ id: 'b' + i, title: 'Test Title Number ' + i, author: '', format: 'EPUB', genres: [] });
  let persisted = 0;
  const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist: () => { persisted++; }, logPath: () => path.join(dir, 'match.log'), settings: () => config, isOnline: () => true, findBook: id => books.find(book => book.id === id), limits });
  const wait = async () => { let most = 0; while (matcher.status().running) { most = Math.max(most, matcher.status().active); await sleep(5); } return most; };
  return { matcher, books, seen, at, wait, log: () => (fs.existsSync(path.join(dir, 'match.log')) ? fs.readFileSync(path.join(dir, 'match.log'), 'utf8') : ''), persisted: () => persisted, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const onlyOpenLibrary = ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'];
test('books are started while the sites\' queues are short: several at a time, more than two, and no more than the longest queue allows', async () => {
  http.setSpacing({ '*': 20 }); const wide = harness({ settings: { disabled: onlyOpenLibrary }, limits: { min: 2, max: 8, backlogMs: 5000 } });
  wide.matcher.run(wide.books, { reason: 'test' }); const most = await wide.wait();
  assert.ok(most >= 6 && most <= 8, 'up to eight at once while nothing queues: ' + most); assert.equal(wide.books.filter(book => book.metadata?.status === 'matched').length, 12); wide.done();
  http.setSpacing({ '*': 20, 'openlibrary.org': 150 }); const narrow = harness({ settings: { disabled: onlyOpenLibrary }, limits: { min: 2, max: 8, backlogMs: 400 } });
  narrow.matcher.run(narrow.books, { reason: 'test' }); const fewer = await narrow.wait();
  assert.ok(fewer >= 2 && fewer <= 5, 'a site that queues 150 ms a request holds the books back to about 400 ms of queue: ' + fewer); assert.equal(narrow.books.filter(book => book.metadata?.status === 'matched').length, 12); narrow.done();
  http.setSpacing({ '*': 20 }); const slim = harness({ settings: { disabled: onlyOpenLibrary }, limits: { min: 2, max: 2, backlogMs: 5000 } }); slim.matcher.run(slim.books, { reason: 'test' }); assert.ok(await slim.wait() <= 2, 'the most is the most'); slim.done();
});
test('a site that answers with a refusal each time is asked for the first books and then left alone; the log says so once, and the books are still matched by the others', async () => {
  http.setSpacing({ '*': 10 });
  const run = harness({ settings: { disabled: ['apple', 'audible', 'amazon', 'kobo', 'librofm'] }, count: 16, hosts: { 'www.goodreads.com': () => { throw new TypeError('fetch failed'); } }, limits: { min: 2, max: 3, backlogMs: 5000 } });
  run.matcher.run(run.books, { reason: 'test' }); await run.wait();
  assert.ok(run.seen.get('www.goodreads.com') <= 3 + 2, 'asked about three times (and a book or two that were already on their way): ' + run.seen.get('www.goodreads.com'));
  assert.equal(run.books.filter(book => book.metadata?.status === 'matched').length, 16, 'Open Library matched them all');
  const notes = run.log().split('\n').filter(line => /Goodreads is left out of the searches for 30 seconds: it did not answer three times in a row \(fetch failed\)/.test(line)); assert.equal(notes.length, 1, run.log());
  assert.deepEqual(run.matcher.status().skipping, ['Goodreads']); const firstLooks = (run.log().match(/FIRST LOOK/g) || []).length; assert.ok(firstLooks >= 1 && firstLooks < 16, 'the books after the site was left out have one look, not two: ' + firstLooks); run.done();
});
test('a new search asks every source again (the person pressed the button for a reason), and a book asked for by hand too', async () => {
  http.setSpacing({ '*': 10 }); let blocked = true;
  const run = harness({ settings: { disabled: ['apple', 'audible', 'amazon', 'kobo', 'librofm'] }, count: 6, hosts: { 'www.goodreads.com': () => { if (blocked) throw new TypeError('fetch failed'); return respond('<html></html>', { type: 'text/html' }); } }, limits: { min: 1, max: 1, backlogMs: 5000 } });
  run.matcher.run(run.books, { reason: 'test' }); await run.wait(); const first = run.seen.get('www.goodreads.com'); assert.deepEqual(run.matcher.status().skipping, ['Goodreads']);
  blocked = false; const more = [{ id: 'z1', title: 'Another One', author: '', format: 'EPUB', genres: [] }]; run.books.push(...more); run.matcher.run(more, { reason: 'test' }); await run.wait();
  assert.ok(run.seen.get('www.goodreads.com') > first, 'asked again in the new search'); assert.deepEqual(run.matcher.status().skipping, []);
  run.matcher.breaker.failure('goodreads', 'x'); run.matcher.breaker.failure('goodreads', 'x'); run.matcher.breaker.failure('goodreads', 'x'); assert.deepEqual(run.matcher.status().skipping, ['Goodreads']);
  const before = run.seen.get('www.goodreads.com'); await run.matcher.matchOne(run.books[0], { force: true }); assert.ok(run.seen.get('www.goodreads.com') > before, 'a book asked for by hand is looked up there too'); assert.deepEqual(run.matcher.status().skipping, []); run.done();
});
test('a book that every source left out is "not answered" (tried again at the next search), not "not found"', async () => {
  http.setSpacing({ '*': 10 });
  const run = harness({ settings: { disabled: ['apple', 'audible', 'amazon', 'kobo', 'librofm', 'goodreads'] }, count: 6, hosts: { 'openlibrary.org': () => { throw new TypeError('fetch failed'); } }, limits: { min: 1, max: 1, backlogMs: 5000 } });
  run.matcher.run(run.books, { reason: 'test' }); await run.wait();
  assert.deepEqual(run.books.map(book => book.metadata.status), ['failed', 'failed', 'failed', 'failed', 'failed', 'failed'], 'not "none": nobody was asked, or nobody answered');
  assert.ok(run.books.every(book => run.matcher.needsMatch(book)), 'all of them are looked up again at the next search');
  assert.match(run.log(), /NO ANSWER  "Test Title Number 1" — none of 1 source\(s\) answered \(fetch failed\)/); assert.match(run.log(), /NO ANSWER  "Test Title Number 4" — every source is being left out for now/);
  assert.equal(run.seen.get('openlibrary.org'), 3, 'asked for three books, and then left alone'); run.done();
});
// ---------------------------------------------------------------------------------------------------- the answers kept for the later look
test('the answers of the fast sources are kept while a search runs, for a while and not for ever, and a refusal is not kept', async () => {
  let clock = 0; const cache = match.createAnswerCache({ limit: 3, ttl: 1000, now: () => clock });
  cache.set('a', Promise.resolve(['A'])); cache.set('b', Promise.resolve(['B'])); cache.set('c', Promise.resolve(['C'])); assert.equal(cache.size, 3); assert.deepEqual(await cache.get('a'), ['A']);
  cache.set('d', Promise.resolve(['D'])); assert.equal(cache.get('a'), null, 'the oldest goes when there are too many'); assert.deepEqual(await cache.get('d'), ['D']); assert.equal(cache.size, 3);
  clock = 1500; assert.equal(cache.get('d'), null, 'an answer that is old is not given'); assert.equal(cache.size, 2);
  const failed = Promise.reject(new Error('down')); cache.set('x', failed); await failed.catch(() => {}); await sleep(5); assert.equal(cache.get('x'), null, 'a refusal is asked again');
  cache.clear(); assert.equal(cache.size, 0);
});
test('the later look is given the first look\'s answers: no source is asked twice for a book, the detail of a record is asked for once, and what is not a fast source is asked each time', async () => {
  const cache = match.createAnswerCache(); let asked = 0, details = 0, shop = 0;
  const fast = fake('fast', async () => { asked++; return [Object.assign(hit('fast'), { detail: async () => { details++; return { description: 'A long description of the book from the detail page.' }; } })]; }, { cacheable: true });
  const shopProvider = fake('shop', async () => { shop++; return [hit('shop')]; });
  const first = await match.matchBook(subjectBook, { providers: [fast], cache }), later = await match.matchBook(subjectBook, { providers: [fast, shopProvider], cache });
  assert.equal(asked, 1, 'asked once'); assert.equal(details, 1, 'the detail too'); assert.equal(first.description, later.description); assert.match(later.description, /long description/); assert.equal(shop, 1);
  await match.matchBook(subjectBook, { providers: [fast, shopProvider], cache }); assert.equal(asked, 1); assert.equal(shop, 2, 'a source that is not a fast one is asked each time');
  await match.matchBook({ ...subjectBook, author: 'Someone Else' }, { providers: [fast], cache }); assert.equal(asked, 2, 'another author is another question'); await match.matchBook({ ...subjectBook, isbn: '9780441013593' }, { providers: [fast], cache }); assert.equal(asked, 3, 'so is another ISBN');
  await match.matchBook(subjectBook, { providers: [fast] }); assert.equal(asked, 4, 'without the cache every look asks'); await match.matchBook(subjectBook, { providers: [fast], cache: null }); assert.equal(asked, 5);
  const keyed = fake('keyed', async () => { asked++; return [hit('keyed')]; }, { cacheable: true, needsKey: 'secret' }); const before = asked;
  await match.matchBook(subjectBook, { providers: [keyed], cache, keys: { secret: 'one' } }); await match.matchBook(subjectBook, { providers: [keyed], cache, keys: { secret: 'two' } }); assert.equal(asked - before, 1, 'the same question whichever key is in (the key is not in the cache\'s key)');
  const down = fake('down', async () => { asked++; throw new Error('HTTP 500'); }, { cacheable: true }); const base = asked; await match.matchBook(subjectBook, { providers: [down], cache }); await match.matchBook(subjectBook, { providers: [down], cache }); assert.equal(asked - base, 2, 'a refusal is asked again');
});
test('the first and the later look ask the fast sources for a book once between them, and the slow ones once', async () => {
  http.setSpacing({ '*': 5 }); const run = harness({ settings: { disabled: ['apple', 'audible', 'goodreads', 'kobo', 'librofm'] }, count: 5, hosts: { 'www.amazon.com': () => respond('<html>' + 'x'.repeat(3000) + '</html>', { type: 'text/html' }) }, limits: { min: 2, max: 3, backlogMs: 5000 } });
  run.matcher.run(run.books, { reason: 'test' }); await run.wait();
  assert.equal(run.at.filter(([host]) => host === 'openlibrary.org').length, 10, 'Open Library: the search and the detail of each book, once: ' + run.at.filter(([host]) => host === 'openlibrary.org').length); assert.equal(run.seen.get('www.amazon.com'), 5, 'the shop: once each'); run.done();
});
test('the sources of the later look are the shops and Apple\'s search; the others are asked first', () => {
  const later = providers.PROVIDERS.filter(provider => provider.later).map(provider => provider.id).sort(), fastOnes = providers.PROVIDERS.filter(provider => !provider.later).map(provider => provider.id).sort();
  assert.deepEqual(later, ['amazon', 'apple', 'goodreads', 'kobo', 'librofm']); assert.deepEqual(fastOnes, ['audible', 'comicvine', 'google', 'hardcover', 'openlibrary', 'ranobedb']);
  assert.deepEqual(providers.PROVIDERS.filter(provider => provider.cacheable).map(provider => provider.id).sort(), fastOnes, 'and their answers are kept');
  for (const host of ['www.amazon.com', 'www.amazon.co.uk', 'www.amazon.de', 'www.amazon.co.jp', 'www.goodreads.com', 'www.kobo.com', 'libro.fm', 'itunes.apple.com']) assert.equal(http.isLaterHost(host), true, host);
  for (const host of ['openlibrary.org', 'api.audible.com', 'api.audnex.us', 'www.googleapis.com', 'api.hardcover.app', 'ranobedb.org', 'comicvine.gamespot.com', 'covers.openlibrary.org', 'duckduckgo.com', 'www.audiobookcovers.com']) assert.equal(http.isLaterHost(host), false, host);
  for (const host of Object.values(providers.AMAZON_DOMAINS)) assert.equal(http.hostGap(host), 2500, host + ' is asked as slowly as amazon.com');
});
test('covers are chosen on the side, three at a time, and the looking at the books does not wait for them; a book asked for by hand has its cover chosen when it is returned', async () => {
  http.setSpacing({ '*': 5 }); let inFlight = 0, most = 0; const image = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(6000, 1)]);
  const run = harness({ settings: { covers: true, disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, count: 8, limits: { min: 4, max: 8, backlogMs: 5000 }, hosts: {
    'openlibrary.org': (url, title) => (url.includes('/works/') ? respond({ description: 'long enough description of ' + title }) : respond({ docs: [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 77, isbn: ['9780441013593'] }, { key: '/works/OL2W', title, author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 78 }] })),
    'covers.openlibrary.org': async () => { inFlight++; most = Math.max(most, inFlight); await sleep(60); inFlight--; return { ...respond(image, { type: 'image/jpeg' }), arrayBuffer: async () => image.buffer.slice(image.byteOffset, image.byteOffset + image.byteLength) }; } } });
  for (const book of run.books) book.firstPage = { words: 80, hasTitle: false, textSource: 'layer' };
  run.matcher.run(run.books, { reason: 'test' }); let sawRunningDone = false, mostCovers = 0;
  while (run.matcher.status().running || run.matcher.status().covers) { const status = run.matcher.status(); mostCovers = Math.max(mostCovers, status.covers); if (!status.running && status.covers > 0) sawRunningDone = true; await sleep(5); }
  assert.ok(most >= 2 && most <= 3, 'covers came down a few at a time: ' + most); assert.ok(mostCovers >= 6, 'the covers that wait are counted with the ones on their way: ' + mostCovers); assert.ok(sawRunningDone, 'the search was over while covers were still being chosen');
  assert.equal(run.books.filter(book => book.metadata.coverDecision?.choice === 'online').length, 8, 'every cover was chosen'); run.done();
  http.setSpacing({ '*': 5 }); const one = harness({ settings: { covers: true, disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, count: 1, hosts: { 'covers.openlibrary.org': () => ({ ...respond(image, { type: 'image/jpeg' }), arrayBuffer: async () => image.buffer.slice(image.byteOffset, image.byteOffset + image.byteLength) }) } });
  one.books[0].firstPage = { words: 80, hasTitle: false, textSource: 'layer' }; await one.matcher.matchOne(one.books[0], { force: true }); assert.ok(one.books[0].metadata.coverDecision, 'decided when matchOne returns'); one.done();
});
test('stopping a search drops the covers that have not been started: the books are picked up again by the window, which looks at the first pages', async () => {
  http.setSpacing({ '*': 5 }); const image = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(6000, 1)]);
  const run = harness({ settings: { covers: true, disabled: ['apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm'] }, count: 8, limits: { min: 8, max: 8, backlogMs: 5000 }, hosts: { 'covers.openlibrary.org': async () => { await sleep(80); return { ...respond(image, { type: 'image/jpeg' }), arrayBuffer: async () => image.buffer.slice(image.byteOffset, image.byteOffset + image.byteLength) }; }, 'openlibrary.org': (url, title) => (url.includes('/works/') ? respond({ description: 'long enough description of ' + title }) : respond({ docs: [{ key: '/works/OL1W', title, author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 77 }, { key: '/works/OL2W', title, author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 78 }] })) } });
  for (const book of run.books) book.firstPage = { words: 80, hasTitle: false, textSource: 'layer' };
  run.matcher.run(run.books, { reason: 'test' }); while (run.matcher.status().done < 8) await sleep(5); run.matcher.stop(); while (run.matcher.status().running || run.matcher.status().covers) await sleep(5);
  const decided = run.books.filter(book => book.metadata?.coverDecision?.choice === 'online').length; assert.ok(decided < 8 && decided >= 1, 'some covers were chosen, the queued ones were dropped: ' + decided); run.done();
});
test('the first looks are not held up by the shops\' queue: a shop that lets a request through every two seconds does not slow the first looks of eight books', async () => {
  http.setSpacing({ '*': 5, 'www.amazon.com': 2000 }); const run = harness({ settings: { disabled: ['apple', 'audible', 'goodreads', 'kobo', 'librofm'] }, count: 8, hosts: { 'www.amazon.com': () => respond('<html>' + 'x'.repeat(3000) + '</html>', { type: 'text/html' }) }, limits: { min: 2, max: 8, backlogMs: 5000 } });
  const started = Date.now(); run.matcher.run(run.books, { reason: 'test' }); while (run.matcher.status().done < 8) await sleep(5); const took = Date.now() - started;
  assert.ok(took < 1500, 'eight first looks in ' + took + ' ms while the shop needs 16 s'); run.matcher.stop(); while (run.matcher.status().running || run.matcher.status().covers) await sleep(5); run.done();
});

// ---------------------------------------------------------------------------------------------------- what main.cjs and the documents say
test('wired: the library file is written once a second at most while books are matched, and the README says how the search is paced', () => {
  const main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
  assert.ok(main.includes('createMetadataMatcher({ coverPathFor, persist: book => { if (book) metadataDirty.add(book); try { flushMetadataDirty(); }'), 'not after every book');
  assert.ok(readme.includes('several books at a time') && readme.includes('left out of the searches'), 'the README names the pace'); assert.ok(readme.includes('Each book is looked up twice: the first look asks the fast sources') && readme.includes('the later look asks every source'), 'and the two looks'); assert.ok(readme.includes('Covers are chosen on the side, three at a time'));
});
