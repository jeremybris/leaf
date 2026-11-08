'use strict';
// The two routes through which the page reads a RAR comic (see rar-reader.cjs): the list of what is in the archive, and one file out of it. Every computer that may read the library may use them; the path of the book never leaves this program.
//   GET /api/book/:id/rar-pages       -> { solid, pages: [{ position, name, size }], unreadable }      (unreadable: the pages this reader will refuse for their size; the page then reads such an archive itself, where it can)
//   GET /api/book/:id/rar-page?i=N    -> the picture itself (N is a position from that list)
// 415 means "this book is not a RAR archive" (the page then reads it the way it reads any other archive); 404 the book (or the page) is not there; 410 the book file is gone; 422 the archive is encrypted or damaged; 413 a page that is too big.
// What is said when something fails is fixed text; the real reason (which can hold paths of this computer) goes to the log only.
const fs = require('node:fs');
const { MAX_PAGE_BYTES } = require('./rar-reader.cjs');

const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif' };
const typeOf = name => { const extension = String(name).split('.').pop().toLowerCase(); return Object.hasOwn(TYPES, extension) ? TYPES[extension] : 'application/octet-stream'; };
const STATUS = { password: 422, damaged: 422, 'too-large': 413, 'no-page': 404, missing: 410 };
const KNOWN = new Set(['password', 'damaged', 'too-large', 'no-page', 'missing', 'failed']);
const GENERIC = 'This RAR archive could not be read.', PASSWORD = 'This RAR archive is password protected, which Leaf cannot open.';

function registerRarRoutes({ web, bookById, client, isRarFile, fsImpl = fs, log = () => {} }) {
  const find = (req, res) => {
    const book = bookById(req.params.id, req);
    if (!book || !book.path) { res.status(404).json({ error: 'This book is no longer in the library.' }); return null; }
    if (!fsImpl.existsSync(book.path)) { res.status(410).json({ error: 'This book file is no longer available. It may have been moved or deleted from your computer.' }); return null; }
    if (!isRarFile(book.path)) { res.status(415).json({ error: 'This is not a RAR archive.' }); return null; }
    return book;
  };
  const fail = (res, error) => {
    if (res.headersSent) return;
    const known = !!error && KNOWN.has(error.code) && typeof error.message === 'string';
    if (!known || error.code === 'failed') log('A RAR comic could not be read:', error && (error.detail || error.message) || error);
    res.status(known ? STATUS[error.code] || 500 : 500).json({ error: known ? error.message : GENERIC });
  };
  web.get('/api/book/:id/rar-pages', async (req, res) => {
    const book = find(req, res); if (!book) return;
    try {
      const list = await client.list(book.path);
      if (list.entries.length && list.entries.every(entry => entry.encrypted)) return res.status(422).json({ error: PASSWORD });   // the files are encrypted (the list itself was readable): say so now, not page by page
      res.setHeader('Cache-Control', 'private, no-cache'); res.json({ solid: list.solid, pages: list.entries.map(entry => ({ position: entry.position, name: entry.name, size: entry.size })), unreadable: list.entries.filter(entry => entry.size > MAX_PAGE_BYTES).length });
    } catch (error) { fail(res, error); }
  });
  web.get('/api/book/:id/rar-page', async (req, res) => {
    const asked = String(req.query.i === undefined ? '' : req.query.i), position = /^\d{1,7}$/.test(asked) ? Number(asked) : -1;
    if (position < 0) return res.status(400).json({ error: 'Which page?' });
    const book = find(req, res); if (!book) return;
    // A page is known by the archive's size and time and its place in it: a browser that has the page already is told "not modified" without anything being unpacked, and a file that was replaced under the same name shows its new pages at once.
    let tag = ''; try { const stat = fsImpl.statSync(book.path); tag = 'W/"' + stat.size + '-' + Math.floor(stat.mtimeMs) + '-' + position + '"'; } catch { tag = ''; }
    res.setHeader('Cache-Control', 'private, no-cache');
    if (tag) { res.setHeader('ETag', tag); if (String(req.headers && req.headers['if-none-match'] || '').split(',').some(candidate => candidate.trim() === tag)) return res.status(304).end(); }
    try { const page = await client.read(book.path, position); res.setHeader('Content-Type', typeOf(page.name)); res.send(page.bytes); } catch (error) { fail(res, error); }
  });
}

module.exports = { registerRarRoutes, typeOf };
