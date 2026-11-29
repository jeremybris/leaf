// Run with: node --test
// A book is READ (the check mark on its cover): marked by hand ("Mark Book as Read" in the ⋮ menu), or by itself when it is CLOSED within its last ten pages (1.9.17: coming to the last page marks nothing); it stays marked until it is marked unread.
// The rules live in two copies that must agree: src/main/read-state.cjs (writes the reading position) and src/renderer/read-state.js (what the page shows); here they are held to one table.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { readStatus as pageStatus, isRead as pageIsRead, progressShare, FINISHED_AT as pageFinishedAt } from '../src/renderer/read-state.js';
import { sortBooks } from '../src/renderer/book-sort.js';

const require = createRequire(import.meta.url);
const main = require('../src/main/read-state.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const mainSource = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js');

const TABLE = [
  [undefined, 'Unread'], [null, 'Unread'], [{}, 'Unread'], [{ value: 0 }, 'Unread'], [{ value: 0.3 }, 'Reading'], [{ value: 0.97 }, 'Reading'], [{ value: 0.98 }, 'Finished'], [{ value: 0.999 }, 'Finished'], [{ value: 1 }, 'Finished'],
  [{ value: '0.99' }, 'Finished'], [{ value: 'half' }, 'Unread'], [{ value: NaN }, 'Unread'], [{ value: -2 }, 'Unread'],
  [{ value: 0, read: true }, 'Finished'], [{ value: 0.3, read: true }, 'Finished'], [{ value: 0.999, read: false }, 'Unread'], [{ value: 0.97, read: false }, 'Reading'], [{ value: 0, read: false }, 'Unread'], [{ value: 0.5, read: false, atEnd: true }, 'Unread'], [{ value: 0.999, read: false, atEnd: true }, 'Unread'], [{ value: 0.99, read: false, atEnd: false }, 'Reading'], [{ value: 0.5, read: false }, 'Reading'], [{ value: 0.1, read: true, atEnd: false }, 'Finished'],
  [{ value: 0.4, atEnd: false }, 'Reading'], [{ value: 0, atEnd: false }, 'Unread'], [{ value: 0.99, atEnd: false }, 'Reading'], [{ value: 0.999, atEnd: true }, 'Reading'], [{ value: 0.5, atEnd: true }, 'Reading'], [{ value: 0, atEnd: true }, 'Unread'],
  [{ value: 0.5, read: 'yes' }, 'Reading'], [{ value: 0.99, read: 1 }, 'Finished'], [{ value: 0.5, atEnd: 'true' }, 'Reading'],
];
test('one table for the two copies: the status of a reading position is the same in the app and on the page', () => {
  for (const [progress, expected] of TABLE) {
    assert.equal(main.readStatus(progress), expected, 'app: ' + JSON.stringify(progress)); assert.equal(pageStatus(progress), expected, 'page: ' + JSON.stringify(progress));
    assert.equal(main.isRead(progress), expected === 'Finished'); assert.equal(pageIsRead({ progress }), expected === 'Finished');
  }
  assert.equal(main.FINISHED_AT, 0.98); assert.equal(pageFinishedAt, 0.98); assert.equal(pageIsRead(undefined), false); assert.equal(pageIsRead({}), false);
});

const merge = (before, body, now = 1000) => main.mergeProgress(before, body, now);

test('an ordinary position is merged into the old one, with the time of the write; nothing about being read is added to it', () => {
  assert.deepEqual(merge({ value: 0.1, page: 5, locator: 'old' }, { value: 0.5, page: 9 }, 4242), { value: 0.5, page: 9, locator: 'old', updatedAt: 4242 });
  assert.deepEqual(merge(undefined, { value: 0.2, page: 3 }), { value: 0.2, page: 3, updatedAt: 1000 }); assert.deepEqual(merge(null, { value: 0.2 }), { value: 0.2, updatedAt: 1000 });
  assert.deepEqual(merge([1, 2], { value: 0.2 }), { value: 0.2, updatedAt: 1000 }, 'a position that is not an object is no position');
  assert.deepEqual(merge({ value: 0.3 }, { value: 0.4, atEnd: false }), { value: 0.4, atEnd: false, updatedAt: 1000 }); assert.equal(merge({ value: 0.3 }, { value: 0.4, atEnd: false }).read, undefined);
  assert.deepEqual(merge({ value: 0.3 }, null), { value: 0.3, updatedAt: 1000 }); assert.deepEqual(merge({ value: 0.3 }, 'x'), { value: 0.3, updatedAt: 1000 });
});

