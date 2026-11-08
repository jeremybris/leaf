// A summary read aloud with the book following along: which page each sentence of the summary tells of.
// A chapter's summary is read sentence by sentence, and the page on screen should be the one the sentence
// describes. A sentence is matched to the page whose text shares the most of its words (the longer words,
// without the commonest), and the pages never go backwards: a summary tells a chapter in order, so a sentence
// that matches nothing stays on the page of the sentence before it rather than jumping about.

const COMMON = new Set(['that', 'with', 'from', 'this', 'they', 'have', 'were', 'which', 'their', 'there', 'been', 'will', 'would', 'about', 'into', 'also', 'than', 'then', 'them', 'these', 'those', 'what', 'when', 'where', 'while', 'more', 'some', 'such', 'only', 'other', 'over', 'after', 'before', 'because', 'could', 'should', 'does', 'just', 'like', 'very', 'each', 'both', 'most', 'much', 'many', 'being', 'through', 'between', 'still', 'even', 'here', 'back', 'well', 'made', 'make', 'takes', 'take', 'chapter', 'section', 'summary', 'page', 'pages', 'book']);

// The words of a text that carry its matter: four letters or more, lowercased, a plural's s dropped, the commonest left out.
export function matterWords(text) {
  const out = [];
  for (const raw of String(text || '').toLowerCase().match(/\p{L}[\p{L}'’]*/gu) || []) {
    let word = raw.replace(/['’].*$/, '');
    if (word.length >= 5 && word.endsWith('s') && !word.endsWith('ss')) word = word.slice(0, -1);
    if (word.length >= 4 && !COMMON.has(word)) out.push(word);
  }
  return out;
}

// For each sentence, the page (of `parts`: [{page, text}] in order) it tells of. Pages never go backwards.
export function summaryPages(sentences, parts) {
  const n = sentences.length, m = parts.length;
  if (!n || !m) return [];
  const sets = parts.map(part => new Set(matterWords(part.text)));
  const score = (i, j) => { const words = new Set(matterWords(sentences[i])); if (!words.size) return 0; let hit = 0; for (const word of words) if (sets[j].has(word)) hit++; return hit / words.size; };
  // best[i][j]: the best total match with sentence i on part j and no earlier sentence on a later part; from[i][j] the part of sentence i - 1 on that path.
  const best = Array.from({ length: n }, () => new Float64Array(m)), from = Array.from({ length: n }, () => new Int32Array(m));
  for (let j = 0; j < m; j++) best[0][j] = score(0, j);
  for (let i = 1; i < n; i++) {
    let lead = 0;
    for (let j = 0; j < m; j++) { if (best[i - 1][j] > best[i - 1][lead]) lead = j; best[i][j] = best[i - 1][lead] + score(i, j); from[i][j] = lead; }   // (a tie goes to the earlier page)
  }
  let j = 0;
  for (let k = 1; k < m; k++) if (best[n - 1][k] > best[n - 1][j]) j = k;
  const pages = new Array(n);
  for (let i = n - 1; i >= 0; i--) { pages[i] = parts[j].page; j = from[i][j]; }
  return pages;
}

// A chapter of a book whose pages are not fixed (an EPUB, a MOBI): its text shared out evenly over the pages it
// runs over, from `from` to `to`, as parts [{page, text}] — a page of such a book holds about as many words as
// the next, so the share of the text a page holds is a fair guess at where its words are.
export function splitAcrossPages(text, from, to) {
  const words = String(text || '').split(/\s+/).filter(Boolean), count = Math.max(1, (Number(to) || from) - from + 1), per = Math.ceil(words.length / count);
  const parts = [];
  for (let k = 0; k < count; k++) parts.push({ page: from + k, text: words.slice(k * per, (k + 1) * per).join(' ') });
  return parts;
}
