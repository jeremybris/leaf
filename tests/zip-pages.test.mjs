// Run with: node --test
// Big ZIP comics are read from disk, a page at a time (src/main/zip): the reader (zip-reader.cjs), the service that keeps pages and limits the work (zip-service.cjs) and the two routes (zip-routes.cjs).
// Archives are built byte by byte (tests/helpers/zip-builder.mjs); the big numbers of ZIP64 are tested on a pretend file, so that no test writes gigabytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { buildZip, buildZipWithPrefix, crc32, jpegLike, virtualFs } from './helpers/zip-builder.mjs';

const require = createRequire(import.meta.url);
const { createZipReader, isZipFile, decodeName, CP437_HIGH, crc32: readerCrc } = require('../src/main/zip/zip-reader.cjs');
const { createZipService } = require('../src/main/zip/zip-service.cjs');
const { registerZipRoutes, isPicture } = require('../src/main/zip/zip-routes.cjs');
const { typeOf } = require('../src/main/rar/rar-routes.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ziptest-'));
test.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
let counter = 0;
const write = (bytes, name = 'book' + (++counter) + '.cbz') => { const file = path.join(dir, name); fs.writeFileSync(file, bytes); return file; };
const page = (n, length = 3000) => ({ name: 'Book-' + String(n).padStart(4, '0') + '.jpg', data: jpegLike(n, length) });
const plain = (count = 4, extra = {}) => Array.from({ length: count }, (_, i) => ({ ...page(i + 1, 1500 + i * 311), ...extra }));

test('a stored and a deflated page come back byte for byte, with the names and sizes the archive gives; a folder is not a page; every file has a place (position) by which it is asked for', async () => {
  const entries = [{ name: 'Book/', directory: true, method: 0 }, { ...page(1, 4000), name: 'Book/Book-0001.jpg', method: 0 }, { ...page(2, 4000), name: 'Book/Book-0002.jpg', method: 8 }, { name: 'Book/readme.txt', data: Buffer.from('hello hello hello hello'), method: 8 }];
  const file = write(buildZip(entries)), reader = createZipReader(), list = await reader.list(file);
  assert.deepEqual(list.entries.map(e => [e.position, e.name, e.size, e.method]), [[1, 'Book/Book-0001.jpg', 4000, 0], [2, 'Book/Book-0002.jpg', 4000, 8], [3, 'Book/readme.txt', 23, 8]], 'the folder is position 0 and is not listed');
  assert.ok(list.entries.every(e => e.readable && !e.encrypted));
  for (const [position, source] of [[1, entries[1]], [2, entries[2]], [3, entries[3]]]) { const got = await reader.read(file, position); assert.equal(got.name, source.name); assert.ok(got.bytes.equals(source.data), 'position ' + position); assert.ok(Buffer.isBuffer(got.bytes)); }
});

test('an empty page, and an archive with no files at all, are archives (nothing to show, nothing wrong)', async () => {
  const reader = createZipReader(), one = write(buildZip([{ name: 'empty.jpg', data: Buffer.alloc(0), method: 8 }, { name: 'empty2.jpg', data: Buffer.alloc(0), method: 0 }]));
  assert.equal((await reader.read(one, 0)).bytes.length, 0); assert.equal((await reader.read(one, 1)).bytes.length, 0);
  const none = write(buildZip([])); assert.deepEqual((await reader.list(none)).entries, []); assert.equal(isZipFile(none), true, 'an empty archive starts with its end record');
});

test('which files are ZIP archives: by their first bytes (a file, an empty archive, the marker a split archive starts with); anything else, a missing file or a short file is not', () => {
  assert.equal(isZipFile(write(buildZip(plain(1)))), true);
  assert.equal(isZipFile(write(Buffer.concat([Buffer.from([0x50, 0x4b, 0x07, 0x08]), buildZip(plain(1))]))), true);
  assert.equal(isZipFile(write(Buffer.from('Rar!\x1a\x07\x00 not a zip at all'))), false); assert.equal(isZipFile(write(Buffer.from('PK'))), false); assert.equal(isZipFile(write(Buffer.alloc(0))), false); assert.equal(isZipFile(path.join(dir, 'nothing-here.cbz')), false);
});

test('names: UTF-8 when the archive says so, UTF-8 without saying (what most tools write), the old DOS code page when it is not UTF-8, and the Unicode-path field only for the entry it belongs to', () => {
  const utf8 = Buffer.from('Caf\u00e9 \u65e5\u672c\u8a9e.jpg', 'utf8');
  assert.equal(decodeName(utf8, 0x800, null), 'Caf\u00e9 \u65e5\u672c\u8a9e.jpg'); assert.equal(decodeName(utf8, 0, null), 'Caf\u00e9 \u65e5\u672c\u8a9e.jpg', 'valid UTF-8 without the flag');
  assert.equal(decodeName(Buffer.from('plain-ascii.jpg'), 0, null), 'plain-ascii.jpg');
  const dos = Buffer.from([0x43, 0x61, 0x66, 0x82, 0x2e, 0x6a, 0x70, 0x67]); assert.equal(decodeName(dos, 0, null), 'Caf\u00e9.jpg', '0x82 in code page 437 is an e with an acute accent');
  assert.equal(CP437_HIGH.length, 128); assert.equal(CP437_HIGH[0], '\u00c7'); assert.equal(CP437_HIGH[0xe1 - 0x80], '\u00df'); assert.equal(CP437_HIGH[127], '\u00a0');
  const unicodeField = (raw, name, crc = readerCrc(raw)) => { const b = Buffer.concat([Buffer.from([1]), Buffer.alloc(4), Buffer.from(name, 'utf8')]); b.writeUInt32LE(crc, 1); return b; };
  assert.equal(decodeName(dos, 0, unicodeField(dos, 'Caf\u00e9 (unicode).jpg')), 'Caf\u00e9 (unicode).jpg', 'the field with the checksum of this very name');
  assert.equal(decodeName(dos, 0, unicodeField(dos, 'Another.jpg', 12345)), 'Caf\u00e9.jpg', 'a field made for another name is ignored');
  assert.equal(readerCrc(Buffer.from('123456789')), 0xcbf43926, 'the checksum is the standard one');
});

test('names inside a real archive are read as they were written, whatever the way they were written', async () => {
  const entries = [{ name: 'Caf\u00e9-1.jpg', data: jpegLike(1), utf8: true }, { name: 'Caf\u00e9-2.jpg', data: jpegLike(2) }, { rawName: Buffer.from([0x43, 0x61, 0x66, 0x82, 0x2d, 0x33, 0x2e, 0x6a, 0x70, 0x67]), data: jpegLike(3) }, { name: '\u65e5\u672c/\u30da\u30fc\u30b8-4.jpg', data: jpegLike(4), utf8: true }];
  const file = write(buildZip(entries)), list = await createZipReader().list(file);
  assert.deepEqual(list.entries.map(e => e.name), ['Caf\u00e9-1.jpg', 'Caf\u00e9-2.jpg', 'Caf\u00e9-3.jpg', '\u65e5\u672c/\u30da\u30fc\u30b8-4.jpg']);
});

