// Run with: node --test tests/
// A contents list in which nothing sets one entry apart from another (the same size, weight and typeface, no entry indented) is a list of chapters:
// when chapters and sections cannot be told apart they are chapters, even where their page numbers lie close together ("Vampires 38", "Creature Guide 41").
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContentsEntries, attachStackedNumbers, chaptersFromContentsEntries, passesChapterRules } from '../src/renderer/chapters.js';

const PAGE_WIDTH = 612, SIZE = 11;
const item = (str, x, y, width, size = SIZE, fontName = 'f1') => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, fontName });
function row(label, number, y, { x = 300, numberX = 540, size = SIZE, fontName = 'f1' } = {}) {
  const titleWidth = label.length * 5.5, dots = Math.max(3, Math.floor((numberX - x - titleWidth - 12) / 3));
  return [item(label, x, y, titleWidth, size, fontName), item('.'.repeat(dots), x + titleWidth + 4, y, dots * 3, size, fontName), item(String(number), numberX, y, String(number).length * 6, size, fontName)];
}
const entriesOf = items => { const entries = extractContentsEntries(items, {}, PAGE_WIDTH, { columnGap: 3 }); attachStackedNumbers(entries); return entries; };
// The index of the Oblivion guide: 24 rows, one look, page numbers as close together as 38 and 41.
const OBLIVION = [['Introduction', 2], ['Character Classes', 4], ['Combat', 15], ['Magic', 20], ['Stealth', 29], ['Crime & Punishment', 34], ['Vampires', 38], ['Creature Guide', 41], ['Equipment', 55], ['Alchemy', 58], ['Spellmaking & Enchanting', 64], ['The Main Quest', 68], ['Faction Quests: Fighters Guild', 134], ['Faction Quests: Mages Guild', 146], ['Faction Quests: Thieves Guild', 166], ['Faction Quests: The Dark Brotherhood', 184], ['The Arena', 199], ['The Daedric Quests', 206], ['Master Trainer Quests', 220], ['Miscellaneous Quests', 230], ['Freeform Quests', 279], ['World Maps', 322], ['City Maps', 342], ['Index', 366]];
const listOf = (rows, options = {}) => entriesOf(rows.flatMap(([label, number], i) => row(label, number, 700 - i * 13, typeof options === 'function' ? options(label, number, i) : options)));

