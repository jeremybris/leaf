// Run with: node --test
// The pen (ink.js, the real createInk against a small fake of the page): the mouse and a stylus draw and erase; a finger does not - its presses and taps go on to the page, so with the pen on
// pinching, swiping, tapping and panning work as they always do (a link under the finger is followed, as it is without the pen).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInk, drawsWith } from '../src/renderer/ink.js';

// ---- a very small page: elements that keep their attributes, children and listeners
function fakeElement(tag) {
  const listeners = new Map(), attributes = new Map(), classes = new Set();
  const element = {
    tag, children: [], isConnected: true, hidden: false, disabled: false, dataset: {},
    classList: { toggle: (name, on) => { if (on === undefined ? !classes.has(name) : on) classes.add(name); else classes.delete(name); }, add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
    setAttribute: (name, value) => attributes.set(name, String(value)), getAttribute: name => attributes.get(name),
    appendChild(child) { element.children.push(child); child.parent = element; return child; }, replaceChildren(...kids) { element.children = kids; },
    remove() { if (element.parent) element.parent.children = element.parent.children.filter(child => child !== element); element.isConnected = false; },
    querySelector: () => null, querySelectorAll: () => [], contains: () => false,
    addEventListener: (type, handler) => { listeners.set(type, [...(listeners.get(type) || []), handler]); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 800 }), setPointerCapture: () => { element.captured = true; },
    fire(type, props = {}) { const calls = []; const event = { type, pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100, preventDefault: () => calls.push('preventDefault'), stopPropagation: () => calls.push('stopPropagation'), ...props }; for (const handler of listeners.get(type) || []) handler(event); return calls; },
  };
  return element;
}

function setup({ linkAt = null } = {}) {
  const clicked = [];
  globalThis.document = { createElementNS: (ns, tag) => fakeElement(tag), elementsFromPoint: () => linkAt ? [{ classList: { contains: () => false } }, { classList: { contains: name => name === 'pdf-link' }, click: () => clicked.push('link') }] : [{ classList: { contains: () => false } }] };
  const ui = { reader: fakeElement('div'), bar: fakeElement('div'), pen: fakeElement('button'), undo: fakeElement('button'), redo: fakeElement('button') };
  ui.bar.contains = () => true;
  const changes = [];
  const ink = createInk({ ui, onChange: () => changes.push('changed') });
  const viewport = { scale: 1, width: 600, height: 800, convertToPdfPoint: (x, y) => [x, 800 - y], convertToViewportPoint: (x, y) => [x, 800 - y] };
  const wrap = fakeElement('div'); ink.attach(wrap, 1, viewport);
  const svg = wrap.children.find(child => child.tag === 'svg');
  return { ink, svg, clicked, changes, wrap, ui };
}

// one stroke with a pointer of the given type: down, a move, up; returns what the layer did with the press
function stroke(svg, pointerType, extra = {}) {
  const down = svg.fire('pointerdown', { pointerType, ...extra });
  svg.fire('pointermove', { pointerType, clientX: 160, clientY: 150, ...extra });
  const up = svg.fire('pointerup', { pointerType, clientX: 160, clientY: 150, ...extra });
  return { down, up };
}

test('only a finger is not drawn with', () => {
  assert.equal(drawsWith('mouse'), true); assert.equal(drawsWith('pen'), true); assert.equal(drawsWith('touch'), false);
});

test('the mouse draws a stroke with the pen on: the press is taken (not passed on to the page), the pointer is captured, the stroke is kept', () => {
  const { ink, svg, changes } = setup(); ink.setActive(true);
  const { down } = stroke(svg, 'mouse');
  assert.deepEqual(down, ['preventDefault', 'stopPropagation']); assert.equal(svg.captured, true);
  assert.equal(ink.strokeCount(), 1); assert.equal(changes.length, 1);
  assert.equal(svg.fire('click', { pointerType: 'mouse' }).join(), 'preventDefault,stopPropagation', 'and its click stays on the layer too');
});

test('a stylus draws as the mouse does', () => {
  const { ink, svg } = setup(); ink.setActive(true);
  const { down } = stroke(svg, 'pen'); assert.deepEqual(down, ['preventDefault', 'stopPropagation']); assert.equal(ink.strokeCount(), 1);
});

test('a finger does not draw: nothing is taken, nothing captured, no stroke - the press goes on to the page (pinch, swipe, pan)', () => {
  const { ink, svg, changes } = setup(); ink.setActive(true);
  const { down, up } = stroke(svg, 'touch');
  assert.deepEqual(down, [], 'the press is left alone: it bubbles to the page'); assert.deepEqual(up, []);
  assert.notEqual(svg.captured, true, 'the layer does not capture the finger');
  assert.equal(ink.strokeCount(), 0); assert.equal(changes.length, 0);
  // two fingers (a pinch), one after the other
  svg.fire('pointerdown', { pointerType: 'touch', pointerId: 5 }); svg.fire('pointerdown', { pointerType: 'touch', pointerId: 6, clientX: 300 }); svg.fire('pointermove', { pointerType: 'touch', pointerId: 6, clientX: 400 });
  assert.equal(ink.strokeCount(), 0);
});

