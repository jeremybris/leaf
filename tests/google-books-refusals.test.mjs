// Run with: node --test
// Google Books and its key. Google refuses a look-up with a JSON body that says why; Leaf reads it (Test says what to do, the search log says what happened),
// repeats a look-up that Google could not place ("unknownLocation") with the country named, and does not ask Google at all without a key (Google answers
// "quota exceeded" to every look-up without one: the allowance shared by key-less look-ups is zero).
// The two bodies marked "captured" are what www.googleapis.com answered on 2026-10-09; the others are written after Google's documented error forms.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const providers = require('../src/main/metadata/providers.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const respond = (body, status = 200, type = 'application/json') => ({ ok: status < 400, status, headers: { get: name => (name.toLowerCase() === 'content-type' ? type : null) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body) });
const requests = []; let handler = () => respond({ items: [] });
http.setFetch(async (url, options) => { requests.push({ url, options }); return handler(url, options); });
const reset = next => { requests.length = 0; providers.googleCountry.code = ''; handler = next || (() => respond({ items: [] })); };
const ctx = { title: 'Dune', author: 'Frank Herbert', authors: ['Frank Herbert'], isbn: '9780441013593', kind: 'book', keys: { google: 'G-KEY' }, amazonDomain: 'com' };

const CAPTURED_NO_KEY = { error: { code: 429, message: "Quota exceeded for quota metric 'Queries' and limit 'Queries per day' of service 'books.googleapis.com' for consumer 'project_number:624717413613'.", errors: [{ message: "Quota exceeded for quota metric 'Queries' and limit 'Queries per day' of service 'books.googleapis.com' for consumer 'project_number:624717413613'.", domain: 'global', reason: 'rateLimitExceeded' }], status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'RATE_LIMIT_EXCEEDED', domain: 'googleapis.com', metadata: { quota_metric: 'books.googleapis.com/default', quota_limit: 'defaultPerDayPerProject', quota_unit: '1/d/{project}', service: 'books.googleapis.com', quota_limit_value: '0', consumer: 'projects/624717413613', quota_location: 'global' } }, { '@type': 'type.googleapis.com/google.rpc.Help', links: [{ description: 'Request a higher quota limit.', url: 'https://cloud.google.com/docs/quotas/help/request_increase' }] }] } };
const CAPTURED_BAD_KEY = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', errors: [{ message: 'API key not valid. Please pass a valid API key.', domain: 'global', reason: 'badRequest' }], status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com', metadata: { service: 'books.googleapis.com' } }, { '@type': 'type.googleapis.com/google.rpc.LocalizedMessage', locale: 'en-US', message: 'API key not valid. Please pass a valid API key.' }] } };
const info = (reason, metadata = {}) => ({ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com', metadata: { service: 'books.googleapis.com', ...metadata } });
const failure = (code, status, message, reason, details = []) => ({ error: { code, message, errors: [{ message, domain: 'global', reason }], status, details } });
const DISABLED = failure(403, 'PERMISSION_DENIED', 'Books API has not been used in project 123456789012 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/books.googleapis.com/overview?project=123456789012 then retry. If you enabled this API recently, wait a few minutes for the action to propagate to our systems and retry.', 'accessNotConfigured', [{ '@type': 'type.googleapis.com/google.rpc.Help', links: [{ description: 'Google developers console API activation', url: 'https://console.developers.google.com/apis/api/books.googleapis.com/overview?project=123456789012' }] }, info('SERVICE_DISABLED', { consumer: 'projects/123456789012', containerInfo: '123456789012', activationUrl: 'https://console.developers.google.com/apis/api/books.googleapis.com/overview?project=123456789012', serviceTitle: 'Books API' })]);
const LOCATION = failure(403, 'PERMISSION_DENIED', 'Cannot determine user location for geographically restricted operation.', 'unknownLocation');
const API_BLOCKED = failure(403, 'PERMISSION_DENIED', 'Requests to this API books.googleapis.com method google.books.v1.volumes.list are blocked.', 'forbidden', [info('API_KEY_SERVICE_BLOCKED')]);
const REFERRER = failure(403, 'PERMISSION_DENIED', 'Requests from referer <empty> are blocked.', 'forbidden', [info('API_KEY_HTTP_REFERRER_BLOCKED')]);
const REFERRER_OLD = failure(403, 'PERMISSION_DENIED', 'There is a per-IP or per-Referer restriction configured on your API key and the request does not match these restrictions.', 'ipRefererBlocked');
const ANDROID = failure(403, 'PERMISSION_DENIED', 'Requests from this Android client application <empty> are blocked.', 'forbidden', [info('API_KEY_ANDROID_APP_BLOCKED')]);
const IP = failure(403, 'PERMISSION_DENIED', 'Requests from IP address 203.0.113.9 are blocked.', 'forbidden', [info('API_KEY_IP_ADDRESS_BLOCKED')]);
const USED_UP = failure(429, 'RESOURCE_EXHAUSTED', "Quota exceeded for quota metric 'Queries' and limit 'Queries per day' of service 'books.googleapis.com' for consumer 'project_number:123456789012'.", 'rateLimitExceeded', [info('RATE_LIMIT_EXCEEDED', { quota_limit_value: '1000', consumer: 'projects/123456789012' })]);
const OTHER = failure(403, 'PERMISSION_DENIED', 'The caller does not have permission', 'forbidden');

const problemOf = async (body, status) => { reset(() => respond(body, status)); try { await http.fetchJson('https://www.googleapis.com/books/v1/volumes?q=x'); } catch (error) { return providers.googleProblem(error); } throw new Error('no refusal'); };

test('a refusal is read from the JSON body Google sends with it: what it is, and the project when Google names one', async () => {
  const kinds = [[CAPTURED_NO_KEY, 429, 'quota'], [CAPTURED_BAD_KEY, 400, 'invalid'], [DISABLED, 403, 'disabled'], [LOCATION, 403, 'location'], [API_BLOCKED, 403, 'api'], [REFERRER, 403, 'referrer'], [REFERRER_OLD, 403, 'restricted'], [ANDROID, 403, 'app'], [IP, 403, 'ip'], [USED_UP, 429, 'quota'], [OTHER, 403, 'other']];
  for (const [body, status, kind] of kinds) { const problem = await problemOf(body, status); assert.equal(problem.kind, kind, body.error.message); assert.equal(problem.status, status); }
  assert.equal((await problemOf(DISABLED, 403)).project, '123456789012', 'the project the Books API is switched off in');
  assert.equal((await problemOf(CAPTURED_NO_KEY, 429)).quotaZero, true, 'an allowance of 0'); assert.equal((await problemOf(USED_UP, 429)).quotaZero, false);
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'Books API has not been used in project 987654321098 before or it is disabled.', 'forbidden'), 403)).kind, 'disabled', 'told by the words when the reason is missing');
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'Books API has not been used in project 987654321098 before or it is disabled.', 'forbidden'), 403)).project, '987654321098');
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'x', 'accessNotConfigured', [info('SERVICE_DISABLED', { containerInfo: '123/../../evil' })]), 403)).project, '', 'a project that is not a number is not taken');
  assert.equal((await problemOf(failure(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', 'badRequest'), 400)).kind, 'invalid', 'told by the words');
});
test('what is not Google\'s JSON is not read: pages, other bodies, errors that are not refusals', async () => {
  reset(() => respond('<html>Forbidden</html>', 403, 'text/html')); await assert.rejects(http.fetchJson('https://www.googleapis.com/x'), error => { assert.equal(error.body, '', 'a page is not kept'); assert.equal(providers.googleProblem(error), null); return true; });
  reset(() => respond('not json', 403)); await assert.rejects(http.fetchJson('https://www.googleapis.com/x'), error => { assert.equal(providers.googleProblem(error), null); return true; });
  reset(() => respond({ message: 'no error member' }, 403)); await assert.rejects(http.fetchJson('https://www.googleapis.com/x'), error => { assert.equal(providers.googleProblem(error), null); return true; });
  reset(() => respond([1, 2], 403)); await assert.rejects(http.fetchJson('https://www.googleapis.com/x'), error => { assert.equal(providers.googleProblem(error), null); return true; });
  assert.equal(providers.googleProblem(new Error('getaddrinfo ENOTFOUND')), null); assert.equal(providers.googleProblem(null), null); assert.equal(providers.googleProblem(undefined), null);
  reset(() => ({ ok: false, status: 500, headers: { get: () => 'application/json' }, text: async () => { throw new Error('closed'); } })); await assert.rejects(http.fetchJson('https://www.googleapis.com/x'), error => { assert.equal(error.status, 500); assert.equal(error.body, ''); return true; });
  reset(() => respond('x'.repeat(50000), 403)); await assert.rejects(http.fetchJson('https://www.googleapis.com/x'), error => { assert.equal(error.body.length, 8000, 'at most 8000 characters are kept'); return true; });
});

test('Test says why Google refused the key, and where to go: the Books API switched off (with the project), a key limited to other APIs, websites, apps or addresses, a key Google does not know, an allowance used up', async () => {
  const run = async (body, status) => { reset(() => respond(body, status)); return providers.testKey('google', 'G-KEY'); };
  const disabled = await run(DISABLED, 403);
  assert.equal(disabled.ok, false); assert.equal(disabled.final, true); assert.match(disabled.message, /^Google Books refused the key \(HTTP 403\)\. The Books API is switched off in the Google Cloud project 123456789012\. Switch it on, wait a minute or two/);
  assert.deepEqual(disabled.link, { url: 'https://console.cloud.google.com/apis/library/books.googleapis.com?project=123456789012', label: 'Switch On the Books API' }, 'the page that switches it on, for that project');
  const noProject = await run(failure(403, 'PERMISSION_DENIED', 'The Books API is off.', 'accessNotConfigured'), 403); assert.match(noProject.message, /the Google Cloud project that this key belongs to/); assert.equal(noProject.link.url, 'https://console.cloud.google.com/apis/library/books.googleapis.com');
  const api = await run(API_BLOCKED, 403); assert.match(api.message, /limited to other Google services than the Books API[^]*"API restrictions"/); assert.equal(api.link.url, 'https://console.cloud.google.com/apis/credentials');
  const referrer = await run(REFERRER, 403); assert.match(referrer.message, /limited to certain websites[^]*"Application restrictions" to None/);
  assert.match((await run(REFERRER_OLD, 403)).message, /limited to certain websites or internet addresses/); assert.match((await run(ANDROID, 403)).message, /limited to certain apps/); assert.match((await run(IP, 403)).message, /limited to certain internet addresses/);
  const bad = await run(CAPTURED_BAD_KEY, 400); assert.match(bad.message, /^Google Books refused the key \(HTTP 400\)\. Google does not recognize this key\./); assert.equal(bad.link.url, 'https://console.cloud.google.com/apis/credentials');
  const usedUp = await run(USED_UP, 429); assert.equal(usedUp.ok, false); assert.equal(usedUp.final, true); assert.match(usedUp.message, /^Google accepted the key, but says its allowance of look-ups is used up/, 'not a refused key'); assert.equal(usedUp.link, undefined);
  assert.match((await run(CAPTURED_NO_KEY, 429)).message, /^Google accepted the key, but the project it belongs to has a daily allowance of 0 look-ups/);
  const other = await run(OTHER, 403); assert.equal(other.message, 'Google Books refused the key (HTTP 403). Google said: The caller does not have permission.'); assert.equal(other.final, true);
  assert.equal((await run(failure(403, 'PERMISSION_DENIED', '', 'forbidden'), 403)).message, 'Google Books refused the key (HTTP 403). Google said nothing more about it.');
  for (const [body, status] of [[DISABLED, 403], [API_BLOCKED, 403], [REFERRER, 403], [CAPTURED_BAD_KEY, 400]]) assert.ok(!JSON.stringify(await run(body, status)).includes('G-KEY'), 'the key is not repeated in the answer');
});
test('Test: an answer that is no refusal (Google down, no connection, a page that is not JSON) is not taken for a refused key', async () => {
  reset(() => respond(failure(503, 'UNAVAILABLE', 'The service is currently unavailable.', 'backendError'), 503)); assert.match((await providers.testKey('google', 'G-KEY')).message, /^Google Books could not be reached \(HTTP 503\)\. Check the internet connection/);
  reset(() => { throw new Error('getaddrinfo ENOTFOUND www.googleapis.com'); }); const offline = await providers.testKey('google', 'G-KEY'); assert.equal(offline.ok, false); assert.match(offline.message, /could not be reached \(getaddrinfo ENOTFOUND/); assert.equal(offline.final, undefined, 'the line keeps asking to check the connection');
  reset(() => respond('<html>blocked</html>', 403, 'text/html')); assert.deepEqual(await providers.testKey('google', 'G-KEY'), { ok: false, message: 'Google Books refused the key (HTTP 403).' });
  reset(); assert.deepEqual(await providers.testKey('google', 'G-KEY'), { ok: true, message: 'Connected to Google Books with the key.' }); assert.deepEqual(await providers.testKey('google', '  '), { ok: false, message: 'Enter the API key first.' });
  assert.ok(requests[0].url.includes('&key=G-KEY') && requests[0].url.includes('isbn:9780441013593'), 'one small look-up with the key');
});

test('a refusal that only says that Google cannot place this computer is repeated with the country named, and the country is kept for the look-ups after', async () => {
  reset((url) => (url.includes('&country=') ? respond({ items: [{ id: 'x', volumeInfo: { title: 'Dune' } }] }) : respond(LOCATION, 403)));
  const first = await providers.testKey('google', 'G-KEY');
  assert.equal(first.ok, true); assert.equal(requests.length, 2, 'asked, refused, asked again'); assert.ok(!requests[0].url.includes('country=')); assert.match(requests[1].url, /&country=[A-Z]{2}&key=G-KEY$/);
  assert.match(first.message, /^Connected to Google Books with the key\. Google cannot tell where this computer is, so Leaf names the country \([A-Z]{2}\) in its look-ups\.$/); assert.match(providers.googleCountry.code, /^[A-Z]{2}$/);
  requests.length = 0; await providers.googleBooks.search(ctx); assert.equal(requests.length, 1, 'the next look-up names the country at once'); assert.match(requests[0].url, /&country=[A-Z]{2}&key=G-KEY$/);
  reset((url) => (url.includes('&country=US') ? respond({ items: [] }) : url.includes('&country=') ? respond(LOCATION, 403) : respond(LOCATION, 403)));
  const viaUs = await providers.testKey('google', 'G-KEY'); assert.equal(viaUs.ok, true, 'a country that Google also cannot take is followed by US'); assert.equal(providers.googleCountry.code, 'US');
});
test('when Google cannot place the computer even with a country named, the look-up fails with that reason (not forever: the next look-up asks again from the start)', async () => {
  reset(() => respond(LOCATION, 403));
  const test1 = await providers.testKey('google', 'G-KEY'); assert.equal(test1.ok, false); assert.match(test1.message, /^Google Books refused the key \(HTTP 403\)\. Google could not tell which country this computer is in, and refused the look-up even with a country named/); assert.equal(providers.googleCountry.code, '', 'a country that did not help is not kept');
  assert.ok(requests.length >= 2 && requests.length <= 3, 'the own country, and US: ' + requests.length);
  await assert.rejects(providers.googleBooks.search(ctx), error => { assert.equal(error.status, 403); assert.match(error.message, /^Google Books refused the look-up \(HTTP 403\): Google cannot tell where this computer is\.$/); return true; });
  reset((url) => (url.includes('&country=') ? respond(DISABLED, 403) : respond(LOCATION, 403)));
  const later = await providers.testKey('google', 'G-KEY'); assert.match(later.message, /The Books API is switched off/, 'a different refusal after the country is named is told as it is'); assert.equal(providers.googleCountry.code, '');
});

test('the look-ups of the search: Google is asked only with a key, the key goes on both requests, and a refusal reaches the search log with its reason', async () => {
  reset(); assert.ok(!providers.providersFor({ ...ctx, keys: {} }).some(provider => provider.id === 'google'), 'no key, no Google'); assert.ok(providers.providersFor(ctx).some(provider => provider.id === 'google'));
  await providers.googleBooks.search({ ...ctx, isbn: '', title: 'Dune' }); assert.equal(requests.length, 2, 'the title and author, then the title alone when nothing came'); assert.ok(requests.every(item => item.url.endsWith('&key=G-KEY')));
  for (const [body, status, wanted] of [[DISABLED, 403, /^Google Books refused the look-up \(HTTP 403\): the Books API is switched off for the key's project\.$/], [API_BLOCKED, 403, /the key is limited to other Google services/], [REFERRER, 403, /limited to certain websites/], [CAPTURED_BAD_KEY, 400, /\(HTTP 400\): the key is not valid\./], [USED_UP, 429, /\(HTTP 429\): the key's allowance of look-ups is used up\./], [OTHER, 403, /\(HTTP 403\): The caller does not have permission\./]]) {
    reset(() => respond(body, status)); await assert.rejects(providers.googleBooks.search(ctx), error => { assert.match(error.message, wanted); assert.equal(error.status, status); return true; });
  }
  reset(() => respond('<html>no</html>', 500, 'text/html')); await assert.rejects(providers.googleBooks.search(ctx), error => { assert.equal(error.status, 500); assert.match(error.message, /HTTP 500/); assert.ok(!error.message.includes('G-KEY') && !error.url.includes('G-KEY'), 'the key is not in the message'); return true; });
  reset(() => { throw new Error('fetch failed'); }); await assert.rejects(providers.googleBooks.search(ctx), /fetch failed/);
});

test('the key line in Settings: the explanation is the whole line, a link to Google\'s own pages only is added, and the key is told to be required', () => {
  const src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs');
  const start = src.indexOf('function renderKeyStatuses()'), end = src.indexOf('// "Connected: Hardcover', start); assert.ok(start > 0 && end > start);
  const render = new Function('$', 'state', 'keyTestResults', 'KEY_SOURCES', 'document', src.slice(start, end) + '\nreturn renderKeyStatuses;');
  const world = (tested, typed = 'G-KEY', saved = '') => {
    const status = { textContent: '', className: '', children: [], append(...items) { for (const item of items) this.children.push(item); } }, box = { value: typed };
    const elements = { 'metadata-key-google': box, 'metadata-key-status-google': status };
    const document = { createElement: tag => ({ tag }) };
    render(id => elements[id] || { value: '', textContent: '', className: '', append() {} }, { metadataSettings: { keys: { google: saved } } }, { google: tested }, [['google', 'Google Books', true]], document)();
    return status;
  };
  const refused = world({ key: 'G-KEY', ok: false, message: 'Google Books refused the key (HTTP 403). The Books API is switched off.', final: true, link: { url: 'https://console.cloud.google.com/apis/library/books.googleapis.com?project=1234567', label: 'Switch On the Books API' } });
  assert.equal(refused.textContent, 'Google Books refused the key (HTTP 403). The Books API is switched off.', 'no "Check the key and try again" after an explanation'); assert.equal(refused.className, 'settings-key-status bad');
  assert.equal(refused.children.length, 2); assert.equal(refused.children[0], ' '); assert.equal(refused.children[1].tag, 'a'); assert.equal(refused.children[1].href, 'https://console.cloud.google.com/apis/library/books.googleapis.com?project=1234567'); assert.equal(refused.children[1].target, '_blank'); assert.equal(refused.children[1].rel, 'noopener noreferrer'); assert.equal(refused.children[1].textContent, 'Switch On the Books API');
  for (const url of ['javascript:alert(1)//https://console.cloud.google.com/', 'https://evil.example/#https://console.cloud.google.com/', 'https://evil.example/apis', 'http://console.cloud.google.com/apis', 'javascript:alert(1)', 'https://console.cloud.google.com.evil.example/', '//console.cloud.google.com/']) assert.equal(world({ key: 'G-KEY', ok: false, message: 'm', final: true, link: { url, label: 'x' } }).children.length, 0, url + ' is not offered');
  assert.equal(world({ key: 'G-KEY', ok: false, message: 'Google could not be asked.' }).textContent, 'Google could not be asked. Check the key and try again.', 'a line without an explanation keeps asking to check the key');
  assert.equal(world({ key: 'G-KEY', ok: true, message: 'Connected to Google Books with the key.', link: { url: 'https://console.cloud.google.com/apis', label: 'x' } }).children.length, 0, 'no link on a connection');
  assert.equal(world({ key: 'OLD', ok: false, message: 'm', final: true, link: { url: 'https://console.cloud.google.com/apis', label: 'x' } }).children.length, 0, 'a result of another key is not shown');
  assert.equal(world(undefined, '').textContent, 'Not connected: Google Books needs a key.');
  assert.ok(src.includes("keyTestResults[id]={key,ok:!!result.ok,message:result.message||(result.ok?'Connected.':'The key was refused.'),final:!!result.final,link:result.link||null};"), 'what Test found, with its link, is kept');
  const block = html.match(/<div class="settings-key-source" data-source="google">[\s\S]*?<div class="settings-key-status" id="metadata-key-status-google"><\/div><\/div>/)[0];
  assert.ok(block.includes('<span class="settings-key-need">Key Required</span>') && !block.includes('optional') && !block.includes('Works without a key'));
  assert.ok(/Google no longer answers look-ups that come without a key/.test(block) && block.includes('"Application restrictions" on None'));
  assert.ok(main.includes("res.json(await metadataProviders.testKey(source, key))"), 'Test sends the whole result (the link too) to the window');
});
test('the README says what Test and the search do with Google Books and its key', () => {
  const readme = read('../docs/DETAILS.md');
  assert.ok(readme.includes('**Google Books** (an API key from Google Cloud; Google no longer answers look-ups that come without one, so without a key Google Books is left out of the searches)'));
  assert.ok(readme.includes('when Google Books refuses a key, the line says why') && readme.includes('403, unknownLocation') && readme.includes('is repeated with the country named'));
  assert.ok(!readme.includes('Google Books works without one'));
  assert.ok(readme.includes('Google Books, Hardcover and ComicVine need a key of yours') && readme.includes('no key is ever written into a message or the log') && readme.includes('a source that does not answer during a search is noted once per search in the metadata log'));
});
test('the link in the key line can be seen: the stylesheet colours it', () => {
  assert.ok(read('../src/renderer/style.css').includes('.settings-key-status a{color:var(--mint);text-decoration:underline}'));
});

test('a key is never put into an error, a message or a log: not in the address of a failed request, not in Google\'s own words', async () => {
  reset(() => respond('x', 403, 'text/plain'));
  for (const param of ['key', 'api_key', 'ttbkey', 'access_token', 'apikey']) await assert.rejects(http.fetchJson('https://h.example/x?q=1&' + param + '=SECRET123&z=2'), error => { assert.ok(!error.message.includes('SECRET123') && !error.url.includes('SECRET123'), param); assert.ok(error.message.endsWith(param + '=[key]&z=2') && error.url.endsWith(param + '=[key]&z=2'), error.message); return true; });
  await assert.rejects(http.fetchJson('https://h.example/x?key=SECRET123'), error => { assert.equal(error.message, 'HTTP 403 from https://h.example/x?key=[key]'); return true; });
  await assert.rejects(http.fetchJson('https://h.example/x?monkey=SECRET123'), error => { assert.ok(error.message.includes('monkey=SECRET123'), 'only the names of keys'); return true; });
  reset(() => respond('<html>no</html>', 403, 'text/html')); await assert.rejects(providers.googleBooks.search(ctx), error => { assert.ok(!error.message.includes('G-KEY'), error.message); assert.ok(error.message.includes('key=[key]')); return true; });
  const suspended = await problemOf(failure(403, 'PERMISSION_DENIED', "Consumer 'api_key:AIzaSyA" + 'B'.repeat(32) + "' has been suspended.", 'forbidden'), 403); assert.ok(!suspended.message.includes('AIza') && suspended.message.includes('[key]'), suspended.message);
  assert.ok(!JSON.stringify(await providers.testKey('google', 'G-KEY')).includes('AIza'));
});
test('only unknownLocation is repeated, and only once: no other refusal, and no refusal of a look-up that already named the country, costs more requests', async () => {
  for (const [body, status] of [[DISABLED, 403], [API_BLOCKED, 403], [REFERRER, 403], [CAPTURED_BAD_KEY, 400], [USED_UP, 429], [OTHER, 403], [CAPTURED_NO_KEY, 429]]) { reset(() => respond(body, status)); await providers.testKey('google', 'G-KEY'); assert.equal(requests.length, 1, body.error.message); }
  reset(() => respond(failure(403, 'PERMISSION_DENIED', 'forbidden for another reason', 'forbidden'), 403)); await providers.testKey('google', 'G-KEY'); assert.equal(requests.length, 1, 'not every 403');
  reset(() => respond(LOCATION, 403)); providers.googleCountry.code = 'US'; const named = await providers.testKey('google', 'G-KEY'); assert.equal(requests.length, 1, 'the country was named already: Google\'s answer is final'); assert.match(requests[0].url, /&country=US&key=G-KEY$/); assert.match(named.message, /refused the look-up even with a country named/);
});
test('the country that is named is that of this computer first, then US, and a language without a country gives US', async () => {
  const real = Intl.DateTimeFormat, countries = () => requests.map(item => /&country=([A-Z]{2})/.exec(item.url)?.[1] || '');
  try {
    Intl.DateTimeFormat = function () { return { resolvedOptions: () => ({ locale: 'de-DE' }) }; };
    reset(url => (url.includes('&country=US') ? respond({ items: [] }) : respond(LOCATION, 403))); assert.equal((await providers.testKey('google', 'G-KEY')).ok, true); assert.deepEqual(countries(), ['', 'DE', 'US']); assert.equal(providers.googleCountry.code, 'US');
    reset(url => (url.includes('&country=DE') ? respond({ items: [] }) : respond(LOCATION, 403))); assert.equal((await providers.testKey('google', 'G-KEY')).ok, true); assert.deepEqual(countries(), ['', 'DE']); assert.equal(providers.googleCountry.code, 'DE');
    Intl.DateTimeFormat = function () { return { resolvedOptions: () => ({ locale: 'zz' }) }; };
    reset(url => (url.includes('&country=US') ? respond({ items: [] }) : respond(LOCATION, 403))); assert.equal((await providers.testKey('google', 'G-KEY')).ok, true); assert.deepEqual(countries(), ['', 'US']);
    Intl.DateTimeFormat = function () { throw new Error('no locale'); };
    reset(url => (url.includes('&country=US') ? respond({ items: [] }) : respond(LOCATION, 403))); assert.equal((await providers.testKey('google', 'G-KEY')).ok, true); assert.deepEqual(countries(), ['', 'US']);
  } finally { Intl.DateTimeFormat = real; }
});
test('two look-ups at once on a computer Google cannot place: the one whose refusal comes after the other found the country is repeated with it, not failed', async () => {
  reset(async url => { if (url.includes('&country=')) { await sleep(5); return respond({ items: [{ id: 'ok', volumeInfo: { title: 'Dune' } }] }); } await sleep(url.includes('1111111111111') ? 5 : 900); return respond(LOCATION, 403); });
  const [a, b] = await Promise.all([providers.googleBooks.search({ ...ctx, isbn: '1111111111111' }), providers.googleBooks.search({ ...ctx, isbn: '2222222222222' })]);
  assert.equal(a.length, 1); assert.equal(b.length, 1, 'the slow one was repeated with the country the fast one found'); assert.match(providers.googleCountry.code, /^[A-Z]{2}$/);
  assert.ok(requests.filter(item => item.url.includes('2222222222222')).some(item => item.url.includes('&country=')));
});
test('the look-up that is repeated after another one found the country asks with that country first, not with its own guesses again', async () => {
  const real = Intl.DateTimeFormat;
  try {
    Intl.DateTimeFormat = function () { return { resolvedOptions: () => ({ locale: 'de-DE' }) }; };
    reset(async url => { if (url.includes('&country=US')) { await sleep(5); return respond({ items: [{ id: 'ok', volumeInfo: { title: 'Dune' } }] }); } await sleep(url.includes('1111111111111') || url.includes('&country=DE') ? 5 : 900); return respond(LOCATION, 403); });
    const [a, b] = await Promise.all([providers.googleBooks.search({ ...ctx, isbn: '1111111111111' }), providers.googleBooks.search({ ...ctx, isbn: '2222222222222' })]);
    assert.equal(a.length, 1); assert.equal(b.length, 1); assert.equal(providers.googleCountry.code, 'US', 'DE was refused, US was found');
    const slow = requests.filter(item => item.url.includes('2222222222222')).map(item => /&country=([A-Z]{2})/.exec(item.url)?.[1] || '');
    assert.deepEqual(slow, ['', 'US'], 'the slow look-up was repeated with US at once, without trying DE again');
  } finally { Intl.DateTimeFormat = real; }
});
test('the country that was found is on the second look-up of a search too', async () => {
  reset(url => (url.includes('&country=') ? respond({ items: [] }) : respond(LOCATION, 403)));
  await providers.googleBooks.search({ ...ctx, isbn: '', title: 'Dune' });
  assert.equal(requests.length, 3); assert.ok(!requests[0].url.includes('country=')); assert.ok(requests[1].url.includes('&country=') && requests[2].url.includes('&country='), 'the title alone is asked with the country at once');
});
test('a look-up of an ISBN that Google answers with no volume is asked once more with the plain digits; a title is asked once more with title and author', async () => {
  reset(url => respond(url.includes('q=isbn%3A') ? { items: [] } : { items: [{ id: 'g', volumeInfo: { title: 'Dune' } }] }));
  const found = await providers.googleBooks.search(ctx); assert.equal(found.length, 1); assert.equal(found[0].title, 'Dune');
  assert.equal(requests.length, 2); assert.ok(requests[0].url.includes('q=isbn%3A9780441013593&')); assert.ok(requests[1].url.includes('q=9780441013593&maxResults=8')); assert.ok(requests.every(item => item.url.endsWith('&key=G-KEY')));
  reset(() => respond({ items: [] })); assert.deepEqual(await providers.googleBooks.search(ctx), []); assert.equal(requests.length, 2, 'and not more than once');
  reset(url => respond(url.includes('intitle') ? { items: [] } : { items: [{ id: 'g', volumeInfo: { title: 'Dune' } }] })); assert.equal((await providers.googleBooks.search({ ...ctx, isbn: '', title: 'Dune' })).length, 1); assert.equal(requests.length, 2);
});
test('more of what Google says: a daily allowance and one for a short time, a key of AI Studio, a project named only in the details, the project on the Credentials page, a long message, a plain 500', async () => {
  const run = async (body, status) => { reset(() => respond(body, status)); return providers.testKey('google', 'G-KEY'); };
  const perMinute = failure(429, 'RESOURCE_EXHAUSTED', "Quota exceeded for quota metric 'Queries' and limit 'Queries per minute' of service 'books.googleapis.com'.", 'rateLimitExceeded', [info('RATE_LIMIT_EXCEEDED', { quota_limit: 'defaultPerMinutePerProject', quota_limit_value: '100' })]);
  assert.match((await run(perMinute, 429)).message, /^Google accepted the key, but says too many look-ups were made in a short time[^]*Wait a minute/); assert.match((await run(USED_UP, 429)).message, /used up[^]*once a day/);
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'Daily Limit Exceeded', 'dailyLimitExceeded'), 403)).kind, 'quota', 'the older form of a used up allowance is a 403'); assert.match((await run(failure(403, 'PERMISSION_DENIED', 'Daily Limit Exceeded', 'dailyLimitExceeded'), 403)).message, /used up/);
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'User Rate Limit Exceeded', 'userRateLimitExceeded'), 403)).kind, 'quota');
  assert.equal((await problemOf(failure(429, 'TOO_MANY', 'slow down', 'weird'), 429)).kind, 'quota', 'a 429 is a quota whatever it says');
  const aiStudio = failure(401, 'UNAUTHENTICATED', 'API keys are not supported by this API. Expected OAuth2 access token or other authentication credentials that assert a principal.', 'unauthorized', [info('CREDENTIALS_MISSING')]);
  assert.equal((await problemOf(aiStudio, 401)).kind, 'unsupported'); const unsupported = await run(aiStudio, 401); assert.match(unsupported.message, /^Google Books refused the key \(HTTP 401\)\. Google does not accept this kind of key for the Books API[^]*"AQ\."/); assert.equal(unsupported.link.url, 'https://console.cloud.google.com/apis/credentials');
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'No project is named in these words', 'accessNotConfigured', [info('SERVICE_DISABLED', { containerInfo: '555666777888' })]), 403)).project, '555666777888', 'from the details alone');
  const blockedInProject = failure(403, 'PERMISSION_DENIED', 'Requests to this API are blocked.', 'forbidden', [info('API_KEY_SERVICE_BLOCKED', { consumer: 'projects/123456789012' })]);
  assert.equal((await run(blockedInProject, 403)).link.url, 'https://console.cloud.google.com/apis/credentials?project=123456789012', 'the key of that project is opened'); assert.equal((await run(REFERRER, 403)).link.url, 'https://console.cloud.google.com/apis/credentials');
  assert.equal((await problemOf(failure(403, 'PERMISSION_DENIED', 'y'.repeat(1000), 'forbidden'), 403)).message.length, 300, 'at most 300 characters of Google\'s words');
  assert.equal((await problemOf(failure(400, 'INVALID_ARGUMENT', 'Invalid value at q', 'badRequest'), 400)).kind, 'other', 'a 400 about something else is not a bad key'); assert.equal((await run(failure(400, 'INVALID_ARGUMENT', 'Invalid value at q', 'badRequest'), 400)).message, 'Google Books refused the key (HTTP 400). Google said: Invalid value at q.');
  assert.match((await run(failure(500, 'INTERNAL', 'Internal error', 'backendError'), 500)).message, /^Google Books could not be reached \(HTTP 500\)/, 'a plain 500 is Google being down, not a refused key');
  reset(() => respond(failure(503, 'UNAVAILABLE', 'The service is currently unavailable.', 'backendError'), 503)); await assert.rejects(providers.googleBooks.search(ctx), error => { assert.equal(error.message, 'Google Books refused the look-up (HTTP 503): The service is currently unavailable.', 'one full stop, not two'); return true; });
});
