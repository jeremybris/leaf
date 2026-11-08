// Run with: node --test tests/
// The column of page numbers of a scanned contents page, read again row by row from the picture (src/renderer/contents-columns.js).
// The Oblivion guide (a scan whose index lists 24 entries, the first reading finding 16 of them) is the case this was made for: its readings are recorded below.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { editDistance, numberColumnOf, clearRules, inkBands, numberRows, hasLeaders, numberExtent, voteNumber, orderNumbers, labelQuality, cleanTitle, titleOf, titleEnd, titleLeftOf, chooseLabel, columnEntries, columnRectangle, readNumberColumn, refineContentsPage } from '../src/renderer/contents-columns.js';
import { chaptersFromContentsEntries, repairNumbersByOrder } from '../src/renderer/chapters.js';

// ---- helpers ----
const inkOf = (width, height, rects) => { const ink = new Uint8Array(width * height); for (const [x, y, w, h] of rects) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) ink[j * width + i] = 1; return ink; };
const cell = (number, right, centre, { size = 9 } = {}) => { const digits = String(number).length, left = right - digits * 5; return { number, label: 'x', numberBox: { left, right, bottom: centre - size / 2, top: centre + size / 2 }, box: { left: 300, right, bottom: centre - size / 2, top: centre + size / 2 }, order: -centre, start: 300, rotated: false }; };
const rising = values => values.every((value, index) => index === 0 || value >= values[index - 1]);

// ---- where the column is ----
test('the column is the numbers whose right edges line up and run upwards down the page', () => {
  const entries = [10, 20, 30, 40, 50].map((number, i) => cell(number, 558 + (i % 2), 700 - i * 20)).concat([cell(2005, 300, 650), cell(7, 120, 500), cell(5000, 558, 400)]);
  const column = numberColumnOf(entries, { pageWidth: 612, total: 400 });
  assert.ok(column); assert.equal(column.members.length, 5, 'only the aligned ones, none of the stray numbers, none beyond the book'); assert.ok(Math.abs(column.right - 558) <= 1); assert.ok(Math.abs(column.digitWidth - 5) < 0.01); assert.ok(Math.abs(column.height - 9) < 0.01);
});
test('numbers that run downwards, fewer than three, or are turned are no column', () => {
  assert.equal(numberColumnOf([50, 40, 30, 20, 10].map((number, i) => cell(number, 558, 700 - i * 20)), { pageWidth: 612, total: 400 }), null, 'page numbers rise down a list');
  assert.equal(numberColumnOf([cell(10, 558, 700), cell(20, 558, 680)], { pageWidth: 612, total: 400 }), null);
  assert.equal(numberColumnOf([10, 20, 30, 40].map((number, i) => ({ ...cell(number, 558, 700 - i * 20), rotated: true })), { pageWidth: 612, total: 400 }), null);
  assert.equal(numberColumnOf([10, 20, 30, 40].map((number, i) => cell(number, 100 + i * 90, 700 - i * 20)), { pageWidth: 612, total: 400 }), null, 'numbers scattered over the page line up nowhere');
  assert.equal(numberColumnOf([10, 10, 10, 10].map((number, i) => cell(number, 558, 700 - i * 20)), { pageWidth: 612, total: 400 }), null, 'one number repeated is no list');
  assert.equal(numberColumnOf([10, 20, 10, 20, 10, 20, 30].map((number, i) => cell(number, 558, 700 - i * 20)), { pageWidth: 612, total: 400 }), null, 'mostly rising pairs, but three numbers over and over: no list of pages');
  assert.equal(numberColumnOf([cell(10, 558, 700), cell(20, 558, 680), cell(7, 120, 500)], { pageWidth: 612, total: 400 }), null, 'two that line up and a stray one: three numbers, but no column of three');
});

// ---- rows of ink ----
test('a rule beside the numbers is cleared, digits are not', () => {
  const ink = inkOf(40, 100, [[10, 0, 1, 100], [20, 10, 3, 21], [30, 30, 1, 40]]); clearRules(ink, 40, 100, 40);
  let column10 = 0, column20 = 0, column30 = 0; for (let y = 0; y < 100; y++) { column10 += ink[y * 40 + 10]; column20 += ink[y * 40 + 20]; column30 += ink[y * 40 + 30]; }
  assert.equal(column10, 0, 'a run as tall as the page'); assert.equal(column20, 21, 'a digit-sized run stays'); assert.equal(column30, 0, 'a run exactly as long as the limit goes too');
});
test('ink falls into one band per row; specks are not rows; the pitch of the list comes from the rows', () => {
  const rects = [[10, 10, 12, 10], [10, 40, 12, 10], [10, 70, 12, 10], [10, 100, 12, 10], [14, 55, 3, 2]], ink = inkOf(30, 120, rects), bands = inkBands(ink, 30, 120);
  assert.equal(bands.length, 5, 'four rows and a speck');
  const { rows, pitch, height } = numberRows(bands); assert.equal(rows.length, 4); assert.ok(Math.abs(pitch - 30) <= 1); assert.ok(height >= 9 && height <= 11);
  const hairline = inkBands(inkOf(30, 30, [[10, 5, 12, 4], [10, 10, 12, 5]]), 30, 30); assert.equal(hairline.length, 1, 'a hairline gap in a glyph is no new row');
});
test('specks that outnumber the rows do not make the rows look too tall to be rows', () => {
  const rects = [[10, 10, 12, 10], [10, 50, 12, 10], [10, 90, 12, 10], [10, 130, 12, 10]]; for (let i = 0; i < 9; i++) rects.push([14, 24 + (i % 3) * 6 + Math.floor(i / 3) * 40, 3, 2]);
  assert.deepEqual(numberRows(inkBands(inkOf(30, 160, rects), 30, 160)).rows.map(row => row.top), [10, 50, 90, 130]);
});
test('a row that is far taller than the digits (two rows run together) is not a row of numbers', () => {
  const ink = inkOf(30, 200, [[10, 10, 12, 10], [10, 40, 12, 10], [10, 70, 12, 10], [10, 100, 12, 60], [10, 180, 12, 10]]);
  assert.deepEqual(numberRows(inkBands(ink, 30, 200)).rows.map(row => row.top), [10, 40, 70, 180]);
});
test('dot leaders are ink along the baseline and nothing above it', () => {
  const dots = []; for (let x = 2; x < 56; x += 6) dots.push([x, 17, 2, 2]);
  assert.equal(hasLeaders(inkOf(60, 20, dots), 60, 0, 19), true);
  assert.equal(hasLeaders(inkOf(60, 20, [[2, 3, 50, 14]]), 60, 0, 19), false, 'a line of text has ink above the baseline too');
  assert.equal(hasLeaders(inkOf(60, 20, []), 60, 0, 19), false);
});
test('the number of a row is cut out by its tall ink, the leaders and a far title left behind', () => {
  const dots = []; for (let x = 10; x < 70; x += 6) dots.push([x, 17, 2, 2]);
  const ink = inkOf(100, 20, [...dots, [80, 0, 7, 20], [90, 0, 7, 20], [20, 0, 4, 20]]);
  assert.deepEqual(numberExtent(ink, 100, 0, 19), { left: 80, right: 96 }, 'two glyphs; the dots are not tall and the stray tall run is too far');
  assert.deepEqual(numberExtent(ink, 100, 0, 19, 10), { left: 90, right: 96 }, 'nothing is taken from further left than the widest a number may be');
  assert.equal(numberExtent(inkOf(100, 20, dots), 100, 0, 19), null, 'dots alone are no number');
  assert.deepEqual(numberExtent(inkOf(100, 20, [[80, 0, 4, 20], [86, 0, 4, 20]]), 100, 0, 19), { left: 80, right: 89 }, 'a gap of a column or two between glyphs is no end');
});

