import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('@cantoo/pdf-lib');
const { parseRange } = require('../src/main/pdftools/ranges.cjs');
const { cropByMargins, cropByBoxes } = require('../src/main/pdftools/crop.cjs');
const { addPageNumbers } = require('../src/main/pdftools/page-numbers.cjs');
const stamp = require('../src/main/pdftools/stamp.cjs');
const { createPdfToolsService } = require('../src/main/pdftools/service.cjs');
const MM = 72 / 25.4;

async function sample() {
  const doc = await C.PDFDocument.create();
  doc.addPage([612, 792]);
  const turned = doc.addPage([612, 792]); turned.setRotation(C.degrees(90));
  const shifted = doc.addPage([400, 500]); shifted.setCropBox(50, 60, 300, 400);
  return doc;
}
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.01, message + ': ' + actual + ' vs ' + expected);

test('the pages a tool works on: all, numbers, ranges and open ranges; mistakes are told in words', () => {
  assert.deepEqual(parseRange('', 4), [0, 1, 2, 3]); assert.deepEqual(parseRange('ALL', 3), [0, 1, 2]);
  assert.deepEqual(parseRange('1-2, 4', 5), [0, 1, 3]); assert.deepEqual(parseRange('3-', 5), [2, 3, 4]); assert.deepEqual(parseRange('2 to 3; 3', 5), [1, 2], 'a page named twice is one page');
  assert.throws(() => parseRange('x', 5), /not a page/); assert.throws(() => parseRange('9', 5), /5 pages/); assert.throws(() => parseRange('4-2', 5), /backwards/); assert.throws(() => parseRange('0', 5), /counted from 1/);
});

test('crop by margins: millimetres off each side of the page as it is shown (a turned page and a page with a smaller crop box too); too large margins are refused', async () => {
  const doc = await sample(), result = cropByMargins(doc, { left: 10, top: 20 });
  assert.equal(result.cropped, 3);
  const [plain, turned, shifted] = doc.getPages().map(page => page.getCropBox());
  near(plain.x, 10 * MM, 'plain left'); near(plain.y, 0, 'plain bottom'); near(plain.width, 612 - 10 * MM, 'plain width'); near(plain.height, 792 - 20 * MM, 'plain height');
  near(turned.x, 20 * MM, 'a page turned a quarter: the top of the shown page is the left of the page itself'); near(turned.y, 10 * MM, 'and its left is the bottom of the page itself');
  near(shifted.x, 50 + 10 * MM, 'a crop box that was smaller is cut from where it was'); near(shifted.height, 400 - 20 * MM, 'shifted height');
  assert.throws(() => cropByMargins(doc, { left: 400, right: 400 }), /larger than the pages/); assert.throws(() => cropByMargins(doc, {}), /at least one side/); assert.throws(() => cropByMargins(doc, { left: -3 }), /millimetres/);
  const some = cropByMargins(await sample(), { top: 1, pages: '2-3' }); assert.equal(some.cropped, 2);
});

test('crop by boxes found in the pictures of the pages: padding is added, never beyond the page; a box that is nothing leaves the page alone', async () => {
  const doc = await sample(), result = cropByBoxes(doc, { padding: 2, boxes: [{ page: 0, box: [100, 100, 500, 700] }, { page: 1, box: [0, 0, 5, 5] }, { page: 2, box: [60, 70, 340, 440] }], blank: 1 });
  assert.equal(result.cropped, 2); assert.ok(result.notes.join(' ').includes('2 blank pages'), result.notes.join(' '));
  const first = doc.getPages()[0].getCropBox(); near(first.x, 100 - 2 * MM, 'padding left'); near(first.width, 400 + 4 * MM, 'padding on both sides');
  const third = doc.getPages()[2].getCropBox(); near(third.x, 60 - 2 * MM, 'inside the page'); assert.ok(third.x + third.width <= 350.001, 'never beyond the visible page (350 here)');
  assert.throws(() => cropByBoxes(doc, { boxes: [] }), /anything to crop/);
});

