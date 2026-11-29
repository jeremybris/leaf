// Run with: node --test
// Marked up copies (the files the reader writes for a book with pen markings): their names, how a book is linked to them, that a copy stands in for its
// original in the library, "Remove local copy", and the menu items. main.cjs needs Electron, so its functions are cut out of the source text and run with stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const markedUp = require('../src/main/marked-up-copies.cjs');
const annotationCopies = require('../src/main/annotation-copies.cjs');
const userCollectionsModel = require('../src/main/user-collections.cjs');
const { markedUpCopyName, originalNameOfCopy, isMarkedUpCopyName, copyRecord, readingStateOf, linkMarkedUpCopies } = markedUp;
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs');
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' exists');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('unbalanced ' + name);
}
const book = (file, extra = {}) => ({ id: 'id:' + file, path: file, filename: file.split(/[\\/]/).at(-1), format: file.toLowerCase().endsWith('.pdf') ? 'PDF' : 'EPUB', ...extra });

test('a copy is named after its original, with a number when that name is taken', () => {
  assert.equal(markedUpCopyName('Dune.pdf'), 'Dune (with pen markings).pdf');
  assert.equal(markedUpCopyName('Dune.PDF'), 'Dune (with pen markings).pdf');
  assert.equal(markedUpCopyName('Dune.pdf', 2), 'Dune (with pen markings 2).pdf');
  assert.equal(markedUpCopyName('Dune.pdf', 13), 'Dune (with pen markings 13).pdf');
  assert.equal(markedUpCopyName('Dune (2nd ed).pdf'), 'Dune (2nd ed) (with pen markings).pdf');
});

test('the original of a copy is read back from its name', () => {
  assert.equal(originalNameOfCopy('Dune (with pen markings).pdf'), 'Dune.pdf');
  assert.equal(originalNameOfCopy('Dune (with pen markings 2).pdf'), 'Dune.pdf');
  assert.equal(originalNameOfCopy('Dune (with pen markings) (with pen markings).pdf'), 'Dune (with pen markings).pdf', 'a copy of a copy');
  assert.equal(originalNameOfCopy('DUNE (WITH PEN MARKINGS).PDF'), 'DUNE.pdf');
  for (const name of ['Dune.pdf', 'Dune (with pen markings).txt', 'Dune with pen markings.pdf', '(with pen markings).pdf', 'Dune (with pen markings 2.pdf', '', undefined, null])
    { assert.equal(originalNameOfCopy(name), null, String(name)); assert.equal(isMarkedUpCopyName(name), false); }
  for (let n = 1; n < 6; n++) assert.equal(originalNameOfCopy(markedUpCopyName('Some Book.pdf', n)), 'Some Book.pdf');
  assert.equal(isMarkedUpCopyName('A (with pen markings 7).pdf'), true);
});

test('a new copy starts with its original\'s details and reading state, and the original\'s cover and edits', () => {
  const original = book('C:\\Books\\Dune.pdf', { title: 'Dune', author: 'Frank Herbert', isbn: '9780441172719', genres: ['Sci-Fi'], description: 'Sand.', cover: 'http://x/c.jpg', customCover: true, coverStamp: 5, sortTitle: 'Dune', releaseDate: '1965', tagline: 't', collection: 'Dune Chronicles', authors: ['Frank Herbert'], countries: ['US'], metadataChecked: true,
    status: 'Reading', favorite: true, progress: { value: 0.4, locator: null, page: 33 }, lastOpenedAt: 99, pageCount: 412, layout: 'spread', layoutSet: true, annotations: [{ text: 'spice' }] });
  const copy = copyRecord(original, 'C:\\Books\\Dune (with pen markings).pdf');
  assert.equal(copy.path, 'C:\\Books\\Dune (with pen markings).pdf'); assert.equal(copy.markedUpFrom, original.path);
  for (const key of ['title', 'author', 'isbn', 'description', 'cover', 'customCover', 'coverStamp', 'sortTitle', 'releaseDate', 'tagline', 'collection', 'metadataChecked', 'status', 'favorite', 'lastOpenedAt', 'pageCount', 'layout', 'layoutSet'])
    assert.equal(copy[key], original[key], key);
  assert.deepEqual(copy.genres, ['Sci-Fi']); assert.deepEqual(copy.authors, ['Frank Herbert']); assert.deepEqual(copy.countries, ['US']); assert.deepEqual(copy.progress, original.progress); assert.deepEqual(copy.annotations, original.annotations);
  assert.notEqual(copy.progress, original.progress, 'a copy of the object, not the same one'); assert.notEqual(copy.genres, original.genres);
  for (const flag of ['titleEdited', 'authorEdited', 'isbnEdited', 'genresEdited']) assert.equal(copy[flag], true, flag + ' (so a scan keeps them)');
});

