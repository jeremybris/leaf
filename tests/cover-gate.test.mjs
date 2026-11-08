// Run with: node --test
// The cover sweep makes covers on as many tasks as there are cores, except that archives and EPUBs of 64 MiB or more go two at a time (which of them have to be brought into the window whole - an archive the library cannot read in pieces, a 7z, an EPUB - is not known beforehand):
// the real code is cut out of src.js and run on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8'), covers = fs.readFileSync(new URL('../src/renderer/covers.js', import.meta.url), 'utf8');
const start = src.indexOf('const WHOLE_FILE_COVER_FORMATS='), end = src.indexOf('async function coverSweep(){');
assert.ok(start > 0 && end > start, 'the gate is in src.js, before the sweep');
const make = () => new Function(src.slice(start, end) + '\nreturn { coverSlot, active: () => wholeFileCovers, waiting: () => wholeFileCoversWaiting.length };')();
const MIB = 1024 * 1024, big = (format, mib = 300) => ({ id: format + mib, format, bytes: mib * MIB });
const settled = async promise => { let done = false; promise.then(() => { done = true; }); await new Promise(resolve => setImmediate(resolve)); return done; };

test('two big books at a time: the third waits until one of the first two has finished, and is then let in; the number in work never goes over two', async () => {
  const { coverSlot, active, waiting } = make();
  const first = await coverSlot(big('CBZ')), second = await coverSlot(big('CBR')); assert.equal(active(), 2);
  const third = coverSlot(big('CBZ', 500)), fourth = coverSlot(big('EPUB', 100)); assert.equal(await settled(third), false, 'the third waits'); assert.equal(waiting(), 2); assert.equal(active(), 2);
  first(); const thirdRelease = await third; assert.equal(active(), 2, 'one went out, one came in'); assert.equal(await settled(fourth), false, 'and the fourth still waits'); assert.equal(waiting(), 1);
  second(); const fourthRelease = await fourth; assert.equal(active(), 2); thirdRelease(); fourthRelease(); assert.equal(active(), 0); assert.equal(waiting(), 0);
});

test('what is not gated: a small book, a PDF (its own loader decides how many at once), a format that is not brought in whole, a book of unknown size, whatever else is in work', async () => {
  const { coverSlot, active } = make();
  const a = await coverSlot(big('CBZ')), b = await coverSlot(big('CBZ'));
  for (const book of [{ format: 'CBZ', bytes: 64 * MIB - 1 }, { format: 'CBZ', bytes: 10 * MIB }, big('PDF', 900), { format: 'CBZ' }, { format: 'CBZ', bytes: 0 }, { format: 'CBZ', bytes: 'big' }, big('MOBI', 200), big('FB2', 200), big('JPG', 200), {}, { format: null, bytes: 500 * MIB }]) {
    const release = await Promise.race([coverSlot(book), new Promise(resolve => setTimeout(() => resolve('waited'), 20))]); assert.equal(typeof release, 'function', JSON.stringify(book)); release();
  }
  assert.equal(active(), 2, 'the two big ones are still the only ones counted'); a(); b(); assert.equal(active(), 0);
});

test('exactly 64 MiB is big; the formats are the archives and the EPUBs, in any case', async () => {
  const { coverSlot, active } = make();
  const releases = []; for (const format of ['cbz', 'ZIP', 'Rar', 'RAR5', '7z', 'kepub']) { const gate = coverSlot({ format, bytes: 64 * MIB }); if (releases.length < 2) { releases.push(await gate); assert.equal(active(), releases.length, format); } else { assert.equal(await settled(gate), false, format + ' waits: it is gated too'); } }
  assert.equal(active(), 2);
});

test('a release that is called twice (a cover that fails after it was done, say) gives back one place, not two', async () => {
  const { coverSlot, active } = make();
  const a = await coverSlot(big('CBZ')), b = await coverSlot(big('CBZ')), c = coverSlot(big('CBZ')); a(); a(); a(); assert.equal(await settled(c), true, 'the one that waited is in'); assert.equal(active(), 2, 'a, called three times, gave back one place'); const d = coverSlot(big('CBZ')); assert.equal(await settled(d), false, 'and nobody gets in for a second helping');
  b(); (await c)(); (await d)(); assert.equal(active(), 0);
});

test('wired into the sweep: a book waits for its place before its cover is started (so the stall clock does not run while it waits), and gives the place back whatever happens', () => {
  const sweep = src.slice(end, src.indexOf('function logCoverEvent('));
  assert.ok(sweep.includes("const release=await coverSlot(book);if(coverStop.stopping){coverAttempts.delete(book.id);release();break;}const started=Date.now();logCoverEvent(book,'started');"), 'the place first (a Cancel pressed while the book waited gives it back and does not start it), then the clock and the log'); assert.ok(sweep.includes("logCoverEvent(book,'failed',Date.now()-started,reason);queueCoverRefresh();}finally{release();}"), 'given back in a finally');
  assert.equal((sweep.match(/coverSlot\(/g) || []).length, 1);
});

test('the cover of an archive is made from the first picture as the file the library gave, not copied into bytes and wrapped again', () => {
  const cover = covers.slice(covers.indexOf('async function archiveCover('), covers.indexOf('async function imageCover('));
  assert.ok(cover.includes('const file=await entry.file.extract();return await imageCover(entry.path+entry.file.name,file);'));
  assert.ok(!/arrayBuffer\(\)/.test(cover), 'the picture is not read into memory a second time');
});
