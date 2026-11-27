// Run with: node --test
// 1.8.75: Settings > Convert. The page side (convert-plan.js, the Settings panel, the wiring in src.js) and the program side that serves it (the routes and the dialogs in main.cjs, the preload, the packaging).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fromFormats, toFormats, findConversion, targetLabel, sizeText, optionNames, pagePicture, shortName, summary, naturalCompare, pictureKind, OPTION_CONTROLS, targetFormats, sourceFormats, hasReverse, inFormatOrder, sourceLabel, directionOf } from '../src/renderer/convert-plan.js';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const formats = require('../src/main/convert/formats.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), css = read('../src/renderer/style.css'), tab = read('../src/renderer/convert-tab.js'), pkg = JSON.parse(read('../package.json'));
const description = formats.describe();

test('the sixteen conversions the menus offer: each pair once, every "from" can be chosen, the reverse of every pair is there', () => {
  const pairs = description.conversions.map(entry => entry.from + '>' + entry.to);
  assert.equal(pairs.length, 16); assert.equal(new Set(pairs).size, 16);
  assert.deepEqual([...pairs].sort(), ['cbz>pdf', 'doc>epub', 'doc>kepub', 'docx>epub', 'docx>kepub', 'epub>doc', 'epub>docx', 'epub>kepub', 'images>pdf', 'kepub>doc', 'kepub>docx', 'kepub>epub', 'kepub>mobi', 'mobi>kepub', 'pdf>cbz', 'pdf>images']);
  assert.deepEqual(fromFormats(description.conversions), ['doc', 'docx', 'epub', 'kepub', 'mobi', 'pdf', 'cbz', 'images']);
  assert.deepEqual(toFormats(description.conversions, 'epub'), ['doc', 'docx', 'kepub']);
  assert.deepEqual(toFormats(description.conversions, 'kepub'), ['doc', 'docx', 'epub', 'mobi']);
  assert.deepEqual(toFormats(description.conversions, 'pdf'), ['cbz', 'images']);
  assert.equal(findConversion(description.conversions, 'mobi', 'kepub').engine, 'package');
  assert.equal(findConversion(description.conversions, 'mobi', 'epub'), null, 'what is not offered is not found');
  for (const entry of description.conversions) assert.ok(description.formats[entry.from] && description.formats[entry.to], entry.id + ' names formats the table knows');
});

test('menus: a name for every target, options only where a conversion has them (a KEPUB result also has its file name)', () => {
  for (const entry of description.conversions) assert.ok(targetLabel(description.formats, entry.to).length > 3, entry.id);
  assert.equal(targetLabel(description.formats, 'images'), 'Pictures in a Folder');
  assert.deepEqual(optionNames(findConversion(description.conversions, 'pdf', 'cbz')), ['dpi', 'imageFormat']);
  assert.deepEqual(optionNames(findConversion(description.conversions, 'images', 'pdf')), ['pageSize', 'combine']);
  assert.deepEqual(optionNames(findConversion(description.conversions, 'epub', 'kepub')), ['kepubName']);
  assert.deepEqual(optionNames(findConversion(description.conversions, 'doc', 'docx') || { options: [], to: 'docx' }), []);
  for (const [name, spec] of Object.entries(description.options)) assert.deepEqual(OPTION_CONTROLS[name].values.map(pair => pair[0]), spec.values, name + ': the page offers exactly the values the program accepts');
});

test('plain words: sizes, long names, the sum of a run, the order of pictures, the picture size of a page', () => {
  assert.equal(sizeText(512), '512 bytes'); assert.equal(sizeText(2048), '2 KB'); assert.equal(sizeText(5 * 1024 * 1024), '5.0 MB'); assert.equal(sizeText(3 * 1024 ** 3), '3.0 GB'); assert.equal(sizeText(undefined), '0 bytes');
  const long = 'A very long name of a book that goes on and on and on and on and on forever.epub';
  assert.ok(shortName(long).length <= 60 && shortName(long).startsWith('A very long') && shortName(long).endsWith('forever.epub') && shortName(long).includes('…')); assert.equal(shortName('short.epub'), 'short.epub');
  assert.equal(summary([{ state: 'done' }, { state: 'done' }, { state: 'error' }]), '2 converted, 1 failed.');
  assert.equal(summary([{ state: 'done' }, { state: '' }], {}), '1 converted, 1 not done.');
  assert.equal(summary([{ state: 'done' }, { state: '' }, { state: '' }], { cancelled: true }), 'Stopped after 1 of 3. What was converted before is kept.');
  assert.equal(summary([{ state: '' }], { cancelled: true }), 'Stopped. What was converted before is kept.');
  assert.equal(summary([{ state: '' }]), '');
  assert.deepEqual(['page10.png', 'page2.png', 'Page1.png'].sort(naturalCompare), ['Page1.png', 'page2.png', 'page10.png']);
  const letter = pagePicture(612, 792, 150); assert.equal(letter.width, 1275); assert.equal(letter.height, 1650);
  const huge = pagePicture(5000, 5000, 300); assert.ok(huge.width <= 8000 && huge.width * huge.height <= 48e6 + 8000, 'never larger than the limits');
  assert.deepEqual(pagePicture(0, 0, 0), pagePicture(1, 1, 150), 'nonsense sizes are made sane');
  assert.equal(pictureKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).ext, 'jpg'); assert.equal(pictureKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])).ext, 'png'); assert.equal(pictureKind(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), null);
});

