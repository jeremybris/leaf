// Run with: node --test
// Edit > Insert Pages (1.9.15): the order the numbers in the names of the pictures make (and the message when there is none), where the pictures go, the PDF made of the pictures (a JPEG as it is, everything else flate-compressed,
// transparency as a soft mask) put into a real book with the real PDF.js (the bookmarks and links follow their pages), the window for the place, the menu (the four items only while a PDF is open), and the file window of the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { numbersInName, orderPictures, unclearOrderMessage, UNCLEAR_ORDER_TITLE, insertPlan, insertPageInfos, describeInsert, landingPage, formatPageList } from '../src/renderer/page-edit.js';
import { jpegInfo, isJpeg, placeInPage, orientationMatrix, splitPixels, picturesPdf, PicturePdfError, MAX_PICTURE_PIXELS } from '../src/renderer/pictures-pdf.js';
import { insertLabels } from '../src/renderer/pdf-restore.js';
import { labelledPdf } from './pdf-fixtures.mjs';
import { createPageOrganizer } from '../src/renderer/page-organizer.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const reader = read('../src/renderer/reader.js'), main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), src = read('../src/renderer/src.js'), html = read('../src/renderer/index.html');
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);

// ---------------------------------------------------------------------------------------------------- the order
test('the order is the order of the numbers in the names: "daw 4", "sdve 5", "qwd 7" go in as 4, 5, 7 (the letters, the extension and the order they were chosen in do not matter)', () => {
  assert.deepEqual(orderPictures(['qwd 7.png', 'daw 4.jpg', 'sdve 5.webp']), { order: [1, 2, 0] });
  assert.deepEqual(orderPictures(['daw 4', 'sdve 5', 'qwd 7']), { order: [0, 1, 2] }, 'names with no extension');
  assert.deepEqual(orderPictures(['a 10.png', 'b 2.png', 'c 33.png', 'd 9.png']), { order: [1, 3, 0, 2] }, 'numbers are compared as numbers: 2, 9, 10, 33');
  assert.deepEqual(orderPictures(['IMG_0007.jpg', 'IMG_0005.jpg', 'IMG_0006.jpg']), { order: [1, 2, 0] }, 'zeros in front do not matter');
  assert.deepEqual(orderPictures(['only 1.png']), { order: [0] }, 'one picture is a list of one');
  assert.deepEqual(orderPictures(['page 3 of 10.png', 'page 2 of 10.png']), { order: [1, 0] }, 'the first number of a name decides, the next one only when the first are equal');
  assert.deepEqual(orderPictures(['b 2 of 5.png', 'a 1 of 9.png']), { order: [1, 0] }, 'the FIRST number decides even when the last one is the larger: 1 of 9 comes before 2 of 5');
  assert.deepEqual(numbersInName('daw 4.jpg'), [4]); assert.deepEqual(numbersInName('C:\\scans\\2024\\daw 4.jpg'), [4], 'the folder is not part of the name');
  assert.deepEqual(numbersInName('front cover.png'), []); assert.deepEqual(numbersInName('scan.2.png'), [2]); assert.deepEqual(numbersInName('4.png'), [4]); assert.deepEqual(numbersInName('４.png'), [4], 'full-width digits');
  assert.deepEqual(numbersInName(undefined), []);
});

test('no number in a name, or the same number twice: the order is unclear and the message says so and names the pictures', () => {
  const none = orderPictures(['daw 4.jpg', 'cover.png', 'sdve 5.jpg', 'back.png']);
  assert.equal(none.error, 'unnumbered'); assert.deepEqual(none.unnumbered, ['cover.png', 'back.png']);
  assert.equal(UNCLEAR_ORDER_TITLE, 'The order of the pictures is unclear');
  const text = unclearOrderMessage(none);
  assert.match(text, /^It is unclear in which order the pictures should be placed in the book, because they are not numbered\./); assert.match(text, /"cover\.png", "back\.png"/); assert.doesNotMatch(text, /daw 4/, 'a numbered picture is not blamed');
  const one = orderPictures(['cover.png']); assert.equal(one.error, 'unnumbered', 'a single picture with no number asks nothing different'); assert.match(unclearOrderMessage(one), /not numbered/);
  const same = orderPictures(['a 4.png', 'b 5.png', 'c 4.png']); assert.equal(same.error, 'same'); assert.deepEqual(same.same, [['a 4.png', 'c 4.png']]);
  assert.match(unclearOrderMessage(same), /"a 4\.png", "c 4\.png" have the same number/);
  assert.equal(orderPictures([]).error, 'unchosen'); assert.equal(orderPictures(undefined).error, 'unchosen');
});

test('where they go: in front of a page (or the end); the new pages, PDF.js\'s insertAfter, the words and the page the reader opens on', () => {
  assert.deepEqual(insertPlan(20, 3, 12), { before: 12, pages: [12, 13, 14], after: 10, total: 23 });
  assert.deepEqual(insertPlan(20, 1, 1), { before: 1, pages: [1], after: -1, total: 21 }, 'at the front'); assert.deepEqual(insertPlan(20, 2, 21), { before: 21, pages: [21, 22], after: 19, total: 22 }, 'at the end');
  assert.ok(insertPlan(20, 3, 22).error && insertPlan(20, 3, 0).error && insertPlan(20, 3, 2.5).error && insertPlan(20, 0, 3).error && insertPlan(20, 3, null).error);
  assert.deepEqual(insertPlan(1, 1, 2), { before: 2, pages: [2], after: 0, total: 2 }, 'a book of one page takes pictures too');
  const bytes = new Uint8Array([1, 2, 3]); assert.deepEqual(insertPageInfos(bytes, 12), [{ document: null }, { document: bytes, insertAfter: 10 }], 'the book as it is, then the pictures after the page that comes before them');
  assert.equal(describeInsert(3, 20, 12), 'Insert 3 pictures in front of page 12. They will be pages 12-14.'); assert.equal(describeInsert(1, 20, 21), 'Insert 1 picture at the end of the book. It will be page 21.');
  assert.equal(landingPage('insert', [], [12, 13, 14]), 12, 'the first picture'); assert.equal(landingPage('insert', [], []), 1); assert.equal(formatPageList([21, 22, 23]), '21-23');
});

// ---------------------------------------------------------------------------------------------------- the PDF of the pictures
// a colour profile that is whole: its size says its length, 'acsp' at 36, the colour space at 16
function fakeIcc({ length = 300, space = 'RGB ', declared = length, signature = 'acsp' } = {}) {
  const bytes = new Uint8Array(length); bytes[0] = (declared >>> 24) & 255; bytes[1] = (declared >>> 16) & 255; bytes[2] = (declared >>> 8) & 255; bytes[3] = declared & 255;
  for (let k = 0; k < 4; k++) { bytes[16 + k] = space.charCodeAt(k); bytes[36 + k] = signature.charCodeAt(k); }
  for (let k = 128; k < length; k++) bytes[k] = k & 255;
  return bytes;
}
// the profile in APP2 pieces of `piece` bytes (ICC_PROFILE, the number of the piece, how many there are); `skip`: a piece left out
function iccSegments(profile, piece = 100, skip = 0) {
  const count = Math.ceil(profile.length / piece), out = [];
  for (let at = 0; at < count; at++) { if (at + 1 === skip) continue; const chunk = profile.subarray(at * piece, (at + 1) * piece), length = 2 + 12 + 2 + chunk.length; out.push([0xff, 0xe2, length >> 8, length & 255, ...Array.from('ICC_PROFILE', ch => ch.charCodeAt(0)), 0, at + 1, count, ...chunk]); }
  return out;
}
function fakeJpeg({ width = 40, height = 30, components = 3, marker = 0xc0, precision = 8, orientation = 0, payload = 0, app2 = [] } = {}) {
  const parts = [[0xff, 0xd8]];
  for (const segment of app2) parts.push(segment);
  if (orientation) parts.push([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0]);
  parts.push([0xff, marker, 0x00, 8 + components * 3, precision, height >> 8, height & 255, width >> 8, width & 255, components]); for (let c = 0; c < components; c++) parts.push([c + 1, 0x11, 0]);
  parts.push([0xff, 0xda, 0x00, 0x02, 1, 2, 3, 4, 5], Array.from({ length: payload }, (_x, at) => (at % 7) * 3), [0xff, 0xd9]); return Uint8Array.from(parts.flat());
}

