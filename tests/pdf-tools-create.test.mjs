import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('@cantoo/pdf-lib');
const create = require('../src/main/pdftools/create.cjs');
const { createPdfToolsService } = require('../src/main/pdftools/service.cjs');
const withDir = async work => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-create-')); try { await work(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };
const tinyPdf = async () => Buffer.from(await (async () => { const doc = await C.PDFDocument.create(); doc.addPage([200, 200]); return doc.save(); })());

test('what a file is: pictures, texts, HTML pages, Markdown, PDFs; each choice of files allows its own kinds', () => {
  assert.equal(create.kindOf('A.PNG'), 'image'); assert.equal(create.kindOf('b.JPEG'), 'image'); assert.equal(create.kindOf('notes.TXT'), 'text'); assert.equal(create.kindOf('p.htm'), 'html'); assert.equal(create.kindOf('r.markdown'), 'markdown'); assert.equal(create.kindOf('x.pdf'), 'pdf'); assert.equal(create.kindOf('setup.exe'), ''); assert.equal(create.kindOf(''), '');
  assert.deepEqual(create.ALLOWED.images, ['image']); assert.ok(!create.ALLOWED.documents.includes('pdf') && create.ALLOWED.all.includes('pdf'));
});

test('Markdown becomes plain safe HTML: headings, emphasis, code, lists, tables, quotes, links; markup in the file is shown as text, never run', () => {
  const html = create.markdownToHtml('# Title\n\nSome **bold**, *it* and `code`.\n\n1. one\n2. two\n\n- a\n- b\n\n| h1 | h2 |\n|----|----|\n| c1 | c2 |\n\n> quoted\n\n---\n\n```\nx < y && <script>alert(1)</script>\n```\n\n[site](https://example.org/x) and ![pic](a.png) <b>raw</b>');
  for (const part of ['<h1>Title</h1>', '<strong>bold</strong>', '<em>it</em>', '<code>code</code>', '<ol><li>one</li><li>two</li></ol>', '<ul><li>a</li><li>b</li></ul>', '<th>h1</th>', '<td>c2</td>', '<blockquote><p>quoted</p></blockquote>', '<hr>', 'x &lt; y &amp;&amp; &lt;script&gt;alert(1)&lt;/script&gt;', '<u>site</u> (https://example.org/x)', '[pic]', '&lt;b&gt;raw&lt;/b&gt;']) assert.ok(html.includes(part), part);
  assert.ok(!/<script|<b>/.test(html), 'no markup of the file gets through');
});

test('the page that is printed: a text keeps its lines and tabs and is escaped, the font and size are the chosen ones; the printing options are the paper, the orientation and the margin in inches', () => {
  const page = create.documentHtml({ kind: 'text', text: 'a <b>\tb</b> & c\nline 2', title: 'T "q"' }, { fontFamily: 'serif', fontSize: 13 });
  assert.ok(page.includes('<pre>a &lt;b&gt;\tb&lt;/b&gt; &amp; c\nline 2</pre>') && page.includes('font:13pt/1.45 Georgia') && page.includes('<title>T &quot;q&quot;</title>') && page.includes("default-src 'none'"));
  assert.ok(create.documentHtml({ kind: 'markdown', text: '# H' }, { fontSize: 99 }).includes('font:48pt'), 'the size is kept within bounds');
  const print = create.printOptions({ paper: 'Letter', orientation: 'landscape', marginMm: 25.4 }); assert.equal(print.pageSize, 'Letter'); assert.equal(print.landscape, true); assert.deepEqual(print.margins, { marginType: 'custom', top: 1, bottom: 1, left: 1, right: 1 });
  assert.equal(create.printOptions({ paper: 'nonsense' }).pageSize, 'A4'); assert.equal(create.printOptions({}).margins.top, 15 / 25.4);
});

