'use strict';
// Writes a PDF from pictures, one picture to a page, straight to a file (a comic of hundreds of pages is not held in memory). JPEG pictures are put in as they are (DCTDecode), and so are PNG pictures without transparency and without
// interlacing (the PNG's own compressed data goes in as FlateDecode with PNG predictors), so nothing is decoded and nothing is made worse. A PNG with an alpha channel (the pages Leaf itself makes from a PDF are such) has its rows
// unfiltered and its colour and alpha put in as two streams, the alpha as the soft mask (left out when every pixel is opaque). A picture that cannot go in like that (interlaced or 16-bit PNG, a transparent colour, WebP, GIF, BMP, AVIF,
// arithmetic-coded or 12-bit JPEG) is described by classifyImage() as needing a conversion; the window makes a PNG of it (a canvas can read every kind) and that PNG goes in.
const fs = require('node:fs');
const zlib = require('node:zlib');
const util = require('node:util');
const { sniffImage } = require('./docmodel.cjs');

class PdfError extends Error { constructor(message) { super(message); this.name = 'PdfError'; } }
const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] };
const DPI = 150;
const MAX_ALPHA_PIXELS = 48e6;
const inflate = util.promisify(zlib.inflate), deflate = util.promisify(zlib.deflate);

// What a picture is and whether it can go into the PDF as it is: { kind: 'jpeg' | 'png' | 'other', embeddable, width, height, reason }. classifyFull() also holds what the writer needs to put a PNG in (its picture data and palette); the summary that is kept
// per picture of a long session (classifyImage) does not, so that a comic of many PNG pages does not sit in memory while it waits.
function classifyFull(data, keep = true) {
  const info = sniffImage(data);
  if (!info) return { kind: 'unknown', embeddable: false, width: 0, height: 0, reason: 'not a picture that Leaf knows' };
  if (info.type === 'image/jpeg') {
    const frame = jpegFrame(data);
    if (!frame || !(info.width > 0 && info.height > 0)) return { kind: 'jpeg', embeddable: false, width: info.width, height: info.height, reason: 'a JPEG whose size could not be read' };
    if (frame.marker === 0xc9 || frame.marker === 0xca || frame.marker === 0xcb || frame.marker === 0xcd || frame.marker === 0xce || frame.marker === 0xcf) return { kind: 'jpeg', embeddable: false, width: info.width, height: info.height, reason: 'an arithmetic-coded or lossless JPEG' };
    if (frame.precision !== 8) return { kind: 'jpeg', embeddable: false, width: info.width, height: info.height, reason: 'a JPEG with ' + frame.precision + ' bits' };
    if (![1, 3, 4].includes(frame.components)) return { kind: 'jpeg', embeddable: false, width: info.width, height: info.height, reason: 'a JPEG with ' + frame.components + ' colour channels' };
    const orientation = jpegOrientation(data);
    if (orientation > 1) return { kind: 'jpeg', embeddable: false, width: info.width, height: info.height, orientation, reason: 'a JPEG that is stored turned (the camera orientation is ' + orientation + ')' };
    return { kind: 'jpeg', embeddable: true, width: info.width, height: info.height, components: frame.components, adobe: frame.adobe };
  }
  if (info.type === 'image/png') {
    const png = pngParts(data, keep);
    if (!png) return { kind: 'png', embeddable: false, width: info.width, height: info.height, reason: 'a damaged PNG' };
    const out = { kind: 'png', width: png.width, height: png.height, ...png };
    if (png.interlace) return { ...out, embeddable: false, reason: 'an interlaced PNG' };
    if (png.colorType === 4 || png.colorType === 6) {
      if (png.bitDepth !== 8) return { ...out, embeddable: false, reason: 'a 16-bit PNG with transparency' };
      if (png.width * png.height > MAX_ALPHA_PIXELS) return { ...out, embeddable: false, reason: 'a PNG with transparency that is too large (' + Math.round(png.width * png.height / 1e6) + ' million pixels)' };
      return { ...out, embeddable: true, alpha: true };
    }
    if (png.hasTransparency) return { ...out, embeddable: false, reason: 'a PNG with a transparent colour' };
    if (png.colorType === 3 && !png.palette) return { ...out, embeddable: false, reason: 'a PNG without its palette' };
    return { ...out, embeddable: true };
  }
  return { kind: 'other', embeddable: false, width: info.width, height: info.height, reason: 'a ' + info.type.replace('image/', '').toUpperCase() + ' picture' };
}

