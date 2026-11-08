// Run with: node --test
// pdf-links.js (1.9.14): a PDF whose links (and bookmarks) all lead to the same page - a conversion that lost their destinations ("100 Interactive Riddles and Brain Teasers": 709 links inside the book, every one
// of them to page 2) - is mended from its own words: "Give me a clue" on the page of riddle 39 opens the page that begins "39." and "Clue:". Pure functions, and analyzeDocument over a stand-in for a pdf.js document.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PDF_LINKS_VERSION, MIN_LINKS, MIN_SHARE, MIN_SOURCE_PAGES, MIN_OUTLINE, MIN_TITLES, MENDED_SHARE, normalizeText, destinationKey, collapsedTarget, outlineCollapsed, textItems, textLines, linkText, pageSignature, buildIndex, phraseOf, resolveLink, resolveTitle, analyzeDocument, repairedPage } from '../src/renderer/pdf-links.js';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');

// ---- a little book built like the real one: title, contents (2 pages), then for every riddle its page (+ a blank), then every riddle's clue page and answer page
const RIDDLES = 12, TITLES = Array.from({ length: RIDDLES }, (_, i) => ['The Four Children', 'Mt. Everest', 'No Questions Asked', 'A Shorter Word', 'Odd Addition', 'Annas Birthday', 'So Fragile', 'A Single Stroke', 'The Riddle of Eugene', 'The Thirsty Horse', 'If You Share Me', 'The Words Party'][i]);
const line = (y, str, x = 77, width = str.length * 6, height = 12) => ({ str, transform: [12, 0, 0, 12, x, y], width, height });
function book({ broken = true } = {}) {
  const pages = [], annotations = [], add = (items, links = []) => { pages.push(items); annotations.push(links); return pages.length; };
  const dest = [{ num: 2, gen: 0 }, { name: 'XYZ' }, 76.5, 720, 0], link = rect => ({ subtype: 'Link', rect, dest });
  add([]);                                                                  // 1: blank
  add([line(700, 'Riddles Book'), line(670, 'By Puzzleland')]);               // 2
  const contents = add([line(700, 'Table of Contents'), ...TITLES.slice(0, 6).map((t, i) => line(670 - i * 20, (i + 1) + '. ' + t))], TITLES.slice(0, 6).map((t, i) => link([77, 666 - i * 20, 200, 678 - i * 20])));   // 3 (a contents page: a list)
  add([...TITLES.slice(6).map((t, i) => line(700 - i * 20, (i + 7) + '. ' + t)), line(560, 'The end')], TITLES.slice(6).map((t, i) => link([77, 696 - i * 20, 200, 708 - i * 20])));   // 4 (the rest of the list)
  const riddle = [], clue = [], answer = [];
  for (let n = 1; n <= RIDDLES; n++) {   // riddle pages; the first of a section has its label before the number ("#1-6")
    riddle[n] = add([...(n === 1 || n === 7 ? [line(720, '#' + n + '-' + (n + 5))] : []), line(676, n + '. ' + TITLES[n - 1]), line(646, 'A riddle about number ' + n + ' that goes on for a while'), line(617, 'Give me a clue | Answer', 77, 148)], [link([77, 614, 168, 631]), link([179, 614, 225, 631])]);
    add([]);
  }
  for (let n = 1; n <= RIDDLES; n++) {
    clue[n] = add([line(689, n + '.'), line(656, 'Clue: think about ' + n), line(627, 'See Answer | Go Back to the Riddle', 77, 200)], [link([77, 624, 130, 641]), link([140, 624, 280, 641])]);
    answer[n] = add([line(689, n + '.'), line(656, 'Answer: it is ' + n), line(627, 'Go Back | Go to the Next Riddle', 77, 190)], n < RIDDLES ? [link([77, 624, 120, 641]), link([130, 624, 266, 641])] : [link([77, 624, 120, 641])]);
  }
  const doc = {
    numPages: pages.length,
    getPage: async n => ({ getAnnotations: async () => annotations[n - 1].map(a => ({ ...a, dest: broken ? a.dest : [{ num: 10 + n, gen: 0 }, { name: 'XYZ' }, 0, 700, 0] })), getTextContent: async () => ({ items: pages[n - 1] }), cleanup() {} }),
    getDestination: async name => null,
    getPageIndex: async ref => (ref.num === 2 ? 1 : ref.num - 11),
    getOutline: async () => TITLES.map((title, i) => ({ title: (i + 1) + '. ' + title, dest: broken ? dest : [{ num: 12 + i, gen: 0 }, { name: 'XYZ' }, 0, 700, 0] })),
  };
  return { doc, pages, riddle, clue, answer, contents };
}

