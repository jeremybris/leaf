'use strict';
// The screen stays on while a book is open (1.9.67). One blocker of Electron's powerSaveBlocker ('prevent-display-sleep': the display does not go dark or to sleep, the screen saver does not start and the computer
// does not go to sleep on its own) is held for as long as at least one window has the reader open and can be seen. A window that is put away in the tray, closed, reloaded or whose page crashed no longer counts, and
// when the program quits nothing is kept. The page tells the main process when the reader opens and closes ('leaf:reading'); this file only knows about window ids.
function createKeepAwake({ powerSaveBlocker, log = () => {} } = {}) {
  const reading = new Set(), hidden = new Set(); let blocker = null;
  const wanted = () => [...reading].some(id => !hidden.has(id));
  function sync() {
    try {
      if (wanted() && blocker === null) { blocker = powerSaveBlocker.start('prevent-display-sleep'); log('the screen is kept on'); }
      else if (!wanted() && blocker !== null) { const id = blocker; blocker = null; if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id); log('the screen may go to sleep again'); }
    } catch (error) { log('keeping the screen on failed: ' + (error?.message || error)); }
  }
  return {
    reading(id, on) { if (on) reading.add(id); else reading.delete(id); sync(); },
    hidden(id, on) { if (on) hidden.add(id); else hidden.delete(id); sync(); },
    forget(id) { reading.delete(id); hidden.delete(id); sync(); },
    release() { reading.clear(); hidden.clear(); sync(); },
    active: () => blocker !== null,
    count: () => reading.size
  };
}
module.exports = { createKeepAwake };
