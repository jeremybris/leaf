import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('@cantoo/pdf-lib');
const { redactPages } = require('../src/main/pdftools/redact.cjs');
const { setProperties } = require('../src/main/pdftools/properties.cjs');
const { sanitize, describe } = require('../src/main/pdftools/sanitize.cjs');
const { createPdfToolsService } = require('../src/main/pdftools/service.cjs');
const stamp = require('../src/main/pdftools/stamp.cjs');
const N = C.PDFName.of;

// three pages; page 2 says SECRETWORD in its text and holds a note, a picture and a form field; the details of the PDF name the author
async function sample() {
  const doc = await C.PDFDocument.create(), font = await doc.embedFont(C.StandardFonts.Helvetica);
  doc.addPage([300, 400]).drawText('FIRSTPAGE', { x: 20, y: 300, font, size: 18 });
  const second = doc.addPage([300, 400]); second.drawText('SECRETWORD', { x: 20, y: 300, font, size: 18 });
  doc.addPage([300, 400]).drawText('THIRDPAGE', { x: 20, y: 300, font, size: 18 });
  const png = await doc.embedPng(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64')); second.drawImage(png, { x: 100, y: 100, width: 50, height: 50 });
  const note = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: C.PDFHexString.fromText('SECRETNOTE'), T: C.PDFHexString.fromText('Reviewer') }));
  second.node.set(N('Annots'), doc.context.obj([note]));
  doc.setTitle('Title SECRETWORD'); doc.setAuthor('Author Name'); doc.setSubject('Subject'); doc.setKeywords(['alpha', 'beta']); doc.setCreator('Maker'); doc.setProducer('Producer');
  const tree = doc.context.register(doc.context.obj({ Type: 'StructTreeRoot', ParentTree: { Nums: [] } })); doc.catalog.set(N('StructTreeRoot'), tree); doc.catalog.set(N('MarkInfo'), doc.context.obj({ Marked: true }));
  const xmp = doc.context.register(doc.context.stream('<x:xmpmeta>XMPDETAIL</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })); doc.catalog.set(N('Metadata'), xmp);
  return doc;
}
const asText = bytes => Buffer.from(bytes).toString('latin1');
const textsOf = async bytes => { const doc = await C.PDFDocument.load(bytes), found = []; for (const [, object] of doc.context.enumerateIndirectObjects()) { try { if (object instanceof C.PDFRawStream) found.push(Buffer.from(C.decodePDFRawStream(object).decode()).toString('latin1').replace(/<([0-9A-Fa-f]{4,})>/g, (all, hex) => Buffer.from(hex, 'hex').toString('latin1'))); } catch {} } return found.join('\n'); };

test('Redact pages: the pages chosen are covered and everything that was on them is gone from the file; the other pages are not touched', async () => {
  const doc = await C.PDFDocument.load(await (await sample()).save(), { updateMetadata: false }), result = redactPages(doc, { pages: '2' }, stamp.repairPageTree(doc));
  assert.equal(result.redacted, 1); assert.ok(result.notes.some(note => /tags/.test(note)));
  const bytes = await doc.save(), all = await textsOf(bytes);
  assert.ok(!/SECRETWORD|SECRETNOTE/.test(all), 'no text of the covered page is in any stream'); assert.ok(/FIRSTPAGE/.test(all) && /THIRDPAGE/.test(all), 'the other pages keep their text');
  const again = await C.PDFDocument.load(bytes), second = again.getPages()[1];
  assert.equal(again.getPageCount(), 3); assert.ok(!second.node.has(N('Annots')) && !second.node.has(N('Thumb')), 'the notes of the page are gone'); assert.ok(!again.catalog.has(N('StructTreeRoot')) && !again.catalog.has(N('MarkInfo')), 'the tags are gone');
  const contents = again.context.lookup(second.node.get(N('Contents'))); assert.match(Buffer.from(C.decodePDFRawStream(contents).decode()).toString('latin1'), /^q 0 0 0 rg 0 0 300 400 re f Q/);
  const imageStreams = [...again.context.enumerateIndirectObjects()].filter(([, object]) => object instanceof C.PDFRawStream && String(object.dict.get(N('Subtype'))) === '/Image'); assert.equal(imageStreams.length, 0, 'the picture of the covered page is not in the file');
});

test('Redact pages: a colour, pages named twice, a damaged list of pages, no pages given; the words are in plain language', async () => {
  const doc = await sample(); redactPages(doc, { pages: '1, 3-', fill: 'white' }, null);
  const bytes = await doc.save(), all = await textsOf(bytes); assert.ok(!/FIRSTPAGE|THIRDPAGE/.test(all) && /SECRETWORD/.test(all)); assert.match(all, /1 1 1 rg/);
  assert.throws(() => redactPages(doc, { pages: '' }), /Say which pages/); assert.throws(() => redactPages(doc, { pages: '2', fill: 'pink' }), /color/); assert.throws(() => redactPages(doc, { pages: '9' }), /3 pages/);
  assert.throws(() => redactPages(doc, { pages: '1' }, { declared: 5, listed: 3 }), /list of pages in this PDF is damaged/);
});

test('Set properties: the fields given are set or taken away, the others stay; the XMP copy goes unless it is to stay; nothing to change is refused', async () => {
  const doc = await sample(); const result = setProperties(doc, { title: 'Ünïcode Title', author: '', subject: 'S' });
  assert.equal(result.set, 2); assert.equal(result.removed, 1); assert.equal(result.xmp, true);
  const again = await C.PDFDocument.load(await doc.save(), { updateMetadata: false });
  assert.equal(again.getTitle(), 'Ünïcode Title'); assert.equal(again.getAuthor(), undefined); assert.equal(again.getSubject(), 'S'); assert.equal(again.getCreator(), 'Maker', 'a field not given stays'); assert.ok(!again.catalog.has(N('Metadata')));
  const kept = await sample(); assert.equal(setProperties(kept, { title: 'T', keepXmp: true }).xmp, false); assert.ok(kept.catalog.has(N('Metadata')));
  assert.throws(() => setProperties(kept, {}), /at least one/); assert.throws(() => setProperties(kept, { title: 'x'.repeat(1001) }), /too long/); assert.throws(() => setProperties(kept, { title: 5 }), /text/);
});

test('Sanitize document: only the kinds chosen are taken out; a kind with nothing in the PDF reports nothing', async () => {
  const doc = await sample(); const result = sanitize(doc, { kinds: ['metadata', 'comments'] });
  assert.deepEqual(describe(result.report).sort(), ['XMP details', 'notes, links and marks on the pages', 'the details of the PDF'].sort());
  const bytes = await doc.save(), all = await textsOf(bytes), again = await C.PDFDocument.load(bytes, { updateMetadata: false });
  assert.ok(!/SECRETNOTE|<x:xmpmeta>/.test(all) && !again.getAuthor() && !again.getTitle(), 'the note, the XMP and the details are gone'); assert.match(all, /SECRETWORD/, 'the pages are not changed');
  const none = await sample(); assert.deepEqual(describe(sanitize(none, { kinds: ['bookmarks', 'form-fields', 'attachments'] }).report), []);
  assert.throws(() => sanitize(none, { kinds: [] }), /Choose what/); assert.throws(() => sanitize(none, { kinds: ['everything'] }), /not known/);
});

test('Sanitize document: links with actions, the action that runs on opening, scripts and the form are taken out when asked', async () => {
  const doc = await sample(), context = doc.context, first = doc.getPages()[0];
  const link = context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 20, 20], A: { S: 'URI', URI: C.PDFString.of('https://example.org') } })); first.node.set(N('Annots'), context.obj([link]));
  doc.catalog.set(N('OpenAction'), context.obj({ S: 'JavaScript', JS: C.PDFString.of('app.alert(1)') })); doc.catalog.set(N('AcroForm'), context.obj({ Fields: [] }));
  const result = sanitize(doc, { kinds: ['links-actions-scripts', 'form-fields'] }), again = await C.PDFDocument.load(await doc.save(), { updateMetadata: false });
  assert.ok(result.report.annots >= 1 && result.report.OpenAction === 1 && result.report.acroForm === 1);
  assert.ok(!again.catalog.has(N('OpenAction')) && !again.catalog.has(N('AcroForm')) && !again.getPages()[0].node.has(N('Annots')) || again.getPages()[0].node.lookup(N('Annots')).size() === 0);
});