test('a checksum that is wrong is a damaged page, not a wrong picture; an archive that kept no checksum (0) is believed', async () => {
  const reader = createZipReader(), bad = write(buildZip([{ ...page(1), crc: 0x12345678, method: 8 }, { ...page(2), crc: 0x12345678, method: 0 }]));
  for (const position of [0, 1]) await assert.rejects(reader.read(bad, position), error => error.code === 'damaged' && /damaged or incomplete/.test(error.message));
  const none = write(buildZip(plain(2), { zeroCrc: true })); assert.ok((await reader.read(none, 0)).bytes.equals(jpegLike(1, 1500)));
});

test('a damaged page does not stop the others', async () => {
  const entries = plain(3, { method: 0 }), bytes = buildZip(entries), at = bytes.indexOf(entries[1].data) + 100; bytes[at] ^= 0xff;
  const file = write(bytes), reader = createZipReader();
  assert.ok((await reader.read(file, 0)).bytes.equals(entries[0].data)); await assert.rejects(reader.read(file, 1), { code: 'damaged' }); assert.ok((await reader.read(file, 2)).bytes.equals(entries[2].data));
});

test('an archive with a comment (even one that holds the end-record signature) and one with something in front of it (places counted from the archive, or from the start of the file)', async () => {
  const entries = plain(3), reader = createZipReader(), want = i => entries[i].data;
  const fake = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(30, 0x41)]).toString('latin1');
  for (const [label, bytes] of [['comment', buildZip(entries, { comment: 'made by a tool; ' + 'x'.repeat(500) })], ['comment with a signature in it', buildZip(entries, { comment: 'before ' + fake + ' after' })], ['a long comment', buildZip(entries, { comment: 'c'.repeat(60000) })],
    ['a program in front, places from the archive', buildZipWithPrefix(entries, Buffer.alloc(5000, 0x4d))], ['a program in front, places from the file', buildZip(entries, { prefix: Buffer.alloc(5000, 0x4d) })], ['both', buildZipWithPrefix(entries, Buffer.alloc(777, 0x4d), { comment: 'hi' })]]) {
    const file = write(bytes), list = await reader.list(file); assert.equal(list.entries.length, 3, label); for (let i = 0; i < 3; i++) assert.ok((await reader.read(file, i)).bytes.equals(want(i)), label + ' page ' + i);
  }
});

test('ZIP64: numbers in the extra field of each entry, the ZIP64 end record with its locator, and an archive of 65535 files whose writer had no ZIP64', async () => {
  const reader = createZipReader(), entries = plain(3);
  const perEntry = write(buildZip(entries.map(e => ({ ...e, zip64: true })))), list = await reader.list(perEntry); assert.equal(list.entries.length, 3); for (let i = 0; i < 3; i++) assert.ok((await reader.read(perEntry, i)).bytes.equals(entries[i].data));
  const end = write(buildZip(entries, { zip64End: true })), listEnd = await reader.list(end); assert.equal(listEnd.zip64, true); assert.equal(listEnd.entries.length, 3); assert.ok((await reader.read(end, 2)).bytes.equals(entries[2].data));
  const both = write(buildZip(entries.map(e => ({ ...e, zip64: true })), { zip64End: true, comment: 'zip64 and a comment' })); assert.equal((await reader.list(both)).entries.length, 3); assert.ok((await reader.read(both, 1)).bytes.equals(entries[1].data));
  const front = write(buildZipWithPrefix(entries, Buffer.alloc(900, 7), { zip64End: true })); assert.equal((await reader.list(front)).entries.length, 3, 'ZIP64 with something in front');
  const many = Array.from({ length: 65535 }, (_, i) => ({ name: 'f' + i + '.jpg', data: Buffer.alloc(0), method: 0 })), manyFile = write(buildZip(many, { entryCount: 0xffff }));
  assert.equal((await reader.list(manyFile)).entries.length, 65535, 'the count in the end record is a marker, the directory itself is read');
});

test('ZIP64 numbers beyond 4 GiB (a pretend 6 GB file): a page that lies past 4 GiB, with sizes in 64 bits, is read from where the archive says', async () => {
  const data = jpegLike(9, 5000), body = zlib.deflateRawSync(data), offset = 4 * 1024 ** 3 + 700 * 1024 * 1024, name = Buffer.from('Big-0001.jpg');
  const local = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(26)]); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
  const localAll = Buffer.concat([local, name]);
  const extra = Buffer.alloc(28); extra.writeUInt16LE(1, 0); extra.writeUInt16LE(24, 2); extra.writeBigUInt64LE(BigInt(data.length), 4); extra.writeBigUInt64LE(BigInt(body.length), 12); extra.writeBigUInt64LE(BigInt(offset), 20);
  const header = Buffer.alloc(46); header.writeUInt32LE(0x02014b50, 0); header.writeUInt16LE(45, 4); header.writeUInt16LE(45, 6); header.writeUInt16LE(8, 10); header.writeUInt32LE(crc32(data), 16); header.writeUInt32LE(0xffffffff, 20); header.writeUInt32LE(0xffffffff, 24); header.writeUInt16LE(name.length, 28); header.writeUInt16LE(extra.length, 30); header.writeUInt32LE(0xffffffff, 42);
  const directory = Buffer.concat([header, name, extra]), size = offset + localAll.length + body.length + directory.length + 56 + 20 + 22, directoryAt = offset + localAll.length + body.length;
  const record = Buffer.alloc(56); record.writeUInt32LE(0x06064b50, 0); record.writeBigUInt64LE(44n, 4); record.writeUInt16LE(45, 12); record.writeUInt16LE(45, 14); record.writeBigUInt64LE(1n, 24); record.writeBigUInt64LE(1n, 32); record.writeBigUInt64LE(BigInt(directory.length), 40); record.writeBigUInt64LE(BigInt(directoryAt), 48);
  const locator = Buffer.alloc(20); locator.writeUInt32LE(0x07064b50, 0); locator.writeBigUInt64LE(BigInt(directoryAt + directory.length), 8); locator.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0xffff, 8); end.writeUInt16LE(0xffff, 10); end.writeUInt32LE(0xffffffff, 12); end.writeUInt32LE(0xffffffff, 16);
  const fsImpl = virtualFs(size, [{ at: offset, bytes: localAll }, { at: offset + localAll.length, bytes: body }, { at: directoryAt, bytes: directory }, { at: directoryAt + directory.length, bytes: record }, { at: directoryAt + directory.length + 56, bytes: locator }, { at: directoryAt + directory.length + 76, bytes: end }]);
  assert.ok(size > 4.5 * 1024 ** 3, 'the pretend file is bigger than 4 GiB');
  const reader = createZipReader({ fsImpl }), list = await reader.list('big.cbz'); assert.deepEqual(list.entries.map(e => [e.name, e.size, e.compressed]), [['Big-0001.jpg', 5000, body.length]]); assert.equal(list.zip64, true);
  assert.ok((await reader.read('big.cbz', 0)).bytes.equals(data));
});

