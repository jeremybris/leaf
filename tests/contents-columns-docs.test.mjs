// Run with: node --test tests/
// The README describes the column reading of a scanned contents page and the rule for lists of one look, and the version names it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8'), pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('the README says how the column of page numbers of a scanned contents page is read', () => {
  assert.match(readme, /The column of page numbers of a scanned contents page/); assert.match(readme, /read again by itself/); assert.match(readme, /digits only/); assert.match(readme, /a link to the wrong page is worse than a row left out/); assert.match(readme, /bookmark's title is the title of the entry/); assert.match(readme, /The title of each row is read from the picture to the left of its number/); assert.match(readme, /A list in two or three columns is read column by column/); assert.match(readme, /replaces the first only when it adds to it/); assert.match(readme, /a quarter of the way into the book/); assert.match(readme, /a numbered series/);
});
test('the README says that chapters and sections that cannot be told apart are chapters', () => {
  assert.match(readme, /chapters and sections that cannot be told apart are chapters/); assert.match(readme, /an index of cross-references/);
});
test('the version and the installer named in the README are this one', () => {
  assert.equal(pkg.version, '2.0.11'); assert.match(readme, /Leaf Book Library Setup 2\.0\.11\.exe/);
});
