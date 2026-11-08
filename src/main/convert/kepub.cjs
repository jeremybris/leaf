'use strict';
// EPUB <-> KEPUB. A KEPUB is an EPUB that a Kobo reader can follow more closely: every sentence of the text is wrapped in <span class="koboSpan" id="kobo.PARAGRAPH.SENTENCE"> (the reader keeps reading position, highlights and statistics by
// those ids) and the body is wrapped in <div id="book-columns"><div id="book-inner">. Converting works on the text of each document as it is written, tag by tag, so everything else in the file stays exactly as it was; the other
// files of the book are copied unchanged.
const xml = require('./xml.cjs');
const { readZip, buildZip } = require('./zip.cjs');
const { readPackage, assertNotProtected } = require('./epub-read.cjs');

// The same characters as \s and [A-Za-z] in a regular expression, for the hand-written scanners below (no regular expression is used on the long texts: those that backtrack take time that grows with the square of the length on a text that is made to do so).
const isSpace = code => code === 32 || (code >= 9 && code <= 13) || (code > 127 && (code === 160 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff));
const isLetter = code => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

// Splits markup into tokens: { kind: 'tag' | 'text' | 'raw', text, name, closing, selfClosing }. Comments, CDATA, processing instructions and doctypes are 'raw' (kept as they are); the text of <script> and <style> is one 'raw' token.
// What is not a whole tag, comment... (an opening that is never closed) is text. One pass: a search that found no end once is not made again for each later opening, and the work spent on openings that fail is limited, so a file that is made to be slow is not.
function tokenize(html) {
  const tokens = [], length = html.length, lastGt = html.lastIndexOf('>'), budget = 16 * length + 1000000;
  let noComment = false, noCdata = false, noInstruction = false, wasted = 0;
  // The index after the > of the tag that starts at `from`, or -1: "<", an optional "/", a letter, then anything up to a > that is not inside "..." or '...'.
  const tagEnd = from => {
    if (from > lastGt || wasted > budget) return -1;
    let i = from + 1;
    if (html.charCodeAt(i) === 47) i++;
    if (!isLetter(html.charCodeAt(i))) return -1;
    for (i++; i < length; i++) { const c = html.charCodeAt(i); if (c === 62 || c === 47 || isSpace(c)) break; }
    for (; i < length; i++) {
      const c = html.charCodeAt(i);
      if (c === 62) return i + 1;
      if (c === 34 || c === 39) { const close = html.indexOf(c === 34 ? '"' : "'", i + 1); if (close < 0) break; i = close; }
    }
    wasted += i - from;
    return -1;
  };
  let at = 0;
  while (at < length) {
    if (html.charCodeAt(at) !== 60) {
      let next = html.indexOf('<', at);
      if (next < 0) next = length;
      tokens.push({ kind: 'text', text: html.slice(at, next) }); at = next; continue;
    }
    let end = -1;
    if (html.startsWith('<!--', at)) { if (!noComment) { const close = html.indexOf('-->', at + 4); if (close < 0) noComment = true; else end = close + 3; } }
    else if (html.startsWith('<![CDATA[', at)) { if (!noCdata) { const close = html.indexOf(']]>', at + 9); if (close < 0) noCdata = true; else end = close + 3; } }
    else if (html.startsWith('<?', at)) { if (!noInstruction) { const close = html.indexOf('?>', at + 2); if (close < 0) noInstruction = true; else end = close + 2; } }
    if (end < 0 && html.startsWith('<!', at) && at + 2 <= lastGt) end = html.indexOf('>', at + 2) + 1;
    if (end > 0 && (html.startsWith('<!', at) || html.startsWith('<?', at))) { tokens.push({ kind: 'raw', text: html.slice(at, end) }); at = end; continue; }
    end = tagEnd(at);
    if (end < 0) { tokens.push({ kind: 'text', text: '<' }); at++; continue; }
    const text = html.slice(at, end);
    const closing = text[1] === '/', name = /^<\/?([^\s>\/]+)/.exec(text)[1].toLowerCase(), selfClosing = !closing && text.endsWith('/>');
    tokens.push({ kind: 'tag', text, name, closing, selfClosing });
    at = end;
    if (!closing && !selfClosing && (name === 'script' || name === 'style')) {
      const close = new RegExp('</' + name + '\\s*>', 'ig');
      close.lastIndex = at;
      const found = close.exec(html), bodyEnd = found ? found.index : length;
      if (bodyEnd > at) tokens.push({ kind: 'raw', text: html.slice(at, bodyEnd) });
      at = bodyEnd;
    }
  }
  return tokens;
}

