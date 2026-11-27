// Run with: node --test
// The covers of a shared library on this computer (src/main/host-covers.cjs): served from the disk, fetched once, brought in the background a few at a time with the page's own requests first, kept across starts, and how it is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const hostCovers = require('../src/main/host-covers.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), connection = read('../src/main/host-connection.cjs'), readme = read('../docs/DETAILS.md');

const jpeg = tag => Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from(String(tag).padEnd(40, '.'))]);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const make = (count, extra = {}) => Array.from({ length: count }, (_, i) => ({ id: 'h' + (1000 + i).toString(16), hostId: (1000 + i).toString(16) + '0000', coverGenerated: true, coverStamp: 0, ...extra }));
function world(books, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-hc-')), calls = [], state = { books, host: 'http://host:47281', now: 1000, inFlight: 0, peak: 0 };
  const covers = hostCovers.create({
    dir, list: () => state.books, hostKey: () => state.host, now: () => state.now, concurrency: 3, retryMs: 60000, idleMs: 600000, missingMs: 1000,
    fetchCover: async hostPath => { calls.push(hostPath); state.inFlight++; state.peak = Math.max(state.peak, state.inFlight); try { await sleep(options.delay ?? 15); if (options.fail) throw Object.assign(new Error('Could not reach the host'), { kind: 'unreachable' }); const answer = options.answer?.(hostPath); return answer || { status: 200, buffer: jpeg(hostPath) }; } finally { state.inFlight--; } },
  });
  return { covers, calls, state, dir };
}
const fakeRes = () => ({ headers: {}, headersSent: false, setHeader(name, value) { this.headers[name] = value; }, sendFile(file, options, done) { this.sent = file; this.options = options; done(); }, sendStatus(code) { this.status = code; } });

test('a cover is fetched from the host once, kept on the disk and then sent from there; a cover the host does not have is asked for once in a while', async () => {
  const [book] = make(1), w = world([book]);
  const first = fakeRes(); assert.equal(await w.covers.serve({}, first, book), true); assert.ok(first.sent && fs.readFileSync(first.sent).equals(jpeg('/api/book/' + book.hostId + '/cover')), 'the host\'s picture, on the disk'); assert.equal(first.headers['Content-Type'], 'image/jpeg'); assert.equal(first.options.headers['Cache-Control'], 'no-cache');
  const second = fakeRes(); assert.equal(await w.covers.serve({}, second, book), true); assert.equal(second.sent, first.sent); assert.equal(w.calls.length, 1, 'the second time the host is not asked');
  const none = make(1, { hostId: 'abcdef12' })[0], gone = world([none], { answer: () => ({ status: 404, buffer: Buffer.alloc(0) }) });
  const a = fakeRes(); await gone.covers.serve({}, a, none); assert.equal(a.status, 404); await gone.covers.serve({}, fakeRes(), none); assert.equal(gone.calls.length, 1, 'a book without a cover is not asked about again at once');
  gone.state.now += 5000; await gone.covers.serve({}, fakeRes(), none); assert.equal(gone.calls.length, 2, 'but after a while it is');
  const down = world([book], { fail: true }); assert.equal(await down.covers.serve({}, fakeRes(), book), false, 'a host that cannot be reached is left to the caller (the old way of passing the host\'s answer on)');
  const html = world([book], { answer: () => ({ status: 200, buffer: Buffer.from('<html>not a picture at all, a login page maybe</html>') }) }); const h = fakeRes(); await html.covers.serve({}, h, book); assert.equal(h.status, 404, 'something that is not a picture is not kept');
});

test('a cover the host replaces is fetched again, and the old one is taken away after a sweep', async () => {
  const books = make(2), w = world(books);
  await w.covers.runNow(); assert.equal(w.calls.length, 2); assert.equal(fs.readdirSync(path.join(w.dir, fs.readdirSync(w.dir)[0])).length, 2);
  w.state.books = [{ ...books[0], coverStamp: 99 }, books[1]]; await w.covers.runNow();
  assert.equal(w.calls.length, 3, 'only the changed one'); const files = fs.readdirSync(path.join(w.dir, fs.readdirSync(w.dir)[0])); assert.equal(files.length, 2, 'the old picture of it is gone');
  w.state.books = [books[1]]; await w.covers.runNow(); assert.equal(fs.readdirSync(path.join(w.dir, fs.readdirSync(w.dir)[0])).length, 1, 'and the cover of a book the host no longer lists');
  w.state.books = []; await w.covers.runNow(); assert.equal(fs.readdirSync(path.join(w.dir, fs.readdirSync(w.dir)[0])).length, 1, 'an empty list (a connection that is down) takes nothing away');
});

