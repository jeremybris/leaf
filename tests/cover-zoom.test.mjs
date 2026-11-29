// Run with: node --test
// The size of the book covers: the slider at the top of the library (left of the search). cover-zoom.js is tested as it is; the functions of src.js and the route of main.cjs are cut out of their text and run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as Z from '../src/renderer/cover-zoom.js';
import { firstShownIndex } from '../src/renderer/lazy-cards.js';
import { withColors } from './theme-css.mjs';

const require = createRequire(import.meta.url);
const uiSettings = require('../src/main/ui-settings.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), css = withColors(read('../src/renderer/style.css')), html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ruleOf = selector => new RegExp('(?:^|[}\\n])' + escapeRegExp(selector) + '\\{([^}]*)\\}').exec(css)?.[1] ?? null;
const allRulesOf = selector => [...css.matchAll(new RegExp('(?:^|[}\\n])' + escapeRegExp(selector) + '\\{([^}]*)\\}', 'g'))].map(match => match[1]).join(';');

// ---------------------------------------------------------------------------------------------------- cover-zoom.js
test('the scale: 0 to 100 in steps of 5, the middle (50) is the size of before the slider; every place has its size', () => {
  assert.deepEqual([Z.COVER_ZOOM_MIN, Z.COVER_ZOOM_MAX, Z.COVER_ZOOM_STEP, Z.COVER_ZOOM_DEFAULT], [0, 100, 5, 50]);
  const scales = [0.55, 0.584, 0.62, 0.658, 0.699, 0.742, 0.787, 0.836, 0.887, 0.942, 1, 1.072, 1.149, 1.231, 1.32, 1.414, 1.516, 1.625, 1.741, 1.866, 2];
  assert.deepEqual(Array.from({ length: 21 }, (_, i) => Z.coverScale(i * 5)), scales, 'each half grows by the same factor from one step to the next (0.55 -> 1 and 1 -> 2)');
  assert.equal(Z.coverScale(Z.COVER_ZOOM_DEFAULT), 1, 'exactly 1: the covers have the size they always had');
  assert.deepEqual(Array.from({ length: 21 }, (_, i) => Z.coverZoomText(i * 5)), ['55%', '58%', '62%', '66%', '70%', '74%', '79%', '84%', '89%', '94%', '100%', '107%', '115%', '123%', '132%', '141%', '152%', '163%', '174%', '187%', '200%'], 'in percent of the size of before, rounded');
  assert.ok(Math.abs(scales[15] - Math.SQRT2) < 0.001 && Math.abs(scales[5] - Math.sqrt(0.55)) < 0.001, 'the middle of each half is the geometric mean of its ends');
  for (const scale of scales) assert.equal(scale, Math.round(scale * 1000) / 1000, 'rounded to thousandths');
});
test('a place that was saved: a number or a text holding one, rounded to a step and kept inside the scale; anything else was never saved', () => {
  for (const [given, expected] of [[0, 0], [50, 50], [100, 100], [65, 65], [62, 60], [63, 65], [62.4, 60], [-10, 0], [130, 100], ['65', 65], [' 65 ', 65], ['62.6', 65], ['-5', 0], ['1e1', null], ['', null], ['  ', null], ['abc', null], ['6 5', null], [null, null], [undefined, null], [NaN, null], [Infinity, null], [-Infinity, null], [true, null], [false, null], [[], null], [[65], null], [{}, null], [{ value: 65 }, null], [() => 65, null]]) assert.equal(Z.parseCoverZoom(given), expected, JSON.stringify(given) + ' ' + typeof given);
  for (const bad of [null, undefined, 'x', NaN, {}, [], true]) assert.equal(Z.normalizeCoverZoom(bad), 50, 'the default for ' + String(bad)); assert.equal(Z.normalizeCoverZoom('85'), 85); assert.equal(Z.normalizeCoverZoom(1000), 100); assert.equal(Z.normalizeCoverZoom(0), 0, 'the left end is a place, not "nothing"');
  assert.equal(Z.coverScale('x'), 1, 'an unknown place is the normal size'); assert.equal(Z.coverScale(undefined), 1); assert.equal(Z.coverZoomText('x'), '100%');
});
test('on a phone the covers stand in columns: two at the normal size, three when smaller (up to 30), one when larger (from 75); the places in between follow the rounding of 2 / scale', () => {
  assert.deepEqual(Array.from({ length: 21 }, (_, i) => Z.coverColumnsOnPhones(i * 5)), [3, 3, 3, 3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1]);
  for (const bad of ['x', undefined, null]) assert.equal(Z.coverColumnsOnPhones(bad), 2, 'an unknown place is the normal size');
});
test('a place with the time it was chosen: read from the text the window keeps or from an object; a bad time is 0; anything that is not a place is nothing', () => {
  assert.deepEqual(Z.parseCoverZoomRecord('{"value":65,"at":1700}'), { value: 65, at: 1700 }); assert.deepEqual(Z.parseCoverZoomRecord({ value: '62', at: '1700' }), { value: 60, at: 1700 }, 'rounded to a step; a time in a text');
  for (const at of [undefined, null, 'x', -5, 0, NaN, Infinity, [], {}]) assert.deepEqual(Z.parseCoverZoomRecord({ value: 40, at }), { value: 40, at: 0 }, 'a time that is no time: ' + String(at)); assert.deepEqual(Z.parseCoverZoomRecord({ value: 40 }), { value: 40, at: 0 });
  for (const bad of [null, undefined, '', '{', 'abc', '65', '[]', '5', 'null', '{"value":"x"}', '{"at":5}', [], [65], 7, true, { value: null }, { value: NaN }, { at: 5 }, Object.assign([], { value: 65, at: 5 })]) assert.equal(Z.parseCoverZoomRecord(bad), null, JSON.stringify(bad));
});
test('which place is taken when the window has one and the app has one: the one chosen last, the app\'s on a tie; and what has to be done about it', () => {
  const place = (value, at) => ({ value, at });
  assert.equal(Z.chooseCoverZoom(null, null), null, 'nothing anywhere');
  assert.deepEqual(Z.chooseCoverZoom(place(30, 5), null), { value: 30, at: 5, tell: true, keep: false }, 'only the window has one: the app is told');
  assert.deepEqual(Z.chooseCoverZoom(null, place(80, 5)), { value: 80, at: 5, tell: false, keep: true }, 'only the app has one: the window keeps it');
  assert.deepEqual(Z.chooseCoverZoom(place(30, 9), place(80, 5)), { value: 30, at: 9, tell: true, keep: false }, 'the window is newer (the app missed the last move): the app is told');
  assert.deepEqual(Z.chooseCoverZoom(place(30, 5), place(80, 9)), { value: 80, at: 9, tell: false, keep: true }, 'the app is newer (the window did not write its last move): the window keeps it');
  assert.deepEqual(Z.chooseCoverZoom(place(30, 5), place(80, 5)), { value: 80, at: 5, tell: false, keep: true }, 'at the same time the app\'s place is the place');
  assert.deepEqual(Z.chooseCoverZoom(place(80, 5), place(80, 5)), { value: 80, at: 5, tell: false, keep: false }, 'the same: nothing to do');
  assert.deepEqual(Z.chooseCoverZoom(place(80, 5), place(80, 3)), { value: 80, at: 5, tell: true, keep: false }, 'the same place a moment earlier in the app: the window is newer, the app gets the time');
  assert.deepEqual(Z.chooseCoverZoom(place(30, 0), place(80, 0)), { value: 80, at: 0, tell: false, keep: true }, 'neither knows a time: the app\'s place');
  assert.deepEqual(Z.chooseCoverZoom(place(30, 7), place(80, 0)), { value: 30, at: 7, tell: true, keep: false }, 'a file without a time is older than a window that has one');
  const mine = place(30, 9); Z.chooseCoverZoom(mine, place(80, 5)); assert.deepEqual(mine, { value: 30, at: 9 }, 'what was given is not changed');
});

