'use strict';
// Writes an EPUB 3 (with an EPUB 2 table of contents beside the EPUB 3 one, for the readers that only know that) from the common document model, or from sections of XHTML that are already made (what the window gets out of a MOBI).
// The text is cut into files of no more than about 300 KB (small readers choke on bigger ones), pictures are renamed img0001.jpg and so on, and a cover page is added when the book has a cover.
const crypto = require('node:crypto');
const xml = require('./xml.cjs');
const { buildZip } = require('./zip.cjs');
const { extensionForType, runsText } = require('./docmodel.cjs');

const MAX_FILE = 300 * 1024;
const STYLE = `html, body { margin: 0; padding: 0; }
body { font-family: serif; line-height: 1.4; margin: 0 5%; }
h1, h2, h3, h4, h5, h6 { font-family: sans-serif; line-height: 1.2; margin: 1.2em 0 0.5em; page-break-after: avoid; }
h1 { font-size: 1.6em; } h2 { font-size: 1.35em; } h3 { font-size: 1.15em; } h4, h5, h6 { font-size: 1em; }
p { margin: 0 0 0.8em; text-align: left; }
p.indent { text-indent: 1.5em; }
.align-center { text-align: center; } .align-right { text-align: right; } .align-justify { text-align: justify; }
blockquote { margin: 0.8em 1.5em; }
code, p.code { font-family: monospace; }
p.code { white-space: pre-wrap; margin: 0; }
table { border-collapse: collapse; margin: 0.8em 0; } td, th { border: 1px solid #999; padding: 0.25em 0.5em; vertical-align: top; } th { font-weight: bold; }
img { max-width: 100%; height: auto; }
div.image { text-align: center; margin: 0.8em 0; }
div.pagebreak { page-break-after: always; }
hr { margin: 1.2em 0; }
`;

const e = xml.escapeText, a = xml.escapeAttr;
function runToXhtml(run, ctx) {
  if (run.br) return '<br/>';
  if (run.image) {
    const name = ctx.imageFile(run.image.key);
    return name ? '<img src="' + a(name) + '" alt="' + a(run.image.alt || '') + '"/>' : '';
  }
  if (run.anchor !== undefined && run.text === undefined) return '<span id="' + a(run.anchor) + '"></span>';
  let out = e(run.text);
  if (run.code) out = '<code>' + out + '</code>';
  if (run.sub) out = '<sub>' + out + '</sub>';
  if (run.sup) out = '<sup>' + out + '</sup>';
  if (run.s) out = '<s>' + out + '</s>';
  if (run.u) out = '<u>' + out + '</u>';
  if (run.smallCaps) out = '<span style="font-variant: small-caps">' + out + '</span>';
  if (run.i) out = '<em>' + out + '</em>';
  if (run.b) out = '<strong>' + out + '</strong>';
  if (run.href) out = '<a href="' + a(run.href) + '">' + out + '</a>';
  return out;
}
const runsToXhtml = (runs, ctx) => runs.map(run => runToXhtml(run, ctx)).join('');
const classAttr = (...names) => { const list = names.filter(Boolean); return list.length ? ' class="' + list.join(' ') + '"' : ''; };

