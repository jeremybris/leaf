// Run with: node --test
// 1.8.79: a heart (favorite) belongs to the profile that gave it, and a computer connected to a host keeps its profile's hearts in step with the host's (the host answers each computer as its profile).
// profiles.cjs, copy-sync.cjs and host-connection.cjs are tested as they are; the functions and the route of main.cjs are cut out of its text and run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const profilesModel = require('../src/main/profiles.cjs'), hostModule = require('../src/main/host-connection.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' is in main.cjs');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('no end for ' + name);
}
const lineOf = prefix => { const start = main.indexOf(prefix); assert.ok(start >= 0, prefix + ' is in main.cjs'); return main.slice(start, main.indexOf('\n', start)); };

// ---------------------------------------------------------------------------------------------------- the profile's own hearts
function world(active = 'leaf') {
  const body = [
    "let catalog = books, profileStore = {}, copyOwners = {}, activeProfile = active, swapDepth = 0, persistLater = null; const libraryPaths = ['/lib'], defaultReadingLayout = 'single-height', isPathInside = () => true, bookDefaultLayout = () => 'single-height'; const persisted = [];",
    'function persist(bump = true) { if (swapDepth) { persistLater = persistLater || { bump: false }; if (bump) persistLater.bump = true; return; } persisted.push(bump); }',
    functionSource('layoutFor'), lineOf('const isCopyRecord ='), functionSource('activateProfile'), functionSource('flushPersist'), functionSource('withProfile'),
    'return { activateProfile, withProfile, state: () => ({ catalog, profileStore, activeProfile }) };',
  ].join('\n');
  const books = [{ id: 'a', path: '/lib/A.pdf', favorite: true, favoriteAt: 50, progress: { value: 0, locator: null, page: 1 } }, { id: 'b', path: '/lib/B.pdf', favorite: false, progress: { value: 0, locator: null, page: 1 } }];
  return new Function('books', 'active', 'profilesModel', 'path', body)(books, active, profilesModel, path);
}
test('each profile has its own hearts: a heart given in one is not in the next, comes back with its profile, and a computer connected to this one is answered with the hearts of the profile it asks as', () => {
  const w = world(); const [a, b] = w.state().catalog;
  w.activateProfile('p1');
  assert.deepEqual([a.favorite, b.favorite, 'favoriteAt' in a], [false, false, false], 'a profile that gave no heart sees none');
  b.favorite = true; b.favoriteAt = 70;   // (the second profile hearts B)
  w.activateProfile('leaf');
  assert.deepEqual([a.favorite, a.favoriteAt, b.favorite], [true, 50, false], 'the first profile has its heart on A and none on B');
  assert.equal(w.withProfile('p1', () => [a.favorite, b.favorite, b.favoriteAt].join()), 'false,true,70', 'answered as the second profile: its hearts');
  assert.equal(w.withProfile('p1', () => { a.favorite = true; a.favoriteAt = 90; return a.favorite; }), true, 'a heart a computer gives as the second profile...'); assert.equal(a.favoriteAt, 50, '...is the second profile\'s: the first one\'s heart (and its time) is as it was');
  w.activateProfile('p1'); assert.deepEqual([a.favorite, a.favoriteAt], [true, 90], 'and the second profile has it');
});
test('hearts that the computer had before there were profiles go to every other profile once (nobody loses what they saw); a heart a profile already has is not touched; the profile that is active keeps its own; a copy keeps its own', () => {
  const run = (profiles, store, catalog, active) => { new Function('profiles', 'profileStore', 'catalog', 'activeProfile', lineOf('const isCopyRecord =') + '\n' + functionSource('migrateFavoritesToProfiles') + '\nmigrateFavoritesToProfiles();')(profiles, store, catalog, active); return store; };
  const profiles = [{ id: 'leaf' }, { id: 'p1' }, { id: 'p2' }], store = { p1: { fields: { x: { favorite: false, favoriteAt: 5 }, y: { progress: { page: 3 } } }, copies: [] } };
  const catalog = [{ id: 'x', favorite: true }, { id: 'y', favorite: true }, { id: 'z', favorite: false }, { id: 'c', favorite: true, markedUpFrom: '/lib/x.pdf' }];
  run(profiles, store, catalog, 'leaf');
  assert.equal(store.p1.fields.x.favorite, false, 'a heart taken back by that profile (it has a value) stays taken back'); assert.equal(store.p1.fields.y.favorite, true); assert.deepEqual(store.p1.fields.y.progress, { page: 3 }, 'what else it keeps is not touched');
  assert.deepEqual(Object.keys(store.p2.fields).sort(), ['x', 'y'], 'a profile that kept nothing gets every heart; a book without one (z) and a copy (c) get none');
});
test('wired: the hearts are saved with a flag, the move is made once on loading, the profile fields have them, and the host\'s hearts for a profile are the host\'s', () => {
  assert.ok(profilesModel.PROFILE_FIELDS.includes('favorite') && profilesModel.PROFILE_FIELDS.includes('favoriteAt'));
  assert.ok(main.includes('startOnLogin, favoritesPerProfile: true, openedFiles:') && main.includes('if (saved.favoritesPerProfile !== true) migrateFavoritesToProfiles();'));
  assert.ok(main.includes("'favoriteAt', 'layout', 'layoutSet', 'layoutAt', 'text', 'annotations', 'pageCount', 'firstPage'];") || main.includes("'favoriteAt', 'layout',"), 'a heart given while the scan ran is kept');
  assert.ok(main.includes("if (typeof body.favorite === 'boolean') { b.favorite = body.favorite; b.favoriteAt = Date.now(); noteCopyChange(b, req); if (b.favorite === true) colourOnHeart(b).catch(() => {}); }"), 'a heart given here has a time, and the host hears of it for a downloaded book (and the book is coloured whole, 1.8.87)');
  assert.ok(readme.includes('(1.8.79)') && /hearts/i.test(readme), 'the README says it');
});

