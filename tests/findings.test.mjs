// The findings a host keeps for its books and hands to the computers connected to it, and the line of work for its hidden window (1.8.84): findings.cjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createFindings, parseKey, safeName, PAGE_KINDS, BOOK_KINDS } = require('../src/main/findings.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-findings-'));

test('a record\'s key is taken apart: the kind, the book, its file\'s size and time, the page when it is about one, the version', () => {
  assert.deepEqual(parseKey('pdf-index:0123456789ab:1000:2000'), { kind: 'pdf-index', id: '0123456789ab', bytes: 1000, modified: 2000, page: null, version: 0 });
  assert.deepEqual(parseKey('panels:0123456789ab:1000:2000:Shomin Sample 026.png:v1'), { kind: 'panels', id: '0123456789ab', bytes: 1000, modified: 2000, page: 'Shomin Sample 026.png', version: 1 });
  assert.deepEqual(parseKey('balloons:h0123456789ab:1:2:a:b:v2'), { kind: 'balloons', id: 'h0123456789ab', bytes: 1, modified: 2, page: 'a:b', version: 2 }, 'a page name with a colon in it');
  assert.deepEqual(parseKey('panels:0123456789ab:1000:2000:pdf12'), { kind: 'panels', id: '0123456789ab', bytes: 1000, modified: 2000, page: 'pdf12', version: 0 });
  assert.deepEqual(parseKey('mono:0123456789ab:1000:1792356241829.5'), { kind: 'mono', id: '0123456789ab', bytes: 1000, modified: 1792356241829.5, page: null, version: 0 }, 'a modification time with a fraction');
  assert.equal(parseKey('nonsense'), null); assert.equal(parseKey('Kind:0123456789ab:1:2'), null); assert.equal(parseKey('panels:not-an-id:1:2'), null); assert.equal(parseKey(''), null);
  assert.ok(PAGE_KINDS.has('panels') && PAGE_KINDS.has('balloons') && BOOK_KINDS.has('pdf-index') && BOOK_KINDS.has('comic-index') && BOOK_KINDS.has('pdf-pages') && BOOK_KINDS.has('pdf-text') && BOOK_KINDS.has('comic-text') && BOOK_KINDS.has('mono'));
  assert.equal(safeName('page 026.png'), 'page_026.png-' + safeName('page 026.png').slice(-8)); assert.equal(safeName('abc'), 'abc'); assert.ok(safeName('x'.repeat(200)).length < 100);
});

test('a finding is kept under its key and read back for the book\'s page; a replaced file\'s finding is not served; the whole book\'s finding has no page', async () => {
  const dir = tempDir(), store = createFindings({ dir });
  const key = 'panels:0123456789ab:1000:2000:page 026.png:v1', record = await store.put(key, { w: 1, h: 2 });
  assert.equal(record.kind, 'panels'); assert.equal(record.page, 'page 026.png');
  assert.deepEqual((await store.get('0123456789ab', 'panels', 'page 026.png', { bytes: 1000, modified: 2000 })).value, { w: 1, h: 2 });
  assert.deepEqual((await store.get('0123456789ab', 'panels', 'page 026.png')).value, { w: 1, h: 2 }, 'without a size to check, served');
  assert.equal(await store.get('0123456789ab', 'panels', 'page 026.png', { bytes: 1001, modified: 2000 }), null, 'another size of the file: another file');
  assert.equal(await store.get('0123456789ab', 'panels', 'page 027.png'), null); assert.equal(await store.get('0123456789ab', 'balloons', 'page 026.png'), null);
  await store.put('comic-index:0123456789ab:1000:2000', { contentsPage: 3 });
  assert.deepEqual((await store.get('0123456789ab', 'comic-index', null, { bytes: 1000 })).value, { contentsPage: 3 });
  assert.equal(await store.put('nonsense', {}), null, 'not a key'); assert.equal(await store.put('pdf-geometry:0123456789ab:1:2', {}), null, 'not a kind that is handed out');
  const { bytes, files } = await store.size(); assert.equal(files, 2); assert.ok(bytes > 50);
  assert.ok(await store.putBlob('0123456789ab', 'colorized', 'page 026.png', Buffer.from('PNG...'))); assert.equal(String(await store.getBlob('0123456789ab', 'colorized', 'page 026.png')), 'PNG...'); assert.equal(await store.getBlob('0123456789ab', 'colorized', 'other'), null);
  assert.equal((await store.size()).files, 3);
  await store.forget('0123456789ab'); assert.equal((await store.size()).files, 0);
  await store.put(key, {}); await store.clear(); assert.equal((await store.size()).files, 0); assert.ok(!fs.existsSync(dir));
});

