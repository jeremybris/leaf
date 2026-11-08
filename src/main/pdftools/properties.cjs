'use strict';
// Set properties: the title, author, subject, keywords, creator and producer of the PDF. A field that is given is set (an empty one takes the property away); a field that is not given is left as it is.
// The XMP details (a second copy of the same facts that some readers prefer) are taken out unless asked to stay, so that they cannot say something else.
const C = require('@cantoo/pdf-lib');
const { gc } = require('./gc.cjs');
const N = C.PDFName.of;

class PropertiesError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const FIELDS = { title: ['Title', 1000], author: ['Author', 1000], subject: ['Subject', 2000], keywords: ['Keywords', 4000], creator: ['Creator', 1000], producer: ['Producer', 1000] };
const clean = text => String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n').trim();

function setProperties(doc, options = {}) {
  const given = Object.keys(FIELDS).filter(key => options[key] !== undefined && options[key] !== null);
  if (!given.length) throw new PropertiesError('Change at least one property.');
  const values = {};
  for (const key of given) {
    const [, limit] = FIELDS[key], text = clean(options[key]);
    if (typeof options[key] !== 'string') throw new PropertiesError('The ' + key + ' must be text.');
    if (text.length > limit) throw new PropertiesError('The ' + key + ' is too long (' + limit + ' letters at most).');
    values[key] = text;
  }
  const info = doc.getInfoDict(); let set = 0, removed = 0;
  for (const key of given) {
    const pdfKey = N(FIELDS[key][0]);
    if (values[key]) { info.set(pdfKey, C.PDFHexString.fromText(values[key])); set++; }
    else if (info.has(pdfKey)) { info.delete(pdfKey); removed++; }
  }
  let xmp = false;
  if (options.keepXmp !== true && doc.catalog.has(N('Metadata'))) { doc.catalog.delete(N('Metadata')); xmp = true; }
  gc(doc);
  return { set, removed, xmp, notes: xmp ? ['The XMP details of the PDF (a second copy of these facts, with some more) were taken out, so that no reader shows an older title or author.'] : [] };
}
module.exports = { setProperties, FIELDS, PropertiesError };
