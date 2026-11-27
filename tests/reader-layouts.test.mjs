// Run with: node --test
// The page layouts: their names (in the reader and in the two settings that choose a default), the new "1 Page - Manga", and that the server, the reader and the HTML agree on which layouts exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');

const EXPECTED = [
  ['single-fit', '1 Page - Fit Both'], ['single-height', '1 Page - Fit to Height'], ['single-width', '1 Page - Fit to Width'], ['manga-single-fit', '1 Page - Fit Both Manga'], ['manga-single-height', '1 Page - Fit to Height Manga'], ['manga-single-width', '1 Page - Fit to Width Manga'],
  ['spread', '2 Pages'], ['spread-offset', '2 Pages - Offset'], ['manga', '2 Pages - Manga'], ['manga-offset', '2 Pages - Manga Offset'], ['reading-mode', 'Animation Mode'], ['manga-reading-mode', 'Animation Mode - Manga'],
];   // ("Puzzle Book" is a layout too, but offered only for a book found to be a puzzle book: it is in the reader's list hidden, and in no list of defaults: puzzle-option.test.mjs)
const optionsOf = id => {
  const start = html.indexOf('id="' + id + '"'); assert.ok(start >= 0, id + ' is in the page');
  const select = html.slice(start, html.indexOf('</select>', start));
  return [...select.matchAll(/<option value="([^"]*)"([^>]*)>([^<]*)<\/option>/g)].map(match => ({ value: match[1], hidden: /hidden/.test(match[2]), label: match[3] }));
};

test('the reader\'s layout list has the new names: "1 Page - Fit Both" first, "1 Page - Manga" after the two Fit layouts, "Animation Mode - Manga" last', () => {
  const shown = optionsOf('reader-layout').filter(option => !option.hidden).map(option => [option.value, option.label]);
  const RENAMED = { "manga-single-fit": "1 Page - Fit Both", "manga-single-height": "1 Page - Fit to Height", "manga-single-width": "1 Page - Fit to Width", manga: "2 Pages", "manga-offset": "2 Pages - Offset", "manga-reading-mode": "Animation Mode" };   // (1.9.28: in the reader the list shows one mode at a time, so the Manga twins carry the plain names; the settings lists keep the Manga names)
  assert.deepEqual(shown, EXPECTED.map(([value, label]) => [value, RENAMED[value] || label]));
  assert.ok(optionsOf('reader-layout').some(option => option.value === 'continuous' && option.hidden), 'the scrolling layout is still there, hidden');
});

test('the two settings that choose a default layout list the very same layouts with the very same names', () => {
  // 1.9.29: Settings has two defaults, one for books and one for Manga books, each listing only the orientations of its kind (the Manga ones carry the names with "Manga")
  assert.deepEqual(optionsOf('default-reading-layout').map(option => [option.value, option.label]), EXPECTED.filter(([value]) => !value.startsWith('manga') && !['manga'].includes(value) && value !== 'manga-offset'), 'Settings: default reading orientation (not Manga)');
  assert.deepEqual(optionsOf('default-manga-layout').map(option => [option.value, option.label]), EXPECTED.filter(([value]) => value.startsWith('manga')), 'Settings: default reading orientation for new Manga books');
  const library = optionsOf('library-root-default-layout');
  assert.deepEqual(library[0], { value: '', hidden: false, label: 'Use Global Default and Manga Folder Rule' });
  assert.deepEqual(library.slice(1).map(option => [option.value, option.label]), EXPECTED, 'Edit library: default reading orientation');
});

test('none of the old names is left anywhere', () => {
  for (const old of ['2 pages<', '2 pages -', '2 pages ·', 'first page offset', 'Manga - mirrored spread', 'Manga · mirrored spread', 'Manga - first page offset', 'Manga · first page offset']) assert.ok(!html.includes(old), 'index.html still has "' + old + '"');
  assert.ok(!/Manga · (mirrored|first)/.test(readme) && !readme.includes('"Manga - mirrored spread"'), 'and neither does the README');
});

