'use strict';
// Repair PDF. A PDF that pdf-lib cannot read is read again with its damaged places taken out and saved whole:
//  1. a damaged start of the file (leading junk, a missing %PDF- header) is put right, and the index of the file (the table that says where each object is, usually at the end) is rebuilt from the object headers when it leads nowhere;
//  2. when pdf-lib cannot parse the file at some offset, the damaged object there is made empty (its header is kept, so nothing that points to it breaks), or the garbage between two objects is blanked, and it tries again;
//  3. the list of pages is built again: entries that point to nothing go, the pages that hung from a lost node are found again and put where the node stood, and when the catalog or the root of the list is lost a new one is made from the pages
//     that are in the file (in the order of the file); every count is made right;
//  4. objects nobody points to any more are dropped, and the file is written with a new index.
// What is lost is a page, a picture or a font that was in a damaged place: the rest of the book is kept.
const C = require('@cantoo/pdf-lib');
const { gc } = require('./gc.cjs');
const { hasSecurityHandler } = require('./protect.cjs');
const N = C.PDFName.of;
class RepairError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const OBJECT_HEADER = /\d+\s+\d+\s+obj\b/g;
const MAX_DEPTH = 4000;
const PROTECTED_MESSAGE = 'This PDF is protected, so it cannot be repaired yet. Unlock it first.';
const isEncryptedError = error => (C.EncryptedPDFError && error instanceof C.EncryptedPDFError) || /is encrypted/i.test(String(error?.message));

// A new index for a file whose own is gone: appended to the bytes (the last startxref wins). Only objects that stand in the file as "n g obj" are found; the answer is null when there is no catalog among them.
function rebuildXref(buffer) {
  const text = buffer.toString('latin1'), offsets = new Map(), header = /(^|[\r\n\s])(\d{1,10})\s+(\d{1,5})\s+obj\b/g; let match;
  while ((match = header.exec(text))) offsets.set(Number(match[2]), { offset: match.index + match[1].length, generation: Number(match[3]) });
  if (!offsets.size) return null;
  const starts = [...offsets.entries()].map(([number, item]) => ({ number, offset: item.offset })).sort((a, b) => a.offset - b.offset);
  let root = 0; const catalog = /\/Type\s*\/Catalog\b/g;
  while ((match = catalog.exec(text))) { let low = 0, high = starts.length - 1, found = -1; while (low <= high) { const mid = (low + high) >> 1; if (starts[mid].offset <= match.index) { found = mid; low = mid + 1; } else high = mid - 1; } if (found >= 0) root = starts[found].number; }
  if (!root) return null;
  const last = text.lastIndexOf('trailer'), info = last >= 0 ? /\/Info\s+(\d+)\s+\d+\s+R/.exec(text.slice(last, last + 600)) : null, infoNumber = info && offsets.has(Number(info[1])) ? Number(info[1]) : 0;
  const largest = Math.max(...offsets.keys()); let table = 'xref\n0 ' + (largest + 1) + '\n';
  for (let number = 0; number <= largest; number++) { const item = offsets.get(number); table += item ? String(item.offset).padStart(10, '0') + ' ' + String(Math.min(item.generation, 65534)).padStart(5, '0') + ' n \n' : '0000000000 ' + (number === 0 ? '65535' : '00000') + ' f \n'; }
  const xrefAt = buffer.length + 1;
  const tail = table + 'trailer\n<< /Size ' + (largest + 1) + ' /Root ' + root + ' 0 R' + (infoNumber ? ' /Info ' + infoNumber + ' 0 R' : '') + ' >>\nstartxref\n' + xrefAt + '\n%%EOF\n';
  return Buffer.concat([buffer, Buffer.from('\n'), Buffer.from(tail, 'latin1')]);
}

