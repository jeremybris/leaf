'use strict';
// The window's title bar belongs to the page (1.9.65): the window is made with a hidden title bar and a window controls overlay (the minimize, maximize and close buttons that Windows draws, in the colour of the page),
// and the strip across the top of the page (#titlebar) holds what the native bar and the menu bar held: the application menu (File, Edit, View, Window, Help) as buttons that open the very same native menus, and
// the place to drag the window by. This file is the main process's part of it: which menus there are, popping one up under its button, and the colours of the overlay following the colours chosen in Customization.
const OVERLAY_HEIGHT = 36;
const HEX = /^#[0-9a-f]{6}$/i;

// The top-level menus of an application menu that can be shown: [{ index, label }] (index = the place in the menu, which is what is asked for again)
function topMenus(menu) {
  const out = [];
  (menu?.items || []).forEach((item, index) => { if (item && item.visible !== false && item.submenu) out.push({ index, label: String(item.label || '').replace(/&/g, '') }); });
  return out;
}
function overlayOptions(colors) {
  const color = HEX.test(String(colors?.color || '')) ? colors.color : null, symbolColor = HEX.test(String(colors?.symbolColor || '')) ? colors.symbolColor : null;
  return color && symbolColor ? { color, symbolColor, height: OVERLAY_HEIGHT } : null;
}

function register({ ipcMain, Menu, BrowserWindow, isAppWindow = () => true }) {
  ipcMain.handle('leaf:menu-labels', () => topMenus(Menu.getApplicationMenu()));
  ipcMain.handle('leaf:menu-popup', (event, request) => {
    const win = BrowserWindow.fromWebContents(event.sender), entry = Menu.getApplicationMenu()?.items?.[Number(request?.index)];
    if (!win || win.isDestroyed() || !isAppWindow(win) || !entry?.submenu) return false;
    entry.submenu.popup({ window: win, x: Math.max(0, Math.round(Number(request.x) || 0)), y: Math.max(0, Math.round(Number(request.y) || 0)) });
    return true;
  });
  ipcMain.handle('leaf:title-bar-fullscreen', event => { const win = BrowserWindow.fromWebContents(event.sender); return Boolean(win && !win.isDestroyed() && (win.isFullScreen() || spanning.has(win))); });
  ipcMain.handle('leaf:title-bar-colors', (event, colors) => {
    const win = BrowserWindow.fromWebContents(event.sender), options = overlayOptions(colors);
    if (!win || win.isDestroyed() || !isAppWindow(win) || !options) return false;
    lastOverlay.set(win, options); if (spanning.has(win)) return true;   // (kept for when the span ends: while it lasts the buttons stay unseen)
    try { win.setTitleBarOverlay(options); return true; } catch { return false; }
  });
}
// Fullscreen across two monitors (window-span.cjs) is not the window's own fullscreen: the window is stretched over both screens, so Windows goes on drawing its three buttons and no event says
// "fullscreen". Since 2.0.1 it is treated like fullscreen on one monitor: the page is told (it takes its strip away and --tb is 0) and the buttons are made unseen (no colour, one pixel high) until
// the span ends, when they get back the colours the page last asked for.
const spanning = new WeakSet(), lastOverlay = new WeakMap();
const SPAN_EDGE = '#10151b';
const HIDDEN_OVERLAY = { color: '#00000000', symbolColor: '#00000000', height: 1 }, DEFAULT_OVERLAY = { color: '#080b0f', symbolColor: '#f1f3f1', height: OVERLAY_HEIGHT };
function setSpanning(win, on, edge = '') {
  on = Boolean(on);
  if (!win || win.isDestroyed() || spanning.has(win) === on) return false;
  if (on) spanning.add(win); else spanning.delete(win);
  try { win.setTitleBarOverlay(on ? HIDDEN_OVERLAY : (lastOverlay.get(win) || DEFAULT_OVERLAY)); } catch {}
  // (2.0.2) Windows 11 draws a line one pixel wide round every window, in the accent colour of the computer when that is switched on in its settings (a blue line down the left and across
  // the top of the two screens). A stretched window cannot lose the line, so while it spans the line is given the colour of what is behind the book; afterwards it follows the settings again.
  try { if (typeof win.setAccentColor === 'function') win.setAccentColor(on ? (HEX.test(String(edge)) ? edge : SPAN_EDGE) : null); } catch {}
  try { if (!win.webContents.isDestroyed()) win.webContents.send('leaf:title-bar-fullscreen', on || win.isFullScreen()); } catch {}
  return true;
}
// A window in fullscreen has no buttons of Windows over it (the overlay API of the page does not say so): the page is told, and takes the strip away.
function watch(win) {
  /* (what the event says, not isFullScreen(): that still answers the old state while the event is being sent) */
  const tell = on => { try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('leaf:title-bar-fullscreen', on); } catch {} };
  win.on('enter-full-screen', () => tell(true)); win.on('leave-full-screen', () => tell(spanning.has(win)));
}
module.exports = { register, watch, setSpanning, topMenus, overlayOptions, OVERLAY_HEIGHT, HIDDEN_OVERLAY, SPAN_EDGE };
