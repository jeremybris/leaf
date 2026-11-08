'use strict';
// Makes every icon file of the app from ONE picture: scripts/icon/leaf-icon.png (a square 8-bit RGBA PNG whose round icon fills it, transparent outside the circle).
//   node scripts/make-icons.cjs
// writes   scripts/icon/leaf.ico              the Windows icon (the program file, installer, shortcuts, taskbar): 16 to 256 px
//          src/renderer/public/app-icon.png    the mark at the top of the sidebar and the browser tab icon (128 px)
//          src/main/assets/tray-icon.png       the system tray icon (64 px; Windows scales it to the size the tray needs)
// To change the icon: replace scripts/icon/leaf-icon.png and run this again. It needs nothing but Node.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');

const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const OUTPUTS = { sidebar: 128, tray: 64 };

// ---- PNG
const crcTable = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
function encodePng({ width, height, data }) {
  const stride = width * 4 + 1, rows = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) { rows[y * stride] = 0; data.copy(rows, y * stride + 1, y * width * 4, (y + 1) * width * 4); }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// 8-bit, not interlaced: RGBA, RGB, grey, grey+alpha or palette (with transparency); returns straight (not premultiplied) RGBA
function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47 || buffer.readUInt32BE(4) !== 0x0d0a1a0a) throw new Error('not a PNG file');
  let at = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0, palette = null, transparency = null; const parts = [];
  while (at < buffer.length) {
    const length = buffer.readUInt32BE(at), kind = buffer.toString('latin1', at + 4, at + 8), data = buffer.subarray(at + 8, at + 8 + length);
    if (kind === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === 'PLTE') palette = data; else if (kind === 'tRNS') transparency = data; else if (kind === 'IDAT') parts.push(data);
    at += 12 + length;
  }
  if (depth !== 8 || interlace !== 0 || ![0, 2, 3, 4, 6].includes(type)) throw new Error('only 8-bit PNGs that are not interlaced are read (colour type ' + type + ', depth ' + depth + ', interlace ' + interlace + ')');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], stride = width * channels, raw = zlib.inflateSync(Buffer.concat(parts));
  if (raw.length !== (stride + 1) * height) throw new Error('the picture data has the wrong length');
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), out = pixels.subarray(y * stride, (y + 1) * stride), up = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? out[x - channels] : 0, above = up ? up[x] : 0, corner = up && x >= channels ? up[x - channels] : 0; let value = line[x];
      if (filter === 1) value += left; else if (filter === 2) value += above; else if (filter === 3) value += (left + above) >> 1;
      else if (filter === 4) { const p = left + above - corner, pa = Math.abs(p - left), pb = Math.abs(p - above), pc = Math.abs(p - corner); value += pa <= pb && pa <= pc ? left : pb <= pc ? above : corner; }
      else if (filter !== 0) throw new Error('unknown PNG filter ' + filter);
      out[x] = value & 255;
    }
  }
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4, p = i * channels;
    if (type === 6) { data[o] = pixels[p]; data[o + 1] = pixels[p + 1]; data[o + 2] = pixels[p + 2]; data[o + 3] = pixels[p + 3]; }
    else if (type === 2) { data[o] = pixels[p]; data[o + 1] = pixels[p + 1]; data[o + 2] = pixels[p + 2]; data[o + 3] = 255; }
    else if (type === 0) { data[o] = data[o + 1] = data[o + 2] = pixels[p]; data[o + 3] = 255; }
    else if (type === 4) { data[o] = data[o + 1] = data[o + 2] = pixels[p]; data[o + 3] = pixels[p + 1]; }
    else { const index = pixels[p]; data[o] = palette[index * 3]; data[o + 1] = palette[index * 3 + 1]; data[o + 2] = palette[index * 3 + 2]; data[o + 3] = transparency && index < transparency.length ? transparency[index] : 255; }
  }
  return { width, height, data };
}

