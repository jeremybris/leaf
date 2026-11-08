'use strict';
// Link: clickable places drawn on the pages, each going to a web address (or an email address) or to a page of the PDF. The places are given as boxes on the page as it is shown (from the top left); a link is an annotation without a frame.
const C = require('@cantoo/pdf-lib');
const stamp = require('./stamp.cjs');
const N = C.PDFName.of;

class LinkError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const SCHEMES = /^(https?|mailto|tel):/i;
// What the person typed as the address -> the address a link can hold (only ASCII, with a scheme that is safe to open)
function addressOf(text) {
  let address = String(text ?? '').trim(); if (!address) throw new LinkError('Type the address the link goes to.');
  if (address.length > 2000) throw new LinkError('The address is too long.');
  if (/^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(address) && !SCHEMES.test(address)) throw new LinkError('Only web addresses (http, https), email addresses (mailto) and phone numbers (tel) can be used.');
  if (!SCHEMES.test(address)) address = /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(address) ? 'mailto:' + address : 'https://' + address.replace(/^\/+/, '');
  const rest = address.replace(/^(https?:\/*|mailto:|tel:)/i, ''); if (!rest || (/^https?:/i.test(address) && !/^https?:\/\/[^/?#]/i.test(address))) throw new LinkError('Type the address the link goes to.');   // (a scheme alone, or no host after it, goes nowhere)
  if (/[\u0000-\u001f\u007f\s]/.test(address)) throw new LinkError('The address has a space or a control character in it.');
  try { address = address.replace(/[^!-~]/g, ch => encodeURIComponent(ch)); } catch { throw new LinkError('The address is not valid.'); }
  address = address.replace(/[()\\]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());   // (a bracket or a backslash would end or change the PDF string the address is written in)
  return address;
}
function addLinks(doc, options = {}, listing = null) {
  if (listing && listing.declared > 0 && listing.declared !== listing.listed) throw new LinkError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the links would not match the pages you see. Repair the PDF first.');
  const pages = doc.getPages(), list = options.boxes; if (!Array.isArray(list) || !list.length) throw new LinkError('Choose the places first.'); if (list.length > 500) throw new LinkError('Too many places (500 at most).');
  const target = options.target === 'page' ? 'page' : 'url'; let address = '', destination = null;
  if (target === 'url') address = addressOf(options.url);
  else { const number = Math.round(Number(options.page)); if (!Number.isInteger(number) || number < 1 || number > pages.length) throw new LinkError('The page the link goes to must be from 1 to ' + pages.length + '.'); destination = pages[number - 1].ref; }
  const context = doc.context, touched = new Set();
  for (const box of list) {
    const index = Math.round(Number(box?.page)), r = box?.rect; if (!Number.isInteger(index) || index < 0 || index >= pages.length || !Array.isArray(r) || r.length !== 4 || !r.every(Number.isFinite)) throw new LinkError('A place is not valid.');
    const page = pages[index], info = stamp.displayInfo(page), x0 = Math.max(0, Math.min(r[0], r[2])), x1 = Math.min(info.w, Math.max(r[0], r[2])), top = Math.max(0, Math.min(r[1], r[3])), bottom = Math.min(info.h, Math.max(r[1], r[3]));
    if (x1 - x0 < 2 || bottom - top < 2) throw new LinkError('A place is too small (it must be at least 2 points each way and on the page).');
    // display space (from the bottom left of the page as shown) -> the page's own space
    const [a, b, c, d, e, f] = info.m, corners = [[x0, info.h - bottom], [x1, info.h - bottom], [x0, info.h - top], [x1, info.h - top]].map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]), xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
    const annotation = context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], Border: [0, 0, 0], F: 4, P: page.ref });
    annotation.set(N('A'), target === 'url' ? context.obj({ S: 'URI', URI: C.PDFString.of(address) }) : context.obj({ S: 'GoTo', D: [destination, 'Fit'] }));
    const ref = context.register(annotation), existing = page.node.lookupMaybe(N('Annots'), C.PDFArray);
    if (existing) existing.push(ref); else page.node.set(N('Annots'), context.obj([ref]));
    touched.add(String(page.ref));
  }
  return { added: list.length, pages: touched.size, address, notes: [] };
}
module.exports = { addLinks, addressOf, LinkError };
