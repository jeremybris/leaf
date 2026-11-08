'use strict';
// What the Convert tab (Settings) can convert, and how the results are named. A conversion goes from one format to another; "engine" says where the work is done: 'bytes' (a worker thread of the program reads the file and writes the result), 'pages' (the window
// makes the pictures of a PDF, or turns pictures into PNG when a PDF cannot hold them as they are, and the program writes the CBZ, the folder of pictures or the PDF), 'package' (the window reads a MOBI and hands over its text and pictures; the program writes the EPUB).
const path = require('node:path');

const FORMATS = {
  doc: { label: 'Word 97-2003 (.doc)', extensions: ['.doc'] },
  docx: { label: 'Word (.docx)', extensions: ['.docx'] },
  epub: { label: 'EPUB (.epub)', extensions: ['.epub'] },
  kepub: { label: 'KEPUB (Kobo)', extensions: ['.kepub.epub', '.kepub'] },
  mobi: { label: 'MOBI (.mobi)', extensions: ['.mobi'] },
  pdf: { label: 'PDF (.pdf)', extensions: ['.pdf'] },
  cbz: { label: 'Comic archive (.cbz)', extensions: ['.cbz'] },
  images: { label: 'Pictures (.jpg, .png, ...)', extensions: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif'] },
};
const OUTPUT_EXTENSIONS = { doc: '.doc', docx: '.docx', epub: '.epub', kepub: '.kepub.epub', mobi: '.mobi', pdf: '.pdf', cbz: '.cbz' };

// The sixteen conversions, in the order of the menus.
const CONVERSIONS = [
  { from: 'doc', to: 'epub', engine: 'bytes', note: 'The text and its paragraphs and tables are converted; pictures and fonts of a .doc file are not read.' },
  { from: 'doc', to: 'kepub', engine: 'bytes', note: 'The text and its paragraphs and tables are converted; pictures and fonts of a .doc file are not read.' },
  { from: 'docx', to: 'epub', engine: 'bytes' },
  { from: 'docx', to: 'kepub', engine: 'bytes' },
  { from: 'epub', to: 'doc', engine: 'bytes', note: 'Written as Rich Text with the extension .doc: Word, WordPad and LibreOffice open it as a Word document.' },
  { from: 'epub', to: 'docx', engine: 'bytes' },
  { from: 'epub', to: 'kepub', engine: 'bytes' },
  { from: 'kepub', to: 'doc', engine: 'bytes', note: 'Written as Rich Text with the extension .doc: Word, WordPad and LibreOffice open it as a Word document.' },
  { from: 'kepub', to: 'docx', engine: 'bytes' },
  { from: 'kepub', to: 'epub', engine: 'bytes' },
  { from: 'kepub', to: 'mobi', engine: 'bytes', note: 'A plain MOBI 6 file (no KF8 part): it opens in Kindle apps, Calibre and Leaf.' },
  { from: 'mobi', to: 'kepub', engine: 'package' },
  { from: 'pdf', to: 'cbz', engine: 'pages', options: ['dpi', 'imageFormat'] },
  { from: 'pdf', to: 'images', engine: 'pages', options: ['dpi', 'imageFormat'] },
  { from: 'cbz', to: 'pdf', engine: 'pages', options: ['pageSize'] },
  { from: 'images', to: 'pdf', engine: 'pages', options: ['pageSize', 'combine'] },
].map(entry => ({ id: entry.from + '-' + entry.to, ...entry, options: entry.options || [] }));
const byId = new Map(CONVERSIONS.map(entry => [entry.id, entry]));

const OPTIONS = {
  dpi: { values: [100, 150, 200, 300], default: 150 },
  imageFormat: { values: ['jpeg', 'png'], default: 'jpeg' },
  pageSize: { values: ['image', 'a4', 'letter'], default: 'image' },
  combine: { values: [true, false], default: true },
  kepubName: { values: ['kepub.epub', 'kepub'], default: 'kepub.epub' },
};

function describe() {
  return {
    formats: Object.fromEntries(Object.entries(FORMATS).map(([id, format]) => [id, { label: format.label, extensions: format.extensions }])),
    conversions: CONVERSIONS.map(({ id, from, to, engine, note, options }) => ({ id, from, to, engine, note: note || '', options })),
    options: OPTIONS,
  };
}

// Options as they are used: only the ones the conversion has, each one of its allowed values (or the default).
function cleanOptions(conversion, given = {}) {
  const out = {};
  for (const name of [...conversion.options, ...(conversion.to === 'kepub' ? ['kepubName'] : [])]) {
    const spec = OPTIONS[name], value = given && Object.prototype.hasOwnProperty.call(given, name) ? given[name] : spec.default;
    out[name] = spec.values.includes(value) ? value : spec.default;
  }
  return out;
}

const lowerExt = name => String(name).toLowerCase();
// The format a file name belongs to for a conversion that starts from `from` (kepub: .kepub.epub or .kepub), or '' when it does not belong.
function formatOfName(name, from) {
  const lower = lowerExt(name);
  const format = FORMATS[from];
  if (!format) return '';
  return format.extensions.some(ext => lower.endsWith(ext)) ? from : '';
}
// The name without its extension (a .kepub.epub loses both).
function baseName(name, from) {
  const text = String(name), lower = lowerExt(text), ext = (FORMATS[from] ? FORMATS[from].extensions : []).find(candidate => lower.endsWith(candidate));
  return ext ? text.slice(0, text.length - ext.length) : path.parse(text).name;
}
function outputExtension(to, options) { return to === 'kepub' && options.kepubName === 'kepub' ? '.kepub' : OUTPUT_EXTENSIONS[to] || ''; }

module.exports = { FORMATS, CONVERSIONS, OPTIONS, describe, cleanOptions, formatOfName, baseName, outputExtension, conversionById: id => byId.get(id) || null };
