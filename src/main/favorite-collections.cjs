'use strict';
// Favorite collections (1.9.11): a collection (a series Leaf formed from the names of books, or one the person made) can be a favorite, like a book can, and the Favorites tab and the Favorites filter then show the
// collection itself, one card, and not the books in it (which are not hearted). A favorite collection is a key: "s:" and the series key (the part of the title before its number, made lowercase), or "u:" and the id
// of a collection of the person's. Like the hearts of books they belong to the profile that is reading: { profileId: [keys] }. They stay on the computer that has the library (the other computers do not see the
// collections of this one, and a series key is made from the titles of the books each computer has). This file holds the plain rules; main.cjs saves, loads and answers.
const MAX_PER_PROFILE = 2000, MAX_KEY = 320;
const PREFIXES = ['s:', 'u:'];

// A key as it was sent or saved, made safe ('' when it cannot be one).
function cleanKey(value) {
  const key = typeof value === 'string' ? value.trim() : '';
  return PREFIXES.some(prefix => key.startsWith(prefix)) && key.length > 2 && key.length <= MAX_KEY ? key : '';
}
// A list of keys, made safe: valid keys only, none twice, no more than a profile can have.
function sanitizeList(input) {
  const list = [], seen = new Set();
  for (const item of Array.isArray(input) ? input : []) { const key = cleanKey(item); if (!key || seen.has(key)) continue; seen.add(key); list.push(key); if (list.length >= MAX_PER_PROFILE) break; }
  return list;
}
// The lists of all the profiles as they were saved ({ profileId: [keys] }), made safe; `known` (a Set of the ids of the profiles that exist) drops the lists of a profile that was deleted.
function sanitize(input, known) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [id, list] of Object.entries(input)) {
    if (known && !known.has(id)) continue;
    const clean = sanitizeList(list); if (clean.length) out[id] = clean;
  }
  return out;
}
// What a profile's window is told: the series it favored (and, for the computer that has the library, the collections of the person that it favored and that still exist: `collectionIds`, a Set).
function listFor(map, profileId, { local = true, collectionIds = null } = {}) {
  return sanitizeList(map && map[profileId]).filter(key => key.startsWith('s:') || (local && (!collectionIds || collectionIds.has(key.slice(2)))));
}
// A collection is made a favorite (`favorite` true) or not, for a profile; `map` is changed. { list } (the profile's keys now) or { error }. The keys of collections of the person's that are gone are let go on the way.
function set(map, profileId, rawKey, favorite, { collectionIds = null } = {}) {
  const key = cleanKey(rawKey);
  if (!key) return { error: 'Choose a collection.' };
  if (favorite && key.startsWith('u:') && collectionIds && !collectionIds.has(key.slice(2))) return { error: 'That collection is not there any more.' };
  const list = sanitizeList(map[profileId]).filter(item => item !== key && !(collectionIds && item.startsWith('u:') && !collectionIds.has(item.slice(2))));
  if (favorite) { if (list.length >= MAX_PER_PROFILE) return { error: 'There are too many favorite collections. Take some off first.' }; list.push(key); }
  if (list.length) map[profileId] = list; else delete map[profileId];
  return { list };
}
// A key taken off every profile's list (a series that was split apart is not a collection any more).
function forget(map, key) {
  for (const id of Object.keys(map)) { const list = sanitizeList(map[id]).filter(item => item !== key); if (list.length) map[id] = list; else delete map[id]; }
  return map;
}

module.exports = { MAX_PER_PROFILE, MAX_KEY, cleanKey, sanitizeList, sanitize, listFor, set, forget };
