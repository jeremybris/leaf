// Run with: node --test
// Help > Controls: the text, the menu item that opens it (put first in Help, keeping the other items), and how it reaches the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { SECTIONS, plainText, fallbackTemplate, addControlsToHelp } = createRequire(import.meta.url)('../src/main/controls.cjs');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), readme = read('../docs/DETAILS.md');

test('the text explains turning the page: arrow keys, clicking the edges, swiping, and that Manga turns it round', () => {
  const page = SECTIONS.find(section => /Turning the Page/.test(section.heading)), text = page.items.map(item => item.join(' ')).join(' ');
  assert.ok(page, 'a section about turning the page');
  assert.match(text, /Right arrow key.*next page/); assert.match(text, /Left arrow key.*previous page/);
  assert.match(text, /left 20%.*go back/); assert.match(text, /right 20%.*go on/);
  assert.ok(!/swipe from right to left/.test(text), 'there is no swipe any more'); assert.match(text, /There is no swipe: a finger, a pen or a mouse dragged across the page turns no page/); assert.match(text, /with a mouse, a pen or a finger/);
  assert.match(text, /1 Page - Fit Both Manga.*1 Page - Fit to Height Manga.*1 Page - Fit to Width Manga.*2 Pages - Manga.*2 Pages - Manga Offset/);
  assert.match(text, /Click the page number at the bottom left.*type the number of the page you want and press Enter/, 'going to a page by typing it');
  assert.match(text, /not a number or a page the book does not have, the old number comes back/);
});

const page_text = () => SECTIONS.find(section => /Turning the Page/.test(section.heading)).items.map(item => item.join(' ')).join(' ');

