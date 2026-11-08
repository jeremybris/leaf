// The metadata matcher: when "Search for Metadata" is pressed, every book that has no details yet is looked up in the
// catalogues (see match.cjs) and what is found is written to the book — its author, publisher, release date, summary,
// genres and ratings — the way Plex fills in a film. Nothing happens without an internet connection; a book that no
// catalogue knows is marked as checked, and is asked about again when the button is pressed again. Matching runs in
// the background, two books at a time, and reports its progress for the status bar.
//
// The cover is a separate decision (settleCover): the picture Leaf makes from the book's first page is kept when that
// page is cover art, and the catalogues' cover art is used when it is not. Whether the first page is cover art is read
// from what the library window saw on it (book.firstPage, see first-page.js): a cover the book itself declares is one;
// more than twenty words make it a page of text; one more page in the file than the catalogue counts, or the book's
// title on the page, make it a cover.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path');
const { matchBook, providersOf, createAnswerCache, subjectOf } = require('./match.cjs');
const { extraCovers } = require('./covers.cjs');
const { fetchImage, request, backlogMs, isLaterHost, clearMemo } = require('./http.cjs');
const { createBreaker } = require('./breaker.cjs');
const { PROVIDERS, publicationFor } = require('./providers.cjs');

// Books are looked up several at a time: two at least, and up to eight while no site's queue reaches further than BACKLOG_MS ahead. Each site is asked at its own polite pace (http.cjs), so the books wait for
// their turn at the sites, not for each other, and what a site does not allow is not asked of it sooner because more books are in hand.
// The slow sites (shops, Apple's search) have a queue of their own: up to MAX_LATER books wait at them at once.
// Covers are chosen on the side, MAX_COVERS at a time.
const MIN_ACTIVE = 2, MAX_ACTIVE = 8, MAX_LATER = 6, MAX_COVERS = 3, BACKLOG_MS = 5000, ONLINE_CHECK_TIMEOUT = 5000;
const MARK = '…';   // what the library shows where a catalogue had nothing
const WORD_LIMIT = 20;   // a first page with more words than this is a page of text, not a cover
// Formats whose page count is a count of real pages, so it can be set against the catalogue's (an EPUB's count is Leaf's own reckoning).
const COUNTED_PAGES = new Set(['PDF', 'CBZ', 'CBR', 'CB7', 'CBT', 'ZIP', 'RAR', 'RAR5', '7Z']);
// Formats whose first page the library window can look at and make a cover from.
const EXAMINABLE = new Set(['PDF', 'EPUB', 'KEPUB', 'CBZ', 'CBR', 'CB7', 'CBT', 'ZIP', 'RAR', 'RAR5', '7Z', 'JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF']);

