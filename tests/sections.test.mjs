// Run with: node --test
// Sections: the entries of an index (contents page, bookmarks, navigation) that are not chapters and sit inside one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractContentsEntries, attachStackedNumbers, chaptersFromContentsEntries, chaptersFromOutline } from '../src/renderer/chapters.js';
import { sectionsFromContentsEntries, sectionsFromOutline, headingsForPage, contentsTree, labelLooksBroken, MIN_SECTIONS } from '../src/renderer/sections.js';

const PAGE_WIDTH = 840;
const FONTS = { f1: { name: 'Helvetica', bold: false }, f2: { name: 'Helvetica-Bold', bold: true } };
const item = (str, x, y, width, size, fontName) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size, fontName });

// One row of a contents page: title, leader dots, page number at the right edge of the column.
function row({ label, number, kind = 'section', size: given, bold }, y) {
  const chapter = kind === 'chapter', size = given || (chapter ? 14 : 11), x = chapter ? 110 : 132, fontName = (bold === undefined ? chapter : bold) ? 'f2' : 'f1', width = label.length * size * 0.5;
  const dots = Math.max(3, Math.floor((400 - x - width - 12) / 3));
  if (number === null || number === undefined) return [item(label, x, y, width, size, fontName)];   // a heading with no page number
  return [item(label, x, y, width, size, fontName), item('.'.repeat(dots), x + width + 4, y, dots * 3, size, fontName), item(String(number), 400, y, String(number).length * 6, size, fontName)];
}
// The entries the reader works from, for a contents page (or pages) given as lists of rows.
function contents(...pages) {
  const entries = [];
  pages.forEach((rows, index) => {
    const found = extractContentsEntries(rows.flatMap((r, i) => row(r, 1000 - i * 22)), FONTS, PAGE_WIDTH, { columnGap: 3 });
    attachStackedNumbers(found);
    for (const entry of found) { entry.pageNumber = index + 6; entries.push(entry); }
  });
  return entries;
}
const chapter = (label, number) => ({ label, number, kind: 'chapter' });
const section = (label, number) => ({ label, number, kind: 'section' });
const resolve = entry => (Number.isFinite(entry.number) ? entry.number : null);
// Chapters written as "Chapter 3: Exploration" are found whatever else the page holds, so a test about sections does not depend on how few there are.
const numbered = rows => { let n = 0; return rows.map(r => r.kind === 'chapter' ? { ...r, label: 'Chapter ' + (++n) + ': ' + r.label } : r); };
const structure = (entries, totalPages = 260) => { const chapters = chaptersFromContentsEntries(entries); return { chapters, sections: sectionsFromContentsEntries(entries, chapters, { resolve, totalPages }) }; };

// A guide: six chapters (bold, big) with three sections each (plain, indented).
const GUIDE = [
  chapter('Getting Started', 5), section('Installing the game', 6), section('Your first hour', 12), section('Controls and menus', 20),
  chapter('Combat', 40), section('Melee weapons', 41), section('Ranged weapons', 52), section('Magic and spells', 60),
  chapter('Exploration', 80), section('Cities and towns', 82), section('Dungeons', 95), section('Hidden locations', 104),
  chapter('Crafting', 120), section('Smithing', 122), section('Alchemy', 140), section('Enchanting', 155),
  chapter('Quests', 170), section('Main story', 172), section('Side quests', 190), section('Guild quests', 205),
  chapter('Secrets', 220), section('Easter eggs', 222), section('Cheats and codes', 231), section('Achievements', 245),
];

test('sections are the entries of the contents page that are not chapters', () => {
  const { chapters, sections } = structure(contents(GUIDE));
  assert.equal(chapters.length, 6);
  assert.equal(sections.length, 18);
  assert.deepEqual(sections.slice(0, 3).map(s => s.label + '@' + s.page), ['Installing the game@6', 'Your first hour@12', 'Controls and menus@20']);
  assert.equal(sections.at(-1).label + '@' + sections.at(-1).page, 'Achievements@245');
});

test('chapters are not sections and sections are not chapters', () => {
  const { chapters, sections } = structure(contents(GUIDE));
  const chapterLabels = new Set(chapters.map(c => c.label)), sectionLabels = new Set(sections.map(s => s.label));
  for (const label of sectionLabels) assert.ok(!chapterLabels.has(label), label + ' is both');
  assert.ok(!sectionLabels.has('Combat'));
});

