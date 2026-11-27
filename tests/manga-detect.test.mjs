// Run with: node --test
// Manga or Not Manga (1.9.26): the verdict route (real handler, stand-ins), the scan keeping it, and the reader's once-per-book classification (real function, stand-ins).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8'), reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
function slice(text, from, to) { const a = text.indexOf(from), b = text.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return text.slice(a, b); }

function routeWorld(book, { local = true } = {}) {
  const src = slice(main, "web.put('/api/book/:id/manga'", "  web.put('/api/book/:id/layout'");
  let handler = null, persisted = 0;
  new Function('web', 'localRequest', 'bookById', 'persist', 'defaultMangaLayout', 'isTextBookFile', src)({ put: (route, fn) => { handler = fn; } }, () => local, () => book, () => { persisted++; }, 'manga-offset', name => /\.(epub|kepub|mobi|azw3?|fb2)$/i.test(String(name || '')));
  const call = body => { const out = { code: 200, body: null }; handler({ params: { id: 'x' }, body }, { status(c) { out.code = c; return this; }, sendStatus(c) { out.code = c; }, json(v) { out.body = v; } }); return out; };
  return { call, persisted: () => persisted };
}
test('the route: true or false only, from this computer only, decided once; a Manga book nobody gave an orientation gets 2 Pages - Manga Offset', () => {
  const w = routeWorld({ id: 'x', layout: 'single-fit', layoutSet: false });
  assert.equal(w.call({ manga: 'yes' }).code, 400); assert.equal(routeWorld({ id: 'x' }, { local: false }).call({ manga: true }).code, 403);
  const first = w.call({ manga: true }); assert.deepEqual([first.body.manga, first.body.layout], ['yes', 'manga-offset']); assert.equal(w.persisted(), 1);
  const again = w.call({ manga: false }); assert.equal(again.body.manga, 'yes', 'decided once'); assert.equal(w.persisted(), 1);
  const chosen = routeWorld({ id: 'x', layout: 'single-height', layoutSet: true }); assert.equal(chosen.call({ manga: true }).body.layout, 'single-height', 'a layout somebody chose stays');
  const no = routeWorld({ id: 'x', layout: 'single-fit', layoutSet: false }); const r = no.call({ manga: false }); assert.deepEqual([r.body.manga, r.body.layout], ['no', 'single-fit']);
});
test('the scan: a book in a Manga folder is Manga, a detected one stays so (and reads in Manga Offset unless somebody chose), the rest is not decided', () => {
  assert.ok(main.includes("manga: isTextBookFile(entry.name) || audioInfo ? 'no' : isMangaPath(root, dir) ? 'yes' : (old?.manga === 'yes' || old?.manga === 'no' ? old.manga : undefined),"));
  assert.ok(main.includes("(old?.manga === 'yes' && !isMangaPath(root, dir) ? defaultMangaLayout : (dirLayout ??= bookDefaultLayout(root, dir)))"));
});
function classifyWorld({ found, mono, book = {}, changed = false, layoutBefore = 'single-fit', reply = { manga: 'yes', layoutSet: false, layout: 'manga-offset' } }) {
  const log = { puts: [], renders: [] };
  const state = { readerLayout: layoutBefore, currentBook: null, layoutChangedThisSession: changed };
  const bookObj = { id: 'b1', format: 'CBZ', ...book }; state.currentBook = bookObj;
  const src = slice(reader, 'async function classifyBook(book,generation){', 'function isPuzzleLayout(){');
  const colorState = { mono: null };
  const fn = new Function('S', 'colorState', 'log', 'probePanels', 'detectMonochromeBook', 'fetch', 'validLayouts', 'isAnimation', 'isPuzzleLayout', 'pdfContinuousGet', '$', 'syncPageDirection', 'syncPenButton', 'showPdfPage', 'renderComicSpread', 'isVisualFormat', 'pdfPage', 'isManga', 'mangaTwin', 'syncAnimationOptions',
    'let readerGeneration=1;Object.defineProperty(globalThis,"__x",{value:0,configurable:true});const get=()=>S;' + src.replace(/currentBook/g, 'S.currentBook').replace(/layoutChangedThisSession/g, 'S.layoutChangedThisSession').replace(/readerLayout/g, 'S.readerLayout').replace(/pdfContinuous/g, 'pdfContinuousGet()') + '\nreturn classifyBook;')
    (state, colorState, log, async () => found, async () => { colorState.mono = mono; }, async (url, options) => { log.puts.push([url, options.body]); return { ok: !!reply, json: async () => reply }; }, new Set(['manga-offset', 'manga-single-fit', 'manga']), () => false, () => false, () => false, () => ({ set value(v) { log.value = v; } }), () => {}, () => {}, () => {}, () => log.renders.push('comic'), f => f !== 'PDF', 1, () => state.readerLayout.startsWith('manga'), l => ({ 'single-fit': 'manga-single-fit', spread: 'manga' })[l] || null, () => {});
  return { run: () => fn(bookObj, 1), log, state, bookObj };
}
test('the reader: panels found AND black and white make Manga, anything else Not Manga; it is asked once per book, and a Manga book is shown in Manga Offset at once', async () => {
  let w = classifyWorld({ found: true, mono: true }); await w.run(); assert.deepEqual(w.log.puts, [['/api/book/b1/manga', '{"manga":true}']]); assert.equal(w.state.readerLayout, 'manga-offset'); assert.equal(w.bookObj.manga, 'yes'); assert.deepEqual(w.log.renders, ['comic']);
  for (const [found, mono] of [[true, false], [true, null], [false, true]]) { w = classifyWorld({ found, mono, reply: { manga: 'no', layoutSet: false, layout: 'single-fit' } }); await w.run(); assert.equal(w.log.puts[0][1], '{"manga":false}', JSON.stringify([found, mono])); assert.equal(w.state.readerLayout, 'single-fit'); }
  w = classifyWorld({ found: null, mono: true }); await w.run(); assert.deepEqual(w.log.puts, [], 'no verdict on the panels (not looked at): nothing is decided');
  for (const book of [{ manga: 'yes' }, { manga: 'no' }, { remote: true }]) { w = classifyWorld({ found: true, mono: true, book }); await w.run(); assert.deepEqual(w.log.puts, [], JSON.stringify(book) + ': never asked again'); }
  w = classifyWorld({ found: true, mono: true, changed: true }); await w.run(); assert.equal(w.state.readerLayout, 'single-fit', 'the person changed the orientation meanwhile');
  w = classifyWorld({ found: true, mono: true, reply: { manga: 'yes', layoutSet: true, layout: 'single-height' } }); await w.run(); assert.equal(w.state.readerLayout, 'manga-single-fit', 'an orientation somebody chose keeps its fit: Manga mode turns it into its Manga twin');
  assert.ok(reader.includes('syncNextBookButton();}void classifyBook(book,generation);'));
});