const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'caption', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'td', 'th', 'tr', 'ul', 'br', 'hr']);
const NO_TEXT = new Set(['script', 'style', 'svg', 'math', 'head', 'title', 'select', 'textarea', 'option', 'object', 'iframe', 'rt', 'rp', 'noscript']);
const MAX_OPEN = 512;
const KOBO_SPAN = /\bclass\s*=\s*(["'])\s*koboSpan\s*\1/;
const STYLE_HACK = '<style type="text/css" id="kobostylehacks">div#book-inner { margin-top: 0; margin-bottom: 0; }</style>';

// Sentences: a run of text up to and including a run of . ! ? or the ellipsis character (with closing quotes and brackets) and the space after it (or the end of the text). In one pass over the text: a regular expression for this takes time that grows with the square of the length on a long run of dots followed by a letter.
const isStop = code => code === 46 || code === 33 || code === 63 || code === 0x2026;
const isCloser = code => code === 34 || code === 39 || code === 41 || code === 93 || code === 0x201d || code === 0x2019;
function sentences(text) {
  const out = [], length = text.length;
  let start = 0, i = 0;
  while (i < length) {
    if (!isStop(text.charCodeAt(i))) { i++; continue; }
    let stops = i + 1;
    while (stops < length && isStop(text.charCodeAt(stops))) stops++;
    let end = stops;
    while (end < length && isCloser(text.charCodeAt(end))) end++;
    if (end < length && !isSpace(text.charCodeAt(end))) { i = stops; continue; }
    while (end < length && isSpace(text.charCodeAt(end))) end++;
    out.push(text.slice(start, end)); start = end; i = end;
  }
  if (start < length) out.push(text.slice(start));
  return out;
}

function toKepubDocument(html) {
  if (/koboSpan/.test(html)) return html;
  const tokens = tokenize(html);
  const out = [];
  let paragraph = 0, sentence = 0, fresh = true, inBody = false, skip = 0;
  const stack = [];
  for (const token of tokens) {
    if (token.kind === 'tag') {
      // Tags without an end (<br>, <img>...) are not kept, and no more than MAX_OPEN are: a file of tags that are never closed would otherwise make each later tag and each piece of text look through all of them.
      if (!token.closing && !token.selfClosing && !xml.VOID.has(token.name) && stack.length < MAX_OPEN) stack.push(token.name);
      if (token.closing) { const at = stack.lastIndexOf(token.name); if (at >= 0) stack.length = at; }
      if (token.name === 'body' && !token.closing) { out.push(token.text, '<div id="book-columns"><div id="book-inner">'); inBody = true; fresh = true; continue; }
      if (token.name === 'body' && token.closing) { out.push('</div></div>', token.text); inBody = false; continue; }
      if (token.name === 'head' && token.closing) { out.push(STYLE_HACK, token.text); continue; }
      if (BLOCK.has(token.name)) fresh = true;
      out.push(token.text);
      continue;
    }
    if (token.kind !== 'text' || !inBody || !/\S/.test(token.text) || stack.some(name => NO_TEXT.has(name))) { out.push(token.text); continue; }
    if (fresh) { paragraph++; sentence = 0; fresh = false; }
    for (const piece of sentences(token.text)) {
      if (!/\S/.test(piece)) { out.push(piece); continue; }
      sentence++;
      out.push('<span class="koboSpan" id="kobo.' + paragraph + '.' + sentence + '">' + piece + '</span>');
    }
  }
  return out.join('');
}

function toEpubDocument(html) {
  if (!/koboSpan|book-inner|book-columns|kobostylehacks/.test(html)) return html;
  const tokens = tokenize(html);
  const out = [], stack = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === 'tag' && !token.closing && !token.selfClosing && (token.name === 'span' || token.name === 'div')) {
      const wrapper = token.name === 'span' ? KOBO_SPAN.test(token.text) : /\bid\s*=\s*(["'])book-(inner|columns)\1/.test(token.text);
      stack.push({ name: token.name, wrapper });
      if (!wrapper) out.push(token.text);
      continue;
    }
    if (token.kind === 'tag' && token.closing && (token.name === 'span' || token.name === 'div')) {
      let at = -1;
      for (let k = stack.length - 1; k >= 0 && k >= stack.length - MAX_OPEN; k--) if (stack[k].name === token.name) { at = k; break; }
      if (at < 0) { out.push(token.text); continue; }
      const top = stack[at]; stack.length = at;
      if (!top.wrapper) out.push(token.text);
      continue;
    }
    if (token.kind === 'tag' && !token.closing && !token.selfClosing && token.name === 'style' && /\bid\s*=\s*(["'])kobostylehacks\1/.test(token.text)) {
      i++;
      while (i < tokens.length && !(tokens[i].kind === 'tag' && tokens[i].closing && tokens[i].name === 'style')) i++;
      continue;
    }
    out.push(token.text);
  }
  return out.join('');
}

// A document that was read in another encoding is written as UTF-8, so what it says about its own encoding has to say UTF-8 too: the encoding of the XML declaration and of a <meta charset> / <meta http-equiv content="...; charset=..."> (all within the first 2048 characters).
function declareUtf8(text) {
  const head = text.slice(0, 2048).replace(/^(\s*<\?xml[^>]*?\sencoding\s*=\s*["'])[^"']*/i, '$1utf-8').replace(/(<meta\s[^>]*?charset\s*=\s*["']?\s*)[A-Za-z0-9._:-]+/gi, '$1utf-8');
  return head + text.slice(2048);
}

function convertEntries(buffer, convert) {
  const zip = readZip(buffer);
  assertNotProtected(zip);
  const pack = readPackage(zip);
  const targets = new Set(pack.spine.filter(item => /xhtml|html/.test(item.type) && !/(^|\s)nav(\s|$)/.test(item.properties) && zip.has(item.path)).map(item => zip.find(item.path)));
  let changed = 0;
  const entries = [];
  for (const name of zip.names) {
    if (name.endsWith('/')) continue;
    if (name === 'META-INF/com.kobobooks.display-options.xml' && convert === toEpubDocument) { changed++; continue; }
    let data = zip.read(name);
    if (targets.has(name)) {
      // The document is read in the encoding it has (UTF-8, UTF-16, windows-1252...) and, when it changes, written as UTF-8 with its declaration put right. One that does not change keeps its bytes; so does one in an encoding that cannot be read here (rewriting it would damage its text).
      const read = xml.decodeBytes(data);
      if (read.exact) {
        const after = convert(read.text);
        if (after !== read.text) { data = Buffer.from(read.encoding === 'utf-8' ? after : declareUtf8(after), 'utf8'); changed++; }
      }
    }
    entries.push({ name, data, store: name === 'mimetype' });
  }
  const at = entries.findIndex(entry => entry.name === 'mimetype');
  if (at > 0) entries.unshift(entries.splice(at, 1)[0]);
  if (at < 0) entries.unshift({ name: 'mimetype', data: 'application/epub+zip', store: true });
  return { data: buildZip(entries), changed };
}

// Each returns { data: Buffer, changed: number of files that were rewritten }.
const epubToKepub = buffer => convertEntries(buffer, toKepubDocument);
const kepubToEpub = buffer => convertEntries(buffer, toEpubDocument);
const isKepub = buffer => { try { const zip = readZip(buffer), pack = readPackage(zip); return pack.spine.some(item => zip.has(item.path) && /koboSpan/.test(xml.decodeBytes(zip.read(item.path).subarray(0, 200000)).text)); } catch { return false; } };

module.exports = { epubToKepub, kepubToEpub, toKepubDocument, toEpubDocument, tokenize, sentences, isKepub };
