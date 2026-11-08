'use strict';
// ZIP reading (in memory) and writing (in memory or straight to a file) for the converters. EPUB, KEPUB, DOCX and CBZ are all ZIP files. The writer puts the entries in the order they are added, stores an entry
// when asked to (an EPUB's `mimetype` must be first and stored) and otherwise deflates it. File names are written as UTF-8. ZIP64 is not written (a 4 GiB archive is refused) and not read here: a big CBZ is read from
// disk by the library's own zip reader (src/main/zip/zip-reader.cjs).
const fs = require('node:fs');
const zlib = require('node:zlib');

let crcTable = null;
function crc32(buffer, start = 0) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buffer, start) >>> 0;
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = (start ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buffer.length; i++) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

class ZipError extends Error { constructor(message) { super(message); this.name = 'ZipError'; } }

// ---- reading
// A ZIP file says how big each file will be once unpacked, but the number is only text in the file: a small archive can unpack to many gigabytes (a "zip bomb"), and the memory of unpacked data is not limited by the worker's heap
// cap. So every file is unpacked with a hard output limit: its declared size when that is believable (deflate cannot shrink data more than about 1000 times), else MAX_ENTRY_BYTES; and one readZip() instance never hands out
// more than MAX_TOTAL_BYTES in all (a file read again is not counted again). The limits can be lowered through the second argument (the tests do).
const MAX_ENTRY_BYTES = 512 * 1024 * 1024, MAX_TOTAL_BYTES = 1536 * 1024 * 1024;
function readZip(buffer, { maxEntryBytes = MAX_ENTRY_BYTES, maxTotalBytes = MAX_TOTAL_BYTES } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new ZipError('This is not a ZIP file.');
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('This is not a ZIP file (no end of archive).');
  let count = buffer.readUInt16LE(eocd + 10), size = buffer.readUInt32LE(eocd + 12), offset = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) throw new ZipError('This ZIP file is too big to be read here (ZIP64).');
  const entries = new Map();
  let at = offset;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== 0x02014b50) throw new ZipError('The ZIP file is damaged (its list of files).');
    const flags = buffer.readUInt16LE(at + 8), method = buffer.readUInt16LE(at + 10), crc = buffer.readUInt32LE(at + 16), csize = buffer.readUInt32LE(at + 20), usize = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28), extraLength = buffer.readUInt16LE(at + 30), commentLength = buffer.readUInt16LE(at + 32), local = buffer.readUInt32LE(at + 42);
    let name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    if (!(flags & 0x800) && name.includes('�')) name = buffer.toString('latin1', at + 46, at + 46 + nameLength);
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) throw new ZipError('This ZIP file is too big to be read here (ZIP64).');
    if (!entries.has(name)) entries.set(name, { name, flags, method, crc, csize, usize, local });
    at += 46 + nameLength + extraLength + commentLength;
  }
  // What has been handed out so far: file name -> bytes counted against the total.
  const counted = new Map();
  let handedOut = 0;
  const TOO_BIG = 'A file inside is far too big to be converted.';
  const read = name => {
    const entry = entries.get(name);
    if (!entry) throw new ZipError('The file "' + name + '" is not in the ZIP file.');
    if (entry.flags & 1) throw new ZipError('The ZIP file is password protected.');
    const header = entry.local;
    if (header + 30 > buffer.length || buffer.readUInt32LE(header) !== 0x04034b50) throw new ZipError('The ZIP file is damaged (the file "' + name + '").');
    const start = header + 30 + buffer.readUInt16LE(header + 26) + buffer.readUInt16LE(header + 28), raw = buffer.subarray(start, start + entry.csize);
    if (raw.length < entry.csize) throw new ZipError('The ZIP file is damaged (the file "' + name + '" is cut short).');
    const before = counted.get(entry.name) || 0, room = Math.max(0, maxTotalBytes - handedOut + before);
    let data;
    if (entry.method === 0) {
      if (raw.length > Math.min(maxEntryBytes, room)) throw new ZipError(TOO_BIG);
      data = Buffer.from(raw);
    } else if (entry.method === 8) {
      // The declared size is believed when deflate could really have produced it (at most about 1000 times the packed size) and when it is within the per-file cap; an empty file is packed to 2 bytes.
      const believable = entry.usize <= maxEntryBytes && entry.usize <= entry.csize * 1100 + 1024 && !(entry.usize === 0 && entry.csize > 2);
      const limit = Math.max(1, Math.min(believable ? entry.usize : maxEntryBytes, room));
      try { data = zlib.inflateRawSync(raw, { maxOutputLength: limit }); } catch (error) {
        if (error && error.code === 'ERR_BUFFER_TOO_LARGE') throw new ZipError(believable && limit === entry.usize ? 'A file inside is far larger than it says it is.' : TOO_BIG);
        throw new ZipError('The ZIP file is damaged (the file "' + name + '" cannot be unpacked).');
      }
    } else throw new ZipError('The ZIP file uses a way of packing that is not supported (' + entry.method + ').');
    if (data.length > before) { handedOut += data.length - before; counted.set(entry.name, data.length); }
    return data;
  };
  const names = [...entries.keys()];
  // Names are matched as written first, then without the case.
  const lower = new Map(names.map(name => [name.toLowerCase(), name]));
  const find = name => (entries.has(name) ? name : lower.get(String(name).toLowerCase()) || null);
  return { names, has: name => find(name) !== null, find, read: name => read(find(name) ?? name), size: name => (entries.get(find(name)) || {}).usize ?? 0, entries };
}

