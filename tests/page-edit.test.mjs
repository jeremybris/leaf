// Run with: node --test
// Edit > Delete Pages and Edit > Move Pages: which pages stay and in which order (page-edit.js), and the same run through the real PDF.js (extractPages) on a book with bookmarks and links.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parsePageList, parseDestination, deleteOrder, moveOrder, isIdentity, newPlaceOf, landingPage, pageInfosFor, describeChange, MAX_EDIT_BYTES } from '../src/renderer/page-edit.js';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);

test('typed pages: numbers, ranges and lists of the pages of the file; an empty box, a page the book does not have and a backwards range say what is wrong', () => {
  assert.deepEqual(parsePageList('7-8', 84), { pages: [7, 8] });
  assert.deepEqual(parsePageList(' 12, 4-5 ,4 ', 84), { pages: [4, 5, 12] }, 'each once, in order');
  assert.match(parsePageList('', 84).error, /Type the pages/); assert.match(parsePageList('   ', 84).error, /Type the pages/);
  assert.match(parsePageList('85', 84).error, /no page 85/); assert.match(parsePageList('0', 84).error, /no page 0/);
  assert.match(parsePageList('5-3', 84).error, /backwards/); assert.match(parsePageList('a', 84).error, /not a page number/);
  assert.deepEqual(parsePageList('1-84', 84).pages.length, 84, 'there is no limit of pages but the book\'s own');
  assert.deepEqual(parseDestination('12', 84), { before: 12 }); assert.deepEqual(parseDestination('85', 84), { before: 85 }, 'the place after the last page is the end');
  for (const word of ['end', 'End', ' the end ', 'last', 'end of the book']) assert.deepEqual(parseDestination(word, 84), { before: 85 }, word);
  assert.match(parseDestination('', 84).error, /Type the page/); assert.match(parseDestination('86', 84).error, /no page 86/); assert.match(parseDestination('x', 84).error, /not a page number/); assert.match(parseDestination('0', 84).error, /no page 0/);
});

test('what is typed is read kindly: full-width digits, separators only, "the end of the book"; a very large book does not break the maths', () => {
  assert.deepEqual(parsePageList('１２，１４', 84), { pages: [12, 14] }, 'full-width digits and comma');
  assert.match(parsePageList(',', 84).error, /^Type the pages, for example/, 'only separators say what an empty box says (and not "to print")'); assert.match(parsePageList(' ; , ', 84).error, /^Type the pages, for example/);
  assert.deepEqual(parseDestination('the end of the book', 84), { before: 85 }); assert.deepEqual(parseDestination('１２', 84), { before: 12 });
  const many = range(1, 150000), moved = moveOrder(200000, many, 200001); assert.equal(moved.order.length, 200000); assert.equal(moved.order[0], 150001); assert.equal(moved.order.at(-1), 150000);
  assert.equal(pageInfosFor(moved.order, 200000)[0].pageIndices.length, 200000); assert.equal(landingPage('move', moved.order, many), 50000 + 1);
});

test('delete: the pages after the deleted ones move down to fill the gap (delete 7 and 8: page 10 is page 8)', () => {
  const { order, pages } = deleteOrder(84, [8, 7]);
  assert.deepEqual(pages, [7, 8]); assert.equal(order.length, 82); assert.deepEqual(order.slice(0, 7), [1, 2, 3, 4, 5, 6, 9]);
  assert.equal(newPlaceOf(order, 10), 8, 'old page 10 is page 8 now'); assert.equal(newPlaceOf(order, 7), 0, 'a deleted page has no place'); assert.equal(newPlaceOf(order, 84), 82);
  assert.deepEqual(deleteOrder(5, [1]).order, [2, 3, 4, 5]); assert.deepEqual(deleteOrder(5, [5]).order, [1, 2, 3, 4]); assert.deepEqual(deleteOrder(5, [1, 5, 9, -1, 2.5]).pages, [1, 5], 'only pages the book has');
  assert.match(deleteOrder(3, [1, 2, 3]).error, /at least one page/, 'a book is never left empty'); assert.match(deleteOrder(1, [1]).error, /at least one page/); assert.match(deleteOrder(5, []).error, /Choose the pages/);
});

