// Run with: node --test
// The Print menu's page code run for real (the block of reader.js, cut out of the source) against a fake page, and the app's print handlers run against fakes. What the review of the Print menu found, each pinned:
// the picture of a book with no fixed pages holds the page only; Cancel / x / Esc wait while the pages are with the printer; the keys stay the menu's while it is put away for the picture; the keyboard is in the menu at once;
// the Pages box says which numbers it takes; the orientation of a picture page comes from the picture; a zoomed window is photographed where the page is; leftovers are swept.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parsePageRanges, formatPageList, orientationFor, printSize, PRINT_LONG_SIDE, PREVIEW_LONG_SIDE, paperForLocale, sheetGeometry, pictureOnSheet } from '../src/renderer/print-pages.js';
import { printedLabel, printedToPage } from '../src/renderer/page-numbers.js';

const require = createRequire(import.meta.url);
const printing = require('../src/main/printing.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), main = read('../src/main/main.cjs'), css = read('../src/renderer/style.css'), printingSource = read('../src/main/printing.cjs');

function cutFunction(source, name) {
  let start = source.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in the source');
  if (source.slice(Math.max(0, start - 6), start) === 'async ') start -= 6;   // an async function is cut with its async
  let depth = 0, at = source.indexOf('{', start);
  for (; at < source.length; at++) { const ch = source[at]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break; }
  return source.slice(start, at + 1);
}
const printBlock = (() => { const start = reader.indexOf('let printState=null;'), end = reader.indexOf("$('print-go').onclick=runPrint;"); assert.ok(start > 0 && end > start); return reader.slice(start, end).replace(/^export /gm, ''); })();
const NAMES = ['$', 'document', 'window', 'currentBook', 'bookLoaded', 'pdfDoc', 'pdfPage', 'readerLayout', 'comicPages', 'comicIndex', 'isVisualFormat', 'reflowableFormats', 'orientationFor', 'parsePageRanges', 'formatPageList', 'printSize', 'PRINT_LONG_SIDE', 'printedLabel', 'printedToPage', 'pdfPageNumbering', 'readerPageCount', 'toast', 'createImageBitmap', 'requestAnimationFrame', 'fetch', 'PREVIEW_LONG_SIDE', 'paperForLocale', 'sheetGeometry', 'pictureOnSheet', 'navigator', 'URL'];
const BODY = [cutFunction(reader, 'isSingleLayout'), cutFunction(reader, 'isAnimation'), cutFunction(reader, 'pageGroup'), cutFunction(reader, 'readerPageLabel'), cutFunction(reader, 'pageForTypedNumber'), cutFunction(reader, 'comicRecordBlob'), printBlock].join('\n')
  + '\nreturn { printDialogOpen, printBusy, closePrintDialog, onPrintKey, openPrintDialog, runPrint, printShape, refreshPrintPreview, schedulePrintPreview, stepPrintPreview, previewSheetUpdate, get printState() { return printState; } };';
const build = new Function(...NAMES, BODY);

// A fake page: elements by id, the printer calls recorded, the book described by options.
function makePage({ format = 'PDF', numbering = null, page = 15, total = 40, layout = 'single', comicPages = [], comicIndex = 0, printers, viewerRect = { width: 800, height: 600 }, captureViewer, printPages, createImageBitmap, fetchImpl, language = 'en-US', pageSize = { width: 612, height: 792 }, onPdfRender } = {}) {
  const log = [], toasts = [], active = { el: null }, els = new Map(), urls = { made: [], revoked: [] }, renders = [];
  class El {
    constructor(id) { this.id = id; this.value = ''; this.textContent = ''; this.disabled = false; this.hidden = false; this.checked = false; this.children = []; this.classes = new Set(); this.isConnected = true; this.offsetParent = {}; this.dataset = {}; this.attrs = {}; this.src = ''; this.alt = '';
      this.style = { props: {}, setProperty(name, value) { this.props[name] = value; } };
      this.classList = { add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name) }; }
    focus() { active.el = this; log.push('focus ' + this.id); } select() { log.push('select ' + this.id); } appendChild(child) { this.children.push(child); } replaceChildren(...children) { this.children = children; }
    removeAttribute(name) { delete this.attrs[name]; if (name === 'src') this.src = ''; } setAttribute(name, value) { this.attrs[name] = value; }
    getContext() { return { fillStyle: '', fillRect() {}, drawImage() {} }; } toBlob(callback) { callback(new Blob(['\xff\xd8\xff picture of ' + this.width + 'x' + this.height])); }
    getBoundingClientRect() { return { left: 10, top: 20, width: viewerRect.width, height: viewerRect.height }; } querySelectorAll() { return []; }
  }
  const $ = id => { if (!els.has(id)) els.set(id, new El(id)); return els.get(id); };
  const documentStub = { documentElement: new El('html'), get activeElement() { return active.el; }, createElement: tag => new El(tag), addEventListener: type => log.push('listen ' + type), removeEventListener: type => log.push('unlisten ' + type) };
  const leaf = { listPrinters: async () => printers ?? [{ name: 'Office Laser', displayName: 'Office Laser', isDefault: true }, { name: 'Plotter', displayName: 'Plotter' }], printPages: printPages ?? (async () => ({ ok: true, printer: 'Office Laser' })), captureViewer: captureViewer ?? (async () => ({ ok: true, png: new Uint8Array(32) })) };
  const pdfDoc = format === 'PDF' ? { numPages: total, getPage: async number => ({ getViewport: ({ scale }) => ({ width: pageSize.width * scale, height: pageSize.height * scale }), render: ({ viewport }) => { renders.push({ number, width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) }); return { promise: Promise.resolve(onPdfRender ? onPdfRender(number) : undefined) }; }, cleanup() {} }) } : null;
  const urlStub = { createObjectURL: blob => { const url = 'blob:preview-' + urls.made.length; urls.made.push({ url, blob }); return url; }, revokeObjectURL: url => urls.revoked.push(url) };
  const api = build($, documentStub, { leaf }, { format, filename: 'Book' }, true, pdfDoc, page, layout, comicPages, comicIndex, f => f === 'CBZ', new Set(['EPUB']), orientationFor, parsePageRanges, formatPageList, printSize, PRINT_LONG_SIDE, printedLabel, printedToPage, numbering, total, message => toasts.push(message), createImageBitmap ?? (async () => ({ width: 100, height: 200, close() {} })), cb => setTimeout(cb, 0), fetchImpl ?? (async () => { throw new Error('no network in this test'); }), PREVIEW_LONG_SIDE, paperForLocale, sheetGeometry, pictureOnSheet, { language }, urlStub);
  return { api, $, log, toasts, document: documentStub, leaf, urls, renders };
}
const key = (name, extra = {}) => { const event = { key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: null, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...extra }; return event; };
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

