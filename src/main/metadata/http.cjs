// Fetching for the metadata providers: every request has a time limit, requests to one site are spaced out,
// pages are asked for the way a browser would ask (several catalogues answer plain clients with an error page),
// and the pieces of a page the providers read (JSON-LD, a framework's embedded state) are picked out here.
const { htmlToText, decodeEntities } = require('./text.cjs');

const BROWSER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36';
const APP_AGENT = 'LeafBookLibrary/1.0 (+https://github.com/leaf-book-library)';
const DEFAULT_TIMEOUT = 9000;
// Fewest milliseconds between two requests to the same host.
const HOST_SPACING = { 'www.amazon.com': 2500, 'www.goodreads.com': 1200, 'www.kobo.com': 1500, 'libro.fm': 1200, 'duckduckgo.com': 1200, 'openlibrary.org': 400, 'www.googleapis.com': 250, 'itunes.apple.com': 2200, 'api.audible.com': 500, 'api.audnex.us': 400, 'comicvine.gamespot.com': 1100, 'api.hardcover.app': 600, 'graphql.anilist.co': 800, 'ranobedb.org': 500, 'www.audiobookcovers.com': 1000 };
const lastRequest = new Map();
let spacingOverride = null;
// For tests: other gaps between requests ({ host: ms, '*': ms for the hosts not named }), or null for the real ones.
function setSpacing(gaps) { spacingOverride = gaps || null; }
const gapFor = host => (spacingOverride ? (host in spacingOverride ? spacingOverride[host] : spacingOverride['*'] ?? baseGap(host)) : baseGap(host));
// (Every Amazon site is asked as slowly as the first.)
const baseGap = host => HOST_SPACING[host] || (/(^|\.)amazon\./.test(host) ? HOST_SPACING['www.amazon.com'] : 300);
// The sites that are slow to ask: the shops (a request every second or two at most) and Apple's search (about twenty requests a minute). The sources that ask them are looked in at the later look of a book, the others at the first (see index.cjs).
const isLaterHost = host => host === 'itunes.apple.com' || host === 'www.goodreads.com' || host === 'www.kobo.com' || host === 'libro.fm' || /(^|\.)amazon\./.test(host);
// A host that answered "slow down" (a 429, 403 or 503 with a Retry-After) is not asked again until the time it named has passed. Waiting longer than PATIENCE_MS is not worth a book's turn: the request fails at once (HostBusyError).
const hostPausedUntil = new Map(), PATIENCE_MS = 15000, MAX_PAUSE_MS = 120000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let fetchImplementation = (...args) => globalThis.fetch(...args);
// Tests put a fake fetch here.
function setFetch(implementation) { fetchImplementation = implementation || ((...args) => globalThis.fetch(...args)); lastRequest.clear(); hostPausedUntil.clear(); memo.clear(); }

// How far ahead the busiest host's queue reaches, in milliseconds: the time a request made now would wait for its turn. The matcher starts no new book while that is long.
// (A host paused for longer than a request waits is not a queue: the books go on without it, see HostBusyError.)
function backlogMs(include = () => true) {
  const now = Date.now(); let worst = 0;
  for (const [host, last] of lastRequest) {
    if (!include(host)) continue; const paused = (hostPausedUntil.get(host) || 0) - now; worst = Math.max(worst, last - now, paused > 0 && paused <= PATIENCE_MS ? paused : 0); }
  return Math.max(0, worst);
}
function pauseHost(host, ms) {
  const until = Date.now() + Math.min(Math.max(ms, 0), MAX_PAUSE_MS);
  if (until > (hostPausedUntil.get(host) || 0)) hostPausedUntil.set(host, until);
}
// Retry-After as seconds ("20", or a date), or null.
function retryAfterSeconds(response) {
  const value = String(response.headers?.get?.('retry-after') || '').trim(); if (!value) return null;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  const when = Date.parse(value); return Number.isFinite(when) ? Math.max(0, (when - Date.now()) / 1000) : null;
}

