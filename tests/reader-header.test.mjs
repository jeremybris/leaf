// Run with: node --test
// The reader's top bar: where the line about the book sits, and how the title, chapter and section lines are dressed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
const header = html.slice(html.indexOf('<header class="reader-bar"'), html.indexOf('</header>', html.indexOf('<header class="reader-bar"')));

test('the line about the book is at the top right, after the layout selector and outside the heading block', () => {
  const heading = header.slice(header.indexOf('<div class="reader-heading"'), header.indexOf('<div class="reader-search"'));
  assert.ok(!heading.includes('reader-subtitle'), 'the subtitle must no longer sit under the title');
  const layout = header.indexOf('id="reader-layout"'), subtitle = header.indexOf('id="reader-subtitle"'), right = header.indexOf('class="reader-right"');
  assert.ok(right > 0 && layout > right, 'the layout selector is inside the right-hand block');
  assert.ok(subtitle > header.indexOf('id="reader-close"'), 'the subtitle comes after the whole row of controls, so it sits under the layout selector');
  assert.equal(header.split('id="reader-subtitle"').length - 1, 1);
  assert.equal(header.split('id="reader-title"').length - 1, 1);
});

test('the title is underlined', () => {
  assert.match(css, /\.reader-title\{[^}]*text-decoration:underline/);
});

test('the chapter line begins with "- "', () => {
  assert.match(css, /\.reader-chapter::before\{content:'- ' \/ ''\}/);   // the empty alternative text keeps it out of a screen reader's speech
});

test('the section line begins with four spaces and the bent arrow', () => {
  const rule = css.match(/\.reader-section::before\{content:([^}]*)\}/);
  assert.ok(rule, 'a ::before rule for the section line');
  assert.ok(rule[1].startsWith("'\\00a0\\00a0\\00a0\\00a0' url("), 'four (non-breaking) spaces, then the arrow image');
  assert.match(rule[1], /data:image\/svg\+xml/);
  assert.match(rule[1], /L1022 609/, 'the arrowhead point of the supplied icon');
  assert.ok(rule[1].trim().endsWith("/ ''"), 'decoration: empty alternative text');
});

test('the home button is alone at the top middle: the pen no longer sits beside it', () => {
  const center = header.slice(header.indexOf('<div class="reader-center"'), header.indexOf('<div class="reader-right"'));
  assert.ok(center.includes('id="reader-return-toc"'), 'the home button is in the centre group');
  assert.ok(!center.includes('reader-pen'), 'the pen has moved out of the centre group');
  assert.equal((center.match(/<button/g) || []).length, 1, 'the home button is all that is in it');
  assert.match(css, /\.reader-center\{position:absolute;left:50%;transform:translateX\(-50%\)/, 'the group is centred on the middle of the window');
});

test('the pen is the first of the controls, directly before the contents (three lines) button', () => {
  const controls = header.slice(header.indexOf('<div class="reader-controls"'));
  const order = [...controls.matchAll(/id="(reader-[a-z0-9-]+)"/g)].map(match => match[1]).filter(id => ['reader-pen', 'reader-annotations-toggle', 'reader-toc-toggle', 'reader-layout', 'reader-fullscreen', 'reader-fullscreen-2', 'reader-close'].includes(id));
  assert.deepEqual(order, ['reader-pen', 'reader-annotations-toggle', 'reader-toc-toggle', 'reader-layout', 'reader-fullscreen', 'reader-fullscreen-2', 'reader-close'], 'the pen (a PDF or a picture), then the marker of annotations (a text book), then the contents button');
  const penEnd = controls.indexOf('</button>', controls.indexOf('id="reader-pen"')) + '</button>'.length;
  assert.ok(controls.slice(penEnd).startsWith('<button class="reader-button reader-annotations-toggle" id="reader-annotations-toggle"'), 'the marker directly after the pen (only one of the two shows for a book)');
  assert.equal(header.split('id="reader-pen"').length - 1, 1);
});

test('a second fullscreen button sits between Fullscreen and close: the same button with a "2" over its bottom edge', () => {
  const one = header.match(/<button class="([^"]*)" id="reader-fullscreen"[^>]*>([^<]*)<\/button>/), two = header.match(/<button class="([^"]*)" id="reader-fullscreen-2"[^>]*>([^<]*)<span class="reader-two"[^>]*>([^<]*)<\/span><\/button>/);
  assert.ok(one && two, 'both buttons are there');
  assert.ok(header.indexOf('id="reader-fullscreen"') < header.indexOf('id="reader-fullscreen-2"') && header.indexOf('id="reader-fullscreen-2"') < header.indexOf('id="reader-close"'), 'between Fullscreen and close');
  assert.ok(two[1].split(' ').includes('reader-button') && one[1].split(' ').includes('reader-button'), 'the same button class, so the same look');
  assert.equal(two[2], one[2], 'the same symbol');
  assert.equal(two[3], '2');
  assert.match(header, /id="reader-fullscreen-2"[^>]*aria-label="Fullscreen across 2 monitors"/);
  assert.match(css, /\.reader-fullscreen-2\{position:relative\}/);
  const badge = css.match(/\.reader-two\{([^}]*)\}/);
  assert.ok(badge && /position:absolute/.test(badge[1]) && /left:50%/.test(badge[1]) && /transform:translateX\(-50%\)/.test(badge[1]), 'the 2 is centred on the button');
  const hang = badge && badge[1].match(/bottom:-(\d+)px/);
  assert.ok(hang && +hang[1] >= 1 && +hang[1] <= 10, 'and lies over the bottom edge, hanging a few pixels below it (not far away)');
  assert.ok(!/(^|;)\s*top:/.test(badge[1]), 'pinned by its bottom only, so it is not stretched');
  assert.ok(!/overflow:\s*(hidden|clip)/.test((css.match(/\.reader-controls \.reader-button\{[^}]*\}/g) || []).join('')), 'nothing clips the buttons in the row, so the 2 is never cut off');
  assert.match(header, /id="reader-fullscreen"[^>]*aria-label="Fullscreen on this monitor"/, 'the Fullscreen button has a name of its own, not just its symbol');
  assert.ok(!/\.reader-fullscreen-2\{[^}]*(padding|width|height|background|border)/.test(css), 'no rule makes the button itself look different from Fullscreen');
});