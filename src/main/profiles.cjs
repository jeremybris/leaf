'use strict';
// Profiles: who is reading. A profile has its own reading progress, reading orientation (page layout, text font and size), annotations, hearts (favorites) and marked up copies of every book; everything else
// (the books, their details, covers, collections) is shared by all the profiles of a computer. Every computer has the default profile, "Leaf", with the same id everywhere, so the
// default profile of a host and of a client are one profile; any other profile is matched between a host and a client by its id (see reconcile), and renamed on both when it is renamed on one.
// This file holds the plain rules (names, ids, the list, matching two lists, which fields of a book belong to a profile); main.cjs does the rest. Only Node's built-in modules are used.
const crypto = require('node:crypto'), path = require('node:path');

const DEFAULT_ID = 'leaf', DEFAULT_NAME = 'Leaf', MAX_NAME = 40, MAX_PROFILES = 24;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
// The fields of a book's record that belong to the profile that is reading (the record always holds the fields of the active profile; the other profiles keep theirs in the profile store).
const PROFILE_FIELDS = ['progress', 'status', 'layout', 'layoutSet', 'layoutAt', 'text', 'annotations', 'lastOpenedAt', 'readSeconds', 'markedUpCopies', 'hostSyncedMtime', 'favorite', 'favoriteAt', 'colorize', 'colorizeAt'];

const validId = id => typeof id === 'string' && ID.test(id);
function cleanName(value) { return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim(); }
const newId = () => 'p' + crypto.randomBytes(6).toString('hex');
// The letter on the profile button: the first letter of the name, in capitals.
function initialOf(name) { const first = Array.from(cleanName(name))[0]; return first ? first.toLocaleUpperCase() : DEFAULT_NAME[0]; }
const sameName = (a, b) => cleanName(a).toLocaleLowerCase() === cleanName(b).toLocaleLowerCase();

// A list as it was saved (or sent by another computer), made safe: valid ids and names, no repeated id, the default profile always there, in the order they were made.
function sanitizeList(input) {
  const list = [], seen = new Set();
  for (const item of Array.isArray(input) ? input : []) {
    if (!item || typeof item !== 'object' || !validId(item.id) || seen.has(item.id)) continue;
    const name = cleanName(item.name) || (item.id === DEFAULT_ID ? DEFAULT_NAME : ''); if (!name) continue;
    seen.add(item.id); list.push({ id: item.id, name, createdAt: Number(item.createdAt) || 0, renamedAt: Number(item.renamedAt) || 0 });
    if (list.length >= MAX_PROFILES) break;
  }
  if (!seen.has(DEFAULT_ID)) list.unshift({ id: DEFAULT_ID, name: DEFAULT_NAME, createdAt: 0, renamedAt: 0 });
  return list.sort((a, b) => (a.createdAt - b.createdAt) || (a.id === DEFAULT_ID ? -1 : b.id === DEFAULT_ID ? 1 : 0));
}
const publicList = list => list.map(({ id, name, createdAt, renamedAt }) => ({ id, name, createdAt, renamedAt }));
const nameTaken = (list, name, exceptId = '') => list.some(item => item.id !== exceptId && sameName(item.name, name));

// A name made free: "Mom" taken -> "Mom 2".
function freeName(list, name, exceptId = '') {
  const base = cleanName(name) || 'Profile'; let candidate = base, n = 2;
  while (nameTaken(list, candidate, exceptId)) { const suffix = ' ' + n++; candidate = base.slice(0, MAX_NAME - suffix.length).trim() + suffix; }
  return candidate;
}
// Makes a profile of the list (a new one with a name the person typed: no id, and the name must be free; or one another computer has: its id, and a free name is found for it). { profile } or { error }.
function add(list, { id = '', name = '', createdAt = Date.now(), renamedAt = 0 } = {}, { adopt = false } = {}) {
  const clean = cleanName(name);
  if (!adopt && !clean) return { error: 'Type a name for the profile.' };
  if (id && !validId(id)) return { error: 'That profile cannot be used.' };
  if (id && list.some(item => item.id === id)) return { profile: list.find(item => item.id === id), existed: true };
  if (list.length >= MAX_PROFILES) return { error: 'There are already ' + MAX_PROFILES + ' profiles. Delete one first.' };
  if (!adopt && nameTaken(list, clean)) return { error: 'A profile named ' + clean + ' already exists.' };
  const profile = { id: id || newId(), name: adopt ? freeName(list, clean || 'Profile') : clean, createdAt: Number(createdAt) || Date.now(), renamedAt: Number(renamedAt) || 0 };
  list.push(profile); return { profile };
}
// Renames; `at` is when (a name a computer sent is taken only when it is newer than the one here). { profile, changed } or { error }.
function rename(list, id, name, at = Date.now(), { force = true } = {}) {
  const profile = list.find(item => item.id === id); if (!profile) return { error: 'That profile is not there any more.' };
  const clean = cleanName(name); if (!clean) return { error: 'Type a name for the profile.' };
  if (!force && !(Number(at) > (Number(profile.renamedAt) || 0))) return { profile, changed: false };
  if (clean === profile.name) { profile.renamedAt = Math.max(profile.renamedAt, Number(at) || 0); return { profile, changed: false }; }
  if (nameTaken(list, clean, id)) return { error: 'A profile named ' + clean + ' already exists.' };
  profile.name = clean; profile.renamedAt = Number(at) || Date.now(); return { profile, changed: true };
}
// Takes a profile out of the list; the last one cannot go.
function remove(list, id) {
  const at = list.findIndex(item => item.id === id); if (at < 0) return { error: 'That profile is not there any more.' };
  if (list.length <= 1) return { error: 'The last profile cannot be deleted.' };
  const [profile] = list.splice(at, 1); return { profile };
}
// What to do so that two computers have the same profiles: a profile only one has is made on the other (unless this computer deleted it: `removed`), and a profile named differently takes the newer name. { createLocal, renameLocal, createRemote, renameRemote }.
function reconcile(local, remote, removed = []) {
  const mine = new Map(local.map(item => [item.id, item])), theirs = new Map(sanitizeList(remote).map(item => [item.id, item])), gone = new Set(removed), plan = { createLocal: [], renameLocal: [], createRemote: [], renameRemote: [] };
  for (const [id, other] of theirs) {
    const own = mine.get(id);
    if (!own) { if (!gone.has(id)) plan.createLocal.push(other); continue; }
    if (own.name === other.name) continue;
    if ((other.renamedAt || 0) > (own.renamedAt || 0)) plan.renameLocal.push(other); else if ((own.renamedAt || 0) > (other.renamedAt || 0)) plan.renameRemote.push(own);
  }
  for (const [id, own] of mine) if (!theirs.has(id)) plan.createRemote.push(own);
  return plan;
}