test('every layout in the lists is one the reader and the server accept (saved per book, as a default, per library)', () => {
  const readerSet = reader.match(/const validLayouts=new Set\(\[([^\]]*)\]\)/)[1].match(/'([^']+)'/g).map(text => text.slice(1, -1));
  const serverSet = main.match(/const readingLayouts = new Set\(\[([^\]]*)\]\)/)[1].match(/'([^']+)'/g).map(text => text.slice(1, -1));
  assert.ok(readerSet.includes('manga-single') && serverSet.includes('manga-single'), 'the old "1 Page - Manga" is still read from old files (and turned into Fit to Height Manga by the reader)');
  for (const [value] of EXPECTED) { assert.ok(readerSet.includes(value), 'the reader accepts ' + value); assert.ok(serverSet.includes(value), 'the server accepts ' + value); }
  assert.deepEqual([...readerSet].sort(), [...serverSet].sort(), 'the same layouts on both sides');
});

// The real functions of reader.js that decide what a layout means.
function between(text, from, to) { const start = text.indexOf(from), end = text.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return text.slice(start, end + to.length); }
const IS_MANGA = "function isManga(){return readerLayout.startsWith('manga');}";
const IS_SINGLE = between(reader, 'function isSingleLayout(){', "readerLayout==='reading-mode';}");
const PAGE_GROUP = between(reader, 'function pageGroup(total,current){', 'return start+1<=total?[start,start+1]:[start];\n}');
assert.ok(reader.includes(IS_MANGA));
const layout = value => new Function(`let readerLayout=${JSON.stringify(value)};${IS_MANGA}\n${IS_SINGLE}\n${PAGE_GROUP}\nreturn {isManga,isSingleLayout,pageGroup};`)();

test('"1 Page - Manga" is a one-page layout read right to left; the others are what they were', () => {
  const expected = { 'single-fit': [false, true], 'single-height': [false, true], 'single-width': [false, true], 'manga-single-fit': [true, true], 'manga-single-height': [true, true], 'manga-single-width': [true, true], 'manga-single': [true, true], spread: [false, false], 'spread-offset': [false, false], manga: [true, false], 'manga-offset': [true, false], 'reading-mode': [false, true], 'manga-reading-mode': [true, true], puzzle: [false, false] };
  for (const [name, [manga, single]] of Object.entries(expected)) { const l = layout(name); assert.deepEqual([l.isManga(), l.isSingleLayout()], [manga, single], name); }
  assert.deepEqual(layout('manga-single-fit').pageGroup(10, 5), [5], 'one page at a time');
  assert.deepEqual(layout('single-height').pageGroup(10, 5), [5]);
  assert.deepEqual(layout('manga').pageGroup(10, 5), [5, 6]); assert.deepEqual(layout('manga-offset').pageGroup(10, 1), [1]);
  assert.deepEqual(layout('puzzle').pageGroup(10, 5), [5], 'Puzzle Book: one page of the book at a time (the page with its solution stands beside it, 1.8.89)');
});

test('"1 Page - Manga" is shown as Fit to Height (nothing but the person changes the layout or its direction)', () => {
  assert.match(reader, /singleFit\(\)==='single-height'\|\|readerLayout==='single'\?'fit-height':'fit-contain'/, 'a PDF page is fitted to the height');
  assert.match(reader, /fit=single&&singleFit\(\)!=='single-fit'\?\(singleFit\(\)==='single-width'\?'fit-width':'fit-height'\):'fit-contain'/, 'and so is a comic page (anything one-page that is not fit-width or Fit Both)');
  assert.doesNotMatch(reader, /fitLongerAxis/, 'the Fit button, which could switch the layout, is gone (a printer button took its place)');
});