const closing = (before, body, now = 1000) => merge(before, { ...body, closing: true, nearEnd: true }, now);

test('coming to the last page marks nothing, and neither does any position in the last ten pages while the book is open; closing the book there does, and the mark stays', () => {
  let p = merge({ value: 0.6, page: 59, atEnd: false }, { value: 0.999, page: 100, atEnd: true }); assert.equal(p.read, undefined, 'the last page was reached: not read yet'); assert.equal(main.readStatus(p), 'Reading'); assert.equal(pageStatus(p), 'Reading');
  p = merge(p, { value: 0.95, page: 95, atEnd: false, nearEnd: true }); assert.equal(p.read, undefined, 'a position in the last ten pages while the book is open (nearEnd said, not closing)'); assert.equal('nearEnd' in p, false, 'it is not kept');
  p = merge(p, { value: 0.95, page: 95, atEnd: false, closing: true }); assert.equal(p.read, undefined, 'closing, but not near the end');
  p = closing(p, { value: 0.95, page: 95, atEnd: false }); assert.equal(p.read, true, 'closed within the last ten pages'); assert.equal(main.readStatus(p), 'Finished'); assert.equal(pageStatus(p), 'Finished'); assert.equal('closing' in p, false); assert.equal('nearEnd' in p, false, 'said once, not kept');
  p = merge(p, { value: 0.2, page: 20, atEnd: false }); assert.equal(p.read, true, 'back at page 20: still read'); assert.equal(main.readStatus(p), 'Finished');
  p = merge(p, { read: false }); assert.equal(p.read, false); assert.equal(main.readStatus(p), 'Reading', 'marked unread in the middle of the book: being read'); assert.equal(p.value, 0.2, 'the page is not touched');
  p = merge(p, { value: 0.999, page: 100, atEnd: true }); assert.equal(p.read, false, 'read to the last page again: not marked until the book is closed there');
  p = closing(p, { value: 0.999, page: 100, atEnd: true }); assert.equal(p.read, true, 'closed at the end: marked again');
});

test('only a position written as the book is closed, saying it is near the end, marks a book; each word alone, a word that is not true, and a closing without a position do nothing', () => {
  for (const body of [{ value: 0.99, closing: true }, { value: 0.99, nearEnd: true }, { value: 0.99, closing: false, nearEnd: true }, { value: 0.99, closing: 'yes', nearEnd: 'yes' }, { value: 0.99, closing: 1, nearEnd: 1 }, { value: 0.99, closing: true, nearEnd: false }]) {
    const p = merge({ value: 0.5, atEnd: false }, { atEnd: false, ...body }); assert.equal(p.read, undefined, JSON.stringify(body)); assert.equal('closing' in p || 'nearEnd' in p, false, 'nothing of them is kept: ' + JSON.stringify(body));
  }
  assert.equal(merge({ value: 0.5, atEnd: false }, { closing: true, nearEnd: true }).read, undefined, 'a position is what is closed: without a value nothing is marked');
  assert.equal(merge({ value: 0.5, atEnd: false }, { closing: true, nearEnd: true, read: false, value: 0.99 }).read, false, 'a mark made by hand (read: false) is what it says');
  assert.equal(closing({ value: 0.5, atEnd: false, read: false }, { value: 0.95, page: 95, atEnd: false }).read, true, 'a book marked unread and closed within its last ten pages is marked again');
  assert.equal(closing({ value: 0.5, atEnd: false, read: true }, { value: 0.95, atEnd: false }).read, true); assert.equal(closing(undefined, { value: 0.95, atEnd: false }).read, true, 'a book with no position yet');
  assert.equal(closing({ value: 0.3 }, { value: 0.31, atEnd: false }).updatedAt, 1000);
});

