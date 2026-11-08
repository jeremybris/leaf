// Builds ZIP archives byte by byte for the tests of src/main/zip: every variant a reader has to meet (stored, deflated, ZIP64, data descriptors, comments, something in front, odd names, encryption flags, split archives, damage).
// Nothing here is the code under test: the layout is the one of the ZIP specification (APPNOTE.TXT).
import zlib from 'node:zlib';

const u16 = value => { const b = Buffer.alloc(2); b.writeUInt16LE(value & 0xffff); return b; };
const u32 = value => { const b = Buffer.alloc(4); b.writeUInt32LE(value >>> 0); return b; };
const u64 = value => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(value)); return b; };
export const crc32 = buffer => zlib.crc32(buffer) >>> 0;

// entry: { name, data (Buffer), method (0 stored | 8 deflate | other number: the data is written as is), flags, rawName (Buffer, instead of name), utf8 (set flag bit 11), dataDescriptor, zip64 (numbers in the ZIP64 extra field),
//          extra (Buffer, appended to both headers), localExtra, comment, madeBy (host << 8 | version), attributes, crc (override), diskStart, directory }
export function buildZip(entries, { comment = '', prefix = null, zip64End = false, entryCount = null, directoryDisk = 0, disk = 0, omitCentral = false, zeroCrc = false } = {}) {
  const parts = [], central = []; let offset = prefix ? prefix.length : 0; if (prefix) parts.push(prefix);
  for (const entry of entries) {
    const data = entry.data || Buffer.alloc(0), method = entry.method ?? 8;
    const body = entry.rawBody ? entry.rawBody : method === 8 ? zlib.deflateRawSync(data) : data;
    const rawName = entry.rawName || Buffer.from(entry.name + (entry.directory && !String(entry.name).endsWith('/') ? '/' : ''), 'utf8');
    const flags = (entry.flags ?? 0) | (entry.utf8 ? 0x800 : 0) | (entry.dataDescriptor ? 0x8 : 0);
    const crc = entry.crc ?? (zeroCrc ? 0 : crc32(data)), compressed = body.length, size = data.length;
    const zip64Extra = entry.zip64 ? Buffer.concat([u16(1), u16(24), u64(size), u64(compressed), u64(offset)]) : Buffer.alloc(0);
    const localExtra = Buffer.concat([entry.localExtra || Buffer.alloc(0), entry.zip64 ? Buffer.concat([u16(1), u16(16), u64(size), u64(compressed)]) : Buffer.alloc(0)]);
    const local = Buffer.concat([u32(0x04034b50), u16(entry.zip64 ? 45 : 20), u16(flags), u16(method), u16(0x6000), u16(0x5821), u32(entry.dataDescriptor ? 0 : crc), u32(entry.dataDescriptor ? 0 : entry.zip64 ? 0xffffffff : compressed), u32(entry.dataDescriptor ? 0 : entry.zip64 ? 0xffffffff : size), u16(rawName.length), u16(localExtra.length), rawName, localExtra]);
    const descriptor = entry.dataDescriptor ? Buffer.concat([u32(0x08074b50), u32(crc), entry.zip64 ? u64(compressed) : u32(compressed), entry.zip64 ? u64(size) : u32(size)]) : Buffer.alloc(0);
    const centralExtra = Buffer.concat([entry.extra || Buffer.alloc(0), zip64Extra]);
    const comment_ = Buffer.from(entry.comment || '', 'utf8');
    central.push(Buffer.concat([u32(0x02014b50), u16(entry.madeBy ?? 0x031e), u16(entry.zip64 ? 45 : 20), u16(flags), u16(method), u16(0x6000), u16(0x5821), u32(crc), u32(entry.zip64 ? 0xffffffff : compressed), u32(entry.zip64 ? 0xffffffff : size), u16(rawName.length), u16(centralExtra.length), u16(comment_.length), u16(entry.diskStart ?? 0), u16(0), u32(entry.attributes ?? 0), u32(entry.zip64 ? 0xffffffff : offset), rawName, centralExtra, comment_]));
    parts.push(local, body, descriptor); offset += local.length + body.length + descriptor.length;
  }
  const directory = omitCentral ? Buffer.alloc(0) : Buffer.concat(central), directoryAt = offset;
  parts.push(directory); offset += directory.length;
  const total = entryCount ?? entries.length, saturate = zip64End && zip64End !== 'real';   // zip64End: true = the end record says 0xFFFF / 0xFFFFFFFF and the ZIP64 record has the numbers; 'real' = the ZIP64 record is there and the end record has the real numbers as well
  if (zip64End) {
    const record = Buffer.concat([u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(entries.length), u64(entries.length), u64(directory.length), u64(directoryAt)]);
    const locator = Buffer.concat([u32(0x07064b50), u32(0), u64(offset), u32(1)]); parts.push(record, locator); offset += record.length + locator.length;
  }
  const commentBytes = Buffer.from(comment, 'latin1');
  parts.push(Buffer.concat([u32(0x06054b50), u16(disk), u16(directoryDisk), u16(saturate ? 0xffff : total), u16(saturate ? 0xffff : total), u32(saturate ? 0xffffffff : directory.length), u32(saturate ? 0xffffffff : directoryAt), u16(commentBytes.length), commentBytes]));
  return Buffer.concat(parts);
}

// An archive with something in front of it, the way a self-extracting program is: the places in the archive are relative to where the archive itself begins (build with the option prefix: instead for places that count from the start of the file).
export const buildZipWithPrefix = (entries, prefix, options = {}) => Buffer.concat([prefix, buildZip(entries, options)]);

export const jpegLike = (seed, length = 2000) => { const b = Buffer.alloc(length); for (let i = 0; i < length; i++) b[i] = (seed * 31 + i * 7 + (i >> 3)) & 0xff; b[0] = 0xff; b[1] = 0xd8; b[length - 2] = 0xff; b[length - 1] = 0xd9; return b; };

// A pretend file of any size for the reader (which uses fs.promises.stat/open and handle.read/close): the parts that matter are given as { at, bytes }, everything else reads as zeros.
export function virtualFs(size, parts, { mtimeMs = 1 } = {}) {
  const handle = {
    async read(buffer, offset, length, position) {
      const end = Math.min(size, position + length), count = Math.max(0, end - position); buffer.fill(0, offset, offset + count);
      for (const part of parts) { const from = Math.max(position, part.at), to = Math.min(end, part.at + part.bytes.length); if (from < to) part.bytes.copy(buffer, offset + (from - position), from - part.at, to - part.at); }
      return { bytesRead: count, buffer };
    },
    async close() {},
  };
  return { promises: { stat: async () => ({ size, mtimeMs }), open: async () => handle }, openSync() { throw new Error('virtual'); } };
}
