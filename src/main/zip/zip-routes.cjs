'use strict';
// The two routes through which the page reads a ZIP comic (see zip-reader.cjs): the list of what is in the archive, and one file out of it. Every computer that may read the library may use them; the path of the book never leaves this program.
//   GET /api/book/:id/zip-pages       -> { pages: [{ position, name, size }] }
//   GET /api/book/:id/zip-page?i=N    -> the picture itself (N is a position from that list)
// 415 means "this book is not a ZIP archive" - or, with { unsupported: true }, "none of its pictures is of a kind this reader can unpack" (the page then reads it the way it reads any other archive); 404 the book (or the page) is not there;
// 410 the book file is gone; 422 the archive is encrypted, split over several files or damaged (the reply carries { code } to say which); 413 a page that is too big; 500 the book file could not be read just now.
// The list also says how many of the pictures this reader cannot unpack (unreadable): a page that can read such an archive itself is better off doing so.
// What is said when something fails is fixed text; the real reason (which can hold paths of this computer) goes to the log only.
const fs = require('node:fs');
const { typeOf } = require('../rar/rar-routes.cjs');

const STATUS = { password: 422, damaged: 422, unsupported: 422, 'too-large': 413, 'no-page': 404, missing: 410 };
const KNOWN = new Set(['password', 'damaged', 'too-large', 'no-page', 'missing', 'unsupported', 'failed']);
const GENERIC = 'This ZIP archive could not be read.', PASSWORD = 'This ZIP archive is password protected, which Leaf cannot open.', UNSUPPORTED = 'The pictures of this ZIP archive are compressed in a way Leaf cannot read.';
// What a picture is (the same rules as isArchiveImage in the page's archive.js): the pictures decide whether the archive can be read, not a ComicInfo.xml that happens to be stored.
const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp|bmp|avif)$/i, METADATA_FOLDERS = new Set(['__macosx']), METADATA_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
const isPicture = name => {
  const parts = String(name || '').replace(/\\/g, '/').split('/'), base = parts.pop() || '';
  if (parts.some(part => METADATA_FOLDERS.has(part.toLowerCase()))) return false;
  if (base.startsWith('._') || base.startsWith('.') || METADATA_FILES.has(base.toLowerCase())) return false;
  return IMAGE_EXTENSION.test(base);
};

function registerZipRoutes({ web, bookById, client, isZipFile, fsImpl = fs, log = () => {} }) {
  const find = (req, res) => {
    const book = bookById(req.params.id, req);
    if (!book || !book.path) { res.status(404).json({ error: 'This book is no longer in the library.' }); return null; }
    if (!fsImpl.existsSync(book.path)) { res.status(410).json({ error: 'This book file is no longer available. It may have been moved or deleted from your computer.' }); return null; }
    let zip; try { zip = isZipFile(book.path); } catch (error) { fail(res, error); return null; }   // (a file that cannot be opened just now is not "not a ZIP")
    if (!zip) { res.status(415).json({ error: 'This is not a ZIP archive.' }); return null; }
    return book;
  };
  const fail = (res, error) => {
    if (res.headersSent) return;
    const known = !!error && KNOWN.has(error.code) && typeof error.message === 'string';
    if (!known || ['failed', 'damaged', 'unsupported'].includes(error.code)) log('A ZIP comic could not be read:', error && (error.detail || error.message) || error);   // (what a person is told is fixed text; why, for the log)
    res.status(known ? STATUS[error.code] || 500 : 500).json(known ? { error: error.message, code: error.code } : { error: GENERIC });
  };
  web.get('/api/book/:id/zip-pages', async (req, res) => {
    const book = find(req, res); if (!book) return;
    try {
      const list = await client.list(book.path);
      const pictures = list.entries.filter(entry => isPicture(entry.name)), judged = pictures.length ? pictures : list.entries, cannot = judged.filter(entry => !entry.readable);
      if (judged.length && judged.every(entry => entry.encrypted)) return res.status(422).json({ error: PASSWORD, code: 'password' });   // every picture is encrypted (the list itself was readable): say so now, not page by page
      if (judged.length && cannot.length === judged.length) return res.status(415).json({ error: UNSUPPORTED, unsupported: true });   // none of them is of a kind this reader can unpack: the page's own engine may still be able to
      res.setHeader('Cache-Control', 'private, no-cache'); res.json({ pages: list.entries.map(entry => ({ position: entry.position, name: entry.name, size: entry.size })), unreadable: cannot.length });
    } catch (error) { fail(res, error); }
  });
  web.get('/api/book/:id/zip-page', async (req, res) => {
    const asked = String(req.query.i === undefined ? '' : req.query.i), position = /^\d{1,7}$/.test(asked) ? Number(asked) : -1;
    if (position < 0) return res.status(400).json({ error: 'Which page?' });
    const book = find(req, res); if (!book) return;
    // A page is known by the archive's size and time and its place in it: a browser that has the page already is told "not modified" without anything being read, and a file that was replaced under the same name shows its new pages at once.
    let tag = ''; try { const stat = fsImpl.statSync(book.path); tag = 'W/"' + stat.size + '-' + Math.floor(stat.mtimeMs) + '-' + position + '"'; } catch { tag = ''; }
    res.setHeader('Cache-Control', 'private, no-cache');
    if (tag) { res.setHeader('ETag', tag); if (String(req.headers && req.headers['if-none-match'] || '').split(',').some(candidate => candidate.trim() === tag)) return res.status(304).end(); }
    try { const page = await client.read(book.path, position); res.setHeader('Content-Type', typeOf(page.name)); res.send(page.bytes); } catch (error) { fail(res, error); }
  });
}

module.exports = { registerZipRoutes, isPicture };