test('words and numbers: what normalizeText keeps, and the key of a destination', () => {
  assert.equal(normalizeText('  39. The Wedding Paradox '), '39 the wedding paradox'); assert.equal(normalizeText('Don’t Give me Water!'), 'dont give me water'); assert.equal(normalizeText(null), '');
  assert.equal(destinationKey([{ num: 2, gen: 0 }, { name: 'XYZ' }, 76.5, 720, 0]), 'r2.0/XYZ/76.5,720,0'); assert.equal(destinationKey('chapter1'), 'n:chapter1'); assert.equal(destinationKey([4, { name: 'Fit' }]), 'i4/Fit/'); assert.equal(destinationKey(null), '');
});

test('a book whose links lead to one place is found; one whose links lead to many places, or too few, is not', () => {
  const to = (n, target, pages = 5) => Array.from({ length: n }, (_, i) => ({ page: 1 + (i % pages), target }));
  assert.deepEqual(collapsedTarget(to(50, 2)), { target: 2, count: 50, share: 1 });
  assert.equal(collapsedTarget([...to(46, 2), ...to(4, 9)]).target, 2, 'a few links elsewhere (footnotes) do not matter');
  assert.equal(collapsedTarget([...to(30, 2), ...to(20, 9)]), null, '60% is not nearly all');
  assert.equal(collapsedTarget(to(9, 2)), null, 'too few links to tell'); assert.equal(collapsedTarget(to(50, 2, 2)), null, 'from two pages only');
  assert.equal(collapsedTarget(null), null); assert.equal(collapsedTarget([]), null);
  const rows = Array.from({ length: 12 }, (_, i) => ({ title: 'Chapter ' + i, target: 2 }));
  assert.deepEqual(outlineCollapsed(rows), { target: 2, count: 12 }); assert.equal(outlineCollapsed(rows.map((row, i) => ({ ...row, target: i + 2 }))), null);
  assert.equal(outlineCollapsed(rows.map(row => ({ ...row, title: 'Contents' }))), null, 'one title over and over is not a list of chapters'); assert.equal(outlineCollapsed(rows.slice(0, 5)), null);
});

test('the words a link covers: a text item with two links is cut at its separator and each part is placed along it', () => {
  const items = textItems({ items: [line(617, 'Give me a clue | Answer', 77, 148), line(600, ''), line(400, 'Elsewhere', 77, 54)] });
  assert.equal(items.length, 2, 'an empty item is not a word');
  assert.equal(linkText([77, 614, 168, 631], items), 'Give me a clue'); assert.equal(linkText([179, 614, 225, 631], items), 'Answer');
  assert.equal(linkText([168, 631, 77, 614], items), 'Give me a clue', 'a rectangle given the other way round'); assert.equal(linkText([77, 300, 200, 320], items), '', 'no words there');
  assert.equal(linkText([77, 395, 140, 415], items), 'Elsewhere', 'a whole item');
  assert.equal(linkText([77, 614, 225, 631], items), 'Give me a clue Answer', 'a link over both');
  const lines = textLines(textItems({ items: [line(646, 'second', 150, 40), line(676, 'First', 77, 30), line(646, 'a', 77, 6), line(676, 'line', 110, 24)] }));
  assert.deepEqual(lines.map(entry => entry.text), ['First line', 'a second']);
});

test('what a page is: the number it begins with and its kind - also after the label of its section, and not for a list of entries', () => {
  const lines = (...texts) => texts.map((text, i) => ({ text, y: 700 - i * 20 }));
  assert.deepEqual(pageSignature(lines('38. How Many Times', 'How many times can you subtract', 'Give me a clue | Answer')), { n: 38, kind: 'item' });
  assert.deepEqual(pageSignature(lines('38.', 'Clue: The answer is not 4 times', 'See Answer | Go Back to the Riddle')), { n: 38, kind: 'clue' });
  assert.deepEqual(pageSignature(lines('38.', 'Answer: Only once', 'Go Back')), { n: 38, kind: 'answer' });
  assert.deepEqual(pageSignature(lines('39. Hint: look at the shadow')), { n: 39, kind: 'clue' }, 'the word on the line of the number');
  assert.deepEqual(pageSignature(lines('#1-15', '1. The Four Children', 'Marys mother has four children')), { n: 1, kind: 'item' }, 'after the label of the section');
  assert.deepEqual(pageSignature(lines('#1-15', 'The Four Children')), null);
  assert.deepEqual(pageSignature(lines('12')), { n: 12, kind: null }, 'a page number alone');
  assert.equal(pageSignature(lines('Introduction', 'Welcome')), null); assert.equal(pageSignature([]), null); assert.equal(pageSignature(lines('Answer the following questions', '3 apples')), null);
});

