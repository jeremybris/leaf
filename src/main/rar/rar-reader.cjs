'use strict';
// Reads a RAR archive (a .cbr comic) FROM DISK, a page at a time, with the official UnRAR engine (node-unrar-js's file extractor). The archive is never held in memory, so its size does not matter:
// the engine inside the page can address at most 2 GiB and the browser will not hand it a file over 2 GiB at all, which is why a 2.16 GB comic could not be opened that way.
//   list(file)           -> { solid, encrypted, entries: [{ position, name, size, unique, encrypted }] }   every file of the archive (the page decides which are pictures)
//   read(file, position) -> { name, bytes }                                                              one file, extracted to a private temporary folder and read back
// The engine is one shared instance that serves one archive at a time, so every call here waits for the one before it.
//
// The archive is not to be trusted (a comic from anywhere). What it can make the engine do is limited here: every file the engine creates is called "page" in a private folder (whatever its name says), the engine may open
// nothing but the archive itself (a RAR can contain "file copy" records that name another file to read, which would otherwise be any file on the computer), and it may write no more than one page's worth of bytes.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const MAX_PAGE_BYTES = 256 * 1024 * 1024;   // a page is a picture: one bigger than this is refused rather than read into memory
const RAR_SIGNATURE = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07];
const LIST_CACHE = 6, UNKNOWN_SIZE = 2 ** 53, GENERIC = 'This RAR archive could not be read.';

class RarReadError extends Error {
  constructor(message, code, detail) { super(message); this.name = 'RarReadError'; this.code = code; if (detail) this.detail = detail; }
}
// codes: 'password' (encrypted), 'damaged' (also: an archive that wants something outside itself), 'too-large', 'missing' (the book file is gone), 'no-page' (that page is not in the archive), 'failed'.
// What is said is fixed text: the engine's and the system's own messages can hold paths of this computer, so they are kept in .detail (for the log) and never sent on.
function translate(error) {
  if (error instanceof RarReadError) return error;
  const reason = error && error.reason || '', message = error && error.message || '';
  if (reason === 'ERAR_MISSING_PASSWORD' || reason === 'ERAR_BAD_PASSWORD') return new RarReadError('This RAR archive is password protected, which Leaf cannot open.', 'password', message);
  if (['ERAR_BAD_DATA', 'ERAR_BAD_ARCHIVE', 'ERAR_UNKNOWN_FORMAT', 'ERAR_EREAD', 'ERAR_EOPEN'].includes(reason)) return new RarReadError('This RAR archive is damaged or incomplete and could not be read.', 'damaged', message);
  return new RarReadError(GENERIC, 'failed', message);
}

function isRarFile(file, fsImpl = fs) {
  let fd = null;
  try { fd = fsImpl.openSync(file, 'r'); const head = Buffer.alloc(RAR_SIGNATURE.length), count = fsImpl.readSync(fd, head, 0, head.length, 0); return count === head.length && RAR_SIGNATURE.every((byte, index) => head[index] === byte); }
  catch { return false; }
  finally { if (fd !== null) { try { fsImpl.closeSync(fd); } catch {} } }
}

// Private folders left behind by a Leaf that was stopped in the middle of a page are removed (older than a few minutes, so a page being unpacked right now is never touched).
function sweepStale(tmpRoot, olderThanMs = 2 * 60 * 1000, fsImpl = fs, now = Date.now()) {
  let removed = 0;
  try {
    for (const name of fsImpl.readdirSync(tmpRoot)) {
      if (!/^p-/.test(name)) continue;
      const folder = path.join(tmpRoot, name);
      try { if (now - fsImpl.statSync(folder).mtimeMs >= olderThanMs) { fsImpl.rmSync(folder, { recursive: true, force: true }); removed++; } } catch {}
    }
  } catch {}
  return removed;
}
// Every running Leaf keeps its private folders under its own number (<root>/<pid>), so that one never touches another's; the folders of Leafs that are no longer running are removed.
function sweepDeadInstances(root, ownPid = process.pid, alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return !!error && error.code === 'EPERM'; } }, fsImpl = fs) {
  let removed = 0;
  try {
    for (const name of fsImpl.readdirSync(root)) {
      if (!/^\d+$/.test(name) || Number(name) === ownPid || alive(Number(name))) continue;
      try { fsImpl.rmSync(path.join(root, name), { recursive: true, force: true }); removed++; } catch {}
    }
  } catch {}
  return removed;
}

