// Run with: node --test
// The reader's Print menu (the printer button at the bottom right replaced "Fit"; Ctrl+P): the pages typed, the job checked, the document made, printing and cleaning up, and how the page and the app are wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parsePageRanges, formatPageList, orientationFor, printSize, MAX_PRINT_PAGES, PRINT_LONG_SIDE } from '../src/renderer/print-pages.js';

const require = createRequire(import.meta.url);
const printing = require('../src/main/printing.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), reader = read('../src/renderer/reader.js'), main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');

// ---------------------------------------------------------------------------------------------------- the pages typed
test('pages: one page, a range, a list; each page once, in order; the dashes people type all count', () => {
  const pages = (text, options) => parsePageRanges(text, options);
  assert.deepEqual(pages('5').pages, [5]); assert.deepEqual(pages('3-6').pages, [3, 4, 5, 6]); assert.deepEqual(pages('1, 4, 8-9').pages, [1, 4, 8, 9]);
  assert.deepEqual(pages('9, 2 ,2, 3-4;1').pages, [1, 2, 3, 4, 9], 'sorted, once each, commas and semicolons'); assert.deepEqual(pages(' 7 - 8 ').pages, [7, 8], 'spaces round the dash');
  assert.deepEqual(pages('2–5').pages, [2, 3, 4, 5], 'an en dash'); assert.deepEqual(pages('2—5').pages, [2, 3, 4, 5], 'an em dash'); assert.deepEqual(pages('2−5').pages, [2, 3, 4, 5], 'a minus sign');
});

test('pages: what is not allowed says why in words', () => {
  const error = text => parsePageRanges(text, { max: 20 }).error;
  assert.match(error(''), /Type the pages to print/); assert.match(error('   '), /Type the pages/); assert.match(error(',,'), /Type the pages/);
  assert.match(error('abc'), /"abc" is not a page number/); assert.match(error('3-'), /not a page number or a range/); assert.match(error('1.5'), /not a page number/); assert.match(error('-4'), /not a page number/);
  assert.match(error('6-3'), /goes backwards; write it as 3-6/); assert.match(error('0'), /no page 0/); assert.match(error('21'), /no page 21/); assert.match(error('18-25'), /no page 21/);
  assert.equal(parsePageRanges('1-20', { max: 20 }).pages.length, 20);
});

test('pages: typed numbers go through the book\'s own numbering, and there is a limit on one job', () => {
  const resolve = number => (number >= 1 && number <= 5 ? number + 10 : null);   // a book whose printed page 1 is the 11th page
  assert.deepEqual(parsePageRanges('1, 3-4', { resolve, max: 400 }).pages, [11, 13, 14]); assert.match(parsePageRanges('6', { resolve, max: 400 }).error, /no page 6/);
  assert.equal(MAX_PRINT_PAGES, 300); assert.equal(parsePageRanges('1-300').pages.length, 300); assert.match(parsePageRanges('1-301').error, /more than 300 pages/); assert.match(parsePageRanges('1-200, 150-400', { max: 1000 }).error, /more than 300 pages/);
  assert.match(parsePageRanges('1-9999999').error, /more than 300 pages/, 'a huge range is refused at once, not counted page by page');
});

test('the page list shown for the pages on the screen is written the short way', () => {
  assert.equal(formatPageList([5]), '5'); assert.equal(formatPageList([5, 6]), '5-6'); assert.equal(formatPageList([9, 5, 7, 6, 5]), '5-7, 9'); assert.equal(formatPageList([1, 3, 5]), '1, 3, 5'); assert.equal(formatPageList([]), '');
  for (const text of ['5-6', '1, 4, 8-9', '2-7']) assert.equal(formatPageList(parsePageRanges(text).pages), text, 'what is shown can be typed back');
});

test('orientation is offered from the shape of the page, and a page is drawn at a size the printer can use', () => {
  assert.equal(orientationFor(612, 792), 'portrait'); assert.equal(orientationFor(792, 612), 'landscape'); assert.equal(orientationFor(500, 500), 'portrait'); assert.equal(orientationFor(undefined, undefined), 'portrait');
  const letter = printSize(612, 792); assert.equal(letter.height, PRINT_LONG_SIDE); assert.equal(letter.width, Math.round(612 * PRINT_LONG_SIDE / 792)); assert.ok(Math.abs(letter.scale - PRINT_LONG_SIDE / 792) < 1e-9);
  assert.deepEqual([printSize(0, 0, 100).width, printSize(0, 0, 100).height], [100, 100], 'never zero'); assert.equal(printSize(100, 2000, 1000).width, 50);
});

