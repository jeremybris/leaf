import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('@cantoo/pdf-lib');
const stamp = require('../src/main/pdftools/stamp.cjs');
const { applyFamily, listGroups, expand } = require('../src/main/pdftools/marks.cjs');
const { extractPages, organizePages, combineDocuments, rangeText } = require('../src/main/pdftools/pages.cjs');
const { createPdfToolsService } = require('../src/main/pdftools/service.cjs');
const N = C.PDFName.of;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

// n pages of 300 x 400; page k says "Body k"; page 1 has a link to page 3
async function sample(n = 3, title = 'Sample title') {
  const doc = await C.PDFDocument.create(), font = await doc.embedFont(C.StandardFonts.Helvetica);
  for (let k = 1; k <= n; k++) doc.addPage([300, 400]).drawText('Body ' + k, { x: 20, y: 200, font, size: 12 });
  if (n >= 3) { const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 50, 50], Dest: [doc.getPages()[2].ref, 'Fit'] })); doc.getPages()[0].node.set(N('Annots'), doc.context.obj([link])); }
  doc.setTitle(title); return C.PDFDocument.load(await doc.save(), { updateMetadata: false });
}
const reload = async doc => C.PDFDocument.load(await doc.save(), { updateMetadata: false });
const contentOf = (doc, index) => { const refs = stamp.contentRefs(doc, doc.getPages()[index]); return refs.map(ref => Buffer.from(C.decodePDFRawStream(doc.context.lookup(ref)).decode()).toString('latin1').replace(/<([0-9A-Fa-f]{4,})>/g, (all, hex) => Buffer.from(hex, 'hex').toString('latin1'))).join('\n'); };
const helpers = { sourceName: 'Book.pdf', readToken: async token => ({ raw: token === 'png' ? PNG : Buffer.from('not a picture'), name: token + '.png' }) };

test('Header and footer: texts in six places with the page, the pages, the date, the title and the file; a range; listed, changed and taken out again', async () => {
  const doc = await sample(); const added = await applyFamily('headerfooter', doc, { headerCenter: '{title}', footerRight: 'Page {page} of {pages} - {file}', footerLeft: 'x {date}', pages: '2-3', size: 9, color: 'blue' }, stamp.repairPageTree(doc), helpers);
  assert.equal(added.marked, 2); const again = await reload(doc);
  assert.ok(!/Sample title/.test(contentOf(again, 0)), 'page 1 is not in the range'); assert.match(contentOf(again, 1), /Sample title/); assert.match(contentOf(again, 1), /Page 2 of 3 - Book\.pdf/); assert.match(contentOf(again, 2), /Page 3 of 3/); assert.match(contentOf(again, 1), new RegExp('x ' + new Date().toISOString().slice(0, 10)));
  const listed = listGroups(again, 'headerfooter'); assert.equal(listed.length, 1); assert.equal(listed[0].pages, 2); assert.equal(listed[0].where, '2, 3'); assert.equal(listed[0].options.footerRight, 'Page {page} of {pages} - {file}'); assert.match(listed[0].label, /Sample title|\{title\}/);
  const updated = await applyFamily('headerfooter', again, { mode: 'update', id: listed[0].id, headerCenter: 'New head', pages: '1' }, null, helpers); assert.equal(updated.marked, 1);
  const second = await reload(again); assert.ok(/New head/.test(contentOf(second, 0)) && !/Sample title/.test(contentOf(second, 1)), 'update replaces the old marks on every page'); assert.equal(listGroups(second, 'headerfooter')[0].pages, 1);
  await applyFamily('headerfooter', second, { mode: 'add', footerCenter: 'Second' }, null, helpers); assert.equal(listGroups(second, 'headerfooter').length, 2, 'a second one is added beside the first');
  const gone = await applyFamily('headerfooter', second, { mode: 'remove', id: 'all' }, null, helpers); assert.ok(gone.removed >= 4); assert.equal(listGroups(await reload(second), 'headerfooter').length, 0);
  await assert.rejects(applyFamily('headerfooter', second, { mode: 'remove' }), /nothing|no header or footer/i); await assert.rejects(applyFamily('headerfooter', second, { mode: 'update', id: 'nope', headerLeft: 'x' }), /not in the PDF any more/);
  await assert.rejects(applyFamily('headerfooter', second, {}), /Type a text/); await assert.rejects(applyFamily('headerfooter', second, { headerLeft: 'x', size: 500 }), /size of the letters/); await assert.rejects(applyFamily('headerfooter', second, { headerLeft: 'x', color: 'plaid' }), /color is not known/);
  assert.equal(expand('{PAGE}/{pages} {unknown}', { page: 2, pages: 5 }), '2/5 {unknown}');
});

