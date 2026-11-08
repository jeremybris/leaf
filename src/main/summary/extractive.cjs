// A summary made from the text itself, without a language model: the sentences that carry the most of the
// text's own vocabulary, in the order they were written. It is what Leaf shows when no local language model
// is downloaded, and it is instant.
//
// Scoring: every word that is not a stop word counts once per sentence it appears in, weighted by how often
// it appears in the whole text (a sentence full of the text's recurring words is about what the text is about).
// The score is divided by a soft length so long sentences do not win by size alone; sentences that open a
// paragraph get a small bonus, as topic sentences do; very short fragments and lines of numbers are left out.

const STOP_WORDS = new Set(('a an the and or but if then else when while of at by for with about against between into through during before after above below ' +
  'to from up down in out on off over under again further once here there why how all any both each few more most other some such no nor not only own same so than too very ' +
  'can will just should now is are was were be been being have has had having do does did doing i me my myself we our ours ourselves you your yours yourself yourselves ' +
  'he him his himself she her hers herself it its itself they them their theirs themselves what which who whom this that these those am would could might must shall may ' +
  'also said says say one two three many much well like get got go went come came made make makes still even back much very upon unto thy thou thee ye').split(/\s+/));

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

function words(text) { return (String(text || '').toLowerCase().match(WORD) || []).map(word => word.replace(/^['’-]+|['’-]+$/g, '')).filter(word => word.length > 1); }

// Sentences, with the paragraph each belongs to. A paragraph is a blank line or a line break after a sentence end.
function splitSentences(text) {
  const paragraphs = String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n|\n(?=\s*[A-Z"“(\[])/).map(part => part.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sentences = [];
  paragraphs.forEach((paragraph, paragraphIndex) => {
    const parts = paragraph.match(/[^.!?…]+(?:[.!?…]+["”’')\]]*|$)/g) || [paragraph];
    let first = true;
    for (const raw of parts) {
      const sentence = raw.trim();
      if (!sentence) continue;
      sentences.push({ text: sentence, paragraph: paragraphIndex, first });
      first = false;
    }
  });
  return sentences;
}

// How many sentences a summary of a text this long should have.
function sentenceBudget(count, kind) {
  const base = kind === 'chapter' ? 10 : kind === 'section' ? 8 : 5;
  return Math.max(1, Math.min(base, Math.ceil(count * 0.3)));
}

// The summary: an opening line or two (the sentences that say the most), then the takeaways (the rest of the chosen
// sentences, in reading order). Returns null when there is nothing to summarize.
function summarizeExtractively(text, { kind = 'page' } = {}) {
  const sentences = splitSentences(text);
  const scored = sentences.map((sentence, index) => ({ ...sentence, index, words: words(sentence.text).filter(word => !STOP_WORDS.has(word)) }))
    .filter(sentence => sentence.text.length <= 600 && !/^[\d\s.,;:%$€£-]+$/.test(sentence.text));
  // Sentences with a few words of their own; when the text is made of short lines (a comic's lettering, a list), of two.
  let usable = scored.filter(sentence => sentence.words.length >= 4);
  if (usable.length < 2) usable = scored.filter(sentence => sentence.words.length >= 2);
  if (!usable.length) return null;
  // A short text (a comic page, a caption) is its own summary: all of it, in order.
  if (words(text).length < 60) return { lead: usable.map(sentence => sentence.text).join(' '), takeaways: [], sentences: usable.length, chosen: usable.length };
  const frequency = new Map();
  for (const sentence of usable) for (const word of new Set(sentence.words)) frequency.set(word, (frequency.get(word) || 0) + 1);
  const top = Math.max(...frequency.values());
  for (const sentence of usable) {
    const unique = [...new Set(sentence.words)];
    const weight = unique.reduce((sum, word) => sum + frequency.get(word) / top, 0);
    sentence.score = weight / Math.sqrt(unique.length + 6) * (sentence.first ? 1.15 : 1) * (sentence.index === 0 ? 1.1 : 1);
  }
  const chosen = [...usable].sort((a, b) => b.score - a.score).slice(0, sentenceBudget(usable.length, kind)).sort((a, b) => a.index - b.index);
  const lead = chosen.length > 2 ? [...chosen].sort((a, b) => b.score - a.score).slice(0, 2).sort((a, b) => a.index - b.index) : chosen.slice(0, 1);
  const leadSet = new Set(lead), takeaways = chosen.filter(sentence => !leadSet.has(sentence));
  return { lead: lead.map(sentence => sentence.text).join(' '), takeaways: takeaways.map(sentence => sentence.text), sentences: usable.length, chosen: chosen.length };
}

// The summary as the reader shows it: a paragraph, then "Important takeaways:" with one line per point.
function formatExtractive(summary) {
  if (!summary) return '';
  const lines = [summary.lead];
  if (summary.takeaways.length) { lines.push('', 'Important takeaways:'); for (const point of summary.takeaways) lines.push('- ' + point); }
  return lines.join('\n');
}

module.exports = { summarizeExtractively, formatExtractive, splitSentences, words, STOP_WORDS, sentenceBudget };