test('a contents list that runs over two pages still gives its sections', () => {
  const { sections } = structure(contents(GUIDE.slice(0, 12), GUIDE.slice(12)));
  assert.equal(sections.length, 18);
});

test('chapters marked with the word "chapter" and sections set in the same type are told apart', () => {
  const rows = GUIDE.map((r, i) => r.kind === 'chapter' ? { ...r, label: 'Chapter ' + (GUIDE.slice(0, i).filter(x => x.kind === 'chapter').length + 1) + ': ' + r.label } : r);
  const { chapters, sections } = structure(contents(rows));
  assert.equal(chapters.length, 6);
  assert.equal(sections.length, 18);
});

test('bold sections under chapters that are not bold are not "more prominent" than them', () => {
  let n = 0;
  const rows = GUIDE.map(r => r.kind === 'chapter' ? { ...r, label: 'Chapter ' + (++n) + ': ' + r.label, size: 12, bold: false } : { ...r, bold: true, size: 11 });
  const { chapters, sections } = structure(contents(rows));
  assert.equal(chapters.length, 6);
  assert.equal(sections.length, 18);
});

test('a book with chapters only has no sections', () => {
  const { chapters, sections } = structure(contents(GUIDE.filter(r => r.kind === 'chapter')));
  assert.equal(chapters.length, 6);
  assert.deepEqual(sections, []);
});

test('too few sections are not believed', () => {
  const few = numbered(GUIDE.filter((r, i) => r.kind === 'chapter' || i === 1 || i === 6 || i === 10));   // three sections in all
  assert.ok(few.filter(r => r.kind === 'section').length < MIN_SECTIONS);
  const found = structure(contents(few));
  assert.equal(found.chapters.length, 6);
  assert.deepEqual(found.sections, []);
});

test('sections that all sit in one chapter are not believed', () => {
  const chaptersOnly = GUIDE.filter(r => r.kind === 'chapter');
  const inOne = numbered([chaptersOnly[0], section('One', 6), section('Two', 12), section('Three', 20), section('Four', 25), ...chaptersOnly.slice(1)]);
  assert.equal(inOne.filter(r => r.kind === 'section').length >= MIN_SECTIONS, true);
  const one = structure(contents(inOne));
  assert.equal(one.chapters.length, 6);
  assert.deepEqual(one.sections, []);
  // the same sections spread over two chapters are believed
  const inTwo = numbered([chaptersOnly[0], section('One', 6), section('Two', 12), chaptersOnly[1], section('Three', 45), section('Four', 55), ...chaptersOnly.slice(2)]);
  const two = structure(contents(inTwo));
  assert.equal(two.chapters.length, 6);
  assert.equal(two.sections.length, 4);
});

test('an entry whose page runs against the order is set aside, the rest stand', () => {
  const rows = GUIDE.map(r => r.label === 'Ranged weapons' ? { ...r, number: 300 } : r);   // impossible page (past the book)
  const { sections } = structure(contents(rows));
  assert.equal(sections.length, 17);
  assert.ok(!sections.some(s => s.label === 'Ranged weapons'));
  const backwards = GUIDE.map(r => r.label === 'Alchemy' ? { ...r, number: 90 } : r);        // inside another chapter's pages
  assert.ok(!structure(contents(backwards)).sections.some(s => s.label === 'Alchemy'));
});

test('when many entries break the order, none of the sections is believed', () => {
  const broken = GUIDE.map((r, i) => r.kind === 'section' && i % 2 === 0 ? { ...r, number: r.number + 90 } : r);
  assert.deepEqual(structure(contents(broken)).sections, []);
});

test('entries before the first chapter are not sections; back matter set exactly like the sections, with a page, is listed like them (a part of the last chapter); set apart from them it is not', () => {
  const plain = [section('Introduction', 3), ...GUIDE, section('Glossary', 250), section('Index', 255), section('About the Author', 258)];
  const { sections } = structure(contents(plain));
  assert.ok(!sections.some(s => s.label === 'Introduction'), 'before the first chapter');
  for (const label of ['Glossary', 'Index', 'About the Author']) assert.ok(sections.some(s => s.label === label), label + ' is set like the sections: the text next to a number that is not a chapter (Natural Wonders of the World lists its Directory, Glossary, Index and Acknowledgments so)');
  assert.equal(sections.length, 21);
  const apart = [...GUIDE, { label: 'Glossary', number: 250, kind: 'section', size: 13, bold: true }, { label: 'Index', number: 255, kind: 'section', size: 13, bold: true }, { label: 'Credits', number: null, kind: 'section' }];
  const found = structure(contents(apart)).sections;
  for (const label of ['Glossary', 'Index', 'Credits']) assert.ok(!found.some(s => s.label === label), label + ' set bigger and bolder than the sections, or with no page, ends the last chapter');
  assert.equal(found.length, 18);
});

