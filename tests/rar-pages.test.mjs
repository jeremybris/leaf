// Run with: node --test
// Big RAR comics are read from disk by the main program, a page at a time (src/main/rar): the reader that uses the real UnRAR engine, the client that runs it in a worker thread, the two routes, and how they are wired in.
// The tests that use the engine need node-unrar-js (they are skipped where the packages are not installed) and archives made to order by tests/helpers/rar5.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { buildRar5 } from './helpers/rar5.mjs';

const require = createRequire(import.meta.url);
const { createRarReader, isRarFile, sweepStale, sweepDeadInstances, RarReadError } = require('../src/main/rar/rar-reader.cjs');
const { createRarClient } = require('../src/main/rar/rar-client.cjs');
const { registerRarRoutes, typeOf } = require('../src/main/rar/rar-routes.cjs');
let unrar = null; try { unrar = require('node-unrar-js'); } catch { unrar = null; }
const withEngine = unrar ? test : test.skip;
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-rartest-'));
const png = text => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from(text)]);
const tidy = (...folders) => { for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true }); };

// ------------------------------------------------------------------------------------------------ the reader (real engine)
withEngine('lists every file of a RAR from disk (a folder and a text file too: the page decides what is a picture), with names, sizes and the place each has in the archive', async () => {
  const dir = scratch(), file = path.join(dir, 'Jim Starlin\'s Dreadstar (2025) é.cbr'), tmp = path.join(dir, 'tmp');
  fs.writeFileSync(file, buildRar5([{ name: 'pages', directory: true }, { name: 'pages/01.jpg', data: Buffer.from('one') }, { name: 'readme.txt', data: Buffer.from('hello') }, { name: 'pages/02.jpg', data: Buffer.from('two!') }]).buffer);
  const reader = createRarReader({ unrar, tmpRoot: tmp }), list = await reader.list(file);
  assert.equal(list.solid, false); assert.equal(list.encrypted, false);
  assert.deepEqual(list.entries, [{ position: 1, name: 'pages/01.jpg', size: 3, unique: true, encrypted: false }, { position: 2, name: 'readme.txt', size: 5, unique: true, encrypted: false }, { position: 3, name: 'pages/02.jpg', size: 4, unique: true, encrypted: false }], 'the folder is not listed but it counts in the positions');
  assert.equal(await reader.list(file), list, 'the list is kept for the same file');
  tidy(dir);
});

withEngine('reads one file out of the archive by its position: the right bytes, whatever the order of asking, and nothing is left in the temporary folder', async () => {
  const dir = scratch(), file = path.join(dir, 'book.cbr'), tmp = path.join(dir, 'tmp'), pages = Array.from({ length: 12 }, (_, i) => ({ name: 'p' + String(i).padStart(3, '0') + '.png', data: png('page number ' + i + ' ' + 'x'.repeat(i * 37)) }));
  fs.writeFileSync(file, buildRar5(pages).buffer);
  const reader = createRarReader({ unrar, tmpRoot: tmp });
  for (const i of [11, 0, 5, 5, 3, 11]) { const got = await reader.read(file, i); assert.equal(got.name, pages[i].name); assert.ok(got.bytes.equals(pages[i].data), 'page ' + i); }
  assert.deepEqual(fs.readdirSync(tmp), [], 'every private folder is removed after its page');
  tidy(dir);
});

withEngine('many readers at once get their own pages (the engine serves one archive at a time: the calls take turns)', async () => {
  const dir = scratch(), a = path.join(dir, 'a.cbr'), b = path.join(dir, 'b.cbr'), tmp = path.join(dir, 'tmp');
  const pagesA = Array.from({ length: 10 }, (_, i) => ({ name: i + '.jpg', data: Buffer.from('A' + i + '-'.repeat(500 + i)) })), pagesB = Array.from({ length: 10 }, (_, i) => ({ name: i + '.jpg', data: Buffer.from('B' + i + '='.repeat(900 + i)) }));
  fs.writeFileSync(a, buildRar5(pagesA).buffer); fs.writeFileSync(b, buildRar5(pagesB).buffer);
  const reader = createRarReader({ unrar, tmpRoot: tmp }), jobs = [];
  for (let i = 0; i < 10; i++) { jobs.push(reader.read(a, i).then(got => [got, pagesA[i]])); jobs.push(reader.read(b, 9 - i).then(got => [got, pagesB[9 - i]])); jobs.push(reader.list(i % 2 ? a : b)); }
  for (const result of await Promise.all(jobs)) if (Array.isArray(result)) assert.ok(result[0].bytes.equals(result[1].data), result[1].name);
  assert.deepEqual(fs.readdirSync(tmp), []);
  tidy(dir);
});

withEngine('a name that tries to leave the folder (../../x, an absolute path, a drive letter) writes nothing outside the private folder and still gives the right bytes', async () => {
  const dir = scratch(), file = path.join(dir, 'names.cbr'), tmp = path.join(dir, 'tmp'), outside = path.join(dir, 'outside'); fs.mkdirSync(outside);
  const names = ['../../evil.jpg', '..\\..\\evil2.jpg', '/etc/evil3.jpg', 'C:\\Windows\\evil4.jpg', 'a/../../../evil5.jpg'], pages = names.map((name, i) => ({ name, data: Buffer.from('payload ' + i) }));
  fs.writeFileSync(file, buildRar5(pages).buffer);
  const reader = createRarReader({ unrar, tmpRoot: tmp }), list = await reader.list(file);
  for (let i = 0; i < names.length; i++) { const got = await reader.read(file, list.entries[i].position); assert.ok(got.bytes.equals(pages[i].data), names[i]); }
  const found = fs.readdirSync(dir, { recursive: true }).map(String).filter(name => /evil/i.test(name)); assert.deepEqual(found, [], 'no file called evil anywhere under the test folder');
  assert.deepEqual(fs.readdirSync(outside), []); assert.deepEqual(fs.readdirSync(tmp), []);
  tidy(dir);
});

withEngine('two files with the same name are told apart by their place', async () => {
  const dir = scratch(), file = path.join(dir, 'twins.cbr'), pages = [{ name: 'same.jpg', data: Buffer.from('FIRST') }, { name: 'other.jpg', data: Buffer.from('MIDDLE') }, { name: 'same.jpg', data: Buffer.from('SECOND copy') }];
  fs.writeFileSync(file, buildRar5(pages).buffer);
  const reader = createRarReader({ unrar, tmpRoot: path.join(dir, 'tmp') }), list = await reader.list(file);
  assert.equal((await reader.read(file, list.entries[0].position)).bytes.toString(), 'FIRST'); assert.equal((await reader.read(file, list.entries[2].position)).bytes.toString(), 'SECOND copy'); assert.equal((await reader.read(file, list.entries[1].position)).bytes.toString(), 'MIDDLE');
  tidy(dir);
});

