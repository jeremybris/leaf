'use strict';
// Leaf on Android: what the app's Node runtime lacks, made good before anything else runs. The app starts Node with "-r" on this file, so
// that it is also loaded in every worker thread Leaf starts (a worker has globals of its own).
if (!globalThis.__leafAndroidPolyfills) {
globalThis.__leafAndroidPolyfills = true;
const Module = require('node:module');
// ---- The Node runtime of the app is built without the Unicode tables (ICU): three things Leaf's program uses are not there. ----
// 1. \p{L}, \p{Lu} and \p{N} in regular expressions do not compile. Leaf's own files are read with those written out as ranges of letters
//    and digits (Latin, Greek, Cyrillic, Armenian, Hebrew, Arabic, the Indic scripts, Thai, kana, Han, Hangul): wide enough for the names
//    of books and authors, which is what they are used on.
const LETTERS = 'A-Za-z\\u00AA\\u00B5\\u00BA\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02C1\\u0370-\\u0373\\u0376-\\u037D\\u037F-\\u03FF\\u0400-\\u0481\\u048A-\\u052F\\u0531-\\u0556\\u0561-\\u0587\\u05D0-\\u05EA\\u0620-\\u064A\\u0671-\\u06D3\\u0904-\\u0939\\u0985-\\u09B9\\u0A05-\\u0A39\\u0B85-\\u0BB9\\u0C05-\\u0C39\\u0E01-\\u0E30\\u1E00-\\u1FFF\\u3041-\\u3096\\u30A1-\\u30FA\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uAC00-\\uD7A3\\uFF21-\\uFF3A\\uFF41-\\uFF5A';
const UPPER = 'A-Z\\u00C0-\\u00D6\\u00D8-\\u00DE\\u0391-\\u03A1\\u03A3-\\u03AB\\u0400-\\u042F\\u0531-\\u0556';
const DIGITS = '0-9\\u00B2\\u00B3\\u00B9\\u00BC-\\u00BE\\u0660-\\u0669\\u06F0-\\u06F9\\u0966-\\u096F\\uFF10-\\uFF19';
const MARKS = '\\u0300-\\u036F', SPACES = ' \\u00A0\\u2000-\\u200A\\u3000';
const RANGES = { L: LETTERS, Letter: LETTERS, Alphabetic: LETTERS, Lu: UPPER, N: DIGITS, Nd: DIGITS, ID_Start: LETTERS, XID_Start: LETTERS, ID_Continue: LETTERS + DIGITS + '_' + MARKS, XID_Continue: LETTERS + DIGITS + '_' + MARKS, M: MARKS, Mn: MARKS, Z: SPACES, Zs: SPACES };
function withoutUnicodeProperties(source) {
  if (!source.includes('\\p{')) return source;
  return source.split('\n').map(line => line.replace(/\\p\{([A-Za-z_]+)\}/g, (whole, name, at) => {
    if (!RANGES[name]) return whole;
    // inside a character class ([…]) the ranges are written as they are; outside one they get brackets of their own
    let inClass = false; for (let i = 0; i < at; i++) { const c = line[i]; if (c === '\\') { i++; continue; } if (c === '[') inClass = true; else if (c === ']') inClass = false; }
    return inClass ? RANGES[name] : '[' + RANGES[name] + ']';
  })).join('\n');
}
let unicodeProperties = true; try { new RegExp('\\p{L}', 'u'); } catch { unicodeProperties = false; }
if (!unicodeProperties) {
  const compile = Module.prototype._compile;   // (the packages too: the web server's own router asks for \p{ID_Start})
  Module.prototype._compile = function (content, filename) { return compile.call(this, withoutUnicodeProperties(String(content)), filename); };
}
// 2. There is no Intl. The little that Leaf's program asks of it: comparing names (with numbers in them counted as numbers), and the time zone.
if (typeof Intl === 'undefined') {
  const natural = (a, b) => { const x = String(a).toLowerCase().split(/(\d+)/), y = String(b).toLowerCase().split(/(\d+)/); for (let i = 0; i < Math.min(x.length, y.length); i++) { if (x[i] === y[i]) continue; if (i % 2 && x[i] && y[i]) { const d = Number(x[i]) - Number(y[i]); if (d) return d < 0 ? -1 : 1; continue; } return x[i] < y[i] ? -1 : 1; } return x.length - y.length; };
  globalThis.Intl = {
    Collator: class { constructor(_locale, options = {}) { this.options = options; } compare(a, b) { return this.options.numeric ? natural(a, b) : (a = String(a).toLowerCase(), b = String(b).toLowerCase(), a < b ? -1 : a > b ? 1 : 0); } resolvedOptions() { return { locale: 'en', ...this.options }; } },
    DateTimeFormat: class { constructor(_locale, options = {}) { this.options = options; } format(date) { return new Date(date ?? Date.now()).toISOString().replace('T', ' ').slice(0, 16); } formatToParts(date) { return [{ type: 'literal', value: this.format(date) }]; } resolvedOptions() { return { locale: 'en', timeZone: process.env.TZ || 'UTC', ...this.options }; } },
    NumberFormat: class { constructor(_locale, options = {}) { this.options = options; } format(value) { return String(value); } resolvedOptions() { return { locale: 'en' }; } },
    Locale: class { constructor(tag) { this.baseName = String(tag || 'en'); this.language = this.baseName.split('-')[0]; this.region = this.baseName.split('-')[1]; } toString() { return this.baseName; } maximize() { return this; } },
    getCanonicalLocales: tags => [].concat(tags || []),
  };
}
// 3. normalize() may refuse to work: a text that cannot be normalized is used as it is.
{ const normalize = String.prototype.normalize; String.prototype.normalize = function (...args) { try { return normalize.apply(this, args); } catch { return String(this); } }; }

// 4. TextDecoder knows only UTF-8, UTF-16LE and Latin-1 here, and not the "fatal" option (Leaf uses it to tell whether a name in a zip is
//    UTF-8). The stand-in checks UTF-8 itself, and reads any other encoding as Latin-1 (every byte one character: nothing is lost or refused).
let fatalDecoder = true; try { new TextDecoder('utf-8', { fatal: true }); } catch { fatalDecoder = false; }
if (!fatalDecoder) {
  const Real = globalThis.TextDecoder, REPLACEMENT = Buffer.from([0xEF, 0xBF, 0xBD]);
  globalThis.TextDecoder = class TextDecoder {
    constructor(label = 'utf-8', options = {}) { this.fatal = Boolean(options && options.fatal); this.ignoreBOM = Boolean(options && options.ignoreBOM); const name = String(label).trim().toLowerCase(); try { this.inner = new Real(name, { ignoreBOM: this.ignoreBOM }); this.encoding = this.inner.encoding; } catch { this.inner = null; this.encoding = name; } }
    decode(input, options) {
      const bytes = input === undefined || input === null ? Buffer.alloc(0) : ArrayBuffer.isView(input) ? Buffer.from(input.buffer, input.byteOffset, input.byteLength) : Buffer.from(input);
      if (!this.inner) return bytes.toString('latin1');
      const text = this.inner.decode(bytes, options);
      if (this.fatal && this.encoding === 'utf-8' && text.includes('�') && !bytes.includes(REPLACEMENT)) throw new TypeError('The encoded data was not valid for encoding utf-8');
      return text;
    }
  };
}
}