test('move: pages 4 and 5 moved to where 12 and 13 are come in front of 12 in their own order, the pages between move toward the front, 12 and 13 follow', () => {
  const { order } = moveOrder(84, [5, 4], 12);
  assert.deepEqual(order, [...range(1, 3), ...range(6, 11), 4, 5, ...range(12, 84)]);
  assert.equal(order.length, 84, 'nothing is lost'); assert.equal(newPlaceOf(order, 4), 10); assert.equal(newPlaceOf(order, 5), 11); assert.equal(newPlaceOf(order, 12), 12); assert.equal(newPlaceOf(order, 13), 13); assert.equal(newPlaceOf(order, 6), 4, 'the pages between move toward the beginning');
  assert.deepEqual(moveOrder(10, [2], 11).order, [1, 3, 4, 5, 6, 7, 8, 9, 10, 2], 'to the end of the book');
  assert.deepEqual(moveOrder(10, [9, 10], 1).order, [9, 10, 1, 2, 3, 4, 5, 6, 7, 8], 'to the front');
  assert.deepEqual(moveOrder(10, [8, 2, 5], 7).order, [1, 3, 4, 6, 2, 5, 8, 7, 9, 10], 'pages that are apart come together in front of the place, in their order');
  assert.match(moveOrder(10, [4, 5], 5).error, /one of the pages being moved/); assert.match(moveOrder(10, [4, 5], 4).error, /one of the pages being moved/);
  assert.match(moveOrder(10, [4, 5], 6).error, /already there/, 'in front of the page that follows them changes nothing'); assert.match(moveOrder(10, [9, 10], 11).error, /already there/);
  assert.match(moveOrder(10, [], 3).error, /Choose the pages/); assert.match(moveOrder(10, [2], 0).error, /Choose the page/); assert.match(moveOrder(10, [2], 12).error, /Choose the page/); assert.match(moveOrder(10, [2], null).error, /Choose the page/);
  assert.equal(isIdentity([1, 2, 3], 3), true); assert.equal(isIdentity([1, 3, 2], 3), false); assert.equal(isIdentity([1, 2], 3), false);
});

test('PDF.js is asked for ONE entry (several lose the bookmarks and links that point across them), zero-based, in runs', () => {
  const del = pageInfosFor(deleteOrder(84, [7, 8]).order, 84);
  assert.equal(del.length, 1); assert.equal(del[0].document, null, 'this document');
  assert.deepEqual(del[0].includePages, [[0, 5], [8, 83]]); assert.deepEqual(del[0].pageIndices, [...range(0, 5), ...range(6, 81)]);
  const move = pageInfosFor(moveOrder(84, [4, 5], 12).order, 84);
  assert.equal(move.length, 1); assert.equal(move[0].includePages, undefined, 'all pages stay: no filter');
  assert.deepEqual(move[0].pageIndices.slice(0, 12), [0, 1, 2, 9, 10, 3, 4, 5, 6, 7, 8, 11], 'the place in the new book of each old page, from the first: old pages 4 and 5 go to places 10 and 11');
  assert.deepEqual([...move[0].pageIndices].sort((a, b) => a - b), range(0, 83), 'every place once');
  const both = pageInfosFor([1, 2, 3, 6, 4, 5], 8);   // pages 7 and 8 gone, 4-5 after 6
  assert.deepEqual(both[0].includePages, [[0, 5]]); assert.deepEqual(both[0].pageIndices, [0, 1, 2, 4, 5, 3]);
});

test('where the reader opens afterwards, the words in the window, and the size limit', () => {
  assert.equal(landingPage('delete', deleteOrder(84, [7, 8]).order, [7, 8]), 7, 'the page that took the place of the first deleted one');
  assert.equal(landingPage('delete', deleteOrder(10, [9, 10]).order, [9, 10]), 8, 'the last page when the end went');
  assert.equal(landingPage('move', moveOrder(84, [4, 5], 12).order, [4, 5]), 10, 'the first page that was moved, where it lies now');
  assert.equal(describeChange('delete', deleteOrder(84, [7, 8]).order, 84, [7, 8]), 'Delete 2 pages (7-8). The book will have 82 pages; the pages after them move down to fill the gap.');
  assert.equal(describeChange('move', moveOrder(84, [4, 5], 12).order, 84, [4, 5], 12), 'Move 2 pages (4-5) in front of page 12. They will be pages 10-11.');
  assert.equal(describeChange('move', moveOrder(10, [2], 11).order, 10, [2], 11), 'Move 1 page (2) to the end of the book. It will be page 10.');
  assert.equal(MAX_EDIT_BYTES, 512 * 1024 * 1024);
});

