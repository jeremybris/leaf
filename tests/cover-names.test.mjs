// Run with: node --test
// Rename books based on covers (1.9.78): cover-names.js, which turns the recognizer's lines of a front cover into a title (the largest letters, put right by the
// file's name), an author (a line of names, not words of English) and a description (the rest), and leaves alone what it cannot read with confidence; and the
// wiring in the page, the main process and the Settings tab.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { coverName, coverLines, wordsToCheck, nameOf, titleCase, sentenceCase, nameWords, nearlySame, plain, largerUnread, LITTLE_WORDS, COVER_WORDS, PUBLISHERS, MIN_TITLE_SHARE } from '../src/renderer/cover-names.js';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
// a line of the recognizer: words of `height` pixels at `top`, each with a confidence
const line = (text, { height = 40, top = 100, left = 100, confidence = 95 } = {}) => { let at = left; return { words: text.split(/\s+/).filter(Boolean).map(word => { const box = { x0: at, y0: top, x1: at + word.length * height * 0.6, y1: top + height }; at = box.x1 + height * 0.3; return { text: word, confidence, box }; }) }; };
const english = new Set(['first', 'issue', 'item', 'here', 'hungry', 'amazing', 'colossal', 'giant', 'poster', 'inside', 'with', 'original', 'colour', 'illustrations', 'king', 'thriller', 'lost', 'ark', 'raiders', 'official', 'adaptation', 'hit', 'film', 'puzzles', 'over', 'mind', 'benders', 'brainteasers', 'hobbit', 'back', 'again', 'there', 'tale', 'tales', 'city', 'two', 'cities', 'simpson', 'bart', 'direct', 'edition']);
const known = word => english.has(word);

test('the words: plain, the words of a file name without its extension and notes, and what is nearly the same word', () => {
  assert.equal(plain('Winnie-the-Pooh’s'), 'winniethepoohs'); assert.equal(plain('Café'), 'cafe');
  assert.deepEqual(nameWords('Indiana Jones - The Raiders of the Lost Ark 01 (of 3) (1981).cbr'), ['indiana', 'jones', 'the', 'raiders', 'of', 'the', 'lost', 'ark', '01']);
  assert.deepEqual(nameWords('87 - Winnie-the-Pooh - A.A. Milne.epub'), ['87', 'winnie', 'the', 'pooh', 'a', 'a', 'milne']);
  assert.ok(nearlySame('innie', 'winnie') && nearlySame('simpsons', 'simpson') && nearlySame('colossal', 'colosal') && nearlySame('hobbit', 'hobbit'));
  assert.ok(!nearlySame('ark', 'art'), 'short words must be the same: one letter is another word'); assert.ok(!nearlySame('raiders', 'readers'), 'two letters apart in a word of seven');
  assert.ok(LITTLE_WORDS.has('the') && COVER_WORDS.has('edition') && PUBLISHERS.has('marvel')); assert.equal(MIN_TITLE_SHARE, 0.04);
});

test('the lines made ready: doubtful words and lone letters left out, the height of the letters, the place, capitals noted; the words to ask the dictionary about', () => {
  const lines = coverLines([line('SIMPSONS', { height: 261, top: 120 }), { words: [{ text: 'A', confidence: 39, box: { x0: 0, y0: 1010, x1: 200, y1: 1294 } }] }, line('x y', { height: 50, top: 500, confidence: 90 }), line('FREE COMIC BOOK DAY', { height: 42, top: 386 })]);
  assert.deepEqual(lines.map(item => [item.text, item.height, item.caps]), [['SIMPSONS', 261, true], ['FREE COMIC BOOK DAY', 42, true]], 'the giant letter of a picture and the two-letter line are gone; in order of the page');
  assert.deepEqual(wordsToCheck([line('With the Original Mind-benders 1993')]), ['original', 'mind', 'benders'], 'plain, without the little words and numbers; a hyphenated word in its parts');
});