// ---------------------------------------------------------------------------------------------------- the picture of a page with no fixed pages
test('an EPUB is photographed with the dialog, the bars, the contents list and messages put away, and everything is back afterwards', async () => {
  const seen = [], page = makePage({ format: 'EPUB', captureViewer: async rect => { seen.push({ rect, capture: page.document.documentElement.classList.contains('print-capture'), open: page.$('print-backdrop').classList.contains('open'), dialog: page.api.printDialogOpen() }); return { ok: true, png: new Uint8Array(32) }; } });
  await page.api.openPrintDialog(); assert.equal(page.$('print-backdrop').classList.contains('open'), true);
  assert.equal(seen.length, 1, 'the preview: the page is photographed once, as the menu opens (before it is shown)'); assert.equal(seen[0].open, false, 'with the menu not on the screen yet'); assert.equal(seen[0].capture, true); assert.equal(seen[0].dialog, true, 'and the menu already the one that has the keyboard');
  await page.api.runPrint(); assert.equal(seen.length, 2, 'and once more for the print itself: the page is photographed as it is then');
  assert.deepEqual(seen[1].rect, { x: 10, y: 20, width: 800, height: 600 }, 'the reader\'s page area');
  assert.equal(seen[1].capture, true, 'the class that hides the bars is on while the picture is taken'); assert.equal(seen[1].open, false, 'the dialog is put away'); assert.equal(seen[1].dialog, true, 'but it is still the dialog that has the keyboard');
  assert.equal(page.document.documentElement.classList.contains('print-capture'), false, 'and the class is gone again'); assert.equal(page.toasts.length, 1); assert.equal(page.api.printState, null);
  assert.match(css, /\.print-capture \.reader-bar,\.print-capture \.reader-footer,\.print-capture \.ink-bar,\.print-capture \.toc,\.print-capture \.reader-loading,\.print-capture #toast\{visibility:hidden !important;transition:none !important\}/, 'the class hides the bars, the pen tools, the contents list and a message at once');
});

test('a picture that cannot be taken puts the dialog and the page back, and says so', async () => {
  const page = makePage({ format: 'EPUB', captureViewer: async () => ({ ok: false, error: 'The page could not be captured.' }) });
  await page.api.openPrintDialog(); await page.api.runPrint();
  assert.equal(page.document.documentElement.classList.contains('print-capture'), false); assert.equal(page.$('print-backdrop').classList.contains('open'), true, 'the dialog is back');
  assert.equal(page.$('print-error').textContent, 'The page could not be captured.'); assert.equal(page.$('print-cancel').disabled, false); assert.equal(page.$('print-go').disabled, false, 'it can be tried again');
});

test('while the dialog is put away for the picture the keys are still its own: Ctrl+P, arrows and Esc do nothing behind it', async () => {
  const swallowed = [], page = makePage({ format: 'EPUB', captureViewer: async () => {
    for (const event of [key('p', { ctrlKey: true }), key('ArrowRight'), key('ArrowLeft'), key('Escape')]) { page.api.onPrintKey(event); swallowed.push(event.stopped || event.prevented); }
    return { ok: true, png: new Uint8Array(32) }; } });
  await page.api.openPrintDialog(); const run = page.api.runPrint(); await run;
  assert.deepEqual(swallowed.slice(0, 3), [true, true, true], 'Ctrl+P and the arrows never reach the reader or open a second menu');
  assert.equal(page.api.printState, null, 'Esc during the picture is the person cancelling: the menu is closed and nothing is printed'); assert.equal(page.toasts.length, 0);
});

// ---------------------------------------------------------------------------------------------------- Cancel while the pages are with the printer
test('once the pages are with the printer, Cancel, the x and Esc cannot call them back: they stay until the printer has answered', async () => {
  const sent = deferred(), reached = deferred(), page = makePage({ format: 'EPUB', printPages: async () => { reached.resolve(); return sent.promise; } });
  await page.api.openPrintDialog(); const run = page.api.runPrint(); await reached.promise; await tick();
  assert.match(page.$('print-progress').textContent, /Sending to the printer/); assert.equal(page.$('print-cancel').disabled, true); assert.equal(page.$('print-x').disabled, true);
  const escape = key('Escape'); page.api.onPrintKey(escape); assert.equal(escape.prevented, true); assert.notEqual(page.api.printState, null, 'Esc leaves the menu where it is'); assert.equal(page.$('print-backdrop').classList.contains('open'), true);
  page.api.closePrintDialog(); assert.notEqual(page.api.printState, null, 'so does Cancel');
  sent.resolve({ ok: true, printer: 'Office Laser' }); await run;
  assert.equal(page.api.printState, null, 'the menu closes when the printer has answered'); assert.deepEqual(page.toasts, ['Sent 1 page to Office Laser.']);
});

test('before the pages are sent, Cancel works (the job is dropped); a refusal gives the buttons back; closing the book closes the menu even then', async () => {
  const page = makePage({ format: 'EPUB', captureViewer: async () => { page.api.closePrintDialog(); return { ok: true, png: new Uint8Array(32) }; } });
  let sentAny = false; page.leaf.printPages = async () => { sentAny = true; return { ok: true }; };
  await page.api.openPrintDialog(); await page.api.runPrint(); assert.equal(sentAny, false, 'cancelled while the picture was being prepared: nothing is sent'); assert.equal(page.api.printState, null);
  const refused = makePage({ format: 'EPUB', printPages: async () => ({ ok: false, error: 'The printer could not print this (offline).' }) });
  await refused.api.openPrintDialog(); await refused.api.runPrint();
  assert.equal(refused.$('print-error').textContent, 'The printer could not print this (offline).'); assert.equal(refused.$('print-cancel').disabled, false); assert.equal(refused.$('print-x').disabled, false); assert.equal(refused.$('print-go').disabled, false);
  const sent = deferred(), reached = deferred(), closing = makePage({ format: 'EPUB', printPages: async () => { reached.resolve(); return sent.promise; } });
  await closing.api.openPrintDialog(); const run = closing.api.runPrint(); await reached.promise; await tick();
  closing.api.closePrintDialog(true); assert.equal(closing.api.printState, null, 'closeReader closes it');
  sent.resolve({ ok: true, printer: 'x' }); await run; assert.deepEqual(closing.toasts, [], 'and a late answer says nothing');
  assert.ok(reader.includes('closePrintDialog(true);hopping=false;readClock.settle();'), 'closeReader forces it'); assert.ok(reader.includes("$('print-cancel').onclick=$('print-x').onclick=()=>closePrintDialog();"), 'a click is not "force"');
});

// ---------------------------------------------------------------------------------------------------- focus
test('the keyboard is in the menu from its first moment (a book inside a page frame keeps nothing), also with no printer', async () => {
  const early = makePage(); const opening = early.api.openPrintDialog();
  assert.equal(early.log.indexOf('listen keydown') >= 0, true); assert.equal(early.log.includes('focus print-cancel'), true, 'a PDF: before the printers are known'); await opening;
  const page = makePage({ format: 'EPUB', printers: [] }); const opened = page.api.openPrintDialog();
  assert.equal(page.log.indexOf('listen keydown') >= 0, true, 'a book with no fixed pages: the menu already has the keyboard while the preview photographs the page (the reader ignores keys then)');
  await opened; assert.equal(page.log.includes('focus print-cancel'), true, 'and the menu is shown with the focus on Cancel before the printers are known'); assert.equal(page.$('print-error').hidden, false); assert.match(page.$('print-error').textContent, /No printer is installed/);
  assert.equal(page.document.activeElement.id, 'print-cancel', 'no enabled field: the keyboard stays on Cancel, so Esc and Tab work');
  const pdf = makePage(); await pdf.api.openPrintDialog(); assert.equal(pdf.document.activeElement.id, 'print-pages', 'a PDF: the pages box'); assert.ok(pdf.log.includes('select print-pages'));
  const epub = makePage({ format: 'EPUB' }); await epub.api.openPrintDialog(); assert.equal(epub.document.activeElement.id, 'print-printer', 'an EPUB: the printer list');
});

// ---------------------------------------------------------------------------------------------------- what the Pages box means
test('the Pages box: the book\'s own numbers when the page on the screen has one that leads back to it; otherwise places in the file, and it says so', async () => {
  const hint = page => page.$('print-hint').textContent;
  const body = makePage({ numbering: { offset: 10 }, page: 15 }); await body.api.openPrintDialog();
  assert.equal(body.$('print-pages').value, '5', 'page 15 of the file is page 5 of the book'); assert.match(hint(body), /the numbers shown at the bottom left/); assert.doesNotMatch(hint(body), /The file has|The book has/, 'no total that is not the footer\'s');
  const front = makePage({ numbering: { offset: 10 }, page: 3 }); await front.api.openPrintDialog();
  assert.equal(front.$('print-pages').value, '3', 'the front of the book has no number: the place in the file is the page on the screen'); assert.match(hint(front), /The file has 40 pages/); assert.match(hint(front), /counting the pages of the file from the first one \(not the numbers printed in the book\)/);
  const spread = makePage({ numbering: { offset: 10 }, page: 14, layout: 'spread' }); await spread.api.openPrintDialog(); assert.equal(spread.$('print-pages').value, '3-4', 'two pages on the screen (13-14 of the file, 3-4 of the book)');
  const mixed = makePage({ numbering: { offset: 10 }, page: 10, layout: 'spread' }); await mixed.api.openPrintDialog(); assert.equal(mixed.$('print-pages').value, '9-10', 'a spread across the start of the numbers: places in the file, for both pages');
  const labels = ['i', 'ii', 'iii', 'iv', 'v', ...Array.from({ length: 5 }, (_, at) => String(at + 1)), ...Array.from({ length: 30 }, (_, at) => String(at + 1))];   // labels that restart: 1 appears twice
  const restart = makePage({ numbering: { labels }, page: 12, total: 40 }); await restart.api.openPrintDialog();
  assert.equal(restart.$('print-pages').value, '12', 'a label that leads to an earlier page is not used: the default is the page on the screen, not an earlier page with the same label'); assert.match(hint(restart), /counting the pages of the file/);
  const plain = makePage({ page: 15 }); await plain.api.openPrintDialog(); assert.equal(plain.$('print-pages').value, '15'); assert.match(hint(plain), /^The file has 40 pages\. Type page numbers or ranges such as 5, 3-6 or 1, 4, 8-9\.$/, 'no numbering: plain');
});

// ---------------------------------------------------------------------------------------------------- orientation of a picture page
test('a picture page is offered in the direction of the picture itself, in Animation Mode too (where the page is shown in panels)', async () => {
  const closed = [], bitmapFor = size => async blob => { assert.ok(blob instanceof Blob); return { ...size, close() { closed.push(size); } }; };
  const wide = makePage({ format: 'CBZ', layout: 'reading-mode', comicPages: [{ data: new Blob(['x']) }], createImageBitmap: bitmapFor({ width: 6546, height: 4500 }) }); await wide.api.openPrintDialog();
  assert.equal(wide.$('print-landscape').checked, true); assert.equal(wide.$('print-portrait').checked, false); assert.equal(closed.length, 2, 'both bitmaps (the shape of the page, and the preview\'s) are released');
  const tall = makePage({ format: 'CBZ', layout: 'reading-mode', comicPages: [{ data: new Uint8Array(8) }], createImageBitmap: bitmapFor({ width: 3300, height: 4500 }) }); await tall.api.openPrintDialog(); assert.equal(tall.$('print-portrait').checked, true);
  const broken = makePage({ format: 'CBZ', layout: 'reading-mode', comicPages: [{ data: new Blob(['x']) }], createImageBitmap: async () => { throw new Error('cannot decode'); } }); await broken.api.openPrintDialog(); assert.equal(broken.$('print-portrait').checked, true, 'a picture that cannot be read: portrait, the dialog still opens');
  const spread = makePage({ format: 'CBZ', layout: 'spread', comicIndex: 2, comicPages: [{ data: new Blob(['a']) }, { data: new Blob(['b']) }, { data: new Blob(['c']) }, { data: new Blob(['d']) }], createImageBitmap: bitmapFor({ width: 4000, height: 3000 }) }); await spread.api.openPrintDialog();
  assert.equal(spread.$('print-pages').value, '3-4'); assert.equal(spread.$('print-landscape').checked, true, 'the first page of the two sets it');
  const screen = makePage({ format: 'EPUB', viewerRect: { width: 600, height: 900 } }); await screen.api.openPrintDialog(); assert.equal(screen.$('print-portrait').checked, true, 'a book with no fixed pages: the shape of the screen');
  const fetched = [], lazy = makePage({ format: 'CBZ', layout: 'reading-mode', comicPages: [{ name: 'a.jpg', url: '/api/book/x/rar-page?i=3' }], fetchImpl: async url => { fetched.push(url); return { ok: true, blob: async () => new Blob(['x']) }; }, createImageBitmap: bitmapFor({ width: 6546, height: 4500 }) }); await lazy.api.openPrintDialog();
  assert.equal(lazy.$('print-landscape').checked, true, 'a page of a big RAR comic has an address and no bytes: it is fetched to be measured'); assert.deepEqual(fetched, ['/api/book/x/rar-page?i=3', '/api/book/x/rar-page?i=3'], 'once to measure its shape and once for the preview');
});

// ---------------------------------------------------------------------------------------------------- Ctrl+P
test('Ctrl+P is the menu\'s only where the app can print; in a browser it stays the browser\'s own', () => {
  assert.ok(reader.includes("(event.key==='p'||event.key==='P')&&printAvailable()){event.preventDefault();openPrintDialog();return;}"), 'swallowed only when there are printers to choose from');
  const page = makePage(); assert.equal(page.api.printDialogOpen(), false);
});

// ---------------------------------------------------------------------------------------------------- the app's handlers
function handlers({ zoom = 1.25, local = true, sweeps = [] } = {}) {
  const registered = new Map(), captured = []; let sweepsDone = 0;
  const window = { id: 'library' }, fromWebContents = contents => (contents.window ?? null);
  const run = new Function('ipcMain', 'BrowserWindow', 'appWindows', 'printing', 'fs', 'os', 'let printingNow = false;\n' + cutFunction(main, 'registerPrintingHandlers') + '\nreturn registerPrintingHandlers;')(
    { handle: (name, fn) => registered.set(name, fn) }, { fromWebContents }, new Set([window]), { sweepLeftovers: async () => { sweepsDone++; return 0; }, listPrinters: async () => [], runJob: async () => ({ ok: true }) }, fs, os);
  run();
  const sender = { window: local ? window : null, ...(zoom === null ? {} : { getZoomFactor: () => zoom }), capturePage: async rect => { captured.push(rect); return { toPNG: () => Buffer.from('png') }; } };
  return { call: (rect, from = sender) => registered.get('leaf:capture-viewer')({ sender: from }, rect), captured, sweeps: () => sweepsDone, sender };
}
test('the page is photographed where it is when the window is zoomed (View > Zoom In): the rectangle is scaled by the zoom factor', async () => {
  const app = handlers({ zoom: 1.25 }); const answer = await app.call({ x: 8, y: 16, width: 800, height: 600 });
  assert.equal(answer.ok, true); assert.deepEqual(app.captured, [{ x: 10, y: 20, width: 1000, height: 750 }]);
  const plain = handlers({ zoom: null }); await plain.call({ x: 8, y: 16, width: 800, height: 600 }); assert.deepEqual(plain.captured, [{ x: 8, y: 16, width: 800, height: 600 }], 'no zoom factor: as sent');
  const small = handlers({ zoom: 0.8 }); await small.call({ x: 10, y: 10, width: 500, height: 500 }); assert.deepEqual(small.captured, [{ x: 8, y: 8, width: 400, height: 400 }]);
  const odd = handlers({ zoom: 0 }); await odd.call({ x: 8, y: 16, width: 800, height: 600 }); assert.deepEqual(odd.captured, [{ x: 8, y: 16, width: 800, height: 600 }], 'a zoom that is not a number: 1');
  assert.equal((await handlers({ local: false }).call({ x: 0, y: 0, width: 800, height: 600 })).ok, false, 'only the library window'); assert.equal((await app.call({ x: 0, y: 0, width: 4, height: 600 })).ok, false); assert.equal((await app.call({ x: 0, y: 0, width: 7000, height: 600 })).ok, false, 'the check is on the scaled size');
});
test('the leftovers of earlier jobs are swept when the handlers are registered', () => { assert.equal(handlers().sweeps(), 1); assert.match(main, /printing\.sweepLeftovers\(fs, os\)\.catch\(\(\) => \{\}\);/); });

// ---------------------------------------------------------------------------------------------------- leftovers
test('leftovers: folders of earlier jobs that are older than ten minutes are removed; fresh ones, other names and plain files are not', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-sweeptest-')), fake = { tmpdir: () => base }, old = Date.now() / 1000 - 3600;
  const make = (name, aged = true) => { const folder = path.join(base, name); fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, 'page-001.jpg'), 'x'); if (aged) fs.utimesSync(folder, old, old); return folder; };
  const stale = make('leaf-print-Ab3dEf'), fresh = make('leaf-print-Zz9y8x', false), short = make('leaf-print-abc'), other = make('leaf-printing-abcdef'), unrelated = make('some folder');
  const file = path.join(base, 'leaf-print-FILE12'); fs.writeFileSync(file, 'x'); fs.utimesSync(file, old, old);
  assert.equal(await printing.sweepLeftovers(fs, fake), 1);
  assert.equal(fs.existsSync(stale), false, 'the old one is gone'); for (const keep of [fresh, short, other, unrelated, file]) assert.equal(fs.existsSync(keep), true, path.basename(keep));
  assert.equal(await printing.sweepLeftovers(fs, fake, Date.now() + 11 * 60 * 1000), 1, 'ten minutes later the fresh one is old too'); assert.equal(fs.existsSync(fresh), false);
  assert.equal(await printing.sweepLeftovers(fs, { tmpdir: () => path.join(base, 'no such folder') }), 0, 'no temporary folder: nothing, no crash');
  fs.rmSync(base, { recursive: true, force: true });
  assert.match(printingSource, /fs\.promises\.rm\(folder, \{ recursive: true, force: true, maxRetries: 5, retryDelay: 200 \}\)/, 'a file Windows holds for a moment is tried again');
  assert.deepEqual(Object.keys(printing).includes('sweepLeftovers'), true);
});

