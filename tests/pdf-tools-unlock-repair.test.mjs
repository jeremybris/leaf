import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('@cantoo/pdf-lib');
const { createPdfToolsService } = require('../src/main/pdftools/service.cjs');
const { gc } = require('../src/main/pdftools/gc.cjs');
const { lenientLoad } = require('../src/main/pdftools/repair.cjs');

async function book(pages = 4) {
  const doc = await C.PDFDocument.create(), font = await doc.embedFont(C.StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) doc.addPage([300, 400]).drawText('Page number ' + i + ' of the test book', { x: 20, y: 200, size: 14, font });
  return doc;
}
const readable = content => content.replace(/<([0-9A-Fa-f]+)> Tj/g, (all, hex) => '(' + Buffer.from(hex, 'hex').toString('latin1') + ') Tj');
const contentOf = (doc, index) => { const ctx = doc.context, page = doc.getPages()[index], c = page.node.get(C.PDFName.of('Contents')), t = ctx.lookup(c), refs = t instanceof C.PDFArray ? t.asArray() : [c]; return readable(refs.map(ref => { try { return Buffer.from(C.decodePDFRawStream(ctx.lookup(ref)).decode()).toString('latin1'); } catch { return ''; } }).join('\n')); };   // (a page whose content was in the damaged place has none)
const withDir = async work => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-tools-ur-')); try { await work(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

test('Unlock: a PDF with limits only (opens without a password) and one that needs a password; a plain copy comes out, with the same pages and the same content, and no trace of the encryption', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), original = await book(), plainBytes = await original.save();
    const make = async (name, user) => { const doc = await book(); doc.encrypt({ userPassword: user, ownerPassword: 'owner-secret', permissions: { printing: false, copying: false, modifying: false } }); const file = path.join(dir, name); fs.writeFileSync(file, await doc.save()); return service.addPaths([file]).added[0].token; };
    const owner = await make('Limits.pdf', ''), locked = await make('Locked.pdf', 'open-sesame');
    const done = await service.run({ tool: 'unlock', token: owner, options: {} }); assert.equal(done.name, 'Limits (unlocked).pdf'); assert.equal(done.summary, 'Took the protection away');
    const raw = fs.readFileSync(done.output); assert.ok(!raw.includes('/Encrypt'), 'nothing of the security handler is left in the file');
    const out = await C.PDFDocument.load(raw); assert.equal(out.isEncrypted, false); assert.equal(out.getPageCount(), 4);
    const reference = await C.PDFDocument.load(plainBytes); for (let i = 0; i < 4; i++) assert.equal(contentOf(out, i), contentOf(reference, i), 'page ' + (i + 1) + ' reads the same');
    await assert.rejects(service.run({ tool: 'unlock', token: locked, options: {} }), error => error.code === 'needs-password' && /needs a password/.test(error.message));
    await assert.rejects(service.run({ tool: 'unlock', token: locked, options: { password: 'nope' } }), error => error.code === 'wrong-password' && /not right/.test(error.message));
    const opened = await service.run({ tool: 'unlock', token: locked, options: { password: 'open-sesame' } }); assert.equal(opened.name, 'Locked (unlocked).pdf');
    const again = await C.PDFDocument.load(fs.readFileSync(opened.output)); assert.equal(again.getPageCount(), 4); assert.equal(contentOf(again, 2), contentOf(reference, 2));
    const plainFile = path.join(dir, 'Plain.pdf'); fs.writeFileSync(plainFile, plainBytes);
    await assert.rejects(service.run({ tool: 'unlock', token: service.addPaths([plainFile]).added[0].token, options: {} }), error => error.code === 'not-protected' && /nothing to unlock/.test(error.message));
    const password = 'open-sesame'; for (const name of fs.readdirSync(dir)) assert.ok(!name.includes(password), 'the password is not in a file name');
  });
});

