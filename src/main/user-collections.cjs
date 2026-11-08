'use strict';
// Collections the person makes themselves (⋮ on a cover > Add to Collection): a name they choose and the books they put in it. Each shows as a folder tab in the sidebar, under Favorites.
// They are not the series "collections" that All Books builds from the names of books. A collection is { id, name, createdAt, updatedAt, bookIds }; updatedAt is when it last changed
// (made, a book added or taken out, renamed), which orders the short list in the Add to Collection menu. The list is kept with the library (library.json). Every function changes the list it is given.

const MAX_NAME = 60, MAX_COLLECTIONS = 500, MAX_BOOKS = 100000;

// One line of ordinary text: control characters become spaces, characters that show nothing (zero width, soft hyphen, byte order mark) are dropped, runs of spaces become one, no spaces at the ends,
// and letters with accents are written one way (a name typed and the same name pasted from elsewhere are the same name).
const cleanName = value => String(value ?? '').normalize('NFC').replace(new RegExp('[\u200b-\u200d\u2060\u00ad\ufeff]', 'g'), '').replace(new RegExp('[\u0000-\u001f\u007f-\u009f\u2028\u2029]', 'g'), ' ').replace(/\s+/g, ' ').trim();
const sameName = (a, b) => cleanName(a).toLocaleLowerCase() === cleanName(b).toLocaleLowerCase();

// The message to show for a name that cannot be used (null when it can). exceptId: the collection being renamed, which may keep its own name.
function nameError(list, name, exceptId = null) {
  const clean = cleanName(name);
  if (!clean) return 'Type a name for the collection.';
  if (clean.length > MAX_NAME) return 'A collection name can have at most ' + MAX_NAME + ' characters.';
  if (list.some(collection => collection.id !== exceptId && sameName(collection.name, clean))) return 'There is already a collection named “' + clean + '”.';
  return null;
}

// What was saved with the library, made safe to use: only well-formed collections, one of each id and name, only text ids of books.
function sanitize(saved) {
  const list = [], ids = new Set();
  for (const item of Array.isArray(saved) ? saved : []) {
    if (list.length >= MAX_COLLECTIONS) break;
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || item.id.length > 64 || ids.has(item.id)) continue;
    const name = cleanName(item.name);
    if (!name || name.length > MAX_NAME || list.some(collection => sameName(collection.name, name))) continue;
    const created = Number(item.createdAt) > 0 ? Number(item.createdAt) : 0, updated = Number(item.updatedAt) > 0 ? Number(item.updatedAt) : created;
    const bookIds = [...new Set((Array.isArray(item.bookIds) ? item.bookIds : []).filter(id => typeof id === 'string' && id && id.length <= 64))].slice(0, MAX_BOOKS);
    ids.add(item.id); list.push({ id: item.id, name, createdAt: created, updatedAt: updated, bookIds });
  }
  return list;
}

const find = (list, id) => list.find(collection => collection.id === id) || null;

// Makes a collection. Returns { collection } or { error }.
function create(list, name, now, makeId) {
  if (list.length >= MAX_COLLECTIONS) return { error: 'There are too many collections (at most ' + MAX_COLLECTIONS + ').' };
  const error = nameError(list, name); if (error) return { error };
  let id = makeId(); while (find(list, id)) id = makeId();
  const collection = { id, name: cleanName(name), createdAt: now, updatedAt: now, bookIds: [] };
  list.push(collection); return { collection };
}

// Puts a book in a collection. Returns { collection, added } (added is false when it was in it already: nothing changes), or null when there is no such collection.
function addBook(list, id, bookId, now) {
  const collection = find(list, id); if (!collection) return null;
  if (collection.bookIds.includes(bookId)) return { collection, added: false };
  if (collection.bookIds.length >= MAX_BOOKS) return { collection, added: false, error: 'This collection is full.' };
  collection.bookIds.push(bookId); collection.updatedAt = now; return { collection, added: true };
}

function removeBook(list, id, bookId, now) {
  const collection = find(list, id); if (!collection) return null;
  const at = collection.bookIds.indexOf(bookId); if (at < 0) return { collection, removed: false };
  collection.bookIds.splice(at, 1); collection.updatedAt = now; return { collection, removed: true };
}

// Returns { collection } or { error } (null when there is no such collection).
function rename(list, id, name, now) {
  const collection = find(list, id); if (!collection) return null;
  const error = nameError(list, name, id); if (error) return { error };
  if (cleanName(name) !== collection.name) { collection.name = cleanName(name); collection.updatedAt = now; }
  return { collection };
}

function remove(list, id) {
  const at = list.findIndex(collection => collection.id === id); if (at < 0) return false;
  list.splice(at, 1); return true;
}

// A book that was taken out of the library leaves its collections.
function dropBook(list, bookId) {
  let changed = false;
  for (const collection of list) { const at = collection.bookIds.indexOf(bookId); if (at >= 0) { collection.bookIds.splice(at, 1); changed = true; } }
  return changed;
}

// A marked up copy stands in for its original in the library, so it goes where the original was (the original stays listed too: it is back when the copy is removed).
function copyMembership(list, fromId, toId) {
  let changed = false;
  for (const collection of list) if (collection.bookIds.includes(fromId) && !collection.bookIds.includes(toId)) { collection.bookIds.push(toId); changed = true; }
  return changed;
}

// A book and the marked up copies made from it are one book as far as collections go (the copy stands in for the original in the library, and the original is back when the copy is removed).
// families(books) maps the id of every book that has such a partner to the ids of the whole family (itself included).
function families(books) {
  const byPath = new Map(books.map(book => [book.path, book])), copiesOf = new Map(), map = new Map();
  const rootOf = book => (book.markedUpFrom && byPath.has(book.markedUpFrom) ? byPath.get(book.markedUpFrom) : book);
  for (const book of books) if (book.markedUpFrom && byPath.has(book.markedUpFrom)) { if (!copiesOf.has(book.markedUpFrom)) copiesOf.set(book.markedUpFrom, []); copiesOf.get(book.markedUpFrom).push(book); }
  for (const book of books) {
    const root = rootOf(book), ids = [root.id];
    for (const file of root.markedUpCopies || []) { const copy = byPath.get(file); if (copy && !ids.includes(copy.id)) ids.push(copy.id); }
    for (const copy of copiesOf.get(root.path) || []) if (!ids.includes(copy.id)) ids.push(copy.id);
    if (ids.length > 1) map.set(book.id, ids);
  }
  return map;
}

// Makes every collection that has one book of a family have all of them. Returns whether anything changed (the times of change are left alone: nobody changed a collection).
function syncFamilies(list, books) {
  const map = families(books); if (!map.size) return false;
  let changed = false;
  for (const collection of list) for (const id of [...collection.bookIds]) for (const other of map.get(id) || []) if (!collection.bookIds.includes(other) && collection.bookIds.length < MAX_BOOKS) { collection.bookIds.push(other); changed = true; }
  return changed;
}

module.exports = { MAX_NAME, MAX_COLLECTIONS, MAX_BOOKS, cleanName, families, syncFamilies, nameError, sanitize, create, addBook, removeBook, rename, remove, dropBook, copyMembership };
