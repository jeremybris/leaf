// What PDF.js leaves out when pictures are put into a book (Edit > Insert Pages, 1.9.15). extractPages with the book AND the pictures' PDF is a merge of two files: PDF.js then keeps neither the page labels of the book
// (the numbers printed on its pages: i, ii, 1, 2...) nor the strings of its Info dictionary (Title, Author, Subject, Keywords), which it keeps when only the one book is changed (Delete Pages, Move Pages).
// This puts them back with an incremental update: a few objects and a new cross-reference stream added after the end of the PDF that PDF.js wrote (its bytes are not touched), the way a PDF is saved over itself.
// It only goes on a PDF whose last cross-reference is an uncompressed stream with the Catalog and the Info as plain objects, which is what PDF.js writes; for anything else it does nothing (null) and the book is as PDF.js made it.
const decoder = new TextDecoder('latin1');
const encoder = new TextEncoder();
export const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords'];
const MAX_TEXT = 2000;

// A text for the PDF: plain ASCII in parentheses, anything else as UTF-16BE (with its byte order mark) in hex.
export function pdfTextString(value) {
  const text = String(value ?? '').normalize('NFC').slice(0, MAX_TEXT);
  if (/^[\x20-\x7e]*$/.test(text)) return '(' + text.replace(/[\\()]/g, match => '\\' + match) + ')';
  let hex = 'FEFF'; for (let at = 0; at < text.length; at++) hex += text.charCodeAt(at).toString(16).toUpperCase().padStart(4, '0');
  return '<' + hex + '>';
}

// The labels of the new book: the labels of the book as it was, with an empty label for each page that was put in front of `before` (1 to total + 1). null when the book has no labels.
export function insertLabels(labels, before, count) {
  if (!Array.isArray(labels) || !labels.length) return null;
  const at = Math.max(0, Math.min(labels.length, Math.floor(Number(before) || 1) - 1));
  return [...labels.slice(0, at).map(label => String(label ?? '')), ...Array.from({ length: Math.max(0, Math.floor(Number(count) || 0)) }, () => ''), ...labels.slice(at).map(label => String(label ?? ''))];
}

// "/PageLabels" for these labels, one by one: each is the prefix of a label with no number of its own (a page is "iv" or "12" or "" exactly as before); pages in a row with the same label share one entry.
export function labelsDictionary(labels) {
  const entries = []; let last = null;
  labels.forEach((label, index) => { const text = String(label ?? ''); if (index === 0 || text !== last) entries.push(index + ' << /P ' + pdfTextString(text) + ' >>'); last = text; });
  return '<< /Nums [' + entries.join(' ') + '] >>';
}

// The last cross-reference of the PDF: { at (where it starts), root, info (0 when none), size, prev (the /Prev of it, 0 when none), offsets (object number -> byte offset) } or null when it is not an uncompressed stream (partial: it may name only some of the objects, as an update does).
export function readLastXref(bytes, { partial = false } = {}) {
  const tail = decoder.decode(bytes.subarray(Math.max(0, bytes.length - 2048)));
  const start = /startxref\s+(\d+)\s*(?:%%EOF)?\s*$/.exec(tail); if (!start) return null;
  const at = Number(start[1]); if (!(at > 0 && at < bytes.length)) return null;
  const head = decoder.decode(bytes.subarray(at, Math.min(bytes.length, at + 4096)));
  const match = /^(\d+)\s+0\s+obj\s*<<(.*?)\/Length\s+(\d+)\s*>>\s*stream\r?\n/s.exec(head); if (!match) return null;
  const dictionary = match[2];
  if (!/\/Type\s*\/XRef\b/.test(dictionary) || /\/Filter\b|\/DecodeParms\b/.test(dictionary)) return null;
  const size = /\/Size\s+(\d+)/.exec(dictionary), root = /\/Root\s+(\d+)\s+0\s+R/.exec(dictionary), info = /\/Info\s+(\d+)\s+0\s+R/.exec(dictionary), widths = /\/W\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(dictionary), index = /\/Index\s*\[([\d\s]+)\]/.exec(dictionary);
  if (!size || !root || !widths) return null;
  const [w0, w1, w2] = [Number(widths[1]), Number(widths[2]), Number(widths[3])], width = w0 + w1 + w2, length = Number(match[3]), from = at + match[0].length;
  if (!(width > 0) || from + length > bytes.length) return null;
  const sections = index ? index[1].trim().split(/\s+/).map(Number) : [0, Number(size[1])]; if (sections.length % 2) return null;
  const read = (offset, count) => { let value = 0; for (let k = 0; k < count; k++) value = value * 256 + bytes[offset + k]; return value; };
  const offsets = new Map(), compressed = new Set(); let cursor = from;
  for (let part = 0; part < sections.length; part += 2) for (let n = 0; n < sections[part + 1]; n++) {
    if (cursor + width > from + length) return null;
    const type = w0 ? read(cursor, w0) : 1, number = sections[part] + n;
    if (type === 1) offsets.set(number, read(cursor + w0, w1)); else if (type === 2) compressed.add(number);
    cursor += width;
  }
  const rootNumber = Number(root[1]), infoNumber = info ? Number(info[1]) : 0;
  if (compressed.has(rootNumber) || (infoNumber && compressed.has(infoNumber))) return null;
  if (!partial && (!offsets.has(rootNumber) || (infoNumber && !offsets.has(infoNumber)))) return null;
  const prev = /\/Prev\s+(\d+)/.exec(dictionary);
  return { at, root: rootNumber, info: infoNumber, size: Number(size[1]), prev: prev ? Number(prev[1]) : 0, offsets };
}

