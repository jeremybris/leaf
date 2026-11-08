// Run with: node --test
// The reading of the text documents of an EPUB / KEPUB (xml.cjs, css.cjs, html-blocks.cjs, epub-read.cjs, kepub.cjs): HTML-style markup, style sheets with @media blocks, the encoding of the documents, the entities, DRM, a damaged chapter,
// a table caption, <br> in <pre>, and long odd inputs that must not take long.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const xml = require('../src/main/convert/xml.cjs');
const css = require('../src/main/convert/css.cjs');
const zipio = require('../src/main/convert/zip.cjs');
const kepub = require('../src/main/convert/kepub.cjs');
const engine = require('../src/main/convert/engine.cjs');
const { readEpub } = require('../src/main/convert/epub-read.cjs');
const { emptyDoc, blocksText } = require('../src/main/convert/docmodel.cjs');

const CONTAINER = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
// An EPUB with the given chapters: [{ name, data: string | Buffer, type? }], and other files of the package: files [{ name, type, data }], and extra ZIP entries.
function makeEpub(chapters, { type = 'application/xhtml+xml', extra = [], files = [] } = {}) {
  const manifest = chapters.map((chapter, i) => '<item id="c' + i + '" href="' + chapter.name + '" media-type="' + (chapter.type || type) + '"/>').join('') + files.map((file, i) => '<item id="f' + i + '" href="' + file.name + '" media-type="' + file.type + '"/>').join('');
  const spine = chapters.map((chapter, i) => '<itemref idref="c' + i + '"/>').join('');
  const opf = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title><dc:identifier id="id">x</dc:identifier><dc:language>en</dc:language></metadata><manifest>' + manifest + '</manifest><spine>' + spine + '</spine></package>';
  return zipio.buildZip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: CONTAINER },
    { name: 'OEBPS/content.opf', data: opf },
    ...chapters.map(chapter => ({ name: 'OEBPS/' + chapter.name, data: chapter.data })),
    ...files.map(file => ({ name: 'OEBPS/' + file.name, data: file.data })),
    ...extra,
  ]);
}
const page = (body, head = '') => '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title>' + head + '</head><body>' + body + '</body></html>';
// The paragraphs of all the chapters of an EPUB, one line each (a <br> is a line break inside the line).
const linesOf = data => readEpub(data).sections.flatMap(section => blocksText(section.blocks));
const time = work => { const start = performance.now(); const result = work(); return { result, ms: performance.now() - start }; };
// The bytes of a list of parts: strings as Latin-1, arrays as bytes.
const bytes = (...parts) => Buffer.concat(parts.map(part => (typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const utf16be = text => Buffer.from(Buffer.from(text, 'utf16le')).swap16();
// The place of the record of a file in the central directory of a ZIP file.
const centralRecordOf = (data, name) => {
  const eocd = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = data.readUInt32LE(eocd + 16);
  for (let n = data.readUInt16LE(eocd + 10); n > 0; n--) {
    const length = data.readUInt16LE(at + 28);
    if (data.toString('utf8', at + 46, at + 46 + length) === name) return at;
    at += 46 + length + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  throw new Error(name + ' is not in the ZIP file');
};

test('html input: a chapter written in HTML style (br, img, hr without a slash; p and li without an end) is read whole, as XHTML and as text/html', () => {
  const cases = [
    ['<p>Roses are red,<br>Violets are blue,<br>Sugar is sweet,<br>And so are you.</p><p>Next paragraph</p>', ['Roses are red,\nViolets are blue,\nSugar is sweet,\nAnd so are you.', 'Next paragraph']],
    ['<p>See the map <img src=map.png> then continue walking north.</p><p>More</p>', ['See the map then continue walking north.', 'More']],
    ['<p>Chapter text one.</p><hr><p>Chapter text two after the break.</p><p>Three.</p>', ['Chapter text one.', 'Chapter text two after the break.', 'Three.']],
    ['<P>upper one</P><BR><P>upper two</P>', ['upper one', 'upper two']],
    ['<p>first<p>second<p>third', ['first', 'second', 'third']],
    ['<ul><li>one<li>two<li>three</ul><p>after the list</p>', ['one', 'two', 'three', 'after the list']],
    ['<p>intro<ul><li>one<li>two</ul><p>outro', ['intro', 'one', 'two', 'outro']],
  ];
  for (const type of ['application/xhtml+xml', 'text/html']) {
    for (const [body, expected] of cases) assert.deepEqual(linesOf(makeEpub([{ name: 'a.xhtml', data: page(body) }], { type })).map(line => line.replace(/ +/g, ' ')), expected, type + ': ' + body);
  }
  const head = readEpub(makeEpub([{ name: 'a.html', type: 'text/html', data: '<html><head><meta charset="utf-8"><title>T</title><link rel="stylesheet" href="s.css"><body><p>Body text' }]));
  assert.deepEqual(blocksText(head.sections[0].blocks), ['Body text'], 'unclosed meta, link and head');
});

test('html input: the tolerant reader is the XML reader for a well formed document, and the HTML reader only when it is not', () => {
  const good = page('<h1>T</h1><p>one<br/>two <img src="a.png"/></p><ul><li>a</li><li>b</li></ul><table><tr><td>x</td></tr></table>', '<meta charset="utf-8"/><link rel="stylesheet" href="s.css"/>');
  const strict = xml.parse(good), tolerant = xml.parseTolerant(good);
  assert.equal(strict.problems, 0, 'well formed');
  assert.deepEqual(JSON.parse(JSON.stringify(tolerant)), JSON.parse(JSON.stringify(strict)), 'the same tree');
  assert.ok(xml.parse('<p>one<br>two</p>').problems > 0, 'an unclosed br');
  assert.ok(xml.parse('<p>one</b></p>').problems > 0, 'a stray end tag');
  assert.ok(xml.parse('<p>one').problems > 0, 'an unclosed p');
  assert.ok(xml.parse('<p>one<!-- never ended').problems > 0, 'an unfinished comment');
  const names = tree => JSON.stringify(tree.children.map(function walk(node) { return node.type === 'text' ? node.text : node.name + '[' + node.children.map(walk).join(',') + ']'; }));
  assert.equal(names(xml.parseTolerant('<p>x<ul><li>y<li>z</ul>')), '["p[x]","ul[li[y],li[z]]"]', 'a list ends the paragraph');
  assert.equal(names(xml.parseTolerant('<table><tr><td>a<td>b<tr><td>c<td>d</table>')), '["table[tr[td[a],td[b]],tr[td[c],td[d]]]"]', 'cells and rows without ends');
  assert.equal(names(xml.parseTolerant('<table><thead><tr><th>h<tbody><tr><td>c</table>')), '["table[thead[tr[th[h]]],tbody[tr[td[c]]]]"]', 'a table part ends the one before');
  assert.equal(names(xml.parseTolerant('<dl><dt>t<dd>d<dt>u<dd>e</dl>')), '["dl[dt[t],dd[d],dt[u],dd[e]]"]', 'dt and dd without ends');
  assert.equal(names(xml.parseTolerant('<ul><li>a <b>bold<li>b</ul>')), '["ul[li[a ,b[bold]],li[b]]"]', 'an li ends the li that is open, with what is open inside it');
  assert.equal(names(xml.parseTolerant('<ul><li>a<ul><li>inner</ul><li>b</ul>')), '["ul[li[a,ul[li[inner]]],li[b]]"]', 'a nested list stays nested');
  assert.equal(names(xml.parseTolerant('<h1>a<h2>b')), '["h1[a]","h2[b]"]', 'a heading ends the heading');
  assert.equal(names(xml.parseTolerant('<html><head><title>T<body><p>x')), '["html[head[title[T]],body[p[x]]]"]', 'the head ends at the body');
  assert.equal(names(xml.parseTolerant('<P>One</P><BR><P>Two')), '["p[One]","br[]","p[Two]"]', 'upper case names');
  assert.equal(names(xml.parse('<p>a</p><script>if (a<b && c>d) { x = "</p>"; }</SCRIPT><p>b</p><style>p{}', { html: true })), '["p[a]","script[if (a<b && c>d) { x = \\"</p>\\"; }]","p[b]","style[p{}]"]', 'the text of script and style is raw, an unfinished one runs to the end');
});

test('html input: a deeply nested or very long document is read in time and as a tree that is not deep', () => {
  const depthOf = node => (node.children || []).reduce((deepest, child) => Math.max(deepest, 1 + depthOf(child)), 0);
  const deep = time(() => xml.parse('<div>'.repeat(100000) + 'x'));
  assert.ok(deep.ms < 3000, deep.ms + ' ms');
  assert.ok(depthOf(deep.result) < 500, 'depth ' + depthOf(deep.result));
  const stray = time(() => xml.parse('<div>'.repeat(50000) + '</i>'.repeat(50000)));
  assert.ok(stray.ms < 3000, stray.ms + ' ms');
  const many = Array.from({ length: 3000 }, (_, i) => '<p>Paragraph ' + i).join('');
  const doc = readEpub(makeEpub([{ name: 'a.html', data: many, type: 'text/html' }]));
  assert.equal(doc.sections[0].blocks.length, 3000, 'every unclosed paragraph is a paragraph');
});

test('css: the rules of @media blocks that are not for every screen, and of other at-rules, are not applied', () => {
  const names = text => css.parseStylesheet(text).map(rule => (rule.selector.tag || '') + rule.selector.classes.map(c => '.' + c).join(''));
  assert.deepEqual(names('@media print { p { display: none } } .after { font-weight: bold }'), ['.after'], 'print');
  assert.deepEqual(names('@media amzn-mobi { .kf8only { display: none } } @media amzn-kf8 { .mobionly { display: none } } .keep { font-style: italic }'), ['.keep'], 'the two Kindle variants');
  assert.deepEqual(names('@media (max-width: 600px) { p { font-size: 10px } } @media screen and (min-width: 1px) { .w { font-weight: bold } }'), [], 'a condition');
  assert.deepEqual(names('@media screen { .a { font-style: italic } } @media all { .b { font-weight: bold } } @media { .c { font-weight: bold } } @media screen, print { .d { font-weight: bold } }'), ['.a', '.b', '.c', '.d'], 'for every screen');
  assert.deepEqual(names('@charset "utf-8"; @import url(a.css); @font-face { font-family: x; src: url(data:font/woff2;base64,AAAA) } @page { margin: 1em } @supports (display: grid) { .g { display: none } } .a { font-style: italic }'), ['.a'], 'other at-rules');
  assert.deepEqual(names('@media screen { @media print { .no { display: none } } .inner { font-style: italic } }'), ['.inner'], 'nested');
  assert.deepEqual(names('/*<![CDATA[*/ .a { font-style: italic } /*]]>*/ <![CDATA[ .b { font-weight: bold } ]]> /* open .c { color: red }'), ['.a', '.b'], 'comments, CDATA markers, an unfinished comment');
  const sheet = '@media print { p { display: none } .print-only { display: none } } @media amzn-mobi { .kf8 { display: none } } @media amzn-kf8 { .mobi { display: none } } @media screen { .gone { display: none } }';
  const doc = readEpub(makeEpub([{ name: 'a.xhtml', data: page('<p>one</p><p class="print-only">two</p><p class="mobi">three</p><p class="kf8">four</p><p class="gone">five</p>', '<style type="text/css">' + sheet + '</style>') }]));
  assert.deepEqual(doc.sections[0].blocks.map(block => block.runs[0].text), ['one', 'two', 'three', 'four'], 'only the rule for every screen hides');
});

test('css: a long or odd style sheet is read in time that grows with its size', () => {
  const cases = { 'no braces': 'x'.repeat(300000), 'spaces': '.a { font-style: italic }' + ' '.repeat(300000), 'comment openers': '/*'.repeat(200000), 'semicolons': ';'.repeat(300000) + 'p { font-weight: bold }', 'braces': '{'.repeat(300000), 'nested media': '@media screen {'.repeat(50000), 'font as data': '@font-face{src:url(data:font/woff2;base64,' + 'A'.repeat(2000000) + ')} p{font-weight:bold}' };
  for (const [name, text] of Object.entries(cases)) { const run = time(() => css.parseStylesheet(text)); assert.ok(run.ms < 2000, name + ': ' + run.ms + ' ms'); }
  assert.equal(css.parseStylesheet(cases['font as data']).length, 1);
  assert.equal(css.parseStylesheet(cases.semicolons).length, 1);
});

test('encoding: the bytes of a document are read by the byte-order mark, then the declared encoding, then as UTF-8 or else windows-1252', () => {
  const utf8 = xml.decodeBytes(Buffer.from('<p>café – “q”</p>', 'utf8'));
  assert.deepEqual([utf8.text, utf8.encoding, utf8.exact], ['<p>café – “q”</p>', 'utf-8', true]);
  const marked = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('é', 'utf8')]);
  assert.equal(xml.decodeBytes(marked).text, String.fromCharCode(0xfeff) + 'é', 'a UTF-8 mark stays in the text, so that writing it back keeps it');
  assert.equal(xml.decodeText(marked), 'é', 'decodeText drops it');
  const latin = xml.decodeBytes(bytes('<?xml version="1.0" encoding="iso-8859-1"?><p>caf', [0xe9], ' na', [0xef], 've</p>'));
  assert.deepEqual([latin.text.slice(-14), latin.encoding], ['café naïve</p>', 'windows-1252']);
  assert.equal(xml.decodeBytes(bytes('<?xml version="1.0" encoding="windows-1252"?><p>', [0x93], 'q', [0x94, 0x80, 0x96], '</p>')).text.slice(-9), '“q”€–</p>');
  assert.equal(xml.decodeBytes(bytes('<meta charset=windows-1252><p>', [0x93], 'x', [0x94], '</p>')).text.slice(-7), '“x”</p>', 'a <meta charset>');
  assert.equal(xml.decodeBytes(bytes('<meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-1"><p>', [0xe9], '</p>')).text.slice(-5), 'é</p>', 'a <meta http-equiv>');
  assert.equal(xml.decodeBytes(bytes('@charset "windows-1252"; p:before { content: "', [0xe9], '" }')).text.slice(-5), '"é" }', 'a style sheet names its encoding with @charset');
  const guessed = xml.decodeBytes(bytes('<p>', [0xe9], '</p>'));
  assert.deepEqual([guessed.text, guessed.encoding, guessed.exact], ['<p>é</p>', 'windows-1252', true], 'no declaration, not UTF-8: windows-1252');
  const sjis = xml.decodeBytes(bytes('<meta charset="shift_jis"><p>', [0x83, 0x41], '</p>'));
  assert.deepEqual([sjis.encoding, sjis.exact, sjis.text.slice(-5)], ['shift_jis', true, 'ア</p>']);
  const unknown = xml.decodeBytes(bytes('<?xml version="1.0" encoding="x-no-such-encoding"?><p>', [0xe9], '</p>'));
  assert.equal(unknown.exact, false, 'an encoding that nobody knows, and bytes that are not UTF-8');
  assert.equal(xml.decodeBytes(Buffer.from('<?xml version="1.0" encoding="x-no-such-encoding"?><p>é</p>', 'utf8')).exact, true, 'but UTF-8 that is valid is read as it is');
  const sample = '<?xml version="1.0" encoding="utf-16"?><p>café – “q”</p>';
  assert.equal(xml.decodeBytes(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(sample, 'utf16le')])).text, sample, 'UTF-16 little endian with a mark');
  assert.equal(xml.decodeBytes(Buffer.concat([Buffer.from([0xfe, 0xff]), utf16be(sample)])).text, sample, 'UTF-16 big endian with a mark');
  assert.equal(xml.decodeBytes(Buffer.from(sample, 'utf16le')).text, sample, 'UTF-16 little endian without a mark, found by the "<"');
  assert.equal(xml.decodeBytes(utf16be(sample)).text, sample, 'UTF-16 big endian without a mark');
  assert.equal(xml.decodeBytes(Buffer.from(sample, 'utf8')).encoding, 'utf-8', 'UTF-16 named by a document that is not UTF-16 is ignored');
});

