'use strict';
// Sanitize document: what a PDF carries that is not on its pages and can tell more than its author meant. The kinds are chosen; the pages themselves are not changed.
// (Text hidden on a page and hidden layers sit inside the content of the pages and are not taken out here.)
const C = require('@cantoo/pdf-lib');
const { gc } = require('./gc.cjs');
const N = C.PDFName.of;

class SanitizeError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const KINDS = ['metadata', 'attachments', 'comments', 'form-fields', 'bookmarks', 'links-actions-scripts', 'private-data'];
const WORDS = {
  actions: 'actions on bookmarks and form fields', info: 'the details of the PDF', xmp: 'XMP details', pieceInfo: 'private data of programs', embeddedFiles: 'attached files', af: 'attached file lists', annots: 'notes, links and marks on the pages', acroForm: 'the form fields',
  outlines: 'the bookmarks', OpenAction: 'the action that runs when the PDF opens', AA: 'actions that run by themselves', URI: 'the base address for links', javascript: 'scripts', threads: 'article threads',
};
const subtypeOf = (ctx, annot) => { const subtype = ctx.lookup(annot.get(N('Subtype'))); return subtype instanceof C.PDFName ? subtype.decodeText() : ''; };
function forEachDict(ctx, fn) { for (const [, object] of ctx.enumerateIndirectObjects()) { const dict = object instanceof C.PDFStream ? object.dict : object instanceof C.PDFDict ? object : null; if (dict) fn(dict); } }

function sanitize(doc, options = {}) {
  const chosen = Array.isArray(options.kinds) ? options.kinds.map(String) : [];
  for (const kind of chosen) if (!KINDS.includes(kind)) throw new SanitizeError('This kind of hidden information is not known.');
  if (!chosen.length) throw new SanitizeError('Choose what to take out.');
  const on = new Set(chosen), ctx = doc.context, catalog = doc.catalog, report = {}, bump = key => { report[key] = (report[key] || 0) + 1; };
  if (on.has('metadata')) {
    if (ctx.trailerInfo.Info) { ctx.trailerInfo.Info = undefined; bump('info'); }
    if (catalog.has(N('Metadata'))) { catalog.delete(N('Metadata')); bump('xmp'); }
    forEachDict(ctx, dict => { if (dict !== catalog && dict.has(N('Metadata'))) { dict.delete(N('Metadata')); bump('xmp'); } });
  }
  if (on.has('private-data')) forEachDict(ctx, dict => { if (dict.has(N('PieceInfo'))) { dict.delete(N('PieceInfo')); bump('pieceInfo'); } });
  if (on.has('attachments')) {
    const names = catalog.lookupMaybe(N('Names'), C.PDFDict); if (names && names.has(N('EmbeddedFiles'))) { names.delete(N('EmbeddedFiles')); bump('embeddedFiles'); }
    forEachDict(ctx, dict => { if (dict.has(N('AF'))) { dict.delete(N('AF')); bump('af'); } });
  }
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(N('Annots'), C.PDFArray); if (!annots) continue;
    const keep = [];
    for (const ref of annots.asArray()) {
      const annot = ctx.lookup(ref); if (!(annot instanceof C.PDFDict)) continue;
      const subtype = subtypeOf(ctx, annot), link = subtype === 'Link', widget = subtype === 'Widget', file = subtype === 'FileAttachment', media = /^(Movie|Sound|Screen|RichMedia|3D)$/.test(subtype);
      let drop = false;
      if (link) drop = on.has('links-actions-scripts');
      else if (file) drop = on.has('attachments');
      else if (media) drop = on.has('comments');
      else if (widget) drop = on.has('form-fields');
      else drop = on.has('comments');
      if (drop) bump('annots'); else { if (on.has('links-actions-scripts')) { annot.delete(N('A')); annot.delete(N('AA')); } keep.push(ref); }
    }
    if (!keep.length) page.node.delete(N('Annots')); else if (keep.length !== annots.size()) page.node.set(N('Annots'), ctx.obj(keep));
    if (on.has('links-actions-scripts') && page.node.has(N('AA'))) { page.node.delete(N('AA')); bump('AA'); }
  }
  if (on.has('form-fields') && catalog.has(N('AcroForm'))) { catalog.delete(N('AcroForm')); bump('acroForm'); }
  if (on.has('bookmarks') && catalog.has(N('Outlines'))) { catalog.delete(N('Outlines')); bump('outlines'); }
  if (on.has('links-actions-scripts')) {
    forEachDict(ctx, dict => {
      if (dict.has(N('AA'))) { dict.delete(N('AA')); bump('AA'); }
      const action = dict.has(N('A')) ? dict.lookup(N('A')) : null;
      if (action instanceof C.PDFDict && action.has(N('S'))) { dict.delete(N('A')); bump('actions'); }
    });
    for (const key of ['OpenAction', 'AA', 'URI']) if (catalog.has(N(key))) { catalog.delete(N(key)); bump(key); }
    const names = catalog.lookupMaybe(N('Names'), C.PDFDict); if (names && names.has(N('JavaScript'))) { names.delete(N('JavaScript')); bump('javascript'); }
  }
  if (on.has('comments') && catalog.has(N('Threads'))) { catalog.delete(N('Threads')); bump('threads'); }
  gc(doc);
  return { report, notes: [] };
}
const describe = report => { const parts = Object.keys(report).filter(key => WORDS[key]).map(key => WORDS[key]); return parts; };
module.exports = { sanitize, describe, KINDS, SanitizeError };
