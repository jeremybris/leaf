// Run with: node --test
// One window for a library on another computer: the connection (src/main/host-connection.cjs) against a small real HTTP server that behaves like a host (PIN login, session cookie, ping, the
// library, a book file with byte ranges, progress, marked up copies), and how main.cjs and the page are wired to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hostModule = require('../src/main/host-connection.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), preload = read('../src/preload/preload.cjs'), readme = read('../docs/DETAILS.md');

// ---------------------------------------------------------------------------------------------------- a host
const BOOKS = [
  { id: 'aaaaaaaaaaaaaaaaaaaa', title: 'Dune', filename: 'Dune.pdf', format: 'PDF', path: 'D:\\Secret\\Dune.pdf', folder: 'Books', markedUpCopies: ['x'], markedUpFrom: 'y', progress: { value: .25 }, favorite: true },
  { id: 'bbbbbbbbbbbbbbbbbbbb', title: 'Emma', filename: 'Emma.epub', format: 'EPUB', path: 'D:\\Secret\\Emma.epub', folder: 'Books/Classics', progress: { value: 0 } },
];
function fakeHost({ pin = 'ABCD1234', books = BOOKS } = {}) {
  const host = { pin, session: 'sess-1', revision: 1, books: books.map(b => ({ ...b })), scans: 0, scanStatus: 200, found: [], log: [], uploads: [], fileBytes: Buffer.from('0123456789abcdefghij'), server: null, port: 0, sharing: true, name: 'Library on HOST', loginDelay: 0, stateStatus: 200, fileDelay: 0, aborted: [] };
  const cookieOk = req => (req.headers.cookie || '').includes('leaf_session=' + host.session);
  const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  const handler = (req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks), url = new URL(req.url, 'http://x'); host.log.push(req.method + ' ' + url.pathname);
      if (url.pathname === '/api/remote/login' && req.method === 'POST') {
        const answer = () => {
          if (!host.sharing) return json(res, 403, { error: 'Sharing is turned off on the host computer.' });
          if (JSON.parse(body.toString() || '{}').pin !== host.pin) return json(res, 401, { error: 'That PIN did not match.' });
          res.setHeader('Set-Cookie', 'leaf_session=' + host.session + '; Path=/; HttpOnly'); return json(res, 200, { ok: true });
        };
        return host.loginDelay ? void setTimeout(answer, host.loginDelay) : answer();
      }
      if (!cookieOk(req)) return json(res, 401, { error: 'Enter your library PIN to connect.' });
      if (url.pathname === '/api/scan' && req.method === 'POST') { host.scans++; if (host.scanStatus !== 200) return json(res, host.scanStatus, { error: 'no' }); host.books.push(...host.found.splice(0)); host.revision++; return json(res, 200, { ok: true, books: host.books.length }); }
      if (url.pathname === '/api/remote/ping') return json(res, 200, { ok: true, revision: host.revision, name: host.name, books: host.books.length });
      if (url.pathname === '/api/state') return host.stateStatus === 200 ? json(res, 200, { libraryName: 'Books', books: host.books }) : json(res, host.stateStatus, { error: 'broken' });
      const m = /^\/api\/book\/([a-f0-9]+)\/(\w[\w-]*)$/.exec(url.pathname);
      if (m) {
        const book = host.books.find(b => b.id === m[1]); if (!book) return json(res, 404, { error: 'no such book' });
        if (m[2] === 'file' && host.fileDelay) { const timer = setTimeout(() => { res.writeHead(200, { 'Content-Type': 'application/pdf' }); res.end(host.fileBytes); }, host.fileDelay); req.on('close', () => { if (!res.writableEnded) { clearTimeout(timer); host.aborted.push(url.pathname); } }); return; }
        if (m[2] === 'read-time' && req.method === 'POST') return json(res, 200, { id: book.id, readSeconds: 42 });
        if (m[2] === 'copy-open') return json(res, 200, { ...book, markedUpFrom: 'D:\\x.pdf' });
        if (m[2] === 'cover') { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' }); return res.end('JPEG'); }
        if (m[2] === 'file') { const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); if (range) { const a = Number(range[1]), z = range[2] ? Number(range[2]) : host.fileBytes.length - 1; res.writeHead(206, { 'Content-Type': 'application/pdf', 'Content-Range': 'bytes ' + a + '-' + z + '/' + host.fileBytes.length, 'Accept-Ranges': 'bytes' }); return res.end(host.fileBytes.subarray(a, z + 1)); } res.writeHead(200, { 'Content-Type': 'application/pdf', 'Accept-Ranges': 'bytes' }); return res.end(host.fileBytes); }
        if (m[2] === 'progress' && req.method === 'POST') { book.progress = { ...book.progress, ...JSON.parse(body.toString()), updatedAt: 99 }; return json(res, 200, book); }
        if (m[2] === 'open' && req.method === 'POST') { book.lastOpenedAt = 5; return json(res, 200, book); }
        if (m[2] === 'annotated' && req.method === 'POST') { host.uploads.push({ type: req.headers['content-type'], query: url.search, size: body.length }); return json(res, 200, { ok: true, name: book.title + ' (with pen markings).pdf' }); }
      }
      json(res, 404, { error: 'not found' });
    });
  };
  host.start = () => { host.server = http.createServer(handler); return new Promise(resolve => host.server.listen(host.port, '127.0.0.1', () => { host.port = host.server.address().port; resolve(host); })); };
  host.stop = () => new Promise(resolve => { host.server.close(() => resolve()); host.server.closeAllConnections?.(); });
  Object.defineProperty(host, 'url', { get: () => 'http://127.0.0.1:' + host.port });
  return host;
}

function client(overrides = {}) {
  const timers = [], events = { change: 0, persisted: [] }; let clock = 1000000;
  const conn = hostModule.create({
    now: () => clock, setTimer: (fn, ms) => { const t = { fn, ms, cleared: false, unref() {} }; timers.push(t); return t; }, clearTimer: t => { if (t) t.cleared = true; },
    onChange: () => { events.change++; }, persist: () => { events.persisted.push(conn.persisted()); }, ...overrides,
  });
  return { conn, timers, events, advance: ms => { clock += ms; }, pending: () => timers.filter(t => !t.cleared && !t.ran).at(-1) || null };
}
const running = []; const track = (...things) => { running.push(...things); return things[0]; };
test.afterEach(async () => { for (const thing of running.splice(0)) await (thing.destroy ? thing.destroy() : thing.stop()); });

