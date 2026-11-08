// The colours of Leaf (Settings > Customization, 1.9.14). The twelve colours the person can choose (ROLES), what every other colour of the application does when they do (theme-engine.js with
// the table theme-tokens.js that was made from style.css), the custom properties that carry it to the page (cssFor / declsFor), the check that stops colours nobody could read (problems),
// and the colours of a text book's page (readerPaper). Nothing is written to the page when no colour was chosen: the style sheet is then exactly what it always was.
//
// "colors" everywhere is the map of the colours that were CHOSEN, { role: '#rrggbb' }, never the derived ones. A role that is not in it is derived from the others (the left menu, the cards, the
// text ... follow the main background; the reading text follows the reading background) or has the colour it always had.
import { TOKENS } from './theme-tokens.js';
import { DEFAULTS, effectiveBases, makeEvaluator, inkOn } from './theme-engine.js';
import { contrast, relLuminance } from './theme-color.js';

export { contrast, relLuminance };
// The number of the way the colours are worked out. The server keeps it with the colours: a page that finds another number in the saved colours works them out again.
export const VERSION = 1;

export const GROUPS = [
  { id: 'main', label: 'Main menu' },
  { id: 'reader', label: 'Reading mode' },
  { id: 'alerts', label: 'Alerts' },
];
const role = (id, group, label, follows = []) => ({ id, group, label, def: DEFAULTS[id], follows });
// follows: the roles whose choice moves this one while it is not chosen itself (what "Reset" gives back: "automatic" when there are some)
export const ROLES = [
  role('bg', 'main', 'Main background'),
  role('side', 'main', 'Left menu background', ['bg']),
  role('panel', 'main', 'Cards and panels', ['bg']),
  role('line', 'main', 'Borders and lines', ['bg']),
  role('text', 'main', 'Text', ['bg']),
  role('muted', 'main', 'Secondary text', ['bg']),
  role('accent', 'main', 'Accent', ['bg']),
  role('reader', 'reader', 'Reading background'),
  role('readerText', 'reader', 'Reading text', ['reader']),
  role('readerAccent', 'reader', 'Reading accent', ['reader']),
  role('danger', 'alerts', 'Alert red', ['bg']),
  role('warn', 'alerts', 'Warning amber', ['bg']),
];
const ROLE_IDS = ROLES.map(item => item.id);
const tokenValues = makeEvaluator(TOKENS), evaluations = new Map();
// (one palette is worked out three times in a frame of the preview, by the page, by the saved colors and by the text book's page: the last few are kept)
const evaluate = (bases) => {
  const key = JSON.stringify([bases, bases.plan]); let found = evaluations.get(key);
  if (!found) { found = tokenValues(bases); if (evaluations.size >= 12) evaluations.delete(evaluations.keys().next().value); evaluations.set(key, found); }
  return found;
};
// the seven custom properties the style sheet itself is made of (--bg ... --mint)
const VARS = [['--bg', 'bg'], ['--side', 'side'], ['--panel', 'panel'], ['--line', 'line'], ['--text', 'text'], ['--muted', 'muted'], ['--mint', 'accent']];
const SIDE_VARS = [['--text', 'text'], ['--muted', 'muted'], ['--mint', 'accent']];
const PAGE = TOKENS.find(item => item.paper === 'page'), LINK = TOKENS.find(item => item.paper === 'link');
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// "#abc", "abc", "#AABBCC" -> '#aabbcc'; anything else ''
export function normalizeHex(value) {
  let text = String(value ?? '').trim().toLowerCase();
  if (text[0] !== '#') text = '#' + text;
  if (/^#[0-9a-f]{3}$/.test(text)) text = '#' + text[1] + text[1] + text[2] + text[2] + text[3] + text[3];
  return /^#[0-9a-f]{6}$/.test(text) ? text : '';
}

// Any object in, the known roles with a valid colour out.
export function sanitize(colors) {
  const out = {};
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return out;
  for (const id of ROLE_IDS) { if (!own(colors, id)) continue; const hex = normalizeHex(colors[id]); if (hex) out[id] = hex; }
  return out;
}

// The colours of every role, chosen or derived.
export function effective(colors) {
  return { ...effectiveBases(sanitize(colors)) };
}

// The chosen colours without the ones that change nothing: a choice that is what the role would have anyway without it (the colour it always had, or the one it derives to) is no choice.
// ("Pick the old colour again" is "no change"; a left menu pinned to its old colour while the main background changes is kept, because without it the menu would follow the background.)
export function canonical(colors) {
  const set = sanitize(colors), out = {};
  for (const id of ROLE_IDS) {
    if (!set[id]) continue;
    const without = { ...set }; delete without[id];
    if (effectiveBases(without)[id] !== set[id]) out[id] = set[id];
  }
  return out;
}

// The custom properties for the colours: { root, side } as "--name:#hex;" lists. Only what differs from the style sheet, or every one with { full: true } (what a preview needs: an empty
// draft must still win over colours that were saved). `side` is what the left menu reads with its own ink (a dark menu on a light page).
export function declsFor(colors, { full = false } = {}) {
  const set = canonical(colors);
  if (!full && !Object.keys(set).length) return { root: '', side: '' };
  const bases = effectiveBases(set), values = evaluate(bases);
  let root = '', side = '';
  for (const [name, id] of VARS) if (full || bases[id] !== DEFAULTS[id]) root += name + ':' + bases[id] + ';';
  for (const item of TOKENS) { if (item.js) continue; const value = values.get(item.key); if (full || value !== item.hex) root += item.name + ':' + value + ';'; }
  for (const [name, id] of SIDE_VARS) { const ink = inkOn(bases, id, 'side', true); if (full || ink !== bases[id]) side += name + ':' + ink + ';'; }
  return { root, side };
}

// The same as css text: html:root{...} (and html:root .sidebar{...}), or another selector for the root part (the Settings window keeps the saved colours while a draft is previewed). '' when nothing differs.
export function cssFor(colors, { scope = 'html:root', full = false } = {}) {
  const { root, side } = declsFor(colors, { full });
  if (!root && !side) return '';
  return scope + '{' + root + '}' + (side && scope === 'html:root' ? 'html:root .sidebar{' + side + '}' : '');
}

// Colours that would make text unreadable are not saved (Settings itself is painted with the colours: a saved palette nobody can read is a way back that is not there). blocking: Save is refused;
// the others are only a warning. Text is read on the main background, the left menu and the cards; the secondary text and the accent on the same three; the reading text on the reading background; a chosen Alert red or
// Warning amber on the main background and the cards.
// (the left menu reads with its own ink, mirrored when the page's ink cannot be read on it: a dark menu on a light page, so that is the ink measured there)
const LIMITS = [
  ['text', ['bg', 'side', 'panel'], 3, 4.5, 'Text'], ['muted', ['bg', 'side', 'panel'], 2, 3, 'Secondary text'], ['accent', ['bg', 'side', 'panel'], 3, 4.5, 'The accent'],
  ['readerText', ['reader'], 3, 4.5, 'Reading text'], ['readerAccent', ['reader'], 2.5, 3, 'The reading accent'],
  ['danger', ['bg', 'panel'], 3, 4.5, 'Alert red'], ['warn', ['bg', 'panel'], 3, 4.5, 'Warning amber'],
];
// (the alert colors are measured when they are chosen: the ones that are worked out from the main background are made to read already)
const ONLY_WHEN_CHOSEN = new Set(['danger', 'warn']);
const NAMES = { bg: 'the Main background', side: 'the Left menu background', panel: 'Cards and panels', reader: 'the Reading background' };
export function problems(colors) {
  const chosen = canonical(colors), bases = effectiveBases(chosen), out = [];
  for (const [ink, surfaces, must, should, label] of LIMITS) {
    if (ONLY_WHEN_CHOSEN.has(ink) && !chosen[ink]) continue;
    let worst = null;
    for (const surface of surfaces) { const ratio = contrast(surface === 'side' ? inkOn(bases, ink, 'side', true) : bases[ink], bases[surface]); if (!worst || ratio < worst.ratio) worst = { surface, ratio }; }
    const shown = Math.round(worst.ratio * 10) / 10;
    if (worst.ratio < must) out.push({ id: ink + '/' + worst.surface, roles: [ink, worst.surface], ratio: shown, min: must, blocking: true, text: label + ' on ' + NAMES[worst.surface] + ' is hard to read (contrast ' + shown + ' to 1; at least ' + must + ' to 1 is needed).' });
    else if (worst.ratio < should) out.push({ id: ink + '/' + worst.surface, roles: [ink, worst.surface], ratio: shown, min: should, blocking: false, text: label + ' on ' + NAMES[worst.surface] + ' is a little faint (contrast ' + shown + ' to 1).' });
  }
  return out;
}

// What a text book (EPUB, MOBI, AZW3, FB2) gets inside its page: the page, its text and its links, and what is behind the page.
export function readerPaper(colors) {
  const bases = effectiveBases(canonical(colors)), values = evaluate(bases);
  return { surround: bases.reader, page: values.get(PAGE.key).slice(0, 7), text: bases.readerText, link: values.get(LINK.key).slice(0, 7) };
}

// ---- the colours that are saved: the server puts them in the head of the page (see theme.cjs, inject) and this module reads them once, when it is loaded
function readSaved() {
  try {
    const data = JSON.parse(globalThis.document?.getElementById('leaf-theme-data')?.textContent || '{}');
    return { colors: canonical(data.colors), engine: Number.isInteger(data.engine) ? data.engine : 0 };
  } catch { return { colors: {}, engine: 0 }; }
}
let saved = readSaved();
export const savedColors = () => ({ ...saved.colors });
// the number of the way the saved colours were worked out (0: none saved)
export const savedEngine = () => saved.engine;
// Settings saved other colours (or Default Colors): the reader and everything else that asks now has them
export function setSaved(colors) { saved = { colors: canonical(colors), engine: VERSION }; }