test('encoding: an EPUB with chapters in Latin-1, windows-1252 or UTF-16 is read with its accents, quotes and dashes', () => {
  const head = encoding => '<?xml version="1.0" encoding="' + encoding + '"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>';
  const tail = '</p></body></html>';
  const chapters = {
    latin: [bytes(head('iso-8859-1'), '<p>caf', [0xe9], ' na', [0xef], 've', tail), 'café naïve'],
    windows: [bytes(head('windows-1252'), '<p>', [0x93], 'quoted', [0x94, 0x20, 0x96, 0x20, 0x80], '5', tail), '“quoted” – €5'],
    utf16: [Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(head('utf-16') + '<p>café naïve – “q”' + tail, 'utf16le')]), 'café naïve – “q”'],
    utf16Plain: [utf16be(head('utf-16') + '<p>café naïve' + tail), 'café naïve'],
    metaOnly: [bytes('<html><head><meta charset="windows-1252"><title>t</title></head><body><p>', [0xe9], tail), 'é'],
    guessed: [bytes('<html><body><p>caf', [0xe9], tail), 'café'],
  };
  for (const [name, [data, expected]] of Object.entries(chapters)) assert.deepEqual(linesOf(makeEpub([{ name: 'a.xhtml', data }])), [expected], name);
});

