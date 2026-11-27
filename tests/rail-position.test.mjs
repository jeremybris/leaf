// Run with: node --test
// All Books: the letter rail lights the letter of the section at the top of the window; the book total keeps clear of the rail.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');

// The real updateAlphabetPosition against a fake rail and sections.
function harness({ tops, scrollY = 0, atEnd = false, railTop = 130 }) {
  const start = src.indexOf('function updateAlphabetPosition(){'), end = src.indexOf('function placeAlphabetRail(){'); assert.ok(start > 0 && end > start);
  const sections = Object.entries(tops).map(([letter, top]) => ({ id: 'book-letter-' + letter, getBoundingClientRect: () => ({ top }) }));
  const button = letter => { const classes = new Set(), attrs = {}; return { textContent: letter, offsetTop: 0, offsetHeight: 20, classList: { toggle: (name, on) => { on ? classes.add(name) : classes.delete(name); }, has: name => classes.has(name) }, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: k => { delete attrs[k]; }, attrs }; };
  const rail = { hidden: false, scrollTop: 0, clientHeight: 400, children: Object.keys(tops).map(button) };
  const elements = { 'alphabet-scroll': rail, 'all-books-browser': { hidden: false }, 'all-books-letter-content': { querySelectorAll: () => sections } };
  const run = new Function('$', 'railStick', 'window', 'document', src.slice(start, end) + '\nreturn updateAlphabetPosition;')(
    id => elements[id], { top: railTop }, { innerHeight: 800, scrollY }, { documentElement: { scrollHeight: atEnd ? 800 + scrollY : 99999 } });
  run(); return rail.children.filter(b => b.classList.has('is-current')).map(b => b.textContent);
}

test('the letter whose section is at the top of the window is lit, and only that one', () => {
  assert.deepEqual(harness({ tops: { A: 300, B: 900, C: 1500 } }), ['A'], 'at the top, before any section reaches the header: the first');
  assert.deepEqual(harness({ tops: { A: -900, B: 100, C: 700 } }), ['B'], 'B has passed under the header, C has not');
  assert.deepEqual(harness({ tops: { A: -2000, B: -1000, C: 140 } }), ['C'], 'a section just under the header counts');
  assert.deepEqual(harness({ tops: { A: -2000, B: -1000, C: 400 } }), ['B']);
});

test('at the very end of the list the last letter is lit, even if its section is short', () => {
  assert.deepEqual(harness({ tops: { A: -2000, B: -300, C: 500 }, scrollY: 5000, atEnd: true }), ['C']);
});

test('the lit letter is marked for screen readers, and a hidden rail is left alone', () => {
  assert.match(src, /button\.setAttribute\('aria-current','location'\);else button\.removeAttribute\('aria-current'\)/);
  assert.match(src, /if\(!rail\|\|!browser\|\|browser\.hidden\|\|rail\.hidden\)return;\s*const sections/);
});

test('wired: updated after every fit and on every scroll; styled; the total is moved clear of the rail', () => {
  assert.ok(src.includes('placeAlphabetRail();updateAlphabetPosition();\n}') || src.includes('placeAlphabetRail();updateAlphabetPosition();\r\n}'));
  assert.ok(src.includes("window.addEventListener('scroll',()=>requestAnimationFrame(()=>{placeAlphabetRail();updateAlphabetPosition();}),{passive:true});"));
  assert.match(css, /\.alphabet-letter\.is-current\{[^}]*color:var\(--mint\)/);
  assert.match(css, /\.section-block:has\(\.all-books-browser:not\(\[hidden\]\)\) \.shelf-heading-actions\{margin-right:64px\}/);
  assert.match(readme, /- Letter rail position\./);
});