test('encrypted entries are said to be encrypted (the traditional way, the strong way, AES): listed as such, and a page of them is a password error; the other pages of the archive still read', async () => {
  const reader = createZipReader(), entries = [{ ...page(1), flags: 0x1 }, { ...page(2), flags: 0x1 | 0x40 }, { ...page(3), method: 99 }, page(4)], file = write(buildZip(entries)), list = await reader.list(file);
  assert.deepEqual(list.entries.map(e => e.encrypted), [true, true, true, false]);
  for (const position of [0, 1, 2]) await assert.rejects(reader.read(file, position), error => error.code === 'password' && /password protected/.test(error.message));
  assert.ok((await reader.read(file, 3)).bytes.equals(entries[3].data));
});

test('a way of compressing this reader does not do (bzip2, LZMA, deflate64), or an archive split over several files, is "unsupported" (so that the page can try its own engine); with a ZIP64 split record too', async () => {
  const reader = createZipReader(), odd = write(buildZip([{ ...page(1), method: 12, rawBody: Buffer.from('BZh9...') }, { ...page(2), method: 14, rawBody: Buffer.from('lzma') }, { ...page(3), method: 9, rawBody: Buffer.from('d64') }, page(4)])), list = await reader.list(odd);
  assert.deepEqual(list.entries.map(e => e.readable), [false, false, false, true]);
  for (const position of [0, 1, 2]) await assert.rejects(reader.read(odd, position), { code: 'unsupported' }); assert.ok((await reader.read(odd, 3)).bytes.equals(page(4).data));
  await assert.rejects(reader.list(write(buildZip(plain(2), { disk: 1, directoryDisk: 1 }))), { code: 'unsupported' }, 'split over several files');
  const split = buildZip(plain(2), { zip64End: true }); const locator = split.length - 22 - 20; split.writeUInt32LE(3, locator + 16); await assert.rejects(reader.list(write(split)), { code: 'unsupported' }, 'ZIP64 says there are several disks');
  const away = write(buildZip([{ ...page(1), diskStart: 2 }])); assert.equal((await reader.list(away)).entries[0].readable, false); await assert.rejects(reader.read(away, 0), { code: 'unsupported' });
});

test('what is not a page: folders, links, devices (a symbolic link is a short text, however it is named); and two files of one name are two pages, each asked for by its place', async () => {
  const link = { name: 'link.jpg', data: Buffer.from('../../etc/passwd'), madeBy: 0x031e, attributes: (0xa1ff << 16) >>> 0 }, regular = { ...page(1), madeBy: 0x031e, attributes: (0x81a4 << 16) >>> 0 }, dirEntry = { name: 'dir.jpg', data: Buffer.alloc(0), madeBy: 0x031e, attributes: (0x41ed << 16) >>> 0 };
  const file = write(buildZip([link, regular, dirEntry, { name: 'same.jpg', data: jpegLike(5) }, { name: 'same.jpg', data: jpegLike(6) }])), reader = createZipReader(), list = await reader.list(file);
  assert.deepEqual(list.entries.map(e => [e.position, e.name]), [[1, 'Book-0001.jpg'], [3, 'same.jpg'], [4, 'same.jpg']]);
  assert.ok((await reader.read(file, 3)).bytes.equals(jpegLike(5))); assert.ok((await reader.read(file, 4)).bytes.equals(jpegLike(6)));
  for (const position of [0, 2, 99, -1]) await assert.rejects(reader.read(file, position), { code: 'no-page' });
});

test('damage: every way an archive can lie ends in "damaged", never in a crash, a wrong page or a read beyond the file', async () => {
  const reader = createZipReader(), entries = plain(3, { method: 0 }), good = buildZip(entries);
  const cases = {
    'cut short': good.subarray(0, good.length - 40), 'no end record': good.subarray(0, 1500), 'only the signature': Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0]), 'too small': Buffer.from([0x50, 0x4b, 0x05, 0x06]),
    'the directory is not there': (() => { const b = Buffer.from(good); b.writeUInt32LE(b.length - 22 - 5, b.length - 6); return b; })(),
    'the directory runs past the end record': (() => { const b = Buffer.from(good); b.writeUInt32LE(0x7fffffff, b.length - 10); return b; })(),
    'a directory of the wrong size': (() => { const b = Buffer.from(good); b.writeUInt32LE(3, b.length - 10); return b; })(),
  };
  for (const [label, bytes] of Object.entries(cases)) await assert.rejects(reader.list(write(bytes)), error => error.code === 'damaged' && !/ziptest|AppData|Users/i.test(error.message), label);
  // an entry whose local header is not where the directory says, whose data runs past the file, whose two sizes differ (stored), whose size is a lie (too long to be what it says)
  const header = good.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])), broken = Buffer.from(good), at0 = broken.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04])); broken[at0 + 2] = 0x99;
  const file = write(broken); assert.equal((await reader.list(file)).entries.length, 3); await assert.rejects(reader.read(file, 0), { code: 'damaged' }); assert.ok((await reader.read(file, 1)).bytes.equals(entries[1].data));
  const runsOver = Buffer.from(good); runsOver.writeUInt32LE(0x40000000, header + 20); runsOver.writeUInt32LE(0x40000000, header + 24); await assert.rejects(reader.read(write(runsOver), 0), error => ['damaged', 'too-large'].includes(error.code));
  const differ = Buffer.from(good); differ.writeUInt32LE(differ.readUInt32LE(header + 24) + 1, header + 20); await assert.rejects(reader.read(write(differ), 0), { code: 'damaged' });
  const beyond = Buffer.from(good); beyond.writeUInt32LE(good.length * 2, header + 42); await assert.rejects(reader.read(write(beyond), 0), { code: 'damaged' });
});

test('a page that unpacks to more than it says (a "zip bomb" page) is stopped when it passes what the archive said, and a page over the limit is refused before it is read', async () => {
  const bomb = zlib.deflateRawSync(Buffer.alloc(50 * 1024 * 1024)), entries = [{ name: 'bomb.jpg', data: Buffer.from('tiny'), method: 8, rawBody: bomb, crc: crc32(Buffer.from('tiny')) }];
  const reader = createZipReader(), file = write(buildZip(entries)); await assert.rejects(reader.read(file, 0), error => error.code === 'damaged');
  const small = createZipReader({ maxPageBytes: 1000 }), big = write(buildZip([{ ...page(1, 5000), method: 0 }, { ...page(2, 900), method: 0 }])); await assert.rejects(small.read(big, 0), error => error.code === 'too-large' && /too large to read/.test(error.message)); assert.equal((await small.read(big, 1)).bytes.length, 900);
  const claims = write(buildZip([{ ...page(3, 400), method: 8 }])), declared = Buffer.from(fs.readFileSync(claims)); const h = declared.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); declared.writeUInt32LE(0x30000000, h + 24);
  await assert.rejects(createZipReader().read(write(declared), 0), error => ['too-large', 'damaged'].includes(error.code));
});

