// Run with: node --test
// The search index of a comic (the lettering of every page, read by the text recognizer) is kept with the book only when every page could be read: a page that could not be fetched (a shared library that dropped for a moment) would otherwise
// be believed blank for good. The real function is cut out of reader.js and run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const source = reader.slice(reader.indexOf('async function buildComicSearchIndex('), reader.indexOf('async function buildEpubSearchIndex('));
assert.ok(source.startsWith('async function buildComicSearchIndex(generation)'), 'the function is where it is expected');

function setup({ pages = 4, lettering = i => 'page ' + i + ' words', cached = undefined, key = true } = {}) {
  const state = { kept: [], warnings: [], notices: [] };
  const factory = new Function('env', `
    let comicPages = env.comicPages, readerGeneration = 5; const currentBook = env.key ? { id: 'b1', bytes: 10, modified: 20 } : {}, COMIC_TEXT_VERSION = 2, comicLetteringCache = new Map();
    const { readerCacheKey, getReaderCache, setReaderCache, keepFinding, hostFinding, setSearchNotice, normalizeText, comicPageLettering, console } = env;
    ${source}
    return { build: buildComicSearchIndex, close: () => { readerGeneration = 6; } };`);
  const api = factory({
    key, comicPages: Array.from({ length: pages }, (_, i) => ({ name: i + '.jpg' })), readerCacheKey: (kind, book) => kind + ':' + book.id, getReaderCache: async () => cached, setReaderCache: (key_, value) => state.kept.push([key_, value]), keepFinding: (key_, value) => state.kept.push([key_, value]), hostFinding: async () => null,
    setSearchNotice: text => state.notices.push(text), normalizeText: text => String(text).toLowerCase(), console: { warn: (...a) => state.warnings.push(a.join(' ')) },
    comicPageLettering: async (i, flag, alive) => { assert.equal(alive(), true); const text = lettering(i); if (text instanceof Error) throw text; return text; },
  });
  return { api, state };
}

test('every page read: the index is kept with the book', async () => {
  const { api, state } = setup(); const index = await api.build(5);
  assert.deepEqual(index, { kind: 'comic', pages: ['page 0 words', 'page 1 words', 'page 2 words', 'page 3 words'] }); assert.deepEqual(state.kept, [['comic-text:b1', { version: 2, pages: index.pages }]]); assert.equal(state.warnings.length, 0);
});

test('a page that could not be read (its fetch failed): the index serves this session, with a blank for that page, and is NOT kept, so that the next session reads the pages again', async () => {
  const { api, state } = setup({ lettering: i => i === 2 ? new Error('The page could not be loaded') : 'text ' + i }); const index = await api.build(5);
  assert.deepEqual(index.pages, ['text 0', 'text 1', '', 'text 3'], 'the page is blank for now'); assert.deepEqual(state.kept, [], 'but not for good'); assert.equal(state.warnings.length, 1); assert.match(state.warnings[0], /page 3 could not be read for searching/);
  const all = setup({ lettering: () => new Error('down') }); assert.deepEqual((await all.api.build(5)).pages, ['', '', '', '']); assert.deepEqual(all.state.kept, []);
});

test('a comic with no lettering at all (nothing was read from any page) is not kept either, as before; a page that is merely blank among readable ones does not stop the index being kept', async () => {
  const none = setup({ lettering: () => '' }); await none.api.build(5); assert.deepEqual(none.state.kept, []);
  const some = setup({ lettering: i => i === 1 ? '' : 'words ' + i }); await some.api.build(5); assert.equal(some.state.kept.length, 1, 'page 2 has no lettering: that is not a failure');
});

test('without an identity for the book nothing is kept; a kept index of the right shape is used as it is; a book that was closed meanwhile has no index', async () => {
  const nameless = setup({ key: false }); assert.equal((await nameless.api.build(5)).pages.length, 4); assert.deepEqual(nameless.state.kept, []);
  const used = setup({ cached: { version: 2, pages: ['a', 'b', 'c', 'd'] } }); assert.deepEqual(await used.api.build(5), { kind: 'comic', pages: ['a', 'b', 'c', 'd'] }); assert.deepEqual(used.state.kept, []);
  const stale = setup({ cached: { version: 1, pages: ['a', 'b', 'c', 'd'] } }); assert.equal((await stale.api.build(5)).pages[0], 'page 0 words', 'an index of another version is made again');
  const closed = setup(); const run = closed.api.build(5); closed.api.close(); assert.equal(await run, null); assert.deepEqual(closed.state.kept, []);
});

test('the reader says it plainly: a page whose picture could not be fetched is not called undecodable, and the index is kept only without failures', () => {
  assert.ok(source.includes('let failed=0;') && source.includes('catch(error){failed++;') && source.includes('if(key&&!failed&&pages.some(Boolean))keepFinding('));
  assert.ok(reader.includes("missing.textContent='Page '+page+' could not be loaded ('"), 'the message fits a page that could not be fetched as well as one that could not be decoded'); assert.ok(!reader.includes("' could not be decoded ('"));
});