withEngine('failures say what is wrong: damaged data (the CRC does not match), a cut-off archive, something that is not a RAR, a page that is not there, a page that is too big, a file that is gone', async () => {
  const dir = scratch(), tmp = path.join(dir, 'tmp'), codeOf = async promise => { try { await promise; return 'no error'; } catch (error) { assert.ok(error instanceof RarReadError, String(error)); return error.code; } };
  const built = buildRar5([{ name: '1.jpg', data: Buffer.from('good page') }, { name: '2.jpg', data: Buffer.from('another page, soon damaged') }]);
  const damaged = path.join(dir, 'damaged.cbr'), flipped = Buffer.from(built.buffer); flipped[built.dataOffsets[1] + 3] ^= 0xff; fs.writeFileSync(damaged, flipped);
  const cut = path.join(dir, 'cut.cbr'); fs.writeFileSync(cut, built.buffer.subarray(0, built.dataOffsets[1] + 5));
  const notRar = path.join(dir, 'not.cbr'); fs.writeFileSync(notRar, Buffer.from('PK\u0003\u0004 this is a zip, not a RAR'.padEnd(200, '-')));
  const reader = createRarReader({ unrar, tmpRoot: tmp, maxPageBytes: 20 });
  assert.equal(await codeOf(reader.read(damaged, 1)), 'too-large', 'the page of 26 bytes is over the limit of 20'); const roomy = createRarReader({ unrar, tmpRoot: tmp });
  let extractors = 0; const counting = createRarReader({ unrar: { createExtractorFromFile: (...args) => { extractors++; return unrar.createExtractorFromFile(...args); } }, tmpRoot: tmp, maxPageBytes: 20 });
  assert.equal(await codeOf(counting.read(damaged, 1)), 'too-large'); assert.equal(extractors, 1, 'a page whose listed size is over the limit is refused before anything is unpacked (only the list was read)');
  assert.equal(await codeOf(roomy.read(damaged, 1)), 'damaged', 'the CRC of the data does not match'); assert.equal((await roomy.read(damaged, 0)).bytes.toString(), 'good page', 'the good page of a damaged archive can still be read');
  assert.equal(await codeOf(roomy.read(cut, 1)), 'damaged', 'cut off'); assert.equal(await codeOf(roomy.list(notRar)), 'damaged', 'not a RAR');
  assert.equal(await codeOf(roomy.read(damaged, 99)), 'no-page', 'no such page'); assert.equal(await codeOf(roomy.list(path.join(dir, 'gone.cbr'))), 'missing', 'no such file');
  assert.deepEqual(fs.readdirSync(tmp), [], 'a failed page leaves no folder behind');
  tidy(dir);
});

withEngine('SECURITY: an archive that names another file to read (a "file copy" record: any file of this computer, an absolute path or one relative to the program) is refused, the file is never read or sent; links create nothing', async () => {
  const dir = scratch(), secret = path.join(dir, 'secret.txt'), file = path.join(dir, 'refs.cbr'), tmp = path.join(dir, 'tmp'); fs.writeFileSync(secret, 'TOPSECRET-FILE-CONTENT');
  const pages = [{ name: '001.jpg', data: Buffer.from('REAL PAGE') }, { name: '002.jpg', redirect: { type: 5, target: secret } }, { name: '003.jpg', redirect: { type: 5, target: secret.replace(/\\/g, '/') } }, { name: '004.jpg', redirect: { type: 5, target: 'secret.txt' } }, { name: '005.jpg', redirect: { type: 5, target: '../secret.txt' } },
    { name: '006.jpg', redirect: { type: 5, target: '001.jpg' } }, { name: '007.jpg', redirect: { type: 1, target: secret } }, { name: '008.jpg', redirect: { type: 2, target: secret } }, { name: '009.jpg', redirect: { type: 4, target: secret } }, { name: '010.jpg', data: Buffer.from('ANOTHER REAL PAGE') }];
  fs.writeFileSync(file, buildRar5(pages).buffer); const before = process.cwd(); process.chdir(dir);   // "secret.txt" is also what a relative name would find from here
  try {
    const reader = createRarReader({ unrar, tmpRoot: tmp }), list = await reader.list(file), seen = [];
    const leaky = [];
    for (const entry of list.entries) { try { const got = await reader.read(file, entry.position); seen.push([entry.name, got.bytes.toString()]); } catch (error) { assert.ok(error instanceof RarReadError, entry.name + ': ' + error); seen.push([entry.name, 'ERROR ' + error.code + ': ' + error.message]); if (error.leaky) leaky.push(entry.name); } }
    assert.deepEqual(leaky, ['002.jpg', '003.jpg', '004.jpg', '005.jpg', '006.jpg'], 'the refusals are marked (the engine leaks on them: the client replaces the worker after a number of them)');
    assert.equal(seen.some(([, text]) => /TOPSECRET/.test(text)), false, 'the secret file was read: ' + JSON.stringify(seen));
    assert.deepEqual(seen[0], ['001.jpg', 'REAL PAGE']); assert.deepEqual(seen[9], ['010.jpg', 'ANOTHER REAL PAGE'], 'the pages around them are fine, and the reader still works after the refusals');
    for (const i of [1, 2, 3, 4, 5]) { assert.equal(seen[i][1], 'ERROR damaged: This RAR archive refers to other files, which Leaf will not read.', seen[i][0]); }
    for (const i of [6, 7, 8]) assert.equal(seen[i][1], 'ERROR damaged: This page could not be extracted from the archive.', seen[i][0] + ' (a link: nothing is made of it, and it is said as damage, not as a failure of Leaf)');
    assert.equal(fs.readdirSync(tmp).length, 0); assert.equal(fs.readFileSync(secret, 'utf8'), 'TOPSECRET-FILE-CONTENT', 'and nothing touched the file');
  } finally { process.chdir(before); tidy(dir); }
});

