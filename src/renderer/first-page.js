// A look at a book's first page, for the cover decision the metadata matcher makes (settleCover in the main process):
// how many words are on the page and whether the book's title is among them, from the page's text when it has
// any, otherwise from text recognition on the picture. A PDF's page count comes along, since the document is open
// anyway. The result goes to the main process (PUT /api/book/:id/first-page) and is kept on the book.
import { fetchBookBytes, openEpubDocument } from './epub-source.js';
import { acquirePdfDocument, releasePdfDocument } from './pdf-documents.js';
import { openArchive, archiveImageEntries } from './archive.js';
import { recognizeCanvas } from './ocr.js';
import { thresholdImage } from './ocr-text.js';
import { firstPageFacts, countWords, WORD_LIMIT } from './first-page-text.js';
export { WORD_LIMIT };

export const EXAMINABLE_FORMATS = new Set(['PDF', 'EPUB', 'KEPUB', 'CBZ', 'CBR', 'CB7', 'CBT', 'ZIP', 'RAR', 'RAR5', '7Z', 'JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF']);
const rasterImage = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;

// The words the engine read on a canvas: all of them (for finding the title, which a decorated letter may spoil), and
// only those it was sure of (for counting: a picture's specks and strokes come back as doubtful little words).
const SURE = 65;
async function readCanvas(canvas) {
  const { lines } = await recognizeCanvas(canvas, { mode: 'sparse' });
  const words = lines.flatMap(line => line.words);
  return { text: words.map(word => word.text).join(' '), counted: words.filter(word => word.confidence >= SURE).map(word => word.text).join(' ') };
}
// A picture on a canvas of a size the engine reads well (about 1400 pixels across for a page; a cover is taller than wide).
function canvasFor(width, height) {
  const scale = Math.min(2.5, Math.max(0.3, Math.min(1400 / width, 1900 / height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  return { canvas, scale };
}
// pdf.js paints a page in slices and, for a page painted as on a screen, waits for an animation frame between two of them: a window that is minimized or covered gets none, and a page painted for its cover then never comes (the reading of the covers stood still on the first book). The page is painted
// as for printing instead, the slices separated by a message (as the Convert tab does), which a hidden window runs as well (1.9.88).
const sliceChannel = new MessageChannel(), slicesWaiting = [];
sliceChannel.port1.onmessage = () => { const next = slicesWaiting.shift(); if (next) next(); };
const continueSoon = resume => { slicesWaiting.push(resume); sliceChannel.port2.postMessage(0); };
async function paintFirstPage(page, context, viewport) {
  const painting = page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)', intent: 'print' }); painting.onContinue = continueSoon; await painting.promise;
}async function readImageBytes(name, bytes) {
  const mime = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : /\.bmp$/i.test(name) ? 'image/bmp' : 'image/jpeg';
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  try {
    const { canvas } = canvasFor(bitmap.width, bitmap.height), context = canvas.getContext('2d');
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    try { return await readCanvas(canvas); } finally { canvas.width = canvas.height = 1; }
  } finally { bitmap.close(); }
}

async function examinePdf(book) {
  const url = '/api/book/' + book.id + '/file';
  try {
    const documentProxy = await acquirePdfDocument(url, { url }), page = await documentProxy.getPage(1);
    try {
      const content = await page.getTextContent(), text = content.items.map(item => item.str || '').join(' ');
      // A page with a text layer is read from it; a scanned page (no text, or a word or two of noise) is read by the engine.
      if (countWords(text) >= 3) return firstPageFacts(book.title, text, { textSource: 'layer', pageCount: documentProxy.numPages });
      const base = page.getViewport({ scale: 1 }), { canvas, scale } = canvasFor(base.width, base.height), viewport = page.getViewport({ scale });
      const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
      await paintFirstPage(page, context, viewport);
      try { const read = await readCanvas(canvas); return firstPageFacts(book.title, read.text, { textSource: 'ocr', pageCount: documentProxy.numPages, counted: read.counted }); } finally { canvas.width = canvas.height = 1; }
    } finally { page.cleanup(); }
  } finally { releasePdfDocument(url); }
}

async function examineEpub(book) {
  const publication = await openEpubDocument(await fetchBookBytes('/api/book/' + book.id + '/file'));
  try {
    let declared = null;
    try { await publication.loaded.cover; if (publication.cover && rasterImage.test(publication.cover)) declared = publication.cover; } catch {}
    const section = publication.spine?.spineItems?.[0];
    let text = '', image = null;
    if (section) {
      try {
        const contents = await section.load(publication.load.bind(publication));
        text = contents?.body?.textContent || contents?.documentElement?.textContent || '';
        const node = contents?.querySelector?.('img[src],image'), src = node?.getAttribute('src') || node?.getAttribute('xlink:href') || node?.getAttribute('href');
        if (src && !/^(data|https?|blob):/i.test(src)) image = new URL(src, 'file://' + section.url).pathname;
      } catch {}
    }
    // The page the book opens on, when it is text, is read as it is. When it is a picture (the declared cover, or the first
    // page's one image), the engine reads the picture, so a title on the cover counts.
    const picture = declared || (countWords(text) <= WORD_LIMIT && image && rasterImage.test(image) ? image : null);
    if (picture) {
      try { const blob = await publication.archive?.getBlob(picture); if (blob) { const read = await readImageBytes(picture, new Uint8Array(await blob.arrayBuffer())); return firstPageFacts(book.title, read.text, { textSource: 'ocr', declared: Boolean(declared), counted: read.counted }); } } catch {}
      return firstPageFacts(book.title, '', { textSource: 'none', declared: Boolean(declared) });
    }
    return firstPageFacts(book.title, text, { textSource: 'layer' });
  } finally { publication.destroy(); }
}

async function examineArchive(book) {
  const archive = await openArchive('/api/book/' + book.id + '/file', book.filename, { bytes: book.bytes, peek: true });   // (peek: the list of pages and the first pictures are all that is wanted)
  try {
    const files = await archiveImageEntries(archive);
    if (!files.length) throw new Error('The archive has no image pages');
    let lastError = null;
    for (const entry of files.slice(0, 3)) {
      try { const file = await entry.file.extract(); const read = await readImageBytes(entry.path + entry.file.name, new Uint8Array(await file.arrayBuffer())); return firstPageFacts(book.title, read.text, { textSource: 'ocr', pageCount: files.length, counted: read.counted }); }
      catch (error) { lastError = error; }
    }
    throw new Error('The first pages could not be decoded as images' + (lastError?.message ? ' (' + lastError.message + ')' : ''));
  } finally { await archive.close(); }
}

async function examineImage(book) {
  const response = await fetch('/api/book/' + book.id + '/file'); if (!response.ok) throw new Error('Could not read the image');
  const read = await readImageBytes(book.filename, new Uint8Array(await response.arrayBuffer()));
  return firstPageFacts(book.title, read.text, { textSource: 'ocr', pageCount: 1, counted: read.counted });
}

// The facts about a book's first page: { words, hasTitle, declared, textSource, pageCount }. Throws when the book cannot be examined.
export async function examineFirstPage(book) {
  const format = String(book.format || '').toUpperCase();
  if (format === 'PDF') return examinePdf(book);
  if (format === 'EPUB' || format === 'KEPUB') return examineEpub(book);
  if (['CBR', 'CBZ', 'CB7', 'CBT', 'ZIP', 'RAR', 'RAR5', '7Z'].includes(format)) return examineArchive(book);
  if (['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF'].includes(format)) return examineImage(book);
  throw new Error('Leaf does not look at the first page of ' + (book.format || 'this kind of') + ' files.');
}

// ---- The front cover read as lines (1.9.78, for Rename books based on covers: cover-names.js)
// The words of a book's front cover with the size and place of each: the recognizer's lines (every word, with its confidence, for the caller to weigh), or,
// for a PDF whose first page has text of its own, lines made from that text (each item a word, its height the type's size). Returns
// { lines, width, height, source } — the picture's size in the pixels the boxes are in; `lines` empty when the cover has no picture to read
// (an EPUB that opens on a page of text). Throws when the book cannot be opened.
// The cover read in passes (`passes`: [{scale, gray, threshold}]): as it is, and smaller — the recognizer is at home with letters of twenty to sixty pixels, and a
// title in letters two hundred pixels tall reads better at half size; the boxes of every pass are put in the pixels of the first. Grey and thresholded copies
// are for the harness that compares them.
async function linesOfCanvas(canvas, { passes = [{ scale: 1 }, { scale: 0.5 }], ...options } = {}) {
  const lines = [];
  for (const pass of passes) {
    const scale = Math.min(1, Math.max(0.2, Number(pass.scale) || 1));
    let source = canvas, made = null;
    if (scale !== 1 || pass.gray || pass.threshold) {
      made = document.createElement('canvas'); made.width = Math.max(1, Math.round(canvas.width * scale)); made.height = Math.max(1, Math.round(canvas.height * scale));
      const context = made.getContext('2d', { willReadFrequently: true }); context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'; context.fillStyle = '#fff'; context.fillRect(0, 0, made.width, made.height); context.drawImage(canvas, 0, 0, made.width, made.height);
      if (pass.gray || pass.threshold) { const image = context.getImageData(0, 0, made.width, made.height); if (pass.threshold) { const bits = thresholdImage(image, 15, 0.12); for (let i = 0; i < bits.length; i++) { const v = bits[i] ? 0 : 255; image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = v; image.data[i * 4 + 3] = 255; } } else for (let i = 0; i < image.data.length; i += 4) { const g = (image.data[i] * 299 + image.data[i + 1] * 587 + image.data[i + 2] * 114) / 1000; image.data[i] = image.data[i + 1] = image.data[i + 2] = g; } context.putImageData(image, 0, 0); }
      source = made;
    }
    try {
      const read = await recognizeCanvas(source, { mode: 'sparse', raw: true, ...options });
      for (const line of read.lines) lines.push({ ...line, pass: scale, words: line.words.map(word => ({ ...word, box: scale === 1 ? word.box : { x0: word.box.x0 / scale, y0: word.box.y0 / scale, x1: word.box.x1 / scale, y1: word.box.y1 / scale } })), box: line.box && scale !== 1 ? { x0: line.box.x0 / scale, y0: line.box.y0 / scale, x1: line.box.x1 / scale, y1: line.box.y1 / scale } : line.box });
    } finally { if (made) made.width = made.height = 1; }
  }
  return { lines, width: canvas.width, height: canvas.height, source: 'ocr' };
}
async function linesOfImageBytes(name, bytes, options = {}) {
  const mime = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : /\.bmp$/i.test(name) ? 'image/bmp' : 'image/jpeg';
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  try {
    const { canvas } = canvasFor(bitmap.width, bitmap.height), context = canvas.getContext('2d');
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    try { return await linesOfCanvas(canvas, options); } finally { canvas.width = canvas.height = 1; }
  } finally { bitmap.close(); }
}
// A PDF page's own text as lines: the items on one height make a line; each item's words share its width; the height is the type's size.
export function linesFromTextItems(items, viewport) {
  const words = [];
  for (const item of items || []) {
    const text = String(item.str || '').trim(); if (!text || !Array.isArray(item.transform)) continue;
    const height = Math.max(1, Math.abs(item.transform[3]) || item.height || 10), x = item.transform[4], top = viewport.height - item.transform[5] - height, width = Math.max(1, item.width || text.length * height * 0.5), parts = text.split(/\s+/).filter(Boolean), span = width / text.length;
    let at = x; for (const part of parts) { words.push({ text: part, confidence: 99, box: { x0: at, y0: top, x1: at + part.length * span, y1: top + height } }); at += (part.length + 1) * span; }
  }
  words.sort((a, b) => (a.box.y0 - b.box.y0) || (a.box.x0 - b.box.x0)); const lines = [];
  for (const word of words) { const last = lines[lines.length - 1]; if (last && Math.abs(word.box.y0 - last.box.y0) <= (last.box.y1 - last.box.y0) * 0.5) { last.words.push(word); last.box.x1 = Math.max(last.box.x1, word.box.x1); last.box.y1 = Math.max(last.box.y1, word.box.y1); } else lines.push({ words: [word], box: { ...word.box } }); }
  for (const line of lines) line.words.sort((a, b) => a.box.x0 - b.box.x0);
  return lines;
}
export async function readFirstPageLines(book, options = {}) {
  const format = String(book.format || '').toUpperCase(), url = '/api/book/' + book.id + '/file';
  if (format === 'PDF') {
    const documentProxy = await acquirePdfDocument(url, { url });
    try {
      const page = await documentProxy.getPage(1);
      try {
        const base = page.getViewport({ scale: 1 }), content = await page.getTextContent(), text = content.items.map(item => item.str || '').join(' ');
        if (countWords(text) >= 3) return { lines: linesFromTextItems(content.items, base), width: base.width, height: base.height, source: 'layer' };
        const { canvas, scale } = canvasFor(base.width, base.height), viewport = page.getViewport({ scale }), context = canvas.getContext('2d');
        context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        await paintFirstPage(page, context, viewport);
        try { return await linesOfCanvas(canvas, options); } finally { canvas.width = canvas.height = 1; }
      } finally { page.cleanup(); }
    } finally { releasePdfDocument(url); }
  }
  if (format === 'EPUB' || format === 'KEPUB') {
    const publication = await openEpubDocument(await fetchBookBytes(url));
    try {
      let declared = null; try { await publication.loaded.cover; if (publication.cover && rasterImage.test(publication.cover)) declared = publication.cover; } catch {}
      const section = publication.spine?.spineItems?.[0]; let text = '', image = null;
      if (section) { try { const contents = await section.load(publication.load.bind(publication)); text = contents?.body?.textContent || contents?.documentElement?.textContent || ''; const node = contents?.querySelector?.('img[src],image'), src = node?.getAttribute('src') || node?.getAttribute('xlink:href') || node?.getAttribute('href'); if (src && !/^(data|https?|blob):/i.test(src)) image = new URL(src, 'file://' + section.url).pathname; } catch {} }
      const picture = declared || (countWords(text) <= WORD_LIMIT && image && rasterImage.test(image) ? image : null);
      if (picture) { const blob = await publication.archive?.getBlob(picture); if (blob) return linesOfImageBytes(picture, new Uint8Array(await blob.arrayBuffer()), options); }
      return { lines: [], width: 0, height: 0, source: 'text' };
    } finally { publication.destroy(); }
  }
  if (['CBR', 'CBZ', 'CB7', 'CBT', 'ZIP', 'RAR', 'RAR5', '7Z'].includes(format)) {
    const archive = await openArchive(url, book.filename, { bytes: book.bytes, peek: true });
    try {
      const files = await archiveImageEntries(archive); if (!files.length) throw new Error('The archive has no image pages');
      let lastError = null;
      for (const entry of files.slice(0, 3)) { try { const file = await entry.file.extract(); return await linesOfImageBytes(entry.path + entry.file.name, new Uint8Array(await file.arrayBuffer()), options); } catch (error) { lastError = error; } }
      throw new Error('The first pages could not be decoded as images' + (lastError?.message ? ' (' + lastError.message + ')' : ''));
    } finally { await archive.close(); }
  }
  if (['JPG', 'JPEG', 'PNG', 'GIF', 'WEBP', 'BMP', 'AVIF'].includes(format)) {
    const response = await fetch(url); if (!response.ok) throw new Error('Could not read the image');
    return linesOfImageBytes(book.filename, new Uint8Array(await response.arrayBuffer()), options);
  }
  throw new Error('Leaf does not read the cover of ' + (book.format || 'this kind of') + ' files.');
}