async function lenientLoad(bytes, maxRepairs = 400) {
  let buffer = Buffer.from(bytes), rebuilt = false, headerFixed = false; const repairs = [], seen = new Map();
  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    try { return { doc: await C.PDFDocument.load(buffer, { updateMetadata: false, throwOnInvalidObject: false }), repairs }; }
    catch (error) {
      if (isEncryptedError(error)) throw new RepairError(PROTECTED_MESSAGE);
      const message = String(error?.message || '');
      if (/No PDF header/i.test(message)) {   // junk before the header, or no header at all: cut the junk, or give the file a header
        if (headerFixed) throw new RepairError('This PDF is too damaged to be repaired (it does not start like a PDF).');
        headerFixed = true; const at = buffer.indexOf('%PDF-', 0, 'latin1');
        buffer = at > 0 ? buffer.subarray(at) : Buffer.concat([Buffer.from('%PDF-1.7\n'), buffer]); repairs.push({ kind: 'header' }); continue;
      }
      const match = /offset=(\d+)/.exec(message);
      if (!match) {
        if (!rebuilt) { rebuilt = true; const fixed = rebuildXref(buffer); if (fixed) { repairs.push({ kind: 'index' }); buffer = fixed; continue; } }
        throw new RepairError('This PDF is too damaged to be repaired (' + (message || 'it cannot be read').slice(0, 100) + ').');
      }
      const offset = Number(match[1]); seen.set(offset, (seen.get(offset) || 0) + 1);
      if (seen.get(offset) > 3) throw new RepairError('This PDF is too damaged to be repaired (the same place cannot be put right).');   // (a repair that changes nothing is not tried again and again)
      const previousEnd = buffer.lastIndexOf('endobj', offset, 'latin1'), previousObject = buffer.lastIndexOf(' obj', offset, 'latin1');
      const text = buffer.toString('latin1', Math.max(0, offset), Math.min(buffer.length, offset + 4 * 1024 * 1024));
      OBJECT_HEADER.lastIndex = 0; const next = OBJECT_HEADER.exec(text), nextObject = next ? offset + next.index : buffer.length;
      if (previousObject > previousEnd) {   // inside an object: keep its header, drop its body
        const headerStart = buffer.lastIndexOf('\n', previousObject) + 1, header = buffer.toString('latin1', headerStart, previousObject + 4).trim(), end = buffer.indexOf('endobj', offset, 'latin1'), stop = end >= 0 && end < nextObject ? end : nextObject;
        repairs.push({ kind: 'object', header }); buffer = Buffer.concat([buffer.subarray(0, headerStart), Buffer.from(header + ' null\n'), buffer.subarray(stop)]);
      } else {   // garbage between two objects: blank it
        const from = previousEnd >= 0 ? previousEnd + 6 : 0;
        if (nextObject <= from) throw new RepairError('This PDF is too damaged to be repaired.');
        repairs.push({ kind: 'gap', from, to: nextObject }); buffer = Buffer.concat([buffer.subarray(0, from), Buffer.from('\n'), buffer.subarray(nextObject)]);
      }
    }
  }
  throw new RepairError('This PDF is too damaged to be repaired (more than ' + maxRepairs + ' damaged places).');
}

