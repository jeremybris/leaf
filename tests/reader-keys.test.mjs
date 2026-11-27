// Run with: node --test
// The reader's keyboard (onKeys, cut out of reader.js and run for real against stand-ins): Esc takes the person out of fullscreen (one monitor or two) before it does anything else to the book,
// F11 toggles fullscreen, Ctrl+F opens the search, Ctrl+P opens the Print menu where the app can print. (1.7.63 shipped with a comment in the middle of the Ctrl+P line that switched Esc, F11 and Ctrl+F off.)
// And what makes Esc dependable: a held key counts once, an impatient second Esc does not close the book, the keys work inside an EPUB page frame at once, the window tells the page about every fullscreen change,
// and a question left open under the reader does not take its keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), srcjs = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
function cutFunction(source, name) {
  const start = source.indexOf('function ' + name + '('); assert.ok(start >= 0, name + ' is in the source');
  let depth = 0, at = source.indexOf('{', start);
  for (; at < source.length; at++) { const ch = source[at]; if (ch === '{') depth++; else if (ch === '}' && --depth === 0) break; }
  return source.slice(start, at + 1);
}
const onKeysSource = cutFunction(reader, 'onKeys');
const graceDeclaration = reader.match(/let leftFullscreenAt=0;const FULLSCREEN_EXIT_GRACE_MS=\d+;/)?.[0]; assert.ok(graceDeclaration, 'the grace time after an Esc that left fullscreen is declared');
const FELL = new Error('fell through every key of this block');   // tabAction is the first thing after Esc / F11 / Ctrl+F / Ctrl+P: a key that gets there was not handled by them
const NAMES = ['$', 'printDialogOpen', 'inkDialogOpen', 'hideInkDialog', 'pdfInk', 'printAvailable', 'openPrintDialog', 'openReaderSearch', '__wanted', 'toggleFullscreen', 'requestCloseReader', 'tabAction', 'Date', 'summaryDialogOpen', 'closeSummaryDialog', 'annotationSheetOpen', 'closeAnnotationSheet', 'hideSelectionMenu', 'toggleAnnotationsPanel', 'audioPlayer'];   // (the summary dialog and the annotation sheet are closed in these tests)
const factory = new Function(...NAMES, 'let fullscreenWanted=__wanted;let outsideBook=null;let selectionMenu=null;' + graceDeclaration + '\n' + onKeysSource + '\nreturn { onKeys, setWanted: value => { fullscreenWanted = value; } };');

// One reader for one test: what is open, what the fullscreen is, a clock, and a record of what the keys did.
function makeReader({ open = true, controls = false, printMenu = false, inkDialog = false, toc = false, pen = false, fullscreen = 'off', canPrint = true } = {}) {
  const calls = [], classes = { toc }, clock = { t: 100000 };
  const el = id => ({ classList: { contains: name => (id === 'reader-backdrop' ? open && name === 'open' : id === 'controls-backdrop' ? controls && name === 'open' : id === 'reader' ? classes.toc && name === 'toc-open' : false), remove: name => { if (id === 'reader' && name === 'toc-open') { classes.toc = false; calls.push('close contents'); } }, add() {}, toggle() {} } });
  let api = null;
  api = factory(el, () => printMenu, () => inkDialog, () => calls.push('hide save question'), { isActive: () => pen, setActive: value => calls.push('pen ' + (value ? 'on' : 'off')), undo() {}, redo() {} }, () => canPrint,
    () => calls.push('open print menu'), () => calls.push('open search'), fullscreen, enabled => { calls.push('fullscreen ' + (enabled ? 'on' : 'off')); api.setWanted(enabled ? 'single' : 'off'); }, () => calls.push('close book'), () => { throw FELL; }, { now: () => clock.t }, () => false, () => {}, () => false, () => {}, () => {}, () => {}, null);   // (no audiobook is open)
  const press = (key, extra = {}) => { const event = { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, target: null, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra }; let fell = false; try { api.onKeys(event); } catch (error) { if (error !== FELL) throw error; fell = true; } return { event, fell }; };
  return { press, calls, clock };
}