test('a list of one look is a list of chapters, close page numbers or not (the Oblivion index: Combat and The Arena among them)', () => {
  const chapters = chaptersFromContentsEntries(listOf(OBLIVION));
  assert.deepEqual(chapters.map(chapter => chapter.number), OBLIVION.filter(([label]) => label !== 'Index').map(([, number]) => number), 'all 23 chapters, the back matter ("Index") left out');
  assert.ok(chapters.some(chapter => chapter.label === 'Combat' && chapter.number === 15)); assert.ok(chapters.some(chapter => chapter.label === 'The Arena' && chapter.number === 199));
});
test('a list whose entries are indented under others still has its margin entries as chapters', () => {
  const rows = [['Combat', 15, false], ['Pure Melee', 16, true], ['Marksman', 18, true], ['Magic', 20, false], ['Alteration', 22, true], ['Conjuration', 24, true], ['Stealth', 29, false], ['Sneaking', 30, true], ['Crime & Punishment', 34, false], ['Vampires', 38, false], ['Creature Guide', 41, false]];
  const chapters = chaptersFromContentsEntries(entriesOf(rows.flatMap(([label, number, indented], i) => row(label, number, 700 - i * 13, { x: indented ? 320 : 300 }))));
  assert.deepEqual(chapters.map(chapter => chapter.label), ['Combat', 'Magic', 'Stealth', 'Crime & Punishment', 'Vampires', 'Creature Guide']);
});
test('entries set smaller than the rest are sections, as before: only the larger ones are chapters', () => {
  const rows = [['Combat', 15, 12], ['Pure Melee', 16, 9], ['Marksman', 18, 9], ['Magic', 20, 12], ['Alteration', 22, 9], ['Conjuration', 24, 9], ['Stealth', 29, 12], ['Sneaking', 30, 9], ['Lockpicking', 32, 9], ['Crime & Punishment', 34, 12], ['Fines', 35, 9], ['Vampires', 38, 12], ['Feeding', 39, 9]];
  const chapters = chaptersFromContentsEntries(entriesOf(rows.flatMap(([label, number, size], i) => row(label, number, 700 - i * 14, { size }))));
  assert.deepEqual(chapters.map(chapter => chapter.label), ['Combat', 'Magic', 'Stealth', 'Crime & Punishment', 'Vampires']);
});
test('an index of cross-references is no list of chapters, however alike its entries look', () => {
  const rows = [['cod 18 deep-fried cod and chips', 21], ['abalone 74 abalone with oyster sauce', 76], ['clams 76–7 caldereta Asturiana', 81], ['duck 134–5 duck confit', 137], ['bacon 160–61 quiche Lorraine', 163], ['beet 214–15 borscht', 217], ['bass 33 sea bass in a salt crust', 235], ['dips fava bean dip', 247]];
  assert.deepEqual(chaptersFromContentsEntries(listOf(rows)), []);
  const spread = rows.map(([label], i) => [label, 30 + i * 30]);
  assert.deepEqual(chaptersFromContentsEntries(entriesOf(spread.flatMap(([label, number], i) => [...row(label, number, 700 - i * 26), ...row('see ' + label.split(' ')[0], number + 10, 700 - i * 26 - 13, { x: 320 })]))), [], 'nor when other entries are indented under them, however far apart the pages');
  const some = [['Mission 1: Training', 12], ['Mission 2: Embassy', 20], ['Tomahna, Part 1', 41], ['Walkthrough Part 2: Sanctum', 60], ['Chapter Four', 90], ['World 5 -Castle', 120], ['Part 3 Rescue Mission', 150], ['Boss 4 Dragon Lair', 170]];
  assert.equal(chaptersFromContentsEntries(listOf(some)).length, 8, 'a number inside a title is no cross-reference when no words follow it or a punctuation mark does, and a list is only an index of cross-references when half of its entries are');
});
test('a numbered series is no index of cross-references: "Level 1 Moonbase", "Level 2 Jungle Run"', () => {
  const rows = [['Level 1 Moonbase', 12], ['Level 2 Jungle Run', 24], ['Level 3 The Caves', 37], ['Level 4 Frozen Lake', 52], ['Level 5 Sky Fortress', 68], ['Level 6 Reactor Core', 81], ['Level 7 The Citadel', 97], ['Level 8 Final Showdown', 110]];
  assert.equal(chaptersFromContentsEntries(listOf(rows)).length, 8);
});
test('a size measured from a picture is one size within a few percent; a size set clearly smaller is another look', () => {
  const rows = [['Combat', 15], ['Magic', 20], ['Stealth', 29], ['Crime & Punishment', 34], ['Vampires', 38], ['Creature Guide', 41], ['Equipment', 55]];
  assert.equal(chaptersFromContentsEntries(listOf(rows, (label, number, i) => ({ size: i % 2 ? 11.4 : 11 }))).length, 7, 'sizes 4% apart are the same');
  const mixed = [['Combat', 15, 11], ['Pure Melee', 16, 8], ['Magic', 20, 11], ['Alteration', 22, 8], ['Stealth', 29, 11], ['Sneaking', 30, 8], ['Vampires', 38, 11], ['Equipment', 55, 11], ['Alchemy', 58, 11], ['Fines', 59, 8], ['Maps', 70, 11], ['Cheats', 80, 11]];
  assert.deepEqual(chaptersFromContentsEntries(entriesOf(mixed.flatMap(([label, number, size], i) => row(label, number, 700 - i * 14, { size })))), [], 'eight entries at 11 and four at 8: the small ones are sections, and nothing here says which of the others they belong to');
});
test('a list with a few entries at the margin and many indented under a heading: the whole list when its entries are well apart (as before), nothing when they are close', () => {
  const wanted = [['Assassin School', 2, false], ['Fraternity Personnel Files', 11, false], ['Clusterf**k', 20, true], ['When the Water Broke', 31, true], ['Russians Last Dance', 40, true], ['Fear of Flying', 49, true], ['Shut Up', 58, true], ['Shoot That Thing', 67, true], ['Spiders Dont Have Wings', 75, true], ['Dust to Dust', 89, true], ['Hows Your Father', 103, true], ['Game Rewards Gallery', 117, false], ['Trophies and Achievements', 128, false]];
  const build = (rows, gapRows) => chaptersFromContentsEntries(entriesOf(rows.flatMap(([label, number, indented], i) => row(label, number, 700 - i * 14, { x: indented ? 320 : 300 }))));
  assert.equal(build(wanted).length, 13);
  assert.deepEqual(build(wanted.map(([label, number, indented], i) => [label, 2 + i * 3, indented])), [], 'close pages and indentation: sections');
});
test('too few entries are no list of chapters', () => {
  assert.deepEqual(chaptersFromContentsEntries(listOf(OBLIVION.slice(0, 4))), []);
});
test('whether the list is long enough and spans the book is still judged by the page rules: a short list of a few close pages is not chapters', () => {
  const rows = [['Combat', 15], ['Magic', 20], ['Stealth', 29], ['Crime & Punishment', 34], ['Vampires', 38], ['Creature Guide', 41]], chapters = chaptersFromContentsEntries(listOf(rows));
  assert.equal(chapters.length, 6, 'the entries are chapters...'); assert.equal(passesChapterRules(chapters.map(chapter => ({ label: chapter.label, page: chapter.number + 2 })), { totalPages: 400 }), false, '...but pages 17 to 43 of a book of 400 are no chapters of it');
  assert.equal(passesChapterRules(chaptersFromContentsEntries(listOf(OBLIVION)).map(chapter => ({ label: chapter.label, page: chapter.number + 2 })), { totalPages: 370 }), true);
});
