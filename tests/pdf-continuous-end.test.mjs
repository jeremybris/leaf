// Run with: node --test
// The end of a scrolling PDF (an eGuide: pages of one width and different heights): when the very end of the document is on screen the position says so, also when the last page is shorter than the window
// and so never reaches the top of it (the page on top is then the one before). The real createContinuousViewer runs here against a small fake page; the real foliatePosition and the call that saves the position are checked beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js');

class Element {
  constructor(tag) { this.tagName = tag; this.style = {}; this.dataset = {}; this.children = []; this.parent = null; this.className = ''; this.classList = { add() {}, remove() {}, contains() { return false; } }; }
  get offsetTop() { if (!this.parent) return 0; let top = 0; for (const child of this.parent.children) { if (child === this) break; top += child.height(); } return top; }
  height() { return this.style.height ? parseFloat(this.style.height) : 0; }
  append(...nodes) { for (const node of nodes) { if (node && node.isFragment) { for (const child of node.children) { child.parent = this; this.children.push(child); } node.children = []; } else if (node) { node.parent = this; this.children.push(node); } } }
  prepend(...nodes) { for (const node of nodes) { node.parent = this; this.children.unshift(node); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  querySelectorAll() { return []; }
  getContext() { return { fillStyle: '', fillRect() {} }; }
  get firstElementChild() { return this.children[0]; }
  get totalHeight() { return this.children.reduce((sum, child) => sum + child.height(), 0); }
}
let frames = [];
globalThis.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
globalThis.cancelAnimationFrame = () => {};
globalThis.window = { devicePixelRatio: 1 };
globalThis.document = { createElement: tag => new Element(tag), createDocumentFragment: () => { const fragment = new Element('fragment'); fragment.isFragment = true; return fragment; } };
const flush = () => { for (let i = 0; i < 20 && frames.length; i++) { const run = frames; frames = []; run.forEach(fn => fn()); } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-cont-')), copy = path.join(dir, 'pdf-continuous.copy.mjs');
fs.writeFileSync(copy, read('../src/renderer/pdf-continuous.js').replace(/^import '\.\/pdf-continuous\.css';/m, ''));
const { createContinuousViewer } = await import(pathToFileURL(copy).href);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

function open({ heights, width = 1024, viewerWidth = 1000, viewerHeight = 800 }) {
  let scrollTop = 0, listener = null, container = null; const positions = [];
  const viewer = {
    clientWidth: viewerWidth, clientHeight: viewerHeight, scrollWidth: viewerWidth, scrollLeft: 0, classList: { add() {}, remove() {}, contains() { return false; } }, dataset: {},
    replaceChildren(node) { container = node; }, addEventListener(type, fn) { if (type === 'scroll') listener = fn; }, removeEventListener() {},
    get scrollHeight() { return container ? container.totalHeight : 0; }, get scrollTop() { return scrollTop; }, set scrollTop(value) { scrollTop = Math.max(0, Math.min(value, Math.max(0, this.scrollHeight - this.clientHeight))); }, scrollBy(dx, dy) { this.scrollTop = scrollTop + dy; },
  };
  const proxy = { getViewport: ({ scale }) => ({ width: width * scale, height: 0 }), render: () => ({ promise: Promise.resolve(), cancel() {} }), cleanup() {} };
  const api = createContinuousViewer({ viewer, doc: { numPages: heights.length, getPage: async () => proxy }, sizes: heights.map((h, i) => ({ n: i + 1, w: width, h })), getZoom: () => 100, isStale: () => false, onPosition: position => positions.push({ ...position }), buildLayer: () => {} });
  const scrollTo = y => { viewer.scrollTop = y; listener(); flush(); return api.position(); };
  return { api, scrollTo, positions, total: heights.length, viewer };
}

test('the very end of the document is on screen: atBottom, also when the last page is shorter than the window (the page on top is the one before)', () => {
  const short = open({ heights: [3000, 1200, 2500, 900, 768] });   // the last page is 750 px tall at this width, the window 800
  const top = short.scrollTo(0); assert.equal(top.page, 1); assert.equal(top.atBottom, false, 'the top of a long document');
  const bottom = short.scrollTo(1e9); assert.equal(bottom.page, 4, 'the page on top at the very bottom is not the last page'); assert.equal(bottom.atBottom, true, 'but the end is on screen');
  const tall = open({ heights: [3000, 1200, 2500, 900, 2400] }); const end = tall.scrollTo(1e9); assert.equal(end.page, 5); assert.equal(end.atBottom, true);
  const middle = tall.scrollTo(2000); assert.equal(middle.atBottom, false); short.api.destroy(); tall.api.destroy();
});

test('a change of atBottom alone is reported (the page and the place on it did not change)', () => {
  const doc = open({ heights: [3000, 1200, 2500, 900, 768] }); doc.scrollTo(1e9);
  const count = doc.positions.length; doc.viewer.scrollTop = doc.viewer.scrollHeight; doc.scrollTo(doc.viewer.scrollHeight - 810);   // a little up: the end is off the screen
  assert.ok(doc.positions.length > count && doc.positions.at(-1).atBottom === false); doc.api.destroy();
});

test('wired: the scrolling reader marks the last page as the page on top or the end of the document, and a MOBI/AZW3/FB2 position is the book-wide fraction of the view, the last page by the paginator or (fixed layout) by the last section', () => {
  assert.ok(reader.includes('atEnd:position.page===pdfDoc.numPages||position.atBottom===true});'));
  const start = reader.indexOf('function foliatePosition(box,location){'), end = reader.indexOf('\n', start); const foliatePosition = new Function(reader.slice(start, end) + '\nreturn foliatePosition;')();
  const view = { lastLocation: { cfi: 'epubcfi(/6/14)' }, renderer: { atEnd: false } };
  assert.deepEqual(foliatePosition(view, { fraction: 0.375, section: { current: 7, total: 20 } }), { progress: 0.375, scrubPage: 376, locator: 'epubcfi(/6/14)', atEnd: false }, 'the fraction foliate gives is the whole book\'s');
  assert.equal(foliatePosition({ ...view, renderer: { atEnd: true } }, { fraction: 1, section: { current: 19, total: 20 } }).atEnd, true); assert.equal(foliatePosition({ ...view, renderer: { atEnd: true } }, { fraction: 1 }).progress, 0.999, 'never past the last page');
  assert.equal(foliatePosition({ ...view, renderer: { atEnd: false } }, { fraction: 0.99, section: { current: 19, total: 20 } }).atEnd, false, 'the paginator\'s word counts even in the last section');
  assert.equal(foliatePosition({ lastLocation: {}, renderer: {} }, { fraction: 0.99, section: { current: 19, total: 20 } }).atEnd, true, 'a fixed layout has no atEnd: the last section is the last page');
  assert.equal(foliatePosition({ lastLocation: {}, renderer: {} }, { fraction: 0.5, section: { current: 9, total: 20 } }).atEnd, false); assert.equal(foliatePosition({ lastLocation: {}, renderer: {} }, { fraction: 0.5 }).atEnd, false, 'no sections told: not the last page');
  assert.equal(foliatePosition(view, {}).progress, 0, 'a book with no fraction (FB2 has none) is at the start'); assert.equal(foliatePosition(view, { fraction: 'x' }).progress, 0);
});
