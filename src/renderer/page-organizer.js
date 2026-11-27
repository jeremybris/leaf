// The window of Edit > Delete Pages, Edit > Move Pages and Edit > Insert Pages: a grid of the book's pages (small pictures, drawn when they come into view), the pages chosen by clicking them or by typing their numbers, and for a move or an insertion the page they go in front of (an insertion has no pages to choose: it lists the pictures instead, in the order of the numbers in their names).
// The window only decides WHAT is changed; `apply` (the reader) makes the new PDF and opens it. The markup is in index.html (#pages-backdrop).
import { parsePageList, parseDestination, deleteOrder, moveOrder, describeChange, formatPageList, insertPlan, describeInsert } from './page-edit.js';

const THUMB_JOBS = 2;
const INTRO = {
  delete: 'Click the pages to delete, or type their numbers. The pages after them move down to fill the gap.',
  move: 'Choose the pages to move, then the page they go in front of. The pages you move keep the order they have now; the pages between move up to fill the gap.',
  insert: 'Each picture becomes a page. Choose where they go: type the page they go in front of (or "end"), or click a page. The pages after them move up.'
};

export function createPageOrganizer({ $, document: doc = document }) {
  let state = null;
  const isOpen = () => state !== null;
  const setError = message => { const box = $('pages-error'); box.textContent = message || ''; box.hidden = !message; };

  function refreshMarks() {
    const s = state;
    for (const [page, tile] of s.tiles) {
      const picked = s.selected.has(page), place = (s.kind === 'move' || s.kind === 'insert') && s.before === page;
      tile.classList.toggle('is-selected', picked); tile.classList.toggle('is-place', place); tile.setAttribute('aria-pressed', String(picked || place));
    }
  }

  // What the change does (or why it cannot be done), and whether the button works.
  function refreshSummary() {
    const s = state; let text = '', error = s.fieldError || s.beforeError;
    s.change = null;
    if (!error) {
      if (s.kind === 'insert') {
        if (s.before === null) text = 'Now choose where they go: type the page they go in front of (or "end") in the box, or click a page.';
        else { const plan = insertPlan(s.total, s.pictures.length, s.before); if (plan.error) error = plan.error; else { text = describeInsert(s.pictures.length, s.total, plan.before); s.change = { kind: 'insert', order: [], pages: plan.pages, before: plan.before, after: plan.after, total: plan.total }; } }
      } else if (!s.selected.size) text = s.kind === 'delete' ? 'Choose the pages to delete.' : 'Choose the pages to move.';
      else if (s.kind === 'delete') {
        const result = deleteOrder(s.total, [...s.selected]);
        if (result.error) error = result.error; else { text = describeChange('delete', result.order, s.total, result.pages); s.change = { kind: 'delete', order: result.order, pages: result.pages, before: 0 }; }
      } else if (s.before === null) text = 'Now choose where they go: type the page they go in front of (or "end") in the second box, or choose "the page they go in front of" above and click the page.';
      else {
        const result = moveOrder(s.total, [...s.selected], s.before);
        if (result.error) error = result.error; else { text = describeChange('move', result.order, s.total, result.pages, result.before); s.change = { kind: 'move', order: result.order, pages: result.pages, before: result.before }; }
      }
    }
    $('pages-summary').textContent = text; setError(error); $('pages-go').disabled = !s.change || s.busy;
  }
  const refresh = () => { refreshMarks(); refreshSummary(); };

  function writePagesField() { $('pages-pages').value = formatPageList([...state.selected]); state.fieldError = ''; }
  function setBefore(page) { const s = state; s.before = page; $('pages-before').value = page > s.total ? 'end' : String(page); s.beforeError = ''; refresh(); }

  function onPagesInput() {
    const s = state, text = $('pages-pages').value;
    if (!text.trim()) { s.selected = new Set(); s.fieldError = ''; }
    else { const parsed = parsePageList(text, s.total); if (parsed.error) s.fieldError = parsed.error; else { s.selected = new Set(parsed.pages); s.fieldError = ''; } }
    refresh();
  }
  function onBeforeInput() {
    const s = state, text = $('pages-before').value;
    if (!text.trim()) { s.before = null; s.beforeError = ''; }
    else { const parsed = parseDestination(text, s.total); if (parsed.error) s.beforeError = parsed.error; else { s.before = parsed.before; s.beforeError = ''; } }
    refresh();
  }

  function onGridClick(event) {
    const tile = event.target?.closest?.('.pages-tile'); if (!tile || state.busy) return;
    const s = state, page = Number(tile.dataset.page);
    if (s.kind === 'insert' || (s.kind === 'move' && (s.pick === 'place' || page > s.total))) {
      if (s.pick !== 'place') { s.pick = 'place'; $('pages-pick-place').checked = true; }
      setBefore(page); return;
    }
    if (event.shiftKey && s.anchor) { const from = Math.min(s.anchor, page), to = Math.max(s.anchor, page); for (let at = from; at <= to; at++) s.selected.add(at); }
    else { if (s.selected.has(page)) s.selected.delete(page); else s.selected.add(page); s.anchor = page; }
    writePagesField(); refresh();
  }

  // ---- the small pictures: drawn two at a time, those that came into view last first
  function pump(s) {
    while (state === s && s.running < THUMB_JOBS && s.queue.length) {
      const page = s.queue.pop(), tile = s.tiles.get(page); s.running++;
      Promise.resolve().then(() => s.thumbnail(page)).then(canvas => {
        if (state !== s) return;
        if (canvas) { tile.querySelector('.pages-thumb').replaceChildren(canvas); tile.dataset.state = 'done'; } else tile.dataset.state = 'failed';
      }).catch(() => { if (state === s) tile.dataset.state = 'failed'; }).finally(() => { s.running--; pump(s); });
    }
  }
  function want(s, page) { const tile = s.tiles.get(page); if (!tile || tile.dataset.state) return; tile.dataset.state = 'waiting'; s.queue.push(page); pump(s); }
  /* a page that went out of view before its turn is not drawn */
  function unwant(s, page) { const tile = s.tiles.get(page); if (!tile || tile.dataset.state !== 'waiting') return; const at = s.queue.indexOf(page); if (at >= 0) s.queue.splice(at, 1); delete tile.dataset.state; }

  function busy(on, text = '') {
    const s = state; s.busy = on;
    for (const id of ['pages-pages', 'pages-before', 'pages-pick-pages', 'pages-pick-place', 'pages-cancel']) $(id).disabled = on;
    $('pages-x').disabled = on; $('pages-go').disabled = on || !s.change;
    const note = $('pages-progress'); note.textContent = text; note.hidden = !on;
  }

  async function go() {
    const s = state; if (!s || s.busy || !s.change) return;
    busy(true, s.kind === 'insert' ? 'Putting the pictures in the book…' : s.kind === 'delete' ? 'Deleting the pages…' : 'Moving the pages…'); setError('');
    try { await s.apply(s.change); if (state !== s) return; close(true); }
    catch (error) { if (state !== s) return; busy(false); setError(error?.message || 'The pages could not be changed.'); (s.change ? $('pages-go') : $('pages-pages')).focus(); }
  }

  function onKey(event) {
    if (!state) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!state.busy) close(); }
    else if (event.key === 'Enter' && !event.isComposing && event.target?.tagName !== 'BUTTON' && event.target?.type !== 'radio') {
      event.preventDefault(); event.stopPropagation();
      if (state.kind === 'move' && event.target?.id === 'pages-pages' && state.selected.size && !state.fieldError && state.before === null) $('pages-before').focus();   /* (the pages are chosen: on to the place) */
      else go();
    }
    else if (event.key === 'Tab') {
      event.stopPropagation();   /* (the reader's own Tab, which shows and hides its bars, is not for this window) */
      const order = [...$('pages-backdrop').querySelectorAll('input,button')].filter(element => !element.disabled && element.offsetParent !== null && !(element.type === 'radio' && !element.checked)), at = order.indexOf(doc.activeElement);
      if (order.length && event.shiftKey && at <= 0) { event.preventDefault(); order.at(-1).focus(); }
      else if (order.length && !event.shiftKey && (at < 0 || at === order.length - 1)) { event.preventDefault(); order[0].focus(); }
    }
    else event.stopPropagation();   // (no page turns, zooming or search behind the window)
  }

  // kind: 'delete' | 'move' | 'insert' (pictures: the names of the pictures, in the order they go in). options: { total, label(page) (the number printed on the page when it is not the page's place in the file, else ''), thumbnail(page) -> canvas, apply(change) -> promise, note (a line about the numbers) }
  function open(kind, options) {
    if (state) return;
    const total = Math.max(1, Math.floor(Number(options.total)) || 1), grid = $('pages-grid');
    const s = state = { kind: kind === 'move' || kind === 'insert' ? kind : 'delete', total, thumbnail: options.thumbnail, apply: options.apply, pictures: Array.isArray(options.pictures) ? options.pictures.map(String) : [], selected: new Set(), before: null, pick: kind === 'insert' ? 'place' : 'pages', anchor: 0, fieldError: '', beforeError: '', change: null, busy: false, tiles: new Map(), queue: [], running: 0, observer: null, previous: doc.activeElement };
    const move = s.kind === 'move', insert = s.kind === 'insert', placing = move || insert;
    $('pages-heading').textContent = insert ? 'Insert Pages' : move ? 'Move Pages' : 'Delete Pages'; $('pages-intro').textContent = INTRO[s.kind];
    $('pages-pages-label').textContent = move ? 'Pages to Move' : 'Pages to Delete';
    $('pages-fields').classList.toggle('is-move', move); $('pages-pages-field').hidden = insert; $('pages-before-field').hidden = !placing; $('pages-pick').hidden = !move;
    $('pages-before').setAttribute('aria-label', insert ? 'The Page the Pictures Go in Front Of' : 'The Page the Moved Pages Go in Front Of');
    $('pages-pictures').hidden = !insert; $('pages-pictures-list').replaceChildren(...(insert ? s.pictures : []).map(name => { const item = doc.createElement('li'); item.textContent = name; item.title = name; return item; }));
    $('pages-pages').value = ''; $('pages-before').value = ''; $('pages-pick-pages').checked = true; $('pages-pick-place').checked = false;
    $('pages-hint').textContent = (options.note || 'Page numbers are the places of the pages in the file, counting from the first page.') + (insert ? ' Type a page number, or "end" to put the pictures after the last page.' : ' Type numbers or ranges such as 5, 3-6 or 1, 4, 8-9.');
    $('pages-go').textContent = insert ? 'Insert' : move ? 'Move' : 'Delete'; busy(false); setError('');
    const fragment = doc.createDocumentFragment();
    const makeTile = (page, caption, extra = '') => {
      const tile = doc.createElement('button'); tile.type = 'button'; tile.className = 'pages-tile' + extra; tile.dataset.page = String(page); tile.setAttribute('aria-pressed', 'false');
      const picture = doc.createElement('span'); picture.className = 'pages-thumb'; const words = doc.createElement('span'); words.className = 'pages-caption'; words.textContent = caption;
      tile.append(picture, words); return tile;
    };
    for (let page = 1; page <= total; page++) {
      const printed = options.label ? String(options.label(page) || '') : '';
      const tile = makeTile(page, printed && printed !== String(page) ? page + ' (' + printed + ')' : String(page)); tile.setAttribute('aria-label', 'Page ' + page + (printed && printed !== String(page) ? ', Numbered ' + printed : ''));
      s.tiles.set(page, tile); fragment.appendChild(tile);
    }
    if (placing) { const end = makeTile(total + 1, 'End of the Book', ' pages-end'); end.setAttribute('aria-label', 'The End of the Book'); s.tiles.set(total + 1, end); fragment.appendChild(end); end.querySelector('.pages-thumb').textContent = '⤓'; end.dataset.state = 'done'; }
    grid.replaceChildren(fragment); grid.scrollTop = 0;
    if (typeof IntersectionObserver === 'function') {
      s.observer = new IntersectionObserver(entries => {
        for (const entry of entries) if (!entry.isIntersecting) unwant(s, Number(entry.target.dataset.page));
        /* (the queue is taken from its end: a batch goes in descending order so that the first page of the batch is drawn first) */
        for (const entry of entries.filter(each => each.isIntersecting).sort((a, b) => Number(b.target.dataset.page) - Number(a.target.dataset.page))) want(s, Number(entry.target.dataset.page));
      }, { root: grid, rootMargin: '240px 0px' });
      for (const [page, tile] of s.tiles) if (page <= total) s.observer.observe(tile);
    } else for (let page = 1; page <= Math.min(total, 12); page++) want(s, page);
    $('pages-backdrop').classList.add('open'); doc.addEventListener('keydown', onKey, true);
    refresh(); const first = insert ? $('pages-before') : $('pages-pages'); first.focus(); first.select();
  }

  // force: the book is being closed or replaced (also while the change is being made).
  function close(force = false) {
    const s = state; if (!s || (s.busy && !force)) return;
    state = null; s.queue.length = 0; s.observer?.disconnect();
    $('pages-grid').replaceChildren(); $('pages-pictures-list').replaceChildren(); $('pages-pictures').hidden = true; $('pages-pages-field').hidden = false; $('pages-backdrop').classList.remove('open'); doc.removeEventListener('keydown', onKey, true);
    const progress = $('pages-progress'); progress.hidden = true; for (const id of ['pages-pages', 'pages-before', 'pages-pick-pages', 'pages-pick-place', 'pages-cancel', 'pages-x']) $(id).disabled = false;
    if (s.previous?.isConnected) s.previous.focus?.({ preventScroll: true });
  }

  $('pages-grid').addEventListener('click', event => { if (state) onGridClick(event); });
  $('pages-pages').addEventListener('input', () => { if (state) onPagesInput(); });
  $('pages-before').addEventListener('input', () => { if (state) onBeforeInput(); });
  /* the box that has the keyboard says what a click on a page chooses (a move: the pages, or the place) */
  $('pages-before').addEventListener('focus', () => { if (state?.kind === 'move' && state.pick !== 'place') { state.pick = 'place'; $('pages-pick-place').checked = true; } });
  $('pages-pages').addEventListener('focus', () => { if (state?.kind === 'move' && state.pick !== 'pages') { state.pick = 'pages'; $('pages-pick-pages').checked = true; } });
  for (const id of ['pages-pick-pages', 'pages-pick-place']) $(id).addEventListener('change', () => { if (state) state.pick = $('pages-pick-place').checked ? 'place' : 'pages'; });
  $('pages-go').onclick = go; $('pages-cancel').onclick = $('pages-x').onclick = () => close();
  $('pages-backdrop').addEventListener('mousedown', event => { if (event.target === $('pages-backdrop') && state && !state.busy) close(); });

  return { open, close, isOpen, isBusy: () => !!state?.busy };
}
