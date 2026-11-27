// Create PDF in the PDF Tools tab: the lists of files, the choices, and the six ways of making a PDF (one file, several files as one PDF, several files as several PDFs, pictures, the clipboard, blank pages).
// Pictures become pages here (pictures-pdf.js), texts / HTML pages / Markdown files are printed by the program (POST /api/pdf-tools/render), PDFs are joined here (pdf-lib), and the program writes the PDF that comes out (PUT /api/pdf-tools/created/...).
import { createOptions, blankOptions, createReady, CREATE_PAPERS, CREATE_ORIENTATIONS, CREATE_DPI, CREATE_FONTS, CREATE_DEFAULTS, BLANK_PAPERS, BLANK_DEFAULTS, KIND_LABELS, sizeText } from './pdf-tools-plan.js';
import { BLANK_COLORS, blankPdf, mergePdfs, pageCountOf, picturesToPdf, outputName, baseName, naturalCompare } from './pdf-create.js';

const PICK_KINDS = { single: 'documents', separate: 'documents', multiple: 'all', images: 'images' };
const FILE_MODES = Object.keys(PICK_KINDS);
const DOCUMENT_DEFAULTS = { paper: 'A4', orientation: 'portrait', marginMm: 15, fontFamily: 'sans', fontSize: 11 };
const stopped = () => new Error('Stopped.');

