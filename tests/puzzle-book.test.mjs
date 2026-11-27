// Run with: node --test
// Puzzle books in the reader (1.8.89): the "Puzzle Book" layout in the lists, the finding kind on both sides, the detection when a book opens (here, or by the host),
// the solutions kept one by one, the layout taken by itself for a puzzle book unless one was chosen, and the right-hand page under its cover with its two buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const reader = read('src/renderer/reader.js'), html = read('src/renderer/index.html'), css = read('src/renderer/style.css'), main = read('src/main/main.cjs'), findings = read('src/main/findings.cjs'), readme = read('docs/DETAILS.md');

test('"Puzzle Book" is a layout: in the reader\'s list (hidden until a book is found to be a puzzle book, 1.9.5; not in the two default lists), accepted by the reader and the server, one page of the book at a time', () => {
  assert.equal((html.match(/<option value="puzzle" hidden disabled>Puzzle Book<\/option>/g) || []).length, 1, 'the reader\'s list only'); assert.equal((html.match(/<option value="puzzle"/g) || []).length, 1, 'not in Settings, not in Edit library');
  assert.ok(reader.includes("'manga','manga-offset','puzzle']);") && main.includes("'manga', 'manga-offset', 'puzzle']);"));
  assert.ok(reader.includes("function isPuzzleLayout(){return readerLayout==='puzzle';}"));
  assert.ok(reader.includes("if(isSingleLayout()||readerLayout==='continuous'||readerLayout==='puzzle')return[page];"), 'the page group is the one page: the arrows move one page');
});

test('the finding "puzzle" is one the host works out for a client and keeps (a whole-book kind), and the worker window does it on request', () => {
  assert.ok(findings.includes("'comic-text', 'mono', 'puzzle']"), 'findings.cjs');
  assert.ok(reader.includes("'comic-text','mono','puzzle']);"), 'the reader publishes it');
  assert.equal((reader.match(/else if\(job\.kind==='puzzle'\)\{await detectPuzzleBook\(generation\);await publishKept\(readerCacheKey\('puzzle',book\)\);\}/g) || []).length, 2, 'for a PDF and for a comic');
});

