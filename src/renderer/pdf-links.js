// PDFs whose links all lead to the same place (1.9.14). A conversion that lost the destinations of its links (an ebook turned into a PDF by Calibre: "100 Interactive Riddles and Brain Teasers" has 732 links,
// 709 of them inside the book ("Give me a clue", "Answer", "Go to the Next Riddle") and every one of those points at the second page, as does every entry of its bookmarks) leaves the book's own words to say where a link goes: the clue of
// riddle 39 is the page that begins "39." and "Clue:", the answer the one that begins "39." and "Answer:", the next riddle the one that begins "40.". Pure functions over the pages' text (no DOM); the one
// async part, analyzeDocument, takes a pdf.js document. Nothing here touches a PDF whose links lead to many places.
export const PDF_LINKS_VERSION = 2;
// (MENDED_SHARE: a collapsed book is mended only when at least this share of its links - and, apart, of its bookmarks - can be told where to go by the words; a book whose links merely look alike is left to its PDF)
export const MIN_LINKS = 10, MIN_SHARE = 0.85, MIN_SOURCE_PAGES = 3, MIN_TEXTS = 3, MIN_OUTLINE = 8, MIN_TITLES = 5, MAX_PAGES = 4000, MAX_LINK_TEXTS = 400, MAX_OUTLINE = 3000, MENDED_SHARE = 0.6;

export const normalizeText = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[‘’“”'"`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const wordsIn = text => (normalizeText(text).match(/\p{L}{2,}/gu) || []).length;
const rectOf = rect => { const [a, b, c, d] = rect.map(Number); return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]; };

// ---- where a destination lies, and whether a book's links lead to one place
export function destinationKey(dest) {
  if (typeof dest === 'string') return 'n:' + dest;
  if (!Array.isArray(dest) || !dest.length) return '';
  const first = dest[0];
  return (first && typeof first === 'object' ? 'r' + first.num + '.' + first.gen : Number.isInteger(first) ? 'i' + first : '?') + '/' + (dest[1] && dest[1].name || '') + '/' + dest.slice(2, 5).map(value => (value === null || value === undefined ? '' : Math.round(Number(value) * 10) / 10)).join(',');
}
async function destinationPage(doc, dest) {
  const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(resolved) || !resolved.length) return 0;
  const first = resolved[0];
  return Number.isInteger(first) ? first + 1 : (await doc.getPageIndex(first)) + 1;
}
// links: [{page, target}] (the page a link sits on and where it leads: the key of its destination). A target that nearly all of them share, from several pages: { target, count, share }.
export function collapsedTarget(links) {
  if (!Array.isArray(links) || links.length < MIN_LINKS) return null;
  const tally = new Map();
  for (const link of links) { const entry = tally.get(link.target) || { count: 0, pages: new Set() }; entry.count++; entry.pages.add(link.page); tally.set(link.target, entry); }
  const [target, top] = [...tally.entries()].sort((a, b) => b[1].count - a[1].count)[0], share = top.count / links.length;
  return share >= MIN_SHARE && top.pages.size >= MIN_SOURCE_PAGES ? { target, count: top.count, share: Math.round(share * 100) / 100 } : null;
}
// rows: [{title, target}] of a book's bookmarks (target: the key of the destination): most of them lead to one place although their titles differ -> { target, count }.
export function outlineCollapsed(rows) {
  if (!Array.isArray(rows) || rows.length < MIN_OUTLINE) return null;
  const tally = new Map();
  for (const row of rows) tally.set(row.target, (tally.get(row.target) || 0) + 1);
  const [target, count] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
  return count / rows.length >= MIN_SHARE && new Set(rows.map(row => normalizeText(row.title))).size >= MIN_TITLES ? { target, count } : null;
}

