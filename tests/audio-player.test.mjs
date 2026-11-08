import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { formatClock, formatSpan, audioLabel, placeOf, isAudioFormat } from '../src/renderer/audio-format.js';
import { startsOf, locate, chapterAt, previousChapterStart, nextChapterStart, stepSpeed, formatSpeed, loadSettings, SPEED_MIN, SPEED_MAX, SETTINGS_KEY, DEFAULT_SETTINGS } from '../src/renderer/audio-player.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');

test('the clock: m:ss under an hour, h:mm:ss over; a length of time for a cover; what a cover says for a book heard, half heard or finished', () => {
  assert.equal(formatClock(0), '0:00'); assert.equal(formatClock(75), '1:15'); assert.equal(formatClock(3725), '1:02:05'); assert.equal(formatClock(-4), '0:00'); assert.equal(formatClock('x'), '0:00');
  assert.equal(formatSpan(43500), '12h 05m'); assert.equal(formatSpan(2700), '45m'); assert.equal(formatSpan(50), '50s');
  assert.equal(audioLabel({ audio: { duration: 43500 }, progress: { value: 0 } }), '12h 05m');
  assert.equal(audioLabel({ audio: { duration: 43500 }, progress: { value: 0.5 } }), '6h 02m left');
  assert.equal(audioLabel({ audio: { duration: 43500 }, progress: { value: 0.999, read: true } }), '12h 05m');
  assert.equal(audioLabel({ audio: {}, progress: {} }), 'Audiobook');
  assert.equal(isAudioFormat('m4b'), true); assert.equal(isAudioFormat('PDF'), false);
});

test('a saved place is "a:<milliseconds>", else the fraction of the book; never past the end', () => {
  assert.equal(placeOf({ locator: 'a:93500' }, 600000), 93500);
  assert.equal(placeOf({ locator: 'a:9999999' }, 600000), 600000);
  assert.equal(placeOf({ value: 0.25 }, 600000), 150000);
  assert.equal(placeOf({ locator: '/epubcfi(/6/2)', value: 0 }, 600000), 0);
  assert.equal(placeOf(null, 600000), 0);
});

test('a book of several files is one timeline: the file and the place in it, the first file that ends after the position, else the last', () => {
  const tracks = [{ d: 60000 }, { d: 40000 }, { d: 10000 }];
  assert.deepEqual(startsOf(tracks), [0, 60000, 100000]);
  assert.deepEqual(locate(tracks, 0), { index: 0, offsetMs: 0, startMs: 0 });
  assert.deepEqual(locate(tracks, 59999), { index: 0, offsetMs: 59999, startMs: 0 });
  assert.deepEqual(locate(tracks, 60000), { index: 1, offsetMs: 0, startMs: 60000 });
  assert.deepEqual(locate(tracks, 105000), { index: 2, offsetMs: 5000, startMs: 100000 });
  assert.equal(locate(tracks, 9e9).index, 2); assert.equal(locate([], 5).index, 0);
});

test('chapters: the one a position is in; the previous one restarts the chapter when more than three seconds in', () => {
  const chapters = [{ title: 'A', startMs: 0 }, { title: 'B', startMs: 30000 }, { title: 'C', startMs: 90000 }];
  assert.equal(chapterAt(chapters, 0), 0); assert.equal(chapterAt(chapters, 29999), 0); assert.equal(chapterAt(chapters, 30000), 1); assert.equal(chapterAt(chapters, 1e9), 2); assert.equal(chapterAt([], 5), -1);
  assert.equal(previousChapterStart(chapters, 40000), 30000, 'ten seconds into B: the start of B');
  assert.equal(previousChapterStart(chapters, 31000), 0, 'a second into B: the chapter before');
  assert.equal(previousChapterStart(chapters, 1000), 0); assert.equal(previousChapterStart([], 1000), 0);
  assert.equal(nextChapterStart(chapters, 40000), 90000); assert.equal(nextChapterStart(chapters, 95000), null);
});

test('speed: steps of 0.05 between 0.5 and 3; the settings kept are checked (a skip that is not one of the choices is the default)', () => {
  assert.equal(stepSpeed(1, 1), 1.05); assert.equal(stepSpeed(1.95, 1), 2); assert.equal(stepSpeed(0.5, -1), SPEED_MIN); assert.equal(stepSpeed(3, 1), SPEED_MAX); assert.equal(stepSpeed(1.1, 1), 1.15, 'no drift in the decimals');
  assert.equal(formatSpeed(1.25), '1.25x'); assert.equal(formatSpeed(2), '2x');
  const storage = { getItem: key => (key === SETTINGS_KEY ? JSON.stringify({ speed: 9, volume: 0.4, skipBack: 7, skipForward: 60 }) : null) };
  assert.deepEqual(loadSettings(storage), { speed: SPEED_MAX, volume: 0.4, skipBack: 10, skipForward: 60 });
  assert.deepEqual(loadSettings({ getItem: () => 'not json' }), DEFAULT_SETTINGS); assert.deepEqual(loadSettings(null), DEFAULT_SETTINGS);
});

