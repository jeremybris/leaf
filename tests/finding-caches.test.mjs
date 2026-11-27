// Run with: node --test
// Settings > Library, at its foot (1.9.7): "Delete local cache for finding panels and indexes", followed by what the two caches take on this computer's drive.
// The caches: the panels found on comic pages with the balloons read on them (`panels`, `balloons`), and the indexes of the books (`pdf-index`, `comic-index`), in the reader's store (the window's IndexedDB)
// and in the program's folders (what this computer found itself: `findings`; what the host sent: `downloaded`). Nothing else goes: the page numbers, the text for searching, the colour verdicts, the puzzles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createFindings, PANEL_FINDING_KINDS, INDEX_FINDING_KINDS, KINDS } = require('../src/main/findings.cjs');
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = read('src/renderer/index.html'), src = read('src/renderer/src.js'), main = read('src/main/main.cjs'), offline = read('src/renderer/offline-store.js'), css = read('src/renderer/style.css');
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-finding-caches-'));

const BOOK = '0123456789ab', HOST_BOOK = 'h0123456789cd';
async function fill(store) {
  for (const key of [
    `panels:${BOOK}:1000:2000:page 1.png:v1`, `panels:${BOOK}:1000:2000:page 2.png:v1`, `balloons:${BOOK}:1000:2000:page 1.png:v1`, `panels:${HOST_BOOK}:5:6:pdf3:v1`,
    `pdf-index:${BOOK}:1000:2000`, `comic-index:${HOST_BOOK}:5:6`,
    `pdf-text:${BOOK}:1000:2000`, `comic-text:${HOST_BOOK}:5:6`, `pdf-pages:${BOOK}:1000:2000`, `mono:${BOOK}:1000:2000`, `puzzle:${BOOK}:1000:2000`,
  ]) assert.ok(await store.put(key, { filler: 'x'.repeat(100) }), key);
}

test('the two groups of kinds are kinds the findings keep: the panels and the balloons, the two indexes', () => {
  assert.deepEqual(PANEL_FINDING_KINDS, ['panels', 'balloons']); assert.deepEqual(INDEX_FINDING_KINDS, ['pdf-index', 'comic-index']);
  for (const kind of [...PANEL_FINDING_KINDS, ...INDEX_FINDING_KINDS]) assert.ok(KINDS.has(kind), kind);
});

test('the findings measure the two groups together and let them go, and nothing else goes', async () => {
  const dir = tempDir(), store = createFindings({ dir });
  await fill(store);
  const panels = await store.sizeOfKinds(PANEL_FINDING_KINDS), indexes = await store.sizeOfKinds(INDEX_FINDING_KINDS);
  assert.equal(panels.files, 4, 'three pages of panels... and the balloons: 2 + 1 + 1'); assert.equal(indexes.files, 2);
  assert.ok(panels.bytes > 4 * 100 && indexes.bytes > 2 * 100);
  const one = await store.sizeOfKind('panels'), two = await store.sizeOfKind('balloons'); assert.equal(panels.files, one.files + two.files); assert.equal(panels.bytes, one.bytes + two.bytes);
  const before = await store.size();
  await store.clearKinds([...PANEL_FINDING_KINDS, ...INDEX_FINDING_KINDS]);
  assert.deepEqual(await store.sizeOfKinds(PANEL_FINDING_KINDS), { bytes: 0, files: 0 }); assert.deepEqual(await store.sizeOfKinds(INDEX_FINDING_KINDS), { bytes: 0, files: 0 });
  for (const [kind, id] of [['pdf-text', BOOK], ['comic-text', HOST_BOOK], ['pdf-pages', BOOK], ['mono', BOOK], ['puzzle', BOOK]]) assert.ok(await store.get(id, kind), kind + ' stays');
  assert.equal((await store.size()).files, before.files - 6, 'the six records of the two groups are gone');
  assert.deepEqual(await store.sizeOfKinds([]), { bytes: 0, files: 0 });
  await store.clear();
});

test('a folder that does not exist yet measures as nothing and clears without a complaint', async () => {
  const store = createFindings({ dir: path.join(tempDir(), 'not-yet') });
  assert.deepEqual(await store.sizeOfKinds([...PANEL_FINDING_KINDS, ...INDEX_FINDING_KINDS]), { bytes: 0, files: 0 }); await store.clearKinds(PANEL_FINDING_KINDS);
});

