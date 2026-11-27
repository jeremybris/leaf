// The four kinds of marks of Edit PDF (header and footer, watermark, background, Bates numbers) in the PDF Tools tab: one form each, with the same three ways of working: Add (a new one), Update (one that is on the PDF is made again from the boxes),
// Remove (one, or all of them). The marks a PDF already has are asked from the program (POST /api/pdf-tools/marks) when Update or Remove is chosen. The work is done by the program (tools headerfooter, watermark, background, bates).
import { MARK_FAMILIES, MARK_MODES, MARK_COLORS, BACKGROUND_COLORS, MARK_FONTS, MARK_POSITIONS, WATERMARK_POSITIONS, WATERMARK_LAYERS, BACKGROUND_FITS, TEXT_ALIGNS, markOptions } from './pdf-tools-plan.js';

export const STAMP_CODES = { headerfooter: 'hf', watermark: 'wm', background: 'bg', bates: 'bt', text: 'tx', image: 'im' };
const SELECTS = {   // field -> entries, by family
  headerfooter: { color: MARK_COLORS, font: MARK_FONTS },
  watermark: { color: MARK_COLORS, font: MARK_FONTS, position: WATERMARK_POSITIONS, layer: WATERMARK_LAYERS },
  background: { color: BACKGROUND_COLORS, fit: BACKGROUND_FITS },
  bates: { color: MARK_COLORS, font: MARK_FONTS, position: MARK_POSITIONS },
  text: { font: MARK_FONTS, color: MARK_COLORS, align: TEXT_ALIGNS },
  image: {},
};
const isPicture = name => /\.(png|jpe?g)$/i.test(String(name || ''));

