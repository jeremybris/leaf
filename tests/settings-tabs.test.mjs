// Run with: node --test
// Settings is six tabs — Convert (1.8.75), Library, Application, Metadata, Customization (1.9.14), Clean Up (1.9.22) — each holding what it held before the split, and the
// Application tab has "Start Leaf on Startup", off by default, which registers Leaf with Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
const dialog = html.slice(html.indexOf('id="library-settings-backdrop"'), html.indexOf('id="library-settings-save"'));
const panel = name => { const start = dialog.indexOf('data-panel="' + name + '"'); assert.ok(start > 0, name + ' panel'); const end = dialog.indexOf('</section>', start); return dialog.slice(start, end); };

test('seven tabs at the top, in this order, Library first and shown, Customization (right of Convert, since 1.9.14), Sharing (1.9.43) and Clean Up (since 1.9.22) last; the others hidden until chosen', () => {
  const tabs = [...dialog.matchAll(/<button class="settings-tab( active)?" role="tab" aria-selected="(true|false)"[^>]*data-tab="(\w+)"/g)].map(m => [m[3], Boolean(m[1]), m[2]]);
  assert.deepEqual(tabs, [['library', true, 'true'], ['application', false, 'false'], ['sharing', false, 'false'], ['metadata', false, 'false'], ['customization', false, 'false'], ['pdftools', false, 'false'], ['convert', false, 'false'], ['cleanup', false, 'false']]);
  assert.ok(dialog.indexOf('id="settings-tab-list"') < dialog.indexOf('data-panel="library"'), 'the tabs come before the panels');
  assert.ok(fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8').includes('.settings-tab-list{display:grid;grid-template-columns:repeat(4,max-content);'), 'the tabs are in rows of four (1.9.43): four above, three below');
  assert.match(dialog, /data-panel="library"[^>]*role="tabpanel"[^>]*>/); assert.match(dialog, /data-panel="convert"[^>]*hidden>/); assert.match(dialog, /data-panel="application"[^>]*hidden>/); assert.match(dialog, /data-panel="metadata"[^>]*hidden>/); assert.match(dialog, /data-panel="customization"[^>]*hidden>/); assert.match(dialog, /data-panel="sharing"[^>]*hidden>/); assert.match(dialog, /data-panel="cleanup"[^>]*hidden>/);
  assert.ok(dialog.indexOf('data-panel="metadata"') < dialog.indexOf('data-panel="convert"') && dialog.indexOf('data-panel="convert"') < dialog.indexOf('data-panel="customization"') && dialog.indexOf('data-panel="customization"') < dialog.indexOf('data-panel="sharing"') && dialog.indexOf('data-panel="sharing"') < dialog.indexOf('data-panel="cleanup"') && dialog.indexOf('data-panel="cleanup"') < dialog.indexOf('settings-actions'), 'the Clean Up panel stands last, like its tab, above the buttons of the dialog');
  assert.ok(src.includes("const SETTINGS_TABS=['library','application','sharing','metadata','customization','pdftools','convert','cleanup'];") && src.includes("function showSettingsTab(name)") && src.includes("tab.onclick=()=>showSettingsTab(tab.dataset.tab)"), 'a click shows its panel');
  const sheet = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  for (const name of ['library', 'application', 'metadata', 'convert', 'customization', 'sharing', 'cleanup']) assert.ok(sheet.includes('.settings-tab[data-tab="' + name + '"]{--tab-icon:url("data:image/svg+xml,'), 'a picture for the ' + name + ' tab (1.9.44)');
  assert.ok(sheet.includes('.settings-tab::before{content:"";flex:none;width:16px;height:16px;background:currentColor;'), 'drawn in the colour of the text');
  assert.ok(src.includes("event.key==='ArrowRight'") && src.includes("event.key==='ArrowLeft'"), 'the arrow keys move between the tabs');
  assert.ok(src.includes("fillMetadataSettings();fillUpdateSettings();showSettingsTab(settingsTab);"), 'opening Settings shows the tab that was open last');
  assert.ok(dialog.indexOf('</section>', dialog.indexOf('data-panel="metadata"')) < dialog.indexOf('settings-actions'), 'Cancel and Save sit below every tab');
});
test('Library: the folders, Add folder, the default reading orientation right under it, and the cache and log buttons', () => {
  const library = panel('library');
  assert.match(library, /id="add-library-folder">\+ Add Folder…<\/button><span class="settings-folder-actions-right"><span id="cache-trash-count" class="muted">0 cached items<\/span><button class="btn secondary small" id="empty-cache-trash"><span class="maintenance-icon" aria-hidden="true">🗑<\/span> Empty Deleted Library Cache<\/button><\/span><\/div><label>Default Reading Orientation for New Books<select id="default-reading-layout">/, 'the orientation is directly beneath the Add folder row, which has the cache count and button at its right (1.8.37)');
  assert.ok(library.indexOf('id="default-reading-layout"') < library.indexOf('class="settings-maintenance"'), 'and above the cache and log buttons');
  for (const piece of ['class="settings-explanation"', 'id="library-folder-list"', 'id="add-library-folder"', 'id="default-reading-layout"', 'id="empty-cache-trash"', 'id="cache-trash-count"', 'id="open-cover-scan-log"', 'id="open-reader-log"', 'id="open-leaf-folder"']) assert.ok(library.includes(piece), piece);
  for (const piece of ['minimize-to-tray', 'start-on-login', 'metadata-covers', 'metadata-key-', 'open-metadata-log']) assert.ok(!library.includes(piece), piece + ' is not on the Library tab');
});
test('Application: Minimize to Tray, then Start Leaf on Startup (off by default)', () => {
  const application = panel('application');
  assert.ok(application.indexOf('id="minimize-to-tray"') > 0 && application.indexOf('id="minimize-to-tray"') < application.indexOf('id="start-on-login"'), 'in this order');
  assert.match(application, /<input type="checkbox" id="start-on-login"><span>Start Leaf on Startup<\/span>/);
  assert.ok(!/id="start-on-login"[^>]*checked/.test(application), 'not checked in the markup');
  assert.match(application, /id="help-start-on-login" hidden>When this is checked, Leaf starts by itself when you sign in to Windows[^<]*Off by default\.<\/div>/, 'its description, behind the "?" since 1.8.40');
  for (const piece of ['library-folder-list', 'default-reading-layout', 'metadata-covers', 'metadata-key-', 'open-metadata-log', 'empty-cache-trash']) assert.ok(!application.includes(piece), piece + ' is not on the Application tab');
});
test('Metadata: the notes, the cover switch, the Amazon site, the three key sources and the match log', () => {
  const metadata = panel('metadata');
  for (const piece of ['id="metadata-covers"', 'id="metadata-amazon-domain"', 'data-source="google"', 'data-source="hardcover"', 'data-source="comicvine"', 'id="open-metadata-log"']) assert.ok(metadata.includes(piece), piece);
  for (const gone of ['data-source="aladin"', 'metadata-key-aladin', 'Aladin', 'Lubimyczytać']) assert.ok(!metadata.includes(gone), gone + ' is not offered any more');
  assert.ok(!metadata.includes('settings-subheading'), 'no "Metadata" heading inside the Metadata tab');
  for (const piece of ['library-folder-list', 'default-reading-layout', 'minimize-to-tray', 'start-on-login', 'empty-cache-trash']) assert.ok(!metadata.includes(piece), piece + ' is not on the Metadata tab');
});
test('Start Leaf on Startup: saved and loaded like the tray setting, registered with Windows, only on this computer', () => {
  assert.match(main, /metadataSettings = defaultMetadataSettings\(\), startOnLogin = false;/);
  assert.match(main, /startOnLogin = saved\.startOnLogin === true;/, 'anything but a saved true is off');
  assert.match(main, /metadataSettings, startOnLogin, favoritesPerProfile: true, openedFiles: \[\.\.\.looseBooks\.values\(\)\], lastReading, minimizeToTray, useGpu, autoColorize \}/, 'saved with the rest');
  assert.match(main, /startOnLogin: local \? startOnLogin : false,/, 'other computers are told nothing');
  assert.match(main, /web\.put\('\/api\/settings\/startup', \(req, res\) => \{\n\s*if \(!localRequest\(req\)\) return res\.status\(403\)/);
  assert.match(main, /app\.setLoginItemSettings\(\{ openAtLogin: startOnLogin, path: process\.execPath, args: \[START_HIDDEN_ARG\] \}\)/, 'the Run entry for this account');
  assert.match(main, /if \(process\.platform !== 'win32' \|\| !app\.isPackaged\) return \{ applied: false/, 'only an installed Leaf on Windows');
  assert.match(main, /createWindow\(\{ hidden: backgroundStart \}\);[^\n]*installApplicationMenu\(\); if \(!backgroundStart\) applyTray\(\); applyStartOnLogin\(\);/, 'the registration is brought in line with the setting at every start');
  assert.ok(src.includes("$('start-on-login').checked=!!state.startOnLogin;"), 'the box shows the setting when Settings opens');
  assert.ok(src.includes("if(startupWanted!==!!state.startOnLogin){try{const done=await request('/api/settings/startup',{method:'PUT',body:JSON.stringify({enabled:startupWanted})});"), 'only a change of it asks for anything');
  assert.ok(src.includes("state.startOnLogin=!!data.startOnLogin;"), 'loaded with the library');
  assert.match(readme, /Start Leaf on Startup/);
});