// ---- numbers ----
test('the readings of a number vote; what is no number does not', () => {
  assert.deepEqual(voteNumber(['15', '15', '1', 'x', '', '15 ', '12345', '1,5']).text, '15');
  assert.ok(!voteNumber(['15', '12345']).candidates.some(candidate => candidate.text === '12345'), 'a book has no page 12345');
  const vote = voteNumber(['20', '20', '20', '0']); assert.equal(vote.text, '20'); assert.equal(vote.share, 0.75); assert.deepEqual(vote.candidates.map(c => c.text), ['20', '0']);
  assert.equal(voteNumber(['', 'ab', null]), null);
});
test('edit distance counts a lost, made-up or changed digit', () => { assert.equal(editDistance('15', '1'), 1); assert.equal(editDistance('64', '54'), 1); assert.equal(editDistance('146', '14'), 1); assert.equal(editDistance('68', '134'), 3); assert.equal(editDistance('', '12'), 2); });

// The readings of the 24 rows of the index of the Oblivion guide as the recognizer gave them (the votes of twelve readings of each number cut out of the picture of the page), and what the book's bookmarks say.
const OBLIVION = [['2x11'], ['4x12'], ['1x3', '15x2'], ['20x10', '0x1'], ['2x6', '24x4', '29x2'], ['34x10', '3x1'], ['38x12'], ['1x12'], ['55x12'], ['58x12'], ['54x12'], ['68x3', '3x3', '6x3', '66x1'], ['130x6', '134x6'], ['14x9', '146x3'], ['166x8', '56x2', '106x1', '156x1'], ['184x12'], ['199x12'], ['206x12'], ['220x7', '20x5'], ['230x8', '20x4'], ['279x8', '219x2', '79x1'], ['322x10'], ['342x10', '312x2'], ['366x9', '36x3']];
const OBLIVION_TRUTH = [2, 4, 15, 20, 29, 34, 38, 41, 55, 58, 64, 68, 134, 146, 166, 184, 199, 206, 220, 230, 279, 322, 342, 366];
const OBLIVION_BOOKMARKS = [2, 4, 15, 20, 29, 34, 38, 41, 55, 58, 64, 68, 134, 146, 166, 184, 199, 206, 220, 230, 279, 322, 342];
const asReadings = rows => rows.map(candidates => { const parsed = candidates.map(item => { const [text, count] = item.split('x'); return { text, count: Number(count) }; }), total = parsed.reduce((sum, item) => sum + item.count, 0); return { text: parsed[0].text, share: parsed[0].count / total, candidates: parsed }; });
test('without bookmarks the numbers that were read clearly are kept and none is wrong (a row left out is better than a link to the wrong page)', () => {
  const result = orderNumbers(asReadings(OBLIVION), { total: 370 });
  const wrong = result.map((item, i) => item && item.number !== OBLIVION_TRUTH[i] ? i + ':' + item.number : null).filter(Boolean); assert.deepEqual(wrong, []);
  const found = result.filter(Boolean); assert.ok(found.length >= 15, 'found ' + found.length); assert.ok(rising(found.map(item => item.number)));
  assert.equal(result[7], null, 'a lone "1" below 38 and above 55 cannot be 41 without help'); assert.equal(result[10], null, '54 comes after 58: it cannot be');
  assert.equal(result[4], null, 'half of the readings are 2, a third 24: nothing is sure');
});
test('with the bookmarks of the book every one of the 24 rows has the right number, the digits that were lost given back', () => {
  const result = orderNumbers(asReadings(OBLIVION), { total: 370, hints: OBLIVION_BOOKMARKS });
  assert.deepEqual(result.map(item => item && item.number), OBLIVION_TRUTH);
  assert.equal(result[2].repaired, true, '15 was read as 1 by most readings'); assert.equal(result[3].repaired, false, '20 was read as 20'); assert.equal(result[23].number, 366, 'the Index is no bookmark: it stands as it was read');
});
test('numbers always run upwards (two entries on one page: the same number twice), whatever the readings: the cheapest way through is chosen', () => {
  let seed = 7; const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let round = 0; round < 60; round++) {
    const rows = Array.from({ length: 12 }, () => random() < 0.15 ? null : voteNumber(Array.from({ length: 12 }, () => String(Math.floor(random() * 400) + 1))));
    const hints = round % 2 ? Array.from({ length: 6 }, () => Math.floor(random() * 400) + 1) : [], numbers = orderNumbers(rows, { total: 400, hints }).filter(Boolean).map(item => item.number);
    assert.ok(rising(numbers), JSON.stringify(numbers));
  }
});
test('a row with no readable number may take a number the bookmarks give when the rows around it say which', () => {
  const rows = asReadings([['10x12'], ['20x12'], ['40x12']]); rows.splice(2, 0, null);
  assert.deepEqual(orderNumbers(rows, { total: 100, hints: [10, 20, 30, 40] }).map(item => item && item.number), [10, 20, 30, 40]);
  assert.deepEqual(orderNumbers(rows, { total: 100 }).map(item => item && item.number), [10, 20, null, 40], 'with no bookmark the row is left out');
});
test('a reading that a bookmark does not confirm gives way to one it does, when most of the readings are for the first', () => {
  const rows = asReadings([['10x12'], ['24x7', '29x5'], ['40x12']]);
  assert.equal(orderNumbers(rows, { total: 100 })[1].number, 24, 'without bookmarks the readings decide');
  assert.equal(orderNumbers(rows, { total: 100, hints: [10, 29, 40] })[1].number, 29, 'with them the page a bookmark names, a digit away from what most of the readings say, wins');
});
test('a reading that half of the readings or fewer agree on is not a number unless a bookmark says so', () => {
  const rows = asReadings([['10x12'], ['24x5', '29x4', '2x3'], ['40x12']]);
  assert.equal(orderNumbers(rows, { total: 100 })[1], null);
  assert.equal(orderNumbers(rows, { total: 100, hints: [10, 29, 40] })[1].number, 29, 'a bookmark confirms a reading, even one few agree on');
  assert.equal(orderNumbers(asReadings([['10x12'], ['24x7', '29x3', '2x2'], ['40x12']]), { total: 100 })[1].number, 24, 'most of the readings agree');
});

