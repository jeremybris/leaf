// Run with: node --test
// The heading of a contents page ("Table of Contents..." and its kin), judged on the text of real pages (what the text recognizer read from pages of a 607-page comic omnibus), and the run of pages that continue a contents page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isContentsHeading, isContinuedHeading, contentsPageScore, contentsRunOf, listsEntries, extractContentsEntries } from '../src/renderer/chapters.js';
import { analysePage, headedList, ocrPage, artPage, ART_LETTERING } from './helpers/ocr-page.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/comic-ocr-star-wars.json', import.meta.url), 'utf8'));
// the analysis of one page of the omnibus, as the reader does it for a comic (a comic's page needs the heading)
export const analyse = (page, maxNumber = 607) => analysePage(page, { headingRequired: true }, maxNumber);

test('the heading of a contents page, with what a designer sets around it: an ellipsis, a colon, quotes, a dash, "(continued)", capitals', () => {
  for (const heading of ['Table of Contents', 'Table of Contents...', 'Table of Contents…', 'TABLE OF CONTENTS', 'Table of Contents:', '"Table of Contents"', '“Table of Contents”', '- Table of Contents -', '— TABLE OF CONTENTS —', 'Table of Contents (continued)', 'Table of Contents (cont.)', 'Contents (continued)', 'CONTENTS (CONTINUED)', "Contents (cont'd)", 'Table of Contents  ...', 'table  of   contents', 'Contents', 'CONTENTS', 'Contents...', 'Contents:', 'CONTENTS …', 'Inhalt', 'Inhaltsverzeichnis', 'Sommaire', 'Table des matières', 'Índice', 'Índice general', 'Sumario', 'Sumário', 'Sommario', 'Tabla de contenidos', 'Tabla de contenido']) assert.equal(isContentsHeading(heading), true, JSON.stringify(heading));
});

test('the words of the other languages are headings with or without their accents (the text recognizer reads English only and leaves them out), and Spanish and Portuguese "Contenido(s)" and "Conteúdo" are headings', () => {
  for (const heading of ['Table des matieres', 'TABLE DES MATIERES', 'Table des matiéres', 'TABLE DES MATIÈRES', 'Indice general', 'ÍNDICE', 'Indice', 'Contenido', 'CONTENIDOS', 'Contenidos...', 'Conteúdo', 'Conteudo', 'CONTEÚDO', 'Inhaltsübersicht', 'Inhaltsubersicht', 'Tabla de Contenidos', 'SOMMARIO', 'Sumário']) assert.equal(isContentsHeading(heading), true, JSON.stringify(heading));
  for (const text of ['Indices', 'Index', 'Contenu', 'Indice general del libro de recetas', 'Contenido de la caja']) assert.equal(isContentsHeading(text), false, JSON.stringify(text));
});

test('"Table of Contents" in a short line with a few other words is a heading; in a sentence it is not, and it is not a link back to the contents ("Back to Table of Contents" at the foot of every page of an e-book)', () => {
  for (const heading of ['Star Wars Table of Contents', 'Table of Contents - Volume 1', 'Table of Contents: Part One', 'THE TABLE OF CONTENTS', 'Table of Contents Vol. 2', 'Table of Contents and Index']) assert.equal(isContentsHeading(heading), true, JSON.stringify(heading));
  for (const text of ['see the Table of Contents on page 5 for more', 'The Table of Contents is on the next page of this book', 'a table of contents for the whole series is given at the end']) assert.equal(isContentsHeading(text), false, JSON.stringify(text));
  for (const text of ['Back to Table of Contents', 'BACK TO TABLE OF CONTENTS', 'Return to Table of Contents', 'Go to Table of Contents', 'Jump to Table of Contents', 'See Table of Contents', 'Back to the Table of Contents', '< Back to Table of Contents', 'Open Table of Contents', 'Back - Table of Contents', 'Return: Table of Contents', 'Go: Table of Contents', 'Jump: Table of Contents']) assert.equal(isContentsHeading(text), false, JSON.stringify(text));
});