test('when a book opens it is looked at for puzzles, after the colour check, for PDFs and comics alike', () => {
  assert.ok(reader.includes("if(generation===readerGeneration&&!pdfContinuous){void detectMonochromeBook(generation);void detectPuzzleBook(generation);}"), 'a PDF');
  assert.ok(reader.includes("renderComicSpread();void detectMonochromeBook(readerGeneration);void detectPuzzleBook(readerGeneration);"), 'a comic');
  assert.ok(reader.includes("function cleanReader(){$('viewer').classList.remove('is-turning');resetPuzzleState();"), 'the state of the last book goes when it closes (its cache stays)');
  assert.ok(!/puzzle[^\n]*\b(clearKind|forget|rm)\(/.test(reader), 'nothing of the puzzle caches is deleted when a book closes');
});

test('the detection: the cache first, then the host for a book of its library (asked again while it works, up to five rounds), else the work here; a book closed midway goes on from where it was', () => {
  assert.ok(reader.includes("const usable=value=>findingStands(value,total),fromCache=usable(saved);"), 'a verdict "not a puzzle book" from a narrower look is made again (1.9.6)');
  assert.ok(reader.includes("for(let round=0;round<PUZZLE_HOST_ROUNDS&&generation===readerGeneration;round++){const started=Date.now(),got=await hostFinding('puzzle',null,{wait:WHOLE_BOOK_WAIT_MS});"));
  assert.ok(reader.includes("if(Date.now()-started<WHOLE_BOOK_WAIT_MS/2)break;}}"), 'a quick no from the host (an older Leaf) means the work is done here');
  assert.ok(reader.includes("const partial=saved&&saved.version===PUZZLE_VERSION&&saved.partial===true&&saved.pages===total&&Number(saved.look)>=LOOK?saved:null;value=await analyzePuzzleBook(generation,partial,key,found=>{if(generation===readerGeneration)applyPuzzleResult(found);});"));
  assert.ok(reader.includes("if(key&&badges.length%10===0)setReaderCache(key,{version:PUZZLE_VERSION,look:LOOK,partial:true,pages:total,section,classified,badges});"), 'the work done is kept every ten pages');
  assert.ok(reader.includes("if(key)keepFinding(key,value);}"), 'the finding kept and published');
});

test('the analysis: the last chapter or the last sixteen pages, the solutions read as lines, the badges of each puzzle page counted with the page\'s black shapes turned over, the numbers read again from the badge when missing', () => {
  assert.ok(reader.includes("section=sectionFromChapters(readerChapters,total);") && reader.includes("const tail=tailPages(total);await puzzlePagesInOrder(0,tail.length-1,i=>textFor(tail[i]),(i,text)=>{texts.set(tail[i],text||'');},stale);"));
  // several pages at once (1.8.90): as many engines as the processor has cores for, the results taken in page order
  assert.ok(reader.includes("const puzzleParallel=()=>Math.max(2,Math.min(8,poolLimit()*2));") && reader.includes("import { recognizeCanvas, expedite, ocrItems, ocrQuality, ocrStatus, poolLimit } from './ocr.js';"));
  assert.ok(reader.includes("const launch=()=>{while(next<=to&&inFlight.size<puzzleParallel()){const page=next++;inFlight.set(page,work(page).catch(error=>{") && reader.includes("for(let page=from;page<=to;page++){launch();const result=await inFlight.get(page);inFlight.delete(page);if(stop())return false;await take(page,result);if(stop())return false;}"));
  assert.ok(reader.includes("await puzzlePagesInOrder(section.from,section.to,page=>linesFor(page),(page,got)=>{if(got)pages.push({page,lines:got.lines,width:got.width});},stale);") && reader.includes("await puzzlePagesInOrder(first,section.from-1,page=>puzzlePageBadges(page),(page,got)=>{"));
  assert.ok(reader.includes("if(!isPuzzleBook(texts))return {version:PUZZLE_VERSION,look:LOOK,puzzle:false,pages:total,tail:TAIL_PAGES};"), 'the verdict says how many last pages were looked at, and with which look (1.9.10)');
  assert.ok(reader.includes("return {version:PUZZLE_VERSION,look:LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,section,kind:classified.kind,"), 'and so does a finding of a puzzle book (the stamp of this look)');
  assert.ok(fs.readFileSync(new URL('../src/renderer/cache-chart.js', import.meta.url), 'utf8').includes('among its last sixteen) is a puzzle book'), 'the help text of the puzzle books section of the chart in Settings > Library says how many pages');
  assert.ok(reader.includes("classified=classifySolutions(solutionEntries(pages));"));
  assert.ok(reader.includes("fromGray(flipDarkBlobs(gray,canvas.width,canvas.height,{radius:Math.max(4,Math.round(canvas.width/150))}),image.data);ctx.putImageData(image,0,0);"));
  assert.ok(reader.includes("const {lines:read}=await recognizeCanvas(canvas,{mode:'sparse',raw:true,dpi:puzzleDpi(canvas)}),lines=confidentLines(read,10),labels=puzzleLabels(lines.flatMap(line=>line.words),lines),reads=[];"), 'the badges read in sparse mode, every word kept, the engine told the page\'s real size');
  assert.ok(reader.includes("const puzzleDpi=canvas=>Math.round(canvas.width/8.25);") && reader.includes("const PUZZLE_READ_WIDTH=1000,PUZZLE_SOLUTIONS_WIDTH=1400,PUZZLE_HOST_ROUNDS=5;"));
  assert.ok(read('src/renderer/ocr.js').includes("user_defined_dpi: String(dpi)"), 'the engine takes the dpi of each page (1.8.89)');
  assert.ok(reader.includes("await recognizeCanvas(crop,{mode:'word',digits:true,raw:true})"), 'the badge\'s number read as digits');
  assert.ok(reader.includes("placed=assignPuzzleNumbers(trimFrontMatter(badges),classified.groups);") && reader.includes("const matched=matchSolutions(classified,placed);"));
  assert.ok(reader.includes("if(lines.reduce((count,line)=>count+line.words.length,0)>=least)return {lines,width:viewport.width};") && reader.includes("const text=await puzzleTextLines(number,12);if(text)return text;"), 'a PDF with text of its own (12 words or more) is not recognized');
});

test('the solutions are kept one by one as "Solution 1", "Solution 2"…, each with its puzzle and its page, beside the finding', () => {
  assert.ok(reader.includes("async function keepSolutionRecords(book,value){for(const [index,solution] of (value.solutions||[]).entries()){try{await setReaderCache(readerCacheKey('solution',book)+':'+(index+1),{name:solution.name||'Solution '+(index+1),puzzle:solution.puzzle,solution:solution.solution,book:book.id});}catch{}}}"));
  assert.ok(reader.includes("if(key&&value.puzzle&&!fromCache)await keepSolutionRecords(book,value);"), 'written for a finding made here or handed over by the host');
});

test('a puzzle book takes the Puzzle Book layout by itself, unless a layout was chosen for it (or changed this session), and the layout taken is saved to the book (1.9.9); what the person chooses is saved as always', () => {
  assert.ok(reader.includes("if(value?.puzzle&&currentBook&&!headless&&currentBook.layoutSet!==true&&!layoutChangedThisSession&&!isPuzzleLayout()&&!pdfContinuous){readerLayout='puzzle';$('reader-layout').value='puzzle';persistLayout();"));
  assert.equal((reader.match(/readerLayout='puzzle';\$\('reader-layout'\)\.value='puzzle';persistLayout\(\);/g) || []).length, 1, 'the automatic layout is saved to the book, in that one place');
  assert.ok(reader.includes("function applyLayout(){readerLayout=$('reader-layout').value;") && reader.includes("layoutChangedThisSession=true;") && reader.includes("persistLayout();}"), 'a layout chosen in the reader is saved, as before');
});

test('the spread: the page on the left, the page with its solution on the right under a black cover; "Reveal Solution" at the bottom left of the cover, "Hide Page" in its place once the page is shown, and the cover down again on the next page', () => {
  assert.ok(reader.includes("const puzzle=isPuzzleLayout()?puzzleSpreadPlan(target):null,drawn=puzzle?.solution?[target,puzzle.solution]:pages;"), 'a PDF');
  assert.ok(reader.includes("const puzzle=isPuzzleLayout()?puzzleSpreadPlan(pages[0]):null,drawn=puzzle?.solution?[pages[0],puzzle.solution]:pages;"), 'a comic');
  assert.ok(reader.includes("if(puzzleState.shownFor!==page){puzzleState.shownFor=page;puzzleState.revealed=false;}"), 'another page on the left: covered again');
  assert.ok(reader.includes("button.textContent=plan.revealed?'Hide Page':'Reveal Solution';") && reader.includes("puzzleState.revealed=!puzzleState.revealed;cover.hidden=puzzleState.revealed;button.textContent=puzzleState.revealed?'Hide Page':'Reveal Solution';"));
  assert.ok(reader.includes("const note=solution?'':onSolutionsPage(puzzleState.result,page)?'This is a page of the solutions.':puzzleState.checking&&!puzzleState.primed?(puzzleState.status||'Looking for the page with the solution…'):"), 'what the cover says when there is no page to show');
  assert.ok(css.includes(".solution-cover{position:absolute;inset:0;z-index:4;") && css.includes("background:#000") && css.includes(".solution-toggle{position:absolute;left:14px;bottom:72px;"), 'black, with the button at the bottom left, above the reader\'s bottom bar (1.9.10)');
  assert.match(readme, /Puzzle books \(1\.8\.89\)/); assert.match(readme, /Puzzle books matched faster, and by the host \(1\.8\.90\)/);
});

test('Settings > Library ends with the puzzle caches: how much they hold, and a button that deletes them all — the only thing that does (a book closing never does)', () => {
  const src = read('src/renderer/src.js'), store = read('src/renderer/offline-store.js');
  const library = html.slice(html.indexOf('id="settings-panel-library"'), html.indexOf('id="settings-panel-application"')), chart = fs.readFileSync(new URL('../src/renderer/cache-chart.js', import.meta.url), 'utf8');
  assert.ok(html.includes('id="cache-charts"') && !library.includes('id="cache-charts"') && !html.includes('id="delete-puzzles"'), 'the puzzle books are a section of the chart in the Clean Up tab (1.9.21; the tab, 1.9.22)');
  assert.ok(chart.includes("key: 'puzzles', name: 'Delete the Cache for All Puzzle Books'") && chart.includes('The matches stay when the book closes and when Leaf closes'));
  assert.ok(src.includes('refreshColorizerStatus();refreshGpuStatus();') && src.includes("clearReader:()=>kind==='downloaded'?clearHostReaderCache():kind==='puzzles'?clearPuzzleReaderCache():"), 'the reader\'s records and the program\'s findings both go');
  assert.ok(store.includes("if(/^(?:puzzle|solution):/.test(String(cursor.key)))cursor.delete();"), 'the finding and the Solution records');
  assert.ok(main.includes("web.get('/api/puzzles/cache'") && main.includes("await findings.clearKind('puzzle'); await downloaded.clearKind('puzzle');"));
});

test('a puzzle book is announced as soon as it is found, not after every puzzle page has been matched (1.9.7)', () => {
  assert.ok(reader.includes("section=answersChapter(readerChapters,total,lastWordPage(texts,total))||{from,to:total,how:'word'};}}\n  if(announce&&!stale())announce({version:PUZZLE_VERSION,puzzle:true,pages:total,tail:TAIL_PAGES,section,provisional:true});\n  if(!stale()){const items=await analyzeItemPages(section,total,stale);if(stale())return null;if(items)return items;}\n  if(!stale()){const numbered=await analyzeNumberedPuzzles(section,total,linesFor,stale);if(stale())return null;if(numbered)return numbered;}\n  let classified=partial?.classified||null;"), 'announced once the section is known, before the solutions are read and the puzzle pages matched');
  assert.ok(reader.includes("value=await analyzePuzzleBook(generation,partial,key,found=>{if(generation===readerGeneration)applyPuzzleResult(found);});"), 'applied for the book still open; never kept (only the finding is)');
  assert.ok(reader.includes("if(key)keepFinding(key,value);}"), 'the finding kept is the finished one');
  assert.ok(reader.includes("const before=puzzleState.map;puzzleState.map=matchSolutions(classified,assignPuzzleNumbers(trimFrontMatter(badges),classified.groups)).map;puzzleMatchingProgress(before);"));
});

test('while the puzzle pages are matched the page on screen is drawn again only when its own solution was just found; the note on the cover follows the work', () => {
  const start = reader.indexOf('function puzzleMatchingProgress(before){'), end = reader.indexOf('\n', start); assert.ok(start > 0 && end > start);
  const make = (state, layout = true) => {
    const note = { textContent: 'Looking for the page with the solution…' }, calls = [];
    const run = new Function('isPuzzleLayout', 'headless', 'pdfDoc', 'pdfPage', 'comicIndex', 'puzzleState', 'refreshPuzzleSpread', 'document', 'onSolutionsPage', reader.slice(start, end) + '\nreturn puzzleMatchingProgress;')(() => layout, false, {}, 40, 0, state, () => calls.push('redraw'), { querySelector: selector => selector === '#viewer .solution-note' ? note : null }, P_MODULE.onSolutionsPage);
    return { run, note, calls };
  };
  const state = { checking: Promise.resolve(), status: 'Matching the solutions to the puzzles of page 60…', result: { section: { from: 287, to: 325 } }, map: {} };
  let t = make(state); t.run({}); assert.deepEqual(t.calls, []); assert.equal(t.note.textContent, 'Matching the solutions to the puzzles of page 60…', 'no solution for page 40 yet: only the note moves');
  state.map = { 40: 301 }; t = make(state); t.run({}); assert.deepEqual(t.calls, ['redraw'], 'the page shown has its solution now'); assert.equal(t.note.textContent, 'Looking for the page with the solution…');
  t = make(state); t.run({ 40: 301 }); assert.deepEqual(t.calls, [], 'the same solution as before: nothing to draw');
  state.map = { 41: 302 }; t = make(state); t.run({ 41: 302 }); assert.deepEqual(t.calls, [], 'another page\'s solution does not matter to this one');
  const other = { ...state, map: {}, result: { section: { from: 30, to: 325 } } }; t = make(other); t.run({}); assert.equal(t.note.textContent, 'Looking for the page with the solution…', 'a page of the solutions has its own note');
  t = make({ ...state, map: {}, checking: null }); t.run({}); assert.equal(t.note.textContent, 'Looking for the page with the solution…', 'no work going on: the note is left');
  t = make(state, false); t.run({ 40: 1 }); assert.deepEqual(t.calls, [], 'not in the Puzzle Book layout: nothing to do');
});

// ---- the new analysis of the reader, run for real with stand-ins for the pages
function numbered({ total = 60, section = { from: 21, to: 60 }, answerNumbersOf, headingOf = () => null, stale = () => false, label = String, rejecting = [], pointerOf = () => [] } = {}) {
  const start = reader.indexOf('async function puzzlePagesInOrder('), endOrder = reader.indexOf('  return true;}', start) + '  return true;}'.length;
  const first = reader.indexOf('async function analyzeNumberedPuzzles('), last = reader.indexOf('async function analyzePuzzleBook(', first);
  assert.ok(start > 0 && endOrder > start && first > 0 && last > first);
  const code = reader.slice(start, endOrder) + '\n' + reader.slice(first, last), calls = { headings: [], statuses: [] };
  const state = { status: '', map: {} };
  const make = new Function('P', 'readerPageLabel', 'puzzleState', 'puzzleParallel', 'puzzlePageLines', 'puzzleMatchingProgress', 'PUZZLE_VERSION', 'LOOK', 'TAIL_PAGES', 'calls',
    'const {samplePage,beyondPages,answerNumberRuns,answerNumbers,answerPageRanges,headingRange,orderedHeadings,matchByHeadings,solutionPointers,pointedPages,refineWithPointers}=P;\n' + code + '\nreturn analyzeNumberedPuzzles;');
  const words = values => ({ lines: [{ words: values.map(([value, x]) => ({ text: String(value), box: { x0: x } })) }], width: 600 });
  const pageLines = async page => { if (rejecting.includes(page)) throw new Error('page ' + page + ' could not be read'); if (page >= section.from) return words(answerNumbersOf(page)); calls.headings.push(page); const h = headingOf(page), extra = pointerOf(page); return { lines: h || extra.length ? [{ words: [...(h ? ('PUZZLES ' + h.from + (h.to > h.from ? '-' + h.to : '')).split(' ') : []), ...extra.flatMap(target => ['SOLUTION', 'ON', 'PAGE', String(target)])].map(text => ({ text })) }] : [], width: 600 }; };
  const run = make(P_MODULE, label, state, () => 4, pageLines, () => calls.statuses.push(state.status), 1, 2, 16, calls);
  return { run: () => run(section, total, page => pageLines(page), stale), calls, state };
}
const P_MODULE = await import('../src/renderer/puzzles.js');

test('a book whose answers are numbered by the puzzles beyond its pages is matched by the headings, one answers page deciding (1.9.8)', async () => {
  // 60 pages: puzzle pages 3-20 hold 40 puzzles each, numbered from 1 (the heading of each page names them), the answers (pages 21-60) 18 entries a page in two columns, so that the entries of the page looked at
  // (page 44: 415 to 432) are well above the 60 page numbers; page 50 has a crossword's clue numbers too
  const puzzleNumber = page => 1 + 40 * (page - 3), answersPage = number => 21 + Math.floor((number - 1) / 18);
  const entries = page => { const first = 1 + 18 * (page - 21), out = []; for (let i = 0; i < 18; i++) out.push([first + i, i < 9 ? 40 : 330]); if (page === 50) for (let n = 1; n <= 12; n++) out.push([n, 150]); out.push([page - 2, 5], [7, 215]); return out; };
  const t = numbered({ answerNumbersOf: entries, headingOf: page => page >= 3 && page <= 20 ? { from: puzzleNumber(page), to: puzzleNumber(page) + 39 } : null });
  const result = await t.run();
  assert.equal(result.numbering, 'headings'); assert.equal(result.kind, 'puzzle'); assert.equal(result.puzzle, true); assert.equal(result.version, 1); assert.equal(result.look, 2, 'the stamp of the look (1.9.10)'); assert.equal(result.tail, 16); assert.deepEqual(result.section, { from: 21, to: 60 });
  assert.deepEqual(result.groups, [720]); assert.equal(result.solutions.length, 720); assert.equal(Object.keys(result.map).length, 18);
  const mostly = page => { const counts = new Map(); for (let n = puzzleNumber(page); n < puzzleNumber(page) + 40; n++) counts.set(answersPage(n), (counts.get(answersPage(n)) || 0) + 1); return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]; };   // (the answers page that holds most of the page's puzzles)
  for (const page of [3, 7, 12, 20]) assert.equal(result.map[page], mostly(page), 'puzzle page ' + page);
  const one = result.solutions.find(solution => solution.puzzle.number === 209); assert.deepEqual(one.puzzle, { page: 8, number: 209, group: 1 }); assert.equal(one.solution.page, answersPage(209));
  assert.equal(new Set(t.calls.headings).size, 20, 'the headings of every page before the answers were read'); assert.ok(t.calls.headings.length <= 20 + 8, 'a few of them twice at most: the probe'); assert.ok(t.calls.statuses.some(status => /^Reading the headings of the puzzle pages \(page \d+\)…$/.test(status)));
});

