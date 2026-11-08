// Run with: node --test tests/
// Contents-page numbers: dropped leading digits ("INSECTS ..... 150" read as "50") are restored from the order of the list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContentsEntries, attachStackedNumbers, repairNumbersByOrder } from '../src/renderer/chapters.js';

const PAGE_WIDTH = 840, SIZE = 11;
const item = (str, x, y, width, size = SIZE) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, fontName: 'f1' });

// One contents row as a PDF text layer carries it: title, a run of leader dots, and the page number at the column's right edge.
function row(label, number, y, { x = 110, numberX = 400 } = {}) {
  const titleWidth = label.length * 5.5, dots = Math.max(3, Math.floor((numberX - x - titleWidth - 12) / 3));
  return [item(label, x, y, titleWidth), item('.'.repeat(dots), x + titleWidth + 4, y, dots * 3), item(String(number), numberX, y, String(number).length * 6)];
}
const left = (rows, top = 1000) => rows.flatMap(([label, number], i) => row(label, number, top - i * 18));
const right = (rows, top = 1000) => rows.flatMap(([label, number], i) => row(label, number, top - i * 18, { x: 458, numberX: 750 }));

// Entries of one or more pages, assembled as the reader does before the numbers are repaired.
function scan(...pages) {
  const entries = [];
  pages.forEach((items, index) => {
    const pageEntries = extractContentsEntries(items, {}, PAGE_WIDTH, { columnGap: 3 });
    attachStackedNumbers(pageEntries);
    for (const entry of pageEntries) { entry.pageNumber = index + 8; entries.push(entry); }
  });
  return entries;
}
const numbers = (entries, ...labels) => labels.map(label => entries.find(entry => entry.label === label)?.number);

// The shape of the real bug: the left column carries whole numbers down to the chapter heading, then loses its 1 for
// everything after it; the right column carries on with the lost 1 and only its second chapter heading is whole again.
const leftColumn = [['OCEANS', 112], ['RIVERS', 116], ['LAKES', 8], ['ICE', 120], ['THREATENED PLANET', 122], ['AIR', 124], ['WATER', 126], ['CHAPTER 4. LIFE ON EARTH', 128],
  ['LIFE BEGINS', 30], ['LIFE-FORMS', 32], ['FUNGI & LICHENS', 34], ['PLANTS', 36], ['PLANT CURIOSITIES', 46], ['BACTERIA & ARCHAEA', 48], ['INSECTS', 50], ['BUTTERFLIES & MOTHS', 52]];
const rightColumn = [['SPIDERS & THEIR KIN', 54], ['MOLLUSKS', 56], ['FISH', 58], ['REPTILES', 60], ['AMPHIBIANS', 62], ['BIRDS', 64], ['MAMMALS', 66], ['BIODIVERSITY', 74], ['EXTINCTION', 76], ['THREATENED SPECIES', 78],
  ['CHAPTER 5. CLIMATES & HABITATS', 180], ['WEATHER', 182], ['STORMS', 186]];

test('a number that lost its leading 1 is restored from the order of the list', () => {
  const entries = repairNumbersByOrder(scan([...left(leftColumn), ...right(rightColumn)]), { maxNumber: 452 });
  assert.deepEqual(numbers(entries, 'INSECTS', 'LIFE BEGINS', 'PLANT CURIOSITIES', 'BUTTERFLIES & MOTHS'), [150, 130, 146, 152]);
});

test('the next column carries on from the end of the previous one', () => {
  const entries = repairNumbersByOrder(scan([...left(leftColumn), ...right(rightColumn)]), { maxNumber: 452 });
  assert.deepEqual(numbers(entries, 'SPIDERS & THEIR KIN', 'MAMMALS', 'BIODIVERSITY', 'THREATENED SPECIES'), [154, 166, 174, 178]);
  assert.deepEqual(numbers(entries, 'CHAPTER 5. CLIMATES & HABITATS', 'WEATHER'), [180, 182]);
});