withEngine('a page is never bigger than the limit, even when the archive does not say how big it is (or says nothing true): the engine is stopped as it writes', async () => {
  const dir = scratch(), file = path.join(dir, 'unknown.cbr'), tmp = path.join(dir, 'tmp'), big = Buffer.alloc(5000, 7);
  fs.writeFileSync(file, buildRar5([{ name: 'small.jpg', data: Buffer.from('tiny page') }, { name: 'mystery.jpg', data: big, unknownSize: true }]).buffer);
  const reader = createRarReader({ unrar, tmpRoot: tmp, maxPageBytes: 1000 }), list = await reader.list(file);
  assert.deepEqual(list.entries.map(entry => [entry.name, entry.size]), [['small.jpg', 9], ['mystery.jpg', 0]], 'a size that is not known is listed as 0, not as a huge number');
  assert.equal((await reader.read(file, 0)).bytes.toString(), 'tiny page');
  await assert.rejects(reader.read(file, 1), error => error.code === 'too-large' && /too large to read \(over \d+ MB\)/.test(error.message)); assert.deepEqual(fs.readdirSync(tmp), [], 'what was written is removed');
  assert.equal((await createRarReader({ unrar, tmpRoot: tmp }).read(file, 1)).bytes.length, 5000, 'within the limit it is an ordinary page');
  tidy(dir);
});

withEngine('a file that has the name of a folder is told apart by its place (a folder is one of the files of that name)', async () => {
  const dir = scratch(), file = path.join(dir, 'clash.cbr'), pages = [{ name: 'cover.jpg', directory: true }, { name: 'cover.jpg', data: Buffer.from('THE FILE') }, { name: 'next.jpg', data: Buffer.from('NEXT') }];
  fs.writeFileSync(file, buildRar5(pages).buffer);
  const reader = createRarReader({ unrar, tmpRoot: path.join(dir, 'tmp') }), list = await reader.list(file);
  assert.deepEqual(list.entries.map(entry => [entry.name, entry.unique]), [['cover.jpg', false], ['next.jpg', true]]); assert.equal((await reader.read(file, list.entries[0].position)).bytes.toString(), 'THE FILE'); assert.equal((await reader.read(file, list.entries[1].position)).bytes.toString(), 'NEXT');
  tidy(dir);
});

test('the private folders of every running Leaf are its own: those of Leafs that are gone are removed, a running one\'s and this one\'s are not', () => {
  const root = scratch(); for (const name of ['4001', '4002', '4003', 'notes']) { fs.mkdirSync(path.join(root, name)); fs.writeFileSync(path.join(root, name, 'p-x'), 'x'); }
  const removed = sweepDeadInstances(root, 4001, pid => pid === 4002); assert.equal(removed, 1); assert.deepEqual(fs.readdirSync(root).sort(), ['4001', '4002', 'notes'], 'own, running and not-a-number stay; the one that is not running goes');
  assert.equal(sweepDeadInstances(path.join(root, 'missing')), 0); tidy(root);
});

withEngine('a solid archive is listed as solid and its pages can still be read', async () => {
  const dir = scratch(), file = path.join(dir, 'solid.cbr'), pages = [{ name: 'a.jpg', data: Buffer.from('alpha') }, { name: 'b.jpg', data: Buffer.from('beta') }];
  fs.writeFileSync(file, buildRar5(pages, { solid: true }).buffer);
  const reader = createRarReader({ unrar, tmpRoot: path.join(dir, 'tmp') }), list = await reader.list(file);
  assert.equal(list.solid, true); assert.equal((await reader.read(file, 1)).bytes.toString(), 'beta'); assert.equal((await reader.read(file, 0)).bytes.toString(), 'alpha');
  tidy(dir);
});

test('what the engine reports is turned into messages and codes: a password, damage, a missing file; anything else keeps its own message', async () => {
  const failing = reason => ({ createExtractorFromFile: async () => { const error = new Error('engine says ' + reason); error.reason = reason; throw error; } }), file = path.join(os.tmpdir(), 'whatever.cbr');
  const probe = async reason => { const reader = createRarReader({ unrar: failing(reason), fsImpl: { statSync: () => ({ size: 1, mtimeMs: 1 }) } }); try { await reader.list(file); } catch (error) { return [error.code, error.message]; } return null; };
  assert.deepEqual(await probe('ERAR_MISSING_PASSWORD'), ['password', 'This RAR archive is password protected, which Leaf cannot open.']); assert.equal((await probe('ERAR_BAD_PASSWORD'))[0], 'password');
  for (const reason of ['ERAR_BAD_DATA', 'ERAR_BAD_ARCHIVE', 'ERAR_UNKNOWN_FORMAT', 'ERAR_EREAD', 'ERAR_EOPEN']) assert.equal((await probe(reason))[0], 'damaged', reason);
  assert.deepEqual(await probe('ERAR_NO_MEMORY'), ['failed', 'This RAR archive could not be read.'], 'anything else is said in fixed words: the engine\'s own text stays in .detail');
  const gone = createRarReader({ unrar: failing('x'), fsImpl: { statSync: () => { const error = new Error('no such file'); error.code = 'ENOENT'; throw error; } } });
  await assert.rejects(gone.list(file), error => error.code === 'missing' && /no longer available/.test(error.message));
  // the engine's own and the system's messages hold paths of this computer: they are not what is said
  const leaky = createRarReader({ unrar: { createExtractorFromFile: async () => { const error = new Error("ENOENT: no such file or directory, open 'C:\\Users\\someone\\secret\\key.txt'"); error.code = 'ENOENT'; throw error; } }, fsImpl: { statSync: () => ({ size: 1, mtimeMs: 1 }) } });
  await assert.rejects(leaky.list(file), error => error.code === 'failed' && error.message === 'This RAR archive could not be read.' && !/secret|Users|C:/.test(error.message) && /secret/.test(error.detail), 'an ENOENT from inside the engine (a part of the archive is missing) is a failure of the archive, not "the book is gone"');
});

test('isRarFile looks at the first bytes (the signature Rar!), not at the name', () => {
  const dir = scratch(), rar = path.join(dir, 'a.cbz'), zip = path.join(dir, 'b.cbr'), empty = path.join(dir, 'c.cbr');
  fs.writeFileSync(rar, buildRar5([{ name: 'a.jpg', data: Buffer.from('x') }]).buffer); fs.writeFileSync(zip, Buffer.from('PK\u0003\u0004 zip data')); fs.writeFileSync(empty, Buffer.alloc(0));
  assert.equal(isRarFile(rar), true, 'a RAR named .cbz is a RAR'); assert.equal(isRarFile(zip), false, 'a zip named .cbr is not'); assert.equal(isRarFile(empty), false); assert.equal(isRarFile(path.join(dir, 'missing.cbr')), false);
  tidy(dir);
});

