// Run with: node --test
// A contents spread set in columns, each headed by a chapter title in large type with its page number beneath it and the
// chapter's sections below, number first (Natural Wonders of the World, DK): the titles are cut at the columns' margins
// even where one runs close up to the next, a title set over two or three lines is one title with the number under its
// last line, and the back matter listed like the sections (Directory, Glossary, Index, Acknowledgments) counts among them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContentsEntries, attachStackedNumbers, chaptersFromContentsEntries, passesChapterRules, columnMargins } from '../src/renderer/chapters.js';
import { sectionsFromContentsEntries } from '../src/renderer/sections.js';

const WIDTH = 714;
const FONTS = { light: { name: 'Interstate-Light', bold: false }, bold: { name: 'Interstate-Bold', bold: true }, body: { name: 'Interstate-Regular', bold: false } };
const item = (str, x, y, size, fontName) => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.55, height: size, fontName });

// A column: the title's lines (17 pt) from y 563 down by 18, the page number (23 pt, bold) 24 below the last line, then the sections
// ("20 MOUNTAINS, LAKES," over "AND PRAIRIES") at 8 pt from y 513 down by 18.
function column(x, title, number, sections) {
  const items = [];
  title.forEach((line, i) => items.push(item(line, x, 563 - i * 18, 16.8, 'light')));
  items.push(item(String(number).padStart(2, '0'), x, 563 - (title.length - 1) * 18 - 24, 23, 'bold'));
  let y = 513;
  for (const [page, ...lines] of sections) {
    items.push(item(String(page), x, y, 8, 'body'), item(lines[0], x + 12, y, 8, 'body'));
    for (const more of lines.slice(1)) { y -= 9; items.push(item(more, x + 12, y, 8, 'body')); }
    y -= 18;
  }
  return items;
}
const PAGE_1 = [
  item('CONTENTS', 50, 729, 70, 'light'),
  ...column(50, ['INTRODUCTION'], 8, [[10, 'EARTH’S STRUCTURE'], [12, 'PLATE TECTONICS'], [14, 'EARTH’S PAST'], [16, 'LIFE ON EARTH']]),
  ...column(176, ['NORTH', 'AMERICA'], 18, [[20, 'MOUNTAINS, LAKES,', 'AND PRAIRIES'], [24, 'MOUNTAINS AND VOLCANOES'], [38, 'GLACIERS AND ICE SHEETS'], [48, 'RIVERS AND LAKES'], [62, 'COASTS, ISLANDS, AND REEFS'], [66, 'FORESTS'], [72, 'GRASSLANDS AND TUNDRA'], [74, 'DESERTS']]),
  ...column(302, ['CENTRAL &', 'SOUTH', 'AMERICA'], 82, [[84, 'ANDES TO AMAZON'], [88, 'MOUNTAINS AND VOLCANOES'], [100, 'GLACIERS AND ICE SHEETS'], [104, 'RIVERS AND LAKES'], [114, 'COASTS, ISLANDS, AND REEFS'], [118, 'FORESTS'], [122, 'GRASSLANDS AND TUNDRA'], [124, 'DESERTS']]),
  ...column(429, ['EUROPE'], 128, [[130, 'LAND OF RIVERS AND PLAINS'], [134, 'MOUNTAINS AND VOLCANOES'], [146, 'GLACIERS AND ICE SHEETS'], [152, 'RIVERS AND LAKES'], [162, 'COASTS, ISLANDS, AND REEFS'], [172, 'FORESTS'], [175, 'GRASSLANDS AND TUNDRA']]),
  ...column(555, ['AFRICA'], 176, [[178, 'LAND OF THE RIFT'], [182, 'MOUNTAINS AND VOLCANOES'], [190, 'RIVERS AND LAKES'], [198, 'COASTS, ISLANDS, AND REEFS'], [200, 'FORESTS'], [204, 'GRASSLANDS'], [208, 'DESERTS']]),
];
const PAGE_2 = [
  ...column(41, ['ASIA'], 214, [[216, 'TUNDRA TO TROPICS'], [220, 'MOUNTAINS AND VOLCANOES'], [232, 'GLACIERS AND ICE SHEETS'], [236, 'RIVERS AND LAKES'], [250, 'COASTS, ISLANDS, AND REEFS'], [254, 'FORESTS'], [260, 'GRASSLANDS AND TUNDRA'], [262, 'DESERTS']]),
  ...column(169, ['AUSTRALIA &', 'NEW ZEALAND'], 268, [[270, 'AN ANCIENT LAND'], [274, 'MOUNTAINS AND VOLCANOES'], [280, 'GLACIERS AND ICE SHEETS'], [282, 'RIVERS AND LAKES'], [284, 'COASTS, ISLANDS, AND REEFS'], [292, 'FORESTS'], [294, 'GRASSLANDS'], [295, 'DESERTS']]),
  ...column(295, ['ANTARCTICA'], 300, [[302, 'THE FROZEN CONTINENT'], [304, 'MOUNTAINS AND VOLCANOES'], [306, 'GLACIERS AND ICE SHEETS'], [309, 'TUNDRA']]),
  ...column(421, ['THE OCEANS'], 310, [[312, 'THE MID-ATLANTIC RIDGE'], [314, 'THE SEYCHELLES'], [315, 'THE GREAT CHAGOS BANK'], [315, 'THE MALDIVES'], [316, 'THE HAWAIIAN ISLANDS'], [320, 'THE GALAPAGOS ISLANDS'], [322, 'THE EAST PACIFIC RISE'], [324, 'THE MARIANA TRENCH']]),
  ...column(548, ['EXTREME', 'WEATHER'], 326, [[328, 'CYCLONES'], [330, 'THUNDERSTORMS'], [332, 'TORNADOES'], [334, 'SANDSTORMS AND DUSTSTORMS'], [336, 'ICE STORMS'], [338, 'AURORAE'], [342, 'DIRECTORY', 'Mountains and volcanoes to deserts'], [404, 'GLOSSARY'], [424, 'INDEX'], [438, 'ACKNOWLEDGMENTS']]),
];
function entriesOf(...pages) {
  const entries = [];
  pages.forEach((items, index) => { const found = extractContentsEntries(items, FONTS, WIDTH, { columnGap: 3 }); attachStackedNumbers(found); for (const entry of found) { entry.pageNumber = index + 6; entries.push(entry); } });
  return entries;
}
const CHAPTERS = [[8, 'INTRODUCTION'], [18, 'NORTH AMERICA'], [82, 'CENTRAL & SOUTH AMERICA'], [128, 'EUROPE'], [176, 'AFRICA'], [214, 'ASIA'], [268, 'AUSTRALIA & NEW ZEALAND'], [300, 'ANTARCTICA'], [310, 'THE OCEANS'], [326, 'EXTREME WEATHER']];