// ---- resizing: Lanczos, worked out on premultiplied colours so a transparent edge never leaks a dark or light fringe
const lanczos = x => { if (x === 0) return 1; if (Math.abs(x) >= 3) return 0; const px = Math.PI * x; return 3 * Math.sin(px) * Math.sin(px / 3) / (px * px); };
function axisWeights(from, to) {
  const scale = from / to, spread = Math.max(1, scale), list = [];
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * scale, first = Math.floor(centre - 3 * spread), last = Math.ceil(centre + 3 * spread), taps = []; let sum = 0;
    for (let j = first; j <= last; j++) { const weight = lanczos((j + 0.5 - centre) / spread); if (weight === 0) continue; taps.push([Math.min(from - 1, Math.max(0, j)), weight]); sum += weight; }
    list.push(taps.map(([index, weight]) => [index, weight / sum]));
  }
  return list;
}
function resize(image, size) {
  const { width, height, data } = image; if (width === size && height === size) return { width, height, data: Buffer.from(data) };
  const premultiplied = new Float32Array(width * height * 4);
  for (let i = 0; i < width * height; i++) { const a = data[i * 4 + 3]; premultiplied[i * 4] = data[i * 4] * a / 255; premultiplied[i * 4 + 1] = data[i * 4 + 1] * a / 255; premultiplied[i * 4 + 2] = data[i * 4 + 2] * a / 255; premultiplied[i * 4 + 3] = a; }
  const across = axisWeights(width, size), down = axisWeights(height, size), middle = new Float32Array(size * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < size; x++) { for (let c = 0; c < 4; c++) { let total = 0; for (const [index, weight] of across[x]) total += premultiplied[(y * width + index) * 4 + c] * weight; middle[(y * size + x) * 4 + c] = total; } }
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sums = [0, 0, 0, 0]; for (const [index, weight] of down[y]) for (let c = 0; c < 4; c++) sums[c] += middle[(index * size + x) * 4 + c] * weight;
    const alpha = Math.min(255, Math.max(0, sums[3])), o = (y * size + x) * 4;
    for (let c = 0; c < 3; c++) out[o + c] = alpha > 0 ? Math.round(Math.min(255, Math.max(0, Math.min(alpha, sums[c])) * 255 / alpha)) : 0;
    out[o + 3] = Math.round(alpha);
  }
  return { width: size, height: size, data: out };
}

// ---- ICO: pictures under 256 px as the classic 32-bit bitmap entries (what every Windows tool reads), 256 px as a PNG
function dibEntry({ width: size, data }) {
  const maskStride = ((size + 31) >> 5) << 2, header = Buffer.alloc(40), colour = Buffer.alloc(size * size * 4), mask = Buffer.alloc(maskStride * size);
  header.writeUInt32LE(40, 0); header.writeInt32LE(size, 4); header.writeInt32LE(size * 2, 8); header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14); header.writeUInt32LE(colour.length + mask.length, 20);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4, to = ((size - 1 - y) * size + x) * 4; colour[to] = data[from + 2]; colour[to + 1] = data[from + 1]; colour[to + 2] = data[from]; colour[to + 3] = data[from + 3];
    if (data[from + 3] === 0) mask[(size - 1 - y) * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return Buffer.concat([header, colour, mask]);
}
function makeIco(master, sizes = ICO_SIZES) {
  const entries = sizes.map(size => { const image = resize(master, size); return { size, bytes: size >= 256 ? encodePng(image) : dibEntry(image) }; });
  const head = Buffer.alloc(6 + 16 * entries.length); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  let offset = head.length; entries.forEach((entry, i) => {
    const at = 6 + i * 16; head[at] = entry.size >= 256 ? 0 : entry.size; head[at + 1] = entry.size >= 256 ? 0 : entry.size; head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6); head.writeUInt32LE(entry.bytes.length, at + 8); head.writeUInt32LE(offset, at + 12); offset += entry.bytes.length;
  });
  return Buffer.concat([head, ...entries.map(entry => entry.bytes)]);
}

function build(root) {
  const masterFile = path.join(root, 'scripts', 'icon', 'leaf-icon.png'), master = decodePng(fs.readFileSync(masterFile));
  if (master.width !== master.height) throw new Error('the icon picture must be square');
  const write = (relative, bytes) => { const file = path.join(root, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); console.log('wrote ' + relative + ' (' + bytes.length + ' bytes)'); };
  write('scripts/icon/leaf.ico', makeIco(master));
  write('src/renderer/public/app-icon.png', encodePng(resize(master, OUTPUTS.sidebar)));
  write('src/main/assets/tray-icon.png', encodePng(resize(master, OUTPUTS.tray)));
}

module.exports = { ICO_SIZES, OUTPUTS, encodePng, decodePng, resize, makeIco };
if (require.main === module) build(path.resolve(__dirname, '..'));
