// Run with: node --test
// The font and text size controls of a text book (1.8.36, laid out again in 1.8.38): one row at the bottom right of the reader, the text size
// buttons A− 100% A+ first and the font menu to their right, against the right edge; no "Font" word before the menu; the menu drawn dark like the buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
import { withColors } from './theme-css.mjs';
const css = withColors(fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'));
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');

test('the size buttons come first, then the menu; no label and no word "Font"', () => {
  const control = /<div class="reader-text-control" id="reader-text-control" hidden>(.*?<\/select>)<\/div>/.exec(html)?.[1];
  assert.ok(control, 'the control is there');
  assert.ok(control.startsWith('<div class="reader-text-size" aria-label="Text Size"><button class="reader-zoom-button" id="reader-text-smaller" title="Decrease Text Size">A−</button><output id="reader-text-size-value">100%</output><button class="reader-zoom-button" id="reader-text-larger" title="Increase Text Size">A+</button></div><select class="reader-font-select" id="reader-font-select" aria-label="Text Font" title="Text Font"><option value="Georgia, serif">Georgia</option>'), 'the size buttons first, then the menu, which says what it is to a screen reader and on pointing');
  assert.ok(control.endsWith('</select>'), 'and nothing after the menu');
  assert.ok(!html.includes('reader-font-label') && !/<span>Font<\/span>/.test(html), 'no label, no word');
  for (const font of ['Georgia, serif', 'Arial, sans-serif', 'Verdana, sans-serif', 'Tahoma, sans-serif', "'Times New Roman', serif"]) assert.ok(control.includes('<option value="' + font + '">'), font);
});

test('one row against the right edge, the buttons left of the menu, which is drawn like them', () => {
  assert.ok(css.includes('.reader-text-control{display:flex;align-items:center;justify-content:flex-end;gap:10px;white-space:nowrap}.reader-text-control[hidden]{display:none}'), 'a row at the right');
  assert.ok(css.includes('.reader-text-size{display:flex;align-items:center;gap:4px}'), 'the buttons in a row');
  assert.ok(css.includes('.reader-font-select{height:24px;max-width:150px;padding:0 6px;border:1px solid #ffffff44;border-radius:6px;background:#11182052;color:#ffffff;color-scheme:dark;font:inherit;font-size:12px;cursor:pointer}'), 'the menu looks like the buttons (same height, border and background as .reader-zoom-button)');
  assert.ok(css.includes('.reader-zoom-button{border:1px solid #ffffff44;background:#11182052;color:#ffffff;border-radius:6px;width:25px;height:24px;'), 'which look like this');
  assert.ok(css.includes('.reader-font-select option{background:#151a20;color:#ffffff}'), 'and its list is dark too');
});

test('the reader still reads the font from the menu and shows the control for a text book only', () => {
  assert.ok(reader.includes("const font=$('reader-font-select').value||'Georgia, serif';"));
  assert.ok(reader.includes("$('reader-text-control').hidden=!isReflowableText();"));
  assert.ok(readme.includes('has the text size buttons, A− 100% A+, and to their right the font menu (Georgia, Arial, Verdana, Tahoma, Times New Roman - the word "Font" that stood before it is gone), one row against the right edge'));
});
