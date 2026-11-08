'use strict';
// The Lexicon (1.9.68): the words a person saved from the definition pop-up, with the definition as it was shown and the book they were reading. They are kept for each profile in one file of the data folder
// (lexicon.json: { version, profiles: { <profile id>: [entry...] }, removed: { <profile id>: { <word>: <time it was taken out> } } }), written whole and put in place at once (a file that is half written is never left).
// An entry is { id, word, ipa, definition, book, savedAt, bookId?, hostId?, place? }; the same word is kept once (the first one saved stays, so what was read at the time is not lost).
// 1.9.70: the Lexicon of a profile is kept in step between a computer and the library it is connected to (the host keeps one for each profile that connects). A word taken out leaves a mark (removed) with the time,
// so that taking it out is carried over too; merge() is what two computers do with each other's state: a word that was saved after it was taken out stays, a word taken out after it was saved goes.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const MAX_WORDS = 5000, MAX_WORD = 60, MAX_DEFINITION = 3000, MAX_BOOK = 200, MAX_IPA = 80, MAX_LOCATOR = 6000, ENGINES = new Set(['pdf', 'epub', 'foliate']);
const MAX_REMOVED = 10000, REMOVED_KEPT_MS = 400 * 24 * 3600 * 1000;
const clean = (value, limit) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, limit);

// Where in the book the word was found: { engine, locator, page, sectionIndex } as the reader made it when the word was selected, or null
function sanitizePlace(place) {
  const engine = String(place?.engine || ''), locator = typeof place?.locator === 'string' ? place.locator : '';
  if (!ENGINES.has(engine) || !locator || locator.length > MAX_LOCATOR) return null;
  const page = place.page, section = place.sectionIndex;
  return { engine, locator, page: Number.isInteger(page) && page > 0 ? page : 0, sectionIndex: Number.isInteger(section) && section >= 0 ? section : null };
}
const sanitizeBookId = value => { const id = String(value ?? '').trim(); return /^[A-Za-z0-9_.:-]{1,80}$/.test(id) ? id : ''; };
// What is asked to be kept -> an entry (without id and date), or null when it is not a word with a definition. hostId: the book as the library that shares it knows it (the other computer finds the book by it).
function sanitizeInput(input) {
  const word = clean(input?.word, MAX_WORD).replace(/\s+/g, ' '), definition = clean(input?.definition, MAX_DEFINITION);
  if (!word || !definition || !/\p{L}/u.test(word)) return null;
  const bookId = sanitizeBookId(input?.bookId), place = bookId ? sanitizePlace(input?.place) : null, hostId = place ? sanitizeBookId(input?.hostId) : '';
  return { word, ipa: clean(input?.ipa, MAX_IPA).replace(/\n/g, ' '), definition, book: clean(input?.book, MAX_BOOK).replace(/\n/g, ' '), ...(place ? { bookId, place } : {}), ...(hostId ? { hostId } : {}) };
}
const keyOf = word => String(word).normalize('NFC').toLowerCase();
function sanitizeEntry(raw) {
  const entry = sanitizeInput(raw); if (!entry || typeof raw?.id !== 'string' || !/^[a-z0-9]{6,40}$/i.test(raw.id)) return null;
  const savedAt = Number(raw.savedAt); return { id: raw.id, ...entry, savedAt: Number.isFinite(savedAt) && savedAt > 0 ? Math.round(savedAt) : 0 };
}
function sanitizeList(list, max) {
  const seen = new Set(), kept = [];
  for (const item of Array.isArray(list) ? list : []) { const entry = sanitizeEntry(item); if (entry && !seen.has(keyOf(entry.word))) { seen.add(keyOf(entry.word)); kept.push(entry); } }
  return kept.slice(0, max);
}
function sanitizeRemoved(map, now) {
  const out = {};
  for (const [word, time] of Object.entries(map && typeof map === 'object' && !Array.isArray(map) ? map : {})) {
    const at = Number(time); if (!word || word.length > MAX_WORD * 2 || !Number.isFinite(at) || at <= 0 || now - at > REMOVED_KEPT_MS) continue;
    out[keyOf(word)] = Math.round(at); if (Object.keys(out).length >= MAX_REMOVED) break;
  }
  return out;
}

