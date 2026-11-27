// Run with: node --test
// cache-chart.js (1.9.21): Settings > Library draws the four caches as pie charts (this computer's and the host's): the sections by the space they take, labelled with that space only; the name when one is pointed at; a click outlines the section and shows what it holds
// with a "Delete Cache" button that asks "Are you sure you want to delete this cache?".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CACHE_KINDS, CONFIRM_TEXT, MIN_ANGLE, summarizeCaches, isEmpty, canDelete, showSize, cacheFacts, sliceAngles, slicePath, labelPlace, sliceColors, emptyEverywhere, createCachePie, createYesNo, createCacheCharts } from '../src/renderer/cache-chart.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css');
const MB = 1024 * 1024, formatSize = value => (value > 1024 ** 3 ? (value / 1024 ** 3).toFixed(1) + ' GB' : value > MB ? (value / MB).toFixed(1) + ' MB' : Math.round(value / 1024) + ' KB');

// what the program measures (cache-report.cjs), for this computer: 30 MB downloaded, 12 MB of coloured pages (+ 3 MB the host painted, in the downloaded folder), puzzles 2 MB in 4 books, panels 5 MB and indexes 1 MB
const RAW = { version: 1, downloaded: { bytes: 30 * MB, files: 120, books: 0 },
  colorized: { own: { bytes: 12 * MB, files: 40, books: 3 }, hostPainted: { bytes: 3 * MB, files: 9, books: 1 } },
  puzzles: { own: { bytes: 1 * MB, files: 4, books: 4 }, hostSent: { bytes: 1000, files: 2, books: 1 } },
  panels: { own: { bytes: 3 * MB, files: 30 }, hostSent: { bytes: 2000, files: 5 } }, indexes: { own: { bytes: 0.5 * MB + 100, files: 6 }, hostSent: { bytes: 0, files: 0 } },
  reader: { puzzles: { records: 44, books: 4, bytes: 1 * MB }, panels: { records: 20, bytes: 2 * MB }, indexes: { records: 3, bytes: 0.5 * MB } } };

test('the parts are added up so that the sections add up to what is on the drive: what the host sent is counted in the downloaded content, the reader\'s records with their cache', () => {
  const s = summarizeCaches(RAW);
  assert.equal(s.downloaded.bytes, 30 * MB); assert.equal(s.colorized.bytes, 12 * MB, 'the pages painted by the host are in the downloaded folder: not counted twice'); assert.equal(s.colorized.hostPainted.files, 9);
  assert.equal(s.puzzles.bytes, 2 * MB); assert.equal(s.puzzles.books, 4); assert.equal(s.puzzles.records, 44); assert.equal(s.puzzles.matches, 40, 'solutions matched: the records less one for each book');
  assert.equal(s['panels-indexes'].bytes, 6 * MB + 100); assert.equal(s['panels-indexes'].panels.bytes, 5 * MB); assert.equal(s['panels-indexes'].indexes.bytes, 1 * MB + 100); assert.equal(s['panels-indexes'].files, 36); assert.equal(s['panels-indexes'].records, 23);
  assert.equal(s.total, 50 * MB + 100); assert.equal(summarizeCaches(RAW, null).puzzles.bytes, 1 * MB, 'with no word from the reader only the folders count');
  const empty = summarizeCaches({}); assert.equal(empty.total, 0); assert.ok(CACHE_KINDS.every(info => isEmpty(info.key, empty[info.key])));
});

test('what can be deleted: what a cache holds, or what the host sent for it (that goes with it)', () => {
  const s = summarizeCaches({ ...RAW, reader: null, colorized: { own: { bytes: 0, files: 0, books: 0 }, hostPainted: { bytes: 9, files: 1, books: 1 } }, puzzles: {}, panels: {}, indexes: {} });
  assert.equal(isEmpty('colorized', s.colorized), true); assert.equal(canDelete('colorized', s.colorized), true, 'only pages painted by the host: they go with it'); assert.equal(canDelete('puzzles', s.puzzles), false); assert.equal(canDelete('panels-indexes', s['panels-indexes']), false);
  assert.equal(canDelete('downloaded', summarizeCaches(RAW).downloaded), true); assert.equal(canDelete('downloaded', { bytes: 0, files: 0 }), false); assert.equal(canDelete('puzzles', null), false);
  assert.equal(canDelete('puzzles', summarizeCaches({ reader: { puzzles: { records: 3, books: 1, bytes: 40 } } }).puzzles), true, 'the reader\'s records alone are something to delete');
});