test('a heading set bigger than the chapters that did not become a chapter is not a section', () => {
  const rows = GUIDE.map(r => r.label === 'Melee weapons' ? { ...r, kind: 'chapter', size: 18, label: 'Weapons Big Heading' } : r);
  const entries = contents(rows), chapters = chaptersFromContentsEntries(entries).filter(c => c.label !== 'Weapons Big Heading');
  const sections = sectionsFromContentsEntries(entries, chapters, { resolve, totalPages: 260 });
  assert.ok(!sections.some(s => s.label === 'Weapons Big Heading'));
});

test('no chapters means no sections', () => {
  assert.deepEqual(sectionsFromContentsEntries(contents(GUIDE), [], { resolve, totalPages: 260 }), []);
  assert.deepEqual(sectionsFromContentsEntries([], [], { resolve }), []);
  assert.deepEqual(sectionsFromContentsEntries(contents(GUIDE), chaptersFromContentsEntries(contents(GUIDE))), []);
});

// ---- what the survey of real contents pages taught ----
const chaptersOnly = GUIDE.filter(r => r.kind === 'chapter');
const withAppendix = () => {   // ... the last chapter, then a chapter-styled APPENDIX (not a chapter of the list) with entries of its own
  const rows = [...GUIDE, { label: 'APPENDIX: GAME STATS', number: 240, kind: 'chapter' }, section('American Stats', 241), section('British Stats', 246), section('German Stats', 252)];
  return rows;
};

test('a chapter-styled heading that is not a chapter (an appendix) ends the chapter before it', () => {
  const entries = contents(withAppendix()), chapters = chaptersFromContentsEntries(entries).filter(c => !/APPENDIX/.test(c.label));
  const sections = sectionsFromContentsEntries(entries, chapters, { resolve, totalPages: 260 });
  assert.equal(sections.length, 18);
  assert.ok(!sections.some(s => /Stats/.test(s.label)), 'the appendix entries must not be sections of the last chapter');
});

test('a publisher\u2019s imprint lines on the contents page (bold, no page number) do not end the chapter', () => {
  const rows = [...GUIDE.slice(0, 8), { label: 'Prima Games', number: null, kind: 'chapter', size: 14 }, { label: 'A Division of Random House, Inc', number: null, kind: 'chapter' }, { label: 'www.primagames.com', number: null, kind: 'chapter' }, ...GUIDE.slice(8)];
  const { chapters, sections } = structure(contents(rows));
  assert.equal(chapters.length, 6);
  assert.equal(sections.length, 18);
});

test('a heading with no page number, set like the chapters, ends the chapter before it', () => {
  const rows = [...GUIDE.slice(0, 12), { label: 'THE ATLAS', number: null, kind: 'chapter' }, section('Creatures', 45), section('Bandits', 46), ...GUIDE.slice(12)];
  const entries = contents(rows), chapters = chaptersFromContentsEntries(entries);
  assert.equal(chapters.length, 6);
  const report = {}, sections = sectionsFromContentsEntries(entries, chapters, { resolve, totalPages: 260, report });
  assert.ok(!sections.some(s => s.label === 'Creatures' || s.label === 'Bandits'), 'sections of the missed part are not shown under Exploration');
  assert.equal(sections.length, 18);
  assert.ok(report.skipped.boundary >= 1);
});