test('the index of a book: pages by kind and number, headings (not those of a contents list), a contents page; a number that two pages claim goes to the one with the words of a page', () => {
  const { pages } = book(), index = buildIndex(pages.map(textLines0));
  assert.equal(Object.keys(index.item).length, RIDDLES); assert.equal(Object.keys(index.clue).length, RIDDLES); assert.equal(Object.keys(index.answer).length, RIDDLES);
  assert.equal(index.contents, 3, 'the page called Table of Contents'); assert.equal(index.sigs[3], undefined, 'a list of entries is not riddle 1');
  assert.equal(index.headings['1 the four children'], index.item[1], 'the heading of riddle 1 is on its own page, not in the list'); assert.equal(index.headings['7 so fragile'], index.item[7]);
  const twice = buildIndex([[{ text: '5. A riddle' }, { text: 'with the words of a whole page, many many words here' }], [{ text: '5. A riddle' }]]);
  assert.equal(twice.item[5], 1, 'the page with the words wins over the stub');
  const same = buildIndex([[{ text: '5. First riddle here' }, { text: 'some words on the page' }], [{ text: '5. Second riddle here' }, { text: 'some words on the page too' }]]);
  assert.equal(same.item[5], undefined, 'two pages of the same weight: the number says nothing');
});
const textLines0 = items => textLines(textItems({ items }));

test('what a link says: the next riddle, a clue, an answer, back to the riddle, back, the contents, or the words of a heading', () => {
  assert.deepEqual(phraseOf('Give me a clue'), { to: 'clue', step: 0 }); assert.deepEqual(phraseOf('Answer'), { to: 'answer', step: 0 }); assert.deepEqual(phraseOf('See Answer'), { to: 'answer', step: 0 }); assert.deepEqual(phraseOf('Show Solution'), { to: 'answer', step: 0 });
  assert.deepEqual(phraseOf('Go to the Next Riddle'), { to: 'item', step: 1 }); assert.deepEqual(phraseOf('Previous Puzzle'), { to: 'item', step: -1 }); assert.deepEqual(phraseOf('Go Back to the Riddle'), { to: 'item', step: 0 });
  assert.deepEqual(phraseOf('Go Back'), { to: 'back' }); assert.deepEqual(phraseOf('Table of Contents'), { to: 'contents' }); assert.deepEqual(phraseOf('Get a Hint'), { to: 'clue', step: 0 });
  assert.deepEqual(phraseOf('39. The Wedding Paradox'), { to: 'heading', key: '39 the wedding paradox' }); assert.equal(phraseOf(''), null); assert.equal(phraseOf('   '), null);
});

test('links of the little book: every link of every page goes where its words say', () => {
  const { pages, riddle, clue, answer, contents } = book(), index = buildIndex(pages.map(textLines0));
  const go = (page, text, trail) => resolveLink(index, { page, text, trail });
  for (let n = 1; n <= RIDDLES; n++) {
    assert.equal(go(riddle[n], 'Give me a clue'), clue[n], 'clue ' + n); assert.equal(go(riddle[n], 'Answer'), answer[n], 'answer ' + n);
    assert.equal(go(clue[n], 'See Answer'), answer[n]); assert.equal(go(clue[n], 'Go Back to the Riddle'), riddle[n]);
    assert.equal(go(answer[n], 'Go Back'), riddle[n], 'back without a trail: the riddle'); assert.equal(go(answer[n], 'Go to the Next Riddle'), n < RIDDLES ? riddle[n + 1] : null, 'next after ' + n);
  }
  assert.equal(go(answer[3], 'Go Back', { from: clue[3], to: answer[3] }), clue[3], 'back goes to where the person came from, when they came by a link to this page');
  assert.equal(go(answer[3], 'Go Back', { from: clue[3], to: answer[4] }), riddle[3], 'a trail that ends elsewhere is not this one'); assert.equal(go(answer[3], 'Go Back', { from: answer[3], to: answer[3] }), riddle[3]);
  assert.equal(go(contents, '4. A Shorter Word'), riddle[4], 'an entry of the contents: the heading of its page'); assert.equal(go(contents, '1. The Four Children'), riddle[1]);
  assert.equal(go(clue[2], 'Table of Contents'), contents, 'the contents page'); assert.equal(go(riddle[2], 'Something else entirely'), null);
  assert.equal(go(riddle[2] + 1, 'Answer'), answer[2], 'the page after a riddle that has no number of its own is the rest of that riddle'); assert.equal(go(2, 'Answer'), null, 'a page that is not a riddle, clue or answer has no number');
  assert.equal(resolveTitle(index, '9. The Riddle of Eugene'), riddle[9]); assert.equal(resolveTitle(index, 'Nothing'), null); assert.equal(resolveTitle(null, 'x'), null); assert.equal(resolveTitle(index, ''), null);
});