test('the service: the three tools write a new file beside the original (never over it) and tell what they did; Sanitize with nothing to take out writes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-redact-')); try {
    const file = path.join(dir, 'Book.pdf'); fs.writeFileSync(file, await (await sample()).save()); const before = fs.readFileSync(file);
    const service = createPdfToolsService({ log() {} }), token = service.add(file).added.token;
    const covered = await service.run({ tool: 'redact-pages', token, options: { pages: '2', fill: 'black' } });
    assert.equal(path.basename(covered.output), 'Book (redacted).pdf'); assert.match(covered.summary, /Covered 1 page/); assert.ok(!/SECRETWORD/.test(await textsOf(fs.readFileSync(covered.output))));
    const props = await service.run({ tool: 'properties', token, options: { title: 'New title' } }); assert.equal(path.basename(props.output), 'Book (updated).pdf'); assert.match(props.summary, /Set the properties/);
    const clean = await service.run({ tool: 'sanitize', token, options: { kinds: ['metadata', 'comments'] } }); assert.equal(path.basename(clean.output), 'Book (sanitized).pdf'); assert.match(clean.summary, /^Took out /);
    const plain = path.join(dir, 'Plain.pdf'); const bare = await C.PDFDocument.create(); bare.addPage([100, 100]); bare.context.trailerInfo.Info = undefined; fs.writeFileSync(plain, await bare.save({ updateFieldAppearances: false }));
    const bareToken = service.add(plain).added.token; await assert.rejects(service.run({ tool: 'sanitize', token: bareToken, options: { kinds: ['bookmarks'] } }), /Nothing of the kinds you chose/);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['Book (redacted).pdf', 'Book (sanitized).pdf', 'Book (updated).pdf', 'Book.pdf', 'Plain.pdf'], 'nothing else was written'); assert.ok(before.equals(fs.readFileSync(file)), 'the original is untouched');
    await assert.rejects(service.saveBytes({ tool: 'redact', token, bytes: Buffer.from('%PDF-1.7 hello world'), pages: 0, marks: 0 }), /No page was covered/);
    const saved = await service.saveBytes({ tool: 'redact', token, bytes: Buffer.from('%PDF-1.7 larger than the original is fine for a redaction'.padEnd(fs.statSync(file).size + 50, ' ')), pages: 2, marks: 3 });
    assert.match(saved.summary, /Covered 3 places on 2 pages/); assert.equal(path.basename(saved.output), 'Book (redacted) (2).pdf');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Redact pages: resources kept on the page tree (inherited by the pages) are given to the pages, and the shared list is told', async () => {
  const doc = await C.PDFDocument.load(await (await sample()).save(), { updateMetadata: false }), root = doc.catalog.lookup(N('Pages'), C.PDFDict), second = doc.getPages()[1];
  root.set(N('Resources'), second.node.get(N('Resources'))); for (const page of doc.getPages()) if (page !== second) page.node.delete(N('Resources')); second.node.delete(N('Resources'));
  const done = redactPages(doc, { pages: '2' }, null); assert.ok(done.notes.some(note => /shared by all/.test(note)));
  const again = await C.PDFDocument.load(await doc.save(), { updateMetadata: false }), images = [...again.context.enumerateIndirectObjects()].filter(([, o]) => o instanceof C.PDFRawStream && String(o.dict.get(N('Subtype'))) === '/Image');
  assert.ok(images.length <= 1, 'a picture that other pages may use stays'); assert.ok(!again.catalog.lookup(N('Pages'), C.PDFDict).has(N('Resources')), 'the page tree no longer holds resources');
  assert.ok(again.getPages()[0].node.has(N('Resources')) && again.getPages()[2].node.has(N('Resources')), 'every page has its own');
});

test('Sanitize document: actions of bookmarks and of form fields go with the links', async () => {
  const doc = await sample(), ctx = doc.context, item = ctx.register(ctx.obj({ Title: C.PDFHexString.fromText('Go'), A: { S: 'JavaScript', JS: C.PDFString.of('app.alert(1)') } }));
  doc.catalog.set(N('Outlines'), ctx.obj({ Type: 'Outlines', First: item, Last: item, Count: 1 })); const field = ctx.register(ctx.obj({ FT: 'Tx', T: C.PDFString.of('f'), AA: { K: { S: 'JavaScript', JS: C.PDFString.of('x') } } })); doc.catalog.set(N('AcroForm'), ctx.obj({ Fields: [field] }));
  const result = sanitize(doc, { kinds: ['links-actions-scripts'] }), all = (await textsOf(await doc.save())) + Buffer.from(await doc.save()).toString('latin1');
  assert.ok(result.report.actions >= 1 && result.report.AA >= 1); assert.ok(!/app\.alert/.test(all)); assert.ok(describe(result.report).includes('actions on bookmarks and form fields'));
});