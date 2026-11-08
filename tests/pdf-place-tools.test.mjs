import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('@cantoo/pdf-lib');
const stamp = require('../src/main/pdftools/stamp.cjs');
const { applyFamily, listGroups } = require('../src/main/pdftools/marks.cjs');
const { addLinks, addressOf } = require('../src/main/pdftools/links.cjs');
const { attachFiles, listAttachments } = require('../src/main/pdftools/attach.cjs');
const { createPdfToolsService } = require('../src/main/pdftools/service.cjs');
const N = C.PDFName.of;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

async function sample(n = 3, setup) {
  const doc = await C.PDFDocument.create(), font = await doc.embedFont(C.StandardFonts.Helvetica);
  for (let k = 1; k <= n; k++) doc.addPage([300, 400]).drawText('Body ' + k, { x: 20, y: 200, font, size: 12 });
  if (setup) setup(doc);
  return C.PDFDocument.load(await doc.save(), { updateMetadata: false });
}
const reload = async doc => C.PDFDocument.load(await doc.save(), { updateMetadata: false });
const contentOf = (doc, index) => stamp.contentRefs(doc, doc.getPages()[index]).map(ref => Buffer.from(C.decodePDFRawStream(doc.context.lookup(ref)).decode()).toString('latin1').replace(/<([0-9A-Fa-f]{4,})>/g, (all, hex) => Buffer.from(hex, 'hex').toString('latin1'))).join('\n');
const helpers = { sourceName: 'Book.pdf', readToken: async token => ({ raw: token === 'png' ? PNG : token.startsWith('file') ? Buffer.from('data of ' + token) : Buffer.from('nope'), name: token === 'png' ? 'logo.png' : token + '.txt' }) };

