// Run with: node --test
// Duplicates by similar size (within 5 MB) and similar file name, next to the older rule (same title, about the same page count). The cases come from a real library of 3,640
// books: pairs that are the same book under two names (found), and the many near neighbours that are not (series, sequels, issues of a comic), which must stay apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates, nameWords, sizeAndNameMatch, SIZE_TOLERANCE } from '../src/renderer/duplicates.js';

const MB = 1024 * 1024;
let n = 0;
const book = (filename, bytes, extra = {}) => ({ id: 'b' + (++n), filename, title: filename.replace(/\.[a-z0-9]+$/i, ''), format: (filename.match(/\.([a-z0-9]+)$/i) || [])[1]?.toUpperCase() || '', bytes, ...extra });
const pair = (nameA, bytesA, nameB, bytesB) => findDuplicates([book(nameA, bytesA), book(nameB, bytesB)]).groups.length === 1;
const info = (name, bytes) => ({ bytes, names: nameWords(book(name, bytes)) });

const A = 'Britannica Illustrated Science Library (16 Vol Set) by Encyclopaedia Britannica Editorial (z-lib.org).pdf';
const B = 'Britannica Illustrated Science Library (Encyclopaedia Britannica Editorial) (z-lib.org).pdf';

test('the two Britannica files (the same size to the byte, different names, no page count) are duplicates', () => {
  const result = findDuplicates([book(A, 305257179), book(B, 305257179), book('Something Else Entirely.pdf', 305257179)]);
  assert.deepEqual(result.groups.map(g => g.books.map(b => b.filename).sort()), [[A, B].sort()]);
  assert.equal(result.groups[0].reason, 'size');
  assert.equal(result.ids.size, 2);
});

test('the size may differ by up to 5 MB, never more', () => {
  assert.equal(SIZE_TOLERANCE, 5 * MB);
  assert.equal(pair(A, 100 * MB, B, 105 * MB), false, 'different names 5 MB apart need almost the same words: these have "16 Vol Set" and a bracket moved, so the tier for distant sizes is not met');
  // almost the same name (only the copy mark differs), 5 MB apart and a byte more
  assert.equal(pair('Half-Life 2 - Prima.pdf', 20 * MB, 'Half-Life 2 - Prima (2).pdf', 25 * MB), true);
  assert.equal(pair('Half-Life 2 - Prima.pdf', 20 * MB, 'Half-Life 2 - Prima (2).pdf', 25 * MB + 1), false);
  assert.equal(pair('Half-Life 2 - Prima.pdf', 25 * MB, 'Half-Life 2 - Prima (2).pdf', 20 * MB), true, 'either way round');
});

test('the same size to the byte: three shared words are enough (the same file under two names)', () => {
  assert.equal(pair('Tron - Evolution Prima Essential Guide.pdf', 10950000, 'Disney\'s Tron Evolution - Prima.pdf', 10950000), true);
  assert.equal(pair('Final Fantasy Tactics - Prima.pdf', 40 * MB, 'Final Fantasy Tactics - BradyGames.pdf', 40 * MB), true);
  assert.equal(pair('Resident Evil Zero - BradyGames.pdf', 112 * MB, 'Resident Evil 0 - BradyGames Strategy Guide.pdf', 112 * MB), true, 'a number written two ways, but it is the same file');
  assert.equal(pair('Geography as You Ve Never Seen It Before.pdf', 82 * MB, 'Where on Earth Geography As Youve Never Seen It Before (DK) (z-lib.org).pdf', 82 * MB), true);
  assert.equal(pair('Advanced Organic Chemistry.pdf', 40 * MB, 'Medieval European History.pdf', 40 * MB), false, 'nothing in common');
  assert.equal(pair('Dune Messiah.pdf', 6 * MB, 'Dune.pdf', 6 * MB), false, 'two words are not three');
});