function createMetadataMatcher({ coverPathFor, persist, logPath, settings, isOnline, findBook, now = () => Date.now(), limits = {} }) {
  const minActive = limits.min ?? MIN_ACTIVE, maxActive = limits.max ?? MAX_ACTIVE, backlogLimit = limits.backlogMs ?? BACKLOG_MS;
  // done: the books whose first look is over; later: the books that have a later look to wait for (total) and have had it (done).
  const state = { running: false, cancelled: false, total: 0, done: 0, matched: 0, unmatched: 0, failed: 0, offline: false, current: '', startedAt: 0, finishedAt: 0, revision: 0, covers: 0, later: { total: 0, done: 0 } };
  let queue = [], later = [], active = 0, laterActive = 0, stopRequested = false, batch = Promise.resolve(), laterRecheck = null, queueLeft = 0;   // (queueLeft: how many books a cancelled search left unlooked-up)
  // The reasons that sources gave for not answering, noted in the log once per search (a refused key would otherwise be told once per book, or never).
  const noted = new Set();
  const names = new Map(PROVIDERS.map(provider => [provider.id, provider.name]));
  // A source that did not answer three times in a row is left alone for a few minutes (see breaker.cjs), and the log says so once.
  const breaker = createBreaker({
    now,
    onOpen: (id, reason, backoff) => log('NOTE     ' + (names.get(id) || id) + ' is left out of the searches for ' + (backoff >= 60000 ? Math.round(backoff / 60000) + ' minutes' : Math.round(backoff / 1000) + ' seconds') + ': it did not answer three times in a row (' + String(reason).replace(/\s+from\s+https?:\/\/\S+/g, '').slice(0, 90) + ')'),
    onClose: id => log('NOTE     ' + (names.get(id) || id) + ' answers again and is in the searches again'),
  });
  let recheck = null, coverQueue = [], coverActive = 0;
  const cache = createAnswerCache({ now });   // (what the fast sources answered for the first look, for the later look)
  const coverWork = new Set();   // ids whose cover is being settled

  function log(line) { if (!logPath) return; try { fs.appendFileSync(logPath(), new Date(now()).toISOString().replace('T', ' ').slice(0, 19) + '  ' + line + '\n', 'utf8'); } catch {} }
  function status() { return { ...state, covers: coverWork.size + coverQueue.length, stopping: stopRequested && (state.running || coverWork.size > 0), queued: queue.length + later.length, active: active + laterActive, skipping: breaker.state().filter(item => breaker.isOpen(item.id)).map(item => names.get(item.id) || item.id) }; }

  // Whether the computer can reach the catalogues: the system's word first, then one small request.
  async function online() {
    try { if (isOnline && isOnline() === false) return false; } catch {}
    try { await request('https://www.googleapis.com/books/v1/volumes?q=isbn:9780000000000&maxResults=1', { json: true, timeout: ONLINE_CHECK_TIMEOUT }); return true; }
    catch (error) { if (error?.status || error?.kind === 'busy') return true; }   // an answer, even an error page, or a site that asks for a pause, means the connection is there
    try { await request('https://openlibrary.org/search.json?q=leaf&limit=1', { json: true, timeout: ONLINE_CHECK_TIMEOUT }); return true; } catch (error) { return Boolean(error?.status || error?.kind === 'busy'); }
  }

  // Books that a search should look up: every book of this computer's that has no match yet (never asked about,
  // asked while offline, not answered, or not found — the person pressing the button is the reason to try again).
  function needsMatch(book) {
    if (book.remote) return false;
    const meta = book.metadata;
    return !meta || !meta.checkedAt || meta.status !== 'matched' || meta.partial === true;   // (partial: only the first look was made, the search was ended before the later one)
  }

  // Queues the books that need a match and runs them in the background; returns at once.
  function run(books, { force = false, reason = 'search' } = {}) {
    const wanted = (books || []).filter(book => force || needsMatch(book));
    const queuedIds = new Set(queue.map(book => book.id));
    let added = 0;
    for (const book of wanted) if (!queuedIds.has(book.id)) { queue.push(book); added++; }
    if (!queue.length) return { ...status(), added };
    state.total += added;
    if (!state.running) { noted.clear(); breaker.reset(); cache.clear(); clearMemo(); state.running = true; state.startedAt = now(); state.finishedAt = 0; state.done = 0; state.total = queue.length; state.later = { total: 0, done: 0 }; later = []; state.matched = 0; state.unmatched = 0; state.failed = 0; state.offline = false; state.cancelled = false; stopRequested = false; log('MATCHING STARTED  ' + queue.length + ' book(s) (' + reason + ')'); batch = (async () => { if (!(await online())) { state.offline = true; for (const book of queue) if (book.metadata?.status !== 'matched') markOffline(book); queue = []; log('OFFLINE  no internet connection; nothing was looked up'); finish(); return; } pump(); await new Promise(resolve => { finishResolve = resolve; }); })(); }
    return { ...status(), added };
  }
  let finishResolve = null;
  function finish() { state.running = false; state.current = ''; state.finishedAt = now(); state.revision++; log('MATCHING FINISHED  matched ' + state.matched + ', not found ' + state.unmatched + (state.failed ? ', failed ' + state.failed : '') + (state.offline ? ', offline' : '') + (state.cancelled ? ', cancelled (' + (queueLeft) + ' not looked up)' : '')); try { persist(); } catch {} if (finishResolve) { finishResolve(); finishResolve = null; } settleStop(); }
  const maybeFinish = () => { if (state.running && !queue.length && !active && !later.length && !laterActive) finish(); };
  // First looks: while the fast sites' queues are short. (The slow sites' queues are the later looks' business.)
  function pump() {
    const room = () => active < minActive || (active < maxActive && backlogMs(host => !isLaterHost(host)) < backlogLimit);
    while (queue.length && !stopRequested && room()) { const book = queue.shift(); active++; matchOne(book).catch(error => { state.failed++; log('FAILED   "' + (book.title || book.filename) + '" — ' + (error?.message || error)); }).finally(() => { active--; state.done++; state.revision++; pump(); maybeFinish(); }); }
    maybeFinish();
    // The sites' queues shorten with time, not only when a book is done: another look a little later, so the places stay filled.
    if (queue.length && !stopRequested && state.running && !recheck) { recheck = setTimeout(() => { recheck = null; pump(); }, 400); recheck.unref?.(); }
  }
  // Later looks: while the slow sites' queues are short, a few books at a time.
  function pumpLater() {
    const room = () => laterActive < 1 || (laterActive < MAX_LATER && backlogMs(isLaterHost) < backlogLimit);
    while (later.length && !stopRequested && room()) { const item = later.shift(); laterActive++; finishLater(item).catch(error => { state.failed++; log('FAILED   "' + item.label + '" — ' + (error?.message || error)); }).finally(() => { laterActive--; state.later.done++; state.revision++; pumpLater(); maybeFinish(); }); }
    maybeFinish();
    if (later.length && !stopRequested && state.running && !laterRecheck) { laterRecheck = setTimeout(() => { laterRecheck = null; pumpLater(); }, 400); laterRecheck.unref?.(); }
  }
  // (A cover is looked for by the book's id when its turn comes: the record may have been made anew by then.)
  // A cover is chosen when the book's details are written (apply), a few at a time and apart from the looking, which does not wait for the sites that cover art is sought at.
  function queueCover(book) { if (!coverQueue.includes(book)) coverQueue.push(book); pumpCovers(); }
  function pumpCovers() {
    while (coverQueue.length && coverActive < MAX_COVERS) { const queued = coverQueue.shift(), book = findBook ? findBook(queued.id) : queued; if (!book) continue; coverActive++; settleAgain(book).catch(error => log('FAILED   cover of "' + (book.title || book.filename) + '" — ' + (error?.message || error))).finally(() => { coverActive--; state.revision++; pumpCovers(); settleStop(); }); }
  }
  // Stops the search: the books not started yet are given up (they stay unmatched, for the next search), the books being looked up finish their look and keep what they found (and start no cover download: apply does not queue one once the search is stopped), the covers waiting to be
  // settled wait for the next search (resumeCovers takes them up). Cancelling is noted in the status and the log. `stopping` in the status says that the stop is still being carried out: books or covers in hand are finishing.
  function stop() { const busy = Boolean(state.running || coverWork.size || coverQueue.length); if (state.running) { state.cancelled = true; queueLeft = queue.length + later.length; log('CANCELLED  ' + queueLeft + ' book(s) not looked up'); } if (busy) stopRequested = true; queue = []; later = []; coverQueue = []; clearTimeout(recheck); recheck = null; clearTimeout(laterRecheck); laterRecheck = null; state.revision++; }
  // The stop has been carried out (nothing is running and no cover is in hand): the flag that told the books in hand to start no cover work is put down, so the cover work that comes later (a first page the window looks at) is not taken for part of the stopped search.
  function settleStop() { if (stopRequested && !state.running && !coverWork.size && !coverQueue.length) stopRequested = false; }
  // The covers that a stopped search left undecided: the matches were written (the book is matched, not partial) but the cover choice was given up with the queue, or never made. Taken up again by the next Search for Metadata, whether or not any book is left to look up.
  // A book whose first page the window has not looked at stays "pending" in settleCover; the window looks at it.
  // (A book whose first look was written and whose later look has not been made is taken up too: before a stop its first look queued the cover, and the later look keeps that choice when the page count and the cover agree.)
  function coversLeft(books) {
    const out = [];
    for (const book of books || []) {
      const meta = book && book.metadata;
      if (!meta || book.remote || book.customCover || meta.status !== 'matched') continue;
      if (meta.coverDecision && meta.coverDecision.choice !== 'pending') continue;
      if (!coverQueue.includes(book) && !coverWork.has(book.id)) out.push(book);
    }
    return out;
  }
  function resumeCovers(books) {
    const left = coversLeft(books);
    for (const book of left) coverQueue.push(book);
    if (left.length) pumpCovers();
    return left.length;
  }
  function markOffline(book) { book.metadata = { ...(book.metadata || {}), status: 'offline', checkedAt: now() }; }

  async function matchOne(queued, { force = false } = {}) {
    const config = settings();
    // A scan may have replaced the book's record since it was queued: the current record is the one written to.
    const book = (findBook && findBook(queued.id)) || queued;
    if (!force && !needsMatch(book)) return;
    const label = book.title || book.filename || '';
    state.current = label;   // for the status bar (two books run at once; the bar shows the later one)
    if (force) { breaker.reset(); clearMemo(); }   // (a book asked for by hand is looked up in every source, and asked again)
    const options = { keys: config.keys || {}, amazonDomain: config.amazonDomain || 'com', disabled: config.disabled || [], breaker, cache: force ? null : cache };
    const wasPartial = book.metadata?.partial === true && book.metadata.status === 'matched';   // (a book whose first look was made by a search that ended early)
    // A book asked for by hand has one look, at every source. So has a book that no source of the later look is asked about now.
    const everyone = force ? [] : providersOf(book, options), slow = everyone.filter(provider => provider.later && !breaker.isOpen(provider.id));
    if (force || !slow.length) { await conclude(book, await matchBook(wasPartial ? beforeFirstLook(book) : book, options), label, wasPartial, force); return; }
    // The first look: the fast sources, whose answer is written at once, asked with the author the book has (the title alone is a round of the later look, when the shops have had their say). A book whose first look was made
    // by a search that ended early goes on to its later look.
    let first = wasPartial;
    const fast = everyone.filter(provider => !provider.later);
    if (!first && fast.length) {
      const result = await matchBook(book, { ...options, providers: fast, retryWithoutAuthor: false }); note(result);
      if (result?.matched) { await apply(book, result, { partial: true }); first = true; log('FIRST LOOK  "' + label + '" → ' + result.best.sourceName + ' "' + result.title + '" (' + Math.round(result.best.score * 100) + '%)'); }
    }
    if (stopRequested) return;   // (the book keeps what the first look wrote, and is marked partial)
    later.push({ book, label, first }); state.later.total++; pumpLater();
  }

  // The later look: every source, the slow ones too. A person who asked for the slow sites only where nothing else knows the book is not made to wait for them for a book that is known.
  async function finishLater({ book: queued, label, first }) {
    const config = settings();
    // The book's record as it is now: a scan of the library, while the book waited, made a new one (and a book that was removed is no longer looked for).
    const book = findBook ? findBook(queued.id) : queued;
    if (!book) return;
    state.current = label;
    if (first && config.allShops === false && book.metadata?.partial === true) {
      book.metadata = { ...book.metadata, checkedAt: now() }; delete book.metadata.partial; try { persist(book); } catch {}
      state.matched++; log('MATCHED  "' + label + '" → ' + book.metadata.sourceName + ' "' + book.metadata.title + '" (' + Math.round((book.metadata.confidence || 0) * 100) + '%)'); return;
    }
    await conclude(book, await matchBook(beforeFirstLook(book), { keys: config.keys || {}, amazonDomain: config.amazonDomain || 'com', disabled: config.disabled || [], breaker, cache }), label, first);
  }
  // The book as it was before its first look wrote to it: the later look asks the catalogues what a single look would have asked (the author the file gave, not the one the first look found; no ISBN that the first look
  // found, which would make the later look confirm the first), and what the person has changed since is kept as it is.
  function beforeFirstLook(book) {
    const meta = book.metadata;
    if (!meta || meta.partial !== true) return book;
    const copy = { ...book };
    for (const field of meta.filled || []) if (book[field] === meta[field]) copy[field] = '';
    if (meta.was && typeof meta.was.author === 'string' && book.author === (meta.authors || []).join(', ')) copy.author = meta.was.author;
    return copy;
  }

  // What a source said when it did not answer: told once per search (the address of the book's page is cut to its host).
  function note(result) {
    for (const message of new Set((result?.failures || []).map(item => String(item).replace(/https?:\/\/([^\s/?#]+)\S*/g, '$1')))) if (!noted.has(message)) { noted.add(message); log('NOTE     a source did not answer: ' + message); }
  }
  // The end of a book's looking: what was found is written, or the book is marked as not found or as not answered.
  // Whether the series of a manga or light novel is still coming out (Ongoing or Completed), from AniList, written when the book is looked up and has none: what the person set is kept (1.9.40).
  async function fillPublication(book) {
    if (book.publication || (settings().disabled || []).includes('anilist')) return;
    const subject = subjectOf(book); if (subject.kind !== 'comic' && subject.kind !== 'lightnovel') return;
    try { const value = await publicationFor(subject); if (value && !book.publication) book.publication = value; } catch {}
  }
  async function conclude(book, result, label, first, wait = false) {
    note(result); await fillPublication(book);
    if (!result || !result.matched) {
      // When no catalogue answered at all (every request failed), the book is tried again at the next search rather than marked unknown.
      const unanswered = result && (result.providers?.length ? result.failures?.length >= result.providers.length : result.skipped?.length > 0);
      // The first look found the book: it stays, and the later look is made at the next search (the book is still marked partial).
      if (first && book.metadata?.partial === true) { state.failed++; log('NO ANSWER  "' + label + '" — the later look found nothing' + (unanswered ? ' (no source answered)' : '') + ': the first look stays'); return; }
      book.metadata = { status: unanswered ? 'failed' : 'none', checkedAt: now(), considered: result?.considered || [], providers: result?.providers || [] };
      try { persist(book); } catch {}
      if (unanswered) { state.failed++; log('NO ANSWER  "' + label + '" — ' + (result.providers.length ? 'none of ' + result.providers.length + ' source(s) answered (' + result.failures[0] + ')' : 'every source is being left out for now (see the notes above)')); return; }
      state.unmatched++; log('NOT FOUND  "' + label + '"' + (result?.considered?.length ? ' — closest: ' + result.considered.slice(0, 2).map(item => item.sourceName + ' "' + item.title + '" (' + Math.round(item.score * 100) + '%)').join(', ') : '') + (result?.failures?.length ? ' — ' + result.failures.length + ' source(s) did not answer' : ''));
      return;
    }
    await apply(book, result, { wait });
    state.matched++;
    log('MATCHED  "' + label + '" → ' + result.best.sourceName + ' "' + result.title + '" (' + Math.round(result.best.score * 100) + '%)' + (result.rating ? ' ★ ' + result.rating.stars + ' ' + result.rating.sourceName : ''));
  }

  // Writes a match to the book. What the person has typed is never replaced; blanks are filled in (and what the first look filled in is replaced by the later look's). The cover is settled after.
  async function apply(book, result, { partial = false, wait = false } = {}) {
    const before = book.metadata?.status === 'matched' && book.metadata.partial === true ? book.metadata : null;   // (the first look of this book, which this one completes)
    // A blank is filled in; so is a value that the first look filled in (and the person has not changed since).
    const mine = field => !book[field] || (before !== null && Array.isArray(before.filled) && before.filled.includes(field) && book[field] === before[field]), filled = [];
    const metadata = {
      status: 'matched', checkedAt: now(), source: result.best.source, sourceName: result.best.sourceName, url: result.best.url, confidence: result.best.score,
      title: result.title, authors: result.authors, publisher: result.publisher, releaseDate: result.releaseDate, pageCount: result.pageCount, isbn: result.isbn,
      description: result.description, genres: result.genres, rating: result.rating, ratings: result.ratings, sources: result.sources,
      covers: (result.covers || []).slice(0, 8), kind: result.subject?.kind || 'book', coverUrl: '', coverSource: '', coverDecision: null,
    };
    if (partial) { metadata.partial = true; metadata.was = { author: book.author || '' }; }
    if (!book.authorEdited && result.authors.length) { book.author = result.authors.join(', '); }
    const fill = field => { if (result[field] && mine(field)) { if (!book[field]) filled.push(field); book[field] = result[field]; } };
    fill('publisher'); fill('releaseDate'); fill('description');
    if (!book.genresEdited && result.genres.length) book.genres = result.genres.slice(0, 8);
    if (!book.isbnEdited) fill('isbn');
    if (partial && filled.length) metadata.filled = filled;
    // The cover chosen after the first look stands when the page count it was judged by is the same, and (for a catalogue's cover) when the later look's list begins with the same picture: the shops' covers rank before Open Library's.
    const kept = before?.coverDecision && before.coverDecision.choice !== 'pending' && before.pageCount === metadata.pageCount && (before.coverDecision.choice !== 'online' || (metadata.covers[0] && metadata.covers[0].url === before.coverUrl));
    if (kept) { metadata.coverUrl = before.coverUrl; metadata.coverSource = before.coverSource; metadata.coverDecision = before.coverDecision; }
    book.metadata = metadata;
    book.metadataChecked = true;
    try { persist(book); } catch {}
    if (kept) return;
    // (A search that was stopped starts no cover work for the books that finish after the stop: the cover is left undecided and the next search takes it up, see resumeCovers.)
    if (wait) await settleAgain(book); else if (!stopRequested) queueCover(book);
  }

  // Whether the picture Leaf makes from the first page is cover art, from what the library window saw on that page.
  // Returns { art, reason }, or null when the page has not been looked at yet.
  function firstPageIsCover(book) {
    const facts = book.firstPage;
    if (!facts || typeof facts !== 'object') return null;
    if (facts.failed) return { art: Boolean(book.coverGenerated), reason: 'the first page could not be examined' + (facts.reason ? ' (' + facts.reason + ')' : '') };
    // A cover the book itself declares (an EPUB's cover image) is cover art, whatever is printed on it.
    if (facts.declared) return { art: true, reason: 'the book names it as its cover' };
    const words = Number(facts.words) || 0;
    if (words > WORD_LIMIT) return { art: false, reason: words + ' words on the first page' };
    const local = Number(book.pageCount), online = Number(book.metadata?.pageCount);
    if (COUNTED_PAGES.has(String(book.format || '').toUpperCase()) && local > 0 && online > 0 && local === online + 1) return { art: true, reason: 'the file has one page more than the catalogue counts (' + local + ' against ' + online + ')' };
    if (facts.hasTitle) return { art: true, reason: 'the title is on the first page' };
    return { art: false, reason: facts.textSource === 'none' || !facts.textSource ? 'no text could be read on the first page' : 'the title is not on the first page' };
  }

  // Settles which cover the book shows: its own first page, or the catalogues' cover art. Called after a match and again
  // when the library window has examined the first page (the two happen in either order).
  async function settleCover(book) {
    const meta = book.metadata;
    if (!meta || meta.status !== 'matched' || book.customCover || coverWork.has(book.id)) return null;
    const label = book.title || book.filename || book.id;
    const previous = meta.coverDecision;
    let verdict;
    if (settings().covers === false) verdict = { art: true, reason: 'cover art from the catalogues is turned off in Settings' };
    else if (!EXAMINABLE.has(String(book.format || '').toUpperCase())) verdict = { art: false, reason: 'Leaf makes no cover from ' + (book.format || 'this kind of') + ' files' };
    else verdict = firstPageIsCover(book);
    if (!verdict) {
      // Not looked at yet: the decision waits for the library window (it examines first pages while matching runs).
      if (!previous || previous.choice !== 'pending') { meta.coverDecision = { choice: 'pending', reason: 'waiting for the first page to be examined', at: now() }; try { persist(book); } catch {} }
      return meta.coverDecision;
    }
    coverWork.add(book.id);
    try {
      if (verdict.art) {
        meta.coverDecision = { choice: 'local', reason: verdict.reason, at: now() };
        meta.coverUrl = ''; meta.coverSource = '';
        // A catalogue's cover that was put over the first page earlier is taken away, so the cover scan makes the first page's picture again.
        if (book.metadataCover) { try { await fsp.unlink(coverPathFor(book.id)); } catch {} book.metadataCover = false; book.coverGenerated = false; book.coverStamp = now(); }
        log('COVER    "' + label + '" — first page kept: ' + verdict.reason);
      } else {
        const found = await downloadCover(book, meta);
        if (found) {
          meta.coverUrl = found.url; meta.coverSource = found.source; meta.coverDecision = { choice: 'online', reason: verdict.reason, source: found.source, at: now() };
          book.coverGenerated = true; book.metadataCover = true; book.coverStamp = now();
          log('COVER    "' + label + '" — cover art from ' + found.source + ': ' + verdict.reason);
        } else {
          meta.coverDecision = { choice: 'local', reason: verdict.reason + '; no cover was found online', at: now() };
          if (book.metadataCover) { book.metadataCover = false; }
          log('COVER    "' + label + '" — first page kept, no cover found online: ' + verdict.reason);
        }
      }
      try { persist(book); } catch {}
      return meta.coverDecision;
    } finally { coverWork.delete(book.id); state.revision++; settleStop(); }
  }
  // (The record may have been replaced while the cover was chosen: the later look wrote a new one. The new one is decided too.)
  const settleAgain = async book => { const decision = await settleCover(book); if (book.metadata && book.metadata.status === 'matched' && !book.metadata.coverDecision && !coverWork.has(book.id)) return settleCover(book); return decision; };

  // The first cover that is an image, from the kept candidates then (when there are fewer than two, or none works) the extra cover sources.
  async function downloadCover(book, meta) {
    const target = coverPathFor(book.id);
    const tried = new Set(), known = [...(meta.covers || [])];
    const first = async list => {
      for (const cover of list) {
        if (!cover?.url || tried.has(cover.url)) continue; tried.add(cover.url);
        try {
          const image = await fetchImage(cover.url, { timeout: 12000 });
          if (!image || image.bytes.length < 4000) continue;
          await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.writeFile(target, image.bytes);
          return { url: cover.url, source: cover.source };
        } catch {}
        if (tried.size >= 6) break;
      }
      return null;
    };
    const found = await first(known);
    if (found || known.length >= 2 || tried.size >= 6) return found;
    // Few covers were known, and none worked: the extra sources are asked (Apple's artwork, AudiobookCovers, DuckDuckGo).
    let extras = []; try { extras = await extraCovers({ title: meta.title || book.title, author: (meta.authors || [])[0] || book.author, kind: meta.kind || 'book' }); } catch {}
    return first(extras);
  }

  return { run, stop, status, needsMatch, matchOne, breaker, apply, settleCover, resumeCovers, coversLeft, firstPageIsCover, online, MARK, WORD_LIMIT };
}

module.exports = { createMetadataMatcher, MARK, WORD_LIMIT };
