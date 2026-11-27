// The Convert tab of Settings: pick what to convert from and to, add files (a button, or dropped on the list), say where the results go, Convert, watch the progress, Cancel. The program does the work on the bytes (src/main/convert); this page does
// the parts that need a browser engine: it paints the pages of a PDF (pdf.js), turns pictures that a PDF cannot hold as they are into a JPEG or PNG, and reads a MOBI (foliate-js) to hand over its text and pictures.
import { acquirePdfDocument, releasePdfDocument } from './pdf-documents.js';
import { makeBook } from 'foliate-js/view.js';
import { formatHelpHtml } from './format-info.js';
import { fromFormats, toFormats, targetFormats, sourceFormats, inFormatOrder, sourceLabel, directionOf, findConversion, targetLabel, sizeText, OPTION_CONTROLS, optionNames, pagePicture, shortName, summary, notesText, pictureKind, mobiEncryption, MAX_PICTURE_PIXELS } from './convert-plan.js';

// pdf.js paints a page in slices and waits for an animation frame between two of them; a window that is minimized or covered gets no frames. The pages are painted as for printing, with the slices separated by a message (as the cover scan does).
const sliceChannel = new MessageChannel(), slicesWaiting = [];
sliceChannel.port1.onmessage = () => { const next = slicesWaiting.shift(); if (next) next(); };
const continueSoon = resume => { slicesWaiting.push(resume); sliceChannel.port2.postMessage(0); };

class Cancelled extends Error { constructor() { super('Stopped.'); this.name = 'Cancelled'; } }
const bytesOfDataUrl = url => { const base64 = url.slice(url.indexOf(',') + 1), raw = atob(base64), out = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; };

// A page of a PDF as a picture (bytes of a JPEG or a PNG).
export async function paintPage(page, { dpi, imageFormat }) {
  const base = page.getViewport({ scale: 1 }), size = pagePicture(base.width, base.height, dpi), viewport = page.getViewport({ scale: size.scale });
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
  try {
    const painting = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)', intent: 'print' }); painting.onContinue = continueSoon; await painting.promise;
    return bytesOfDataUrl(canvas.toDataURL(imageFormat === 'png' ? 'image/png' : 'image/jpeg', 0.9));
  } finally { page.cleanup(); canvas.width = canvas.height = 0; }
}

// A picture that a PDF cannot hold as it is (a GIF, a WebP, a JPEG that the camera stored turned, a 16-bit PNG...), turned upright by the browser and drawn on a white ground: a JPEG for a JPEG (a photograph stays small), a PNG for everything else.
export async function pictureToImage(bytes, kind) {
  let bitmap;
  try { bitmap = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' }); } catch {
    try { bitmap = await createImageBitmap(new Blob([bytes])); } catch { throw new Error('this picture cannot be read'); }
  }
  try {
    if (bitmap.width * bitmap.height > MAX_PICTURE_PIXELS) throw new Error('this picture is too large (' + Math.round(bitmap.width * bitmap.height / 1e6) + ' million pixels)');
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0);
    try { return bytesOfDataUrl(kind === 'jpeg' ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL('image/png')); } finally { canvas.width = canvas.height = 0; }
  } finally { bitmap.close?.(); }
}

