// The page viewer of Redact PDF: shows one page of the PDF, lets the person draw boxes over what is to be covered, and keeps the boxes of every page (in the pixels of the page at scale 1, from the top left).
// It is also used to look at the places Find text and redact has found before they are covered (review). Markup: #pdft-rv in index.html.
import { continueSoon } from './pdf-redact.js';

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3], MIN_BOX = 6;
export const countBoxes = boxes => { let marks = 0, pages = 0; for (const list of boxes.values()) if (list.length) { marks += list.length; pages++; } return { marks, pages }; };
export const boxText = boxes => { const { marks, pages } = countBoxes(boxes); return marks ? marks + (marks === 1 ? ' place' : ' places') + ' on ' + pages + (pages === 1 ? ' page' : ' pages') : 'No place chosen yet.'; };

export function createRedactView({ el, onChange = () => {} }) {
  const root = el('pdft-rv'), canvas = el('pdft-rv-canvas'), layer = el('pdft-rv-boxes'), scroller = el('pdft-rv-scroll'), pageBox = el('pdft-rv-page');
  let pdf = null, boxes = new Map(), index = 0, zoom = 1, ticket = 0, task = null, selected = -1, finish = null, base = null, shown = 1;
  const list = () => { if (!boxes.has(index)) boxes.set(index, []); return boxes.get(index); };
  const pagesCount = () => pdf?.numPages || 0;

  function drawBoxes() {
    layer.replaceChildren();
    list().forEach((rect, at) => {
      const box = document.createElement('div'); box.className = 'pdft-rv-box' + (at === selected ? ' selected' : ''); box.dataset.at = String(at);
      box.style.left = rect[0] * shown + 'px'; box.style.top = rect[1] * shown + 'px'; box.style.width = (rect[2] - rect[0]) * shown + 'px'; box.style.height = (rect[3] - rect[1]) * shown + 'px';
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'pdft-rv-remove'; remove.textContent = '×'; remove.title = 'Take This Box Away'; remove.setAttribute('aria-label', 'Take This Box Away');
      remove.onpointerdown = event => event.stopPropagation(); remove.onclick = event => { event.stopPropagation(); list().splice(at, 1); selected = -1; drawBoxes(); changed(); };
      box.append(remove); layer.append(box);
    });
    el('pdft-rv-count').textContent = boxText(boxes);
  }
  const changed = () => { el('pdft-rv-count').textContent = boxText(boxes); onChange(boxes); };

  async function showPage() {
    if (!pdf) return;
    const mine = ++ticket; try { task?.cancel(); } catch {} task = null; selected = -1;
    index = Math.max(0, Math.min(pagesCount() - 1, index)); pageBox.value = String(index + 1); el('pdft-rv-total').textContent = String(pagesCount());
    el('pdft-rv-prev').disabled = index === 0; el('pdft-rv-next').disabled = index >= pagesCount() - 1; el('pdft-rv-zoom').textContent = Math.round(zoom * 100) + '%';
    el('pdft-rv-zoomout').disabled = zoom <= ZOOMS[0]; el('pdft-rv-zoomin').disabled = zoom >= ZOOMS[ZOOMS.length - 1];
    let page; try { page = await pdf.getPage(index + 1); } catch { return; }
    if (mine !== ticket) return;
    base = page.getViewport({ scale: 1 }); const room = Math.max(240, scroller.clientWidth - 4 || 560); shown = Math.max(0.1, room / base.width * zoom);
    const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1)), viewport = page.getViewport({ scale: shown * ratio });
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height); canvas.style.width = base.width * shown + 'px'; canvas.style.height = base.height * shown + 'px'; layer.style.width = canvas.style.width; layer.style.height = canvas.style.height;
    drawBoxes();
    const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    try { task = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)' }); task.onContinue = continueSoon; await task.promise; } catch (error) { if (error?.name !== 'RenderingCancelledException') el('pdft-rv-count').textContent = 'This page could not be shown.'; }
    finally { if (mine === ticket) page.cleanup(); }
  }
  const go = to => { index = to; showPage(); };

  // drawing a box
  layer.onpointerdown = event => {
    if (event.button !== 0 || event.target !== layer) { if (event.target.classList?.contains('pdft-rv-box')) { selected = Number(event.target.dataset.at); drawBoxes(); } return; }
    event.preventDefault(); selected = -1; layer.setPointerCapture?.(event.pointerId);
    const bounds = layer.getBoundingClientRect(), x0 = event.clientX - bounds.left, y0 = event.clientY - bounds.top, draft = document.createElement('div'); draft.className = 'pdft-rv-box draft'; layer.append(draft);
    const place = (x, y) => [Math.max(0, Math.min(x0, x)), Math.max(0, Math.min(y0, y)), Math.min(bounds.width, Math.max(x0, x)), Math.min(bounds.height, Math.max(y0, y))];
    const paint = rect => { draft.style.left = rect[0] + 'px'; draft.style.top = rect[1] + 'px'; draft.style.width = rect[2] - rect[0] + 'px'; draft.style.height = rect[3] - rect[1] + 'px'; };
    layer.onpointermove = move => paint(place(move.clientX - bounds.left, move.clientY - bounds.top));
    layer.onpointerup = up => {
      layer.onpointermove = layer.onpointerup = layer.onpointercancel = null; layer.releasePointerCapture?.(up.pointerId);
      const rect = place(up.clientX - bounds.left, up.clientY - bounds.top); draft.remove();
      if (rect[2] - rect[0] >= MIN_BOX && rect[3] - rect[1] >= MIN_BOX) { list().push(rect.map(value => value / shown)); selected = list().length - 1; changed(); }
      drawBoxes();
    };
    layer.onpointercancel = () => { layer.onpointermove = layer.onpointerup = layer.onpointercancel = null; draft.remove(); };
  };
  root.onkeydown = event => {
    if (event.target === pageBox) return;
    if ((event.key === 'Delete' || event.key === 'Backspace') && selected >= 0) { event.preventDefault(); list().splice(selected, 1); selected = -1; drawBoxes(); changed(); }
    else if (event.key === 'PageDown') { event.preventDefault(); if (index < pagesCount() - 1) go(index + 1); }
    else if (event.key === 'PageUp') { event.preventDefault(); if (index > 0) go(index - 1); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(false); }
  };
  el('pdft-rv-prev').onclick = () => go(index - 1); el('pdft-rv-next').onclick = () => go(index + 1);
  pageBox.onchange = () => { const wanted = Number(String(pageBox.value).trim()); go(Number.isInteger(wanted) && wanted >= 1 && wanted <= pagesCount() ? wanted - 1 : index); };
  el('pdft-rv-zoomout').onclick = () => { zoom = [...ZOOMS].reverse().find(value => value < zoom - 1e-6) || ZOOMS[0]; showPage(); };
  el('pdft-rv-zoomin').onclick = () => { zoom = ZOOMS.find(value => value > zoom + 1e-6) || ZOOMS[ZOOMS.length - 1]; showPage(); };
  el('pdft-rv-undo').onclick = () => { if (list().length) { list().pop(); selected = -1; drawBoxes(); changed(); } };
  el('pdft-rv-clearpage').onclick = () => { boxes.set(index, []); selected = -1; drawBoxes(); changed(); };
  el('pdft-rv-done').onclick = () => close(true);
  el('pdft-rv-cancel').onclick = () => close(false);

  function close(accept) {
    ticket++; try { task?.cancel(); } catch {} task = null; root.hidden = true; for (const [at, rects] of [...boxes]) if (!rects.length) boxes.delete(at);
    const done = finish; finish = null; pdf = null; if (done) done(accept ? boxes : null); else onChange(boxes);
  }
  // Open the viewer on a PDF (pdf.js document) with the boxes already chosen; the promise ends with the boxes (Done) or null (Cancel). review: the boxes are places found by Find text and redact, which the person may change.
  function open(doc, chosen, { review = false, page = 0, help = '' } = {}) {
    if (finish) close(false);
    pdf = doc; boxes = chosen; index = page; zoom = 1; root.hidden = false; root.dataset.review = review ? 'true' : 'false';
    el('pdft-rv-done').textContent = review ? 'Cover These Places' : 'Done'; el('pdft-rv-cancel').hidden = !review;
    el('pdft-rv-help').textContent = help || (review ? 'These are the places where the words were found. Take away a box with its ×, or draw another with the mouse, then press Cover These Places.' : 'Draw a box with the mouse over what is to be covered, on as many pages as you like. A box covers whatever is under it: text, pictures and drawings.');
    const promise = new Promise(resolve => { finish = resolve; }); showPage(); queueMicrotask(() => root.focus?.()); return promise;
  }
  return { open, close: () => { if (!root.hidden) close(false); }, isOpen: () => !root.hidden, boxes: () => boxes };
}