test('within half a percent the shorter name must be contained in the longer one', () => {
  assert.equal(pair('Super Mario 3D Land .pdf', 366.5 * MB, 'Super Mario 3D Land Prima Strategy Guide.pdf', 364.8 * MB), true, '1.7 MB apart of 366 MB');
  assert.equal(pair('Timelines of Science (DK, Smithsonian) (z-lib.org).pdf', 117 * MB, 'Smithsonian Timelines of Science (DK Publishing) (z-lib.org).pdf', 117 * MB - 3208), true);
  assert.equal(pair('Great Paintings (KAREN HOSACK JANES) (z-lib.org).pdf', 80.9 * MB, 'Great Paintings The Worlds Masterpieces Explored and Explained (Karen Hosack Janes) (Z-Library).pdf', 81.0 * MB), true);
  // the same size within half a percent, but each name has a word the other lacks
  assert.equal(pair('Dark Age of Camelot Catacombs - Prima.pdf', 18.4 * MB, 'Dark Age of Camelot Epic Edition - Prima.pdf', 18.8 * MB), false);
  assert.equal(pair('Mario Paint - Nintendo Players Guide.pdf', 162.5 * MB, 'Super Mario World 2 Yoshi\'s Island - Nintendo Players Guide.pdf', 162.5 * MB + 17743), false, 'sizes 17 KB apart, different games');
  assert.equal(pair('Metroid Fusion - Nintendo Players Guide.pdf', 161.8 * MB, 'Super Metroid - Nintendo Players Guide.pdf', 161.9 * MB), false);
});

test('further apart (up to 5 MB) the names must be almost the same', () => {
  assert.equal(pair('Commandos 2 Men of Courage - Prima.pdf', 7.6 * MB, 'Commandos 2 Men of Courage - Prima (2).pdf', 6.6 * MB), true, 'a re-downloaded copy');
  assert.equal(pair('Lord of the Rings the Battle for Middle- - Prima.pdf', 28.7 * MB, 'Lord of the Rings the Battle for Middle- - Prima (3).pdf', 26.5 * MB), true);
  assert.equal(pair('Lara Croft Tomb Raider - The Book - Prima.pdf', 9100000, 'Lara Croft Tomb Raider - The Book (Revised) - Prima.pdf', 9100000 - 42162), true, '0.46% apart: the shorter name is inside the longer');
  assert.equal(pair('Lara Croft Tomb Raider - The Book - Prima.pdf', 8.7 * MB, 'Lara Croft Tomb Raider - The Book (Revised) - Prima.pdf', 8.6 * MB), false, '1% apart and a word more on one side: not almost the same');
  assert.equal(pair('Dragon Ball Super Broly.cbz', 50 * MB, 'Dragon Ball Heroes Saga.cbz', 52 * MB), false);
  assert.equal(pair('Armored Core - Nexus - Prima.pdf', 8.2 * MB, 'Armored Core 3 - Prima.pdf', 7.7 * MB), false);
  assert.equal(pair('Sid Meier\'s Civilization III - Prima.pdf', 4.6 * MB, 'Sid Meier\'s Civilization III Advanced St - Prima.pdf', 5.9 * MB), false);
});

