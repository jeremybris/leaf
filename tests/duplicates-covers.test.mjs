// Run with: node --test
// Duplicates by title (1.8.25): two books with the same title and length whose file names differ are copies only when their covers are the same picture. A different
// name and a different cover together tell two books apart; either alone does not. The covers are compared only within a cluster of alike titles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findDuplicates, namesAgree } from '../src/renderer/duplicates.js';
import { coverHash, hashDistance, coversAlike, HASH_COLUMNS, HASH_ROWS, ALIKE_DISTANCE } from '../src/renderer/cover-hash.js';

const MB = 1024 * 1024;
let n = 0;
// A book as the library scan makes it from such a file name: "Age of Rebellion - Grand Moff Tarkin" gets the title "Age of Rebellion" (the part after the dash reads like an author).
const book = (filename, { title, pageCount = 25, bytes = 12 * MB, ...extra } = {}) => ({ id: 'b' + (++n), filename, title: title ?? filename.replace(/\.[a-z0-9]+$/i, ''), bytes, pageCount, ...extra });
const tarkin = () => book('Age of Rebellion - Grand Moff Tarkin.zip', { title: 'Age of Rebellion', author: 'Grand Moff Tarkin', pageCount: 25, bytes: 12331881 });
const leia = () => book('Age of Rebellion - Princess Leia.zip', { title: 'Age of Rebellion', author: 'Princess Leia', pageCount: 25, bytes: 12541586 });
const alike = answer => ({ coverAlike: () => answer });

test('the two Age of Rebellion comics (one title, the same length, different names) are duplicates only if their covers are the same picture', () => {
  assert.equal(findDuplicates([tarkin(), leia()], undefined, undefined, alike(false)).groups.length, 0, 'different covers: two books');
  assert.equal(findDuplicates([tarkin(), leia()], undefined, undefined, alike(true)).groups.length, 1, 'the same cover: one book under two names');
  const unknown = findDuplicates([tarkin(), leia()], undefined, undefined, alike(null));
  assert.equal(unknown.groups.length, 0, 'not known yet: not linked'); assert.deepEqual(unknown.wanted.length, 2, 'and the two books are asked for');
  assert.deepEqual(findDuplicates([tarkin(), leia()]).groups.length, 0, 'with no way to compare covers, they are two books');
});

test('either difference alone does not tell two books apart: the same name with different covers, or the same cover with different names', () => {
  const a = book('The Hobbit.epub', { title: 'The Hobbit', pageCount: 300 }), b = book('The Hobbit - J.R.R. Tolkien.epub', { title: 'The Hobbit', author: 'J.R.R. Tolkien', pageCount: 304 });
  assert.equal(findDuplicates([a, b], undefined, undefined, alike(false)).groups.length, 1, 'one name is the other with the author added: one book, whatever the covers');
  const found = findDuplicates([a, b], undefined, undefined, { coverAlike: () => { throw new Error('the covers are not looked at when the names agree'); } });
  assert.equal(found.groups.length, 1); assert.deepEqual(found.wanted, []);
  const c = book('Dune (1965).epub', { title: 'Dune', pageCount: 412 }), d = book('Dune - Deluxe Hardcover Scan.epub', { title: 'Dune', pageCount: 420 });
  assert.equal(findDuplicates([c, d], undefined, undefined, alike(true)).groups.length, 1, 'different names but the same cover: one book');
});

test('whether two file names say the same book: the shorter name\'s words all in the longer, and the numbers the same', () => {
  assert.equal(namesAgree(tarkin(), leia()), false);
  assert.equal(namesAgree(book('The Hobbit.epub'), book('The Hobbit - J.R.R. Tolkien.epub')), true);
  assert.equal(namesAgree(book('hobbit, the.epub'), book('The Hobbit (2nd Edition) [Retail].epub')), true, 'tags and filler do not count');
  assert.equal(namesAgree(book('Batman 001.cbz'), book('Batman 1.cbz')), true, 'the same number written two ways');
  assert.equal(namesAgree(book('Batman 1.cbz'), book('Batman 2.cbz')), false, 'different numbers');
  assert.equal(namesAgree(book('Dune - Frank Herbert.epub'), book('Dune - Brian Herbert.epub')), false, 'one word of three differs');
  assert.equal(namesAgree(book('12345.pdf'), book('12345.pdf')), true, 'no words at all');
});