test('the title is the largest text, in title case; a second line of nearly the same size joins it; the little words stay small', () => {
  const lines = [line('BONGO', { height: 40, top: 20 }), line('BART SIMPSON', { height: 246, top: 169 }), line('THRILLER DILLER', { height: 75, top: 444 }), line('DIRECT EDITION', { height: 17, top: 1681 })];
  const name = coverName(lines, { height: 1900, fileName: 'comic (2).cbr', folder: 'Downloads', known });
  assert.equal(name.title, 'Bart Simpson'); assert.equal(name.author, '', 'a subtitle in capitals is not a name: thriller is a word covers use'); assert.equal(name.description, 'Thriller diller · Direct edition');
  assert.deepEqual(name.found, { title: true, author: false, description: true });
  const two = coverName([line('THE LORD', { height: 150, top: 100 }), line('OF THE RINGS', { height: 140, top: 270 }), line('a novel', { height: 30, top: 900 })], { height: 1900, fileName: 'book.pdf', known: word => ['lord', 'rings', 'novel'].includes(word) });
  assert.equal(two.title, 'The Lord of the Rings', 'two lines, the little words lower-case');
  assert.equal(titleCase('A TALE OF TWO CITIES'), 'A Tale of Two Cities'); assert.equal(titleCase('Mixed Case Stays'), 'Mixed Case Stays');
});

test('the file name puts the title right and tells when the title is already there: a word read one letter wrong takes the file\'s spelling, and a title the file holds already is no rename', () => {
  const pooh = [line('innie', { height: 138, top: 469, confidence: 91 }), line('_the-', { height: 159, top: 683, confidence: 50 }), line('Pooh', { height: 159, top: 918, confidence: 96 }), line('A.A. Milne', { height: 75, top: 1549 }), line('with the original colour', { height: 34, top: 1654 })];
  const named = coverName(pooh, { height: 1900, fileName: '87 - Winnie-the-Pooh - A.A. Milne.epub', folder: 'Classics', known });
  assert.equal(named.title, '', 'the file already names the book'); assert.match(named.why, /file name already holds the title/);
  assert.equal(named.author, 'A.A. Milne'); assert.equal(named.description, 'with the original colour');
  const folderOnly = coverName(pooh, { height: 1900, fileName: 'scan0042.epub', folder: 'Winnie the Pooh', known });
  assert.equal(folderOnly.title, 'Winnie the Pooh', 'the folder\'s words put "innie" right and bear the title out');
  const simpsons = coverName([line('SIMPSONS', { height: 261, top: 120, confidence: 91 }), line('OMICS', { height: 58, top: 370, confidence: 85 })], { height: 1900, fileName: 'Simpsons Comics 001 (1993) (baconscans).cbr', known });
  assert.equal(simpsons.title, '', 'SIMPSONS is in "Simpsons Comics 001"');
});

test('nothing is guessed: no title from text that was not read with confidence, from letters that are no words, from small print or from a publisher', () => {
  assert.match(coverName([line('Cea', { height: 139, top: 932, confidence: 63 }), line('PLA', { height: 114, top: 695, confidence: 70 }), line('FREE COMIC BOOK DAY', { height: 42, top: 386 })], { height: 1900, fileName: '2015 Sisters.cbz', known }).why, /not read with confidence|not made of words|no text large enough/);
  assert.equal(coverName([line('FREE', { height: 80, top: 245, confidence: 61 })], { height: 1900, fileName: 'x.cbz', known: word => word === 'free' }).title, '', 'a cover word read at 61: no');
  const marvel = coverName([line('MARVEL', { height: 48, top: 51, confidence: 96 }), line('PAK', { height: 24, top: 1697 }), line('LAMING', { height: 26, top: 1732 })], { height: 1900, fileName: 'Age of Rebellion - Grand Moff Tarkin.zip', known: word => word === 'marvel' });
  assert.equal(marvel.title, ''); assert.match(marvel.why, /no text large enough/); assert.equal(marvel.author, '', 'single names in the credits are not an author');
  assert.equal(coverName([], { height: 1900, fileName: 'x.pdf', known }).why, 'no text was read');
});

