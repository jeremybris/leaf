// Run with: node --test
// The reading interface (the bar at the top and the one at the foot): shown and hidden by hand - the Tab key, a right click anywhere (its own tests: double-click-controls.test.mjs), trying to zoom out beyond 100% -
// dismissed by the Tab key or a click in the middle 60% of the page; never by the pointer or a timer. The Down arrow is not a key of it. With the pen on a finger is the page's. The real functions of reader.js against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
function between(text, from, to) { const start = text.indexOf(from), end = text.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return text.slice(start, end + to.length); }

const IS_MANGA = "function isManga(){return readerLayout.startsWith('manga');}";
const IS_SINGLE = between(reader, 'function isSingleLayout(){', "readerLayout==='reading-mode';}");
const TURNS = between(reader, 'function turnDirection(direction){', "if(clicks>1||!inClickMiddle(position)||pointerType!=='touch')return;hideControls();}");
const INTERFACE = between(reader, 'function controlsAreShown(){', "?'taken':'toggle';}");
const SET_ZOOM = between(reader, 'const ZOOM_STOP_PAUSE_MS=', '\n}');

// A page with a reader element (its class list), a viewer 1000 wide, and the given layout.
function page(layout, { continuous = false } = {}) {
  const classes = new Set(['reader-controls-hidden']), turns = [], renders = [];
  let focused = null, clock = 1000000;
  const focusCalls = [], selectors = [];
  const element = id => id === 'reader' ? { classList: { contains: name => classes.has(name), add: name => classes.add(name), remove: name => classes.delete(name), toggle: (name, on) => on ? classes.add(name) : classes.delete(name) }, contains: node => !!node && node.insideReader === true, querySelector: selector => { selectors.push(selector); return { focus: () => focusCalls.push(selector) }; } }
    : id === 'viewer' ? { getBoundingClientRect: () => ({ left: 0, width: 1000 }), children: [], classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, dataset: {}, contains: node => !!node && node.insideViewer === true } : {};
  const document = { get activeElement() { return focused; } };
  const factory = new Function('$', 'navigatePage', 'document', 'updateZoomUi', 'requestAnimationFrame', 'updateViewerPanMode', 'currentBook', 'renderComicSpread', 'showPdfPage', 'isVisualFormat', 'applyEpubZoom', 'Date', 'setTimeout', 'clearTimeout', 'pageCentre', `let readerLayout=${JSON.stringify(layout)},pdfContinuous=${continuous ? '{relayout(){},preview(){}}' : 'null'},readerZoom=100,pdfPage=1,readerScrubCurrent=1,comicPanelIndex=0,pdfPanelIndex=0;
function isAnimation(){return readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';}
function isReflowableText(){return typeof textBook!=='undefined'&&textBook;}
${IS_MANGA}
${IS_SINGLE}
${TURNS}
${INTERFACE}
${SET_ZOOM}
return {controlsAreShown,showControls,hideControls,toggleControls,tabAction,navigateFromClick,setScrub:value=>{readerScrubCurrent=value;},setZoom,zoom:()=>readerZoom,setLayout:value=>{readerLayout=value;}};`);
  const api = factory(element, direction => turns.push(direction), document, () => {}, () => {}, () => {}, { format: 'PDF' }, () => {}, () => {}, () => false, () => {}, { now: () => clock }, () => 0, () => {}, () => null);
  return { ...api, turns, classes, focusCalls, selectors, focus: value => { focused = value; }, tick: ms => { clock += ms; } };
}

test('the interface starts hidden, shows, hides and toggles; nothing but these does it (no timer, no pointer)', () => {
  const p = page('single-height');
  assert.equal(p.controlsAreShown(), false);
  p.showControls(); assert.equal(p.controlsAreShown(), true);
  p.hideControls(); assert.equal(p.controlsAreShown(), false);
  p.toggleControls(); assert.equal(p.controlsAreShown(), true); p.toggleControls(); assert.equal(p.controlsAreShown(), false);
  // hiding it lets go of a field that was in it, so keys are not typed into something nobody can see
  const blurred = []; p.showControls(); p.focus({ closest: selector => selector.includes('reader-bar') ? {} : null, blur: () => blurred.push('blurred') });
  p.hideControls(); assert.deepEqual(blurred, ['blurred']);
  p.showControls(); p.focus({ closest: () => null, blur: () => blurred.push('outside') }); p.hideControls(); assert.deepEqual(blurred, ['blurred'], 'a field outside the bars is left alone');
  p.showControls(); p.focus({ closest: selector => selector.split(',').includes('.ink-bar') ? {} : null, blur: () => blurred.push('ink') }); p.hideControls(); assert.deepEqual(blurred, ['blurred', 'ink'], 'a button of the pen bar is let go of too (it is hidden with the rest)');
});

