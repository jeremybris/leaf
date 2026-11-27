// The catalogues a book is looked up in. Each provider turns a search into candidates of one shape:
//   { source, sourceName, id, url, title, subtitle, authors, publisher, releaseDate, pageCount, isbn, description,
//     genres, coverUrl, rating: { stars, count, url } | null, language, kind, detail?() }
// `detail()` fetches what the search did not give (a description, genres) for the candidate that was chosen.
// A provider that cannot answer (no key, a blocked page, a timeout) gives no candidates; it never fails the match.
const { fetchText, fetchJson, fetchJsonOnce, jsonLd, embeddedJson, metaContent, firstMatch, allMatches, HttpError, BlockedError } = require('./http.cjs');
const { normalize, cleanTitle, isbn13, isIsbn, htmlToText, tidyDescription, tidyGenres, yearOf, similarity, titleSimilarity } = require('./text.cjs');

const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const list = value => (Array.isArray(value) ? value : value ? [value] : []).map(item => typeof item === 'string' ? item : item?.name || '').map(text).filter(Boolean);
const number = value => { const parsed = Number(String(value ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(parsed) && parsed > 0 ? parsed : null; };
const https = url => String(url || '').replace(/^http:\/\//i, 'https://').replace(/^\/\//, 'https://');
const stars = (value, outOf = 5, count = null, url = '') => { const rating = number(value); if (!rating) return null; return { stars: Math.round((rating * 5 / outOf) * 100) / 100, count: number(count) ? Math.round(number(count)) : null, url: url || '' }; };
const candidate = fields => ({ source: '', sourceName: '', id: '', url: '', title: '', subtitle: '', authors: [], publisher: '', releaseDate: '', pageCount: null, isbn: '', description: '', genres: [], coverUrl: '', rating: null, language: '', kind: 'book', ...fields, isbn: isbn13(fields.isbn) || '', coverUrl: https(fields.coverUrl) });
const query = ctx => [cleanTitle(ctx.title), ctx.author].filter(Boolean).join(' ');
const encode = encodeURIComponent;

// ---- Google Books ---------------------------------------------------------------------------------------------
// Google answers a look-up only when it comes with a key (Settings > Metadata, from Google Cloud): without one it says "quota exceeded" at once,
// because the allowance that is shared by look-ups without a key is zero. With a key the look-ups count against the key's own allowance.
// A refusal comes with a JSON body that says why. googleProblem reads it, googleExplanation puts it into words, and a refusal that only
// says that Google cannot tell where this computer is (403, unknownLocation: a VPN, a proxy, an address Google has no place for) is
// tried again with the country named, which is what Google asks for.
const googleKey = ctx => ctx.keys?.google ? ctx.keys.google : '';
const googleCountry = { code: '' };
function localeCountry() {
  try { const region = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).maximize().region; if (/^[A-Z]{2}$/.test(region || '')) return region; } catch {}
  return 'US';
}
const googleAddress = (parameters, key, country) => 'https://www.googleapis.com/books/v1/volumes?' + parameters + (country ? '&country=' + country : '') + (key ? '&key=' + encode(key) : '');
function googleProblem(error) {
  if (!(error instanceof HttpError)) return null;
  let body; try { body = JSON.parse(String(error.body || '')); } catch { return null; }
  const e = body && typeof body === 'object' ? body.error : null;
  if (!e || typeof e !== 'object') return null;
  const info = (Array.isArray(e.details) ? e.details : []).find(item => item && typeof item === 'object' && item.reason && item.domain) || {};
  const first = (Array.isArray(e.errors) ? e.errors : [])[0] || {}, metadata = info.metadata && typeof info.metadata === 'object' ? info.metadata : {};
  const reasons = [info.reason, first.reason, e.status].map(item => String(item || '').toLowerCase()).filter(Boolean), message = text(e.message).replace(/AIza[\w-]{20,}/g, '[key]').slice(0, 300);
  const has = (...names) => names.some(name => reasons.includes(name));
  const daily = has('dailylimitexceeded') || /per ?day/i.test(String(metadata.quota_limit || '') + ' ' + message);
  const project = [metadata.containerInfo, String(metadata.consumer || '').replace(/^projects\//, ''), /\bproject[ _:](\d{5,20})\b/i.exec(message)?.[1]].map(item => String(item || '')).find(item => /^\d{5,20}$/.test(item)) || '';
  let kind = 'other';
  if (has('unknownlocation') || /determine (?:the )?user location/i.test(message)) kind = 'location';
  else if (has('service_disabled', 'accessnotconfigured') || /has not been used in project .*or it is disabled/i.test(message)) kind = 'disabled';
  else if (has('api_key_service_blocked', 'api_target_blocked')) kind = 'api';
  else if (has('api_key_http_referrer_blocked')) kind = 'referrer';
  else if (has('iprefererblocked')) kind = 'restricted';
  else if (has('api_key_android_app_blocked', 'api_key_ios_app_blocked')) kind = 'app';
  else if (has('api_key_ip_address_blocked')) kind = 'ip';
  else if (has('credentials_missing') || /api keys are not supported by this api/i.test(message)) kind = 'unsupported';
  else if (has('api_key_invalid', 'keyinvalid') || (Number(error.status) === 400 && /api key not valid|api key expired|key not found/i.test(message))) kind = 'invalid';
  else if (Number(error.status) === 429 || has('rate_limit_exceeded', 'ratelimitexceeded', 'dailylimitexceeded', 'userratelimitexceeded', 'quotaexceeded', 'resource_exhausted')) kind = 'quota';
  return { kind, status: Number(error.status) || 0, message, project, quotaZero: String(metadata.quota_limit_value ?? '') === '0', daily };
}
const googleLabels = { location: 'Google cannot tell where this computer is', disabled: 'the Books API is switched off for the key\'s project', api: 'the key is limited to other Google services', referrer: 'the key is limited to certain websites', restricted: 'the key is limited to certain websites or internet addresses', app: 'the key is limited to certain apps', ip: 'the key is limited to other internet addresses', unsupported: 'Google does not take this kind of key for the Books API', invalid: 'the key is not valid', quota: 'the key\'s allowance of look-ups is used up' };
// What a refusal means, in words for the person who made the key: { text, link?: { url, label } }.
function googleExplanation(problem) {
  const where = problem.project ? 'the Google Cloud project ' + problem.project : 'the Google Cloud project that this key belongs to';
  const credentials = 'https://console.cloud.google.com/apis/credentials' + (problem.project ? '?project=' + problem.project : '');
  switch (problem.kind) {
    case 'location': return { text: 'Google could not tell which country this computer is in, and refused the look-up even with a country named. The Books API does not answer addresses it cannot place (a VPN, a proxy or a new internet address can be the reason): try again without the VPN or proxy.' };
    case 'disabled': return { text: 'The Books API is switched off in ' + where + '. Switch it on, wait a minute or two for Google to notice, then press Test again.', link: { url: 'https://console.cloud.google.com/apis/library/books.googleapis.com' + (problem.project ? '?project=' + problem.project : ''), label: 'Switch On the Books API' } };
    case 'api': return { text: 'This key is limited to other Google services than the Books API. Open the key in Google Cloud under Credentials and add the Books API to the list under "API restrictions" (it can take a few minutes before Google applies the change).', link: { url: credentials, label: 'Open Credentials' } };
    case 'referrer': return { text: 'This key is limited to certain websites. Leaf is a program on this computer and has no website address to show Google. Open the key in Google Cloud under Credentials and set "Application restrictions" to None.', link: { url: credentials, label: 'Open Credentials' } };
    case 'restricted': return { text: 'This key is limited to certain websites or internet addresses, and Leaf, a program on this computer, is not one of them. Open the key in Google Cloud under Credentials and set "Application restrictions" to None.', link: { url: credentials, label: 'Open Credentials' } };
    case 'app': return { text: 'This key is limited to certain apps. Leaf is not one of them. Open the key in Google Cloud under Credentials and set "Application restrictions" to None.', link: { url: credentials, label: 'Open Credentials' } };
    case 'ip': return { text: 'This key is limited to certain internet addresses, and this computer\'s is not one of them. Open the key in Google Cloud under Credentials and set "Application restrictions" to None, or add this computer\'s address.', link: { url: credentials, label: 'Open Credentials' } };
    case 'unsupported': return { text: 'Google does not accept this kind of key for the Books API (keys made in Google AI Studio, which begin with "AQ.", only work with Gemini). Create a standard API key in Google Cloud under Credentials, with the Books API enabled.', link: { url: credentials, label: 'Open Credentials' } };
    case 'invalid': return { text: 'Google does not recognize this key. Copy it again from Google Cloud under Credentials: the whole key, with nothing before or after it.', link: { url: credentials, label: 'Open Credentials' } };
    case 'quota': return { text: problem.quotaZero ? 'Google accepted the key, but the project it belongs to has a daily allowance of 0 look-ups for the Books API. Open the Books API in Google Cloud under Quotas to see why.' : problem.daily ? 'Google accepted the key, but says its allowance of look-ups is used up ("quota exceeded"). The allowance starts again once a day (at midnight Pacific time): try again later.' : 'Google accepted the key, but says too many look-ups were made in a short time ("quota exceeded"). Wait a minute, then press Test again.' };
    default: return { text: 'Google said' + (problem.message ? ': ' + problem.message : ' nothing more about it') + (/[.!?]$/.test(problem.message) ? '' : '.') };
  }
}
// One look-up; a Google Books refusal that only needs the country named is repeated with it, and the country is kept for the look-ups after.
async function googleJson(parameters, key, options = {}) {
  const sent = googleCountry.code;
  try { return await fetchJson(googleAddress(parameters, key, sent), options); }
  catch (error) {
    if (googleProblem(error)?.kind !== 'location' || sent) throw error;
    for (const code of new Set([googleCountry.code, localeCountry(), 'US'].filter(Boolean))) {
      try { const data = await fetchJson(googleAddress(parameters, key, code), options); googleCountry.code = code; return data; }
      catch (again) { if (googleProblem(again)?.kind !== 'location') throw again; }
    }
    throw error;
  }
}
// A refusal that is read: the look-up fails with a message that says why, which lands in the search log.
function googleFailure(error) {
  const problem = googleProblem(error); if (!problem) return error;
  const reason = googleLabels[problem.kind] || problem.message || 'no reason given';
  const failure = new Error('Google Books refused the look-up (HTTP ' + problem.status + '): ' + reason + (/[.!?]$/.test(reason) ? '' : '.'));
  failure.status = problem.status; failure.url = error.url; return failure;
}
const googleBooks = {
  id: 'google', name: 'Google Books', kinds: ['book', 'lightnovel'], needsKey: 'google', cacheable: true,
  async search(ctx) {
    const terms = ctx.isbn ? 'isbn:' + ctx.isbn : 'intitle:"' + cleanTitle(ctx.title).replace(/"/g, '') + '"' + (ctx.author ? '+inauthor:"' + ctx.author.replace(/"/g, '') + '"' : '');
    let data;
    try {
      data = await googleJson('q=' + encode(terms) + '&maxResults=8&printType=books', googleKey(ctx), { signal: ctx.signal });
      if (!data?.items?.length) data = await googleJson('q=' + encode(ctx.isbn || query(ctx)) + '&maxResults=8&printType=books', googleKey(ctx), { signal: ctx.signal });
    } catch (error) { throw googleFailure(error); }
    return (data?.items || []).map(item => { const info = item.volumeInfo || {}, links = info.imageLinks || {}, isbnId = (info.industryIdentifiers || []).find(id => id.type === 'ISBN_13') || (info.industryIdentifiers || []).find(id => id.type === 'ISBN_10');
      return candidate({ source: 'google', sourceName: 'Google Books', id: item.id, url: info.infoLink || info.canonicalVolumeLink || '', title: info.title, subtitle: info.subtitle, authors: list(info.authors), publisher: text(info.publisher), releaseDate: text(info.publishedDate), pageCount: number(info.pageCount), isbn: isbnId?.identifier, description: tidyDescription(info.description), genres: tidyGenres(info.categories), coverUrl: (links.extraLarge || links.large || links.medium || links.thumbnail || links.smallThumbnail || '').replace(/&edge=curl/, ''), rating: stars(info.averageRating, 5, info.ratingsCount, info.infoLink), language: text(info.language) }); });
  },
};

// ---- Open Library ---------------------------------------------------------------------------------------------
const openLibrary = {
  id: 'openlibrary', name: 'Open Library', kinds: ['book', 'lightnovel'], cacheable: true,
  async search(ctx) {
    const fields = 'key,title,subtitle,author_name,first_publish_year,publisher,isbn,number_of_pages_median,subject,cover_i,ratings_average,ratings_count,language';
    const params = ctx.isbn ? 'isbn=' + encode(ctx.isbn) : 'title=' + encode(cleanTitle(ctx.title)) + (ctx.author ? '&author=' + encode(ctx.author) : '');
    const data = await fetchJson('https://openlibrary.org/search.json?' + params + '&limit=8&fields=' + fields, { signal: ctx.signal });
    return (data?.docs || []).map(doc => { const key = text(doc.key); return candidate({ source: 'openlibrary', sourceName: 'Open Library', id: key, url: key ? 'https://openlibrary.org' + key : '', title: doc.title, subtitle: doc.subtitle, authors: list(doc.author_name), publisher: list(doc.publisher)[0] || '', releaseDate: doc.first_publish_year ? String(doc.first_publish_year) : '', pageCount: number(doc.number_of_pages_median), isbn: (doc.isbn || []).find(code => String(code).length === 13) || (doc.isbn || [])[0] || '', genres: tidyGenres((doc.subject || []).slice(0, 12), 5), coverUrl: doc.cover_i ? 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-L.jpg' : '', rating: stars(doc.ratings_average, 5, doc.ratings_count, key ? 'https://openlibrary.org' + key : ''), language: list(doc.language)[0] || '',
      detail: key ? async () => { const work = await fetchJson('https://openlibrary.org' + key + '.json', { signal: ctx.signal }); const description = typeof work?.description === 'string' ? work.description : work?.description?.value || ''; return { description: tidyDescription(description), genres: tidyGenres((work?.subjects || []).slice(0, 12), 5) }; } : undefined }); });
  },
};

// ---- Apple Books (iTunes search) -------------------------------------------------------------------------------
const bigArtwork = url => String(url || '').replace(/\/\d+x\d+(bb|-\d+)?\.(jpg|png|webp)$/i, '/1200x1200bb.$2');
const appleBooks = {
  id: 'apple', name: 'Apple Books', kinds: ['book', 'lightnovel', 'audiobook'], later: true,
  async search(ctx) {
    const out = []; let answered = 0, failed = null;
    // Apple's search allows about twenty to thirty requests a minute: the audiobooks are asked for when none of the ebooks is this book (its search is fuzzy: a hit may be another book).
    for (const [media, entity] of [['ebook', 'ebook'], ['audiobook', 'audiobook']]) {
      if (out.some(item => similarity(cleanTitle(item.title), cleanTitle(ctx.title)) >= 0.75)) break;
      const data = await fetchJsonOnce('https://itunes.apple.com/search?term=' + encode(query(ctx)) + '&media=' + media + '&entity=' + entity + '&limit=6', { signal: ctx.signal }).then(answer => { answered++; return answer; }, error => { failed = failed || error; return null; });
      for (const item of data?.results || []) out.push(candidate({ source: 'apple', sourceName: 'Apple Books', id: String(item.trackId || item.collectionId || ''), url: item.trackViewUrl || item.collectionViewUrl || '', title: item.trackName || item.collectionName, authors: list(item.artistName), releaseDate: text(item.releaseDate).slice(0, 10), description: tidyDescription(item.description), genres: tidyGenres(item.genres || [item.primaryGenreName]), coverUrl: bigArtwork(item.artworkUrl100 || item.artworkUrl60), rating: stars(item.averageUserRating, 5, item.userRatingCount, item.trackViewUrl || item.collectionViewUrl), kind: media === 'audiobook' ? 'audiobook' : 'book' }));
    }
    if (!out.length && !answered && failed) throw failed;
    return out;
  },
};

// ---- Audible and Audnexus ------------------------------------------------------------------------------------
const audible = {
  id: 'audible', name: 'Audible', kinds: ['book', 'audiobook'], cacheable: true,
  async search(ctx) {
    const data = await fetchJson('https://api.audible.com/1.0/catalog/products?keywords=' + encode(query(ctx)) + '&num_results=6&products_sort_by=Relevance&response_groups=contributors,media,product_desc,product_attrs,rating,category_ladders', { signal: ctx.signal });
    return (data?.products || []).map(item => { const asin = text(item.asin), url = asin ? 'https://www.audible.com/pd/' + asin : '', images = item.product_images || {}, genres = [...new Set((item.category_ladders || []).flatMap(ladder => (ladder.ladder || []).map(step => step.name)))];
      return candidate({ source: 'audible', sourceName: 'Audible', id: asin, url, title: item.title, subtitle: item.subtitle, authors: list(item.authors), publisher: text(item.publisher_name), releaseDate: text(item.release_date || item.issue_date).slice(0, 10), description: tidyDescription(item.publisher_summary || item.merchandising_summary), genres: tidyGenres(genres), coverUrl: images['500'] || images['1024'] || Object.values(images)[0] || '', rating: stars(item.rating?.overall_distribution?.display_average_rating, 5, item.rating?.overall_distribution?.num_ratings, url), language: text(item.language), kind: 'audiobook',
        // Audnexus holds the cleaned-up record of an Audible book: its genres and summary without the shop's wrapping.
        detail: asin ? async () => { const book = await fetchJson('https://api.audnex.us/books/' + encode(asin), { signal: ctx.signal }); return { description: tidyDescription(book?.summary || book?.description), genres: tidyGenres((book?.genres || []).filter(genre => genre.type !== 'tag').map(genre => genre.name)), publisher: text(book?.publisherName), coverUrl: https(book?.image), releaseDate: text(book?.releaseDate).slice(0, 10) }; } : undefined }); });
  },
};

// ---- Hardcover (API key) --------------------------------------------------------------------------------------
const hardcover = {
  id: 'hardcover', name: 'Hardcover', kinds: ['book', 'lightnovel'], needsKey: 'hardcover', cacheable: true,
  async search(ctx) {
    const key = ctx.keys?.hardcover; if (!key) return [];
    const body = JSON.stringify({ query: 'query Search($q: String!) { search(query: $q, query_type: "Book", per_page: 8, page: 1) { results } }', variables: { q: query(ctx) } });
    const data = await fetchJson('https://api.hardcover.app/v1/graphql', { method: 'POST', body, headers: { 'Content-Type': 'application/json', Authorization: /^bearer /i.test(key) ? key : 'Bearer ' + key }, signal: ctx.signal });
    const results = data?.data?.search?.results, hits = Array.isArray(results?.hits) ? results.hits : Array.isArray(results) ? results : [];
    return hits.map(hit => { const doc = hit.document || hit; const slug = text(doc.slug); return candidate({ source: 'hardcover', sourceName: 'Hardcover', id: String(doc.id || slug), url: slug ? 'https://hardcover.app/books/' + slug : '', title: doc.title, subtitle: doc.subtitle, authors: list(doc.author_names || doc.authors), releaseDate: doc.release_date ? text(doc.release_date).slice(0, 10) : doc.release_year ? String(doc.release_year) : '', pageCount: number(doc.pages), isbn: (doc.isbns || []).find(code => String(code).length === 13) || (doc.isbns || [])[0] || '', description: tidyDescription(doc.description), genres: tidyGenres(doc.genres), coverUrl: doc.image?.url || doc.image || '', rating: stars(doc.rating, 5, doc.ratings_count, slug ? 'https://hardcover.app/books/' + slug : '') }); });
  },
};

// ---- ComicVine (API key, comics) -------------------------------------------------------------------------------
// "Batman 003 (2016) (Digital)" -> series "Batman", issue 3, year 2016.
function comicParts(title) {
  const cleaned = String(title || '').replace(/[._]+/g, ' ');
  const year = yearOf(cleaned.match(/\((\d{4})\)/)?.[1] || '') || null;
  const noYear = cleaned.replace(/\(\d{4}\)/g, ' ').replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ');
  const issue = noYear.match(/(?:^|\s)(?:#|no\.?\s*|issue\s*)?(\d{1,4})(?:\s*(?:of|\/)\s*\d+)?(?=\s|$)/i);
  const series = text(issue ? noYear.slice(0, issue.index) : noYear).replace(/\s*[-–—:]\s*$/, '').replace(/\s*(?:vol(?:ume)?|no|nr|issue|#|book|part)\.?\s*$/i, '') || text(noYear);
  return { series, issue: issue ? Number(issue[1]) : null, year };
}
const comicVine = {
  id: 'comicvine', name: 'ComicVine', kinds: ['comic'], needsKey: 'comicvine', cacheable: true,
  async search(ctx) {
    const key = ctx.keys?.comicvine; if (!key) return [];
    const parts = comicParts(ctx.title), base = 'https://comicvine.gamespot.com/api';
    const volumes = await fetchJson(base + '/search/?api_key=' + encode(key) + '&format=json&resources=volume&limit=8&query=' + encode(parts.series) + '&field_list=id,name,start_year,publisher,count_of_issues,image,description,site_detail_url', { signal: ctx.signal });
    const out = [];
    for (const volume of (volumes?.results || []).slice(0, 4)) {
      const base_ = { publisher: text(volume.publisher?.name), genres: ['Comics'], coverUrl: volume.image?.original_url || volume.image?.medium_url || '', description: tidyDescription(volume.description), kind: 'comic' };
      const title = text(volume.name), startYear = number(volume.start_year);
      let issue = null;
      if (parts.issue !== null) { const issues = await fetchJson(base + '/issues/?api_key=' + encode(key) + '&format=json&limit=1&filter=' + encode('volume:' + volume.id + ',issue_number:' + parts.issue) + '&field_list=id,name,issue_number,cover_date,description,image,site_detail_url', { signal: ctx.signal }).catch(() => null); issue = issues?.results?.[0] || null; }
      out.push(candidate({ ...base_, source: 'comicvine', sourceName: 'ComicVine', id: String(issue ? issue.id : volume.id), url: issue?.site_detail_url || volume.site_detail_url || '', title: parts.issue !== null ? title + ' ' + String(parts.issue) : title, subtitle: text(issue?.name), releaseDate: text(issue?.cover_date) || (startYear ? String(startYear) : ''), description: tidyDescription(issue?.description) || base_.description, coverUrl: issue?.image?.original_url || issue?.image?.medium_url || base_.coverUrl, series: title, seriesYear: startYear, issueFound: Boolean(issue) }));
    }
    return out;
  },
};

// ---- RanobeDB (light novels) ------------------------------------------------------------------------------------
const ranobeDb = {
  id: 'ranobedb', name: 'RanobeDB', kinds: ['lightnovel'], cacheable: true,
  async search(ctx) {
    const data = await fetchJson('https://ranobedb.org/api/v0/books?q=' + encode(cleanTitle(ctx.title)) + '&limit=8', { signal: ctx.signal });
    return (data?.books || data?.results || []).map(book => { const id = String(book.id || ''), image = book.image?.filename ? 'https://images.ranobedb.org/' + book.image.filename : https(book.image?.url || book.image || '');
      return candidate({ source: 'ranobedb', sourceName: 'RanobeDB', id, url: id ? 'https://ranobedb.org/book/' + id : '', title: book.title || book.romaji, subtitle: book.title && book.romaji && book.romaji !== book.title ? book.romaji : '', authors: list((book.staff || []).filter(person => /author|writer/i.test(person.role_type || person.role || 'author')).map(person => person.name || person.romaji)), publisher: list(book.publishers)[0] || '', releaseDate: text(book.c_release_date || book.release_date), description: tidyDescription(book.description), genres: ['Light Novel'], coverUrl: image, language: text(book.lang), kind: 'lightnovel',
        detail: id ? async () => { const full = await fetchJson('https://ranobedb.org/api/v0/book/' + encode(id), { signal: ctx.signal }); const record = full?.book || full || {}; return { description: tidyDescription(record.description || record.description_ja), publisher: list(record.publishers)[0] || '', authors: list((record.staff || record.editions?.[0]?.staff || []).map(person => person.name || person.romaji)) }; } : undefined }); });
  },
};

// ---- Goodreads (pages read as a browser) ----------------------------------------------------------------------
const goodreadsRow = /<tr[^>]*itemtype="http:\/\/schema\.org\/Book"[\s\S]*?<\/tr>/gi;
const goodreads = {
  id: 'goodreads', name: 'Goodreads', kinds: ['book', 'lightnovel'], later: true,
  async search(ctx) {
    const url = ctx.isbn ? 'https://www.goodreads.com/search?q=' + encode(ctx.isbn) + '&search_type=books' : 'https://www.goodreads.com/search?q=' + encode(query(ctx)) + '&search_type=books';
    const html = await fetchText(url, { browser: true, signal: ctx.signal });
    const rows = html.match(goodreadsRow) || [];
    return rows.slice(0, 8).map(row => {
      const href = firstMatch(row, /<a[^>]+class="bookTitle"[^>]+href="([^"]+)"/i), title = firstMatch(row, /<a[^>]+class="bookTitle"[^>]*>\s*<span[^>]*itemprop="name"[^>]*>([\s\S]*?)<\/span>/i) || firstMatch(row, /<a[^>]+class="bookTitle"[^>]*>([\s\S]*?)<\/a>/i);
      const authors = allMatches(row, /<a[^>]+class="authorName"[^>]*>\s*<span[^>]*itemprop="name"[^>]*>([\s\S]*?)<\/span>/gi).map(htmlToText), rating = firstMatch(row, /<span[^>]+class="minirating"[^>]*>([\s\S]*?)<\/span>/i), ratingValue = rating.match(/([\d.]+)\s*avg/)?.[1], ratingCount = rating.match(/([\d,]+)\s*ratings?/)?.[1];
      const cover = firstMatch(row, /<img[^>]+class="bookCover"[^>]+src="([^"]+)"/i), id = href.match(/\/book\/show\/(\d+)/)?.[1] || '', page = href ? 'https://www.goodreads.com' + href.replace(/^https?:\/\/www\.goodreads\.com/, '').replace(/\?.*$/, '') : '';
      const published = yearOf(firstMatch(row, /published\s+(\d{4})/i));
      return candidate({ source: 'goodreads', sourceName: 'Goodreads', id, url: page, title, authors, releaseDate: published ? String(published) : '', coverUrl: cover.replace(/\._S[XY]\d+_\./, '.').replace(/_SX\d+_/, ''), rating: stars(ratingValue, 5, ratingCount, page), detail: page ? () => goodreadsDetail(page, ctx) : undefined });
    });
  },
};
async function goodreadsDetail(url, ctx) {
  const html = await fetchText(url, { browser: true, signal: ctx.signal }), out = {};
  const next = embeddedJson(html, '__NEXT_DATA__'), state = next?.props?.pageProps?.apolloState || {};
  const book = Object.values(state).find(entry => entry && entry.__typename === 'Book' && (entry.description || entry.details || entry.bookGenres));
  if (book) {
    out.description = tidyDescription(book.description || book['description({"stripped":true})'] || '');
    out.genres = tidyGenres((book.bookGenres || []).map(item => item.genre?.name).filter(Boolean));
    const details = book.details || {};
    if (details.publisher) out.publisher = text(details.publisher);
    if (details.numPages) out.pageCount = number(details.numPages);
    if (details.publicationTime) { const date = new Date(details.publicationTime); if (!Number.isNaN(date.getTime())) out.releaseDate = date.toISOString().slice(0, 10); }
    if (details.isbn13 || details.isbn) out.isbn = isbn13(details.isbn13 || details.isbn);
    if (book.imageUrl) out.coverUrl = https(book.imageUrl);
  }
  for (const block of jsonLd(html)) {
    if (block['@type'] !== 'Book') continue;
    if (!out.pageCount && block.numberOfPages) out.pageCount = number(block.numberOfPages);
    if (!out.isbn && block.isbn) out.isbn = isbn13(block.isbn);
    if (!out.coverUrl && block.image) out.coverUrl = https(block.image);
    const aggregate = block.aggregateRating; if (aggregate?.ratingValue) out.rating = stars(aggregate.ratingValue, 5, aggregate.ratingCount, url);
  }
  if (!out.description) out.description = tidyDescription(metaContent(html, 'og:description') || metaContent(html, 'description'));
  if (!out.genres?.length) out.genres = tidyGenres(allMatches(html, /\/genres\/[a-z0-9-]+"[^>]*>(?:<span[^>]*>)?([^<]{2,40})</gi).map(htmlToText));
  return out;
}

// ---- Amazon (pages read as a browser; ratings) ----------------------------------------------------------------
const AMAZON_DOMAINS = { com: 'www.amazon.com', 'co.uk': 'www.amazon.co.uk', de: 'www.amazon.de', ca: 'www.amazon.ca', fr: 'www.amazon.fr', es: 'www.amazon.es', it: 'www.amazon.it', 'com.au': 'www.amazon.com.au', 'co.jp': 'www.amazon.co.jp', in: 'www.amazon.in' };
const amazonBlocked = html => /api-services-support@amazon\.com|Robot Check|\/errors\/validateCaptcha|Enter the characters you see below/i.test(html) || html.length < 2000;
const amazon = {
  id: 'amazon', name: 'Amazon', kinds: ['book', 'lightnovel', 'comic'], later: true,
  async search(ctx) {
    const host = AMAZON_DOMAINS[ctx.amazonDomain] || AMAZON_DOMAINS.com, origin = 'https://' + host;
    const html = await fetchText(origin + '/s?k=' + encode(ctx.isbn || query(ctx)) + '&i=stripbooks', { browser: true, signal: ctx.signal });
    if (amazonBlocked(html)) throw new BlockedError('Amazon asked for a robot check.', 200, origin);
    const results = html.split(/<div[^>]+data-component-type="s-search-result"/i).slice(1, 9);
    return results.map(block => {
      const asin = firstMatch(block, /data-asin="([A-Z0-9]{10})"/i), title = firstMatch(block, /<h2[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i), url = asin ? origin + '/dp/' + asin : '';
      // The by-line: "by Frank Herbert, Someone Else | Aug 2, 2005" — names before the date, which is dropped with anything that reads as one.
      const byline = firstMatch(block, /<div[^>]+class="a-row a-size-base a-color-secondary"[^>]*>([\s\S]*?)<\/div>/i).replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{4}\b|\b\d{4}\b/gi, ' ');
      const authors = byline.replace(/^\s*by\s+/i, '').split(/\s*(?:,|\band\b|\bet al\b|\|)\s*/).map(text).filter(part => part && /\p{L}{2}/u.test(part) && !/^\d|paperback|kindle|hardcover|audiobook|audio cd|mass market|library binding/i.test(part)).slice(0, 3);
      const released = firstMatch(block, /<span[^>]+class="a-size-base a-color-secondary a-text-normal"[^>]*>([^<]*\d{4})<\/span>/i), year = yearOf(released);
      const ratingText = firstMatch(block, /<span[^>]+class="a-icon-alt"[^>]*>([\d.,]+)\s+out of 5/i), count = firstMatch(block, /<span[^>]+class="a-size-base s-underline-text"[^>]*>([\d,.]+)<\/span>/i) || firstMatch(block, /aria-label="([\d,.]+)\s+ratings?"/i);
      const cover = firstMatch(block, /<img[^>]+class="s-image"[^>]+src="([^"]+)"/i).replace(/\._[A-Z0-9_,]+_\./, '.');
      return candidate({ source: 'amazon', sourceName: 'Amazon', id: asin, url, title, authors, releaseDate: year ? String(year) : '', coverUrl: cover, rating: stars(ratingText.replace(',', '.'), 5, count.replace(/[,.]/g, ''), url), kind: ctx.kind === 'comic' ? 'comic' : 'book', detail: url ? () => amazonDetail(url, ctx) : undefined });
    }).filter(item => item.id && item.title);
  },
};
async function amazonDetail(url, ctx) {
  const html = await fetchText(url, { browser: true, signal: ctx.signal }), out = {};
  if (amazonBlocked(html)) return out;
  const description = firstMatch(html, /<div[^>]+id="bookDescription_feature_div"[\s\S]*?<div[^>]+class="a-expander-content[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || firstMatch(html, /<div[^>]+id="bookDescription_feature_div"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
  if (description) out.description = tidyDescription(description);
  const bullets = htmlToText(firstMatch(html, /<div[^>]+id="detailBullets_feature_div"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i) || html.match(/<div[^>]+id="detailBullets_feature_div"[\s\S]{0,8000}/i)?.[0] || '');
  const publisher = bullets.match(/Publisher\s*:?\s*([^\n(]+?)(?:\s*\(([^)]+)\))?(?:\n|$)/i); if (publisher) { out.publisher = text(publisher[1]).replace(/;.*$/, ''); const date = publisher[2] ? new Date(publisher[2]) : null; if (date && !Number.isNaN(date.getTime())) out.releaseDate = date.toISOString().slice(0, 10); }
  const pages = bullets.match(/(?:Print length|Paperback|Hardcover|Pages)\s*:?\s*(\d{2,5})\s*pages/i); if (pages) out.pageCount = Number(pages[1]);
  const isbn = bullets.match(/ISBN-13\s*:?\s*([\d-]{13,17})/i); if (isbn) out.isbn = isbn13(isbn[1]);
  const rating = firstMatch(html, /id="acrPopover"[^>]*title="([\d.,]+)\s+out of 5/i) || firstMatch(html, /<span[^>]+class="a-icon-alt"[^>]*>([\d.,]+)\s+out of 5/i), count = firstMatch(html, /id="acrCustomerReviewText"[^>]*>([\d,.]+)\s+ratings?/i);
  if (rating) out.rating = stars(rating.replace(',', '.'), 5, count.replace(/[,.]/g, ''), url);
  const image = firstMatch(html, /"hiRes":"(https:[^"]+)"/i) || firstMatch(html, /<img[^>]+id="landingImage"[^>]+src="([^"]+)"/i); if (image) out.coverUrl = image;
  return out;
}

// ---- Kobo (pages read as a browser; may be guarded) ---------------------------------------------------------
const kobo = {
  id: 'kobo', name: 'Kobo', kinds: ['book', 'lightnovel'], later: true,
  async search(ctx) {
    const html = await fetchText('https://www.kobo.com/us/en/search?query=' + encode(query(ctx)), { browser: true, signal: ctx.signal });
    const seen = new Set(), out = [];
    for (const block of html.split(/<li[^>]+class="[^"]*\bresult-item\b[^"]*"/i).slice(1, 9).concat(html.split(/<div[^>]+class="[^"]*\bitem-detail\b[^"]*"/i).slice(1, 9))) {
      const href = firstMatch(block, /href="(https:\/\/www\.kobo\.com\/[a-z]{2}\/[a-z]{2}\/(?:ebook|audiobook)\/[^"?]+)"/i); if (!href || seen.has(href)) continue; seen.add(href);
      const title = firstMatch(block, /class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i) || firstMatch(block, /<a[^>]+href="[^"]*\/ebook\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i), authors = allMatches(block, /class="[^"]*contributor-name[^"]*"[^>]*>([\s\S]*?)<\/a>/gi).map(htmlToText), cover = firstMatch(block, /<img[^>]+(?:data-src|src)="(https:[^"]+)"/i);
      if (!title) continue;
      out.push(candidate({ source: 'kobo', sourceName: 'Kobo', id: href, url: href, title, authors, coverUrl: cover.replace(/\/\d+\/\d+\/(?:False|True)\//, '/1200/1200/False/'), detail: () => koboDetail(href, ctx) }));
    }
    return out;
  },
};
async function koboDetail(url, ctx) {
  const html = await fetchText(url, { browser: true, signal: ctx.signal }), out = {};
  for (const block of jsonLd(html)) {
    if (!/Book|Product/.test(String(block['@type']))) continue;
    if (block.description) out.description = tidyDescription(block.description);
    if (block.isbn) out.isbn = isbn13(block.isbn);
    if (block.publisher) out.publisher = text(block.publisher?.name || block.publisher);
    if (block.datePublished) out.releaseDate = text(block.datePublished).slice(0, 10);
    if (block.numberOfPages) out.pageCount = number(block.numberOfPages);
    if (block.image) out.coverUrl = https(Array.isArray(block.image) ? block.image[0] : block.image);
    const aggregate = block.aggregateRating; if (aggregate?.ratingValue) out.rating = stars(aggregate.ratingValue, 5, aggregate.ratingCount || aggregate.reviewCount, url);
    const authors = list(block.author); if (authors.length) out.authors = authors;
  }
  if (!out.description) out.description = tidyDescription(firstMatch(html, /<div[^>]+class="[^"]*synopsis-description[^"]*"[^>]*>([\s\S]*?)<\/div>/i) || metaContent(html, 'og:description'));
  const genres = allMatches(html, /class="[^"]*category-rankings[^"]*"[\s\S]*?<a[^>]*>([^<]{2,40})<\/a>/gi).map(htmlToText); if (genres.length) out.genres = tidyGenres(genres);
  return out;
}

// ---- Libro.fm (audiobook shop, pages read as a browser) ---------------------------------------------------------
const libroFm = {
  id: 'librofm', name: 'Libro.fm', kinds: ['book', 'audiobook'], later: true,
  async search(ctx) {
    const html = await fetchText('https://libro.fm/search?q=' + encode(query(ctx)), { browser: true, signal: ctx.signal });
    const seen = new Set(), out = [];
    for (const block of html.split(/<div[^>]+class="[^"]*\baudiobook\b[^"]*"/i).slice(1, 9)) {
      const href = firstMatch(block, /href="(\/audiobooks\/[^"?]+)"/i); if (!href || seen.has(href)) continue; seen.add(href);
      const url = 'https://libro.fm' + href, title = firstMatch(block, /class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/(?:a|h\d|span|p)>/i) || firstMatch(block, /<a[^>]+href="\/audiobooks\/[^"]*"[^>]*>\s*<img[^>]+alt="([^"]+)"/i), authors = allMatches(block, /class="[^"]*\bauthor[^"]*"[^>]*>([\s\S]*?)<\/(?:a|p|span|div)>/gi).map(htmlToText).filter(Boolean).slice(0, 3), cover = firstMatch(block, /<img[^>]+(?:data-src|src)="(https:[^"]+)"/i);
      if (!title) continue;
      out.push(candidate({ source: 'librofm', sourceName: 'Libro.fm', id: href, url, title, authors: authors.map(name => name.replace(/^by\s+/i, '')), isbn: href.match(/\/audiobooks\/(\d{13})/)?.[1] || '', coverUrl: cover, kind: 'audiobook', detail: () => koboDetail(url, ctx) }));
    }
    return out;
  },
};

// ---- Publication status (1.9.40) -------------------------------------------------------------------------------
// Whether a manga or light novel series is still coming out, from AniList (the source Kavita+ uses for it too; no key): FINISHED is Completed; RELEASING, HIATUS and NOT_YET_RELEASED are Ongoing; a cancelled series is left unsaid.
const PUBLICATION_OF = { FINISHED: 'Completed', RELEASING: 'Ongoing', HIATUS: 'Ongoing', NOT_YET_RELEASED: 'Ongoing' };
async function publicationFor(subject, { signal } = {}) {
  // ("Berserk v01", "Naruto, Vol. 58", "Shomin Sample Volume 02", "Dr. Stone 12": the series without its volume)
  const series = text(comicParts(subject.title).series.replace(/[\s._,-]*\b(?:v|vol(?:ume)?|book|part|no|#)\.?\s*\d+.*$/i, '').replace(/[\s._,-]+\d{1,4}$/, '')); if (!series) return '';
  const body = JSON.stringify({ query: 'query($q:String){Page(perPage:6){media(search:$q,type:MANGA,sort:SEARCH_MATCH){status title{romaji english native} synonyms}}}', variables: { q: series } });
  const data = await fetchJson('https://graphql.anilist.co', { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, signal });
  let best = null, bestScore = 0;
  for (const media of data?.data?.Page?.media || []) {
    const names = [media.title?.english, media.title?.romaji, ...(media.synonyms || [])].filter(Boolean), value = Math.max(0, ...names.map(name => titleSimilarity(series, name)));
    if (value > bestScore) { bestScore = value; best = media; }
  }
  return best && bestScore >= 0.86 ? PUBLICATION_OF[best.status] || '' : '';
}

const PROVIDERS = [googleBooks, openLibrary, appleBooks, audible, hardcover, comicVine, ranobeDb, goodreads, amazon, kobo, libroFm];
// The providers that apply to a book of `kind`, given the keys the person has entered.
function providersFor(ctx) {
  return PROVIDERS.filter(provider => {
    if (!provider.kinds.includes(ctx.kind)) return false;
    if (provider.needsKey && !ctx.keys?.[provider.needsKey]) return false;
    if (ctx.disabled?.includes(provider.id)) return false;
    return true;
  });
}

// The sources that take a key (Google Books, Hardcover, ComicVine), with the page
// where a signed-in person gets one. All three do nothing without theirs: Google answers every look-up that comes without a key with "quota exceeded".
const KEY_SOURCES = [
  { id: 'google', name: 'Google Books', keyName: 'API key', required: true, url: 'https://console.cloud.google.com/apis/credentials', enableUrl: 'https://console.cloud.google.com/apis/library/books.googleapis.com', note: 'Google no longer answers look-ups that come without a key. Sign in to Google Cloud, enable the Books API for a project, then create an API key under Credentials: leave "Application restrictions" on None, and under "API restrictions" choose Restrict key and tick the Books API. If Test says that Google refused the key, it says why.' },
  { id: 'hardcover', name: 'Hardcover', keyName: 'API token', required: true, url: 'https://hardcover.app/account/api', note: 'A modern alternative to Goodreads, with curated genres and ratings. Sign in at hardcover.app and copy the token from Account > API ("Bearer " in front is fine).' },
  { id: 'comicvine', name: 'ComicVine', keyName: 'API key', required: true, url: 'https://comicvine.gamespot.com/api/', note: 'Comic book issues, volumes and covers, for CBZ, CBR and other comic archives. A free key comes with a GameSpot account.' },
];
// Tries a key against its service with one small request: { ok, message }. A key that is refused says so; a service
// that cannot be reached says that instead, so a good key is not taken for a bad one while offline.
async function testKey(source, key) {
  key = String(key || '').trim();
  const entry = KEY_SOURCES.find(item => item.id === source); if (!entry) return { ok: false, message: 'Unknown source.' };
  if (!key) return { ok: false, message: 'Enter the ' + entry.keyName + ' first.' };
  try {
    if (source === 'google') { await googleJson('q=isbn:9780441013593&maxResults=1', key, { timeout: 10000 }); return { ok: true, message: 'Connected to Google Books with the key.' + (googleCountry.code ? ' Google cannot tell where this computer is, so Leaf names the country (' + googleCountry.code + ') in its look-ups.' : '') }; }
    if (source === 'hardcover') { const data = await fetchJson('https://api.hardcover.app/v1/graphql', { method: 'POST', body: JSON.stringify({ query: 'query { me { username } }' }), headers: { 'Content-Type': 'application/json', Authorization: /^bearer /i.test(key) ? key : 'Bearer ' + key }, timeout: 10000 }); if (data?.errors?.length) return { ok: false, message: 'Hardcover refused the token: ' + (data.errors[0].message || 'unknown error') }; const me = Array.isArray(data?.data?.me) ? data.data.me[0] : data?.data?.me; return { ok: true, message: 'Connected to Hardcover' + (me?.username ? ' as ' + me.username : '') + '.' }; }
    if (source === 'comicvine') { const data = await fetchJson('https://comicvine.gamespot.com/api/volumes/?api_key=' + encode(key) + '&format=json&limit=1&field_list=id', { timeout: 10000 }); if (Number(data?.status_code) === 1) return { ok: true, message: 'Connected to ComicVine.' }; return { ok: false, message: 'ComicVine refused the key: ' + (data?.error || 'unknown error') }; }
  } catch (error) {
    const problem = source === 'google' ? googleProblem(error) : null;
    if (problem && !(problem.kind === 'other' && problem.status >= 500)) { const why = googleExplanation(problem); return { ok: false, final: true, message: (problem.kind === 'quota' ? '' : 'Google Books refused the key (HTTP ' + problem.status + '). ') + why.text, ...(why.link ? { link: why.link } : {}) }; }
    if (error?.status === 400 || error?.status === 401 || error?.status === 403) return { ok: false, message: entry.name + ' refused the key (HTTP ' + error.status + ').' };
    return { ok: false, message: entry.name + ' could not be reached' + (error?.status ? ' (HTTP ' + error.status + ')' : error?.message ? ' (' + error.message + ')' : '') + '. Check the internet connection and try again.' };
  }
  return { ok: false, message: 'Unknown source.' };
}

module.exports = { publicationFor, PROVIDERS, providersFor, comicParts, candidate, stars, AMAZON_DOMAINS, amazonBlocked, KEY_SOURCES, testKey, googleBooks, googleProblem, googleExplanation, googleCountry, openLibrary, appleBooks, audible, hardcover, comicVine, ranobeDb, goodreads, amazon, kobo, libroFm };