test('the text explains the reading interface: the Tab key (shows and hides it), the right click, zooming out, clicking to hide it, that it stays, the double click (fullscreen); the Down arrow is not part of it', () => {
  const part = SECTIONS.find(section => /reading interface/i.test(section.heading)), text = part.items.map(item => item.join(' ')).join(' ');
  assert.ok(part);
  assert.match(text, /Tab key to show the reading interface, and press it again to hide it/);
  assert.match(text, /or press the Tab key/, 'and a way to hide it');
  assert.match(text, /Right click anywhere in the reader to show the reading interface, and right click again to hide it/);
  assert.ok(!/middle 10%|where the two pages meet/.test(text), 'the double click in the middle of two pages is gone');
  assert.match(text, /Double click in the middle of the page — the middle 60% of the window, not the 20% at the left or right edge — to go fullscreen: across two monitors when two are attached, on this monitor when not\. Double click again to leave fullscreen/);
  assert.match(text, /A double click at the left or right edge does not go fullscreen: at the edges every click turns a page, quick ones too/);
  assert.match(text, /Right click, or press the Tab key\. On a touch screen, tap the page with a finger anywhere that is not in the 20% at the left or right edge of the window \(those edges turn the page\) to hide it; a mouse click or a pen's tap in the middle of the page does nothing/);
  assert.match(text, /never zooms out beyond 100%.*stops at 100%.*interface appears instead/, 'zooming out from a zoomed-in page stops at 100%, once more shows the interface');
  assert.match(text, /anywhere that is not in the 20% at the left or right edge/);
  assert.ok(!/minus/.test(text), 'the minus button is in the bar, so it cannot be what brings the bar up');
  assert.match(page_text(), /no pages to turn this way/, 'edge clicks do nothing in a document that scrolls on and on, and the text says so');
  assert.match(text, /stays on the screen until you dismiss it/);
  assert.deepEqual(part.items.map(item => item[0]), ['Tab Key', 'Right Click', 'Zooming Out', 'Hiding It', 'It stays', 'The screen stays on', 'The Mouse Pointer', 'Double Click', 'Text Books']);
  assert.match(text, /An EPUB, KEPUB, MOBI, AZW3, AZW or FB2 book has no zoom and no print button at the foot of the reader: A− and A\+ at the right of the foot set the size of its text, the Font box its typeface, and Ctrl\+P opens the print dialog/);
  assert.match(text, /does not move through the buttons of the interface/, 'Tab only shows and hides it');
  assert.ok(!/Down arrow/.test(text), 'the Down arrow has nothing to do with the interface');
  assert.match(page_text(), /Down arrow key scrolls the page down; it does not show or hide the reading interface/, 'it scrolls');
});

test('the text explains the pen and touch: the mouse and a stylus draw, a finger works as it always does', () => {
  const part = SECTIONS.find(section => /pen/i.test(section.heading)), text = part.items.map(item => item.join(' ')).join(' ');
  assert.ok(part);
  assert.deepEqual(part.items.map(item => item[0]), ['Mouse and Stylus', 'Touch Input']);
  assert.match(text, /mouse and a stylus draw/); assert.match(text, /A finger does not draw/);
  assert.match(text, /pinch to zoom \(not in a text book, which has a text size instead\)/); assert.match(text, /tap the left and right edges to turn the page/); assert.ok(!/swipe or tap/.test(text), 'no swipe'); assert.match(text, /A finger dragged across the page turns no page: there is no swipe/); assert.match(text, /hide the reading interface/); assert.match(text, /follow it/);
  assert.match(text, /double tap the page to go fullscreen \(or leave it\)/); assert.ok(!/double tap the middle of two pages/.test(text), 'a double tap no longer shows the interface');
});

test('the sections are plain data the page can draw: headings, and [name, text] pairs of strings', () => {
  for (const section of SECTIONS) { assert.equal(typeof section.heading, 'string'); assert.ok(section.items.length); for (const item of section.items) { assert.equal(item.length, 2); assert.ok(item.every(part => typeof part === 'string' && part.length > 5)); } }
  assert.deepEqual(JSON.parse(JSON.stringify(SECTIONS)), SECTIONS, 'survives being sent to the page');
  const plain = plainText();
  for (const section of SECTIONS) { assert.ok(plain.includes(section.heading + '\n' + '-'.repeat(section.heading.length) + '\n')); for (const [name, text] of section.items) assert.ok(plain.includes(name + ': ' + text)); }
});

test('reading aloud: the speaker button, pause and resume, the three-second hold, and summaries read with the book following', () => {
  const part = SECTIONS.find(section => /Reading Aloud/.test(section.heading)), text = part.items.map(item => item.join(' ')).join(' ');
  assert.deepEqual(part.items.map(item => item[0]), ['Speaker Button', 'Pause and Resume', 'Hold to Stop', 'Summaries']);
  assert.match(text, /Click the speaker button while it reads to pause\. Click it again to go on: the voice starts over from the beginning of the sentence that was cut off/);
  assert.match(text, /hold the speaker button for three seconds to stop the reading altogether\. The voice forgets where it was/);
  assert.match(text, /the pop-up closes and the summary is read aloud/); assert.match(text, /waits ten seconds, turns the page, and goes on/);
  assert.match(text, /Once a summary has been stopped — by the hold, by turning the page while it was paused, or by coming to its end — the voice is back to normal: the next click reads the page \(or two pages\) on screen from the beginning, not the summary again/);
});

test('the seven sections, in this order, with these titles: The Reading Interface first, then Turning the Page, Rotating the Pages, Deleting and Moving Pages, Reading Aloud, Drawing with the Pen, Annotating a Book', () => {
  assert.deepEqual(SECTIONS.map(section => section.heading), ['The Reading Interface', 'Turning the Page', 'Rotating the Pages', 'Inserting, Deleting and Moving Pages', 'Reading Aloud', 'Drawing With the Pen', 'Annotating a Book', 'Listening to Audiobooks']);
  const notes = SECTIONS.find(section => /Annotating/.test(section.heading)), text = notes.items.map(item => item.join(' ')).join(' ');
  for (const phrase of ['Copy puts the selected text on the clipboard', 'Annotate opens the Create Annotation sheet', 'five colors', 'The marker button at the top right', 'page button takes you to the passage', 'the pen writes or changes the note', 'the bin deletes', '(with annotations)', 'The original file is never changed']) assert.ok(text.includes(phrase), phrase);
  assert.ok(plainText().startsWith('The Reading Interface\n---------------------\n'), 'a message box starts with it too');
});

test('the page underlines the title of every section: the headings are drawn as h3 and the style gives them an underline', () => {
  assert.match(src, /const heading=document\.createElement\('h3'\);heading\.textContent=section\.heading;/);
  const css = read('../src/renderer/style.css'), rule = /\.controls-body h3\{[^}]*\}/.exec(css);
  assert.ok(rule && /text-decoration:underline/.test(rule[0]), 'underlined'); assert.ok(!/\.controls-body h[^3]/.test(css), 'no other heading is drawn in the dialog');
});

