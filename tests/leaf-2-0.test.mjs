// Leaf 2.0: the design layer (src/renderer/ui), the Animations switch (src/renderer/motion.js) and the faster start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { MOTION_KEY, motionWanted, applyMotion, setMotion, motionOn, afterMotion, watchViews, VIEW_FADE_MS } from '../src/renderer/motion.js';
const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html'), main = read('../src/main/main.cjs');
const uiDir = new URL('../src/renderer/ui/', import.meta.url);
const sheets = fs.readdirSync(uiDir).filter(name => name.endsWith('.css'));
const sheet = name => fs.readFileSync(new URL(name, uiDir), 'utf8');
const bare = text => text.replace(/\/\*[\s\S]*?\*\//g, '');

const storageOf = (values = {}) => ({ getItem: key => (key in values ? values[key] : null), setItem: (key, value) => { values[key] = String(value); }, values });
const docOf = () => { const attrs = {}; return { documentElement: { setAttribute: (name, value) => { attrs[name] = value; }, getAttribute: name => attrs[name] ?? null }, attrs }; };
const media = reduce => () => ({ matches: reduce });

// ---------------------------------------------------------------------------------------------------- the Animations switch
test('Animations: the saved choice wins, a person who never chose follows Windows, and the hidden worker window never moves', () => {
  assert.equal(MOTION_KEY, 'leaf-animations');
  assert.equal(motionWanted({ storage: storageOf({ [MOTION_KEY]: '1' }), media: media(true), search: '' }), true, 'chosen on, although Windows shows no animations');
  assert.equal(motionWanted({ storage: storageOf({ [MOTION_KEY]: '0' }), media: media(false), search: '' }), false, 'chosen off');
  assert.equal(motionWanted({ storage: storageOf(), media: media(false), search: '' }), true, 'never chosen: on');
  assert.equal(motionWanted({ storage: storageOf(), media: media(true), search: '' }), false, 'never chosen, Windows without animations: off');
  assert.equal(motionWanted({ storage: storageOf({ [MOTION_KEY]: '1' }), media: media(false), search: '?worker=1' }), false, 'the worker window');
  assert.equal(motionWanted({ storage: { getItem() { throw new Error('no storage'); } }, media: () => { throw new Error('no media'); }, search: '' }), true, 'nothing to ask: on');
});

test('Animations: the switch is kept and said to the style sheets at once with one attribute', () => {
  const storage = storageOf(), doc = docOf();
  assert.equal(motionOn(doc), false, 'a page that has said nothing is still');
  assert.equal(setMotion(true, { storage, doc }), true); assert.equal(storage.values[MOTION_KEY], '1'); assert.equal(doc.attrs['data-motion'], 'on'); assert.equal(motionOn(doc), true);
  assert.equal(setMotion(false, { storage, doc }), false); assert.equal(storage.values[MOTION_KEY], '0'); assert.equal(doc.attrs['data-motion'], 'off'); assert.equal(motionOn(doc), false);
  assert.equal(setMotion('yes', { storage, doc }), false, 'only true is on');
  applyMotion(true, doc); assert.equal(doc.attrs['data-motion'], 'on');
  assert.equal(setMotion(true, { storage: { setItem() { throw new Error('full'); } }, doc }), true, 'a store that cannot be written still switches the page');
});

test('Animations: code that waits for a movement goes on at once when nothing moves, when it ends, or when the time is up', async () => {
  const still = docOf(); applyMotion(false, still);
  assert.equal(await afterMotion({}, 500, { doc: still }), false, 'off: not waited for');
  const moving = docOf(); applyMotion(true, moving);
  assert.equal(await afterMotion(null, 500, { doc: moving }), false, 'nothing to wait for');
  const listeners = {}, element = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: type => { delete listeners[type]; } };
  const ended = afterMotion(element, 5000, { doc: moving, setTimer: () => 1, clearTimer() {} });
  listeners.transitionend({ target: {} }); assert.ok(listeners.transitionend, 'the end of a movement of a child is not the end');
  listeners.transitionend({ target: element }); assert.equal(await ended, true); assert.deepEqual(Object.keys(listeners), [], 'nothing is left listening');
  let fire; const late = afterMotion(element, 200, { doc: moving, setTimer: fn => { fire = fn; return 2; }, clearTimer() {} }); fire(); assert.equal(await late, false, 'the time ran out');
});