test('encoding: EPUB -> KEPUB writes a document that it changes as UTF-8 with its declaration put right, and leaves the ones it does not change as they were', () => {
  const head = '<?xml version="1.0" encoding="iso-8859-1"?><html xmlns="http://www.w3.org/1999/xhtml"><head><meta http-equiv="Content-Type" content="text/html; charset=iso-8859-1"/><title>t</title></head><body>';
  const latin = bytes(head, '<p>Un caf', [0xe9], ' na', [0xef], 've. Et ', [0x93], 'voil', [0xe0, 0x94], '.</p></body></html>');
  const epub = makeEpub([{ name: 'a.xhtml', data: latin }]);
  const made = kepub.epubToKepub(epub), out = zipio.readZip(made.data).read('OEBPS/a.xhtml');
  assert.equal(made.changed, 1);
  assert.ok(!out.includes(Buffer.from([0xef, 0xbf, 0xbd])), 'no replacement character');
  const text = out.toString('utf8');
  assert.ok(text.includes('Un café') && text.includes('naïve') && text.includes('“voilà”'), text);
  assert.match(text, /<\?xml version="1\.0" encoding="utf-8"\?>/);
  assert.match(text, /content="text\/html; charset=utf-8"/);
  assert.match(text, /koboSpan/);
  assert.deepEqual(blocksText(readEpub(made.data).sections[0].blocks), ['Un café naïve. Et “voilà”.']);
  const back = kepub.kepubToEpub(made.data);
  assert.deepEqual(blocksText(readEpub(back.data).sections[0].blocks), ['Un café naïve. Et “voilà”.'], 'and back');
  assert.ok(!zipio.readZip(back.data).read('OEBPS/a.xhtml').toString('utf8').includes('koboSpan'));

  const sixteen = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<?xml version="1.0" encoding="UTF-16"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body><p>Café au lait. Deux.</p></body></html>', 'utf16le')]);
  const fromSixteen = kepub.epubToKepub(makeEpub([{ name: 'a.xhtml', data: sixteen }]));
  const sixteenText = zipio.readZip(fromSixteen.data).read('OEBPS/a.xhtml').toString('utf8');
  assert.equal(fromSixteen.changed, 1);
  assert.ok(sixteenText.includes('encoding="utf-8"') && sixteenText.includes('Café au lait. </span>'), sixteenText);
  assert.equal(kepub.isKepub(fromSixteen.data), true);

  const mark = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(page('<p>Mark. Kept.</p>'), 'utf8')]);
  const marked = zipio.readZip(kepub.epubToKepub(makeEpub([{ name: 'a.xhtml', data: mark }])).data).read('OEBPS/a.xhtml');
  assert.deepEqual([...marked.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'a UTF-8 mark is kept');

  const unreadable = bytes('<?xml version="1.0" encoding="x-no-such-encoding"?><html><body><p>caf', [0xe9], '. Two.</p></body></html>');
  const left = kepub.epubToKepub(makeEpub([{ name: 'a.xhtml', data: unreadable }]));
  assert.equal(left.changed, 0, 'not rewritten');
  assert.ok(zipio.readZip(left.data).read('OEBPS/a.xhtml').equals(unreadable), 'byte for byte');
});