function createLexicon({ file, now = () => Date.now(), log = () => {}, max = MAX_WORDS } = {}) {
  let data = null;
  function load() {
    if (data) return data;
    data = { version: 2, profiles: {}, removed: {} };
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')), when = now();
      for (const [profile, list] of Object.entries(raw?.profiles && typeof raw.profiles === 'object' ? raw.profiles : {})) data.profiles[String(profile).slice(0, 80)] = sanitizeList(list, max);
      for (const [profile, map] of Object.entries(raw?.removed && typeof raw.removed === 'object' ? raw.removed : {})) data.removed[String(profile).slice(0, 80)] = sanitizeRemoved(map, when);
    } catch (error) { if (error?.code !== 'ENOENT') log('the Lexicon file could not be read: ' + (error?.message || error)); }
    return data;
  }
  function write() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = file + '.part'; fs.writeFileSync(temporary, JSON.stringify(data), 'utf8');
    /* (on Windows a file that was just written is sometimes held for a moment by a virus scanner or an indexer: putting it in place is tried again, and as the last resort the file is written over directly) */
    for (let tries = 0; ; tries++) {
      try { fs.renameSync(temporary, file); return; }
      catch (error) { if (tries >= 6) { fs.writeFileSync(file, JSON.stringify(data), 'utf8'); try { fs.rmSync(temporary, { force: true }); } catch {} return; } Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (tries + 1)); }
    }
  }
  const listFor = profile => load().profiles[String(profile)] || [];
  const removedFor = profile => load().removed[String(profile)] || {};
  // Puts a new state in place (and writes it); when it cannot be written the old one stays
  function put(profile, list, removed) {
    const before = { list: listFor(profile), removed: removedFor(profile) };
    load().profiles[String(profile)] = list; data.removed[String(profile)] = removed;
    try { write(); return null; } catch (error) { data.profiles[String(profile)] = before.list; data.removed[String(profile)] = before.removed; return 'The Lexicon could not be saved: ' + (error?.message || 'unknown error') + '.'; }
  }
  const stateOf = profile => ({ entries: listFor(profile).map(entry => ({ ...entry })), removed: { ...removedFor(profile) } });
  return {
    list: profile => listFor(profile).map(entry => ({ ...entry })),
    // what a computer tells the other one: the words and the times words were taken out
    state: stateOf,
    // -> { ok, created, entry } or { ok: false, error }
    add(profile, input) {
      const entry = sanitizeInput(input); if (!entry) return { ok: false, error: 'There is no word with a definition to save.' };
      const list = listFor(profile), key = keyOf(entry.word), same = list.find(item => keyOf(item.word) === key); if (same) return { ok: true, created: false, entry: { ...same } };
      if (list.length >= max) return { ok: false, error: 'The Lexicon holds up to ' + max + ' words. Remove some to save more.' };
      /* (the mark of an earlier taking out stays: it is what makes an old copy of the word, kept on another computer, lose against this one) */
      const removed = { ...removedFor(profile) }, saved = { id: crypto.randomBytes(8).toString('hex'), ...entry, savedAt: Math.max(now(), (removed[key] || 0) + 1) };
      const error = put(profile, [...list, saved], removed); if (error) return { ok: false, error };
      return { ok: true, created: true, entry: { ...saved } };
    },
    remove(profile, id) {
      const list = listFor(profile), gone = list.find(item => item.id === String(id)); if (!gone) return { ok: false, error: 'That word is not in the Lexicon.' };
      const removed = { ...removedFor(profile), [keyOf(gone.word)]: now() }, keys = Object.keys(removed);
      if (keys.length > MAX_REMOVED) for (const key of keys.sort((a, b) => removed[a] - removed[b]).slice(0, keys.length - MAX_REMOVED)) delete removed[key];
      const error = put(profile, list.filter(item => item.id !== gone.id), removed); if (error) return { ok: false, error };
      return { ok: true };
    },
    // What another computer tells ({ entries, removed }) is taken in. For each word: it stays when it was saved after it was last taken out (on either computer), the one saved first of those that are there is kept
    // (with the place in the book of the other one when it has none), and otherwise it is gone, the time it was taken out being kept for the next computer that comes. -> { changed, state }, or { changed: false, error }
    merge(profile, remote) {
      const when = now(), mine = listFor(profile), myRemoved = removedFor(profile);
      const theirs = sanitizeList(remote?.entries, Infinity), theirRemoved = sanitizeRemoved(remote?.removed, when);
      const byKey = new Map(); for (const entry of mine) byKey.set(keyOf(entry.word), { mine: entry }); for (const entry of theirs) { const slot = byKey.get(keyOf(entry.word)) || {}; slot.theirs = entry; byKey.set(keyOf(entry.word), slot); }
      const nextList = [], nextRemoved = {};
      for (const key of new Set([...byKey.keys(), ...Object.keys(myRemoved), ...Object.keys(theirRemoved)])) {
        const slot = byKey.get(key) || {}, tomb = Math.max(myRemoved[key] || 0, theirRemoved[key] || 0);
        const valid = [slot.mine, slot.theirs].filter(entry => entry && (tomb === 0 || entry.savedAt > tomb)).sort((a, b) => a.savedAt - b.savedAt || a.id.localeCompare(b.id));
        if (valid.length) { const chosen = { ...valid[0] }; if (!chosen.place) { const other = valid.find(entry => entry.place); if (other) { chosen.place = other.place; chosen.bookId = other.bookId; if (other.hostId) chosen.hostId = other.hostId; if (!chosen.book && other.book) chosen.book = other.book; } } nextList.push(chosen); if (tomb > 0 && when - tomb <= REMOVED_KEPT_MS) nextRemoved[key] = tomb; }
        else if (tomb > 0 && when - tomb <= REMOVED_KEPT_MS) nextRemoved[key] = tomb;
      }
      nextList.sort((a, b) => a.savedAt - b.savedAt || a.word.localeCompare(b.word)); const kept = nextList.slice(0, max);
      const same = JSON.stringify([mine.slice().sort((a, b) => a.id.localeCompare(b.id)), Object.entries(myRemoved).sort()]) === JSON.stringify([kept.slice().sort((a, b) => a.id.localeCompare(b.id)), Object.entries(nextRemoved).sort()]);
      if (!same) { const error = put(profile, kept, nextRemoved); if (error) return { changed: false, error, state: stateOf(profile) }; }
      return { changed: !same, state: stateOf(profile) };
    }
  };
}
module.exports = { createLexicon, sanitizeInput, sanitizeEntry, sanitizePlace, sanitizeBookId, MAX_WORDS };
