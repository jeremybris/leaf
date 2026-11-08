// Cover art looked for apart from the catalogues: Apple's artwork search, a DuckDuckGo image search, and
// AudiobookCovers. Each gives candidate image addresses, best first; the matcher downloads the first that is an image.
const { fetchText, fetchJson, fetchJsonOnce, firstMatch, allMatches } = require('./http.cjs');
const { cleanTitle, similarity } = require('./text.cjs');

const encode = encodeURIComponent;
const bigArtwork = url => String(url || '').replace(/\/\d+x\d+(bb|-\d+)?\.(jpg|png|webp)$/i, '/1200x1200bb.$2');

// Apple's artwork for the title (the audiobooks' for an audiobook, the ebooks' for the rest: Apple's search allows only some twenty-five requests a minute, and AudiobookCovers is the audiobook source that comes next), only where the result's title reads as the book's.
async function appleArtwork(ctx) {
  const out = [];
  for (const [media, entity] of ctx.kind === 'audiobook' ? [['audiobook', 'audiobook']] : [['ebook', 'ebook']]) {
    if (out.length) break;
    const data = await fetchJsonOnce('https://itunes.apple.com/search?term=' + encode([cleanTitle(ctx.title), ctx.author].filter(Boolean).join(' ')) + '&media=' + media + '&entity=' + entity + '&limit=6', { signal: ctx.signal }).catch(() => null);   // (the same address as the details search of Apple Books: asked once when the title and author are the same)
    for (const item of data?.results || []) { const name = item.trackName || item.collectionName || ''; if (similarity(cleanTitle(name), cleanTitle(ctx.title)) >= 0.8 && (item.artworkUrl100 || item.artworkUrl60)) out.push({ url: bigArtwork(item.artworkUrl100 || item.artworkUrl60), source: 'Apple Books' }); }
  }
  return out;
}

// DuckDuckGo's image search needs a token from its page before it answers; portrait images of some size are kept.
async function duckDuckGoImages(ctx) {
  const terms = [cleanTitle(ctx.title), ctx.author, ctx.kind === 'comic' ? 'comic cover' : 'book cover'].filter(Boolean).join(' ');
  const page = await fetchText('https://duckduckgo.com/?q=' + encode(terms) + '&iax=images&ia=images', { browser: true, signal: ctx.signal });
  const token = page.match(/vqd=["']?([\d-]+)/)?.[1] || page.match(/vqd=([\d-]+)/)?.[1];
  if (!token) return [];
  const data = await fetchJson('https://duckduckgo.com/i.js?l=us-en&o=json&q=' + encode(terms) + '&vqd=' + encode(token) + '&f=,,,,,&p=1', { browser: true, headers: { Referer: 'https://duckduckgo.com/', 'x-requested-with': 'XMLHttpRequest', 'x-vqd-4': token }, signal: ctx.signal });
  return (data?.results || []).filter(item => item.image && Number(item.height) > Number(item.width) && Number(item.width) >= 250).slice(0, 5).map(item => ({ url: item.image, source: 'DuckDuckGo', title: item.title || '' }));
}

// AudiobookCovers lists uploaded covers for a search; the pictures on its results page, in order.
async function audiobookCovers(ctx) {
  const html = await fetchText('https://www.audiobookcovers.com/search?q=' + encode([cleanTitle(ctx.title), ctx.author].filter(Boolean).join(' ')), { browser: true, signal: ctx.signal });
  const images = allMatches(html, /<img[^>]+(?:data-src|src)="(https:\/\/[^"]+\.(?:jpe?g|png|webp)[^"]*)"/gi).filter(url => !/logo|icon|avatar|placeholder/i.test(url));
  return [...new Set(images)].slice(0, 5).map(url => ({ url, source: 'AudiobookCovers' }));
}

// Every cover the extra sources suggest, in the order they are tried.
async function extraCovers(ctx) {
  const found = [];
  for (const source of [appleArtwork, audiobookCovers, duckDuckGoImages]) {
    if (ctx.signal?.aborted) break;
    try { found.push(...await source(ctx)); } catch {}
    if (found.length >= 3) break;
  }
  return found;
}

module.exports = { appleArtwork, duckDuckGoImages, audiobookCovers, extraCovers, bigArtwork };