test('the author: two or three capitalized words, one at least not English, no numbers, no cover words, no publishers; "by" counts for it; capitals are brought down', () => {
  assert.deepEqual(nameOf(line('A.A. Milne'), known), { text: 'A.A. Milne', by: false });
  assert.deepEqual(nameOf(line('by Stephen King'), known), { text: 'Stephen King', by: true });
  assert.deepEqual(nameOf(line('JOE CAMERON'), known), { text: 'Joe Cameron', by: false });
  assert.equal(nameOf(line('Thriller Diller'), known), null, 'a cover word'); assert.equal(nameOf(line('Marvel Comics'), known), null, 'a publisher');
  assert.equal(nameOf(line('JF KE'), known), null, 'letters without vowels are a picture read as letters'); assert.equal(nameOf(line('Lost Ark'), known), null, 'two words of English');
  assert.equal(nameOf(line('Grand Moff Tarkin Returns'), known), null, 'four words'); assert.equal(nameOf(line('A. B.'), known), null, 'initials alone'); assert.equal(nameOf(line('Chapter 2'), known), null);
  const named = coverName([line('IQ PUZZLES', { height: 243, top: 40 }), line('Over 500 Mind-benders & Brainteasers', { height: 60, top: 1300 }), line('Joe Cameron', { height: 47, top: 1606, confidence: 96 })], { height: 1900, fileName: 'IQ_Puzzles.pdf', known });
  assert.equal(named.author, 'Joe Cameron'); assert.equal(named.title, '', 'IQ Puzzles is in the file name'); assert.match(named.description, /Over 500 Mind-benders & Brainteasers/);
  const byLine = coverName([line('THE HOBBIT', { height: 200, top: 100 }), line('Rare Words', { height: 60, top: 600 }), line('by J.R.R. Tolkien', { height: 50, top: 700 })], { height: 1900, fileName: 'scan.pdf', known: word => ['hobbit', 'rare', 'words'].includes(word) });
  assert.equal(byLine.author, 'J.R.R. Tolkien', 'the line with "by" wins over a bigger line that could be a name'); assert.equal(byLine.title, 'The Hobbit');
});

test('the description: the rest of what reads as words, in the order of the page, capitals brought down to sentences; credits and letters that are no words left out', () => {
  const lines = [line('FIRST ISSUE COLLECTOR’S ITEM!', { height: 29, top: 20 }), line('SIMPSONS', { height: 261, top: 120 }), line('HE’S HERE... AND HE’S HUNGRY!', { height: 29, top: 465 }), line('THE MA)', { height: 37, top: 1733 }), line('of the', { height: 45, top: 367 }), line('GIANT SIMPSONS POSTER INSIDE!', { height: 36, top: 1711 })];
  const named = coverName(lines, { height: 1900, fileName: 'x.cbr', known });
  assert.equal(named.description, 'First issue collector’s item! He’s here... And he’s hungry! Giant simpsons poster inside!');
  assert.equal(sentenceCase('THE OFFICIAL ADAPTATION! LOST ARK.'), 'The official adaptation! Lost ark.'); assert.equal(sentenceCase('Mixed case'), 'Mixed case');
});

