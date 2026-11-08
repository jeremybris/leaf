// Run with: node --test
// The Convert readers on files that are damaged or made to cause harm, and on documents with parts that used to be lost: loops in a .doc's sector tables, ZIP files that unpack to far more than they say, a password-protected .docx,
// equations and text boxes, footnotes of several paragraphs, tables of a .doc (rows told apart by the paragraph properties of a real Word file, and worked out from the text alone), web pages and Word 2003 XML saved as .doc.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const { readDoc, readCompound, wordPieces, paragraphMarks, documentFromText, DocError } = require('../src/main/convert/doc-read.cjs');
const { readDocx, DocxError } = require('../src/main/convert/docx-read.cjs');
const { docText, blocksText } = require('../src/main/convert/docmodel.cjs');

// ---- helpers

// A ZIP file whose entries say whatever size the test wants: [{ name, data, declared?, method? }]; data is packed with deflate unless method is 0.
function zipWith(entries) {
  const parts = [], central = []; let offset = 0;
  for (const entry of entries) {
    const method = entry.method === undefined ? 8 : entry.method, packed = method === 8 ? zlib.deflateRawSync(entry.data) : entry.data, declared = entry.declared === undefined ? entry.data.length : entry.declared, name = Buffer.from(entry.name);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(method, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(declared, 22); local.writeUInt16LE(name.length, 26); name.copy(local, 30);
    const record = Buffer.alloc(46 + name.length);
    record.writeUInt32LE(0x02014b50, 0); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6); record.writeUInt16LE(method, 10); record.writeUInt32LE(packed.length, 20); record.writeUInt32LE(declared, 24); record.writeUInt16LE(name.length, 28); record.writeUInt32LE(offset, 42); name.copy(record, 46);
    central.push(record); parts.push(local, packed); offset += local.length + packed.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

// The biggest buffer that Buffer.concat was asked for while fn ran (a loop that is followed for millions of turns shows here).
function biggestConcat(fn) {
  const original = Buffer.concat; let biggest = 0;
  Buffer.concat = function (list, total) { biggest = Math.max(biggest, total !== undefined ? total : list.reduce((sum, item) => sum + item.length, 0)); return original.call(this, list, total); };
  try { fn(); } catch (error) { return { biggest, error }; } finally { Buffer.concat = original; }
  return { biggest, error: null };
}

const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const OLE_END = 0xfffffffe, OLE_FREE = 0xffffffff;
// The smallest compound file there is: a header, one directory sector (only the root entry) and one FAT sector. mutate({ header, directory, fat }) may change them.
function ole(shift, mutate) {
  const size = 1 << shift, header = Buffer.alloc(size, 0), directory = Buffer.alloc(size, 0), fat = Buffer.alloc(size, 0xff);
  OLE_SIGNATURE.copy(header); header.writeUInt16LE(shift, 30); header.writeUInt16LE(6, 32); header.writeUInt32LE(1, 44); header.writeUInt32LE(0, 48); header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(OLE_END, 60); header.writeUInt32LE(0, 64); header.writeUInt32LE(OLE_END, 68); header.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(OLE_FREE, 76 + i * 4);
  header.writeUInt32LE(1, 76);
  Buffer.from('Root Entry', 'utf16le').copy(directory, 0); directory.writeUInt16LE(22, 64); directory[66] = 5;
  fat.writeUInt32LE(0, 0); fat.writeUInt32LE(0xfffffffd, 4);
  if (mutate) mutate({ header, directory, fat });
  return Buffer.concat([header, directory, fat]);
}

// ---- #1: loops in the sector tables of a .doc

test('doc: sector chains that run in a circle (directory, DIFAT) are refused at once with a plain error and without piling up memory', () => {
  for (const shift of [9, 12, 16]) {
    const file = ole(shift), started = Date.now();
    const { biggest, error } = biggestConcat(() => readDoc(file));
    assert.ok(error instanceof DocError, 'shift ' + shift + ': ' + (error && error.message)); assert.match(error.message, /damaged/);
    assert.ok(Date.now() - started < 3000, 'quickly');
    assert.ok(biggest <= file.length, 'shift ' + shift + ': asked for ' + biggest + ' bytes from a file of ' + file.length);
  }
  // The list of FAT sectors itself runs in a circle, and claims 4 billion sectors.
  const loop = ole(9, ({ header, directory }) => { header.writeUInt32LE(0, 68); header.writeUInt32LE(0xffffffff, 72); directory.writeUInt32LE(0, 508); });
  const started = Date.now();
  assert.throws(() => readDoc(loop), error => error instanceof DocError && /damaged/.test(error.message)); assert.ok(Date.now() - started < 3000);
  // One FAT sector listed 109 times is read once.
  const twice = ole(9, ({ header }) => { for (let i = 0; i < 109; i++) header.writeUInt32LE(1, 76 + i * 4); header.writeUInt32LE(109, 44); });
  assert.throws(() => readDoc(twice), DocError);
});

// A compound file with real streams, built like Word's (the same builder as in convert-rtf-doc.test.mjs, shortened).
function compound(streams) {
  const SECTOR = 512, MINI = 64, FREE = 0xffffffff, END = 0xfffffffe, FATSECT = 0xfffffffd;
  const entries = []; let miniStreamData = [], miniFat = [];
  const sectors = [];
  const place = data => { const start = sectors.length; const count = Math.max(1, Math.ceil(data.length / SECTOR)); for (let i = 0; i < count; i++) sectors.push({ data: data.subarray(i * SECTOR, (i + 1) * SECTOR), next: i === count - 1 ? END : sectors.length + 1 }); return start; };
  const miniPlace = data => { const start = miniFat.length; const count = Math.max(1, Math.ceil(data.length / MINI)); for (let i = 0; i < count; i++) { miniStreamData.push(Buffer.concat([data.subarray(i * MINI, (i + 1) * MINI), Buffer.alloc(MINI)]).subarray(0, MINI)); miniFat.push(i === count - 1 ? END : miniFat.length + 1); } return start; };
  for (const [name, data] of streams) { if (data.length < 4096) entries.push({ name, size: data.length, start: miniPlace(data) }); else entries.push({ name, size: data.length, start: place(data) }); }
  const miniStream = Buffer.concat(miniStreamData); let rootStart = END; if (miniStream.length) rootStart = place(miniStream);
  let miniFatStart = END, miniFatCount = 0; if (miniFat.length) { const raw = Buffer.alloc(Math.ceil(miniFat.length * 4 / SECTOR) * SECTOR, 0xff); miniFat.forEach((v, i) => raw.writeUInt32LE(v, i * 4)); miniFatStart = place(raw); miniFatCount = raw.length / SECTOR; }
  const dirEntries = [{ name: 'Root Entry', type: 5, start: rootStart, size: miniStream.length }, ...entries.map(e => ({ ...e, type: 2 }))];
  const dir = Buffer.alloc(Math.ceil(dirEntries.length / 4) * 512); dirEntries.forEach((e, i) => { const at = i * 128, name = Buffer.from(e.name, 'utf16le'); name.copy(dir, at); dir.writeUInt16LE(name.length + 2, at + 64); dir[at + 66] = e.type; dir[at + 67] = 1; dir.writeUInt32LE(FREE, at + 68); dir.writeUInt32LE(FREE, at + 72); dir.writeUInt32LE(FREE, at + 76); dir.writeUInt32LE(e.start, at + 116); dir.writeBigUInt64LE(BigInt(e.size), at + 120); });
  const dirStart = place(dir);
  const fatSectors = Math.ceil((sectors.length + 1) / 127); const fatIndex = sectors.length; for (let i = 0; i < fatSectors; i++) sectors.push({ data: Buffer.alloc(0), next: FATSECT });
  const fat = Buffer.alloc(fatSectors * SECTOR, 0xff); sectors.forEach((s, i) => fat.writeUInt32LE(s.next, i * 4));
  const header = Buffer.alloc(512); OLE_SIGNATURE.copy(header); header.writeUInt16LE(0x3e, 24); header.writeUInt16LE(3, 26); header.writeUInt16LE(0xfffe, 28); header.writeUInt16LE(9, 30); header.writeUInt16LE(6, 32);
  header.writeUInt32LE(fatSectors, 44); header.writeUInt32LE(dirStart, 48); header.writeUInt32LE(4096, 56); header.writeUInt32LE(miniFatStart, 60); header.writeUInt32LE(miniFatCount, 64); header.writeUInt32LE(END, 68); header.writeUInt32LE(0, 72);
  for (let i = 0; i < 109; i++) header.writeUInt32LE(i < fatSectors ? fatIndex + i : FREE, 76 + i * 4);
  const body = Buffer.concat(sectors.map((s, i) => (i >= fatIndex ? fat.subarray((i - fatIndex) * SECTOR, (i - fatIndex + 1) * SECTOR) : Buffer.concat([s.data, Buffer.alloc(SECTOR)]).subarray(0, SECTOR))));
  return Buffer.concat([header, body]);
}
// Where a stream of a compound file starts, read from the directory of the file.
function startOf(file, name) {
  const dir = (file.readUInt32LE(48) + 1) * 512;
  for (let at = dir; at + 128 <= file.length; at += 128) if (file.toString('utf16le', at, at + file.readUInt16LE(at + 64) - 2) === name) return file.readUInt32LE(at + 116);
  throw new Error('no ' + name);
}

test('doc: a stream whose chain of sectors, or of small sectors, runs in a circle is refused, and streams that share sectors do not add up to more than the file', () => {
  const clean = compound([['Big', Buffer.alloc(10000, 7)], ['Small', Buffer.alloc(200, 9)]]);
  assert.equal(readCompound(clean).get('Big').length, 10000);
  // The first sector of Big follows itself.
  const fatAt = (file, sector) => (file.readUInt32LE(76) + 1) * 512 + sector * 4;
  const bigLoop = Buffer.from(clean); const bigStart = startOf(bigLoop, 'Big'); bigLoop.writeUInt32LE(bigStart, fatAt(bigLoop, bigStart));
  let result = biggestConcat(() => readCompound(bigLoop)); assert.ok(result.error instanceof DocError && /circle/.test(result.error.message), String(result.error)); assert.ok(result.biggest <= bigLoop.length);
  // The first small sector of Small follows itself.
  const smallLoop = Buffer.from(clean); const smallStart = startOf(smallLoop, 'Small'), miniFat = (smallLoop.readUInt32LE(60) + 1) * 512; smallLoop.writeUInt32LE(smallStart, miniFat + smallStart * 4);
  result = biggestConcat(() => readCompound(smallLoop)); assert.ok(result.error instanceof DocError && /circle/.test(result.error.message), String(result.error));
  // Many streams that all claim the same big chain: refused before they fill the memory.
  const names = Array.from({ length: 300 }, (_, i) => 'S' + i);
  const shared = compound([['Big', Buffer.alloc(200000, 1)], ...names.map(name => [name, Buffer.alloc(5000, 2)])]);
  const dir = (shared.readUInt32LE(48) + 1) * 512, bigAt = startOf(shared, 'Big');
  for (let at = dir; at < dir + Math.ceil(302 / 4) * 512; at += 128) if (shared[at + 66] === 2) { shared.writeUInt32LE(bigAt, at + 116); shared.writeBigUInt64LE(200000n, at + 120); }
  result = biggestConcat(() => readCompound(shared));
  assert.ok(result.error instanceof DocError && /overlap/.test(result.error.message), String(result.error)); assert.ok(result.biggest <= 200000 + 512);
});

// ---- #2, #19: ZIP files that unpack to more than they say

test('zip: a file that unpacks to more than its declared size is refused (the unpacking stops at the declared size), also through a .docx', () => {
  const bomb = zipWith([{ name: 'word/document.xml', data: Buffer.alloc(8_000_000, 32), declared: 100 }]);
  assert.ok(bomb.length < 20000, 'a small file');
  const zip = zipio.readZip(bomb);
  assert.throws(() => zip.read('word/document.xml'), error => error instanceof zipio.ZipError && /far larger than it says/.test(error.message));
  assert.throws(() => readDocx(zipWith([{ name: '[Content_Types].xml', data: Buffer.from('<Types/>') }, { name: 'word/document.xml', data: Buffer.alloc(8_000_000, 32), declared: 10 }])), zipio.ZipError);
  // One byte more than it says is already too much; exactly what it says is read.
  const data = Buffer.alloc(5000, 65);
  assert.throws(() => zipio.readZip(zipWith([{ name: 'a', data, declared: 4999 }])).read('a'), zipio.ZipError);
  assert.equal(zipio.readZip(zipWith([{ name: 'a', data, declared: 5000 }])).read('a').length, 5000);
});

test('zip: the limit per file and the budget per archive hold; a declared size that deflate could not make is not believed (the limit is the cap); honest archives read as before', () => {
  const data = Buffer.alloc(300_000, 1);
  const honest = zipWith([{ name: 'a.bin', data }]);
  assert.throws(() => zipio.readZip(honest, { maxEntryBytes: 100_000 }).read('a.bin'), error => error instanceof zipio.ZipError && /too big/.test(error.message));
  assert.equal(zipio.readZip(honest).read('a.bin').length, 300_000);
  // A header that claims nearly 4 GB for 300 KB of data (deflate shrinks at most about 1000 times) is not a limit: the cap is.
  const liar = zipWith([{ name: 'a.bin', data, declared: 0xfffffff0 }]);
  assert.equal(zipio.readZip(liar).read('a.bin').length, 300_000);
  assert.throws(() => zipio.readZip(liar, { maxEntryBytes: 100_000 }).read('a.bin'), zipio.ZipError);
  // The budget of one archive: two files of 600 bytes with 1000 allowed. A file read again is not counted again.
  const two = zipio.readZip(zipWith([{ name: 'a', data: Buffer.alloc(600, 1) }, { name: 'b', data: Buffer.alloc(600, 2) }, { name: 'c', data: Buffer.alloc(600, 3), method: 0 }]), { maxTotalBytes: 1000 });
  assert.equal(two.read('a').length, 600); assert.throws(() => two.read('b'), zipio.ZipError); assert.equal(two.read('a').length, 600, 'again, not counted again'); assert.throws(() => two.read('c'), zipio.ZipError, 'stored files count too');
  // Empty files (packed to 2 bytes) and the API that other modules rely on.
  assert.equal(zipio.readZip(zipWith([{ name: 'empty', data: Buffer.alloc(0), declared: 0 }])).read('empty').length, 0);
  const built = zipio.readZip(zipio.buildZip([{ name: 'mimetype', data: 'application/epub+zip', store: true }, { name: 'x/y.txt', data: 'hello '.repeat(1000) }]));
  assert.deepEqual(built.names, ['mimetype', 'x/y.txt']); assert.equal(built.read('x/y.txt').toString(), 'hello '.repeat(1000)); assert.equal(built.size('x/y.txt'), 6000); assert.equal(typeof zipio.crc32, 'function'); assert.equal(typeof zipio.ZipFileWriter, 'function');
});

// ---- #33: a password-protected .docx

test('docx: a password-protected .docx (an OLE2 compound file, not a ZIP) says so, and any other compound file is not taken for a Word package', () => {
  const encrypted = Buffer.concat([OLE_SIGNATURE, Buffer.alloc(504), Buffer.from('EncryptionInfo', 'utf16le'), Buffer.alloc(40), Buffer.from('EncryptedPackage', 'utf16le'), Buffer.alloc(64)]);
  assert.throws(() => readDocx(encrypted), error => error instanceof DocxError && /protected by a password/.test(error.message));
  assert.throws(() => readDocx(Buffer.concat([OLE_SIGNATURE, Buffer.alloc(600)])), error => error instanceof DocxError && /not a plain Word document/.test(error.message) && /password/.test(error.message));
  assert.throws(() => readDocx(Buffer.from('just text, not a ZIP file at all')), zipio.ZipError);
});

// ---- #35: equations and text boxes

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const ROOT_RELS = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
const docx = (body, extra = []) => zipio.buildZip([{ name: '[Content_Types].xml', data: '<Types/>' }, { name: '_rels/.rels', data: ROOT_RELS }, { name: 'word/document.xml', data: `<w:document ${NS}><w:body>${body}</w:body></w:document>` }, ...extra]);
const t = text => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (inner, properties = '') => `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ''}${inner}</w:p>`;
const mt = text => `<m:r><m:t>${text}</m:t></m:r>`;
const paragraphsOf = doc => doc.sections.flatMap(section => section.blocks).filter(block => block.t === 'para' || block.t === 'heading').map(block => block.runs.map(run => run.text || '').join(''));

test('docx: equations are kept as plain text (inline, display, fractions, powers, roots, sums, brackets) and the user is told', () => {
  const inline = p(t('Math: ') + `<m:oMath><m:f><m:num>${mt('a')}</m:num><m:den>${mt('b')}</m:den></m:f>${mt('+x')}<m:sSup><m:e>${mt('y')}</m:e><m:sup>${mt('2')}</m:sup></m:sSup></m:oMath>` + t(' after'));
  const display = `<m:oMathPara><m:oMath>${mt('E=mc')}<m:sSup><m:e>${mt('')}</m:e><m:sup>${mt('2')}</m:sup></m:sSup></m:oMath></m:oMathPara>`;
  const inPara = p(`<m:oMathPara><m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${mt('x+1')}</m:e></m:rad></m:oMath></m:oMathPara>`);
  const sum = p(`<m:oMath><m:nary><m:naryPr><m:chr m:val="${String.fromCharCode(0x2211)}"/></m:naryPr><m:sub>${mt('i=1')}</m:sub><m:sup>${mt('n')}</m:sup><m:e>${mt('i')}</m:e></m:nary><m:d><m:e>${mt('a')}</m:e><m:e>${mt('b')}</m:e></m:d></m:oMath>`);
  const doc = readDocx(docx(inline + display + inPara + sum + p(t('Plain'))));
  const lines = paragraphsOf(doc);
  assert.equal(lines[0], 'Math: a/b+xy^2 after'); assert.equal(lines[1], 'E=mc^2'); assert.equal(lines[2], String.fromCharCode(0x221a) + '(x+1)');
  assert.equal(lines[3], String.fromCharCode(0x2211) + '_(i=1)^n i(a|b)'); assert.equal(lines[4], 'Plain');
  assert.equal(doc.sections[0].blocks[1].align, 'center', 'a display equation between paragraphs is centred');
  assert.ok(doc.notes.some(note => /4 equations were turned into plain text/.test(note)), JSON.stringify(doc.notes));
  assert.deepEqual(readDocx(docx(p(t('No math')))).notes || [], [], 'no note when nothing was changed');
});

test('docx: the paragraphs of text boxes (shape and VML, one copy of each) follow the paragraph they are anchored in, also in lists and table cells, and the user is told', () => {
  const box = (content, fallback) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="100" cy="100"/><wp:docPr id="1" name="TB"/><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>${content}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${fallback}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
  const vmlOnly = `<w:r><w:pict><v:shape><v:textbox><w:txbxContent>${p(t('VML_ONLY'))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
  const numbering = `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
  const body = p(t('Before ') + box(p(t('BOX_ONE_A')) + p(t('BOX_ONE_B')), p(t('BOX_FALLBACK'))) + t(' after')) + p(vmlOnly)
    + p(t('Item') + box(p(t('BOX_IN_ITEM')), p(t('x'))), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') + p(t('Item two'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
    + `<w:tbl><w:tr><w:tc>${p(t('Cell ') + box(p(t('BOX_IN_CELL')), p(t('x'))))}</w:tc></w:tr></w:tbl>` + p(t('Last'));
  const doc = readDocx(docx(body, [{ name: 'word/numbering.xml', data: numbering }, { name: 'word/_rels/document.xml.rels', data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>' }]));
  const text = docText(doc);
  assert.ok(!text.includes('BOX_FALLBACK'), 'the second copy of a box is not read'); assert.equal(text.split('VML_ONLY').length, 2);
  const blocks = doc.sections[0].blocks;
  assert.deepEqual(blocksText(blocks.slice(0, 4)), ['Before  after', 'BOX_ONE_A', 'BOX_ONE_B', 'VML_ONLY'], 'after the paragraph that anchors the box');
  const list = blocks.find(block => block.t === 'list'); assert.deepEqual(blocksText(list.items[0].blocks), ['Item', 'BOX_IN_ITEM'], 'the box stays with its list item'); assert.deepEqual(blocksText(list.items[1].blocks), ['Item two']);
  const table = blocks.find(block => block.t === 'table'); assert.deepEqual(blocksText(table.rows[0][0].blocks), ['Cell', 'BOX_IN_CELL']);
  assert.equal(blocks.at(-1).runs[0].text, 'Last');
  assert.ok(doc.notes.some(note => /4 text boxes were moved into the text/.test(note)), JSON.stringify(doc.notes));
});

test('docx: pictures that cannot be kept and charts are counted in the notes instead of vanishing silently', () => {
  const rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="x/image" Target="media/image1.emf"/></Relationships>';
  const emf = `<w:r><w:drawing><wp:inline><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><a:blip r:embed="rId7"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const chart = `<w:r><w:drawing><wp:inline><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId8"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const doc = readDocx(docx(p(t('Text') + emf + chart), [{ name: 'word/_rels/document.xml.rels', data: rels }, { name: 'word/media/image1.emf', data: Buffer.alloc(100, 1) }]));
  assert.ok(doc.notes.some(note => /One picture could not be kept/.test(note)), JSON.stringify(doc.notes)); assert.ok(doc.notes.some(note => /One chart or diagram could not be kept/.test(note)));
  assert.equal(docText(doc), 'Text');
});

// ---- #27: footnotes and endnotes

test('docx: footnotes and endnotes keep every paragraph (and a first block that is not a paragraph), numbered in order, and stand at the end of the section they belong to', () => {
  const heading = text => p(t(text), '<w:pStyle w:val="Heading1"/>');
  const ref = '<w:r><w:footnoteRef/></w:r>';
  const styles = `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`;
  const body = heading('Chapter 1') + p(t('One') + '<w:r><w:footnoteReference w:id="2"/></w:r>' + t(' and') + '<w:r><w:endnoteReference w:id="3"/></w:r>') + heading('Chapter 2') + p(t('Two') + '<w:r><w:footnoteReference w:id="4"/></w:r>') + heading('Chapter 3') + p(t('Three'));
  const footnotes = `<w:footnotes ${NS}><w:footnote w:type="separator" w:id="0"><w:p/></w:footnote><w:footnote w:id="2">${p(ref + t(' First note paragraph.'))}${p(t('SECOND note paragraph.'))}</w:footnote>`
    + `<w:footnote w:id="4"><w:tbl><w:tr><w:tc>${p(t('in a table'))}</w:tc></w:tr></w:tbl>${p(t('after the table'))}</w:footnote></w:footnotes>`;
  const endnotes = `<w:endnotes ${NS}><w:endnote w:id="3">${p('<w:r><w:endnoteRef/></w:r>' + t(' The endnote.') + '<w:r><w:footnoteReference w:id="2"/></w:r>')}</w:endnote></w:endnotes>`;
  const doc = readDocx(docx(body, [{ name: 'word/styles.xml', data: styles }, { name: 'word/footnotes.xml', data: footnotes }, { name: 'word/endnotes.xml', data: endnotes }]));
  assert.deepEqual(doc.sections.map(section => section.title), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
  const lines = section => blocksText(section.blocks);
  assert.deepEqual(lines(doc.sections[0]), ['Chapter 1', 'One[1] and[2]', '1. First note paragraph.', 'SECOND note paragraph.', '2. The endnote.'], 'both notes of chapter 1 at its end, every paragraph of the first');
  assert.deepEqual(lines(doc.sections[1]), ['Chapter 2', 'Two[3]', '3.', 'in a table', 'after the table'], 'a note that starts with a table gets its number on a line of its own');
  assert.deepEqual(lines(doc.sections[2]), ['Chapter 3', 'Three'], 'a section without notes gets none');
  assert.equal(doc.sections[0].blocks.filter(block => block.t === 'rule').length, 1); assert.equal(doc.sections[2].blocks.filter(block => block.t === 'rule').length, 0);
  assert.ok(doc.sections[1].blocks.some(block => block.t === 'table'), 'a table in a note is kept');
});

// ---- #24: tables of a .doc

const BEL = String.fromCharCode(7);
const rowsOf = (raw, marks) => { const found = []; for (const section of documentFromText(raw, marks).sections) for (const block of section.blocks) found.push(block.t === 'table' ? block.rows.map(row => row.map(cell => blocksText(cell.blocks).join('|'))) : block.runs.map(run => run.text).join('')); return found; };
const A = BEL;

test('doc tables from the text alone: an empty last cell in the first row, rows with merged (missing) cells, an empty first cell, two tables and a table at the end', () => {
  assert.deepEqual(rowsOf(`A${A}${A}${A}C${A}D${A}${A}\r`), [[['A', ''], ['C', 'D']]]);
  assert.deepEqual(rowsOf(`A${A}B${A}${A}C${A}D${A}${A}\r`), [[['A', 'B'], ['C', 'D']]], 'a plain grid is still a plain grid');
  assert.deepEqual(rowsOf(`A${A}B${A}C${A}${A}D${A}E${A}${A}F${A}G${A}H${A}${A}\r`), [[['A', 'B', 'C'], ['D', 'E'], ['F', 'G', 'H']]], 'merged cells');
  assert.deepEqual(rowsOf(`${A}B${A}${A}C${A}D${A}${A}\r`), [[['', 'B'], ['C', 'D']]]);
  assert.deepEqual(rowsOf(`A${A}B${A}${A}${A}D${A}E${A}F${A}${A}\r`), [[['A', 'B', ''], ['D', 'E', 'F']]], 'three columns, the first row ends in an empty cell');
  assert.deepEqual(rowsOf(`Cell A${A}Cell B${A}${A}Cell C${A}${A}${A}Last\r`), [[['Cell A', 'Cell B'], ['Cell C', '']], 'Last']);
  assert.deepEqual(rowsOf(`One${A}${A}\rBetween\rTwo${A}${A}\rEnd\r`), [[['One']], 'Between', [['Two']], 'End'], 'paragraphs between tables');
  assert.deepEqual(rowsOf(`Before\rX${A}Y${A}${A}`), ['Before', [['X', 'Y']]], 'a table at the very end');
  assert.deepEqual(rowsOf(`P\rQ${A}x\ry${A}${A}\r`), ['P', [['Q', 'x|y']]], 'a cell of two paragraphs inside a row');
});

// A real Word document (saved by Word 16 as .doc): three tables - 2x2 whose first row ends in an empty cell; 3x3 with two cells of the second row merged (one of them has two paragraphs); 2x3 with an empty first cell, a first cell of two paragraphs in the
// second row, and an empty last cell. Raw-deflated, base64.
const WORD_TABLES = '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';
const wordTables = () => zlib.inflateRawSync(Buffer.from(WORD_TABLES, 'base64'));
// How many marks of each kind the paragraph properties of a file give (null when they cannot be used and the rows have to be guessed): [outside a table, cell marks, row marks, paragraph marks in cells, marks of inner tables].
const markCounts = file => { const marks = paragraphMarks(wordPieces(readCompound(file))); return marks && [1, 2, 3, 4, 5].map(kind => marks.filter(mark => mark === kind).length); };
const tablesOf = doc => doc.sections.flatMap(section => section.blocks).map(block => (block.t === 'table' ? block.rows.map(row => row.map(cell => blocksText(cell.blocks).join('|'))) : block.runs.map(run => run.text).join('')));

test('doc tables of a real Word file: rows, empty cells, merged cells and multi-paragraph cells come out right because the paragraph properties say which marks end a row', () => {
  const doc = readDoc(wordTables());
  assert.deepEqual(markCounts(wordTables()), [5, 18, 7, 2, 0], 'the rows come from the paragraph properties, not from a guess');
  assert.deepEqual(tablesOf(doc), ['Before table', [['A', ''], ['C', 'D']], 'Between tables', [['a1', 'b1', 'c1'], ['a2', 'b2|c2'], ['a3', 'b3', 'c3']], 'After tables', [['', 'y', 'z'], ['p1|p2', 'q', '']], 'The end']);
});

// A real Word document too: a table with another table in its second cell (Word writes the marks of the inner table as paragraph marks).
const WORD_NESTED = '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';

test('doc tables of a real Word file with a table inside a cell: the inner table is read as paragraphs of the cell', () => {
  const doc = readDoc(zlib.inflateRawSync(Buffer.from(WORD_NESTED, 'base64')));
  assert.deepEqual(markCounts(zlib.inflateRawSync(Buffer.from(WORD_NESTED, 'base64'))), [3, 4, 2, 0, 6]);
  assert.deepEqual(tablesOf(doc), ['Start', [['outer11', 'in11|in12|in21'], ['outer21', 'outer22']], 'End']);
});

// A real Word document too: a table of 40 columns and 3 rows, the cell at the end of the second row empty. The paragraph properties of its row marks are too many for a page and are kept in the Data stream.
const WORD_WIDE = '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';

test('doc tables of a real Word file with a wide table: the row marks whose properties are in the Data stream are found', () => {
  const doc = readDoc(zlib.inflateRawSync(Buffer.from(WORD_WIDE, 'base64'))), found = tablesOf(doc);
  assert.deepEqual(markCounts(zlib.inflateRawSync(Buffer.from(WORD_WIDE, 'base64'))), [3, 120, 3, 0, 0], 'three row marks found, although their properties are in the Data stream');
  assert.deepEqual(found.length, 3); assert.deepEqual(found[0], 'Wide'); assert.equal(found[2], 'After wide');
  const expected = [1, 2, 3].map(row => Array.from({ length: 40 }, (_, column) => (row === 2 && column === 39 ? '' : 'w' + row + '_' + (column + 1))));
  assert.deepEqual(found[1], expected);
});

test('doc tables when the paragraph properties are missing or unusable: the rows are worked out from the text (a table that starts a row with two paragraphs is the one thing it cannot know)', () => {
  const streams = readCompound(wordTables());
  const broken = mutate => { const copy = new Map([...streams].map(([name, data]) => [name, Buffer.from(data)])); mutate(copy.get('WordDocument'), copy.get('1Table') || copy.get('0Table')); return compound([...copy]); };
  const word = streams.get('WordDocument'), csw = word.readUInt16LE(32), cslw = word.readUInt16LE(32 + 2 + csw * 2), blob = 32 + 2 + csw * 2 + 2 + cslw * 4 + 2;
  const mutations = [
    // no paragraph properties at all
    fib => fib.writeUInt32LE(0, blob + 13 * 8 + 4),
    // the list of them lies outside the table stream
    fib => fib.writeUInt32LE(0x7fffffff, blob + 13 * 8),
    // the first page of them says it has no entries, so the text is not covered
    (fib, table) => { const first = table.readUInt32LE(fib.readUInt32LE(blob + 13 * 8) + (((fib.readUInt32LE(blob + 13 * 8 + 4) - 4) / 8) + 1) * 4) & 0x3fffff; fib[first * 512 + 511] = 0; },
  ];
  for (const mutate of mutations) {
    const found = tablesOf(readDoc(broken(mutate)));
    assert.deepEqual(found[1], [['A', ''], ['C', 'D']]); assert.deepEqual(found[3], [['a1', 'b1', 'c1'], ['a2', 'b2|c2'], ['a3', 'b3', 'c3']]);
  }
  assert.deepEqual(tablesOf(readDoc(broken(() => {}))), tablesOf(readDoc(wordTables())), 'the rebuilt file reads like the original');
});

// ---- #25: web pages and Word 2003 XML saved as .doc

test('doc that is a web page: a byte order mark, UTF-16, the charset the page names, Windows-1252 without a name, text outside paragraphs, line breaks, cells', () => {
  const e = String.fromCharCode(0xe9);
  const page = inner => `<html><head><title>T</title><style>p{color:red}</style></head><body>${inner}</body></html>`;
  assert.equal(docText(readDoc(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(page('<p>caf' + e + '</p>'))]))), 'caf' + e, 'UTF-8 with a byte order mark');
  assert.equal(docText(readDoc(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(page('<p>caf' + e + '</p>'), 'utf16le')]))), 'caf' + e, 'UTF-16');
  assert.equal(docText(readDoc(Buffer.concat([Buffer.from('<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1252"></head><body><p>caf'), Buffer.from([0xe9]), Buffer.from(' na'), Buffer.from([0xef]), Buffer.from('ve</p></body></html>')]))), 'caf' + e + ' na' + String.fromCharCode(0xef) + 've', 'the charset the page names');
  assert.equal(docText(readDoc(Buffer.concat([Buffer.from('<html><body><p>caf'), Buffer.from([0xe9]), Buffer.from('</p></body></html>')]))), 'caf' + e, 'bytes that are not UTF-8 are Windows-1252');
  assert.equal(docText(readDoc(Buffer.from(page('<p>caf' + e + '</p>')))), 'caf' + e, 'UTF-8 without a mark');
  assert.deepEqual(docText(readDoc(Buffer.from(page('Loose text<br>more<div>inside <b>bold</b> and<p>para</p>tail</div><table><tr><td>A</td><th>B</th></tr></table>')))).split('\n'), ['Loose text', 'more', 'inside bold and', 'para', 'tail', 'A', 'B']);
  assert.ok(!docText(readDoc(Buffer.from(page('<p>Text</p>')))).includes('color'), 'style sheets are not text');
  assert.equal(docText(readDoc(Buffer.concat([Buffer.from('<meta charset="windows-1252"><table><tr><td>caf'), Buffer.from([0xe9]), Buffer.from('</td></tr></table>')]))), 'caf' + e, 'a page that does not begin with <html>');
  assert.equal(docText(readDoc(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{\\rtf1\\ansi Hello\\par}')]))), 'Hello', 'RTF after a byte order mark');
  assert.throws(() => readDoc(Buffer.from('<html><body></body></html>')), error => error instanceof DocError && /no text/.test(error.message));
});

test('doc that is Word 2003 XML: the text of w:t in paragraphs, tables, headings by style, the title and author', () => {
  const xmlDoc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><?mso-application progid="Word.Document"?><w:wordDocument xmlns:w="http://schemas.microsoft.com/office/word/2003/wordml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:wx="http://schemas.microsoft.com/office/word/2003/auxHint">'
    + '<o:DocumentProperties><o:Title>Doc Title</o:Title><o:Author>Ann</o:Author></o:DocumentProperties><w:body><wx:sect><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t xml:space="preserve">Hello </w:t></w:r><w:r><w:tab/><w:t>world</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>c1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>c2</w:t></w:r></w:p></w:tc></w:tr></w:tbl></wx:sect></w:body></w:wordDocument>';
  const doc = readDoc(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(xmlDoc)]));
  assert.equal(doc.meta.title, 'Doc Title'); assert.deepEqual(doc.meta.authors, ['Ann']);
  const blocks = doc.sections[0].blocks;
  assert.equal(blocks[0].t, 'heading'); assert.equal(blocks[0].level, 1); assert.deepEqual(blocksText(blocks), ['Chapter', 'Hello world', 'c1\tc2']); assert.equal(blocks[2].t, 'table');
  // A Word web page (with the w: names inside comments and an xml island) is a web page, not Word XML.
  const wordHtml = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]--></head><body><p class=MsoNormal>Hello <o:p></o:p>word</p></body></html>';
  assert.equal(docText(readDoc(Buffer.from(wordHtml))), 'Hello word');
});
