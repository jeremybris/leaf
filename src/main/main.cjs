const { app, BrowserWindow, dialog, ipcMain, shell, Menu, MenuItem, safeStorage, powerMonitor, powerSaveBlocker, Tray, nativeImage } = require('electron');
const path = require('node:path'), fs = require('node:fs'), fsp = require('node:fs/promises');
const crypto = require('node:crypto'), http = require('node:http'), os = require('node:os'), express = require('express'), AdmZip = function AdmZip(...args) { return new (require('adm-zip'))(...args); };   /* (2.0: the zip package is loaded when the first archive is opened, not at every start) */
const { createVoiceService, normalizeSettings: normalizeVoiceSettings } = require('./voice/piper.cjs');
app.commandLine.appendSwitch('enable-gpu-rasterization');
const pairingPin = require('./pairing-pin.cjs'), pinLimiter = pairingPin.createLimiter();   /* (the four-digit pairing PIN and the count of wrong guesses) */
const portableData = require('./portable.cjs').dataDir(process.execPath, fs.existsSync);   // (1.9.79: the portable Leaf keeps its data beside the exe; this must run before anything asks for userData, the single-instance lock included)
if (portableData) { try { fs.mkdirSync(portableData, { recursive: true }); app.setPath('userData', portableData); app.setPath('sessionData', portableData); } catch (error) { console.warn('The portable data folder could not be used:', error?.message || error); } }
// One Leaf per profile: a second start (File Explorer opening a book with Leaf while it runs, or the shortcut clicked again) hands its command line to the running one and ends.
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
let appStartedDone; const appStarted = new Promise(resolve => { appStartedDone = resolve; }); let pageServedDone, lastLocalState = 0; const firstPageServed = new Promise(resolve => { pageServedDone = resolve; }), noticeDropped = new WeakMap();   /* (2.0, a faster start: firstPageServed is done when the window's page has been given the library for the first time; only then is the host's list fetched) */ let pageMarkMade = ''; function pageMark() { if (!pageMarkMade) { try { pageMarkMade = app.getVersion() + '.' + crypto.createHash('sha1').update(fs.readFileSync(path.join(__dirname, '../../dist/renderer/index.html'))).digest('hex').slice(0, 12); } catch { pageMarkMade = app.getVersion() + '.' + Date.now().toString(36); } } return pageMarkMade; }   /* (the mark of this build of the page: its version and a hash of index.html, which names every script and sheet by its content) */ function notifyWhenLoaded(win) { const waiting = noticeDropped.has(win); noticeDropped.set(win, Date.now()); if (waiting) return; win.webContents.once('did-finish-load', () => { const at = noticeDropped.get(win); noticeDropped.delete(win); if (at >= lastLocalState) notifyLibraryChanged(); }); }   /* (a page that is still loading has no one listening: the whole library is not sent to it for nothing; if the change came after the page asked for the library itself, it is told once it has loaded) */
const openRequests = { pending: [], ready: new WeakSet() };
app.on('second-instance', (_event, argv, workingDirectory) => { handleSecondInstance(argv, workingDirectory).catch(error => console.warn('Could not open what Windows asked for:', error)); });
const supported = new Set(['.epub', '.kepub', '.mobi', '.azw3', '.azw', '.fb2', '.pdf', '.cbr', '.cbz', '.zip', '.rar', '.rar5', '.7z', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.avif', '.m4b', '.mp3', '.m4a', '.opus', '.ogg', '.flac']);
const readingLayouts = new Set(['single', 'single-height', 'single-width', 'single-fit', 'manga-single-fit', 'manga-single-height', 'manga-single-width', 'manga-single', 'reading-mode', 'manga-reading-mode', 'spread', 'spread-offset', 'manga', 'manga-offset', 'puzzle']);   // (puzzle: "Puzzle Book", 1.8.89)
const defaultLayoutChoices = new Set([...readingLayouts].filter(layout => layout !== 'puzzle' && layout !== 'manga-single'));   // ("manga-single", the old "1 Page - Manga", is only still read from old files: the reader turns it into manga-single-height; the orientations a library, or a folder of it, can have as its default: not Puzzle Book, which a book is shown in only when it was found to be a puzzle book)
const defaultLayout = require('./default-layout.cjs');   // (the default reading orientation: "1 Page - Fit Both")
let addedFiles = [];   // (1.9.49) books the person added one by one (Add books): the files stay where they are, the list is kept with the library's state and the scan reads them with the library folders
const looseBooks = new Map(), LOOSE_BOOK_LIMIT = 30; // books opened from outside the library, by id (see openedBookFor)
let lastReading = null, hostResume = null; // lastReading: { id } of the book that is open in the reader (see setLastReading), for a book of a host library { id, host } with the address of that host. hostResume: the wait for the host (see beginHostResume)
const pagesLoaded = new WeakSet(); // windows whose first page has loaded
let statePath, libraryPath = '', libraryPaths = [], libraryNames = {}, libraryDefaultLayouts = {}, defaultReadingLayout = defaultLayout.DEFAULT_LAYOUT, defaultMangaLayout = defaultLayout.DEFAULT_MANGA_LAYOUT, deletedLibraryCaches = {}, folderNames = {}, folderCovers = {}, folderLocations = {}, splitCollections = [], userCollections = [], duplicates = [], filterCache = null, remoteFavorites = new Set(), minimizeToTray = false, useGpu = true, gpuInfo = null, autoColorize = true, libraryRevision = Date.now(), catalog = [], excludedBookIds = new Set(), server, serverPort = 0, origin, bindAddress = '', networkEnabled = false, networkLocalOnly = false, networkPin = '', networkLegacyPin = '', networkSession = '', metadataSettings = defaultMetadataSettings(), startOnLogin = false;
let voiceSettings = normalizeVoiceSettings(null);   // the voice reader's voice and speed (Settings > Application)
// Profiles (see the section "Profiles" below and profiles.cjs): the list, the one the person chose (homeProfile), the one whose fields the catalog holds right now (activeProfile: another one only while a computer connected to this one is being answered as its profile), what the other profiles keep, who made each marked up copy, and the profiles this computer deleted.
const profilesModel = require('./profiles.cjs'), bookMetadata = require('./book-metadata.cjs'), updater = require('./updater.cjs'), { AsyncLocalStorage } = require('node:async_hooks'), spanContext = new AsyncLocalStorage();
let profiles = profilesModel.sanitizeList(null), homeProfile = profilesModel.DEFAULT_ID, activeProfile = profilesModel.DEFAULT_ID, profileStore = {}, copyOwners = {}, removedProfiles = [], swapDepth = 0, persistLater = null;
let favoriteCollections = {};   // (favorite collections, 1.9.11: { profileId: [keys] }, see favorite-collections.cjs)
// Settings of the metadata matcher (Settings > Metadata): whether the catalogues' cover art may stand in for a first page that is
// not a cover, the keys of the catalogues that need one, and which Amazon site ratings come from.
function defaultMetadataSettings() { return { covers: true, allShops: true, amazonDomain: 'com', keys: { google: '', comicvine: '', hardcover: '' }, disabled: [] }; }
function sanitizeMetadataSettings(input) { const base = defaultMetadataSettings(), given = input && typeof input === 'object' ? input : {}; const keys = given.keys && typeof given.keys === 'object' ? given.keys : {}; return { covers: typeof given.covers === 'boolean' ? given.covers : base.covers, allShops: typeof given.allShops === 'boolean' ? given.allShops : base.allShops, amazonDomain: Object.keys(metadataProviders.AMAZON_DOMAINS).includes(given.amazonDomain) ? given.amazonDomain : 'com', keys: Object.fromEntries(Object.keys(base.keys).map(name => [name, typeof keys[name] === 'string' ? keys[name].trim().slice(0, 200) : ''])), disabled: Array.isArray(given.disabled) ? given.disabled.filter(id => typeof id === 'string').slice(0, 20) : [] }; }
const metadataProviders = require('./metadata/providers.cjs'), { createMetadataMatcher } = require('./metadata/index.cjs');
const { createSummaryService } = require('./summary/model.cjs');
const { createDictionary } = require('./dictionary/lookup.cjs');
const { createColorizer } = require('./colorizer.cjs');
const { createReadingPriority } = require('./reading-priority.cjs');
const { createCacheReport } = require('./cache-report.cjs');
const findingsModule = require('./findings.cjs'), { createFindings } = findingsModule;
const favoriteWorkModule = require('./favorite-work.cjs'), { createHostDownloads } = require('./host-downloads.cjs');
const { describeGpu } = require('./gpu.cjs');
const { createColourCopies } = require('./colour-copies.cjs'), { ZipFileWriter } = require('./convert/zip.cjs'), { PdfFileWriter } = require('./convert/pdf-write.cjs');
// Settings > Application > Start Leaf on Startup: Leaf is put among the programs Windows runs when the person signs in (the
// Run entry of their own account), or taken out again. Off by default. Only an installed Leaf on Windows is registered;
// in development, or elsewhere, the choice is kept but nothing is registered.
/* (1.9.87) The startup entry carries this argument: a Leaf that Windows starts at sign-in goes on in the background, with its icon in the tray and no window, when the tray works. */
const START_HIDDEN_ARG = '--hidden';
function applyStartOnLogin() {
  if (portableData) return { applied: false, reason: 'the portable Leaf is not registered with Windows' };
  if (process.platform !== 'win32' || !app.isPackaged) return { applied: false, reason: 'only an installed Leaf on Windows can be started with Windows' };
  try { app.setLoginItemSettings({ openAtLogin: startOnLogin, path: process.execPath, args: [START_HIDDEN_ARG] }); const now = app.getLoginItemSettings({ path: process.execPath, args: [START_HIDDEN_ARG] }); return { applied: now.openAtLogin === startOnLogin, reason: now.openAtLogin === startOnLogin ? '' : 'Windows did not keep the entry' }; }
  catch (error) { return { applied: false, reason: error?.message || 'unknown error' }; }
}
const metadataLogPathFor = () => path.join(path.dirname(statePath), 'metadata-match.log');
const idFor = file => crypto.createHash('sha1').update(path.resolve(file).toLowerCase()).digest('hex').slice(0, 20);
const pageEdits = require('./page-edits.cjs'), pageEditBooks = pageEdits.createStore({ root: () => app.getPath('userData'), idFor });   // (books whose pages were taken out or moved, Edit > Delete Pages / Move Pages: in memory and in userData/page-edits until the question on closing is answered)
const coverPathFor = id => path.join(path.dirname(statePath), 'covers', id + '.jpg');
const folderCoverIdFor = folder => crypto.createHash('sha1').update(path.resolve(folder).toLowerCase()).digest('hex').slice(0, 20);
const folderCoverPathFor = id => path.join(path.dirname(statePath), 'folder-covers', id + '.jpg');
const coverLogPathFor = () => path.join(path.dirname(statePath), 'cover-scan.log');
const duplicatesListPathFor = () => path.join(path.dirname(statePath), 'duplicates.txt');
const readerLogPathFor = () => path.join(path.dirname(statePath), 'reader-log.txt');
const wakeLogPathFor = () => path.join(path.dirname(statePath), 'wake-log.txt');
// What the fullscreen controller (window-span.cjs) hears and does around a sleep or a wake: the signals it heard, what it put the window back to. The last 300 lines are kept in wake-log.txt in the data folder, so that a window that does not come back can be understood.
const wakeLogLines = []; let wakeLogLoaded = false, wakeLogTimer = null;
function wakeLog(kind, data = {}) {
  try {
    if (!wakeLogLoaded) { wakeLogLoaded = true; try { wakeLogLines.push(...fs.readFileSync(wakeLogPathFor(), 'utf8').split('\n').filter(Boolean).slice(-300)); } catch {} }
    const d = new Date(), pad = (n, width = 2) => String(n).padStart(width, '0');
    wakeLogLines.push(d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3) + '  ' + kind + '  ' + JSON.stringify(data));
    if (wakeLogLines.length > 300) wakeLogLines.splice(0, wakeLogLines.length - 300);
    if (!wakeLogTimer) { wakeLogTimer = setTimeout(() => { wakeLogTimer = null; try { fs.writeFileSync(wakeLogPathFor(), wakeLogLines.join('\n') + '\n', 'utf8'); } catch {} }, 500); if (wakeLogTimer.unref) wakeLogTimer.unref(); }
  } catch {}
}
require('./window-span.cjs').setLog(wakeLog);
// True while the fullscreen controller is changing a window's own fullscreen itself: the page hears where that ended (from its answer, or from the controller), not each step (a book was closed by an Esc between two steps).
const fullscreenChanging = win => { try { return require('./window-span.cjs').isChanging(win); } catch { return false; } };
const clean = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
// libraryRevision changes whenever the library itself changes (not for reading progress: persist(false), except when a book becomes read or unread: its check mark is shown on every computer); a computer connected to this one asks for it to know when to fetch the list again.
// The cover scan saves one cover after another (a library of 1,900 books gets 1,900 within two minutes) and writing the whole library file after each one (every book, indented) took about 13 ms of this program's one thread each time, a fifth of the scan: while covers come in the file is written once a second at most, and at once when the program is closed.
let persistTimer = null;
function persistSoon(delay = 1000) { libraryRevision++; if (quitting) { try { persist(false); } catch (error) { console.error('Could not save the library:', error.message); } return; } if (persistTimer) return; persistTimer = setTimeout(() => { persistTimer = null; try { persist(false); } catch (error) { console.error('Could not save the library:', error.message); } }, delay); }
// A change of the library that is not a change of what the other computers show (a page count worked out, a page turned, reading time added): the file is written a moment later, and once for all of them that come in meanwhile. With 14,000 books the file is 20 MB and writing it
// takes this program's one thread a tenth of a second, which came after every page count the window found while a long list was scrolled (a book at a time, two at once) and kept the server from answering the covers and pages asked of it. A pending write is made at once when the program is closed.
function saveSoon(delay = 3000) { if (quitting) { try { persist(false); } catch (error) { console.error('Could not save the library:', error.message); } return; } if (persistTimer) return; persistTimer = setTimeout(() => { persistTimer = null; try { persist(false); } catch (error) { console.error('Could not save the library:', error.message); } }, delay); }
function persist(bump = true) { if (swapDepth) { persistLater = persistLater || { bump: false }; if (bump) persistLater.bump = true; return; } if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; } if (bump) libraryRevision++; fs.writeFileSync(statePath, JSON.stringify({ profiles, activeProfile: homeProfile, profileStore, copyOwners, removedProfiles, libraryPath, libraryPaths, libraryNames, libraryDefaultLayouts, defaultReadingLayout, defaultMangaLayout, defaultLayoutRevision: defaultLayout.LAYOUT_REVISION, addedFiles, deletedLibraryCaches, folderNames, folderCovers, favoriteCollections, splitCollections, userCollections, duplicates, filterCache, hostConnection: hostConn.persisted(), remoteFavorites: [...remoteFavorites], books: catalog, excludedBookIds: [...excludedBookIds], networkEnabled, networkPin, networkLegacyPin, serverPort, voiceSettings, metadataSettings, startOnLogin, favoritesPerProfile: true, openedFiles: [...looseBooks.values()], lastReading, minimizeToTray, useGpu, autoColorize }), 'utf8'); }
function rootFolderName(root, paths = libraryPaths, names = libraryNames) {
  const alias = names[path.resolve(root)]; if (alias) return alias;
  const name = path.basename(root), duplicates = paths.filter(item => path.basename(item).toLowerCase() === name.toLowerCase());
  return duplicates.length > 1 ? path.basename(path.dirname(root)) + ' — ' + name : name;
}
function libraryFolderNameMap(paths = libraryPaths, names = libraryNames) { return Object.fromEntries(paths.map(root => [root, rootFolderName(root, paths, names)])); }
// The books a client is shown. A book whose marked up copy is in the library is left out: the copy stands in for it, so the library never shows both.
// Other computers get no file paths, only the fact that a book is a marked up copy.
function clientBooks(local) {
  const present = new Set(catalog.map(b => b.path)), shown = [];
  for (const b of catalog) {
    if (Array.isArray(b.markedUpCopies) && b.markedUpCopies.some(file => present.has(file))) continue;
    if (local) { shown.push(hostPlaced(b)); continue; }
    if (!(b.markedUpCopies || b.markedUpFrom || b.downloadedFrom || b.downloaded)) { shown.push(b); continue; }
    shown.push(remoteBookShape(b));
  }
  return shown;
}
// The marked up copies of a book, made one after another (a copy of the copy...): the book a copy was made from, up to the first; and the copy that stands in for a book, down to the last.
function markedUpRoot(book) { let item = book, hops = 0; while (item?.markedUpFrom && hops++ < 8) { const up = catalog.find(other => other.path === item.markedUpFrom); if (!up) break; item = up; } return item; }
function markedUpStandIn(book) { let item = book, hops = 0; for (;;) { const copies = (Array.isArray(item.markedUpCopies) ? item.markedUpCopies : []).map(file => catalog.find(other => other.path === file)).filter(copy => copy && fileMayExist(copy.path)); if (!copies.length || hops++ >= 8) return item; item = copies[copies.length - 1]; } }
// A book downloaded from the shared library this computer is connected to stays where it was: the list says in which folder the host keeps it (hostFolder: the folders and the library's tabs of this window list it there as well as in the folder of its file,
// and never the streamed book beside it) and that it is a book of the host (hostCopy: the host's tab lists it). A pen copy of such a copy is placed like the copy it stands in for.
function hostPlaced(book) {
  if (!book.downloadedFrom && !book.markedUpFrom) return book;
  const root = book.downloadedFrom ? book : markedUpRoot(book), folder = typeof root?.downloadedFrom?.folder === 'string' ? root.downloadedFrom.folder : '';
  if (!folder) return book;
  return { ...book, ...(folder !== book.folder ? { hostFolder: folder } : {}), ...(root.downloadedFrom && copyOfThisHost(root) ? { hostCopy: true } : {}) };
}
// A book as another computer sees it: no paths, only that it is a marked up copy, which book it stands for (the first of its line) and which copy stands in for it (the last).
/* (2.0.4) The other face of a book that was colored whole (see /api/book/:id/color-twin): { plain } for the colored copy, { colored } for a book that has one, null otherwise. */
function colorTwinOf(b) {
  if (!b || !b.path) return null;
  if (colourCopyName(b.path)) { const from = b.markedUpFrom ? catalog.find(other => other.path === b.markedUpFrom) : null; return from && fileMayExist(from.path) ? { plain: from } : null; }
  const copy = (Array.isArray(b.markedUpCopies) ? b.markedUpCopies : []).map(file => catalog.find(other => other.path === file)).find(item => item && colourCopyName(item.path) && fileMayExist(item.path));
  return copy ? { colored: copy } : null;
}
/* The page and the read mark of one face are the other face's too (both have the same pages), so that reading done in black and white is not lost when the colored copy, the one the library lists, is opened again. */
function shareColorTwinState(b) {
  const twin = colorTwinOf(b), other = twin && (twin.plain || twin.colored); if (!other || other === b || !b.progress) return null;
  other.progress = { ...b.progress, scene: 0, locator: null }; other.status = b.status; if (b.lastOpenedAt) other.lastOpenedAt = b.lastOpenedAt;
  return other;
}
function remoteBookShape(b) {
  const { markedUpCopies, markedUpFrom, downloadedFrom, downloaded, ...rest } = b, root = markedUpFrom ? markedUpRoot(b) : b, shown = markedUpStandIn(b);
  // (2.0.14) Manga or not is the book's: a copy (a coloured one is not black and white) says what its original says, unless the Manga button was pressed on the copy.
  const rootManga = root !== b && !b.mangaManual && (root.manga === 'yes' || root.manga === 'no') ? { manga: root.manga } : {};
  return { ...rest, ...rootManga, markedUp: !!(markedUpFrom || downloadedFrom), ...(root !== b ? { standsFor: root.id } : {}), ...(shown !== b ? { shownAs: shown.id } : {}) };
}
function libraryReply(local = true) {
  const name = libraryPaths.length === 1 ? rootFolderName(libraryPaths[0]) : libraryPaths.length ? 'Library' : '';
  return { appVersion: local ? app.getVersion() : '', metadataSettings: local ? metadataSettings : undefined, startOnLogin: local ? startOnLogin : false, useGpu: local ? useGpu : undefined, gpuAvailable: local ? Boolean(gpuInfo?.available) : undefined, autoColorize: local ? autoColorize : undefined, libraryPath: local ? libraryPath : '', libraryPaths: local ? libraryPaths : [], libraryNames: local ? libraryNames : undefined, libraryDefaultLayouts: local ? libraryDefaultLayouts : {}, defaultReadingLayout: local ? defaultReadingLayout : defaultLayout.DEFAULT_LAYOUT, defaultMangaLayout: local ? defaultMangaLayout : defaultLayout.DEFAULT_MANGA_LAYOUT, cacheTrashCount: local ? cacheTrashCount() : 0, libraryFolderNames: local ? libraryFolderNameMap() : {}, libraryRoots: Object.values(libraryFolderNameMap()), hostLibraryRoots: local ? hostConn.roots() : [], libraryName: name, libraryLabel: local ? libraryPaths.join(' · ') : (libraryPath ? 'Shared from your Leaf PC' : 'No library connected'), books: local ? clientBooks(true).concat(hostBooksShown()) : clientBooks(false), hostConnection: local ? hostConn.publicState() : undefined, hostCovers: local ? hostCovers.status() : undefined, profiles: local ? profilesModel.publicList(profiles) : undefined, activeProfile: local ? homeProfile : undefined, minimizeToTray: local ? minimizeToTray : false, folderCoverUrls: folderCoverUrlMap(), favoriteCollections: favoriteCollectionsModel.listFor(favoriteCollections, local ? homeProfile : activeProfile, { local, collectionIds: new Set(userCollections.map(item => item.id)) }), splitCollections, userCollections: local ? userCollections : [], duplicates, filterCache };
}
function displayFolderPath(root, folder) {
  const parts = [rootFolderName(root)], relative = path.relative(root, folder);
  if (relative && relative !== '.') { let physical = root; for (const segment of relative.split(path.sep).filter(Boolean)) { physical = path.join(physical, segment); parts.push(folderNames[physical] || segment); } }
  const display = parts.join('/'); folderLocations[display] = path.resolve(folder); return display;
}
function samePath(left, right) { return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase(); }
function isTextBookFile(name) { return /\.(epub|kepub|mobi|azw3?|fb2|m4b|mp3|m4a|opus|ogg|flac)$/i.test(String(name || '')); }   // (1.9.52: and the audiobooks: no panels, never Manga)   // (1.9.48: books in these formats are never Manga, so the Manga detection leaves them out)
function isMangaPath(root, folder) { return [path.basename(root), ...path.relative(root, folder).split(path.sep)].some(part => /^manga$/i.test(part)); }
function bookDefaultLayout(root, folder) { const own = libraryDefaultLayouts[path.resolve(root)]; return (defaultLayoutChoices.has(own) ? own : '') || (isMangaPath(root, folder) ? defaultMangaLayout : defaultReadingLayout); }
function cacheTrashCount() { const entries = Object.values(deletedLibraryCaches); return new Set(entries.flatMap(entry => [...(entry.bookIds || []).map(id => 'book:' + id), ...(entry.folderCoverIds || []).map(id => 'folder:' + id)])).size; }
function folderCoverUrlMap() {
  const result = {};
  for (const [display, physical] of Object.entries(folderLocations)) { const id = folderCovers[physical]; if (!id) continue; let modified = 0; try { modified = fs.statSync(folderCoverPathFor(id)).mtimeMs; } catch { continue; } result[display] = '/api/folder-cover/' + id + '?v=' + modified; }
  return result;
}
function validDisplayName(value) { return typeof value === 'string' && !!value.trim() && value.trim().length <= 80 && !/[\\/\u0000-\u001f\u007f]/.test(value.trim()) && value.trim() !== '.' && value.trim() !== '..'; }
// Who is reading at this computer, for the annotations they make: the name of the account (its display name is not known to the program).
function userName() { try { return String(os.userInfo().username || '').slice(0, 80); } catch { return ''; } }
function localRequest(req) { const address = (req.socket.remoteAddress || '').replace(/^::ffff:/, ''); return address === '::1' || address === '127.0.0.1' || address.startsWith('127.'); }
// A book by its id: one of the library, or (for this computer only) one that was opened from outside the library.
// A book of the library by its id. With 14,000 books, looking through the list for every cover, page count and page asked for was the longest thing the server did: the places are kept in a table (checked when used, and made again when the list has changed).
function catalogBook(id) {
  const index = catalogBook.index || (catalogBook.index = { source: null, length: -1, places: new Map() });
  if (index.source !== catalog || index.length !== catalog.length) { index.places = new Map(); for (let at = 0; at < catalog.length; at++) if (!index.places.has(catalog[at].id)) index.places.set(catalog[at].id, at); index.source = catalog; index.length = catalog.length; }
  const at = index.places.get(id), known = at === undefined ? undefined : catalog[at];
  if (known && known.id === id) return known;
  const found = catalog.find(x => x.id === id);
  if (found) index.length = -1;   // (the list changed under the table: it is made again at the next look)
  return found;
}
function bookById(id, req) { return catalogBook(id) || foreignCopyById(id, req) || (!req || localRequest(req) ? looseBooks.get(id) || pageEditBooks.get(id) : undefined); }
// ---- Profiles (profiles.cjs). The catalog holds the fields of ONE profile at a time (progress, layout, annotations, time read, and that profile's marked up copies, which are the books that are marked up copies); what the other profiles keep is in
// profileStore. Another computer that is connected to this one asks as one of its profiles (the header x-leaf-profile): it is answered by making that profile the one the catalog holds for as long as the request needs, and then making the
// person's own profile the one again. A request that is answered at once does it in one step (withProfile); one that waits for files (a marked up copy that arrives) holds the catalog for the whole request (enterProfileSpan), and everything
// else (other requests, scans, the keeping of downloaded copies) waits until it is done. persist() waits too, so the library file never has the other profile's fields in the place of the person's.
let profileSpan = null, scanRunning = false, scanChain = Promise.resolve();
const settled = promise => promise.then(() => {}, () => {});
const isCopyRecord = book => typeof book.markedUpFrom === 'string' && book.markedUpFrom !== '';
const profileName = id => profiles.find(item => item.id === id)?.name || profilesModel.DEFAULT_NAME;
function layoutFor(book) { const folder = path.dirname(String(book.path || '')), root = libraryPaths.find(item => isPathInside(item, folder)) || null; return root ? (book.manga === 'yes' && !isMangaPath(root, folder) ? defaultMangaLayout : bookDefaultLayout(root, folder)) : defaultReadingLayout; }   // (a book found to be Manga follows the Manga default here too, as at the scan)
// The profile the catalog holds leaves it: the books keep nothing of it but are given the next profile's fields, and the marked up copies it made go with it.
function activateProfile(id) {
  if (id === activeProfile) return;
  const store = { fields: {}, copies: [] }, kept = [];
  for (const book of catalog) {
    if (isCopyRecord(book)) { copyOwners[profilesModel.ownerKey(book.path)] = activeProfile; store.copies.push(book); continue; }
    const fields = profilesModel.takeFields(book); if (fields) store.fields[book.id] = fields;
    kept.push(book);
  }
  profileStore[activeProfile] = store;
  const next = profileStore[id] || { fields: {}, copies: [] }; delete profileStore[id];
  for (const book of kept) profilesModel.giveFields(book, next.fields[book.id], { layout: layoutFor(book) });
  catalog = kept.concat(next.copies); activeProfile = id;
}
function flushPersist() { if (swapDepth || !persistLater) return; const { bump } = persistLater; persistLater = null; try { persist(bump); } catch (error) { console.error('Could not save the library:', error.message); } }
// Runs `fn` (which must not wait for anything) with `id` as the profile the catalog holds.
function withProfile(id, fn) {
  if (!id || id === activeProfile) return fn();
  const home = activeProfile; swapDepth++; activateProfile(id);
  try { return fn(); } finally { activateProfile(home); swapDepth--; flushPersist(); }
}
// Waits until nothing else is using the catalog (another span, a scan, the keeping of downloaded copies), then makes `id` the profile it holds. The answer is the function that ends the span; with `keep` the profile stays (the person chose it).
async function enterProfileSpan(id, { keep = false } = {}) {
  for (;;) {
    if (profileSpan) { await profileSpan.done; continue; }
    if (scanRunning) { await settled(scanChain); continue; }
    if (copySyncRunning) { await settled(copySyncRunning); continue; }
    break;
  }
  const home = activeProfile; let leave; const span = { done: new Promise(resolve => { leave = resolve; }) }; profileSpan = span; swapDepth++;
  try { if (id) activateProfile(id); } catch (error) { swapDepth--; profileSpan = null; leave(); throw error; }
  let finished = false; const timer = setTimeout(() => finish(), 60000); timer.unref?.();
  function finish() { if (finished) return; finished = true; clearTimeout(timer); try { if (!keep && activeProfile !== home) activateProfile(home); } finally { swapDepth--; if (profileSpan === span) profileSpan = null; leave(); flushPersist(); } }
  finish.span = span; return finish;
}
// A scan (and anything else that rebuilds the catalog) waits for a span, unless it is the span's own work.
async function waitForSpan() { for (;;) { const mine = spanContext.getStore(); if (!profileSpan || profileSpan === mine) return; await profileSpan.done; } }
// Which profile a request is for: this computer's own window is always the person's profile; another computer says it in a header, and a profile this computer does not know yet is made from it (the name comes in the other header).
function requestProfile(req) {
  if (localRequest(req)) return homeProfile;
  const id = String(req.headers?.['x-leaf-profile'] || '').toLowerCase(); if (!profilesModel.validId(id)) return homeProfile;
  if (!profiles.some(item => item.id === id)) {
    let name = ''; try { name = decodeURIComponent(String(req.headers['x-leaf-profile-name'] || '')); } catch {}
    const made = profilesModel.add(profiles, { id, name }, { adopt: true }); if (made.error) return homeProfile; persist(false);
  }
  return id;
}
// A marked up copy that another profile made is not in the catalog; the one who asks for its file or cover is that profile.
function foreignCopyById(id, req) {
  if (!req || !req.headers || localRequest(req)) return undefined;
  const asked = String(req.headers['x-leaf-profile'] || '').toLowerCase();
  return asked && asked !== activeProfile ? profileStore[asked]?.copies.find(copy => copy.id === id) : undefined;
}
// Settles the page: the profile the person chose, then the list of profiles from the file, and what the other profiles kept.
function loadProfiles(saved) {
  profiles = profilesModel.sanitizeList(saved.profiles); const known = new Set(profiles.map(item => item.id));
  homeProfile = activeProfile = known.has(saved.activeProfile) ? saved.activeProfile : profilesModel.DEFAULT_ID;
  profileStore = profilesModel.sanitizeStore(saved.profileStore, known); delete profileStore[activeProfile];
  copyOwners = profilesModel.sanitizeOwners(saved.copyOwners); removedProfiles = (Array.isArray(saved.removedProfiles) ? saved.removedProfiles : []).filter(profilesModel.validId).slice(-200);
}
// Hearts were one list for the whole computer; each profile has its own since 1.8.79. The profiles that are not the active one start with the hearts the computer had (so nobody loses what they saw); they go their own ways from there.
function migrateFavoritesToProfiles() {
  for (const profile of profiles) {
    if (profile.id === activeProfile) continue;
    const entry = profileStore[profile.id] || (profileStore[profile.id] = { fields: {}, copies: [] });
    for (const book of catalog) if (book.favorite === true && !isCopyRecord(book)) { const fields = entry.fields[book.id] || (entry.fields[book.id] = {}); if (fields.favorite === undefined) fields.favorite = true; }
  }
}
// The person chose a profile: the catalog holds it, the host (if this computer is connected to one) is asked for its books as that profile, and the downloaded copies are kept in step with it.
async function switchProfile(id) {
  if (!profiles.some(item => item.id === id)) throw new Error('That profile is not there any more.');
  if (id === homeProfile) return;
  const finish = await enterProfileSpan(id, { keep: true });
  try { homeProfile = id; } finally { finish(); }
  persist(false);
  if (hostConn.publicState().status === 'connected') { try { await Promise.race([hostConn.refresh(), new Promise(resolve => { const timer = setTimeout(resolve, 8000); timer.unref?.(); })]); } catch {} scheduleCopySync(300); }
}
// Deletes a profile of this computer: its progress, layouts, annotations and marked up copies are no longer shown (the files of its marked up copies stay in the book folders). The host keeps what it has for the profile.
async function deleteProfile(id) {
  const profile = profiles.find(item => item.id === id); if (!profile) throw new Error('That profile is not there any more.');
  if (profiles.length <= 1) throw new Error('The last profile cannot be deleted.');
  if (id === homeProfile) await switchProfile((profiles.find(item => item.id === profilesModel.DEFAULT_ID && item.id !== id) || profiles.find(item => item.id !== id)).id);
  await waitForSpan(); profilesModel.remove(profiles, id); delete profileStore[id]; delete favoriteCollections[id]; removedProfiles = [...new Set([...removedProfiles, id])].slice(-200); persist(false);
}
// When this computer is connected to a host: the host gets the profiles it does not have, this computer gets the ones it does not have (unless it deleted them), and a profile that was renamed on one is renamed on the other.
async function syncProfilesWithHost() {
  const reply = await hostConn.profileCall('GET', '/api/profiles'); if (reply.status !== 200 || !Array.isArray(reply.json?.profiles)) return;   // (a host from before profiles has none to match)
  const plan = profilesModel.reconcile(profiles, reply.json.profiles, removedProfiles); let changed = false;
  for (const other of plan.createLocal) if (profilesModel.add(profiles, other, { adopt: true }).profile) changed = true;
  for (const other of plan.renameLocal) if (profilesModel.rename(profiles, other.id, other.name, other.renamedAt, { force: false }).changed) changed = true;
  for (const own of plan.createRemote) await hostConn.profileCall('POST', '/api/profiles', own);
  for (const own of plan.renameRemote) await hostConn.profileCall('PUT', '/api/profiles/' + own.id, { name: own.name, renamedAt: own.renamedAt });
  if (changed) { persist(false); notifyLibraryChanged(); }
}
// ---- Book details and cover choices (book-metadata.cjs): one thing for a book wherever it is. A book is several records: the book of the library, its marked up copies (a set for each profile, also the ones that wait in
// profileStore), and, for a book downloaded from a shared library, the host's book. A record that was changed (details typed, a cover chosen, details found by a search) gives its details to the others at once on this computer
// (shareMetadata), and the downloaded book and the host's book are kept alike while they are connected (pullMetadata, pushMetadata: the side that changed last wins; see syncDownloadedCopies).
const parkedCopies = () => Object.values(profileStore).flatMap(entry => entry.copies);
// The book a record is a copy of, up to the first, and every record of that book: itself, and the marked up copies made from it (of every profile).
function metadataFamily(book) {
  const copies = catalog.filter(isCopyRecord).concat(parkedCopies());
  if (!copies.length) return { root: book, members: [book] };
  const byPath = new Map(catalog.concat(parkedCopies()).map(item => [item.path, item]));
  const rootOf = item => { let at = item, hops = 0; while (at && at.markedUpFrom && hops++ < 8) { const up = byPath.get(at.markedUpFrom); if (!up) break; at = up; } return at; };
  const root = rootOf(book) || book;
  return { root, members: [...new Set([root, book, ...copies.filter(copy => rootOf(copy) === root)])].filter(member => member.id) };
}
// A cover picture put in a record's place: copied from picture when a cover was chosen, taken away (the cover scan makes the first page's again) when the choice was taken back.
async function giveCover(member, chosen, picture, hadChoice) {
  if (chosen && picture) { try { await fsp.copyFile(picture, coverPathFor(member.id)); member.coverGenerated = true; } catch {} }
  else if (!chosen && hadChoice) { try { await fsp.unlink(coverPathFor(member.id)); } catch {} member.coverGenerated = false; }
}
// The details of source (just changed) go to the other records of the book now; their cover pictures follow. coverFrom is the file of the cover picture when it is not the source's own.
function shareMetadata(source, { coverFrom = null } = {}) {
  const { members } = metadataFamily(source), others = members.filter(member => member !== source); if (!others.length) return Promise.resolve(false);
  const pack = bookMetadata.packOf(source), chosen = bookMetadata.hasCoverChoice(source), picture = coverFrom || (chosen ? coverPathFor(source.id) : null), work = [];
  for (const member of others) { const hadChoice = bookMetadata.hasCoverChoice(member); bookMetadata.applyPack(member, pack, source.metadataAt); work.push(giveCover(member, chosen, picture, hadChoice)); }
  return Promise.all(work).then(() => true);
}
// A record's details were changed here (by hand, by a search, by the cover that was chosen): when they are not what they were, they are given to the book's other records.
function metadataChanged(book) {
  if (!bookMetadata.touch(book)) return;
  shareMetadata(book).then(shared => { if (shared) persistSoon(); }).catch(error => console.warn('The details of ' + (book.filename || 'a book') + ' could not be given to its copies:', error?.message || error));
}
// What the search for metadata writes to a record is noticed when it saves (the search finds a record by its id to write to it).
const metadataDirty = new Set();
function flushMetadataDirty() { const list = [...metadataDirty]; metadataDirty.clear(); for (const book of list) metadataChanged(book); }
// A record from before this was kept: what it holds is what it held (nothing changed), and a cover chosen earlier counts from the time it was chosen, so it can be given to the downloaded copies once.
function baselineMetadata() {
  for (const book of catalog.concat(parkedCopies())) { bookMetadata.baseline(book); if (!(Number(book.metadataAt) > 0) && !book.downloadedFrom && bookMetadata.hasCoverChoice(book) && Number(book.coverStamp) > 0) book.metadataAt = Number(book.coverStamp); }
}
// The host's book changed last (or this book has not been looked at against the host's yet): its details, and its cover picture when a cover was chosen, are put on the downloaded book and on every copy of it. Returns whether they were.
// The picture is fetched first (it is the part that can fail). If the book was changed here while it came, nothing is put (the next look compares again). If it did not come, the details are put and the picture is asked for again at the
// next look (metaCoverPending), so a cover that was chosen is not left for good with the wrong picture.
async function pullMetadata(original, hostBook, { pictureOnly = false } = {}) {
  const pack = bookMetadata.sanitizePack(hostBook), chosen = bookMetadata.hasCoverChoice(pack), time = Number(hostBook.metadataAt) || 0, before = Number(original.metadataAt) || 0;
  let picture = null;
  if (chosen) {
    const temp = path.join(path.dirname(coverPathFor(original.id)), original.id + '.' + crypto.randomBytes(4).toString('hex') + '.sync');
    try {
      await fsp.mkdir(path.dirname(temp), { recursive: true }); await hostConn.downloadTo('/api/book/' + hostBook.hostId + '/cover', temp);
      if (bookMetadata.imageKind(await fsp.readFile(temp))) picture = temp; else await fsp.rm(temp, { force: true });
    } catch { await fsp.rm(temp, { force: true }).catch(() => {}); }
  }
  try {
    if ((Number(original.metadataAt) || 0) !== before) return false;   // (it was changed here while the picture came)
    const { members } = metadataFamily(original);
    if (pictureOnly) { if (!picture) return false; await Promise.all(members.map(member => giveCover(member, true, picture, false))); original.metaCoverPending = false; return true; }
    const hadChoice = members.map(member => bookMetadata.hasCoverChoice(member));
    members.forEach(member => bookMetadata.applyPack(member, pack, time));
    await Promise.all(members.map((member, index) => giveCover(member, chosen, picture, hadChoice[index])));
    original.metaLinked = true; original.metaCoverPending = chosen && !picture;
    return true;
  } finally { if (picture) await fsp.rm(picture, { force: true }).catch(() => {}); }
}
// This computer's book changed last: its details (and the cover picture, when a cover was chosen and the picture here is the chosen one) go to the host in one request, which takes both or neither. The host says what time it keeps the change
// under (a time far ahead is held to ten minutes from the host's own clock): this computer takes that time, so the two agree. A host from before this refuses; it is not asked again until the details change.
const metadataPushRefused = new Map();
async function pushMetadata(original, hostId) {
  const time = Number(original.metadataAt) || 0;
  if (metadataPushRefused.get(original.id) === time) return false;
  const pack = bookMetadata.packOf(original), body = { at: time, fields: pack };
  if (bookMetadata.hasCoverChoice(original)) {
    let image = null; if (!original.metaCoverPending) { try { image = await fsp.readFile(coverPathFor(original.id)); } catch {} }
    const kind = image && bookMetadata.imageKind(image);
    if (kind && image.length <= 5 * 1024 * 1024) body.cover = { data: 'data:image/' + kind + ';base64,' + image.toString('base64') };
    else { delete pack.customCover; delete pack.metadataCover; delete pack.coverStamp; }   // (the picture that was chosen is not here: the host keeps its own cover)
  }
  const reply = await hostConn.bookCall('POST', '/api/book/' + hostId + '/metadata', body);
  if (reply.status !== 200 || reply.json?.applied !== true) { if (reply.status === 403 || reply.status === 404 || reply.status === 200) metadataPushRefused.set(original.id, time); return false; }
  const kept = Number(reply.json.metadataAt) || time;
  for (const member of metadataFamily(original).members) member.metadataAt = kept;
  original.metaLinked = true; return true;
}
// ---- "Delete all Metadata" (Settings > Metadata): every book of this computer goes back to what its file says. What a search found or a person typed (the title, author, ISBN and genres that were changed, the summary, publisher, release date,
// tagline, series, ratings, the covers chosen in the editor or taken from the catalogues) is taken away on every record of every book, the marked up copies of the other profiles too. It is a change of the details like any other: the books
// downloaded from a shared library give the empty details to the host, and the host's books to the computers that downloaded them (book-metadata.cjs: an empty value in a pack replaces, a field that is missing does not). Reading progress,
// annotations, favourites and collections are not details and stay.
function deleteAllMetadata() {
  const run = scanChain.then(async () => { await waitForSpan(); scanRunning = true; try { return await deleteAllMetadataNow(); } finally { scanRunning = false; } });
  scanChain = settled(run); return run;
}
async function deleteAllMetadataNow() {
  const records = [...new Set(catalog.concat(parkedCopies(), [...looseBooks.values()]))].filter(book => book && typeof book.id === 'string' && typeof book.path === 'string' && !book.remote), now = Date.now(), parsedFiles = new Map();
  const fromFile = file => { if (!parsedFiles.has(file)) { let parsed = {}; try { parsed = ['.epub', '.kepub'].includes(path.extname(file).toLowerCase()) ? { ...filenameMeta(file), ...readEpub(file) } : filenameMeta(file); } catch {} parsedFiles.set(file, parsed || {}); } return parsedFiles.get(file); };
  let done = 0;
  const finishOne = async (book, hadCover) => {
    if (hadCover) { try { await fsp.unlink(coverPathFor(book.id)); } catch {} book.coverGenerated = false; book.coverStamp = now; }
    bookMetadata.touch(book, now);
    if (++done % 40 === 0) await new Promise(resolve => setImmediate(resolve));
  };
  for (const book of records.filter(item => !item.markedUpFrom)) await finishOne(book, bookMetadata.wipe(book, fromFile(book.path)));
  for (const copy of records.filter(item => item.markedUpFrom)) { const root = metadataFamily(copy).root; await finishOne(copy, root === copy ? bookMetadata.wipe(copy, fromFile(copy.path)) : bookMetadata.wipe(copy, null, root)); }
  for (const book of records) if (book.audio) { book.audio.sig = ''; if (Array.isArray(book.audio.tracks)) book.audio.tracks = book.audio.tracks.map(track => ({ ...track, m: 0 })); }   // (the scan reads the tags of an audiobook again: they are its details)
  persist(); await scanLibraryNow(); notifyLibraryChanged();
  return { books: records.length };
}
// ---- "Search for an update" (Settings > Application; updater.cjs). The newest release is looked up at the repository built into updater.cjs (github.com/jeremybris/leaf); when it is newer than this version the window asks, and a yes downloads the
// installer, checks it, starts it quietly and ends Leaf so that the installer can replace the installed one (it opens Leaf again when it is done).
const updateState = { phase: 'idle', latest: '', received: 0, total: 0, message: '' };
let updateOffer = null, updateAbort = null;
// Just before Leaf hands over to the helper it writes this note (the version it is, the version it should become); the Leaf that opens afterwards reads it, says how the update went (updater.updateOutcome) and removes it when the person has seen that.
const updateNotePath = () => path.join(app.getPath('userData'), 'update-note.json');
function readUpdateOutcome() { try { return updater.updateOutcome(JSON.parse(fs.readFileSync(updateNotePath(), 'utf8')), app.getVersion()); } catch { return null; } }
function startUpdateDownload(offer) {
  const controller = new AbortController(); updateAbort = controller;
  Object.assign(updateState, { phase: 'downloading', latest: offer.latest, received: 0, total: offer.installer.size || 0, message: '' });
  const folder = path.join(os.tmpdir(), 'leaf-update'), file = path.join(folder, 'Leaf-Book-Library-Setup-' + offer.latest + '.exe');
  (async () => {
    try {
      await fsp.rm(folder, { recursive: true, force: true }).catch(() => {});
      await updater.downloadInstaller({ installer: offer.installer, repository: offer.repository, file, signal: controller.signal, onProgress: (received, total) => { updateState.received = received; if (total) updateState.total = total; } });
    } catch (error) {
      const stopped = error?.name === 'AbortError'; updateState.phase = stopped ? 'idle' : 'failed'; updateState.message = stopped ? 'The download was cancelled.' : (error?.message || 'The update could not be downloaded.');
      return;
    } finally { if (updateAbort === controller) updateAbort = null; }
    updateState.phase = 'installing'; updateState.message = '';
    const doneFile = path.join(folder, 'finished');
    try {
      persist(false); await fsp.rm(doneFile, { force: true });
      await fsp.writeFile(updateNotePath(), JSON.stringify({ from: app.getVersion(), to: offer.latest, at: new Date().toISOString() }));
      await updater.launchInstaller({ installer: file, exe: process.execPath, pid: process.pid, version: offer.latest, doneFile }, require('node:child_process').spawn);
    }
    catch (error) { fsp.rm(updateNotePath(), { force: true }).catch(() => {}); updateState.phase = 'failed'; updateState.message = 'The installer could not be started (' + (error?.message || 'unknown error') + '). It is saved as ' + file + '; open it yourself to update.'; return; }
    setTimeout(() => app.quit(), 1500);
  })();
}
// ---- RAR comics are read from disk, a page at a time, by a worker thread (src/main/rar): a book is not brought into the page whole (it would hold as much memory as the file is big, and the RAR engine in the page cannot address 2 GiB or more).
const rarReader = require('./rar/rar-reader.cjs'), rarTmpRoot = path.join(os.tmpdir(), 'leaf-rar'), rarTmp = path.join(rarTmpRoot, String(process.pid));
const rarClient = require('./rar/rar-client.cjs').createRarClient({
  spawn: () => {
    const { Worker } = require('node:worker_threads');
    let file = path.join(__dirname, 'rar', 'rar-worker.cjs');
    const unpacked = file.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
    if (unpacked !== file && fs.existsSync(unpacked)) file = unpacked;
    return new Worker(file, { workerData: { tmpRoot: rarTmp } });
  },
  makeReader: () => rarReader.createRarReader({ unrar: require('node-unrar-js'), tmpRoot: rarTmp }),
  log: (...args) => console.warn(...args),
});
rarReader.sweepDeadInstances(rarTmpRoot);
rarReader.sweepStale(rarTmp);
// ---- ZIP comics are read from disk the same way (src/main/zip): a page at a time, nothing unpacked to disk, no worker needed (the file is read and inflated asynchronously).
const zipReader = require('./zip/zip-reader.cjs'), zipClient = require('./zip/zip-service.cjs').createZipService({ reader: zipReader.createZipReader() });
// ---- The Convert tab of Settings (src/main/convert): the files chosen there are read from disk, converted in a worker thread and written as new files; the pictures of a PDF and the pieces of a MOBI come from the window, which has the engines for them.
const convertFormats = require('./convert/formats.cjs');
const convertWorkerFile = (() => { const file = path.join(__dirname, 'convert', 'worker.cjs'), unpacked = file.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked'); return unpacked !== file && fs.existsSync(unpacked) ? unpacked : file; })();
const convertService = require('./convert/service.cjs').createConvertService({ zipReader: zipReader.createZipReader(), runner: require('./convert/runner.cjs').createWorkerRunner({ workerPath: convertWorkerFile }), log: (...args) => console.warn(...args) });
convertService.sweepStale().catch(() => {});
// ---- The PDF Tools tab of Settings (src/main/pdftools): the PDF chosen there is read from disk, changed in memory and written as a NEW file beside it ("Book (cropped).pdf"); the original is never changed.
const { clipboard: electronClipboard, session: electronSession } = require('electron');
const pdfToolsService = require('./lazy.cjs').lazy(() => require('./pdftools/service.cjs').createPdfToolsService({ log: (...args) => console.warn(...args), render: (page, print) => renderPageToPdf(page, print), defaultFolder: () => (Array.isArray(libraryPaths) && libraryPaths[0]) || libraryPath || '' }));   /* (2.0: made at the first use of a PDF tool; its library took a fifth of a second of every start) */
// A reading position reported for a book (by the progress route, and by the reader as its window closes).
// Another computer wrote reading progress here: this computer's own window is shown it a moment later (one message for a burst of page turns).
let remoteWroteTimer = null;
function remoteWrote(req) { if (localRequest(req)) return; clearTimeout(remoteWroteTimer); remoteWroteTimer = setTimeout(() => { try { notifyLibraryChanged(); } catch {} }, 700); }
function applyProgress(b, body) { b.progress = readState.mergeProgress(b.progress, body, Date.now()); b.status = readState.readStatus(b.progress); try { shareColorTwinState(b); } catch {} }   /* (2.0.4: the other face of a book that was colored whole is at the same page) */
// The time a book is marked as opened: now; or, when the computer that has a downloaded copy of it tells when the copy was opened (it may have been read while this computer was away), that time: never earlier than the book has, never more than ten minutes ahead.
function openedAt(body, book) { const now = Date.now(), told = Number(body && body.at); return Number.isFinite(told) && told > 0 ? Math.max(Number(book.lastOpenedAt) || 0, Math.min(told, now + 10 * 60 * 1000)) : now; }
function physicalFolderFor(display) { return folderLocations[String(display || '')] || null; }
function rootForFolder(folder) { return libraryPaths.find(root => isPathInside(root, folder)) || null; }
function isPathInside(parent, child) { const relative = path.relative(parent, child); return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep)); }
function networkUrls() {
  const addresses = Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && (!networkLocalOnly || sharing.isPrivateAddress(a.address))).map(a => 'http://' + a.address + ':' + server.address().port);
  return [...new Set(addresses)];
}
function safeEqual(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function normalizePairingPin(value) { return String(value || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
// Who may use the server. This computer always may (see loopbackHostGuard). Another computer needs sharing to be on and, with "Local network only", a private
// home-network address (checked first, before any request body is read); it then reads the library after the PIN and writes only its own progress. The API path is
// matched without regard to case and with any number of leading slashes, so "/API/..." cannot slip past as if it were a file.
function accessGate(req, res, next) {
  const local = localRequest(req);
  if (local) return next();
  if (!networkEnabled) return res.sendStatus(403);
  if (networkLocalOnly && !sharing.isPrivateAddress(req.socket.remoteAddress)) return res.status(403).send('This library is shared with the home network only.');
  // Other computers read the library and keep their own progress; changing the library itself stays on this computer. The only other things they may ask are for this computer to scan its folders for new books (the "Scan library" of a computer that is connected to this one) and to make or rename a profile (the profiles of the two computers are kept alike).
  if (!/^\/+api(?:\/|$)/i.test(req.path)) return next();
  if (req.path === '/api/remote/login') return next();
  const method = req.method.toUpperCase(), allowedWrite = /^\/api\/book\/[a-f0-9]+\/(?:open|progress|layout|text|page-count|annotations|read-time|annotated|metadata|favorite|colorize|colorize-page|colorize-book)$/.test(req.path) || (method === 'POST' && (req.path === '/api/scan' || req.path === '/api/profiles' || req.path === '/api/summary' || req.path === '/api/lexicon/sync')) || (method === 'PUT' && /^\/api\/profiles\/[a-z0-9-]+$/.test(req.path)) || (method === 'DELETE' && /^\/api\/summary\/j[0-9a-f]+$/.test(req.path)) || (method === 'DELETE' && /^\/api\/caches\/(?:downloaded|colorized|puzzles|panels-indexes)$/.test(req.path));   // (a summary: asked of this computer by a connected one, and stopped by it; 1.8.88)
  if (!(method === 'GET' || method === 'HEAD' || allowedWrite)) return res.status(403).json({ error: 'This can only be changed on the computer that shares the library.' });
  const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('leaf_session='));
  if (!cookie || !safeEqual(decodeURIComponent(cookie.slice('leaf_session='.length)), networkSession)) return res.status(401).json({ error: 'Enter your library PIN to connect.' });
  next();
}
// A request from this computer is trusted as its owner, so it must also say it is for this computer: a web page whose name was pointed at 127.0.0.1 (DNS
// rebinding) or a proxy or tunnel on this computer would otherwise be able to change the sharing settings.
function loopbackHostGuard(req, res, next) {
  if (!localRequest(req)) return next();
  const host = String(req.headers.host || '').toLowerCase();
  if (host && !['127.0.0.1:' + serverPort, 'localhost:' + serverPort, '[::1]:' + serverPort].includes(host)) return res.status(403).send('This address is only for the Leaf app on this computer.');
  next();
}
// Who uses the library from another computer (the automatic connection method, see wantLocalOnly): a request for the API that carries the session of a connected computer, from its address. It runs BEFORE the gate, so that a
// computer from outside the home network that holds a session counts (and keeps the library open to the internet) even when its request would be refused because the library is on the home network only at that moment.
function noteClient(req, _res, next) {
  try {
    if (!localRequest(req) && /^\/+api(?:\/|$)/i.test(req.path)) {
      const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('leaf_session='));
      if (cookie && safeEqual(decodeURIComponent(cookie.slice('leaf_session='.length)), networkSession)) noteClientAddress(req.socket.remoteAddress, Date.now(), req.headers.host);
    }
  } catch {}
  next();
}
function rebindNetworkServer() {
  const desired = networkEnabled ? '0.0.0.0' : '127.0.0.1';
  if (!server || desired === bindAddress) return;
  const port = server.address().port;
  server.close(() => server.listen(port, desired, () => { bindAddress = desired; }));
}
// --- Reaching the shared library from other computers (see sharing.cjs) ---------------------------------
const instanceId = crypto.randomBytes(8).toString('hex');
const sharingState = { firewall: 'unknown', internet: { status: 'off', publicUrl: null, publicAddress: null, message: '' } };
let beacon = null, listener = null, mappingTimer = null, internetAttempt = 0;
const discovered = new Map();
const libraryDisplayName = () => (libraryPaths.length === 1 ? rootFolderName(libraryPaths[0]) : libraryPaths.length ? 'Library' : 'Leaf') + ' on ' + os.hostname();
function startDiscoveryListener() {
  if (listener) return;
  listener = sharing.startListener((info, address) => { if (info.id === instanceId) return; discovered.set(address + ':' + info.port, { url: 'http://' + address + ':' + info.port, name: String(info.name || 'Leaf Library').slice(0, 80), books: Number(info.books) || 0, address, port: Number(info.port), seenAt: Date.now() }); }, () => networkLocalOnly);
}
function discoveredLibraries() { const now = Date.now(); for (const [key, entry] of discovered) if (now - entry.seenAt > 20000) discovered.delete(key); return [...discovered.values()].sort((a, b) => a.name.localeCompare(b.name)); }
async function refreshFirewallStatus() { sharingState.firewall = await sharing.firewallStatus(serverPort); return sharingState.firewall; }
// Takes back the port forward this app made on the router (status 'mapped', the same test stopSharing and quitting use, so a forward made by another
// program or another computer is never touched). Used when "Local network only" is switched on. A request still in flight is dealt with when the router answers (see below).
function dropInternetAccess() {
  const wasMapped = sharingState.internet.status === 'mapped';
  internetAttempt++; clearTimeout(mappingTimer); mappingTimer = null;
  if (wasMapped) sharing.unmapPort(serverPort).catch(() => {});
}
// Forwards the port on the router; the result (or the reason it could not be done) is what the settings dialog shows.
async function establishInternetAccess() {
  // "Local network only": the router is never asked to forward a port (no UPnP search, no forwarding request) and no public address is looked up.
  if (networkLocalOnly) {
    internetAttempt++; clearTimeout(mappingTimer); mappingTimer = null;
    sharingState.internet = { status: 'local-only', publicUrl: null, publicAddress: null, message: 'This library is staying on your home network, so it is not opened to the internet.' };
    return;
  }
  const attempt = ++internetAttempt; sharingState.internet = { status: 'checking', publicUrl: null, publicAddress: null, message: 'Asking your router to forward port ' + serverPort + '…' };
  // The router can answer after things changed ("Local network only" was switched on, or sharing switched off, while it was being asked). A forward that landed then is
  // taken back, and the delete is sent only now, after the add, so it cannot arrive first and leave the forward standing.
  const withdrawn = () => networkLocalOnly || !networkEnabled;
  try {
    const result = await sharing.mapPort(serverPort);
    if (withdrawn()) { sharing.unmapPort(serverPort).catch(() => {}); return; }
    if (attempt !== internetAttempt) return;
    sharingState.internet = { status: 'mapped', publicUrl: result.publicUrl, publicAddress: result.publicAddress, message: 'Your router forwards port ' + serverPort + ' to this computer (' + result.internal + ').' };
    console.info('[sharing] port ' + serverPort + ' forwarded through ' + result.gateway + '; public address ' + result.publicUrl);
    clearTimeout(mappingTimer); mappingTimer = setTimeout(() => { if (networkEnabled) establishInternetAccess(); }, 30 * 60 * 1000); // renew the lease
  } catch (error) {
    if (withdrawn()) { sharing.unmapPort(serverPort).catch(() => {}); return; }
    if (attempt !== internetAttempt) return;
    const address = await sharing.publicAddress();
    if (attempt !== internetAttempt || withdrawn()) return;
    const internal = sharing.lanAddresses()[0]?.address || 'this computer';
    sharingState.internet = { status: 'manual', publicUrl: address ? 'http://' + address + ':' + serverPort : null, publicAddress: address, message: (error.message || 'Automatic port forwarding is not available.') + ' To reach this library from the internet, forward TCP port ' + serverPort + ' on your router to ' + internal + (address ? ', then use http://' + address + ':' + serverPort : '') + '.' };
    console.info('[sharing] automatic port forwarding unavailable: ' + error.message);
  }
}
function startSharing({ askFirewall = false } = {}) {
  startDiscoveryListener();
  if (!beacon) beacon = sharing.startBeacon(() => ({ name: libraryDisplayName(), port: serverPort, id: instanceId, books: catalog.length }), () => networkLocalOnly);
  refreshFirewallStatus().then(status => { if (status === 'blocked' && askFirewall) return sharing.allowThroughFirewall(serverPort).then(() => refreshFirewallStatus()).catch(error => { sharingState.firewallMessage = error.message; }); });
  establishInternetAccess();
}
function stopSharing() {
  internetAttempt++; clearTimeout(mappingTimer); mappingTimer = null;
  if (beacon) { beacon.stop(); beacon = null; }
  const wasMapped = sharingState.internet.status === 'mapped';
  sharingState.internet = { status: 'off', publicUrl: null, publicAddress: null, message: '' };
  if (wasMapped) sharing.unmapPort(serverPort).catch(() => {});
}
// ---- The connection method is chosen by Leaf (1.9.23). "Local network only" (no automatic port forwarding, no public-address lookup, only computers on the home network answered or connected to) is not a box to tick any more:
// it is on by itself while this computer and the other one are on the same network, and off when they are not. Host: a computer on the home network (a private address) has used this library within the last three minutes.
// Client: the library this computer is connected to is on the home network. A computer from outside the home network that uses the library keeps it open to the internet (nothing is closed on it).
// Started with LEAF_LOCAL_ONLY=1 it is always on (the old box, for anyone who wants no router request ever); there is no setting for it any more, and nothing about it is saved.
let forceLocalOnly = process.env.LEAF_LOCAL_ONLY === '1';
networkLocalOnly = forceLocalOnly;
const AUTO_ACTIVE_MS = 3 * 60 * 1000;
const autoNet = { lanClientAt: 0, wanClientAt: 0, hostHomeAt: 0, hostNetwork: '' };
function wantLocalOnly(now = Date.now()) {
  if (forceLocalOnly) return true;
  const lan = now - autoNet.lanClientAt < AUTO_ACTIVE_MS, wan = now - autoNet.wanClientAt < AUTO_ACTIVE_MS, host = now - autoNet.hostHomeAt < AUTO_ACTIVE_MS;
  return (lan || host) && !wan;
}
// Why it is on, for the Sharing tab of Settings: 'forced', 'clients' (a computer on the home network uses this library) or 'host' (this computer uses a library on the home network).
function localReason() { if (!networkLocalOnly) return ''; if (forceLocalOnly) return 'forced'; return Date.now() - autoNet.lanClientAt < AUTO_ACTIVE_MS ? 'clients' : 'host'; }
// Brings the sharing in line with what is seen: going to "local" takes this app's port forward off the router and says so; going back asks the router again (when sharing is on).
function applyAutoNetwork(now = Date.now()) {
  const wanted = wantLocalOnly(now); if (wanted === networkLocalOnly) return;
  networkLocalOnly = wanted;
  if (!networkEnabled) return;
  if (wanted) dropInternetAccess();
  establishInternetAccess();
}
// A request counts as coming from outside the home network when its source is a public address, or when it asked for this computer by a public address: a computer at home that uses the address shown under "Over the internet"
// arrives from the router with a private source, and is using the port forward all the same. (Only an address written as numbers can be told: a name says nothing.)
function askedByPublicAddress(host) { const name = String(host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, ''); return (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(name) || name.includes(':')) && !sharing.isPrivateAddress(name); }
function noteClientAddress(address, now = Date.now(), host = '') { if (sharing.isPrivateAddress(address) && !askedByPublicAddress(host)) autoNet.lanClientAt = now; else autoNet.wanClientAt = now; applyAutoNetwork(now); }
function sharingStatus() { return { enabled: networkEnabled, localOnly: networkLocalOnly, port: serverPort, pin: networkPin, name: libraryDisplayName(), lanUrls: networkEnabled && server ? networkUrls() : [], firewall: sharingState.firewall, firewallMessage: sharingState.firewallMessage || '', internet: sharingState.internet, discovered: discoveredLibraries(), host: { ...hostConn.publicState(), network: autoNet.hostNetwork }, localReason: localReason() }; }
// The one host connection of this computer. Its PIN is kept sealed with the system's key store when there is one (see sealPin).
const sealPin = value => { try { if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(value).toString('base64'); } catch {} return 'plain:' + value; };
const unsealPin = value => { try { const text = String(value); if (text.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(text.slice(4), 'base64')); if (text.startsWith('plain:')) return text.slice(6); } catch {} return null; };
let hostNotifyTimer = null;
function ownAddress(url) {
  try {
    const parsed = new URL(url), host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (Number(parsed.port) !== serverPort) return false;
    return /^(localhost|127\.|::1$)/.test(host) || host === os.hostname().toLowerCase() || Object.values(os.networkInterfaces()).flat().some(entry => entry && entry.address.toLowerCase() === host);
  } catch { return false; }
}
const hostSnapshot = require('./host-snapshot.cjs').create({ file: path.join(app.getPath('userData'), 'host-list.json.gz') });
const hostConnectionModule = require('./host-connection.cjs'), hostConn = hostConnectionModule.create({
  onChange: () => { try { const hostStatus = hostConn.publicState().status; if (hostStatus === 'connected') hostCovers.kick(); else if (hostStatus === 'none') hostCovers.forget(); } catch {} try { checkHostResume(); } catch {} clearTimeout(hostNotifyTimer); hostNotifyTimer = setTimeout(() => { try { notifyLibraryChanged(); } catch {} }, 150); if (hostConn.publicState().status === 'connected') { scheduleCopySync(800); scheduleLexiconSync(1500); } },
  onTick: () => { if (hostConn.publicState().status === 'connected' && catalog.some(copyOfThisHost)) scheduleCopySync(0); try { if (hostConn.publicState().status === 'connected') scheduleLexiconSync(0); } catch {} },
  persist: () => { try { persist(false); } catch (error) { console.warn('Could not write library.json:', error); } },
  holdFirst: () => new Promise(resolve => { firstPageServed.then(() => setTimeout(resolve, 300)); setTimeout(resolve, 2500); }), loadSnapshot: () => hostSnapshot.load(), saveSnapshot: snapshot => hostSnapshot.save(snapshot), clearSnapshot: () => hostSnapshot.clear(),
  isFavorite: id => remoteFavorites.has(id), seal: sealPin, unseal: unsealPin,
  profile: () => ({ id: homeProfile, name: profileName(homeProfile) }),   // (the host answers as this profile: its progress, layouts, annotations and marked up copies)
  onConnected: () => { try { hostCovers.kick(); } catch {} syncProfilesWithHost().catch(error => console.warn('The profiles could not be matched with the host:', error?.message || error)).then(() => pushLegacyHostFavorites()).catch(error => console.warn('The hearts of the host\'s books could not be given to the host:', error?.message || error)); try { scheduleLexiconSync(1200); } catch {} },
  allowHost: async url => (ownAddress(url) ? 'That is the address of this computer\'s own library.' : forceLocalOnly && !(await sharing.hostIsLocal(new URL(url).hostname)) ? 'Leaf was started with LEAF_LOCAL_ONLY=1, so it connects only to libraries on your home network (an address such as 192.168.1.20).' : null),
});
// The library this computer is connected to: on the home network or not (shown in the Sharing tab of Settings). One on the home network keeps this computer's own sharing on the home network too (see wantLocalOnly).
async function refreshHostNetwork() {
  const host = hostConn.publicState();
  if (!host.saved || host.status !== 'connected') { autoNet.hostNetwork = ''; return; }
  let home = false; try { home = await sharing.hostIsOnHomeNetwork(new URL(host.url).hostname); } catch {}
  autoNet.hostNetwork = home ? 'home' : 'internet'; if (home) autoNet.hostHomeAt = Date.now();
}
setInterval(() => { refreshHostNetwork().catch(() => {}).then(() => applyAutoNetwork()); }, 5000).unref();
// The covers of the shared library, kept on this computer (host-covers.cjs): brought in the background by themselves while Leaf is open, and served from the disk.
const hostCovers = require('./host-covers.cjs').create({ dir: path.join(app.getPath('userData'), 'host-covers'), list: () => hostConn.list(), hostKey: () => hostConn.publicState().url, fetchCover: hostPath => hostConn.coverBytes(hostPath), log: message => console.warn(message) });
function readEpub(file) {
  try {
    const zip = new AdmZip(file), container = zip.readAsText('META-INF/container.xml');
    const opfPath = container.match(/full-path=[\"']([^\"']+)[\"']/i)?.[1]; if (!opfPath) return {};
    const opf = zip.readAsText(opfPath);
    const field = tag => clean(opf.match(new RegExp('<dc:' + tag + '[^>]*>([\\s\\S]*?)<\\/dc:' + tag + '>', 'i'))?.[1]);
    const ids = [...opf.matchAll(/<(?:dc:)?identifier\b([^>]*)>([\s\S]*?)<\/\s*(?:dc:)?identifier>/gi)].map(m => m[1] + ' ' + m[2]).join(' ');
    const isbn = (ids.match(/(?:urn:isbn:|isbn[:=\s]*)?(97[89][\d\s-]{10,14}|\d[\d\s-]{8,12}[\dX])/i)?.[1] || '').replace(/[^\dX]/gi, '');
    const genres = [...opf.matchAll(/<dc:subject[^>]*>([\s\S]*?)<\/dc:subject>/gi)].map(m => clean(m[1]));
    return { title: field('title'), author: field('creator'), isbn, genres };
  } catch { return {}; }
}
function filenameMeta(file) {
  const base = path.basename(file, path.extname(file)).replace(/[._]+/g, ' ').trim();
  const isbn = (base.match(/(?:97[89][\d-]{10,16}|\d[\d-]{8,12}[\dX])/i)?.[0] || '').replace(/[^\dX]/gi, '');
  let title = base.replace(/(?:97[89][\d-]{10,16}|\d[\d-]{8,12}[\dX])/ig, '').trim(), author = '';
  // "Title - Author" is a common file naming convention, but a dash also introduces a subtitle or a part
  // ("North & South - Part 1", "Age of Republic - Obi-Wan Kenobi Full"). Only text that reads like a person's
  // name is taken for the author; anything else stays part of the title.
  const split = title.match(/^(.*?)\s+-\s+(.+)$/); if (split && looksLikeAuthor(split[2])) { title = split[1].trim(); author = split[2].trim(); }
  return { title: title || base, author, isbn, genres: [] };
}
const NOT_AUTHOR_WORDS = new Set(['part', 'pt', 'vol', 'volume', 'chapter', 'ch', 'book', 'issue', 'no', 'full', 'complete', 'edition', 'ed', 'digital', 'scan', 'tpb', 'hc', 'omnibus', 'collection', 'collected', 'annual', 'special', 'one-shot', 'oneshot', 'preview', 'the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'from', 'with', 'for', 'story', 'stories', 'tales', 'saga', 'series', 'arc', 'season', 'episode', 'ep', 'final', 'remastered', 'deluxe', 'ultimate', 'definitive', 'extended', 'redux', 'reloaded', 'unleashed', 'vs', 'versus', 'chronicles', 'adventures', 'untold', 'guide', 'manual', 'handbook', 'sketchbook', 'artbook', 'companion', 'anniversary', 'rebirth', 'reborn', 'origins', 'origin', 'returns', 'rises', 'begins', 'forever', 'legends', 'secret', 'crisis', 'apocalypse', 'war', 'wars', 'year', 'years', 'dark', 'knight', 'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']);
function looksLikeAuthor(text) {
  const words = String(text).trim().split(/\s+/);
  if (words.length < 1 || words.length > 4 || text.length > 48) return false;
  if (/[\d#&:;!?()\[\]{}\/\\_]/.test(text)) return false;
  return words.every(word => /^[\p{Lu}][\p{L}'’.-]*$/u.test(word) || /^(?:de|van|von|der|den|del|della|di|da|le|la|du|des|of|y|e)$/i.test(word)) && !words.some(word => NOT_AUTHOR_WORDS.has(word.toLowerCase().replace(/[.]/g, '')));
}
// The annotations a scanned file's record keeps: the ones recorded (or, from before 1.8.32, its highlights, as annotations in olive), else the ones a marked up copy of a text book carries in itself.
function annotationsOfScannedFile(file, name, old) {
  if (Array.isArray(old?.annotations) && old.annotations.length) return annotationCopies.sanitizeAnnotations(old.annotations);
  if (Array.isArray(old?.highlights) && old.highlights.length) return annotationCopies.sanitizeAnnotations(old.highlights.map(item => ({ ...item, color: 'olive', text: item?.text || '' })));
  if (markedUp.isMarkedUpCopyName(name) && annotationCopies.isTextFormat(annotationCopies.formatOfFile(file))) return annotationCopies.readAnnotationsFrom(file, AdmZip);
  return [];
}
// One scan at a time, and none while another profile holds the catalog (a scan of its own span's work is let through).
function scanLibrary() {
  const run = scanChain.then(async () => { await waitForSpan(); scanRunning = true; try { return await scanLibraryNow(); } finally { scanRunning = false; } });
  scanChain = settled(run); return run;
}
// The scan makes a new record for each book from the book as it was when the scan came to it, and replaces the catalog with them when it is over. The scan of the start-up goes on behind the window, so a page may be turned, a heart given or an orientation chosen meanwhile:
// those are on the books of the catalog and not on the new records. A book whose reading state is not what it was when the scan met it keeps what it has now (and a cover that came meanwhile is kept).
const INTERACTIVE_KEYS = ['progress', 'status', 'lastOpenedAt', 'readSeconds', 'favorite', 'favoriteAt', 'layout', 'layoutSet', 'layoutAt', 'text', 'annotations', 'pageCount', 'firstPage', 'colorize', 'colorizeAt'];
function interactiveStamp(book) { return [book.progress?.updatedAt || 0, book.progress?.value || 0, book.progress?.page || 0, book.progress?.read ? 1 : 0, book.lastOpenedAt || 0, book.readSeconds || 0, book.favorite ? 1 : 0, book.favoriteAt || 0, book.layoutAt || 0, book.layoutSet ? 1 : 0, book.layout || '', book.text?.updatedAt || 0, book.annotations?.length || 0, book.status || '', book.pageCount || 0, book.firstPage?.at || 0, book.colorize === true ? 1 : book.colorize === false ? 2 : 0, book.colorizeAt || 0].join('|'); }
function keepWhatWasDoneDuringScan(next, stamps) {
  const live = new Map(); for (const book of catalog) if (!live.has(book.path)) live.set(book.path, book);
  for (const book of next) {
    const was = stamps.get(book.path), now = was === undefined ? undefined : live.get(book.path); if (!now) continue;
    if (!book.coverGenerated && now.coverGenerated) book.coverGenerated = true;
    if (interactiveStamp(now) === was) continue;
    for (const key of INTERACTIVE_KEYS) if (now[key] !== undefined) book[key] = now[key];
  }
}
// ---- Audiobooks (1.9.52; audio-files.cjs): M4B, MP3, M4A, OPUS, OGG and FLAC. A single file is a book; so are the tracks of one folder (natural order). What a file says about itself (tags, length, picture) is read once per
// file (again only when its size or time changed), the chapters when the book is opened (GET /api/book/:id/audio-info), the sound is served in pieces by GET /api/book/:id/audio-track?i=N.
const audioFiles = require('./audio-files.cjs');
function audioRecord(plan, full, group, old) {
  const file = group ? group.first : plan.singles.get(full); if (!file) return null;
  const details = plan.details.get(group ? group.first.full : full) || null, sig = group ? group.sig : audioFiles.fileSig(file.bytes, file.mtimeMs);
  const audio = group ? { sig, dir: group.dir, duration: Math.round(group.durationSec), album: file.album || '', tracks: group.tracks.map(({ n, b, m, d, a, t }) => ({ n, b, m, d, a, t })) } : { sig, duration: Math.round(file.durationSec || 0), album: file.album || '', trackTitle: file.trackTitle || '' };
  if (details) {
    audio.chapters = details.chapters.length;
    return { audio, parsed: { title: group ? details.album || path.basename(group.dir) : details.title || filenameMeta(full).title, author: details.authors.join(', ') || (group ? '' : filenameMeta(full).author), isbn: '', genres: details.genres }, narrators: details.narrators, description: details.description, series: details.series, seriesIndex: details.seriesIndex, publisher: details.publisher, year: details.year };
  }
  const kept = old && old.audio ? old : null;
  if (kept) audio.chapters = kept.audio.chapters || 0;
  return { audio, parsed: kept ? { title: kept.title, author: kept.author, isbn: '', genres: kept.genres || [] } : { ...filenameMeta(group ? group.dir : full), isbn: '' }, narrators: kept?.narrators || [], description: '', series: '', seriesIndex: '', publisher: '', year: 0 };
}
const AUDIO_COVER_FILE = /^(?:cover|folder|front|thumbnail|artwork|albumart)\.(?:jpe?g|png|webp)$/i;
// The picture of an audiobook: the one inside its first file, else a cover.jpg (or folder.jpg...) in its folder, made 600 pixels at most and a JPEG.
async function audioCoverBytes(book) {
  const first = book.audio?.tracks ? path.join(book.audio.dir, book.audio.tracks[0].n) : book.path; let image = null;
  try { const picture = await audioFiles.readAudioCover(first); if (picture?.data?.length) image = nativeImage.createFromBuffer(picture.data); } catch {}
  if (!image || image.isEmpty()) { try { const dir = book.audio?.dir || path.dirname(book.path), side = fs.readdirSync(dir).find(name => AUDIO_COVER_FILE.test(name)); if (side) image = nativeImage.createFromPath(path.join(dir, side)); } catch {} }
  if (!image || image.isEmpty()) return null;
  const size = image.getSize(); if (Math.max(size.width, size.height) > 600) image = image.resize(size.width >= size.height ? { width: 600 } : { height: 600 });
  return image.toJPEG(86);
}
const audioCoverQueue = []; let audioCoverRunning = false;
function queueAudioCovers(books) { for (const book of books) if (book.audio && !book.coverGenerated && !book.customCover && !book.cover && !audioCoverQueue.includes(book.id)) audioCoverQueue.push(book.id); void pumpAudioCovers(); }
async function pumpAudioCovers() {
  if (audioCoverRunning) return; audioCoverRunning = true; let made = 0;
  try {
    while (audioCoverQueue.length) {
      const id = audioCoverQueue.shift(), book = catalog.find(item => item.id === id); if (!book || book.coverGenerated || fs.existsSync(coverPathFor(id))) continue;
      try { const bytes = await audioCoverBytes(book); if (bytes) { await fsp.mkdir(path.dirname(coverPathFor(id)), { recursive: true }); await fsp.writeFile(coverPathFor(id), bytes); book.coverGenerated = true; made++; if (made % 25 === 0) { persistSoon(); notifyLibraryChanged(); } } } catch (error) { console.warn('The cover of ' + book.filename + ' could not be made:', error?.message || error); }
    }
  } finally { audioCoverRunning = false; if (made) { persistSoon(); notifyLibraryChanged(); } }
}
const audioInfoCache = new Map();
// What the player needs about a book: the tracks with their lengths (milliseconds), the chapters of the whole book in order (from the files' own; a book of several files has one at least for each file), and who made it.
async function audioInfoFor(book) {
  const key = book.id + '|' + (book.audio?.sig || book.bytes || '') + '|' + (book.modified || ''); if (audioInfoCache.has(key)) return audioInfoCache.get(key);
  const files = book.audio?.tracks ? book.audio.tracks.map(track => ({ full: path.join(book.audio.dir, track.n), name: track.n })) : [{ full: book.path, name: path.basename(book.path) }];
  const details = []; for (const file of files) details.push(await audioFiles.readAudioDetails(file.full));
  const tracks = files.map((file, i) => ({ n: file.name, d: Math.round((details[i].durationSec || (book.audio?.tracks?.[i]?.d) || 0) * 1000) }));
  let chapters = audioFiles.mergeChapters(files.map((file, i) => ({ name: path.basename(file.name), durationMs: tracks[i].d, chapters: details[i].chapters || [] })));
  if (files.length === 1 && !(details[0].chapters || []).length) chapters = [];
  const info = { tracks, durationMs: tracks.reduce((sum, track) => sum + track.d, 0), chapters, title: details[0].title || book.title || '', authors: details[0].authors || [], narrators: details[0].narrators || [] };
  audioInfoCache.set(key, info); while (audioInfoCache.size > 30) audioInfoCache.delete(audioInfoCache.keys().next().value);
  return info;
}
async function scanLibraryNow() {
  if (!libraryPaths.length && libraryPath) libraryPaths = [libraryPath];
  const roots = libraryPaths.filter(root => fs.existsSync(root)).map(root => path.resolve(root)); libraryPaths = roots; libraryPath = roots[0] || '';
  libraryNames = Object.fromEntries(Object.entries(libraryNames).filter(([root]) => roots.includes(path.resolve(root))));
  const activeFolder = folder => { try { return roots.some(root => isPathInside(root, folder)) && fs.statSync(folder).isDirectory(); } catch { return false; } };
  folderNames = Object.fromEntries(Object.entries(folderNames).filter(([folder]) => activeFolder(folder)));
  folderCovers = Object.fromEntries(Object.entries(folderCovers).filter(([folder, id]) => activeFolder(folder) && fs.existsSync(folderCoverPathFor(id))));
  folderLocations = Object.create(null);
  const next = [], diskCopies = [];
  // What a book of 14,000 would otherwise ask of the disk or of the old list one at a time: the old records by path, the cover files that exist, and the files' sizes and dates (several at once).
  const oldByPath = new Map(), stamps = new Map(); for (const book of catalog) if (!oldByPath.has(book.path)) oldByPath.set(book.path, book);
  let coverFiles; try { coverFiles = new Set(await fsp.readdir(path.join(path.dirname(statePath), 'covers'))); } catch { coverFiles = new Set(); }
  const statAll = async files => { const found = new Array(files.length); let at = 0; const work = async () => { for (;;) { const mine = at++; if (mine >= files.length) return; found[mine] = await fsp.stat(files[mine]).catch(() => null); } }; await Promise.all(Array.from({ length: Math.min(24, files.length) }, work)); return found; };
  // The library folders, then the folders of the books that were added one by one (1.9.49): of those only the added files (and the marked up copies made beside them) are read, the rest of their folder is not the library's.
  const scanTargets = roots.map(root => ({ root })), addedByFolder = new Map();
  for (const file of addedFiles) { if (roots.some(root => isPathInside(root, file))) continue; const dir = path.dirname(file); if (!addedByFolder.has(dir.toLowerCase())) addedByFolder.set(dir.toLowerCase(), { root: dir, only: new Set() }); addedByFolder.get(dir.toLowerCase()).only.add(path.basename(file).toLowerCase()); }
  const stemOf = name => name.replace(/(\.kepub\.epub|\.[A-Za-z0-9]{1,8})$/i, '').toLowerCase(), addedStems = only => new Set([...only].map(stemOf));
  for (const target of addedByFolder.values()) { target.stems = addedStems(target.only); scanTargets.push(target); }
  const audioPlan = await audioFiles.planLibrary({ targets: scanTargets.map(target => ({ root: target.root, only: target.only })), catalog: [...oldByPath.values()], solo: [...pendingCopies.keys()], log: message => console.warn('[audio] ' + message) });
  const oldGroupByKey = new Map(); for (const book of oldByPath.values()) if (book.audio?.tracks && book.audio.dir) oldGroupByKey.set(book.audio.dir.toLowerCase() + '\u0000' + String(book.audio.album || '').toLowerCase(), book);   // (a book made of a folder of tracks keeps its record when its first track changes)
  for (const { root, only, stems } of scanTargets) {
    const queue = [root];
    while (queue.length) {
      const dir = queue.pop(), folderLabel = displayFolderPath(root, dir); let entries, dirLayout;
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
      if (only) entries = entries.filter(entry => !entry.isDirectory() && (only.has(entry.name.toLowerCase()) || (markedUp.isMarkedUpCopyName(entry.name) && stems.has(stemOf(markedUp.originalNameOfCopy(entry.name))))));
      const found = [];
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) { displayFolderPath(root, full); queue.push(full); continue; }
        if (/\.[0-9a-f]{8}\.part$/i.test(entry.name) && !downloadsRunning.size) { fsp.stat(full).then(stat => { if (Date.now() - stat.mtimeMs > 6 * 3600 * 1000) return fsp.rm(full, { force: true }); }).catch(() => {}); continue; }   // (what a download that was cut off left behind)
        if (markedUp.isMarkedUpCopyName(entry.name) && profilesModel.ownerOf(copyOwners, full) !== activeProfile) continue;   // a copy another profile made is that profile's, not in this one's library
        if (markedUp.isMarkedUpCopyName(entry.name)) diskCopies.push(full); // also the ones left out of the library, so their originals still know them
        if (!supported.has(path.extname(entry.name).toLowerCase())) continue;
        if (audioPlan.skip.has(full)) continue;   // (a track of a book made of several files: the first track stands for the book)
        const audioGroup = audioPlan.groups.get(full);
        found.push(audioGroup ? { entry: { name: path.basename(audioGroup.dir) }, full, group: audioGroup } : { entry, full });
      }
      const stats = await statAll(found.map(item => item.full));
      for (let at = 0; at < found.length; at++) {
        const { entry, full, group } = found[at], stat = group ? { size: group.bytes, mtimeMs: group.mtimeMs } : stats[at]; if (!stat) continue;
        const prior = group ? oldGroupByKey.get(group.dir.toLowerCase() + '\u0000' + String(group.first.album || '').toLowerCase()) : null, id = prior ? prior.id : idFor(full); if (excludedBookIds.has(id)) continue;
        const old = prior || oldByPath.get(full) || looseBooks.get(id) || pendingCopies.get(full), audioInfo = audioFiles.isAudioName(full) ? audioRecord(audioPlan, full, group, old) : null, parsed = audioInfo ? audioInfo.parsed : ['.epub', '.kepub'].includes(path.extname(full).toLowerCase()) ? { ...filenameMeta(full), ...readEpub(full) } : filenameMeta(full);
        if (old) stamps.set(full, interactiveStamp(old));
        const folder = group ? displayFolderPath(root, group.dir) : folderLabel, layoutSet = old ? (typeof old.layoutSet === 'boolean' ? old.layoutSet : !!old.layout && old.layout !== 'single') : false;
        next.push({ id, path: full, filename: entry.name, folder, format: path.extname(full).slice(1).toUpperCase(), bytes: stat.size, modified: stat.mtimeMs, addedAt: old?.addedAt ?? old?.modified ?? Date.now(), lastOpenedAt: old?.lastOpenedAt || 0, readSeconds: old?.readSeconds || 0, pageCount: old?.pageCount || null,
          title: old?.titleEdited ? old.title : parsed.title || old?.title || entry.name, author: old?.authorEdited ? old.author : parsed.author || old?.author || '',
          isbn: old?.isbnEdited ? old.isbn : parsed.isbn || old?.isbn || '', genres: old?.genresEdited ? old.genres || [] : parsed.genres?.length ? parsed.genres : old?.genres || [],
          description: old?.description || audioInfo?.description || '', cover: old?.cover || '', coverGenerated: coverFiles.has(id + '.jpg') || fs.existsSync(coverPathFor(id)), progress: old?.progress || { value: 0, locator: null, page: 1 }, annotations: annotationsOfScannedFile(full, entry.name, old),
          layout: layoutSet && readingLayouts.has(old?.layout) ? old.layout : (old?.manga === 'yes' && !isMangaPath(root, dir) ? defaultMangaLayout : (dirLayout ??= bookDefaultLayout(root, dir))), layoutSet, manga: isTextBookFile(entry.name) || audioInfo ? 'no' : isMangaPath(root, dir) ? 'yes' : (old?.manga === 'yes' || old?.manga === 'no' ? old.manga : undefined), status: old?.status || 'Unread', favorite: old?.favorite || false, titleEdited: old?.titleEdited || false, authorEdited: old?.authorEdited || false, isbnEdited: old?.isbnEdited || false, metadataChecked: old?.metadataChecked || false,
          // Set from the book editor (the pen on a cover); a scan keeps them, and the file itself is never touched.
          genresEdited: old?.genresEdited || false, sortTitle: old?.sortTitle || '', publisher: old?.publisher || audioInfo?.publisher || '', releaseDate: old?.releaseDate || (audioInfo?.year ? String(audioInfo.year) : ''), tagline: old?.tagline || '', publication: old?.publication || '', collection: old?.collection || audioInfo?.series || '', ...(audioInfo ? { audio: audioInfo.audio, narrators: old?.narratorsEdited ? old.narrators || [] : audioInfo.narrators.length ? audioInfo.narrators : Array.isArray(old?.narrators) ? old.narrators : [] } : {}), authors: Array.isArray(old?.authors) ? old.authors : [], countries: Array.isArray(old?.countries) ? old.countries : [], customCover: old?.customCover || false, coverStamp: old?.coverStamp || 0, metadata: old?.metadata && typeof old.metadata === 'object' ? old.metadata : null, metadataCover: old?.metadataCover || false, firstPage: old?.firstPage && typeof old.firstPage === 'object' ? old.firstPage : null,
  // Files made by "save changes to this book" after pen markings: remembered on the original so its cover menu can open their folder.
  ...(Array.isArray(old?.markedUpCopies) && old.markedUpCopies.length ? { markedUpCopies: old.markedUpCopies } : {}), ...(typeof old?.markedUpFrom === 'string' ? { markedUpFrom: old.markedUpFrom } : {}), ...(old?.mangaManual === true ? { mangaManual: true } : {}), ...(old?.mangaFromHost === 'yes' || old?.mangaFromHost === 'no' ? { mangaFromHost: old.mangaFromHost } : {}), ...(old?.downloadedFrom && typeof old.downloadedFrom === 'object' ? { downloadedFrom: old.downloadedFrom } : {}), ...(old?.downloaded === true ? { downloaded: true } : {}),
          ...(Number(old?.layoutAt) > 0 ? { layoutAt: Number(old.layoutAt) } : {}), ...(typeof old?.colorize === 'boolean' ? { colorize: old.colorize, colorizeAt: Number(old.colorizeAt) || 0 } : {}), ...(old?.text && typeof old.text === 'object' ? { text: old.text } : {}), ...(Number(old?.hostSyncedMtime) > 0 ? { hostSyncedMtime: Number(old.hostSyncedMtime) } : {}), ...(Number(old?.favoriteAt) > 0 ? { favoriteAt: Number(old.favoriteAt) } : {}), ...(Number(old?.metadataAt) > 0 ? { metadataAt: Number(old.metadataAt) } : {}), ...(typeof old?.metaSig === 'string' ? { metaSig: old.metaSig } : {}), ...(old?.metaLinked === true ? { metaLinked: true } : {}), ...(old?.metaCoverPending === true ? { metaCoverPending: true } : {}) });
      }
    }
  }
  keepWhatWasDoneDuringScan(next, stamps);
  markedUp.linkMarkedUpCopies(next, fileMayExist, diskCopies); markedUp.inheritManga(next, layoutFor); userCollectionsModel.syncFamilies(userCollections, next);
  for (const book of next) pendingCopies.delete(book.path);
  for (const book of next) looseBooks.delete(book.id); // a file that was opened from outside and is in the library now is one of its books (it brought its page along)
  catalog = next.sort((a, b) => (b.modified || 0) - (a.modified || 0)); persist(); queueAudioCovers(catalog);
  return catalog;
}
// The matcher writes to the catalogue's own book records (found again by id, since a scan replaces them) and reports to the status bar.
const metadataMatcher = createMetadataMatcher({ coverPathFor, persist: book => { if (book) metadataDirty.add(book); try { flushMetadataDirty(); } catch (error) { console.warn('The details found could not be given to the copies of a book:', error?.message || error); } persistSoon(); }, logPath: metadataLogPathFor, settings: () => metadataSettings, isOnline: () => { try { return require('electron').net.isOnline(); } catch { return true; } }, findBook: id => { const book = catalog.find(item => item.id === id) || looseBooks.get(id) || null; if (book) metadataDirty.add(book); return book; } });
// Summaries (1.8.88): the language model runs on the graphics card when Settings > Application asks for it and the computer has one (node-llama-cpp's own choice of CUDA or Vulkan; the processor when neither
// will do), and a summary the model wrote is remembered with its book — under 'summary' in this computer's findings for a book of its own, in the downloaded folder for a host's book (handed over by the host).
const summaryStoreFor = bookId => { const hostId = hostConn.hostIdOf(bookId); return hostId ? { store: downloaded, id: hostId } : { store: findings, id: String(bookId) }; };
// The dictionary of the pop-up that defines a word selected in a book (1.9.59; Open English WordNet since 1.9.61): resources\dictionary\leaf-dictionary.dat, carried by the installer (build.extraResources); see src/main/dictionary. LEAF_DICTIONARY_BUNDLE replaces the file (empty = none; used by the labs).
const bundledDictionary = process.env.LEAF_DICTIONARY_BUNDLE !== undefined ? process.env.LEAF_DICTIONARY_BUNDLE : path.join(process.resourcesPath || '', 'dictionary', 'leaf-dictionary.dat');
// (1.9.59 and 1.9.60 kept a Wiktionary dictionary of 40 MB in the data folder: it is no longer used and is taken away)
try { fs.rmSync(path.join(app.getPath('userData'), 'dictionary'), { recursive: true, force: true }); } catch {}
// The words saved from the definition pop-up (1.9.68; lexicon.cjs), kept for each profile on this computer.
const lexicon = require('./lexicon.cjs').createLexicon({ file: path.join(app.getPath('userData'), 'lexicon.json'), log: message => console.warn('[lexicon] ' + message) });
const dictionary = createDictionary({ files: [bundledDictionary].filter(Boolean), log: message => console.info('[dictionary] ' + message) });
const summaryService = createSummaryService({ dir: path.join(app.getPath('userData'), 'models'), log: message => console.info('[summary] ' + message), useGpu: () => useGpu && (!gpuInfo || gpuInfo.available),
  remember: async (bookId, hash, record) => { const { store, id } = summaryStoreFor(bookId); await store.putBlob(id, 'summary', hash, Buffer.from(JSON.stringify(record)), 'json'); },
  recall: async (bookId, hash) => { const { store, id } = summaryStoreFor(bookId); const kept = await store.getBlob(id, 'summary', hash, 'json'); if (!kept) return null; try { return JSON.parse(kept.toString('utf8')); } catch { return null; } } });
// Colouring black-and-white comics (1.8.82): the model lives with the language model, the painted pages under 'colorized'.
// Whole books coloured in the background (1.8.87, colour-copies.cjs): a job a book at a time, done by the hidden worker window, the pages gathered here and saved beside the original as its coloured copy.
const colourCopies = createColourCopies({ dir: path.join(app.getPath('userData'), 'colorizing'), zipWriter: ZipFileWriter, pdfWriter: PdfFileWriter, log: message => console.warn('[colour-copies] ' + message),
  ask: job => findings.ask(job),
  saveCopy: async (book, ext, kind, write) => { const original = catalog.find(item => item.id === book.id) || book; const target = await writeBesideOriginal(original, n => markedUp.markedUpCopyName(path.basename(original.path), n, ext, kind), write); await registerMarkedUpCopy(original, target); notifyLibraryChanged(); return { path: target, name: path.basename(target), id: idFor(target) }; } });
// A book's colouring begun: by the ⋮ menu, or by the heart (`auto`: a book given a heart is coloured whole, as a copy, in the background). A copy in colour already is not made twice.
async function startBookColouring(book, { auto = false } = {}) {
  if (!book || book.remote || book.loose || !colourCopies.colourable(book)) return colourCopies.colourable(book) ? null : { bookId: book?.id, state: 'not-colourable', error: 'Only comics, pictures and PDFs can be colored.' };
  const copies = (Array.isArray(book.markedUpCopies) ? book.markedUpCopies : []).filter(file => / \(in colour(?: \d+)?\)\.[a-z0-9]+$/i.test(path.basename(file)) && fileMayExist(file));
  if (copies.length) return { bookId: book.id, state: 'done', existing: true, copy: { path: copies[0], name: path.basename(copies[0]), id: idFor(copies[0]) } };
  if (markedUp.isMarkedUpCopyName(path.basename(book.path || '')) && / \(in colour(?: \d+)?\)\./i.test(path.basename(book.path || ''))) return { bookId: book.id, state: 'in-colour', error: 'This book cannot be colorized because it is already in color.' };
  return colourCopies.start(book, { auto });
}
// The findings of this computer's books, for the computers connected to it; and what this computer fetched from its host (1.8.84, findings.cjs).
const findings = createFindings({ dir: path.join(app.getPath('userData'), 'findings'), log: message => console.warn('[findings] ' + message) });
const downloaded = createFindings({ dir: path.join(app.getPath('userData'), 'downloaded'), log: message => console.warn('[downloaded] ' + message) });
// The book on screen comes first (1.9.19, reading-priority.cjs): while it works for itself the background (the favorites, a whole book coloured) waits.
const readingPriority = createReadingPriority();
const colorizer = createColorizer({ dir: path.join(app.getPath('userData'), 'models'), cacheDir: path.join(app.getPath('userData'), 'colorized'), builtinDirs: [path.join(process.resourcesPath || '', 'models'), path.join(app.getAppPath(), 'models')], nativeImage, useGpu: () => useGpu && (!gpuInfo || gpuInfo.available), log: message => console.info('[colorizer] ' + message), holdBackground: () => readingPriority.busy() && !findings.foregroundWaiting() });
// ---- The work on the books that are given a heart, and on the books to be coloured together (1.9.16, favorite-work.cjs). The hearts are those of this computer's profile and of the profiles of the computers connected to it (a heart given there is kept
// here in profileStore); a copy stands for its original; a book streamed from a host, a book opened from outside the library and a kind of book with nothing to find (EPUB...) are left out.
function favoriteWorkBooks() {
  const found = new Map();
  const consider = (record, favoriteAt) => {
    if (!record) return; const root = markedUpRoot(record) || record;
    if (!root || !root.id || root.remote || root.loose || !/^[a-f0-9]{8,64}$/.test(String(root.id)) || !favoriteWorkModule.planOf(root)) return;
    const had = found.get(root.id); if (!had || (Number(favoriteAt) || 0) > had.favoriteAt) found.set(root.id, { book: root, favoriteAt: Number(favoriteAt) || 0 });
  };
  for (const book of catalog) if (book.favorite === true) consider(book, book.favoriteAt);
  for (const [profileId, store] of Object.entries(profileStore)) { if (profileId === activeProfile) continue; for (const [bookId, fields] of Object.entries(store && store.fields || {})) if (fields && fields.favorite === true) consider(catalogBook(bookId), fields.favoriteAt); }
  return [...found.values()];
}
const colourCopyName = file => / \(in colour(?: \d+)?\)\.[a-z0-9]+$/i.test(path.basename(String(file || '')));
// A heart given to a book: with the work on the favorites on (1.9.16) that work does everything about the book in its own order - is it black and white, its contents, its puzzles (minutes), then the colouring (hours) - so that the colouring of a book does not keep the rest waiting; with it switched off the book is coloured at once, as since 1.8.87.
function colourOnHeart(book) { let working = false; try { working = favoriteWork.ledger().enabled !== false; } catch {} if (!working) return startBookColouring(book, { auto: true }); try { favoriteWork.kick(); } catch {} return Promise.resolve(null); }
const favoriteWork = favoriteWorkModule.createFavoriteWork({ file: path.join(app.getPath('userData'), 'favorite-work.json'), log: message => console.info('[favorites] ' + message),
  favorites: favoriteWorkBooks, current: id => catalogBook(id) || null, standIn: book => markedUpStandIn(book), isColoured: book => colourCopyName(book && book.path),
  findings: { ask: job => findings.ask(job), get: (id, kind, page, book) => findings.get(id, kind, page, book), pending: () => findings.pending() },
  colour: { start: (book, options) => startBookColouring(book, options), status: id => colourCopies.status(id) },
  freeSpace: async folder => { try { const stats = await fsp.statfs(folder); return Number(stats.bavail) * Number(stats.bsize); } catch { return null; } },
  ready: () => !quitting && Boolean(origin) && !profileSpan && !scanRunning && swapDepth === 0, foregroundBusy: () => readingPriority.busy() });
readingPriority.onIdle(() => { try { favoriteWork.kick(3000); } catch {} });   // (the book on screen has done: the favorites go on a moment later)
// The caches of this computer (1.9.21, cache-report.cjs): what they take on the drive and the means to empty them, for the pie charts of Settings > Library (this computer's, and the host's for a computer connected to it).
// What the reader keeps in its own store (IndexedDB) is read and emptied by a window: the page that asks for its own computer does that itself; for another computer's question the hidden worker window (same store) does it here.
async function readerCachesCall(expression, timeoutMs = 25000) {
  const started = Date.now(), timeoutAfter = ms => new Promise((_resolve, reject) => { setTimeout(() => reject(new Error('the reader\'s records were not answered in time')), ms).unref?.(); });
  for (;;) {
    const win = ensureWorkWindow(); let ready = false;
    try { ready = !win.isDestroyed() && !win.webContents.isLoading() && await win.webContents.executeJavaScript('Boolean(window.__leafCaches)'); } catch {}
    if (ready) { try { return await Promise.race([win.webContents.executeJavaScript(expression, true), timeoutAfter(Math.max(2000, timeoutMs - (Date.now() - started)))]); } finally { restWorkIdle(); } }
    if (Date.now() - started > timeoutMs) throw new Error('the window that keeps the reader\'s records is not ready');
    await new Promise(resolve => setTimeout(resolve, 150));
  }
}
const cacheReport = createCacheReport({ findings, downloaded, colorizer, panelKinds: findingsModule.PANEL_FINDING_KINDS, indexKinds: findingsModule.INDEX_FINDING_KINDS, log: message => console.warn('[caches] ' + message),
  reader: { measure: () => readerCachesCall('window.__leafCaches.measure()'), clear: kind => readerCachesCall('window.__leafCaches.clear(' + JSON.stringify(kind) + ')') } });
// Several books from the host (1.9.16, host-downloads.cjs): "Download all books" and the host's books of "Colorize all books" (those are looked at first: the host's finding of whether a book is black and white, asked without downloading it).
async function hostMonoVerdict(clientId, waitMs = 90000) {
  const hostBook = hostConn.list().find(item => item.id === clientId); if (!hostBook) return null;
  const hostId = hostBook.hostId, kept = await downloaded.get(hostId, 'mono', null, hostBook); let value = kept && kept.value; const deadline = Date.now() + waitMs;
  while (!value && Date.now() < deadline && hostConn.list().some(item => item.id === clientId)) {
    const wait = Math.max(0, Math.min(25000, deadline - Date.now()));
    const reply = await hostConn.bytesCall('GET', '/api/book/' + hostId + '/finding?kind=mono&wait=' + wait, null, null, { timeout: wait + 20000, deadline: wait + 40000, maxBytes: 1024 * 1024 });
    if (reply.status === 200 && reply.json && typeof reply.json.key === 'string' && 'value' in reply.json) { await downloaded.put(reply.json.key, reply.json.value); value = reply.json.value; }
    else if (reply.status !== 202) return null;
  }
  return value ? favoriteWorkModule.isMonochrome(value.verdicts) : null;
}
// "Download All Colorized Books" (2.0.12): the HOST colours a book of its library, as a copy beside the book, and this computer downloads that copy. The host is asked to begin (or says the copy is there already, or that the book is in
// colour as it is, or cannot be coloured), then asked every few seconds how far it is; when the copy is made the host's list is fetched again and the copy found in it. Answers what host-downloads.cjs `prepare` asks for.
const HOST_COLOUR_POLL_MS = 3000, HOST_COLOUR_TOO_OLD = 'The computer that shares the library needs Leaf 2.0.12 or newer to color books for this one.';
async function hostColouredCopy(clientId, report = () => {}, { signal = null, pollMs = HOST_COLOUR_POLL_MS } = {}) {
  const hostBook = hostConn.list().find(item => item.id === clientId); if (!hostBook) return { error: 'This book belongs to a shared library that is not connected right now.' };
  const route = '/api/book/' + hostBook.hostId + '/colorize-book', ask = (method) => hostConn.bytesCall(method, route, method === 'POST' ? Buffer.from('{}') : null, method === 'POST' ? 'application/json' : null, { timeout: 30000, deadline: 60000, maxBytes: 1024 * 1024 });
  const pause = () => new Promise(resolve => { const timer = setTimeout(done, pollMs); timer.unref?.(); function done() { signal?.removeEventListener?.('abort', done); clearTimeout(timer); resolve(); } signal?.addEventListener?.('abort', done, { once: true }); });
  let reply = await ask('POST'), begun = false, asked = 1;
  for (;;) {
    if (signal?.aborted) return { error: 'Stopped.' };
    if (reply.status === 403 || reply.status === 405) return { error: HOST_COLOUR_TOO_OLD, fatal: true };
    if (reply.status === 404) return { error: 'The shared library no longer has this book.' };
    const job = reply.json; if (reply.status !== 200 || !job || typeof job.state !== 'string') return { error: (job && job.error) || 'The host could not color this book.' };
    if (job.state === 'in-colour') return { id: clientId, coloured: false };   // (in colour as it is: downloaded as it is)
    if (job.state === 'not-colourable') return { skip: true };
    if (job.state === 'failed') return { error: job.error || 'The host could not color this book.' };
    if (job.state === 'done') {
      const copyId = job.copy && typeof job.copy.id === 'string' ? 'h' + job.copy.id : '';
      if (!copyId) return { error: 'The host colored this book, but did not say where its colored copy is.' };
      for (let tries = 0; tries < 6 && !hostConn.list().some(item => item.id === copyId); tries++) { if (signal?.aborted) return { error: 'Stopped.' }; try { await hostConn.refresh(); } catch {} if (!hostConn.list().some(item => item.id === copyId)) await pause(); }
      return hostConn.list().some(item => item.id === copyId) ? { id: copyId, coloured: begun || job.existing !== true } : { error: 'The colored copy of this book is not in the shared library\'s list yet. Try again in a moment.' };
    }
    if (job.state === 'none') { if (asked >= 3) return { error: 'The host did not start coloring this book.' }; asked++; reply = await ask('POST'); continue; }   // (the host forgot the job: asked again - a copy that is there is named)
    begun = true; try { report(Number(job.done) || 0, Number(job.total) || 0); } catch {}
    await pause(); if (signal?.aborted) return { error: 'Stopped.' };
    reply = await ask('GET');
  }
}
const hostDownloads = createHostDownloads({ file: path.join(app.getPath('userData'), 'host-downloads.json'), log: message => console.info('[downloads] ' + message),
  download: (clientId, report, options) => downloadHostBook(clientId, report, options), list: () => hostConn.list(), connected: () => hostConn.publicState().status === 'connected',
  hostName: () => hostConn.publicState().name || '', hostKey: () => hostConn.publicState().url || hostConn.publicState().name || '', titleOf: id => (hostConn.list().find(item => item.id === id) || {}).title || '',
  check: clientId => hostMonoVerdict(clientId), prepare: (clientId, report, options) => hostColouredCopy(clientId, report, options), onDownloaded: copyId => { favoriteWork.addColour([copyId]); }, notify: () => { try { notifyLibraryChanged(); } catch {} } });
const voiceService = createVoiceService({ dir: path.join(app.getPath('userData'), 'voices'), log: message => console.info('[voice] ' + message), getSettings: () => voiceSettings, setSettings: next => { voiceSettings = next; try { persist(false); } catch (error) { console.warn('The voice settings could not be saved:', error?.message || error); } } });
// A file is gone only when the system says there is no such file; any other failure (a busy file, a share that does not answer) leaves it where it is.
const fileGone = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
function fileMayExist(file) { try { fs.statSync(file); return true; } catch (error) { return !fileGone(error); } }
async function existingMarkedUpCopies(book) {
  const recorded = Array.isArray(book.markedUpCopies) ? book.markedUpCopies : [], found = [];
  for (const file of recorded) { try { const stat = await fsp.stat(file); if (stat.isFile()) found.push({ file, modified: stat.mtimeMs }); } catch (error) { if (!fileGone(error)) found.push({ file, modified: 0 }); } }
  const files = found.sort((a, b) => b.modified - a.modified).map(item => item.file);
  if (files.length !== recorded.length) { if (files.length) book.markedUpCopies = files; else delete book.markedUpCopies; persist(); }
  return files;
}
// The local copy tied to a card: the marked up copies made from this book (newest first), or, on the card of a marked up copy itself, that copy.
async function localCopyFiles(book) {
  const own = await existingMarkedUpCopies(book);
  if (own.length) return own;
  return (book.markedUpFrom || book.downloadedFrom) && fileMayExist(book.path) ? [book.path] : [];
}
// ---- "Download" on a book that is streamed from the shared library this computer is connected to ------------------------------------------------------------------------
// The file comes from the host into this computer's own library (the folder "Downloaded from <host>" inside the first library folder) and is recorded as a marked up copy of the host's book: it starts with the
// book's details and reading state, is tagged "Marked up", stands in for the host's book in this computer's list while it is there (the host's book is left out, as an original is left out for its pen copy), and "Remove local
// copy" (Recycle Bin) brings the host's book back with the heart and collections of the copy and, when the host is connected, its page and read mark. The host's own files are never touched.
const downloadsRunning = new Set();
// Copies that were just written and that no scan has met yet (path -> record): a scan that is already running replaces the whole catalog when it ends, and would drop a record that was only pushed to it.
const pendingCopies = new Map();
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
// A name that is safe to use as a file or folder name here, whatever the host called its book: cut to `max` characters (whole ones: a character outside the basic plane is two units), then cleaned.
function safeName(text, fallback, max = 200) {
  let name = String(text || '').normalize('NFC').replace(/[\u0000-\u001f<>:\u0022/\\|?*]/g, '_');
  name = Array.from(name).slice(0, max).join('').replace(/^[. ]+/, '').replace(/[. ]+$/, '').trim();
  if (WINDOWS_RESERVED.test(name)) name = '_' + name;
  return name || fallback;
}
// What the shared library is called here: a copy belongs to the host it came from (two computers can have a book at the same place, and so with the same id).
const hostNameNow = () => hostConn.publicState().name || '';
const copyOfThisHost = copy => Boolean(copy.downloadedFrom && copy.downloadedFrom.id && String(copy.downloadedFrom.name || '') === hostNameNow());
// The books of the shared library as this computer lists them: the ones that were downloaded (their copy is in the library) are left out.
function hostBooksShown() {
  const downloaded = new Set(); for (const book of catalog) if (copyOfThisHost(book)) downloaded.add(book.downloadedFrom.id);
  return hostConn.shown().filter(book => !downloaded.has(book.hostId));
}
// A copy that goes away (Remove local copy, or deleted outside Leaf) hands its heart, collections, read mark and page back to the host's book (the last two when the host is connected: they are the host's).
function giveBackToHost(copy) {
  if (!copyOfThisHost(copy)) return;
  const hostId = copy.downloadedFrom.id;
  if (hostConn.supportsFavorites() && hostConn.publicState().status === 'connected') sendBackFavorite(hostId, copy).catch(() => {});   // (the host keeps it for this profile)
  else if (copy.favorite) remoteFavorites.add(hostId); else remoteFavorites.delete(hostId);   // (the host is away or old: it is kept here, and goes to the host when it can)
  userCollectionsModel.copyMembership(userCollections, copy.id, 'h' + hostId);
  try { hostConn.isFavoriteChanged(); } catch {}
  if (copy.progress && typeof copy.progress === 'object') sendBackProgress(hostId, { ...copy.progress }).catch(() => {});
  if (Number(copy.lastOpenedAt) > 0) sendBackOpened(hostId, Number(copy.lastOpenedAt)).catch(() => {});
}
// The time the copy was last opened goes to the host when it is later than the host's own (its Home and Reading now go by it).
async function sendBackOpened(hostId, openedAt) {
  const id = 'h' + hostId; if (!hostConn.hasBook(id)) return;
  const there = hostConn.list().find(item => item.id === id); if (!there || !(openedAt > (Number(there.lastOpenedAt) || 0))) return;
  await hostConn.bookCall('POST', '/api/book/' + hostId + '/open', { at: openedAt });
}
async function sendBackFavorite(hostId, copy) { if (hostConn.hasBook('h' + hostId)) await hostConn.bookCall('POST', '/api/book/' + hostId + '/favorite', { favorite: Boolean(copy.favorite), at: Number(copy.favoriteAt) || Date.now() }); }
// Before 1.8.75+1.8.79 the hearts of the host's books were kept on this computer (remoteFavorites, one list for every profile). A host that keeps hearts for each profile gets them: for every profile of this computer, at the time 1 (so a heart the host's person gave or took back since is never undone),
// and what the host has taken is let go here. Run when the connection is made (after the profiles are matched); what could not be sent stays for the next time.
let favoritesPushing = false;
async function pushLegacyHostFavorites() {
  if (favoritesPushing || !remoteFavorites.size || !hostConn.supportsFavorites() || hostConn.publicState().status !== 'connected') return;
  favoritesPushing = true;
  try {
    const there = new Set(hostConn.list().map(book => book.hostId)), ids = [...remoteFavorites].filter(id => there.has(id)); let sent = 0;
    for (const id of ids) {
      let done = true;
      for (const profile of profiles) { const reply = await hostConn.profileCall('POST', '/api/book/' + id + '/favorite', { favorite: true, at: 1 }, { 'X-Leaf-Profile': profile.id, 'X-Leaf-Profile-Name': encodeURIComponent(profile.name) }); if (reply.status !== 200 && reply.status !== 404) { done = false; break; } }
      if (!done) break; remoteFavorites.delete(id); sent++;
    }
    if (sent) { persist(false); await hostConn.refresh().catch(() => {}); notifyLibraryChanged(); }
  } finally { favoritesPushing = false; }
}
// The host is asked again first (what this computer knows of it may be old). A page that was read later than the host's is sent whole; a read mark that differs is sent alone (a mark made by hand has no time of its own).
async function sendBackProgress(hostId, progress) {
  const id = 'h' + hostId; if (!hostConn.hasBook(id)) return;
  try { await Promise.race([hostConn.refresh(), new Promise(resolve => { const timer = setTimeout(resolve, 6000); timer.unref?.(); })]); } catch {}
  const there = hostConn.list().find(item => item.id === id); if (!there) return;
  const route = '/api/book/' + hostId + '/progress';
  if ((Number(progress.updatedAt) || 0) > (Number(there.progress?.updatedAt) || 0)) await hostConn.bookCall('POST', route, progress);
  else if (typeof progress.read === 'boolean' && progress.read !== there.progress?.read) await hostConn.bookCall('POST', route, { read: progress.read });
}
// ---- A downloaded copy and the host's book, kept in step (copy-sync.cjs decides; this does). Run whenever the connection is made or the host's list changes, and soon after
// anything of a downloaded book changes here while the host is connected: the page, layout and text font and size go to the side that read last, the annotations of a
// text book are made one list on both sides, and the pen copy written here is sent to the host, which writes it over the one it has.
const copySync = require('./copy-sync.cjs');
let copySyncTimer = null, copySyncRunning = null, copySyncAgain = false;
// The downloaded book (of the connected host) a book belongs to: the book itself, or the original of a marked up copy of it; null for any other book.
function downloadedOriginalOf(book) {
  let item = book, hops = 0;
  while (item && hops++ < 8) { if (copyOfThisHost(item)) return item; if (!item.markedUpFrom) return null; item = catalog.find(other => other.path === item.markedUpFrom); }
  return null;
}
// The Lexicon of this computer's profile and the one of the library it is connected to are kept in step (1.9.70): the state of this side goes to the host, the merged state comes back (lexicon.cjs merge). It happens when the
// connection is made, when the host's library changes, every tick of the connection, and soon after a word is saved or taken out here. A host older than this has no such route: its answer is simply not 200.
let lexiconSyncTimer = null, lexiconSyncRunning = null, lexiconSyncAgain = false;
function lexiconChanged() { libraryRevision++; scheduleLexiconSync(900); }
function scheduleLexiconSync(delay = 500) { clearTimeout(lexiconSyncTimer); lexiconSyncTimer = setTimeout(() => { lexiconSyncTimer = null; syncLexiconWithHost().catch(error => console.warn('The Lexicon could not be kept in step with the host:', error?.message || error)); }, delay); lexiconSyncTimer.unref?.(); }
async function syncLexiconWithHost() {
  if (hostConn.publicState().status !== 'connected') return false;
  if (lexiconSyncRunning) { lexiconSyncAgain = true; return lexiconSyncRunning; }
  lexiconSyncRunning = (async () => {
    try {
      do {
        lexiconSyncAgain = false; const profile = homeProfile;
        const reply = await hostConn.profileCall('POST', '/api/lexicon/sync', lexicon.state(profile), { 'X-Leaf-Profile': profile, 'X-Leaf-Profile-Name': encodeURIComponent(profileName(profile)) });
        if (reply.status === 200 && reply.json && Array.isArray(reply.json.entries)) { const merged = lexicon.merge(profile, reply.json); if (merged.error) console.warn('[lexicon] ' + merged.error); }
      } while (lexiconSyncAgain);
    } finally { lexiconSyncRunning = null; }
    return true;
  })();
  return lexiconSyncRunning;
}
// Something of a book changed here: if it is a downloaded book (or a copy of one) and the host is connected, the host hears of it soon.
function noteCopyChange(book, req) { if (req && !localRequest(req)) return; if (!downloadedOriginalOf(book) || hostConn.publicState().status !== 'connected') return; scheduleCopySync(1500); }
function scheduleCopySync(delay = 500) { clearTimeout(copySyncTimer); copySyncTimer = setTimeout(() => { copySyncTimer = null; syncDownloadedCopies().catch(error => console.warn('Downloaded copies could not be kept in step with the host:', error)); }, delay); copySyncTimer.unref?.(); }
// The book of this computer that stands for a downloaded book: the last of its marked up copies when it has any (the copy is the one read), else the book itself; and the whole line.
function localStandIn(original) { return markedUpStandIn(original); }
function copyFamily(original) { const family = [original]; for (let i = 0; i < family.length && family.length < 64; i++) for (const file of Array.isArray(family[i].markedUpCopies) ? family[i].markedUpCopies : []) { const copy = catalog.find(item => item.path === file); if (copy && !family.includes(copy)) family.push(copy); } return family; }
async function syncDownloadedCopies() {
  while (profileSpan) await profileSpan.done;   // (not while another profile holds the catalog)
  if (copySyncRunning) { copySyncAgain = true; return copySyncRunning; }
  copySyncRunning = (async () => {
    let changedHere = false;
    for (const original of catalog.filter(book => copyOfThisHost(book) && fileMayExist(book.path))) {
      if (hostConn.publicState().status !== 'connected') break;
      const hostId = original.downloadedFrom.id; let host = copySync.hostBookFor(hostConn.list(), hostId); if (!host) continue;
      // Where the host keeps the book now (it may have been moved, and a copy downloaded before this was kept has not got it yet): the download stays in that folder.
      if (typeof host.folder === 'string' && host.folder && original.downloadedFrom.folder !== host.folder) { original.downloadedFrom = { ...original.downloadedFrom, folder: host.folder }; changedHere = true; }
      const mine = localStandIn(original), family = copyFamily(original);
      try {
        // The host's book as it is now (its list may be minutes old, and a change of page or layout does not change its list), and the copy that stands in for it there.
        const fresh = await hostConn.bookCall('GET', '/api/book/' + host.hostId);
        const hostOriginal = fresh.status === 200 && fresh.json?.hostId ? fresh.json : null;
        if (hostOriginal) { host = fresh.json; if (host.shownAs && host.shownAs !== host.hostId) { const shown = await hostConn.bookCall('GET', '/api/book/' + host.shownAs); if (shown.status === 200 && shown.json?.hostId) host = shown.json; } }
        const route = kind => '/api/book/' + host.hostId + '/' + kind;
        // Manga or not (2.0.14): as the host has the book (its own word first, else that of the copy that stands in for it there).
        const hostManga = [hostOriginal && hostOriginal.manga, host.manga].find(value => value === 'yes' || value === 'no');
        if (copySync.mangaAction(original, hostManga) === 'pull') { for (const member of family) { member.manga = hostManga; member.mangaFromHost = hostManga; if (!member.layoutSet) member.layout = layoutFor(member); } changedHere = true; }
        // The page: the side that read last.
        const page = copySync.progressAction(mine, host);
        if (page === 'push') { const reply = await hostConn.bookCall('POST', route('progress'), { ...mine.progress }); if (reply.status === 200 && reply.json?.progress) { for (const member of family) if (member === mine || copySync.isTextFormat(member.format)) { member.progress = { ...reply.json.progress }; member.status = readState.readStatus(member.progress); } changedHere = true; } }
        else if (page === 'pull') { for (const member of family) if (member === mine || copySync.isTextFormat(member.format)) { member.progress = { ...host.progress }; member.status = readState.readStatus(member.progress); } changedHere = true; }
        // When it was last opened (Home's "recently opened" row and Reading now go by it): the later time wins on both sides, so a book read here while the host was away is the host's most recent one when it is back.
        const opened = copySync.openedAction(mine, host);
        if (opened === 'push') { const sent = Number(mine.lastOpenedAt), reply = await hostConn.bookCall('POST', route('open'), { at: sent }); if (reply.status === 200 && reply.json) { const told = Number(reply.json.lastOpenedAt) || 0, stamp = Number(mine.lastOpenedAt) !== sent ? Math.max(Number(mine.lastOpenedAt) || 0, told) : (told || sent); for (const member of family) member.lastOpenedAt = stamp; changedHere = true; } }   // (the host's answer is the time it has now: a clock that runs more than ten minutes ahead is held back there, and is not sent again every round)
        else if (opened === 'pull') { for (const member of family) member.lastOpenedAt = Number(host.lastOpenedAt); changedHere = true; }
        // The page layout.
        const layout = copySync.layoutAction(mine, host);
        if (layout === 'push') { const reply = await hostConn.bookCall('PUT', route('layout'), { layout: mine.layout }); if (reply.status === 200 && Number(reply.json?.layoutAt)) { mine.layoutAt = Number(reply.json.layoutAt); changedHere = true; } }
        else if (layout === 'pull' && readingLayouts.has(host.layout)) { mine.layout = host.layout; mine.layoutSet = true; mine.layoutAt = Number(host.layoutAt) || Date.now(); changedHere = true; }
        // The colouring of a black-and-white book (the paintbrush): the side that chose last.
        const paint = copySync.colorizeAction(mine, host);
        if (paint === 'push') { const reply = await hostConn.bookCall('PUT', route('colorize'), { colorize: mine.colorize, at: Number(mine.colorizeAt) || Date.now() }); if (reply.status === 200 && reply.json && typeof reply.json.colorize === 'boolean') { const stamp = Number(reply.json.colorizeAt) || Number(mine.colorizeAt) || Date.now(); for (const member of family) { member.colorize = Boolean(mine.colorize); member.colorizeAt = stamp; } changedHere = true; } }
        else if (paint === 'pull') { for (const member of family) { member.colorize = Boolean(host.colorize); member.colorizeAt = Number(host.colorizeAt) || 0; } changedHere = true; }
        // The text font and size.
        const text = copySync.textAction(mine, host);
        if (text === 'push') { const reply = await hostConn.bookCall('PUT', route('text'), { font: mine.text.font, size: mine.text.size }); if (reply.status === 200 && reply.json?.text) { for (const member of family) member.text = { ...reply.json.text }; changedHere = true; } }
        else if (text === 'pull') { for (const member of family) member.text = { ...host.text }; changedHere = true; }
        // The heart (a host that keeps one for each profile): the side that gave or took it back last; the copies of the book have the same heart.
        if (hostConn.supportsFavorites()) {
          const heart = copySync.favoriteAction(mine, host);
          if (heart === 'push') { const reply = await hostConn.bookCall('POST', route('favorite'), { favorite: Boolean(mine.favorite), at: Number(mine.favoriteAt) || Date.now() }); if (reply.status === 200 && reply.json) { const stamp = Number(reply.json.favoriteAt) || Number(mine.favoriteAt) || Date.now(); for (const member of family) { member.favorite = Boolean(mine.favorite); member.favoriteAt = stamp; } changedHere = true; } }
          else if (heart === 'pull') { for (const member of family) { member.favorite = Boolean(host.favorite); member.favoriteAt = Number(host.favoriteAt) || 0; } changedHere = true; }
        }
        // The annotations of a text book: one list on both sides.
        const notes = copySync.annotationsAction(mine, host);
        if (notes) {
          if (notes.pull) { mine.annotations = annotationCopies.sanitizeAnnotations(notes.merged).map(item => ({ ...item })); try { await keepAnnotationCopies(mine); } catch (error) { console.warn('The annotated copy of ' + mine.filename + ' could not be kept:', error); } changedHere = true; }
          if (notes.push) { const sent = await hostConn.bookCall('PUT', route('annotations'), { annotations: annotationCopies.sanitizeAnnotations(notes.merged) }); if (sent.status >= 400) console.warn('The host did not take the annotations of ' + mine.filename + ' (' + sent.status + ')'); }
        }
        // The details of the book and its cover choice (title, author, description, the cover picked in the editor...): the side that changed them last gives them to the other (and to every copy of the book, of every profile).
        if (hostOriginal && original.id) {
          const details = original.metaLinked ? bookMetadata.metadataAction(original, hostOriginal) : 'pull';
          if (details === 'pull') { if (await pullMetadata(original, hostOriginal)) changedHere = true; }
          else if (details === 'push') { if (await pushMetadata(original, hostId)) changedHere = true; }
          else if (original.metaCoverPending && bookMetadata.hasCoverChoice(hostOriginal) && await pullMetadata(original, hostOriginal, { pictureOnly: true })) changedHere = true;
        }
        // The pen copy of a PDF or a picture (the last of the line, which carries every marking): sent whole, over the host's copy.
        const copy = mine;
        if (copy !== original && !copySync.isTextFormat(copy.format) && fileMayExist(copy.path)) {
          let mtime = 0; try { mtime = (await fsp.stat(copy.path)).mtimeMs; } catch {}
          if (copySync.penCopyAction(mtime, copy.hostSyncedMtime, host.standsFor === hostId ? host : null) === 'push') {
            const extension = path.extname(copy.path).slice(1).toLowerCase(), reply = await hostConn.uploadFile(copy.path, '/api/book/' + hostId + '/annotated?replace=1' + (extension && extension !== 'pdf' ? '&ext=' + extension : ''), extension === 'pdf' ? 'application/pdf' : 'application/octet-stream');
            if (reply.status === 200 && reply.json?.ok) { copy.hostSyncedMtime = mtime; changedHere = true; }
            else console.warn('The host did not take the marked up copy of ' + copy.filename + ':', reply.json?.error || reply.status);
          }
        }
      } catch (error) { if (error?.kind === 'unreachable') break; console.warn('The downloaded copy of ' + original.filename + ' could not be kept in step with the host:', error?.message || error); }
    }
    if (changedHere) { persist(false); notifyLibraryChanged(); }   // (the host's answers have already been noted in its list; a copy it took shows up with its next list)
  })().finally(() => { copySyncRunning = null; if (copySyncAgain) { copySyncAgain = false; scheduleCopySync(1000); } });
  return copySyncRunning;
}
// (2.0.1) The marked up copy of a book that is read from the shared library (pen markings, turned pages, a turned picture) is kept on THIS computer: a file in the
// "Downloaded from <host>" folder of the first library folder, taken into the library the way a downloaded book is (it stands in for the streamed book, with its details, page, heart and
// collections; "Remove Local Copy" brings the streamed book back). Until 2.0.1 the copy was sent to the host and kept beside the host's book.
async function keepHostMarkedUpCopy(clientId, bytes, pictureExtension) {
  const hostBook = hostConn.list().find(item => item.id === clientId);
  if (!hostBook) return { ok: false, status: 409, error: 'This book belongs to a shared library that is not connected right now.' };
  const isPicture = ['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF'].includes(hostBook.format), pictureTypes = { jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] };
  if (hostBook.format !== 'PDF' && !isPicture) return { ok: false, status: 400, error: 'Markings can only be saved for PDF books and pictures.' };
  if (hostBook.format === 'PDF') { if (!Buffer.isBuffer(bytes) || bytes.length < 64 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: false, status: 400, error: 'The markings did not arrive as a PDF.' }; }
  else if (!pictureTypes[pictureExtension] || !Buffer.isBuffer(bytes) || bytes.length < 16 || !pictureTypes[pictureExtension].every((value, index) => bytes[index] === value)) return { ok: false, status: 400, error: 'The turned picture did not arrive as a picture.' };
  const folder = libraryPaths.find(item => { try { return fs.statSync(item).isDirectory(); } catch { return false; } });
  if (!folder) return { ok: false, status: 409, error: 'Add a library folder first (Settings > Library), so Leaf has a place on this computer to keep the copy.' };
  const hostName = hostConn.publicState().name || 'a shared library', hostFile = String(hostBook.filename || ''), extension = hostBook.format === 'PDF' ? '.pdf' : '.' + pictureExtension;
  const stem = safeName(path.basename(hostFile || String(hostBook.title || 'book'), path.extname(hostFile)), 'book', 150), dir = path.join(folder, safeName('Downloaded from ' + hostName, 'Downloaded books', 80));
  const nameFor = count => path.join(dir, markedUp.markedUpCopyName(stem + extension, count));
  let temp = '', target = '', n = 1;
  try {
    await fsp.mkdir(dir, { recursive: true });
    try { const space = await fsp.statfs(dir); if (Number(space.bavail) * Number(space.bsize) < bytes.length + 64 * 1024 * 1024) return { ok: false, status: 507, error: 'There is not enough free space on this computer for the marked up copy (' + Math.ceil(bytes.length / 1048576) + ' MB).' }; } catch {}
    while (fs.existsSync(nameFor(n)) && n < 1000) n++;
    if (fs.existsSync(nameFor(n))) return { ok: false, status: 409, error: 'There are already too many marked up copies of this book in its folder.' };
    temp = nameFor(n) + '.' + crypto.randomBytes(4).toString('hex') + '.saving';
    await fsp.writeFile(temp, bytes);
    for (;;) {   /* (linking is atomic and fails when the name has been taken meanwhile: a rename would overwrite) */
      target = nameFor(n);
      try { await fsp.link(temp, target); break; }
      catch (error) {
        if (error.code === 'EEXIST' && n < 1000) { n++; continue; }
        if (error.code !== 'EEXIST' && !fs.existsSync(target)) { await fsp.rename(temp, target); temp = ''; break; }
        throw error;
      }
    }
    if (temp) await fsp.rm(temp, { force: true }).catch(() => {}); temp = '';
  } catch (error) { if (temp) await fsp.rm(temp, { force: true }).catch(() => {}); return { ok: false, status: 500, error: 'The copy could not be written: ' + (error?.message || 'unknown error') + '.' }; }
  const copyId = idFor(target); excludedBookIds.delete(copyId);
  try {
    const record = markedUp.downloadedCopyRecord({ ...hostBook, favorite: hostConn.supportsFavorites() ? Boolean(hostBook.favorite) : remoteFavorites.has(hostBook.hostId) }, target, hostName); bookMetadata.applyPack(record, bookMetadata.sanitizePack(hostBook), 0); record.metaLinked = true; record.metaCoverPending = bookMetadata.hasCoverChoice(record); pendingCopies.set(target, record); catalog.push(record);
    userCollectionsModel.copyMembership(userCollections, clientId, copyId);
    persist(); await scanLibrary();
    if (!catalog.some(item => item.path === target)) throw new Error('The library did not list the copy.');
  } catch (error) { const at = catalog.findIndex(item => item.path === target && !item.id); pendingCopies.delete(target); if (at >= 0) catalog.splice(at, 1); console.error('A marked up copy was written, but the library could not be updated:', error); return { ok: false, status: 500, error: 'The copy was saved as ' + target + ', but the library could not be updated: ' + (error?.message || 'unknown error') + '.' }; }
  return { ok: true, id: copyId, name: path.basename(target), folder: dir };
}
async function downloadHostBook(clientId, report = () => {}, options = {}) {
  if (!hostConn.list().some(item => item.id === clientId)) return { ok: false, error: 'This book belongs to a shared library that is not connected right now.' };
  // The copy starts with what the host says about the book now (its page and read mark may have moved since this computer last fetched the list); a host that does not answer in time is taken as it was.
  if (!options.quiet) { try { await Promise.race([hostConn.refresh(), new Promise(resolve => { const timer = setTimeout(resolve, 8000); timer.unref?.(); })]); } catch {} }   // (quiet, 1.9.16: Download all books does not fetch the host's whole list again for every book)
  const hostBook = hostConn.list().find(item => item.id === clientId);
  if (!hostBook) return { ok: false, error: 'This book belongs to a shared library that is not connected right now.' };
  if (hostBook.audio?.tracks) return { ok: false, error: 'An audiobook made of several files cannot be downloaded yet. It can be listened to from the shared library.' };
  const already = catalog.find(item => copyOfThisHost(item) && item.downloadedFrom.id === hostBook.hostId && fileMayExist(item.path));
  if (already) return { ok: true, already: true, id: already.id, folder: path.dirname(already.path), ...(options.quiet ? {} : { library: libraryReply(true) }) };
  if (downloadsRunning.has(clientId)) return { ok: false, error: 'This book is already being downloaded.' };
  const root = libraryPaths.find(item => { try { return fs.statSync(item).isDirectory(); } catch { return false; } });
  if (!root) return { ok: false, error: 'Add a library folder first (Settings > Library), so Leaf has a place on this computer to keep the copy.' };
  downloadsRunning.add(clientId);
  let part = '', target = '';
  try {
    const hostFile = String(hostBook.filename || ''), extension = (path.extname(hostFile) || '.' + String(hostBook.format || '')).toLowerCase();
    if (!supported.has(extension)) return { ok: false, error: 'A file of this kind (' + extension + ') cannot be kept in the library.' };
    const hostName = hostConn.publicState().name || 'a shared library', stem = safeName(path.basename(hostFile || String(hostBook.title || 'book'), path.extname(hostFile)), 'book', 150);
    const dir = path.join(root, safeName('Downloaded from ' + hostName, 'Downloaded books', 80));
    await fsp.mkdir(dir, { recursive: true });
    const expected = Number(hostBook.bytes) || 0;
    try { const space = await fsp.statfs(dir); if (expected && Number(space.bavail) * Number(space.bsize) < expected + 64 * 1024 * 1024) return { ok: false, error: 'There is not enough free space on this computer for this book (' + Math.ceil(expected / 1048576) + ' MB).' }; } catch {}
    let n = 1; const nameFor = count => path.join(dir, stem + (count > 1 ? ' (' + count + ')' : '') + extension);
    while (fs.existsSync(nameFor(n)) && n < 1000) n++;
    if (fs.existsSync(nameFor(n))) return { ok: false, error: 'There are too many files with this name in the folder.' };
    part = nameFor(n) + '.' + crypto.randomBytes(4).toString('hex') + '.part';
    await hostConn.downloadTo('/api/book/' + hostBook.hostId + '/file', part, { onProgress: report, expected, signal: options.signal });
    // Linking is atomic and fails when the name has been taken meanwhile (a rename would overwrite).
    for (;;) {
      target = nameFor(n);
      try { await fsp.link(part, target); break; }
      catch (error) {
        if (error.code === 'EEXIST' && n < 1000) { n++; continue; }
        if (error.code !== 'EEXIST' && !fs.existsSync(target)) { await fsp.rename(part, target); part = ''; break; }   // (a drive or a share that cannot link: the file is moved)
        throw error;
      }
    }
    if (part) await fsp.rm(part, { force: true }).catch(() => {}); part = '';   // (the copy is there already: a temporary file that cannot be removed now is swept later)
    const copyId = idFor(target); excludedBookIds.delete(copyId);
    try {
      const record = markedUp.downloadedCopyRecord({ ...hostBook, favorite: hostConn.supportsFavorites() ? Boolean(hostBook.favorite) : remoteFavorites.has(hostBook.hostId) }, target, hostName); bookMetadata.applyPack(record, bookMetadata.sanitizePack(hostBook), 0); record.metaLinked = true; record.metaCoverPending = bookMetadata.hasCoverChoice(record); pendingCopies.set(target, record); catalog.push(record);
      userCollectionsModel.copyMembership(userCollections, clientId, copyId);
      persist(); await scanLibrary();
      if (!catalog.some(item => item.path === target)) throw new Error('The library did not list the copy.');
    } catch (error) { const at = catalog.findIndex(item => item.path === target && !item.id); pendingCopies.delete(target); if (at >= 0) catalog.splice(at, 1); console.error('A downloaded copy was written, but the library could not be updated:', error); return { ok: false, error: 'The book was saved as ' + target + ', but the library could not be updated: ' + (error?.message || 'unknown error') + '.' }; }
    return { ok: true, id: copyId, name: path.basename(target), folder: dir, ...(options.quiet ? {} : { library: libraryReply(true) }) };
  } catch (error) {
    if (part) await fsp.rm(part, { force: true }).catch(() => {});
    if (error?.kind === 'cancelled') return { ok: false, cancelled: true, error: 'The download was stopped.' };
    return { ok: false, error: error?.kind === 'unreachable' ? 'The shared library cannot be reached right now.' : (error?.message || 'The book could not be downloaded.') };
  } finally { downloadsRunning.delete(clientId); }
}
// "Remove local copy": the copies go to the Recycle Bin (never deleted outright), the original gets back the page, favourite and status the copy had, and
// it shows in the library again. Only files this app recorded or recognised as copies are ever touched, never a path sent by a caller.
// A marked up copy that has just been written is recorded: it takes the original's details and reading state, the original keeps the copy's path, and the library is scanned to take it in.
async function registerMarkedUpCopy(b, target) {
  try {
    const original = catalog.find(x => x.id === b.id) || b; // a scan may have replaced the object while the file was being written
    const copyId = idFor(target); excludedBookIds.delete(copyId); copyOwners[profilesModel.ownerKey(target)] = activeProfile;   // (a copy belongs to the profile that made it)
    original.markedUpCopies = [...new Set([...(Array.isArray(original.markedUpCopies) ? original.markedUpCopies : []), target])];
    try { if (fs.existsSync(coverPathFor(original.id))) await fsp.copyFile(coverPathFor(original.id), coverPathFor(copyId)); } catch {} // the same cover, custom or not
    const record = markedUp.copyRecord(original, target); bookMetadata.applyPack(record, bookMetadata.packOf(original), original.metadataAt); catalog.push(record); userCollectionsModel.copyMembership(userCollections, original.id, copyId);
    try { persist(); await scanLibrary(); }
    catch (error) { const at = catalog.findIndex(x => x.path === target && !x.id); if (at >= 0) catalog.splice(at, 1); throw error; }
    return true;
  } catch (error) { console.error('A marked up copy was written, but the library could not be updated:', error); return false; }
}
// A new file beside `original` with the name `name(n)` gives for the first n whose name is free, filled by `write(temp)`, which writes the whole file at the temporary path given; the path of the new file.
async function writeBesideOriginal(original, name, write) {
  const dir = path.dirname(original.path); let target = '', n = 1;
  do { target = path.join(dir, name(n)); n++; } while (fs.existsSync(target) && n < 1000);
  if (fs.existsSync(target)) throw new Error('There are already too many marked up copies of this book in its folder.');
  const temp = target + '.' + crypto.randomBytes(4).toString('hex') + '.saving';
  try {
    await write(temp);
    // Linking is atomic and fails when the name is taken: two copies that arrive together get two names (a rename would let the second overwrite the first). A drive that cannot link renames instead.
    for (;;) {
      try { await fsp.link(temp, target); break; }
      catch (error) {
        if (error.code === 'EEXIST' && n < 1000) { target = path.join(dir, name(n)); n++; continue; }
        if (['EPERM', 'ENOSYS', 'EXDEV', 'EMLINK', 'ENOTSUP'].includes(error.code) && !fs.existsSync(target)) { await fsp.rename(temp, target); break; }
        throw error;
      }
    }
    await fsp.rm(temp, { force: true });
  }
  catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); throw error; }
  return target;
}
// The annotations of a text book kept where they belong: on its record, on the records of its marked up copies (or of its original, when it is the copy), and in the copies' files.
// A book of the library that has no copy yet gets one written beside it as soon as it has an annotation. Returns the path of a copy written now, else null.
async function keepAnnotationCopies(book) {
  const isPdf = String(book.format || '').toUpperCase() === 'PDF' || audioFiles.isAudioFormat(book.format);   // (a PDF's annotations are kept as records and shared with its copies, but no file is written: its pen copy is a different kind of copy)
  if ((!annotationCopies.isTextFormat(book.format) && !isPdf) || book.loose) return null;   // (a book opened from outside the library has no card to stand in for, and gets no copy)
  const annotations = Array.isArray(book.annotations) ? book.annotations : [];
  const original = book.markedUpFrom ? catalog.find(item => item.path === book.markedUpFrom) || book : book;
  const copies = (Array.isArray(original.markedUpCopies) ? original.markedUpCopies : []).filter(file => fileMayExist(file));
  for (const member of [original, ...copies.map(file => catalog.find(item => item.path === file))]) if (member && member !== book) member.annotations = annotations.map(item => ({ ...item }));
  let created = null;
  if (isPdf) return null;
  if (!copies.length && annotations.length && original.path && fileMayExist(original.path)) {
    created = await writeBesideOriginal(original, n => markedUp.markedUpCopyName(path.basename(original.path), n, '', 'annotations'), temp => fsp.copyFile(original.path, temp));
    await annotationCopies.writeAnnotationsInto(created, annotations, AdmZip);
    await registerMarkedUpCopy(original, created);
    return created;
  }
  for (const file of copies) { try { await annotationCopies.writeAnnotationsInto(file, annotations, AdmZip); } catch (error) { console.warn('The annotations could not be written into ' + file + ':', error); } }
  return null;
}
// The page, status and time read of an annotated text book are the same on its original and its copies: the reader keeps the original open while its first copy is made,
// so what is read after that reaches the copy (which stands in for the original on the shelf) as well.
function shareReadingState(b) {
  if (!b || !annotationCopies.isTextFormat(b.format) || b.loose) return;
  const original = b.markedUpFrom ? catalog.find(item => item.path === b.markedUpFrom) : b;
  if (!original || !Array.isArray(original.markedUpCopies) || !original.markedUpCopies.length) return;
  const state = markedUp.readingStateOf(b); delete state.annotations;
  for (const member of [original, ...original.markedUpCopies.map(file => catalog.find(item => item.path === file))]) if (member && member !== b) Object.assign(member, state);
}
// "Delete All Local Copies" in the menu of a collection (2.0.13): of the books named, those this computer downloaded from a shared library go to the Recycle Bin, each with the marked up copies made from it.
// Only files of this computer: nothing is asked of the host, and a book that was not downloaded (a book of this computer's own library, with or without a marked up copy) is left alone.
async function removeDownloadedCopies(ids) {
  let removed = 0, failed = 0; const seen = new Set();
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 20000)) {
    const book = catalog.find(item => item.id === String(id)); if (!book) continue;
    const download = book.markedUpFrom ? markedUpRoot(book) : book; if (!download || !download.downloadedFrom || seen.has(download.id)) continue; seen.add(download.id);
    // (the marked up copies made from the download go first, then the download itself: removeLocalCopies takes one layer at a time)
    for (let turn = 0; turn < 3 && catalog.includes(download); turn++) { let result = null; try { result = await removeLocalCopies(download.id); } catch { result = null; } if (!result || !result.ok) break; }
    if (catalog.includes(download)) failed++; else removed++;
  }
  return { ok: true, removed, failed, library: libraryReply(true) };
}
async function removeLocalCopies(id) {
  const book = catalog.find(item => item.id === id); if (!book) return { ok: false, error: 'Book is no longer in the library.' };
  const files = (await localCopyFiles(book)).flatMap(file => annotationCopies.copyFiles(file));   // (a MOBI's or an FB2's copy has its annotations in a file beside it, which goes with it)
  if (!files.length) return { ok: false, gone: true, error: 'The marked up copy is no longer there. It may have been moved, renamed or deleted.' };
  const removed = [];
  for (const file of files) {
    try { await shell.trashItem(file); removed.push(file); }
    catch (error) { if (fileMayExist(file)) { if (!removed.length) return { ok: false, error: 'The copy could not be moved to the Recycle Bin: ' + (error?.message || 'unknown error') + '.' }; } else removed.push(file); }
  }
  for (const file of removed) {
    const copy = catalog.find(item => item.path === file);
    if (copy && copy.downloadedFrom) giveBackToHost(copy);
    const original = catalog.find(item => Array.isArray(item.markedUpCopies) && item.markedUpCopies.includes(file)) || (copy?.markedUpFrom ? catalog.find(item => item.path === copy.markedUpFrom) : null);
    if (original) { original.markedUpCopies = (original.markedUpCopies || []).filter(item => item !== file); if (!original.markedUpCopies.length) delete original.markedUpCopies; if (copy) Object.assign(original, markedUp.readingStateOf(copy)); }
    if (copy) { if (original) userCollectionsModel.copyMembership(userCollections, copy.id, original.id); userCollectionsModel.dropBook(userCollections, copy.id); catalog.splice(catalog.indexOf(copy), 1); try { fs.unlinkSync(coverPathFor(copy.id)); } catch {} }
  }
  persist();
  return { ok: true, removed: removed.length, library: libraryReply(true) };
}
// A marked up copy that was deleted outside Leaf (in Explorer, or by another program) leaves the library, and its original shows again with the page, favourite and
// status the copy had; an original that was deleted leaves its copy as an ordinary book. Checked at start-up and every few seconds: only the books that belong to a copy
// are looked at. Returns true when anything changed (the caller saves and tells the windows).
function reconcileMarkedUpCopies() {
  const signature = () => catalog.filter(b => b.markedUpCopies || b.markedUpFrom).map(b => b.path + '>' + (b.markedUpFrom || '') + '<' + (b.markedUpCopies || []).join('|')).join('\n');
  const before = signature(); let removed = false;
  for (let i = catalog.length - 1; i >= 0; i--) {
    const copy = catalog[i];
    if (copy.downloadedFrom && !fileMayExist(copy.path)) { const home = libraryPaths.find(item => isPathInside(item, copy.path)); if (!fileMayExist(home || path.dirname(copy.path))) continue; giveBackToHost(copy); userCollectionsModel.dropBook(userCollections, copy.id); catalog.splice(i, 1); removed = true; try { fs.unlinkSync(coverPathFor(copy.id)); } catch {} continue; }
    if (!copy.markedUpFrom || fileMayExist(copy.path)) continue;
    const original = catalog.find(item => item.path === copy.markedUpFrom);
    if (original) { Object.assign(original, markedUp.readingStateOf(copy)); userCollectionsModel.copyMembership(userCollections, copy.id, original.id); }
    userCollectionsModel.dropBook(userCollections, copy.id); catalog.splice(i, 1); removed = true;
    try { fs.unlinkSync(coverPathFor(copy.id)); } catch {}
  }
  markedUp.linkMarkedUpCopies(catalog, fileMayExist); markedUp.inheritManga(catalog, book => layoutFor(book));
  const joined = userCollectionsModel.syncFamilies(userCollections, catalog);
  return removed || joined || signature() !== before;
}
// A short number for the books as they are shown (which books, their sizes, dates, titles, folders and covers): two of them are alike when nothing that the window shows has changed.
function catalogFingerprint() { let hash = 5381; for (const book of catalog) { const part = book.id + '|' + book.bytes + '|' + book.modified + '|' + (book.coverGenerated ? 1 : 0) + '|' + book.title + '|' + book.author + '|' + book.folder; for (let at = 0; at < part.length; at++) hash = ((hash * 33) ^ part.charCodeAt(at)) >>> 0; } return catalog.length + ':' + hash.toString(16); }
// Tells the windows of this app that the library changed behind their back (they show it again).
function notifyLibraryChanged() {
  for (const win of BrowserWindow.getAllWindows()) { try { if (!win.isDestroyed() && origin && win.webContents.getURL().startsWith(origin)) { if (win.webContents.isLoadingMainFrame?.()) { notifyWhenLoaded(win); continue; } win.webContents.send('leaf:library-changed', libraryReply(true)); } } catch {} }
}
async function chooseLibrary() {
  const pick = await dialog.showOpenDialog({ title: 'Choose Your Books Folder', properties: ['openDirectory', 'createDirectory'] });
  if (pick.canceled || !pick.filePaths[0]) return null;
  libraryPaths = [pick.filePaths[0]]; libraryPath = libraryPaths[0]; libraryNames = {}; await scanLibrary(); return { ...libraryReply(true) };
}
async function pickLibraryFolder() {
  const pick = await dialog.showOpenDialog({ title: 'Add a Books Folder', properties: ['openDirectory'] });
  return pick.canceled || !pick.filePaths[0] ? null : pick.filePaths[0];
}
async function importBooks() {
  if (!libraryPath && !(await chooseLibrary())) return null;
  const pick = await dialog.showOpenDialog({ title: 'Add Books to Your Library', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Books', extensions: [...supported].map(extension => extension.slice(1)) }] });
  if (pick.canceled) return { ...libraryReply(true), added: 0 };
  // The file stays where it is and is read from there (1.9.49): it is not copied into a library folder. A file inside a library folder is that folder's book already; any other is remembered in addedFiles and scanned with the folders.
  let added = 0;
  for (const source of pick.filePaths) {
    const full = path.resolve(source); if (!supported.has(path.extname(full).toLowerCase())) continue;
    const wasOut = excludedBookIds.delete(idFor(full)), inside = libraryPaths.some(root => isPathInside(root, full)), known = addedFiles.some(file => samePath(file, full));
    if (!inside && !known) { addedFiles.push(full); added++; } else if (wasOut) added++;
  }
  await scanLibrary(); return { ...libraryReply(true), added };
}
// Byte-range access to book files for the reader, over IPC instead of HTTP. PDF.js opens a large PDF with
// hundreds of small reads scattered through the file (every page object is visited when the page tree is
// flat); each of those cost a browser network round trip when they went through the local web server.
// Handles stay open briefly between reads and close on their own when a book is left alone.
const { repairPdf, applyRepair } = require('./pdf-repair.cjs');
const uiSettings = require('./ui-settings.cjs');
let coverZoom = null, coverZoomAt = 0;   // where the slider for the size of the covers stands (null: never moved) and when it was put there, see ui-settings.cjs
const themeStore = require('./theme.cjs');
let theme = themeStore.sanitize(null);   // (the colours the person chose in Settings > Customization; nothing changed: the colours the app has always had; see theme.cjs)
const sharing = require('./sharing.cjs'), markedUp = require('./marked-up-copies.cjs'), annotationCopies = require('./annotation-copies.cjs'), readState = require('./read-state.cjs'), userCollectionsModel = require('./user-collections.cjs'), favoriteCollectionsModel = require('./favorite-collections.cjs'), { controllerFor, watchMinimumSize } = require('./window-span.cjs'), controlsHelp = require('./controls.cjs'), openFiles = require('./open-files.cjs'), textExport = require('./text-export.cjs');
const bookHandles = new Map(); const BOOK_HANDLE_IDLE_MS = 30000, MAX_RANGE_BYTES = 8 * 1024 * 1024;
async function bookHandle(id, known = null) {
  let entry = bookHandles.get(id);
  if (entry) { clearTimeout(entry.timer); }
  else {
    const book = known || bookById(id); if (!book) throw new Error('This book is no longer in the library.');   // (a book of another profile, a marked up copy, is known by the one who asked for it)
    const handle = await fsp.open(book.path, 'r'); const stat = await handle.stat();
    entry = { handle, size: stat.size, servedSize: stat.size, repair: null, timer: null };
    // A PDF with a broken cross-reference table is served with a corrected one (see pdf-repair.cjs).
    if (/\.pdf$/i.test(book.path)) {
      try { entry.repair = await repairPdf(handle, { path: book.path, size: stat.size, mtimeMs: stat.mtimeMs, cacheDir: path.join(app.getPath('userData'), 'pdf-repairs'), log: message => console.info('[' + path.basename(book.path) + '] ' + message) }); }
      catch (error) { console.warn('PDF check failed for ' + book.path + ':', error); }
      if (entry.repair) entry.servedSize = entry.repair.virtualSize;
    }
    bookHandles.set(id, entry);
  }
  entry.timer = setTimeout(() => { bookHandles.delete(id); entry.handle.close().catch(() => {}); }, BOOK_HANDLE_IDLE_MS);
  return entry;
}
// A PDF served over HTTP (large files, and readers on other computers) is the same repaired file that the IPC
// bridge serves, byte for byte: its size is the repaired size and every range is read through the repair.
async function sendPdfFile(req, res, book) {
  try {
    const entry = await bookHandle(book.id, book), total = entry.servedSize;
    res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Accept-Ranges', 'bytes');
    let start = 0, end = total - 1;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
    if (range && (range[1] || range[2])) {
      if (range[1]) { start = Number(range[1]); end = range[2] ? Math.min(total - 1, Number(range[2])) : total - 1; }
      else { start = Math.max(0, total - Number(range[2])); }
      if (!(start <= end) || start >= total) { res.setHeader('Content-Range', 'bytes */' + total); return res.status(416).end(); }
      res.status(206); res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + total);
    }
    res.setHeader('Content-Length', String(Math.max(0, end - start + 1)));
    if (req.method === 'HEAD' || end < start) return res.end();
    const PIECE = 1024 * 1024;
    for (let position = start; position <= end; position += PIECE) {
      if (res.destroyed || req.destroyed) return;
      const buffer = await readBookRange(book.id, position, Math.min(end + 1, position + PIECE));
      if (!res.write(buffer)) await new Promise(resolve => { res.once('drain', resolve); res.once('close', resolve); });
    }
    res.end();
  } catch (error) {
    console.error('Book file transfer failed:', error.message);
    if (!res.headersSent) res.status(error.code === 'ENOENT' ? 410 : 500).json({ error: 'Could not read this book file.' });
    else res.destroy();
  }
}
function closeBookHandles() { for (const [id, entry] of bookHandles) { clearTimeout(entry.timer); entry.handle.close().catch(() => {}); bookHandles.delete(id); } }
// The file of one book is let go of (it is about to be written over; Windows does not replace a file that is open).
async function closeBookHandle(id) { const entry = bookHandles.get(id); if (!entry) return; clearTimeout(entry.timer); bookHandles.delete(id); await entry.handle.close().catch(() => {}); }
// A file written over by a new one (`write(temp)` fills a file beside it): the new one is made first, so the old one is never half written. A file that something else still has open is tried again a few times.
async function replaceFile(file, write) {
  const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.saving';
  try {
    await write(temp);
    for (let attempt = 0; ; attempt++) {
      await closeBookHandle(idFor(file));
      try { await fsp.rename(temp, file); break; }
      catch (error) { if (attempt >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error; await new Promise(resolve => setTimeout(resolve, 250)); }
    }
  } catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); throw error; }
}
async function readBookRange(id, begin, end) {
  const entry = await bookHandle(id), start = Math.max(0, Math.floor(Number(begin) || 0)), stop = Math.min(entry.servedSize, Math.floor(Number(end) || 0));
  if (stop <= start) return new Uint8Array(0);
  if (stop - start > MAX_RANGE_BYTES) throw new Error('Requested range is too large.');
  const buffer = Buffer.alloc(stop - start), fileStop = Math.min(stop, entry.size);
  if (fileStop > start) await entry.handle.read(buffer, 0, fileStop - start, start);
  return applyRepair(entry.repair, buffer, start);
}

async function startServer() {
  const web = express(); web.set('case sensitive routing', true);
  web.use((_req, res, next) => { res.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp'); res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); next(); });
  web.use(loopbackHostGuard);
  web.use(noteClient); web.use(accessGate);
  web.use('/api/book/:id/metadata', express.json({ limit: '10mb' }));   // (the details and a cover picture)
  web.use('/api/pdf-tools/render', express.json({ limit: '24mb' }));   // (the text or the page that is printed to a PDF: Create PDF)
  web.use('/api/summary', express.json({ limit: '24mb' }));   // (the text of a whole chapter)
  web.use('/api/settings/theme', express.json({ limit: '64kb' }));   // (the colours of Settings > Customization)
  web.use(express.json({ limit: '2mb' }));
  // While another profile holds the catalog (a request from a computer connected to this one is being answered as its profile) every other request waits its turn.
  web.use(async (_req, _res, next) => { try { while (profileSpan) await profileSpan.done; } catch {} next(); });
  // Another computer that is connected to this one asks how the library is (cheap), to know when to fetch the list again.
  web.get('/api/remote/ping', (_req, res) => res.json({ ok: true, revision: libraryRevision, name: libraryDisplayName(), books: catalog.length, profileFavorites: true, lexicon: true }));   // (profileFavorites: this computer keeps a heart for each profile, and takes hearts from the computers connected to it)
  // What this computer's own window asks for about a book of the host it is connected to goes to that host (see host-connection.cjs); nothing else reaches it, and books never go the other way.
  const hostBookPath = /^\/api\/book\/(h[a-f0-9]{8,64})(?:\/([a-z-]+))?$/, hostBookMethods = { file: ['GET', 'HEAD'], cover: ['GET', 'HEAD'], 'rar-pages': ['GET', 'HEAD'], 'rar-page': ['GET', 'HEAD'], 'zip-pages': ['GET', 'HEAD'], 'zip-page': ['GET', 'HEAD'], open: ['POST'], progress: ['POST'], layout: ['PUT'], text: ['PUT'], 'page-count': ['PUT'], annotations: ['PUT'], 'read-time': ['POST'], annotated: ['POST'], finding: ['GET'], 'colorize-page': ['POST'], 'colorized-page': ['GET', 'POST'], colorize: ['PUT'], 'audio-info': ['GET'], 'audio-track': ['GET', 'HEAD'], 'color-twin': ['GET'] };
  // ---- What the host works out for this computer (1.8.84). The findings about a host book (the panels and balloons of its pages, its contents page and chapters, a PDF's
  // page numbering, the text for searching, whether it is black and white) and the colouring of its pages are asked of the host, which keeps or works them out
  // (findings.cjs there, its model here), and what comes is kept in this computer's downloaded folder (Settings > Library says how much, and empties it). When the
  // host cannot be reached, or is a Leaf from before this, the page is told so and does the work here, as it does for a book of this computer's own (a downloaded copy included).
  // A finding: from the downloaded folder, else from the host — asked again while the host says it is still at work, up to the page's `wait` — and kept here when it comes.
  async function hostFinding(req, res, clientId, hostId) {
    const kind = String(req.query.kind || ''), page = findingsModule.PAGE_KINDS.has(kind) ? String(req.query.page || '') : null;
    if (!findingsModule.KINDS.has(kind) || (page !== null && !page)) return res.status(400).json({ error: 'Say which finding is wanted, and of which page.' });
    const book = hostConn.list().find(item => item.id === clientId) || {};
    const kept = await downloaded.get(hostId, kind, page, book); if (kept) return res.json({ key: kept.key, value: kept.value, at: kept.at, downloaded: true });
    const deadline = Date.now() + Math.max(0, Math.min(10 * 60 * 1000, Number(req.query.wait) || 0)); let gone = false; res.on('close', () => { gone = true; });
    for (;;) {
      const wait = Math.max(0, Math.min(25000, deadline - Date.now()));
      const reply = await hostConn.bytesCall('GET', '/api/book/' + hostId + '/finding?kind=' + encodeURIComponent(kind) + (page !== null ? '&page=' + encodeURIComponent(page) : '') + '&wait=' + wait, null, null, { timeout: wait + 20000, deadline: wait + 40000, maxBytes: 64 * 1024 * 1024 });
      if (reply.status === 200 && reply.json && typeof reply.json.key === 'string' && 'value' in reply.json) { const record = await downloaded.put(reply.json.key, reply.json.value); return res.json({ key: reply.json.key, value: reply.json.value, at: record?.at || Date.now(), downloaded: false }); }
      if (reply.status === 202) { if (gone || Date.now() >= deadline) return res.status(202).json({ pending: true }); continue; }
      if (reply.status === 404 || reply.status === 405 || reply.status === 400) return res.status(404).json({ error: 'The host does not hand out findings (it needs a newer Leaf).' });
      return res.status(reply.status >= 400 ? reply.status : 502).json({ error: reply.json?.error || 'The host did not answer with the finding (' + reply.status + ').' });
    }
  }
  // A page coloured: the host's painting from the downloaded folder, else from the host (its model), kept here; when the host cannot (not reached, no model, an older Leaf), coloured here.
  async function hostColorizePage(req, res, clientId, hostId) {
    await new Promise((resolve, reject) => express.raw({ type: () => true, limit: '40mb' })(req, res, error => error ? reject(error) : resolve()));
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Send the page as a JPEG or PNG.' });
    const page = String(req.query.page || ''), kept = await downloaded.getBlob(hostId, 'colorized', page);
    if (kept) return res.type('image/png').send(kept);
    let painted = null, why = '';
    try {
      const reply = await hostConn.bytesCall('POST', '/api/book/' + hostId + '/colorize-page?page=' + encodeURIComponent(page), req.body, req.headers['content-type'] || 'image/jpeg', { timeout: 90000, deadline: 4 * 60 * 1000, maxBytes: 32 * 1024 * 1024 });
      if (reply.status === 200 && reply.buffer?.length) painted = reply.buffer; else why = 'the host answered ' + reply.status + (reply.json?.error ? ' (' + reply.json.error + ')' : '');
    } catch (error) { why = error?.message || String(error); }
    if (painted) { await downloaded.putBlob(hostId, 'colorized', page, painted); return res.type('image/png').send(painted); }
    console.warn('[colorizer] the host did not colour the page (' + why + '); colouring it here');
    try { const png = await colorizer.colorize(req.body, { book: clientId, page }); res.type('image/png').send(png); }
    catch (error) { const message = error?.message || 'The page could not be colored.'; res.status(colorizer.status().installed ? 500 : 409).json({ error: message }); }
  }
  // The details of a host's book, changed from here (1.9.40): they are kept on the host, as the pack of details that two computers already trade (POST /api/book/:id/metadata), under the time of this change; a computer that
  // downloaded the book gets them with its next sync. The answer is the book as the host has it now.
  async function sendHostDetails(clientId, hostId, fields, cover) {
    const pack = bookMetadata.sanitizePack(fields); if (!Object.keys(pack).length) return { status: 400, error: 'There is nothing to change.' };
    const known = hostConn.list().find(book => book.id === clientId), at = Math.max(Date.now(), (Number(known?.metadataAt) || 0) + 1);
    if (!pack.coverStamp && (pack.customCover !== undefined)) pack.coverStamp = at;
    const reply = await hostConn.bookCall('POST', '/api/book/' + hostId + '/metadata', { at, fields: pack, ...(cover ? { cover } : {}) });
    if (reply.status === 403) return { status: 403, error: 'The host computer does not take changes of details from other computers (it needs a newer Leaf).' };
    if (reply.status === 404) return { status: 404, error: 'This book is no longer in the shared library.' };
    if (reply.status !== 200 || !reply.json) return { status: reply.status >= 400 ? reply.status : 502, error: reply.json?.error || 'The host computer did not keep the changes.' };
    if (reply.json.applied !== true) return { status: 409, error: 'The host computer has newer details for this book. Close this window and open it again.' };
    const shown = await hostConn.bookCall('GET', '/api/book/' + hostId);
    return { status: 200, book: shown.json };
  }
  web.use(async (req, res, next) => {
    const match = hostBookPath.exec(req.path); if (!match) return next();
    if (!localRequest(req)) return res.sendStatus(404);
    const clientId = match[1], kind = match[2] || '', fail = (status, error) => { if (!res.headersSent) res.status(status).json({ error }); };
    if (match[2] === 'cover' && req.method === 'GET' && !hostConn.hasBook(clientId) && await hostCovers.serve(req, res, hostConn.shown().find(book => book.id === clientId), { diskOnly: true })) return;   // (the connection is still being made: the cover kept on this computer is shown)
    if (!hostConn.hasBook(clientId)) return fail(503, 'This book belongs to a shared library that is not connected right now.');
    const hostId = hostConn.hostIdOf(clientId), query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    try {
      if (!kind) {   // the book itself: only the star is this computer's to change
        if (req.method === 'PUT') {
          const keys = Object.keys(req.body || {}), details = keys.filter(key => key !== 'favorite');
          if (!keys.length || details.some(key => !['title', 'sortTitle', 'author', 'publisher', 'releaseDate', 'tagline', 'description', 'genres', 'authors', 'countries', 'collection', 'publication'].includes(key))) return fail(403, 'This book belongs to the shared library; its details can only be changed on the host computer.');
          if (details.length) {
            const sent = await sendHostDetails(clientId, hostId, Object.fromEntries(details.map(key => [key, req.body[key]])));
            if (sent.error) return fail(sent.status, sent.error);
            if (!keys.includes('favorite')) return res.json(sent.book);
          }
          if (hostConn.supportsFavorites()) {   // the host keeps a heart for each profile: this profile's heart is given there, and its answer is the book as it is now
            const reply = await hostConn.bookCall('POST', '/api/book/' + hostId + '/favorite', { favorite: req.body.favorite === true, at: Date.now() });
            if (reply.status === 200 && reply.json) return res.json(reply.json);
            return fail(reply.status >= 400 ? reply.status : 502, reply.json?.error || 'The shared library did not keep the heart.');
          }
          if (req.body.favorite === true) remoteFavorites.add(hostId); else remoteFavorites.delete(hostId);
          persist(false); hostConn.isFavoriteChanged(); return res.json(hostConn.list().find(book => book.id === clientId) || {});
        }
        return fail(403, 'This book belongs to the shared library; it can only be removed or changed on the host computer.');
      }
      if (kind === 'cover' && (req.method === 'PUT' || req.method === 'DELETE')) {   // (1.9.40) a cover chosen in the editor for a host's book goes to the host, or the choice is taken back there
        const picked = req.method === 'PUT', data = picked ? String(req.body?.data || '') : '';
        if (picked && !/^data:image\/(?:jpeg|png|webp|gif);base64,/.test(data)) return fail(400, 'Send the picture.');
        const sent = await sendHostDetails(clientId, hostId, { customCover: picked, metadataCover: false }, picked ? { data } : null);
        return sent.error ? fail(sent.status, sent.error) : res.json(sent.book);
      }
      if (!hostBookMethods[kind]) return fail(404, 'Not found.');
      if (!hostBookMethods[kind].includes(req.method)) return fail(405, 'Not allowed.');
      if (kind === 'cover' && req.method === 'GET' && await hostCovers.serve(req, res, hostConn.list().find(book => book.id === clientId))) return;
      if (kind === 'finding') return await hostFinding(req, res, clientId, hostId);
      if (kind === 'colorize-page') return await hostColorizePage(req, res, clientId, hostId);
      if (kind === 'colorized-page') {   // the coloured page as shown, kept in the downloaded folder with the host's painting (1.8.87)
        const page = String(req.query.page || '');
        if (req.method === 'GET') { const kept = await downloaded.getBlob(hostId, 'coloured', page, 'webp'); if (!kept) return fail(404, 'Not kept.'); res.type('image/webp'); return res.send(kept); }
        await new Promise((resolve, reject) => express.raw({ type: () => true, limit: '40mb' })(req, res, error => error ? reject(error) : resolve()));
        if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(400, 'Send the page.');
        return res.json({ ok: await downloaded.putBlob(hostId, 'coloured', page, req.body, 'webp') });
      }
      if (kind === 'file' || kind === 'cover' || kind === 'rar-pages' || kind === 'rar-page' || kind === 'zip-pages' || kind === 'zip-page' || kind === 'audio-info' || kind === 'audio-track') return await hostConn.pipe(req, res, '/api/book/' + hostId + '/' + kind + (kind === 'cover' || kind === 'rar-page' || kind === 'zip-page' || kind === 'audio-track' ? query : ''), { revalidate: kind === 'cover' });
      if (kind === 'color-twin' && req.method === 'GET') {   /* (2.0.4) the host says which book is the other face; that book is not in the host's list (a copy stands in for its original), so it is noted here for the reader to open */
        const reply = await hostConn.bookCall('GET', '/api/book/' + hostId + '/color-twin');
        if (reply.status !== 200 || !reply.json) return fail(404, reply.status === 404 && reply.json?.error ? reply.json.error : 'The host computer cannot show this book the other way (it needs Leaf 2.0.4 or newer).');
        const face = book => (book && typeof book === 'object' && typeof book.id === 'string' ? hostConn.noteHidden(book) || undefined : undefined);
        return res.json({ plain: face(reply.json.plain), colored: face(reply.json.colored) });
      }
      if (kind === 'annotated') {   /* (2.0.1) the marked up copy is kept on this computer (keepHostMarkedUpCopy); it was sent to the host before */
        await new Promise((resolve, reject) => express.raw({ type: () => true, limit: '1100mb' })(req, res, error => error ? reject(error) : resolve()));
        const kept = await keepHostMarkedUpCopy(clientId, req.body, String(req.query.ext || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5));
        if (!kept.ok) return fail(kept.status || 500, kept.error);
        return res.json({ ok: true, name: kept.name, id: kept.id, folder: kept.folder, library: libraryReply(true) });
      }
      const reply = await hostConn.bookCall(req.method, '/api/book/' + hostId + '/' + kind, req.body);
      return res.status(reply.status).json(reply.json ?? {});
    } catch (error) { return fail(error?.kind === 'unreachable' ? 502 : 500, error?.kind === 'unreachable' ? 'The shared library cannot be reached right now.' : (error?.message || 'The shared library did not answer.')); }
  });
  // ---- Profiles. A request from another computer is answered as the profile it names (see "Profiles" above): at once for what is answered at once, with the catalog held for the whole request for what writes files.
  const foreignProfile = req => { const id = requestProfile(req); return id && id !== activeProfile ? id : null; };
  const foreignSync = async (req, _res, next) => {
    try { if (!foreignProfile(req)) return next(); while (profileSpan) await profileSpan.done; const id = foreignProfile(req); if (!id) return next(); withProfile(id, () => next()); }
    catch (error) { next(error); }
  };
  const foreignSpan = async (req, res, next) => {
    try { const id = foreignProfile(req); if (!id) return next(); const finish = await enterProfileSpan(id); res.once('close', finish); res.once('finish', finish); spanContext.run(finish.span, () => next()); }
    catch (error) { next(error); }
  };
  for (const [method, route] of [['get', '/api/state'], ['get', '/api/book/:id'], ['post', '/api/book/:id/open'], ['post', '/api/book/:id/progress'], ['put', '/api/book/:id/layout'], ['put', '/api/book/:id/colorize'], ['put', '/api/book/:id/text'], ['post', '/api/book/:id/read-time'], ['post', '/api/book/:id/favorite']]) web[method](route, foreignSync);
  for (const route of ['/api/book/:id/annotations']) web.put(route, foreignSpan);
  const profileReply = () => ({ profiles: profilesModel.publicList(profiles), active: homeProfile });
  web.get('/api/profiles', (_req, res) => res.json(profileReply()));
  // A profile made by name (this computer) or made the way another computer has it (its id comes with it: asking again changes nothing).
  web.post('/api/profiles', (req, res) => {
    const local = localRequest(req), body = req.body || {};
    if (!local && !body.id) return res.status(403).json({ error: 'A profile is made by name on the computer itself.' });
    const made = profilesModel.add(profiles, { id: local ? '' : String(body.id).toLowerCase(), name: body.name, createdAt: local ? Date.now() : body.createdAt, renamedAt: local ? 0 : body.renamedAt }, { adopt: !local });
    if (made.error) return res.status(400).json({ error: made.error });
    if (!made.existed) { persist(false); remoteWrote(req); }
    res.json({ ...profileReply(), profile: made.profile });
  });
  web.put('/api/profiles/:id', async (req, res) => {
    const local = localRequest(req), result = profilesModel.rename(profiles, req.params.id, req.body?.name, local ? Date.now() : Number(req.body?.renamedAt) || 0, { force: local });
    if (result.error) return res.status(/not there/.test(result.error) ? 404 : 400).json({ error: result.error });
    if (result.changed) { persist(false); remoteWrote(req); if (local && hostConn.publicState().status === 'connected') hostConn.profileCall('PUT', '/api/profiles/' + result.profile.id, { name: result.profile.name, renamedAt: result.profile.renamedAt }).catch(() => {}); }
    res.json({ ...profileReply(), profile: result.profile });
  });
  web.post('/api/profiles/active', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'The profile is chosen on the computer itself.' });
    try { await switchProfile(String(req.body?.id || '')); res.json(libraryReply(true)); } catch (error) { res.status(400).json({ error: error.message }); }
  });
  web.delete('/api/profiles/:id', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'A profile is deleted on the computer itself.' });
    try { await deleteProfile(req.params.id); res.json(libraryReply(true)); } catch (error) { res.status(400).json({ error: error.message }); }
  });
  // The details of a book, and its cover picture when a cover was chosen, from a computer that downloaded the book and changed them after this computer did (the one that changed last wins), in one request: both are taken or neither.
  // What it sends is made safe first (see sanitizePack); a field it does not send stays as it is here. The details go to every copy of the book on this computer too, of every profile. The answer says what time the change is kept under.
  web.post('/api/book/:id/metadata', async (req, res) => {
    const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404);
    const body = req.body || {}, pack = bookMetadata.sanitizePack(body.fields), asked = Number(body.at) || 0, mine = Number(b.metadataAt) || 0;
    if (!(asked > 0) || !Object.keys(pack).length) return res.status(400).json({ error: 'The details and the time of the change are needed.' });
    const at = Math.min(asked, Date.now() + 10 * 60 * 1000);
    if (!(at > mine)) return res.json({ applied: false, metadataAt: mine });
    let image = null;
    if (body.cover) {
      const match = /^data:image\/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(body.cover.data || ''));
      image = match ? Buffer.from(match[1], 'base64') : null;
      if (!image || image.length > 5 * 1024 * 1024 || !bookMetadata.imageKind(image)) return res.status(400).json({ error: 'The cover picture is not a picture this library keeps.' });
    }
    try {
      const had = bookMetadata.hasCoverChoice(b), coverFile = coverPathFor(b.id);
      if (image) { await fsp.mkdir(path.dirname(coverFile), { recursive: true }); await fsp.writeFile(coverFile, image); b.coverGenerated = true; }
      bookMetadata.applyPack(b, pack, at);
      if (!image && had && !bookMetadata.hasCoverChoice(b)) { try { await fsp.unlink(coverFile); } catch {} b.coverGenerated = false; }
      await shareMetadata(b); persist(); remoteWrote(req); res.json({ applied: true, metadataAt: b.metadataAt });
    } catch (error) { res.status(500).json({ error: 'The details could not be kept: ' + (error?.message || 'unknown error') + '.' }); }
  });
  // One book, as the window sees it (another computer sees the remote shape): a client with a downloaded copy of it asks for it to keep the copy in step.
  web.get('/api/book/:id', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); res.json(localRequest(req) ? b : remoteBookShape(b)); });
  web.get('/api/whoami', (req, res) => res.json({ userName: localRequest(req) ? userName() : '' }));   // (the name annotations are made under)
  web.get('/api/state', async (req, res) => { const local = localRequest(req); if (local) { try { await hostConn.previewSettled(); } catch {} lastLocalState = Date.now(); } res.json({ ...libraryReply(local), networkEnabled, networkLocalOnly, networkUrls: local && networkEnabled ? networkUrls() : [], networkPin: local ? networkPin : undefined, userName: local ? userName() : undefined }); if (local) pageServedDone(); });
  web.post('/api/remote/login', (req, res) => {
    if (!networkEnabled) return res.status(403).json({ error: 'Sharing is turned off on the host computer.' });
    const address = req.socket.remoteAddress, hold = pinLimiter.check(address);
    if (!hold.allowed) { res.set('Retry-After', String(Math.ceil(hold.retryAfterMs / 1000))); return res.status(429).json({ error: 'Too many wrong PINs were tried' + (hold.why === 'host' ? ' on the host computer' : ' from this computer') + '. Try again in ' + pairingPin.waitText(hold.retryAfterMs) + '.' }); }
    if (!pairingPin.matches(req.body?.pin, [networkPin, networkLegacyPin])) { pinLimiter.fail(address); return res.status(401).json({ error: 'That PIN did not match. Enter the current 4-digit pairing PIN shown in Settings > Sharing on the host computer.' }); }
    pinLimiter.succeed(address);
    noteClientAddress(req.socket.remoteAddress, Date.now(), req.headers.host);
    res.setHeader('Set-Cookie', 'leaf_session=' + encodeURIComponent(networkSession) + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000');
    res.json({ ok: true });
  });
  web.put('/api/settings/network', (req, res) => {
    // One setting: sharing on/off ("enabled"), true or false only. Whether the library also goes out to the internet is not a setting: Leaf keeps to the home network while a computer on it is connected (applyAutoNetwork).
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on the computer that shares the library.' });
    const body = req.body || {};
    for (const key of ['enabled']) if (body[key] !== undefined && typeof body[key] !== 'boolean') return res.status(400).json({ error: 'Send true or false for ' + key + '.' });
    const wasEnabled = networkEnabled;
    if (body.enabled !== undefined) networkEnabled = body.enabled;
    persist();
    res.on('finish', () => {
      setTimeout(rebindNetworkServer, 100);
      if (!networkEnabled) { stopSharing(); return; }
      if (!wasEnabled) startSharing({ askFirewall: true }); else establishInternetAccess();
    });
    res.json({ networkEnabled, networkLocalOnly, networkUrls: networkEnabled ? networkUrls() : [], networkPin });
  });
  web.put('/api/settings/library', async (req, res) => {
    const requested = Array.isArray(req.body?.libraryPaths) ? [...new Set(req.body.libraryPaths.filter(item => typeof item === 'string').map(item => path.resolve(item)))] : null;
    if (!requested) return res.status(400).json({ error: 'Choose one or more library folders.' });
    const nextDefaultLayout = req.body?.defaultReadingLayout === undefined ? defaultReadingLayout : req.body.defaultReadingLayout;
    if (!defaultLayoutChoices.has(nextDefaultLayout) || nextDefaultLayout.startsWith('manga')) return res.status(400).json({ error: 'Choose a supported default reading orientation.' });
    const nextMangaLayout = req.body?.defaultMangaLayout === undefined ? defaultMangaLayout : req.body.defaultMangaLayout;
    if (!defaultLayoutChoices.has(nextMangaLayout) || !nextMangaLayout.startsWith('manga')) return res.status(400).json({ error: 'Choose a supported default reading orientation for Manga books.' });
    for (const root of requested) { try { if (!(await fsp.stat(root)).isDirectory()) return res.status(400).json({ error: 'A selected library folder is unavailable: ' + root }); } catch { return res.status(400).json({ error: 'A selected library folder is unavailable: ' + root }); } }
    for (let i = 0; i < requested.length; i++) for (let j = i + 1; j < requested.length; j++) if (isPathInside(requested[i], requested[j]) || isPathInside(requested[j], requested[i])) return res.status(400).json({ error: 'A folder is already included by another selected folder.' });
    let names = Object.fromEntries(Object.entries(libraryNames).filter(([root]) => requested.some(item => path.resolve(item).toLowerCase() === path.resolve(root).toLowerCase())));
    if (req.body?.libraryNames && typeof req.body.libraryNames === 'object' && !Array.isArray(req.body.libraryNames)) {
      names = {};
      for (const root of requested) {
        const key = Object.keys(req.body.libraryNames).find(item => path.resolve(item).toLowerCase() === root.toLowerCase());
        const value = key === undefined ? '' : req.body.libraryNames[key];
        if (typeof value !== 'string' || (value.trim() && !validDisplayName(value))) return res.status(400).json({ error: 'Library names must be 1–80 characters and cannot contain slashes.' });
        if (value.trim()) names[root] = value.trim();
      }
    }
    const labels = libraryFolderNameMap(requested, names), folded = Object.values(labels).map(value => value.toLocaleLowerCase());
    if (new Set(folded).size !== folded.length) return res.status(400).json({ error: 'Library names must be unique.' });
    for (const oldRoot of libraryPaths) {
      if (requested.some(root => samePath(root, oldRoot))) continue;
      const key = path.resolve(oldRoot).toLowerCase(), cached = deletedLibraryCaches[key] || { root: oldRoot, bookIds: [], folderCoverIds: [] };
      cached.bookIds = [...new Set([...(cached.bookIds || []), ...catalog.filter(book => isPathInside(oldRoot, book.path)).map(book => book.id)])];
      cached.folderCoverIds = [...new Set([...(cached.folderCoverIds || []), ...Object.entries(folderCovers).filter(([folder]) => isPathInside(oldRoot, folder)).map(([, id]) => id)])];
      deletedLibraryCaches[key] = cached;
    }
    for (const root of requested) delete deletedLibraryCaches[path.resolve(root).toLowerCase()];
    libraryPaths = requested; libraryPath = libraryPaths[0] || ''; libraryNames = names;
    libraryDefaultLayouts = Object.fromEntries(Object.entries(libraryDefaultLayouts).filter(([root]) => requested.some(item => samePath(item, root))));
    defaultReadingLayout = nextDefaultLayout; defaultMangaLayout = nextMangaLayout; await scanLibrary();
    res.json(libraryReply(true));
  });
  web.put('/api/settings/library-root', async (req, res) => {
    const root = libraryPaths.find(item => samePath(item, req.body?.root));
    if (!root) return res.status(404).json({ error: 'That library folder is no longer connected.' });
    const name = req.body?.name, layout = req.body?.defaultLayout;
    if (!validDisplayName(name)) return res.status(400).json({ error: 'Library names must be 1–80 characters and cannot contain slashes.' });
    if (layout !== '' && !defaultLayoutChoices.has(layout)) return res.status(400).json({ error: 'Choose a supported default reading orientation.' });
    const labels = libraryFolderNameMap(), duplicate = Object.entries(labels).some(([other, label]) => !samePath(other, root) && label.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
    if (duplicate) return res.status(400).json({ error: 'Library names must be unique.' });
    libraryNames = { ...libraryNames, [root]: name.trim() };
    libraryDefaultLayouts = { ...libraryDefaultLayouts };
    if (layout) libraryDefaultLayouts[path.resolve(root)] = layout; else delete libraryDefaultLayouts[path.resolve(root)];
    await scanLibrary(); res.json(libraryReply(true));
  });
  // Settings > Minimize to Tray: closing the window leaves Leaf running in the background (see tray.cjs). Only this computer changes it.
  // The metadata matcher: "Search for Metadata" (Settings > Metadata, bottom left) looks up every book that has no details yet;
  // its progress for the status bar; its settings; a match asked for by hand from the details dialog; and what the library
  // window saw on a book's first page, which settles whether the first page or the catalogues' art is the cover.
  web.get('/api/metadata/status', (_req, res) => res.json(metadataMatcher.status()));
  web.post('/api/metadata/search', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Books are matched on the computer that holds the library.' });
    if (metadataMatcher.status().running) return res.status(409).json({ error: 'Books are being matched right now.' });
    const wanted = catalog.filter(book => metadataMatcher.needsMatch(book)), left = metadataMatcher.coversLeft(catalog);
    if (!wanted.length && !left.length) return res.json({ ...metadataMatcher.status(), added: 0, total: catalog.length });
    try { if (!(await metadataMatcher.online())) return res.status(503).json({ error: 'No internet connection: the catalogs cannot be reached right now, so nothing was searched.' }); }
    catch { return res.status(503).json({ error: 'No internet connection: the catalogs cannot be reached right now, so nothing was searched.' }); }
    // The covers that a stopped search left undecided (their details were written, the cover choice was given up) are taken up again, whether or not there are books left to look up (and only once the catalogues can be reached).
    try { metadataMatcher.resumeCovers(catalog); } catch (error) { console.warn('The covers left by a stopped search could not be taken up:', error?.message || error); }
    res.json({ ...metadataMatcher.run(wanted, { reason: 'Search for Metadata' }), total: catalog.length });
  });
  // "Cancel search": the search stops where it is (see stop() in metadata/index.cjs); the status says so until the books being looked up have finished.
  web.post('/api/metadata/cancel', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Books are matched on the computer that holds the library.' });
    const status = metadataMatcher.status(); if (!status.running && !(status.covers > 0)) return res.json({ ...status, cancelled: false });
    metadataMatcher.stop(); res.json(metadataMatcher.status());
  });
  // Tries a key for one of the sources that take one (Settings > Metadata), without saving it.
  web.post('/api/settings/metadata/test', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' });
    const source = String(req.body?.source || ''), key = String(req.body?.key || '').slice(0, 400);
    try { res.json(await metadataProviders.testKey(source, key)); } catch (error) { res.json({ ok: false, message: 'The key could not be tried: ' + (error?.message || 'unknown error') }); }
  });
  web.get('/api/metadata/sources', (_req, res) => res.json({ sources: metadataProviders.KEY_SOURCES }));
  // "Delete all Metadata" (Settings > Metadata): not while a search is running, which would write the details again.
  // ---- Settings > Convert (src/main/convert/service.cjs): only this computer's own window uses these routes. A file is known by the token it was given when it was chosen; the window sends or fetches the pictures and pieces of the conversions it takes part in.
  const convertRoute = handler => async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' });
    try { res.json(await handler(req)); } catch (error) { res.status(error?.name === 'ServiceError' ? (error.code === 'busy' ? 409 : 400) : 500).json({ error: error?.message || 'The file could not be converted.' }); }
  };
  const convertPieces = express.raw({ type: () => true, limit: '600mb' });
  web.get('/api/convert/formats', convertRoute(() => convertService.describe()));
  web.get('/api/convert/source/:token', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' });
    const file = convertService.sourcePath(req.params.token);
    if (!file) return res.status(404).json({ error: 'This file is not in the list any more.' });
    res.sendFile(file, { dotfiles: 'allow', cacheControl: false, headers: { 'Cache-Control': 'no-store' } }, error => { if (error && !res.headersSent) res.status(error.code === 'ENOENT' ? 404 : 500).json({ error: 'The file cannot be read.' }); });
  });
  web.post('/api/convert/run', convertRoute(req => convertService.run(req.body || {})));
  web.post('/api/convert/cancel', convertRoute(() => convertService.cancel()));
  web.post('/api/convert/session', convertRoute(req => convertService.begin(req.body || {})));
  web.get('/api/convert/session/:id/images', convertRoute(req => convertService.images(req.params.id)));
  web.get('/api/convert/session/:id/image/:index', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' });
    try { res.set('Cache-Control', 'no-store').type('application/octet-stream').send(await convertService.image(req.params.id, req.params.index)); } catch (error) { res.status(error?.name === 'ServiceError' ? 400 : 500).json({ error: error?.message || 'The picture cannot be read.' }); }
  });
  web.put('/api/convert/session/:id/page/:index', convertPieces, convertRoute(req => convertService.putPage(req.params.id, req.params.index, req.body, String(req.query.ext || ''))));
  web.put('/api/convert/session/:id/replace/:index', convertPieces, convertRoute(req => convertService.replaceImage(req.params.id, req.params.index, req.body)));
  web.put('/api/convert/session/:id/resource', convertPieces, convertRoute(req => convertService.putResource(req.params.id, String(req.query.name || ''), String(req.query.type || ''), req.body)));
  web.put('/api/convert/session/:id/package', convertPieces, convertRoute(req => {
    let pack = null; try { pack = JSON.parse(Buffer.from(req.body).toString('utf8')); } catch { throw Object.assign(new Error('The text of the book could not be read.'), { name: 'ServiceError', code: 'bad-package' }); }
    return convertService.putPackage(req.params.id, pack);
  }));
  web.post('/api/convert/session/:id/finish', convertRoute(req => convertService.finish(req.params.id)));
  web.post('/api/convert/session/:id/abort', convertRoute(req => convertService.abortSession(req.params.id)));
  // ---- Settings > PDF Tools (src/main/pdftools/service.cjs): only this computer's own window uses these routes. A library PDF is registered by its book id, a PDF chosen with Browse comes with a token already; a tool is run on a token.
  const pdfToolsRoute = handler => async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' });
    try { res.json(await handler(req)); } catch (error) { res.status(error?.name === 'ServiceError' ? 400 : 500).json({ error: error?.message || 'The tool could not finish.', code: error?.code || '' }); }
  };
  web.post('/api/pdf-tools/source', pdfToolsRoute(req => {
    const book = bookById(String(req.body?.bookId || ''), req), tell = reason => Object.assign(new Error(reason), { name: 'ServiceError' });
    if (!book || String(book.format).toUpperCase() !== 'PDF') throw tell('This book is not a PDF.');
    if (book.remote) throw tell('This PDF is on the shared library\'s computer. Download it first, then use it here.');
    const added = pdfToolsService.add(book.path, { name: book.filename }); if (added.rejected) throw tell(added.rejected.reason);
    return added.added;
  }));
  web.get('/api/pdf-tools/source/:token', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' });
    const file = pdfToolsService.sourcePath(req.params.token);
    if (!file) return res.status(404).json({ error: 'This PDF is not in the list any more.' });
    res.sendFile(file, { dotfiles: 'allow', cacheControl: false, headers: { 'Cache-Control': 'no-store' } }, error => { if (error && !res.headersSent) res.status(error.code === 'ENOENT' ? 404 : 500).json({ error: 'The file cannot be read.' }); });
  });
  web.post('/api/pdf-tools/run', pdfToolsRoute(async req => {
    const result = await pdfToolsService.run(req.body || {});
    try { await scanLibrary(); notifyLibraryChanged(); } catch (error) { console.warn('The library was not scanned after a PDF tool:', error?.message || error); }
    return result;
  }));
  // The header and footer, watermark, background and Bates numbers a PDF already carries (to change or take out).
  web.post('/api/pdf-tools/marks', pdfToolsRoute(async req => pdfToolsService.listMarks(req.body || {})));
  // Create PDF: a text, an HTML page or a Markdown file (or the clipboard's content) printed to a PDF; and the PDFs that the window made from pictures, blank pages or a combination, written under the name they were given.
  web.post('/api/pdf-tools/render', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' });
    try { const bytes = await pdfToolsService.renderDocument(req.body || {}); res.set('Cache-Control', 'no-store').type('application/pdf').send(bytes); }
    catch (error) { res.status(error?.name === 'ServiceError' ? 400 : 500).json({ error: error?.message || 'The page could not be printed.', code: error?.code || '' }); }
  });
  web.put('/api/pdf-tools/created/:where', express.raw({ type: () => true, limit: '700mb' }), pdfToolsRoute(async req => {
    const result = await pdfToolsService.saveCreated({ where: req.params.where, name: String(req.query.name || ''), bytes: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0) });
    try { await scanLibrary(); notifyLibraryChanged(); } catch (error) { console.warn('The library was not scanned after a PDF tool:', error?.message || error); }
    return result;
  }));
  // A PDF made by the window (Compress) comes here as bytes; it is written beside the original when it is smaller than the original.
  web.put('/api/pdf-tools/result/:token', express.raw({ type: () => true, limit: '700mb' }), pdfToolsRoute(async req => {
    const result = await pdfToolsService.saveBytes({ tool: String(req.query.tool || ''), token: req.params.token, bytes: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), replaced: req.query.replaced, pages: req.query.pages, marks: req.query.marks });
    try { await scanLibrary(); notifyLibraryChanged(); } catch (error) { console.warn('The library was not scanned after a PDF tool:', error?.message || error); }
    return result;
  }));
  // How far the covers of the shared library are on this computer (host-covers.cjs); the window shows it while they come in.
  web.get('/api/host-covers', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' }); res.json(hostCovers.status()); });
  // The Cancel on that bar: the covers already on this computer stay, the downloading does not start again by itself (see cancel() in host-covers.cjs); Scan library takes it up again.
  web.post('/api/host-covers/cancel', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' }); hostCovers.cancel(); res.json(hostCovers.status()); });
  web.post('/api/metadata/delete', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Details are deleted on the computer that holds the library.' });
    const status = metadataMatcher.status(); if (status.running || status.covers > 0) return res.status(409).json({ error: 'A search for metadata is running. Cancel it first.' });
    try { res.json(await deleteAllMetadata()); } catch (error) { res.status(500).json({ error: 'The details could not be deleted: ' + (error?.message || 'unknown error') + '.' }); }
  });
  // "Search for an update" (Settings > Application): what it found, the download that follows a yes, and its progress. This computer only.
  web.get('/api/update/status', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Updates are made on the computer that runs Leaf.' });
    res.json({ ...updateState, current: app.getVersion(), repository: updater.REPOSITORY, outcome: updateState.phase === 'idle' ? readUpdateOutcome() : null });
  });
  web.post('/api/update/check', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Updates are made on the computer that runs Leaf.' });
    if (updateState.phase === 'downloading' || updateState.phase === 'installing') return res.status(409).json({ error: 'An update is being downloaded right now.' });
    const repository = updater.REPOSITORY, current = app.getVersion(); updateOffer = null; updateState.phase = 'idle'; updateState.message = '';
    const result = await updater.checkLatest({ repository, current });
    if (result.status === 'newer') updateOffer = { repository, latest: result.latest, installer: result.installer };
    const { installer, ...shown } = result; res.json({ ...shown, repository });
  });
  web.post('/api/update/download', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Updates are made on the computer that runs Leaf.' });
    if (updateState.phase === 'downloading' || updateState.phase === 'installing') return res.json({ ...updateState });
    if (!updateOffer) return res.status(409).json({ error: 'Search for an Update first.' });
    if (portableData) return res.status(409).json({ error: require('./portable.cjs').UPDATE_MESSAGE(updateOffer.repository) });
    startUpdateDownload(updateOffer); res.json({ ...updateState });
  });
  web.post('/api/update/cancel', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Updates are made on the computer that runs Leaf.' });
    if (updateAbort) updateAbort.abort(); res.json({ ...updateState });
  });
  // The person has seen how the last update went (the pop-up of the new Leaf was closed): the note is not shown again.
  web.post('/api/update/ack', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'Updates are made on the computer that runs Leaf.' });
    await fsp.rm(updateNotePath(), { force: true }).catch(() => {}); res.json({ ok: true });
  });
  // Summaries (the ⓘ beside the title in the reader) are made on this computer: by the local language model when it
  // is downloaded (Settings > Application), from the text's own key sentences otherwise. A summary is a job the window
  // asks after until it is done. The model's download and removal are the Application tab's two buttons.
  web.get('/api/dictionary/status', (_req, res) => { try { const { installed, error, words, built, source, license, bytes } = dictionary.status(); res.json({ installed, error, words, built, source, license, fileBytes: bytes }); } catch (error) { res.status(500).json({ error: 'The dictionary could not be read.' }); } });
  web.get('/api/keep-awake', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' }); res.set('Cache-Control', 'no-store').json({ active: keepAwake.active(), windows: keepAwake.count() }); });
  web.get('/api/lexicon', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'The Lexicon is kept on the computer that runs Leaf.' }); res.set('Cache-Control', 'no-store').json({ entries: lexicon.list(homeProfile) }); });
  web.post('/api/lexicon', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'The Lexicon is kept on the computer that runs Leaf.' }); const answer = lexicon.add(homeProfile, req.body); if (answer.ok && answer.created) lexiconChanged(); res.status(answer.ok ? 200 : 400).json(answer); });
  web.delete('/api/lexicon/:id', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'The Lexicon is kept on the computer that runs Leaf.' }); const answer = lexicon.remove(homeProfile, req.params.id); if (answer.ok) lexiconChanged(); res.status(answer.ok ? 200 : 404).json(answer); });
  // Another computer that is connected to this one (with the PIN) brings the Lexicon of its profile and takes this computer's: the answer is the two put together (see lexicon.cjs merge). The profile is the one the request names.
  web.post('/api/lexicon/sync', (req, res) => { const profile = requestProfile(req), merged = lexicon.merge(profile, req.body); if (merged.error) return res.status(500).json({ error: merged.error }); if (merged.changed) { libraryRevision++; try { notifyLibraryChanged(); } catch {} } res.json(merged.state); });
  // Which of some words the dictionary knows (1.9.78: Rename books based on covers tells a name from the words of English by it): { known: { word: true|false } }, up to 400 words at a time.
  web.post('/api/dictionary/known', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This is for the computer that runs Leaf.' }); const words = Array.isArray(req.body?.words) ? req.body.words.filter(word => typeof word === 'string').slice(0, 400) : []; const known = {}; try { for (const word of words) known[word] = dictionary.known(word); res.set('Cache-Control', 'no-store').json({ installed: dictionary.status().installed, known }); } catch (error) { res.status(500).json({ error: 'The dictionary could not be read.' }); } });
  web.get('/api/dictionary/lookup', (req, res) => { try { const answer = dictionary.lookup(String(req.query.word || '').slice(0, 200)); res.set('Cache-Control', 'no-store').json(answer); } catch (error) { console.warn('[dictionary] lookup failed:', error?.message || error); res.status(500).json({ ok: false, error: 'The dictionary could not be read.' }); } });
  web.get('/api/model/status', (_req, res) => { res.json(summaryService.status()); });   // (a connected computer may ask too: it summarizes a host book here only when this computer's model will write the summary)
  web.post('/api/model/download', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'The local language model is downloaded on the computer that runs Leaf.' }); res.json(await summaryService.startDownload()); });
  web.post('/api/model/download/cancel', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); res.json(summaryService.cancelDownload()); });
  // The colorization model (1.8.82): its state, a file chosen for it, and its removal; a page painted (the page comes as a JPEG at the model's working size, the painting goes back as a PNG), all on this computer only.
  web.get('/api/colorizer/status', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'The colorization model lives on the computer that runs Leaf.' }); res.json(colorizer.status()); });
  web.post('/api/colorizer/choose', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); const pick = await dialog.showOpenDialog({ title: 'Choose the Colorization Model', properties: ['openFile'], filters: [{ name: 'ONNX Model', extensions: ['onnx'] }] }); if (pick.canceled || !pick.filePaths?.length) return res.json(colorizer.status()); try { res.json(await colorizer.install(pick.filePaths[0])); } catch (error) { res.status(400).json({ error: error?.message || 'The model could not be installed.' }); } });
  web.post('/api/colorizer/install', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); try { res.json(await colorizer.install(String(req.body?.path || ''))); } catch (error) { res.status(400).json({ error: error?.message || 'The model could not be installed.' }); } });
  web.delete('/api/colorizer/model', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); try { res.json(await colorizer.remove()); } catch (error) { res.status(500).json({ error: error?.message || 'The model could not be removed.' }); } });
  // The coloured page as shown (1.8.87): kept beside its painting when the window has made it, and read back when the book is opened again, so a closed book loses nothing of its colouring.
  web.get('/api/book/:id/colorized-page', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); const kept = await colorizer.composite(req.params.id, String(req.query.page || '')); if (!kept) return res.sendStatus(404); res.type('image/webp').send(kept); });
  web.post('/api/book/:id/colorized-page', express.raw({ type: () => true, limit: '40mb' }), async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Send the page.' }); res.json({ ok: await colorizer.keepComposite(req.params.id, String(req.query.page || ''), req.body) }); });
  // Whole books coloured (1.8.87): begun from a cover's ⋮ menu; the hidden worker window posts the pages and the end; the window asks how it goes.
  /* (2.0.12: a connected computer may ask too - "Download All Colorized Books" there has this computer colour the book, and downloads the coloured copy; it is told how the colouring goes and the name and id of the copy, never where it is on this computer's disk) */
  const colourJobFor = (req, job) => (localRequest(req) || !job ? job : { bookId: job.bookId, state: job.state, done: Number(job.done) || 0, total: Number(job.total) || 0, error: job.error || '', existing: job.existing === true, copy: job.copy ? { id: job.copy.id, name: job.copy.name } : null });
  web.post('/api/book/:id/colorize-book', async (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); try { res.json(colourJobFor(req, await startBookColouring(b, { auto: false }))); } catch (error) { res.status(500).json({ error: error?.message || 'The coloring could not be started.' }); } });
  web.get('/api/book/:id/colorize-book', (req, res) => { res.json(colourJobFor(req, colourCopies.status(req.params.id)) || { bookId: req.params.id, state: 'none' }); });
  web.get('/api/colorize-book', (req, res) => { if (!localRequest(req)) return res.sendStatus(403); res.json({ jobs: colourCopies.all(), autoColorize }); });
  web.post('/api/book/:id/colorize-book/page', express.raw({ type: () => true, limit: '80mb' }), async (req, res) => {
    if (!localRequest(req)) return res.sendStatus(403); if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Send the page.' });
    try { const job = await colourCopies.page(req.params.id, { index: req.query.index, total: req.query.total, name: req.query.name, type: String(req.headers['content-type'] || 'image/jpeg').split(';')[0] }, req.body); res.json(job || { state: 'none' }); } catch (error) { res.status(500).json({ error: error?.message || 'The page could not be kept.' }); }
  });
  web.get('/api/book/:id/colorize-book/have', (req, res) => { if (!localRequest(req)) return res.sendStatus(403); res.json({ have: colourCopies.have(req.params.id) }); });   // (the pages of the book that are kept already: a colouring that was cut short goes on from them)
  web.post('/api/book/:id/colorize-book/finish', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); try { res.json(await colourCopies.finish(b, { inColour: req.body?.inColour === true, error: req.body?.error ? String(req.body.error) : '', total: Number(req.body?.total) || 0 }) || { state: 'none' }); } catch (error) { res.status(500).json({ error: error?.message || 'The copy could not be finished.' }); } });
  // The work on the favorites (1.9.16, favorite-work.cjs): how it goes, switched on and off, the earlier favorites coloured too, all of them looked at again; and "Colorize all books" in a collection's menu: books given to be coloured together, in the background, kept for the next start.
  const favoriteWorkLocal = (req, res) => { if (localRequest(req)) return true; res.status(403).json({ error: 'This is for the computer that runs Leaf.' }); return false; };
  web.get('/api/favorite-work', (req, res) => { if (!favoriteWorkLocal(req, res)) return; res.json(favoriteWork.status()); });
  web.put('/api/favorite-work', (req, res) => { if (!favoriteWorkLocal(req, res)) return; if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Send true or false.' }); favoriteWork.setEnabled(req.body.enabled); res.json(favoriteWork.status()); });
  web.post('/api/favorite-work/earlier', (req, res) => { if (!favoriteWorkLocal(req, res)) return; const count = favoriteWork.adoptEarlier(); res.json({ count, status: favoriteWork.status() }); });
  web.post('/api/favorite-work/recheck', (req, res) => { if (!favoriteWorkLocal(req, res)) return; const count = favoriteWork.recheck(); res.json({ count, status: favoriteWork.status() }); });
  web.post('/api/favorite-work/batch-seen', (req, res) => { if (!favoriteWorkLocal(req, res)) return; favoriteWork.clearBatch(); res.json(favoriteWork.status()); });
  web.post('/api/books/colorize-book', (req, res) => {
    if (!favoriteWorkLocal(req, res)) return;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(id => typeof id === 'string').slice(0, 5000) : []; if (!ids.length) return res.status(400).json({ error: 'Say which books.' });
    const queue = [], reply = { queued: 0, alreadyColoured: 0, notColourable: 0, missing: 0, remote: 0, already: 0 };
    for (const id of new Set(ids)) {
      if (/^h[a-f0-9]{8,64}$/.test(id)) { reply.remote++; continue; }
      const book = catalogBook(id); if (!book) { reply.missing++; continue; }
      if (!colourCopies.colourable(book)) { reply.notColourable++; continue; }
      if (colourCopyName(book.path) || (Array.isArray(book.markedUpCopies) ? book.markedUpCopies : []).some(file => colourCopyName(file) && fileMayExist(file))) { reply.alreadyColoured++; continue; }
      queue.push(book.id);
    }
    const added = favoriteWork.addColour(queue); reply.queued = added.added; reply.already = added.already; reply.notColourable += added.skipped; res.json({ ...reply, status: favoriteWork.status() });
  });
  // Download all books (1.9.16, host-downloads.cjs): the line of the host's books, how it goes (polled by the bar at the foot of the window), Cancel.
  web.get('/api/host-downloads', (req, res) => { if (!favoriteWorkLocal(req, res)) return; res.json(hostDownloads.status()); });
  web.post('/api/host-downloads', (req, res) => {
    if (!favoriteWorkLocal(req, res)) return; const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(id => typeof id === 'string').slice(0, 5000) : []; if (!ids.length) return res.status(400).json({ error: 'Say which books.' });
    if (hostConn.publicState().status !== 'connected') return res.status(409).json({ error: 'This computer is not connected to a shared library right now.' });
    if (!libraryPaths.some(folder => { try { return fs.statSync(folder).isDirectory(); } catch { return false; } })) return res.status(409).json({ error: 'Add a library folder first (Settings > Library), so Leaf has a place on this computer to keep the books.' });
    res.json(hostDownloads.start(ids, { colour: req.body?.colour === true, hostColour: req.body?.hostColour === true }));   /* (hostColour, 2.0.12: the host colours each book and its coloured copy is what is downloaded) */
  });
  web.post('/api/host-downloads/cancel', (req, res) => { if (!favoriteWorkLocal(req, res)) return; res.json(hostDownloads.cancel()); });
  web.post('/api/host-downloads/seen', (req, res) => { if (!favoriteWorkLocal(req, res)) return; res.json(hostDownloads.seen()); });
  // Whether black-and-white books are coloured as they are read (Settings > Library, 1.8.87; the paintbrush in the reader chooses for one book, and that choice is kept with the book).
  web.put('/api/settings/auto-colorize', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Send true or false.' });
    const was = autoColorize; autoColorize = req.body.enabled;
    try { persist(false); } catch (error) { autoColorize = was; return res.status(500).json({ error: 'The setting could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    res.json({ autoColorize });
  });
  // The painted pages kept on this computer (every page of every coloured book, since 1.8.85: the painter's own and those downloaded from the host): how much they take, and all of them let go (Settings > Library).
  // Puzzle books (1.8.89): the `puzzle` findings kept — this computer's own and the host's handed over — measured and deleted (the reader's own records are the window's, offline-store.js).
  web.get('/api/puzzles/cache', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be seen on this computer.' }); try { const own = await findings.sizeOfKind('puzzle'), fetched = await downloaded.sizeOfKind('puzzle'); res.json({ bytes: own.bytes + fetched.bytes, files: own.files + fetched.files, books: own.books + fetched.books }); } catch (error) { res.status(500).json({ error: error?.message || 'The puzzle caches could not be measured.' }); } });
  web.delete('/api/puzzles/cache', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); try { await findings.clearKind('puzzle'); await downloaded.clearKind('puzzle'); res.json({ ok: true }); } catch (error) { res.status(500).json({ error: error?.message || 'The puzzle caches could not be deleted.' }); } });
  // The caches for finding panels (the panels of a comic's pages and the balloons read on them) and for indexes (a book's contents page and chapters), 1.9.7: this computer's own findings and the ones fetched from the host, measured and let go.
  // (The window measures and deletes its own records of the reader's store itself.)
  web.get('/api/panel-index-cache', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be seen on this computer.' }); try { const sum = async kinds => { const own = await findings.sizeOfKinds(kinds), fetched = await downloaded.sizeOfKinds(kinds); return { bytes: own.bytes + fetched.bytes, files: own.files + fetched.files }; }; const panels = await sum(findingsModule.PANEL_FINDING_KINDS), indexes = await sum(findingsModule.INDEX_FINDING_KINDS); res.json({ panels, indexes, bytes: panels.bytes + indexes.bytes, files: panels.files + indexes.files }); } catch (error) { res.status(500).json({ error: error?.message || 'The caches for panels and indexes could not be measured.' }); } });
  web.delete('/api/panel-index-cache', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); const kinds = [...findingsModule.PANEL_FINDING_KINDS, ...findingsModule.INDEX_FINDING_KINDS], failed = []; for (const store of [findings, downloaded]) { try { await store.clearKinds(kinds); } catch (error) { failed.push(error?.message || 'a folder could not be emptied'); } } if (failed.length) return res.status(500).json({ error: failed.join('; ') }); res.json({ ok: true }); });
  web.get('/api/colorizer/cache', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be seen on this computer.' }); try { const own = await colorizer.cacheSize(), painted = await downloaded.sizeOfKind('colorized'), shown = await downloaded.sizeOfKind('coloured'), fetched = { bytes: painted.bytes + shown.bytes, files: painted.files + shown.files, books: Math.max(painted.books, shown.books) }; res.json({ bytes: own.bytes + fetched.bytes, files: own.files + fetched.files, books: own.books + fetched.books, own, downloaded: fetched }); } catch (error) { res.status(500).json({ error: error?.message || 'The painted pages could not be measured.' }); } });
  web.delete('/api/colorizer/cache', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be done on this computer.' }); try { await colorizer.forget(req.query.book === undefined ? undefined : String(req.query.book)); if (req.query.book === undefined) { await downloaded.clearKind('colorized'); await downloaded.clearKind('coloured'); } res.json({ ok: true }); } catch (error) { res.status(500).json({ error: error?.message || 'The painted pages could not be removed.' }); } });
  // (Since 1.8.84 a computer connected to this one has its pages of this library's books coloured here too: the model runs on the host, the painting goes to the client.)
  web.post('/api/book/:id/colorize-page', express.raw({ type: () => true, limit: '40mb' }), async (req, res) => {
    if (!localRequest(req) && !bookById(req.params.id, req)) return res.status(404).json({ error: 'Not a book of this library.' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Send the page as a JPEG or PNG.' });
    try { const png = await colorizer.colorize(req.body, { book: req.params.id, page: String(req.query.page || ''), background: req.query.bg === '1' }); res.type('image/png').send(png); }   // (bg=1: a page for the background, which waits for the book on screen)
    catch (error) { const message = error?.message || 'The page could not be colored.'; console.warn('[colorizer] ' + message); res.status(colorizer.status().installed ? 500 : 409).json({ error: message }); }
  });
  // ---- Findings (1.8.84). What this computer finds out about its books as they are read — the panels and balloons of a comic's pages, a contents page and its
  // chapters, a PDF's page numbering, the text of the pages for searching, whether a book is black and white — is kept (findings.cjs) and handed to the
  // computers connected to this one, so that the work is done once, here. A finding that is not kept yet is worked out by the hidden worker window (below).
  // A client asks for a finding of a book of this library: at once when it is kept, else after waiting up to `wait` ms for the worker; 202 when it is still being worked out.
  web.get('/api/book/:id/finding', async (req, res) => {
    const book = bookById(req.params.id, req); if (!book) return res.sendStatus(404);
    const kind = String(req.query.kind || ''), page = findingsModule.PAGE_KINDS.has(kind) ? String(req.query.page || '') : null, wait = Math.max(0, Math.min(25000, Number(req.query.wait) || 0));
    if (!findingsModule.KINDS.has(kind) || (page !== null && !page)) return res.status(400).json({ error: 'Say which finding is wanted, and of which page.' });
    try {
      let found = await findings.get(book.id, kind, page, book);
      if (!found && wait) { findings.ask({ bookId: book.id, kind, page, book }); found = await findings.want(book.id, kind, page, book, wait); }
      if (found) return res.json({ key: found.key, value: found.value, at: found.at });
      res.status(202).json({ pending: true, queued: findings.pending() });
    } catch (error) { res.status(500).json({ error: error?.message || 'The finding could not be read.' }); }
  });
  // The window (shown or hidden) tells what it found about one of this computer's own books; the key says which book and what. (Its own content type keeps it clear of the JSON body limit.)
  web.post('/api/findings', express.raw({ type: 'application/x-leaf-finding', limit: '64mb' }), async (req, res) => {
    if (!localRequest(req)) return res.sendStatus(403);
    let body; try { body = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''); } catch { return res.status(400).json({ error: 'Send a finding.' }); }
    const parsed = findingsModule.parseKey(body?.key); if (!parsed || parsed.id.startsWith('h') || !catalogBook(parsed.id)) return res.status(400).json({ error: 'Not a finding of a book of this library.' });
    try { const kept = await findings.put(body.key, body.value); res.json({ ok: Boolean(kept) }); } catch (error) { res.status(500).json({ error: error?.message || 'The finding could not be kept.' }); }
  });
  // The hidden worker window asks for work (waiting up to `wait` ms for some) and reports it done.
  web.get('/api/work/next', async (req, res) => {
    if (!localRequest(req)) return res.sendStatus(403); workWindowBusy(false);
    const alive = () => !(req.destroyed || res.destroyed || res.socket?.destroyed);   // (a request that was dropped is not given a job: the window it came from is gone)
    const job = await findings.next(Math.max(0, Math.min(30000, Number(req.query.wait) || 0)), alive); if (job && !alive()) { findings.release(job.id); return; } if (job) workWindowBusy(true);
    res.json({ job: job ? { id: job.id, bookId: job.bookId, kind: job.kind, page: job.page, book: job.book, from: job.from, original: job.original, background: job.background === true } : null });
  });
  // The caches (1.9.21): this computer's, for its own page (reader=0: the page measures and empties its own records) and for a computer connected to it (the PIN session may empty them: they only cost time to make again), and the host's, asked through this computer.
  web.get('/api/caches', async (req, res) => { try { res.json(await cacheReport.measure({ includeReader: req.query.reader !== '0' })); } catch (error) { res.status(500).json({ error: error?.message || 'The caches could not be measured.' }); } });
  web.delete('/api/caches/:kind', async (req, res) => { try { await cacheReport.clear(String(req.params.kind), { includeReader: req.query.reader !== '0' }); res.json({ ok: true }); } catch (error) { res.status(error?.code === 'unknown-kind' ? 404 : 500).json({ error: error?.message || 'The cache could not be deleted.' }); } });
  const askHostCaches = async (method, hostPath) => {
    if (hostConn.publicState().status !== 'connected') return { status: 409, json: { error: 'This computer is not connected to a shared library right now.' } };
    try { const reply = await hostConn.bytesCall(method, hostPath, null, null, { timeout: 60000, deadline: 90000, maxBytes: 1024 * 1024 }); return reply.status === 404 || reply.status === 403 ? { status: 501, json: { error: 'The host computer has an older Leaf that cannot report or empty its caches.' } } : { status: reply.status, json: reply.json ?? {} }; }
    catch (error) { return { status: error?.kind === 'unreachable' ? 502 : 500, json: { error: error?.kind === 'unreachable' ? 'The host computer cannot be reached right now.' : (error?.message || 'The host computer did not answer.') } }; }
  };
  web.get('/api/host/caches', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); const reply = await askHostCaches('GET', '/api/caches'); res.status(reply.status).json(reply.json); });
  web.delete('/api/host/caches/:kind', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); const reply = await askHostCaches('DELETE', '/api/caches/' + encodeURIComponent(String(req.params.kind))); res.status(reply.status).json(reply.json); });
  // The book on screen comes first (1.9.19): its window says when it is working for itself (and again every few seconds while it is), and the hidden window asks before each page it takes up whether the background may go on (it is answered when it may, or after `wait` ms with go: false).
  web.post('/api/reading-work', (req, res) => { if (!localRequest(req)) return res.sendStatus(403); readingPriority.tell(req.body?.busy === true); res.json({ ok: true }); });
  web.get('/api/work/gate', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); findings.touch(); if (findings.foregroundWaiting()) return res.json({ go: true });   // (a computer connected to this one waits for the hidden window: the background goes on at its pace and is done the sooner)
    res.json({ go: await readingPriority.whenIdle(Math.max(0, Math.min(25000, Number(req.query.wait) || 0))) }); });
  web.post('/api/work/done', (req, res) => { if (!localRequest(req)) return res.sendStatus(403); findings.done(req.body?.id, req.body?.error ? String(req.body.error).slice(0, 500) : null, req.body?.more && typeof req.body.more === 'object' ? req.body.more : null); workWindowBusy(false); res.json({ ok: true }); });
  // What this computer fetched from its host (the findings of the host's books, its colourings of their pages), for Settings > Library: how much there is, and all of it let go.
  web.get('/api/downloaded', async (_req, res) => { try { res.json(await downloaded.size()); } catch (error) { res.status(500).json({ error: error?.message || 'The folder could not be measured.' }); } });
  web.delete('/api/downloaded', async (req, res) => { if (!localRequest(req)) return res.sendStatus(403); try { await downloaded.clear(); res.json({ ok: true, ...(await downloaded.size()) }); } catch (error) { res.status(500).json({ error: error?.message || 'The downloaded content could not be deleted.' }); } });
  web.delete('/api/model', async (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'The local language model is deleted on the computer that runs Leaf.' }); try { res.json(await summaryService.deleteModel()); } catch (error) { res.status(500).json({ error: 'The model could not be deleted: ' + (error?.message || 'unknown error') + '.' }); } });
  // ---- Summaries (1.8.88): a book of this computer's own is summarized here. A host's book is summarized by the host (its model, on its graphics card when it has one) and the summary handed to this
  // computer, which keeps it in the downloaded folder; it is made here instead when the host cannot be reached, is a Leaf from before this, or has no language model while this computer has one. A
  // downloaded copy of a host book is this computer's own. A connected computer's request reaches here through the access gate (its session), as its pages and findings do.
  const hostSummaries = new Map();   // this computer's id of a host summary ('h' + the host's job id) → { hostJobId, request, local (the job here, when the host failed midway) }
  let hostModelKnown = { at: 0, downloaded: null };
  async function hostHasModel() {   // whether the host's language model is downloaded (null: unknown), asked at most once a minute
    if (Date.now() - hostModelKnown.at < 60000) return hostModelKnown.downloaded;
    try { const reply = await hostConn.bytesCall('GET', '/api/model/status', null, null, { timeout: 10000, deadline: 15000, maxBytes: 1024 * 1024 }); hostModelKnown = { at: Date.now(), downloaded: reply.status === 200 && reply.json ? reply.json.downloaded === true : null }; }
    catch { hostModelKnown = { at: Date.now(), downloaded: null }; }
    return hostModelKnown.downloaded;
  }
  const summaryKept = async (bookId, kind, text) => { const { store, id } = summaryStoreFor(bookId); return Boolean(await store.getBlob(id, 'summary', summaryService.hash(kind, text), 'json')); };
  async function startHostSummary(request) {   // the host's job as this computer tells it, or null when the host cannot take it, or need not (then it is made, or found, here)
    const hostId = hostConn.hostIdOf(request.bookId); if (!hostId || !hostConn.hasBook(request.bookId)) return null;
    if (await summaryKept(request.bookId, request.kind, request.text)) return null;   // (handed over before: in the downloaded folder, found by the job here)
    if (summaryService.status().downloaded && (await hostHasModel()) === false) return null;   // (the host would only pick the key sentences; the model here writes a summary)
    try {
      const reply = await hostConn.bytesCall('POST', '/api/summary', Buffer.from(JSON.stringify({ ...request, bookId: hostId })), 'application/json', { timeout: 30000, deadline: 60000, maxBytes: 1024 * 1024 });
      if (reply.status !== 200 || !reply.json || typeof reply.json.id !== 'string') { console.warn('[summary] the host did not take the summary (' + reply.status + (reply.json?.error ? ': ' + reply.json.error : '') + '); making it here'); return null; }
      const id = 'h' + reply.json.id; hostSummaries.set(id, { hostJobId: reply.json.id, request, local: null });
      for (const old of [...hostSummaries.keys()].slice(0, Math.max(0, hostSummaries.size - 20))) hostSummaries.delete(old);
      return { ...reply.json, id, host: true };
    } catch (error) { console.warn('[summary] the host could not be asked for the summary (' + (error?.message || error) + '); making it here'); return null; }
  }
  async function hostSummaryJob(id, method) {   // the host's job as it stands (GET) or stopped (DELETE), kept here when done; when the host is lost midway the summary is made here, under the same id
    const entry = hostSummaries.get(id); if (!entry) return null;
    if (entry.local) { const job = method === 'DELETE' ? summaryService.cancelJob(entry.local) : summaryService.job(entry.local); return job ? { ...job, id, host: false } : null; }
    const stopped = { id, status: 'cancelled', stage: 'Cancelled.', text: '', model: false, error: null, kind: entry.request.kind, label: entry.request.label, host: true };
    try {
      const reply = await hostConn.bytesCall(method, '/api/summary/' + encodeURIComponent(entry.hostJobId), null, null, { timeout: 20000, deadline: 30000, maxBytes: 1024 * 1024 });
      if (reply.status === 200 && reply.json && typeof reply.json.status === 'string') {
        const job = reply.json;
        if (method === 'GET' && job.status === 'done' && job.model === true && job.text) { const hostId = hostConn.hostIdOf(entry.request.bookId); if (hostId) await downloaded.putBlob(hostId, 'summary', summaryService.hash(entry.request.kind, entry.request.text), Buffer.from(JSON.stringify({ text: job.text, model: true, kind: job.kind, label: job.label, engine: job.engine || null, at: Date.now(), host: true })), 'json'); }
        return { ...job, id, host: true };
      }
      if (method === 'DELETE') return stopped;
      console.warn('[summary] the host lost the summary (' + reply.status + '); making it here');
    } catch (error) { if (method === 'DELETE') return stopped; console.warn('[summary] the host could not be reached for the summary (' + (error?.message || error) + '); making it here'); }
    const local = summaryService.summarize(entry.request); entry.local = local.id;
    return { ...local, id, host: false };
  }
  web.post('/api/summary', async (req, res) => {
    const text = String(req.body?.text || ''), kind = ['page', 'pages', 'section', 'chapter'].includes(req.body?.kind) ? req.body.kind : 'page';
    if (!text.trim()) return res.status(400).json({ error: 'There is no text to summarize.' });
    const raw = typeof req.body?.bookId === 'string' ? req.body.bookId : '', bookId = raw && /^h?[a-f0-9]{8,64}$/.test(raw) && ((localRequest(req) && hostConn.hasBook(raw)) || bookById(raw, req)) ? raw : '';
    const request = { text, kind, label: String(req.body?.label || '').slice(0, 200), title: String(req.body?.title || '').slice(0, 200), bookId };
    try {
      if (bookId && localRequest(req) && hostConn.hostIdOf(bookId)) { const fromHost = await startHostSummary(request); if (fromHost) return res.json(fromHost); }
      res.json(summaryService.summarize(request));
    } catch (error) { res.status(500).json({ error: 'The summary could not be started: ' + (error?.message || 'unknown error') + '.' }); }
  });
  web.get('/api/summary/:id', async (req, res) => {
    try { const job = hostSummaries.has(req.params.id) && localRequest(req) ? await hostSummaryJob(req.params.id, 'GET') : summaryService.job(req.params.id); if (!job) return res.status(404).json({ error: 'No such summary.' }); res.json(job); }
    catch (error) { res.status(500).json({ error: 'The summary could not be read: ' + (error?.message || 'unknown error') + '.' }); }
  });
  // Export Text (the first item of the reader's ⓘ menu): the words of the page, or of both pages, saved as a text file in the folder of the book (see text-export.cjs). Only on the computer that has the book.
  // GET export-text says what the file would be called and whether it is there already (asked before the text is read, which can take a while); POST writes it, and never over a file that is there.
  const exportBook = (req, res) => { if (!localRequest(req)) { res.status(403).json({ error: 'The text is saved on the computer that runs Leaf.' }); return null; } const b = bookById(req.params.id, req); if (!b || !b.path) { res.status(404).json({ error: 'This book is not on this computer.' }); return null; } return b; };
  web.get('/api/book/:id/export-text', async (req, res) => {
    const b = exportBook(req, res); if (!b) return;
    const plan = await textExport.planExport(b, req.query.first, req.query.last); if (!plan) return res.status(400).json({ error: 'This page cannot be given a file name.' });
    res.json({ name: plan.name, exists: plan.exists });
  });
  web.post('/api/book/:id/export-text', async (req, res) => {
    const b = exportBook(req, res); if (!b) return;
    const done = await textExport.writeExport(b, req.body?.first, req.body?.last, req.body?.text);
    if (!done.ok) return res.status({ exists: 409, name: 400, empty: 400, folder: 404, write: 500 }[done.code] || 500).json({ error: done.error, code: done.code, name: done.name });
    res.json({ ok: true, name: done.name, files: await textExport.listExports(b) });
  });
  // The text files a book has in its folder (the window shows the button under the ⓘ while there are any), and the button itself: File Explorer opens on the folder with the newest of them selected.
  web.get('/api/book/:id/exported-text', async (req, res) => { const b = exportBook(req, res); if (!b) return; res.json({ files: await textExport.listExports(b) }); });
  web.post('/api/book/:id/exported-text/show', async (req, res) => {
    const b = exportBook(req, res); if (!b) return;
    const files = await textExport.listExports(b), file = (typeof req.body?.name === 'string' ? files.find(each => each.name === req.body.name) : null) || files[0];
    if (!file) return res.status(404).json({ error: 'There is no exported text file for this book.' });
    shell.showItemInFolder(textExport.exportFilePath(b, file.name)); res.json({ ok: true, name: file.name });
  });
  // The voice reader (the speaker button at the bottom left of the reader): its voices are downloaded, chosen and deleted
  // here, and each sentence is spoken here by Piper and sent back as a WAV. Without the voices the window uses the
  // computer's own voices; the status says which.
  const voiceOnly = (req, res) => { if (!localRequest(req)) { res.status(403).json({ error: 'The voices live on the computer that runs Leaf.' }); return false; } return true; };
  web.get('/api/voice/status', (req, res) => { if (!voiceOnly(req, res)) return; res.json(voiceService.status()); });
  web.post('/api/voice/download', async (req, res) => { if (!voiceOnly(req, res)) return; res.json(await voiceService.startDownload()); });
  web.post('/api/voice/download/cancel', (req, res) => { if (!voiceOnly(req, res)) return; res.json(voiceService.cancelDownload()); });
  web.delete('/api/voice', async (req, res) => { if (!voiceOnly(req, res)) return; try { res.json(await voiceService.deleteVoices()); } catch (error) { res.status(500).json({ error: 'The voices could not be deleted: ' + (error?.message || 'unknown error') + '.' }); } });
  web.put('/api/voice/settings', (req, res) => { if (!voiceOnly(req, res)) return; res.json(voiceService.updateSettings({ voice: req.body?.voice, rate: req.body?.rate })); });
  web.post('/api/voice/say', async (req, res) => {
    if (!voiceOnly(req, res)) return;
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'There is nothing to say.' });
    try { const wav = await voiceService.say(text); res.setHeader('Cache-Control', 'no-store'); res.type('audio/wav').send(wav); }
    catch (error) { res.status(error?.code === 'NO_VOICES' ? 503 : 500).json({ error: error?.message || 'The sentence could not be spoken.', code: error?.code || null }); }
  });
  web.delete('/api/summary/:id', async (req, res) => {
    try { const job = hostSummaries.has(req.params.id) && localRequest(req) ? await hostSummaryJob(req.params.id, 'DELETE') : summaryService.cancelJob(req.params.id); if (!job) return res.status(404).json({ error: 'No such summary.' }); res.json(job); }
    catch (error) { res.status(500).json({ error: 'The summary could not be stopped: ' + (error?.message || 'unknown error') + '.' }); }
  });
  web.put('/api/book/:id/first-page', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'A host\'s books are examined on the host.' });
    const b = catalog.find(x => x.id === req.params.id); if (!b) return res.sendStatus(404);
    const given = req.body && typeof req.body === 'object' ? req.body : {};
    b.firstPage = given.failed ? { failed: true, reason: String(given.reason || '').slice(0, 200), at: Date.now() }
      : { words: Math.max(0, Math.min(100000, Math.round(Number(given.words) || 0))), hasTitle: given.hasTitle === true, declared: given.declared === true, textSource: ['layer', 'ocr', 'none'].includes(given.textSource) ? given.textSource : 'none', at: Date.now() };
    if (!(Number(b.pageCount) > 0) && Number.isInteger(given.pageCount) && given.pageCount > 0) b.pageCount = given.pageCount;
    persist(false); res.json(b);
    // The cover is settled in the background (it may download a picture); the window reads the library again when the revision moves.
    // A first page that the window looked at after Cancel was pressed on the search is kept, and its cover is settled by the next search (resumeCovers), not now.
    if (given.settle === false) return;
    metadataMatcher.settleCover(b).then(() => metadataChanged(b)).catch(error => console.warn('The cover of ' + b.filename + ' could not be settled:', error));
  });
  web.put('/api/settings/metadata', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    const was = metadataSettings; metadataSettings = sanitizeMetadataSettings({ ...metadataSettings, ...(req.body || {}), keys: { ...metadataSettings.keys, ...((req.body || {}).keys || {}) } });
    try { persist(false); } catch (error) { metadataSettings = was; return res.status(500).json({ error: 'The setting could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    res.json({ metadataSettings });
  });
  web.post('/api/book/:id/match', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'A host\'s book is matched on the host.' });
    const b = catalog.find(x => x.id === req.params.id); if (!b) return res.sendStatus(404);
    if (metadataMatcher.status().running) return res.status(409).json({ error: 'Books are being matched right now; try again when that has finished.' });
    try { if (!(await metadataMatcher.online())) return res.status(503).json({ error: 'No internet connection: the catalogs cannot be reached right now.' }); await metadataMatcher.matchOne(b, { force: true }); metadataChanged(b); persist(false); res.json(b); }
    catch (error) { res.status(502).json({ error: 'The catalogs could not be searched: ' + (error?.message || 'unknown error') }); }
  });
  // The size of the covers (the slider at the top of the library): kept by the app in ui-settings.json, for this computer's own window only (see ui-settings.cjs).
  web.get('/api/settings/cover-size', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be read on this computer.' });
    res.json({ coverZoom, coverZoomAt });
  });
  web.put('/api/settings/cover-size', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    const value = uiSettings.savedCoverZoom(req.body?.value);
    if (value === null) return res.status(400).json({ error: 'Send a number from 0 to 100.' });
    const at = uiSettings.savedTime(req.body?.at) || Date.now();   // (the time the window chose it: the window compares it with its own copy at the next start)
    try { uiSettings.write(path.dirname(statePath), { coverZoom: value, coverZoomAt: at }); } catch (error) { return res.status(500).json({ error: 'The size could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    coverZoom = value; coverZoomAt = at;
    res.json({ coverZoom, coverZoomAt });
  });
  // The graphics card (1.8.86): whether this computer has one the heavy work can use, and whether the person wants it used (Settings > Application, at the top).
  web.get('/api/gpu', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be seen on this computer.' }); res.json({ ...(gpuInfo || { available: false, name: '', reason: 'The graphics card is still being looked for.' }), useGpu, colorEngine: colorizer.status().engine }); });
  web.put('/api/settings/gpu', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Send true or false.' });
    const was = useGpu; useGpu = req.body.enabled;
    try { persist(false); } catch (error) { useGpu = was; return res.status(500).json({ error: 'The setting could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    if (was !== useGpu) { try { colorizer.unload(); } catch {} summaryService.gpuChanged().catch(() => {}); }   // (the models load again with or without the graphics card at the next page, the next summary)
    res.json({ useGpu, ...(gpuInfo || {}) });
  });
  web.put('/api/settings/tray', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Send true or false.' });
    const was = minimizeToTray; minimizeToTray = req.body.enabled;
    try { persist(false); } catch (error) { minimizeToTray = was; return res.status(500).json({ error: 'The setting could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    applyTray();
    res.json({ minimizeToTray, trayWorks: !minimizeToTray || trayController.ready() });
  });
  web.put('/api/settings/startup', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Send true or false.' });
    const was = startOnLogin; startOnLogin = req.body.enabled;
    try { persist(false); } catch (error) { startOnLogin = was; return res.status(500).json({ error: 'The setting could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    res.json({ startOnLogin, ...applyStartOnLogin() });
  });
  web.post('/api/settings/cache-trash/empty', async (_req, res) => {
    let removed = 0; const activeBookIds = new Set(catalog.map(book => book.id));
    for (const entry of Object.values(deletedLibraryCaches)) {
      for (const id of entry.bookIds || []) if (/^[a-f0-9]{20}$/.test(id) && !activeBookIds.has(id)) { try { await fsp.unlink(coverPathFor(id)); removed++; } catch (error) { if (error.code !== 'ENOENT') console.warn('Could not remove a deleted-library cover cache:', error.message); } }
      for (const id of entry.folderCoverIds || []) if (/^[a-f0-9]{20}$/.test(id)) { try { await fsp.unlink(folderCoverPathFor(id)); removed++; } catch (error) { if (error.code !== 'ENOENT') console.warn('Could not remove a deleted-library folder cache:', error.message); } }
    }
    deletedLibraryCaches = {}; persist(); res.json({ removed, cacheTrashCount: 0 });
  });
  // "Scan library" in this computer's own window scans this computer's folders and, at the same time, asks the host library it is connected to (if any) to scan its folders, then takes the host's new list (see hostConn.scan);
  // the reply says how many books are new here and what the host did. A computer connected to this one asks only for this computer's folders to be scanned (its own window then shows the new books and makes their covers).
  web.post('/api/scan', async (req, res) => {
    try {
      if (!localRequest(req)) { await scanLibrary(); remoteWrote(req); return res.json({ ok: true, books: catalog.length }); }
      // Scan library also takes up the covers of a shared library that Cancel on their bar left (host-covers.cjs).
      try { hostCovers.resume(); } catch {}
      const had = new Set(catalog.map(book => book.id)), [, hosted] = await Promise.all([scanLibrary(), hostConn.scan()]), state = hostConn.publicState();
      res.json({ ...libraryReply(true), scan: { added: catalog.filter(book => !had.has(book.id)).length, host: state.saved ? { name: state.name, ...hosted } : null } });
    } catch (error) { res.status(500).json({ error: 'The library could not be scanned: ' + (error?.message || 'unknown error') + '.' }); }
  });
  web.post('/api/folder/open', async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'File Explorer can only open on the Leaf computer.' });
    const folder = physicalFolderFor(req.body?.folder); if (!folder || !fs.existsSync(folder)) return res.status(404).json({ error: 'This folder is no longer available.' });
    const error = await shell.openPath(folder); if (error) return res.status(500).json({ error }); res.json({ ok: true });
  });
  // Series in the All Books view are grouped automatically from their titles (see collections in the renderer);
  // a collection the reader has split apart stays apart, by its key, until it is grouped again.
  // The list of duplicate files (same title, about the same page count) found by the library view. It is kept in
  // the library state and written out as a plain-text list beside the cover scan log.
  web.put('/api/duplicates', async (req, res) => {
    const groups = Array.isArray(req.body?.groups) ? req.body.groups.slice(0, 5000) : [];
    duplicates = groups.map(group => ({ title: String(group?.title || '').slice(0, 300), books: (Array.isArray(group?.books) ? group.books : []).slice(0, 200).map(id => String(id)).filter(id => catalog.some(book => book.id === id)) })).filter(group => group.books.length >= 2);
    persist();
    try {
      const lines = ['Leaf Book Library — duplicate files', 'Books that share a title and have about the same number of pages (within ' + 10 + '). Updated ' + new Date().toLocaleString() + '.', ''];
      for (const group of duplicates) { lines.push(group.title); for (const id of group.books) { const book = catalog.find(item => item.id === id); if (book) lines.push('    ' + book.path + (book.pageCount ? '  (' + book.pageCount + ' pages)' : '')); } lines.push(''); }
      if (!duplicates.length) lines.push('No duplicates found.');
      await fsp.writeFile(duplicatesListPathFor(), lines.join('\n'), 'utf8');
    } catch (error) { console.warn('Could not write the duplicates list:', error); }
    res.json({ duplicates });
  });
  // The filter cache: which books each All Books filter shows (formats, lengths, unread, reading, finished), computed by the
  // library view and kept here so the next launch starts from it. A signature of the books it was built from tells
  // the view whether it is still current.
  web.put('/api/filter-cache', (req, res) => {
    const body = req.body || {}, ids = id => (Array.isArray(id) ? id : []).map(String).filter(value => !/^h[a-f0-9]{8,64}$/.test(value)).slice(0, 100000), lists = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {}).slice(0, 40).map(([label, list]) => [String(label).slice(0, 40), ids(list)]));
    filterCache = { signature: String(body.signature || '').slice(0, 64), unread: ids(body.unread), reading: ids(body.reading), finished: ids(body.finished), format: lists(body.format), length: lists(body.length), updatedAt: Date.now() };
    persist(); res.json({ ok: true });
  });
  web.put('/api/collections/split', (req, res) => {
    const key = typeof req.body?.key === 'string' ? req.body.key.trim().slice(0, 300) : '', split = req.body?.split !== false;
    if (!key) return res.status(400).json({ error: 'Collection key is missing.' });
    splitCollections = splitCollections.filter(item => item !== key); if (split) { splitCollections.push(key); favoriteCollectionsModel.forget(favoriteCollections, 's:' + key); }
    persist(); res.json({ splitCollections, favoriteCollections: favoriteCollectionsModel.listFor(favoriteCollections, homeProfile, { local: localRequest(req), collectionIds: new Set(userCollections.map(item => item.id)) }) });
  });
  // A collection made a favorite, or not (1.9.11): a series ("s:" and its key) or a collection of the person's ("u:" and its id), for the profile of this computer's window. Only the computer that has the library changes them.
  web.put('/api/favorite-collections', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'The favorite collections can only be changed on the computer that has the library.' });
    const made = favoriteCollectionsModel.set(favoriteCollections, homeProfile, req.body?.key, req.body?.favorite !== false, { collectionIds: new Set(userCollections.map(item => item.id)) });
    if (made.error) return res.status(400).json({ error: made.error });
    persist(false); res.json({ favoriteCollections: made.list });
  });
  // Collections the person makes (⋮ on a cover > Add to Collection). Only the computer that has the library changes them; other computers do not see them.
  const collectionsReply = extra => ({ ...extra, userCollections });
  const ownerOnly = (req, res) => { if (localRequest(req)) return false; res.status(403).json({ error: 'Collections can only be changed on the computer that has the library.' }); return true; };
  const collectionId = () => 'c' + crypto.randomBytes(8).toString('hex');
  web.post('/api/collections', (req, res) => {
    if (ownerOnly(req, res)) return;
    const made = userCollectionsModel.create(userCollections, req.body?.name, Date.now(), collectionId);
    if (made.error) return res.status(400).json({ error: made.error });
    const bookId = typeof req.body?.bookId === 'string' ? req.body.bookId : '';
    if (bookId && (catalog.some(book => book.id === bookId) || hostConn.hasBook(bookId))) for (const id of userCollectionsModel.families(catalog).get(bookId) || [bookId]) userCollectionsModel.addBook(userCollections, made.collection.id, id, Date.now());
    persist(); res.json(collectionsReply({ collection: made.collection }));
  });
  web.put('/api/collections/:id', (req, res) => {
    if (ownerOnly(req, res)) return;
    const done = userCollectionsModel.rename(userCollections, req.params.id, req.body?.name, Date.now());
    if (!done) return res.status(404).json({ error: 'This collection no longer exists.' });
    if (done.error) return res.status(400).json({ error: done.error });
    persist(); res.json(collectionsReply({ collection: done.collection }));
  });
  web.delete('/api/collections/:id', (req, res) => {
    if (ownerOnly(req, res)) return;
    if (!userCollectionsModel.remove(userCollections, req.params.id)) return res.status(404).json({ error: 'This collection no longer exists.' });
    persist(); res.json(collectionsReply({ removed: true }));
  });
  web.post('/api/collections/:id/books', (req, res) => {
    if (ownerOnly(req, res)) return;
    const bookId = typeof req.body?.bookId === 'string' ? req.body.bookId : '';
    if (!catalog.some(book => book.id === bookId) && !hostConn.hasBook(bookId)) return res.status(404).json({ error: 'This book is no longer in the library.' });
    let done = null, added = false;
    for (const id of userCollectionsModel.families(catalog).get(bookId) || [bookId]) { const step = userCollectionsModel.addBook(userCollections, req.params.id, id, Date.now()); if (!step) return res.status(404).json({ error: 'This collection no longer exists.' }); if (step.error && id === bookId) return res.status(400).json({ error: step.error }); added = added || step.added; done = step; }
    done = { collection: done.collection, added };
    if (done.added) persist();
    res.json(collectionsReply({ collection: done.collection, added: done.added }));
  });
  web.delete('/api/collections/:id/books/:bookId', (req, res) => {
    if (ownerOnly(req, res)) return;
    let done = null, removed = false;
    for (const id of userCollectionsModel.families(catalog).get(req.params.bookId) || [req.params.bookId]) { const step = userCollectionsModel.removeBook(userCollections, req.params.id, id, Date.now()); if (!step) return res.status(404).json({ error: 'This collection no longer exists.' }); removed = removed || step.removed; done = step; }
    done = { collection: done.collection, removed };
    if (done.removed) persist();
    res.json(collectionsReply({ collection: done.collection, removed: done.removed }));
  });
  web.put('/api/folder/rename', async (req, res) => {
    const display = String(req.body?.folder || ''), physical = physicalFolderFor(display), name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!physical || !fs.existsSync(physical)) return res.status(404).json({ error: 'This folder is no longer available.' });
    if (!validDisplayName(name)) return res.status(400).json({ error: 'Enter a folder name up to 80 characters without slashes.' });
    const root = rootForFolder(physical); if (!root || path.resolve(root) === path.resolve(physical)) return res.status(400).json({ error: 'Library root names are managed in Settings.' });
    const parent = path.dirname(physical), siblings = await fsp.readdir(parent, { withFileTypes: true }).catch(() => []);
    for (const sibling of siblings) { if (!sibling.isDirectory()) continue; const siblingPath = path.join(parent, sibling.name); if (path.resolve(siblingPath) === path.resolve(physical)) continue; const siblingName = folderNames[siblingPath] || sibling.name; if (siblingName.toLocaleLowerCase() === name.toLocaleLowerCase()) return res.status(409).json({ error: 'A folder with that name already exists here.' }); }
    if (name === path.basename(physical)) delete folderNames[physical]; else folderNames[physical] = name;
    await scanLibrary(); const newFolder = Object.entries(folderLocations).find(([, folder]) => path.resolve(folder) === path.resolve(physical))?.[0] || display;
    res.json({ oldFolder: display, folder: newFolder, books: clientBooks(true).concat(hostBooksShown()), folderCoverUrls: folderCoverUrlMap() });
  });
  web.put('/api/folder/cover', async (req, res) => {
    const folder = physicalFolderFor(req.body?.folder); if (!folder || !fs.existsSync(folder)) return res.status(404).json({ error: 'This folder is no longer available.' });
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(req.body?.data || ''));
    if (!match) return res.status(400).json({ error: 'Choose a JPEG or another image format Leaf can convert.' });
    const image = Buffer.from(match[1], 'base64'); if (!image.length || image.length > 1400000) return res.status(413).json({ error: 'The folder cover image is too large.' });
    try { const id = folderCoverIdFor(folder), target = folderCoverPathFor(id); await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.writeFile(target, image); folderCovers[folder] = id; persist(); res.json({ folderCoverUrls: folderCoverUrlMap() }); }
    catch (error) { res.status(500).json({ error: 'Could not save the folder cover: ' + error.message }); }
  });
  web.get('/api/folder-cover/:id', (req, res) => { if (!/^[a-f0-9]{20}$/.test(req.params.id)) return res.sendStatus(404); const target = folderCoverPathFor(req.params.id); if (!fs.existsSync(target)) return res.sendStatus(404); res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=86400'); res.sendFile(target); });
  web.post('/api/book/:id/open', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.status(404).json({ error: 'This book is no longer in the library.' }); if (!fs.existsSync(b.path)) return res.status(410).json({ error: 'This book file is no longer available. It may have been moved or deleted from your computer.' }); b.lastOpenedAt = openedAt(req.body, b); shareReadingState(b); persist(false); remoteWrote(req); noteCopyChange(b, req); res.json(b); });
  // A copy of a PDF with the reader's pen markings written into it (the reader has pdf.js append them to the file's own bytes): a new file in the
  // folder of the original, which itself is never changed. Only this computer may do it; another computer reading a shared library downloads the copy instead.
  web.post('/api/book/:id/annotated', express.raw({ type: () => true, limit: '1100mb' }), foreignSpan, async (req, res) => {
    const b = bookById(req.params.id, req); if (!b) return res.status(404).json({ error: 'This book is no longer in the library.' });
    // A PDF (pen markings, turned pages) or a picture that was turned.
    const pictureTypes = { jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff], png: [0x89, 0x50, 0x4e, 0x47], webp: [0x52, 0x49, 0x46, 0x46] };
    const extension = String(req.query.ext || '').toLowerCase(), isPicture = ['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF'].includes(b.format);
    if (b.format !== 'PDF' && !isPicture) return res.status(400).json({ error: 'Markings can only be saved for PDF books and pictures.' });
    const bytes = req.body;
    if (b.format === 'PDF') { if (!Buffer.isBuffer(bytes) || bytes.length < 64 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') return res.status(400).json({ error: 'The markings did not arrive as a PDF.' }); }
    else if (!pictureTypes[extension] || !Buffer.isBuffer(bytes) || bytes.length < 16 || !pictureTypes[extension].every((value, index) => bytes[index] === value)) return res.status(400).json({ error: 'The turned picture did not arrive as a picture.' });
    // Sent with "replace": the markings go over the marked up copy the book already has (the copy a client made of a downloaded book, sent again after more markings), which keeps its place and its card.
    if (String(req.query.replace || '') === '1' && !b.loose) {
      const wanted = b.format === 'PDF' ? '.pdf' : '.' + extension, standing = markedUpStandIn(b), existing = standing !== b && path.extname(standing.path).toLowerCase() === wanted && fileMayExist(standing.path) ? standing : null;
      if (existing) {
        const temp = existing.path + '.' + crypto.randomBytes(4).toString('hex') + '.saving';
        try { await fsp.writeFile(temp, bytes); await fsp.rename(temp, existing.path); }
        catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); return res.status(500).json({ error: 'The copy could not be written over: ' + (error?.message || 'unknown error') + '.' }); }
        try { const stat = await fsp.stat(existing.path); existing.bytes = stat.size; existing.modified = stat.mtimeMs; } catch {}
        persist(); if (!localRequest(req)) notifyLibraryChanged();
        return res.json({ ok: true, replaced: true, name: path.basename(existing.path), id: existing.id, ...(localRequest(req) ? { library: libraryReply(true) } : {}) });
      }
    }
    const dir = path.dirname(b.path); let target = '', n = 1;
    do { target = path.join(dir, markedUp.markedUpCopyName(path.basename(b.path), n, b.format === 'PDF' ? '' : extension)); n++; } while (fs.existsSync(target) && n < 1000);
    if (fs.existsSync(target)) return res.status(409).json({ error: 'There are already too many marked up copies of this book in its folder.' });
    const temp = target + '.' + crypto.randomBytes(4).toString('hex') + '.saving';
    try {
      await fsp.writeFile(temp, bytes);
      // Linking is atomic and fails when the name is taken: two copies that arrive together get two names (a rename would let the second overwrite the first). A drive that cannot link renames instead.
      for (;;) {
        try { await fsp.link(temp, target); break; }
        catch (error) {
          if (error.code === 'EEXIST' && n < 1000) { target = path.join(dir, markedUp.markedUpCopyName(path.basename(b.path), n, b.format === 'PDF' ? '' : extension)); n++; continue; }
          if (['EPERM', 'ENOSYS', 'EXDEV', 'EMLINK', 'ENOTSUP'].includes(error.code) && !fs.existsSync(target)) { await fsp.rename(temp, target); break; }
          throw error;
        }
      }
      await fsp.rm(temp, { force: true });
    }
    catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); return res.status(500).json({ error: 'The copy could not be written: ' + (error?.message || 'unknown error') + '.' }); }
    // A book that was opened from outside the library has no card to stand in for: its copy is just a file beside it.
    const annotatedReply = () => ({ ok: true, name: path.basename(target), ...(localRequest(req) ? { library: libraryReply(true) } : {}) });
    if (b.loose) return res.json(annotatedReply());
    // From here the copy exists. It stands in for the original in the library: it starts with the original's details and reading state, and the original is left out while the copy is there.
    await registerMarkedUpCopy(b, target);
    if (!localRequest(req)) notifyLibraryChanged();   // the copy came from another computer: this computer's window shows it now
    noteCopyChange(b, req);
    res.json({ ...annotatedReply(), id: idFor(target) });
  });
  // Edit > Delete Pages / Move Pages (1.9.13). The reader changes the pages with PDF.js and sends the new PDF here: it becomes a book of its own (a file in Leaf's folder and a record in memory, never in the library)
  // that the reader opens in place of the book. Only this computer may do it. When the book is closed and the person says Yes, the changed book is kept as the marked up copy of the book (written over the copy the book
  // already has); No throws it away.
  web.post('/api/page-edit', express.raw({ type: () => true, limit: '1100mb' }), async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'The pages of a book can only be changed on the computer that has the book.' });
    const base = bookById(String(req.query.base || ''), req);
    if (!base || base.remote || base.pageEditOf) return res.status(404).json({ error: 'This book is no longer in the library.' });
    if (base.format !== 'PDF') return res.status(400).json({ error: 'Only the pages of a PDF can be changed.' });
    try {
      const record = await pageEditBooks.create(base, req.body, { pages: Number(req.query.pages), page: Number(req.query.page), layout: readingLayouts.has(String(req.query.layout || '')) ? String(req.query.layout) : '' });
      const previous = pageEditBooks.get(String(req.query.from || '')); if (previous && previous.pageEditOf === record.pageEditOf) record.readSeconds = Number(previous.readSeconds) || 0;   // (a change of a changed book keeps the time read in the one before)
      res.json({ ok: true, book: record });
    }
    catch (error) { res.status(error.status || 500).json({ error: error.status ? error.message : 'The changed pages could not be kept: ' + (error?.message || 'unknown error') + '.' }); }
  });
  web.delete('/api/page-edit/:id', async (req, res) => {
    if (!localRequest(req)) return res.sendStatus(403);
    const id = String(req.params.id), edit = pageEditBooks.get(id);
    if (edit && String(req.query.carry || '') === '1' && Number(edit.readSeconds) > 0) { const base = bookById(edit.pageEditOf, req); if (base) { base.readSeconds = (Number(base.readSeconds) || 0) + Number(edit.readSeconds); shareReadingState(base); saveSoon(); } }   // ("No": the time was read all the same)
    await closeBookHandle(id); colorizer.forget(id).catch(() => {}); findings.forget(id).catch(() => {}); res.json({ ok: true, removed: await pageEditBooks.remove(id) });
  });
  // "Yes": the changed book (the file made when the pages were changed, or the PDF sent with this request when the person marked it with the pen or turned it afterwards) is kept. Reading time, place and layout go with it.
  web.post('/api/page-edit/:id/save', express.raw({ type: () => true, limit: '1100mb' }), async (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'The pages of a book can only be changed on the computer that has the book.' });
    const edit = pageEditBooks.get(String(req.params.id));
    if (!edit) return res.status(404).json({ error: 'The changed pages are no longer there.' });
    const base = bookById(edit.pageEditOf, req);
    if (!base) return res.status(404).json({ error: 'The book these pages belong to is no longer in the library.' });
    const sent = Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : null;
    if (sent && !pageEdits.isPdfBytes(sent)) return res.status(400).json({ error: 'The changes did not arrive as a PDF.' });
    const write = async temp => { if (sent) await fsp.writeFile(temp, sent); else await fsp.copyFile(edit.path, temp); };
    const freshCover = async book => { if (book.customCover || book.metadataCover) return; try { await fsp.unlink(coverPathFor(book.id)); } catch {} book.coverGenerated = false; book.coverStamp = Date.now(); delete book.firstPage; };   // (the cover scan makes it again from the new first page)
    try {
      let replaced = false, target = '', id = '';
      if (base.loose) {   // (a book opened from outside the library has no card: its copy is a file beside it)
        const choice = pageEdits.chooseLooseTarget(base, markedUp);
        if (choice.file) { await replaceFile(choice.file, write); target = choice.file; replaced = true; } else target = await writeBesideOriginal(base, choice.name, write);
        id = idFor(target);
      } else {
        const choice = pageEdits.chooseTarget(base, markedUpStandIn(base)), standing = choice.kind === 'copy' && path.extname(choice.book.path).toLowerCase() === '.pdf' && fileMayExist(choice.book.path) ? choice.book : null;
        if (standing) {
          await replaceFile(standing.path, write); target = standing.path; id = standing.id; replaced = true;
          const live = catalogBook(standing.id) || standing;   // (a scan while the file was written has made new records)
          try { const stat = await fsp.stat(standing.path); live.bytes = stat.size; live.modified = stat.mtimeMs; } catch {}
          pageEdits.carryReading(edit, live); await freshCover(live); colorizer.forget(live.id).catch(() => {}); findings.forget(live.id).catch(() => {}); persist(); noteCopyChange(live, req);
        } else {
          target = await writeBesideOriginal(base, n => markedUp.markedUpCopyName(path.basename(base.path), n, ''), write); id = idFor(target);
          await registerMarkedUpCopy(base, target); noteCopyChange(base, req);
          const copy = catalog.find(item => item.path === target); if (copy) { pageEdits.carryReading(edit, copy); await freshCover(copy); persist(); }
        }
      }
      await closeBookHandle(edit.id); colorizer.forget(edit.id).catch(() => {}); findings.forget(edit.id).catch(() => {}); await pageEditBooks.remove(edit.id);
      res.json({ ok: true, replaced, name: path.basename(target), id, library: libraryReply(true) });
    } catch (error) { res.status(500).json({ error: 'The changes could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
  });
  // Annotations of a text book (an EPUB, KEPUB, MOBI, AZW3, AZW or FB2). They are kept with the book's record and shared with its marked up copy, or with its original when the
  // book is the copy; the first annotation of a book of the library has a copy of the file written beside it ("<name> (with annotations).epub"), which carries the annotations
  // in itself (annotation-copies.cjs) and stands in for the original — the original is never touched. The reply is the book, with the library when a copy was made.
  web.put('/api/book/:id/annotations', async (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); const given = req.body?.annotations; if (!Array.isArray(given) || given.length > annotationCopies.MAX_ANNOTATIONS) return res.status(400).json({ error: 'The saved annotations are not valid.' }); b.annotations = annotationCopies.sanitizeAnnotations(given); let created = null; try { created = await keepAnnotationCopies(b); } catch (error) { console.warn('The annotated copy of ' + b.filename + ' could not be kept:', error); } persist(false); noteCopyChange(b, req); if (created && !localRequest(req)) notifyLibraryChanged(); res.json({ ...b, ...(created && localRequest(req) ? { library: libraryReply(true) } : {}) }); });
  web.delete('/api/book/:id', (req, res) => { const index = catalog.findIndex(x => x.id === req.params.id); if (index < 0) return res.sendStatus(404); const [book] = catalog.splice(index, 1); addedFiles = addedFiles.filter(file => !samePath(file, book.path)); excludedBookIds.add(book.id); userCollectionsModel.dropBook(userCollections, book.id); if (lastReading?.id === book.id) lastReading = null; persist(); res.json({ id: book.id, removed: true }); });
  require('./rar/rar-routes.cjs').registerRarRoutes({ web, bookById, client: rarClient, isRarFile: rarReader.isRarFile, log: (...args) => console.warn(...args) });
  require('./zip/zip-routes.cjs').registerZipRoutes({ web, bookById, client: zipClient, isZipFile: zipReader.isZipFile, log: (...args) => console.warn(...args) });
  web.get('/api/book/:id/file', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.status(404).json({ error: 'This book is no longer in the library.' }); if (!fs.existsSync(b.path)) return res.status(410).json({ error: 'This book file is no longer available. It may have been moved or deleted from your computer.' }); if (b.audio?.tracks) return res.status(409).json({ error: 'An audiobook made of several files cannot be downloaded yet. It can be listened to from the shared library.' }); if (b.format === 'PDF') return sendPdfFile(req, res, b); const mime = ({ PDF: 'application/pdf', EPUB: 'application/epub+zip', KEPUB: 'application/epub+zip', CBZ: 'application/vnd.comicbook+zip', ZIP: 'application/zip', FB2: 'application/x-fictionbook+xml', JPG: 'image/jpeg', JPEG: 'image/jpeg', PNG: 'image/png', GIF: 'image/gif', WEBP: 'image/webp', BMP: 'image/bmp', AVIF: 'image/avif', ...audioFiles.MIME })[b.format] || 'application/octet-stream'; res.setHeader('Content-Type', mime); res.setHeader('Accept-Ranges', 'bytes'); res.sendFile(b.path, { acceptRanges: true }, error => { if (error) { console.error('Book file transfer failed:', error.message); if (!res.headersSent) res.status(error.statusCode || 500).json({ error: 'Could not read this book file.' }); } }); });
  // The sound of an audiobook (1.9.52): the book's files one by one (a single file is track 0), with HTTP ranges so that the player can seek; and what the player needs to know about it.
  web.get('/api/book/:id/audio-info', async (req, res) => { const b = bookById(req.params.id, req); if (!b || !audioFiles.isAudioFormat(b.format)) return res.sendStatus(404); if (!fs.existsSync(b.path)) return res.status(410).json({ error: 'This audiobook is no longer available. It may have been moved or deleted from your computer.' }); try { res.json(await audioInfoFor(b)); } catch (error) { res.status(500).json({ error: 'The audiobook could not be read.' }); } });
  web.get('/api/book/:id/audio-track', (req, res) => {
    const b = bookById(req.params.id, req); if (!b || !audioFiles.isAudioFormat(b.format)) return res.sendStatus(404);
    const index = Math.max(0, Math.floor(Number(req.query.i) || 0)), tracks = b.audio?.tracks, file = tracks ? (tracks[index] ? path.join(b.audio.dir, tracks[index].n) : '') : (index === 0 ? b.path : '');
    if (!file) return res.sendStatus(404); if (!fs.existsSync(file)) return res.status(410).json({ error: 'This audio file is no longer available. It may have been moved or deleted from your computer.' });
    res.setHeader('Content-Type', audioFiles.MIME[path.extname(file).slice(1).toUpperCase()] || 'application/octet-stream'); res.setHeader('Accept-Ranges', 'bytes');
    res.sendFile(file, { acceptRanges: true, dotfiles: 'allow' }, error => { if (error) { console.error('Audio transfer failed:', error.message); if (!res.headersSent) res.status(error.statusCode || 500).json({ error: 'Could not read this audio file.' }); } });
  });
  web.get('/api/book/:id/cover', async (req, res) => {
    const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404);   // (a marked up copy another profile made is found too: the computer that asks as that profile gets its cover)
    const localCover = coverPathFor(b.id); if (fs.existsSync(localCover)) { res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'public, max-age=86400'); return res.sendFile(localCover); }
    if (!b.cover || !bookMetadata.safeAddress(b.cover)) return res.sendStatus(404);
    try { const image = await fetch(b.cover, { headers: { 'User-Agent': 'LeafBookLibrary/1.0' }, signal: AbortSignal.timeout(15000) }), type = String(image.headers.get('content-type') || 'image/jpeg'); if (!image.ok || !/^image\//i.test(type)) return res.sendStatus(404); const bytes = Buffer.from(await image.arrayBuffer()); if (bytes.length > 8 * 1024 * 1024) return res.sendStatus(404); res.setHeader('Content-Type', type); res.setHeader('Cache-Control', 'public, max-age=86400'); res.send(bytes); } catch { res.sendStatus(502); }
  });
  web.put('/api/book/:id/cover', async (req, res) => {
    const b = catalog.find(x => x.id === req.params.id); if (!b) return res.sendStatus(404);
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(req.body?.data || ''));
    if (!match) return res.status(400).json({ error: 'A JPEG cover image is required.' });
    const image = Buffer.from(match[1], 'base64'); if (!image.length || image.length > 1400000) return res.status(413).json({ error: 'The generated cover image is too large.' });
    try {
      // A cover from the catalogues stays; the cover scan's first page does not replace it (a picture chosen in the editor does).
      if (bookMetadata.hasCoverChoice(b) && req.body?.custom !== true && fs.existsSync(coverPathFor(b.id))) { b.coverGenerated = true; return res.json(b); }
      const target = coverPathFor(b.id); await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.writeFile(target, image); b.coverGenerated = true; if (req.body?.custom === true) b.metadataCover = false;
      // A picture chosen in the book editor is remembered as such; the stamp changes the cover's address so a cached copy is not shown.
      if (req.body?.custom === true) { b.customCover = true; b.coverStamp = Date.now(); }
      if (req.body?.custom === true) { metadataChanged(b); persist(); } else persistSoon(); res.json(b);
    }
    catch (error) { res.status(500).json({ error: 'Could not save the generated cover: ' + error.message }); }
  });
  // Puts back the cover Leaf makes from the book itself: the chosen picture is removed and the reader's cover scan makes a new one.
  web.delete('/api/book/:id/cover', async (req, res) => {
    const b = catalog.find(x => x.id === req.params.id); if (!b) return res.sendStatus(404);
    try { await fsp.unlink(coverPathFor(b.id)); } catch (error) { if (error.code !== 'ENOENT') return res.status(500).json({ error: 'Could not remove the cover: ' + error.message }); }
    b.coverGenerated = false; b.customCover = false; b.metadataCover = false; b.coverStamp = Date.now(); metadataChanged(b); persist(); res.json(b);
  });
  // The reader's slow-loading log: when a book takes more than a few seconds to open, the reader reports what it
  // was doing and what it was waiting for, so a book that gets stuck can be understood afterwards.
  web.post('/api/reader-log', async (req, res) => {
    const lines = (Array.isArray(req.body?.lines) ? req.body.lines : [String(req.body?.line || '')]).map(line => String(line).replace(/[\r\n]+/g, ' ').slice(0, 2000)).filter(Boolean).slice(0, 40);
    if (!lines.length) return res.status(400).json({ error: 'Nothing to log.' });
    const stamp = new Date().toLocaleString('sv-SE');
    try {
      const file = readerLogPathFor();
      if (!fs.existsSync(file)) await fsp.writeFile(file, 'Leaf Book Library — reader log\nBooks that took more than three seconds to open, with what the reader was doing and waiting for at the time.\n\n', 'utf8');
      await fsp.appendFile(file, lines.map(line => stamp + '  ' + line).join('\n') + '\n', 'utf8');
      const stat = await fsp.stat(file); if (stat.size > 4 * 1024 * 1024) { const text = await fsp.readFile(file, 'utf8'); await fsp.writeFile(file, text.slice(-2 * 1024 * 1024), 'utf8'); }
    } catch (error) { console.warn('Could not write the reader log:', error); }
    res.json({ ok: true });
  });
  web.post('/api/cover-log', async (req, res) => {
    const event = req.body?.event;
    if (!['started', 'stalled', 'completed', 'failed', 'summary'].includes(event)) return res.status(400).json({ error: 'Choose a valid cover scan event.' });
    const stamp = new Date().toLocaleString('sv-SE'), describe = book => `"${String(book.title || book.filename).slice(0, 120)}" (${book.format}) — ${String(book.filename).slice(0, 200)}`;
    let text;
    if (event === 'summary') {
      const ids = Array.isArray(req.body?.failedIds) ? req.body.failedIds.map(String).slice(0, 5000) : [], failed = ids.map(id => catalog.find(item => item.id === id)).filter(Boolean), reasons = req.body?.reasons && typeof req.body.reasons === 'object' ? req.body.reasons : {};
      const left = Math.max(0, Math.floor(Number(req.body?.left) || 0)), lines = [`${'─'.repeat(78)}`, `${stamp}  COVER SCAN ${left ? 'STOPPED' : 'FINISHED'} — ${Math.max(0, Number(req.body?.scanned) || 0)} book(s) checked, ${Math.max(0, Number(req.body?.found) || 0)} cover(s) found, ${failed.length} unavailable${left ? ', ' + left + ' not scanned (the scan was stopped from its bar)' : ''}`];
      if (failed.length) { lines.push('Books with no usable cover (no cover image could be made from the file):'); failed.forEach((book, index) => { lines.push(`  ${index + 1}. ${describe(book)}`); lines.push(`     file:   ${book.path}`); lines.push(`     reason: ${String(reasons[book.id] || 'No cover image could be extracted.').slice(0, 500)}`); }); lines.push('These books still work; use "Identify book" to fetch a cover online, or set one from the book menu.'); }
      else if (!left) lines.push('Every book has a cover.');
      if (left) lines.push('The books that were not scanned are scanned by the next Scan library, or the next time Leaf starts.');
      lines.push('─'.repeat(78));
      text = lines.join('\n') + '\n';
    } else {
      const book = catalog.find(item => item.id === req.body?.bookId);
      if (!book) return res.sendStatus(404);
      const elapsed = Math.max(0, Number(req.body?.elapsedMs) || 0), took = event === 'started' ? '' : ` — ${(elapsed / 1000).toFixed(1)} s`, message = String(req.body?.message || '').slice(0, 500);
      text = `${stamp}  ${event === 'failed' ? 'UNAVAILABLE' : event.toUpperCase().padEnd(11)}  ${describe(book)}${took}${message ? ' — ' + message : ''}${event === 'failed' ? `\n${' '.repeat(34)}file: ${book.path}` : ''}\n`;
    }
    try {
      await fsp.mkdir(path.dirname(coverLogPathFor()), { recursive: true });
      if (!fs.existsSync(coverLogPathFor())) await fsp.writeFile(coverLogPathFor(), 'Leaf Book Library — cover scan log\nOne line per event (STARTED, COMPLETED, STALLED, UNAVAILABLE) with the time, the book and how long it took.\nEach scan ends with a summary that lists every book for which no cover could be made and why.\n\n', 'utf8');
      await fsp.appendFile(coverLogPathFor(), text, 'utf8'); res.json({ ok: true });
    }
    catch (error) { console.error('Could not append cover scan log:', error.message); res.status(500).json({ error: 'Could not write the cover scan log.' }); }
  });
  // The paintbrush of the reader: whether a black-and-white book is coloured (1.8.82) — kept with the book for the profile, and the side that chose last wins between a copy and the host.
  /* (2.0.4) The two faces of a book that was colored whole: asked about the colored copy ("… (in colour).cbz") the answer names the book it was made from (plain); asked about a book that has
     such a copy, it names the copy (colored). The reader's paintbrush switches between the two. 404 when the book has no other face. */
  web.get('/api/book/:id/color-twin', (req, res) => {
    const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404);
    const twin = colorTwinOf(b); if (!twin) return res.status(404).json({ error: 'This book has no colored copy and is not one.' });
    const shape = book => (book ? (localRequest(req) ? book : remoteBookShape(book)) : undefined);
    res.json({ plain: shape(twin.plain), colored: shape(twin.colored) });
  });
  web.put('/api/book/:id/colorize', (req, res) => {
    const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404);
    if (typeof req.body?.colorize !== 'boolean') return res.status(400).json({ error: 'The coloring is turned on (true) or off (false).' });
    const at = Math.min(Number(req.body.at) || Date.now(), Date.now() + 10 * 60 * 1000);
    if (at > (Number(b.colorizeAt) || 0) || b.colorize !== req.body.colorize) { b.colorize = req.body.colorize; b.colorizeAt = Math.max(at, (Number(b.colorizeAt) || 0) + 1); persist(false); remoteWrote(req); noteCopyChange(b, req); }
    res.json(b);
  });
  // Is the book Manga? (1.9.26) "yes" for a book in a folder called Manga (set at the scan), otherwise decided once, when the book is first opened (panels found and black and white): the reader tells. A Manga book that nobody gave an orientation reads in 2 Pages - Manga Offset.
  web.put('/api/book/:id/manga', (req, res) => { if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' }); const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); if (typeof req.body?.manga !== 'boolean') return res.status(400).json({ error: 'Send true or false.' }); if (req.body.manual === true) { b.manga = req.body.manga ? 'yes' : 'no'; b.mangaManual = true; persist(false); }   // (the person pressed the Manga button: it is their word, whatever was found)
    else if (isTextBookFile(b.filename || b.path)) { if (b.manga !== 'no') { b.manga = 'no'; persist(false); } }
    else if (b.manga !== 'yes' && b.manga !== 'no') { b.manga = req.body.manga ? 'yes' : 'no'; if (b.manga === 'yes' && !b.layoutSet) b.layout = defaultMangaLayout; persist(false); } res.json(b); });
  web.put('/api/book/:id/layout', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); if (!readingLayouts.has(req.body?.layout)) return res.status(400).json({ error: 'Choose a supported page layout.' }); b.layout = req.body.layout; b.layoutSet = true; b.layoutAt = Math.max(Date.now(), (Number(b.layoutAt) || 0) + 1); persist(false); remoteWrote(req); noteCopyChange(b, req); res.json(b); });
  // The reading orientation of many books at once (1.9.11, "Change reading orientation for all books" on a collection): the same choice as one book's, kept the same way (layoutSet, a newer layoutAt so that a downloaded copy and its host
  // agree), saved once for all of them. The books of a shared library (their ids begin with h) are changed one by one by the window, through the host. Not Puzzle Book (a book is shown in it only when it was found to be a puzzle book).
  const bulkLayouts = new Set([...readingLayouts].filter(layout => layout !== 'puzzle' && layout !== 'single' && layout !== 'manga-single'));
  web.put('/api/books/layout', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'The reading orientation of many books can only be changed on the computer that has the library.' });
    const layout = req.body?.layout, wanted = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(String))], ids = wanted.slice(0, 5000);
    if (!bulkLayouts.has(layout)) return res.status(400).json({ error: 'Choose a supported page layout.' });
    if (!ids.length) return res.status(400).json({ error: 'No books were named.' });
    const changed = [], missing = wanted.slice(5000), at = Date.now();   // (what is beyond 5000 is named as not changed)
    for (const id of ids) { const b = /^h[a-f0-9]{8,64}$/.test(id) ? null : bookById(id, req); if (!b) { missing.push(id); continue; } b.layout = layout; b.layoutSet = true; b.layoutAt = Math.max(at, (Number(b.layoutAt) || 0) + 1); changed.push(b); }
    if (changed.length) { persist(false); remoteWrote(req); for (const b of changed) noteCopyChange(b, req); }
    res.json({ layout, updated: changed.map(b => ({ id: b.id, layout: b.layout, layoutSet: true, layoutAt: b.layoutAt })), missing });
  });
  // The text font and size of a text book (the reader's font menu and A− A+), kept with the book so that they travel with it (to its copies, and between a host and a downloaded copy).
  web.put('/api/book/:id/text', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); const font = String(req.body?.font || '').slice(0, 80).trim(), size = Math.round(Number(req.body?.size)); if (!font || !Number.isFinite(size) || size < 70 || size > 200) return res.status(400).json({ error: 'A font and a text size between 70% and 200% are needed.' }); b.text = { font, size, updatedAt: Math.max(Date.now(), (Number(b.text?.updatedAt) || 0) + 1) }; shareReadingState(b); persist(false); remoteWrote(req); noteCopyChange(b, req); res.json(b); });
  web.put('/api/book/:id/page-count', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); const pageCount = Number(req.body?.pageCount); if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 1000000) return res.status(400).json({ error: 'A valid page count is required.' }); b.pageCount = pageCount; saveSoon(); res.json(b); });
  // The time a book has been read for (All Books > By "Time Read"): the reader reports the seconds it was open and showing since its last report. One report counts for at most 10 minutes.
  web.post('/api/book/:id/read-time', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); const seconds = Math.round(Number(req.body?.seconds)); if (!Number.isFinite(seconds) || seconds <= 0) return res.status(400).json({ error: 'No time to add.' }); b.readSeconds = (Number(b.readSeconds) || 0) + Math.min(seconds, 600); shareReadingState(b); saveSoon(); res.json({ id: b.id, readSeconds: b.readSeconds }); });
  // The heart of a book for the profile that asks (a computer connected to this one asks as its profile): given or taken back at a time, and the later change wins.
  web.post('/api/book/:id/favorite', (req, res) => {
    const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404);
    if (typeof req.body?.favorite !== 'boolean') return res.status(400).json({ error: 'A heart is given (true) or taken back (false).' });
    const at = Math.min(Number(req.body.at) || Date.now(), Date.now() + 10 * 60 * 1000);
    if (at > (Number(b.favoriteAt) || 0) || (at === (Number(b.favoriteAt) || 0) && req.body.favorite === true)) { b.favorite = req.body.favorite; b.favoriteAt = at; persist(); remoteWrote(req); noteCopyChange(b, req); if (b.favorite === true) colourOnHeart(b).catch(() => {}); }   // (a book given a heart is coloured whole, in the background: colour-copies.cjs)
    res.json(b);
  });
  web.post('/api/book/:id/progress', (req, res) => { const b = bookById(req.params.id, req); if (!b) return res.sendStatus(404); const wasRead = readState.isRead(b.progress); applyProgress(b, req.body); shareReadingState(b); if (readState.isRead(b.progress) !== wasRead) persist(true); else saveSoon(1500); remoteWrote(req); noteCopyChange(b, req); res.json(b); });
  // Details a reader changes inside Leaf (the book details and the book editor). Titles and the like are never written to the file or its name.
  const cleanText = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  const cleanTags = list => { const seen = new Set(), tags = []; for (const item of Array.isArray(list) ? list : []) { const tag = cleanText(item, 100), key = tag.toLowerCase(); if (tag && !seen.has(key)) { seen.add(key); tags.push(tag); } } return tags.slice(0, 100); };
  web.put('/api/book/:id', (req, res) => {
    const b = catalog.find(x => x.id === req.params.id); if (!b) return res.sendStatus(404);
    const body = req.body || {}, limits = { title: 300, author: 300, isbn: 40, description: 20000 };
    // (fromCover: the author and the description read from the front cover (Rename books based on covers, 1.9.78) fill the blanks but are not what the person typed: a catalogue match may still replace them)
    for (const k of ['title', 'author', 'isbn', 'description']) if (typeof body[k] === 'string') { b[k] = body[k].trim().slice(0, limits[k]); if (!(body.fromCover === true && (k === 'author' || k === 'description'))) b[k + 'Edited'] = true; }
    // A title cleared in the editor goes back to the one found from the file.
    if (typeof body.title === 'string' && !b.title) { const source = b.markedUpFrom ? metadataFamily(b).root : b; b.title = filenameMeta(source.path).title || source.filename || b.filename; b.titleEdited = Boolean(b.markedUpFrom); }
    for (const [k, max] of [['sortTitle', 300], ['publisher', 300], ['releaseDate', 40], ['tagline', 500], ['collection', 200]]) if (typeof body[k] === 'string') b[k] = cleanText(body[k], max);
    if (typeof body.publication === 'string') b.publication = bookMetadata.cleanPublication(body.publication);
    for (const k of ['genres', 'authors', 'countries']) if (Array.isArray(body[k])) { b[k] = cleanTags(body[k]); if (k === 'genres') b.genresEdited = true; }
    if (typeof body.favorite === 'boolean') { b.favorite = body.favorite; b.favoriteAt = Date.now(); noteCopyChange(b, req); if (b.favorite === true) colourOnHeart(b).catch(() => {}); }
    if (Object.keys(body).some(key => key !== 'favorite')) metadataChanged(b);
    persist(); res.json(b);
  });
  web.post('/api/book/:id/identify', async (req, res) => {
    const b = catalog.find(x => x.id === req.params.id); if (!b) return res.sendStatus(404);
    const isbn = String(req.body.isbn || b.isbn || '').replace(/[^\dX]/gi, ''); let data = null;
    try {
      if (isbn.length === 10 || isbn.length === 13) {
        const r = await fetch('https://openlibrary.org/isbn/' + encodeURIComponent(isbn) + '.json', { headers: { 'User-Agent': 'LeafBookLibrary/1.0' } });
        if (r.ok) { const d = await r.json(); const authors = await Promise.all((d.authors || []).slice(0, 4).map(async a => { if (a.name) return a.name; if (!a.key) return ''; try { const ar = await fetch('https://openlibrary.org' + a.key + '.json', { headers: { 'User-Agent': 'LeafBookLibrary/1.0' } }); return ar.ok ? (await ar.json()).name || '' : ''; } catch { return ''; } })); data = { title: d.title, author: authors.filter(Boolean).join(', '), isbn: d.isbn_13?.[0] || d.isbn_10?.[0] || isbn, description: typeof d.description === 'string' ? d.description : d.description?.value || '', genres: d.subjects || [], cover: d.covers?.[0] ? 'https://covers.openlibrary.org/b/id/' + d.covers[0] + '-L.jpg' : '' }; }
      }
      if (!data && isbn.length !== 10 && isbn.length !== 13) {
        const params = new URLSearchParams({ title: b.title, author: b.author || '', limit: '10', fields: 'title,author_name,isbn,cover_i,subject,first_sentence' });
        const r = await fetch('https://openlibrary.org/search.json?' + params.toString(), { headers: { 'User-Agent': 'LeafBookLibrary/1.0' } });
        if (r.ok) {
          const docs = (await r.json()).docs || [], normalizedTitle = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const d = docs.find(item => normalizedTitle(item.title) === normalizedTitle(b.title) && (!b.author || (item.author_name || []).some(name => name.toLowerCase().includes(b.author.toLowerCase()) || b.author.toLowerCase().includes(name.toLowerCase()))));
          if (d) data = { title: d.title, author: d.author_name?.join(', ') || '', isbn: d.isbn?.[0] || isbn, description: Array.isArray(d.first_sentence) ? d.first_sentence.join(' ') : d.first_sentence || '', genres: d.subject || [], cover: d.cover_i ? 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg' : '' };
        }
      }
      if (!data) { b.metadataChecked = true; persist(); return res.status(404).json({ error: 'No matching edition found. Check the ISBN or edit details manually.' }); }
      Object.assign(b, { title: data.title || b.title, author: data.author || b.author, isbn: data.isbn || isbn, description: data.description || b.description, genres: (data.genres || []).slice(0, 8), cover: data.cover || '', metadataChecked: true }); metadataChanged(b); persist(); res.json(b);
    } catch (e) { res.status(502).json({ error: 'Metadata lookup failed: ' + e.message }); }
  });
  // Settings > Customization (1.9.14). This computer's own window is given the page with the colours the person chose already in its head, so that the first picture is in them; every other
  // computer, and this one when nothing was changed, is given the file as it is (the next handler).
  web.get(['/', '/index.html'], async (req, res, next) => {
    if (!localRequest(req) || themeStore.isEmpty(theme)) return next();
    try { const html = await fsp.readFile(path.join(__dirname, '../../dist/renderer/index.html'), 'utf8'); res.set('Cache-Control', 'no-store').type('html').send(themeStore.inject(html, theme)); }
    catch { next(); }
  });
  web.put('/api/settings/theme', (req, res) => {
    if (!localRequest(req)) return res.status(403).json({ error: 'This can only be changed on this computer.' });
    if (!themeStore.isThemeBody(req.body)) return res.status(400).json({ error: 'Send the colors as an object: { colors: { … } }.' });
    let saved; try { saved = themeStore.write(path.dirname(statePath), req.body); } catch (error) { return res.status(500).json({ error: 'The colors could not be saved: ' + (error?.message || 'unknown error') + '.' }); }
    theme = saved; for (const win of BrowserWindow.getAllWindows()) paintWindow(win);
    res.json(theme);
  });
  web.use(express.static(path.join(__dirname, '../../dist/renderer'), { setHeaders: (res, file, stat) => { if (/[\\/]fonts[\\/]/.test(file)) { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } else if (/[\\/]renderer[\\/]assets[\\/][^\\/]+$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); else if (app.isPackaged && stat) res.setHeader('ETag', 'W/"' + pageMark() + '-' + Number(stat.size).toString(16) + '"'); } }));   /* (2.0: a file under assets has its content in its name and is kept by the window for good; for the others the installed program answers with a mark made of its version, because a file inside the package says it was changed at every start, and the page, megabytes of it, was sent again each time) */   // (the fonts that come with Leaf are fetched by a book's own page, which is not at this address: they carry the header that lets it)
  web.use((error, _req, res, _next) => { res.status(Number(error?.status) || 500).json({ error: 'The request could not be processed.' }); });
  networkSession = crypto.randomBytes(32).toString('hex');
  bindAddress = networkEnabled ? '0.0.0.0' : '127.0.0.1';
  const listen = port => new Promise((resolve, reject) => { const candidate = http.createServer(web), failed = error => reject(error); candidate.requestTimeout = 0;   // a marked up copy of a big book can take longer than five minutes to arrive
    candidate.once('error', failed); candidate.listen(port, bindAddress, () => { candidate.removeListener('error', failed); resolve(candidate); }); });
  const portSaved = serverPort; try { server = await listen(serverPort || 47281); } catch (error) { if (error.code !== 'EADDRINUSE') throw error; serverPort = 0; server = await listen(0); }
  serverPort = server.address().port; if (serverPort !== portSaved) persist(); origin = 'http://127.0.0.1:' + serverPort;
  startDiscoveryListener(); if (networkEnabled) startSharing();
}
// Help > Controls. A window made by createWindow() has the page with the Controls dialog in it; any other (a shared library's) gets the same text in a plain message box.
const appWindows = new WeakSet();
function paintWindow(win) { try { if (appWindows.has(win) && !win.isDestroyed()) win.setBackgroundColor(themeStore.windowBackground(theme)); } catch {} }
app.on('browser-window-created', (_event, win) => { setImmediate(() => paintWindow(win)); });   // (the window is made with the colour of today; a tick later it has the one that was chosen, before its page has painted)
function putColorsBack() { theme = resetTheme(); for (const win of BrowserWindow.getAllWindows()) { paintWindow(win); if (appWindows.has(win)) win.webContents.reloadIgnoringCache(); } }
app.on('second-instance', (_event, argv) => { if (themeStore.wantsDefaultColors(argv)) appStarted.then(putColorsBack).catch(() => {}); });   // (Leaf was already running: its colours are put back and its window shows them)
function resetTheme() { try { return themeStore.write(path.dirname(statePath), null); } catch (error) { console.warn('The colours could not be put back:', error?.message || error); return themeStore.sanitize(null); } }
// ---- Minimize to Tray (Settings): with it on, closing the window puts it away and Leaf keeps running with its icon in the system tray; the icon (or a second start of Leaf) brings the window back.
// Quitting for real (File > Quit, the tray's Quit, the system shutting down) is never held back. The reader's red x is closing the application, so it follows the same rule as the window's close button: with the setting on it puts the window away.
const trayModule = require('./tray.cjs'), printing = require('./printing.cjs');
let quitting = false;
const goneRenderers = new WeakSet(), hiddenToTray = new WeakSet();   // (a window whose page crashed; a window that was put away by closing it)
const trayController = trayModule.createTrayController({ Tray, Menu, nativeImage, onOpen: () => showFromTray(), onQuit: () => app.quit(), log: (...args) => console.warn(...args) });
// A window whose page crashed while it was away: the page is loaded again (a book that is asked for then waits in openRequests.pending until the new page asks for it).
function reloadIfGone(win) { if (!goneRenderers.has(win)) return; goneRenderers.delete(win); openRequests.ready.delete(win.webContents); win.loadURL(origin).catch(() => {}); }
function showFromTray() {
  const win = libraryWindow() || createWindow();
  reloadIfGone(win);
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}
// ---- Create PDF: a page printed to a PDF by a window nobody sees. No script runs in it and nothing is fetched from the network (the requests are cancelled); the page is read from a file, a text or Markdown is written to a temporary file first.
function renderSession() {
  const ses = electronSession.fromPartition('pdftools-render');
  // Only local files (no host, no \\computer\share path), data: and blob: are let through; every address on a network is cancelled.
  if (!ses.leafBlocksNetwork) { ses.leafBlocksNetwork = true; ses.webRequest.onBeforeRequest((details, callback) => { let cancel = true; try { const url = new URL(details.url); if (url.protocol === 'file:') cancel = url.hostname !== '' || /^[\\/]{2}/.test(decodeURIComponent(url.pathname)); else cancel = !['data:', 'blob:', 'about:'].includes(url.protocol); } catch {} callback({ cancel }); }); }
  return ses;
}
async function renderPageToPdf(page, print) {
  renderSession();
  const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { partition: 'pdftools-render', sandbox: true, javascript: false, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false } });
  let temp = '';
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', event => event.preventDefault());
    let file = page.file; if (!file) { temp = path.join(os.tmpdir(), 'leaf-print-' + crypto.randomBytes(6).toString('hex') + '.html'); await fsp.writeFile(temp, page.html, 'utf8'); file = temp; }
    let timer; const timeout = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error('The page took too long to load.')), 90000); });
    try { await Promise.race([win.loadFile(file), timeout]); await new Promise(resolve => setTimeout(resolve, 250)); return Buffer.from(await Promise.race([win.webContents.printToPDF(print), timeout])); } finally { clearTimeout(timer); }
  } finally { try { win.destroy(); } catch {} if (temp) fsp.rm(temp, { force: true }).catch(() => {}); }
}
// ---- Settings > PDF Tools: choosing a PDF with Browse (the page cannot open the system dialog) and showing a result in its folder. Only the library window asks. LEAF_TEST_PDFTOOLS_FILES (a JSON list of paths) stands in for the dialog when a test drives the program.
function registerPdfToolsHandlers() {
  const fromLibrary = event => { const win = BrowserWindow.fromWebContents(event.sender); return win && appWindows.has(win) ? win : null; };
  const presetPaths = () => { try { const list = JSON.parse(process.env.LEAF_TEST_PDFTOOLS_FILES || 'null'); return Array.isArray(list) ? list.map(String) : null; } catch { return null; } };
  ipcMain.handle('leaf:pdftools-pick', async event => {
    const win = fromLibrary(event); if (!win) return null;
    let paths = presetPaths();
    if (!paths) {
      const pick = await dialog.showOpenDialog(win, { title: 'Choose a PDF', properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (pick.canceled || !pick.filePaths.length) return null;
      paths = pick.filePaths;
    }
    return pdfToolsService.addPaths(paths.slice(0, 1));
  });
  // Create PDF: the files to make PDFs from (pictures, texts, HTML pages, Markdown, and PDFs to combine), the folder to put a PDF in, and what is on the clipboard. LEAF_TEST_PDFTOOLS_CREATE_FILES and LEAF_TEST_PDFTOOLS_FOLDER stand in for the dialogs.
  const CREATE_FILTERS = { documents: [{ name: 'Documents and Pictures', extensions: ['txt', 'text', 'log', 'csv', 'tsv', 'json', 'xml', 'md', 'markdown', 'html', 'htm', 'xhtml', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'] }], images: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'] }], pdfs: [{ name: 'PDF Files', extensions: ['pdf'] }], attachments: [], all: [{ name: 'Documents, Pictures and PDFs', extensions: ['pdf', 'txt', 'text', 'log', 'csv', 'tsv', 'json', 'xml', 'md', 'markdown', 'html', 'htm', 'xhtml', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif'] }] };
  ipcMain.handle('leaf:pdftools-pick-files', async (event, kinds) => {
    const win = fromLibrary(event); if (!win) return null; const key = CREATE_FILTERS[kinds] ? kinds : 'documents';
    let paths = null; try { const list = JSON.parse(process.env.LEAF_TEST_PDFTOOLS_CREATE_FILES || 'null'); if (Array.isArray(list)) paths = list.map(String); } catch {}
    if (!paths) { const pick = await dialog.showOpenDialog(win, { title: key === 'images' ? 'Choose the Pictures' : key === 'pdfs' ? 'Choose the PDFs' : key === 'attachments' ? 'Choose the Files to Attach' : 'Choose the Files', properties: ['openFile', 'multiSelections'], filters: [...CREATE_FILTERS[key], { name: 'All Files', extensions: ['*'] }] }); if (pick.canceled || !pick.filePaths.length) return null; paths = pick.filePaths; }
    return pdfToolsService.addFiles(paths.slice(0, 500), key);
  });
  ipcMain.handle('leaf:pdftools-pick-folder', async event => {
    const win = fromLibrary(event); if (!win) return null; let folder = process.env.LEAF_TEST_PDFTOOLS_FOLDER || '';
    if (!folder) { const pick = await dialog.showOpenDialog(win, { title: 'Choose the Folder for the New PDF', properties: ['openDirectory', 'createDirectory'] }); if (pick.canceled || !pick.filePaths[0]) return null; folder = pick.filePaths[0]; }
    return pdfToolsService.addFolder(folder);
  });
  ipcMain.handle('leaf:pdftools-clipboard', async event => {
    if (!fromLibrary(event)) return null;
    const image = electronClipboard.readImage(); if (!image.isEmpty()) return { kind: 'image', bytes: new Uint8Array(image.toPNG()) };
    const html = electronClipboard.readHTML(), text = electronClipboard.readText();
    if (html && html.trim() && text.trim()) return { kind: 'html', content: html };
    if (text.trim()) return { kind: 'text', content: text };
    return null;
  });
  ipcMain.handle('leaf:pdftools-forget', async (event, tokens) => { if (fromLibrary(event)) pdfToolsService.forget(Array.isArray(tokens) ? tokens.map(String) : []); return true; });
  ipcMain.handle('leaf:pdftools-show', async (event, file) => {
    if (!fromLibrary(event) || !pdfToolsService.isOutput(file) || !fs.existsSync(file)) return false;
    shell.showItemInFolder(file); return true;
  });
}
// ---- Settings > Convert: choosing the files and the folder (the page cannot open the system dialogs), adding files that were dropped on the list, and showing a result in its folder. Only the library window asks.
// LEAF_TEST_CONVERT_FILES (a JSON list of paths) and LEAF_TEST_CONVERT_FOLDER stand in for the dialogs when the program is driven by a test.
function registerConvertHandlers() {
  const fromLibrary = event => { const win = BrowserWindow.fromWebContents(event.sender); return win && appWindows.has(win) ? win : null; };
  const known = from => convertFormats.FORMATS[String(from)] || null;
  const presetPaths = () => { try { const list = JSON.parse(process.env.LEAF_TEST_CONVERT_FILES || 'null'); return Array.isArray(list) ? list.map(String) : null; } catch { return null; } };
  ipcMain.handle('leaf:convert-pick-files', async (event, from) => {
    const win = fromLibrary(event), format = known(from); if (!win || !format) return null;
    let paths = presetPaths();
    if (!paths) {
      const pick = await dialog.showOpenDialog(win, { title: 'Choose the Files to Convert', properties: ['openFile', 'multiSelections'], filters: [{ name: format.label, extensions: format.extensions.map(extension => extension.slice(1)) }] });
      if (pick.canceled || !pick.filePaths.length) return null;
      paths = pick.filePaths;
    }
    return convertService.addPaths(paths, String(from));
  });
  ipcMain.handle('leaf:convert-add-paths', async (event, paths, from) => (fromLibrary(event) && known(from) ? convertService.addPaths(Array.isArray(paths) ? paths.map(String) : [], String(from)) : { added: [], rejected: [] }));
  ipcMain.handle('leaf:convert-pick-folder', async event => {
    const win = fromLibrary(event); if (!win) return null;
    if (process.env.LEAF_TEST_CONVERT_FOLDER) return String(process.env.LEAF_TEST_CONVERT_FOLDER);
    const pick = await dialog.showOpenDialog(win, { title: 'Choose the Folder for the Converted Files', properties: ['openDirectory', 'createDirectory'] });
    return pick.canceled || !pick.filePaths[0] ? null : pick.filePaths[0];
  });
  ipcMain.handle('leaf:convert-forget', async (event, tokens) => { if (fromLibrary(event)) convertService.forget(Array.isArray(tokens) ? tokens.map(String) : []); return true; });
  ipcMain.handle('leaf:convert-show', async (event, file) => {
    if (!fromLibrary(event) || !convertService.isOutput(file) || !fs.existsSync(file)) return false;
    if (fs.statSync(file).isDirectory()) await shell.openPath(file); else shell.showItemInFolder(file);
    return true;
  });
}
// ---- Printing from the reader (see printing.cjs): the printers on this computer, a job of page pictures, and a picture of the reader's page area for books that have no fixed pages. Only the library window asks.
let printingNow = false;
function registerPrintingHandlers() {
  printing.sweepLeftovers(fs, os).catch(() => {});   // (pictures an earlier job left behind: Leaf was ended in the middle of one)
  const fromLibrary = event => { const win = BrowserWindow.fromWebContents(event.sender); return win && appWindows.has(win) ? win : null; };
  ipcMain.handle('leaf:list-printers', async event => (fromLibrary(event) ? printing.listPrinters(event.sender) : []));
  ipcMain.handle('leaf:print-pages', async (event, job) => {
    if (!fromLibrary(event)) return { ok: false, error: 'Printing is only done from the library window.' };
    if (printingNow) return { ok: false, error: 'Another print job is still being prepared.' };
    printingNow = true;
    try {
      const printers = await printing.listPrinters(event.sender);
      return await printing.runJob(job, printers, { fs, os, createWindow: () => new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } }) });
    } catch (error) { return { ok: false, error: error?.message || 'The pages could not be printed.' }; }
    finally { printingNow = false; }
  });
  ipcMain.handle('leaf:capture-viewer', async (event, rect) => {
    if (!fromLibrary(event)) return { ok: false, error: 'Not allowed.' };
    const box = rect && typeof rect === 'object' ? rect : {}, zoom = Number(event.sender.getZoomFactor?.()) || 1;   // (the page's rectangle is in CSS pixels; the window may be zoomed, View > Zoom In)
    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map(key => Math.round(Number(box[key]) * zoom));
    if (![x, y, width, height].every(Number.isFinite) || width < 8 || height < 8 || width > 8000 || height > 8000 || x < 0 || y < 0) return { ok: false, error: 'The page could not be captured.' };
    try { const image = await event.sender.capturePage({ x, y, width, height }); return { ok: true, png: image.toPNG() }; } catch (error) { return { ok: false, error: 'The page could not be captured.' }; }
  });
}
function applyTray() {
  if (minimizeToTray) { trayController.show(); return; }
  const away = libraryWindow(); if (away && hiddenToTray.has(away)) showFromTray();   // the icon is the way back for a window that is put away: with the setting off it comes back first
  trayController.hide();
}
// The page is told when the window is put away and when it is shown again: a book that was open in fullscreen goes fullscreen again then (see onTrayVisibility in reader.js).
const tellTray = (win, state) => { try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('leaf:tray-visibility', state); } catch {} };
const hidingToTray = new WeakSet();   // (windows that are being put away: a second close while that is under way does nothing more)
async function hideToTray(win) {   // (a window that is full screen or stretched over two monitors is put back to a normal window first; the page makes it fullscreen again when the window is shown)
  if (hidingToTray.has(win) || hiddenToTray.has(win)) return;   // (already being put away, or already away)
  hidingToTray.add(win);
  try {
    tellTray(win, 'hidden');   // (first: the page notes whether a book is open in fullscreen before the window leaves it)
    try { if (!win.isDestroyed()) await controllerFor(win, require('electron').screen, { power: powerMonitor }).set('off'); } catch {}
    if (win.isDestroyed()) return;
    try { if (!win.webContents.isDestroyed()) win.webContents.send('leaf:fullscreen-changed', 'off'); } catch {}   // the page is told it is no longer full screen
    if (trayModule.shouldHideOnClose({ enabled: minimizeToTray, quitting, trayReady: trayController.ready() })) { hiddenToTray.add(win); win.hide(); } else tellTray(win, 'shown');   // (the setting may have been turned off while the window was being put back: then it stays, and goes back to fullscreen)
  } finally { hidingToTray.delete(win); }
}
function showControls(window) {
  const target = window || BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  if (!target || target.isDestroyed()) return;
  if (appWindows.has(target) && !target.webContents.isDestroyed()) target.webContents.send('leaf:show-controls', controlsHelp.SECTIONS);
  else dialog.showMessageBox(target, { type: 'info', title: 'Controls', message: 'Controls', detail: controlsHelp.plainText(), buttons: ['Close'] }).catch(() => {});
}
// The application menu: what Electron makes (File, Edit, View, Window, Help) with Controls at the top of Help. While a PDF is open Edit also holds Rotate, Insert Pages, Delete Pages and Move Pages (1.9.15): that is a second menu, made once, that is
// put in place of the first while a PDF is open and taken out again after it (the items are not hidden: Electron cannot hide the divider above them, a separator ignores "visible"). The menu bar of a window is not changed by it: the same bar gets other drop-downs.
let plainMenu = null, pdfMenu = null, pageMenuShown = false;
function buildApplicationMenu(withPages) {
  const base = controlsHelp.addControlsToHelp(Menu.buildFromTemplate(controlsHelp.fallbackTemplate()), MenuItem, showControls);
  return withPages ? controlsHelp.addPageEditsToEdit(controlsHelp.addRotateToEdit(base, MenuItem, rotateFromMenu), MenuItem, pageEditFromMenu) : base;
}
function installApplicationMenu() {
  try {
    plainMenu = buildApplicationMenu(false); pdfMenu = buildApplicationMenu(true);
    rotateItem = pdfMenu.getMenuItemById('leaf-rotate'); insertPagesItem = pdfMenu.getMenuItemById('leaf-insert-pages'); deletePagesItem = pdfMenu.getMenuItemById('leaf-delete-pages'); movePagesItem = pdfMenu.getMenuItemById('leaf-move-pages');
    applyPageItemStates(); Menu.setApplicationMenu(plainMenu); pageMenuShown = false;
  }
  catch (error) { console.warn('Could not make the application menu:', error); }
}
// ---- The hidden worker window (1.8.84): a second Leaf window, never shown, that works out what the computers connected to this one ask for — the panels and
// balloons of a comic's pages, a contents page and its chapters, a PDF's page numbering, the text of the pages for searching, whether a book is black and
// white — as the reader would, from the same code, and tells this process (POST /api/findings; src.js runs it with ?worker=1). Opened when there is work
// and none is open; closed after ten minutes without work, and when the last library window closes, so that the program can quit.
let workWindow = null, workIdleTimer = null, workBusy = false;
const WORK_IDLE_MS = 10 * 60 * 1000;
function ensureWorkWindow() {
  if (workWindow && !workWindow.isDestroyed()) return workWindow;
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  workWindow = win;
  win.webContents.on('render-process-gone', () => { findings.resetJobs(); if (workWindow === win) workWindow = null; try { win.destroy(); } catch {} });
  win.on('closed', () => { if (workWindow === win) workWindow = null; findings.resetJobs(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.loadURL(origin + '/?worker=1').catch(error => console.warn('The worker window could not load:', error?.message || error));
  win.webContents.once('did-finish-load', () => { try { os.setPriority(win.webContents.getOSProcessId(), os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} });   // (what the program does in the background does not take the processor from what the person is doing)
  restWorkIdle();
  return win;
}
function closeWorkWindow() { clearTimeout(workIdleTimer); workIdleTimer = null; const win = workWindow; workWindow = null; if (win && !win.isDestroyed()) { try { win.destroy(); } catch {} } findings.resetJobs(); }
function restWorkIdle() { clearTimeout(workIdleTimer); workIdleTimer = setTimeout(() => { workIdleTimer = null; if (!workWindow) return; if (!workBusy && !findings.pending()) closeWorkWindow(); else restWorkIdle(); }, WORK_IDLE_MS); workIdleTimer.unref?.(); }
function workWindowBusy(flag) { workBusy = flag; if (workWindow) restWorkIdle(); }
findings.onWork(() => { if (quitting) return; try { ensureWorkWindow(); } catch (error) { console.warn('The worker window could not be opened:', error?.message || error); } });
findings.onReset(items => { for (const item of items) if (item.kind === 'colorize-book') colourCopies.interrupted(item.bookId); try { favoriteWork.jobsLost(items); } catch {} });
findings.onDone((item, error) => { try { favoriteWork.jobDone(item, error); } catch {} });   // (the scheduler of the favorites hears of every job that ends)   // (the worker window went while it was colouring a book: the job is cut short, not "colouring" for hours; the pages made stay)
function createWindow({ hidden = false } = {}) {
  const win = new BrowserWindow({ show: !hidden, width: 1440, height: 960, minWidth: 850, minHeight: 620, backgroundColor: '#10151b', title: 'Leaf Book Library', titleBarStyle: 'hidden', titleBarOverlay: { color: '#080b0f', symbolColor: '#f1f3f1', height: 36 }, webPreferences: { preload: path.join(__dirname, '../preload/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  require('./titlebar.cjs').watch(win);
  watchMinimumSize(win, require('electron').screen);      // never wider a minimum than the monitor has room for (a portrait monitor is narrower than 850)
  appWindows.add(win); const winId = win.id;
  // Whatever puts the window into fullscreen or takes it out (the View menu's Toggle Full Screen, F11 while a dialog has the keyboard, a change the page asked for) is told to the page, so that Esc always knows what state the window is in.
  const tellFullscreen = mode => { try { if (!win.isDestroyed() && !win.webContents.isDestroyed() && !fullscreenChanging(win)) win.webContents.send('leaf:fullscreen-changed', mode); } catch {} };
  win.on('enter-full-screen', () => tellFullscreen('single')); win.on('leave-full-screen', () => tellFullscreen('off'));
  win.on('close', event => {
    if (goneRenderers.has(win) || !trayModule.shouldHideOnClose({ enabled: minimizeToTray, quitting, trayReady: trayController.ready() })) return;   // (a window whose page crashed just closes)
    event.preventDefault(); hideToTray(win);
  });
  win.on('show', () => { if (hiddenToTray.delete(win)) { tellTray(win, 'shown'); if (!minimizeToTray) applyTray(); } });   /* (a window that was away shows again: with Minimize to Tray off, the icon that a start in the background made goes) */   // (shown again after being put away)
  win.on('closed', () => { keepAwake.forget(winId); if (!libraryWindow()) closeWorkWindow(); });
  win.on('hide', () => keepAwake.hidden(winId, true)); win.on('show', () => keepAwake.hidden(winId, false));   // (a window put away in the tray does not keep the screen on)   // (the last library window gone: the hidden worker window goes too, so that the program can quit)
  win.webContents.on('render-process-gone', () => goneRenderers.add(win)); win.webContents.on('did-finish-load', () => goneRenderers.delete(win));
  win.on('session-end', () => { quitting = true; });   // Windows is shutting down or the person is logging off: nothing may hold that up
  win.on('session-end', () => { if (persistTimer) { try { persist(false); } catch {} } });   // (and covers made in the last second are written, before-quit is not sent then)
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    try {
      const externalUrl = new URL(target);
      if (externalUrl.protocol === 'http:' || externalUrl.protocol === 'https:') shell.openExternal(externalUrl.href).catch(() => {});
    } catch {}
    return { action: 'deny' };
  });
  // A page that reloads or crashes cannot finish the conversion it was making (it asks the program for pages and pictures): the conversion is stopped and what it made is taken away.
  win.webContents.on('render-process-gone', () => { keepAwake.reading(winId, false); setLastReading(null); convertService.cancel(); hidePageItems(); });   // (no book is open in a page that is gone: the menu of a PDF goes with it)   // a book that crashes the page is not reopened at every start
  win.webContents.on('did-start-navigation', (...args) => {
    if (!openFiles.startsNewPage(...args)) return;   // (a frame inside the page loading does not make it)
    keepAwake.reading(winId, false);   // (the reader is gone when the page loads again)
    openRequests.ready.delete(win.webContents);      // a page that loads again asks again
    if (pagesLoaded.has(win.webContents)) setLastReading(null); else pagesLoaded.add(win.webContents);   // the reader is gone when the page is reloaded; the first load keeps what the last start left
    convertService.cancel(); hidePageItems();   // (the reader is gone when the page loads again: the library has no page items)
  });
  win.loadURL(origin);
  return win;
}
// ---- Books that Windows asks Leaf to open (File Explorer double-click, "Open with", a path after the program's name) -----------------------------------------
// A book of the library opens as it is. Any other file opens from where it is: it is not copied, moved, renamed or added to the library; its page, layout and annotations
// are remembered for the last few such files (looseBooks), and when a library scan finds the file later it is one of the library's books with that page.
async function openedBookFor(file) {
  const full = path.resolve(file);
  let book = catalog.find(item => samePath(item.path, full));
  if (!book) { try { const real = fs.realpathSync.native(full); book = catalog.find(item => samePath(item.path, real)); } catch {} } // a short (8.3) name, or a link, points at the same file
  if (book) return book;
  const stat = await fsp.stat(full), id = idFor(full), old = looseBooks.get(id), ext = path.extname(full).toLowerCase();
  const tags = audioFiles.isAudioName(full) ? await audioFiles.readAudioDetails(full).catch(() => null) : null, sound = tags && tags.ok ? tags : null;
  const parsed = sound ? { ...filenameMeta(full), title: sound.title || filenameMeta(full).title, author: sound.authors.join(', ') || filenameMeta(full).author, genres: sound.genres } : ['.epub', '.kepub'].includes(ext) ? { ...filenameMeta(full), ...readEpub(full) } : filenameMeta(full), layoutSet = !!old?.layoutSet && readingLayouts.has(old.layout);
  const record = { id, path: full, filename: path.basename(full), folder: '', format: ext.slice(1).toUpperCase(), bytes: stat.size, modified: stat.mtimeMs, addedAt: old?.addedAt || Date.now(), lastOpenedAt: Date.now(), pageCount: old?.pageCount || null,
    ...(sound ? { audio: { sig: audioFiles.fileSig(stat.size, stat.mtimeMs), duration: Math.round(sound.durationSec || 0), album: sound.album || '', trackTitle: sound.trackTitle || '', chapters: sound.chapters.length }, narrators: sound.narrators, manga: 'no' } : {}),
    title: parsed.title || path.basename(full), author: parsed.author || '', isbn: parsed.isbn || '', genres: parsed.genres || [], description: '', cover: '', coverGenerated: false,
    progress: old?.progress || { value: 0, locator: null, page: 1 }, annotations: annotationsOfScannedFile(file, path.basename(file), old), layout: layoutSet ? old.layout : defaultReadingLayout, layoutSet, status: old?.status || 'Unread', favorite: false, loose: true };
  looseBooks.delete(id); looseBooks.set(id, record);
  while (looseBooks.size > LOOSE_BOOK_LIMIT) { const oldest = [...looseBooks.values()].sort((a, b) => (a.annotations?.length ? 1 : 0) - (b.annotations?.length ? 1 : 0) || (a.lastOpenedAt || 0) - (b.lastOpenedAt || 0))[0]; looseBooks.delete(oldest.id); }   // (one with annotations goes last: they are kept nowhere else)
  persist(); return record;
}
// What the library window is told: the book to open, or why there is none.
async function buildOpenRequest(asked) {
  if (!asked.file) return { error: asked.error };
  try { return { book: await openedBookFor(asked.file) }; }
  catch (error) { return { error: 'Leaf could not open "' + path.basename(asked.file) + '"' + (error?.code === 'ENOENT' ? '. It may have been moved or deleted.' : error?.message ? ': ' + error.message : '.') }; }
}
// A request waits until the page asks for it (it may still be loading, or reloading); after that it is sent as it comes.
function sendOpenRequest(win, request) {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return;
  if (openRequests.ready.has(win.webContents)) win.webContents.send('leaf:open-file', request); else openRequests.pending.push(request);
}
function readyForFiles(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win)) return [];
  openRequests.ready.add(event.sender);
  return openRequests.pending.splice(0);
}
function libraryWindow() { return BrowserWindow.getAllWindows().find(win => appWindows.has(win) && !win.isDestroyed()) || null; }
// ---- Reopening the book that was being read ---------------------------------------------------------------------------------------------------------------------
// The page tells the main process which book is open in the reader (when it has loaded, and null when the reader is closed or another book is being opened); it is kept in library.json
// as lastReading. A Leaf that is closed while a book is open starts with that book (see resumeRequest). Another computer reading the shared library has no say in it.
// A book of a host library is remembered with the host's address and reopened by the next start once the connection to that host is up again (see beginHostResume).
// The reader's red x: the whole application is closed, as when its window is closed (the window's last words are written then): it exits, or, with Minimize to Tray checked, the window is put away and Leaf
// goes on running in the tray. Only the library window may ask.
function quitFromReader(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win)) return;
  if (!goneRenderers.has(win) && trayModule.shouldHideOnClose({ enabled: minimizeToTray, quitting, trayReady: trayController.ready() })) { hideToTray(win); return; }
  app.quit();
}
// Edit > Delete Pages / Move Pages (enabled while a PDF of this computer is open in the reader): the page is asked to open the window for the pages. The page says when the pages of the book can be changed.
let insertPagesItem = null, deletePagesItem = null, movePagesItem = null;
const pageItemState = { rotatable: false, editable: false };   // (what the page last said: the items of the second menu are on or off by it)
function applyPageItemStates() {
  if (rotateItem) rotateItem.enabled = pageItemState.rotatable;
  for (const item of [insertPagesItem, deletePagesItem, movePagesItem]) if (item) item.enabled = pageItemState.editable;
}
function pageEditFromMenu(kind, window) {
  const target = window && appWindows.has(window) ? window : (BrowserWindow.getFocusedWindow() && appWindows.has(BrowserWindow.getFocusedWindow()) ? BrowserWindow.getFocusedWindow() : libraryWindow());
  if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send('leaf:page-edit', kind === 'move' ? 'move' : kind === 'insert' ? 'insert' : 'delete');
}
function pagesEditableChanged(event, flag) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win)) return;
  pageItemState.editable = flag === true; applyPageItemStates();
}
// Rotate, Insert Pages, Delete Pages and Move Pages (and the line above them) are in the Edit menu only while a PDF is open in the reader; any other book, and the library, does not have them (1.9.15): the menu with them is in place only then, and a menu that is not in place has no key either.
function showPageItems(shown) {
  if (!plainMenu || !pdfMenu || shown === pageMenuShown) return;
  if (!shown) { pageItemState.rotatable = false; pageItemState.editable = false; applyPageItemStates(); }
  Menu.setApplicationMenu(shown ? pdfMenu : plainMenu); pageMenuShown = shown;
}
function hidePageItems() { showPageItems(false); }
function pdfOpenChanged(event, flag) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win)) return;
  showPageItems(flag === true);
}
const INSERT_PICTURE_TYPES = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'], MAX_INSERT_BYTES = 400 * 1024 * 1024;
// Edit > Insert Pages: the window asks here for the pictures (a native file window); they come back with their names, for the window to put in order and to make into pages. { canceled } when none was chosen.
async function pickInsertPictures(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win)) return { error: 'Pictures can only be put in a book in the Leaf window.' };
  const chosen = await dialog.showOpenDialog(win, { title: 'Insert Pages: Choose the Pictures', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures', extensions: INSERT_PICTURE_TYPES }, { name: 'All Files', extensions: ['*'] }] });
  if (chosen.canceled || !chosen.filePaths || !chosen.filePaths.length) return { canceled: true };
  const pictures = []; let total = 0;
  for (const file of chosen.filePaths) {
    let stat; try { stat = await fsp.stat(file); } catch (error) { return { error: 'The picture "' + path.basename(file) + '" could not be read: ' + (error.code === 'ENOENT' ? 'it is no longer there.' : error.message) }; }
    total += stat.size; if (total > MAX_INSERT_BYTES) return { error: 'The pictures are too large together (over 400 MB). Choose fewer of them.' };
    try { pictures.push({ name: path.basename(file), bytes: await fsp.readFile(file) }); } catch (error) { return { error: 'The picture "' + path.basename(file) + '" could not be read: ' + error.message }; }
  }
  return { ok: true, pictures };
}
// Edit > Rotate (enabled while a PDF or a picture is open in the reader): the page is asked to turn the book. The page says when a book can be turned.
let rotateItem = null;
function rotateFromMenu(window) {
  const target = window && appWindows.has(window) ? window : (BrowserWindow.getFocusedWindow() && appWindows.has(BrowserWindow.getFocusedWindow()) ? BrowserWindow.getFocusedWindow() : libraryWindow());
  if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send('leaf:rotate');
}
function rotatableChanged(event, flag) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win) || !rotateItem) return;
  pageItemState.rotatable = flag === true; applyPageItemStates();
}
function setLastReading(id, host) {
  cancelHostResume();   // a book opened (or the reader closed) while the host was awaited: the book of the last start is not opened over it
  if (!id) { if (!lastReading) return; lastReading = null; }
  else { if (lastReading?.id === id && lastReading.host === (host || undefined)) return; lastReading = host ? { id, host } : { id }; }
  try { persist(); } catch (error) { console.warn('Could not write library.json:', error); }   // (an IPC listener: a throw here would be a modal error box, at quit too)
}
// The screen stays on while a book is open in a window that can be seen (keep-awake.cjs); the page says when the reader opens (a book's id, or an id that is not in the library) and closes (null).
const keepAwake = require('./keep-awake.cjs').createKeepAwake({ powerSaveBlocker, log: message => console.info('[keep-awake] ' + message) });
function readingChanged(event, id) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !appWindows.has(win)) return;
  keepAwake.reading(win.id, id !== null && id !== undefined);
  if (id === null) { setLastReading(null); return; }
  if (typeof id === 'string' && bookById(id)) setLastReading(pageEditBooks.get(id)?.pageEditOf || id);
  else if (typeof id === 'string' && /^h[a-f0-9]{8,64}$/.test(id)) { if (hostConn.hasBook(id)) setLastReading(id, hostConn.publicState().url); else setLastReading(null); }   // a book of the host library this computer is connected to is reopened (once the connection is up), one of a host that is not there is not
}
// The book of a host library that was open when Leaf was closed. The window opens on the library as always; the book opens when the connection to the host has been made again and the host still has it.
// A host that refuses (the PIN changed, "Local network only"), that does not answer within HOST_RESUME_MS (a computer that is off, no internet), that has been disconnected or replaced by another, or that no longer has the book, leaves the library on the screen.
// A book that is opened meanwhile (by hand, or one that Windows asked for) takes its place (setLastReading ends the wait).
const HOST_RESUME_MS = 30000, HOST_RESUME_NUDGE_MS = 4000;
function cancelHostResume() { if (hostResume) { clearTimeout(hostResume.timer); clearTimeout(hostResume.poll); hostResume = null; } }
// A host that is off is asked again every few seconds while it is awaited: the connection's own tries are 3, 6, 12 and 24 seconds apart, and the one after the 21st second would come after the wait is over.
function pollHostResume() { if (!hostResume) return; try { hostConn.nudge(); } catch {} hostResume.poll = setTimeout(pollHostResume, HOST_RESUME_NUDGE_MS); hostResume.poll.unref?.(); }
function checkHostResume() {
  if (!hostResume) return;
  const state = hostConn.publicState();
  if (!state.saved || state.url !== hostResume.host) { cancelHostResume(); setLastReading(null); return; }
  if (state.status === 'rejected' || state.status === 'blocked') { cancelHostResume(); return; }
  if (state.status !== 'connected') return;   // connecting, or offline and trying again: the wait goes on until its time is up
  const id = hostResume.id, book = hostConn.list().find(item => item.id === id), win = libraryWindow();
  cancelHostResume();
  if (!book) { setLastReading(null); return; }
  if (win) sendOpenRequest(win, { book, resumed: true });
}
function beginHostResume(requests = []) {
  cancelHostResume();
  if (requests.some(request => request?.book)) return;   // a book of this computer opens at the start (the one Windows asked for, or the one that was being read): the host's is not awaited
  if (!lastReading || !/^h[a-f0-9]{8,64}$/.test(lastReading.id)) return;
  const state = hostConn.publicState();
  if (!lastReading.host || !state.saved || state.url !== lastReading.host) { setLastReading(null); return; }   // no connection to that host any more
  hostResume = { id: lastReading.id, host: lastReading.host, timer: setTimeout(cancelHostResume, HOST_RESUME_MS), poll: setTimeout(pollHostResume, HOST_RESUME_NUDGE_MS) }; hostResume.timer.unref?.(); hostResume.poll.unref?.();
  checkHostResume();
}
// The book to open when Leaf starts: the one that was open when it was closed, if its file is still there. (A book that is not in the library any more is not.)
function resumeRequest() {
  const book = lastReading && bookById(lastReading.id);
  if (!book || !fileMayExist(book.path)) return null;
  return { book, resumed: true };
}
// What the first window is asked to open when Leaf starts. A book that Windows asked for (a double-click in File Explorer) replaces the one that was being read, and becomes the one that is
// reopened next time; one that cannot be opened is explained first and the old book still opens. With nothing asked, the book that was open when Leaf was closed opens again, on its page.
async function startupRequests(asked) {
  const requests = []; let opening = null;
  if (asked) { opening = await buildOpenRequest(asked); requests.push(opening); }
  const resume = opening?.book ? null : resumeRequest();
  if (resume) requests.push(resume);
  return requests;
}
// What the reader reports about a position: the page, the place in the text, how far down a scrolling page; nothing else is taken from it.
function cleanProgress(data) {
  if (!data || typeof data !== 'object' || !Number.isFinite(data.value)) return null;
  const clean = { value: Math.max(0, Math.min(0.999, data.value)) };
  for (const key of ['page', 'scene', 'offset']) if (Number.isFinite(data[key])) clean[key] = data[key];
  if (data.locator === null || (typeof data.locator === 'string' && data.locator.length <= 4096)) clean.locator = data.locator;
  if (typeof data.atEnd === 'boolean') clean.atEnd = data.atEnd;   // (the position is the last page: see read-state.cjs)
  return clean;
}
// The reader's last words as its window closes: a page turned a moment ago has not reached the server yet (it is sent a fraction of a second later), and the app ends with the window.
function saveProgressNow(event, id, data) {
  let written = false;
  try {
    const win = BrowserWindow.fromWebContents(event.sender);
    const book = win && appWindows.has(win) && typeof id === 'string' ? bookById(id) : null, clean = book ? cleanProgress(data) : null;
    if (book && clean) { applyProgress(book, clean); persist(); written = true; }
  } catch (error) { console.warn('The reading position was not written as the window closed:', error); }
  event.returnValue = written;   // assigned once: Electron answers the page on the first assignment
}
// A second start of Leaf: the running one comes to the front and, when the command line names a book, opens it.
async function handleSecondInstance(argv, workingDirectory) {
  await appStarted;
  const asked = openFiles.pickFile(argv, { defaultApp: process.defaultApp, cwd: workingDirectory, supported });
  if (argv.includes(START_HIDDEN_ARG) && !asked && libraryWindow()) return;   /* (Windows starting Leaf at sign-in while it already runs: nothing comes to the front) */
  const existing = libraryWindow(), win = existing || createWindow();
  reloadIfGone(win);
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  // A library window that is made now (only a shared library's window was left) starts as Leaf does: the book that was being read opens, unless a book was asked for.
  const requests = existing ? (asked ? [await buildOpenRequest(asked)] : []) : await startupRequests(asked);
  for (const request of requests) sendOpenRequest(win, request);
  if (!existing) beginHostResume(requests);
}
// The graphics card looked for once the program is up (Chromium's view of the adapters; gpu.cjs); until then the processor is assumed able and the card not.
async function detectGpu(kind = 'complete') {
  try { const info = await app.getGPUInfo(kind).catch(() => app.getGPUInfo('basic')); let features = {}; try { features = app.getGPUFeatureStatus(); } catch {} gpuInfo = describeGpu(info, features); }
  catch (error) { gpuInfo = { available: false, name: '', reason: 'The graphics card could not be looked at: ' + (error?.message || error) }; }
  console.log('[gpu] ' + (gpuInfo.available ? 'graphics card: ' + (gpuInfo.name || 'found') : 'no graphics card for the heavy work: ' + gpuInfo.reason));
}
app.whenReady().then(async () => {
  if (!singleInstance) return;
  detectGpu('basic').catch(() => {}); setTimeout(() => detectGpu().catch(() => {}), 6000).unref();   /* (2.0: the short report says at once whether there is a graphics card; the complete one, for its proper name, stopped the program for most of a second when it was asked for during the start, so it is asked for later) */
  statePath = path.join(app.getPath('userData'), 'library.json');
  pageEditBooks.sweepSync();   // (changed pages that were never kept, from a start that was cut short)
  colorizer.sweepPartial().catch(() => {}); colourCopies.sweepOld().catch(() => {});   // (what a start that was cut short left: pages being written; pages of a book's colouring that no one went on with for two weeks)
  ({ coverZoom, coverZoomAt } = uiSettings.read(path.dirname(statePath)));
  theme = themeStore.wantsDefaultColors(process.argv) ? resetTheme() : themeStore.read(path.dirname(statePath));
  try { const saved = JSON.parse(await fsp.readFile(statePath, 'utf8')); libraryPaths = Array.isArray(saved.libraryPaths) && saved.libraryPaths.length ? saved.libraryPaths : (saved.libraryPath ? [saved.libraryPath] : []); libraryPath = libraryPaths[0] || ''; libraryNames = saved.libraryNames && typeof saved.libraryNames === 'object' ? saved.libraryNames : {}; libraryDefaultLayouts = saved.libraryDefaultLayouts && typeof saved.libraryDefaultLayouts === 'object' ? Object.fromEntries(Object.entries(saved.libraryDefaultLayouts).filter(([, layout]) => defaultLayoutChoices.has(layout))) : {}; defaultReadingLayout = defaultLayout.savedDefaultLayout(saved, defaultLayoutChoices); defaultMangaLayout = defaultLayout.savedMangaLayout(saved, defaultLayoutChoices); deletedLibraryCaches = saved.deletedLibraryCaches && typeof saved.deletedLibraryCaches === 'object' ? saved.deletedLibraryCaches : {}; folderNames = saved.folderNames && typeof saved.folderNames === 'object' ? saved.folderNames : {}; splitCollections = Array.isArray(saved.splitCollections) ? saved.splitCollections.filter(key => typeof key === 'string').slice(0, 5000) : []; userCollections = userCollectionsModel.sanitize(saved.userCollections); duplicates = Array.isArray(saved.duplicates) ? saved.duplicates : []; filterCache = saved.filterCache && typeof saved.filterCache === 'object' ? saved.filterCache : null; hostConn.restore(saved.hostConnection); minimizeToTray = saved.minimizeToTray === true; useGpu = true; autoColorize = saved.autoColorize !== false; startOnLogin = saved.startOnLogin === true;voiceSettings = normalizeVoiceSettings(saved.voiceSettings);remoteFavorites = new Set(Array.isArray(saved.remoteFavorites) ? saved.remoteFavorites.filter(id => typeof id === 'string' && /^[a-f0-9]{8,64}$/.test(id)).slice(0, 100000) : []); folderCovers = saved.folderCovers && typeof saved.folderCovers === 'object' ? saved.folderCovers : {}; loadProfiles(saved); catalog = Array.isArray(saved.books) ? saved.books : []; if (saved.favoritesPerProfile !== true) migrateFavoritesToProfiles(); favoriteCollections = favoriteCollectionsModel.sanitize(saved.favoriteCollections, new Set(profiles.map(item => item.id))); excludedBookIds = new Set(Array.isArray(saved.excludedBookIds) ? saved.excludedBookIds : []); addedFiles = Array.isArray(saved.addedFiles) ? saved.addedFiles.filter(file => typeof file === 'string' && file) : []; networkEnabled = !!saved.networkEnabled; networkPin = saved.networkPin || ''; networkLegacyPin = typeof saved.networkLegacyPin === 'string' ? saved.networkLegacyPin : ''; serverPort = Number(saved.serverPort) || 0; for (const item of Array.isArray(saved.openedFiles) ? saved.openedFiles : []) if (item && typeof item.id === 'string' && typeof item.path === 'string') looseBooks.set(item.id, { ...item, loose: true }); lastReading = saved.lastReading && typeof saved.lastReading.id === 'string' ? (typeof saved.lastReading.host === 'string' && saved.lastReading.host ? { id: saved.lastReading.id, host: saved.lastReading.host } : { id: saved.lastReading.id }) : null; metadataSettings = sanitizeMetadataSettings(saved.metadataSettings); } catch {}
  setTimeout(() => { if (updateState.phase === 'idle') fsp.rm(path.join(os.tmpdir(), 'leaf-update'), { recursive: true, force: true }).catch(() => {}); }, 60000).unref();
  reconcileMarkedUpCopies(); baselineMetadata();
  if (!pairingPin.isShort(networkPin)) { if (networkPin && !networkLegacyPin) networkLegacyPin = networkPin; networkPin = pairingPin.newPin(); try { persist(); } catch {} }   /* (1.9.86: the PIN is four digits; the longer one an earlier Leaf made stays good for the computers that were paired with it) */
  favoriteWork.load(); try { favoriteWork.refresh(); favoriteWork.flush(); } catch {} favoriteWork.start();   // (the hearts there already are at the first start of 1.9.16 are noted now: they are the earlier favorites, not coloured of themselves; the work begins a little after the start, when the library is on show: what was not finished at the last quit goes on)
  hostDownloads.load(); setInterval(() => { try { hostDownloads.kick(); } catch {} }, 5000).unref();   // (the books of Download all books that were still to come at the last quit go on once the host is connected)
  ipcMain.handle('leaf:choose-folder', chooseLibrary); ipcMain.handle('leaf:pick-library-folder', pickLibraryFolder); ipcMain.handle('leaf:add-books', importBooks); ipcMain.handle('leaf:open-cover-log', async () => { await fsp.mkdir(path.dirname(coverLogPathFor()), { recursive: true }); if (!fs.existsSync(coverLogPathFor())) await fsp.writeFile(coverLogPathFor(), '', 'utf8'); return shell.openPath(coverLogPathFor()); }); ipcMain.handle('leaf:open-user-data-folder', async () => shell.openPath(app.getPath('userData'))); ipcMain.handle('leaf:open-metadata-log', async () => { await fsp.mkdir(path.dirname(metadataLogPathFor()), { recursive: true }); if (!fs.existsSync(metadataLogPathFor())) await fsp.writeFile(metadataLogPathFor(), 'Leaf Book Library — metadata match log\nOne line per book looked up after a scan: the catalogue it was matched to, or that nothing was found.\n\n', 'utf8'); return shell.openPath(metadataLogPathFor()); }); ipcMain.handle('leaf:sharing-status', async () => sharingStatus()); ipcMain.handle('leaf:sharing-refresh', async () => { if (listener) listener.query(); await refreshFirewallStatus(); return sharingStatus(); }); ipcMain.handle('leaf:sharing-allow-firewall', async () => { try { await sharing.allowThroughFirewall(serverPort); sharingState.firewallMessage = ''; } catch (error) { sharingState.firewallMessage = error.message; } await refreshFirewallStatus(); return sharingStatus(); }); ipcMain.handle('leaf:sharing-retry-internet', async () => { if (networkEnabled) await establishInternetAccess(); return sharingStatus(); }); ipcMain.handle('leaf:connect-library', async (_event, input, pin) => { try { const host = await hostConn.connect(input, pin); persist(false); return { ok: true, host }; } catch (error) { return { ok: false, error: error.message }; } }); ipcMain.handle('leaf:disconnect-host', async () => { hostConn.disconnect(); if (lastReading?.host) setLastReading(null); return sharingStatus(); }); ipcMain.handle('leaf:open-reader-log', async () => { await fsp.mkdir(path.dirname(readerLogPathFor()), { recursive: true }); if (!fs.existsSync(readerLogPathFor())) await fsp.writeFile(readerLogPathFor(), 'Leaf Book Library — reader log\nBooks that took more than three seconds to open, with what the reader was doing and waiting for at the time.\n\n', 'utf8'); return shell.openPath(readerLogPathFor()); }); ipcMain.handle('leaf:marked-up-copy', async (_event, id, open) => { const book = catalog.find(item => item.id === String(id)); if (!book) return { ok: false, error: 'Book is no longer in the library.' }; const files = await localCopyFiles(book); if (!files.length) return { ok: false, gone: true, error: 'The marked up copy is no longer there. It may have been moved, renamed or deleted.' }; if (open) shell.showItemInFolder(files[0]); return { ok: true, count: files.length }; }); ipcMain.handle('leaf:remove-local-copy', async (_event, id) => removeLocalCopies(String(id))); ipcMain.handle('leaf:remove-downloaded-copies', async (_event, ids) => removeDownloadedCopies(ids)); ipcMain.handle('leaf:download-host-book', async (event, id) => { const win = BrowserWindow.fromWebContents(event.sender); if (!win || !appWindows.has(win)) return { ok: false, error: 'A book can only be downloaded from the library window.' }; let last = 0; const report = (received, total) => { const now = Date.now(); if (now - last < 400 && received !== total) return; last = now; try { event.sender.send('leaf:download-progress', { id: String(id), received, total }); } catch {} }; return downloadHostBook(String(id), report); }); ipcMain.handle('leaf:open-book-folder', async (_event, id) => { const book = bookById(id); if (!book) return { ok: false, error: 'Book is no longer in the library.' }; if (!fs.existsSync(book.path)) return { ok: false, error: 'This book file is no longer available.' }; shell.showItemInFolder(book.path); return { ok: true }; }); ipcMain.handle('leaf:open-book-file', async (_event, id) => { try { const entry = await bookHandle(String(id)); return { ok: true, size: entry.servedSize }; } catch (error) { return { ok: false, error: error.code === 'ENOENT' ? 'This book file is no longer available. It may have been moved or deleted from your computer.' : (error.message || 'Could not open this book file.') }; } }); ipcMain.handle('leaf:read-book-range', (_event, id, begin, end) => readBookRange(String(id), begin, end)); ipcMain.handle('leaf:ready-for-files', readyForFiles); ipcMain.on('leaf:reading', readingChanged); ipcMain.on('leaf:quit-app', quitFromReader); ipcMain.on('leaf:rotatable', rotatableChanged); ipcMain.on('leaf:save-progress-sync', saveProgressNow); ipcMain.on('leaf:pages-editable', pagesEditableChanged); ipcMain.on('leaf:pdf-open', pdfOpenChanged); ipcMain.handle('leaf:pick-insert-pictures', pickInsertPictures); // The reader's fullscreen buttons: 'off', 'single' (this monitor) or 'span' (two monitors side by side; see window-span.cjs). Answers { ok, mode, reason?, message? }.
require('./titlebar.cjs').register({ ipcMain, Menu, BrowserWindow, isAppWindow: win => appWindows.has(win) });
ipcMain.handle('leaf:set-fullscreen', (event, requested) => {
  const target = BrowserWindow.fromWebContents(event.sender);
  if (!target || target.isDestroyed()) return { ok: false, mode: 'off', reason: 'failed', message: '' };
  controllerFor(target, require('electron').screen, { power: require('electron').powerMonitor }).setOnMode(spanTitleBar);
  return controllerFor(target, require('electron').screen, { power: require('electron').powerMonitor }).set(requested);
});
function spanTitleBar(win, mode) { let edge = ''; try { edge = themeStore.windowBackground(theme); } catch {} try { require('./titlebar.cjs').setSpanning(win, mode === 'span', edge); } catch {} }   // (2.0.1: fullscreen across two monitors has no title strip and no window buttons, like fullscreen on one)
  // The library that was saved is on show at once and the folders are scanned behind the window (with 14,000 books the scan took longer than everything else the start does together); a library that was never scanned has nothing to show, so that one is waited for.
  const fingerprintBefore = catalogFingerprint(), startupScan = libraryPaths.length ? scanLibrary() : null;
  if (startupScan) startupScan.then(() => { if (catalogFingerprint() !== fingerprintBefore) notifyLibraryChanged(); }).catch(error => console.warn('The scan of the library at the start failed:', error?.message || error));   // (a window that is there when the scan is over is told; one that is not yet loads the new list itself)
  if (startupScan && !catalog.length) await startupScan;
  registerConvertHandlers();
  registerPdfToolsHandlers();
  await startServer();
  const asked = openFiles.pickFile(process.argv, { defaultApp: process.defaultApp, cwd: process.cwd(), supported }); // started by a double-click on a book: the window opens it
  const backgroundStart = process.argv.includes(START_HIDDEN_ARG) && startOnLogin && !asked && trayController.show();   /* (1.9.87: started by Windows at sign-in: no window, only the tray icon, which is the way to it; without a tray icon the window opens as it always did) */
  if (!backgroundStart) openRequests.pending.push(...await startupRequests(asked));
  registerPrintingHandlers();
  hostConn.start(); powerMonitor.on('resume', () => hostConn.nudge()); powerMonitor.on('unlock-screen', () => hostConn.nudge());   // the host library connects again by itself, now and whenever the network comes back
  const firstWindow = createWindow({ hidden: backgroundStart }); if (backgroundStart) hiddenToTray.add(firstWindow); installApplicationMenu(); if (!backgroundStart) applyTray(); applyStartOnLogin(); setInterval(() => { try { if (profileSpan || scanRunning) return; if (reconcileMarkedUpCopies()) { persist(); notifyLibraryChanged(); } } catch (error) { console.warn('Checking the marked up copies failed:', error); } }, 4000); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); beginHostResume(openRequests.pending); appStartedDone();
}).catch(error => {
  // A Leaf that failed to start must not stay behind with no window, holding the lock: every later start (a book opened from Explorer, the shortcut) would hand over to it and end.
  console.error('Leaf could not start:', error);
  try { dialog.showErrorBox('Leaf could not start', String(error?.stack || error)); } catch {}
  app.exit(1);
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { try { favoriteWork.stop(); } catch {} try { hostDownloads.stop(); } catch {} });   // (what is known of the work on the favorites is written now; what was running is asked for again at the next start)
app.on('before-quit', () => { if (persistTimer) { try { persist(false); } catch {} } });   // (covers made in the last second are written before the program goes)
app.on('before-quit', () => { convertService.disposeSync(); });
app.on('before-quit', () => { keepAwake.release(); });
app.on('before-quit', () => { try { colorizer.stop(); } catch {} });   // (the colorization process goes with the program)
app.on('before-quit', () => { try { closeWorkWindow(); } catch {} });
app.on('before-quit', () => { pageEditBooks.sweepSync(); });
app.on('before-quit', () => { quitting = true; trayController.hide(); rarClient.close(); zipClient.close(); try { fs.rmSync(rarTmp, { recursive: true, force: true }); } catch {} summaryService.dispose().catch(() => {}); voiceService.dispose().catch(() => {}); hostConn.stop(); if (server) server.close(); closeBookHandles(); if (beacon) beacon.stop(); if (listener) listener.stop(); if (sharingState.internet.status === 'mapped') sharing.unmapPort(serverPort).catch(() => {}); });
