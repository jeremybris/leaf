'use strict';
// Attach file: files carried inside the PDF (the paper clip of a PDF reader). Add puts files in; Remove takes some (or all) out of the list of attached files.
const path = require('node:path');
const C = require('@cantoo/pdf-lib');
const { gc } = require('./gc.cjs');
const N = C.PDFName.of;

class AttachError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const MAX_FILES = 30, MAX_EACH = 100 * 1024 ** 2, MAX_TOTAL = 300 * 1024 ** 2;
const MIME = { '.txt': 'text/plain', '.csv': 'text/csv', '.html': 'text/html', '.htm': 'text/html', '.xml': 'application/xml', '.json': 'application/json', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.zip': 'application/zip', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.epub': 'application/epub+zip' };
const textOf = value => { try { return value && typeof value.decodeText === 'function' ? value.decodeText() : ''; } catch { return ''; } };

// The attached files of a PDF: [{ name, size, pair: the [name, filespec] entry }] from the name tree (flat or in kids)
function entriesOf(doc) {
  const context = doc.context, out = [], seen = new Set();
  const names = doc.catalog.lookupMaybe(N('Names'), C.PDFDict), root = names && names.lookupMaybe(N('EmbeddedFiles'), C.PDFDict);
  const walk = (node, depth) => {
    if (!(node instanceof C.PDFDict) || depth > 50 || seen.has(node)) return; seen.add(node);
    const list = node.lookupMaybe(N('Names'), C.PDFArray);
    if (list) for (let i = 0; i + 1 < list.size(); i += 2) {
      const name = textOf(context.lookup(list.get(i))), spec = list.get(i + 1), dict = context.lookupMaybe(spec, C.PDFDict); let size = 0;
      try { const stream = dict && context.lookup(dict.lookupMaybe(N('EF'), C.PDFDict)?.get(N('F'))); const params = stream?.dict?.lookupMaybe(N('Params'), C.PDFDict); const declared = params && params.lookupMaybe(N('Size'), C.PDFNumber); size = declared ? declared.asNumber() : (stream?.contents?.length || 0); } catch {}
      out.push({ name, size, key: list.get(i), spec });
    }
    const kids = node.lookupMaybe(N('Kids'), C.PDFArray); if (kids) for (const kid of kids.asArray()) walk(context.lookup(kid), depth + 1);
  };
  walk(root, 0); return out;
}
// (an attached file is known by its place in the list, not by its name: names can be empty or the same twice)
const listAttachments = doc => entriesOf(doc).map((entry, index) => ({ id: String(index), label: entry.name || '(unnamed file ' + (index + 1) + ')', size: entry.size }));
// A name tree in kids (or without a list of names) is made one flat, sorted list, which is what pdf-lib can add to
function flattenTree(doc) {
  const names = doc.catalog.lookupMaybe(N('Names'), C.PDFDict), root = names && names.lookupMaybe(N('EmbeddedFiles'), C.PDFDict);
  if (!root || (root.lookupMaybe(N('Names'), C.PDFArray) && !root.has(N('Kids')))) return;
  const flat = []; for (const entry of entriesOf(doc).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) flat.push(entry.key, entry.spec);
  names.set(N('EmbeddedFiles'), doc.context.obj({ Names: flat }));
}

// options: { mode: 'add', files: [{ token, description }] } or { mode: 'remove', names: ['a.txt'] | 'all' }
async function attachFiles(doc, options = {}, helpers) {
  const mode = options.mode || 'add';
  if (mode === 'remove') {
    const entries = entriesOf(doc); if (!entries.length) throw new AttachError('This PDF has no attached files to take out.');
    const all = options.names === 'all', wanted = new Set(Array.isArray(options.names) ? options.names.map(String) : [String(options.names ?? '')]);
    const keep = entries.filter((entry, index) => !all && !wanted.has(String(index))), removed = entries.length - keep.length; if (!removed) throw new AttachError('That file is not attached to this PDF any more.');
    const names = doc.catalog.lookupMaybe(N('Names'), C.PDFDict);
    if (keep.length) { const flat = []; for (const entry of keep) flat.push(entry.key, entry.spec); names.set(N('EmbeddedFiles'), doc.context.obj({ Names: flat })); } else names.delete(N('EmbeddedFiles'));
    const gone = new Set(entries.filter((entry, index) => all || wanted.has(String(index))).map(entry => String(entry.spec))), associated = doc.catalog.lookupMaybe(N('AF'), C.PDFArray);   // (the list of associated files names them too)
    if (associated) { const left = associated.asArray().filter(ref => !gone.has(String(ref))); if (left.length) doc.catalog.set(N('AF'), doc.context.obj(left)); else doc.catalog.delete(N('AF')); }
    gc(doc); return { removed, left: keep.length, mode, notes: [] };
  }
  if (mode !== 'add') throw new AttachError('This way of working is not known.');
  const files = Array.isArray(options.files) ? options.files : []; if (!files.length) throw new AttachError('Choose the files to attach.'); if (files.length > MAX_FILES) throw new AttachError('Too many files (' + MAX_FILES + ' at most at once).');
  flattenTree(doc); const taken = new Set(entriesOf(doc).map(entry => entry.name.toLowerCase())); let total = 0; const added = [];
  for (const item of files) {
    const file = await helpers.readToken(item?.token), size = file.raw.length; total += size;
    if (size > MAX_EACH) throw new AttachError('“' + file.name + '” is too large to attach (over ' + Math.round(MAX_EACH / 1024 ** 2) + ' MB).'); if (total > MAX_TOTAL) throw new AttachError('The files are too large together (over ' + Math.round(MAX_TOTAL / 1024 ** 2) + ' MB).');
    let name = path.basename(file.name), n = 2; const stem = path.basename(name, path.extname(name)), extension = path.extname(name);
    while (taken.has(name.toLowerCase())) name = stem + ' (' + n++ + ')' + extension;
    taken.add(name.toLowerCase());
    const description = String(item?.description ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
    await doc.attach(file.raw, name, { mimeType: MIME[extension.toLowerCase()] || 'application/octet-stream', description: description || undefined, creationDate: new Date(), modificationDate: new Date() });
    added.push(name);
  }
  return { added: added.length, names: added, mode, notes: [] };
}
module.exports = { attachFiles, listAttachments, AttachError, MAX_FILES };