test('the labels: the space as the Settings menu has always said it', () => {
  assert.equal(showSize(0, formatSize), '0 KB'); assert.equal(showSize(300, formatSize), 'under 1 KB'); assert.equal(showSize(5 * MB, formatSize), '5.0 MB'); assert.equal(showSize(undefined, formatSize), '0 KB');
  const s = summarizeCaches(RAW), empty = summarizeCaches({});
  assert.deepEqual(cacheFacts('downloaded', s.downloaded, formatSize), ['30.0 MB in 120 files']); assert.deepEqual(cacheFacts('downloaded', empty.downloaded, formatSize), ['Nothing downloaded yet.']);
  assert.deepEqual(cacheFacts('colorized', s.colorized, formatSize), ['12.0 MB in 40 pages of 3 books', '9 pages painted by the host (3.0 MB) are kept in the downloaded content and counted there; they go with this cache too.']); assert.deepEqual(cacheFacts('colorized', empty.colorized, formatSize), ['No pages have been colored yet.']);
  assert.deepEqual(cacheFacts('puzzles', s.puzzles, formatSize), ['2.0 MB for 4 puzzle books (40 solutions matched)', 'The matches the host sent (under 1 KB) are kept in the downloaded content and counted there; they go with this cache too.']); assert.deepEqual(cacheFacts('puzzles', empty.puzzles, formatSize), ['No puzzle book has been matched yet.']);
  assert.deepEqual(cacheFacts('panels-indexes', s['panels-indexes'], formatSize), ['6.0 MB (panels 5.0 MB, indexes 1.0 MB)', 'The panels and indexes the host sent (2 KB) are kept in the downloaded content and counted there; they go with this cache too.']); assert.deepEqual(cacheFacts('panels-indexes', empty['panels-indexes'], formatSize), ['Nothing is kept.']);
  assert.deepEqual(cacheFacts('puzzles', null, formatSize), []);
});

test('the sections: by the space they take, none narrower than a few degrees so that an empty cache can be pointed at, equal when nothing is kept; the outline and the label of a section', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-6, total = angles => angles.reduce((sum, angle) => sum + angle, 0);
  let angles = sliceAngles([50, 25, 15, 10]); assert.ok(near(total(angles), 360)); assert.ok(near(angles[0], 180) && near(angles[1], 90) && near(angles[2], 54) && near(angles[3], 36), 'in proportion');
  angles = sliceAngles([1000, 0, 0, 5]); assert.ok(near(total(angles), 360)); assert.ok(angles.slice(1).every(angle => angle >= MIN_ANGLE - 1e-9), 'every section can be pointed at'); assert.ok(angles[0] > 300);
  assert.deepEqual(sliceAngles([0, 0, 0, 0]), [90, 90, 90, 90]); assert.deepEqual(sliceAngles([]), []); assert.ok(near(total(sliceAngles([1, 1, 1, 1000000])), 360));
  assert.equal(slicePath(100, 100, 50, 0, 90), 'M100 100L100 50A50 50 0 0 1 150 100Z', 'a quarter, clockwise from the top'); assert.match(slicePath(100, 100, 50, 0, 270), /A50 50 0 1 1/, 'more than half a circle takes the long way');
  const wide = labelPlace(160, 145, 105, 0, 90), narrow = labelPlace(160, 145, 105, 350, 360), left = labelPlace(160, 145, 105, 200, 215);
  assert.equal(wide.inside, true); assert.equal(wide.anchor, 'middle'); assert.equal(narrow.inside, false, 'a narrow section is labelled outside the circle'); assert.equal(narrow.anchor, 'end'); assert.equal(left.anchor, 'end'); assert.equal(labelPlace(160, 145, 105, 20, 30).anchor, 'start');
  const colors = CACHE_KINDS.map(info => sliceColors(info.hue)); assert.equal(new Set(colors.map(color => color.fill)).size, 4); assert.ok(colors.every(color => color.fill !== color.hover), 'pointing at a section changes its colour');
});