test('the long phrase read from a picture with a letter or two wrong is still the heading; a real word in its place is not ("Table of Constants")', () => {
  for (const heading of ['Tabie of Contents', 'Table of Contenls...', 'Tab1e of C0ntents', 'TABLE OF CONTENTS.', 'Tabl of Contents', 'Table of Content', 'Tables of Contents']) assert.equal(isContentsHeading(heading), true, JSON.stringify(heading));
  for (const text of ['Table of Contests and Cats', 'Cable of Content Zeros', 'Tables of Discontent', 'Table of Constants', 'TABLE OF CONSTANTS', 'Table of Contexts', 'Table of Concepts', 'Table of Contacts', 'Table of Contests', 'Table of Consents', 'Candle of Contents']) assert.equal(isContentsHeading(text), false, JSON.stringify(text));
});

test('what is not the heading: the single word in running text or a longer line, "index", an empty line, a title that merely contains "content"', () => {
  for (const text of ['', '   ', '...', 'any part of the contents', 'Contents of the box', 'The contents of this page', 'Content', 'Contexts', 'Contents 3', 'Index', 'INDEX', 'Table', 'Of Contents', 'Stranger Than Fiction: Contents Under Pressure', 'Discontents', 'Star Wars']) assert.equal(isContentsHeading(text), false, JSON.stringify(text));
  assert.equal(isContentsHeading(null), false); assert.equal(isContentsHeading(undefined), false);
});

test('the heading makes the page a contents page, also when the page lists no numbers (a comic\'s contents list has no page numbers); the page score says so', () => {
  const plain = label => contentsPageScore({ entries: [{ label, number: null }] });
  for (const label of ['Table of Contents...', 'Table of Contents', 'TABLE OF CONTENTS:']) { const score = plain(label); assert.equal(score.heading, true, label); assert.equal(score.isContents, true, label); }
  assert.equal(plain('The story so far').isContents, false); assert.equal(plain('Index').isContents, false);
});

test('on the real pages of the Star Wars Omnibus: page 3 ("Table of Contents..." above a list of the issues) is the contents page, and no other page is; no page number is listed on it', () => {
  const found = Object.entries(fixture).map(([name, page]) => [name, analyse(page)]);
  assert.deepEqual(found.filter(([, result]) => result.score.isContents).map(([name]) => name), ['p3'], JSON.stringify(found.map(([name, r]) => [name, r.score.heading, r.score.isContents])));
  const page3 = analyse(fixture.p3); assert.equal(page3.score.heading, true); assert.equal(page3.score.numbered, 0); assert.ok(page3.entries.some(entry => entry.label === 'Table of Contents'), 'the heading is a line of its own, its dots gone');
  assert.ok(page3.entries.filter(entry => /PHANTOM MENACE/.test(entry.label)).length >= 3, 'the issues are listed');
  for (const name of ['p1', 'p2', 'p4', 'p6', 'p10']) assert.equal(analyse(fixture[name]).score.isContents, false, name);
  for (const name of ['p1', 'p2', 'p4', 'p6', 'p10']) assert.equal(analysePage(fixture[name]).score.isContents, false, name + ' (the rule for a PDF)');
});

test('a heading set large over a list that has no numbers is found: the line it is merged into does not hide it (the usual layout of a comic\'s contents page)', () => {
  for (const heading of ['Table of Contents', 'CONTENTS', 'Contents', 'Table of Contents...']) for (const gap of [120, 140]) {
    const page = analysePage(headedList(heading, gap), { headingRequired: true });
    assert.equal(page.entries.length, 1, 'the heading and the list are one line of text to the page layout: ' + heading + ' / ' + gap); assert.equal(page.entries[0].parts.length, 7, 'made of the heading and six issues');
    assert.equal(page.score.heading, true, heading + ' / ' + gap); assert.equal(page.score.isContents, true, heading + ' / ' + gap);
  }
  const apart = analysePage(headedList('CONTENTS', 180), { headingRequired: true }); assert.equal(apart.entries.length, 7); assert.equal(apart.score.isContents, true, 'a heading set apart from the list is as good');
  const plainList = analysePage(headedList('A Word of Thanks', 140), { headingRequired: true }); assert.equal(plainList.score.heading, false); assert.equal(plainList.score.isContents, false, 'a merged title that is no contents heading is none');
  // the same in a text layer: "CONTENTS" in large type over a line of small type
  const item = (str, x, y, size, fontName = 'regular') => ({ str, transform: [size, 0, 0, size, x, y], width: str.length * size * 0.55, height: size, fontName });
  for (const [heading, under] of [['CONTENTS', 'Volume 2'], ['Table of Contents', 'Selected Stories']]) {
    const entries = extractContentsEntries([item(heading, 72, 700, 30, 'bold'), item(under, 72, 672, 12)], {}, 612, { columnGap: 3 });
    assert.equal(entries.length, 1); assert.equal(contentsPageScore({ entries }).isContents, true, heading + ' over ' + under);
  }
});

