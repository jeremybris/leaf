// The PDF Tools tab of Settings: choose a PDF (one of the library, or any with Browse), choose a tool, press Run. The program does the work on the file (src/main/pdftools) and writes the result as a NEW file beside the original; this page does what needs a browser
// engine (the pictures of the pages for the automatic crop, pdf.js) and opens the PDF in the reader for the four page tools that already live there (Rotate, Insert, Delete, Move).
import { acquirePdfDocument, releasePdfDocument, pdfjsLib } from './pdf-documents.js';
import { LINK_TARGETS, linkOptions, placeList, EXTRACT_MODES, extractOptions, organizeOptions, combineOptions, arrangementChanged, REDACT_FILLS, REDACT_DPI, REDACT_DEFAULTS, redactOptions, redactPagesOptions, PROPERTY_FIELDS, propertiesOptions, SANITIZE_KINDS, sanitizeOptions, PAGE_TOOLS, PAGE_TOOLS_NOTE, NUMBER_POSITIONS, NUMBER_FORMATS, NUMBER_COLORS, CROP_MODES, CROP_DEFAULTS, NUMBER_DEFAULTS, pageList, matchBooks, bookLabel, isPdfBook, cropOptions, numberOptions, advancedOptions, COMPRESS_LIMIT, isPasswordMessage, sizeText } from './pdf-tools-plan.js';
import { compressPdf, browserCodec, PRESETS, ADVANCED_DEFAULTS } from './pdf-compress.js';
import { wireCreate } from './pdf-tools-create.js';
import { redactPdf, findInPage, browserRender, browserMeasure, helveticaWidth } from './pdf-redact.js';
import { matchersFor, createSearcher, PRESETS as FIND_PRESETS } from './redact-search.js';
import { createRedactView, countBoxes, boxText } from './pdf-redact-view.js';
import { createOrganizeView } from './pdf-organize-view.js';
import { wireCombine } from './pdf-tools-combine.js';
import { wireStamps } from './pdf-tools-stamp.js';
import { wireAttach } from './pdf-tools-attach.js';

// pdf.js paints a page in slices and waits for an animation frame between two of them; a window that is minimized or covered gets none, so the slices are separated by a message.
const sliceChannel = new MessageChannel(), slicesWaiting = [];
sliceChannel.port1.onmessage = () => { const next = slicesWaiting.shift(); if (next) next(); };
const continueSoon = resume => { slicesWaiting.push(resume); sliceChannel.port2.postMessage(0); };
class Cancelled extends Error { constructor() { super('Stopped.'); this.name = 'Cancelled'; } }

// The part of a page that has ink on it, as a box in the page's own units [x0, y0, x1, y1], found in a small picture of the page; null for a page with nothing on it.
export async function inkBox(page, { longSide = 500, threshold = 240, speck = 2 } = {}) {
  const base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(2, longSide / Math.max(base.width, base.height)) });
  const width = Math.max(1, Math.ceil(viewport.width)), height = Math.max(1, Math.ceil(viewport.height)), canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true }); context.fillStyle = '#fff'; context.fillRect(0, 0, width, height);
  try {
    const painting = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)', intent: 'print' }); painting.onContinue = continueSoon; await painting.promise;
    const data = context.getImageData(0, 0, width, height).data, rows = new Uint32Array(height), columns = new Uint32Array(width);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const at = (y * width + x) * 4; if (data[at] < threshold || data[at + 1] < threshold || data[at + 2] < threshold) { rows[y]++; columns[x]++; } }
    let top = 0, bottom = height - 1, left = 0, right = width - 1;
    while (top < height && rows[top] < speck) top++; while (bottom > top && rows[bottom] < speck) bottom--; while (left < width && columns[left] < speck) left++; while (right > left && columns[right] < speck) right--;
    if (top >= bottom || left >= right) return null;
    const a = viewport.convertToPdfPoint(left, bottom + 1), b = viewport.convertToPdfPoint(right + 1, top);
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  } finally { page.cleanup(); canvas.width = canvas.height = 0; }
}

