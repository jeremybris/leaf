// Run with: node --test
// The page's side of reading a ZIP comic: archive.js asks the library for the list of pages and then one picture at a time, whatever the size of the archive, exactly as it does for a RAR comic, and decides by the name of the file which kind to ask about first.
// The real code is cut out of archive.js and run against stand-ins for the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const archiveSource = fs.readFileSync(new URL('../src/renderer/archive.js', import.meta.url), 'utf8');
function loadArchive({ fetch, Archive = { open: async file => ({ engine: 'libarchive', file }) } } = {}) {
  const code = archiveSource.slice(archiveSource.indexOf('const IMAGE_EXTENSION')).replace(/^export /gm, '');
  return new Function('fetch', 'File', 'Blob', 'Archive', 'unrarWasmUrl', code + '\nreturn { PAGE_ENGINE_LIMIT, openArchive, archiveImageEntries, extractArchiveImages, getArchivePageCount };')(fetch, File, Blob, Archive, '/unrar.wasm');
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => new Blob([JSON.stringify(body)]) });
const MIB = 1024 * 1024, GIB = 1024 * MIB;
const listing = { pages: [{ position: 1, name: 'Book/Book-0010.jpg', size: 4000 }, { position: 2, name: 'Book/Book-0002.jpg', size: 3000 }, { position: 3, name: 'Book/Book-0001.jpg', size: 2000 }, { position: 4, name: 'Book/readme.txt', size: 5 }, { position: 5, name: '__MACOSX/Book/._Book-0001.jpg', size: 10 }] };
const NOT_RAR = () => json(415, { error: 'This is not a RAR archive.' }), NOT_ZIP = () => json(415, { error: 'This is not a ZIP archive.' });

test('a .cbz in the library is opened through the library at any size (a 550 MB one took six seconds to open when the whole file was brought in): the ZIP route is asked first, and nothing else is downloaded', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return json(200, listing); };
  const { openArchive } = loadArchive({ fetch });
  for (const bytes of [2545505563, GIB, 558334168, 91 * MIB, 3 * MIB, 1, 0, undefined]) {
    asked.length = 0; const opened = await openArchive('/api/book/178eb744d588d8f6d1c9/file', 'Wotakoi v03.cbz', bytes === undefined ? {} : { bytes });
    assert.equal(opened.engine, 'zip-server', String(bytes)); assert.deepEqual(asked, ['/api/book/178eb744d588d8f6d1c9/zip-pages'], 'the file itself is never fetched, and the RAR route is not asked: ' + bytes);
  }
});

test('its pages: only the pictures, in reading order, each with the address of its own picture on the ZIP route, and no bytes', async () => {
  const { openArchive, archiveImageEntries, extractArchiveImages } = loadArchive({ fetch: async () => json(200, listing) }), archive = await openArchive('/api/book/abc123/file', 'Big.cbz', { bytes: 30 * MIB });
  assert.deepEqual((await archiveImageEntries(archive)).map(entry => entry.path + entry.file.name), ['Book/Book-0001.jpg', 'Book/Book-0002.jpg', 'Book/Book-0010.jpg']);
  const records = await extractArchiveImages(archive, () => {});
  assert.deepEqual(records, [{ name: 'Book/Book-0001.jpg', url: '/api/book/abc123/zip-page?i=3', size: 2000 }, { name: 'Book/Book-0002.jpg', url: '/api/book/abc123/zip-page?i=2', size: 3000 }, { name: 'Book/Book-0010.jpg', url: '/api/book/abc123/zip-page?i=1', size: 4000 }]);
  assert.ok(records.every(record => record.data === undefined), 'nothing is loaded in advance');
});