// ---------------------------------------------------------------------------------------------------- addresses
test('an address is made into one the app can use (http or https, the port Leaf uses by default, nothing else)', () => {
  const n = hostModule.normalizeUrl;
  assert.equal(n('192.168.1.20'), 'http://192.168.1.20:47281'); assert.equal(n(' 203.0.113.4:5000 '), 'http://203.0.113.4:5000'); assert.equal(n('https://example.com/path?x=1#y'), 'https://example.com:47281');
  assert.equal(n('http://host.local:80'), 'http://host.local'); assert.equal(n(''), null); assert.equal(n('ftp://example.com'), null); assert.equal(n('http://user:pw@host'), null); assert.equal(n('http://'), null); assert.equal(n(undefined), null);
  assert.equal(hostModule.normalizePin(' ab-cd 12 34 '), 'ABCD1234'); assert.equal(hostModule.normalizePin(undefined), '');
});

test('an address that was saved comes back as it was saved, also one with the scheme\'s own port (":80", ":443"), so the connection (and the book that was open on it) is found again after a restart', () => {
  const n = hostModule.normalizeUrl;
  for (const typed of ['host.example:80', 'https://host.example:443', '203.0.113.4:47281', '203.0.113.4:5000', '192.168.1.20', 'http://[2001:db8::1]:47281', 'https://host.example']) {
    const first = client(); track(first.conn); first.conn.restore({ url: n(typed), name: 'X', pin: 'plain:ABCD1234' }); const kept = first.conn.persisted().url;
    const second = client(); track(second.conn); second.conn.restore({ url: kept, name: 'X', pin: 'plain:ABCD1234' });
    assert.equal(kept, n(typed), typed + ': what connecting saved is what is kept'); assert.equal(second.conn.persisted().url, kept, typed + ': saved twice, the same address (' + kept + ')'); assert.equal(second.conn.publicState().url, kept);
  }
  const portless = client(); track(portless.conn); portless.conn.restore({ url: n('host.example:80'), name: '', pin: 'plain:ABCD1234' }); assert.equal(portless.conn.publicState().url, 'http://host.example', 'a typed :80 stays port 80 after a restart');
  const bare = client(); track(bare.conn); bare.conn.restore({ url: '192.168.1.20', name: '', pin: 'plain:ABCD1234' }); assert.equal(bare.conn.publicState().url, 'http://192.168.1.20:47281', 'an address without a scheme (an old or hand-written file) is made one as before');
  const pathy = client(); track(pathy.conn); pathy.conn.restore({ url: 'http://host.example:47281/library?x=1#y', name: '', pin: 'plain:ABCD1234' }); assert.equal(pathy.conn.publicState().url, 'http://host.example:47281', 'only the address is kept, nothing after it');
  const bad = client(); track(bad.conn); bad.conn.restore({ url: 'ftp://host', name: '', pin: 'plain:ABCD1234' }); assert.equal(bad.conn.publicState().saved, false, 'not an address Leaf can use'); const creds = client(); track(creds.conn); creds.conn.restore({ url: 'http://user:pw@host:47281', name: '', pin: 'plain:ABCD1234' }); assert.equal(creds.conn.publicState().saved, false);
});

// ---------------------------------------------------------------------------------------------------- connecting
test('connecting: the PIN is checked, the books come back as this computer\'s own form, and the connection is remembered with the PIN sealed', async () => {
  const host = track(await fakeHost().start()), c = client({ seal: pin => 'sealed:' + pin, isFavorite: id => id === 'bbbbbbbbbbbbbbbbbbbb' }); track(c.conn);
  const state = await c.conn.connect(host.url.replace('http://', ''), ' abcd-1234 ');
  assert.equal(state.status, 'connected'); assert.equal(state.saved, true); assert.equal(state.name, 'Library on HOST'); assert.equal(state.books, 2);
  const [dune, emma] = c.conn.list();
  assert.equal(dune.id, 'haaaaaaaaaaaaaaaaaaaa'); assert.equal(dune.hostId, 'aaaaaaaaaaaaaaaaaaaa'); assert.equal(dune.remote, true); assert.equal(dune.hostName, 'Library on HOST'); assert.equal(dune.folder, 'Books', 'the folder the host keeps the book in is kept, as a name only');
  for (const secret of ['path', 'markedUpCopies', 'markedUpFrom']) assert.equal(secret in dune, false, secret + ' of the host is not kept');
  assert.equal(dune.favorite, false, 'the star is this computer\'s own, not the host\'s'); assert.equal(emma.favorite, true); assert.deepEqual(dune.progress, { value: .25 });
  const saved = c.conn.persisted(); assert.equal(saved.url, host.url); assert.equal(saved.pin, 'sealed:ABCD1234'); assert.equal(saved.name, 'Library on HOST'); assert.ok(c.events.persisted.length >= 1, 'saved with the library'); assert.ok(c.events.change >= 1, 'the window is told');
  assert.equal(c.conn.hasBook('haaaaaaaaaaaaaaaaaaaa'), true); assert.equal(c.conn.hasBook('aaaaaaaaaaaaaaaaaaaa'), false, 'only this computer\'s ids'); assert.equal(c.conn.hostIdOf('hbbbbbbbbbbbbbbbbbbbb'), 'bbbbbbbbbbbbbbbbbbbb'); assert.equal(c.conn.hostIdOf('bbbbbbbbbbbbbbbbbbbb'), null);
});

test('connecting with a wrong PIN, sharing off, or no host there: an understandable message, and nothing is remembered', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn);
  await assert.rejects(c.conn.connect(host.url, 'WRONG'), /PIN did not match/); assert.equal(c.conn.publicState().saved, false); assert.deepEqual(c.conn.list(), []); assert.equal(c.conn.persisted(), null);
  await assert.rejects(c.conn.connect(host.url, ''), /Enter the PIN/); await assert.rejects(c.conn.connect('', 'ABCD1234'), /Enter the address/);
  host.sharing = false; await assert.rejects(c.conn.connect(host.url, 'ABCD1234'), /Sharing is turned off/);
  const url = host.url; await host.stop(); await assert.rejects(c.conn.connect(url, 'ABCD1234'), /could not reach a library at/); assert.equal(c.conn.publicState().status, 'none'); assert.equal(c.conn.persisted(), null);
});