// ---- the words of a page
// A pdf.js TextContent as plain items: the text, where it starts, how wide and tall it is (PDF units).
export function textItems(content) {
  return (content?.items || []).filter(item => typeof item.str === 'string' && item.str.trim()).map(item => ({
    str: item.str, x: Number(item.transform?.[4]) || 0, y: Number(item.transform?.[5]) || 0,
    width: Number(item.width) || 0, height: Number(item.height) || Math.hypot(Number(item.transform?.[0]) || 0, Number(item.transform?.[1]) || 0) || 10,
  }));
}
// The lines of a page, top to bottom: { y, text, items }.
export function textLines(items) {
  const lines = [];
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.find(found => Math.abs(found.y - item.y) <= Math.max(2, item.height * 0.4));
    if (line) line.items.push(item); else lines.push({ y: item.y, items: [item] });
  }
  for (const line of lines) { line.items.sort((a, b) => a.x - b.x); line.text = line.items.map(item => item.str).join(' ').replace(/\s+/g, ' ').trim(); }
  return lines.sort((a, b) => b.y - a.y);
}
// The words a link covers. An item may hold several links ("Give me a clue | Answer"): it is cut at its separators and each part is placed along the item in proportion to its letters.
const SEPARATOR = /\s*[|•·‖]\s*|\s+[/–—-]\s+|\s{2,}/;
function parts(item) {
  const out = []; let from = 0;
  for (const piece of item.str.split(SEPARATOR)) {
    const at = item.str.indexOf(piece, from); if (piece.trim()) out.push({ text: piece.trim(), from: at, to: at + piece.length }); from = at + piece.length;
  }
  return out.length ? out : [{ text: item.str.trim(), from: 0, to: item.str.length }];
}
export function linkText(rect, items) {
  const [x0, y0, x1, y1] = rectOf(rect), chosen = [];
  for (const item of items || []) {
    const left = item.x, right = item.x + item.width, bottom = item.y - item.height * 0.25, top = item.y + item.height * 0.85;
    const vertical = Math.min(y1, top) - Math.max(y0, bottom);
    if (vertical < 0.4 * Math.min(y1 - y0, top - bottom) || Math.min(x1, right) - Math.max(x0, left) <= 0) continue;
    const pieces = parts(item), length = Math.max(1, item.str.length);
    if (pieces.length === 1 || item.width <= 0) { chosen.push({ x: left, text: pieces.map(piece => piece.text).join(' ') }); continue; }
    const scored = pieces.map(piece => { const a = left + item.width * piece.from / length, b = left + item.width * piece.to / length, overlap = Math.min(x1, b) - Math.max(x0, a); return { piece, a, overlap: overlap / Math.max(1e-6, Math.min(b - a, x1 - x0)) }; });
    const best = Math.max(...scored.map(entry => entry.overlap));
    for (const entry of scored) if (entry.overlap > 0 && entry.overlap >= Math.max(0.5, best - 0.25)) chosen.push({ x: entry.a, text: entry.piece.text });
  }
  return chosen.sort((a, b) => a.x - b.x).map(entry => entry.text).join(' ').replace(/\s+/g, ' ').trim();
}

