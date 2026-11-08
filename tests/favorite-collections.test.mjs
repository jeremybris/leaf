// Run with: node --test
// Favorite collections and the reading orientation of many books (1.9.11), the computer that has the library: the rules (favorite-collections.cjs), the route that makes a collection a favorite, the route that changes the
// orientation of many books at once, and how both are wired into main.cjs (saved with the library, loaded safely, sent in the library reply for the profile that asks).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const model = require('../src/main/favorite-collections.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');

test('keys: "s:" and a series key, or "u:" and the id of a collection of the person\'s; anything else is no key', () => {
  assert.equal(model.cleanKey('s:batman'), 's:batman'); assert.equal(model.cleanKey('  u:cab12 '), 'u:cab12'); assert.equal(model.cleanKey('x:batman'), ''); assert.equal(model.cleanKey('s:'), ''); assert.equal(model.cleanKey(''), ''); assert.equal(model.cleanKey(5), ''); assert.equal(model.cleanKey(null), '');
  assert.equal(model.cleanKey('s:' + 'a'.repeat(318)).length, 320); assert.equal(model.cleanKey('s:' + 'a'.repeat(319)), '', 'a key of more than 320 characters');
  assert.deepEqual(model.sanitizeList(['s:a', 'u:b', 's:a', 'nope', 7, null, 's:c']), ['s:a', 'u:b', 's:c'], 'no key twice, none that is not one'); assert.deepEqual(model.sanitizeList('s:a'), []); assert.deepEqual(model.sanitizeList(undefined), []);
  assert.equal(model.sanitizeList(Array.from({ length: 2500 }, (_, i) => 's:k' + i)).length, 2000, 'a profile has 2000 at most');
});

test('what is saved: a list for each profile, those of a profile that is gone let go, empty lists not kept', () => {
  assert.deepEqual(model.sanitize({ leaf: ['s:a', 'junk'], p1: ['u:x'], gone: ['s:z'], empty: [] }, new Set(['leaf', 'p1', 'empty'])), { leaf: ['s:a'], p1: ['u:x'] });
  assert.deepEqual(model.sanitize({ leaf: ['s:a'] }), { leaf: ['s:a'] }, 'with no profiles named every list is kept'); assert.deepEqual(model.sanitize(null), {}); assert.deepEqual(model.sanitize([['s:a']]), {}); assert.deepEqual(model.sanitize('x'), {}); assert.deepEqual(model.sanitize({ leaf: 'no' }), {});
});

test('what a window is told: the profile\'s series; its collections of the person\'s only on the computer that has them and only while they exist', () => {
  const map = { leaf: ['s:batman', 'u:c1', 'u:gone'], p1: ['s:zelda'] }, ids = new Set(['c1', 'c2']);
  assert.deepEqual(model.listFor(map, 'leaf', { local: true, collectionIds: ids }), ['s:batman', 'u:c1']); assert.deepEqual(model.listFor(map, 'leaf', { local: false, collectionIds: ids }), ['s:batman'], 'another computer or a phone: series only');
  assert.deepEqual(model.listFor(map, 'p1', { local: true, collectionIds: ids }), ['s:zelda'], 'each profile has its own'); assert.deepEqual(model.listFor(map, 'nobody'), []); assert.deepEqual(model.listFor(null, 'leaf'), []);
  assert.deepEqual(model.listFor(map, 'leaf'), ['s:batman', 'u:c1', 'u:gone'], 'with no ids named none is let go');
});

