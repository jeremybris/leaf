import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('the top bar of the library holds the two buttons and the filter bar at its left, in that order, and the row below it keeps only the date', () => {
  const html = read('../src/renderer/index.html'), bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>'));
  for (const id of ['choose-btn', 'add-btn', 'filter-bar', 'filter-button', 'shelf-button', 'sort-button', 'filter-count']) assert.ok(bar.includes('id="' + id + '"'), id + ' is in the top bar');
  const at = id => bar.indexOf('id="' + id + '"');
  assert.ok(at('back-btn') < at('breadcrumb') && at('breadcrumb') < at('top-left') && at('top-left') < at('choose-btn') && at('choose-btn') < at('add-btn') && at('add-btn') < at('filter-bar') && at('filter-bar') < at('filter-button') && at('filter-button') < at('shelf-button') && at('shelf-button') < at('sort-button') && at('sort-button') < bar.indexOf('class="top-actions"') && bar.indexOf('class="top-actions"') < at('search'), 'the arrow, the (hidden) words, then the buttons, the filters, and the search and the rest at the right');
  assert.ok(!html.includes('id="today"') && !html.includes('<section class="welcome"'), 'no date row under the bar (1.9.76)');
  const shelf = html.slice(html.indexOf('id="library-shelf-section"'), html.indexOf('id="home-lower"')); assert.ok(!shelf.includes('id="filter-bar"') && shelf.includes('id="all-books-browser"'), 'the filters are not above the books any more');
  assert.ok(html.includes('<div class="breadcrumb" id="breadcrumb">Your Library <span>/</span> <b id="crumb">Home</b></div>'), 'the element stays for the code and for a screen reader');
});

