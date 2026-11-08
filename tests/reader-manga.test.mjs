// Run with: node --test
// The Manga layouts are read from right to left: arrow keys, the sides of the page and the arrow buttons at the foot all turn the page the other way round. (There is no swipe, since 1.8.26.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');

function between(text, from, to) {
  const start = text.indexOf(from), end = text.indexOf(to, start);
  assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from);
  return text.slice(start, end + to.length);
}
const IS_MANGA = "function isManga(){return readerLayout.startsWith('manga');}";
const BLOCK = between(reader, 'function turnDirection(direction){', "$('reader-next').textContent=manga?'←':'→';placeScrubBubble();renderChapterTicks();renderSearchMarks();}");   // (the line at the foot is put right too, 1.9.6: scrubber-direction.test.mjs)
assert.ok(reader.includes(IS_MANGA));

// The real functions with a stand-in page: `layout` is the reader's layout, `continuous` a continuous (scrolling) document.
function page(layout) {
  const classes = new Set(), elements = {}, turns = [];
  const element = id => elements[id] || (elements[id] = { textContent: id === 'reader-prev' ? '←' : id === 'reader-next' ? '→' : '', classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) }, getBoundingClientRect: () => ({ left: 0, width: 1000 }) });
  const factory = new Function('$', 'navigatePage', 'hideControls', 'placeScrubBubble', 'renderChapterTicks', 'renderSearchMarks', `let readerLayout=${JSON.stringify(layout)},pdfContinuous=null,readerScrubCurrent=0,comicPanelIndex=0,pdfPanelIndex=0;
${IS_MANGA}
${BLOCK}
return {pageTurnForKey,pageTurnForClick,navigateFromClick,syncPageDirection,setLayout:value=>{readerLayout=value;},setContinuous:value=>{pdfContinuous=value;}};`);
  const hidden = [], redrawn = [];
  return { ...factory(element, direction => turns.push(direction), () => hidden.push('hidden'), () => redrawn.push('bubble'), () => redrawn.push('ticks'), () => redrawn.push('marks')), turns, classes, element, hidden, redrawn };
}
const NORMAL = ['single', 'single-height', 'single-width', 'single-fit', 'reading-mode', 'spread', 'spread-offset', 'continuous'];
const MANGA = ['manga', 'manga-offset', 'manga-single', 'manga-reading-mode'];

test('in the ordinary layouts nothing has changed: Right goes on, Left goes back, a click on the right side goes on', () => {
  for (const layout of NORMAL) {
    const p = page(layout);
    assert.equal(p.pageTurnForKey('ArrowRight'), 1, layout); assert.equal(p.pageTurnForKey('ArrowLeft'), -1, layout);
    assert.deepEqual([p.pageTurnForClick(.05), p.pageTurnForClick(.2), p.pageTurnForClick(.5), p.pageTurnForClick(.8), p.pageTurnForClick(.95)], [-1, -1, 0, 1, 1], layout + ': the outer fifths');
  }
});

test('in all four Manga layouts (Animation Mode - Manga among them) everything is turned round: Left goes on, Right goes back; a click on the left side goes on', () => {
  for (const layout of MANGA) {
    const p = page(layout);
    assert.equal(p.pageTurnForKey('ArrowLeft'), 1, layout + ': Left goes on'); assert.equal(p.pageTurnForKey('ArrowRight'), -1, layout + ': Right goes back');
    assert.deepEqual([p.pageTurnForClick(.05), p.pageTurnForClick(.2), p.pageTurnForClick(.5), p.pageTurnForClick(.8), p.pageTurnForClick(.95)], [1, 1, 0, -1, -1], layout + ': left side goes on, right side goes back');
  }
});

test('a click on a side of the page turns it the Manga way, and a click in the middle (or in a scrolling document) turns nothing', () => {
  const manga = page('manga');
  manga.navigateFromClick(100); manga.navigateFromClick(900); manga.navigateFromClick(500);
  assert.deepEqual(manga.turns, [1, -1], 'left side: on; right side: back; middle: nothing');
  const ordinary = page('spread');
  ordinary.navigateFromClick(100); ordinary.navigateFromClick(900); ordinary.navigateFromClick(500);
  assert.deepEqual(ordinary.turns, [-1, 1]);
  const scrolling = page('manga'); scrolling.setContinuous({}); scrolling.navigateFromClick(100); scrolling.navigateFromClick(900);
  assert.deepEqual(scrolling.turns, [], 'a scrolling document has no page sides');
});

