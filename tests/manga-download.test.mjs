// Run with: node --test
// Manga or not, for a downloaded copy (2.0.14): it is the book's, not the file's. A copy downloaded from a shared library says what the host says (there the book may be in a folder called Manga, or have been found Manga before
// it was coloured; the downloaded file is in "Downloaded from ...", and may be in colour, so the look at its pages would say Not Manga).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const markedUp = require('../src/main/marked-up-copies.cjs'), copySync = require('../src/main/copy-sync.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');

test('a downloaded copy starts with the host\'s verdict, and remembers that it is the host\'s', () => {
  const yes = markedUp.downloadedCopyRecord({ hostId: 'abc', title: 'Shomin Sample 10', manga: 'yes', layout: 'manga-offset', layoutSet: false }, 'C:/lib/Downloaded from Desktop/Shomin Sample Volume 10.cbz', 'Desktop');
  assert.equal(yes.manga, 'yes'); assert.equal(yes.mangaFromHost, 'yes'); assert.equal(yes.downloadedFrom.id, 'abc');
  const no = markedUp.downloadedCopyRecord({ hostId: 'abd', manga: 'no' }, 'C:/lib/x.cbz', 'Desktop'); assert.equal(no.manga, 'no'); assert.equal(no.mangaFromHost, 'no');
  const open = markedUp.downloadedCopyRecord({ hostId: 'abe' }, 'C:/lib/y.cbz', 'Desktop'); assert.ok(!('manga' in open) && !('mangaFromHost' in open), 'a book the host has not decided is looked at here');
  const odd = markedUp.downloadedCopyRecord({ hostId: 'abf', manga: true }, 'C:/lib/z.cbz', 'Desktop'); assert.ok(!('manga' in odd), 'only yes or no');
});

test('a marked up or coloured copy made from a book is Manga when the book is', () => {
  const copy = markedUp.copyRecord({ path: 'C:/lib/a.cbz', manga: 'yes', mangaManual: true, title: 'A' }, 'C:/lib/a (in colour).cbz'); assert.equal(copy.manga, 'yes'); assert.equal(copy.mangaManual, true);
  assert.ok(!('manga' in markedUp.copyRecord({ path: 'C:/lib/b.cbz', title: 'B' }, 'C:/lib/b (in colour).cbz')));
});

test('the host\'s word is taken once for each answer it gives, never over the Manga button', () => {
  assert.equal(copySync.mangaAction({ manga: 'no' }, 'yes'), 'pull', 'a copy found Not Manga before 2.0.14 is put right');
  assert.equal(copySync.mangaAction({}, 'yes'), 'pull'); assert.equal(copySync.mangaAction({ manga: 'yes' }, 'no'), 'pull');
  assert.equal(copySync.mangaAction({ manga: 'no', mangaFromHost: 'yes' }, 'yes'), null, 'taken already: what was changed here since stays');
  assert.equal(copySync.mangaAction({ manga: 'no', mangaFromHost: 'yes' }, 'no'), 'pull', 'the host changed its answer');
  assert.equal(copySync.mangaAction({ manga: 'no', mangaManual: true }, 'yes'), null, 'the person pressed the Manga button here');
  assert.equal(copySync.mangaAction({ manga: 'no' }, undefined), null); assert.equal(copySync.mangaAction({ manga: 'no' }, 'maybe'), null); assert.equal(copySync.mangaAction(null, 'yes'), null);
});

test('wired: the sync takes it for the copy and the copies made from it (with the Manga orientation when nobody chose one); the button is the person\'s word; the scan keeps both notes; the host says a copy is what its original is', () => {
  assert.ok(main.includes("const hostManga = [hostOriginal && hostOriginal.manga, host.manga].find(value => value === 'yes' || value === 'no');"));
  assert.ok(main.includes("if (copySync.mangaAction(original, hostManga) === 'pull') { for (const member of family) { member.manga = hostManga; member.mangaFromHost = hostManga; if (!member.layoutSet) member.layout = layoutFor(member); } changedHere = true; }"));
  assert.ok(main.includes("if (req.body.manual === true) { b.manga = req.body.manga ? 'yes' : 'no'; b.mangaManual = true; persist(false); }"));
  assert.ok(main.includes("...(old?.mangaManual === true ? { mangaManual: true } : {}), ...(old?.mangaFromHost === 'yes' || old?.mangaFromHost === 'no' ? { mangaFromHost: old.mangaFromHost } : {}),"));
  assert.ok(main.includes("const rootManga = root !== b && !b.mangaManual && (root.manga === 'yes' || root.manga === 'no') ? { manga: root.manga } : {};"));
  // a book found to be Manga follows the Manga default wherever its file is
  assert.ok(main.includes("book.manga === 'yes' && !isMangaPath(root, folder) ? defaultMangaLayout : bookDefaultLayout(root, folder)"));
});

test('on this computer too: a copy takes its book\'s verdict when the copies are linked; a coloured copy of a book never looked at is undecided again; the Manga button on a copy stays', () => {
  const layoutOf = book => book.manga === 'yes' ? 'manga-offset' : 'single-fit';
  const book = { path: 'C:/lib/a.cbz', manga: 'yes' }, coloured = { path: 'C:/lib/a (in colour).cbz', markedUpFrom: 'C:/lib/a.cbz', manga: 'no', layout: 'single-fit', layoutSet: false };
  const chosen = { path: 'C:/lib/a (with pen markings).cbz', markedUpFrom: 'C:/lib/a (in colour).cbz', manga: 'no', layout: 'single-height', layoutSet: true }, pressed = { path: 'C:/lib/a (in colour 2).cbz', markedUpFrom: 'C:/lib/a.cbz', manga: 'no', mangaManual: true };
  const fresh = { path: 'C:/lib/b.cbz' }, freshColoured = { path: 'C:/lib/b (in colour).cbz', markedUpFrom: 'C:/lib/b.cbz', manga: 'no' }, freshMarked = { path: 'C:/lib/b (with pen markings).cbz', markedUpFrom: 'C:/lib/b.cbz', manga: 'no' }, lone = { path: 'C:/lib/c (in colour).cbz', manga: 'no' };
  assert.equal(markedUp.inheritManga([book, coloured, chosen, pressed, fresh, freshColoured, freshMarked, lone, null], layoutOf), 3);
  assert.deepEqual([coloured.manga, coloured.layout], ['yes', 'manga-offset']); assert.deepEqual([chosen.manga, chosen.layout], ['yes', 'single-height'], 'a copy of a copy, and an orientation somebody chose stays'); assert.equal(pressed.manga, 'no');
  assert.ok(!('manga' in freshColoured), 'looked at again by the reader'); assert.equal(freshMarked.manga, 'no', 'a copy with pen markings has the pages of its book: its verdict stands'); assert.equal(lone.manga, 'no', 'a file only named like a copy');
  assert.equal(markedUp.inheritManga([book, coloured, chosen, pressed], layoutOf), 0, 'nothing left to do');
  assert.ok(main.includes('markedUp.linkMarkedUpCopies(next, fileMayExist, diskCopies); markedUp.inheritManga(next, layoutFor);') && main.includes('markedUp.linkMarkedUpCopies(catalog, fileMayExist); markedUp.inheritManga(catalog, book => layoutFor(book));'));
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.ok(reader.includes(String.raw`manga=colorState.mono===true||/ \(in colour(?: \d+)?\)\.[a-z0-9.]+$/i.test(String(book.filename||''));}`), 'a copy Leaf coloured was black and white');
});
