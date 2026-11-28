'use strict';
// The one connection this computer (the "client") can have to a library on another computer (the "host"). The host's books are shown in the client's own window next to its own books while the
// connection is up, and are not shown while it is down. Books go from the host to the client; the client sends back only its reading progress (and layout, text font and size, annotations, page counts, time read) and
// the marked up copies it makes, never books. A book that was downloaded is kept in step with the host's by main.cjs (see copy-sync.cjs). Everything the page asks for about a host book goes through this module's proxy functions, with the host's PIN session kept here.
//
// The connection is made once with the host's address and PIN and is remembered (the PIN is sealed with the operating system's key store when there is one), so every later start connects again by
// itself, and again whenever the internet comes back. It ends only when the person disconnects (disconnect()). A host book's id on this computer is "h" + its id on the host.

const http = require('node:http'), https = require('node:https'), fs = require('node:fs'), crypto = require('node:crypto'), { pipeline } = require('node:stream/promises');

const DEFAULT_PORT = 47281, POLL_MS = 15000, RETRY_STEPS = [3000, 6000, 12000, 24000, 30000], REFRESH_MIN_MS = 60000, REQUEST_TIMEOUT_MS = 10000, PREVIEW_MS = 3000, FIRST_LOGIN_MS = 5000, STATE_TIMEOUT_MS = 90000, SCAN_TIMEOUT_MS = 10 * 60 * 1000, MAX_BOOKS = 200000;
const ID = /^[a-f0-9]{8,64}$/, CLIENT_ID = /^h[a-f0-9]{8,64}$/;
const PRIVATE_FIELDS = ['path', 'markedUpCopies', 'markedUpFrom', 'downloadedFrom', 'downloaded', 'folder'];
// The folder of a host book as the host names it ("Manga/Naruto"): only a name to show and to sort the book under, never a place on this computer.
const cleanFolder = value => String(value || '').replace(/[\u0000-\u001f\u007f]+/g, '').replace(/\\/g, '/').split('/').map(part => part.trim()).filter(part => part && part !== '.' && part !== '..').join('/').slice(0, 500);
// The names of the host's library folders: the list it sends (libraryRoots, from a host of this version on), else the first folder of each of its books.
function hostRoots(state) {
  const named = Array.isArray(state?.libraryRoots), source = named ? state.libraryRoots : (Array.isArray(state?.books) ? state.books.map(book => book && book.folder) : []), roots = [];
  for (const item of source) { const name = cleanFolder(item).split('/')[0]; if (name && !roots.includes(name)) roots.push(name); if (roots.length >= 100) break; }
  return roots;
}