test('wired: first-page.js reads a cover as lines; the dictionary answers for many words at once; the author and description from a cover are not "typed"', () => {
  const firstPage = read('src/renderer/first-page.js'), main = read('src/main/main.cjs'), lookup = read('src/main/dictionary/lookup.cjs');
  assert.ok(firstPage.includes('export async function readFirstPageLines(book, options = {}) {') && firstPage.includes("const read = await recognizeCanvas(source, { mode: 'sparse', raw: true, ...options });") && firstPage.includes('export function linesFromTextItems(items, viewport) {'), 'the recognizer\'s lines, every word with its confidence; a PDF\'s own text as lines');
  assert.ok(firstPage.includes("async function linesOfCanvas(canvas, { passes = [{ scale: 1 }, { scale: 0.5 }], ...options } = {}) {") && firstPage.includes("box: scale === 1 ? word.box : { x0: word.box.x0 / scale, y0: word.box.y0 / scale, x1: word.box.x1 / scale, y1: word.box.y1 / scale }"), 'read as it is and at half size (large letters read better small), the boxes put back in one scale');
  assert.ok(firstPage.includes("if (countWords(text) >= 3) return { lines: linesFromTextItems(content.items, base), width: base.width, height: base.height, source: 'layer' };"));
  assert.ok(lookup.includes('function known(text) {') && lookup.includes('return { lookup, known, status,'));
  assert.ok(main.includes("web.post('/api/dictionary/known', (req, res) => { if (!localRequest(req)) return res.status(403)") && main.includes("known[word] = dictionary.known(word)"));
  assert.ok(main.includes("if (!(body.fromCover === true && (k === 'author' || k === 'description'))) b[k + 'Edited'] = true;"), 'a catalogue match may still better what the cover gave');
});

test('wired: the button is in the menu of the three dots of each library tab (1.9.85, moved to the dots of each tab in 1.9.88), the Metadata tab shows everything again; the progress card; the pop-up with its two columns, arrows, ticks and Rename books', () => {
  const html = read('src/renderer/index.html'), src = read('src/renderer/src.js'), css = read('src/renderer/style.css'), readme = read('README.md');
  const panel = html.slice(html.indexOf('id="settings-panel-metadata"'), html.indexOf('id="settings-panel-convert"'));
  assert.ok(!panel.includes('rename-covers') && !panel.includes('id="metadata-rest" hidden'), 'the Metadata tab holds no rename block and hides nothing');
  assert.ok(panel.includes('id="metadata-rest"><div class="settings-row settings-tray-toggle"><label class="share-toggle"><input type="checkbox" id="metadata-covers">') && panel.includes('id="open-metadata-log">Open match log</button></div></div>'), 'everything that was in the tab is shown');
  assert.ok(src.includes("$('metadata-tools').hidden=settingsTab!=='metadata'||!isLocalApp;") && !src.includes('revealMetadataTools'), 'Search for Metadata and Delete all Metadata are not held back');
  assert.ok(html.includes('<div class="backdrop" id="library-menu-backdrop" role="dialog" aria-modal="true" aria-labelledby="library-menu-title"><section class="dialog library-menu-dialog"><button class="close" id="library-menu-close" title="Close">×</button><div class="eyebrow">LIBRARY</div><h2 id="library-menu-title">Library</h2>') && html.includes('<button type="button" class="library-menu-item" id="library-menu-tab"><b>Rename this library</b>') && html.includes('<button type="button" class="library-menu-item" id="library-menu-rename"><b>Rename books based on covers</b><small id="library-menu-rename-note">') && !html.includes('id="library-menu" ') && !html.includes('id="library-menu-tab" role="menuitem"') && !html.includes('library-menu-btn') && !html.includes('side-dots'), 'a pop-up (1.9.89, was a drop-down menu) with two choices; no button on the LIBRARIES heading any more');
  assert.ok(src.includes("edit.appendChild(makeDotsIcon());edit.title='Options for '+root.name+' library';") && src.includes('edit.onclick=event=>{event.stopPropagation();openLibraryMenu(root,edit);};') && src.includes("edit.setAttribute('aria-haspopup','dialog');") && !src.includes('toggleLibraryMenu') && !src.includes("edit.textContent='") , 'the pencil of a library tab is three vertical dots that open the menu');
  assert.ok(html.includes('<div class="rename-covers-run" id="rename-covers-run" hidden><p id="rename-covers-status" role="status"></p><div class="settings-model-progress" id="rename-covers-progress" hidden><i id="rename-covers-bar"></i></div><button type="button" class="btn small secondary" id="rename-covers-cancel">Cancel</button></div>'), 'the progress and Cancel in a card while the covers are read');
  assert.ok(src.includes("$('library-menu-rename').onclick=()=>{const root=libraryMenuRoot;closeLibraryMenu();if(root)startCoverRename(root);};") && src.includes("$('library-menu-tab').onclick=()=>{const root=libraryMenuRoot;closeLibraryMenu();if(root)openLibraryRootSettings(root);};"), 'the items rename the tab and start the reading of that library');
  assert.ok(src.includes('const COVER_READ_LIMIT_MS=90000,COVER_SLOW_MS=15000;') && src.includes('function readCoverWithin(book,stopped)') && src.includes("results.push(await readCoverWithin(book,coverRename.stopSignal))") && src.includes("coverRenameLog('COVER RENAME  started: '") && src.includes("'COVER RENAME  still reading: '") && src.includes("request('/api/reader-log',{method:'POST',body:JSON.stringify({line})})"), 'a cover that is not read in 90 seconds is skipped, and the reader log says which book it was');  const dialog = html.slice(html.indexOf('id="rename-covers-backdrop"'), html.indexOf('id="message-backdrop"'));
  assert.ok(dialog.includes('<span class="rename-covers-col">Current title</span><span class="rename-covers-arrow" aria-hidden="true">→</span><span class="rename-covers-col">Name on the cover</span>') && dialog.includes('<div class="rename-covers-list" id="rename-covers-list" role="list"></div>') && dialog.includes('<button class="btn" id="rename-covers-apply" type="button">Rename books</button>') && dialog.includes('id="rename-covers-all" checked>'));
  assert.ok(src.includes("const box=document.createElement('input');box.type='checkbox';box.checked=true;") && src.includes("arrow.textContent='→';"), 'every row ticked to begin with, an arrow between the names');
  assert.ok(src.includes("showCoverRenameList(results.filter(item=>item.title&&item.title!==(item.book.title||'')));"), 'only the books their covers name differently');
  assert.ok(src.includes("if(item.author&&!(item.book.author||'').trim())fill.author=item.author;if(item.description&&!(item.book.description||'').trim())fill.description=item.description;") && src.includes("body:JSON.stringify({...fill,fromCover:true})"), 'the author and description fill the blanks before the list shows');
  assert.ok(src.includes("const updated=await request('/api/book/'+item.book.id,{method:'PUT',body:JSON.stringify({title:item.title})});"), 'Rename books renames the ticked ones');
  assert.ok(src.includes("const coverRenameable=book=>!book.remote&&!book.audio&&EXAMINABLE_FORMATS.has(String(book.format||'').toUpperCase());"), 'this computer\'s books, of the kinds whose first page can be read');
  assert.ok(src.includes("renderCoverRenameProgress(done,books.length,book.title||book.filename||'');") && css.includes('.rename-covers-row{display:grid;grid-template-columns:28px 1fr 28px 1fr;'));
  assert.match(readme, /Rename books based on covers \(1\.9\.78\)/);
});