// The list of pages is built again (see 3. above). Answers { removed: entries that pointed to nothing, recovered: pages found again, rebuilt: true when a new root was made }. No depth limit besides a very large one, no walk of a node twice.
function rebuildPageTree(doc) {
  const ctx = doc.context, outcome = { removed: 0, recovered: 0, rebuilt: false };
  const tagOf = ref => (ref instanceof C.PDFRef ? ref.tag : '');
  const dictAt = ref => { const object = ref instanceof C.PDFRef ? ctx.lookup(ref) : ref; return object instanceof C.PDFDict && !(object instanceof C.PDFStream) ? object : null; };
  const kidsOf = node => { const kids = node.lookup(N('Kids')); return kids instanceof C.PDFArray ? kids : null; };
  const parts = [];   // every page and every node of a list of pages in the file, in the order of their numbers
  for (const [ref, object] of ctx.enumerateIndirectObjects()) {
    if (!(object instanceof C.PDFDict) || object instanceof C.PDFStream) continue;
    const type = object.lookup(N('Type')); if (type === N('Page') || type === N('Pages') || kidsOf(object)) parts.push(ref);
  }
  parts.sort((a, b) => a.objectNumber - b.objectNumber); const partTags = new Set(parts.map(ref => ref.tag));
  // pdf-lib walks the list of pages only through objects of its own classes: a catalog, a node (/Type /Pages) and a page (/Type /Page); one that lost its /Type was read as a plain dictionary and is made what it is
  const asCatalog = ref => { const object = ctx.lookup(ref); if (object instanceof C.PDFCatalog) return object; const dict = object instanceof C.PDFDict ? object : ctx.obj({}); dict.set(N('Type'), N('Catalog')); const catalog = C.PDFCatalog.fromMapWithContext(dict.dict, ctx); ctx.assign(ref, catalog); return catalog; };
  const asKind = (ref, isNode) => { const object = ctx.lookup(ref); const Kind = isNode ? C.PDFPageTree : C.PDFPageLeaf; if (object instanceof Kind) return object; object.set(N('Type'), N(isNode ? 'Pages' : 'Page')); const fixed = Kind.fromMapWithContext(object.dict, ctx); ctx.assign(ref, fixed); return fixed; };
  const reachFrom = rootRef => {   // what hangs from a root, each node once
    const seen = new Set(), stack = [rootRef]; let pages = 0;
    while (stack.length) { const ref = stack.pop(), tag = tagOf(ref); if (!tag || seen.has(tag)) continue; const node = dictAt(ref); if (!node) continue; seen.add(tag); const kids = kidsOf(node); if (kids) for (const kid of kids.asArray()) stack.push(kid); else pages++; }
    return { seen, pages };
  };
  // the catalog that holds the biggest list (the one of the trailer when they are equal)
  const candidates = []; if (ctx.trailerInfo.Root instanceof C.PDFRef) candidates.push(ctx.trailerInfo.Root);
  for (const [ref, object] of ctx.enumerateIndirectObjects()) if (object instanceof C.PDFDict && !(object instanceof C.PDFStream) && object.lookup(N('Type')) === N('Catalog') && !candidates.some(item => item.tag === ref.tag)) candidates.push(ref);
  let best = null;
  for (const catalogRef of candidates) {
    const catalog = dictAt(catalogRef); if (!catalog) continue;
    const pagesRef = catalog.get(N('Pages')), usable = pagesRef instanceof C.PDFRef && dictAt(pagesRef), found = usable ? reachFrom(pagesRef) : { seen: new Set(), pages: 0 };
    if (!best || found.pages > best.pages) best = { catalogRef, pagesRef: usable ? pagesRef : null, ...found };
  }
  if (best) { ctx.trailerInfo.Root = best.catalogRef; doc.catalog = asCatalog(best.catalogRef); }
  const reached = best ? best.seen : new Set();
  // where each lost piece hung: the top of a chain of parts that are not reached, and the parent it names
  const anchorOf = ref => {
    let current = ref, steps = 0; const chain = new Set([tagOf(ref)]);
    for (;;) {
      const parent = dictAt(current)?.get(N('Parent'));
      if (!(parent instanceof C.PDFRef)) return { top: current, parent: '', dangling: false };
      if (!dictAt(parent) || !partTags.has(parent.tag)) return { top: current, parent: parent.tag, dangling: true };   // (a parent that is gone, or that is no node of a list of pages any more)
      if (reached.has(parent.tag) || chain.has(parent.tag) || ++steps > MAX_DEPTH) return { top: current, parent: parent.tag, dangling: false };
      chain.add(parent.tag); current = parent;
    }
  };
  const orphans = new Map(), tops = [], topTags = new Set();   // lost parent tag -> the tops that named it; and all tops in the order of the file
  for (const ref of parts) {
    if (reached.has(ref.tag)) continue;
    const anchor = anchorOf(ref); if (topTags.has(tagOf(anchor.top))) continue; topTags.add(tagOf(anchor.top)); tops.push(anchor.top);
    if (anchor.dangling) { if (!orphans.has(anchor.parent)) orphans.set(anchor.parent, []); orphans.get(anchor.parent).push(anchor.top); }
  }
  const done = new Set();
  const rebuild = (ref, depth) => {   // -> number of pages under it; -1: a node reached twice (a loop, or listed twice), left out
    const node = dictAt(ref); if (!node || depth > MAX_DEPTH) return 0;
    const kids = kidsOf(node); if (!kids) { if (ref instanceof C.PDFRef && depth > 0) asKind(ref, false); return 1; }
    const tag = tagOf(ref); if (done.has(tag)) return -1; done.add(tag);
    if (ref instanceof C.PDFRef) asKind(ref, true);
    const keep = []; let count = 0;
    for (const kid of kids.asArray()) {
      if (!dictAt(kid)) {
        const back = kid instanceof C.PDFRef ? orphans.get(kid.tag) : null;
        if (back && back.length) { orphans.delete(kid.tag); for (const top of back) { const inner = rebuild(top, depth + 1); if (inner > 0) { dictAt(top).set(N('Parent'), ref); keep.push(top); count += inner; outcome.recovered += inner; } } }
        else outcome.removed++;
        continue;
      }
      const inner = rebuild(kid, depth + 1);
      if (inner < 0) { outcome.removed++; continue; }
      if (inner === 0) continue;   // (a node with nothing in it: nothing is lost)
      keep.push(kid); count += inner;
    }
    const current = dictAt(ref); current.set(N('Kids'), ctx.obj(keep)); current.set(N('Count'), C.PDFNumber.of(count));
    return count;
  };
  let rootRef = best && best.pagesRef;
  if (!rootRef) {   // no catalog, or no list of pages that can be read: a new root, with the tops that are in the file
    const fresh = C.PDFPageTree.withContext(ctx); fresh.set(N('Kids'), ctx.obj(tops.filter(top => dictAt(top)))); rootRef = ctx.register(fresh); orphans.clear(); outcome.rebuilt = true;
    const catalogRef = best ? best.catalogRef : ctx.register(C.PDFCatalog.withContextAndPages(ctx, rootRef));
    ctx.lookup(catalogRef).set(N('Pages'), rootRef); ctx.trailerInfo.Root = catalogRef; doc.catalog = asCatalog(catalogRef);
    const before = outcome.removed, total = rebuild(rootRef, 0); outcome.recovered = Math.max(0, total); outcome.removed = before;
  } else {
    const total = rebuild(rootRef, 0);
    for (const [, left] of orphans) for (const top of left) { const inner = rebuild(top, 1); if (inner > 0) { const root = dictAt(rootRef); dictAt(top).set(N('Parent'), rootRef); kidsOf(root).push(top); root.set(N('Count'), C.PDFNumber.of(total + inner)); outcome.recovered += inner; } }   // (lost parents that no surviving list names: at the end)
  }
  if (outcome.removed || outcome.recovered || outcome.rebuilt) { try { doc.pageCache.invalidate(); } catch {} doc.pageCount = undefined; }
  return outcome;
}