// The dictionary of the plain object `number` of the PDF: { dictionary: '<< ... >>' } or null.
function readObject(bytes, offset, number) {
  const text = decoder.decode(bytes.subarray(offset, Math.min(bytes.length, offset + 262144)));
  const match = new RegExp('^' + number + '\\s+0\\s+obj\\s*(<<.*?>>)\\s*endobj', 's').exec(text);
  return match ? { dictionary: match[1] } : null;
}

// the dictionary with more entries (text) before its closing >>
const withEntries = (dictionary, entries) => dictionary.replace(/>>\s*$/, '').trimEnd() + ' ' + entries + ' >>';

// bytes: the PDF PDF.js wrote. data: { info: { Title, Author, Subject, Keywords } or null, labels: [one label per page] or null }. -> the PDF with the update added after it, or null when there is nothing to put back or it cannot be done.
export function appendDocumentData(bytes, data) {
  const entries = INFO_KEYS.filter(key => typeof data?.info?.[key] === 'string' && data.info[key].trim()).map(key => '/' + key + ' ' + pdfTextString(data.info[key])).join(' ');
  const labels = Array.isArray(data?.labels) && data.labels.some(label => String(label ?? '').length) ? data.labels : null;
  if (!entries && !labels) return null;
  const xref = readLastXref(bytes); if (!xref) return null;
  const root = readObject(bytes, xref.offsets.get(xref.root), xref.root); if (!root || !/\/Type\s*\/Catalog\b/.test(root.dictionary)) return null;
  const info = xref.info ? readObject(bytes, xref.offsets.get(xref.info), xref.info) : { dictionary: '<< >>' }; if (!info) return null;
  const objects = [];   // [number, text]
  if (labels && !/\/PageLabels\b/.test(root.dictionary)) objects.push([xref.root, withEntries(root.dictionary, '/PageLabels ' + labelsDictionary(labels))]);
  const missing = INFO_KEYS.filter(key => !new RegExp('/' + key + '\\b').test(info.dictionary));
  const infoEntries = entries ? INFO_KEYS.filter(key => missing.includes(key) && typeof data.info[key] === 'string' && data.info[key].trim()).map(key => '/' + key + ' ' + pdfTextString(data.info[key])).join(' ') : '';
  let next = xref.size, infoNumber = xref.info;
  if (infoEntries) { if (!infoNumber) infoNumber = next++; objects.push([infoNumber, withEntries(info.dictionary, infoEntries)]); }
  if (!objects.length) return null;
  const xrefNumber = next++, parts = []; let length = bytes.length;
  const put = text => { const chunk = encoder.encode(text); parts.push(chunk); length += chunk.length; };
  if (bytes[bytes.length - 1] !== 0x0a) put('\n');
  const placed = [];
  for (const [number, dictionary] of objects) { placed.push([number, length]); put(number + ' 0 obj\n' + dictionary + '\nendobj\n'); }
  placed.sort((a, b) => a[0] - b[0]);
  const xrefAt = length, rows = [...placed, [xrefNumber, xrefAt]];
  const stream = new Uint8Array(rows.length * 7); rows.forEach(([, offset], row) => { const at = row * 7; stream[at] = 1; stream[at + 1] = (offset >>> 24) & 255; stream[at + 2] = (offset >>> 16) & 255; stream[at + 3] = (offset >>> 8) & 255; stream[at + 4] = offset & 255; stream[at + 5] = 0; stream[at + 6] = 0; });
  put(xrefNumber + ' 0 obj\n<< /Type /XRef /Size ' + next + ' /Root ' + xref.root + ' 0 R' + (infoNumber ? ' /Info ' + infoNumber + ' 0 R' : '') + ' /Prev ' + xref.at + ' /Index [' + rows.map(([number]) => number + ' 1').join(' ') + '] /W [1 4 2] /Length ' + stream.length + ' >>\nstream\n');
  parts.push(stream); length += stream.length;
  put('\nendstream\nendobj\nstartxref\n' + xrefAt + '\n%%EOF\n');
  const out = new Uint8Array(length); out.set(bytes, 0); let at = bytes.length; for (const chunk of parts) { out.set(chunk, at); at += chunk.length; }
  return checkAppended(out, bytes.length) ? out : null;
}

// Does the new end of the PDF hold together: startxref leads to a cross-reference stream, /Prev leads to the one that was there, and every object it names is where it says?
export function checkAppended(patched, originalLength) {
  const xref = readLastXref(patched, { partial: true }); if (!xref || xref.at < originalLength) return false;
  const before = readLastXref(patched.subarray(0, originalLength)); if (!before || before.at !== xref.prev) return false;
  for (const [number, offset] of xref.offsets) if (offset < originalLength || !decoder.decode(patched.subarray(offset, offset + 24)).startsWith(number + ' 0 obj')) return false;
  return xref.offsets.size > 0;
}