test('the analysis goes on as it did when the answers page says the numbers are pages, when no run is there, when the headings are not there, and when the book is closed', async () => {
  const pages = page => [[21, 40], [22, 40], [23, 40], [24, 40], [25, 40]], t = numbered({ answerNumbersOf: pages, headingOf: page => ({ from: 1, to: 2 }) });
  assert.equal(await t.run(), undefined, 'numbers 21 to 25 in a book of 60 pages are pages'); assert.equal(t.calls.headings.length, 0, 'nothing else was read');
  assert.equal(await numbered({ answerNumbersOf: () => [[300, 40], [500, 40]] }).run(), undefined, 'no run of four numbers');
  const eighteen = page => Array.from({ length: 18 }, (_, i) => [1 + 18 * (page - 21) + i, 40]);
  const noHeadings = numbered({ answerNumbersOf: eighteen, headingOf: () => null }); assert.equal(await noHeadings.run(), undefined, 'no heading on any puzzle page: the badges are read as before'); assert.ok(noHeadings.calls.headings.length <= 8, 'eight pages were looked at, not all twenty: ' + noHeadings.calls.headings.length);
  const few = numbered({ answerNumbersOf: eighteen, headingOf: page => page < 6 ? { from: 1 + 40 * (page - 3), to: 40 + 40 * (page - 3) } : null }); assert.equal(await few.run(), undefined, 'headings on three pages of twenty');
  assert.equal(await numbered({ answerNumbersOf: eighteen, stale: () => true }).run(), null, 'the book was closed');
  const oneRange = numbered({ answerNumbersOf: page => page === 44 ? [[415, 40], [416, 40], [417, 40], [418, 40]] : [], headingOf: page => ({ from: 1, to: 2 }) }); assert.equal(await oneRange.run(), undefined, 'fewer than three answers pages with a range');
});