test('the pop-up of a library tab (1.9.89): in the middle of the window, named after the library, closed by ×, Esc or a click outside, the focus kept inside it and given back to the dots', () => {
  const html = read('src/renderer/index.html'), src = read('src/renderer/src.js'), css = read('src/renderer/style.css'), readme = read('README.md');
  const sidebar = html.slice(0, html.indexOf('id="rename-covers-run"'));
  assert.ok(!sidebar.includes('library-menu'), 'nothing of it is left in the sidebar (a drop-down beside the dots was there)');
  assert.ok(css.includes('.library-menu-dialog{width:min(440px,100%)}') && !css.includes('.library-menu{position:fixed'), 'a dialog of its own size, no fixed menu');
  assert.ok(src.includes("function openLibraryMenu(root,anchor){closeLibraryMenu();libraryMenuRoot=root;libraryMenuAnchor=anchor;$('library-menu-title').textContent=root.name;") && src.includes("$('library-menu-backdrop').classList.add('open');$('library-menu-tab').focus();}"), 'the library\'s name on top; the first choice has the focus');
  assert.ok(src.includes("$('library-menu-close').onclick=()=>closeLibraryMenu(true);") && src.includes("if(event.target===$('library-menu-backdrop'))closeLibraryMenu(true);") && src.includes("if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeLibraryMenu(true);}"), '×, a click outside and Esc close it and give the focus back');
  assert.ok(src.includes("const items=[$('library-menu-tab'),$('library-menu-rename'),$('library-menu-close')]"), 'Tab goes round its three buttons');
  assert.ok(src.includes("if($('library-menu-backdrop')?.classList.contains('open')&&libraryMenuRoot?.path===root.path){edit.setAttribute('aria-expanded','true');libraryMenuAnchor=edit;}"), 'a tab drawn again while its pop-up is open takes the place of the old button');
  assert.match(readme, /Library tab pop-up \(1\.9\.89\)/);
});

