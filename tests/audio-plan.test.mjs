import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const audio = require('../src/main/audio-files.cjs');
const fixtures = new URL('./audio-fixtures/', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1').replace(/%20/g, ' ');

function library() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-plan-'));
  const put = (from, to) => { fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true }); fs.copyFileSync(path.join(fixtures, from), path.join(root, to)); };
  put('book.m4b', 'Ada Author/The Test Book/The Test Book.m4b');
  for (const n of [1, 2, 3]) put(`multi/0${n} Part ${n}.mp3`, `Ben Writer/Multi Book/0${n} Part ${n}.mp3`);
  for (const [n, disc] of [[1, 'CD 1'], [2, 'CD 2']]) put(`multi/0${n} Part ${n}.mp3`, `Ben Writer/Two Discs/${disc}/0${n} Part ${n}.mp3`);
  put('plain.mp3', 'plain.mp3'); put('one.flac', 'one.flac');
  put('one.m4a', 'Mixed/a.m4a'); put('one.ogg', 'Mixed/b.ogg');   // two files of two different albums in one folder: two books
  return root;
}

test('the scan plan: an M4B is a book, the tracks of a folder are one book in natural order, disc folders join their parent, loose files at the top are books of their own', async () => {
  const root = library();
  try {
    const plan = await audio.planLibrary({ targets: [{ root }] });
    const names = [...plan.singles.keys()].map(file => path.relative(root, file).replace(/\\/g, '/')).sort();
    assert.deepEqual(names, ['Ada Author/The Test Book/The Test Book.m4b', 'Mixed/a.m4a', 'Mixed/b.ogg', 'one.flac', 'plain.mp3']);
    const groups = [...plan.groups.values()].map(group => ({ dir: path.relative(root, group.dir).replace(/\\/g, '/'), tracks: group.tracks.map(track => track.n.replace(/\\/g, '/')), seconds: Math.round(group.durationSec) })).sort((a, b) => a.dir.localeCompare(b.dir));
    assert.deepEqual(groups.map(group => group.dir), ['Ben Writer/Multi Book', 'Ben Writer/Two Discs']);
    assert.deepEqual(groups[0].tracks, ['01 Part 1.mp3', '02 Part 2.mp3', '03 Part 3.mp3']);
    assert.deepEqual(groups[1].tracks, ['CD 1/01 Part 1.mp3', 'CD 2/02 Part 2.mp3'], 'the disc folders are one book, CD 1 before CD 2');
    assert.ok(groups[0].seconds >= 5 && groups[0].seconds <= 8, 'the lengths of the tracks add up: ' + groups[0].seconds);
    assert.equal(plan.skip.size, 2 + 1, 'the tracks after the first are not books of their own');
    const first = [...plan.groups.values()].find(group => /Multi Book/.test(group.dir)).first;
    assert.ok(plan.details.get(first.full)?.ok, 'the first track was read');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a file already read (same size and time) is not read again; a changed one is', async () => {
  const root = library();
  try {
    let reads = 0; const read = async file => { reads++; return audio.readAudioDetails(file); };
    const first = await audio.planLibrary({ targets: [{ root }], read });
    const firstReads = reads; assert.ok(firstReads >= 9, 'every file was read once: ' + firstReads);
    const catalog = [];
    for (const [full, file] of first.singles) catalog.push({ path: full, audio: { sig: audio.fileSig(file.bytes, file.mtimeMs), album: file.album, duration: file.durationSec, trackTitle: file.trackTitle } });
    for (const [full, group] of first.groups) catalog.push({ path: full, audio: { dir: group.dir, tracks: group.tracks.map(({ n, b, m, d, a, t }) => ({ n, b, m, d, a, t })) } });
    reads = 0; await audio.planLibrary({ targets: [{ root }], catalog, read }); assert.equal(reads, 0, 'nothing read again');
    fs.appendFileSync(path.join(root, 'plain.mp3'), Buffer.alloc(10)); reads = 0; await audio.planLibrary({ targets: [{ root }], catalog, read }); assert.equal(reads, 1, 'only the file that changed');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('copies downloaded from a host (one folder for all of them) stay books of their own, however alike their tags; a file that could not be read is read again, not remembered as empty', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-plan-')), dir = path.join(root, 'Downloaded from a host');
  try {
    fs.mkdirSync(dir, { recursive: true }); for (const n of [1, 2]) fs.copyFileSync(path.join(fixtures, `multi/0${n} Part ${n}.mp3`), path.join(dir, `0${n} Part ${n}.mp3`));
    const together = await audio.planLibrary({ targets: [{ root }] }); assert.equal(together.groups.size, 1, 'two alike files of one folder are one book (when nobody says they are not)');
    const named = await audio.planLibrary({ targets: [{ root }], solo: [path.join(dir, '01 Part 1.mp3'), path.join(dir, '02 Part 2.mp3')] }); assert.equal(named.groups.size, 0); assert.equal(named.singles.size, 2, 'the downloads being made (pending copies)');
    const catalog = [1, 2].map(n => ({ path: path.join(dir, `0${n} Part ${n}.mp3`), downloadedFrom: { id: 'x' }, audio: { sig: 'old', duration: 5 } }));
    const kept = await audio.planLibrary({ targets: [{ root }], catalog }); assert.equal(kept.groups.size, 0); assert.equal(kept.singles.size, 2, 'the downloads that were scanned before');
    let reads = 0; const read = async file => { reads++; return audio.readAudioDetails(file); };
    const first = await audio.planLibrary({ targets: [{ root }], solo: [...named.singles.keys()], read }), failed = [...first.singles].map(([full, file]) => ({ path: full, audio: { sig: audio.fileSig(file.bytes, file.mtimeMs), album: '', duration: 0, trackTitle: '' } }));
    reads = 0; await audio.planLibrary({ targets: [{ root }], solo: [...named.singles.keys()], catalog: failed, read }); assert.equal(reads, 2, 'a length of nothing means the tags were not read: they are read again');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a folder added by hand (only some files) is never a track folder', async () => {
  const root = library(), dir = path.join(root, 'Ben Writer', 'Multi Book');
  try {
    const plan = await audio.planLibrary({ targets: [{ root: dir, only: new Set(['01 part 1.mp3', '02 part 2.mp3']) }] });
    assert.equal(plan.groups.size, 0); assert.equal(plan.singles.size, 2);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