// A menu the way Electron's looks: items with a role / label, and a submenu with items, insert() and append().
class FakeMenuItem { constructor(options) { Object.assign(this, options); if (options.submenu && !(options.submenu instanceof FakeMenu)) this.submenu = new FakeMenu(options.submenu.map(item => new FakeMenuItem(item))); } }
class FakeMenu { constructor(items = []) { this.items = items; } insert(position, item) { this.items.splice(position, 0, item); } append(item) { this.items.push(item); } }
const defaultMenu = () => new FakeMenu(['File', 'Edit', 'View', 'Window'].map(label => new FakeMenuItem({ label, role: label.toLowerCase() + 'menu', submenu: [{ label: 'x' }] })).concat(new FakeMenuItem({ label: 'Help', role: 'help', submenu: [{ label: 'Learn More' }, { label: 'Documentation' }] })));

test('"Controls" goes first in the Help menu, then a separator, and everything that was there stays', () => {
  const menu = addControlsToHelp(defaultMenu(), FakeMenuItem, () => {});
  const help = menu.items.find(item => item.role === 'help');
  assert.deepEqual(help.submenu.items.map(item => item.type === 'separator' ? '---' : item.label), ['Controls', '---', 'Learn More', 'Documentation']);
  assert.equal(help.submenu.items[0].id, 'controls');
  assert.deepEqual(menu.items.map(item => item.label), ['File', 'Edit', 'View', 'Window', 'Help'], 'the other menus are as they were');
});

test('choosing it calls the handler with the window it was chosen in; asking twice adds it once', () => {
  const calls = [], menu = addControlsToHelp(defaultMenu(), FakeMenuItem, window => calls.push(window));
  menu.items.at(-1).submenu.items[0].click({}, 'the window', {});
  assert.deepEqual(calls, ['the window']);
  addControlsToHelp(menu, FakeMenuItem, () => {});
  assert.equal(menu.items.at(-1).submenu.items.filter(item => item.id === 'controls').length, 1);
});

test('an empty Help menu gets just the item (no stray separator); a menu with no Help gets one', () => {
  const empty = new FakeMenu([new FakeMenuItem({ label: 'Help', role: 'help', submenu: [] })]);
  addControlsToHelp(empty, FakeMenuItem, () => {});
  assert.deepEqual(empty.items[0].submenu.items.map(item => item.label), ['Controls']);
  const none = new FakeMenu([new FakeMenuItem({ label: 'File', role: 'filemenu', submenu: [] })]);
  addControlsToHelp(none, FakeMenuItem, () => {});
  const help = none.items.find(item => item.role === 'help');
  assert.ok(help); assert.deepEqual(help.submenu.items.map(item => item.label), ['Controls']);
  const byLabel = new FakeMenu([new FakeMenuItem({ label: '&Help', submenu: [{ label: 'About' }] })]);
  addControlsToHelp(byLabel, FakeMenuItem, () => {});
  assert.equal(byLabel.items[0].submenu.items[0].label, 'Controls', 'a Help menu found by its label too');
  assert.ok(fallbackTemplate().some(item => item.role === 'help'));
});

