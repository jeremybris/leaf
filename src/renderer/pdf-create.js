// Create PDF (Settings > PDF Tools), the parts that run in the window: pictures as the pages of a PDF (pictures-pdf.js does the PDF itself and keeps JPEGs as they are), blank pages, several PDFs as one. Texts, HTML pages and Markdown files
// are printed to PDFs by the program (src/main/pdftools/create.cjs); this file only joins and names what comes back.
import * as C from '@cantoo/pdf-lib';
import { picturesPdf, jpegInfo, isJpeg } from './pictures-pdf.js';

export const PAPERS = { A3: [841.89, 1190.55], A4: [595.28, 841.89], A5: [419.53, 595.28], Letter: [612, 792], Legal: [612, 1008], Tabloid: [792, 1224] };
export const MM = 72 / 25.4;
export const MAX_BLANK_PAGES = 1000;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const naturalCompare = (a, b) => collator.compare(String(a), String(b));

// The size of a page in points: a paper and an orientation ('portrait' | 'landscape'); a custom size comes in millimetres.
export function pageSize({ paper = 'A4', orientation = 'portrait', widthMm, heightMm } = {}) {
  let [width, height] = paper === 'Custom' ? [Number(widthMm) * MM, Number(heightMm) * MM] : (PAPERS[paper] || PAPERS.A4);
  if (!(width > 0 && height > 0)) [width, height] = PAPERS.A4;
  return orientation === 'landscape' ? { width: Math.max(width, height), height: Math.min(width, height) } : { width: Math.min(width, height), height: Math.max(width, height) };
}
// The name of a PDF made from several files: the first one's, and how many more went in ("Notes and 3 more").
export function outputName(names) {
  const list = (names || []).filter(Boolean); if (!list.length) return 'PDF';
  const base = baseName(list[0]), more = list.length - 1;
  return more > 0 ? base + ' and ' + more + ' more' : base;
}
export const baseName = name => String(name || '').replace(/(.)\.[^.\\/]{1,10}$/, '$1').trim() || 'PDF';   // (a name that is only an extension, like .hidden, is kept whole)

const BACKGROUNDS = { white: null, cream: [0.99, 0.97, 0.9], gray: [0.93, 0.93, 0.93], blue: [0.9, 0.94, 0.99] };
export const BLANK_COLORS = [['white', 'White'], ['cream', 'Cream'], ['gray', 'Light Gray'], ['blue', 'Light Blue']];
// Blank pages: count pages of the size, in one color. -> the PDF as bytes
export async function blankPdf({ paper, orientation, widthMm, heightMm, count = 1, color = 'white' } = {}) {
  const pages = Math.round(Number(count)); if (!(pages >= 1 && pages <= MAX_BLANK_PAGES)) throw new Error('The number of pages must be from 1 to ' + MAX_BLANK_PAGES + '.');
  const { width, height } = pageSize({ paper, orientation, widthMm, heightMm }); if (width < 20 || height < 20 || width > 14400 || height > 14400) throw new Error('A page must be from 7 mm to 5 meters on each side.');
  const doc = await C.PDFDocument.create(), fill = BACKGROUNDS[color] || null;
  for (let i = 0; i < pages; i++) { const page = doc.addPage([width, height]); if (fill) page.drawRectangle({ x: 0, y: 0, width, height, color: C.rgb(fill[0], fill[1], fill[2]) }); }
  doc.setTitle('Blank'); doc.setProducer('Leaf Book Library'); return doc.save();
}
// The places links go to ([page, ...] arrays of /Dest and of a GoTo action) of the pages: change(array, whatTheFirstItemIs) says if it could be changed; a link that cannot go anywhere is taken off.
// Copying pages copies a page a link goes to as another page that is not in the document; so before the copy the first item is the number of the page, after it the new page.
function eachLink(doc, pages, change, numbers = false) {
  const context = doc.context, Name = C.PDFName.of;
  for (const page of pages) {
    const annots = page.node.Annots?.(); if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const annot = context.lookupMaybe(annots.get(i), C.PDFDict); if (!annot) continue;
      const action = context.lookupMaybe(annot.get(Name('A')), C.PDFDict), goTo = action && String(action.get(Name('S'))) === '/GoTo';
      for (const [holder, key] of [[annot, 'Dest'], ...(goTo ? [[action, 'D']] : [])]) {
        const array = context.lookupMaybe(holder.get(Name(key)), C.PDFArray); if (!array || !array.size()) continue;
        const first = array.get(0);
        if (numbers ? first instanceof C.PDFNumber : first instanceof C.PDFRef) { if (!change(array, numbers ? first.asNumber() : first)) holder.delete(Name(key)); }
      }
    }
  }
}
// Several PDFs as one, in the order given: [{ name, bytes }] -> { bytes, pages, notes }
export async function mergePdfs(list) {
  const out = await C.PDFDocument.create(), notes = []; let pages = 0;
  for (const item of list) {
    let doc;
    try { doc = await C.PDFDocument.load(item.bytes, { updateMetadata: false }); }
    catch (error) { throw new Error('"' + item.name + '" ' + ((C.EncryptedPDFError && error instanceof C.EncryptedPDFError) || /encrypted/i.test(String(error?.message)) ? 'is protected: Unlock PDF takes the protection away.' : 'cannot be read (' + String(error?.message || 'it may be damaged').slice(0, 80) + '). Repair PDF may be able to read it.')); }
    const declared = doc.catalog.lookupMaybe(C.PDFName.of('Pages'), C.PDFDict)?.lookupMaybe(C.PDFName.of('Count'), C.PDFNumber)?.asNumber();
    if (declared !== undefined && declared !== doc.getPageCount()) throw new Error('"' + item.name + '" has a damaged page list (' + doc.getPageCount() + ' of ' + declared + ' pages found). Repair PDF may be able to read it.');
    const sourcePages = doc.getPages(), index = new Map(sourcePages.map((page, number) => [page.ref.tag, number]));
    eachLink(doc, sourcePages, (array, target) => { const number = index.get(target.tag); if (number === undefined) return false; array.set(0, C.PDFNumber.of(number)); return true; });   // (the page a link goes to is a page number until the pages are copied)
    const copied = await out.copyPages(doc, doc.getPageIndices());
    eachLink(out, copied, (array, target) => { const page = copied[target]; if (!page) return false; array.set(0, page.ref); return true; }, true);
    for (const page of copied) out.addPage(page); pages += copied.length;
    if (doc.catalog.has(C.PDFName.of('Outlines'))) notes.push('The bookmarks of "' + item.name + '" are not carried over.');
  }
  if (!pages) throw new Error('There are no pages to put together.');
  out.setProducer('Leaf Book Library'); return { bytes: await out.save(), pages, notes };
}
export async function pageCountOf(bytes) { try { return (await C.PDFDocument.load(bytes, { updateMetadata: false })).getPageCount(); } catch { return 0; } }

