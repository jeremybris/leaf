// Run with: node --test
// 1.9.20: the cover under the pointer keeps its lift when the list is drawn again (page counts that come in, a cover that was made, a book coloured in the background...): the card that takes the place of the one under the pointer
// looks hovered at once (class hover-hold: the same look, no animation) until the browser says it is hovered, the pointer moves or a moment has passed. Before, the cover fell and rose again at every redraw: with 200+ pairs of
// duplicates, whose page counts come in for minutes, it bobbed all that time.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHoverHold, HOLD_MS } from '../src/renderer/hover-hold.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css');

class Card {
  constructor(key, { stub = false, collection = false } = {}) { this.dataset = collection ? { collection: key } : { id: key }; this.names = new Set(['book-card', ...(stub ? ['card-stub'] : [])]); this.isConnected = true; this.hovered = false; this.classList = { add: name => this.names.add(name), remove: name => this.names.delete(name), contains: name => this.names.has(name) }; }
  matches(selector) { return selector === ':hover' && this.hovered; }
  get held() { return this.names.has('hover-hold'); }
}
function page() {
  const cards = [], listeners = {}, frames = [], timers = [];
  const doc = { querySelector: selector => (selector === '.book-card:hover' ? cards.find(card => card.isConnected && card.hovered) || null : null), querySelectorAll: () => cards.filter(card => card.isConnected), addEventListener: (type, fn) => { listeners[type] = fn; } };
  const hold = createHoverHold({ doc, frame: fn => frames.push(fn), setTimer: (fn, ms) => { const timer = { fn, ms, unref() {} }; timers.push(timer); return timer; }, clearTimer: timer => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); } });
  const add = (...args) => { const card = new Card(...args); cards.push(card); return card; };
  const step = () => { const run = frames.splice(0); run.forEach(fn => fn()); };
  const redraw = (old, ...fresh) => { old.forEach(card => { card.isConnected = false; card.hovered = false; }); return fresh.map(args => add(...args)); };
  return { hold, add, step, redraw, cards, listeners, timers, frames };
}

test('the card that takes the place of the hovered one is held lifted at once, and let go when the browser has its own hover on it', () => {
  const p = page(), old = p.add('b1'), other = p.add('b2'); old.hovered = true;
  const note = p.hold.before(); assert.equal(note.key, 'id:b1');
  const [fresh, fresh2] = p.redraw([old, other], ['b1'], ['b2']); p.hold.after(note);
  assert.equal(fresh.held, true, 'looks hovered in the very frame the list was drawn'); assert.equal(fresh2.held, false, 'only the card the pointer was over'); assert.equal(p.hold.isHolding(), true);
  p.step(); assert.equal(fresh.held, true, 'the browser has not looked at what is under the pointer yet'); fresh.hovered = true; p.step(); assert.equal(fresh.held, false, 'it has: the real hover has the same look'); assert.equal(p.hold.isHolding(), false);
});

test('nothing is held when the pointer is over no card, when the card was not replaced, when the browser hovers the new card at once, or for a stand-in or another book', () => {
  const none = page(), card = none.add('b1'); assert.equal(none.hold.before(), null); none.hold.after(null); assert.equal(card.held, false);
  const same = page(), still = same.add('b1'); still.hovered = true; const note = same.hold.before(); same.hold.after(note); assert.equal(still.held, false, 'the card is still there: nothing to hold');
  const quick = page(), old = quick.add('b1'); old.hovered = true; const quickNote = quick.hold.before(); const [fresh] = quick.redraw([old], ['b1']); fresh.hovered = true; quick.hold.after(quickNote); assert.equal(fresh.held, false, 'already hovered');
  const other = page(), was = other.add('b1'); was.hovered = true; const otherNote = other.hold.before(); const [stub, different] = other.redraw([was], ['b1', { stub: true }], ['b9']); other.hold.after(otherNote); assert.equal(stub.held, false, 'a stand-in is not a card'); assert.equal(different.held, false, 'another book');
  assert.equal(other.hold.isHolding(), false);
});

test('a card of a collection is found by its collection; the real pointer moving lets go at once; after a moment it is let go whatever happens', () => {
  const p = page(), poster = p.add('c1', { collection: true }); poster.hovered = true; const note = p.hold.before(); assert.equal(note.key, 'collection:c1');
  const [fresh] = p.redraw([poster], ['c1', { collection: true }]); p.hold.after(note); assert.equal(fresh.held, true); p.listeners.pointermove(); assert.equal(fresh.held, false, 'the pointer moved: the page knows what it is over'); assert.equal(p.hold.isHolding(), false);
  const q = page(), old = q.add('b1'); old.hovered = true; const noted = q.hold.before(); const [again] = q.redraw([old], ['b1']); q.hold.after(noted); assert.equal(again.held, true);
  assert.equal(q.timers.length, 1); assert.equal(q.timers[0].ms, HOLD_MS); q.timers[0].fn(); assert.equal(again.held, false, 'the pointer left while the page was drawn again: not held for ever'); assert.equal(q.hold.isHolding(), false);
  const r = page(), gone = r.add('b1'); gone.hovered = true; const goneNote = r.hold.before(); const [vanishing] = r.redraw([gone], ['b1']); r.hold.after(goneNote); vanishing.isConnected = false; r.step(); assert.equal(r.hold.isHolding(), false, 'a card that is drawn again meanwhile is let go');
});

test('a long list builds its cards a few at a time: the card is looked for in the next frames and held when it comes, and given up for after a moment', () => {
  const p = page(), old = p.add('b7'); old.hovered = true; const note = p.hold.before();
  p.redraw([old], ['b7', { stub: true }]); p.hold.after(note); assert.equal(p.hold.isHolding(), false, 'a stand-in so far'); assert.equal(p.frames.length, 1, 'looked for again in the next frame');
  p.step(); assert.equal(p.hold.isHolding(), false); const built = p.add('b7'); p.step(); assert.equal(built.held, true, 'built a frame later: held from then');
  const q = page(), was = q.add('b8'); was.hovered = true; const wasNote = q.hold.before(); q.redraw([was]); q.hold.after(wasNote); for (let i = 0; i < 3; i++) q.step(); assert.ok(q.frames.length <= 1);
});

test('wired: the library page keeps the lift of the hovered cover when it draws the list again; the held look is the hover look with no animation', () => {
  assert.ok(src.includes("import { createHoverHold } from './hover-hold.js';"));
  assert.ok(src.includes("const hoverHold=createHoverHold();\n{const drawList=render;render=function(...args){const under=hoverHold.before();try{return drawList.apply(this,args);}finally{hoverHold.after(under);}};}"), 'every redraw of the list passes through it');
  assert.ok(css.includes('.book-card:hover .book-cover,.book-card.hover-hold .book-cover{transform:translateY(-4px);box-shadow:0 12px 22px #0006}') && css.includes('.book-card.hover-hold .book-cover{transition:none}'), 'the same look as the hover, with no animation');
  assert.ok(css.includes('.book-card:hover .book-more-btn,.book-card.hover-hold .book-more-btn,.book-card:focus-within .book-more-btn'), 'and its menu button');
});