test('the Settings dialog: the Convert tab is right of Metadata (Customization follows it since 1.9.14), its panel before the Customization panel, and the panel holds what the page script drives', () => {
  const dialog = html.slice(html.indexOf('id="library-settings-backdrop"'), html.indexOf('id="library-settings-save"'));
  assert.ok(dialog.indexOf('data-tab="customization"') < dialog.indexOf('data-tab="convert"') && dialog.indexOf('data-tab="convert"') < dialog.indexOf('id="settings-panel-library"') && dialog.indexOf('>Convert</button>') > 0, 'the tab is right of Sharing (Metadata and Sharing changed places in 1.9.45), in the row of tabs');
  assert.ok(dialog.indexOf('id="settings-tab-customization" aria-controls="settings-panel-customization">Customization</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="pdftools" id="settings-tab-pdftools" aria-controls="settings-panel-pdftools">PDF Tools</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="convert"') > 0, 'directly right of the Customization tab (1.9.46; it was right of Metadata, then of Sharing)');
  const start = dialog.indexOf('data-panel="convert"'), end = dialog.indexOf('</section>', start), panel = dialog.slice(start, end);
  assert.match(panel, /^data-panel="convert" id="settings-panel-convert" role="tabpanel" aria-labelledby="settings-tab-convert" hidden>/);
  assert.ok(!panel.includes('<section') && !panel.replace(/ class="settings-help convert-help" data-help="help-convert-(from|to)"/g, '').replace(/ class="settings-help-text" id="help-convert-(from|to)"/g, '').includes('settings-help'), 'no nested section, no "?" circles but the two beside the format menus (1.9.82; the Settings help tests count the others)');
  const ids = [...tab.matchAll(/el\('(convert-[\w-]+)'\)/g)].map(match => match[1]).concat([...tab.matchAll(/'convert-opt-' \+ name/g)].length ? ['dpi', 'imageFormat', 'pageSize', 'combine', 'kepubName'].flatMap(name => ['convert-opt-' + name, 'convert-opt-' + name + '-row']) : []);
  for (const id of new Set(ids)) assert.ok(panel.includes('id="' + id + '"'), id + ' is in the panel');
  assert.equal([...panel.matchAll(/ id="([^"]+)"/g)].length, new Set([...panel.matchAll(/ id="([^"]+)"/g)].map(match => match[1])).size, 'no id twice');
  assert.match(panel, /<select id="convert-output"><option value="beside">[^<]+<\/option><option value="folder">[^<]+<\/option><\/select>/);
  assert.ok(panel.includes('id="convert-run" type="button" disabled>Convert</button>') && panel.includes('id="convert-cancel" type="button" hidden>Cancel</button>'));
  assert.ok(panel.includes('id="convert-files" role="list"'), 'the list of files is the place to drop files on');
  assert.ok(css.includes('.settings-convert-panel [hidden],.settings-pdftools-panel [hidden]{display:none!important}') && css.includes('.convert-files.over'), 'styled: hidden parts stay hidden, the drop target lights up');
});

test('src.js: the tab is part of the cycle of tabs, a window without it (a browser on another computer) cycles over the others, and the Convert script is wired once at start', () => {
  assert.ok(src.includes("import('./convert-tab.js')") && !src.includes("from './convert-tab.js'"), 'fetched when Settings is first opened, not at the start');
  assert.ok(src.includes("const SETTINGS_TABS=['library','application','sharing','metadata','customization','pdftools','convert','cleanup'];let settingsTab='library';"), 'Library is still the tab that opens first');
  assert.ok(src.includes("settingsTab=SETTINGS_TABS.includes(name)&&$('settings-tab-'+name)?name:'library';"), 'a tab that was taken out is never chosen');
  assert.ok(src.includes("const names=settingsTabNames(),at=names.indexOf(settingsTab);"), 'the arrow keys go over the tabs there are');
  assert.equal(src.split('wireConvertTab({request,toast,leaf:window.leaf})').length, 2);
  assert.match(tab, /if \(!leaf \|\| typeof leaf\.convertPickFiles !== 'function'\) \{ el\('settings-tab-convert'\)\?\.remove\(\); panel\.remove\(\); return null; \}/, 'no files can be picked in a browser: no tab');
});