// ---- titles ----
const word = (text, confidence = 90, x0 = 0) => ({ text, confidence, box: { x0 } });
test('a title is what stands before the leader dots; low confidence, debris and page numbers end it', () => {
  assert.deepEqual(titleOf([{ words: [word('Introduction', 92, 0), word('.....', 0, 100), word('2', 80, 300)], box: { y0: 0 } }]).text, 'Introduction');
  assert.equal(titleOf([{ words: [word('Jutrsductionss', 20), word('Combat', 90, 50)], box: { y0: 0 } }]).text, '', 'the first word is not read with confidence: the title is not trusted');
  assert.equal(titleOf([{ words: [word('Faction', 92, 0), word('Quests:', 90, 50), word('The', 90, 120), word('Mages', 90, 150), word('Guild', 90, 200)], box: { y0: 0 } }]).text, 'Faction Quests: The Mages Guild');
  assert.equal(titleOf([{ words: [word('Guild', 90, 0)], box: { y0: 30 } }, { words: [word('Faction', 90, 0), word('Quests:', 90, 60)], box: { y0: 0 } }]).text, 'Faction Quests: Guild', 'a title that takes two lines is read top to bottom');
  assert.equal(titleOf([{ words: [word('Crime', 90, 0), word('&', 90, 40), word('Punishment', 90, 60), word('xx', 90, 140), word('Vampires', 90, 170)], box: { y0: 0 } }]).text, 'Crime & Punishment', 'a short fragment that is no word ends the title');
  const sure = titleOf([{ words: [word('Alchemy', 95)], box: { y0: 0 } }]), unsure = titleOf([{ words: [word('Alchemy', 45)], box: { y0: 0 } }]); assert.ok(sure.quality > unsure.quality); assert.ok(sure.quality > 0.9 && unsure.quality < 0.5);
  assert.deepEqual(titleOf([]), { text: '', quality: 0 });
});
test('how much a reading looks like words, and what is cleaned off a title', () => {
  assert.equal(labelQuality('Introduction'), 1); assert.equal(labelQuality('Faction Quests: The Mages Guild'), 1); assert.equal(labelQuality(''), 0); assert.ok(labelQuality('x 7 ~~ qq') < 0.3);
  assert.equal(cleanTitle('Combat ....... 15'), 'Combat'); assert.equal(cleanTitle(' | Magic _ '), 'Magic'); assert.equal(cleanTitle('The Arena'), 'The Arena');
});
test('a label: the bookmark\'s title, else a title well read (four letters at least), else the first reading\'s, else the page', () => {
  const good = { text: 'Equipment', quality: 0.9 }, poor = { text: 'quipment', quality: 0.46 };
  assert.equal(chooseLabel({ read: good, firstReading: null, hint: { label: 'The Arena' }, number: 199 }), 'The Arena', 'the book\'s own name for the chapter');
  assert.equal(chooseLabel({ read: good, firstReading: null, hint: null, number: 55 }), 'Equipment');
  assert.equal(chooseLabel({ read: poor, firstReading: { text: 'Equipment', quality: 0.8 }, hint: null, number: 55 }), 'Equipment', 'the better of the two readings');
  assert.equal(chooseLabel({ read: poor, firstReading: null, hint: null, number: 55 }), 'Page 55');
  assert.equal(chooseLabel({ read: { text: 'nty', quality: 1 }, firstReading: { text: 'JET,', quality: 1 }, hint: null, number: 342 }), 'Page 342', 'a fragment of three letters is no title');
});
test('a title ends where the ink above the line of the leaders ends', () => {
  const dots = []; for (let x = 45; x < 96; x += 6) dots.push([x, 17, 2, 2]);
  const ink = inkOf(100, 20, [[5, 3, 36, 8], ...dots]);
  assert.equal(titleEnd(ink, 100, 20, 11, 6), 41);
  assert.equal(titleEnd(inkOf(100, 20, [[5, 3, 20, 8], [30, 3, 10, 8]]), 100, 20, 11, 6), 40, 'a gap that is small does not end it');
  assert.equal(titleEnd(inkOf(100, 20, [[5, 3, 20, 8], [40, 3, 10, 8]]), 100, 20, 11, 6), 25, 'a wide gap does');
  assert.equal(titleEnd(inkOf(100, 20, dots), 100, 20, 11, 6), 0, 'only leaders: no title');
});
test('the titles begin where most of the numbered entries begin', () => {
  const entries = [10, 20, 30, 40].map((number, i) => ({ ...cell(number, 558, 700 - i * 20), box: { left: i === 2 ? 340 : 307 + (i % 2), right: 558, bottom: 0, top: 0 } }));
  assert.ok(Math.abs(titleLeftOf(entries, { right: 558, members: entries }, 612) - 305) <= 1.5);
  assert.equal(titleLeftOf([], { right: 558, members: [] }, 612), 558 - 306, 'no entry to go by: half a page to the left of the numbers');
});

