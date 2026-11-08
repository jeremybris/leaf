// A small PDF like a publisher's: roman page labels then arabic ones, and an Info dictionary with a title, an author (in UTF-16), a subject with parentheses and keywords.
// Shared by the tests of Insert Pages (insert-pages.test.mjs, pdf-restore.test.mjs).
export function labelledPdf(total = 6) {
  const W = 612, H = 792, objs = [], alloc = () => { objs.push(null); return objs.length; }, set = (n, body) => { objs[n - 1] = body; };
  const catalog = alloc(), pagesN = alloc(), font = alloc(), info = alloc(), pageObj = [], contentObj = [];
  for (let i = 1; i <= total; i++) { pageObj[i] = alloc(); contentObj[i] = alloc(); }
  set(catalog, '<< /Type /Catalog /Pages ' + pagesN + ' 0 R /PageLabels << /Nums [0 << /S /r >> 2 << /S /D /St 1 >>] >> >>');
  set(info, '<< /Title (My Book Title) /Author <FEFF0053006F006D006500200041007500740068006F007200202014002000FC006E00EF> /Subject (A \\(subject\\)) /Keywords (k1, k2) /Creator (Orig Creator) /Producer (Orig Producer) >>');
  set(pagesN, '<< /Type /Pages /Kids [' + pageObj.slice(1).map(n => n + ' 0 R').join(' ') + '] /Count ' + total + ' /MediaBox [0 0 ' + W + ' ' + H + '] >>'); set(font, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let i = 1; i <= total; i++) { const body = 'BT /F1 20 Tf 72 700 Td (Page ' + i + ') Tj ET'; set(pageObj[i], '<< /Type /Page /Parent ' + pagesN + ' 0 R /Contents ' + contentObj[i] + ' 0 R /Resources << /Font << /F1 ' + font + ' 0 R >> >> >>'); set(contentObj[i], '<< /Length ' + Buffer.byteLength(body, 'latin1') + ' >>\nstream\n' + body + '\nendstream'); }
  let out = Buffer.from('%PDF-1.7\n', 'latin1'); const offsets = [];
  objs.forEach((body, i) => { offsets.push(out.length); out = Buffer.concat([out, Buffer.from((i + 1) + ' 0 obj\n' + body + '\nendobj\n', 'latin1')]); });
  const xref = out.length; let table = 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n'; for (const o of offsets) table += String(o).padStart(10, '0') + ' 00000 n \n';
  return new Uint8Array(Buffer.concat([out, Buffer.from(table + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + catalog + ' 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n', 'latin1')]));
}