test('page numbers: the text of each page, six places, a first number, a range; run twice they are replaced not doubled; the page keeps its content', async () => {
  const doc = await sample(), result = await addPageNumbers(doc, { format: 'pageOf', start: 5, position: 'top-right' });
  assert.equal(result.numbered, 3);
  const textOf = page => { const refs = stamp.contentRefs(doc, page), ctx = doc.context; return refs.map(ref => Buffer.from(C.decodePDFRawStream(ctx.lookup(ref)).decode()).toString('latin1')).join('\n'); };
  const pages = doc.getPages(); assert.match(textOf(pages[0]), /\(Page 5 of 7\) Tj/); assert.match(textOf(pages[2]), /\(Page 7 of 7\) Tj/);
  assert.deepEqual(stamp.listMarks(doc, pages[1]).map(mark => mark.kind), ['PageNumber']);
  await addPageNumbers(doc, { format: 'dash', pages: '2-3', skipFirst: true });
  assert.deepEqual(stamp.listMarks(doc, pages[0]).map(mark => mark.kind), [], 'the first run was replaced everywhere'); assert.equal(stamp.listMarks(doc, pages[1]).length, 1);
  assert.match(textOf(pages[1]), /\(- 1 -\) Tj/);
  await assert.rejects(addPageNumbers(await sample(), { position: 'middle' }), /place for the numbers/); await assert.rejects(addPageNumbers(await sample(), { size: 2 }), /between 4 and 72/); await assert.rejects(addPageNumbers(await sample(), { skipFirst: true, pages: '1' }), /No page is left/);
  const reloaded = await C.PDFDocument.load(await doc.save()); assert.equal(reloaded.getPageCount(), 3);
});

const textOf = (doc, page) => { const ctx = doc.context; return stamp.contentRefs(doc, page).map(ref => Buffer.from(C.decodePDFRawStream(ctx.lookup(ref)).decode()).toString('latin1')).join('\n'); };
async function reloaded(doc) { return C.PDFDocument.load(await doc.save()); }

test('a page list the reader counts differently (a page without its /Type): it is put right, so that the numbers, the ranges and the boxes found in the window mean the same pages; a list the file contradicts is refused for page numbers and for chosen pages', async () => {
  const base = await C.PDFDocument.create(); for (let i = 0; i < 5; i++) base.addPage([300, 400]);
  base.getPage(1).node.delete(C.PDFName.of('Type')); const doc = await reloaded(base);
  assert.equal(doc.getPageCount(), 4, 'pdf-lib alone reads one page less than the reader');
  const listing = stamp.repairPageTree(doc); assert.equal(doc.getPageCount(), 5); assert.deepEqual(listing, { listed: 5, declared: 5 });
  assert.equal((await addPageNumbers(doc, { format: 'pageOf' }, listing)).numbered, 5); assert.match(textOf(doc, doc.getPages()[2]), /\(Page 3 of 5\) Tj/);
  const damaged = await sample(); await assert.rejects(addPageNumbers(damaged, {}, { listed: 3, declared: 4 }), /list of pages in this PDF is damaged/);
  const { crop } = require('../src/main/pdftools/crop.cjs'); assert.throws(() => crop(damaged, { left: 5, pages: '2-3' }, { listed: 3, declared: 4 }), /might not be the ones/); assert.throws(() => crop(damaged, { mode: 'boxes', boxes: [] }, { listed: 3, declared: 4 }), /damaged/);
  const some = crop(damaged, { left: 5 }, { listed: 3, declared: 4 }); assert.equal(some.cropped, 3); assert.ok(some.notes.join(' ').includes('3 of 4 pages'));
});

