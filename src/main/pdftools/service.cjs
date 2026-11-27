'use strict';
// The PDF Tools tab of Settings: the PDFs chosen there are known by a token; a tool reads the file, changes it in memory and writes the result as a NEW file beside the original (under the original's name and a word in brackets: "Book (cropped).pdf"),
// never over a file that is there. The original is never changed. A tool that needs a browser engine (the pictures of Compress) is done by the window, which hands the finished PDF over (saveBytes).
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const output = require('../convert/output.cjs');
const { crop } = require('./crop.cjs');
const { addPageNumbers } = require('./page-numbers.cjs');
const { unlockDocument } = require('./unlock.cjs');
const { repairDocument } = require('./repair.cjs');
const { hasSecurityHandler } = require('./protect.cjs');
const { redactPages } = require('./redact.cjs');
const { setProperties } = require('./properties.cjs');
const { sanitize, describe } = require('./sanitize.cjs');
const marks = require('./marks.cjs');
const { addLinks } = require('./links.cjs');
const attachments = require('./attach.cjs');
const pages = require('./pages.cjs');
const stamp = require('./stamp.cjs');
const create = require('./create.cjs');

class ServiceError extends Error { constructor(message, code = 'bad') { super(message); this.name = 'ServiceError'; this.code = code; } }
const MAX_BYTES = 1.5 * 1024 ** 3;
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const sizeText = bytes => (bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : bytes >= 1024 ** 2 ? (bytes / 1024 ** 2).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB');
// tool id -> { suffix: the word added to the name, load(raw, options) -> { doc, notes } (when the tool opens the file its own way), run(doc, options, listing, loaded) -> { notes, ... }, summary(result) -> text }
const TOOLS = {
  crop: { suffix: 'cropped', run: (doc, options, listing) => crop(doc, options, listing), summary: result => 'Cropped ' + plural(result.cropped, 'page', 'pages') },
  'page-numbers': { suffix: 'numbered', run: (doc, options, listing) => addPageNumbers(doc, options, listing), summary: result => 'Numbered ' + plural(result.numbered, 'page', 'pages') },
  'redact-pages': { suffix: 'redacted', run: (doc, options, listing) => redactPages(doc, options, listing), summary: result => 'Covered ' + plural(result.redacted, 'page', 'pages') + ' and took everything on them out of the file' },
  properties: { suffix: 'updated', run: (doc, options) => setProperties(doc, options), summary: result => 'Set the properties' + (result.set || result.removed ? ' (' + [result.set ? plural(result.set, 'set', 'set') : '', result.removed ? plural(result.removed, 'taken away', 'taken away') : ''].filter(Boolean).join(', ') + ')' : '') },
  sanitize: {
    suffix: 'sanitized',
    run(doc, options) {
      const result = sanitize(doc, options), found = describe(result.report);
      if (!found.length) throw new ServiceError('Nothing of the kinds you chose was found in this PDF, so nothing was written.', 'nothing');
      return { ...result, found };
    },
    summary: result => 'Took out ' + result.found.join(', '),
  },
  link: { suffix: 'linked', run: (doc, options, listing) => addLinks(doc, options, listing), summary: result => 'Added ' + plural(result.added, 'link', 'links') + ' on ' + plural(result.pages, 'page', 'pages') },
  attach: {
    suffix: options => (options?.mode === 'remove' ? 'attachments removed' : 'attached'),
    run: (doc, options, listing, loaded, helpers) => attachments.attachFiles(doc, options, helpers),
    summary: result => (result.mode === 'remove' ? 'Took ' + plural(result.removed, 'attached file', 'attached files') + ' out' : 'Attached ' + plural(result.added, 'file', 'files')),
  },
  extract: { suffix: 'extracted', run: (doc, options, listing) => pages.extractPages(doc, options, listing), summary: result => (result.parts.length > 1 ? 'Made ' + plural(result.parts.length, 'PDF', 'PDFs') + ' of ' + plural(result.extracted, 'page', 'pages') : 'Extracted ' + plural(result.extracted, 'page', 'pages')) },
  organize: { suffix: 'organized', run: (doc, options, listing) => pages.organizePages(doc, options, listing), summary: result => 'Made a PDF of ' + plural(result.total, 'page', 'pages') + (result.removed ? ' (' + plural(result.removed, 'page', 'pages') + ' left out)' : '') },
  combine: {
    suffix: 'combined', rawless: true,
    async load(raw, options, helpers) {
      const list = Array.isArray(options.parts) ? options.parts : []; if (list.length > 200) throw new ServiceError('Too many PDFs (200 at most).');
      const parts = []; for (const part of list) { if (!part || typeof part !== 'object') throw new ServiceError('A PDF of the list is not valid.'); const file = await helpers.readToken(part.token), loaded = await helpers.load(file.raw, file.name); const listing = stamp.repairPageTree(loaded.doc); if (listing.declared > 0 && listing.declared !== listing.listed) throw new ServiceError('"' + file.name + '": The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the pages you chose might not be the ones you see. Repair the PDF first.'); parts.push({ name: file.name, doc: loaded.doc, pages: String(part.pages || '') }); }
      const made = await pages.combineDocuments(parts); return { doc: made.parts[0].doc, made, notes: [] };
    },
    run: (doc, options, listing, loaded) => loaded.made, summary: result => 'Put ' + plural(result.files, 'PDF', 'PDFs') + ' together (' + plural(result.total, 'page', 'pages') + ')',
  },
  unlock: {
    suffix: 'unlocked',
    async load(raw, options) {
      const { doc, protectedBefore } = await unlockDocument(raw, options.password);
      if (!protectedBefore) throw new ServiceError('This PDF is not protected, so there is nothing to unlock.', 'not-protected');
      return { doc, notes: raw.includes('/ByteRange') ? ['The PDF was signed. Unlocking changes it, so the signature no longer holds.'] : [] };
    },
    run: () => ({ notes: [] }), summary: () => 'Took the protection away',
  },
  repair: {
    suffix: 'repaired',
    async load(raw) {
      const { doc, repairs, declared, lost } = await repairDocument(raw);
      const count = kind => repairs.filter(item => item.kind === kind).length, objects = count('object'), gaps = count('gap'), pages = count('page'), found = count('found'), notes = [];
      if (count('header')) notes.push('The start of the file was damaged (it did not begin like a PDF); that was put right.');
      if (count('index')) notes.push('The index of the file (where each part is) was missing or wrong, and was built again from the parts that are there.');
      if (count('tree')) notes.push('The list of pages (or the catalog that holds it) was lost. A new one was made from the pages found in the file, in the order of the file.');
      else if (found) notes.push(plural(found, 'page was', 'pages were') + ' found again outside the list of pages and put back where the list had lost them.');
      if (objects || gaps || pages) notes.push('Left out of the new file: ' + [objects ? plural(objects, 'damaged object', 'damaged objects') : '', gaps ? plural(gaps, 'stretch of garbage', 'stretches of garbage') : '', pages ? plural(pages, 'page that could not be found', 'pages that could not be found') : ''].filter(Boolean).join(', ') + '. A picture or a font that was in a damaged place may be missing.');
      const wrong = repairs.find(item => item.kind === 'count'); if (wrong) notes.push('The number of pages written in the file (' + wrong.was + ') was wrong; it has ' + doc.getPageCount() + '.');
      return { doc, repairs, declared, lost, notes };
    },
    run: (doc, options, listing, loaded) => ({ repaired: loaded.repairs.length, pages: listing.listed, declared: loaded.declared, lost: loaded.lost, notes: loaded.lost && loaded.declared > listing.listed ? ['The PDF said it had ' + plural(loaded.declared, 'page', 'pages') + '; ' + listing.listed + ' could be saved. The others were in the damaged parts of the file.'] : [] }),
    summary: result => (result.repaired ? 'Repaired the PDF (' + (result.lost && result.declared > result.pages ? result.pages + ' of ' + result.declared + ' pages' : plural(result.pages, 'page', 'pages')) + ' kept)' : 'Wrote the PDF again; no damaged place was found (' + plural(result.pages, 'page', 'pages') + ')'),
  },
};
// The marks on pages (header and footer, watermark, background, Bates numbers): add, update, remove. [word in the name when added or changed, what it is called]
const MARK_TOOLS = { headerfooter: ['header and footer', 'header and footer'], watermark: ['watermarked', 'watermark'], background: ['background', 'background'], bates: ['Bates numbered', 'Bates numbers'], text: ['text added', 'text'], image: ['picture added', 'picture'] };
for (const [id, [done, noun]] of Object.entries(MARK_TOOLS)) {
  TOOLS[id] = {
    suffix: options => (options?.mode === 'remove' ? noun + ' removed' : done),
    run: (doc, options, listing, loaded, helpers) => marks.applyFamily(id, doc, options, listing, helpers),
    summary: result => (result.mode === 'remove' ? 'Took the ' + noun + ' out of ' + plural(result.removed, 'page', 'pages') : (result.mode === 'update' ? 'Changed the ' : 'Added the ') + noun + ' on ' + plural(result.marked, 'page', 'pages')),
  };
}
// Tools whose result is made by the window and handed over as bytes.
const BYTE_TOOLS = { compress: { suffix: 'compressed' }, redact: { suffix: 'redacted' } };

// render({ html } | { file }, printOptions) -> Buffer: prints a page to a PDF (the program's window does it); defaultFolder() -> the folder for a PDF that has no original to sit beside (the first library folder).
function createPdfToolsService({ log = () => {}, pdfLib = () => require('@cantoo/pdf-lib'), render = null, defaultFolder = () => '' } = {}) {
  const sources = new Map(), outputs = new Set(), folders = new Map();
  const describe = file => {
    let stat; try { stat = fs.statSync(file); } catch { return { error: 'The file cannot be found.' }; }
    if (!stat.isFile()) return { error: 'This is not a file.' };
    if (path.extname(file).toLowerCase() !== '.pdf') return { error: 'This is not a PDF.' };
    if (stat.size > MAX_BYTES) return { error: 'This PDF is too large (' + Math.round(stat.size / 1024 ** 2) + ' MB).' };
    if (stat.size < 8) return { error: 'This file is empty.' };
    return { size: stat.size };
  };
  function add(file, { name = '' } = {}) {
    const full = path.resolve(String(file)), found = describe(full); if (found.error) return { rejected: { name: path.basename(full), reason: found.error } };
    for (const [token, item] of sources) if (item.path.toLowerCase() === full.toLowerCase()) return { added: { token, name: item.name, size: found.size, folder: path.dirname(full) } };
    const token = crypto.randomBytes(8).toString('hex'); sources.set(token, { path: full, name: name || path.basename(full) });
    return { added: { token, name: name || path.basename(full), size: found.size, folder: path.dirname(full) } };
  }
  // ---- Create PDF: files of any kind a PDF can be made from, and folders to put a PDF in, are known by tokens too
  const sizeLimit = kind => (kind === 'pdf' ? MAX_BYTES : kind === 'image' ? 300 * 1024 ** 2 : create.MAX_DOCUMENT_BYTES);
  function addFile(file, allowedKey) {
    const full = path.resolve(String(file)), name = path.basename(full), everything = allowedKey === 'attachments', kind = create.kindOf(name) || (everything ? 'file' : ''), allowed = create.ALLOWED[allowedKey] || create.ALLOWED.documents;   // (a file to attach may be of any kind)
    let stat; try { stat = fs.statSync(full); } catch { return { rejected: { name, reason: 'The file cannot be found.' } }; }
    if (!stat.isFile()) return { rejected: { name, reason: 'This is not a file.' } };
    if (!everything && (!kind || !allowed.includes(kind))) return { rejected: { name, reason: kind === 'pdf' ? 'This is a PDF already.' : 'A PDF cannot be made from this kind of file.' } };
    if (!stat.size) return { rejected: { name, reason: 'This file is empty.' } };
    if (stat.size > (everything ? 100 * 1024 ** 2 : sizeLimit(kind))) return { rejected: { name, reason: 'This file is too large (' + sizeText(stat.size) + ').' } };
    const token = crypto.randomBytes(8).toString('hex'); sources.set(token, { path: full, name }); return { added: { token, name, size: stat.size, folder: path.dirname(full), kind } };
  }
  const textOf = buffer => {   // a text file: UTF-8 (with or without the mark), UTF-16 with its mark, else Windows-1252
    if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.toString('utf16le').replace(/^\ufeff/, '');
    if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) { const swapped = Buffer.from(buffer.subarray(2)); swapped.swap16(); return swapped.toString('utf16le'); }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\ufeff/, ''); } catch { return new TextDecoder('windows-1252').decode(buffer); }
  };
  const sourceOf = (token, any = false) => {   // any: a file of any kind a PDF can be made from (Create PDF), not only a PDF
    const source = sources.get(String(token)); if (!source) throw new ServiceError(any ? 'This file is not in the list any more.' : 'This PDF is not in the list any more.');
    if (any ? !fs.existsSync(source.path) : describe(source.path).error) throw new ServiceError(any ? 'The file cannot be found any more.' : 'The PDF cannot be found or read any more.');
    return source;
  };
  // The new file: beside the original, under its name and the word in brackets (a long name loses its end, never the word), never over a file that is there.
  async function writeResult(source, suffix, bytes, tool) {
    const word = ' (' + suffix + ')', stem = output.safeName(path.basename(source.path, path.extname(source.path)), 'PDF').slice(0, 150 - word.length).replace(/[ .]+$/g, '');
    const target = await output.writeUnique(path.dirname(source.path), output.safeName(stem + word, 'PDF'), '.pdf', Buffer.from(bytes));
    outputs.add(path.resolve(target).toLowerCase()); log('[pdf-tools] ' + tool + ' -> ' + target);
    return target;
  }
  async function loadPlain(raw) {
    const { PDFDocument, EncryptedPDFError } = pdfLib();
    const protectedError = () => new ServiceError('This PDF is protected (with a password, or with limits on printing, copying or changing), so it cannot be changed here. Unlock PDF takes the protection away.', 'protected');
    try { const doc = await PDFDocument.load(raw, { updateMetadata: false }); if (hasSecurityHandler(doc)) throw protectedError(); return { doc, notes: [] }; }
    catch (error) {
      if (error instanceof ServiceError) throw error;
      // Any encryption is refused (a password to open, or only limits on printing and copying): Unlock PDF takes it away.
      if ((EncryptedPDFError && error instanceof EncryptedPDFError) || /encrypt/i.test(String(error?.message))) throw protectedError();
      throw new ServiceError('This PDF cannot be read (' + String(error?.message || 'it may be damaged').slice(0, 120) + '). Repair PDF may be able to read it.');
    }
  }
  return {
    add,
    addPaths(paths) { const result = { added: [], rejected: [] }; for (const file of paths) { const one = add(file); if (one.added) result.added.push(one.added); else result.rejected.push(one.rejected); } return result; },
    sourcePath: token => sources.get(String(token))?.path || null,
    forget(tokens) { for (const token of tokens) { sources.delete(String(token)); folders.delete(String(token)); } },
    addFile,
    addFiles(paths, allowedKey) { const result = { added: [], rejected: [] }; for (const file of paths) { const one = addFile(file, allowedKey); if (one.added) result.added.push(one.added); else result.rejected.push(one.rejected); } return result; },
    addFolder(folder) {
      const full = path.resolve(String(folder)); let stat; try { stat = fs.statSync(full); } catch { return { rejected: { name: path.basename(full), reason: 'The folder cannot be found.' } }; }
      if (!stat.isDirectory()) return { rejected: { name: path.basename(full), reason: 'This is not a folder.' } };
      const token = crypto.randomBytes(8).toString('hex'); folders.set(token, full); return { folder: { token, path: full, name: path.basename(full) || full } };
    },
    // A text, an HTML page or a Markdown file (a registered one, or the content that was given: the clipboard) printed to a PDF. options: { paper, orientation, marginMm, fontFamily, fontSize }
    async renderDocument({ token, kind, content, title = '', options = {} }) {
      if (typeof render !== 'function') throw new ServiceError('This computer cannot print a page to a PDF here.');
      const opts = options && typeof options === 'object' ? options : {}, print = create.printOptions(opts);
      let documentKind = String(kind || ''), text = '', file = '', name = String(title || '');
      if (token) {
        const source = sourceOf(token, true); documentKind = create.kindOf(source.path); name = name || path.basename(source.path, path.extname(source.path));
        if (!['text', 'html', 'markdown'].includes(documentKind)) throw new ServiceError('A page cannot be printed from this kind of file.');
        if (documentKind === 'html') file = source.path; else text = textOf(await fsp.readFile(source.path));
      } else {
        if (!['text', 'html', 'markdown'].includes(documentKind)) throw new ServiceError('A page cannot be printed from this kind of content.');
        text = String(content ?? ''); if (!text.trim()) throw new ServiceError('There is nothing to print.'); if (Buffer.byteLength(text) > create.MAX_DOCUMENT_BYTES) throw new ServiceError('This is too large to print.');
      }
      const bytes = file ? await render({ file, title: name }, print) : await render({ html: documentKind === 'html' ? text : create.documentHtml({ kind: documentKind, text, title: name }, opts), title: name }, print);
      if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ServiceError('The page could not be printed.');
      return bytes;
    },
    // A PDF that the window made (pictures, blank pages, a combination, the clipboard) is written under the name it was given: beside a registered file, in a registered folder, or (where is 'library') in the library folder. Never over a file.
    async saveCreated({ where, name, bytes }) {
      if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ServiceError('The window did not hand over a PDF.');
      const place = String(where || ''); let dir = '';
      if (place === 'library') dir = defaultFolder(); else if (folders.has(place)) dir = folders.get(place); else if (sources.has(place)) dir = path.dirname(sourceOf(place, true).path);
      else throw new ServiceError('This place is not in the list any more.');
      if (!dir || !fs.existsSync(dir)) throw new ServiceError('There is no folder to put the PDF in. Choose a folder.');
      const stem = output.safeName(String(name || '').replace(/\.pdf$/i, ''), 'PDF').slice(0, 150).replace(/[ .]+$/g, '') || 'PDF';
      const target = await output.writeUnique(dir, stem, '.pdf', bytes); outputs.add(path.resolve(target).toLowerCase()); log('[pdf-tools] created -> ' + target);
      return { ok: true, name: path.basename(target), output: target, folder: dir, summary: 'Made ' + path.basename(target), notes: [] };
    },
    isOutput: file => outputs.has(path.resolve(String(file)).toLowerCase()),
    describe: () => ({ tools: Object.fromEntries([...Object.entries(TOOLS), ...Object.entries(BYTE_TOOLS)].map(([id, tool]) => [id, { suffix: typeof tool.suffix === 'function' ? tool.suffix({}) : tool.suffix }])) }),
    async run({ tool, token, options = {} }) {
      const spec = TOOLS[String(tool)]; if (!spec) throw new ServiceError('This tool is not available.');
      const source = sourceOf(token), raw = spec.rawless ? null : await fsp.readFile(source.path), opts = options && typeof options === 'object' ? options : {};   // (Combine reads every PDF of its list itself)
      const helpers = {
        sourceName: source.name,
        readToken: async other => { const found = sourceOf(other, true); return { raw: await fsp.readFile(found.path), name: found.name, path: found.path }; },   // (another file the person chose: a PDF to combine, a picture)
        load: async (bytes, name) => { try { return await loadPlain(bytes); } catch (error) { if (error instanceof ServiceError) throw new ServiceError('"' + name + '": ' + error.message, error.code); throw error; } },
      };
      const loaded = spec.load ? await spec.load(raw, opts, helpers) : await loadPlain(raw), doc = loaded.doc;
      const listing = stamp.repairPageTree(doc);
      const result = await spec.run(doc, opts, listing, loaded, helpers), suffix = typeof spec.suffix === 'function' ? spec.suffix(opts) : spec.suffix;
      if (Array.isArray(result.parts)) {   // a tool that makes new PDFs from the pages (Extract, Organize, Combine)
        const outputs = []; for (const part of result.parts) outputs.push(await writeResult(source, part.suffix || suffix, await part.doc.save(), tool));
        return { ok: true, name: path.basename(outputs[outputs.length - 1]), output: outputs[outputs.length - 1], outputs, summary: spec.summary(result), notes: [...(loaded.notes || []), ...(result.notes || [])] };
      }
      const target = await writeResult(source, suffix, await doc.save(), tool);
      return { ok: true, name: path.basename(target), output: target, summary: spec.summary(result), notes: [...(loaded.notes || []), ...(result.notes || [])] };
    },
    // The marks of one kind that a PDF already carries (to change or take out): [{ id, label, pages, where, options }]
    async listMarks({ tool, token }) {
      const family = String(tool); if (!MARK_TOOLS[family] && family !== 'attach') throw new ServiceError('This tool is not available.');
      const source = sourceOf(token), { doc } = await loadPlain(await fsp.readFile(source.path)); stamp.repairPageTree(doc);
      if (family === 'attach') return { marks: attachments.listAttachments(doc).map(item => ({ id: item.id, label: item.label + ' (' + sizeText(item.size) + ')', pages: 0, where: '', options: {} })) };
      return { marks: marks.listGroups(doc, family) };
    },
    // A PDF made by the window (Compress): written beside the original when it is a PDF and smaller than the original.
    async saveBytes({ tool, token, bytes, replaced = 0, pages = 0, marks = 0 }) {
      const spec = BYTE_TOOLS[String(tool)]; if (!spec) throw new ServiceError('This tool is not available.');
      const source = sourceOf(token), before = fs.statSync(source.path).size;
      if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ServiceError('The window did not hand over a PDF.');
      if (String(tool) === 'redact') {   // pages made into pictures: the file may be larger or smaller; what counts is that pages were covered
        const covered = Math.max(0, Math.min(1e6, Math.round(Number(pages) || 0))), places = Math.max(0, Math.min(1e7, Math.round(Number(marks) || 0)));
        if (!covered) throw new ServiceError('No page was covered, so nothing was written.');
        const target = await writeResult(source, spec.suffix, bytes, tool);
        return { ok: true, name: path.basename(target), output: target, summary: 'Covered ' + plural(places, 'place', 'places') + ' on ' + plural(covered, 'page', 'pages') + ' and took what was under them out of the file', notes: [] };
      }
      if (bytes.length >= before) throw new ServiceError('This PDF could not be made smaller (' + sizeText(before) + '; the result was ' + sizeText(bytes.length) + '), so nothing was written. Its pictures may already be small, or in a form that is left alone.', 'not-smaller');
      const target = await writeResult(source, spec.suffix, bytes, tool), percent = Math.max(1, Math.round((1 - bytes.length / before) * 100)), count = Math.max(0, Math.min(1e7, Math.round(Number(replaced) || 0)));
      return { ok: true, name: path.basename(target), output: target, summary: 'Made it ' + percent + '% smaller (' + sizeText(before) + ' to ' + sizeText(bytes.length) + ')', notes: count ? [plural(count, 'picture was', 'pictures were') + ' saved again in a smaller form.'] : [] };
    },
  };
}
module.exports = { createPdfToolsService, ServiceError, TOOLS, BYTE_TOOLS };
