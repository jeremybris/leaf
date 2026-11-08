// Run with: node --test
// Book details and cover choices are one thing for a book wherever it is: the rules (src/main/book-metadata.cjs), what is given to a book's copies (cut out of main.cjs, run on real files), and how it is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const meta = require('../src/main/book-metadata.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');

function functionSource(text, name) {
  const start = text.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is there');
  let depth = 0, i = text.indexOf(') {', start) + 2, quote = null;   // (the brace of the body, not one of a parameter)
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); continue; }
    if (c === '{') depth++; else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error('no end for ' + name);
}
const lineOf = start => { const at = main.indexOf(start); assert.ok(at >= 0, start + ' is there'); return main.slice(at, main.indexOf('\n', at)); };

test('a pack is the details and the cover choice; whoever receives one marks what differs as typed, keeps a title, and a pack only puts values in', () => {
  const book = { id: 'a', title: 'Dune', titleEdited: false, author: 'F. Herbert', authorEdited: false, description: 'old', genres: ['SF'], customCover: false, path: 'D:\\x.pdf', progress: { value: .5 } };
  const pack = meta.packOf(book); assert.equal('progress' in pack, false, 'the page is not a detail'); assert.equal('titleEdited' in pack, false, 'nor is whether it was typed'); assert.equal('path' in pack, false);
  const other = { id: 'b', title: 'Dune (copy)', titleEdited: true, author: 'F. Herbert', authorEdited: false, description: '', genres: [], publisher: 'Ace', metadata: { status: 'matched' } };
  meta.applyPack(other, { ...pack, title: 'Dune', description: 'new', genres: ['SF', 'Classic'] }, 500);
  assert.deepEqual([other.title, other.description, other.genres, other.metadataAt], ['Dune', 'new', ['SF', 'Classic'], 500]);
  assert.deepEqual([other.titleEdited, other.authorEdited, other.genresEdited], [true, false, true], 'a title and genres that differ are marked typed (a scan would put the file\'s back); an author that is the same is not');
  assert.deepEqual([other.publisher, other.metadata], ['Ace', { status: 'matched' }], 'what the pack does not have stays as the receiver has it: a book that was never looked at cannot wipe the details of one that was');
  meta.applyPack(other, { description: 'x' }, 0); assert.equal(other.title, 'Dune'); assert.equal(other.author, 'F. Herbert');
});

test('the time of a record moves only when what it holds changed; a record from before is looked at without calling that a change', () => {
  const book = { title: 'A', author: 'B' };
  meta.baseline(book); assert.equal(book.metadataAt, undefined); assert.equal(meta.touch(book, 1000), false, 'nothing changed');
  book.description = 'typed'; assert.equal(meta.touch(book, 1000), true); assert.equal(book.metadataAt, 1000); assert.equal(meta.touch(book, 2000), false, 'the same again is not a change');
  book.customCover = true; book.coverStamp = 5; assert.equal(meta.touch(book, 900), true); assert.equal(book.metadataAt, 1001, 'never earlier than the last change');
  assert.equal(meta.hasCoverChoice(book), true); assert.equal(meta.hasCoverChoice({ coverGenerated: true }), false, 'the picture made from the first page is not a choice');
  assert.equal(meta.metadataAction({ metadataAt: 5 }, { metadataAt: 3 }), 'push'); assert.equal(meta.metadataAction({ metadataAt: 3 }, { metadataAt: 5 }), 'pull'); assert.equal(meta.metadataAction({ metadataAt: 4 }, { metadataAt: 4 }), null); assert.equal(meta.metadataAction({}, {}), null);
});