test('a book that was finished before the mark existed (98% or more) is read; the first position written for it makes that lasting', () => {
  let p = merge({ value: 0.99, page: 297 }, { value: 0.2, page: 60, atEnd: false }); assert.equal(p.read, true, 'read again from the start: still read'); assert.equal(main.readStatus(p), 'Finished');
  p = merge({ value: 0.99 }, { value: 0.995, atEnd: true }); assert.equal(p.read, true);
  assert.equal(merge({ value: 0.5 }, { value: 0.6 }).read, undefined, 'a book that is being read is not touched');
  assert.equal(merge({ value: 0.99, read: false }, { value: 0.5, atEnd: false }).read, false, 'a book marked unread is not marked by the rule');
  assert.equal(merge({ value: 0.99, atEnd: false }, { value: 0.5, atEnd: false }).read, undefined, 'a position from this Leaf that says it is not the last page is not finished');
  assert.equal(merge({ value: 0.99 }, { read: false }).read, false, 'marking unread by hand wins over the rule');
});

test('atEnd (the position is the last page) is information for the lists, not a mark: a book at its last page is Reading, a book marked unread there is Unread, one page back it is Reading', () => {
  for (const scene of [0, 1, 2, 3]) { const p = merge({ value: 0.999, page: 84, scene: scene - 1, atEnd: scene > 0 }, { value: 0.999, page: 84, scene, atEnd: scene === 3 }); assert.equal(p.read, undefined, 'panels of the last page (Animation Mode): ' + scene); }
  assert.equal(merge({ value: 0.5, page: 5, locator: 'a', atEnd: false }, { value: 0.5, page: 5, locator: 'a', atEnd: true }).read, undefined, 'nothing marks a book by moving');
  assert.equal(main.readStatus({ value: 0.999, page: 84, atEnd: true }), 'Reading', 'at the last page, not closed there');
  assert.equal(main.readStatus({ value: 0.999, page: 84, atEnd: true, read: false }), 'Unread');
});

test('a position written by a Leaf that does not know atEnd (an older computer) does not keep an earlier atEnd: the book is judged by its value, as it was, and the next write of a new Leaf makes that lasting', () => {
  let p = merge({ value: 0.5, page: 150, atEnd: false }, { value: 0.999, page: 300, locator: 'x', updatedAt: 9 }); assert.equal('atEnd' in p, false, 'the earlier "not the last page" is dropped'); assert.equal(main.readStatus(p), 'Finished', 'the old rule: 98% or more'); assert.equal(p.read, undefined);
  p = merge(p, { value: 0.2, page: 60, atEnd: false }); assert.equal(p.read, true, 'a new Leaf writes: the book that was finished is read for good');
  assert.equal('atEnd' in merge({ value: 0.5, atEnd: true }, { value: 0.4 }), false, 'also the other way: "the last page" is not kept when the position moved');
  assert.equal(merge({ value: 0.5, atEnd: true, read: true }, { value: 0.4 }).read, true, 'and a mark that was made stays');
  assert.equal(merge({ value: 0.5, atEnd: true }, { read: true }).atEnd, true, 'a mark by hand has no value: the position is not touched');
});

test('marked unread at the last page is unread, in Reading now it is not; one page back it is being read', () => {
  const unread = merge({ value: 0.999, page: 84, atEnd: true, read: true }, { read: false });
  assert.equal(main.readStatus(unread), 'Unread'); assert.equal(pageStatus(unread), 'Unread');
  const back = merge(unread, { value: 0.988, page: 83, atEnd: false }); assert.equal(main.readStatus(back), 'Reading'); assert.equal(pageStatus(back), 'Reading');
  assert.equal(main.readStatus(merge({ value: 0.5, page: 40, atEnd: false, read: true }, { read: false })), 'Reading');
});