test('the old ways of showing it are gone: no pointer at the edge, no touch at the edge, no timer; and no key but Tab', () => {
  for (const gone of ['pointerAtReaderEdge', 'handleReaderPointerMove', 'handleReaderTouch', 'controlsTimer', 'lastReaderPointer', 'searchInputActive', "addEventListener('pointerleave'", 'isInterfaceKey', 'focusInterface', 'isTabKey', 'showControlsFromDoubleClick', 'isTwoPageLayout']) assert.ok(!reader.includes(gone), gone + ' is still in reader.js');
  assert.ok(!/reader-controls-hidden'\),\d/.test(reader) && !/setTimeout\(\(\)=>\$\('reader'\)\.classList\.add\('reader-controls-hidden'\)/.test(reader), 'nothing hides it after a delay');
  assert.match(reader, /\$\('reader'\)\.classList\.add\('reader-controls-hidden'\);\s*\n?\s*if\(generation!==readerGeneration\)return;/, 'a book still opens with it hidden');
});

test('the Down arrow is no key of the interface: onKeys only knows it as a key that scrolls a document that scrolls on and on, anything else is left to scroll the page', () => {
  const keys = between(reader, 'function onKeys(event){', "navigatePage(pageTurnForKey(event.key));}}");
  assert.equal(keys.split("'ArrowDown'").length - 1, 1, 'one mention: in the scrolling keys');
  assert.ok(keys.indexOf("'ArrowDown'") > keys.indexOf('if(pdfContinuous&&'), 'inside the scrolling-document block');
  assert.match(keys, /step=event\.key==='ArrowDown'\?80:event\.key==='ArrowUp'\?-80:event\.key==='PageDown'\?screen:event\.key==='PageUp'\?-screen/, 'Down and Up arrow, Page Up/Down, Space scroll a scrolling document, as they always did');
  assert.match(keys, /if\(pdfContinuous&&!event\.ctrlKey&&!event\.metaKey&&!event\.altKey&&!event\.target\?\.closest\?\.\('input,select,textarea,\[contenteditable="true"\]'\)\)\{const viewer=\$\('viewer'\)/, 'a scrolling document scrolls with the arrows, Page keys, Home and End even while a button has the focus');
  assert.match(keys, /event\.key===' '\?\(event\.target\?\.closest\?\.\('button'\)\?null:event\.shiftKey\?-screen:screen\):null/, 'but Space is left to a focused button');
});

test('the Tab key shows the interface and hides it again, and moves no focus, whatever button, slider or select of the bars has the focus; the search box swallows it without toggling; with Ctrl, Meta or Alt it is left alone; a text box outside the bars keeps its Tab', () => {
  const p = page('single-height');
  const event = (props = {}) => ({ key: 'Tab', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: null, ...props });
  // a target: the field it is (if any, with the kind of input) and whether that field sits in the bars
  const target = ({ field = null, bar = false } = {}) => ({ closest: selector => selector === 'input,select,textarea,[contenteditable="true"]' && field ? { closest: sel => sel === '.reader-bar,.reader-footer,.ink-bar' && bar ? {} : null, matches: sel => field === 'text' ? sel.startsWith('textarea') : false } : null });
  assert.equal(p.tabAction(event()), 'toggle', 'no target (a key at the window)');
  assert.equal(p.tabAction(event({ shiftKey: true })), 'toggle', 'Shift+Tab too');
  assert.equal(p.tabAction(event({ target: target() })), 'toggle', 'a button, the page, a list: no field');
  assert.equal(p.tabAction(event({ target: target({ field: 'text', bar: true }) })), 'taken', 'in the search box: swallowed, no toggle (hiding the bars would take the box away mid-search)');
  assert.equal(p.tabAction(event({ target: target({ field: 'range', bar: true }) })), 'toggle', 'a slider of the bars that has the focus does not stop Tab (hiding the bars lets go of it)');
  assert.equal(p.tabAction(event({ target: target({ field: 'select', bar: true }) })), 'toggle', 'nor a select');
  assert.equal(p.tabAction(event({ target: target({ field: 'text', bar: false }) })), null, 'a text box that is not part of the bars (a note, say) keeps the ordinary Tab');
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) assert.equal(p.tabAction(event({ [modifier]: true })), null, modifier);
  for (const key of ['ArrowDown', 'Enter', 'Escape', 'ArrowRight', ' ']) assert.equal(p.tabAction(event({ key })), null, key);
  for (const layout of ['spread', 'manga-single', 'reading-mode', 'continuous']) assert.equal(page(layout, { continuous: layout === 'continuous' }).tabAction(event()), 'toggle', layout + ': in every layout, a scrolling document included');
  // the real selector decides what is text entry: a range, a checkbox, a radio button and a button are not
  const source = reader.slice(reader.indexOf('function tabAction(event){'), reader.indexOf('\n', reader.indexOf('function tabAction(event){')));
  for (const kind of ['range', 'checkbox', 'radio', 'button']) assert.ok(source.includes(':not([type=' + kind + '])'), kind + ' is not text entry');
});

test('the key handler: Tab toggles the interface once per press (not on auto-repeat) and always swallows the key so no focus moves; before the scrolling keys and after the save question that traps its own Tab', () => {
  assert.match(reader, /const tab=tabAction\(event\);if\(tab\)\{event\.preventDefault\(\);if\(tab==='toggle'&&!event\.repeat\)toggleControls\(\);return;\}/);
  assert.ok(!/tabAction\(event\);if\(tab\)\{[^}]*focus/.test(reader), 'Tab never moves the focus');
  const scrolling = reader.indexOf("const viewer=$('viewer'),screen=viewer.clientHeight*.9");
  assert.ok(reader.indexOf('const tab=tabAction(event)') < scrolling, 'before the scrolling keys');
  assert.match(reader, /function onKeys\(event\)\{if\(!\$\('reader-backdrop'\)\.classList\.contains\('open'\)\)return;if\(\$\('controls-backdrop'\)\.classList\.contains\('open'\)\|\|printDialogOpen\(\)\)return;/, 'the Controls dialog has the keyboard while it is open');
  assert.ok(reader.indexOf("else if(event.key==='Tab'){const buttons=[...document.querySelectorAll('#ink-dialog button')]") < reader.indexOf('const tab=tabAction(event)'), 'the save question keeps its own Tab (it traps focus in its buttons) because it is handled first');
});

// ---- the pen takes the mouse and the stylus, a finger is left to the page
const PEN_INPUT = between(reader, 'function penHasInput(event){', "event.pointerType!=='touch';}");
function penPage(active) { return new Function('pdfInk', `${PEN_INPUT}\nreturn penHasInput;`)({ isActive: () => active }); }

test('with the pen on, the page leaves the mouse and a stylus to the pen and takes a finger as it always does; with the pen off everything is the page\'s', () => {
  const on = penPage(true), off = penPage(false);
  assert.equal(on({ pointerType: 'mouse' }), true, 'the mouse draws'); assert.equal(on({ pointerType: 'pen' }), true, 'a stylus draws');
  assert.equal(on({ pointerType: 'touch' }), false, 'a finger does not');
  for (const type of ['mouse', 'pen', 'touch']) assert.equal(off({ pointerType: type }), false, 'pen off: ' + type);
});

const CLICK = between(reader, 'function handlePageClick(event){', 'navigateFromClick(event.clientX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}');
function clickWith({ active, lastType, event }) { const turned = []; const run = new Function('penHasInput', 'lastPointerType', 'isInteractive', 'lastSwipeAt', 'navigateFromClick', 'Date', 'fullscreenByDoubleClick', 'pdfAnnotationClick', 'touchSelectCancelAt', `${CLICK}\nreturn handlePageClick;`)(penPage(active), lastType, () => false, 0, x => turned.push(x), { now: () => 100000 }, () => false, () => false, 0); run(event); return turned; }   // (touchSelectCancelAt = 0: no finger's selection was let go just before the click, 1.9.62)

test('a page click with the pen on: the mouse and a stylus are the pen\'s, a finger\'s is the page\'s - also when the click has no pointer type of its own (a browser whose click is a plain mouse event)', () => {
  const click = pointerType => ({ pointerType, clientX: 500, target: {} });
  assert.deepEqual(clickWith({ active: true, lastType: 'touch', event: click('touch') }), [500], 'a finger, as the click says');
  assert.deepEqual(clickWith({ active: true, lastType: 'touch', event: click(undefined) }), [500], 'a finger, as the press before it says');
  assert.deepEqual(clickWith({ active: true, lastType: 'touch', event: click('') }), [500], 'an empty type is no type');
  assert.deepEqual(clickWith({ active: true, lastType: 'mouse', event: click(undefined) }), [], 'the mouse draws');
  assert.deepEqual(clickWith({ active: true, lastType: 'pen', event: click(undefined) }), [], 'a stylus draws');
  assert.deepEqual(clickWith({ active: true, lastType: 'mouse', event: click('mouse') }), [], 'a mouse click');
  assert.deepEqual(clickWith({ active: false, lastType: 'mouse', event: click('mouse') }), [500], 'pen off: everything is the page\'s');
});

test('the page handlers use it: pointer down / move / up, the click and the double click let a finger through while the pen is on', () => {
  for (const name of ['handlePagePointerDown', 'handlePagePointerMove', 'handlePagePointerUp']) assert.ok(reader.includes('function ' + name + '(event){\n  if(penHasInput(event))return;'), name);
  assert.ok(reader.includes('function handlePageClick(event){if(penHasInput({pointerType:event.pointerType||lastPointerType}))return;'), 'the click: one with no pointer type of its own (a browser whose click is a plain mouse event) counts as the press before it');
  assert.ok(reader.includes('function handlePageDoubleClick(event){if(penHasInput({pointerType:lastPointerType})||isInteractive(event.target))return;'), 'a double click has no pointer type of its own: the one of the press before it');
  assert.ok(reader.includes("$('viewer').addEventListener('pointerdown',event=>{lastPointerType=event.pointerType;},true);"), 'noted for every press, before anything else sees it');
  assert.ok(!/if\(pdfInk\.isActive\(\)\)return;/.test(reader), 'no handler is left that ignores a finger because the pen is on');
});

test('keys reach the reader from the book frames (EPUB, MOBI, AZW3, FB2) and while a book is still loading; a click on a MOBI page works like one on an EPUB page', () => {
  assert.ok(reader.includes("$('viewer').appendChild(loading);window.addEventListener('keydown',onKeys);"), 'Esc and Tab work while "Loading your book" is showing');
  assert.ok(reader.includes("doc.addEventListener('dblclick',event=>handleEpubPageDoubleClick(event,frame));doc.addEventListener('contextmenu',handleReaderContextMenu);doc.addEventListener('keydown',onKeys);"), 'an EPUB page frame hands its keys to the reader');
  assert.ok(reader.includes("doc.addEventListener('keydown',onKeys);const frame=doc.defaultView?.frameElement;if(frame){doc.addEventListener('click',event=>{if(doc.getSelection?.()?.toString())return;const at=Date.now();setTimeout(()=>{if(annotationClickAt>=at-50)return;handleEpubPageClick(event,frame);},0);});doc.addEventListener('dblclick',event=>handleEpubPageDoubleClick(event,frame));doc.addEventListener('contextmenu',handleReaderContextMenu);}"), 'so does a foliate page, whose clicks work like the EPUB ones (not after selecting text, and not a click on an annotation, which opens it)');
  assert.ok(reader.includes("window.removeEventListener('keydown',onKeys);"), 'closing the book lets go of the keys');
});

test('a double click no longer shows the interface, in the middle of two pages or anywhere else: it goes fullscreen (double-click-controls.test.mjs)', () => {
  assert.ok(!reader.includes('showControlsFromDoubleClick') && !reader.includes('isTwoPageLayout'), 'the code that showed it is gone');
  assert.match(reader, /function handlePageDoubleClick\(event\)\{.*?doubleClickFullscreen\(event\.clientX\);\}/);
  assert.match(reader, /function handleEpubPageDoubleClick\(event,frame\)\{.*?doubleClickFullscreen\(epubScreenX\(event,frame\)\);\}/);
});

test('a click: the 20% at each side turn the page and leave the interface alone; the middle hides it for a finger\'s tap, and leaves it alone for a mouse click or a pen\'s tap', () => {
  const p = page('single-height');
  for (const [x, turn, shownAfter] of [[10, -1, true], [200, -1, true], [201, 0, false], [500, 0, false], [799, 0, false], [800, 1, true], [990, 1, true]]) {
    p.showControls(); p.turns.length = 0; p.navigateFromClick(x, 1, 'touch');
    assert.deepEqual([p.turns[0] || 0, p.controlsAreShown()], [turn, shownAfter], 'tap at ' + x / 10 + '%');
  }
  for (const pointer of ['mouse', 'pen']) for (const [x, turn] of [[10, -1], [500, 0], [990, 1]]) {
    p.showControls(); p.turns.length = 0; p.navigateFromClick(x, 1, pointer);
    assert.deepEqual([p.turns[0] || 0, p.controlsAreShown()], [turn, true], pointer + ' at ' + x / 10 + '%: the edges turn, the middle leaves the interface as it is');
  }
  p.showControls(); p.navigateFromClick(500); assert.equal(p.controlsAreShown(), true, 'a click of no known kind is a mouse click');
  p.hideControls(); p.navigateFromClick(500, 1, 'touch'); assert.equal(p.controlsAreShown(), false, 'hiding what is hidden is nothing');
});

test('in a Manga layout the sides turn the other way and the middle still hides it', () => {
  const p = page('manga-single');
  p.showControls(); p.navigateFromClick(50); assert.deepEqual([p.turns.at(-1), p.controlsAreShown()], [1, true], 'the left edge goes on');
  p.navigateFromClick(950); assert.deepEqual([p.turns.at(-1), p.controlsAreShown()], [-1, true], 'the right edge goes back');
  p.navigateFromClick(500, 1, 'touch'); assert.equal(p.controlsAreShown(), false);
});

test('a scrolling document has no page edges: its sides do nothing and its middle hides it', () => {
  const p = page('continuous', { continuous: true });
  p.showControls(); p.navigateFromClick(50); p.navigateFromClick(950);
  assert.deepEqual([p.turns.length, p.controlsAreShown()], [0, true]);
  p.navigateFromClick(500, 1, 'touch'); assert.equal(p.controlsAreShown(), false);
});

test('the page never zooms out beyond 100%: trying at 100% shows the interface instead, any way it is tried', () => {
  const p = page('single-height');
  assert.equal(p.zoom(), 100);
  for (const attempt of [90, 80, 50, 10, 0, -30, 94]) { p.hideControls(); p.setZoom(attempt, true); assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, true], 'asked for ' + attempt); }
  for (const fine of [100, 95, 96, 99.9]) { p.hideControls(); p.setZoom(fine, true); assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, false], 'asked for ' + fine + ': still 100%, no interface'); }
  p.setZoom(130, true); assert.equal(p.zoom(), 130); assert.equal(p.controlsAreShown(), false, 'zooming in shows nothing');
  p.setZoom(999, true); assert.equal(p.zoom(), 300, 'still at most 300%'); assert.equal(p.controlsAreShown(), false);
});