// The text and pictures of a MOBI (MOBI 6 or KF8) as sections of HTML, for the program to write as a KEPUB: { meta, sections: [{ title, html }], toc: [{ title, level, section, anchor }], cover, resources: [{ name, type, bytes }] }.
// The program makes the HTML well-formed XHTML and cuts it into files; what this does is to take the pictures out (as files of their own), find the element of every contents entry (it gets an id when it has none) and name the sections.
export async function readMobi(file) {
  const book = await makeBook(file), resources = [], names = new Map();
  try {
    const addPicture = (bytes, key) => {
      if (names.has(key)) return names.get(key);
      const kind = pictureKind(bytes);
      if (!kind || kind.ext === 'bmp' || kind.ext === 'webp') { names.set(key, ''); return ''; }
      const name = 'img' + String(resources.length + 1).padStart(4, '0') + '.' + kind.ext;
      resources.push({ name, type: kind.type, bytes: new Uint8Array(bytes) }); names.set(key, name); return name;
    };
    const kf8 = typeof book.loadResourceBlob === 'function';
    const docs = [];
    for (const section of book.sections || []) {
      if (typeof section.createDocument !== 'function') { docs.push(null); continue; }
      let doc = await section.createDocument();
      if (doc && doc.querySelector('parsererror') && typeof section.load === 'function') {
        try { doc = new DOMParser().parseFromString(await (await fetch(await section.load())).text(), 'text/html'); } catch { doc = null; }
      }
      if (!doc || !doc.body) { docs.push(null); continue; }
      for (const img of [...doc.querySelectorAll('img')]) {
        let name = '';
        try {
          const src = img.getAttribute('src') || '';
          if (img.hasAttribute('recindex') && book.mobi) name = addPicture(await book.mobi.loadResource(Number(img.getAttribute('recindex')) - 1), 'rec' + img.getAttribute('recindex'));
          else if (kf8 && /^kindle:embed:/.test(src)) { const [blob] = await book.loadResourceBlob(src); name = addPicture(await blob.arrayBuffer(), src); }
          else if (/^blob:/.test(src)) name = addPicture(await (await fetch(src)).arrayBuffer(), src);
        } catch { name = ''; }
        if (name) { img.setAttribute('src', '../images/' + name); img.removeAttribute('recindex'); } else img.remove();
      }
      for (const junk of [...doc.querySelectorAll('link, script, style')]) junk.remove();
      docs.push(doc);
    }
    const items = [];
    const walk = (list, level) => { for (const item of list || []) { items.push({ title: String(item.label || '').trim(), level, href: item.href || '' }); if (item.subitems) walk(item.subitems, level + 1); } };
    walk(book.toc, 1);
    const entries = []; let marked = 0;
    for (const item of items) {
      if (!item.title || !item.href) continue;
      try {
        const target = await book.resolveHref(item.href), doc = target && docs[target.index];
        if (!doc) continue;
        const element = typeof target.anchor === 'function' ? target.anchor(doc) : null;
        let anchor = '';
        if (element && element.nodeType === 1 && element !== doc.body) { if (!element.id) element.id = 'leaf-toc-' + (++marked); anchor = element.id; }
        entries.push({ title: item.title, level: item.level, source: target.index, anchor });
      } catch {}
    }
    const sections = docs.map(doc => {
      if (!doc) return { title: '', html: '' };
      const heading = doc.querySelector('h1, h2, h3'), title = (heading && heading.textContent.trim().replace(/\s+/g, ' ')) || '';
      return { title, html: doc.body.innerHTML };
    });
    let cover = '';
    try { const blob = await book.getCover(); if (blob) cover = addPicture(await blob.arrayBuffer(), 'cover'); } catch { cover = ''; }
    const meta = book.metadata || {};
    const text = value => (Array.isArray(value) ? value.join(', ') : typeof value === 'object' && value ? Object.values(value)[0] || '' : String(value || ''));
    return {
      meta: { title: text(meta.title) || 'Untitled', authors: Array.isArray(meta.author) ? meta.author.map(text) : meta.author ? [text(meta.author)] : [], language: text(meta.language), publisher: text(meta.publisher), description: text(meta.description).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), date: text(meta.published).slice(0, 10) },
      sections, toc: entries.map(entry => ({ title: entry.title, level: entry.level, section: entry.source, anchor: entry.anchor })), cover, resources,
    };
  } finally { try { book.destroy?.(); } catch {} }
}