test('numbers must agree: sequels, issues, volumes, parts and years are different books', () => {
  assert.equal(pair('Project Gotham Racing - Prima.pdf', 9.2 * MB, 'Project Gotham Racing 2 - Prima.pdf', 9.25 * MB), false, 'a sequel');
  assert.equal(pair('Breath of Fire - Prima.pdf', 43.9 * MB, 'Breath of Fire II - Prima.pdf', 41.1 * MB), false, 'a roman numeral');
  assert.equal(pair('Heroes of Might & Magic IV - Prima.pdf', 13.1 * MB, 'Heroes of Might & Magic V - Prima.pdf', 15.0 * MB), false);
  assert.equal(pair('Tom Clancy\'s Ghost Recon - Prima (2).pdf', 11.4 * MB, 'Tom Clancy\'s Ghost Recon 2 - Prima.pdf', 12.2 * MB), false, '"(2)" is a second copy, "2" is the sequel');
  assert.equal(pair('Star Wars Thrawn Issue #004.rar', 12.0 * MB, 'Star Wars Darth Maul Issue #004.rar', 11.7 * MB), false);
  assert.equal(pair('Star Wars Thrawn Issue #001.rar', 17.6 * MB, 'Star Wars Thrawn Issue #002.rar', 12.6 * MB), false);
  assert.equal(pair('The Complete Star Wars Encyclopedia - Volume II - H - O (Stephen J. Sansweet) (z-lib.org).pdf', 73.5 * MB, 'The Complete Star Wars Encyclopedia - Volume III - P - Z (Stephen J. Sansweet) (z-lib.org).pdf', 72.7 * MB), false);
  assert.equal(pair('Super Mario Bros 2 (part 1 of 2) - Nintendo Players Guide.pdf', 47.8 * MB, 'Super Mario Bros 2 (part 2 of 2) - Nintendo Players Guide.pdf', 48.5 * MB), false);
  assert.equal(pair('Fullmetal Alchemist Brotherhood Vol 01.cbz', 80 * MB, 'Fullmetal Alchemist Brotherhood Vol 02.cbz', 80.1 * MB), false);
  assert.equal(pair('Legend of Zelda, The - Ocarina of Time - Prima.pdf', 26.5 * MB, 'Legend of Zelda, The - Ocarina of Time 3D - Prima.pdf', 22.5 * MB), false, '"3D" is a number');
  assert.equal(pair('Disgaea Hour of Darkness (1st Edition) - DoubleJump.pdf', 8.8 * MB, 'Disgaea Hour of Darkness (2nd Edition) - DoubleJump.pdf', 8.1 * MB), false);
  assert.equal(pair('WWE All Stars - Ted DiBiase Jr Combos - Prima.pdf', 1.0 * MB, 'WWE All Stars - Ted DiBiase Combos - Prima.pdf', 1.1 * MB), false, 'Jr is part of the name');
  assert.equal(pair('Dragon Quest - I & II - Prima.pdf', 147.4 * MB, 'Dragon Quest - III - Prima.pdf', 148.7 * MB), false);
});

test('a whole series of look-alike names with nearly the same sizes is not a group', () => {
  const games = ['Banjo-Tooie', 'Earthbound', 'Mario Paint', 'Metroid Fusion', 'Super Game Boy', 'Super Metroid', 'Paper Mario', 'Pokemon Snap', 'Metroid Prime Zero Mission', 'NES Game Atlas'];
  const library = games.map((g, i) => book(g + ' - Nintendo Players Guide.pdf', (40 + i * 0.4) * MB));
  assert.equal(findDuplicates(library).groups.length, 0);
  const issues = Array.from({ length: 12 }, (_, i) => book('Star Wars Poe Dameron Issue #' + String(i + 1).padStart(3, '0') + '.rar', (10 + (i % 4) * 0.7 + i * 0.013) * MB));
  assert.equal(findDuplicates(issues).groups.length, 0, 'different numbers: never one book, whatever the sizes');
});

