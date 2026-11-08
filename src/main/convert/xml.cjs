'use strict';
// A small, forgiving XML / XHTML reader and writer for the converters (Convert tab, Settings). Ebook files in the wild are not always well formed, so the reader never throws: stray end tags are ignored, tags left open are closed at the end,
// HTML-style void tags (<br>, <img>) and the usual implied ends (<p>, <li>) are understood when `html` is set. It builds a plain tree: { type: 'element', name, attrs, children } and { type: 'text', text }, under a { type: 'root' }.
// parseTolerant reads a document that should be XHTML as XML when it is well formed and as HTML when it is not; decodeBytes turns the bytes of a document into text by its byte-order mark and the encoding it declares.
// Only Node's built-ins are used, so the converters can run in a worker thread.

// The named character references of HTML 4 / XHTML 1 (all 252 names) and apos (XML). The Latin-1 block is listed by name in the order of its code points, which start at 160; every other name is written as name:code point (decimal).
const LATIN1_NAMES = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
const SPECIAL_NAMES = 'quot:34 amp:38 apos:39 lt:60 gt:62 OElig:338 oelig:339 Scaron:352 scaron:353 Yuml:376 circ:710 tilde:732 ensp:8194 emsp:8195 thinsp:8201 zwnj:8204 zwj:8205 lrm:8206 rlm:8207 ndash:8211 mdash:8212 lsquo:8216 rsquo:8217 sbquo:8218 ldquo:8220 rdquo:8221 bdquo:8222 dagger:8224 Dagger:8225 permil:8240 lsaquo:8249 rsaquo:8250 euro:8364';
const SYMBOL_NAMES = 'fnof:402 Alpha:913 Beta:914 Gamma:915 Delta:916 Epsilon:917 Zeta:918 Eta:919 Theta:920 Iota:921 Kappa:922 Lambda:923 Mu:924 Nu:925 Xi:926 Omicron:927 Pi:928 Rho:929 Sigma:931 Tau:932 Upsilon:933 Phi:934 Chi:935 Psi:936 Omega:937 '
  + 'alpha:945 beta:946 gamma:947 delta:948 epsilon:949 zeta:950 eta:951 theta:952 iota:953 kappa:954 lambda:955 mu:956 nu:957 xi:958 omicron:959 pi:960 rho:961 sigmaf:962 sigma:963 tau:964 upsilon:965 phi:966 chi:967 psi:968 omega:969 thetasym:977 upsih:978 piv:982 '
  + 'bull:8226 hellip:8230 prime:8242 Prime:8243 oline:8254 frasl:8260 weierp:8472 image:8465 real:8476 trade:8482 alefsym:8501 larr:8592 uarr:8593 rarr:8594 darr:8595 harr:8596 crarr:8629 lArr:8656 uArr:8657 rArr:8658 dArr:8659 hArr:8660 '
  + 'forall:8704 part:8706 exist:8707 empty:8709 nabla:8711 isin:8712 notin:8713 ni:8715 prod:8719 sum:8721 minus:8722 lowast:8727 radic:8730 prop:8733 infin:8734 ang:8736 and:8743 or:8744 cap:8745 cup:8746 int:8747 there4:8756 sim:8764 cong:8773 asymp:8776 ne:8800 equiv:8801 le:8804 ge:8805 '
  + 'sub:8834 sup:8835 nsub:8836 sube:8838 supe:8839 oplus:8853 otimes:8855 perp:8869 sdot:8901 lceil:8968 rceil:8969 lfloor:8970 rfloor:8971 lang:9001 rang:9002 loz:9674 spades:9824 clubs:9827 hearts:9829 diams:9830';