// ---- the fields of a book that belong to a profile
// The profile fields a book has (the objects are not copied: the book is about to be given another profile's).
function takeFields(book) {
  const fields = {};
  for (const key of PROFILE_FIELDS) if (book[key] !== undefined) fields[key] = book[key];
  return isBlank(fields) ? null : fields;
}
// Nothing was read, set or written: the state of a profile that never touched the book (it is not kept).
function isBlank(fields) {
  const progress = fields.progress && typeof fields.progress === 'object' ? fields.progress : {};
  return !(Number(progress.value) > 0) && !(Number(progress.updatedAt) > 0) && progress.read === undefined && progress.atEnd === undefined && (!fields.status || fields.status === 'Unread') && fields.layoutSet !== true && !fields.text
    && !(Array.isArray(fields.annotations) && fields.annotations.length) && !(Number(fields.lastOpenedAt) > 0) && !(Number(fields.readSeconds) > 0) && !(Array.isArray(fields.markedUpCopies) && fields.markedUpCopies.length) && !(Number(fields.hostSyncedMtime) > 0)
    && fields.favorite !== true && !(Number(fields.favoriteAt) > 0);   // (a heart given, or taken back at a time that another computer may have to be told)
}
// Gives the book the fields a profile kept for it, or what a profile that never read it has (`layout` is the layout a book starts with here).
function giveFields(book, fields, { layout }) {
  const own = fields || {};
  for (const key of PROFILE_FIELDS) if (own[key] !== undefined) book[key] = own[key]; else delete book[key];
  if (!fields || !fields.layoutSet) { book.layout = layout; book.layoutSet = false; }
  if (!own.progress) book.progress = { value: 0, locator: null, page: 1 };
  if (!own.status) book.status = 'Unread';
  if (!Array.isArray(own.annotations)) book.annotations = [];
  if (own.lastOpenedAt === undefined) book.lastOpenedAt = 0;
  if (own.readSeconds === undefined) book.readSeconds = 0;
  if (own.favorite === undefined) book.favorite = false;
}

// ---- who owns a marked up copy: a copy made by a profile is only in that profile's library. A file nobody is recorded for is the default profile's (copies made before there were profiles).
const ownerKey = file => path.resolve(String(file || '')).toLowerCase();
const ownerOf = (owners, file) => (owners && owners[ownerKey(file)]) || DEFAULT_ID;
function sanitizeOwners(input) { const owners = {}; if (input && typeof input === 'object') for (const [key, id] of Object.entries(input)) if (typeof key === 'string' && key && validId(id)) owners[key] = id; return owners; }
// What the other profiles keep ({ id: { fields: { bookId: {...} }, copies: [records] } }), made safe.
function sanitizeStore(input, known) {
  const store = {};
  if (!input || typeof input !== 'object') return store;
  for (const [id, entry] of Object.entries(input)) {
    if (!validId(id) || (known && !known.has(id)) || !entry || typeof entry !== 'object') continue;
    const fields = {}; if (entry.fields && typeof entry.fields === 'object') for (const [bookId, value] of Object.entries(entry.fields)) if (value && typeof value === 'object') fields[bookId] = value;
    store[id] = { fields, copies: (Array.isArray(entry.copies) ? entry.copies : []).filter(copy => copy && typeof copy === 'object' && typeof copy.path === 'string' && typeof copy.markedUpFrom === 'string') };
  }
  return store;
}

module.exports = { DEFAULT_ID, DEFAULT_NAME, MAX_NAME, MAX_PROFILES, PROFILE_FIELDS, validId, cleanName, newId, initialOf, sameName, sanitizeList, publicList, nameTaken, freeName, add, rename, remove, reconcile, takeFields, isBlank, giveFields, ownerKey, ownerOf, sanitizeOwners, sanitizeStore };
