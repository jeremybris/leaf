import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '@cantoo/pdf-lib';
import { pageSize, outputName, baseName, naturalCompare, blankPdf, mergePdfs, pageCountOf, picturesToPdf, PAPERS, MM, MAX_BLANK_PAGES } from '../src/renderer/pdf-create.js';

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 0.01, message + ': ' + a + ' vs ' + b);
const docOf = async pages => { const doc = await C.PDFDocument.create(); for (let i = 0; i < pages; i++) doc.addPage([300, 400]).drawText('p' + (i + 1), { x: 10, y: 10 }); return doc.save(); };

test('page sizes in points: a paper and an orientation (a custom one in millimetres); names of a PDF made from several files; natural order of file names', () => {
  assert.deepEqual(pageSize({ paper: 'A4' }), { width: 595.28, height: 841.89 }); assert.deepEqual(pageSize({ paper: 'Letter', orientation: 'landscape' }), { width: 792, height: 612 }); assert.deepEqual(pageSize({ paper: 'nonsense' }), pageSize({ paper: 'A4' }));
  const custom = pageSize({ paper: 'Custom', widthMm: 100, heightMm: 150, orientation: 'landscape' }); near(custom.width, 150 * MM, 'custom width'); near(custom.height, 100 * MM, 'custom height'); assert.deepEqual(pageSize({ paper: 'Custom', widthMm: 'x', heightMm: 5 }), pageSize({ paper: 'A4' }));
  assert.equal(outputName(['Notes.txt']), 'Notes'); assert.equal(outputName(['Notes.txt', 'a.png', 'b.png']), 'Notes and 2 more'); assert.equal(outputName([]), 'PDF'); assert.equal(baseName('archive.tar.gz'), 'archive.tar'); assert.equal(baseName('.hidden'), '.hidden'); assert.equal(baseName('no extension'), 'no extension');
  assert.deepEqual(['img10.png', 'img2.png', 'Img1.png'].sort(naturalCompare), ['Img1.png', 'img2.png', 'img10.png']);
});

test('blank pages: a count of pages of one size and one color; limits are told in words', async () => {
  const doc = await C.PDFDocument.load(await blankPdf({ paper: 'A5', orientation: 'landscape', count: 3, color: 'cream' }));
  assert.equal(doc.getPageCount(), 3); const size = doc.getPage(0).getSize(); near(size.width, PAPERS.A5[1], 'landscape A5 width'); near(size.height, PAPERS.A5[0], 'height'); assert.equal(doc.getTitle(), 'Blank');
  const white = await C.PDFDocument.load(await blankPdf({ paper: 'Custom', widthMm: 100, heightMm: 200, count: 1 })); near(white.getPage(0).getSize().width, 100 * MM, 'custom'); assert.equal(white.getPage(0).node.has(C.PDFName.of('Contents')), false, 'a white page has nothing on it');
  await assert.rejects(blankPdf({ count: 0 }), /from 1 to 1000/); await assert.rejects(blankPdf({ count: MAX_BLANK_PAGES + 1 }), /from 1 to 1000/); await assert.rejects(blankPdf({ paper: 'Custom', widthMm: 1, heightMm: 1, count: 1 }), /from 7 mm/);
});

test('several PDFs as one, in the order given; a protected one is named and told where to go; a damaged one too', async () => {
  const merged = await mergePdfs([{ name: 'a.pdf', bytes: await docOf(2) }, { name: 'b.pdf', bytes: await docOf(3) }]); assert.equal(merged.pages, 5); assert.equal(await pageCountOf(merged.bytes), 5);
  const locked = await C.PDFDocument.create(); locked.addPage([100, 100]); locked.encrypt({ userPassword: '', ownerPassword: 'o', permissions: { printing: false } });
  await assert.rejects(mergePdfs([{ name: 'ok.pdf', bytes: await docOf(1) }, { name: 'locked.pdf', bytes: await locked.save() }]), /“locked\.pdf” is protected: Unlock PDF/);
  await assert.rejects(mergePdfs([{ name: 'broken.pdf', bytes: new TextEncoder().encode('not a pdf at all, only words') }]), /“broken\.pdf” cannot be read.*Repair PDF/); await assert.rejects(mergePdfs([]), /no pages/); assert.equal(await pageCountOf(new Uint8Array([1, 2, 3])), 0);
});