const NAMED = {};
LATIN1_NAMES.split(' ').forEach((name, index) => { NAMED[name] = String.fromCharCode(160 + index); });
for (const pair of (SPECIAL_NAMES + ' ' + SYMBOL_NAMES).split(' ')) { const colon = pair.indexOf(':'); NAMED[pair.slice(0, colon)] = String.fromCodePoint(Number(pair.slice(colon + 1))); }
const VOID = new Set(['area', 'base', 'basefont', 'bgsound', 'br', 'col', 'embed', 'frame', 'hr', 'img', 'input', 'isindex', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style']);
const BLOCKS = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);
// Elements nested deeper than this are not nested any more (they become leaves of the element at this depth): a file of 100000 unclosed <div> would otherwise make every walk over the tree (here and in the readers) recurse until the stack runs out.
const MAX_DEPTH = 400;

// The implied ends of HTML (used with the `html` option): which open elements a start tag closes, as in a browser. A <p> ends at the next block, an <li> at the next <li>, a cell at the next cell or row, and so on. Whatever is open above the closed element ends with it.
const SPECIAL = new Set([...BLOCKS, 'applet', 'button', 'caption', 'center', 'colgroup', 'details', 'dialog', 'dir', 'hgroup', 'html', 'marquee', 'menu', 'object', 'template']);
const CLOSES_P = new Set(['address', 'article', 'aside', 'blockquote', 'center', 'details', 'dialog', 'dir', 'div', 'dd', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'ul']);
const P_SCOPE = new Set(['applet', 'button', 'caption', 'html', 'marquee', 'object', 'table', 'td', 'template', 'th']);
const ONLY_CAPTION = new Set(['caption']), ONLY_P = new Set(['p']), ONLY_LI = new Set(['li']), ITEM_END = new Set(['dd', 'dt']), CELL = new Set(['td', 'th']), ONLY_ROW = new Set(['tr']), TABLE_PART = new Set(['thead', 'tbody', 'tfoot']), ROW_LIMIT = new Set(['tbody', 'thead', 'tfoot', 'table']), HEAD = new Set(['head']), OPTION = new Set(['option']), OPTION_GROUP = new Set(['option', 'optgroup']);
const HEADING = /^h[1-6]$/;
function impliedEnd(stack, name) {
  // Closes the nearest open element that is in `hit` (and everything above it), unless an element for which `stop` is true comes first.
  const cut = (hit, stop) => { for (let i = stack.length - 1; i > 0; i--) { const open = stack[i].name; if (hit.has(open)) { stack.length = i; return; } if (stop(open)) return; } };
  const ordinary = open => SPECIAL.has(open) && open !== 'address' && open !== 'div' && open !== 'p';
  if (CLOSES_P.has(name)) cut(ONLY_P, open => P_SCOPE.has(open));
  if (name === 'tr' || name === 'thead' || name === 'tbody' || name === 'tfoot' || name === 'colgroup') cut(ONLY_CAPTION, open => open === 'table');
  if (name === 'li') cut(ONLY_LI, ordinary);
  else if (name === 'dd' || name === 'dt') cut(ITEM_END, ordinary);
  else if (name === 'td' || name === 'th') cut(CELL, open => open === 'tr' || ROW_LIMIT.has(open));
  else if (name === 'tr') cut(ONLY_ROW, open => ROW_LIMIT.has(open));
  else if (name === 'thead' || name === 'tbody' || name === 'tfoot') cut(TABLE_PART, open => open === 'table');
  else if (name === 'body') cut(HEAD, () => false);
  else if (name === 'option') cut(OPTION, open => open === 'select');
  else if (name === 'optgroup') cut(OPTION_GROUP, open => open === 'select');
  else if (HEADING.test(name) && stack.length > 1 && HEADING.test(stack[stack.length - 1].name)) stack.pop();
}

function decodeEntities(text) {
  if (text.indexOf('&') < 0) return text;
  return text.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '�';
      return String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(NAMED, name) ? NAMED[name] : whole;
  });
}
const escapeText = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');
const escapeAttr = text => escapeText(text).replace(/"/g, '&quot;').replace(/\t/g, '&#9;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;');

const localName = name => { const at = String(name).indexOf(':'); return at < 0 ? String(name) : String(name).slice(at + 1); };

function parseAttributes(source) {
  const attrs = {}, pattern = /([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match;
  while ((match = pattern.exec(source))) {
    const value = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4] !== undefined ? match[4] : '';
    if (!Object.prototype.hasOwnProperty.call(attrs, match[1])) attrs[match[1]] = decodeEntities(value);
  }
  return attrs;
}

// ---- Reading the bytes of a document as text
// windows-1252 differs from Latin-1 only in 0x80-0x9f (curly quotes, dashes, the euro sign...); the five bytes it leaves unused stand for themselves, as in a browser.
const CP1252_HIGH = [8364, 129, 8218, 402, 8222, 8230, 8224, 8225, 710, 8240, 352, 8249, 338, 141, 381, 143, 144, 8216, 8217, 8220, 8221, 8226, 8211, 8212, 732, 8482, 353, 8250, 339, 157, 382, 376];
const decodeCp1252 = buffer => buffer.toString('latin1').replace(/[\x80-\x9f]/g, ch => String.fromCharCode(CP1252_HIGH[ch.charCodeAt(0) - 128]));
const REPLACEMENT = String.fromCharCode(0xfffd);
// The text of valid UTF-8 bytes, or null when the bytes are not valid UTF-8 (bytes that are valid come back as exactly the same bytes when the text is encoded again).
function validUtf8(buffer) {
  const text = buffer.toString('utf8');
  return text.indexOf(REPLACEMENT) < 0 || Buffer.from(text, 'utf8').equals(buffer) ? text : null;
}
function decodeUtf16(buffer, start, bigEndian) {
  const body = buffer.subarray(start, buffer.length - ((buffer.length - start) % 2));
  return bigEndian ? Buffer.from(body).swap16().toString('utf16le') : body.toString('utf16le');
}
// The name of an encoding as a browser knows it ('utf-8', 'windows-1252', 'shift_jis'...): '' when there is none, null when it is not an encoding this machine can read.
function encodingName(label) {
  const text = String(label || '').trim().toLowerCase();
  if (!text) return '';
  if (/^(utf-?8|unicode-1-1-utf-8|unicode11utf8|unicode20utf8|x-unicode20utf8)$/.test(text)) return 'utf-8';
  if (/^(windows-1252|cp1252|x-cp1252|iso-8859-1|iso8859-1|iso_8859-1|latin1|l1|ascii|us-ascii|ansi_x3\.4-1968|iso-ir-100|cp819|ibm819)$/.test(text)) return 'windows-1252';
  try { const name = new TextDecoder(text).encoding; return name === 'replacement' ? null : name; } catch { return null; }
}
// The encoding a document names for itself in its first 1024 bytes: the XML declaration, a <meta charset> or <meta http-equiv content="...; charset=...">, or @charset in a style sheet.
function declaredEncoding(head) {
  let match = /^\s*<\?xml[^>]*?\sencoding\s*=\s*["']\s*([A-Za-z0-9._:-]+)/i.exec(head);
  if (!match) match = /<meta\s[^>]*?charset\s*=\s*["']?\s*([A-Za-z0-9._:-]+)/i.exec(head);
  if (!match) match = /^\s*@charset\s+["']([A-Za-z0-9._:-]+)/i.exec(head);
  return match ? match[1] : '';
}
// The text of the bytes of a document. In order: a byte-order mark (or, without one, the look of "<" in UTF-16); the encoding that the document names for itself; otherwise UTF-8. Bytes that are not valid UTF-8 are read as windows-1252 (what a browser does) instead of being turned into U+FFFD.
// Returns { text, encoding, exact }: the encoding that was used, and whether the text is a faithful reading (false only when the document names an encoding that this machine does not know and its bytes are not UTF-8 either). A UTF-8 byte-order mark stays in the text as U+FEFF, so that a document written back keeps it.
function decodeBytes(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) return { text: decodeUtf16(buffer, 2, false), encoding: 'utf-16le', exact: true };
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) return { text: decodeUtf16(buffer, 2, true), encoding: 'utf-16be', exact: true };
  if (buffer.length >= 4 && buffer[0] === 0x3c && buffer[1] === 0 && buffer[2] !== 0 && buffer[3] === 0) return { text: decodeUtf16(buffer, 0, false), encoding: 'utf-16le', exact: true };
  if (buffer.length >= 4 && buffer[0] === 0 && buffer[1] === 0x3c && buffer[2] === 0 && buffer[3] !== 0) return { text: decodeUtf16(buffer, 0, true), encoding: 'utf-16be', exact: true };
  const bom = buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf, first = bom ? 3 : 0;
  let name = bom ? 'utf-8' : encodingName(declaredEncoding(buffer.toString('latin1', first, first + 1024))), known = true;
  if (name === null) { name = ''; known = false; }
  else if (name === 'utf-16le' || name === 'utf-16be') name = '';
  if (name === '' || name === 'utf-8') {
    const text = validUtf8(buffer);
    return text === null ? { text: decodeCp1252(buffer), encoding: 'windows-1252', exact: known } : { text, encoding: 'utf-8', exact: true };
  }
  if (name === 'windows-1252') return { text: decodeCp1252(buffer), encoding: name, exact: true };
  try { return { text: new TextDecoder(name).decode(buffer), encoding: name, exact: true }; } catch { return { text: decodeCp1252(buffer), encoding: 'windows-1252', exact: false }; }
}
const decodeText = input => decodeBytes(input).text.replace(/^\ufeff/, '');

// Reads text into a tree. Options: html (case-insensitive names, void tags, implied ends), keepComments (comments become { type: 'comment' } nodes). The root has a `problems` count (not enumerable): how many times the markup was not well formed (a stray end tag, an end tag that
// closed elements that were still open, elements left open at the end). 0 means it was well formed.
function parse(input, { html = false, keepComments = false } = {}) {
  const text = String(input).replace(/^\ufeff/, '');
  const root = { type: 'root', children: [] }, stack = [root];
  let problems = 0;
  const top = () => stack[stack.length - 1];
  const addText = value => { if (!value) return; const parent = top(), last = parent.children[parent.children.length - 1]; if (last && last.type === 'text') last.text += value; else parent.children.push({ type: 'text', text: value }); };
  const close = name => {
    for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === name) { if (i < stack.length - 1) problems++; stack.length = i; return; }
    problems++;
  };
  let at = 0;
  const length = text.length;
  while (at < length) {
    const lt = text.indexOf('<', at);
    if (lt < 0) { addText(decodeEntities(text.slice(at))); break; }
    if (lt > at) addText(decodeEntities(text.slice(at, lt)));
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4), stop = end < 0 ? length : end + 3;
      if (end < 0) problems++;
      if (keepComments) top().children.push({ type: 'comment', text: text.slice(lt + 4, end < 0 ? length : end) });
      at = stop; continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9), stop = end < 0 ? length : end + 3;
      if (end < 0) problems++;
      addText(text.slice(lt + 9, end < 0 ? length : end)); at = stop; continue;
    }
    if (text.startsWith('<?', lt)) { const end = text.indexOf('?>', lt + 2); if (end < 0) problems++; at = end < 0 ? length : end + 2; continue; }
    if (text.startsWith('<!', lt)) {
      let depth = 0, i = lt + 2;
      for (; i < length; i++) { const c = text[i]; if (c === '[') depth++; else if (c === ']') depth--; else if (c === '>' && depth <= 0) break; }
      at = i + 1; continue;
    }
    if (text[lt + 1] === '/') {
      const end = text.indexOf('>', lt + 2), stop = end < 0 ? length : end + 1;
      let name = text.slice(lt + 2, end < 0 ? length : end).trim();
      if (html) name = name.toLowerCase();
      if (name) close(name);
      at = stop; continue;
    }
    const first = text.charCodeAt(lt + 1);
    if (!((first >= 65 && first <= 90) || (first >= 97 && first <= 122) || first === 95 || first === 58)) { addText('<'); at = lt + 1; continue; }
    let i = lt + 1, quote = '';
    for (; i < length; i++) { const c = text[i]; if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break; }
    const inner = text.slice(lt + 1, i), selfClosing = inner.endsWith('/');
    const nameEnd = inner.search(/[\s\/]/), rawName = nameEnd < 0 ? inner : inner.slice(0, nameEnd), name = html ? rawName.toLowerCase() : rawName;
    const attrs = parseAttributes(nameEnd < 0 ? '' : selfClosing ? inner.slice(nameEnd, -1) : inner.slice(nameEnd));
    if (i >= length) problems++;
    if (html) impliedEnd(stack, name);
    const element = { type: 'element', name, attrs, children: [] };
    top().children.push(element);
    at = i + 1;
    if (selfClosing || (html && VOID.has(name))) continue;
    if (html && RAW_TEXT.has(name)) {
      const pattern = new RegExp('</' + name + '\\s*>', 'ig');
      pattern.lastIndex = at;
      const found = pattern.exec(text), stop = found ? found.index : length;
      if (stop > at) element.children.push({ type: 'text', text: text.slice(at, stop) });
      at = found ? found.index + found[0].length : length; continue;
    }
    if (stack.length > MAX_DEPTH) continue;
    stack.push(element);
  }
  problems += stack.length - 1;
  Object.defineProperty(root, 'problems', { value: problems });
  return root;
}

