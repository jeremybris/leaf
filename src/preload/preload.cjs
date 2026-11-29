const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('leaf', Object.freeze({
  chooseLibrary: () => ipcRenderer.invoke('leaf:choose-folder'),
  menuLabels: () => ipcRenderer.invoke('leaf:menu-labels'),
  titleBarFullscreen: () => ipcRenderer.invoke('leaf:title-bar-fullscreen'),
  onTitleBarFullscreen: callback => { const handler = (_event, on) => callback(Boolean(on)); ipcRenderer.on('leaf:title-bar-fullscreen', handler); return () => ipcRenderer.removeListener('leaf:title-bar-fullscreen', handler); },
  menuPopup: request => ipcRenderer.invoke('leaf:menu-popup', { index: Number(request?.index), x: Number(request?.x), y: Number(request?.y) }),
  setTitleBarColors: colors => ipcRenderer.invoke('leaf:title-bar-colors', { color: String(colors?.color || ''), symbolColor: String(colors?.symbolColor || '') }),
  pickLibraryFolder: () => ipcRenderer.invoke('leaf:pick-library-folder'),
  addBooks: () => ipcRenderer.invoke('leaf:add-books'),
  openCoverLog: () => ipcRenderer.invoke('leaf:open-cover-log'),
  openReaderLog: () => ipcRenderer.invoke('leaf:open-reader-log'),
  openMetadataLog: () => ipcRenderer.invoke('leaf:open-metadata-log'),
  sharingStatus: () => ipcRenderer.invoke('leaf:sharing-status'),
  sharingRefresh: () => ipcRenderer.invoke('leaf:sharing-refresh'),
  sharingAllowFirewall: () => ipcRenderer.invoke('leaf:sharing-allow-firewall'),
  sharingRetryInternet: () => ipcRenderer.invoke('leaf:sharing-retry-internet'),
  connectLibrary: (address, pin) => ipcRenderer.invoke('leaf:connect-library', address, pin),
  disconnectHost: () => ipcRenderer.invoke('leaf:disconnect-host'),
  listPrinters: () => ipcRenderer.invoke('leaf:list-printers'),
  printPages: job => ipcRenderer.invoke('leaf:print-pages', job),
  captureViewer: rect => ipcRenderer.invoke('leaf:capture-viewer', rect),
  openLeafFolder: () => ipcRenderer.invoke('leaf:open-user-data-folder'),
  openBookFolder: id => ipcRenderer.invoke('leaf:open-book-folder', String(id)),
  markedUpCopy: (id, open) => ipcRenderer.invoke('leaf:marked-up-copy', String(id), !!open),
  removeLocalCopy: id => ipcRenderer.invoke('leaf:remove-local-copy', String(id)),
  // "Delete All Local Copies" of a collection (2.0.13): the downloaded copies among these books, to the Recycle Bin ({ ok, removed, failed, library }).
  removeDownloadedCopies: ids => ipcRenderer.invoke('leaf:remove-downloaded-copies', (Array.isArray(ids) ? ids : []).map(String)),
  // "Download" on a book streamed from a shared library: saved in this computer's library as a marked up copy ({ ok, error?, folder?, library? }); the progress is told as it goes.
  downloadHostBook: id => ipcRenderer.invoke('leaf:download-host-book', String(id)),
  onDownloadProgress: callback => { const handler = (_event, progress) => callback(progress); ipcRenderer.on('leaf:download-progress', handler); return () => ipcRenderer.removeListener('leaf:download-progress', handler); },
  onLibraryChanged: callback => { const handler = (_event, library) => callback(library); ipcRenderer.on('leaf:library-changed', handler); return () => ipcRenderer.removeListener('leaf:library-changed', handler); },
  setFullscreen: mode => ipcRenderer.invoke('leaf:set-fullscreen', mode === 'span' ? 'span' : (mode === 'single' || mode === true) ? 'single' : 'off'),
  // A book that Windows asked Leaf to open (a double-click in File Explorer, "Open with"): { book } or { error }. Asking is what hands over a request that came before the page was ready.
  onOpenFile: callback => { const handler = (_event, request) => callback(request); ipcRenderer.on('leaf:open-file', handler); ipcRenderer.invoke('leaf:ready-for-files').then(list => { for (const request of Array.isArray(list) ? list : []) callback(request); }).catch(() => {}); return () => ipcRenderer.removeListener('leaf:open-file', handler); },
  // Which book is open in the reader (null: none), so the next start can open it again; and the reader's last reading position as its window closes (answered when it has been written).
  reading: id => ipcRenderer.send('leaf:reading', id === null || id === undefined ? null : String(id)),
  saveProgressSync: (id, data) => ipcRenderer.sendSync('leaf:save-progress-sync', String(id), data) === true,
  // Exits the application (the reader's red x). The reading position is written as the window closes, so the next start reopens the book.
  quitApp: () => ipcRenderer.send('leaf:quit-app'),
  // Edit > Rotate: the app asks the page to turn the open book; the page says whether a book can be turned (a PDF or a picture that is open) so the menu item is on or off.
  onRotate: callback => { const handler = () => callback(); ipcRenderer.on('leaf:rotate', handler); return () => ipcRenderer.removeListener('leaf:rotate', handler); },
  rotatable: flag => ipcRenderer.send('leaf:rotatable', flag === true),
  // Edit > Delete Pages / Move Pages: the app asks the page to open the window for the pages ('delete' or 'move'); the page says whether the pages of the open book can be changed (a PDF of this computer that has loaded) so the two menu items are on or off.
  onPageEdit: callback => { const handler = (_event, kind) => callback(kind === 'move' ? 'move' : kind === 'insert' ? 'insert' : 'delete'); ipcRenderer.on('leaf:page-edit', handler); return () => ipcRenderer.removeListener('leaf:page-edit', handler); },
  pagesEditable: flag => ipcRenderer.send('leaf:pages-editable', flag === true),
  // The four items of Edit that are about the pages of a PDF (Rotate, Insert Pages, Delete Pages, Move Pages) are shown only while a PDF is open in the reader: the page says when one is. Insert Pages asks for the pictures here ({ ok, pictures: [{ name, bytes }] } or { canceled } or { error }).
  pdfOpen: flag => ipcRenderer.send('leaf:pdf-open', flag === true),
  pickInsertPictures: () => ipcRenderer.invoke('leaf:pick-insert-pictures'),
  onShowControls: callback => { const handler = (_event, sections) => callback(Array.isArray(sections) ? sections : []); ipcRenderer.on('leaf:show-controls', handler); return () => ipcRenderer.removeListener('leaf:show-controls', handler); },
  onSpanLayout: callback => { const handler = (_event, layout) => callback({ left: Number(layout?.left) || 0, right: Number(layout?.right) || 0 }); ipcRenderer.on('leaf:span-layout', handler); return () => ipcRenderer.removeListener('leaf:span-layout', handler); },
  onFullscreenChanged: callback => { const handler = (_event, mode) => callback(mode === 'span' ? 'span' : mode === 'single' ? 'single' : 'off'); ipcRenderer.on('leaf:fullscreen-changed', handler); return () => ipcRenderer.removeListener('leaf:fullscreen-changed', handler); },
  onTrayVisibility: callback => { const handler = (_event, state) => callback(state === 'hidden' ? 'hidden' : 'shown'); ipcRenderer.on('leaf:tray-visibility', handler); return () => ipcRenderer.removeListener('leaf:tray-visibility', handler); },
  openBookFile: id => ipcRenderer.invoke('leaf:open-book-file', String(id)),
  readBookRange: (id, begin, end) => ipcRenderer.invoke('leaf:read-book-range', String(id), Number(begin), Number(end)),
  // Settings > Convert. The files to convert are chosen here or dropped on the list; each comes back as { token, name, size, folder } (the program knows a file by its token). A dropped file's path is read by Electron, never by the page.
  convertPickFiles: from => ipcRenderer.invoke('leaf:convert-pick-files', String(from)),
  convertAddPaths: (paths, from) => ipcRenderer.invoke('leaf:convert-add-paths', Array.isArray(paths) ? paths.map(String) : [], String(from)),
  convertPathOf: file => require('electron').webUtils.getPathForFile(file),
  convertPickFolder: () => ipcRenderer.invoke('leaf:convert-pick-folder'),
  convertForget: tokens => ipcRenderer.invoke('leaf:convert-forget', Array.isArray(tokens) ? tokens.map(String) : []),
  convertShow: file => ipcRenderer.invoke('leaf:convert-show', String(file)),
  // Settings > PDF Tools: a PDF chosen with Browse comes back as { added: [{ token, name, size, folder }], rejected: [{ name, reason }] }; a result is shown in its folder.
  pdfToolsPick: () => ipcRenderer.invoke('leaf:pdftools-pick'),
  pdfToolsPickFiles: kinds => ipcRenderer.invoke('leaf:pdftools-pick-files', String(kinds)),
  pdfToolsPickFolder: () => ipcRenderer.invoke('leaf:pdftools-pick-folder'),
  pdfToolsClipboard: () => ipcRenderer.invoke('leaf:pdftools-clipboard'),
  pdfToolsForget: tokens => ipcRenderer.invoke('leaf:pdftools-forget', Array.isArray(tokens) ? tokens.map(String) : []),
  pdfToolsShow: file => ipcRenderer.invoke('leaf:pdftools-show', String(file))
}));