test('making one a favorite or not: for the profile that asked, the list kept short and clean', () => {
  const map = {}, ids = new Set(['c1']);
  assert.deepEqual(model.set(map, 'leaf', 's:batman', true, { collectionIds: ids }), { list: ['s:batman'] }); assert.deepEqual(model.set(map, 'leaf', 'u:c1', true, { collectionIds: ids }), { list: ['s:batman', 'u:c1'] });
  assert.deepEqual(model.set(map, 'leaf', 's:batman', true, { collectionIds: ids }), { list: ['u:c1', 's:batman'] }, 'again: once, at the end'); assert.deepEqual(model.set(map, 'p1', 's:batman', true), { list: ['s:batman'] }); assert.deepEqual(map, { leaf: ['u:c1', 's:batman'], p1: ['s:batman'] });
  assert.deepEqual(model.set(map, 'leaf', 'u:c1', false, { collectionIds: ids }), { list: ['s:batman'] }); assert.deepEqual(model.set(map, 'leaf', 's:batman', false), { list: [] }); assert.deepEqual(map, { p1: ['s:batman'] }, 'an empty list is not kept');
  assert.match(model.set(map, 'leaf', 'u:nope', true, { collectionIds: ids }).error, /not there any more/); assert.match(model.set(map, 'leaf', 'junk', true).error, /Choose a collection/); assert.deepEqual(map, { p1: ['s:batman'] }, 'a refusal changes nothing');
  assert.deepEqual(model.set(map, 'leaf', 'u:nope', false, { collectionIds: ids }), { list: [] }, 'one that is gone can be taken off');
  const gone = { leaf: ['u:old', 's:keep'] }; assert.deepEqual(model.set(gone, 'leaf', 's:more', true, { collectionIds: ids }), { list: ['s:keep', 's:more'] }, 'the collections that are gone are let go on the way');
  const full = { leaf: Array.from({ length: 2000 }, (_, i) => 's:k' + i) }; assert.match(model.set(full, 'leaf', 's:one-more', true).error, /too many/); assert.equal(full.leaf.length, 2000); assert.deepEqual(model.set(full, 'leaf', 's:k5', true).list.length, 2000, 'one that is there already is moved, not added');
});

test('a series that is split apart is taken off every profile\'s list', () => {
  const map = { leaf: ['s:a', 's:b'], p1: ['s:a'], p2: ['u:c'] }; assert.equal(model.forget(map, 's:a'), map); assert.deepEqual(map, { leaf: ['s:b'], p2: ['u:c'] }); model.forget(map, 's:b'); assert.deepEqual(map, { p2: ['u:c'] });
});

// ---- the routes, cut out of main.cjs and run
function routes({ local = true, collections = ['c1'] } = {}) {
  const start = main.indexOf("web.put('/api/collections/split'"), end = main.indexOf('  // Collections the person makes'); assert.ok(start > 0 && end > start);
  const table = {}, web = {}; for (const method of ['get', 'post', 'put', 'delete']) web[method] = (path, handler) => { table[method.toUpperCase() + ' ' + path] = handler; };
  const state = { persisted: [], splitCollections: ['old'], favoriteCollections: {}, userCollections: collections.map(id => ({ id })) };
  new Function('web', 'localRequest', 'favoriteCollectionsModel', 'persist', 'state', 'homeProfile', 'let splitCollections = state.splitCollections, favoriteCollections = state.favoriteCollections, userCollections = state.userCollections;\n' + main.slice(start, end) + '\nstate.splits = () => splitCollections;')(
    web, () => local, model, (...args) => { state.persisted.push(args); }, state, 'leaf');
  const call = (key, body = {}) => { const res = { code: 200, json(value) { this.body = value; return this; }, status(code) { this.code = code; return this; } }; table[key]({ body }, res); return res; };
  return { call, state };
}

test('route: a collection is made a favorite or not, for the profile of the window; nothing is changed from another computer', () => {
  const r = routes();
  let res = r.call('PUT /api/favorite-collections', { key: 's:batman', favorite: true }); assert.equal(res.code, 200); assert.deepEqual(res.body, { favoriteCollections: ['s:batman'] }); assert.deepEqual(r.state.favoriteCollections, { leaf: ['s:batman'] }); assert.deepEqual(r.state.persisted, [[false]], 'saved, and the computers connected to this one are not told (they cannot see it)');
  res = r.call('PUT /api/favorite-collections', { key: 'u:c1' }); assert.deepEqual(res.body.favoriteCollections, ['s:batman', 'u:c1'], 'no "favorite" means on');
  res = r.call('PUT /api/favorite-collections', { key: 's:batman', favorite: false }); assert.deepEqual(res.body.favoriteCollections, ['u:c1']);
  res = r.call('PUT /api/favorite-collections', { key: 'u:gone', favorite: true }); assert.equal(res.code, 400); assert.match(res.body.error, /not there any more/); res = r.call('PUT /api/favorite-collections', { key: 'oops' }); assert.equal(res.code, 400);
  const other = routes({ local: false }); res = other.call('PUT /api/favorite-collections', { key: 's:batman', favorite: true }); assert.equal(res.code, 403); assert.match(res.body.error, /only be changed on the computer that has the library/); assert.deepEqual(other.state.favoriteCollections, {}); assert.equal(other.state.persisted.length, 0);
});

