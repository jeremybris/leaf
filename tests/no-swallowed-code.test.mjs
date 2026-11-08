// Run with: node --test
// The source has long lines of code. A `//` comment written in the middle of one switches off everything after it on that line, and nothing complains (the code is still valid). 1.7.63 shipped with one: it switched off
// Esc, F11 and Ctrl+F in the reader. This test finds a line comment that sits after code on its line and whose text looks like more code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE_LIKE = /\)\s*\{|;\s*\}|\)\s*if\s*\(|\}\s*(if|else|for|while|const|let|var|return|function)\b|;\s*(if|const|let|var|return|for|await|window|document|\$)\b[ (.=]|=>\s*[{(\w]|\.then\(|\)\s*;|\bawait\s+\w|\bconst\s+\w+\s*=|\bfunction\s*\w*\(|\breturn\b[^.]*;/;

// The line comments that follow code on their line, with the text of the comment: [{ line, column, text }]
function trailingComments(source) {
  const found = []; let inBlock = false, inTemplate = false;
  source.split(/\r?\n/).forEach((line, index) => {
    let i = 0, quote = null, previous = '';
    if (inBlock) { const end = line.indexOf('*/'); if (end < 0) return; i = end + 2; inBlock = false; }
    for (; i < line.length; i++) {
      const ch = line[i], next = line[i + 1];
      if (inTemplate) { if (ch === '\\') { i++; continue; } if (ch === '`') inTemplate = false; continue; }
      if (quote) { if (ch === '\\') { i++; continue; } if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === '`') { inTemplate = true; continue; }
      if (ch === '/' && next === '*') { const end = line.indexOf('*/', i + 2); if (end < 0) { inBlock = true; return; } i = end + 1; continue; }
      if (ch === '/' && next === '/') { if (line.slice(0, i).trim()) found.push({ line: index + 1, column: i, text: line.slice(i + 2), before: line.slice(Math.max(0, i - 60), i) }); return; }
      if (ch === '/' && /[=(,:;!&|?{}\[]$/.test(previous)) { let j = i + 1, inClass = false; for (; j < line.length; j++) { if (line[j] === '\\') { j++; continue; } if (line[j] === '[') inClass = true; else if (line[j] === ']') inClass = false; else if (line[j] === '/' && !inClass) break; } i = j; previous = '/'; continue; }
      if (!/\s/.test(ch)) previous = previous.slice(-1) + ch;
    }
  });
  return found;
}
const swallowing = source => trailingComments(source).filter(comment => CODE_LIKE.test(comment.text) && !/https?:$/.test(comment.before.trim()));

test('the finder: it sees a comment that swallows code, and leaves ordinary comments, URLs, regular expressions and strings alone', () => {
  assert.equal(swallowing("a();if(x){b();}   // (note)if(y){c();return;}if(z){d();}").length, 1, 'the 1.7.63 mistake');
  assert.equal(swallowing('a(); // (a window whose page crashed)').length, 0); assert.equal(swallowing('const url = "http://example.com/a"; b();').length, 0); assert.equal(swallowing("const path = /a\\/\\/b/.test(x); // see above").length, 0);
  assert.equal(swallowing("const s = 'x // y; if (z) { w(); }'; go();").length, 0, 'a // inside a string is not a comment'); assert.equal(swallowing('// a whole line of comment: if (x) { y(); }').length, 0, 'a comment on its own line is a comment');
  assert.equal(swallowing('f(); // then it returns; the rest is up to the caller').length, 0); assert.equal(swallowing('const t = `a // b ${x}`; g(); /* if (a) { b(); } */ h();').length, 0);
  assert.equal(swallowing('go();   // 1) first; 2) second').length, 0, 'numbered notes are not code');
});

test('no line of the app has a comment in the middle of it that swallows code', () => {
  const root = fileURLToPath(new URL('..', import.meta.url)), flagged = [];
  const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { if (['node_modules', 'dist', 'release', 'public', 'tesseract'].includes(entry.name)) continue; const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (/\.(js|cjs|mjs)$/.test(entry.name)) for (const comment of swallowing(fs.readFileSync(full, 'utf8'))) flagged.push(path.relative(root, full) + ':' + comment.line + ' ...' + comment.before.trim().slice(-40) + ' //' + comment.text.slice(0, 80)); } };
  walk(path.join(root, 'src')); walk(path.join(root, 'scripts'));
  assert.deepEqual(flagged, [], 'a // comment after code on a line of code hides what follows it:\n' + flagged.join('\n'));
});