test('stale private folders of a Leaf that was stopped in the middle of a page are removed; recent ones and other files are left alone', () => {
  const dir = scratch(), old = path.join(dir, 'p-old'), fresh = path.join(dir, 'p-fresh'), other = path.join(dir, 'keep.txt'); fs.mkdirSync(old); fs.mkdirSync(fresh); fs.writeFileSync(other, 'x'); fs.writeFileSync(path.join(old, 'page'), 'x');
  const now = Date.now(); fs.utimesSync(old, new Date(now - 3600e3), new Date(now - 3600e3));
  assert.equal(sweepStale(dir, 10 * 60 * 1000), 1); assert.deepEqual(fs.readdirSync(dir).sort(), ['keep.txt', 'p-fresh']); assert.equal(sweepStale(path.join(dir, 'missing')), 0, 'no folder, nothing to do');
  tidy(dir);
});

// ------------------------------------------------------------------------------------------------ the client (a fake worker)
function fakeWorker({ answer = null } = {}) {
  const handlers = {}, worker = { posted: [], terminated: false,
    on(event, fn) { handlers[event] = fn; }, terminate() { this.terminated = true; setImmediate(() => handlers.exit && handlers.exit(1)); },
    postMessage(message) {   // answer(message): an answer of its own, null for no answer at all, undefined for the ordinary one
      this.posted.push(message);
      setImmediate(() => { let reply = answer ? answer(message) : undefined; if (reply === undefined) reply = message.op === 'list' ? { id: message.id, ok: true, result: { solid: false, encrypted: false, entries: [{ position: 0, name: 'a.jpg', size: 3 }] } } : { id: message.id, ok: true, result: { name: 'a.jpg', bytes: new Uint8Array([1, 2, 3, message.position]) } }; if (reply) handlers.message(reply); });
    },
    emit(event, value) { handlers[event](value); } };
  return worker;
}
function clientFor(options = {}) {
  const dir = scratch(), file = path.join(dir, 'book.cbr'); fs.writeFileSync(file, 'rar data'); const spawned = [];
  const client = createRarClient({ spawn: () => { const worker = (options.make || fakeWorker)(); spawned.push(worker); return worker; }, makeReader: options.makeReader || (() => { throw new Error('no reader'); }), idleMs: options.idleMs || 60000, ...(options.cache || {}) });
  return { client, spawned, file, dir };
}

test('the client starts ONE worker when first needed, sends requests with ids, and gives back a list and Buffers', async () => {
  const { client, spawned, file, dir } = clientFor(); assert.equal(spawned.length, 0, 'nothing started yet');
  const list = await client.list(file); assert.deepEqual(list.entries, [{ position: 0, name: 'a.jpg', size: 3 }]);
  const page = await client.read(file, 7); assert.ok(Buffer.isBuffer(page.bytes)); assert.deepEqual([...page.bytes], [1, 2, 3, 7]); assert.equal(page.name, 'a.jpg');
  assert.equal(spawned.length, 1, 'one worker for both'); assert.deepEqual(spawned[0].posted.map(m => [m.op, m.file === file]), [['list', true], ['read', true]]); assert.notEqual(spawned[0].posted[0].id, spawned[0].posted[1].id);
  client.close(); assert.equal(spawned[0].terminated, true); tidy(dir);
});

test('a page asked for twice is unpacked once (the last pages are kept), asks at the same moment share one answer, and a changed file is not served from the keep', async () => {
  const { client, spawned, file, dir } = clientFor();
  const [one, two] = await Promise.all([client.read(file, 1), client.read(file, 1)]); assert.equal(one, two, 'the same answer'); assert.equal(spawned[0].posted.filter(m => m.op === 'read').length, 1);
  await client.read(file, 1); assert.equal(spawned[0].posted.filter(m => m.op === 'read').length, 1, 'kept');
  await client.list(file); await client.list(file); assert.equal(spawned[0].posted.filter(m => m.op === 'list').length, 2, 'a list asked after the first has finished is asked again (the reader keeps its own)');
  fs.writeFileSync(file, 'changed archive!!'); const later = new Date(Date.now() + 5000); fs.utimesSync(file, later, later);
  await client.read(file, 1); assert.equal(spawned[0].posted.filter(m => m.op === 'read').length, 2, 'the file changed: asked again');
  client.close(); tidy(dir);
});

test('the keep is limited: the oldest pages go first, by count and by bytes', async () => {
  const counted = clientFor({ cache: { cachePages: 2 } });
  for (const i of [1, 2, 3]) await counted.client.read(counted.file, i);
  assert.equal(counted.client._state().cached, 2); await counted.client.read(counted.file, 3); await counted.client.read(counted.file, 1);
  assert.equal(counted.spawned[0].posted.filter(m => m.op === 'read').length, 4, 'page 3 was kept, page 1 had gone and was read again'); counted.client.close(); tidy(counted.dir);
  const big = clientFor({ make: () => fakeWorker({ answer: message => ({ id: message.id, ok: true, result: { name: 'a.jpg', bytes: new Uint8Array(1000) } }) }), cache: { cacheBytes: 2500 } });
  for (const i of [1, 2, 3, 4]) await big.client.read(big.file, i);
  assert.ok(big.client._state().cachedBytes <= 2500 && big.client._state().cached === 2, JSON.stringify(big.client._state())); big.client.close(); tidy(big.dir);
});

test('errors from the worker keep their code and message; a worker that stops fails what was waiting and is started again for the next request', async () => {
  const { client, spawned, file, dir } = clientFor({ make: () => fakeWorker({ answer: message => message.position === 13 ? { id: message.id, ok: false, error: { message: 'This RAR archive is damaged or incomplete and could not be read.', code: 'damaged' } } : message.position === 99 ? null : undefined }) });
  await assert.rejects(client.read(file, 13), error => error instanceof RarReadError && error.code === 'damaged' && /damaged/.test(error.message));
  const waiting = client.read(file, 99); await new Promise(resolve => setImmediate(resolve)); spawned[0].emit('error', new Error('worker crashed'));
  await assert.rejects(waiting, error => error.code === 'failed' && error.message === 'The RAR reader stopped.' && /worker crashed/.test(error.detail), 'told in fixed words; the reason is kept for the log');
  const again = await client.read(file, 5); assert.deepEqual([...again.bytes], [1, 2, 3, 5]); assert.equal(spawned.length, 2, 'a new worker');
  client.close(); tidy(dir);
});

