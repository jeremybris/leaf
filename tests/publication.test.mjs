// Run with: node --test
// 1.9.40: the pencil on every cover, and the Publication of a book (Ongoing or Completed): the field travels with the other details, the editor has it between Authors and Country of Origin, and the status of a
// manga or light novel series is looked up on AniList. The details of a host's book are sent to the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url), read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const bookMetadata = require('../src/main/book-metadata.cjs'), http = require('../src/main/metadata/http.cjs'), providers = require('../src/main/metadata/providers.cjs');

test('Publication is one of the details a book carries: Ongoing or Completed (or none), kept by a pack, sent between computers, taken away by Delete all Metadata', () => {
  const fields = bookMetadata.META_FIELDS; assert.ok(fields.includes('publication'));
  assert.deepEqual(bookMetadata.PUBLICATIONS, ['Ongoing', 'Completed']);
  for (const value of ['Ongoing', 'Completed', '']) assert.deepEqual(bookMetadata.sanitizePack({ publication: value }), { publication: value }, JSON.stringify(value));
  for (const value of ['Hiatus', 'ongoing', 5, null, {}, ['Ongoing']]) assert.deepEqual(bookMetadata.sanitizePack({ publication: value }), {}, 'refused: ' + JSON.stringify(value));
  assert.equal(bookMetadata.cleanPublication('Completed'), 'Completed'); assert.equal(bookMetadata.cleanPublication('Cancelled'), '');
  const book = { title: 'A', publication: '' }; bookMetadata.applyPack(book, { publication: 'Ongoing' }, 5); assert.equal(book.publication, 'Ongoing'); assert.equal(book.metadataAt, 5);
  const other = { title: 'B', publication: 'Completed', filename: 'b.cbz' }; bookMetadata.applyPack(other, { title: 'B2' }, 6); assert.equal(other.publication, 'Completed', 'a pack without it leaves it as it is');
  const wiped = { title: 'x', filename: 'x.cbz', publication: 'Ongoing', genres: [] }; bookMetadata.wipe(wiped, {}); assert.equal(wiped.publication, '');
  const a = { title: 't', publication: 'Ongoing' }, b = { title: 't', publication: 'Completed' }; assert.notEqual(bookMetadata.signature(a), bookMetadata.signature(b), 'a change of the status is a change of the details');
});

test('the status of a series is read from AniList: FINISHED is Completed, still coming out is Ongoing, a cancelled series is left empty, and only a title that agrees is taken', async () => {
  http.setSpacing({ '*': 0 });
  const answer = media => async () => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ data: { Page: { media } } }), text: async () => '' });
  const ask = async (title, media) => { http.setFetch(answer(media)); return providers.publicationFor({ title }); };
  try {
    assert.equal(await ask('Berserk v01', [{ status: 'RELEASING', title: { romaji: 'Berserk', english: 'Berserk' }, synonyms: [] }]), 'Ongoing');
    assert.equal(await ask('Shomin Sample Volume 02', [{ status: 'FINISHED', title: { romaji: 'Shomin Sample', english: null }, synonyms: [] }]), 'Completed');
    assert.equal(await ask('Naruto v58', [{ status: 'HIATUS', title: { romaji: 'Naruto' }, synonyms: [] }]), 'Ongoing');
    assert.equal(await ask('Naruto v58', [{ status: 'NOT_YET_RELEASED', title: { romaji: 'Naruto' }, synonyms: [] }]), 'Ongoing');
    assert.equal(await ask('Naruto v58', [{ status: 'CANCELLED', title: { romaji: 'Naruto' }, synonyms: [] }]), '', 'cancelled: neither');
    assert.equal(await ask('Naruto v58', [{ status: 'FINISHED', title: { romaji: 'Bleach' }, synonyms: [] }]), '', 'another series: not taken');
    assert.equal(await ask('One Piece 100', [{ status: 'FINISHED', title: { romaji: 'One Piece: Strong World' }, synonyms: [] }, { status: 'RELEASING', title: { romaji: 'One Piece' }, synonyms: [] }]), 'Ongoing', 'the closest title of the list');
    assert.equal(await ask('Dr. Stone 12', [{ status: 'FINISHED', title: { romaji: 'Dr. STONE' }, synonyms: ['Doctor Stone'] }]), 'Completed');
    assert.equal(await ask('Nothing Here 1', []), '');
  } finally { http.setFetch(null); http.setSpacing(null); }
});