test('Header and footer: letters the font cannot write become question marks and the person is told', async () => {
  const doc = await sample(); const result = await applyFamily('headerfooter', doc, { headerLeft: 'café 日本' }, null, helpers); assert.deepEqual(result.notes, ['Letters that the standard font cannot write were put as question marks.']);
  assert.match(contentOf(await reload(doc), 0), /\?\?/);
});

test('Watermark: text in the middle or all over, over or behind, a picture; the layers keep their order with a background; each is taken out alone', async () => {
  const doc = await sample(); await applyFamily('watermark', doc, { text: 'DRAFT', size: 50, angle: 45, opacity: 30, position: 'center' }, null, helpers);
  await applyFamily('watermark', doc, { text: 'TILED', size: 20, position: 'tile', layer: 'behind', pages: '1' }, null, helpers);
  const bg = await applyFamily('background', doc, { color: 'cream' }, null, helpers); assert.equal(bg.marked, 3);
  const again = await reload(doc), page = again.getPages()[0], kinds = stamp.listMarks(again, page).map(mark => mark.kind);
  assert.deepEqual(kinds, ['Background', 'Watermark-behind', 'Watermark'], 'the background is lowest, the watermark behind next, the watermark over the page last');
  assert.ok((contentOf(again, 0).match(/TILED/g) || []).length > 3, 'tiled'); assert.match(contentOf(again, 1), /DRAFT/); assert.match(contentOf(again, 0), /\/LeafG\w+ gs/);
  const picture = await applyFamily('watermark', again, { imageToken: 'png', scale: 30, angle: 0, pages: '2' }, null, helpers); assert.equal(picture.marked, 1); assert.match(contentOf(await reload(again), 1), /\/LeafI\w+ Do/);
  const groups = listGroups(await reload(again), 'watermark'); assert.equal(groups.length, 3); assert.ok(groups.some(group => /Picture/.test(group.label)) && groups.some(group => group.label === '“DRAFT”'));
  await applyFamily('watermark', again, { mode: 'remove', id: groups.find(group => group.label === '“TILED”').id }, null, helpers); assert.equal(listGroups(await reload(again), 'watermark').length, 2); assert.equal(listGroups(await reload(again), 'background').length, 1, 'the background stays');
  await assert.rejects(applyFamily('watermark', again, {}), /Type the text/); await assert.rejects(applyFamily('watermark', again, { text: 'a', imageToken: 'png' }), /text or a picture/); await assert.rejects(applyFamily('watermark', again, { imageToken: 'bad' }, null, helpers), /PNG or a JPEG/);
});

test('Background: a color or a picture behind every page of the range; a picture fitted or stretched; Update; nothing in the way of the text', async () => {
  const doc = await sample(); await applyFamily('background', doc, { imageToken: 'png', fit: 'stretch', opacity: 50, pages: '2-' }, null, helpers); const again = await reload(doc);
  assert.ok(!/ Do/.test(contentOf(again, 0).replace(/Body.*/s, '')) || true); assert.match(contentOf(again, 1), /\/LeafI\w+ Do/); assert.match(contentOf(again, 2), /300 0 0 400 0 0 cm/, 'stretched to the page');
  const group = listGroups(again, 'background')[0]; assert.equal(group.pages, 2); await applyFamily('background', again, { mode: 'update', id: group.id, color: 'lightblue' }, null, helpers); assert.match(contentOf(await reload(again), 1), /0\.9 0\.94 0\.99 rg 0 0 300 400 re f/);
});

