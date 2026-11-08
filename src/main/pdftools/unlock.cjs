'use strict';
// Unlock PDF: a protected PDF is opened (with the password it needs, or with none when it only limits printing, copying or changing) and saved as an ordinary PDF: no encryption dictionary, nothing left of the security handler.
// pdf-lib keeps the old cross-reference stream (and with it the name of the encryption dictionary) in a file that was opened with a password; those objects are swept away, or a viewer would try to decrypt the plain data again.
const C = require('@cantoo/pdf-lib');
const { gc } = require('./gc.cjs');
class UnlockError extends Error { constructor(message, code = 'bad') { super(message); this.name = 'ServiceError'; this.code = code; } }
const isEncryptedError = error => (C.EncryptedPDFError && error instanceof C.EncryptedPDFError) || /encrypted/i.test(String(error?.message));

// -> { doc, protectedBefore }
async function unlockDocument(raw, password = '') {
  let plain = null;
  try { plain = await C.PDFDocument.load(raw, { updateMetadata: false }); } catch (error) { if (!isEncryptedError(error)) throw new UnlockError('This PDF cannot be read (' + String(error?.message || 'it may be damaged').slice(0, 120) + ').'); }
  if (plain) return { doc: plain, protectedBefore: false };
  let doc;
  try { doc = await C.PDFDocument.load(raw, { password: String(password ?? ''), updateMetadata: false }); }
  catch (error) {
    const text = String(error?.message || '');
    if (/NEEDS PASSWORD/i.test(text)) throw new UnlockError('This PDF needs a password to open. Type it in the box and press Unlock again.', 'needs-password');
    if (/password incorrect|incorrect password|wrong password/i.test(text)) throw new UnlockError('The password is not right.', 'wrong-password');
    throw new UnlockError('This PDF cannot be unlocked (' + text.slice(0, 120) + ').');
  }
  try {   // (the trailer's own entries are not encrypted; a file with cross-reference streams loses its /Info and /ID when it is read with the password)
    const peek = await C.PDFDocument.load(raw, { ignoreEncryption: true, updateMetadata: false });
    for (const key of ['Info', 'ID']) if (!doc.context.trailerInfo[key] && peek.context.trailerInfo[key]) doc.context.trailerInfo[key] = peek.context.trailerInfo[key];
  } catch {}
  doc.context.trailerInfo.Encrypt = undefined; delete doc.context.trailerInfo.Encrypt;
  gc(doc);
  return { doc, protectedBefore: true };
}
module.exports = { unlockDocument, UnlockError };