test('an index (the alphabetical list of "Name, 12, 45" at the back) is not a contents page, but one line with two numbers in it ("Episodes 4, 5 and 6", a date) does not make a page one', () => {
  const heading = { label: 'Contents', number: null, start: 0, rotated: false };
  const line = (label, number, text) => ({ label, number, start: 0, rotated: false, glyphs: [{ str: text }] });
  const names = count => Array.from({ length: count }, (_, i) => line('Anderson' + 'abcdefghij'[i], 10 + i * 3, 'Anderson' + 'abcdefghij'[i] + ', 12, ' + (10 + i * 3)));
  const stray = score => score.isContents;
  assert.equal(stray(contentsPageScore({ entries: [heading, line('Episodes', null, 'Episodes 4, 5 and 6'), { label: 'The Clone Wars', number: null }] })), true, 'one stray line');
  assert.equal(stray(contentsPageScore({ entries: [heading, ...names(2)] })), true, 'two such lines');
  assert.equal(stray(contentsPageScore({ entries: [heading, ...names(3)] })), false, 'three of three: an index');
  assert.equal(stray(contentsPageScore({ entries: [heading, ...names(10)] })), false, 'ten of ten: an index');
  const mixed = [heading, ...names(3), ...Array.from({ length: 10 }, (_, i) => ({ label: 'Chapter ' + 'abcdefghij'[i], number: 100 + i * 4, start: 0, rotated: false }))];
  assert.equal(contentsPageScore({ entries: mixed }).indexLike, false, 'three lines of thirteen are no index'); assert.equal(contentsPageScore({ entries: mixed }).isContents, true);
  assert.equal(contentsPageScore({ entries: [heading, ...names(3)] }).indexLike, true);
});

test('"(continued)": the second page of a contents list is a contents page that ranks by its entries, below the first page, so the first page is the one that is found and its entries are read', () => {
  assert.equal(isContinuedHeading('Contents (continued)'), true); assert.equal(isContinuedHeading('TABLE OF CONTENTS (cont.)'), true); assert.equal(isContinuedHeading("Table of Contents (cont'd)"), true); assert.equal(isContinuedHeading('Table of Contents'), false); assert.equal(isContinuedHeading('Contents'), false);
  const listing = (count, from, heading) => [{ label: heading, number: null, start: 0, rotated: false }, ...Array.from({ length: count }, (_, i) => ({ label: 'Chapter ' + (from + i), number: 10 + (from + i) * 5, start: 0, rotated: false }))];
  const first = contentsPageScore({ entries: listing(6, 1, 'Table of Contents') }), second = contentsPageScore({ entries: listing(12, 7, 'Table of Contents (continued)') });
  assert.equal(second.heading, true); assert.equal(second.isContents, true); assert.ok(first.score > second.score, 'the first page ranks higher though it lists fewer entries: ' + first.score + ' / ' + second.score);
  const scanned = [{ number: 3, score: first, links: [] }, { number: 4, score: second, links: [] }], best = scanned.filter(scan => scan.score.isContents).sort((a, b) => b.score.score - a.score.score)[0];
  assert.equal(best.number, 3); assert.deepEqual([...contentsRunOf(scanned, best)].sort((a, b) => a - b), [3, 4], 'both pages are read for the chapters');
  const alone = contentsPageScore({ entries: listing(12, 1, 'Table of Contents (continued)') }); assert.equal(alone.isContents, true, 'a book whose only contents page says "(continued)" has one'); assert.ok(alone.score > 0);
});

