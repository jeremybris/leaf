'use strict';
// The dictionary behind the pop-up that shows the definition of a word selected in a book. It reads Leaf's dictionary file (format.cjs; made from Open English WordNet):
// the header once, then the one bucket a word is in, so the file (about ten megabytes) is never held in memory. The file is found in the first of `files` that exists.
// A word is looked up as typed and, when it is not there, as the plain word it may be a form of (a possessive, a plural, a past tense...); an entry that only says "plural of dog" is followed to the entry of dog.
const fs = require('node:fs'), zlib = require('node:zlib');
const { MAGIC, BUCKETS, bucketOf, keyOf } = require('./format.cjs');

const MAX_PARTS = 6, MAX_SENSES = 12, CACHE = 12;
// The word as it can be looked up: no quotes or punctuation around it, curly apostrophes straight; null when it is not one word
function cleanWord(text) {
  const word = String(text ?? '').normalize('NFC').replace(/[‘’ʼ]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return word && word.length <= 60 && !/\s/.test(word) && /\p{L}/u.test(word) ? word : null;
}
// Other plain words a word may be a form of, nearest first (only tried when the word itself has no entry)
function stems(key) {
  const out = [], add = value => { if (value && value.length >= 2 && value !== key && !out.includes(value)) out.push(value); };
  if (/'s$/.test(key)) add(key.slice(0, -2)); if (/s'$/.test(key)) add(key.slice(0, -1));
  if (/ies$/.test(key)) add(key.slice(0, -3) + 'y'); if (/(?:ses|xes|zes|ches|shes)$/.test(key)) add(key.slice(0, -2)); if (/s$/.test(key) && !/ss$/.test(key)) add(key.slice(0, -1));
  if (/ied$/.test(key)) add(key.slice(0, -3) + 'y'); if (/ed$/.test(key)) { add(key.slice(0, -2)); add(key.slice(0, -1)); if (/([^aeiou])\1ed$/.test(key)) add(key.slice(0, -3)); }
  if (/ing$/.test(key)) { add(key.slice(0, -3)); add(key.slice(0, -3) + 'e'); if (/([^aeiou])\1ing$/.test(key)) add(key.slice(0, -4)); }
  if (/ier$|iest$/.test(key)) add(key.replace(/ier$|iest$/, 'y')); if (/(?:er|est)$/.test(key)) { add(key.replace(/(?:er|est)$/, '')); add(key.replace(/(?:er|est)$/, '') + 'e'); }
  if (/ly$/.test(key)) add(key.slice(0, -2)); if (/ily$/.test(key)) add(key.slice(0, -3) + 'y');
  return out;
}

function createDictionary({ files = [], log = () => {} } = {}) {
  let opened = null, header = null, dataStart = 0, failure = '', signature = '';   // opened: the path whose header was read; signature: its size and time, so that a file put in its place is read again
  const cache = new Map();
  const pathNow = () => files.find(file => { try { return fs.statSync(file).isFile(); } catch { return false; } }) || null;
  function open() {
    const file = pathNow();
    if (!file) { opened = null; header = null; cache.clear(); return null; }
    let now = ''; try { const info = fs.statSync(file); now = info.size + ':' + info.mtimeMs; } catch {}
    if (opened === file && header && now === signature) return file;
    cache.clear(); header = null; failure = ''; signature = now;
    try {
      const fd = fs.openSync(file, 'r');
      try {
        const start = Buffer.alloc(MAGIC.length + 4); fs.readSync(fd, start, 0, start.length, 0);
        if (start.subarray(0, MAGIC.length).toString('latin1') !== MAGIC) throw new Error('This is not a Leaf dictionary file.');
        const length = start.readUInt32LE(MAGIC.length); if (length < 2 || length > 16 * 1024 * 1024) throw new Error('The dictionary file is damaged.');
        const text = Buffer.alloc(length); fs.readSync(fd, text, 0, length, start.length); header = JSON.parse(text.toString('utf8')); dataStart = start.length + length;
        if (header.buckets !== BUCKETS || !Array.isArray(header.offsets) || header.offsets.length !== BUCKETS + 1) throw new Error('The dictionary file is not of this version of Leaf.');
      } finally { fs.closeSync(fd); }
      opened = file;
    } catch (error) { failure = String(error?.message || error); header = null; opened = null; log('dictionary: ' + failure); return null; }
    return file;
  }
  function bucket(index) {
    if (cache.has(index)) { const kept = cache.get(index); cache.delete(index); cache.set(index, kept); return kept; }
    const from = header.offsets[index], to = header.offsets[index + 1], size = to - from; let object = {};
    if (size > 0) {
      const fd = fs.openSync(opened, 'r');
      try { const data = Buffer.alloc(size); fs.readSync(fd, data, 0, size, dataStart + from); object = JSON.parse(zlib.gunzipSync(data).toString('utf8')); } finally { fs.closeSync(fd); }
    }
    cache.set(index, object); while (cache.size > CACHE) cache.delete(cache.keys().next().value);
    return object;
  }
  const variantsOf = key => { const list = bucket(bucketOf(key))[key]; return Array.isArray(list) ? list : null; };
  // the variant of a word to show: the very spelling typed, else the lowercase one, else the first
  const pick = (list, spelling) => list.find(item => item[0] === spelling) || list.find(item => item[0] === item[0].toLowerCase()) || list[0];
  const shape = variant => ({ word: variant[0], ipa: variant[1] || '', parts: variant[2].slice(0, MAX_PARTS).map(([pos, senses]) => ({ pos, senses: senses.slice(0, MAX_SENSES).map(([def, labels, example, base, similar]) => ({ def, labels, example, base, similar: similar || [] })) })) });
  // the word an entry is a form of: when it starts with "plural of dog" (or "alternative spelling of color"), else the first inflection ("simple past of see", "plural of ...") in any part of speech
  const INFLECTION = /^(?:plural|singular|present participle|past participle|simple past|past tense|past|third-person|comparative|superlative|gerund|inflection)\b/i;
  const formOf = entry => {
    const different = sense => sense && sense.base && sense.base.toLowerCase() !== entry.word.toLowerCase(), first = entry.parts[0]?.senses[0];
    if (different(first)) return { word: first.base, pos: entry.parts[0].pos };
    for (const part of entry.parts) for (const sense of part.senses) if (different(sense) && INFLECTION.test(sense.def)) return { word: sense.base, pos: part.pos };
    return null;
  };
  // (the meanings of the base word in the part of speech of the form come first: went -> the verb go, not the noun)
  const withPartFirst = (base, pos) => { if (!base || !pos) return base; const at = base.parts.findIndex(part => part.pos === pos); if (at > 0) base.parts = [base.parts[at], ...base.parts.filter((_, index) => index !== at)]; return base; };

  function status() {
    const file = open();
    return { installed: Boolean(file && header), error: !header ? failure : '', words: header?.words || 0, built: header?.built || '', source: header?.source || '', license: header?.license || '', bytes: file ? (() => { try { return fs.statSync(file).size; } catch { return 0; } })() : 0 };
  }
  function lookup(text) {
    const word = cleanWord(text); if (!word) return { ok: false, error: 'This is not a single word.' };
    if (!open() || !header) return { ok: true, installed: false, found: false, word };
    const typed = word, key = keyOf(typed); let list = null, via = '', spelling = typed;
    // a possessive (John's, the dogs') is the word it belongs to, unless it is a contraction of its own (it's, let's)
    const possessive = /'s$/.test(key) ? 2 : /s'$/.test(key) ? 1 : 0;
    if (possessive && key.length - possessive >= 2) {
      const own = variantsOf(key.slice(0, -possessive)), exact = variantsOf(key);
      if (own && !(exact && /^contraction/i.test(exact[0]?.[2]?.[0]?.[1]?.[0]?.[0] || ''))) { list = own; via = key.slice(0, -possessive); spelling = typed.slice(0, typed.length - possessive); }
    }
    if (!list) list = variantsOf(key);
    if (!list) for (const stem of stems(key)) { const found = variantsOf(stem); if (found) { list = found; via = stem; spelling = typed.slice(0, stem.length).toLowerCase() === stem ? typed.slice(0, stem.length) : stem; break; } }
    if (!list) return { ok: true, installed: true, found: false, word };
    const entry = shape(pick(list, spelling)); let base = null;
    const form = formOf(entry), target = form?.word;
    if (target) {   // "plural of dog": the entry of dog follows
      let baseList = variantsOf(keyOf(target));
      if (!baseList) for (const piece of target.split(/\s+(?:and|or)\s+|[\s\/,;]+/)) { baseList = piece ? variantsOf(keyOf(piece)) : null; if (baseList) break; }   // ("good and well": the first of them)
      if (baseList) base = withPartFirst(shape(pick(baseList, target)), form.pos);
    }
    return { ok: true, installed: true, found: true, word, entry, base, via, source: 'Open English WordNet' };
  }
  // Whether a word is in the dictionary at all (as typed, or as a form of a word): a yes or no, for telling the words of English from names (1.9.78).
  function known(text) {
    const word = cleanWord(text); if (!word || !open() || !header) return false;
    const key = keyOf(word); if (variantsOf(key)) return true;
    for (const stem of stems(key)) if (variantsOf(stem)) return true;
    return false;
  }
  return { lookup, known, status, close() { cache.clear(); header = null; opened = null; } };
}
module.exports = { createDictionary, cleanWord, stems };
