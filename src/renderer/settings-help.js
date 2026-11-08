// The "?" beside a setting (Settings > Application and Metadata): pointing at it shows what the setting does, in a small panel beside it; a
// right click (or a click) pins the panel open until the next click, Escape, or a click elsewhere. The words themselves stay in the page, in a
// hidden element the "?" names (data-help="<its id>"), so that what the page writes into them (the model's name and size) is shown as it is now.

// Where the panel goes: under the "?" and starting at its left edge, pulled left to stay within the window; above it when there is no room below.
export function placeTip(anchor, tip, viewport, gap = 8, margin = 10) {
  const width = Math.min(tip.width, Math.max(0, viewport.width - margin * 2));
  let left = anchor.left; if (left + width > viewport.width - margin) left = viewport.width - margin - width; if (left < margin) left = margin;
  const below = anchor.bottom + gap, above = anchor.top - gap - tip.height;
  const fits = below + tip.height <= viewport.height - margin, top = fits || above < margin ? below : above;
  return { left: Math.round(left), top: Math.round(Math.max(margin, top)), width: Math.round(width), placement: top === below ? 'below' : 'above' };
}

// Wires every "?" under `root` to the one panel `tip`. Returns the controls (for tests, and for closing the panel when the dialog closes).
export function wireSettingsHelp(root, tip, { document: doc = globalThis.document, window: win = globalThis.window } = {}) {
  let shown = null, pinned = false;
  const textOf = button => doc.getElementById(button.dataset.help || '');
  const place = button => {
    const anchor = button.getBoundingClientRect(), box = tip.getBoundingClientRect();
    const at = placeTip(anchor, { width: box.width || tip.offsetWidth, height: box.height || tip.offsetHeight }, { width: win.innerWidth, height: win.innerHeight });
    tip.style.left = at.left + 'px'; tip.style.top = at.top + 'px'; tip.dataset.placement = at.placement;
  };
  const show = button => {
    const text = textOf(button); if (!text) return;
    if (shown !== button) { tip.innerHTML = text.innerHTML; shown = button; }
    tip.hidden = false; tip.style.maxWidth = ''; place(button);
    for (const other of root.querySelectorAll('.settings-help')) other.setAttribute('aria-expanded', other === button ? 'true' : 'false');
  };
  const hide = () => { if (!shown) return; tip.hidden = true; shown.setAttribute('aria-expanded', 'false'); shown = null; pinned = false; };
  const pin = button => { if (shown === button && pinned) { hide(); return; } show(button); pinned = true; };
  for (const button of root.querySelectorAll('.settings-help')) {
    button.addEventListener('mouseenter', () => { if (!pinned) show(button); });
    button.addEventListener('mouseleave', () => { if (!pinned) hide(); });
    button.addEventListener('focus', () => { if (!pinned) show(button); });
    button.addEventListener('blur', () => { if (!pinned) hide(); });
    button.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); pin(button); });
    button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); pin(button); });
  }
  doc.addEventListener('pointerdown', event => { if (shown && !tip.contains(event.target) && !event.target.closest?.('.settings-help')) hide(); }, true);
  doc.addEventListener('keydown', event => { if (event.key === 'Escape' && shown) { event.stopPropagation(); hide(); } }, true);
  root.addEventListener('scroll', () => { if (shown) place(shown); }, true);
  win.addEventListener('resize', () => { if (shown) place(shown); });
  return { show, hide, pin, isShown: () => shown, isPinned: () => pinned };
}