// ---- what a page is: the number it begins with and what kind of page it is (a riddle / a clue / an answer)
const KEYWORD = /^(clue|hint|answer|solution)s?\s*[:\-–—]/i;
// (the number is on the first line, or on the second after a label of its section: "#1-15" / "1. The Four Children")
export function pageSignature(lines) {
  const texts = (lines || []).slice(0, 4).map(line => line.text);
  for (let at = 0; at < Math.min(2, texts.length); at++) {
    const found = at === 0 ? /^(\d{1,4})\s*[.):\-]?\s*(.*)$/.exec(texts[at]) : /^(\d{1,4})\s*[.):\-]\s*(\S.*)$/.exec(texts[at]);
    if (!found) continue;
    const n = Number(found[1]), rest = found[2].trim();
    for (const text of [rest, texts[at + 1] || '', texts[at + 2] || '']) {
      const word = KEYWORD.exec(text);
      if (word) return { n, kind: /^(clue|hint)/i.test(word[1]) ? 'clue' : 'answer' };
    }
    return { n, kind: wordsIn(rest) >= 1 ? 'item' : null };
  }
  return null;
}
// pages: the lines of every page, page 1 first. -> {item, clue, answer: {number: page}, sigs: {page: [kind, number]}, headings: {words: page}, contents}
export function buildIndex(pages) {
  const seen = { item: new Map(), clue: new Map(), answer: new Map() }, sigs = {}, heads = new Map();
  let contents = null;
  pages.forEach((lines, at) => {
    const page = at + 1, listed = isListPage(lines), sig = listed ? null : pageSignature(lines), wordsOnPage = lines.slice(0, 8).reduce((sum, line) => sum + wordsIn(line.text), 0);
    if (sig && sig.kind) { seen[sig.kind].set(sig.n, (seen[sig.kind].get(sig.n) || []).concat({ page, words: wordsOnPage })); sigs[page] = [sig.kind, sig.n]; }
    const texts = lines.slice(0, 3).map(line => line.text || ''), one = normalizeText(texts[0]);
    if (!contents && /^(table of )?contents$/.test(one)) contents = page;
    if (listed) return;
    // a heading is the first line of a page (best), or one of the next two, alone or with its neighbour
    const own = new Set([one]), later = new Set([normalizeText(texts[1]), normalizeText(texts[2]), normalizeText(texts[0] + ' ' + (texts[1] || '')), normalizeText((texts[1] || '') + ' ' + (texts[2] || ''))]);
    for (const [keys, tier] of [[own, 0], [later, 1]]) for (const key of keys) {
      if (key.length < 3) continue;
      const entry = heads.get(key) || { 0: new Map(), 1: new Map() }; entry[tier].set(page, wordsOnPage); heads.set(key, entry);
    }
  });
  const index = { item: {}, clue: {}, answer: {}, sigs, headings: {}, contents };
  // (two pages with the same number and kind - a title page that begins with a number, the last page of a contents list that holds one entry, the page of the riddle itself: the one that lies between the pages of the
  // numbers around it, the book's order, and when several do, the one with the words of a page if it has twice the others')
  for (const kind of Object.keys(seen)) {
    const unique = new Map(), several = [];
    for (const [n, list] of seen[kind]) { if (list.length === 1) unique.set(n, list[0].page); else several.push([n, list]); }
    for (const [n, page] of unique) index[kind][n] = page;
    const around = (n, step) => { for (let k = n + step; k >= 0 && Math.abs(k - n) <= 25; k += step) if (unique.has(k)) return unique.get(k); return step < 0 ? 0 : Infinity; };
    for (const [n, list] of several) {
      const lo = around(n, -1), hi = around(n, 1), ranked = list.filter(entry => entry.page > lo && entry.page < hi).sort((a, b) => b.words - a.words);
      if (ranked.length && (ranked.length === 1 || ranked[0].words >= 2 * ranked[1].words)) index[kind][n] = ranked[0].page;
    }
  }
  // (the same for headings, with the words alone, and only for a heading that begins with a number: a line that is repeated on many pages ("Go Back") names no page)
  for (const [key, entry] of heads) {
    const ranked = [...(entry[0].size ? entry[0] : entry[1])].sort((a, b) => b[1] - a[1]);
    if (ranked.length === 1 || (/^\d/.test(key) && ranked[0][1] >= 2 * ranked[1][1])) index.headings[key] = ranked[0][0];
  }
  return index;
}
// A contents page, an index: most of its lines are entries ("38. How Many Times"), so none of them is the heading of the page.
const isListPage = lines => lines.filter(line => /^\d{1,4}\s*[.):]\s*\S/.test(line.text || '')).length >= 5;