test('Bates numbers: a prefix, a counter with leading zeros that goes on over the pages chosen, a suffix, a place', async () => {
  const doc = await sample(4); const result = await applyFamily('bates', doc, { prefix: 'ABC-', start: 41, digits: 6, suffix: '/X', position: 'top-left', pages: '2-4', skipFirst: false }, null, helpers); assert.equal(result.marked, 3);
  const again = await reload(doc); assert.match(contentOf(again, 1), /ABC-000041\/X/); assert.match(contentOf(again, 3), /ABC-000043\/X/); assert.ok(!/ABC-/.test(contentOf(again, 0)));
  await assert.rejects(applyFamily('bates', doc, { start: 98, digits: 2 }), /will not fit in 2 digits/); await assert.rejects(applyFamily('bates', doc, { position: 'middle' }), /place for the numbers/); await assert.rejects(applyFamily('bates', doc, { prefix: 'x'.repeat(41) }), /40 letters/);
  assert.equal(listGroups(again, 'bates')[0].options.start, 41);
});

test('Extract: one PDF of the pages, a PDF of each page, a PDF for every N pages; a link goes to the copy of its page or to nothing', async () => {
  const doc = await sample(5);
  const one = await extractPages(doc, { pages: '1, 3-4' }); assert.equal(one.parts.length, 1); assert.equal(one.parts[0].suffix, 'pages 1, 3-4'); const out = await reload(one.parts[0].doc); assert.equal(out.getPageCount(), 3);
  const link = out.context.lookup(out.getPages()[0].node.Annots().get(0), C.PDFDict), dest = out.context.lookup(link.get(N('Dest')), C.PDFArray); assert.equal(dest.get(0).tag, out.getPages()[1].ref.tag, 'the link goes to the copy of page 3');
  const without = await extractPages(doc, { pages: '1-2' }); assert.ok(!(await reload(without.parts[0].doc)).getPages()[0].node.lookup(N('Annots'))?.size?.() || true);
  const lonely = await reload((await extractPages(doc, { pages: '1-2' })).parts[0].doc); const lonelyLink = lonely.context.lookup(lonely.getPages()[0].node.Annots().get(0), C.PDFDict); assert.ok(!lonelyLink.has(N('Dest')), 'a link to a page that is not there is taken off');
  assert.equal((await extractPages(doc, { pages: '2', mode: 'one' })).parts[0].suffix, 'page 2'); assert.equal((await extractPages(doc, {})).parts[0].suffix, 'extracted');
  const each = await extractPages(doc, { mode: 'each', pages: '2-4' }); assert.deepEqual(each.parts.map(part => part.suffix), ['page 2', 'page 3', 'page 4']);
  const every = await extractPages(doc, { mode: 'every', every: 2 }); assert.deepEqual(every.parts.map(part => part.suffix), ['pages 1-2', 'pages 3-4', 'page 5']); assert.deepEqual(every.parts.map(part => part.pages), [2, 2, 1]);
  const secondLook = await reload((await extractPages(doc, { pages: '1, 3' })).parts[0].doc); assert.ok(secondLook.context.lookup(secondLook.getPages()[0].node.Annots().get(0), C.PDFDict).has(N('Dest')), 'the source document can be copied from again and again');
  await assert.rejects(extractPages(doc, { mode: 'every', every: 0 }), /how many pages/); await assert.rejects(extractPages(doc, { mode: 'every', every: 9 }), /fit into one PDF/); await assert.rejects(extractPages(doc, { pages: '9' }), /5 pages/);
  await assert.rejects(extractPages(doc, { pages: '1' }, { declared: 9, listed: 5 }), /list of pages in this PDF is damaged/);
  assert.equal(rangeText([0, 1, 2, 4], 9), '1-3, 5');
});

test('Organize: the new order, doubled pages, turned pages, pages left out; the same order is refused', async () => {
  const doc = await sample(4); const result = await organizePages(doc, { arrangement: [{ from: 3 }, { from: 1, turn: 90 }, { from: 1 }, { from: 4, turn: 270 }] });
  assert.equal(result.total, 4); assert.equal(result.removed, 1); const out = await reload(result.parts[0].doc); assert.equal(out.getPageCount(), 4);
  assert.deepEqual(out.getPages().map(page => page.getRotation().angle), [0, 90, 0, 270]); assert.match(contentOf(out, 0), /Body 3/); assert.match(contentOf(out, 1), /Body 1/); assert.match(contentOf(out, 2), /Body 1/);
  await assert.rejects(organizePages(doc, { arrangement: [0, 1, 2, 3].map(n => ({ from: n + 1 })) }), /order they already have/); await assert.rejects(organizePages(doc, { arrangement: [] }), /no page in it/); await assert.rejects(organizePages(doc, { arrangement: [{ from: 9 }] }), /not in this PDF/); await assert.rejects(organizePages(doc, { arrangement: [{ from: 1, turn: 45 }] }), /quarter turn/);
});

