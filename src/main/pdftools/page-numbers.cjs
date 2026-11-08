'use strict';
// Page Numbers: a number on every page chosen (or a "Page 3 of 10"), at one of six places, in a standard font, as a mark that is not part of the page's content (an Artifact, so a screen reader skips it).
const C = require('@cantoo/pdf-lib');
const stamp = require('./stamp.cjs');
const { parseRange } = require('./ranges.cjs');
const MM = 72 / 25.4;
class NumberError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const FORMATS = { number: p => String(p.n), page: p => 'Page ' + p.n, pageOf: p => 'Page ' + p.n + ' of ' + p.total, slash: p => p.n + ' / ' + p.total, dash: p => '- ' + p.n + ' -' };
const POSITIONS = ['bottom-center', 'bottom-left', 'bottom-right', 'top-center', 'top-left', 'top-right'];
const COLORS = { black: '0 g', gray: '0.35 g', blue: '0.1 0.2 0.7 rg', red: '0.7 0.1 0.1 rg' };
const escape = text => text.replace(/[\\()]/g, match => '\\' + match);

async function addPageNumbers(doc, options = {}, listing = null) {
  if (listing && listing.declared > 0 && listing.declared !== listing.listed) throw new NumberError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the numbers would not match the pages you see. Repair the PDF first.');
  const format = FORMATS[options.format || 'number'], position = options.position || 'bottom-center';
  if (!format) throw new NumberError('This way of writing the numbers is not known.');
  if (!POSITIONS.includes(position)) throw new NumberError('This place for the numbers is not known.');
  const start = Math.round(Number(options.start ?? 1)), size = Number(options.size ?? 10), margin = Number(options.margin ?? 12) * MM;   // (points; each page divides them by its own unit)
  if (!Number.isFinite(start) || start < -9999 || start > 99999) throw new NumberError('The first number must be a whole number.');
  if (!Number.isFinite(size) || size < 4 || size > 72) throw new NumberError('The size of the numbers must be between 4 and 72 points.');
  if (!Number.isFinite(margin) || margin < 0 || margin > 300 * MM) throw new NumberError('The distance from the edge must be between 0 and 300 millimetres.');
  const pages = doc.getPages(), firsts = stamp.firstOccurrences(pages), chosen = parseRange(options.pages, pages.length).filter(index => firsts.has(index) && !(options.skipFirst && index === 0));
  if (!chosen.length) throw new NumberError('No page is left to number.');
  for (const page of pages) stamp.removeMarks(doc, page, 'PageNumber');   // (numbers this program wrote before are replaced, not doubled)
  const font = await doc.embedFont(C.StandardFonts.Helvetica), color = COLORS[options.color || 'black'] || COLORS.black, total = start + chosen.length - 1;
  const [vertical, horizontal] = position.split('-');
  chosen.forEach((index, order) => {
    const page = pages[index], info = stamp.displayInfo(page), unit = stamp.unitOf(page), text = format({ n: start + order, total }), fontSize = size / unit, edge = margin / unit, width = font.widthOfTextAtSize(text, fontSize);
    const x = horizontal === 'left' ? edge : horizontal === 'right' ? info.w - edge - width : (info.w - width) / 2;
    const y = vertical === 'bottom' ? edge : info.h - edge - fontSize * 0.72;
    stamp.addMark(doc, page, { kind: 'PageNumber', id: 'pagenumber', subtype: vertical === 'bottom' ? 'Footer' : 'Header', body: `${color}\nBT /LeafPN ${stamp.num(fontSize)} Tf ${stamp.num(x)} ${stamp.num(y)} Td (${escape(text)}) Tj ET`, resources: { Font: { LeafPN: font.ref } } });
  });
  return { numbered: chosen.length, notes: [] };
}
module.exports = { addPageNumbers, FORMATS, POSITIONS, COLORS };