test('the columns of the spread are told from the numbered entries, and a title that runs up to the next column is cut at its margin', () => {
  const entries = extractContentsEntries(PAGE_1, FONTS, WIDTH, { columnGap: 3 });
  assert.deepEqual(columnMargins(entries, WIDTH).map(Math.round), [50, 176, 302, 429, 555]);
  const big = entries.filter(entry => entry.label && entry.size > 16 && entry.size < 18).map(entry => entry.label);
  assert.ok(big.includes('INTRODUCTION') && big.includes('NORTH') && !big.some(label => /INTRODUCTION NORTH|AMERICA SOUTH/.test(label)), JSON.stringify(big));
});

test('a title set over two or three lines, with its page number beneath the last, is one title; the sections keep their numbers', () => {
  const entries = entriesOf(PAGE_1, PAGE_2);
  const titles = entries.filter(entry => entry.label && entry.size > 16 && entry.size < 18).map(entry => [entry.number, entry.label]);
  assert.deepEqual(titles.sort((a, b) => a[0] - b[0]), CHAPTERS);
  const wrapped = entries.find(entry => entry.label === 'MOUNTAINS, LAKES, AND PRAIRIES');
  assert.ok(wrapped && wrapped.number === 20, 'a section over two lines, number first');
  assert.equal(entries.filter(entry => entry.label && Number.isFinite(entry.number)).length, 10 + 72);
});

test('Natural Wonders of the World: ten chapters, the largest text with the numbers running up left to right, and all 72 sections, the back matter among them', () => {
  const entries = entriesOf(PAGE_1, PAGE_2), chapters = chaptersFromContentsEntries(entries), resolve = entry => (Number.isFinite(entry.number) ? entry.number + 2 : null);
  assert.deepEqual(chapters.map(chapter => [chapter.number, chapter.label]), CHAPTERS);
  assert.equal(passesChapterRules(chapters.map(chapter => ({ label: chapter.label, page: resolve(chapter) })), { totalPages: 442 }), true);
  const sections = sectionsFromContentsEntries(entries, chapters, { resolve, totalPages: 442 });
  assert.equal(sections.length, 72, sections.map(section => section.label).join(' | '));
  assert.deepEqual(sections.slice(-4).map(section => section.label), ['DIRECTORY Mountains and volcanoes to deserts', 'GLOSSARY', 'INDEX', 'ACKNOWLEDGMENTS']);
  assert.deepEqual(sections.slice(0, 4).map(section => [section.page, section.label]), [[12, 'EARTH’S STRUCTURE'], [14, 'PLATE TECTONICS'], [16, 'EARTH’S PAST'], [18, 'LIFE ON EARTH']]);
});
