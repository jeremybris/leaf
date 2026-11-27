// Run with: node --test
// The app in a narrow or portrait window (a monitor turned to portrait is about 690 to 800 wide): the dialogs are above the sidebar and whole, the page is as wide as the window, the menus that open under a button or a cover stay inside the window
// and the row they are in. The stylesheet is read as text; keepMenuInside is cut out of src.js and run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), editorCss = read('../src/renderer/book-editor.css'), html = read('../src/renderer/index.html'), readme = read('../docs/DETAILS.md');
const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rulesOf = (sheet, selector) => [...sheet.matchAll(new RegExp('(?:^|[}\\n])' + escapeRegExp(selector) + '\\{([^}]*)\\}', 'g'))].map(match => match[1]);
const zOf = (sheet, selector) => { const values = rulesOf(sheet, selector).map(body => /z-index:\s*(-?\d+)/.exec(body)?.[1]).filter(Boolean).map(Number); return values.at(-1); };

test('the dialogs are above the sidebar (it was above them: in a window narrower than the dialog and the sidebar together, the left of a dialog was hidden under it)', () => {
  const sidebar = zOf(css, '.sidebar'), backdrop = zOf(css, '.backdrop'); assert.equal(sidebar, 6, 'the sidebar'); assert.ok(backdrop > sidebar, 'the backdrop of the dialogs is above it: ' + backdrop);
  assert.ok(zOf(css, '.reader-backdrop') < zOf(css, '.controls-backdrop') && zOf(css, '.reader-backdrop') < zOf(css, '.print-backdrop'), 'the dialogs over the reader are still above it'); assert.equal(backdrop, 7, 'the dialogs are just above the sidebar'); assert.equal(zOf(css, '.reader-backdrop'), backdrop + 1, 'and the reader just above them: a book that opens while a dialog is open (Windows hands Leaf a file, the last host book is resumed) covers the dialog, and the keys are the reader\'s, as the code of the dialogs expects');
  assert.ok(zOf(editorCss, '.book-editor-backdrop') >= backdrop, 'the book editor, which was above the sidebar already, is not below the other dialogs');
  assert.ok(zOf(css, '.toast') > backdrop && zOf(css, '.book-submenu') > backdrop && zOf(css, '.settings-help-tip') > backdrop, 'messages, submenus and the help of a setting are above the dialogs');
  assert.ok(zOf(css, '.cover-progress-panel') < backdrop && zOf(css, '.alphabet-scroll') < backdrop && zOf(css, '.filter-bar') < backdrop, 'the bars of the page are below them');
  for (const selector of ['.backdrop']) { const body = rulesOf(css, selector)[0]; for (const part of ['position:fixed', 'inset:0', 'align-items:center', 'justify-content:center', 'padding:20px']) assert.ok(body.includes(part), selector + ' ' + part); }
  for (const [selector, width] of [['.dialog', 610], ['.library-settings-dialog', 700], ['.sharing-dialog', 680], ['.controls-dialog', 680], ['.print-dialog', 800], ['.collection-dialog', 460], ['.all-collections-dialog', 460], ['.local-copy-dialog', 480], ['.login-dialog', 420]]) assert.ok(rulesOf(css, selector).some(body => body.includes('width:min(' + width + 'px,100%)')), selector + ' is at most ' + width + ' px and never wider than the window');
});