test('the other tools still say "Unlock PDF" for a protected file, and Repair says so too', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), doc = await book(); doc.encrypt({ userPassword: '', ownerPassword: 'o', permissions: { printing: false } });
    const file = path.join(dir, 'P.pdf'); fs.writeFileSync(file, await doc.save()); const token = service.addPaths([file]).added[0].token;
    await assert.rejects(service.run({ tool: 'crop', token, options: { left: 5 } }), /protected.*Unlock PDF/); await assert.rejects(service.run({ tool: 'repair', token, options: {} }), /protected.*Unlock/);
  });
});

test('Repair: a lost page is taken out of the list and the rest is kept; a file whose end (and index) was cut off gets a new index; a sound PDF is written again with a word about it; a file that is no PDF at all is refused in words', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), doc = await book(6), bytes = Buffer.from(await doc.save({ useObjectStreams: false })), text = bytes.toString('latin1');
    const pageAt = [...text.matchAll(/\/Type \/Page\b/g)].map(match => match.index);
    const damaged = Buffer.from(bytes); for (let i = pageAt[2] - 30; i < pageAt[2] + 170; i++) damaged[i] = 0x41;   // across the end of one object and the beginning of the next
    const file = path.join(dir, 'Damaged.pdf'); fs.writeFileSync(file, damaged);
    const done = await service.run({ tool: 'repair', token: service.addPaths([file]).added[0].token, options: {} });
    assert.equal(done.name, 'Damaged (repaired).pdf'); assert.match(done.summary, /^Repaired the PDF \(\d of 6 pages kept\)$/); assert.ok(done.notes.join(' ').includes('The PDF said it had 6 pages'), done.notes.join(' ')); assert.ok(done.notes.join(' ').includes('Left out of the new file'), done.notes.join(' '));
    const out = await C.PDFDocument.load(fs.readFileSync(done.output)); assert.ok(out.getPageCount() >= 4 && out.getPageCount() <= 5, 'pages: ' + out.getPageCount());
    const pagesText = Array.from({ length: out.getPageCount() }, (_, i) => contentOf(out, i)).join('\n'); assert.match(pagesText, /Page number 1 of the test book/); assert.match(pagesText, /Page number 6 of the test book/);
    const root = out.catalog.lookup(C.PDFName.of('Pages'), C.PDFDict); assert.equal(root.lookup(C.PDFName.of('Count'), C.PDFNumber).asNumber(), out.getPageCount(), 'the count of the list of pages is right again');
    const cut = path.join(dir, 'Cut.pdf'); fs.writeFileSync(cut, bytes.subarray(0, text.lastIndexOf('xref') - 1)); assert.ok(!fs.readFileSync(cut).includes('startxref'), 'the file has lost its end');
    const rebuilt = await service.run({ tool: 'repair', token: service.addPaths([cut]).added[0].token, options: {} }); assert.match(rebuilt.summary, /6 pages kept/); assert.ok(rebuilt.notes.join(' ').includes('index of the file'), rebuilt.notes.join(' ')); assert.ok(fs.readFileSync(rebuilt.output).includes('startxref'), 'and the new file has an index');
    const again = await C.PDFDocument.load(fs.readFileSync(rebuilt.output)); assert.equal(again.getPageCount(), 6); assert.match(contentOf(again, 3), /Page number 4 of the test book/);
    const sound = path.join(dir, 'Sound.pdf'); fs.writeFileSync(sound, bytes); const soundDone = await service.run({ tool: 'repair', token: service.addPaths([sound]).added[0].token, options: {} });
    assert.match(soundDone.summary, /^Wrote the PDF again; no damaged place was found \(6 pages\)$/); assert.deepEqual(soundDone.notes, []);
    const nonsense = path.join(dir, 'Nonsense.pdf'); fs.writeFileSync(nonsense, 'this is not a pdf, only some words that are long enough'); await assert.rejects(service.run({ tool: 'repair', token: service.addPaths([nonsense]).added[0].token, options: {} }), /too damaged to be repaired/);
  });
});