// ---- writing
function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return { time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1), date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate() };
}
function makeEntry(name, data, { store = false, date = new Date() } = {}) {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'), nameBytes = Buffer.from(String(name), 'utf8');
  if (nameBytes.length > 0xffff) throw new ZipError('A file name is too long for a ZIP file.');
  let method = 0, packed = body;
  if (!store && body.length > 0) { const deflated = zlib.deflateRawSync(body, { level: 6 }); if (deflated.length < body.length) { method = 8; packed = deflated; } }
  if (body.length >= 0xffffffff) throw new ZipError('A file is too big for a ZIP file (4 GiB).');
  const when = dosDateTime(date), crc = crc32(body);
  const local = Buffer.alloc(30 + nameBytes.length);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6); local.writeUInt16LE(method, 8); local.writeUInt16LE(when.time, 10); local.writeUInt16LE(when.date, 12);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(body.length, 22); local.writeUInt16LE(nameBytes.length, 26); local.writeUInt16LE(0, 28); nameBytes.copy(local, 30);
  return { local, packed, nameBytes, method, crc, csize: packed.length, usize: body.length, time: when.time, date: when.date };
}
function centralRecord(entry, offset) {
  const record = Buffer.alloc(46 + entry.nameBytes.length);
  record.writeUInt32LE(0x02014b50, 0); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6); record.writeUInt16LE(0x800, 8); record.writeUInt16LE(entry.method, 10); record.writeUInt16LE(entry.time, 12); record.writeUInt16LE(entry.date, 14);
  record.writeUInt32LE(entry.crc, 16); record.writeUInt32LE(entry.csize, 20); record.writeUInt32LE(entry.usize, 24); record.writeUInt16LE(entry.nameBytes.length, 28);
  record.writeUInt32LE(offset, 42); entry.nameBytes.copy(record, 46);
  return record;
}
function endRecord(count, size, offset) {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return end;
}

// Builds a whole ZIP in memory. entries: [{ name, data: Buffer|string, store?: boolean }].
function buildZip(entries) {
  if (entries.length > 0xfffe) throw new ZipError('Too many files for a ZIP file.');
  const parts = [], central = [];
  let offset = 0;
  for (const item of entries) {
    const entry = makeEntry(item.name, item.data, { store: item.store });
    central.push(centralRecord(entry, offset)); parts.push(entry.local, entry.packed); offset += entry.local.length + entry.packed.length;
    if (offset >= 0xffffffff) throw new ZipError('The ZIP file would be too big (4 GiB).');
  }
  const directory = Buffer.concat(central);
  return Buffer.concat([...parts, directory, endRecord(entries.length, directory.length, offset)]);
}

// Writes a ZIP straight to a file, an entry at a time (a comic of hundreds of pictures is not held in memory). The file is created new (never overwritten).
class ZipFileWriter {
  constructor(handle, file) { this.handle = handle; this.file = file; this.central = []; this.offset = 0; this.closed = false; }
  static async create(file) { const handle = await fs.promises.open(file, 'wx'); return new ZipFileWriter(handle, file); }
  async add(name, data, options = {}) {
    if (this.central.length >= 0xfffe) throw new ZipError('Too many files for a ZIP file.');
    const entry = makeEntry(name, data, options);
    this.central.push(centralRecord(entry, this.offset));
    await this.handle.write(entry.local); await this.handle.write(entry.packed);
    this.offset += entry.local.length + entry.packed.length;
    if (this.offset >= 0xffffffff) throw new ZipError('The ZIP file would be too big (4 GiB).');
  }
  async close() {
    if (this.closed) return; this.closed = true;
    const directory = Buffer.concat(this.central);
    try { await this.handle.write(directory); await this.handle.write(endRecord(this.central.length, directory.length, this.offset)); } finally { await this.handle.close(); }
  }
  // Closes and removes the half-written file (a failed or cancelled conversion leaves nothing behind).
  async abort() { this.closed = true; try { await this.handle.close(); } catch {} try { await fs.promises.rm(this.file, { force: true }); } catch {} }
}

module.exports = { readZip, buildZip, ZipFileWriter, ZipError, crc32 };
