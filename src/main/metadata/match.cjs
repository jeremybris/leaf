// Matching a book to the catalogues' candidates, the way Plex matches a film: every provider is asked at once,
// each candidate is scored against what is known of the book (title, author, ISBN, year, page count, publisher),
// the candidates that agree closely enough are kept, the best of them is the match, and the rest fill in what it
// lacks (a longer summary, genres, ratings from the shops, a cover).
const { providersFor } = require('./providers.cjs');
const { titleSimilarity, authorsSimilarity, similarity, cleanTitle, isbn13, isIsbn, yearOf, tidyGenres, normalize } = require('./text.cjs');

const ACCEPT_SCORE = 0.72, TITLE_FLOOR = 0.75, TITLE_ALONE = 0.86;
// Which source's word is taken first when the kept candidates disagree.
const PRIORITY = ['google', 'hardcover', 'openlibrary', 'goodreads', 'apple', 'kobo', 'audible', 'ranobedb', 'comicvine', 'librofm', 'amazon'];
const COVER_PRIORITY = ['apple', 'hardcover', 'google', 'amazon', 'kobo', 'openlibrary', 'goodreads', 'audible', 'comicvine', 'ranobedb', 'librofm'];
const RATING_PRIORITY = ['amazon', 'goodreads', 'apple', 'google', 'audible', 'hardcover', 'kobo', 'openlibrary'];
const rank = (order, source) => { const index = order.indexOf(source); return index < 0 ? order.length : index; };

// What is known of a book, in the shape the scoring reads: title, authors[], isbn (13), year, pageCount, publisher, kind.
function subjectOf(book) {
  const title = String(book.title || book.filename || '').replace(/\.[a-z0-9]{1,5}$/i, '');
  const authors = [...new Set([book.author, ...(Array.isArray(book.authors) ? book.authors : [])].map(name => String(name || '').trim()).filter(Boolean))];
  const kind = /^(?:CBZ|CBR|CB7|CBT|ZIP|RAR|RAR5|7Z)$/i.test(book.format || '') ? 'comic' : /light novel|ranobe|\bvol(?:ume)?\.?\s*\d+\b.*(?:isekai|academy|reincarnat|slime|hero)|\b(?:isekai|reincarnated|re:zero|overlord|konosuba|sword art online|danmachi)\b/i.test(title) ? 'lightnovel' : 'book';
  return { title, authors, author: authors[0] || '', isbn: isIsbn(book.isbn) ? isbn13(book.isbn) : '', year: yearOf(book.releaseDate) || yearOf(title.match(/\((\d{4})\)/)?.[1] || ''), pageCount: Number(book.pageCount) > 0 ? Number(book.pageCount) : null, publisher: String(book.publisher || '').trim(), kind, language: String(book.language || '') };
}

// How well a candidate fits the book: 0..1, with the signals that were available.
function score(subject, item) {
  const signals = [];
  const withSubtitle = item.subtitle ? item.title + ': ' + item.subtitle : item.title;
  const title = Math.max(titleSimilarity(subject.title, item.title), titleSimilarity(subject.title, withSubtitle));
  signals.push(['title', title, 0.45]);
  const author = subject.authors.length && item.authors?.length ? authorsSimilarity(subject.authors, item.authors) : null;
  if (author !== null) signals.push(['author', author, 0.3]);
  let isbn = null;
  if (subject.isbn && item.isbn) { isbn = subject.isbn === item.isbn ? 1 : 0; signals.push(['isbn', isbn, 0.35]); }
  const itemYear = yearOf(item.releaseDate);
  if (subject.year && itemYear) { const gap = Math.abs(subject.year - itemYear); signals.push(['year', gap === 0 ? 1 : gap <= 1 ? 0.8 : gap <= 3 ? 0.5 : 0.2, 0.08]); }
  if (subject.pageCount && item.pageCount) { const ratio = Math.abs(subject.pageCount - item.pageCount) / Math.max(subject.pageCount, item.pageCount); signals.push(['pages', ratio <= 0.1 ? 1 : ratio <= 0.25 ? 0.6 : 0.2, 0.08]); }
  if (subject.publisher && item.publisher) signals.push(['publisher', similarity(subject.publisher, item.publisher) >= 0.6 ? 1 : 0.3, 0.04]);
  const weight = signals.reduce((sum, [, , w]) => sum + w, 0), value = signals.reduce((sum, [, v, w]) => sum + v * w, 0) / (weight || 1);
  const accepted = isbn === 1 ? title >= 0.5 : (title >= TITLE_FLOOR && (author === null ? title >= TITLE_ALONE : author >= 0.6) && value >= ACCEPT_SCORE && isbn !== 0);
  return { value: Math.round(value * 1000) / 1000, title, author, isbn, accepted, signals: Object.fromEntries(signals.map(([name, v]) => [name, Math.round(v * 100) / 100])) };
}