// ---- the routes of the program, run with the real findings on two folders (its own, and the host's handed over)
function routes(own, fetched, local = true) {
  const handlers = {}, web = { get: (route, fn) => { handlers['GET ' + route] = fn; }, delete: (route, fn) => { handlers['DELETE ' + route] = fn; } };
  const lines = main.split('\n').filter(text => text.includes("'/api/panel-index-cache'")); assert.equal(lines.length, 2, 'a route to measure and one to delete');
  new Function('web', 'localRequest', 'findings', 'downloaded', 'findingsModule', lines.join('\n'))(web, () => local, own, fetched, { PANEL_FINDING_KINDS, INDEX_FINDING_KINDS });
  const call = async (name, req = {}) => { const out = { code: 200, body: null }; const res = { status(code) { out.code = code; return this; }, json(body) { out.body = body; return this; } }; await handlers[name](req, res); return out; };
  return { get: () => call('GET /api/panel-index-cache'), delete: () => call('DELETE /api/panel-index-cache') };
}

test('the routes: the size is this computer\'s own findings and the host\'s handed over, panels and indexes apart and together; the delete empties both folders', async () => {
  const own = createFindings({ dir: tempDir() }), fetched = createFindings({ dir: tempDir() });
  await fill(own); await fetched.put(`panels:${HOST_BOOK}:5:6:pdf4:v1`, { filler: 'y'.repeat(300) }); await fetched.put(`pdf-index:${HOST_BOOK}:5:6`, { filler: 'z'.repeat(200) }); await fetched.put(`pdf-text:${HOST_BOOK}:5:6`, { filler: 'q' });
  const api = routes(own, fetched);
  const got = (await api.get()).body, ownPanels = await own.sizeOfKinds(PANEL_FINDING_KINDS), fetchedPanels = await fetched.sizeOfKinds(PANEL_FINDING_KINDS), ownIndexes = await own.sizeOfKinds(INDEX_FINDING_KINDS), fetchedIndexes = await fetched.sizeOfKinds(INDEX_FINDING_KINDS);
  assert.equal(got.panels.files, ownPanels.files + fetchedPanels.files); assert.equal(got.panels.bytes, ownPanels.bytes + fetchedPanels.bytes); assert.equal(got.panels.files, 5);
  assert.equal(got.indexes.files, ownIndexes.files + fetchedIndexes.files); assert.equal(got.indexes.bytes, ownIndexes.bytes + fetchedIndexes.bytes); assert.equal(got.indexes.files, 3);
  assert.equal(got.files, 8); assert.equal(got.bytes, got.panels.bytes + got.indexes.bytes);
  const done = await api.delete(); assert.deepEqual(done.body, { ok: true });
  assert.deepEqual((await api.get()).body, { panels: { bytes: 0, files: 0 }, indexes: { bytes: 0, files: 0 }, bytes: 0, files: 0 });
  assert.ok(await own.get(BOOK, 'pdf-text') && await fetched.get(HOST_BOOK, 'pdf-text'), 'the text kept for searching stays, on both');
});

test('the routes are for this computer only (a computer connected to it gets a 403, and nothing is touched)', async () => {
  const own = createFindings({ dir: tempDir() }), fetched = createFindings({ dir: tempDir() }); await fill(own);
  const api = routes(own, fetched, false), before = (await own.size()).files;
  const seen = await api.get(), tried = await api.delete();
  assert.equal(seen.code, 403); assert.equal(tried.code, 403); assert.equal((await own.size()).files, before);
});