test('a "Chapter 4" line whose page could not be read ends the chapter before it (chapters told by the word)', () => {
  let n = 0;
  const rows = GUIDE.map(r => r.kind === 'chapter' ? { ...r, label: 'Chapter ' + (++n) + ': ' + r.label } : r);
  const at = rows.findIndex(r => r.label.startsWith('Chapter 4'));
  rows[at] = { ...rows[at], number: null };               // the number is unreadable
  const entries = contents(rows), chapters = chaptersFromContentsEntries(entries);
  assert.ok(chapters.length >= 5);
  const sections = sectionsFromContentsEntries(entries, chapters.filter(c => !/Chapter 4/.test(c.label)), { resolve, totalPages: 260 });
  assert.ok(!sections.some(s => ['Smithing', 'Alchemy', 'Enchanting'].includes(s.label)), 'Crafting sections must not go under Chapter 3');
  assert.ok(sections.some(s => s.label === 'Melee weapons'));
});

test('sections that share a page are all kept (a contents page may start three sections on one page)', () => {
  const rows = GUIDE.map(r => r.label === 'Ranged weapons' ? { ...r, number: 41 } : r.label === 'Magic and spells' ? { ...r, number: 41 } : r);
  assert.equal(structure(contents(rows)).sections.length, 18);
});

test('a contents list repeated on several pages of the book lists each section once', () => {
  const found = structure(contents(GUIDE, GUIDE));
  assert.equal(found.chapters.length, 6);
  assert.equal(found.sections.length, 18);
});

test('chapters told by type may hold entries that say "chapter" (Episode IV > Chapter 1: ...)', () => {
  const rows = [chapter('Episode IV', 6), section('Chapter 1: Negotiations', 7), section('Chapter 2: Captured', 12), section('Chapter 3: Rescue', 16),
    chapter('Episode V', 40), section('Chapter 1: The Escape', 42), section('Chapter 2: Cloud City', 52), section('Chapter 3: Rebels', 60),
    chapter('Episode VI', 80), section('Chapter 1: Jabba', 82), section('Chapter 2: The Desert', 95), section('Chapter 3: Endor', 104),
    chapter('Bonus Features', 120), section('Minikits', 122), chapter('Secrets', 170), section('Cheat codes', 172), chapter('Credits Roll', 220), section('Extras', 222)];
  const { chapters, sections } = structure(contents(rows));
  assert.ok(chapters.length >= 5);
  assert.ok(sections.some(s => s.label === 'Chapter 2: Cloud City'), sections.map(s => s.label).join('|'));
});

test('garbled or wrapped titles are recognised', () => {
  for (const bad of ['OfATH fACTORY', 'GAMf PlAY TIPS', 'zyxwvutsrqponmlkjihgfedcbaZYXWVUTSRQPONMLKJIHGFEDCBA', 'and Colonization', 'with Emergencies', '(APR)', 'The Forest Golem and', 'Victory Conditions:', '~ ,....., a', 'Chapter ..... 12 ....', 'ok']) assert.equal(labelLooksBroken(bad), true, bad);
  for (const fine of ['Sign In', 'Vitamin A', 'iPhone Tips', 'NPCs and Allies', 'Mission 14: MELTDOWN', 'N64 Missions', 'Level 4-2', 'The Fire Genie', 'FAQs', 'Getting Started', 'World 3: Fortress', 'DualShock Controls', 'Melee weapons']) assert.equal(labelLooksBroken(fine), false, fine);
});

test('broken section titles are set aside; too many of them and there are no sections', () => {
  const some = GUIDE.map(r => r.label === 'Dungeons' ? { ...r, label: 'and Hidden Rooms' } : r);
  const found = structure(contents(some));
  assert.equal(found.sections.length, 17);
  const many = GUIDE.map((r, i) => r.kind === 'section' && i % 3 === 0 ? { ...r, label: 'zyxwvutsrqponm ' + r.label } : r);
  assert.deepEqual(structure(contents(many)).sections, []);
});

test('chapters with garbled titles give no sections', () => {
  const garbled = numbered(GUIDE).map(r => r.kind === 'chapter' ? { ...r, label: r.label.replace(/[aeiou]/g, m => m === 'e' ? 'f' : m).toUpperCase().replace(/([A-Z]{3})([A-Z])/g, '$1$2') } : r);
  const entries = contents(garbled), chapters = chaptersFromContentsEntries(entries);
  const report = {};
  const chapterEntriesBroken = chapters.map(c => ({ ...c, label: 'HfADOUARHRS OfATH' }));
  assert.deepEqual(sectionsFromContentsEntries(entries, chapterEntriesBroken, { resolve, totalPages: 260, report }), []);
  assert.equal(report.verdict, 'chapter titles garbled');
});