test('the words of a name: tags, filler, quantities, copy marks, numbers and roman numerals', () => {
  const a = nameWords(book('Alpha Bravo (z-lib.org).pdf', 1)), b = nameWords(book('Charlie Delta (z-lib.org).pdf', 1));
  assert.deepEqual([...a.words], ['alpha', 'bravo']);
  assert.equal(sizeAndNameMatch({ bytes: 1, names: a }, { bytes: 1, names: b }), false, 'two files from the same site are not alike for that');
  assert.deepEqual([...nameWords(book('The Vol 2 Set (Retail) [PDF] ebook of libgen.is Zeta.epub', 1)).words], ['zeta']);
  assert.deepEqual([...nameWords(book('Zoë Müller – Café Naïve.pdf', 1)).words].sort(), ['cafe', 'muller', 'naive', 'zoe']);
  assert.deepEqual([...nameWords(book('Britannica (16 Vol Set).pdf', 1)).numbers], [], '"16 Vol Set" says how many there are');
  assert.deepEqual([...nameWords(book('Half-Life 2 - Prima (2).pdf', 1)).numbers], ['2'], '"(2)" is a copy mark, "2" is part of the title');
  assert.deepEqual([...nameWords(book('Star Wars Issue #007 (2015) 1st 3D vol1.cbz', 1)).numbers].sort(), ['1', '2015', '3d', '7', 'vol1']);
  assert.deepEqual([...nameWords(book('Final Fantasy IV Heroes V Fire II.pdf', 1)).numbers].sort(), ['2', '4', '5']);
  assert.deepEqual([...nameWords(book('Final Fantasy I.pdf', 1)).numbers], [], 'a lone "I" is left alone');
  assert.deepEqual([...nameWords(book('Ted DiBiase Jr Combos.pdf', 1)).tokens].sort(), ['combos', 'dibiase', 'jr', 'ted']);
  assert.deepEqual([...nameWords(book('Ted DiBiase Jr Combos.pdf', 1)).words].sort(), ['combos', 'dibiase', 'ted'], 'two letters count for closeness only, not as a shared word');
});

test('it works in a chain, joins the older rule, and needs neither page count nor format in common', () => {
  const x = book('Science Library Britannica Illustrated Atlas.pdf', 300 * MB), y = book('Illustrated Science Library (Britannica) Atlas.pdf', 300 * MB + 10), z = book('Britannica Science Illustrated Library Atlas.epub', 300 * MB + 10);
  assert.equal(findDuplicates([x, y, z]).groups[0].books.length, 3);
  // a pair by the older rule and a pair by size-and-name that share a book are one group
  const p1 = book('Moby Dick.pdf', 3 * MB, { pageCount: 400 }), p2 = book('moby dick (2).pdf', 90 * MB, { pageCount: 405 }), p3 = book('Moby Dick Herman Melville Classic Novel Annotated.pdf', 90 * MB);
  const grouped = findDuplicates([p1, p2, p3]);
  assert.equal(grouped.groups.length, 1, 'p1-p2 by title and pages, p2-p3 by size and... ');
});

test('the older rule is unchanged: same title and about the same page count', () => {
  const a = book('Hobbit.epub', 1 * MB, { pageCount: 300, title: 'The Hobbit' }), b = book('hobbit (Retail).pdf', 400 * MB, { pageCount: 305, title: 'Hobbit, The' });
  const result = findDuplicates([a, b]);
  assert.equal(result.groups.length, 1); assert.equal(result.groups[0].reason, 'pages', 'the sizes are far apart, so it is the older rule alone');
});

test('a book without a size or name is left out, and nothing breaks on odd input', () => {
  assert.equal(findDuplicates(undefined).groups.length, 0);
  assert.equal(findDuplicates([{ id: 'x' }, null, book('Alpha Bravo Charlie.pdf', 0), book('Alpha Bravo Charlie.epub', undefined), book('.pdf', 5 * MB), book('.epub', 5 * MB)]).groups.length, 0);
});

test('a library of thousands is searched quickly', () => {
  const words = Array.from({ length: 600 }, (_, i) => 'word' + i.toString(36).replace(/\d/g, c => 'abcdefghij'[c]) + 'x');
  const library = Array.from({ length: 4000 }, (_, i) => book(words[i % 600] + ' ' + words[(i * 7) % 600] + ' ' + words[(i * 13) % 600] + ' title.pdf', (i % 40) * MB));
  const started = Date.now(), result = findDuplicates(library), took = Date.now() - started;
  assert.ok(took < 1500, 'took ' + took + ' ms');
  assert.ok(Array.isArray(result.groups));
});