test('no path of this computer is in what an error says; the real reason is kept for the log (.detail)', async () => {
  const reader = createZipReader(), file = write(Buffer.from('PK\u0003\u0004 and then nothing like an archive, long enough to look at')); let seen = null; try { await reader.list(file); } catch (error) { seen = error; }
  assert.ok(seen && seen.code === 'damaged'); assert.ok(!seen.message.includes(dir)); assert.equal(typeof seen.detail, 'string');
  let gone = null; try { await reader.list(path.join(dir, 'gone.cbz')); } catch (error) { gone = error; } assert.equal(gone.code, 'missing'); assert.ok(!gone.message.includes(dir)); assert.equal(gone.message, 'This book file is no longer available.');
  const broken = createZipReader({ fsImpl: { promises: { stat: async () => ({ size: 100, mtimeMs: 1 }), open: async () => { const e = new Error('EACCES: permission denied, open ' + dir); e.code = 'EACCES'; throw e; } } } });
  await assert.rejects(broken.list('x'), error => error.code === 'failed' && error.message === 'This ZIP archive could not be read.' && error.detail.includes('EACCES'));
});

test('a file that is replaced under the same name shows its new pages; the list is kept while the file stays as it is, and a list asked for twice at once is made once', async () => {
  const file = path.join(dir, 'replaced.cbz'); fs.writeFileSync(file, buildZip(plain(2))); const reader = createZipReader(), first = await reader.list(file); assert.equal(first.entries.length, 2);
  let opens = 0; const real = fs; const counting = { ...real, promises: { stat: real.promises.stat.bind(real.promises), open: async (...a) => { opens++; return real.promises.open(...a); } } };
  const counted = createZipReader({ fsImpl: counting }); await Promise.all([counted.list(file), counted.list(file), counted.list(file)]); assert.equal(opens, 1, 'one reading of the directory for three requests'); await counted.list(file); assert.equal(opens, 1, 'and none for the next');
  const later = new Date(Date.now() + 5000); fs.writeFileSync(file, buildZip(plain(5))); fs.utimesSync(file, later, later); assert.equal((await reader.list(file)).entries.length, 5, 'the new file, not the kept list');
});

test('a fuzz: archives with random damage never make the reader throw anything but its own errors, never hang, never read outside the file', async () => {
  let seed = 12345; const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const good = [buildZip(plain(5, { method: 0 })), buildZip(plain(5)), buildZip(plain(4).map(e => ({ ...e, zip64: true })), { zip64End: true, comment: 'fuzz' }), buildZipWithPrefix(plain(3), Buffer.alloc(300, 1))];
  const reader = createZipReader({ maxPageBytes: 1 << 20 }), started = Date.now(); let lists = 0, reads = 0, own = 0;
  for (let n = 0; n < 400; n++) {
    const bytes = Buffer.from(good[n % good.length]), kind = n % 4;
    if (kind === 0) for (let k = 0; k < 1 + (random() * 6 | 0); k++) bytes[random() * bytes.length | 0] = random() * 256 | 0;
    else if (kind === 1) for (let k = 0; k < 3; k++) { const at = bytes.length - 22 + (random() * 22 | 0); bytes[at] = random() * 256 | 0; }
    else if (kind === 2) { const header = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); if (header >= 0) for (let k = 0; k < 4; k++) bytes[header + 16 + (random() * 30 | 0)] = random() * 256 | 0; }
    const file = write(kind === 3 ? bytes.subarray(0, random() * bytes.length | 0) : bytes, 'fuzz.cbz');
    try { const list = await reader.list(file); lists++; for (const entry of list.entries.slice(0, 3)) { try { const got = await reader.read(file, entry.position); reads++; assert.ok(got.bytes.length <= (1 << 20)); } catch (error) { assert.equal(error.name, 'ZipReadError', 'read: ' + error.stack); own++; } } }
    catch (error) { assert.equal(error.name, 'ZipReadError', 'list: ' + error.stack); own++; }
  }
  assert.ok(lists > 20 && own > 20, 'the fuzz really did both: lists ' + lists + ', reads ' + reads + ', refusals ' + own); assert.ok(Date.now() - started < 20000, 'and quickly');
});

// ------------------------------------------------------------------------------------------------ the service
test('the service keeps the pages read last (twelve, 96 MB at most), answers a page asked for while it is being read with the same reading, reads no more than three pages at once, and does not answer from the past when the file has changed', async () => {
  let reads = 0, active = 0, peak = 0; const gates = [], reader = { list: async () => ({ entries: [] }), read: async (file, position) => { reads++; active++; peak = Math.max(peak, active); await new Promise(resolve => gates.push(resolve)); active--; return { name: 'p' + position + '.jpg', bytes: Buffer.alloc(10, position) }; } };
  const file = path.join(dir, 'service.cbz'); fs.writeFileSync(file, 'x'); const service = createZipService({ reader });
  const same = [service.read(file, 1), service.read(file, 1), service.read(file, 1)]; await new Promise(r => setTimeout(r, 20)); assert.equal(reads, 1, 'one reading for three requests'); gates.shift()(); const results = await Promise.all(same); assert.ok(results[0] === results[1] && results[1] === results[2]);
  await service.read(file, 1); assert.equal(reads, 1, 'the next one comes from what was kept');
  const many = [2, 3, 4, 5, 6].map(position => service.read(file, position)); await new Promise(r => setTimeout(r, 20)); assert.equal(active, 3, 'three at once'); assert.equal(service._state().waiting, 2);
  while (gates.length || active) { while (gates.length) gates.shift()(); await new Promise(r => setTimeout(r, 5)); } await Promise.all(many); assert.equal(peak, 3);
  for (let position = 10; position < 40; position++) { const pending = service.read(file, position); while (!gates.length) await new Promise(r => setTimeout(r, 1)); gates.shift()(); await pending; } assert.ok(service._state().cached <= 12, 'twelve pages at most: ' + service._state().cached);
  const before = reads; const later = new Date(Date.now() + 9000); fs.writeFileSync(file, 'xy'); fs.utimesSync(file, later, later); const again = service.read(file, 39); while (!gates.length) await new Promise(r => setTimeout(r, 1)); gates.shift()(); await again; assert.equal(reads, before + 1, 'a changed file is read again');
  service.close(); assert.deepEqual(service._state(), { cached: 0, cachedBytes: 0, active: 0, waiting: 0 });
  await assert.rejects(service.read(path.join(dir, 'not-here.cbz'), 1), { code: 'missing' });
});

test('the service keeps by bytes too: pages that together pass the limit push the oldest out, and a page bigger than the whole keep is not kept', async () => {
  const reader = { list: async () => ({ entries: [] }), read: async (file, position) => ({ name: 'p.jpg', bytes: Buffer.alloc(position === 99 ? 500 : 40, 1) }) }, file = path.join(dir, 'service2.cbz'); fs.writeFileSync(file, 'x');
  const service = createZipService({ reader, cacheBytes: 100, cachePages: 50 }); for (const position of [1, 2, 3]) await service.read(file, position); assert.equal(service._state().cached, 2, 'three pages of 40 do not fit in 100: the first went'); assert.equal(service._state().cachedBytes, 80);
  await service.read(file, 99); assert.equal(service._state().cached, 2, 'a page of 500 is not kept at all'); assert.equal(service._state().cachedBytes, 80);
});