test('many sections under one chapter that is not the last are believed; not under the last, not when few', () => {
  const teams = Array.from({ length: 14 }, (_, i) => section('Team ' + String.fromCharCode(65 + i) + 'ville', 82 + i));
  const okRows = numbered([chaptersOnly[0], chaptersOnly[1], chaptersOnly[2], ...teams, chaptersOnly[3], chaptersOnly[4], chaptersOnly[5]]);
  const ok = structure(contents(okRows));
  assert.equal(ok.chapters.length, 6);
  assert.equal(ok.sections.length, 14);
  const nearlyAll = numbered([chaptersOnly[0], chaptersOnly[1], chaptersOnly[2], ...teams, { ...section('Odd One', 500), number: 30 }, chaptersOnly[3], chaptersOnly[4], chaptersOnly[5]]);
  assert.equal(structure(contents(nearlyAll)).sections.length, 14);   // one of fifteen set aside: still believed
  const lastRows = numbered([...chaptersOnly.slice(0, 5), { ...chaptersOnly[5] }, ...Array.from({ length: 14 }, (_, i) => section('Bonus ' + String.fromCharCode(65 + i) + 'ville', 79 + i))]);
  assert.deepEqual(structure(contents(lastRows)).sections, []);
  const fewRows = numbered([chaptersOnly[0], chaptersOnly[1], chaptersOnly[2], ...teams.slice(0, 6), chaptersOnly[3], chaptersOnly[4], chaptersOnly[5]]);
  assert.deepEqual(structure(contents(fewRows)).sections, []);
});

// ---- outlines (bookmarks / navigation) ----
const outline = [
  ['Preface', 3, 0],
  ['Part One: Basics', 9, 0], ['Chapter 1', 10, 1], ['The idea', 11, 2], ['A first example', 18, 2], ['Chapter 2', 30, 1], ['Tools', 32, 2], ['Workflow', 41, 2],
  ['Chapter 3', 60, 1], ['Set-up', 61, 2], ['Practice', 70, 2], ['Chapter 4', 90, 1], ['Rules', 93, 2], ['Exceptions', 101, 2],
  ['Chapter 5', 120, 1], ['Method', 125, 2], ['Results', 135, 2], ['Chapter 6', 150, 1], ['Case study', 152, 2], ['Summary', 170, 2],
  ['Appendix', 190, 0], ['A. Tables', 191, 1], ['B. Answers', 195, 1],
].map(([label, page, depth]) => ({ label, page, depth }));

test('sections from bookmarks: the level below the chapters, each under a chapter', () => {
  const chapters = chaptersFromOutline(outline, { totalPages: 200 }), sections = sectionsFromOutline(outline, { totalPages: 200 });
  assert.ok(chapters.length >= 6);
  assert.deepEqual(sections.map(s => s.label), ['The idea', 'A first example', 'Tools', 'Workflow', 'Set-up', 'Practice', 'Rules', 'Exceptions', 'Method', 'Results', 'Case study', 'Summary']);
});

test('the parts of an appendix are not sections of the last chapter', () => {
  const sections = sectionsFromOutline(outline, { totalPages: 200 });
  assert.ok(!sections.some(s => s.label === 'A. Tables' || s.label === 'B. Answers'));
});

test('bookmarks without a level below the chapters have no sections', () => {
  const flat = outline.filter(row => row.depth === 1).map(row => ({ ...row, depth: 0 }));
  assert.ok(chaptersFromOutline(flat, { totalPages: 200 }).length >= 5);
  assert.deepEqual(sectionsFromOutline(flat, { totalPages: 200 }), []);
});

test('bookmarks that give no confident chapters give no sections', () => {
  assert.deepEqual(sectionsFromOutline(outline.slice(0, 6), { totalPages: 200 }), []);
  assert.deepEqual(sectionsFromOutline([], {}), []);
  assert.deepEqual(sectionsFromOutline(undefined, {}), []);
});

test('a navigation that puts every section of a chapter at the chapter’s own start gives no sections', () => {
  // as an EPUB or MOBI whose sections are anchors inside one file per chapter: pages only tell which file
  const coarse = outline.map(row => row.depth === 2 ? { ...row, page: outline.filter(r => r.depth === 1 && r.page <= row.page).at(-1).page } : row);
  assert.ok(chaptersFromOutline(coarse, { totalPages: 200 }).length >= 6);
  assert.deepEqual(sectionsFromOutline(coarse, { totalPages: 200 }), []);
});

