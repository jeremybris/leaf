// The compact layout of the reading interface (2.0.7), made for a phone: the bar at the top holds only the button of the side menu, the table of
// contents, the page orientation and the two close buttons, the bar at the bottom only the line of the reading progress, and everything else (the
// title and its menu, the search, the pen, the annotations, colorization, the reading direction, reading aloud, the page number and its arrows, the
// text size and font, the zoom, printing) is in a side menu that the button opens.
//
// It is a layout of its own, by name: READER_UI.compact. Leaf for Android uses it; Leaf for Windows uses READER_UI.full (everything in the two bars),
// and can be given the compact one later by storing its name (setReaderUi('compact')). Nothing of the interface is made twice: the same buttons are
// moved into the side menu and back (a mark is left where each one was), so every one of them keeps what it does.
export const READER_UI = { full: 'full', compact: 'compact' };
const STORED = 'leaf.reader-ui';

// What goes into the side menu, in the order it is shown there (ids; a group moves with everything in it).
export const COMPACT_MENU = ['reader-left', 'reader-subtitle', 'reader-center', 'reader-pen', 'reader-annotations-toggle', 'reader-colorize', 'reader-manga', 'reader-voice', 'reader-footer-left', 'reader-text-control', 'reader-zoom-control'];
// What stays in the bars: the side menu's own button, the table of contents, the page orientation, the two close buttons (top), the progress line (bottom).
export const COMPACT_BAR = ['reader-menu-toggle', 'reader-toc-toggle', 'reader-layout', 'reader-close', 'reader-quit', 'reader-scrubber'];

export const isAndroidApp = (agent = (typeof navigator !== 'undefined' && navigator.userAgent) || '') => String(agent).includes('LeafAndroid/');
// The layout to use: the one that was chosen (stored by name), else compact on Android and full elsewhere.
export function readerUiMode({ stored = null, android = false } = {}) { return stored === READER_UI.compact || stored === READER_UI.full ? stored : android ? READER_UI.compact : READER_UI.full; }

let moved = [];   // [{ node, mark }]: what is in the side menu now, and the mark at the place each came from

function find(doc, key) { return doc.getElementById(key) || doc.querySelector('#reader .' + key); }

function makeSide(doc, reader) {
  let side = doc.getElementById('reader-side'); if (side) return side;
  side = doc.createElement('aside'); side.id = 'reader-side'; side.className = 'reader-side'; side.setAttribute('aria-label', 'Reading Tools'); side.hidden = true;
  const head = doc.createElement('div'); head.className = 'reader-side-head';
  const name = doc.createElement('strong'); name.textContent = 'Reading Tools';
  const close = doc.createElement('button'); close.type = 'button'; close.className = 'toc-close reader-side-close'; close.id = 'reader-side-close'; close.title = 'Close'; close.setAttribute('aria-label', 'Close the Reading Tools'); close.textContent = '×';
  head.append(name, close);
  const body = doc.createElement('div'); body.className = 'reader-side-body'; body.id = 'reader-side-body';
  side.append(head, body);
  const shade = doc.createElement('div'); shade.className = 'reader-side-shade'; shade.id = 'reader-side-shade'; shade.hidden = true;
  reader.append(shade, side);
  const toggle = doc.createElement('button'); toggle.type = 'button'; toggle.className = 'reader-button reader-menu-toggle'; toggle.id = 'reader-menu-toggle'; toggle.title = 'Reading Tools'; toggle.setAttribute('aria-label', 'Reading Tools'); toggle.setAttribute('aria-haspopup', 'dialog'); toggle.setAttribute('aria-expanded', 'false'); toggle.hidden = true;
  toggle.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="17" r="2"/></svg>';
  const controls = reader.querySelector('.reader-controls'); if (controls) controls.prepend(toggle);
  const open = on => { side.hidden = !on; shade.hidden = !on; reader.classList.toggle('reader-side-open', on); toggle.setAttribute('aria-expanded', String(on)); };
  toggle.addEventListener('click', event => { event.stopPropagation(); open(side.hidden); });
  close.addEventListener('click', () => open(false)); shade.addEventListener('click', () => open(false));
  // Escape (and Back on a phone, which is sent as Escape, more than once) closes the side menu and nothing else: the book stays open.
  let closedAt = 0;
  doc.addEventListener('keydown', event => { if (event.key !== 'Escape') return; const now = Date.now(); if (!side.hidden) { open(false); closedAt = now; } else if (now - closedAt > 80) return; event.stopImmediatePropagation(); event.preventDefault(); }, true);
  // A book that is closed leaves no side menu open for the next one.
  const backdrop = doc.getElementById('reader-backdrop'); if (backdrop && typeof MutationObserver === 'function') new MutationObserver(() => { if (!backdrop.classList.contains('open') && !side.hidden) open(false); }).observe(backdrop, { attributes: true, attributeFilter: ['class'] });
  side.closeSide = () => open(false);
  return side;
}

// Puts the reading interface into the layout of that name; answers the name it is in now.
export function setReaderUi(mode, { doc = document, store = true } = {}) {
  const reader = doc.getElementById('reader'); if (!reader) return READER_UI.full;
  const want = mode === READER_UI.compact ? READER_UI.compact : READER_UI.full;
  if (store) { try { localStorage.setItem(STORED, want); } catch {} }
  const side = makeSide(doc, reader), body = doc.getElementById('reader-side-body'), toggle = doc.getElementById('reader-menu-toggle');
  if (want === READER_UI.compact && !moved.length) {
    for (const key of COMPACT_MENU) { const node = find(doc, key); if (!node) continue; const mark = doc.createComment('reader-ui:' + key); node.before(mark); body.append(node); moved.push({ node, mark }); }
  } else if (want === READER_UI.full && moved.length) {
    for (const { node, mark } of moved) { mark.replaceWith(node); } moved = []; side.closeSide();
  }
  reader.classList.toggle('reader-compact', want === READER_UI.compact); if (toggle) toggle.hidden = want !== READER_UI.compact;
  return want;
}

// At the start of the page: the layout that was chosen, or the one that fits the device. On Android the two fullscreen buttons are not there at all
// (body.is-android in style.css): the app is always the whole screen.
export function setupReaderUi({ doc = document, agent } = {}) {
  const android = isAndroidApp(agent); doc.body.classList.toggle('is-android', android);
  let stored = null; try { stored = localStorage.getItem(STORED); } catch {}
  return setReaderUi(readerUiMode({ stored, android }), { doc, store: false });
}
// The side menu, closed (a book is closed, or Back on a phone): answers whether it was open.
export function closeReaderSide(doc = document) { const side = doc.getElementById('reader-side'); if (!side || side.hidden) return false; side.closeSide(); return true; }