test('a mark made by hand changes nothing else, and does not make the book "recently read"', () => {
  assert.deepEqual(merge({ value: 0.4, page: 7, updatedAt: 55 }, { read: true }, 9999), { value: 0.4, page: 7, updatedAt: 55, read: true }, 'the time of the position stays');
  assert.deepEqual(merge(undefined, { read: true }, 9999), { read: true }, 'a book never opened has no time of reading either');
  assert.deepEqual(merge({ value: 0.4, updatedAt: 55 }, { read: false }, 9999), { value: 0.4, updatedAt: 55, read: false });
  assert.equal(merge({ value: 0.4, updatedAt: 55 }, { read: true, value: 0.4 }, 9999).updatedAt, 9999, 'a position that comes with it is a position');
  assert.equal(merge({ value: 0 }, { read: true }).value, 0); assert.equal(main.readStatus(merge({ value: 0 }, { read: true })), 'Finished', 'a book that is marked read is read, wherever its position is');
});

test('only true and false are taken for read and atEnd; nothing else gets in through them', () => {
  for (const bad of ['yes', 1, 0, null, {}, [], 'true']) { const p = merge({ value: 0.3 }, { value: 0.4, read: bad, atEnd: bad }); assert.equal('read' in p, false, JSON.stringify(bad)); assert.equal('atEnd' in p, false, JSON.stringify(bad)); }
  const polluted = merge({ value: 0.3 }, JSON.parse('{"value":0.4,"__proto__":{"polluted":true},"read":true}')); assert.equal(({}).polluted, undefined); assert.equal(polluted.polluted, undefined); assert.equal(polluted.read, true);
  const before = { value: 0.3, page: 2 }; merge(before, { value: 0.9, atEnd: true }); assert.deepEqual(before, { value: 0.3, page: 2 }, 'the old position is not changed in place');
});

test('the order by Progress counts a book that is read as all of it; "unread" at the end of the book is not', () => {
  const book = (id, progress, extra = {}) => ({ id, title: id, progress, ...extra });
  const list = [book('half', { value: 0.5 }), book('marked', { value: 0, read: true }), book('almost', { value: 0.97 }), book('unmarked', { value: 0.999, read: false }), book('plain'), book('end', { value: 0.999, atEnd: true, read: true })];
  assert.deepEqual(sortBooks(list, 'progress').map(item => item.id), ['end', 'marked', 'unmarked', 'almost', 'half', 'plain'], 'read books first (by title), then by how far; the book with no position last');
  assert.equal(progressShare(book('x', { value: 0, read: true })), 1); assert.equal(progressShare(book('x', { value: 0.4 })), 0.4); assert.equal(progressShare(book('x', { value: 0.999, read: false })), 0.999); assert.equal(progressShare(undefined), 0);
});

test('wired: the app writes a position with the same rules everywhere, and the page names them', () => {
  assert.ok(mainSource.includes("function applyProgress(b, body) { b.progress = readState.mergeProgress(b.progress, body, Date.now()); b.status = readState.readStatus(b.progress); try { shareColorTwinState(b); } catch {} }"), 'the route and the window\'s last words');
  assert.ok(mainSource.includes("readState = require('./read-state.cjs')"));
  assert.ok(src.includes("const reading = b => readStatus(b.progress);") && src.includes("import { readStatus, isRead, percentRead } from './read-state.js';"), 'the lists and the cards use the one function');
  const clean = mainSource.slice(mainSource.indexOf('function cleanProgress(data) {'), mainSource.indexOf('// The reader\'s last words as its window closes'));
  const cleanProgress = new Function(clean + '\nreturn cleanProgress;')();
  assert.deepEqual(cleanProgress({ value: 0.5, page: 12, atEnd: true, read: true, updatedAt: 3 }), { value: 0.5, page: 12, atEnd: true }, 'the window\'s last words say whether the position is the last page, and never mark a book by themselves');
  assert.deepEqual(cleanProgress({ value: 0.5, atEnd: 'yes' }), { value: 0.5 }); assert.deepEqual(cleanProgress({ value: 0.5, atEnd: false }), { value: 0.5, atEnd: false });
});

