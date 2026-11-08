import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import * as C from '@cantoo/pdf-lib';
import { compressPdf, compressImages, compressStreams, measurePpi, unpredict, scan, sweep, Cancelled, PRESETS, ADVANCED_DEFAULTS } from '../src/renderer/pdf-compress.js';

const N = C.PDFName.of;
// a PNG of noise (it does not shrink when it is deflated), RGB 8 bits
function noisePng(width, height) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) crypto.randomBytes(width * 3).copy(rows, y * (width * 3 + 1) + 1);
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8); out.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])) >>> 0, 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
// a codec that saves nothing real: the size of a JPEG follows the dots and the quality
const fakeCodec = { async reencode(source, { scale, quality }) { const width = Math.max(1, Math.round((source.width || 400) * scale)), height = Math.max(1, Math.round((source.height || 300) * scale)); return { bytes: new Uint8Array(Math.round(width * height * 3 * quality / 100 / 8) + 200), width, height }; } };
async function sample() {
  const doc = await C.PDFDocument.create(), page = doc.addPage([300, 400]), image = await doc.embedPng(noisePng(400, 300));
  page.drawImage(image, { x: 10, y: 10, width: 100, height: 75 });   // 400 dots over 100 points = 288 dots per inch
  doc.setTitle('A title'); return C.PDFDocument.load(await doc.save());
}
const imageEntries = doc => [...doc.context.enumerateIndirectObjects()].filter(([, object]) => object.dict && object.dict.get(N('Subtype')) === N('Image'));

test('dots per inch are measured from the page itself, and a predictor is undone', async () => {
  const doc = await sample(), ppi = [...measurePpi(doc).values()]; assert.equal(ppi.length, 1); assert.ok(Math.abs(ppi[0] - 288) < 1, String(ppi[0]));
  assert.deepEqual([...unpredict(Uint8Array.from([1, 5, 1, 1, 1, 1]), 11, 1, 8, 5)], [5, 6, 7, 8, 9], 'PNG "sub" rows');
  assert.deepEqual([...scan(new TextEncoder().encode('q 1 0 0 1 5 5 cm /Im1 Do Q'))].map(item => item.op), ['q', 'cm', 'Do', 'Q']);
});

test('pictures: saved again as a JPEG with fewer dots when the page shows fewer, kept only when smaller; masks, tiny pictures and ones that would not shrink are left alone', async () => {
  const doc = await sample(), [[, before]] = imageEntries(doc), beforeSize = before.getContents().length;
  const report = await compressImages(doc, { quality: 70, downsample: true, above: 200, target: 150 }, fakeCodec);
  assert.equal(report.replaced, 1); assert.ok(report.after < report.before);
  const [[, after]] = imageEntries(doc), width = after.dict.lookup(N('Width')).asNumber(); assert.ok(Math.abs(width - 208) <= 1, 'dots: 400 * 150/288 = 208, got ' + width);
  assert.equal(String(after.dict.lookup(N('Filter'))), '/DCTDecode'); assert.equal(String(after.dict.lookup(N('ColorSpace'))), '/DeviceRGB'); assert.ok(after.getContents().length < beforeSize);
  const same = await sample(); const noDownsample = await compressImages(same, { quality: 70, downsample: false, above: 200, target: 150 }, fakeCodec); assert.equal(noDownsample.replaced, 1);
  assert.equal(imageEntries(same)[0][1].dict.lookup(N('Width')).asNumber(), 400, 'with the dots left as they are, only the quality changes');
  const bigger = await compressImages(await sample(), { quality: 100, downsample: false, above: 200, target: 150 }, { async reencode(source) { return { bytes: new Uint8Array(900000), width: 400, height: 300 }; } }); assert.equal(bigger.replaced, 0); assert.equal(bigger.skipped['not smaller'], 1);
  const masked = await sample(); imageEntries(masked)[0][1].dict.set(N('ImageMask'), C.PDFBool.True); assert.equal((await compressImages(masked, { quality: 70, downsample: true, above: 200, target: 150 }, fakeCodec)).skipped.mask, 1);
  const indexed = await sample(); imageEntries(indexed)[0][1].dict.set(N('ColorSpace'), indexed.context.obj([N('Indexed'), N('DeviceRGB'), 255, indexed.context.obj({})])); assert.equal((await compressImages(indexed, { quality: 70, downsample: true, above: 200, target: 150 }, fakeCodec)).skipped.colors, 1);
  const tiny = await C.PDFDocument.create(); const page = tiny.addPage([100, 100]); page.drawImage(await tiny.embedPng(noisePng(8, 8)), { x: 0, y: 0, width: 50, height: 50 }); const tinyDoc = await C.PDFDocument.load(await tiny.save());
  assert.equal((await compressImages(tinyDoc, { quality: 70, downsample: true, above: 200, target: 150 }, fakeCodec)).skipped.small, 1);
  let stopAt = 0; await assert.rejects(compressImages(await sample(), { quality: 70, downsample: false }, fakeCodec, { isCancelled: () => true }), Cancelled); assert.equal(stopAt, 0);
});

