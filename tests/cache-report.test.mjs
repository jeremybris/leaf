// Run with: node --test
// cache-report.cjs (1.9.21): what Leaf keeps on a computer's drive in four caches, measured in parts as they are kept, and emptied wherever they are kept; the routes that give the pie charts of Settings > Library their sizes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createCacheReport, KINDS } = require('../src/main/cache-report.cjs');
const { createFindings, PANEL_FINDING_KINDS, INDEX_FINDING_KINDS } = require('../src/main/findings.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-caches-'));
const BOOK = '0123456789ab', HOST_BOOK = 'h0123456789cd';

// two real stores (the program's own findings, and what the host sent), a colorizer with a cache of two pages, and a reader that says what its store holds
async function world({ readerFails = false } = {}) {
  const dir = tempDir(), findings = createFindings({ dir: path.join(dir, 'findings') }), downloaded = createFindings({ dir: path.join(dir, 'downloaded') }), calls = [];
  const put = async (store, key) => assert.ok(await store.put(key, { filler: 'x'.repeat(100) }), key);
  for (const key of [`panels:${BOOK}:1000:2000:page 1.png:v1`, `pdf-index:${BOOK}:1000:2000`, `puzzle:${BOOK}:1000:2000`, `pdf-text:${BOOK}:1000:2000`]) await put(findings, key);
  for (const key of [`panels:${HOST_BOOK}:5:6:pdf3:v1`, `comic-index:${HOST_BOOK}:5:6`, `puzzle:${HOST_BOOK}:5:6`]) await put(downloaded, key);
  await downloaded.putBlob(HOST_BOOK, 'colorized', 'page 1', Buffer.alloc(500)); await downloaded.putBlob(HOST_BOOK, 'coloured', 'page 2', Buffer.alloc(300));
  const colorizer = { cacheSize: async () => ({ bytes: 4000, files: 2, books: 1 }), forget: async () => { calls.push('colorizer.forget'); } };
  const reader = { measure: async () => { calls.push('reader.measure'); if (readerFails) throw new Error('no window'); return { puzzles: { records: 7, books: 1, bytes: 900 }, panels: { records: 3, bytes: 300 }, indexes: { records: 1, bytes: 100 } }; }, clear: async kind => { calls.push('reader.clear:' + kind); if (readerFails) throw new Error('no window'); } };
  const report = createCacheReport({ findings, downloaded, colorizer, panelKinds: PANEL_FINDING_KINDS, indexKinds: INDEX_FINDING_KINDS, reader, log: message => calls.push('log:' + message) });
  return { dir, findings, downloaded, report, calls, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('the parts of each cache as they are kept: the program\'s own, what the host sent, the reader\'s records; nothing of the other kinds is counted', async () => {
  const w = await world();
  try {
    const raw = await w.report.measure();
    assert.equal(raw.version, 1); assert.deepEqual(KINDS, ['downloaded', 'colorized', 'puzzles', 'panels-indexes']);
    assert.ok(raw.downloaded.files === 5 && raw.downloaded.bytes > 800, 'the whole downloaded folder: ' + JSON.stringify(raw.downloaded));
    assert.deepEqual([raw.colorized.own.bytes, raw.colorized.own.files, raw.colorized.own.books], [4000, 2, 1]); assert.equal(raw.colorized.hostPainted.files, 2); assert.equal(raw.colorized.hostPainted.bytes, 800, 'the pages painted by the host: both kinds together');
    assert.equal(raw.puzzles.own.files, 1); assert.equal(raw.puzzles.hostSent.files, 1); assert.equal(raw.panels.own.files, 1); assert.equal(raw.panels.hostSent.files, 1); assert.equal(raw.indexes.own.files, 1); assert.equal(raw.indexes.hostSent.files, 1);
    assert.deepEqual(raw.reader, { puzzles: { records: 7, books: 1, bytes: 900 }, panels: { records: 3, bytes: 300 }, indexes: { records: 1, bytes: 100 } });
    assert.ok(w.calls.includes('reader.measure'));
  } finally { w.cleanup(); }
});

test('a page that measures its own records asks without the reader (reader: false); a reader that cannot be asked leaves its part out and the rest is told', async () => {
  const w = await world();
  try { const raw = await w.report.measure({ includeReader: false }); assert.equal(raw.reader, null); assert.ok(!w.calls.includes('reader.measure'), 'the window was not asked'); } finally { w.cleanup(); }
  const broken = await world({ readerFails: true });
  try { const raw = await broken.report.measure(); assert.equal(raw.reader, null); assert.ok(broken.calls.some(call => /^log:the records of the reader could not be measured: no window/.test(call))); assert.equal(raw.puzzles.own.files, 1, 'the folders are measured all the same'); } finally { broken.cleanup(); }
});

test('each cache is emptied wherever it is kept and nothing else is touched', async () => {
  const w = await world();
  try {
    await w.report.clear('puzzles'); let raw = await w.report.measure(); assert.equal(raw.puzzles.own.files + raw.puzzles.hostSent.files, 0); assert.equal(raw.panels.own.files, 1, 'the panels stay'); assert.equal(raw.colorized.hostPainted.files, 2); assert.ok(w.calls.includes('reader.clear:puzzles'));
    await w.report.clear('panels-indexes'); raw = await w.report.measure(); assert.equal(raw.panels.own.files + raw.panels.hostSent.files + raw.indexes.own.files + raw.indexes.hostSent.files, 0); assert.equal(raw.colorized.hostPainted.files, 2, 'the painted pages stay'); assert.ok(w.calls.includes('reader.clear:panels-indexes'));
    assert.ok((await w.findings.size()).files >= 1, 'the page numbers and the text for searching are other caches and stay');
    await w.report.clear('colorized'); raw = await w.report.measure(); assert.equal(raw.colorized.hostPainted.files, 0, 'the pages the host painted go with it'); assert.ok(w.calls.includes('colorizer.forget'));
    await w.report.clear('downloaded'); raw = await w.report.measure(); assert.equal(raw.downloaded.files, 0); assert.ok(w.calls.includes('reader.clear:downloaded'));
  } finally { w.cleanup(); }
});

test('a page that empties its own records leaves the window out (reader: false); a part that cannot be emptied does not stop the others and is named; an unknown cache is refused', async () => {
  const w = await world();
  try { await w.report.clear('puzzles', { includeReader: false }); assert.ok(!w.calls.some(call => call.startsWith('reader.clear')), 'the window was not asked'); } finally { w.cleanup(); }
  const broken = await world({ readerFails: true });
  try {
    await assert.rejects(broken.report.clear('panels-indexes'), error => error.code === 'partial' && /records of the reader \(no window\)/.test(error.message) && error.failed.length === 1);
    const raw = await broken.report.measure({ includeReader: false }); assert.equal(raw.panels.own.files + raw.indexes.own.files, 0, 'the folders were emptied all the same');
    await assert.rejects(broken.report.clear('everything'), error => error.code === 'unknown-kind');
  } finally { broken.cleanup(); }
  const stuck = await world(); stuck.downloaded.clearKind = async () => { throw new Error('busy'); };
  try { await assert.rejects(stuck.report.clear('puzzles'), /Not deleted from the puzzle findings of the host \(busy\)/); assert.equal((await stuck.report.measure({ includeReader: false })).puzzles.own.files, 0, 'the first part went'); } finally { stuck.cleanup(); }
});

test('wired: the routes answer this computer and a connected one, only the PIN session may empty a cache (and only these four), the host\'s are asked through this computer, the hidden window answers for the reader\'s records', () => {
  assert.ok(main.includes("web.get('/api/caches', async (req, res) => {") && main.includes("web.delete('/api/caches/:kind', async (req, res) => {") && main.includes("includeReader: req.query.reader !== '0'"));
  assert.ok(main.includes("/^\\/api\\/caches\\/(?:downloaded|colorized|puzzles|panels-indexes)$/.test(req.path)"), 'the gate lets a computer that is connected empty exactly these');
  assert.ok(main.includes("web.get('/api/host/caches', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403);") && main.includes("web.delete('/api/host/caches/:kind', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403);"), 'the host\'s caches are asked through this computer only');
  assert.ok(main.includes("The host computer has an older Leaf that cannot report or empty its caches.") && main.includes("if (hostConn.publicState().status !== 'connected') return { status: 409"));
  assert.ok(main.includes("async function readerCachesCall(expression, timeoutMs = 25000) {") && main.includes("window.__leafCaches.measure()") && main.includes("'window.__leafCaches.clear(' + JSON.stringify(kind) + ')'"));
  assert.ok(src.includes("window.__leafCaches={measure:async()=>{") && src.includes("clear:async kind=>{if(kind==='downloaded')await clearHostReaderCache();"), 'every window of the page can say what its store holds');
  // the old routes stay (other windows of earlier versions and the tests of the folders use them)
  for (const route of ["'/api/downloaded'", "'/api/colorizer/cache'", "'/api/puzzles/cache'", "'/api/panel-index-cache'"]) assert.ok(main.includes(route), route);
});

