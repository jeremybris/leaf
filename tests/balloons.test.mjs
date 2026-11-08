// The lettering of a comic page: what the voice reader reads and the search looks through — the lines in balloons
// and caption boxes, and nothing the text recognizer makes of the art.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { letteringLines, groupLettering, orderBalloons, tidyLettering, letteringBalloons, letteringText, balloonShape, pageBalloons, balloonText, balloonExtent, extendPanelsWithBalloons, balloonPanelIndex, balloonSure, DEFAULT_LETTERING_OPTIONS } from '../src/renderer/balloons.js';

// A synthetic page: `w` x `h` pixels, painted with rectangles of a colour.
function page(w, h, fill = [230, 120, 60]) {
  const data = new Uint8ClampedArray(w * h * 4);
  const paint = (x, y, pw, ph, [r, g, b]) => { for (let yy = y; yy < y + ph; yy++) for (let xx = x; xx < x + pw; xx++) { const p = (yy * w + xx) * 4; data[p] = r; data[p + 1] = g; data[p + 2] = b; data[p + 3] = 255; } };
  paint(0, 0, w, h, fill);
  return { data, paint };
}
const WHITE = [250, 250, 248], INK = [20, 20, 20];
// A line of "lettering": a row of dark marks on the ground, as the recognizer would box it.
function letter(painter, x, y, width, height, words, confidence = 90) {
  for (let k = x + 2; k < x + width - 2; k += 6) painter.paint(k, y + 2, 3, height - 4, INK);
  return { words: words.map((text, i) => ({ text, confidence, box: { x0: x + i * 10, y0: y, x1: x + i * 10 + 8, y1: y + height } })), box: { x0: x, y0: y, x1: x + width, y1: y + height } };
}

test('lettering: lines of confident words on white ground are kept; what is read off the art is not', () => {
  const { data, paint } = page(400, 300);
  paint(40, 40, 200, 100, WHITE);   // a balloon
  const inBalloon = letter({ paint }, 60, 60, 120, 16, ['HELLO', 'THERE']), below = letter({ paint }, 60, 84, 100, 16, ['OLD', 'FRIEND']);
  const onArt = letter({ paint }, 60, 200, 120, 16, ['WHOOSH']);                       // dark marks on orange: a sound effect on the art
  const unsure = { ...letter({ paint }, 60, 110, 60, 16, ['TH']), words: [{ text: 'TH', confidence: 35, box: { x0: 60, y0: 110, x1: 68, y1: 126 } }] };
  const mark = letter({ paint }, 200, 110, 20, 16, ['%']);                               // no letters at all
  paint(260, 240, 120, 16, WHITE); const sign = letter({ paint }, 260, 240, 120, 16, ['EXIT']);   // on a white strip no bigger than itself, in the middle of the art: a sign
  const kept = letteringLines([inBalloon, below, onArt, unsure, mark, sign], data, 400, 300, { debug: true });
  assert.deepEqual(kept.map(line => line.text), ['HELLO THERE', 'OLD FRIEND']);
  assert.deepEqual(kept.rejected.map(line => [line.why, line.text]), [['inner', 'WHOOSH'], ['confidence', 'TH'], ['letters', '%'], ['pale', 'EXIT']]);
  assert.ok(kept[0].pale >= DEFAULT_LETTERING_OPTIONS.minPale && kept[0].inner >= DEFAULT_LETTERING_OPTIONS.minInner);
});

test('lettering: a line far taller than the page’s other lines is not lettering', () => {
  const { data, paint } = page(400, 400);
  paint(20, 20, 360, 360, WHITE);
  const lines = [0, 1, 2, 3].map(i => letter({ paint }, 40, 40 + i * 24, 120, 16, ['LINE', String(i)]));
  const tall = letter({ paint }, 200, 200, 120, 60, ['BOOM']);
  const kept = letteringLines([...lines, tall], data, 400, 400, { debug: true });
  assert.equal(kept.length, 4);
  assert.deepEqual(kept.rejected.map(line => [line.why, line.text]), [['height', 'BOOM']]);
  // ...but with too few lines to tell the typical height from, nothing is judged by height.
  assert.equal(letteringLines([lines[0], tall], data, 400, 400).length, 2);
});