test('the service: files of the kinds a choice allows get tokens (the same file keeps its token), the rest are told in words; folders get tokens too', async () => {
  await withDir(async dir => {
    const service = createPdfToolsService(), files = { 'a.txt': 'hello', 'b.png': Buffer.from([137, 80, 78, 71]), 'c.pdf': await tinyPdf(), 'd.exe': 'MZ', 'e.md': '# x', 'empty.txt': '' };
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), data);
    const documents = service.addFiles(Object.keys(files).map(name => path.join(dir, name)).concat(path.join(dir, 'missing.txt')), 'documents');
    assert.deepEqual(documents.added.map(item => [item.name, item.kind]), [['a.txt', 'text'], ['b.png', 'image'], ['e.md', 'markdown']]);
    const reasons = Object.fromEntries(documents.rejected.map(item => [item.name, item.reason])); assert.match(reasons['c.pdf'], /PDF already/); assert.match(reasons['d.exe'], /cannot be made from this kind/); assert.match(reasons['empty.txt'], /empty/); assert.match(reasons['missing.txt'], /cannot be found/);
    assert.equal(service.addFiles([path.join(dir, 'c.pdf')], 'all').added[0].kind, 'pdf'); assert.equal(service.addFiles([path.join(dir, 'a.txt')], 'images').rejected.length, 1, 'a text is no picture');
    assert.notEqual(service.addFile(path.join(dir, 'a.txt'), 'documents').added.token, documents.added[0].token, 'a file chosen again gets its own token, so one list forgetting its token cannot take away the token of another');
    const folder = service.addFolder(dir).folder; assert.equal(folder.path, dir); assert.notEqual(service.addFolder(dir).folder.token, folder.token, 'a folder chosen again gets its own token'); assert.match(service.addFolder(path.join(dir, 'a.txt')).rejected.reason, /not a folder/);
  });
});

