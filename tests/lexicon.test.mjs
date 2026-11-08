import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { definitionText, lexiconEntryFrom, matches, byWord, lexiconKey, findBookFor, loadLexicon, saveToLexicon, removeFromLexicon, lexiconWords, lexiconHas, onLexiconChange } from '../src/renderer/lexicon.js';

const require = createRequire(import.meta.url);
const { createLexicon, sanitizeInput, sanitizePlace, MAX_WORDS } = require('../src/main/lexicon.cjs');
const { SECTIONS } = require('../src/main/controls.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-lexicon-test-'));

const answer = {
  ok: true, installed: true, found: true, word: 'dogs', via: 'dog', source: 'Open English WordNet',
  entry: { word: 'dog', ipa: 'dɔɡ', parts: [{ pos: 'noun', senses: [{ def: 'a member of the genus Canis', example: 'the dog barked all night', similar: ['domestic dog', 'hound'] }, { def: 'a dull girl', example: '', similar: [] }, { def: 'a hot dog', example: '', similar: [] }, { def: 'a fourth', example: '', similar: [] }] }, { pos: 'verb', senses: [{ def: 'go after', example: '', similar: ['chase'] }] }] },
  base: null
};

test('the definition as it was shown becomes the text that is kept: a form, the parts of speech with up to three meanings, an example, similar words', () => {
  const text = definitionText(answer);
  assert.match(text, /^A form of “dog”\n\nnoun\n1\. a member of the genus Canis “the dog barked all night” \(similar: domestic dog, hound\)\n2\. a dull girl\n3\. a hot dog\nverb\n1\. go after \(similar: chase\)$/);
  assert.ok(!/a fourth/.test(text), 'three meanings, as the pop-up shows at first');
  const withBase = definitionText({ ...answer, via: '', word: 'went', entry: { word: 'went', ipa: '', parts: [{ pos: 'verb', senses: [{ def: 'past tense or past participle of go', example: '', similar: [] }] }] }, base: { word: 'go', ipa: 'ɡoʊ', parts: [{ pos: 'verb', senses: [{ def: 'change location', example: '', similar: [] }, { def: 'a second', example: '', similar: [] }, { def: 'a third', example: '', similar: [] }] }] } });
  assert.match(withBase, /past tense or past participle of go\n\ngo  ɡoʊ\nverb\n1\. change location\n2\. a second$/, 'the word it comes from, with two meanings');
  assert.equal(definitionText({ found: false }), ''); assert.equal(definitionText(null), '');
  assert.deepEqual(lexiconEntryFrom(answer, 'Pets'), { word: 'dogs', ipa: 'dɔɡ', definition: text, book: 'Pets' });
  assert.equal(lexiconEntryFrom({ ...answer, via: '' }).word, 'dog', 'the dictionary’s spelling when the word itself was found');
});

test('the list: A to Z whatever the case, found by word, meaning or book', () => {
  const list = [{ word: 'zebra', definition: 'an animal', book: 'Zoo' }, { word: 'Apple', definition: 'a fruit', book: 'Garden' }, { word: 'banana', definition: 'a long fruit', book: '' }].sort(byWord);
  assert.deepEqual(list.map(item => item.word), ['Apple', 'banana', 'zebra']);
  assert.deepEqual(list.filter(item => matches(item, 'FRUIT')).map(item => item.word), ['Apple', 'banana']); assert.deepEqual(list.filter(item => matches(item, 'zoo')).map(item => item.word), ['zebra']); assert.equal(list.filter(item => matches(item, '')).length, 3);
  assert.equal(lexiconKey('CAFÉ'), 'café');
});