test('wired: the analysis asks the headings first, falls back to the badges, and a finished finding says how it was matched', () => {
  assert.ok(reader.includes("async function analyzeNumberedPuzzles(section,total,linesFor,stale){") && reader.includes("if(!stale()){const numbered=await analyzeNumberedPuzzles(section,total,linesFor,stale);if(stale())return null;if(numbered)return numbered;}"));
  assert.ok(reader.includes("kind:'puzzle',numbering:'headings',groups:[matched.size]"), 'the finding of a book matched by its headings');
  assert.ok(reader.includes("kind:classified.kind,numbering:classified.kind==='puzzle'?'badges':classified.kind==='page'?'pages':'none',groups:"), 'and of one matched the old way');
  assert.ok(reader.includes("puzzlePageLines(page),(page,got)=>{puzzleState.status='Reading the headings of the puzzle pages (page '+readerPageLabel(page)+')…';"), 'the headings are read without keeping the lines of every page');
});

test('a page that cannot be read does not end the analysis (the old process goes on), and the answers and the headings must agree on how far the puzzles go (1.9.8 review)', async () => {
  const eighteen = page => Array.from({ length: 18 }, (_, i) => [1 + 18 * (page - 21) + i, 40]), head = page => page >= 3 && page <= 20 ? { from: 1 + 40 * (page - 3), to: 40 * (page - 2) } : null;
  assert.equal(await numbered({ answerNumbersOf: eighteen, headingOf: head, rejecting: [44] }).run(), undefined, 'the answers page looked at could not be read: not decided, the old way');
  assert.equal((await numbered({ answerNumbersOf: eighteen, headingOf: head, rejecting: [30] }).run()).numbering, 'headings', 'another page that cannot be read is one page less, not the end');
  // the headings stop at 400 while the answers go to 720: half the puzzles are not on the pages that have heads
  const half = await numbered({ answerNumbersOf: eighteen, headingOf: page => page >= 3 && page <= 12 ? { from: 1 + 40 * (page - 3), to: 40 * (page - 2) } : null }).run(); assert.equal(half, undefined, 'the headings reach 400, the answers 720');
  const late = await numbered({ answerNumbersOf: eighteen, headingOf: page => page >= 3 && page <= 20 ? { from: 301 + 40 * (page - 3), to: 300 + 40 * (page - 2) } : null }).run(); assert.equal(late, undefined, 'the first head begins at 301: not puzzles numbered from the start');
});