test('what another computer sends is made safe: only these fields, of these kinds and sizes, and only plain https addresses of sites with a name', () => {
  const pack = meta.sanitizePack({ title: 'x'.repeat(1000), author: 7, genres: ['a', '', ' b ', 5, ...Array(200).fill('z')], customCover: 'yes', metadataCover: true, coverStamp: '12', metadata: { status: 'matched' }, path: 'C:\\evil', progress: { value: 1 }, metadataAt: 1, favorite: true, description: 'ok' });
  assert.deepEqual(Object.keys(pack).sort(), ['coverStamp', 'description', 'genres', 'metadataCover', 'metadata', 'title'].sort());
  assert.equal(pack.title.length, 300); assert.equal(pack.genres.length, 100); assert.equal(pack.genres[1], 'b'); assert.equal(pack.coverStamp, 12);
  assert.equal('metadata' in meta.sanitizePack({ metadata: { big: Array(60).fill('x'.repeat(5000)) } }), false, 'a search result is a few KB, not this'); assert.equal(meta.sanitizePack({ metadata: { big: 'x'.repeat(300000) } }).metadata.big.length, 5000, 'a long text is cut'); assert.deepEqual(meta.sanitizePack(null), {}); assert.deepEqual(meta.sanitizePack([1, 2]), {});
  const safe = meta.sanitizePack({ title: '   ', cover: 'http://127.0.0.1:47281/api/state', metadata: { url: 'https://openlibrary.org/books/1', covers: [{ url: 'https://covers.openlibrary.org/b/id/1-L.jpg' }, { url: 'http://192.168.1.5/x.jpg' }, { url: 'file:///C:/secret' }], deep: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } } });
  assert.equal('title' in safe, false, 'an empty title is not a title'); assert.equal('cover' in safe, false, 'an address of this computer or of the home network is not kept');
  assert.deepEqual(safe.metadata.covers.map(item => item.url), ['https://covers.openlibrary.org/b/id/1-L.jpg', '', ''], 'only plain https addresses of a site with a name stay'); assert.equal(safe.metadata.url, 'https://openlibrary.org/books/1');
  assert.equal(JSON.stringify(safe.metadata.deep), '{"a":{"b":{"c":{"d":{}}}}}', 'what is nested too deep is left out');
  assert.equal(meta.sanitizePack({ cover: 'https://covers.openlibrary.org/b/id/9-L.jpg' }).cover, 'https://covers.openlibrary.org/b/id/9-L.jpg');
  for (const bad of ['https://localhost/x', 'https://10.0.0.5/x', 'https://[::1]/x', 'https://user:pw@example.com/x', 'https://intranet/x', 'https://printer.local/x', 'ftp://example.com/x']) assert.equal(meta.safeAddress(bad), false, bad);
  assert.equal(meta.imageKind(Buffer.from('ffd8ffe0' + 'aa'.repeat(20), 'hex')), 'jpeg'); assert.equal(meta.imageKind(Buffer.from('<html>aaaaaaaaaaaaaaaaaaaaa')), null);
});

function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-meta-')), coverPathFor = id => path.join(dir, id + '.jpg');
  const root = { id: 'root', path: '/lib/Dune.pdf', title: 'Dune', progress: { value: 0 } }, mine = { id: 'mine', path: '/lib/Dune (with pen markings).pdf', markedUpFrom: '/lib/Dune.pdf', title: 'Dune' };
  const other = { id: 'other', path: '/lib/Dune (with pen markings 2).pdf', markedUpFrom: '/lib/Dune.pdf', title: 'Dune' }, stranger = { id: 'stranger', path: '/lib/Emma.pdf', title: 'Emma' };
  const body = [
    'const catalog = [root, mine, stranger]; const profileStore = { p2: { fields: {}, copies: [other] } }; const persisted = []; const persistSoon = () => persisted.push(1);',
    lineOf('const isCopyRecord ='), lineOf('const parkedCopies ='), functionSource(main, 'metadataFamily'), 'async ' + functionSource(main, 'giveCover'), functionSource(main, 'shareMetadata'), functionSource(main, 'metadataChanged'),
    'return { metadataFamily, shareMetadata, metadataChanged, persisted };',
  ].join('\n');
  const api = new Function('root', 'mine', 'other', 'stranger', 'fsp', 'coverPathFor', 'bookMetadata', 'console', body)(root, mine, other, stranger, fs.promises, coverPathFor, meta, console);
  return { ...api, root, mine, other, stranger, coverPathFor, dir };
}

test('details changed on any record of a book reach all the others, also a copy another profile made and the cover picture', async () => {
  const w = world();
  const family = w.metadataFamily(w.mine); assert.equal(family.root, w.root); assert.deepEqual(family.members.map(item => item.id).sort(), ['mine', 'other', 'root'], 'the book, its copy and the other profile\'s copy; not another book');
  assert.deepEqual(w.metadataFamily(w.stranger).members, [w.stranger], 'a book with no copies has only itself');
  meta.baseline(w.mine); w.mine.title = 'Dune Messiah'; w.mine.description = 'typed on the copy'; w.mine.customCover = true; w.mine.coverStamp = 77; fs.writeFileSync(w.coverPathFor('mine'), Buffer.from('JPEG-A'));
  w.metadataChanged(w.mine); await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual([w.root.title, w.other.title, w.root.description, w.other.description], ['Dune Messiah', 'Dune Messiah', 'typed on the copy', 'typed on the copy']);
  assert.ok(w.mine.metadataAt > 0 && w.root.metadataAt === w.mine.metadataAt && w.other.metadataAt === w.mine.metadataAt, 'the same time on all of them');
  assert.equal(fs.readFileSync(w.coverPathFor('root'), 'utf8'), 'JPEG-A'); assert.equal(fs.readFileSync(w.coverPathFor('other'), 'utf8'), 'JPEG-A'); assert.equal(w.root.coverGenerated, true); assert.equal(w.stranger.title, 'Emma');
  assert.ok(w.persisted.length >= 1, 'saved after');
  // the cover choice is taken back: the pictures chosen go, the cover scan makes the first page's again
  w.mine.customCover = false; w.mine.coverStamp = 99; w.metadataChanged(w.mine); await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(fs.existsSync(w.coverPathFor('root')) || fs.existsSync(w.coverPathFor('other')), false); assert.deepEqual([w.root.customCover, w.root.coverGenerated, w.other.coverGenerated], [false, false, false]);
  fs.rmSync(w.dir, { recursive: true, force: true });
});

