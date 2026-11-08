// Compress PDF (Settings > PDF Tools), the part that runs in the window because it needs the browser's picture codecs: every picture that is saved in a form we understand (one JPEG, or Flate with 8 bits for each of gray, RGB or an ICC profile of those)
// is decoded, made smaller in dots when it has more of them than the page shows (the pixels per inch are measured from the page itself), saved again as a JPEG at the chosen quality, and kept ONLY if the new one is smaller. Masks, indexed and CMYK pictures, JPEG 2000,
// black-and-white scans (JBIG2, CCITT) and inline pictures are left as they are. Then the file is tidied: thumbnails and (when asked) metadata go, streams that were stored plain are compressed, objects nobody points to are dropped, and the PDF is written
// with object streams. The program that receives the result refuses it unless it is smaller than the original.
import * as C from '@cantoo/pdf-lib';

const N = C.PDFName.of;
export class Cancelled extends Error { constructor() { super('Stopped.'); this.name = 'Cancelled'; } }
export const PRESETS = {
  light: { label: 'Light: the pictures keep nearly all of their quality', quality: 85, downsample: true, above: 300, target: 220 },
  balanced: { label: 'Balanced: a good picture in a much smaller file', quality: 70, downsample: true, above: 200, target: 150 },
  strong: { label: 'Strong: the smallest file; pictures are softer', quality: 50, downsample: true, above: 150, target: 110 },
};
export const ADVANCED_DEFAULTS = { quality: 70, downsample: true, above: 200, target: 150, streams: true, thumbnails: true, metadata: false };
const MIN_PICTURE_BYTES = 6000;
const STORAGE_KEYS = new Set(['/Filter', '/DecodeParms', '/DL', '/F', '/FFilter', '/FDecodeParms', '/Length', '/Width', '/Height', '/BitsPerComponent', '/Decode']);

// ---- a small reader of content streams: { op, args } with numbers, { name }, strings and arrays; inline pictures are skipped
const WS = new Uint8Array(256); for (const code of [0, 9, 10, 12, 13, 32]) WS[code] = 1;
const DELIM = new Uint8Array(256); for (const char of '()<>[]{}/%') DELIM[char.charCodeAt(0)] = 1;
const latin = (bytes, from, to) => { let text = ''; for (let k = from; k < to; k++) text += String.fromCharCode(bytes[k]); return text; };
export function* scan(bytes) {
  let i = 0; const n = bytes.length, stack = [], arrays = [], push = value => (arrays.length ? arrays[arrays.length - 1] : stack).push(value);
  while (i < n) {
    const c = bytes[i];
    if (WS[c]) { i++; continue; }
    if (c === 0x25) { while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++; continue; }
    if (c === 0x2f) { let j = i + 1; while (j < n && !WS[bytes[j]] && !DELIM[bytes[j]]) j++; push({ name: latin(bytes, i + 1, j) }); i = j; continue; }
    if (c === 0x28) { let depth = 1, j = i + 1; while (j < n && depth) { const d = bytes[j]; if (d === 0x5c) j++; else if (d === 0x28) depth++; else if (d === 0x29) depth--; j++; } push({ str: true }); i = j; continue; }
    if (c === 0x3c) { if (bytes[i + 1] === 0x3c) { arrays.push([]); i += 2; continue; } let j = i + 1; while (j < n && bytes[j] !== 0x3e) j++; push({ str: true }); i = j + 1; continue; }
    if (c === 0x3e) { if (bytes[i + 1] === 0x3e) { const d = arrays.pop(); if (d) push({ dict: d }); i += 2; } else i++; continue; }
    if (c === 0x5b) { arrays.push([]); i++; continue; }
    if (c === 0x5d) { const a = arrays.pop(); if (a) push(a); i++; continue; }
    if (c === 0x7b || c === 0x7d || c === 0x29) { i++; continue; }
    let j = i; while (j < n && !WS[bytes[j]] && !DELIM[bytes[j]]) j++;
    const token = latin(bytes, i, j); i = j; const number = Number(token);
    if (token !== '' && !Number.isNaN(number) && /^[+-]?[\d.]/.test(token)) { push(number); continue; }
    if (token === 'BI') {
      let k = i; while (k < n - 1) { if (bytes[k] === 0x49 && bytes[k + 1] === 0x44 && WS[bytes[k - 1]] && (k + 2 >= n || WS[bytes[k + 2]])) break; k++; } k += 3;
      while (k < n - 1) { if (bytes[k] === 0x45 && bytes[k + 1] === 0x49 && WS[bytes[k - 1]] && (k + 2 >= n || WS[bytes[k + 2]])) break; k++; }
      i = k + 2; stack.length = 0; arrays.length = 0; yield { op: 'BI', args: [] }; continue;
    }
    const args = stack.splice(0); arrays.length = 0; yield { op: token, args };
  }
}

