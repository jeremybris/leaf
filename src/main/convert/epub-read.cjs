'use strict';
// Reads an EPUB (or a KEPUB, which is an EPUB whose text is wrapped in spans) into the common document model: its details, cover, contents, and the text of every document of its spine as blocks, with the pictures that the text uses.
const xml = require('./xml.cjs');
const { readZip } = require('./zip.cjs');
const { createStyler } = require('./css.cjs');
const { documentBlocks } = require('./html-blocks.cjs');
const { emptyDoc, sniffImage, typeFromName, trimRuns, runsText } = require('./docmodel.cjs');

class EpubError extends Error { constructor(message) { super(message); this.name = 'EpubError'; } }

function safeDecode(text) { try { return decodeURIComponent(text); } catch { return text; } }
// A path inside the ZIP from the path of the document that mentions it and the address it uses (no query, no fragment, %-escapes undone, ./ and ../ resolved).
function resolvePath(base, href) {
  const clean = safeDecode(String(href || '').split('#')[0].split('?')[0]).replace(/\\/g, '/');
  const parts = clean.startsWith('/') ? [] : String(base || '').split('/').slice(0, -1);
  for (const piece of clean.split('/')) { if (piece === '' || piece === '.') continue; if (piece === '..') parts.pop(); else parts.push(piece); }
  return parts.join('/');
}
const fragmentOf = href => { const at = String(href || '').indexOf('#'); return at < 0 ? '' : safeDecode(String(href).slice(at + 1)); };

// The text of a file of the book: by its byte-order mark and the encoding it declares (UTF-16, windows-1252...), UTF-8 otherwise; see xml.decodeBytes.
function readText(zip, name) { return xml.decodeText(zip.read(name)); }

// Refuses a protected book (DRM): an encryption.xml that names anything but font obfuscation, or a rights.xml that holds a licence (Adobe's). Font obfuscation alone is no DRM. Used by every conversion that reads an EPUB or KEPUB, also by the ones that copy its files.
function assertNotProtected(zip) {
  const drm = () => new EpubError('This EPUB is protected (DRM) and cannot be converted.');
  if (zip.has('META-INF/encryption.xml')) {
    const encryption = readText(zip, 'META-INF/encryption.xml');
    const algorithms = [...encryption.matchAll(/Algorithm\s*=\s*["']([^"']+)["']/g)].map(match => match[1]);
    const fontOnly = algorithm => /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/i.test(algorithm);
    if (algorithms.some(algorithm => !fontOnly(algorithm))) throw drm();
  }
  if (zip.has('META-INF/rights.xml') && zip.size('META-INF/rights.xml') <= 1024 * 1024 && /adept|licen[cs]eToken|encryptedKey/i.test(readText(zip, 'META-INF/rights.xml'))) throw drm();
}

// The package document: where it is, what it lists and in which order.
function readPackage(zip) {
  let opfPath = '';
  if (zip.has('META-INF/container.xml')) {
    const container = xml.parse(readText(zip, 'META-INF/container.xml'));
    const root = xml.findFirst(container, node => xml.localName(node.name) === 'rootfile');
    if (root && root.attrs['full-path']) opfPath = safeDecode(root.attrs['full-path']);
  }
  if (!opfPath || !zip.has(opfPath)) opfPath = zip.names.find(name => /\.opf$/i.test(name)) || '';
  if (!opfPath) throw new EpubError('This does not look like an EPUB: it has no package file.');
  opfPath = zip.find(opfPath) || opfPath;
  const opf = xml.parse(readText(zip, opfPath));
  const pack = xml.findFirst(opf, node => xml.localName(node.name) === 'package');
  if (!pack) throw new EpubError('The EPUB\'s package file cannot be read.');
  const metadata = xml.firstChild(pack, 'metadata'), manifestNode = xml.firstChild(pack, 'manifest'), spineNode = xml.firstChild(pack, 'spine');
  const manifest = new Map();
  for (const item of xml.childrenNamed(manifestNode || { children: [] }, 'item')) {
    const href = item.attrs.href;
    if (!item.attrs.id || !href) continue;
    manifest.set(item.attrs.id, { id: item.attrs.id, href, path: resolvePath(opfPath, href), type: String(item.attrs['media-type'] || '').toLowerCase(), properties: String(item.attrs.properties || '') });
  }
  const spine = [];
  for (const ref of xml.childrenNamed(spineNode || { children: [] }, 'itemref')) {
    const item = manifest.get(ref.attrs.idref);
    if (item) spine.push({ ...item, linear: String(ref.attrs.linear || 'yes').toLowerCase() !== 'no' });
  }
  return { opfPath, pack, metadata, manifest, spine, tocId: spineNode ? spineNode.attrs.toc : '' };
}