// Reads a document that should be XHTML: as XML if it is well formed (the result is then exactly that of parse), as HTML if it is not. Books in the wild have <br>, <img>, <hr> without a slash and <p>, <li> without an end, which as XML would swallow all that follows.
function parseTolerant(input, options = {}) {
  const strict = parse(input, { ...options, html: false });
  return strict.problems ? parse(input, { ...options, html: true }) : strict;
}

function serialize(node, { xhtml = true } = {}) {
  const out = [];
  const write = n => {
    if (n.type === 'text') { out.push(escapeText(n.text)); return; }
    if (n.type === 'comment') { out.push('<!--' + String(n.text).replace(/--/g, '- -') + '-->'); return; }
    if (n.type === 'root') { for (const child of n.children) write(child); return; }
    const attrs = Object.entries(n.attrs || {}).map(([key, value]) => ' ' + key + '="' + escapeAttr(value) + '"').join('');
    const isVoid = VOID.has(localName(n.name));
    if (!n.children.length) { out.push(xhtml && !isVoid ? '<' + n.name + attrs + '></' + n.name + '>' : '<' + n.name + attrs + '/>'); return; }
    out.push('<' + n.name + attrs + '>');
    for (const child of n.children) write(child);
    out.push('</' + n.name + '>');
  };
  write(node);
  return out.join('');
}