// ------------------------------------------------------------------------------------------------ the routes
function fakeWeb() {
  const handlers = new Map(); return { get: (route, handler) => handlers.set(route, handler), call: async (route, { params = { id: 'b1' }, query = {}, headers = {} } = {}) => {
    const res = { statusCode: 200, headers: {}, body: null, headersSent: false, status(code) { this.statusCode = code; return this; }, setHeader(name, value) { this.headers[name.toLowerCase()] = value; }, json(body) { this.body = body; this.headersSent = true; return this; }, send(body) { this.body = body; this.headersSent = true; return this; }, end() { this.headersSent = true; return this; } };
    await handlers.get(route)({ params, query, headers }, res); return res; } };
}
function routeSetup(file, { client, book } = {}) {
  const web = fakeWeb(), logs = [], reader = createZipReader(), service = client || createZipService({ reader });
  registerZipRoutes({ web, bookById: id => id === 'b1' ? (book || { id, path: file }) : null, client: service, isZipFile: f => isZipFile(f), log: (...a) => logs.push(a.join(' ')) });
  return { web, logs, service };
}

test('the list route: the pages with their places, names and sizes, and nothing of this computer\'s paths', async () => {
  const entries = [{ name: 'Book/', directory: true, method: 0 }, { ...page(1, 700), name: 'Book/0001.jpg', method: 0 }, { ...page(2, 900), name: 'Book/0002.jpg' }], file = write(buildZip(entries)), { web } = routeSetup(file);
  const res = await web.call('/api/book/:id/zip-pages'); assert.equal(res.statusCode, 200); assert.deepEqual(res.body, { pages: [{ position: 1, name: 'Book/0001.jpg', size: 700 }, { position: 2, name: 'Book/0002.jpg', size: 900 }], unreadable: 0 }); assert.equal(res.headers['cache-control'], 'private, no-cache'); assert.ok(!JSON.stringify(res.body).includes(dir));
});

test('the page route: the picture, its type from its name, a tag that changes with the file and the place, "not modified" for a browser that has it, and a page number that makes sense', async () => {
  const entries = [{ ...page(1, 700), name: '0001.jpg', method: 0 }, { ...page(2, 900), name: '0002.PNG' }], file = write(buildZip(entries)), { web } = routeSetup(file);
  const one = await web.call('/api/book/:id/zip-page', { query: { i: '0' } }); assert.equal(one.statusCode, 200); assert.equal(one.headers['content-type'], 'image/jpeg'); assert.ok(one.body.equals(entries[0].data)); assert.match(one.headers.etag, /^W\/"\d+-\d+-0"$/); assert.equal(one.headers['cache-control'], 'private, no-cache');
  const two = await web.call('/api/book/:id/zip-page', { query: { i: '1' } }); assert.equal(two.headers['content-type'], 'image/png'); assert.notEqual(two.headers.etag, one.headers.etag);
  const again = await web.call('/api/book/:id/zip-page', { query: { i: '0' }, headers: { 'if-none-match': one.headers.etag } }); assert.equal(again.statusCode, 304); assert.equal(again.body, null);
  for (const [query, status] of [[{}, 400], [{ i: '' }, 400], [{ i: '-1' }, 400], [{ i: 'abc' }, 400], [{ i: '1e3' }, 400], [{ i: '12345678' }, 400], [{ i: '99' }, 404]]) assert.equal((await web.call('/api/book/:id/zip-page', { query })).statusCode, status, JSON.stringify(query));
});

test('the answers when the book cannot be read: not in the library 404, the file gone 410, not a ZIP 415, all files encrypted 422, nothing the reader can unpack 415 + unsupported, a damaged archive 422, a page too big 413, a surprise 500 with a fixed text and the reason in the log', async () => {
  const good = write(buildZip(plain(2)));
  assert.equal((await routeSetup(good).web.call('/api/book/:id/zip-pages', { params: { id: 'nope' } })).statusCode, 404);
  assert.equal((await routeSetup(path.join(dir, 'gone-for-good.cbz')).web.call('/api/book/:id/zip-pages')).statusCode, 410);
  const notZip = await routeSetup(write(Buffer.from('Rar!\x1a\x07\x00 something else'))).web.call('/api/book/:id/zip-pages'); assert.equal(notZip.statusCode, 415); assert.equal(notZip.body.unsupported, undefined);
  const encrypted = await routeSetup(write(buildZip(plain(2, { flags: 1 })))).web.call('/api/book/:id/zip-pages'); assert.equal(encrypted.statusCode, 422); assert.match(encrypted.body.error, /password protected/);
  const odd = await routeSetup(write(buildZip(plain(2, { method: 14, rawBody: Buffer.from('x') })))).web.call('/api/book/:id/zip-pages'); assert.equal(odd.statusCode, 415); assert.equal(odd.body.unsupported, true);
  const mixed = await routeSetup(write(buildZip([{ ...page(1), method: 14, rawBody: Buffer.from('x') }, page(2)]))).web.call('/api/book/:id/zip-pages'); assert.equal(mixed.statusCode, 200, 'one page the reader can read is enough to serve the rest');
  const damagedFile = await routeSetup(write(Buffer.from('PK\u0003\u0004 .................................. not an archive'))).web.call('/api/book/:id/zip-pages'); assert.equal(damagedFile.statusCode, 422); assert.match(damagedFile.body.error, /damaged or incomplete/);
  const crc = routeSetup(write(buildZip([{ ...page(1), crc: 7 }]))); assert.equal((await crc.web.call('/api/book/:id/zip-page', { query: { i: '0' } })).statusCode, 422);
  const tooBig = routeSetup(write(buildZip([{ ...page(1, 600), method: 0 }])), { client: createZipService({ reader: createZipReader({ maxPageBytes: 100 }) }) }); const big = await tooBig.web.call('/api/book/:id/zip-page', { query: { i: '0' } }); assert.equal(big.statusCode, 413);
  const surprise = routeSetup(good, { client: { list: async () => { throw new Error('C:\\Users\\someone\\secret\\folder exploded'); }, read: async () => { throw new Error('boom ' + dir); } } }); const failed = await surprise.web.call('/api/book/:id/zip-pages'); assert.equal(failed.statusCode, 500); assert.equal(failed.body.error, 'This ZIP archive could not be read.'); assert.ok(surprise.logs.some(line => line.includes('exploded')), 'the reason is in the log'); assert.ok(!JSON.stringify(failed.body).includes('secret'));
  const pageFailed = await surprise.web.call('/api/book/:id/zip-page', { query: { i: '0' } }); assert.equal(pageFailed.statusCode, 500); assert.ok(!JSON.stringify(pageFailed.body).includes(dir));
});