test('route: splitting a series apart takes its favorite away (it is not a collection any more) and says what is left; grouping it again does not bring it back', () => {
  const r = routes(); r.call('PUT /api/favorite-collections', { key: 's:batman', favorite: true }); r.call('PUT /api/favorite-collections', { key: 's:zelda', favorite: true });
  let res = r.call('PUT /api/collections/split', { key: 'batman', split: true }); assert.deepEqual(res.body.splitCollections, ['old', 'batman']); assert.deepEqual(res.body.favoriteCollections, ['s:zelda']); assert.deepEqual(r.state.favoriteCollections, { leaf: ['s:zelda'] });
  res = r.call('PUT /api/collections/split', { key: 'batman', split: false }); assert.deepEqual(res.body.splitCollections, ['old']); assert.deepEqual(res.body.favoriteCollections, ['s:zelda']);
  res = r.call('PUT /api/collections/split', { key: '', split: true }); assert.equal(res.code, 400);
});

// ---- the orientation of many books
function bulk({ local = true, books = {} } = {}) {
  const start = main.indexOf('  const bulkLayouts = new Set('), end = main.indexOf('  // The text font and size of a text book', start); assert.ok(start > 0 && end > start);
  const table = {}, web = {}; for (const method of ['get', 'post', 'put', 'delete']) web[method] = (path, handler) => { table[method.toUpperCase() + ' ' + path] = handler; };
  const calls = { persisted: [], wrote: 0, noted: [] };
  new Function('web', 'readingLayouts', 'localRequest', 'bookById', 'persist', 'remoteWrote', 'noteCopyChange', main.slice(start, end))(
    web, new Set(['single', 'single-height', 'single-width', 'single-fit', 'manga-single-fit', 'manga-single-height', 'manga-single-width', 'manga-single', 'reading-mode', 'manga-reading-mode', 'spread', 'spread-offset', 'manga', 'manga-offset', 'puzzle']), () => local, id => books[id], (...args) => calls.persisted.push(args), () => { calls.wrote++; }, book => calls.noted.push(book.id));
  const call = (body = {}) => { const res = { code: 200, json(value) { this.body = value; return this; }, status(code) { this.code = code; return this; } }; table['PUT /api/books/layout']({ body }, res); return res; };
  return { call, books, calls };
}

test('route: many books get the same orientation, saved once, the way one book\'s is (layoutSet, a newer layoutAt, the host told); a book that is not there is named, not an error', () => {
  const books = { a: { id: 'a', layout: 'single-fit', layoutSet: false, layoutAt: 0 }, b: { id: 'b', layout: 'manga', layoutSet: true, layoutAt: Date.now() + 100000 }, c: { id: 'c' } }, r = bulk({ books });
  const res = r.call({ layout: 'spread-offset', ids: ['a', 'b', 'a', 'gone', 'hdeadbeef12345678'] }); assert.equal(res.code, 200); assert.equal(res.body.layout, 'spread-offset');
  assert.deepEqual(res.body.updated.map(item => item.id), ['a', 'b']); assert.deepEqual(res.body.missing, ['gone', 'hdeadbeef12345678'], 'a book of a shared library is changed by the window, through the host');
  for (const id of ['a', 'b']) { assert.equal(books[id].layout, 'spread-offset'); assert.equal(books[id].layoutSet, true); }
  assert.ok(books.a.layoutAt > 0); assert.ok(books.b.layoutAt > Date.now() + 99999, 'newer than what it was (a clock that is ahead does not make the choice older)'); assert.equal(books.c.layout, undefined, 'a book that was not named is left');
  assert.deepEqual(r.calls.persisted, [[false]], 'saved once for both'); assert.equal(r.calls.wrote, 1); assert.deepEqual(r.calls.noted, ['a', 'b'], 'the host of a downloaded copy hears of each');
  assert.deepEqual(res.body.updated[0], { id: 'a', layout: 'spread-offset', layoutSet: true, layoutAt: books.a.layoutAt });
});