test('Animations: a new view fades in once, by its name and not by its cards, and only while the switch is on', () => {
  const doc = docOf(), name = { textContent: 'Home' }, played = []; let changed;
  const library = { animate: (frames, options) => played.push([frames, options]) };
  doc.getElementById = id => (id === 'crumb' ? name : id === 'library' ? library : null);
  class Observer { constructor(fn) { changed = fn; } observe(target, options) { this.target = target; this.options = options; } }
  const observer = watchViews({ doc, Observer }); assert.equal(observer.target, name);
  applyMotion(true, doc); changed(); assert.equal(played.length, 0, 'the same view drawn again does not move');
  name.textContent = 'All Books'; changed(); assert.equal(played.length, 1); assert.deepEqual(played[0][0], [{ opacity: 0 }, { opacity: 1 }], 'only the opacity moves'); assert.equal(played[0][1].duration, VIEW_FADE_MS);
  applyMotion(false, doc); name.textContent = 'Favorites'; changed(); assert.equal(played.length, 1, 'off: nothing moves');
  assert.equal(watchViews({ doc: { getElementById: () => null }, Observer }), null);
});

test('wired: Animations is a check box of Settings > Application with its "?", read when Settings opens and kept when it is changed', () => {
  assert.ok(html.includes('<input type="checkbox" id="animations"><span>Animations</span><button type="button" class="settings-help" data-help="help-animations" aria-label="What &quot;Animations&quot; does"'));
  assert.match(html, /<div class="settings-help-text" id="help-animations" hidden>[^<]{80,}Checked by default, unless Windows is set to show no animations\.<\/div>/);
  assert.ok(html.indexOf('id="animations"') > html.indexOf('id="open-next-book"') && html.indexOf('id="animations"') < html.indexOf('id="settings-panel-sharing"'), 'after Open the Next Book of a Collection, in the Application section');
  assert.ok(src.includes("import { setMotion, motionOn } from './motion.js';"));
  assert.ok(src.includes("$('animations').checked=motionOn();$('open-next-book').checked=nextBookEnabled();") && src.includes("$('animations').onchange=event=>setMotion(event.target.checked);"));
  assert.ok(src.includes("behavior:cardWindow.isWindowed()||!motionOn()?'instant':'smooth'"), 'the page itself scrolls smoothly only while things move');
});

test('the style sheets move nothing unless the page says so: every time is 0 until data-motion="on", and what shows work going on keeps moving', () => {
  const motion = bare(sheet('motion.css'));
  const off = /:root\s*\{([^}]*)\}/.exec(motion)[1], on = /html\[data-motion="on"\]\s*\{([^}]*)\}/.exec(motion)[1];
  for (const step of [1, 2, 3, 4]) { assert.match(off, new RegExp('--motion-' + step + ':\\s*0s;')); assert.match(on, new RegExp('--motion-' + step + ':\\s*\\.\\d+s;')); }
  assert.match(motion, /html:not\(\[data-motion="on"\]\) \*,\s*html:not\(\[data-motion="on"\]\) \*::before,\s*html:not\(\[data-motion="on"\]\) \*::after\s*\{[^}]*transition-duration:\s*0s\s*!important/);
  assert.doesNotMatch(motion, /scroll-behavior:\s*smooth/);
  for (const busy of ['busy-spinner', 'summary-status', 'update-track']) assert.ok(!new RegExp('html:not\\(\\[data-motion="on"\\]\\)[^{]*' + busy).test(motion), busy + ' keeps moving when animations are off');
  for (const name of sheets) assert.doesNotMatch(bare(sheet(name)), /scroll-behavior:\s*smooth/, name);
});