// ---- the preview of the printed sheet
// ---------------------------------------------------------------------------------------------------- the preview of the printed sheet
// (the layout rules and their parity with the printed document are in tests/print-preview.test.mjs; here the real dialog code draws the preview)
const lay = (orientation, width, height, language = 'en-US') => { const at = pictureOnSheet(sheetGeometry(orientation, paperForLocale(language)), width, height); return { left: at.left + '%', top: at.top + '%', width: at.width + '%', height: at.height + '%' }; };
const placed = page => { const style = page.$('print-preview-img').style; return { left: style.left, top: style.top, width: style.width, height: style.height }; };
const printedSize = (width, height) => { const full = printSize(width, height, PRINT_LONG_SIDE); return { width: Math.ceil(width * full.scale), height: Math.ceil(height * full.scale) }; };
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

test('the menu opens with a preview of the first page that will print: drawn small (PREVIEW_LONG_SIDE) by the print\'s own code, placed by the size of the PRINTED picture, on a Letter sheet', async () => {
  const page = makePage({ page: 15 }); await page.api.openPrintDialog();
  const small = printSize(612, 792, PREVIEW_LONG_SIDE); assert.deepEqual(page.renders, [{ number: 15, width: Math.ceil(612 * small.scale), height: Math.ceil(792 * small.scale) }], 'one page drawn, and at the preview\'s size, not the 2200 px of the print');
  assert.ok(page.renders[0].height <= PREVIEW_LONG_SIDE + 1 && page.renders[0].height >= PREVIEW_LONG_SIDE - 1);
  const image = page.$('print-preview-img'); assert.equal(image.hidden, false); assert.equal(image.src, page.urls.made[0].url); assert.equal(page.$('print-preview-empty').hidden, true, 'no message when there is a picture'); assert.match(image.alt, /^Preview of page 15 on the sheet$/);
  const full = printedSize(612, 792); assert.deepEqual(placed(page), lay('portrait', full.width, full.height), 'placed as the PRINTED picture (2200 px long) lies on the sheet');
  const sheet = page.$('print-sheet'); assert.equal(sheet.style.props['--sheet-w'], '8.5'); assert.equal(sheet.style.props['--sheet-h'], '11'); assert.equal(sheet.dataset.orientation, 'portrait');
  assert.equal(page.$('print-preview-caption').textContent, 'Page 15'); assert.equal(page.$('print-preview-prev').hidden, true); assert.equal(page.$('print-preview-next').hidden, true, 'one page: no arrows');
  assert.equal(page.$('print-preview-note').textContent, 'Shown on Letter paper; the printer\'s own paper is used when it prints.'); assert.equal(page.$('print-sheet').classes.has('loading'), false);
});

