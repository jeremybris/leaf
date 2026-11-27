// Run with: node --test
// The fonts of the reader's font menu (src/renderer/reader-fonts.js): the ones that come with Leaf are there, whole and with their licence; what a book's page is given; the menu is filled; how it is wired.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED_FONTS, SYSTEM_FONTS, fontValue, bundledFontFor, fontFaceCss, fillFontSelect } from '../src/renderer/reader-fonts.js';

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const reader = read('src/renderer/reader.js'), main = read('src/main/main.cjs'), html = read('src/renderer/index.html'), notices = read('THIRD-PARTY-NOTICES.md'), readme = read('docs/DETAILS.md');
const MENU = ['Georgia, serif', 'Arial, sans-serif', 'Verdana, sans-serif', 'Tahoma, sans-serif', "'Times New Roman', serif"];

test('every font that comes with Leaf is a whole woff2 file next to its licence, and no value is given twice', () => {
  assert.ok(BUNDLED_FONTS.length >= 7); const values = new Set(MENU);
  for (const font of BUNDLED_FONTS) {
    const folder = path.join(root, 'src/renderer/public/fonts', font.slug); assert.ok(fs.existsSync(folder), font.family + ' has its folder');
    for (const [file, weight, style] of font.faces) { const bytes = fs.readFileSync(path.join(folder, file)); assert.equal(bytes.toString('latin1', 0, 4), 'wOF2', file); assert.ok(bytes.length > 5000, file + ' is not an empty stub'); assert.match(weight, /^\d{3}( \d{3})?$/); assert.ok(['normal', 'italic'].includes(style)); }
    assert.match(fs.readFileSync(path.join(folder, 'OFL.txt'), 'utf8'), /SIL OPEN FONT LICENSE Version 1\.1/, font.family + ' comes with its licence');
    assert.match(font.fallback, /serif|sans-serif/, font.family + ' has a generic family to fall back on');
    const value = fontValue(font); assert.ok(!values.has(value), value + ' is new'); values.add(value); assert.equal(bundledFontFor(value), font);
    assert.ok(notices.includes('**' + font.family + '**'), font.family + ' is in THIRD-PARTY-NOTICES.md');
  }
  for (const [value] of SYSTEM_FONTS) { assert.ok(!values.has(value), value + ' is new'); values.add(value); }
  for (const value of MENU) assert.ok(html.includes('<option value="' + value + '">'), 'the five of the menu are still there: ' + value);
  assert.equal(fontFaceCss('Georgia, serif', 'http://x'), '', 'a font of the computer needs nothing'); assert.equal(bundledFontFor("'Nope', serif"), null);
});

test('a book\'s page is given the @font-face rules of the chosen font, with whole addresses, in every weight the family has', () => {
  const css = fontFaceCss(fontValue(bundledFontFor("'Merriweather', Georgia, serif")), 'http://127.0.0.1:47281');
  assert.equal((css.match(/@font-face/g) || []).length, 4); assert.ok(css.includes('src:url("http://127.0.0.1:47281/fonts/merriweather/Merriweather-BoldItalic.woff2") format("woff2")') && css.includes('font-weight:700;') && css.includes('font-style:italic;'));
  assert.ok(fontFaceCss("'EB Garamond', Georgia, serif", '').includes('font-weight:400 800;'), 'a variable font gives its range'); assert.ok(fontFaceCss("'EB Garamond', Georgia, serif", '').includes('url("/fonts/eb-garamond/'));
  for (const font of BUNDLED_FONTS) assert.ok(fontFaceCss(fontValue(font), 'http://h').includes("font-family:'" + font.family + "'"), font.family);
});

test('the menu keeps its five, and gets the other fonts of the computer and the bundled ones, each name in its own font', () => {
  const made = []; const doc = { head: { appendChild: item => made.push(item) }, getElementById: () => null, createElement: tag => ({ tag, style: {}, children: [], appendChild(child) { this.children.push(child); } }) };
  const select = { options: MENU.map(value => ({ value })), children: [], appendChild(group) { this.children.push(group); } };
  fillFontSelect(select, doc, 'http://h');
  assert.deepEqual(select.children.map(group => group.label), ['More Fonts of This Computer', 'Fonts That Come With Leaf']);
  assert.deepEqual(select.children[0].children.map(option => option.textContent), SYSTEM_FONTS.map(([, name]) => name)); assert.deepEqual(select.children[1].children.map(option => option.textContent), BUNDLED_FONTS.map(font => font.family));
  for (const option of select.children[1].children) assert.equal(option.style.fontFamily, option.value, 'each name in its own font');
  assert.equal(made.length, 1); assert.equal(made[0].id, 'leaf-font-previews'); assert.equal((made[0].textContent.match(/@font-face/g) || []).length, BUNDLED_FONTS.reduce((sum, font) => sum + font.faces.length, 0), 'the window itself has the faces for the menu');
});

test('wired: the book\'s page gets the faces (EPUB: rendition hook and the pages already open; MOBI/FB2: the style foliate pages get), the menu is filled once, the server lets the fonts be fetched by that page', () => {
  assert.ok(reader.includes("import { fillFontSelect, fontFaceCss } from './reader-fonts.js';") && reader.includes("fillFontSelect($('reader-font-select'));$('reader-font-select').addEventListener('change',saveTextPreferences);"));
  assert.ok(reader.includes("const font=$('reader-font-select').value||'Georgia, serif';const faces=fontFaceCss(font,location.origin);") && reader.includes('for(const contents of rendition.getContents?.()||[])setBookFontFaces(contents.document,faces);') && reader.includes('styleText=faces+`html{font-size:${size}!important;'));
  assert.ok(reader.includes("rendition.hooks.content.register(contents=>setBookFontFaces(contents.document,fontFaceCss($('reader-font-select').value,location.origin)));"), 'a page of the book that opens later gets them too');
  assert.ok(main.includes("res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');") && main.includes("web.use(express.static(path.join(__dirname, '../../dist/renderer'), { setHeaders"), 'the fonts carry the header');
  assert.ok(readme.includes("More fonts in the reader's font menu (1.8.63)"));
});
