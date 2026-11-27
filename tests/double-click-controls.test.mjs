// Run with: node --test
// The controls of the reader (1.8.12, 1.8.23): a double click in the middle 60% of the page goes fullscreen - across two monitors when two are attached, on this one when not, and out of it again; at the 20% at each edge every click turns a page and a double click goes nowhere;
// a right click anywhere shows the reading interface; the left click that hides it is as it was. The real functions of reader.js (cut out of the source text) against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
const between = (text, from, to) => { const start = text.indexOf(from), end = text.indexOf(to, start); assert.ok(start >= 0 && end > start, 'reader.js no longer contains: ' + from); return text.slice(start, end + to.length); };
const FULLSCREEN = between(reader, 'function currentFullscreenMode(){', "function toggleFullscreen(enabled){return setReaderFullscreen(enabled===undefined?'toggle':enabled?'single':'off');}");
const CLICKS = between(reader, 'const CLICK_EDGE_SHARE=.20;', "if(clicks>1||!inClickMiddle(position)||pointerType!=='touch')return;hideControls();}");
const DOUBLE = between(reader, 'function fullscreenByDoubleClick(){', "try{frame?.contentDocument?.getSelection?.()?.removeAllRanges();}catch{}doubleClickFullscreen(epubScreenX(event,frame));}");
const SCREEN_X = between(reader, 'function epubScreenX(event,frame){', 'catch{return event.clientX;}}');
const INTERACTIVE = between(reader, 'function isInteractive(target){', '}');
assert.ok(reader.includes(INTERACTIVE));

// ---- the fullscreen requests: the real queue and modes against a stand-in window.leaf
function windowPage({ leaf, open = true } = {}) {
  const made = new Map(), toasts = [];
  const element = id => { if (!made.has(id)) { const classes = new Set(), item = { id, title: '', textContent: '', attrs: {}, setAttribute(name, value) { item.attrs[name] = value; }, classList: { toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name) } }; made.set(id, item); } return made.get(id); };
  element('reader-backdrop').classList.contains = name => name === 'open' && open;
  const factory = new Function('$', 'toast', 'window', `let readerFullscreen=false,readerFullscreenSpan=false,fullscreenQueue=Promise.resolve(),fullscreenWanted='off',fullscreenPending=0,bookOpening=false;
${FULLSCREEN}
return {setReaderFullscreen,get:()=>({readerFullscreen,readerFullscreenSpan,fullscreenWanted,mode:currentFullscreenMode()})};`);
  return { ...factory(element, message => toasts.push(message), { leaf }), toasts };
}
const monitors = count => { const calls = []; return { calls, setFullscreen: async mode => { calls.push(mode); if (mode === 'span' && count < 2) return { ok: false, mode: 'off', reason: 'one-display', message: 'Fewer than 2 monitors detected. Connect a second monitor.' }; return { ok: true, mode }; } }; };

test('with two monitors attached, the request of a double click puts the window across both; a second request leaves fullscreen', async () => {
  const leaf = monitors(2), p = windowPage({ leaf });
  await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls, ['span']); assert.deepEqual([p.get().mode, p.get().fullscreenWanted], ['span', 'span']);
  await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls, ['span', 'off']); assert.equal(p.get().mode, 'off');
  await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls.slice(2), ['span'], 'and the next one goes across again');
  assert.deepEqual(p.toasts, []);
});
test('with one monitor the same request makes the window fullscreen on it, and says nothing about the second monitor', async () => {
  const leaf = monitors(1), p = windowPage({ leaf });
  await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls, ['span', 'single'], 'the span is tried, then this monitor'); assert.deepEqual([p.get().readerFullscreen, p.get().readerFullscreenSpan, p.get().mode], [true, false, 'single']); assert.deepEqual(p.toasts, [], 'no message');
  await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls.slice(2), ['off']); assert.equal(p.get().mode, 'off');
});
test('from one-monitor fullscreen, or from a span, a double click leaves fullscreen (it does not start another)', async () => {
  const leaf = monitors(2), p = windowPage({ leaf });
  await p.setReaderFullscreen('toggle-single'); await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls, ['single', 'off']);
  await p.setReaderFullscreen('toggle-span'); await p.setReaderFullscreen('auto', true); assert.deepEqual(leaf.calls.slice(2), ['span', 'off']);
});
test('two quick double clicks are two changes in order: in, then out (nothing is left half done when the span was refused)', async () => {
  const leaf = monitors(1), p = windowPage({ leaf });
  p.setReaderFullscreen('auto', true); await p.setReaderFullscreen('auto', true);
  assert.deepEqual(leaf.calls, ['span', 'single', 'off']); assert.equal(p.get().mode, 'off');
});
test('the buttons and F11 still mean what they did: "auto" is only the double click\'s request', async () => {
  const leaf = monitors(2), p = windowPage({ leaf });
  await p.setReaderFullscreen('toggle-single'); await p.setReaderFullscreen('toggle-single'); await p.setReaderFullscreen('toggle-span'); await p.setReaderFullscreen('toggle-span');
  assert.deepEqual(leaf.calls, ['single', 'off', 'span', 'off']);
  const refusing = monitors(1), q = windowPage({ leaf: refusing }); await q.setReaderFullscreen('toggle-span');
  assert.deepEqual(q.toasts, ['Fewer than 2 monitors detected. Connect a second monitor.'], 'the "2" button still tells the person');
});

