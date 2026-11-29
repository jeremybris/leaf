// Download all books and Colorize all books (1.9.16): the two items of the ⋮ menu of a collection (a series of books grouped together, or a collection made by the person), the bar at the foot of the window for downloading books from the
// host, and the lines of Settings > Library about the work done in the background on favorite books. The work itself is done by the program (main.cjs: host-downloads.cjs, favorite-work.cjs); the window asks for it, and asks how it goes.
// The pure parts (what is shown, what is said) are exported and tested; createBulkActions is the part that touches the page.

const isHostBook = book => Boolean(book && book.remote === true && /^h[a-f0-9]{8,64}$/.test(String(book.id)));
// The books of the collection that are on the host and not on this computer yet (a downloaded book is not listed by the host any more: it is not `remote`).
export function hostBooksOf(books) { const seen = new Set(), out = []; for (const book of Array.isArray(books) ? books : []) if (isHostBook(book) && !seen.has(book.id)) { seen.add(book.id); out.push(book); } return out; }
// The books of the collection that are on the host and can be coloured (comics, pictures, PDFs): what "Download All Colorized Books" asks the host to colour (2.0.12).
export function colourableHostBooksOf(books, isColourable) { return hostBooksOf(books).filter(book => { try { return isColourable(book) === true; } catch { return false; } }); }
// The books of the collection that have a copy on this device (2.0.13, "Delete All Local Copies"): in the app, the books downloaded from a shared library (and the marked up copy that stands in for one);
// in a browser on another computer, the books kept there for offline reading.
export function localCopiesOf(books, { isLocalApp = true, isCached = () => false } = {}) { const seen = new Set(), out = []; for (const book of Array.isArray(books) ? books : []) { if (!book || !book.id || seen.has(book.id)) continue; let has = false; try { has = isLocalApp ? Boolean(book.downloadedFrom || book.hostCopy) : isCached(book.id) === true; } catch { has = false; } if (has) { seen.add(book.id); out.push(book); } } return out; }
export function deleteCopiesQuestion(count, isLocalApp = true) { const many = count !== 1; return isLocalApp
  ? 'This moves the ' + (many ? count + ' books' : 'book') + ' of this collection that you downloaded from a shared library to the Recycle Bin, with the marked-up ' + (many ? 'copies made from them' : 'copy made from it') + ' (the pen markings in a copy are lost). Only the files on this device are removed: ' + (many ? 'the books stay' : 'the book stays') + ' in the shared library, and nothing else of this collection is touched.'
  : 'This removes the ' + (many ? count + ' books' : 'book') + ' of this collection kept on this device for offline reading (pen markings saved in a copy are lost). ' + (many ? 'The books stay' : 'The book stays') + ' in the shared library.'; }
export function deleteCopiesAnswer(result) { const removed = Number(result && result.removed) || 0, failed = Number(result && result.failed) || 0; if (!removed && !failed) return 'There was no local copy to delete.'; return (removed ? 'Deleted the local ' + (removed === 1 ? 'copy of 1 book' : 'copies of ' + removed + ' books') + ' from this device.' : 'No local copy could be deleted.') + (failed ? ' ' + (failed === 1 ? '1 copy' : failed + ' copies') + ' could not be removed.' : ''); }
export function colourableBooksOf(books, isColourable) { const seen = new Set(), out = []; for (const book of Array.isArray(books) ? books : []) if (book && book.id && isColourable(book) && !seen.has(book.id)) { seen.add(book.id); out.push(book); } return out; }