export function wireCreate({ el, leaf, toast, ui }) {
  const lists = { single: [], multiple: [], separate: [], images: [] };
  let folder = null;   // { token, path, name } of a folder chosen for a PDF that has no original to sit beside; null: the library folder
  const fill = (select, entries, value) => { select.replaceChildren(...entries.map(([key, text]) => { const option = document.createElement('option'); option.value = String(key); option.textContent = text; return option; })); select.value = String(value); };
  const button = (text, title, onClick, disabled = false) => { const node = document.createElement('button'); node.type = 'button'; node.className = 'btn secondary small'; node.textContent = text; node.title = title; node.disabled = disabled; node.onclick = onClick; return node; };

  // ---- the lists of files
  function drawBox(mode) {
    const box = el('pdft-files-' + mode); if (!box) return;
    const files = lists[mode], busy = ui.running(), bar = document.createElement('div'); bar.className = 'pdft-file-bar';
    bar.append(button(mode === 'single' ? (files.length ? 'Choose Another File…' : 'Choose the File…') : 'Add Files…', 'Choose Files on This Computer', () => add(mode), busy));
    if (files.length && mode !== 'single') bar.append(button('Clear the List', 'Take Every File off the List', () => { leaf.pdfToolsForget?.(files.map(file => file.token)); lists[mode] = []; ui.draw(); }, busy));
    const rows = files.map((file, index) => {
      const row = document.createElement('div'); row.className = 'pdft-file'; row.setAttribute('role', 'listitem');
      const name = document.createElement('div'); name.className = 'pdft-file-name'; const strong = document.createElement('strong'); strong.textContent = file.name; strong.title = file.folder; const small = document.createElement('small'); small.textContent = (KIND_LABELS[file.kind] || '') + ' · ' + sizeText(file.size); name.append(strong, small);
      row.append(name);
      if (mode !== 'single') {
        row.append(button('↑', 'Move Up', () => { [files[index - 1], files[index]] = [files[index], files[index - 1]]; ui.draw(); }, busy || index === 0), button('↓', 'Move Down', () => { [files[index + 1], files[index]] = [files[index], files[index + 1]]; ui.draw(); }, busy || index === files.length - 1));
      }
      row.append(button('×', 'Take It off the List', () => { leaf.pdfToolsForget?.([file.token]); files.splice(index, 1); ui.draw(); }, busy));
      return row;
    });
    const list = document.createElement('div'); list.className = 'pdft-file-list'; list.setAttribute('role', 'list'); list.setAttribute('aria-label', 'Files');
    if (rows.length) list.append(...rows); else { const empty = document.createElement('p'); empty.className = 'pdft-note'; empty.textContent = 'No file yet.'; list.append(empty); }
    box.replaceChildren(bar, list);
  }
  async function add(mode) {
    try {
      const result = await leaf.pdfToolsPickFiles(PICK_KINDS[mode]); if (!result) return;
      let added = result.added || [];
      if (mode === 'single') { if (lists.single.length && added.length) leaf.pdfToolsForget?.(lists.single.map(file => file.token)); if (added.length) lists.single = [added[0]]; }
      else {
        const same = (a, b) => (a.folder + '\\' + a.name).toLowerCase() === (b.folder + '\\' + b.name).toLowerCase(), fresh = [];
        for (const file of added) { if (lists[mode].some(item => same(item, file)) || fresh.some(item => same(item, file))) leaf.pdfToolsForget?.([file.token]); else fresh.push(file); }
        if (mode === 'images') fresh.sort((a, b) => naturalCompare(a.name, b.name));
        lists[mode].push(...fresh);   // (new files go after the ones already on the list, which may have been put in an order)
      }
      const rejected = result.rejected || [];
      ui.setText(rejected.length ? (rejected.length === 1 ? rejected[0].name + ': ' + rejected[0].reason : rejected.length + ' files were not added (' + rejected[0].name + ': ' + rejected[0].reason + ')') : '');
      ui.draw();
    } catch (error) { toast(error?.message || 'The files could not be chosen.'); }
  }

  // ---- the choices
  const readForm = () => ({ paper: el('pdft-cr-paper').value, orientation: el('pdft-cr-orientation').value, margin: el('pdft-cr-margin').value, dpi: el('pdft-cr-dpi').value, font: el('pdft-cr-font').value, size: el('pdft-cr-size').value });
  const readBlank = () => ({ paper: el('pdft-bl-paper').value, orientation: el('pdft-bl-orientation').value, width: el('pdft-bl-width').value, height: el('pdft-bl-height').value, count: el('pdft-bl-count').value, color: el('pdft-bl-color').value });
  function draw(form) {
    const mode = String(form || '').replace(/^create-/, ''), isFiles = FILE_MODES.includes(mode);
    for (const name of FILE_MODES) drawBox(name);
    el('pdft-create-options').hidden = !isFiles; el('pdft-save-in').hidden = !(mode === 'clipboard' || mode === 'blank');
    for (const row of el('pdft-create-options').querySelectorAll('[data-pdft-text]')) row.hidden = mode === 'images';
    for (const row of el('pdft-create-options').querySelectorAll('[data-pdft-fit]')) row.hidden = el('pdft-cr-paper').value !== 'fit';
    for (const row of el('pdft-form-create-blank').querySelectorAll('[data-pdft-custom]')) row.hidden = el('pdft-bl-paper').value !== 'Custom';
    el('pdft-folder-path').textContent = folder ? folder.path : 'The first library folder'; el('pdft-folder-reset').hidden = !folder;
    for (const control of el('pdft-save-in').querySelectorAll('button')) control.disabled = ui.running();
    for (const control of el('pdft-create-options').querySelectorAll('input, select')) control.disabled = ui.running();
  }
  const ready = form => createReady(String(form).replace(/^create-/, ''), lists[String(form).replace(/^create-/, '')] || []);

  // ---- the work
  const fetchBytes = async token => { const response = await fetch('/api/pdf-tools/source/' + token); if (!response.ok) throw new Error('A file cannot be read.'); return new Uint8Array(await response.arrayBuffer()); };
  async function render(body) {
    const response = await fetch('/api/pdf-tools/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!response.ok) { const reply = await response.json().catch(() => ({})); throw new Error(reply.error || 'The page could not be printed.'); }
    return new Uint8Array(await response.arrayBuffer());
  }
  async function save(where, name, bytes) {
    const response = await fetch('/api/pdf-tools/created/' + encodeURIComponent(where) + '?name=' + encodeURIComponent(name), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
    const reply = await response.json().catch(() => ({})); if (!response.ok) throw new Error(response.status === 413 ? 'The PDF is too large to be saved (over 700 MB).' : reply.error || 'The program did not take the PDF.');
    return reply;
  }
  const documentOptions = options => ({ paper: options.paper === 'fit' ? 'A4' : options.paper, orientation: options.orientation === 'landscape' ? 'landscape' : 'portrait', marginMm: options.marginMm, fontFamily: options.fontFamily, fontSize: options.fontSize });
  // One file as the bytes of a PDF.
  async function toPdf(file, options) {
    if (file.kind === 'image') return picturesToPdf([{ name: file.name, bytes: await fetchBytes(file.token) }], { paper: options.paper, orientation: options.orientation, marginMm: options.marginMm, dpi: options.dpi, title: baseName(file.name) });
    if (file.kind === 'pdf') return fetchBytes(file.token);
    return render({ token: file.token, options: documentOptions(options) });
  }
  const check = () => { if (ui.isCancelled()) throw stopped(); };
  const pages = count => (count === 1 ? '1 page' : count + ' pages');

  async function runFiles(mode) {
    const parsed = createOptions(mode === 'images' ? { ...readForm(), font: CREATE_DEFAULTS.font, size: CREATE_DEFAULTS.size } : readForm(), mode); if (parsed.error) throw new Error(parsed.error);
    const options = parsed.options, files = [...lists[mode]]; if (!files.length) throw new Error('Choose a file first.');
    if (mode === 'single' || mode === 'separate') {
      const made = [], failed = [], failedTokens = new Set();
      for (const [index, file] of files.entries()) {
        check(); ui.setText(files.length > 1 ? 'File ' + (index + 1) + ' of ' + files.length + ': ' + file.name : 'Making the PDF…'); ui.setProgress(index / files.length);
        try { const bytes = await toPdf(file, options); check(); ui.setCancellable(false); const saved = await save(file.token, baseName(file.name), bytes); ui.setCancellable(true); made.push({ ...saved, pages: await pageCountOf(bytes) }); }
        catch (error) { if (error?.message === 'Stopped.') throw error; ui.setCancellable(true); failedTokens.add(file.token); failed.push(file.name + ': ' + String(error?.message || 'it could not be made').slice(0, 160)); }
      }
      if (!made.length) throw new Error(failed.join('\n') || 'No PDF was made.');
      const left = files.filter(file => failedTokens.has(file.token)); leaf.pdfToolsForget?.(files.filter(file => !failedTokens.has(file.token)).map(file => file.token)); lists[mode] = left;   // (the files that were made are off the list; the ones that failed stay)
      const last = made[made.length - 1], summary = made.length === 1 ? 'Made a PDF of ' + pages(made[0].pages) : 'Made ' + made.length + ' PDFs';
      return { summary, name: last.name, output: last.output, text: [summary + (made.length === 1 ? '. Saved as ' + last.name + ' beside the file.' : ': ' + made.map(item => item.name).join(', ') + ' (each beside its file).'), ...(failed.length ? ['Not made: ' + failed.join('; ')] : [])].join('\n'), notes: [] };
    }
    // several files as one PDF (the order of the list), or all the pictures as one
    const parts = [];
    if (mode === 'images') { ui.setText('Reading the pictures…'); const pictures = []; for (const [index, file] of files.entries()) { check(); ui.setProgress(index / files.length / 2); pictures.push({ name: file.name, bytes: await fetchBytes(file.token) }); } check(); ui.setText('Making the pages…'); parts.push({ bytes: await picturesToPdf(pictures, { paper: options.paper, orientation: options.orientation, marginMm: options.marginMm, dpi: options.dpi, title: outputName(files.map(file => file.name)) }), name: 'pictures', made: true }); }
    else for (const [index, file] of files.entries()) { check(); ui.setText('File ' + (index + 1) + ' of ' + files.length + ': ' + file.name); ui.setProgress(index / files.length); parts.push({ name: file.name, bytes: await toPdf(file, options), made: file.kind !== 'pdf' }); }
    check(); ui.setText('Putting the pages together…'); ui.setProgress(1);
    const merged = parts.length === 1 && parts[0].made ? { bytes: parts[0].bytes, pages: await pageCountOf(parts[0].bytes), notes: [] } : await mergePdfs(parts);   // (a PDF the program just made is not read again; a PDF of the user is, so a damaged or protected one is told)
    check(); ui.setCancellable(false); const saved = await save(files[0].token, outputName(files.map(file => file.name)), merged.bytes);
    leaf.pdfToolsForget?.(files.map(file => file.token)); lists[mode] = [];
    return { summary: 'Made a PDF of ' + pages(merged.pages) + ' from ' + (files.length === 1 ? '1 file' : files.length + ' files'), name: saved.name, output: saved.output, notes: merged.notes || [] };
  }
  async function runClipboard() {
    ui.setText('Reading the clipboard…'); const clip = await leaf.pdfToolsClipboard(); if (!clip) throw new Error('The clipboard has no picture or text.'); check();
    let bytes;
    if (clip.kind === 'image') bytes = await picturesToPdf([{ name: 'Clipboard.png', bytes: clip.bytes }], { paper: 'fit', orientation: 'auto', marginMm: 0, dpi: 96, title: 'Clipboard' });
    else { ui.setText('Making the pages…'); bytes = await render({ kind: clip.kind, content: clip.content, title: 'Clipboard', options: DOCUMENT_DEFAULTS }); }
    check(); ui.setCancellable(false); const saved = await save(folder ? folder.token : 'library', 'Clipboard', bytes);
    return { summary: 'Made a PDF of ' + pages(await pageCountOf(bytes)) + ' from the ' + (clip.kind === 'image' ? 'picture' : 'text') + ' on the clipboard', name: saved.name, output: saved.output, text: 'Made a PDF of the ' + (clip.kind === 'image' ? 'picture' : 'text') + ' on the clipboard. Saved as ' + saved.name + ' in ' + saved.folder + '.', notes: [] };
  }
  async function runBlank() {
    const parsed = blankOptions(readBlank()); if (parsed.error) throw new Error(parsed.error);
    ui.setText('Making the pages…'); const bytes = await blankPdf(parsed.options); check(); ui.setCancellable(false);
    const saved = await save(folder ? folder.token : 'library', 'Blank', bytes);
    return { summary: 'Made ' + pages(parsed.options.count) + ' without anything on them', name: saved.name, output: saved.output, text: 'Made ' + pages(parsed.options.count) + ' without anything on them. Saved as ' + saved.name + ' in ' + saved.folder + '.', notes: [] };
  }
  async function run(form) {
    const mode = String(form).replace(/^create-/, ''); ui.setCancellable(true);
    if (mode === 'clipboard') return runClipboard();
    if (mode === 'blank') return runBlank();
    return runFiles(mode);
  }

  // ---- wiring and the fixed choices
  fill(el('pdft-cr-paper'), CREATE_PAPERS, CREATE_DEFAULTS.paper); fill(el('pdft-cr-orientation'), CREATE_ORIENTATIONS, CREATE_DEFAULTS.orientation); fill(el('pdft-cr-dpi'), CREATE_DPI.map(dpi => [dpi, dpi + ' dots per inch']), CREATE_DEFAULTS.dpi); fill(el('pdft-cr-font'), CREATE_FONTS, CREATE_DEFAULTS.font);
  el('pdft-cr-margin').value = CREATE_DEFAULTS.margin; el('pdft-cr-size').value = CREATE_DEFAULTS.size;
  fill(el('pdft-bl-paper'), BLANK_PAPERS, BLANK_DEFAULTS.paper); fill(el('pdft-bl-orientation'), CREATE_ORIENTATIONS.filter(([key]) => key !== 'auto'), BLANK_DEFAULTS.orientation); fill(el('pdft-bl-color'), BLANK_COLORS, BLANK_DEFAULTS.color);
  el('pdft-bl-width').value = BLANK_DEFAULTS.width; el('pdft-bl-height').value = BLANK_DEFAULTS.height; el('pdft-bl-count').value = BLANK_DEFAULTS.count;
  el('pdft-cr-paper').onchange = () => ui.draw(); el('pdft-bl-paper').onchange = () => ui.draw();
  el('pdft-folder-choose').onclick = async () => {
    try { const result = await leaf.pdfToolsPickFolder(); if (!result) return; if (result.rejected) { ui.setText(result.rejected.name + ': ' + result.rejected.reason); ui.draw(); return; } if (folder) leaf.pdfToolsForget?.([folder.token]); folder = result.folder; ui.draw(); }
    catch (error) { toast(error?.message || 'The folder could not be chosen.'); }
  };
  el('pdft-folder-reset').onclick = () => { if (folder) leaf.pdfToolsForget?.([folder.token]); folder = null; ui.draw(); };
  return { draw, ready, run, lists, folder: () => folder };
}