test('what a removed copy hands back to its original is only the reading state', () => {
  const back = readingStateOf({ title: 'x', status: 'Read', favorite: false, progress: { page: 80 }, lastOpenedAt: 5, annotations: [], path: 'p', markedUpFrom: 'q' });
  assert.deepEqual(Object.keys(back).sort(), ['annotations', 'favorite', 'lastOpenedAt', 'progress', 'status']);
  assert.equal(back.progress.page, 80);
});

test('a book is linked to the copy written for it (recorded), and to copies found beside it, and a copy knows its original', () => {
  const a = book('C:\\Books\\Dune.pdf', { markedUpCopies: ['C:\\Books\\Dune (with pen markings).pdf'] });
  const aCopy = book('C:\\Books\\Dune (with pen markings).pdf', { markedUpFrom: 'C:\\Books\\Dune.pdf' });
  const b = book('C:\\Books\\Emma.pdf', { title: 'Emma', author: 'Jane Austen', genres: ['Classic'] });
  const bCopy = book('C:\\Books\\Emma (with pen markings).pdf', { title: 'Emma (with pen markings)' });       // made by an earlier version: nothing recorded
  const bCopy2 = book('C:\\Books\\Emma (with pen markings 2).pdf', { title: 'Emma (with pen markings 2)' });
  const lonely = book('C:\\Books\\Kim.pdf');
  const list = [a, aCopy, b, bCopy, bCopy2, lonely];
  assert.equal(linkMarkedUpCopies(list), 2);
  assert.deepEqual(a.markedUpCopies, ['C:\\Books\\Dune (with pen markings).pdf']);
  assert.deepEqual(b.markedUpCopies, ['C:\\Books\\Emma (with pen markings).pdf', 'C:\\Books\\Emma (with pen markings 2).pdf']);
  assert.equal(aCopy.markedUpFrom, 'C:\\Books\\Dune.pdf'); assert.equal(bCopy.markedUpFrom, b.path); assert.equal(bCopy2.markedUpFrom, b.path);
  for (const other of [a, b, lonely]) assert.ok(!('markedUpFrom' in other), other.filename + ' is not a copy');
  for (const other of [aCopy, bCopy, bCopy2, lonely]) assert.ok(!('markedUpCopies' in other), other.filename + ' has no copy of its own');
  assert.deepEqual([bCopy.title, bCopy.author, bCopy.genres], ['Emma', 'Jane Austen', ['Classic']], 'a copy found only by its name takes over its original\'s details the first time');
  bCopy.title = 'My Emma'; bCopy.titleEdited = true; linkMarkedUpCopies(list);
  assert.equal(bCopy.title, 'My Emma', 'and keeps an edit of its own afterwards');
  assert.equal(linkMarkedUpCopies(list), 2, 'running it again changes nothing');
});

test('a copy of a copy belongs to the copy it was made from, not to the first original', () => {
  const a = book('D:\\Dune.pdf'), c1 = book('D:\\Dune (with pen markings).pdf'), c2 = book('D:\\Dune (with pen markings) (with pen markings).pdf');
  linkMarkedUpCopies([a, c1, c2]);
  assert.deepEqual(a.markedUpCopies, ['D:\\Dune (with pen markings).pdf']);
  assert.deepEqual(c1.markedUpCopies, ['D:\\Dune (with pen markings) (with pen markings).pdf']);
  assert.ok(!('markedUpCopies' in c2));
  assert.equal(c1.markedUpFrom, 'D:\\Dune.pdf'); assert.equal(c2.markedUpFrom, 'D:\\Dune (with pen markings).pdf');
});

test('copies left out of the library are still known to their original, through the files on disk', () => {
  const a = book('C:\\Books\\Dune.pdf');
  linkMarkedUpCopies([a], () => true, ['C:\\Books\\Dune (with pen markings).pdf', 'C:\\Books\\Elsewhere (with pen markings).pdf']);
  assert.deepEqual(a.markedUpCopies, ['C:\\Books\\Dune (with pen markings).pdf']);
  assert.ok(!('markedUpFrom' in a));
});

test('names are compared without regard to case, and only within the same folder', () => {
  const a = book('C:\\Books\\dune.PDF'), sameFolder = book('c:\\books\\Dune (with pen markings).pdf'), otherFolder = book('C:\\Elsewhere\\Dune (with pen markings).pdf');
  linkMarkedUpCopies([a, sameFolder, otherFolder]);
  assert.deepEqual(a.markedUpCopies, ['c:\\books\\Dune (with pen markings).pdf']);
  assert.ok(!('markedUpFrom' in otherFolder));
  const b = book('C:\\Books\\Emma.pdf'), far = book('C:\\Elsewhere\\Emma (with pen markings).pdf');
  linkMarkedUpCopies([b, far]);
  assert.ok(!('markedUpCopies' in b), 'a file with that name in another folder is not its copy');
});

