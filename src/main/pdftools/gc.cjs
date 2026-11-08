'use strict';
// Mark and sweep: every indirect object that cannot be reached from the document's root (or its information dictionary) is dropped. pdf-lib keeps such objects: the old cross-reference streams and the encryption dictionary of a file that was
// opened with its password, the content of a page that was taken out, a picture that was replaced... Returns how many were dropped.
const C = require('@cantoo/pdf-lib');
function gc(doc) {
  const ctx = doc.context, seen = new Set(), stack = [];
  const roots = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(Boolean);
  const visit = value => {
    if (value instanceof C.PDFRef) { const key = value.tag; if (!seen.has(key)) { seen.add(key); const target = ctx.lookup(value); if (target) stack.push(target); } }
    else if (value instanceof C.PDFDict) { for (const inner of value.dict.values()) visit(inner); }
    else if (value instanceof C.PDFArray) { for (const inner of value.asArray()) visit(inner); }
    else if (value instanceof C.PDFStream) visit(value.dict);
  };
  roots.forEach(visit); while (stack.length) visit(stack.pop());
  let dropped = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag)) { ctx.delete(ref); dropped++; }
  return dropped;
}
module.exports = { gc };