test('one host at a time: while there is a connection, connecting to another library is refused until it is erased', async () => {
  const one = track(await fakeHost().start()), two = track(await fakeHost({ pin: 'ZZZZ9999' }).start()), c = client(); track(c.conn);
  await c.conn.connect(one.url, 'ABCD1234');
  await assert.rejects(c.conn.connect(two.url, 'ZZZZ9999'), /connected to Library on HOST\. Disconnect from it first/);
  assert.equal(c.conn.persisted().url, one.url, 'still the first');
  c.conn.disconnect(); const state = await c.conn.connect(two.url, 'ZZZZ9999'); assert.equal(state.url, two.url);
});

test('disconnecting erases the connection, the PIN and the books, and tells the window', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234'); const before = c.events.change;
  const state = c.conn.disconnect();
  assert.deepEqual([state.saved, state.status, state.books], [false, 'none', 0]); assert.deepEqual(c.conn.list(), []); assert.equal(c.conn.persisted(), null); assert.equal(c.events.persisted.at(-1), null, 'saved as no connection'); assert.ok(c.events.change > before);
  assert.equal(c.conn.hasBook('haaaaaaaaaaaaaaaaaaaa'), false);
});

// ---------------------------------------------------------------------------------------------------- by itself
test('a connection that was made before connects again by itself at the next start, finding the host', async () => {
  const host = track(await fakeHost().start()), first = client(); track(first.conn); await first.conn.connect(host.url, 'ABCD1234'); const remembered = first.conn.persisted();
  const second = client(); track(second.conn); second.conn.restore(remembered);
  assert.equal(second.conn.publicState().status, 'none', 'restored, not yet started'); assert.deepEqual(second.conn.list(), []);
  second.conn.start(); assert.equal(second.conn.publicState().status, 'connecting'); await second.conn.tickNow();
  assert.equal(second.conn.publicState().status, 'connected'); assert.equal(second.conn.list().length, 2);
});

test('the internet goes away: after two failed checks the host\'s books are gone; when it comes back they are back, with no one touching anything', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  assert.equal(c.conn.list().length, 2); const port = host.port; await host.stop();
  await c.conn.tickNow(); assert.equal(c.conn.publicState().status, 'connected', 'one failed check is not yet "offline"'); assert.equal(c.pending().ms, 1500, 'it is checked again quickly');
  await c.conn.tickNow(); const state = c.conn.publicState();
  assert.equal(state.status, 'offline'); assert.deepEqual(c.conn.list(), [], 'no books of the host are shown'); assert.equal(c.conn.hasBook('haaaaaaaaaaaaaaaaaaaa'), false); assert.equal(c.conn.persisted().url, host.url, 'the connection itself is kept');
  const delays = []; for (let i = 0; i < 6; i++) { delays.push(c.pending().ms); await c.conn.tickNow(); } assert.deepEqual(delays, [3000, 6000, 12000, 24000, 30000, 30000], 'retries slow down to every 30 seconds and go on');
  assert.equal(host.port, port); await host.start();   // the host is reachable again (same address)
  c.conn.nudge(); assert.equal(c.pending().ms, 0); await c.conn.tickNow();
  assert.equal(c.conn.publicState().status, 'connected'); assert.equal(c.conn.list().length, 2, 'the books are back');
});

test('waking up or a network change makes it try at once instead of waiting', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234'); const url = host.url; await host.stop();
  await c.conn.tickNow(); await c.conn.tickNow(); assert.equal(c.conn.publicState().status, 'offline'); await c.conn.tickNow(); await c.conn.tickNow(); assert.equal(c.pending().ms, 12000);
  c.conn.nudge(); assert.equal(c.pending().ms, 0, 'tries now'); assert.ok(url);
});

test('a host that was restarted (it forgot the session) is signed in to again with the saved PIN, quietly', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  host.session = 'sess-2'; host.log.length = 0;
  await c.conn.tickNow(); assert.equal(c.conn.publicState().status, 'connected'); assert.ok(host.log.includes('POST /api/remote/login'), 'it signed in again'); assert.equal(c.conn.list().length, 2);
});

test('a host whose PIN changed: no hammering, the person is told and decides', async () => {
  const host = track(await fakeHost().start()), first = client(); track(first.conn); await first.conn.connect(host.url, 'ABCD1234'); const remembered = first.conn.persisted();
  host.pin = 'NEWPIN99'; const c = client(); track(c.conn); c.conn.restore(remembered); c.conn.start(); await c.conn.tickNow();
  const state = c.conn.publicState(); assert.equal(state.status, 'rejected'); assert.match(state.message, /PIN did not match/); assert.deepEqual(c.conn.list(), []); assert.equal(c.pending(), null, 'it does not try again by itself');
  assert.equal(c.conn.disconnect().status, 'none');
});

test('"Local network only": a host that is not on the home network is not connected to, now or at start-up', async () => {
  const host = track(await fakeHost().start()), c = client({ allowHost: async () => 'Local network only is on.' }); track(c.conn);
  await assert.rejects(c.conn.connect(host.url, 'ABCD1234'), /Local network only is on/); assert.equal(c.conn.persisted(), null);
  const d = client({ allowHost: async () => 'Local network only is on.' }); track(d.conn); d.conn.restore({ url: host.url, name: 'X', pin: 'plain:ABCD1234' }); d.conn.start(); await d.conn.tickNow();
  assert.equal(d.conn.publicState().status, 'blocked'); assert.deepEqual(d.conn.list(), []);
});

test('the list is fetched again only when the host says its library changed, and not more often than once a minute', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const stateCalls = () => host.log.filter(line => line === 'GET /api/state').length; assert.equal(stateCalls(), 1);
  await c.conn.tickNow(); assert.equal(stateCalls(), 1, 'nothing changed: only the cheap check');
  host.revision = 2; host.books.push({ id: 'cccccccccccccccccccc', title: 'New', filename: 'New.pdf', format: 'PDF' }); await c.conn.tickNow(); assert.equal(stateCalls(), 1, 'changed, but a minute has not passed');
  c.advance(hostModule.REFRESH_MIN_MS + 1); await c.conn.tickNow(); assert.equal(stateCalls(), 2); assert.equal(c.conn.list().length, 3); await c.conn.tickNow(); assert.equal(stateCalls(), 2, 'and then it is known');
});

// ---------------------------------------------------------------------------------------------------- what goes back and forth
function fakeRes() { const res = { code: 200, headers: {}, chunks: [], status(code) { this.code = code; return this; }, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, write(c) { this.chunks.push(Buffer.from(c)); return true; }, end(c) { if (c) this.chunks.push(Buffer.from(c)); this.ended = true; this.emit('finish'); }, handlers: {}, on(e, f) { (this.handlers[e] ||= []).push(f); return this; }, once(e, f) { return this.on(e, f); }, emit(e, ...a) { (this.handlers[e] || []).forEach(f => f(...a)); }, removeListener() { return this; } }; return res; }