test('a worker that is not needed any more is stopped after the idle time, and started again by the next request', async () => {
  const { client, spawned, file, dir } = clientFor({ idleMs: 40 }); await client.read(file, 1); assert.equal(client._state().worker, true);
  await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(spawned[0].terminated, true, 'stopped to give its memory back'); assert.equal(client._state().worker, false);
  await client.read(file, 2); assert.equal(spawned.length, 2); client.close(); tidy(dir);
});

test('when no worker can be started the same reader runs in the main thread', async () => {
  const dir = scratch(), file = path.join(dir, 'book.cbr'); fs.writeFileSync(file, 'x'); const calls = [], warned = [];
  const client = createRarClient({ spawn: () => { throw new Error('Worker is not available here'); }, makeReader: () => ({ list: async f => { calls.push(['list', f]); return { solid: false, entries: [] }; }, read: async (f, p) => { calls.push(['read', f, p]); return { name: 'z.png', bytes: Buffer.from('zz') }; } }), log: (...a) => warned.push(a) });
  assert.deepEqual(await client.list(file), { solid: false, entries: [] }); assert.equal((await client.read(file, 4)).bytes.toString(), 'zz'); assert.deepEqual(calls.map(c => c[0]), ['list', 'read']); assert.equal(warned.length >= 1, true, 'said why');
  client.close(); tidy(dir);
});

const tick = () => new Promise(resolve => setImmediate(resolve));
test('a worker that exits late fails only what was given to IT: a request that went to its replacement is not touched', async () => {
  const { client, spawned, file, dir } = clientFor({ make: () => fakeWorker({ answer: message => message.position === 1 ? undefined : null }) });
  assert.deepEqual([...(await client.read(file, 1)).bytes], [1, 2, 3, 1], 'the first worker has answered once');
  const stuck = client.read(file, 2); stuck.catch(() => {}); await tick(); spawned[0].emit('error', new Error('boom')); await assert.rejects(stuck, error => error.code === 'failed', 'what it was given is failed');
  const next = client.read(file, 3); await tick(); assert.equal(spawned.length, 2, 'a replacement was started for the next request'); assert.equal(client._state().pending, 1);
  spawned[0].emit('exit', 1);   // the old worker's exit arrives now, late
  assert.equal(client._state().pending, 1, 'the request of the new worker is still waiting'); spawned[1].emit('message', { id: spawned[1].posted[0].id, ok: true, result: { name: 'a.jpg', bytes: new Uint8Array([9, 9]) } });
  assert.deepEqual([...(await next).bytes], [9, 9]); client.close(); tidy(dir);
});

test('the idle wait never stops a worker that has a request in flight, however long it takes; it starts again from the answer', async () => {
  const { client, spawned, file, dir } = clientFor({ idleMs: 40, make: () => fakeWorker({ answer: () => null }) });
  const slow = client.read(file, 5); await new Promise(resolve => setTimeout(resolve, 260));
  assert.equal(spawned[0].terminated, false, 'five times the idle time and still working'); assert.equal(client._state().pending, 1);
  spawned[0].emit('message', { id: spawned[0].posted[0].id, ok: true, result: { name: 'a.jpg', bytes: new Uint8Array([5]) } }); assert.deepEqual([...(await slow).bytes], [5]);
  await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(spawned[0].terminated, true, 'stopped once it has been idle'); client.close(); tidy(dir);
});

test('a worker that dies before it has ever answered (a module missing, a file that cannot be loaded) is not tried again: the reader runs in the main thread, and what was waiting is asked of it', async () => {
  const dir = scratch(), file = path.join(dir, 'book.cbr'); fs.writeFileSync(file, 'x'); const spawned = [], warned = [], asked = [];
  const client = createRarClient({ spawn: () => { const worker = fakeWorker({ answer: () => null }); spawned.push(worker); return worker; }, makeReader: () => ({ list: async () => ({ entries: [] }), read: async (f, p) => { asked.push(p); return { name: 'z.png', bytes: Buffer.from('in the main thread ' + p) }; } }), log: (...a) => warned.push(a) });
  const waiting = client.read(file, 2); await tick(); spawned[0].emit('error', new Error("Cannot find module 'node-unrar-js'"));
  assert.equal((await waiting).bytes.toString(), 'in the main thread 2', 'the request that was waiting was answered by the reader in the main thread');
  assert.equal((await client.read(file, 3)).bytes.toString(), 'in the main thread 3'); assert.equal(spawned.length, 1, 'no second worker'); assert.deepEqual(asked, [2, 3]); assert.equal(client._state().mainThreadOnly, true); assert.ok(warned.length >= 1, 'said why');
  client.close(); tidy(dir);
});

test('a page bigger than the whole keep is read each time rather than held', async () => {
  const { client, spawned, file, dir } = clientFor({ make: () => fakeWorker({ answer: message => ({ id: message.id, ok: true, result: { name: 'a.jpg', bytes: new Uint8Array(3000) } }) }), cache: { cacheBytes: 2500 } });
  await client.read(file, 1); await client.read(file, 1); assert.equal(spawned[0].posted.filter(m => m.op === 'read').length, 2); assert.equal(client._state().cached, 0); client.close(); tidy(dir);
});

const leakyAnswer = message => message.position === 1 ? { id: message.id, ok: false, error: { message: 'This RAR archive refers to other files, which Leaf will not read.', code: 'damaged', leaky: true } } : message.position === 99 ? null : undefined;
test('a worker whose engine has been leaking (refused "file copy" pages: about 1.5 MB each) is replaced after 25 of them, and the next request is served by a fresh one', async () => {
  const { client, spawned, file, dir } = clientFor({ make: () => fakeWorker({ answer: leakyAnswer }) });
  for (let i = 0; i < 24; i++) await assert.rejects(client.read(file, 1), error => error.code === 'damaged' && /refers to other files/.test(error.message));
  assert.equal(spawned[0].terminated, false, '24 are not enough'); await assert.rejects(client.read(file, 1), error => error.code === 'damaged');
  assert.equal(spawned[0].terminated, true, 'the 25th: replaced'); assert.deepEqual([...(await client.read(file, 2)).bytes], [1, 2, 3, 2], 'a fresh worker serves the next request'); assert.equal(spawned.length, 2);
  for (let i = 0; i < 24; i++) await assert.rejects(client.read(file, 1)); assert.equal(spawned[1].terminated, false, 'and the count starts again from nothing'); client.close(); tidy(dir);
});