test('several sections beginning on one page are all kept', () => {
  const some = outline.map(row => row.label === 'A first example' ? { ...row, page: 11 } : row);   // shares a page with "The idea"
  const sections = sectionsFromOutline(some, { totalPages: 200 });
  assert.equal(sections.length, 12);
  assert.deepEqual(sections.slice(0, 2).map(s => s.label), ['The idea', 'A first example']);
});

test('sections keep what the caller attached to their bookmark (a way to go there)', () => {
  const goTo = () => 'here', rows = outline.map(row => ({ ...row, goTo }));
  const sections = sectionsFromOutline(rows, { totalPages: 200 });
  assert.ok(sections.length && sections.every(s => s.goTo === goTo));
});

// ---- what the independent code review found ----
test('a brief contents followed by the full one: the repeated chapters are the chapters again', () => {
  const found = structure(contents(chaptersOnly, GUIDE));
  assert.equal(found.chapters.length, 6);
  assert.equal(found.sections.length, 18);
});

test('a list of figures after the contents does not take the sections down with it', () => {
  const figures = Array.from({ length: 10 }, (_, i) => section('Figure ' + (i + 1) + ': Overview map', 21 + i * 3));
  const found = structure(contents([...GUIDE, ...figures]));
  assert.equal(found.chapters.length, 6);
  assert.equal(found.sections.length, 18);
  assert.ok(!found.sections.some(s => /^Figure/.test(s.label)));
});

test('two-character titles (Chinese, Japanese, Korean) are sections', () => {
  const chapters = ['基础篇', '进阶篇', '实战篇', '高级篇', '专题篇', '附加篇'], pages = [10, 40, 70, 100, 130, 160];
  const rows = chapters.flatMap((title, i) => [{ label: title, page: pages[i], depth: 0 }, { label: '概述', page: pages[i] + 2, depth: 1 }, { label: '原理', page: pages[i] + 10, depth: 1 }, { label: '方法', page: pages[i] + 20, depth: 1 }]);
  assert.equal(chaptersFromOutline(rows, { totalPages: 190 }).length, 6);
  assert.equal(sectionsFromOutline(rows, { totalPages: 190 }).length, 18);
  assert.equal(labelLooksBroken('概述'), false);
});

test('one bookmark per chapter anchored on the chapter’s own page is not a list of sections', () => {
  const chaptersRows = [10, 40, 70, 100, 130, 160].map((page, i) => ({ label: 'Chapter ' + (i + 1) + ': Topic', page, depth: 0 }));
  const lone = chaptersRows.flatMap(row => [row, { label: 'Chapter Summary', page: row.page, depth: 1 }]);
  assert.deepEqual(sectionsFromOutline(lone, { totalPages: 190 }), []);
  const mixed = chaptersRows.flatMap(row => [row, { label: 'Overview', page: row.page, depth: 1 }, { label: 'Details of it', page: row.page + 8, depth: 1 }, { label: 'Wrap up now', page: row.page + 20, depth: 1 }]);
  const sections = sectionsFromOutline(mixed, { totalPages: 190 });
  assert.equal(sections.length, 18);
  assert.equal(sections[0].label, 'Overview');
});

test('a "Further reading" bookmark under a chapter is a section, so it names its own pages', () => {
  const rows = [10, 40, 70, 100, 130, 160].flatMap((page, i) => [{ label: 'Chapter ' + (i + 1) + ': Topic', page, depth: 0 }, { label: 'First idea', page: page + 2, depth: 1 }, { label: 'Second idea', page: page + 10, depth: 1 }, { label: 'Further Reading', page: page + 25, depth: 1 }]);
  const chapters = chaptersFromOutline(rows, { totalPages: 190 }), sections = sectionsFromOutline(rows, { totalPages: 190 });
  assert.equal(sections.length, 18);
  assert.equal(headingsForPage(chapters, sections, 10 + 27).section.label, 'Further Reading');
});