test('progress and the rest are sent to the host and the answer comes back as this computer\'s book; the list is kept in step', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const reply = await c.conn.bookCall('POST', '/api/book/aaaaaaaaaaaaaaaaaaaa/progress', { value: 0.6, page: 12 });
  assert.equal(reply.status, 200); assert.equal(reply.json.id, 'haaaaaaaaaaaaaaaaaaaa'); assert.equal(reply.json.remote, true); assert.equal(reply.json.progress.value, 0.6); assert.equal('path' in reply.json, false);
  assert.equal(c.conn.list()[0].progress.value, 0.6, 'the list shows it without asking for everything again'); assert.equal(host.books[0].progress.value, 0.6, 'the host has it');
  const open = await c.conn.bookCall('POST', '/api/book/bbbbbbbbbbbbbbbbbbbb/open'); assert.equal(open.json.lastOpenedAt, 5);
  const missing = await c.conn.bookCall('POST', '/api/book/dddddddddddddddddddd/progress', { value: 1 }); assert.equal(missing.status, 404);
});

test('a book file is streamed with its byte ranges (what the reader needs); nothing is kept here', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const out = http.createServer((req, res) => { c.conn.pipe(req, res, '/api/book/aaaaaaaaaaaaaaaaaaaa/file').catch(error => { res.statusCode = 502; res.end(String(error.message)); }); }); await new Promise(r => out.listen(0, '127.0.0.1', r));
  const get = headers => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: out.address().port, path: '/', headers }, res => { const chunks = []; res.on('data', x => chunks.push(x)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() })); }).on('error', reject));
  const whole = await get({}); assert.equal(whole.status, 200); assert.equal(whole.body, '0123456789abcdefghij'); assert.equal(whole.headers['accept-ranges'], 'bytes');
  const part = await get({ Range: 'bytes=5-9' }); assert.equal(part.status, 206); assert.equal(part.body, '56789'); assert.equal(part.headers['content-range'], 'bytes 5-9/20');
  host.session = 'sess-9'; const again = await get({ Range: 'bytes=0-3' }); assert.equal(again.body, '0123', 'a session the host forgot is made again for the request');
  await new Promise(r => out.close(r));
});

test('a marked up copy is sent on to the host as it arrives; only the page\'s own cookie-less request is forwarded (no PIN or session leaves)', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const out = http.createServer(async (req, res) => { try { const reply = await c.conn.upload(req, '/api/book/aaaaaaaaaaaaaaaaaaaa/annotated?ext=pdf', req.headers['content-type']); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(reply)); } catch (error) { res.statusCode = 502; res.end(JSON.stringify({ error: error.message })); } }); await new Promise(r => out.listen(0, '127.0.0.1', r));
  const body = Buffer.alloc(300000, 7), answer = await new Promise((resolve, reject) => { const req = http.request({ host: '127.0.0.1', port: out.address().port, method: 'POST', headers: { 'Content-Type': 'application/pdf', 'Content-Length': body.length, Cookie: 'leaf_session=THE-PAGES-OWN' } }, res => { const chunks = []; res.on('data', x => chunks.push(x)); res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString()))); }); req.on('error', reject); req.end(body); });
  assert.equal(answer.status, 200); assert.equal(answer.json.ok, true); assert.deepEqual(host.uploads, [{ type: 'application/pdf', query: '?ext=pdf', size: 300000 }]);
  await new Promise(r => out.close(r));
});

test('a host that cannot be reached while a book is asked for is an error the caller can understand', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234'); await host.stop();
  await assert.rejects(c.conn.bookCall('POST', '/api/book/aaaaaaaaaaaaaaaaaaaa/progress', { value: 1 }), error => error.kind === 'unreachable' && /Could not reach/.test(error.message));
  assert.equal(c.conn.publicState().status, 'connected', 'one failure alone does not hide the books; the next check decides');
});