// ---- what the review asked for
const u16le = value => { const b = Buffer.alloc(2); b.writeUInt16LE(value); return b; }, u32le = value => { const b = Buffer.alloc(4); b.writeUInt32LE(value >>> 0); return b; };
const centralHeaders = bytes => { const found = []; let at = -1; while ((at = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at + 1)) >= 0) found.push(at); return found; };
const countingFs = (real = fs) => { const log = { opens: 0, closes: 0, reads: [] }; return { log, fsImpl: { ...real, promises: { stat: real.promises.stat.bind(real.promises), open: async (...a) => { log.opens++; const handle = await real.promises.open(...a); return { read: async (buffer, offset, length, position) => { log.reads.push(length); return handle.read(buffer, offset, length, position); }, close: async () => { log.closes++; return handle.close(); } }; } } } }; };

test('a comment stuffed with look-alikes of the end record (each pointing at a directory that fits) is refused after a dozen tries instead of read once for every look-alike', async () => {
  const real = buildZip(plain(2)), lookAlike = Buffer.alloc(22); lookAlike.writeUInt32LE(0x06054b50, 0); lookAlike.writeUInt16LE(2, 8); lookAlike.writeUInt16LE(2, 10); lookAlike.writeUInt32LE(4 * 1024 * 1024, 12); lookAlike.writeUInt32LE(0, 16);
  const comment = Buffer.concat(Array.from({ length: 2900 }, () => lookAlike)), withComment = Buffer.from(real); withComment.writeUInt16LE(comment.length, withComment.length - 2); const archive = Buffer.concat([withComment, comment]);
  const size = 64 * 1024 * 1024, base = virtualFs(size, [{ at: size - archive.length, bytes: archive }]); let reads = 0, bytesRead = 0;
  const counting = { promises: { stat: base.promises.stat, open: async () => { const handle = await base.promises.open(); return { read: async (...a) => { reads++; const result = await handle.read(...a); bytesRead += result.bytesRead; return result; }, close: async () => {} }; } } };
  await assert.rejects(createZipReader({ fsImpl: counting }).list('x.cbz'), { code: 'damaged' });
  assert.ok(reads < 60, 'a bounded number of readings: ' + reads); assert.ok(bytesRead < 100 * 1024 * 1024, 'and nothing like a reading of the directory each look-alike points at: ' + bytesRead);
});

test('ZIP64 records beside real numbers in the end record are read (a writer may keep both): the ZIP64 record is the one used, also with something in front of the archive', async () => {
  const reader = createZipReader(), entries = plain(3), file = write(buildZip(entries, { zip64End: 'real' })), list = await reader.list(file);
  assert.equal(list.entries.length, 3); assert.equal(list.zip64, true); assert.ok((await reader.read(file, 1)).bytes.equals(entries[1].data));
  const front = write(buildZipWithPrefix(entries, Buffer.alloc(900, 7), { zip64End: 'real' })); assert.equal((await reader.list(front)).entries.length, 3);
});

test('a directory that holds fewer files than the end record counts is damaged (a book must not quietly lose its last pages); one that holds more is read (writers that count modulo 65536)', async () => {
  const reader = createZipReader(), bytes = buildZip(plain(4, { method: 0 })), ruined = Buffer.from(bytes); ruined[centralHeaders(bytes)[3] + 2] = 0x99;
  await assert.rejects(reader.list(write(ruined)), error => error.code === 'damaged' && !/ziptest/.test(error.message));
  assert.equal((await reader.list(write(buildZip(plain(4, { method: 0 }), { entryCount: 2 })))).entries.length, 4, 'a count that is too small');
  assert.equal((await reader.list(write(buildZip(plain(4, { method: 0 }), { entryCount: 4 })))).entries.length, 4);
});

test('the Unicode-path field gives the name even when the name in the header is plain ASCII (some writers put a stand-in there); for another name it is ignored', async () => {
  const rawName = Buffer.from('page_001.jpg'), real = Buffer.from('ページ-001.jpg', 'utf8');
  const field = (crc, name) => { const data = Buffer.concat([Buffer.from([1]), u32le(crc), name]); return Buffer.concat([u16le(0x7075), u16le(data.length), data]); };
  const file = write(buildZip([{ name: 'page_001.jpg', data: jpegLike(1), extra: field(crc32(rawName), real) }, { name: 'page_002.jpg', data: jpegLike(2), extra: field(12345, real) }])), list = await createZipReader().list(file);
  assert.deepEqual(list.entries.map(e => e.name), ['ページ-001.jpg', 'page_002.jpg']);
});

test('names and flags that no other test told apart: strong encryption alone is encryption; the UTF-8 flag is honoured (invalid bytes become the replacement character, not DOS characters)', async () => {
  const file = write(buildZip([{ ...page(1), flags: 0x40 }, page(2)])), list = await createZipReader().list(file); assert.deepEqual(list.entries.map(e => e.encrypted), [true, false]);
  assert.equal(decodeName(Buffer.from([0x43, 0x82]), 0x800, null), 'C�'); assert.equal(decodeName(Buffer.from([0x43, 0x82]), 0, null), 'Cé');
});

test('an unpacked page that is shorter than the archive says is damaged, also when the archive kept no checksum (so the size alone has to say it)', async () => {
  const bytes = buildZip([{ name: 'a.jpg', data: Buffer.from('abc'), method: 8 }], { zeroCrc: true }); bytes.writeUInt32LE(10, centralHeaders(bytes)[0] + 24);
  await assert.rejects(createZipReader().read(write(bytes), 0), { code: 'damaged' });
});

test('a lying size is found before anything of that size is asked of the disk or the memory: no reading is longer than the file', async () => {
  const bytes = buildZip([{ ...page(1, 600), method: 0 }, { ...page(2, 600), method: 0 }]), at = centralHeaders(bytes)[0]; bytes.writeUInt32LE(100 * 1024 * 1024, at + 20); bytes.writeUInt32LE(100 * 1024 * 1024, at + 24);
  const file = write(bytes), { log, fsImpl } = countingFs(), reader = createZipReader({ fsImpl, maxPageBytes: 1024 * 1024 * 1024 });
  await assert.rejects(reader.read(file, 0), { code: 'damaged' }); assert.ok(Math.max(...log.reads) <= bytes.length, 'the longest reading asked for: ' + Math.max(...log.reads) + ' bytes, the file has ' + bytes.length);
});

test('every file the reader opens is closed again, whatever happens to the page or the archive', async () => {
  const good = write(buildZip([{ ...page(1), method: 0 }, { ...page(2), crc: 7 }, { ...page(3), flags: 1 }, { ...page(4), method: 14, rawBody: Buffer.from('x') }])), broken = write(Buffer.from('PK\u0003\u0004 not an archive at all, but long enough to be looked at'));
  const { log, fsImpl } = countingFs(), reader = createZipReader({ fsImpl });
  await reader.list(good); for (const position of [0, 1, 2, 3, 99]) { try { await reader.read(good, position); } catch { /* the refusals are the point */ } } try { await reader.list(broken); } catch { /* likewise */ }
  assert.ok(log.opens >= 4, 'it did open files: ' + log.opens); assert.equal(log.closes, log.opens, 'opened ' + log.opens + ', closed ' + log.closes);
});

