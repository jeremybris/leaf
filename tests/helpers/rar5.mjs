// A tiny RAR5 archive WRITER for the tests (files stored, not compressed): enough for the real UnRAR engine to list and extract, so the tests can use archives made to order (damaged data, odd names, duplicate names, many pages,
// entries that refer to other files, entries of unknown size).
// Format: https://www.rarlab.com/technote.htm  (RAR 5.0 archive format)
import zlib from 'node:zlib';

const crcTable = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
export const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const u32 = value => { const out = Buffer.alloc(4); out.writeUInt32LE(value >>> 0); return out; };
export const vint = number => { const out = []; let n = number; do { let byte = n % 128; n = Math.floor(n / 128); if (n > 0) byte |= 0x80; out.push(byte); } while (n > 0); return Buffer.from(out); };

// one block: CRC32 | size | type | flags | body   (the CRC covers everything after itself)
function block(type, flags, body) {
  const rest = Buffer.concat([vint(type), vint(flags), body]), size = vint(rest.length);
  return Buffer.concat([u32(crc32(Buffer.concat([size, rest]))), size, rest]);
}

// files: [{ name, data?: Buffer, directory?: boolean, redirect?: { type, target }, unknownSize?: boolean }]; options: { solid }.
//   redirect: a "file system redirection" record: type 1 Unix symlink, 2 Windows symlink, 3 junction, 4 hard link, 5 file copy (the entry has no data; the engine is told to read the file the record names)
//   unknownSize: the entry says its unpacked size is not known (the real size is the stored data's)
// Returns { buffer, dataOffsets: [offset of each file's data in the archive] }
export function buildRar5(files, { solid = false } = {}) {
  const parts = [Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00])], dataOffsets = [];
  let length = parts[0].length;
  const push = piece => { parts.push(piece); length += piece.length; };
  push(block(1, 0, vint(solid ? 0x04 : 0)));   // the main header: archive flags (0x04 = solid)
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8'), directory = !!file.directory, data = directory ? Buffer.alloc(0) : (file.data || Buffer.alloc(0));
    let extra = Buffer.alloc(0);
    if (file.redirect) { const target = Buffer.from(file.redirect.target, 'utf8'), record = Buffer.concat([vint(5), vint(file.redirect.type), vint(0), vint(target.length), target]); extra = Buffer.concat([vint(record.length), record]); }
    const fileFlags = (directory ? 0x01 : 0) | (directory ? 0 : 0x04) | (file.unknownSize ? 0x08 : 0);   // 0x01 directory, 0x04 a CRC32 of the data follows, 0x08 the unpacked size is unknown
    const body = Buffer.concat([
      ...(extra.length ? [vint(extra.length)] : []),   // the size of the extra area (flag 0x01 of the block)
      ...(directory ? [] : [vint(data.length)]),   // the size of the data area (flag 0x02 of the block)
      vint(fileFlags), vint(file.unknownSize ? 0 : data.length), vint(directory ? 0x10 : 0x20),   // file flags, unpacked size, attributes
      ...(directory ? [] : [u32(crc32(data))]),
      vint((solid ? 0x40 : 0) | 0),   // compression: version 0, method 0 = stored
      vint(1), vint(name.length), name,   // host OS (Unix), name
      extra,
    ]);
    const header = block(2, (extra.length ? 0x01 : 0) | (directory ? 0 : 0x02), body);
    push(header); dataOffsets.push(directory ? -1 : length); if (!directory) push(data);
  }
  push(block(5, 0, vint(0)));   // the end of the archive
  return { buffer: Buffer.concat(parts), dataOffsets };
}

export const deflateStore = data => zlib.deflateRawSync(data);
