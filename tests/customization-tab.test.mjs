// Run with: node --test
// Settings > Customization (1.9.14): the tab, its panel, the Default Colors button at the bottom left of the dialog, the wiring in src.js (what the other tests pin stays as it was),
// and the draft (what is chosen but not saved yet). The colour engine itself (theme.js) has its own tests; this file only uses its contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createColorDraft, wireCustomizationTab } from '../src/renderer/customization-tab.js';
import * as theme from '../src/renderer/theme.js';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), src = read('../src/renderer/src.js'), tab = read('../src/renderer/customization-tab.js');
const dialog = html.slice(html.indexOf('id="library-settings-backdrop"'), html.indexOf('id="library-settings-save"'));
const panel = (() => { const start = dialog.indexOf('data-panel="customization"'), end = dialog.indexOf('</section>', start); return dialog.slice(start, end); })();

test('the tab: "Customization", right of Convert (Clean Up follows it since 1.9.22), made like the others', () => {
  assert.ok(dialog.includes('<button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="customization" id="settings-tab-customization" aria-controls="settings-panel-customization">Customization</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="pdftools" id="settings-tab-pdftools" aria-controls="settings-panel-pdftools">PDF Tools</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="convert" id="settings-tab-convert" aria-controls="settings-panel-convert">Convert</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="cleanup"'), 'followed by Convert (it moved there in 1.9.46) and Clean Up (1.9.22)');
  assert.ok(dialog.indexOf('data-tab="metadata"') < dialog.indexOf('data-tab="customization"') && dialog.indexOf('data-tab="customization"') < dialog.indexOf('data-tab="convert"'))   // (Convert follows it since 1.9.46);
});
test('the panel: after the Convert panel, above the buttons; no nested <section>, no "?" circles, the places the page script fills', () => {
  assert.match(panel, /^data-panel="customization" id="settings-panel-customization" role="tabpanel" aria-labelledby="settings-tab-customization" hidden>/);
  assert.ok(!panel.includes('<section') && !panel.includes('settings-help'), 'the Settings tests cut panels at the first </section> and count the "?" circles');
  for (const piece of ['id="cz-groups"', 'id="cz-preview" aria-hidden="true"', 'id="cz-message" role="status" aria-live="polite"']) assert.ok(panel.includes(piece), piece);
  assert.ok(dialog.indexOf('data-panel="convert"') < dialog.indexOf('data-panel="customization"') && dialog.indexOf('data-panel="customization"') < dialog.indexOf('settings-actions'));
  for (const bad of ['settings-actions', 'minimize-to-tray', 'start-on-login', 'metadata-covers', 'metadata-key-', 'open-metadata-log']) assert.ok(!panel.includes(bad), bad + ' is not in this panel');
  const ids = [...panel.matchAll(/ id="([^"]+)"/g)].map(match => match[1]); assert.equal(ids.length, new Set(ids).size, 'no id twice');
});
test('the footer: Default Colors at the left (after the metadata group), then Cancel and Save, which stay as they were; shown with this tab only', () => {
  assert.ok(html.includes('<button class="btn secondary settings-default-colors" id="default-colors" type="button" title="Give every color back to the one Leaf came with. Nothing is kept until you press Save." hidden>Default Colors</button><button class="btn secondary" id="library-settings-cancel">Cancel</button><button class="btn" id="library-settings-save">Save</button></div>'));
  assert.ok(html.indexOf('id="metadata-tools"') < html.indexOf('id="default-colors"') && html.indexOf('id="default-colors"') < html.indexOf('id="library-settings-cancel"'));
  assert.equal(html.split('id="library-settings-save"').length, 2, 'one Save');
  assert.ok(css.includes('.settings-default-colors{margin-right:auto}') && css.includes('.settings-default-colors[hidden]{display:none}'), 'pushed to the left, and the hidden attribute still hides it');
  assert.ok(src.includes("syncMetadataButton(lastMetadataStatus);colours?.show(settingsTab==='customization');"), 'shown on its tab only, next to the line that shows the metadata group');
  assert.ok(src.includes("$('metadata-tools').hidden=settingsTab!=='metadata'||!isLocalApp;syncMetadataButton(lastMetadataStatus);"), 'the pinned text of that line is whole');
});
test('src.js: the tab is in the cycle, the colours are saved FIRST (before the early exit and before the other saves), Cancel and the cross put the page back, Settings opens with the saved colours', () => {
  assert.ok(src.includes("import { wireCustomizationTab } from './customization-tab.js';"));
  assert.ok(src.includes("const SETTINGS_TABS=['library','application','sharing','metadata','customization','pdftools','convert','cleanup'];let settingsTab='library';"));
  assert.ok(src.includes("colours=wireCustomizationTab({request,toast,isLocal:isLocalApp,reveal:()=>showSettingsTab('customization')});"));
  const save = src.slice(src.indexOf('async function saveLibrarySettings(){'), src.indexOf('function applySavedDuplicates'));
  assert.ok(save.indexOf('kept=await saveColours();') > 0 && save.indexOf('kept=await saveColours();') < save.indexOf('if(metadataSettingsChanged())'), 'before the metadata, startup, tray and library saves');
  assert.ok(save.indexOf('kept=await saveColours();') < save.indexOf('if(!trayChanged&&'), 'so that a change of colours alone is not thrown away by the "nothing changed" exit');
  assert.ok(save.includes("const locked=[$('library-settings-save'),$('library-settings-cancel'),$('library-settings-close')].filter(Boolean);for(const button of locked)button.disabled=true;"), 'Cancel and the cross cannot close the dialog while the colours are on their way');
  assert.ok(save.includes("finally{for(const button of locked)button.disabled=false;$('library-settings-save').textContent='Save';}if(!kept||!$('library-settings-backdrop').classList.contains('open'))return;"), 'and a dialog that was closed meanwhile (Escape) saves nothing else');
  assert.ok(!/settingsDraftChangesLibrary\(\)\{[^}]*colours/.test(src), 'colours are not part of the library draft (a library save sends the page back to Home)');
  assert.ok(src.includes("$('library-settings-backdrop').classList.remove('open');colours?.cancel();resetLibraryDraft();"), 'Cancel, the cross and the closing after Save');
  assert.ok(src.includes("$('open-next-book').checked=nextBookEnabled();colours?.open();fillMetadataSettings();fillUpdateSettings();showSettingsTab(settingsTab);"), 'the draft is the saved colours when Settings opens');
  assert.ok(src.includes("async function saveColours(){const done=await colours.save();if(done.ok){if(done.changed)toast('Colors saved.');return true;}if(done.error)toast(done.error);else if(done.blocked)toast('Some colors would be hard to read, so nothing was saved. See the Customization tab.');return false;}"), 'a refused Save says so wherever the person is');
});
test('the page script: nothing is sent before Save, the preview is one write per frame into the one #leaf-theme style, a late event after closing does nothing', () => {
  assert.equal([...tab.matchAll(/request\(/g)].length, 2, 'two requests in the whole module, both the PUT of the colours: Save, and the quiet one that keeps colours another way of working them out had saved');
  assert.equal([...tab.matchAll(/request\(SAVE_URL, \{ method: 'PUT'/g)].length, 2);
  assert.ok(tab.includes("request(SAVE_URL, { method: 'PUT'") && tab.includes("const SAVE_URL = '/api/settings/theme';"));
  assert.ok(tab.includes('requestAnimationFrame(apply)') && tab.includes('cancelAnimationFrame(frame)'), 'one write per frame, and a queued frame is cancelled when the dialog closes');
  assert.ok(tab.includes("const live = handler => (...args) => { if (dialogOpen) handler(...args); };"), 'an event of the colour window that arrives after Cancel is ignored');
  assert.ok(tab.includes("inflight = run().finally(() => { inflight = null; });") && tab.includes("return Promise.resolve({ ok: false, busy: true });"), 'the second click on Save while the first is on its way does nothing');
  assert.ok(!/localStorage|sessionStorage/.test(tab), 'the colours are not kept in the page');
});
test('a window that is not the app (a browser on another computer) has no tab, no panel and no Default Colors button', () => {
  const gone = []; const fake = { getElementById: id => ({ remove: () => gone.push(id) }) };
  assert.equal(wireCustomizationTab({ request() {}, toast() {}, isLocal: false, document: fake }), null);
  assert.deepEqual(gone.sort(), ['default-colors', 'settings-panel-customization', 'settings-tab-customization']);
  assert.equal(wireCustomizationTab({ request() {}, toast() {}, isLocal: true, document: { getElementById: () => null } }), null, 'no panel in the page: nothing to wire');
});

test('the draft: what is chosen is held apart from what is saved; choosing the colour a role would have anyway is no change; Default Colors, Cancel and Reset', () => {
  const role = id => theme.ROLES.find(item => item.id === id);
  const draft = createColorDraft(theme, {});
  assert.equal(draft.dirty(), false); assert.deepEqual(draft.colors, {});
  assert.equal(draft.set('bg', '#3273c3'), true); assert.equal(draft.dirty(), true); assert.deepEqual(draft.colors, { bg: '#3273c3' });
  assert.equal(draft.set('bg', '#3273C3'), false, 'the same colour in capitals: nothing changed');
  assert.equal(draft.set('bg', role('bg').def), true); assert.equal(draft.dirty(), false, 'moved back to the default: not a change');
  assert.equal(draft.set('nonsense', '#ffffff'), false); assert.equal(draft.set('bg', 'blue'), false); assert.equal(draft.set('bg', '#12345'), false, 'only six digits, or three');
  draft.set('bg', 'abc'); assert.equal(draft.colors.bg, '#aabbcc', 'three digits are doubled, the # is optional');
  const derivedSide = draft.effective().side; assert.notEqual(derivedSide, role('side').def, 'a role that is not set follows the background');
  assert.equal(draft.set('side', role('side').def), true); assert.equal(draft.colors.side, role('side').def, 'the Left menu pinned to its old colour while the background changed is kept');
  assert.equal(draft.clear('side'), true); assert.equal(draft.clear('side'), false);
  draft.revert(); assert.deepEqual(draft.colors, {}, 'Cancel');
  draft.set('accent', '#ff0000'); draft.commit(draft.colors); assert.equal(draft.dirty(), false); assert.deepEqual(draft.saved, { accent: '#ff0000' });
  assert.equal(draft.reset(), true); assert.deepEqual(draft.colors, {}); assert.equal(draft.dirty(), true, 'Default Colors is a change until Save');
  assert.deepEqual(draft.saved, { accent: '#ff0000' }, 'and the saved colours are untouched until then');
  draft.revert(); assert.deepEqual(draft.colors, { accent: '#ff0000' });
  assert.equal(createColorDraft(theme, { bg: role('bg').def }).dirty(), false, 'a saved override equal to the default is no override');
});
test('the contrast guard of Save: text on its own background below 3 to 1 is a blocking problem; the defaults have none', () => {
  const draft = createColorDraft(theme, {});
  assert.deepEqual(draft.problems(), []);
  draft.set('text', theme.ROLES.find(item => item.id === 'bg').def);
  assert.ok(draft.problems().some(problem => problem.blocking && problem.roles.includes('text') && problem.roles.includes('bg')));
});

test('review fixes: an error in the hex box is drawn as an error, the Reset buttons begin with their visible word, the dialog scrolls with room for its sticky sample and footer', () => {
  assert.ok(tab.includes("const changed = (from, text = '', bad = false) => { source = from; note = text; noteBad = bad; schedule(); };"));
  assert.ok(tab.includes("else changed(null, 'A color is six hex digits, for example ' + role.def + '.', true); };"), 'the hex box says what a colour is, as an error');
  assert.ok(tab.includes("message.classList.toggle('bad', found.length > 0 || (!!note && noteBad)); message.classList.toggle('ok', !found.length && !!note && !noteBad);"));
  assert.ok(tab.includes("'aria-label': 'Reset ' + role.label + (role.follows.length ? ' (back to automatic)' : ' (back to the default)'),"), 'label in name: voice control says "click Reset"');
  assert.ok(css.includes('#library-settings-backdrop.customizing .dialog{scroll-padding:112px 0 100px}'), 'a focused control or the message is scrolled clear of the sample and the footer');
});
