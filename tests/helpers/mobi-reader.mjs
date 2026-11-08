// A reader of MOBI 6 files that follows the steps of foliate-js (the reader Leaf uses: node_modules/foliate-js/mobi.js) without a DOM: the Palm database, record 0 (PalmDOC and MOBI headers, EXTH), text records (trailing entries removed, PalmDOC
// decompressed), pictures. Used by the tests to check what the MOBI writer writes.
export function decompressPalmDoc(array) {
  const output = [];
  for (let i = 0; i < array.length; i++) {
    const byte = array[i];
    if (byte === 0) output.push(0);
    else if (byte <= 8) for (const x of array.subarray(i + 1, (i += byte) + 1)) output.push(x);
    else if (byte <= 0x7f) output.push(byte);
    else if (byte <= 0xbf) { const bytes = (byte << 8) | array[i++ + 1], distance = (bytes & 0x3fff) >>> 3, length = (bytes & 7) + 3; for (let j = 0; j < length; j++) output.push(output[output.length - distance]); }
    else output.push(32, byte ^ 0x80);
  }
  return Uint8Array.from(output);
}
const countBitsSet = x => { let count = 0; for (; x > 0; x >>= 1) if (x & 1) count++; return count; };
const getVarLenFromEnd = array => { let value = 0; for (const byte of array.subarray(-4)) { if (byte & 0x80) value = 0; value = (value << 7) | (byte & 0x7f); } return value; };

export function readMobi(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const u32 = at => view.getUint32(at), u16 = at => view.getUint16(at), str = (at, n) => buffer.toString('latin1', at, at + n);
  const count = u16(76), offsets = Array.from({ length: count }, (_, i) => u32(78 + i * 8));
  const record = i => buffer.subarray(offsets[i], i + 1 < count ? offsets[i + 1] : buffer.length);
  const pdb = { name: str(0, 32).replace(/\0.*$/, ''), type: str(60, 4), creator: str(64, 4), count };
  const r0 = record(0), v0 = new DataView(r0.buffer, r0.byteOffset, r0.byteLength), g32 = at => v0.getUint32(at), g16 = at => v0.getUint16(at);
  const palmdoc = { compression: g16(0), textLength: g32(4), numTextRecords: g16(8), recordSize: g16(10), encryption: g16(12) };
  const mobi = { magic: r0.toString('latin1', 16, 20), length: g32(20), type: g32(24), encoding: g32(28), uid: g32(32), version: g32(36), titleOffset: g32(84), titleLength: g32(88), resourceStart: g32(108), exthFlag: g32(128), trailingFlags: g32(240), indx: g32(244), firstNonBook: g32(80), localeLanguage: r0[95], localeRegion: r0[94] };
  if (mobi.magic !== 'MOBI') throw new Error('Missing MOBI header');
  const title = r0.toString('utf8', mobi.titleOffset, mobi.titleOffset + mobi.titleLength);
  let exth = null;
  if (mobi.exthFlag & 0x40) {
    const at = mobi.length + 16; if (r0.toString('latin1', at, at + 4) !== 'EXTH') throw new Error('Invalid EXTH header');
    const n = g32(at + 8); let offset = at + 12; exth = [];
    for (let i = 0; i < n; i++) { const type = g32(offset), length = g32(offset + 4); exth.push({ type, data: r0.subarray(offset + 8, offset + length) }); offset += length; }
  }
  const multibyte = mobi.trailingFlags & 1, trailing = countBitsSet(mobi.trailingFlags >>> 1);
  const texts = [];
  for (let i = 0; i < palmdoc.numTextRecords; i++) {
    let raw = new Uint8Array(record(i + 1));
    for (let k = 0; k < trailing; k++) { const length = getVarLenFromEnd(raw); raw = raw.subarray(0, raw.length - length); }
    if (multibyte) { const length = (raw[raw.length - 1] & 3) + 1; raw = raw.subarray(0, raw.length - length); }
    texts.push(palmdoc.compression === 2 ? decompressPalmDoc(raw) : palmdoc.compression === 1 ? raw : (() => { throw new Error('Unknown compression type'); })());
  }
  const bytes = Buffer.concat(texts.map(t => Buffer.from(t)));
  const exthText = type => { const found = exth && exth.filter(item => item.type === type); return found ? found.map(item => item.data.toString('utf8')) : []; };
  const exthNumber = type => { const found = exth && exth.find(item => item.type === type); return found ? found.data.readUInt32BE(0) : null; };
  const images = []; if (mobi.resourceStart < 0xffffffff) for (let i = mobi.resourceStart; i < count; i++) { const r = record(i), magic = r.toString('latin1', 0, 4); if (magic === 'FLIS' || magic === 'FCIS' || (r.length === 4 && r[0] === 0xe9)) break; images.push(r); }
  return { pdb, palmdoc, mobi, title, exth, exthText, exthNumber, bytes, text: bytes.toString('utf8'), images, recordCount: count };
}