// ---------------------------------------------------------------------------------------------------- printers and the job
const jpeg = size => { const b = Buffer.alloc(size, 7); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };
const png = size => { const b = Buffer.alloc(size, 7); b[0] = 0x89; b[1] = 0x50; b[2] = 0x4e; b[3] = 0x47; return b; };
const printers = printing.normalizePrinters([{ name: 'Zebra', displayName: 'Zebra Label' }, { name: 'HP LaserJet', displayName: 'HP LaserJet', isDefault: true }, { name: 'Brother', displayName: 'brother 2' }, { name: 'Brother10', displayName: 'Brother 10' }, null, { displayName: 'no name' }]);

test('the printers: the default one first, then by name (numbers as numbers); nothing without a name', async () => {
  assert.deepEqual(printers.map(p => p.name), ['HP LaserJet', 'Brother', 'Brother10', 'Zebra']); assert.equal(printers[0].isDefault, true); assert.deepEqual(printing.normalizePrinters(undefined), []);
  assert.deepEqual((await printing.listPrinters(null, { LEAF_TEST_PRINTERS: JSON.stringify([{ name: 'Test A', isDefault: true }]) })).map(p => p.name), ['Test A'], 'tests name their own printers');
  assert.deepEqual(await printing.listPrinters(null, { LEAF_TEST_PRINTERS: 'not json' }), []);
  assert.deepEqual((await printing.listPrinters({ getPrintersAsync: async () => [{ name: 'Office', displayName: 'Office', isDefault: false }] }, {})).map(p => p.name), ['Office'], 'what the system lists');
  assert.deepEqual(await printing.listPrinters({ getPrintersAsync: async () => { throw new Error('spooler is not running'); } }, {}), [], 'no print service: no printers, no crash');
});

test('a job is checked: a listed printer, an orientation, 1 to 300 real pictures of sensible size', () => {
  const ok = { deviceName: 'Zebra', landscape: true, pages: [{ type: 'jpeg', data: jpeg(100) }, { type: 'png', data: new Uint8Array(png(100)) }, { type: 'jpeg', data: jpeg(100).buffer }] };
  const checked = printing.checkJob(ok, printers); assert.equal(checked.printer.name, 'Zebra'); assert.equal(checked.landscape, true); assert.deepEqual(checked.pages.map(p => p.extension), ['jpg', 'png', 'jpg']);
  const bad = (change, pattern) => assert.throws(() => printing.checkJob({ ...ok, ...change }, printers), pattern);
  bad({ deviceName: 'Not a printer' }, /Choose a printer from the list/); bad({ deviceName: '' }, /Choose a printer/); bad({ landscape: 'yes' }, /portrait or landscape/); bad({ pages: [] }, /no pages/); bad({ pages: undefined }, /no pages/);
  bad({ pages: Array.from({ length: 301 }, () => ({ type: 'jpeg', data: jpeg(50) })) }, /At most 300 pages/);
  bad({ pages: [{ type: 'gif', data: jpeg(50) }] }, /Page 1 is not a picture/); bad({ pages: [{ type: 'jpeg', data: Buffer.from('<html>script</html>') }] }, /Page 1 is not a JPEG/); bad({ pages: [{ type: 'png', data: jpeg(50) }] }, /not a PNG/);
  bad({ pages: [{ type: 'jpeg', data: Buffer.alloc(4) }] }, /empty/); bad({ pages: [{ type: 'jpeg', data: 'text' }] }, /empty/); bad({ pages: [{ type: 'jpeg', data: jpeg(41 * 1024 * 1024) }] }, /too large to print/);
  assert.throws(() => printing.checkJob(null, printers), /nothing to print/); assert.throws(() => printing.checkJob(ok, []), /No printer is available/);
  assert.throws(() => printing.checkJob({ ...ok, pages: Array.from({ length: 14 }, () => ({ type: 'jpeg', data: jpeg(39 * 1024 * 1024) })) }, printers), /too large to print together/);
});

