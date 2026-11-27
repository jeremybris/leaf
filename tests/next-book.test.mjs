// Run with: node --test
// "The next book of a collection opens by itself" (1.8.69): which book follows (src/renderer/collections.js nextInSeries), when a press counts (src/renderer/next-book.js), and how reader.js, src.js and the page are wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { orderNumber, numbersOf, nextInSeries } from '../src/renderer/collections.js';
import { shouldGoOn, nextBookAction, PRESS_GAP_MS } from '../src/renderer/next-book.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');
const book = (id, title, extra = {}) => ({ id, title, filename: title + '.cbz', ...extra });
const titles = ['Batman 1', 'Batman 2', 'Batman 3', 'Batman 10'], issues = titles.map((title, at) => book('b' + at, title));
const after = (current, books = issues, split) => nextInSeries(current, books, split);
const NONE = { book: null, last: false, name: '' };

test('the number a title is ordered by: the first number once the years are set aside', () => {
  const number = title => orderNumber(book('x', title));
  assert.equal(number('Batman 1'), 1); assert.equal(number('Batman 001'), 1); assert.equal(number('Batman (2016) 003'), 3); assert.equal(number('Saga Vol. 12'), 12); assert.equal(number('01 - Batman'), 1); assert.equal(number('Batman 1.5'), 1.5); assert.equal(number('Batman 1,5'), 1.5);
  assert.equal(number('Batman'), null); assert.equal(number('Batman 2016'), null, 'a year on its own is not a number of the order'); assert.equal(orderNumber({ id: 'f', filename: 'Batman 7.cbz' }), 7, 'the file name when there is no title');
});

test('the next book is the next number of the series, in the order the collection is shown in; the last volume has none and says it is the last', () => {
  assert.equal(after(issues[0]).book.id, 'b1'); assert.equal(after(issues[1]).book.id, 'b2');
  assert.equal(after(issues[2]).book.id, 'b3', '3 is followed by 10, not by 4: numbers, not letters'); assert.equal(after(issues[2]).name, 'Batman');
  assert.deepEqual(after(issues[3]), { book: null, last: true, name: 'Batman' }, 'after the last volume nothing opens, and it is known to be the last');
  const shuffled = [issues[3], issues[1], issues[0], issues[2]]; assert.equal(after(issues[0], shuffled).book.id, 'b1', 'the order of the list does not matter');
});

test('twins are one place, a gap is passed over, a book that is not in the list takes its place by its number; a series of one, a book that stands alone and a series taken apart have no next book', () => {
  const twins = [book('a', 'Batman 1'), book('a2', 'Batman 001', { format: 'EPUB' }), book('b', 'Batman 2'), book('b2', 'Batman 002'), book('c', 'Batman 4')];
  assert.ok(['b', 'b2'].includes(after(twins[0], twins).book.id), 'the twin of the book is not what comes next'); assert.ok(['b', 'b2'].includes(after(twins[1], twins).book.id));
  assert.equal(after(twins[2], twins).book.id, 'c', 'a gap (2, 4) is passed over'); assert.equal(after(twins[3], twins).book.id, 'c');
  assert.equal(after(book('z', 'Batman 3'), issues).book.id, 'b3', 'a book that is not in the list (opened from Explorer) takes its place by its number');
  assert.deepEqual(after(book('s', 'Saga 1'), [book('s', 'Saga 1')]), NONE, 'a series of one is no series');
  assert.deepEqual(after(book('d', 'Dune'), [book('d', 'Dune'), book('e', 'Emma')]), NONE, 'a book that stands alone');
  assert.deepEqual(after(issues[0], issues, new Set(['batman'])), NONE, 'a collection that was taken apart does not go on');
});

test('when the numbers do not say plainly what comes next nothing opens, and it is not called the last book', () => {
  const decimals = [book('a', 'Batman 1.5'), book('b', 'Batman 1.10'), book('c', 'Batman 2')];
  assert.deepEqual(after(decimals[0], decimals), { book: null, last: false, name: 'Batman' }, '1.10 sorts after 1.5 but is less: unclear');
  const plain = [book('a', 'Batman 1'), book('b', 'Batman - Year One'), book('c', 'Batman 2')];
  assert.equal(after(plain[0], plain).book.id, 'c', 'a title without a number does not stand in the way when the numbers are plain');
  assert.equal(after(plain[1], plain).book, null, 'a book without a number has no next book'); assert.equal(after(plain[1], plain).last, false);
});

