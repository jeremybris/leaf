'use strict';
// Audiobooks (1.9.52): M4B, MP3, M4A, OPUS, OGG and FLAC. The library keeps one book for a single file (an M4B, usually) and one for a folder of tracks
// (a book split into MP3s: one book, its files in natural order). This module reads what a file says about itself (its tags, its length, its chapters,
// its picture) with music-metadata (MIT, pure JavaScript: there is no ffmpeg on a reader's computer), puts the tracks of a folder in order, and makes the one list
// of chapters a split book has. The tag mapping follows BookOrbit's audio extractor (AGPL-3.0, https://github.com/bookorbit/bookorbit): the album is the
// book's title, the album artist (else the artist) its author, the composer (else an artist that differs from the album artist) its narrator.
const path = require('node:path');

const AUDIO_EXTENSIONS = new Set(['.m4b', '.mp3', '.m4a', '.opus', '.ogg', '.flac']);
const isAudioName = name => AUDIO_EXTENSIONS.has(path.extname(String(name || '')).toLowerCase());
const isAudioFormat = format => AUDIO_EXTENSIONS.has('.' + String(format || '').toLowerCase());
const MIME = { M4B: 'audio/mp4', M4A: 'audio/mp4', MP3: 'audio/mpeg', OPUS: 'audio/ogg; codecs=opus', OGG: 'audio/ogg', FLAC: 'audio/flac' };

let library = null;
const music = () => library || (library = import('music-metadata'));

const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const splitList = (value, separators) => {
  const seen = new Set(), out = [], pattern = new RegExp('[' + separators.replace(/[\\\]^/-]/g, '\\$&') + ']');
  for (const raw of (Array.isArray(value) ? value : [value])) for (const part of String(raw ?? '').split(pattern)) { const one = clean(part), key = one.toLowerCase(); if (one && !seen.has(key)) { seen.add(key); out.push(one); } }
  return out;
};
const textOf = value => (typeof value === 'string' ? value : value && typeof value === 'object' ? (value.text ?? value.description ?? '') : '');
const nativeValue = (native, pattern) => {
  for (const list of Object.values(native || {})) for (const tag of list || []) if (pattern.test(String(tag.id || ''))) { const text = clean(textOf(Array.isArray(tag.value) ? tag.value[0] : tag.value)); if (text) return text; }
  return '';
};
const seriesIndexOf = raw => { const match = /(\d+(?:[.,]\d+)?)/.exec(String(raw || '')); return match ? match[1].replace(',', '.') : ''; };

// "00:01:02.500" or "1:02.5" or "62.5" as milliseconds.
function clockMs(text) {
  const parts = String(text || '').trim().split(':').map(Number);
  if (!parts.length || parts.some(n => !Number.isFinite(n))) return null;
  let seconds = 0; for (const part of parts) seconds = seconds * 60 + part;
  return Math.round(seconds * 1000);
}
// The chapters of an Ogg, Opus or FLAC file: Vorbis comments CHAPTER001=00:00:00.000 and CHAPTER001NAME=Title.
function vorbisChapters(native) {
  const found = new Map();
  for (const list of Object.values(native || {})) for (const tag of list || []) {
    const match = /^CHAPTER(\d{1,4})(NAME)?$/i.exec(String(tag.id || ''));
    if (!match) continue;
    const entry = found.get(Number(match[1])) || {}, value = clean(textOf(Array.isArray(tag.value) ? tag.value[0] : tag.value));
    if (match[2]) entry.title = value; else entry.startMs = clockMs(value);
    found.set(Number(match[1]), entry);
  }
  return [...found.entries()].sort((a, b) => a[0] - b[0]).map(([, entry]) => entry).filter(entry => Number.isFinite(entry.startMs)).map(entry => ({ title: entry.title || '', startMs: entry.startMs }));
}
// The chapters as {title, startMs}, in order, from the file's own list (MP4 QuickTime and Nero, ID3 CHAP, Vorbis comments).
function chaptersOf(meta) {
  let list = (meta.format?.chapters || []).map(chapter => ({ title: clean(chapter.title), startMs: Math.round((Number(chapter.start) || 0) / (Number(chapter.timeScale) || 1) * 1000) }));
  if (!list.length) list = vorbisChapters(meta.native);
  const out = [], seen = new Set();
  for (const chapter of list.filter(item => item.startMs >= 0).sort((a, b) => a.startMs - b.startMs)) if (!seen.has(chapter.startMs)) { seen.add(chapter.startMs); out.push(chapter); }
  return out;
}

