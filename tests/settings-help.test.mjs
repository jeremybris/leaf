// Run with: node --test
// The "?" beside a setting (1.8.40): Settings > Application (Minimize to Tray, Start Leaf on Startup, Local language model for summaries, Voices for
// the voice reader) and Settings > Metadata (the catalogues' cover art, asking the shop sites about every book) each have a ring with a question mark
// directly right of their words; pointing at it shows the setting's description in a panel, a right click (or a click) pins the panel open, and the
// paragraph that stood beneath each setting is gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { placeTip, wireSettingsHelp } from '../src/renderer/settings-help.js';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
import { withColors } from './theme-css.mjs';
const css = withColors(fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'));
const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');

test('the panel goes under the "?", at its left edge; it is pulled left at the window\'s edge and goes above when there is no room below', () => {
  const view = { width: 1440, height: 900 };
  assert.deepEqual(placeTip({ left: 540, top: 240, bottom: 258 }, { width: 380, height: 160 }, view), { left: 540, top: 266, width: 380, placement: 'below' });
  assert.deepEqual(placeTip({ left: 1300, top: 240, bottom: 258 }, { width: 380, height: 160 }, view), { left: 1050, top: 266, width: 380, placement: 'below' }, 'pulled left to stay in the window');
  assert.deepEqual(placeTip({ left: 540, top: 820, bottom: 838 }, { width: 380, height: 160 }, view), { left: 540, top: 652, width: 380, placement: 'above' }, 'no room below: above');
  assert.deepEqual(placeTip({ left: 540, top: 60, bottom: 78 }, { width: 380, height: 860 }, view), { left: 540, top: 86, width: 380, placement: 'below' }, 'room neither way: below, where it can be scrolled');
  assert.deepEqual(placeTip({ left: 2, top: 240, bottom: 258 }, { width: 380, height: 160 }, { width: 300, height: 900 }), { left: 10, top: 266, width: 280, placement: 'below' }, 'a narrow window: the panel narrows to fit');
});

// A small page: the "?" buttons, their texts, the panel, and the events the wiring listens for.
function page() {
  const listeners = new Map(), on = (node, type, handler) => { const key = node.id + ':' + type; listeners.set(key, handler); };
  const node = (id, extra = {}) => ({ id, hidden: false, attrs: {}, dataset: {}, style: {}, innerHTML: '', textContent: '', listeners, addEventListener(type, handler) { on(this, type, handler); }, setAttribute(name, value) { this.attrs[name] = value; }, getAttribute(name) { return this.attrs[name]; }, getBoundingClientRect() { return this.rect || { left: 500, top: 200, bottom: 218, right: 518, width: 18, height: 18 }; }, contains: () => false, closest: () => null, ...extra });
  const texts = { 'help-a': node('help-a', { innerHTML: 'What A does' }), 'help-b': node('help-b', { innerHTML: 'What B does, with <span id="live">now</span>' }) };
  const a = node('qa', { dataset: { help: 'help-a' } }), b = node('qb', { dataset: { help: 'help-b' } }), tip = node('tip', { hidden: true, offsetWidth: 380, offsetHeight: 160, rect: { left: 0, top: 0, width: 380, height: 160 } });
  const root = node('root', { querySelectorAll: () => [a, b] });
  const doc = { getElementById: id => texts[id] || null, addEventListener(type, handler) { listeners.set('doc:' + type, handler); } };
  const win = { innerWidth: 1440, innerHeight: 900, addEventListener(type, handler) { listeners.set('win:' + type, handler); } };
  const api = wireSettingsHelp(root, tip, { document: doc, window: win });
  const fire = (key, event = {}) => listeners.get(key)({ preventDefault() { event.prevented = true; }, stopPropagation() { event.stopped = true; }, target: { closest: () => null }, ...event });
  return { api, a, b, tip, texts, fire };
}

test('pointing at a "?" shows its words below it; moving away hides them; a right click keeps them until a click elsewhere or Escape', () => {
  const p = page();
  p.fire('qa:mouseenter'); assert.equal(p.tip.hidden, false); assert.equal(p.tip.innerHTML, 'What A does'); assert.equal(p.tip.style.top, '226px'); assert.equal(p.tip.style.left, '500px'); assert.equal(p.a.attrs['aria-expanded'], 'true'); assert.equal(p.b.attrs['aria-expanded'], 'false');
  p.fire('qa:mouseleave'); assert.equal(p.tip.hidden, true); assert.equal(p.a.attrs['aria-expanded'], 'false'); assert.equal(p.api.isShown(), null);
  const right = {}; p.fire('qa:contextmenu', right); assert.equal(right.prevented, true, 'no browser menu'); assert.equal(p.tip.hidden, false); assert.equal(p.api.isPinned(), true);
  p.fire('qa:mouseleave'); assert.equal(p.tip.hidden, false, 'pinned: stays when the pointer leaves');
  p.fire('qb:mouseenter'); assert.equal(p.tip.innerHTML, 'What A does', 'pinned: another "?" does not take it over by pointing');
  p.fire('doc:pointerdown', { target: { closest: () => null } }); assert.equal(p.tip.hidden, true); assert.equal(p.api.isPinned(), false, 'a click elsewhere lets go');
  p.fire('qb:contextmenu', {}); assert.equal(p.tip.innerHTML, 'What B does, with <span id="live">now</span>', 'the words as they are now, live spans and all');
  const esc = { key: 'Escape' }; p.fire('doc:keydown', esc); assert.equal(p.tip.hidden, true); assert.equal(esc.stopped, true, 'Escape closes the panel, not the dialog');
  p.fire('qa:contextmenu', {}); p.fire('qa:contextmenu', {}); assert.equal(p.tip.hidden, true, 'a second right click on the same "?" closes it');
  const click = {}; p.fire('qa:click', click); assert.equal(click.prevented, true); assert.equal(p.tip.hidden, false, 'a click pins it too');
  p.fire('qa:focus'); p.fire('qa:blur'); assert.equal(p.tip.hidden, false, 'pinned: the keyboard leaving does not close it'); p.api.hide(); p.fire('qa:focus'); assert.equal(p.tip.hidden, false, 'the keyboard reaching a "?" shows its words'); p.fire('qa:blur'); assert.equal(p.tip.hidden, true);
});

test('wired: sixteen settings have their "?", each naming the words that stood beneath the setting; the paragraphs beneath are gone; one panel for all', () => {
  const dialog = html.slice(html.indexOf('id="library-settings-backdrop"'), html.indexOf('id="settings-help-tip"'));
  const helps = [...dialog.matchAll(/<button type="button" class="settings-help" data-help="([^"]+)" aria-label="What &quot;([^"]+)&quot; does" aria-expanded="false" title="">\?<\/button>/g)].map(match => [match[1], match[2]]);
  assert.deepEqual(helps, [['help-auto-colorize', 'Automatically Color Black-and-White Books'], ['help-favorite-work', 'Work on Favorite Books in the Background'], ['help-use-gpu', 'Use the Graphics Card'], ['help-minimize-to-tray', 'Minimize to Tray'], ['help-start-on-login', 'Start Leaf on Startup'], ['help-open-next-book', 'Open the Next Book of a Collection'], ['help-animations', 'Animations'], ['help-settings-model', 'Local Language Model for Summaries'], ['help-settings-voices', 'Voices for the Voice Reader'], ['help-settings-colorizer', 'Colorization of Black-and-White Comics'], ['help-metadata-covers', "Use the Catalogs' Cover Art"], ['help-metadata-all-shops', 'Ask the Shop Sites About Every Book'], ['help-metadata-keys', 'Sources That Need a Key'], ['help-metadata-google', 'Google Books'], ['help-metadata-hardcover', 'Hardcover'], ['help-metadata-comicvine', 'ComicVine'], ['help-share-library', 'Share This Library'], ['remote-connect-note', 'Connect to a Library'], ['help-metadata-search', 'Search for Metadata']]);
  for (const [id] of helps) assert.match(dialog, new RegExp('<div class="settings-help-text" id="' + id + '" hidden>[^<]{80,}'), id + ' has its words');
  assert.ok(dialog.includes('<span>Minimize to Tray</span><button type="button" class="settings-help" data-help="help-minimize-to-tray"') && dialog.includes('<span>Start Leaf on Startup</span><button type="button" class="settings-help" data-help="help-start-on-login"'), 'directly right of the words');
  assert.ok(dialog.includes('<h4 class="settings-model-heading">Local Language Model for Summaries<button type="button" class="settings-help" data-help="help-settings-model"') && dialog.includes('<h4 class="settings-model-heading">Voices for the Voice Reader<button type="button" class="settings-help" data-help="help-settings-voices"'), 'in the headings');
  assert.ok(dialog.includes('Not a Cover</span><button type="button" class="settings-help" data-help="help-metadata-covers"') && dialog.includes('Do Not Know</span><button type="button" class="settings-help" data-help="help-metadata-all-shops"'), 'and on the Metadata tab');
  const keys = dialog.slice(dialog.indexOf('data-panel="metadata"'), dialog.indexOf('id="open-metadata-log"'));
  assert.ok(keys.includes('<h4 class="settings-keys-heading">Sources That Need a Key<button type="button" class="settings-help" data-help="help-metadata-keys"'), 'directly right of "Sources that need a key"');
  for (const [id, name] of [['google', 'Google Books'], ['hardcover', 'Hardcover'], ['comicvine', 'ComicVine']]) assert.ok(keys.includes('<b>' + name + '</b><button type="button" class="settings-help" data-help="help-metadata-' + id + '"'), 'directly right of ' + name);
  assert.ok(!keys.includes('settings-key-note') && !keys.includes('settings-tray-note">Three of the sources'), 'none of the four descriptions stands beneath its text any more');
  assert.ok(/id="help-metadata-keys" hidden>Three of the sources only answer with a key/.test(keys) && /id="help-metadata-google" hidden>Google no longer answers look-ups that come without a key\./.test(keys) && /id="help-metadata-hardcover" hidden>A modern alternative to Goodreads/.test(keys) && /id="help-metadata-comicvine" hidden>Comic book issues, volumes and covers/.test(keys), 'each "?" holds the words that stood beneath its text');
  assert.ok(dialog.includes('<div class="settings-help-text" id="help-settings-model" hidden>The ⓘ beside a book\'s title in the reader summarizes the page, the section or the chapter on this computer, without the internet. With the local language model downloaded, the model writes the summary; without it, Leaf picks the key sentences of the text. The model is <span id="settings-model-name">'), 'the model\'s words keep the spans the page writes its name and size into');
  const notes = [...dialog.matchAll(/settings-tray-note">([^<]{0,40})/g)].map(match => match[1]);
  assert.ok(notes.every(note => !/^When this is checked|^The ⓘ beside|^The speaker button|^The cover Leaf makes|^A book is looked up/.test(note)), 'none of the six paragraphs is still beneath its setting: ' + JSON.stringify(notes));
  assert.ok(html.includes('<div class="settings-help-tip" id="settings-help-tip" role="tooltip" hidden></div>'), 'the one panel');
  assert.ok(src.includes("import { wireSettingsHelp } from './settings-help.js';") && src.includes("settingsHelp=wireSettingsHelp(document.querySelector('#library-settings-backdrop .dialog'),$('settings-help-tip'));"), 'wired with the tabs');
  assert.ok(src.includes("function showSettingsTab(name){settingsHelp?.hide();") && src.includes("function cancelLibrarySettings(){settingsHelp?.hide();"), 'the panel goes with a change of tab and with the dialog');
  assert.ok(css.includes('.settings-help{flex:none;display:inline-grid;place-items:center;width:18px;height:18px;margin-left:2px;padding:0;border:1.5px solid #8fa39a;border-radius:50%;') && css.includes('.settings-help-tip{position:fixed;z-index:60;max-width:380px;'), 'a ring, and a panel above the dialog');
  assert.ok(css.includes('.settings-model-heading{display:flex;align-items:center;gap:10px}'), 'the heading keeps its "?" beside its words');
});