test('entities: all the 252 names of HTML 4 / XHTML 1 are known (and apos), in text and in attribute values', () => {
  assert.equal(Object.keys(xml.NAMED).length, 253);
  const characters = Object.values(xml.NAMED);
  for (let code = 160; code <= 255; code++) assert.ok(characters.includes(String.fromCharCode(code)), 'the Latin-1 character ' + code);
  const wanted = { oelig: 'œ', OElig: 'Œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', yuml: 'ÿ', ordm: 'º', ordf: 'ª', not: '¬', uml: '¨', acute: '´', macr: '¯', cedil: '¸', curren: '¤', brvbar: '¦', ETH: 'Ð', eth: 'ð', THORN: 'Þ', thorn: 'þ', Yacute: 'Ý', circ: 'ˆ', tilde: '˜', lrm: String.fromCharCode(0x200e), rlm: String.fromCharCode(0x200f), minus: '−', le: '≤', ge: '≥', ne: '≠', infin: '∞', hearts: '♥', spades: '♠', alpha: 'α', Omega: 'Ω', sigmaf: 'ς', thetasym: 'ϑ', larr: '←', rarr: '→', harr: '↔', rArr: '⇒', forall: '∀', exist: '∃', sum: '∑', radic: '√', int: '∫', loz: '◊', lceil: '⌈', fnof: 'ƒ', bull: '•', oline: '‾', frasl: '⁄', trade: '™', euro: '€', permil: '‰', Dagger: '‡', sbquo: '‚', bdquo: '„', lsaquo: '‹', rsaquo: '›', hellip: '…', apos: "'" };
  for (const [name, character] of Object.entries(wanted)) assert.equal(xml.decodeEntities('&' + name + ';'), character, name);
  assert.equal(xml.decodeEntities('&unknown; &amp;oelig; &#339;'), '&unknown; &oelig; œ', 'what is not an entity stays; a decoded & is not decoded again');
  assert.equal(xml.parse('<img alt="c&oelig;ur &amp; &eacute;t&eacute; &le; 5"/>').children[0].attrs.alt, 'cœur & été ≤ 5', 'attribute values');
  const doctype = '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd"><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>';
  const lines = linesOf(makeEpub([{ name: 'a.xhtml', data: doctype + '<p>Mon c&oelig;ur, la s&oelig;ur, l&OElig;uvre, 1.&ordm; &Scaron;koda &not; &minus;5 &hearts; &alpha;&beta; &rarr;</p></body></html>' }]));
  assert.deepEqual(lines, ['Mon cœur, la sœur, lŒuvre, 1.º Škoda ¬ −5 ♥ αβ →']);
});