// "192.168.1.20", "203.0.113.4:47281" or a full address -> "http://host:port" (the port defaults to Leaf's), or null.
function normalizeUrl(input) {
  let text = String(input || '').trim(); if (!text) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) return null;   // some other kind of address (ftp://...)
  if (!/^https?:\/\//i.test(text)) text = 'http://' + text;
  let url; try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname || url.username || url.password) return null;
  if (!url.port && !/^[a-z]+:\/\/[^/?#]*:\d+(?=[/?#]|$)/i.test(text)) url.port = String(DEFAULT_PORT);   // (a port that is the scheme's own, such as :80, is kept as typed)
  url.pathname = '/'; url.search = ''; url.hash = '';
  return url.href.replace(/\/$/, '');
}
// An address that was saved is taken as it was saved: normalizeUrl leaves out a port that is the scheme's own (":80", ":443"), so doing it a second time would put Leaf's port on it and the connection would not come back after a restart.
function savedUrl(input) {
  const text = String(input || '').trim();
  if (/^https?:\/\/[^/?#@\s]+$/i.test(text)) { try { const url = new URL(text); if (url.hostname && !url.username && !url.password) return url.href.replace(/\/$/, ''); } catch {} }
  return normalizeUrl(input);
}
const normalizePin = value => String(value || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');

class HostError extends Error { constructor(message, kind, status) { super(message); this.kind = kind; this.status = status; } }   // kind: 'unreachable' | 'rejected' | 'off' | 'blocked' | 'failed'
const UNREACHABLE = /^(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN|EPIPE|ECONNABORTED|ENETDOWN|ERR_SOCKET_CONNECTION_TIMEOUT|HOST_TIMEOUT)$/;

function create(options = {}) {
  const o = {
    now: Date.now, setTimer: setTimeout, clearTimer: clearTimeout, onChange() {}, onTick() {}, onConnected() {}, persist() {}, log() {}, isFavorite: () => false, loadSnapshot: async () => null, saveSnapshot() {}, clearSnapshot() {}, holdFirst: null, allowHost: async () => null, profile: () => null,
    seal: value => 'plain:' + value, unseal: value => (String(value).startsWith('plain:') ? String(value).slice(6) : null), ...options,
  };
  const agents = { 'http:': new http.Agent({ keepAlive: true, maxSockets: 12 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: 12 }) };
  let hostHearts = null, saved = null, status = 'none', message = '', session = '', previewBooks = [], previewTimer = null, books = [], roots = [], byId = new Map(), hostName = '', revision = null, lastFull = 0, failures = 0, retries = 0, timer = null, running = false, busy = null, connecting = false, epoch = 0, previewLoading = null, keptDigest = '', attemptStarted = false; const hidden = new Map();

  // ---- plain requests (the host's own API; the session cookie is added)
  function open(method, pathname, { headers = {}, timeout = REQUEST_TIMEOUT_MS, base = saved?.url } = {}) {
    const url = new URL(pathname, base + '/'), transport = url.protocol === 'https:' ? https : http;
    const asProfile = (() => { try { return o.profile(); } catch { return null; } })();   // (the host answers as this profile; a host from before profiles does not look at it)
    const req = transport.request(url, { method, agent: agents[url.protocol], headers: { Accept: 'application/json', ...(session ? { Cookie: 'leaf_session=' + session } : {}), ...(asProfile && asProfile.id ? { 'X-Leaf-Profile': asProfile.id, 'X-Leaf-Profile-Name': encodeURIComponent(String(asProfile.name || '')) } : {}), ...headers }, timeout });
    req.on('timeout', () => req.destroy(Object.assign(new Error('The host did not answer in time.'), { code: 'HOST_TIMEOUT' })));
    return req;
  }
  const failure = error => (error instanceof HostError ? error : new HostError(UNREACHABLE.test(String(error?.code || '')) ? 'Could not reach the host (' + (error.code || error.message) + ').' : (error?.message || 'The host could not be reached.'), UNREACHABLE.test(String(error?.code || '')) ? 'unreachable' : 'failed'));
  function call(method, pathname, { body = null, headers = {}, timeout, base, maxBytes = 256 * 1024 * 1024, deadline = 2 * 60 * 1000 } = {}) {
    return new Promise((resolve, reject) => {
      const payload = body === null || body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      const req = open(method, pathname, { headers: { ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}), ...headers }, timeout, base });
      const cutOff = setTimeout(() => req.destroy(Object.assign(new Error('The host took too long.'), { code: 'HOST_TIMEOUT' })), deadline); cutOff.unref?.();   // (the idle timeout alone lets a host that trickles bytes hold the request for ever)
      req.on('error', error => { clearTimeout(cutOff); reject(failure(error)); });
      req.on('response', res => {
        res.on('end', () => clearTimeout(cutOff)); res.on('close', () => clearTimeout(cutOff));
        const chunks = []; let size = 0;
        res.on('data', chunk => { size += chunk.length; if (size > maxBytes) { req.destroy(new HostError('The host sent more than expected.', 'failed')); return; } chunks.push(chunk); });
        res.on('end', () => { const buffer = Buffer.concat(chunks); let json = null; try { json = buffer.length ? JSON.parse(buffer.toString('utf8')) : null; } catch {} resolve({ status: res.statusCode, headers: res.headers, buffer, json }); });
        res.on('error', error => reject(failure(error))); res.on('aborted', () => reject(failure(Object.assign(new Error('The connection to the host was cut.'), { code: 'ECONNRESET' }))));
      });
      req.end(payload);
    });
  }

  // ---- a host book as this computer shows it
  function clientBook(hostBook) {
    const copy = {}, keys = Object.keys(hostBook), PRIVATE = clientBook.hidden || (clientBook.hidden = new Set(PRIVATE_FIELDS));   // (2.0: one pass and no delete: with a shared library of 12,000 books this runs 12,000 times at every start and at every list)
    for (let at = 0; at < keys.length; at++) if (!PRIVATE.has(keys[at])) copy[keys[at]] = hostBook[keys[at]];
    // (the host's list says markedUp for a copy; its answers about one book carry markedUpFrom instead: both mean the same)
    copy.markedUp = !!(hostBook.markedUp || hostBook.markedUpFrom); copy.id = 'h' + hostBook.id; copy.hostId = hostBook.id; copy.remote = true; copy.hostName = saved?.name || hostName; copy.folder = cleanFolder(hostBook.folder); copy.favorite = hostHearts === true ? !!hostBook.favorite : !!o.isFavorite(hostBook.id); return copy;   // (a host that keeps a heart for each profile (its ping says so) answers with the heart of this computer's profile; an older host knows nothing of them: they are kept here)
  }
  function setBooks(list) {
    const next = [], map = new Map();
    for (const item of Array.isArray(list) ? list.slice(0, MAX_BOOKS) : []) {
      if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !ID.test(item.id)) continue;
      const book = clientBook(item); next.push(book); map.set(book.id, book);
    }
    books = next; byId = map;
  }
  function noteBook(hostBook) {   // a book the host answered with (after open, progress...): keep the list in step without asking for everything again
    if (!hostBook || typeof hostBook.id !== 'string' || !ID.test(hostBook.id) || !byId.has('h' + hostBook.id)) return null;
    const book = clientBook(hostBook), at = books.findIndex(item => item.id === book.id), old = byId.get(book.id);
    // (the list says which original a copy of the host stands in for, and which copy stands in for an original; an answer about the book itself does not: the link stays)
    if (old) for (const key of ['standsFor', 'shownAs']) if (book[key] === undefined && old[key] !== undefined) book[key] = old[key];
    if (at >= 0) books[at] = book; byId.set(book.id, book); return book;
  }

  function change(next, text = '') { const changed = status !== next || message !== text; status = next; message = text; if (changed) o.onChange(); }

  // ---- talking to the host
  async function login(pin, timeout) {
    const mine = epoch, reply = await call('POST', '/api/remote/login', { body: { pin }, timeout });
    if (mine !== epoch) throw new HostError('The connection was changed meanwhile.', 'failed');
    if (reply.status === 401) throw new HostError(reply.json?.error || 'That PIN did not match the PIN shown on the host computer.', 'rejected', 401);
    if (reply.status === 403) throw new HostError(reply.json?.error || 'Sharing is turned off on the host computer.', 'off', 403);
    if (reply.status === 429) throw new HostError(reply.json?.error || 'Too many wrong PINs were tried on the host computer. Try again in a few minutes.', 'failed', 429);
    if (reply.status !== 200) throw new HostError('The host refused the connection (' + reply.status + ').', 'failed', reply.status);
    const cookie = [].concat(reply.headers['set-cookie'] || []).map(item => /^leaf_session=([^;]+)/.exec(item)?.[1]).find(Boolean);
    if (!cookie) throw new HostError('The host did not start a session.', 'failed');
    session = decodeURIComponent(cookie);
  }
  async function authorised(method, pathname, options) {   // one request; a session the host forgot (it was restarted) is made again with the saved PIN, once
    let reply = await call(method, pathname, options);
    if (reply.status === 401 && saved) { const pin = o.unseal(saved.pin); if (!pin) throw new HostError('The saved PIN cannot be read any more.', 'rejected'); await login(pin); reply = await call(method, pathname, options); }
    return reply;
  }
  async function ping() {
    const reply = await authorised('GET', '/api/remote/ping');
    if (reply.status === 404) return { revision: null };   // a host from before this check: the list is simply fetched now and then
    if (reply.status !== 200 || !reply.json) throw new HostError('The host did not answer properly (' + reply.status + ').', 'failed', reply.status);
    hostHearts = reply.json.profileFavorites === true;
    return { revision: reply.json.revision ?? null, name: reply.json.name };
  }
  async function refresh() {
    const mine = epoch; let seen = null, named = ''; try { const answer = await ping(); seen = answer.revision; named = String(answer.name || ''); } catch (error) { if (error.kind !== 'failed') throw error; }
    const reply = await authorised('GET', '/api/state', { timeout: STATE_TIMEOUT_MS, deadline: 5 * 60 * 1000 });
    if (mine !== epoch) throw new HostError('The connection was changed meanwhile.', 'failed');
    if (reply.status !== 200 || !reply.json || !Array.isArray(reply.json.books)) throw new HostError('The host could not send its library (' + reply.status + ').', 'failed', reply.status);
    hostName = (named || String(reply.json.libraryName || '')).slice(0, 80) || hostName;
    setBooks(reply.json.books); dropPreview(); roots = hostRoots(reply.json); revision = seen; lastFull = o.now(); remember(reply.json.books, reply.buffer); return books.length;
  }

  // The list as the host sent it, kept on disk (host-snapshot.cjs) without what is the host's own (its paths): the next start shows the host's books from it while the connection is being made.
  function remember(list, raw) {
    if (!saved || !Array.isArray(list)) return; let digest = ''; try { if (raw && raw.length) digest = saved.url + '|' + hostName + '|' + crypto.createHash('sha1').update(raw).digest('hex'); } catch {} if (digest && digest === keptDigest) return; keptDigest = digest;   // (2.0: a list that is the one already on the disk, byte for byte, is not written again)
    try { o.saveSnapshot({ url: saved.url, name: hostName, digest, books: list.slice(0, MAX_BOOKS).filter(item => item && typeof item === 'object').map(item => { const copy = { ...item }; for (const key of PRIVATE_FIELDS) if (key !== 'folder') delete copy[key]; return copy; }) }); } catch {}   /* (the folder is a name to show, not a place: it is kept) */
  }
  // At a start: the books of the last list, until the connection is made (then the host's own list replaces them) or fails (then they go).
  function dropPreview() { if (previewTimer) { o.clearTimer(previewTimer); previewTimer = null; } const had = previewBooks.length > 0; previewBooks = []; return had; }
  function armPreview() { if (previewTimer || !previewBooks.length || status !== 'connecting' || session) return; previewTimer = o.setTimer(() => { previewTimer = null; if (status === 'connecting' && !session && dropPreview()) { try { o.onChange(); } catch {} } }, PREVIEW_MS); previewTimer?.unref?.(); }   // (2.0: the time a host has to let the person in counts from the first attempt, which may be held back until the window has its page)
  function loadPreview() {
    const mine = epoch, url = saved?.url; if (!url) return;
    return Promise.resolve().then(() => o.loadSnapshot()).then(snapshot => {
      if (mine !== epoch || !saved || saved.url !== url || status !== 'connecting' || !snapshot || snapshot.url !== url || !Array.isArray(snapshot.books)) return;
      if (typeof snapshot.digest === 'string' && !keptDigest) keptDigest = snapshot.digest; const next = []; for (const item of snapshot.books.slice(0, MAX_BOOKS)) if (item && typeof item === 'object' && typeof item.id === 'string' && ID.test(item.id)) next.push(clientBook(item));
      if (!next.length) return; previewBooks = next; try { o.onChange(); } catch {}
      if (attemptStarted) armPreview();   /* (1.9.78: a host that has not even let the person in after this long is most likely away: its books go from the list at once, not when the attempt gives up) */
    }).catch(() => {});
  }

  // ---- keeping the connection
  function stopTimer() { if (timer) { o.clearTimer(timer); timer = null; } }
  function schedule(delay) { stopTimer(); if (running) timer = o.setTimer(() => { timer = null; tick(); }, delay); if (timer?.unref) timer.unref(); }
  function goOffline(error) {
    session = ''; books = []; dropPreview(); roots = []; byId = new Map(); revision = null; keptDigest = ''; try { o.clearSnapshot(); } catch {}   /* (the books noted by noteHidden are kept over a lost connection: a book that is open is asked for again when the host is back) (1.9.81: the last run ended without the host: the next start does not show its books, the list is kept again at the next connection) */
    if (error?.kind === 'rejected') { change('rejected', error.message); stopTimer(); return; }   // the PIN changed: asking again would only be refused; the person decides
    if (status === 'connected') retries = 0;   // the connection has just been lost: the first retry is soon
    change(error?.kind === 'blocked' ? 'blocked' : 'offline', error?.message || ''); schedule(RETRY_STEPS[Math.min(retries, RETRY_STEPS.length - 1)]); retries++;
  }
  async function attempt() {   // from "saved" to "connected"
    const mine = epoch;
    try {
      const blocked = await o.allowHost(saved.url); if (blocked) throw new HostError(blocked, 'blocked');
      const pin = o.unseal(saved.pin); if (!pin) throw new HostError('The saved PIN cannot be read any more. Disconnect and connect again.', 'rejected');
      await login(pin, status === 'connecting' ? FIRST_LOGIN_MS : undefined); await refresh();
      if (mine !== epoch || !saved) return;
      failures = 0; retries = 0; if (saved.name !== hostName && hostName) { saved.name = hostName; o.persist(); } saved.lastConnected = o.now(); o.persist(); change('connected', ''); schedule(POLL_MS); try { o.onConnected(); } catch {}
    } catch (error) { if (mine !== epoch || !saved) return; goOffline(failure(error)); }
  }
  async function tick() {
    if (!running || !saved || busy || connecting) return;
    const work = (async () => {
      if (status === 'connected') {
        const mine = epoch;
        try {
          const { revision: now } = await ping();
          if (mine !== epoch || !saved) return;
          if ((now === null || now !== revision) && o.now() - lastFull >= REFRESH_MIN_MS) { await refresh(); if (mine === epoch && saved) o.onChange(); }
          if (mine !== epoch || !saved) return;
          failures = 0; schedule(POLL_MS);   // (only a whole round of ping and list counts as well)
          try { o.onTick(); } catch {}   // (each round, whether the list changed or not: a downloaded copy is kept in step with the host's book, whose page can move without the list changing)
        } catch (error) {
          if (mine !== epoch || !saved) return;
          const known = failure(error);
          if (known.kind === 'rejected') goOffline(known); else if (++failures >= 2) goOffline(known); else schedule(1500);
        }
      } else if (status !== 'rejected') await attempt();
    })().finally(() => { busy = null; });
    busy = work; await work;
  }

  // ---- what the rest of the app uses
  const api = {
    normalizeUrl, normalizePin, HostError,
    restore(value) {   // what was saved with the library
      saved = null; status = 'none'; message = '';
      if (value && typeof value === 'object' && typeof value.url === 'string' && typeof value.pin === 'string' && savedUrl(value.url)) saved = { url: savedUrl(value.url), name: String(value.name || '').slice(0, 80), pin: value.pin, lastConnected: Number(value.lastConnected) || 0 };
    },
    persisted() { return saved && saved.pin ? { url: saved.url, name: saved.name, pin: saved.pin, lastConnected: saved.lastConnected } : null; },
    start() { running = true; if (saved && status !== 'connected') { change('connecting', ''); attemptStarted = false; previewLoading = loadPreview() || null; if (!o.holdFirst) { attemptStarted = true; schedule(0); } else { const mine = epoch; Promise.resolve().then(() => o.holdFirst()).catch(() => {}).then(() => { if (mine === epoch && running && saved && status === 'connecting' && !timer && !busy && !connecting) { attemptStarted = true; armPreview(); schedule(0); } }); } } },   /* (2.0: holdFirst lets the window load its page before the host's list, megabytes of it, is fetched and read on the same thread) */ previewSettled(ms = 1500) { if (!previewLoading) return Promise.resolve(); return Promise.race([previewLoading.catch(() => {}), new Promise(resolve => { const wait = setTimeout(resolve, ms); wait.unref?.(); })]); },   // (the books of the last list are read from the disk at a start: the page's first question waits this long for them, so that it draws the library once and not twice)
    stop() { running = false; stopTimer(); },
    tickNow() { return tick(); },   // (for tests: one pass of the keep-alive loop, now)
    destroy() { running = false; stopTimer(); for (const agent of Object.values(agents)) agent.destroy(); },
    nudge() { if (running && saved && (status === 'offline' || status === 'blocked')) { failures = 0; retries = 0; schedule(0); } },   // the computer woke up or the network changed
    async connect(address, pin) {
      if (saved) throw new Error('This computer is connected to ' + (saved.name || saved.url) + '. Disconnect from it first, then connect to another library.');
      if (connecting) throw new Error('A connection is already being made.');
      const url = normalizeUrl(address); if (!url) throw new Error('Enter the address of the other computer, for example 192.168.1.20 or 203.0.113.4:47281.');
      const clean = normalizePin(pin); if (!clean) throw new Error('Enter the PIN shown in Settings > Sharing on the other computer.');
      connecting = true; const mine = epoch;
      try {
        const blocked = await o.allowHost(url); if (blocked) throw new Error(blocked);
        saved = { url, name: '', pin: '', lastConnected: 0 }; session = '';
        try { await login(clean); await refresh(); if (mine !== epoch || !saved) throw new HostError('The connection was cancelled.', 'failed'); } catch (error) { if (mine === epoch) { saved = null; session = ''; books = []; roots = []; byId = new Map(); } const known = failure(error); if (mine !== epoch) throw new Error('The connection was cancelled.'); throw new Error(known.kind === 'unreachable' ? 'Leaf could not reach a library at ' + url + ' (' + known.message + '). Check the address, that sharing is on and the computer is awake' + (/^http:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url) ? '.' : ', and that its router forwards the port.') : known.message); }
        saved.name = hostName || new URL(url).host; saved.pin = o.seal(clean); saved.lastConnected = o.now();
        epoch++; failures = 0; running = true; connecting = false; change('connected', ''); o.persist(); schedule(POLL_MS); try { o.onConnected(); } catch {} return api.publicState();
      } finally { connecting = false; }
    },
    disconnect() {   // forgets the host, the PIN and its books
      epoch++; stopTimer(); saved = null; session = ''; books = []; dropPreview(); roots = []; byId = new Map(); hidden.clear(); revision = null; failures = 0; busy = null; message = ''; keptDigest = ''; try { o.clearSnapshot(); } catch {}
      status = 'none'; o.persist(); o.onChange();
      return api.publicState();
    },
    list() { return status === 'connected' ? books : []; },
    // The books the window shows: the host's list while connected; while the first connection of a start is still being made, the books of the last list (their covers come from the disk; nothing else of them works until it is made).
    shown() { return status === 'connected' ? books : status === 'connecting' ? previewBooks : []; },
    roots() { return status === 'connected' ? roots.slice() : []; },   // (the names of the host's library folders)
    hasBook(id) { return status === 'connected' && typeof id === 'string' && (byId.has(id) || hidden.has(id)); },
    // (2.0.4) A book of the host that its list leaves out (the book a colored copy was made from: the copy stands in for it), which the reader may open all the same once the host has named it.
    noteHidden(hostBook) { if (status !== 'connected' || !hostBook || typeof hostBook.id !== 'string' || !ID.test(hostBook.id)) return null; const book = byId.get('h' + hostBook.id) || clientBook(hostBook); if (!byId.has(book.id)) { if (hidden.size >= 200) hidden.delete(hidden.keys().next().value); hidden.set(book.id, book); } return book; },
    hostIdOf(id) { return CLIENT_ID.test(String(id)) ? String(id).slice(1) : null; },
    // The host is not allowed any more (allowHost says so; since 1.9.23 only a Leaf started with LEAF_LOCAL_ONLY=1 refuses hosts outside the home network): it is let go (its books are hidden) and the saved connection waits until it is allowed again.
    async recheck() {
      if (!saved || connecting) return; const blocked = await o.allowHost(saved.url);
      if (blocked && saved && status !== 'blocked') { epoch++; goOffline(new HostError(blocked, 'blocked')); }
    },
    // Bytes to the host and bytes back (a page to be coloured, its painting; 1.8.84): { status, headers, buffer, json } — `body` a Buffer sent as `contentType`, or null.
    async bytesCall(method, hostPath, body, contentType, { timeout = 30000, deadline = 3 * 60 * 1000, maxBytes = 64 * 1024 * 1024 } = {}) {
      const reply = await tryHost(() => authorised(method, hostPath, { body: body || null, headers: { Accept: '*/*', ...(body ? { 'Content-Type': contentType || 'application/octet-stream' } : {}) }, timeout, deadline, maxBytes }));
      return { status: reply.status, headers: reply.headers, buffer: reply.buffer, json: reply.json };
    },
    // A plain call to the host's own API as this computer's profile (the profiles of the two computers are matched with it): { status, json }.
    async profileCall(method, hostPath, body, headers) { const reply = await tryHost(() => authorised(method, hostPath, { body: body === undefined ? null : body, ...(headers ? { headers } : {}) })); return { status: reply.status, json: reply.json }; },
    // The host keeps a heart for each profile of this computer (and tells this computer the heart of its profile): a heart given here is kept there.
    supportsFavorites() { return hostHearts === true; },
    // "Scan library" on this computer also has the host scan its own folders for new books (only the host can read them), then takes the host's new list. The answer is { ok, books, added } or { ok: false, kind, error };
    // it never throws, so the scan of this computer's own folders, which goes on at the same time, is not held up by it.
    async scan() {
      if (status !== 'connected') return { ok: false, kind: 'none', error: 'This computer is not connected to it right now.' };
      const before = new Set(books.map(book => book.id));
      try {
        const reply = await tryHost(() => authorised('POST', '/api/scan', { body: {}, timeout: SCAN_TIMEOUT_MS, deadline: SCAN_TIMEOUT_MS, maxBytes: 64 * 1024 * 1024 }));
        if (reply.status === 403 || reply.status === 404 || reply.status === 405) return { ok: false, kind: 'old', error: 'It needs a newer Leaf before it can be scanned from here.' };
        if (reply.status !== 200) return { ok: false, kind: 'failed', error: 'It could not scan its library (' + reply.status + ').' };
        const count = await api.refresh();
        if (status !== 'connected') return { ok: false, kind: 'offline', error: 'The connection to it was lost.' };
        return { ok: true, books: count, added: books.filter(book => !before.has(book.id)).length };
      } catch (error) { const known = failure(error); return { ok: false, kind: known.kind, error: known.message }; }
    },
    clientBook, noteBook, refresh: async () => { if (status !== 'connected') return 0; const count = await refresh(); o.onChange(); return count; },
    publicState() { return { saved: !!saved && !connecting, status, name: saved?.name || '', url: saved?.url || '', message, books: status === 'connected' ? books.length : 0, lastConnected: saved?.lastConnected || 0 }; },
    isFavoriteChanged() { if (status === 'connected' && hostHearts !== true) { books = books.map(book => ({ ...book, favorite: !!o.isFavorite(book.hostId) })); byId = new Map(books.map(book => [book.id, book])); } },

    // ---- the proxy: what the page asks this computer for about a host book is asked of the host (the page never talks to the host itself, and never sees its PIN or session)
    // A JSON answer about one book (after open, progress, layout...): { status, json } with the book turned into this computer's form.
    // One cover of the host as bytes (kept on this computer by host-covers.cjs): { status, headers, buffer }. A cover larger than 9 MB is refused.
    async coverBytes(hostPath) {
      const reply = await tryHost(() => authorised('GET', hostPath, { headers: { Accept: 'image/*' }, timeout: 30000, deadline: 60000, maxBytes: 9 * 1024 * 1024 }));
      return { status: reply.status, headers: reply.headers, buffer: reply.buffer };
    },
    async bookCall(method, hostPath, body) {
      const reply = await tryHost(() => authorised(method, hostPath, { body: body === undefined ? null : body }));
      const answer = reply.json, named = answer && typeof answer === 'object' && ID.test(String(answer.id)), whole = named && (typeof answer.format === 'string' || typeof answer.title === 'string');
      if (whole) return { status: reply.status, json: noteBook(answer) || clientBook(answer) };
      if (named) {   // a short answer about a book ({ id, readSeconds }): only what it says is kept, the rest of the cached book stays as it was
        const cached = byId.get('h' + answer.id); if (cached && Number.isFinite(Number(answer.readSeconds))) cached.readSeconds = Number(answer.readSeconds);
        return { status: reply.status, json: { ...answer, id: 'h' + answer.id } };
      }
      return { status: reply.status, json: answer };
    },
    // Streams the host's answer (a book file with its byte ranges, a cover) to the page's response.
    async pipe(req, res, hostPath, { revalidate = false } = {}) {
      let outgoing = null;
      const send = () => new Promise((resolve, reject) => {
        const forward = {}; for (const name of ['range', 'if-range', 'if-none-match', 'if-modified-since', 'accept']) if (req.headers[name]) forward[name] = req.headers[name];
        outgoing = open('GET', hostPath, { headers: forward, timeout: STATE_TIMEOUT_MS }); outgoing.on('error', error => reject(failure(error))); outgoing.on('response', resolve); outgoing.end();
      });
      res.on('close', () => { if (outgoing && !res.writableFinished) outgoing.destroy(); });   // the page gave up before the host answered: do not hold the connection
      let reply = await tryHost(() => send());
      if (reply.statusCode === 401 && saved) { reply.resume(); const pin = o.unseal(saved.pin); if (pin) { await tryHost(() => login(pin)); reply = await tryHost(() => send()); } }
      res.statusCode = reply.statusCode;
      for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control', 'content-disposition']) if (reply.headers[name]) res.setHeader(name, reply.headers[name]);
      if (revalidate) res.setHeader('cache-control', 'no-cache');
      reply.on('error', () => res.destroy()); res.on('close', () => reply.destroy()); reply.pipe(res);
    },
    // Saves the host's answer (a book file) to a file of this computer, a chunk at a time; returns the bytes written. A file that is not whole (the host cut the connection) is an error, and what was written is not kept.
    // (`signal`, 1.9.16: Download all books can stop the book in hand at once: the answer is let go, what was written is taken away, and the error is the kind 'cancelled', not "cannot be reached")
    async downloadTo(hostPath, filePath, { onProgress = () => {}, expected = 0, signal = null } = {}) {
      const stopped = () => Object.assign(new Error('The download was stopped.'), { name: 'AbortError', kind: 'cancelled' });
      if (signal && signal.aborted) throw stopped();
      let outgoingNow = null, replyNow = null; const onAbort = () => { try { (replyNow || outgoingNow)?.destroy(); } catch {} }; if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const send = () => new Promise((resolve, reject) => { const outgoing = open('GET', hostPath, { headers: { Accept: '*/*' }, timeout: STATE_TIMEOUT_MS }); outgoingNow = outgoing; outgoing.on('error', error => reject(failure(error))); outgoing.on('response', resolve); outgoing.end(); });
      try {
        let reply = await tryHost(() => send()); replyNow = reply;
        if (reply.statusCode === 401 && saved) { reply.resume(); const pin = o.unseal(saved.pin); if (pin) { await tryHost(() => login(pin)); reply = await tryHost(() => send()); replyNow = reply; } }
        if (signal && signal.aborted) { reply.destroy(); throw stopped(); }
        if (reply.statusCode !== 200) { reply.resume(); throw new HostError(reply.statusCode === 404 || reply.statusCode === 410 ? 'The host no longer has this book file.' : 'The host did not send the book (' + reply.statusCode + ').', 'failed', reply.statusCode); }
        const total = Number(reply.headers['content-length']) || expected || 0; let received = 0;
        let handle; try { handle = await fs.promises.open(filePath, 'wx'); } catch (error) { reply.destroy(); throw failure(error); }   // (a file that is there is never touched, and not removed either; the answer does not flow until something listens to it)
        reply.on('data', chunk => { received += chunk.length; if (total && received > total) { reply.destroy(new HostError('The host sent more than it said it would (' + received + ' of ' + total + ' bytes).', 'failed')); return; } try { onProgress(received, total); } catch {} });
        const out = handle.createWriteStream();
        try { await pipeline(reply, out); }
        catch (error) { reply.destroy(); await fs.promises.rm(filePath, { force: true }).catch(() => {}); if (signal && signal.aborted) throw stopped(); throw failure(error?.code === 'ERR_STREAM_PREMATURE_CLOSE' || error?.code === 'ECONNRESET' ? Object.assign(new Error('The connection to the host was cut.'), { code: 'ECONNRESET' }) : error); }
        if (total && received !== total) { await fs.promises.rm(filePath, { force: true }).catch(() => {}); throw new HostError('The download stopped early (' + received + ' of ' + total + ' bytes).', 'failed'); }
        return received;
      } catch (error) { if (signal && signal.aborted && error?.kind !== 'cancelled') throw stopped(); throw error; }
      finally { if (signal) signal.removeEventListener('abort', onAbort); }
    },
    // Sends the page's request body (a marked up copy) on to the host without keeping it in memory; the answer is { status, json }.
    async upload(req, hostPath, contentType) {
      await tryHost(() => ping());   // sees to the session first: a body that is already on its way cannot be sent twice
      return tryHost(() => new Promise((resolve, reject) => {
        const length = req.headers['content-length'], outgoing = open('POST', hostPath, { headers: { 'Content-Type': contentType, ...(length ? { 'Content-Length': length } : {}) }, timeout: 10 * 60 * 1000 });
        outgoing.on('error', error => reject(failure(error)));
        outgoing.on('response', res => { const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {} resolve({ status: res.statusCode, json }); }); res.on('error', error => reject(failure(error))); });
        req.on('error', () => outgoing.destroy()); req.pipe(outgoing);
      }));
    },
    // Sends a file of this computer (the pen copy of a downloaded book) to the host, a chunk at a time; the answer is { status, json }.
    async uploadFile(filePath, hostPath, contentType) {
      const { size } = await fs.promises.stat(filePath);
      await tryHost(() => ping());
      return tryHost(() => new Promise((resolve, reject) => {
        const outgoing = open('POST', hostPath, { headers: { 'Content-Type': contentType, 'Content-Length': size }, timeout: 10 * 60 * 1000 }), input = fs.createReadStream(filePath);
        outgoing.on('error', error => { input.destroy(); reject(failure(error)); });
        outgoing.on('response', res => { const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {} resolve({ status: res.statusCode, json }); }); res.on('error', error => reject(failure(error))); });
        input.on('error', error => { outgoing.destroy(); reject(failure(error)); }); input.pipe(outgoing);
      }));
    },
  };
  // A host that cannot be reached while a book is being asked for counts toward going offline (two in a row, or one the next check confirms).
  async function tryHost(work) {
    try { return await work(); }
    catch (error) {
      const known = failure(error);
      if (known.kind === 'unreachable' && status === 'connected' && running) { failures++; if (failures >= 2) goOffline(known); else schedule(1000); }
      throw known;
    }
  }
  return api;
}

module.exports = { create, cleanFolder, hostRoots, normalizeUrl, normalizePin, HostError, POLL_MS, REFRESH_MIN_MS, RETRY_STEPS, DEFAULT_PORT };