// ---- entries ----
test('the entries made of the rows have the shape the chapter rules read, in points with the origin at the bottom left', () => {
  const found = { column: { right: 558, digitWidth: 5.4 }, strip: { top: 100, left: 2000 }, pitch: 100, rows: [{ row: { top: 20, bottom: 54, center: 37 }, number: 15, repaired: true, index: 0 }, { row: { top: 120, bottom: 154, center: 137 }, number: 134, repaired: false, index: 1 }] };
  const entries = columnEntries({ page: { scale: 4, width: 612, height: 792 }, found, titles: [{ text: 'Combat', quality: 0.9 }, { text: '', quality: 0 }], titleLeft: 307, firstPass: [], hints: [{ number: 134, label: 'Faction Quests: Fighters Guild' }] });
  assert.deepEqual(entries.map(entry => [entry.label, entry.number]), [['Combat', 15], ['Faction Quests: Fighters Guild', 134]]);
  const [first, second] = entries;
  assert.ok(Math.abs((first.box.top + first.box.bottom) / 2 - (792 - (100 + 37) / 4)) < 4, 'the row\'s height on the page'); assert.ok(first.box.top > second.box.top, 'the first row is higher on the page'); assert.ok(first.order < second.order, 'order is the baseline negated, as the first reading makes it: the higher row comes first');
  for (const entry of entries) { assert.equal(entry.columnRow, true); assert.equal(entry.rotated, false); assert.equal(entry.indented, false); assert.equal(entry.bold, false); assert.equal(entry.start, 307); assert.ok(entry.box.right > 558 && entry.box.left === 307); assert.ok(entry.numberBox.right <= entry.box.right); assert.equal(entry.size, entries[0].size, 'rows set alike are one size'); }
  assert.equal(first.numberCorrected, true); assert.equal(second.numberCorrected, false);
});
test('the rectangle of a column runs from the titles to past the numbers and from above its first row to below its last', () => {
  const found = { column: { right: 558, digitWidth: 5 }, pitch: 80 }, made = [{ box: { top: 700, bottom: 690 } }, { box: { top: 640, bottom: 630 } }];
  assert.deepEqual(columnRectangle(made, { page: { scale: 4 }, found, titleLeft: 307 }), { left: 304, right: 565.5, top: 700 + 20 * 0.6, bottom: 630 - 20 * 0.6 });
});

