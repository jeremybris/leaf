// Pictures as the pages of a PDF (Edit > Insert Pages, 1.9.15). The PDF is made here, in memory, and handed to PDF.js (extractPages, page-edit.js insertPageInfos), which puts its pages into the book.
// A JPEG goes in as it is (DCTDecode: nothing is decoded, nothing is made worse) unless it cannot (a CMYK or arithmetic-coded or lossless JPEG, a 12-bit one). A JPEG that the camera stored turned (Exif orientation 2 to 8) goes in as it is too:
// the page draws it turned (orientationMatrix), and the colour profile it carries goes with it (ICCBased) so its colours are the ones the picture was made with. Every other picture - PNG, WebP, GIF, BMP, AVIF, and the JPEGs that cannot go in as they are -
// is read by the window (a canvas reads every kind, turned the way it was taken: `decode`) and its colours go in packed, as flate-compressed RGB, with its transparency as a soft mask when it has any.
// Each picture is one page of the size the caller says (the size of the page of the book it goes next to), the picture fitted into it as large as it goes and centred.
const encoder = new TextEncoder();
export const MAX_PICTURE_PIXELS = 64e6;
export class PicturePdfError extends Error { constructor(message, options = {}) { super(message); this.name = 'PicturePdfError'; this.tooLarge = options.tooLarge === true; } }

const num = value => String(Math.round(value * 1000) / 1000);
const ascii = (data, from, to) => String.fromCharCode(...data.subarray(from, to));

// The colour profile of a JPEG (APP2 "ICC_PROFILE", in as many pieces as it was cut into), when it is whole and fits the picture: { bytes, components } or null.
function jpegProfile(pieces, components) {
  if (!pieces.size) return null;
  const count = pieces.get(0)?.count; if (!(count >= 1) || pieces.size - 1 !== count) return null;
  const chunks = []; for (let at = 1; at <= count; at++) { const piece = pieces.get(at); if (!piece) return null; chunks.push(piece.bytes); }
  let length = 0; for (const chunk of chunks) length += chunk.length;
  if (length < 128) return null;
  const bytes = new Uint8Array(length); let at = 0; for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
  const declared = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0, space = ascii(bytes, 16, 20);
  if (declared !== length || ascii(bytes, 36, 40) !== 'acsp') return null;
  if (!((space === 'RGB ' && components === 3) || (space === 'GRAY' && components === 1))) return null;
  return { bytes, components };
}

// What a JPEG is and whether it can go in as it is: { width, height, components, progressive, orientation, profile, embeddable, reason }.
export function jpegInfo(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const none = reason => ({ width: 0, height: 0, components: 0, progressive: false, orientation: 1, profile: null, embeddable: false, reason });
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return none('not a JPEG');
  const u16 = at => (data[at] << 8) | data[at + 1];
  let at = 2, orientation = 1, frame = null; const pieces = new Map();
  while (at + 4 <= data.length) {
    if (data[at] !== 0xff) { at++; continue; }
    const marker = data[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) break;
    const length = u16(at + 2);
    if (length < 2) break;
    if (marker === 0xe1 && length >= 16 && ascii(data, at + 4, at + 10) === 'Exif\u0000\u0000') {
      const tiff = at + 10, little = data[tiff] === 0x49;
      const get16 = position => (little ? data[position] | (data[position + 1] << 8) : (data[position] << 8) | data[position + 1]);
      const get32 = position => (little ? (data[position] | (data[position + 1] << 8) | (data[position + 2] << 16) | (data[position + 3] << 24)) >>> 0 : ((data[position] << 24) | (data[position + 1] << 16) | (data[position + 2] << 8) | data[position + 3]) >>> 0);
      try {
        const directory = tiff + get32(tiff + 4), count = get16(directory);
        for (let i = 0; i < count && directory + 2 + i * 12 + 12 <= data.length; i++) { const entry = directory + 2 + i * 12; if (get16(entry) === 0x0112) { const value = get16(entry + 8); orientation = value >= 1 && value <= 8 ? value : 1; break; } }
      } catch { orientation = 1; }
    }
    if (marker === 0xe2 && length >= 18 && ascii(data, at + 4, at + 16) === 'ICC_PROFILE\u0000') {
      const sequence = data[at + 16], total = data[at + 17];
      if (sequence >= 1 && sequence <= total) { pieces.set(sequence, { bytes: data.subarray(at + 18, at + 2 + length) }); pieces.set(0, { count: total }); }
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      frame = { marker, precision: data[at + 4], height: u16(at + 5), width: u16(at + 7), components: data[at + 9] };
      break;
    }
    at += 2 + length;
  }
  if (!frame || !(frame.width > 0 && frame.height > 0)) return none('a JPEG whose size could not be read');
  const out = { width: frame.width, height: frame.height, components: frame.components, progressive: frame.marker === 0xc2, orientation, profile: null, embeddable: true, reason: '' };
  if (![0xc0, 0xc1, 0xc2].includes(frame.marker)) return { ...out, embeddable: false, reason: 'an arithmetic-coded or lossless JPEG' };
  if (frame.precision !== 8) return { ...out, embeddable: false, reason: 'a JPEG with ' + frame.precision + ' bits' };
  if (![1, 3].includes(frame.components)) return { ...out, embeddable: false, reason: 'a JPEG with ' + frame.components + ' colour channels' };
  return { ...out, profile: jpegProfile(pieces, frame.components) };
}
export const isJpeg = bytes => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