test('printing a page: a text file (UTF-8, UTF-16 or Windows-1252), a Markdown file, an HTML file, or content that was given (the clipboard); the window that prints is given the page, the options and a title; wrong input is told', async () => {
  await withDir(async dir => {
    const calls = [], pdf = await tinyPdf(), service = createPdfToolsService({ render: async (page, print) => { calls.push({ page, print }); return pdf; } });
    const token = name => service.addFile(path.join(dir, name), 'documents').added.token;
    fs.writeFileSync(path.join(dir, 'utf8.txt'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Grüße 日本', 'utf8')])); fs.writeFileSync(path.join(dir, 'utf16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Wide é', 'utf16le')])); fs.writeFileSync(path.join(dir, 'ansi.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    fs.writeFileSync(path.join(dir, 'doc.md'), '# Hello'); fs.writeFileSync(path.join(dir, 'page.html'), '<p>hi</p>');
    for (const name of ['utf8.txt', 'utf16.txt', 'ansi.txt', 'doc.md']) assert.deepEqual(await service.renderDocument({ token: token(name), options: { paper: 'Letter', marginMm: 10 } }), pdf);
    assert.ok(calls[0].page.html.includes('<pre>Grüße 日本</pre>') && !calls[0].page.html.includes('﻿'), 'UTF-8, the mark taken off'); assert.ok(calls[1].page.html.includes('<pre>Wide é</pre>'), 'UTF-16'); assert.ok(calls[2].page.html.includes('<pre>café</pre>'), 'Windows-1252'); assert.ok(calls[3].page.html.includes('<h1>Hello</h1>'));
    assert.equal(calls[0].print.pageSize, 'Letter'); assert.equal(calls[0].page.title, 'utf8');
    await service.renderDocument({ token: token('page.html') }); assert.equal(calls[4].page.file, path.join(dir, 'page.html'), 'an HTML file is loaded from where it is (its pictures and styles beside it are found)');
    await service.renderDocument({ kind: 'html', content: '<b>from the clipboard</b>', title: 'Clipboard' }); assert.equal(calls[5].page.html, '<b>from the clipboard</b>'); await service.renderDocument({ kind: 'text', content: 'plain', title: 'Clipboard' }); assert.ok(calls[6].page.html.includes('<pre>plain</pre>'));
    await assert.rejects(service.renderDocument({ kind: 'text', content: '   ' }), /nothing to print/); await assert.rejects(service.renderDocument({ kind: 'image', content: 'x' }), /kind of content/); await assert.rejects(service.renderDocument({ token: 'zz' }), /not in the list/);
    fs.writeFileSync(path.join(dir, 'p.png'), Buffer.from([1, 2, 3, 4])); await assert.rejects(service.renderDocument({ token: token('p.png') }), /kind of file/);
    await assert.rejects(createPdfToolsService().renderDocument({ kind: 'text', content: 'x' }), /cannot print/); await assert.rejects(createPdfToolsService({ render: async () => Buffer.from('not a pdf at all') }).renderDocument({ kind: 'text', content: 'x' }), /could not be printed/);
  });
});

test('a PDF the window made is written under the name it was given: beside a file, in a folder, in the library folder; never over a file; the name cannot leave the folder; wrong input is told', async () => {
  await withDir(async dir => {
    const library = path.join(dir, 'Library'), elsewhere = path.join(dir, 'Elsewhere'); fs.mkdirSync(library); fs.mkdirSync(elsewhere);
    const service = createPdfToolsService({ defaultFolder: () => library }), pdf = await tinyPdf(); fs.writeFileSync(path.join(dir, 'Report.txt'), 'x');
    const file = service.addFile(path.join(dir, 'Report.txt'), 'documents').added, folder = service.addFolder(elsewhere).folder;
    const beside = await service.saveCreated({ where: file.token, name: 'Report', bytes: pdf }); assert.equal(beside.output, path.join(dir, 'Report.pdf')); assert.ok(service.isOutput(beside.output));
    assert.equal((await service.saveCreated({ where: file.token, name: 'Report.pdf', bytes: pdf })).name, 'Report (2).pdf', 'a name that is taken gets (2); the .pdf given is not doubled');
    assert.equal((await service.saveCreated({ where: folder.token, name: 'Clipboard', bytes: pdf })).output, path.join(elsewhere, 'Clipboard.pdf')); assert.equal((await service.saveCreated({ where: 'library', name: 'Blank', bytes: pdf })).output, path.join(library, 'Blank.pdf'));
    const sneaky = await service.saveCreated({ where: 'library', name: '..\\..\\evil/../x', bytes: pdf }); assert.equal(path.dirname(sneaky.output), library, 'the name stays in the folder: ' + sneaky.name);
    await assert.rejects(service.saveCreated({ where: 'library', name: 'Bad', bytes: Buffer.from('not a pdf, only long enough') }), /did not hand over a PDF/); await assert.rejects(service.saveCreated({ where: 'nowhere', name: 'X', bytes: pdf }), /not in the list/);
    await assert.rejects(createPdfToolsService().saveCreated({ where: 'library', name: 'X', bytes: pdf }), /no folder to put the PDF in/);
    service.forget([file.token, folder.token]); await assert.rejects(service.saveCreated({ where: folder.token, name: 'X', bytes: pdf }), /not in the list/);
  });
});

test('Markdown: lines of brackets and parentheses that never close do not make the program wait (the links are looked for in bounded pieces)', () => {
  for (const text of ['[a]('.repeat(20000), '['.repeat(200000), '![x]('.repeat(20000), '*a '.repeat(50000), '_a '.repeat(50000), '`a '.repeat(50000)]) { const started = Date.now(); create.markdownToHtml(text); assert.ok(Date.now() - started < 2000, 'a line of ' + text.length + ' letters took ' + (Date.now() - started) + ' ms'); }
  assert.match(create.markdownToHtml('see [the page](https://example.org/a "title") now'), /<u>the page<\/u> \(https:\/\/example.org\/a\)/);
});
