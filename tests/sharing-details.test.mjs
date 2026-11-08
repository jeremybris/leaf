// Run with: node --test
// Sharing & settings: the three boxes under the pairing PIN (home network, Windows Firewall, over the internet) are folded under an arrow button right of the PIN.
// (lab/t167-sharing-details.cjs opens and folds them with real clicks.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
const render = src.slice(src.indexOf('function renderNetworkInfo() {'), src.indexOf('function renderLibraryLists()'));

test('the arrow is on the PIN\'s line, the three rows are in the folded container, and the state is kept while the window is drawn again', () => {
  assert.ok(render.includes('<div class="network-pin-line"><span class="network-pin">'), 'the PIN has a line of its own');
  assert.ok(render.includes(".querySelector('.network-pin-line').appendChild(makeDetailsToggle(details));box.appendChild(details);"), 'the arrow after the PIN, the container after them');
  assert.ok(render.includes("details.hidden=!sharingDetailsOpen;"), 'folded at first, as it was left when drawn again');
  assert.equal((render.match(/details\.appendChild\(/g) || []).length, 3, 'the three rows go in the container');
  assert.ok(!/box\.appendChild\((row|sharingRow)/.test(render), 'none of them is put on the window outside it');
  assert.ok(src.includes("let sharingDetailsOpen=false;") && src.includes("button.onclick=()=>{sharingDetailsOpen=!sharingDetailsOpen;sync();};"));
  assert.ok(src.includes("button.setAttribute('aria-expanded',sharingDetailsOpen?'true':'false')"), 'a screen reader is told');
  assert.ok(css.includes('.network-details-toggle[aria-expanded="true"] svg{transform:rotate(90deg)}'), 'right when folded, down when open');
  assert.ok(css.includes('.network-details[hidden]{display:none}'));
});
