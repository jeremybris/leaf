// The title bar as part of the page (1.9.65; src/main/titlebar.cjs makes the window with a hidden title bar and the buttons of Windows drawn over the page). The strip #titlebar across the top is in the colour of the
// sidebar, holds the application menu as buttons (the menus themselves are the native ones, opened under the button) and is the place to drag the window by; the page below it starts where it ends (--tb).
// With the window in fullscreen the buttons and the strip are gone and --tb is 0. In a browser, or with a window that has its own bar, nothing here does anything.
const FALLBACK_HEIGHT = 36;

// A CSS colour as #rrggbb (what the window's overlay is told); null when it is not a colour
export function hexOf(value, doc = document) {
  try {
    const probe = doc.createElement('i'); probe.style.color = String(value || '').trim(); if (!probe.style.color) return null;
    doc.body.appendChild(probe); const rgb = doc.defaultView.getComputedStyle(probe).color; probe.remove();
    const match = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(rgb);
    return match ? '#' + [match[1], match[2], match[3]].map(part => Number(part).toString(16).padStart(2, '0')).join('') : null;
  } catch { return null; }
}

export function setupTitleBar() {
  const bar = document.getElementById('titlebar'), overlay = navigator.windowControlsOverlay, leaf = window.leaf;
  if (!bar || !overlay || !leaf?.menuLabels) return null;
  const root = document.documentElement;
  let fullscreen = false;
  const place = () => {
    const on = Boolean(overlay.visible) && !fullscreen, height = on ? Math.round(overlay.getTitlebarAreaRect().height) || FALLBACK_HEIGHT : 0;
    root.style.setProperty('--tb', height + 'px'); document.body.classList.toggle('has-titlebar', on); bar.hidden = !on;
  };
  overlay.addEventListener('geometrychange', place); place();
  /* in fullscreen Windows draws no buttons and the strip goes too */
  leaf.onTitleBarFullscreen?.(on => { fullscreen = on; place(); }); leaf.titleBarFullscreen?.().then(on => { fullscreen = Boolean(on); place(); }).catch(() => {});
  const menu = document.getElementById('titlebar-menu');
  leaf.menuLabels().then(list => {
    menu.replaceChildren(...(Array.isArray(list) ? list : []).map(item => {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = item.label; button.dataset.menu = String(item.index);
      button.addEventListener('click', () => { const box = button.getBoundingClientRect(); leaf.menuPopup({ index: item.index, x: box.left, y: box.bottom }); });
      return button;
    }));
  }).catch(() => {});
  // the buttons of Windows are drawn in the colour of the strip, which follows the colours chosen in Settings > Customization
  let sent = '';
  const sendColors = () => {
    const side = document.querySelector('.sidebar'), color = hexOf(side ? getComputedStyle(side).backgroundColor : '') || hexOf(getComputedStyle(root).getPropertyValue('--side')), symbolColor = hexOf(getComputedStyle(root).getPropertyValue('--text'));
    if (!color || !symbolColor) return;
    root.style.setProperty('--tb-bg', color);
    const key = color + '/' + symbolColor; if (key === sent) return; sent = key; leaf.setTitleBarColors?.({ color, symbolColor });
  };
  /* the colours chosen in Customization are written into <style id="leaf-theme"> in the head */
  let queued = 0; const later = () => { clearTimeout(queued); queued = setTimeout(sendColors, 120); };
  new MutationObserver(later).observe(document.head, { childList: true, subtree: true, characterData: true }); new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
  sendColors();
  return { place, sendColors };
}