test('lettering: lines one below the other and overlapping sideways are one balloon; a line the recognizer missed leaves a gap that does not break it', () => {
  const box = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
  const lines = [
    { text: 'A', confidence: 90, box: box(100, 10, 200, 26) }, { text: 'B', confidence: 80, box: box(110, 30, 190, 46) }, { text: 'C', confidence: 70, box: box(105, 70, 195, 86) },   // 24 pixels missing between B and C: a lost line
    { text: 'D', box: box(300, 12, 380, 28) }, { text: 'E', box: box(305, 32, 375, 48) },                                              // a second balloon beside the first
    { text: 'F', box: box(100, 200, 200, 216) },                                                                                        // far below: its own
  ];
  const balloons = groupLettering(lines);
  assert.deepEqual(balloons.map(balloon => balloon.text), ['A\nB\nC', 'D\nE', 'F']);
  assert.deepEqual(balloons[0], { x: 100, y: 10, w: 100, h: 76, lines: lines.slice(0, 3), text: 'A\nB\nC', confidence: 80 }, 'with the mean of its lines\' confidence');
});

test('lettering: balloons in reading order — rows from the top, left to right, or right to left for manga', () => {
  const balloons = [{ x: 300, y: 10, w: 80, h: 40, text: 'right' }, { x: 20, y: 20, w: 80, h: 40, text: 'left' }, { x: 100, y: 200, w: 80, h: 40, text: 'below' }];
  assert.deepEqual(orderBalloons(balloons).map(balloon => balloon.text), ['left', 'right', 'below']);
  assert.deepEqual(orderBalloons(balloons, true).map(balloon => balloon.text), ['right', 'left', 'below']);
});

test('lettering: tidied for a voice — comic capitals in sentence case, the recognizer’s slips mended', () => {
  assert.equal(tidyLettering('NO ONE HAS EVER\nCOME OUT OF THERE\nALIVE. WHY SHOULD\nWE PUT OUR FAITH\nIN YOU?'), 'No one has ever come out of there alive. Why should we put our faith in you?');
  assert.equal(tidyLettering('l SURE HOPE\nSO. l\'M FINE'), 'I sure hope so. I\'m fine');
  assert.equal(tidyLettering('1 SURE HOPE'), 'I sure hope');
  assert.equal(tidyLettering('A FINGER-\nHOLD, S0 G00D'), 'A fingerhold, so good');
  assert.equal(tidyLettering('THE B52 FLEW IN 3D AT 10 TO 5, R2 T00.'), 'The B52 flew in 3D at 10 to 5, R2 too.');
  assert.equal(tidyLettering('OUR MAN 1S 1ST, AT 10AM ON THE 2ND.'), 'Our man is 1ST, at 10AM on the 2ND.');
  assert.equal(tidyLettering('WHAT ARE\nYOU GOING\nTO DO? I DON\'T KNOW!'), 'What are you going to do? I don\'t know!');
  assert.equal(tidyLettering('Mixed case stays\nas it is.'), 'Mixed case stays as it is.');
  assert.equal(tidyLettering('| bet\neven Marie\nAntoinette'), 'I bet even Marie Antoinette', 'a pipe standing as a word is an I in any lettering');
  assert.equal(tidyLettering('didn’t you\nsay youd\neven consider\nhostility\n?'), 'didn’t you say you\'d even consider hostility?', 'a lost apostrophe is put back; a mark on a line of its own joins the word before');
  assert.equal(tidyLettering('Im fine, youre not. Dont!'), 'I\'m fine, you\'re not. Don\'t!');
  assert.equal(tidyLettering('(| Just how\nmuch'), 'Just how much', 'a scrap of marks at the start goes');
  assert.equal(tidyLettering('quite a strange place il'), 'quite a strange place', 'and a scrap of letters that is no word at the end');
  assert.equal(tidyLettering('Hey, Al! Plan B is go'), 'Hey, Al! Plan B is go', 'a scrap with a mark, or in the middle, stays: a name, a plan B');
  assert.equal(tidyLettering('yi'), ''); assert.equal(tidyLettering('No.'), 'No.'); assert.equal(tidyLettering('Hm?'), 'Hm?');
  assert.equal(tidyLettering(''), '');
});

