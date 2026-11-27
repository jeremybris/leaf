'use strict';
// Tools that make a NEW document from pages of PDFs: Extract (pages into one PDF, or a PDF for each page, or for every N pages), Organize (an order, with turned and doubled pages), Combine (pages of several PDFs in one).
// Pages are copied, and a link that went to a page goes to the copy of that page (to nothing, when that page is not in the new PDF). Bookmarks are not carried over, and the note says so.
const C = require('@cantoo/pdf-lib');
const { parseRange } = require('./ranges.cjs');
const N = C.PDFName.of;

class PagesError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const MAX_PARTS = 500, MAX_PAGES = 20000;

// The places links go to ([page, ...] arrays of /Dest and of a GoTo action): change(array, first item) says if it could be changed; a link that cannot go anywhere is taken off.
// Copying pages copies a page a link goes to as another page that is not in the document; so before the copy the first item is the number of the place in the copy, after it the new page.
function eachLink(doc, pages, change, numbers) {
  const context = doc.context;
  for (const page of pages) {
    const annots = page.node.Annots && page.node.Annots(); if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const annot = context.lookupMaybe(annots.get(i), C.PDFDict); if (!annot) continue;
      const action = context.lookupMaybe(annot.get(N('A')), C.PDFDict), goTo = action && String(action.get(N('S'))) === '/GoTo';
      for (const [holder, key] of [[annot, 'Dest'], ...(goTo ? [[action, 'D']] : [])]) {
        const array = context.lookupMaybe(holder.get(N(key)), C.PDFArray); if (!array || !array.size()) continue;
        const first = array.get(0);
        if (numbers ? first instanceof C.PDFNumber : first instanceof C.PDFRef) { if (!change(array, numbers ? first.asNumber() : first)) holder.delete(N(key)); }
      }
    }
  }
}
// Copies pages of source (positions from 0, in the order given, a position may come twice) to the end of target. rotate[k] turns the k-th copy a further quarter turns of 90 degrees. Returns { copied, bookmarks }
async function copyInto(target, source, indexes, rotate = []) {
  const sourcePages = source.getPages(), refs = new Map(sourcePages.map((page, number) => [page.ref.tag, number])), first = new Map();
  indexes.forEach((index, at) => { if (!first.has(index)) first.set(index, at); });
  // An annotation's /P names its page, and a form field's kids name other widgets, which name other pages: the copier would follow them and bring pages that were not chosen. /P is taken off for the copy and put back; the copies get the new page.
  const stripped = []; for (const page of sourcePages) { const annots = page.node.Annots && page.node.Annots(); if (!annots) continue; for (let i = 0; i < annots.size(); i++) { const annot = source.context.lookupMaybe(annots.get(i), C.PDFDict); if (annot && annot.has(N('P'))) { stripped.push([annot, annot.get(N('P'))]); annot.delete(N('P')); } } }
  const saved = [];   // (the places are put back in the source afterwards: the same document may be copied from again)
  eachLink(source, sourcePages, (array, ref) => { const index = refs.get(ref.tag); saved.push([array, ref]); array.set(0, C.PDFNumber.of(index !== undefined && first.has(index) ? first.get(index) : -1)); return true; }, false);
  let copied; try { copied = await target.copyPages(source, indexes); } finally { for (const [array, ref] of saved) array.set(0, ref); for (const [annot, value] of stripped) annot.set(N('P'), value); }
  for (const page of copied) { const annots = page.node.Annots && page.node.Annots(); if (!annots) continue; for (let i = 0; i < annots.size(); i++) { const annot = target.context.lookupMaybe(annots.get(i), C.PDFDict); if (annot) annot.set(N('P'), page.ref); } }
  eachLink(target, copied, (array, at) => { const page = copied[at]; if (!page) return false; array.set(0, page.ref); return true; }, true);
  copied.forEach((page, at) => { const turn = ((Number(rotate[at]) || 0) % 360 + 360) % 360; if (turn) page.setRotation(C.degrees((page.getRotation().angle + turn) % 360)); target.addPage(page); });
  return { copied, bookmarks: source.catalog.has(N('Outlines')) };
}
const rangeText = (indexes, total) => {   // [0,1,2,4] -> "1-3, 5"
  const parts = []; let start = null, last = null;
  for (const index of [...indexes].sort((a, b) => a - b)) { if (start === null) start = last = index; else if (index === last + 1) last = index; else { parts.push(start === last ? String(start + 1) : (start + 1) + '-' + (last + 1)); start = last = index; } }
  if (start !== null) parts.push(start === last ? String(start + 1) : (start + 1) + '-' + (last + 1));
  return parts.join(', ');
};
async function fresh(source) { const doc = await C.PDFDocument.create(); const title = source.getTitle?.(); if (title) doc.setTitle(title); const author = source.getAuthor?.(); if (author) doc.setAuthor(author); doc.setProducer('Leaf Book Library'); return doc; }
const damaged = listing => { if (listing && listing.declared > 0 && listing.declared !== listing.listed) throw new PagesError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the pages you chose might not be the ones you see. Repair the PDF first.'); };
const bookmarkNote = names => 'The bookmarks of ' + names + ' are not carried over.';

// Extract: options { pages: "1-3, 5" (empty: all), mode: 'one' | 'each' | 'every', every: N }
async function extractPages(doc, options = {}, listing = null) {
  damaged(listing);
  const total = doc.getPageCount(), chosen = parseRange(options.pages, total), mode = options.mode || 'one', parts = []; let bookmarks = false;
  if (mode === 'one') {
    const target = await fresh(doc), made = await copyInto(target, doc, chosen); bookmarks = made.bookmarks;
    const label = rangeText(chosen, total); parts.push({ suffix: chosen.length === total ? 'extracted' : chosen.length === 1 ? 'page ' + (chosen[0] + 1) : (label.length <= 40 ? 'pages ' + label : 'extract'), doc: target, pages: chosen.length });
  } else {
    const size = mode === 'each' ? 1 : Math.round(Number(options.every)); if (!Number.isInteger(size) || size < 1 || size > MAX_PAGES) throw new PagesError('Give how many pages go into each PDF (a whole number, 1 or more).');
    const groups = []; for (let at = 0; at < chosen.length; at += size) groups.push(chosen.slice(at, at + size));
    if (groups.length > MAX_PARTS) throw new PagesError('That would make ' + groups.length + ' PDFs. At most ' + MAX_PARTS + ' can be made at once: choose fewer pages or more pages for each.');
    if (groups.length < 2) throw new PagesError('All the pages fit into one PDF that way. Use One PDF of the pages instead.');
    for (const group of groups) { const target = await fresh(doc), made = await copyInto(target, doc, group); bookmarks = made.bookmarks; parts.push({ suffix: group.length === 1 ? 'page ' + (group[0] + 1) : (rangeText(group, total).length <= 40 ? 'pages ' + rangeText(group, total) : 'part ' + (parts.length + 1)), doc: target, pages: group.length }); }
  }
  return { parts, extracted: chosen.length, notes: bookmarks ? [bookmarkNote('the PDF')] : [] };
}

// Organize: options { arrangement: [{ from: page number from 1, turn: 0 | 90 | 180 | 270 }...] } the new PDF, page by page
async function organizePages(doc, options = {}, listing = null) {
  damaged(listing);
  const list = options.arrangement; if (!Array.isArray(list) || !list.length) throw new PagesError('The new order has no page in it.');
  if (list.length > MAX_PAGES) throw new PagesError('The new PDF would have more than ' + MAX_PAGES + ' pages.');
  const total = doc.getPageCount(), indexes = [], turns = [];
  for (const item of list) {
    const from = Math.round(Number(item?.from)), turn = Math.round(Number(item?.turn ?? 0));
    if (!Number.isInteger(from) || from < 1 || from > total) throw new PagesError('A page of the new order is not in this PDF (it has ' + total + ' pages).');
    if (![0, 90, 180, 270].includes(turn)) throw new PagesError('A page is turned by something other than a quarter turn.');
    indexes.push(from - 1); turns.push(turn);
  }
  const same = indexes.length === total && indexes.every((index, at) => index === at) && turns.every(turn => turn === 0);
  if (same) throw new PagesError('The pages are in the order they already have. Change something first.');
  const target = await fresh(doc), made = await copyInto(target, doc, indexes, turns);
  return { parts: [{ suffix: 'organized', doc: target, pages: indexes.length }], total: indexes.length, removed: Math.max(0, total - new Set(indexes).size), notes: made.bookmarks ? [bookmarkNote('the PDF')] : [] };
}

// Combine: parts [{ name, doc (loaded), pages: "1-3, 5" or "" }] in the order given -> one new PDF
async function combineDocuments(parts) {
  if (!Array.isArray(parts) || parts.length < 2) throw new PagesError('Choose at least two PDFs to put together.');
  const target = await C.PDFDocument.create(); target.setProducer('Leaf Book Library'); let pages = 0; const lost = [];
  for (const part of parts) {
    let chosen; try { chosen = parseRange(part.pages, part.doc.getPageCount()); } catch (error) { throw new PagesError('"' + part.name + '": ' + error.message); }
    pages += chosen.length; if (pages > MAX_PAGES) throw new PagesError('The new PDF would have more than ' + MAX_PAGES + ' pages.');
    const made = await copyInto(target, part.doc, chosen); if (made.bookmarks) lost.push('"' + part.name + '"');
  }
  return { parts: [{ suffix: 'combined', doc: target, pages }], total: pages, files: parts.length, notes: lost.length ? [bookmarkNote(lost.join(', '))] : [] };
}
module.exports = { extractPages, organizePages, combineDocuments, copyInto, rangeText, PagesError, MAX_PARTS };