// ---------------------------------------------------------------------------------------------------- the host keeps the heart of a profile
function hostRoute(books, { now = 1000000 } = {}) {
  const start = main.indexOf("  web.post('/api/book/:id/favorite', (req, res) => {"), end = main.indexOf('\n  });\n', start); assert.ok(start >= 0 && end > start, 'the route is in main.cjs');
  const log = { persisted: 0, wrote: 0, told: 0 }; let handler = null;
  const web = { post: (route, fn) => { assert.equal(route, '/api/book/:id/favorite'); handler = fn; } };
  const Fake = { now: () => now };
  new Function('web', 'bookById', 'persist', 'remoteWrote', 'noteCopyChange', 'Date', 'colourOnHeart', main.slice(start, end + 6))(web, id => books.find(book => book.id === id), () => { log.persisted++; }, () => { log.wrote++; }, () => { log.told++; }, Fake, async () => null);
  const call = (id, body) => { const res = { code: 200, json: null, status(code) { this.code = code; return this; }, sendStatus(code) { this.code = code; return this; } }; res.json = function (value) { this.body = value; return this; }; handler({ params: { id }, body }, res); return res; };
  return { call, log };
}
test('the host takes a heart (given or taken back) from a computer for the profile it asks as, the later change wins, a time in the future is cut, and the answer is the book', () => {
  const books = [{ id: 'aa', favorite: false }, { id: 'bb', favorite: true, favoriteAt: 500 }], host = hostRoute(books);
  let r = host.call('aa', { favorite: true, at: 900000 }); assert.deepEqual([r.code, r.body.favorite, r.body.favoriteAt], [200, true, 900000]); assert.equal(host.log.persisted, 1, 'written (and the library changes, so the other computers hear of it)'); assert.equal(host.log.wrote, 1, 'the host\'s own window is told');
  r = host.call('bb', { favorite: false, at: 400 }); assert.equal(books[1].favorite, true, 'an older change does not undo a newer one'); assert.equal(r.body.favorite, true, 'the answer says how it is'); assert.equal(host.log.persisted, 1);
  r = host.call('bb', { favorite: false, at: 600 }); assert.deepEqual([books[1].favorite, books[1].favoriteAt], [false, 600]);
  r = host.call('aa', { favorite: true, at: 900000 }); assert.equal(host.log.persisted, 3, 'the same heart at the same time: written again, harmless');
  host.call('aa', { favorite: false, at: 900000 }); assert.equal(books[0].favorite, true, 'at the same time a heart is not taken back (a heart is never lost)');
  host.call('aa', { favorite: false, at: 5 * 1000000 * 1000 }); assert.ok(books[0].favoriteAt <= 1000000 + 10 * 60 * 1000, 'a time far in the future is cut: it could not be undone for years');
  assert.equal(host.call('zz', { favorite: true }).code, 404); assert.equal(host.call('aa', { favorite: 'yes' }).code, 400); assert.equal(host.call('aa', {}).code, 400);
  assert.ok(main.includes("(?:open|progress|layout|text|page-count|annotations|read-time|annotated|metadata|favorite|colorize|colorize-page|colorize-book)$/.test(req.path)"), 'another computer may send it'); assert.ok(main.includes("['post', '/api/book/:id/favorite']]) web[method](route, foreignSync);"), 'as the profile it asks as');
  assert.ok(main.includes("books: catalog.length, profileFavorites: true, lexicon: true }));"), 'the ping tells a computer that connects that this host keeps hearts for each profile');
});

