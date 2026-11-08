'use strict';
// Makes Leaf's dictionary file from Open English WordNet (https://github.com/globalwordnet/english-wordnet, CC BY 4.0): the WN-LMF XML of a release, english-wordnet-2025.xml or the .xml.gz as it is released.
// usage: node scripts/build-dictionary.cjs <english-wordnet-2025.xml[.gz]> <leaf-dictionary.dat>
// Words kept: the single words (phrases are left out) with their meanings, an example, the synonyms, a pronunciation and the irregular forms (src/main/dictionary/wordnet.cjs); packed in buckets (format.cjs).
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { MAGIC, BUCKETS, MAX_SENSES_PER_WORD, bucketOf } = require('../src/main/dictionary/format.cjs');
const { parseWordNet, POS_ORDER } = require('../src/main/dictionary/wordnet.cjs');

async function build(input, output, { log = console.log, source = 'Open English WordNet', license = 'CC BY 4.0 (Open English WordNet)', edition = '' } = {}) {
  const started = Date.now(); let raw = fs.readFileSync(input); if (raw[0] === 0x1f && raw[1] === 0x8b) raw = zlib.gunzipSync(raw);
  const xml = raw.toString('utf8'); raw = null;
  const version = edition || (/<Lexicon\b[^>]*\sversion="([^"]*)"/.exec(xml)?.[1] ?? '');
  const entries = parseWordNet(xml); log('read ' + entries.length + ' entries; packing…');
  const tables = Array.from({ length: BUCKETS }, () => new Map());
  for (const { key, spelling, pos, ipa, senses } of entries) {
    const table = tables[bucketOf(key)]; let list = table.get(key); if (!list) { list = []; table.set(key, list); }
    let variant = list.find(item => item[0] === spelling); if (!variant) { variant = [spelling, '', []]; list.push(variant); }
    if (!variant[1] && ipa) variant[1] = ipa;
    let part = variant[2].find(item => item[0] === pos); if (!part) { part = [pos, []]; variant[2].push(part); }
    for (const sense of senses) if (variant[2].reduce((sum, item) => sum + item[1].length, 0) < MAX_SENSES_PER_WORD && !part[1].some(old => old[0] === sense[0])) { if (sense[3]) part[1].unshift(sense); else part[1].push(sense); }   // (a form of another word comes first, so that it is not cut off)
  }
  const packed = [], offsets = [0]; let words = 0, variants = 0, senses = 0, bytes = 0;
  const order = pos => { const at = POS_ORDER.indexOf(pos); return at < 0 ? POS_ORDER.length : at; };
  for (const table of tables) {
    const object = {};
    for (const [key, list] of table) { for (const variant of list) variant[2].sort((a, b) => order(a[0]) - order(b[0])); object[key] = list; words++; variants += list.length; for (const variant of list) for (const part of variant[2]) senses += part[1].length; }
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(object), 'utf8'), { level: 9 }); packed.push(gz); bytes += gz.length; offsets.push(bytes);
  }
  const header = Buffer.from(JSON.stringify({ format: 2, buckets: BUCKETS, offsets, words, variants, senses, built: new Date().toISOString().slice(0, 10), source: source + (version ? ' ' + version : ''), license }), 'utf8'), length = Buffer.alloc(4); length.writeUInt32LE(header.length);
  fs.mkdirSync(path.dirname(output), { recursive: true }); const temporary = output + '.part';
  fs.writeFileSync(temporary, Buffer.concat([Buffer.from(MAGIC, 'latin1'), length, header, ...packed])); fs.renameSync(temporary, output);
  const stats = { entries: entries.length, words, variants, senses, bytes: fs.statSync(output).size, seconds: Math.round((Date.now() - started) / 1000) };
  log('done: ' + JSON.stringify(stats)); return stats;
}
module.exports = { build };
if (require.main === module) {
  const files = process.argv.slice(2).filter(item => !item.startsWith('--'));
  if (files.length < 2) { console.error('usage: node scripts/build-dictionary.cjs <english-wordnet-2025.xml[.gz]> <leaf-dictionary.dat>'); process.exit(2); }
  build(files[0], files[1]).catch(error => { console.error(error); process.exit(1); });
}