// ---- the whole of it, on a page drawn for the purpose ----
function fakeCanvas(width, height) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255), canvas = { width, height, data };
  const context = {
    fillStyle: '#000', fillRect(x, y, w, h) { const value = this.fillStyle === '#fff' ? 255 : 0; for (let j = Math.max(0, Math.floor(y)); j < Math.min(height, Math.ceil(y + h)); j++) for (let i = Math.max(0, Math.floor(x)); i < Math.min(width, Math.ceil(x + w)); i++) { const at = (j * width + i) * 4; data[at] = data[at + 1] = data[at + 2] = value; data[at + 3] = 255; } },
    drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh) { for (let j = Math.max(0, Math.floor(dy)); j < Math.min(height, Math.ceil(dy + dh)); j++) for (let i = Math.max(0, Math.floor(dx)); i < Math.min(width, Math.ceil(dx + dw)); i++) { const px = Math.min(source.width - 1, Math.max(0, Math.floor(sx + (i - dx) * sw / dw))), py = Math.min(source.height - 1, Math.max(0, Math.floor(sy + (j - dy) * sh / dh))), from = (py * source.width + px) * 4, at = (j * width + i) * 4; data[at] = source.data[from]; data[at + 1] = source.data[from + 1]; data[at + 2] = source.data[from + 2]; data[at + 3] = 255; } },
    getImageData(x, y, w, h) { const out = new Uint8ClampedArray(w * h * 4).fill(255); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const sx = x + i, sy = y + j; if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue; const from = (sy * width + sx) * 4, at = (j * w + i) * 4; out[at] = data[from]; out[at + 1] = data[from + 1]; out[at + 2] = data[from + 2]; out[at + 3] = 255; } return { width: w, height: h, data: out }; },
    putImageData(image, x, y) { for (let j = 0; j < image.height; j++) for (let i = 0; i < image.width; i++) { const from = (j * image.width + i) * 4, at = ((y + j) * width + (x + i)) * 4; if (x + i < 0 || y + j < 0 || x + i >= width || y + j >= height) continue; data[at] = image.data[from]; data[at + 1] = image.data[from + 1]; data[at + 2] = image.data[from + 2]; data[at + 3] = 255; } },
  };
  canvas.getContext = () => context; return canvas;
}
const fillBlack = (canvas, x, y, w, h) => { const context = canvas.getContext('2d'); context.fillStyle = '#000'; context.fillRect(x, y, w, h); };
// A page 600 x 800 points drawn at 2 pixels to the point: a list of rows, each a title (a block), dot leaders and a number (a block per digit) right-aligned at `rightPt`, `pitch` points apart from `firstPt` (from the top).
function drawList(canvas, rows, { rightPt = 560, firstPt = 300, pitch = 22, titlePt = 300, leaders = true, titleLen = index => 60 + (index % 3) * 20, digitPx = 18 } = {}) {
  rows.forEach((number, index) => {
    const top = (firstPt + index * pitch) * 2 - 9, right = rightPt * 2, digits = String(number).length, numberLeft = right - digits * 10;
    for (let k = 0; k < digits; k++) fillBlack(canvas, right - (k + 1) * 10 + 1, top + 9 - digitPx / 2, 7, digitPx);
    const titleRight = titlePt * 2 + titleLen(index); fillBlack(canvas, titlePt * 2, top + 2, titleRight - titlePt * 2, 8);
    if (leaders) for (let x = titleRight + 10; x < numberLeft - 14; x += 6) fillBlack(canvas, x, top + 15, 2, 2);
  });
}
// The recognizer: every number is read twelve times (six crops, one word and one line each), every title three times, in the order of the rows; `reads[row]` gives the twelve readings of a number, `titles[row]` the words of a title.
function fakePorts({ reads, titles = [], calls = {} }) {
  let digitCalls = 0, titleCalls = 0; calls.digits = 0; calls.titles = 0; calls.modes = new Set(); calls.whitelisted = 0; calls.widths = []; calls.cells = [];
  return { makeCanvas: (width, height) => fakeCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height))), threshold: image => ({ width: image.width, height: image.height, data: image.data.map((value, i) => i % 4 === 3 ? 255 : value < 128 ? 0 : 255) }),
    recognize: async (canvas, { mode, digits = false } = {}) => {
      calls.modes.add(mode);
      if (mode === 'word' || mode === 'line') { calls.widths.push(canvas.width); if (calls.digits % 12 === 0) calls.cells.push(canvas); calls.digits++; if (digits) calls.whitelisted++; const call = digitCalls++, series = reads[Math.floor(call / 12)], text = Array.isArray(series) ? series[call % 12] : series; return { lines: text ? [{ words: [word(String(text))], box: { y0: 0 } }] : [] }; }
      calls.titles++; const row = Math.floor(titleCalls++ / 3), words = titles[row]; return { lines: words ? [{ words: words.map((text, i) => word(text, 90, i * 60)), box: { y0: 0 } }] : [] };
    } };
}
const NUMBERS = [5, 12, 19, 33, 41, 58, 72, 90, 111, 150];
const everyRead = number => Array(12).fill(String(number));
const pageOf = (rows, options) => { const canvas = fakeCanvas(1200, 1600); drawList(canvas, rows, options); return { canvas, scale: 2, width: 600, height: 800 }; };
// What the first reading made of such a page: only some of the numbers (the column's right edge is where they say it is), one number of the running text.
const firstReading = (indices, { rightPt = 560, firstPt = 300, pitch = 22 } = {}) => [...indices.map(i => cell(NUMBERS[i], rightPt, 800 - (firstPt + i * pitch))), cell(2005, 120, 640), { ...cell(8, 30, 80), label: 'Contents' }];

