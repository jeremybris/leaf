// Run with: node --test
// The page's side of reading a RAR comic: archive.js asks the library for the list of pages and then one picture at a time (whatever the size of the archive), and the comic reader works with a page that has an address and no bytes.
// The real code is cut out of archive.js and reader.js and run against stand-ins for the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const archiveSource = read('../src/renderer/archive.js'), reader = read('../src/renderer/reader.js'), covers = read('../src/renderer/covers.js'), firstPage = read('../src/renderer/first-page.js'), readme = read('../docs/DETAILS.md');

// the part of archive.js that does not need a browser: everything after the imports and Archive.init, with "export" removed
function loadArchive({ fetch, Archive = { open: async file => ({ engine: 'libarchive', file }) } } = {}) {
  const code = archiveSource.slice(archiveSource.indexOf('const IMAGE_EXTENSION')).replace(/^export /gm, '');
  return new Function('fetch', 'File', 'Blob', 'Archive', 'unrarWasmUrl', code + '\nreturn { PAGE_ENGINE_LIMIT, openArchive, archiveImageEntries, getArchivePageCount, extractArchiveImages, isArchiveImage };')(fetch, File, Blob, Archive, '/unrar.wasm');
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, blob: async () => new Blob([JSON.stringify(body)]) });
const MIB = 1024 * 1024, GIB = 1024 * MIB;
const listing = { solid: false, pages: [
  { position: 0, name: 'Book v01', size: 0 }, { position: 1, name: 'Book v01-0010.jpg', size: 4000 }, { position: 2, name: 'Book v01-0002.jpg', size: 3000 }, { position: 3, name: 'Book v01-0001.jpg', size: 2000 },
  { position: 4, name: '__MACOSX/._Book v01-0001.jpg', size: 10 }, { position: 5, name: 'readme.txt', size: 5 }, { position: 6, name: 'sub\\folder\\0003.png', size: 1000 }, { position: 7, name: 'zSoU-Nerd.jpg', size: 1200 },
] };

test('a RAR book in the library is opened through the library at any size: the list of pages is asked for, and nothing else is downloaded', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return json(200, listing); };
  const { openArchive } = loadArchive({ fetch });
  for (const bytes of [2318837873, 1.5 * GIB, GIB, 600 * MIB, 79 * MIB, 4 * MIB, 1, 0, undefined]) {
    asked.length = 0; const opened = await openArchive('/api/book/d7bb06c623a09678878d/file', 'Big.cbr', bytes === undefined ? {} : { bytes });
    assert.equal(opened.engine, 'unrar-server', String(bytes)); assert.deepEqual(asked, ['/api/book/d7bb06c623a09678878d/rar-pages'], 'the file itself is never fetched: ' + bytes);
  }
});

test('its pages: only the pictures, in reading order, each with the address of its own picture (the position in the archive), a folder in the name handled, and no bytes', async () => {
  const fetch = async () => json(200, listing), { openArchive, archiveImageEntries, extractArchiveImages } = loadArchive({ fetch });
  const archive = await openArchive('/api/book/abc123/file', 'Big.cbr', { bytes: 2 * GIB }), entries = await archiveImageEntries(archive);
  assert.deepEqual(entries.map(entry => entry.path + entry.file.name), ['Book v01-0001.jpg', 'Book v01-0002.jpg', 'Book v01-0010.jpg', 'sub/folder/0003.png', 'zSoU-Nerd.jpg'], 'no folder entry, no ._ copy, no text file; numbers in order (by the whole path, as for every archive); the credits page last');
  const records = await extractArchiveImages(archive, () => {});
  assert.deepEqual(records, [
    { name: 'Book v01-0001.jpg', url: '/api/book/abc123/rar-page?i=3', size: 2000 }, { name: 'Book v01-0002.jpg', url: '/api/book/abc123/rar-page?i=2', size: 3000 },
    { name: 'Book v01-0010.jpg', url: '/api/book/abc123/rar-page?i=1', size: 4000 }, { name: 'sub/folder/0003.png', url: '/api/book/abc123/rar-page?i=6', size: 1000 }, { name: 'zSoU-Nerd.jpg', url: '/api/book/abc123/rar-page?i=7', size: 1200 },
  ]);
  assert.ok(records.every(record => record.data === undefined), 'nothing is loaded in advance');
});

