'use strict';
// Book details and cover choices are one thing for a book wherever it is. A book can be several records: the book of the library, its marked up copies (one set for each profile), the copy of it that was downloaded from a shared
// library, and the host's book itself. What the person set for any of them (title, author, description, genres, the details found by "Search for Metadata", the cover chosen in the editor or taken from the catalogues) is
// one pack of fields, with the time it was last changed (metadataAt); the record changed last gives its pack to the others, on this computer at once (main.cjs, shareMetadata) and between this computer and a host when they
// are connected (the side that changed last wins, like the page and the layout: copy-sync.cjs). A pack only ever puts values in: a field the sender does not have is left as the receiver has it. Details that were deleted travel as empty values
// ('' , [] , false, and null for the search result), which do replace. Only Node's built-in modules are used.
const crypto = require('node:crypto');

// The details and the cover choice. (Whether a value was typed by the person is not part of it: the one that receives a value that differs from its own keeps it from being replaced by the file's.)
const META_FIELDS = ['title', 'author', 'isbn', 'genres', 'description', 'publisher', 'releaseDate', 'tagline', 'collection', 'sortTitle', 'authors', 'countries', 'publication', 'metadata', 'metadataChecked', 'cover', 'customCover', 'metadataCover', 'coverStamp'];
const EDITED = { title: 'titleEdited', author: 'authorEdited', isbn: 'isbnEdited', genres: 'genresEdited' };
const LIMITS = { title: 300, author: 300, isbn: 40, description: 20000, publisher: 300, releaseDate: 40, tagline: 500, collection: 200, sortTitle: 300 };
const METADATA_LIMIT = 60000;
// Where a series is in its publication (1.9.40): Ongoing or Completed (or not known: '').
const PUBLICATIONS = ['Ongoing', 'Completed'];
const cleanPublication = value => (PUBLICATIONS.includes(value) ? value : '');
const clone = value => (value !== null && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value);
const at = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);

const packOf = book => { const pack = {}; for (const key of META_FIELDS) if (book[key] !== undefined) pack[key] = clone(book[key]); return pack; };
// A cover that was chosen (in the editor, or from the catalogues), as against the picture Leaf makes from the first page, which is the same wherever the file is.
const hasCoverChoice = source => Boolean(source && (source.customCover === true || source.metadataCover === true));
// (what a record holds, as a short fingerprint: the record keeps it to see later whether it changed)
const signature = book => crypto.createHash('sha1').update(JSON.stringify(META_FIELDS.map(key => (book[key] === undefined ? null : book[key])))).digest('hex').slice(0, 20);

// Notes that a record's details changed: its time moves on when what it holds is not what it held. Returns whether it moved.
function touch(book, now = Date.now()) {
  const sig = signature(book);
  if (book.metaSig === sig) return false;
  book.metaSig = sig; book.metadataAt = Math.max(at(now), at(book.metadataAt) + 1); return true;
}
// Remembers what a record holds without calling it a change (a record from before this existed, looked at for the first time).
const baseline = book => { if (typeof book.metaSig !== 'string') book.metaSig = signature(book); };

// Gives a pack to a record: the values in the pack are put in, the fields the pack does not have stay as they are. A title, author, ISBN or list of genres that differs from the record's own is marked as typed, so the file's own
// are not put back by the next scan. `time` is when the pack was last changed.
function applyPack(book, pack, time) {
  for (const key of META_FIELDS) {
    if (pack[key] === undefined) continue;
    if (EDITED[key] && !same(book[key], pack[key])) book[EDITED[key]] = true;
    book[key] = clone(pack[key]);
  }
  book.metaSig = signature(book); if (at(time) > 0) book.metadataAt = at(time);
}