function createRarReader({ unrar, fsImpl = fs, tmpRoot = path.join(os.tmpdir(), 'leaf-rar'), maxPageBytes = MAX_PAGE_BYTES } = {}) {
  const { createExtractorFromFile } = unrar, lists = new Map();
  let queue = Promise.resolve();
  const serial = task => { const run = queue.then(task, task); queue = run.then(() => {}, () => {}); return run; };
  const stampOf = file => {
    try { const stat = fsImpl.statSync(file); return file + '|' + stat.size + '|' + stat.mtimeMs; }
    catch (error) { throw error && (error.code === 'ENOENT' || error.code === 'ENOTDIR') ? new RarReadError('This book file is no longer available.', 'missing') : error; }
  };
  // The engine reaches the disk through the extractor's open() and write(): open() is allowed for the archive itself only, write() for one page's worth of bytes (a page whose size the archive does not say, or says wrongly, is stopped here).
  function guard(extractor, file, limit) {
    const realOpen = extractor.open.bind(extractor), realWrite = extractor.write.bind(extractor), state = { exceeded: false, refused: false, written: 0 };
    extractor.open = name => { if (name !== file) { state.refused = true; return 0; } return realOpen(name); };   // 0 is the engine's own "cannot open": it fails cleanly and closes the archive (an exception thrown from here would leave it open)
    extractor.write = (fd, buffer, size) => { state.written += size; if (state.written > limit) { state.exceeded = true; return false; } return realWrite(fd, buffer, size); };
    return state;
  }
  const tooLarge = () => new RarReadError('This page is too large to read (over ' + Math.round(maxPageBytes / 1048576) + ' MB).', 'too-large');
  // (the engine does not give back what it had taken for a page whose "file copy" source it was refused: about 1.5 MB each; the client replaces the worker after a number of these, see .leaky)
  const refersElsewhere = () => Object.assign(new RarReadError('This RAR archive refers to other files, which Leaf will not read.', 'damaged'), { leaky: true });

  async function listNow(file) {
    const key = stampOf(file), known = lists.get(key); if (known) { lists.delete(key); lists.set(key, known); return known; }
    const extractor = await createExtractorFromFile({ filepath: file, targetPath: tmpRoot, filenameTransform: () => 'page' }); guard(extractor, file, 0);
    const { arcHeader, fileHeaders } = extractor.getFileList(), headers = []; let position = 0;
    for (const header of fileHeaders) headers.push({ position: position++, name: header.name, size: header.unpSize >= UNKNOWN_SIZE ? 0 : header.unpSize, directory: !!header.flags.directory, encrypted: !!header.flags.encrypted });
    const counts = new Map(); for (const header of headers) counts.set(header.name, (counts.get(header.name) || 0) + 1);   // folders count too: a file with the name of a folder is not the only one of that name
    const entries = headers.filter(header => !header.directory).map(header => ({ position: header.position, name: header.name, size: header.size, unique: counts.get(header.name) === 1, encrypted: header.encrypted }));
    const list = { solid: !!arcHeader.flags.solid, encrypted: !!arcHeader.flags.headerEncrypted, entries };
    lists.set(key, list); while (lists.size > LIST_CACHE) lists.delete(lists.keys().next().value);
    return list;
  }
  async function readNow(file, position) {
    const list = await listNow(file), entry = list.entries.find(candidate => candidate.position === position);
    if (!entry) throw new RarReadError('This page is not in the archive.', 'no-page');
    if (entry.size > maxPageBytes) throw tooLarge();
    fsImpl.mkdirSync(tmpRoot, { recursive: true });
    const folder = fsImpl.mkdtempSync(path.join(tmpRoot, 'p-'));   // every file the engine makes is called "page" in this folder, whatever the archive says: a name such as ../../x cannot make it write anywhere else
    try {
      const extractor = await createExtractorFromFile({ filepath: file, targetPath: folder, filenameTransform: () => 'page' }), limits = guard(extractor, file, maxPageBytes); let ordinal = -1;
      try {
        const { files } = extractor.extract({ files: entry.unique ? [entry.name] : () => ++ordinal === position });   // by name, which also stops the engine at that file; by place when the name is not the only one
        for (const item of files) { void item; }
      } catch (error) { if (limits.refused) throw refersElsewhere(); if (limits.exceeded) throw tooLarge(); throw error; }
      if (limits.refused) throw refersElsewhere();
      if (limits.exceeded) throw tooLarge();
      const out = path.join(folder, 'page');
      if (!fsImpl.existsSync(out)) throw new RarReadError('This page could not be extracted from the archive.', 'damaged');   // the engine made nothing of it: a link, or some other kind of entry that is not a file of the archive
      return { name: entry.name, bytes: fsImpl.readFileSync(out) };
    } finally { try { fsImpl.rmSync(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }); } catch {} }
  }
  return {
    list: file => serial(() => listNow(file)).catch(error => { throw translate(error); }),
    read: (file, position) => serial(() => readNow(file, position)).catch(error => { throw translate(error); }),
  };
}

module.exports = { createRarReader, isRarFile, sweepStale, sweepDeadInstances, translate, RarReadError, MAX_PAGE_BYTES };
