'use strict';
// The main program's way to the ZIP reader (zip-reader.cjs): the pages read last are kept (a page that is asked for twice, e.g. when the page's decoder asks again, is not read twice), a page asked for while it is being read is
// not read a second time, and no more than a few pages are read at once (each is held in memory while it is read, and a disk is no faster for being asked many things together).
const { ZipReadError } = require('./zip-reader.cjs');

function createZipService({ reader, fsImpl = require('node:fs'), cachePages = 12, cacheBytes = 96 * 1024 * 1024, maxActive = 3 }) {
  const inflight = new Map(), pages = new Map(), waiting = []; let pageBytes = 0, active = 0;
  const limited = task => new Promise((resolve, reject) => {
    const run = () => { active++; Promise.resolve().then(task).then(resolve, reject).finally(() => { active--; const next = waiting.shift(); if (next) next(); }); };
    if (active < maxActive) run(); else waiting.push(run);
  });
  const once = (key, start) => { if (inflight.has(key)) return inflight.get(key); const run = Promise.resolve().then(start).finally(() => inflight.delete(key)); inflight.set(key, run); return run; };
  const remember = (key, page) => {
    if (page.bytes.length > cacheBytes) return;   // a page bigger than the whole keep is not kept
    pages.set(key, page); pageBytes += page.bytes.length;
    while (pages.size > cachePages || (pageBytes > cacheBytes && pages.size > 1)) { const oldest = pages.keys().next().value, gone = pages.get(oldest); pages.delete(oldest); pageBytes -= gone.bytes.length; }
  };
  // what identifies the file as it is now: a file that was replaced under the same name is not answered from what was kept
  const stamp = async (file, fsImpl) => { const stat = await fsImpl.promises.stat(file).catch(error => { throw error && (error.code === 'ENOENT' || error.code === 'ENOTDIR') ? new ZipReadError('This book file is no longer available.', 'missing') : error; }); return file + '|' + stat.size + '|' + stat.mtimeMs; };
  return {
    list: async file => { const key = 'list|' + await stamp(file, fsImpl); return once(key, () => reader.list(file)); },
    async read(file, position) {
      const key = 'page|' + await stamp(file, fsImpl) + '|' + position, kept = pages.get(key);
      if (kept) { pages.delete(key); pages.set(key, kept); return kept; }
      return once(key, async () => { const page = await limited(() => reader.read(file, position)); remember(key, page); return page; });
    },
    close() { pages.clear(); pageBytes = 0; },
    _state: () => ({ cached: pages.size, cachedBytes: pageBytes, active, waiting: waiting.length }),
  };
}

module.exports = { createZipService };