// What a file says about itself. Never throws: a file that cannot be read gives { ok: false } and the book keeps what its file name says.
async function readAudioDetails(file, { cover = false } = {}) {
  try {
    const { parseFile } = await music();
    const meta = await parseFile(file, { duration: true, includeChapters: true, skipCovers: !cover, maxChapterCount: 2000 });
    const common = meta.common || {}, native = meta.native || {};
    const albumArtist = clean(common.albumartist), artist = clean(common.artist);
    const authors = splitList(albumArtist || artist, ';/');
    const composers = splitList(common.composer, ',;/');
    const narrators = composers.length ? composers : albumArtist && artist && albumArtist.toLowerCase() !== artist.toLowerCase() ? splitList(artist, ',;/') : [];
    const comments = [...(Array.isArray(common.comment) ? common.comment : [common.comment]).map(textOf), clean(textOf(common.description)), ...(Array.isArray(common.lyrics) ? common.lyrics : []).map(textOf)].map(clean).filter(Boolean);
    const series = clean(common.movementName) || clean(common.show) || nativeValue(native, /^(?:series|show|tvsh|----:com\.apple\.itunes:series)$/i) || '';
    const seriesIndex = seriesIndexOf(common.movementIndex?.no ?? nativeValue(native, /^(?:series-?part|series_part|seriespart|part|mvin)$/i));
    const picture = cover ? (common.picture || [])[0] || null : null;
    const year = Number(common.year) || Number(String(common.date || '').slice(0, 4)) || 0;
    return {
      ok: true, container: String(meta.format?.container || ''), codec: String(meta.format?.codec || ''),
      title: clean(common.album) || clean(common.title), album: clean(common.album), trackTitle: clean(common.title), authors, narrators, series, seriesIndex,
      genres: splitList(common.genre, ';'), description: comments.sort((a, b) => b.length - a.length)[0] || '', publisher: clean(Array.isArray(common.label) ? common.label[0] : common.label),
      year, language: clean(common.language), asin: nativeValue(native, /^(?:asin|audible_asin)$/i),
      trackNumber: Number(common.track?.no) || 0, diskNumber: Number(common.disk?.no) || 0,
      durationSec: Number(meta.format?.duration) > 0 ? Number(meta.format.duration) : 0, chapters: chaptersOf(meta),
      picture: picture && picture.data ? { data: Buffer.from(picture.data), format: String(picture.format || '') } : null,
    };
  } catch (error) { return { ok: false, error: String(error?.message || error) }; }
}
async function readAudioCover(file) { const details = await readAudioDetails(file, { cover: true }); return details.ok ? details.picture : null; }

// ---- a folder of tracks
let collatorMade = null; const collator = { compare: (a, b) => (collatorMade || (collatorMade = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }))).compare(a, b) };   // (2.0: made at the first comparison)
const naturalCompare = (a, b) => collator.compare(String(a), String(b)) || (a < b ? -1 : a > b ? 1 : 0);
// The tracks of a book in the order they are played: by the whole path, so that a disc folder (CD 1, CD 2) keeps its tracks together.
const orderTracks = names => [...names].sort(naturalCompare);
// Whether the audio files found in one folder are one book split into tracks: two or more files of the kinds that are cut into tracks (not M4B, which is a whole book),
// and not the loose files of a library of single songs (that is for the person to tell: a folder holding more than `maxLoose` files with no common album is left as it is).
function isTrackFolder(names) {
  const audio = names.filter(isAudioName);
  return audio.length >= 2 && !audio.some(name => path.extname(name).toLowerCase() === '.m4b');
}

// One list of chapters for a book split into files: each file's own chapters start at zero, so they are put after the files before them, and a file with none gets one chapter named
// after it (so that "end of chapter" and the chapter list always have something to go by). `sources` are in playback order: { name, durationMs, chapters: [{title, startMs}] }.
function mergeChapters(sources) {
  const merged = []; let offset = 0;
  for (const source of sources) {
    const own = (source.chapters || []).filter(chapter => chapter.startMs >= 0).sort((a, b) => a.startMs - b.startMs);
    if (own.length) for (const chapter of own) merged.push({ title: chapter.title, startMs: offset + chapter.startMs });
    else merged.push({ title: String(source.name || '').replace(/\.[^.]+$/, ''), startMs: offset });
    offset += Number(source.durationMs) || 0;
  }
  return merged;
}
// An absolute position in a book split into tracks as the track and the place in it: the first track that ends after it, else the last.
function trackAt(durationsMs, positionMs) {
  let start = 0;
  for (let index = 0; index < durationsMs.length; index++) { const length = Number(durationsMs[index]) || 0; if (positionMs < start + length || index === durationsMs.length - 1) return { index, offsetMs: Math.max(0, Math.min(positionMs - start, length || positionMs - start)), startMs: start }; start += length; }
  return { index: 0, offsetMs: 0, startMs: 0 };
}


