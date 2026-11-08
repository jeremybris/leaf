'use strict';
// The conversions that work on the bytes of one file and give the bytes of another: no window is needed, so this runs in a worker thread (worker.cjs) and in the tests. Each takes the file's bytes and returns { data: Buffer, notes: [text] }.
const { readDoc } = require('./doc-read.cjs');
const { readDocx } = require('./docx-read.cjs');
const { readEpub } = require('./epub-read.cjs');
const { writeEpub, writeEpubFromSections } = require('./epub-write.cjs');
const { writeDocx } = require('./docx-write.cjs');
const { writeRtf } = require('./rtf-write.cjs');
const { writeMobi } = require('./mobi-write.cjs');
const { epubToKepub, kepubToEpub } = require('./kepub.cjs');
const { docText } = require('./docmodel.cjs');

class ConvertError extends Error { constructor(message) { super(message); this.name = 'ConvertError'; } }

const nameOfError = error => (error && error.message) || 'The file could not be converted.';
function guard(label, work) {
  try { return work(); } catch (error) {
    if (error && /Error$/.test(error.name || '') && error.name !== 'RangeError' && error.name !== 'TypeError' && error.name !== 'ReferenceError' && error.name !== 'SyntaxError') throw error;
    throw new ConvertError(label + ' could not be read (' + nameOfError(error) + ').');
  }
}
const text = doc => { if (!docText(doc).trim()) throw new ConvertError('There is no text in this file.'); return doc; };

// What a conversion says on the side (a reader that left something out puts a sentence in doc.notes): it goes to the person with the result.
const fromDocument = (label, read, write) => input => { const doc = text(guard(label, () => read(input))); return { data: write(doc), notes: [...(doc.notes || [])] }; };
const toKepub = doc => epubToKepub(writeEpub(doc)).data;

const BYTES = {
  'doc-epub': fromDocument('The Word document', readDoc, writeEpub),
  'doc-kepub': fromDocument('The Word document', readDoc, toKepub),
  'docx-epub': fromDocument('The Word document', readDocx, writeEpub),
  'docx-kepub': fromDocument('The Word document', readDocx, toKepub),
  'epub-doc': fromDocument('The EPUB', readEpub, writeRtf),
  'epub-docx': fromDocument('The EPUB', readEpub, writeDocx),
  'kepub-doc': fromDocument('The KEPUB', readEpub, writeRtf),
  'kepub-docx': fromDocument('The KEPUB', readEpub, writeDocx),
  'epub-kepub': input => { const out = guard('The EPUB', () => epubToKepub(input)); return { data: out.data, notes: [...(out.notes || []), ...(out.changed ? [] : ['This book has no text documents to wrap.'])] }; },
  'kepub-epub': input => { const out = guard('The KEPUB', () => kepubToEpub(input)); return { data: out.data, notes: [...(out.notes || [])] }; },
  'kepub-mobi': fromDocument('The KEPUB', readEpub, writeMobi),
};

// A MOBI that the window has read: { meta, sections: [{ title, html }], toc, cover, resources: [{ name, type, data }] } becomes a KEPUB.
function packageToKepub(pack) {
  if (!pack || !Array.isArray(pack.sections) || !pack.sections.some(section => String(section.html || '').replace(/<[^>]*>/g, '').trim())) throw new ConvertError('There is no text in this file.');
  const epub = writeEpubFromSections({ meta: pack.meta || {}, sections: pack.sections, resources: pack.resources || [], toc: pack.toc || [], cover: pack.cover || '' });
  return { data: epubToKepub(epub).data, notes: [] };
}

function convertBytes(id, input) {
  const run = BYTES[id];
  if (!run) throw new ConvertError('This conversion is not made from bytes.');
  if (!Buffer.isBuffer(input) || !input.length) throw new ConvertError('The file is empty.');
  return run(input);
}

module.exports = { convertBytes, packageToKepub, ConvertError, BYTES };