test('one page of it (the cover) is fetched from its address and comes back as a file of its own name; a page that cannot be read says which', async () => {
  const calls = []; const fetch = async url => { calls.push(url); return url.includes('/zip-pages') ? json(200, listing) : { ok: !url.endsWith('i=2'), status: url.endsWith('i=2') ? 422 : 200, blob: async () => new Blob(['PICTURE ' + url]) }; };
  const { openArchive, archiveImageEntries } = loadArchive({ fetch }), archive = await openArchive('/api/book/abc123/file', 'Big.cbz', { bytes: 3 * GIB }), entries = await archiveImageEntries(archive);
  const file = await entries[0].file.extract(); assert.ok(file instanceof File); assert.equal(file.name, 'Book-0001.jpg'); assert.equal(await file.text(), 'PICTURE /api/book/abc123/zip-page?i=3');
  await assert.rejects(entries[1].file.extract(), /The page Book\/Book-0002\.jpg could not be read from the library\./); await archive.close();
});

test('the pages of a ZIP are counted from the list alone (peek): no picture is asked for', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return json(200, listing); };
  const { openArchive, getArchivePageCount } = loadArchive({ fetch });
  assert.equal(await getArchivePageCount(await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 500 * MIB, peek: true })), 3); assert.deepEqual(asked, ['/api/book/abc/zip-pages']);
});

test('the kind is asked about by the name of the file, and a wrong name costs one more question: a .cbz that is a RAR, a .cbr that is a ZIP, a name with no extension', async () => {
  const asked = []; const answers = { rar: () => json(200, { solid: false, pages: listing.pages }), zip: () => json(200, listing) };
  const make = (rar, zip) => async url => { asked.push(url); return url.includes('/rar-pages') ? rar() : url.includes('/zip-pages') ? zip() : { ok: true, status: 200, blob: async () => new Blob(['file']) }; };
  let api = loadArchive({ fetch: make(answers.rar, NOT_ZIP) }); asked.length = 0;
  assert.equal((await api.openArchive('/api/book/abc/file', 'Really A Rar.cbz', { bytes: 80 * MIB })).engine, 'unrar-server'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/rar-pages'], 'ZIP first for a .cbz, then the RAR route when it says "not a ZIP"');
  api = loadArchive({ fetch: make(NOT_RAR, answers.zip) }); asked.length = 0;
  assert.equal((await api.openArchive('/api/book/abc/file', 'Really A Zip.cbr', { bytes: 80 * MIB })).engine, 'zip-server'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages'], 'a .cbr that is a ZIP (31 of one library are): the RAR route says "not a RAR", and the ZIP route reads it');
  asked.length = 0; assert.equal((await api.openArchive('/api/book/abc/file', 'archive', { bytes: 80 * MIB })).engine, 'zip-server'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages'], 'no extension: RAR first, as before');
  asked.length = 0; assert.equal((await api.openArchive('/api/book/abc/file', 'Comic.ZIP', { bytes: 80 * MIB })).engine, 'zip-server'); assert.deepEqual(asked, ['/api/book/abc/zip-pages'], 'a .zip is a ZIP, in any case');
});

test('a ZIP the library cannot unpack (a way of compressing it does not do): below 2 GiB the page\'s own engine reads it as always; from 2 GiB up the library\'s own words are the answer and the file is not downloaded', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return /zip-pages/.test(url) ? json(415, { error: 'This ZIP archive is split over several files or compressed in a way Leaf cannot read.', unsupported: true }) : { ok: true, status: 200, blob: async () => new Blob(['PK\u0003\u0004 a zip']) }; };
  const { openArchive } = loadArchive({ fetch });
  assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB })).engine, 'libarchive'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/file'], 'asked, told "not by me", and the file read the old way; the RAR route is not asked (it is a ZIP)');
  asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB - 1 })).engine, 'libarchive');
  asked.length = 0; await assert.rejects(openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB }), /^Error: This ZIP archive is split over several files or compressed in a way Leaf cannot read\.$/); assert.deepEqual(asked, ['/api/book/abc/zip-pages'], 'nothing is downloaded to fail at the end of it');
});