test('the paper follows the computer\'s region (A4 outside the Americas), and the note says which', async () => {
  const page = makePage({ language: 'de-DE' }); await page.api.openPrintDialog();
  assert.equal(page.$('print-sheet').style.props['--sheet-w'], String(210 / 25.4)); assert.equal(page.$('print-sheet').style.props['--sheet-h'], String(297 / 25.4)); assert.match(page.$('print-preview-note').textContent, /^Shown on A4 paper;/);
  const full = printedSize(612, 792); assert.deepEqual(placed(page), lay('portrait', full.width, full.height, 'de-DE'));
});

test('several pages: the arrows step through them (the caption says which), the ends are respected, going back costs no new drawing, and the Pages box is what is previewed', async () => {
  const page = makePage({ page: 15 }); await page.api.openPrintDialog(); page.$('print-pages').value = '3-5'; await page.api.refreshPrintPreview(page.api.printState);
  assert.equal(page.renders.at(-1).number, 3, 'the first of the pages typed'); assert.equal(page.$('print-preview-caption').textContent, 'Page 3 · 1 of 3'); assert.equal(page.$('print-preview-prev').hidden, false); assert.equal(page.$('print-preview-next').hidden, false);
  assert.equal(page.$('print-preview-prev').disabled, true, 'nothing before the first'); assert.equal(page.$('print-preview-next').disabled, false);
  page.api.stepPrintPreview(1); await settle(); assert.equal(page.renders.at(-1).number, 4); assert.equal(page.$('print-preview-caption').textContent, 'Page 4 · 2 of 3'); assert.match(page.$('print-preview-img').alt, /page 4/); assert.equal(page.$('print-preview-prev').disabled, false);
  page.api.stepPrintPreview(1); await settle(); assert.equal(page.$('print-preview-caption').textContent, 'Page 5 · 3 of 3'); assert.equal(page.$('print-preview-next').disabled, true, 'nothing after the last');
  const drawn = page.renders.length; page.api.stepPrintPreview(1); await settle(); assert.equal(page.$('print-preview-caption').textContent, 'Page 5 · 3 of 3', 'past the end: nothing happens'); assert.equal(page.renders.length, drawn);
  page.api.stepPrintPreview(-1); page.api.stepPrintPreview(-1); await settle(); assert.equal(page.$('print-preview-caption').textContent, 'Page 3 · 1 of 3'); assert.equal(page.renders.length, drawn, 'back over pages already drawn: from the kept pictures');
  page.api.stepPrintPreview(-1); await settle(); assert.equal(page.$('print-preview-caption').textContent, 'Page 3 · 1 of 3', 'before the first: nothing happens');
  page.$('print-pages').value = '3-6'; await page.api.refreshPrintPreview(page.api.printState); assert.equal(page.$('print-preview-caption').textContent, 'Page 3 · 1 of 4', 'a new selection starts at its first page'); assert.equal(page.renders.length, drawn, 'and page 3 was already drawn');
  page.api.stepPrintPreview(1); await settle(); page.$('print-pages').value = '3-7'; await page.api.refreshPrintPreview(page.api.printState); assert.equal(page.$('print-preview-caption').textContent, 'Page 3 · 1 of 5');
});