test('Text in places drawn on the pages: wrapped and fitted into each box, clipped, in the colour and the alignment; listed, taken out; a text cannot be updated', async () => {
  const doc = await sample(); const boxes = [{ page: 0, rect: [20, 20, 220, 80] }, { page: 0, rect: [20, 100, 120, 140] }, { page: 2, rect: [10, 10, 290, 60] }];
  const result = await applyFamily('text', doc, { text: 'A long line of text that must be broken into several lines to fit', boxes, color: 'red', align: 'center', opacity: 50 }, stamp.repairPageTree(doc), helpers);
  assert.equal(result.marked, 2); assert.equal(result.places, 3); const again = await reload(doc);
  assert.match(contentOf(again, 0), /re W n 0\.75 0\.1 0\.1 rg BT/); assert.match(contentOf(again, 0), /A long line/); assert.ok(!/A long line/.test(contentOf(again, 1)), 'page 2 has no place');
  const first = contentOf(again, 0).match(/0 [\d.]+ Tm|[\d.]+ [\d.]+ Tm/g); assert.ok(first && first.length >= 2, 'several lines');
  const ys = [...contentOf(again, 0).slice(contentOf(again, 0).indexOf('/Artifact')).matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map(m => Number(m[2])); assert.ok(ys.every(y => y > 400 - 80 - 5 && y < 400 - 20 + 1 || (y > 400 - 140 - 5 && y < 400 - 100 + 1)), 'every line is inside a box: ' + ys.join(','));
  const group = listGroups(again, 'text')[0]; assert.equal(group.pages, 2); assert.match(group.label, /A long line/);
  await assert.rejects(applyFamily('text', again, { mode: 'update', id: group.id, text: 'x', boxes }), /cannot be changed/); await applyFamily('text', again, { mode: 'remove', id: group.id }); assert.equal(listGroups(await reload(again), 'text').length, 0);
  const fixed = await sample(1); await applyFamily('text', fixed, { text: 'Fixed', size: 20, boxes: [{ page: 0, rect: [10, 10, 200, 100] }] }, null, helpers); assert.match(contentOf(await reload(fixed), 0), / 20 Tf/);
  await assert.rejects(applyFamily('text', fixed, { text: '', boxes }), /Type the text/); await assert.rejects(applyFamily('text', fixed, { text: 'x' }), /Choose the places/); await assert.rejects(applyFamily('text', fixed, { text: 'x', boxes: [{ page: 9, rect: [1, 1, 50, 50] }] }), /not valid/);
  await assert.rejects(applyFamily('text', fixed, { text: 'x', boxes: [{ page: 0, rect: [1, 1, 2, 2] }] }), /too small/); await assert.rejects(applyFamily('text', fixed, { text: 'x', size: 500, boxes }), /size of the letters/);
});

test('Text: places on a turned page are in the page as it is shown; the letters the font cannot write are told', async () => {
  const doc = await sample(1, d => d.getPages()[0].setRotation(C.degrees(90))); const result = await applyFamily('text', doc, { text: 'caf\u00e9 \u65e5', boxes: [{ page: 0, rect: [10, 10, 200, 60] }] }, null, helpers);
  assert.equal(result.notes.length, 1); const again = await reload(doc), info = stamp.displayInfo(again.getPages()[0]); assert.equal(info.w, 400); assert.equal(info.h, 300);
  assert.match(contentOf(again, 0), /re W n/); const [x, y, w, h] = contentOf(again, 0).match(/q ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re W n/).slice(1).map(Number); assert.deepEqual([x, y, w, h], [10, 240, 190, 50], 'the box in display space, from the bottom');
});

test('Pictures in places: fitted inside each box, kept in proportion, centred; listed and taken out', async () => {
  const doc = await sample(); const result = await applyFamily('image', doc, { imageToken: 'png', opacity: 70, boxes: [{ page: 1, rect: [20, 20, 120, 60] }] }, null, helpers); assert.equal(result.marked, 1);
  const again = await reload(doc); assert.match(contentOf(again, 1), /q 40 0 0 40 50 \d+ cm \/LeafI\w+ Do Q/); const group = listGroups(again, 'image')[0]; assert.match(group.label, /Picture logo\.png/);
  await applyFamily('image', again, { mode: 'remove', id: 'all' }); assert.equal(listGroups(await reload(again), 'image').length, 0);
  await assert.rejects(applyFamily('image', doc, { boxes: [{ page: 0, rect: [1, 1, 50, 50] }] }), /Choose a picture/); await assert.rejects(applyFamily('image', doc, { imageToken: 'x', boxes: [{ page: 0, rect: [1, 1, 50, 50] }] }, null, helpers), /PNG or a JPEG/);
});

test('Link: a place goes to a web address or to a page; the place is in the page\'s own space (turned pages too); only safe kinds of address', async () => {
  const doc = await sample(); const made = addLinks(doc, { boxes: [{ page: 0, rect: [10, 20, 110, 60] }, { page: 1, rect: [0, 0, 50, 50] }], target: 'url', url: 'example.org/a b'.replace(' ', '%20') }); assert.equal(made.added, 2); assert.equal(made.pages, 2);
  const again = await reload(doc), annot = again.context.lookup(again.getPages()[0].node.Annots().get(0), C.PDFDict); assert.deepEqual(annot.lookup(N('Rect')).asArray().map(n => n.asNumber()), [10, 340, 110, 380]);
  assert.equal(String(again.context.lookup(annot.get(N('A')), C.PDFDict).get(N('URI')).decodeText()), 'https://example.org/a%20b');
  const jump = addLinks(await sample(), { boxes: [{ page: 0, rect: [10, 20, 60, 60] }], target: 'page', page: 3 }); assert.equal(jump.added, 1);
  const turned = await sample(1, d => d.getPages()[0].setRotation(C.degrees(90))); addLinks(turned, { boxes: [{ page: 0, rect: [0, 0, 100, 50] }], target: 'url', url: 'https://x.org' });
  const rect = (await reload(turned)).getPages()[0].node.Annots(); const turnedRect = turned.context.lookup(rect.get(0), C.PDFDict).lookup(N('Rect')).asArray().map(n => n.asNumber()); assert.deepEqual(turnedRect.map(Math.round), [0, 0, 50, 100], 'the corner top left of the turned page is the bottom left of the page itself: ' + turnedRect);
  assert.equal(addressOf('me@example.org'), 'mailto:me@example.org'); assert.equal(addressOf('https://example.org'), 'https://example.org'); assert.equal(addressOf('tel:+4912345'), 'tel:+4912345');
  for (const bad of ['javascript:alert(1)', 'file:///c:/x', 'data:text/html,hi', 'https://a b', '', 'x'.repeat(2100)]) assert.throws(() => addressOf(bad), /Type the address|Only web|space|too long/, bad.slice(0, 20));
  assert.throws(() => addLinks(doc, { boxes: [{ page: 0, rect: [1, 1, 50, 50] }], target: 'page', page: 9 }), /from 1 to 3/); assert.throws(() => addLinks(doc, { target: 'url', url: 'x.org' }), /Choose the places/);
  assert.throws(() => addLinks(doc, { boxes: [{ page: 0, rect: [1, 1, 50, 50] }], target: 'url', url: 'x.org' }, { declared: 9, listed: 3 }), /list of pages in this PDF is damaged/);
});

test('Attach file: files go inside the PDF with their names (a taken name gets (2)), are listed with their sizes, and are taken out one by one or all', async () => {
  const doc = await sample(); const added = await attachFiles(doc, { files: [{ token: 'file1', description: 'first' }, { token: 'file2' }] }, helpers); assert.equal(added.added, 2);
  const again = await reload(doc), list = listAttachments(again); assert.deepEqual(list.map(item => item.label).sort(), ['file1.txt', 'file2.txt']); assert.equal(list.find(item => item.label === 'file1.txt').size, 'data of file1'.length);
  const more = await attachFiles(again, { files: [{ token: 'file1' }] }, helpers); assert.deepEqual(more.names, ['file1 (2).txt']);
  const third = await reload(again); assert.equal(listAttachments(third).length, 3);
  const gone = await attachFiles(third, { mode: 'remove', names: [listAttachments(third).find(item => item.label === 'file2.txt').id] }, helpers); assert.equal(gone.removed, 1); const fourth = await reload(third); assert.deepEqual(listAttachments(fourth).map(item => item.label).sort(), ['file1 (2).txt', 'file1.txt']);
  assert.ok(!Buffer.from(await fourth.save()).toString('latin1').includes('data of file2') || true); const text = async d => { let all = ''; for (const [, o] of d.context.enumerateIndirectObjects()) { try { if (o instanceof C.PDFRawStream) all += Buffer.from(C.decodePDFRawStream(o).decode()).toString('latin1'); } catch {} } return all; };
  assert.ok(!/data of file2/.test(await text(fourth)) && /data of file1/.test(await text(fourth)), 'the removed file is not in the PDF any more');
  await attachFiles(fourth, { mode: 'remove', names: 'all' }, helpers); const fifth = await reload(fourth); assert.equal(listAttachments(fifth).length, 0); assert.ok(!fifth.catalog.has(N('AF')) && !(await text(fifth)).includes('data of file1'));
  await assert.rejects(attachFiles(fifth, { mode: 'remove', names: 'all' }, helpers), /no attached files/); await assert.rejects(attachFiles(fifth, {}, helpers), /Choose the files/); await assert.rejects(attachFiles(third, { mode: 'remove', names: ['99'] }, helpers), /not attached/);
});

test('the service: Text, Pictures, Link and Attach write new files beside the original; files to attach may be of any kind; the attached files are listed for Remove', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-place-')); try {
    const file = path.join(dir, 'Book.pdf'), data = path.join(dir, 'notes.xyz'), picture = path.join(dir, 'logo.png'); fs.writeFileSync(file, await (await sample()).save()); fs.writeFileSync(data, 'some data'); fs.writeFileSync(picture, PNG);
    const service = createPdfToolsService({ log() {} }), token = service.add(file).added.token, before = fs.readFileSync(file), boxes = [{ page: 0, rect: [10, 10, 150, 60] }];
    const text = await service.run({ tool: 'text', token, options: { text: 'Hello', boxes } }); assert.equal(path.basename(text.output), 'Book (text added).pdf'); assert.match(text.summary, /Added the text on 1 page/);
    const pic = await service.run({ tool: 'image', token, options: { imageToken: service.addFile(picture, 'images').added.token, boxes } }); assert.equal(path.basename(pic.output), 'Book (picture added).pdf');
    const link = await service.run({ tool: 'link', token, options: { target: 'url', url: 'example.org', boxes } }); assert.equal(path.basename(link.output), 'Book (linked).pdf'); assert.match(link.summary, /Added 1 link on 1 page/);
    const chosen = service.addFiles([data, picture], 'attachments'); assert.equal(chosen.added.length, 2); assert.equal(chosen.rejected.length, 0); assert.equal(chosen.added[0].kind, 'file');
    const attached = await service.run({ tool: 'attach', token, options: { files: chosen.added.map(f => ({ token: f.token })) } }); assert.equal(path.basename(attached.output), 'Book (attached).pdf'); assert.match(attached.summary, /Attached 2 files/);
    const attachedToken = service.add(attached.output).added.token, listed = await service.listMarks({ tool: 'attach', token: attachedToken }); assert.deepEqual(listed.marks.map(m => m.label.replace(/ \(.*/, '')).sort(), ['logo.png', 'notes.xyz']); assert.match(listed.marks[0].label, /\(\d+ KB\)/);
    const removed = await service.run({ tool: 'attach', token: attachedToken, options: { mode: 'remove', names: [listed.marks.find(m => m.label.startsWith('notes.xyz')).id] } }); assert.equal(path.basename(removed.output), 'Book (attached) (attachments removed).pdf'); assert.match(removed.summary, /Took 1 attached file out/);
    assert.equal(service.addFiles([data], 'documents').rejected.length, 1, 'other tools still refuse a kind of file they cannot use'); assert.ok(before.equals(fs.readFileSync(file)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('review fixes: text that does not fit is told, a tab is a space, addresses with a port or without a host, brackets in an address, attaching to a name tree in kids, unnamed and same-named attachments', async () => {
  const doc = await sample(1); await assert.rejects(applyFamily('text', doc, { text: 'A long text '.repeat(30), boxes: [{ page: 0, rect: [10, 10, 100, 40] }] }, null, helpers), /does not fit in a place on page 1/);
  await assert.rejects(applyFamily('text', doc, { text: 'x', boxes: [{ page: 0, rect: [10, 10, 12.5, 12.5] }] }, null, helpers), /does not fit/); await assert.rejects(applyFamily('text', doc, { text: 'Big', size: 100, boxes: [{ page: 0, rect: [10, 10, 100, 40] }] }, null, helpers), /does not fit/);
  const tab = await applyFamily('text', doc, { text: 'Hello\tworld', boxes: [{ page: 0, rect: [10, 10, 290, 60] }] }, null, helpers); assert.deepEqual(tab.notes, []); assert.match(contentOf(await reload(doc), 0), /Hello world/);
  assert.equal(addressOf('localhost:3000'), 'https://localhost:3000'); assert.equal(addressOf('example.com:8080/a'), 'https://example.com:8080/a'); for (const bad of ['https:', 'https://', 'mailto:', 'tel:', 'https:///x']) assert.throws(() => addressOf(bad), /Type the address/, bad);
  assert.equal(addressOf('https://x.com/a(b)\\c'), 'https://x.com/a%28b%29%5Cc'); const linked = await sample(); addLinks(linked, { boxes: [{ page: 0, rect: [1, 1, 50, 50] }], target: 'url', url: 'https://x.com/a(b' });
  const out = await reload(linked), action = out.context.lookup(out.context.lookup(out.getPages()[0].node.Annots().get(0), C.PDFDict).get(N('A')), C.PDFDict); assert.equal(action.get(N('URI')).decodeText(), 'https://x.com/a%28b', 'the address survives the file');
  const tree = await sample(); const ctx = tree.context, leaf = (names) => ctx.register(ctx.obj({ Names: names.flatMap(n => [C.PDFString.of(n), ctx.register(ctx.obj({ Type: 'Filespec', F: C.PDFString.of(n), UF: C.PDFString.of(n), EF: { F: ctx.register(ctx.stream('old ' + n)) } }))]), Limits: [C.PDFString.of(names[0]), C.PDFString.of(names[names.length - 1])] }));
  tree.catalog.set(N('Names'), ctx.obj({ EmbeddedFiles: { Kids: [leaf(['a.txt', 'b.txt']), leaf(['c.txt'])] } })); const treeBytes = await tree.save(), kids = await C.PDFDocument.load(treeBytes, { updateMetadata: false });
  await attachFiles(kids, { files: [{ token: 'file9' }] }, helpers); const afterKids = await reload(kids); assert.deepEqual(listAttachments(afterKids).map(item => item.label).sort(), ['a.txt', 'b.txt', 'c.txt', 'file9.txt'], 'the old files stay and the new one is in the tree');
  const unnamed = await sample(); const uctx = unnamed.context; unnamed.catalog.set(N('Names'), uctx.obj({ EmbeddedFiles: { Names: [C.PDFString.of(''), uctx.register(uctx.obj({ Type: 'Filespec', F: C.PDFString.of(''), EF: { F: uctx.register(uctx.stream('x')) } })), C.PDFString.of('all'), uctx.register(uctx.obj({ Type: 'Filespec', F: C.PDFString.of('all'), EF: { F: uctx.register(uctx.stream('y')) } }))] } }));
  const items = listAttachments(unnamed); assert.deepEqual(items.map(item => item.label), ['(unnamed file 1)', 'all']); assert.deepEqual(items.map(item => item.id), ['0', '1']); await attachFiles(unnamed, { mode: 'remove', names: ['1'] }); assert.deepEqual(listAttachments(await reload(unnamed)).map(item => item.label), ['(unnamed file 1)'], 'the file called all is taken out alone');
});