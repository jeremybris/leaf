// Run with: node --test
// The summary made without a language model: the sentences that carry the most of the text, in reading order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { summarizeExtractively, formatExtractive, splitSentences, sentenceBudget, words } = require('../src/main/summary/extractive.cjs');
const { splitIntoChunks } = require('../src/main/summary/chunks.cjs');

const PAGE = `The library keeps books in folders on this computer. Each book is shown as a cover with its title and author.

Readers open a book from its cover, and the reader remembers the page they were on. A comic is read page by page, or panel by panel in Animation Mode. Panels are found from the gutters between them: bands of paper that cross the page.

Books can be shared with other computers on the same network. The host keeps the library and the other computers stream the books from it. Covers come from the first page of a book, or from the internet when the first page is not a cover. The book's details come from the catalogues when they are searched for.

Printing sends pages to a printer chosen in the Print menu. Fullscreen fills one monitor or two.`;

test('sentences are split at their ends and know which paragraph they open', () => {
  const sentences = splitSentences(PAGE);
  assert.equal(sentences[0].text, 'The library keeps books in folders on this computer.');
  assert.equal(sentences[0].first, true); assert.equal(sentences[1].first, false);
  assert.equal(sentences.filter(sentence => sentence.first).length, 4, 'four paragraphs');
  assert.deepEqual(words('The quick-brown fox’s den, 2 doors down'), ['the', 'quick-brown', 'fox’s', 'den', 'doors', 'down']);
});

test('the summary is the few sentences that share the most of the text’s vocabulary, in reading order, with a lead and takeaways', () => {
  const summary = summarizeExtractively(PAGE, { kind: 'page' });
  assert.ok(summary.chosen >= 3 && summary.chosen <= 5, 'three to five sentences for a page: ' + summary.chosen);
  const text = formatExtractive(summary);
  assert.match(text, /^[^\n]+\n\nImportant takeaways:\n- /);
  assert.ok(/book/i.test(summary.lead), 'the lead is about what the text is about: ' + summary.lead);
  const order = [summary.lead.split('. ')[0], ...summary.takeaways].map(sentence => PAGE.indexOf(sentence.slice(0, 30)));
  assert.ok(order.every(position => position >= 0), 'every sentence is from the text');
  assert.deepEqual([...summary.takeaways].map(s => PAGE.indexOf(s)), [...summary.takeaways].map(s => PAGE.indexOf(s)).sort((a, b) => a - b), 'takeaways in reading order');
});

test('a chapter gets more sentences than a page, never more than a third of the text', () => {
  assert.equal(sentenceBudget(40, 'page'), 5); assert.equal(sentenceBudget(40, 'section'), 8); assert.equal(sentenceBudget(40, 'chapter'), 10);
  assert.equal(sentenceBudget(6, 'chapter'), 2); assert.equal(sentenceBudget(1, 'page'), 1);
});

test('a short text — a comic page’s lettering, a caption — is its own summary; numbers alone and nothing at all give none', () => {
  const comic = summarizeExtractively('TOPH? WHAT\'RE YOU DOING IN THE CAPITAL? HAD A MEETING WITH ZUKO. OW! I NEEDED A BREAK.', { kind: 'page' });
  assert.ok(comic && comic.takeaways.length === 0 && /CAPITAL/.test(comic.lead) && /BREAK/.test(comic.lead), JSON.stringify(comic));
  assert.equal(summarizeExtractively('12 34 56. 78, 90.', { kind: 'page' }), null);
  assert.equal(summarizeExtractively('', { kind: 'page' }), null);
  assert.equal(formatExtractive(null), '');
});

test('a long text is cut into parts at paragraph ends, then sentence ends, then words, each within the limit', () => {
  const measure = text => text.split(/\s+/).filter(Boolean).length;
  const chunks = splitIntoChunks(PAGE, measure, 40);
  assert.ok(chunks.length >= 2, 'more than one part');
  assert.ok(chunks.every(chunk => measure(chunk) <= 40), chunks.map(measure).join(','));
  assert.ok(chunks.every(chunk => /[.!?]$/.test(chunk)), 'parts end at sentence ends: ' + JSON.stringify(chunks));
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), PAGE.replace(/\s+/g, ' '), 'nothing lost');
  const run = Array.from({ length: 100 }, (_, i) => 'w' + i).join(' ');
  const byWords = splitIntoChunks(run, measure, 30);
  assert.equal(byWords.length, 4); assert.ok(byWords.every(chunk => measure(chunk) <= 30));
  assert.deepEqual(splitIntoChunks('short', measure, 40), ['short']); assert.deepEqual(splitIntoChunks('   ', measure, 40), []);
});
