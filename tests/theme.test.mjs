// Run with: node --test
// theme.js (1.9.14, Settings > Customization): the colours that can be chosen, what comes out of them (custom properties for the page, the colours of a text book's page), the check that stops unreadable
// palettes, and that all of it is accepted by the server (theme.cjs) in the form it is sent. The engine and the colour maths have their own tests (theme-engine.test.mjs, theme-color.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as theme from '../src/renderer/theme.js';
import { TOKENS } from '../src/renderer/theme-tokens.js';
import { contrast, relLuminance } from '../src/renderer/theme-color.js';
import { inkOn } from '../src/renderer/theme-engine.js';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const store = require('../src/main/theme.cjs');

const NAVY = { bg: '#1b2a4a' }, PAPER = { bg: '#f4f1ea' }, SEPIA_READING = { reader: '#f1ecdf' }, MID_GREY = { bg: '#808080' };
const ALL = { bg: '#1b2a4a', side: '#223344', panel: '#2c3e66', line: '#556677', text: '#ffd700', muted: '#bbbbbb', accent: '#ff4081', reader: '#f1ecdf', readerText: '#222222', readerAccent: '#d81b60', danger: '#ff0000', warn: '#ffff00' };

test('colour text: #abc, abc and #AABBCC are colours; anything else is not', () => {
  assert.equal(theme.normalizeHex('#AABBCC'), '#aabbcc'); assert.equal(theme.normalizeHex('abc'), '#aabbcc'); assert.equal(theme.normalizeHex(' #ABC '), '#aabbcc'); assert.equal(theme.normalizeHex('ff0000'), '#ff0000');
  for (const bad of ['', '#', '#12', '#1234', '#12345', '#1234567', 'red', 'rgb(1,2,3)', '#gggggg', null, undefined, 5, {}, '#aabbcc00']) assert.equal(theme.normalizeHex(bad), '', String(bad));
  assert.deepEqual(theme.sanitize({ bg: 'abc', side: 'x', nonsense: '#ffffff', text: '#FFF', __proto__: { muted: '#000000' } }), { bg: '#aabbcc', text: '#ffffff' });
  for (const odd of [null, undefined, 5, 'x', [], [['bg', '#ffffff']]]) assert.deepEqual(theme.sanitize(odd), {});
});

test('nothing chosen: nothing is written (the look is exactly what it always was), and choosing the colour a role has anyway is no choice', () => {
  assert.equal(theme.cssFor({}), ''); assert.deepEqual(theme.declsFor({}), { root: '', side: '' }); assert.equal(theme.cssFor(null), '');
  assert.deepEqual(theme.canonical({}), {});
  for (const role of theme.ROLES) { assert.deepEqual(theme.canonical({ [role.id]: role.def.toUpperCase() }), {}, role.id); assert.equal(theme.cssFor({ [role.id]: role.def }), '', role.id); }
  assert.deepEqual(theme.effective({}), Object.fromEntries(theme.ROLES.map(role => [role.id, role.def])), 'the colours of every role are the ones it always had');
  assert.deepEqual(theme.problems({}), [], 'and the defaults have nothing that is hard to read');
  const paper = theme.readerPaper({}); assert.deepEqual(paper, { surround: '#101317', page: '#171b20', text: '#e7e4dd', link: '#a9d7b8' }, 'the page of a text book: the colours of reader.js before 1.9.14');
});

test('a choice: the roles that follow it move, the others stay; a role that follows the background is kept when it is pinned to its old colour', () => {
  const eff = theme.effective(NAVY);
  assert.equal(eff.bg, '#1b2a4a'); assert.notEqual(eff.side, '#080b0f'); assert.notEqual(eff.panel, '#171e26'); assert.equal(eff.reader, '#101317', 'the reading mode does not follow the main background');
  assert.deepEqual(theme.canonical({ bg: '#1b2a4a', side: '#080b0f' }), { bg: '#1b2a4a', side: '#080b0f' }, 'a left menu pinned to its old colour is a choice');
  assert.equal(theme.effective({ bg: '#1b2a4a', side: '#080b0f' }).side, '#080b0f');
  assert.deepEqual(theme.canonical({ text: '#ffd700', bg: '#10151B' }), { text: '#ffd700' }, 'the old background is no choice');
  const r = theme.effective(SEPIA_READING); assert.equal(r.reader, '#f1ecdf'); assert.ok(relLuminance(r.readerText) < 0.1, 'dark reading text on a light reading background'); assert.equal(r.bg, '#10151b', 'the library does not follow the reading background');
  assert.deepEqual(theme.canonical(ALL), ALL, 'twelve choices are twelve choices');
});