test('typing is waited for (a moment after the last key), and a Pages box that is not a page list says how to get a preview instead of showing a wrong one', async () => {
  const page = makePage({ page: 15 }); await page.api.openPrintDialog(); const before = page.renders.length;
  page.$('print-pages').value = '7'; page.api.schedulePrintPreview(); page.$('print-pages').value = '8'; page.api.schedulePrintPreview(); await tick(); assert.equal(page.renders.length, before, 'nothing is drawn while the typing goes on');
  await new Promise(resolve => setTimeout(resolve, 420)); await settle(); assert.deepEqual(page.renders.slice(before).map(render => render.number), [8], 'one drawing, of what was typed last');
  for (const text of ['', 'abc', '5-3', '999', '0']) { page.$('print-pages').value = text; await page.api.refreshPrintPreview(page.api.printState); assert.equal(page.$('print-preview-img').hidden, true, JSON.stringify(text)); assert.equal(page.$('print-preview-empty').hidden, false); assert.equal(page.$('print-preview-empty').textContent, 'Type the pages to print to see a preview.'); assert.equal(page.$('print-preview-caption').textContent, ''); assert.equal(page.$('print-preview-prev').hidden, true); }
  const drawn = page.renders.length; page.$('print-pages').value = '12'; await page.api.refreshPrintPreview(page.api.printState); assert.equal(page.renders.length, drawn + 1); assert.equal(page.$('print-preview-img').hidden, false); assert.equal(page.$('print-preview-empty').hidden, true, 'and a good list brings the picture back');
});