const unitOf = page => { const value = page.node.lookup(N('UserUnit')); const n = value instanceof C.PDFNumber ? value.asNumber() : NaN; return Number.isFinite(n) && n > 0 ? n : 1; };   // (a page can count in units of more than 1/72 inch)
// ---- how many pixels per inch each picture gets on the pages (the smallest, when it is placed more than once): Map<ref tag, ppi>
const multiply = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
function decoded(ctx, streamOrRef) { const stream = ctx.lookup(streamOrRef); if (!stream) return new Uint8Array(0); try { return C.decodePDFRawStream(stream).decode(); } catch { return new Uint8Array(0); } }
function pageContent(ctx, page) {
  const contents = page.node.Contents(); if (!contents) return new Uint8Array(0);
  const parts = (contents instanceof C.PDFArray ? contents.asArray() : [contents]).map(ref => decoded(ctx, ref)); let length = 0; for (const part of parts) length += part.length + 1;
  const out = new Uint8Array(length); let at = 0; for (const part of parts) { out.set(part, at); at += part.length; out[at++] = 10; } return out;
}
function resourcesOf(ctx, node) { let current = node; for (let i = 0; i < 32 && current; i++) { const resources = current.get(N('Resources')); if (resources) return ctx.lookup(resources); current = ctx.lookup(current.get(N('Parent'))); } return null; }
export function measurePpi(doc) {
  const ctx = doc.context, out = new Map(), budget = { operations: 4000000 }, uses = new Map();   // (a form used in many places is walked at most 300 times, and no PDF costs more than 4 million operators)
  const walk = (bytes, resources, ctm, depth, seenForms, unit) => {
    const xobjects = resources && ctx.lookup(resources.get(N('XObject'))), stack = [ctm];
    for (const { op, args } of scan(bytes)) {
      if (--budget.operations < 0) return;
      if (op === 'q') stack.push(stack[stack.length - 1]);
      else if (op === 'Q') { if (stack.length > 1) stack.pop(); }
      else if (op === 'cm' && args.length === 6 && args.every(a => typeof a === 'number')) stack[stack.length - 1] = multiply(args, stack[stack.length - 1]);
      else if (op === 'Do' && args[0] && args[0].name && xobjects) {
        const ref = xobjects.get(N(args[0].name)), object = ctx.lookup(ref); if (!object || !object.dict) continue;
        const subtype = object.dict.get(N('Subtype')), m = stack[stack.length - 1];
        if (subtype === N('Image')) {
          const width = object.dict.lookup(N('Width'))?.asNumber(), height = object.dict.lookup(N('Height'))?.asNumber(), sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
          if (width && height && sx > 1e-6 && sy > 1e-6) { const ppi = Math.min(width / (sx * unit / 72), height / (sy * unit / 72)), key = ref.toString(); out.set(key, Math.min(out.get(key) ?? Infinity, ppi)); }
        } else if (subtype === N('Form') && depth < 12 && !seenForms.has(ref.toString())) {
          const used = (uses.get(ref.toString()) || 0) + 1; uses.set(ref.toString(), used); if (used > 300) continue;
          const matrix = object.dict.get(N('Matrix')); let next = m; if (matrix instanceof C.PDFArray) next = multiply(matrix.asArray().map(v => v.asNumber()), m);
          walk(decoded(ctx, ref), ctx.lookup(object.dict.get(N('Resources'))) || resources, next, depth + 1, new Set([...seenForms, ref.toString()]), unit);
        }
      }
    }
  };
  for (const page of doc.getPages()) walk(pageContent(ctx, page), resourcesOf(ctx, page.node), [1, 0, 0, 1, 0, 0], 0, new Set(), unitOf(page));
  return out;
}