test('Esc ends fullscreen on one monitor, and fullscreen across two monitors, and does nothing else to the book', () => {
  for (const mode of ['single', 'span']) {
    const r = makeReader({ fullscreen: mode }); const { fell } = r.press('Escape');
    assert.deepEqual(r.calls, ['fullscreen off'], mode + ': fullscreen ends, the book stays open'); assert.equal(fell, false);
  }
});
test('Esc with no fullscreen closes the book (as it always did)', () => {
  const r = makeReader({ fullscreen: 'off' }); r.press('Escape'); assert.deepEqual(r.calls, ['close book']);
});
test('Esc puts away what is on top first: the contents list, then the pen, then fullscreen, then the book', () => {
  const r = makeReader({ toc: true, pen: true, fullscreen: 'span' });
  r.press('Escape'); assert.deepEqual(r.calls, ['close contents'], 'the contents list first (fullscreen stays)');
  r.press('Escape'); assert.deepEqual(r.calls, ['close contents', 'pen off'], 'then the pen');
  const second = makeReader({ pen: true, fullscreen: 'single' }); second.press('Escape'); assert.deepEqual(second.calls, ['pen off']); second.press('Escape'); assert.deepEqual(second.calls, ['pen off', 'pen off'], '(the stand-in pen stays on: the test only checks what Esc asks for)');
  const third = makeReader({ fullscreen: 'single' }); third.press('Escape'); assert.deepEqual(third.calls, ['fullscreen off']);
});
test('Esc is the save question\'s while it is open, the Print menu\'s while it is open, and nobody\'s when no book is open', () => {
  const ink = makeReader({ inkDialog: true, fullscreen: 'single' }); ink.press('Escape'); assert.deepEqual(ink.calls, ['hide save question'], 'the question is put away, fullscreen and the book stay');
  const menu = makeReader({ printMenu: true, fullscreen: 'single' }); const result = menu.press('Escape'); assert.deepEqual(menu.calls, []); assert.equal(result.fell, false);
  const help = makeReader({ controls: true, fullscreen: 'single' }); help.press('Escape'); assert.deepEqual(help.calls, [], 'the Controls dialog has the keyboard');
  const closed = makeReader({ open: false, fullscreen: 'single' }); closed.press('Escape'); closed.press('F11'); assert.deepEqual(closed.calls, [], 'no book: the library\'s own keys');
});
test('F11 turns fullscreen on when it is off and off when it is on (one monitor or two)', () => {
  const off = makeReader({ fullscreen: 'off' }); const result = off.press('F11'); assert.deepEqual(off.calls, ['fullscreen on']); assert.equal(result.event.prevented, true);
  for (const mode of ['single', 'span']) { const on = makeReader({ fullscreen: mode }); on.press('F11'); assert.deepEqual(on.calls, ['fullscreen off'], mode); }
});
test('Ctrl+F (and Cmd+F) opens the search in the book; Ctrl+P opens the Print menu where the app can print and is the browser\'s own where it cannot', () => {
  for (const extra of [{ ctrlKey: true }, { metaKey: true }]) { for (const key of ['f', 'F']) { const r = makeReader(); const result = r.press(key, extra); assert.deepEqual(r.calls, ['open search']); assert.equal(result.event.prevented, true); } }
  for (const key of ['p', 'P']) { const r = makeReader({ canPrint: true }); const result = r.press(key, { ctrlKey: true }); assert.deepEqual(r.calls, ['open print menu']); assert.equal(result.event.prevented, true); }
  const browser = makeReader({ canPrint: false }); const result = browser.press('p', { ctrlKey: true }); assert.deepEqual(browser.calls, [], 'no menu'); assert.equal(result.event.prevented, false, 'the browser prints'); assert.equal(result.fell, true, 'and the key went on to the rest of the keys');
  const alt = makeReader(); alt.press('f', { ctrlKey: true, altKey: true }); assert.deepEqual(alt.calls, [], 'Ctrl+Alt+F is not Ctrl+F (AltGr on some keyboards)');
});
test('the keys of the reader are one block of code: nothing in it is a comment (the Ctrl+P line of 1.7.63 swallowed Esc, F11 and Ctrl+F)', () => {
  const start = reader.indexOf('function onKeys('), f11 = reader.indexOf("if(event.key==='F11'){event.preventDefault();toggleFullscreen(", start); assert.ok(start > 0 && f11 > start);
  const lineStart = reader.lastIndexOf('\n', f11) + 1, lineEnd = reader.indexOf('\n', f11), line = reader.slice(lineStart, lineEnd);
  assert.ok(line.includes('if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.key===\'p\''), 'the line of Ctrl+P, Ctrl+F, Esc and F11');
  assert.ok(!line.includes('//'), 'no // anywhere in that line: everything on it is code');
  assert.ok(line.includes("if(event.key==='Escape'){if(audioPlayer?.closeOverlay())event.preventDefault();else if(annotationSheetOpen())closeAnnotationSheet();else if(selectionMenu)hideSelectionMenu();else if($('reader').classList.contains('annotations-open'))toggleAnnotationsPanel(false);else if($('reader').classList.contains('toc-open'))") && line.includes("else if(fullscreenWanted!=='off'){toggleFullscreen(false);leftFullscreenAt=Date.now();}else if(Date.now()-leftFullscreenAt>FULLSCREEN_EXIT_GRACE_MS)requestCloseReader();return;}") && line.includes("if(event.key==='F11'){event.preventDefault();toggleFullscreen(fullscreenWanted==='off');return;}"), 'Esc and F11 are on it');
});