function blockToXhtml(block, ctx) {
  switch (block.t) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, block.level || 1)), id = block.id || ctx.headingId(block);
      return '<h' + level + ' id="' + a(id) + '"' + classAttr(block.align && 'align-' + block.align) + '>' + runsToXhtml(block.runs, ctx) + '</h' + level + '>';
    }
    case 'para': {
      const id = block.id ? ' id="' + a(block.id) + '"' : '';
      return '<p' + id + classAttr(block.align && 'align-' + block.align, block.indent && 'indent', block.code && 'code') + '>' + runsToXhtml(block.runs, ctx) + '</p>';
    }
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      return '<' + tag + '>' + block.items.map(item => '<li>' + (item.blocks.length === 1 && item.blocks[0].t === 'para' ? runsToXhtml(item.blocks[0].runs, ctx) : item.blocks.map(inner => blockToXhtml(inner, ctx)).join('')) + '</li>').join('') + '</' + tag + '>';
    }
    case 'quote': return '<blockquote>' + block.blocks.map(inner => blockToXhtml(inner, ctx)).join('') + '</blockquote>';
    case 'table': {
      const rows = block.rows.map(row => '<tr>' + row.map(cell => { const tag = cell.header ? 'th' : 'td'; return '<' + tag + (cell.colspan > 1 ? ' colspan="' + cell.colspan + '"' : '') + '>' + cell.blocks.map(inner => blockToXhtml(inner, ctx)).join('') + '</' + tag + '>'; }).join('') + '</tr>');
      return '<table><tbody>' + rows.join('') + '</tbody></table>';
    }
    case 'image': { const name = ctx.imageFile(block.key); return name ? '<div class="image"><img src="' + a(name) + '" alt="' + a(block.alt || '') + '"/></div>' : ''; }
    case 'rule': return '<hr/>';
    case 'pagebreak': return '<div class="pagebreak"></div>';
    default: return '';
  }
}

const page = (title, body, lang, extraHead = '') => '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' + a(lang) + '" lang="' + a(lang) + '"><head><meta charset="utf-8"/><title>' + e(title || ' ') + '</title><link rel="stylesheet" type="text/css" href="../style.css"/>' + extraHead + '</head><body>' + body + '</body></html>\n';