test('a JPEG goes in as it is unless it cannot (CMYK, arithmetic, 12 bits); one the camera stored turned goes in as it is too; the size is read from its frame', () => {
  const plain = jpegInfo(fakeJpeg({ width: 1200, height: 800 })); assert.deepEqual([plain.width, plain.height, plain.components, plain.progressive, plain.embeddable, plain.orientation], [1200, 800, 3, false, true, 1]);
  assert.equal(jpegInfo(fakeJpeg({ components: 1 })).embeddable, true); assert.equal(jpegInfo(fakeJpeg({ marker: 0xc2 })).progressive, true); assert.equal(jpegInfo(fakeJpeg({ marker: 0xc2 })).embeddable, true);
  for (const [options, word] of [[{ components: 4 }, /4 color channels/], [{ marker: 0xc9 }, /arithmetic/], [{ precision: 12 }, /12 bits/]]) { const info = jpegInfo(fakeJpeg(options)); assert.equal(info.embeddable, false, JSON.stringify(options)); assert.match(info.reason, word); }
  for (const orientation of [2, 3, 4, 5, 6, 7, 8]) { const info = jpegInfo(fakeJpeg({ orientation })); assert.equal(info.embeddable, true, 'orientation ' + orientation + ' goes in as it is, drawn turned'); assert.equal(info.orientation, orientation); }
  assert.equal(jpegInfo(fakeJpeg({ orientation: 1 })).embeddable, true, 'upright is as it is'); assert.equal(jpegInfo(fakeJpeg({ orientation: 9 })).orientation, 1, 'an orientation that does not exist is no orientation');
  assert.equal(jpegInfo(new Uint8Array([1, 2, 3, 4])).embeddable, false); assert.equal(jpegInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])).embeddable, false, 'no frame: no size');
  assert.equal(isJpeg(fakeJpeg()), true); assert.equal(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), false);
});

test('the colour profile of a JPEG is read when it is whole (in any number of pieces) and fits the picture; a broken or foreign one is left out', () => {
  const profile = fakeIcc({ length: 450 });
  const whole = jpegInfo(fakeJpeg({ app2: iccSegments(profile, 100) })); assert.ok(whole.profile, 'five pieces of it'); assert.deepEqual([...whole.profile.bytes], [...profile]); assert.equal(whole.profile.components, 3);
  assert.deepEqual([...jpegInfo(fakeJpeg({ app2: iccSegments(profile, 1000) })).profile.bytes], [...profile], 'one piece');
  assert.equal(jpegInfo(fakeJpeg({ app2: iccSegments(profile, 100, 3) })).profile, null, 'a piece missing');
  assert.equal(jpegInfo(fakeJpeg({ app2: iccSegments(fakeIcc({ length: 450, declared: 449 }), 100) })).profile, null, 'its size does not say its length');
  assert.equal(jpegInfo(fakeJpeg({ app2: iccSegments(fakeIcc({ length: 450, signature: 'xxxx' }), 100) })).profile, null, 'not a profile');
  assert.equal(jpegInfo(fakeJpeg({ app2: iccSegments(fakeIcc({ length: 450, space: 'GRAY' }), 100) })).profile, null, 'a gray profile on a colour picture');
  assert.ok(jpegInfo(fakeJpeg({ components: 1, app2: iccSegments(fakeIcc({ length: 450, space: 'GRAY' }), 100) })).profile, 'a gray profile on a gray picture');
  assert.equal(jpegInfo(fakeJpeg({ app2: iccSegments(fakeIcc({ length: 100 }), 100) })).profile, null, 'shorter than the 128 bytes of a header');
  assert.equal(jpegInfo(fakeJpeg()).profile, null, 'none');
});

test('a picture stored turned (Exif orientation 1 to 8) is drawn the way it was meant to be seen: where each corner of the stored picture goes on the page', () => {
  /* the stored picture's corners (sx, sy: from the top left, y down) and where they are SEEN (u, v the same way): the table of the Exif standard */
  const SEEN = { 1: [[0, 0], [1, 0], [0, 1], [1, 1]], 2: [[1, 0], [0, 0], [1, 1], [0, 1]], 3: [[1, 1], [0, 1], [1, 0], [0, 0]], 4: [[0, 1], [1, 1], [0, 0], [1, 0]], 5: [[0, 0], [0, 1], [1, 0], [1, 1]], 6: [[1, 0], [1, 1], [0, 0], [0, 1]], 7: [[1, 1], [1, 0], [0, 1], [0, 0]], 8: [[0, 1], [0, 0], [1, 1], [1, 0]] };
  const STORED = [[0, 0], [1, 0], [0, 1], [1, 1]], rect = { x: 10, y: 20, w: 300, h: 200 };
  for (let orientation = 1; orientation <= 8; orientation++) {
    const [A, B, C, D, E, F] = orientationMatrix(orientation, rect);
    STORED.forEach(([sx, sy], corner) => {
      const s = sx, t = 1 - sy;   // (the PDF image: first row at the top = t of 1)
      const page = [A * s + C * t + E, B * s + D * t + F], [u, v] = SEEN[orientation][corner];
      assert.deepEqual(page.map(value => Math.round(value * 1e6) / 1e6 + 0), [rect.x + rect.w * u, rect.y + rect.h * (1 - v)], 'orientation ' + orientation + ', stored corner ' + corner);
    });
  }
  assert.deepEqual(orientationMatrix(1, rect), [300, 0, 0, 200, 10, 20], 'upright is the plain placement'); assert.deepEqual(orientationMatrix(99, rect), orientationMatrix(1, rect), 'an orientation that does not exist is upright');
});

test('a picture is as large as it goes in its page and centred; pixels are split into colour and transparency (gray when every pixel is gray)', () => {
  const wide = placeInPage(400, 200, 612, 792); assert.equal(wide.w, 612); assert.equal(wide.h, 306); assert.equal(wide.x, 0); assert.equal(wide.y, (792 - 306) / 2);
  const tall = placeInPage(200, 400, 612, 792); assert.equal(tall.h, 792); assert.equal(tall.w, 396); assert.equal(tall.x, (612 - 396) / 2); assert.equal(tall.y, 0);
  const small = placeInPage(10, 10, 612, 792); assert.equal(small.w, 612, 'a small picture is enlarged to the page too'); assert.deepEqual(placeInPage(0, 0, 100, 50), { x: 25, y: 0, w: 50, h: 50 });
  const rgba = Uint8Array.from([10, 10, 10, 255, 20, 20, 20, 255]); const gray = splitPixels(rgba, 2, 1); assert.equal(gray.gray, true); assert.deepEqual([...gray.color], [10, 20]); assert.equal(gray.alpha, null);
  const color = splitPixels(Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 128]), 2, 1); assert.equal(color.gray, false); assert.deepEqual([...color.color], [255, 0, 0, 0, 255, 0]); assert.deepEqual([...color.alpha], [255, 128]);
});

const latin = bytes => Buffer.from(bytes).toString('latin1');
// the objects of the PDF made here: { number: { dictionary, data } }
function objectsOf(bytes) {
  const text = latin(bytes), found = {}, pattern = /(\d+) 0 obj\n(<<.*?>>|[^\n]*)\n(?:stream\n)?/gs; let match;
  const streamPattern = /(\d+) 0 obj\n<< (.*?) \/Length (\d+) >>\nstream\n/g;
  while ((match = streamPattern.exec(text))) { const length = Number(match[3]), start = match.index + match[0].length; found[match[1]] = { dictionary: match[2], data: Buffer.from(bytes).subarray(start, start + length) }; }
  void pattern; return found;
}
// every image stream of a PDF, its bytes as they are once the Flate layer (if PDF.js put one) is taken off: { dictionary, data }
function imageStreams(bytes) {
  const text = latin(bytes), found = [], pattern = /<<([^>]*\/Subtype \/Image[^>]*?)\/Length (\d+)\s*>>\s*stream\r?\n/g; let match;
  while ((match = pattern.exec(text))) { const start = match.index + match[0].length, raw = bytes.subarray(start, start + Number(match[2])); found.push({ dictionary: match[1], data: /FlateDecode/.test(match[1]) ? zlib.inflateSync(raw) : raw }); }
  return found;
}
const noDeflate = async bytes => bytes;   // (the stream is the pixels themselves: the test reads them back)