test('the page script: files are only ever named by the tokens the program gave, outputs never overwrite, every run can be stopped', () => {
  assert.ok(!/\bfile\.path\b|webkitRelativePath|\.path\s*[,)]/.test(tab.replace(/ra\.path/g, '')), 'the page never holds or sends a path of its own');
  assert.ok(tab.includes("'/api/convert/source/' + file.token") && tab.includes("post('/api/convert/cancel')") && tab.includes('stopIfCancelled'));
  assert.ok(tab.includes("intent: 'print'") && tab.includes('painting.onContinue = continueSoon'), 'pdf.js is not held up by a window that is covered or minimized');
  assert.ok(tab.includes("const abortSession = session => request('/api/convert/session/' + session.id + '/abort'") && (tab.match(/finally \{ if \(session\) abortSession\(session\)/g) || []).length === 3, 'a session that did not finish is let go (three flows)');
  assert.ok(tab.includes("if (forward && !rights.includes(state.to)) state.to = rights[0];") && tab.includes("if (!forward && !rights.includes(state.from)) state.from = rights[0];"), 'a format that the other menu no longer offers is replaced, in either direction');
});

test('main.cjs: every route is for this computer only, the worker is found next to the program, the dialogs are the window\'s only', () => {
  const routes = [...main.matchAll(/web\.(get|post|put)\('(\/api\/convert\/[^']+)'/g)];
  assert.equal(routes.length, 13, routes.map(match => match[2]).join(' '));
  assert.ok(main.includes("const convertRoute = handler => async (req, res) => {\n    if (!localRequest(req)) return res.status(403)"), 'the shared guard');
  for (const match of routes) { const line = main.slice(match.index, main.indexOf('\n', match.index)); const own = line.includes('convertRoute(') || ['/api/convert/source/:token', '/api/convert/session/:id/image/:index'].includes(match[2]); assert.ok(own, match[2] + ' is behind the guard'); }
  const source = main.slice(main.indexOf("web.get('/api/convert/source/:token'"), main.indexOf("web.post('/api/convert/run'"));
  assert.ok(source.includes('if (!localRequest(req))') && source.includes("dotfiles: 'allow'"), 'the file is served to this computer, even from a folder whose name begins with a dot');
  const image = main.slice(main.indexOf("web.get('/api/convert/session/:id/image/:index'"), main.indexOf("web.put('/api/convert/session/:id/page/:index'"));
  assert.ok(image.includes('if (!localRequest(req))'));
  assert.ok(main.includes("replace(/app\\.asar(?=[\\\\/])/, 'app.asar.unpacked')") && main.includes("createWorkerRunner({ workerPath: convertWorkerFile })"), 'the worker thread runs from the unpacked folder');
  assert.ok(main.includes("convertService.sweepStale().catch(() => {});") && main.includes("app.on('before-quit', () => { convertService.disposeSync(); });"), 'at the end of the program what a conversion made is taken away at once (nothing can be awaited then)');
  assert.ok(main.includes("win.webContents.on('render-process-gone', () => { keepAwake.reading(winId, false); setLastReading(null); convertService.cancel(); hidePageItems(); });") && main.includes("else pagesLoaded.add(win.webContents);   // the reader is gone when the page is reloaded; the first load keeps what the last start left\n    convertService.cancel(); hidePageItems();"), 'a page that reloads or crashes stops its conversion (and its PDF has no menu any more)');
  for (const channel of ['pick-files', 'add-paths', 'pick-folder', 'forget', 'show']) assert.ok(main.includes("ipcMain.handle('leaf:convert-" + channel + "'"), channel);
  const handlers = main.slice(main.indexOf('function registerConvertHandlers()'), main.indexOf('// ---- Printing from the reader'));
  assert.equal([...handlers.matchAll(/ipcMain\.handle\(/g)].length, 5);
  assert.equal([...handlers.matchAll(/fromLibrary\(event\)/g)].length >= 5, true, 'each one asks whether the library window is asking');
  assert.ok(handlers.includes("extensions: format.extensions.map(extension => extension.slice(1))") && handlers.includes('convertService.isOutput(file)'), 'only a result of Convert can be shown');
  assert.ok(/await startupScan;\n  registerConvertHandlers\(\);\n  registerPdfToolsHandlers\(\);\n  await startServer\(\);/.test(main), 'registered before the window exists');
});

test('preload and packaging: six calls, the dropped file\'s path is read by Electron, the converting code is unpacked for its worker thread', () => {
  for (const name of ['convertPickFiles', 'convertAddPaths', 'convertPathOf', 'convertPickFolder', 'convertForget', 'convertShow']) assert.ok(preload.includes('  ' + name + ': '), name);
  assert.ok(preload.includes("require('electron').webUtils.getPathForFile(file)"));
  assert.ok(pkg.build.asarUnpack.includes('src/main/convert/**') && pkg.build.files.includes('src/main/**/*'));
  assert.match(read('../docs/DETAILS.md'), /Settings > Convert \(1\.8\.75\)/);
});

test('the arrow between the menus (1.8.76): every one of the sixteen conversions has its reverse, so the arrow can be turned for any choice; the words and the arrow follow the direction', () => {
  for (const entry of description.conversions) assert.ok(hasReverse(description.conversions, entry), entry.id + ' can be turned round');
  assert.equal(description.conversions.filter(entry => findConversion(description.conversions, entry.to, entry.from)).length, 16);
  assert.deepEqual(inFormatOrder(['images', 'doc', 'pdf', 'epub'], description.formats), ['doc', 'epub', 'pdf', 'images']);
  assert.deepEqual(inFormatOrder(fromFormats(description.conversions), description.formats), fromFormats(description.conversions), 'the menu on the left lists the same formats in the same order as before the arrow could be turned');
  assert.deepEqual(inFormatOrder(targetFormats(description.conversions), description.formats), ['doc', 'docx', 'epub', 'kepub', 'mobi', 'pdf', 'cbz', 'images'], 'with the arrow turned, the left menu offers every format that can be made');
  assert.deepEqual(inFormatOrder(sourceFormats(description.conversions, 'epub'), description.formats), ['doc', 'docx', 'kepub'], 'what can be made into an EPUB');
  assert.deepEqual(inFormatOrder(sourceFormats(description.conversions, 'images'), description.formats), ['pdf']);
  assert.deepEqual(inFormatOrder(sourceFormats(description.conversions, 'mobi'), description.formats), ['kepub']);
  for (const id of Object.keys(description.formats)) assert.deepEqual(inFormatOrder(sourceFormats(description.conversions, id), description.formats), inFormatOrder(toFormats(description.conversions, id), description.formats), id + ': what turns into it is what it turns into');
  const right = directionOf(false), left = directionOf(true);
  assert.equal(right.arrow, String.fromCharCode(0x2192)); assert.equal(left.arrow, String.fromCharCode(0x2190));
  assert.deepEqual([right.left, right.right, left.left, left.right], ['Convert From', 'Convert To', 'Convert To', 'Convert From']);
  assert.match(right.label, /from the format on the left to the one on the right/); assert.match(left.label, /from the format on the right to the one on the left/);
  assert.equal(sourceLabel(description.formats, 'images'), 'Pictures (.jpg, .png, …)'); assert.equal(targetLabel(description.formats, 'images'), 'Pictures in a Folder', 'the same format reads differently as a source and as a result');
});

test('the arrow is a button, the two labels can change, and the page script turns the direction round without losing what the menus show', () => {
  const dialog = html.slice(html.indexOf('id="library-settings-backdrop"'), html.indexOf('id="library-settings-save"'));
  assert.match(dialog, /<div class="convert-side"><label for="convert-from"><span id="convert-left-label">Convert From<\/span><select id="convert-from"><\/select><\/label><button type="button" class="settings-help convert-help"[^>]+>\?<\/button><\/div><button type="button" class="convert-arrow" id="convert-arrow" title="[^"]+" aria-label="[^"]+">&rarr;<\/button><div class="convert-side"><label for="convert-to"><span id="convert-right-label">Convert To<\/span><select id="convert-to"><\/select><\/label><button type="button" class="settings-help convert-help"/);
  assert.ok(tab.includes("[state.from, state.to] = [state.to, state.from]; state.reversed = !state.reversed;"), 'a click swaps the roles of the two formats');
  assert.ok(tab.includes("if (state.running || !findConversion(state.conversions, state.to, state.from)) return;"), 'not while a run is going, and only to a conversion that exists');
  assert.ok(tab.includes("leaf.convertForget?.(state.files.map(file => file.token)); state.files = []; state.lastText = ''; draw();\n  };"), 'the files of the old format are let go');
  assert.ok(tab.includes("forward ? state.from : state.to") && tab.includes("forward ? state.to : state.from"), 'the menus show the same two formats whichever way the arrow points');
  assert.ok(tab.includes("arrow.disabled = state.running;") && tab.includes("el('convert-left-label').textContent = way.left; el('convert-right-label').textContent = way.right;"));
  assert.ok(css.includes('.convert-arrow:hover:not(:disabled)') && css.includes('.convert-arrow:focus-visible') && !css.includes('.convert-arrow{display:none}'), 'a button that can be pointed at and reached by keyboard, also in a narrow window');
});