test('the style: the words are visually hidden, the left group wraps, the filter bar is part of the bar and not pinned by itself, a menu that is open lifts the bar; only colours of the page', () => {
  const css = read('../src/renderer/style.css'), start = css.indexOf('/* The top bar (1.9.72)'), block = css.slice(start, css.indexOf('/* ', start + 20) > 0 ? css.indexOf('/* ', start + 20) : undefined);
  assert.ok(start > 0 && block.includes('.topbar .breadcrumb{position:absolute;width:1px;height:1px;') && block.includes('.top-left{display:flex;flex:0 1 auto;flex-wrap:wrap;') && block.includes('.topbar .filter-bar,.main.pinned-topbar .topbar .filter-bar{position:static;') && block.includes('.topbar:has(.filter-menu:not([hidden])){z-index:20}'));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(block.replace(/\/\*[\s\S]*?\*\//g, '')), 'no colour of its own');
});

test('the page code: the pinned place of the first book counts the filter bar only once, and the buttons keep their handlers', () => {
  const src = read('../src/renderer/src.js');
  assert.ok(src.includes("const barInTop=typeof topbar.contains==='function'&&topbar.contains(bar),titleStrip=(()=>{try{return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb'))||0;}catch{return 0;}})(),pinned=browser.getBoundingClientRect().top+window.scrollY-titleStrip-topbar.getBoundingClientRect().height-(barInTop?0:bar.getBoundingClientRect().height)-6;"));
  assert.ok(src.includes("stickyTop=Math.ceil(titleStrip+heightOf(document.querySelector('.topbar'))"), 'the letters of the alphabet rail start under the pinned top bar, which hangs under the strip of the title bar');
  assert.ok(src.includes("{const onHome=isLocalApp&&state.view==='Home'&&!state.books.length;$('choose-btn').hidden=!onHome;$('add-btn').hidden=!onHome;}"), 'Manage Library Folders and Add Books are at the top of the Home tab only while there is no book (2.0.7: they are in Settings > Library)');
  const page = read('../src/renderer/index.html'), libraryPanel = page.slice(page.indexOf('id="settings-panel-library"'), page.indexOf('id="library-folder-list"')); assert.ok(libraryPanel.includes('<div class="settings-library-actions"><button class="btn secondary small" id="settings-manage-folders">Manage Library Folders</button><button class="btn small" id="settings-add-books">+ Add Books…</button></div>'), 'the two buttons, at the top of Settings > Library');
  assert.ok(src.includes("$('settings-add-books').onclick=addBooks;$('settings-manage-folders').onclick=()=>{$('library-folder-list').scrollIntoView({block:'nearest',behavior:'smooth'});$('add-library-folder').focus();};"));
  assert.ok(src.includes("$('choose-btn').onclick=$('empty-choose').onclick=chooseLibrary; $('add-btn').onclick=addBooks;") && src.includes("$('choose-btn').textContent=state.libraryPaths.length?'Manage Library Folders':'Choose Library Folder…';"));
});

test('the Settings button is a line drawing of a gear (eight teeth, a ring in the middle) in the colour of the other icons, not a text glyph', () => {
  const html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), button = /<button id="library-settings-btn"[^>]*>([\s\S]*?)<\/button>/.exec(html);
  assert.ok(button && button[1].startsWith('<svg viewBox="0 0 24 24"') && !button[1].includes('\u2699') && (button[1].match(/L/g) || []).length >= 24 && button[1].includes('<circle cx="12" cy="12" r="3.1"/>'), 'an SVG with a toothed outline and a ring');
  assert.equal((button[1].match(/ 0 0 1 /g) || []).length, 8, 'eight teeth, so eight stretches of the round body between them');
  assert.ok(css.includes('.settings-btn svg{width:18px;height:18px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;') && css.includes('.lexicon-btn svg{width:18px;height:18px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;'), 'drawn like the Lexicon button next to it');
});

test('Home has a Favorites row between Recently opened and Recently Added: hearted books only, most recently opened first', () => {
  const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js');
  const order = ['<h2>Recently Opened</h2>', '<h2>Favorites</h2>', '<h2>Recently Added</h2>'].map(h => html.indexOf(h));
  assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], 'the three rows in that order');
  assert.ok(html.includes('id="recent-favorites-shelf"'));
  assert.ok(src.includes("newestBooks(state.books.filter(book => state.favorites.has(book.id)), 20, book => Number(book.lastOpenedAt || book.progress?.updatedAt) || 0, true)"), 'hearted books, ordered like Recently opened, never-opened ones last');
  assert.ok(src.includes("$('recent-favorites-shelf').replaceChildren(...hearted.map(makeCard))"));
});

test('Home shows no date above the rows and no number at the right of the row names', () => {
  const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js');
  assert.ok(!html.includes('id="today"') && !/recent-(opened|favorites|added)-count/.test(html + src) && !src.includes("$('today')"), 'neither the date nor the counts of the three rows are made any more');
});

test('away from the Home tab the top bar is one row (2.0.7): Back, the filter, the folders and the order, the search, and Settings at the right end; no profile, Scan, Lexicon or cover size there', () => {
  const css = read('../src/renderer/style.css'), src = read('../src/renderer/src.js');
  assert.ok(src.includes("document.body.classList.toggle('off-home',state.view!=='Home');"));
  assert.ok(css.includes('body.off-home #cover-zoom,body.off-home #lexicon-anchor,body.off-home #scan-btn,body.off-home #profile-anchor{display:none}'), 'what is on the Home tab only');
  assert.ok(css.includes('body.off-home .topbar{flex-wrap:nowrap}') && css.includes('body.off-home .top-left,body.off-home .topbar .filter-bar{flex-wrap:nowrap;flex:0 0 auto}'), 'one row');
  assert.ok(!/body.off-home[^{]*(#back-btn|#library-settings-btn|#search)[^{]*{[^}]*display:none/.test(css), 'Back, the search and Settings stay');
  const html = read('../src/renderer/index.html'), bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>')); assert.ok(bar.indexOf('id="library-settings-btn"') > bar.indexOf('id="search"') && bar.indexOf('id="profile-anchor"') > bar.indexOf('id="library-settings-btn"'), 'with the profile gone, Settings is the last thing in the row: the place the profile has on the Home tab');
});