test('the four caches carry the names of the four buttons, in this order, with the words that were behind their "?"', () => {
  assert.deepEqual(CACHE_KINDS.map(info => info.key), ['downloaded', 'colorized', 'puzzles', 'panels-indexes']);
  assert.deepEqual(CACHE_KINDS.map(info => info.name), ['Delete Downloaded Content', 'Delete the Cache for All Colorized Books', 'Delete the Cache for All Puzzle Books', 'Delete Local Cache for Finding Panels and Indexes']);
  for (const [key, words] of [['downloaded', 'the host computer does the heavy work'], ['colorized', 'Every page the colorization paints'], ['puzzles', 'among its last sixteen) is a puzzle book'], ['panels-indexes', 'Leaf keeps what it finds']]) assert.ok(CACHE_KINDS.find(info => info.key === key).help.includes(words), key);
  assert.equal(CONFIRM_TEXT, 'Are you sure you want to delete this cache?');
});

// ---------------------------------------------------------------------------------------------------- a page to draw on
class El {
  constructor(tag, ns = '') { this.tag = tag; this.ns = ns; this.children = []; this.attrs = {}; this.listeners = {}; this.style = {}; this.dataset = {}; this._class = ''; this._text = ''; this.hidden = false; this.disabled = false; this.type = ''; this.focused = false; this.parent = null; }
  get className() { return this._class; } set className(value) { this._class = String(value); }
  get classList() { const el = this, list = () => el._class.split(/\s+/).filter(Boolean); return { contains: name => list().includes(name), add: name => { if (!list().includes(name)) el._class = [...list(), name].join(' '); }, remove: name => { el._class = list().filter(item => item !== name).join(' '); }, toggle: (name, on) => { const has = list().includes(name), want = on === undefined ? !has : Boolean(on); if (want && !has) el._class = [...list(), name].join(' '); else if (!want && has) el._class = list().filter(item => item !== name).join(' '); return want; } }; }
  get textContent() { return this._text + this.children.map(child => child.textContent).join(''); } set textContent(value) { this._text = String(value); this.children = []; }
  setAttribute(name, value) { if (name === 'class') this._class = String(value); else this.attrs[name] = String(value); } getAttribute(name) { return name === 'class' ? this._class : this.attrs[name]; }
  appendChild(child) { child.parent = this; this.children.push(child); return child; } append(...nodes) { for (const node of nodes) this.appendChild(node); }
  removeChild(child) { this.children = this.children.filter(item => item !== child); } get firstChild() { return this.children[0] || null; }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); } fire(type, event = {}) { const e = { preventDefault() { e.prevented = true; }, stopPropagation() {}, target: this, ...event }; for (const fn of this.listeners[type] || []) fn(e); return e; }
  focus() { this.focused = true; }
  all(predicate, out = []) { if (predicate(this)) out.push(this); for (const child of this.children) child.all(predicate, out); return out; }
}
const byClass = (root, name) => root.all(el => el.classList.contains(name));
const doc = () => ({ createElement: tag => new El(tag), createElementNS: (ns, tag) => new El(tag, ns), addEventListener() {} });
const settle = () => new Promise(resolve => setImmediate(resolve));