// ---- the clicks: the real handlers of the page with stand-ins
function readerPage({ leaf = true, pen = false } = {}) {
  const log = { requests: [], hidden: 0, shown: 0, turns: [] };
  const dollar = () => ({ getBoundingClientRect: () => ({ left: 0, width: 1000 }) });
  const factory = new Function('$', 'navigatePage', 'pageTurnForClick', 'hideControls', 'showControls', 'toggleControls', 'setReaderFullscreen', 'penHasInput', 'pdfInk', 'window', `let pdfContinuous=null,lastPointerType='mouse',touchLastAt=0;const isPdfAnnotatable=()=>false,touchSelect={phase:()=>'idle'};
${INTERACTIVE}
${CLICKS}
${SCREEN_X}
${DOUBLE}
return {navigateFromClick,handlePageDoubleClick,handleEpubPageDoubleClick,doubleClickFullscreen,handleReaderContextMenu,inClickMiddle,clickPosition};`);
  let shown = false;
  const api = factory(dollar, direction => log.turns.push(direction), position => position <= 0.2 ? -1 : position >= 0.8 ? 1 : 0, () => { log.hidden++; shown = false; }, () => { log.shown++; shown = true; }, () => { if (shown) { log.hidden++; shown = false; } else { log.shown++; shown = true; } }, (request, quiet) => { log.requests.push([request, quiet]); }, () => pen, { isActive: () => pen }, leaf ? { leaf: { setFullscreen() {} } } : {});
  return { ...api, log, shown: value => { shown = value; } };
}
const target = interactive => ({ closest: selector => interactive && selector.includes('button') ? {} : null });
const dbl = (p, x) => p.handlePageDoubleClick({ target: target(false), clientX: x });
// A frame of an EPUB page: as wide as the viewer, its left edge at the viewer's, so a click's place in the frame is its place across the reader.
const frameAt = (left = 0, width = 1000) => ({ getBoundingClientRect: () => ({ left, width }), contentDocument: { documentElement: { clientWidth: width }, getSelection: () => ({ removeAllRanges() {} }) } });