test('a page of another unit (/UserUnit), a page named twice in the page tree, and a second run of the page numbers', async () => {
  const doc = await C.PDFDocument.create(); const big = doc.addPage([600, 800]); big.node.set(C.PDFName.of('UserUnit'), C.PDFNumber.of(4)); doc.addPage([600, 800]);
  assert.equal(stamp.unitOf(big), 4); assert.equal(stamp.unitOf(doc.getPage(1)), 1);
  cropByMargins(doc, { left: 10, top: 20 }); const [a, b] = doc.getPages().map(page => page.getCropBox());
  near(a.x, 10 * MM / 4, 'a page whose unit is 4: the margin is 4 times fewer units'); near(a.height, 800 - 20 * MM / 4, 'and the height'); near(b.x, 10 * MM, 'a page of unit 1 as before');
  await addPageNumbers(doc, { size: 12, margin: 10 }); assert.match(textOf(doc, doc.getPages()[0]), /\/LeafPN 3 Tf [\d.]+ 7\.0[89]\d* Td/, 'a 12 point number on a page of unit 4 is 3 units; 10 mm from the edge is 7.09 units'); assert.match(textOf(doc, doc.getPages()[1]), /\/LeafPN 12 Tf /);
  const twice = await C.PDFDocument.create(); const only = twice.addPage([300, 400]); twice.addPage([300, 400]); twice.catalog.lookup(C.PDFName.of('Pages'), C.PDFDict).lookup(C.PDFName.of('Kids'), C.PDFArray).push(only.ref);
  const same = await reloaded(twice); assert.equal(same.getPageCount(), 3); assert.equal(cropByMargins(same, { left: 10 }).cropped, 2, 'the page named twice is cropped once'); near(same.getPages()[0].getCropBox().x, 10 * MM, 'not twice as much');
  assert.equal((await addPageNumbers(same, {})).numbered, 2, 'and numbered once');
  const run = await C.PDFDocument.create(); for (let i = 0; i < 3; i++) run.addPage([300, 400]);
  await addPageNumbers(run, {}); const once = run.context.enumerateIndirectObjects().length; await addPageNumbers(run, { format: 'slash' }); await addPageNumbers(run, { format: 'dash' });
  assert.ok(run.context.enumerateIndirectObjects().length <= once + 6, 'the numbers of an earlier run are really taken away, the file does not grow with every run: ' + once + ' -> ' + run.context.enumerateIndirectObjects().length);
  assert.equal(stamp.listMarks(run, run.getPages()[0]).length, 1);
});