// An address another computer sent: only a plain https address of a site with a name (not an address of this computer, of the home network, or with a password in it).
function safeAddress(value) {
  try {
    const text = String(value); if (text.length > 2000) return false;
    const url = new URL(text); if (url.protocol !== 'https:' || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return Boolean(host) && host !== 'localhost' && !host.endsWith('.localhost') && !host.endsWith('.local') && !host.endsWith('.internal') && !host.includes(':') && !/^[\d.]+$/.test(host) && host.includes('.');
  } catch { return false; }
}
// What the search for metadata found, made safe: shallow, small, with only safe addresses in it.
function scrub(value, depth = 0) {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return /^[a-z][a-z0-9+.\-]*:/i.test(value) && !safeAddress(value) ? '' : value.slice(0, 5000);
  if (depth >= 6) return undefined;
  if (Array.isArray(value)) return value.slice(0, 50).map(item => scrub(item, depth + 1)).filter(item => item !== undefined);
  if (typeof value === 'object') { const out = {}; for (const key of Object.keys(value).slice(0, 60)) { if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue; const item = scrub(value[key], depth + 1); if (item !== undefined) out[key] = item; } return out; }
  return undefined;
}

// What another computer says a book's details are, made safe: only the fields, of the kinds and sizes they have (an empty title is not a title).
function sanitizePack(input) {
  const given = input && typeof input === 'object' && !Array.isArray(input) ? input : {}, pack = {};
  const list = value => (Array.isArray(value) ? value : []).map(item => String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean).slice(0, 100);
  for (const key of META_FIELDS) {
    const value = given[key]; if (value === undefined) continue; if (value === null) { if (key === 'metadata') pack.metadata = null; continue; }
    if (LIMITS[key] !== undefined) { if (typeof value === 'string' && (key !== 'title' || value.trim())) pack[key] = value.slice(0, LIMITS[key]); }
    else if (key === 'publication') { if (value === '' || PUBLICATIONS.includes(value)) pack[key] = value; }
    else if (key === 'cover') { if (typeof value === 'string' && (value === '' || safeAddress(value))) pack[key] = value; }
    else if (key === 'genres' || key === 'authors' || key === 'countries') { if (Array.isArray(value)) pack[key] = list(value); }
    else if (key === 'metadataChecked' || key === 'customCover' || key === 'metadataCover') { if (typeof value === 'boolean') pack[key] = value; }
    else if (key === 'coverStamp') { if (Number.isFinite(Number(value))) pack[key] = Number(value); }
    else if (key === 'metadata') { if (typeof value === 'object' && !Array.isArray(value)) { const clean = scrub(value); if (clean && JSON.stringify(clean).length <= METADATA_LIMIT) pack[key] = clean; } }
  }
  return pack;
}

// Which way the details go between a record of this computer and the host's book: 'push' (this computer changed them last), 'pull' (the host did), or nothing (the same time).
function metadataAction(local, host) {
  const mine = at(local?.metadataAt), theirs = at(host?.metadataAt);
  if (mine > theirs) return 'push'; if (theirs > mine) return 'pull';
  return null;
}

// Takes the details of a record away ("Delete all Metadata"): it holds what its file says and nothing else. `parsed` is what was found from the file (title, author, ISBN, genres); a copy of another book takes that record's (`like`: already wiped)
// and keeps them as its own, the way a new copy does. Returns whether a chosen cover picture was there (the caller takes the picture away).
function wipe(book, parsed, like = null) {
  const hadCover = hasCoverChoice(book), from = like || parsed || {};
  book.title = String(from.title || book.filename || book.title || '').slice(0, LIMITS.title); book.author = String(from.author || '').slice(0, LIMITS.author); book.isbn = String(from.isbn || '').slice(0, LIMITS.isbn); book.genres = Array.isArray(from.genres) ? from.genres.slice(0, 8) : [];
  for (const flag of Object.values(EDITED)) book[flag] = Boolean(like);
  for (const key of ['description', 'publisher', 'releaseDate', 'tagline', 'collection', 'sortTitle', 'cover', 'publication']) book[key] = '';
  book.authors = []; book.countries = []; book.metadata = null; book.metadataChecked = false; book.customCover = false; book.metadataCover = false;
  return hadCover;
}

// The kind of picture a cover file holds (a catalogue's cover is kept as it came), from its first bytes; null when it is not a picture this library keeps.
function imageKind(bytes) {
  if (!bytes || bytes.length < 16) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (bytes.toString('latin1', 0, 3) === 'GIF') return 'gif';
  return null;
}

module.exports = { PUBLICATIONS, cleanPublication, META_FIELDS, packOf, hasCoverChoice, signature, touch, baseline, applyPack, wipe, sanitizePack, safeAddress, metadataAction, imageKind };
