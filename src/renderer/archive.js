import { Archive } from 'libarchive.js/dist/libarchive.js';
import unrarWasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';

Archive.init({ workerUrl: '/libarchive-worker-bundle.js' });

// Pages are image files; metadata that archivers add is not, even when it is named like an image:
// Mac archives carry an AppleDouble copy of every file under __MACOSX/ as "._name.jpg", plus .DS_Store.
const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp|bmp|avif)$/i, METADATA_FOLDERS = new Set(['__macosx']), METADATA_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);
export const isArchiveImage = name => {
  const parts = String(name || '').replace(/\\/g, '/').split('/'), base = parts.pop() || '';
  if (parts.some(part => METADATA_FOLDERS.has(part.toLowerCase()))) return false;
  if (base.startsWith('._') || base.startsWith('.') || METADATA_FILES.has(base.toLowerCase())) return false;
  return IMAGE_EXTENSION.test(base);
};
const imageEntries = async archive => (await archive.getFilesArray()).filter(entry => entry.file?.extract && isArchiveImage(entry.path + entry.file.name));
export const archiveImageEntries = async archive => (await imageEntries(archive))
  .sort((a, b) => (a.path + a.file.name).localeCompare(b.path + b.file.name, undefined, { numeric: true, sensitivity: 'base' }));

// RAR archives (including most .cbr files) are handled by the official UnRAR engine rather than
// libarchive. libarchive's RAR reader only implements the RAR 2.9 (v3) decompression algorithm;
// archives written by RAR 2.0 (common in older comic scans) trip its Huffman-table check and fail
// with "Prefix found". UnRAR reads every RAR version (1.5, 2.0, 2.9 and 5), including solid archives.
const RAR_SIGNATURE = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07];
async function isRarBlob(blob) {
  const head = new Uint8Array(await blob.slice(0, RAR_SIGNATURE.length).arrayBuffer());
  return head.length === RAR_SIGNATURE.length && RAR_SIGNATURE.every((byte, index) => head[index] === byte);
}
let unrarWasm = null;
function loadUnrarWasm() {
  if (!unrarWasm) unrarWasm = fetch(unrarWasmUrl).then(response => { if (!response.ok) throw new Error('The RAR engine could not be loaded.'); return response.arrayBuffer(); }).catch(error => { unrarWasm = null; throw error; });
  return unrarWasm;
}
function rarFailure(error) {
  const reason = error?.reason || '';
  if (reason === 'ERAR_MISSING_PASSWORD' || reason === 'ERAR_BAD_PASSWORD' || error?.message === 'Password for encrypted file or header is not specified') return new Error('This RAR archive is password protected, which Leaf cannot open.');
  if (reason === 'ERAR_BAD_DATA' || reason === 'ERAR_BAD_ARCHIVE' || reason === 'ERAR_UNKNOWN_FORMAT' || reason === 'ERAR_EREAD') return new Error('This RAR archive is damaged or incomplete and could not be read.');
  return error instanceof Error ? error : new Error('This RAR archive could not be read.');
}
async function openRarArchive(blob) {
  const [{ createExtractorFromData }, wasmBinary, data] = await Promise.all([import('node-unrar-js'), loadUnrarWasm(), blob.arrayBuffer()]);
  let extractor, headers;
  try { extractor = await createExtractorFromData({ wasmBinary, data }); headers = [...extractor.getFileList().fileHeaders].filter(header => !header.flags.directory); }
  catch (error) { throw rarFailure(error); }
  const blobFor = (name, bytes) => new File([bytes], name.split('/').pop() || name);
  // Extract a set of entries in one pass through the archive, in archive order. This matters for
  // solid archives, where reaching a file means decompressing everything before it.
  const extractFiles = async (names, onProgress = () => {}) => {
    const wanted = new Set(names), results = new Map();
    try {
      let count = 0;
      for (const item of extractor.extract({ files: header => wanted.has(header.name) }).files) {
        results.set(item.fileHeader.name, blobFor(item.fileHeader.name, item.extraction || new Uint8Array(0)));
        if (++count % 3 === 0) { onProgress(count, wanted.size); await new Promise(resolve => setTimeout(resolve, 0)); }
      }
    } catch (error) { throw rarFailure(error); }
    onProgress(wanted.size, wanted.size);
    return names.map(name => results.get(name) || null);
  };
  const entries = headers.map(header => {
    const name = header.name.replace(/\\/g, '/'), slash = name.lastIndexOf('/');
    return { path: slash >= 0 ? name.slice(0, slash + 1) : '', file: { name: name.slice(slash + 1), size: header.unpSize, archiveName: header.name, extract: async () => { const [file] = await extractFiles([header.name]); if (!file) throw new Error('The page ' + name + ' could not be extracted from this RAR archive.'); return file; } } };
  });
  return { engine: 'unrar', getFilesArray: async () => entries, extractFiles, close: async () => { extractor = null; } };
}

