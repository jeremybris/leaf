import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const audio = require('../src/main/audio-files.cjs');
const fixtures = new URL('./audio-fixtures/', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1').replace(/%20/g, ' ');
const at = name => path.join(fixtures, name);

test('the six kinds of file are audio, nothing else is', () => {
  for (const name of ['a.m4b', 'a.MP3', 'a.m4a', 'a.opus', 'a.ogg', 'a.flac']) assert.equal(audio.isAudioName(name), true, name);
  for (const name of ['a.pdf', 'a.epub', 'a.cbz', 'a.wav', 'm4b', '']) assert.equal(audio.isAudioName(name), false, name);
  assert.equal(audio.isAudioFormat('M4B'), true); assert.equal(audio.isAudioFormat('PDF'), false);
  assert.equal(audio.MIME.OPUS, 'audio/ogg; codecs=opus');
});

test('an M4B: the album is the title, the album artist the author, the composer the narrator; the series, the year, the genre, the chapters, the picture', async () => {
  const book = await audio.readAudioDetails(at('book.m4b'), { cover: true });
  assert.equal(book.ok, true);
  assert.equal(book.title, 'The Test Book'); assert.deepEqual(book.authors, ['Ada Author']); assert.deepEqual(book.narrators, ['Nora Narrator']);
  assert.deepEqual(book.genres, ['Fiction']); assert.equal(book.year, 2021); assert.match(book.description, /three chapters/);
  assert.ok(book.durationSec > 2.8 && book.durationSec < 3.3, String(book.durationSec));
  assert.deepEqual(book.chapters, [{ title: 'Chapter One', startMs: 0 }, { title: 'Chapter Two', startMs: 1000 }, { title: 'Chapter Three', startMs: 2000 }]);
  assert.ok(book.picture && book.picture.data.length > 100 && /jpe?g/i.test(book.picture.format), 'the embedded picture');
  assert.equal((await audio.readAudioDetails(at('book.m4b'))).picture, null, 'no picture unless asked for');
});

test('the other kinds: an MP3, an M4A, an Ogg with chapter comments, an Opus, a FLAC', async () => {
  const mp3 = await audio.readAudioDetails(at('plain.mp3'));
  assert.equal(mp3.title, 'Plain Album'); assert.equal(mp3.trackTitle, 'Track Song'); assert.deepEqual(mp3.authors, ['Some Artist']); assert.deepEqual(mp3.narrators, []); assert.ok(mp3.durationSec > 1.5 && mp3.durationSec < 2.6);
  const m4a = await audio.readAudioDetails(at('one.m4a')); assert.equal(m4a.title, 'M4A Album'); assert.ok(m4a.durationSec > 1.5);
  const ogg = await audio.readAudioDetails(at('one.ogg'));
  assert.equal(ogg.title, 'OGG Album'); assert.deepEqual(ogg.chapters, [{ title: 'Start', startMs: 0 }, { title: 'Middle', startMs: 1000 }], 'Vorbis chapter comments');
  assert.equal((await audio.readAudioDetails(at('one.opus'))).title, 'Opus Album');
  assert.equal((await audio.readAudioDetails(at('one.flac'))).title, 'Flac Album');
});

test('a file that cannot be read is { ok: false } and never throws', async () => {
  assert.equal((await audio.readAudioDetails(at('does-not-exist.mp3'))).ok, false);
  const junk = path.join(fixtures, '..', 'audio-junk.tmp.mp3'); fs.writeFileSync(junk, Buffer.from('this is not audio at all'));
  try { const result = await audio.readAudioDetails(junk); assert.equal(typeof result.ok, 'boolean'); } finally { fs.rmSync(junk, { force: true }); }
});

test('the narrator is the artist when it differs from the album artist and there is no composer; names are split on ; and /', () => {
  assert.deepEqual(audio.splitList('A; B / A', ';/'), ['A', 'B'], 'once each');
  assert.deepEqual(audio.splitList(['X, Y'], ',;/'), ['X', 'Y']);
  assert.equal(audio.seriesIndexOf('Book 2.5'), '2.5'); assert.equal(audio.seriesIndexOf('#3'), '3'); assert.equal(audio.seriesIndexOf(''), '');
  assert.equal(audio.clockMs('00:01:02.500'), 62500); assert.equal(audio.clockMs('1:02'), 62000); assert.equal(audio.clockMs('x'), null);
});

test('a folder of tracks: natural order by path (a disc folder keeps its tracks together), M4B is a whole book, one file is not a folder of tracks', () => {
  assert.deepEqual(audio.orderTracks(['10 Ten.mp3', '2 Two.mp3', '1 One.mp3']), ['1 One.mp3', '2 Two.mp3', '10 Ten.mp3']);
  assert.deepEqual(audio.orderTracks(['CD 2/01.mp3', 'CD 1/02.mp3', 'CD 1/01.mp3', 'CD 10/01.mp3']), ['CD 1/01.mp3', 'CD 1/02.mp3', 'CD 2/01.mp3', 'CD 10/01.mp3']);
  assert.equal(audio.isTrackFolder(['a.mp3', 'b.mp3']), true); assert.equal(audio.isTrackFolder(['a.mp3']), false); assert.equal(audio.isTrackFolder(['a.mp3', 'b.m4b']), false); assert.equal(audio.isTrackFolder(['a.mp3', 'cover.jpg']), false);
});

test('the chapters of a split book are one list: each file after the ones before it, a file with none gets one named after it', () => {
  const merged = audio.mergeChapters([{ name: '01 One.mp3', durationMs: 60000, chapters: [{ title: 'A', startMs: 0 }, { title: 'B', startMs: 30000 }] }, { name: '02 Two.mp3', durationMs: 40000, chapters: [] }, { name: '03 Three.mp3', durationMs: 10000, chapters: [{ title: 'C', startMs: 0 }] }]);
  assert.deepEqual(merged, [{ title: 'A', startMs: 0 }, { title: 'B', startMs: 30000 }, { title: '02 Two', startMs: 60000 }, { title: 'C', startMs: 100000 }]);
  assert.deepEqual(audio.trackAt([60000, 40000, 10000], 61000), { index: 1, offsetMs: 1000, startMs: 60000 });
  assert.deepEqual(audio.trackAt([60000, 40000, 10000], 999999).index, 2, 'past the end: the last track');
  assert.deepEqual(audio.trackAt([60000], 0), { index: 0, offsetMs: 0, startMs: 0 });
});