test('analyzeDocument over the little book: found collapsed, with the index; and a repaired link or bookmark opens the page the words name', async () => {
  const { doc, riddle, clue, answer } = book(); const ticks = []; const found = await analyzeDocument(doc, { tick: async () => { ticks.push(1); } });
  assert.equal(found.version, PDF_LINKS_VERSION); assert.equal(found.collapsed.page, 2); assert.equal(found.outlinePage, 2); assert.ok(found.collapsed.count >= 40 && found.collapsed.share >= 0.99); assert.equal(found.outline, true); assert.ok(found.index && ticks.length >= 1);
  const itemsOf = async n => textItems(await (await doc.getPage(n)).getTextContent());
  const ask = async (page, rect) => repairedPage(found, { page, rect }, { clicked: 2, getItems: itemsOf });
  assert.equal(await ask(riddle[5], [77, 614, 168, 631]), clue[5]); assert.equal(await ask(riddle[5], [179, 614, 225, 631]), answer[5]); assert.equal(await ask(clue[5], [77, 624, 130, 641]), answer[5]);
  assert.equal(await ask(answer[5], [130, 624, 266, 641]), riddle[6], 'the next riddle');
  assert.equal(await repairedPage(found, { page: riddle[5], rect: [77, 614, 168, 631] }, { clicked: 9, getItems: itemsOf }), 0, 'a link that does lead somewhere else is left alone');
  assert.equal(await repairedPage(found, { page: riddle[5], rect: [77, 614, 168, 631] }, { clicked: 2, getItems: async () => { throw new Error('unreadable'); } }), 0, 'a page whose words cannot be read: left to the PDF');
  assert.equal(await repairedPage(found, { title: '4. A Shorter Word' }, { clicked: 2 }), riddle[4], 'a bookmark'); assert.equal(await repairedPage(found, { title: 'Unknown' }, { clicked: 2 }), 0);
  assert.equal(await repairedPage(null, { page: 1, rect: [0, 0, 1, 1] }, { clicked: 2, getItems: itemsOf }), 0); assert.equal(await repairedPage(found, null, {}), 0);
});

test('analyzeDocument leaves a book whose links work alone, and one whose links all say the same words (a "Back to contents" on every page)', async () => {
  const healthy = await analyzeDocument(book({ broken: false }).doc); assert.deepEqual(healthy, { version: PDF_LINKS_VERSION, collapsed: null, outline: false, outlinePage: 0, index: null });
  const uniform = book(); const original = uniform.doc.getPage;
  uniform.doc.getPage = async n => { const page = await original(n); const items = (await page.getTextContent()).items; return { ...page, getAnnotations: async () => (items.length ? [{ subtype: 'Link', rect: [77, 100, 200, 112], dest: [{ num: 2, gen: 0 }, { name: 'XYZ' }, 0, 0, 0] }] : []), getTextContent: async () => ({ items: [...items, line(100, 'Back to Contents', 77, 100)] }) }; };
  uniform.doc.getOutline = async () => [];
  const same = await analyzeDocument(uniform.doc); assert.equal(same.collapsed, null, 'one phrase over and over is a real link, not a lost one'); assert.equal(same.outline, false);
  const closed = await analyzeDocument(book().doc, { isStale: () => true }); assert.equal(closed, null, 'the book was closed');
  const none = await analyzeDocument({ numPages: 3, getPage: async () => ({ getAnnotations: async () => [], getTextContent: async () => ({ items: [] }), cleanup() {} }), getOutline: async () => null }); assert.equal(none.collapsed, null);
  const broken = await analyzeDocument({ numPages: 3, getPage: async () => { throw new Error('damaged'); }, getOutline: async () => { throw new Error('damaged'); } }); assert.equal(broken.collapsed, null, 'pages that cannot be read are skipped');
});

