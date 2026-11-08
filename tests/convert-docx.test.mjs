// Run with: node --test
// Word documents (.docx): written from the common model and read back; read from a hand-made Word-style package (styles, numbering, footnotes, links, tracked changes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import zlib from 'node:zlib';
const require = createRequire(import.meta.url);
const zipio = require('../src/main/convert/zip.cjs');
const xml = require('../src/main/convert/xml.cjs');
const { readDocx } = require('../src/main/convert/docx-read.cjs');
const { writeDocx } = require('../src/main/convert/docx-write.cjs');
const { writeEpub } = require('../src/main/convert/epub-write.cjs');
const { readEpub } = require('../src/main/convert/epub-read.cjs');
const { emptyDoc, docText, blocksText } = require('../src/main/convert/docmodel.cjs');

const png = () => {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zipio.crc32(body), 8 + data.length); return out; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(40, 0); ihdr.writeUInt32BE(30, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(40 * 3, 200)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(30).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};
const P = (...runs) => ({ t: 'para', runs: runs.map(r => (typeof r === 'string' ? { text: r } : r)) });
const sample = () => {
  const doc = emptyDoc(); doc.meta = { title: 'Docx Test', authors: ['Ann Author'], language: 'en-US', description: 'About it' };
  doc.resources.set('pic', { type: 'image/png', data: png() });
  doc.sections.push({ id: 's0', title: 'Intro', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Intro' }] },
    P('Plain ', { text: 'bold', b: true }, ' ', { text: 'italic', i: true }, ' ', { text: 'under', u: true }, ' ', { text: 'strike', s: true }, ' x', { text: '2', sup: true }, ' H', { text: '2', sub: true }, 'O ', { text: 'code()', code: true }, ' ', { text: 'a link', href: 'https://example.com/a?b=1&c=2' }, '.'),
    { t: 'list', ordered: false, items: [{ blocks: [P('bullet one'), { t: 'list', ordered: false, items: [{ blocks: [P('nested bullet')] }] }] }, { blocks: [P('bullet two')] }] },
    { t: 'list', ordered: true, items: [{ blocks: [P('step one')] }, { blocks: [P('step two'), { t: 'list', ordered: true, items: [{ blocks: [P('sub step')] }] }] }] },
    { t: 'quote', blocks: [P('A quotation.')] },
    { t: 'image', key: 'pic', alt: 'grey box' },
    { t: 'rule' },
  ] }, { id: 's1', title: 'Data', blocks: [
    { t: 'heading', level: 1, runs: [{ text: 'Data' }] }, { t: 'heading', level: 2, runs: [{ text: 'A table' }] },
    { t: 'table', rows: [[{ blocks: [P('Name')], header: true }, { blocks: [P('Value')], header: true }], [{ blocks: [P('alpha')] }, { blocks: [P('1'), P('second paragraph')] }], [{ blocks: [P('wide cell')], colspan: 2 }]] },
    P('After the table.'), { t: 'para', runs: [{ text: 'let x = 1;', code: true }], code: true },
  ] });
  return doc;
};

test('docx: a model is written as a Word package (all parts, content types, styles, numbering, relationships, pictures) of well-formed XML', () => {
  const data = writeDocx(sample()), zip = zipio.readZip(data);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/numbering.xml', 'word/settings.xml', 'docProps/core.xml', 'docProps/app.xml', 'word/media/image1.png']) assert.ok(zip.has(name), name);
  for (const name of zip.names.filter(n => /\.(xml|rels)$/.test(n))) { const tree = xml.parse(zip.read(name).toString()); assert.ok(tree.children.length, name); }
  const types = zip.read('[Content_Types].xml').toString(); assert.match(types, /Extension="png" ContentType="image\/png"/); assert.match(types, /\/word\/document\.xml/);
  const rels = zip.read('word/_rels/document.xml.rels').toString(); assert.match(rels, /Target="media\/image1\.png"/); assert.match(rels, /Target="https:\/\/example\.com\/a\?b=1&amp;c=2" TargetMode="External"/);
  const body = zip.read('word/document.xml').toString(); assert.match(body, /<w:pStyle w:val="Heading1"\/>/); assert.match(body, /<w:numId w:val="2"\/>/); assert.match(body, /<w:gridSpan w:val="2"\/>/); assert.match(body, /<w:tblHeader\/>/); assert.match(body, /<pic:pic>/);
  assert.ok(/<\/w:tbl><w:p\/>/.test(body), 'a paragraph follows every table'); assert.ok(body.trimEnd().endsWith('</w:sectPr></w:body></w:document>'));
  assert.equal((zip.read('word/numbering.xml').toString().match(/<w:num /g) || []).length, 3, 'one bullet numbering and one per numbered list');
  assert.match(zip.read('docProps/core.xml').toString(), /<dc:title>Docx Test<\/dc:title>/);
});

