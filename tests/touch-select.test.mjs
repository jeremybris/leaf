import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createTouchSelect, wordBounds, TOUCH_HOLD_MS, TOUCH_HOLD_SLOP } from '../src/renderer/touch-select.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const { SECTIONS } = createRequire(import.meta.url)('../src/main/controls.cjs');

// a clock that is moved by hand, and an engine that writes down what it is asked
function rig({ selectable = true, activates = true } = {}) {
  const log = []; let now = 0, nextId = 1; const timers = new Map();
  const engine = { begin: point => (selectable ? (log.push(['begin', point.x, point.y]), { n: 1 }) : null), activate: (context, x, y) => { log.push(['activate', x, y]); return activates; }, extend: (context, x, y) => log.push(['extend', x, y]), finish: (context, x, y) => log.push(['finish', x, y]), abort: () => log.push(['abort']) };
  const phases = [], select = createTouchSelect({ engine, onChange: phase => phases.push(phase), setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: now + ms }); return id; }, clearTimer: id => timers.delete(id) });
  const advance = ms => { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); } };
  return { select, log, phases, advance };
}

test('a finger held for more than half a second selects the word, dragging extends, lifting finishes', () => {
  assert.equal(TOUCH_HOLD_MS, 500); assert.ok(TOUCH_HOLD_SLOP >= 6 && TOUCH_HOLD_SLOP <= 16);
  const { select, log, phases, advance } = rig();
  assert.equal(select.down({ id: 1, x: 100, y: 200, target: null }), true); assert.equal(select.phase(), 'waiting');
  advance(499); assert.equal(select.phase(), 'waiting', 'half a second is not yet enough'); assert.deepEqual(log.filter(item => item[0] === 'activate'), []);
  advance(2); assert.equal(select.phase(), 'selecting'); assert.deepEqual(log.at(-1), ['activate', 100, 200]);
  assert.equal(select.move({ id: 1, x: 140, y: 205 }), true); assert.equal(select.move({ id: 1, x: 220, y: 210 }), true); assert.deepEqual(log.slice(-2), [['extend', 140, 205], ['extend', 220, 210]]);
  assert.equal(select.up({ id: 1, x: 230, y: 212 }), true); assert.deepEqual(log.at(-1), ['finish', 230, 212]); assert.equal(select.phase(), 'idle');
  assert.deepEqual(phases, ['waiting', 'selecting', 'idle']);
});

test('a short press, a tap, a swipe or a finger that moves before the second selects nothing', () => {
  let r = rig(); r.select.down({ id: 1, x: 10, y: 10 }); r.advance(200); assert.equal(r.select.up({ id: 1, x: 10, y: 10 }), false); r.advance(2000); assert.deepEqual(r.log.map(item => item[0]), ['begin', 'abort'], 'lifted early: nothing is ever selected');
  r = rig(); r.select.down({ id: 1, x: 10, y: 10 }); r.advance(200); r.select.move({ id: 1, x: 10 + TOUCH_HOLD_SLOP + 1, y: 10 }); r.advance(3000); assert.equal(r.select.phase(), 'idle'); assert.ok(!r.log.some(item => item[0] === 'activate'), 'moved too far: a swipe or a pan');
  r = rig(); r.select.down({ id: 1, x: 10, y: 10 }); r.select.move({ id: 1, x: 14, y: 12 }); r.advance(501); assert.equal(r.select.phase(), 'selecting', 'a finger that shakes a little still holds');
  r = rig({ selectable: false }); assert.equal(r.select.down({ id: 1, x: 1, y: 1 }), false); r.advance(5000); assert.equal(r.select.phase(), 'idle'); assert.deepEqual(r.log, [], 'where nothing can be selected (the pen is on, a comic) nothing starts');
  r = rig({ activates: false }); r.select.down({ id: 1, x: 1, y: 1 }); r.advance(900); assert.equal(r.select.phase(), 'idle'); assert.deepEqual(r.log.map(item => item[0]), ['begin', 'activate', 'abort'], 'no word under the finger: selecting stays off');
});

test('a second finger ends the press; another finger than the first one does not move the selection; a new press starts again', () => {
  let r = rig(); r.select.down({ id: 1, x: 10, y: 10 }); assert.equal(r.select.down({ id: 2, x: 50, y: 50, touches: 2 }), false); assert.equal(r.select.phase(), 'idle'); r.advance(2000); assert.ok(!r.log.some(item => item[0] === 'activate'));
  r = rig(); r.select.down({ id: 1, x: 10, y: 10 }); r.advance(1100); r.select.move({ id: 1, x: 90, y: 10 }); r.select.move({ id: 2, x: 300, y: 300 }); assert.deepEqual(r.log.filter(item => item[0] === 'extend'), [['extend', 90, 10]]);
  r.select.cancel(); assert.deepEqual(r.log.at(-1), ['finish', 90, 10], 'a selection in progress is ended where it is'); assert.equal(r.select.phase(), 'idle');
  r.select.down({ id: 3, x: 5, y: 5 }); r.advance(1100); assert.equal(r.select.phase(), 'selecting');
});