// Parts: [{ title, body (XHTML string), headings: [{ id, level, title }] }] -> the package.
function assemble({ meta, parts, images, cover, tocEntries }) {
  const lang = meta.language || 'en', title = meta.title || 'Untitled', identifier = meta.identifier || 'urn:uuid:' + crypto.randomUUID();
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const files = [];
  const manifest = [], spine = [];
  manifest.push('<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>', '<item id="css" href="style.css" media-type="text/css"/>');
  files.push({ name: 'OEBPS/style.css', data: STYLE });
  let coverFile = '';
  for (const image of images) {
    const id = 'img' + image.index;
    manifest.push('<item id="' + id + '" href="' + a(image.href) + '" media-type="' + a(image.type) + '"' + (cover && image.key === cover ? ' properties="cover-image"' : '') + '/>');
    files.push({ name: 'OEBPS/' + image.href, data: image.data, store: true });
    if (cover && image.key === cover) coverFile = image.href;
  }
  if (coverFile) {
    manifest.push('<item id="coverpage" href="text/cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="coverpage" linear="yes"/>');
    files.push({ name: 'OEBPS/text/cover.xhtml', data: page(title, '<div class="image"><img src="../' + a(coverFile) + '" alt="Cover"/></div>', lang) });
  }
  parts.forEach((part, index) => {
    const name = 'text/s' + String(index + 1).padStart(4, '0') + '.xhtml';
    part.file = name;
    manifest.push('<item id="s' + (index + 1) + '" href="' + name + '" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="s' + (index + 1) + '"/>');
    files.push({ name: 'OEBPS/' + name, data: page(part.title || title, part.body, lang) });
  });
  const entries = tocEntries(parts);
  const navLevel = (list, depth) => {
    let out = '<ol>';
    for (let i = 0; i < list.length;) {
      const item = list[i]; let j = i + 1;
      while (j < list.length && list[j].level > item.level) j++;
      const children = list.slice(i + 1, j);
      out += '<li><a href="' + a(item.href) + '">' + e(item.title) + '</a>' + (children.length ? navLevel(children, depth + 1) : '') + '</li>';
      i = j;
    }
    return out + '</ol>';
  };
  const normalized = [];
  entries.forEach((entry, index) => normalized.push({ ...entry, level: index === 0 ? 1 : Math.max(1, Math.min(entry.level, normalized[index - 1].level + 1)) }));
  const navList = normalized.length ? navLevel(normalized, 1) : '<ol><li><a href="' + a(parts[0] ? parts[0].file : 'text/s0001.xhtml') + '">' + e(title) + '</a></li></ol>';
  const navTitle = 'Contents';
  files.push({ name: 'OEBPS/nav.xhtml', data: '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' + a(lang) + '" lang="' + a(lang) + '"><head><meta charset="utf-8"/><title>' + navTitle + '</title></head><body><nav epub:type="toc" id="toc"><h1>' + navTitle + '</h1>' + navList + '</nav></body></html>\n' });
  let order = 0;
  const ncxPoints = list => {
    let out = '';
    for (let i = 0; i < list.length;) {
      const item = list[i]; let j = i + 1;
      while (j < list.length && list[j].level > item.level) j++;
      order++;
      out += '<navPoint id="np' + order + '" playOrder="' + order + '"><navLabel><text>' + e(item.title) + '</text></navLabel><content src="' + a(item.href) + '"/>' + ncxPoints(list.slice(i + 1, j)) + '</navPoint>';
      i = j;
    }
    return out;
  };
  const points = normalized.length ? ncxPoints(normalized) : '<navPoint id="np1" playOrder="1"><navLabel><text>' + e(title) + '</text></navLabel><content src="' + a(parts[0] ? parts[0].file : 'text/s0001.xhtml') + '"/></navPoint>';
  files.push({ name: 'OEBPS/toc.ncx', data: '<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="' + a(identifier) + '"/><meta name="dtb:depth" content="' + Math.max(1, ...normalized.map(entry => entry.level)) + '"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>' + e(title) + '</text></docTitle><navMap>' + points + '</navMap></ncx>\n' });
  const dc = [
    '<dc:identifier id="bookid">' + e(identifier) + '</dc:identifier>', '<dc:title>' + e(title) + '</dc:title>', '<dc:language>' + e(lang) + '</dc:language>',
    ...(meta.authors || []).map(author => '<dc:creator>' + e(author) + '</dc:creator>'),
    ...(meta.publisher ? ['<dc:publisher>' + e(meta.publisher) + '</dc:publisher>'] : []), ...(meta.description ? ['<dc:description>' + e(meta.description) + '</dc:description>'] : []), ...(meta.date ? ['<dc:date>' + e(meta.date) + '</dc:date>'] : []),
    '<meta property="dcterms:modified">' + modified + '</meta>', ...(coverFile ? ['<meta name="cover" content="img' + images.find(image => image.href === coverFile).index + '"/>'] : []),
  ];
  const guide = coverFile ? '<guide><reference type="cover" title="Cover" href="text/cover.xhtml"/></guide>' : '';
  files.push({ name: 'OEBPS/content.opf', data: '<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="' + a(lang) + '"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">' + dc.join('') + '</metadata><manifest>' + manifest.join('') + '</manifest><spine toc="ncx">' + spine.join('') + '</spine>' + guide + '</package>\n' });
  return buildZip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n' },
    ...files,
  ]);
}

