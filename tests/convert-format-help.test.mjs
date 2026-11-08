import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { formatHelpHtml, formatInfoIds } from '../src/renderer/format-info.js';
const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8'), tab = fs.readFileSync(new URL('../src/renderer/convert-tab.js', import.meta.url), 'utf8');
const formats = require_formats();
function require_formats() { const text = fs.readFileSync(new URL('../src/main/convert/formats.cjs', import.meta.url), 'utf8'); return [...text.matchAll(/^\s{2}(\w+): \{ label: '([^']+)', extensions/gm)].map(match => [match[1], match[2]]); }

test('1.9.82: every format of the Convert tab has its description, with what it can do and how it compares with the formats like it', () => {
  assert.deepEqual(formats.map(item => item[0]).sort(), [...formatInfoIds()].sort(), 'the formats of the converter and the described formats are the same');
  const labels = Object.fromEntries(formats);
  for (const [id, label] of formats) {
    const text = formatHelpHtml(id, labels);
    assert.ok(text.includes('<strong>' + label.replace(/&/g, '&amp;') + '</strong>') || text.includes('<strong>'), id);
    assert.ok(text.includes('What it can do') && text.includes('Compared with similar formats'), id + ' has both parts');
    assert.ok((text.match(/<li>/g) || []).length >= 5, id + ' says several things');
    assert.ok(!/<script|onerror|\$\{/.test(text), id);
  }
  assert.equal(formatHelpHtml('nonsense'), '');
  assert.ok(formatHelpHtml('epub').includes('<b>MOBI (.mobi)</b>') && formatHelpHtml('kepub').includes('<b>EPUB (.epub)</b>'), 'the formats compared with are named');
});

test('1.9.82: a "?" stands beside each of the two format menus and shows the words of the format selected in it', () => {
  assert.ok(html.includes('<select id="convert-from"></select></label><button type="button" class="settings-help convert-help" data-help="help-convert-from"'), 'beside the format to convert from');
  assert.ok(html.includes('<select id="convert-to"></select></label><button type="button" class="settings-help convert-help" data-help="help-convert-to"'), 'beside the format to convert to');
  assert.ok(html.includes('<div class="settings-help-text" id="help-convert-from" hidden></div><div class="settings-help-text" id="help-convert-to" hidden></div>'));
  assert.ok(tab.includes("el('help-convert-from').innerHTML = formatHelpHtml(el('convert-from').value, labels); el('help-convert-to').innerHTML = formatHelpHtml(el('convert-to').value, labels);"), 'redrawn with the menus');
  assert.ok(tab.indexOf("el('help-convert-from').innerHTML") > tab.indexOf("fillSelect(el('convert-to')"), 'after the menus are filled');
});