const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);
// The bar at the foot of the window: { hidden, label, count, percent, valueText, cancel: 'none' | 'cancel' }.
export function downloadBarState(status) {
  const s = status && typeof status === 'object' ? status : {}, total = Number(s.total) || 0, waiting = Number(s.waiting) || 0;
  if (!(waiting > 0) || s.halted) return { hidden: true, label: '', count: '', percent: 0, valueText: '', cancel: 'none' };
  const host = s.host || 'the shared library', processed = (Number(s.done) || 0) + (Number(s.failed) || 0) + (Number(s.notBlackAndWhite) || 0) + (Number(s.unknown) || 0) + (Number(s.notColourable) || 0), current = s.current;
  // (a book the host colours first, 2.0.12: the colouring is the first four fifths of its part of the bar - the pages coloured so far - and its download the last fifth)
  const part = current && Number(current.total) > 0 ? Math.min(1, Number(current.received) / Number(current.total)) : 0, colouring = Boolean(current && current.stage === 'coloring');
  const fraction = current && current.hostColour ? (colouring ? part * 0.8 : 0.8 + part * 0.2) : part;
  const percent = total > 0 ? Math.max(0, Math.min(100, Math.round(((processed + fraction) / total) * 100))) : 0;
  let label = 'Downloading books from ' + host;
  if (s.paused) label = 'Waiting for ' + host + ' to be reachable again…';
  else if (current && current.stage === 'looking') label = 'Looking at the books of ' + host + ' for color';
  else if (colouring) label = 'Coloring on ' + host;
  else if (s.hostColour) label = 'Downloading colored books from ' + host;
  if (current && current.title && !s.paused) label += ' · ' + current.title + (colouring && Number(current.total) > 0 ? ' (page ' + Math.min(Number(current.total), Number(current.received) || 0) + ' of ' + Number(current.total) + ')' : ''); else if (!s.paused) label += '…';   // (work going on ends with an ellipsis; the name of the book in hand takes its place)
  return { hidden: false, label, count: Math.min(total, processed + 1) + ' / ' + total, percent, valueText: plural(processed, 'book', 'books') + ' of ' + total + (current && current.total ? ', ' + percent + '%' : ''), cancel: 'cancel' };
}
// What is said when a batch is over: null while it goes on.
export function downloadSummary(status) {
  const s = status && typeof status === 'object' ? status : {}; if (!s.finished) return null;
  const host = s.host || 'the shared library';
  if (s.message === 'stopped') return 'Stopped downloading books from ' + host + ': the books already downloaded are kept.';
  const parts = []; const done = Number(s.done) || 0, failed = Number(s.failed) || 0;
  if (done) parts.push(plural(done, 'book', 'books') + ' downloaded' + (Number(s.coloured) > 0 ? ' (' + Number(s.coloured) + ' colored by ' + host + ' first)' : ''));
  if (Number(s.notColourable) > 0) parts.push(plural(Number(s.notColourable), 'book', 'books') + ' cannot be colored and ' + (Number(s.notColourable) === 1 ? 'was' : 'were') + ' not downloaded');
  if (Number(s.notBlackAndWhite) > 0) parts.push(plural(Number(s.notBlackAndWhite), 'book was', 'books were') + ' in color already and not downloaded');
  if (Number(s.unknown) > 0) parts.push(plural(Number(s.unknown), 'book', 'books') + ' could not be looked at');
  if (failed) parts.push(plural(failed, 'book', 'books') + ' could not be downloaded');
  const text = parts.length ? parts.join('; ') : 'Nothing was left to download';
  const note = s.message && s.message !== 'stopped' ? String(s.message).trim().replace(/[.\s]+$/, '') : '';
  return text + (note ? '. ' + note : '') + '.';
}
// What is said when "Colorize all books" was asked: the answer of the program (/api/books/colorize-book) and what was handed to the downloads.
export function colourStartText({ reply = null, hostBooks = 0 } = {}) {
  const r = reply || {}, parts = [], queued = Number(r.queued) || 0;
  if (queued) parts.push('Coloring ' + plural(queued, 'book', 'books') + ' in the background (the black-and-white ones; a book in color is left as it is)');
  if (hostBooks) parts.push(plural(hostBooks, 'book of the shared library is', 'books of the shared library are') + ' looked at first and downloaded to be colored when black and white');
  const already = (Number(r.alreadyColoured) || 0) + (Number(r.already) || 0); if (already) parts.push(plural(already, 'book has', 'books have') + ' a colored copy already');
  if (!parts.length) return Number(r.notColourable) > 0 ? 'Only comics, pictures and PDFs can be colored.' : 'There is nothing to color here.';
  return parts.join('. ') + '.';
}
// What is said when the books given to be coloured are all done.
export function colourBatchText(batch) {
  const b = batch || {}; const parts = [];
  if (Number(b.done) > 0) parts.push(plural(Number(b.done), 'book', 'books') + ' colored');
  if (Number(b.inColour) > 0) parts.push(plural(Number(b.inColour), 'book was', 'books were') + ' in color already');
  if (Number(b.failed) > 0) parts.push(plural(Number(b.failed), 'book', 'books') + ' could not be colored');
  return parts.length ? 'Coloring is finished: ' + parts.join(', ') + '.' : 'Coloring is finished.';
}
// The lines of Settings > Library about the favorites.
export function favoriteStatusText(status) {
  const s = status && typeof status === 'object' ? status : null; if (!s) return '';
  if (s.enabled === false) return 'Switched off: favorite books are left as they are.';
  const lines = [];
  if (!s.favorites) lines.push('No favorite books yet. A book given a heart is looked at, its contents and puzzles found and, when it is black and white, colored, in the background.');
  else if (s.working) lines.push('Working on "' + (s.working.title || 'a book') + '": ' + s.working.step + (s.waiting ? ' · ' + plural(s.waiting, 'book is', 'books are') + ' waiting.' : '.'));
  else if (s.waiting) lines.push(plural(s.waiting, 'favorite book is', 'favorite books are') + ' waiting for the application to be quiet.');
  else lines.push('All ' + plural(s.favorites, 'favorite book', 'favorite books') + ' ' + (s.favorites === 1 ? 'is' : 'are') + ' looked after.');
  if (s.earlier) lines.push(plural(s.earlier, 'earlier favorite is', 'earlier favorites are') + ' not colored of itself: only books given a heart from now on are.');
  if (s.failed) lines.push(plural(s.failed, 'book', 'books') + ' could not be finished; it will not be tried again until you look at the favorites again.');
  return lines.join(' ');
}