test('the page is as wide as the window, however narrow (it had a minimum width of 700 px: in a window of 560 to 699 the right of the page, the avatar and the buttons, was cut off)', () => {
  const body = rulesOf(css, 'body')[0]; assert.ok(body && !/min-width/.test(body), 'body has no minimum width'); assert.ok(!/body\{[^}]*min-width:\s*[1-9]/.test(css), 'and none that is more than nothing');
  assert.ok(css.includes('@media(max-width:720px){.topbar{flex-wrap:wrap;gap:10px}'), 'the top bar has the room it needs below 720 px: the buttons take a row of their own under the title');
  assert.ok(css.includes('.filter-bar{flex-wrap:wrap}.filter-note{flex:1 1 100%}}'), 'the bar of the filters wraps below 720 px, and its note (Counting the pages...) takes a row of its own instead of making the bar several lines tall');
  assert.ok(css.includes('@media(max-width:560px){.section-heading{flex-wrap:wrap;gap:8px 12px}.section-heading h2{flex:1 1 200px}}'), 'the heading of a collection and its buttons wrap below 560 px');
  assert.ok(css.includes('@media(max-width:480px){.top-actions input.cover-zoom-range{width:64px}.cover-zoom-icon{display:none}}') && !css.includes('@media(max-width:640px){.top-actions input.cover-zoom-range'), 'the squares of the cover size stay down to 480 px: the second row has room for them');
  assert.ok(rulesOf(css, '.settings-metadata-search').some(body => body.includes('flex:none')) && rulesOf(css, '.settings-metadata-tools').some(body => body.includes('margin-right:auto') && body.includes('flex-wrap:wrap')), 'Search for Metadata keeps the width of its words and the "?" beside it wraps with it (it was cut off in a narrow window; since 1.8.54 the button and the "?" are in one wrapper that takes the room on the left)');
});

test('an open menu is above the A-Z rail (the rail was painted over the right end of the order and books menus once they were moved to the edge of a narrow window, and took the clicks)', () => {
  const rail = zOf(css, '.alphabet-scroll'), bar = zOf(css, '.filter-bar'), open = /\.filter-bar:has\(\.filter-menu:not\(\[hidden\]\)\)\{z-index:(\d+)\}/.exec(css);
  assert.ok(rail > 0 && open, 'the rail has a place and the bar has a place while a menu is open'); assert.ok(Number(open[1]) > rail && Number(open[1]) > bar, 'above the rail: ' + open[1] + ' against ' + rail); assert.ok(Number(open[1]) < zOf(css, '.sidebar'), 'and below the sidebar, which has to stay above the page');
  for (const id of ['filter-menu', 'sort-menu', 'shelf-menu']) assert.ok(new RegExp('<div id="' + id + '" class="filter-menu"').test(html), id + ' is a filter-menu, which that rule is for');
});