test('the app wires it: the menu is installed after the window is made, windows made by createWindow get the dialog, the others a message box', () => {
  assert.match(main, /controlsHelp = require\('\.\/controls\.cjs'\)/);
  assert.match(main, /await startServer\(\);[\s\S]{0,900}?createWindow\(\{ hidden: backgroundStart \}\); if \(backgroundStart\) hiddenToTray\.add\(firstWindow\); installApplicationMenu\(\);/);
  assert.ok(main.includes('controlsHelp.addControlsToHelp(Menu.buildFromTemplate(controlsHelp.fallbackTemplate()), MenuItem, showControls)') && main.includes('controlsHelp.addRotateToEdit(base, MenuItem, rotateFromMenu)'));
  assert.match(main, /appWindows\.add\(win\);/);
  assert.match(main, /appWindows\.has\(target\)[\s\S]{0,160}target\.webContents\.send\('leaf:show-controls', controlsHelp\.SECTIONS\)/);
  assert.match(main, /dialog\.showMessageBox\(target, \{ type: 'info', title: 'Controls'[\s\S]{0,120}controlsHelp\.plainText\(\)/);
});

test('the page receives it on the same channel, shows the dialog, and Esc / outside / Close put it away before the reader behind sees the key', () => {
  assert.match(preload, /onShowControls: callback => \{[^}]*ipcRenderer\.on\('leaf:show-controls', handler\)/);
  assert.match(main, /'leaf:show-controls'/);
  assert.match(src, /window\.leaf\?\.onShowControls\?\.\(sections=>openControls\(sections\)\)/);
  assert.ok(src.includes("document.addEventListener('keydown',event=>{if(!$('controls-backdrop').classList.contains('open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeControls();}else if(event.key==='Tab'){"), 'Esc closes it before the reader sees the key, and Tab stays inside it');
  assert.ok(src.includes("controlsReturnFocus=document.activeElement&&document.activeElement!==document.body?document.activeElement:null;$('controls-backdrop').classList.add('open')"), 'it remembers where the focus was');
  assert.ok(src.includes("function closeControls(){$('controls-backdrop').classList.remove('open');const back=controlsReturnFocus;controlsReturnFocus=null;if(back?.isConnected)back.focus?.({preventScroll:true});}"), 'and gives it back');
  assert.ok(src.includes("$('controls-x').addEventListener('click',closeControls);$('controls-close').addEventListener('click',closeControls);"));
  assert.match(src, /heading\.textContent=section\.heading/, 'drawn with textContent, never as markup');
  assert.ok(!/innerHTML/.test(src.slice(src.indexOf('function openControls'), src.indexOf('function openControls') + 700)));
  assert.match(html, /<div class="backdrop controls-backdrop" id="controls-backdrop">[\s\S]*aria-labelledby="controls-title"[\s\S]*<h2 id="controls-title">Controls<\/h2>[\s\S]*data-close="controls-backdrop">Close<\/button>/);
});

test('the README says it', () => {
  assert.match(readme, /Help > Controls/);
  assert.match(readme, /click it, type the number of a page and press Enter to go to that page/);
  assert.match(readme, /the name of the section the page belongs to is shown \(when there is none, its chapter/);
  assert.match(readme, /until it is ready the scaled picture stays on the screen, in the same place/);
  assert.match(readme, /Tab key shows the reading interface and, pressed again, hides it; it moves no keyboard focus/);
  assert.match(readme, /Down arrow key is not a key of the interface: it scrolls the page down/);
  assert.match(readme, /mouse or stylus; a finger does not draw/);
  assert.match(readme, /touch works as it always does with the pen on/);
  assert.ok(!/Down arrow key shows the reading interface/.test(readme), 'the old rule is not in the README any more');
  assert.ok(!/appear only when the pointer moves over the top or bottom 10%/.test(readme), 'the old rule is not in the README any more');
});

test('the README says the new controls: the right click shows the interface, the double click goes fullscreen (two monitors, else one) and turns no page; the old double click in the middle is gone', () => {
  assert.match(readme, /A right click anywhere in the reader shows it, and a right click while it is shown dismisses it/); assert.match(readme, /A mouse click or a pen's tap in the middle of the page does nothing/);
  assert.match(readme, /A double click in the middle 60% of the page \(not in the 20% at the left or right edge, and not on the bars\) goes fullscreen/); assert.match(readme, /a double click there does not go fullscreen, and every click there turns a page, quick ones too/);
  assert.match(readme, /seven sections with underlined titles: The Reading Interface .*, Turning the Page .*, Rotating the Pages, Inserting, Deleting and Moving Pages .*, Reading Aloud .*, Drawing With the Pen .*, and Annotating a Book/);
  assert.match(readme, /double tap the page to go fullscreen \(or leave it\)/);
  assert.ok(!/middle 10% of the window, where the two pages meet, shows it/.test(readme) && !/double tap the middle of two pages to show it/.test(readme), 'the old double click is not in the README any more');
});
