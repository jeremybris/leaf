// Run with: node --test
// Pictures into a PDF: JPEG and PNG go in as they are; what cannot is named; the file is a valid PDF that pdf.js opens, with the pictures decoded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const pdf = require('../src/main/convert/pdf-write.cjs');

const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAUEBAQEAwUEBAQGBQUGCA0ICAcHCBALDAkNExAUExIQEhIUFx0ZFBYcFhISGiMaHB4fISEhFBkkJyQgJh0gISD/2wBDAQUGBggHCA8ICA8gFRIVICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICD/wAARCAAQABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDw+x8KdP3f6V01j4U6fuv0r1Kx8KdP3f6V01j4U6fuv0r01j4U6fu/wBK9PFcQeZ81kPFO3vHltj4U6fuv0or3mx8KdP3f6UV8zV4g97c/bsDxT+5XvH/2Q==', 'base64');
const GIF = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(zipio.crc32(body), 8 + data.length); return o; };
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function makePng({ width = 60, height = 40, colorType = 2, bitDepth = 8, interlace = 0, palette = null, trns = false } = {}) {
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType], bytesPerRow = Math.ceil(width * channels * bitDepth / 8), rows = [];
  for (let y = 0; y < height; y++) { const row = Buffer.alloc(1 + bytesPerRow); for (let x = 0; x < bytesPerRow; x++) row[1 + x] = colorType === 3 ? (bitDepth === 8 ? (x + y) % 4 : 0x1b) : (x * 7 + y * 5) & 255; rows.push(row); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = bitDepth; ihdr[9] = colorType; ihdr[12] = interlace;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), ...(palette ? [chunk('PLTE', palette)] : []), ...(trns ? [chunk('tRNS', Buffer.from([0]))] : []), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
const PALETTE = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0]);