// From the document model.
function writeEpub(doc) {
  const imageFiles = new Map(), images = [];
  const imageFile = key => {
    if (!key) return '';
    if (imageFiles.has(key)) return imageFiles.get(key);
    const resource = doc.resources.get(key);
    let href = '';
    if (resource && resource.data && resource.data.length) {
      const index = String(images.length + 1).padStart(4, '0'), ext = extensionForType(resource.type) || '.bin';
      href = 'images/img' + index + ext;
      images.push({ key, href: href, type: resource.type, data: resource.data, index });
    }
    imageFiles.set(key, href ? '../' + href : '');
    return imageFiles.get(key);
  };
  let headingCounter = 0;
  const ctx = { imageFile, headingId: () => 'h' + (++headingCounter) };
  if (doc.cover) imageFile(doc.cover);
  const parts = [];
  doc.sections.forEach((section, sectionIndex) => {
    let body = '', headings = [], count = 0;
    const startPart = () => { body = ''; headings = []; count++; };
    const finishPart = () => { if (body.trim()) parts.push({ title: count > 1 ? (section.title || '') + ' (' + count + ')' : section.title || '', body, headings, section: sectionIndex, first: count === 1 }); };
    startPart();
    for (const block of section.blocks) {
      if (block.t === 'heading' && !block.id) block.id = ctx.headingId(block);
      const html = blockToXhtml(block, ctx);
      if (body.length + html.length > MAX_FILE && body.length > 0) { finishPart(); startPart(); }
      if (block.t === 'heading') headings.push({ id: block.id, level: block.level, title: runsText(block.runs).replace(/\s+/g, ' ').trim() });
      body += html;
    }
    finishPart();
  });
  const tocEntries = list => {
    const out = [];
    const firstPartOf = new Map();
    list.forEach(part => { if (part.first) firstPartOf.set(part.section, part); });
    if (doc.toc && doc.toc.length) {
      for (const entry of doc.toc) {
        const part = firstPartOf.get(entry.section);
        if (!part) continue;
        const withAnchor = entry.anchor && list.find(candidate => candidate.section === entry.section && candidate.headings.some(h => h.id === entry.anchor));
        out.push({ title: entry.title, level: entry.level, href: (withAnchor || part).file + (withAnchor ? '#' + entry.anchor : '') });
      }
      if (out.length) return out;
    }
    for (const part of list) {
      const headings = part.headings.filter(h => h.level <= 3 && h.title);
      if (part.first && part.title && !headings.length) out.push({ title: part.title, level: 1, href: part.file });
      else for (const h of headings) out.push({ title: h.title, level: h.level, href: part.file + '#' + h.id });
    }
    if (!out.length && list.length > 1) list.forEach((part, index) => { if (part.first) out.push({ title: 'Section ' + (index + 1), level: 1, href: part.file }); });
    return out;
  };
  if (!parts.length) parts.push({ title: doc.meta.title || 'Untitled', body: '<p></p>', headings: [], section: 0, first: true });
  return assemble({ meta: doc.meta, parts, images, cover: doc.cover, tocEntries });
}