test('streams stored plain are compressed (not the ones the format needs readable); the whole thing: smaller file, thumbnails and metadata gone when asked, the PDF still opens with the same page', async () => {
  const doc = await sample(), ctx = doc.context, plain = ctx.register(C.PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }), Buffer.from('0 0 m 10 10 l S\n'.repeat(400))));
  const metadata = ctx.register(C.PDFRawStream.of(ctx.obj({ Type: 'Metadata', Subtype: 'XML' }), Buffer.from('<x:xmpmeta>'.repeat(200))));
  doc.getPage(0).node.set(N('Foo'), plain); doc.catalog.set(N('Metadata'), metadata); doc.getPage(0).node.set(N('Thumb'), ctx.register(C.PDFRawStream.of(ctx.obj({}), Buffer.alloc(5000, 7))));
  const result = await compressStreams(doc); assert.equal(result.count, 2, 'the form and the thumbnail'); assert.equal(String(ctx.lookup(plain).dict.lookup(N('Filter'))), '/FlateDecode'); assert.equal(ctx.lookup(metadata).dict.has(N('Filter')), false, 'the metadata stays readable');
  const source = await doc.save(), { bytes, report } = await compressPdf(source, { ...ADVANCED_DEFAULTS, metadata: true }, fakeCodec);
  assert.ok(bytes.length < source.length, bytes.length + ' < ' + source.length); assert.equal(report.replaced, 1); assert.equal(report.thumbnails, 1); assert.ok(report.dropped >= 1);
  const out = await C.PDFDocument.load(bytes); assert.equal(out.getPageCount(), 1); assert.equal(out.getTitle(), undefined, 'the metadata went'); assert.equal(out.getPage(0).node.has(N('Thumb')), false); assert.equal(Buffer.from(bytes.subarray(0, 5)).toString('latin1'), '%PDF-');
  const kept = await C.PDFDocument.load((await compressPdf(source, { ...ADVANCED_DEFAULTS, metadata: false, thumbnails: false, streams: false }, fakeCodec)).bytes); assert.equal(kept.getTitle(), 'A title'); assert.equal(kept.getPage(0).node.has(N('Thumb')), true);
});

test('the presets, and the words for a protected or a damaged PDF', async () => {
  assert.deepEqual(Object.keys(PRESETS), ['light', 'balanced', 'strong']); assert.ok(PRESETS.light.quality > PRESETS.balanced.quality && PRESETS.balanced.quality > PRESETS.strong.quality && PRESETS.light.target > PRESETS.strong.target);
  const locked = await C.PDFDocument.create(); locked.addPage([100, 100]); locked.encrypt({ userPassword: '', ownerPassword: 'o', permissions: { printing: false } });
  await assert.rejects(compressPdf(await locked.save(), ADVANCED_DEFAULTS, fakeCodec), /protected.*Unlock PDF/); await assert.rejects(compressPdf(new TextEncoder().encode('not a pdf at all, only words'), ADVANCED_DEFAULTS, fakeCodec), /cannot be read.*Repair PDF/);
});