// ---------------------------------------------------------------------------------------------------- the design layer
test('the design layer is one folder of sheets, loaded after every other sheet, in the order of its index', () => {
  const order = [...sheet('index.css').matchAll(/@import\s+'\.\/([^']+)';/g)].map(match => match[1]);
  assert.deepEqual(order, ['tokens.css', 'base.css', 'controls.css', 'surfaces.css', 'shell.css', 'library.css', 'settings.css', 'settings-tools.css', 'dialogs.css', 'reader.css', 'motion.css']);
  assert.deepEqual([...sheets].sort(), [...order, 'index.css'].sort(), 'every sheet of the folder is in the index');
  const imports = [...src.matchAll(/^import '\.\/([^']+\.css)';/gm)].map(match => match[1]);
  assert.deepEqual(imports, ['style.css', 'book-editor.css', 'pdf-continuous.css', 'ui/index.css'], 'the sheets of parts that are fetched later are named before it, so that it stays last');
  const lastImport = Math.max(...[...src.matchAll(/^import [^\n]*$/gm)].map(match => match.index));
  assert.equal(src.slice(lastImport).split('\n')[0].startsWith("import './ui/index.css';"), true, 'the last import of the page');
});

test('the design layer follows the colours of Settings > Customization: no colour of its own except in shadows', () => {
  for (const name of sheets) {
    const text = bare(sheet(name)).replace(/--shadow-[a-z]+:[^;]*;/g, '').replace(/box-shadow:[^;]*;/g, '').replace(/text-shadow:[^;]*;/g, '').replace(/drop-shadow\([^)]*\)\)?/g, '').replace(/url\([^)]*\)/g, '');
    const literals = text.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) || [];
    assert.deepEqual(literals, [], name + ' writes a colour that would not follow a chosen theme');
  }
  const tokens = bare(sheet('tokens.css'));
  for (const token of ['--font-ui', '--font-display', '--radius-md', '--control-md', '--space-4', '--shadow-md', '--hover', '--accent-soft', '--focus-ring', '--ease-out']) assert.ok(tokens.includes(token + ':'), token);
});

// ---------------------------------------------------------------------------------------------------- the faster start
test('a part made at its first use: lazy() runs its maker once, at the first thing asked of it, and its methods keep their object', () => {
  const { lazy } = require('../src/main/lazy.cjs'); let made = 0;
  const service = lazy(() => { made++; return { count: 2, add(n) { return this.count + n; } }; });
  assert.equal(made, 0, 'not at the start');
  assert.equal(service.add(3), 5); assert.equal(service.count, 2); assert.equal('add' in service, true); const { add } = service; assert.equal(add(1), 3, 'a method taken off it still works');
  assert.equal(made, 1, 'once');
});

test('the main process: what the first picture does not need waits for it', () => {
  assert.ok(main.includes("const pdfToolsService = require('./lazy.cjs').lazy(() => require('./pdftools/service.cjs').createPdfToolsService({"), 'the PDF tools are made when one is first used');
  assert.doesNotMatch(main, /=\s*require\('adm-zip'\)\s*[;,]/, 'the zip package is not loaded at the start');
  assert.ok(main.includes("detectGpu('basic').catch(() => {}); setTimeout(() => detectGpu().catch(() => {}), 6000).unref();") && main.includes("await app.getGPUInfo(kind).catch(() => app.getGPUInfo('basic'));"), 'the complete graphics report is asked for after the start');
  assert.ok(main.includes("res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); else if (app.isPackaged && stat) res.setHeader('ETag', 'W/\"' + pageMark() + '-' + Number(stat.size).toString(16) + '\"');"), 'the page\'s files are kept by the window from one start to the next');
  assert.ok(main.includes('if (serverPort !== portSaved) persist();'), 'the library file is not written at every start');
  assert.ok(main.includes("if (win.webContents.isLoadingMainFrame?.()) { notifyWhenLoaded(win); continue; } win.webContents.send('leaf:library-changed', libraryReply(true));"), 'the whole library is not sent to a page that is still loading');
  assert.ok(main.includes('if (local) { try { await hostConn.previewSettled(); } catch {} lastLocalState = Date.now(); }') && main.includes('if (local) pageServedDone(); });'), 'the first answer waits for the books of the last list and then lets the host be asked');
  assert.ok(main.includes('holdFirst: () => new Promise(resolve => { firstPageServed.then(() => setTimeout(resolve, 300)); setTimeout(resolve, 2500); }),'));
});

