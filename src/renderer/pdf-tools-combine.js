// Combine files in the PDF Tools tab: the list of PDFs to put together (chosen with a dialog, put in order with the arrows), each with the pages of it that go in. The work is done by the program (tool 'combine').
import { sizeText } from './pdf-tools-plan.js';

export function wireCombine({ el, leaf, toast, ui }) {
  let files = [];   // { token, name, size, folder, pages }
  const button = (text, title, onClick, disabled = false) => { const node = document.createElement('button'); node.type = 'button'; node.className = 'btn secondary small'; node.textContent = text; node.title = title; node.setAttribute('aria-label', title); node.disabled = disabled; node.onclick = onClick; return node; };
  let shown = '';
  function draw() {
    const box = el('pdft-files-combine'); if (!box) return;
    const busy = ui.running(), signature = files.map(file => file.token).join(',') + '|' + busy;
    if (signature === shown && box.childElementCount && box.contains(document.activeElement)) return;   // (a box being typed in is not made again by a redraw that changes nothing here)
    shown = signature;
    const bar = document.createElement('div'); bar.className = 'pdft-file-bar';
    bar.append(button('Add PDFs…', 'Choose PDFs on this computer', () => add(), busy));
    if (files.length) bar.append(button('Clear the list', 'Take every PDF off the list', () => { leaf.pdfToolsForget?.(files.map(file => file.token)); files = []; ui.draw(); }, busy));
    const list = document.createElement('div'); list.className = 'pdft-file-list'; list.setAttribute('role', 'list'); list.setAttribute('aria-label', 'PDFs to put together');
    if (!files.length) { const empty = document.createElement('p'); empty.className = 'pdft-note'; empty.textContent = 'No PDF yet. Choose at least two.'; list.append(empty); }
    files.forEach((file, index) => {
      const row = document.createElement('div'); row.className = 'pdft-file'; row.setAttribute('role', 'listitem');
      const name = document.createElement('div'); name.className = 'pdft-file-name'; const strong = document.createElement('strong'); strong.textContent = file.name; strong.title = file.folder; const small = document.createElement('small'); small.textContent = sizeText(file.size); name.append(strong, small);
      const range = document.createElement('input'); range.type = 'text'; range.className = 'pdft-file-range'; range.placeholder = 'All pages'; range.value = file.pages; range.setAttribute('aria-label', 'Pages of ' + file.name + ' (empty: all)'); range.disabled = busy; range.oninput = () => { file.pages = range.value; };
      row.append(name, range, button('↑', 'Move up', () => { [files[index - 1], files[index]] = [files[index], files[index - 1]]; ui.draw(); }, busy || index === 0), button('↓', 'Move down', () => { [files[index + 1], files[index]] = [files[index], files[index + 1]]; ui.draw(); }, busy || index === files.length - 1), button('✕', 'Take it off the list', () => { leaf.pdfToolsForget?.([file.token]); files.splice(index, 1); ui.draw(); }, busy));
      list.append(row);
    });
    box.replaceChildren(bar, list);
  }
  async function add() {
    try {
      const result = await leaf.pdfToolsPickFiles('pdfs'); if (!result) return;
      for (const file of result.added || []) files.push({ ...file, pages: '' });
      const rejected = result.rejected || []; ui.setText(rejected.length ? (rejected.length === 1 ? rejected[0].name + ': ' + rejected[0].reason : rejected.length + ' files were not added (' + rejected[0].name + ': ' + rejected[0].reason + ')') : ''); ui.draw();
    } catch (error) { toast(error?.message || 'The PDFs could not be chosen.'); }
  }
  return { draw, files: () => files, ready: () => files.length >= 2, finish() { leaf.pdfToolsForget?.(files.map(file => file.token)); files = []; } };
}
