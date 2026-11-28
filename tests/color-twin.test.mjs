// 2.0.4: the paintbrush shows for a book that was colored whole ("… (in colour).cbz") and switches between the colored copy and the book it was made from.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), host = read('../src/main/host-connection.cjs');

// colorTwinOf, cut out of main.cjs and run with a catalog of its own
function twinFinder(catalog, gone = new Set()) {
  const at = main.indexOf('function colorTwinOf(b) {'), end = main.indexOf('\n}\n', at); assert.ok(at > 0 && end > at);
  const nameLine = main.slice(main.indexOf('const colourCopyName ='), main.indexOf('\n', main.indexOf('const colourCopyName =')));
  return new Function('catalog', 'fileMayExist', 'path', nameLine + '\n' + main.slice(at, end + 2) + '\nreturn colorTwinOf;')(catalog, file => !gone.has(file), { basename: file => String(file).split(/[\\/]/).pop() });
}

test('the two faces of a book that was colored whole: the copy names the book it was made from, the book names its colored copy, any other book has none', () => {
  const original = { id: 'a1', path: 'C:/Books/Dune.cbz', markedUpCopies: ['C:/Books/Dune (in colour).cbz'] }, copy = { id: 'b2', path: 'C:/Books/Dune (in colour).cbz', markedUpFrom: 'C:/Books/Dune.cbz' };
  const pen = { id: 'c3', path: 'C:/Books/Map (with pen markings).pdf', markedUpFrom: 'C:/Books/Map.pdf' }, map = { id: 'd4', path: 'C:/Books/Map.pdf', markedUpCopies: [pen.path] }, plain = { id: 'e5', path: 'C:/Books/Novel.epub' };
  const twin = twinFinder([original, copy, pen, map, plain]);
  assert.deepEqual(twin(copy), { plain: original }); assert.deepEqual(twin(original), { colored: copy });
  assert.equal(twin(pen), null, 'a pen copy is not a colored copy'); assert.equal(twin(map), null); assert.equal(twin(plain), null); assert.equal(twin(null), null); assert.equal(twin({ id: 'x' }), null);
  const second = { id: 'f6', path: 'C:/Books/Dune (in colour 2).cbz', markedUpFrom: 'C:/Books/Dune.cbz' }; assert.deepEqual(twinFinder([original, second])(second), { plain: original }, 'a second colored copy is one too');
});

test('a face whose file is gone is not offered', () => {
  const original = { id: 'a1', path: 'C:/Books/Dune.cbz', markedUpCopies: ['C:/Books/Dune (in colour).cbz'] }, copy = { id: 'b2', path: 'C:/Books/Dune (in colour).cbz', markedUpFrom: 'C:/Books/Dune.cbz' };
  assert.equal(twinFinder([original, copy], new Set([original.path]))(copy), null, 'the original was deleted: the copy is the only face');
  assert.equal(twinFinder([original, copy], new Set([copy.path]))(original), null);
  assert.equal(twinFinder([copy])(copy), null, 'the original is not in the library');
});

test('wired: the route answers for this computer and for a computer connected to it, the proxy notes the book the host names, and a noted book can be opened although the host\'s list leaves it out', () => {
  assert.ok(main.includes("web.get('/api/book/:id/color-twin', (req, res) => {") && main.includes('const shape = book => (book ? (localRequest(req) ? book : remoteBookShape(book)) : undefined);'), 'another computer is told no paths');
  assert.ok(main.includes("if (kind === 'color-twin' && req.method === 'GET') {") && main.includes("const reply = await hostConn.bookCall('GET', '/api/book/' + hostId + '/color-twin');") && main.includes('hostConn.noteHidden(book) || undefined'));
  assert.ok(main.includes("'audio-track': ['GET', 'HEAD'], 'color-twin': ['GET'] };"), 'it is on the list of what a book of the host may be asked');
  assert.ok(host.includes("hasBook(id) { return status === 'connected' && typeof id === 'string' && (byId.has(id) || hidden.has(id)); },"));
  assert.ok(host.includes("noteHidden(hostBook) { if (status !== 'connected' || !hostBook || typeof hostBook.id !== 'string' || !ID.test(hostBook.id)) return null;"), 'only while connected, and only a proper id');
  assert.equal(host.split('hidden.clear();').length, 2, 'forgotten when the host is let go; kept over a lost connection, so that an open book goes on when the host is back');
  assert.ok(!/list\(\) \{[^}]*hidden/.test(host) && !/shown\(\) \{[^}]*hidden/.test(host), 'a noted book never joins the library\'s list');
});

test('wired in the reader: the paintbrush shows for either face, says which one is open, and a click opens the other at the open page', () => {
  assert.ok(reader.includes("const isColoredCopy=book=>/ \\(in colour(?: \\d+)?\\)\\.[a-z0-9]+$/i.test(String(book?.filename||''));"), 'the name electron writes for a colored copy (the file name is not reworded)');
  const named = name => / \(in colour(?: \d+)?\)\.[a-z0-9]+$/i.test(name);
  assert.ok(named('Dragon Ball v01 (2003) (Digital) (in colour).cbz') && named('A (in colour 2).cbz') && !named('A (with pen markings).pdf') && !named('In colour.cbz'));
  assert.ok(reader.includes("const twin=colorTwinFor(currentBook),show=Boolean(twin)||(colorState.mono===true&&(isVisualFormat(currentBook?.format)||currentBook?.format==='PDF'));"), 'shown for a face, and as before for a black-and-white book');
  assert.ok(reader.includes('const on=twin?twin.colored?.id===currentBook?.id:colorWanted();'), 'on while the colored copy is open');
  assert.ok(reader.includes("if(twin){if(colorSwitching||(!bookLoaded&&!bookFailed)||inkDialogOpen())return;if(hasMarkup()){toast(") && reader.includes('void switchColorTwin(twin);return;}if(colorState.mono!==true)return;'), 'not while a switch is under way or the book is still loading, and not over pen markings that were not saved');
  assert.ok(reader.includes('if(generation!==readerGeneration||currentBook!==from)return;') && reader.includes('rotatingBook=true;try{await openReader({...target,'), 'a reader that was closed meanwhile stays closed; the switch is not a closing of the book');
  assert.ok(main.includes('b.status = readState.readStatus(b.progress); try { shareColorTwinState(b); } catch {} }') && main.includes('other.progress = { ...b.progress, scene: 0, locator: null }; other.status = b.status;') && reader.includes('mirrorColorTwinProgress(book);'), 'what is read in one face is the page of the other, and the card of the colored copy shows it');
  assert.ok(reader.includes('await openReader({...target,progress:{...(target.progress||{}),page,value:Math.min(1,page/total),updatedAt:Date.now()}},{atPage:page});') && reader.includes('if(options.atPage>0){book={...book,progress:{...(book.progress||{}),page:options.atPage,scene:0,locator:null}};currentBook=book;}'), 'at the page that was open, whatever page the library kept for the other face');
  assert.ok(reader.includes("if(toPlain){target.colorize=false;target.colorizeAt=Date.now();try{await fetch('/api/book/'+target.id+'/colorize',{method:'PUT'"), 'the book itself is shown as it is, not colored page by page');
  assert.ok(reader.includes('currentBook=book;layoutChangedThisSession=false;void findColorTwin(generation);') && reader.includes("if(found?.plain?.id)colorTwin={plain:found.plain,colored:currentBook};else if(found?.colored?.id)colorTwin={plain:currentBook,colored:found.colored};else return;"), 'asked as soon as the book is known, for either face');
});
