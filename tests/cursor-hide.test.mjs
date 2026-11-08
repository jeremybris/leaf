import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createCursorHider, CURSOR_HIDE_MS } from '../src/renderer/cursor-hide.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const { SECTIONS } = createRequire(import.meta.url)('../src/main/controls.cjs');

// a clock moved by hand
function rig() {
  let now = 0, nextId = 1; const timers = new Map(), log = [];
  const hider = createCursorHider({ setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: now + ms }); return id; }, clearTimer: id => timers.delete(id), apply: hidden => log.push(hidden) });
  const advance = ms => { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); } };
  return { hider, advance, log };
}

test('the pointer goes after 3 seconds without the mouse and comes back with the mouse', () => {
  assert.equal(CURSOR_HIDE_MS, 3000);
  const { hider, advance, log } = rig(); hider.enable();
  advance(2999); assert.equal(hider.hidden(), false, 'not yet'); advance(2); assert.equal(hider.hidden(), true); assert.deepEqual(log, [true]);
  hider.move(10, 10); assert.equal(hider.hidden(), false, 'a move brings it back'); assert.deepEqual(log, [true, false]);
  advance(3001); assert.equal(hider.hidden(), true, 'and it goes again after 3 seconds');
  hider.use(); assert.equal(hider.hidden(), false, 'a press or the wheel brings it back'); advance(3001); assert.equal(hider.hidden(), true);
});

test('movement is a different place: a move that moved nothing does not keep the pointer; every real move starts the 3 seconds again', () => {
  const { hider, advance } = rig(); hider.enable(); hider.move(5, 5); advance(2000); hider.move(5, 5); advance(1001); assert.equal(hider.hidden(), true, 'the same place again is no movement');
  hider.move(6, 5); advance(2500); hider.move(7, 5); advance(2500); assert.equal(hider.hidden(), false, 'each real move starts the time again'); advance(600); assert.equal(hider.hidden(), true);
});

test('only while enabled (the reader is open): nothing is hidden before, and disabling brings the pointer back', () => {
  const { hider, advance, log } = rig(); hider.move(1, 1); hider.use(); advance(10000); assert.deepEqual(log, [], 'a reader that is not open hides nothing');
  hider.enable(); advance(3001); assert.equal(hider.hidden(), true); hider.disable(); assert.equal(hider.hidden(), false); assert.equal(hider.enabled(), false); advance(10000); assert.deepEqual(log, [true, false], 'and nothing comes back by itself afterwards');
  hider.enable(); advance(3001); assert.equal(hider.hidden(), true, 'opening another book starts the time again');
});

test('wired: the page and the page frames of text books, mouse events only, the reader being open; Controls says it', () => {
  const script = read('../src/renderer/cursor-hide.js'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js');
  assert.ok(script.includes("event.pointerType === 'mouse'") && script.includes("classList.contains('reader-open')") && script.includes('html.leaf-cursor-hidden *{cursor:none !important}'), 'the mouse only, while the reader is open, by the style sheet');
  assert.ok(src.includes("import { setupCursorHide } from './cursor-hide.js';") && src.includes('setupCursorHide();'));
  assert.ok(reader.includes("import { watchCursorDoc } from './cursor-hide.js';") && reader.includes("bindTouchSelect(doc,{kind:'doc',doc,frame,engine:'epub'});watchCursorDoc(doc);") && reader.includes("engine:'foliate',index});watchCursorDoc(doc);"), 'EPUB frames and foliate frames');
  const text = SECTIONS.flatMap(section => section.items).find(item => item[0] === 'The mouse pointer')?.[1] || '';
  assert.match(text, /disappears when the mouse has been still for 3 seconds/); assert.match(text, /brings it back at once/); assert.match(text, /only for the mouse/);
});
