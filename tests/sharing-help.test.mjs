// Run with: node --test
// Sharing & settings: the descriptions of "Share this library" and "Connect to a library" (and, until 1.9.22, "Local network only") are behind a "?" (the same "?" and panel as in Settings), not written on the window.
// (lab/t166-sharing-help.cjs points at and clicks on the real ones.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
const dialog = html.slice(html.indexOf('data-panel="sharing"'), html.indexOf('data-panel="cleanup"'));   // (the Sharing tab of Settings since 1.9.43)

test('each of the two has a "?" right after its words and a hidden description it names; the descriptions are not on the window any more', () => {
  const pairs = [['Share this library</span>', 'help-share-library'], ['CONNECT TO A LIBRARY', 'remote-connect-note']];
  for (const [words, id] of pairs) {
    assert.ok(dialog.includes(words + '<button type="button" class="settings-help" data-help="' + id + '"'), '"?" for ' + id + ' directly after its words');
    assert.ok(new RegExp('<div class="settings-help-text" id="' + id + '" hidden>[^<]{80,}</div>').test(dialog), id + ' is a hidden description');
  }
  assert.ok(dialog.includes('<div class="settings-help-text" id="help-share-library" hidden>Turn on sharing so other computers can stream and download the books in this library. Leaf chooses the connection by itself: while a computer on your home network is connected, everything stays on your home network and Leaf does not ask your router to open a port, look up your public address, or answer anything outside your home network; when none is, Leaf also asks your router to open a port (when it allows it), so a computer away from home can connect over the internet.</div>'));
  assert.ok(!dialog.includes('network-local-note') && !dialog.includes('Local network only'), 'there is no third "?" for a Local network only option any more (1.9.23)');
  assert.ok(!/<p class="muted[^"]*"[^>]*>(Turn on sharing|Tick this to keep|Show the books of a library)/.test(dialog), 'no paragraph of them is left');
  assert.ok(dialog.includes('<div class="eyebrow eyebrow-help">CONNECT TO A LIBRARY'));
});

test('the page keeps writing the words that follow the option into the descriptions, and wires the "?" of this window like the ones of Settings', () => {
  assert.ok(src.includes("$('remote-connect-note').textContent='Show the books of a library shared from another computer here"), 'the words about the connection still go to the description of "Connect to a library"');
  assert.ok(!src.includes('#network-backdrop') && src.includes("settingsHelp=wireSettingsHelp(document.querySelector('#library-settings-backdrop .dialog'),$('settings-help-tip'));"), 'the "?" of the Sharing tab are the ones of the Settings window');
});