// ---- pictures
export async function browserDecode(bytes) {   // a picture the way it was meant to be seen (turned as the camera held it), as pixels
  let bitmap; try { bitmap = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' }); } catch { throw new Error('this picture cannot be read'); }
  try { const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(bitmap, 0, 0); return { width: bitmap.width, height: bitmap.height, rgba: context.getImageData(0, 0, bitmap.width, bitmap.height).data }; } finally { bitmap.close?.(); }
}
export async function browserMeasure(bytes) {   // the width and height of a picture as it is seen
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (isJpeg(data)) { const info = jpegInfo(data); if (info.width > 0 && info.height > 0) return info.orientation >= 5 ? { width: info.height, height: info.width } : { width: info.width, height: info.height }; }
  let bitmap; try { bitmap = await createImageBitmap(new Blob([data]), { imageOrientation: 'from-image' }); } catch { throw new Error('this picture cannot be read'); }
  try { return { width: bitmap.width, height: bitmap.height }; } finally { bitmap.close?.(); }
}
// Pictures as the pages of one PDF. paper: 'fit' (each page as large as its picture at `dpi` dots per inch) or a paper (the picture fitted into it, with a margin of marginMm); orientation 'auto' (by the shape of the picture) | 'portrait' | 'landscape'.
export async function picturesToPdf(files, { paper = 'A4', orientation = 'auto', marginMm = 10, dpi = 150, title = '' } = {}, { decode = browserDecode, measure = browserMeasure } = {}) {
  if (!files.length) throw new Error('There are no pictures.');
  const margin = Math.max(0, Math.min(60, Number(marginMm) || 0)) * MM, perInch = Math.max(24, Math.min(1200, Number(dpi) || 150)), fit = paper === 'fit';
  const dims = []; if (fit || orientation === 'auto') for (const file of files) { try { dims.push(await measure(file.bytes, file.name)); } catch (error) { throw new Error('The picture "' + file.name + '" could not be read' + (error?.message ? ' (' + error.message + ')' : '') + '.'); } }
  const sizes = index => {
    if (fit) return { width: Math.max(24, dims[index].width * 72 / perInch + 2 * margin), height: Math.max(24, dims[index].height * 72 / perInch + 2 * margin) };
    const shape = orientation === 'auto' ? (dims[index].width > dims[index].height ? 'landscape' : 'portrait') : orientation;
    return pageSize({ paper, orientation: shape });
  };
  return picturesPdf(files, { sizes, decode, title, margin });
}
