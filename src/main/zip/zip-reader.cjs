'use strict';
// Reads a ZIP archive (a .cbz comic) FROM DISK, a page at a time. The archive is never held in memory, so its size does not matter: the ZIP engine inside the page (libarchive) can address at most 2 GiB and the browser will not hand it a
// file over 2 GiB at all, which is why a 2.4 GB comic could not be opened that way.
//   list(file)           -> { entries: [{ position, name, size, compressed, method, encrypted, readable }] }   every file of the archive (the page decides which are pictures)
//   read(file, position) -> { name, bytes }                                                                  one file, read from where the archive says it is (and unpacked when it is compressed)
// Only what a comic needs: files that are stored or deflated, with 32-bit or ZIP64 sizes and offsets, names in UTF-8 or the old DOS code page, archives with a comment or with something in front of them. An archive that is encrypted or split over
// several files says so (code 'password' / 'unsupported'); pictures compressed some other way, or that this reader would refuse (a page over the limit, a stored page whose two sizes differ), are counted as unreadable (readable: false), and the page then reads such an archive the way it reads any other, where it can.
//
// The archive is not to be trusted (a comic from anywhere). Nothing is ever written to disk and no name from the archive is used as a path; every size and place it states is checked against the file before it is used, a page may
// not be bigger than one page's worth of bytes (stored or unpacked), an archive may not list more files than a comic can have (a directory is read whole, and every file in it costs memory), and the checksum the archive keeps
// for the page is checked before the page is handed on.
const fs = require('node:fs'), zlib = require('node:zlib'), { promisify } = require('node:util');
const inflateRaw = promisify(zlib.inflateRaw);

const MAX_PAGE_BYTES = 128 * 1024 * 1024, MAX_DIRECTORY_BYTES = 32 * 1024 * 1024, MAX_ENTRIES = 250000, LIST_CACHE = 3, MAX_COMMENT = 0xffff, MAX_END_CANDIDATES = 12;
const SIGNATURE = { local: 0x04034b50, central: 0x02014b50, end: 0x06054b50, end64: 0x06064b50, locator64: 0x07064b50 };
const LOCAL_HEADER_BYTES = 30, CENTRAL_HEADER_BYTES = 46, END_BYTES = 22, LOCATOR64_BYTES = 20, END64_BYTES = 56, GENERIC = 'This ZIP archive could not be read.';

class ZipReadError extends Error {
  constructor(message, code, detail) { super(message); this.name = 'ZipReadError'; this.code = code; if (detail) this.detail = detail; }
}
// codes: 'password' (encrypted), 'damaged', 'unsupported' (split over several files, or compressed in a way this reader does not do), 'too-large', 'missing' (the book file is gone), 'no-page' (that page is not in the archive), 'failed'.
// What is said is fixed text: the system's own messages can hold paths of this computer, so they are kept in .detail (for the log) and never sent on.
const damaged = detail => new ZipReadError('This ZIP archive is damaged or incomplete and could not be read.', 'damaged', detail);
function translate(error) {
  if (error instanceof ZipReadError) return error;
  const code = error && error.code || '', message = error && error.message || '';
  if (code === 'ENOENT' || code === 'ENOTDIR') return new ZipReadError('This book file is no longer available.', 'missing', message);
  if (code === 'ERR_BUFFER_TOO_LARGE' || /^Z_/.test(code)) return damaged(message);   // what the inflater says when the data is not what the archive claims
  return new ZipReadError(GENERIC, 'failed', message);
}

// The checksum of a page (the one every ZIP keeps for each file). Node has it built in; the table is for a Node that has not.
const crcTable = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
function crc32(buffer) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buffer) >>> 0;
  let c = 0xffffffff; for (let i = 0; i < buffer.length; i++) c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0;
}

