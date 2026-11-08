// Customization (1.9.14), the app's side: theme.cjs keeps the colours the person chose in theme.json, checks everything it is given, and puts them in the head of the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const store = require('../src/main/theme.cjs');

const decl = (family, hex, value) => '--t-' + family + '-' + hex + ':' + value + ';';
const CSS = decl('panel', '171e26', '#ffffff') + decl('line', '2a3541', '#cccccc');

test('theme.cjs: the roles and the colours they have today', () => {
  assert.deepEqual(Object.keys(store.ROLES), ['bg', 'side', 'panel', 'line', 'text', 'muted', 'accent', 'reader', 'readerText', 'readerAccent', 'danger', 'warn']);
  for (const value of Object.values(store.ROLES)) assert.match(value, /^#[0-9a-f]{6}$/);
  assert.ok(Object.isFrozen(store.ROLES));
});

test('theme.cjs: a colour is #rrggbb, in any case, written in lower case; anything else is not a colour; the colour a role has anyway is kept (it can be a choice)', () => {
  assert.deepEqual(store.sanitizeColors({ bg: '#FFAA00', text: '#00aaff' }), { bg: '#ffaa00', text: '#00aaff' });
  assert.deepEqual(store.sanitizeColors({ bg: store.ROLES.bg, text: '#F1F3F1' }), { bg: '#10151b', text: '#f1f3f1' }, 'the colour of today is kept: a left menu pinned to its old colour while the main background changes');
  for (const bad of ['#fff', '#ffaa0', '#ffaa000', '#ffaa0000', 'ffaa00', ' #ffaa00', '#ffaa00 ', '#ffaa00\n', '\n#ffaa00', '#ffaa00;', '#ffaa00}body{display:none', 'red', 'rgb(1,2,3)', 'url(x)', '', '#gggggg', '#\uFF11\uFF12\uFF13\uFF14\uFF15\uFF16', '#ff\u0430a00', '#FF\u212Aaa0', 5, true, null, undefined, [], ['#ffaa00'], {}, { toString: () => '#ffaa00' }, new String('#ffaa00')])
    assert.deepEqual(store.sanitizeColors({ bg: bad }), {}, JSON.stringify(bad) + ' ' + typeof bad);
});

test('theme.cjs: no code point other than 0-9 a-f A-F is a digit of a colour (the "i" flag of the pattern adds nothing from the other alphabets)', () => {
  const pattern = /^#[0-9a-f]{6}$/i; let found = [];
  for (let cp = 0; cp <= 0x10FFFF; cp++) { if (cp >= 0xD800 && cp <= 0xDFFF) continue; const character = String.fromCodePoint(cp); if (pattern.test('#aabbc' + character) && !/^[0-9a-fA-F]$/.test(character)) found.push(cp.toString(16)); }
  assert.deepEqual(found, []);
});

test('theme.cjs: the keys come from the list of roles, never from what was given (no prototype pollution, no other keys)', () => {
  const polluted = JSON.parse('{"__proto__":{"bg":"#ff0000"},"constructor":{"prototype":{"bg":"#ff0000"}},"bg":"#112233","evil":"#ff0000","toString":"#ff0000","hasOwnProperty":"#ff0000"}');
  const out = store.sanitizeColors(polluted);
  assert.deepEqual(out, { bg: '#112233' }); assert.equal(Object.getPrototypeOf(out), Object.prototype); assert.equal({}.bg, undefined);
  Object.prototype.bg = '#ff0000';
  try { assert.deepEqual(store.sanitizeColors({}), {}, 'a colour inherited from Object.prototype is not the given one'); assert.deepEqual(store.sanitize({}).colors, {}); } finally { delete Object.prototype.bg; }
  const many = {}; for (let i = 0; i < 100000; i++) many['k' + i] = '#ffaa00'; many.text = '#010203';
  const before = process.hrtime.bigint(); assert.deepEqual(store.sanitizeColors(many), { text: '#010203' }); assert.ok(Number(process.hrtime.bigint() - before) / 1e6 < 50, 'a hundred thousand keys cost nothing: only the twelve roles are looked at');
  for (const odd of [null, undefined, 5, 'x', true, [], [['bg', '#ff0000']], () => 1]) assert.deepEqual(store.sanitizeColors(odd), {});
});

test('theme.cjs: the css text is custom properties and nothing else', () => {
  assert.equal(store.sanitizeCss(CSS), CSS);
  assert.equal(store.sanitizeCss(decl('a', 'aabbccdd', '#11223344')), decl('a', 'aabbccdd', '#11223344'), 'a colour with transparency (8 digits)');
  assert.equal(store.sanitizeCss('--bg:#112233;--mint:#aabbcc;' + CSS), '--bg:#112233;--mint:#aabbcc;' + CSS, 'the seven custom properties of the style sheet');
  for (const bad of ['--bg:#1122334;', '--bg:#11223344;', '--accent:#112233;', '--reader:#112233;', '--pv-bg:#112233;', '--bg:red;']) assert.equal(store.sanitizeCss(bad), '', bad);
  assert.equal(store.sanitizeSide('--text:#112233;--muted:#445566;--mint:#778899;'), '--text:#112233;--muted:#445566;--mint:#778899;', 'what the left menu reads with its own ink');
  for (const bad of ['--bg:#112233;', '--t-a-aabbcc:#111111;', '--text:#11223344;', '--text:red;', '', 5]) assert.equal(store.sanitizeSide(bad), '', String(bad));
  assert.equal(store.sanitizeCss(decl('a', 'aabbcc', '#111111') + decl('a', 'aabbcc', '#222222')), decl('a', 'aabbcc', '#222222'), 'one declaration for a name, the last counts');
  const hostile = ['', ' ', ';', '}body{display:none', decl('a', 'aabbcc', '#111111') + '}body{display:none', '}body{display:none;' + decl('a', 'aabbcc', '#111111'), decl('a', 'aabbcc', '#111111').slice(0, -1), decl('a', 'aabbcc', '#111111') + ' ', ' ' + decl('a', 'aabbcc', '#111111'),
    decl('a', 'aabbcc', '#111111') + '\n' + decl('b', 'aabbcc', '#111111'), decl('a', 'aabbcc', 'url(https://evil.example/x)'), decl('a', 'aabbcc', '#111111 !important'), decl('a', 'aabbcc', '#111111/*'), decl('a', 'aabbcc', '#111111') + '*{display:none}', '--t-a-aabbcc:#111111;background:red;', 'background:red;', '--x-a-aabbcc:#111111;', '--T-a-aabbcc:#111111;', '--t-A-aabbcc:#111111;', '--t-a-AABBCC:#111111;', '--t-a-aabbcc:#AAAAAA;', '--t-a-aabbc:#111111;', '--t-a-aabbccd:#111111;', '--t-a-aabbcc:#11111;', '--t-a-aabbcc:#1111111;', '--t-a-aabbcc:red;', '--t-a-aabbcc:var(--x);', '--t-a-aabbcc:#111111;;', ';--t-a-aabbcc:#111111;', '--t-:#111111;', '--t--aabbcc:#111111;', '--t-1a-aabbcc:#111111;', '--t-' + 'a'.repeat(25) + '-aabbcc:#111111;', '--t-a-aabbcc:#111111;</style><script>alert(1)</script>', '</style>', '\\2d\\2d t-a-aabbcc:#111111;', 5, null, undefined, [], {}, ['--t-a-aabbcc:#111111;']];
  for (const text of hostile) assert.equal(store.sanitizeCss(text), '', JSON.stringify(text));
  assert.equal(store.sanitizeCss(CSS + 'x'.repeat(store.MAX_CSS_CHARS)), '', 'too long');
  const many = count => Array.from({ length: count }, (_, i) => decl('a', i.toString(16).padStart(6, '0'), '#111111')).join('');
  assert.equal(store.sanitizeCss(many(store.MAX_DECLARATIONS)), many(store.MAX_DECLARATIONS)); assert.equal(store.sanitizeCss(many(store.MAX_DECLARATIONS + 1)), '', 'too many');
  const before = process.hrtime.bigint(); for (const text of ['a'.repeat(store.MAX_CSS_CHARS - 1) + ';', ('--t-a-aabbcc:#11;').repeat(2800), '--t-' + 'a'.repeat(40000) + ';', ';'.repeat(40000), 'x'.repeat(5e6)]) store.sanitizeCss(text);
  assert.ok(Number(process.hrtime.bigint() - before) / 1e6 < 100, 'no pattern that takes long on a long text');
});

test('theme.cjs: a theme is colours, and the css and engine number that go with them; css without colours is nothing', () => {
  assert.deepEqual(store.sanitize(null), { v: 1, engine: 0, colors: {}, root: '', side: '' });
  assert.deepEqual(store.sanitize({ colors: { panel: '#ffffff' }, root: CSS, engine: 3 }), { v: 1, engine: 3, colors: { panel: '#ffffff' }, root: CSS, side: '' });
  assert.deepEqual(store.sanitize({ colors: {}, root: CSS, side: '--text:#112233;', engine: 3 }), { v: 1, engine: 0, colors: {}, root: '', side: '' }, 'no colour changed: no css');
  assert.deepEqual(store.sanitize({ colors: { panel: '#ffffff' }, root: CSS, side: '--text:#112233;', engine: 3 }), { v: 1, engine: 3, colors: { panel: '#ffffff' }, root: CSS, side: '--text:#112233;' });
  assert.deepEqual(store.sanitize({ colors: { panel: '#ffffff' }, root: CSS, side: '}body{display:none', engine: 3 }), { v: 1, engine: 3, colors: { panel: '#ffffff' }, root: CSS, side: '' }, 'a side text that is refused is left out; the rest stands');
  assert.deepEqual(store.sanitize({ colors: { panel: '#ffffff' }, root: '}body{display:none', engine: 3 }), { v: 1, engine: 0, colors: { panel: '#ffffff' }, root: '', side: '' }, 'colours with a css text that is refused: the page works the css out again');
  for (const engine of [-1, 1.5, 70000, '3', null, NaN, Infinity, {}, []]) assert.equal(store.sanitize({ colors: { panel: '#ffffff' }, root: CSS, engine }).engine, 0, String(engine));
  for (const odd of [undefined, 5, 'x', [], true]) assert.deepEqual(store.sanitize(odd), store.sanitize(null));
  assert.equal(store.isEmpty(store.sanitize(null)), true); assert.equal(store.isEmpty(store.sanitize({ colors: { bg: '#112233' } })), false);
  const again = store.sanitize(store.sanitize({ colors: { panel: '#ffffff' }, root: CSS, engine: 3 })); assert.deepEqual(again, store.sanitize(again), 'a theme that was checked is checked the same again');
});

test('theme.cjs: the colour of the window is the saved main background; anything else is the colour of today (Electron makes a colour it cannot read white)', () => {
  assert.equal(store.windowBackground(store.sanitize({ colors: { bg: '#F4EFE6' } })), '#f4efe6');
  assert.equal(store.windowBackground(store.sanitize(null)), '#10151b'); assert.equal(store.windowBackground(null), '#10151b'); assert.equal(store.windowBackground({}), '#10151b');
  for (const bad of ['', 'red', '#fff', '#10151bff', ' #10151b', 5, null, {}]) assert.equal(store.windowBackground({ colors: { bg: bad } }), '#10151b', JSON.stringify(bad));
});

const HEAD = '<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><title>Leaf</title>  <script type="module" crossorigin src="/assets/index-x.js"></script>\n  <link rel="stylesheet" crossorigin href="/assets/index-x.css">\n</head>\n<body>\n<p>hello</p></body></html>';
test('theme.cjs: the page with the colours in its head, after the link to the style sheet; no colours: the very same page', () => {
  const theme = { colors: { bg: '#f4efe6', panel: '#ffffff' }, root: CSS, engine: 2 };
  const page = store.inject(HEAD, theme);
  assert.ok(page.indexOf('<link rel="stylesheet"') < page.indexOf('<style id="leaf-theme">') && page.indexOf('</style>') < page.indexOf('<script type="application/json" id="leaf-theme-data">') && page.indexOf('leaf-theme-data') < page.indexOf('</head>') && page.endsWith(HEAD.slice(HEAD.indexOf('</head>'))), 'last in the head, after the link');
  assert.equal(page.replace(/<style id="leaf-theme">[\s\S]*?<\/style><script type="application\/json" id="leaf-theme-data">[\s\S]*?<\/script>/, ''), HEAD, 'nothing else changed');
  assert.match(page, /<style id="leaf-theme">html:root\{--t-panel-171e26:#ffffff;--t-line-2a3541:#cccccc;\}<\/style>/);
  assert.ok(store.inject(HEAD, { ...theme, side: '--text:#112233;--mint:#445566;' }).includes('<style id="leaf-theme">html:root{--t-panel-171e26:#ffffff;--t-line-2a3541:#cccccc;}html:root .sidebar{--text:#112233;--mint:#445566;}</style>'), 'the left menu has a rule of its own');
  const data = JSON.parse(page.match(/id="leaf-theme-data">([\s\S]*?)<\/script>/)[1]); assert.deepEqual(data, { v: 1, engine: 2, colors: { bg: '#f4efe6', panel: '#ffffff' } });
  assert.strictEqual(store.inject(HEAD, null), HEAD); assert.strictEqual(store.inject(HEAD, { colors: {} }), HEAD); assert.strictEqual(store.inject(HEAD, store.sanitize(null)), HEAD);
  assert.equal(store.inject('<p>no head</p>', theme), '<p>no head</p>'); assert.equal(store.inject(null, theme), null);
  assert.ok(store.inject(HEAD.replace('</head>', '</HEAD>'), theme).includes('leaf-theme-data'), 'an upper case end of the head too');
  const twice = HEAD.replace('<p>hello</p>', '<script>var s="</head>"</script>'); const out = store.inject(twice, theme); assert.ok(out.indexOf('leaf-theme-data') < out.indexOf('<body>'), 'the first end of the head');
});

test('theme.cjs: whatever theme the caller holds, only checked colours and css reach the page; a text that looks like a replace() pattern is not one', () => {
  const evil = { colors: { bg: '</script><script>alert(1)</script>', panel: '#ffffff', text: '$&$`$\'$1' }, root: '--t-panel-171e26:#ffffff;</style><script>alert(2)</script>', engine: '</script>' };
  const page = store.inject(HEAD, evil);
  assert.equal((page.match(/<script/g) || []).length, 2 + 0, 'the module script and the data script, no other'); assert.equal((page.match(/<style/g) || []).length, 0, 'the css was refused');
  assert.ok(!page.includes('alert') && !page.includes('$&') && !page.includes("$'"));
  const ok = store.inject(HEAD, { colors: { panel: '#ffffff' }, root: '--t-panel-171e26:#ffffff;' });
  assert.ok(ok.includes('<style id="leaf-theme">html:root{--t-panel-171e26:#ffffff;}</style>'));
  assert.equal(store.jsonForHtml({ a: '</script><!--<script>&\u2028\u2029' }).match(/[<>&\u2028\u2029]/g), null, 'the text of a JSON script element has none of the characters that can end it');
  assert.deepEqual(JSON.parse(store.jsonForHtml({ a: '</script><!--<script>&\u2028\u2029' })), { a: '</script><!--<script>&\u2028\u2029' }, 'and says the same');
});

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-theme-')); }
test('theme.cjs: kept in theme.json, read back, written whole; a missing, damaged, too big or foreign file is the theme of nobody who changed anything', () => {
  const folder = tmp(); try {
    const none = store.sanitize(null);
    assert.deepEqual(store.read(folder), none, 'no file');
    const theme = { colors: { panel: '#ffffff', bg: '#f4efe6' }, root: CSS, engine: 4 };
    assert.deepEqual(store.write(folder, theme), store.sanitize(theme)); assert.deepEqual(store.read(folder), store.sanitize(theme));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(folder, 'theme.json'), 'utf8')), store.sanitize(theme)); assert.deepEqual(fs.readdirSync(folder), ['theme.json'], 'no temporary file is left behind');
    store.write(folder, { colors: { text: '#000000' }, root: 'rubbish', engine: 1 }); assert.deepEqual(store.read(folder), { v: 1, engine: 0, colors: { text: '#000000' }, root: '', side: '' });
    store.write(folder, null); assert.deepEqual(store.read(folder), none, 'written with nothing: nothing');
    for (const text of ['', '{', 'not json', '[]', 'null', '5', '"x"', '{"colors":"x"}', '{"colors":[]}', '{"colors":{"bg":5}}', '{"colors":{"bg":"red"}}', '{"v":99}']) { fs.writeFileSync(path.join(folder, 'theme.json'), text); assert.deepEqual(store.read(folder), none, JSON.stringify(text)); }
    fs.writeFileSync(path.join(folder, 'theme.json'), '\uFEFF{"colors":{"bg":"#f4efe6"}}'); assert.deepEqual(store.read(folder).colors, { bg: '#f4efe6' }, 'a file from Notepad (a byte order mark first)');
    fs.writeFileSync(path.join(folder, 'theme.json'), '{"colors":{"bg":"#f4efe6"},"pad":"' + 'x'.repeat(store.MAX_FILE_BYTES) + '"}'); assert.deepEqual(store.read(folder), none, 'a file of a megabyte is not read');
    fs.writeFileSync(path.join(folder, 'theme.json'), '{"__proto__":{"colors":{"bg":"#ff0000"}},"colors":{"bg":"#112233"}}'); assert.deepEqual(store.read(folder).colors, { bg: '#112233' });
    assert.deepEqual(store.read(path.join(folder, 'no such folder')), none); assert.throws(() => store.write(path.join(folder, 'no such folder'), theme), 'a folder that is not there cannot be written to: the caller hears of it');
    store.write(folder, theme); fs.mkdirSync(path.join(folder, 'theme.json.tmp')); assert.throws(() => store.write(folder, { colors: { text: '#000000' } })); assert.deepEqual(store.read(folder).colors, { panel: '#ffffff', bg: '#f4efe6' }, 'a write that fails leaves the old colours');
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('theme.cjs: a move over the old file that Windows refuses for a moment is tried again, then the file is written where it is; any other error is the caller\'s', () => {
  const make = failures => { const log = { written: [], renamed: 0, unlinked: [], slept: [] }, fake = { writeFileSync: (file, text) => log.written.push([path.basename(file), JSON.parse(text)]), renameSync: () => { log.renamed++; const error = failures[log.renamed - 1]; if (error) throw Object.assign(new Error(error), { code: error }); }, unlinkSync: file => log.unlinked.push(path.basename(file)) }; return { log, io: { fs: fake, sleep: milliseconds => log.slept.push(milliseconds) } }; };
  const theme = { colors: { panel: '#ffffff' }, root: decl('panel', '171e26', '#ffffff'), engine: 1 }, expected = store.sanitize(theme);
  const ok = make([]); store.write('C:\\data', theme, ok.io); assert.deepEqual(ok.log.written, [['theme.json.tmp', expected]]); assert.equal(ok.log.renamed, 1); assert.deepEqual(ok.log.slept, []);
  const busy = make(['EPERM', 'EBUSY', 'EACCES']); store.write('C:\\data', theme, busy.io); assert.equal(busy.log.renamed, 4); assert.deepEqual(busy.log.slept, [15, 30, 45]); assert.equal(busy.log.written.length, 1); assert.deepEqual(busy.log.unlinked, []);
  const stuck = make(Array(6).fill('EPERM')); store.write('C:\\data', theme, stuck.io); assert.equal(stuck.log.renamed, store.RENAME_TRIES); assert.deepEqual(stuck.log.slept, [15, 30, 45, 60]); assert.deepEqual(stuck.log.written.map(item => item[0]), ['theme.json.tmp', 'theme.json']); assert.deepEqual(stuck.log.unlinked, ['theme.json.tmp']);
  const full = make(['ENOSPC']); assert.throws(() => store.write('C:\\data', theme, full.io), /ENOSPC/); assert.equal(full.log.renamed, 1); assert.deepEqual(full.log.slept, []); assert.deepEqual(full.log.unlinked, ['theme.json.tmp'], 'and the temporary file goes');
  const locked = make(Array(6).fill('EPERM')); locked.io.fs.writeFileSync = (file, text) => { locked.log.written.push([path.basename(file)]); if (path.basename(file) === 'theme.json') throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); };
  assert.throws(() => store.write('C:\\data', theme, locked.io), /EBUSY/); assert.deepEqual(locked.log.slept, [15, 30, 45, 60], 'a file that stays locked: the same tries, then the caller hears of it'); assert.deepEqual(locked.log.unlinked, ['theme.json.tmp'], 'no temporary file is left behind');
});

test('theme.cjs: --default-colors on the command line (not the program, not a book) asks for the colours of today', () => {
  assert.equal(store.wantsDefaultColors(['C:\\Leaf\\Leaf Book Library.exe', '--default-colors']), true); assert.equal(store.wantsDefaultColors(['x', '--DEFAULT-COLORS']), true); assert.equal(store.wantsDefaultColors(['--default-colors']), false, 'the first one is the program');
  for (const argv of [['x'], ['x', '--default-color'], ['x', 'default-colors'], ['x', '--default-colors=1'], ['x', 'C:\\books\\--default-colors.epub'], null, undefined, 'x', [], [null, 5]]) assert.equal(store.wantsDefaultColors(argv), false, JSON.stringify(argv));
});