const classifyImage = data => classifyFull(data, false);

// The camera's Orientation (1 to 8) from the EXIF block of a JPEG; 1 when there is none. A PDF viewer does not apply it, so a picture that is stored turned cannot go in as it is.
function jpegOrientation(data) {
  let at = 2;
  while (at + 4 < data.length) {
    if (data[at] !== 0xff) { at++; continue; }
    const marker = data[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    if (marker === 0xda || marker === 0xd9) return 1;
    const length = data.readUInt16BE(at + 2);
    if (marker === 0xe1 && length >= 16 && data.toString('latin1', at + 4, at + 10) === 'Exif\x00\x00') {
      const tiff = at + 10, little = data.toString('latin1', tiff, tiff + 2) === 'II';
      const u16 = p => (little ? data.readUInt16LE(p) : data.readUInt16BE(p)), u32 = p => (little ? data.readUInt32LE(p) : data.readUInt32BE(p));
      try { const ifd = tiff + u32(tiff + 4), count = u16(ifd); for (let i = 0; i < count; i++) { const entry = ifd + 2 + i * 12; if (u16(entry) === 0x0112) { const value = u16(entry + 8); return value >= 1 && value <= 8 ? value : 1; } } } catch {}
      return 1;
    }
    at += 2 + length;
  }
  return 1;
}

function jpegFrame(data) {
  let at = 2, adobe = null;
  while (at + 4 < data.length) {
    if (data[at] !== 0xff) { at++; continue; }
    const marker = data[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    const length = data.readUInt16BE(at + 2);
    if (marker === 0xee && length >= 14 && data.toString('latin1', at + 4, at + 9) === 'Adobe') adobe = { transform: data[at + 15] };
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { marker, precision: data[at + 4], height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7), components: data[at + 9], adobe };
    at += 2 + length;
  }
  return null;
}

function pngParts(data, keep = true) {
  if (data.length < 33) return null;
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20), bitDepth = data[24], colorType = data[25], interlace = data[28];
  const idat = []; let palette = null, hasTransparency = false, at = 8;
  while (at + 12 <= data.length) {
    const length = data.readUInt32BE(at), type = data.toString('latin1', at + 4, at + 8);
    if (at + 12 + length > data.length) return null;
    const body = data.subarray(at + 8, at + 8 + length);
    if (type === 'IDAT') { if (keep) idat.push(body); else idat.length = 1; } else if (type === 'PLTE') palette = keep ? Buffer.from(body) : body; else if (type === 'tRNS') hasTransparency = true; else if (type === 'IEND') break;
    at += 12 + length;
  }
  if (!idat.length || !width || !height) return null;
  return { width, height, bitDepth, colorType, interlace, palette: keep ? palette : !!palette, hasTransparency, idat: keep ? Buffer.concat(idat) : null };
}

const pdfString = text => { const bytes = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(String(text), 'utf16le').swap16()]); return '<' + bytes.toString('hex') + '>'; };
const num = value => (Math.round(value * 1000) / 1000).toString();