test('lettering: a panel’s balloons, in order, with their boxes in the panel’s pixels — and as text', () => {
  const { data, paint } = page(600, 300);
  paint(20, 20, 260, 120, WHITE); paint(320, 20, 260, 120, WHITE);
  const left1 = letter({ paint }, 40, 40, 200, 16, ['WE', 'MEET']), left2 = letter({ paint }, 40, 64, 160, 16, ['AGAIN.']);
  const right1 = letter({ paint }, 340, 40, 200, 16, ['SO', 'WE', 'DO.']);
  const art = letter({ paint }, 40, 200, 200, 16, ['KRAKOOM']);
  const balloons = letteringBalloons([right1, art, left2, left1], data, 600, 300);
  assert.deepEqual(balloons.map(balloon => balloon.text), ['We meet again.', 'So we do.']);
  assert.deepEqual({ x: balloons[0].x, y: balloons[0].y, w: balloons[0].w, h: balloons[0].h }, { x: 40, y: 40, w: 200, h: 40 });
  assert.equal(letteringText([right1, art, left2, left1], data, 600, 300, { rightToLeft: true }), 'So we do.\nWe meet again.');
});

// ---- The shape around the words: the balloon's outline, found from the picture.
// An ellipse outline of ink on the page, `rx` by `ry` about (cx, cy), about as thick as a pen stroke.
function ellipse(painter, cx, cy, rx, ry, inner = 0.88) { for (let y = Math.floor(cy - ry) - 1; y <= cy + ry + 1; y++) for (let x = Math.floor(cx - rx) - 1; x <= cx + rx + 1; x++) { const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (d >= inner && d <= 1) painter.paint(x, y, 1, 1, INK); } }
const within = (inner, outer, slack = 0) => inner.x >= outer.x - slack && inner.y >= outer.y - slack && inner.x + inner.w <= outer.x + outer.w + slack && inner.y + inner.h <= outer.y + outer.h + slack;

test('a balloon\'s shape: the closed outline around the words, found by flooding the white from the words out to the ink', () => {
  const { data, paint } = page(400, 300, WHITE);
  paint(0, 0, 400, 300, [90, 140, 200]); paint(20, 20, 360, 260, WHITE);   // a panel of white with the art's blue around it
  ellipse({ paint }, 150, 100, 110, 60);
  const words = { x: 100, y: 92, w: 100, h: 16 }; letter({ paint }, words.x, words.y, words.w, words.h, ['SO', 'WE', 'MEET']);
  const shape = balloonShape(data, 400, 300, words);
  assert.ok(shape, 'found');
  assert.ok(within(words, shape), 'it holds the words: ' + JSON.stringify(shape));
  assert.ok(within(shape, { x: 40, y: 40, w: 220, h: 120 }, 6), 'and lies within the outline: ' + JSON.stringify(shape));
  assert.ok(shape.w >= 190 && shape.h >= 100, 'the whole balloon, not just the words: ' + JSON.stringify(shape));
});

test('a balloon\'s shape: the tail, open at its tip, does not let the shape run out onto the page', () => {
  const { data, paint } = page(400, 300, WHITE);
  ellipse({ paint }, 150, 100, 110, 60);
  paint(143, 150, 14, 14, WHITE);                                  // the mouth of the tail: a gap in the outline
  paint(143, 150, 3, 60, INK); paint(154, 150, 3, 60, INK);        // the tail's two sides, running down, open at the end
  const words = { x: 100, y: 92, w: 100, h: 16 }; letter({ paint }, words.x, words.y, words.w, words.h, ['SO', 'WE', 'MEET']);
  const shape = balloonShape(data, 400, 300, words);
  assert.ok(shape, 'found');
  assert.ok(within(words, shape) && shape.w >= 190, 'the body: ' + JSON.stringify(shape));
  assert.ok(shape.y + shape.h <= 172, 'cut off at the mouth of the tail, not run down it onto the page: ' + JSON.stringify(shape));
});

test('a balloon\'s shape: words with nothing closed around them have none (the page\'s white, a caption with no box)', () => {
  const { data, paint } = page(400, 300, WHITE);
  const words = { x: 150, y: 140, w: 60, h: 16 }; letter({ paint }, words.x, words.y, words.w, words.h, ['OPEN']);
  assert.equal(balloonShape(data, 400, 300, words), null, 'on an open white page');
  const wide = { x: 40, y: 140, w: 320, h: 16 }; letter({ paint }, wide.x, wide.y, wide.w, wide.h, ['A', 'WIDE', 'CAPTION']);
  assert.equal(balloonShape(data, 400, 300, wide), null, 'even when the words are so big the window is the page');
  ellipse({ paint }, 180, 148, 60, 30); paint(176, 140, 8, 60, WHITE);   // an outline with a gap wider than any tail: open
  assert.equal(balloonShape(data, 400, 300, words), null, 'an outline open wide');
});