test('bookmarks named after production files keep their sections (the chapters are titled from the contents page)', () => {
  const rows = [1, 2, 3, 4, 5, 6].flatMap(i => [{ label: 'F3_GoY_Ch0' + i + 'A-I', page: 10 + (i - 1) * 30, depth: 0 }, { label: 'Origins of the thing', page: 12 + (i - 1) * 30, depth: 1 }, { label: 'Later history', page: 20 + (i - 1) * 30, depth: 1 }, { label: 'What it means now', page: 28 + (i - 1) * 30, depth: 1 }]);
  assert.equal(sectionsFromOutline(rows, { totalPages: 200 }).length, 18);
  const junk = [1, 2, 3, 4, 5, 6].flatMap(i => [{ label: '~ ,....., a ' + i, page: 10 + (i - 1) * 30, depth: 0 }, { label: 'Origins of the thing', page: 12 + (i - 1) * 30, depth: 1 }, { label: 'Later history', page: 20 + (i - 1) * 30, depth: 1 }, { label: 'What it means now', page: 28 + (i - 1) * 30, depth: 1 }]);
  const report = {}; assert.deepEqual(sectionsFromOutline(junk, { totalPages: 200, report }), []); assert.equal(report.verdict, 'chapter titles garbled');
});

test('a huge outline is handled at once (no quadratic freeze)', () => {
  const rows = [];
  for (let c = 0; c < 40; c++) { rows.push({ label: 'Chapter ' + (c + 1) + ': Big', page: 1 + c * 1000, depth: 0 }); for (let s = 0; s < 1000; s++) rows.push({ label: 'Section ' + (c + 1) + '.' + (s + 1) + ' text', page: 1 + c * 1000 + s, depth: 1 }); }
  const started = Date.now(), sections = sectionsFromOutline(rows, { totalPages: 40000 });
  assert.equal(sections.length, 40000);
  assert.ok(Date.now() - started < 1500, 'took ' + (Date.now() - started) + ' ms');
});

// ---- where a page belongs ----
const CHAPTERS = [{ label: 'One', page: 10 }, { label: 'Two', page: 50 }, { label: 'Three', page: 90 }];
const SECTIONS = [{ label: 'One A', page: 12 }, { label: 'One B', page: 30 }, { label: 'Two A', page: 50 }, { label: 'Three A', page: 95 }];

test('the chapter and section a page belongs to', () => {
  const at = page => { const { chapter, section } = headingsForPage(CHAPTERS, SECTIONS, page); return [chapter?.label ?? null, section?.label ?? null]; };
  assert.deepEqual(at(5), [null, null]);            // before the first chapter
  assert.deepEqual(at(10), ['One', null]);          // a chapter page before its first section
  assert.deepEqual(at(12), ['One', 'One A']);
  assert.deepEqual(at(49), ['One', 'One B']);
  assert.deepEqual(at(50), ['Two', 'Two A']);       // a section that starts with its chapter
  assert.deepEqual(at(89), ['Two', 'Two A']);
  assert.deepEqual(at(90), ['Three', null]);        // the last section of the last chapter does not carry over
  assert.deepEqual(at(400), ['Three', 'Three A']);
});

test('when several sections begin on one page the first of them is shown for that page', () => {
  const sections = [{ label: 'One A', page: 12 }, { label: 'One A2', page: 12 }, { label: 'One B', page: 30 }];
  assert.equal(headingsForPage(CHAPTERS, sections, 12).section.label, 'One A');
  assert.equal(headingsForPage(CHAPTERS, sections, 20).section.label, 'One A');
  assert.equal(headingsForPage(CHAPTERS, sections, 30).section.label, 'One B');
});

test('no sections: only the chapter is known; nothing at all before the first chapter', () => {
  assert.deepEqual(headingsForPage(CHAPTERS, [], 60), { chapter: CHAPTERS[1], section: null });
  assert.deepEqual(headingsForPage([], SECTIONS, 60), { chapter: null, section: null });
  assert.deepEqual(headingsForPage(undefined, undefined, 1), { chapter: null, section: null });
});

test('the contents panel lists each chapter with its sections beneath', () => {
  const tree = contentsTree(CHAPTERS, SECTIONS);
  assert.deepEqual(tree.map(c => c.label + ':' + c.subitems.map(s => s.label).join('|')), ['One:One A|One B', 'Two:Two A', 'Three:Three A']);
  assert.ok(tree.every(c => c.kind === 'chapter' && c.subitems.every(s => s.kind === 'section')));
  assert.deepEqual(contentsTree(CHAPTERS, []).map(c => c.subitems.length), [0, 0, 0]);
});
