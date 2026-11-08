// Run with: node --test
// Animation Mode and Animation Mode - Manga are offered only for a book in which panels were found (1.9.26): the real functions of reader.js, run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
function between(from, to) { const start = reader.indexOf(from), end = reader.indexOf(to, start); assert.ok(start >= 0 && end > start, from); return reader.slice(start, end + to.length); }
const SYNC = between('function syncAnimationOptions(){', '\n'), SAMPLES = between('function panelSamples(total){', '\n'), TWIN = between('const MANGA_TWIN=', '\n') + between('function mangaTwin(', '\n') + 'function syncMangaButton(){}';
function world({ format = 'PDF', layout = 'single-fit', verdict = null, id = 'b1' } = {}) {
  const options = ['single-fit', 'reading-mode', 'manga-reading-mode', 'puzzle'].map(value => ({ value, hidden: false, disabled: false }));
  const body = `let panelVerdict=${JSON.stringify(verdict)};let currentBook=${JSON.stringify({ id, format })};let readerLayout=${JSON.stringify(layout)};const isManga=()=>readerLayout.startsWith('manga');${TWIN}\nconst isVisualFormat=f=>['CBZ','CBR'].includes(f);const isAnimation=()=>readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';const $=()=>({options});\n${SYNC}\n${SAMPLES}\nreturn {syncAnimationOptions,panelSamples,set(v){panelVerdict=v;},setLayout(v){readerLayout=v;}};`;
  const api = new Function('options', body)(options);
  const shown = () => options.filter(o => o.value.endsWith('reading-mode')).map(o => !o.hidden && !o.disabled);
  return { api, shown };
}
test('not yet known, or panels found: both Animation orientations are offered, as before', () => {
  for (const verdict of [null, { id: 'b1', found: true }, { id: 'other', found: false }]) { const w = world({ verdict }); w.api.syncAnimationOptions(); assert.deepEqual(w.shown(), [true, false], JSON.stringify(verdict) + ': only the one of the mode (not Manga here) is listed'); }
  const cbz = world({ format: 'CBZ' }); cbz.api.syncAnimationOptions(); assert.deepEqual(cbz.shown(), [true, false]);
});
test('no panels found in the book: both are hidden (and disabled); a book that is in one of them keeps them; a file that is not a comic or a PDF never has them', () => {
  const w = world({ verdict: { id: 'b1', found: false } }); w.api.syncAnimationOptions(); assert.deepEqual(w.shown(), [false, false]);
  w.api.setLayout('manga-reading-mode'); w.api.syncAnimationOptions(); assert.deepEqual(w.shown(), [false, true], 'chosen before: not taken from under it (Manga mode: the Manga one)');
  const epub = world({ format: 'EPUB' }); epub.api.syncAnimationOptions(); assert.deepEqual(epub.shown(), [false, false]);
});
test('the probe looks at up to six pages spread over the book, and is started when a book has loaded, once per book', () => {
  const w = world(); assert.deepEqual(w.api.panelSamples(1), [1]); assert.deepEqual(w.api.panelSamples(3), [1, 2, 3]); assert.deepEqual(w.api.panelSamples(70), [10, 20, 30, 40, 50, 60]);
  assert.ok(reader.includes("syncNextBookButton();}void classifyBook(book,generation);"));
  const probe = between('async function probePanels(book,generation){', '\n}\n');
  assert.ok(probe.includes("readerCacheKey('panel-probe',book)") && probe.includes('setReaderCache(key,{found})') && probe.includes('typeof kept.found===\'boolean\''), 'the verdict is kept with the book: the next opening knows at once');
  assert.ok(probe.includes('confident&&analysis.panels.length>1') || reader.includes('analysis.confident&&analysis.panels.length>1'), 'a page counts when its panels were found with confidence and there are two or more');
});
