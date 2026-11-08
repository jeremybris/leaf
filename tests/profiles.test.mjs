// Run with: node --test
// Profiles: the rules (src/main/profiles.cjs), the swap of what the catalog holds (cut out of main.cjs and run on a small library), the header a client sends to its host, and what the host lets another computer ask.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const profiles = require('../src/main/profiles.cjs'), hostModule = require('../src/main/host-connection.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html');

function functionSource(text, name) {
  const start = text.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is there');
  let depth = 0, i = text.indexOf('{', start), quote = null;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}
const lineOf = (text, start) => { const at = text.indexOf(start); assert.ok(at >= 0, start + ' is there'); return text.slice(at, text.indexOf('\n', at)); };

test('names, ids and the list: the default profile is always there, a name is clean and free, the last profile stays', () => {
  assert.equal(profiles.cleanName('  Mom \t  and\nDad '), 'Mom and Dad'); assert.equal(profiles.cleanName('x'.repeat(100)).length, profiles.MAX_NAME);
  assert.equal(profiles.initialOf('Leaf'), 'L'); assert.equal(profiles.initialOf('émile'), 'É'); assert.equal(profiles.initialOf('   '), 'L'); assert.equal(profiles.initialOf('😀 fun'), '😀');
  const list = profiles.sanitizeList([{ id: 'p1', name: 'Mom', createdAt: 5 }, { id: 'p1', name: 'again' }, { id: 'BAD ID', name: 'x' }, { id: 'p2', name: '' }, null]);
  assert.deepEqual(list.map(item => [item.id, item.name]), [['leaf', 'Leaf'], ['p1', 'Mom']], 'the default first, bad and repeated ones dropped');
  assert.equal(profiles.add(list, { name: 'mom' }).error, 'A profile named mom already exists.', 'names are free case-insensitively'); assert.match(profiles.add(list, { name: '  ' }).error, /Type a name/);
  const made = profiles.add(list, { name: 'Dad' }).profile; assert.ok(profiles.validId(made.id) && made.name === 'Dad');
  assert.equal(profiles.add(list, { id: 'p1', name: 'whatever' }, { adopt: true }).existed, true, 'a profile another computer has is not made twice');
  assert.equal(profiles.add(list, { id: 'p9', name: 'Dad' }, { adopt: true }).profile.name, 'Dad 2', 'a name that is taken gets a number when the profile comes from the other computer');
  assert.equal(profiles.remove(list, 'p1').profile.name, 'Mom'); const single = [{ id: 'leaf', name: 'Leaf' }]; assert.equal(profiles.remove(single, 'leaf').error, 'The last profile cannot be deleted.');
});

test('renaming: a person\'s rename always counts, a name sent by the other computer only when it is newer', () => {
  const list = profiles.sanitizeList([{ id: 'p1', name: 'Mom', renamedAt: 100 }]);
  assert.equal(profiles.rename(list, 'p1', 'Mama', 50, { force: false }).changed, false, 'older than what is here: ignored'); assert.equal(list[1].name, 'Mom');
  assert.equal(profiles.rename(list, 'p1', 'Mama', 200, { force: false }).changed, true); assert.equal(list[1].name, 'Mama'); assert.equal(list[1].renamedAt, 200);
  assert.equal(profiles.rename(list, 'leaf', 'Zed').changed, true); assert.equal(profiles.initialOf(list[0].name), 'Z', 'the letter follows the name of the default profile');
  assert.match(profiles.rename(list, 'leaf', 'mama').error, /already exists/); assert.match(profiles.rename(list, 'nope', 'x').error, /not there/);
});

test('matching the profiles of two computers: each gets what it lacks (but not what it deleted), the newer name wins', () => {
  const mine = profiles.sanitizeList([{ id: 'p1', name: 'Mom', renamedAt: 10 }, { id: 'p2', name: 'Kid', renamedAt: 0 }]);
  const theirs = [{ id: 'leaf', name: 'Leaf' }, { id: 'p1', name: 'Mama', renamedAt: 20 }, { id: 'p3', name: 'Dad' }, { id: 'p4', name: 'Gone' }];
  const plan = profiles.reconcile(mine, theirs, ['p4']);
  assert.deepEqual(plan.createLocal.map(item => item.id), ['p3'], 'Dad comes here; Gone was deleted here and stays so'); assert.deepEqual(plan.createRemote.map(item => item.id), ['p2'], 'Kid goes to the host');
  assert.deepEqual(plan.renameLocal.map(item => [item.id, item.name]), [['p1', 'Mama']]); assert.deepEqual(plan.renameRemote, []);
  const older = profiles.reconcile(mine, [{ id: 'leaf', name: 'Leaf' }, { id: 'p1', name: 'Old', renamedAt: 5 }, { id: 'p2', name: 'Kid' }], []);
  assert.deepEqual(older.renameRemote.map(item => item.name), ['Mom'], 'this computer\'s name is newer: the host is told'); assert.deepEqual(older.renameLocal, []);
});

