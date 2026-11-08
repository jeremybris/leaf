// Cutting a long text into parts a language model can read in one go. Parts end at paragraph ends when they
// can, at sentence ends otherwise, and a run of text with no sentence end at all is cut by words. `measure`
// counts the tokens of a piece of text (the model's own tokenizer); `limit` is the most a part may hold.

const { splitSentences } = require('./extractive.cjs');

function splitIntoChunks(text, measure, limit) {
  const clean = String(text || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  if (measure(clean) <= limit) return [clean];
  const chunks = [];
  let current = '';
  const flush = () => { if (current.trim()) chunks.push(current.trim()); current = ''; };
  const add = (piece, separator) => {
    const candidate = current ? current + separator + piece : piece;
    if (measure(candidate) <= limit) { current = candidate; return; }
    flush();
    if (measure(piece) <= limit) { current = piece; return; }
    // One paragraph too long for a part: by sentences, then by words.
    for (const sentence of pieces(piece, measure, limit)) {
      const joined = current ? current + ' ' + sentence : sentence;
      if (measure(joined) <= limit) current = joined; else { flush(); current = sentence; }
    }
  };
  for (const paragraph of clean.split(/\n\s*\n/)) add(paragraph.trim(), '\n\n');
  flush();
  return chunks;
}

function pieces(paragraph, measure, limit) {
  const sentences = splitSentences(paragraph).map(sentence => sentence.text);
  const out = [];
  for (const sentence of sentences.length ? sentences : [paragraph]) {
    if (measure(sentence) <= limit) { out.push(sentence); continue; }
    let run = '';
    for (const word of sentence.split(/\s+/)) {
      const candidate = run ? run + ' ' + word : word;
      if (measure(candidate) <= limit) run = candidate; else { if (run) out.push(run); run = word; }
    }
    if (run) out.push(run);
  }
  return out;
}

module.exports = { splitIntoChunks };