test('a chart: four sections labelled with their size only, the name shown when one is pointed at (and its colour changes), a click outlines it and shows what it holds with the Delete Cache button', async () => {
  const deleted = [], questions = []; let answer = false;
  const pie = createCachePie({ doc: doc(), side: 'local', formatSize, requestDelete: async kind => { deleted.push(kind); }, confirm: async text => { questions.push(text); return answer; } });
  pie.update({ title: 'This Computer', summary: summarizeCaches(RAW) });
  const el = pie.element, slices = byClass(el, 'cache-slice'), labels = byClass(el, 'cache-size-label');
  assert.equal(slices.length, 4); assert.deepEqual(slices.map(slice => slice.dataset.kind), ['downloaded', 'colorized', 'puzzles', 'panels-indexes']);
  assert.deepEqual(labels.map(label => label.textContent), ['30.0 MB', '12.0 MB', '2.0 MB', '6.0 MB'], 'the space each takes, in the order of the caches');
  for (const text of el.all(node => true).filter(node => node.tag !== 'svg').map(node => node.textContent)) for (const info of CACHE_KINDS) assert.ok(!(text === info.name), 'no name is shown until a section is pointed at');
  assert.equal(byClass(el, 'cache-chart-title')[0].textContent, 'This Computer'); const tip = byClass(el, 'cache-tip')[0]; assert.equal(tip.hidden, true);
  // pointing
  slices[1].fire('mouseenter'); assert.equal(tip.hidden, false); assert.equal(tip.textContent, 'Delete the Cache for All Colorized Books'); assert.ok(slices[1].classList.contains('is-hover') && !slices[0].classList.contains('is-hover'));
  slices[1].fire('mouseleave'); assert.equal(tip.hidden, true); assert.ok(!slices[1].classList.contains('is-hover'));
  slices[3].fire('focus'); assert.equal(tip.textContent, 'Delete Local Cache for Finding Panels and Indexes', 'the keyboard shows it too'); slices[3].fire('blur');
  // nothing selected: a hint
  assert.equal(byClass(el, 'cache-detail-hint').length, 1); assert.equal(byClass(el, 'cache-delete').length, 0);
  // a click
  byClass(el, 'cache-slice').find(slice => slice.dataset.kind === 'puzzles').fire('click'); assert.equal(pie.selected(), 'puzzles');
  const after = byClass(el, 'cache-slice'); assert.ok(after.find(slice => slice.dataset.kind === 'puzzles').classList.contains('is-selected'), 'outlined'); assert.equal(after.filter(slice => slice.classList.contains('is-selected')).length, 1);
  assert.equal(after.at(-1).dataset.kind, 'puzzles', 'the selected section is drawn last so that its outline is whole'); assert.equal(after.find(slice => slice.dataset.kind === 'puzzles').attrs['aria-pressed'], 'true');
  const detail = byClass(el, 'cache-detail')[0]; assert.equal(detail.hidden, false); assert.equal(byClass(detail, 'cache-detail-name')[0].textContent, 'Delete the Cache for All Puzzle Books');
  assert.ok(byClass(detail, 'cache-detail-help')[0].textContent.includes('among its last sixteen) is a puzzle book')); assert.ok(byClass(detail, 'cache-detail-facts')[0].textContent.startsWith('2.0 MB for 4 puzzle books (40 solutions matched)'));
  const button = byClass(detail, 'cache-delete')[0]; assert.equal(button.textContent, 'Delete Cache'); assert.equal(button.disabled, false);
  // the question: No keeps it, Yes deletes it
  button.fire('click'); await settle(); assert.deepEqual(questions, ['Are you sure you want to delete this cache?']); assert.deepEqual(deleted, [], 'No: nothing is deleted'); assert.equal(byClass(el, 'cache-delete')[0].disabled, false, 'and the button is usable again');
  answer = true; byClass(el, 'cache-delete')[0].fire('click'); await settle(); assert.deepEqual(deleted, ['puzzles'], 'Yes: that cache, and no other'); assert.equal(questions.length, 2);
  // another section: its own details
  byClass(el, 'cache-slice').find(slice => slice.dataset.kind === 'downloaded').fire('keydown', { key: 'Enter' }); assert.equal(pie.selected(), 'downloaded'); assert.equal(byClass(el, 'cache-detail-facts')[0].textContent, '30.0 MB in 120 files');
});