test('zooming out from a zoomed-in page only stops at 100%; zooming out again then shows the interface', () => {
  const p = page('single-height');
  // stepping down with the wheel or the minus button: 130, 120, 110, 100
  p.setZoom(130, true);
  for (const step of [120, 110, 100]) { p.tick(20); p.setZoom(step, true); assert.deepEqual([p.zoom(), p.controlsAreShown()], [step, false]); }
  // the rest of the same movement (the next notches, 20 ms apart) goes nowhere
  for (let i = 0; i < 6; i++) { p.tick(20); p.setZoom(90, true); assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, false], 'notch ' + (i + 1) + ' of the same spin is absorbed'); }
  // a pause, then one more: the interface
  p.tick(401); p.setZoom(90, true); assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, true], 'zooming out after the stop brings the interface up');
  // the stop is over: at 100% the interface comes up every time
  p.hideControls(); p.tick(10); p.setZoom(90, true); assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, true]);
});

test('the stop is held for as long as the movement goes on, and a pause of 400 ms ends it', () => {
  const p = page('single-height');
  p.setZoom(110, true); p.tick(5); p.setZoom(100, true);
  for (let i = 0; i < 5; i++) { p.tick(399); p.setZoom(90, true); assert.equal(p.controlsAreShown(), false, 'still the same movement, ' + (i + 1)); }
  p.tick(400); p.setZoom(90, true); assert.equal(p.controlsAreShown(), true, 'a pause of 400 ms ends it');
  const q = page('single-height');
  q.setZoom(110, true); q.tick(2000); q.setZoom(100, true); q.tick(2000); q.setZoom(90, true);
  assert.equal(q.controlsAreShown(), true, 'reached 100% a while ago: the next zoom-out is a new one');
});