export function createBulkActions({ document: doc = document, $, state, request, toast, isLocalApp, isColourable, hasDownload = () => false, localCopies = null, loadState = () => {}, closeBookMenus = () => {}, setTimer = setInterval, pollMs = 2000 } = {}) {
  let lastDownload = null, lastBatch = null, wasDownloading = false, wasColouring = false;
  const connected = () => Boolean(state && state.hostConnection && state.hostConnection.saved && state.hostConnection.status === 'connected');
  const optionOf = (menu, label, handler) => { const option = doc.createElement('button'); option.type = 'button'; option.className = 'book-menu-item'; option.setAttribute('role', 'menuitem'); option.textContent = label; option.hidden = true; option.onclick = event => { event.stopPropagation(); closeBookMenus(); handler(); }; menu.appendChild(option); return option; };

  // ---- the bar at the foot of the window
  function showDownloads(status) {
    const panel = $('download-progress-panel'); if (!panel) return; const bar = downloadBarState(status);
    panel.hidden = bar.hidden; if (bar.hidden) return;
    $('download-progress-label').textContent = bar.label; $('download-progress-count').textContent = bar.count; $('download-progress-fill').style.width = bar.percent + '%';
    const track = $('download-progress-track'); track.setAttribute('aria-valuenow', String(bar.percent)); track.setAttribute('aria-valuetext', bar.valueText);
    $('download-cancel').hidden = bar.cancel === 'none';
  }
  async function refreshDownloads() {
    if (!isLocalApp || !state) return;
    if (!connected() && !wasDownloading) return;
    let status; try { status = await request('/api/host-downloads'); } catch { return; }
    lastDownload = status; showDownloads(status);
    const active = Number(status.waiting) > 0 && !status.halted;
    if (wasDownloading && !active) { const text = downloadSummary(status); wasDownloading = false; request('/api/host-downloads/seen', { method: 'POST', body: '{}' }).catch(() => {}); if (text) toast(text); loadState(); }
    if (active) wasDownloading = true;
  }
  async function cancelDownloads() {
    const button = $('download-cancel'); if (button) button.disabled = true;
    try { const status = await request('/api/host-downloads/cancel', { method: 'POST', body: '{}' }); lastDownload = status; showDownloads(status); toast('Stopped downloading books from ' + (status.host || 'the shared library') + ': the books already downloaded are kept.'); wasDownloading = false; loadState(); }
    catch (error) { toast(error.message || 'The downloads could not be stopped.'); }
    finally { if (button) button.disabled = false; }
  }

  // ---- the books given to be coloured: told when they are all done
  async function refreshColouring() {
    if (!isLocalApp || !state) return;
    let status; try { status = await request('/api/favorite-work'); } catch { return; }
    paintFavoriteStatus(status);
    const batch = status.bulk;
    if (batch && batch.active) wasColouring = true;
    else if (batch && wasColouring) { wasColouring = false; lastBatch = batch; request('/api/favorite-work/batch-seen', { method: 'POST', body: '{}' }).catch(() => {}); toast(colourBatchText(batch)); loadState(); }
  }

  // ---- the two items of a collection's menu
  async function downloadAll(booksOf) {
    const books = hostBooksOf(booksOf()); if (!books.length) { toast('Every book of this collection is on this computer already.'); return; }
    try {
      const status = await request('/api/host-downloads', { method: 'POST', body: JSON.stringify({ ids: books.map(book => book.id) }) });
      lastDownload = status; wasDownloading = true; showDownloads(status);
      toast('Downloading ' + plural(status.added || books.length, 'book', 'books') + ' from ' + (status.host || 'the shared library') + ' in the background.');
    } catch (error) { toast(error.message || 'The books could not be downloaded.'); }
  }
  // "Download All Colorized Books" (2.0.12): the host colours each book (as a copy, on the host) and this computer downloads the coloured copies. A book in colour already is downloaded as it is.
  async function downloadAllColorized(booksOf) {
    const books = colourableHostBooksOf(booksOf(), isColourable); if (!books.length) { toast('This collection has no book of the shared library that can be colored (only comics, pictures and PDFs can).'); return; }
    try {
      const status = await request('/api/host-downloads', { method: 'POST', body: JSON.stringify({ ids: books.map(book => book.id), hostColour: true }) });
      lastDownload = status; wasDownloading = true; showDownloads(status);
      toast((status.host || 'The shared library') + ' is coloring ' + plural(status.added || books.length, 'book', 'books') + '; each colored copy is downloaded when it is done. A book in color already is downloaded as it is.');
    } catch (error) { toast(error.message || 'The books could not be colored and downloaded.'); }
  }
  // "Delete All Local Copies" (2.0.13): the local copies of the books of this collection, on this device only. A question comes first.
  const copiesOf = books => localCopies ? localCopiesOf(books, { isLocalApp, isCached: localCopies.isCached }) : [];
  async function deleteLocalCopies(booksOf) {
    const books = copiesOf(booksOf()); if (!books.length) { toast('No book of this collection has a local copy on this device.'); return; }
    try {
      if (!await localCopies.confirm(deleteCopiesQuestion(books.length, isLocalApp))) return;
      toast(deleteCopiesAnswer(await localCopies.remove(books.map(book => book.id))));
    } catch (error) { toast(error.message || 'The local copies could not be deleted.'); }
  }
  async function colorizeAll(booksOf) {
    const books = colourableBooksOf(booksOf(), isColourable); if (!books.length) { toast('Only comics, pictures and PDFs can be colored.'); return; }
    const local = books.filter(book => !isHostBook(book)), remote = hostBooksOf(books);
    let reply = null, hosted = 0, failure = '';
    try { if (local.length) reply = await request('/api/books/colorize-book', { method: 'POST', body: JSON.stringify({ ids: local.map(book => book.id) }) }); } catch (error) { failure = error.message || 'The coloring could not be started.'; }
    if (remote.length && hasDownload()) { try { const status = await request('/api/host-downloads', { method: 'POST', body: JSON.stringify({ ids: remote.map(book => book.id), colour: true }) }); hosted = status.added || 0; if (hosted) { lastDownload = status; wasDownloading = true; showDownloads(status); } } catch (error) { failure = failure || error.message || 'The books of the shared library could not be looked at.'; } }
    if (failure && !reply && !hosted) { toast(failure); return; }
    toast(colourStartText({ reply, hostBooks: hosted })); if (reply && reply.queued) wasColouring = true; refreshColouring();
  }
  // Called by a collection card as it is made: the two items, shown (or not) when the menu is opened, from the books the collection holds at that moment.
  function menuItems(menu, booksOf, more) {
    const download = optionOf(menu, 'Download All Books', () => downloadAll(booksOf)), downloadColoured = optionOf(menu, 'Download All Colorized Books', () => downloadAllColorized(booksOf)), colour = optionOf(menu, 'Colorize All Books', () => colorizeAll(booksOf)), deleteCopies = optionOf(menu, 'Delete All Local Copies', () => deleteLocalCopies(booksOf));
    deleteCopies.classList.add('book-menu-wrap'); deleteCopies.classList.add('book-menu-remove'); download.classList.add('book-menu-wrap'); downloadColoured.classList.add('book-menu-wrap'); colour.classList.add('book-menu-wrap');
    const refresh = () => {
      let books = []; try { books = booksOf() || []; } catch { books = []; }
      download.hidden = !(isLocalApp && hasDownload() && hostBooksOf(books).length > 0);   // (the computer that shares its library has no book to download)
      downloadColoured.hidden = !(isLocalApp && hasDownload() && colourableHostBooksOf(books, isColourable).length > 0);   // (2.0.12; not on the computer that shares its library: its books are its own)
      colour.hidden = !(isLocalApp && colourableBooksOf(books, isColourable).length > 0);
      deleteCopies.hidden = !(copiesOf(books).length > 0);   // (2.0.13: only a collection with a copy on this device has it)
    };
    if (more && more.addEventListener) more.addEventListener('click', refresh, true);
    return { download, downloadColoured, colour, deleteCopies, refresh };
  }

  // ---- Settings > Library: the favorites
  function paintFavoriteStatus(status) {
    const text = $('favorite-work-status'); if (!text) return;
    text.textContent = favoriteStatusText(status); const box = $('favorite-work-enabled'); if (box && status && typeof status.enabled === 'boolean') box.checked = status.enabled;
    const earlier = $('favorite-work-earlier'); if (earlier) earlier.hidden = !(status && status.earlier > 0 && status.enabled !== false);
  }
  async function setFavoriteWork(enabled) { try { paintFavoriteStatus(await request('/api/favorite-work', { method: 'PUT', body: JSON.stringify({ enabled }) })); } catch (error) { toast(error.message || 'The setting could not be saved.'); refreshColouring(); } }
  async function adoptEarlier() { try { const reply = await request('/api/favorite-work/earlier', { method: 'POST', body: '{}' }); paintFavoriteStatus(reply.status); toast(reply.count ? plural(reply.count, 'earlier favorite is', 'earlier favorites are') + ' colored too, when black and white.' : 'There is no earlier favorite to color.'); } catch (error) { toast(error.message || 'It could not be done.'); } }
  async function recheck() { try { const reply = await request('/api/favorite-work/recheck', { method: 'POST', body: '{}' }); paintFavoriteStatus(reply.status); toast(reply.count ? 'Looking at ' + plural(reply.count, 'favorite book', 'favorite books') + ' again, in the background.' : 'There is no favorite book yet.'); } catch (error) { toast(error.message || 'It could not be done.'); } }

  function init() {
    if (!isLocalApp) return;
    $('download-cancel')?.addEventListener('click', cancelDownloads);
    $('favorite-work-enabled')?.addEventListener('change', event => setFavoriteWork(event.target.checked));
    $('favorite-work-earlier')?.addEventListener('click', adoptEarlier); $('favorite-work-recheck')?.addEventListener('click', recheck);
    setTimer(refreshDownloads, pollMs); setTimer(refreshColouring, 5000);
    refreshDownloads(); refreshColouring();
  }
  return { init, menuItems, downloadAll, downloadAllColorized, colorizeAll, deleteLocalCopies, refreshDownloads, refreshColouring, cancelDownloads, showDownloads, paintFavoriteStatus, lastDownload: () => lastDownload, lastBatch: () => lastBatch };
}