// ---------------------------------------------------------------------------------------------------- a held key, an impatient second Esc
test('a key held down counts once: a held Esc does not go on to put away the list, the pen or the book, and a held F11 does not flap fullscreen', () => {
  for (const mode of ['single', 'span', 'off']) { const r = makeReader({ fullscreen: mode, toc: true, pen: true }); const result = r.press('Escape', { repeat: true }); assert.deepEqual(r.calls, [], mode + ': a repeat of Esc does nothing'); assert.equal(result.fell, false); }
  const f11 = makeReader({ fullscreen: 'single' }); const held = f11.press('F11', { repeat: true }); assert.deepEqual(f11.calls, []); assert.equal(held.event.prevented, true, 'the menu\'s own F11 does not get a repeat either');
  const first = makeReader({ fullscreen: 'single' }); first.press('Escape'); first.press('Escape', { repeat: true }); first.press('Escape', { repeat: true }); assert.deepEqual(first.calls, ['fullscreen off'], 'a long press: fullscreen ends, the book stays');
  const ink = makeReader({ inkDialog: true }); ink.press('Escape', { repeat: true }); assert.deepEqual(ink.calls, [], 'a repeat does not put the save question away either');
  const ctrlF = makeReader(); ctrlF.press('f', { ctrlKey: true, repeat: true }); assert.deepEqual(ctrlF.calls, ['open search'], 'other keys are untouched');
});
test('an Esc right after the Esc that left fullscreen does not close the book while the window is still changing; one a moment later does', () => {
  const r = makeReader({ fullscreen: 'span' }); r.press('Escape'); assert.deepEqual(r.calls, ['fullscreen off']);
  r.clock.t += 300; r.press('Escape'); assert.deepEqual(r.calls, ['fullscreen off'], 'an impatient second Esc (the window has not finished coming back) is ignored');
  r.clock.t += 700; r.press('Escape'); assert.deepEqual(r.calls, ['fullscreen off'], 'still inside the grace time (1000 ms after the first)');
  r.clock.t += 400; r.press('Escape'); assert.deepEqual(r.calls, ['fullscreen off', 'close book'], 'once the window is back, Esc closes the book as it always did');
  const plain = makeReader({ fullscreen: 'off' }); plain.press('Escape'); assert.deepEqual(plain.calls, ['close book'], 'with no fullscreen to leave there is nothing to wait for');
  const other = makeReader({ fullscreen: 'single' }); other.press('F11'); other.press('Escape'); assert.deepEqual(other.calls, ['fullscreen off', 'close book'], 'only an Esc that left fullscreen starts the wait (F11 is another key)');
});