const element = (name, attrs = {}, children = []) => ({ type: 'element', name, attrs, children });
const textNode = text => ({ type: 'text', text: String(text) });
const isElement = (node, name) => node && node.type === 'element' && (name === undefined || localName(node.name) === name);
const elementChildren = node => (node.children || []).filter(child => child.type === 'element');
const firstChild = (node, name) => (node.children || []).find(child => isElement(child, name)) || null;
const childrenNamed = (node, name) => (node.children || []).filter(child => isElement(child, name));
function findAll(node, test, found = []) {
  for (const child of node.children || []) { if (child.type === 'element' && test(child)) found.push(child); if (child.children) findAll(child, test, found); }
  return found;
}
const findFirst = (node, test) => { const all = findAllFirst(node, test); return all; };
function findAllFirst(node, test) {
  for (const child of node.children || []) { if (child.type === 'element' && test(child)) return child; if (child.children) { const deeper = findAllFirst(child, test); if (deeper) return deeper; } }
  return null;
}
function textOf(node) {
  if (node.type === 'text') return node.text;
  return (node.children || []).map(textOf).join('');
}
const attr = (node, name) => { const attrs = (node && node.attrs) || {}; if (Object.prototype.hasOwnProperty.call(attrs, name)) return attrs[name]; const found = Object.keys(attrs).find(key => localName(key) === name); return found === undefined ? undefined : attrs[found]; };

module.exports = { parse, parseTolerant, decodeBytes, decodeText, serialize, decodeEntities, escapeText, escapeAttr, localName, element, textNode, isElement, elementChildren, firstChild, childrenNamed, findAll, findFirst, textOf, attr, VOID, BLOCKS, NAMED };