// The DOS code page 437, upper half: names of old archives that say nothing about their encoding.
const CP437_HIGH = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
const strictUtf8 = new TextDecoder('utf-8', { fatal: true });
function decodeName(raw, flags, unicodeExtra) {
  // Info-ZIP's "Unicode path" field, trusted only when it is the name of this very entry (and looked at first: some writers put a plain-ASCII stand-in in the name itself)
  if (unicodeExtra && unicodeExtra.length > 5 && unicodeExtra[0] === 1 && unicodeExtra.readUInt32LE(1) === crc32(raw)) return unicodeExtra.subarray(5).toString('utf8');
  let ascii = true; for (const byte of raw) if (byte > 0x7f) { ascii = false; break; }
  if (ascii) return raw.toString('latin1');
  if (flags & 0x800) return raw.toString('utf8');
  try { return strictUtf8.decode(raw); } catch { /* not UTF-8: the old DOS code page */ }
  let out = ''; for (const byte of raw) out += byte < 0x80 ? String.fromCharCode(byte) : CP437_HIGH[byte - 0x80]; return out;
}

// Is this file a ZIP archive? By its first bytes (a file, an empty archive, the marker a split archive starts with); an archive with something in front of it (a self-extracting program, say) by its end: a plausible end record, whose
// directory fits in the file before it. A file that is gone is not a ZIP; one that cannot be opened now (in use, no permission) is not "not a ZIP" either: the error is passed on, and the caller says that it could not be read.
function isZipFile(file, fsImpl = fs) {
  let fd = null;
  try {
    fd = fsImpl.openSync(file, 'r');
    const head = Buffer.alloc(4), count = fsImpl.readSync(fd, head, 0, 4, 0), signature = count === 4 ? head.readUInt32LE(0) : 0;
    if (signature === SIGNATURE.local || signature === SIGNATURE.end || signature === 0x08074b50 || signature === 0x30304b50) return true;
    const size = fsImpl.fstatSync(fd).size; if (size < END_BYTES) return false;
    const span = Math.min(size, END_BYTES + MAX_COMMENT), tail = Buffer.alloc(span), got = fsImpl.readSync(fd, tail, 0, span, size - span), base = size - got; let candidates = 0;
    for (let at = got - END_BYTES; at >= 0; at--) {
      if (tail.readUInt32LE(at) !== SIGNATURE.end) continue;
      if (at + END_BYTES + tail.readUInt16LE(at + 20) > got) continue;
      if (++candidates > MAX_END_CANDIDATES) return false;
      const entries = tail.readUInt16LE(at + 10), directorySize = tail.readUInt32LE(at + 12), directoryOffset = tail.readUInt32LE(at + 16);
      if (entries === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) { if (at >= LOCATOR64_BYTES && tail.readUInt32LE(at - LOCATOR64_BYTES) === SIGNATURE.locator64) return true; continue; }
      if (tail.readUInt16LE(at + 4) === 0 && tail.readUInt16LE(at + 6) === 0 && directoryOffset + directorySize <= base + at) return true;
    }
    return false;
  } catch (error) { if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR')) return false; throw error; }
  finally { if (fd !== null) { try { fsImpl.closeSync(fd); } catch {} } }
}

const bigNumber = (buffer, at) => { const value = buffer.readBigUInt64LE(at); if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged('a number that cannot be right'); return Number(value); };

async function readExact(handle, position, length) {
  if (length === 0) return Buffer.alloc(0);
  const buffer = Buffer.allocUnsafe(length); let done = 0;
  while (done < length) { const { bytesRead } = await handle.read(buffer, done, length - done, position + done); if (!bytesRead) throw damaged('the file ends before the archive says it does'); done += bytesRead; }
  return buffer;
}

// The central directory: found from the end of the file (the "end of central directory" record, with its ZIP64 companion when the numbers did not fit), read in one piece.
async function readDirectory(handle, size) {
  if (size < END_BYTES) throw damaged('too small to be an archive');
  const span = Math.min(size, END_BYTES + MAX_COMMENT), tail = await readExact(handle, size - span, span), base = size - span;
  let failure = null, candidates = 0;
  for (let at = span - END_BYTES; at >= 0; at--) {
    if (tail.readUInt32LE(at) !== SIGNATURE.end) continue;
    const commentLength = tail.readUInt16LE(at + 20); if (at + END_BYTES + commentLength > span) continue;
    if (++candidates > MAX_END_CANDIDATES) break;   // a comment full of look-alikes is not made to cost a reading of the directory for each of them
    try { return await readDirectoryAt(handle, size, tail, base, at); } catch (error) { if (error instanceof ZipReadError && error.code !== 'damaged') throw error; failure = error; }   // a signature inside a comment is not a record: try the one before it
  }
  throw failure || damaged('no end of central directory');
}
const split = () => new ZipReadError('This ZIP archive is split over several files, which Leaf cannot read.', 'unsupported', 'split archive');
// The ZIP64 end record, when there is one just before the end record: where the locator says, or just before the locator when something was put in front of the archive. A writer may keep the real numbers in the 32-bit fields of the
// end record as well, so it is looked for every time; when the 32-bit numbers do not fit (they are 0xFFFF / 0xFFFFFFFF) a missing record is damage, otherwise a locator that leads nowhere is ignored.
async function readZip64(handle, size, endPosition, needed) {
  const locatorAt = endPosition - LOCATOR64_BYTES; if (locatorAt < 0) return null;
  const locator = await readExact(handle, locatorAt, LOCATOR64_BYTES); if (locator.readUInt32LE(0) !== SIGNATURE.locator64) return null;
  if (needed && (locator.readUInt32LE(4) !== 0 || locator.readUInt32LE(16) > 1)) throw split();
  let record = null, found = -1;
  for (const candidate of [bigNumber(locator, 8), locatorAt - END64_BYTES]) {
    if (candidate < 0 || candidate + END64_BYTES > size) continue;
    const bytes = await readExact(handle, candidate, END64_BYTES); if (bytes.readUInt32LE(0) === SIGNATURE.end64) { record = bytes; found = candidate; break; }
  }
  if (!record) { if (needed) throw damaged('the ZIP64 end of central directory is not where it is said to be'); return null; }
  if (record.readUInt32LE(16) !== 0 || record.readUInt32LE(20) !== 0) { if (needed) throw split(); return null; }
  return { entries: bigNumber(record, 32), directorySize: bigNumber(record, 40), directoryOffset: bigNumber(record, 48), recordPosition: found, zip64: true };
}
async function readDirectoryAt(handle, size, tail, base, at) {
  const disk = tail.readUInt16LE(at + 4), directoryDisk = tail.readUInt16LE(at + 6), entries = tail.readUInt16LE(at + 10), directorySize = tail.readUInt32LE(at + 12), directoryOffset = tail.readUInt32LE(at + 16);
  const saturated = entries === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff, attempts = [];
  const zip64 = await readZip64(handle, size, base + at, saturated); if (zip64) attempts.push(zip64);
  if (!saturated || (!zip64 && entries === 0xffff && directorySize !== 0xffffffff && directoryOffset !== 0xffffffff)) {   // (the second: an archive of 65535 files or more whose writer had no ZIP64: the count is read from the directory itself)
    if (disk !== 0 || directoryDisk !== 0) { if (!attempts.length) throw split(); } else attempts.push({ entries, directorySize, directoryOffset, recordPosition: base + at, zip64: false });
  }
  if (!attempts.length) throw damaged('a ZIP64 archive without its ZIP64 record');
  let failure = null;
  for (const attempt of attempts) { try { return await readDirectoryFrom(handle, attempt); } catch (error) { if (!(error instanceof ZipReadError) || error.code !== 'damaged') throw error; failure = failure || error; } }
  throw failure;
}
async function readDirectoryFrom(handle, { entries, directorySize, directoryOffset, recordPosition, zip64 }) {
  if (directorySize > MAX_DIRECTORY_BYTES) throw damaged('the central directory is too large');
  // Something in front of the archive (a self-extracting program, say) moves every place in it by the same amount: the directory must end where the end record begins.
  const shift = recordPosition - (directoryOffset + directorySize);
  if (shift < 0) throw damaged('the central directory lies where the archive says it does not');
  const directory = await readExact(handle, directoryOffset + shift, directorySize);
  if (directorySize >= 4 && directory.readUInt32LE(0) !== SIGNATURE.central) throw damaged('the central directory is not there');
  const found = parseEntries(directory, shift);
  // The end record counts the files: a directory that holds fewer has been damaged (a book that quietly loses its last pages is worse than one that says so). More is allowed (writers that count modulo 65536; 0xFFFF is the count of an archive that has that many or more).
  if (found.length < entries) throw damaged('the central directory holds fewer files than the end record counts');
  return { entries: found, zip64, expected: entries };
}

function parseEntries(directory, shift) {
  const found = []; let at = 0, position = 0;
  while (at + CENTRAL_HEADER_BYTES <= directory.length && directory.readUInt32LE(at) === SIGNATURE.central) {
    const madeBy = directory.readUInt16LE(at + 4), flags = directory.readUInt16LE(at + 8), method = directory.readUInt16LE(at + 10), crc = directory.readUInt32LE(at + 16), nameLength = directory.readUInt16LE(at + 28), extraLength = directory.readUInt16LE(at + 30), commentLength = directory.readUInt16LE(at + 32), attributes = directory.readUInt32LE(at + 38);
    let compressed = directory.readUInt32LE(at + 20), size = directory.readUInt32LE(at + 24), diskStart = directory.readUInt16LE(at + 34), offset = directory.readUInt32LE(at + 42);
    const nameAt = at + CENTRAL_HEADER_BYTES, extraAt = nameAt + nameLength, end = extraAt + extraLength + commentLength; if (end > directory.length) throw damaged('an entry runs past the central directory');
    const rawName = directory.subarray(nameAt, extraAt), extra = directory.subarray(extraAt, extraAt + extraLength); let unicodeName = null;
    for (let p = 0; p + 4 <= extra.length;) {
      const id = extra.readUInt16LE(p), length = extra.readUInt16LE(p + 2), data = extra.subarray(p + 4, Math.min(extra.length, p + 4 + length)); p += 4 + length;
      if (id === 0x0001) {   // ZIP64: the numbers that did not fit, in this order, only those that did not
        let q = 0; if (size === 0xffffffff && q + 8 <= data.length) { size = bigNumber(data, q); q += 8; } if (compressed === 0xffffffff && q + 8 <= data.length) { compressed = bigNumber(data, q); q += 8; }
        if (offset === 0xffffffff && q + 8 <= data.length) { offset = bigNumber(data, q); q += 8; } if (diskStart === 0xffff && q + 4 <= data.length) { diskStart = data.readUInt32LE(q); q += 4; }
      } else if (id === 0x7075) unicodeName = data;
    }
    const name = decodeName(rawName, flags, unicodeName), host = madeBy >> 8, mode = host === 3 ? (attributes >>> 16) & 0xf000 : 0;
    const isDirectory = name.endsWith('/') || name.endsWith('\\') || mode === 0x4000, special = mode !== 0 && mode !== 0x8000 && mode !== 0x4000;   // links, devices, pipes: never pages
    const encrypted = (flags & 0x1) !== 0 || (flags & 0x40) !== 0 || method === 99;
    if (found.length >= MAX_ENTRIES) throw damaged('more files than a comic can have');
    found.push({ position: position++, name, size, compressed, method, flags, crc, offset: offset + shift, diskStart, encrypted, directory: isDirectory, special, readable: !encrypted && (method === 0 || method === 8) && diskStart === 0 });
    at = end;
  }
  return found;
}

function createZipReader({ fsImpl = fs, maxPageBytes = MAX_PAGE_BYTES } = {}) {
  const fsp = fsImpl.promises, lists = new Map(), listing = new Map();
  const stampOf = async file => { const stat = await fsp.stat(file); return { key: file + '|' + stat.size + '|' + stat.mtimeMs, size: stat.size }; };
  async function listNow(file) {
    const stamp = await stampOf(file), known = lists.get(stamp.key); if (known) { lists.delete(stamp.key); lists.set(stamp.key, known); return known; }
    if (listing.has(stamp.key)) return listing.get(stamp.key);
    const run = (async () => {
      const handle = await fsp.open(file, 'r');
      let directory; try { directory = await readDirectory(handle, stamp.size); } finally { await handle.close().catch(() => {}); }
      const byPosition = new Map(directory.entries.map(entry => [entry.position, entry]));
      const entries = directory.entries.filter(entry => !entry.directory && !entry.special).map(entry => ({ position: entry.position, name: entry.name, size: entry.size, compressed: entry.compressed, method: entry.method, encrypted: entry.encrypted, readable: entry.readable && !refuses(entry) }));
      const list = { entries, byPosition, fileSize: stamp.size, zip64: directory.zip64 };
      lists.set(stamp.key, list); while (lists.size > LIST_CACHE) lists.delete(lists.keys().next().value);
      return list;
    })().finally(() => listing.delete(stamp.key));
    listing.set(stamp.key, run); return run;
  }
  // A page this reader will refuse to give (bigger than a page may be, or stored with two sizes that differ) is listed as not readable: an archive that has one is read by the page's own engine, as archives below 2 GiB were before this reader read every archive.
  const refuses = entry => entry.size > maxPageBytes || entry.compressed > maxPageBytes || (entry.method === 0 && entry.compressed !== entry.size);
  async function readNow(file, position) {
    const list = await listNow(file), entry = list.byPosition.get(position);
    if (!entry || entry.directory || entry.special) throw new ZipReadError('This page is not in the archive.', 'no-page');
    if (entry.encrypted) throw new ZipReadError('This ZIP archive is password protected, which Leaf cannot open.', 'password');
    if (!entry.readable) throw new ZipReadError('This ZIP archive is split over several files or compressed in a way Leaf cannot read.', 'unsupported', 'method ' + entry.method + ', disk ' + entry.diskStart);
    if (entry.size > maxPageBytes || entry.compressed > maxPageBytes) throw new ZipReadError('This page is too large to read (over ' + Math.round(maxPageBytes / 1048576) + ' MB).', 'too-large');
    if (entry.method === 0 && entry.compressed !== entry.size) throw damaged('a stored file whose two sizes differ');
    const handle = await fsp.open(file, 'r');
    let raw; try {
      if (entry.offset + LOCAL_HEADER_BYTES > list.fileSize) throw damaged('an entry that begins past the end of the file');
      const header = await readExact(handle, entry.offset, LOCAL_HEADER_BYTES); if (header.readUInt32LE(0) !== SIGNATURE.local) throw damaged('an entry that is not where the directory says');
      const dataAt = entry.offset + LOCAL_HEADER_BYTES + header.readUInt16LE(26) + header.readUInt16LE(28); if (dataAt + entry.compressed > list.fileSize) throw damaged('an entry that runs past the end of the file');
      raw = await readExact(handle, dataAt, entry.compressed);
    } finally { await handle.close().catch(() => {}); }
    const bytes = entry.method === 0 ? raw : await inflateRaw(raw, { maxOutputLength: Math.max(1, entry.size) });
    if (bytes.length !== entry.size) throw damaged('a file whose size is not the size the archive says');
    if (entry.crc !== 0 && crc32(bytes) !== entry.crc) throw damaged('a file whose checksum is wrong');
    return { name: entry.name, bytes };
  }
  return {
    list: file => listNow(file).then(list => ({ entries: list.entries, zip64: list.zip64 })).catch(error => { throw translate(error); }),
    read: (file, position) => readNow(file, position).catch(error => { throw translate(error); }),
  };
}

module.exports = { createZipReader, isZipFile, translate, crc32, decodeName, ZipReadError, MAX_PAGE_BYTES, CP437_HIGH };