// "1 Page - Fit Both" and "Animation Mode - Manga".
import { readingOrder } from '../src/renderer/panels.js';
test('"1 Page - Fit Both" fits the whole page within the window, by whichever side is the tighter: the contain fit of one page', () => {
  assert.match(reader, /const fitMode=isSingleLayout\(\)&&singleFit\(\)!=='single-fit'\?\(singleFit\(\)==='single-width'\?'width':'height'\):'contain'/, 'a PDF page: the smaller of the two scales (renderPdfPage takes min(widthScale,heightScale) for contain)');
  assert.match(reader, /fitScale=fitMode==='height'\?heightScale:fitMode==='width'\?widthScale:Math\.min\(widthScale,heightScale\)/);
  assert.match(reader, /fit=single&&singleFit\(\)!=='single-fit'\?\(singleFit\(\)==='single-width'\?'fit-width':'fit-height'\):'fit-contain'/, 'a comic page: the fit-contain class');
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.comic-spread.single.fit-contain .comic-page{max-width:100%}') && css.includes('.comic-spread.fit-contain .comic-page{max-width:50%;max-height:100%}'), 'one page in fit-contain is bounded by the full width and the full height');
  assert.deepEqual([layout('single-fit').isManga(), layout('single-fit').isSingleLayout()], [false, true]); assert.deepEqual(layout('single-fit').pageGroup(10, 5), [5]);
});
test('"Animation Mode - Manga" is Animation Mode with the panels read right to left, then down, and the Manga page controls', () => {
  assert.ok(reader.includes("function isAnimation(){return readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';}"));
  assert.ok(reader.includes("function panelsInOrder(analysis){return isManga()?readingOrder(analysis.panels,true):analysis.panels;}"), 'the order comes from the Manga direction');
  assert.ok(reader.includes("const panels=panelsInOrder(analysis);pdfPanelIndex=Math.max(0,Math.min(pdfPanelIndex,panels.length-1));const panel=panels[pdfPanelIndex]||panels[0]") && reader.includes("const panels=panelsInOrder(analysis);comicPanelIndex=Math.min(comicPanelIndex,panels.length-1);const panel=panels[comicPanelIndex]||panels[0]"), 'a PDF page and a comic page are shown panel by panel in that order');
  assert.equal((reader.match(/readerLayout[!=]==?'reading-mode'/g) || []).length, 2, 'only isAnimation and isSingleLayout name the layout; every other check asks isAnimation(), so both modes behave alike');
  assert.ok(reader.includes("if(isAnimation()){comicPanelIndex=0;pdfPanelIndex=0;}"), 'choosing either mode starts at the first panel of the page');
  // A page of four panels in two rows, found left to right: the Manga order is the right one first in each row.
  const found = [{ x: 0, y: 0, w: 100, h: 100 }, { x: 110, y: 0, w: 100, h: 100 }, { x: 0, y: 110, w: 100, h: 100 }, { x: 110, y: 110, w: 100, h: 100 }];
  assert.deepEqual(readingOrder(found, true).map(box => box.x + ',' + box.y), ['110,0', '0,0', '110,110', '0,110']);
  assert.deepEqual(readingOrder(found, false).map(box => box.x + ',' + box.y), ['0,0', '110,0', '0,110', '110,110']);
  assert.ok(layout('manga-reading-mode').isManga(), 'the Left arrow goes on, as in the other Manga layouts');
});
test('in an Animation Mode everything outside the panel on screen is black: the page image is cut to the panel and the frame behind it is black', () => {
  assert.ok(reader.includes("function maskToPanel(image,panel,analysis,scale,multiple){if(!multiple){image.style.clipPath='';return;}"), 'a page shown whole is not cut');
  assert.ok(reader.includes("image.style.clipPath='inset('+top.toFixed(1)+'px '+right.toFixed(1)+'px '+bottom.toFixed(1)+'px '+left.toFixed(1)+'px)';"), 'cut to the panel, in the image’s own scale');
  assert.equal(reader.split("maskToPanel(image,panel,analysis,scale,multiple);frame.appendChild(image);").length - 1, 2, 'for a comic page and for a PDF page');
  const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.comic-panel-frame\{position:absolute;inset:0;width:100%;height:100%;overflow:hidden;background:#000\}/);
  // The numbers: a 1000×1500 page shown at scale 0.5 with the panel at (100,200) 400×300 is cut 100px from the top, 250 from the right, 500 from the bottom, 50 from the left.
  const style = {}; const image = { style };
  new Function('image', 'panel', 'analysis', 'scale', 'multiple', reader.slice(reader.indexOf('function maskToPanel('), reader.indexOf('\n', reader.indexOf('function maskToPanel('))) + '\nmaskToPanel(image,panel,analysis,scale,multiple);')(image, { x: 100, y: 200, w: 400, h: 300 }, { width: 1000, height: 1500 }, 0.5, true);
  assert.equal(style.clipPath, 'inset(100.0px 250.0px 500.0px 50.0px)');
});