test('the pages are counted without being put in order (the count is all that is wanted), and the same pages are counted that the reader would show', async () => {
  const fetch = async () => json(200, listing), { openArchive, archiveImageEntries, getArchivePageCount } = loadArchive({ fetch });
  assert.equal(await getArchivePageCount(await openArchive('/api/book/abc123/file', 'a.cbr', { bytes: 50 * MIB, peek: true })), 5);
  assert.equal(await getArchivePageCount(await openArchive('/api/book/abc123/file', 'a.cbr', { bytes: 50 * MIB })), (await archiveImageEntries(await openArchive('/api/book/abc123/file', 'a.cbr', { bytes: 50 * MIB }))).length);
  const sorting = archiveSource.slice(archiveSource.indexOf('export async function getArchivePageCount'));
  assert.ok(!/archiveImageEntries/.test(sorting.slice(0, sorting.indexOf('\n}\n'))), 'counting does not sort');
});

test('one page of it (the cover) is fetched from its address and comes back as a file of its own name', async () => {
  const calls = []; const fetch = async url => { calls.push(url); return url.includes('/rar-pages') ? json(200, listing) : { ok: !url.endsWith('i=2'), status: url.endsWith('i=2') ? 404 : 200, blob: async () => new Blob(['PICTURE ' + url]) }; };
  const { openArchive, archiveImageEntries } = loadArchive({ fetch }), archive = await openArchive('/api/book/abc123/file', 'Big.cbr', { bytes: 3 * GIB }), entries = await archiveImageEntries(archive);
  const file = await entries[0].file.extract(); assert.ok(file instanceof File); assert.equal(file.name, 'Book v01-0001.jpg'); assert.equal(await file.text(), 'PICTURE /api/book/abc123/rar-page?i=3');
  await assert.rejects(entries[1].file.extract(), /The page Book v01-0002\.jpg could not be read from the library\./); await archive.close();
  assert.deepEqual(calls, ['/api/book/abc123/rar-pages', '/api/book/abc123/rar-page?i=3', '/api/book/abc123/rar-page?i=2']);
});