test('a chart with nothing kept: equal sections labelled 0 KB, the button of an empty cache cannot be used; a chart that could not be measured says so and has no sections to click', () => {
  const pie = createCachePie({ doc: doc(), side: 'host', formatSize, requestDelete: async () => {}, confirm: async () => true });
  pie.update({ title: 'Host Computer — Desktop', summary: summarizeCaches({}) });
  assert.deepEqual(byClass(pie.element, 'cache-size-label').map(label => label.textContent), ['0 KB', '0 KB', '0 KB', '0 KB']); pie.select('colorized');
  assert.equal(byClass(pie.element, 'cache-delete')[0].disabled, true); assert.equal(byClass(pie.element, 'cache-detail-facts')[0].textContent, 'No pages have been colored yet.');
  pie.update({ title: 'Host Computer — Desktop', summary: null, message: "The host computer's caches could not be measured: disk busy" });
  assert.equal(byClass(pie.element, 'cache-chart-note')[0].textContent, "The host computer's caches could not be measured: disk busy"); assert.equal(byClass(pie.element, 'cache-size-label').length, 0); assert.equal(pie.selected(), null); assert.equal(byClass(pie.element, 'cache-detail')[0].hidden, true);
  assert.ok(byClass(pie.element, 'cache-slice').every(slice => slice.attrs.tabindex === '-1'), 'not reachable with the keyboard while there is nothing to show');
});

test('the question: Yes is true; No, Esc and a click beside the box are false; the box opens with No in hand', async () => {
  const mk = () => { const backdrop = new El('div'), text = new El('p'), yes = new El('button'), no = new El('button'), handlers = {}; const d = { addEventListener: (type, fn) => { handlers[type] = fn; } }; return { backdrop, text, yes, no, handlers, ask: createYesNo({ doc: d, backdrop, text, yes, no }) }; };
  let q = mk(); let p = q.ask(CONFIRM_TEXT); assert.ok(q.backdrop.classList.contains('open')); assert.equal(q.text.textContent, CONFIRM_TEXT); assert.equal(q.no.focused, true, 'No is in hand'); q.yes.fire('click'); assert.equal(await p, true); assert.ok(!q.backdrop.classList.contains('open'));
  q = mk(); p = q.ask(); q.no.fire('click'); assert.equal(await p, false);
  q = mk(); p = q.ask(); const e = { key: 'Escape', preventDefault() { e.prevented = true; }, stopPropagation() {} }; q.handlers.keydown(e); assert.equal(await p, false); assert.equal(e.prevented, true);
  q = mk(); p = q.ask(); q.backdrop.fire('click', { target: q.backdrop }); assert.equal(await p, false); q = mk(); p = q.ask(); q.backdrop.fire('click', { target: q.text }); q.handlers.keydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} }); assert.equal(await p, false, 'a click inside the box does not close it');
  q = mk(); q.handlers.keydown({ key: 'Escape', preventDefault() { throw new Error('not asked: not touched'); }, stopPropagation() {} });
});

test('a cache emptied wherever it is kept: the reader\'s records and the folders each on their own, a failure of one does not stop the other, and what failed is named', async () => {
  const log = [];
  await emptyEverywhere('puzzles', { clearReader: async kind => { log.push('reader:' + kind); }, clearFolders: async kind => { log.push('folders:' + kind); } }); assert.deepEqual(log, ['reader:puzzles', 'folders:puzzles']);
  log.length = 0; await assert.rejects(emptyEverywhere('downloaded', { clearReader: async () => { log.push('reader'); throw new Error('Local book storage is unavailable.'); }, clearFolders: async () => { log.push('folders'); } }), /^Error: not deleted from the records of the reader \(Local book storage is unavailable\.\)$/); assert.deepEqual(log, ['reader', 'folders'], 'the folders were emptied all the same');
  await assert.rejects(emptyEverywhere('colorized', { clearReader: async () => {}, clearFolders: async () => { throw new Error('disk busy'); } }), /not deleted from the folders of the program \(disk busy\)$/);
  await assert.rejects(emptyEverywhere('colorized', { clearReader: async () => { throw new Error('a'); }, clearFolders: async () => { throw new Error('b'); } }), /from the records of the reader \(a\) and from the folders of the program \(b\)$/);
});

