'use strict';
// Export Text (the first item of the reader's ⓘ menu): the words of the page on screen, or of both pages of a two-page layout, saved as a text file in the folder of the book. The file is named
// after the book and the page number(s): "Moby Dick 12.txt", "Moby Dick 12-13.txt". The words are read in the window, by the routine that reads the text of a page for a summary; this module names
// the file, never lets one take the place of a file that is already there, and finds the files a book has, so that the window can show the button that opens their folder.
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path');
const markedUp = require('./marked-up-copies.cjs');

const BOM = String.fromCharCode(0xFEFF), MAX_NAME = 240;
// A page as the reader shows it: its number, or lowercase roman numerals for the pages before page 1; "p" and the place in the file for a page that the book numbers in another way (a cover, an appendix).
// Nothing else is a part of a file name here, so a name that was made here can be told from most other text files.
const LABEL = '(?:[0-9]{1,7}|[ivxlcdm]{1,12}|p[0-9]{1,7})', SPEC = new RegExp('^' + LABEL + '(?:-' + LABEL + ')?$', 'i'), ONE = new RegExp('^' + LABEL + '$', 'i');

// "12" for one page, "12-13" for two; null when a page is not a page number.
function pageSpec(first, last = first) {
  const a = String(first ?? '').trim(), b = String(last ?? '').trim();
  if (!ONE.test(a) || !ONE.test(b)) return null;
  return a.toLowerCase() === b.toLowerCase() ? a : a + '-' + b;
}
// The book's name: the name of its file, without the kind of file it is. A marked up copy ("Dune (with pen markings).pdf", "Dune (with annotations).epub") stands in for its original in the library,
// so it is named after the original: the book and its copy share their text files.
function baseNameOf(book) {
  const file = path.basename(String(book?.path || ''));
  return path.parse(markedUp.originalNameOfCopy(file) || file).name;
}
// The name of the text file of one page or two, or null when the book has no name to give it or the name would be too long for a file.
function exportFileName(book, first, last = first) {
  const base = baseNameOf(book), spec = pageSpec(first, last);
  if (!base || !spec) return null;
  const name = base + ' ' + spec + '.txt';
  return name.length > MAX_NAME ? null : name;
}
const exportFilePath = (book, name) => path.join(path.dirname(String(book.path)), name);
const asFileText = text => BOM + String(text).replace(/\r\n?|\n/g, '\r\n').trimEnd() + '\r\n';
const takenError = name => 'The text file already exists: ' + name;
// What the person is told when the file cannot be written: the reasons that are the person's to put right in plain words, any other as the system gives it.
const REASONS = { EPERM: 'Leaf is not allowed to write in the folder of this book', EACCES: 'Leaf is not allowed to write in the folder of this book', EROFS: 'the folder of this book cannot be written to', ENOSPC: 'the disk is full', ENAMETOOLONG: 'the name of the file is too long for this folder' };
const notSaved = error => ({ ok: false, code: 'write', error: 'The text file could not be saved: ' + (REASONS[error?.code] || error?.message || 'unknown error') + '.' });

// The text file of these pages: where it would be and whether it is there already.
async function planExport(book, first, last) {
  const name = exportFileName(book, first, last);
  if (!name) return null;
  const file = exportFilePath(book, name);
  let exists = false;
  try { await fsp.lstat(file); exists = true; } catch { exists = false; }
  return { name, file, exists };
}

// Writes the text file. The file is made new: a name that is taken (by a file, a folder or a link) is never written over ({ code: 'exists' }), however the check before it came out.
async function writeExport(book, first, last, text) {
  const name = exportFileName(book, first, last);
  if (!name) return { ok: false, code: 'name', error: 'This page cannot be given a file name.' };
  if (!String(text ?? '').trim()) return { ok: false, code: 'empty', error: 'There is no text on this page.' };
  const file = exportFilePath(book, name);
  try { await fsp.lstat(file); return { ok: false, code: 'exists', name, error: takenError(name) }; } catch {}
  let handle = null;
  try { handle = await fsp.open(file, 'wx'); }
  catch (error) {
    if (error?.code === 'EEXIST') return { ok: false, code: 'exists', name, error: takenError(name) };
    if (error?.code === 'ENOENT') return { ok: false, code: 'folder', error: 'The folder of this book is no longer available.' };
    return notSaved(error);
  }
  try { await handle.writeFile(asFileText(text), 'utf8'); await handle.close(); handle = null; }
  catch (error) {
    try { await handle?.close(); } catch {}
    await fsp.rm(file, { force: true }).catch(() => {});
    return notSaved(error);
  }
  return { ok: true, name, file };
}

// The text files this book has in its folder, the newest first: [{ name, modified }].
async function listExports(book) {
  const folder = path.dirname(String(book?.path || '')), base = baseNameOf(book), head = (base + ' ').toLowerCase();
  if (!base) return [];
  let names = [];
  try { names = await fsp.readdir(folder); } catch { return []; }
  const found = [];
  for (const name of names) {
    // (the start of the name is compared in lower case over as many characters as the book's name has, never by the length of a lower-cased copy: "İ" is one character and two once lower-cased)
    if (name.slice(0, base.length + 1).toLowerCase() !== head || !name.toLowerCase().endsWith('.txt') || !SPEC.test(name.slice(base.length + 1, name.length - 4))) continue;
    try { const stat = await fsp.stat(path.join(folder, name)); if (stat.isFile()) found.push({ name, modified: stat.mtimeMs }); } catch {}
  }
  return found.sort((a, b) => b.modified - a.modified || (a.name < b.name ? -1 : 1)).slice(0, 200);
}

module.exports = { pageSpec, exportFileName, exportFilePath, asFileText, planExport, writeExport, listExports, baseNameOf, BOM, MAX_NAME, SPEC };