test('changing the layout changes the direction at once, in both ways, with nothing reloaded', () => {
  const p = page('single-height');
  assert.equal(p.pageTurnForKey('ArrowRight'), 1);
  p.setLayout('manga-offset'); assert.equal(p.pageTurnForKey('ArrowRight'), -1);
  p.setLayout('spread'); assert.equal(p.pageTurnForKey('ArrowRight'), 1);
  p.setLayout('manga'); assert.equal(p.pageTurnForClick(.05), 1);
  p.setLayout('continuous'); assert.equal(p.pageTurnForClick(.05), -1);
});

test('the arrow buttons at the foot change places and arrows in a Manga layout, and go back for every other', () => {
  const p = page('manga');
  p.syncPageDirection();
  assert.equal(p.element('reader').classList.contains('manga-direction'), true);
  assert.deepEqual([p.element('reader-prev').textContent, p.element('reader-next').textContent], ['→', '←'], 'previous page is the right-hand button with →; next page the left-hand one with ←');
  p.setLayout('single-height'); p.syncPageDirection();
  assert.equal(p.element('reader').classList.contains('manga-direction'), false);
  assert.deepEqual([p.element('reader-prev').textContent, p.element('reader-next').textContent], ['←', '→']);
  p.setLayout('manga-offset'); p.syncPageDirection();
  assert.equal(p.element('reader').classList.contains('manga-direction'), true);
});

test('the real handlers use these functions: the arrow keys, the page sides, and no swipe at all; the layout, opening a book and the continuous lock keep the foot in step', () => {
  assert.match(reader, /event\.preventDefault\(\);navigatePage\(pageTurnForKey\(event\.key\)\);\}\}/, 'the arrow keys');
  assert.ok(!reader.includes('pageTurnForSwipe') && !/navigatePage\([^)]*deltaX/.test(reader), 'no swipe turns a page, by touch, pen or mouse');
  assert.ok(reader.includes("if(Math.abs(deltaX)>=55||Math.abs(deltaY)>=55)lastSwipeAt=Date.now();}return;"), 'a finger that moved was not a tap, and turns nothing');
  assert.ok(!reader.includes('navigatePage(deltaX<0?1:-1)') && !reader.includes("navigatePage(event.key==='ArrowRight'?1:-1)"), 'no left-over fixed directions');
  assert.match(reader, /function navigateFromClick\(clientX,clicks=1,pointerType='mouse'\)\{const position=clickPosition\(clientX\),turn=pdfContinuous\?0:pageTurnForClick\(position\);if\(turn\)\{navigatePage\(turn\);return;\}/);
  assert.match(reader, /layoutChangedThisSession=true;syncPageDirection\(\);/, 'choosing a layout');
  assert.match(reader, /\$\('reader-layout'\)\.value=readerLayout;syncPuzzleOption\(\);syncAnimationOptions\(\);syncPageDirection\(\);setReaderTitle\(/, 'opening a book (the list of orientations first offers or hides Puzzle Book, 1.9.5)');
  assert.match(reader, /readerLayout='continuous';lockLayoutToContinuous\(\);syncPageDirection\(\);/, 'a scrolling document leaves the Manga direction');
  assert.match(reader, /rendition\.direction\(isManga\(\)\?'rtl'/, 'and an EPUB still lays itself out right to left');
});

test('the foot is mirrored in a Manga layout: the buttons change places and the chapter arrows turn round with them', () => {
  assert.match(css, /\.reader\.manga-direction \.reader-page-nav\{flex-direction:row-reverse\}/);
  assert.match(css, /\.reader\.manga-direction \.reader-chapter-button svg\{transform:scaleX\(-1\)\}/);
  assert.match(css, /\.pdf-spread\.manga\{flex-direction:row-reverse\}/, 'a PDF spread is mirrored like a comic archive one (.comic-spread.manga)');
  assert.match(css, /\.comic-spread\.manga\{flex-direction:row-reverse\}/);
});