test('Rename books based on covers reads only the books of the library whose dots were pressed (1.9.89)', () => {
  const src = read('src/renderer/src.js'), html = read('src/renderer/index.html'), readme = read('README.md');
  assert.ok(src.includes('async function startCoverRename(root){') && src.includes("const books=booksOfLibraryTab(state.books,root).filter(coverRenameable);") && !src.includes('const books=state.books.filter(coverRenameable);'), 'the books of that tab, not every book of this computer');
  assert.ok(src.includes("toast('There are no books in '+root.name+' whose covers can be read.')") && src.includes("coverRename.library=root.name;"), 'named after the library');
  assert.ok(src.includes("if(coverRename.running){toast('The covers of '+coverRename.library+' are still being read."), 'a second library waits for the first, and says so');
  assert.ok(src.includes("'Reading the covers'+(coverRename.library?' of '+coverRename.library:'')") && src.includes("$('rename-covers-note').textContent='The books of '+coverRename.library+") && src.includes("coverRenameLog('COVER RENAME  started: '+books.length+' books in \"'+root.name+'\"');"), 'the progress, the list and the reader log name the library');
  assert.ok(html.includes('Reads the front cover of every book in this library') && !html.includes('every book on this computer and offers'));
  assert.match(readme, /Rename books based on covers reads one library \(1\.9\.89\)/);
});

test('read twice (as it is and smaller), a line is kept once; and larger letters that could not be read mean the largest readable text is not the title', () => {
  const twice = [line('FREE COMIC BOOK DAY', { height: 42, top: 386, confidence: 90 }), line('FREE COMIC BOOK DAY', { height: 44, top: 384, confidence: 80 }), line('SIMPSONS', { height: 261, top: 120 })];
  assert.deepEqual(coverLines(twice).map(item => [item.text, item.confidence]), [['SIMPSONS', 95], ['FREE COMIC BOOK DAY', 90]]);
  const bart = [{ words: [{ text: 'Lg', confidence: 41, box: { x0: 100, y0: 169, x1: 300, y1: 415 } }] }, { words: [{ text: 'SIMP', confidence: 2, box: { x0: 320, y0: 174, x1: 700, y1: 402 } }] }, line('THRILLER DILLER', { height: 76, top: 444 }), line('DIRECT EDITION', { height: 17, top: 1681 })];
  const named = coverName(bart, { height: 1900, fileName: 'comic (2).cbr', known });
  assert.equal(named.title, ''); assert.match(named.why, /larger letters on the cover could not be read/);
  assert.ok(largerUnread(bart, 76) && !largerUnread(bart, 200), 'SIMP, four letters at 228 pixels, against a title of 76; nothing against one of 200');
});

test('1.9.88: the first page of a PDF is painted for its cover as for printing, the slices separated by a message, so a minimized or covered window does not stop the reading of the covers', () => {
  const page = read('src/renderer/first-page.js');
  assert.ok(page.includes("const painting = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)', intent: 'print' }); painting.onContinue = continueSoon; await painting.promise;"));
  assert.equal((page.match(/await paintFirstPage\(page, context, viewport\);/g) || []).length, 2, 'both readings of a first page (the cover decision and the names) paint it so');
  assert.ok(!/await page\.render\(\{ canvasContext/.test(page), 'no plain screen painting left in this file');
});