test('a page read from artwork is a contents page only with a heading and a few lines under it: lettering with digits beside it is no list of page numbers, and a lone "CONTENTS" in a balloon is no page of contents', () => {
  const art = analysePage(artPage()); assert.equal(art.score.numbered, ART_LETTERING.length); assert.equal(art.score.orderly, true); assert.equal(art.score.isContents, true, 'to the rule for a PDF the digits are page numbers');
  const comicArt = analysePage(artPage(), { headingRequired: true }); assert.equal(comicArt.score.isContents, false, 'to the rule for a comic they are not'); assert.equal(comicArt.score.heading, false);
  const lone = ocrPage([{ text: 'CONTENTS', x: 400, y: 600, h: 80 }, { text: 'KEEP OUT', x: 400, y: 900, h: 60 }]);
  assert.equal(analysePage(lone).score.isContents, true, 'to the rule for a PDF a heading is enough'); assert.equal(analysePage(lone, { headingRequired: true }).score.heading, true); assert.equal(analysePage(lone, { headingRequired: true }).score.isContents, false, 'a comic page needs lines under the heading');
  const three = ocrPage([{ text: 'CONTENTS', x: 400, y: 200, h: 98 }, ...['ALPHA', 'BETA', 'GAMMA'].map((text, i) => ({ text, x: 400, y: 500 + i * 100, h: 57 }))]);
  assert.equal(analysePage(three, { headingRequired: true }).score.isContents, true, 'a heading with three lines under it is a contents page'); const two = ocrPage([{ text: 'CONTENTS', x: 400, y: 200, h: 98 }, ...['ALPHA', 'BETA'].map((text, i) => ({ text, x: 400, y: 500 + i * 100, h: 57 }))]);
  assert.equal(analysePage(two, { headingRequired: true }).score.isContents, false, 'with two lines under it it is not');
  const numbered = contentsPageScore({ entries: [{ label: 'Contents', number: null }, ...Array.from({ length: 12 }, (_, i) => ({ label: 'Story ' + 'abcdefghijkl'[i], number: 5 + i * 9, start: 0, rotated: false }))], headingRequired: true }); assert.equal(numbered.isContents, true, 'a heading over a numbered list is one for a comic too');
});

test('the pages that continue a contents page: those listing numbered entries within two pages of it or of each other; a page of a few numbers, or one further away, does not', () => {
  const scan = (number, score, links = []) => ({ number, score, links });
  const lists = { numbered: 12, isContents: false, orderly: true }, few = { numbered: 3, isContents: false, orderly: true }, best = scan(5, { numbered: 20, isContents: true, orderly: true });
  assert.equal(listsEntries(scan(6, lists)), true); assert.equal(listsEntries(scan(6, few)), false); assert.equal(listsEntries(scan(6, { numbered: 12, isContents: false, orderly: false })), false); assert.equal(listsEntries(scan(6, { numbered: 0, isContents: true, orderly: true }, new Array(9).fill({}))), true, 'links count as entries');
  const run = contentsRunOf([scan(2, lists), scan(4, lists), best, scan(6, lists), scan(8, lists), scan(9, few), scan(12, lists), scan(15, lists)], best);
  assert.deepEqual([...run].sort((a, b) => a - b), [2, 4, 5, 6, 8], 'within two pages (a difference of at most 2) of the page before it in the run: 12 is four after 8 (and a page of a few numbers, 9, is none of it)'); assert.deepEqual([...contentsRunOf([best], best)], [5]);
  assert.deepEqual([...contentsRunOf([scan(1, lists), best, scan(7, lists)], best)].sort((a, b) => a - b), [5, 7], 'page 1 is four pages away');
  assert.deepEqual([...contentsRunOf([best, scan(8, lists)], best)], [5], 'a page three after the best page is not within two (forward)');
  assert.deepEqual([...contentsRunOf([scan(2, lists), best], best)], [5], 'nor three before it (backward)');
  assert.deepEqual([...contentsRunOf([best, scan(7, lists)], best)].sort((a, b) => a - b), [5, 7], 'two after it is');
});
