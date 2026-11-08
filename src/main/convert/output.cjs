'use strict';
// Where a converted file goes and what it is called: next to the original or in a folder the person chose, under the original's name with the new extension, never over a file that is there (a name taken gets " (2)", " (3)"...).
// A file is written under a temporary name first and given its name when it is whole, so a conversion that is stopped or fails leaves nothing that looks like a result.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
function safeName(text, fallback = 'Converted') {
  let name = String(text || '').replace(/[\u0000-\u001f<>:"\/\\|?*]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 150).replace(/[ .]+$/g, '');
  if (!name) name = fallback;
  if (WINDOWS_RESERVED.test(name)) name = '_' + name;
  return name;
}

const NO_LINK = new Set(['EPERM', 'ENOSYS', 'EXDEV', 'EMLINK', 'ENOTSUP', 'EACCES', 'EINVAL', 'EISDIR']);
// Gives the finished temporary file its name in `dir`: base + ext, or base (2) + ext and so on. Returns the path it got.
async function commit(temp, dir, base, ext, fsImpl = fs) {
  const fsp = fsImpl.promises;
  for (let n = 1; n < 10000; n++) {
    const target = path.join(dir, base + (n > 1 ? ' (' + n + ')' : '') + ext);
    try { await fsp.link(temp, target); } catch (error) {
      if (error.code === 'EEXIST') continue;
      if (!NO_LINK.has(error.code)) throw error;
      let taken = true; try { await fsp.access(target); } catch { taken = false; }
      if (taken) continue;
      await fsp.rename(temp, target); return target;
    }
    await fsp.rm(temp, { force: true }).catch(() => {});
    return target;
  }
  throw new Error('There are too many files with this name in the folder.');
}
const tempName = (dir, base) => path.join(dir, '.' + safeName(base, 'converting').slice(0, 60) + '.' + crypto.randomBytes(4).toString('hex') + '.leaf-part');
async function writeUnique(dir, base, ext, data, fsImpl = fs) {
  const temp = tempName(dir, base), fsp = fsImpl.promises;
  try { await fsp.writeFile(temp, data, { flag: 'wx' }); return await commit(temp, dir, base, ext, fsImpl); } catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); throw error; }
}
// A new folder: base, or base (2) and so on.
async function makeFolder(dir, base, fsImpl = fs) {
  for (let n = 1; n < 10000; n++) {
    const target = path.join(dir, base + (n > 1 ? ' (' + n + ')' : ''));
    try { await fsImpl.promises.mkdir(target); return target; } catch (error) { if (error.code === 'EEXIST') continue; throw error; }
  }
  throw new Error('There are too many folders with this name.');
}
// The folder a result goes to: the original's folder, or the chosen one; it must exist and take a file. Returns an error text or ''.
async function checkFolder(dir, fsImpl = fs) {
  try {
    const stat = await fsImpl.promises.stat(dir);
    if (!stat.isDirectory()) return 'That is not a folder.';
    const probe = tempName(dir, 'probe');
    await fsImpl.promises.writeFile(probe, '', { flag: 'wx' }); await fsImpl.promises.rm(probe, { force: true });
    return '';
  } catch (error) {
    if (error.code === 'ENOENT') return 'The folder does not exist (any more).';
    if (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'EROFS') return 'Leaf may not write in this folder. Choose another folder for the results.';
    return 'Leaf cannot write in this folder (' + (error.code || error.message) + ').';
  }
}

module.exports = { safeName, commit, writeUnique, makeFolder, checkFolder, tempName };