test('the column of a drawn page is found row by row: every row, its number, its place on the page', async () => {
  const page = pageOf(NUMBERS), calls = {}, found = await readNumberColumn({ page, entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead), calls }) });
  assert.ok(found); assert.equal(found.allRows.length, 10, 'every row of ink'); assert.deepEqual(found.rows.map(row => row.number), NUMBERS); assert.equal(found.leaders.filter(Boolean).length, 10);
  assert.ok(Math.min(...calls.widths) < found.strip.width, 'a number is cut out of its row (' + Math.min(...calls.widths) + ' pixels wide, the strip ' + found.strip.width + '), not read with all that stands beside it');
  assert.ok(Math.abs(found.pitch - 44) <= 2, 'pitch in pixels ' + found.pitch); assert.equal(calls.digits, 120, 'twelve readings of each number'); assert.equal(calls.whitelisted, 120, 'asked for digits only'); assert.deepEqual([...calls.modes].sort(), ['line', 'word']);
  found.rows.forEach((row, i) => assert.ok(Math.abs(row.row.center + found.strip.top - (300 + i * 22) * 2) <= 3, 'row ' + i + ' is where it was drawn'));
});
test('the strip begins well above the highest number the first reading found: rows above the entries it saw are read too', async () => {
  const found = await readNumberColumn({ page: pageOf(NUMBERS), entries: firstReading([6, 8, 9]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) });
  assert.deepEqual(found.rows.map(row => row.number), NUMBERS);
});
test('rows without leaders are the running text, not the list, when the list has leaders', async () => {
  const canvas = fakeCanvas(1200, 1600); drawList(canvas, NUMBERS, {}); fillBlack(canvas, 1080, 500, 7, 18); fillBlack(canvas, 1090, 500, 7, 18); // a number with no leaders (the end of a paragraph) just above the list, within three pitches of its first row
  const found = await readNumberColumn({ page: { canvas, scale: 2, width: 600, height: 800 }, entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) });
  assert.equal(found.allRows.length, 10); assert.deepEqual(found.rows.map(row => row.number), NUMBERS);
});
test('a faded number is given back by the bookmarks, and left out without them', async () => {
  const reads = NUMBERS.map(everyRead); reads[4] = Array(12).fill('1'); reads[7] = ['9', '9', '9', '90', '90', '9', '9', '9', '90', '9', '9', '9'];
  const without = await readNumberColumn({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads }) });
  assert.deepEqual(without.rows.map(row => row.number), [5, 12, 19, 33, 58, 72, 111, 150], 'a "1" cannot come after 33, nor a "9" after 72: those two rows are left out');
  const withHints = await readNumberColumn({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, hints: NUMBERS.map(number => ({ number, label: 'Chapter ' + number })), ports: fakePorts({ reads }) });
  assert.deepEqual(withHints.rows.map(row => row.number), NUMBERS); assert.equal(withHints.rows[4].repaired, true); assert.equal(withHints.rows[0].repaired, false);
});
test('no column: too few numbers that line up, or too few rows of ink', async () => {
  const ports = fakePorts({ reads: [] });
  assert.equal(await readNumberColumn({ page: pageOf(NUMBERS), entries: [cell(5, 560, 500), cell(12, 560, 478)], total: 400, ports }), null);
  assert.equal(await readNumberColumn({ page: pageOf([5, 12]), entries: firstReading([0, 2, 4, 6]), total: 400, ports }), null, 'two rows are no list');
  assert.equal(await readNumberColumn({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, ports, alive: () => false }), null, 'the book was closed meanwhile');
});
test('the page is read again: the entries are the column\'s rows with their titles, and only those', async () => {
  const titles = ['Harbor', 'Garden', 'Market', 'Castle', 'Forest', 'Desert', 'Island', 'Valley', 'Temple', 'Bridge'].map(name => [name, 'Guide']), calls = {};
  const refined = await refineContentsPage({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead), titles, calls }) });
  assert.ok(refined); assert.equal(refined.rows, 10); assert.equal(refined.columns, 1); assert.equal(refined.entries.length, 10, 'the first reading\'s other entries (a year, the heading) are not part of the list');
  assert.deepEqual(refined.entries.map(entry => entry.number), NUMBERS); assert.deepEqual(refined.entries.map(entry => entry.label), titles.map(words => words.join(' ')), 'titles come from the picture');
  assert.equal(calls.titles, 30, 'three readings of each title');
  // the chapter rules take a list in which nothing sets one entry apart from another as a list of chapters
  assert.equal(chaptersFromContentsEntries(refined.entries).length, 10);
});
test('the bookmarks\' titles are the labels when the book has them', async () => {
  const hints = NUMBERS.map(number => ({ number, label: 'Bookmark ' + number })), refined = await refineContentsPage({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, hints, ports: fakePorts({ reads: NUMBERS.map(everyRead), titles: [] }) });
  assert.deepEqual(refined.entries.map(entry => entry.label), NUMBERS.map(number => 'Bookmark ' + number));
});
test('with no title read and no bookmark a row is "Page N": still a place to go', async () => {
  const refined = await refineContentsPage({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead), titles: [] }) });
  assert.deepEqual(refined.entries.map(entry => entry.label), NUMBERS.map(number => 'Page ' + number));
});
test('a list in two columns is read column by column', async () => {
  const canvas = fakeCanvas(1200, 1600), left = [5, 12, 19, 33, 41], right = [58, 72, 90, 111, 150];
  drawList(canvas, left, { rightPt: 280, titlePt: 40 }); drawList(canvas, right, { rightPt: 560, titlePt: 320 });
  const entries = [...[0, 1, 2].map(i => cell(left[i], 280, 800 - (300 + i * 22))), ...[0, 1, 2].map(i => cell(right[i], 560, 800 - (300 + i * 22)))];
  const refined = await refineContentsPage({ page: { canvas, scale: 2, width: 600, height: 800 }, entries, total: 400, ports: fakePorts({ reads: [...left, ...right].map(everyRead) }) });
  assert.ok(refined); assert.equal(refined.columns, 2); assert.deepEqual(refined.entries.map(entry => entry.number).sort((a, b) => a - b), [...left, ...right]);
  assert.ok(refined.entries.filter(entry => entry.number <= 41).every(entry => entry.box.right < 300) && refined.entries.filter(entry => entry.number >= 58).every(entry => entry.box.left > 290), 'each row is in its column');
});
test('a page whose first reading found more numbered entries in the strip than the column has rows is left as it was read', async () => {
  const crowded = [...firstReading([0, 2, 4, 6]), ...Array.from({ length: 20 }, (_, i) => cell(100 + i, 400 + i * 6, 800 - (300 + 22 * 0.5 + i * 0.5)))];
  assert.equal(await refineContentsPage({ page: pageOf(NUMBERS), entries: crowded, total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) }), null);
});