test('the replacement waits until nothing else is waiting for the worker, unless it has leaked a great deal (400): then at once', async () => {
  const waits = clientFor({ make: () => fakeWorker({ answer: leakyAnswer }) }), slow = waits.client.read(waits.file, 99); await tick();
  for (let i = 0; i < 25; i++) await assert.rejects(waits.client.read(waits.file, 1)); assert.equal(waits.spawned[0].terminated, false, 'a request is still waiting for it');
  waits.spawned[0].emit('message', { id: waits.spawned[0].posted[0].id, ok: true, result: { name: 'a.jpg', bytes: new Uint8Array([7]) } }); assert.deepEqual([...(await slow).bytes], [7], 'it was answered');
  assert.equal(waits.spawned[0].terminated, true, 'and then the worker was replaced'); waits.client.close(); tidy(waits.dir);
  const heavy = clientFor({ make: () => fakeWorker({ answer: leakyAnswer }) }), stuck = heavy.client.read(heavy.file, 99); stuck.catch(() => {}); await tick();
  for (let i = 0; i < 400; i++) await assert.rejects(heavy.client.read(heavy.file, 1)); assert.equal(heavy.spawned[0].terminated, true, '400 leaks: replaced although something was waiting');
  await assert.rejects(stuck, error => error.code === 'failed' && error.message === 'The RAR reader stopped.'); heavy.client.close(); tidy(heavy.dir);
});

test('a missing file is reported as a missing file, not as a crash', async () => {
  const { client, file, dir } = clientFor(); fs.rmSync(file);
  await assert.rejects(client.list(file), error => error instanceof RarReadError && error.code === 'missing' && /no longer available/.test(error.message)); await assert.rejects(client.read(file, 0), error => error instanceof RarReadError && error.code === 'missing'); client.close(); tidy(dir);
});

withEngine('the real worker thread does the same as the reader: it lists and gives pages, over messages, and is stopped by close()', async () => {
  const { Worker } = require('node:worker_threads'), dir = scratch(), file = path.join(dir, 'real.cbr'), tmp = path.join(dir, 'tmp'), pages = Array.from({ length: 6 }, (_, i) => ({ name: 'q' + i + '.jpg', data: Buffer.from('real worker page ' + i + '.'.repeat(1000 * i)) }));
  fs.writeFileSync(file, buildRar5(pages).buffer);
  const client = createRarClient({ spawn: () => new Worker(path.join(import.meta.dirname, '..', 'src', 'main', 'rar', 'rar-worker.cjs'), { workerData: { tmpRoot: tmp } }), makeReader: () => { throw new Error('the worker should work'); } });
  const list = await client.list(file); assert.deepEqual(list.entries.map(e => e.name), pages.map(p => p.name));
  const got = await Promise.all([5, 0, 3, 3].map(i => client.read(file, i))); [5, 0, 3, 3].forEach((i, k) => assert.ok(got[k].bytes.equals(pages[i].data), 'page ' + i));
  try { await assert.rejects(client.read(file, 77), error => error.code === 'no-page'); } finally { client.close(); }
  assert.deepEqual(fs.readdirSync(tmp), []); tidy(dir);
});

// ------------------------------------------------------------------------------------------------ the routes
function app() { const handlers = {}; return { handlers, get: (route, fn) => { handlers[route] = fn; } }; }
function response() { const res = { statusCode: 200, headers: {}, headersSent: false, body: undefined, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; this.headersSent = true; return this; }, send(value) { this.body = value; this.headersSent = true; return this; }, end() { this.body = undefined; this.headersSent = true; return this; }, setHeader(name, value) { this.headers[name] = value; } }; return res; }
function routes({ books = {}, client = {}, rar = () => true, exists = () => true, stat = () => ({ size: 1234, mtimeMs: 1700000000000.5 }), log = () => {} } = {}) {
  const web = app(); registerRarRoutes({ web, bookById: id => books[id], client, isRarFile: rar, fsImpl: { existsSync: exists, statSync: stat }, log });
  const call = async (route, id, query = {}, headers = {}) => { const res = response(); await web.handlers[route]({ params: { id }, query, headers }, res); return res; }; return { web, call };
}

test('the list route: 404 for an unknown book, 410 when the file is gone, 415 when it is not a RAR (the page then reads it the ordinary way), the list otherwise', async () => {
  const client = { list: async () => ({ solid: true, encrypted: false, entries: [{ position: 0, name: 'a.jpg', size: 3, unique: true, encrypted: false }] }) }, books = { b1: { id: 'b1', path: 'C:\\books\\x.cbr' } };
  let r = routes({ books, client }); assert.equal((await r.call('/api/book/:id/rar-pages', 'nope')).statusCode, 404);
  r = routes({ books, client, exists: () => false }); const gone = await r.call('/api/book/:id/rar-pages', 'b1'); assert.equal(gone.statusCode, 410); assert.match(gone.body.error, /no longer available/);
  r = routes({ books, client, rar: () => false }); const notRar = await r.call('/api/book/:id/rar-pages', 'b1'); assert.equal(notRar.statusCode, 415);
  r = routes({ books, client }); const ok = await r.call('/api/book/:id/rar-pages', 'b1'); assert.equal(ok.statusCode, 200); assert.deepEqual(ok.body, { solid: true, pages: [{ position: 0, name: 'a.jpg', size: 3 }], unreadable: 0 }); assert.equal(ok.headers['Cache-Control'], 'private, no-cache');
  assert.equal(JSON.stringify(ok.body).includes('books'), false, 'the path of the book is never sent');
  const allLocked = routes({ books, client: { list: async () => ({ solid: false, entries: [{ position: 0, name: 'a.jpg', size: 3, encrypted: true }, { position: 1, name: 'b.jpg', size: 3, encrypted: true }] }) } }), locked = await allLocked.call('/api/book/:id/rar-pages', 'b1');
  assert.equal(locked.statusCode, 422); assert.equal(locked.body.error, 'This RAR archive is password protected, which Leaf cannot open.', 'encrypted files: said at once, not page by page');
  const oneLocked = routes({ books, client: { list: async () => ({ solid: false, entries: [{ position: 0, name: 'a.jpg', size: 3, encrypted: false }, { position: 1, name: 'b.jpg', size: 3, encrypted: true }] }) } }); assert.equal((await oneLocked.call('/api/book/:id/rar-pages', 'b1')).statusCode, 200, 'only some files encrypted: the rest can be read');
  const empty = routes({ books, client: { list: async () => ({ solid: false, entries: [] }) } }); assert.deepEqual((await empty.call('/api/book/:id/rar-pages', 'b1')).body, { solid: false, pages: [], unreadable: 0 });
});