export function wireConvertTab({ request, toast, leaf }) {
  const el = id => document.getElementById(id), panel = el('settings-panel-convert');
  if (!panel) return null;
  if (!leaf || typeof leaf.convertPickFiles !== 'function') { el('settings-tab-convert')?.remove(); panel.remove(); return null; }
  const state = { loaded: false, formats: {}, conversions: [], spec: {}, from: 'epub', to: 'docx', reversed: false, files: [], mode: 'beside', folder: '', options: {}, running: false, cancelled: false, lastText: '', job: { index: 0, total: 1 } };
  const current = () => findConversion(state.conversions, state.from, state.to);
  const pending = () => state.files.filter(file => file.state !== 'done');
  const rowEls = new Map();

  // ---- drawing
  function fillSelect(select, entries, value) { select.replaceChildren(...entries.map(([key, text]) => { const option = document.createElement('option'); option.value = String(key); option.textContent = text; return option; })); select.value = String(value); }
  function drawOptions(conversion) {
    const names = optionNames(conversion), host = el('convert-options');
    host.hidden = !names.length;
    for (const name of ['dpi', 'imageFormat', 'pageSize', 'combine', 'kepubName']) {
      const row = el('convert-opt-' + name + '-row'); if (!row) continue; row.hidden = !names.includes(name);
      if (!names.includes(name)) continue;
      const control = el('convert-opt-' + name), spec = OPTION_CONTROLS[name];
      if (name === 'combine') { control.checked = state.options.combine !== false; continue; }
      if (!control.options.length) fillSelect(control, spec.values, state.options[name] ?? state.spec[name]?.default);
      control.value = String(state.options[name] ?? state.spec[name]?.default);
    }
  }
  function showButton(file) { const show = document.createElement('button'); show.type = 'button'; show.className = 'btn secondary small convert-show'; show.textContent = 'Show'; show.title = 'Show the Result in Its Folder'; show.onclick = () => leaf.convertShow(file.output); return show; }
  function drawFiles() {
    const list = el('convert-files');
    rowEls.clear();
    if (!state.files.length) { list.replaceChildren(Object.assign(document.createElement('p'), { className: 'convert-empty', textContent: 'No files yet. Add files, or drop them here.' })); return; }
    list.replaceChildren(...state.files.map(file => {
      const row = document.createElement('div'); row.className = 'convert-file ' + (file.state || ''); row.setAttribute('role', 'listitem'); row.dataset.token = file.token;
      const name = document.createElement('div'); name.className = 'convert-file-name'; const strong = document.createElement('strong'); strong.textContent = shortName(file.name); strong.title = file.name; const small = document.createElement('small'); small.textContent = sizeText(file.size) + ' · ' + file.folder; name.append(strong, small);
      const status = document.createElement('span'); status.className = 'convert-file-state'; status.textContent = file.text || ''; status.title = file.title || (file.notes || []).join(' ');
      row.append(name, status);
      if (file.state === 'done' && file.output && leaf.convertShow) row.append(showButton(file));
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'convert-file-remove'; remove.textContent = '×'; remove.setAttribute('aria-label', 'Remove ' + file.name + ' From the List'); remove.title = 'Remove From the List'; remove.disabled = state.running;
      remove.onclick = () => { state.files = state.files.filter(item => item !== file); leaf.convertForget?.([file.token]); draw(); };
      row.append(remove); rowEls.set(file.token, row); return row;
    }));
  }
  function draw() {
    if (!state.loaded) return;
    const way = directionOf(state.reversed), forward = !state.reversed;
    const lefts = inFormatOrder(forward ? fromFormats(state.conversions) : targetFormats(state.conversions), state.formats);
    fillSelect(el('convert-from'), lefts.map(id => [id, forward ? sourceLabel(state.formats, id) : targetLabel(state.formats, id)]), forward ? state.from : state.to);
    const rights = inFormatOrder(forward ? toFormats(state.conversions, state.from) : sourceFormats(state.conversions, state.to), state.formats);
    if (forward && !rights.includes(state.to)) state.to = rights[0];
    if (!forward && !rights.includes(state.from)) state.from = rights[0];
    fillSelect(el('convert-to'), rights.map(id => [id, forward ? targetLabel(state.formats, id) : sourceLabel(state.formats, id)]), forward ? state.to : state.from);
    const labels = Object.fromEntries(Object.entries(state.formats).map(([id, format]) => [id, format.label]));   /* (the words of the two "?": the format in each menu, as it is now) */
    el('help-convert-from').innerHTML = formatHelpHtml(el('convert-from').value, labels); el('help-convert-to').innerHTML = formatHelpHtml(el('convert-to').value, labels);
    el('convert-left-label').textContent = way.left; el('convert-right-label').textContent = way.right;
    const arrow = el('convert-arrow'); arrow.textContent = way.arrow; arrow.title = way.label; arrow.setAttribute('aria-label', way.label); arrow.disabled = state.running;
    const conversion = current(), note = el('convert-note'); note.textContent = conversion && conversion.note ? conversion.note : ''; note.hidden = !note.textContent;
    drawOptions(conversion);
    el('convert-output').value = state.mode; el('convert-folder-row').hidden = state.mode !== 'folder'; el('convert-folder-path').textContent = state.folder || 'No folder chosen.';
    drawFiles();
    el('convert-clear').hidden = !state.files.length || state.running;
    el('convert-add').disabled = state.running; el('convert-from').disabled = state.running; el('convert-to').disabled = state.running; el('convert-output').disabled = state.running; el('convert-folder').disabled = state.running;
    for (const control of panel.querySelectorAll('#convert-options select, #convert-options input')) control.disabled = state.running;
    const run = el('convert-run'); run.hidden = state.running; run.disabled = !pending().length; el('convert-cancel').hidden = !state.running;
    const text = state.lastText; el('convert-status').textContent = text; el('convert-status').hidden = !text;
  }
  function setProgress(fraction) { const bar = el('convert-progress'); bar.hidden = fraction === null; if (fraction !== null) bar.firstElementChild.style.width = Math.max(0, Math.min(100, Math.round(fraction * 100))) + '%'; }
  const progress = fraction => setProgress((state.job.index + Math.max(0, Math.min(1, fraction))) / state.job.total);
  function paintRow(file) {
    const row = rowEls.get(file.token); if (!row) return;
    row.className = 'convert-file ' + (file.state || ''); const label = row.querySelector('.convert-file-state'); if (label) { label.textContent = file.text || ''; label.title = file.title || (file.notes || []).join(' '); }
    row.querySelector('.convert-show')?.remove();
    if (file.state === 'done' && file.output && leaf.convertShow) row.insertBefore(showButton(file), row.querySelector('.convert-file-remove'));
  }
  const setRows = (files, rowState, text, extra = {}) => {
    let redraw = false;
    for (const file of files) { Object.assign(file, { state: rowState, text, title: '', notes: [] }, extra); if (!rowEls.has(file.token)) redraw = true; else paintRow(file); }
    if (redraw) drawFiles();
  };
  const setRow = (file, rowState, text, extra) => setRows([file], rowState, text, extra);
  // What was converted or failed no longer holds when the target, an option or the place of the results changes: those files wait again.
  function resetFinished() {
    let changed = false;
    for (const file of state.files) if (file.state === 'done' || file.state === 'error') { Object.assign(file, { state: '', text: 'Waiting', output: '', title: '', notes: [] }); changed = true; }
    if (changed) state.lastText = '';
  }

  // ---- loading and choosing
  async function load() {
    if (state.loaded) return;
    try {
      const description = await request('/api/convert/formats');
      state.formats = description.formats; state.conversions = description.conversions; state.spec = description.options; state.loaded = true;
      for (const [name, spec] of Object.entries(state.spec)) state.options[name] = spec.default;
      if (!findConversion(state.conversions, state.from, state.to)) { state.from = state.conversions[0].from; state.to = state.conversions[0].to; }
      draw();
    } catch (error) { state.lastText = error.message; el('convert-status').textContent = error.message; el('convert-status').hidden = false; }
  }
  function addResult(result) {
    for (const item of result.added || []) if (!state.files.some(file => file.token === item.token)) state.files.push({ ...item, state: '', text: 'Waiting' });
    state.lastText = (result.rejected || []).length ? (result.rejected.length === 1 ? result.rejected[0].name + ': ' + result.rejected[0].reason : result.rejected.length + ' files were not added (' + result.rejected[0].name + ': ' + result.rejected[0].reason + ')') : '';
    draw();
  }
  async function pick() { try { const result = await leaf.convertPickFiles(state.from); if (result) addResult(result); } catch (error) { toast(error.message); } }
  async function pickFolder() { try { const folder = await leaf.convertPickFolder(); if (folder) { state.folder = folder; resetFinished(); draw(); } } catch (error) { toast(error.message); } }
  // The files that were added are files of the format to convert from: another format to convert from, and they no longer belong in the list.
  function setSource(from) {
    if (from === state.from) return;
    leaf.convertForget?.(state.files.map(file => file.token)); state.files = []; state.from = from; state.lastText = '';
  }

  // ---- the work
  const outputSpec = () => ({ mode: state.mode, folder: state.folder });
  const post = (url, body) => request(url, { method: 'POST', body: JSON.stringify(body || {}) });
  async function put(url, bytes) {
    const response = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'The program did not take the data.');
    return body;
  }
  const stopIfCancelled = () => { if (state.cancelled) throw new Cancelled(); };
  const abortSession = session => request('/api/convert/session/' + session.id + '/abort', { method: 'POST', body: '{}' }).catch(() => {});

  async function pdfToPages(conversion, file, options) {
    const url = '/api/convert/source/' + file.token;
    let doc; try { doc = await acquirePdfDocument(url, { url }, { priority: true }); } catch (error) { throw new Error('The PDF cannot be opened (' + (error?.message || 'unknown error') + ').'); }
    let session = null;
    try {
      const count = doc.numPages;
      session = await post('/api/convert/session', { conversion: conversion.id, tokens: [file.token], output: outputSpec(), options, pageCount: count });
      for (let n = 1; n <= count; n++) {
        stopIfCancelled(); setRow(file, 'working', 'Page ' + n + ' of ' + count); progress((n - 1) / count);
        let bytes; try { bytes = await paintPage(await doc.getPage(n), options); } catch (error) { throw new Error('Page ' + n + ' could not be painted (' + (error?.message || 'unknown error') + ').'); }
        await put('/api/convert/session/' + session.id + '/page/' + (n - 1) + '?ext=' + (options.imageFormat === 'png' ? 'png' : 'jpg'), bytes);
      }
      stopIfCancelled(); setRow(file, 'working', 'Writing…');
      const done = await post('/api/convert/session/' + session.id + '/finish'); session = null; return done;
    } finally { if (session) abortSession(session); releasePdfDocument(url); }
  }

  async function picturesToPdf(conversion, files, options) {
    let session = null;
    try {
      session = await post('/api/convert/session', { conversion: conversion.id, tokens: files.map(file => file.token), output: outputSpec(), options });
      const list = await request('/api/convert/session/' + session.id + '/images'); stopIfCancelled();
      const bad = list.find(item => item.broken); if (bad) throw new Error('The picture "' + bad.name + '" cannot be read.');
      const convert = list.filter(item => !item.embeddable);
      for (const [done, item] of convert.entries()) {
        stopIfCancelled(); setRows(files, 'working', 'Preparing picture ' + (done + 1) + ' of ' + convert.length); progress(done / Math.max(1, convert.length));
        const response = await fetch('/api/convert/session/' + session.id + '/image/' + item.index); if (!response.ok) throw new Error('The picture "' + item.name + '" cannot be read.');
        let converted; try { converted = await pictureToImage(new Uint8Array(await response.arrayBuffer()), item.kind); } catch (error) { throw new Error('The picture "' + item.name + '" cannot be used: ' + (error?.message || 'it cannot be read as a picture') + '.'); }
        await put('/api/convert/session/' + session.id + '/replace/' + item.index, converted);
      }
      stopIfCancelled(); setRows(files, 'working', 'Writing the PDF…'); progress(1);
      const result = await post('/api/convert/session/' + session.id + '/finish'); session = null; return result;
    } finally { if (session) abortSession(session); }
  }

  async function mobiToKepub(conversion, file, options) {
    let session = null;
    try {
      setRow(file, 'working', 'Reading the book…');
      const response = await fetch('/api/convert/source/' + file.token); if (!response.ok) throw new Error('The file cannot be read.');
      const blob = await response.blob(); let book;
      if (mobiEncryption(await blob.slice(0, 16384).arrayBuffer())) throw new Error('This MOBI file is protected by DRM (copy protection), so it cannot be converted.');
      try { book = await readMobi(new File([blob], file.name, { type: 'application/octet-stream' })); } catch (error) { throw new Error('This MOBI file cannot be read (' + (error?.message || 'unknown error') + ').'); }
      stopIfCancelled();
      session = await post('/api/convert/session', { conversion: conversion.id, tokens: [file.token], output: outputSpec(), options });
      stopIfCancelled();
      for (const [index, resource] of book.resources.entries()) { stopIfCancelled(); setRow(file, 'working', 'Pictures ' + (index + 1) + ' of ' + book.resources.length); progress(index / Math.max(1, book.resources.length)); await put('/api/convert/session/' + session.id + '/resource?name=' + encodeURIComponent(resource.name) + '&type=' + encodeURIComponent(resource.type), resource.bytes); }
      stopIfCancelled(); setRow(file, 'working', 'Writing…');
      await put('/api/convert/session/' + session.id + '/package', new TextEncoder().encode(JSON.stringify({ meta: book.meta, sections: book.sections, toc: book.toc, cover: book.cover })));
      stopIfCancelled();
      const done = await post('/api/convert/session/' + session.id + '/finish'); session = null; return done;
    } finally { if (session) abortSession(session); }
  }

  async function convertJob(conversion, files, options) {
    const [first] = files;
    if (conversion.engine === 'bytes') { setRow(first, 'working', 'Converting…'); return post('/api/convert/run', { conversion: conversion.id, token: first.token, output: outputSpec(), options }); }
    if (conversion.id === 'pdf-cbz' || conversion.id === 'pdf-images') return pdfToPages(conversion, first, options);
    if (conversion.id === 'cbz-pdf' || conversion.id === 'images-pdf') return picturesToPdf(conversion, files, options);
    if (conversion.id === 'mobi-kepub') return mobiToKepub(conversion, first, options);
    throw new Error('This conversion is not available.');
  }

  async function start() {
    const conversion = current(), todo = pending();
    if (state.running || !conversion || !todo.length) return;
    if (state.mode === 'folder' && !state.folder) { state.lastText = 'Choose the folder for the results first.'; draw(); return; }
    const options = {}; for (const name of optionNames(conversion)) { const value = state.options[name]; options[name] = name === 'dpi' ? Number(value) : name === 'combine' ? value !== false : value; }
    state.running = true; state.cancelled = false; state.lastText = '';
    for (const file of todo) Object.assign(file, { state: '', text: 'Waiting', output: '', title: '', notes: [] });
    const combine = conversion.id === 'images-pdf' && options.combine !== false, jobs = combine ? [todo] : todo.map(file => [file]);
    state.job = { index: 0, total: jobs.length }; draw(); setProgress(0);
    let finished = 0;
    for (const files of jobs) {
      if (state.cancelled) break;
      state.job.index = finished;
      try {
        const result = await convertJob(conversion, files, options);
        setRows(files, 'done', 'Done: ' + result.name, { output: result.output, notes: result.notes || [] });
      } catch (error) {
        if (error instanceof Cancelled || state.cancelled || error?.message === 'Stopped.') { setRows(files, '', 'Stopped'); break; }
        setRows(files, 'error', 'Failed: ' + String(error?.message || 'unknown error').slice(0, 160), { title: String(error?.message || '') });
      }
      finished++; progress(0);
    }
    state.running = false; const stopped = state.cancelled; state.cancelled = false;
    const lines = [summary(todo, { cancelled: stopped }), ...notesText(todo)].filter(Boolean);
    state.lastText = lines.join('\n'); setProgress(null); draw();
    if (todo.some(file => file.state === 'done')) toast(lines[0] || 'Done.');
  }
  async function stop() { if (!state.running) return; state.cancelled = true; el('convert-cancel').disabled = true; el('convert-cancel').textContent = 'Stopping…'; try { await post('/api/convert/cancel'); } catch {} }
  const resetCancel = () => { const button = el('convert-cancel'); button.disabled = false; button.textContent = 'Cancel'; };

  // ---- wiring
  // The menu on the left holds the format to convert from while the arrow points right, and the format to convert to while it points left; the menu on the right holds the other one.
  el('convert-from').onchange = event => {
    const value = event.target.value;
    if (!state.reversed) setSource(value);
    else { state.to = value; resetFinished(); const sources = sourceFormats(state.conversions, value); if (!sources.includes(state.from)) setSource(sources[0]); }
    draw();
  };
  el('convert-to').onchange = event => {
    const value = event.target.value;
    if (!state.reversed) { state.to = value; resetFinished(); } else setSource(value);
    draw();
  };
  // A click on the arrow turns it round: both menus keep what they show and the conversion goes the other way (the formats swap roles, so the files that were added are dropped).
  el('convert-arrow').onclick = () => {
    if (state.running || !findConversion(state.conversions, state.to, state.from)) return;
    [state.from, state.to] = [state.to, state.from]; state.reversed = !state.reversed;
    leaf.convertForget?.(state.files.map(file => file.token)); state.files = []; state.lastText = ''; draw();
  };
  el('convert-add').onclick = pick;
  el('convert-clear').onclick = () => { leaf.convertForget?.(state.files.map(file => file.token)); state.files = []; state.lastText = ''; draw(); };
  el('convert-output').onchange = event => { state.mode = event.target.value; resetFinished(); draw(); if (state.mode === 'folder' && !state.folder) pickFolder(); };
  el('convert-folder').onclick = pickFolder;
  el('convert-run').onclick = () => { resetCancel(); start(); };
  el('convert-cancel').onclick = stop;
  for (const name of ['dpi', 'imageFormat', 'pageSize', 'kepubName']) el('convert-opt-' + name).onchange = event => { state.options[name] = event.target.value; resetFinished(); draw(); };
  el('convert-opt-combine').onchange = event => { state.options.combine = event.target.checked; resetFinished(); draw(); };
  const drop = el('convert-files');
  drop.addEventListener('dragenter', event => { event.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async event => {
    event.preventDefault(); drop.classList.remove('over');
    if (state.running || !leaf.convertPathOf || !leaf.convertAddPaths) return;
    try {
      const paths = [...event.dataTransfer.files].map(file => { try { return leaf.convertPathOf(file); } catch { return ''; } }).filter(Boolean);
      if (paths.length) addResult(await leaf.convertAddPaths(paths, state.from));
    } catch (error) { toast(error.message); }
  });
  for (const type of ['dragover', 'drop']) panel.addEventListener(type, event => { if (event.target !== drop && !drop.contains(event.target)) event.preventDefault(); });
  new MutationObserver(() => { if (!panel.hidden) load(); }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  if (!panel.hidden) load();
  return { load, state };
}