test('the orientation reshapes the sheet and puts the picture where it lies there, without drawing the page again', async () => {
  const page = makePage({ page: 15 }); await page.api.openPrintDialog(); const drawn = page.renders.length, full = printedSize(612, 792);
  page.$('print-landscape').checked = true; page.$('print-portrait').checked = false; page.api.previewSheetUpdate();
  assert.equal(page.$('print-sheet').style.props['--sheet-w'], '11'); assert.equal(page.$('print-sheet').style.props['--sheet-h'], '8.5'); assert.equal(page.$('print-sheet').dataset.orientation, 'landscape');
  assert.deepEqual(placed(page), lay('landscape', full.width, full.height), 'the same page, smaller on the lower sheet'); assert.equal(page.renders.length, drawn, 'no new drawing');
  page.$('print-landscape').checked = false; page.$('print-portrait').checked = true; page.api.previewSheetUpdate(); assert.deepEqual(placed(page), lay('portrait', full.width, full.height));
  const wide = makePage({ page: 15, pageSize: { width: 792, height: 612 } }); await wide.api.openPrintDialog();
  assert.equal(wide.$('print-landscape').checked, true, 'a wide page is offered across the paper first'); assert.equal(wide.$('print-sheet').dataset.orientation, 'landscape', 'and the sheet already is across when the preview first shows'); const wideFull = printedSize(792, 612); assert.deepEqual(placed(wide), lay('landscape', wideFull.width, wideFull.height));
});