test('a place is the whole list of numbers of a title (volume and chapter, season and episode, a number that starts the name), so the next book is never a book that was skipped over (found in review)', () => {
  const number = title => numbersOf(book('x', title)); assert.deepEqual(number('Naruto Vol 2 Chapter 10'), [2, 10]); assert.deepEqual(number('Show S02E01'), [2, 1]); assert.deepEqual(number('100 Bullets 3'), [100, 3]); assert.deepEqual(number('Batman (2016) 001'), [1]); assert.deepEqual(number('Batman'), []);
  const walk = (titlesList, from) => { const list = titlesList.map((title, at) => book('n' + at, title)), names = []; let current = list[from]; for (let step = 0; step < titlesList.length + 1; step++) { const found = nextInSeries(current, list); if (!found.book) { names.push(found.last ? '(last)' : '(stops)'); break; } names.push(found.book.title); current = found.book; } return names; };
  assert.deepEqual(walk(['Naruto Vol 1 Chapter 1', 'Naruto Vol 1 Chapter 2', 'Naruto Vol 1 Chapter 10', 'Naruto Vol 2 Chapter 1', 'Naruto Vol 2 Chapter 2'], 0), ['Naruto Vol 1 Chapter 2', 'Naruto Vol 1 Chapter 10', 'Naruto Vol 2 Chapter 1', 'Naruto Vol 2 Chapter 2', '(last)'], 'chapters of volume 1 are not twins of each other; volume 2 is not the end while chapter 2 exists');
  assert.deepEqual(walk(['Show S01E01', 'Show S01E02', 'Show S01E03', 'Show S02E01'], 0), ['Show S01E02', 'Show S01E03', 'Show S02E01', '(last)']);
  assert.deepEqual(walk(['100 Bullets 1', '100 Bullets 2', '100 Bullets 3'], 0), ['100 Bullets 2', '100 Bullets 3', '(last)'], 'a number that starts the title does not make every volume the same place');
  assert.deepEqual(walk(['Spider-Man 2099 001', 'Spider-Man 2099 002', 'Spider-Man 2099 003'], 0), ['Spider-Man 2099 002', 'Spider-Man 2099 003', '(last)']);
  assert.deepEqual(walk(['Batman (2016) 001', 'Batman 002', 'Batman (2016) 003'], 0), ['(stops)'], 'the order shown (001, 003, 002) and the numbers disagree: nothing opens and nothing says it was the last book');
  assert.deepEqual(walk(['SPIDER-MAN 1', 'Spider Man 2', 'spider-man 3'], 0), ['(stops)'], 'the same');
  const name = nextInSeries(book('s1', 'spider-man 3'), [book('s1', 'spider-man 3'), book('s2', 'Spider Man 1')]).name; assert.equal(name, 'Spider Man', 'the series is named as its collection is: by its first book');
  const explicit = [book('a', 'Batman 1', { collection: 'Mine' }), book('b', 'Batman 001', { collection: 'Mine' }), book('c', 'Batman 2', { collection: 'Mine' })];
  assert.equal(nextInSeries(explicit[0], explicit).book.id, 'c', 'in a named collection a title that sorts as the same is the same place too');
});

test('a collection named in the book editor follows the order of its titles', () => {
  const list = [book('a', 'Chapter A', { collection: 'My Story', sortTitle: '01' }), book('b', 'Chapter B', { collection: 'My Story', sortTitle: '02' }), book('c', 'Chapter C', { collection: 'My Story', sortTitle: '03' })];
  assert.equal(after(list[0], list).book.id, 'b'); assert.equal(after(list[1], list).book.id, 'c'); assert.deepEqual(after(list[2], list), { book: null, last: true, name: 'My Story' });
});

test('a press counts only when the book is at its end, nothing else is going on, and it is a deliberate one (not a held key, a double click or the press that has just come to the last page)', () => {
  const ok = { atEnd: true, sincePress: 2000 };
  assert.equal(shouldGoOn(ok), true); assert.equal(PRESS_GAP_MS, 350);
  assert.equal(shouldGoOn({ ...ok, sincePress: 30 }), false, 'a held key repeats every few milliseconds'); assert.equal(shouldGoOn({ ...ok, sincePress: 349 }), false); assert.equal(shouldGoOn({ ...ok, sincePress: 350 }), true);
  assert.equal(shouldGoOn({ ...ok, atEnd: false }), false); assert.equal(shouldGoOn({ ...ok, reading: true }), false, 'read aloud stops at the end'); assert.equal(shouldGoOn({ ...ok, hopping: true }), false); assert.equal(shouldGoOn({ ...ok, coolingDown: true }), false);
  const found = { book: issues[1], last: false, name: 'Batman' };
  assert.equal(nextBookAction(found), 'open'); assert.equal(nextBookAction(found, { markup: true }), 'markup', 'pen markings or turned pages are not dropped without a word');
  assert.equal(nextBookAction({ book: null, last: true, name: 'Batman' }), 'last'); assert.equal(nextBookAction({ book: null, last: true, name: 'Batman' }, { toldLast: true }), 'nothing', 'said once for a book');
  assert.equal(nextBookAction(NONE), 'nothing'); assert.equal(nextBookAction(null), 'nothing');
});

