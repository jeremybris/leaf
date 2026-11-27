// Settings > Customization (1.9.14): the colours of the application. A self-contained tab, like convert-tab.js: src.js calls wireCustomizationTab() once at
// start and gets back a small controller (or null when this window is not the app: a browser on another computer has no tab, like Convert).
//
//  * The DRAFT (colours chosen in the open dialog) is held here, never in library.json; SAVED is what theme.json holds. Both are "overrides only" maps
//    { role: '#rrggbb' } kept in canonical form (an override equal to what the role would be anyway is dropped), so "nothing changed" is a string compare.
//  * LIVE PREVIEW: the draft is written into the one <style id="leaf-theme"> element (the server puts the SAVED colours there before first paint). The saved CSS is
//    remembered in a variable and put back by cancel(), so an empty draft really shows the defaults and nothing depends on the order of two style elements.
//    One write per animation frame; a frame that is still queued when the dialog closes is cancelled.
//  * Nothing is sent until Save. Save is refused (message in the tab) when a text colour would be unreadable on its background.
//  * Rows are made from theme.ROLES, so the tab and the engine cannot drift apart.
import * as defaultTheme from './theme.js';

const SAVE_URL = '/api/settings/theme';
// The Settings dialog (and the tip of its "?") keeps the SAVED colors while the draft is previewed on the rest of the page: the dialog is where the person gets back from a bad draft, so it must stay readable whatever the draft is.
const SETTINGS_SCOPE = '#library-settings-backdrop,#settings-help-tip';
const SAME = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

// ---- the draft: pure, no DOM (tested on its own)
export function createColorDraft(theme, saved = {}) {
  let committed = theme.canonical(saved), draft = { ...committed };
  return {
    get colors() { return { ...draft }; },
    get saved() { return { ...committed }; },
    effective: () => theme.effective(draft),
    set(role, value) { const hex = theme.normalizeHex(value); if (!hex || !theme.ROLES.some(item => item.id === role)) return false; const before = JSON.stringify(draft); draft = theme.canonical({ ...draft, [role]: hex }); return JSON.stringify(draft) !== before; },
    clear(role) { if (!(role in draft)) return false; const { [role]: gone, ...rest } = draft; draft = theme.canonical(rest); return true; },
    reset() { const had = Object.keys(draft).length > 0; draft = {}; return had; },
    revert() { draft = { ...committed }; },
    commit(colors) { committed = theme.canonical(colors); draft = { ...committed }; },
    dirty: () => !SAME(theme.canonical(draft), committed),
    problems: () => theme.problems(draft),
  };
}