test('a picture that is small is shown as small on the sheet, as it will print (a 600 x 900 comic page is not blown up to fill it); a large one is fitted; the picture is the page\'s own', async () => {
  const bitmapFor = size => async () => ({ ...size, close() {} });
  const small = makePage({ format: 'CBZ', layout: 'reading-mode', comicPages: [{ data: new Blob(['x']) }], createImageBitmap: bitmapFor({ width: 600, height: 900 }) }); await small.api.openPrintDialog();
  assert.deepEqual(placed(small), lay('portrait', 600, 900)); near(parseFloat(small.$('print-preview-img').style.width), 600 / 96 / 8.5 * 100); assert.ok(parseFloat(small.$('print-preview-img').style.width) < 80, 'well inside the sheet: it is not enlarged');
  const big = makePage({ format: 'CBZ', layout: 'reading-mode', comicPages: [{ data: new Blob(['x']) }], createImageBitmap: bitmapFor({ width: 6546, height: 4500 }) }); await big.api.openPrintDialog();
  const printed = printSize(6546, 4500, 3300); assert.equal(big.$('print-landscape').checked, true); assert.deepEqual(placed(big), lay('landscape', printed.width, printed.height), 'the picture that is printed is 3300 px long at most');
  assert.equal(big.$('print-preview-caption').textContent, 'Page 1'); assert.match(big.$('print-preview-img').alt, /page 1/);
});
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' is not ' + expected); }

test('the page numbers in the caption are the ones typed: the book\'s own labels when the Pages box uses them, places in the file when it does not', async () => {
  const body = makePage({ numbering: { offset: 10 }, page: 15 }); await body.api.openPrintDialog(); assert.equal(body.$('print-pages').value, '5'); assert.equal(body.$('print-preview-caption').textContent, 'Page 5'); assert.equal(body.renders.at(-1).number, 15, 'the file page the number leads to');
  body.$('print-pages').value = '5-6'; await body.api.refreshPrintPreview(body.api.printState); assert.equal(body.$('print-preview-caption').textContent, 'Page 5 · 1 of 2'); body.api.stepPrintPreview(1); await settle(); assert.equal(body.$('print-preview-caption').textContent, 'Page 6 · 2 of 2'); assert.equal(body.renders.at(-1).number, 16);
  const front = makePage({ numbering: { offset: 10 }, page: 3 }); await front.api.openPrintDialog(); assert.equal(front.$('print-pages').value, '3'); assert.equal(front.$('print-preview-caption').textContent, 'Page 3', 'places in the file are shown as places in the file, not as the printed labels'); assert.equal(front.renders.at(-1).number, 3);
});

test('a book with no fixed pages previews the picture of the screen that will be printed, taken once as the menu opens; if it cannot be taken the menu still opens, with a message in place of the picture', async () => {
  const page = makePage({ format: 'EPUB', viewerRect: { width: 640, height: 900 }, createImageBitmap: async () => ({ width: 640, height: 900, close() {} }) }); await page.api.openPrintDialog();
  assert.deepEqual(placed(page), lay('portrait', 640, 900)); assert.equal(page.$('print-preview-caption').textContent, 'The page on the screen'); assert.equal(page.$('print-preview-prev').hidden, true); assert.equal(page.$('print-preview-img').src, page.urls.made[0].url); assert.match(page.urls.made[0].blob.type, /png/);
  assert.equal(page.renders.length, 0, 'no page is drawn: there are no pages');
  const failed = makePage({ format: 'EPUB', captureViewer: async () => ({ ok: false, error: 'The page could not be captured.' }) }); await failed.api.openPrintDialog();
  assert.equal(failed.$('print-backdrop').classList.contains('open'), true); assert.equal(failed.$('print-preview-img').hidden, true); assert.equal(failed.$('print-preview-empty').textContent, 'The page could not be captured.'); assert.equal(failed.$('print-go').disabled, false, 'and it can still be printed');
  const refused = makePage({ format: 'EPUB', captureViewer: async () => { throw new Error('boom'); } }); await refused.api.openPrintDialog(); assert.equal(refused.$('print-preview-empty').textContent, 'boom'); assert.equal(refused.api.printState === null, false);
});

test('a picture that cannot be drawn leaves a message and the menu working; one that is still being drawn when the person asks for another page does not replace it', async () => {
  const broken = makePage({ page: 15, onPdfRender: () => { throw new Error('the page failed to draw'); } }); const warnings = []; const warn = console.warn; console.warn = (...a) => warnings.push(a);
  try { await broken.api.openPrintDialog(); } finally { console.warn = warn; }
  assert.equal(broken.$('print-preview-empty').textContent, 'The preview could not be drawn.'); assert.equal(broken.$('print-preview-img').hidden, true); assert.equal(broken.$('print-go').disabled, false, 'printing is not held up by a preview that failed'); assert.ok(warnings.length >= 1); assert.equal(broken.$('print-sheet').classes.has('loading'), false);
  const slow = deferred(), page = makePage({ page: 15, onPdfRender: number => number === 7 ? slow.promise : undefined }); await page.api.openPrintDialog();
  page.$('print-pages').value = '7'; const first = page.api.refreshPrintPreview(page.api.printState); await settle(); assert.equal(page.$('print-sheet').classes.has('loading'), true, 'a page being drawn: the sheet shows it');
  page.$('print-pages').value = '9'; await page.api.refreshPrintPreview(page.api.printState); const nine = page.$('print-preview-img').src; assert.equal(page.$('print-preview-caption').textContent, 'Page 9');
  slow.resolve(); await first; await settle(); assert.equal(page.$('print-preview-img').src, nine, 'the late picture of page 7 did not replace page 9'); assert.equal(page.$('print-preview-caption').textContent, 'Page 9'); assert.equal(page.$('print-sheet').classes.has('loading'), false);
});