// ---------------------------------------------------------------------------------------------------- the keys inside an EPUB page frame
test('the keys of an EPUB page frame are bound as soon as the page is shown, not after the slow page count, once per frame, and a frame that cannot be reached is skipped', () => {
  const display = reader.indexOf('try{await rendition.display(locator);}'), bind = reader.indexOf("rendition.on('rendered',()=>bindEpubKeys());bindEpubKeys();"), ready = reader.indexOf('await epub.ready;removeReaderLoading();'), locations = reader.indexOf('await loadEpubLocations(epub,book)');
  assert.ok(display > 0 && display < bind && bind < ready && ready < locations, 'right after the page is displayed: before the wait for the book and before the page count');
  const calls = [], listening = [], make = () => ({ contentDocument: { documentElement: { dataset: {} }, addEventListener: (type, fn) => listening.push([type, fn]) } });
  const frames = [make(), make(), { get contentDocument() { throw new Error('not reachable'); } }, { contentDocument: null }];
  const onKeys = () => {}, bindEpubKeys = new Function('$', 'onKeys', cutFunction(reader, 'bindEpubKeys') + '\nreturn bindEpubKeys;')(() => ({ querySelectorAll: selector => { calls.push(selector); return frames; } }), onKeys);
  bindEpubKeys(); bindEpubKeys(); assert.deepEqual(calls, ['iframe', 'iframe']); assert.equal(listening.length, 2, 'one keydown listener on each of the two frames, however many times it is called'); assert.ok(listening.every(([type, fn]) => type === 'keydown' && fn === onKeys));
  assert.match(reader, /function bindEpubPageEvents\(\)\{[^\n]*doc\.addEventListener\('keydown',onKeys\)/, 'the rest of the page events still bind later, with the same listener (a second registration of it changes nothing)');
});

// ---------------------------------------------------------------------------------------------------- the window tells the page about every fullscreen change
test('the window tells the page whenever it enters or leaves fullscreen (View > Toggle Full Screen, F11 under a dialog), so that Esc always knows where it is', () => {
  const block = main.match(/  const tellFullscreen = mode => \{[^\n]*\n  win\.on\('enter-full-screen'[^\n]*\n/)?.[0]; assert.ok(block, 'createWindow has the two listeners');
  assert.ok(main.indexOf(block) > main.indexOf('function createWindow()') && main.indexOf(block) < main.indexOf("win.on('close', event =>"), 'in createWindow, before the close handler');
  const handlers = {}, sent = []; const win = { destroyed: false, isDestroyed() { return this.destroyed; }, on: (event, fn) => { handlers[event] = fn; }, webContents: { destroyed: false, isDestroyed() { return this.destroyed; }, send: (...args) => sent.push(args) } };
  let changing = false; new Function('win', 'fullscreenChanging', block)(win, () => changing);
  handlers['enter-full-screen'](); handlers['leave-full-screen'](); assert.deepEqual(sent, [['leaf:fullscreen-changed', 'single'], ['leaf:fullscreen-changed', 'off']]);
  changing = true; handlers['enter-full-screen'](); handlers['leave-full-screen'](); changing = false; assert.equal(sent.length, 2, 'while the fullscreen controller makes its own change the page is not told step by step (an Esc between two steps closed the book): it hears where the change ended');
  win.destroyed = true; handlers['enter-full-screen'](); win.destroyed = false; win.webContents.destroyed = true; handlers['leave-full-screen'](); assert.equal(sent.length, 2, 'a window that is gone is not written to');
  win.webContents.destroyed = false; win.webContents.send = () => { throw new Error('page is gone'); }; assert.doesNotThrow(() => handlers['enter-full-screen'](), 'no crash if the page is gone');
  assert.match(reader, /window\.leaf\.onFullscreenChanged\(mode=>\{if\(!readerFullscreen&&!\$\('reader-backdrop'\)\.classList\.contains\('open'\)\)return;readerFullscreen=mode!=='off';readerFullscreenSpan=mode==='span';if\(!fullscreenPending\)fullscreenWanted=currentFullscreenMode\(\);/, 'the page takes it, and a change it asked for itself is left to finish');
});

// ---------------------------------------------------------------------------------------------------- a question left open under the reader
test('a naming or confirming question of the library that is left open when Windows opens a book does not take the reader\'s keys', () => {
  assert.ok(srcjs.includes("const onKey=event=>{\n      if(document.body.classList.contains('reader-open'))return;"), 'the collection / disconnect dialog');
  assert.ok(srcjs.includes("const onKey=event=>{if(document.body.classList.contains('reader-open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();done(false);}};"), 'the remove-local-copy question');
  assert.ok(reader.includes("document.body.classList.add('reader-open')") && reader.includes("document.body.classList.remove('reader-open')"), 'the class is the reader\'s own open / closed flag');
});

test('the README says what Esc does', () => {
  assert.match(readme, /F11 does the same, and Esc leaves it: Esc puts away what is on top of the book first, the contents list and then the pen, then leaves fullscreen, and one more Esc closes the book\. A key held down counts once, and an Esc pressed again within a second of leaving fullscreen is ignored/);
  assert.match(readme, /Fullscreen made from the View menu is followed too, so Esc always leaves the fullscreen the window is in/);
});