test('a copy or an original that no longer exists is forgotten; books that are not PDFs never have a copy; junk in a record is ignored', () => {
  const gone = 'C:\\Books\\Dune (with pen markings).pdf', kept = 'C:\\Books\\Dune (with pen markings 2).pdf';
  const a = book('C:\\Books\\Dune.pdf', { markedUpCopies: [gone, kept, 'C:\\Elsewhere\\Moved.pdf'] });
  linkMarkedUpCopies([a], file => file === kept);
  assert.deepEqual(a.markedUpCopies, [kept]);
  linkMarkedUpCopies([a], () => false);
  assert.ok(!('markedUpCopies' in a));
  const copy = book('C:\\Books\\Emma (with pen markings).pdf', { markedUpFrom: 'C:\\Books\\Emma.pdf' });
  linkMarkedUpCopies([copy], file => file !== 'C:\\Books\\Emma.pdf');
  assert.ok(!('markedUpFrom' in copy), 'the original is gone: the copy is now simply a book (and is not offered for removal)');
  const epub = book('C:\\Books\\Dune.epub'), fake = book('C:\\Books\\Dune (with pen markings).pdf');
  linkMarkedUpCopies([epub, fake]);
  assert.ok(!('markedUpCopies' in epub), 'only a PDF is ever marked up');
  const odd = book('C:\\Books\\Odd.pdf', { markedUpCopies: [null, 5, '', 'C:\\Books\\Odd (with pen markings).pdf'] });
  linkMarkedUpCopies([odd, null, undefined, {}]);
  assert.deepEqual(odd.markedUpCopies, ['C:\\Books\\Odd (with pen markings).pdf']);
});

// ---- what the library shows -----------------------------------------------------------------------------------
const clientBooks = catalog => new Function('catalog', [functionSource('clientBooks'), functionSource('markedUpRoot'), functionSource('markedUpStandIn'), functionSource('remoteBookShape'), functionSource('hostPlaced')].join('\n') + '\nconst fileMayExist = file => catalog.some(book => book.path === file), copyOfThisHost = () => false;\nreturn clientBooks;')(catalog);

test('the library shows the marked-up copy and leaves its original out, so a book never appears twice', () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'] }), copy = book('/b/Dune (with pen markings).pdf', { markedUpFrom: '/b/Dune.pdf' }), other = book('/b/Emma.pdf');
  const shown = clientBooks([orig, copy, other])(true).map(b => b.filename);
  assert.deepEqual(shown, ['Dune (with pen markings).pdf', 'Emma.pdf']);
});

test('the original is shown again when its copy is not in the library (taken out of it, or removed)', () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'] });
  assert.deepEqual(clientBooks([orig, book('/b/Emma.pdf')])(true).map(b => b.filename), ['Dune.pdf', 'Emma.pdf']);
});

test('with several copies the original stays out, and the copies all show; a copy of a copy hides the copy it was made from', () => {
  const orig = book('/b/A.pdf', { markedUpCopies: ['/b/A (with pen markings).pdf', '/b/A (with pen markings 2).pdf'] });
  const c1 = book('/b/A (with pen markings).pdf', { markedUpFrom: '/b/A.pdf', markedUpCopies: ['/b/A (with pen markings) (with pen markings).pdf'] }), c2 = book('/b/A (with pen markings 2).pdf', { markedUpFrom: '/b/A.pdf' });
  const c11 = book('/b/A (with pen markings) (with pen markings).pdf', { markedUpFrom: '/b/A (with pen markings).pdf' });
  assert.deepEqual(clientBooks([orig, c1, c2, c11])(true).map(b => b.filename), ['A (with pen markings 2).pdf', 'A (with pen markings) (with pen markings).pdf']);
});

test('other computers are told which books are marked-up copies, and get no file paths', () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'] }), copy = book('/b/Dune (with pen markings).pdf', { markedUpFrom: '/b/Dune.pdf' }), lone = book('/b/Emma.pdf', { markedUpCopies: ['/elsewhere/E.pdf'] });
  const shown = clientBooks([orig, copy, lone])(false);
  assert.equal(shown.length, 2);
  const c = shown.find(b => b.filename.startsWith('Dune')); assert.equal(c.markedUp, true); assert.ok(!('markedUpFrom' in c) && !('markedUpCopies' in c)); assert.equal(c.standsFor, orig.id, 'which book the copy stands for (1.8.41)'); assert.ok(!('shownAs' in c));
  const e = shown.find(b => b.filename === 'Emma.pdf'); assert.equal(e.markedUp, false); assert.ok(!('markedUpCopies' in e));
  assert.equal(clientBooks([orig, copy])(true).find(b => b.markedUpFrom).markedUpFrom, '/b/Dune.pdf', 'this computer keeps the paths');
});