test('a heart given on this computer for a book of the host goes to the host (this profile\'s); a host that keeps none (an older Leaf) gets nothing and the heart stays here, as before', () => {
  const start = main.indexOf("          if (hostConn.supportsFavorites()) {   // the host keeps a heart for each profile"), tail = "persist(false); hostConn.isFavoriteChanged(); return res.json(hostConn.list().find(book => book.id === clientId) || {});", end = main.indexOf(tail, start) + tail.length; assert.ok(start > 0 && end > start);
  const piece = main.slice(start, end), run = async (supports, answer) => {
    const calls = [], remote = new Set(), listed = { id: 'hbb', favorite: false }, out = { code: 200 };
    const hostConn = { supportsFavorites: () => supports, bookCall: async (method, route, body) => { calls.push([method, route, body]); return answer; }, list: () => [listed], isFavoriteChanged() {} };
    const res = { json: value => { out.body = value; return out; } };
    const fail = (code, error) => { out.code = code; out.error = error; return out; };
    const result = await new Function('hostConn', 'req', 'res', 'fail', 'hostId', 'clientId', 'remoteFavorites', 'persist', 'Date', 'return (async () => {\n' + piece + '\n})();')(hostConn, { body: { favorite: true } }, res, fail, 'bb', 'hbb', remote, () => {}, { now: () => 777 });
    return { calls, remote, out, result };
  };
  return Promise.all([run(true, { status: 200, json: { id: 'hbb', favorite: true, favoriteAt: 777 } }), run(true, { status: 403, json: { error: 'no' } }), run(false, null)]).then(([ok, refused, old]) => {
    assert.deepEqual(ok.calls, [['POST', '/api/book/bb/favorite', { favorite: true, at: 777 }]], 'the heart is given to the host, with its time'); assert.equal(ok.out.body.favorite, true); assert.equal(ok.remote.size, 0, 'nothing is kept here');
    assert.equal(refused.out.code, 403, 'a host that refuses: the page is told (it takes its heart back)'); assert.equal(refused.remote.size, 0);
    assert.deepEqual(old.calls, [], 'an older host is not asked'); assert.deepEqual([...old.remote], ['bb'], 'the heart is kept here'); assert.equal(old.out.body.id, 'hbb');
  });
});
test('a copy that goes back gives its heart to the host (when it is connected and keeps hearts), else keeps it here; the hearts this computer kept for the host go to the host for every profile, once, and only what the host took is let go', async () => {
  const give = (supports, connected, copy) => { const remote = new Set(), sent = []; new Function('copy', 'hostConn', 'remoteFavorites', 'sendBackFavorite', 'sendBackProgress', 'copyOfThisHost', 'userCollectionsModel', 'userCollections', functionSource('giveBackToHost') + '\ngiveBackToHost(copy);')(copy, { supportsFavorites: () => supports, publicState: () => ({ status: connected ? 'connected' : 'offline' }), isFavoriteChanged() {} }, remote, async (hostId, c) => { sent.push([hostId, c.favorite]); }, async () => {}, () => true, { copyMembership() {} }, []); return { sent, remote }; };
  const copy = { id: 'c1', favorite: true, favoriteAt: 5, downloadedFrom: { id: 'dd', name: 'H' }, progress: null };
  assert.deepEqual(give(true, true, copy).sent, [['dd', true]], 'to the host'); assert.equal(give(true, true, copy).remote.size, 0);
  assert.deepEqual([...give(true, false, copy).remote], ['dd'], 'the host is away: kept here until it is back'); assert.deepEqual([...give(false, true, copy).remote], ['dd'], 'an older host: kept here, as before');
  const calls = [], remote = new Set(['b1', 'b2', 'gone']), host = { b1: 200, b2: 200 };
  const push = async (profiles, status) => { calls.length = 0; await new Function('profiles', 'remoteFavorites', 'hostConn', 'persist', 'notifyLibraryChanged', 'favoritesPushingBox', lineOf('let favoritesPushing = false;') + '\n' + functionSource('pushLegacyHostFavorites') + '\nreturn pushLegacyHostFavorites();')(profiles, remote, { supportsFavorites: () => true, publicState: () => ({ status: 'connected' }), list: () => [{ hostId: 'b1' }, { hostId: 'b2' }], profileCall: async (method, route, body, headers) => { calls.push([route, body, headers['X-Leaf-Profile'], decodeURIComponent(headers['X-Leaf-Profile-Name'])]); return { status: typeof status === 'function' ? status(route) : status, json: {} }; }, refresh: async () => 1 }, () => {}, () => {}); };
  await push([{ id: 'leaf', name: 'Leaf' }, { id: 'p1', name: 'Mom' }], 200);
  assert.deepEqual(calls.map(call => call[0] + ' ' + call[2]), ['/api/book/b1/favorite leaf', '/api/book/b1/favorite p1', '/api/book/b2/favorite leaf', '/api/book/b2/favorite p1'], 'every profile gets every heart that the host has'); assert.deepEqual(calls[0][1], { favorite: true, at: 1 }, 'at the time 1: a heart the host\'s person gave or took back since is never undone'); assert.equal(calls[1][3], 'Mom');
  assert.deepEqual([...remote], ['gone'], 'what the host took is let go; a heart of a book the host does not list (another host\'s, a gone book) stays');
  const again = new Set(['b1']); remote.clear(); for (const id of again) remote.add(id);
  await push([{ id: 'leaf', name: 'Leaf' }], 500); assert.deepEqual([...remote], ['b1'], 'a host that cannot be asked (an error): the hearts stay here for the next time');
});
test('the connection: a host that says it keeps hearts for each profile gives the heart of this computer\'s profile; an older host does not, and the hearts are kept here; a call can be made as another profile', async () => {
  const log = []; let hearts = true; const books = [{ id: 'aaaaaaaaaaaaaaaaaaaa', title: 'Dune', filename: 'Dune.pdf', format: 'PDF', favorite: true, favoriteAt: 33 }, { id: 'bbbbbbbbbbbbbbbbbbbb', title: 'Emma', filename: 'Emma.epub', format: 'EPUB', favorite: false }];
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const url = new URL(req.url, 'http://x'), send = (code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(body)); }; log.push([req.method, url.pathname, req.headers['x-leaf-profile'] || '']);
      if (url.pathname === '/api/remote/login') return send(200, { ok: true }, { 'Set-Cookie': 'leaf_session=s; Path=/' });
      if (url.pathname === '/api/remote/ping') return send(200, { ok: true, revision: 1, name: 'H', ...(hearts ? { profileFavorites: true } : {}) });
      if (url.pathname === '/api/state') return send(200, { libraryName: 'B', books });
      const m = /^\/api\/book\/([a-f0-9]+)\/favorite$/.exec(url.pathname); if (m && req.method === 'POST') { const book = books.find(b => b.id === m[1]), asked = JSON.parse(Buffer.concat(chunks).toString()); book.favorite = asked.favorite; book.favoriteAt = asked.at; return send(200, book); }
      send(404, {});
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const connect = async () => { const conn = hostModule.create({ now: Date.now, setTimer: () => ({ unref() {} }), clearTimer() {}, profile: () => ({ id: 'leaf', name: 'Leaf' }), isFavorite: id => id === 'bbbbbbbbbbbbbbbbbbbb' }); await conn.connect('http://127.0.0.1:' + server.address().port, 'x'); return conn; };
  try {
    let conn = await connect(); assert.equal(conn.supportsFavorites(), true);
    assert.deepEqual(conn.list().map(book => book.favorite), [true, false], 'the host\'s hearts for this profile, whatever this computer kept for itself');
    const reply = await conn.bookCall('POST', '/api/book/bbbbbbbbbbbbbbbbbbbb/favorite', { favorite: true, at: 44 }); assert.equal(reply.status, 200); assert.equal(reply.json.favorite, true); assert.equal(reply.json.favoriteAt, 44); assert.equal(conn.list()[1].favorite, true, 'the list is in step at once'); conn.isFavoriteChanged(); assert.equal(conn.list()[1].favorite, true, 'and the hearts kept here do not take over');
    log.length = 0; await conn.profileCall('POST', '/api/book/aaaaaaaaaaaaaaaaaaaa/favorite', { favorite: false, at: 99 }, { 'X-Leaf-Profile': 'p1', 'X-Leaf-Profile-Name': 'Mom' }); assert.equal(log.at(-1)[2], 'p1', 'a call as another profile names it'); log.length = 0; await conn.profileCall('GET', '/api/profiles'); assert.equal(log.at(-1)[2], 'leaf', 'the others are as this computer\'s profile'); conn.destroy();
    hearts = false; books[1].favorite = false; conn = await connect(); assert.equal(conn.supportsFavorites(), false); assert.deepEqual(conn.list().map(book => book.favorite), [false, true], 'an older host: the hearts kept here show, as before'); conn.destroy();
  } finally { server.close(); server.closeAllConnections?.(); }
});