// A document without information (title, author...) in its trailer: the last dictionary that looks like one is taken, when the trailer was lost.
function recoverInfo(doc) {
  const ctx = doc.context; if (ctx.trailerInfo.Info && ctx.lookup(ctx.trailerInfo.Info)) return false;
  let found = null;
  for (const [ref, object] of ctx.enumerateIndirectObjects()) if (object instanceof C.PDFDict && !(object instanceof C.PDFStream) && !object.has(N('Type')) && ['Title', 'Author', 'Producer', 'Creator', 'CreationDate'].some(key => object.has(N(key)))) found = ref;
  if (found) ctx.trailerInfo.Info = found; return !!found;
}

// -> { doc, repairs: [{ kind: 'header' | 'index' | 'object' | 'gap' | 'page' | 'found' | 'tree' | 'count' }], dropped, declared, lost }
async function repairDocument(raw) {
  const { doc, repairs } = await lenientLoad(raw);
  if (hasSecurityHandler(doc)) throw new RepairError(PROTECTED_MESSAGE);
  if (!raw.toString('latin1', Math.max(0, raw.length - 2048)).includes('startxref') && !repairs.some(item => item.kind === 'index')) repairs.unshift({ kind: 'index' });   // (pdf-lib reads the objects one after the other and does not need the index; a viewer does, and the file is written with a new one)
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) if (object instanceof C.PDFInvalidObject) { doc.context.assign(ref, C.PDFNull); repairs.push({ kind: 'object' }); }   // (what pdf-lib could not parse is nothing now, not an object that is written back as it was)
  let declared = 0; try { const count = doc.catalog.lookup(N('Pages'), C.PDFDict).lookup(N('Count')); declared = count instanceof C.PDFNumber ? count.asNumber() : 0; } catch {}   // (what the file says it has, before the list is built again)
  const outcome = rebuildPageTree(doc);
  for (let i = 0; i < outcome.removed; i++) repairs.push({ kind: 'page' }); for (let i = 0; i < outcome.recovered; i++) repairs.push({ kind: 'found' }); if (outcome.rebuilt) repairs.push({ kind: 'tree' });
  let pages = 0; try { pages = doc.getPageCount(); } catch {}
  if (!pages) throw new RepairError('No page of this PDF could be saved: it is too damaged to be repaired.');
  if (declared && declared !== pages && !outcome.removed && !outcome.recovered && !outcome.rebuilt) repairs.push({ kind: 'count', was: declared });
  recoverInfo(doc);
  const dropped = gc(doc);   // (objects nobody points to any more: what the damage cut loose)
  return { doc, repairs, dropped, declared, lost: outcome.removed > 0 || outcome.rebuilt };
}
module.exports = { repairDocument, lenientLoad, rebuildXref, rebuildPageTree, recoverInfo, RepairError };