// ---- "Remove local copy", run for real with stand-ins -----------------------------------------------------------
function removeWorld(catalog, { present = new Set(), trash = async () => {}, failStat = null } = {}) {
  const log = { trashed: [], unlinked: [], persisted: 0 };
  const code = "const fileGone = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';\n" + ['fileMayExist', 'existingMarkedUpCopies', 'localCopyFiles', 'removeLocalCopies'].map(functionSource).join('\n') + '\nreturn removeLocalCopies;';
  const fs = { statSync: file => { if (!present.has(file)) throw Object.assign(new Error('no'), { code: 'ENOENT' }); }, unlinkSync: file => log.unlinked.push(file) };
  const fsp = { stat: async file => { if (failStat) throw Object.assign(new Error('busy'), { code: failStat }); if (!present.has(file)) throw Object.assign(new Error('no'), { code: 'ENOENT' }); return { isFile: () => true, mtimeMs: 1 }; } };
  const shell = { trashItem: async file => { log.trashed.push(file); await trash(file); present.delete(file); } };
  const fn = new Function('catalog', 'fs', 'fsp', 'shell', 'persist', 'coverPathFor', 'libraryReply', 'markedUp', 'annotationCopies', 'userCollectionsModel', 'userCollections', code)(catalog, fs, fsp, shell, () => { log.persisted++; }, id => '/covers/' + id + '.jpg', () => ({ books: catalog.length }), markedUp, { copyFiles: file => [file] }, userCollectionsModel, []);
  return { remove: fn, log, present };
}

test('removing the copy from its own cover: the file goes to the Recycle Bin, the original is back with the copy\'s page, favourite and status', async () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'], progress: { page: 1 }, favorite: false, status: 'Unread', lastOpenedAt: 1, annotations: [] });
  const copy = book('/b/Dune (with pen markings).pdf', { markedUpFrom: '/b/Dune.pdf', progress: { page: 80 }, favorite: true, status: 'Reading', lastOpenedAt: 9, annotations: [{ text: 'x' }] });
  const catalog = [orig, copy], w = removeWorld(catalog, { present: new Set(['/b/Dune.pdf', '/b/Dune (with pen markings).pdf']) });
  const result = await w.remove(copy.id);
  assert.equal(result.ok, true); assert.equal(result.removed, 1);
  assert.deepEqual(w.log.trashed, ['/b/Dune (with pen markings).pdf'], 'to the Recycle Bin, nothing is deleted outright');
  assert.deepEqual(catalog.map(b => b.filename), ['Dune.pdf'], 'the copy\'s record is gone');
  assert.ok(!('markedUpCopies' in orig), 'the original knows of no copy');
  assert.deepEqual([orig.progress.page, orig.favorite, orig.status, orig.lastOpenedAt, orig.annotations.length], [80, true, 'Reading', 9, 1], 'the reading state came back');
  assert.ok(w.log.persisted >= 1); assert.deepEqual(w.log.unlinked, ['/covers/' + copy.id + '.jpg'], 'the copy\'s cover file too');
  assert.deepEqual(clientBooks(catalog)(true).map(b => b.filename), ['Dune.pdf'], 'and the library shows the original again');
});

test('removing from the original\'s cover (its copies were taken out of the library) removes every copy that still exists', async () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf', '/b/Dune (with pen markings 2).pdf', '/b/gone.pdf'] });
  const w = removeWorld([orig], { present: new Set(['/b/Dune (with pen markings).pdf', '/b/Dune (with pen markings 2).pdf']) });
  const result = await w.remove(orig.id);
  assert.equal(result.ok, true); assert.equal(result.removed, 2); assert.equal(w.log.trashed.length, 2);
  assert.ok(!('markedUpCopies' in orig));
});

test('nothing is removed when the copy is already gone, when the book is not a copy, or when the Recycle Bin refuses', async () => {
  const plain = book('/b/Emma.pdf');
  assert.equal((await removeWorld([plain]).remove(plain.id)).gone, true, 'a book with no copy has nothing to remove: it can never be used to delete an ordinary book');
  assert.equal(plain && (await removeWorld([plain], { present: new Set(['/b/Emma.pdf']) }).remove(plain.id)).ok, false);
  const orig = book('/b/A.pdf', { markedUpCopies: ['/b/A (with pen markings).pdf'] });
  const gone = removeWorld([orig]); const result = await gone.remove(orig.id);
  assert.equal(result.gone, true); assert.ok(!('markedUpCopies' in orig), 'the stale record is cleared');
  // the Recycle Bin refuses and the file is still there: nothing changes, and the user is told
  const copy = book('/b/B (with pen markings).pdf', { markedUpFrom: '/b/B.pdf' }), keep = book('/b/B.pdf', { markedUpCopies: [copy.path] }), catalog = [keep, copy];
  const failing = removeWorld(catalog, { present: new Set([copy.path, keep.path]), trash: async () => { throw new Error('locked'); } });
  const r = await failing.remove(copy.id);
  assert.equal(r.ok, false); assert.match(r.error, /Recycle Bin/);
  assert.equal(catalog.length, 2); assert.equal(keep.markedUpCopies.length, 1, 'the records are untouched');
});

