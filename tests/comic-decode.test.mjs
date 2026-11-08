// Run with: node --test
// Decoding the pages of a comic archive (CBZ, CBR...): the real code of reader.js against a stand-in Image whose decode() can be slow or refuse, as Chromium does when several big pictures are
// decoded at once ("The source image cannot be decoded") - what made "Page 34 could not be decoded" appear when flipping fast through a book of 3300 x 4500 PNGs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
function between(text, from, to) {
  const start = text.indexOf(from), end = text.indexOf(to, start);
  assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from);
  return text.slice(start, end + to.length);
}
const BLOCK = between(reader, '// ---- Decoding the pages of a comic archive ----', 'comicDecoded.clear();}').replace('COMIC_RETRY_MS=150', 'COMIC_RETRY_MS=4');
assert.ok(BLOCK.includes('COMIC_RETRY_MS=4'));

// `refuse(index, attempt)` says whether this try at decoding that page is refused; `delay(index)` how long a decode takes.
function lab({ pages = 60, refuse = () => false, delay = () => 6 } = {}) {
  const stats = { running: 0, max: 0, started: [], attempts: {} };
  class FakeImage {
    set src(value) { this.index = Number(String(value).replace('page:', '')); }
    decode() {
      const index = this.index, attempt = stats.attempts[index] = (stats.attempts[index] || 0) + 1;
      stats.running++; stats.max = Math.max(stats.max, stats.running); stats.started.push(index);
      return new Promise((resolve, reject) => setTimeout(() => { stats.running--; if (refuse(index, attempt)) reject(new DOMException('The source image cannot be decoded.', 'EncodingError')); else resolve(); }, delay(index)));
    }
  }
  const factory = new Function('Image', `let comicUrls=${JSON.stringify(Array.from({ length: pages }, (_, i) => 'page:' + i))};
${BLOCK}
return {decodedComicImage,prefetchComicPages,dropComicDecodes,comicDecoded,comicDecodeQueue,setCenter:value=>{comicWantCenter=value;},running:()=>comicDecodesRunning};`);
  return { ...factory(FakeImage), stats };
}
const settle = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms));

test('never more than two pictures are decoded at the same moment, however many pages are asked for', async () => {
  const p = lab(); p.setCenter(10);
  const entries = [8, 9, 10, 11, 12, 13].map(index => p.decodedComicImage(index));
  await Promise.all(entries.map(entry => entry.ready));
  assert.ok(p.stats.max <= 2, 'at most 2 at once, was ' + p.stats.max);
  assert.ok(entries.every(entry => entry.image && !entry.failed), 'and every page got decoded');
  p.prefetchComicPages(10); await settle(100);
  assert.ok(p.stats.max <= 2);
});

test('the pages nearest the one being read are decoded first, the page ahead before the page behind', async () => {
  const p = lab({ delay: () => 25 }); p.setCenter(10);
  p.decodedComicImage(10); p.decodedComicImage(11);                  // the two slots are taken
  p.decodedComicImage(13); p.decodedComicImage(8); p.decodedComicImage(12);
  await settle(250);
  assert.deepEqual(p.stats.started.slice(0, 2), [10, 11]);
  assert.deepEqual(p.stats.started.slice(2), [12, 8, 13], 'two ahead, then two behind, then three ahead');
});

test('a picture the browser refuses is asked for again a little later, and then shows', async () => {
  const p = lab({ refuse: (index, attempt) => index === 10 && attempt <= 2 }); p.setCenter(10);
  const entry = p.decodedComicImage(10);
  await entry.ready;
  assert.equal(entry.failed, false); assert.ok(entry.image, 'decoded on the third try');
  assert.equal(p.stats.attempts[10], 3);
});

test('a refusal is not remembered: a page refused four times is called undecodable, and asking for it again later tries afresh', async () => {
  let refusing = true;
  const p = lab({ refuse: index => refusing && index === 10 }); p.setCenter(10);
  const first = p.decodedComicImage(10); await first.ready;
  assert.equal(first.failed, true); assert.equal(p.stats.attempts[10], 4, 'four tries, one at a time');
  refusing = false;
  const again = p.decodedComicImage(10);
  assert.notEqual(again, first, 'the failure was not kept');
  await again.ready;
  assert.deepEqual([again.failed, !!again.image], [false, true]);
});

test('a page whose decode was refused while it was only being fetched ahead of time is fine when it is wanted', async () => {
  let refusing = true;
  const p = lab({ refuse: index => refusing && index === 11 });
  p.prefetchComicPages(10); await settle(150);                         // 11 is refused again and again
  assert.equal(p.comicDecoded.get(11)?.failed, true);
  refusing = false; p.setCenter(11);
  const entry = p.decodedComicImage(11); await entry.ready;
  assert.deepEqual([entry.failed, !!entry.image], [false, true], 'nothing of the earlier refusal is left');
});

test('flipping fast: pages that are no longer near are dropped from the queue before they are decoded', async () => {
  const p = lab({ delay: () => 40 }); p.setCenter(0);
  const queued = [0, 1, 2, 3].map(index => p.decodedComicImage(index));       // 0 and 1 start; 2 and 3 wait
  p.setCenter(30); const now = p.decodedComicImage(30);                      // the reader has flipped far ahead
  await now.ready; await settle(120);
  assert.ok(!p.stats.started.includes(2) && !p.stats.started.includes(3), 'pages 2 and 3 were never decoded: ' + p.stats.started.join(','));
  assert.equal(queued[2].skipped, true); assert.equal(now.failed, false);
  assert.ok(p.stats.started.includes(30));
  const wanted = p.decodedComicImage(2); assert.notEqual(wanted, queued[2], 'asked for again later, it is decoded afresh');
});

test('only pages near the one being read are kept', async () => {
  const p = lab(); p.prefetchComicPages(10); await settle(150);
  assert.deepEqual([...p.comicDecoded.keys()].sort((a, b) => a - b), [9, 11, 12, 13]);
  p.prefetchComicPages(30); await settle(150);
  assert.deepEqual([...p.comicDecoded.keys()].sort((a, b) => a - b), [29, 31, 32, 33]);
  assert.equal(p.decodedComicImage(-1), null); assert.equal(p.decodedComicImage(60), null, 'no page beyond the ends');
});

test('closing the book drops what is waiting and forgets everything decoded', async () => {
  const p = lab({ delay: () => 40 }); p.setCenter(10);
  const entries = [10, 11, 12, 13].map(index => p.decodedComicImage(index));
  p.dropComicDecodes();
  await Promise.all(entries.map(entry => entry.ready));
  assert.equal(p.comicDecoded.size, 0); assert.equal(p.comicDecodeQueue.length, 0);
  assert.equal(entries[2].skipped, true, 'waiting pages are told they are not wanted');
});

test('the reader uses it: the centre follows the page shown, a closed book drops its decodes, a page that did not decode still says so', () => {
  assert.match(reader, /comicIndex=pages\[0\]-1;comicWantCenter=comicIndex;/);
  assert.match(reader, /dropComicDecodes\(\);comicSpreadToken\+\+;/);
  assert.match(reader, /if\(entries\[index\]\?\.failed\)\{const missing=document\.createElement\('div'\);missing\.className='comic-page comic-page-missing';missing\.textContent='Page '\+page\+' could not be loaded \('/);
  assert.match(reader, /entries\[index\]\?\.image\?\.complete/);
  assert.ok(!/entry\.ready=image\.decode\(\)\.catch\(\(\)=>\{entry\.failed=true;\}\)/.test(reader), 'the old way, which remembered a refusal for good, is gone');
});
