// Run with: node --test
// The sidebar's icons (1.8.39): every tab's icon is a stroked picture of the same size and weight (the Home, Favorites and Settings glyphs that were
// text, and so drawn at their own sizes, are pictures now), in the one colour the tabs share (the library and host tabs were white); and a tab's
// icon stays where it is whether the sidebar is closed or open — the sidebar and its tabs keep the same padding in both states, so opening it only
// makes it wider and shows the names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
const sidebar = html.slice(html.indexOf('<aside class="sidebar">'), html.indexOf('</aside>'));

test('every tab of the page has a stroked picture for its icon, none a text glyph', () => {
  const icons = [...sidebar.matchAll(/<span class="nav-icon">(.*?)<\/span>/g)].map(match => match[1]);
  assert.equal(icons.length, 5, 'Home, All Books, Reading now, Favorites, Collections (the gear of Sharing & settings moved into Settings as its Sharing tab in 1.9.43)');
  for (const icon of icons) assert.match(icon, /^<svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true">.*<\/svg>$/, icon.slice(0, 40));
  assert.ok(sidebar.includes('data-view="Home" title="Home"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 4.5l8 7"/>'), 'a house');
  assert.ok(sidebar.includes('data-view="Favorites" title="Favorites"><span class="nav-icon"><svg class="nav-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2S4.5 15.6 4.5 10a4.1 4.1 0 0 1 7.5-2.3A4.1 4.1 0 0 1 19.5 10c0 5.6-7.5 10.2-7.5 10.2Z"/>'), 'a heart');
  assert.ok(!sidebar.includes('settings-btn') && !sidebar.includes('Sharing &'), 'no Sharing & settings button in the sidebar any more');
  for (const glyph of ['>⌂<', '>♡<', '>⚙<', '>✓<']) assert.ok(!sidebar.includes(glyph), glyph + ' is gone');
});

test('the pictures made by the page (a library, the host, a collection) are drawn the same way, and the library\'s shelf is as light as the rest', () => {
  for (const name of ['makeBookshelfIcon', 'makeHostIcon', 'makeFolderIcon']) assert.ok(src.includes('function ' + name + '(){const svg=document.createElementNS(\'http://www.w3.org/2000/svg\',\'svg\');svg.classList.add(\'nav-svg\');svg.setAttribute(\'viewBox\',\'0 0 24 24\');'), name);
  assert.ok(src.includes("path.setAttribute('d','M3.5 20h17M5.5 20V7h3.5v13M10.5 20V4h3.5v16M15.3 20l1.6-11 3.5.6-1.6 10.4');"), 'three books on a shelf, one leaning: four strokes, like the other icons');
  assert.ok(!src.includes('M3 21h18M4.5 20V4m15 16V4M4.5 11.5h15M4.5 18h15M7 5h3v5H7z'), 'the old dense shelf is gone');
});

test('one size and one colour: 18 px, stroked in the tab\'s own colour; no tab is painted white', () => {
  assert.ok(css.includes('.nav-svg{display:block;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}'));
  assert.ok(!css.includes('.library-root-tab .nav-svg{stroke:#fff}') && !/\.nav-svg\{[^}]*stroke:#fff/.test(css), 'the library and host tabs take the colour of the others');
  assert.ok(css.includes('.sidebar .nav>.nav-icon{width:20px;height:20px;flex:none;display:grid;place-items:center;font-size:16px;line-height:1}'), 'every icon sits in the same 20 px box');
  assert.ok(css.includes('.nav>.nav-icon{width:17px;text-align:center;font-size:16px}') && !css.includes('.nav>span{width:17px'), 'the old rule for the glyphs is on the icon box only, not on the names');
});

test('the icons do not move when the sidebar opens: the same padding closed and open, only the width changes', () => {
  assert.ok(css.includes('.sidebar{width:68px;padding:25px 8px;z-index:6;overflow-x:hidden;overflow-y:auto;transition:width .18s ease}'), 'closed');
  assert.ok(css.includes('.sidebar:hover,.sidebar:focus-within{width:230px;box-shadow:12px 0 28px #0005}'), 'open: wider, the same padding');
  assert.ok(css.includes('.sidebar .nav{width:100%;height:42px;justify-content:flex-start;gap:12px;padding:11px 16px;overflow:hidden;white-space:nowrap;flex:none}'), 'a tab: the icon 16 px in, which is the middle of the closed sidebar');
  assert.ok(css.includes('.sidebar:hover .nav,.sidebar:focus-within .nav{font-size:14px}'), 'open, the tab only gets its words');
  assert.ok(css.includes('.sidebar:focus-within:not(:hover){width:68px;box-shadow:none}') && css.includes('.sidebar:focus-within:not(:hover) .nav{font-size:0}'), 'closed again with the keyboard in it: the same');
  assert.ok(!/\.sidebar:hover[^{]*\{[^}]*padding/.test(css.replace(/\.sidebar:hover \.library-root-entry \.library-root-tab\{padding-right:42px\}|\.sidebar:hover \.library-root-tabs\{padding-right:2px\}/g, '')), 'nothing else pads the open sidebar');
  assert.ok(css.includes('.side-label{padding:0 16px;'), 'the headings start where the icons do');
});