test('a page\'s balloons: groups of lettering with their shapes; the lobes of a joined balloon (one shape) make one balloon, read as columns', () => {
  const { data, paint } = page(600, 600, WHITE);
  ellipse({ paint }, 200, 100, 130, 60);
  const left = letter({ paint }, 90, 92, 100, 16, ['FIRST', 'LOBE']), right = letter({ paint }, 210, 92, 100, 16, ['SECOND', 'LOBE']);
  const loose = letter({ paint }, 60, 240, 100, 16, ['NO', 'OUTLINE']);
  const groups = groupLettering([left, right, loose].map(line => ({ ...line, text: line.words.map(word => word.text).join(' '), confidence: 90 })));
  const balloons = pageBalloons(groups, data, 600, 600);
  assert.equal(balloons.length, 2, JSON.stringify(balloons.map(balloon => [balloon.parts.map(part => part.text), balloon.shape])));
  assert.equal(balloons[0].parts.length, 2, 'the two lobes are one balloon'); assert.ok(balloons[0].shape && balloons[0].shape.w >= 240, 'with the one shape: ' + JSON.stringify(balloons[0].shape));
  assert.deepEqual(balloons[0].box, { x: 90, y: 92, w: 220, h: 16 }, 'its words\' box is the two lobes\' together');
  assert.equal(balloonText(balloons[0]), 'First lobe second lobe'); assert.equal(balloonText(balloons[0], true), 'Second lobe first lobe', 'right to left for manga');
  assert.equal(balloonText({ ...balloons[0], refined: 'FIRST LOBE,\nSECOND LOBE!' }), 'First lobe, second lobe!', 'the words read again from the balloon\'s own crop come first');
  assert.equal(balloons[1].shape, null, 'the words with no outline are a balloon of their own, with no shape'); assert.equal(balloons[1].parts[0].text, 'NO OUTLINE');
  assert.deepEqual(balloonExtent(balloons[1]), { x: 44, y: 224, w: 132, h: 48 }, 'taking a line\'s height around the words for the outline there is not');
});

test('the panels grown to hold their balloons whole: a balloon belongs to the panel its words lie in, and that panel takes in the whole shape', () => {
  const panels = [{ x: 0, y: 0, w: 200, h: 150 }, { x: 220, y: 0, w: 180, h: 150 }, { x: 0, y: 170, w: 400, h: 130 }];
  const overflowing = { box: { x: 120, y: 20, w: 60, h: 16 }, shape: { x: 100, y: 5, w: 130, h: 50 }, parts: [{ text: 'HEY', box: { x: 120, y: 20, w: 60, h: 16 } }] };   // words in the first panel, the outline over its right edge
  const gutter = { box: { x: 205, y: 160, w: 40, h: 8 }, shape: null, parts: [{ text: 'HM', box: { x: 205, y: 160, w: 40, h: 8 } }] };                                   // in the gutter, nearest the panel below
  const edge = { box: { x: 380, y: 155, w: 15, h: 8 }, shape: { x: 370, y: 150, w: 30, h: 20 }, parts: [{ text: 'X', box: { x: 380, y: 155, w: 15, h: 8 } }] };            // just under the right-hand panel, its outline over the page's edge
  assert.equal(balloonPanelIndex(overflowing, panels, 400, 300), 0); assert.equal(balloonPanelIndex(gutter, panels, 400, 300), 2, 'the nearest'); assert.equal(balloonPanelIndex(edge, panels, 400, 300), 1);
  assert.equal(balloonPanelIndex({ ...edge, box: { x: 380, y: 400, w: 15, h: 8 } }, panels, 400, 300), -1, 'far from every panel: none');
  const grown = extendPanelsWithBalloons(panels, [overflowing, edge], 400, 300);
  assert.deepEqual(grown[0], { x: 0, y: 0, w: 230, h: 150 }, 'grown to the right to hold the shape');
  assert.deepEqual(grown[1], { x: 220, y: 0, w: 180, h: 170 }, 'grown down to the shape under it, and kept within the page'); assert.deepEqual(grown[2], panels[2], 'untouched');
  assert.deepEqual(extendPanelsWithBalloons([], [overflowing], 400, 300), []);
});

