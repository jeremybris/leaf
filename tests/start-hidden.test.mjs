// Run with: node --test
// Start Leaf on Startup starts Leaf in the background (1.9.87): the Windows startup entry carries --hidden, and a Leaf started with it makes no window and shows its tray icon, when the tray can be made.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8'), html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');

test('the startup entry carries --hidden, and the old one without it is replaced by the same call', () => {
  assert.ok(main.includes("const START_HIDDEN_ARG = '--hidden';"));
  assert.ok(main.includes("app.setLoginItemSettings({ openAtLogin: startOnLogin, path: process.execPath, args: [START_HIDDEN_ARG] }); const now = app.getLoginItemSettings({ path: process.execPath, args: [START_HIDDEN_ARG] });"), 'set and asked with the same argument');
  assert.equal((main.match(/setLoginItemSettings\(/g) || []).length, 1, 'one call, as before');
});

test('a start with --hidden, with the setting on, no book asked for and a tray that works, makes no window and opens no book; otherwise the window opens as always', () => {
  assert.ok(main.includes("const backgroundStart = process.argv.includes(START_HIDDEN_ARG) && startOnLogin && !asked && trayController.show();"), 'the tray icon is made first: without it there is no way back');
  assert.ok(main.includes('if (!backgroundStart) openRequests.pending.push(...await startupRequests(asked));'), 'the book that was being read does not open in a window nobody sees');
  assert.ok(main.includes('const firstWindow = createWindow({ hidden: backgroundStart }); if (backgroundStart) hiddenToTray.add(firstWindow); installApplicationMenu(); if (!backgroundStart) applyTray();'), 'the window is made hidden and counts as put away; the tray is left as it is');
  assert.ok(main.includes('function createWindow({ hidden = false } = {}) {') && main.includes('new BrowserWindow({ show: !hidden, width: 1440, height: 960,'));
});

test('the icon, or a second start, brings the window; the icon goes once the window shows when Minimize to Tray is off; a startup start while Leaf runs does nothing', () => {
  assert.ok(main.includes("win.on('show', () => { if (hiddenToTray.delete(win)) { tellTray(win, 'shown'); if (!minimizeToTray) applyTray(); } });"));
  assert.ok(main.includes("if (argv.includes(START_HIDDEN_ARG) && !asked && libraryWindow()) return;"));
  assert.match(main, /function showFromTray\(\) \{\s*const win = libraryWindow\(\) \|\| createWindow\(\);[\s\S]*?win\.show\(\); win\.focus\(\);/);
});

test('the words behind the "?" say that Leaf starts in the background', () => {
  const note = html.match(/id="help-start-on-login" hidden>([^<]*)</)?.[1] || '';
  assert.ok(note.includes('in the background: no window opens') && note.includes('icon in the system tray') && note.includes('Off by default.'), note);
});