// The calls of save() in the reader: each says whether its position is the last page (a call that did not would write "not the last page" and could never mark a book).
function callsOfSave() {
  const calls = []; const re = /[^A-Za-z0-9_.$]save\(/g; let match;
  while ((match = re.exec(reader))) {
    let depth = 0, i = match.index + match[0].length - 1, quote = null;
    for (; i < reader.length; i++) { const c = reader[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; } if (c === '"' || c === "'" || c === '`') { quote = c; continue; } if (c === '(') depth++; else if (c === ')' && --depth === 0) break; }
    calls.push(reader.slice(match.index + 1, i + 1));
  }
  return calls;
}
test('every place that saves a reading position says whether it is the last page', () => {
  const calls = callsOfSave().filter(call => !call.startsWith('save(value,extra)')); assert.equal(calls.length, 10, 'the reader saves a position in ten places (a new one has to say whether it is the last page): ' + calls.length);
  for (const call of calls) assert.ok(/atEnd/.test(call), 'no atEnd in ' + call.slice(0, 160));
  const body = reader.slice(reader.indexOf('function save(value,extra){'), reader.indexOf('function flushSave(){'));
  assert.ok(body.includes('atEnd:Boolean(extra&&extra.atEnd)'), 'whatever is passed is a true or false'); assert.ok(body.includes("+'|'+(payload.scene??'')+'|'+(payload.locator||'')+'|'+(payload.offset??'')+'|'+(payload.atEnd?1:0);"), 'a position that is the last page is not the same as one that is not, and panel 0 is not no panel');
});
test('the last page of each kind of book: PDF and comic pages by their number, scrolling documents by the page on top, EPUB by the view\'s own word, MOBI/AZW3/FB2 by the paginator, panels by the last panel of the last page', () => {
  for (const text of [
    "save(pages[pages.length-1]/total,{page:pdfPage,atEnd:pages[pages.length-1]===total});", "save(pages[pages.length-1]/comicPages.length,{page:pages[0],atEnd:pages[pages.length-1]===comicPages.length});",
    "atEnd:position.page===pdfDoc.numPages||position.atBottom===true});", "save(pos,{locator:cfi,atEnd:epubAtEnd(location)});", "atEnd:typeof box.renderer?.atEnd==='boolean'?box.renderer.atEnd:Boolean(section&&section.total>0&&section.current>=section.total-1)};}",
    "scene:0,atEnd:number===pdfDoc.numPages});return;}", "scene:pdfPanelIndex,atEnd:number===pdfDoc.numPages&&pdfPanelIndex>=analysis.panels.length-1});",
    "scene:comicPanelIndex,atEnd:pageIndex===comicPages.length-1&&comicPanelIndex>=analysis.panels.length-1});", "{locator:location.start.cfi||null,atEnd:epubAtEnd(location)}", "page:here.scrubPage,atEnd:here.atEnd}",
    "const {progress,scrubPage,locator,atEnd}=foliatePosition(box,event.detail||{});", "save(progress,{locator,page:scrubPage,atEnd});",
  ]) assert.ok(reader.includes(text), text);
});
test('an EPUB is at its end when the view says so, or when it is the last section and the view cannot turn one more page (a window of a fractional width never reaches the last page of a section by key press)', () => {
  const at = reader.indexOf('function epubAtEnd('); assert.ok(at >= 0); const code = reader.slice(at, reader.indexOf('\nfunction captureReadingPosition'));
  const make = (rendition) => new Function('rendition', code + '\nreturn epubAtEnd;')(rendition);
  const view = ({ scrollLeft, offsetWidth = 1098, delta = 1098, scrollWidth = 3294, lastIndex = 23, direction = 'ltr' } = {}) => ({ manager: { container: { scrollLeft, offsetWidth, scrollWidth }, layout: { delta }, settings: { direction } }, book: { spine: { last: () => ({ index: lastIndex }) } } });
  const at23 = { end: { index: 23 } };
  assert.equal(make(view({ scrollLeft: 0 }))({ atEnd: true, end: { index: 3 } }), true, 'the view says so');
  assert.equal(make(view({ scrollLeft: 1098.2857 }))(at23), true, 'the last page a key press reaches in a section of three pages (at 125% scaling the third is never reached): 1098.29 + 1098 + 1098 is more than 3294');
  assert.equal(make(view({ scrollLeft: 0 }))(at23), false, 'the first page of the last section: one more page can be turned');
  assert.equal(make(view({ scrollLeft: 1098 }))(at23), false, 'the second page of three, exact widths: 3294 is not more than 3294, so one more page can be turned');
  assert.equal(make(view({ scrollLeft: 2196 }))(at23), true, 'the last page, exact widths');
  assert.equal(make(view({ scrollLeft: 1098.2857 }))({ end: { index: 22 } }), false, 'a section before the last one: the next section follows');
  assert.equal(make(view({ scrollLeft: 1098.2857, direction: 'rtl' }))(at23), false, 'right to left books: only the view\'s own word');
  assert.equal(make(null)(at23), false); assert.equal(make({})(at23), false); assert.equal(make(view({ scrollLeft: 1098.2857 }))(null), false); assert.equal(make(view({ scrollLeft: 1098.2857 }))({}), false);
});
test('a book that becomes read or unread (by hand or by the last page) changes the revision of the library, so the other computers connected to this one fetch the list and show the check mark; plain reading does not', () => {
  assert.ok(mainSource.includes("const wasRead = readState.isRead(b.progress); applyProgress(b, req.body); shareReadingState(b); if (readState.isRead(b.progress) !== wasRead) persist(true); else saveSoon(1500); remoteWrote(req); noteCopyChange(b, req); res.json(b);"));
});

// The reader's side (reader.js): the last page on show and the pages of the book decide whether closing it is closing within the last ten pages; the closing position is sent once more with the two words.
function closingHarness(state) {
  const from = reader.indexOf('const LAST_PAGES_OF_BOOK=10;'), to = reader.indexOf('function isManga(){'); assert.ok(from > 0 && to > from);
  const sent = [], code = 'let pdfDoc=s.pdfDoc||null,pdfContinuous=s.pdfContinuous||null,pdfPage=s.pdfPage||1,comicPages=s.comicPages||[],comicIndex=s.comicIndex||0,epub=s.epub||null,epubLocationsReady=Boolean(s.epubLocationsReady),readerPageCount=s.readerPageCount||0,currentBook=s.book===undefined?{id:"b1",format:"PDF"}:s.book,rotatingBook=Boolean(s.rotatingBook),lastSavedPosition=s.last===undefined?{id:"b1",data:{value:0.9,page:1,atEnd:false,updatedAt:5}}:s.last;\n'
    + 'const pageGroup=(total,current)=>s.group||[current],puzzleClosingEnds=total=>({first:1,last:s.puzzleLast||total}),saveProgressToHost=(id,data)=>{sent.push([id,data]);};\n' + reader.slice(from, to) + '\nreturn { nearEndOfBook: () => nearEndOfBook(lastSavedPosition), markReadOnClose, left: () => lastSavedPosition };';
  const api = new Function('s', 'sent', code)(state, sent); return { ...api, sent };
}
const pdfAt = (page, total = 100, extra = {}) => closingHarness({ pdfDoc: { numPages: total }, pdfPage: page, ...extra });
test('the last ten pages: from page total-9 on, by the last page on show; a PDF, a spread, a scrolling document, a comic, an EPUB by its own pages, a MOBI by the pages the library counts', () => {
  assert.equal(pdfAt(90).nearEndOfBook(), false, 'page 90 of 100 is the 11th from the end'); assert.equal(pdfAt(91).nearEndOfBook(), true, 'page 91 is the 10th from the end'); assert.equal(pdfAt(100).nearEndOfBook(), true);
  assert.equal(pdfAt(81, 100, { puzzleLast: 90 }).nearEndOfBook(), true, 'the Puzzle Book layout of a book with its solutions at the back: within ten pages of the last puzzle page (90)'); assert.equal(pdfAt(80, 100, { puzzleLast: 90 }).nearEndOfBook(), false);
  assert.equal(pdfAt(89, 100, { group: [89, 90] }).nearEndOfBook(), false, 'a spread counts by its last page: 90'); assert.equal(pdfAt(90, 100, { group: [90, 91] }).nearEndOfBook(), true, 'the spread 90-91 shows page 91');
  assert.equal(closingHarness({ pdfDoc: { numPages: 300 }, pdfContinuous: { position: () => ({ page: 291 }) } }).nearEndOfBook(), true, 'a scrolling document: the page on top'); assert.equal(closingHarness({ pdfDoc: { numPages: 300 }, pdfContinuous: { position: () => ({ page: 290 }) } }).nearEndOfBook(), false);
  assert.equal(closingHarness({ comicPages: new Array(40), comicIndex: 30 }).nearEndOfBook(), true, 'a comic: index 30 is page 31 of 40'); assert.equal(closingHarness({ comicPages: new Array(40), comicIndex: 29 }).nearEndOfBook(), false);
  const epub = value => closingHarness({ epub: {}, epubLocationsReady: true, readerPageCount: 200, book: { id: 'b1', format: 'EPUB' }, last: { id: 'b1', data: { value } } });
  assert.equal(epub(0.96).nearEndOfBook(), true, 'page 192 of 200'); assert.equal(epub(0.94).nearEndOfBook(), false, 'page 188 of 200');
  assert.equal(closingHarness({ epub: {}, epubLocationsReady: false, book: { id: 'b1', format: 'EPUB' }, last: { id: 'b1', data: { value: 0.99 } } }).nearEndOfBook(), false, 'the pages are not counted yet and the library does not know them: not near the end');
  const mobi = (value, pageCount) => closingHarness({ book: { id: 'b1', format: 'MOBI', pageCount }, last: { id: 'b1', data: { value } } });
  assert.equal(mobi(0.97, 220).nearEndOfBook(), true, 'page 214 of 220'); assert.equal(mobi(0.9, 220).nearEndOfBook(), false); assert.equal(mobi(0.99, 0).nearEndOfBook(), false, 'no page count');
  assert.equal(pdfAt(1, 5).nearEndOfBook(), false, 'a short book opened and closed at its first page was not read'); assert.equal(pdfAt(2, 5).nearEndOfBook(), true); assert.equal(pdfAt(1, 1).nearEndOfBook(), true, 'a one-page book (a picture) is read when it is closed');
});
test('as the book closes within its last ten pages its position is sent once more with closing and nearEnd; otherwise nothing is sent; the same book opened again (turned, pages changed) is not a close, and another book\'s position is never used', () => {
  const near = pdfAt(95); assert.equal(near.markReadOnClose(), true); assert.equal(near.sent.length, 1); assert.equal(near.sent[0][0], 'b1'); assert.deepEqual({ ...near.sent[0][1], updatedAt: 0 }, { value: 0.9, page: 1, atEnd: false, closing: true, nearEnd: true, updatedAt: 0 }); assert.ok(near.sent[0][1].updatedAt > 5, 'newer than the position it repeats'); assert.equal(near.left(), null, 'let go');
  const far = pdfAt(50); assert.equal(far.markReadOnClose(), false); assert.deepEqual(far.sent, []);
  const turning = pdfAt(95, 100, { rotatingBook: true }); assert.equal(turning.markReadOnClose(), false); assert.deepEqual(turning.sent, []); assert.notEqual(turning.left(), null, 'the position stays for the real close');
  const other = pdfAt(95, 100, { last: { id: 'someone-else', data: { value: 0.99 } } }); assert.equal(other.markReadOnClose(), false); assert.deepEqual(other.sent, []);
  assert.equal(pdfAt(95, 100, { last: null }).markReadOnClose(), false, 'no position was saved'); assert.equal(pdfAt(95, 100, { book: null }).markReadOnClose(), false, 'no book');
});
test('wired: the position is kept with its book as it is saved, the close goes through cleanReader (closing a book and opening another), and a changed book is told before its copy is made', () => {
  assert.ok(reader.includes("if(key===lastSaveKey)return;lastSaveKey=key;lastSavedPosition={id:currentBook.id,data:payload};pendingSave=payload;"));
  assert.ok(reader.includes("function cleanReader(){$('viewer').classList.remove('is-turning');resetPuzzleState();markReadOnClose();"), 'closing, or opening another book, with the book still as it was');
  assert.ok(reader.includes("flushSave();await new Promise(resolve=>setTimeout(resolve,250));\n  if(markReadOnClose())await new Promise(resolve=>setTimeout(resolve,150));"), 'closing a changed book (Yes): the mark reaches it before the copy keeps its reading');
  assert.ok(!reader.includes('markReadOnClose();finishLoadWatch') && reader.split('markReadOnClose()').length === 4, 'its definition and the two places that call it: cleanReader and the changed book');
  const cleanProgress = new Function(mainSource.slice(mainSource.indexOf('function cleanProgress(data) {'), mainSource.indexOf('// The reader\'s last words as its window closes')) + '\nreturn cleanProgress;')();
  assert.deepEqual(cleanProgress({ value: 0.99, page: 99, atEnd: true, closing: true, nearEnd: true, read: true }), { value: 0.99, page: 99, atEnd: true }, 'the window closing (the app ending) never marks a book: the book is reopened where it was left');
});

test('the per cent on a cover (2.0.7): 100 for a book that is read, nothing for one not begun, 1 to 99 for one being read', async () => {
  const { percentRead } = await import('../src/renderer/read-state.js');
  assert.equal(percentRead({}), 0); assert.equal(percentRead(null), 0); assert.equal(percentRead({ progress: { value: 0 } }), 0, 'not begun: no badge');
  assert.equal(percentRead({ progress: { value: 0.02 } }), 2); assert.equal(percentRead({ progress: { value: 0.001 } }), 1, 'just begun: 1%, never 0%'); assert.equal(percentRead({ progress: { value: 0.456 } }), 46);
  assert.equal(percentRead({ progress: { value: 0.999, read: false, atEnd: false } }), 99, 'not marked as read: never 100%'); assert.equal(percentRead({ progress: { value: 0.3, read: true } }), 100, 'marked as read: all of it');
  assert.equal(percentRead({ progress: { value: 0.99 } }), 100, 'an old position from 98% on counts as read'); assert.equal(percentRead({ progress: { value: 0.5, read: false, atEnd: true } }), 0, 'marked as unread at the last page: not begun');
  const fs = await import('node:fs'), src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.ok(src.includes("const percent = percentRead(book); if (percent > 0) { const badge = document.createElement('span'); badge.className = 'percent-badge'; badge.textContent = percent + '%';"), 'drawn with the cover, from the same position the host and the client share');
  assert.ok(css.includes('.percent-badge{position:absolute;top:0;right:var(--badge-edge,7px);'), 'at the top right of the cover');
  assert.ok(css.includes('.book-card>.book-actions{top:0;left:0;right:0;aspect-ratio:.68;align-items:flex-end;justify-content:flex-start;'), 'the options button is at the bottom left of the cover'); assert.ok(css.includes('.book-card>.book-actions .book-edit-btn{order:2;margin:0}'), 'and nothing pushes it to the right');
});