test('wired: the reader opens an audiobook with the player, lets go of it on every close, saves its place like a page, never turns pages for it', () => {
  assert.ok(reader.includes("import { createAudioPlayer } from './audio-player.js';") && reader.includes("else if(isAudioFormat(book.format))await readAudiobook(book,generation);"), 'the dispatch');
  assert.ok(reader.includes("quietly(()=>audioPlayer?.destroy());audioPlayer=null;$('reader').classList.remove('audio-book');"), 'cleanReader stops the sound');
  assert.ok(reader.includes('function captureReadingPosition(){if(audioPlayer){audioPlayer.flush();return;}') && reader.includes("function nearEndOfBook(last){if(typeof audioPlayer!=='undefined'&&audioPlayer)return audioPlayer.nearEnd();") && reader.includes('function navigatePage(direction){if(!currentBook||audioPlayer)return;'));
  assert.ok(fs.readFileSync(new URL('../src/renderer/audio-player.js', import.meta.url), 'utf8').includes('(ended || left <= Math.min(120000, total * 0.1)); }'), 'read when closed in the last two minutes, or the last tenth of a short book (a minute-long book was "read" at 0:42)');
  const playerSource = fs.readFileSync(new URL('../src/renderer/audio-player.js', import.meta.url), 'utf8');
  assert.ok(playerSource.includes('(loading ? Number(loading.offsetMs) || 0 : (Number(audio.currentTime) || 0) * 1000)') && playerSource.includes('function pausePlayback() { if (loading) loading.play = false; audio.pause(); setPlaying(false); }') && playerSource.includes("if (loading) { if (loading.play) pausePlayback(); else loading.play = true; return; }") && playerSource.includes("const previousChapter = () => { if (chapters.length) seekTo(") && playerSource.includes("sheet = sheet || (chapters.length ? 'chapters' : 'bookmarks')"), 'the place while a file loads is the place asked for; a pause (or a sleep timer) also stops a file that is loading; no chapters, no chapter keys; the sheet opens on what it has');
  assert.ok(main.includes("oldGroupByKey.get(group.dir.toLowerCase()") && main.includes('id = prior ? prior.id : idFor(full)') && main.includes('solo: [...pendingCopies.keys()]') && main.includes("if (b.audio?.tracks) return res.status(409).json(") && src.includes('||!!book.audio?.tracks;'), 'a folder book keeps its record (and id) when its first track changes; downloads are not grouped; a book of several files is not sent whole');
  assert.ok(reader.includes("save:(value,extra)=>save(value,extra)") && reader.includes("locator:'a:'+Math.round(positionMs),engine:'audio'"), 'the place and the bookmarks');
  assert.ok(reader.includes("if(audioPlayer&&event.key!=='Escape'&&event.key!=='F11'&&event.key!=='Tab'&&audioPlayer.handleKey(event))") && reader.includes('if(audioPlayer?.closeOverlay())event.preventDefault();'), 'the keys');
  assert.ok(reader.includes("active:()=>(!document.hidden||!!audioPlayer?.isPlaying())"), 'listening counts as reading time with the window hidden');
  assert.ok(src.includes('if(book.audio)return audioLabel(book);') && src.includes('function requestPageCount(book,bulk=false,streamed=false){if(book.audio)return;') && src.includes("['M4B',['M4B']],['MP3',['MP3']],['M4A',['M4A']],['OPUS',['OPUS']],['OGG',['OGG']],['FLAC',['FLAC']]"), 'the library: a length where the pages are, no page counts, a filter for each');
  assert.ok(src.includes('const pending=state.books.some(book=>!book.remote&&!book.audio&&!book.coverGenerated&&!coverAttempts.has(book.id)&&!coverStop.isLeft(book));'), 'the cover scan, when it settles, does not wait for an audiobook (its cover comes from the file; counting it started the scan again, for ever)');
  assert.ok(main.includes("'.m4b', '.mp3', '.m4a', '.opus', '.ogg', '.flac']);") && main.includes("web.get('/api/book/:id/audio-info'") && main.includes("web.get('/api/book/:id/audio-track'") && main.includes("'audio-info': ['GET'], 'audio-track': ['GET', 'HEAD']"), 'the server: the formats, the two routes, the host proxy');
});