test('drm: EPUB <-> KEPUB refuses a protected book instead of handing the same locked file back; font obfuscation alone is no DRM', () => {
  const chapter = [{ name: 'ch1.xhtml', data: page('<p>Locked text.</p>') }];
  const encrypted = algorithm => ({ name: 'META-INF/encryption.xml', data: '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData xmlns="http://www.w3.org/2001/04/xmlenc#"><EncryptionMethod Algorithm="' + algorithm + '"/><CipherData><CipherReference URI="OEBPS/ch1.xhtml"/></CipherData></EncryptedData></encryption>' });
  const locked = makeEpub(chapter, { extra: [encrypted('http://www.w3.org/2001/04/xmlenc#aes128-cbc')] });
  assert.throws(() => kepub.epubToKepub(locked), /protected \(DRM\)/);
  assert.throws(() => kepub.kepubToEpub(locked), /protected \(DRM\)/);
  assert.throws(() => engine.convertBytes('epub-kepub', locked), /protected \(DRM\)/);
  assert.throws(() => engine.convertBytes('kepub-epub', locked), /protected \(DRM\)/);
  assert.throws(() => engine.convertBytes('epub-docx', locked), /protected \(DRM\)/);
  const adept = makeEpub(chapter, { extra: [{ name: 'META-INF/rights.xml', data: '<adept:rights xmlns:adept="http://ns.adobe.com/adept"><adept:licenseToken><adept:user>urn:uuid:1</adept:user></adept:licenseToken></adept:rights>' }] });
  assert.throws(() => kepub.epubToKepub(adept), /protected \(DRM\)/, 'a licence of Adobe');
  assert.throws(() => readEpub(adept), /protected \(DRM\)/);
  const fonts = makeEpub(chapter, { extra: [encrypted('http://www.idpf.org/2008/embedding')] });
  assert.equal(kepub.epubToKepub(fonts).changed, 1, 'font obfuscation only');
  assert.doesNotThrow(() => kepub.kepubToEpub(kepub.epubToKepub(fonts).data));
  assert.equal(kepub.epubToKepub(makeEpub(chapter)).changed, 1, 'a book without protection');
});