test('gc drops what nothing points to (and keeps what a page needs)', async () => {
  const doc = await book(2); doc.context.register(doc.context.obj({ Orphan: true })); const before = doc.context.enumerateIndirectObjects().length, dropped = gc(doc);
  assert.ok(dropped >= 1 && doc.context.enumerateIndirectObjects().length === before - dropped); const out = await C.PDFDocument.load(await doc.save()); assert.equal(out.getPageCount(), 2); assert.match(contentOf(out, 1), /Page number 2/);
  assert.ok(typeof lenientLoad === 'function');
});

const N = C.PDFName.of;
async function nested(depth, perLevel = 1) {   // a healthy book whose list of pages is a chain of nodes (depth levels), one page at each level, and the last page at the bottom
  const doc = await C.PDFDocument.create(), font = await doc.embedFont(C.StandardFonts.Helvetica), ctx = doc.context; const total = depth * perLevel + 1;
  const pages = Array.from({ length: total }, (_, i) => { const page = doc.addPage([200, 200]); page.drawText('Chain page ' + (i + 1), { x: 10, y: 100, size: 12, font }); return page; });
  const root = doc.catalog.lookup(N('Pages'), C.PDFDict), rootRef = doc.catalog.get(N('Pages')); let parentRef = rootRef, parent = root, at = 0; const rootKids = [];
  for (let level = 0; level < depth; level++) {
    const node = ctx.obj({ Type: 'Pages', Parent: parentRef, Kids: [], Count: 0 }), nodeRef = ctx.register(node), kids = [];
    for (let k = 0; k < perLevel; k++) { const page = pages[at++]; page.node.set(N('Parent'), nodeRef); kids.push(page.ref); }
    node.set(N('Kids'), ctx.obj(kids)); (level === 0 ? rootKids : parent.lookup(N('Kids'), C.PDFArray).asArray()).length; if (level === 0) rootKids.push(nodeRef); else { const list = parent.lookup(N('Kids'), C.PDFArray); list.push(nodeRef); }
    node.set(N('Parent'), parentRef); parentRef = nodeRef; parent = node;
  }
  const last = pages[at]; last.node.set(N('Parent'), parentRef); parent.lookup(N('Kids'), C.PDFArray).push(last.ref);
  root.set(N('Kids'), ctx.obj(rootKids)); let count = total; let node = root; root.set(N('Count'), C.PDFNumber.of(total));
  return doc;
}

test('Repair: a healthy book with a very deep list of pages keeps every page (there is no limit of 64 levels); a list that loops or names a node twice is cleaned in a moment, not for ever', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), deep = await nested(150), file = path.join(dir, 'Deep.pdf'); fs.writeFileSync(file, await deep.save());
    const before = await C.PDFDocument.load(fs.readFileSync(file)); assert.equal(before.getPageCount(), 151, 'pdf-lib reads all of it');
    const done = await service.run({ tool: 'repair', token: service.addPaths([file]).added[0].token, options: {} }); const out = await C.PDFDocument.load(fs.readFileSync(done.output)); assert.equal(out.getPageCount(), 151, done.summary + ' ' + done.notes.join(' '));
    assert.match(done.summary, /^(Wrote the PDF again; no damaged place was found \(151 pages\)|Repaired the PDF \(151 pages kept\))$/);
    const loop = await book(3), root = loop.catalog.lookup(N('Pages'), C.PDFDict), rootRef = loop.catalog.get(N('Pages')), kids = root.lookup(N('Kids'), C.PDFArray); for (let i = 0; i < 40; i++) kids.push(rootRef);   // the root names itself forty times
    const loopFile = path.join(dir, 'Loop.pdf'); fs.writeFileSync(loopFile, await loop.save()); const started = Date.now();
    const looped = await service.run({ tool: 'repair', token: service.addPaths([loopFile]).added[0].token, options: {} }); assert.ok(Date.now() - started < 5000, 'it did not take for ever'); assert.equal((await C.PDFDocument.load(fs.readFileSync(looped.output))).getPageCount(), 3);
  });
});