// ---- what a link says
// text -> { to: 'item'|'clue'|'answer'|'contents'|'back'|'heading', step, key } | null
export function phraseOf(text) {
  const key = normalizeText(text);
  if (!key) return null;
  if (/\b(previous|prev)\b/.test(key)) return { to: 'item', step: -1 };
  if (/\bnext\b/.test(key)) return { to: 'item', step: 1 };
  if (/\b(clues?|hints?)\b/.test(key)) return { to: 'clue', step: 0 };
  if (/\b(answers?|solutions?)\b/.test(key)) return { to: 'answer', step: 0 };
  if (/\b(table of contents|contents)\b/.test(key)) return { to: 'contents' };
  if (/\b(back|return)\b/.test(key)) return /\b(riddle|puzzle|question|problem|teaser|exercise)s?\b/.test(key) ? { to: 'item', step: 0 } : { to: 'back' };
  return { to: 'heading', key };
}
// (a page without a number of its own that follows a riddle is the rest of that riddle)
const signatureAt = (index, page) => index.sigs[page] || (index.sigs[page - 1] && index.sigs[page - 1][0] === 'item' ? index.sigs[page - 1] : null);
// The page a link should lead to, or null when the words do not say. here: the page the link is on; text: the words it covers; trail: { from, to } (the last jump made by a link).
// The words of a contents entry are the heading of its page ("39. The Wedding Paradox"), whatever else they say ("Back", "Next"): that is looked at first, for several words.
// (an index read back from the cache is a plain object: only what it holds itself counts, never "constructor"; and a link never leads to the page it is on)
const own = (object, key) => (object && Object.prototype.hasOwnProperty.call(object, key) ? object[key] : undefined);
const isPage = value => Number.isInteger(value) && value > 0;
export function resolveLink(index, { page, text, trail = null } = {}) {
  const phrase = index ? phraseOf(text) : null;
  if (!phrase) return null;
  const heading = normalizeText(text), headed = own(index.headings, heading);
  if (wordsIn(heading) >= 2 && isPage(headed) && headed !== page) return headed;
  if (phrase.to === 'heading') { const found = own(index.headings, phrase.key); return isPage(found) && found !== page ? found : null; }
  if (phrase.to === 'contents') return isPage(index.contents) && index.contents !== page ? index.contents : null;
  if (phrase.to === 'back' && trail && trail.to === page && trail.from && trail.from !== page) return trail.from;
  const sig = signatureAt(index, page);
  if (!sig) return null;
  const kind = phrase.to === 'back' ? 'item' : phrase.to, target = own(index[kind], sig[1] + (phrase.step || 0));
  return isPage(target) && target !== page ? target : null;
}
// A bookmark: its title is the heading of the page it should open.
export function resolveTitle(index, title) {
  const key = normalizeText(title), found = index && key ? own(index.headings, key) : undefined;
  return isPage(found) ? found : null;
}

