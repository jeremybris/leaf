import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { hashOf, bucketOf, keyOf, BUCKETS } = require('../src/main/dictionary/format.cjs');
const { parseWordNet } = require('../src/main/dictionary/wordnet.cjs');
const { createDictionary, cleanWord, stems } = require('../src/main/dictionary/lookup.cjs');
const { build } = require('../scripts/build-dictionary.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

// a small WN-LMF file: the shape of english-wordnet-2025.xml (entries with senses, irregular forms, pronunciations; synsets with members, a definition and examples)
const entry = (id, word, pos, senses, inner = '', forms = []) => `    <LexicalEntry id="oewn-${id}">\n      <Lemma writtenForm="${word}" partOfSpeech="${pos}"${inner ? '>' + inner + '</Lemma>' : '/>'}\n${forms.map(form => `      <Form writtenForm="${form}"/>\n`).join('')}${senses.map(synset => `      <Sense id="oewn-${id}__${synset}" synset="oewn-${synset}">\n        <SenseRelation relType="antonym" target="oewn-x__1.00.00.."/>\n      </Sense>\n`).join('')}    </LexicalEntry>\n`;
const synset = (id, pos, members, definition, examples = []) => `    <Synset id="oewn-${id}" ili="i1" members="${members.join(' ')}" partOfSpeech="${pos}" lexfile="noun.animal">\n      <Definition>${definition}</Definition>\n      <SynsetRelation relType="hypernym" target="oewn-00000001-n"/>\n${examples.map(text => `      <Example>${text}</Example>\n`).join('')}    </Synset>\n`;
const US = '<Pronunciation variety="GB">dɒɡ</Pronunciation><Pronunciation variety="US">dɔɡ</Pronunciation>';
const XML = `<?xml version="1.0" encoding="UTF-8"?>\n<LexicalResource xmlns:dc="https://globalwordnet.github.io/schemas/dc/">\n  <Lexicon id="oewn" label="Open English Wordnet" language="en" version="2025" license="https://creativecommons.org/licenses/by/4.0">\n` + [
  entry('dog-n', 'dog', 'n', ['01-n', '02-n'], US), entry('canis-n', 'domestic dog', 'n', ['01-n']), entry('hound-n', 'hound', 'n', ['01-n']),
  entry('go-v', 'go', 'v', ['03-v'], '<Pronunciation>ɡoʊ</Pronunciation>', ['gone', 'went', 'going']), entry('mouse-n', 'mouse', 'n', ['04-n'], '', ['mice']),
  entry('saw-n', 'saw', 'n', ['05-n']), entry('see-v', 'see', 'v', ['06-v'], '', ['saw', 'seen']),
  entry('good-a', 'good', 'a', ['07-a'], '', ['better', 'best']), entry('Polish-a', 'Polish', 'a', ['08-a']), entry('polish-v', 'polish', 'v', ['09-v']),
  entry('hot_dog-n', 'hot dog', 'n', ['10-n']), entry('quote-n', 'quote', 'n', ['11-n']), entry('quote-v', 'quote', 'v', ['12-v']),
  entry('john-n', 'john', 'n', ['13-n']), entry('John-n', 'John', 'n', ['14-n']), entry('caf-n', 'café', 'n', ['15-n']), entry('amp-n', 'R&amp;B', 'n', ['16-n']), entry('0-n', '123', 'n', ['16-n']),
  entry('empty-a', 'empty', 'a', ['99-a']), entry('run-v', 'run', 'v', ['17-v'], '', ['ran', 'running']), entry('run-n', 'run', 'n', ['18-n']), entry('running-a', 'running', 'a', ['19-a']),
].join('') + [
  synset('01-n', 'n', ['oewn-dog-n', 'oewn-canis-n', 'oewn-hound-n'], 'a member of the genus Canis', ['the dog barked all night', 'a second example']), synset('02-n', 'n', ['oewn-dog-n'], 'a dull unattractive unpleasant girl or woman'),
  synset('03-v', 'v', ['oewn-go-v'], 'change location; move, travel, or proceed', ['How fast does your new car go?']), synset('04-n', 'n', ['oewn-mouse-n'], 'any of numerous small rodents'), synset('05-n', 'n', ['oewn-saw-n'], 'hand tool having a toothed blade'),
  synset('06-v', 'v', ['oewn-see-v'], 'perceive by sight'), synset('07-a', 'a', ['oewn-good-a'], 'having desirable or positive qualities'), synset('08-a', 's', ['oewn-Polish-a'], 'of or relating to Poland'), synset('09-v', 'v', ['oewn-polish-v'], 'make smooth and shiny'),
  synset('10-n', 'n', ['oewn-hot_dog-n'], 'a frankfurter in a bun'), synset('11-n', 'n', ['oewn-quote-n'], 'a passage that is quoted'), synset('12-v', 'v', ['oewn-quote-v'], 'repeat a passage from'), synset('13-n', 'n', ['oewn-john-n'], 'a room equipped with a toilet'),
  synset('14-n', 'n', ['oewn-John-n'], 'a male given name'), synset('15-n', 'n', ['oewn-caf-n'], 'a small restaurant'), synset('16-n', 'n', ['oewn-amp-n', 'oewn-0-n'], 'rhythm &amp; blues &#x2014; a style &quot;of&quot; music'), synset('17-v', 'v', ['oewn-run-v'], 'move fast by using one&apos;s feet'),
  synset('18-n', 'n', ['oewn-run-n'], 'the act of running'), synset('19-a', 'a', ['oewn-running-a'], 'in motion'),
].join('') + '  </Lexicon>\n</LexicalResource>\n';

function made(xml = XML, gz = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-dict-test-')), input = path.join(dir, gz ? 'in.xml.gz' : 'in.xml'), output = path.join(dir, 'out', 'leaf-dictionary.dat');
  fs.writeFileSync(input, gz ? zlib.gzipSync(Buffer.from(xml, 'utf8')) : xml); return build(input, output, { log() {} }).then(stats => ({ dir, output, stats }));
}

test('WordNet is made compact: single words only, the meanings in WordNet order with an example and the synonyms, the US pronunciation, irregular forms as entries that name their word', () => {
  const entries = parseWordNet(XML), dog = entries.find(item => item.key === 'dog');
  assert.equal(dog.pos, 'noun'); assert.equal(dog.ipa, 'dɔɡ', 'the US pronunciation first'); assert.equal(dog.senses.length, 2);
  assert.deepEqual(dog.senses[0], ['a member of the genus Canis', '', 'the dog barked all night', '', ['domestic dog', 'hound']], 'the first example, and the synonyms without the word itself');
  assert.deepEqual(dog.senses[1].slice(2), ['', '', []]);
  assert.equal(entries.find(item => item.key === 'go').ipa, 'ɡoʊ', 'a pronunciation without a variety');
  assert.equal(entries.find(item => item.key === 'domestic dog'), undefined, 'a phrase is left out'); assert.equal(entries.find(item => item.key === 'hot dog'), undefined);
  assert.equal(entries.find(item => item.key === '123'), undefined, 'a word needs a letter'); assert.equal(entries.find(item => item.key === 'r&b').spelling, 'R&B', 'XML entities are decoded');
  assert.equal(entries.find(item => item.key === 'r&b').senses[0][0], 'rhythm & blues — a style "of" music');
  const went = entries.find(item => item.key === 'went'); assert.deepEqual([went.pos, went.senses[0][0], went.senses[0][3]], ['verb', 'past tense or past participle of go', 'go']);
  assert.equal(entries.find(item => item.key === 'mice').senses[0][0], 'plural of mouse'); assert.equal(entries.find(item => item.key === 'going').senses[0][0], 'present participle of go'); assert.equal(entries.find(item => item.key === 'better').senses[0][0], 'comparative of good'); assert.equal(entries.find(item => item.key === 'best').senses[0][0], 'superlative of good');
  assert.equal(entries.find(item => item.key === 'empty'), undefined, 'a meaning WordNet does not define is no entry'); assert.equal(entries.find(item => item.key === 'polish' && item.pos === 'adjective').spelling, 'Polish');
  assert.equal(keyOf('Don’T'), "don't"); assert.equal(keyOf('CAFÉ'), 'café'); assert.ok(bucketOf('dog') >= 0 && bucketOf('dog') < BUCKETS); assert.equal(hashOf('abc'), hashOf('abc')); assert.notEqual(hashOf('abc'), hashOf('abd'));
});

test('the builder packs the dictionary file (also from a .xml.gz) and the reader finds words in it: spelling variants, forms, words that are not there, no file, a file of another kind', async () => {
  for (const gz of [false, true]) {
    const { dir, output, stats } = await made(XML, gz); try {
      assert.ok(stats.words >= 20 && stats.bytes > 100);
      const dictionary = createDictionary({ files: [path.join(dir, 'nowhere.dat'), output] }), status = dictionary.status(); assert.equal(status.installed, true); assert.equal(status.words, stats.words); assert.match(status.license, /CC BY 4\.0/); assert.match(status.source, /Open English WordNet 2025/);
      const dog = dictionary.lookup('dog'); assert.equal(dog.found, true); assert.equal(dog.entry.ipa, 'dɔɡ'); assert.equal(dog.entry.parts[0].pos, 'noun'); assert.equal(dog.entry.parts[0].senses.length, 2); assert.deepEqual(dog.entry.parts[0].senses[0].similar, ['domestic dog', 'hound']); assert.equal(dog.base, null); assert.equal(dog.source, 'Open English WordNet');
      assert.equal(dictionary.lookup('DOG').entry.word, 'dog'); assert.equal(dictionary.lookup('“dog,”').entry.word, 'dog', 'quotes and punctuation around the word are ignored');
      assert.equal(dictionary.lookup('Polish').entry.parts[0].pos, 'adjective', 'the very spelling typed comes first'); assert.equal(dictionary.lookup('polish').entry.parts[0].pos, 'verb'); assert.equal(dictionary.lookup('POLISH').entry.word, 'polish', 'else the lowercase one');
      const went = dictionary.lookup('went'); assert.equal(went.entry.parts[0].senses[0].base, 'go'); assert.equal(went.base.word, 'go', 'an irregular form follows to the word it comes from'); assert.equal(went.base.parts[0].pos, 'verb');
      const mice = dictionary.lookup('mice'); assert.equal(mice.base.word, 'mouse'); assert.match(mice.entry.parts[0].senses[0].def, /^plural of mouse/);
      const saw = dictionary.lookup('saw'); assert.equal(saw.entry.parts[0].pos, 'noun', 'its own meanings stay'); assert.equal(saw.entry.parts[1].senses[0].def, 'past tense or past participle of see', 'the form comes first in its part of speech'); assert.equal(saw.base.word, 'see');
      const running = dictionary.lookup('running'); assert.equal(running.base.word, 'run'); assert.equal(running.base.parts[0].pos, 'verb', 'the base word shows the part of speech of the form first, not its noun'); assert.equal(running.entry.parts.length, 2);
      const quoted = dictionary.lookup('quoted'); assert.equal(quoted.found, true); assert.equal(quoted.via, 'quote'); assert.equal(quoted.word, 'quoted'); assert.equal(dictionary.lookup("quote's").via, 'quote');
      assert.equal(dictionary.lookup('Café').entry.word, 'café'); assert.equal(dictionary.lookup('xyzzy').found, false); assert.equal(dictionary.lookup('xyzzy').installed, true); assert.equal(dictionary.lookup('hot dog').ok, false); assert.equal(dictionary.lookup('').ok, false); assert.equal(dictionary.lookup('!!!').ok, false);
      const none = createDictionary({ files: [path.join(dir, 'nowhere.dat')] }); assert.deepEqual([none.status().installed, none.lookup('dog').installed, none.lookup('dog').found], [false, false, false]);
      fs.writeFileSync(path.join(dir, 'bad.dat'), 'not a dictionary at all'); const bad = createDictionary({ files: [path.join(dir, 'bad.dat')] }); assert.equal(bad.status().installed, false); assert.match(bad.status().error, /not a Leaf dictionary/); assert.equal(bad.lookup('dog').installed, false);
      fs.writeFileSync(path.join(dir, 'old.dat'), 'LEAFDICT1\n' + 'x'.repeat(40)); const old = createDictionary({ files: [path.join(dir, 'old.dat')] }); assert.equal(old.status().installed, false, 'the Wiktionary file of 1.9.59 is not read');
      dictionary.close();
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test('the simple word forms tried when a word has no entry; a word is cleaned of what is around it', () => {
  assert.ok(stems('cities').includes('city') && stems('boxes').includes('box') && stems('dogs').includes('dog') && stems('jumped').includes('jump') && stems('liked').includes('like') && stems('stopped').includes('stop') && stems('making').includes('make') && stems('running').includes('run') && stems('happier').includes('happy') && stems('quickly').includes('quick') && stems('happily').includes('happy'));
  assert.deepEqual(stems('a'), []); assert.equal(cleanWord('  “Hello,”  '), 'Hello'); assert.equal(cleanWord("don’t"), "don't"); assert.equal(cleanWord('well-known'), 'well-known'); assert.equal(cleanWord('two words'), null); assert.equal(cleanWord('123'), null); assert.equal(cleanWord('x'.repeat(61)), null); assert.equal(cleanWord(null), null);
});

test('possessives and forms: a capitalised name keeps its capital, a possessive is its word, a form in a later part of speech still shows its word', async () => {
  const { dir, output } = await made(); try {
    const dictionary = createDictionary({ files: [output] });
    for (const typed of ["John's", 'John’s']) { const answer = dictionary.lookup(typed); assert.equal(answer.entry.word, 'John', typed + ': a capitalised name keeps its capital'); assert.equal(answer.via, 'john'); assert.equal(answer.entry.parts[0].senses[0].def, 'a male given name'); }
    assert.equal(dictionary.lookup("john's").entry.word, 'john'); assert.equal(dictionary.lookup('better').base?.word, 'good', 'a comparative follows to its word'); assert.equal(dictionary.lookup('seen').base?.word, 'see'); assert.equal(dictionary.lookup('gone').base?.word, 'go');
    dictionary.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the reader: a single selected word opens the pop-up from the selection menu; two words do not; the pop-up is closed with the menu and not by a press inside it; similar words are shown; the Controls text and the route are there', () => {
  const reader = read('../src/renderer/reader.js'), html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs'), controls = read('../src/main/controls.cjs');
  const source = /function selectedSingleWord\(text\)\{[\s\S]*?\n\}/.exec(reader)?.[0]; assert.ok(source, 'the function is in the reader'); const selectedSingleWord = new Function(source + '; return selectedSingleWord;')();
  assert.equal(selectedSingleWord('serendipity'), 'serendipity'); assert.equal(selectedSingleWord('  “serendipity,” '), 'serendipity'); assert.equal(selectedSingleWord("don't"), "don't"); assert.equal(selectedSingleWord('well-known'), 'well-known'); assert.equal(selectedSingleWord('two words'), ''); assert.equal(selectedSingleWord('a\nb'), ''); assert.equal(selectedSingleWord('1984'), ''); assert.equal(selectedSingleWord(''), ''); assert.equal(selectedSingleWord('naïve'), 'naïve'); assert.equal(selectedSingleWord('日本語'), '日本語');
  assert.ok(reader.includes("menu.style.top=Math.round(top)+'px';defineSelectedWord(rect);}") && reader.includes('selectionMenu=null;hideWordDefinition();}'), 'the pop-up opens and closes with the selection menu');
  assert.ok(reader.includes("closest?.('#selection-menu, #word-definition')"), 'a press inside the pop-up (the scroll, Show more) does not close it');
  assert.ok(reader.includes("fetch('/api/dictionary/lookup?word='+encodeURIComponent(word))") && main.includes("web.get('/api/dictionary/lookup'") && main.includes("web.get('/api/dictionary/status'"));
  assert.ok(reader.includes("'Similar: '+sense.similar.join(', ')") && !reader.includes('Open English WordNet (CC BY 4.0)') && /Open English WordNet/.test(read('../THIRD-PARTY-NOTICES.md')), 'the synonyms are shown; the credit is in the notices, not under the definition');
  for (const id of ['word-definition', 'word-definition-word', 'word-definition-ipa', 'word-definition-close', 'word-definition-body', 'word-definition-foot']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(controls, /\['Looking Up a Word', 'Select \(highlight\) just one word/);
});

test('a word selected only in part defines the whole word (the text around the selection is looked at); a phrase, a hyphen or a number does not; the blanks at the ends of a selection do not glue the next word on', () => {
  const reader = read('../src/renderer/reader.js'), pick = name => new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}').exec(reader)?.[0];
  const whole = new Function(pick('selectedSingleWord') + '\n' + pick('wholeSelectedWord') + '; return wholeSelectedWord;')();
  assert.equal(whole('erendipit', { before: 'Finding s', after: 'y is a pleasure' }), 'serendipity'); assert.equal(whole('serendipity', { before: 'Finding ', after: ' is' }), 'serendipity'); assert.equal(whole('ing', { before: 'it was runn', after: ' fast' }), 'running');
  assert.equal(whole('known', { before: 'a well-', after: ' fact' }), 'known', 'a hyphen ends the word'); assert.equal(whole('don', { before: 'I ', after: "'t go" }), "don't"); assert.equal(whole('“serendipity,”', { before: 'x ', after: ' y' }), 'serendipity');
  assert.equal(whole('two words', { before: 'a', after: 'b' }), ''); assert.equal(whole('serendipity', null), 'serendipity'); assert.equal(whole('', { before: 'a', after: 'b' }), ''); assert.equal(whole('12', { before: '3', after: '4' }), '');
  assert.ok(reader.includes("captureTextSelection(cfi,'epub',text,null,range&&frame?selectionRectIn(frame,range):null,0,aroundRange(range))") && reader.includes("'foliate',text,index,range&&frame?selectionRectIn(frame,range):null,0,aroundRange(range))") && reader.includes('page,aroundText(model.text,offsets.start,offsets.end))'), 'every kind of book hands the text around the selection over');
  const aroundText = new Function(/function aroundText\(full,start,end\)\{[\s\S]*?\n\}/.exec(reader)?.[0] + '; return aroundText;')();
  assert.deepEqual(aroundText('say hello world and more', 4, 10), { before: 'say ', after: ' world and more' }, 'a double click that took the space after the word: the blank is not part of the word'); assert.deepEqual(aroundText('say  hello', 3, 10), { before: 'say  ', after: '' });
});

test('the dictionary comes with the installer and nothing of Wiktionary is left: extraResources, the program file, no download, no settings block, an old data-folder copy taken away, the credit', () => {
  const pkg = JSON.parse(read('../package.json')), main = read('../src/main/main.cjs'), html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), notices = read('../THIRD-PARTY-NOTICES.md'), readme = read('../docs/DETAILS.md'), controls = read('../src/main/controls.cjs');
  const bundled = pkg.build.extraResources.find(item => item.from === 'dictionary');
  assert.ok(bundled && bundled.to === 'dictionary' && bundled.filter.includes('leaf-dictionary.dat'), 'build.extraResources carries dictionary/leaf-dictionary.dat to resources/dictionary');
  assert.ok(main.includes("path.join(process.resourcesPath || '', 'dictionary', 'leaf-dictionary.dat')") && main.includes('LEAF_DICTIONARY_BUNDLE') && main.includes("fs.rmSync(path.join(app.getPath('userData'), 'dictionary')"), 'the file of the program; the Wiktionary copy of 1.9.59 is taken away');
  assert.ok(!fs.existsSync(new URL('../src/main/dictionary/install.cjs', import.meta.url)) && !fs.existsSync(new URL('../src/renderer/dictionary-settings.js', import.meta.url)), 'no installer, no settings code');
  for (const route of ["web.post('/api/dictionary/download'", "web.delete('/api/dictionary'"]) assert.ok(!main.includes(route), route);
  assert.ok(!main.includes('releases/download/v1.9.59') && !html.includes('settings-dictionary') && !src.includes('dictionarySettings') && !src.includes('dictionary-settings'));
  assert.ok(/Open English WordNet/.test(notices) && /CC BY 4\.0/.test(notices) && !/Wiktionary/.test(notices) && /Open English WordNet/.test(readme) && /Open English WordNet/.test(controls));
  assert.ok(read('../scripts/build-dictionary.cjs').includes('english-wordnet'));
});