// ---- what a scan finds: single files and folders of tracks
const fsp = require('node:fs/promises'), crypto = require('node:crypto');
const DISC_FOLDER = /^(?:cd|dis[ck]|part|side)\s*[-_.]?\s*\d+/i;
const fileSig = (bytes, mtimeMs) => bytes + '|' + Math.floor(mtimeMs);
async function mapLimit(items, limit, work) {
  let at = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { for (;;) { const mine = at++; if (mine >= items.length) return; await work(items[mine], mine); } }));
}
// The audio files under the targets of a scan: { root, only } (a library folder, or the folder of books added one by one with the lower-case names of the files that were added). A track folder
// is the audio of one folder (and of the disc folders in it, CD 1, CD 2...) that share an album (or have none), at least two of them, none an M4B; a folder at the very top of a library is
// not one (loose files there are books of their own). `catalog` is the old records: the files already read are not read again.
async function planLibrary({ targets, catalog = [], log = () => {}, read = readAudioDetails, solo = [] }) {
  // (a file whose tags could not be read has no length; it is read again at the next scan, not remembered as empty)
  const known = new Map(), alone = new Set(solo.map(file => String(file).toLowerCase()));
  for (const book of catalog) {
    const audioInfo = book?.audio; if (!audioInfo) continue;
    if (book.downloadedFrom && book.path) alone.add(String(book.path).toLowerCase());
    if (Array.isArray(audioInfo.tracks)) { for (const track of audioInfo.tracks) if (track.d) known.set(path.join(audioInfo.dir, track.n) + '|' + fileSig(track.b, track.m), track); }
    else if (book.path && audioInfo.duration) known.set(book.path + '|' + audioInfo.sig, { a: audioInfo.album || '', d: audioInfo.duration || 0, t: audioInfo.trackTitle || '' });
  }
  const files = [];
  for (const target of targets) {
    const wanted = target.only ? new Set([...target.only]) : null, stack = [target.root];
    while (stack.length) {
      const dir = stack.pop(); let entries; try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { if (!wanted) stack.push(full); continue; }
        if (!isAudioName(entry.name) || (wanted && !wanted.has(entry.name.toLowerCase()))) continue;
        files.push({ full, name: entry.name, dir, root: target.root, single: Boolean(wanted) });
      }
    }
  }
  await mapLimit(files, 24, async file => { try { const stat = await fsp.stat(file.full); file.bytes = stat.size; file.mtimeMs = stat.mtimeMs; } catch { file.bytes = -1; } });
  const live = files.filter(file => file.bytes >= 0);
  const reading = [];
  for (const file of live) {
    const sig = fileSig(file.bytes, file.mtimeMs), old = known.get(file.full + '|' + sig);
    if (old) { file.album = old.a || ''; file.durationSec = old.d || 0; file.trackTitle = old.t || ''; file.sig = sig; } else reading.push(file);
  }
  const details = new Map();
  await mapLimit(reading, 6, async file => {
    const got = await read(file.full); file.sig = fileSig(file.bytes, file.mtimeMs);
    if (got.ok) { details.set(file.full, got); file.album = got.album; file.durationSec = got.durationSec; file.trackTitle = got.trackTitle; }
    else { file.album = ''; file.durationSec = 0; file.trackTitle = ''; log('The tags of ' + file.full + ' could not be read: ' + got.error); }
  });
  // the book each file belongs to: a disc folder's files go with its parent folder (unless that is the top of the library)
  const buckets = new Map();
  for (const file of live) {
    const parent = path.dirname(file.dir), disc = DISC_FOLDER.test(path.basename(file.dir)) && parent !== file.root && parent.length > file.root.length;
    file.bookDir = disc ? parent : file.dir;
    const grouped = !file.single && !alone.has(file.full.toLowerCase()) && file.bookDir !== file.root && path.extname(file.name).toLowerCase() !== '.m4b';   // (a copy downloaded from a host is a book of its own: they all land in one folder)
    const key = grouped ? file.bookDir + '\u0000' + String(file.album || '').toLowerCase() : file.full;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(file);
  }
  const groups = new Map(), skip = new Set(), singles = new Map();
  for (const members of buckets.values()) {
    if (members.length < 2) { singles.set(members[0].full, members[0]); continue; }
    const dir = members[0].bookDir, ordered = members.sort((a, b) => naturalCompare(path.relative(dir, a.full), path.relative(dir, b.full)));
    const tracks = ordered.map(file => ({ full: file.full, n: path.relative(dir, file.full), b: file.bytes, m: file.mtimeMs, d: file.durationSec || 0, a: file.album || '', t: file.trackTitle || '' }));
    const first = ordered[0];
    groups.set(first.full, { dir, tracks, bytes: tracks.reduce((sum, track) => sum + track.b, 0), mtimeMs: Math.max(...tracks.map(track => track.m)), durationSec: tracks.reduce((sum, track) => sum + track.d, 0), sig: crypto.createHash('sha1').update(tracks.map(track => track.n + '|' + track.b + '|' + Math.floor(track.m)).join('\n')).digest('hex').slice(0, 16), first });
    for (const file of ordered.slice(1)) skip.add(file.full);
  }
  return { groups, skip, singles, details, files: live };
}

module.exports = { planLibrary, fileSig, DISC_FOLDER, AUDIO_EXTENSIONS, MIME, isAudioName, isAudioFormat, readAudioDetails, readAudioCover, chaptersOf, vorbisChapters, clockMs, naturalCompare, orderTracks, isTrackFolder, mergeChapters, trackAt, splitList, seriesIndexOf };
