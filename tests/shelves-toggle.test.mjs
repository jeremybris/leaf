// Shelves (Settings > Customization, 2.0.12): the covers on shelves, or as they looked before the shelves. Only the look of the covers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SHELVES_KEY, shelvesWanted, applyShelves, setShelves, shelvesOn } from '../src/renderer/shelves.js';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const css = read('../src/renderer/style.css'), html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js');

const storageOf = (saved = {}) => ({ data: { ...saved }, getItem(key) { return key in this.data ? this.data[key] : null; }, setItem(key, value) { this.data[key] = String(value); } });
const pageOf = () => { const names = new Set(); return { body: { classList: { toggle: (name, on) => (on ? names.add(name) : names.delete(name)), contains: name => names.has(name) } }, names }; };

test('the choice: shelves unless the box was cleared, kept by the window, and on the page at once', () => {
  assert.equal(shelvesWanted({ storage: storageOf() }), true, 'never chosen: shelves'); assert.equal(shelvesWanted({ storage: storageOf({ [SHELVES_KEY]: '0' }) }), false); assert.equal(shelvesWanted({ storage: storageOf({ [SHELVES_KEY]: '1' }) }), true);
  assert.equal(shelvesWanted({ storage: { getItem() { throw new Error('no storage'); } } }), true, 'a window with no storage: shelves');
  const doc = pageOf(), storage = storageOf();
  assert.equal(setShelves(false, { storage, doc }), false); assert.equal(storage.data[SHELVES_KEY], '0'); assert.equal(shelvesOn(doc), false);
  assert.equal(setShelves(true, { storage, doc }), true); assert.equal(storage.data[SHELVES_KEY], '1'); assert.equal(shelvesOn(doc), true); assert.ok(doc.names.has('shelves-on'), 'the class the style sheets read');
  assert.equal(applyShelves('yes', doc), false, 'only true is on'); assert.equal(shelvesOn(doc), false); assert.equal(shelvesOn(null), false);
  assert.doesNotThrow(() => setShelves(true, { storage: { setItem() { throw new Error('full'); } }, doc }), 'a choice that cannot be kept is still in effect'); assert.equal(shelvesOn(doc), true);
});

test('every rule of the shelves is inside body.shelves-on { }, and nothing else is: without the class the covers are as they were before the shelves', () => {
  const open = css.indexOf('body.shelves-on{'); assert.ok(open > 0); assert.equal(css.split('body.shelves-on{').length - 1, 1, 'one block');
  // the matching closing brace of the block
  let depth = 0, close = -1; for (let at = css.indexOf('{', open); at < css.length; at++) { if (css[at] === '{') depth++; else if (css[at] === '}') { depth--; if (depth === 0) { close = at; break; } } }
  assert.ok(close > open); const inside = css.slice(open, close + 1), outside = css.slice(0, open) + css.slice(close + 1);
  for (const piece of ['.shelf .book-card:not(.card-stub)::after{', '--title-room:24px', '--title-strip:26px', '.shelf .book-card .book-title{position:absolute', '.shelf .book-card>.book-tags{position:absolute', '.shelf:not(.home-row)::before,.shelf:not(.home-row)::after{', '.book-card .book-cover,.book-card .book-cover .cover-art,.collage-tile,.book-card.card-stub::before{border-radius:0}', '.shelf .book-card>.book-actions .book-edit-btn{position:absolute', '.shelf .book-card .favorite-btn,.shelf .book-card .read-badge{bottom:calc('])
    { assert.ok(inside.includes(piece), 'inside the block: ' + piece); assert.ok(!outside.includes(piece), 'and only there: ' + piece); }
  // what came with the other newer options stays outside the block: it is there with or without shelves
  for (const piece of ['.percent-badge{position:absolute;top:0;', '.book-card>.book-actions{top:0;left:0;right:0;aspect-ratio:.68;', '.favorite-btn:not(.is-favorite){opacity:0;', '.fan-0 .collage-tile{', '.round-download{', 'body.off-home .topbar{flex-wrap:nowrap}', '.reader-side{position:absolute;'])
    { assert.ok(outside.includes(piece), 'not a part of the shelves: ' + piece); assert.ok(!inside.includes(piece), piece); }
  // without the class: the cover has its rounded corners and its name under it, as before 2.0.9
  assert.match(outside, /\.book-cover\{[^}]*border-radius:7px/); assert.match(outside, /\.book-cover\{[^}]*margin-bottom:10px/); assert.ok(outside.includes('.book-title{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'));
});

test('wired: a check box named Shelves at the top of Settings > Customization, in step with the page from the start, in effect at once', () => {
  const panel = html.slice(html.indexOf('id="settings-panel-customization"'), html.indexOf('id="cz-groups"'));
  assert.ok(panel.includes('<label class="share-toggle"><input type="checkbox" id="shelves" checked><span>Shelves</span></label>'), 'the box, checked by default');
  assert.ok(panel.indexOf('id="shelves"') < panel.indexOf('Choose the colors of Leaf.'), 'above the colours'); assert.ok(panel.includes('Only the look of the covers changes'));
  assert.ok(src.includes("import { setShelves, shelvesOn, applyShelves, shelvesWanted } from './shelves.js';"));
  assert.ok(src.includes("applyShelves(shelvesWanted());$('shelves').checked=shelvesOn();$('shelves').onchange=event=>{setShelves(event.target.checked);render();};"), 'applied before the first cover is drawn; a change draws the cards again (their height is another)');
});