// ---------------------------------------------------------------------------------------------------- the real PDF.js
function richPdf(total = 20) {
  const W = 612, H = 792, objs = [], alloc = () => { objs.push(null); return objs.length; }, set = (n, body) => { objs[n - 1] = body; };
  const catalog = alloc(), pagesN = alloc(), font = alloc(), outlineRoot = alloc(), pageObj = [], contentObj = [];
  for (let i = 1; i <= total; i++) { pageObj[i] = alloc(); contentObj[i] = alloc(); }
  const linkA = alloc(), linkB = alloc(), nodes = { A: alloc(), B: alloc(), B1: alloc(), C: alloc(), D: alloc() }, dest = p => `[${pageObj[p]} 0 R /XYZ 0 ${H} null]`;
  set(catalog, `<< /Type /Catalog /Pages ${pagesN} 0 R /Outlines ${outlineRoot} 0 R >>`);
  set(pagesN, `<< /Type /Pages /Kids [${pageObj.slice(1).map(n => n + ' 0 R').join(' ')}] /Count ${total} /MediaBox [0 0 ${W} ${H}] >>`);
  set(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let i = 1; i <= total; i++) {
    const body = `BT /F1 20 Tf 72 700 Td (Page ${i}) Tj ET`, annots = i === 3 ? ` /Annots [${linkA} 0 R]` : i === 9 ? ` /Annots [${linkB} 0 R]` : '';
    set(pageObj[i], `<< /Type /Page /Parent ${pagesN} 0 R /Contents ${contentObj[i]} 0 R /Resources << /Font << /F1 ${font} 0 R >> >>${annots} >>`);
    set(contentObj[i], `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
  }
  set(linkA, `<< /Type /Annot /Subtype /Link /Rect [72 650 300 690] /Border [0 0 0] /Dest ${dest(10)} >>`);   // page 3 -> page 10
  set(linkB, `<< /Type /Annot /Subtype /Link /Rect [72 650 300 690] /Border [0 0 0] /Dest ${dest(4)} >>`);    // page 9 -> page 4
  set(outlineRoot, `<< /Type /Outlines /First ${nodes.A} 0 R /Last ${nodes.D} 0 R /Count 5 >>`);
  set(nodes.A, `<< /Title (A) /Parent ${outlineRoot} 0 R /Next ${nodes.B} 0 R /Dest ${dest(3)} >>`);
  set(nodes.B, `<< /Title (B) /Parent ${outlineRoot} 0 R /Prev ${nodes.A} 0 R /Next ${nodes.C} 0 R /First ${nodes.B1} 0 R /Last ${nodes.B1} 0 R /Count 1 /Dest ${dest(7)} >>`);
  set(nodes.B1, `<< /Title (B1) /Parent ${nodes.B} 0 R /Dest ${dest(8)} >>`);
  set(nodes.C, `<< /Title (C) /Parent ${outlineRoot} 0 R /Prev ${nodes.B} 0 R /Next ${nodes.D} 0 R /Dest ${dest(12)} >>`);
  set(nodes.D, `<< /Title (D) /Parent ${outlineRoot} 0 R /Prev ${nodes.C} 0 R /Dest ${dest(18)} >>`);
  let out = Buffer.from('%PDF-1.7\n', 'latin1'); const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n${body}\nendobj\n`, 'latin1')]); });
  const xref = out.length; let table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`; for (const o of offsets) table += String(o).padStart(10, '0') + ' 00000 n \n';
  return new Uint8Array(Buffer.concat([out, Buffer.from(table + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')]));
}
async function loadPdfjs() {
  const root = path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  let pdfjs; try { pdfjs = await import(pathToFileURL(path.join(root, 'pdf.mjs')).href); } catch { return null; }   // (the test needs the installed pdf.js)
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(root, 'pdf.worker.mjs')).href; return pdfjs;
}
const openBytes = (pdfjs, bytes) => pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false }).promise;
async function numbers(doc) { const found = []; for (let n = 1; n <= doc.numPages; n++) { const content = await (await doc.getPage(n)).getTextContent(); found.push(Number(/Page (\d+)/.exec(content.items.map(item => item.str).join(' '))?.[1])); } return found; }
async function bookmarks(doc) {
  const rows = [], walk = async (items, depth) => { for (const item of items || []) { rows.push({ title: item.title, page: item.dest ? (await doc.getPageIndex(item.dest[0])) + 1 : null, depth }); await walk(item.items, depth + 1); } };
  await walk(await doc.getOutline(), 0); return rows;
}
async function links(doc) { const rows = []; for (let n = 1; n <= doc.numPages; n++) for (const a of await (await doc.getPage(n)).getAnnotations()) if (a.subtype === 'Link' && Array.isArray(a.dest)) rows.push([n, (await doc.getPageIndex(a.dest[0])) + 1]); return rows; }

test('with the real PDF.js: delete 7-8 closes the gap, the bookmarks and the links follow their pages', async () => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return;
  const doc = await openBytes(pdfjs, richPdf());
  const { order } = deleteOrder(20, [7, 8]);
  const bytes = await doc.extractPages(pageInfosFor(order, 20)); assert.ok(bytes && bytes.length > 100);
  const changed = await openBytes(pdfjs, bytes);
  assert.deepEqual(await numbers(changed), [...range(1, 6), ...range(9, 20)], 'page 10 is page 8 now');
  assert.deepEqual(await bookmarks(changed), [{ title: 'A', page: 3, depth: 0 }, { title: 'C', page: 10, depth: 0 }, { title: 'D', page: 16, depth: 0 }], 'a bookmark of a deleted page is gone, the others point at their pages');
  assert.deepEqual(await links(changed), [[3, 8], [7, 4]], 'the link from page 3 to old page 10 goes to page 8; the link of old page 9 (now 7) to page 4');
  assert.deepEqual(await numbers(doc), range(1, 20), 'the open document is not changed');
});

test('with the real PDF.js: pages 4 and 5 moved in front of 12 keep their order; no bookmark or link is lost or left without a place', async () => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return;
  const doc = await openBytes(pdfjs, richPdf());
  const { order } = moveOrder(20, [4, 5], 12);
  const changed = await openBytes(pdfjs, await doc.extractPages(pageInfosFor(order, 20)));
  assert.equal(changed.numPages, 20); assert.deepEqual(await numbers(changed), [1, 2, 3, 6, 7, 8, 9, 10, 11, 4, 5, ...range(12, 20)]);
  assert.deepEqual(await bookmarks(changed), [{ title: 'A', page: 3, depth: 0 }, { title: 'B', page: 5, depth: 0 }, { title: 'B1', page: 6, depth: 1 }, { title: 'C', page: 12, depth: 0 }, { title: 'D', page: 18, depth: 0 }], 'five bookmarks, each with its page, none doubled');
  assert.deepEqual(await links(changed), [[3, 8], [7, 10]], 'page 3 still goes to the page that was 10 (8 now); old page 9 (7 now) goes to old page 4 (10 now)');
});

test('with the real PDF.js: a move to the end, a move to the front, a change of a changed book, and a deletion at the front and the back', async () => {
  const pdfjs = await loadPdfjs(); if (!pdfjs) return;
  const doc = await openBytes(pdfjs, richPdf());
  const toEnd = await openBytes(pdfjs, await doc.extractPages(pageInfosFor(moveOrder(20, [10, 11], 21).order, 20)));
  assert.deepEqual(await numbers(toEnd), [...range(1, 9), ...range(12, 20), 10, 11]); assert.equal((await bookmarks(toEnd)).filter(row => row.page === null).length, 0);
  const toFront = await openBytes(pdfjs, await doc.extractPages(pageInfosFor(moveOrder(20, [18, 19, 20], 1).order, 20)));
  assert.deepEqual(await numbers(toFront), [18, 19, 20, ...range(1, 17)]); assert.deepEqual((await bookmarks(toFront)).map(row => row.page), [6, 10, 11, 15, 1], 'A (old 3) is 6 now; D (old 18) opens the book');
  /* a change of the changed book: delete 7-8, then (in the new book) move its pages 4-5 in front of its page 12 (the old page 14), then delete its first and last pages */
  const first = await openBytes(pdfjs, await doc.extractPages(pageInfosFor(deleteOrder(20, [7, 8]).order, 20)));
  const second = await openBytes(pdfjs, await first.extractPages(pageInfosFor(moveOrder(first.numPages, [4, 5], 12).order, first.numPages)));
  assert.deepEqual(await numbers(second), [1, 2, 3, 6, 9, 10, 11, 12, 13, 4, 5, ...range(14, 20)]);
  const third = await openBytes(pdfjs, await second.extractPages(pageInfosFor(deleteOrder(second.numPages, [1, second.numPages]).order, second.numPages)));
  assert.deepEqual(await numbers(third), [2, 3, 6, 9, 10, 11, 12, 13, 4, 5, ...range(14, 19)]);
  assert.ok((await bookmarks(third)).every(row => row.page >= 1 && row.page <= third.numPages), 'every bookmark still has a page');
});