test('a jump from a zoomed-in page past 100% (a big pinch, the slider) stops at 100% too', () => {
  const p = page('single-height');
  p.setZoom(200, true); p.tick(3000); p.setZoom(60, true);
  assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, false], 'arriving from above, however long it took, only stops');
  p.tick(401); p.setZoom(60, true);
  assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, true]);
});

test('a pinch: from a zoomed-in page it stops at 100% for as long as the fingers stay down; a new pinch at 100% shows the interface', () => {
  const p = page('single-height');
  p.setZoom(150, true);
  // fingers down at 150%, pinching in: the previews go 140, 120, 100, 80, 60, 40 - with pauses between the moves
  for (const wanted of [140, 120, 100, 80, 60, 40]) { p.tick(1500); p.setZoom(wanted, false, 150); assert.equal(p.controlsAreShown(), false, 'preview ' + wanted); }
  assert.equal(p.zoom(), 100);
  p.setZoom(p.zoom(), true); // the fingers go up
  assert.equal(p.controlsAreShown(), false);
  // fresh fingers at 100%, pinching in: the interface, even right after the stop
  p.tick(10); p.setZoom(80, false, 100);
  assert.deepEqual([p.zoom(), p.controlsAreShown()], [100, true]);
});

test('the pinch handler tells setZoom where the fingers started, and a book that opens or closes starts with no stop pending', () => {
  assert.ok(reader.includes('setZoom(pinchStart.zoom*distance/pinchStart.distance,false,Math.max(pinchStart.zoom,pinchStart.peak||0),false,pinchStart.focus);pinchStart.peak=Math.max(pinchStart.peak||0,readerZoom);'));
  assert.match(reader, /readerZoom=100;zoomStoppedAt=0;zoomHandoff=null;panStart=null;/, 'closing a book clears it');
  assert.match(reader, /readerZoom=100;zoomStoppedAt=0;(?:syncPenButton\(\);)?const prefs=textPreferences\(\);/, 'and so does opening one');
});

