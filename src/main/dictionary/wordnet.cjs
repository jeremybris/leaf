'use strict';
// Open English WordNet (the WN-LMF XML of https://github.com/globalwordnet/english-wordnet, CC BY 4.0) -> the compact entries of Leaf's dictionary file (format.cjs).
// Kept: the single words (phrases are left out) with their meanings in the order WordNet gives them, one example, the synonyms of each meaning, a pronunciation, and the irregular forms
// (went, mice, better...) as entries that only say which word they are a form of. Left out: every relation between meanings (hypernyms, antonyms...), sense keys, subcategorisation.
const { keyOf, MAX_SENSES_PER_POS } = require('./format.cjs');

const POS = { n: 'noun', v: 'verb', a: 'adjective', s: 'adjective', r: 'adverb' };
const POS_ORDER = ['noun', 'verb', 'adjective', 'adverb'];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = text => String(text ?? '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITIES[name] ?? all));
const attribute = (tag, name) => { const match = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(tag); return match ? decode(match[1]) : ''; };
const textOf = (body, tag) => { const match = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(body); return match ? decode(match[1]).replace(/\s+/g, ' ').trim() : ''; };
const isWord = text => text && !/\s/.test(text) && text.length <= 60 && /\p{L}/u.test(text);

// The form of a word that is only a form of its lemma: what to tell about it
function formKind(pos, form, lemma) {
  const word = form.toLowerCase();
  if (pos === 'noun') return 'plural of';
  if (pos === 'verb') return /ing$/.test(word) ? 'present participle of' : /[^s]s$/.test(word) && word !== lemma.toLowerCase() ? 'third-person singular of' : 'past tense or past participle of';
  if (/er$/.test(word)) return 'comparative of'; if (/est$/.test(word)) return 'superlative of';
  return 'inflection of';
}

// xml: the text of the file -> [{ key, spelling, pos, ipa, senses: [[definition, '', example, base, [similar words]]] }]
function parseWordNet(xml) {
  const synsets = new Map(), lemmas = new Map(), entries = [];
  for (const chunk of String(xml).split('<Synset ').slice(1)) {
    const tag = chunk.slice(0, chunk.indexOf('>')), body = chunk.slice(chunk.indexOf('>') + 1, chunk.indexOf('</Synset>') >= 0 ? chunk.indexOf('</Synset>') : undefined);
    synsets.set(attribute(tag, 'id'), { members: attribute(tag, 'members').split(/\s+/).filter(Boolean), definition: textOf(body, 'Definition'), example: textOf(body, 'Example') });
  }
  const entryChunks = String(xml).split('<LexicalEntry ').slice(1).map(chunk => chunk.slice(0, chunk.indexOf('</LexicalEntry>') >= 0 ? chunk.indexOf('</LexicalEntry>') : undefined));
  for (const chunk of entryChunks) { const lemma = /<Lemma\b[^>]*>/.exec(chunk); if (lemma) lemmas.set(attribute(chunk.slice(0, chunk.indexOf('>')), 'id'), attribute(lemma[0], 'writtenForm')); }
  for (const chunk of entryChunks) {
    const lemmaTag = /<Lemma\b[^>]*>/.exec(chunk); if (!lemmaTag) continue;
    const spelling = attribute(lemmaTag[0], 'writtenForm').normalize('NFC'), pos = POS[attribute(lemmaTag[0], 'partOfSpeech')]; if (!pos || !isWord(spelling)) continue;
    const pronunciations = [...chunk.matchAll(/<Pronunciation\b([^>]*)>([^<]*)<\/Pronunciation>/g)].map(match => ({ variety: attribute(match[0], 'variety'), text: decode(match[2]).trim() })).filter(item => item.text);
    const spoken = pronunciations.find(item => item.variety === 'US') || pronunciations.find(item => !item.variety) || pronunciations.find(item => item.variety === 'GB') || pronunciations[0];
    const id = attribute(chunk.slice(0, chunk.indexOf('>')), 'id'), senses = [];
    for (const sense of chunk.matchAll(/<Sense\b[^>]*>/g)) {
      const synset = synsets.get(attribute(sense[0], 'synset')); if (!synset || !synset.definition) continue;
      const similar = []; for (const member of synset.members) { const name = lemmas.get(member); if (name && member !== id && name.toLowerCase() !== spelling.toLowerCase() && !similar.includes(name)) similar.push(name); }
      senses.push([synset.definition.slice(0, 400), '', synset.example && synset.example.length <= 160 ? synset.example : '', '', similar.slice(0, 4)]);
      if (senses.length >= MAX_SENSES_PER_POS) break;
    }
    if (senses.length) entries.push({ key: keyOf(spelling), spelling, pos, ipa: spoken ? spoken.text.slice(0, 60) : '', senses });
    for (const form of chunk.matchAll(/<Form\b[^>]*\/?>/g)) {
      const written = attribute(form[0], 'writtenForm').normalize('NFC'); if (!isWord(written) || keyOf(written) === keyOf(spelling)) continue;
      entries.push({ key: keyOf(written), spelling: written, pos, ipa: '', senses: [[formKind(pos, written, spelling) + ' ' + spelling, '', '', spelling, []]] });
    }
  }
  return entries;
}
module.exports = { parseWordNet, POS_ORDER };