// The sources a book would be looked up in (what matchBook asks), or none when the book has no title to ask with.
function providersOf(book, options = {}) {
  const subject = subjectOf(book);
  if (!subject.title) return [];
  return options.providers || providersFor({ ...subject, keys: options.keys || {}, amazonDomain: options.amazonDomain || 'com', disabled: options.disabled || [] });
}

// The answers of the fast sources, kept while a search runs: the later look at a book asks what its first look asked, and is given the same answers (and the same detail, once asked for), so no source is asked
// twice for one book. The most recent `limit` answers are kept, for `ttl` milliseconds.
function createAnswerCache({ limit = 400, ttl = 30 * 60 * 1000, now = Date.now } = {}) {
  const answers = new Map();
  return {
    get(key) { const entry = answers.get(key); if (!entry) return null; if (now() - entry.at > ttl) { answers.delete(key); return null; } return entry.promise; },
    set(key, promise) { answers.delete(key); answers.set(key, { at: now(), promise }); while (answers.size > limit) answers.delete(answers.keys().next().value); promise.catch(() => { if (answers.get(key)?.promise === promise) answers.delete(key); }); },
    clear() { answers.clear(); },
    get size() { return answers.size; },
  };
}
// What a source is asked is the book's title, author, ISBN, kind and language (and whether a key is in): the same book is the same question.
const questionOf = (provider, ctx) => provider.id + '|' + JSON.stringify([ctx.title, ctx.author, ctx.isbn, ctx.kind, ctx.language, Boolean(provider.needsKey && ctx.keys?.[provider.needsKey])]);
function asked(provider, ctx, options) {
  if (!options.cache || !provider.cacheable) return provider.search(ctx);
  const key = questionOf(provider, ctx), kept = options.cache.get(key); if (kept) return kept;
  const promise = Promise.resolve(provider.search(ctx)).then(items => { for (const item of items || []) if (item && typeof item.detail === 'function') { const detail = item.detail; let once = null; item.detail = () => once || (once = Promise.resolve(detail())); } return items; });
  options.cache.set(key, promise); return promise;
}

// Asks every provider that applies, with a time limit each; the candidates of those that answered, scored.
async function gatherCandidates(subject, options) {
  const ctx = { ...subject, keys: options.keys || {}, amazonDomain: options.amazonDomain || 'com', disabled: options.disabled || [], signal: options.signal };
  const wanted = options.providers || providersFor(ctx), breaker = options.breaker;
  // A source that did not answer the last few times is left out for a while (see breaker.cjs); every source that is asked reports back, so one that is let through to try again is not held up.
  // (A source whose answer is in the cache needs no request: it is used whatever the breaker says, and what it answered is no news of the source.)
  const answered = new Set(wanted.filter(provider => options.cache && provider.cacheable && options.cache.get(questionOf(provider, ctx))).map(provider => provider.id));
  const providers = breaker ? wanted.filter(provider => answered.has(provider.id) || breaker.allow(provider.id)) : wanted, skipped = wanted.filter(provider => !providers.includes(provider)).map(provider => provider.id);
  const settled = await Promise.allSettled(providers.map(provider => withTimeout(asked(provider, ctx, options), options.providerTimeout || 20000).then(items => ({ provider, items: (items || []).filter(item => item && item.title) }))));
  const candidates = [], failures = [];
  settled.forEach((result, index) => {
    const id = providers[index].id;
    if (result.status === 'rejected') {
      const reason = result.reason; failures.push(String(reason?.message || reason));
      if (breaker && !answered.has(id)) { if (reason?.kind === 'busy' || (reason?.retryAfter !== undefined && reason?.retryAfter !== null) || ctx.signal?.aborted) breaker.neutral(id); else breaker.failure(id, String(reason?.message || reason)); }
      return;
    }
    if (breaker && !answered.has(id)) breaker.success(id);
    for (const item of result.value.items) candidates.push({ ...item, score: score(subject, item) });
  });
  candidates.sort((a, b) => b.score.value - a.score.value || rank(PRIORITY, a.source) - rank(PRIORITY, b.source));
  return { candidates, failures, providers: providers.map(provider => provider.id), skipped, ctx };
}
function withTimeout(promise, ms) { return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('timed out')), ms); promise.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); }); }); }

// Candidates that name the same book agree: the same ISBN, or near-identical title and author. Agreement lifts
// a candidate a little (several catalogues saying one thing), which settles ties between providers.
function agreement(candidates) {
  for (const item of candidates) {
    let friends = 0;
    for (const other of candidates) {
      if (other === item || other.source === item.source) continue;
      if ((item.isbn && item.isbn === other.isbn) || (titleSimilarity(item.title, other.title) >= 0.9 && (!item.authors.length || !other.authors.length || authorsSimilarity(item.authors, other.authors) >= 0.7))) friends++;
    }
    item.score.agreement = friends;
    item.score.ranked = item.score.value + Math.min(friends, 3) * 0.02;
  }
  candidates.sort((a, b) => b.score.ranked - a.score.ranked || rank(PRIORITY, a.source) - rank(PRIORITY, b.source));
}

