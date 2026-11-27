// Run with: node --test
// The covers of PDFs are made on threads of their own (pdf-cover-pool.js starts them, pdf-cover-worker.js is what a thread runs).
// The real pool is cut out of the source and run against a fake Worker and a fake clock; the worker's file is pinned in the text (it runs only inside a browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const poolSource = fs.readFileSync(new URL('../src/renderer/pdf-cover-pool.js', import.meta.url), 'utf8');
const workerSource = fs.readFileSync(new URL('../src/renderer/pdf-cover-worker.js', import.meta.url), 'utf8');
const coversSource = fs.readFileSync(new URL('../src/renderer/covers.js', import.meta.url), 'utf8');
const docsSource = fs.readFileSync(new URL('../src/renderer/pdf-documents.js', import.meta.url), 'utf8');

// ---- a pool of its own for each test: fake workers, a fake clock, a fake FileReader
function makePool({ cores = 10, withWorker = true, withOffscreen = true, workerThrows = false } = {}) {
  const clock = { now: 1000, timers: [] };
  const setTimeoutFake = (fn, ms) => { const timer = { fn, at: clock.now + ms, id: clock.timers.length + 1, live: true }; clock.timers.push(timer); return timer.id; };
  const clearTimeoutFake = id => { const timer = clock.timers.find(item => item.id === id); if (timer) timer.live = false; };
  const advance = ms => { const until = clock.now + ms; for (;;) { const due = clock.timers.filter(timer => timer.live && timer.at <= until).sort((a, b) => a.at - b.at)[0]; if (!due) break; clock.now = Math.max(clock.now, due.at); due.live = false; due.fn(); } clock.now = until; };
  const workers = [];
  class FakeWorker {
    constructor(url, options) { if (workerThrows) throw new Error('Module workers are not allowed here.'); this.url = String(url); this.options = options; this.posted = []; this.terminated = false; workers.push(this); }
    postMessage(message) { this.posted.push(message); }
    terminate() { this.terminated = true; }
    say(message) { this.onmessage({ data: message }); }
    crash(text) { this.onerror({ message: text, preventDefault() {} }); }
    get covers() { return this.posted.filter(message => message.type === 'cover'); }
  }
  class FakeFileReader { readAsDataURL(blob) { Promise.resolve().then(() => { this.result = 'data:image/jpeg;base64,' + blob.tag; this.onload(); }); } }
  const text = poolSource
    .replace(/^import .*$/m, '')
    .replace(/new URL\('\.\/pdf-cover-worker\.js', import\.meta\.url\)/, "'pdf-cover-worker.js'")
    .replace(/^export /gm, '');
  const make = new Function('Worker', 'OffscreenCanvas', 'navigator', 'document', 'FileReader', 'setTimeout', 'clearTimeout', 'Date', 'pdfWorkerSrc', 'pdfWasmUrl', text + '\nreturn { coverThreadCount, pdfCoverOnThread, COVER_WIDTH, COVER_HEIGHT, COVER_MAX_SCALE, COVER_JPEG_QUALITY };');
  const api = make(withWorker ? FakeWorker : undefined, withOffscreen ? function OffscreenCanvas() {} : undefined, { hardwareConcurrency: cores }, { baseURI: 'http://127.0.0.1:47391/' }, FakeFileReader, setTimeoutFake, clearTimeoutFake, { now: () => clock.now }, 'http://127.0.0.1:47391/assets/pdf.worker-x.mjs', 'http://127.0.0.1:47391/pdfjs/wasm/');
  return { ...api, workers, advance, clock, ready: worker => worker.say({ type: 'ready' }), answer: (worker, blobTag = 'AAA') => { const job = worker.covers.at(-1); worker.say({ type: 'cover', id: job.id, blob: { tag: blobTag } }); return job; } };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const settled = async promise => { let state = 'pending'; promise.then(() => { state = 'resolved'; }, () => { state = 'rejected'; }); await tick(); await tick(); return state; };

test('how many threads: two at least, eight at most, two cores left over', () => {
  const { coverThreadCount } = makePool();
  assert.deepEqual([2, 4, 6, 8, 10, 12, 16, 24, 64].map(coverThreadCount), [2, 2, 4, 6, 8, 8, 8, 8, 8]);
  assert.equal(coverThreadCount(undefined), 2); assert.equal(coverThreadCount(0), 2); assert.equal(coverThreadCount('garbage'), 2); assert.equal(coverThreadCount(1), 2);
});

test('a cover: the thread is started once, told where pdf.js and its decoders are, and given the book only when it says it is ready; the answer comes back as a JPEG data URL', async () => {
  const pool = makePool({ cores: 10 });
  const result = pool.pdfCoverOnThread('/api/book/abc123/file');
  await tick();
  assert.equal(pool.workers.length, 1); const [worker] = pool.workers;
  assert.deepEqual(worker.options, { type: 'module' }, 'a module thread (it imports pdf.js)');
  assert.deepEqual(worker.posted, [{ type: 'init', workerSrc: 'http://127.0.0.1:47391/assets/pdf.worker-x.mjs', wasmUrl: 'http://127.0.0.1:47391/pdfjs/wasm/' }], 'told first where pdf.js keeps its worker and its decoders');
  assert.equal(worker.covers.length, 0, 'no book before the thread is ready');
  pool.ready(worker); await tick();
  assert.equal(worker.covers.length, 1);
  assert.deepEqual({ ...worker.covers[0], id: 'n' }, { type: 'cover', id: 'n', url: 'http://127.0.0.1:47391/api/book/abc123/file', width: 380, height: 540, maxScale: 1.2, quality: 0.84 }, 'the address is absolute (a thread has no page to resolve it against); the size is the size of every cover');
  pool.answer(worker, 'QUJD');
  assert.equal(await result, 'data:image/jpeg;base64,QUJD');
  assert.equal(worker.terminated, false, 'the thread stays for the next book');
});

test('as many books at once as there are threads, the rest wait their turn; a thread that has answered takes the next book; no more threads than the limit are ever started', async () => {
  const pool = makePool({ cores: 6 });   // 4 threads
  const results = Array.from({ length: 10 }, (_, index) => pool.pdfCoverOnThread('/api/book/b' + index + '/file'));
  await tick();
  assert.equal(pool.workers.length, 4, 'four threads started');
  for (const worker of pool.workers) pool.ready(worker); await tick();
  assert.deepEqual(pool.workers.map(worker => worker.covers.length), [1, 1, 1, 1], 'one book on each');
  let answered = 0; const seen = new Set();
  while (answered < 10) {
    const busy = pool.workers.filter(worker => worker.covers.length > worker.answered?.length || (!worker.answered && worker.covers.length));
    const worker = pool.workers.find(item => item.covers.length > (item.done || 0)); assert.ok(worker, 'someone has a book to answer');
    const job = worker.covers[(worker.done || 0)]; seen.add(job.url); worker.done = (worker.done || 0) + 1; worker.say({ type: 'cover', id: job.id, blob: { tag: 'x' + answered } }); answered++; await tick();
    assert.ok(pool.workers.length <= 4, 'never more than four threads');
  }
  const all = await Promise.all(results); assert.equal(all.length, 10); assert.equal(seen.size, 10, 'every book was asked of a thread exactly once');
  assert.ok(all.every(value => value.startsWith('data:image/jpeg;base64,x')));
  assert.equal(pool.workers.length, 4);
});

test('a thread that cannot paint a page (it says so) fails that book only: the book goes back to the caller and the thread takes the next one', async () => {
  const pool = makePool({ cores: 2 });   // two threads
  const first = pool.pdfCoverOnThread('/api/book/a/file'), second = pool.pdfCoverOnThread('/api/book/b/file'), third = pool.pdfCoverOnThread('/api/book/c/file'); const firstFailed = first.catch(error => error);
  await tick(); assert.equal(pool.workers.length, 2); for (const worker of pool.workers) pool.ready(worker); await tick();
  const worker = pool.workers[0], job = worker.covers[0]; worker.say({ type: 'cover', id: job.id, error: 'needs-window: this page uses a soft mask or a transfer function.' });
  const error = await firstFailed; assert.match(error.message, /^needs-window/);
  assert.equal(worker.terminated, false, 'a refusal is not a breakdown');
  await tick(); assert.equal(worker.covers.length, 2, 'the third book was given to the thread that had refused the first'); assert.ok(worker.covers[1].url.endsWith('/c/file'));
  pool.answer(worker, 'ok'); pool.answer(pool.workers[1], 'two'); assert.equal(await third, 'data:image/jpeg;base64,ok'); assert.equal(await second, 'data:image/jpeg;base64,two');
});

test('an answer for a book the thread is no longer asked about is ignored', async () => {
  const pool = makePool(); const result = pool.pdfCoverOnThread('/api/book/a/file'); await tick(); const worker = pool.workers[0]; pool.ready(worker); await tick();
  worker.say({ type: 'cover', id: 999, blob: { tag: 'stale' } }); assert.equal(await settled(result), 'pending');
  worker.say({ type: 'cover', id: worker.covers[0].id, blob: { tag: 'right' } }); assert.equal(await result, 'data:image/jpeg;base64,right');
});

test('a thread that crashes in the middle of a book takes that book with it (it goes back to the caller), is thrown away, and the next book gets a new thread', async () => {
  const pool = makePool();
  const first = pool.pdfCoverOnThread('/api/book/a/file'); const failed = first.catch(error => error); await tick(); const worker = pool.workers[0]; pool.ready(worker); await tick();
  worker.crash('Out of memory'); const error = await failed; assert.match(error.message, /Out of memory/); assert.equal(worker.terminated, true);
  const second = pool.pdfCoverOnThread('/api/book/b/file'); await tick(); assert.equal(pool.workers.length, 2, 'a new thread (a thread that had been running is not held against threads)');
  pool.ready(pool.workers[1]); await tick(); pool.answer(pool.workers[1], 'again'); assert.equal(await second, 'data:image/jpeg;base64,again');
});

test('a thread that does not even start (pdf.js will not load in it) means no threads for a minute: the books go back at once, with no new thread tried, and after the minute threads are tried again', async () => {
  const pool = makePool();
  const first = pool.pdfCoverOnThread('/api/book/a/file').catch(error => error); await tick(); const worker = pool.workers[0];
  worker.say({ type: 'ready', error: 'Cannot read the worker script' }); const error = await first; assert.match(error.message, /could not start/); assert.equal(worker.terminated, true);
  const started = pool.workers.length;
  const second = await pool.pdfCoverOnThread('/api/book/b/file').catch(error2 => error2); assert.match(second.message, /not available/); assert.equal(pool.workers.length, started, 'no new thread while they are not to be counted on');
  pool.advance(59000); await pool.pdfCoverOnThread('/api/book/c/file').catch(() => {}); assert.equal(pool.workers.length, started);
  pool.advance(2000); const third = pool.pdfCoverOnThread('/api/book/d/file'); await tick(); assert.equal(pool.workers.length, started + 1, 'a minute later a thread is tried again'); pool.ready(pool.workers.at(-1)); await tick(); pool.answer(pool.workers.at(-1), 'back'); assert.equal(await third, 'data:image/jpeg;base64,back');
});

test('a browser that does not allow module threads: the books go back at once and threads are not tried again for a minute', async () => {
  const pool = makePool({ workerThrows: true });
  const error = await pool.pdfCoverOnThread('/api/book/a/file').catch(item => item); assert.match(error.message, /Module workers are not allowed/);
  const again = await pool.pdfCoverOnThread('/api/book/b/file').catch(item => item); assert.match(again.message, /not available/);
  const noWorker = makePool({ withWorker: false }); assert.match((await noWorker.pdfCoverOnThread('/x/file').catch(item => item)).message, /not available/); assert.equal(noWorker.workers.length, 0);
  const noCanvas = makePool({ withOffscreen: false }); assert.match((await noCanvas.pdfCoverOnThread('/x/file').catch(item => item)).message, /not available/); assert.equal(noCanvas.workers.length, 0, 'a thread that cannot paint is not started');
});

test('a thread that does not answer for 30 seconds is thrown away and its book goes back; the next book gets a new thread', async () => {
  const pool = makePool();
  const first = pool.pdfCoverOnThread('/api/book/a/file').catch(error => error); await tick(); const worker = pool.workers[0]; pool.ready(worker); await tick();
  pool.advance(29000); assert.equal(await settled(first), 'pending');
  pool.advance(2000); const error = await first; assert.match(error.message, /timed out/); assert.equal(worker.terminated, true);
  const second = pool.pdfCoverOnThread('/api/book/b/file'); await tick(); assert.equal(pool.workers.length, 2); pool.ready(pool.workers[1]); await tick(); pool.answer(pool.workers[1], 'fine'); assert.equal(await second, 'data:image/jpeg;base64,fine');
});

test('threads that have had nothing to do for 30 seconds are let go (each holds pdf.js and its fonts); the next book starts a new one', async () => {
  const pool = makePool({ cores: 6 });
  const jobs = [pool.pdfCoverOnThread('/api/book/a/file'), pool.pdfCoverOnThread('/api/book/b/file')]; await tick();
  for (const worker of pool.workers) pool.ready(worker); await tick(); for (const worker of pool.workers) pool.answer(worker, 'k'); await Promise.all(jobs);
  pool.advance(29000); assert.ok(pool.workers.every(worker => !worker.terminated), 'still there after 29 s');
  pool.advance(2000); assert.ok(pool.workers.every(worker => worker.terminated), 'gone after 30 s');
  const count = pool.workers.length; const next = pool.pdfCoverOnThread('/api/book/c/file'); await tick(); assert.equal(pool.workers.length, count + 1); pool.ready(pool.workers.at(-1)); await tick(); pool.answer(pool.workers.at(-1), 'new'); assert.equal(await next, 'data:image/jpeg;base64,new');
});

test('threads that did start are let go after 30 seconds even while threads are "not available" (one thread that never started must not keep the others for ever)', async () => {
  const pool = makePool({ cores: 6 });   // 4 threads
  const first = pool.pdfCoverOnThread('/api/book/a/file'), second = pool.pdfCoverOnThread('/api/book/b/file').catch(error => error); await tick();
  const [good, bad] = pool.workers; pool.ready(good); await tick(); bad.say({ type: 'ready', error: 'Cannot read the worker script' }); assert.match((await second).message, /could not start/);
  pool.answer(good, 'ok'); await first; assert.equal(good.terminated, false);
  pool.advance(31000); assert.equal(good.terminated, true, 'let go while the minute of "not available" is still running'); assert.ok(pool.clock.now - 1000 < 60000);
});
test('a busy pool is not let go: the idle timer starts only when no thread has a book, and a new book stops it', async () => {
  const pool = makePool({ cores: 4 });
  const a = pool.pdfCoverOnThread('/api/book/a/file'); await tick(); const worker = pool.workers[0]; pool.ready(worker); await tick(); pool.answer(worker, 'a'); await a;
  pool.advance(20000); const b = pool.pdfCoverOnThread('/api/book/b/file'); await tick(); pool.advance(20000);
  assert.equal(worker.terminated, false, '20 s idle, then a book, then 20 s of work: the 30 s of idleness never ran out'); pool.answer(worker, 'b'); await b;
});

// ---- covers.js: the slices of a PDF page, one message apart
test('the window\'s slices of a PDF page are run one message apart, in order, each once, and never from a timer', async () => {
  const start = coversSource.indexOf('const sliceChannel'), end = coversSource.indexOf('// The covers of the PDFs in a library are made on threads');
  assert.ok(start > 0 && end > start);
  class UnrefChannel extends MessageChannel { constructor() { super(); this.port1.unref(); this.port2.unref(); } }
  const continueSoon = new Function('MessageChannel', coversSource.slice(start, end) + '\nsliceChannel.port1.unref();\nreturn continueSoon;')(UnrefChannel);
  const order = []; continueSoon(() => order.push(1)); continueSoon(() => order.push(2)); continueSoon(() => order.push(3));
  assert.deepEqual(order, [], 'nothing runs inside the call: the window gets its turn first');
  await new Promise(resolve => setTimeout(resolve, 50)); assert.deepEqual(order, [1, 2, 3]);
  continueSoon(() => order.push(4)); await new Promise(resolve => setTimeout(resolve, 20)); assert.deepEqual(order, [1, 2, 3, 4], 'and it goes on working after it has been idle');
});

// ---- the thread's own file: it only runs in a browser, so what it must do is pinned in the text
test('the thread opens the book with an address object (pdf.js reads a plain address against window.location, and a thread has no window), paints on an OffscreenCanvas it owns and takes fonts from its own scope', () => {
  assert.match(workerSource, /url: new URL\(url\)/);
  assert.match(workerSource, /ownerDocument: \{ fonts: self\.fonts \}/);
  assert.match(workerSource, /CanvasFactory: OffscreenCanvasFactory/); assert.match(workerSource, /FilterFactory: NoFilterFactory/);
  assert.match(workerSource, /new OffscreenCanvas\(Math\.ceil\(viewport\.width\), Math\.ceil\(viewport\.height\)\)/);
  assert.match(workerSource, /intent: 'print'/, 'no animation frames are waited for (a thread has none)');
  assert.match(workerSource, /worker: parseWorker/, 'one parse thread kept for all the books of this thread, not one started per book');
  assert.match(workerSource, /parseWorker = new pdfjsLib\.PDFWorker\(\{ port: new Worker\(message\.workerSrc, \{ type: 'module' \}\) \}\)/, 'a parse thread of its own (pdf.js would parse in this very thread, from a thread, and painting and parsing would share a core)');
  assert.match(workerSource, /canvas\.convertToBlob\(\{ type: 'image\/jpeg', quality \}\)/, 'the picture is a JPEG: the library refuses anything else');
  assert.match(workerSource, /await task\.destroy\(\)/, 'every book is closed again');
  assert.ok(!/\bwindow\b|\bdocument\./.test(workerSource.replace(/\/\/.*$/gm, '').replace(/needs-window/g, '')), 'nothing here may touch window or document');
});

test('a page that asks for an SVG filter (a soft mask, a transfer function) is refused, not painted wrongly: a worker cannot hold the filter, and the picture would show a grey box where the mask should fade (seen on "Natural Disasters")', () => {
  for (const name of ['addFilter', 'addAlphaFilter', 'addLuminosityFilter']) assert.match(workerSource, new RegExp(name + "\\(\\) \\{ filterWanted = true; return 'none'; \\}"), name + ' notes that a filter was wanted');
  for (const name of ['addHCMFilter', 'addHighlightHCMFilter']) assert.match(workerSource, new RegExp(name + "\\(\\) \\{ return 'none'; \\}"), name + ' is for high-contrast colours, which a cover does not use');
  assert.match(workerSource, /filterWanted = false;\s*\n\s*const task = /, 'forgotten at the start of every book');
  assert.match(workerSource, /if \(filterWanted\) throw new Error\('needs-window: /, 'checked after the page is painted, before the picture is made');
  assert.ok(workerSource.indexOf("if (filterWanted) throw") < workerSource.indexOf('canvas.convertToBlob'), 'the picture is made only after the check');
});

// ---- the thread's own requests: six at a time
function makeFetchLimit() {
  const start = workerSource.indexOf('const MAX_FETCHES = 6;'), end = workerSource.indexOf('let options = null, parseWorker = null;');
  assert.ok(start > 0 && end > start, 'the limiter is in the thread file, before the rest');
  const calls = [];
  const nativeFetch = (input, init) => new Promise((resolve, reject) => { calls.push({ input, init, resolve, reject }); });
  const self = { fetch: nativeFetch };
  class DOMExceptionFake extends Error { constructor(message, name) { super(message); this.name = name; } }
  new Function('self', 'DOMException', workerSource.slice(start, end))(self, DOMExceptionFake);
  return { fetch: self.fetch, calls };
}
test('a thread has six requests out at the most; the others wait in their order and go out as the first ones come back', async () => {
  const f = makeFetchLimit(); const results = Array.from({ length: 20 }, (_, index) => f.fetch('/range/' + index, {}).then(value => value, error => error));
  assert.equal(f.calls.length, 6, 'six went out at once, not twenty'); assert.deepEqual(f.calls.map(call => call.input), [0, 1, 2, 3, 4, 5].map(index => '/range/' + index));
  f.calls[0].resolve('r0'); await tick(); assert.equal(f.calls.length, 7, 'one came back, the next in line went out'); assert.equal(f.calls[6].input, '/range/6');
  f.calls[3].reject(new TypeError('Failed to fetch')); await tick(); assert.equal(f.calls.length, 8, 'a request that failed gives its place back too'); assert.equal(f.calls[7].input, '/range/7');
  assert.equal(await results[0], 'r0'); assert.match((await results[3]).message, /Failed to fetch/, 'the caller sees the real answer, or the real failure');
  f.calls[0].settled = true; f.calls[3].settled = true; let guard = 0;
  while (guard++ < 100) { const pending = f.calls.filter(call => !call.settled); assert.ok(pending.length <= 6, 'never more than six out at once'); if (!pending.length) break; pending[0].settled = true; pending[0].resolve('ok'); await tick(); }
  assert.equal(f.calls.length, 20, 'all twenty went out in the end, none twice');
});
test('a request that pdf.js gave up on while it waited is never sent', async () => {
  const f = makeFetchLimit(); const controllers = Array.from({ length: 8 }, () => new AbortController());
  const results = controllers.map((controller, index) => f.fetch('/range/' + index, { signal: controller.signal }).catch(error => error));
  assert.equal(f.calls.length, 6); controllers[6].abort(); f.calls[0].resolve('a'); await tick();
  assert.equal(f.calls.length, 7, 'one place was free: the cancelled request (7th) was skipped and the 8th went out in its place'); assert.equal(f.calls[6].input, '/range/7'); f.calls[1].resolve('b'); await tick(); assert.equal(f.calls.length, 7, 'and nothing else was waiting'); const skipped = await results[6]; assert.equal(skipped.name, 'AbortError');
});
test('a request that was already cancelled when its turn comes is refused with the reason it was cancelled for', async () => {
  const f = makeFetchLimit(); const controller = new AbortController(); const reason = new Error('the book was closed'); const first = Array.from({ length: 6 }, (_, index) => f.fetch('/a/' + index, {}));
  const late = f.fetch('/late', { signal: controller.signal }).catch(error => error); controller.abort(reason); f.calls[0].resolve('x'); await tick(); assert.equal(await late, reason); assert.equal(f.calls.length, 6, 'never sent'); void first;
});
test('the thread answers every book, with the picture or with the reason; a message it does not know is ignored', () => {
  assert.match(workerSource, /self\.postMessage\(\{ type: 'cover', id: message\.id, blob: await coverOf\(message\) \}\)/);
  assert.match(workerSource, /self\.postMessage\(\{ type: 'cover', id: message\.id, error: String\(error\?\.message \|\| error\) \}\)/);
  assert.match(workerSource, /self\.postMessage\(\{ type: 'ready' \}\)/); assert.match(workerSource, /self\.postMessage\(\{ type: 'ready', error: /);
  assert.match(workerSource, /pdfjsLib\.GlobalWorkerOptions\.workerSrc = message\.workerSrc/);
});

// ---- the page's side: when the threads are used, and what happens when they cannot make the cover
test('the cover of a PDF is asked of the threads first; a book of 1 GiB or more and any trouble go to the window, which paints it as before', () => {
  const cover = coversSource.slice(coversSource.indexOf('const THREAD_COVER_LIMIT_BYTES'), coversSource.indexOf('const rasterImage'));
  assert.match(cover, /const THREAD_COVER_LIMIT_BYTES=1024\*1024\*1024;/);
  assert.match(cover, /if\(!\(Number\(book\.bytes\)>=THREAD_COVER_LIMIT_BYTES\)\)\{try\{return await pdfCoverOnThread\(url\);\}catch\{\}\}/, 'the threads first, every failure left to the window');
  assert.ok(cover.indexOf('pdfCoverOnThread(url)') < cover.indexOf('acquirePdfDocument(url'), 'the window only after the threads');
  assert.match(coversSource, /import \{ pdfCoverOnThread \} from '\.\/pdf-cover-pool\.js';/);
});

test('the window\'s own painting of a cover (a big book, a page the threads refuse) waits for no animation frame: a hidden window gets none, and the cover stopped half way until the window was looked at (the stalls in the cover scan log)', () => {
  const cover = coversSource.slice(coversSource.indexOf('const sliceChannel'), coversSource.indexOf('const rasterImage'));
  assert.match(cover, /page\.render\(\{canvasContext:context,viewport,background:'rgb\(255,255,255\)',intent:'print'\}\)/, 'painted as for printing: pdf.js waits for no frame then');
  assert.match(cover, /painting\.onContinue=continueSoon;await painting\.promise;/, 'and its slices are separated by a message, so the window still gets its turn in between');
  assert.match(cover, /new MessageChannel\(\)/); assert.ok(!/requestAnimationFrame|setTimeout/.test(cover), 'no frame, no timer (a hidden window slows timers to one a second)');
});

test('the loader\'s limit of two books being opened at a time is as it was (it protects the window\'s own loads from the flood of range requests), and the thread file can see where pdf.js keeps its worker', () => {
  assert.match(docsSource, /const MAX_LOADING = 2,/); assert.match(docsSource, /function grantSlot\(\) \{ if \(loading >= MAX_LOADING \|\| !waiting\.length\) return;/);
  assert.match(fs.readFileSync(new URL('../src/renderer/pdf-urls.js', import.meta.url), 'utf8'), /export const pdfWorkerSrc = new URL\(pdfWorkerUrl, document\.baseURI\)\.href;/); assert.match(docsSource, /import \{ pdfWorkerUrl, pdfWasmUrl, pdfWorkerSrc \} from '\.\/pdf-urls\.js';/); assert.match(poolSource, /import \{ pdfWorkerSrc, pdfWasmUrl \} from '\.\/pdf-urls\.js';/, 'the cover threads take the addresses without bringing PDF.js into the window');
  assert.ok(!/__PDF_LOADING|__COVER_THREADS|__coverLab/.test(docsSource + coversSource + poolSource), 'no test hooks left in the program');
});