test('the host connection: the first attempt of a start can be held back, the first answer can wait for the saved list, and a list already on the disk is not written again', async () => {
  const hostConnection = require('../src/main/host-connection.cjs');
  const timers = []; let release; const saved = [];
  const conn = hostConnection.create({ setTimer: (fn, ms) => { timers.push(ms); return { unref() {} }; }, clearTimer() {}, holdFirst: () => new Promise(resolve => { release = resolve; }), loadSnapshot: async () => ({ url: 'http://192.168.1.20:47281', books: [{ id: 'abcdef0123', title: 'Kept', path: 'C:/host/own.pdf', folder: 'Shelf' }] }), saveSnapshot: snapshot => saved.push(snapshot) });
  conn.restore({ url: 'http://192.168.1.20:47281', pin: 'plain:1234', name: 'Desk' }); conn.start();
  await conn.previewSettled(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(conn.shown().map(book => [book.id, book.hostId, book.title, book.remote, book.folder, 'path' in book]), [['habcdef0123', 'abcdef0123', 'Kept', true, 'Shelf', false]], 'the books of the last list are there when the page first asks, without what is the host\'s own');
  assert.equal(timers.filter(ms => ms === 0).length, 0, 'the host is not asked yet');
  release(); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(timers.filter(ms => ms === 0).length, 1, 'asked once the page has its first answer');
  conn.destroy();
  const plain = hostConnection.create({ setTimer: (fn, ms) => { timers.push('plain' + ms); return { unref() {} }; }, clearTimer() {} }); plain.restore({ url: 'http://192.168.1.20:47281', pin: 'plain:1234' }); plain.start();
  assert.ok(timers.includes('plain0'), 'without a hold the attempt is scheduled at once, as before'); await plain.previewSettled(); plain.destroy();
  const source = read('../src/main/host-connection.cjs');
  assert.ok(source.includes('if (digest && digest === keptDigest) return; keptDigest = digest;') && source.includes('remember(reply.json.books, reply.buffer);'));
});

test('the page: the reader, the Settings tools and the cover tools are fetched at first use, the library is asked for early, and the duplicate search leaves the first frame', () => {
  assert.doesNotMatch(src, /^import [^\n]*from '\.\/(reader|convert-tab|pdf-tools-tab|covers|first-page|pdf-documents)\.js';/m);
  for (const part of ["import('./reader.js')", "import('./convert-tab.js')", "import('./pdf-tools-tab.js')", "import('./covers.js')", "import('./first-page.js')"]) assert.ok(src.includes(part), part);
  assert.ok(src.includes('refreshColorizerStatus();refreshGpuStatus();void wireSettingsTools();'), 'the tools of Settings are wired when Settings opens');
  assert.ok(src.includes("whenIdle(()=>{examineFirstPages('pending');coverSweep();},2000);whenIdle(()=>{loadReader().catch(()=>{});},4000);"), 'the cover scan and the reader wait for a quiet moment');
  assert.ok(src.includes('state.books=data.books||[];applySavedDuplicates(data);') && src.includes('duplicateSignature=JSON.stringify(data.duplicates.map(group=>(group.books||[]).map(String)));'), 'the saved duplicate groups are on the first cards');
  assert.ok(src.includes('state.duplicateIds=found.ids;state.duplicateGroups=found.groups;if(stale)render();return;}'), 'and are not sent again, nor drawn again unless a card would say something else, when they are the groups of today');
  assert.ok(src.includes("if(typeof window.leaf?.pdfToolsPick!=='function'){$('settings-tab-pdftools')?.remove();$('settings-panel-pdftools')?.remove();}") && src.includes("(!$('settings-panel-convert')&&!$('settings-panel-pdftools'))?Promise.resolve():"), 'a browser on another computer has neither tab from the start, and never fetches their scripts');
  assert.ok(src.includes("error=>{readerLoading=null;throw error;}") && src.includes("headers: { ...(options?.body ? { 'Content-Type':'application/json' } : {}), ...(options?.headers || {}) }"), 'a reader that could not be fetched is asked for again; a question without a body has no Content-Type, so the early answer is used');
  assert.ok(html.includes("if(!/[?&]worker=1/.test(location.search)){var early=document.createElement('link');early.rel='preload';early.as='fetch';early.href='/api/state';"), 'not in the hidden worker window, which never asks');
  assert.ok(html.includes('id="library-shelf-section" hidden>') && html.includes('id="home-lower" hidden>'), 'the first picture is the Home page, not a page that changes');
  assert.ok(read('../src/renderer/pdf-cover-pool.js').includes("import { pdfWorkerSrc, pdfWasmUrl } from './pdf-urls.js';"), 'the cover threads do not bring PDF.js into the window');
});