export function wirePdfToolsTab({ request, toast, leaf, getBooks, openBookId = () => null, runPageTool }) {
  const el = id => document.getElementById(id), panel = el('settings-panel-pdftools');
  if (!panel) return null;
  if (!leaf || typeof leaf.pdfToolsPick !== 'function') { el('settings-tab-pdftools')?.remove(); panel.remove(); return null; }
  const state = { source: null, form: '', running: false, cancelled: false, startedAt: 0, cancellable: false, lastBookId: '', tokens: new Map(), text: '', output: '', boxes: new Map(), props: null, arrangement: null, arrangementTotal: 0, placeBoxes: new Map() };
  const FORMS = { crop: { label: 'Crop PDF', run: 'Crop' }, 'page-numbers': { label: 'Page Numbers', run: 'Add the Page Numbers' }, 'compress-reduce': { label: 'Reduce File Size', run: 'Reduce the File Size' }, 'compress-advanced': { label: 'Advanced Optimization', run: 'Optimize' }, unlock: { label: 'Unlock PDF', run: 'Unlock' }, repair: { label: 'Repair PDF', run: 'Repair' },
    'redact-boxes': { label: 'Redact Text and Images', run: 'Cover the Places' }, 'redact-find': { label: 'Find Text and Redact', run: 'Find the Words and Cover Them' }, 'redact-pages': { label: 'Redact Pages', run: 'Cover the Pages' }, properties: { label: 'Set Properties', run: 'Set the Properties' }, sanitize: { label: 'Sanitize Document', run: 'Take It Out' },
    extract: { label: 'Extract', run: 'Extract the Pages' }, organize: { label: 'Organize Pages', run: 'Make the New PDF' }, combine: { label: 'Combine Files', run: 'Put Them Together' }, headerfooter: { label: 'Header and Footer', run: 'Add' }, watermark: { label: 'Watermark', run: 'Add' }, background: { label: 'Background', run: 'Add' }, bates: { label: 'Bates Numbering', run: 'Add' }, text: { label: 'Text', run: 'Add' }, image: { label: 'Images', run: 'Add' }, link: { label: 'Link', run: 'Add the Links' }, attach: { label: 'Attach File', run: 'Attach' },
    'create-single': { label: 'Single File', run: 'Make the PDF' }, 'create-multiple': { label: 'Multiple Files', run: 'Put Them in One PDF' }, 'create-separate': { label: 'Separate PDFs', run: 'Make a PDF of Each' }, 'create-images': { label: 'Images', run: 'Make the PDF of the Pictures' }, 'create-clipboard': { label: 'Clipboard', run: 'Make a PDF of the Clipboard' }, 'create-blank': { label: 'Blank Page', run: 'Make the Blank Pages' } };
  const fill = (select, entries, value) => { select.replaceChildren(...entries.map(([key, text]) => { const option = document.createElement('option'); option.value = String(key); option.textContent = text; return option; })); select.value = String(value); };
  const post = (url, body) => request(url, { method: 'POST', body: JSON.stringify(body || {}) });
  // A token the program is told to forget is forgotten here too (a PDF chosen with Browse and a library book can be the same file, hence the same token).
  const forgetToken = token => { leaf.pdfToolsForget?.([token]); for (const [id, kept] of state.tokens) if (kept === token) state.tokens.delete(id); };

  // Create PDF (pdf-tools-create.js): its own lists of files and choices; it needs no PDF to be chosen above
  const isCreate = form => String(form).startsWith('create-');
  const noSource = form => isCreate(form) || form === 'combine';   // (these forms choose their own files)
  const create = wireCreate({ el, leaf, toast, ui: { running: () => state.running, isCancelled: () => state.cancelled, setText: text => { state.text = text; draw(); }, setProgress: fraction => setProgress(fraction), setCancellable: value => { state.cancellable = value; draw(); }, draw: () => draw() } });

  // ---- choosing the PDF
  function listBooks() {
    const select = el('pdft-book'), chosen = state.source?.bookId || '';
    const { shown, more } = matchBooks(getBooks(), el('pdft-find').value, { first: [chosen, openBookId(), state.lastBookId] });
    const chosenBook = chosen ? getBooks().find(book => book.id === chosen) : null;
    if (chosen && !chosenBook) { state.source = null; state.text = ''; state.output = ''; sourceChanged(); }   // (the book was taken out of the library)
    const entries = [['', shown.length || more ? 'Choose a PDF of your library.' : 'No PDF of your library matches.'], ...shown.map(book => [book.id, bookLabel(book)])];
    if (chosenBook && !shown.some(book => book.id === chosen)) entries.splice(1, 0, [chosen, '✓ ' + bookLabel(chosenBook)]);   // (the PDF that Run acts on is always in the list, whatever is typed in the box)
    fill(select, entries, chosenBook ? chosen : '');
    if (more) { const option = document.createElement('option'); option.disabled = true; option.textContent = '… and ' + more + ' more: type in the box above to narrow the list.'; select.appendChild(option); }
    if (!state.source) { const open = openBookId(); if (open && shown.some(book => book.id === open)) { select.value = open; state.source = { kind: 'book', bookId: open }; sourceChanged(); } }
  }
  const currentBook = () => (state.source?.kind === 'book' ? getBooks().find(book => book.id === state.source.bookId) : null);
  function sourceNote() {
    const note = el('pdft-source-note'), source = state.source;
    if (source?.kind === 'file') { note.textContent = source.name + ' — ' + sizeText(source.size) + ' · ' + source.folder + '. (Rotate, Insert, Delete and Move work on the PDFs of your library.)'; note.hidden = false; }
    else { note.textContent = ''; note.hidden = true; }
  }
  const sourceBytes = () => (state.source?.kind === 'file' ? Number(state.source.size) || 0 : Number(currentBook()?.bytes) || 0);
  async function tokenOf() {
    const source = state.source; if (!source) throw new Error('Choose a PDF first.');
    if (source.kind === 'file') return source.token;
    if (!state.tokens.has(source.bookId)) { const added = await post('/api/pdf-tools/source', { bookId: source.bookId }); state.tokens.set(source.bookId, added.token); }
    return state.tokens.get(source.bookId);
  }

  // ---- drawing
  function draw() {
    const hasSource = !!state.source, library = state.source?.kind === 'book' && isPdfBook(currentBook());
    for (const button of panel.querySelectorAll('[data-pdft-page]')) button.disabled = state.running || !library;
    for (const button of panel.querySelectorAll('[data-pdft-form]')) { button.classList.toggle('active', button.dataset.pdftForm === state.form); button.setAttribute('aria-pressed', button.dataset.pdftForm === state.form ? 'true' : 'false'); button.disabled = state.running; }
    for (const [name] of Object.entries(FORMS)) el('pdft-form-' + name).hidden = state.form !== name;
    const auto = el('pdft-crop-mode').value === 'auto';
    for (const row of panel.querySelectorAll('[data-pdft-crop="margins"]')) row.hidden = auto;
    for (const row of panel.querySelectorAll('[data-pdft-crop="auto"]')) row.hidden = !auto;
    el('pdft-source-block').hidden = noSource(state.form); create.draw(state.form); combine.draw();
    if (stamps.families.includes(state.form)) stamps.draw(state.form);
    panel.querySelector('[data-pdft-every]').hidden = el('pdft-ex-mode').value !== 'every';
    el('pdft-og-count').textContent = state.arrangement ? state.arrangement.length + (state.arrangement.length === 1 ? ' page' : ' pages') + ' in the new order.' : 'The pages are as they are.'; el('pdft-og-open').disabled = state.running || !hasSource; el('pdft-og-reset').disabled = state.running || !state.arrangement;
    for (const code of ['tx', 'im', 'lk']) { el('pdft-' + code + '-count').textContent = boxText(state.placeBoxes); el('pdft-' + code + '-open').disabled = state.running || !hasSource; el('pdft-' + code + '-clear').disabled = state.running || view.isOpen() || !countBoxes(state.placeBoxes).marks; }
    const toAddress = el('pdft-lk-target').value !== 'page'; for (const row of panel.querySelectorAll('[data-pdft-lk]')) row.hidden = (row.dataset.pdftLk === 'url') !== toAddress;
    if (state.form === 'attach') attach.draw();
    el('pdft-redact-options').hidden = !(state.form === 'redact-boxes' || state.form === 'redact-find');
    el('pdft-rb-count').textContent = boxText(state.boxes); el('pdft-rb-open').disabled = state.running || !hasSource; el('pdft-rb-clear').disabled = state.running || view.isOpen() || !countBoxes(state.boxes).marks;
    const run = el('pdft-run'); run.hidden = !state.form || state.running; run.disabled = runDisabled(hasSource); run.textContent = runLabel();
    el('pdft-cancel').hidden = !state.running || !state.cancellable; el('pdft-find').disabled = state.running; el('pdft-book').disabled = state.running; el('pdft-browse').disabled = state.running;
    for (const control of panel.querySelectorAll('.pdft-form input, .pdft-form select, .pdft-form textarea')) control.disabled = state.running;
    const status = el('pdft-status'); status.textContent = state.text; status.hidden = !state.text;
    el('pdft-show').hidden = !state.output || state.running;
  }
  function setProgress(fraction) { const bar = el('pdft-progress'); bar.hidden = fraction === null; if (fraction !== null) bar.firstElementChild.style.width = Math.max(0, Math.min(100, Math.round(fraction * 100))) + '%'; }
  const clearPassword = () => { const box = el('pdft-unlock-password'); if (box) box.value = ''; };   // (a password is typed for one run: not left in the box when the tool, the PDF or the dialog changes)
  function openForm(name) { clearPassword(); view.close(); organizeView.close(); state.form = state.form === name ? '' : name; state.text = ''; state.output = ''; draw(); if (state.form === 'properties') loadProperties(); if (stamps.families.includes(state.form)) stamps.opened(state.form); if (state.form === 'attach') attach.opened(); }

  const refreshList = () => { if (!panel.hidden && !state.running) { listBooks(); sourceNote(); draw(); } };
  window.addEventListener('leaf-library', refreshList);

  // ---- the work
  async function autoBoxes(token, pages) {
    const url = '/api/pdf-tools/source/' + token; let doc; state.cancellable = true; draw();
    try { doc = await acquirePdfDocument(url, { url }, { priority: true }); } catch (error) { throw new Error('The PDF cannot be opened (' + (error?.message || 'unknown error') + ').'); }
    try {
      const chosen = pageList(el('pdft-crop-pages').value, doc.numPages); if (chosen.error) throw new Error(chosen.error);
      const boxes = []; let blank = 0;
      for (const [n, index] of chosen.pages.entries()) {
        if (state.cancelled) throw new Cancelled(); state.text = 'Looking at page ' + (index + 1) + ' of ' + doc.numPages + '…'; draw(); setProgress(n / chosen.pages.length);
        const box = await inkBox(await doc.getPage(index + 1)); if (box) boxes.push({ page: index, box }); else blank++;
      }
      return { boxes, blank };
    } finally { releasePdfDocument(url); }
  }
  // Compress PDF: the window reads the PDF, saves its pictures again (it has the picture codecs), and hands the new PDF to the program, which writes it beside the original when it is smaller.
  async function compress(token, options) {
    if (sourceBytes() > COMPRESS_LIMIT) throw new Error('This PDF is too large to compress here (over ' + sizeText(COMPRESS_LIMIT) + ').');
    state.text = 'Reading the PDF…'; state.cancellable = true; draw();
    const response = await fetch('/api/pdf-tools/source/' + token); if (!response.ok) throw new Error('The PDF cannot be read.');
    const source = new Uint8Array(await response.arrayBuffer()); if (state.cancelled) throw new Cancelled();
    const { bytes, report } = await compressPdf(source, options, browserCodec(), { isCancelled: () => state.cancelled, onProgress: (done, total) => { state.text = 'Picture ' + done + ' of ' + total + '…'; setProgress(done / Math.max(1, total)); draw(); } });
    if (state.cancelled) throw new Cancelled();
    state.cancellable = false; state.text = 'Writing the new PDF…'; draw(); setProgress(1);
    const sent = await fetch('/api/pdf-tools/result/' + token + '?tool=compress&replaced=' + report.replaced, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
    const reply = await sent.json().catch(() => ({})); if (!sent.ok) throw new Error(reply.error || 'The program did not take the PDF.');
    return reply;
  }
  // ---- Redact PDF: the boxes chosen by hand (pdf-redact-view.js), the words found (pdf-redact.js), and the other tools that the program does itself
  const view = createRedactView({ el, onChange: () => draw() });
  const sourceChanged = () => { view.close(); state.boxes = new Map(); state.props = null; fillProperties({}); organizeView.close(); state.arrangement = null; stamps.sourceChanged(state.form); state.placeBoxes = new Map(); attach.sourceChanged(state.form === 'attach'); if (state.form === 'properties') loadProperties(); };
  async function openSource(token) { const url = '/api/pdf-tools/source/' + token; try { return { url, pdf: await acquirePdfDocument(url, { url }, { priority: true }) }; } catch (error) { throw new Error('The PDF cannot be opened (' + (error?.message || 'unknown error') + ').'); } }
  async function chooseBoxes() {
    if (!state.source || state.running) return;
    const wanted = state.source; let opened; try { opened = await openSource(await tokenOf()); } catch (error) { state.text = String(error?.message || 'The PDF cannot be opened.'); draw(); return; }
    if (state.source !== wanted) { releasePdfDocument(opened.url); draw(); return; }   // (another PDF was chosen while this one was opening)
    try { await view.open(opened.pdf, state.boxes, { review: false }); } finally { releasePdfDocument(opened.url); draw(); }
  }
  async function loadProperties() {
    const wanted = state.source; if (!wanted) { state.props = null; fillProperties({}); return; }
    let opened; try { opened = await openSource(await tokenOf()); } catch { if (state.source === wanted) { state.props = null; fillProperties({}); } return; }
    try {
      const info = (await opened.pdf.getMetadata()).info || {}, values = { title: info.Title, author: info.Author, subject: info.Subject, keywords: info.Keywords, creator: info.Creator, producer: info.Producer };
      if (state.source === wanted) { state.props = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value ?? '')])); fillProperties(state.props); }
    } catch { if (state.source === wanted) { state.props = null; fillProperties({}); } } finally { releasePdfDocument(opened.url); }
  }
  const fillProperties = values => { for (const [key] of PROPERTY_FIELDS) el('pdft-pr-' + key).value = String(values?.[key] ?? ''); };
  // Find text and redact / Redact text and images: the window finds the places, makes the pages that have one into pictures with the places filled in, checks the new file by reading it again, and hands it to the program.
  async function redactInWindow(token, mode) {
    if (sourceBytes() > COMPRESS_LIMIT) throw new Error('This PDF is too large to redact here (over ' + sizeText(COMPRESS_LIMIT) + ').');
    const parsed = redactOptions({ fill: el('pdft-rd-fill').value, dpi: el('pdft-rd-dpi').value, keepText: el('pdft-rd-keep').checked }); if (parsed.error) throw new Error(parsed.error);
    let matchers = null, pageText = '';
    if (mode === 'redact-find') {
      const found = matchersFor({ terms: el('pdft-rf-terms').value, presets: FIND_PRESETS.filter(preset => el('pdft-rf-' + preset.id).checked).map(preset => preset.id), matchCase: el('pdft-rf-case').checked, wholeWord: el('pdft-rf-whole').checked, pattern: el('pdft-rf-pattern').checked });
      if (found.error) throw new Error(found.error); matchers = found.matchers; pageText = el('pdft-rf-pages').value;
    }
    state.text = 'Opening the PDF…'; state.cancellable = true; draw();
    const opened = await openSource(token);
    try {
      const pdf = opened.pdf; let perPage = new Map(), needles = [];
      if (mode === 'redact-boxes') { for (const [index, rects] of state.boxes) if (rects.length && index < pdf.numPages) perPage.set(index, rects.map(rect => rect.slice())); }
      else {
        const chosen = pageList(pageText, pdf.numPages); if (chosen.error) throw new Error(chosen.error);
        const searcher = createSearcher(), measure = browserMeasure();
        try {
          for (const [n, index] of chosen.pages.entries()) {
            if (state.cancelled) throw new Cancelled(); state.text = 'Looking at page ' + (index + 1) + ' of ' + pdf.numPages + '…'; draw(); setProgress(n / chosen.pages.length);
            const page = await pdf.getPage(index + 1); let result; try { result = await findInPage(page, matchers, searcher, measure); } finally { page.cleanup(); }
            if (result.rects.length) { perPage.set(index, result.rects); needles.push(...result.matched); }
          }
        } finally { searcher.close(); }
        if (!perPage.size) throw new Error('Nothing was found, so nothing was written.');
        if (el('pdft-rf-look').checked) {
          const places = countBoxes(perPage); state.text = 'Found ' + places.marks + (places.marks === 1 ? ' place' : ' places') + ' on ' + places.pages + (places.pages === 1 ? ' page' : ' pages') + '. Look at them, then press Cover These Places.'; state.cancellable = false; draw();
          const reviewed = await view.open(pdf, perPage, { review: true, page: Math.min(...perPage.keys()) }); if (!reviewed) throw new Cancelled();
          perPage = new Map([...reviewed].filter(([, rects]) => rects.length)); needles = []; state.cancellable = true; draw();
        }
      }
      if (!perPage.size) throw new Error(mode === 'redact-boxes' ? 'Choose the places to cover first.' : 'No place is left to cover.');
      const response = await fetch('/api/pdf-tools/source/' + token); if (!response.ok) throw new Error('The PDF cannot be read.');
      const source = new Uint8Array(await response.arrayBuffer()); if (state.cancelled) throw new Cancelled();
      const result = await redactPdf(source, pdf, perPage, { ...parsed.options, needles }, {
        render: browserRender, measure: browserMeasure(), width: helveticaWidth(), openBytes: bytes => pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise,
        isCancelled: () => state.cancelled, onProgress: (done, total) => { state.text = done >= total ? 'Checking the new PDF…' : 'Covering page ' + (done + 1) + ' of ' + total + '…'; setProgress(done / Math.max(1, total)); draw(); },
      });
      if (state.cancelled) throw new Cancelled();
      state.cancellable = false; state.text = 'Writing the new PDF…'; draw(); setProgress(1);
      const sent = await fetch('/api/pdf-tools/result/' + token + '?tool=redact&pages=' + result.pages + '&marks=' + result.marks, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: result.bytes });
      const reply = await sent.json().catch(() => ({})); if (!sent.ok) throw new Error(reply.error || 'The program did not take the PDF.');
      return { ...reply, notes: [...(reply.notes || []), ...result.notes] };
    } finally { releasePdfDocument(opened.url); }
  }
  // ---- Edit PDF: Organize (the page grid), Combine (its list of PDFs) and the marks (header and footer, watermark, background, Bates numbers)
  const organizeView = createOrganizeView({ el, onChange: () => draw() });
  const combine = wireCombine({ el, leaf, toast, ui: { running: () => state.running, setText: text => { state.text = text; draw(); }, draw: () => draw() } });
  const stamps = wireStamps({ el, leaf, post, tokenOf, hasSource: () => !!state.source, ui: { running: () => state.running, setText: text => { state.text = text; draw(); }, draw: () => draw() } });
  const attach = wireAttach({ el, leaf, post, tokenOf, hasSource: () => !!state.source, ui: { running: () => state.running, setText: text => { state.text = text; draw(); }, draw: () => draw() } });
  const PLACE_HELP = { tx: 'Draw a box with the mouse for each place where the text goes, on as many pages as you like. The letters are made to fit the box.', im: 'Draw a box with the mouse for each place where the picture goes, on as many pages as you like. The picture is fitted into the box.', lk: 'Draw a box with the mouse over each place that is to be clickable, on as many pages as you like.' };
  async function choosePlaces(help) {
    if (!state.source || state.running) return;
    const wanted = state.source; let opened; try { opened = await openSource(await tokenOf()); } catch (error) { state.text = String(error?.message || 'The PDF cannot be opened.'); draw(); return; }
    if (state.source !== wanted) { releasePdfDocument(opened.url); draw(); return; }
    try { await view.open(opened.pdf, state.placeBoxes, { review: false, help }); } finally { releasePdfDocument(opened.url); draw(); }
  }
  function runDisabled(hasSource) {
    const form = state.form;
    if (isCreate(form)) return !create.ready(form); if (form === 'combine') return !combine.ready(); if (!hasSource) return true;
    if (form === 'redact-boxes') return !countBoxes(state.boxes).marks; if (form === 'organize') return !state.arrangement;
    if (form === 'link') return !countBoxes(state.placeBoxes).marks; if (form === 'attach') return !attach.ready();
    if (stamps.families.includes(form)) return !stamps.ready(form) || ((form === 'text' || form === 'image') && stamps.mode(form) === 'add' && !countBoxes(state.placeBoxes).marks);
    return false;
  }
  function runLabel() { const form = state.form; if (form === 'attach') return attach.mode() === 'remove' ? 'Take It Out' : 'Attach'; if (stamps.families.includes(form)) return { add: 'Add', update: 'Change It', remove: 'Take It Out' }[stamps.mode(form)] || 'Run'; return FORMS[form]?.run || 'Run'; }
  async function arrange() {
    if (!state.source || state.running) return;
    const wanted = state.source; let opened; try { opened = await openSource(await tokenOf()); } catch (error) { state.text = String(error?.message || 'The PDF cannot be opened.'); draw(); return; }
    if (state.source !== wanted) { releasePdfDocument(opened.url); draw(); return; }
    try {
      state.arrangementTotal = opened.pdf.numPages; const result = await organizeView.open(opened.pdf, state.arrangement);
      if (state.source === wanted && result) state.arrangement = arrangementChanged(result, opened.pdf.numPages) ? result : null;
    } catch (error) { state.text = String(error?.message || 'The pages could not be shown.'); } finally { releasePdfDocument(opened.url); draw(); }
  }
  // Create PDF: the lists, the choices and the six ways are in pdf-tools-create.js; this only shows the outcome like the other tools do.
  async function runCreate() {
    state.running = true; state.cancelled = false; state.startedAt = Date.now(); state.text = 'Working…'; state.output = ''; el('pdft-cancel').disabled = false; draw(); setProgress(0);
    try {
      const result = await create.run(state.form);
      state.text = result.text || [result.summary + '. Saved as ' + result.name + '.', ...(result.notes || [])].join('\n'); state.output = result.output || ''; toast(result.summary + '.');
    } catch (error) {
      state.text = error instanceof Cancelled || error?.message === 'Stopped.' ? 'Stopped. Nothing more was written.' : String(error?.message || 'The PDF could not be made.'); state.output = '';
    } finally { state.running = false; state.cancelled = false; state.cancellable = false; setProgress(null); draw(); setTimeout(refreshList, 1500); }
  }
  async function run() {
    if (state.running || !state.form) return;
    if (isCreate(state.form)) return runCreate();
    if (state.form === 'redact-boxes' && !countBoxes(state.boxes).marks) { state.text = 'Choose the places to cover first.'; draw(); return; }
    const read = (id) => el(id).value;
    let spec;
    if (state.form === 'compress-reduce') { const preset = PRESETS[read('pdft-reduce-level')] || PRESETS.balanced; spec = { options: { quality: preset.quality, downsample: preset.downsample, above: preset.above, target: preset.target, streams: true, thumbnails: true, metadata: false } }; }
    else if (state.form === 'compress-advanced') spec = advancedOptions({ quality: read('pdft-adv-quality'), above: read('pdft-adv-above'), target: read('pdft-adv-target'), downsample: el('pdft-adv-downsample').checked, streams: el('pdft-adv-streams').checked, thumbnails: el('pdft-adv-thumbnails').checked, metadata: el('pdft-adv-metadata').checked });
    else if (state.form === 'unlock') spec = { options: { password: read('pdft-unlock-password') } };
    else if (state.form === 'repair') spec = { options: {} };
    else if (state.form === 'redact-boxes' || state.form === 'redact-find') spec = { options: {} };
    else if (state.form === 'extract') spec = extractOptions({ pages: read('pdft-ex-pages'), mode: read('pdft-ex-mode'), every: read('pdft-ex-every') });
    else if (state.form === 'organize') spec = organizeOptions(state.arrangement, state.arrangementTotal);
    else if (state.form === 'combine') spec = combineOptions(combine.files());
    else if (state.form === 'link') spec = linkOptions({ target: read('pdft-lk-target'), url: read('pdft-lk-url'), page: read('pdft-lk-page'), boxes: placeList(state.placeBoxes) });
    else if (state.form === 'attach') spec = attach.read();
    else if (stamps.families.includes(state.form)) spec = stamps.read(state.form, { boxes: placeList(state.placeBoxes) });
    else if (state.form === 'redact-pages') spec = redactPagesOptions({ pages: read('pdft-rp-pages'), fill: read('pdft-rp-fill') });
    else if (state.form === 'properties') spec = !state.props ? { error: 'The properties of this PDF are not read yet, or cannot be read. Wait a moment, or choose the PDF again.' } : propertiesOptions(state.props, { ...Object.fromEntries(PROPERTY_FIELDS.map(([key]) => [key, read('pdft-pr-' + key)])), keepXmp: el('pdft-pr-keepxmp').checked });
    else if (state.form === 'sanitize') spec = sanitizeOptions(Object.fromEntries(SANITIZE_KINDS.map(([key]) => [key, el('pdft-sn-' + key).checked])));
    else
    if (state.form === 'crop') spec = cropOptions({ mode: read('pdft-crop-mode'), top: read('pdft-crop-top'), bottom: read('pdft-crop-bottom'), left: read('pdft-crop-left'), right: read('pdft-crop-right'), padding: read('pdft-crop-padding'), pages: read('pdft-crop-pages') });
    else spec = numberOptions({ position: read('pdft-num-position'), format: read('pdft-num-format'), start: read('pdft-num-start'), size: read('pdft-num-size'), margin: read('pdft-num-margin'), color: read('pdft-num-color'), pages: read('pdft-num-pages'), skipFirst: el('pdft-num-skip').checked });
    if (spec.error) { state.text = spec.error; state.output = ''; draw(); return; }
    state.running = true; state.cancelled = false; state.startedAt = Date.now(); state.text = 'Working…'; state.output = ''; el('pdft-cancel').disabled = false; draw(); setProgress(0);
    try {
      const token = state.form === 'combine' ? combine.files()[0].token : await tokenOf(); let options = spec.options;
      if (state.form === 'crop' && options.mode === 'boxes') { const found = await autoBoxes(token, options.pages); options = { ...options, boxes: found.boxes, blank: found.blank }; if (state.cancelled) throw new Cancelled(); }
      let result;
      if (state.form === 'redact-boxes' || state.form === 'redact-find') result = await redactInWindow(token, state.form);
      else if (state.form.startsWith('compress-')) result = await compress(token, options);
      else { state.cancellable = false; state.text = 'Working…'; draw(); setProgress(1); result = await post('/api/pdf-tools/run', { tool: state.form, token, options }); }
      if (state.form === 'unlock') el('pdft-unlock-password').value = '';
      if (state.form === 'combine') combine.finish();
      if (state.form === 'attach' && attach.mode() === 'add') attach.finish(); if (['text', 'image', 'link'].includes(state.form)) state.placeBoxes = new Map();
      const where = state.form === 'combine' ? 'beside the first PDF' : 'beside the original';
      state.text = [result.summary + '. ' + (result.outputs?.length > 1 ? 'Saved ' + result.outputs.length + ' PDFs ' + where + ' (' + result.outputs.slice(0, 3).map(file => file.split(/[\\/]/).pop()).join(', ') + (result.outputs.length > 3 ? ', …' : '') + ').' : 'Saved as ' + result.name + ' ' + where + '.'), ...(result.notes || [])].join('\n'); state.output = result.output; toast(result.summary + '. ' + (result.outputs?.length > 1 ? 'Saved ' + result.outputs.length + ' PDFs.' : 'Saved as ' + result.name + '.'));
    } catch (error) {
      state.text = error instanceof Cancelled || error?.message === 'Stopped.' ? 'Stopped. Nothing was written.' : String(error?.message || 'The tool could not finish.'); state.output = '';
      if (state.form === 'unlock' && isPasswordMessage(state.text)) setTimeout(() => el('pdft-unlock-password')?.focus(), 0);
    } finally { state.running = false; state.cancelled = false; state.cancellable = false; setProgress(null); draw(); setTimeout(refreshList, 1500); }
  }

  // ---- wiring
  el('pdft-find').oninput = () => { listBooks(); draw(); };
  el('pdft-book').onchange = event => {
    const id = event.target.value; state.text = ''; state.output = ''; clearPassword();
    if (state.source?.kind === 'file') forgetToken(state.source.token);
    state.source = id ? { kind: 'book', bookId: id } : null; if (id) state.lastBookId = id; sourceChanged(); sourceNote(); draw();
  };
  el('pdft-browse').onclick = async () => {
    try {
      const result = await leaf.pdfToolsPick(); if (!result) return;
      if (result.rejected?.length) { state.text = result.rejected[0].name + ': ' + result.rejected[0].reason; state.output = ''; draw(); }
      const added = result.added?.[0]; if (!added) return;
      if (state.source?.kind === 'file' && state.source.token !== added.token) forgetToken(state.source.token);
      state.source = { kind: 'file', ...added }; state.text = ''; state.output = ''; el('pdft-book').value = ''; sourceChanged(); sourceNote(); draw();
    } catch (error) { toast(error.message); }
  };
  for (const button of panel.querySelectorAll('[data-pdft-page]')) button.onclick = async () => {
    const book = currentBook(); if (!book || state.running) return;
    try { await runPageTool(book, button.dataset.pdftPage); } catch (error) { toast(error?.message || 'The tool could not start.'); }
  };
  for (const button of panel.querySelectorAll('[data-pdft-form]')) button.onclick = () => openForm(button.dataset.pdftForm);
  el('pdft-crop-mode').onchange = draw;
  for (const code of ['tx', 'im', 'lk']) { el('pdft-' + code + '-open').onclick = () => choosePlaces(PLACE_HELP[code]); el('pdft-' + code + '-clear').onclick = () => { state.placeBoxes = new Map(); draw(); }; }
  el('pdft-lk-target').onchange = draw;
  el('pdft-og-open').onclick = arrange; el('pdft-og-reset').onclick = () => { state.arrangement = null; draw(); }; el('pdft-ex-mode').onchange = draw;
  el('pdft-rb-open').onclick = chooseBoxes; el('pdft-rb-clear').onclick = () => { state.boxes = new Map(); draw(); };
  el('pdft-run').onclick = run;
  el('pdft-cancel').onclick = () => { if (Date.now() - state.startedAt < 600) return; state.cancelled = true; el('pdft-cancel').disabled = true; };   // (the second click of a double click on Run lands here)
  el('pdft-show').onclick = () => { if (state.output) leaf.pdfToolsShow?.(state.output); };

  // the fixed texts and choices
  const toolRow = el('pdft-page-buttons');
  for (const tool of PAGE_TOOLS) { const button = el('pdft-page-' + tool.kind); if (button) button.title = tool.hint; }
  if (toolRow) toolRow.title = PAGE_TOOLS_NOTE;
  el('pdft-page-note').textContent = PAGE_TOOLS_NOTE;
  fill(el('pdft-crop-mode'), CROP_MODES, CROP_DEFAULTS.mode);
  for (const side of ['top', 'bottom', 'left', 'right']) el('pdft-crop-' + side).value = CROP_DEFAULTS[side];
  el('pdft-crop-padding').value = CROP_DEFAULTS.padding; el('pdft-crop-pages').value = CROP_DEFAULTS.pages;
  fill(el('pdft-num-position'), NUMBER_POSITIONS, NUMBER_DEFAULTS.position); fill(el('pdft-num-format'), NUMBER_FORMATS, NUMBER_DEFAULTS.format); fill(el('pdft-num-color'), NUMBER_COLORS, NUMBER_DEFAULTS.color);
  fill(el('pdft-reduce-level'), Object.entries(PRESETS).map(([key, preset]) => [key, preset.label]), 'balanced');
  el('pdft-adv-quality').value = ADVANCED_DEFAULTS.quality; el('pdft-adv-above').value = ADVANCED_DEFAULTS.above; el('pdft-adv-target').value = ADVANCED_DEFAULTS.target;
  el('pdft-adv-downsample').checked = ADVANCED_DEFAULTS.downsample; el('pdft-adv-streams').checked = ADVANCED_DEFAULTS.streams; el('pdft-adv-thumbnails').checked = ADVANCED_DEFAULTS.thumbnails; el('pdft-adv-metadata').checked = ADVANCED_DEFAULTS.metadata;
  fill(el('pdft-lk-target'), LINK_TARGETS, 'url'); el('pdft-lk-page').value = '1';
  fill(el('pdft-ex-mode'), EXTRACT_MODES, 'one'); el('pdft-ex-pages').value = ''; el('pdft-ex-every').value = '2';
  fill(el('pdft-rd-fill'), REDACT_FILLS, REDACT_DEFAULTS.fill); fill(el('pdft-rd-dpi'), REDACT_DPI, REDACT_DEFAULTS.dpi); fill(el('pdft-rp-fill'), REDACT_FILLS, REDACT_DEFAULTS.pagesFill); el('pdft-rd-keep').checked = REDACT_DEFAULTS.keepText; el('pdft-rf-look').checked = REDACT_DEFAULTS.look;
  el('pdft-rf-presets').replaceChildren(...FIND_PRESETS.map(preset => { const label = document.createElement('label'); label.className = 'pdft-check'; label.htmlFor = 'pdft-rf-' + preset.id; const box = document.createElement('input'); box.type = 'checkbox'; box.id = 'pdft-rf-' + preset.id; label.append(box, preset.label); return label; }));
  el('pdft-sn-list').replaceChildren(...SANITIZE_KINDS.map(([key, text, on]) => { const label = document.createElement('label'); label.className = 'pdft-check'; label.htmlFor = 'pdft-sn-' + key; const box = document.createElement('input'); box.type = 'checkbox'; box.id = 'pdft-sn-' + key; box.checked = on; label.append(box, text); return label; }));
  el('pdft-num-start').value = NUMBER_DEFAULTS.start; el('pdft-num-size').value = NUMBER_DEFAULTS.size; el('pdft-num-margin').value = NUMBER_DEFAULTS.margin; el('pdft-num-pages').value = NUMBER_DEFAULTS.pages; el('pdft-num-skip').checked = NUMBER_DEFAULTS.skipFirst;
  const show = () => { if (!panel.hidden) { listBooks(); sourceNote(); draw(); } };
  new MutationObserver(() => { if (panel.hidden) { clearPassword(); view.close(); organizeView.close(); } show(); }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  const settingsBackdrop = document.getElementById('library-settings-backdrop');
  if (settingsBackdrop) new MutationObserver(() => { if (!settingsBackdrop.classList.contains('open')) { clearPassword(); view.close(); organizeView.close(); } }).observe(settingsBackdrop, { attributes: true, attributeFilter: ['class'] });
  show();
  return { state, show, run };
}
