// Run with: node --test
// 1.9.19: the book on screen comes first. While it works for itself (contents, puzzles, panels, colouring) the background (the favorites' work in the hidden window, a whole book coloured, the colour engine's pages for it) waits and goes on afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createReadingPriority } = require('../src/main/reading-priority.cjs');
const { createFindings } = require('../src/main/findings.cjs');
const colorizerModule = require('../src/main/colorizer.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), main = read('../src/main/main.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------------- the program's side
function clock() {
  const state = { now: 1000, timers: [] };
  return { state, now: () => state.now, setTimer: (fn, ms) => { const timer = { fn, at: state.now + ms, unref() {} }; state.timers.push(timer); return timer; }, clearTimer: timer => { state.timers = state.timers.filter(item => item !== timer); },
    advance: ms => { state.now += ms; for (const timer of [...state.timers]) if (timer.at <= state.now) { state.timers = state.timers.filter(item => item !== timer); timer.fn(); } } };
}
test('the book on screen is busy while its window says so and for a few seconds after it last did; whoever waits is let go the moment it says it is over; a window that goes without a word is not waited for long', async () => {
  const c = clock(), p = createReadingPriority({ now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, ttlMs: 9000 }), woken = [];
  assert.equal(p.busy(), false); assert.equal(await p.whenIdle(5000), true, 'nothing to wait for');
  p.onIdle(() => woken.push('idle')); p.tell(true); assert.equal(p.busy(), true);
  const waiting = p.whenIdle(60000), early = p.whenIdle(1000); c.advance(1000); assert.equal(await early, false, 'a wait that is not answered in its time says so (asked again)');
  c.advance(5000); assert.equal(p.busy(), true, 'said again every few seconds: still busy'); p.tell(true); c.advance(8000); assert.equal(p.busy(), true);
  p.tell(false); assert.equal(await waiting, true); assert.equal(p.busy(), false); assert.deepEqual(woken, ['idle'], 'those who go on when it is over are told once');
  p.tell(true); const lost = p.whenIdle(60000); c.advance(9100); assert.equal(await lost, true, 'the window never said it was over (it was closed): the word expires'); assert.equal(p.busy(), false); assert.deepEqual(woken, ['idle', 'idle']);
  p.tell(false); assert.deepEqual(woken, ['idle', 'idle', 'idle'].slice(0, 3), 'saying it is over when it was not busy does no harm'); assert.equal(p.status().busy, false);
});

// ---------------------------------------------------------------------------------------------------- the colour engine
function fakeWorker() {
  const child = new EventEmitter(); child.sent = []; child.stderr = new EventEmitter(); child.stdout = new EventEmitter(); child.kill = () => child.emit('exit', 0, null);
  child.send = message => { child.sent.push(message); setImmediate(() => { if (message.kind === 'exit') { child.emit('exit', 0, null); return; } if (message.kind === 'load') child.emit('message', { id: message.id, result: { engine: 'cpu', denoiser: false } }); else if (message.kind === 'paint') child.emit('message', { id: message.id, result: { width: message.width, height: message.height, rgb: new Uint8Array(message.width * message.height * 3) } }); }); };
  return child;
}
const fakeNativeImage = { createFromBuffer: buffer => { const info = JSON.parse(buffer.toString()); return { isEmpty: () => false, getSize: () => ({ width: info.width, height: info.height }), toBitmap: () => Buffer.alloc(info.width * info.height * 4, 240) }; }, createFromBitmap: (pixels, { width, height }) => ({ toPNG: () => Buffer.from('PNG:' + width + 'x' + height) }) };
const page = (width, height) => Buffer.from(JSON.stringify({ width, height }));
test('the pages are painted one at a time: a page for the book on screen goes before every page of the background, and a page of the background is not begun while the book on screen works for itself; the one being painted is not cut short', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-lanes-')), dir = path.join(root, 'models'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'manga-colorizer.onnx'), 'model');
  let hold = false; const child = fakeWorker(), order = [];
  const colorizer = colorizerModule.createColorizer({ dir, cacheDir: path.join(root, 'c'), nativeImage: fakeNativeImage, platform: 'win32', spawn: () => child, runtimePath: 'x', holdBackground: () => hold });
  const ask = (name, size, background) => colorizer.colorize(page(size, size), { book: 'b', page: name, background }).then(() => order.push(name));
  try {
    const first = ask('bg1', 32, true);   // (in hand when the others come)
    const rest = [ask('bg2', 34, true), ask('fg1', 36, false), ask('bg3', 38, true), ask('fg2', 40, false)];
    await Promise.all([first, ...rest]); assert.deepEqual(order, ['bg1', 'fg1', 'fg2', 'bg2', 'bg3'], 'the one in hand finishes, then the book on screen\'s pages, then the background in its order');
    hold = true; order.length = 0; const held = [ask('bg4', 42, true), ask('fg3', 44, false)];
    await held[1]; await sleep(800); assert.deepEqual(order, ['fg3'], 'the background waits while the book on screen works'); assert.equal(colorizer.status().waitingBackground, 1); assert.equal(colorizer.status().queued, 1);
    hold = false; await held[0]; assert.deepEqual(order, ['fg3', 'bg4'], 'and goes on when it is over'); assert.equal(colorizer.status().queued, 0);
    const kept = await colorizer.colorize(page(42, 42), { book: 'b', page: 'bg4', background: true }); assert.ok(kept.length > 0, 'a page kept on disk is answered');
  } finally { colorizer.stop(); fs.rmSync(root, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------- the line of work
test('a job of the background says so; a person\'s reader or a connected computer asking for the same finding makes it an ordinary job whoever asked first; a window waiting for the book on screen is not "never done"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-bg-')), findings = createFindings({ dir }), id = 'a'.repeat(20);
  try {
    const a = findings.ask({ bookId: id, kind: 'pdf-index', page: null, book: {}, background: true }); assert.equal(a.background, true); assert.equal(findings.ask({ bookId: 'b'.repeat(20), kind: 'mono', page: null, book: {} }).background, false, 'an ordinary job');
    assert.equal(findings.ask({ bookId: id, kind: 'pdf-index', page: null, book: {} }).background, false, 'asked again by a reader while it waits in the line: no longer made to wait');
    const taken = await findings.next(0); assert.equal(taken.id, a.id); const b = findings.ask({ bookId: 'c'.repeat(20), kind: 'puzzle', page: null, book: {}, background: true }); await findings.next(0); const running = await findings.next(0); assert.equal(running.id, b.id);
    assert.equal(findings.ask({ bookId: 'c'.repeat(20), kind: 'puzzle', page: null, book: {} }).background, false, 'also while it is being done');
    assert.equal(findings.foregroundWaiting(), false, 'nothing waits'); findings.ask({ bookId: 'd'.repeat(20), kind: 'puzzle', page: null, book: {}, background: true }); assert.equal(findings.foregroundWaiting(), false, 'only the background is waiting'); findings.ask({ bookId: 'e'.repeat(20), kind: 'mono', page: null, book: {} }); assert.equal(findings.foregroundWaiting(), true, 'an ordinary job is waiting in the line');
    running.startedAt = 1; findings.touch(); assert.ok(Date.now() - running.startedAt < 1000, 'the window that holds it is alive: its time starts again');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------------- the reader's side
function readerHarness({ headlessNow = false, gateAnswers = [], failFetch = false } = {}) {
  const from = reader.indexOf('const READING_WORK_MIN_MS='), to = reader.indexOf('detectMonochromeBook=trackedReadingWork('); assert.ok(from > 0 && to > from);
  const source = reader.slice(from, to).replace('READING_WORK_MIN_MS=150', 'READING_WORK_MIN_MS=25').replace('READING_IDLE_MS=2500', 'READING_IDLE_MS=90').replace('READING_BEAT_MS=3000', 'READING_BEAT_MS=40').replace('READING_GATE_GO_MS=400', 'READING_GATE_GO_MS=120');
  const posts = [], gates = [];
  const fetchStub = (url, init) => { if (failFetch) return Promise.reject(new Error('no program')); if (/work\/gate/.test(url)) { gates.push(url); const go = gateAnswers.length ? gateAnswers.shift() : true; return Promise.resolve({ ok: true, json: async () => ({ go }) }); } posts.push(JSON.parse(init.body).busy); return Promise.resolve({ ok: true, json: async () => ({}) }); };
  const code = 'let headless=h0;\n' + source + '\nreturn { trackedReadingWork, resetReadingWork, yieldToReading, gatedDocument, gatedBackground, setBackground: v => { backgroundJob = v; }, setHeadless: v => { headless = v; } };';
  const api = new Function('h0', 'fetch', code)(headlessNow, fetchStub); return { ...api, posts, gates };
}
test('the open book\'s work is told to the program once it has lasted a moment, repeated while it lasts, and told over a little after the last of it; a call that finds nothing to do is no work; the hidden window\'s own work is not told', async () => {
  const h = readerHarness(), slow = h.trackedReadingWork(async ms => { await sleep(ms); return 'done'; }), quick = h.trackedReadingWork(async () => 'nothing to do');
  assert.equal(await quick(), 'nothing to do'); await sleep(60); assert.deepEqual(h.posts, [], 'a call that is over in a moment is no work');
  const one = slow(120), two = slow(200); assert.equal(await one, 'done'); await sleep(40); assert.equal(h.posts[0], true); assert.ok(h.posts.every(post => post === true), 'busy, and again while it lasts: ' + h.posts.join());
  assert.equal(await two, 'done'); await sleep(40); assert.ok(h.posts.every(post => post === true), 'not told over yet: the next page turn brings more'); await sleep(140); assert.equal(h.posts.at(-1), false, 'over, a moment after the last'); const total = h.posts.length; await sleep(120); assert.equal(h.posts.length, total, 'nothing more is told');
  const again = h.trackedReadingWork(() => { throw new Error('broken'); }); assert.throws(() => again(), /broken/);
  const failing = h.trackedReadingWork(async () => { await sleep(60); throw new Error('failed'); }); await assert.rejects(failing(), /failed/); await sleep(200); assert.equal(h.posts.at(-1), false, 'a piece of work that fails ends all the same');
  const hidden = readerHarness({ headlessNow: true }), work = hidden.trackedReadingWork(async () => { await sleep(80); return 1; }); assert.equal(await work(), 1); await sleep(150); assert.deepEqual(hidden.posts, [], 'the hidden window\'s work is the background: not told');
});
test('letting go of the book forgets its work and tells the program; the work of the book that went does not hold up the next', async () => {
  const h = readerHarness(), slow = h.trackedReadingWork(async ms => { await sleep(ms); }), old = slow(250); await sleep(60); assert.equal(h.posts.at(-1), true);
  h.resetReadingWork(); assert.equal(h.posts.at(-1), false, 'the book was let go of: over at once'); const next = slow(150); await sleep(60); assert.equal(h.posts.at(-1), true); await old; await sleep(30); assert.equal(h.posts.at(-1), true, 'the old book\'s work ending does not end the new one\'s'); await next; await sleep(160); assert.equal(h.posts.at(-1), false);
});
test('a job of the background waits at every page for the book on screen: asked again after each "not yet", a moment of "go" is good for the next pages, nothing waits for another kind of job or when the program cannot say', async () => {
  const wait = readerHarness({ headlessNow: true, gateAnswers: [false, false, true] }); wait.setBackground(true); await wait.yieldToReading(); assert.equal(wait.gates.length, 3, 'asked until the book on screen is done'); await wait.yieldToReading(); assert.equal(wait.gates.length, 3, 'a moment of "go": not asked for every page'); await sleep(150); await wait.yieldToReading(); assert.equal(wait.gates.length, 4);
  const ordinary = readerHarness({ headlessNow: true, gateAnswers: [false] }); await ordinary.yieldToReading(); assert.equal(ordinary.gates.length, 0, 'a job asked for by a person\'s reader or a connected computer never waits');
  const reading = readerHarness({ headlessNow: false, gateAnswers: [false] }); reading.setBackground(true); await reading.yieldToReading(); assert.equal(reading.gates.length, 0, 'the window the person reads in never waits');
  const broken = readerHarness({ headlessNow: true, failFetch: true }); broken.setBackground(true); await broken.yieldToReading(); assert.ok(true, 'the program cannot say: the work goes on');
  const gated = readerHarness({ headlessNow: true, gateAnswers: [false, true] }); gated.setBackground(true); const pages = []; const doc = gated.gatedDocument({ numPages: 9, getPage: async n => { pages.push(n); return { n }; }, label: 'x', method() { return this.label; } });
  assert.equal(doc.numPages, 9); assert.deepEqual(await doc.getPage(3), { n: 3 }); assert.equal(gated.gates.length, 2, 'every page of a PDF waits'); assert.equal(doc.method(), 'x', 'the rest of the document is as it was');
  const slow = readerHarness({ headlessNow: true, gateAnswers: [false, true] }); slow.setBackground(true); const blob = slow.gatedBackground(async value => value * 2); assert.equal(await blob(21), 42); assert.equal(slow.gates.length, 2);
});
test('wired: the functions of the open book are tracked, a page of a job of the background is asked for with bg=1 and waits at every page, the hidden window and the program answer', () => {
  for (const name of ['detectMonochromeBook', 'detectPdfChapters', 'scanComicContents', 'detectPuzzleBook', 'ensureColorWindow', 'ensurePdfColorWindow', 'colorizeComicPage', 'colorizePdfCanvas', 'paintPage', 'detectComicPanels', 'loadPdfPanelPage', 'comicPageBalloons', 'pdfPageBalloons', 'buildPdfSearchIndex', 'buildComicSearchIndex'])
    assert.ok(reader.includes(name + '=trackedReadingWork(' + name + ');'), name + ' is tracked');
  assert.ok(reader.includes('comicRecordBlob=gatedBackground(comicRecordBlob);') && reader.includes("progress('started');let more=null;backgroundJob=job.background===true;") && reader.includes('if(backgroundJob)await yieldToReading();') && reader.includes('if(backgroundJob)pdfDoc=gatedDocument(pdfDoc);'), 'the job, the document, the archive\'s pages');
  assert.ok(reader.includes("resetPuzzleState();markReadOnClose();resetReadingWork();"), 'a book let go of is forgotten'); assert.ok(reader.includes("'/colorize-page?page='+encodeURIComponent(pageKey)+(headless?'&bg=1':'')"));
  assert.ok(main.includes("web.post('/api/reading-work',") && main.includes("web.get('/api/work/gate',") && main.includes('background: job.background === true }') && main.includes("background: req.query.bg === '1' })"), 'the program answers');
  assert.ok(main.includes('foregroundBusy: () => readingPriority.busy() });') && main.includes('if (findings.foregroundWaiting()) return res.json({ go: true });') && main.includes('readingPriority.busy() && !findings.foregroundWaiting() });') && main.includes('readingPriority.onIdle(() => { try { favoriteWork.kick(3000); } catch {} });'), 'the colour engine and the favorites hold back, and the favorites are woken');
});