test('which files are ZIP archives, continued: an archive with a program in front of it is found by its end (plain and ZIP64), a file that merely looks that way is not, and a file that cannot be opened now is not "not a ZIP"', () => {
  assert.equal(isZipFile(write(buildZipWithPrefix(plain(2), Buffer.alloc(3000, 0x4d)))), true); assert.equal(isZipFile(write(Buffer.concat([Buffer.alloc(3000, 0x4d), buildZip(plain(2), { zip64End: true })]))), true);
  assert.equal(isZipFile(write(Buffer.alloc(100000, 0x41))), false);
  const endRecord = (directorySize, directoryOffset) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), u16le(0), u16le(0), u16le(2), u16le(2), u32le(directorySize), u32le(directoryOffset), u16le(0)]);
  assert.equal(isZipFile(write(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000, 1), endRecord(100, 1000000)]))), false, 'an end record that points outside the file');
  assert.equal(isZipFile(write(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000, 1), endRecord(100, 2000)]))), true, 'and one that points inside it');
  assert.equal(isZipFile(write(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000, 1), Buffer.from([0x50, 0x4b, 0x05, 0x06]), u16le(1), u16le(1), u16le(2), u16le(2), u32le(100), u32le(2000), u16le(0)]))), false, 'a record of a split archive');
  assert.throws(() => isZipFile('x', { openSync() { const e = new Error('EBUSY: resource busy or locked'); e.code = 'EBUSY'; throw e; } }), { code: 'EBUSY' });
  assert.equal(isZipFile('x', { openSync() { const e = new Error('ENOENT'); e.code = 'ENOENT'; throw e; } }), false);
});

test('a split archive is noticed in the ZIP64 record too; a locator that leads nowhere is ignored when the numbers of the end record fit', async () => {
  const reader = createZipReader(), bytes = buildZip(plain(2), { zip64End: true }), at = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x06, 0x06])); bytes.writeUInt32LE(1, at + 16);
  await assert.rejects(reader.list(write(bytes)), { code: 'unsupported' });
  const stray = 'PK\u0006\u0007' + '\u0000'.repeat(16), file = write(buildZip([{ ...page(1) }, { ...page(2), comment: stray }]));   // the last twenty bytes of the directory look like a ZIP64 locator
  assert.equal((await reader.list(file)).entries.length, 2);
});

test('an archive may not list more files than a comic can have (250000): the directory is read whole and every file costs memory', async () => {
  const many = Array.from({ length: 250001 }, (_, i) => ({ name: 'f' + i, data: Buffer.alloc(0), method: 0 })), file = write(buildZip(many));
  await assert.rejects(createZipReader().list(file), error => error.code === 'damaged' && /more files than a comic can have/.test(error.detail));
});

test('a name that is a word of Object.prototype is no picture type (a page called x.constructor is served as plain data)', () => {
  assert.equal(typeOf('x.constructor'), 'application/octet-stream'); assert.equal(typeOf('x.__proto__'), 'application/octet-stream'); assert.equal(typeOf('x.toString'), 'application/octet-stream'); assert.equal(typeOf('a.JPG'), 'image/jpeg'); assert.equal(typeOf('a.png'), 'image/png');
});

test('what a picture is, for the routes, is what it is for the page (archive.js): the same answer for every kind of name', () => {
  const code = fs.readFileSync(new URL('../src/renderer/archive.js', import.meta.url), 'utf8'), body = code.slice(code.indexOf('const IMAGE_EXTENSION')).replace(/^export /gm, '');
  const { isArchiveImage } = new Function('fetch', 'File', 'Blob', 'Archive', 'unrarWasmUrl', body + '\nreturn { isArchiveImage };')(null, File, Blob, {}, '/x');
  const names = ['a.jpg', 'a.JPEG', 'dir/b.png', 'dir\\b.png', 'c.gif', 'd.webp', 'e.bmp', 'f.avif', 'g.txt', 'ComicInfo.xml', '__MACOSX/._a.jpg', '__macosx/a.jpg', 'x/__MACOSX/y.jpg', '._a.jpg', '.hidden.jpg', '.DS_Store', 'Thumbs.db', 'desktop.ini', 'noext', 'a.jpg.bak', 'folder/', '', 'sub/folder/0003.png'];
  for (const name of names) assert.equal(isPicture(name), isArchiveImage(name), JSON.stringify(name));
});

test('the list route judges the PICTURES: a stored ComicInfo.xml does not hide an archive none of whose pictures can be unpacked (415 + unsupported); some that cannot is counted (unreadable) for the page to decide; encrypted pictures are a password error whatever else is in the archive', async () => {
  const info = { name: 'ComicInfo.xml', data: Buffer.from('<ComicInfo/>'), method: 8 }, odd = n => ({ name: 'p' + n + '.jpg', data: jpegLike(n), method: 14, rawBody: Buffer.from('lzma') });
  const none = await routeSetup(write(buildZip([info, odd(1), odd(2)]))).web.call('/api/book/:id/zip-pages'); assert.equal(none.statusCode, 415); assert.equal(none.body.unsupported, true);
  const some = await routeSetup(write(buildZip([info, odd(1), { ...page(2) }, { ...page(3) }]))).web.call('/api/book/:id/zip-pages'); assert.equal(some.statusCode, 200); assert.equal(some.body.unreadable, 1); assert.equal(some.body.pages.length, 4);
  const locked = await routeSetup(write(buildZip([{ name: 'readme.txt', data: Buffer.from('hi'), method: 0 }, { ...page(1), flags: 1 }, { ...page(2), flags: 1 }]))).web.call('/api/book/:id/zip-pages'); assert.equal(locked.statusCode, 422); assert.equal(locked.body.code, 'password');
  const noPictures = await routeSetup(write(buildZip([{ name: 'a.txt', data: Buffer.from('hi'), method: 0 }, { name: 'b.txt', data: Buffer.from('ho'), method: 8 }]))).web.call('/api/book/:id/zip-pages'); assert.equal(noPictures.statusCode, 200); assert.equal(noPictures.body.pages.length, 2); assert.equal(noPictures.body.unreadable, 0);
});

test('a failure says which kind it is ({ code }) and its real reason goes to the log; a file that cannot be opened just now is a read failure (500), not "not a ZIP"', async () => {
  const bad = routeSetup(write(buildZip([{ ...page(1), crc: 7 }]))); const res = await bad.web.call('/api/book/:id/zip-page', { query: { i: '0' } });
  assert.equal(res.statusCode, 422); assert.equal(res.body.code, 'damaged'); assert.match(res.body.error, /damaged or incomplete/); assert.ok(bad.logs.some(line => /checksum/.test(line)), 'the reason is in the log: ' + JSON.stringify(bad.logs));
  const web = fakeWeb(), logs = []; registerZipRoutes({ web, bookById: id => ({ id, path: 'locked.cbz' }), client: { list: async () => ({ entries: [] }), read: async () => ({}) }, isZipFile: () => { const e = new Error('EBUSY: resource busy or locked, open ' + dir); e.code = 'EBUSY'; throw e; }, fsImpl: { existsSync: () => true, statSync: () => ({ size: 1, mtimeMs: 1 }) }, log: (...a) => logs.push(a.join(' ')) });
  const busy = await web.call('/api/book/:id/zip-pages'); assert.equal(busy.statusCode, 500); assert.equal(busy.body.error, 'This ZIP archive could not be read.'); assert.ok(!JSON.stringify(busy.body).includes(dir)); assert.ok(logs.some(line => /EBUSY/.test(line)));
});

