'use strict';
// Is there a security handler (an encryption dictionary) among the objects of a document that was read? A file whose trailer was cut off has no /Encrypt there and loads as if it were plain, but its streams are still ciphertext;
// the dictionary itself (/Filter /Standard with /O and /U) is in the file. Such a file must be unlocked, not edited or repaired.
const C = require('@cantoo/pdf-lib');
const N = C.PDFName.of;
function hasSecurityHandler(doc) {
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof C.PDFDict && !(object instanceof C.PDFStream) && object.lookup(N('Filter')) === N('Standard') && object.has(N('O')) && object.has(N('U'))) return true;
  return false;
}
module.exports = { hasSecurityHandler };