test('every number is read from a crop that holds the whole number and nothing else: no digit cut, no leader dots, no title', async () => {
  const calls = {}; await readNumberColumn({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead), calls }) });
  assert.equal(calls.cells.length, 10);
  calls.cells.forEach((canvas, row) => {
    const columns = []; for (let x = 0; x < canvas.width; x++) { let black = false; for (let y = 0; y < canvas.height && !black; y++) if (canvas.data[(y * canvas.width + x) * 4] < 128) black = true; columns.push(black); }
    let runs = 0; columns.forEach((on, x) => { if (on && !columns[x - 1]) runs++; });
    assert.equal(runs, String(NUMBERS[row]).length, 'row ' + row + ': one run of ink for each digit of ' + NUMBERS[row]);
    let top = canvas.height, bottom = -1; for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) if (canvas.data[(y * canvas.width + x) * 4] < 128) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
    assert.equal(bottom - top + 1, 18, 'row ' + row + ': the digits whole, from top to bottom');
  });
});
test('a short group of rows set apart from the list by a wide gap is kept when the first reading found one of its numbers, and left out when it did not', async () => {
  const canvas = fakeCanvas(1200, 1600); drawList(canvas, NUMBERS.slice(0, 8)); drawList(canvas, NUMBERS.slice(8), { firstPt: 300 + 8 * 22 + 6 * 22 });
  const page = { canvas, scale: 2, width: 600, height: 800 }, reads = NUMBERS.map(everyRead), lastRow = cell(NUMBERS[8], 560, 800 - (300 + 8 * 22 + 6 * 22));
  const withMember = await readNumberColumn({ page, entries: [...firstReading([0, 2, 4]), lastRow], total: 400, ports: fakePorts({ reads }) });
  assert.deepEqual(withMember.rows.map(row => row.number), NUMBERS, 'the first reading saw the group');
  const without = await readNumberColumn({ page, entries: firstReading([0, 2, 4]), total: 400, ports: fakePorts({ reads }) });
  assert.deepEqual(without.rows.map(row => row.number), NUMBERS.slice(0, 8), 'two rows alone far below the list are a mark, not rows');
});
test('the rows of two columns are one size even when the digits of one column measure a little taller', async () => {
  const canvas = fakeCanvas(1200, 1600), left = [5, 12, 19, 33, 41], right = [58, 72, 90, 111, 150];
  drawList(canvas, left, { rightPt: 280, titlePt: 40 }); drawList(canvas, right, { rightPt: 560, titlePt: 320, digitPx: 20 });
  const entries = [...[0, 1, 2].map(i => cell(left[i], 280, 800 - (300 + i * 22))), ...[0, 1, 2].map(i => cell(right[i], 560, 800 - (300 + i * 22)))];
  const refined = await refineContentsPage({ page: { canvas, scale: 2, width: 600, height: 800 }, entries, total: 400, ports: fakePorts({ reads: [...left, ...right].map(everyRead), titles: [...left, ...right].map(() => ['Harbor', 'Guide']) }) });
  assert.ok(refined); assert.equal(refined.columns, 2); assert.equal(new Set(refined.entries.map(entry => entry.size)).size, 1); assert.equal(chaptersFromContentsEntries(refined.entries).length, 10);
});
test('a row whose title runs up to the numbers has no leaders, and is still a row of the list', async () => {
  const canvas = fakeCanvas(1200, 1600); drawList(canvas, NUMBERS, { titleLen: index => index === 3 || index === 7 ? 440 : 60 + (index % 3) * 20 });
  const found = await readNumberColumn({ page: { canvas, scale: 2, width: 600, height: 800 }, entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) });
  assert.equal(found.allRows.length, 10); assert.deepEqual(found.rows.map(row => row.number), NUMBERS);
});
test('a list with no leaders at all is read, and a mark far above it is no row', async () => {
  const plain = await readNumberColumn({ page: pageOf(NUMBERS, { leaders: false }), entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) });
  assert.deepEqual(plain.rows.map(row => row.number), NUMBERS);
  const canvas = fakeCanvas(1200, 1600); drawList(canvas, NUMBERS, { leaders: false }); fillBlack(canvas, 1080, 340, 7, 18); fillBlack(canvas, 1090, 340, 7, 18);
  const marked = await readNumberColumn({ page: { canvas, scale: 2, width: 600, height: 800 }, entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) });
  assert.equal(marked.allRows.length, 10, 'the mark lies more than three pitches and a half from the first row, alone'); assert.deepEqual(marked.rows.map(row => row.number), NUMBERS);
});
test('the first reading stands when the refinement adds nothing: it found nearly all the rows, lost most of what it found, or found a column of small numbers', async () => {
  const reads = NUMBERS.map(everyRead), titles = NUMBERS.map(() => ['Harbor', 'Guide']);
  assert.equal(await refineContentsPage({ page: pageOf(NUMBERS), entries: firstReading([0, 1, 2, 3, 4, 5, 6, 7, 8]), total: 400, ports: fakePorts({ reads, titles }) }), null, 'nine of the ten rows were found: nothing to add');
  assert.ok(await refineContentsPage({ page: pageOf(NUMBERS), entries: firstReading([0, 1, 2, 3, 4, 5, 6, 7, 8]), total: 400, firstHadChapters: false, ports: fakePorts({ reads, titles }) }), 'but a first reading that made no chapters of the page is replaced whenever the column reads well');
  assert.ok(await refineContentsPage({ page: pageOf(NUMBERS), entries: firstReading([0, 2, 4, 6]), total: 400, ports: fakePorts({ reads, titles }) }), 'four of ten were: it does');
  const small = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
  assert.equal(await refineContentsPage({ page: pageOf(small), entries: [0, 2, 4, 6].map(i => cell(small[i], 560, 800 - (300 + i * 22))), total: 400, ports: fakePorts({ reads: small.map(everyRead), titles }) }), null, 'numbers that do not reach a quarter of the book are a table');
  const wrong = [300, 310, 320, 330].map((number, i) => cell(number, 560, 800 - (300 + i * 66)));
  assert.equal(await refineContentsPage({ page: pageOf(NUMBERS), entries: wrong, total: 400, ports: fakePorts({ reads, titles }) }), null, 'the rows have none of the numbers the first reading found: it was another list');
});
test('a list with its numbers in front of its titles is left to the first reading', async () => {
  const entries = firstReading([0, 2, 4, 6]).map(entry => ({ ...entry, numberFirst: true }));
  assert.equal(await refineContentsPage({ page: pageOf(NUMBERS), entries, total: 400, ports: fakePorts({ reads: NUMBERS.map(everyRead) }) }), null);
});
test('the rows of a page are one size, whatever their bands measured', () => {
  const found = { column: { right: 558, digitWidth: 5.4 }, strip: { top: 100, left: 2000 }, pitch: 100, rows: [34, 35, 44, 36].map((height, i) => ({ row: { top: i * 100, bottom: i * 100 + height - 1, center: i * 100 + height / 2 }, number: 10 + i, repaired: false, index: i })) };
  const entries = columnEntries({ page: { scale: 4, width: 612, height: 792 }, found, titles: [], titleLeft: 307 });
  assert.equal(new Set(entries.map(entry => entry.size)).size, 1); assert.equal(new Set(entries.map(entry => entry.numberSize)).size, 1);
  assert.equal(columnEntries({ page: { scale: 4, width: 612, height: 792 }, found, titles: [], titleLeft: 307, size: 9 })[2].size, 9, 'or the size it is given');
});
test('a digit lost at the head of the first row of a second column is given back by the order of the whole list', async () => {
  const canvas = fakeCanvas(1200, 1600), left = [5, 40, 90, 120, 148], right = [150, 158, 171, 190, 210];
  drawList(canvas, left, { rightPt: 280, titlePt: 40 }); drawList(canvas, right, { rightPt: 560, titlePt: 320 });
  const entries = [...[0, 1, 2].map(i => cell(left[i], 280, 800 - (300 + i * 22))), ...[0, 1, 2].map(i => cell(right[i], 560, 800 - (300 + i * 22)))], reads = [...left, ...right].map(everyRead); reads[5] = Array(12).fill('50');
  const refined = await refineContentsPage({ page: { canvas, scale: 2, width: 600, height: 800 }, entries, total: 400, ports: fakePorts({ reads, titles: reads.map(() => ['Harbor', 'Guide']) }) });
  assert.ok(refined); assert.equal(refined.entries.find(entry => entry.number === 50).label, 'Harbor Guide');
  repairNumbersByOrder(refined.entries, { maxNumber: 400 });
  assert.deepEqual(refined.entries.map(entry => entry.number).sort((a, b) => a - b), [5, 40, 90, 120, 148, 150, 158, 171, 190, 210], 'the 1 comes back: 50 cannot follow 148');
});
test('a bookmark repairs a reading that lost or misread a digit, never one that has more digits than the bookmark\'s page', () => {
  const hints = [15, 20, 29, 134, 146, 166];
  assert.deepEqual(orderNumbers(asReadings([['145x12'], ['146x12'], ['166x12']]), { total: 370, hints }).map(item => item && item.number), [145, 146, 166], 'a clearly read 145 is not the chapter that begins on page 15');
  assert.deepEqual(orderNumbers(asReadings([['1x12'], ['20x12']]), { total: 370, hints }).map(item => item && item.number), [15, 20], 'a 1 where the bookmarks have a 15: a digit was lost');
  assert.deepEqual(orderNumbers(asReadings([['10x12'], ['24x12'], ['40x12']]), { total: 370, hints: [10, 29, 40] }).map(item => item && item.number), [10, 29, 40], 'a digit misread (24 for 29) is repaired');
});
test('two entries on one page: the same number twice, when it was read clearly both times', () => {
  assert.deepEqual(orderNumbers(asReadings([['10x12'], ['20x12'], ['20x12'], ['30x12']]), { total: 100 }).map(item => item && item.number), [10, 20, 20, 30]);
  assert.deepEqual(orderNumbers(asReadings([['10x12'], ['20x12'], ['2x7', '20x5'], ['30x12']]), { total: 100 }).map(item => item && item.number), [10, 20, null, 30], 'a weaker reading of the same page is a row left out');
});
// ---- chapters.js and the readers' sources ----
const chaptersSource = fs.readFileSync(new URL('../src/renderer/chapters.js', import.meta.url), 'utf8'), readerSource = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8'), ocrSource = fs.readFileSync(new URL('../src/renderer/ocr.js', import.meta.url), 'utf8');
test('chapters.js: the numbers of rows read from a column are put in order with the whole list again (a digit lost at the head of a second page or column is given back)', () => {
  assert.ok(chaptersSource.includes('    if (entry.number > 0) for (let prefix = 1; prefix <= 99; prefix++) {'));
  assert.ok(!/columnRow/.test(chaptersSource), 'chapters.js does not look at where an entry came from');
});
test('ocr.js reads a crop of one word or one line, digits only, and can hand every word back with its confidence', () => {
  assert.ok(ocrSource.includes("word: PSM.SINGLE_WORD, line: PSM.SINGLE_LINE")); assert.ok(ocrSource.includes("tessedit_char_whitelist: digits ? '0123456789' : ''"));
  assert.ok(ocrSource.includes('export function recognizeCanvas(canvas, { mode = \'sparse\', weigh = false, digits = false, raw = false, urgent = false, group = null, dpi = 300 } = {})'), 'dpi: the size of the page\'s pixels, 300 unless the caller says (1.8.89)');
  assert.ok(ocrSource.includes('if (urgent) waiting.unshift(job); else waiting.push(job); pump();'), 'an urgent page (shown or said now) goes ahead of the pages read ahead');
  assert.ok(ocrSource.includes("if (mode !== entry.mode || digits !== entry.digits || dpi !== (entry.dpi || 300)) {"), 'the whitelist is given and taken away again (by the engine that reads the crop: each keeps its own settings)');
  assert.ok(ocrSource.includes('const words = raw ? (line.words || []).filter(word => String(word.text || \'\').trim() && word.bbox).map(word => ({ text: String(word.text).trim(), confidence: word.confidence, box: word.bbox })) : usableWords(line.words);'));
});
test('the reader reads a scanned contents page again by its column, and keeps the first reading when that finds nothing', () => {
  assert.ok(readerSource.includes("import { refineContentsPage } from './contents-columns.js';"));
  assert.ok(readerSource.includes('const PDF_INDEX_VERSION=11;'));
  assert.ok(readerSource.includes('if(scan.ocr){repairOcrNumbers(pageEntries);pageEntries=(await refineScannedContentsPage(scan,pageEntries,total,generation))||pageEntries;if(generation!==readerGeneration)return null;}'), 'only pages that were read from a picture, before the entries are matched with their links');
  assert.ok(readerSource.includes('async function refineScannedContentsPage(scan,pageEntries,total,generation){'));
  assert.ok(readerSource.includes('const firstHadChapters=chaptersFromContentsEntries(pageEntries.map(entry=>({...entry}))).length>0;') && readerSource.includes('hints:contentsColumnHints(),firstHadChapters,ports:columnPorts'), 'whether the first reading made chapters of the page is judged on a copy, and handed on');
  assert.ok(readerSource.includes("recognize:(canvas,{mode,digits})=>recognizeCanvas(canvas,{mode,digits,raw:true}),threshold:localThreshold"));
  assert.ok(readerSource.includes("catch(error){console.warn('The column of page numbers on page '+scan.number+' could not be read again:',error);return null;}"), 'a failure leaves the first reading');
  assert.ok(readerSource.includes('finally{if(canvas)canvas.width=canvas.height=1;}'), 'the large picture is let go');
  assert.ok(readerSource.includes("number:Number(printedLabel(pdfPageNumbering,chapter.page)),label:looksLikeFileName(chapter.label)?'':chapter.label})).filter(hint=>Number.isInteger(hint.number)&&hint.number>=1);"), 'the bookmarks\' chapters, by their printed pages, are the hints; a production file name is no title');
  assert.ok(readerSource.includes('if(!pdfPageNumbering||!pdfBookmarkRows?.length)return [];'), 'no hints without bookmarks or printed numbers');
});