test('docx: what is written is read back: headings, styles, links, nested lists, quote, picture, table (header, span), code, and the sections', () => {
  const back = readDocx(writeDocx(sample()));
  assert.equal(back.meta.title, 'Docx Test'); assert.deepEqual(back.meta.authors, ['Ann Author']); assert.equal(back.meta.language, 'en-US');
  assert.deepEqual(back.sections.map(s => s.title), ['Intro', 'Data'], 'cut at the level-1 headings');
  const text = docText(back); for (const part of ['Plain bold italic under strike x2 H2O code() a link.', 'bullet one', 'nested bullet', 'bullet two', 'step one', 'step two', 'sub step', 'A quotation.', 'Name\tValue', 'alpha\t1 second paragraph', 'wide cell', 'After the table.', 'let x = 1;']) assert.ok(text.includes(part), part);
  const para = back.sections[0].blocks.find(b => b.t === 'para' && b.runs.length > 5);
  const has = (key, word) => para.runs.filter(r => r[key]).map(r => r.text).includes(word);
  assert.ok(has('b', 'bold') && has('i', 'italic') && has('u', 'under') && has('s', 'strike') && has('sup', '2') && has('sub', '2') && has('code', 'code()'), JSON.stringify(para.runs.map(r => [r.text, r.b, r.i, r.u, r.s, r.sup, r.sub, r.code])));
  assert.equal(para.runs.find(r => r.href).href, 'https://example.com/a?b=1&c=2');
  const lists = back.sections[0].blocks.filter(b => b.t === 'list'); assert.equal(lists.length, 2); assert.equal(lists[0].ordered, false); assert.equal(lists[1].ordered, true);
  assert.equal(lists[0].items[0].blocks[1].t, 'list', 'a nested list'); assert.equal(lists[1].items[1].blocks[1].ordered, true);
  assert.equal(back.sections[0].blocks.filter(b => b.t === 'image').length, 1); assert.ok(back.resources.size === 1 && [...back.resources.values()][0].type === 'image/png');
  const table = back.sections[1].blocks.find(b => b.t === 'table'); assert.equal(table.rows.length, 3); assert.ok(table.rows[0].every(c => c.header)); assert.equal(table.rows[2][0].colspan, 2); assert.deepEqual(blocksText(table.rows[1][1].blocks), ['1', 'second paragraph']);
  assert.ok(back.sections[1].blocks.some(b => b.t === 'para' && b.code), 'a code paragraph');
});

const WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
test('docx reader: a Word-made package - heading styles by name and outline level, Title, TOC skipped, numbering formats, footnotes, tracked changes, links by relationship and by field, page break, empty paragraphs ending a list', () => {
  const styles = `<w:styles ${WNS}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Kapitel"><w:name w:val="Kapitel"/><w:basedOn w:val="Heading1"/></w:style><w:style w:type="paragraph" w:styleId="Odd"><w:name w:val="Odd"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/></w:style><w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
  const numbering = `<w:numbering ${WNS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="6"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
  const rels = `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/styles" Target="styles.xml"/><Relationship Id="rId9" Type="x/hyperlink" Target="https://rel.example/" TargetMode="External"/></Relationships>`;
  const t = (s, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${s}</w:t></w:r>`;
  const p = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
  const body = [
    p(t('My Title'), '<w:pStyle w:val="Title"/>'), p(t('Contents'), '<w:pStyle w:val="TOC1"/>'),
    p(t('Chapter A'), '<w:pStyle w:val="Kapitel"/>'),
    p(t('Hello ') + t('strong', '<w:rStyle w:val="Strong"/>') + t(' ') + t('off', '<w:b w:val="0"/>') + '<w:hyperlink r:id="rId9">' + t('via rel') + '</w:hyperlink>' + '<w:fldSimple w:instr=" HYPERLINK &quot;https://field.example/&quot; ">' + t('via field') + '</w:fldSimple>'),
    p(t('kept') + `<w:ins w:id="1" w:author="x">${t(' inserted')}</w:ins><w:del w:id="2" w:author="x"><w:r><w:delText>removed</w:delText></w:r></w:del>`),
    p(t('Footnote here') + '<w:r><w:footnoteReference w:id="2"/></w:r>'),
    p(t('bullet'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr>'), p(t('sub-letter'), '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="5"/></w:numPr>'), p(''),
    p(t('number one'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="6"/></w:numPr>'), p(t('number two'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="6"/></w:numPr>'),
    p(t('Sub heading'), '<w:pStyle w:val="Odd"/>'), p('<w:r><w:br w:type="page"/></w:r>'), p(t('Chapter B'), '<w:pStyle w:val="Kapitel"/>'), p(t('Last words.'), '<w:jc w:val="center"/>'),
  ].join('');
  const data = zipio.buildZip([
    { name: '[Content_Types].xml', data: '<Types/>' }, { name: '_rels/.rels', data: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: `<w:document ${WNS}><w:body>${body}</w:body></w:document>` }, { name: 'word/_rels/document.xml.rels', data: rels }, { name: 'word/styles.xml', data: styles }, { name: 'word/numbering.xml', data: numbering },
    { name: 'word/footnotes.xml', data: `<w:footnotes ${WNS}><w:footnote w:type="separator" w:id="0"><w:p/></w:footnote><w:footnote w:id="2"><w:p>${t('The footnote text.')}</w:p></w:footnote></w:footnotes>` },
  ]);
  const doc = readDocx(data);
  assert.deepEqual(doc.sections.map(s => s.title), ['My Title', 'Chapter A', 'Chapter B'], 'Title is a level-1 heading, a style based on Heading 1 is one too');
  const text = docText(doc); assert.ok(!text.includes('Contents'), 'the table of contents entries are left out'); assert.ok(text.includes('kept inserted') && !text.includes('removed'), 'insertions in, deletions out');
  const a = doc.sections[1].blocks.find(b => b.t === 'para'); assert.deepEqual(a.runs.map(r => [r.text, !!r.b, r.href || '']), [['Hello ', false, ''], ['strong', true, ''], [' off', false, ''], ['via rel', false, 'https://rel.example/'], ['via field', false, 'https://field.example/']]);
  const lists = doc.sections[1].blocks.filter(b => b.t === 'list'); assert.equal(lists.length, 2, 'the empty paragraph ended the first list'); assert.equal(lists[0].ordered, false); assert.equal(lists[0].items[0].blocks[1].ordered, true, 'level 1 is lowerLetter: numbered'); assert.equal(lists[1].ordered, true);
  assert.ok(doc.sections[1].blocks.some(b => b.t === 'heading' && b.level === 2 && b.runs[0].text === 'Sub heading'), 'outline level 1 is heading level 2');
  assert.ok(text.includes('[1]') && text.includes('1. The footnote text.'), 'the footnote is at the end'); assert.equal(doc.sections[2].blocks[1].align, 'center');
});

test('docx -> epub -> docx: a document survives the trip through an EPUB with its words, headings, lists and table', () => {
  const epub = readEpub(writeEpub(readDocx(writeDocx(sample())))), back = readDocx(writeDocx(epub));
  const before = docText(readDocx(writeDocx(sample()))).replace(/\s+/g, ' '), after = docText(back).replace(/\s+/g, ' ');
  assert.equal(after, before); assert.equal(back.sections.flatMap(s => s.blocks).filter(b => b.t === 'list').length >= 2, true);
});
