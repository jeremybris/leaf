// The page grid of Organize: every page of the PDF as a small picture; the pages can be dragged into a new order, moved with the arrows, turned, doubled or taken out. The result is the arrangement: [{ from (page number from 1), turn (0, 90, 180, 270) }] in the new order.
// Markup: #pdft-og in index.html. The pictures are drawn when a tile comes into view, two at a time.
import { continueSoon } from './pdf-redact.js';
import { identityArrangement, arrangementChanged } from './pdf-tools-plan.js';

const THUMB = 140, MAX_TILES = 3000;
export function createOrganizeView({ el, onChange = () => {} }) {
  const root = el('pdft-og'), grid = el('pdft-og-grid');
  let pdf = null, list = [], finish = null, dragged = -1, observer = null, queue = [], working = 0, generation = 0;
  const cache = new Map();   // page number -> { canvas, width, height }: a page that appears twice is drawn once

  async function thumbnail(number, wanted) {
    if (cache.has(number)) return cache.get(number);
    const page = await pdf.getPage(number), base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: THUMB / Math.max(base.width, base.height) * Math.min(2, window.devicePixelRatio || 1) });
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.ceil(viewport.width)); canvas.height = Math.max(1, Math.ceil(viewport.height)); const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    try { const task = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)' }); task.onContinue = continueSoon; await task.promise; } finally { page.cleanup(); }
    const made = { canvas, width: base.width, height: base.height }; if (wanted === generation) cache.set(number, made); return made;
  }
  // the picture of a page, turned as the tile says
  function paint(made, turn) {
    const quarter = turn % 180 !== 0, ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1)), source = made.canvas, canvas = document.createElement('canvas');
    canvas.width = quarter ? source.height : source.width; canvas.height = quarter ? source.width : source.height; const context = canvas.getContext('2d'); context.translate(canvas.width / 2, canvas.height / 2); context.rotate(turn * Math.PI / 180); context.drawImage(source, -source.width / 2, -source.height / 2);
    canvas.style.width = Math.round(canvas.width / ratio) + 'px'; return canvas;
  }
  function pump() {
    while (working < 2 && queue.length) {
      const job = queue.shift(); working++;
      thumbnail(job.number, job.generation).then(made => { if (job.generation === generation && job.holder.isConnected) job.holder.replaceChildren(paint(made, Number(job.holder.dataset.turn) || 0)); })
        .catch(() => { if (job.holder.isConnected) job.holder.textContent = 'This page could not be shown.'; }).finally(() => { working--; pump(); });
    }
  }  function draw(focus = null) {
    grid.replaceChildren(); observer?.disconnect();
    observer = new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { const holder = entry.target; observer.unobserve(holder); if (!holder.dataset.queued) { holder.dataset.queued = '1'; queue.push({ number: Number(holder.dataset.page), holder, generation }); pump(); } } }, { root: grid, rootMargin: '300px' });
    list.forEach((item, at) => {
      const tile = document.createElement('div'); tile.className = 'pdft-og-tile'; tile.setAttribute('role', 'listitem'); tile.draggable = true; tile.dataset.at = String(at);
      const holder = document.createElement('div'); holder.className = 'pdft-og-thumb'; holder.dataset.page = String(item.from); holder.dataset.turn = String(item.turn || 0); holder.textContent = '…';
      const label = document.createElement('div'); label.className = 'pdft-og-label'; label.textContent = 'Page ' + item.from + (item.turn ? ' · turned ' + item.turn + '°' : '');
      const actions = document.createElement('div'); actions.className = 'pdft-og-actions';
      const button = (text, title, onClick, disabled) => { const node = document.createElement('button'); node.type = 'button'; node.textContent = text; node.title = title; node.setAttribute('aria-label', title + ', page ' + item.from); node.disabled = !!disabled; node.onclick = onClick; return node; };
      actions.append(button('◀', 'Move earlier', () => move(at, at - 1, { tile: at - 1, button: 0 }), at === 0), button('▶', 'Move later', () => move(at, at + 1, { tile: at + 1, button: 1 }), at === list.length - 1), button('↻', 'Turn a quarter', () => { item.turn = ((item.turn || 0) + 90) % 360; changed(); draw({ tile: at, button: 2 }); }), button('⧉', 'Double this page', () => { if (list.length < MAX_TILES) { list.splice(at + 1, 0, { from: item.from, turn: item.turn || 0 }); changed(); draw({ tile: at, button: 3 }); } }, list.length >= MAX_TILES), button('✕', 'Take this page out', () => { list.splice(at, 1); changed(); draw({ tile: Math.min(at, list.length - 1), button: 4 }); }, list.length === 1));
      tile.append(holder, label, actions);
      tile.ondragstart = event => { dragged = at; tile.classList.add('dragging'); event.dataTransfer.effectAllowed = 'move'; try { event.dataTransfer.setData('text/plain', String(at)); } catch {} };
      tile.ondragend = () => { dragged = -1; for (const node of grid.children) node.classList.remove('dragging', 'over'); };
      tile.ondragover = event => { if (dragged >= 0) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; tile.classList.add('over'); } };
      tile.ondragleave = () => tile.classList.remove('over');
      tile.ondrop = event => { event.preventDefault(); tile.classList.remove('over'); if (dragged >= 0 && dragged !== at) move(dragged, at); dragged = -1; };
      grid.append(tile); observer.observe(holder);
    });
    if (focus) { const tile = grid.children[focus.tile], buttons = tile ? [...tile.querySelectorAll('button')] : []; (buttons[focus.button]?.disabled === false ? buttons[focus.button] : buttons.find(node => !node.disabled) || tile)?.focus?.(); }   // (the grid is made again after every change: the focus goes back to the button that was pressed)
    el('pdft-og-total').textContent = list.length + (list.length === 1 ? ' page' : ' pages') + (arrangementChanged(list, pdf?.numPages || 0) ? ' · changed' : '');
  }
  function move(from, to, focus = null) { if (to < 0 || to >= list.length || from === to) return; const [item] = list.splice(from, 1); list.splice(to, 0, item); changed(); draw(focus); }
  function changed() { onChange(list); }
  function close(accept) { generation++; queue = []; observer?.disconnect(); root.hidden = true; cache.clear(); const done = finish; finish = null; const result = accept ? list.map(item => ({ from: item.from, turn: item.turn || 0 })) : null; pdf = null; if (done) done(result); }
  el('pdft-og-done').onclick = () => close(true);
  el('pdft-og-restore').onclick = () => { if (pdf) { list = identityArrangement(pdf.numPages); changed(); draw(); } };
  root.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); } };
  // Open the grid on a PDF (a pdf.js document) with the arrangement so far (or none: the pages as they are); the promise ends with the arrangement when Done is pressed (or Escape), or null when it is closed from outside.
  function open(doc, arrangement) {
    if (finish) close(false);
    pdf = doc; generation++; cache.clear(); queue = []; working = 0;
    if (doc.numPages > MAX_TILES) { pdf = null; return Promise.reject(new Error('This PDF has more than ' + MAX_TILES + ' pages, too many to show as small pictures. Use Extract to take parts of it first.')); }
    list = Array.isArray(arrangement) && arrangement.length ? arrangement.map(item => ({ from: item.from, turn: item.turn || 0 })) : identityArrangement(doc.numPages);
    root.hidden = false; draw(); queueMicrotask(() => root.focus?.()); return new Promise(resolve => { finish = resolve; });
  }
  return { open, close: () => { if (!root.hidden) close(false); }, isOpen: () => !root.hidden };
}
