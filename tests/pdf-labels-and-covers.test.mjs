// Run with: node --test
// 1.8.71: (1) a PDF whose own page labels are all the same ("1" on every page) is not given those labels as its page numbers (the foot of the reader read "1 / 1"); a numbering kept from before that is no good is looked for again;
// a streamed book gets a minute for its printed numbers; (2) a book that comes back under the same id (downloaded again after Remove local copy) is a new book for the cover scan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { numberingFromLabels, isUselessNumbering, printedLabel } from '../src/renderer/page-numbers.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');
const same = (value, count) => Array.from({ length: count }, () => value);

test('page labels that say nothing are not a numbering: every page "1" (the Ocarina of Time guide), most pages the same, a page count that is the same as the positions', () => {
  assert.equal(numberingFromLabels(same('1', 148)), null, 'all 148 pages labelled 1');
  assert.equal(numberingFromLabels(['1', '1']), null);
  assert.equal(numberingFromLabels([...same('1', 80), ...Array.from({ length: 20 }, (_, i) => String(i + 1))]), null, 'more than half the pages carry one label');
  assert.equal(numberingFromLabels(Array.from({ length: 10 }, (_, i) => String(i + 1))), null, 'labels equal to the positions say nothing more than the positions');
  assert.equal(numberingFromLabels(same('A', 30)), null, 'and no number at all');
});

test('page labels that say something still are one: roman front matter, an offset, blank labels, sections that restart, a prefix', () => {
  const front = ['i', 'ii', 'iii', 'iv', '1', '2', '3', '4', '5', '6'];
  assert.deepEqual(numberingFromLabels(front), { labels: front });
  const offset = ['', '', '1', '2', '3', '4', '5', '6'];
  assert.deepEqual(numberingFromLabels(offset), { labels: offset }, 'a cover and a title page without a label');
  const sections = [...Array.from({ length: 10 }, (_, i) => String(i + 1)), ...Array.from({ length: 10 }, (_, i) => String(i + 1)), ...Array.from({ length: 10 }, (_, i) => String(i + 1))];
  assert.deepEqual(numberingFromLabels(sections), { labels: sections }, 'three parts that each count from 1: every label is on three pages, not on most of them');
  const prefixed = Array.from({ length: 12 }, (_, i) => 'A-' + (i + 1)); prefixed.push('7');
  assert.deepEqual(numberingFromLabels(prefixed), { labels: prefixed });
  assert.equal(printedLabel(numberingFromLabels(front), 5), '1');
  assert.equal(printedLabel(null, 30), '30', 'with no numbering a page is its position in the file: 30 of 148');
});

test('a numbering kept from an earlier look that is no good (labels that say nothing) is useless; a good one, an offset and none are not', () => {
  assert.equal(isUselessNumbering({ labels: same('1', 148) }), true);
  assert.equal(isUselessNumbering({ labels: ['i', 'ii', '1', '2', '3'] }), false);
  assert.equal(isUselessNumbering({ offset: 4 }), false);
  assert.equal(isUselessNumbering(null), false);
  assert.equal(isUselessNumbering(undefined), false);
});

test('wired: a kept numbering is used only when it is any good, a streamed book is given a minute and a search that ran out of time is not kept, and the page foot takes the file\'s count when there is no numbering', () => {
  assert.ok(reader.includes("import { samplePages, marginNumbers, offsetFromSamples, numberingFromLabels, isUselessNumbering, printedLabel,"));
  assert.ok(reader.includes("const usable=value=>Boolean(value&&typeof value==='object'&&value.version===2&&!isUselessNumbering(value.numbering));") && reader.includes("if(usable(cached))numbering=cached.numbering||null;"), 'junk kept from before is looked for again');
  assert.ok(reader.includes("else{const looked=await computePdfPageNumbering(generation);if(generation!==readerGeneration||!looked)return;numbering=looked.numbering;if(key&&!looked.retry)keepFinding(key,{version:2,numbering});}"));
  assert.ok(reader.includes("deadline=started+(currentBook?.remote?60000:20000);"), 'a minute for a streamed book, twenty seconds otherwise');
  assert.ok(reader.includes("return {numbering,retry:!numbering&&Boolean(currentBook?.remote)&&Date.now()>=deadline};"), 'only a streamed book whose search was cut short is asked again');
  assert.ok(reader.includes("numbering=numberingFromLabels(labels);}"), 'the labels are still the last resort, through the check');
  assert.ok(readme.includes('(1.8.71)'));
});