test('a finger touching while the mouse is drawing neither ends nor spoils that stroke', () => {
  const { ink, svg, changes } = setup(); ink.setActive(true);
  svg.fire('pointerdown', { pointerType: 'mouse', pointerId: 1 });
  svg.fire('pointerdown', { pointerType: 'touch', pointerId: 7 }); svg.fire('pointerup', { pointerType: 'touch', pointerId: 7 });
  svg.fire('pointermove', { pointerType: 'mouse', pointerId: 1, clientX: 200, clientY: 200 }); svg.fire('pointerup', { pointerType: 'mouse', pointerId: 1 });
  assert.equal(ink.strokeCount(), 1);
  const kept = ink.pages().get(1);
  assert.equal(kept.length, 1, 'one stroke');
  assert.equal(kept[0].points.length, 2, 'with the point it began at and the one the mouse moved to after the finger');
  assert.deepEqual(kept[0].points[1], [200, 600], 'the end of the line is where the mouse went (page coordinates of the fake page)');
  assert.equal(changes.length, 1, 'committed once, by the mouse\'s lift');
});

test('the eraser is the mouse\'s too: a finger does not erase, the mouse does', () => {
  const { ink, svg, ui } = setup(); ink.setActive(true);
  stroke(svg, 'mouse'); assert.equal(ink.strokeCount(), 1);
  const eraser = { dataset: { inkTool: 'eraser' } };
  ui.bar.fire('click', { target: { closest: () => eraser } }); assert.equal(ink.state().tool, 'eraser');
  svg.fire('pointerdown', { pointerType: 'touch', clientX: 100, clientY: 100 }); svg.fire('pointerup', { pointerType: 'touch', clientX: 100, clientY: 100 });
  assert.equal(ink.strokeCount(), 1, 'a finger on the line takes nothing away');
  svg.fire('pointerdown', { pointerType: 'mouse', clientX: 100, clientY: 100 }); svg.fire('pointerup', { pointerType: 'mouse', clientX: 100, clientY: 100 });
  assert.equal(ink.strokeCount(), 0, 'the mouse does');
});

test('a tap of a finger is an ordinary tap on the page: its click is not taken by the layer (so the page turns, the interface hides)', () => {
  const { ink, svg } = setup(); ink.setActive(true);
  svg.fire('pointerdown', { pointerType: 'touch' }); svg.fire('pointerup', { pointerType: 'touch' });
  assert.deepEqual(svg.fire('click', { pointerType: 'touch' }), [], 'nothing taken: the click goes on to the viewer');
});

test('a click that has no pointer type of its own counts as that of the press before it', () => {
  const { ink, svg } = setup(); ink.setActive(true);
  svg.fire('pointerdown', { pointerType: 'touch' }); svg.fire('pointerup', { pointerType: 'touch' });
  assert.deepEqual(svg.fire('click', { pointerType: undefined }), [], 'a finger');
  svg.fire('pointerdown', { pointerType: 'mouse' }); svg.fire('pointerup', { pointerType: 'mouse' });
  assert.deepEqual(svg.fire('click', { pointerType: undefined }), ['preventDefault', 'stopPropagation'], 'the mouse');
});

test('a finger tapping a link under the layer follows the link, as it does without the pen (and the tap goes no further)', () => {
  const { ink, svg, clicked } = setup({ linkAt: true }); ink.setActive(true);
  svg.fire('pointerdown', { pointerType: 'touch' }); svg.fire('pointerup', { pointerType: 'touch' });
  const calls = svg.fire('click', { pointerType: 'touch' });
  assert.deepEqual(clicked, ['link']); assert.deepEqual(calls, ['preventDefault', 'stopPropagation']);
  const mouse = setup({ linkAt: true }); mouse.ink.setActive(true);
  mouse.svg.fire('pointerdown', { pointerType: 'mouse' }); mouse.svg.fire('pointerup', { pointerType: 'mouse' }); mouse.svg.fire('click', { pointerType: 'mouse' });
  assert.deepEqual(mouse.clicked, [], 'a mouse click with the pen on does not follow the link (the pen draws)');
});

test('with the pen off the layer takes nothing from anybody', () => {
  const { ink, svg } = setup(); assert.equal(ink.isActive(), false);
  for (const type of ['mouse', 'pen', 'touch']) { assert.deepEqual(stroke(svg, type).down, [], type); assert.deepEqual(svg.fire('click', { pointerType: type }), [], type + ' click'); }
  assert.equal(ink.strokeCount(), 0);
});