test('the two charts: this computer\'s always, the host\'s only when connected to one; each measures and deletes by itself; a failure is said under the chart it belongs to and the message of a deletion is told', async () => {
  const root = new El('div'), toasts = [], calls = []; let hostFails = false, answer = true;
  const charts = createCacheCharts({ doc: doc(), root, formatSize, toast: message => toasts.push(message), confirm: async () => answer,
    measureLocal: async () => { calls.push('measure local'); return RAW; }, deleteLocal: async kind => { calls.push('delete local ' + kind); },
    measureHost: async () => { calls.push('measure host'); if (hostFails) throw new Error('The host computer has an older Leaf that cannot report or empty its caches.'); return { ...RAW, downloaded: { bytes: 2 * MB, files: 3 } }; }, deleteHost: async kind => { calls.push('delete host ' + kind); } });
  const sides = () => byClass(root, 'cache-chart');
  assert.equal(sides().length, 2); assert.equal(sides()[0].dataset.side, 'local'); assert.equal(sides()[1].dataset.side, 'host', 'the host\'s is on the right'); assert.equal(sides()[1].hidden, true);
  await charts.refresh({ host: null }); assert.deepEqual(calls, ['measure local']); assert.equal(sides()[1].hidden, true); assert.equal(byClass(sides()[0], 'cache-chart-title')[0].textContent, 'This Computer');
  calls.length = 0; await charts.refresh({ host: { name: 'Desktop' } }); assert.deepEqual(calls.sort(), ['measure host', 'measure local']); assert.equal(sides()[1].hidden, false); assert.equal(byClass(sides()[1], 'cache-chart-title')[0].textContent, 'Host Computer — Desktop');
  assert.deepEqual(byClass(sides()[1], 'cache-size-label').map(label => label.textContent), ['2.0 MB', '12.0 MB', '2.0 MB', '6.0 MB'], 'the host\'s own numbers');
  // deleting on the host
  calls.length = 0; const host = charts.pies().host; host.select('panels-indexes'); byClass(sides()[1], 'cache-delete')[0].fire('click'); await settle(); await settle(); await settle();
  assert.ok(calls.includes('delete host panels-indexes') && !calls.some(call => call.startsWith('delete local')), 'the host\'s cache, not this computer\'s'); assert.equal(calls.at(-1), 'measure host', 'the chart is drawn again from what is left'); assert.deepEqual(toasts, ['The cache was deleted.']);
  // a host that cannot answer
  hostFails = true; await charts.refresh({ host: { name: 'Desktop' } }); assert.match(byClass(sides()[1], 'cache-chart-note')[0].textContent, /^The host computer's caches could not be measured: The host computer has an older Leaf/); assert.equal(byClass(sides()[0], 'cache-slice').length, 4, 'this computer\'s chart is not touched by it');
  // a deletion that fails says so
  const lone = createCacheCharts({ doc: doc(), root: new El('div'), formatSize, toast: message => toasts.push(message), confirm: async () => true, measureLocal: async () => RAW, deleteLocal: async () => { throw new Error('not deleted from the folders of the program (disk busy)'); }, measureHost: async () => RAW, deleteHost: async () => {} });
  await lone.refresh({}); lone.pies().local.select('downloaded'); toasts.length = 0; byClass(lone.pies().local.element, 'cache-delete')[0].fire('click'); await settle(); await settle(); assert.deepEqual(toasts, ['The cache could not be deleted: not deleted from the folders of the program (disk busy)']);
});