// As a rule an archive is not read into the page (see src/main/rar and src/main/zip). The library's main program reads an archive from disk instead and gives the page the list of pages and then one picture at a time, RAR (.cbr) and ZIP (.cbz) archives both:
// what a page costs is then the cost of that page, whatever the size of the archive (a 550 MB comic took six seconds to open, and two seconds to find its cover, when the whole file was brought into the page and every picture in it unpacked first).
// And the engines in the page can address 2 GiB at most, and the browser will not hand them a file over 2 GiB at all ("The requested file could not be read"): for an archive that big there is no other way.
export const PAGE_ENGINE_LIMIT = 2 * 1024 * 1024 * 1024;
const LIBRARY_FILE_URL = /^\/api\/book\/([A-Za-z0-9]+)\/file$/;
const SERVER_KINDS = { rar: { label: 'RAR', pages: 'rar-pages', page: 'rar-page', engine: 'unrar-server' }, zip: { label: 'ZIP', pages: 'zip-pages', page: 'zip-page', engine: 'zip-server', ordinaryCodes: ['damaged', 'unsupported'] } };
// Which kind to ask about first: by the name of the file (a .cbz is a ZIP, a .cbr a RAR); the library says "not that kind" (415) when the name was wrong and the other is asked.
const serverKindsFor = filename => /\.(cbz|zip)$/i.test(String(filename || '')) ? [SERVER_KINDS.zip, SERVER_KINDS.rar] : [SERVER_KINDS.rar, SERVER_KINDS.zip];
// null: not an archive of this kind (the next kind is asked); NOT_FOUND: the library does not know the route (the next kind is asked, in case it knows that one); ORDINARY: this is the library's last word, read it the ordinary way
const ORDINARY = 'ordinary', NOT_FOUND = 'not-found';
// `peek`: the page only wants to look (count the pages, take the cover, read the first pages for the details of the book), not to read the book.
async function openServerArchive(kind, bookId, bytes, peek) {
  const response = await fetch('/api/book/' + bookId + '/' + kind.pages);
  if (response.status === 404) return NOT_FOUND;   // a library that does not know this yet (a computer that runs an older Leaf), or does not have the book
  const refuse = reply => new Error(reply.error || 'This ' + kind.label + ' archive could not be read from the library.');
  if (response.status === 415) {   // not an archive of this kind, or (from a ZIP) one none of whose pictures the library can unpack
    const reply = await response.json().catch(() => ({}));
    if (!reply.unsupported) return null;
    if (bytes >= PAGE_ENGINE_LIMIT) throw refuse(reply);   // the page's own engine cannot take a file this big
    return ORDINARY;
  }
  if (!response.ok) {
    const reply = await response.json().catch(() => ({}));
    // A library whose reader failed (a 500: it could not start its worker, say) leaves the book to the page's own engine, which can take it below 2 GiB, as it did before the library read the pages of every archive. (A 502 or 503 is the connection to a shared library, which
    // the page's own engine would meet too: its words are said at once.) A ZIP whose table of contents cannot be read (a download that was cut short, say) or that says it is split (one file of a joined archive may) can still be read by the page's own engine, which goes through the file from its first byte.
    // A password, or a file that is gone, is said at once.
    if (bytes < PAGE_ENGINE_LIMIT && (response.status === 500 || reply.code === 'failed' || (kind.ordinaryCodes && kind.ordinaryCodes.includes(reply.code)))) return ORDINARY;
    throw refuse(reply);
  }
  const reply = await response.json();
  // A solid archive (its pages compressed together) means unpacking everything before a page every time that page is asked for: to read the book, the page's own engine does it in one pass, which is the better way.
  // To look (the number of pages, the first page) is cheap in any archive, solid or not.
  if (reply.solid && !peek && bytes < PAGE_ENGINE_LIMIT) return ORDINARY;
  // Pictures the library cannot unpack (a ZIP with some of them compressed in a way it does not do, a page bigger than the library reads): the page's own engine reads the whole archive, where it can.
  if (reply.unreadable > 0 && bytes < PAGE_ENGINE_LIMIT) return ORDINARY;
  const entries = (Array.isArray(reply.pages) ? reply.pages : []).map(page => {
    const name = String(page.name || '').replace(/\\/g, '/'), slash = name.lastIndexOf('/'), base = name.slice(slash + 1), url = '/api/book/' + bookId + '/' + kind.page + '?i=' + page.position;
    return { path: slash >= 0 ? name.slice(0, slash + 1) : '', file: { name: base, size: page.size, url, extract: async () => { const picture = await fetch(url); if (!picture.ok) throw new Error('The page ' + name + ' could not be read from the library.'); return new File([await picture.blob()], base); } } };
  });
  return { engine: kind.engine, getFilesArray: async () => entries, close: async () => {} };
}