test('an archive over 2 GiB that is neither a ZIP nor a RAR (or a library that does not know the routes) is refused at once, in words, instead of downloaded first; below that it is read as always', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return /(rar|zip)-pages/.test(url) ? (url.includes('rar') ? NOT_RAR() : NOT_ZIP()) : { ok: true, status: 200, blob: async () => new Blob(['7z...']) }; };
  const { openArchive } = loadArchive({ fetch });
  await assert.rejects(openArchive('/api/book/abc/file', 'a.cb7', { bytes: 3 * GIB }), /over 2 GB.*Only ZIP \(\.cbz\) and RAR \(\.cbr\)/); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages'], 'both asked, nothing downloaded');
  asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cb7', { bytes: 20 * MIB })).engine, 'libarchive'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages', '/api/book/abc/file']);
  const old = loadArchive({ fetch: async url => { asked.push(url); return /(rar|zip)-pages/.test(url) ? json(404, { error: 'Not found' }) : { ok: true, status: 200, blob: async () => new Blob(['x']) }; } }); asked.length = 0;
  await assert.rejects(old.openArchive('/api/book/abc/file', 'a.cbz', { bytes: 3 * GIB }), /over 2 GB, and this library cannot read an archive that big in pieces\. If the library is shared from another computer, that computer needs the latest Leaf\./, 'a connected library of an older Leaf, which has no such routes: the person is told what to do, not that the file is of a wrong kind'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/rar-pages'], 'both kinds are asked: an older library may know one of them');
  asked.length = 0; assert.equal((await old.openArchive('/api/book/abc/file', 'a.cbz', { bytes: 50 * MIB })).engine, 'libarchive', 'a connected library of an older Leaf: a book the page\'s own engine can take is read the old way, as before'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/rar-pages', '/api/book/abc/file']);
  const half = loadArchive({ fetch: async url => { asked.push(url); return url.includes('/zip-pages') ? json(404, { error: 'Not found' }) : url.includes('/rar-pages') ? json(200, { solid: false, pages: listing.pages }) : { ok: true, status: 200, blob: async () => new Blob(['x']) }; } }); asked.length = 0;
  assert.equal((await half.openArchive('/api/book/abc/file', 'Really A Rar.cbz', { bytes: 3 * GIB })).engine, 'unrar-server', 'a .cbz that is a RAR, on a library that has the RAR routes only'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/rar-pages']);
});

test('when the library cannot read the ZIP the reader is told why (password, split), in the library\'s words; a library that failed (500, no reason given) leaves a book the page\'s engine can take to it', async () => {
  const { openArchive } = loadArchive({ fetch: async () => json(422, { error: 'This ZIP archive is damaged or incomplete and could not be read.' }) });
  await assert.rejects(openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB }), /^Error: This ZIP archive is damaged or incomplete and could not be read\.$/);
  await assert.rejects(openArchive('/api/book/abc/file', 'a.cbz', { bytes: 30 * MIB }), /damaged or incomplete/, 'a 422 with no code is a reason the library gave: it is told');
  const unknown = loadArchive({ fetch: async url => /(zip|rar)-pages/.test(url) ? { ok: false, status: 500, json: async () => { throw new Error('not json'); } } : { ok: true, status: 200, blob: async () => new Blob(['x']) } });
  await assert.rejects(unknown.openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB }), /This ZIP archive could not be read from the library\./);
  await assert.rejects(unknown.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 2 * GIB }), /This RAR archive could not be read from the library\./, 'and the RAR words stay RAR words');
  assert.equal((await unknown.openArchive('/api/book/abc/file', 'a.cbz', { bytes: 30 * MIB })).engine, 'libarchive', 'below 2 GiB the page\'s own engine takes over'); assert.equal((await unknown.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 30 * MIB })).engine, 'libarchive');
});

