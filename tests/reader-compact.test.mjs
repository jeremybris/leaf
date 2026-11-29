// The compact reading interface (2.0.7): a layout of its own, used by Leaf for Android, kept by name for Leaf for Windows.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { READER_UI, COMPACT_MENU, COMPACT_BAR, isAndroidApp, readerUiMode } from '../src/renderer/reader-compact.js';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('which layout: the one that was chosen by name, else compact on Android and full on Windows', () => {
  assert.deepEqual(READER_UI, { full: 'full', compact: 'compact' });
  assert.equal(readerUiMode({ android: true }), 'compact'); assert.equal(readerUiMode({ android: false }), 'full'); assert.equal(readerUiMode(), 'full');
  assert.equal(readerUiMode({ stored: 'compact', android: false }), 'compact', 'Windows can be given the compact one'); assert.equal(readerUiMode({ stored: 'full', android: true }), 'full');
  assert.equal(readerUiMode({ stored: 'something else', android: true }), 'compact', 'a name that is not a layout is not followed');
  assert.equal(isAndroidApp('Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36 LeafAndroid/2.0.7'), true); assert.equal(isAndroidApp('Mozilla/5.0 (Windows NT 10.0) Electron/38'), false); assert.equal(isAndroidApp(''), false);
});

test('what stays in the bars and what is in the side menu: every control of the reading interface is in one of the two, none in both', () => {
  const html = read('../src/renderer/index.html'), reader = html.slice(html.indexOf('<header class="reader-bar">'), html.indexOf('<div class="reader-warning"'));
  for (const key of [...COMPACT_MENU, ...COMPACT_BAR.filter(key => key !== 'reader-menu-toggle')]) assert.ok(reader.includes('id="' + key + '"') || reader.includes('class="' + key + '"') || reader.includes(' ' + key + '"'), key + ' is in the reading interface');
  assert.deepEqual(COMPACT_BAR, ['reader-menu-toggle', 'reader-toc-toggle', 'reader-layout', 'reader-close', 'reader-quit', 'reader-scrubber'], 'the side menu\'s button, the table of contents, the page orientation, the two close buttons and the line of the progress');
  assert.equal(COMPACT_MENU.filter(key => COMPACT_BAR.includes(key)).length, 0);
  // every button and field of the two bars is either one that stays, or is inside something that moves, or is a fullscreen button (not on Android)
  const stays = new Set([...COMPACT_BAR, 'reader-scrub-range', 'reader-fullscreen', 'reader-fullscreen-2']);
  const groups = { 'reader-left': ['reader-info', 'reader-export-open', 'reader-search-input', 'reader-search-clear', 'reader-search-prev', 'reader-search-next'], 'reader-center': ['reader-return-toc'], 'reader-footer-left': ['reader-prev-chapter', 'reader-prev', 'page-input', 'reader-next', 'reader-next-chapter'], 'reader-text-control': ['reader-text-smaller', 'reader-text-larger', 'reader-font-select'], 'reader-zoom-control': ['reader-zoom-out', 'reader-zoom-range', 'reader-zoom-in', 'reader-print'] };
  const covered = new Set([...COMPACT_MENU, ...Object.values(groups).flat()]);
  const bars = reader.slice(0, reader.indexOf('<div class="ink-bar"')) + reader.slice(reader.indexOf('<footer class="reader-footer">'));
  for (const [, id] of bars.matchAll(/<(?:button|input|select)[^>]*\bid="([^"]+)"/g)) assert.ok(stays.has(id) || covered.has(id), id + ' is neither kept in a bar nor moved to the side menu');
  for (const [group, ids] of Object.entries(groups)) { assert.ok(COMPACT_MENU.includes(group)); for (const id of ids) assert.ok(reader.includes('id="' + id + '"'), id); }
});

test('wired: set up at the start of the page, the same buttons are moved (not made twice) and can be moved back, Android has no fullscreen buttons, Back closes the side menu only', () => {
  const src = read('../src/renderer/src.js'), code = read('../src/renderer/reader-compact.js'), css = read('../src/renderer/style.css');
  assert.ok(src.includes("import { setupReaderUi } from './reader-compact.js';") && src.includes('setupTitleBar();setupReaderUi();'));
  assert.ok(code.includes("const mark = doc.createComment('reader-ui:' + key); node.before(mark); body.append(node); moved.push({ node, mark });"), 'moved, with a mark where it was');
  assert.ok(code.includes('for (const { node, mark } of moved) { mark.replaceWith(node); } moved = [];'), 'and back');
  assert.ok(code.includes("try { localStorage.setItem(STORED, want); } catch {}"), 'the choice is kept by name');
  assert.ok(code.includes('event.stopImmediatePropagation(); event.preventDefault();'), 'Escape (Back on a phone) closes the side menu and does not reach the book');
  assert.ok(css.includes('body.is-android #reader-fullscreen,body.is-android #reader-fullscreen-2{display:none !important}'));
  assert.ok(css.includes('.reader-compact .reader-footer{display:block;') && css.includes('.reader-side{position:absolute;z-index:8;top:0;bottom:0;right:0;width:min(340px,88vw);'));
  assert.ok(!css.includes('%%'), 'no doubled per cent sign in the style sheet');
});

test('on Android the buttons of the reading interface are a little larger (2.0.9): 36 px, and only there', () => {
  const css = read('../src/renderer/style.css');
  assert.ok(css.includes('body.is-android .reader .reader-button,body.is-android .reader .reader-zoom-button,body.is-android .reader .reader-side-close,body.is-android .reader .toc-close{min-width:36px;min-height:36px}'));
  assert.ok(css.includes('body.is-android .reader .reader-button:not(.reader-manga) svg,body.is-android .reader .reader-zoom-button svg{width:21px;height:21px}'), 'the icons too; the wide one of the reading direction keeps its shape');
  assert.ok(!css.split('}').some(rule => rule.includes('min-width:36px') && !rule.includes('body.is-android')), 'not on Windows');
});
