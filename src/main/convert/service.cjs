'use strict';
// The Convert tab's side in the program: the files that were chosen (each is given a token; nothing but a chosen file is ever read), conversions made from bytes in a worker thread, and "sessions" for the conversions in which the window takes part
// (PDF -> comic or pictures, comic or pictures -> PDF, MOBI -> KEPUB): the window sends or fetches pictures and pieces, the program writes the result. The module has no Electron in it: the worker, the file system and the zip reader are given.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const formats = require('./formats.cjs');
const output = require('./output.cjs');
const { ZipFileWriter } = require('./zip.cjs');
const { PdfFileWriter, classifyImage } = require('./pdf-write.cjs');
const packageToKepub = (...args) => require('./engine.cjs').packageToKepub(...args);   // (2.0: the converters are loaded at the first conversion)

class ServiceError extends Error { constructor(message, code = 'failed') { super(message); this.name = 'ServiceError'; this.code = code; } }
const PICTURE = /\.(jpe?g|png|gif|webp|bmp|avif)$/i;
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const MAX_PICTURES = 20000;

function createConvertService({ fsImpl = fs, tmpRoot = path.join(os.tmpdir(), 'leaf-convert'), runner, zipReader, log = () => {} } = {}) {
  const fsp = fsImpl.promises;
  const files = new Map(), outputs = new Set(), sessions = new Map();
  let running = null, counter = 0, disposed = false;
  const tmpDir = path.join(tmpRoot, String(process.pid));

  // ---- files
  async function addPaths(paths, from) {
    const added = [], rejected = [];
    for (const raw of Array.isArray(paths) ? paths.slice(0, 5000) : []) {
      const file = path.resolve(String(raw)), name = path.basename(file);
      let stat; try { stat = await fsp.stat(file); } catch { rejected.push({ name, reason: 'The file is not there.' }); continue; }
      if (!stat.isFile()) { rejected.push({ name, reason: 'This is not a file.' }); continue; }
      if (from && !formats.formatOfName(name, from)) { rejected.push({ name, reason: 'This is not a ' + formats.FORMATS[from].label + ' file.' }); continue; }
      const known = [...files.values()].find(item => item.path.toLowerCase() === file.toLowerCase());
      const entry = known || { token: crypto.randomBytes(8).toString('hex'), path: file, name, size: stat.size };
      entry.size = stat.size; files.set(entry.token, entry);
      added.push({ token: entry.token, name, size: stat.size, folder: path.dirname(file) });
    }
    return { added, rejected };
  }
  const fileOf = token => { const entry = files.get(String(token)); if (!entry) throw new ServiceError('This file is not in the list any more.', 'no-file'); return entry; };
  const sourcePath = token => { const entry = files.get(String(token)); return entry ? entry.path : null; };
  const forget = tokens => { for (const token of tokens || []) files.delete(String(token)); };

  async function destination(entry, outputSpec) {
    const dir = outputSpec && outputSpec.mode === 'folder' && outputSpec.folder ? path.resolve(String(outputSpec.folder)) : path.dirname(entry.path);
    const problem = await output.checkFolder(dir, fsImpl);
    if (problem) throw new ServiceError(problem, 'folder');
    return dir;
  }

  // ---- conversions made from bytes
  async function run({ conversion: id, token, output: outputSpec, options: given }) {
    if (disposed) throw new ServiceError('Leaf is closing.', 'closing');
    const conversion = formats.conversionById(id);
    if (!conversion || conversion.engine !== 'bytes') throw new ServiceError('This conversion cannot be run this way.', 'bad-conversion');
    const entry = fileOf(token), options = formats.cleanOptions(conversion, given);
    if (running) throw new ServiceError('A conversion is already running.', 'busy');
    const dir = await destination(entry, outputSpec);
    const job = running = { cancelled: false, stop: null };
    try {
      const result = await runner({ id, file: entry.path, job });
      if (job.cancelled) throw new ServiceError('Stopped.', 'cancelled');
      const base = output.safeName(formats.baseName(entry.name, conversion.from), 'Converted'), ext = formats.outputExtension(conversion.to, options);
      const written = await output.writeUnique(dir, base, ext, Buffer.from(result.data.buffer ? result.data : result.data), fsImpl);
      outputs.add(written);
      return { ok: true, output: written, name: path.basename(written), bytes: result.data.length, notes: result.notes || [] };
    } catch (error) {
      if (job.cancelled && !(error instanceof ServiceError && error.code === 'cancelled')) throw new ServiceError('Stopped.', 'cancelled');
      throw error;
    } finally { running = null; }
  }
  function cancel() {
    if (running) { running.cancelled = true; try { if (running.stop) running.stop(); } catch {} }
    for (const session of [...sessions.values()]) abortSession(session.id).catch(() => {});
    return { ok: true };
  }

  // ---- sessions
  const sessionOf = id => { const session = sessions.get(String(id)); if (!session) throw new ServiceError('This conversion is not running any more.', 'no-session'); return session; };
  async function sessionDir(session) { if (!session.dir) { session.dir = path.join(tmpDir, session.id); await fsp.mkdir(session.dir, { recursive: true }); } return session.dir; }
  // The calls that change a session run one after the other: a page that is being written is finished before an abort cleans up (so the folder is really emptied), and a PDF that is being written sees the abort.
  const serial = (session, work) => { const run = (session.chain || Promise.resolve()).then(work); session.chain = run.catch(() => {}); return run; };
  const stopped = () => new ServiceError('Stopped.', 'cancelled');

  async function begin({ conversion: id, tokens, output: outputSpec, options: given, pageCount }) {
    if (disposed) throw new ServiceError('Leaf is closing.', 'closing');
    const conversion = formats.conversionById(id);
    if (!conversion || conversion.engine === 'bytes') throw new ServiceError('This conversion cannot be run this way.', 'bad-conversion');
    const entries = (Array.isArray(tokens) ? tokens : [tokens]).map(fileOf);
    if (!entries.length) throw new ServiceError('There is no file to convert.', 'no-file');
    const options = formats.cleanOptions(conversion, given), first = entries[0], dir = await destination(first, outputSpec);
    const session = { id: 's' + (++counter) + '-' + crypto.randomBytes(3).toString('hex'), conversion, options, dir: null, target: dir, entries, first, closed: false, notes: [] };
    if (conversion.id === 'pdf-cbz') {
      const count = Math.floor(Number(pageCount));
      if (!(count > 0) || count > MAX_PICTURES) throw new ServiceError('The PDF has no pages that can be converted.', 'bad-count');
      session.kind = 'cbz'; session.count = count; session.next = 0; session.digits = Math.max(3, String(count).length);
      session.temp = output.tempName(dir, formats.baseName(first.name, 'pdf')); session.writer = await ZipFileWriter.create(session.temp);
    } else if (conversion.id === 'pdf-images') {
      const count = Math.floor(Number(pageCount));
      if (!(count > 0) || count > MAX_PICTURES) throw new ServiceError('The PDF has no pages that can be converted.', 'bad-count');
      session.kind = 'images'; session.count = count; session.next = 0; session.digits = Math.max(3, String(count).length);
      session.folder = await output.makeFolder(dir, output.safeName(formats.baseName(first.name, 'pdf'), 'Pages'), fsImpl);
    } else if (conversion.id === 'cbz-pdf') {
      session.kind = 'pdf'; session.images = await listComic(first.path);
    } else if (conversion.id === 'images-pdf') {
      session.kind = 'pdf'; session.images = entries.map(entry => ({ name: entry.name, file: entry.path })).sort((a, b) => natural(a.name, b.name));
      if (session.images.length > MAX_PICTURES) throw new ServiceError('There are too many pictures.', 'too-many');
      const parents = new Set(entries.map(entry => path.dirname(entry.path).toLowerCase()));
      session.title = entries.length === 1 ? path.parse(first.name).name : parents.size === 1 ? path.basename(path.dirname(first.path)) || formats.baseName(first.name, 'images') : formats.baseName(session.images[0].name, 'images');
    } else if (conversion.id === 'mobi-kepub') {
      session.kind = 'package'; session.resources = []; session.pack = null;
    } else throw new ServiceError('This conversion cannot be run this way.', 'bad-conversion');
    sessions.set(session.id, session);
    return { id: session.id, kind: session.kind, count: session.images ? session.images.length : session.count || 0 };
  }

  async function listComic(file) {
    if (!zipReader) throw new ServiceError('Comic archives cannot be read here.', 'unsupported');
    let list; try { list = await zipReader.list(file); } catch (error) { throw new ServiceError(error && error.message || 'The comic archive cannot be read.', 'unreadable'); }
    const entries = list.entries.filter(entry => PICTURE.test(entry.name) && !/(^|\/)(__MACOSX|\.)/.test(entry.name) && !/(^|\/)(thumbs\.db|desktop\.ini)$/i.test(entry.name))
      .sort((a, b) => natural(a.name, b.name));
    if (!entries.length) throw new ServiceError('There are no pictures in this comic archive.', 'empty');
    if (entries.length > MAX_PICTURES) throw new ServiceError('There are too many pictures in this comic archive.', 'too-many');
    return entries.map(entry => ({ name: entry.name, size: entry.size, zip: file, position: entry.position, readable: entry.readable }));
  }
  async function imageBytes(session, index) {
    const image = session.images[index];
    if (!image) throw new ServiceError('There is no such picture.', 'no-page');
    if (image.replacement) return fsp.readFile(image.replacement);
    if (image.file) return fsp.readFile(image.file);
    if (!image.readable) throw new ServiceError('The picture "' + image.name + '" cannot be read from the archive.', 'unreadable');
    return (await zipReader.read(image.zip, image.position)).bytes;
  }
  // What the pictures of a PDF session are, and which of them the PDF cannot hold as they are (the window turns those into PNG).
  async function images(id) {
    const session = sessionOf(id);
    if (session.kind !== 'pdf') throw new ServiceError('This conversion has no pictures to list.', 'bad-conversion');
    const out = [];
    for (let index = 0; index < session.images.length; index++) {
      const image = session.images[index];
      if (!image.info) { try { image.info = classifyImage(await imageBytes(session, index)); } catch (error) { image.info = { kind: 'unknown', embeddable: false, width: 0, height: 0, reason: error && error.message || 'unreadable' }; image.broken = true; } }
      out.push({ index, name: image.name, size: image.size, kind: image.info.kind, embeddable: image.info.embeddable, width: image.info.width, height: image.info.height, reason: image.info.reason || '', broken: !!image.broken });
    }
    return out;
  }
  const image = (id, index) => imageBytes(sessionOf(id), Number(index));
  async function replaceImage(id, index, data) {
    const session = sessionOf(id), at = Number(index);
    return serial(session, async () => {
      if (session.aborted) throw stopped();
      if (session.kind !== 'pdf' || !session.images[at]) throw new ServiceError('There is no such picture.', 'no-page');
      const info = classifyImage(data);
      if (!info.embeddable) throw new ServiceError('That picture cannot go into a PDF either (' + (info.reason || 'unknown') + ').', 'bad-picture');
      const dir = await sessionDir(session), file = path.join(dir, 'p' + at + '.' + (info.kind === 'jpeg' ? 'jpg' : 'png'));
      await fsp.writeFile(file, data); session.images[at].replacement = file; session.images[at].info = info; session.images[at].broken = false;
      return { ok: true };
    });
  }
  async function putPage(id, index, data, ext) {
    const session = sessionOf(id), at = Number(index);
    if (session.kind !== 'cbz' && session.kind !== 'images') throw new ServiceError('This conversion takes no pages.', 'bad-conversion');
    if (!Buffer.isBuffer(data) || !data.length) throw new ServiceError('The page is empty.', 'bad-page');
    return serial(session, async () => {
      if (session.aborted) throw stopped();
      if (at !== session.next || at >= session.count) throw new ServiceError('The pages must come in order.', 'bad-order');
      const extension = ext === 'png' ? 'png' : 'jpg', name = String(at + 1).padStart(session.digits, '0') + '.' + extension;
      if (session.kind === 'cbz') await session.writer.add(name, data, { store: true });
      else await fsp.writeFile(path.join(session.folder, name), data, { flag: 'wx' });
      session.next++;
      return { ok: true, pages: session.next };
    });
  }
  async function putResource(id, name, type, data) {
    const session = sessionOf(id);
    if (session.kind !== 'package') throw new ServiceError('This conversion takes no pieces.', 'bad-conversion');
    const clean = String(name || '').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
    if (!clean || !Buffer.isBuffer(data) || !data.length) throw new ServiceError('The piece is empty.', 'bad-page');
    return serial(session, async () => {
      if (session.aborted) throw stopped();
      const dir = await sessionDir(session), file = path.join(dir, 'r' + session.resources.length + '-' + clean);
      await fsp.writeFile(file, data); session.resources.push({ name: clean, type: String(type || 'application/octet-stream').slice(0, 80), file });
      return { ok: true };
    });
  }
  async function putPackage(id, pack) {
    const session = sessionOf(id);
    if (session.kind !== 'package') throw new ServiceError('This conversion takes no text.', 'bad-conversion');
    return serial(session, async () => {
      if (session.aborted) throw stopped();
      session.pack = pack && typeof pack === 'object' ? pack : null;
      return { ok: true };
    });
  }

  async function finish(id) {
    const session = sessionOf(id);
    if (session.closed) throw new ServiceError('This conversion is finished.', 'no-session');
    session.closed = true;
    return serial(session, async () => {
      try {
        if (session.aborted) throw stopped();
        let result;
        if (session.kind === 'cbz') {
          if (session.next !== session.count) throw new ServiceError('Not every page was made (' + session.next + ' of ' + session.count + ').', 'incomplete');
          await session.writer.close();
          if (session.aborted) throw stopped();
          const written = await output.commit(session.temp, session.target, output.safeName(formats.baseName(session.first.name, 'pdf'), 'Comic'), '.cbz', fsImpl);
          session.temp = null;
          result = { ok: true, output: written, name: path.basename(written), pages: session.count };
        } else if (session.kind === 'images') {
          if (session.next !== session.count) throw new ServiceError('Not every page was made (' + session.next + ' of ' + session.count + ').', 'incomplete');
          result = { ok: true, output: session.folder, name: path.basename(session.folder), pages: session.count, folder: true };
        } else if (session.kind === 'pdf') {
          const title = session.title || formats.baseName(session.first.name, session.conversion.from === 'cbz' ? 'cbz' : 'images');
          const temp = output.tempName(session.target, title), writer = await PdfFileWriter.create(temp, { size: session.options.pageSize, title });
          session.temp = temp;
          try {
            for (let index = 0; index < session.images.length; index++) {
              if (session.aborted) throw stopped();
              if (!session.images[index].info || !session.images[index].info.embeddable) { const info = classifyImage(await imageBytes(session, index)); session.images[index].info = info; if (!info.embeddable) throw new ServiceError('The picture "' + session.images[index].name + '" could not be put into the PDF (' + (info.reason || 'unknown') + ').', 'bad-picture'); }
              await writer.addPage(await imageBytes(session, index));
            }
            if (session.aborted) throw stopped();
            await writer.close();
          } catch (error) { await writer.abort(); throw error; }
          const written = await output.commit(temp, session.target, output.safeName(title, 'Pictures'), '.pdf', fsImpl);
          session.temp = null;
          result = { ok: true, output: written, name: path.basename(written), pages: session.images.length };
        } else {
          const pack = session.pack || {}, resources = [];
          for (const resource of session.resources) resources.push({ name: resource.name, type: resource.type, data: await fsp.readFile(resource.file) });
          if (session.aborted) throw stopped();
          const made = packageToKepub({ ...pack, resources });
          const options = session.options, ext = formats.outputExtension('kepub', options);
          const written = await output.writeUnique(session.target, output.safeName(formats.baseName(session.first.name, 'mobi'), 'Converted'), ext, made.data, fsImpl);
          result = { ok: true, output: written, name: path.basename(written), bytes: made.data.length };
        }
        session.done = true;
        outputs.add(result.output);
        return result;
      } catch (error) { await cleanup(session, true); throw error; } finally { await cleanup(session, false); sessions.delete(session.id); }
    });
  }
  async function cleanup(session, failed) {
    if (failed && !session.done) {
      if (session.writer) await session.writer.abort().catch(() => {});
      if (session.temp) await fsp.rm(session.temp, { force: true }).catch(() => {});
      if (session.kind === 'images' && session.folder) await fsp.rm(session.folder, { recursive: true, force: true }).catch(() => {});
    }
    if (!failed && session.dir) await fsp.rm(session.dir, { recursive: true, force: true }).catch(() => {});
  }
  async function abortSession(id) {
    const session = sessions.get(String(id)); if (!session) return { ok: true };
    session.aborted = true; session.closed = true; sessions.delete(session.id);
    await (session.chain || Promise.resolve());
    await cleanup(session, true); if (session.dir) await fsp.rm(session.dir, { recursive: true, force: true }).catch(() => {});
    return { ok: true };
  }

  const isOutput = file => outputs.has(path.resolve(String(file)));
  // The program is ending: nothing can be awaited, so what a running conversion has made is taken away at once (its temporary file, a half-filled folder of pictures, the session folder).
  function disposeSync() {
    disposed = true;
    if (running) { running.cancelled = true; try { if (running.stop) running.stop(); } catch {} }
    if (typeof fsImpl.rmSync !== 'function') return;
    for (const session of [...sessions.values()]) {
      session.aborted = true; session.closed = true;
      if (session.temp) try { fsImpl.rmSync(session.temp, { force: true }); } catch {}
      if (session.kind === 'images' && session.folder && !session.done) try { fsImpl.rmSync(session.folder, { recursive: true, force: true }); } catch {}
    }
    try { fsImpl.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
  async function dispose() { disposeSync(); cancel(); for (const id of [...sessions.keys()]) await abortSession(id); await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {}); }
  // Temporary folders that a program which is gone left behind.
  async function sweepStale() {
    let names = []; try { names = await fsp.readdir(tmpRoot); } catch { return; }
    for (const name of names) { const pid = Number(name); if (!Number.isInteger(pid) || pid === process.pid) continue; let alive = true; try { process.kill(pid, 0); } catch (error) { alive = error.code === 'EPERM'; } if (!alive) await fsp.rm(path.join(tmpRoot, name), { recursive: true, force: true }).catch(() => {}); }
  }

  return { describe: formats.describe, addPaths, sourcePath, forget, run, cancel, begin, images, image, replaceImage, putPage, putResource, putPackage, finish, abortSession, isOutput, dispose, disposeSync, sweepStale, status: () => ({ running: !!running, sessions: sessions.size, files: files.size }) };
}

module.exports = { createConvertService, ServiceError };