test('the fields of a book that belong to a profile move out and in, and a profile that never read a book has it unread with the layout the book starts with', () => {
  const book = { id: 'b1', title: 'Dune', progress: { value: .5, page: 40, updatedAt: 9 }, status: 'Reading', layout: 'spread', layoutSet: true, annotations: [{ id: 1 }], lastOpenedAt: 7, readSeconds: 30, markedUpCopies: ['/x'], favorite: true };
  const kept = profiles.takeFields(book); assert.deepEqual(Object.keys(kept).sort(), ['annotations', 'favorite', 'lastOpenedAt', 'layout', 'layoutSet', 'markedUpCopies', 'progress', 'readSeconds', 'status'], 'the heart is the profile\'s own since 1.8.79');
  profiles.giveFields(book, null, { layout: 'manga' });
  assert.deepEqual([book.progress, book.status, book.layout, book.layoutSet, book.annotations, book.lastOpenedAt, book.readSeconds, 'markedUpCopies' in book, book.title, book.favorite], [{ value: 0, locator: null, page: 1 }, 'Unread', 'manga', false, [], 0, 0, false, 'Dune', false], 'what is shared (the title) stays; a profile that gave no heart has none');
  assert.equal(profiles.takeFields(book), null, 'nothing kept for a book that was not read');
  profiles.giveFields(book, kept, { layout: 'manga' }); assert.deepEqual([book.progress.page, book.layout, book.layoutSet, book.annotations.length, book.markedUpCopies, book.favorite], [40, 'spread', true, 1, ['/x'], true], 'and the heart comes back with the profile');
  assert.equal(profiles.isBlank({ progress: { value: 0, locator: null, page: 1 }, status: 'Unread' }), true); assert.equal(profiles.isBlank({ progress: { value: 0, read: true } }), false, 'a book marked read is not blank');
  assert.equal(profiles.isBlank({ favorite: true }), false, 'a heart is something'); assert.equal(profiles.isBlank({ favorite: false, favoriteAt: 5 }), false, 'a heart taken back at a time is something too (another computer may have to be told)'); assert.equal(profiles.isBlank({ favorite: false }), true);
});

function world(active = 'leaf') {
  const body = [
    "let catalog = books, profileStore = {}, copyOwners = {}, activeProfile = active, swapDepth = 0, persistLater = null; const libraryPaths = ['/lib'], defaultReadingLayout = 'single-height', isPathInside = () => true, bookDefaultLayout = () => 'manga'; const persisted = [];",
    'function persist(bump = true) { if (swapDepth) { persistLater = persistLater || { bump: false }; if (bump) persistLater.bump = true; return; } persisted.push(bump); }',
    functionSource(main, 'layoutFor'), lineOf(main, 'const isCopyRecord ='), functionSource(main, 'activateProfile'), functionSource(main, 'flushPersist'), functionSource(main, 'withProfile'),
    'return { activateProfile, withProfile, persist, state: () => ({ catalog, profileStore, copyOwners, activeProfile, persisted, swapDepth }) };',
  ].join('\n');
  const books = [
    { id: 'a', path: '/lib/A.pdf', title: 'A', progress: { value: .4, page: 4, updatedAt: 5 }, status: 'Reading', layout: 'spread', layoutSet: true, annotations: [], lastOpenedAt: 3, readSeconds: 20, markedUpCopies: ['/lib/A (with pen markings).pdf'] },
    { id: 'a2', path: '/lib/A (with pen markings).pdf', markedUpFrom: '/lib/A.pdf', title: 'A', progress: { value: .6, page: 6, updatedAt: 8 }, status: 'Reading' },
    { id: 'b', path: '/lib/B.pdf', title: 'B', progress: { value: 0, locator: null, page: 1 }, status: 'Unread', layout: 'single-height', layoutSet: false },
  ];
  return new Function('books', 'active', 'profilesModel', 'path', body)(books, active, profiles, path);
}