// ---- the reader's own records (the window's IndexedDB), with a fake store that tells how it was used
function fakeStore(initial) {
  const records = new Map(initial.map(([key, value]) => [key, { id: key, value, savedAt: 1 }])), log = { opened: [], gets: [], deletes: [], modes: [] };
  const database = async () => ({ transaction(name, mode) {
    log.modes.push(mode); const tx = { oncomplete: null, onerror: null, onabort: null }; let pending = 0;
    const finish = () => { pending--; if (pending === 0) setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); };
    const store = {
      openKeyCursor() { const keys = [...records.keys()].sort(); let at = -1; const request = { result: null, onsuccess: null, onerror: null }; pending++;
        const step = () => setTimeout(() => { at++; request.result = at < keys.length ? { key: keys[at], continue: step } : null; request.onsuccess && request.onsuccess(); if (!request.result) finish(); }, 0); step(); return request; },
      get(key) { log.gets.push(key); const request = { result: undefined, onsuccess: null }; pending++; setTimeout(() => { request.result = records.get(key); request.onsuccess && request.onsuccess(); finish(); }, 0); return request; },
      delete(key) { if (mode !== 'readwrite') throw new Error('a delete in a read-only transaction'); log.deletes.push(key); const request = { onsuccess: null }; pending++; setTimeout(() => { records.delete(key); request.onsuccess && request.onsuccess(); finish(); }, 0); return request; },
    };
    tx.objectStore = () => store; return tx; } });
  return { records, log, database };
}
function readerFunctions(database) {
  const start = offline.indexOf('const panelCacheRecord='), end = offline.indexOf('\n}\n', offline.indexOf('export async function clearFindingReaderCache(){')) + 3;
  assert.ok(start > 0 && end > start);
  const code = offline.slice(start, end).replace(/export /g, '');
  return new Function('database', 'cacheStoreName', 'console', code + '\nreturn {findingReaderCacheSize,clearFindingReaderCache};')(database, 'reader-cache', { warn() {} });
}
const RECORDS = [
  [`panels:${BOOK}:1000:2000:page 1.png:v1`, { panels: [1, 2, 3] }], [`panels:${BOOK}:1000:2000:page 2.png:v1`, { panels: [4] }], [`balloons:${BOOK}:1000:2000:page 1.png:v1`, { balloons: [] }], [`panels:${HOST_BOOK}:5:6:pdf3:v1`, { panels: [] }],
  [`pdf-index:${BOOK}:1000:2000`, { chapters: ['a', 'b'] }], [`comic-index:${HOST_BOOK}:5:6`, { chapters: [] }],
  [`pdf-text:${BOOK}:1000:2000`, { text: 'long '.repeat(1000) }], [`comic-text:${HOST_BOOK}:5:6`, { text: 'x' }], [`pdf-pages:${BOOK}:1000:2000`, { labels: [] }], [`mono:${BOOK}:1000:2000`, { mono: true }], [`puzzle:${BOOK}:1000:2000`, { puzzle: false }], [`solution:${BOOK}:1000:2000:1`, { name: 'Solution 1' }],
  [`epub-locations:${BOOK}:1:2`, { locations: [] }], [`pdf-geometry:${BOOK}:1000:2000`, { w: 1 }],
];

test('the reader\'s store: the panels and balloons and the two indexes are counted and measured, the other records are not even opened', async () => {
  const fake = fakeStore(RECORDS), { findingReaderCacheSize } = readerFunctions(fake.database);
  const sizes = await findingReaderCacheSize();
  assert.equal(sizes.panels.records, 4); assert.equal(sizes.indexes.records, 2);
  const json = key => JSON.stringify(fake.records.get(key)).length;
  assert.equal(sizes.panels.bytes, [RECORDS[0], RECORDS[1], RECORDS[2], RECORDS[3]].reduce((total, [key]) => total + json(key), 0), 'the bytes as their JSON');
  assert.equal(sizes.indexes.bytes, json(RECORDS[4][0]) + json(RECORDS[5][0]));
  assert.equal(fake.log.gets.length, 6, 'only the six records of the two caches were read: the text of a book is not opened to be left alone'); assert.ok(fake.log.gets.every(key => /^(?:panels|balloons|pdf-index|comic-index):/.test(key)));
  assert.deepEqual(fake.log.modes, ['readonly']);
  assert.equal(fake.records.size, RECORDS.length, 'nothing was changed');
});

test('the reader\'s store: deleting takes the six records and leaves the others (text, page numbers, colour, puzzles and their solutions, locations, geometry)', async () => {
  const fake = fakeStore(RECORDS), { findingReaderCacheSize, clearFindingReaderCache } = readerFunctions(fake.database);
  await clearFindingReaderCache();
  assert.deepEqual([...fake.records.keys()].sort(), RECORDS.map(([key]) => key).filter(key => !/^(?:panels|balloons|pdf-index|comic-index):/.test(key)).sort());
  assert.equal(fake.records.size, 8); assert.deepEqual(fake.log.modes, ['readwrite']); assert.equal(fake.log.deletes.length, 6);
  assert.deepEqual(await findingReaderCacheSize(), { panels: { records: 0, bytes: 0 }, indexes: { records: 0, bytes: 0 } });
});

