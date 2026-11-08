// Run with: node --test
// Text recognition on several threads: the engine (tesseract.js, a worker of its own) was one, and every page waited for the one before it, so a search that reads the first pages of many comics used one core.
// Now more engines are started while pages wait (as many as the computer has room for), each page goes to a free engine, and the spare engines are let go when the work is done. The real ocr.js is run here with a fake engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const source = read('../src/renderer/ocr.js');
function load({ create, timers } = {}) {
  const body = source.replace(/^import .*$/gm, '').replace(/^export \{.*$/gm, '').replace(/^const \{ createWorker, PSM \} = Tesseract;$/m, '').replace(/^export function /gm, 'function ') + '\nreturn { poolLimit, recognizeCanvas, ocrStatus, expedite };';
  const PSM = { SPARSE_TEXT: 11, SINGLE_BLOCK: 6, AUTO: 3, SINGLE_WORD: 8, SINGLE_LINE: 7 };
  return new Function('createWorker', 'PSM', 'weighLines', 'usableWords', 'document', 'navigator', 'setTimeout', 'clearTimeout', body)(create, PSM, () => {}, words => words || [], { baseURI: 'file:///app/index.html' }, { hardwareConcurrency: 16, deviceMemory: 16 }, timers?.set || ((fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return timer; }), timers?.clear || clearTimeout);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// A fake engine: it says which parameters it holds when it reads, how many read at the same time, and answers with a line of its page's own words.
function engines({ delay = 20, failFrom = Infinity, failAll = false } = {}) {
  const log = { created: 0, terminated: 0, atOnce: 0, mostAtOnce: 0, sets: 0, calls: [], workers: [] };
  const create = async () => {
    const number = ++log.created; if (failAll || number >= failFrom) throw new Error('the engine could not be started (' + number + ')'); await sleep(5);
    const params = {}; const worker = { number, params, async setParameters(change) { log.sets++; Object.assign(params, change); }, async terminate() { log.terminated++; },
      async recognize(canvas) { log.atOnce++; log.mostAtOnce = Math.max(log.mostAtOnce, log.atOnce); log.calls.push({ engine: number, mode: params.tessedit_pageseg_mode, digits: params.tessedit_char_whitelist }); await sleep(delay); log.atOnce--; return { data: { confidence: 90, blocks: [{ paragraphs: [{ lines: [{ words: [{ text: canvas.name, confidence: 95, bbox: { x0: 0, y0: 0, x1: 5, y1: 5 } }], bbox: { x0: 0, y0: 0, x1: 5, y1: 5 }, baseline: { y0: 5, y1: 5 }, rowAttributes: { rowHeight: 5 }, confidence: 90 }] }] }] } }; } };
    log.workers.push(worker); return worker;
  };
  return { create, log };
}
const page = name => ({ name, width: 10, height: 10 });

test('how many engines may run at once: half the processors, one to four, and two at most on a computer with 4 GB or less', () => {
  const { poolLimit } = load({ create: async () => ({}) });
  assert.deepEqual([16, 8, 6, 4, 3, 2, 1].map(cores => poolLimit(cores, 16)), [4, 4, 3, 2, 1, 1, 1]); assert.equal(poolLimit(null, null), 2, 'no word from the computer: two'); assert.equal(poolLimit(16, 4), 2); assert.equal(poolLimit(16, 2), 2); assert.equal(poolLimit(2, 4), 1); assert.equal(poolLimit(16, 8), 4); assert.equal(poolLimit(16, 0), 4, 'a memory that is not told');
});
test('pages that wait are read by as many engines as there is room for, each page by one engine, and every page gets its own answer', async () => {
  const { create, log } = engines(), { recognizeCanvas, ocrStatus } = load({ create });
  assert.deepEqual(ocrStatus(), { started: false, failed: false, busy: false, queued: 0 });
  const names = Array.from({ length: 10 }, (_, i) => 'page' + i), reads = names.map(name => recognizeCanvas(page(name)));
  assert.equal(ocrStatus().queued, 10, 'waiting'); assert.equal(ocrStatus().started, true);
  const results = await Promise.all(reads);
  assert.deepEqual(results.map(result => result.lines[0].words[0].text), names, 'each page has its own words');
  assert.equal(log.created, 4, 'four engines for ten pages'); assert.equal(log.mostAtOnce, 4); assert.equal(log.calls.length, 10); assert.deepEqual(ocrStatus(), { started: true, failed: false, busy: false, queued: 0 });
  assert.ok(new Set(log.calls.map(call => call.engine)).size === 4, 'all four read');
});
test('one page after another needs one engine: the reader\'s way of using it is unchanged', async () => {
  const { create, log } = engines({ delay: 2 }), { recognizeCanvas } = load({ create });
  for (let i = 0; i < 6; i++) await recognizeCanvas(page('p' + i), { mode: i % 2 ? 'block' : 'sparse' });
  assert.equal(log.created, 1); assert.equal(log.mostAtOnce, 1);
  const two = engines({ delay: 30 }), pair = load({ create: two.create }); await Promise.all([pair.recognizeCanvas(page('a')), pair.recognizeCanvas(page('b'))]); assert.equal(two.log.created, 2, 'two pages waiting at once: two engines');
});
test('each engine keeps its own settings: a page is read with the mode and digits it asked for, whichever engine takes it', async () => {
  const { create, log } = engines({ delay: 10 }), { recognizeCanvas } = load({ create });
  const asked = [['sparse', false], ['block', false], ['line', true], ['word', true], ['sparse', false], ['auto', false], ['block', true], ['sparse', false], ['line', false], ['block', false]];
  await Promise.all(asked.map(([mode, digits], i) => recognizeCanvas(page('m' + i), { mode, digits })));
  const modes = { sparse: 11, block: 6, auto: 3, word: 8, line: 7 }, byPage = new Map();
  assert.equal(log.calls.length, asked.length);
  // the calls are in the order the engines began; every one was made with the settings of a page that asked for them
  const wanted = asked.map(([mode, digits]) => modes[mode] + '|' + (digits ? '0123456789' : '')), seen = log.calls.map(call => call.mode + '|' + (call.digits || '')).sort(), expected = [...wanted].sort();
  assert.deepEqual(seen, expected, 'each page was read with its own settings');
});
test('an engine that cannot be started as the first ends text recognition (as before); one that cannot be started as a later one only means fewer at once', async () => {
  const dead = engines({ failAll: true }), first = load({ create: dead.create });
  const waiting = [first.recognizeCanvas(page('a')), first.recognizeCanvas(page('b'))]; for (const read of waiting) await assert.rejects(read, /could not be started/);
  await assert.rejects(first.recognizeCanvas(page('c')), /could not be started/, 'and it stays so'); assert.equal(first.ocrStatus().failed, true);
  const fine = engines({ failFrom: 2 }), some = load({ create: fine.create }); const results = await Promise.all(Array.from({ length: 6 }, (_, i) => some.recognizeCanvas(page('x' + i))));
  assert.equal(results.length, 6); assert.equal(some.ocrStatus().failed, false); assert.equal(fine.log.mostAtOnce, 1, 'one engine read them all');
  const again = await some.recognizeCanvas(page('later')); assert.equal(again.lines[0].words[0].text, 'later'); assert.ok(fine.log.created <= 4, 'no endless starting of engines: ' + fine.log.created);
});
test('the engines that were started for a crowd of pages are let go when the work is done, and one is kept', async () => {
  const timers = []; const clock = { set: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return timer; }, clear: timer => { if (timer) timer.live = false; } };
  const { create, log } = engines({ delay: 5 }), { recognizeCanvas, ocrStatus } = load({ create, timers: clock });
  await Promise.all(Array.from({ length: 8 }, (_, i) => recognizeCanvas(page('r' + i)))); await sleep(10);
  const pending = timers.filter(timer => timer.live && timer.ms === 30000); assert.equal(pending.length, 1, 'one timer for the letting go'); assert.equal(pending[0].ms, 30000);
  pending[0].live = false; pending[0].fn(); await sleep(5); assert.equal(log.terminated, 3, 'three of four were let go'); assert.equal(ocrStatus().started, true);
  const after = await recognizeCanvas(page('again')); assert.equal(after.lines[0].words[0].text, 'again'); assert.equal(log.created, 4, 'the one that was kept read it');
  // engines that are busy are not let go, and a new page cancels the letting go
  const many = Array.from({ length: 6 }, (_, i) => recognizeCanvas(page('s' + i))); await sleep(12); await Promise.all(many); await sleep(10);
  const next = timers.filter(timer => timer.live && timer.ms === 30000); assert.equal(next.length, 1); const before = log.terminated; const busy = recognizeCanvas(page('busy')); assert.equal(next[0].live, false, 'a page that arrives cancels the letting go'); next[0].fn(); const read = await busy; assert.equal(read.lines[0].words[0].text, 'busy', 'a timer that fires late never takes the engine away from the page that is being read'); assert.ok(log.terminated >= before && ocrStatus().started, 'and idle spares may go, one engine stays');
});
test('an engine whose reading failed is free again: a page that fails is told so, and the next page is read by the same engine', async () => {
  const bad = ['bad0', 'bad1', 'bad2', 'bad3', 'bad4'], fake = engines({ delay: 2 }), create = async () => { const worker = await fake.create(); const recognize = worker.recognize; worker.recognize = async canvas => { const answer = await recognize(canvas); if (bad.includes(canvas.name)) throw new Error('the engine broke on ' + canvas.name); return answer; }; return worker; };
  const { recognizeCanvas } = load({ create });
  for (let i = 0; i < 5; i++) await assert.rejects(recognizeCanvas(page('bad' + i)), /the engine broke/);
  const good = await Promise.race([recognizeCanvas(page('good')), sleep(2000).then(() => 'hung')]); assert.notEqual(good, 'hung'); assert.equal(good.lines[0].words[0].text, 'good'); assert.equal(fake.log.created, 1, 'no engine was lost');
});
test('the whitelist of digits follows the page that asked for it, also when the mode is the same', async () => {
  const { create, log } = engines({ delay: 2 }), { recognizeCanvas } = load({ create });
  await recognizeCanvas(page('a'), { mode: 'line', digits: true }); await recognizeCanvas(page('b'), { mode: 'line', digits: false }); await recognizeCanvas(page('c'), { mode: 'line', digits: true });
  assert.deepEqual(log.calls.map(call => call.digits), ['0123456789', '', '0123456789']);
  const sent = log.sets; await recognizeCanvas(page('d'), { mode: 'line', digits: true }); await recognizeCanvas(page('e'), { mode: 'line', digits: true }); assert.equal(log.sets, sent, 'the same settings are not sent to the engine again');
});
test('the letting go: a page that arrives cancels it, engines that are busy or pages that wait never start it, one engine never needs it', async () => {
  const timers = [], clock = { set: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return timer; }, clear: timer => { if (timer) timer.live = false; } };
  const { create, log } = engines({ delay: 30 }), { recognizeCanvas, ocrStatus } = load({ create, timers: clock }), live = () => timers.filter(timer => timer.live && timer.ms === 30000);   /* (the 60 s watchdog of a page being read is another timer, 1.9.85) */
  const crowd = Array.from({ length: 8 }, (_, i) => recognizeCanvas(page('c' + i))); await sleep(20); assert.equal(live().length, 0, 'no letting go while pages wait or engines read');
  await Promise.all(crowd); await sleep(5); assert.equal(live().length, 1, 'one timer when the work is done'); const stale = live()[0];
  const next = recognizeCanvas(page('again')); assert.equal(stale.live, false, 'a new page cancels it'); assert.equal(live().length, 0, 'and none while it is read');
  await next; assert.equal(log.terminated, 0, 'nobody was let go'); assert.equal(live().length, 1, 'and the timer is set again when the page has been read');
  const solo = [], soloClock = { set: (fn, ms) => { const timer = { fn, ms, live: true }; solo.push(timer); return timer; }, clear: timer => { if (timer) timer.live = false; } }, single = engines({ delay: 2 }), one = load({ create: single.create, timers: soloClock });
  await one.recognizeCanvas(page('p')); await one.recognizeCanvas(page('q')); await sleep(5); assert.equal(solo.filter(timer => timer.live).length, 0, 'one engine is never let go'); assert.equal(ocrStatus().started, true);
});
test('archives that are read whole into memory are examined two at a time; the others are not held back', async () => {
  const src = read('../src/renderer/src.js'), start = src.indexOf('const wholeFileGate='), end = src.indexOf('async function examineFirstPages', start); assert.ok(start > 0 && end > start);
  const { examineWhole } = new Function(src.slice(start, end) + '\nreturn { examineWhole };')();
  let active = 0, most = 0; const work = async () => { active++; most = Math.max(most, active); await sleep(20); active--; return 'done'; };
  const heavy = ['CB7', 'cbt', '7Z', 'CB7', '7z', 'CBT'].map(format => examineWhole({ format }, work)); assert.deepEqual(await Promise.all(heavy), Array(6).fill('done')); assert.equal(most, 2, 'two at a time: ' + most);
  active = 0; most = 0; await Promise.all(['CBZ', 'CBR', 'PDF', 'EPUB', 'CBZ', 'ZIP'].map(format => examineWhole({ format }, work))); assert.equal(most, 6, 'the others are not held back');
  const failing = examineWhole({ format: '7Z' }, async () => { throw new Error('broken'); }); await assert.rejects(failing, /broken/); assert.equal((await examineWhole({ format: '7Z' }, async () => 'after')), 'after', 'a failure frees its place');
});
test('wired: the window looks at as many first pages at once as there are engines to read them', () => {
  const src = read('../src/renderer/src.js');
  assert.ok(src.includes("import { poolLimit, ocrStatus } from './ocr.js';")); assert.ok(src.includes('const examineBooksAtOnce=()=>Math.max(2,Math.min(6,poolLimit()+2));'));
  assert.ok(src.includes('Array.from({length:Math.min(examineBooksAtOnce(),pending.length)}'), 'not two');
  assert.ok(!/Array\.from\(\{length:Math\.min\(2,pending\.length\)\}/.test(src));
});

test('a group of pages waiting can be brought to the front of the line (expedite), in their order; a page read now with `urgent` still goes first', async () => {
  const { create, log } = engines({ delay: 15 }), { recognizeCanvas, expedite } = load({ create, timers: { set: (fn, ms) => { const timer = setTimeout(fn, ms === 30000 ? 5 : ms); timer.unref?.(); return timer; }, clear: clearTimeout } });
  // One engine: the first page takes it; the rest wait in order.
  const first = recognizeCanvas(page('first'));
  await sleep(8);
  const order = [];
  const reads = ['a1', 'b1', 'a2', 'b2', 'c1', 'a3'].map(name => recognizeCanvas(page(name), { group: name[0] }).then(result => order.push(result.lines[0].words[0].text)));
  assert.equal(expedite('b'), 2, 'two pages under b'); assert.equal(expedite('none'), 0); assert.equal(expedite(null), 0);
  reads.push(recognizeCanvas(page('now'), { urgent: true }).then(result => order.push(result.lines[0].words[0].text)));
  await first; await Promise.all(reads);
  const later = order.filter(name => name !== 'first');
  assert.deepEqual(later.slice(0, 3), ['now', 'b1', 'b2'], 'the urgent page, then the group in its order, then the rest: ' + JSON.stringify(order));
  assert.deepEqual(later.slice(3), ['a1', 'a2', 'c1', 'a3']);
});
test('1.9.85: an engine that does not answer in a minute is let go and its page is asked again once, of another engine; a second silence is an error; an answer that comes late is ignored', async () => {
  const timers = []; const clock = { set: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return timer; }, clear: timer => { if (timer) timer.live = false; } };
  const fake = engines({ delay: 5 }); let lost = 0, release;
  const create = async () => { const worker = await fake.create(); const recognize = worker.recognize; worker.recognize = canvas => { if (canvas.name === 'lost' && lost < 1) { lost++; return new Promise(resolve => { release = () => resolve(recognize(canvas)); }); } if (canvas.name === 'dead') return new Promise(() => {}); return recognize(canvas); }; return worker; };
  const { recognizeCanvas, ocrStatus } = load({ create, timers: clock });
  const first = recognizeCanvas(page('lost')); await sleep(30);
  const watchdog = timers.filter(timer => timer.live && timer.ms === 60000); assert.equal(watchdog.length, 1, 'a watchdog for the page being read'); watchdog[0].live = false; watchdog[0].fn();
  const answer = await first; assert.equal(answer.lines[0].words[0].text, 'lost', 'asked again, and answered by another engine'); assert.equal(fake.log.terminated, 1, 'the silent engine was let go');
  release(); await sleep(10); assert.equal(ocrStatus().busy, false, 'its late answer changes nothing');
  const second = recognizeCanvas(page('dead')); const rejected = assert.rejects(second, /did not answer in time/); await sleep(30);
  let again = timers.filter(timer => timer.live && timer.ms === 60000)[0]; again.live = false; again.fn(); await sleep(30);
  again = timers.filter(timer => timer.live && timer.ms === 60000)[0]; again.live = false; again.fn(); await rejected;
  const fine = await recognizeCanvas(page('after')); assert.equal(fine.lines[0].words[0].text, 'after', 'the next page is read as usual');
});