test('the service: a long name keeps the word in brackets; a PDF that is protected (a password to open it, or limits only) is refused in words', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-tools-')); try {
    const service = createPdfToolsService(), long = 'L'.repeat(200) + '.pdf', file = path.join(dir, long);
    fs.writeFileSync(file, await (await sample()).save()); const token = service.addPaths([file]).added[0].token;
    const result = await service.run({ tool: 'crop', token, options: { left: 5 } }); assert.ok(result.name.endsWith(' (cropped).pdf') && result.name.length <= 165, result.name.length + ' ' + result.name.slice(-30));
    for (const [name, user] of [['Owner.pdf', ''], ['User.pdf', 'open']]) {
      const locked = await sample(); locked.encrypt({ userPassword: user, ownerPassword: 'secret', permissions: { printing: false, copying: false, modifying: false } });
      const lockedFile = path.join(dir, name); fs.writeFileSync(lockedFile, await locked.save());
      await assert.rejects(service.run({ tool: 'page-numbers', token: service.addPaths([lockedFile]).added[0].token, options: {} }), /protected.*Unlock PDF/, name);
    }
    assert.equal(fs.readdirSync(dir).filter(name => /numbered/.test(name)).length, 0, 'nothing was written for them');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the service: a new file beside the original, never over a file, the original untouched; a name taken gets (2); not a PDF, a damaged PDF, an unknown tool and a forgotten file are told', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-tools-')), file = path.join(dir, 'Book.pdf');
  try {
    fs.writeFileSync(file, await (await sample()).save()); const before = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const service = createPdfToolsService();
    const known = service.addPaths([file, path.join(dir, 'gone.pdf')]); assert.equal(known.added.length, 1); assert.equal(known.rejected.length, 1); assert.equal(known.added[0].token, service.addPaths([file]).added[0].token, 'the same file keeps its token');
    fs.writeFileSync(path.join(dir, 'note.txt'), 'hello'); assert.match(service.addPaths([path.join(dir, 'note.txt')]).rejected[0].reason, /not a PDF/);
    const token = known.added[0].token;
    const one = await service.run({ tool: 'crop', token, options: { left: 5 } }); assert.equal(one.name, 'Book (cropped).pdf'); assert.ok(fs.existsSync(path.join(dir, one.name))); assert.ok(service.isOutput(one.output)); assert.equal(one.summary, 'Cropped 3 pages');
    const two = await service.run({ tool: 'page-numbers', token, options: {} }); assert.equal(two.name, 'Book (numbered).pdf');
    const three = await service.run({ tool: 'crop', token, options: { right: 5 } }); assert.equal(three.name, 'Book (cropped) (2).pdf', 'a name that is taken gets (2)');
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), before, 'the original is never changed');
    assert.equal((await C.PDFDocument.load(fs.readFileSync(one.output))).getPageCount(), 3);
    await assert.rejects(service.run({ tool: 'nope', token }), /not available/); await assert.rejects(service.run({ tool: 'crop', token: 'zzz' }), /not in the list/);
    await assert.rejects(service.run({ tool: 'crop', token, options: {} }), /at least one side/);
    const broken = path.join(dir, 'Broken.pdf'); fs.writeFileSync(broken, 'this is not a pdf at all, just text'); const brokenToken = service.addPaths([broken]).added[0].token;
    await assert.rejects(service.run({ tool: 'crop', token: brokenToken, options: { left: 5 } }), /cannot be read/);
    service.forget([token]); await assert.rejects(service.run({ tool: 'crop', token, options: { left: 5 } }), /not in the list/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the service: a PDF made by the window (Compress) is written beside the original only when it is smaller than the original; anything else is refused in words', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-tools-')); try {
    const big = await C.PDFDocument.create(); for (let i = 0; i < 30; i++) big.addPage([300, 400]).drawText('Page ' + i, { x: 20, y: 200 }); const bigBytes = await big.save({ useObjectStreams: false });
    const small = await C.PDFDocument.create(); small.addPage([300, 400]); const smallBytes = Buffer.from(await small.save());
    const file = path.join(dir, 'Book.pdf'); fs.writeFileSync(file, bigBytes); const service = createPdfToolsService(), token = service.addPaths([file]).added[0].token;
    const done = await service.saveBytes({ tool: 'compress', token, bytes: smallBytes, replaced: 4 }); assert.equal(done.name, 'Book (compressed).pdf'); assert.match(done.summary, /^Made it \d+% smaller \(\d+ KB to \d+ KB\)$/); assert.equal(done.notes[0], '4 pictures were saved again in a smaller form.'); assert.ok(service.isOutput(done.output));
    await assert.rejects(service.saveBytes({ tool: 'compress', token, bytes: Buffer.from(bigBytes) }), error => error.code === 'not-smaller' && /could not be made smaller/.test(error.message));
    await assert.rejects(service.saveBytes({ tool: 'compress', token, bytes: Buffer.from('not a pdf, but long enough to pass the length') }), /did not hand over a PDF/); await assert.rejects(service.saveBytes({ tool: 'crop', token, bytes: smallBytes }), /not available/); await assert.rejects(service.saveBytes({ tool: 'compress', token: 'zz', bytes: smallBytes }), /not in the list/);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['Book (compressed).pdf', 'Book.pdf'], 'nothing else was written');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