test('the slider starts at 100% and the pointer clicks are wired: the page click, the double click on the page and inside the frames of an EPUB', () => {
  assert.match(html, /<input id="reader-zoom-range" type="range" min="100" max="300" step="10" value="100"/);
  assert.match(reader, /\$\('viewer'\)\.addEventListener\('click',event=>handlePageClick\(event\)\);/);
  assert.match(reader, /\$\('viewer'\)\.addEventListener\('dblclick',event=>handlePageDoubleClick\(event\)\);/);
  assert.match(reader, /doc\.addEventListener\('dblclick',event=>handleEpubPageDoubleClick\(event,frame\)\)/);
  assert.match(reader, /function handlePageDoubleClick\(event\)\{if\(penHasInput\(\{pointerType:lastPointerType\}\)\|\|isInteractive\(event\.target\)\)return;if\(isPdfAnnotatable\(\)\)\{try\{window\.getSelection\(\)\?\.removeAllRanges\(\);\}catch\{\}\}doubleClickFullscreen\(event\.clientX\);\}/, 'a drawing pen (mouse or stylus) and a button in the page are left alone; a finger is not');
  assert.match(reader, /function handlePageClick\(event\)\{if\(penHasInput\(\{pointerType:event\.pointerType\|\|lastPointerType\}\)\)return;if\(isInteractive\(event\.target\)\|\|Date\.now\(\)-lastSwipeAt<450\)return;if\(pdfAnnotationClick\(event\)\)return;if\(Date\.now\(\)-touchSelectCancelAt<450\)return;navigateFromClick\(event\.clientX,fullscreenByDoubleClick\(\)\?event\.detail:1,event\.pointerType\|\|lastPointerType\);\}/, 'with the pen on, a mouse click draws instead (a finger\'s tap is the page\'s); after a drag it is not a click, nor is the tap that let a finger\'s selection go (1.9.62)');
});