test('the PDF of the pictures: a JPEG is in the file as it is, a PNG is flate-compressed RGB, transparency is a soft mask, a gray picture is DeviceGray; every picture is one page of the size asked for', async () => {
  const jpeg = fakeJpeg({ width: 400, height: 200 }), pixels = (w, h, fill) => { const data = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) data.set(fill(i), i * 4); return data; };
  const decodes = []; const decode = async (bytes, name) => { decodes.push(name); if (name === 'red.png') return { width: 2, height: 2, rgba: pixels(2, 2, () => [255, 0, 0, 255]) }; if (name === 'ghost.png') return { width: 2, height: 1, rgba: Uint8Array.from([0, 0, 255, 255, 0, 0, 255, 0]) }; if (name === 'gray.png') return { width: 2, height: 1, rgba: Uint8Array.from([5, 5, 5, 255, 9, 9, 9, 255]) }; throw new Error('not a picture'); };
  const bytes = await picturesPdf([{ name: 'a 1.jpg', bytes: jpeg }, { name: 'red.png', bytes: Uint8Array.of(1) }, { name: 'ghost.png', bytes: Uint8Array.of(1) }, { name: 'gray.png', bytes: Uint8Array.of(1) }], { sizes: index => (index === 0 ? { width: 612, height: 792 } : { width: 300, height: 200 }), decode, deflate: noDeflate });
  assert.equal(latin(bytes).slice(0, 8), '%PDF-1.5'); assert.deepEqual(decodes, ['red.png', 'ghost.png', 'gray.png'], 'the JPEG is not decoded');
  assert.ok(Buffer.from(bytes).includes(Buffer.from(jpeg)), 'the JPEG\'s own bytes are in the file');
  const objects = Object.values(objectsOf(bytes)), images = objects.filter(object => /\/Subtype \/Image/.test(object.dictionary));
  assert.equal(images.length, 5, 'four pictures and one soft mask'); assert.equal(images.filter(image => /DCTDecode/.test(image.dictionary)).length, 1);
  const red = images.find(image => /\/Width 2 \/Height 2/.test(image.dictionary)); assert.match(red.dictionary, /DeviceRGB/); assert.deepEqual([...red.data], Array.from({ length: 4 }, () => [255, 0, 0]).flat());
  const ghost = images.find(image => /SMask/.test(image.dictionary)); assert.match(ghost.dictionary, /DeviceRGB/); assert.deepEqual([...ghost.data], [0, 0, 255, 0, 0, 255]);
  const mask = images.find(image => /DeviceGray/.test(image.dictionary) && image.data.length === 2 && image.data[0] === 255); assert.deepEqual([...mask.data], [255, 0], 'the transparency of the picture');
  const gray = images.find(image => /DeviceGray/.test(image.dictionary) && image.data[0] === 5); assert.deepEqual([...gray.data], [5, 9]);
  /* the same through flate */
  const flated = await picturesPdf([{ name: 'red.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 100, height: 100 }), decode });
  const image = Object.values(objectsOf(flated)).find(object => /FlateDecode/.test(object.dictionary)); assert.deepEqual([...zlib.inflateSync(image.data)], Array.from({ length: 4 }, () => [255, 0, 0]).flat(), 'default compression is real flate');
});

test('a picture that cannot be read, no pictures, a huge picture: errors that name the picture', async () => {
  await assert.rejects(picturesPdf([{ name: 'broken.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 10, height: 10 }), decode: async () => { throw new Error('bad data'); } }), error => error instanceof PicturePdfError && /“?"?broken\.png"? could not be read \(bad data\)/.test(error.message));
  await assert.rejects(picturesPdf([], { sizes: () => ({}), decode: async () => null }), PicturePdfError);
  await assert.rejects(picturesPdf([{ name: 'big.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 10, height: 10 }), decode: async () => ({ width: 9000, height: 9000, rgba: new Uint8Array(4) }) }), /big\.png" is too large \(81 million pixels\)/);
  await assert.rejects(picturesPdf([{ name: 'zero.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 10, height: 10 }), decode: async () => ({ width: 0, height: 0, rgba: null }) }), /zero\.png" could not be read/);
  assert.equal(MAX_PICTURE_PIXELS, 64e6);
});

test('a turned JPEG with a colour profile goes in as it is: DCTDecode, an ICCBased colour space (one copy of a profile for pictures that share it), the page draws it turned and as large as it goes', async () => {
  const profile = fakeIcc({ length: 450 }), other = fakeIcc({ length: 300 }), turned = fakeJpeg({ width: 400, height: 200, orientation: 6, payload: 50, app2: iccSegments(profile, 200) });
  const jpegs = [{ name: 'a 1.jpg', bytes: turned }, { name: 'b 2.jpg', bytes: fakeJpeg({ width: 30, height: 30, app2: iccSegments(profile, 200) }) }, { name: 'c 3.jpg', bytes: fakeJpeg({ width: 30, height: 30, app2: iccSegments(other, 200) }) }, { name: 'd 4.jpg', bytes: fakeJpeg({ width: 30, height: 30 }) }];
  const bytes = await picturesPdf(jpegs, { sizes: () => ({ width: 600, height: 800 }), decode: async () => { throw new Error('a JPEG is not decoded'); }, deflate: noDeflate }), found = objectsOf(bytes);
  const profiles = Object.entries(found).filter(([, object]) => /\/N 3 \/Alternate \/DeviceRGB/.test(object.dictionary)); assert.equal(profiles.length, 2, 'two different profiles, three pictures with one: two copies');
  assert.deepEqual([...profiles.find(([, object]) => object.data.length === 450)[1].data], [...profile], 'the profile as it is');
  const images = Object.values(found).filter(object => /\/Subtype \/Image/.test(object.dictionary));
  assert.equal(images.length, 4); assert.ok(images.every(image => /DCTDecode/.test(image.dictionary)), 'no JPEG is made again');
  assert.equal(images.filter(image => /\/ColorSpace \[\/ICCBased \d+ 0 R\]/.test(image.dictionary)).length, 3, 'three have a profile'); assert.equal(images.filter(image => /\/ColorSpace \/DeviceRGB/.test(image.dictionary)).length, 1, 'the one without is plain RGB');
  const content = Object.values(found).map(object => latin(object.data)).filter(textOf => / cm \/Im0 Do Q$/.test(textOf));
  const turnedPlace = placeInPage(200, 400, 600, 800);   // (stored 400 x 200 seen turned: 200 x 400)
  assert.equal(content[0], 'q ' + orientationMatrix(6, turnedPlace).map(value => String(Math.round(value * 1000) / 1000)).join(' ') + ' cm /Im0 Do Q', 'orientation 6: drawn turned, in the room of the picture as it is SEEN');
  assert.equal(content[1], 'q 600 0 0 600 0 100 cm /Im0 Do Q', 'upright: the plain placement');
});

test('the pictures stop the work as soon as they would make the PDF larger than it may be: the error says so (tooLarge) and nothing larger is built', async () => {
  const big = index => ({ name: 'p ' + (index + 1) + '.jpg', bytes: fakeJpeg({ payload: 2000 }) });
  const settings = maxBytes => ({ sizes: () => ({ width: 100, height: 100 }), decode: async () => { throw new Error('no'); }, maxBytes });
  const ok = await picturesPdf([big(0), big(1), big(2)], settings(1e6)); assert.ok(ok.length > 6000 && ok.length < 1e5);
  await assert.rejects(picturesPdf([big(0), big(1), big(2)], settings(4500)), error => error instanceof PicturePdfError && error.tooLarge === true && /too large together/.test(error.message) && /1 GB/.test(error.message));
  await assert.rejects(picturesPdf([big(0)], settings(1)), error => error.tooLarge === true, 'no room at all: the first picture stops it');
  await assert.rejects(picturesPdf([{ name: 'broken.png', bytes: Uint8Array.of(1) }], { ...settings(1e6), decode: async () => { throw new Error('bad'); } }), error => error.tooLarge === false, 'other errors are not "too large"');
});

// ---------------------------------------------------------------------------------------------------- the real PDF.js
function richPdf(total = 20, H = 792) {
  const W = 612, objs = [], alloc = () => { objs.push(null); return objs.length; }, set = (n, body) => { objs[n - 1] = body; };
  const catalog = alloc(), pagesN = alloc(), font = alloc(), outlineRoot = alloc(), pageObj = [], contentObj = [];
  for (let i = 1; i <= total; i++) { pageObj[i] = alloc(); contentObj[i] = alloc(); }
  const linkA = alloc(), linkB = alloc(), nodes = { A: alloc(), B: alloc(), C: alloc() }, dest = p => `[${pageObj[p]} 0 R /XYZ 0 ${H} null]`;
  set(catalog, `<< /Type /Catalog /Pages ${pagesN} 0 R /Outlines ${outlineRoot} 0 R >>`);
  set(pagesN, `<< /Type /Pages /Kids [${pageObj.slice(1).map(n => n + ' 0 R').join(' ')}] /Count ${total} /MediaBox [0 0 ${W} ${H}] >>`);
  set(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let i = 1; i <= total; i++) {
    const body = `BT /F1 20 Tf 72 700 Td (Page ${i}) Tj ET`, annots = i === 3 ? ` /Annots [${linkA} 0 R]` : i === 9 ? ` /Annots [${linkB} 0 R]` : '';
    set(pageObj[i], `<< /Type /Page /Parent ${pagesN} 0 R /Contents ${contentObj[i]} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>${annots} >>`);
    set(contentObj[i], `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
  }
  set(linkA, `<< /Type /Annot /Subtype /Link /Rect [72 650 300 690] /Border [0 0 0] /Dest ${dest(10)} >>`); set(linkB, `<< /Type /Annot /Subtype /Link /Rect [72 650 300 690] /Border [0 0 0] /Dest ${dest(4)} >>`);
  set(outlineRoot, `<< /Type /Outlines /First ${nodes.A} 0 R /Last ${nodes.C} 0 R /Count 3 >>`);
  set(nodes.A, `<< /Title (A) /Parent ${outlineRoot} 0 R /Next ${nodes.B} 0 R /Dest ${dest(3)} >>`); set(nodes.B, `<< /Title (B) /Parent ${outlineRoot} 0 R /Prev ${nodes.A} 0 R /Next ${nodes.C} 0 R /Dest ${dest(12)} >>`); set(nodes.C, `<< /Title (C) /Parent ${outlineRoot} 0 R /Prev ${nodes.B} 0 R /Dest ${dest(18)} >>`);
  let out = Buffer.from('%PDF-1.7\n', 'latin1'); const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1')]); });
  const xref = out.length; let table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`; for (const o of offsets) table += String(o).padStart(10, '0') + ' 00000 n \n';
  return new Uint8Array(Buffer.concat([out, Buffer.from(table + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')]));
}
async function loadPdfjs() {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  let pdfjs; try { pdfjs = await import(pathToFileURL(path.join(root, 'pdf.mjs')).href); } catch { return null; }
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'pdf.worker.mjs')).href; return pdfjs;
}
const openBytes = (pdfjs, bytes) => pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false }).promise;
async function labels(doc) { const found = []; for (let n = 1; n <= doc.numPages; n++) { const content = await (await doc.getPage(n)).getTextContent(); found.push(/Page (\d+)/.exec(content.items.map(item => item.str).join(' '))?.[1] || 'pic'); } return found.join(' '); }
async function bookmarks(doc) { const rows = []; for (const item of (await doc.getOutline()) || []) rows.push(item.title + '->' + ((await doc.getPageIndex(item.dest[0])) + 1)); return rows.join(' '); }
async function links(doc) { const rows = []; for (let n = 1; n <= doc.numPages; n++) for (const a of await (await doc.getPage(n)).getAnnotations()) if (a.subtype === 'Link' && Array.isArray(a.dest)) rows.push(n + '->' + ((await doc.getPageIndex(a.dest[0])) + 1)); return rows.join(' '); }

test('with the real PDF.js: three pictures put in front of page 12, at the front, and at the end; the book keeps its pages, its bookmarks and its links (they follow their pages)', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const book = await openBytes(pdfjs, richPdf()), decode = async () => ({ width: 2, height: 2, rgba: new Uint8Array(16).fill(200) });
  const made = (count, size = { width: 612, height: 792 }) => picturesPdf(Array.from({ length: count }, (_x, at) => ({ name: 'p ' + (at + 4) + '.png', bytes: Uint8Array.of(at) })), { sizes: () => size, decode });
  const middle = await openBytes(pdfjs, await book.extractPages(insertPageInfos(await made(3), 12)));
  assert.equal(middle.numPages, 23); assert.equal(await labels(middle), [...range(1, 11), 'pic', 'pic', 'pic', ...range(12, 20)].join(' '), 'in front of page 12, in their order');
  assert.equal(await bookmarks(middle), 'A->3 B->15 C->21', 'B (page 12) is page 15 now'); assert.equal(await links(middle), '3->10 9->4', 'the pictures come after both the links and what they point at: nothing moves');
  const front = await openBytes(pdfjs, await book.extractPages(insertPageInfos(await made(2), 1)));
  assert.equal(await labels(front), ['pic', 'pic', ...range(1, 20)].join(' ')); assert.equal(await bookmarks(front), 'A->5 B->14 C->20');
  const end = await openBytes(pdfjs, await book.extractPages(insertPageInfos(await made(1), 21)));
  assert.equal(await labels(end), [...range(1, 20), 'pic'].join(' ')); assert.equal(await bookmarks(end), 'A->3 B->12 C->18'); assert.equal(await links(end), '3->10 9->4');
  const tall = await openBytes(pdfjs, await book.extractPages(insertPageInfos(await made(1, { width: 300, height: 500 }), 5)));
  assert.deepEqual((await tall.getPage(5)).view, [0, 0, 300, 500], 'the page has the size asked for'); assert.deepEqual((await tall.getPage(4)).view, [0, 0, 612, 792]);
  assert.deepEqual(await book.numPages, 20, 'the open book is not changed');
});

test('with the real PDF.js: a change of a changed book (pictures in, then a page out) and a JPEG in the file as it is', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const book = await openBytes(pdfjs, richPdf(6)), jpeg = fakeJpeg({ width: 60, height: 40, payload: 6000 });
  const once = await openBytes(pdfjs, await book.extractPages(insertPageInfos(await picturesPdf([{ name: 'a 1.jpg', bytes: jpeg }], { sizes: () => ({ width: 200, height: 100 }), decode: async () => { throw new Error('a JPEG is not decoded'); } }), 3)));
  assert.equal(await labels(once), '1 2 pic 3 4 5 6'); assert.deepEqual((await once.getPage(3)).view, [0, 0, 200, 100]);
  const streams = imageStreams(Buffer.from(await once.getData())), kept = streams.find(stream => /DCTDecode/.test(stream.dictionary));
  assert.ok(kept && Buffer.compare(kept.data, Buffer.from(jpeg)) === 0, 'the JPEG itself is in the new book, not decoded and made again (PDF.js may wrap it in a lossless Flate layer: ' + (kept && kept.dictionary) + ')'); assert.match(kept.dictionary, /\/Width 60 \/Height 40/);
  const twice = await openBytes(pdfjs, await once.extractPages(insertPageInfos(await picturesPdf([{ name: 'b 2.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 612, height: 792 }), decode: async () => ({ width: 1, height: 1, rgba: Uint8Array.of(0, 0, 0, 255) }) }), 8)));
  assert.equal(await labels(twice), '1 2 pic 3 4 5 6 pic', 'at the end of the changed book');
});

// what a page paints: the size of each image it draws, in the order it draws them (PDF.js's operator list, the decoded image behind each)
async function paintedImages(pdfjs, doc, number) {
  const page = await doc.getPage(number), list = await page.getOperatorList(), ids = [];
  list.fnArray.forEach((fn, at) => { if (fn === pdfjs.OPS.paintImageXObject) ids.push(list.argsArray[at][0]); });
  const sizes = []; for (const id of ids) { const holder = id.startsWith('g_') ? page.commonObjs : page.objs, image = await new Promise(resolve => holder.get(id, resolve)); sizes.push(image.width + 'x' + image.height); }
  return sizes;
}
// the matrix a page draws its image with, and how many images it paints (for a picture that cannot be decoded: the JPEG here has no picture data)
async function pageOperators(pdfjs, doc, number) {
  const list = await (await doc.getPage(number)).getOperatorList(); let images = 0, matrix = null;
  list.fnArray.forEach((fn, at) => { if (fn === pdfjs.OPS.paintImageXObject) images++; if (fn === pdfjs.OPS.transform) matrix = Array.from(list.argsArray[at]); });
  return { images, matrix };
}
test('with the real PDF.js: the pictures are pages 4, 5, 6 in the order of their numbers, each paints exactly its own picture (sizes tell them apart), the pages of the book paint nothing', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const book = await openBytes(pdfjs, richPdf(8)), names = ['qwd 7.png', 'daw 4.png', 'sdve 5.png'], order = orderPictures(names).order, chosen = order.map(at => ({ name: names[at], bytes: Uint8Array.of(at) }));
  const shapes = { 'daw 4.png': [30, 20], 'sdve 5.png': [20, 40], 'qwd 7.png': [50, 10] };
  const decode = async (bytes, name) => { const [width, height] = shapes[name]; return { width, height, rgba: new Uint8Array(width * height * 4).fill(100) }; };
  const merged = await openBytes(pdfjs, await book.extractPages(insertPageInfos(await picturesPdf(chosen, { sizes: () => ({ width: 612, height: 792 }), decode }), 4)));
  assert.equal(merged.numPages, 11); assert.deepEqual(chosen.map(item => item.name), ['daw 4.png', 'sdve 5.png', 'qwd 7.png']);
  const painted = []; for (let n = 1; n <= 11; n++) painted.push((await paintedImages(pdfjs, merged, n)).join('+') || '-');
  assert.deepEqual(painted, ['-', '-', '-', '30x20', '20x40', '50x10', '-', '-', '-', '-', '-'], 'pictures 4, 5, 7 are pages 4, 5, 6 and nothing else paints an image');
  assert.equal(await labels(merged), [1, 2, 3, 'pic', 'pic', 'pic', 4, 5, 6, 7, 8].join(' '));
});

test('with the real PDF.js: a JPEG stored turned and a transparent PNG are the pages they should be (their pictures are painted), and the page labels and the Info strings of the book come back after the merge', async t => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return t.skip('PDF.js is not installed');
  const { appendDocumentData } = await import('../src/renderer/pdf-restore.js');
  const book = await openBytes(pdfjs, labelledPdf(6)); assert.deepEqual(await book.getPageLabels(), ['i', 'ii', '1', '2', '3', '4']);
  const jpeg = fakeJpeg({ width: 40, height: 20, orientation: 6, payload: 20 }), pictures = await picturesPdf([{ name: 'a 1.jpg', bytes: jpeg }, { name: 'b 2.png', bytes: Uint8Array.of(1) }], { sizes: () => ({ width: 612, height: 792 }), decode: async () => ({ width: 4, height: 2, rgba: Uint8Array.from(Array.from({ length: 8 }, (_x, at) => (at % 2 ? [0, 0, 255, 0] : [0, 0, 255, 255])).flat()) }) });
  const merged = await book.extractPages(insertPageInfos(pictures, 3)), lost = await openBytes(pdfjs, merged);
  assert.equal(await lost.getPageLabels(), null, 'PDF.js leaves the labels out of a merge (this is why pdf-restore.js exists)'); assert.equal((await lost.getMetadata()).info.Title, undefined);
  const info = (await book.getMetadata()).info, restored = appendDocumentData(merged, { info: { Title: info.Title, Author: info.Author, Subject: info.Subject, Keywords: info.Keywords }, labels: insertLabels(await book.getPageLabels(), 3, 2) });
  assert.ok(restored && restored.length > merged.length, 'put back as an update after the end of what PDF.js wrote'); assert.deepEqual([...restored.subarray(0, merged.length)], [...merged], 'its own bytes are not touched');
  const doc = await openBytes(pdfjs, restored), after = (await doc.getMetadata()).info;
  assert.equal(doc.numPages, 8); assert.deepEqual(await doc.getPageLabels(), ['i', 'ii', '', '', '1', '2', '3', '4'], 'the pictures have an empty label, the pages of the book the labels they had');
  assert.deepEqual([after.Title, after.Author, after.Subject, after.Keywords], ['My Book Title', 'Some Author — ünï', 'A (subject)', 'k1, k2']);
  const turnedOps = await pageOperators(pdfjs, doc, 3), round = values => values.map(value => Math.round(value * 1000) / 1000 + 0);
  assert.equal(turnedOps.images, 1, 'the turned JPEG is painted'); assert.deepEqual(round(turnedOps.matrix), round(orientationMatrix(6, placeInPage(20, 40, 612, 792))), 'drawn turned: the matrix of orientation 6, in the room of the picture as it is SEEN (40 x 20 stored, 20 x 40 seen)');
  assert.deepEqual(await paintedImages(pdfjs, doc, 4), ['4x2'], 'the transparent PNG is painted');
  assert.equal(await labels(doc), '1 2 pic pic 3 4 5 6');
  const next = await openBytes(pdfjs, await doc.extractPages([{ document: null, includePages: [[1, 7]] }])); assert.deepEqual(await next.getPageLabels(), ['ii', '', '', '1', '2', '3', '4'], 'a later change of the book (the first page deleted) keeps them'); assert.equal((await next.getMetadata()).info.Title, 'My Book Title');
});

// ---------------------------------------------------------------------------------------------------- the window for the place
class El {
  constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.hidden = false; this.disabled = false; this.value = ''; this.checked = false; this.textContent = ''; this.className = ''; this.title = ''; this.scrollTop = 0; const set = new Set(); this.classList = { add: name => set.add(name), remove: name => set.delete(name), contains: name => set.has(name), toggle: (name, force) => { if (force === undefined ? !set.has(name) : force) set.add(name); else set.delete(name); } }; }
  append(...nodes) { this.children.push(...nodes); } appendChild(node) { if (node.fragment) this.children.push(...node.children); else this.children.push(node); return node; }
  replaceChildren(...nodes) { this.children = nodes.flatMap(node => (node.fragment ? node.children : [node])); }
  setAttribute(name, value) { this.attrs[name] = value; } addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); } focus() { this.doc.activeElement = this; } select() {} get offsetParent() { return {}; }
  find(selector) { const name = selector.slice(1); const walk = node => { for (const child of node.children) { if ((child.className || '').split(' ').includes(name)) return child; const found = walk(child); if (found) return found; } return null; }; return walk(this); }
  querySelector(selector) { return this.find(selector); } querySelectorAll() { return []; }
  closest(selector) { return (this.className || '').split(' ').includes(selector.slice(1)) ? this : null; }
  fire(type, event = {}) { for (const fn of this.listeners[type] || []) fn({ target: this, preventDefault() {}, stopPropagation() {}, ...event }); }
  set onclick(fn) { this.listeners.click = [fn]; }
}
function windowFor() {
  const doc = { activeElement: null, listeners: {}, addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }, removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(item => item !== fn); }, createElement: tag => { const element = new El(tag); element.doc = doc; return element; }, createDocumentFragment: () => { const element = new El('fragment'); element.fragment = true; element.doc = doc; return element; } };
  const elements = {}; for (const id of ['pages-backdrop', 'pages-heading', 'pages-intro', 'pages-fields', 'pages-pages-field', 'pages-pages-label', 'pages-pages', 'pages-before-field', 'pages-before', 'pages-pick', 'pages-pick-pages', 'pages-pick-place', 'pages-pictures', 'pages-pictures-list', 'pages-grid', 'pages-summary', 'pages-hint', 'pages-error', 'pages-progress', 'pages-cancel', 'pages-go', 'pages-x']) { elements[id] = doc.createElement('div'); elements[id].id = id; }
  elements['pages-error'].hidden = true; elements['pages-progress'].hidden = true; elements['pages-pictures'].hidden = true;
  return { doc, $: id => elements[id], elements, typeIn: (id, text) => { elements[id].value = text; elements[id].fire('input'); } };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test('the window of an insertion: the pictures in their order, no pages to choose, the place by typing or clicking (or "end"), the words say what will happen, Insert only when it is clear', async () => {
  const win = windowFor(), { $, elements } = win, applied = [];
  const organizer = createPageOrganizer({ $, document: win.doc });
  organizer.open('insert', { total: 20, pictures: ['daw 4.jpg', 'sdve 5.jpg', 'qwd 7.jpg'], thumbnail: async () => null, apply: async change => { applied.push(change); }, label: () => '', note: '' });
  assert.equal(organizer.isOpen(), true); assert.equal(elements['pages-heading'].textContent, 'Insert Pages'); assert.equal(elements['pages-go'].textContent, 'Insert'); assert.equal(elements['pages-go'].disabled, true, 'no place yet');
  assert.equal(elements['pages-pages-field'].hidden, true, 'no pages to choose'); assert.equal(elements['pages-before-field'].hidden, false); assert.equal(elements['pages-pick'].hidden, true);
  assert.equal(elements['pages-pictures'].hidden, false); assert.deepEqual(elements['pages-pictures-list'].children.map(item => item.textContent), ['daw 4.jpg', 'sdve 5.jpg', 'qwd 7.jpg'], 'in the order they go in');
  assert.equal(elements['pages-grid'].children.length, 21, '20 pages and the end of the book'); assert.match(elements['pages-summary'].textContent, /^Now choose where they go/); assert.equal(win.doc.activeElement, elements['pages-before']);
  assert.match(elements['pages-hint'].textContent, /"end" to put the pictures after the last page/); assert.equal(elements['pages-before'].attrs['aria-label'], 'The Page the Pictures Go in Front Of');
  win.typeIn('pages-before', '12'); assert.equal(elements['pages-summary'].textContent, 'Insert 3 pictures in front of page 12. They will be pages 12-14.'); assert.equal(elements['pages-go'].disabled, false);
  win.typeIn('pages-before', 'end'); assert.equal(elements['pages-summary'].textContent, 'Insert 3 pictures at the end of the book. They will be pages 21-23.');
  win.typeIn('pages-before', '25'); assert.match(elements['pages-error'].textContent, /no page 25/); assert.equal(elements['pages-go'].disabled, true); assert.equal(elements['pages-error'].hidden, false);
  win.typeIn('pages-before', ''); assert.equal(elements['pages-error'].hidden, true); assert.equal(elements['pages-go'].disabled, true);
  const tile = number => elements['pages-grid'].children.find(child => child.dataset.page === String(number));
  elements['pages-grid'].fire('click', { target: tile(5) }); assert.equal(elements['pages-before'].value, '5'); assert.equal(tile(5).classList.contains('is-place'), true); assert.equal(tile(5).classList.contains('is-selected'), false, 'a click on a page chooses the place, never "the pages"');
  elements['pages-grid'].fire('click', { target: tile(21) }); assert.equal(elements['pages-before'].value, 'end'); assert.equal(tile(5).classList.contains('is-place'), false); assert.equal(tile(21).classList.contains('is-place'), true);
  elements['pages-grid'].fire('click', { target: tile(1) }); assert.equal(elements['pages-summary'].textContent, 'Insert 3 pictures in front of page 1. They will be pages 1-3.');
  elements['pages-go'].fire('click'); await tick();
  assert.deepEqual(applied, [{ kind: 'insert', order: [], pages: [1, 2, 3], before: 1, after: -1, total: 23 }]); assert.equal(organizer.isOpen(), false, 'the window goes when the change is made');
  assert.equal(elements['pages-pictures'].hidden, true); assert.equal(elements['pages-pages-field'].hidden, false, 'the markup is left as it was found');
  /* the other two windows are as they were */
  organizer.open('delete', { total: 5, thumbnail: async () => null, apply: async () => {}, label: () => '' });
  assert.equal(elements['pages-heading'].textContent, 'Delete Pages'); assert.equal(elements['pages-pages-field'].hidden, false); assert.equal(elements['pages-pictures'].hidden, true); assert.equal(elements['pages-before-field'].hidden, true); assert.equal(elements['pages-grid'].children.length, 5);
  organizer.close();
  organizer.open('move', { total: 5, thumbnail: async () => null, apply: async () => {}, label: () => '' });
  assert.equal(elements['pages-heading'].textContent, 'Move Pages'); assert.equal(elements['pages-pick'].hidden, false); assert.equal(elements['pages-before-field'].hidden, false); assert.equal(elements['pages-pictures'].hidden, true); assert.equal(elements['pages-before'].attrs['aria-label'], 'The Page the Moved Pages Go in Front Of');
  organizer.close();
});

test('the window of an insertion: a refusal of the change is shown and the window stays; Escape closes it; one page books take pictures', async () => {
  const win = windowFor(), { $, elements } = win; let fail = true, applied = 0;
  const organizer = createPageOrganizer({ $, document: win.doc });
  organizer.open('insert', { total: 1, pictures: ['x 1.png'], thumbnail: async () => null, apply: async () => { applied++; if (fail) throw new Error('The changed pages could not be kept.'); }, label: () => '' });
  assert.equal(elements['pages-grid'].children.length, 2, 'the one page and the end'); win.typeIn('pages-before', 'end'); assert.equal(elements['pages-summary'].textContent, 'Insert 1 picture at the end of the book. It will be page 2.');
  elements['pages-go'].fire('click'); await tick(); assert.equal(organizer.isOpen(), true); assert.equal(elements['pages-error'].textContent, 'The changed pages could not be kept.'); assert.equal(elements['pages-go'].disabled, false, 'tried again');
  fail = false; elements['pages-go'].fire('click'); await tick(); assert.equal(applied, 2); assert.equal(organizer.isOpen(), false);
  organizer.open('insert', { total: 3, pictures: ['x 1.png'], thumbnail: async () => null, apply: async () => {}, label: () => '' });
  win.doc.listeners.keydown[0]({ key: 'Escape', preventDefault() {}, stopPropagation() {} }); assert.equal(organizer.isOpen(), false, 'Escape');
});

// ---------------------------------------------------------------------------------------------------- the reader: the picker and the message
function startInsertHarness(picked, overrides = {}) {
  const start = reader.indexOf('async function startInsertPages(tell){'), end = reader.indexOf('/* A picture the window reads');
  assert.ok(start > 0 && end > start);
  const opened = [], toasts = [], applied = [];
  const ctx = {
    window: { leaf: { pickInsertPictures: async () => { ctx.during?.(); return picked; } } }, toast: text => toasts.push(text), readerGeneration: 1, currentBook: { id: 'b1' }, canEditPages: () => true, pdfDoc: { numPages: 20 }, pageOrganizer: null,
    inkDialogOpen: () => false, printDialogOpen: () => false, summaryDialogOpen: () => false, orderPictures, unclearOrderMessage, UNCLEAR_ORDER_TITLE, createPageOrganizer: () => ({ open: (kind, settings) => opened.push([kind, settings]), isOpen: () => false }),
    $: () => null, readerPageLabel: () => '', pageThumbnail: () => null, applyPageEdit: async change => { applied.push(change); return change; }, pageNumberNote: () => 'a note', ...overrides
  };
  const run = new Function('ctx', 'with (ctx) { ' + reader.slice(start, end) + ' return startInsertPages; }')(ctx);
  return { run, ctx, opened, toasts, applied };
}
const picture = (name, byte = 1) => ({ name, bytes: Uint8Array.of(byte) });

test('Insert Pages in the reader: the pictures chosen in any order open the window in the order of their numbers (daw 4, sdve 5, qwd 7), and the change carries them in that order', async () => {
  const h = startInsertHarness({ ok: true, pictures: [picture('qwd 7.png', 7), picture('daw 4.png', 4), picture('sdve 5.png', 5)] });
  await h.run(() => assert.fail('nothing is wrong with these names'));
  assert.equal(h.opened.length, 1); const [kind, settings] = h.opened[0];
  assert.equal(kind, 'insert'); assert.equal(settings.total, 20); assert.deepEqual(settings.pictures, ['daw 4.png', 'sdve 5.png', 'qwd 7.png']); assert.equal(settings.note, 'a note');
  await settings.apply({ kind: 'insert', order: [], pages: [12, 13, 14], before: 12, after: 10, total: 23 });
  assert.equal(h.applied.length, 1); assert.deepEqual(h.applied[0].pictures.map(item => [item.name, item.bytes[0]]), [['daw 4.png', 4], ['sdve 5.png', 5], ['qwd 7.png', 7]]); assert.equal(h.applied[0].before, 12);
});

test('Insert Pages in the reader: pictures without a number (or with the same number) open a message that says the order is unclear, and nothing else happens', async () => {
  const told = []; const h = startInsertHarness({ ok: true, pictures: [picture('daw 4.png'), picture('cover.png')] });
  await h.run((title, text) => told.push([title, text]));
  assert.equal(h.opened.length, 0, 'no window'); assert.equal(h.toasts.length, 0); assert.equal(told.length, 1);
  assert.equal(told[0][0], 'The order of the pictures is unclear'); assert.match(told[0][1], /It is unclear in which order the pictures should be placed in the book, because they are not numbered\..*"cover\.png"/);
  const same = startInsertHarness({ ok: true, pictures: [picture('a 4.png'), picture('b 4.png')] }); const sameTold = []; await same.run((title, text) => sameTold.push(text)); assert.equal(same.opened.length, 0); assert.match(sameTold[0], /have the same number/);
  const quiet = startInsertHarness({ ok: true, pictures: [picture('x.png')] }); await quiet.run(); assert.equal(quiet.toasts.length, 1, 'without a message window it is a toast'); assert.match(quiet.toasts[0], /not numbered/);
});

test('Insert Pages in the reader: cancelling, an error of the file window, an empty answer, a book closed or changed while the file window was open, another window open: nothing is opened', async () => {
  const canceled = startInsertHarness({ canceled: true }); await canceled.run(() => {}); assert.equal(canceled.opened.length + canceled.toasts.length, 0);
  const failed = startInsertHarness({ error: 'The picture "a.png" could not be read: it is no longer there.' }); await failed.run(() => {}); assert.deepEqual(failed.toasts, ['The picture "a.png" could not be read: it is no longer there.']); assert.equal(failed.opened.length, 0);
  const empty = startInsertHarness({ ok: true, pictures: [] }); await empty.run(() => {}); assert.equal(empty.opened.length + empty.toasts.length, 0);
  const closed = startInsertHarness({ ok: true, pictures: [picture('a 1.png')] }); closed.ctx.during = () => { closed.ctx.readerGeneration = 2; }; await closed.run(() => {}); assert.equal(closed.opened.length, 0, 'the book was closed while the file window was open');
  const swapped = startInsertHarness({ ok: true, pictures: [picture('a 1.png')] }); swapped.ctx.during = () => { swapped.ctx.currentBook = { id: 'b2' }; }; await swapped.run(() => {}); assert.equal(swapped.opened.length, 0, 'another book');
  const busy = startInsertHarness({ ok: true, pictures: [picture('a 1.png')] }); busy.ctx.during = () => { busy.ctx.pageOrganizer = { isOpen: () => true }; }; await busy.run(() => {}); assert.equal(busy.opened.length, 0, 'the window for the pages is already open');
  const ink = startInsertHarness({ ok: true, pictures: [picture('a 1.png')] }); ink.ctx.inkDialogOpen = () => true; await ink.run(() => {}); assert.equal(ink.opened.length, 0, 'the question of the pen markings is on the screen');
  const gone = startInsertHarness({ ok: true, pictures: [picture('a 1.png')] }); gone.ctx.canEditPages = () => false; await gone.run(() => {}); assert.equal(gone.opened.length, 0, 'the book can no longer change its pages');
  const old = startInsertHarness({ ok: true, pictures: [picture('a 1.png')] }, { window: { leaf: {} } }); await old.run(() => {}); assert.match(old.toasts[0], /only be put in a book in the Leaf app/);
});

test('the new pages are the size of the page they go in front of, upright as that page is shown (a turned page swaps its sides); at the end of the book the last page decides', async () => {
  const start = reader.indexOf('async function insertedPicturesPdf(change,total,bookBytes){'), end = reader.indexOf('/* The change: the whole file is read');
  assert.ok(start > 0 && end > start);
  const pages = { 1: { view: [0, 0, 500, 500], rotate: 0 }, 7: { view: [0, 0, 600, 800], rotate: 0 }, 8: { view: [0, 0, 600, 800], rotate: 90 }, 20: { view: [10, 20, 310, 420], rotate: 270 } }, asked = [], cleaned = [];
  const room = [], ctx = { MAX_CHANGED_BYTES: 1024 ** 3, pdfDoc: { getPage: async number => ({ ...pages[number], cleanup: () => cleaned.push(number) }) }, picturesPdf: async (pictures, settings) => { asked.push([pictures.length, settings.sizes(0), typeof settings.decode]); room.push(settings.maxBytes); return new Uint8Array([1]); }, decodePicture: () => null };
  const run = new Function('ctx', 'with (ctx) { ' + reader.slice(start, end) + ' return insertedPicturesPdf; }')(ctx);
  await run({ before: 7, pictures: [1, 2] }, 20); await run({ before: 8, pictures: [1] }, 20); await run({ before: 21, pictures: [1] }, 20); await run({ before: 1, pictures: [1] }, 20);
  assert.deepEqual(asked[0], [2, { width: 600, height: 800 }, 'function'], 'the page it goes in front of'); assert.deepEqual(asked[1][1], { width: 800, height: 600 }, 'a turned page is shown on its side');
  assert.deepEqual(asked[2][1], { width: 400, height: 300 }, 'at the end the last page: 300 x 400 turned 270 degrees, as a crop box'); assert.equal(asked.length, 4);
  ctx.pdfDoc.getPage = async () => ({ view: [0, 0, 40000, 20000], rotate: 0, cleanup() {} }); await run({ before: 3, pictures: [1] }, 20);
  assert.ok(asked[4][1].width <= 14400 && asked[4][1].height <= 14400 && Math.abs(asked[4][1].width / asked[4][1].height - 2) < 1e-9, 'a huge page is brought inside the 14400 point limit, in proportion');
  ctx.pdfDoc.getPage = async () => ({ view: [0, 0, 0, 0], rotate: 0, cleanup() {} }); await run({ before: 3, pictures: [1] }, 20); assert.deepEqual(asked[5][1], { width: 612, height: 792 }, 'a page with no size is a letter page');
  assert.deepEqual(cleaned, [7, 8, 20, 1], 'every page looked at is let go');
  await run({ before: 3, pictures: [1] }, 20, 100 * 1024 * 1024); assert.equal(room.at(-1), 1024 ** 3 * 0.95 - 100 * 1024 * 1024, 'the pictures may take what a changed book (1 GB) has left after the book');
  await run({ before: 3, pictures: [1] }, 20, 2 * 1024 ** 3); assert.equal(room.at(-1), 1, 'a book that fills it leaves no room: the first picture stops the work');
  await run({ before: 3, pictures: [1] }, 20); assert.equal(room.at(-1), 1024 ** 3 * 0.95, 'a book of unknown size');
});

test('decodePicture: the picture is drawn on a canvas of its own size and read back whole; the bitmap is let go, also when the picture is too large; it is asked for as it is (the window turns it the way it was taken)', async () => {
  const start = reader.indexOf('async function decodePicture(bytes){'), end = reader.indexOf('/* The pictures as the pages of a PDF');
  assert.ok(start > 0 && end > start);
  const closed = [], drawn = [], asked = [], sizes = { small: { width: 3, height: 2 }, huge: { width: 9000, height: 9000 } }; let kind = 'small';
  const ctx = {
    MAX_PICTURE_PIXELS, Blob, createImageBitmap: async (...args) => { asked.push(args); return { ...sizes[kind], close: () => closed.push(kind) }; },
    document: { createElement: tag => { const canvas = { tag }; canvas.getContext = (type, options) => ({ drawImage: (bitmap, x, y) => drawn.push([bitmap.width, canvas.width, canvas.height, x, y]), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(7) }) }); return canvas; } }
  };
  const run = new Function('ctx', 'with (ctx) { ' + reader.slice(start, end) + ' return decodePicture; }')(ctx);
  const decoded = await run(Uint8Array.of(1, 2, 3)); assert.deepEqual([decoded.width, decoded.height, decoded.rgba.length], [3, 2, 24]); assert.equal(decoded.rgba[0], 7);
  assert.equal(asked[0].length, 1, 'no options: the bitmap is made as the picture says it is turned (Exif included)'); assert.ok(asked[0][0] instanceof Blob); assert.deepEqual(drawn[0], [3, 3, 2, 0, 0], 'drawn whole on a canvas of its own size'); assert.deepEqual(closed, ['small']);
  kind = 'huge'; await assert.rejects(run(Uint8Array.of(1)), /it has 81 million pixels/); assert.deepEqual(closed, ['small', 'huge'], 'let go when it is refused too'); assert.equal(drawn.length, 1, 'a refused picture is not drawn');
});

// ---------------------------------------------------------------------------------------------------- the app: the four items in the menu and the file window
function mainHarness(stubs = {}) {
  const menuStart = main.indexOf('let plainMenu = null'), menuEnd = main.indexOf('// ---- The hidden worker window'), start = main.indexOf('let insertPagesItem = null'), end = main.indexOf('function setLastReading(');
  assert.ok(menuStart > 0 && menuEnd > menuStart && start > menuEnd && end > start);
  const names = ['BrowserWindow', 'appWindows', 'libraryWindow', 'Menu', 'dialog', 'fsp', 'path'];
  const win = {}, sent = [], installed = [];
  const items = Object.fromEntries(['rotate', 'insert', 'delete', 'move'].map(name => [name, { id: name, enabled: true }]));
  const values = { BrowserWindow: { fromWebContents: contents => contents.win ?? null, getFocusedWindow: () => null }, appWindows: new Set([win]), libraryWindow: () => ({ isDestroyed: () => false, webContents: { isDestroyed: () => false, send: (...args) => sent.push(args) } }), Menu: { setApplicationMenu: menu => installed.push(menu.name) }, dialog: {}, fsp: {}, path, ...stubs };
  const api = new Function(...names, main.slice(menuStart, menuEnd) + main.slice(start, end) + '\nreturn { set(a, b, c, d, plain, pdf) { rotateItem = a; insertPagesItem = b; deletePagesItem = c; movePagesItem = d; plainMenu = plain; pdfMenu = pdf; pageMenuShown = false; }, showPageItems, hidePageItems, pdfOpenChanged, pagesEditableChanged, rotatableChanged, pageEditFromMenu, pickInsertPictures, applyPageItemStates, state: pageItemState, shown: () => pageMenuShown, types: INSERT_PICTURE_TYPES, cap: MAX_INSERT_BYTES };')(...names.map(name => values[name]));
  api.set(items.rotate, items.insert, items.delete, items.move, { name: 'plain' }, { name: 'pages' }); api.applyPageItemStates();   // (as installApplicationMenu leaves them: off until the page says)
  return { api, items, win, sent, values, installed };
}


test('the menu: Rotate, Insert Pages, Delete Pages, Move Pages and the divider above them are in the menu only while a PDF is open: a second menu takes the place of the first (an exact true, from a window of the app), and goes when the PDF does', () => {
  const { api, items, win, installed } = mainHarness(), four = Object.values(items);
  api.pdfOpenChanged({ sender: { win } }, true); assert.deepEqual(installed, ['pages'], 'a PDF is open: the menu with the four items');
  api.pdfOpenChanged({ sender: { win } }, true); assert.deepEqual(installed, ['pages'], 'told again: nothing is put in place again');
  assert.ok(four.every(item => item.enabled === false), 'in place is not on: the page switches them on');
  api.pagesEditableChanged({ sender: { win } }, true); api.rotatableChanged({ sender: { win } }, true); assert.ok(four.every(item => item.enabled === true), 'Insert, Delete and Move follow the pages message, Rotate its own');
  api.pagesEditableChanged({ sender: { win } }, false); assert.deepEqual(four.map(item => item.enabled), [true, false, false, false], 'a PDF of a shared library: Rotate only');
  api.pagesEditableChanged({ sender: { win } }, true);
  api.pdfOpenChanged({ sender: { win } }, false); assert.deepEqual(installed, ['pages', 'plain'], 'the PDF was closed: the menu without them'); assert.ok(four.every(item => item.enabled === false), 'and what was on is off for the next PDF');
  api.pdfOpenChanged({ sender: { win } }, false); assert.deepEqual(installed, ['pages', 'plain'], 'nothing is put in place twice');
  api.pdfOpenChanged({ sender: { win } }, true); api.pdfOpenChanged({ sender: { win } }, 'yes'); assert.deepEqual(installed.slice(-2), ['pages', 'plain'], 'only an exact true shows them');
  api.pdfOpenChanged({ sender: { win } }, true); api.pdfOpenChanged({ sender: { win: {} } }, false); api.pdfOpenChanged({ sender: {} }, false); assert.equal(installed.at(-1), 'pages', 'a window of a shared library, or none, cannot take them away');
  api.hidePageItems(); assert.equal(installed.at(-1), 'plain', 'a page that is reloaded or gone has no PDF open'); const count = installed.length; api.hidePageItems(); assert.equal(installed.length, count, 'and told twice it does nothing');
  const bare = mainHarness(); bare.api.set(null, null, null, null, null, null); assert.doesNotThrow(() => bare.api.showPageItems(true)); assert.deepEqual(bare.installed, [], 'before the menus are made nothing is put in place');
});

test('the click on Insert Pages goes to the window of the app as "insert" (Move and Delete as before)', () => {
  const { api, sent } = mainHarness(); api.pageEditFromMenu('insert', null); api.pageEditFromMenu('move', null); api.pageEditFromMenu('delete', null); api.pageEditFromMenu('anything', null);
  assert.deepEqual(sent.map(([channel, kind]) => [channel, kind]), [['leaf:page-edit', 'insert'], ['leaf:page-edit', 'move'], ['leaf:page-edit', 'delete'], ['leaf:page-edit', 'delete']]);
});

test('the file window of the app: pictures come back with their names in the order chosen; cancelling, a missing picture, too much and a window that is not the app\'s are answered, never thrown', async () => {
  const calls = []; let answer = { canceled: false, filePaths: [path.join('C:\\', 'x', 'sdve 5.png'), path.join('C:\\', 'x', 'daw 4.jpg')] }; const sizes = {}, missing = new Set();
  const stubs = { dialog: { showOpenDialog: async (parent, options) => { calls.push([parent, options]); return answer; } }, fsp: { stat: async file => { if (missing.has(file)) { const error = new Error('gone'); error.code = 'ENOENT'; throw error; } return { size: sizes[file] ?? 10 }; }, readFile: async file => Buffer.from('bytes of ' + path.basename(file)) } };
  const { api, win } = mainHarness(stubs), event = { sender: { win } };
  const done = await api.pickInsertPictures(event); assert.equal(done.ok, true); assert.deepEqual(done.pictures.map(item => item.name), ['sdve 5.png', 'daw 4.jpg'], 'as chosen: the window puts them in order');
  assert.equal(Buffer.from(done.pictures[0].bytes).toString(), 'bytes of sdve 5.png');
  assert.equal(calls[0][0], win, 'over the window of the book'); assert.ok(calls[0][1].properties.includes('multiSelections') && calls[0][1].properties.includes('openFile'), 'one or many');
  assert.deepEqual(calls[0][1].filters[0].extensions, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif']); assert.equal(calls[0][1].filters[0].name, 'Pictures');
  answer = { canceled: true, filePaths: [] }; assert.deepEqual(await api.pickInsertPictures(event), { canceled: true }); answer = { canceled: false, filePaths: [] }; assert.deepEqual(await api.pickInsertPictures(event), { canceled: true });
  const gone = path.join('C:\\', 'x', 'lost 3.png'); missing.add(gone); answer = { canceled: false, filePaths: [gone] }; const lost = await api.pickInsertPictures(event); assert.match(lost.error, /“?"?lost 3\.png"? could not be read: it is no longer there/); assert.equal(lost.ok, undefined);
  const big = [path.join('C:\\', 'x', 'a 1.png'), path.join('C:\\', 'x', 'b 2.png')]; for (const file of big) sizes[file] = 250 * 1024 * 1024; answer = { canceled: false, filePaths: big }; assert.match((await api.pickInsertPictures(event)).error, /too large together \(over 400 MB\)/);
  assert.match((await api.pickInsertPictures({ sender: { win: {} } })).error, /only be put in a book in the Leaf window/); assert.equal(calls.length, 5, 'no file window for a window that is not the app\'s');
  assert.equal(api.cap, 400 * 1024 * 1024);
});


test('wired: the choice goes to the file window, the window says when a PDF is open, the pages and the room are looked after, the message is above the reader, the markup and the README are there', () => {
  assert.ok(reader.includes("if(kind==='insert')return startInsertPages(tell);"), 'before the one-page check: a book of one page takes pictures');
  assert.ok(reader.indexOf("if(kind==='insert')return startInsertPages(tell);") < reader.indexOf("if(pdfDoc.numPages<2){toast(kind==='move'"));
  assert.ok(reader.includes("import { picturesPdf, MAX_PICTURE_PIXELS } from './pictures-pdf.js';") && /import \{[^}]*orderPictures, unclearOrderMessage, UNCLEAR_ORDER_TITLE, insertPageInfos[^}]*\} from '\.\/page-edit\.js';/.test(reader) && reader.includes("import { insertLabels } from './pdf-restore.js';") && reader.includes("restoreDocumentData } from './pdf-documents.js';"));
  assert.ok(reader.includes("change.kind==='insert'?insertPageInfos(await insertedPicturesPdf(change,total,bookBytes),change.before):pageInfosFor(change.order,total)"), 'the pictures go in with the book as it is, in one extractPages call, with the size of the book known');
  assert.ok(reader.includes("if(kept)changed=await restoreDocumentData(changed,{info:kept.info,labels:insertLabels(kept.labels,change.before,change.pictures.length)},total+change.pictures.length);"), 'the labels and the Info strings that PDF.js leaves out of a merge are put back');
  assert.ok(reader.includes("async function documentDataOf(){let info=null,labels=null;try{info=(await pdfDoc.getMetadata())?.info||null;}catch{}try{labels=await pdfDoc.getPageLabels();}catch{}return {info,labels};}"));
  assert.ok(reader.includes("maxBytes:Math.max(1,MAX_CHANGED_BYTES*0.95-Number(bookBytes||0))"));
  assert.ok(reader.includes("+'&pages='+(change.kind==='insert'?change.total:change.order.length)+'&page='+landing"), 'the new book has the pages it has now');
  assert.ok(reader.includes("(change.kind==='insert'?'Inserted ':change.kind==='delete'?'Deleted ':'Moved ')"));
  assert.ok(src.includes("startPageEdit(kind,showMessage)") && src.includes("$('message-ok').focus();}else event.stopPropagation();},true);"), 'the message is the pop-up of the library, and no key reaches the book behind it');
  assert.match(preload, /onPageEdit: callback =>[^\n]*kind === 'insert' \? 'insert'/); assert.ok(main.includes("title: 'Insert Pages: Choose the Pictures'"));
  assert.ok(main.includes("convertService.cancel(); hidePageItems();") && main.includes("convertService.cancel(); hidePageItems(); });   // (no book is open in a page that is gone"), 'the menu of a PDF goes when the page is reloaded or gone');
  for (const id of ['pages-pages-field', 'pages-pictures', 'pages-pictures-list']) assert.ok(html.includes('id="' + id + '"'), id);
  assert.ok(html.includes('<ol id="pages-pictures-list" tabindex="-1"></ol>'), 'a list that scrolls is not a stop of the Tab key (it was a trap in the window)');
  assert.match(read('../src/renderer/style.css'), /#message-backdrop\{z-index:14\}/, 'above the reader (8) and the windows over it (13)'); assert.match(read('../src/renderer/style.css'), /\.pages-pictures\[hidden\]\{display:none\}/); assert.match(read('../src/renderer/style.css'), /\.pages-pictures ol\{[^}]*list-style:decimal/);
  const docs = read('../docs/DETAILS.md'); assert.match(docs, /Insert Pages/); assert.match(docs, /pdf-restore\.js/);
  assert.ok(read('../src/renderer/pdf-documents.js').includes('export async function restoreDocumentData(bytes, data, pages) {'));
});