test('the reader\'s store: an empty store measures as nothing; a store that cannot be opened measures as nothing but cannot be deleted from without saying so', async () => {
  const { findingReaderCacheSize, clearFindingReaderCache } = readerFunctions(fakeStore([]).database);
  assert.deepEqual(await findingReaderCacheSize(), { panels: { records: 0, bytes: 0 }, indexes: { records: 0, bytes: 0 } }); await clearFindingReaderCache();
  const broken = readerFunctions(async () => { throw new Error('Local book storage is unavailable.'); });
  assert.deepEqual(await broken.findingReaderCacheSize(), { panels: { records: 0, bytes: 0 }, indexes: { records: 0, bytes: 0 } });
  await assert.rejects(broken.clearFindingReaderCache(), /unavailable/, 'the button says it could not delete');
});

// (the page's side, since 1.9.21: tests/cache-chart.test.mjs; the sizes and the means to empty a cache: tests/cache-report.test.mjs)

// ---- 1.9.8: the delete races the host's worker (it saves panels while Settings empties them): nothing throws, nothing is lost to it
test('emptying the caches while the worker saves into them does not fail, and no saved finding is lost to it', async () => {
  const dir = tempDir(), store = createFindings({ dir }), kinds = [...PANEL_FINDING_KINDS, ...INDEX_FINDING_KINDS];
  let stop = false, saved = 0, lost = 0;
  const writer = (async () => { for (let i = 0; !stop; i++) { const record = await store.put(`panels:${BOOK}:1000:2000:page ${i % 40}.png:v1`, { i }); if (record) saved++; else lost++; await store.put(`balloons:${BOOK}:1000:2000:page ${i % 40}.png:v1`, { i }); } })();
  let swept = 0; try { for (let i = 0; i < 60; i++) { await store.clearKinds(kinds); swept++; } } finally { stop = true; await writer; }   // (a sweep that throws fails the test; the worker is stopped all the same, or the test file would never end)
  assert.equal(swept, 60); assert.ok(saved > 0, 'the worker did save: ' + saved); assert.equal(lost, 0, 'no finding was lost to the delete');
  await store.clearKinds(kinds); assert.deepEqual(await store.sizeOfKinds(kinds), { bytes: 0, files: 0 }); await store.clear();
});

test('a kind or a book\'s folder that cannot be emptied does not keep the others, and what failed is told', async () => {
  const dir = tempDir(), store = createFindings({ dir }); await fill(store);
  const real = fs.promises.rm; let first = true;
  fs.promises.rm = async (target, options) => { if (first && /panels/.test(String(target))) { first = false; const error = new Error('directory not empty'); error.code = 'EPERM'; throw error; } return real(target, options); };
  try { await assert.rejects(store.clearKinds([...PANEL_FINDING_KINDS, ...INDEX_FINDING_KINDS]), /panels: /); } finally { fs.promises.rm = real; }
  assert.deepEqual(await store.sizeOfKinds(INDEX_FINDING_KINDS), { bytes: 0, files: 0 }, 'the indexes were emptied all the same');
  assert.ok((await store.sizeOfKinds(PANEL_FINDING_KINDS)).files < 4, 'and the panels of the other folders'); await store.clearKinds(PANEL_FINDING_KINDS); await store.clear();
});

test('the route empties both folders even when one fails, and answers with what failed', async () => {
  const good = createFindings({ dir: tempDir() }), bad = { sizeOfKinds: async () => ({ bytes: 0, files: 0 }), clearKinds: async () => { throw new Error('panels: disk busy'); } };
  await fill(good); const api = routes(bad, good), done = await api.delete();
  assert.equal(done.code, 500); assert.match(done.body.error, /disk busy/); assert.deepEqual(await good.sizeOfKinds([...PANEL_FINDING_KINDS, ...INDEX_FINDING_KINDS]), { bytes: 0, files: 0 }, 'the second store was emptied although the first failed');
  const okRoute = routes(good, good); assert.deepEqual((await okRoute.delete()).body, { ok: true });
});