test('a book that is not a marked up copy and has none is never offered for removal, whatever id is asked for', async () => {
  const w = removeWorld([book('/b/Emma.pdf')], { present: new Set(['/b/Emma.pdf']) });
  const r = await w.remove('id:/b/Emma.pdf'); assert.equal(r.ok, false); assert.equal(w.log.trashed.length, 0);
  assert.equal((await w.remove('nonsense')).ok, false);
});

// ---- the pieces wired together ----------------------------------------------------------------------------------
test('the menu, the tag, the dialog and the store are wired together', () => {
  const src = read('../src/renderer/src.js'), preload = read('../src/preload/preload.cjs'), store = read('../src/renderer/offline-store.js'), reader = read('../src/renderer/reader.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css');
  assert.match(src, /markedUpFolder\.textContent='Open Containing Folder for Marked-Up Copy'/);
  assert.match(src, /removeLocal\.textContent='Remove Local Copy'/);
  assert.match(src, /menu\.append\(openFolder,collectionItems\.add,goCollection,markRead,colourWhole,download,collectionItems\.remove,markedUpFolder,removeLocal,regroup,remove\)/, '"Remove Local Copy" is directly beneath the marked-up copy\'s folder item');
  assert.match(src, /markedUpFolder\.hidden=!localCopy/);
  assert.match(src, /openFolder\.hidden=!isLocalApp\|\|!!book\.remote\|\|\(ownCopy&&!hasCopies\)/, 'a copy\'s cover has the specific item instead of the ordinary one, which would open the same folder');
  assert.match(src, /localCopy=!!\(window\.leaf\?\.markedUpCopy&&window\.leaf\?\.removeLocalCopy&&\(hasCopies\|\|ownCopy\)\)/, 'nothing without the desktop bridge');
  assert.match(src, /removeLocal\.hidden=isLocalApp\?!localCopy:!isBookCached\(book\.id\)/, 'on another computer it is there for a book saved there');
  assert.match(src, /window\.leaf\.removeLocalCopy\(book\.id\)/);
  assert.match(src, /askRemoveLocalCopy\(/, 'a question comes first');
  assert.ok(!/markedUpCopy\(book\.id,false\)/.test(src), 'no check when the menu opens (the menu does not change under the pointer)');
  assert.match(src, /if\(book\.markedUpFrom\)loadState\(\)/, 'taking a copy out of the library brings the original back');
  assert.match(src, /'Marked up'/); assert.match(src, /'Downloaded'/);
  assert.match(src, /onCachedBooksChange\(\(\)=>render\(\)\);if\(!isLocalApp\)loadCachedBookIds\(\)/);
  assert.match(preload, /removeLocalCopy: id => ipcRenderer\.invoke\('leaf:remove-local-copy', String\(id\)\)/);
  assert.match(html, /id="local-copy-backdrop"[\s\S]*id="local-copy-cancel"[\s\S]*id="local-copy-confirm"/);
  assert.match(css, /\.tag\.marked-tag/); assert.match(css, /\.book-menu-item\.book-menu-wrap\{white-space:normal/);
  assert.match(store, /export function isBookCached\(id\)/); assert.match(store, /export async function removeCachedBook\(id\)/); assert.match(store, /export async function saveCachedBook\(book,blob,\{markedUp=false\}/);
  assert.match(reader, /await saveCachedBook\(currentBook,blob,\{markedUp:true\}\)/, 'on another computer the saved marked up copy is kept there too');
  // main: the copy stands in for the original, is written with the original's details, and the scan keeps and finds links
  assert.match(main, /books: local \? clientBooks\(true\)\.concat\(hostBooksShown\(\)\) : clientBooks\(false\), hostConnection: local \? hostConn\.publicState\(\) : undefined, hostCovers: local \? hostCovers\.status\(\) : undefined, profiles: local \? profilesModel\.publicList\(profiles\) : undefined, activeProfile: local \? homeProfile : undefined, minimizeToTray: local \? minimizeToTray : false, folderCoverUrls/);
  assert.match(main, /const record = markedUp\.copyRecord\(original, target\); bookMetadata\.applyPack\(record, bookMetadata\.packOf\(original\), original\.metadataAt\); catalog\.push\(record\)/);
  assert.match(main, /excludedBookIds\.delete\(copyId\)/);
  assert.match(main, /markedUp\.linkMarkedUpCopies\(next, fileMayExist, diskCopies\)/);
  assert.match(main, /shell\.trashItem\(file\)/);
  assert.match(main, /ipcMain\.handle\('leaf:remove-local-copy'/);
  assert.match(main, /if \(fs\.existsSync\(target\)\) return res\.status\(409\)/);
  assert.match(main, /await fsp\.rm\(temp, \{ force: true \}\)/);
});

// ---- a copy deleted outside Leaf: the original shows again ---------------------------------------------------------
function reconcileWorld(catalog, present) {
  const log = { unlinked: [] };
  const reconcile = new Function('catalog', 'fs', 'fileMayExist', 'coverPathFor', 'markedUp', 'userCollectionsModel', 'userCollections', functionSource('reconcileMarkedUpCopies') + '\nreturn reconcileMarkedUpCopies;')(catalog, { unlinkSync: file => log.unlinked.push(file) }, file => present.has(file), id => '/covers/' + id, markedUp, userCollectionsModel, []);
  return { reconcile, log };
}
test('a copy deleted in Explorer leaves the library and its original shows again, with what the copy had', () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'], progress: { page: 1 }, favorite: false, status: 'Unread', lastOpenedAt: 1, annotations: [] });
  const copy = book('/b/Dune (with pen markings).pdf', { markedUpFrom: '/b/Dune.pdf', progress: { page: 70 }, favorite: true, status: 'Reading', lastOpenedAt: 8, annotations: [] });
  const other = book('/b/Emma.pdf'), catalog = [orig, copy, other], present = new Set(['/b/Dune.pdf', '/b/Dune (with pen markings).pdf', '/b/Emma.pdf']);
  const w = reconcileWorld(catalog, present);
  assert.equal(w.reconcile(), false, 'nothing is deleted: nothing changes');
  assert.deepEqual(clientBooks(catalog)(true).map(b => b.filename), ['Dune (with pen markings).pdf', 'Emma.pdf']);
  present.delete('/b/Dune (with pen markings).pdf');                               // the file is deleted behind Leaf's back
  assert.equal(w.reconcile(), true);
  assert.deepEqual(catalog.map(b => b.filename), ['Dune.pdf', 'Emma.pdf'], 'the copy\'s record is gone');
  assert.ok(!('markedUpCopies' in orig));
  assert.deepEqual([orig.progress.page, orig.favorite, orig.status, orig.lastOpenedAt], [70, true, 'Reading', 8]);
  assert.deepEqual(clientBooks(catalog)(true).map(b => b.filename), ['Dune.pdf', 'Emma.pdf'], 'the library shows the original again');
  assert.deepEqual(w.log.unlinked, ['/covers/' + copy.id]);
  assert.equal(w.reconcile(), false, 'and there is nothing left to do');
});

test('a copy that was taken out of the library and then deleted is forgotten by its original', () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'] });
  const w = reconcileWorld([orig], new Set(['/b/Dune.pdf']));
  assert.equal(w.reconcile(), true); assert.ok(!('markedUpCopies' in orig));
});

test('with several copies only the deleted one goes; the original stays out while one is left', () => {
  const orig = book('/b/A.pdf', { markedUpCopies: ['/b/A (with pen markings).pdf', '/b/A (with pen markings 2).pdf'] });
  const c1 = book('/b/A (with pen markings).pdf', { markedUpFrom: '/b/A.pdf' }), c2 = book('/b/A (with pen markings 2).pdf', { markedUpFrom: '/b/A.pdf' });
  const catalog = [orig, c1, c2], w = reconcileWorld(catalog, new Set(['/b/A.pdf', c2.path]));
  assert.equal(w.reconcile(), true);
  assert.deepEqual(catalog.map(b => b.filename), ['A.pdf', 'A (with pen markings 2).pdf']); assert.deepEqual(orig.markedUpCopies, [c2.path]);
  assert.deepEqual(clientBooks(catalog)(true).map(b => b.filename), ['A (with pen markings 2).pdf']);
});

test('an original deleted outside Leaf leaves its copy as an ordinary book; the copy is never removed for it', () => {
  const orig = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'] }), copy = book('/b/Dune (with pen markings).pdf', { markedUpFrom: '/b/Dune.pdf' });
  const catalog = [orig, copy], w = reconcileWorld(catalog, new Set([copy.path]));
  w.reconcile();
  assert.ok(!('markedUpFrom' in copy) && catalog.includes(copy), 'the copy stays, now just a book');
  assert.deepEqual(clientBooks(catalog)(true).map(b => b.filename), ['Dune (with pen markings).pdf'], 'the library shows the copy (the record of the original goes at the next scan)');
});

test('the check runs at start-up and every few seconds, and the window is told', () => {
  assert.match(main, /  reconcileMarkedUpCopies\(\); baselineMetadata\(\);\n  if \(!pairingPin\.isShort\(networkPin\)\)/, 'at start-up, before anything is shown');
  assert.match(main, /setInterval\(\(\) => \{ try \{ if \(profileSpan \|\| scanRunning\) return; if \(reconcileMarkedUpCopies\(\)\) \{ persist\(\); notifyLibraryChanged\(\); \} \}/);
  assert.match(main, /win\.webContents\.send\('leaf:library-changed', libraryReply\(true\)\)/);
  assert.match(read('../src/preload/preload.cjs'), /onLibraryChanged: callback =>/);
  assert.match(read('../src/renderer/src.js'), /window\.leaf\?\.onLibraryChanged\?\.\(library=>window\.dispatchEvent\(new CustomEvent\('leaf-library',\{detail:library\}\)\)\)/);
});

test('a copy made from a book that was downloaded is a downloaded book too (the mark and the Downloaded filter keep it); the link to the host stays with the downloaded file; a copy of an ordinary book is not', () => {
  const downloaded = book('C:\\Lib\\Downloaded from Host\\Dune.pdf', { downloadedFrom: { id: 'aaaa', name: 'Host' } });
  const copy = copyRecord(downloaded, 'C:\\Lib\\Downloaded from Host\\Dune (with pen markings).pdf'); assert.equal(copy.downloaded, true); assert.equal(copy.downloadedFrom, undefined, 'the link to the host is the downloaded file\'s own: removing the copy must not hand the host anything');
  const again = copyRecord({ ...copy, path: copy.path }, 'C:\\Lib\\Downloaded from Host\\Dune (with pen markings 2).pdf'); assert.equal(again.downloaded, true, 'a copy of a copy of it');
  assert.equal(copyRecord(book('C:\\Lib\\Plain.pdf'), 'C:\\Lib\\Plain (with pen markings).pdf').downloaded, undefined); assert.equal(copyRecord(book('C:\\Lib\\Plain.pdf', { downloaded: false }), 'C:\\Lib\\Plain (with pen markings).pdf').downloaded, undefined);
  assert.equal(markedUp.isDownloadedBook(downloaded), true); assert.equal(markedUp.isDownloadedBook(copy), true); assert.equal(markedUp.isDownloadedBook(book('x.pdf')), false); assert.equal(markedUp.isDownloadedBook(null), false); assert.equal(markedUp.isDownloadedBook({ downloaded: 'yes' }), false);
  const found = book('C:\\Lib\\Downloaded from Host\\Dune (with pen markings).pdf'); linkMarkedUpCopies([downloaded, found]); assert.equal(found.downloaded, true, 'a copy that is only found by its name beside a downloaded book is one too'); assert.equal(found.markedUpFrom, downloaded.path);
  const plainFound = book('C:\\Lib\\Plain (with pen markings).pdf'); linkMarkedUpCopies([book('C:\\Lib\\Plain.pdf'), plainFound]); assert.equal(plainFound.downloaded, undefined);
  assert.ok(main.includes("...(old?.downloaded === true ? { downloaded: true } : {}),"), 'a scan keeps it'); assert.ok(main.includes("shown.push(remoteBookShape(b));") && main.includes("const { markedUpCopies, markedUpFrom, downloadedFrom, downloaded, ...rest } = b, root = markedUpFrom ? markedUpRoot(b) : b, shown = markedUpStandIn(b);"), 'other computers are not told the paths, only which book a copy stands for');
});

test('a copy that earlier versions wrote (its link to the original was recorded, it carries no downloaded flag) gets the flag from the next scan when its original was downloaded; a copy of an ordinary book, or of a copy of one, does not', () => {
  const downloaded = book('C:\\Lib\\Downloaded from Host\\Dune.pdf', { downloadedFrom: { id: 'aaaa', name: 'Host' } });
  const named = book('C:\\Lib\\Downloaded from Host\\Dune (with pen markings).pdf', { markedUpFrom: downloaded.path }), second = book('C:\\Lib\\Downloaded from Host\\Dune (with pen markings 2).pdf', { markedUpFrom: named.path });
  const odd = book('C:\\Lib\\Downloaded from Host\\Dune drawn on.pdf', { markedUpFrom: downloaded.path }), odd2 = book('C:\\Lib\\Downloaded from Host\\Dune drawn on again.pdf', { markedUpFrom: odd.path });
  linkMarkedUpCopies([downloaded, named, second, odd2, odd]); assert.equal(odd2.downloaded, true, 'a copy with a name of its own, made from one: the chain is followed through the recorded links, whatever the order'); assert.equal(named.downloaded, true, 'recorded link, named like a copy'); assert.equal(odd.downloaded, true, 'recorded link, a name of its own'); assert.equal(second.downloaded, true, 'a copy of a copy of it'); assert.equal(downloaded.downloaded, undefined, 'the downloaded file itself keeps its link to the host and gets no flag');
  const fresh = () => ({ named: book(named.path, { markedUpFrom: downloaded.path }), second: book(second.path, { markedUpFrom: named.path }), odd: book(odd.path, { markedUpFrom: downloaded.path }) });
  const reversed = fresh(); linkMarkedUpCopies([reversed.second, reversed.odd, reversed.named, book(downloaded.path, { downloadedFrom: { id: 'aaaa', name: 'Host' } })]); assert.deepEqual([reversed.named.downloaded, reversed.second.downloaded, reversed.odd.downloaded], [true, true, true], 'whatever the order of the list: the copy of a copy comes first here');
  const plain = book('C:\\Lib\\Plain.pdf'), plainCopy = book('C:\\Lib\\Plain (with pen markings).pdf', { markedUpFrom: plain.path }), plainSecond = book('C:\\Lib\\Plain (with pen markings 2).pdf', { markedUpFrom: plainCopy.path });
  linkMarkedUpCopies([plain, plainCopy, plainSecond]); assert.equal(plainCopy.downloaded, undefined); assert.equal(plainSecond.downloaded, undefined, 'a copy of the pen copy of an ordinary book');
  assert.equal(copyRecord(plainCopy, 'C:\\Lib\\Plain (with pen markings 3).pdf').downloaded, undefined, 'and a new copy of that copy');
  const gone = book('C:\\Lib\\Downloaded from Host\\Gone (with pen markings).pdf', { markedUpFrom: 'C:\\Lib\\Downloaded from Host\\Gone.pdf' }); linkMarkedUpCopies([gone], file => file === gone.path); assert.equal(gone.downloaded, undefined); assert.equal(gone.markedUpFrom, undefined, 'its original is not there: nothing is guessed');
});
// ---- The reading state of an annotated text book, shared between its original and its copies (1.8.32) ------------------
test('the page, status and time read of an annotated text book reach its copies (the reader keeps the original open while the copy is made), and a copy\'s reach its original; a PDF\'s pen copy and a loose book are left alone', () => {
  const code = functionSource('shareReadingState') + '\nreturn shareReadingState;';
  const orig = book('/b/Quixote.epub', { markedUpCopies: ['/b/Quixote (with annotations).epub', '/b/missing.epub'], progress: { page: 300 }, status: 'Reading', readSeconds: 70, lastOpenedAt: 5, favorite: true, annotations: [{ id: 'a' }] });
  const copy = book('/b/Quixote (with annotations).epub', { markedUpFrom: '/b/Quixote.epub', progress: { page: 299 }, status: 'Reading', readSeconds: 60, lastOpenedAt: 4, annotations: [{ id: 'a' }, { id: 'b' }] });
  const catalog = [orig, copy];
  const share = new Function('catalog', 'annotationCopies', 'markedUp', code)(catalog, annotationCopies, markedUp);
  share(orig);
  assert.deepEqual([copy.progress.page, copy.status, copy.readSeconds, copy.lastOpenedAt, copy.favorite], [300, 'Reading', 70, 5, true], 'the original\'s state reached its copy');
  assert.equal(copy.annotations.length, 2, 'the annotations are not touched (they are kept by the annotations route)');
  copy.progress = { page: 310 }; copy.readSeconds = 90; share(copy);
  assert.deepEqual([orig.progress.page, orig.readSeconds], [310, 90], 'and the copy\'s reaches the original');
  const pdf = book('/b/Dune.pdf', { markedUpCopies: ['/b/Dune (with pen markings).pdf'], progress: { page: 1 } }), pen = book('/b/Dune (with pen markings).pdf', { markedUpFrom: '/b/Dune.pdf', progress: { page: 80 } });
  catalog.push(pdf, pen); share(pdf); assert.equal(pen.progress.page, 80, 'a PDF\'s pen copy is read on its own');
  const loose = book('/x/Loose.epub', { loose: true, progress: { page: 2 } }); share(loose); share(null); share(book('/b/Alone.epub', { progress: { page: 3 } }));
  assert.ok(main.includes('applyProgress(b, req.body); shareReadingState(b); if (readState.isRead(b.progress) !== wasRead) persist(true);'), 'wired to the progress route'); assert.ok(main.includes('Math.min(seconds, 600); shareReadingState(b); saveSoon();'), 'and the time read'); assert.ok(main.includes('b.lastOpenedAt = openedAt(req.body, b); shareReadingState(b); persist(false);'), 'and opening a book');
});