async function spaced(url) {
  let host = '';
  try { host = new URL(url).host; } catch { return; }
  const gap = gapFor(host), now = Date.now(), paused = (hostPausedUntil.get(host) || 0) - now;
  if (paused > PATIENCE_MS) throw new HostBusyError(host, paused);
  const last = lastRequest.get(host) || 0, wait = Math.max(last + gap, hostPausedUntil.get(host) || 0) - now;
  lastRequest.set(host, Math.max(now, last + gap, hostPausedUntil.get(host) || 0));
  if (wait > 0) await sleep(wait);
  // A pause that began while this request waited for its turn: the turn is taken again, after the pause, one gap after the last.
  for (let round = 0; round < 4; round++) {
    const until = hostPausedUntil.get(host) || 0, left = until - Date.now(); if (left <= 0) break;
    if (left > PATIENCE_MS) throw new HostBusyError(host, left);
    const slot = Math.max(until, (lastRequest.get(host) || 0) + gap); lastRequest.set(host, slot); await sleep(slot - Date.now());
  }
}

// An address with the key taken out: the catalogues that take a key in the address (Google, ComicVine) must not put it into a message or a log.
const withoutKeys = url => String(url).replace(/([?&](?:key|api_key|apikey|ttbkey|access_token)=)[^&#]*/gi, '$1[key]');
class HttpError extends Error { constructor(status, url) { super('HTTP ' + status + ' from ' + withoutKeys(url)); this.status = status; this.url = withoutKeys(url); this.body = ''; this.retryAfter = undefined; } }
// The site did not give the page: it asked for a robot check or a challenge (a good status is no sign that a page came).
class BlockedError extends HttpError { constructor(message, status, url) { super(status || 0, url || ''); this.message = message; this.blocked = true; } }
// The host asked for a pause that is longer than a request is worth waiting for.
class HostBusyError extends Error { constructor(host, ms) { super(host + ' asked not to be sent anything for ' + Math.ceil(ms / 1000) + ' more seconds'); this.kind = 'busy'; this.status = 0; this.retryAfter = ms / 1000; } }

// Fetches `url` and returns the response; `browser` sends browser headers, `json` asks for JSON.
async function request(url, { method = 'GET', headers = {}, body, timeout = DEFAULT_TIMEOUT, browser = false, json = false, signal } = {}) {
  await spaced(url);
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
  const stop = () => controller.abort();
  signal?.addEventListener('abort', stop, { once: true });
  const sent = { 'User-Agent': browser ? BROWSER_AGENT : APP_AGENT, Accept: json ? 'application/json' : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9', ...headers };
  if (browser) Object.assign(sent, { 'Upgrade-Insecure-Requests': '1', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none', 'Cache-Control': 'no-cache' });
  try {
    const response = await fetchImplementation(url, { method, headers: sent, body, signal: controller.signal, redirect: 'follow' });
    // A challenge page comes with a good status: the answer headers say so (AWS WAF, Cloudflare).
    const challenge = String(response.headers?.get?.('x-amzn-waf-action') || response.headers?.get?.('cf-mitigated') || '');
    if (/challenge|captcha|block/i.test(challenge)) throw new BlockedError('The site asked for a robot check (' + challenge.toLowerCase() + ').', response.status, url);
    if (!response.ok) {
      const failure = new HttpError(response.status, url);
      const slowDown = retryAfterSeconds(response);
      if (slowDown !== null && (response.status === 429 || response.status === 403 || response.status === 503)) { failure.retryAfter = slowDown; try { pauseHost(new URL(url).host, slowDown * 1000); } catch {} }
      // A JSON answer to a refused request says why it was refused (Google's does): kept for whoever asks.
      try { if (/json/i.test(String(response.headers?.get?.('content-type') || ''))) failure.body = String(await response.text()).slice(0, 8000); } catch {}
      throw failure;
    }
    return response;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}
async function fetchText(url, options = {}) { const response = await request(url, options); return await response.text(); }
async function fetchJson(url, options = {}) { const response = await request(url, { ...options, json: true }); return await response.json(); }
// The answer to an address that was asked a moment ago (a book's cover search asks Apple what its details search asked; Apple's search allows only some twenty-five requests a minute). An answer that failed is not kept.
const memo = new Map(), MEMO_TTL_MS = 10 * 60 * 1000, MEMO_LIMIT = 300;
function fetchJsonOnce(url, options = {}) {
  const kept = memo.get(url); if (kept && Date.now() - kept.at < MEMO_TTL_MS) return kept.promise;
  const promise = fetchJson(url, options); memo.set(url, { at: Date.now(), promise });
  while (memo.size > MEMO_LIMIT) memo.delete(memo.keys().next().value);
  promise.catch(() => { if (memo.get(url)?.promise === promise) memo.delete(url); });
  return promise;
}
const clearMemo = () => memo.clear();
// The bytes of an image, with its content type; null when the answer is not an image or too large.
async function fetchImage(url, { maxBytes = 6 * 1024 * 1024, ...options } = {}) {
  const response = await request(url, { ...options, browser: options.browser ?? true, headers: { Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8', ...(options.headers || {}) } });
  const type = String(response.headers.get('content-type') || '').toLowerCase();
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > maxBytes) return null;
  if (!type.startsWith('image/') && !looksLikeImage(bytes)) return null;
  return { bytes, type: type.startsWith('image/') ? type.split(';')[0] : sniffImageType(bytes) };
}
function sniffImageType(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  if (bytes.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return '';
}
const looksLikeImage = bytes => Boolean(sniffImageType(bytes));

// Every JSON-LD block on a page, parsed (bad blocks skipped), flattened through @graph.
function jsonLd(html) {
  const blocks = [];
  const pattern = /<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html))) {
    try { const parsed = JSON.parse(match[1].trim()); for (const item of Array.isArray(parsed) ? parsed : [parsed]) { if (item && Array.isArray(item['@graph'])) blocks.push(...item['@graph']); else if (item) blocks.push(item); } } catch {}
  }
  return blocks;
}
// The JSON a page framework embeds for its scripts (`<script id="__NEXT_DATA__">`), or null.
function embeddedJson(html, id) {
  const pattern = new RegExp('<script[^>]*id\\s*=\\s*["\']' + id + '["\'][^>]*>([\\s\\S]*?)<\\/script>', 'i');
  const match = pattern.exec(html);
  if (!match) return null;
  try { return JSON.parse(match[1].trim()); } catch { return null; }
}
// The content of a <meta> tag by property or name.
function metaContent(html, key) {
  const pattern = new RegExp('<meta[^>]+(?:property|name)\\s*=\\s*["\']' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'][^>]*>', 'i');
  const tag = pattern.exec(html);
  if (!tag) return '';
  const content = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
  return decodeEntities(content ? (content[1] ?? content[2] ?? '') : '').trim();
}
// The first match's capture, decoded and trimmed, or ''.
function firstMatch(html, pattern, group = 1) { const match = pattern.exec(html); return match ? htmlToText(match[group] || '') : ''; }
// Every match's capture.
function allMatches(html, pattern, group = 1) { const out = []; let match; const flagged = pattern.global ? pattern : new RegExp(pattern.source, pattern.flags + 'g'); while ((match = flagged.exec(html))) out.push(match[group] || ''); return out; }

module.exports = { request, fetchText, fetchJson, fetchJsonOnce, clearMemo, fetchImage, jsonLd, embeddedJson, metaContent, firstMatch, allMatches, setFetch, setSpacing, isLaterHost, hostGap: baseGap, backlogMs, pauseHost, HttpError, BlockedError, HostBusyError, sleep, BROWSER_AGENT, APP_AGENT, sniffImageType };
