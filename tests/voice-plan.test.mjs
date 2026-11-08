// A summary read aloud with the book following: which page each sentence of the summary tells of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matterWords, summaryPages, splitAcrossPages } from '../src/renderer/voice-plan.js';

test('the words that carry a text’s matter: four letters or more, lowercased, plurals folded, the commonest left out', () => {
  assert.deepEqual(matterWords('The dragons of Ironhold were waiting, and they knew it: dragon\'s teeth.'), ['dragon', 'ironhold', 'waiting', 'knew', 'dragon', 'teeth']);
  assert.deepEqual(matterWords(''), []);
  assert.deepEqual(matterWords('a an it is'), []);
});

test('each sentence goes to the page whose text shares most of its words, and the pages never go backwards', () => {
  const parts = [
    { page: 12, text: 'Marlow arrives at the harbour at dawn. The fishing boats are already out, and the harbourmaster is nowhere to be found.' },
    { page: 13, text: 'In the tavern he meets the smuggler Vance, who offers passage to the islands for a price.' },
    { page: 14, text: 'The crossing is rough. Vance keeps to the wheel while Marlow is sick over the rail, and the islands rise out of the fog.' },
  ];
  const sentences = ['Marlow reaches the harbour at dawn and cannot find the harbourmaster.', 'A smuggler called Vance offers him passage to the islands.', 'Key points.', 'The crossing is rough and the islands appear out of the fog.'];
  assert.deepEqual(summaryPages(sentences, parts), [12, 13, 13, 14], 'a sentence that matches nothing stays on the page before it');
  // A sentence about an earlier page, coming after one about a later page, is not taken backwards: the summary tells the chapter in order.
  assert.deepEqual(summaryPages(['The islands rise out of the fog after a rough crossing, Marlow sick over the rail.', 'Vance offers passage in the tavern.'], parts), [14, 14]);
  assert.deepEqual(summaryPages([], parts), []); assert.deepEqual(summaryPages(sentences, []), []);
  assert.deepEqual(summaryPages(sentences, [parts[1]]), [13, 13, 13, 13], 'one page: every sentence is on it');
});

test('a tie goes to the earlier page', () => {
  const parts = [{ page: 3, text: 'the castle gate' }, { page: 4, text: 'the castle gate' }];
  assert.deepEqual(summaryPages(['They reach the castle gate.', 'Nothing here.'], parts), [3, 3]);
});

test('a chapter of a book without fixed pages is shared out evenly over the pages it runs over', () => {
  const text = Array.from({ length: 10 }, (_, i) => 'word' + i).join(' ');
  assert.deepEqual(splitAcrossPages(text, 7, 9), [{ page: 7, text: 'word0 word1 word2 word3' }, { page: 8, text: 'word4 word5 word6 word7' }, { page: 9, text: 'word8 word9' }]);
  assert.deepEqual(splitAcrossPages(text, 5, 5), [{ page: 5, text }]);
  assert.deepEqual(splitAcrossPages('', 2, 3), [{ page: 2, text: '' }, { page: 3, text: '' }]);
});
