'use strict';
// (from the PDF Tools scouting, 1.9.53) Page stamping engine: every mark (header/footer, watermark, background, page numbers, bates, text, image, ...) is ONE content stream
// appended to (or, for "behind", inserted before) the page's /Contents, tagged in its stream dictionary (/LeafMark /Name, /LeafId (uuid)) so Update/Remove find it
// without decoding page content, and wrapped in /Artifact BDC..EMC so readers / screen readers skip it. Original content is wrapped once in q..Q streams (tagged Wrap).
const C = require('@cantoo/pdf-lib'); const N = C.PDFName.of;
const num = v => { const s = (Math.abs(v) < 5e-4 ? 0 : v).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' || s === '' ? '0' : s; };
const OPEN = 'q % Leaf\n', CLOSE = '\nQ % Leaf\n';
const BEHIND_RANK = { Background: 0, 'Watermark-behind': 1 };

function visibleBox(page) { const b = page.getCropBox ? page.getCropBox() : page.getMediaBox(); const m = page.getMediaBox();   // CropBox defaults to MediaBox in pdf-lib
  const x0 = Math.max(b.x, m.x), y0 = Math.max(b.y, m.y), x1 = Math.min(b.x + b.width, m.x + m.width), y1 = Math.min(b.y + b.height, m.y + m.height); return { x0, y0, w: x1 - x0, h: y1 - y0 }; }
// display space (after /Rotate, origin bottom-left of the visible page) -> user space matrix + display size
function displayInfo(page) { const { x0, y0, w, h } = visibleBox(page); const r = ((page.getRotation().angle % 360) + 360) % 360;
  switch (r) { case 90: return { w: h, h: w, m: [0, 1, -1, 0, x0 + w, y0] }; case 180: return { w, h, m: [-1, 0, 0, -1, x0 + w, y0 + h] }; case 270: return { w: h, h: w, m: [0, -1, 1, 0, x0, y0 + h] }; default: return { w, h, m: [1, 0, 0, 1, x0, y0] }; } }

function contentRefs(doc, page) { const ctx = doc.context, c = page.node.get(N('Contents')); if (!c) return []; const t = ctx.lookup(c); return t instanceof C.PDFArray ? t.asArray().slice() : [c]; }
const markOf = (ctx, ref) => { const s = ctx.lookup(ref); const m = s && s.dict && s.dict.get(N('LeafMark')); return m ? m.decodeText() : null; };
const idOf = (ctx, ref) => { const s = ctx.lookup(ref); const m = s && s.dict && s.dict.get(N('LeafId')); return m ? m.decodeText() : null; };

function ensureWrapped(doc, page, refs) {              // returns refs with q ... Q around the original (only once); the marks behind the page stay outside the q ... Q, below it
  const ctx = doc.context; let lead = 0; while (lead < refs.length && BEHIND_RANK[markOf(ctx, refs[lead]) || ''] !== undefined) lead++;
  if (lead < refs.length && markOf(ctx, refs[lead]) === 'Wrap') return refs;
  const open = ctx.register(ctx.flateStream(OPEN, { LeafMark: C.PDFString.of('Wrap') })), close = ctx.register(ctx.flateStream(CLOSE, { LeafMark: C.PDFString.of('Wrap') }));
  return [...refs.slice(0, lead), open, ...refs.slice(lead), close];
}
// add one mark. body: PDF operators in DISPLAY space. resources: {Font:{name:ref}, XObject:{..}, ExtGState:{..}} merged into the page's /Resources (names must be unique: use LeafF1.. + mark id)
function addMark(doc, page, { kind, id, body, subtype = 'Watermark', behind = false, resources = {}, meta = null }) {
  const ctx = doc.context, { m } = displayInfo(page);
  const content = `q\n/Artifact <</Type /Pagination /Subtype /${subtype} /LeafMark (${kind})>> BDC\n${m.map(num).join(' ')} cm\n${body}\nEMC\nQ\n`;
  const stream = ctx.flateStream(content, { LeafMark: C.PDFString.of(kind), LeafId: C.PDFString.of(id || kind), ...(meta ? { LeafMeta: C.PDFHexString.fromText(JSON.stringify(meta)) } : {}) }), ref = ctx.register(stream);
  let refs = contentRefs(doc, page);
  if (behind) { const rank = BEHIND_RANK[kind] ?? 1; let at = 0; while (at < refs.length) { const other = BEHIND_RANK[markOf(ctx, refs[at]) || '']; if (other === undefined || other > rank) break; at++; } refs.splice(at, 0, ref); }   // (marks behind the page: a background lowest, then the watermarks behind; a newer one of the same kind goes above the older)
  else { refs = ensureWrapped(doc, page, refs); refs.push(ref); }
  page.node.set(N('Contents'), ctx.obj(refs));
  // resources: page may inherit them -> always give the page a private copy, then merge the new entries
  const inh = page.node.Resources(), target = ctx.obj({}); if (inh) for (const [k, v] of inh.entries()) target.set(k, v);
  for (const [cat, entries] of Object.entries(resources)) { const old = target.get(N(cat)), d = old ? ctx.lookup(old) : null, nd = ctx.obj({}); if (d instanceof C.PDFDict) for (const [k, v] of d.entries()) nd.set(k, v); for (const [k, v] of Object.entries(entries)) nd.set(N(k), v); target.set(N(cat), nd); }
  page.node.set(N('Resources'), target);
  return ref;
}
// remove marks: kind (string) and optional id; returns count. Drops the Wrap streams again when no mark is left.
function removeMarks(doc, page, kind, id) {
  const ctx = doc.context, refs = contentRefs(doc, page); let n = 0; const dropped = [];
  const kept = refs.filter(r => { const k = markOf(ctx, r); if (k === kind && (!id || idOf(ctx, r) === id)) { n++; dropped.push(r); return false; } return true; });
  if (n) { const left = kept.some(r => { const k = markOf(ctx, r); return k && k !== 'Wrap'; }); const out = left ? kept : kept.filter(r => { const wrap = markOf(ctx, r) === 'Wrap'; if (wrap) dropped.push(r); return !wrap; }); page.node.set(N('Contents'), ctx.obj(out)); for (const r of dropped) ctx.delete(r); }   // (the streams go from the file too: a second run must not make it grow)
  return n;
}
const metaOf = (ctx, ref) => { const s = ctx.lookup(ref), m = s && s.dict && s.dict.get(N('LeafMeta')); if (!m) return null; try { return JSON.parse(m.decodeText()); } catch { return null; } };
// The marks of a page with what they were made from: [{ kind, id, meta }]
const detailedMarks = (doc, page) => contentRefs(doc, page).map(ref => ({ kind: markOf(doc.context, ref), id: idOf(doc.context, ref), meta: metaOf(doc.context, ref) })).filter(m => m.kind && m.kind !== 'Wrap');
const listMarks = (doc, page) => contentRefs(doc, page).map(r => ({ kind: markOf(doc.context, r), id: idOf(doc.context, r) })).filter(m => m.kind && m.kind !== 'Wrap');
// (1.9.53) The size of a unit of the page in points: /UserUnit (1 when it says nothing). Lengths in millimetres are divided by it to get the page's own units.
function unitOf(page) { const value = page.node.lookup(N('UserUnit')); const n = value instanceof C.PDFNumber ? value.asNumber() : NaN; return Number.isFinite(n) && n > 0 ? n : 1; }
// The positions of the pages that are the first mention of their page object (a /Kids list can name one page twice; the reader then shows it twice, and a tool must work on it once).
function firstOccurrences(pages) { const seen = new Set(), firsts = new Set(); pages.forEach((page, index) => { const key = String(page.ref); if (!seen.has(key)) { seen.add(key); firsts.add(index); } }); return firsts; }
// pdf-lib lists only the kids of the page tree that say /Type /Page; the reader (pdf.js) takes every kid that has no /Kids of its own for a page. A kid without its /Type is given it here, so that both count the same pages.
// Answers { listed, declared }: the pages that can be worked on, and what the root of the tree says there are (0 when it says nothing).
function repairPageTree(doc) {
  const ctx = doc.context, seen = new Set();
  const walk = (ref, depth) => {
    if (depth > 64 || !(ref instanceof C.PDFRef) || seen.has(String(ref))) return; seen.add(String(ref));
    const node = ctx.lookup(ref); if (!(node instanceof C.PDFDict)) return;
    const kids = node.lookup(N('Kids'));
    if (kids instanceof C.PDFArray) { for (const kid of kids.asArray()) walk(kid, depth + 1); return; }
    if (!(node instanceof C.PDFPageLeaf)) { node.set(N('Type'), N('Page')); ctx.assign(ref, C.PDFPageLeaf.fromMapWithContext(node.dict, ctx)); }
  };
  try { const root = doc.catalog.get(N('Pages')); walk(root, 0); } catch {}
  try { doc.pageCache.invalidate(); } catch {}   // (pdf-lib remembers the list of pages and their number from the first time it was asked)
  doc.pageCount = undefined;
  let declared = 0; try { const count = doc.catalog.lookup(N('Pages'), C.PDFDict).lookup(N('Count')); declared = count instanceof C.PDFNumber ? count.asNumber() : 0; } catch {}
  return { listed: doc.getPageCount(), declared };
}
module.exports = { addMark, removeMarks, listMarks, detailedMarks, displayInfo, visibleBox, num, contentRefs, unitOf, firstOccurrences, repairPageTree };