test('what is not a library book is read the way it always was: a cached copy (not an address), another address; and a library that says "not a RAR" (and not a ZIP) or does not know the route', async () => {
  const asked = []; let answer = () => json(415, { error: 'This is not a RAR archive.' });
  const fetch = async url => { asked.push(url); return /\/(rar|zip)-pages/.test(url) ? answer() : { ok: true, status: 200, blob: async () => new Blob(['PK\u0003\u0004 a zip']) }; };
  const { openArchive } = loadArchive({ fetch }); const plain = async (...args) => (await openArchive(...args)).engine;
  asked.length = 0;
  assert.equal(await plain(new Blob(['x']), 'a.cbr', { bytes: 5 * GIB }), 'libarchive', 'a copy kept for offline reading is a file in memory already'); assert.equal(await plain(new Blob(['x']), 'a.cbr', { bytes: 5 * MIB }), 'libarchive'); assert.equal(await plain('blob:https://x/1', 'a.cbr', { bytes: 5 * GIB }), 'libarchive'); assert.equal(await plain('/other/file', 'a.cbr', { bytes: 5 * GIB }), 'libarchive'); assert.equal(await plain('/api/book/abc/file?x=1', 'a.cbr', { bytes: 5 * GIB }), 'libarchive');
  assert.equal(asked.some(url => /(rar|zip)-pages/.test(url)), false, 'the library was not asked about any of these');
  asked.length = 0; assert.equal(await plain('/api/book/abc/file', 'a.cbr', { bytes: 40 * MIB }), 'libarchive', '"not a RAR" and "not a ZIP" (415) send it back the ordinary way (a 7z, say)'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages', '/api/book/abc/file']);
  answer = () => json(404, { error: 'This book is no longer in the library.' }); asked.length = 0; assert.equal(await plain('/api/book/abc/file', 'a.cbr', { bytes: GIB + 1 }), 'libarchive', 'a library that does not know the routes (404): the other kind is asked too, then the ordinary way'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages', '/api/book/abc/file']);
  asked.length = 0; assert.equal(await plain('/api/book/abc/file', 'a.cbr'), 'libarchive', 'no size known: the same'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages', '/api/book/abc/file']);
  asked.length = 0; await assert.rejects(plain('/api/book/abc/file', 'a.cbr', { bytes: 4 * GIB }), /over 2 GB, and this library cannot read an archive that big in pieces.*latest Leaf/, 'the same for a book the page\'s engine cannot take at all: said at once, and what to do about it'); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/zip-pages'], 'and the 4 GB file is not downloaded to find that out');
});

test('a SOLID RAR: to READ it, the page\'s own engine does it when it can (unpacked once, in one pass: through the library every page would unpack everything before it again); to LOOK at it (peek: count the pages, take the cover) the library is better at any size; from 2 GiB up there is no other way', async () => {
  const asked = []; const fetch = async url => { asked.push(url); return url.includes('/rar-pages') ? json(200, { solid: true, pages: listing.pages }) : { ok: true, status: 200, blob: async () => new Blob(['PK\u0003\u0004 a zip']) }; };
  const { openArchive, PAGE_ENGINE_LIMIT } = loadArchive({ fetch }); assert.equal(PAGE_ENGINE_LIMIT, 2 * GIB);
  for (const bytes of [GIB + 5, 200 * MIB, 2 * GIB - 1]) { asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbr', { bytes })).engine, 'libarchive', String(bytes)); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/file'], 'asked, found it solid, and read the file itself'); }
  for (const bytes of [GIB + 5, 200 * MIB, 2 * GIB - 1, 2 * GIB]) { asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbr', { bytes, peek: true })).engine, 'unrar-server', 'peek ' + bytes); assert.deepEqual(asked, ['/api/book/abc/rar-pages'], 'only the list is asked for'); }
  asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbr', { bytes: 2 * GIB })).engine, 'unrar-server', 'too big for the page\'s engine: the library is the only way'); assert.deepEqual(asked, ['/api/book/abc/rar-pages']);
  asked.length = 0; const plain = loadArchive({ fetch: async url => { asked.push(url); return json(200, listing); } }); assert.equal((await plain.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 300 * MIB })).engine, 'unrar-server', 'not solid: through the library');
});

test('when the library cannot read the archive the reader is told why (damaged, password), in the library\'s words; a library that failed (500) leaves a book the page\'s engine can take to it', async () => {
  const { openArchive } = loadArchive({ fetch: async () => json(422, { error: 'This RAR archive is damaged or incomplete and could not be read.', code: 'damaged' }) });
  for (const bytes of [2 * GIB, 300 * MIB]) await assert.rejects(openArchive('/api/book/abc/file', 'a.cbr', { bytes }), /^Error: This RAR archive is damaged or incomplete and could not be read\.$/, 'a RAR is told, as before: the page\'s engine for RAR is the same engine');
  const password = loadArchive({ fetch: async () => json(422, { error: 'This RAR archive is password protected, which Leaf cannot open.', code: 'password' }) }); await assert.rejects(password.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 30 * MIB }), /password protected/);
  const gone = loadArchive({ fetch: async () => json(410, { error: 'This book file is no longer available.' }) }); await assert.rejects(gone.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 30 * MIB }), /no longer available/);
  const unknown = loadArchive({ fetch: async url => /rar-pages/.test(url) ? { ok: false, status: 500, json: async () => { throw new Error('not json'); } } : { ok: true, status: 200, blob: async () => new Blob(['x']) } });
  await assert.rejects(unknown.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 2 * GIB }), /This RAR archive could not be read from the library\./); assert.equal((await unknown.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 30 * MIB })).engine, 'libarchive', 'below 2 GiB the page\'s own engine takes over');
  const failed = loadArchive({ fetch: async url => /rar-pages/.test(url) ? json(422, { error: 'This RAR archive could not be read.', code: 'failed' }) : { ok: true, status: 200, blob: async () => new Blob(['x']) } }); assert.equal((await failed.openArchive('/api/book/abc/file', 'a.cbr', { bytes: 30 * MIB })).engine, 'libarchive');
});