test('wired: every forward turn asks first (the text books through navigatePage, the PDF and the comic where the turn is swallowed, the footer arrow of a text book through navigatePage), the next book opens through openReader from its first page when it was read, the arrow is made to work, the setting is in Settings', () => {
  assert.ok(reader.includes("import { toast, nextBookToRead, gpuPreferred, autoColorizePreferred } from './src.js';") && reader.includes("import { shouldGoOn, nextBookAction } from './next-book.js';"));
  assert.ok(reader.includes("function navigatePage(direction){if(!currentBook||audioPlayer)return;if(direction>0&&(currentBook.format==='EPUB'||currentBook.format==='KEPUB'||foliateReader)&&hopAtEnd())return;"), 'the text books');
  assert.ok(reader.includes('function advancePdf(direction,generation=readerGeneration){if(!pdfDoc)return;if(direction>0&&!pdfContinuous&&hopAtEnd())return;') && reader.includes('function advanceComic(direction){\n  if(direction>0&&hopAtEnd())return;'), 'PDF (not the scrolling ones) and comics');
  assert.equal((reader.match(/\$\('reader-next'\)\.onclick=\(\)=>navigatePage\(1\);/g) || []).length, 2, 'the arrow of the EPUB and of the foliate books');
  assert.ok(reader.includes('await openReader(next,{fromStart:bookIsRead(next)});') && reader.includes('if(options.fromStart)book=fromTheStart(book);currentBook=book;') && reader.includes("book=options.fromStart?fromTheStart(opened):opened;currentBook=book;window.dispatchEvent(new CustomEvent('leaf-opened',{detail:opened}));"), 'a book that was read starts again from its first page, also after the library has answered the opening (which would give its last page back)');
  assert.ok(reader.includes("if(!pdfDoc||pdfContinuous||$('viewer').classList.contains('is-turning'))return false;") && reader.includes("if(!comicPages.length||$('viewer').classList.contains('is-turning'))return false;") && reader.includes("function cleanReader(){$('viewer').classList.remove('is-turning');"), 'a page that is still being drawn is not the last page on screen (found in review)');
  assert.ok(reader.includes('sincePress=turnRepeats?0:now-lastForwardAt') && reader.includes("window.addEventListener('keydown',event=>{turnRepeats=event.repeat===true;},true);window.addEventListener('click',event=>{turnRepeats=event.detail>1;},true);"), 'the first repeat of a held key and a slow double click are told by the events (found in review)');
  assert.ok(reader.includes('closePrintDialog(true);hopping=false;readClock.settle();') && reader.includes('finally{hopping=false;hopCooldownUntil=Date.now()+900;syncNextBookButton();}') && reader.includes('queueMicrotask(syncNextBookButton);') && reader.includes('showControls();syncNextBookButton();}') && reader.includes('if(bookFailed&&currentBook?.id===next.id&&previous){toast('), 'the footer arrow follows the page, a book that cannot be opened brings the finished one back, closing during the load lets go (found in review)');
  assert.ok(reader.includes('export async function openReader(book,options={}){') && reader.includes("cleanReader();$('reader-prev').disabled=false;$('reader-next').disabled=false;reportReading(book.id);"), 'a grey arrow of the book before does not stay grey');
  assert.ok(reader.includes('if(rotatingBook||hopping||!window.leaf?.setFullscreen)return;'), 'the window stays as it is');
  assert.ok(reader.includes("finishLoadWatch('loaded');bookLoaded=true;reportRotatable();syncNextBookButton();") && reader.includes('wireNextBookButton();'), 'the footer arrow of a PDF or comic that is grey at the last page works again');
  assert.ok(reader.includes('if(voiceOn||!bookEndHere())return;') && reader.includes('reading:voiceOn'), 'read aloud still stops at the end of the book');
  assert.ok(src.includes("export function nextBookToRead(book){return nextBookEnabled()?nextInSeries(book,state.books,state.splitCollections):{book:null,last:false,name:''};}") && src.includes("localStorage.getItem(NEXT_BOOK_KEY)!=='0'"), 'on unless it was turned off');
  assert.ok(src.includes("$('open-next-book').checked=nextBookEnabled();") && src.includes("$('open-next-book').onchange=event=>setNextBookEnabled(event.target.checked);"));
  assert.ok(html.includes('<input type="checkbox" id="open-next-book"><span>Open the Next Book of a Collection</span><button type="button" class="settings-help" data-help="help-open-next-book"') && html.indexOf('id="start-on-login"') < html.indexOf('id="open-next-book"') && html.indexOf('id="open-next-book"') < html.indexOf('id="settings-model"'), 'in Settings > Application under Start Leaf on Startup');
  assert.ok(readme.includes('The next book of a collection opens by itself (1.8.69).'));
});