test('the custom properties: only what differs, or all of them (a preview); the page background and the left menu; the left menu reads dark-on-light with its own ink', () => {
  const some = theme.declsFor({ accent: '#ff4081' });
  assert.ok(some.root.includes('--mint:#ff4081;') && !some.root.includes('--bg:') && !some.root.includes('--panel:'), 'the seven properties that did not move are not written');
  assert.ok(some.root.split(';').filter(Boolean).length < TOKENS.length, 'and neither are the tokens that did not move');
  const full = theme.declsFor({}, { full: true }), count = full.root.split(';').filter(Boolean).length;
  assert.equal(count, TOKENS.filter(item => !item.js).length + 7, 'a preview of "nothing chosen" says every colour, so that it wins over colours that were saved');
  assert.equal(full.side, '--text:#f1f3f1;--muted:#94a1ad;--mint:#b9e5c9;');
  assert.equal(theme.cssFor({ accent: '#ff4081' }).startsWith('html:root{'), true); assert.equal(theme.cssFor({ accent: '#ff4081' }, { scope: '#a,#b' }).startsWith('#a,#b{'), true);
  assert.ok(!theme.cssFor(PAPER, { scope: '#a' }).includes('.sidebar'), 'the left menu rule belongs to the page, not to another scope');
  const dark = theme.declsFor({ bg: '#f4f1ea', side: '#1b2a4a' }); assert.ok(dark.side.includes('--text:') && dark.side.includes('--muted:') && dark.side.includes('--mint:'), 'a dark menu on a light page has its own ink');
  assert.ok(contrast(dark.side.match(/--text:(#[0-9a-f]{6})/)[1], '#1b2a4a') >= 4.5, 'light on the dark menu');
  assert.equal(theme.declsFor(PAPER).side, '', 'a light menu on a light page reads with the ink of the page');
});

test('what the server accepts: every palette gives declarations that theme.cjs keeps whole, within its limits, in a body below the limit', () => {
  const palettes = [NAVY, PAPER, MID_GREY, SEPIA_READING, ALL, { bg: '#000000' }, { bg: '#ffffff' }, { accent: '#ff00ff' }, { panel: '#ffffff', side: '#000000' }, { reader: '#ffffff', readerText: '#101010' }];
  for (const colors of palettes) {
    for (const full of [false, true]) {
      const { root, side } = theme.declsFor(colors, { full });
      assert.equal(store.sanitizeCss(root), root, JSON.stringify(colors) + ' root'); assert.equal(store.sanitizeSide(side), side || '', JSON.stringify(colors) + ' side');
      assert.ok(root.split(';').filter(Boolean).length <= store.MAX_DECLARATIONS && root.length <= store.MAX_CSS_CHARS);
    }
    const body = { colors: theme.canonical(colors), root: theme.declsFor(colors).root, side: theme.declsFor(colors).side, engine: theme.VERSION };
    assert.ok(JSON.stringify(body).length < 64 * 1024, 'below the body limit of the route');
    assert.equal(store.isThemeBody(body), true);
    const clean = store.sanitize(body); assert.deepEqual(clean.colors, body.colors, 'the colours are kept'); assert.equal(clean.root, body.root, 'and so is the css'); assert.equal(clean.side, body.side); assert.equal(clean.engine, theme.VERSION);
  }
  const everything = theme.declsFor(ALL, { full: true }).root; assert.ok(everything.length < store.MAX_CSS_CHARS / 2, 'with every colour moved the text is ' + everything.length + ' characters');
  for (const [name, role] of [['bg', '#12345'], ['text', 'red']]) assert.equal(theme.sanitize({ [name]: role })[name], undefined);
  for (const colors of palettes) for (const [role, hex] of Object.entries(theme.canonical(colors))) assert.ok(store.sanitizeColors({ [role]: hex })[role] === hex, 'the server keeps ' + role + ' ' + hex);
});

test('the halo of the reader texts (title, notes, page numbers) is black on a dark reading background and a light one behind dark text on a light reading background', () => {
  const halo = colors => theme.declsFor(colors, { full: true }).root.match(/--t-sreaderreader-000000:(#[0-9a-f]{6});/)[1];
  assert.equal(halo({}), '#000000'); assert.ok(relLuminance(halo({ reader: '#202020' })) < 0.01);
  assert.ok(relLuminance(halo(SEPIA_READING)) > 0.8, 'light behind dark text on a sepia reading background: ' + halo(SEPIA_READING));
  assert.ok(relLuminance(halo({ reader: '#ffffff' })) > 0.95);
});

test('the guard: colours whose text cannot be read are refused (blocking), faint ones only warned about; the defaults and the usual palettes pass', () => {
  assert.deepEqual(theme.problems(NAVY).filter(item => item.blocking), []); assert.deepEqual(theme.problems(PAPER).filter(item => item.blocking), []); assert.deepEqual(theme.problems(SEPIA_READING).filter(item => item.blocking), []);
  assert.deepEqual(theme.problems(MID_GREY).filter(item => item.blocking), [], 'mid-tone backgrounds are warned about at most (neither black nor white reads far better)');
  assert.deepEqual(theme.problems({ bg: '#f4f1ea', side: '#1b2a4a' }).filter(item => item.blocking), [], 'a dark left menu on a light page is fine: the menu reads with its own (mirrored) ink');
  const same = theme.problems({ text: '#10151b' }); assert.ok(same.some(item => item.blocking && item.roles[0] === 'text' && item.roles[1] === 'bg'), 'text the colour of the background');
  const light = theme.problems({ bg: '#ffffff', text: '#f1f3f1' }); assert.ok(light.some(item => item.blocking), 'light text on a white background');
  assert.ok(theme.problems({ panel: '#f1f3f1' }).some(item => item.blocking && item.roles.includes('panel')), 'light text on light cards');
  assert.ok(theme.problems({ reader: '#101317', readerText: '#101317' }).some(item => item.blocking && item.roles.includes('reader')));
  assert.ok(theme.problems({ accent: '#10151b' }).some(item => item.blocking && item.roles[0] === 'accent'), 'an accent the colour of the background');
  assert.ok(theme.problems({ muted: '#10151b' }).some(item => item.blocking && item.roles[0] === 'muted'));
  const faint = theme.problems({ text: '#667886' }); assert.ok(faint.length && faint.every(item => !item.blocking), 'a text that is a little faint is a warning, not a refusal');
  for (const item of theme.problems({ text: '#10151b' })) { assert.equal(typeof item.text, 'string'); assert.ok(item.ratio >= 0 && item.min >= 2); }
  assert.ok(contrast(theme.effective(PAPER).text, '#f4f1ea') >= 7, 'derived text on paper');
});

test('the page of a text book follows the reading colours: dark text on a light page and the other way round; links stay readable', () => {
  for (const colors of [SEPIA_READING, { reader: '#ffffff' }, { reader: '#1b2a4a' }, { reader: '#000000' }, { reader: '#808080' }]) {
    const paper = theme.readerPaper(colors);
    for (const value of Object.values(paper)) assert.match(value, /^#[0-9a-f]{6}$/);
    assert.ok(contrast(paper.text, paper.page) >= 4.5, JSON.stringify(colors) + ' text on the page ' + contrast(paper.text, paper.page).toFixed(2));
    assert.ok(contrast(paper.link, paper.page) >= 2.9, JSON.stringify(colors) + ' link on the page ' + contrast(paper.link, paper.page).toFixed(2));
    assert.equal(paper.surround, colors.reader);
  }
  const sepia = theme.readerPaper(SEPIA_READING); assert.ok(relLuminance(sepia.page) > 0.6 && relLuminance(sepia.text) < 0.1);
  assert.deepEqual(theme.readerPaper({ bg: '#f4f1ea' }), theme.readerPaper({}), 'the main background does not touch the reading page');
  assert.equal(theme.readerPaper({ readerText: '#ffd700' }).text, '#ffd700');
});

test('the saved colours: this module holds them for the reader (setSaved) and says which way of working them out made them', () => {
  assert.deepEqual(theme.savedColors(), {}); assert.equal(theme.savedEngine(), 0);
  theme.setSaved({ bg: '#1b2a4a', text: 'nonsense' }); assert.deepEqual(theme.savedColors(), { bg: '#1b2a4a' }); assert.equal(theme.savedEngine(), theme.VERSION);
  theme.setSaved({}); assert.deepEqual(theme.savedColors(), {});
  assert.equal(typeof theme.VERSION, 'number'); assert.ok(Number.isInteger(theme.VERSION) && theme.VERSION >= 1 && theme.VERSION <= 65535, 'what the server keeps as the engine number');
});

test('review fixes of the engine: an OLED black page keeps its cards, menu and borders apart; a mirrored ink is lifted; a label on a mid-tone fill finds the better side; the guard measures a chosen alert color', () => {
  const token = (colors, name) => theme.declsFor(colors, { full: true }).root.match(new RegExp(name + ':(#[0-9a-f]{6})'))[1];
  const black = theme.effective({ bg: '#000000' });
  assert.ok(contrast(black.panel, black.bg) >= 1.08, 'cards on a black page: ' + black.panel); assert.ok(contrast(black.line, black.bg) >= 1.3, 'borders on a black page: ' + black.line); assert.notEqual(black.side, black.bg, 'the menu of a black page');
  assert.ok(contrast(token({ bg: '#000000' }, '--t-spanelpanel-192129'), black.bg) >= 1.08, 'the dialog on a black page'); assert.ok(contrast(token({ bg: '#000000' }, '--t-spanelpanel-232d36'), black.panel) >= 1.04, 'a hover tier on a black page is not the card itself');
  assert.equal(theme.effective({ bg: '#0a0a0a' }).panel, '#111214', 'a page as dark as the darkest default surface is worked as before');
  const darkMenu = { bg: '#ffffff', side: '#0a0a0a' }, bases = theme.effective(darkMenu), side = theme.declsFor(darkMenu).side;
  const inkOf = name => side.match(new RegExp(name + ':(#[0-9a-f]{6})'))[1];
  assert.ok(contrast(inkOf('--text'), bases.side) >= 7 && contrast(inkOf('--muted'), bases.side) >= 5 && contrast(inkOf('--mint'), bases.side) >= 7, 'a dark menu on a light page reads at 7 to 1 with its own inks');
  assert.ok(contrast(token({ bg: '#ffffff' }, '--t-swarnreader-ffe45c'), '#101317') >= 3, 'the focus ring of the reading page under a light main background is seen on its dark reading page');
  assert.ok(contrast(token({ bg: '#ffffff' }, '--t-mdangerreader-ff3b30'), '#101317') >= 4.5, 'the quit x of the reader, the same');
  assert.ok(contrast(token({ reader: '#f1ecdf' }, '--t-swarnreader-ffe45c'), '#f1ecdf') >= 4.5, 'and on a light reading page');
  for (const accent of ['#5a8653', '#2a7620', '#5b9a4a']) { const label = token({ accent }, '--t-opanel-17231b'); assert.ok(contrast(label, accent) >= 4.5, 'the label on an accent button of ' + accent + ': ' + label); }
  assert.ok(theme.problems({ danger: '#cc0000' }).some(item => item.blocking && item.roles[0] === 'danger'), 'an Alert red that cannot be read'); assert.ok(theme.problems({ warn: '#10151b' }).some(item => item.blocking && item.roles[0] === 'warn'));
  assert.deepEqual(theme.problems({ bg: '#ffffff' }).filter(item => item.roles[0] === 'danger' || item.roles[0] === 'warn'), [], 'the alert colors worked out from the main background are not measured (they are made to read)');
  assert.deepEqual(theme.problems({ danger: '#ff8a80' }), [], 'a pastel red on the dark default');
});

test('the guard: every limit is where the README says it is - refused below 3 / 2 / 3 / 3 / 3 / 3 / 2.5 to 1, only a warning below 4.5 / 3 / 4.5 / 4.5 / 4.5 / 4.5 / 3 to 1', () => {
  const LIMITS = [['text', ['bg', 'side', 'panel'], 3, 4.5], ['muted', ['bg', 'side', 'panel'], 2, 3], ['accent', ['bg', 'side', 'panel'], 3, 4.5], ['danger', ['bg', 'panel'], 3, 4.5], ['warn', ['bg', 'panel'], 3, 4.5], ['readerText', ['reader'], 3, 4.5], ['readerAccent', ['reader'], 2.5, 3]];
  let refused = 0, warned = 0, fine = 0;
  for (const [ink, surfaces, must, should] of LIMITS) {
    for (let level = 0; level <= 255; level += 3) {
      const hex = '#' + level.toString(16).padStart(2, '0').repeat(3), colors = { [ink]: hex }, bases = theme.effective(colors);
      const worst = Math.min(...surfaces.map(surface => contrast(surface === 'side' ? inkOn(bases, ink, 'side', true) : bases[ink], bases[surface])));
      const found = theme.problems(colors).filter(item => item.roles[0] === ink);
      const want = worst < must ? 'refused' : worst < should ? 'warned' : 'fine', got = !found.length ? 'fine' : found[0].blocking ? 'refused' : 'warned';
      assert.equal(got, want, ink + ' ' + hex + ' measures ' + worst.toFixed(2) + ' (refused below ' + must + ', warned below ' + should + ')');
      if (want === 'refused') refused++; else if (want === 'warned') warned++; else fine++;
    }
  }
  assert.ok(refused > 20 && warned > 5 && fine > 20, 'the scan crosses every limit: ' + [refused, warned, fine]);
});

test('the page of a text book follows the saved colours (reader.js: bookPaper and foliateDarkPage); theme.js reads the colours the server put in the page, and nothing when there are none or they are damaged', async () => {
  const reader = fs.readFileSync(new URL('../src/renderer/reader.js', import.meta.url), 'utf8');
  assert.ok(reader.includes("import { readerPaper, savedColors } from './theme.js';") && reader.includes('function bookPaper(){return readerPaper(savedColors());}'));
  assert.ok(reader.includes("function foliateDarkPage(){const paper=bookPaper();return 'html{background:'+paper.page+';color:'+paper.text+'}body{color:'+paper.text+'}a{color:'+paper.link+'}';}"));
  assert.ok(reader.includes('themes.default') || reader.includes('bookPaper()'), 'the EPUB theme asks for it too');
  const read = async (document, tag) => { const before = globalThis.document; globalThis.document = document; try { return await import('../src/renderer/theme.js?saved=' + tag); } finally { globalThis.document = before; } };
  const withData = data => ({ getElementById: id => (id === 'leaf-theme-data' ? { textContent: data } : null) });
  const good = await read(withData(JSON.stringify({ colors: { bg: '#f4f1ea', reader: '#f1ecdf', junk: 'x' }, engine: 1 })), 'good');
  assert.deepEqual(good.savedColors(), { bg: '#f4f1ea', reader: '#f1ecdf' }, 'only colours of roles, in canonical form'); assert.equal(good.savedEngine(), 1);
  assert.ok(relLuminance(good.readerPaper(good.savedColors()).page) > 0.5, 'a light reading background gives a light page of a text book');
  for (const [tag, document] of [['damaged', withData('{not json')], ['empty', withData('')], ['none', { getElementById: () => null }], ['no document', undefined]]) { const mod = await read(document, tag); assert.deepEqual(mod.savedColors(), {}, tag); assert.equal(mod.savedEngine(), 0, tag); }
  const set = await read(withData('{}'), 'set'); set.setSaved({ reader: '#101010' }); assert.deepEqual(set.savedColors(), { reader: '#101010' }, 'Settings saving new colours: the reader has them at once'); assert.equal(set.savedEngine(), set.VERSION);
  assert.deepEqual(theme.readerPaper({}), { surround: '#101317', page: '#171b20', text: '#e7e4dd', link: '#a9d7b8' }, 'no colours: the page of a text book as it always was');
});

test('a chosen dark Warning amber: the focus ring of the reading page and the drop marker of Move Pages are lighter than the pick on a dark surface and darker on a light one (they stay seen)', () => {
  const token = (colors, name) => theme.declsFor(colors, { full: true }).root.match(new RegExp(name + ':(#[0-9a-f]{6})'))[1];
  for (const warn of ['#6b5b00', '#7a6500', '#755b10', '#8a7000', '#806000']) for (const base of [{}, { bg: '#ffffff' }]) {
    const colors = { ...base, warn }; if (theme.problems(colors).some(item => item.blocking)) continue;
    assert.ok(contrast(token(colors, '--t-swarnreader-ffe45c'), '#101317') >= 3, 'the focus ring on the dark reading page: ' + warn + ' ' + JSON.stringify(base));
    assert.ok(contrast(token(colors, '--t-swarnpanel-ffd35a'), theme.effective(colors).panel) >= 3, 'the drop marker on the cards: ' + warn + ' ' + JSON.stringify(base));
  }
  assert.ok(contrast(token({ reader: '#f1ecdf', warn: '#8a7000' }, '--t-swarnreader-ffe45c'), '#f1ecdf') >= 3, 'and on a light reading page');
});