// The picture placed in a page of `pageW` x `pageH` points: as large as it goes, centred.
export function placeInPage(width, height, pageW, pageH) {
  const w = width || 1, h = height || 1, scale = Math.min(pageW / w, pageH / h), drawW = w * scale, drawH = h * scale;
  return { x: (pageW - drawW) / 2, y: (pageH - drawH) / 2, w: drawW, h: drawH };
}

// How a picture stored as the camera held it is drawn the way it was meant to be seen (Exif orientation 1 to 8): the matrix (for `cm`) that puts the stored picture - the unit square of a PDF image, its first row at the top - in the rectangle
// `rect` ({ x, y, w, h }: where the picture as SEEN goes, so w and h are already swapped for 5 to 8). The stored point (sx, sy) (0 to 1, down from the top left) is seen at (u, v) = (a1 sx + a2 sy + a0, b1 sx + b2 sy + b0).
const ORIENTATIONS = [null, [1, 0, 0, 0, 1, 0], [-1, 0, 1, 0, 1, 0], [-1, 0, 1, 0, -1, 1], [1, 0, 0, 0, -1, 1], [0, 1, 0, 1, 0, 0], [0, -1, 1, 1, 0, 0], [0, -1, 1, -1, 0, 1], [0, 1, 0, -1, 0, 1]];
export function orientationMatrix(orientation, rect) {
  const [a1, a2, a0, b1, b2, b0] = ORIENTATIONS[orientation >= 1 && orientation <= 8 ? orientation : 1], { x, y, w, h } = rect;
  return [w * a1, -h * b1, -w * a2, h * b2, x + w * (a2 + a0), y + h - h * (b2 + b0)].map(value => value + 0);   // (+ 0: no negative zero)
}

async function defaultDeflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// RGBA pixels -> what the PDF holds: gray when every pixel is gray, else RGB; the alpha when any pixel is not opaque.
export function splitPixels(rgba, width, height) {
  const count = width * height; let gray = true, opaque = true;
  for (let i = 0, p = 0; i < count; i++, p += 4) { if (gray && (rgba[p] !== rgba[p + 1] || rgba[p] !== rgba[p + 2])) gray = false; if (opaque && rgba[p + 3] !== 255) opaque = false; if (!gray && !opaque) break; }
  const color = new Uint8Array(count * (gray ? 1 : 3)), alpha = opaque ? null : new Uint8Array(count);
  for (let i = 0, p = 0, c = 0; i < count; i++, p += 4) {
    if (gray) color[c++] = rgba[p]; else { color[c++] = rgba[p]; color[c++] = rgba[p + 1]; color[c++] = rgba[p + 2]; }
    if (alpha) alpha[i] = rgba[p + 3];
  }
  return { color, alpha, gray };
}

// A short fingerprint of a colour profile, so that pictures of one camera share one copy of it.
function profileKey(bytes) { let hash = 2166136261; for (let at = 0; at < bytes.length; at++) { hash ^= bytes[at]; hash = Math.imul(hash, 16777619) >>> 0; } return bytes.length + ':' + hash; }

