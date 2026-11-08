import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createKeepAwake } = require('../src/main/keep-awake.cjs');
const { SECTIONS } = require('../src/main/controls.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

function rig() {
  const log = [], live = new Set(); let next = 100;
  const powerSaveBlocker = { start: type => { const id = next++; live.add(id); log.push(['start', type, id]); return id; }, stop: id => { live.delete(id); log.push(['stop', id]); }, isStarted: id => live.has(id) };
  return { awake: createKeepAwake({ powerSaveBlocker }), log, live };
}

test('one blocker, kept for as long as a book is open: started with the first, stopped with the last', () => {
  const { awake, log, live } = rig();
  assert.equal(awake.active(), false); awake.reading(1, true); assert.equal(awake.active(), true); assert.deepEqual(log, [['start', 'prevent-display-sleep', 100]], 'the display is kept awake');
  awake.reading(1, true); awake.reading(2, true); assert.equal(log.length, 1, 'a second window does not start a second blocker'); assert.equal(awake.count(), 2);
  awake.reading(1, false); assert.equal(awake.active(), true, 'while the other window still reads'); awake.reading(2, false); assert.equal(awake.active(), false); assert.equal(live.size, 0, 'and the computer may sleep again'); assert.deepEqual(log.at(-1), ['stop', 100]);
  awake.reading(1, true); assert.deepEqual(log.at(-1), ['start', 'prevent-display-sleep', 101], 'the next book starts it again');
});

test('a window that is put away, closed or gone does not keep the screen on; quitting lets go of everything', () => {
  const { awake, live } = rig(); awake.reading(1, true); awake.hidden(1, true); assert.equal(awake.active(), false, 'put away in the tray'); awake.hidden(1, false); assert.equal(awake.active(), true, 'shown again with the book still open');
  awake.forget(1); assert.equal(awake.active(), false, 'the window was closed'); awake.reading(2, true); awake.reading(3, true); awake.release(); assert.equal(awake.active(), false); assert.equal(live.size, 0); assert.equal(awake.count(), 0);
  awake.hidden(9, true); awake.reading(9, true); assert.equal(awake.active(), false, 'a window that is already away when its reader opens'); awake.hidden(9, false); assert.equal(awake.active(), true);
});

test('a blocker that fails does not take the program with it', () => {
  const messages = []; const awake = createKeepAwake({ powerSaveBlocker: { start: () => { throw new Error('no power API'); }, stop() {}, isStarted: () => false }, log: message => messages.push(message) });
  assert.doesNotThrow(() => awake.reading(1, true)); assert.equal(awake.active(), false); assert.match(messages.at(-1), /failed: no power API/);
});

test('wired: the reader opening and closing, a reload, a crash, a closed or put-away window and the quit; Controls says it', () => {
  const main = read('../src/main/main.cjs');
  assert.ok(main.includes('powerMonitor, powerSaveBlocker,') && main.includes("require('./keep-awake.cjs').createKeepAwake({ powerSaveBlocker"), 'the real blocker of Electron');
  assert.ok(main.includes('keepAwake.reading(win.id, id !== null && id !== undefined);') && main.includes('keepAwake.reading(winId, false); setLastReading(null)') && main.includes('keepAwake.reading(winId, false);   // (the reader is gone when the page loads again)'), 'open, close, crash and reload');
  assert.ok(main.includes('keepAwake.forget(winId);') && main.includes("win.on('hide', () => keepAwake.hidden(winId, true)); win.on('show', () => keepAwake.hidden(winId, false));") && main.includes('keepAwake.release();'), 'closed, put away, quit');
  const text = SECTIONS.flatMap(section => section.items).find(item => item[0] === 'The screen stays on')?.[1] || '';
  assert.match(text, /the screen of the computer stays on/); assert.match(text, /screen saver does not start/); assert.match(text, /Closing the book/);
});