// ---- undo a PDF /Predictor on inflated 8-bit sample data (PNG 10-15, TIFF 2)
export function unpredict(data, predictor, colors, bpc, columns) {
  if (!predictor || predictor === 1) return data;
  const bpp = Math.max(1, (colors * bpc + 7) >> 3), rowBytes = (colors * bpc * columns + 7) >> 3;
  if (predictor === 2) { if (bpc !== 8) throw new Error('TIFF predictor needs 8 bpc'); const out = data.slice(); for (let r = 0; r + rowBytes <= out.length; r += rowBytes) for (let i = bpp; i < rowBytes; i++) out[r + i] = (out[r + i] + out[r + i - bpp]) & 255; return out; }
  const stride = rowBytes + 1, rows = Math.floor(data.length / stride), out = new Uint8Array(rows * rowBytes);
  for (let y = 0; y < rows; y++) {
    const type = data[y * stride], source = y * stride + 1, target = y * rowBytes, previous = target - rowBytes;
    for (let i = 0; i < rowBytes; i++) {
      const x = data[source + i], a = i >= bpp ? out[target + i - bpp] : 0, b = y ? out[previous + i] : 0, c = (y && i >= bpp) ? out[previous + i - bpp] : 0; let v;
      switch (type) { case 0: v = x; break; case 1: v = x + a; break; case 2: v = x + b; break; case 3: v = x + ((a + b) >> 1); break;
        case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
        default: v = x; }
      out[target + i] = v & 255;
    }
  }
  return out;
}

// ---- objects nobody points to are dropped
export function sweep(doc) {
  const ctx = doc.context, seen = new Set(), stack = [], roots = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean);
  const visit = value => {
    if (value instanceof C.PDFRef) { if (!seen.has(value.tag)) { seen.add(value.tag); const target = ctx.lookup(value); if (target) stack.push(target); } }
    else if (value instanceof C.PDFDict) { for (const inner of value.dict.values()) visit(inner); }
    else if (value instanceof C.PDFArray) { for (const inner of value.asArray()) visit(inner); }
    else if (value instanceof C.PDFStream) visit(value.dict);
  };
  roots.forEach(visit); while (stack.length) visit(stack.pop());
  let dropped = 0; for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) { ctx.delete(ref); dropped++; }
  return dropped;
}