test('a client waiting for a finding is answered when it arrives, or with nothing when the time is up or the work failed', async () => {
  const store = createFindings({ dir: tempDir() });
  const waiting = store.want('0123456789ab', 'panels', 'p1', { bytes: 10 }, 2000);
  setTimeout(() => store.put('panels:0123456789ab:10:20:p1:v1', { ok: true }), 20);
  assert.deepEqual((await waiting).value, { ok: true });
  assert.equal(await store.want('0123456789ab', 'panels', 'p2', {}, 30), null, 'nothing came in time');
  const job = store.ask({ bookId: '0123456789ab', kind: 'balloons', page: 'p3' }), failing = store.want('0123456789ab', 'balloons', 'p3', {}, 2000);
  setTimeout(() => store.done(job.id, 'no recognizer'), 20); assert.equal(await failing, null, 'the work failed: the client is told at once, not when the time is up');
  const other = store.want('0123456789ab', 'panels', 'p1', { bytes: 11 }, 50); assert.equal(await other, null, 'a finding of another file does not answer');
});

test('the line of work: a job asked for once however often it is asked, taken by the worker as it comes or waited for, and let go when done', async () => {
  const store = createFindings({ dir: tempDir() }); let told = 0; store.onWork(() => told++);
  const a = store.ask({ bookId: '0123456789ab', kind: 'panels', page: 'p1', book: { id: '0123456789ab' } }), again = store.ask({ bookId: '0123456789ab', kind: 'panels', page: 'p9' });
  assert.equal(again, a, 'the panels of a book are one job, whichever page is asked (the worker goes through the book)'); assert.equal(told, 1);
  const b = store.ask({ bookId: '0123456789ab', kind: 'balloons', page: 'p1' }), c = store.ask({ bookId: '0123456789ab', kind: 'balloons', page: 'p2' });
  assert.notEqual(b, c, 'the balloons of two pages are two jobs'); assert.equal(store.ask({ bookId: '0123456789ab', kind: 'balloons', page: 'p1' }), b);
  assert.equal(store.pending(), 3);
  assert.equal(await store.next(), a); assert.equal(store.ask({ bookId: '0123456789ab', kind: 'panels', page: 'p2' }), a, 'while it is being done it is still the one job');
  assert.equal(await store.next(), b); assert.equal(await store.next(), c); assert.equal(await store.next(0), null);
  const waiting = store.next(1000); setTimeout(() => store.ask({ bookId: 'abcdefabcdef', kind: 'comic-index' }), 10); assert.equal((await waiting).kind, 'comic-index', 'a worker waiting for work gets the job as it is asked');
  assert.equal(await store.next(20), null, 'no work: nothing, when the time is up');
  assert.equal(store.done(a.id), a); assert.equal(store.done(a.id), null); assert.equal(store.pending(), 3);
  const rest = store.ask({ bookId: 'abcdefabcdef', kind: 'panels', page: 'p1' }); assert.equal(await store.next(), rest); store.done(rest.id, null, { kind: 'panels-rest', from: 12 }); const queued = await store.next(); assert.equal(queued.kind, 'panels-rest'); assert.equal(queued.from, 12); assert.equal(queued.bookId, 'abcdefabcdef'); assert.equal(await store.next(0), null, 'the rest of a book, done after whatever was waiting');
  assert.notEqual(store.ask({ bookId: '0123456789ab', kind: 'panels', page: 'p1' }), a, 'done: asked again, a new job');
  store.resetJobs(); assert.equal(store.pending(), 1);
});

