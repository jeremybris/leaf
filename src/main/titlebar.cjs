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
  ipcMain.handle('leaf:title-bar-fullscreen', event => { const win = BrowserWindow.fromWebContents(event.sender); return Boolean(win && !win.isDestroyed() && win.isFullScreen()); });
  ipcMain.handle('leaf:title-bar-colors', (event, colors) => {
    const win = BrowserWindow.fromWebContents(event.sender), options = overlayOptions(colors);
    if (!win || win.isDestroyed() || !isAppWindow(win) || !options) return false;
    try { win.setTitleBarOverlay(options); return true; } catch { return false; }
  });
}
// A window in fullscreen has no buttons of Windows over it (the overlay API of the page does not say so): the page is told, and takes the strip away.
function watch(win) {
  /* (what the event says, not isFullScreen(): that still answers the old state while the event is being sent) */
  const tell = on => { try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('leaf:title-bar-fullscreen', on); } catch {} };
  win.on('enter-full-screen', () => tell(true)); win.on('leave-full-screen', () => tell(false));
}
module.exports = { register, watch, topMenus, overlayOptions, OVERLAY_HEIGHT };