// The match for a book: the best accepted candidate with the rest folded in, or null when nothing fits.
async function matchBook(book, options = {}) {
  const subject = subjectOf(book);
  if (!subject.title) return null;
  let { candidates, failures, providers, skipped } = await gatherCandidates(subject, options);
  agreement(candidates);
  let kept = candidates.filter(item => item.score.accepted);
  // An author read from the file name may be wrong ("Title - Something" that is not a person). When it kept every
  // record out, the book is looked up by its title alone, which then has to match almost exactly.
  if (!kept.length && subject.authors.length && !book.authorEdited && options.retryWithoutAuthor !== false) {
    const alone = { ...subject, authors: [], author: '' };
    const again = await gatherCandidates(alone, options);
    failures = failures.concat(again.failures); skipped = [...new Set([...skipped, ...again.skipped])];
    for (const item of again.candidates) if (!candidates.some(known => known.source === item.source && known.id === item.id)) candidates.push(item);
    for (const item of candidates) item.score = score(alone, item);
    agreement(candidates);
    kept = candidates.filter(item => item.score.accepted);
    if (kept.length) subject.authorDropped = true;
  }
  const best = kept[0];
  if (!best) return { matched: false, subject, providers, skipped, failures, considered: candidates.slice(0, 5).map(summary) };
  // The chosen record is completed (its description, genres, pages), and so are the shop records whose ratings are wanted.
  const toComplete = [best, ...kept.filter(item => item !== best && item.detail && ['amazon', 'goodreads', 'kobo'].includes(item.source) && !item.rating).slice(0, 2)];
  await Promise.allSettled(toComplete.map(async item => { if (!item.detail || item.detailed) return; item.detailed = true; try { Object.assign(item, dropEmpty(await withTimeout(item.detail(), 15000))); } catch {} }));
  return { matched: true, subject, providers, skipped, failures, best: summary(best), ...merge(subject, best, kept), considered: candidates.slice(0, 5).map(summary) };
}
const dropEmpty = object => Object.fromEntries(Object.entries(object || {}).filter(([, value]) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length)));
const summary = item => ({ source: item.source, sourceName: item.sourceName, id: item.id, url: item.url, title: item.title, authors: item.authors, releaseDate: item.releaseDate, score: item.score.value, accepted: item.score.accepted, signals: item.score.signals });

// One record from the kept candidates: the best's values first, blanks filled from the others in order of trust.
function merge(subject, best, kept) {
  const ordered = [best, ...kept.filter(item => item !== best).sort((a, b) => rank(PRIORITY, a.source) - rank(PRIORITY, b.source))];
  const first = pick => { for (const item of ordered) { const value = pick(item); if (value) return value; } return ''; };
  const authors = first(item => item.authors?.length ? item.authors : null) || [];
  // The longest description among those that are not the shop's blurb-length summary; the best's when it has a proper one.
  const descriptions = ordered.map(item => item.description).filter(Boolean);
  const description = (best.description && best.description.length >= 160) ? best.description : descriptions.sort((a, b) => b.length - a.length)[0] || best.description || '';
  // Genres: catalogues with curated genres before subject lists; at most eight.
  const genres = tidyGenres([...ordered].sort((a, b) => rank(['google', 'hardcover', 'goodreads', 'apple', 'audible', 'kobo', 'comicvine', 'ranobedb', 'openlibrary'], a.source) - rank(['google', 'hardcover', 'goodreads', 'apple', 'audible', 'kobo', 'comicvine', 'ranobedb', 'openlibrary'], b.source)).flatMap(item => item.genres || []), 8);
  const ratings = ordered.filter(item => item.rating?.stars).map(item => ({ source: item.source, sourceName: item.sourceName, stars: item.rating.stars, count: item.rating.count, url: item.rating.url || item.url })).sort((a, b) => rank(RATING_PRIORITY, a.source) - rank(RATING_PRIORITY, b.source));
  const fullDate = first(item => /^\d{4}-\d{2}-\d{2}/.test(item.releaseDate || '') ? item.releaseDate.slice(0, 10) : null), anyDate = first(item => item.releaseDate);
  const covers = ordered.filter(item => item.coverUrl).sort((a, b) => rank(COVER_PRIORITY, a.source) - rank(COVER_PRIORITY, b.source)).map(item => ({ url: item.coverUrl, source: item.sourceName }));
  return {
    title: best.title + (best.subtitle && !normalize(best.title).includes(normalize(best.subtitle)) ? ': ' + best.subtitle : ''), authors, publisher: first(item => item.publisher), releaseDate: fullDate || anyDate || '', pageCount: first(item => item.pageCount) || null,
    isbn: subject.isbn || first(item => item.isbn), description, genres, rating: ratings[0] || null, ratings, covers, language: first(item => item.language),
    sources: ordered.map(item => ({ source: item.source, sourceName: item.sourceName, url: item.url })),
  };
}

module.exports = { matchBook, providersOf, createAnswerCache, score, subjectOf, gatherCandidates, merge, agreement, ACCEPT_SCORE, PRIORITY, COVER_PRIORITY, RATING_PRIORITY };