test('wired: the host keeps and hands out findings, its hidden window works them out, a client asks the host first and keeps what it gets, and Settings > Library empties the downloaded folder', () => {
  const main = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), host = read('../src/main/host-connection.cjs'), preload = read('../src/preload/preload.cjs'), store = read('../src/renderer/offline-store.js');
  assert.ok(main.includes("const findings = createFindings({ dir: path.join(app.getPath('userData'), 'findings'),") && main.includes("const downloaded = createFindings({ dir: path.join(app.getPath('userData'), 'downloaded'),"), 'two stores: the host\'s own findings, the downloaded ones');
  assert.ok(main.includes("web.get('/api/book/:id/finding', async (req, res) => {") && main.includes("web.post('/api/findings', express.raw({ type: 'application/x-leaf-finding', limit: '64mb' }), async (req, res) => {") && main.includes("web.get('/api/work/next', async (req, res) => {") && main.includes("web.post('/api/work/done', (req, res) => {"), 'the host\'s routes');
  assert.ok(main.includes("function ensureWorkWindow()") && main.includes("show: false") && main.includes("'/?worker=1'"), 'the hidden worker window');
  assert.ok(/allowedWrite = \/\^\\\/api\\\/book\\\/\[a-f0-9\]\+\\\/\(\?:open\|progress\|layout\|text\|page-count\|annotations\|read-time\|annotated\|metadata\|favorite\|colorize\|colorize-page\|colorize-book\)\$\//.test(main), 'a client may turn the paintbrush and have pages (and, 2.0.12, a whole book) coloured');
  assert.ok(main.includes("finding: ['GET'], 'colorize-page': ['POST'], 'colorized-page': ['GET', 'POST'], colorize: ['PUT']") && main.includes("if (kind === 'finding') return await hostFinding(req, res, clientId, hostId);") && main.includes("if (kind === 'colorize-page') return await hostColorizePage(req, res, clientId, hostId);"), 'a client\'s asks about a host book go to the host');
  assert.ok(main.includes("async function hostFinding(req, res, clientId, hostId)") && main.includes("async function hostColorizePage(req, res, clientId, hostId)") && main.includes("const png = await colorizer.colorize(req.body, { book: clientId, page });") , 'kept here once fetched; the processor here when the host cannot');
  assert.ok(main.includes("web.get('/api/downloaded', async (_req, res) => {") && main.includes("web.delete('/api/downloaded', async (req, res) => {"), 'Settings > Library');
  assert.ok(host.includes("async bytesCall(method, hostPath, body, contentType, { timeout = 30000, deadline = 3 * 60 * 1000, maxBytes = 64 * 1024 * 1024 } = {}) {"), 'bytes to and from the host');
  assert.ok(reader.includes("function keepFinding(key,value){setReaderCache(key,value);publishFinding(key,value);}") && reader.includes("async function hostFinding(kind,page=null,{wait=WHOLE_BOOK_WAIT_MS}={})") && reader.includes("export async function prepareFindings(book,job,progress=()=>{})"), 'the window publishes what it finds, asks the host first, and works for the host when hidden');
  assert.ok(!/[^a-zA-Z]setReaderCache\(key,\{version:MONO_VERSION/.test(reader) && reader.includes("keepFinding(key,{version:MONO_VERSION,pages:total,verdicts});") && reader.includes("keepFinding(key,packed);") && reader.includes("if(key)keepFinding(key,index);"), 'every finding goes through keepFinding');
  assert.ok(reader.includes("if(!found&&currentBook?.remote){const got=await hostFinding('panels',comicPages[pageIndex]?.name||pageIndex,{wait:PAGE_WAIT_MS});found=unpackAnalysis(got);if(found&&key)setReaderCache(key,got);}") && reader.includes("const got=await hostFinding('balloons',comicPages[index]?.name||index,{wait:PAGE_WAIT_MS});kept=unpackBalloons(got);") && reader.includes("hostFinding('panels','pdf'+number,{wait:PAGE_WAIT_MS})") && reader.includes("hostFinding('balloons','pdf'+number,{wait:PAGE_WAIT_MS})") && reader.includes("hostFinding('pdf-index')") && reader.includes("hostFinding('comic-index')") && reader.includes("hostFinding('pdf-pages')") && reader.includes("hostFinding('pdf-text')") && reader.includes("hostFinding('comic-text')") && reader.includes("hostFinding('mono')"), 'the host asked before each kind of work, and what it gives kept here');
  assert.ok(reader.includes("if(!headless&&shown.some(number=>pdfIndexLinks.has(number))&&!isAnimation())") && reader.includes("for(const control of findingAborts)control.abort();findingAborts.clear();"), 'the hidden window shows no page; a closed book asks no more');
  assert.ok(src.includes("const workerMode=new URLSearchParams(location.search).get('worker')==='1';") && src.includes("if(workerMode){document.body.classList.add('worker-mode');void runFindingsWorker();return;}") && src.includes("async function runFindingsWorker(){"), 'the hidden window works');
  assert.ok(html.includes('id="cache-charts"') && !html.includes('id="delete-downloaded">') && /id="settings-panel-cleanup"[^]*id="cache-charts"[^]*class="dialog-actions settings-actions"/.test(html) && fs.readFileSync(new URL('../src/renderer/cache-chart.js', import.meta.url), 'utf8').includes("key: 'downloaded', name: 'Delete Downloaded Content'"), 'under Clean Up (the downloaded content is a section of the chart, 1.9.21; the tab, 1.9.22)');
  assert.ok(src.includes("clearReader:()=>kind==='downloaded'?clearHostReaderCache():") && main.includes("web.delete('/api/downloaded'") && store.includes("export async function clearHostReaderCache(){"), 'the downloaded findings let go, here and in the window\'s own cache');
  assert.ok(preload.length > 0);
});