export async function openArchive(source, filename, { bytes = 0, peek = false } = {}) {
  if (typeof source === 'string') {
    const match = LIBRARY_FILE_URL.exec(source);
    if (match) {
      const kinds = serverKindsFor(filename); let unknown = 0;
      for (const kind of kinds) { const served = await openServerArchive(kind, match[1], bytes, peek); if (served === ORDINARY) break; if (served === NOT_FOUND) { unknown++; continue; } if (served) return served; }
      // too big for the page's own engine, and the library cannot read it in pieces either: say so at once, rather than download two gigabytes to fail at the end of it
      if (bytes >= PAGE_ENGINE_LIMIT) throw new Error(unknown === kinds.length ? 'This archive is over 2 GB, and this library cannot read an archive that big in pieces. If the library is shared from another computer, that computer needs the latest Leaf.' : 'This archive is over 2 GB, and the library could not read it in pieces. Only ZIP (.cbz) and RAR (.cbr) archives that big can be read.');
    }
  }
  let blob = source;
  if (typeof source === 'string') {
    const response = await fetch(source);
    if (!response.ok) throw new Error('This archive could not be read from the library.');
    blob = await response.blob();
  }
  if (await isRarBlob(blob)) return openRarArchive(blob);
  return Archive.open(blob instanceof File ? blob : new File([blob], filename || 'book.archive'));
}

export async function extractArchiveImages(archive, onProgress = () => {}) {
  const records = [];
  try {
    const entries = await archiveImageEntries(archive);
    if (archive.engine === 'unrar-server' || archive.engine === 'zip-server') {
      onProgress(entries.length, entries.length);
      return entries.map(entry => ({ name: entry.path + entry.file.name, url: entry.file.url, size: entry.file.size }));   // addresses, not bytes: a page is fetched when it is shown
    }
    if (archive.engine === 'unrar') {
      const names = entries.map(entry => entry.file.archiveName), files = await archive.extractFiles(names, onProgress);
      for (let index = 0; index < files.length; index++) if (files[index]) records.push({ name: entries[index].path + entries[index].file.name, data: new Uint8Array(await files[index].arrayBuffer()) });
      return records;
    }
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index], file = await entry.file.extract();
      records.push({ name: entry.path + entry.file.name, data: new Uint8Array(await file.arrayBuffer()) });
      if ((index + 1) % 3 === 0) {
        onProgress(index + 1, entries.length);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    onProgress(entries.length, entries.length);
    return records;
  } finally { await archive.close(); }
}

export async function getArchivePageCount(archive) {
  try { return (await imageEntries(archive)).length; }   // (counted, not put in order)
  finally { await archive.close(); }
}
