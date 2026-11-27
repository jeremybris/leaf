// Run with: node --test
// The summary pop-up in the reader always fits in the window: a long summary scrolls inside it and the title, Copy and Close stay in view.
// (Cause of the old fault: the backdrop was a grid with an automatic row. The row grew to the full length of the text, the dialog - capped in height - was centred in that tall row, and so sat far below the window with Close cut off.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withColors } from './theme-css.mjs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const css = withColors(read('../src/renderer/style.css')), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');
const rule = selector => {   // the rule that starts with this selector (at the start of a line, or right after another rule's closing brace)
  for (let at = css.indexOf(selector + '{'); at >= 0; at = css.indexOf(selector + '{', at + 1)) if (at === 0 || css[at - 1] === '\n' || css[at - 1] === '}') return css.slice(at, css.indexOf('}', at) + 1);
  assert.fail(selector + ' is in the style sheet');
};

test('the backdrop gives the dialog ONE cell that is exactly the room inside it, so the dialog cannot be taller than the window', () => {
  const backdrop = rule('.summary-backdrop');
  assert.match(backdrop, /position:absolute;inset:0;/, 'it covers the reader');
  assert.match(backdrop, /display:grid;grid-template:minmax\(0,1fr\) \/ minmax\(0,1fr\);place-items:center;/, 'a grid whose row and column are minmax(0,1fr), not automatic');
  assert.match(backdrop, /padding:20px\}$/, 'a margin of 20 px around the dialog');
  assert.match(css, /\.summary-backdrop\[hidden\]\{display:none\}/, 'still hidden until opened');
});

test('the dialog is capped by the cell (and by 86% of the window), is a column, and only the text between the header and the buttons scrolls', () => {
  const dialog = rule('.summary-dialog');
  assert.match(dialog, /max-height:min\(86vh,100%\);display:flex;flex-direction:column;/, 'capped, a column');
  assert.doesNotMatch(dialog, /calc\(100% - 20px\)/, 'not the old cap that a growing row defeated');
  const body = rule('.summary-body');
  assert.match(body, /overflow:auto;min-height:60px;flex:1 1 auto;/, 'the text is the part that shrinks and scrolls');
  assert.match(rule('.summary-actions'), /display:flex;justify-content:flex-end;/, 'Copy and Close are after the text, never inside the scroll');
  assert.ok(html.indexOf('id="summary-body"') < html.indexOf('class="summary-actions"') && html.indexOf('id="summary-title"') < html.indexOf('id="summary-body"'), 'the order is title, text, buttons');
});

test('the text can be reached with Tab / Shift+Tab (it is the part that scrolls, and a div is not a tab stop by itself), with a visible focus ring, and it is announced as the summary text', () => {
  assert.match(html, /<div class="summary-body" id="summary-body" tabindex="0" role="region" aria-labelledby="summary-title"><\/div>/);
  assert.match(css, /\.summary-body:focus-visible\{outline:2px solid #a9dfb9;outline-offset:2px;border-radius:6px\}/);
  assert.ok(html.indexOf('id="summary-close"') < html.indexOf('id="summary-body"') && html.indexOf('id="summary-body"') < html.indexOf('id="summary-copy"'), 'the x, then the text, then Copy and Close');
  const reader = read('../src/renderer/reader.js');
  assert.ok(reader.includes("if(summaryDialogOpen()){if(event.key==='Escape'){event.preventDefault();closeSummaryDialog();}return;}"), 'the reader leaves the arrow keys and Page Up / Page Down alone while the pop-up is open, so they scroll the focused text');
});

test('the README says that a long summary scrolls inside the dialog, and how to scroll it with the keyboard', () => {
  assert.match(readme, /The dialog always fits in the window: a long summary scrolls inside it, so the title, Copy and Close stay in view \(the mouse wheel scrolls it; with the keyboard, Shift\+Tab from Close goes to the text, and then the arrow keys and Page Up \/ Page Down scroll it\)\./);
});