// pictures: [{ name, bytes }]. sizes: (index) -> { width, height } in points. decode: (bytes, name) -> { width, height, rgba }. maxBytes: the most the PDF may be (the pictures stored take room: a picture that goes over it stops the work). -> the PDF as bytes.
export async function picturesPdf(pictures, { sizes, decode, deflate = defaultDeflate, title = '', maxBytes = Infinity, margin = 0 } = {}) {
  if (!Array.isArray(pictures) || !pictures.length) throw new PicturePdfError('There are no pictures to put in the book.');
  const parts = []; let length = 0; const offsets = [];
  const raw = piece => { const bytes = typeof piece === 'string' ? encoder.encode(piece) : piece; parts.push(bytes); length += bytes.length; };
  const object = (number, dictionary, stream) => {
    offsets[number] = length;
    if (stream) { raw(number + ' 0 obj\n<< ' + dictionary + ' /Length ' + stream.length + ' >>\nstream\n'); raw(stream); raw('\nendstream\nendobj\n'); }
    else raw(number + ' 0 obj\n' + dictionary + '\nendobj\n');
  };
  raw('%PDF-1.5\n%'); raw(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3])); raw('\n');
  let next = 3; const pageNumbers = [], profiles = new Map();
  for (let index = 0; index < pictures.length; index++) {
    const { name, bytes } = pictures[index], size = sizes(index);
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let width, height, image, orientation = 1, profileNumber = 0;
    const info = isJpeg(data) ? jpegInfo(data) : null;
    if (info && info.embeddable) {
      width = info.width; height = info.height; orientation = info.orientation;
      if (info.profile) {
        const key = profileKey(info.profile.bytes); profileNumber = profiles.get(key) || 0;
        if (!profileNumber) { profileNumber = next++; profiles.set(key, profileNumber); object(profileNumber, '/N ' + info.components + ' /Alternate ' + (info.components === 1 ? '/DeviceGray' : '/DeviceRGB') + ' /Filter /FlateDecode', await deflate(info.profile.bytes)); }
      }
      const space = profileNumber ? '[/ICCBased ' + profileNumber + ' 0 R]' : (info.components === 1 ? '/DeviceGray' : '/DeviceRGB');
      image = { dictionary: '/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace ' + space + ' /BitsPerComponent 8 /Filter /DCTDecode', body: data };
    } else {
      let decoded;
      try { decoded = await decode(data, name); } catch (error) { throw new PicturePdfError('The picture "' + name + '" could not be read' + (error?.message ? ' (' + error.message + ')' : '') + '.'); }
      if (!decoded || !(decoded.width > 0 && decoded.height > 0) || !decoded.rgba) throw new PicturePdfError('The picture "' + name + '" could not be read.');
      width = decoded.width; height = decoded.height;
      if (width * height > MAX_PICTURE_PIXELS) throw new PicturePdfError('The picture "' + name + '" is too large (' + Math.round(width * height / 1e6) + ' million pixels).');
      const parts2 = splitPixels(decoded.rgba, width, height);
      image = { dictionary: '/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace ' + (parts2.gray ? '/DeviceGray' : '/DeviceRGB') + ' /BitsPerComponent 8 /Filter /FlateDecode', body: await deflate(parts2.color) };
      if (parts2.alpha) image.mask = { dictionary: '/Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode', body: await deflate(parts2.alpha) };
    }
    const turned = orientation >= 5, pageW = Math.max(3, Number(size?.width) || 612), pageH = Math.max(3, Number(size?.height) || 792), place = placeInPage(turned ? height : width, turned ? width : height, Math.max(3, pageW - 2 * margin), Math.max(3, pageH - 2 * margin));
    if (margin) { place.x += margin; place.y += margin; }   // (Create PDF: a margin of the paper around the picture; Insert Pages has none)
    const imageNumber = next++, maskNumber = image.mask ? next++ : 0, contentNumber = next++, pageNumber = next++;
    if (maskNumber) object(maskNumber, image.mask.dictionary, image.mask.body);
    object(imageNumber, image.dictionary + (maskNumber ? ' /SMask ' + maskNumber + ' 0 R' : ''), image.body);
    object(contentNumber, '', encoder.encode('q ' + orientationMatrix(orientation, place).map(num).join(' ') + ' cm /Im0 Do Q'));
    object(pageNumber, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + num(pageW) + ' ' + num(pageH) + '] /Resources << /XObject << /Im0 ' + imageNumber + ' 0 R >> /ProcSet [/PDF /ImageB /ImageC] >> /Contents ' + contentNumber + ' 0 R >>');
    pageNumbers.push(pageNumber);
    if (length > maxBytes) throw new PicturePdfError('The pictures are too large together: stored in the book they would make it larger than Leaf can keep as a changed book (1 GB). Choose fewer pictures, or smaller ones.', { tooLarge: true });
  }
  object(2, '<< /Type /Pages /Count ' + pageNumbers.length + ' /Kids [' + pageNumbers.map(n => n + ' 0 R').join(' ') + '] >>');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const infoNumber = next++;
  object(infoNumber, '<< /Producer (Leaf Book Library)' + (title ? ' /Title (' + String(title).replace(/[()\\]/g, ' ').slice(0, 200) + ')' : '') + ' >>');
  const xrefAt = length; let xref = 'xref\n0 ' + next + '\n0000000000 65535 f \n';
  for (let n = 1; n < next; n++) xref += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
  raw(xref + 'trailer\n<< /Size ' + next + ' /Root 1 0 R /Info ' + infoNumber + ' 0 R >>\nstartxref\n' + xrefAt + '\n%%EOF\n');
  const out = new Uint8Array(length); let at = 0;
  for (const piece of parts) { out.set(piece, at); at += piece.length; }
  return out;
}