test('the places that open an archive pass the size of the book, and those that only look pass peek: the page count, the covers and the first-page reading; the reader does not', () => {
  assert.ok(reader.includes("return getArchivePageCount(await openArchive(cached&&!(book.bytes>=PAGE_ENGINE_LIMIT)?cached:'/api/book/'+book.id+'/file',book.filename,{bytes:book.bytes,peek:true}));"), 'a copy kept for offline reading is used only when the page\'s own engine can take it (under 2 GiB)');
  assert.ok(reader.includes("const archive=await openArchive(currentBookBlob&&!(book.bytes>=PAGE_ENGINE_LIMIT)?currentBookBlob:'/api/book/'+book.id+'/file',book.filename,{bytes:book.bytes});"), 'the reader reads the book: no peek');
  assert.match(reader, /import \{[^}]*\bPAGE_ENGINE_LIMIT\b[^}]*\} from '\.\/archive\.js';/, 'the limit is the one archive.js has');
  assert.ok(covers.includes("const archive=await openArchive('/api/book/'+book.id+'/file',book.filename,{bytes:book.bytes,peek:true});"));
  assert.ok(firstPage.includes("const archive = await openArchive('/api/book/' + book.id + '/file', book.filename, { bytes: book.bytes, peek: true });"));
  assert.match(archiveSource, /export async function openArchive\(source, filename, \{ bytes = 0, peek = false \} = \{\}\) \{\n  if \(typeof source === 'string'\) \{\n    const match = LIBRARY_FILE_URL\.exec\(source\);/, 'only an address of a library book, at any size');
  assert.ok(!/BIG_ARCHIVE_BYTES/.test(archiveSource), 'no size from which the library reads a book is left');
});

// ------------------------------------------------------------------------------------------------ the comic reader
function loadRecordBlob(fetchImpl) {
  const code = reader.slice(reader.indexOf('async function comicRecordBlob(record){'), reader.indexOf('async function showComicPages(book,records){'));
  return new Function('fetch', 'Blob', code + '\nreturn comicRecordBlob;')(fetchImpl, Blob);
}

test('a page of the comic has its bytes as a Blob, as bytes, or only an address: the reader gets a Blob out of each', async () => {
  const fetched = []; const get = loadRecordBlob(async url => { fetched.push(url); return url.endsWith('bad') ? { ok: false } : { ok: true, blob: async () => new Blob(['from ' + url]) }; });
  const blob = new Blob(['already']); assert.equal(await get({ name: 'a.jpg', data: blob }), blob, 'a Blob stays itself');
  assert.equal(await (await get({ name: 'b.jpg', data: new Uint8Array([104, 105]) })).text(), 'hi', 'bytes become a Blob');
  assert.equal(await (await get({ name: 'c.jpg', url: '/api/book/x/rar-page?i=4' })).text(), 'from /api/book/x/rar-page?i=4'); assert.deepEqual(fetched, ['/api/book/x/rar-page?i=4']);
  await assert.rejects(get({ name: 'd.jpg', url: '/api/book/x/rar-page?i=bad' }), /This page could not be read from the library\./);
});

test('the comic reader shows a page by its address when it has no bytes (and as before when it has), and everything that needs the picture itself asks for a Blob', () => {
  assert.ok(reader.includes("const comicRecordUrls=records=>records.map(record=>!record.data&&record.url?record.url:URL.createObjectURL(new Blob([record.data],{type:comicPageType(record.name)})));") && reader.includes("comicPages=records;comicUrls=comicRecordUrls(records);"), 'the address is the page\'s source');
  assert.ok(reader.includes("blob=record.data?(record.data instanceof Blob?record.data:new Blob([record.data],{type})):await comicRecordBlob(record);") && reader.includes("const job=panelJob({blob,analysisWidth:ANALYSIS_WIDTH,options:{rightToLeft:false}});"), 'panel analysis (the page\'s Blob goes to the worker, 1.8.81)');
  assert.ok(reader.includes("createImageBitmap(record.data?new Blob([record.data]):await comicRecordBlob(record));comicPanelCache.set(pageIndex,{width:bitmap.width"), 'a panel that could not be analysed');
  assert.ok(reader.includes("createImageBitmap(await comicRecordBlob(record)),shape="), 'the shape of a page to print');
  assert.ok(reader.includes("blob=await comicRecordBlob(record),bitmap=await createImageBitmap(blob)"), 'a page to print');
  assert.equal((reader.match(/record\.data instanceof Blob\?record\.data:new Blob\(\[record\.data\]\)/g) || []).length, 0, 'no place is left that turns a page\'s bytes into a Blob without allowing for a page that has none');
});

