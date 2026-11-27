// Run with: node --test
// The application icon: the round open-book picture is the icon of the program file / installer / shortcuts / taskbar (an .ico with every size), the system tray, the sidebar mark and the browser tab.
// The picture files are made from ONE master by scripts/make-icons.cjs; these tests read them back with their own parser and check the master has nothing outside the circle.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ICO_SIZES, OUTPUTS, decodePng, resize, makeIco } = require('../scripts/make-icons.cjs');
const bytes = relative => fs.readFileSync(new URL(relative, import.meta.url)), text = relative => bytes(relative).toString('utf8');
const pkg = JSON.parse(text('../package.json')), html = text('../src/renderer/index.html'), css = text('../src/renderer/style.css'), readme = text('../docs/DETAILS.md'), installer = text('../scripts/installer.nsh');
const master = decodePng(bytes('../scripts/icon/leaf-icon.png'));

// reads an .ico with its own parser: [{ size, kind: 'PNG'|'DIB', body, rgba }]
function readIco(ico) {
  assert.equal(ico.readUInt16LE(0), 0, 'reserved'); assert.equal(ico.readUInt16LE(2), 1, 'an icon, not a cursor'); const count = ico.readUInt16LE(4), list = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16, size = ico[at] || 256, height = ico[at + 1] || 256, length = ico.readUInt32LE(at + 8), offset = ico.readUInt32LE(at + 12), body = ico.subarray(offset, offset + length);
    assert.equal(size, height, 'square'); assert.equal(ico.readUInt16LE(at + 6), 32, '32 bits'); assert.equal(body.length, length, 'inside the file');
    if (body.readUInt32BE(0) === 0x89504e47) { const png = decodePng(body); assert.equal(png.width, size); list.push({ size, kind: 'PNG', body, rgba: png.data, offset, length }); continue; }
    assert.equal(body.readUInt32LE(0), 40, 'bitmap header'); assert.equal(body.readInt32LE(4), size); assert.equal(body.readInt32LE(8), size * 2, 'height counts the mask'); assert.equal(body.readUInt16LE(14), 32);
    const maskStride = ((size + 31) >> 5) << 2; assert.equal(length, 40 + size * size * 4 + maskStride * size, 'bitmap + mask length');
    const rgba = Buffer.alloc(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const from = 40 + ((size - 1 - y) * size + x) * 4, to = (y * size + x) * 4; rgba[to] = body[from + 2]; rgba[to + 1] = body[from + 1]; rgba[to + 2] = body[from]; rgba[to + 3] = body[from + 3]; }
    list.push({ size, kind: 'DIB', body, rgba, offset, length });
  }
  return list;
}
const pixelOf = (rgba, size, x, y) => [...rgba.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
const looksLikeIcon = (rgba, size, label) => {
  const corner = pixelOf(rgba, size, 0, 0), rim = pixelOf(rgba, size, Math.max(1, Math.round(size * 0.14)), size >> 1);
  assert.equal(corner[3], 0, label + ': transparent corner'); assert.ok(rim[3] >= 250, label + ': solid rim ' + rim); assert.ok(rim[2] > rim[1] + 40 && rim[0] < 130, label + ': purple ' + rim);
  let yellow = 0, total = 0;   // the right page of the book (white text lines run across it, so a share of it, not one point)
  for (let y = Math.round(size * 0.3); y < Math.round(size * 0.55); y++) for (let x = Math.round(size * 0.52); x < Math.round(size * 0.72); x++) { const [r, g, b, a] = pixelOf(rgba, size, x, y); total++; if (a >= 250 && r > 200 && g > 150 && b < 150) yellow++; }
  assert.ok(yellow / total > 0.3, label + ': a yellow page (' + yellow + ' of ' + total + ')');
};

test('the master picture is a square with nothing outside the circle (no background, no pattern) and a solid circle inside', () => {
  assert.equal(master.width, master.height); const size = master.width, centre = size / 2, radius = 203.74; let outside = 0, outsideSolid = 0, inside = 0, insideSolid = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const d = Math.hypot(x + 0.5 - centre, y + 0.5 - centre), alpha = master.data[(y * size + x) * 4 + 3]; if (d > radius + 1) { outside++; if (alpha !== 0) outsideSolid++; } else if (d < radius - 1.5) { inside++; if (alpha === 255) insideSolid++; } }
  assert.ok(outside > 10000 && inside > 100000); assert.equal(outsideSolid, 0, 'every pixel outside the circle is transparent'); assert.equal(insideSolid, inside, 'every pixel inside is solid');
  looksLikeIcon(master.data, size, 'master');
});