test('malformed answers from a host cannot add odd books: only well-formed ids are kept', async () => {
  const host = track(await fakeHost({ books: [...BOOKS, { id: '../etc', title: 'bad' }, { id: 'ZZZ', title: 'bad' }, null, { title: 'no id' }] }).start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  assert.deepEqual(c.conn.list().map(b => b.id), ['haaaaaaaaaaaaaaaaaaaa', 'hbbbbbbbbbbbbbbbbbbbb']);
});

// ---------------------------------------------------------------------------------------------------- the app and the page
test('wired in the app: one window, the host books are only ever for this computer\'s own window, books never go to the host, only progress and marked-up copies', () => {
  assert.doesNotMatch(main, /openRemoteLibrary|remoteLibraries|new BrowserWindow\(\{[^}]*persist:remote-libraries/, 'no second window');
  assert.match(main, /hostConnectionModule = require\('\.\/host-connection\.cjs'\)/); assert.match(main, /books: local \? clientBooks\(true\)\.concat\(hostBooksShown\(\)\) : clientBooks\(false\), hostConnection: local \? hostConn\.publicState\(\) : undefined,/, 'another computer reading this library never gets the books of the host');
  assert.match(main, /hostConnection: hostConn\.persisted\(\), remoteFavorites:/); assert.match(main, /hostConn\.restore\(saved\.hostConnection\);/); assert.match(main, /hostConn\.start\(\); powerMonitor\.on\('resume', \(\) => hostConn\.nudge\(\)\)/);
  assert.match(main, /web\.get\('\/api\/remote\/ping'/); assert.match(main, /if \(!localRequest\(req\)\) return res\.sendStatus\(404\);\s*const clientId/, 'the proxy is for this computer\'s window only');
  assert.match(main, /allowedWrite = \/\^\\\/api\\\/book\\\/\[a-f0-9\]\+\\\/\(\?:open\|progress\|layout\|text\|page-count\|annotations\|read-time\|annotated\|metadata\|favorite\|colorize\|colorize-page\|colorize-book\)\$\/\.test\(req\.path\)/, 'a connected computer may send its reading (the page, layout, text font and size, annotations, time read, hearts, the paintbrush), pages and (2.0.12) a book to be coloured, and marked-up copies to this library, nothing else');
  assert.match(main, /ipcMain\.handle\('leaf:connect-library', async \(_event, input, pin\)/); assert.match(main, /ipcMain\.handle\('leaf:disconnect-host'/); assert.match(preload, /disconnectHost: \(\) => ipcRenderer\.invoke\('leaf:disconnect-host'\)/);
  assert.match(main, /const annotatedReply = \(\) => \(\{ ok: true, name: path\.basename\(target\), \.\.\.\(localRequest\(req\) \? \{ library: libraryReply\(true\) \} : \{\}\) \}\);/, 'a computer that sends a copy is not told about the library');
  assert.match(main, /function persist\(bump = true\) \{ if \(swapDepth\) \{ persistLater = persistLater \|\| \{ bump: false \}; if \(bump\) persistLater\.bump = true; return; \} if \(persistTimer\) \{ clearTimeout\(persistTimer\); persistTimer = null; \} if \(bump\) libraryRevision\+\+;/); assert.match(main, /function persistSoon\(delay = 1000\) \{ libraryRevision\+\+;/, 'a cover saved by the Cover Scan is still a change of the library, at once, though the file is written a moment later');
  for (const route of ["web.post('/api/book/:id/open'", "web.put('/api/book/:id/layout'", "web.put('/api/book/:id/page-count'", "web.put('/api/book/:id/annotations'", "web.post('/api/book/:id/read-time'"]) assert.ok(/persist\(false\);|saveSoon\(\);/.test(main.split('\n').find(line => line.includes(route)) || ''), route + ' is not a change of the library (written at once, or a moment later by saveSoon, which does not change the revision either)');
  assert.ok(main.split('\n').find(line => line.includes("web.post('/api/book/:id/progress'"))?.includes('if (readState.isRead(b.progress) !== wasRead) persist(true); else saveSoon(1500);'), 'a reading position is not a change of the library, unless the book becomes read or unread (the check mark is shown on every computer)');
});

test('wired in the page: the connection form asks for a PIN, a connection replaces it with "Disconnect from host", the pencil is on host books too (1.9.40: their details go to the host), the books of the host are hidden when the connection goes', () => {
  assert.match(html, /id="host-pin"/); assert.match(html, /id="host-disconnect"[^>]*>Disconnect From Host</); assert.match(html, /id="host-library-tabs"/); assert.doesNotMatch(html, /id="recent-libraries"/);
  assert.ok(src.includes("$('host-connected').hidden=!saved;$('host-connect-form').hidden=saved;"), 'with a connection the form is not offered: one host at a time');
  assert.ok(src.includes("if((sharingStatus?.host||state.hostConnection)?.saved){error.textContent='Disconnect from the library this computer is connected to before connecting to another.';return;}"));
  assert.ok(src.includes("edit.hidden=!isLocalApp;") && src.includes("openFolder.hidden=!isLocalApp||!!book.remote||") && src.includes("remove.hidden=!isLocalApp||!!book.remote;"));
  assert.ok(src.includes("if(scopeRoot(state.view)==='host'&&state.hostConnection?.status!=='connected'){state.view='Home';"), 'a view of the host library (the tab, a folder or a collection opened from it) is left when the connection is gone');
  assert.ok(src.includes("const pending=state.books.filter(book=>!book.remote&&!book.audio&&!book.coverGenerated") && src.includes("async function metadataSweep() {\n  if(!isLocalApp||metadataWatch)return;") && read('../src/main/metadata/index.cjs').includes("if (book.remote) return false;"), 'this computer does not try to change the host\'s covers or details');
  assert.ok(src.includes("state.books=state.books.filter(book=>!book.remote);"), 'disconnecting takes the host\'s books off the screen at once');
  assert.ok(src.includes("syncPendingProgress();});"), 'progress kept while the host was out of reach is sent when it is back');
});

test('the README describes the single window and the connection rules', () => {
  assert.match(readme, /- One window for a library on another computer\. /); assert.match(readme, /Disconnect From Host/); assert.match(readme, /one library at a time/);
});

// ---------------------------------------------------------------------------------------------------- after the review
test('a short answer about a book (time read) does not replace the cached book with a stub, and keeps what it says', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const reply = await c.conn.bookCall('POST', '/api/book/aaaaaaaaaaaaaaaaaaaa/read-time', { seconds: 30 });
  assert.equal(reply.json.id, 'haaaaaaaaaaaaaaaaaaaa'); assert.equal(reply.json.readSeconds, 42);
  const [dune] = c.conn.list(); assert.equal(dune.title, 'Dune', 'still a whole book'); assert.equal(dune.format, 'PDF'); assert.equal(dune.progress.value, .25); assert.equal(dune.readSeconds, 42);
});

test('a copy that stands in for a book keeps the Marked up flag whichever way the host describes it', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const reply = await c.conn.bookCall('POST', '/api/book/aaaaaaaaaaaaaaaaaaaa/copy-open'); assert.equal(reply.json.markedUp, true, 'markedUpFrom on the host means markedUp here'); assert.equal('markedUpFrom' in reply.json, false);
  assert.equal(c.conn.list()[1].markedUp, false); assert.equal(c.conn.clientBook({ id: 'cccccccccccccccccccc', markedUp: true }).markedUp, true);
});

test('"Local network only" switched on: a host outside the home network is let go at once and waits until the option is off', async () => {
  let allowed = true; const host = track(await fakeHost().start()), c = client({ allowHost: async () => (allowed ? null : 'Local network only is on.') }); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  assert.equal(c.conn.list().length, 2); allowed = false; await c.conn.recheck();
  assert.equal(c.conn.publicState().status, 'blocked'); assert.deepEqual(c.conn.list(), []); assert.equal(c.conn.persisted().url, host.url, 'the connection is kept');
  allowed = true; c.conn.nudge(); await c.conn.tickNow(); assert.equal(c.conn.publicState().status, 'connected', 'and returns when the option is off again');
  await c.conn.recheck(); assert.equal(c.conn.publicState().status, 'connected', 'a host that is allowed is not touched');
});

test('while a connection is being made it is not yet a connection; Disconnect during it cancels it cleanly', async () => {
  const host = track(await fakeHost().start()); host.loginDelay = 300; const c = client(); track(c.conn);
  const attempt = c.conn.connect(host.url, 'ABCD1234'); await new Promise(r => setTimeout(r, 60));
  const during = c.conn.publicState(); assert.equal(during.saved, false, 'not "connected to" anything yet'); assert.equal(c.conn.persisted(), null, 'nothing half-made is saved');
  c.conn.disconnect(); await assert.rejects(attempt, /cancelled/);
  assert.deepEqual([c.conn.publicState().saved, c.conn.publicState().status], [false, 'none']); assert.deepEqual(c.conn.list(), []); assert.equal(c.conn.persisted(), null);
});

test('a list that cannot be fetched while the host answers its check is not tried again every second and a half for ever', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  host.stateStatus = 500; host.revision = 2; c.advance(hostModule.REFRESH_MIN_MS + 1);
  await c.conn.tickNow(); assert.equal(c.conn.publicState().status, 'connected'); assert.equal(c.pending().ms, 1500); await c.conn.tickNow();
  assert.equal(c.conn.publicState().status, 'offline', 'two failures in a row: it backs off like any other failure'); assert.ok(c.pending().ms >= 3000);
});

test('the page leaves before the host answers: the request to the host is stopped too; a cover is always checked with the host', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234'); host.fileDelay = 800;
  const out = http.createServer((req, res) => { c.conn.pipe(req, res, '/api/book/aaaaaaaaaaaaaaaaaaaa/' + (req.url === '/cover' ? 'cover' : 'file'), { revalidate: req.url === '/cover' }).catch(() => { res.statusCode = 502; res.end(); }); }); await new Promise(r => out.listen(0, '127.0.0.1', r));
  const request = http.get({ host: '127.0.0.1', port: out.address().port, path: '/file' }); request.on('error', () => {}); await new Promise(r => setTimeout(r, 200)); request.destroy(); await new Promise(r => setTimeout(r, 500));
  assert.deepEqual(host.aborted, ['/api/book/aaaaaaaaaaaaaaaaaaaa/file'], 'the host saw the request go away');
  const cover = await new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: out.address().port, path: '/cover' }, res => { res.resume(); res.on('end', () => resolve(res.headers)); }).on('error', reject));
  assert.equal(cover['cache-control'], 'no-cache', 'the host\'s one-day cache is not passed on (two hosts can use the same ids)');
  await new Promise(r => out.close(r));
});