// ---------------------------------------------------------------------------------------------------- the page: markup
test('the control is in the top bar, directly left of the search: a slider from 0 to 100 in steps of 5 at the middle, and a grid of nine squares that brings back the normal size', () => {
  const bar = /<div class="top-actions">(.*?)<button id="scan-btn"/s.exec(html)?.[1] ?? ''; assert.ok(bar, 'the top actions');
  assert.ok(bar.startsWith('<div class="cover-zoom" id="cover-zoom">'), 'the control is the first thing in the actions, and the search is the next'); assert.ok(bar.indexOf('<div class="cover-zoom"') < bar.indexOf('<input id="search"'));
  assert.ok(/<\/button><\/div><input id="search" type="search"/.test(bar), 'directly left of the search: nothing between them');
  const range = /<input id="cover-zoom-range"[^>]*>/.exec(bar)?.[0] ?? ''; for (const part of ['type="range"', 'min="0"', 'max="100"', 'step="5"', 'value="50"', 'aria-label="Cover Size"', 'class="cover-zoom-range"']) assert.ok(range.includes(part), part);
  const button = /<button id="cover-zoom-reset"[^>]*>(.*?)<\/button>/s.exec(bar); assert.ok(button, 'the squares are a button'); for (const part of ['type="button"', 'class="cover-zoom-icon"', 'aria-label="Normal Cover Size"', 'title="Normal Cover Size"']) assert.ok(button[0].includes(part), part);
  assert.equal((button[1].match(/<rect /g) || []).length, 9, 'nine squares'); assert.ok(button[1].includes('aria-hidden="true"') && button[1].includes('viewBox="0 0 26 26"'));
  const rects = [...button[1].matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" rx="([\d.]+)"\/>/g)].map(match => match.slice(1).map(Number)); assert.equal(rects.length, 9, 'each square is drawn the same way');
  assert.deepEqual([...new Set(rects.map(r => r[0]))].sort((a, b) => a - b), [0, 9.25, 18.5], 'three columns'); assert.deepEqual([...new Set(rects.map(r => r[1]))].sort((a, b) => a - b), [0, 9.25, 18.5], 'three rows');
  for (const r of rects) { assert.deepEqual(r.slice(2), [7.5, 7.5, 1.8], 'squares of 7.5 with the corners of the picture (rounded a little, not circles)'); assert.ok(r[0] + r[2] <= 26 && r[1] + r[3] <= 26, 'inside the drawing'); }
});

// ---------------------------------------------------------------------------------------------------- the stylesheet
const lengthOf = (expression, scale) => {   // the lengths of the stylesheet that this test reads: var(--cover-scale,1), calc(Npx * x) and clamp(Apx,Bpx,Cpx)
  let text = String(expression).replace(/var\(--cover-scale,1\)/g, String(scale)).replace(/calc\((\d+(?:\.\d+)?)px \* ([\d.]+)\)/g, (_, a, b) => Number(a) * Number(b) + 'px');
  const clamp = /^clamp\(([\d.]+)px,([\d.]+)px,([\d.]+)px\)$/.exec(text); if (clamp) return Math.min(Number(clamp[3]), Math.max(Number(clamp[1]), Number(clamp[2])));
  const plain = /^(-?[\d.]+)px$/.exec(text); return plain ? Number(plain[1]) : NaN;
};
test('the grids of covers take their column width from the scale and are the old ones when the scale is 1 (145, 130 and 155 px, two columns on a phone); a column is never wider than the grid', () => {
  for (const selector of ['.shelf', '.folder-shelf-books', '.folder-books-grid', '.alphabet-book-grid']) { const rule = ruleOf(selector); assert.ok(rule, selector); assert.ok(rule.includes('grid-template-columns:repeat(auto-fill,minmax(min(100%,calc(145px * var(--cover-scale,1))),1fr))'), selector + ': 145 px at the normal size, never more than the room there is (a phone at 200%)'); }
  assert.ok(/@media\(max-width:1050px\)\{[^@]*\.shelf\{grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,calc\(130px \* var\(--cover-scale,1\)\)\),1fr\)\);gap:17px\}/.test(css), 'the smaller windows: 130 px');
  assert.ok(/@media\(max-width:560px\)\{[^@]*\.shelf\{grid-template-columns:repeat\(var\(--cover-cols-phone,2\),minmax\(0,1fr\)\);gap:16px\}/.test(css), 'a phone: the number of columns is the slider\'s, two when it was never moved');
  const home = ruleOf('.shelf.home-row .book-card'); assert.ok(home.includes('flex:0 0 calc(155px * var(--cover-scale,1));width:calc(155px * var(--cover-scale,1))'), 'the rows of Home');
  for (const [text, base] of [['calc(145px * var(--cover-scale,1))', 145], ['calc(130px * var(--cover-scale,1))', 130], ['calc(155px * var(--cover-scale,1))', 155]]) { assert.equal(lengthOf(text, 1), base, 'the normal size'); assert.equal(lengthOf(text, Z.coverScale(Z.COVER_ZOOM_DEFAULT)), base); assert.ok(lengthOf(text, Z.coverScale(100)) > base && lengthOf(text, Z.coverScale(0)) < base); }
  assert.ok(!/minmax\(1[34]5px,1fr\)|minmax\(130px,1fr\)|flex:0 0 155px|minmax\(calc\(1[34]5px/.test(css), 'no grid of covers keeps a size of its own');
  assert.ok(!ruleOf('.shelf.home-row').includes('min-height') && ruleOf('.shelf.home-row:has(.book-card.book-menu-open)').includes('min-height:293px') && !/\.shelf\.home-row:has\(\.book-card\)\{min-height/.test(css), 'a Home row is as low as its covers (1.9.36: no empty band under small covers); while a cover\'s menu is open the row is not lower than it was at the normal size (293.65 px: the menu is 250 px tall and hangs below the top of the card; a lower row would cut it off)');
});
test('only the sizes of the covers follow the scale: no text, no zoom of the page, nothing that makes a font larger', () => {
  assert.ok(!/font[^;{}]*--cover-scale|--cover-scale[^;{}]*font/.test(css), 'no font rule uses the scale');
  const uses = [...css.matchAll(/--cover-scale/g)].length; assert.ok(uses >= 10 && uses <= 14, 'the scale is read in the grids, the rows of Home and the three marks only: ' + uses);
  for (const [, body] of css.matchAll(/([^{}]*--cover-scale[^{}]*)\}/g)) assert.ok(/grid-template-columns|flex:0 0 calc|--badge/.test(body), 'a rule that reads the scale: ' + body.slice(0, 120));
  assert.ok(!/(^|[;{\s])zoom\s*:|transform\s*:[^;}]*--cover-scale/.test(css), 'the page is not zoomed and nothing is scaled with transform');
  assert.ok(!/\.book-title\{[^}]*font-size:[^;}]*calc|\.book-author\{[^}]*font-size:[^;}]*calc|\.tag\{[^}]*font-size:[^;}]*calc|\.cover-title[^{]*\{[^}]*font-size:[^;}]*calc/.test(css), 'the text above and on the covers keeps its size (2.0.10: the name of a book is placed on its cover with calc; its font is not scaled)');
});
test('the marks on the covers (heart, check mark, downloaded) keep their size and place at the normal size, and follow the covers when these are much smaller or larger so that three of them always fit', () => {
  const root = [...css.matchAll(/(?:^|[}\n]):root\{([^}]*)\}/g)].map(match => match[1]).join(';'); assert.ok(root.includes('--badge:'), 'the variables are on the page'); const variable = name => new RegExp('--' + name + ':(clamp\\([^;]*\\))(?:;|$)').exec(root)?.[1];
  const badge = variable('badge'), edge = variable('badge-edge'), gap = variable('badge-gap'); assert.ok(badge && edge && gap, 'three variables');
  assert.equal(badge, 'clamp(18px,calc(27px * var(--cover-scale,1)),32px)'); assert.equal(edge, 'clamp(4px,calc(7px * var(--cover-scale,1)),9px)'); assert.equal(gap, 'clamp(3px,calc(6px * var(--cover-scale,1)),8px)');
  assert.deepEqual([lengthOf(badge, 1), lengthOf(edge, 1), lengthOf(gap, 1)], [27, 7, 6], 'the old numbers at the normal size: 27 px marks, 7 px from the edge, 6 px between');
  for (let value = 0; value <= 100; value += 5) {
    const scale = Z.coverScale(value), size = lengthOf(badge, scale), margin = lengthOf(edge, scale), between = lengthOf(gap, scale);
    assert.ok(size >= 18 && size <= 32 && margin >= 4 && margin <= 9 && between >= 3 && between <= 8, value + ': ' + [size, margin, between]);
    for (const width of [130, 145]) { const cover = width * scale; assert.ok(3 * size + 2 * margin + 2 * between <= cover, 'three marks fit on a cover ' + cover.toFixed(1) + ' px wide (scale ' + scale + ')'); }
  }
  assert.ok(lengthOf(badge, Z.coverScale(0)) === 18 && lengthOf(badge, Z.coverScale(100)) === 32, 'smallest 18 px, largest 32 px'); assert.ok(lengthOf(edge, Z.coverScale(0)) === 4 && lengthOf(edge, Z.coverScale(100)) === 9);
  for (const [selector, parts] of [['.favorite-btn', ['right:var(--badge-edge,7px)', 'bottom:var(--badge-edge,7px)']], ['.read-badge', ['left:50%', 'transform:translateX(-50%)', 'bottom:var(--badge-edge,7px)']], ['.downloaded-badge', ['left:var(--badge-edge,7px)', 'bottom:calc(var(--badge-edge,7px) + min(29px,var(--badge,29px)) + 4px)']]]) { const rule = ruleOf(selector); for (const part of [...parts, 'width:var(--badge,27px)', 'height:var(--badge,27px)']) assert.ok(rule.includes(part), selector + ' ' + part); }
  assert.equal(27 + 7, 34, 'a mark at a corner reaches 34 px in from its edge at the normal size; the check mark in the middle keeps clear of both on the narrowest cover (three marks fit, as checked above)');
});
test('the slider: a thin grey line with a round light knob, and a grid of squares beside it; it does not take the look of the search box; it is smaller in smaller windows; it can be seen in high contrast', () => {
  const range = ruleOf('.top-actions input.cover-zoom-range'); assert.ok(range, 'a rule that is stronger than ".top-actions input" (the search box)');
  for (const part of ['-webkit-appearance:none', 'appearance:none', 'width:104px', 'height:26px', 'margin:0', 'background:transparent', 'border:0', 'border-radius:0', 'padding:0', 'cursor:pointer', 'flex:none']) assert.ok(range.includes(part), part);
  assert.ok(css.indexOf('.top-actions input.cover-zoom-range{') > css.indexOf('.top-actions input{'), 'it comes after the rule of the search box'); assert.ok(allRulesOf('.top-actions input.cover-zoom-range:focus').includes('box-shadow:none'), 'the ring of the search box is not drawn round the slider');
  const track = ruleOf('.cover-zoom-range::-webkit-slider-runnable-track'), thumb = ruleOf('.cover-zoom-range::-webkit-slider-thumb'); assert.ok(track.includes('height:3px') && track.includes('border-radius:3px') && /background:#6b706e/.test(track), 'the line'); for (const part of ['width:20px', 'height:20px', 'border:0', 'border-radius:50%', 'background:#d8dbd9', '-webkit-appearance:none', 'appearance:none', 'box-shadow:0 1px 4px #0009']) assert.ok(thumb.includes(part), 'the knob ' + part);
  assert.equal(Number(/margin-top:(-?[\d.]+)px/.exec(thumb)[1]), -(20 - 3) / 2, 'the knob sits on the middle of the line');
  const mozTrack = ruleOf('.cover-zoom-range::-moz-range-track'), mozThumb = ruleOf('.cover-zoom-range::-moz-range-thumb'); for (const part of ['height:3px', 'border:0', 'border-radius:3px', 'background:#6b706e']) assert.ok(mozTrack.includes(part), 'the line in the other engine ' + part); for (const part of ['width:20px', 'height:20px', 'border:0', 'border-radius:50%', 'background:#d8dbd9', 'box-shadow:0 1px 4px #0009']) assert.ok(mozThumb.includes(part), 'the knob in the other engine ' + part);
  assert.ok(ruleOf('.cover-zoom-range:hover::-webkit-slider-thumb').includes('background:#fff') && ruleOf('.cover-zoom-range:hover::-moz-range-thumb').includes('background:#fff'), 'the knob lights up');
  assert.ok(ruleOf('.cover-zoom-range:focus-visible::-webkit-slider-thumb').includes('0 0 0 3px #a9dfb9aa') && ruleOf('.cover-zoom-range:focus-visible::-moz-range-thumb').includes('0 0 0 3px #a9dfb9aa'), 'a ring on the knob for the keyboard'); assert.ok(ruleOf('.cover-zoom-icon:focus-visible').includes('outline:2px solid var(--mint)'));
  const icon = ruleOf('.cover-zoom-icon'), squares = ruleOf('.cover-zoom-icon svg'); for (const part of ['display:grid', 'place-items:center', 'flex:none', 'width:30px', 'height:30px', 'padding:0', 'border:0', 'border-radius:7px', 'background:transparent', 'color:#d8dbd9', 'cursor:pointer']) assert.ok(icon.includes(part), 'the squares ' + part); for (const part of ['width:22px', 'height:22px', 'display:block', 'fill:currentColor']) assert.ok(squares.includes(part), 'the drawing ' + part);
  assert.ok(ruleOf('.cover-zoom-icon:hover').includes('color:#fff') && ruleOf('.cover-zoom-icon:hover').includes('background:#ffffff14'), 'the squares light up');
  for (const part of ['display:flex', 'align-items:center', 'gap:12px', 'flex:none', 'margin-right:6px']) assert.ok(ruleOf('.cover-zoom').includes(part), 'the group ' + part);
  assert.ok(css.includes('@media(max-width:1050px){.cover-zoom{gap:8px;margin-right:2px}.top-actions input.cover-zoom-range{width:72px}.cover-zoom-icon{width:26px;height:26px}.cover-zoom-icon svg{width:19px;height:19px}}'), 'smaller windows');
  const contrast = /@media\(forced-colors:active\)\{([^@]*)\}\n/.exec(css)?.[1] ?? ''; assert.ok(contrast.includes('.cover-zoom-range::-webkit-slider-runnable-track{background:ButtonText;forced-color-adjust:none}') && contrast.includes('.cover-zoom-range::-webkit-slider-thumb{background:ButtonText;border:2px solid Canvas;forced-color-adjust:none}') && contrast.includes('.cover-zoom-range::-moz-range-thumb{background:ButtonText') && contrast.includes('.cover-zoom-icon{color:ButtonText;forced-color-adjust:none}'), 'high contrast: the colors of the system');
});
test('room in the top bar: the search gives way first, then the title of the page; the slider is smaller in smaller windows; on a phone the actions have a row of their own', () => {
  assert.ok(allRulesOf('.top-actions').includes('flex:1 1000 auto') && allRulesOf('.top-actions').includes('justify-content:flex-end'), 'the actions take the room that is left (right side), are the first to give way (a large shrink factor), and cannot go below what is in them'); assert.ok(!/\.top-actions\{[^}]*min-width:0/.test(css), 'they never become narrower than the buttons and the search at its smallest'); assert.ok(css.includes('.top-actions>*{flex:none}'), 'nothing but the search shrinks');
  const search = ruleOf('.top-actions #search'); for (const part of ['width:0', 'flex:1 1 280px', 'min-width:90px', 'max-width:280px']) assert.ok(search.includes(part), 'the search ' + part);
  assert.ok(allRulesOf('.breadcrumb').includes('min-width:0') && allRulesOf('.breadcrumb').includes('overflow-wrap:anywhere'), 'a long title wraps (a name with no space is cut) instead of pushing the buttons out');
  assert.ok(css.includes('@media(max-width:780px){.top-actions #search{flex-basis:180px;max-width:180px}}'), 'the search is 180 px wide when there is room in a smaller window (as it was)');
  assert.ok(css.includes('@media(max-width:720px){.topbar{flex-wrap:wrap;gap:10px}.top-actions{flex:1 1 100%}.top-actions #search{flex:1 1 150px;max-width:none}.filter-bar{flex-wrap:wrap}.filter-note{flex:1 1 100%}}'), 'a phone, or a monitor turned to portrait (below 720 px): the title, and under it the slider, the search and the buttons'); assert.ok(css.includes('@media(max-width:480px){.top-actions input.cover-zoom-range{width:64px}.cover-zoom-icon{display:none}}'), 'below 480 px: the slider is smaller and the squares go (in the two rows there is room for them down to there)');
  assert.ok(ruleOf('.top-actions input').includes('width:280px'), 'the rules of the search box that were there are still there'); assert.ok(/@media\(max-width:780px\)\{[^@]*\.top-actions input\{width:180px\}/.test(css) && /@media\(max-width:560px\)\{[^@]*\.top-actions input\{width:150px\}/.test(css));
});

// ---------------------------------------------------------------------------------------------------- the page: behaviour
function functionSource(name) {
  const start = src.indexOf('function ' + name + '('), async = src.indexOf('async function ' + name + '('); const at = async >= 0 && (start < 0 || async + 6 <= start) ? async : start; assert.ok(at >= 0, name + ' is in src.js');
  let depth = 0, i = src.indexOf('{', at), quote = null;
  for (; i < src.length; i++) { const c = src[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; } if (c === '"' || c === "'" || c === '`') { quote = c; continue; } if (c === '{') depth++; else if (c === '}' && --depth === 0) return src.slice(at, i + 1); }
  throw new Error('no end for ' + name);
}
const lineStartingWith = text => { const start = src.indexOf(text); assert.ok(start >= 0, text + ' is in src.js'); return src.slice(start, src.indexOf('\n', start)); };
const record = (value, at) => JSON.stringify({ value, at });
function page({ local = true, stored = null, storageBroken = false, kept = null, requestFails = false, cardCount = 0, scrollY = 0, detachOnApply = false } = {}) {
  const log = { properties: {}, requests: [], stores: [], timers: [], keepalive: [], pagehide: null }; let now = 0, nextTimer = 1, clock = 1000;
  const element = () => ({ value: '', title: '', attributes: {}, listeners: {}, setAttribute(name, value) { this.attributes[name] = value; }, addEventListener(name, fn) { this.listeners[name] = fn; } });
  const elements = { 'cover-zoom-range': element(), 'cover-zoom-reset': element() }, $ = id => elements[id];
  const storage = new Map(stored === null ? [] : [['leaf-cover-zoom-v1', stored]]);
  const localStorage = { getItem: key => { if (storageBroken) throw new Error('blocked'); return storage.has(key) ? storage.get(key) : null; }, setItem: (key, value) => { if (storageBroken) throw new Error('blocked'); storage.set(key, String(value)); log.stores.push(String(value)); } };
  const model = { scrollY, scrolls: [], hidden: new Set() }, cards = Array.from({ length: cardCount }, (_, i) => ({ isConnected: true, get offsetParent() { return model.hidden.has(i) ? null : {}; }, getBoundingClientRect: () => { const scale = Number(log.properties['--cover-scale'] ?? 1), top = i * 200 * scale - model.scrollY; return { top, bottom: top + 180 * scale }; } }));
  const document = { documentElement: { style: { setProperty: (name, value) => { log.properties[name] = value; if (detachOnApply && name === '--cover-scale') for (const card of cards) card.isConnected = false; } } }, querySelectorAll: selector => (selector === '.book-card' ? cards : []) };
  const request = async (url, options = {}) => { log.requests.push([options.method || 'GET', url, options.body ? JSON.parse(options.body) : undefined]); log.keepalive.push(options.keepalive === true); if (requestFails) throw new Error('Request failed.'); if ((options.method || 'GET') === 'GET') return { coverZoom: kept ? kept.value : null, coverZoomAt: kept ? kept.at : 0 }; return { coverZoom: JSON.parse(options.body).value }; };
  const setTimeout = (fn, ms) => { const id = nextTimer++; log.timers.push({ id, fn, at: now + ms }); return id; }, clearTimeout = id => { const at = log.timers.findIndex(timer => timer.id === id); if (at >= 0) log.timers.splice(at, 1); };
  const window = { innerHeight: 600, scrollBy: options => { model.scrolls.push(options); model.scrollY = Math.max(0, model.scrollY + options.top); }, addEventListener: (name, fn) => { if (name === 'pagehide') log.pagehide = fn; } };
  const Date = { now: () => clock };
  const code = [lineStartingWith('const coverZoomStorageKey='), lineStartingWith('let coverZoom=COVER_ZOOM_DEFAULT'), lineStartingWith('const storedCoverZoom='), lineStartingWith('const storeCoverZoom='), functionSource('applyCoverZoom'), functionSource('sendCoverZoom'), functionSource('cardsInView'), functionSource('coverAnchor'), functionSource('applyCoverZoomHere'), lineStartingWith('function changeCoverZoom('), functionSource('syncCoverZoomWithApp'), functionSource('initCoverZoom')].join('\n');
  const names = ['document', 'window', 'Date', 'localStorage', 'request', 'setTimeout', 'clearTimeout', 'isLocalApp', '$', 'COVER_ZOOM_DEFAULT', 'normalizeCoverZoom', 'coverScale', 'coverColumnsOnPhones', 'coverZoomText', 'parseCoverZoomRecord', 'chooseCoverZoom', 'firstShownIndex'];
  const values = { firstShownIndex, document, window, Date, localStorage, request, setTimeout, clearTimeout, isLocalApp: local, $, COVER_ZOOM_DEFAULT: Z.COVER_ZOOM_DEFAULT, normalizeCoverZoom: Z.normalizeCoverZoom, coverScale: Z.coverScale, coverColumnsOnPhones: Z.coverColumnsOnPhones, coverZoomText: Z.coverZoomText, parseCoverZoomRecord: Z.parseCoverZoomRecord, chooseCoverZoom: Z.chooseCoverZoom };
  const api = new Function(...names, code + '\nreturn { applyCoverZoom, changeCoverZoom, initCoverZoom, syncCoverZoomWithApp, sendCoverZoom, now: () => ({ coverZoom, coverZoomAt, coverZoomTouched, coverZoomSendTimer }) };')(...names.map(name => values[name]));
  const tick = async ms => { now += ms; clock += ms; for (const timer of log.timers.filter(item => item.at <= now).sort((a, b) => a.at - b.at)) { log.timers.splice(log.timers.indexOf(timer), 1); timer.fn(); } await Promise.resolve(); await Promise.resolve(); };
  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
  return { ...api, log, model, cards, elements, storage, tick, settle, range: elements['cover-zoom-range'], reset: elements['cover-zoom-reset'], setClock: value => { clock = value; }, stored: () => { const raw = storage.get('leaf-cover-zoom-v1'); return raw === undefined ? undefined : JSON.parse(raw); }, slide: value => { elements['cover-zoom-range'].value = String(value); elements['cover-zoom-range'].listeners.input(); } };
}
test('at the start the page takes the place the window kept, or the middle: the scale, the columns of a phone, the slider and its words are set', async () => {
  const fresh = page(); fresh.initCoverZoom(); await fresh.settle();
  assert.deepEqual(fresh.log.properties, { '--cover-scale': '1', '--cover-cols-phone': '2' }, 'never moved: the size of before'); assert.equal(fresh.range.value, '50'); assert.equal(fresh.range.title, 'Cover Size 100%'); assert.equal(fresh.range.attributes['aria-valuetext'], '100%'); assert.equal(fresh.now().coverZoomAt, 0);
  const kept = page({ stored: record(85, 4000) }); kept.initCoverZoom(); assert.equal(kept.log.properties['--cover-scale'], String(Z.coverScale(85)), 'at once, before the app has answered'); assert.equal(kept.log.properties['--cover-cols-phone'], String(Z.coverColumnsOnPhones(85))); assert.equal(kept.range.value, '85'); assert.equal(kept.range.title, 'Cover Size ' + Z.coverZoomText(85)); assert.equal(kept.range.attributes['aria-valuetext'], Z.coverZoomText(85)); assert.equal(kept.now().coverZoomAt, 4000);
  const left = page({ stored: record(0, 5) }); left.initCoverZoom(); assert.equal(left.range.value, '0', 'the left end is a place'); assert.equal(left.log.properties['--cover-scale'], '0.55');
  for (const junk of ['abc', '', 'NaN', '{"a":1}', '65', '{"value":"x","at":5}']) { const odd = page({ stored: junk }); odd.initCoverZoom(); await odd.settle(); assert.equal(odd.log.properties['--cover-scale'], '1', 'a saved value that is not a place: ' + JSON.stringify(junk)); assert.equal(odd.range.value, '50'); }
  const blocked = page({ storageBroken: true }); assert.doesNotThrow(() => blocked.initCoverZoom()); await blocked.settle(); assert.equal(blocked.log.properties['--cover-scale'], '1', 'storage that cannot be read: the middle');
});
test('moving the slider changes the size at once and keeps the place and the time in the window; the app is told once, 0.4 s after the last move (not on every step of a drag)', async () => {
  const p = page(); p.initCoverZoom(); await p.settle(); p.log.requests.length = 0; p.log.keepalive.length = 0;
  for (const value of [55, 60, 65, 70]) { p.setClock(2000 + value); p.slide(value); } assert.equal(p.log.properties['--cover-scale'], String(Z.coverScale(70)), 'at once'); assert.deepEqual(p.log.stores.map(text => JSON.parse(text)), [{ value: 55, at: 2055 }, { value: 60, at: 2060 }, { value: 65, at: 2065 }, { value: 70, at: 2070 }], 'kept at every step, with the time'); assert.deepEqual(p.stored(), { value: 70, at: 2070 }); assert.deepEqual(p.log.requests, [], 'the app is not asked yet');
  await p.tick(399); assert.deepEqual(p.log.requests, []); await p.tick(1); assert.deepEqual(p.log.requests, [['PUT', '/api/settings/cover-size', { value: 70, at: 2070 }]], 'one call with the last place and its time'); assert.equal(p.now().coverZoomSendTimer, 0);
  p.setClock(5000); p.slide(30); await p.tick(200); p.slide(35); await p.tick(399); assert.equal(p.log.requests.length, 1, 'a move that comes before the end of the wait starts it again'); await p.tick(1); assert.equal(p.log.requests.length, 2); assert.equal(p.log.requests.at(-1)[2].value, 35);
  p.slide(37); assert.equal(p.range.value, '35', 'a value between two steps is the step (the slider snaps it as well)'); assert.equal(p.now().coverZoom, 35);
});
test('a value that is not a place changes nothing but is not an error; the squares bring back the normal size and the app is told', async () => {
  const p = page({ stored: record(90, 10) }); p.initCoverZoom(); await p.settle(); p.log.requests.length = 0;
  p.slide('abc'); assert.equal(p.now().coverZoom, 50, 'what the slider cannot say is the middle');
  p.slide(95); await p.tick(400); p.log.requests.length = 0; p.setClock(9000); p.reset.listeners.click(); assert.equal(p.log.properties['--cover-scale'], '1'); assert.equal(p.range.value, '50'); assert.deepEqual(p.stored(), { value: 50, at: 9000 }); await p.tick(400); assert.deepEqual(p.log.requests, [['PUT', '/api/settings/cover-size', { value: 50, at: 9000 }]]);
});
test('a browser (another computer\'s window, a phone) keeps the place in itself and never asks or tells the app', async () => {
  const p = page({ local: false, stored: record(30, 5) }); p.initCoverZoom(); await p.settle(); p.slide(80); assert.equal(p.now().coverZoomSendTimer, 0, 'nothing is waiting to be sent'); await p.tick(1000); p.reset.listeners.click(); assert.equal(p.now().coverZoomSendTimer, 0); await p.tick(1000);
  assert.deepEqual(p.log.requests, [], 'no request at all'); assert.equal(p.stored().value, 50); assert.equal(p.log.pagehide !== null, true); p.log.pagehide(); p.sendCoverZoom(); p.sendCoverZoom(true); assert.deepEqual(p.log.requests, [], 'not even when the page goes away or something asks to send');
});
test('storage that cannot be written: the slider still works for this visit and the app still keeps the place', async () => {
  const p = page({ storageBroken: true }); p.initCoverZoom(); await p.settle(); p.log.requests.length = 0; assert.doesNotThrow(() => p.slide(65)); assert.equal(p.log.properties['--cover-scale'], String(Z.coverScale(65))); await p.tick(400); assert.equal(p.log.requests.length, 1); assert.equal(p.log.requests[0][2].value, 65);
});
test('a send that is refused is not an error of the page', async () => {
  const seen = []; const listener = reason => seen.push(reason); process.on('unhandledRejection', listener);
  try { const p = page({ requestFails: true }); p.initCoverZoom(); await p.settle(); p.slide(65); await p.tick(400); await p.settle(); p.slide(70); p.log.pagehide(); await p.settle(); assert.equal(p.log.requests.filter(r => r[0] === 'PUT').length, 2, 'both were tried'); } finally { process.off('unhandledRejection', listener); }
  assert.deepEqual(seen, [], 'nothing was left unhandled');
});
test('the first answer of the app: the place chosen last wins; a window that chose last tells the app; a move before the answer wins over both; an app that does not answer, or answers with nothing, changes nothing', async () => {
  const run = async options => { const p = page(options); p.initCoverZoom(); await p.settle(); return p; };
  const none = await run({ kept: { value: 75, at: 500 } }); assert.deepEqual(none.log.requests, [['GET', '/api/settings/cover-size', undefined]]); assert.equal(none.log.properties['--cover-scale'], String(Z.coverScale(75)), 'the window had nothing: the place of the app'); assert.equal(none.range.value, '75'); assert.deepEqual(none.stored(), { value: 75, at: 500 }, 'kept by the window from now on, with its time'); assert.equal(none.now().coverZoomAt, 500);
  const same = await run({ stored: record(40, 500), kept: { value: 40, at: 500 } }); await same.tick(1000); assert.deepEqual(same.log.requests, [['GET', '/api/settings/cover-size', undefined]], 'the same place at the same time: nothing is sent'); assert.equal(same.log.stores.length, 0, 'and nothing is written');
  const behind = await run({ stored: record(0, 100), kept: { value: 70, at: 900 } }); assert.equal(behind.range.value, '70', 'the window\'s copy is old (the program was ended before it was written): the app\'s place'); assert.equal(behind.log.properties['--cover-scale'], String(Z.coverScale(70))); assert.deepEqual(behind.stored(), { value: 70, at: 900 }); assert.deepEqual(behind.log.requests, [['GET', '/api/settings/cover-size', undefined]], 'the app is told nothing');
  const ahead = await run({ stored: record(80, 900), kept: { value: 30, at: 100 } }); assert.equal(ahead.range.value, '80', 'the app missed the last move (the window was closed within 0.4 s, or a write failed): the window\'s place'); assert.deepEqual(ahead.log.requests.slice(1), [['PUT', '/api/settings/cover-size', { value: 80, at: 900 }]], 'and the app is told, with the time the person chose it'); assert.equal(ahead.log.stores.length, 0, 'the window\'s copy is as it was');
  const never = await run({ stored: record(40, 700), kept: null }); assert.deepEqual(never.log.requests.slice(1), [['PUT', '/api/settings/cover-size', { value: 40, at: 700 }]], 'the app has nothing (a missing or damaged file): it is given the window\'s place'); assert.equal(never.range.value, '40');
  const untimed = await run({ stored: record(40, 700), kept: { value: 80, at: 0 } }); assert.equal(untimed.range.value, '40', 'a place in the app that has no time is older than one that has'); assert.equal(untimed.log.requests.length, 2);
  const tie = await run({ stored: record(40, 700), kept: { value: 80, at: 700 } }); assert.equal(tie.range.value, '80', 'at the same time the app\'s place'); assert.deepEqual(tie.stored(), { value: 80, at: 700 });
  const empty = await run({}); assert.deepEqual(empty.log.requests, [['GET', '/api/settings/cover-size', undefined]], 'neither has anything: nothing is written'); assert.equal(empty.storage.size, 0); assert.equal(empty.range.value, '50');
  const early = page({ kept: { value: 75, at: 99999999 } }); early.initCoverZoom(); early.slide(20); await early.settle(); assert.equal(early.range.value, '20', 'a person who moved the slider before the answer came keeps what they chose (even when the app\'s place has a later time)'); assert.equal(early.stored().value, 20); assert.equal(early.now().coverZoom, 20); assert.equal(early.log.requests.filter(r => r[0] === 'PUT').length, 0, 'and the answer sends nothing of its own');
  const odd = await run({ kept: { value: 'sixty', at: 5 } }); assert.equal(odd.range.value, '50', 'an answer that is not a place is nothing'); const failing = await run({ requestFails: true }); assert.equal(failing.range.value, '50', 'an app that does not answer: the window goes on alone'); const lonely = await run({ requestFails: true, stored: record(35, 3) }); assert.equal(lonely.range.value, '35');
  const snapped = await run({ kept: { value: 62, at: 5 } }); assert.equal(snapped.range.value, '60', 'a place between two steps is the nearest step');
  const browser = await run({ local: false, kept: { value: 75, at: 500 }, stored: record(35, 3) }); assert.deepEqual(browser.log.requests, [], 'a browser does not ask'); assert.equal(browser.range.value, '35');
});
test('a change that was not sent yet is sent when the page goes away (and only then); a page that changed nothing sends nothing', async () => {
  const p = page(); p.initCoverZoom(); await p.settle(); p.log.requests.length = 0; p.log.keepalive.length = 0;
  p.log.pagehide(); assert.deepEqual(p.log.requests, [], 'nothing was changed: nothing to send');
  p.setClock(3000); p.slide(30); p.log.pagehide(); assert.deepEqual(p.log.requests, [['PUT', '/api/settings/cover-size', { value: 30, at: 3000 }]], 'sent at once'); assert.deepEqual(p.log.keepalive, [true], 'in a way that is finished after the page has gone'); assert.equal(p.now().coverZoomSendTimer, 0); await p.tick(1000); assert.equal(p.log.requests.length, 1, 'and not again');
  p.slide(35); await p.tick(400); p.log.pagehide(); assert.equal(p.log.requests.length, 2, 'a change that was sent is not sent again'); assert.deepEqual(p.log.keepalive, [true, false]);
});
test('while the covers change size the book nearest the middle of the window stays where it is on the screen (a list that is twice as long must not carry the person away)', async () => {
  const p = page({ cardCount: 60, scrollY: 2000 }); p.initCoverZoom(); await p.settle(); assert.deepEqual(p.model.scrolls, [], 'the start does not move the page');
  const middle = () => p.cards.map((card, i) => ({ i, box: card.getBoundingClientRect() })).filter(item => item.box.bottom >= 0 && item.box.top <= 600).sort((a, b) => Math.abs((a.box.top + a.box.bottom) / 2 - 300) - Math.abs((b.box.top + b.box.bottom) / 2 - 300))[0];
  const before = middle(); p.slide(100); const after = p.cards[before.i].getBoundingClientRect(); assert.equal(Math.round(after.top), Math.round(before.box.top), 'the same book at the same place on the screen'); assert.ok(p.model.scrollY > 2000, 'the page was scrolled down to keep it');
  p.slide(0); assert.equal(Math.round(p.cards[before.i].getBoundingClientRect().top), Math.round(before.box.top), 'and when the covers shrink again'); for (const options of p.model.scrolls) { assert.deepEqual(Object.keys(options).sort(), ['behavior', 'left', 'top']); assert.equal(options.behavior, 'instant'); assert.equal(options.left, 0); }
  const calls = p.model.scrolls.length; p.slide(0); assert.equal(p.model.scrolls.length, calls, 'nothing moves, nothing is scrolled');
  const top = page({ cardCount: 60, scrollY: 0 }); top.initCoverZoom(); await top.settle(); top.slide(100); assert.ok(top.model.scrollY >= 0, 'never above the top of the list');
  const none = page(); none.initCoverZoom(); await none.settle(); assert.doesNotThrow(() => none.slide(80)); assert.deepEqual(none.model.scrolls, [], 'a page with no covers (Settings) is not scrolled');
  const hidden = page({ cardCount: 5, scrollY: 0 }); hidden.initCoverZoom(); await hidden.settle(); for (let i = 0; i < 5; i++) hidden.model.hidden.add(i); assert.doesNotThrow(() => hidden.slide(80), 'covers that are not shown are not looked at'); assert.deepEqual(hidden.model.scrolls, []);
  const late = page({ stored: record(50, 1), kept: { value: 80, at: 9 }, cardCount: 60, scrollY: 2000 }); late.initCoverZoom(); await late.settle(); assert.equal(late.range.value, '80'); assert.ok(late.model.scrolls.length > 0, 'the size the app gives back keeps the place too');
});
test('which book is the place: the one whose middle is nearest the middle of the window (not the one at the top), among the books that are in the window; a small move is followed, a book that was taken away is not', async () => {
  const small = page({ cardCount: 60, scrollY: 0 }); small.initCoverZoom(); await small.settle();
  small.slide(55); const moved = small.model.scrolls.at(-1).top; assert.ok(moved > 0 && moved < 40, 'a move of a few pixels is followed too: ' + moved); assert.equal(small.model.scrolls.length, 1);
  const p = page({ cardCount: 60, scrollY: 1000 }); p.initCoverZoom(); await p.settle(); p.slide(100);
  assert.equal(Math.round(p.cards[6].getBoundingClientRect().top), 200, 'card 6 (1200..1380 on the page, 200 from the top of the window at the start; its middle is 10 from the middle of the window, card 5 is 110 away) stays at 200');
  const outside = page({ cardCount: 60, scrollY: 100000 }); outside.initCoverZoom(); await outside.settle(); outside.slide(100); assert.deepEqual(outside.model.scrolls, [], 'a window that holds no cover (the list is above it) is left where it is'); assert.equal(outside.model.scrollY, 100000);
  const gone = page({ cardCount: 60, scrollY: 2000, detachOnApply: true }); gone.initCoverZoom(); await gone.settle(); gone.slide(100); assert.deepEqual(gone.model.scrolls, [], 'a cover that is no longer in the page when the size has changed is not scrolled to');
});
test('wired in the page: the module is imported, the control starts before the first load of the library, and nothing draws the books again when the slider moves', () => {
  assert.ok(src.includes("import { COVER_ZOOM_DEFAULT, normalizeCoverZoom, coverScale, coverColumnsOnPhones, coverZoomText, parseCoverZoomRecord, chooseCoverZoom } from './cover-zoom.js';"));
  assert.ok(/initCoverZoom\(\);\nloadState\(\);\nresumeUpdateDialog\(\);\n$/.test(src), 'started just before the library is loaded (the size is there before the first cover is drawn)');
  const block = src.slice(src.indexOf('const coverZoomStorageKey='), src.indexOf('initCoverZoom();\nloadState();')); assert.ok(block.length > 800, 'the block'); assert.ok(!/render\(|renderLibrary|loadState\(|replaceChildren|innerHTML/.test(block), 'the books are not drawn again');
  assert.ok(block.includes("const coverZoomStorageKey='leaf-cover-zoom-v1';") && block.includes("addEventListener('input',()=>changeCoverZoom(range.value))") && block.includes("addEventListener('click',()=>changeCoverZoom(COVER_ZOOM_DEFAULT))") && block.includes('setTimeout(sendCoverZoom,400)'));
  assert.ok(block.split('\n').filter(line => !line.startsWith('//')).every(line => !line.includes('//')), 'no comment in a line of code (a // in one of Leaf\'s long lines hides the rest of it)');
});

// ---------------------------------------------------------------------------------------------------- the menu of a cover
test('the menu of a cover (185 px wide) starts at the left edge of a narrow cover where it has room to run to the right, and ends at the right edge of the cover where it has not (small covers are narrow and the last of a row is at the edge of the window)', () => {
  const code = functionSource('alignCoverMenu'), make = clientWidth => new Function('document', code + '\nreturn alignCoverMenu;')({ documentElement: { clientWidth } });
  const call = (width, left, clientWidth) => { const menu = { on: null, classList: { toggle: (name, on) => { menu.name = name; menu.on = on; } } }; make(clientWidth)(menu, { getBoundingClientRect: () => ({ width, left }) }); assert.equal(menu.name, 'book-menu-align-left'); return menu.on; };
  assert.equal(call(145, 100, 1000), true, 'a narrow cover with room: the menu runs to the right'); assert.equal(call(85, 100, 1000), true, 'a small cover too');
  assert.equal(call(85, 900, 1000), false, 'the last cover of a row, near the edge of the window: the menu ends at the right edge of the cover instead'); assert.equal(call(145, 816, 1000), false); assert.equal(call(145, 815, 1000), true, 'exactly enough room: 815 + 185 = 1000');
  assert.equal(call(192, 100, 1000), true, 'a wide cover too (2.0.7): the options button is at the bottom left of the cover, so the menu begins at its left edge whenever there is room'); assert.equal(call(400, 100, 1000), true); assert.equal(call(400, 900, 1000), false, 'no room: it ends at the right edge of the cover');
  assert.equal((src.match(/alignCoverMenu\(menu,card\);/g) || []).length, 3, 'a book card, a collection card and a card of a collection of the person'); assert.ok(!/book-menu-align-left',card\.getBoundingClientRect\(\)\.width<192/.test(src), 'no card decides it by its width alone any more');
});

// ---------------------------------------------------------------------------------------------------- the app keeps it: ui-settings.cjs and the routes
test('ui-settings.cjs: the place and its time are kept in a small file of its own, read back, and a missing or damaged file is the settings of a window that never changed anything', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-ui-')); try {
    assert.deepEqual(uiSettings.read(folder), { coverZoom: null, coverZoomAt: 0 }, 'no file'); uiSettings.write(folder, { coverZoom: 65, coverZoomAt: 1700 }); assert.deepEqual(uiSettings.read(folder), { coverZoom: 65, coverZoomAt: 1700 }); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, 'ui-settings.json'), 'utf8')), { coverZoom: 65, coverZoomAt: 1700 });
    assert.deepEqual(fs.readdirSync(folder), ['ui-settings.json'], 'no temporary file is left behind'); uiSettings.write(folder, { coverZoom: 62, coverZoomAt: 5 }); assert.equal(uiSettings.read(folder).coverZoom, 60, 'written as a step'); uiSettings.write(folder, { coverZoom: null }); assert.deepEqual(uiSettings.read(folder), { coverZoom: null, coverZoomAt: 0 }); uiSettings.write(folder, null); assert.deepEqual(uiSettings.read(folder), { coverZoom: null, coverZoomAt: 0 });
    for (const text of ['', '{', 'not json', '[]', 'null', '5', '"65"', '{"coverZoom":"abc"}', '{"coverZoom":null}', '{"coverZoom":{}}', '{"other":1}']) { fs.writeFileSync(path.join(folder, 'ui-settings.json'), text); assert.deepEqual(uiSettings.read(folder), { coverZoom: null, coverZoomAt: 0 }, JSON.stringify(text)); }
    fs.writeFileSync(path.join(folder, 'ui-settings.json'), '{"coverZoom":"65","coverZoomAt":"1700"}'); assert.deepEqual(uiSettings.read(folder), { coverZoom: 65, coverZoomAt: 1700 }, 'a number in a text'); fs.writeFileSync(path.join(folder, 'ui-settings.json'), '{"coverZoom":1000,"coverZoomAt":-4}'); assert.deepEqual(uiSettings.read(folder), { coverZoom: 100, coverZoomAt: 0 }, 'inside the scale; no time before 1970');
    assert.deepEqual(uiSettings.read(path.join(folder, 'no such folder')), { coverZoom: null, coverZoomAt: 0 }); assert.throws(() => uiSettings.write(path.join(folder, 'no such folder'), { coverZoom: 60 }), 'a folder that is not there cannot be written to: the caller hears of it');
    uiSettings.write(folder, { coverZoom: 70, coverZoomAt: 9 }); fs.mkdirSync(path.join(folder, 'ui-settings.json.tmp')); assert.throws(() => uiSettings.write(folder, { coverZoom: 20 })); assert.equal(uiSettings.read(folder).coverZoom, 70, 'a write that fails leaves the old settings'); assert.equal(uiSettings.FILE, 'ui-settings.json');
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});
test('ui-settings.cjs: a move over the old file that Windows refuses for a moment (a virus scanner, the indexer: EPERM, EBUSY, EACCES) is tried again, then the file is written where it is; any other error is the caller\'s', () => {
  const make = failures => { const log = { written: [], renamed: 0, unlinked: [], slept: [] }, fake = { writeFileSync: (file, text) => log.written.push([path.basename(file), JSON.parse(text)]), renameSync: () => { log.renamed++; const error = failures[log.renamed - 1]; if (error) throw Object.assign(new Error(error), { code: error }); }, unlinkSync: file => log.unlinked.push(path.basename(file)) }; return { log, io: { fs: fake, sleep: milliseconds => log.slept.push(milliseconds) } }; };
  const settings = { coverZoom: 40, coverZoomAt: 12 };
  const ok = make([]); uiSettings.write('C:\\data', settings, ok.io); assert.deepEqual(ok.log.written, [['ui-settings.json.tmp', { coverZoom: 40, coverZoomAt: 12 }]]); assert.equal(ok.log.renamed, 1); assert.deepEqual(ok.log.slept, [], 'no waiting when it works');
  const busy = make(['EPERM', 'EBUSY', 'EACCES']); uiSettings.write('C:\\data', settings, busy.io); assert.equal(busy.log.renamed, 4, 'three refusals, then it worked'); assert.deepEqual(busy.log.slept, [15, 30, 45], 'a little longer each time'); assert.equal(busy.log.written.length, 1, 'the temporary file was written once'); assert.deepEqual(busy.log.unlinked, []);
  const stuck = make(['EPERM', 'EPERM', 'EPERM', 'EPERM', 'EPERM', 'EPERM']); uiSettings.write('C:\\data', settings, stuck.io); assert.equal(stuck.log.renamed, uiSettings.RENAME_TRIES, 'it gives up after the tries'); assert.deepEqual(stuck.log.slept, [15, 30, 45, 60]); assert.deepEqual(stuck.log.written.map(item => item[0]), ['ui-settings.json.tmp', 'ui-settings.json'], 'and writes the file itself'); assert.deepEqual(stuck.log.written[1][1], { coverZoom: 40, coverZoomAt: 12 }); assert.deepEqual(stuck.log.unlinked, ['ui-settings.json.tmp'], 'the temporary file goes');
  const full = make(['ENOSPC']); assert.throws(() => uiSettings.write('C:\\data', settings, full.io), /ENOSPC/); assert.equal(full.log.renamed, 1, 'another error is not tried again'); assert.equal(full.log.written.length, 1, 'and no other way of writing is tried'); assert.deepEqual(full.log.slept, []);
  const noCode = make([undefined]); noCode.io.fs.renameSync = () => { throw new Error('strange'); }; assert.throws(() => uiSettings.write('C:\\data', settings, noCode.io), /strange/);
  assert.equal(uiSettings.RENAME_TRIES, 5);
});
test('ui-settings.cjs: a time is a number of milliseconds after 1970 (or a text of one); anything else is 0', () => {
  for (const [given, expected] of [[1700, 1700], ['1700', 1700], [1.5, 1.5], [0, 0], [-1, 0], ['-1', 0], [NaN, 0], [Infinity, 0], [null, 0], [undefined, 0], [true, 0], [[], 0], [[5], 0], [{}, 0], ['x', 0], ['', 0]]) assert.equal(uiSettings.savedTime(given), expected, JSON.stringify(given));
});
test('the app and the page read a saved place in the same way', () => {
  const inputs = [0, 5, 47, 50, 52.5, 53, 98, 100, 101, -1, -7.5, 1e9, 2.4, 2.5, 7.5, '0', '65', ' 65 ', '62.6', '-5', '1e1', '', ' ', 'abc', '6 5', '0x10', '+5', '5.', '.5', null, undefined, NaN, Infinity, -Infinity, true, false, [], [65], {}, () => 1, Symbol.iterator, 10n];
  for (const input of inputs) { let page, app; try { page = Z.parseCoverZoom(input); } catch (error) { page = 'throws'; } try { app = uiSettings.savedCoverZoom(input); } catch (error) { app = 'throws'; } assert.equal(app, page, String(typeof input) + ' ' + String(typeof input === 'symbol' || typeof input === 'bigint' ? 'x' : JSON.stringify(input))); }
});
function route({ local = true, failSave = false, coverZoom = null, coverZoomAt = 0 } = {}) {
  const start = main.indexOf("  web.get('/api/settings/cover-size', (req, res) => {"), end = main.indexOf("  web.put('/api/settings/tray', (req, res) => {"); assert.ok(start > 0 && end > start, 'the two routes are in main.cjs, before the tray route');
  const state = { saved: [], coverZoom, coverZoomAt }; const handlers = {}; const web = { get(url, fn) { handlers['GET ' + url] = fn; }, put(url, fn) { handlers['PUT ' + url] = fn; } };
  const ui = { savedCoverZoom: uiSettings.savedCoverZoom, savedTime: uiSettings.savedTime, write: (folder, settings) => { if (failSave) throw new Error('disk full'); state.saved.push([folder, settings]); } };
  new Function('web', 'localRequest', 'uiSettings', 'path', 'statePath', 'state', 'let coverZoom = state.coverZoom, coverZoomAt = state.coverZoomAt;\n' + main.slice(start, end) + '\nstate.read = () => ({ coverZoom, coverZoomAt });')(web, () => local, ui, path, path.join('C:', 'data', 'library.json'), state);
  const call = (method, body) => { const res = { code: 200, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } }; handlers[method + ' /api/settings/cover-size']({ body }, res); return res; };
  return { state, call };
}
test('the routes: this computer only; a number from 0 to 100 (kept as a step) with the time it was chosen is saved in the data folder and answered, anything else is refused, a place that cannot be saved is not taken', () => {
  const r = route(); assert.deepEqual(r.call('GET').body, { coverZoom: null, coverZoomAt: 0 }, 'never moved');
  let res = r.call('PUT', { value: 65, at: 1700 }); assert.equal(res.code, 200); assert.deepEqual(res.body, { coverZoom: 65, coverZoomAt: 1700 }); assert.deepEqual(r.state.saved, [[path.join('C:', 'data'), { coverZoom: 65, coverZoomAt: 1700 }]], 'in the folder of library.json'); assert.deepEqual(r.call('GET').body, { coverZoom: 65, coverZoomAt: 1700 });
  res = r.call('PUT', { value: 62, at: 1800 }); assert.deepEqual(res.body, { coverZoom: 60, coverZoomAt: 1800 }, 'a step'); res = r.call('PUT', { value: '75', at: '1900' }); assert.deepEqual(res.body, { coverZoom: 75, coverZoomAt: 1900 }); res = r.call('PUT', { value: 500, at: 2000 }); assert.deepEqual(res.body, { coverZoom: 100, coverZoomAt: 2000 }); res = r.call('PUT', { value: -5, at: 2100 }); assert.deepEqual(res.body, { coverZoom: 0, coverZoomAt: 2100 });
  const before = Date.now(); res = r.call('PUT', { value: 40 }); assert.ok(res.body.coverZoomAt >= before && res.body.coverZoomAt <= Date.now(), 'a window that sends no time (an older page) gets the time of the request'); for (const odd of ['x', -1, NaN, null]) { res = r.call('PUT', { value: 40, at: odd }); assert.ok(res.body.coverZoomAt > 1e12, 'a time that is no time: ' + String(odd)); }
  const count = r.state.saved.length, was = r.state.read(); for (const bad of [{ value: 'abc' }, { value: null }, { value: {} }, { value: [] }, { value: true }, {}, null, undefined, 'x']) { res = r.call('PUT', bad); assert.equal(res.code, 400, JSON.stringify(bad)); assert.match(res.body.error, /number from 0 to 100/); } assert.equal(r.state.saved.length, count, 'nothing was written'); assert.deepEqual(r.state.read(), was, 'and nothing changed');
  const failing = route({ failSave: true, coverZoom: 40, coverZoomAt: 33 }); res = failing.call('PUT', { value: 90, at: 99 }); assert.equal(res.code, 500); assert.match(res.body.error, /could not be saved: disk full/); assert.deepEqual(failing.state.read(), { coverZoom: 40, coverZoomAt: 33 }, 'a place that could not be saved is not taken'); assert.deepEqual(failing.call('GET').body, { coverZoom: 40, coverZoomAt: 33 });
  const other = route({ local: false }); res = other.call('PUT', { value: 90, at: 99 }); assert.equal(res.code, 403); assert.equal(other.state.saved.length, 0); assert.deepEqual(other.state.read(), { coverZoom: null, coverZoomAt: 0 }, 'another computer cannot change it'); res = other.call('GET'); assert.equal(res.code, 403, 'nor read it');
});
test('wired in the app: required, read from the data folder at the start, not part of library.json (which holds every book and is written whole), only this computer is told', () => {
  assert.ok(main.includes("const uiSettings = require('./ui-settings.cjs');") && main.includes('let coverZoom = null, coverZoomAt = 0;'));
  assert.ok(/ {2}statePath = path\.join\(app\.getPath\('userData'\), 'library\.json'\);\n(?: {2}[^\n]*\n){0,2} {2}\(\{ coverZoom, coverZoomAt \} = uiSettings\.read\(path\.dirname\(statePath\)\)\);\n/.test(main), 'read right after the data folder is known (other start-up work may stand between)');
  assert.ok(main.indexOf('({ coverZoom, coverZoomAt } = uiSettings.read(') < main.indexOf("JSON.parse(await fsp.readFile(statePath, 'utf8'))"), 'and before library.json is read');
  const persist = main.slice(main.indexOf('function persist('), main.indexOf('function rootFolderName(')); assert.ok(persist.length > 100 && !/coverZoom/.test(persist), 'library.json does not hold it');
  const reply = main.slice(main.indexOf('function libraryReply('), main.indexOf('function libraryReply(') + 4000); assert.ok(!/coverZoom/.test(reply), 'it is not in what every client is told about the library');
  assert.ok(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8').includes('"src/main/**/*"'), 'the file of the module is packaged');
});
test('the README says what the slider does', () => {
  for (const text of ['**Cover Size**', 'a slider at the top of the window, left of the search', 'the squares next to it bring back the normal size', 'from 55% to 200%', 'the middle is the size the covers had before', 'It works in every list of covers (All Books, the rows of Home, Reading now, Favorites, folders, collections, search results)', 'the hearts and check marks on the covers shrink or grow a little with them, so that the three of them stay side by side on a cover', 'The text does not change size.', 'The book in the middle of the window stays in the window while the size changes', 'kept for the next time', 'in the app also in ui-settings.json beside library.json', 'app\'s own copy is the one that counts', 'a few neighbouring places of the slider can look the same', 'two at the normal size, up to three when smaller, one when larger', 'All Books and the folders keep filling the width with columns that are at least as wide as the slider says', 'The Home rows keep at least their normal height']) assert.ok(readme.includes(text), text);
});

test('the books stand on shelves (2.0.9): a shelf under every row in the colours of the theme, square covers with shadows; and (2.0.10) the name of a book across the bottom of its cover, its tags across the top, its pages above it', () => {
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'), rule = selector => { const at = css.lastIndexOf(selector + '{'); assert.ok(at >= 0, selector); return css.slice(at + selector.length + 1, css.indexOf('}', at)); };
  const plank = rule('.shelf .book-card:not(.card-stub)::after');
  assert.ok(plank.includes('margin-top:calc(100% / .68 - 1px + var(--title-room))'), 'the shelf is right under the cover: the room of the lines above it, then the cover (.68 wide to high)');
  assert.ok(plank.includes('left:-100vw;right:-100vw') && plank.includes('var(--mint)') && plank.includes('var(--panel)') && !/#[0-9a-f]{6}/i.test(plank), 'as wide as the page, and in the colours of the theme only');
  assert.ok(css.includes('.shelf:not(.home-row)::before{right:calc(100% + 8px)}.shelf:not(.home-row)::after{left:calc(100% + 8px)}') && rule('.shelf:not(.home-row)::before,.shelf:not(.home-row)::after').includes('background:var(--bg)'), 'it ends 8 px past the first and the last column: it does not run under the strip of letters');
  assert.ok(css.includes('.shelf.home-row .book-card:not(.card-stub)::after,.shelf.home-row .book-card:not(.card-stub)::before{left:-12px;right:-12px}'), 'in a row that scrolls sideways the pieces only join');
  assert.ok(css.includes('.book-card .book-cover,.book-card .book-cover .cover-art,.collage-tile,.book-card.card-stub::before{border-radius:0}'), 'rectangles, the fanned covers too');
  assert.ok(/box-shadow:[^;}]*#000a/.test(rule('.shelf .book-card .book-cover')), 'the covers throw a shadow');
  // above the cover: the line of the pages only (16 + 8 = 24); on the cover: the name across its bottom and the tags across its top, on the see-through dark of the per cent badge
  assert.ok(css.includes('.shelf .book-card{display:flex;flex-direction:column;--title-room:24px;--title-strip:26px}') && css.includes('.shelf .book-card>.book-author{order:-2;flex:none;height:16px;line-height:16px;margin:0 0 8px}')); assert.equal(16 + 8, 24);
  const badge = /\.percent-badge\{[^}]*background:(#[0-9a-f]+)/.exec(css)[1], name = rule('.shelf .book-card .book-title'), tags = rule('.shelf .book-card>.book-tags');
  assert.ok(name.includes('position:absolute') && name.includes('margin:calc(100% / .68 + var(--title-room) - var(--title-strip)) 0 0') && name.includes('height:var(--title-strip)') && name.includes('background:' + badge), 'the name: a strip whose bottom is the bottom of the cover, in the colour of the per cent badge');
  assert.ok(tags.includes('position:absolute') && tags.includes('top:var(--title-room)') && tags.includes('background:' + badge), 'the tags: a strip at the top of the cover, in the same colour');
  assert.ok(css.includes('.shelf .book-card>.book-tags:empty{display:none}'), 'no strip when the book has no tag'); assert.ok(css.includes('.shelf .book-card:has(.percent-badge)>.book-tags{right:calc(var(--badge-edge,7px) + var(--badge,27px) * 1.55 + 4px)}'), 'the strip of the tags stops before the per cent badge');
  assert.ok(name.includes('pointer-events:none') && tags.includes('pointer-events:none'), 'a click on a strip is a click on the cover: it opens the book');
  assert.ok(css.includes('.shelf .book-card:hover .book-title,.shelf .book-card.hover-hold .book-title,.shelf .book-card:hover>.book-tags,.shelf .book-card.hover-hold>.book-tags{transform:translateY(-4px)}'), 'the strips rise with the cover under the pointer');
  // what was at the bottom of the cover is just above the name, and the pencil is at the top right
  assert.ok(css.includes('.shelf .book-card .favorite-btn,.shelf .book-card .read-badge{bottom:calc(var(--badge-edge,7px) + var(--title-strip))}') && css.includes('.shelf .book-card .book-cover>.downloaded-badge{bottom:calc(var(--badge-edge,7px) + min(29px,var(--badge,29px)) + 4px + var(--title-strip))}') && css.includes('.shelf .book-card .book-cover>.book-progress{bottom:var(--title-strip)}') && css.includes('.shelf .book-card>.book-actions{padding-bottom:calc(var(--badge-edge,7px) + var(--title-strip))}'));
  assert.ok(css.includes('.shelf .book-card>.book-actions .book-edit-btn{position:absolute;top:var(--badge-edge,7px);right:var(--badge-edge,7px);margin:0}'), 'the pencil: top right of the cover');
  assert.ok(css.includes('.shelf .book-card>.book-actions{top:var(--title-room)}'), 'the buttons of a cover are still on the cover');
  assert.ok(css.includes('.shelf .book-card.card-stub::before{margin-top:var(--title-room)}.shelf .book-card.card-stub::after{height:28px}') && rule('.shelf .book-card .book-cover').includes('margin-bottom:28px'), 'a card that is not drawn yet is as high as one that is');
});