test('the reader wires it in: the links and the bookmarks ask it, the verdict is kept per book, a closed book drops it', () => {
  assert.ok(reader.includes("import { PDF_LINKS_VERSION, analyzeDocument as analyzeLinkDestinations, repairedPage as repairedLinkPage, textItems as linkTextItems } from './pdf-links.js';"));
  assert.ok(reader.includes("link.onclick=event=>{event.preventDefault();navigatePdfDestination(destination,generation,{page:number,rect:annotation.rect});};"), 'a link names its page and its box');
  assert.ok(reader.includes("nestedToc(outline,0,item=>navigatePdfDestination(item.dest,generation,{title:item.title}));"), 'the contents panel');
  assert.ok(reader.includes("goTo:()=>navigatePdfDestination(item.dest,generation,{title:item.title})"), 'the chapter rows');
  assert.ok(reader.includes("page=found&&((await repairedOutlinePage(item,found,generation))||found)"), 'the rows carry the mended page');
  assert.ok(reader.includes("key=book?.id?readerCacheKey('pdf-links',book):null"), 'kept per book (its size and date are in the key)');
  assert.ok(reader.includes("if(generation===readerGeneration)void pdfLinkRepair(generation);"), 'looked at once the first page is there, scrolling documents too');
  assert.ok(reader.includes("pdfLinks&&pdfLinks.generation===generation"), 'a state of another book (another generation) is never used');
  assert.ok(reader.includes("const PDF_LINKS_MAX_BYTES=120*1024*1024,PDF_LINKS_REMOTE_MAX_BYTES=25*1024*1024,PDF_LINKS_CLICK_WAIT_MS=2500,PDF_LINKS_OUTLINE_WAIT_MS=4000;") && reader.includes("Number(currentBook?.bytes)>PDF_LINKS_MAX_BYTES||(currentBook?.remote&&!(Number(currentBook?.bytes)<=PDF_LINKS_REMOTE_MAX_BYTES)))return Promise.resolve(null);"), 'a very big book is not looked at, nor a streamed one that is not small');
  assert.ok(reader.includes("pdfLinkTrail&&pdfLinkTrail.generation===generation"));
  assert.ok(/if\(hint\)\{const repaired=await repairedPdfPage\(destination,hint,generation\);if\(generation!==readerGeneration\)return;if\(repaired\)\{/.test(reader), 'asked before the PDF\'s own destination is used');
  assert.ok(/if\(pdfContinuous\)await pdfContinuous\.goTo\(repaired,\{fraction:0\}\);else await showPdfPage\(repaired,generation\);/.test(reader), 'both kinds of document');
});

// ---- the second review: a healthy book is not hijacked, only a book most of whose links can be mended is mended, the thresholds sit where they are said to, the index is read with its own keys
const fakeBook = ({ pages, links = {}, outline = [], destKey = n => ({ num: 2, gen: 0 }) }) => ({
  numPages: pages.length, asked: { index: 0, annotations: 0 },
  getPage: async n => ({ getAnnotations: async () => (links[n] || []).map(([rect, dest]) => ({ subtype: 'Link', rect, dest })), getTextContent: async () => ({ items: pages[n - 1] }), cleanup() {} }),
  getDestination: async () => null,
  getPageIndex: async function (ref) { this.asked.index++; return ref.num - 1; },
  getOutline: async () => outline,
});
const DEST = [{ num: 2, gen: 0 }, { name: 'XYZ' }, 0, 700, 0];
const TITLES2 = ['Cell Division', 'Genetics', 'Evolution', 'Ecology', 'Energy', 'Enzymes', 'Membranes', 'Proteins', 'Respiration', 'Photosynthesis'];

test('a healthy book whose links all lead to one page is left alone: the words of its links are on that page (a foot "Cell Division" that leads to the contents, a glossary), or the links cannot be told where to go', async () => {
  // contents page (3) lists the chapters; every chapter page (4..13) has a footer link with the chapter title back to the contents (page 3)
  const pages = [[], [line(700, 'A manual')], [line(700, 'Contents'), ...TITLES2.map((t, i) => line(670 - i * 20, t))]], links = {}, to3 = [{ num: 3, gen: 0 }, { name: 'XYZ' }, 0, 700, 0];
  TITLES2.forEach((title, i) => { const other = TITLES2[(i + 1) % TITLES2.length]; pages.push([line(700, title), line(660, 'Some words about it'), line(100, other, 77, 100)]); links[4 + i] = [[[77, 98, 180, 112], to3]]; });
  const doc = fakeBook({ pages, links }), found = await analyzeDocument(doc);
  assert.deepEqual(found, { version: PDF_LINKS_VERSION, collapsed: null, outline: false, outlinePage: 0, index: null }, 'the contents page is where the foot links say: their words are the titles it lists');
  // a glossary: every term (45 of them, from several pages) leads to page 5, whose text holds the terms
  const gloss = [[], [line(700, 'A textbook')], [], [], [line(700, 'Glossary'), ...Array.from({ length: 45 }, (_, i) => line(680 - i * 12, 'term' + String.fromCharCode(97 + (i % 26)) + i))]], glinks = {};
  for (let p = 6; p < 12; p++) { gloss.push([line(700, 'Chapter ' + p), ...Array.from({ length: 8 }, (_, k) => line(660 - k * 20, 'term' + String.fromCharCode(97 + ((p * 8 + k) % 26)) + ((p - 6) * 8 + k), 77, 60))]); glinks[p] = Array.from({ length: 8 }, (_, k) => [[77, 656 - k * 20, 140, 672 - k * 20], [{ num: 5, gen: 0 }, { name: 'XYZ' }, 0, 700, 0]]); }
  const glossary = await analyzeDocument(fakeBook({ pages: gloss, links: glinks })); assert.equal(glossary.collapsed, null, 'terms that are on the glossary page lead to it');
  // links whose words say nothing the book can use ("Home", "Menu", "Index"): three different phrases to the same page, none of them mendable
  const menu = [[], [line(700, 'Title page')]], mlinks = {};
  for (let p = 3; p <= 12; p++) { menu.push([line(700, 'Page ' + p), line(100, 'Home | Menu | Index', 77, 160)]); mlinks[p] = [[[77, 98, 110, 112], DEST], [[120, 98, 160, 112], DEST], [[170, 98, 205, 112], DEST]]; }
  assert.equal((await analyzeDocument(fakeBook({ pages: menu, links: mlinks }))).collapsed, null, 'a link that cannot be mended is a link the PDF knows better');
  assert.notEqual(resolveLink(buildIndex(pages.map(textLines0)), { page: 4, text: 'Genetics' }), null, 'by its words alone that link would go to the chapter it names');
  assert.equal(await repairedPage({ version: PDF_LINKS_VERSION, collapsed: { page: 3, count: 9, share: 1 }, outline: false, outlinePage: 0, index: buildIndex(pages.map(textLines0)) }, { page: 4, rect: [77, 98, 180, 112] }, { clicked: 3, getItems: async n => textItems({ items: pages[n - 1] }) }), 0, 'and a click whose words are on the page it leads to is left to the PDF even when a verdict exists');
});

test('only a book most of whose links - and, apart, most of whose bookmarks - can be mended is mended; the thresholds sit where they are said to (at least 10 links, 85%, 3 pages, 3 phrases; 8 bookmarks, 5 titles; 60% mended)', async () => {
  const to = (n, target, pages = 5) => Array.from({ length: n }, (_, i) => ({ page: 1 + (i % pages), target }));
  assert.ok(collapsedTarget(to(10, 2)) && !collapsedTarget(to(9, 2)) && MIN_LINKS === 10, 'ten links, not nine');
  assert.ok(collapsedTarget([...to(17, 2), ...to(3, 9)]) && !collapsedTarget([...to(84, 2), ...to(16, 9)]) && MIN_SHARE === 0.85, '85 of 100, not 84');
  assert.ok(collapsedTarget(to(30, 2, 3)) && !collapsedTarget(to(30, 2, 2)) && MIN_SOURCE_PAGES === 3, 'from three pages, not two');
  const rows = n => Array.from({ length: n }, (_, i) => ({ title: 'Chapter ' + i + ' of ' + 'abcdefghijklmnopqrstuvwxyz'[i % 26], target: 2 }));
  assert.ok(outlineCollapsed(rows(8)) && !outlineCollapsed(rows(7)) && MIN_OUTLINE === 8, 'eight bookmarks, not seven');
  assert.ok(outlineCollapsed(rows(8).map((row, i) => ({ ...row, title: 'T' + (i % 5) }))) && !outlineCollapsed(rows(8).map((row, i) => ({ ...row, title: 'T' + (i % 4) }))) && MIN_TITLES === 5, 'five different titles, not four');
  // bookmarks all to page 1: of ten titles, 7 name a page (mended) or only 3
  const pages = [[line(700, 'Cover')], ...Array.from({ length: 12 }, (_, i) => [line(700, i < 10 ? 'Chapter ' + (i + 1) + ' Name' : 'Notes ' + i), line(660, 'words words words')])];
  const bookmarks = known => Array.from({ length: 10 }, (_, i) => ({ title: i < known ? 'Chapter ' + (i + 1) + ' Name' : 'Missing title ' + i, dest: [{ num: 1, gen: 0 }, { name: 'XYZ' }, 0, 700, 0] }));
  const some = await analyzeDocument(fakeBook({ pages, outline: bookmarks(7) })), few = await analyzeDocument(fakeBook({ pages, outline: bookmarks(5) }));
  assert.ok(some.outline && some.index && MENDED_SHARE === 0.6, '7 of 10'); assert.equal(few.outline, false, '5 of 10: the bookmarks that happen to match a heading do not replace the chapters found some other way'); assert.equal(few.index, null);
  assert.equal(await repairedPage(some, { title: 'Chapter 3 Name' }, { clicked: 1, getItems: async n => textItems({ items: pages[n - 1] }) }), 4, 'a bookmark of the mended book'); assert.equal(await repairedPage(some, { title: 'Chapter 3 Name' }, { clicked: 5, getItems: async () => [] }), 0, 'a bookmark that leads somewhere else is left alone');
});

test('the destination is looked up once for the key most links share (not once per link), and a book of 700 links costs a handful of lookups', async () => {
  const { doc } = book(); let asked = 0; const original = doc.getPageIndex; doc.getPageIndex = async ref => { asked++; return original(ref); };
  await analyzeDocument(doc); assert.ok(asked <= 3, 'lookups: ' + asked);
});

test('an index read back from the cache holds only what it holds: "constructor" and "toString" are not pages, a link never leads to its own page, and a title page that begins with a number is not riddle 7', () => {
  const { pages, riddle, answer } = book(), plain = JSON.parse(JSON.stringify(buildIndex(pages.map(textLines0))));
  for (const word of ['Constructor', 'toString', 'hasOwnProperty', '__proto__ of the book']) { assert.equal(resolveLink(plain, { page: riddle[2], text: word }), null, word); assert.equal(resolveTitle(plain, word), null, word); }
  assert.equal(resolveLink(plain, { page: riddle[3], text: '3. No Questions Asked' }), null, 'an entry that names the page it is on leads nowhere');
  assert.equal(resolveLink(plain, { page: 3, text: 'Contents' }), null, 'the contents link of the contents page');
  const title = [line(700, '7 Wonders of the World'), ...Array.from({ length: 12 }, (_, i) => line(680 - i * 15, 'a long page of words about wonders and more words ' + i))];
  const withTitle = buildIndex([title, ...pages.map(items => items)].map(textLines0)), good = buildIndex(pages.map(textLines0));
  assert.equal(withTitle.item[7], good.item[7] + 1, 'the riddle 7 page, not the title page that has more words (the order of the numbers around it decides)');
  const repeated = pages.map(items => items.slice()); const heavy = answer[5] - 1; repeated[heavy].push(...Array.from({ length: 30 }, (_, i) => line(500 - i * 12, 'plenty of other words on this answer page ' + i)));
  const index = buildIndex(repeated.map(textLines0)); const line3 = normalizeText('Go Back | Go to the Next Riddle'); assert.equal(resolveLink(index, { page: answer[2], text: 'Go Back' }), riddle[2]); assert.equal(index.headings[line3], undefined, 'a navigation line repeated on many pages is no heading, whichever page has the most words');
});

test('links in one text item with other separators (a slash, a spaced dash, two spaces) are told apart too', () => {
  for (const sep of [' / ', ' - ', ' – ', '  ', ' | ']) {
    const str = 'Give me a clue' + sep + 'Answer', items = textItems({ items: [line(617, str, 77, str.length * 6.4)] }), cut = 77 + 'Give me a clue'.length * 6.4;
    assert.equal(linkText([77, 614, cut, 631], items), 'Give me a clue', JSON.stringify(sep)); assert.equal(linkText([cut + sep.length * 6.4, 614, 77 + str.length * 6.4, 631], items), 'Answer', JSON.stringify(sep));
  }
});

// the real glue of reader.js (pdfLinkRepair, pdfLinkValue, repairedPdfPage, repairedOutlinePage, navigatePdfDestination) over stand-ins
const block = (start, end) => { const a = reader.indexOf(start); assert.ok(a >= 0, 'start: ' + start); const b = reader.indexOf(end, a); assert.ok(b > a, 'end: ' + end); return reader.slice(a, b); };
const GLUE = block('let pdfLinks=null,pdfLinkTrail=null;', 'async function navigatePdfDestination(') + block('async function navigatePdfDestination(', '// How far below the top of its page');
function sandbox(analyze, { book = {}, cached, continuous = false } = {}) {
  const shown = [], jumped = [], toasts = [], written = [];
  const factory = new Function('analyzeLinkDestinations', 'repairedLinkPage', 'linkTextItems', 'PDF_LINKS_VERSION', 'getReaderCache', 'setReaderCache', 'readerCacheKey', 'showPdfPage', 'toast', 'pdfDestinationPage', 'destinationDistanceFromTop', 'pdfDocument', 'bookRecord', 'continuous', 'jumped',
    'let pdfDoc = pdfDocument, currentBook = bookRecord, readerGeneration = 1, pdfContinuous = continuous ? { goTo: async number => { jumped.push(number); } } : null;\n' + GLUE + '\nreturn { link: (d, h, g = readerGeneration) => navigatePdfDestination(d, g, h), repair: g => pdfLinkRepair(g), outline: (item, found, g = readerGeneration) => repairedOutlinePage(item, found, g), trail: () => pdfLinkTrail, generation: g => { readerGeneration = g; } };');
  const pdfDocument = { getPage: async () => ({ getTextContent: async () => ({ items: [] }) }) };
  const api = factory(analyze, async (value, hint) => (value.pages && value.pages[hint.title ?? hint.page]) || 0, items => items, 2, async () => cached, async (key, value) => { written.push([key, value]); }, (kind, record) => kind + ':' + record.id, async n => { shown.push(n); }, message => toasts.push(message), async dest => Number(dest) || 0, async () => null, pdfDocument, { id: 'b1', bytes: 5e6, modified: 1, ...book }, continuous, jumped);
  return { api, shown, jumped, toasts, written };
}
const never = () => new Promise(() => {});

test('the reader does not wait for ever for the look at the links: a click waits 2.5 s and the bookmarks 4 s, once, and what is found later is used; a click goes where the repair says and remembers it for "Go Back"', async () => {
  let finish; const slow = sandbox(() => new Promise(resolve => { finish = resolve; }));
  const t0 = Date.now(); await slow.api.link([6], { page: 3, rect: [1, 2, 3, 4] }); const first = Date.now() - t0;
  assert.ok(first >= 2400 && first < 4000 && slow.shown.join() === '7', 'the click waited 2.5 s, then went where the PDF says: ' + first + ' ms, page ' + slow.shown);
  const t1 = Date.now(); await slow.api.link([7], { page: 3, rect: [1, 2, 3, 4] }); assert.ok(Date.now() - t1 < 300 && slow.shown.join() === '7,8', 'the next click does not wait');
  finish({ version: 2, collapsed: { page: 2 }, index: {}, pages: { 3: 11 } }); await new Promise(resolve => setTimeout(resolve, 20));
  await slow.api.link([8], { page: 3, rect: [1, 2, 3, 4] }); assert.deepEqual(slow.shown, [7, 8, 11], 'a look that ended later is used');
  assert.deepEqual(slow.api.trail(), { generation: 1, from: 3, to: 11 }, 'and the jump is remembered');
  await slow.api.link([8], { title: 'T' }); assert.deepEqual(slow.shown, [7, 8, 11, 9], 'a bookmark the repair has nothing for goes where the PDF says');
  const scroll = sandbox(async () => ({ version: 2, collapsed: { page: 2 }, index: {}, pages: { 3: 11 } }), { continuous: true }); await scroll.api.link([6], { page: 3, rect: [1, 2, 3, 4] }); assert.deepEqual(scroll.jumped, [11], 'a scrolling document is scrolled to the page'); assert.deepEqual(scroll.shown, []);
  const stale = sandbox(async () => ({ version: 2, collapsed: { page: 2 }, index: {}, pages: { 3: 11 } })); stale.api.generation(2); await stale.api.link([6], { page: 3, rect: [1, 2, 3, 4] }, 1); assert.deepEqual(stale.shown, [], 'a click of a book that was closed does nothing');
  const slowOutline = sandbox(never); const t2 = Date.now(), rows = []; for (let i = 0; i < 5; i++) rows.push(await slowOutline.api.outline({ title: 'T' + i }, 2));
  const spent = Date.now() - t2; assert.ok(spent >= 3900 && spent < 6500 && rows.every(row => row === 0), 'five bookmarks after a look that never ends: ' + spent + ' ms, none mended');
});

test('the look at the links is made for a book that can be looked at: not a big book, not a streamed one unless it is small, kept under its own key, made again when it was made another way, never for a book that was closed meanwhile', async () => {
  const refused = () => { throw new Error('must not run'); };
  assert.equal(await sandbox(refused, { book: { bytes: 200e6 } }).api.repair(1), null, 'a big book');
  assert.equal(await sandbox(refused, { book: { remote: true, bytes: 40e6 } }).api.repair(1), null, 'a streamed book that is not small');
  assert.equal(await sandbox(refused, { book: { remote: true, bytes: undefined } }).api.repair(1), null, 'a streamed book of unknown size');
  const small = sandbox(async () => ({ version: 2, collapsed: null, index: null }), { book: { remote: true, bytes: 10e6 } }); assert.deepEqual(await small.api.repair(1), { version: 2, collapsed: null, index: null });
  assert.deepEqual(small.written.map(entry => entry[0]), ['pdf-links:b1'], 'the verdict is kept in the reader cache under its own key');
  const kept = { version: 2, collapsed: null, index: null }; assert.equal(await sandbox(refused, { cached: kept }).api.repair(1), kept, 'a verdict that was kept is not worked out again');
  const old = sandbox(async () => ({ version: 2 }), { cached: { version: 1 } }); await old.api.repair(1); assert.equal(old.written.length, 1, 'one made by an older way of looking is made again');
  const closed = sandbox(async () => ({ version: 2 })); const pending = closed.api.repair(1); closed.api.generation(5); assert.equal(await pending, null, 'a book that was closed while it was looked at gets no verdict'); assert.equal(closed.written.length, 0);
});