test('the address of this computer itself is not accepted as a host', () => {
  const start = main.indexOf('function ownAddress(url) {'), end = main.indexOf('\n}\n', start) + 2; assert.ok(start > 0 && end > start);
  const os = require('node:os'), own = Object.values(os.networkInterfaces()).flat().find(entry => entry && entry.family === 'IPv4' && !entry.internal);
  const check = new Function('os', 'serverPort', main.slice(start, end + 1) + '\nreturn ownAddress;')(os, 47392);
  assert.equal(check('http://127.0.0.1:47392'), true); assert.equal(check('http://localhost:47392'), true); assert.equal(check('http://[::1]:47392'), true); assert.equal(check('http://127.0.0.1:47391'), false, 'another program on this computer is a different thing');
  assert.equal(check('http://' + os.hostname() + ':47392'), true); if (own) assert.equal(check('http://' + own.address + ':47392'), true, 'its own address on the network');
  assert.equal(check('http://203.0.113.4:47392'), false); assert.equal(check('nonsense'), false);
});

test('wired after the review: list answers keep every book, the filter cache never holds host ids, copies keep their star and collections, uploads cannot collide or time out', () => {
  assert.match(main, /books: clientBooks\(true\)\.concat\(hostBooksShown\(\)\), folderCoverUrls: folderCoverUrlMap\(\) \}\);/, 'renaming a folder does not drop the host\'s books from the page');
  assert.match(main, /\.map\(String\)\.filter\(value => !\/\^h\[a-f0-9\]\{8,64\}\$\/\.test\(value\)\)\.slice\(0, 100000\)/, 'the filter cache is this library\'s');
  assert.doesNotMatch(main, /hostConn\.recheck\(\)/, 'nothing lets go of a library any more when the connection is chosen (1.9.23): any address may be used');
  assert.match(main, /candidate\.requestTimeout = 0;/); assert.match(main, /await fsp\.link\(temp, target\); break;/); assert.match(main, /const temp = target \+ '\.' \+ crypto\.randomBytes\(4\)\.toString\('hex'\) \+ '\.saving';/);
  assert.match(main, /res\.json\(\{ \.\.\.annotatedReply\(\), id: idFor\(target\) \}\);/);
  assert.match(main, /const kept = await keepHostMarkedUpCopy\(clientId, req\.body, String\(req\.query\.ext \|\| ''\)\.toLowerCase\(\)\.replace\(\/\[\^a-z0-9\]\/g, ''\)\.slice\(0, 5\)\);/);
  assert.match(main, /function remoteWrote\(req\) \{ if \(localRequest\(req\)\) return;/); assert.match(main, /\{ revalidate: kind === 'cover' \}/);
  assert.ok(src.includes("const paletteFor = book => 'palette-' + ((parseInt(String(book.hostId || book.id).slice(0, 2), 16) || 0) % 6 + 1);"));
  assert.ok(src.includes("function requestPageCount(book,bulk=false,streamed=false){if(book.audio)return;if(bulk&&book.remote&&!streamed)return;") && src.includes(".catch(()=>{if(book.remote)pageCountRetryAt.set(book.id,Date.now()+600000);else pageCountFailed.add(book.id);"), 'a shared library\'s books are counted for a filter (streamed) and when they come into view, not for an order; a count that fails is tried again after ten minutes');
  assert.ok(src.includes("$(id).disabled=!!book.remote;$('save-details').hidden=!!book.remote;$('identify-btn').hidden=!!book.remote;"), 'the details of a host book are read-only');
});

// ---------------------------------------------------------------------------------------------------- "Scan library" on the client scans the host too
test('"Scan library" on the client has the host scan its folders: the host is asked once and its new books are in the client\'s list at once', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn); await c.conn.connect(host.url.replace('http://', ''), 'ABCD1234');
  assert.equal(c.conn.list().length, 2);
  host.found.push({ id: 'cccccccccccccccccccc', title: 'Ulysses', filename: 'Ulysses.pdf', format: 'PDF', path: 'D:\\Secret\\Ulysses.pdf', folder: 'Books', progress: { value: 0 } });
  assert.deepEqual(await c.conn.scan(), { ok: true, books: 3, added: 1 }); assert.equal(host.scans, 1);
  assert.deepEqual(c.conn.list().map(book => book.title), ['Dune', 'Emma', 'Ulysses'], 'taken at once, not at the next check');
  assert.equal('path' in c.conn.list()[2], false, 'the host\'s file path stays with the host');
  assert.deepEqual(await c.conn.scan(), { ok: true, books: 3, added: 0 }, 'nothing new the second time');
});