// Undoes the PNG filters of one row in place (line: the filtered row without its filter byte; before: the row above, already undone; bpp: bytes per pixel).
function unfilter(type, line, before, bpp) {
  const n = line.length;
  if (type === 1) for (let i = bpp; i < n; i++) line[i] = (line[i] + line[i - bpp]) & 255;
  else if (type === 2) for (let i = 0; i < n; i++) line[i] = (line[i] + before[i]) & 255;
  else if (type === 3) for (let i = 0; i < n; i++) line[i] = (line[i] + (((i >= bpp ? line[i - bpp] : 0) + before[i]) >> 1)) & 255;
  else if (type === 4) for (let i = 0; i < n; i++) { const a = i >= bpp ? line[i - bpp] : 0, b = before[i], c = i >= bpp ? before[i - bpp] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); line[i] = (line[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
  else if (type !== 0) throw new PdfError('A PNG row with an unknown filter.');
}

// A PNG with an alpha channel (8 bits, not interlaced, grey or RGB): its colour and its alpha as two deflated streams for the PDF (the alpha becomes the picture's soft mask); { color, alpha, opaque }.
async function splitAlpha(info) {
  const channels = info.colorType === 6 ? 4 : 2, stride = info.width * channels, colors = channels - 1, expected = (stride + 1) * info.height;
  let raw;
  try { raw = await inflate(info.idat, { maxOutputLength: expected }); } catch (error) {
    if (error && (error.code === 'ERR_BUFFER_TOO_LARGE' || /larger than|maxOutputLength/i.test(String(error.message)))) throw new PdfError('A PNG whose picture data is larger than its size says.');
    throw new PdfError('A PNG whose picture data is damaged (' + ((error && error.message) || 'unreadable') + ').');
  }
  if (raw.length < expected) throw new PdfError('A PNG whose picture data is too short.');
  const color = Buffer.allocUnsafe(info.width * info.height * colors), alpha = Buffer.allocUnsafe(info.width * info.height);
  let before = Buffer.alloc(stride), opaque = true;
  for (let y = 0; y < info.height; y++) {
    const start = y * (stride + 1), line = raw.subarray(start + 1, start + 1 + stride);
    unfilter(raw[start], line, before, channels);
    for (let x = 0, c = y * info.width * colors, a = y * info.width; x < info.width; x++) {
      for (let k = 0; k < colors; k++) color[c++] = line[x * channels + k];
      const value = line[x * channels + colors]; alpha[a++] = value; if (value !== 255) opaque = false;
    }
    before = line;
  }
  return { color: await deflate(color), alpha: opaque ? null : await deflate(alpha), opaque };
}

// The objects of one picture's page: the image (and its soft mask when the picture has see-through parts).
async function imageObjects(data, info) {
  if (info.kind === 'jpeg') {
    const colorSpace = info.components === 1 ? '/DeviceGray' : info.components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    const decode = info.components === 4 && info.adobe ? ' /Decode [1 0 1 0 1 0 1 0]' : '';
    return { dict: '/Type /XObject /Subtype /Image /Width ' + info.width + ' /Height ' + info.height + ' /ColorSpace ' + colorSpace + ' /BitsPerComponent 8 /Filter /DCTDecode' + decode, body: data };
  }
  if (info.alpha) {
    const parts = await splitAlpha(info);
    return {
      dict: '/Type /XObject /Subtype /Image /Width ' + info.width + ' /Height ' + info.height + ' /ColorSpace ' + (info.colorType === 6 ? '/DeviceRGB' : '/DeviceGray') + ' /BitsPerComponent 8 /Filter /FlateDecode', body: parts.color,
      mask: parts.alpha ? { dict: '/Type /XObject /Subtype /Image /Width ' + info.width + ' /Height ' + info.height + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', body: parts.alpha } : null,
    };
  }
  const colors = info.colorType === 2 ? 3 : 1;
  let colorSpace = info.colorType === 0 ? '/DeviceGray' : info.colorType === 2 ? '/DeviceRGB' : '[/Indexed /DeviceRGB ' + (Math.floor(info.palette.length / 3) - 1) + ' <' + info.palette.toString('hex') + '>]';
  return { dict: '/Type /XObject /Subtype /Image /Width ' + info.width + ' /Height ' + info.height + ' /ColorSpace ' + colorSpace + ' /BitsPerComponent ' + info.bitDepth + ' /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ' + colors + ' /BitsPerComponent ' + info.bitDepth + ' /Columns ' + info.width + ' >>', body: info.idat };
}

// Page size in points from the picture and the choice: 'image' (the picture's own size at 150 dpi), 'a4' or 'letter' (the picture is fitted into the page, centred).
function placement(info, size) {
  const w = info.width || 1, h = info.height || 1;
  if (size === 'a4' || size === 'letter') {
    let [pw, ph] = PAGE_SIZES[size];
    if (w > h) [pw, ph] = [ph, pw];
    const scale = Math.min(pw / w, ph / h), dw = w * scale, dh = h * scale;
    return { pageW: pw, pageH: ph, x: (pw - dw) / 2, y: (ph - dh) / 2, w: dw, h: dh };
  }
  const pageW = Math.max(3, w * 72 / DPI), pageH = Math.max(3, h * 72 / DPI);
  return { pageW, pageH, x: 0, y: 0, w: pageW, h: pageH };
}

class PdfFileWriter {
  constructor(handle, file, options) { this.handle = handle; this.file = file; this.offset = 0; this.offsets = []; this.pages = []; this.closed = false; this.options = options; this.nextObject = 3; }
  static async create(file, options = {}) {
    const handle = await fs.promises.open(file, 'wx'), writer = new PdfFileWriter(handle, file, { size: 'image', ...options });
    await writer.raw(Buffer.concat([Buffer.from('%PDF-1.5\n%'), Buffer.from([0xe2, 0xe3, 0xcf, 0xd3]), Buffer.from('\n')]));
    return writer;
  }
  async raw(buffer) { await this.handle.write(buffer); this.offset += buffer.length; }
  async object(number, text, stream) {
    this.offsets[number] = this.offset;
    if (stream) { await this.raw(Buffer.from(number + ' 0 obj\n<< ' + text + ' /Length ' + stream.length + ' >>\nstream\n')); await this.raw(stream); await this.raw(Buffer.from('\nendstream\nendobj\n')); }
    else await this.raw(Buffer.from(number + ' 0 obj\n' + text + '\nendobj\n'));
  }
  // data: the bytes of a JPEG or PNG; the picture must be one that classifyImage says is embeddable.
  async addPage(data) {
    const info = classifyFull(data);
    if (!info.embeddable) throw new PdfError('A picture cannot be put into the PDF as it is (' + (info.reason || 'unknown') + ').');
    const image = await imageObjects(data, info), place = placement(info, this.options.size);
    const imageNumber = this.nextObject++, maskNumber = image.mask ? this.nextObject++ : 0, contentNumber = this.nextObject++, pageNumber = this.nextObject++;
    if (maskNumber) await this.object(maskNumber, image.mask.dict, image.mask.body);
    await this.object(imageNumber, image.dict + (maskNumber ? ' /SMask ' + maskNumber + ' 0 R' : ''), image.body);
    const content = Buffer.from('q ' + num(place.w) + ' 0 0 ' + num(place.h) + ' ' + num(place.x) + ' ' + num(place.y) + ' cm /Im0 Do Q');
    await this.object(contentNumber, '', content);
    await this.object(pageNumber, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(place.pageW) + ' ' + num(place.pageH) + '] /Resources << /XObject << /Im0 ' + imageNumber + ' 0 R >> /ProcSet [/PDF /ImageB /ImageC] >> /Contents ' + contentNumber + ' 0 R >>');
    this.pages.push(pageNumber);
    return { width: info.width, height: info.height };
  }
  async close() {
    if (this.closed) return; this.closed = true;
    try {
      if (!this.pages.length) throw new PdfError('There are no pages to write.');
      const infoNumber = this.nextObject++;
      await this.object(2, '<< /Type /Pages /Count ' + this.pages.length + ' /Kids [' + this.pages.map(n => n + ' 0 R').join(' ') + '] >>');
      await this.object(1, '<< /Type /Catalog /Pages 2 0 R >>');
      await this.object(infoNumber, '<< /Producer (Leaf Book Library)' + (this.options.title ? ' /Title ' + pdfString(this.options.title) : '') + ' >>');
      const xrefAt = this.offset, count = this.nextObject;
      let xref = 'xref\n0 ' + count + '\n0000000000 65535 f \n';
      for (let n = 1; n < count; n++) xref += String(this.offsets[n]).padStart(10, '0') + ' 00000 n \n';
      await this.raw(Buffer.from(xref + 'trailer\n<< /Size ' + count + ' /Root 1 0 R /Info ' + infoNumber + ' 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n'));
    } finally { await this.handle.close(); }
  }
  async abort() { this.closed = true; try { await this.handle.close(); } catch {} try { await fs.promises.rm(this.file, { force: true }); } catch {} }
}

module.exports = { PdfFileWriter, classifyImage, classifyFull, PdfError, placement, pngParts, jpegFrame, jpegOrientation };
