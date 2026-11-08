'use strict';
// Create PDF (Settings > PDF Tools): what a file is, and how a text, an HTML page or a Markdown file becomes the HTML that the program prints to a PDF (Chromium prints it: every language and every font of the computer works, long lines wrap, pages break by themselves).
// Pictures are made into PDF pages by the window (pictures-pdf.js) and blank pages by pdf-lib; this file is only for the documents. No script runs and nothing is fetched from the network when a page is printed (see main.cjs).
const path = require('node:path');

const EXTENSIONS = {
  image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif'],
  text: ['.txt', '.text', '.log', '.csv', '.tsv', '.json', '.ini', '.cfg', '.conf', '.yaml', '.yml', '.xml'],
  html: ['.html', '.htm', '.xhtml'],
  markdown: ['.md', '.markdown'],
  pdf: ['.pdf'],
};
const kindOf = name => { const extension = path.extname(String(name || '')).toLowerCase(); for (const [kind, list] of Object.entries(EXTENSIONS)) if (list.includes(extension)) return kind; return ''; };
// Which kinds each choice of files allows.
const ALLOWED = { documents: ['text', 'html', 'markdown', 'image'], images: ['image'], all: ['text', 'html', 'markdown', 'image', 'pdf'], pdfs: ['pdf'] };
const MAX_DOCUMENT_BYTES = 20 * 1024 ** 2;

const PAPERS = { A3: 'A3', A4: 'A4', A5: 'A5', Letter: 'Letter', Legal: 'Legal', Tabloid: 'Tabloid' };
const FONTS = { sans: '"Segoe UI", "Helvetica Neue", Arial, sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: 'Consolas, "Cascadia Mono", "Courier New", monospace' };
const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Markdown: headings, paragraphs, bold, italic, code, links, pictures as their text, lists, quotes, code blocks, rules and simple tables. Everything is escaped first, so no markup of the file gets through.
function inline(text) {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/(^|[^\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');
  out = out.replace(/!\[([^\]\n]{0,300})\]\(([^)\n]{0,500})\)/g, (all, alt) => '[' + alt + ']').replace(/\[([^\]\n]{1,300})\]\(([^)\s]{1,500})(?:\s[^)]{0,300})?\)/g,(all, label, url) => '<u>' + label + '</u> (' + url + ')');
  return out;
}
function markdownToHtml(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').split('\n'), out = []; let paragraph = [], list = null, fence = null, quote = [], table = null;
  const flushParagraph = () => { if (paragraph.length) { out.push('<p>' + inline(paragraph.join(' ')) + '</p>'); paragraph = []; } };
  const flushList = () => { if (list) { out.push('<' + list.tag + '>' + list.items.map(item => '<li>' + inline(item) + '</li>').join('') + '</' + list.tag + '>'); list = null; } };
  const flushQuote = () => { if (quote.length) { out.push('<blockquote><p>' + inline(quote.join(' ')) + '</p></blockquote>'); quote = []; } };
  const flushTable = () => { if (table) { const [head, ...rows] = table; out.push('<table><thead><tr>' + head.map(cell => '<th>' + inline(cell) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(cell => '<td>' + inline(cell) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'); table = null; } };
  const flush = () => { flushParagraph(); flushList(); flushQuote(); flushTable(); };
  const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at];
    if (fence !== null) { if (/^\s*```/.test(line)) { out.push('<pre><code>' + escapeHtml(fence.join('\n')) + '</code></pre>'); fence = null; } else fence.push(line); continue; }
    if (/^\s*```/.test(line)) { flush(); fence = []; continue; }
    if (!line.trim()) { flush(); continue; }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) { flush(); out.push('<h' + heading[1].length + '>' + inline(heading[2]) + '</h' + heading[1].length + '>'); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if (/^\s*>/.test(line)) { flushParagraph(); flushList(); flushTable(); quote.push(line.replace(/^\s*>\s?/, '')); continue; }
    if (line.includes('|') && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[at + 1] || '') && !table) { flush(); table = [cells(line)]; at++; continue; }
    if (table && line.includes('|')) { table.push(cells(line)); continue; }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line), numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) { flushParagraph(); flushQuote(); flushTable(); const tag = bullet ? 'ul' : 'ol'; if (list && list.tag !== tag) flushList(); if (!list) list = { tag, items: [] }; list.items.push((bullet || numbered)[1]); continue; }
    flushList(); flushQuote(); flushTable(); paragraph.push(line.trim());
  }
  if (fence !== null) out.push('<pre><code>' + escapeHtml(fence.join('\n')) + '</code></pre>');
  flush(); return out.join('\n');
}

// The page that is printed. options: { fontFamily: 'sans' | 'serif' | 'mono', fontSize: points }
function documentHtml({ kind, text, title = '' }, options = {}) {
  const family = FONTS[options.fontFamily] || FONTS.sans, size = Math.max(6, Math.min(48, Number(options.fontSize) || 11));
  const base = 'html{font:' + size + 'pt/1.45 ' + family + ';color:#111;background:#fff}body{margin:0;overflow-wrap:anywhere}';
  const head = '<!doctype html><html><head><meta charset="utf-8"><title>' + escapeHtml(title) + '</title><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: file:; style-src \'unsafe-inline\' file:; font-src data: file:">';
  if (kind === 'markdown') return head + '<style>' + base + 'h1,h2,h3,h4,h5,h6{line-height:1.2;margin:1.1em 0 .4em}h1{font-size:1.9em}h2{font-size:1.5em}h3{font-size:1.25em}p{margin:.5em 0}code{font:.92em Consolas,"Courier New",monospace;background:#f1f1f1;padding:0 .2em}pre{background:#f4f4f4;padding:.6em .8em;white-space:pre-wrap}pre code{background:none;padding:0}blockquote{margin:.6em 0;padding:.1em 1em;border-left:3px solid #bbb;color:#444}table{border-collapse:collapse;margin:.6em 0}th,td{border:1px solid #bbb;padding:.25em .6em}hr{border:0;border-top:1px solid #bbb;margin:1em 0}</style></head><body>' + markdownToHtml(text) + '</body></html>';
  return head + '<style>' + base + 'pre{font:inherit;white-space:pre-wrap;margin:0;tab-size:4}</style></head><body><pre>' + escapeHtml(text) + '</pre></body></html>';
}
// The options of the printing: the paper, the orientation and the margin (millimetres) -> what Chromium's printToPDF takes (margins in inches).
function printOptions(options = {}) {
  const paper = PAPERS[options.paper] || 'A4', margin = Math.max(0, Math.min(60, Number(options.marginMm ?? 15) || 0)) / 25.4;
  return { pageSize: paper, landscape: options.landscape === true || options.orientation === 'landscape', printBackground: true, margins: { marginType: 'custom', top: margin, bottom: margin, left: margin, right: margin }, preferCSSPageSize: false };
}
module.exports = { kindOf, EXTENSIONS, ALLOWED, MAX_DOCUMENT_BYTES, PAPERS, FONTS, markdownToHtml, documentHtml, printOptions, escapeHtml };
