'use strict';
// "Minimize to Tray" (Settings): while it is on, closing Leaf's window does not end the program: the window is put away and Leaf goes on running in the background (sharing, the connection to a host
// library, the reading position...) with its icon in the system tray. The icon opens the window again; its menu has Open and Quit. The reader's red x counts as closing the window (it puts it away too); File > Quit and the tray's Quit still end Leaf.
// The setting is off by default. This file holds what can be run without Electron: the icon's picture, the rule for a closing window, and the tray's controller.

const fs = require('node:fs'), path = require('node:path');

// ---- the icon: the app's round open-book picture, as a 64 px PNG (src/main/assets/tray-icon.png, made from scripts/icon/leaf-icon.png by scripts/make-icons.cjs); Windows scales it to the size its tray needs.
// It is read when the icon is made, so a missing file is reported like any other failure to make the tray icon.
const trayIconFile = path.join(__dirname, 'assets', 'tray-icon.png');
const trayIconPng = () => fs.readFileSync(trayIconFile);

// ---- the rule: a closing window is put away (instead of closed) only while the setting is on, the program is not being ended, and the tray icon is really there (without it there would be no way back)
const shouldHideOnClose = ({ enabled, quitting, trayReady }) => enabled === true && quitting !== true && trayReady === true;

// ---- the tray icon and its menu. show() makes it (once), hide() takes it away; failing to make it is reported (false), never thrown.
function createTrayController({ Tray, Menu, nativeImage, onOpen, onQuit, tooltip = 'Leaf Book Library', log = () => {}, iconPng = trayIconPng }) {
  let tray = null;
  const alive = () => !!tray && !(typeof tray.isDestroyed === 'function' && tray.isDestroyed());
  return {
    show() {
      if (alive()) return true;
      try {
        tray = new Tray(nativeImage.createFromBuffer(iconPng()));
        tray.setToolTip(tooltip);
        tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Leaf Book Library', click: () => onOpen() }, { type: 'separator' }, { label: 'Quit', click: () => onQuit() }]));
        tray.on('click', () => onOpen()); tray.on('double-click', () => onOpen());
        return true;
      } catch (error) { log('The tray icon could not be made:', error); tray = null; return false; }
    },
    hide() { if (alive()) { try { tray.destroy(); } catch {} } tray = null; },
    ready: alive,
  };
}

module.exports = { trayIconFile, trayIconPng, shouldHideOnClose, createTrayController };