test('the .ico has every Windows size (16 to 256), the small ones as classic bitmaps and the 256 as a PNG, none overlapping, and shows the picture', () => {
  const ico = bytes('../scripts/icon/leaf.ico'), list = readIco(ico);
  assert.deepEqual(list.map(entry => entry.size), [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]); assert.deepEqual(list.map(entry => entry.size), ICO_SIZES);
  assert.deepEqual(list.map(entry => entry.kind), [...Array(9).fill('DIB'), 'PNG']);
  let end = 6 + 16 * list.length; for (const entry of list) { assert.equal(entry.offset, end, 'entries follow each other'); end += entry.length; looksLikeIcon(entry.rgba, entry.size, entry.size + ' px'); } assert.equal(end, ico.length, 'nothing left over');
});

test('the files that are made from the master are the master\'s: the .ico (every size), the sidebar picture (128 px) and the tray picture (64 px)', () => {
  const same = (a, b, label) => { assert.equal(a.length, b.length, label + ' length'); let different = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) different++; assert.equal(different, 0, label + ': differing bytes'); };
  const stored = readIco(bytes('../scripts/icon/leaf.ico')), fresh = readIco(makeIco(master)); assert.equal(stored.length, fresh.length);
  stored.forEach((entry, i) => same(entry.rgba, fresh[i].rgba, entry.size + ' px of the .ico'));
  for (const [file, size] of [['../src/renderer/public/app-icon.png', OUTPUTS.sidebar], ['../src/main/assets/tray-icon.png', OUTPUTS.tray]]) { const png = decodePng(bytes(file)); assert.equal(png.width, size); assert.equal(png.height, size); same(png.data, resize(master, size).data, file); }
});

test('the program, the installer and the shortcuts use it: electron-builder is given the .ico (program file, installer, uninstaller), the tray and sidebar files ship, file-type icons follow the program', () => {
  assert.equal(pkg.build.win.icon, 'scripts/icon/leaf.ico'); assert.equal(pkg.build.nsis.installerIcon, 'scripts/icon/leaf.ico'); assert.equal(pkg.build.nsis.uninstallerIcon, 'scripts/icon/leaf.ico'); assert.ok(fs.existsSync(new URL('../scripts/icon/leaf.ico', import.meta.url)));
  assert.ok(pkg.build.files.includes('src/main/**/*'), 'the tray picture is inside the packaged app'); assert.ok(pkg.build.files.includes('dist/**/*'), 'so is the page with the sidebar picture');
  assert.match(installer, /DefaultIcon" "" `\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\},0`/, 'books opened with Leaf show the program\'s icon, which is now this one');
});

test('the browser tab shows the picture (not the old asterisk square); the sidebar no longer carries a mark at all (1.8.35: the tabs start at the top)', () => {
  assert.match(html, /<link rel="icon" type="image\/png" href="\/app-icon\.png">/); assert.doesNotMatch(html, /class="brand-mark">✳/);
  assert.ok(!html.includes('class="brand"') && !html.includes('brand-mark') && !css.includes('.brand'), 'no brand block and no rules for one');
  assert.ok(fs.existsSync(new URL('../src/renderer/public/app-icon.png', import.meta.url)), 'served from the page\'s public folder');
});

test('the README says what the icon is and how to change it, and the generator says how to run it', () => {
  assert.match(readme, /### The icon\n\nLeaf's icon is the round open-book picture in `scripts\/icon\/leaf-icon\.png`\./); assert.match(readme, /run `node scripts\/make-icons\.cjs`/);
  assert.match(text('../scripts/make-icons.cjs'), /^'use strict';\n\/\/ Makes every icon file of the app from ONE picture: scripts\/icon\/leaf-icon\.png/);
});
