// Run with: node --test
// A downloaded copy and the host's book kept in step (1.8.41): whenever this computer connects to the host (and while it stays connected), the page, the
// page layout and the text font and size go to the side that read last; the annotations of a text book are made one list on both sides; and the pen copy
// written here of a PDF is sent to the host, which writes it over the marked up copy it has (or makes one). copy-sync.cjs decides, main.cjs does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sync = require('../src/main/copy-sync.cjs');
const readState = require('../src/main/read-state.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
const conn = fs.readFileSync(new URL('../src/main/host-connection.cjs', import.meta.url), 'utf8');
const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');

test('the host\'s book that stands for a downloaded one: the book itself, else the copy that stands in for it on the host', () => {
  const list = [{ hostId: 'aa', id: 'haa' }, { hostId: 'bb', id: 'hbb', standsFor: 'cc' }];
  assert.equal(sync.hostBookFor(list, 'aa').id, 'haa'); assert.equal(sync.hostBookFor(list, 'cc').id, 'hbb', 'the original is hidden behind its copy on the host'); assert.equal(sync.hostBookFor(list, 'zz'), null); assert.equal(sync.hostBookFor(null, 'aa'), null);
});

test('the page goes to the side that read last; a read mark set by hand (no time of its own) goes from here when it differs', () => {
  assert.equal(sync.progressAction({ progress: { value: .5, updatedAt: 200 } }, { progress: { value: .2, updatedAt: 100 } }), 'push');
  assert.equal(sync.progressAction({ progress: { value: .5, updatedAt: 100 } }, { progress: { value: .7, updatedAt: 200 } }), 'pull');
  assert.equal(sync.progressAction({ progress: { value: .5, updatedAt: 100 } }, { progress: { value: .5, updatedAt: 100 } }), null, 'in step');
  assert.equal(sync.progressAction({ progress: { value: .5, updatedAt: 100, read: true } }, { progress: { value: .5, updatedAt: 100 } }), 'push', 'marked read here');
  assert.equal(sync.progressAction({}, {}), null); assert.equal(sync.progressAction({ progress: { value: 0 } }, { progress: { value: .3, updatedAt: 5 } }), 'pull', 'never read here');
});

test('the layout and the text font and size: the side that set them last; set at the same time, this computer\'s when it chose one', () => {
  assert.equal(sync.layoutAction({ layout: 'spread', layoutAt: 50, layoutSet: true }, { layout: 'single-height', layoutAt: 10 }), 'push');
  assert.equal(sync.layoutAction({ layout: 'spread', layoutAt: 10 }, { layout: 'single-height', layoutAt: 50 }), 'pull');
  assert.equal(sync.layoutAction({ layout: 'spread' }, { layout: 'spread', layoutAt: 50 }), null, 'the same');
  assert.equal(sync.layoutAction({ layout: 'spread', layoutSet: true }, { layout: 'single-height' }), 'push', 'from before the times were kept: the one chosen by hand');
  assert.equal(sync.layoutAction({ layout: 'spread' }, { layout: 'single-height', layoutSet: true }), 'pull'); assert.equal(sync.layoutAction({ layout: 'spread' }, { layout: 'single-height' }), null, 'neither chose: the defaults stay');
  assert.equal(sync.textAction({ text: { font: 'Arial', size: 120, updatedAt: 9 } }, { text: { font: 'Georgia', size: 100, updatedAt: 5 } }), 'push');
  assert.equal(sync.textAction({ text: { font: 'Arial', size: 120, updatedAt: 5 } }, { text: { font: 'Georgia', size: 100, updatedAt: 9 } }), 'pull');
  assert.equal(sync.textAction({ text: { font: 'Arial', size: 120, updatedAt: 5 } }, { text: { font: 'Arial', size: 120, updatedAt: 9 } }), null, 'the same font and size: nothing, whatever the times');
  assert.equal(sync.textAction({ text: { font: 'Arial', size: 120 } }, {}), 'push', 'only this side has a choice'); assert.equal(sync.textAction({}, { text: { font: 'Arial', size: 120 } }), 'pull'); assert.equal(sync.textAction({}, {}), null);
});

test('annotations: the two lists made one, the one changed last kept, and each side told what it lacks; a PDF has none', () => {
  const a1 = { id: 'a', locator: 'cfi(1)', engine: 'epub', color: 'teal', note: '', createdAt: 10, updatedAt: 10 }, a2 = { ...a1, color: 'purple', note: 'later', updatedAt: 30 }, b = { id: 'b', locator: 'cfi(2)', engine: 'epub', color: 'green', note: '', createdAt: 20, updatedAt: 20 };
  const merged = sync.mergeAnnotations([a1, b], [a2]); assert.deepEqual(merged, [a2, b], 'the newer colour and note, in the order made');
  const both = sync.annotationsAction({ format: 'EPUB', annotations: [a2] }, { annotations: [a1, b] }); assert.equal(both.push, true, 'the host lacks the change'); assert.equal(both.pull, true, 'this side lacks b'); assert.deepEqual(both.merged, [a2, b]);
  const same = sync.annotationsAction({ format: 'EPUB', annotations: [a2, b] }, { annotations: [b, a2] }); assert.equal(same.push, false); assert.equal(same.pull, false);
  const pdf = sync.annotationsAction({ format: 'PDF', annotations: [] }, { annotations: [a1] }); assert.equal(pdf.pull, true, 'a PDF has annotations too since 1.9.51: the host\'s come to this side'); assert.equal(sync.annotationsAction({ format: 'CBZ', annotations: [] }, { annotations: [a1] }), null, 'a comic has none');
  assert.deepEqual(sync.mergeAnnotations([{ locator: 'x', engine: 'epub', updatedAt: 1 }], [{ locator: 'x', engine: 'epub', updatedAt: 2, note: 'n' }]), [{ locator: 'x', engine: 'epub', updatedAt: 2, note: 'n' }], 'from before ids: by locator');
  assert.deepEqual(sync.mergeAnnotations([null, { id: 'q' }], undefined), [], 'what is no annotation is dropped');
});

test('the pen copy goes to the host when written since it was last sent, unless the host wrote its own copy later', () => {
  assert.equal(sync.penCopyAction(5000, 0, null), 'push', 'never sent');
  assert.equal(sync.penCopyAction(5000, 5000, null), null, 'sent as it is');
  assert.equal(sync.penCopyAction(9000, 5000, { modified: 4000 }), 'push', 'written here since');
  assert.equal(sync.penCopyAction(9000, 5000, { modified: 20000 }), null, 'the host\'s copy is newer: not written over');
  assert.equal(sync.penCopyAction(0, 0, null), null); assert.equal(sync.penCopyAction(NaN, 0, null), null);
});

// ---- the doing, run for real with stand-ins for the books, the files and the host
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' exists');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
}
function world({ catalog, hostList, hostName = 'Host', answers = {}, hearts = true }) {
  const calls = [], log = { persisted: 0, notified: 0, kept: [] };
  const hostConn = {
    publicState: () => ({ status: 'connected', name: hostName }), list: () => hostList, supportsFavorites: () => hearts,
    async bookCall(method, route, body) { if (method === 'GET') { const cached = hostList.find(book => route === '/api/book/' + book.hostId); return cached ? { status: 200, json: { ...cached } } : { status: 404, json: null }; } calls.push([method, route, body]); const answer = answers[route]?.(body) || { status: 200, json: {} }; const hostId = /\/api\/book\/([a-z0-9]+)\//.exec(route)?.[1], cached = hostList.find(book => book.hostId === hostId); if (cached && answer.json) for (const key of ['progress', 'layout', 'layoutAt', 'text', 'annotations', 'favorite', 'favoriteAt', 'lastOpenedAt']) if (answer.json[key] !== undefined) cached[key] = answer.json[key]; if (cached && route.endsWith('/annotations')) cached.annotations = body.annotations; return answer; },   // (the real connection notes the host's answer in its list, as noteBook does)
    async uploadFile(file, route, type) { calls.push(['UPLOAD', route, path.basename(file), type]); return answers[route]?.() || { status: 200, json: { ok: true, replaced: true, id: 'cc' } }; },
  };
  const code = "const copyOfThisHost = copy => Boolean(copy.downloadedFrom && copy.downloadedFrom.id && String(copy.downloadedFrom.name || '') === hostName);\nlet copySyncTimer = null, copySyncRunning = null, copySyncAgain = false, profileSpan = null;\nconst pullMetadata = async () => false, pushMetadata = async () => false;\nfunction scheduleCopySync() {}\n" + ['markedUpStandIn', 'copyFamily', 'downloadedOriginalOf', 'localStandIn', 'syncDownloadedCopies'].map(functionSource).join('\n') + '\nreturn { syncDownloadedCopies, downloadedOriginalOf, localStandIn, copyFamily };';
  const api = new Function('catalog', 'hostConn', 'hostName', 'copySync', 'readState', 'readingLayouts', 'fileMayExist', 'keepAnnotationCopies', 'persist', 'notifyLibraryChanged', 'fsp', 'path', 'console', 'bookMetadata', 'annotationCopies', code)(
    catalog, hostConn, hostName, sync, readState, new Set(['single-height', 'spread', 'manga']), file => catalog.some(book => book.path === file) || /\.pdf$/.test(file), async book => { log.kept.push(book.id); }, () => { log.persisted++; }, () => { log.notified++; }, { stat: async file => ({ mtimeMs: Number(/mtime-(\d+)/.exec(file)?.[1]) || 0 }) }, path, { warn() {} }, require('../src/main/book-metadata.cjs'), require('../src/main/annotation-copies.cjs'));
  return { ...api, calls, log };
}
const downloaded = (file, extra = {}) => ({ id: 'id:' + file, path: file, filename: path.basename(file), format: path.extname(file).slice(1).toUpperCase(), downloadedFrom: { id: 'aa', name: 'Host' }, ...extra });

test('the page, layout and text go to the side that read last, and what the host sends back is kept here with its times; the annotations are made one list', async () => {
  const copy = downloaded('/lib/Downloaded from Host/Dune.epub', { progress: { value: .6, updatedAt: 300 }, layout: 'spread', layoutSet: true, layoutAt: 50, text: { font: 'Arial', size: 120, updatedAt: 60 }, annotations: [{ id: 'a', locator: 'cfi(1)', engine: 'epub', color: 'teal', note: '', createdAt: 1, updatedAt: 1 }] });
  const host = { id: 'haa', hostId: 'aa', progress: { value: .2, updatedAt: 100 }, layout: 'single-height', layoutAt: 90, text: { font: 'Georgia', size: 100, updatedAt: 50 }, annotations: [{ id: 'b', locator: 'cfi(2)', engine: 'epub', color: 'green', note: 'host', createdAt: 2, updatedAt: 2 }] };
  const w = world({ catalog: [copy], hostList: [host], answers: { '/api/book/aa/progress': body => ({ status: 200, json: { id: 'haa', progress: { ...body, updatedAt: 777 } } }), '/api/book/aa/text': body => ({ status: 200, json: { id: 'haa', text: { ...body, updatedAt: 888 } } }) } });
  await w.syncDownloadedCopies();
  assert.deepEqual(w.calls.map(call => call.slice(0, 2)), [['POST', '/api/book/aa/progress'], ['PUT', '/api/book/aa/text'], ['PUT', '/api/book/aa/annotations']], 'the page and the text went (this side read last), the layout did not (the host chose later), the annotations went as one list');
  assert.equal(copy.progress.updatedAt, 777, 'the host\'s time is kept here, so the two agree from now on'); assert.equal(copy.text.updatedAt, 888);
  assert.equal(copy.layout, 'single-height'); assert.equal(copy.layoutAt, 90, 'the host\'s layout came here');
  assert.deepEqual(w.calls[2][2].annotations.map(item => item.id), ['a', 'b']); assert.deepEqual(copy.annotations.map(item => item.id), ['a', 'b'], 'and here too'); assert.deepEqual(w.log.kept, [copy.id], 'the copy of this computer is written again');
  assert.equal(w.log.persisted, 1); assert.equal(w.log.notified, 1);
});

test('the heart goes to the side that gave or took it back last (the times are kept: here too), a heart is never lost when neither has a time, a family of copies has one heart, and a host that keeps no hearts is not asked', async () => {
  const heart = (mine, theirs, extra = {}, answers = {}, hearts = true) => { const copy = downloaded('/lib/Downloaded from Host/Dune.pdf', { favorite: mine.favorite, favoriteAt: mine.at, ...extra }), host = { id: 'haa', hostId: 'aa', favorite: theirs.favorite, favoriteAt: theirs.at }; return { copy, host, w: world({ catalog: [copy], hostList: [host], answers, hearts }) }; };
  const sent = heart({ favorite: true, at: 900 }, { favorite: false, at: 100 }, {}, { '/api/book/aa/favorite': body => ({ status: 200, json: { id: 'haa', favorite: body.favorite, favoriteAt: body.at } }) }); await sent.w.syncDownloadedCopies();
  assert.deepEqual(sent.w.calls, [['POST', '/api/book/aa/favorite', { favorite: true, at: 900 }]], 'the heart given here later is given to the host, with its time'); assert.equal(sent.copy.favoriteAt, 900); assert.equal(sent.host.favorite, true);
  const took = heart({ favorite: false, at: 950 }, { favorite: true, at: 100 }, {}, { '/api/book/aa/favorite': body => ({ status: 200, json: { id: 'haa', favorite: body.favorite, favoriteAt: body.at } }) }); await took.w.syncDownloadedCopies();
  assert.deepEqual(took.w.calls.map(call => call[2]), [{ favorite: false, at: 950 }], 'a heart taken back here later is taken back there');
  const pulled = heart({ favorite: false, at: 100 }, { favorite: true, at: 700 }); await pulled.w.syncDownloadedCopies();
  assert.deepEqual(pulled.w.calls, [], 'nothing is sent'); assert.equal(pulled.copy.favorite, true, 'the host gave it later: it comes here'); assert.equal(pulled.copy.favoriteAt, 700);
  const untimed = heart({ favorite: false }, { favorite: true }); await untimed.w.syncDownloadedCopies(); assert.equal(untimed.copy.favorite, true, 'no time on either: the side that has the heart gives it (it is never lost)'); assert.deepEqual(untimed.w.calls, []);
  const ours = heart({ favorite: true }, { favorite: false }, {}, { '/api/book/aa/favorite': body => ({ status: 200, json: { id: 'haa', favorite: true, favoriteAt: 4242 } }) }); await ours.w.syncDownloadedCopies(); assert.equal(ours.w.calls.length, 1); assert.equal(Boolean(ours.w.calls[0][2].at), true, 'a heart with no time is sent with the time of now'); assert.equal(ours.copy.favoriteAt, 4242, 'and the host\'s time is kept');
  const same = heart({ favorite: true, at: 5 }, { favorite: true, at: 9 }); await same.w.syncDownloadedCopies(); assert.deepEqual(same.w.calls, [], 'the same heart: nothing to say');
  const family = downloaded('/lib/Downloaded from Host/Dune.pdf', { favorite: false, markedUpCopies: ['/lib/Downloaded from Host/Dune (with pen markings).pdf'] }), pen = { id: 'id:pen', path: '/lib/Downloaded from Host/Dune (with pen markings).pdf', filename: 'Dune (with pen markings).pdf', format: 'PDF', markedUpFrom: family.path, downloaded: true, favorite: true, favoriteAt: 800 };
  const together = world({ catalog: [family, pen], hostList: [{ id: 'haa', hostId: 'aa', favorite: false, favoriteAt: 10 }], answers: { '/api/book/aa/favorite': body => ({ status: 200, json: { id: 'haa', favorite: body.favorite, favoriteAt: body.at } }) } }); await together.syncDownloadedCopies();
  assert.equal(together.calls.filter(call => call[1] === '/api/book/aa/favorite').length, 1, 'the copy that is read stands for the book: its heart goes'); assert.deepEqual([family.favorite, pen.favorite, family.favoriteAt], [true, true, 800], 'and the original has it too');
  const old = heart({ favorite: true, at: 900 }, { favorite: false, at: 100 }, {}, {}, false); await old.w.syncDownloadedCopies(); assert.deepEqual(old.w.calls, [], 'a host that keeps no hearts (an older Leaf) is not asked for any'); assert.equal(old.copy.favorite, true);
  assert.equal(sync.favoriteAction({ favorite: true, favoriteAt: 2 }, { favorite: false, favoriteAt: 1 }), 'push'); assert.equal(sync.favoriteAction({ favorite: false, favoriteAt: 1 }, { favorite: true, favoriteAt: 2 }), 'pull'); assert.equal(sync.favoriteAction({}, {}), null);
});

test('the host read later: its page comes here (to the family of a text book), and nothing is sent; a book the host no longer lists is left alone', async () => {
  const copy = downloaded('/lib/Downloaded from Host/Dune.epub', { progress: { value: .6, updatedAt: 100 }, markedUpCopies: ['/lib/Downloaded from Host/Dune (with annotations).epub'] });
  const marked = { id: 'id:marked', path: '/lib/Downloaded from Host/Dune (with annotations).epub', filename: 'Dune (with annotations).epub', format: 'EPUB', markedUpFrom: copy.path, downloaded: true, progress: { value: .6, updatedAt: 100 } };
  const gone = downloaded('/lib/Downloaded from Host/Gone.epub', { downloadedFrom: { id: 'zz', name: 'Host' }, progress: { value: .1, updatedAt: 999 } });
  const w = world({ catalog: [copy, marked, gone], hostList: [{ id: 'haa', hostId: 'aa', progress: { value: .9, updatedAt: 500, read: false } }] });
  assert.equal(w.localStandIn(copy), marked, 'the copy is the one read here'); assert.equal(w.downloadedOriginalOf(marked), copy);
  await w.syncDownloadedCopies();
  assert.deepEqual(w.calls, [], 'nothing to send');
  assert.equal(marked.progress.value, .9); assert.equal(copy.progress.value, .9, 'the whole family of a text book'); assert.equal(marked.progress.updatedAt, 500); assert.equal(marked.status, 'Reading');
  assert.equal(gone.progress.updatedAt, 999);
});

test('a PDF: the pen copy written here is sent whole, over the host\'s copy, once per writing; the host\'s copy stands for the original and its page is the one compared', async () => {
  const original = downloaded('/lib/Downloaded from Host/Atlas.pdf', { progress: { value: .1, updatedAt: 10 }, markedUpCopies: ['/lib/Downloaded from Host/Atlas (with pen markings) mtime-5000.pdf'] });
  const pen = { id: 'id:pen', path: '/lib/Downloaded from Host/Atlas (with pen markings) mtime-5000.pdf', filename: 'Atlas (with pen markings).pdf', format: 'PDF', markedUpFrom: original.path, downloaded: true, progress: { value: .4, updatedAt: 400 }, layout: 'spread', layoutSet: true, layoutAt: 400 };
  const hostCopy = { id: 'hcc', hostId: 'cc', standsFor: 'aa', progress: { value: .3, updatedAt: 300 }, layout: 'single-height', layoutAt: 1, modified: 1000 };
  const w = world({ catalog: [original, pen], hostList: [hostCopy], answers: { '/api/book/cc/progress': body => ({ status: 200, json: { id: 'hcc', progress: { ...body, updatedAt: 401 } } }), '/api/book/cc/layout': body => ({ status: 200, json: { id: 'hcc', layout: body.layout, layoutAt: 402 } }) } });
  await w.syncDownloadedCopies();
  assert.deepEqual(w.calls.map(call => call.slice(0, 2)), [['POST', '/api/book/cc/progress'], ['PUT', '/api/book/cc/layout'], ['UPLOAD', '/api/book/aa/annotated?replace=1']], 'the page and layout to the copy that stands in on the host; the file to the original, to be written over its copy');
  assert.deepEqual(w.calls[2].slice(2), ['Atlas (with pen markings) mtime-5000.pdf', 'application/pdf']);
  assert.equal(pen.progress.updatedAt, 401); assert.equal(pen.layoutAt, 402); assert.equal(original.progress.value, .1, 'a PDF\'s original keeps its own page (the copy is read on its own)');
  assert.equal(pen.hostSyncedMtime, 5000, 'remembered, so the same file is not sent again');
  w.calls.length = 0; await w.syncDownloadedCopies(); assert.deepEqual(w.calls, [], 'in step now: nothing goes');
  hostCopy.modified = 99000; pen.hostSyncedMtime = 0; await w.syncDownloadedCopies(); assert.deepEqual(w.calls, [], 'the host wrote its copy later: not written over');
});

test('wired: the routes note the time and tell the sync; the connection runs it; the host takes a copy over its own, lists what a copy stands for, and keeps the text font and size', () => {
  assert.ok(main.includes("b.layoutAt = Math.max(Date.now(), (Number(b.layoutAt) || 0) + 1); persist(false); remoteWrote(req); noteCopyChange(b, req); res.json(b); });"), 'the layout route');
  assert.ok(main.includes("web.put('/api/book/:id/text', (req, res) => {") && main.includes("b.text = { font, size, updatedAt: Math.max(Date.now(), (Number(b.text?.updatedAt) || 0) + 1) }; shareReadingState(b); persist(false); remoteWrote(req); noteCopyChange(b, req); res.json(b); });"), 'the text route');
  assert.ok(main.includes("if (!markOnly) next.updatedAt = Math.max(now, (Number(old.updatedAt) || 0) + 1);") || fs.readFileSync(new URL('../src/main/read-state.cjs', import.meta.url), 'utf8').includes("if (!markOnly) next.updatedAt = Math.max(now, (Number(old.updatedAt) || 0) + 1);"), 'a page read here is always later than the one adopted from the host');
  assert.ok(main.includes("persist(false); noteCopyChange(b, req);") && main.includes("    noteCopyChange(b, req);\n    res.json({ ...annotatedReply(), id: idFor(target) });"), 'the annotations and the pen copy tell it');
  assert.ok(main.includes("if (hostConn.publicState().status === 'connected') { scheduleCopySync(800); scheduleLexiconSync(1500); } }"), 'the connection made, or the host\'s list changed: the sync runs');
  assert.ok(main.includes("function noteCopyChange(book, req) { if (req && !localRequest(req)) return; if (!downloadedOriginalOf(book) || hostConn.publicState().status !== 'connected') return; scheduleCopySync(1500); }"), 'and soon after a change here');
  assert.ok(main.includes("if (String(req.query.replace || '') === '1' && !b.loose) {") && main.includes("try { await fsp.writeFile(temp, bytes); await fsp.rename(temp, existing.path); }"), 'the host writes the copy over the one it has');
  assert.ok(main.includes("...(root !== b ? { standsFor: root.id } : {}), ...(shown !== b ? { shownAs: shown.id } : {})"), 'the host\'s list says which book a copy stands for, and a book which copy stands in for it'); assert.ok(main.includes("web.get('/api/book/:id', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); res.json(localRequest(req) ? b : remoteBookShape(b)); });"), 'one book can be asked for, fresh'); assert.ok(conn.includes("try { o.onTick(); } catch {}") && main.includes("onTick: () => { if (hostConn.publicState().status === 'connected' && catalog.some(copyOfThisHost)) scheduleCopySync(0); try { if (hostConn.publicState().status === 'connected') scheduleLexiconSync(0); } catch {} },"), 'and the sync runs with every round of the connection');
  assert.ok(main.includes("allowedWrite = /^\\/api\\/book\\/[a-f0-9]+\\/(?:open|progress|layout|text|page-count|annotations|read-time|annotated|metadata|favorite|colorize|colorize-page|colorize-book)$/") && main.includes("layout: ['PUT'], text: ['PUT'],"), 'a client may send the text font and size, of a streamed book too');
  assert.ok(main.includes("...(Number(old?.layoutAt) > 0 ? { layoutAt: Number(old.layoutAt) } : {}), ...(typeof old?.colorize === 'boolean' ? { colorize: old.colorize, colorizeAt: Number(old.colorizeAt) || 0 } : {}), ...(old?.text && typeof old.text === 'object' ? { text: old.text } : {}), ...(Number(old?.hostSyncedMtime) > 0 ? { hostSyncedMtime: Number(old.hostSyncedMtime) } : {})"), 'a scan keeps the times, the text and the paintbrush');
  assert.ok(conn.includes('async uploadFile(filePath, hostPath, contentType) {'), 'the connection sends a file');
  const readme = fs.readFileSync(new URL('../docs/DETAILS.md', import.meta.url), 'utf8'); assert.ok(readme.includes('A downloaded copy kept in step with the host (1.8.41).') && readme.includes('writes them over the marked up copy it already has of the book (or makes one)'), 'the README says it');
  assert.ok(reader.includes("const kept=currentBook?.text;return kept&&typeof kept==='object'&&(kept.font||kept.size)?{...local,...kept}:local;") && reader.includes("if(!currentBook.loose){currentBook.text={...text,updatedAt:Date.now()};fetch('/api/book/'+currentBook.id+'/text',{method:'PUT'"), 'the reader keeps the font and size with the book');
});

// ---- when a book was last opened (1.9.12): a downloaded book read on this computer while the host was away is the host's most recently read book when it is back
test('when a book was last opened: the later time wins on both sides; a side that never opened it has nothing to say', () => {
  assert.equal(sync.openedAction({ lastOpenedAt: 900 }, { lastOpenedAt: 100 }), 'push'); assert.equal(sync.openedAction({ lastOpenedAt: 100 }, { lastOpenedAt: 900 }), 'pull');
  assert.equal(sync.openedAction({ lastOpenedAt: 500 }, { lastOpenedAt: 500 }), null, 'the same time'); assert.equal(sync.openedAction({}, {}), null, 'neither opened it');
  assert.equal(sync.openedAction({ lastOpenedAt: 5 }, {}), 'push', 'the host never opened it'); assert.equal(sync.openedAction({}, { lastOpenedAt: 5 }), 'pull'); assert.equal(sync.openedAction(undefined, null), null);
});

test('the host is told WHEN the copy was opened (the time of the copy, not the time of the sync), a later opening on the host comes here, one time on both sides says nothing, and a copy with pen markings takes the time too', async () => {
  const world1 = (mineAt, theirsAt, answers = {}) => { const copy = downloaded('/lib/Downloaded from Host/Dune.pdf', { lastOpenedAt: mineAt }), host = { id: 'haa', hostId: 'aa', lastOpenedAt: theirsAt }; return { copy, host, w: world({ catalog: [copy], hostList: [host], answers }) }; };
  const open = body => ({ status: 200, json: { id: 'haa', lastOpenedAt: body.at } });
  const sent = world1(5000, 1000, { '/api/book/aa/open': open }); await sent.w.syncDownloadedCopies();
  assert.deepEqual(sent.w.calls, [['POST', '/api/book/aa/open', { at: 5000 }]], 'read here later: the host is told the time it was read'); assert.equal(sent.copy.lastOpenedAt, 5000); assert.equal(sent.host.lastOpenedAt, 5000, 'and what the host answers is its time now');
  const later = world1(5000, 1000, { '/api/book/aa/open': () => ({ status: 200, json: { id: 'haa', lastOpenedAt: 6000 } }) }); await later.w.syncDownloadedCopies(); assert.equal(later.copy.lastOpenedAt, 6000, 'the host had it opened in the meantime: its later time is kept here');
  const pulled = world1(1000, 7000); await pulled.w.syncDownloadedCopies(); assert.deepEqual(pulled.w.calls, [], 'nothing is sent'); assert.equal(pulled.copy.lastOpenedAt, 7000, 'opened on the host later: the time comes here');
  const same = world1(3000, 3000); await same.w.syncDownloadedCopies(); assert.deepEqual(same.w.calls, [], 'in step: nothing to say');
  const never = world1(undefined, 2000); await never.w.syncDownloadedCopies(); assert.equal(never.copy.lastOpenedAt, 2000, 'never opened here: the host\'s time');
  const refused = world1(5000, 1000, { '/api/book/aa/open': () => ({ status: 410, json: { error: 'This book file is no longer available.' } }) }); await refused.w.syncDownloadedCopies(); assert.equal(refused.copy.lastOpenedAt, 5000, 'a host that cannot answer changes nothing here');
  const book = downloaded('/lib/Downloaded from Host/Dune.pdf', { lastOpenedAt: 100, markedUpCopies: ['/lib/Dune (with pen markings).pdf'] }), pen = { id: 'id:pen', path: '/lib/Dune (with pen markings).pdf', filename: 'Dune (with pen markings).pdf', format: 'PDF', markedUpFrom: book.path, lastOpenedAt: 9000 };
  const family = world({ catalog: [book, pen], hostList: [{ id: 'haa', hostId: 'aa', lastOpenedAt: 100 }], answers: { '/api/book/aa/open': open } }); await family.syncDownloadedCopies();
  assert.deepEqual(family.calls.filter(call => call[1].endsWith('/open')), [['POST', '/api/book/aa/open', { at: 9000 }]], 'the copy that stands in for the book is the one read: its time goes'); assert.equal(book.lastOpenedAt, 9000, 'and the book and its copy have the one time'); assert.equal(pen.lastOpenedAt, 9000);
});

test('the host\'s open route marks a book opened now, or when the copy of another computer was opened (never earlier than the book has, never more than ten minutes ahead)', () => {
  const openedAt = new Function(functionSource('openedAt') + '\nreturn openedAt;')(), now = Date.now(), near = (value, wanted) => Math.abs(value - wanted) < 100;
  assert.ok(near(openedAt(undefined, {}), now) && near(openedAt({}, { lastOpenedAt: 5 }), now) && near(openedAt({ at: 'x' }, {}), now) && near(openedAt({ at: -5 }, {}), now) && near(openedAt({ at: 0 }, {}), now), 'an opening is now');
  assert.equal(openedAt({ at: now - 60000 }, { lastOpenedAt: 0 }), now - 60000, 'the time the copy told'); assert.equal(openedAt({ at: now - 60000 }, { lastOpenedAt: now - 1000 }), now - 1000, 'never earlier than the book has');
  assert.ok(near(openedAt({ at: now + 3600000 }, {}), now + 600000), 'a clock that runs far ahead is held to ten minutes');
});

test('wired: the open route takes the time, and tells the host of a downloaded copy that it was opened; the sync tells the time after the page and before the layout', () => {
  assert.ok(main.includes("b.lastOpenedAt = openedAt(req.body, b); shareReadingState(b); persist(false); remoteWrote(req); noteCopyChange(b, req); res.json(b); });"), 'opening a downloaded copy is a change the host hears of soon');
  const page = main.indexOf('const page = copySync.progressAction(mine, host);'), opened = main.indexOf('const opened = copySync.openedAction(mine, host);'), layout = main.indexOf('const layout = copySync.layoutAction(mine, host);'); assert.ok(page > 0 && page < opened && opened < layout);
  assert.ok(/allowedWrite = \/\^\\\/api\\\/book\\\/\[a-f0-9\]\+\\\/\(\?:open\|/.test(main), 'another computer may write the time of an opening to the host (it always could: the open route is on the list)');
});
test('a host that answers with another time than the one it was told is believed: a clock that runs far ahead is not sent again every round, and an opening during the call is kept', async () => {
  const open = reply => ({ '/api/book/aa/open': () => ({ status: 200, json: { id: 'haa', lastOpenedAt: reply } }) });
  const copy = downloaded('/lib/Downloaded from Host/Dune.pdf', { lastOpenedAt: 9000000 }), host = { id: 'haa', hostId: 'aa', lastOpenedAt: 1000 }, w = world({ catalog: [copy], hostList: [host], answers: open(4000) });
  await w.syncDownloadedCopies(); assert.equal(copy.lastOpenedAt, 4000, 'the host holds a time that is far ahead back (ten minutes at most): that is its time now, here too');
  w.calls.length = 0; await w.syncDownloadedCopies(); assert.deepEqual(w.calls, [], 'in step: nothing is sent again');
  const busy = downloaded('/lib/Downloaded from Host/Emma.pdf', { lastOpenedAt: 5000 }), later = { id: 'haa', hostId: 'aa', lastOpenedAt: 1000 }, b = world({ catalog: [busy], hostList: [later], answers: { '/api/book/aa/open': () => { busy.lastOpenedAt = 8000; return { status: 200, json: { id: 'haa', lastOpenedAt: 5000 } }; } } });
  await b.syncDownloadedCopies(); assert.equal(busy.lastOpenedAt, 8000, 'the person opened the book again while the host was being told: the later time stays');
});

test('a copy that is removed hands the time it was last opened back to the host when that is later than the host\'s, and not otherwise; the link of a host book that stands in for an original is kept when a host answers about it', async () => {
  const calls = []; const hostList = [{ id: 'haa', hostId: 'aa', lastOpenedAt: 1000 }];
  const sendBackOpened = new Function('hostConn', functionSource('sendBackOpened') + '\nreturn sendBackOpened;')({ hasBook: id => hostList.some(item => item.id === id), list: () => hostList, bookCall: async (method, route, body) => { calls.push([method, route, body]); return { status: 200, json: {} }; } });
  await sendBackOpened('aa', 5000); assert.deepEqual(calls, [['POST', '/api/book/aa/open', { at: 5000 }]]); calls.length = 0;
  await sendBackOpened('aa', 500); await sendBackOpened('aa', 1000); await sendBackOpened('zz', 9000); assert.deepEqual(calls, [], 'earlier, the same time, a book the host no longer has: nothing');
  assert.ok(main.includes("if (Number(copy.lastOpenedAt) > 0) sendBackOpened(hostId, Number(copy.lastOpenedAt)).catch(() => {});"), 'removing a copy gives its opening back');
});