// ---------------------------------------------------------------------------------------------------- the menus that open under a button or a cover
function menuHarness({ clientWidth = 1000 } = {}) {
  const start = src.indexOf('function keepMenuInside('), line = src.indexOf("const keptInsideMenus='"); assert.ok(start > 0 && line > 0, 'keepMenuInside is in src.js');
  const end = src.indexOf('\n}\n', start) + 3, code = src.slice(start, end);
  const keep = new Function('document', code + '\nreturn keepMenuInside;')({ documentElement: { clientWidth } });
  return (menu, { offsetLeft = 100, rect, row = null } = {}) => { const fake = { style: { left: menu.left ?? '', right: menu.right ?? '' }, offsetLeft, getBoundingClientRect: () => rect, closest: selector => (selector === '.shelf.home-row' ? row : null) }; keep(fake); return fake.style; };
}
test('a menu that would hang out of the window is moved sideways, just as far as it needs, and never past the left edge; one that fits is not touched, and what an earlier opening did is undone', () => {
  const place = menuHarness({ clientWidth: 1000 }), box = (left, right) => ({ left, right, top: 0, bottom: 100, width: right - left });
  assert.deepEqual(place({}, { rect: box(300, 485) }), { left: '', right: '' }, 'inside the window: nothing is set');
  assert.deepEqual(place({}, { rect: box(850, 1035), offsetLeft: 70 }), { left: String(70 - (1035 - 992)) + 'px', right: 'auto' }, 'hangs out of a window of 1000 (its edge is 8 px in: 992): moved left by 43');
  assert.deepEqual(place({}, { rect: box(850.3, 1035.3), offsetLeft: 70.4 }), { left: '27px', right: 'auto' }, 'a position that is not a whole number of pixels is rounded (70.4 - 43.3 is 27.099999999999994)');
  assert.deepEqual(place({}, { rect: box(2, 187), offsetLeft: 10 }), { left: '16px', right: 'auto' }, 'hangs out of the left: moved right up to 8 px from the edge');
  assert.deepEqual(place({ left: '999px', right: 'auto' }, { rect: box(300, 485) }), { left: '', right: '' }, 'what an earlier opening set is cleared when it is not needed now');
  assert.deepEqual(place({}, { rect: box(0, 1100), offsetLeft: 0 }), { left: '8px', right: 'auto' }, 'wider than the window: its left edge is the one that is kept');
  const row = { getBoundingClientRect: () => ({ left: 42, right: 900 }) };
  assert.deepEqual(place({}, { rect: box(760, 945), offsetLeft: 60, row }), { left: String(60 - (945 - 900)) + 'px', right: 'auto' }, 'in a row of Home (it cuts off what hangs out of it, here at 900): moved to the edge of the row');
  assert.deepEqual(place({}, { rect: box(20, 205), offsetLeft: 20, row }), { left: '42px', right: 'auto' }, 'and not out of the left of the row either');
  assert.deepEqual(place({}, { rect: box(300, 485), row }), { left: '', right: '' }, 'a menu inside its row stays');
  const narrow = menuHarness({ clientWidth: 646 }); assert.deepEqual(narrow({}, { rect: box(500, 685), offsetLeft: 40 }), { left: String(40 - (685 - 638)) + 'px', right: 'auto' }, 'a window of 646 (a portrait monitor)');
});
test('wired in the page: the filter, order and shelf menus and every ⋮ menu are kept inside whenever one is shown (a change of the hidden attribute), whatever opened it', () => {
  assert.ok(src.includes("const keptInsideMenus='#filter-menu,#sort-menu,#shelf-menu,.book-menu';")); for (const id of ['filter-menu', 'sort-menu', 'shelf-menu']) assert.ok(html.includes('id="' + id + '"'), id + ' is in the page');
  assert.ok(src.includes("new MutationObserver(records=>{for(const record of records){const menu=record.target;if(menu.nodeType===1&&!menu.hidden&&menu.matches(keptInsideMenus))keepMenuInside(menu);}}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden']});"), 'looks at the hidden attribute only, and only at those menus');
  assert.ok(src.includes("menu.style.left='';menu.style.right='';") && !/menu\.style\.(translate|transform)/.test(src), 'it moves a menu with left and right, not with a transform (a transform would make the menu the place that the fixed submenu is measured from)');
  assert.ok(src.indexOf('function keepMenuInside(') < src.indexOf('const coverZoomStorageKey='), 'before the size of the covers, which ends the script');
});
test('a menu that is open when the window is resized is moved again (it stayed where it was: half outside a window made narrower, or cut off by its row)', () => {
  const line = "window.addEventListener('resize',()=>{for(const menu of document.querySelectorAll(keptInsideMenus))if(!menu.hidden)keepMenuInside(menu);});"; assert.ok(src.includes(line), 'wired in the page');
  const body = line.slice(line.indexOf('()=>'), line.lastIndexOf(')'));
  const run = (menus) => { const kept = []; let asked = null; const listener = new Function('document', 'keptInsideMenus', 'keepMenuInside', 'return ' + body)({ querySelectorAll: selector => { asked = selector; return menus; } }, '#a,#b', menu => kept.push(menu)); listener(); return { kept, asked }; };
  const shown = { hidden: false }, hidden = { hidden: true }, other = { hidden: false };
  const result = run([shown, hidden, other]); assert.deepEqual(result.kept, [shown, other], 'every menu that is shown, not the ones that are hidden'); assert.equal(result.asked, '#a,#b', 'of the menus that are kept inside');
  assert.deepEqual(run([]).kept, [], 'none open: nothing to do');
});

test('the README says that narrow and portrait windows are looked after', () => {
  for (const text of ['**Narrow and portrait windows**', 'a monitor turned to portrait', 'the dialogs (Settings, Sharing & settings, and the others) are above the sidebar', 'The window is never larger than its monitor', 'the menus that open under a button or a cover', 'A book that opens covers the dialogs', 'when the window is resized']) assert.ok(readme.includes(text), text);
});