function readMetadata(pack, doc) {
  const meta = doc.meta, node = pack.metadata;
  if (!node) return;
  const all = name => xml.findAll(node, child => xml.localName(child.name) === name && child.attrs !== undefined).map(child => xml.textOf(child).replace(/\s+/g, ' ').trim()).filter(Boolean);
  meta.title = all('title')[0] || '';
  meta.authors = all('creator');
  meta.language = all('language')[0] || '';
  meta.identifier = all('identifier')[0] || '';
  meta.publisher = all('publisher')[0] || '';
  meta.description = xml.findAll(node, child => xml.localName(child.name) === 'description').map(child => xml.textOf(child).replace(/\s+/g, ' ').trim())[0] || '';
  meta.date = all('date')[0] || '';
}

function coverKey(pack) {
  const items = [...pack.manifest.values()];
  const flagged = items.find(item => /(^|\s)cover-image(\s|$)/.test(item.properties));
  if (flagged) return flagged;
  const named = pack.metadata && xml.findAll(pack.metadata, node => xml.localName(node.name) === 'meta' && node.attrs.name === 'cover')[0];
  if (named && pack.manifest.has(named.attrs.content)) { const item = pack.manifest.get(named.attrs.content); if (/^image\//.test(item.type) || typeFromName(item.path)) return item; }
  return items.find(item => /^image\//.test(item.type) && /cover/i.test(item.id + ' ' + item.href)) || null;
}

function navEntries(listNode, base, level, out) {
  for (const li of xml.childrenNamed(listNode, 'li')) {
    const link = xml.firstChild(li, 'a') || xml.firstChild(li, 'span');
    if (link) {
      const title = xml.textOf(link).replace(/\s+/g, ' ').trim();
      const href = link.attrs && link.attrs.href;
      if (title) out.push({ title, level, path: href ? resolvePath(base, href) : '', anchor: href ? fragmentOf(href) : '' });
    }
    const sub = xml.firstChild(li, 'ol') || xml.firstChild(li, 'ul');
    if (sub) navEntries(sub, base, level + 1, out);
  }
}
function ncxEntries(node, base, level, out) {
  for (const point of xml.childrenNamed(node, 'navPoint')) {
    const label = xml.findFirst(xml.firstChild(point, 'navLabel') || { children: [] }, child => xml.localName(child.name) === 'text');
    const content = xml.firstChild(point, 'content');
    const title = label ? xml.textOf(label).replace(/\s+/g, ' ').trim() : '', src = content && content.attrs.src;
    if (title) out.push({ title, level, path: src ? resolvePath(base, src) : '', anchor: src ? fragmentOf(src) : '' });
    ncxEntries(point, base, level + 1, out);
  }
}
function readToc(zip, pack) {
  const out = [];
  const nav = [...pack.manifest.values()].find(item => /(^|\s)nav(\s|$)/.test(item.properties) && zip.has(item.path));
  if (nav) {
    const tree = xml.parseTolerant(readText(zip, nav.path));
    const navs = xml.findAll(tree, node => xml.localName(node.name) === 'nav');
    const toc = navs.find(node => /(^|\s)toc(\s|$)/.test(String(xml.attr(node, 'type') || ''))) || navs[0];
    const list = toc && (xml.findFirst(toc, node => xml.localName(node.name) === 'ol') || xml.findFirst(toc, node => xml.localName(node.name) === 'ul'));
    if (list) navEntries(list, nav.path, 1, out);
  }
  if (!out.length) {
    const ncx = (pack.tocId && pack.manifest.get(pack.tocId)) || [...pack.manifest.values()].find(item => item.type === 'application/x-dtbncx+xml');
    if (ncx && zip.has(ncx.path)) {
      const tree = xml.parse(readText(zip, ncx.path));
      const map = xml.findFirst(tree, node => xml.localName(node.name) === 'navMap');
      if (map) ncxEntries(map, ncx.path, 1, out);
    }
  }
  return out;
}

// Reads an EPUB held in a Buffer. Options: maxImageBytes (a picture larger than this is left out).
function readEpub(buffer, { maxImageBytes = 64 * 1024 * 1024 } = {}) {
  const zip = readZip(buffer);
  assertNotProtected(zip);
  const pack = readPackage(zip), doc = emptyDoc();
  readMetadata(pack, doc);
  const resources = doc.resources, keyFor = new Map();
  const addResource = path => {
    if (keyFor.has(path)) return keyFor.get(path);
    let key = null;
    const real = zip.find(path);
    if (real && zip.size(real) <= maxImageBytes) {
      try {
        const data = zip.read(real), kind = sniffImage(data);
        const type = (kind && kind.type) || typeFromName(real);
        if (type && /^image\//.test(type) && type !== 'image/svg+xml') { key = real; resources.set(key, { type, data }); }
      } catch { key = null; }
    }
    keyFor.set(path, key);
    return key;
  };
  const cover = coverKey(pack);
  if (cover) { const key = addResource(cover.path); if (key) doc.cover = key; }
  const toc = readToc(zip, pack);
  const titleOfPath = new Map();
  for (const entry of toc) if (entry.path && !titleOfPath.has(entry.path)) titleOfPath.set(entry.path, entry.title);
  const sheetCache = new Map();
  const sectionOfPath = new Map();
  const damaged = [];
  for (const item of pack.spine) {
    if (!/xhtml|html/.test(item.type) || /(^|\s)nav(\s|$)/.test(item.properties) || !zip.has(item.path)) continue;
    let source;
    // Only the unpacking can fail (a damaged, protected or unusual entry of the ZIP): the parser never throws. The chapter is left out, and the user is told.
    try { source = readText(zip, item.path); } catch { damaged.push(titleOfPath.get(item.path) || item.path.split('/').pop()); continue; }
    // A text/html chapter is HTML; an XHTML one is read as XML, and as HTML only if it is not well formed (unclosed <br>, <img>, <hr>, <p>, <li>...).
    const tree = /xml/.test(item.type) ? xml.parseTolerant(source) : xml.parse(source, { html: true });
    const sheets = [];
    for (const link of xml.findAll(tree, node => xml.localName(node.name) === 'link' && /stylesheet/i.test(String(node.attrs.rel || '')) && node.attrs.href)) {
      const path = resolvePath(item.path, link.attrs.href);
      if (!sheetCache.has(path)) { let text = ''; try { if (zip.has(path)) text = readText(zip, path); } catch { text = ''; } sheetCache.set(path, text); }
      sheets.push(sheetCache.get(path));
    }
    for (const style of xml.findAll(tree, node => xml.localName(node.name) === 'style')) sheets.push(xml.textOf(style));
    const ctx = { styler: createStyler(sheets), keepAnchors: false, resolveImage: src => (/^data:/i.test(src) ? null : addResource(resolvePath(item.path, src))) };
    const blocks = documentBlocks(tree, ctx);
    if (!blocks.length) continue;
    if (doc.cover && blocks.length === 1 && blocks[0].t === 'image' && blocks[0].key === doc.cover) continue;
    const heading = blocks.find(block => block.t === 'heading');
    const section = { id: 's' + doc.sections.length, title: titleOfPath.get(item.path) || (heading ? runsText(trimRuns(heading.runs)) : ''), blocks, path: item.path };
    sectionOfPath.set(item.path, doc.sections.length);
    doc.sections.push(section);
  }
  for (const entry of toc) if (sectionOfPath.has(entry.path)) doc.toc.push({ title: entry.title, section: sectionOfPath.get(entry.path), level: entry.level, anchor: entry.anchor || '' });
  if (!doc.sections.length) throw new EpubError(damaged.length ? 'This EPUB is damaged: its chapters could not be read.' : 'This EPUB has no text that could be read.');
  if (damaged.length) {
    const named = damaged.slice(0, 3).join(', ') + (damaged.length > 3 ? ' and ' + (damaged.length - 3) + ' more' : '');
    (doc.notes ||= []).push(damaged.length + (damaged.length === 1 ? ' chapter' : ' chapters') + ' could not be read and ' + (damaged.length === 1 ? 'was' : 'were') + ' left out (' + named + ').');
  }
  if (!doc.meta.title) doc.meta.title = '';
  return doc;
}

module.exports = { readEpub, readPackage, assertNotProtected, resolvePath, fragmentOf, EpubError };
