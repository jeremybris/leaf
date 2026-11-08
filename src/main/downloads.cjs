// Downloads of the things Leaf fetches once and then keeps (the local language model, the voices): resumable,
// with progress, cancellable; and the unpacking of the archives some of them come in.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), zlib = require('node:zlib');
const { Readable, Transform } = require('node:stream'), { pipeline } = require('node:stream/promises');

// Fetches `url` into `dest`, resuming a `.part` left by an earlier attempt (a Range request; a server that will not
// resume starts over), reporting progress as (received, total), and refusing to start when the disk is nearly full.
// Returns the size of the finished file.
async function downloadFile(url, dest, { signal, fetchImpl = (...args) => fetch(...args), onProgress = () => {}, freeSpace = defaultFreeSpace, headers: extraHeaders = {} } = {}) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const partPath = dest + '.part';
  let start = 0; try { start = (await fsp.stat(partPath)).size; } catch {}
  let response = await fetchImpl(url, { headers: { ...extraHeaders, ...(start > 0 ? { Range: 'bytes=' + start + '-' } : {}) }, signal, redirect: 'follow' });
  if (response.status === 416) { start = 0; await fsp.rm(partPath, { force: true }); response = await fetchImpl(url, { headers: extraHeaders, signal, redirect: 'follow' }); }
  if (!response.ok) throw new Error('The download could not start (HTTP ' + response.status + ').');
  const resumed = response.status === 206 && start > 0;
  if (!resumed) { start = 0; await fsp.rm(partPath, { force: true }); }
  const range = /\/(\d+)\s*$/.exec(response.headers.get('content-range') || ''), length = Number(response.headers.get('content-length')) || 0;
  const total = resumed ? (range ? Number(range[1]) : start + length) : length;
  let received = start; onProgress(received, total);
  const needed = Math.max(0, total - start) + 200 * 1024 * 1024, free = await freeSpace(path.dirname(dest));
  if (free !== null && free < needed) throw new Error('Not enough free disk space: this needs ' + (needed / 1024 ** 3).toFixed(1) + ' GB free.');
  if (!response.body) throw new Error('The download returned nothing.');
  const counter = new Transform({ transform(chunk, _encoding, callback) { received += chunk.length; onProgress(received, total); callback(null, chunk); } });
  await pipeline(Readable.fromWeb(response.body), counter, fs.createWriteStream(partPath, { flags: resumed ? 'a' : 'w' }), { signal });
  const size = (await fsp.stat(partPath)).size;
  if (total && size !== total) throw new Error('The download stopped early (' + size + ' of ' + total + ' bytes); start it again to resume.');
  await fsp.rm(dest, { force: true }); await fsp.rename(partPath, dest);
  return size;
}

async function defaultFreeSpace(dir) { try { const stat = await fsp.statfs(dir); return Number(stat.bavail) * Number(stat.bsize); } catch { return null; } }

// Unpacks a zip into `dir` (with adm-zip, which Leaf has for its own archives).
async function extractZip(zipPath, dir) {
  const AdmZip = require('adm-zip');
  await fsp.mkdir(dir, { recursive: true });
  new AdmZip(zipPath).extractAllTo(dir, true);
}

// Unpacks a .tar.gz into `dir`: ustar blocks of 512 bytes, the name (with its prefix) and the size in the header, the
// file's bytes in the blocks that follow. Files, folders and symbolic links are taken; anything else is skipped.
async function extractTarGz(tarPath, dir) {
  const data = zlib.gunzipSync(await fsp.readFile(tarPath));
  await fsp.mkdir(dir, { recursive: true });
  let at = 0;
  while (at + 512 <= data.length) {
    const header = data.subarray(at, at + 512);
    if (header.every(byte => byte === 0)) break;
    const field = (offset, length) => header.subarray(offset, offset + length).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(field(124, 12).trim() || '0', 8), type = field(156, 1), prefix = field(345, 155), name = (prefix ? prefix + '/' : '') + field(0, 100);
    at += 512;
    const target = path.join(dir, name);
    if (!path.resolve(target).startsWith(path.resolve(dir) + path.sep) && path.resolve(target) !== path.resolve(dir)) throw new Error('The archive holds a file outside its folder: ' + name);
    if (type === '5' || name.endsWith('/')) await fsp.mkdir(target, { recursive: true });
    else if (type === '0' || type === '' || type === '7') { await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.writeFile(target, data.subarray(at, at + size), { mode: field(100, 8).trim() ? parseInt(field(100, 8).trim(), 8) & 0o777 : 0o644 }); }
    else if (type === '2') { const linkName = field(157, 100); if (linkName && !linkName.includes('..')) { await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.rm(target, { force: true }); try { await fsp.symlink(linkName, target); } catch { try { await fsp.copyFile(path.join(path.dirname(target), linkName), target); } catch {} } } }   // (a shared library's version links)
    at += Math.ceil(size / 512) * 512;
  }
}

module.exports = { downloadFile, extractZip, extractTarGz, defaultFreeSpace };
