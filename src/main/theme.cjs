'use strict';
// The colours the person chose (Settings > Customization), kept for this computer in a small file of its own beside library.json (theme.json). Like ui-settings.cjs it is read
// at the start and written whole when Save is pressed; a missing or damaged file only costs the default colours, never the library. Only Node's built-in modules are used.
//
// What is kept: { v, engine, colors, root, side }. colors holds only the roles the person set ({ bg: '#rrggbb', ... }); root is the list of custom properties the page worked out from
// them for the whole page (--bg:#hex; ... --t-<family>-<hex>:#hex;) and side the few that the left menu reads with its own ink (--text, --muted, --mint). Both are made by
// src/renderer/theme.js; this module only checks them, it never works colours out. The page is given them in its own head (see inject) so that the first picture is already in them.
const nodeFs = require('node:fs');
const path = require('node:path');

const FILE = 'theme.json';
const VERSION = 1;
const RENAME_TRIES = 5;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_CSS_CHARS = 48 * 1024;
const MAX_DECLARATIONS = 800;
const MAX_SIDE_DECLARATIONS = 8;

// The roles of the Customization tab with the colour each has today (src/renderer/theme.js has the same list; a test holds the two together).
const ROLES = Object.freeze({
  bg: '#10151b', side: '#080b0f', panel: '#171e26', line: '#2a3541', text: '#f1f3f1', muted: '#94a1ad', accent: '#b9e5c9',
  reader: '#101317', readerText: '#e7e4dd', readerAccent: '#a9dfb9', danger: '#ffb8af', warn: '#d9b36b'
});
const COLOUR = /^#[0-9a-f]{6}$/i;
// One custom property of the page: the seven the style sheet is made of (--bg ... --mint, colours of 6 digits), or a token --t-<family>-<the colour it has today>:<the colour it has now>
// (6 digits, or 8 with the transparency in the last two).
const ROOT_DECLARATION = /^(?:--(?:bg|side|panel|line|text|muted|mint):#[0-9a-f]{6}|--t-[a-z][a-z0-9]{0,23}-(?:[0-9a-f]{6}|[0-9a-f]{8}):#(?:[0-9a-f]{6}|[0-9a-f]{8}))$/;
const SIDE_DECLARATION = /^--(?:text|muted|mint):#[0-9a-f]{6}$/;

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// Only the roles in the list, and only #rrggbb. The keys are taken from the list, never from the input. (A colour the role has anyway is kept: it can be a choice, such as a left menu
// that stays as it was while the main background changes.)
function sanitizeColors(input) {
  const colors = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return colors;
  for (const role of Object.keys(ROLES)) {
    if (!own(input, role) || typeof input[role] !== 'string' || !COLOUR.test(input[role])) continue;
    colors[role] = input[role].toLowerCase();
  }
  return colors;
}

// A list of custom properties: nothing but "--name:#colour;" declarations that match `pattern`, at most `max` of them and MAX_CSS_CHARS characters, one for each name (the last one
// counts). Anything else (a brace, a url, a comment, a second property) and the whole text is refused: ''.
function sanitizeDeclarations(input, pattern, max) {
  if (typeof input !== 'string' || !input || input.length > MAX_CSS_CHARS || !input.endsWith(';')) return '';
  const parts = input.slice(0, -1).split(';');
  if (parts.length > max) return '';
  const byName = new Map();
  for (const part of parts) {
    if (!pattern.test(part)) return '';
    byName.set(part.slice(0, part.indexOf(':')), part.slice(part.indexOf(':') + 1));
  }
  let text = '';
  for (const [name, value] of byName) text += name + ':' + value + ';';
  return text;
}
const sanitizeCss = input => sanitizeDeclarations(input, ROOT_DECLARATION, MAX_DECLARATIONS);
const sanitizeSide = input => sanitizeDeclarations(input, SIDE_DECLARATION, MAX_SIDE_DECLARATIONS);

function sanitizeEngine(value) {
  return Number.isInteger(value) && value >= 0 && value <= 65535 ? value : 0;
}

// Anything in, a theme out. Nothing changed: { v, engine: 0, colors: {}, root: '', side: '' }.
function sanitize(input) {
  const given = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const colors = sanitizeColors(own(given, 'colors') ? given.colors : null);
  const root = Object.keys(colors).length ? sanitizeCss(own(given, 'root') ? given.root : '') : '';
  const side = root ? sanitizeSide(own(given, 'side') ? given.side : '') : '';
  return { v: VERSION, engine: root ? sanitizeEngine(own(given, 'engine') ? given.engine : 0) : 0, colors, root, side };
}

// What a request to save the colours must look like: an object that says its colours, even if it says none ({ colors: {} } is "Default Colors"). An empty body, [], 5 or any other
// object (a request meant for another route, a test, a stray program) must not wipe what was saved.
const isThemeBody = body => !!body && typeof body === 'object' && !Array.isArray(body) && own(body, 'colors') && !!body.colors && typeof body.colors === 'object' && !Array.isArray(body.colors);

const isEmpty = theme => !theme || !Object.keys(theme.colors || {}).length;

// The colour of the window itself before its page has painted: Electron reads "#rrggbb" and turns anything it does not understand into white (and "#rrggbbaa" into #aarrggbb), so only a colour that passed sanitizeColors goes there.
function windowBackground(theme) {
  const colour = theme && theme.colors && own(theme.colors, 'bg') ? theme.colors.bg : '';
  return typeof colour === 'string' && COLOUR.test(colour) ? colour.toLowerCase() : ROLES.bg;
}

// Text for a JSON script element: no "<", ">" or "&" can end the element or open a comment, and the two line separators that older scripts do not accept in a string are written out.
function jsonForHtml(value) {
  return JSON.stringify(value).replace(/[<>&\u{2028}\u{2029}]/gu, character => '\\u' + character.codePointAt(0).toString(16).padStart(4, '0'));
}

// The page with the colours in its head: a style element (the custom properties on html:root, which beats the :root of the style sheet whatever the order) and the data the page
// starts from. Put in front of the end of the head, after the link to the style sheet. Everything is checked again here, whatever the caller holds. No colours: the page as it is.
// (A function takes the place, not a text: a "$&" in a text given to replace() would be taken as a pattern.)
function inject(html, theme) {
  const clean = sanitize(theme);
  if (isEmpty(clean) || typeof html !== 'string') return html;
  const end = html.search(/<\/head>/i);
  if (end < 0) return html;
  const style = clean.root ? '<style id="leaf-theme">html:root{' + clean.root + '}' + (clean.side ? 'html:root .sidebar{' + clean.side + '}' : '') + '</style>' : '';
  const block = style + '<script type="application/json" id="leaf-theme-data">' + jsonForHtml({ v: clean.v, engine: clean.engine, colors: clean.colors }) + '</script>';
  return html.slice(0, end) + block + html.slice(end);
}

const waiter = new Int32Array(new SharedArrayBuffer(4));
const sleep = milliseconds => { Atomics.wait(waiter, 0, 0, milliseconds); };

// The theme in the folder (the app's own data folder); a file that is missing, too big, damaged or of another shape is a theme that was never changed.
function read(folder, io = { fs: nodeFs }) {
  try {
    const file = path.join(folder, FILE);
    if (io.fs.statSync(file).size > MAX_FILE_BYTES) return sanitize(null);
    return sanitize(JSON.parse(io.fs.readFileSync(file, 'utf8').replace(/^\u{FEFF}/u, '')));   // (Notepad puts a byte order mark first)
  } catch { return sanitize(null); }
}

// Written whole to a file beside it first and moved over the old one (the way ui-settings.cjs does, with the same tries when Windows refuses the move for a moment).
// Returns the theme as it was written. Throws when it cannot write at all.
function write(folder, theme, io = { fs: nodeFs, sleep }) {
  const fs = io.fs, file = path.join(folder, FILE), temporary = file + '.tmp', clean = sanitize(theme);
  const text = JSON.stringify(clean, null, 2);
  fs.writeFileSync(temporary, text, 'utf8');
  try {
    for (let attempt = 1; ; attempt++) {
      try { fs.renameSync(temporary, file); return clean; } catch (error) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(error && error.code)) throw error;
        if (attempt < RENAME_TRIES) { (io.sleep || sleep)(15 * attempt); continue; }
        fs.writeFileSync(file, text, 'utf8');
        try { fs.unlinkSync(temporary); } catch {}
        return clean;
      }
    }
  } catch (error) { try { fs.unlinkSync(temporary); } catch {} throw error; }   // (a file kept open by a virus scanner for longer than the tries: no stray temporary file is left)
}

// "--default-colors" on the command line of a start of Leaf (the way back when the colours chosen cannot be read).
const wantsDefaultColors = argv => (Array.isArray(argv) ? argv : []).slice(1).some(arg => typeof arg === 'string' && arg.toLowerCase() === '--default-colors');

module.exports = { FILE, VERSION, RENAME_TRIES, MAX_FILE_BYTES, MAX_CSS_CHARS, MAX_DECLARATIONS, MAX_SIDE_DECLARATIONS, ROLES, sanitizeColors, sanitizeCss, sanitizeSide, sanitize, isThemeBody, isEmpty, windowBackground, jsonForHtml, inject, read, write, wantsDefaultColors };
