// Attach file in the PDF Tools tab: Add (files of any kind chosen with a dialog, each with an optional description) or Remove (one of the files already attached to the PDF, or all of them; the program lists them). The work is done by the program (tool 'attach').
import { sizeText } from './pdf-tools-plan.js';

export function wireAttach({ el, leaf, post, tokenOf, hasSource, ui }) {
  let files = [], attached = null, ticket = 0, shown = '';   // files: { token, name, size, folder, description }; attached: the list the PDF has (Remove)
  const mode = () => el('pdft-at-mode').value;
  const fill = (select, entries, value) => { select.replaceChildren(...entries.map(([key, text]) => { const option = document.createElement('option'); option.value = String(key); option.textContent = text; return option; })); select.value = String(value); };
  const button = (text, title, onClick, disabled = false) => { const node = document.createElement('button'); node.type = 'button'; node.className = 'btn secondary small'; node.textContent = text; node.title = title; node.setAttribute('aria-label', title); node.disabled = disabled; node.onclick = onClick; return node; };
  function drawList() {
    const box = el('pdft-files-attach'), busy = ui.running(), signature = files.map(file => file.token).join(',') + '|' + busy;
    if (signature === shown && box.childElementCount && box.contains(document.activeElement)) return; shown = signature;
    const bar = document.createElement('div'); bar.className = 'pdft-file-bar'; bar.append(button('Add Files…', 'Choose the Files to Attach', () => add(), busy));
    if (files.length) bar.append(button('Clear the List', 'Take Every File off the List', () => { leaf.pdfToolsForget?.(files.map(file => file.token)); files = []; ui.draw(); }, busy));
    const list = document.createElement('div'); list.className = 'pdft-file-list'; list.setAttribute('role', 'list'); list.setAttribute('aria-label', 'Files to Attach');
    if (!files.length) { const empty = document.createElement('p'); empty.className = 'pdft-note'; empty.textContent = 'No file yet.'; list.append(empty); }
    files.forEach((file, index) => {
      const row = document.createElement('div'); row.className = 'pdft-file'; row.setAttribute('role', 'listitem');
      const name = document.createElement('div'); name.className = 'pdft-file-name'; const strong = document.createElement('strong'); strong.textContent = file.name; strong.title = file.folder; const small = document.createElement('small'); small.textContent = sizeText(file.size); name.append(strong, small);
      const note = document.createElement('input'); note.type = 'text'; note.className = 'pdft-file-range'; note.style.width = '200px'; note.placeholder = 'Description (optional)'; note.value = file.description; note.setAttribute('aria-label', 'Description of ' + file.name); note.maxLength = 300; note.disabled = busy; note.oninput = () => { file.description = note.value; };
      row.append(name, note, button('×', 'Take It off the List', () => { leaf.pdfToolsForget?.([file.token]); files.splice(index, 1); ui.draw(); }, busy)); list.append(row);
    });
    box.replaceChildren(bar, list);
  }
  function draw() {
    const m = mode(), noun = 'attached file';
    el('pdft-at-id').closest('[data-pdft-idrow]').hidden = m !== 'remove'; el('pdft-form-attach').querySelector('[data-pdft-addrow]').hidden = m !== 'add';
    const found = el('pdft-at-found'); found.hidden = m !== 'remove' || attached === null || attached.length > 0 || !hasSource(); if (!found.hidden) found.textContent = 'This PDF has no ' + noun + 's, so there is nothing to take out.';
    el('pdft-at-mode').disabled = ui.running(); el('pdft-at-id').disabled = ui.running(); if (m === 'add') drawList();
  }
  async function add() {
    try {
      const result = await leaf.pdfToolsPickFiles('attachments'); if (!result) return;
      for (const file of result.added || []) files.push({ ...file, description: '' });
      const rejected = result.rejected || []; ui.setText(rejected.length ? (rejected.length === 1 ? rejected[0].name + ': ' + rejected[0].reason : rejected.length + ' files were not added (' + rejected[0].name + ': ' + rejected[0].reason + ')') : ''); ui.draw();
    } catch (error) { ui.setText(String(error?.message || 'The files could not be chosen.')); }
  }
  async function loadList() {
    const mine = ++ticket, select = el('pdft-at-id');
    if (mode() !== 'remove' || !hasSource()) { attached = null; fill(select, [['', '']], ''); draw(); return; }
    attached = null; fill(select, [['', 'Looking…']], ''); draw(); ui.draw();
    let result; try { result = await post('/api/pdf-tools/marks', { tool: 'attach', token: await tokenOf() }); } catch (error) { if (mine === ticket) { attached = []; ui.setText(String(error?.message || 'The PDF could not be read.')); fill(select, [['', 'None']], ''); draw(); ui.draw(); } return; }
    if (mine !== ticket || mode() !== 'remove') return;
    attached = result.marks || []; fill(select, [['', attached.length ? 'Choose what to take out.' : 'Nothing to take out.'], ...(attached.length > 1 ? [['all', 'All of Them']] : []), ...attached.map(item => [item.id, item.label])], attached.length === 1 ? attached[0].id : '');
    draw(); ui.draw();
  }
  fill(el('pdft-at-mode'), [['add', 'Attach Files'], ['remove', 'Take Attached Files Out']], 'add'); fill(el('pdft-at-id'), [['', '']], '');
  el('pdft-at-mode').onchange = () => { loadList(); draw(); ui.draw(); };
  el('pdft-at-id').onchange = () => { draw(); ui.draw(); };
  return {
    draw, loadList, mode,
    ready: () => hasSource() && (mode() === 'add' ? files.length > 0 : !!el('pdft-at-id').value),
    read() {
      if (mode() === 'remove') { const id = el('pdft-at-id').value; return id ? { options: { mode: 'remove', names: id === 'all' ? 'all' : [id] } } : { error: 'Choose what to take out.' }; }
      return files.length ? { options: { mode: 'add', files: files.map(file => ({ token: file.token, description: file.description })) } } : { error: 'Choose the files to attach.' };
    },
    opened() { draw(); if (mode() === 'remove') loadList(); },
    sourceChanged(open) { ticket++; attached = null; fill(el('pdft-at-id'), [['', '']], ''); if (open && mode() === 'remove') loadList(); },
    finish() { leaf.pdfToolsForget?.(files.map(file => file.token)); files = []; shown = ''; },
  };
}