test('a double click in the middle 60% of the page asks for fullscreen: across two monitors when two are attached, or on this one (the request is "auto"), without a message', () => {
  for (const x of [201, 300, 500, 700, 799]) { const p = readerPage(); dbl(p, x); assert.deepEqual(p.log.requests, [['auto', true]], 'at ' + x / 10 + '%'); assert.equal(p.log.shown, 0, 'it does not show the interface'); }
});
test('a double click in the 20% at the left or right edge does not go fullscreen (or leave it): the edges are for turning pages', () => {
  for (const x of [0, 5, 100, 200, 800, 900, 995, 1000]) { const p = readerPage(); dbl(p, x); assert.deepEqual(p.log.requests, [], 'at ' + x / 10 + '%'); }
  assert.ok(reader.includes("function doubleClickFullscreen(clientX){if(!fullscreenByDoubleClick()||!inClickMiddle(clickPosition(clientX)))return;setReaderFullscreen('auto',true);}"));
  assert.ok(reader.includes('const CLICK_EDGE_SHARE=.20;') && reader.includes('function inClickMiddle(position){return position>CLICK_EDGE_SHARE&&position<1-CLICK_EDGE_SHARE;}'), 'the same 20% as the page-turning clicks');
});
test('at the edges every click turns a page, quick ones too: two quick clicks at an edge are two page turns, and the double click they make turns nothing back', () => {
  for (const [x, turn] of [[50, -1], [200, -1], [800, 1], [950, 1]]) {
    const p = readerPage(); p.navigateFromClick(x, 1); p.navigateFromClick(x, 2); dbl(p, x); p.navigateFromClick(x, 3);
    assert.deepEqual(p.log.turns, [turn, turn, turn], 'at ' + x / 10 + '%'); assert.deepEqual(p.log.requests, []); assert.equal(p.log.hidden, 0);
  }
  assert.ok(!reader.includes('undoClickTurn') && !reader.includes('lastClickTurn'), 'nothing is turned back any more');
});
test('the double click is the desktop program\'s: in a browser, which has no window to change, nothing happens and the clicks keep counting one by one', () => {
  const p = readerPage({ leaf: false }); dbl(p, 500); assert.deepEqual(p.log.requests, []);
  assert.ok(reader.includes('function fullscreenByDoubleClick(){return Boolean(window.leaf?.setFullscreen);}'));
  assert.ok(reader.includes('navigateFromClick(event.clientX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}') && reader.includes('navigateFromClick(screenX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}'), 'a browser passes 1 as the count of every click');
});
test('a double click on a button or a link of the page, or with the pen drawing, is not a double click on the page', () => {
  const p = readerPage(); p.handlePageDoubleClick({ target: target(true), clientX: 500 }); assert.deepEqual(p.log.requests, []);
  const pen = readerPage({ pen: true }); dbl(pen, 500); assert.deepEqual(pen.log.requests, [], 'the pen has the press');
  const epub = readerPage(); epub.handleEpubPageDoubleClick({ target: target(false), clientX: 500 }, frameAt()); assert.deepEqual(epub.log.requests, [['auto', true]], 'a double click in the frame of an EPUB page is the same');
  const epubPen = readerPage({ pen: true }); epubPen.handleEpubPageDoubleClick({ target: target(false), clientX: 500 }, frameAt()); assert.deepEqual(epubPen.log.requests, []);
});
test('in the frame of an EPUB page the edges are the reader\'s, not the frame\'s: a double click at the frame\'s edge is in the reader\'s edge when the frame fills the reader, and in the middle when the frame is the middle', () => {
  const wide = readerPage(); wide.handleEpubPageDoubleClick({ target: target(false), clientX: 100 }, frameAt(0, 1000)); assert.deepEqual(wide.log.requests, [], 'at 10% of a frame as wide as the reader');
  const narrow = readerPage(); narrow.handleEpubPageDoubleClick({ target: target(false), clientX: 50 }, frameAt(300, 400)); assert.deepEqual(narrow.log.requests, [['auto', true]], 'at the left edge of a frame that sits in the middle of the reader');
  const unreachable = readerPage(); unreachable.handleEpubPageDoubleClick({ target: target(false), clientX: 500 }, { get getBoundingClientRect() { throw new Error('closed'); } }); assert.deepEqual(unreachable.log.requests, [['auto', true]], 'a frame that cannot be reached: the click\'s own place is taken');
});
test('the double click in a text book lets go of the word it selected and goes fullscreen (the old Highlight button, which made it select instead, is gone: selecting text brings up Copy and Annotate)', () => {
  const frame = () => { const calls = []; return { calls, getBoundingClientRect: () => ({ left: 0, width: 1000 }), contentDocument: { documentElement: { clientWidth: 1000 }, getSelection: () => ({ removeAllRanges: () => calls.push('cleared') }) } }; };
  assert.ok(!reader.includes('highlightModeOn') && !reader.includes("reader-highlight"), 'no Highlight mode');
  const plain = readerPage(), f2 = frame(); plain.handleEpubPageDoubleClick({ target: target(false), clientX: 500 }, f2); assert.deepEqual([plain.log.requests, f2.calls], [[['auto', true]], ['cleared']]);
  const broken = readerPage(); broken.handleEpubPageDoubleClick({ target: target(false), clientX: 500 }, { get contentDocument() { throw new Error('closed'); } }); assert.deepEqual(broken.log.requests, [['auto', true]], 'a frame that cannot be reached does not stop it');
  const none = readerPage(); none.handleEpubPageDoubleClick({ target: target(false), clientX: 500 }); assert.deepEqual(none.log.requests, [['auto', true]], 'no frame at all');
});
test('a finger\'s tap in the middle 60% hides the interface (the second tap of a pair hides nothing more); a mouse click or a pen\'s tap there does nothing; the 20% at each side turn the page for all three; a double click in the middle does not show it', () => {
  const p = readerPage(); p.navigateFromClick(500, 1, 'touch'); assert.equal(p.log.hidden, 1); p.navigateFromClick(500, 2, 'touch'); assert.equal(p.log.hidden, 1, 'the second tap of a pair does nothing');
  dbl(p, 500); assert.equal(p.log.shown, 0); assert.deepEqual(p.log.turns, [], 'nothing turned');
  for (const pointer of ['mouse', 'pen', undefined]) { const m = readerPage(); m.navigateFromClick(500, 1, pointer); assert.deepEqual([m.log.hidden, m.log.turns], [0, []], pointer + ': the middle does nothing'); m.navigateFromClick(100, 1, pointer); m.navigateFromClick(950, 1, pointer); assert.deepEqual(m.log.turns, [-1, 1], pointer + ': the edges turn'); }
  const q = readerPage(); q.navigateFromClick(100, 1, 'touch'); assert.deepEqual([q.log.turns, q.log.hidden], [[-1], 0]);
  assert.ok(reader.includes("navigateFromClick(event.clientX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}") && reader.includes("navigateFromClick(screenX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}"), 'every click says what made it: a finger, a pen or a mouse');
});
test('a right click anywhere in the reader shows the interface, and a right click while it is shown hides it; it is the reader\'s (the menu is not wanted); a text box keeps its own', () => {
  const p = readerPage(); let prevented = 0; p.handleReaderContextMenu({ target: target(false), preventDefault: () => prevented++ }); assert.deepEqual([p.log.shown, prevented], [1, 1]);
  p.shown(true); p.handleReaderContextMenu({ target: target(false), preventDefault: () => prevented++ }); assert.deepEqual([p.log.shown, p.log.hidden, prevented], [1, 1, 2], 'shown: the right click hides it');
  assert.ok(reader.includes("event.preventDefault();if(touchSelect.phase()!=='idle'||Date.now()-touchLastAt<1200)return;toggleControls();}"), 'the right click shows and hides (1.9.62: but not the right click that a finger held on the page makes)');
  const box = readerPage(); let kept = 0; box.handleReaderContextMenu({ target: { closest: selector => selector.includes('input') ? {} : null }, preventDefault: () => kept++ }); assert.deepEqual([box.log.shown, kept], [0, 0], 'the search box and the page number box');
  const nothing = readerPage(); nothing.handleReaderContextMenu({ preventDefault() { prevented++; } }); assert.equal(nothing.log.shown, 1, 'an event with no target is still a right click');
});
test('the right click is heard on the whole reader (the page and the bars) and in the frames of EPUB, MOBI, AZW3 and FB2 pages, from the moment the page is shown (not after the slow page count)', () => {
  assert.ok(reader.includes("$('viewer').addEventListener('dblclick',event=>handlePageDoubleClick(event));$('reader').addEventListener('contextmenu',handleReaderContextMenu);"));
  assert.equal(reader.split("doc.addEventListener('contextmenu',handleReaderContextMenu);").length - 1, 2, 'both places that bind the events of a page frame');
  assert.ok(reader.indexOf("rendition.on('rendered',()=>bindEpubPageEvents());bindEpubPageEvents();") < reader.indexOf('await epub.ready;'), 'the frame hears the clicks as soon as it is shown');
  assert.equal(reader.split("rendition.on('rendered',()=>bindEpubPageEvents());bindEpubPageEvents();").length - 1, 1, 'once');
  assert.ok(reader.includes("setReaderFullscreen('auto',true);"));
});
test('the old double click in the middle of two pages is gone, and so is the sentence about it in the comment above the interface', () => {
  assert.ok(!reader.includes('showControlsFromDoubleClick') && !reader.includes('isTwoPageLayout') && !/double\s+click in the middle 10%/.test(reader));
});
test('Help > Controls says so: the middle 60%, and the edges that turn a page for every click', () => {
  const { SECTIONS } = createRequire(import.meta.url)('../src/main/controls.cjs');
  const text = SECTIONS.find(section => /reading interface/i.test(section.heading)).items.find(item => item[0] === 'Double Click')[1];
  assert.match(text, /Double click in the middle of the page — the middle 60% of the window, not the 20% at the left or right edge — to go fullscreen/);
  assert.match(text, /A double click at the left or right edge does not go fullscreen: at the edges every click turns a page, quick ones too/);
});