export function wireStamps({ el, leaf, post, tokenOf, hasSource, ui }) {
  const families = Object.keys(STAMP_CODES), state = Object.fromEntries(families.map(family => [family, { marks: null, image: null, ticket: 0 }]));
  const id = (family, field) => 'pdft-' + STAMP_CODES[family] + '-' + field;
  const fill = (select, entries, value) => { select.replaceChildren(...entries.map(([key, text]) => { const option = document.createElement('option'); option.value = String(key); option.textContent = text; return option; })); select.value = String(value); };
  const mode = family => el(id(family, 'mode')).value;
  const defaults = family => { for (const [field, kind] of MARK_FAMILIES[family].fields) { const node = el(id(family, field)); if (!node) continue; const value = MARK_FAMILIES[family].defaults[field]; if (kind === 'check') node.checked = !!value; else node.value = value === undefined ? '' : String(value); } };
  const values = family => Object.fromEntries(MARK_FAMILIES[family].fields.map(([field, kind]) => [field, kind === 'check' ? el(id(family, field)).checked : el(id(family, field)).value]));
  // The boxes are made to show exactly the mark that was made: a box the mark has nothing for is emptied (a header-only mark must not gain a footer), a choice it has nothing for goes back to its usual one
  const apply = (family, options) => { for (const [field, kind] of MARK_FAMILIES[family].fields) { const node = el(id(family, field)); if (!node) continue; const value = options?.[field]; if (kind === 'check') node.checked = !!value; else if (value !== undefined) node.value = String(value); else if (kind === 'select') node.value = String(MARK_FAMILIES[family].defaults[field] ?? node.options[0]?.value ?? ''); else node.value = ''; } };
  const chosen = family => state[family].marks?.find(mark => mark.id === el(id(family, 'id')).value) || null;

  function draw(family) {
    const m = mode(family), picker = el(id(family, 'pick')), current = state[family];
    el(id(family, 'id')).closest('[data-pdft-idrow]').hidden = m === 'add';
    const found = el(id(family, 'found')), noun = MARK_FAMILIES[family].noun;
    found.hidden = m === 'add' || current.marks === null || current.marks.length > 0 || !hasSource();
    if (!found.hidden) found.textContent = 'This PDF has no ' + noun + ' that Leaf made, so there is nothing to ' + (m === 'update' ? 'change' : 'take out') + '.';
    const fields = el('pdft-form-' + family).querySelector('[data-pdft-fields]'); if (fields) fields.hidden = m === 'remove';
    if (picker) { el(id(family, 'picname')).textContent = current.image ? current.image.name : ''; el(id(family, 'pickclear')).hidden = !current.image; picker.disabled = ui.running(); }
    el(id(family, 'mode')).disabled = ui.running(); el(id(family, 'id')).disabled = ui.running();
  }
  async function loadMarks(family) {
    const current = state[family], ticket = ++current.ticket, m = mode(family), select = el(id(family, 'id'));
    if (m === 'add' || !hasSource()) { current.marks = null; fill(select, [['', '']], ''); draw(family); return; }
    current.marks = null; fill(select, [['', 'Looking…']], ''); draw(family); ui.draw();   // (until the answer comes no mark is chosen, so nothing can be run on the choice of the other way of working)
    let result; try { result = await post('/api/pdf-tools/marks', { tool: family, token: await tokenOf() }); } catch (error) { if (ticket === current.ticket) { current.marks = []; ui.setText(String(error?.message || 'The PDF could not be read.')); fill(select, [['', 'None']], ''); draw(family); ui.draw(); } return; }
    if (ticket !== current.ticket || mode(family) !== m) return;
    current.marks = result.marks || [];
    const entries = current.marks.map(mark => [mark.id, mark.label + ' — ' + (mark.pages === 1 ? 'page ' : 'pages ') + mark.where]);
    fill(select, m === 'remove' ? [['', current.marks.length ? 'Choose what to take out.' : 'Nothing to take out.'], ...(current.marks.length > 1 ? [['all', 'All of Them']] : []), ...entries] : [['', current.marks.length ? 'Choose one to change.' : 'Nothing to change.'], ...entries], current.marks.length === 1 ? current.marks[0].id : '');
    if (m === 'update' && current.marks.length === 1) apply(family, current.marks[0].options);
    draw(family); ui.draw();
  }
  // the options for the program (or an error)
  function read(family, extra = {}) {
    const current = state[family], m = mode(family), selected = chosen(family);
    if (m === 'update' && selected?.options?.imageName && !current.image && !String(el(id(family, 'text'))?.value || '').trim() && family === 'background') return { error: 'Choose the picture again: Leaf does not keep it inside the PDF.' };
    return markOptions(family, { mode: m, id: el(id(family, 'id')).value, values: values(family), imageToken: current.image?.token || '', boxes: extra.boxes });
  }
  const ready = family => hasSource() && (mode(family) === 'add' || !!el(id(family, 'id')).value);
  function dropImage(family) { const current = state[family]; if (current.image) leaf.pdfToolsForget?.([current.image.token]); current.image = null; }
  function reset(family) { dropImage(family); state[family].marks = null; state[family].ticket++; fill(el(id(family, 'id')), [['', '']], ''); }

  for (const family of families) {
    fill(el(id(family, 'mode')), MARK_FAMILIES[family].modes ? MARK_MODES.filter(([key]) => MARK_FAMILIES[family].modes.includes(key)) : MARK_MODES, 'add'); fill(el(id(family, 'id')), [['', '']], '');
    for (const [field, entries] of Object.entries(SELECTS[family])) fill(el(id(family, field)), entries, MARK_FAMILIES[family].defaults[field] ?? entries[0][0]);
    defaults(family);
    el(id(family, 'mode')).onchange = () => { loadMarks(family); draw(family); ui.draw(); };
    el(id(family, 'id')).onchange = () => { const selected = chosen(family); if (selected && mode(family) === 'update') apply(family, selected.options); draw(family); ui.draw(); };
    const pick = el(id(family, 'pick'));
    if (pick) {
      pick.onclick = async () => {
        try {
          const result = await leaf.pdfToolsPickFiles('images'); if (!result) return; const added = result.added?.[0]; if (!added) { if (result.rejected?.[0]) ui.setText(result.rejected[0].name + ': ' + result.rejected[0].reason); return; }
          if (!isPicture(added.name)) { leaf.pdfToolsForget?.([added.token]); ui.setText(added.name + ': only a PNG or a JPEG picture can be used here.'); return; }
          dropImage(family); state[family].image = { token: added.token, name: added.name }; draw(family); ui.draw();
        } catch (error) { ui.setText(String(error?.message || 'The picture could not be chosen.')); }
      };
      el(id(family, 'pickclear')).onclick = () => { dropImage(family); draw(family); ui.draw(); };
    }
  }
  return {
    families, draw, read, ready, loadMarks, reset, mode,
    resetAll() { for (const family of families) reset(family); },
    opened(family) { draw(family); if (mode(family) !== 'add') loadMarks(family); },
    sourceChanged(form) { for (const family of families) { state[family].marks = null; state[family].ticket++; fill(el(id(family, 'id')), [['', '']], ''); } if (families.includes(form) && mode(form) !== 'add') loadMarks(form); },
    finish(family) { dropImage(family); },
  };
}