test('the catalog holds one profile at a time: the others\' progress, layouts and marked up copies wait in the store and come back whole', () => {
  const w = world(); const [a, , b] = w.state().catalog;
  w.activateProfile('p1');
  let s = w.state(); assert.equal(s.activeProfile, 'p1'); assert.deepEqual(s.catalog.map(book => book.id), ['a', 'b'], 'the copy leaves with the profile that made it');
  assert.deepEqual([a.progress.page, a.status, a.layout, a.layoutSet, a.annotations, 'markedUpCopies' in a, b.title], [1, 'Unread', 'manga', false, [], false, 'B'], 'a profile that never read it: unread, the layout books start with, no copies');
  assert.equal(s.copyOwners[path.resolve('/lib/A (with pen markings).pdf').toLowerCase()], 'leaf', 'the copy is recorded as the first profile\'s'); assert.equal(s.profileStore.leaf.copies.length, 1);
  a.progress = { value: .9, page: 9, updatedAt: 20 }; a.status = 'Finished';
  w.activateProfile('leaf'); s = w.state();
  assert.deepEqual(s.catalog.map(book => book.id).sort(), ['a', 'a2', 'b']); assert.deepEqual([a.progress.page, a.status, a.layout, a.markedUpCopies.length, s.catalog.find(book => book.id === 'a2').progress.page], [4, 'Reading', 'spread', 1, 6], 'the first profile has everything it had');
  assert.equal(s.profileStore.p1.fields.a.progress.page, 9, 'and the second one kept what it read'); assert.equal('leaf' in s.profileStore, false);
});

test('answering a computer as its profile: the profile is the catalog\'s for the answer only, and saving waits until the person\'s own profile is back', () => {
  const w = world(); const [a] = w.state().catalog;
  const seen = w.withProfile('p2', () => { a.progress = { value: .1, page: 2, updatedAt: 99 }; w.persist(false); w.persist(true); return { during: w.state().activeProfile, saved: w.state().persisted.length, depth: w.state().swapDepth }; });
  assert.deepEqual(seen, { during: 'p2', saved: 0, depth: 1 }, 'nothing is written while the other profile is in the catalog');
  const after = w.state(); assert.equal(after.activeProfile, 'leaf'); assert.equal(a.progress.page, 4, 'the person\'s own page is as it was'); assert.deepEqual(after.persisted, [true], 'written once, after, and as a change of the library');
  assert.equal(w.withProfile('p2', () => a.progress.page), 2, 'the other profile finds its own page again'); assert.equal(w.withProfile('leaf', () => 'same'), 'same');
  assert.throws(() => w.withProfile('p3', () => { throw new Error('boom'); }), /boom/); assert.equal(w.state().activeProfile, 'leaf', 'also when the answer fails'); assert.equal(w.state().swapDepth, 0);
});

test('wired: a copy belongs to the profile that made it, scans leave the others\' copies out, the library file keeps the others\' state, and the host answers each computer as its profile', () => {
  assert.ok(main.includes("copyOwners[profilesModel.ownerKey(target)] = activeProfile;"), 'a new copy is recorded for the profile that made it');
  assert.ok(main.includes("if (markedUp.isMarkedUpCopyName(entry.name) && profilesModel.ownerOf(copyOwners, full) !== activeProfile) continue;"));
  assert.ok(main.includes("function persist(bump = true) { if (swapDepth) { persistLater = persistLater || { bump: false }; if (bump) persistLater.bump = true; return; }") && main.includes("JSON.stringify({ profiles, activeProfile: homeProfile, profileStore, copyOwners, removedProfiles, libraryPath,"));
  for (const route of ["['get', '/api/state']", "['get', '/api/book/:id']", "['post', '/api/book/:id/progress']", "['put', '/api/book/:id/layout']", "['post', '/api/book/:id/read-time']"]) assert.ok(main.includes(route), route + ' is answered as the profile that asks');
  assert.ok(main.includes("for (const route of ['/api/book/:id/annotations']) web.put(route, foreignSpan);") && main.includes("express.raw({ type: () => true, limit: '1100mb' }), foreignSpan, async (req, res) => {"), 'the ones that write files hold the catalog for the whole request');
  assert.ok(main.includes("loadProfiles(saved); catalog = Array.isArray(saved.books)"), 'the profile the person chose is the one logged in to when the program starts');
  assert.ok(main.includes("profile: () => ({ id: homeProfile, name: profileName(homeProfile) })") && main.includes("onConnected: () => { try { hostCovers.kick(); } catch {} syncProfilesWithHost()"));
  const start = main.indexOf('function accessGate(req, res, next) {'), end = main.indexOf('\n}\n', start) + 2;
  const gate = new Function('localRequest', 'networkEnabled', 'networkLocalOnly', 'sharing', 'safeEqual', 'networkSession', main.slice(start, end + 1) + '\nreturn accessGate;')(() => false, true, false, { isPrivateAddress: () => true }, (a, b) => a === b, 'sess');
  const run = (method, route) => { const result = { next: false, status: 0 }, res = { status(code) { result.status = code; return this; }, json() { return this; }, send() { return this; }, sendStatus(code) { result.status = code; return this; } }; gate({ method, path: route, headers: { cookie: 'leaf_session=sess' }, socket: { remoteAddress: '192.168.1.5' } }, res, () => { result.next = true; }); return result; };
  assert.equal(run('POST', '/api/profiles').next, true); assert.equal(run('PUT', '/api/profiles/p1').next, true); assert.equal(run('GET', '/api/profiles').next, true);
  for (const [method, route] of [['POST', '/api/profiles/active'], ['DELETE', '/api/profiles/p1'], ['PUT', '/api/profiles/p1/x']]) assert.equal(run(method, route).status, 403, method + ' ' + route + ' is for the computer itself');
});

