// Run with: node --test
// Summaries in the reader: the ⓘ directly to the right of the title with its three choices, the five-second warning
// for a book without sections or chapters, the pages a chapter or section runs over, how the summary is laid out,
// and the Application tab's download and delete of the local language model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pageRangeFor, pagesLabel, summaryTitle, summaryHtml, roughWordCount, paragraphsFromLines } from '../src/renderer/summary-text.js';
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md'), pkg = JSON.parse(read('../package.json'));

test('the ⓘ (an i in a circle) sits directly to the right of the title, and opens a menu of Summarize Page, Section and Chapter, in that order', () => {
  const row = html.slice(html.indexOf('<div class="reader-title-row">'), html.indexOf('<div class="reader-chapter"'));
  assert.ok(row.indexOf('id="reader-title"') < row.indexOf('id="reader-info"'), 'title first, then the button');
  assert.match(row, /<div class="reader-title" id="reader-title">Reading<\/div><div class="reader-info-stack"><button class="reader-info" id="reader-info" type="button"[^>]*aria-haspopup="menu"/, 'nothing between the title and the button (the button is the top of the stack that the download button of Export Text hangs under)');
  assert.match(row, /<circle cx="12" cy="12" r="9.4" fill="none" stroke="currentColor"/, 'the circle'); assert.match(row, /<circle cx="12" cy="7.7" r="1.3" fill="currentColor"\/><path d="M10.3 10.7h2.4v5.6h1.6"/, 'the i: its dot and its stem');
  const items = [...row.matchAll(/data-summary="(\w+)">([^<]+)</g)].map(m => [m[1], m[2]]);
  assert.deepEqual(items, [['page', 'Summarize Page'], ['section', 'Summarize Section'], ['chapter', 'Summarize Chapter']]);
  assert.match(css, /\.reader-title-row\{display:flex;align-items:center;gap:6px/);
  assert.ok(reader.includes("$('reader-info').onclick=event=>{event.stopPropagation();showSummaryMenu(!summaryMenuOpen());};"), 'a click opens and closes the menu');
  assert.ok(reader.includes("void summarize(button.dataset.summary)"), 'each choice starts its summary');
  assert.ok(reader.includes("function syncSummaryButton(){$('reader-info').hidden=!SUMMARIES_LOCAL||!currentBook;syncExportButton();}"), 'shown on this computer, with a book open (and the download button of Export Text with it, when there is a file)');
});

test('a book without sections or chapters: a pop-up warning with the given words, gone after five seconds', () => {
  assert.ok(reader.includes("const SUMMARIES_LOCAL=['127.0.0.1','localhost','::1'].includes(location.hostname),WARNING_MS=5000"), 'five seconds');
  assert.ok(reader.includes("if(kind==='section'&&!readerSections.length){readerWarning('This book does not have sections.');return;}"));
  assert.ok(reader.includes("if(kind==='chapter'&&!readerChapters.length){readerWarning('This book does not have chapters.');return;}"));
  assert.ok(reader.includes("warningTimer=sticky?0:setTimeout(hideReaderWarning,WARNING_MS)"), 'the pop-up is put away by itself (unless it is the note of something that takes a while: Export Text)');
  assert.match(html, /<div class="reader-warning" id="reader-warning" role="alert" hidden><\/div>/);
});

test('the pages of a chapter or a section: from where it begins to just before the next one; the next chapter bounds a section', () => {
  const chapters = [{ label: 'One', page: 5 }, { label: 'Two', page: 20 }, { label: 'Three', page: 40 }];
  const sections = [{ label: 'One A', page: 5 }, { label: 'One B', page: 12 }, { label: 'Two A', page: 25 }];
  assert.deepEqual(pageRangeFor('chapter', chapters, sections, 7, 60), { from: 5, to: 19, label: 'One' });
  assert.deepEqual(pageRangeFor('chapter', chapters, sections, 40, 60), { from: 40, to: 60, label: 'Three' }, 'the last chapter runs to the end');
  assert.deepEqual(pageRangeFor('chapter', chapters, sections, 2, 60), { from: 1, to: 4, label: 'the pages before the first chapter' });
  assert.deepEqual(pageRangeFor('section', chapters, sections, 7, 60), { from: 5, to: 11, label: 'One A' });
  assert.deepEqual(pageRangeFor('section', chapters, sections, 15, 60), { from: 12, to: 19, label: 'One B' }, 'bounded by chapter Two');
  assert.deepEqual(pageRangeFor('section', chapters, sections, 30, 60), { from: 25, to: 39, label: 'Two A' });
  assert.deepEqual(pageRangeFor('section', chapters, sections, 22, 60), { from: 20, to: 24, label: 'the start of Two' }, 'before the chapter’s first section');
  assert.equal(pageRangeFor('chapter', [], [], 3, 60), null); assert.equal(pageRangeFor('section', chapters, [], 3, 60), null);
  assert.equal(pagesLabel(3, 3), 'page 3'); assert.equal(pagesLabel(3, 4, page => 'p' + page), 'pages p3–p4');
  assert.equal(summaryTitle('chapter', 'One'), 'Summary of the Chapter "One"'); assert.equal(summaryTitle('section', 'One A'), 'Summary of the Section "One A"');
  assert.equal(summaryTitle('page', 'pages 3–4'), 'Summary of pages 3–4'); assert.equal(summaryTitle('chapter', 'the pages before the first chapter'), 'Summary of the pages before the first chapter');
});

test('"Summarize Page" takes every page on screen: both pages of a two-page or Manga layout', () => {
  assert.ok(reader.includes("if(kind==='page'){const {first,last}=visiblePageRange(),pages=pageList(first,last),kindOf=pages.length>1?'pages':'page';"), 'the visible range, which is the spread in a two-page layout');
  assert.ok(reader.includes("if(rendition&&epub)return {kind:'page',label:'this page',text:epubVisibleText()};"), 'an EPUB: what is on screen');
  assert.ok(reader.includes("if(foliateReader)return {kind:'page',label:'this page',text:foliateVisibleText()};"), 'a MOBI, AZW3, FB2 or KEPUB: what is on screen');
  assert.ok(reader.includes("const read=await ocrPdfPage(page);if(roughWordCount(read)>=roughWordCount(text))text=read;") && reader.includes("recognizeCanvas(canvas,{mode:'auto'})"), 'a scanned PDF page is read by the text recognizer (and a page with a few real words in its text layer keeps them unless the recognizer finds at least as many)');
  assert.ok(reader.includes("const text=await comicPageLettering(number-1,isManga(),()=>run===summaryRun);") && reader.includes("async function comicPagesText(pages,run)"), 'a comic page’s lettering too');
});

test('the summary is laid out as a paragraph, the heading and a list, with the text escaped; the word count tells a page from a picture', () => {
  assert.equal(summaryHtml('General <b>ideas</b>.\n\nImportant takeaways:\n- one & two\n- three'), '<p>General &lt;b&gt;ideas&lt;/b&gt;.</p><h4>Important takeaways:</h4><ul><li>one &amp; two</li><li>three</li></ul>');
  assert.equal(summaryHtml('1. first\n2) second'), '<ul><li>first</li><li>second</li></ul>');
  assert.equal(summaryHtml(''), '');
  assert.equal(roughWordCount('A page of text, 12 words or so, is a page.'), 9); assert.equal(roughWordCount('…'), 0);
  assert.equal(paragraphsFromLines([{ words: [{ text: 'One' }, { text: 'two' }], paragraph: 0 }, { words: [{ text: 'three' }], paragraph: 0 }, { words: [{ text: 'Four' }], paragraph: 1 }]), 'One two three\n\nFour');
});

test('the summary dialog: its title, where it is, its stage while it is made, the text, a note when the key sentences stood in for the model, Copy and Close', () => {
  const dialog = html.slice(html.indexOf('id="summary-backdrop"'), html.indexOf('id="ink-dialog"'));
  for (const piece of ['id="summary-title"', 'id="summary-where"', 'id="summary-status" role="status"', 'id="summary-body"', 'id="summary-note"', 'id="summary-copy"', 'id="summary-done"', 'id="summary-close"']) assert.ok(dialog.includes(piece), piece);
  assert.ok(reader.includes("return job.model?'':'Key sentences of the text. Download the local language model (Settings > Application) for a written summary.';}"), 'the note when the key sentences stood in for the model (summaryNote, 1.8.88)');
  assert.ok(reader.includes("setSummaryStatus(job.stage||'Summarizing…',true);if(job.text)renderSummary(job.text);"), 'the stage and the text as it is written');
  assert.ok(reader.includes("if(summaryDialogOpen()){if(event.key==='Escape'){event.preventDefault();closeSummaryDialog();}return;}"), 'Esc closes it');
  assert.ok(reader.includes("fetch('/api/summary/'+encodeURIComponent(id),{method:'DELETE'})"), 'closing it while the summary is being made stops the model');
  assert.ok(reader.includes("closeSummaryDialog(true);showSummaryMenu(false);hideReaderWarning();readerOutlineRows=[];"), 'all put away when the book closes');
});

test('the main process: summaries are jobs on this computer (and for connected ones, 1.8.88); the model is downloaded, cancelled and deleted here only; the text of a whole chapter fits', () => {
  for (const route of ["web.post('/api/model/download'", "web.post('/api/model/download/cancel'", "web.delete('/api/model'"]) {
    const at = main.indexOf(route); assert.ok(at > 0, route); assert.ok(/if \(!localRequest\(req\)\) return res\.status\(403\)/.test(main.slice(at, at + 260)), route + ' is for this computer only');
  }
  for (const route of ["web.get('/api/model/status'", "web.post('/api/summary'", "web.get('/api/summary/:id'", "web.delete('/api/summary/:id'"]) {
    const at = main.indexOf(route); assert.ok(at > 0, route); assert.ok(!/if \(!localRequest\(req\)\) return res\.status\(403\)/.test(main.slice(at, at + 260)), route + ' serves a connected computer too (through the access gate)');
  }
  assert.ok(main.includes("(method === 'POST' && (req.path === '/api/scan' || req.path === '/api/profiles' || req.path === '/api/summary' || req.path === '/api/lexicon/sync'))") && main.includes("(method === 'DELETE' && /^\\/api\\/summary\\/j[0-9a-f]+$/.test(req.path))"), 'the access gate lets a connected computer ask for a summary and stop one, with its session');
  assert.ok(main.includes("web.use('/api/summary', express.json({ limit: '24mb' }));"));
  assert.ok(main.includes("const summaryService = createSummaryService({ dir: path.join(app.getPath('userData'), 'models')"), 'the model lives in Leaf’s data folder');
  assert.ok(main.includes("summaryService.dispose().catch(() => {});"), 'the model is let go when Leaf quits');
  assert.equal(pkg.dependencies['node-llama-cpp'], '3.22.1');
  assert.equal(pkg.dependencies['@node-llama-cpp/win-x64'], '3.22.1', 'the Windows processor build is a dependency of its own, so that it is installed and packed (pnpm does not hoist the runtime’s optional builds)');
  assert.equal(pkg.dependencies['@node-llama-cpp/win-x64-vulkan'], '3.22.1', 'and the Vulkan build, for the graphics card');
  assert.ok(['node_modules/node-llama-cpp/**', 'node_modules/@node-llama-cpp/**'].every(entry => pkg.build.asarUnpack.includes(entry)), 'the native runtime is unpacked beside the asar (other things that must be real files, such as the RAR worker, are unpacked too)');
  assert.ok(pkg.build.files.includes('!node_modules/@node-llama-cpp/win-x64-cuda/**') && pkg.build.files.includes('!node_modules/@node-llama-cpp/win-x64-cuda-ext/**') && pkg.build.files.includes('!node_modules/node-llama-cpp/llama/gitRelease.bundle') && !pkg.build.files.some(entry => /^!node_modules\/@node-llama-cpp\/win-x64(?:-vulkan)?\/\*\*$/.test(entry)), 'the Windows CPU and Vulkan binaries ship, the CUDA builds and sources do not');
  assert.equal(pkg.build.npmRebuild, false);
});

test('1.8.88: the model on the graphics card by choice, summaries remembered with their book, and a host’s book summarized by the host with the summary handed over', () => {
  assert.ok(main.includes("useGpu: () => useGpu && (!gpuInfo || gpuInfo.available),\n  remember: async (bookId, hash, record) => { const { store, id } = summaryStoreFor(bookId); await store.putBlob(id, 'summary', hash, Buffer.from(JSON.stringify(record)), 'json'); },"), 'the service follows the GPU box and keeps summaries in the findings store');
  assert.ok(main.includes("const summaryStoreFor = bookId => { const hostId = hostConn.hostIdOf(bookId); return hostId ? { store: downloaded, id: hostId } : { store: findings, id: String(bookId) }; };"), 'a host book’s summaries go to the downloaded folder, this computer’s own to its findings');
  assert.ok(main.includes("summaryService.gpuChanged().catch(() => {});"), 'the model loads again the other way when the box changes');
  assert.ok(main.includes("if (bookId && localRequest(req) && hostConn.hostIdOf(bookId)) { const fromHost = await startHostSummary(request); if (fromHost) return res.json(fromHost); }\n      res.json(summaryService.summarize(request));"), 'a host book is asked of the host first, this computer second');
  assert.ok(main.includes("if (await summaryKept(request.bookId, request.kind, request.text)) return null;"), 'a summary handed over before is not asked for again');
  assert.ok(main.includes("if (summaryService.status().downloaded && (await hostHasModel()) === false) return null;"), 'a host without the model does not stand in for a model here');
  assert.ok(main.includes("await hostConn.bytesCall('POST', '/api/summary', Buffer.from(JSON.stringify({ ...request, bookId: hostId })), 'application/json'"), 'the host is asked with its own id of the book');
  assert.ok(main.includes("const local = summaryService.summarize(entry.request); entry.local = local.id;\n    return { ...local, id, host: false };"), 'a host lost midway: the summary is made here under the same id');
  assert.ok(main.includes("if (method === 'GET' && job.status === 'done' && job.model === true && job.text) { const hostId = hostConn.hostIdOf(entry.request.bookId); if (hostId) await downloaded.putBlob(hostId, 'summary', summaryService.hash(entry.request.kind, entry.request.text)"), 'what the host’s model wrote is kept in the downloaded folder');
  assert.ok(main.includes("hostSummaries.has(req.params.id) && localRequest(req) ? await hostSummaryJob(req.params.id, 'GET') : summaryService.job(req.params.id)") && main.includes("hostSummaries.has(req.params.id) && localRequest(req) ? await hostSummaryJob(req.params.id, 'DELETE') : summaryService.cancelJob(req.params.id)"), 'the host’s job is followed and stopped through the same routes');
  assert.ok(reader.includes("title:currentBook.title||currentBook.filename||'',bookId:currentBook.id})"), 'the reader says which book the text is from');
  assert.ok(reader.includes("$('summary-note').hidden=job.model&&!job.host;$('summary-note').textContent=summaryNote(job);") && reader.includes("function summaryNote(job){if(job.host)return job.model?'Written by the language model of the computer that shares this library'"), 'the dialog says when the host wrote the summary');
  assert.ok(src.includes("'; it is loaded in memory right now, on '+(status.engine&&status.engine!=='cpu'?'the graphics card ('+status.engine.toUpperCase()+')':'the processor')"), 'Settings says which engine the model is on');
  assert.ok(html.includes('<span>Use the Graphics Card (GPU) for Coloring, Panel Finding, Contents Finding and Summaries</span>'));
  assert.match(readme, /Summaries on the graphics card, and by the host \(1\.8\.88\)/);
});

test('Settings > Application: the model block with Download, Cancel and Delete, and the state read from the main process', () => {
  const application = html.slice(html.indexOf('id="settings-panel-application"'), html.indexOf('id="settings-panel-metadata"'));
  assert.ok(application.indexOf('id="start-on-login"') < application.indexOf('id="settings-model"'), 'under Start Leaf on Startup');
  assert.match(application, /<button type="button" class="btn small" id="model-download">Download Local Language Model<\/button>/);
  assert.match(application, /<button type="button" class="btn small secondary" id="model-delete" hidden>Delete Local Language Model<\/button>/);
  assert.ok(application.includes('id="model-cancel" hidden>Cancel Download</button>') && application.includes('id="settings-model-status"') && application.includes('id="settings-model-progress"'));
  assert.ok(src.includes("$('model-download').hidden=Boolean(status.downloading||status.downloaded);$('model-cancel').hidden=!status.downloading;$('model-delete').hidden=!status.downloaded||Boolean(status.downloading);"), 'one of the buttons at a time');
  assert.ok(src.includes("$('model-download').onclick=downloadModel;$('model-cancel').onclick=cancelModelDownload;$('model-delete').onclick=deleteModel;"));
  assert.ok(src.includes("function openLibrarySettings(){resetLibraryDraft();refreshModelStatus();"), 'read when Settings opens');
  assert.ok(src.includes("button.textContent='Click Again to Delete the Model'"), 'deleting asks twice');
  assert.match(readme, /Summarize Page/); assert.match(readme, /local language model/);
});