test('the covers are compared only within a cluster of alike titles, never across the library', () => {
  const asked = [];
  const books = [tarkin(), leia(), book('Batman 1.cbz', { pageCount: 25 }), book('Superman 1.cbz', { pageCount: 25 }), book('Saga Vol 1.cbz', { pageCount: 160 }), book('Saga Vol 2.cbz', { pageCount: 160 })];
  findDuplicates(books, undefined, undefined, { coverAlike: (a, b) => { asked.push([a.filename, b.filename]); return false; } });
  assert.deepEqual(asked, [['Age of Rebellion - Grand Moff Tarkin.zip', 'Age of Rebellion - Princess Leia.zip']]);
});

// ---- the cover hash
const picture = (w, h, shade) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = shade(x / w, y / h), p = (y * w + x) * 4; data[p] = data[p + 1] = data[p + 2] = Math.max(0, Math.min(255, Math.round(v))); data[p + 3] = 255; } return data; };
test('a cover\'s hash: 64 bits from the picture shrunk to a few cells, the same for the picture at another size or a little brighter, different for another picture', () => {
  const gradient = (x, y) => 40 + 180 * Math.sin(x * 7) * Math.cos(y * 5) / 2 + 90;
  const a = coverHash(picture(90, 128, gradient), 90, 128), b = coverHash(picture(45, 64, gradient), 45, 64), c = coverHash(picture(180, 256, (x, y) => gradient(x, y) + 15), 180, 256);
  assert.equal(a.length, HASH_ROWS * 2); assert.equal(HASH_COLUMNS, 9);
  assert.ok(hashDistance(a, b) <= 3, 'the same picture at half the size: ' + hashDistance(a, b)); assert.ok(hashDistance(a, c) <= 3, 'a little brighter: ' + hashDistance(a, c));
  const other = coverHash(picture(90, 128, (x, y) => 40 + 180 * Math.cos(x * 11 + 1) * Math.sin(y * 3 + 2) / 2 + 90), 90, 128);
  assert.ok(hashDistance(a, other) > ALIKE_DISTANCE, 'another picture: ' + hashDistance(a, other));
  assert.equal(coversAlike(a, b), true); assert.equal(coversAlike(a, other), false); assert.equal(coversAlike(a, ''), null); assert.equal(coversAlike(null, b), null);
  assert.equal(hashDistance('', a), 64); assert.equal(coverHash(null, 0, 0), '');
});

test('wired: the covers the rule asks for are hashed (once per cover, kept in localStorage), the duplicates looked at again; with the filter on the copies stand side by side and the order is set aside', () => {
  const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(src.includes("import { coverHash, coversAlike } from './cover-hash.js';"));
  assert.ok(src.includes("const found=findDuplicates(state.books,undefined,undefined,{coverAlike}),signature="), 'the rule may ask about covers');
  assert.ok(src.includes("if(found.wanted.length)hashCovers(found.wanted);"), 'the covers it asks for are hashed');
  assert.ok(src.includes("function knownCoverHash(book){const version=coverVersion(book);if(!version)return '';const entry=loadCoverHashes().get(book.id);return entry&&entry.v===version?entry.hash:null;}"), 'a hash is kept with the cover it was made from');
  assert.ok(src.includes("const COVER_HASH_STORE='leaf-cover-hashes'") && src.includes("localStorage.setItem(COVER_HASH_STORE,"), 'kept across starts');
  assert.ok(src.includes("hash=coverHash(ctx.getImageData(0,0,36,32).data,36,32);}catch{}coverHashing.delete(id);if(hash){loadCoverHashes().set(id,{v:version,hash});saveCoverHashes();scheduleDuplicateRefresh();}"), 'hashed from the cover picture, then the duplicates are looked at again');
  assert.ok(src.includes("$('alphabet-scroll').hidden=sort!=='title'||duplicates;if(duplicates)renderDuplicateGroups(visible);else if(sort==='title')renderAlphabeticalBooks(visible,{collections:!filtering,favorites:favoritesList,posters:favoritePosterList,reverse:state.sortReverse===true});else{renderSortedBooks(visible,sort);drawFavoritePosters(favoritePosterList);}"), 'the Duplicates filter has its own layout, whatever the order chosen');
  assert.ok(src.includes("heading.textContent=group.title+' · '+copies.length+' copies';") && src.includes("section.className='alphabet-section duplicate-group'"), 'a section per book, its copies side by side');
  assert.ok(src.includes("$('sort-button').disabled=duplicates;"), 'the order chip is greyed while the filter is on');
  assert.match(css, /\.duplicate-group h3\{display:flex;align-items:center;gap:10px\}/); assert.match(css, /\.filter-chip:disabled\{opacity:\.5;cursor:default\}/);
});
