// Run with: node --test
// The colour tokens of the style sheets (1.9.14, Settings > Customization): every themeable colour of style.css and pdf-continuous.css is var(--t-<kind><anchor><surface>-<its colour today>), defined once at the end of
// style.css with that colour, and listed with the way it follows the chosen colours in theme-tokens.js. With no colour chosen nothing is written over them: the look of the application is what it always was.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { TOKENS, TOKEN_TABLE_VERSION } from '../src/renderer/theme-tokens.js';
import * as theme from '../src/renderer/theme.js';
const require = createRequire(import.meta.url);
const store = require('../src/main/theme.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const css = read('../src/renderer/style.css'), continuous = read('../src/renderer/pdf-continuous.css');
const block = /:root\{(--t-[^}]*)\}/.exec(css)[1];
const defined = new Map(block.split(';').filter(Boolean).map(part => [part.slice(0, part.indexOf(':')), part.slice(part.indexOf(':') + 1)]));
const used = text => [...text.matchAll(/var\((--t-[a-z0-9]+-[0-9a-f]{6,8})\)/g)].map(match => match[1]);
// The colours that are NOT tokens: paper (the white of a PDF or comic page), search hits, the colours of annotations and of the pen, the placeholders of covers, the black of shadows and frames, the colours that stand alone
// on the picture of a cover, the few that a later rule hides (the cream reading theme of long ago), and the seven the style sheet is made of (:root, line 1). A colour that is not in this list must be a token.
const LITERALS = ["#fff","#000","#00000040","#0002","#0003","#0004","#0005","#0006","#0007","#0008","#0009","#000a","#05070966","#050709b8","#050709ef","#080b0f","#080c1059","#080c10cf","#10151b","#111820c9","#12181fbb","#12181fcc","#151a2099","#151a20dd","#171e26","#1a232b","#1a263b","#1b2c28","#1c2229","#1f3d5ce6","#1f4a35e6","#233a3a","#282720","#293a32","#293a42","#2a3541","#2a9d9d","#2a9d9d33","#2b1a16","#2b3550","#2b3838","#2c3a2a","#312a46","#314d6a","#39283a","#3c3a32","#49655b","#4d80ff22","#4d80ff66","#512c32df","#56626b","#5a5142","#648177","#665264","#686b52","#696558","#6a5067","#6d0b45","#6e6a5e","#736e61","#777","#797566","#7a6a00","#7d786a","#81453b","#8fa39a","#94a1ad","#a9a59c","#aeeadb","#b6f0cc","#b9c9ff","#b9e5c9","#bcb6a8","#bcdcff","#bfe8f0","#c3e8a9","#c71585","#cfcac0","#d0c8b8","#d79663","#d7cfbf","#d8433d","#d8433d22","#d8d1c2","#e0a800","#e0d9ca","#e3d4a355","#e4ddce","#e4e8ea","#eee","#ef6b66","#f1b6a8","#f1b6a800","#f1b6a8cc","#f1ecdf","#f1efe8","#f1f3f1","#f5f2e8","#f8f6f0","#ffc1b2","#ffd35a2e","#ffd35a99","#ffe45c","#fff27a","#ffffff26","#ffffff33","#ffffff44","#ffffff66"];

test('the table: one token for each colour kind, with the colour it has today in its name; the table and the :root block of style.css say the same, in the same order', () => {
  assert.equal(TOKEN_TABLE_VERSION, 1);
  const inSheet = TOKENS.filter(item => !item.js);
  assert.ok(inSheet.length >= 220 && inSheet.length <= 260, 'tokens: ' + inSheet.length);
  assert.deepEqual([...defined.keys()], inSheet.map(item => item.name), 'the same names in the same order');
  for (const item of inSheet) assert.equal(defined.get(item.name), item.hex, item.name);
  assert.equal(new Set(TOKENS.map(item => item.name)).size, TOKENS.length, 'names are unique'); assert.equal(new Set(TOKENS.map(item => item.key)).size, TOKENS.length, 'keys are unique');
  for (const item of TOKENS) { assert.match(item.name, /^--t-[a-z][a-z0-9]{0,23}-[0-9a-f]{6}([0-9a-f]{2})?$/, item.name); assert.ok(item.name.endsWith('-' + item.hex.slice(1)), 'the name ends with the colour it has today: ' + item.name); assert.match(item.hex, /^#[0-9a-f]{6}([0-9a-f]{2})?$/); }
  assert.deepEqual(TOKENS.filter(item => item.js).map(item => item.paper).sort(), ['link', 'page'], 'the page and the link of a text book, painted by reader.js, are the two colours that are not in the style sheet');
});

test('every var(--t-...) of the style sheets is defined, every token that is defined is used, and the style sheets define no colour twice', () => {
  const uses = new Set([...used(css.replace(/:root\{--t-[^}]*\}/, '')), ...used(continuous)]);
  for (const name of uses) assert.ok(defined.has(name), name + ' is defined');
  for (const name of defined.keys()) assert.ok(uses.has(name), name + ' is used');
  assert.equal(css.match(/:root\{--t-/g).length, 1, 'one block of tokens');
  assert.ok(!/--t-[a-z0-9]+-[0-9a-f]{6,8}\s*:/.test(continuous), 'the second style sheet defines none');
});

test('what is left as a colour in the style sheets is on the list of colours that do not follow Settings > Customization; a new colour must be a token (or be put on the list on purpose)', () => {
  const found = new Set();
  const stripped = (css + '\n' + continuous).replace(/\/\*[\s\S]*?\*\//g, '').replace(/:root\{--t-[^}]*\}/g, '').replace(/url\((?:[^()"']|"[^"]*"|'[^']*')*\)/g, 'url()').replace(/var\((?:[^()]|\([^()]*\))*\)/g, 'var()');
  for (const match of stripped.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) found.add(match[0].toLowerCase());
  const unknown = [...found].filter(item => !LITERALS.includes(item));
  const stale = LITERALS.filter(item => !found.has(item));
  assert.deepEqual(stale, [], 'colours on the list that are not a literal any more (a token now: take them off the list, so that a literal put back is noticed): ' + stale.join(' '));
  assert.deepEqual(unknown, [], 'colours that are not tokens: ' + unknown.join(' ') + '. Use a token of the :root block at the end of style.css, or add the colour to LITERALS if it must not follow the colours chosen in Settings > Customization.');
});

test('the seven colours the style sheet is made of, the roles of the tab, the roles the server knows: one list of colours today', () => {
  const root = /^:root\{([^}]*)\}/.exec(css)[1];
  for (const [name, role] of [['--bg', 'bg'], ['--side', 'side'], ['--panel', 'panel'], ['--line', 'line'], ['--text', 'text'], ['--muted', 'muted'], ['--mint', 'accent']]) assert.ok(root.includes(name + ':' + store.ROLES[role] + ';') || root.includes(name + ':' + store.ROLES[role] + '}'), name);
  assert.deepEqual(theme.ROLES.map(item => [item.id, item.def]), Object.entries(store.ROLES), 'theme.js and theme.cjs');
  assert.equal(new Set(theme.ROLES.map(item => item.id)).size, 12);
  for (const item of theme.ROLES) { assert.ok(theme.GROUPS.some(group => group.id === item.group), item.id); assert.ok(item.label && item.label.length < 28, item.label); assert.match(item.def, /^#[0-9a-f]{6}$/); }
});