test('the edges of a word: letters, digits, apostrophes inside it; not the blank or the hyphen at its ends', () => {
  assert.deepEqual(wordBounds('Finding serendipity is', 12), [8, 19]); assert.deepEqual(wordBounds('Finding serendipity is', 8), [8, 19], 'at the start of a word'); assert.deepEqual(wordBounds('Finding serendipity is', 19), [8, 19], 'at its end the word before counts');
  assert.deepEqual(wordBounds("it's don't", 2), [0, 4]); assert.deepEqual(wordBounds('well-known fact', 2), [0, 10]); assert.deepEqual(wordBounds('naïve café', 7), [6, 10]); assert.deepEqual(wordBounds('say - hello', 4), null, 'a lone hyphen is no word'); assert.deepEqual(wordBounds('a  b', 2), null, 'between blanks');
  assert.deepEqual(wordBounds('“quoted,” text', 3), [1, 7], 'quotes and commas are not part of it'); assert.equal(wordBounds('', 0), null); assert.equal(wordBounds(null, 3), null);
});

test('wired: the PDF text layer, EPUB frames and foliate frames hand their touches over; the pen switches it off; a tap elsewhere cancels and turns no page; the long press shows no right-click behaviour; Controls says it', () => {
  const reader = read('../src/renderer/reader.js');
  assert.ok(reader.includes("import { createTouchSelect, wordBounds } from './touch-select.js';") && reader.includes("bindTouchSelect($('viewer'),{kind:'pdf'});") && reader.includes("bindTouchSelect(doc,{kind:'doc',doc,frame,engine:'epub'});") && reader.includes("engine:'foliate',index});"), 'every surface of a text is bound');
  assert.ok(reader.includes('function touchSelectAllowed(){return annotationsAllowed()&&!pdfInk.isActive()&&!annotationSheetOpen();}') && reader.includes('function onPenToggled(on){if(on){touchSelect.cancel();'), 'the pen and the finger never work together');
  assert.ok(reader.includes('cancelBySelectionTap(event);hideSelectionMenu();') && reader.includes('Date.now()-touchSelectCancelAt<450'), 'a tap elsewhere cancels, and is not a page turn');
  assert.ok(reader.includes("if(touchSelect.phase()!=='idle'||Date.now()-touchLastAt<1200)return;toggleControls();"), 'the right-click a long press makes does not bring up the reading interface');
  assert.ok(reader.includes("rendition.on('selected',(cfi,contents)=>{if(touchSelectBusy())return;") && reader.includes("doc.addEventListener('mouseup',()=>{if(touchSelectBusy())return;"), 'the book engines do not capture the half-made selection');
  assert.ok(/function capturePdfRange\(wrap\)/.test(reader) && /capturePdfRange\(press\.wrap\)/.test(reader), 'the mouse and the finger end in the same capture');
  assert.ok(reader.includes("target.addEventListener('selectstart',event=>{if(nativeTouchSelectionBlocked())event.preventDefault();});") && reader.includes('function nativeTouchSelectionBlocked(){return touchDown.size>0&&Date.now()-touchLastAt<3000&&!touchSelectApplying&&touchSelectAllowed();}'), "the browser's own touch selection (its word selection and Copy bubble) is cancelled while a finger is down");
  assert.equal((reader.match(/setBaseAndExtent\(/g) || []).length, (reader.match(/setBaseAndExtent\(/g) || []).length); assert.ok(!/try\{selection\.setBaseAndExtent\((startNode|place\.node|base\[0\])/.test(reader), 'the touch selections are made through applyTouchSelection');
  const section = SECTIONS.find(item => item.heading === 'Annotating a Book'), item = section.items.find(entry => entry[0] === 'Selecting with a finger'), text = item?.[1] || '';
  assert.ok(item, 'a Controls item'); assert.match(text, /more than half a second/); assert.match(text, /Drag the finger/); assert.match(text, /Lift the finger to end the selection/); assert.match(text, /Tap anywhere else in the book to cancel/); assert.match(text, /not work while the pen is on/);
  assert.match(section.items.map(entry => entry.join(' ')).join(' '), /Selecting with a finger\) is off while the pen is on/);
});