// From XHTML that is already made: sections [{ title, html }] whose pictures are written as src="../images/NAME", resources [{ name, type, data }] (the file name under images/), toc [{ title, level, section, anchor? }] (anchor: the id of an element of that section).
// The html is not trusted to be well formed (a MOBI carries Word and Kindle markup, stray control characters, tags left open): it is read again and written as XHTML that an XML parser accepts.
const UNWRAP = new Set(['html', 'body', 'font', 'center']);
const DROP = new Set(['script', 'style', 'link', 'meta', 'head', 'title', 'object', 'iframe', 'embed', 'base', 'noscript', 'applet', 'guide', 'reference', 'mbp:pagebreak']);
const DROP_ATTRS = new Set(['filepos', 'recindex', 'mediarecindex', 'xmlns', 'height', 'width', 'bgcolor', 'link', 'vlink', 'alink', 'face', 'color', 'size']);
const NO_SPLIT = new Set(['pre', 'table', 'svg']);
function cleanNodes(node) {
  if (node.type === 'text') return [node];
  if (node.type === 'root') return node.children.flatMap(cleanNodes);
  if (node.type !== 'element') return [];
  const name = String(node.name).toLowerCase();
  if (DROP.has(name)) return [];
  const children = node.children.flatMap(cleanNodes);
  if (UNWRAP.has(name) || !/^[a-z][a-z0-9]*$/.test(name)) return children;
  const attrs = {};
  for (const [key, value] of Object.entries(node.attrs || {})) {
    const lower = key.toLowerCase();
    if (DROP_ATTRS.has(lower) || lower.startsWith('xmlns') || lower.startsWith('on')) continue;
    if (!/^(?:[a-z_][a-z0-9_.-]*|xml:lang|epub:type)$/.test(lower)) continue;
    if (lower === 'href' && !/^(?:https?:|mailto:)/i.test(String(value).trim())) continue;
    if (lower === 'src' && !/^\.\.\/images\//.test(String(value))) continue;
    attrs[lower] = value;
  }
  if (name === 'img') { if (!attrs.src) return []; if (attrs.alt === undefined) attrs.alt = ''; }
  return [{ type: 'element', name, attrs, children }];
}
const sizeOfNode = node => Buffer.byteLength(xml.serialize(node));
const withoutId = attrs => { const copy = { ...attrs }; delete copy.id; return copy; };
// The nodes cut into groups of about `limit` bytes each, at the boundaries of the nodes; a container that is too big on its own is cut inside, each piece in a copy of it (the copies after the first without its id).
function groupNodes(nodes, limit) {
  const groups = []; let current = [], size = 0;
  const add = (node, bytes) => { if (current.length && size + bytes > limit) { groups.push(current); current = []; size = 0; } current.push(node); size += bytes; };
  for (const node of nodes) {
    const bytes = sizeOfNode(node);
    if (bytes > limit && node.type === 'element' && node.children.length > 1 && !NO_SPLIT.has(node.name)) {
      groupNodes(node.children, Math.max(1024, limit - 256)).forEach((piece, index) => { const copy = { type: 'element', name: node.name, attrs: index ? withoutId(node.attrs) : node.attrs, children: piece }; add(copy, sizeOfNode(copy)); });
    } else add(node, bytes);
  }
  if (current.length) groups.push(current);
  return groups;
}
function idsOf(nodes, found = new Set()) { for (const node of nodes) if (node.type === 'element') { if (node.attrs && node.attrs.id) found.add(node.attrs.id); idsOf(node.children, found); } return found; }
const hasContent = nodes => nodes.some(node => (node.type === 'text' && node.text.trim()) || (node.type === 'element' && (node.name === 'img' || node.name === 'hr' || hasContent(node.children))));

function writeEpubFromSections({ meta, sections, resources, toc = [], cover = '' }) {
  const images = (resources || []).map((resource, index) => ({ key: resource.name, href: 'images/' + resource.name, type: resource.type, data: resource.data, index: String(index + 1).padStart(4, '0') }));
  const parts = [];
  sections.forEach((section, index) => {
    const nodes = cleanNodes(xml.parse('<body>' + (section.html || '') + '</body>', { html: true }));
    if (!hasContent(nodes)) return;
    groupNodes(nodes, MAX_FILE - 2048).forEach((group, count) => parts.push({ title: count ? (section.title || '') + ' (' + (count + 1) + ')' : section.title || '', body: group.map(node => xml.serialize(node)).join(''), headings: [], ids: idsOf(group), section: index, first: count === 0 }));
  });
  const tocEntries = list => {
    const out = [];
    const partFor = entry => {
      if (entry.anchor) { const byAnchor = list.find(part => part.section === entry.section && part.ids.has(entry.anchor)); if (byAnchor) return { part: byAnchor, fragment: entry.anchor }; }
      const first = list.find(part => part.section >= entry.section && part.first);
      return first ? { part: first, fragment: '' } : null;
    };
    for (const entry of toc) { const found = entry.title ? partFor(entry) : null; if (found) out.push({ title: entry.title, level: entry.level || 1, href: found.part.file + (found.fragment ? '#' + found.fragment : '') }); }
    if (!out.length) list.forEach(part => { if (part.first && part.title) out.push({ title: part.title, level: 1, href: part.file }); });
    if (!out.length && list.length > 1) list.forEach((part, index) => { if (part.first) out.push({ title: 'Section ' + (index + 1), level: 1, href: part.file }); });
    return out;
  };
  if (!parts.length) parts.push({ title: meta.title || 'Untitled', body: '<p></p>', headings: [], ids: new Set(), section: 0, first: true });
  return assemble({ meta, parts, images, cover, tocEntries });
}

module.exports = { writeEpub, writeEpubFromSections, STYLE };