test('the sweep brings every cover, a few at a time; the page\'s own requests go first; what is on the disk survives a restart', async () => {
  const books = make(14), w = world(books, { delay: 25 });
  assert.deepEqual(w.covers.status(), { running: false, total: 14, done: 0 });
  const sweeping = w.covers.runNow(); await sleep(10); assert.equal(w.covers.status().running, true);
  const late = books[13], page = fakeRes(); const asked = w.covers.serve({}, page, late); await asked; const after = w.calls.length;
  assert.ok(page.sent, 'the page\'s request was answered while the sweep was still going'); assert.ok(w.calls.indexOf('/api/book/' + late.hostId + '/cover') < 8, 'at once, not at the end of the queue (the calls so far: ' + after + ')');
  await sweeping; assert.deepEqual(w.covers.status(), { running: false, total: 14, done: 14 }); assert.equal(w.calls.length, 14, 'each cover once, also the one the page asked for'); assert.ok(w.state.peak <= 3 + 1, 'three at a time (and the page\'s one)');
  const again = world(books); again.state.host = w.state.host; const dir = w.dir;
  const restarted = hostCovers.create({ dir, list: () => books, hostKey: () => w.state.host, fetchCover: async () => { throw new Error('the host must not be asked'); } }); await restarted.runNow(); assert.deepEqual(restarted.status(), { running: false, total: 14, done: 14 }, 'the next start has them already');
});

test('a host that cannot be reached ends the sweep; nothing is lost; another host\'s covers and a let-go host\'s are taken away', async () => {
  const books = make(6), w = world(books, { fail: true }); await w.covers.runNow(); assert.equal(w.covers.status().done, 0); assert.ok(w.calls.length <= 3, 'the sweep stopped at the first failures instead of asking for every book (' + w.calls.length + ')');
  const ok = world(books); await ok.covers.runNow(); const folders = fs.readdirSync(ok.dir); assert.equal(folders.length, 1);
  ok.state.host = 'http://other:47281'; await ok.covers.runNow(); const now = fs.readdirSync(ok.dir); assert.equal(now.length, 1); assert.notEqual(now[0], folders[0], 'the folder of the other host is gone, this one has its own');
  await ok.covers.forget(); assert.equal(fs.existsSync(ok.dir), false, 'let go: everything is taken away'); assert.deepEqual(ok.covers.status(), { running: false, total: 6, done: 0 });
  assert.equal(ok.covers.wants({ hostId: 'a', coverGenerated: false, cover: '' }), false, 'a book the host has no cover for is not asked about by the sweep'); assert.equal(ok.covers.wants({ hostId: 'a', coverGenerated: false, cover: 'https://x/y.jpg' }), true);
});

test('wired: the main process sweeps from the connection, serves covers from the disk before passing the host\'s answer on, and the window shows the count', () => {
  assert.ok(main.includes("const hostCovers = require('./host-covers.cjs').create({ dir: path.join(app.getPath('userData'), 'host-covers'), list: () => hostConn.list(), hostKey: () => hostConn.publicState().url, fetchCover: hostPath => hostConn.coverBytes(hostPath)"), 'created beside the connection');
  assert.ok(main.includes("if (hostStatus === 'connected') hostCovers.kick(); else if (hostStatus === 'none') hostCovers.forget();") && main.includes('onConnected: () => { try { hostCovers.kick(); } catch {}'), 'started when the connection is up or the list changes, let go with the host');
  const at = main.indexOf("if (kind === 'cover' && req.method === 'GET' && await hostCovers.serve("); assert.ok(at > 0 && at < main.indexOf("if (kind === 'file' || kind === 'cover' || kind === 'rar-pages'"), 'a cover is answered from the disk first');
  assert.ok(main.includes('hostCovers: local ? hostCovers.status() : undefined') && main.includes("web.get('/api/host-covers'") && main.slice(main.indexOf("web.get('/api/host-covers'"), main.indexOf("web.get('/api/host-covers'") + 200).includes('if (!localRequest(req)) return res.status(403)'), 'the progress, for this computer only');
  assert.ok(connection.includes('async coverBytes(hostPath)') && connection.includes("maxBytes: 9 * 1024 * 1024"), 'a cover as bytes, with a limit');
  assert.ok(src.includes("'Downloading covers from '+(state.hostConnection?.name||'the shared library')") && src.includes('if(isLocalApp)setInterval(refreshHostCovers,2500);') && src.includes('state.hostCovers.done<state.hostCovers.total'), 'the bar at the foot says so while covers come in');
  assert.ok(readme.includes('The covers of a shared library come to this computer by themselves (1.8.59)'));
});

test('while the connection is being made (diskOnly) a cover kept on the disk is sent at once and one that is not is not asked of the host (503, not kept by the page)', async () => {
  const books = make(2), w = world(books);
  await w.covers.ensure(books[0]); const asked = w.calls.length;
  const kept = fakeRes(); assert.equal(await w.covers.serve({}, kept, books[0], { diskOnly: true }), true); assert.ok(kept.sent, 'the cover kept on this computer'); assert.equal(w.calls.length, asked, 'the host was not asked');
  const missing = fakeRes(); assert.equal(await w.covers.serve({}, missing, books[1], { diskOnly: true }), true); assert.equal(missing.status, 503); assert.equal(missing.headers['Cache-Control'], 'no-store'); assert.equal(w.calls.length, asked, 'a cover that is not on the disk is not fetched while the connection is being made');
  const again = fakeRes(); await w.covers.serve({}, again, books[1]); assert.ok(again.sent, 'once connected it is fetched as before');
});