// The cover scan's memory of a session, cut out of src.js: what it tried for a book id is forgotten when the book comes back as a new book.
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return src.slice(a, b); };
function scanMemory() {
  const code = cut('const coverAttempts=new Set()', 'let coverSweepPromise').replace('let coverSweepPromise', '') + '\n' + cut('const coverStampSeen=new Map()', '// The covers of a shared library');
  return new Function(code + '\nreturn {coverAttempts,coverCompletedIds,coverFailures,coverFailureReasons,releaseCoverRetries};')();
}
const book = (id, extra = {}) => ({ id, coverGenerated: false, coverStamp: 0, addedAt: 1000, ...extra });
const tried = (memory, id) => { memory.coverAttempts.add(id); memory.coverCompletedIds.add(id); memory.coverFailures.add(id); memory.coverFailureReasons.set(id, 'x'); };
const forgotten = (memory, id) => !memory.coverAttempts.has(id) && !memory.coverCompletedIds.has(id) && !memory.coverFailures.has(id) && !memory.coverFailureReasons.has(id);

test('a book that comes back under the same id with a new time added (downloaded again after its copy was removed) is tried again, and one that is the same book is not', () => {
  const memory = scanMemory();
  memory.releaseCoverRetries([book('copy', { addedAt: 1000 }), book('other')]); tried(memory, 'copy'); tried(memory, 'other');
  memory.releaseCoverRetries([book('copy', { addedAt: 1000 }), book('other')]);
  assert.equal(forgotten(memory, 'copy'), false, 'the same book, listed again: nothing is forgotten');
  memory.releaseCoverRetries([book('other')]);
  assert.equal(forgotten(memory, 'copy'), false, 'while the book is away its memory is kept (another profile has it, for instance)');
  memory.releaseCoverRetries([book('copy', { addedAt: 2500 }), book('other')]);
  assert.equal(forgotten(memory, 'copy'), true, 'it came back as a new book (added later): its cover is made again');
  assert.equal(forgotten(memory, 'other'), false, 'another book is left alone');
});

test('a book that already has its cover is left alone; a cover that was taken away still brings the book back to the scan (the stamp moved)', () => {
  const memory = scanMemory();
  memory.releaseCoverRetries([book('has', { coverGenerated: true, addedAt: 1000 }), book('gone', { addedAt: 1000, coverStamp: 5 })]); tried(memory, 'has'); tried(memory, 'gone');
  memory.releaseCoverRetries([book('has', { coverGenerated: true, addedAt: 9000 }), book('gone', { addedAt: 1000, coverStamp: 5 })]);
  assert.equal(forgotten(memory, 'has'), false, 'with a cover there is nothing to make again');
  memory.releaseCoverRetries([book('has', { coverGenerated: true, addedAt: 9000 }), book('gone', { addedAt: 1000, coverStamp: 99 })]);
  assert.equal(forgotten(memory, 'gone'), true, 'the older rule still holds');
});

test('books of a shared library are never part of the memory, and a first sight is not a change', () => {
  const memory = scanMemory();
  tried(memory, 'host'); memory.releaseCoverRetries([book('host', { remote: true, addedAt: 5 })]); memory.releaseCoverRetries([book('host', { remote: true, addedAt: 6 })]);
  assert.equal(forgotten(memory, 'host'), false);
  tried(memory, 'new'); memory.releaseCoverRetries([book('new', { addedAt: 77 })]);
  assert.equal(forgotten(memory, 'new'), false, 'the first time a book is seen nothing is released');
  assert.ok(src.includes('coverAddedSeen.set(book.id,when);'));
});