test('notes: a chapter that cannot be unpacked is left out and the conversion says so; if none can be, it fails plainly', () => {
  const body = i => page('<p>Chapter ' + i + '. ' + 'Some words to make the file big enough to be packed. '.repeat(40) + '</p>');
  const epub = makeEpub([{ name: 'a.xhtml', data: body(1) }, { name: 'b.xhtml', data: body(2) }, { name: 'c.xhtml', data: body(3) }, { name: 'd.xhtml', data: body(4) }]);
  assert.deepEqual(readEpub(epub).notes, [], 'a sound book has no notes');
  assert.deepEqual(emptyDoc().notes, []);
  const damaged = Buffer.from(epub);
  const bStart = damaged.readUInt32LE(centralRecordOf(damaged, 'OEBPS/b.xhtml') + 42);
  damaged[bStart + 30 + damaged.readUInt16LE(bStart + 26) + damaged.readUInt16LE(bStart + 28)] = 0xff;
  damaged.writeUInt16LE(99, centralRecordOf(damaged, 'OEBPS/c.xhtml') + 10);
  const doc = readEpub(damaged);
  assert.deepEqual(doc.sections.map(section => blocksText(section.blocks)[0].slice(0, 10)), ['Chapter 1.', 'Chapter 4.']);
  assert.deepEqual(doc.notes, ['2 chapters could not be read and were left out (b.xhtml, c.xhtml).']);
  const one = Buffer.from(epub);
  one.writeUInt16LE(99, centralRecordOf(one, 'OEBPS/d.xhtml') + 10);
  assert.deepEqual(readEpub(one).notes, ['1 chapter could not be read and was left out (d.xhtml).']);
  const many = Buffer.from(epub);
  for (const name of ['a', 'b', 'c']) many.writeUInt16LE(99, centralRecordOf(many, 'OEBPS/' + name + '.xhtml') + 10);
  assert.deepEqual(readEpub(many).notes, ['3 chapters could not be read and were left out (a.xhtml, b.xhtml, c.xhtml).']);
  const all = Buffer.from(epub);
  for (const name of ['a', 'b', 'c', 'd']) all.writeUInt16LE(99, centralRecordOf(all, 'OEBPS/' + name + '.xhtml') + 10);
  assert.throws(() => readEpub(all), /damaged/);
  const titled = makeEpub([{ name: 'a.xhtml', data: body(1) }, { name: 'b.xhtml', data: body(2) }], { files: [{ name: 'toc.ncx', type: 'application/x-dtbncx+xml', data: '<ncx><navMap><navPoint id="1"><navLabel><text>The Second</text></navLabel><content src="b.xhtml"/></navPoint></navMap></ncx>' }] });
  titled.writeUInt16LE(99, centralRecordOf(titled, 'OEBPS/b.xhtml') + 10);
  assert.deepEqual(readEpub(titled).notes, ['1 chapter could not be read and was left out (The Second).'], 'named by its title in the contents when it has one');
});