test('a host that cannot be scanned does not stop the scan of this computer: the answer says why and nothing throws', async () => {
  const host = track(await fakeHost().start()), c = client(); track(c.conn);
  assert.equal((await c.conn.scan()).kind, 'none', 'not connected yet'); assert.equal(host.scans, 0);
  await c.conn.connect(host.url.replace('http://', ''), 'ABCD1234');
  host.scanStatus = 403; const old = await c.conn.scan(); assert.equal(old.ok, false); assert.equal(old.kind, 'old'); assert.match(old.error, /newer Leaf/);
  host.scanStatus = 500; const broken = await c.conn.scan(); assert.equal(broken.ok, false); assert.equal(broken.kind, 'failed'); assert.match(broken.error, /500/);
  assert.equal(c.conn.list().length, 2, 'the list the client had is kept');
  await host.stop(); const gone = await c.conn.scan(); assert.equal(gone.ok, false); assert.equal(gone.kind, 'unreachable');
});

test('wired: a computer connected to this one may ask for a scan and nothing else that changes the library; the window scans both computers at once and says what each found', () => {
  const start = main.indexOf('function accessGate(req, res, next) {'), end = main.indexOf('\n}\n', start) + 2; assert.ok(start > 0 && end > start);
  const gate = new Function('localRequest', 'networkEnabled', 'networkLocalOnly', 'sharing', 'safeEqual', 'networkSession', main.slice(start, end + 1) + '\nreturn accessGate;')(() => false, true, false, { isPrivateAddress: () => true }, (a, b) => a === b, 'sess');
  const run = (method, path, cookie = 'leaf_session=sess') => { const result = { next: false, status: 0 }, res = { status(code) { result.status = code; return this; }, json() { return this; }, send() { return this; }, sendStatus(code) { result.status = code; return this; } }; gate({ method, path, headers: { cookie }, socket: { remoteAddress: '192.168.1.5' } }, res, () => { result.next = true; }); return result; };
  assert.equal(run('POST', '/api/scan').next, true, 'with the session of a computer that is connected');
  assert.equal(run('POST', '/api/scan', '').status, 401, 'not without it');
  for (const [method, path] of [['PUT', '/api/folder/rename'], ['POST', '/api/folder/open'], ['POST', '/api/scan/'], ['PUT', '/api/scan'], ['POST', '/api/library/choose']]) assert.equal(run(method, path).status, 403, method + ' ' + path + ' stays with the computer that shares the library');
  assert.equal(run('GET', '/api/state').next, true);
  assert.ok(main.includes("if (!localRequest(req)) { await scanLibrary(); remoteWrote(req); return res.json({ ok: true, books: catalog.length }); }"), 'asked by another computer: this computer\'s folders only, its own window shows the new books');
  assert.ok(main.includes("[, hosted] = await Promise.all([scanLibrary(), hostConn.scan()])"), 'this computer and the host at the same time');
  const at = src.indexOf('function scanSummary(scan,total){'), close = src.indexOf('\n}\n', at) + 2; assert.ok(at > 0 && close > at);
  const say = new Function(src.slice(at, close + 1) + '\nreturn scanSummary;')();
  assert.equal(say(undefined, 120), 'Library scan complete · 120 books found');
  assert.equal(say({ added: 2, host: null }, 7), 'Library scan complete · 7 books found', 'no host: as it was');
  assert.equal(say({ added: 2, host: { ok: true, name: 'Study PC', added: 1 } }, 120), 'Library scan complete on this computer and on Study PC · 120 books found · 2 new books here, 1 new book on Study PC');
  assert.equal(say({ added: 0, host: { ok: true, name: '', added: 0 } }, 5), 'Library scan complete on this computer and on the host computer · 5 books found · no new books here, no new books on the host computer');
  assert.equal(say({ added: 1, host: { ok: false, name: 'Study PC', error: 'It needs a newer Leaf before it can be scanned from here.' } }, 9), 'Library scan complete on this computer · 9 books found · Study PC was not scanned: It needs a newer Leaf before it can be scanned from here.');
  assert.ok(src.includes("toast(scanSummary(data.scan,state.books.length));"));
});
test('a host\'s answer about a book keeps the link of the list: which original a copy of the host stands in for (the host answers with the book itself, which does not say)', async () => {
  const books = [{ id: 'cccccccccccccccccccc', title: 'Dune (with pen markings)', filename: 'Dune (with pen markings).pdf', format: 'PDF', standsFor: 'aaaaaaaaaaaaaaaaaaaa' }];   // (the host's list leaves out the original that has a copy)
  const host = track(await fakeHost({ books }).start()), c = client(); track(c.conn); await c.conn.connect(host.url, 'ABCD1234');
  const sync = require('../src/main/copy-sync.cjs'); assert.equal(sync.hostBookFor(c.conn.list(), 'aaaaaaaaaaaaaaaaaaaa')?.hostId, 'cccccccccccccccccccc'); host.books.forEach(item => { delete item.standsFor; });
  const reply = await c.conn.bookCall('POST', '/api/book/cccccccccccccccccccc/progress', { value: 0.6 }); assert.equal(reply.json.progress.value, 0.6, 'the answer is noted');
  assert.equal(c.conn.list()[0].standsFor, 'aaaaaaaaaaaaaaaaaaaa', 'the copy still stands in for its original'); await c.conn.bookCall('POST', '/api/book/cccccccccccccccccccc/open');
  assert.equal(sync.hostBookFor(c.conn.list(), 'aaaaaaaaaaaaaaaaaaaa')?.hostId, 'cccccccccccccccccccc', 'so a downloaded copy of the original still finds the book that stands for it on the host, round after round');
});
// ---------------------------------------------------------------------------------------------------- the list kept for the next start (1.9.77)
test('the host\'s list is kept for the next start (without the host\'s paths); a start shows those books while the connection is being made, then the host\'s own list; a host that cannot be reached takes them away; disconnecting forgets the list', async () => {
  const host = track(await fakeHost().start());
  const saved = []; let cleared = 0;
  const first = client({ saveSnapshot: snapshot => saved.push(snapshot), clearSnapshot: () => { cleared++; } }); track(first.conn);
  await first.conn.connect(host.url, 'ABCD1234');
  assert.equal(saved.length, 1, 'the list is kept when it comes'); const snapshot = saved[0];
  assert.equal(snapshot.url, host.url); assert.equal(snapshot.books.length, 2); assert.ok(snapshot.books.every(book => !('path' in book) && !('markedUpCopies' in book) && !('markedUpFrom' in book)), 'nothing that is the host\'s own'); assert.deepEqual(snapshot.books.map(book => book.folder), ['Books', 'Books/Classics'], 'the folder names to sort the books under are kept');
  assert.equal(first.conn.shown().length, 2); assert.equal(first.conn.shown(), first.conn.list(), 'connected: the host\'s own list');

  // a start of this computer: the connection takes its time (the host answers the login slowly), the last list is shown meanwhile
  host.loginDelay = 300;
  const second = client({ loadSnapshot: async () => snapshot }); track(second.conn);
  second.conn.restore({ url: host.url, name: 'Host', pin: 'plain:ABCD1234' }); second.conn.start();
  assert.equal(second.conn.publicState().status, 'connecting'); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  const shown = second.conn.shown(); assert.equal(shown.length, 2, 'the books of the last list');
  assert.deepEqual(shown.map(book => book.id), ['haaaaaaaaaaaaaaaaaaaa', 'hbbbbbbbbbbbbbbbbbbbb']); assert.ok(shown.every(book => book.remote && !('path' in book))); assert.deepEqual(shown.map(book => book.folder), ['Books', 'Books/Classics'], 'in their folders');
  assert.equal(second.conn.list().length, 0, 'everything else still waits for the connection'); assert.equal(second.conn.hasBook('haaaaaaaaaaaaaaaaaaaa'), false);
  assert.ok(second.events.change >= 2, 'the window was told');
  await second.conn.tickNow(); assert.equal(second.conn.publicState().status, 'connected'); assert.equal(second.conn.shown(), second.conn.list(), 'then the host\'s own list');

  // a list of another host is not used; a host that cannot be reached takes the books away again
  const other = client({ loadSnapshot: async () => ({ ...snapshot, url: 'http://203.0.113.9:47281' }) }); track(other.conn);
  other.conn.restore({ url: host.url, name: 'Host', pin: 'plain:ABCD1234' }); other.conn.start(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(other.conn.shown().length, 0, 'the list of another address is not shown');
  const down = client({ loadSnapshot: async () => ({ ...snapshot, url: 'http://127.0.0.1:1' }) }); track(down.conn);
  down.conn.restore({ url: 'http://127.0.0.1:1', name: 'Gone', pin: 'plain:ABCD1234' }); down.conn.start(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(down.conn.shown().length, 2, 'shown while it is tried'); await down.conn.tickNow(); assert.equal(down.conn.publicState().status, 'offline'); assert.equal(down.conn.shown().length, 0, 'gone when the host cannot be reached');

  first.conn.disconnect(); assert.equal(cleared, 1, 'letting the host go forgets the kept list');
});

test('1.9.78: the kept books go after 3 seconds when the host has not let this computer in yet (not when the attempt gives up); a host that answers the login keeps them until its own list comes', async () => {
  const host = track(await fakeHost().start()); const saved = [];
  const first = client({ saveSnapshot: snapshot => saved.push(snapshot) }); track(first.conn); await first.conn.connect(host.url, 'ABCD1234');
  const snapshot = saved[0], later = () => new Promise(resolve => setImmediate(resolve));
  const timed = () => { const timers = []; return { timers, setTimer: (fn, ms) => { const timer = { fn, ms, unref() {} }; timers.push(timer); return timer; }, clearTimer: timer => { if (timer) timer.fn = null; } }; };
  const fire = clock => clock.timers.filter(timer => timer.ms === 3000 && timer.fn).forEach(timer => timer.fn());
  host.loginDelay = 400;
  const slow = timed(), a = client({ loadSnapshot: async () => snapshot, setTimer: slow.setTimer, clearTimer: slow.clearTimer }); track(a.conn);
  a.conn.restore({ url: host.url, name: 'Host', pin: 'plain:ABCD1234' }); a.conn.start(); await later(); await later();
  assert.equal(a.conn.shown().length, 2, 'shown at first'); const told = a.events.change;
  const attempt = a.conn.tickNow(); await later(); fire(slow);
  assert.equal(a.conn.shown().length, 0, 'the host has not answered the login in 3 seconds: its books are taken away at once'); assert.ok(a.events.change > told, 'the window was told');
  await attempt; assert.equal(a.conn.publicState().status, 'connected'); assert.equal(a.conn.shown().length, 2, 'the host\'s own list when it does come');
  host.loginDelay = 0;
  const quick = timed(), b = client({ loadSnapshot: async () => snapshot, setTimer: quick.setTimer, clearTimer: quick.clearTimer }); track(b.conn);
  b.conn.restore({ url: host.url, name: 'Host', pin: 'plain:ABCD1234' }); b.conn.start(); await later(); await later(); await b.conn.tickNow(); fire(quick);
  assert.equal(b.conn.shown().length, 2, 'a connected host: the timer takes nothing');
  assert.ok(fs.readFileSync(new URL('../src/main/host-connection.cjs', import.meta.url), 'utf8').includes("await login(pin, status === 'connecting' ? FIRST_LOGIN_MS : undefined)"), 'the first login does not wait the whole 10 seconds');
});

test('1.9.81: a run that ended without the host leaves no kept list (the next start assumes no host and shows no books); a run that ended connected leaves it', async () => {
  const host = track(await fakeHost().start()); let kept = null, cleared = 0;
  const a = client({ saveSnapshot: snapshot => { kept = snapshot; }, clearSnapshot: () => { cleared++; kept = null; } }); track(a.conn);
  await a.conn.connect(host.url, 'ABCD1234'); assert.ok(kept && kept.books.length === 2, 'connected: the list is kept for the next start'); assert.equal(cleared, 0);
  await host.stop(); await a.conn.tickNow(); await a.conn.tickNow(); await a.conn.tickNow();
  assert.equal(a.conn.publicState().status, 'offline'); assert.ok(cleared >= 1 && kept === null, 'the host was found gone: nothing is kept, so the next start shows no books and no covers');
});

test('main.cjs keeps the list on disk, shows the books of it while connecting, and sends their covers from the disk only', () => {
  assert.ok(main.includes("hostSnapshot = require('./host-snapshot.cjs').create({ file: path.join(app.getPath('userData'), 'host-list.json.gz') })") && main.includes('loadSnapshot: () => hostSnapshot.load(), saveSnapshot: snapshot => hostSnapshot.save(snapshot), clearSnapshot: () => hostSnapshot.clear()'));
  assert.ok(main.includes('return hostConn.shown().filter(book => !downloaded.has(book.hostId));'), 'the window gets the shown books');
  assert.ok(main.includes("hostCovers.serve(req, res, hostConn.shown().find(book => book.id === clientId), { diskOnly: true })") && main.indexOf("{ diskOnly: true })") < main.indexOf("if (!hostConn.hasBook(clientId)) return fail(503"), 'the cover of such a book is answered before the "not connected" refusal');
});