test('the pointers a puzzle page prints put its page right where the numbers could not tell (a first puzzle whose answer is at the top of the next page) (1.9.8 review)', async () => {
  const puzzleNumber = page => 1 + 40 * (page - 3), eighteen = page => Array.from({ length: 18 }, (_, i) => [1 + 18 * (page - 21) + i, 40]), answersPage = number => 21 + Math.floor((number - 1) / 18);
  const head = page => page >= 3 && page <= 20 ? { from: puzzleNumber(page), to: puzzleNumber(page) + 39 } : null;
  const mostly = page => { const counts = new Map(); for (let n = puzzleNumber(page); n < puzzleNumber(page) + 40; n++) counts.set(answersPage(n), (counts.get(answersPage(n)) || 0) + 1); return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]; };
  const pointerOf = page => page >= 3 && page <= 20 ? [page === 9 ? 36 : mostly(page)] : [];   // (the pointers of the others name the page that holds most of the answers, as the numbers do)
  const without = await numbered({ answerNumbersOf: eighteen, headingOf: head }).run(), withPointers = await numbered({ answerNumbersOf: eighteen, headingOf: head, pointerOf }).run();
  const base = without.map[9]; assert.ok(base >= 34 && base <= 36, 'the numbers say one page'); assert.equal(withPointers.map[9], 36, 'the page itself says the next one'); assert.notEqual(withPointers.map[9], base); assert.equal(withPointers.map[10], without.map[10], 'the others as they were');
  const off = await numbered({ answerNumbersOf: eighteen, headingOf: head, pointerOf: page => page >= 3 && page <= 20 ? [mostly(page) + 2] : [] }).run(); assert.deepEqual(off.map, without.map, 'every pointer one page off the numbers: the page numbers were not known; the numbers stand');
});
