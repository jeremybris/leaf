// The voice reader's text: the page's words in the order they are read, cut into pieces a voice can say one at a
// time. The reading order is left to right and top to bottom — or right to left and top to bottom in the Manga
// layouts — for the panels of a page and for the lines the text recognizer finds inside a panel.

// Text as the voice should have it: a word broken over a line end is mended, line breaks become spaces, lone
// stray marks (what the recognizer makes of specks) are dropped, and runs of spaces collapse.
export function cleanForSpeech(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/(\p{L})[-­]\n\s*(\p{Ll})/gu, '$1$2')
    .replace(/[ \t]*\n[ \t]*/g, ' ')
    .replace(/(^|\s)[^\p{L}\p{N}\s"“”'‘’(\[]{1,2}(?=\s|$)/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

// The pieces to say, one after another: sentences, and a sentence longer than `maxLength` cut at its commas,
// semicolons and dashes, then at spaces. A blank line ends a sentence too (one balloon's words do not run into
// the next balloon's). Pieces with no letter or digit in them are left out.
export function speakableChunks(text, { maxLength = 280 } = {}) {
  const out = [];
  for (const paragraph of String(text || '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/)) {
    const clean = cleanForSpeech(paragraph);
    if (!clean) continue;
    for (const sentence of (clean.match(/[^.!?…]+(?:[.!?…]+["”’')\]]*|$)/g) || [clean])) chunk(sentence, maxLength, out);
  }
  return out;
}
function chunk(raw, maxLength, out) {
  {
    const sentence = raw.trim();
    if (!/[\p{L}\p{N}]/u.test(sentence)) return;
    if (sentence.length <= maxLength) { out.push(sentence); return; }
    for (const part of splitLong(sentence, maxLength)) if (/[\p{L}\p{N}]/u.test(part)) out.push(part);
  }
}
function splitLong(sentence, maxLength) {
  const parts = [];
  let rest = sentence;
  while (rest.length > maxLength) {
    const window = rest.slice(0, maxLength);
    let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '), window.lastIndexOf(' — '), window.lastIndexOf(' – '));
    if (cut < maxLength * 0.4) cut = window.lastIndexOf(' ');
    if (cut <= 0) cut = maxLength;
    parts.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

// Lines the text recognizer found (each with its words and a box {x0,y0,x1,y1}) in reading order: rows from
// the top down (a line belongs to the row whose vertical reach it overlaps by half its height), and within a
// row from left to right — or from right to left when `rightToLeft`. Returns the text, one row per line.
export function orderLines(lines, rightToLeft = false) {
  const items = (lines || []).map(line => ({ text: (line.words || []).map(word => word.text).join(' ').trim(), box: line.box || line.bbox })).filter(item => item.text && item.box);
  items.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
  const rows = [];
  for (const item of items) {
    const height = item.box.y1 - item.box.y0, centre = (item.box.y0 + item.box.y1) / 2;
    const row = rows.find(candidate => { const overlap = Math.min(candidate.bottom, item.box.y1) - Math.max(candidate.top, item.box.y0); return overlap >= Math.min(height, candidate.bottom - candidate.top) * 0.5 || (centre >= candidate.top && centre <= candidate.bottom); });
    if (row) { row.items.push(item); row.top = Math.min(row.top, item.box.y0); row.bottom = Math.max(row.bottom, item.box.y1); }
    else rows.push({ top: item.box.y0, bottom: item.box.y1, items: [item] });
  }
  rows.sort((a, b) => a.top - b.top);
  return rows.map(row => row.items.sort((a, b) => rightToLeft ? b.box.x1 - a.box.x1 : a.box.x0 - b.box.x0).map(item => item.text).join(' ')).join('\n');
}

// The pages of a spread in reading order: as shown, or the right-hand page first in a Manga layout.
export function pagesInReadingOrder(pages, rightToLeft = false) { return rightToLeft ? [...pages].reverse() : [...pages]; }
