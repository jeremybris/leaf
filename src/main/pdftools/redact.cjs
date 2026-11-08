'use strict';
// Redact pages: the pages chosen are covered by one colour and everything that was on them is taken out of the file (the text, the pictures, the notes, the small picture of the page), not just hidden under a box.
// What the PDF says about its pages elsewhere (the tags that tell a screen reader what is on a page) is taken out too, because they can hold the words of a page.
const C = require('@cantoo/pdf-lib');
const stamp = require('./stamp.cjs');
const { parseRange } = require('./ranges.cjs');
const { gc } = require('./gc.cjs');
const N = C.PDFName.of;

class RedactError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const FILLS = { black: '0 0 0 rg', white: '1 1 1 rg', gray: '0.5 0.5 0.5 rg' };
// What a page keeps nothing of once it is redacted.
const PAGE_KEYS = ['Annots', 'Thumb', 'Metadata', 'PieceInfo', 'AA', 'B', 'StructParents', 'Group', 'LastModified', 'Tabs', 'VP', 'ID', 'PZ', 'SeparationInfo'];

// What is said about the pages in the rest of the file and can name what was on them.
function dropStructure(doc) {
  const catalog = doc.catalog; let dropped = false;
  for (const key of ['StructTreeRoot', 'MarkInfo']) if (catalog.has(N(key))) { catalog.delete(N(key)); dropped = true; }
  return dropped;
}

// A /Resources on a node of the page tree is inherited by the pages below it, and what it names (fonts, pictures) would stay in the file for ever. Every page is given its own, the nodes lose theirs.
function flattenResources(doc) {
  const ctx = doc.context, key = N('Resources'), parents = new Set();
  for (const page of doc.getPages()) {
    let node = page.node.lookupMaybe(N('Parent'), C.PDFDict), found = page.node.has(key) ? null : undefined, guard = 0;
    while (node && guard++ < 200) { parents.add(node); if (found === undefined && node.has(key)) found = node.get(key); node = node.lookupMaybe(N('Parent'), C.PDFDict); }
    if (found) page.node.set(key, found);
  }
  let had = false; for (const node of parents) if (node.has(key)) { node.delete(key); had = true; }
  return had;
}
const hasForm = doc => { try { return doc.catalog.has(N('AcroForm')); } catch { return false; } };

function redactPages(doc, options = {}, listing = null) {
  if (listing && listing.declared > 0 && listing.declared !== listing.listed) throw new RedactError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the pages you chose might not be the ones you see. Repair the PDF first.');
  const text = String(options.pages ?? '').trim();
  if (!text) throw new RedactError('Say which pages to cover (for example 3, 5-7).');
  const fill = FILLS[options.fill || 'black']; if (!fill) throw new RedactError('This color is not known.');
  const pages = doc.getPages(), firsts = stamp.firstOccurrences(pages), chosen = parseRange(text, pages.length).filter(index => firsts.has(index));
  if (!chosen.length) throw new RedactError('No page is left to cover.');
  const ctx = doc.context, shared = flattenResources(doc);
  for (const index of chosen) {
    const page = pages[index], box = page.getMediaBox();
    page.node.set(N('Contents'), ctx.register(ctx.flateStream('q ' + fill + ' ' + [box.x, box.y, box.width, box.height].map(stamp.num).join(' ') + ' re f Q\n')));
    page.node.set(N('Resources'), ctx.obj({}));
    for (const key of PAGE_KEYS) page.node.delete(N(key));
  }
  const tags = dropStructure(doc), swept = gc(doc), notes = [];
  if (tags) notes.push('The tags of the PDF (they tell a screen reader what is on a page) were taken out, because they can hold the words of the pages.');
  if (shared) notes.push('This PDF keeps the fonts and pictures of its pages in one list shared by all of them. Pictures that a covered page used may still be in the file, because other pages are allowed to use them.');
  if (hasForm(doc)) notes.push('This PDF has form fields. What was typed into them stays in the file: Sanitize document takes the form fields out.');
  notes.push('The bookmarks, the details of the PDF and the notes of the other pages are not changed: Sanitize document takes them out if they name what was covered.');
  return { redacted: chosen.length, swept, notes };
}
module.exports = { redactPages, dropStructure, hasForm, FILLS, RedactError };