test('the printed document: one picture to a sheet, the chosen direction, a margin, nothing cut, no scripts', () => {
  const doc = printing.buildHtml(['page-001.jpg', 'page-002.png'], true);
  assert.match(doc, /@page\{size:landscape;margin:0\}/); assert.match(printing.buildHtml(['a.jpg'], false), /@page\{size:portrait;margin:0\}/);
  assert.equal(doc.split('class="sheet"').length - 1, 2); assert.match(doc, /<img src="page-001\.jpg"/); assert.match(doc, /\.sheet\{[^}]*break-after:page/); assert.match(doc, /\.sheet:last-child\{break-after:auto/, 'no blank sheet at the end');
  assert.match(doc, /object-fit:contain/); assert.match(doc, /padding:\.25in/); assert.doesNotMatch(doc, /<script/i);
});

function fakeWindow({ printOk = true, reason = '', pdf = Buffer.from('%PDF-fake') } = {}) {
  const calls = [], win = { destroyed: false, isDestroyed() { return this.destroyed; }, destroy() { this.destroyed = true; calls.push('destroy'); },
    async loadFile(file) { calls.push('load'); win.html = fs.readFileSync(file, 'utf8'); win.dir = path.dirname(file); win.files = fs.readdirSync(win.dir).sort(); },
    webContents: { async executeJavaScript() { calls.push('decode'); return true; }, async printToPDF(options) { calls.push(['pdf', options]); return pdf; }, print(options, callback) { calls.push(['print', options]); setImmediate(() => callback(printOk, reason)); } } };
  return { win, calls };
}

test('printing: the pictures are written, the document is loaded, it is printed silently on the chosen printer in the chosen direction, and nothing is left behind', async () => {
  const f = fakeWindow(), job = { deviceName: 'HP LaserJet', landscape: false, pages: [{ type: 'jpeg', data: jpeg(300) }, { type: 'png', data: png(300) }] };
  const result = await printing.runJob(job, printers, { fs, os, createWindow: () => f.win, env: {} });
  assert.deepEqual(result, { ok: true, printer: 'HP LaserJet', pages: 2 }); assert.deepEqual(f.win.files, ['page-001.jpg', 'page-002.png', 'print.html']);
  const sent = f.calls.find(c => Array.isArray(c) && c[0] === 'print')[1]; assert.equal(sent.silent, true); assert.equal(sent.deviceName, 'HP LaserJet'); assert.equal(sent.landscape, false); assert.equal(sent.printBackground, true); assert.deepEqual(sent.margins, { marginType: 'none' }); assert.equal(sent.copies, 1);
  assert.deepEqual(f.calls.filter(c => !Array.isArray(c)), ['load', 'decode', 'destroy'], 'loaded, pictures decoded, window closed');
  await new Promise(r => setTimeout(r, 100)); assert.equal(fs.existsSync(f.win.dir), false, 'the temporary folder is removed');
  const l = fakeWindow(); await printing.runJob({ ...job, landscape: true }, printers, { fs, os, createWindow: () => l.win, env: {} }); assert.equal(l.calls.find(c => Array.isArray(c))[1].landscape, true);
});

test('printing: a printer that refuses is reported, and the folder and window are cleaned up anyway', async () => {
  const f = fakeWindow({ printOk: false, reason: 'cancelled' }), job = { deviceName: 'Zebra', landscape: false, pages: [{ type: 'jpeg', data: jpeg(100) }] };
  await assert.rejects(printing.runJob(job, printers, { fs, os, createWindow: () => f.win, env: {} }), /could not print this \(cancelled\)/);
  assert.equal(f.win.destroyed, true); await new Promise(r => setTimeout(r, 100)); assert.equal(fs.existsSync(f.win.dir), false);
  await assert.rejects(printing.runJob({ ...job, deviceName: 'Nope' }, printers, { fs, os, createWindow: () => { throw new Error('no window should be made'); }, env: {} }), /Choose a printer/, 'a job that is not valid never gets as far as a window');
});

test('tests can send the same document to a PDF file named after the printer and direction (never to paper)', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-printtest-')), f = fakeWindow({ pdf: Buffer.from('%PDF-1.7 fake') });
  const result = await printing.runJob({ deviceName: 'HP LaserJet', landscape: true, pages: [{ type: 'png', data: png(100) }] }, printers, { fs, os, createWindow: () => f.win, env: { LEAF_PRINT_TO_PDF: folder } });
  assert.equal(result.ok, true); assert.match(path.basename(result.file), /^print-\d+-HP_LaserJet-landscape\.pdf$/); assert.equal(fs.readFileSync(result.file, 'latin1'), '%PDF-1.7 fake');
  assert.equal(f.calls.some(c => Array.isArray(c) && c[0] === 'print'), false, 'no print call'); assert.equal(f.calls.find(c => Array.isArray(c) && c[0] === 'pdf')[1].landscape, true);
  fs.rmSync(folder, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------------- the page and the app
test('wired in the app: only the library window prints or captures, one job at a time, and the page gets the three calls', () => {
  assert.match(main, /printing = require\('\.\/printing\.cjs'\)/); assert.match(main, /registerPrintingHandlers\(\);\s*hostConn\.start\(\);/);
  assert.match(main, /ipcMain\.handle\('leaf:list-printers', async event => \(fromLibrary\(event\) \? printing\.listPrinters\(event\.sender\) : \[\]\)\);/);
  assert.match(main, /if \(!fromLibrary\(event\)\) return \{ ok: false, error: 'Printing is only done from the library window\.' \};\s*if \(printingNow\) return/);
  assert.match(main, /new BrowserWindow\(\{ show: false, width: 900, height: 1200, webPreferences: \{ sandbox: true, contextIsolation: true, nodeIntegration: false \} \}\)/, 'the hidden window is sandboxed');
  assert.match(main, /width < 8 \|\| height < 8 \|\| width > 8000 \|\| height > 8000 \|\| x < 0 \|\| y < 0/, 'the capture rectangle is checked');
  assert.match(preload, /listPrinters: \(\) => ipcRenderer\.invoke\('leaf:list-printers'\)/); assert.match(preload, /printPages: job => ipcRenderer\.invoke\('leaf:print-pages', job\)/); assert.match(preload, /captureViewer: rect => ipcRenderer\.invoke\('leaf:capture-viewer', rect\)/);
});

test('wired in the reader: the printer button replaced Fit, Ctrl+P opens the menu, and the menu has printer, orientation and pages, with the pages on the screen as the default', () => {
  assert.doesNotMatch(html, /reader-fit-longer/); assert.doesNotMatch(reader, /fitLongerAxis/); assert.ok(!css.includes('.reader-fit-longer'), 'no leftover Fit style');
  assert.match(html, /<button class="reader-button reader-print-button" id="reader-print" type="button" title="Print \(Ctrl\+P\)" aria-label="Print"><svg[^>]*>[\s\S]*?<\/svg><\/button><\/div><\/footer>/, 'a printer icon where Fit was (the last control of the footer)');
  assert.match(html, /id="print-printer"[\s\S]*name="print-orientation" id="print-portrait" value="portrait" checked[\s\S]*id="print-landscape" value="landscape"[\s\S]*id="print-pages"[\s\S]*id="print-go"/, 'printer, orientation, pages, then Print');
  assert.ok(reader.includes("if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.key==='p'||event.key==='P')&&printAvailable()){event.preventDefault();openPrintDialog();return;}"), 'Ctrl+P (only where the app can print)');
  assert.ok(reader.includes("$('reader-print').onclick=openPrintDialog;if(!printAvailable())$('reader-print').hidden=true;"), 'the button; a browser has no printers');
  assert.ok(reader.includes("if($('controls-backdrop').classList.contains('open')||printDialogOpen())return;"), 'no page turns behind the menu');
  assert.ok(reader.includes("closePrintDialog(true);hopping=false;readClock.settle();"), 'closing the book closes the menu');
  assert.ok(reader.includes("pagesField.value=target.kind==='screen'?'The page on the screen':formatPageList(usesBookNumbers?labels.map(Number):target.pages);"), 'the pages on the screen are the default');
  assert.ok(reader.includes("return{kind:'pdf',total,pages:pageGroup(total,pdfPage)};") && reader.includes("pages:isAnimation()?[comicIndex+1]:pageGroup(total,comicIndex+1)"), 'two pages when two are shown');
  assert.ok(reader.includes("select.value=(printers.find(printer=>printer.isDefault)||printers[0]).name;"), 'the default printer is chosen');
  assert.ok(reader.includes("$(shape==='landscape'?'print-landscape':'print-portrait').checked=true;"), 'the orientation starts from the page\'s shape');
  assert.ok(reader.includes("page.getViewport({scale:size.scale})") && reader.includes("await window.leaf.printPages({deviceName:printer,landscape,pages})"));
  assert.match(css, /\.print-backdrop\{z-index:13\}/, 'above the reader');
});

test('the README describes printing', () => {
  assert.match(readme, /- Printing\. /); assert.match(readme, /Ctrl\+P/); assert.match(readme, /printer button/); assert.doesNotMatch(readme, /Fit button/);
});