async function transform(bytes, kind) {   // 'deflate' | 'inflate' through the browser's own streams (also in Node 18+)
  const stream = new Blob([bytes]).stream().pipeThrough(kind === 'deflate' ? new CompressionStream('deflate') : new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const filterNames = dict => { const filter = dict.lookup(N('Filter')); if (!filter) return []; return (filter instanceof C.PDFArray ? filter.asArray().map(x => x) : [filter]).map(item => String(item).slice(1)); };
// -> 1 (gray) | 3 (RGB) | 0 (a form we leave alone)
function colorsOf(ctx, dict) {
  const space = dict.lookup(N('ColorSpace'));
  if (space === N('DeviceRGB')) return 3; if (space === N('DeviceGray')) return 1;
  if (space instanceof C.PDFArray) { const [kind, profile] = space.asArray(); if (kind === N('ICCBased')) { const stream = ctx.lookup(profile), n = stream?.dict?.lookup(N('N'))?.asNumber(); return n === 3 ? 3 : n === 1 ? 1 : 0; } }
  return 0;
}

// ---- the pictures. codec.reencode({ jpeg } | { rgba, width, height }, { scale, quality }) -> { bytes, width, height } | null
export async function compressImages(doc, options, codec, { onProgress = () => {}, isCancelled = () => false } = {}) {
  const ctx = doc.context, ppis = measurePpi(doc), report = { seen: 0, replaced: 0, skipped: {}, before: 0, after: 0 };
  const skip = why => { report.skipped[why] = (report.skipped[why] || 0) + 1; };
  const items = [...ctx.enumerateIndirectObjects()].filter(([, object]) => object.dict && object.dict.get(N('Subtype')) === N('Image'));
  const masks = new Set(); for (const [, object] of items) { const mask = object.dict.get(N('SMask')); if (mask instanceof C.PDFRef) masks.add(mask.tag); }   // (a picture that is the soft mask of another is not a picture to save as a JPEG)
  let done = 0;
  for (const [ref, image] of items) {
    if (isCancelled()) throw new Cancelled();
    onProgress(++done, items.length); report.seen++;
    const dict = image.dict, filters = filterNames(dict), width = dict.lookup(N('Width'))?.asNumber(), height = dict.lookup(N('Height'))?.asNumber();
    if (!(image instanceof C.PDFRawStream)) { skip('not stored as a picture'); continue; }
    if (masks.has(ref.tag) || dict.has(N('Matte')) || dict.has(N('SMaskInData'))) { skip('transparency'); continue; }
    if (dict.has(N('ImageMask')) || dict.has(N('Mask')) || dict.has(N('Decode'))) { skip('mask'); continue; }
    if (filters.length !== 1 || !/^(DCTDecode|FlateDecode)$/.test(filters[0])) { skip(filters.join('+') || 'not compressed'); continue; }
    const colors = colorsOf(ctx, dict); if (colors !== 3) { skip(colors === 1 ? 'gray' : 'colors'); continue; }   // (the new picture is always RGB: gray ones stay as they are)
    if (!width || !height) { skip('size'); continue; }
    const raw = image.getContents(); if (raw.length < MIN_PICTURE_BYTES) { skip('small'); continue; }
    const ppi = ppis.get(ref.toString()); let scale = 1; if (options.downsample && ppi && ppi > options.above) scale = Math.max(0.05, options.target / ppi);
    let source;
    try {
      if (filters[0] === 'DCTDecode') source = { jpeg: raw };
      else {
        if ((dict.lookup(N('BitsPerComponent'))?.asNumber() ?? 8) !== 8) { skip('bits'); continue; }
        const parms = dict.lookup(N('DecodeParms')), parm = parms instanceof C.PDFArray ? ctx.lookup(parms.asArray()[0]) : parms && ctx.lookup(parms);
        const predictor = parm?.lookup?.(N('Predictor'))?.asNumber() ?? 1, columns = parm?.lookup?.(N('Columns'))?.asNumber() ?? width;
        const pixels = unpredict(await transform(raw, 'inflate'), predictor, colors, 8, columns), rgba = new Uint8ClampedArray(width * height * 4);
        if (pixels.length < width * height * colors) { skip('data'); continue; }
        for (let i = 0, j = 0; i < width * height; i++) { if (colors === 3) { rgba[j++] = pixels[i * 3]; rgba[j++] = pixels[i * 3 + 1]; rgba[j++] = pixels[i * 3 + 2]; } else { const v = pixels[i]; rgba[j++] = v; rgba[j++] = v; rgba[j++] = v; } rgba[j++] = 255; }
        source = { rgba, width, height };
      }
    } catch { skip('cannot be read'); continue; }
    let made = null; try { made = await codec.reencode(source, { scale, quality: options.quality }); } catch { made = null; }
    if (!made || !made.bytes) { skip('cannot be saved again'); continue; }
    if (made.bytes.length >= raw.length * 0.98) { skip('not smaller'); continue; }
    const fresh = ctx.obj({});   // everything the picture said about itself stays (its color space and profile, /SMask, /OC, /Interpolate, /StructParent, /Intent...) except how it is stored
    for (const [key, value] of dict.entries()) if (!STORAGE_KEYS.has(key.toString())) fresh.set(key, value);
    fresh.set(N('Type'), N('XObject')); fresh.set(N('Subtype'), N('Image')); fresh.set(N('Width'), C.PDFNumber.of(made.width)); fresh.set(N('Height'), C.PDFNumber.of(made.height)); fresh.set(N('BitsPerComponent'), C.PDFNumber.of(8)); fresh.set(N('Filter'), N('DCTDecode')); fresh.set(N('Length'), C.PDFNumber.of(made.bytes.length));
    ctx.assign(ref, C.PDFRawStream.of(fresh, made.bytes)); report.replaced++; report.before += raw.length; report.after += made.bytes.length;
  }
  return report;
}

// Streams that were stored plain (no filter) are compressed; the ones the PDF format itself needs readable stay as they are.
export async function compressStreams(doc, { isCancelled = () => false } = {}) {
  const ctx = doc.context; let count = 0, saved = 0;
  for (const [ref, object] of ctx.enumerateIndirectObjects()) {
    if (isCancelled()) throw new Cancelled();
    if (!(object instanceof C.PDFRawStream) || object.dict.has(N('Filter')) || object.dict.has(N('DecodeParms'))) continue;
    const type = object.dict.get(N('Type')); if (type === N('XRef') || type === N('ObjStm') || type === N('Metadata') || type === N('EmbeddedFile')) continue;
    const bytes = object.getContents(); if (bytes.length < 600) continue;
    const packed = await transform(bytes, 'deflate'); if (packed.length >= bytes.length * 0.95) continue;
    const fresh = ctx.obj({}); for (const [key, value] of object.dict.entries()) fresh.set(key, value);
    fresh.set(N('Filter'), N('FlateDecode')); fresh.set(N('Length'), C.PDFNumber.of(packed.length));
    ctx.assign(ref, C.PDFRawStream.of(fresh, packed)); count++; saved += bytes.length - packed.length;
  }
  return { count, saved };
}

function strip(doc, options) {
  let thumbnails = 0;
  if (options.thumbnails) for (const page of doc.getPages()) if (page.node.has(N('Thumb'))) { page.node.delete(N('Thumb')); thumbnails++; }
  if (options.metadata) {
    doc.catalog.delete(N('Metadata'));
    for (const page of doc.getPages()) { page.node.delete(N('Metadata')); page.node.delete(N('PieceInfo')); }
    doc.catalog.delete(N('PieceInfo')); delete doc.context.trailerInfo.Info;
  }
  return thumbnails;
}

// -> { bytes, report }; the window hands the bytes to the program, which writes them beside the original when they are smaller
export async function compressPdf(source, options, codec, { onProgress = () => {}, isCancelled = () => false } = {}) {
  let doc;
  try { doc = await C.PDFDocument.load(source, { updateMetadata: false }); }
  catch (error) {
    if ((C.EncryptedPDFError && error instanceof C.EncryptedPDFError) || /encrypted/i.test(String(error?.message))) throw new Error('This PDF is protected, so it cannot be compressed. Unlock PDF takes the protection away.');
    throw new Error('This PDF cannot be read (' + String(error?.message || 'it may be damaged').slice(0, 100) + '). Repair PDF may be able to read it.');
  }
  const images = await compressImages(doc, options, codec, { onProgress, isCancelled }), streams = options.streams === false ? { count: 0, saved: 0 } : await compressStreams(doc, { isCancelled });
  const thumbnails = strip(doc, options), dropped = sweep(doc);
  if (isCancelled()) throw new Cancelled();
  const bytes = await doc.save({ useObjectStreams: true });
  return { bytes, report: { ...images, streams: streams.count, thumbnails, dropped } };
}

// The picture codec of the window: createImageBitmap and OffscreenCanvas (a JPEG is read as it is, without a change of color space).
export function browserCodec() {
  return {
    async reencode(source, { scale, quality }) {
      const bitmap = source.jpeg ? await createImageBitmap(new Blob([source.jpeg], { type: 'image/jpeg' }), { colorSpaceConversion: 'none', imageOrientation: 'none' }) : await createImageBitmap(new ImageData(source.rgba, source.width, source.height));
      try {
        const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale)), canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high'; context.fillStyle = '#fff'; context.fillRect(0, 0, width, height); context.drawImage(bitmap, 0, 0, width, height);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: Math.max(0.05, Math.min(1, quality / 100)) });
        return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
      } finally { bitmap.close?.(); }
    },
  };
}
