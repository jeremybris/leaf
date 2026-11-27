import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
const readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8');

test('1.9.49: Add books keeps the file where it is: nothing is copied into a library folder', () => {
  const start = main.indexOf('async function importBooks() {'), end = main.indexOf('// Byte-range access to book files', start);
  assert.ok(start > 0 && end > start, 'importBooks is in main.cjs');
  const body = main.slice(start, end);
  assert.ok(!/copyFile|libraryPath, path\.basename/.test(body), 'no copy is made');
  assert.ok(body.includes('addedFiles.push(full)') && body.includes('isPathInside(root, full)'), 'the file is remembered where it is; a file inside a library folder is that folder\'s book');
  assert.ok(body.includes("extensions: [...supported].map(extension => extension.slice(1))"), 'every format Leaf reads can be picked');
});

test('the added files are kept in the library file, read by the scan beside the library folders, and forgotten when the book is removed', () => {
  assert.ok(main.includes('addedFiles, deletedLibraryCaches,') && main.includes("addedFiles = Array.isArray(saved.addedFiles)"), 'saved and loaded');
  assert.ok(main.includes('const scanTargets = roots.map(root => ({ root })), addedByFolder = new Map();') && main.includes('for (const { root, only, stems } of scanTargets) {'), 'scanned with the folders');
  assert.ok(main.includes('if (only) entries = entries.filter(entry => !entry.isDirectory() &&'), 'only the added files (and the copies made beside them) are read from their folder');
  assert.ok(main.includes('addedFiles = addedFiles.filter(file => !samePath(file, book.path)); excludedBookIds.add(book.id);'), 'removing the book forgets the file');
  assert.match(readme, /Add books keeps the file where it is \(1\.9\.49\)/);
});