test('route: only the twelve layouts a person can choose (not Puzzle Book, not the old "single"), at least one book, from this computer only; a refusal changes nothing', () => {
  const books = { a: { id: 'a', layout: 'single-fit' } }, r = bulk({ books });
  for (const layout of ['single-fit', 'single-height', 'single-width', 'manga-single-fit', 'manga-single-height', 'manga-single-width', 'spread', 'spread-offset', 'manga', 'manga-offset', 'reading-mode', 'manga-reading-mode']) assert.equal(r.call({ layout, ids: ['a'] }).code, 200, layout);
  for (const layout of ['puzzle', 'single', 'continuous', 'nope', '', undefined, 5]) { const res = r.call({ layout, ids: ['a'] }); assert.equal(res.code, 400, String(layout)); assert.match(res.body.error, /supported page layout/); }
  const before = r.calls.persisted.length; for (const ids of [[], undefined, 'a', null]) { const res = r.call({ layout: 'manga', ids }); assert.equal(res.code, 400); assert.match(res.body.error, /No books were named/); }
  assert.equal(r.calls.persisted.length, before, 'a refusal saves nothing'); assert.deepEqual(r.call({ layout: 'manga', ids: ['nobody'] }).body, { layout: 'manga', updated: [], missing: ['nobody'] }); assert.equal(r.calls.persisted.length, before, 'no book changed: nothing saved');
  const kept = books.a.layout, away = bulk({ local: false, books }); const res = away.call({ layout: 'manga', ids: ['a'] }); assert.equal(res.code, 403); assert.match(res.body.error, /only be changed on the computer that has the library/); assert.equal(books.a.layout, kept, 'nothing changed'); assert.equal(away.calls.persisted.length, 0);
  const big = bulk({ books: Object.fromEntries(Array.from({ length: 6000 }, (_, i) => ['b' + i, { id: 'b' + i }])) }).call({ layout: 'manga', ids: Array.from({ length: 6000 }, (_, i) => 'b' + i) }); assert.equal(big.body.updated.length, 5000, 'at most 5000 books at once'); assert.equal(big.body.missing.length, 1000, 'and the others are named, not dropped without a word');
});

test('wired in main.cjs: required, declared, saved in the gap no test pins, loaded after the profiles are known and without being able to stop the load, sent for the profile that asks, taken off with the split; the routes are not in the list that other computers may use', () => {
  assert.match(main, /userCollectionsModel = require\('\.\/user-collections\.cjs'\), favoriteCollectionsModel = require\('\.\/favorite-collections\.cjs'\), /);
  assert.match(main, /\nlet favoriteCollections = \{\};/); assert.match(main, /profilesModel\.remove\(profiles, id\); delete profileStore\[id\]; delete favoriteCollections\[id\];/, 'the favorites of a profile that is deleted go with it'); assert.match(main, /folderNames, folderCovers, favoriteCollections, splitCollections, userCollections, duplicates, filterCache, hostConnection: hostConn\.persisted\(\), remoteFavorites: \[\.\.\.remoteFavorites\], books: catalog,/);
  assert.match(main, /if \(saved\.favoritesPerProfile !== true\) migrateFavoritesToProfiles\(\); favoriteCollections = favoriteCollectionsModel\.sanitize\(saved\.favoriteCollections, new Set\(profiles\.map\(item => item\.id\)\)\);/);
  assert.match(main, /favoriteCollections: favoriteCollectionsModel\.listFor\(favoriteCollections, local \? homeProfile : activeProfile, \{ local, collectionIds: new Set\(userCollections\.map\(item => item\.id\)\) \}\), splitCollections, userCollections: local \? userCollections : \[\], duplicates, filterCache \};/);
  assert.ok(main.indexOf("web.put('/api/collections/split'") < main.indexOf("web.put('/api/favorite-collections'") && main.indexOf("web.put('/api/favorite-collections'") < main.indexOf('// Collections the person makes'), 'before the routes of the collections of the person (which tests run on their own)');
  const gate = main.slice(main.indexOf('const accessGate'), main.indexOf('const accessGate') + 3000); assert.ok(!/favorite-collections|books\/layout/.test(gate), 'the gate refuses every write from another computer that is not listed: these are not');
  const foreign = main.slice(main.indexOf("for (const [method, route] of [['get', '/api/state']"), main.indexOf("for (const [method, route] of [['get', '/api/state']") + 600); assert.ok(!/favorite-collections|books\/layout/.test(foreign));
  assert.ok(main.includes("web.put('/api/books/layout', (req, res) => {") && main.indexOf("web.put('/api/book/:id/layout'") < main.indexOf("web.put('/api/books/layout'"), 'the route of one book is as it was, the new one comes after it');
});
