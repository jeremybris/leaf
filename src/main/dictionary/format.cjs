'use strict';
// The dictionary file of Leaf (made by scripts/build-dictionary.cjs from Open English WordNet, wordnet.cjs) and the little that the builder and the reader share.
//
//   "LEAFDICT2\n" | header length (4 bytes, little endian) | header (JSON) | the buckets (gzip) one after the other
//
// The words are shared out into BUCKETS buckets by a hash of the lowercase word; a bucket is one gzip of a JSON object { key: [variant...] } where a variant is [spelling, pronunciation, [[part of speech, [sense...]]...]]
// and a sense is [definition, labels, example, base word (when the entry is only a form of another word), similar words]. A lookup reads the header once and then one bucket, so the file is never held in memory as a whole.
const MAGIC = 'LEAFDICT2\n', BUCKETS = 128, MAX_SENSES_PER_POS = 12, MAX_SENSES_PER_WORD = 40;

// 32-bit FNV-1a of the UTF-8 bytes of the key
function hashOf(key) {
  let hash = 0x811c9dc5; const bytes = Buffer.from(String(key), 'utf8');
  for (const byte of bytes) { hash ^= byte; hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash >>> 0;
}
const bucketOf = key => hashOf(key) % BUCKETS;
// What a word is looked up by: Unicode-composed, lowercase, curly apostrophes straight
const keyOf = word => String(word ?? '').normalize('NFC').replace(/[‘’ʼ]/g, "'").toLowerCase();
module.exports = { MAGIC, BUCKETS, MAX_SENSES_PER_WORD, MAX_SENSES_PER_POS, hashOf, bucketOf, keyOf };