test('the tag of a page changes with the size and the time of the file; without a size to go by there is no tag; "*" is not a tag', async () => {
  const file = path.join(dir, 'tagged.cbz'); fs.writeFileSync(file, buildZip(plain(2))); const { web } = routeSetup(file), first = await web.call('/api/book/:id/zip-page', { query: { i: '0' } });
  fs.writeFileSync(file, buildZip(plain(3))); const later = new Date(Date.now() + 7000); fs.utimesSync(file, later, later); const second = await web.call('/api/book/:id/zip-page', { query: { i: '0' } });
  assert.notEqual(first.headers.etag, second.headers.etag, 'the file changed, the tag changed');
  assert.equal((await web.call('/api/book/:id/zip-page', { query: { i: '0' }, headers: { 'if-none-match': first.headers.etag } })).statusCode, 200, 'the tag of the old file is not the tag of the new one');
  assert.equal((await web.call('/api/book/:id/zip-page', { query: { i: '0' }, headers: { 'if-none-match': '*' } })).statusCode, 200, '"*" is read normally');
  const web2 = fakeWeb(); registerZipRoutes({ web: web2, bookById: id => ({ id, path: file }), client: createZipService({ reader: createZipReader() }), isZipFile, fsImpl: { existsSync: () => true, statSync: () => { throw new Error('stat failed'); } }, log: () => {} });
  const noTag = await web2.call('/api/book/:id/zip-page', { query: { i: '0' } }); assert.equal(noTag.statusCode, 200); assert.equal(noTag.headers.etag, undefined, 'no tag');
});

// ------------------------------------------------------------------------------------------------ the wiring
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
test('main.cjs: the service and routes exist, the proxy to a connected library knows the two routes (with the query for a page), and closing Leaf lets go of the kept pages', () => {
  const main = read('../src/main/main.cjs');
  assert.ok(main.includes("const zipReader = require('./zip/zip-reader.cjs'), zipClient = require('./zip/zip-service.cjs').createZipService({ reader: zipReader.createZipReader() });"));
  assert.ok(main.includes("require('./zip/zip-routes.cjs').registerZipRoutes({ web, bookById, client: zipClient, isZipFile: zipReader.isZipFile, log: (...args) => console.warn(...args) });"));
  assert.ok(main.includes("'zip-pages': ['GET', 'HEAD'], 'zip-page': ['GET', 'HEAD']"));
  assert.ok(main.includes("kind === 'zip-pages' || kind === 'zip-page' || kind === 'audio-info' || kind === 'audio-track') return await hostConn.pipe(req, res, '/api/book/' + hostId + '/' + kind + (kind === 'cover' || kind === 'rar-page' || kind === 'zip-page' || kind === 'audio-track' ? query : '')"));
  assert.ok(main.includes('rarClient.close(); zipClient.close();'));
  assert.ok(main.indexOf('registerZipRoutes') < main.indexOf("web.get('/api/book/:id/file'"), 'registered before the book file route, like the RAR routes');
});
test('the README says how ZIP comics are read, and no longer says they are not covered', () => { const whole = read('../docs/DETAILS.md'), at = whole.indexOf('### ZIP comics'), readme = whole.slice(at, whole.indexOf('### RAR comics')); assert.ok(at > 0, '### ZIP comics'); assert.match(readme, /whatever the size of the archive/, 'in the ZIP section itself'); assert.match(readme, /an archive that is split over several files, whose pictures are compressed some other way, one of whose pages is bigger than 128 MB/, 'what the page\'s own engine still reads'); assert.match(readme, /a page at a time/); assert.match(readme, /\.cbz/); assert.doesNotMatch(readme, /ZIP comic \(\.cbz\) over 2 GB is not covered/); assert.doesNotMatch(readme, /a program in front of them/, 'what is claimed is what the routes can serve'); });

test('a page the reader would refuse (over the limit, or stored with two sizes that differ) is listed as unreadable, so that the page reads such an archive itself; the other pages stay readable, and the reader still refuses the page in its own words', async () => {
  const entries = [{ ...page(1, 700), name: 'a.jpg', method: 0 }, { name: 'big.jpg', data: jpegLike(2, 1500), method: 0 }, { name: 'odd.jpg', data: Buffer.alloc(10, 1), rawBody: Buffer.alloc(5, 1), method: 0 }, { ...page(4, 900), name: 'd.jpg' }], file = write(buildZip(entries));
  const reader = createZipReader({ maxPageBytes: 1000 }), listed = await reader.list(file);
  assert.deepEqual(listed.entries.map(entry => [entry.name, entry.readable]), [['a.jpg', true], ['big.jpg', false], ['odd.jpg', false], ['d.jpg', true]]);
  await assert.rejects(reader.read(file, 1), error => error.code === 'too-large'); await assert.rejects(reader.read(file, 2), error => error.code === 'damaged'); assert.equal((await reader.read(file, 0)).bytes.length, 700);
  const { web } = routeSetup(file, { client: createZipService({ reader }) }), res = await web.call('/api/book/:id/zip-pages'); assert.equal(res.statusCode, 200); assert.equal(res.body.unreadable, 2); assert.equal(res.body.pages.length, 4);
  const exact = write(buildZip([{ ...page(1, 1000), method: 0 }, { ...page(2, 1001), method: 0 }])); assert.deepEqual((await createZipReader({ maxPageBytes: 1000 }).list(exact)).entries.map(entry => entry.readable), [true, false], 'exactly the limit is still read');
  assert.ok((await createZipReader().list(file)).entries.every((entry, i) => entry.readable === (i !== 2)), 'with the ordinary limit only the page with two sizes is refused');
  // the unpacked size and the packed size are each looked at: a deflated page that is small packed and big unpacked (a flat picture), and one that claims a big packed size
  const flat = write(buildZip([{ name: 'flat.png', data: Buffer.alloc(1500, 9), method: 8 }, { name: 'padded.png', data: Buffer.alloc(10, 1), rawBody: Buffer.alloc(1500, 2), method: 8 }, { ...page(3, 400), name: 'fine.jpg' }]));
  const flatList = await createZipReader({ maxPageBytes: 1000 }).list(flat); assert.ok(flatList.entries[0].compressed < 100 && flatList.entries[0].size === 1500 && flatList.entries[1].compressed === 1500 && flatList.entries[1].size === 10, 'the archive is what the test says');
  assert.deepEqual(flatList.entries.map(entry => entry.readable), [false, false, true], 'too big when unpacked; too big when packed');
});