test('the status is looked up when a book is matched (a manga or light novel that has none), never for a book that has one, and the setting that leaves a source out leaves it out', () => {
  const src = read('../src/main/metadata/index.cjs');
  assert.ok(src.includes("async function fillPublication(book) {\n    if (book.publication || (settings().disabled || []).includes('anilist')) return;"), 'a status that is there is kept');
  assert.ok(src.includes("subject.kind !== 'comic' && subject.kind !== 'lightnovel'"), 'manga and light novels only');
  assert.ok(src.includes('note(result); await fillPublication(book);'), 'for a book that was found and for one that was not');
  assert.ok(read('../src/main/metadata/http.cjs').includes("'graphql.anilist.co': 800"), 'AniList is asked at a polite pace');
});

test('the editor has Publication on the Tags tab between Authors and Country of Origin, with Ongoing and Completed, and saves it with the other details', () => {
  const src = read('../src/renderer/book-editor.js');
  const at = name => src.indexOf("field('" + name + "'");
  assert.ok(at('Authors') > 0 && at('Authors') < at('Publication') && at('Publication') < at('Country of Origin'), 'between Authors and Country of Origin');
  assert.ok(src.includes("[['', ''], ['Ongoing', 'Ongoing'], ['Completed', 'Completed']]"), 'the two values (and none)');
  assert.ok(src.includes('publication: cleanPublication(t.publication.value)') && src.includes('publication: cleanPublication(source.publication)') && src.includes('t.publication.value = initial.publication'), 'read, kept and saved');
  assert.ok(read('../src/main/main.cjs').includes("if (typeof body.publication === 'string') b.publication = bookMetadata.cleanPublication(body.publication);"), 'the host takes it');
  assert.ok(read('../src/main/main.cjs').includes("publication: old?.publication || ''"), 'a scan keeps it');
});

test('the pencil is on every cover; the details of a host\'s book are sent to the host as the pack the two computers trade, a cover too, and the editor does not offer a folder for it', () => {
  const src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), editor = read('../src/renderer/book-editor.js');
  assert.ok(src.includes('edit.hidden=!isLocalApp;') && !src.includes('edit.hidden=!isLocalApp||!!book.remote'), 'on the books of a shared library too');
  assert.ok(main.includes("async function sendHostDetails(clientId, hostId, fields, cover) {") && main.includes("hostConn.bookCall('POST', '/api/book/' + hostId + '/metadata', { at, fields: pack, ...(cover ? { cover } : {}) })"), 'the one request of the sync');
  assert.ok(main.includes("details.some(key => !['title', 'sortTitle', 'author', 'publisher', 'releaseDate', 'tagline', 'description', 'genres', 'authors', 'countries', 'collection', 'publication'].includes(key))"), 'only details');
  assert.ok(main.includes("if (kind === 'cover' && (req.method === 'PUT' || req.method === 'DELETE'))") && main.includes('{ customCover: picked, metadataCover: false }'), 'a cover chosen for a host\'s book, or taken back');
  assert.ok(editor.includes('parts.reveal.hidden = !showInFolder || Boolean(book.remote);'), 'no folder of this computer for it');
  assert.ok(/\.book-edit-btn\{[^}]*width:min\(29px,var\(--badge,29px\)\)/.test(read('../src/renderer/book-editor.css')), 'the pencil is the size of the heart');
});