test('two lost digits are restored when the neighbours leave one answer', () => {
  const entries = repairNumbersByOrder(scan([...left(leftColumn), ...right(rightColumn)]), { maxNumber: 452 });
  assert.equal(numbers(entries, 'LAKES')[0], 118);
});

test('the list carries on across pages', () => {
  const pageOne = left([['FOREWORD', 12], ['ABOUT THIS BOOK', 14], ['CHAPTER 1. MAPS', 16], ['GLOBES', 122], ['MODERN MAPS', 124], ['THE POLES', 126]]);
  const pageTwo = left([['EARTH', 28], ['WIND', 30], ['WATER', 32], ['CHAPTER 2. THE SEA', 134], ['TIDES', 136]]);
  const entries = repairNumbersByOrder(scan(pageOne, pageTwo), { maxNumber: 452 });
  assert.deepEqual(numbers(entries, 'EARTH', 'WIND', 'WATER'), [128, 130, 132]);
});

test('a list that is already in order is not touched', () => {
  const entries = scan([...left([['ONE', 10], ['TWO', 14], ['THREE', 33], ['FOUR', 120], ['FIVE', 121]]), ...right([['SIX', 140], ['SEVEN', 141], ['EIGHT', 300]])]);
  repairNumbersByOrder(entries, { maxNumber: 452 });
  assert.equal(entries.filter(entry => entry.numberRepaired).length, 0);
  assert.deepEqual(numbers(entries, 'ONE', 'FOUR', 'EIGHT'), [10, 120, 300]);
});

test('a list that restarts at the end of the contents is left as it is', () => {
  const entries = scan([...left([['ONE', 100], ['TWO', 104], ['THREE', 210], ['FOUR', 214]]), ...right([['TABLE A', 12], ['TABLE B', 45], ['TABLE C', 78]])]);
  repairNumbersByOrder(entries, { maxNumber: 452 });
  assert.deepEqual(numbers(entries, 'TABLE A', 'TABLE B', 'TABLE C'), [12, 45, 78]);
});

test('a number that could have been read several ways is left as it is', () => {
  // 30 could be 130, 230 or 330: the neighbours (128 and 380) do not say which.
  const entries = scan(left([['ONE', 100], ['TWO', 104], ['THREE', 128], ['FOUR', 30], ['FIVE', 380], ['SIX', 384]]));
  repairNumbersByOrder(entries, { maxNumber: 452 });
  assert.equal(numbers(entries, 'FOUR')[0], 30);
});

test('numbers beyond the book are never made up', () => {
  const entries = scan(left([['ONE', 100], ['TWO', 104], ['THREE', 108], ['FOUR', 12], ['FIVE', 112], ['SIX', 116]]));
  repairNumbersByOrder(entries, { maxNumber: 110 });
  assert.equal(numbers(entries, 'FOUR')[0], 12);
});

test('a few entries or none are handled', () => {
  assert.deepEqual(repairNumbersByOrder([]), []);
  assert.equal(repairNumbersByOrder(undefined), undefined);
  const entries = scan(left([['ONE', 100], ['TWO', 4]]));
  repairNumbersByOrder(entries);
  assert.deepEqual(numbers(entries, 'ONE', 'TWO'), [100, 4]);
});

test('the folio in the margin is not taken as the page number of an entry that has its own', () => {
  const mammals = [...row('MAMMALS', 66, 900, { x: 458, numberX: 750 }), item('7', 794, 901.5, 8, 14)];
  const entries = scan([...left([['LAKES', 118]]), ...mammals]);
  assert.equal(numbers(entries, 'MAMMALS')[0], 66);
});

test('a stray mark just above a row does not pull the row\'s leader dots away from its title', () => {
  const water = row('WATER', 126, 885, { x: 110, numberX: 400 });
  water[1] = item('.'.repeat(40), 154, 885, 210, 21);
  const next = row('BIODIVERSITY', 174, 885, { x: 458, numberX: 750 });
  const stray = item(';;D', 794, 889.2, 9, 6.9);
  const entries = scan([...water, ...next, stray]);
  assert.deepEqual(numbers(entries, 'WATER', 'BIODIVERSITY'), [126, 174]);
});
