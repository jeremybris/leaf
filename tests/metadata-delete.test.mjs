// Run with: node --test
// "Delete all Metadata" (Settings > Metadata): every record of every book goes back to what its file says, the deletion spreads like any other change of the details (book-metadata.cjs), and the button, its "?" and its question are wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const meta = require('../src/main/book-metadata.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');

function functionSource(text, name) {
  const start = text.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is there');
  let depth = 0, i = text.indexOf(') {', start) + 2, quote = null;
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

const rich = (extra = {}) => ({ title: 'My Dune', titleEdited: true, author: 'Frank', authorEdited: true, isbn: '9780441013593', isbnEdited: true, genres: ['SF'], genresEdited: true, description: 'long', publisher: 'Ace', releaseDate: '1965', tagline: 'tag', collection: 'Dune Chronicles', sortTitle: 'Dune', authors: ['Frank Herbert'], countries: ['US'], metadata: { status: 'matched', source: 'google', rating: { stars: 4.3 } }, metadataChecked: true, cover: 'https://covers.openlibrary.org/x.jpg', customCover: true, metadataCover: false, coverGenerated: true, coverStamp: 5, progress: { value: 0.4 }, favorite: true, status: 'Reading', ...extra });

test('a wiped record holds what its file says and nothing else; a copy takes its original\'s; the cover choice is reported', () => {
  const book = rich({ filename: 'Herbert - Dune.pdf' }), copy = rich({ filename: 'Herbert - Dune (with pen markings).pdf', markedUpFrom: 'x', customCover: false, metadataCover: true });
  assert.equal(meta.wipe(book, { title: 'Dune', author: 'Herbert', isbn: '', genres: [] }), true, 'a chosen cover was there');
  assert.deepEqual([book.title, book.author, book.isbn, book.genres, book.titleEdited, book.authorEdited, book.isbnEdited, book.genresEdited], ['Dune', 'Herbert', '', [], false, false, false, false]);
  assert.deepEqual([book.description, book.publisher, book.releaseDate, book.tagline, book.collection, book.sortTitle, book.cover, book.authors, book.countries, book.metadata, book.metadataChecked, book.customCover, book.metadataCover], ['', '', '', '', '', '', '', [], [], null, false, false, false]);
  assert.deepEqual([book.progress, book.favorite, book.status], [{ value: 0.4 }, true, 'Reading'], 'reading progress, favourites and the status are not details');
  assert.equal(meta.wipe(copy, null, book), true); assert.deepEqual([copy.title, copy.author, copy.titleEdited, copy.authorEdited, copy.genresEdited, copy.metadata, copy.metadataCover], ['Dune', 'Herbert', true, true, true, null, false], 'a copy keeps its original\'s title as its own, the way a new copy does');
  assert.equal(meta.wipe({ filename: 'x.pdf', title: 'x' }, {}), false, 'no chosen cover, none to take away');
  const bare = { filename: 'Untitled.pdf' }; meta.wipe(bare, {}); assert.equal(bare.title, 'Untitled.pdf', 'a file with no title of its own is shown by its file name');
});

test('the deletion is a change like any other: its time moves on, and the empty details replace the ones on another record', () => {
  const book = rich({ filename: 'Herbert - Dune.pdf', metadataAt: 100 }); meta.baseline(book);
  const before = book.metaSig; meta.wipe(book, { title: 'Dune', author: 'Herbert' }); assert.equal(meta.touch(book, 500), true); assert.notEqual(book.metaSig, before); assert.equal(book.metadataAt, 500);
  const sent = meta.sanitizePack(JSON.parse(JSON.stringify(meta.packOf(book)))); assert.equal(sent.metadata, null, 'the search result being gone is said too'); assert.equal(sent.description, ''); assert.deepEqual(sent.genres, []);
  const other = rich({ metadataAt: 100 }); meta.applyPack(other, sent, 500);
  assert.deepEqual([other.title, other.description, other.publisher, other.genres, other.authors, other.metadata, other.metadataChecked, other.customCover, other.cover], ['Dune', '', '', [], [], null, false, false, ''], 'the details are gone there too');
  assert.equal(other.metadataAt, 500); assert.equal(meta.metadataAction(other, book), null, 'and the two agree: nothing is sent back');
  assert.equal(meta.sanitizePack({ title: 'T', metadata: undefined }).metadata, undefined, 'a pack that says nothing about the search result leaves it alone'); assert.equal(meta.sanitizePack({ title: 'T', description: null }).description, undefined, 'only the search result can be said to be gone with a null');
});

test('the deletion runs on every record: the book, its marked-up copies of every profile, a loose book; it takes the chosen covers away and scans', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-wipe-')), coverPathFor = id => path.join(dir, id + '.jpg');
  const root = rich({ id: 'root', path: '/lib/Herbert - Dune.pdf', filename: 'Herbert - Dune.pdf' }), mine = rich({ id: 'mine', path: '/lib/Herbert - Dune (with pen markings).pdf', filename: 'Herbert - Dune (with pen markings).pdf', markedUpFrom: '/lib/Herbert - Dune.pdf' });
  const parked = rich({ id: 'parked', path: '/lib/Herbert - Dune (with pen markings 2).pdf', filename: 'Herbert - Dune (with pen markings 2).pdf', markedUpFrom: '/lib/Herbert - Dune.pdf', progress: { value: 0.9 } }), loose = rich({ id: 'loose', path: '/tmp/Austen - Emma.pdf', filename: 'Austen - Emma.pdf', title: 'Emma!', customCover: false, coverGenerated: false });
  for (const id of ['root', 'mine', 'parked']) fs.writeFileSync(coverPathFor(id), 'JPEG');
  const stub = file => { const base = path.basename(file, '.pdf'), [author, title] = base.includes(' - ') ? base.split(' - ') : ['', base]; return { title, author, isbn: '', genres: [] }; };
  const body = [
    'const catalog = [root, mine]; const profileStore = { p2: { fields: {}, copies: [parked] } }; const looseBooks = new Map([[loose.id, loose]]); const calls = [];',
    'const persist = () => calls.push("persist"); const scanLibraryNow = async () => { calls.push("scan"); }; const notifyLibraryChanged = () => calls.push("notify");',
    lineOf('const isCopyRecord ='), lineOf('const parkedCopies ='), functionSource(main, 'metadataFamily'), 'async ' + functionSource(main, 'deleteAllMetadataNow'), 'return { deleteAllMetadataNow, calls };',
  ].join('\n');
  const w = new Function('root', 'mine', 'parked', 'loose', 'path', 'fsp', 'coverPathFor', 'bookMetadata', 'filenameMeta', 'readEpub', body)(root, mine, parked, loose, path, fs.promises, coverPathFor, meta, stub, () => ({}));
  const result = await w.deleteAllMetadataNow(); assert.deepEqual(result, { books: 4 }); assert.deepEqual(w.calls, ['persist', 'scan', 'notify'], 'saved, scanned (the Cover Scan makes the first pages\' covers again), the window told');
  for (const book of [root, mine, parked]) { assert.deepEqual([book.title, book.author, book.description, book.metadata, book.customCover, book.genres], ['Dune', 'Herbert', '', null, false, []], book.id); assert.equal(fs.existsSync(coverPathFor(book.id)), false, book.id + ' has no chosen cover picture'); assert.equal(book.coverGenerated, false, book.id); assert.ok(book.coverStamp > 5, book.id + ': the cover is asked for again'); assert.ok(book.metadataAt > 0, book.id); }
  assert.deepEqual([mine.titleEdited, parked.titleEdited, root.titleEdited], [true, true, false]); assert.deepEqual(parked.progress, { value: 0.9 }, 'what the profile read stays');
  assert.deepEqual([loose.title, loose.author, loose.coverGenerated], ['Emma', 'Austen', false]);
});