test('a client asks its host as its profile: the header goes with every call, the profiles are matched once connected', async () => {
  const seen = []; let logins = 0;
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const url = new URL(req.url, 'http://x'); seen.push([req.method, url.pathname, req.headers['x-leaf-profile'], decodeURIComponent(req.headers['x-leaf-profile-name'] || '')]);
      const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (url.pathname === '/api/remote/login') { logins++; res.setHeader('Set-Cookie', 'leaf_session=s1; Path=/'); return json(200, { ok: true }); }
      if (url.pathname === '/api/remote/ping') return json(200, { ok: true, revision: 1, name: 'Host' });
      if (url.pathname === '/api/state') return json(200, { libraryName: 'Host', books: [] });
      if (url.pathname === '/api/profiles') return json(200, { profiles: [{ id: 'leaf', name: 'Leaf' }], active: 'leaf' });
      json(404, {});
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let connected = 0, who = { id: 'p1', name: 'Mamá ✓' };
  const conn = hostModule.create({ profile: () => who, onConnected: () => { connected++; } });
  try {
    await conn.connect('127.0.0.1:' + server.address().port, 'ABCD1234');
    assert.ok(seen.length >= 3 && seen.every(([, , id, name]) => id === 'p1' && name === 'Mamá ✓'), 'login, ping and the list: all as the profile, the name travels in a form a header can hold');
    assert.equal(connected, 1, 'the profiles are matched once, when the connection is made');
    who = { id: 'leaf', name: 'Leaf' }; const reply = await conn.profileCall('GET', '/api/profiles'); assert.equal(reply.status, 200); assert.equal(seen.at(-1)[2], 'leaf', 'a profile that is chosen later is the one asked as');
  } finally { conn.destroy(); await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); }); }
});

test('the page: the letter is the first letter of the active profile\'s name, the menu is on the letter, and a profile is made, renamed, deleted and chosen from it', () => {
  assert.ok(html.includes('<button type="button" class="avatar" id="profile-btn"') && html.includes('<div id="profile-menu" class="profile-menu" role="menu" aria-label="Profiles" hidden></div>') && !html.includes('<span class="avatar">L</span>'));
  const initial = new Function(lineOf(src, 'const profileInitial=') + '\nreturn profileInitial;')();
  assert.deepEqual(['Leaf', 'Zed', 'émile', '', '   '].map(initial), ['L', 'Z', 'É', 'L', 'L']);
  for (const call of ["request('/api/profiles/active'", "request('/api/profiles',{method:'POST'", "{method:'PUT',body:JSON.stringify({name})}", "{method:'DELETE'}"]) assert.ok(src.includes(call), call);
  assert.ok(src.includes("function adoptProfiles(data){if(Array.isArray(data?.profiles)&&data.profiles.length){state.profiles=data.profiles;state.activeProfile=data.activeProfile||state.activeProfile;renderProfileButton();"), 'every answer about the library carries the profiles');
  assert.equal((src.match(/adoptProfiles\(data\)/g) || []).length >= 5, true);
});
