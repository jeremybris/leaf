// Run with: node --test
// The reader's "Show contents" button (three lines) is shown only when the book has contents: syncContentsButton of src/renderer/reader.js run on a stand-in for the panel, and how it is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');
function functionSource(name) {
  const start = reader.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is there');
  let depth = 0, i = reader.indexOf('{', reader.indexOf(')', start)), quote = null;
  for (; i < reader.length; i++) {
    const c = reader[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return reader.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}
function world() {
  const toc = { children: [{ tagName: 'BUTTON', id: 'reader-toc-close' }] }, toggle = { hidden: false }, classes = new Set(['toc-open']);
  const reader = { classList: { remove: name => classes.delete(name), contains: name => classes.has(name) } };
  const $ = id => ({ toc, 'reader-toc-toggle': toggle, reader })[id];
  const sync = new Function('$', functionSource('syncContentsButton') + '\nreturn syncContentsButton;')($);
  return { toc, toggle, classes, sync, add: (tag, id = '') => toc.children.push({ tagName: tag, id }) };
}

test('the button is hidden while the panel has nothing but its close button or headings, shown as soon as there is an entry, hidden again when the entries go', () => {
  const w = world(); w.sync(); assert.equal(w.toggle.hidden, true, 'a book that is still opening, or has no contents'); assert.equal(w.classes.has('toc-open'), false, 'and the empty panel is not left open');
  w.add('H3'); w.sync(); assert.equal(w.toggle.hidden, true, 'a heading alone is not contents');
  w.add('BUTTON'); w.sync(); assert.equal(w.toggle.hidden, false, 'one entry (an EPUB chapter, a PDF outline row, a chapter found in the text)');
  w.classes.add('toc-open'); w.sync(); assert.equal(w.classes.has('toc-open'), true, 'an open panel with entries is left open');
  w.toc.children.length = 1; w.sync(); assert.equal(w.toggle.hidden, true, 'another book: the panel is emptied'); assert.equal(w.classes.has('toc-open'), false);
});

test('wired: the button starts hidden, follows the panel by itself (every way it is filled), and the CSS lets hidden win', () => {
  assert.ok(html.includes('<button class="reader-button" id="reader-toc-toggle" title="Show Contents" hidden>☰</button>'));
  assert.ok(reader.includes("syncContentsButton();new MutationObserver(syncContentsButton).observe($('toc'),{childList:true});"), 'it follows the panel');
  assert.ok(reader.includes("$('toc').replaceChildren($('reader-toc-close'));"), 'a book that is opened or left empties the panel (and so hides the button)');
  assert.ok(css.includes('.reader-toc-return[hidden],.reader-button[hidden]{display:none}'));
  assert.ok(readme.includes('"Show Contents" button (the three lines in the top bar) is shown only when the book has contents (1.8.62)'));
});