test('what is kept: a word with a definition, cleaned and limited; the same word once; removing; kept for each profile; written whole and read again', () => {
  assert.equal(sanitizeInput({ word: '123', definition: 'x' }), null); assert.equal(sanitizeInput({ word: 'ok', definition: '  ' }), null); assert.equal(sanitizeInput(null), null);
  const long = sanitizeInput({ word: ' Serendipity ', ipa: 'a\nb', definition: 'noun\r\n1. luck\n\n\n\nmore    text', book: 'A\nbook' }); assert.deepEqual(long, { word: 'Serendipity', ipa: 'a b', definition: 'noun\n1. luck\n\nmore text', book: 'A book' });
  assert.equal(sanitizeInput({ word: 'x'.repeat(200) + 'a', definition: 'd'.repeat(9000) }).definition.length, 3000);
  const dir = temp(), file = path.join(dir, 'sub', 'lexicon.json'); try {
    let clock = 1000; const lex = createLexicon({ file, now: () => clock++ });
    assert.deepEqual(lex.list('home'), []); const first = lex.add('home', { word: 'dogs', definition: 'noun\n1. a pet', book: 'Pets' }); assert.equal(first.ok, true); assert.equal(first.created, true); assert.equal(first.entry.savedAt, 1000); assert.match(first.entry.id, /^[0-9a-f]{16}$/);
    const again = lex.add('home', { word: 'DOGS', definition: 'something else' }); assert.equal(again.created, false, 'the same word once'); assert.equal(again.entry.definition, 'noun\n1. a pet', 'the first one stays');
    assert.equal(lex.add('other', { word: 'dogs', definition: 'for the other profile' }).created, true, 'each profile has its own words'); assert.equal(lex.list('home').length, 1); assert.equal(lex.list('other').length, 1);
    assert.equal(lex.add('home', { word: '', definition: 'x' }).ok, false);
    const reread = createLexicon({ file }); assert.deepEqual(reread.list('home').map(item => item.word), ['dogs']); assert.equal(reread.list('other')[0].definition, 'for the other profile'); assert.ok(!fs.existsSync(file + '.part'), 'no half written file is left');
    assert.equal(reread.remove('home', 'nope').ok, false); assert.equal(reread.remove('home', first.entry.id).ok, true); assert.equal(createLexicon({ file }).list('home').length, 0); assert.equal(createLexicon({ file }).list('other').length, 1);
    fs.writeFileSync(file, '{ not json'); const broken = createLexicon({ file }); assert.deepEqual(broken.list('home'), [], 'a file that cannot be read is no Lexicon'); assert.equal(broken.add('home', { word: 'new', definition: 'd' }).ok, true);
    fs.writeFileSync(file, JSON.stringify({ profiles: { home: [{ id: 'abcdef12', word: 'ok', definition: 'd', savedAt: 5 }, { id: 'abcdef12', word: 'OK', definition: 'dup' }, { id: '!', word: 'bad', definition: 'd' }, 'junk'] } })); assert.deepEqual(createLexicon({ file }).list('home').map(item => item.word), ['ok'], 'bad and doubled entries are left out when it is read');
    assert.equal(MAX_WORDS, 5000); const full = createLexicon({ file: path.join(dir, 'full.json'), max: 40 }); for (let i = 0; i < 40; i++) assert.equal(full.add('home', { word: 'w' + String.fromCharCode(97 + (i % 26)) + i, definition: 'd' }).created, true); const over = full.add('home', { word: 'onemore', definition: 'd' }); assert.equal(over.ok, false, 'no more than the limit'); assert.match(over.error, /holds up to 40 words/); assert.equal(createLexicon({ file: path.join(dir, 'full.json'), max: 10 }).list('home').length, 10, 'a file with more than the limit is read up to it');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('where a word was found is kept with it: the book and the place of the selection, only when both are sound', () => {
  const place = { engine: 'pdf', locator: '{"v":1,"p":3}', page: 3, sectionIndex: null };
  assert.deepEqual(sanitizePlace(place), place); assert.deepEqual(sanitizePlace({ engine: 'foliate', locator: 'epubcfi(/6/4)', page: 0, sectionIndex: 2 }), { engine: 'foliate', locator: 'epubcfi(/6/4)', page: 0, sectionIndex: 2 });
  for (const bad of [null, {}, { engine: 'audio', locator: 'a:1' }, { engine: 'pdf', locator: '' }, { engine: 'pdf', locator: 'x'.repeat(7000) }]) assert.equal(sanitizePlace(bad), null, JSON.stringify(bad).slice(0, 60));
  assert.deepEqual(sanitizePlace({ engine: 'epub', locator: 'c', page: -4, sectionIndex: 'x' }), { engine: 'epub', locator: 'c', page: 0, sectionIndex: null });
  const kept = sanitizeInput({ word: 'valley', definition: 'd', bookId: 'abc123', place }); assert.deepEqual(kept.place, place); assert.equal(kept.bookId, 'abc123');
  assert.equal('place' in sanitizeInput({ word: 'valley', definition: 'd', place }), false, 'no book, no place'); assert.equal('place' in sanitizeInput({ word: 'valley', definition: 'd', bookId: 'a b', place }), false, 'a book id that is not one'); assert.equal('bookId' in sanitizeInput({ word: 'valley', definition: 'd' }), false);
  const dir = temp(), file = path.join(dir, 'lexicon.json'); try { const lex = createLexicon({ file }); const saved = lex.add('home', { word: 'valley', definition: 'd', bookId: 'abc123', place }); assert.deepEqual(saved.entry.place, place); assert.deepEqual(createLexicon({ file }).list('home')[0].place, place, 'and it is still there when read again'); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('two computers put their Lexicons together: words from both, the first saved kept, a word taken out gone on both, a word saved again after it stays, and the same result whoever starts', () => {
  const dir = temp(); try {
    let clock = 1000; const tick = () => (clock += 10);
    const host = createLexicon({ file: path.join(dir, 'host.json'), now: tick }), client = createLexicon({ file: path.join(dir, 'client.json'), now: tick });
    const sync = () => { const sent = client.state('leaf'), back = host.merge('leaf', sent); client.merge('leaf', back.state); return back; };
    const a = client.add('leaf', { word: 'dogs', definition: 'noun\n1. pets', book: 'Pets' }).entry; const b = host.add('leaf', { word: 'Valley', definition: 'noun\n1. low land' }).entry;
    assert.equal(sync().changed, true); assert.deepEqual(host.list('leaf').map(e => e.word).sort(), ['Valley', 'dogs']); assert.deepEqual(client.list('leaf').map(e => e.word).sort(), ['Valley', 'dogs']);
    assert.deepEqual(host.list('leaf').map(e => e.id).sort(), client.list('leaf').map(e => e.id).sort(), 'the same words with the same ids on both'); assert.equal(sync().changed, false, 'nothing more to do');
    const twin = host.add('other', { word: 'dogs', definition: 'for another profile' }); assert.equal(client.list('other').length, 0, 'another profile is not touched'); assert.equal(twin.created, true);
    assert.equal(client.remove('leaf', a.id).ok, true); sync(); assert.equal(host.list('leaf').some(e => e.word === 'dogs'), false, 'taken out on the client: gone on the host'); assert.equal(sync().changed, false);
    assert.equal(host.remove('leaf', b.id).ok, true); sync(); assert.equal(client.list('leaf').length, 0, 'taken out on the host: gone on the client');
    const again = host.add('leaf', { word: 'DOGS', definition: 'noun\n1. again' }); sync(); assert.deepEqual(client.list('leaf').map(e => [e.word, e.definition]), [['DOGS', 'noun\n1. again']], 'saved again later: it stays and arrives'); assert.ok(again.entry.savedAt > a.savedAt);
    const old = { entries: [{ ...a }], removed: {} }; const result = host.merge('leaf', old); assert.equal(result.state.entries.some(e => e.id === a.id), false, 'an old copy of a word that was taken out does not bring it back'); assert.equal(result.state.entries.length, 1);
    // the same word saved on both before they met: the first saved is kept, with the place of the other one when it has none
    const left = createLexicon({ file: path.join(dir, 'left.json'), now: () => 5000 }), right = createLexicon({ file: path.join(dir, 'right.json'), now: () => 9000 });
    left.add('leaf', { word: 'word', definition: 'first' }); right.add('leaf', { word: 'Word', definition: 'second', book: 'B', bookId: 'abc', hostId: 'h1', place: { engine: 'pdf', locator: '{"v":1}', page: 1, sectionIndex: null } });
    left.merge('leaf', right.state('leaf')); const merged = left.list('leaf'); assert.equal(merged.length, 1); assert.equal(merged[0].definition, 'first'); assert.equal(merged[0].place.page, 1, 'it gets where the other found it'); assert.equal(merged[0].hostId, 'h1'); assert.equal(merged[0].bookId, 'abc');
    const damaged = host.merge('leaf', { entries: ['junk', { word: 'x' }], removed: { a: 'x', b: -5 } }); assert.equal(damaged.changed, false, 'nonsense from the other computer changes nothing');
    const file = path.join(dir, 'host.json'); const reread = createLexicon({ file, now: tick }); assert.deepEqual(reread.state('leaf').entries.map(e => e.word), host.list('leaf').map(e => e.word)); assert.deepEqual(Object.keys(reread.state('leaf').removed), Object.keys(host.state('leaf').removed), 'what was taken out is kept in the file too');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the book of an entry is found again on the other computer: by its id, by the id of the library that shares it, by its title and kind (a copy kept here first)', () => {
  const books = [{ id: 'hAAA', hostId: 'AAA', title: 'Pets', format: 'PDF', remote: true }, { id: 'L1', title: 'Pets', format: 'PDF', downloadedFrom: { id: 'AAA' } }, { id: 'L2', title: 'Garden', format: 'EPUB' }, { id: 'L3', title: 'Garden', format: 'PDF' }, { id: 'L4', title: 'Ghost', format: 'MOBI' }];
  assert.equal(findBookFor({ bookId: 'L2' }, books).id, 'L2', 'its own id');
  assert.equal(findBookFor({ bookId: 'zzz', hostId: 'AAA' }, books).id, 'hAAA', 'the book as the sharing library knows it (the first that says so)'); assert.equal(findBookFor({ bookId: 'AAA', hostId: 'AAA' }, [books[1], books[2]]).id, 'L1', 'a copy that was downloaded from it');
  assert.equal(findBookFor({ bookId: 'x', book: 'garden', place: { engine: 'epub' } }, books).id, 'L2', 'by its title and kind'); assert.equal(findBookFor({ bookId: 'x', book: 'Garden', place: { engine: 'pdf' } }, books).id, 'L3');
  assert.equal(findBookFor({ bookId: 'x', book: 'Ghost', place: { engine: 'foliate' } }, books).id, 'L4'); assert.equal(findBookFor({ bookId: 'x', book: 'Pets', place: { engine: 'pdf' } }, books).id, 'L1', 'a copy on this computer before the streamed book');
  assert.equal(findBookFor({ bookId: 'x', book: 'Nothing' }, books), null); assert.equal(findBookFor(null, books), null); assert.equal(findBookFor({ bookId: 'x' }, []), null);
});

test('wired: the sync with the host (the route, the PIN session, the ping, the moments it runs) and the book found by findBookFor', () => {
  const main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), reader = read('../src/renderer/reader.js'), script = read('../src/renderer/lexicon.js');
  assert.ok(main.includes("web.post('/api/lexicon/sync'") && main.includes('requestProfile(req), merged = lexicon.merge(profile, req.body)') && main.includes("req.path === '/api/lexicon/sync'"), 'the route, as the profile asked for, through the access gate');
  assert.ok(main.includes('profileFavorites: true, lexicon: true') && main.includes("hostConn.profileCall('POST', '/api/lexicon/sync', lexicon.state(profile)") && main.includes('lexicon.merge(profile, reply.json)'), 'the client sends and takes in');
  assert.ok(main.includes('scheduleLexiconSync(1200)') && main.includes('scheduleLexiconSync(0)') && main.includes('scheduleLexiconSync(1500)') && main.includes('function lexiconChanged() { libraryRevision++; scheduleLexiconSync(900); }'), 'at the connection, every tick, a change of the host, a word saved or taken out');
  assert.ok(src.includes('findBookFor(entry,state.books)') && src.includes('loadLexicon()') && reader.includes('hostId:currentBook.hostId||currentBook.downloadedFrom?.id') && reader.includes('entry.hostId=found.hostId'), 'the book is found again');
  assert.ok(script.includes('setInterval(() => { void loadLexicon(); }, 20000)') && script.includes("window.addEventListener('focus'"), 'the page asks again now and then');
});

test('the store of the page: the words it holds, a request for the list that is answered late does not undo a change, a word that is gone already is gone here too', async () => {
  const server = new Map(); let nextId = 1, held = null; const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method || 'GET'; calls.push(method + ' ' + url); const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
    if (url === '/api/lexicon' && method === 'GET') { const snapshot = [...server.values()].map(entry => ({ ...entry })); if (held) { await held; } return reply(200, { entries: snapshot }); }
    if (url === '/api/lexicon' && method === 'POST') { const body = JSON.parse(init.body); const entry = { id: 'e' + nextId++, ...body, savedAt: nextId }; server.set(entry.id, entry); return reply(200, { ok: true, created: true, entry }); }
    if (url.startsWith('/api/lexicon/') && method === 'DELETE') { const id = decodeURIComponent(url.slice('/api/lexicon/'.length)); if (!server.delete(id)) return reply(404, { ok: false, error: 'That word is not in the Lexicon.' }); return reply(200, { ok: true }); }
    return reply(404, {});
  };
  let told = 0; const off = onLexiconChange(() => { told++; });
  try {
    await loadLexicon(); assert.deepEqual(lexiconWords(), []);
    assert.equal((await saveToLexicon({ word: 'Valley', definition: 'noun\n1. low land' })).ok, true); assert.equal(lexiconHas('valley'), true); assert.equal(lexiconHas('  VALLEY '), true, 'the same word however it is written'); assert.ok(told >= 1);
    const id = lexiconWords()[0].id;
    // a request for the list is made, the word is taken out meanwhile, then the (old) answer arrives: the word stays out
    let release; held = new Promise(resolve => { release = resolve; }); const late = loadLexicon(); await new Promise(resolve => setTimeout(resolve, 5));
    held = null; const removed = await removeFromLexicon(id); assert.equal(removed.ok, true); release(); await late; assert.equal(lexiconHas('valley'), false, 'the late answer does not bring the word back');
    // taking out a word that is gone already: not an error, and the list is right
    server.set('x1', { id: 'x1', word: 'ghost', definition: 'd', savedAt: 1 }); await loadLexicon(); assert.equal(lexiconHas('ghost'), true); server.delete('x1');
    const again = await removeFromLexicon('x1'); assert.equal(again.ok, true, 'it is gone: that is what was asked'); await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(lexiconHas('ghost'), false);
    assert.equal((await saveToLexicon({ word: '', definition: '' })).ok, false);
  } finally { off(); }
  assert.equal(lexiconKey('  Many   Words\n here  '), 'many words here'); assert.equal(lexiconKey('x'.repeat(100)).length, 60);
});

test('the whole word: a selection that took only a part of a word is widened to all of it, blanks at its ends do not count, a whole word stays as it is', () => {
  const reader = read('../src/renderer/reader.js'), source = /function wholeWordRange\(range\)\{[\s\S]*?\n\}/.exec(reader)?.[0]; assert.ok(source, 'the function is in the reader'); const wholeWordRange = new Function(source + '; return wholeWordRange;')();
  const rangeOf = (data, startOffset, endOffset, kind = 3) => { const node = { nodeType: kind, data }, make = (s, e) => ({ startContainer: node, endContainer: node, startOffset: s, endOffset: e, cloneRange() { return make(this.startOffset, this.endOffset); }, setStart(_n, o) { this.startOffset = o; }, setEnd(_n, o) { this.endOffset = o; } }); return make(startOffset, endOffset); };
  const text = 'Finding serendipity is a pleasure. Don\u2019t go.', word = (r, from, to) => { const whole = wholeWordRange(rangeOf(text, from, to)); return whole ? text.slice(whole.startOffset, whole.endOffset) : null; };
  assert.equal(word(null, 10, 18), 'serendipity', 'the middle of a word'); assert.equal(word(null, 8, 12), 'serendipity', 'the start'); assert.equal(word(null, 15, 19), 'serendipity', 'the end'); assert.equal(word(null, 8, 19), null, 'a whole word stays');
  assert.equal(word(null, 8, 20), 'serendipity', 'a double click that took the blank after the word: the blank goes'); assert.equal(word(null, 19, 20), null, 'only a blank: nothing');
  assert.equal(word(null, 37, 39), 'Don\u2019t', 'a word with an apostrophe'); { const quoted = "say 'hello' now", r = wholeWordRange(rangeOf(quoted, 6, 8)); assert.equal(quoted.slice(r.startOffset, r.endOffset), 'hello', 'the quotes around a word are not part of it'); const accent = 'cafe\u0301 au lait', a = wholeWordRange(rangeOf(accent, 1, 3)); assert.equal(accent.slice(a.startOffset, a.endOffset), 'cafe\u0301', 'a letter with an accent that is a mark of its own stays whole'); } assert.equal(wholeWordRange(rangeOf('a b', 0, 3, 1)), null, 'not a piece of text'); assert.equal(wholeWordRange(null), null);
  const two = rangeOf('ab', 0, 1); two.endContainer = { nodeType: 3, data: 'cd' }; assert.equal(wholeWordRange(two), null, 'a selection over two pieces of text is left as it is');
  assert.ok(reader.includes('const whole=await widenPdfLocator(picked.locator);place.locator=whole;') && reader.includes('const whole=picked.wordLocator||selectedWholeWordLocator(picked.engine);if(whole)place.locator=whole;') && reader.includes('selectionMenu.wordLocator=selectedWholeWordLocator(selectionMenu.engine)'), 'at the saving: every engine');
  assert.ok(reader.includes('flash.locator=await widenPdfLocator(place.locator);lexiconFlash=flash;') && reader.includes('flash.locator=wholeWordCfi(place.locator);lexiconFlash=flash;'), 'at going to the word: a PDF and an EPUB, also for a word saved before');
});

test('Remove from Lexicon: a saved word has a red button that takes it out; the credit line under a definition is gone', () => {
  const reader = read('../src/renderer/reader.js'), css = read('../src/renderer/style.css'), html = read('../src/renderer/index.html');
  assert.ok(reader.includes("button.textContent=saved?'Remove from Lexicon':'Save to Lexicon';button.classList.toggle('remove',saved);") && reader.includes('const taken=await removeFromLexicon(already.id);') && reader.includes('if(!answer?.found||lexiconBusy)return;') && reader.includes("onLexiconChange(()=>{if(definitionAnswer)syncLexiconButton();});"), 'the button, what it does, and it follows the Lexicon');
  assert.match(css, /\.word-definition-save\.remove\{[^}]*color:var\(--t-mdangerpanel-ffb8af\)/); assert.ok(!/\u2713 In your Lexicon/.test(reader), 'the old text is gone');
  assert.ok(reader.includes("$('word-definition-foot').textContent='';") && !/Open English WordNet \(CC BY 4\.0\)/.test(reader + html), 'no credit line under the definition');
  assert.match(SECTIONS.flatMap(section => section.items).find(item => item[0] === 'Looking up a word')[1], /Remove from Lexicon, in red letters/);
});

test('wired: the button in the top bar of the library, the routes of this computer only, Save to Lexicon in the pop-up, Controls and the styles', () => {
  const html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs'), src = read('../src/renderer/src.js'), reader = read('../src/renderer/reader.js'), css = read('../src/renderer/style.css');
  const bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>')); assert.ok(bar.includes('id="lexicon-btn"') && bar.includes('id="lexicon-menu"') && bar.indexOf('id="lexicon-anchor"') < bar.indexOf('id="scan-btn"'), 'in the top bar of the library, before Scan library');
  assert.ok(!html.slice(html.indexOf('id="reader-backdrop"')).includes('id="lexicon-btn"'), 'not in the reader');
  assert.ok(html.includes('id="word-definition-save"'));
  for (const route of ["web.get('/api/lexicon'", "web.post('/api/lexicon'", "web.delete('/api/lexicon/:id'"]) assert.ok(main.includes(route), route);
  assert.equal((main.match(/The Lexicon is kept on the computer that runs Leaf/g) || []).length, 3, 'each route only answers this computer'); assert.ok(main.includes('lexicon.add(homeProfile, req.body)') && main.includes("'lexicon.json'"));
  assert.ok(src.includes("import { setupLexicon, loadLexicon, findBookFor } from './lexicon.js';") && src.includes('setupLexicon({toast,goTo:'));
  assert.ok(reader.includes("import { lexiconWords, lexiconKey, saveToLexicon, removeFromLexicon, lexiconEntryFrom, onLexiconChange } from './lexicon.js';") && reader.includes("$('word-definition-save').onclick=saveDefinitionToLexicon;") && reader.includes('syncLexiconButton();box.hidden=false'));
  assert.ok(css.includes('.lexicon-menu{position:absolute') && css.includes('.word-definition-save{'));
  const items = SECTIONS.find(section => section.heading === 'Annotating a Book').items, text = items.find(item => item[0] === 'The Lexicon')?.[1] || '';
  assert.match(text, /Go to word, at the right of a word, opens the book at the place where you found it and marks that very word/); assert.match(text, /next to Scan library and Settings/);
  const lexiconJs = read('../src/renderer/lexicon.js'); assert.ok(lexiconJs.includes("'Go to word'") && lexiconJs.includes('await goTo(entry)'), 'the button in the menu'); assert.ok(src.includes('goTo:async entry=>') && src.includes('await openReader(book);await goToLexiconWord(entry);'), 'the library opens the book, then the word');
  assert.ok(reader.includes('export async function goToLexiconWord(entry)') && reader.includes('paintHighlights(wrap,viewport,highlightItems(),number,colorHex)') && reader.includes('entry.bookId=found.bookId;entry.hostId=found.hostId;entry.place=found.place;') && reader.includes('async function lexiconPlaceHere()'), 'the reader keeps the place and shows it'); assert.match(text, /from A to Z/); assert.match(text, /Remove, clicked twice/); assert.match(items.find(item => item[0] === 'Looking up a word')[1], /Save to Lexicon/);
});