test('the page route: a position from 0 to 9,999,999 only, the picture with its type and a cache time, and the errors of the reader as statuses', async () => {
  const seen = [], client = { read: async (file, position) => { seen.push([file, position]); return { name: 'Page 01.PNG', bytes: Buffer.from('PICTURE') }; } }, books = { b1: { id: 'b1', path: 'C:\\books\\x.cbr' } };
  const r = routes({ books, client });
  for (const bad of [undefined, '', '-1', '1.5', 'abc', '1e3', '12345678', ['1', '2'], ' 1', '0x10']) { const res = await r.call('/api/book/:id/rar-page', 'b1', { i: bad }); assert.equal(res.statusCode, 400, JSON.stringify(bad)); }
  assert.deepEqual(seen, [], 'nothing was read for a bad position');
  const ok = await r.call('/api/book/:id/rar-page', 'b1', { i: '0042' }); assert.equal(ok.statusCode, 200); assert.equal(ok.body.toString(), 'PICTURE'); assert.deepEqual(seen, [['C:\\books\\x.cbr', 42]]);
  assert.equal(ok.headers['Content-Type'], 'image/png'); assert.equal(ok.headers['Cache-Control'], 'private, no-cache'); assert.equal(ok.headers['ETag'], 'W/"1234-1700000000000-42"', 'the size and time of the archive and the place of the page');
  assert.equal((await r.call('/api/book/:id/rar-page', 'zzz', { i: '1' })).statusCode, 404);
  for (const [code, status] of [['password', 422], ['damaged', 422], ['too-large', 413], ['no-page', 404], ['missing', 410], ['failed', 500]]) {
    const logged = [], failing = routes({ books, log: (...a) => logged.push(a), client: { read: async () => { throw Object.assign(new Error('because ' + code), { code }); } } }), res = await failing.call('/api/book/:id/rar-page', 'b1', { i: '3' });
    assert.equal(res.statusCode, status, String(code)); assert.equal(res.body.error, 'because ' + code); assert.equal(logged.length, code === 'failed' ? 1 : 0, 'only a failure nobody can act on is logged');
  }
  // anything that is not one of the reader's own errors (a system error with the path of a file in its text) is not passed on: fixed words to the page, the real text to the log
  const logged = [], leaky = routes({ books, log: (...a) => logged.push(a), client: { read: async () => { throw new Error("EPERM: operation not permitted, open 'C:\\Users\\someone\\Secret Folder\\comic.cbr'"); } } }), said = await leaky.call('/api/book/:id/rar-page', 'b1', { i: '3' });
  assert.equal(said.statusCode, 500); assert.equal(said.body.error, 'This RAR archive could not be read.'); assert.equal(JSON.stringify(said.body).includes('Secret'), false); assert.ok(/Secret Folder/.test(String(logged[0][1])), 'the log has the real reason');
  const noCode = routes({ books, client: { read: async () => { throw Object.assign(new Error('odd'), { code: 'EWHATEVER' }); } } }); assert.equal((await noCode.call('/api/book/:id/rar-page', 'b1', { i: '3' })).body.error, 'This RAR archive could not be read.', 'a code that is not the reader\'s is not trusted either');
});

test('a page the browser has already is "not modified" without being unpacked; a file that was replaced (another size or time) or another page is sent again; a tag that cannot be made just means no caching', async () => {
  const seen = [], client = { read: async (file, position) => { seen.push(position); return { name: 'p.jpg', bytes: Buffer.from('JPEG' + position) }; } }, books = { b1: { id: 'b1', path: 'C:\\books\\x.cbr' } }, tag = 'W/"1234-1700000000000-7"';
  const r = routes({ books, client }), again = await r.call('/api/book/:id/rar-page', 'b1', { i: '7' }, { 'if-none-match': tag });
  assert.equal(again.statusCode, 304); assert.equal(again.body, undefined); assert.deepEqual(seen, [], 'nothing was unpacked'); assert.equal(again.headers['ETag'], tag); assert.equal(again.headers['Cache-Control'], 'private, no-cache');
  assert.equal((await r.call('/api/book/:id/rar-page', 'b1', { i: '7' }, { 'if-none-match': 'W/"x", ' + tag + ' , W/"y"' })).statusCode, 304, 'one of several tags');
  for (const stale of ['W/"1234-1700000000000-8"', 'W/"1235-1700000000000-7"', 'W/"1234-1700000000001-7"', '', '*', 'W/"1234-1700000000000-7"x']) { const res = await r.call('/api/book/:id/rar-page', 'b1', { i: '7' }, stale ? { 'if-none-match': stale } : {}); assert.equal(res.statusCode, 200, JSON.stringify(stale)); }
  assert.equal(seen.length, 6, 'each of those was unpacked');
  const changed = routes({ books, client, stat: () => ({ size: 1234, mtimeMs: 1800000000000 }) }); assert.equal((await changed.call('/api/book/:id/rar-page', 'b1', { i: '7' }, { 'if-none-match': tag })).statusCode, 200, 'the file was replaced: the old tag no longer fits');
  const noStat = routes({ books, client, stat: () => { throw new Error('EPERM'); } }), res = await noStat.call('/api/book/:id/rar-page', 'b1', { i: '7' }, { 'if-none-match': tag });
  assert.equal(res.statusCode, 200); assert.equal(res.headers['ETag'], undefined); assert.equal(res.headers['Cache-Control'], 'private, no-cache');
});

test('the picture types: by the extension, case does not matter, anything else is plain bytes', () => {
  assert.equal(typeOf('a.JPG'), 'image/jpeg'); assert.equal(typeOf('x/y.jpeg'), 'image/jpeg'); assert.equal(typeOf('p.webp'), 'image/webp'); assert.equal(typeOf('p.avif'), 'image/avif'); assert.equal(typeOf('p.gif'), 'image/gif'); assert.equal(typeOf('p.bmp'), 'image/bmp');
  assert.equal(typeOf('notes.txt'), 'application/octet-stream'); assert.equal(typeOf('noextension'), 'application/octet-stream');
});