test('wired: the button asks first, is off while a search runs, is for this computer, and the description stands behind the "?"', () => {
  assert.ok(html.includes('id="metadata-delete" type="button" title="Delete All Metadata: take the details of every book away">Delete All Metadata</button>'), 'the button, at the bottom of the Metadata tab');
  const tools = html.slice(html.indexOf('id="metadata-tools"'), html.indexOf('id="library-settings-cancel"'));
  assert.ok(tools.indexOf('id="metadata-btn"') < tools.indexOf('data-help="help-metadata-search"') && tools.indexOf('data-help="help-metadata-search"') < tools.indexOf('id="metadata-delete"'), 'Search for Metadata, then its "?" directly to the right, then Delete all Metadata');
  assert.ok(src.includes("title:'Delete all metadata?'") && src.includes("confirm:'Delete All Metadata',input:false,danger:true") && src.includes("request('/api/metadata/delete',{method:'POST',body:'{}'})"), 'asked first, in the pop-up over Settings');
  assert.ok(src.includes("if(metadataBusy()){toast('A search for metadata is running. Cancel it first.');return;}") && src.includes("wipe.disabled=busy;"), 'not while a search runs');
  assert.ok(src.includes("$('metadata-delete').onclick=deleteAllMetadata;"));
  const at = main.indexOf("web.post('/api/metadata/delete'"); assert.ok(at > 0); const route = main.slice(at, at + 700);
  assert.ok(route.includes('if (!localRequest(req)) return res.status(403)') && route.includes('status.running || status.covers > 0') && route.includes('await deleteAllMetadata()'), 'this computer only, and not while a search runs');
  assert.ok(main.includes('const run = scanChain.then(async () => { await waitForSpan(); scanRunning = true; try { return await deleteAllMetadataNow(); }'), 'one at a time with the scans and the profile changes');
  assert.ok(readme.includes('**Delete All Metadata**') && readme.includes('Settings > Metadata (1.8.54)'));
});