test('Repair: the catalog or the root of the list of pages is lost, and the pages are still in the file: a new list is made from them, in the order of the file', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), doc = await book(5), bytes = Buffer.from(await doc.save({ useObjectStreams: false })); let text = bytes.toString('latin1');
    const catalogAt = text.indexOf('/Type /Catalog'), pagesAt = text.indexOf('/Pages ', catalogAt); const damaged = Buffer.from(bytes);
    damaged.fill(0x20, catalogAt, catalogAt + '/Type /Catalog'.length); damaged.fill(0x20, pagesAt, pagesAt + '/Pages 1 0 R'.length);   // the catalog says nothing now
    const rootAt = text.indexOf('/Type /Pages'); damaged.fill(0x20, rootAt, rootAt + '/Type /Pages'.length); const kidsAt = text.indexOf('/Kids', rootAt); damaged.fill(0x20, kidsAt, text.indexOf(']', kidsAt) + 1);   // and so does the root of the list
    const file = path.join(dir, 'Headless.pdf'); fs.writeFileSync(file, damaged);
    const done = await service.run({ tool: 'repair', token: service.addPaths([file]).added[0].token, options: {} }); assert.ok(done.notes.join(' ').includes('A new one was made from the pages found in the file'), done.notes.join(' '));
    const out = await C.PDFDocument.load(fs.readFileSync(done.output)); assert.equal(out.getPageCount(), 5); for (let i = 0; i < 5; i++) assert.match(contentOf(out, i), new RegExp('Page number ' + (i + 1) + ' of the test book'), 'page ' + (i + 1) + ' is where it was');
  });
});

test('Repair and the other tools: a protected file whose end was cut off (it looks plain, but its streams are ciphertext) is told as protected; a file with junk before its header, or without a header, is repaired', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), locked = await book(3); locked.encrypt({ userPassword: '', ownerPassword: 'o', permissions: { printing: false } }); const bytes = Buffer.from(await locked.save());
    const text = bytes.toString('latin1'), cutAt = text.lastIndexOf('obj', text.indexOf('/Type /XRef')), cut = path.join(dir, 'Cut locked.pdf'); fs.writeFileSync(cut, bytes.subarray(0, text.lastIndexOf('\n', cutAt - 1) + 1));
    const token = service.addPaths([cut]).added[0].token; await assert.rejects(service.run({ tool: 'repair', token, options: {} }), /protected.*Unlock/); await assert.rejects(service.run({ tool: 'page-numbers', token, options: {} }), /protected.*Unlock PDF/);
    const plain = Buffer.from(await (await book(3)).save({ useObjectStreams: false })), junk = path.join(dir, 'Junk.pdf'), none = path.join(dir, 'No header.pdf');
    fs.writeFileSync(junk, Buffer.concat([Buffer.from('some bytes of an e-mail, then the attachment\r\n'), plain])); fs.writeFileSync(none, plain.subarray(plain.indexOf('1 0 obj')));
    for (const file of [junk, none]) { const done = await service.run({ tool: 'repair', token: service.addPaths([file]).added[0].token, options: {} }); assert.equal((await C.PDFDocument.load(fs.readFileSync(done.output))).getPageCount(), 3, path.basename(file)); assert.ok(fs.readFileSync(done.output).subarray(0, 5).toString('latin1') === '%PDF-', 'the new file starts like a PDF'); }
  });
});

test('Unlock keeps the title and the identity of the file (a file with cross-reference streams loses them when it is read with its password)', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), doc = await book(2); doc.setTitle('The secret title'); doc.setAuthor('An author'); doc.encrypt({ userPassword: 'pw', ownerPassword: 'o', permissions: { printing: false } });
    const file = path.join(dir, 'Titled.pdf'); fs.writeFileSync(file, await doc.save()); const done = await service.run({ tool: 'unlock', token: service.addPaths([file]).added[0].token, options: { password: 'pw' } });
    const out = await C.PDFDocument.load(fs.readFileSync(done.output)); assert.equal(out.getTitle(), 'The secret title'); assert.equal(out.getAuthor(), 'An author'); assert.ok(out.context.lookup(out.context.trailerInfo.ID), 'the identity of the file is there');
  });
});