test('classifyImage: JPEG and plain PNG go in as they are; everything else is named and needs a conversion', () => {
  assert.deepEqual(pdf.classifyImage(JPEG), { kind: 'jpeg', embeddable: true, width: 24, height: 16, components: 3, adobe: null });
  const rgb = pdf.classifyImage(makePng()); assert.equal(rgb.embeddable, true); assert.equal(rgb.width, 60); assert.equal(rgb.height, 40);
  assert.equal(pdf.classifyImage(makePng({ colorType: 0 })).embeddable, true); assert.equal(pdf.classifyImage(makePng({ colorType: 3, palette: PALETTE })).embeddable, true); assert.equal(pdf.classifyImage(makePng({ colorType: 0, bitDepth: 16 })).embeddable, true);
  for (const [options, reason] of [[{ colorType: 6, bitDepth: 16 }, /16-bit PNG with transparency/], [{ colorType: 4, bitDepth: 16 }, /16-bit PNG with transparency/], [{ interlace: 1 }, /interlaced/], [{ colorType: 3, palette: PALETTE, trns: true }, /transparent colour/], [{ colorType: 3 }, /palette/]]) { const info = pdf.classifyImage(makePng(options)); assert.equal(info.embeddable, false, JSON.stringify(options)); assert.match(info.reason, reason); }
  for (const colorType of [4, 6]) { const info = pdf.classifyImage(makePng({ colorType })); assert.equal(info.embeddable, true, 'a PNG with an alpha channel goes in with a soft mask'); assert.equal(info.alpha, true); }
  const gif = pdf.classifyImage(GIF); assert.equal(gif.embeddable, false); assert.match(gif.reason, /GIF/); assert.equal(pdf.classifyImage(Buffer.from('not a picture at all')).kind, 'unknown');
  const progressive = Buffer.from(JPEG); const sof = progressive.indexOf(Buffer.from([0xff, 0xc0])); progressive[sof + 1] = 0xc2; assert.equal(pdf.classifyImage(progressive).embeddable, true, 'progressive JPEG is fine');
  const arithmetic = Buffer.from(JPEG); arithmetic[sof + 1] = 0xc9; assert.match(pdf.classifyImage(arithmetic).reason, /arithmetic/); const twelve = Buffer.from(JPEG); twelve[sof + 4] = 12; assert.match(pdf.classifyImage(twelve).reason, /12 bits/);
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-pdf-'));
async function load(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  return task.promise;
}

test('pdf: pages of JPEG, RGB PNG, palette PNG and gray PNG are written as a valid PDF that pdf.js opens, at the size asked for, with every picture decoded', async () => {
  const dir = tmp(), file = path.join(dir, 'out.pdf');
  const writer = await pdf.PdfFileWriter.create(file, { size: 'image', title: 'Café 中' });
  const sizes = []; for (const data of [JPEG, makePng(), makePng({ colorType: 3, palette: PALETTE, bitDepth: 8 }), makePng({ colorType: 0, width: 33, height: 21 })]) sizes.push(await writer.addPage(data));
  await writer.close();
  assert.deepEqual(sizes.map(s => [s.width, s.height]), [[24, 16], [60, 40], [60, 40], [33, 21]]);
  const bytes = fs.readFileSync(file); assert.equal(bytes.toString('latin1', 0, 8), '%PDF-1.5'); assert.ok(bytes.toString('latin1').trimEnd().endsWith('%%EOF'));
  const doc = await load(file); assert.equal(doc.numPages, 4);
  const view = async n => { const page = await doc.getPage(n); const v = page.getViewport({ scale: 1 }); return [Math.round(v.width * 100) / 100, Math.round(v.height * 100) / 100]; };
  assert.deepEqual(await view(1), [11.52, 7.68]); assert.deepEqual(await view(2), [28.8, 19.2], 'a picture at 150 dpi');
  const info = await doc.getMetadata(); assert.equal(info.info.Title, 'Café 中'); assert.equal(info.info.Producer, 'Leaf Book Library');
  for (let n = 1; n <= 4; n++) {
    const page = await doc.getPage(n), ops = await page.getOperatorList(), index = ops.fnArray.findIndex(code => code === 85 || code === 86 || code === 83 || code === 82), name = ops.argsArray[index] && ops.argsArray[index][0];
    assert.ok(name, 'page ' + n + ' paints a picture');
    const image = await new Promise(resolve => page.objs.get(name, resolve)); assert.ok(image && image.width > 0 && image.height > 0, 'page ' + n + ' picture decoded: ' + (image && image.width + 'x' + image.height));
    assert.ok(image.data ? image.data.length > 0 : image.bitmap, 'pixels');
  }
  const a4 = path.join(dir, 'a4.pdf'); const w2 = await pdf.PdfFileWriter.create(a4, { size: 'a4' }); await w2.addPage(makePng({ width: 100, height: 50 })); await w2.addPage(makePng({ width: 50, height: 100 })); await w2.close();
  const d2 = await load(a4), p1 = (await d2.getPage(1)).getViewport({ scale: 1 }), p2 = (await d2.getPage(2)).getViewport({ scale: 1 });
  assert.deepEqual([Math.round(p1.width), Math.round(p1.height)], [842, 595], 'a wide picture on a landscape A4'); assert.deepEqual([Math.round(p2.width), Math.round(p2.height)], [595, 842]);
  const letter = path.join(dir, 'l.pdf'); const w3 = await pdf.PdfFileWriter.create(letter, { size: 'letter' }); await w3.addPage(JPEG); await w3.close(); assert.deepEqual([Math.round((await (await load(letter)).getPage(1)).getViewport({ scale: 1 }).width)], [792], 'a landscape picture gets a landscape letter page');
});

test('pdf: a picture that cannot go in as it is is refused with the reason, no PDF without pages is written, a file is never overwritten, and an aborted PDF leaves nothing', async () => {
  const dir = tmp(), file = path.join(dir, 'x.pdf'); const writer = await pdf.PdfFileWriter.create(file);
  await assert.rejects(() => writer.addPage(GIF), /GIF picture/); await assert.rejects(() => writer.addPage(makePng({ colorType: 6, bitDepth: 16 })), /transparency/); await assert.rejects(() => writer.close(), /no pages/);
  await assert.rejects(() => pdf.PdfFileWriter.create(file), /EEXIST/);
  const second = await pdf.PdfFileWriter.create(path.join(dir, 'y.pdf')); await second.addPage(JPEG); await second.abort(); assert.equal(fs.existsSync(path.join(dir, 'y.pdf')), false);
});

test('pdf: hundreds of pages are written and read back; a CMYK Adobe JPEG gets its inverted decode array', async () => {
  const dir = tmp(), file = path.join(dir, 'big.pdf'), writer = await pdf.PdfFileWriter.create(file);
  for (let i = 0; i < 300; i++) await writer.addPage(i % 2 ? JPEG : makePng({ width: 30 + (i % 7), height: 20 }));
  await writer.close(); const doc = await load(file); assert.equal(doc.numPages, 300);
  const cmyk = Buffer.from(JPEG); const sof = cmyk.indexOf(Buffer.from([0xff, 0xc0])); cmyk[sof + 9] = 4; const adobe = Buffer.concat([cmyk.subarray(0, 2), Buffer.from([0xff, 0xee, 0x00, 0x0e]), Buffer.from('Adobe'), Buffer.from([0, 100, 0, 0, 0, 0, 2]), cmyk.subarray(2)]);
  const info = pdf.classifyImage(adobe); assert.equal(info.components, 4); assert.deepEqual(info.adobe, { transform: 2 });
  const file2 = path.join(dir, 'cmyk.pdf'); const w2 = await pdf.PdfFileWriter.create(file2); await w2.addPage(adobe); await w2.close(); assert.match(fs.readFileSync(file2).toString('latin1'), /\/DeviceCMYK[^>]*\/Decode \[1 0 1 0 1 0 1 0\]/);
});

// ---- PNG with an alpha channel: the rows are unfiltered, colour and alpha go in as two streams (1.8.75; the pages Leaf makes from a PDF are such PNGs)
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
function filteredPng({ width, height, colorType, alphaOf }) {
  const channels = colorType === 6 ? 4 : 2, stride = width * channels, pixels = [], rows = [];
  for (let y = 0; y < height; y++) { const line = Buffer.alloc(stride); for (let x = 0; x < width; x++) for (let k = 0; k < channels; k++) line[x * channels + k] = k === channels - 1 ? alphaOf(x, y) : (x * 13 + y * 29 + k * 61) & 255; pixels.push(line); }
  for (let y = 0; y < height; y++) {
    const type = y % 5, line = pixels[y], before = y ? pixels[y - 1] : Buffer.alloc(stride), out = Buffer.alloc(1 + stride); out[0] = type;
    for (let i = 0; i < stride; i++) { const a = i >= channels ? line[i - channels] : 0, b = before[i], c = i >= channels ? before[i - channels] : 0; const predicted = [0, a, b, (a + b) >> 1, paeth(a, b, c)][type]; out[1 + i] = (line[i] - predicted) & 255; }
    rows.push(out);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = colorType;
  return { data: Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]), pixels };
}
// The image objects of a PDF written by PdfFileWriter, with their dictionaries and their inflated streams.
function pdfImages(file) {
  const bytes = fs.readFileSync(file), text = bytes.toString('latin1'), found = [];
  for (const match of text.matchAll(/(\d+) 0 obj\n<< (\/Type \/XObject [^\n]*?) \/Length (\d+) >>\nstream\n/g)) { const start = match.index + match[0].length; found.push({ number: Number(match[1]), dict: match[2], data: zlib.inflateSync(bytes.subarray(start, start + Number(match[3]))) }); }
  return found;
}

test('pdf: a PNG with alpha (every filter type of its rows) goes in as colour + soft mask and its pixels come out exactly; an opaque one needs no mask; grey + alpha works too', async () => {
  const dir = tmp(), file = path.join(dir, 'alpha.pdf'), writer = await pdf.PdfFileWriter.create(file);
  const rgba = filteredPng({ width: 21, height: 11, colorType: 6, alphaOf: (x, y) => (x * 9 + y * 17) & 255 }), opaque = filteredPng({ width: 8, height: 6, colorType: 6, alphaOf: () => 255 }), grey = filteredPng({ width: 9, height: 7, colorType: 4, alphaOf: (x, y) => 255 - x * 20 - y });
  for (const image of [rgba, opaque, grey]) { const info = pdf.classifyImage(image.data); assert.equal(info.embeddable, true); await writer.addPage(image.data); }
  await writer.close();
  const images = pdfImages(file).sort((a, b) => a.number - b.number); assert.equal(images.length, 5, 'rgba + mask, opaque (no mask), grey + mask');
  const [color, mask, opaqueColor, greyColor, greyMask] = images;
  assert.match(color.dict, /\/ColorSpace \/DeviceRGB/); assert.match(color.dict, /\/SMask \d+ 0 R/); assert.ok(!/\/Predictor/.test(color.dict));
  assert.match(mask.dict, /\/ColorSpace \/DeviceGray/); assert.equal(color.dict.match(/\/SMask (\d+) 0 R/)[1], String(mask.number), 'the mask is the object the picture points at');
  const same = (colorData, maskData, source, channels) => { const colors = channels - 1; for (let y = 0; y < source.pixels.length; y++) for (let x = 0; x < source.pixels[y].length / channels; x++) { for (let k = 0; k < colors; k++) assert.equal(colorData[(y * source.pixels[y].length / channels + x) * colors + k], source.pixels[y][x * channels + k], 'colour at ' + x + ',' + y); if (maskData) assert.equal(maskData[y * source.pixels[y].length / channels + x], source.pixels[y][x * channels + colors], 'alpha at ' + x + ',' + y); } };
  same(color.data, mask.data, rgba, 4);
  assert.ok(!/\/SMask/.test(opaqueColor.dict), 'no mask for a picture without see-through parts'); same(opaqueColor.data, null, opaque, 4);
  assert.match(greyColor.dict, /\/ColorSpace \/DeviceGray/); assert.match(greyColor.dict, /\/SMask/); same(greyColor.data, greyMask.data, grey, 2);
  const doc = await load(file); assert.equal(doc.numPages, 3);
  for (let n = 1; n <= 3; n++) { const page = await doc.getPage(n), ops = await page.getOperatorList(), index = ops.fnArray.findIndex(code => code === 85 || code === 86 || code === 83 || code === 82); const image = await new Promise(resolve => page.objs.get(ops.argsArray[index][0], resolve)); assert.ok(image && image.width > 0, 'pdf.js decodes page ' + n); }
});

test('pdf: a damaged alpha PNG (its picture data too short) is refused and leaves the PDF unwritten', async () => {
  const good = filteredPng({ width: 10, height: 10, colorType: 6, alphaOf: () => 7 }).data, bad = Buffer.from(good);
  const at = bad.indexOf(Buffer.from('IDAT')), length = bad.readUInt32BE(at - 4); bad.fill(0, at + 12, at + 4 + length - 8);
  const dir = tmp(), writer = await pdf.PdfFileWriter.create(path.join(dir, 'bad.pdf'));
  await assert.rejects(() => writer.addPage(bad), /too short|incorrect|invalid|unexpected|PNG/i); await writer.abort(); assert.equal(fs.existsSync(path.join(dir, 'bad.pdf')), false);
});