test('the README says how RAR comics are read', () => {
  const at = readme.indexOf('### RAR comics'), section = readme.slice(at, readme.indexOf('### Opening a book from File Explorer')); assert.ok(at > 0, '### RAR comics'); assert.match(section, /whatever the size of the archive/, 'in the RAR section itself'); assert.match(section, /from disk, a page at a time/); assert.match(section, /cover and its page count come from the library/, 'a solid RAR is looked at through the library');
});

test('the library failing is told apart from the library saying no: a 500 (its reader failed) or a code "failed" leaves a book below 2 GiB to the page\'s own engine, to read it and to look at it; a 502 or 503 (the connection to a shared library) is told in the library\'s words at every size below 2 GiB, with no second request', async () => {
  const asked = []; let answer; const fetch = async url => { asked.push(url); return /(rar|zip)-pages/.test(url) ? answer() : { ok: true, status: 200, blob: async () => new Blob(['x']) }; };
  const { openArchive } = loadArchive({ fetch });
  for (const [status, body] of [[500, {}], [500, { error: 'This RAR archive could not be read.' }], [422, { code: 'failed', error: 'This RAR archive could not be read.' }]]) for (const bytes of [30 * MIB, 1.5 * GIB, 2 * GIB - 1]) for (const peek of [false, true]) {
    answer = () => json(status, body); asked.length = 0; assert.equal((await openArchive('/api/book/abc/file', 'a.cbr', { bytes, peek })).engine, 'libarchive', status + ' ' + bytes + ' ' + peek); assert.deepEqual(asked, ['/api/book/abc/rar-pages', '/api/book/abc/file']);
  }
  for (const [status, words] of [[503, 'This book belongs to a shared library that is not connected right now.'], [502, 'The shared library cannot be reached right now.'], [504, 'The shared library did not answer.']]) for (const bytes of [30 * MIB, 1.5 * GIB, 2 * GIB - 1, 2 * GIB]) {
    answer = () => json(status, { error: words }); asked.length = 0; await assert.rejects(openArchive('/api/book/abc/file', 'a.cbr', { bytes }), new RegExp('^Error: ' + words.replace(/\./g, '\\.') + '$'), status + ' ' + bytes); assert.deepEqual(asked, ['/api/book/abc/rar-pages'], 'no second request, no download');
  }
  answer = () => json(500, {}); await assert.rejects(openArchive('/api/book/abc/file', 'a.cbr', { bytes: 2 * GIB }), /could not be read from the library/, 'from 2 GiB up there is no other engine: said at once');
});

test('what is opened is closed again: the page count and the reading of a whole archive let go of it (the page\'s own engine holds the file in memory until it does), also when it fails', async () => {
  let closed = 0; const picture = name => ({ path: '', file: { name, extract: async () => new File(['pic'], name) } });
  const archive = (extractor = null) => ({ engine: 'libarchive', getFilesArray: async () => { if (extractor) throw extractor; return [picture('a.jpg'), picture('b.jpg'), { path: '', file: { name: 'notes.txt', extract: async () => new File(['t'], 'notes.txt') } }]; }, close: async () => { closed++; } });
  const { getArchivePageCount, extractArchiveImages } = loadArchive({ fetch: async () => json(404, {}) });
  assert.equal(await getArchivePageCount(archive()), 2); assert.equal(closed, 1);
  await assert.rejects(getArchivePageCount(archive(new Error('broken'))), /broken/); assert.equal(closed, 2, 'also when listing fails');
  const records = await extractArchiveImages(archive(), () => {}); assert.equal(records.length, 2); assert.equal(closed, 3);
  await assert.rejects(extractArchiveImages(archive(new Error('broken')), () => {}), /broken/); assert.equal(closed, 4, 'also when the listing fails');
});
