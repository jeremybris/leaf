import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createOptions, blankOptions, createReady, pageList, matchBooks, cropOptions, numberOptions, advancedOptions, isPasswordMessage, isPdfBook, bookLabel, sizeText, MAX_LISTED, CROP_DEFAULTS, NUMBER_DEFAULTS } from '../src/renderer/pdf-tools-plan.js';

const require = createRequire(import.meta.url);
const { parseRange } = require('../src/main/pdftools/ranges.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), reader = read('../src/renderer/reader.js'), main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), tab = read('../src/renderer/pdf-tools-tab.js'), css = read('../src/renderer/style.css');

test('the page list is the same here as in the program (so the window and the tool read "1-3, 5, 8-" alike), and says what is wrong in words', () => {
  for (const [text, total] of [['', 6], ['all', 4], ['1-2, 4', 5], ['3-', 5], ['2 to 3; 3', 5], ['-', 3], ['  ', 2]]) assert.deepEqual(pageList(text, total).pages, parseRange(text, total), JSON.stringify([text, total]));
  for (const [text, total] of [['x', 5], ['9', 5], ['4-2', 5], ['0', 5]]) { const mine = pageList(text, total); assert.ok(mine.error, text); assert.throws(() => parseRange(text, total), error => error.message === mine.error, 'the same words: ' + text); }
});

test('the PDFs that match what was typed: PDFs of the library only, every word, the open book and the last one used first, a list that stops at 200', () => {
  const books = [
    { id: 'a', title: 'Dune', author: 'Frank Herbert', filename: 'Dune.pdf', format: 'PDF' }, { id: 'b', title: 'Dune Messiah', author: 'Frank Herbert', filename: 'Dune Messiah.PDF', format: 'pdf' },
    { id: 'c', title: 'Emma', author: 'Jane Austen', filename: 'Emma.epub', format: 'EPUB' }, { id: 'd', title: 'Far away', author: '', filename: 'Far away.pdf', format: 'PDF', remote: true },
  ];
  assert.deepEqual(matchBooks(books, '').shown.map(book => book.id), ['a', 'b'], 'not an EPUB, not a book of another computer');
  assert.deepEqual(matchBooks(books, 'herbert messiah').shown.map(book => book.id), ['b']); assert.deepEqual(matchBooks(books, 'DUNE', { first: ['b'] }).shown.map(book => book.id), ['b', 'a']);
  const many = Array.from({ length: 450 }, (_, i) => ({ id: 'x' + i, title: 'Book ' + i, filename: 'Book ' + i + '.pdf', format: 'PDF' })), found = matchBooks(many, 'book');
  assert.equal(found.shown.length, MAX_LISTED); assert.equal(found.more, 250); assert.ok(isPdfBook(books[0]) && !isPdfBook(books[3]) && !isPdfBook(null));
  assert.equal(bookLabel(books[0]), 'Dune — Dune.pdf'); assert.equal(bookLabel({ title: 'a.pdf', filename: 'a.pdf' }), 'a.pdf'); assert.equal(sizeText(2048), '2 KB'); assert.equal(sizeText(5 * 1024 ** 2), '5.0 MB');
});

test('the options a form hands over: margins in millimetres (a comma is fine), the way to crop, numbers checked', () => {
  assert.deepEqual(cropOptions(CROP_DEFAULTS).options, { mode: 'margins', top: 10, bottom: 10, left: 10, right: 10, pages: '' });
  assert.deepEqual(cropOptions({ ...CROP_DEFAULTS, mode: 'auto', padding: '2,5', pages: ' 2-3 ' }).options, { mode: 'boxes', padding: 2.5, pages: '2-3' });
  assert.match(cropOptions({ ...CROP_DEFAULTS, top: '', bottom: '', left: '', right: '' }).error, /at least one side/); assert.match(cropOptions({ ...CROP_DEFAULTS, left: 'abc' }).error, /left margin/); assert.match(cropOptions({ ...CROP_DEFAULTS, mode: 'auto', padding: '-1' }).error, /space around/);
  const numbers = numberOptions({ ...NUMBER_DEFAULTS, skipFirst: true, pages: ' 3- ' }).options; assert.deepEqual(numbers, { position: 'bottom-center', format: 'number', start: 1, size: 10, margin: 12, color: 'black', pages: '3-', skipFirst: true });
  assert.match(numberOptions({ ...NUMBER_DEFAULTS, start: '1.5' }).error, /whole number/); assert.match(numberOptions({ ...NUMBER_DEFAULTS, size: '3' }).error, /between 4 and 72/); assert.match(numberOptions({ ...NUMBER_DEFAULTS, margin: '400' }).error, /0 and 300/);
});

test('wired: the tab sits between Customization and Convert, its panel holds what the script drives, the script is wired once with the library window only, and a browser (no native calls) removes the tab', () => {
  const tabs = [...html.matchAll(/data-tab="(\w+)" id="settings-tab-/g)].map(match => match[1]); assert.deepEqual(tabs, ['library', 'application', 'sharing', 'metadata', 'customization', 'pdftools', 'convert', 'cleanup']);
  for (const id of ['pdft-find', 'pdft-book', 'pdft-browse', 'pdft-source-note', 'pdft-page-buttons', 'pdft-page-note', 'pdft-form-crop', 'pdft-form-page-numbers', 'pdft-crop-mode', 'pdft-crop-top', 'pdft-crop-bottom', 'pdft-crop-left', 'pdft-crop-right', 'pdft-crop-padding', 'pdft-crop-pages', 'pdft-num-position', 'pdft-num-format', 'pdft-num-color', 'pdft-num-start', 'pdft-num-size', 'pdft-num-margin', 'pdft-num-pages', 'pdft-num-skip', 'pdft-run', 'pdft-cancel', 'pdft-show', 'pdft-progress', 'pdft-status', 'pdft-form-compress-reduce', 'pdft-form-compress-advanced', 'pdft-form-unlock', 'pdft-form-repair', 'pdft-reduce-level', 'pdft-adv-quality', 'pdft-adv-above', 'pdft-adv-target', 'pdft-adv-downsample', 'pdft-adv-streams', 'pdft-adv-thumbnails', 'pdft-adv-metadata', 'pdft-unlock-password']) assert.ok(html.includes('id="' + id + '"'), id);
  for (const kind of ['rotate', 'insert', 'delete', 'move']) assert.ok(html.includes('data-pdft-page="' + kind + '"'), kind); for (const form of ['crop', 'page-numbers', 'compress-reduce', 'compress-advanced', 'unlock', 'repair']) assert.ok(html.includes('data-pdft-form="' + form + '"'), form);
  assert.ok(src.includes("import('./pdf-tools-tab.js')") && src.includes("const runPageTool=(...args)=>loadReader().then(reader=>reader.runPageTool(...args));") && src.includes("const openBookId=()=>readerModule?readerModule.openBookId():null;"));
  assert.ok(src.includes("wirePdfToolsTab({request,toast,leaf:window.leaf,getBooks:()=>state.books,openBookId,runPageTool:async(book,kind)=>{await saveLibrarySettings();if($('library-settings-backdrop').classList.contains('open'))return;return runPageTool(book,kind,showMessage);}});"), 'Settings are saved (what was typed there is not lost) and close, then the reader opens the book and starts the tool');
  assert.ok(tab.includes("if (!leaf || typeof leaf.pdfToolsPick !== 'function') { el('settings-tab-pdftools')?.remove(); panel.remove(); return null; }"));
  assert.ok(reader.includes('export async function runPageTool(book,kind,tell){') && reader.includes("if(kind==='rotate'){await rotateBook();return;}") && reader.includes('startPageEdit(kind,tell);') && reader.includes('export function openBookId(){return bookLoaded&&currentBook?currentBook.id:null;}'));
});

test('wired: the routes are for this computer only; the dialogs and the folder are the library window\'s; a result can be shown only when it was made by the tool; the library is scanned after a tool', () => {
  const routes = [...main.matchAll(/web\.(get|post|put)\('(\/api\/pdf-tools\/[^']+)'/g)]; assert.deepEqual(routes.map(match => match[2]), ['/api/pdf-tools/source', '/api/pdf-tools/source/:token', '/api/pdf-tools/run', '/api/pdf-tools/marks', '/api/pdf-tools/render', '/api/pdf-tools/created/:where', '/api/pdf-tools/result/:token']);
  assert.ok(main.includes("const pdfToolsRoute = handler => async (req, res) => {\n    if (!localRequest(req)) return res.status(403)"), 'the shared guard');
  const source = main.slice(main.indexOf("web.get('/api/pdf-tools/source/:token'"), main.indexOf("web.post('/api/pdf-tools/run'")); assert.ok(source.includes('if (!localRequest(req))') && source.includes("dotfiles: 'allow'"));
  assert.ok(main.includes("await scanLibrary(); notifyLibraryChanged();") && main.includes('if (book.remote) throw tell('), 'a book of another computer is refused; the new file is found by a scan');
  for (const channel of ['pick', 'forget', 'show']) assert.ok(main.includes("ipcMain.handle('leaf:pdftools-" + channel + "'") && preload.includes("'leaf:pdftools-" + channel + "'"), channel);
  assert.ok(main.includes("if (!fromLibrary(event) || !pdfToolsService.isOutput(file) || !fs.existsSync(file)) return false;") && main.includes('LEAF_TEST_PDFTOOLS_FILES'));
  assert.ok(main.indexOf('function registerPdfToolsHandlers()') < main.indexOf('function registerConvertHandlers()'), 'before the Convert block (its tests read from there to the printing block)');
});

test('styled: the panel shares the Convert tab\'s rules, the tab has its icon, and no column is one of the cover widths', () => {
  assert.ok(css.includes('.settings-pdftools-panel select') && css.includes('.settings-tab[data-tab="pdftools"]{--tab-icon:url(') && css.includes('.pdft-form{display:grid;'));
  assert.ok(!/\.pdft-[a-z-]+\{[^}]*#[0-9a-f]{3,8}\b/i.test(css), 'no colour of its own: the tokens of the theme');
});

test('Advanced optimization: the numbers are checked in words; a message about a password is told from the others', () => {
  const form = { quality: '70', above: '200', target: '150', downsample: true, streams: true, thumbnails: true, metadata: false };
  assert.deepEqual(advancedOptions(form).options, { quality: 70, downsample: true, above: 200, target: 150, streams: true, thumbnails: true, metadata: false });
  assert.match(advancedOptions({ ...form, quality: '5' }).error, /10 to 95/); assert.match(advancedOptions({ ...form, quality: '70.5' }).error, /whole number/); assert.match(advancedOptions({ ...form, above: '20' }).error, /72 to 1200/); assert.match(advancedOptions({ ...form, target: '300' }).error, /up to the number above/);
  assert.ok(advancedOptions({ ...form, downsample: false, above: '', target: '' }).options.above === 200, 'the dots are not looked at when they are not used');
  assert.ok(isPasswordMessage('This PDF needs a password to open. Type it in the box and press Unlock again.') && isPasswordMessage('The password is not right.') && !isPasswordMessage('This PDF is not protected'));
});

test('wired: Compress is done by the window and handed over as bytes; Unlock and Repair are run by the program; the password box is focused when it is needed', () => {
  assert.ok(tab.includes("import { compressPdf, browserCodec, PRESETS, ADVANCED_DEFAULTS } from './pdf-compress.js';") && tab.includes("'/api/pdf-tools/result/' + token + '?tool=compress&replaced='") && tab.includes("if (state.form.startsWith('compress-')) result = await compress(token, options);"));
  assert.ok(tab.includes("else if (state.form === 'unlock') spec = { options: { password: read('pdft-unlock-password') } };") && tab.includes("if (state.form === 'unlock') el('pdft-unlock-password').value = '';") && tab.includes("if (state.form === 'unlock' && isPasswordMessage(state.text))"), 'the password is not kept');
  assert.ok(main.includes("web.put('/api/pdf-tools/result/:token', express.raw({ type: () => true, limit: '700mb' })") && main.includes('code: error?.code ||'));
});

test('Create PDF: the choices are checked in words; the button waits for what it needs', () => {
  const form = { paper: 'A4', orientation: 'auto', margin: '15', dpi: '150', font: 'sans', size: '11' };
  assert.deepEqual(createOptions(form).options, { paper: 'A4', orientation: 'auto', marginMm: 15, dpi: 150, fontFamily: 'sans', fontSize: 11 }); assert.equal(createOptions({ ...form, paper: 'fit', margin: '2,5' }).options.marginMm, 2.5);
  assert.match(createOptions({ ...form, paper: 'B7' }).error, /paper is not known/); assert.match(createOptions({ ...form, margin: '90' }).error, /0 to 60/); assert.match(createOptions({ ...form, dpi: '200' }).error, /dots per inch/); assert.match(createOptions({ ...form, size: '2' }).error, /6 to 48/); assert.match(createOptions({ ...form, font: 'comic' }).error, /font is not known/);
  const blank = { paper: 'Custom', orientation: 'landscape', width: '100', height: '150', count: '3', color: 'cream' };
  assert.deepEqual(blankOptions(blank).options, { paper: 'Custom', orientation: 'landscape', widthMm: 100, heightMm: 150, count: 3, color: 'cream' }); assert.match(blankOptions({ ...blank, count: '0' }).error, /1 to 1000/); assert.match(blankOptions({ ...blank, count: '2.5' }).error, /whole number/); assert.match(blankOptions({ ...blank, width: '5' }).error, /10 to 3000/); assert.ok(blankOptions({ ...blank, paper: 'A4', width: '' }).options, 'the size is not looked at for a paper'); assert.match(blankOptions({ ...blank, color: 'pink' }).error, /color is not known/);
  assert.equal(createReady('single', []), false); assert.equal(createReady('single', [1]), true); assert.equal(createReady('single', [1, 2]), false); assert.equal(createReady('images', []), false); assert.equal(createReady('multiple', [1]), true); assert.equal(createReady('clipboard', []), true); assert.equal(createReady('blank', []), true);
});

test('wired: Create PDF has its six buttons and forms, its files are chosen by the program, texts are printed by the program, the window joins and names the PDFs, the program writes them', () => {
  const create = read('../src/renderer/pdf-tools-create.js');
  for (const form of ['create-single', 'create-multiple', 'create-separate', 'create-images', 'create-clipboard', 'create-blank']) { assert.ok(html.includes('data-pdft-form="' + form + '"') && html.includes('id="pdft-form-' + form + '"'), form); assert.ok(tab.includes("'" + form + "': {"), form + ' has its words'); }
  for (const id of ['pdft-source-block', 'pdft-files-single', 'pdft-files-multiple', 'pdft-files-separate', 'pdft-files-images', 'pdft-create-options', 'pdft-cr-paper', 'pdft-cr-orientation', 'pdft-cr-margin', 'pdft-cr-dpi', 'pdft-cr-font', 'pdft-cr-size', 'pdft-bl-paper', 'pdft-bl-orientation', 'pdft-bl-width', 'pdft-bl-height', 'pdft-bl-count', 'pdft-bl-color', 'pdft-save-in', 'pdft-folder-path', 'pdft-folder-choose', 'pdft-folder-reset']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(tab.includes("import { wireCreate } from './pdf-tools-create.js';") && tab.includes("if (isCreate(state.form)) return runCreate();") && tab.includes("el('pdft-source-block').hidden = noSource(state.form); create.draw(state.form);"), 'the tab hands the work over');
  assert.ok(create.includes("leaf.pdfToolsPickFiles(PICK_KINDS[mode])") && create.includes("fetch('/api/pdf-tools/render'") && create.includes("'/api/pdf-tools/created/' + encodeURIComponent(where)") && create.includes("leaf.pdfToolsClipboard()") && create.includes("leaf.pdfToolsPickFolder()"), 'the window asks the program for what only it can do');
  for (const channel of ['pick-files', 'pick-folder', 'clipboard']) assert.ok(main.includes("ipcMain.handle('leaf:pdftools-" + channel + "'") && preload.includes("'leaf:pdftools-" + channel + "'"), channel);
  assert.ok(main.includes("webPreferences: { partition: 'pdftools-render', sandbox: true, javascript: false, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false }") && main.includes("if (url.protocol === 'file:') cancel = url.hostname !== '' || /^[\\\\/]{2}/.test(decodeURIComponent(url.pathname)); else cancel = !['data:', 'blob:', 'about:'].includes(url.protocol);") && main.includes("web.use('/api/pdf-tools/render', express.json({ limit: '24mb' }))"), 'a page is printed by a window that runs no script and reaches no network');
});

test('wired: Redact PDF has its five buttons and forms and the page viewer; the window hands the redacted PDF over with its counts; the program takes the counts', () => {
  for (const form of ['redact-boxes', 'redact-find', 'redact-pages', 'properties', 'sanitize']) { assert.ok(html.includes('data-pdft-form="' + form + '"') && html.includes('id="pdft-form-' + form + '"'), form); assert.ok(new RegExp("(?:'" + form + "'|" + form + "): \\{ label").test(tab), form + ' has its words'); }
  for (const id of ['pdft-rb-open', 'pdft-rb-clear', 'pdft-rb-count', 'pdft-rf-terms', 'pdft-rf-case', 'pdft-rf-whole', 'pdft-rf-pattern', 'pdft-rf-presets', 'pdft-rf-pages', 'pdft-rf-look', 'pdft-redact-options', 'pdft-rd-fill', 'pdft-rd-dpi', 'pdft-rd-keep', 'pdft-rp-pages', 'pdft-rp-fill', 'pdft-pr-title', 'pdft-pr-author', 'pdft-pr-subject', 'pdft-pr-keywords', 'pdft-pr-creator', 'pdft-pr-producer', 'pdft-pr-keepxmp', 'pdft-sn-list', 'pdft-rv', 'pdft-rv-help', 'pdft-rv-prev', 'pdft-rv-next', 'pdft-rv-page', 'pdft-rv-total', 'pdft-rv-zoomout', 'pdft-rv-zoomin', 'pdft-rv-zoom', 'pdft-rv-undo', 'pdft-rv-clearpage', 'pdft-rv-scroll', 'pdft-rv-canvas', 'pdft-rv-boxes', 'pdft-rv-count', 'pdft-rv-done', 'pdft-rv-cancel']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(tab.includes("'/api/pdf-tools/result/' + token + '?tool=redact&pages=' + result.pages + '&marks=' + result.marks") && main.includes('pages: req.query.pages, marks: req.query.marks'), 'the counts travel with the PDF');
  assert.ok(tab.includes("result = await redactInWindow(token, state.form)") && tab.includes("tool: state.form, token, options"), 'Redact pages, Set properties and Sanitize are run by the program like the other tools');
  assert.ok(!/<div class="pdft-form"[^>]*id="pdft-rv"/.test(html), 'the viewer is not inside a form: its page box stays usable while a run waits for the person');
});
test('wired: Extract, Organize, Combine and the four marks have their buttons, forms and fields; the page grid is outside any form; Combine and the marks use the program', () => {
  for (const form of ['extract', 'organize', 'combine', 'headerfooter', 'watermark', 'background', 'bates']) { assert.ok(html.includes('data-pdft-form="' + form + '"') && html.includes('id="pdft-form-' + form + '"'), form); assert.ok(new RegExp("(?:'" + form + "'|" + form + "): \\{ label").test(tab), form + ' has its words'); }
  const ids = ['pdft-ex-pages', 'pdft-ex-mode', 'pdft-ex-every', 'pdft-og-open', 'pdft-og-reset', 'pdft-og-count', 'pdft-files-combine', 'pdft-og', 'pdft-og-help', 'pdft-og-restore', 'pdft-og-total', 'pdft-og-done', 'pdft-og-grid'];
  for (const [code, fields] of Object.entries({ hf: ['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight', 'size', 'margin', 'color', 'font', 'pages', 'skipFirst'], wm: ['text', 'size', 'scale', 'angle', 'opacity', 'position', 'layer', 'color', 'font', 'pages', 'skipFirst', 'pick', 'picname', 'pickclear'], bg: ['color', 'fit', 'opacity', 'pages', 'skipFirst', 'pick', 'picname', 'pickclear'], bt: ['prefix', 'start', 'digits', 'suffix', 'position', 'size', 'margin', 'color', 'font', 'pages', 'skipFirst'] })) for (const field of ['mode', 'id', 'found', ...fields]) ids.push('pdft-' + code + '-' + field);
  for (const id of ids) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(!/<div class="pdft-form"[^>]*id="pdft-og"/.test(html), 'the page grid is not inside a form');
  assert.ok(tab.includes("import { wireStamps } from './pdf-tools-stamp.js';") && tab.includes("import { wireCombine } from './pdf-tools-combine.js';") && tab.includes("import { createOrganizeView } from './pdf-organize-view.js';"));
  assert.ok(tab.includes("combine.files()[0].token") && tab.includes("spec = stamps.read(state.form, { boxes: placeList(state.placeBoxes) })") && tab.includes("spec = extractOptions(") && tab.includes("spec = organizeOptions(state.arrangement, state.arrangementTotal)"), 'the tools are run by the program with what the forms hold');
  assert.ok(read('../src/renderer/pdf-tools-combine.js').includes("leaf.pdfToolsPickFiles('pdfs')") && read('../src/renderer/pdf-tools-stamp.js').includes("post('/api/pdf-tools/marks'"));
});
test('wired: Text, Images, Link and Attach file have their buttons, forms, fields and places; Attach lists and takes out through the program', () => {
  for (const form of ['text', 'image', 'link', 'attach']) { assert.ok(html.includes('data-pdft-form="' + form + '"') && html.includes('id="pdft-form-' + form + '"'), form); assert.ok(new RegExp("(?:'" + form + "'|" + form + "): \\{ label").test(tab), form + ' has its words'); }
  const ids = ['pdft-lk-target', 'pdft-lk-url', 'pdft-lk-page', 'pdft-lk-open', 'pdft-lk-clear', 'pdft-lk-count', 'pdft-at-mode', 'pdft-at-id', 'pdft-at-found', 'pdft-files-attach', 'pdft-tx-text'];
  for (const [code, fields] of Object.entries({ tx: ['font', 'size', 'color', 'align', 'opacity', 'open', 'clear', 'count'], im: ['opacity', 'pick', 'picname', 'pickclear', 'open', 'clear', 'count'] })) for (const field of ['mode', 'id', 'found', ...fields]) ids.push('pdft-' + code + '-' + field);
  for (const id of ids) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(tab.includes("import { wireAttach } from './pdf-tools-attach.js';") && tab.includes("spec = linkOptions(") && tab.includes("spec = attach.read()") && tab.includes("view.open(opened.pdf, state.placeBoxes, { review: false, help })"), 'run by the program with what the forms hold');
  assert.ok(read('../src/renderer/pdf-tools-attach.js').includes("leaf.pdfToolsPickFiles('attachments')") && read('../src/renderer/pdf-tools-attach.js').includes("tool: 'attach'") && main.includes("attachments: []"));
});