test('whether a balloon\'s words are worth saying: four letters or more always; fewer only when they are words and the recognizer was sure', () => {
  assert.equal(balloonSure({ parts: [{ text: 'HELLO', confidence: 40 }] }), true);
  assert.equal(balloonSure({ parts: [{ text: 'IN', confidence: 70 }] }), false, 'an "IN" read off a sign, unsurely');
  assert.equal(balloonSure({ parts: [{ text: 'OK', confidence: 90 }] }), true); assert.equal(balloonSure({ parts: [{ text: 'No.', confidence: 90 }] }), true);
  assert.equal(balloonSure({ parts: [{ text: 'SN', confidence: 95 }] }), false, 'no word, however sure'); assert.equal(balloonSure({ parts: [{ text: 'AD', confidence: 95 }] }), false);
  assert.equal(balloonSure({ parts: [{ text: '%', confidence: 99 }] }), false, 'no letters at all');
  assert.equal(balloonSure({ parts: [{ text: 'OH', confidence: 80 }, { text: 'NO', confidence: 90 }] }), true, 'the mean of the parts');
  assert.equal(balloonSure({ parts: [{ text: 'HELLO', confidence: 90 }], junk: true }), false, 'marked junk on a second reading: never');
});

test('lettering: wired — the panels are grown to hold their balloons, and the voice reader, the summaries and the search read a page\'s balloons, panel by panel, once', () => {
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.ok(reader.includes("import { letteringLines, groupLettering, pageBalloons, extendPanelsWithBalloons, balloonPanelIndex, balloonText, balloonSure, orderBalloons } from './balloons.js';"));
  assert.ok(reader.includes("if(fit&&!result.fitted){try{result=fitPanelsToBalloons(result,await comicPageBalloons(pageIndex,urgent));}"), 'a comic page\'s panels are fitted to its balloons');
  assert.ok(reader.includes("around.push({index,fit:index>center?distance<=3:distance<=1});") && reader.includes("if(fit){try{await detectComicPanels(index,true);}catch{}}}\n    if(comicPanelCache.get(center)?.confident){try{await refineComicPage(center);}catch{}}}"), 'the three pages ahead and the one behind are read ahead (1.8.81; it was one each way), the pages beyond get their panels only, and then the page shown has its balloons read again');
  assert.ok(reader.includes("setPageIndicator('Analyzing panels…');try{await detectComicPanels(pageIndex,true,true);}"), 'the page shown goes ahead of the pages read ahead');
  assert.ok(reader.includes("analysis=fitPanelsToBalloons(analysis,await pdfPageBalloons(number,analysis));"), 'and a PDF page\'s');
  assert.ok(reader.includes("function fitPanelsToBalloons(analysis,record){if(!analysis?.confident||!(analysis.panels?.length>1)||!record?.balloons?.length)return analysis;") && reader.includes("return {...analysis,cores,panels:extendPanelsWithBalloons(cores,balloons,analysis.width,analysis.height)};}"), 'the panels as found are kept as cores, for telling which panel a balloon is in');
  assert.ok(reader.includes("if(!crops?.length){whole=draw(0,0,pageWidth,pageHeight,width,height);({lines}=await recognizeCanvas(whole,{mode:'sparse',urgent,group}));}") && reader.includes("try{const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data,kept=letteringLines(lines,pixels,canvas.width,canvas.height);return pageBalloons(groupLettering(kept),pixels,canvas.width,canvas.height);}"), 'the balloons from the page read once, sparsely');
  assert.ok(reader.includes("const LETTERING_WIDTH=2400;") && reader.includes("function letteringScale(pageWidth){return Math.min(3,Math.max(0.3,LETTERING_WIDTH/Math.max(1,pageWidth)));}"), 'read at about 2400 pixels across');
  assert.ok(reader.includes("async function refineBalloons(record,source,alive=()=>true,some=null,urgent=false){") && reader.includes("await Promise.all(todo.map(balloon=>balloon.refining||(balloon.refining=(async()=>{") && reader.includes("for(const mode of balloon.parts.length>1?['auto','block']:['block']){if(!alive())return;const {lines}=await recognizeCanvas(canvas,{mode,urgent});"), 'each balloon\'s words read again from its own crop, all at once, and never twice');
  assert.ok(reader.includes("await refineBalloons(record,await loadImage(comicUrls[comicIndex]),()=>run===voiceRun,some,true);"), 'the voice\'s readings go first');
  assert.ok(reader.includes("if(letters(given).length<4&&letters(best)!==letters(given))balloon.junk=true;balloon.refined=goodWords(best)>goodWords(given)?best:'';"), 'a few letters that read differently on their own are a mark on the art; the second reading is kept when it has more words');
  assert.ok(reader.includes("some=analysis.panels.length>1?panelBalloonSet(record,analysis,panel):record.balloons;const generation=readerGeneration;await refineBalloons(record,await loadImage(comicUrls[comicIndex]),()=>run===voiceRun,some,true);"), 'in an Animation Mode, only the panel on screen is read again');
  assert.ok(reader.includes("async function comicPageLettering(index,rightToLeft,alive=()=>true){const key=index+(rightToLeft?':rtl':':ltr');if(comicLetteringCache.has(key))return comicLetteringCache.get(key);"), 'kept for the session');
  assert.ok(reader.includes("const text=pageBalloonText(record,analysis,rightToLeft);comicLetteringCache.set(key,text);return text;}"));
  assert.ok(reader.includes("comicPanelCache.clear();comicPanelPending.clear();comicLetteringCache.clear();comicBalloonCache.clear();comicBalloonReady.clear();pdfBalloonCache.clear();"), 'and let go with the book');
  // The search in a comic.
  assert.ok(reader.includes("if(isVisualFormat(currentBook.format)&&comicPages.length)return 'comic';return 'none';}"), 'a comic can be searched');
  assert.ok(reader.includes("else if(kind==='comic')searchIndexBuild=buildComicSearchIndex(generation);"));
  assert.ok(reader.includes("setSearchNotice('Reading page '+(i+1)+' of '+total+'…');let text='';try{text=normalizeText(await comicPageLettering(i,false,()=>generation===readerGeneration&&comicPages===pages_));}"), 'page by page, with word of how far it has got');
  assert.ok(reader.includes("if(key&&!failed&&pages.some(Boolean))keepFinding(key,{version:COMIC_TEXT_VERSION,pages});return {kind:'comic',pages};}"), 'kept with the book, unless a page could not be read');
  assert.ok(reader.includes("if(index.kind==='pdf'||index.kind==='comic'){const pages=index.pages;"), 'matched page by page like a PDF');
  assert.ok(reader.includes("else if(kind==='comic'){if(!pageGroup(comicPages.length,comicIndex+1).includes(match.page)||isAnimation()){comicIndex=match.page-1;comicPanelIndex=0;await renderComicSpread();}}"), 'a match takes the reader to its page');
  assert.ok(reader.includes("if(kind==='comic'){const {first,last}=visiblePageRange();return match=>match.page<first?-1:match.page>last?1:0;}"), 'the arrows step to matches on other pages');
});

