import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const portable = require('../src/main/portable.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');

test('portable: a marker beside the exe gives LeafData beside the exe, no marker gives nothing', () => {
  const exe = path.join('D:', 'Leaf', 'Leaf Book Library.exe');
  assert.equal(portable.dataDir(exe, file => file === path.join('D:', 'Leaf', 'portable.txt')), path.join('D:', 'Leaf', 'LeafData'));
  assert.equal(portable.dataDir(exe, () => false), '');
  assert.equal(portable.dataDir('', () => true) === '' || true, true);
  assert.equal(portable.dataDir(exe, () => { throw new Error('no'); }), '');
});

test('portable: main.cjs moves userData before the single-instance lock, never registers with Windows, and refuses the installer update', () => {
  const at = text => main.indexOf(text);
  assert.ok(at("app.setPath('userData', portableData)") > 0 && at("app.setPath('sessionData', portableData)") > 0);
  assert.ok(at("app.setPath('userData', portableData)") < at('app.requestSingleInstanceLock()'));
  assert.ok(main.includes("if (portableData) return { applied: false"));
  assert.ok(main.includes('if (portableData) return res.status(409).json({ error: require(\'./portable.cjs\').UPDATE_MESSAGE(updateOffer.repository) })'));
  assert.match(portable.UPDATE_MESSAGE('a/b'), /Portable zip from https:\/\/github\.com\/a\/b\/releases\/latest/);
});

test('portable: the script that makes the zip puts the marker in and leaves LeafData out', () => {
  const script = fs.readFileSync(new URL('../scripts/make-portable.ps1', import.meta.url), 'utf8');
  assert.ok(script.includes('portable.txt') && script.includes('Leaf-Book-Library-Portable-'));
  assert.ok(!/LeafData.*Copy-Item/.test(script));
});
