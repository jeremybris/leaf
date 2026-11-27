// Run with: node --test
// The "Library is ready" bubble at the bottom left of the sidebar is not shown any more. Its elements stay in the page and what fills them still does (the host connection's state, the library's folder), so nothing that reads them breaks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');

test('the bubble is hidden in the page, whatever the sidebar does (collapsed, hovered, focused), and nothing else of the sidebar bottom changed', () => {
  assert.match(html, /<div class="side-bottom"><div class="health" hidden><span class="health-dot"><\/span><span id="health-text">Library is ready\.<\/span><small id="library-path">Choose a book folder to begin\.<\/small><\/div><\/div>/, 'hidden, with the same elements, and nothing under it (the Sharing & settings button moved into Settings in 1.9.43)');
  assert.match(css, /\.health\[hidden\],\.sidebar:hover \.health\[hidden\],\.sidebar:focus-within \.health\[hidden\]\{display:none !important\}/, 'no rule of the sidebar can show it again');
});
test('what fills the bubble still does (nothing was deleted: the elements are there to be read)', () => {
  assert.ok(src.includes("text=$('health-text');") && src.includes("text.textContent=!isLocalApp||!host?.saved?'Library is ready.':host.status==='connected'?'Connected to '+host.name+'.':"), 'the host connection state');
  assert.ok(src.includes("$('library-path').textContent = state.libraryLabel || state.libraryPath || 'Choose a book folder to begin.';"), 'the library folder');
  assert.ok(html.includes('id="health-text"') && html.includes('id="library-path"'));
});
test('the README does not describe the bubble', () => { assert.doesNotMatch(readme, /Library is ready\./); });