// ---- a panel does not grow over the better part of another panel (1.9.32) ----------------------------------------
import { extendPanelsWithBalloons as extendKeepingOff } from '../src/renderer/balloons.js';
test('page 21 of Shomin Sample Volume 02: two balloons joined through a gutter (one shape) do not make the small panel above swallow the wide panel below; a small spill still grows its panel', () => {
  const box = (x, y, w, h) => ({ x, y, w, h });
  const panels = [box(52, 0, 369, 807), box(416, 60, 545, 762), box(50, 817, 324, 267), box(380, 817, 229, 267), box(50, 1088, 556, 311), box(601, 817, 360, 583)];
  const joined = { box: box(72, 876, 103, 343), shape: box(58, 820, 135, 454), parts: [{ text: 'IF YOU START' }] };
  const grown = extendKeepingOff(panels, [joined], 961, 1400);
  assert.deepEqual([grown[2].x, grown[2].y, grown[2].w, grown[2].h], [50, 817, 324, 271], 'cut back at the panel below (it was 456 high, and the panel below came after it in the reading order)');
  assert.deepEqual(grown[4], panels[4], 'the panel below is as it was');
  const spill = { box: box(80, 880, 100, 150), shape: box(60, 840, 140, 270), parts: [{ text: 'A BALLOON' }] };
  const small = extendKeepingOff(panels, [spill], 961, 1400);
  assert.equal(small[2].y + small[2].h, 1110, 'a balloon that reaches 26 px into a panel 311 high (8%) is shown whole');
  assert.equal(extendKeepingOff(panels, [joined], 961, 1400, { swallow: 1 })[2].h, 457, 'the share can be raised: the old growth (to the foot of the shape, y 1274)');
  assert.deepEqual(extendKeepingOff([box(0, 0, 100, 100), box(110, 0, 100, 100)], [{ box: box(40, 40, 20, 20), shape: box(30, 30, 160, 60), parts: [{ text: 'X' }] }], 400, 400)[0].w, 110, 'sideways too: cut back at the edge of the panel on the right (the gutter is kept)');
});
