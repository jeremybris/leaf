'use strict';
// The marked up copy of an annotated text book, and what it carries. When a reader annotates an EPUB, KEPUB, MOBI, AZW3, AZW
// or FB2 book, Leaf writes a copy of the file beside it ("<name> (with annotations).epub", see marked-up-copies.cjs) and
// leaves the original untouched; the copy stands in for the original in the library, and the annotations are kept with
// it as well as in the library's records, so the copy carries its markings wherever it goes:
//   - an EPUB or KEPUB is a zip, so the annotations go inside it, as the file META-INF/leaf-annotations.json (readers
//     ignore files in META-INF they do not know; the book's own files are not touched, and the mimetype entry stays
//     first and stored);
//   - a MOBI, AZW3, AZW or FB2 cannot hold such a file, so the annotations go beside the copy, in
//     "<copy name>.annotations.json".
// The same annotations are found again from the copy when it turns up in a library without a record of them.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');

const TEXT_FORMATS = new Set(['EPUB', 'KEPUB', 'MOBI', 'AZW3', 'AZW', 'FB2']);
const ZIP_FORMATS = new Set(['EPUB', 'KEPUB']);
const ANNOTATIONS_ENTRY = 'META-INF/leaf-annotations.json';
const COLORS = new Set(['teal', 'green', 'olive', 'amber', 'purple']);
const MAX_ANNOTATIONS = 500;

const isTextFormat = format => TEXT_FORMATS.has(String(format || '').toUpperCase());
const isZipFormat = format => ZIP_FORMATS.has(String(format || '').toUpperCase());
const sidecarPathFor = copyPath => copyPath + '.annotations.json';
// The format a file's name says it is (".kepub.epub" is a KEPUB).
function formatOfFile(file) { const name = String(file || '').toLowerCase(); if (name.endsWith('.kepub.epub')) return 'KEPUB'; return path.extname(name).slice(1).toUpperCase(); }

// The annotations as they are kept: the fields the reader knows, within bounds, in the order they were made; what is not an annotation is dropped.
function sanitizeAnnotations(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!item || typeof item !== 'object' || typeof item.locator !== 'string' || !item.locator || item.locator.length > 4096 || !['epub', 'foliate', 'pdf', 'audio'].includes(item.engine)) continue;
    const createdAt = Number(item.createdAt) || Date.now();
    out.push({
      id: String(item.id || createdAt.toString(36) + '-' + crypto.randomBytes(3).toString('hex')).slice(0, 40), locator: item.locator, engine: item.engine,
      sectionIndex: Number.isInteger(item.sectionIndex) && item.sectionIndex >= 0 ? item.sectionIndex : null,
      text: String(item.text || '').slice(0, 2000), color: COLORS.has(item.color) ? item.color : 'teal', note: String(item.note || '').slice(0, 4000),
      page: Number.isFinite(Number(item.page)) ? Math.max(0, Math.floor(Number(item.page))) : 0, where: String(item.where || '').slice(0, 40), chapter: String(item.chapter || '').slice(0, 200), author: String(item.author || '').slice(0, 80),
      createdAt, updatedAt: Number(item.updatedAt) || createdAt,
    });
  }
  // (more than the book can hold: the newest are kept)
  return out.sort((a, b) => a.createdAt - b.createdAt).slice(-MAX_ANNOTATIONS);
}
const serialize = annotations => JSON.stringify({ leaf: 'annotations', version: 1, annotations: sanitizeAnnotations(annotations) }, null, 1);
const parse = text => { try { const data = JSON.parse(text); return sanitizeAnnotations(Array.isArray(data) ? data : data?.annotations); } catch { return []; } };

// A file written whole and then put in place, so that a reader never finds half of it.
async function writeWhole(file, bytes) {
  const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.saving';
  try { await fsp.writeFile(temp, bytes); await fsp.rename(temp, file); }
  catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); throw error; }
}

// Writes the annotations into a copy: inside it when it is a zip, beside it otherwise. `AdmZip` is the zip library (passed in, so this module needs no package of its own).
async function writeAnnotationsInto(copyPath, annotations, AdmZip) {
  const format = formatOfFile(copyPath);
  if (isZipFormat(format)) {
    const zip = new AdmZip(copyPath, { noSort: true });   // (the entries stay in their order: an EPUB's mimetype entry must come first)
    zip.deleteFile(ANNOTATIONS_ENTRY); zip.addFile(ANNOTATIONS_ENTRY, Buffer.from(serialize(annotations), 'utf8'));
    await writeWhole(copyPath, zip.toBuffer());
    return copyPath;
  }
  const sidecar = sidecarPathFor(copyPath);
  await writeWhole(sidecar, Buffer.from(serialize(annotations), 'utf8'));
  return sidecar;
}
// The annotations a copy carries (none when it carries none, or cannot be read).
function readAnnotationsFrom(copyPath, AdmZip) {
  try {
    if (isZipFormat(formatOfFile(copyPath))) { const entry = new AdmZip(copyPath).getEntry(ANNOTATIONS_ENTRY); return entry ? parse(entry.getData().toString('utf8')) : []; }
    const sidecar = sidecarPathFor(copyPath);
    return fs.existsSync(sidecar) ? parse(fs.readFileSync(sidecar, 'utf8')) : [];
  } catch { return []; }
}
// The files a copy is made of, for removing it: the copy, and its sidecar when it has one.
function copyFiles(copyPath) { const files = [copyPath]; if (!isZipFormat(formatOfFile(copyPath)) && fs.existsSync(sidecarPathFor(copyPath))) files.push(sidecarPathFor(copyPath)); return files; }

module.exports = { TEXT_FORMATS, ANNOTATIONS_ENTRY, MAX_ANNOTATIONS, isTextFormat, isZipFormat, formatOfFile, sidecarPathFor, sanitizeAnnotations, serialize, parse, writeAnnotationsInto, readAnnotationsFrom, copyFiles };