// ------------------------------------------------------------------------------------------------ wiring
test('wired in: the client with a worker (and the same reader as the fallback), the two routes before the book file route, the same two routes passed on to a connected library, the worker stopped on quit', () => {
  const main = read('../src/main/main.cjs');
  assert.match(main, /const rarClient = require\('\.\/rar\/rar-client\.cjs'\)\.createRarClient\(\{\n\s+spawn: \(\) => \{\n\s+const \{ Worker \} = require\('node:worker_threads'\);/);
  assert.match(main, /const unpacked = file\.replace\(\/app\\\.asar\(\?=\[\\\\\/\]\)\/, 'app\.asar\.unpacked'\);\n\s+if \(unpacked !== file && fs\.existsSync\(unpacked\)\) file = unpacked;/, 'a worker thread loads a real file, so the unpacked copy is used inside the installed app');
  assert.match(main, /makeReader: \(\) => rarReader\.createRarReader\(\{ unrar: require\('node-unrar-js'\), tmpRoot: rarTmp \}\),/);
  assert.match(main, /rarTmpRoot = path\.join\(os\.tmpdir\(\), 'leaf-rar'\), rarTmp = path\.join\(rarTmpRoot, String\(process\.pid\)\);/, 'each running Leaf has private folders of its own');
  assert.match(main, /rarReader\.sweepDeadInstances\(rarTmpRoot\);\nrarReader\.sweepStale\(rarTmp\);/, 'those of Leafs that are gone, and this one\'s old ones, are removed at start');
  assert.match(main, /rarClient\.close\(\); zipClient\.close\(\); try \{ fs\.rmSync\(rarTmp, \{ recursive: true, force: true \}\); \} catch \{\} summaryService/, 'and this one\'s at quit');
  assert.ok(main.indexOf("registerRarRoutes({ web, bookById, client: rarClient, isRarFile: rarReader.isRarFile, log: (...args) => console.warn(...args) });") > 0 && main.indexOf('registerRarRoutes') < main.indexOf("web.get('/api/book/:id/file'"), 'the routes are registered right before the book file route');
  assert.match(main, /hostBookMethods = \{ file: \['GET', 'HEAD'\], cover: \['GET', 'HEAD'\], 'rar-pages': \['GET', 'HEAD'\], 'rar-page': \['GET', 'HEAD'\],/);
  assert.match(main, /if \(kind === 'file' \|\| kind === 'cover' \|\| kind === 'rar-pages' \|\| kind === 'rar-page' \|\| kind === 'zip-pages' \|\| kind === 'zip-page' \|\| kind === 'audio-info' \|\| kind === 'audio-track'\) return await hostConn\.pipe\(req, res, '\/api\/book\/' \+ hostId \+ '\/' \+ kind \+ \(kind === 'cover' \|\| kind === 'rar-page' \|\| kind === 'zip-page' \|\| kind === 'audio-track' \? query : ''\), \{ revalidate: kind === 'cover' \}\);/, 'a book of a connected library: its page number travels with the request');
  assert.match(main, /app\.on\('before-quit', \(\) => \{ quitting = true; trayController\.hide\(\); rarClient\.close\(\);/);
  assert.ok(main.indexOf('const rarClient = ') < main.indexOf('async function startServer()'), 'defined before the server is made');
});

test('packaged: node-unrar-js is a dependency of the app (not only a build tool), and the worker and the engine stay unpacked so a worker thread can load them', () => {
  const pkg = JSON.parse(read('../package.json')), lock = read('../pnpm-lock.yaml');
  assert.equal(pkg.dependencies['node-unrar-js'], '2.0.2'); assert.equal(pkg.devDependencies['node-unrar-js'], undefined);
  assert.ok(pkg.build.asarUnpack.includes('node_modules/node-unrar-js/**') && pkg.build.asarUnpack.includes('src/main/rar/**'));
  assert.ok(pkg.build.files.includes('src/main/**/*'), 'the worker file is in the package');
  const importer = lock.slice(lock.indexOf('importers:'), lock.indexOf('\npackages:')), dependencies = importer.slice(importer.indexOf('    dependencies:'), importer.indexOf('    devDependencies:'));
  assert.match(dependencies, /      node-unrar-js:\n        specifier: 2\.0\.2\n        version: 2\.0\.2\n/, 'the lockfile lists it under dependencies'); assert.doesNotMatch(importer.slice(importer.indexOf('    devDependencies:')), /node-unrar-js/);
});

test('the worker file does what it should: runs the reader on messages, hands pages over with a copy of their own, and answers every failure instead of dying', () => {
  const worker = read('../src/main/rar/rar-worker.cjs');
  assert.match(worker, /createRarReader\(\{ unrar: require\('node-unrar-js'\), tmpRoot: workerData && workerData\.tmpRoot \|\| undefined \}\)/);
  assert.match(worker, /copy = new Uint8Array\(bytes\)/); assert.match(worker, /parentPort\.postMessage\(\{ id, ok: true, result: \{ name, bytes: copy \} \}, \[copy\.buffer\]\)/);
  assert.match(worker, /catch \(error\) \{ parentPort\.postMessage\(\{ id, ok: false, error: \{ message: error && error\.message \|\| 'The RAR reader failed\.', code: error && error\.code \|\| 'failed', leaky: !!\(error && error\.leaky\) \} \}\); \}/, 'every failure is answered, with the mark that tells the client the engine has been leaking');
});

test('the list route counts the pages the reader would refuse for their size (over 256 MB) as unreadable, so that the page reads such an archive itself; exactly 256 MB is still read', async () => {
  const MIB = 1024 * 1024, entry = (position, size) => ({ position, name: 'p' + position + '.jpg', size, unique: true, encrypted: false });
  const client = { list: async () => ({ solid: false, encrypted: false, entries: [entry(0, 3), entry(1, 256 * MIB), entry(2, 256 * MIB + 1), entry(3, 600 * MIB)] }) }, books = { b1: { id: 'b1', path: 'C:\\books\\x.cbr' } };
  const r = routes({ books, client }); const ok = await r.call('/api/book/:id/rar-pages', 'b1'); assert.equal(ok.statusCode, 200); assert.equal(ok.body.unreadable, 2); assert.equal(ok.body.pages.length, 4, 'every page is still listed');
});