test('kepub: sentences are found in one pass, the same ones as before, and a long run of dots does not take long', () => {
  const before = text => {
    const out = [];
    const pattern = /[\s\S]*?(?:[.!?…]+["'”’)\]]*(?:\s+|$)|$)/g;
    let match;
    while ((match = pattern.exec(text)) && match[0] !== '') { out.push(match[0]); if (pattern.lastIndex >= text.length) break; }
    return out;
  };
  let seed = 7;
  const next = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const alphabet = ['a', 'B', '.', '!', '?', '…', '"', "'", '”', '’', ')', ']', ' ', '\n', ' ', '.', ' '];
  for (let round = 0; round < 20000; round++) {
    let text = '';
    for (let i = next(24); i > 0; i--) text += alphabet[next(alphabet.length)];
    assert.deepEqual(kepub.sentences(text), before(text), JSON.stringify(text));
  }
  assert.deepEqual(kepub.sentences('First. Second! "Third?" (Fourth.) Mr. Smith left… Then more'), ['First. ', 'Second! ', '"Third?" ', '(Fourth.) ', 'Mr. ', 'Smith left… ', 'Then more']);
  assert.deepEqual(kepub.sentences(''), []);
  for (const run of ['.', '!', '?', '!?', '.)']) {
    const slow = time(() => kepub.sentences(run.repeat(200000) + 'a'));
    assert.ok(slow.ms < 2000, JSON.stringify(run) + ': ' + slow.ms + ' ms');
    assert.equal(slow.result.join(''), run.repeat(200000) + 'a');
  }
  const converted = time(() => kepub.toKepubDocument('<html><head></head><body><p>' + '.'.repeat(200000) + 'a</p></body></html>'));
  assert.ok(converted.ms < 2000, converted.ms + ' ms');
});

test('kepub: the tokenizer reads the same tokens as before, and markup that is never closed does not make it slow', () => {
  const before = html => {
    const tokens = [];
    const pattern = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/?[A-Za-z][^\s>\/]*(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</g;
    let match;
    while ((match = pattern.exec(html))) {
      const text = match[0];
      if (text[0] !== '<' || text === '<') { tokens.push({ kind: 'text', text }); continue; }
      if (text.startsWith('<!') || text.startsWith('<?')) { tokens.push({ kind: 'raw', text }); continue; }
      const closing = text[1] === '/', name = /^<\/?([^\s>\/]+)/.exec(text)[1].toLowerCase(), selfClosing = !closing && text.endsWith('/>');
      tokens.push({ kind: 'tag', text, name, closing, selfClosing });
      if (!closing && !selfClosing && (name === 'script' || name === 'style')) {
        const close = new RegExp('</' + name + '\\s*>', 'i');
        const rest = html.slice(pattern.lastIndex), found = close.exec(rest);
        const body = found ? rest.slice(0, found.index) : rest;
        if (body) tokens.push({ kind: 'raw', text: body });
        pattern.lastIndex += body.length;
      }
    }
    return tokens;
  };
  let seed = 99;
  const next = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const pieces = ['<', '>', '/', '!', '-', '?', '[', ']', 'a', 'p', 'b', ' ', '"', "'", '=', '\n', 'script', '</script>', '</style>', '<!--', '-->', '<![CDATA[', ']]>', '<?', '?>', '<p>', '</p>', '<br/>', 'x', '<a href="x">', '<script>', '<style>'];
  for (let round = 0; round < 20000; round++) {
    let html = '';
    for (let i = next(14); i > 0; i--) html += pieces[next(pieces.length)];
    assert.deepEqual(kepub.tokenize(html), before(html), JSON.stringify(html));
  }
  const odd = { 'a long name': '<a' + 'b'.repeat(300000), 'openers': '<a'.repeat(200000), 'comments': '<!--'.repeat(100000), 'cdata': '<![CDATA['.repeat(50000), 'instructions': '<?'.repeat(200000), 'quotes': '<a "'.repeat(60000), 'declarations': '<!x'.repeat(100000) };
  for (const [name, html] of Object.entries(odd)) {
    const run = time(() => kepub.tokenize(html));
    assert.ok(run.ms < 3000, name + ': ' + run.ms + ' ms');
    assert.equal(run.result.map(token => token.text).join(''), html, name + ' loses nothing');
  }
  const unclosed = time(() => kepub.toKepubDocument('<html><body>' + '<p>Hello. World. '.repeat(100000) + '</body></html>'));
  assert.ok(unclosed.ms < 5000, 'paragraphs never closed: ' + unclosed.ms + ' ms');
  const voids = time(() => kepub.toKepubDocument('<html><body><p>' + 'x<br>'.repeat(100000) + '</p></body></html>'));
  assert.ok(voids.ms < 5000, 'br without a slash: ' + voids.ms + ' ms');
});

test('html: a table caption is kept, as a paragraph before the table, and <br> in <pre> is a line break', () => {
  const doc = readEpub(makeEpub([{ name: 'a.xhtml', data: page('<table><caption>Table 1: <b>Results</b></caption><tr><td>a</td><td>b</td></tr></table><p>after</p><pre>line1<br/>line2\nline3</pre><pre><code>x<br>y</code></pre><table><caption style="display:none">hidden</caption><tr><td>z</td></tr></table>') }]));
  const blocks = doc.sections[0].blocks;
  assert.deepEqual(blocks.map(block => block.t), ['para', 'table', 'para', 'para', 'para', 'para', 'para', 'para', 'table']);
  assert.equal(blocks[0].runs.map(run => run.text).join(''), 'Table 1: Results');
  assert.deepEqual(blocks[0].runs.map(run => !!run.b), [false, true], 'the look of the caption is kept');
  assert.deepEqual(blocksText(blocks.slice(3, 8)), ['line1', 'line2', 'line3', 'x', 'y']);
  assert.ok(blocks.slice(3, 8).every(block => block.code === true));
  assert.equal(blocksText([blocks[8]]).join(''), 'z', 'a hidden caption stays hidden');
  const html = readEpub(makeEpub([{ name: 'a.html', type: 'text/html', data: '<table><caption>Cap<tr><td>a<td>b</table><pre>one<br>two</pre>' }]));
  assert.deepEqual(blocksText(html.sections[0].blocks), ['Cap', 'a\tb', 'one', 'two']);
});