test('pictures as pages: a paper (the orientation follows the picture, or is fixed) with a margin around the picture, or each page as large as its picture at the dots per inch chosen', async () => {
  const decode = async (bytes, name) => { const [w, h] = name.match(/(\d+)x(\d+)/).slice(1).map(Number); return { width: w, height: h, rgba: new Uint8ClampedArray(w * h * 4).fill(255) }; }, measure = async (bytes, name) => { const [w, h] = name.match(/(\d+)x(\d+)/).slice(1).map(Number); return { width: w, height: h }; };
  const files = [{ name: 'wide 400x200.png', bytes: new Uint8Array([1]) }, { name: 'tall 200x400.png', bytes: new Uint8Array([1]) }];
  const content = (doc, index) => Buffer.from(C.decodePDFRawStream(doc.context.lookup(doc.getPage(index).node.get(C.PDFName.of('Contents')))).decode()).toString('latin1');
  const auto = await C.PDFDocument.load(await picturesToPdf(files, { paper: 'A4', orientation: 'auto', marginMm: 10 }, { decode, measure }));
  near(auto.getPage(0).getSize().width, PAPERS.A4[1], 'the wide picture: a landscape page'); near(auto.getPage(1).getSize().width, PAPERS.A4[0], 'the tall one: a portrait page');
  const m = content(auto, 0).match(/q ([\d. -]+) cm/)[1].split(' ').map(Number); assert.ok(m[4] >= 10 * MM - 0.01 && m[5] >= 10 * MM - 0.01, 'the picture is inside the margin: ' + m.join(' ')); assert.ok(m[4] + m[0] <= PAPERS.A4[1] - 10 * MM + 0.01, 'and does not touch the other side');
  const fixed = await C.PDFDocument.load(await picturesToPdf(files, { paper: 'Letter', orientation: 'portrait', marginMm: 0 }, { decode, measure })); near(fixed.getPage(0).getSize().height, 792, 'a fixed orientation'); near(fixed.getPage(1).getSize().height, 792, 'for both');
  const fit = await C.PDFDocument.load(await picturesToPdf(files, { paper: 'fit', dpi: 100, marginMm: 0 }, { decode, measure })); near(fit.getPage(0).getSize().width, 400 * 72 / 100, 'a picture of 400 dots at 100 per inch is 4 inches wide'); near(fit.getPage(1).getSize().height, 400 * 72 / 100, 'and the tall one 4 inches high');
  await assert.rejects(picturesToPdf([{ name: 'bad.png', bytes: new Uint8Array([1]) }], { paper: 'fit' }, { decode, measure: async () => { throw new Error('this picture cannot be read'); } }), /“bad\.png” could not be read/); await assert.rejects(picturesToPdf([], {}), /no pictures/);
});

test('mergePdfs: a link goes to the copy of the page it went to, a link to a page that is not there is taken off, a damaged page list is told, bookmarks lost are told', async () => {
  const source = await C.PDFDocument.create(); const [a, b] = [source.addPage([300, 400]), source.addPage([300, 400])];
  const link = target => source.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [target, 'XYZ', 0, 0, 0] });
  const action = target => source.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 60, 50, 110], A: { S: 'GoTo', D: [target, 'Fit'] } });
  a.node.set(C.PDFName.of('Annots'), source.context.obj([source.context.register(link(b.ref)), source.context.register(action(b.ref))]));
  const bytes = await source.save(); const merged = await mergePdfs([{ name: 'a.pdf', bytes: await docOf(1) }, { name: 'b.pdf', bytes }]);
  const out = await C.PDFDocument.load(merged.bytes); assert.equal(out.getPageCount(), 3);
  const tags = new Set(out.getPages().map(page => page.ref.tag)); const annots = out.getPages()[1].node.Annots();
  const dest = out.context.lookup(annots.get(0), C.PDFDict).get(C.PDFName.of('Dest')), goto = out.context.lookup(out.context.lookup(annots.get(1), C.PDFDict).get(C.PDFName.of('A')), C.PDFDict).get(C.PDFName.of('D'));
  assert.equal(out.getPages()[2].ref.tag, dest.get(0).tag, 'Dest goes to the page in the page list'); assert.ok(tags.has(goto.get(0).tag), 'the action goes to a page in the page list');
  assert.equal((merged.bytes.length ? Buffer.from(merged.bytes).toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) : []).length, 3, 'no page that is not in the document');
  const damaged = await C.PDFDocument.load(await docOf(2)); damaged.catalog.lookup(C.PDFName.of('Pages'), C.PDFDict).set(C.PDFName.of('Count'), C.PDFNumber.of(5));
  await assert.rejects(mergePdfs([{ name: 'bad.pdf', bytes: await damaged.save() }]), /bad\.pdf” has a damaged page list \(2 of 5 pages found\)/);
  const marked = await C.PDFDocument.create(); marked.addPage([300, 400]); const outline = marked.context.register(marked.context.obj({ Type: 'Outlines', Count: 0 })); marked.catalog.set(C.PDFName.of('Outlines'), outline);
  assert.deepEqual((await mergePdfs([{ name: 'm.pdf', bytes: await marked.save() }])).notes, ['The bookmarks of “m.pdf” are not carried over.']);
});
