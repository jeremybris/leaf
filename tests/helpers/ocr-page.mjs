// Pages as the text recognizer gives them (what tests/fixtures/comic-ocr-star-wars.json holds for real pages), made from rows of text: for pages that real books do not have at hand (a heading set large over a list, artwork with lettering).
import { extractContentsEntries, attachStackedNumbers, repairOcrNumbers, contentsPageScore } from '../../src/renderer/chapters.js';
import { usableWords, ocrItems } from '../../src/renderer/ocr-text.js';

// rows: { text, x, y (top of the letters), h (their height) } on a page of 1988 x 3056 pixels, the size of the omnibus pages
export const ocrPage = rows => ({
  width: 1988, height: 3056,
  lines: rows.map(({ text, x, y, h }) => {
    let cursor = x;
    const words = text.split(' ').map(word => { const wide = Math.round(word.length * h * 0.6), box = { x0: cursor, y0: y, x1: cursor + wide, y1: y + h }; cursor += wide + Math.round(h * 0.35); return { text: word, confidence: 90, bbox: box }; });
    return { words, bbox: { x0: x, y0: y, x1: cursor, y1: y + h }, baseline: y + h, rowAttributes: { rowHeight: h }, confidence: 90 };
  }),
});

// the items of a page, exactly as the reader makes them for a page read by the text recognizer
export const itemsOf = page => ocrItems({ lines: page.lines.map(line => ({ words: usableWords(line.words), box: line.bbox, baseline: line.baseline, rowHeight: line.rowAttributes.rowHeight, confidence: line.confidence })).filter(line => line.words.length) }, 1, page.height);

// the analysis of one page, exactly as the reader does it (`options`: what contentsPageScore is told, as { headingRequired: true } for a comic)
export function analysePage(page, options = {}, maxNumber = 607) {
  const entries = extractContentsEntries(itemsOf(page), {}, page.width, { columnGap: 1.7 }); attachStackedNumbers(entries); repairOcrNumbers(entries);
  return { entries, score: contentsPageScore({ links: 0, entries, maxNumber, ...options }) };
}

// a contents page of a comic: a heading set large over a list of the issues set smaller, left aligned and close above the list (the layout that makes the heading and the first issue one line of text)
export const ISSUES = ['THE PHANTOM MENACE #1', 'THE PHANTOM MENACE #2', 'THE PHANTOM MENACE #3', 'THE PHANTOM MENACE #4', 'ATTACK OF THE CLONES #1', 'ATTACK OF THE CLONES #2'];
export const headedList = (heading, gap = 140, x = 150) => ocrPage([{ text: heading, x, y: 100, h: 98 }, ...ISSUES.map((text, i) => ({ text, x, y: 198 + gap - 57 + i * 90, h: 57 }))]);

// artwork with lettering: short words each followed by a digit, the digits rising down the page (the page numbers of a contents list to the eye of the rule that looks for them)
export const ART_LETTERING = ['oF 5', 'THIS TIME 7', 'KNOW 21', 'EB 25', 'Ih IN 30', 'THE DARK 34', 'HE SAID 39', 'WE MUST 45', 'GO NOW 52', 'IT IS 58', 'NO WAY 66', 'LOOK OUT 71'];
export const artPage = () => ocrPage(ART_LETTERING.map((text, i) => ({ text, x: 300, y: 200 + i * 160, h: 60 })));