test('wired: every place that changes details or the cover tells it; the scan keeps the time; the host takes details from a computer that has the PIN, in one request, and nothing else of the library', () => {
  for (const call of ["if (Object.keys(body).some(key => key !== 'favorite')) metadataChanged(b);", "{ metadataChanged(b); persist(); } else persistSoon(); res.json(b);", "b.coverStamp = Date.now(); metadataChanged(b); persist(); res.json(b);", "metadataChecked: true }); metadataChanged(b); persist(); res.json(b);", "{ force: true }); metadataChanged(b); persist(false); res.json(b); }", "settleCover(b).then(() => metadataChanged(b))"]) assert.ok(main.includes(call), call.slice(0, 70));
  assert.ok(main.includes("persist: book => { if (book) metadataDirty.add(book); try { flushMetadataDirty(); }") && main.includes("metadataDirty.add(book); return book; } });"), 'what the search for metadata writes is noticed when it saves');
  assert.ok(main.includes("...(Number(old?.metadataAt) > 0 ? { metadataAt: Number(old.metadataAt) } : {}), ...(typeof old?.metaSig === 'string' ? { metaSig: old.metaSig } : {}), ...(old?.metaLinked === true ? { metaLinked: true } : {})"), 'a scan does not forget the time or the link with the host');
  assert.ok(main.includes("bookMetadata.applyPack(record, bookMetadata.packOf(original), original.metadataAt); catalog.push(record);"), 'a new copy starts with all the details');
  assert.ok(main.includes("bookMetadata.applyPack(record, bookMetadata.sanitizePack(hostBook), 0); record.metaLinked = true;"), 'a downloaded book starts with all the details of the host\'s');
  assert.ok(main.includes("original.metaLinked ? bookMetadata.metadataAction(original, hostOriginal) : 'pull'") && main.includes("await pullMetadata(original, hostOriginal)") && main.includes("await pushMetadata(original, hostId)") && main.includes("{ pictureOnly: true }"), 'the downloaded book and the host\'s are kept alike; a book not looked at yet is pulled whole; a picture that did not come is asked for again');
  assert.ok(main.includes("reconcileMarkedUpCopies(); baselineMetadata();"));
  assert.ok(main.includes("web.use('/api/book/:id/metadata', express.json({ limit: '10mb' }));"), 'the picture is in the same request');
  assert.ok(main.includes("web.get('/api/book/:id/cover', async (req, res) => {\n    const b = bookById(req.params.id, req);") && main.includes("!bookMetadata.safeAddress(b.cover)"), 'the cover of a copy another profile made is served to the one that asks as that profile; a cover address is only fetched when it is safe');
  const start = main.indexOf('function accessGate(req, res, next) {'), end = main.indexOf('\n}\n', start) + 2;
  const gate = new Function('localRequest', 'networkEnabled', 'networkLocalOnly', 'sharing', 'safeEqual', 'networkSession', main.slice(start, end + 1) + '\nreturn accessGate;')(() => false, true, false, { isPrivateAddress: () => true }, (a, b) => a === b, 'sess');
  const run = (method, route, cookie = 'leaf_session=sess') => { const result = { next: false, status: 0 }, res = { status(code) { result.status = code; return this; }, json() { return this; }, send() { return this; }, sendStatus(code) { result.status = code; return this; } }; gate({ method, path: route, headers: { cookie }, socket: { remoteAddress: '192.168.1.5' } }, res, () => { result.next = true; }); return result; };
  assert.equal(run('POST', '/api/book/abcdef0123456789abcd/metadata').next, true); assert.equal(run('POST', '/api/book/abcdef0123456789abcd/metadata', '').status, 401);
  for (const [method, route] of [['PUT', '/api/book/abcdef0123456789abcd'], ['PUT', '/api/book/abcdef0123456789abcd/cover'], ['DELETE', '/api/book/abcdef0123456789abcd/cover'], ['POST', '/api/book/abcdef0123456789abcd/match']]) assert.equal(run(method, route).status, 403, method + ' ' + route + ' stays with the computer itself');
});