test('wired: the four blocks and their buttons are gone from Settings > Library; the charts and the question are in Settings > Clean Up (1.9.22), which draws them when it is shown; the maintenance row stays in Library', () => {
  const library = html.slice(html.indexOf('id="settings-panel-library"'), html.indexOf('id="settings-panel-application"'));
  const cleanup = html.slice(html.indexOf('data-panel="cleanup"'), html.indexOf('</section>', html.indexOf('data-panel="cleanup"')));
  assert.ok(!library.includes('id="cache-charts"') && !library.includes('id="settings-caches"') && library.includes('id="open-leaf-folder"') && library.includes('id="open-reader-log"'), 'the charts left Library, the row of buttons stayed');
  assert.ok(cleanup.startsWith('data-panel="cleanup" id="settings-panel-cleanup" role="tabpanel" aria-labelledby="settings-tab-cleanup" hidden><div class="settings-caches" id="settings-caches"><h4 class="settings-model-heading">What Leaf Keeps on the Drive<button type="button" class="settings-help" data-help="help-cleanup"') && cleanup.includes('<div class="settings-help-text" id="help-cleanup" hidden>Leaf keeps some files') && cleanup.includes('<div class="settings-caches" id="settings-caches">') && cleanup.includes('<div class="cache-charts" id="cache-charts"></div>') && !cleanup.includes('<section'), 'the charts are in the Clean Up panel; the description is behind the "?" right of its heading (1.9.25)');
  assert.ok(html.includes('id="settings-tab-customization" aria-controls="settings-panel-customization">Customization</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="pdftools" id="settings-tab-pdftools" aria-controls="settings-panel-pdftools">PDF Tools</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="convert" id="settings-tab-convert" aria-controls="settings-panel-convert">Convert</button><button class="settings-tab" role="tab" aria-selected="false" tabindex="-1" data-tab="cleanup" id="settings-tab-cleanup" aria-controls="settings-panel-cleanup">Clean Up</button></div>'), 'the tab "Clean Up" is right of Sharing (1.9.43), which is right of Customization, the last of the row');
  assert.ok(html.indexOf('data-panel="customization"') < html.indexOf('data-panel="cleanup"') && html.indexOf('data-panel="cleanup"') < html.indexOf('dialog-actions settings-actions'), 'its panel stands in the same order, above the buttons of the dialog');
  for (const gone of ['delete-downloaded', 'delete-colorized', 'delete-puzzles', 'delete-finding-caches', 'id="settings-downloaded"', 'id="settings-puzzles"', 'id="settings-finding-caches"', 'help-settings-downloaded', 'help-settings-puzzles', 'help-settings-finding-caches']) assert.ok(!html.includes(gone), gone + ' is gone');
  assert.ok(html.includes('<div class="backdrop" id="cache-confirm-backdrop"><section class="dialog message-dialog" role="alertdialog"') && html.includes('<p id="cache-confirm-text">Are you sure you want to delete this cache?</p>') && html.includes('<button class="btn secondary" id="cache-confirm-no" type="button">No</button><button class="btn" id="cache-confirm-yes" type="button">Yes</button>'));
  assert.ok(src.includes("import { createCacheCharts, createYesNo, emptyEverywhere } from './cache-chart.js';") && src.includes('createCacheCharts({doc:document,root:cacheChartRoot,formatSize,toast,confirm:createYesNo({doc:document,backdrop:$(\'cache-confirm-backdrop\')'));
  assert.ok(src.includes("measureLocal:async()=>{const [parts,puzzles,found]=await Promise.all([request('/api/caches?reader=0'),puzzleReaderCacheSize(),findingReaderCacheSize()]);return {...parts,reader:{puzzles,panels:found.panels,indexes:found.indexes}};},"), 'this computer\'s page measures its own records');
  assert.ok(src.includes("measureHost:()=>request('/api/host/caches'),deleteHost:kind=>request('/api/host/caches/'+encodeURIComponent(kind),{method:'DELETE'})"), 'the host\'s through this computer');
  assert.ok(src.includes("function refreshCaches(){if(!cacheCharts)return;const host=state.hostConnection?.status==='connected'?{name:state.hostConnection.name||''}:null;void cacheCharts?.refresh({host});}") && src.includes("if(!isLocalApp||workerMode){$('settings-tab-cleanup')?.remove();$('settings-panel-cleanup')?.remove();$('settings-tab-sharing')?.remove();$('settings-panel-sharing')?.remove();}") && src.includes("colours?.show(settingsTab==='customization');if(settingsTab==='cleanup')refreshCaches();if(settingsTab==='sharing')void startSharing();") && src.includes('refreshColorizerStatus();refreshGpuStatus();') && !src.includes('refreshCaches();refreshGpuStatus();'), 'a window that is not this computer\'s own has no Clean Up tab; the charts are drawn when the tab is shown (not when Settings opens); the host\'s only when connected');
  for (const rule of ['.cache-slice{fill:var(--slice);', '.cache-slice:hover,.cache-slice.is-hover{fill:var(--slice-hover)}', '.cache-slice.is-selected{stroke:var(--text);stroke-width:4}', '.cache-chart[hidden]{display:none}', '#cache-confirm-backdrop{z-index:14}']) assert.ok(css.includes(rule), rule);
});