test('only the last pictures are kept (the older ones are let go at once), and closing the menu lets go of every one and clears the picture; an answer that comes after the menu is closed is let go too', async () => {
  const late = deferred(), page = makePage({ page: 1, total: 40, onPdfRender: number => number === 30 ? late.promise : undefined }); await page.api.openPrintDialog();
  for (let n = 2; n <= 9; n++) { page.$('print-pages').value = String(n); await page.api.refreshPrintPreview(page.api.printState); }
  assert.equal(page.urls.made.length, 9); assert.equal(page.urls.revoked.length, 3, 'six are kept: 1, 2 and 3 went'); assert.deepEqual(page.urls.revoked, [page.urls.made[0].url, page.urls.made[1].url, page.urls.made[2].url]);
  page.$('print-pages').value = '30'; const pending = page.api.refreshPrintPreview(page.api.printState); await settle();
  page.api.closePrintDialog(); assert.equal(page.api.printState, null); assert.equal(page.$('print-preview-img').hidden, true); assert.equal(page.$('print-preview-img').src, '', 'the picture is cleared');
  const afterClose = page.urls.revoked.length; assert.equal(afterClose, 9, 'the six that were kept are let go by closing: all nine made are revoked'); assert.equal(new Set(page.urls.revoked).size, page.urls.revoked.length, 'nothing is let go twice');
  late.resolve(); await pending; await settle(); assert.equal(page.urls.made.length, 10); assert.equal(page.urls.revoked.length, 10, 'the picture that arrived after closing was let go as well: every picture made is revoked'); assert.deepEqual([...page.urls.revoked].sort(), page.urls.made.map(made => made.url).sort());
});

test('while the pages are being prepared or sent the preview stands still (no new drawing, the arrows are off); what is sent to the printer is the same as before: each page\'s type and data only', async () => {
  const sent = deferred(), reached = deferred(), received = [], page = makePage({ page: 15, printPages: async job => { received.push(job); reached.resolve(); return sent.promise; } });
  await page.api.openPrintDialog(); page.$('print-pages').value = '3-4'; await page.api.refreshPrintPreview(page.api.printState); const run = page.api.runPrint(); await reached.promise; await tick();
  const drawn = page.renders.length; page.api.stepPrintPreview(1); await page.api.refreshPrintPreview(page.api.printState); await settle(); assert.equal(page.renders.length, drawn, 'nothing is drawn for the preview now'); assert.equal(page.api.printState.preview.index, 0, 'and the position in the pages does not move either'); assert.equal(page.$('print-preview-prev').disabled, true); assert.equal(page.$('print-preview-next').disabled, true);
  assert.equal(received.length, 1); assert.deepEqual(received[0].pages.map(item => Object.keys(item).sort()), [['data', 'type'], ['data', 'type']], 'the pictures, as before: no sizes or other extras go to the printer'); assert.ok(received[0].pages.every(item => item.type === 'jpeg'));
  const printSides = page.renders.filter(render => render.number === 3 || render.number === 4).map(render => Math.max(render.width, render.height)); assert.ok(printSides.includes(PRINT_LONG_SIDE) || printSides.some(side => side >= PRINT_LONG_SIDE - 1), 'the print itself still draws at the full size');
  sent.resolve({ ok: true, printer: 'Office Laser' }); await run; assert.equal(page.api.printState, null);
});

test('after a print that failed the arrows are right again: off at the first page, on toward the next', async () => {
  const page = makePage({ page: 15, printPages: async () => ({ ok: false, error: 'The printer is offline.' }) });
  await page.api.openPrintDialog(); page.$('print-pages').value = '3-4'; await page.api.refreshPrintPreview(page.api.printState);
  await page.api.runPrint(); assert.equal(page.api.printState === null, false, 'the menu stays open after a failure');
  assert.equal(page.$('print-preview-prev').disabled, true, 'still on the first of the pages'); assert.equal(page.$('print-preview-next').disabled, false);
  page.api.stepPrintPreview(1); await settle(); assert.equal(page.$('print-preview-caption').textContent, 'Page 4 · 2 of 2');
});
test('the picture of the screen is let go when the menu closes', async () => {
  const page = makePage({ format: 'EPUB', viewerRect: { width: 640, height: 900 }, createImageBitmap: async () => ({ width: 640, height: 900, close() {} }) });
  await page.api.openPrintDialog(); assert.equal(page.urls.made.length, 1); assert.equal(page.urls.revoked.length, 0, 'kept while the menu is open');
  page.api.closePrintDialog(); assert.deepEqual(page.urls.revoked, [page.urls.made[0].url]);
});

test('a drawing that fails after a newer page was already shown does not put its message over the newer picture', async () => {
  const slow = deferred(), page = makePage({ page: 15, onPdfRender: number => number === 7 ? slow.promise.then(() => { throw new Error('late failure'); }) : undefined }); await page.api.openPrintDialog();
  const warn = console.warn, warnings = []; console.warn = (...a) => warnings.push(a);
  try {
    page.$('print-pages').value = '7'; const first = page.api.refreshPrintPreview(page.api.printState); await settle();
    page.$('print-pages').value = '9'; await page.api.refreshPrintPreview(page.api.printState); assert.equal(page.$('print-preview-caption').textContent, 'Page 9');
    slow.resolve(); await first; await settle();
  } finally { console.warn = warn; }
  assert.equal(page.$('print-preview-img').hidden, false, 'page 9 is still shown'); assert.equal(page.$('print-preview-empty').hidden, true, 'and no message came over it'); assert.equal(page.$('print-preview-caption').textContent, 'Page 9'); assert.equal(warnings.length, 0, 'a drawing that was replaced is not reported');
});

test('a wide page turns the sheet across as soon as the menu knows the page is wide, before its picture is drawn', async () => {
  const slow = deferred(), page = makePage({ page: 15, pageSize: { width: 792, height: 612 }, onPdfRender: () => slow.promise });
  const opening = page.api.openPrintDialog(); await settle();
  assert.equal(page.$('print-landscape').checked, true); assert.equal(page.$('print-sheet').dataset.orientation, 'landscape'); assert.equal(page.$('print-sheet').style.props['--sheet-w'], '11');
  slow.resolve(); await opening; assert.equal(page.$('print-preview-img').hidden, false);
});