test('what is not a library book is read the way it always was: a cached copy, a blob address, another address', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return { ok: true, status: 200, blob: async () => new Blob(['PK\u0003\u0004 a zip']) }; };
  const { openArchive } = loadArchive({ fetch }); const plain = async (...args) => (await openArchive(...args)).engine;
  assert.equal(await plain(new Blob(['x']), 'a.cbz', { bytes: 5 * GIB }), 'libarchive'); assert.equal(await plain(new Blob(['x']), 'a.cbz', { bytes: 5 * MIB }), 'libarchive'); assert.equal(await plain('/other/file', 'a.cbz', { bytes: 5 * GIB }), 'libarchive'); assert.equal(await plain('blob:https://x/1', 'a.cbz', { bytes: 5 * MIB }), 'libarchive');
  assert.equal(asked.some(url => /(rar|zip)-pages/.test(url)), false);
});

test('a ZIP of which the library cannot unpack some pictures (unreadable): below 2 GiB the page\'s own engine reads the whole archive, to read it and to look at it; from 2 GiB up the pages that can be read are served', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return url.includes('/zip-pages') ? json(200, { ...listing, unreadable: 3 }) : { ok: true, status: 200, blob: async () => new Blob(['PK\u0003\u0004 a zip']) }; };
  const { openArchive } = loadArchive({ fetch });
  assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB })).engine, 'libarchive'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/file']);
  asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB, peek: true })).engine, 'libarchive', 'a cover of a picture the library cannot unpack is the page\'s own engine\'s to make'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/file']);
  asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB })).engine, 'zip-server', 'nothing else can read a file this big: the pages that can be read are shown'); assert.deepEqual(asked, ['/api/book/abc/zip-pages']);
  const none = loadArchive({ fetch: async url => url.includes('/zip-pages') ? json(200, { ...listing, unreadable: 0 }) : { ok: true, status: 200, blob: async () => new Blob(['x']) } }); assert.equal((await none.openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB })).engine, 'zip-server');
});

test('a ZIP whose table of contents is damaged (a download cut short, say) is read by the page\'s own engine below 2 GiB, which goes through the file from its first byte; from 2 GiB up the library\'s words are the answer; a password is always told; a split archive is read by the page\'s own engine below 2 GiB too', async () => {
  const asked = []; let body = { error: 'This ZIP archive is damaged or incomplete and could not be read.', code: 'damaged' };
  const fetch = async url => { asked.push(url); return /zip-pages/.test(url) ? json(422, body) : { ok: true, status: 200, blob: async () => new Blob(['PK\u0003\u0004 a zip']) }; };
  const { openArchive } = loadArchive({ fetch });
  assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB })).engine, 'libarchive'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/file']);
  asked.length = 0; await assert.rejects(openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB }), /^Error: This ZIP archive is damaged or incomplete and could not be read\.$/); assert.deepEqual(asked, ['/api/book/abc/zip-pages']);
  body = { error: 'This ZIP archive is password protected, which Leaf cannot open.', code: 'password' }; await assert.rejects(openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB }), /password protected/);
  body = { error: 'This ZIP archive is split over several files, which Leaf cannot read.', code: 'unsupported' }; asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbz', { bytes: 40 * MIB })).engine, 'libarchive', 'a split archive: below 2 GiB the page\'s own engine tries (one file of a joined archive says it is split, and can be read); it is the one to say what is wrong'); assert.deepEqual(asked, ['/api/book/abc/zip-pages', '/api/book/abc/file']);
  await assert.rejects(openArchive('/api/book/abc/file', 'a.cbz', { bytes: 2 * GIB }), /split over several files/, 'from 2 GiB up nothing else can read it: the library\'s words');
  const rar = loadArchive({ fetch: async () => json(422, { error: 'This RAR archive is damaged or incomplete and could not be read.', code: 'damaged' }) }); await assert.rejects(rar.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 40 * MIB }), /RAR archive is damaged/, 'a RAR is told, as before: the page\'s engine for RAR is the same engine');
});
