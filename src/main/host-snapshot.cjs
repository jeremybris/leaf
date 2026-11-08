'use strict';
// A copy of the host's list of books kept on disk (host-list.json.gz, gzip), so that the next start can show the shared library's books at once, with the covers already kept by host-covers.cjs, while the connection to the host is still being made.
// Only what the host's list says about each book (no paths of the host), written whenever the list changes, taken away when the host is let go. Node's built-in modules only.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { promisify } = require('node:util');
const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);

function create({ file }) {
  let writing = false, queued = null, generation = 0;
  async function flush() {
    if (writing) return; writing = true;
    try {
      while (queued) {
        const snapshot = queued, mine = generation; queued = null;
        const data = await gzip(Buffer.from(JSON.stringify(snapshot)), { level: 6 }), temp = file + '.part';
        await fs.promises.mkdir(path.dirname(file), { recursive: true }); await fs.promises.writeFile(temp, data);
        if (mine !== generation) { await fs.promises.rm(temp, { force: true }).catch(() => {}); continue; }   // (the host was let go while it was written)
        await fs.promises.rename(temp, file);
      }
    } catch {} finally { writing = false; }
  }
  return {
    async load() { try { const value = JSON.parse((await gunzip(await fs.promises.readFile(file))).toString('utf8')); return value && typeof value === 'object' ? value : null; } catch { return null; } },
    save(snapshot) { queued = snapshot; flush(); },
    async clear() { generation++; queued = null; try { await fs.promises.rm(file, { force: true }); } catch {} },
  };
}

module.exports = { create };