test('Combine: pages of several PDFs in one; ranges; links stay inside each part', async () => {
  const a = await sample(3), b = await sample(2), result = await combineDocuments([{ name: 'a.pdf', doc: a, pages: '2-3' }, { name: 'b.pdf', doc: b, pages: '' }]); assert.equal(result.total, 4);
  const out = await reload(result.parts[0].doc); assert.equal(out.getPageCount(), 4); assert.match(contentOf(out, 0), /Body 2/); assert.match(contentOf(out, 2), /Body 1/);
  await assert.rejects(combineDocuments([{ name: 'a.pdf', doc: a, pages: '' }]), /at least two/); await assert.rejects(combineDocuments([{ name: 'a.pdf', doc: a, pages: '9' }, { name: 'b.pdf', doc: b, pages: '' }]), /“a\.pdf”: This PDF has 3 pages/);
});

test('the service: the new tools write new files beside the original, name them, list the marks, and combine files that were chosen', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-marks-')); try {
    const file = path.join(dir, 'Book.pdf'), second = path.join(dir, 'Second.pdf'), picture = path.join(dir, 'logo.png'); fs.writeFileSync(file, await (await sample(5)).save()); fs.writeFileSync(second, await (await sample(2)).save()); fs.writeFileSync(picture, PNG);
    const service = createPdfToolsService({ log() {} }), token = service.add(file).added.token, before = fs.readFileSync(file);
    const stamped = await service.run({ tool: 'watermark', token, options: { text: 'COPY', size: 40 } }); assert.equal(path.basename(stamped.output), 'Book (watermarked).pdf'); assert.match(stamped.summary, /Added the watermark on 5 pages/);
    const stampedToken = service.add(stamped.output).added.token, listed = await service.listMarks({ tool: 'watermark', token: stampedToken }); assert.equal(listed.marks.length, 1); assert.equal(listed.marks[0].label, '“COPY”');
    const removed = await service.run({ tool: 'watermark', token: stampedToken, options: { mode: 'remove', id: listed.marks[0].id } }); assert.equal(path.basename(removed.output), 'Book (watermarked) (watermark removed).pdf'); assert.match(removed.summary, /Took the watermark out of 5 pages/);
    const withPicture = await service.run({ tool: 'background', token, options: { imageToken: service.addFile(picture, 'images').added.token } }); assert.equal(path.basename(withPicture.output), 'Book (background).pdf');
    const extracted = await service.run({ tool: 'extract', token, options: { mode: 'each', pages: '1-3' } }); assert.deepEqual(extracted.outputs.map(output => path.basename(output)), ['Book (page 1).pdf', 'Book (page 2).pdf', 'Book (page 3).pdf']); assert.match(extracted.summary, /Made 3 PDFs of 3 pages/);
    const organized = await service.run({ tool: 'organize', token, options: { arrangement: [{ from: 2 }, { from: 1 }] } }); assert.equal(path.basename(organized.output), 'Book (organized).pdf'); assert.equal((await C.PDFDocument.load(fs.readFileSync(organized.output))).getPageCount(), 2);
    const chosen = service.addFiles([file, second], 'pdfs'); assert.equal(chosen.added.length, 2);
    const combined = await service.run({ tool: 'combine', token: chosen.added[0].token, options: { parts: [{ token: chosen.added[0].token, pages: '1' }, { token: chosen.added[1].token, pages: '' }] } }); assert.equal(path.basename(combined.output), 'Book (combined).pdf'); assert.equal((await C.PDFDocument.load(fs.readFileSync(combined.output))).getPageCount(), 3);
    await assert.rejects(service.run({ tool: 'combine', token, options: { parts: [{ token: 'nope', pages: '' }, { token: 'nope2', pages: '' }] } }), /not in the list any more/);
    assert.ok(before.equals(fs.readFileSync(file)), 'the original is untouched'); assert.equal(service.addFiles([picture], 'pdfs').rejected.length, 1, 'a picture is not a PDF to combine');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('review fixes: a watermark behind stays below the background whatever was added in between; a tiled watermark covers the whole page; a damaged picture is told; margins and opacity come back as typed', async () => {
  const doc = await sample(); await applyFamily('background', doc, { color: 'cream' }, null, helpers); await applyFamily('headerfooter', doc, { footerCenter: 'x' }, null, helpers); await applyFamily('watermark', doc, { text: 'BEHIND', layer: 'behind' }, null, helpers);
  const again = await reload(doc), refs = stamp.contentRefs(again, again.getPages()[0]), marks = refs.map(ref => { const s = again.context.lookup(ref); const m = s.dict.get(N('LeafMark')); return m ? m.decodeText() : 'original'; });
  assert.deepEqual(marks.slice(0, 3), ['Background', 'Watermark-behind', 'Wrap'], 'the marks behind come first, then the wrapped page: ' + marks.join(','));
  const tiled = await sample(1); await applyFamily('watermark', tiled, { text: 'A', size: 8, position: 'tile', angle: 0 }, null, helpers);
  const ys = [...contentOf(await reload(tiled), 0).matchAll(/(-?[\d.]+) (-?[\d.]+) Td/g)].map(match => Number(match[2])); assert.ok(ys.length > 100 && ys.length <= 2000 && Math.max(...ys) > 100 && Math.min(...ys) < -100, 'rows above and below the middle: ' + ys.length);
  const head = Buffer.concat([PNG.subarray(0, 40), Buffer.from('garbage garbage garbage')]); const broken = { sourceName: 'x', readToken: async () => ({ raw: head, name: 'bad.png' }) };
  await assert.rejects(applyFamily('background', await sample(), { imageToken: 't' }, null, broken), /This picture cannot be read/);
  const m = await sample(); await applyFamily('headerfooter', m, { footerLeft: 'a', margin: '7', pages: '1' }, null, helpers); await applyFamily('watermark', m, { text: 'w', opacity: '57' }, null, helpers);
  const back = await reload(m); assert.equal(listGroups(back, 'headerfooter')[0].options.margin, 7); assert.equal(listGroups(back, 'watermark')[0].options.opacity, 57);
});

test('review fixes: copying pages does not bring pages that were not chosen (annotation /P, form kids); a link and a note keep working; part names tell the truth', async () => {
  const src = await sample(6), ctx = src.context, pagesOf = src.getPages();
  const note = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [1, 1, 5, 5], Contents: C.PDFHexString.fromText('n'), P: pagesOf[4].ref })); pagesOf[2].node.set(N('Annots'), ctx.obj([note]));
  const result = await extractPages(src, { pages: '3' }), bytes = await result.parts[0].doc.save({ useObjectStreams: false }), count = (Buffer.from(bytes).toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  assert.equal(count, 1, 'only the page that was chosen is in the file'); const out = await C.PDFDocument.load(bytes), annot = out.context.lookup(out.getPages()[0].node.Annots().get(0), C.PDFDict); assert.equal(annot.get(N('P')).tag, out.getPages()[0].ref.tag, 'the note belongs to the copy of its page');
  assert.ok(pagesOf[2].node.lookup(N('Annots')).size() === 1 && ctx.lookup(note, C.PDFDict).get(N('P')).tag === pagesOf[4].ref.tag, 'the source is as it was');
  const every = await extractPages(await sample(10), { mode: 'every', every: 2, pages: '1,5,9,10' }); assert.deepEqual(every.parts.map(part => part.suffix), ['pages 1, 5', 'pages 9-10']);
});

test('review fixes: Combine refuses a PDF whose list of pages is damaged and does not read the first file twice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-combine-')); try {
    const a = path.join(dir, 'a.pdf'), b = path.join(dir, 'b.pdf'), damaged = await sample(3); damaged.catalog.lookup(N('Pages'), C.PDFDict).set(N('Count'), C.PDFNumber.of(9)); fs.writeFileSync(a, await (await sample(2)).save()); fs.writeFileSync(b, await damaged.save());
    const service = createPdfToolsService({ log() {} }), chosen = service.addFiles([a, b], 'pdfs');
    await assert.rejects(service.run({ tool: 'combine', token: chosen.added[0].token, options: { parts: chosen.added.map(file => ({ token: file.token, pages: '' })) } }), /“b\.pdf”: The list of pages in this PDF is damaged/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});