function noisePngAlpha(width, height) {
  const rows = Buffer.alloc((width * 4 + 1) * height); for (let y = 0; y < height; y++) crypto.randomBytes(width * 4).copy(rows, y * (width * 4 + 1) + 1);
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8); out.writeUInt32BE(zlib.crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])) >>> 0, 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

test('a picture with transparency: the picture is saved again, its soft mask is left alone (it is not a picture to turn into a JPEG), and what the picture said about itself stays', async () => {
  const doc = await C.PDFDocument.create(), page = doc.addPage([300, 400]); page.drawImage(await doc.embedPng(noisePngAlpha(300, 200)), { x: 10, y: 10, width: 100, height: 66 });
  const reloaded = await C.PDFDocument.load(await doc.save()), images = imageEntries(reloaded); assert.equal(images.length, 2, 'the picture and its mask');
  const base = images.find(([, object]) => object.dict.has(N('SMask'))), mask = images.find(([, object]) => !object.dict.has(N('SMask')));
  base[1].dict.set(N('Interpolate'), C.PDFBool.True); base[1].dict.set(N('StructParent'), C.PDFNumber.of(7));
  const report = await compressImages(reloaded, { quality: 60, downsample: false, above: 200, target: 150 }, fakeCodec);
  assert.equal(report.replaced, 1); assert.equal(report.skipped.transparency, 1, 'the mask is left alone');
  const [[, after]] = imageEntries(reloaded).filter(([, object]) => object.dict.has(N('SMask'))); assert.equal(String(after.dict.lookup(N('Filter'))), '/DCTDecode'); assert.equal(after.dict.get(N('SMask')), base[1].dict.get(N('SMask')), 'the soft mask is still the soft mask');
  assert.equal(String(after.dict.lookup(N('Interpolate'))), 'true'); assert.equal(after.dict.lookup(N('StructParent')).asNumber(), 7);
  const maskAfter = imageEntries(reloaded).find(([ref]) => ref === mask[0])[1]; assert.equal(String(maskAfter.dict.lookup(N('Filter'))), '/FlateDecode', 'the mask is as it was'); assert.equal(String(maskAfter.dict.lookup(N('ColorSpace'))), '/DeviceGray');
});

test('dots per inch count the unit of the page (/UserUnit); a gray picture is left as it is (the new one would be RGB); a form used in many places does not make the measuring last for ever', async () => {
  const doc = await sample(); doc.getPage(0).node.set(N('UserUnit'), C.PDFNumber.of(2)); const unit = [...measurePpi(doc).values()][0]; assert.ok(Math.abs(unit - 144) < 1, 'a page of unit 2 shows the picture twice as large: ' + unit);
  const gray = await sample(); imageEntries(gray)[0][1].dict.set(N('ColorSpace'), N('DeviceGray')); assert.equal((await compressImages(gray, { quality: 70, downsample: true, above: 200, target: 150 }, fakeCodec)).skipped.gray, 1);
  const ctx = doc.context, form = ctx.register(C.PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }), Buffer.from('q 1 0 0 1 0 0 cm /Im0 Do Q')));
  const page = doc.getPage(0); const resources = page.node.Resources(); resources.set(N('XObject'), ctx.obj({ Fm0: form })); page.node.set(N('Contents'), ctx.register(C.PDFRawStream.of(ctx.obj({}), Buffer.from('q 1 0 0 1 0 0 cm /Fm0 Do Q '.repeat(5000)))));
  const started = Date.now(); measurePpi(doc); assert.ok(Date.now() - started < 4000, 'five thousand uses of one form: ' + (Date.now() - started) + ' ms');
});