export function wireCustomizationTab({ request, toast, isLocal = true, reveal, theme = defaultTheme, document: doc = globalThis.document, initial } = {}) {
  const el = id => doc.getElementById(id), panel = el('settings-panel-customization');
  if (!panel) return null;
  const tab = el('settings-tab-customization'), defaults = el('default-colors'), backdrop = el('library-settings-backdrop');
  if (!isLocal) { tab?.remove(); panel.remove(); defaults?.remove(); return null; }
  const groupsHost = el('cz-groups'), message = el('cz-message'), preview = el('cz-preview');

  // the saved colours: what the server wrote into the page before it was drawn (theme.js reads the same script), or nothing
  let style = el('leaf-theme');
  if (!style) { style = doc.createElement('style'); style.id = 'leaf-theme'; doc.head.append(style); }
  let savedCss = style.textContent || '';
  let startColors = initial;
  if (startColors === undefined) { try { startColors = JSON.parse(el('leaf-theme-data')?.textContent || '{}').colors; } catch { startColors = {}; } }
  const draft = createColorDraft(theme, startColors || {});
  let frame = 0, shownCss = savedCss, active = false, inflight = null, note = '', noteBad = false, source = null, dialogOpen = false;

  // ---- rows
  const rows = new Map();
  const make = (tag, props = {}, ...kids) => { const node = doc.createElement(tag); for (const [key, value] of Object.entries(props)) { if (key === 'class') node.className = value; else if (key in node) node[key] = value; else node.setAttribute(key, value); } node.append(...kids); return node; };
  for (const group of theme.GROUPS) {
    const heading = make('h4', { class: 'settings-subheading cz-heading', id: 'cz-heading-' + group.id, textContent: group.label });
    const list = make('div', { class: 'cz-rows' });
    for (const role of theme.ROLES.filter(item => item.group === group.id)) {
      const picker = make('input', { type: 'color', class: 'cz-picker', id: 'cz-picker-' + role.id, value: role.def });
      const hex = make('input', { type: 'text', class: 'cz-hex', id: 'cz-hex-' + role.id, value: role.def, maxLength: 7, spellcheck: false, autocomplete: 'off', autocapitalize: 'off', 'aria-label': role.label + ', as a hex code', title: 'A color as six hex digits, for example ' + role.def + '.' });
      const reset = make('button', { type: 'button', class: 'cz-reset', id: 'cz-reset-' + role.id, textContent: 'Reset', 'aria-label': 'Reset ' + role.label + (role.follows.length ? ' (back to automatic)' : ' (back to the default)'), title: role.follows.length ? 'Follow the Other Colors Again' : 'Back to the Default Color' });
      const name = make('label', { class: 'cz-name', htmlFor: picker.id, textContent: role.label });
      const row = make('div', { class: 'cz-row', 'data-role': role.id }, name, picker, hex, reset);
      list.append(row); rows.set(role.id, { role, row, picker, hex, reset });
    }
    groupsHost.append(make('div', { class: 'cz-group', role: 'group', 'aria-labelledby': heading.id }, heading, list));
  }

  // ---- drawing the draft (always in one go, once per frame)
  const writeStyle = css => { if (css !== shownCss) { style.textContent = css; shownCss = css; } };
  const drawSample = () => {
    if (!preview) return;
    const now = draft.effective(), paper = theme.readerPaper(draft.colors);
    for (const [name, value] of [['bg', now.bg], ['side', now.side], ['panel', now.panel], ['line', now.line], ['text', now.text], ['muted', now.muted], ['accent', now.accent], ['surround', paper.surround], ['page', paper.page], ['ptext', paper.text], ['plink', paper.link], ['danger', now.danger], ['warn', now.warn]]) preview.style.setProperty('--pv-' + name, value);
  };
  // the control the user is working in is left alone (its text is not rewritten under the cursor, an open picker keeps its own value)
  const drawControls = () => {
    const now = draft.effective(), mine = draft.colors;
    for (const { role, row, picker, hex, reset } of rows.values()) {
      if (source !== picker && picker.value !== now[role.id]) picker.value = now[role.id];
      if (source !== hex && hex.value !== now[role.id]) hex.value = now[role.id];
      row.classList.toggle('is-changed', role.id in mine); reset.disabled = !(role.id in mine);
    }
  };
  const drawMessage = () => {
    const found = draft.problems().filter(item => item.blocking), flagged = new Set(found.flatMap(item => item.roles));
    for (const { role, row } of rows.values()) row.classList.toggle('has-problem', flagged.has(role.id));
    const text = found.length ? found.map(item => item.text).join(' ') + ' Choose other colors, or press Default Colors.' : note;
    if (message.textContent !== text) message.textContent = text;
    message.classList.toggle('bad', found.length > 0 || (!!note && noteBad)); message.classList.toggle('ok', !found.length && !!note && !noteBad);
  };
  const previewCss = () => draft.dirty() ? theme.cssFor(draft.colors, { full: true }) + theme.cssFor(draft.saved, { scope: SETTINGS_SCOPE, full: true }) : savedCss;
  const apply = () => { frame = 0; if (!active) return; writeStyle(previewCss()); drawSample(); drawControls(); drawMessage(); source = null; };
  const schedule = () => { active = true; if (!frame) frame = requestAnimationFrame(apply); };
  const flush = () => { if (frame) { cancelAnimationFrame(frame); frame = 0; } };
  const changed = (from, text = '', bad = false) => { source = from; note = text; noteBad = bad; schedule(); };

  // ---- the controls. Nothing is done for an event that arrives while Settings is closed (the native color window can outlive a click on Cancel by a moment)
  const live = handler => (...args) => { if (dialogOpen) handler(...args); };
  for (const { role, picker, hex, reset } of rows.values()) {
    picker.addEventListener('input', live(() => { draft.set(role.id, picker.value); changed(picker); }));
    picker.addEventListener('change', live(() => { draft.set(role.id, picker.value); changed(picker); }));
    hex.addEventListener('input', live(() => { if (/^#?[0-9a-f]{6}$/i.test(hex.value.trim())) { draft.set(role.id, hex.value); changed(hex); } }));
    const settle = () => { const value = theme.normalizeHex(hex.value); if (value) { draft.set(role.id, value); changed(null); } else changed(null, 'A color is six hex digits, for example ' + role.def + '.', true); };
    hex.addEventListener('change', live(settle));
    hex.addEventListener('keydown', live(event => { if (event.key === 'Enter') { event.preventDefault(); settle(); } }));
    reset.addEventListener('click', live(() => { draft.clear(role.id); changed(null); flush(); apply(); picker.focus({ preventScroll: true }); }));
  }
  defaults?.addEventListener('click', live(() => { const had = draft.reset(); changed(null, had ? 'Every color is back to its default. Press Save to keep this, or Cancel to go back.' : 'Every color is already the default.'); }));

  // ---- what src.js calls
  const controller = {
    // Settings opens: the draft is what is saved, the page shows what is saved
    open() { flush(); source = null; draft.revert(); note = ''; noteBad = false; writeStyle(savedCss); active = true; apply(); active = false; dialogOpen = true; },
    // the tab is shown or left (the group at the bottom left belongs to it; the dark veil is lifted so the page behind can be seen)
    show(on) { if (defaults) defaults.hidden = !on; backdrop?.classList.toggle('customizing', !!on); },
    // Cancel, the cross, and the closing after a successful Save: the page goes back to the SAVED colours (a successful Save has made the draft the saved ones before it closes)
    cancel() { dialogOpen = false; flush(); active = false; source = null; draft.revert(); writeStyle(savedCss); note = ''; noteBad = false; },
    dirty: () => draft.dirty(),
    colors: () => draft.colors,
    saved: () => draft.saved,
    // Save: { ok, changed } | { ok:false, blocked:true } (unreadable colours; the message says which) | { ok:false, busy:true } (a save is already on its way: the second click does nothing) | { ok:false, error }
    save() {
      if (inflight) return Promise.resolve({ ok: false, busy: true });
      const run = async () => {
        if (!draft.dirty()) return { ok: true, changed: false };
        const wanted = theme.canonical(draft.colors), blocking = theme.problems(wanted).filter(item => item.blocking);
        if (blocking.length) {
          reveal?.(); flush(); active = true; apply();
          const role = blocking[0].roles.find(id => id in wanted) || blocking[0].roles[0];
          rows.get(role)?.hex.focus(); message.scrollIntoView?.({ block: 'nearest' });
          return { ok: false, blocked: true };
        }
        const css = theme.cssFor(wanted), decls = theme.declsFor(wanted);
        panel.inert = true; if (defaults) defaults.disabled = true;
        try {
          await request(SAVE_URL, { method: 'PUT', body: JSON.stringify({ colors: wanted, root: decls.root, side: decls.side, engine: theme.VERSION }), signal: globalThis.AbortSignal?.timeout?.(8000) });
          draft.commit(wanted); savedCss = css; writeStyle(css); theme.setSaved?.(wanted);
          return { ok: true, changed: true };
        } catch (error) {
          return { ok: false, error: error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'Saving the colors took too long.' : (error?.message || 'The colors were not saved.') };
        } finally { panel.inert = false; if (defaults) defaults.disabled = false; }
      };
      inflight = run().finally(() => { inflight = null; });
      return inflight;
    },
    // for the tests
    _rows: rows, _apply: apply,
  };
  controller.open(); dialogOpen = false;
  // colours that were saved by another way of working them out (a later Leaf): worked out again, quietly, and kept
  const stale = Object.keys(draft.saved).length > 0 && theme.savedEngine?.() !== theme.VERSION;
  if (stale) { const css = theme.cssFor(draft.saved), decls = theme.declsFor(draft.saved); savedCss = css; writeStyle(css); Promise.resolve(request(SAVE_URL, { method: 'PUT', body: JSON.stringify({ colors: draft.saved, root: decls.root, side: decls.side, engine: theme.VERSION }) })).then(() => theme.setSaved?.(draft.saved)).catch(() => {}); }
  return controller;
}