// ---- finding out, once per book
// The bookmarks as { title, target } (target: the key of the destination, as the links have it), and the first destination of each key.
async function outlineRows(doc, destOf, isStale) {
  const rows = [];
  const walk = async items => { for (const item of items || []) { if (isStale() || rows.length >= MAX_OUTLINE) return; const key = item.dest ? destinationKey(item.dest) : ''; if (key) { if (!destOf.has(key)) destOf.set(key, item.dest); rows.push({ title: item.title || '', target: key }); } await walk(item.items); } };
  try { await walk(await doc.getOutline()); } catch { return []; }
  return rows;
}
const wordsOn = (lines, page) => ' ' + normalizeText(((lines && lines[page - 1]) || []).map(line => line.text).join(' ')) + ' ';
// doc: a pdf.js document. -> { version, collapsed: {page,count,share}|null, outline: boolean, outlinePage, index } | null (the book was closed).
// The links are counted by the key of their destination (one look at each, not one page lookup each); the page a key stands for is looked up once, for the key most of them share.
export async function analyzeDocument(doc, { isStale = () => false, tick = () => Promise.resolve(), maxPages = MAX_PAGES } = {}) {
  const total = Math.min(Number(doc.numPages) || 0, maxPages), links = [], destOf = new Map(), pages = [];
  for (let n = 1; n <= total; n++) {
    if (isStale()) return null;
    let annotations = [];
    try { const page = await doc.getPage(n); annotations = await page.getAnnotations({ intent: 'display' }); page.cleanup?.(); } catch { continue; }
    for (const annotation of annotations) {
      if (annotation.subtype !== 'Link' || annotation.url || !annotation.dest || !Array.isArray(annotation.rect)) continue;
      const key = destinationKey(annotation.dest); if (!key) continue;
      if (!destOf.has(key)) destOf.set(key, annotation.dest);
      links.push({ page: n, rect: rectOf(annotation.rect), target: key });
    }
    if (n % 20 === 0) await tick();
  }
  const rows = await outlineRows(doc, destOf, isStale);
  let collapsed = collapsedTarget(links), outline = outlineCollapsed(rows);
  if (isStale()) return null;
  const pageOf = async key => { try { return await destinationPage(doc, destOf.get(key)); } catch { return 0; } };
  if (collapsed) { const page = await pageOf(collapsed.target); collapsed = page ? { page, count: collapsed.count, share: collapsed.share, target: collapsed.target } : null; }
  if (outline) { const page = await pageOf(outline.target); outline = page ? { page, target: outline.target } : null; }
  const none = { version: PDF_LINKS_VERSION, collapsed: null, outline: false, outlinePage: 0, index: null };
  if (!collapsed && !outline) return none;
  const itemsOf = new Map(), linkPages = new Set(collapsed ? links.filter(link => link.target === collapsed.target).map(link => link.page) : []);
  for (let n = 1; n <= total; n++) {
    if (isStale()) return null;
    let items = [];
    try { const page = await doc.getPage(n); items = textItems(await page.getTextContent()); page.cleanup?.(); } catch { /* a page that cannot be read has no words */ }
    pages.push(textLines(items)); if (linkPages.has(n)) itemsOf.set(n, items);
    if (n % 20 === 0) await tick();
  }
  const index = buildIndex(pages);
  // (a link whose words are on the page it leads to is trusted: a "Cell Division" at the foot of every chapter that leads to the contents page; the rest must be mendable, for most of them, or the book is left to its PDF)
  const onPage = (words, page) => words.length >= 3 && wordsOn(pages, page).includes(' ' + words + ' ');
  if (collapsed) {
    const mine = links.filter(entry => entry.target === collapsed.target), step = Math.max(1, Math.floor(mine.length / MAX_LINK_TEXTS)), texts = new Set();
    let sampled = 0, mended = 0;
    for (let i = 0; i < mine.length; i += step) {
      const link = mine[i], raw = linkText(link.rect, itemsOf.get(link.page)), words = normalizeText(raw); sampled++;
      if (words) texts.add(words);
      if (words && !onPage(words, collapsed.page) && resolveLink(index, { page: link.page, text: raw })) mended++;
    }
    if (texts.size < MIN_TEXTS || mended < MENDED_SHARE * sampled) collapsed = null;
  }
  if (outline) {
    const mine = rows.filter(row => row.target === outline.target); let mended = 0;
    for (const row of mine) if (!onPage(normalizeText(row.title), outline.page) && resolveTitle(index, row.title)) mended++;
    if (mended < MENDED_SHARE * mine.length) outline = null;
  }
  if (!collapsed && !outline) return none;
  return { version: PDF_LINKS_VERSION, collapsed: collapsed ? { page: collapsed.page, count: collapsed.count, share: collapsed.share } : null, outline: Boolean(outline), outlinePage: outline ? outline.page : 0, index };
}

// ---- when a link or a bookmark is used
// value: what analyzeDocument found. hint: { page, rect } for a link, { title } for a bookmark. clicked: the page the PDF itself says it leads to. getItems(page): the text items of a page.
// -> the page it should open, or 0 (leave it to the PDF: its words are on the page it leads to already, or they do not say where to go)
export async function repairedPage(value, hint, { clicked = 0, getItems, trail = null } = {}) {
  if (!value || !value.index || !hint) return 0;
  const onDestination = async words => {
    if (words.length < 3 || !clicked) return false;
    try { return (' ' + normalizeText((await getItems(clicked)).map(item => item.str).join(' ')) + ' ').includes(' ' + words + ' '); } catch { return false; }
  };
  if (hint.title !== undefined) {
    if (!(value.outline && clicked === value.outlinePage) && !(value.collapsed && clicked === value.collapsed.page)) return 0;
    if (await onDestination(normalizeText(hint.title))) return 0;
    return resolveTitle(value.index, hint.title) || 0;
  }
  if (!value.collapsed || clicked !== value.collapsed.page || !Array.isArray(hint.rect) || !hint.page) return 0;
  let items = []; try { items = await getItems(hint.page); } catch { return 0; }
  const words = linkText(hint.rect, items);
  if (await onDestination(normalizeText(words))) return 0;
  return resolveLink(value.index, { page: hint.page, text: words, trail }) || 0;
}