test('the Manga button (1.9.27): under the list, five chevrons, twins for every one-page/two-page/animation orientation, the person\'s word is kept', () => {
  const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
  assert.ok(/<div class="reader-layout-box"><select class="reader-layout" id="reader-layout"[^>]*>[\s\S]*?<\/select><button type="button" class="reader-button reader-manga" id="reader-manga"[^>]*><svg[^>]*>(<path [^>]*\/>){5}<\/svg><\/button><\/div>/.test(html), 'directly under the list, the icon alone (1.9.28)');
  assert.ok(reader.includes("const MANGA_TWIN={'single-fit':'manga-single-fit','single-height':'manga-single-height','single-width':'manga-single-width','spread':'manga','spread-offset':'manga-offset','reading-mode':'manga-reading-mode'};"));
  assert.ok(reader.includes("$('reader-manga').addEventListener('click',toggleMangaMode);") && reader.includes('body:JSON.stringify({manga,manual:true})'));
  assert.ok(reader.includes("if(book.manga==='yes'&&book.layoutSet!==true&&!isManga()&&mangaTwin(readerLayout))readerLayout=mangaTwin(readerLayout);"), 'a Manga book that nobody chose an orientation for opens with Manga mode on; one that was chosen (here, or on the other computer) opens as chosen (1.9.50)');
  const w = routeWorld({ id: 'x', layout: 'single-fit', layoutSet: true, manga: 'yes' }); assert.equal(w.call({ manga: false, manual: true }).body.manga, 'no', 'the person\'s word wins over what was found'); assert.equal(w.call({ manga: true }).body.manga, 'no', 'detection does not undo it');
});

test('Settings > Library: a default for new Manga books (1.9.29), listing only Manga orientations; the regular default lists only the others; both saved with the library', () => {
  const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8');
  const select = id => { const a = html.indexOf('<select id="' + id + '">'); return [...html.slice(a, html.indexOf('</select>', a)).matchAll(/value="([^"]+)"/g)].map(match => match[1]); };
  assert.deepEqual(select('default-reading-layout'), ['single-fit', 'single-height', 'single-width', 'spread', 'spread-offset', 'reading-mode']);
  assert.deepEqual(select('default-manga-layout'), ['manga-single-fit', 'manga-single-height', 'manga-single-width', 'manga', 'manga-offset', 'manga-reading-mode']);
  assert.ok(html.indexOf('Default Reading Orientation for New Books<select id="default-reading-layout">') < html.indexOf('Default Reading Orientation for New Manga Books<select id="default-manga-layout">') && html.indexOf('</select></label><label>Default Reading Orientation for New Manga Books') > 0, 'directly beneath the other one');
  assert.ok(main.includes("|| nextDefaultLayout.startsWith('manga')") && main.includes("!defaultLayoutChoices.has(nextMangaLayout) || !nextMangaLayout.startsWith('manga')"), 'the server keeps each default to its kind');
  assert.ok(main.includes("return root ? (book.manga === 'yes' && !isMangaPath(root, folder) ? defaultMangaLayout : bookDefaultLayout(root, folder)) : defaultReadingLayout; }"), 'a profile that has not chosen gets the Manga default for a book found to be Manga');
  assert.ok(main.includes("(isMangaPath(root, folder) ? defaultMangaLayout : defaultReadingLayout)") && main.includes('b.layout = defaultMangaLayout;'), 'a Manga folder, and a book found to be Manga, follow it');
  assert.ok(src.includes("defaultMangaLayout:settingsDraftMangaLayout})") && src.includes("$('default-manga-layout').value=settingsDraftMangaLayout;") && src.includes("settingsDraftMangaLayout!==state.defaultMangaLayout"), 'the page sends it, shows it, and counts a change of it');
});
