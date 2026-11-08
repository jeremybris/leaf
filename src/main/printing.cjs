'use strict';
// Printing from the reader (the Print menu: the printer button at the bottom right, or Ctrl+P). The page renders the pages to be printed as pictures (a book's own pages can be PDF pages, comic pages, or, for a
// book that has no fixed pages, a picture of what is on the screen) and sends them here; this makes a plain document of them in a hidden window and prints it on the chosen printer, in the chosen orientation.
// Nothing is kept: the temporary files are removed when the job is done. Tests can send the job to a PDF file instead of a printer (LEAF_PRINT_TO_PDF=<folder>) and name printers (LEAF_TEST_PRINTERS=<JSON list>).

const path = require('node:path');

const MAX_PAGES = 300, MAX_PAGE_BYTES = 40 * 1024 * 1024, MAX_JOB_BYTES = 500 * 1024 * 1024, PRINT_TIMEOUT_MS = 3 * 60 * 1000;

// The printers the person can choose from: what the system lists (name = what Windows calls it), the default one first.
function normalizePrinters(list) {
  const printers = (Array.isArray(list) ? list : []).filter(item => item && typeof item.name === 'string' && item.name)
    .map(item => ({ name: item.name, displayName: String(item.displayName || item.name).slice(0, 200), isDefault: item.isDefault === true, description: String(item.description || '').slice(0, 200) }));
  return printers.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.displayName.localeCompare(b.displayName, undefined, { numeric: true, sensitivity: 'base' }));
}
async function listPrinters(webContents, env = process.env) {
  if (env.LEAF_TEST_PRINTERS) { try { return normalizePrinters(JSON.parse(env.LEAF_TEST_PRINTERS)); } catch { return []; } }
  try { return normalizePrinters(await webContents.getPrintersAsync()); } catch { return []; }
}

// A job from the page, checked: { deviceName, landscape, pages: [{ type: 'jpeg'|'png', data }] }. Returns { printer, landscape, pages: [{ extension, buffer }] } or throws a message for the person.
function checkJob(job, printers) {
  if (!job || typeof job !== 'object') throw new Error('There is nothing to print.');
  const wanted = typeof job.deviceName === 'string' ? job.deviceName : '';
  const printer = printers.find(item => item.name === wanted) || null;
  if (!printer) throw new Error(printers.length ? 'Choose a printer from the list.' : 'No printer is available on this computer.');
  if (typeof job.landscape !== 'boolean') throw new Error('Choose portrait or landscape.');
  const given = Array.isArray(job.pages) ? job.pages : [];
  if (!given.length) throw new Error('There are no pages to print.');
  if (given.length > MAX_PAGES) throw new Error('At most ' + MAX_PAGES + ' pages can be printed at a time.');
  let total = 0; const pages = given.map((page, index) => {
    const type = page && page.type; if (type !== 'jpeg' && type !== 'png') throw new Error('Page ' + (index + 1) + ' is not a picture.');
    const raw = page.data, buffer = Buffer.isBuffer(raw) ? raw : raw instanceof ArrayBuffer ? Buffer.from(raw) : ArrayBuffer.isView(raw) ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength) : null;
    if (!buffer || buffer.length < 16) throw new Error('Page ' + (index + 1) + ' is empty.');
    const signature = type === 'jpeg' ? [0xff, 0xd8, 0xff] : [0x89, 0x50, 0x4e, 0x47];
    if (!signature.every((byte, at) => buffer[at] === byte)) throw new Error('Page ' + (index + 1) + ' is not a ' + type.toUpperCase() + ' picture.');
    if (buffer.length > MAX_PAGE_BYTES) throw new Error('Page ' + (index + 1) + ' is too large to print.');
    total += buffer.length; if (total > MAX_JOB_BYTES) throw new Error('These pages are too large to print together; print fewer at a time.');
    return { extension: type === 'jpeg' ? 'jpg' : 'png', buffer };
  });
  return { printer, landscape: job.landscape, pages };
}

// The document that is printed: one picture to a sheet, fitted inside a quarter-inch margin and never cut. (@page size is only the direction: the paper is the printer's own.)
function buildHtml(files, landscape) {
  const cells = files.map(file => '<div class="sheet"><img src="' + encodeURI(file).replace(/&/g, '%26') + '" alt=""></div>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>Leaf</title><style>'
    + '@page{size:' + (landscape ? 'landscape' : 'portrait') + ';margin:0}'
    + 'html,body{margin:0;padding:0;background:#fff}'
    + '.sheet{box-sizing:border-box;width:100vw;height:100vh;padding:.25in;display:flex;align-items:center;justify-content:center;overflow:hidden;break-after:page;page-break-after:always}'
    + '.sheet:last-child{break-after:auto;page-break-after:auto}'
    + '.sheet img{display:block;max-width:100%;max-height:100%;object-fit:contain}'
    + '</style></head><body>' + cells + '</body></html>';
}

// Prints a checked job. deps: { fs, os, createWindow, env }. createWindow() makes the hidden window (loadFile, webContents.print / printToPDF, close).
async function runJob(job, printers, deps) {
  const { fs, os, createWindow, env = process.env } = deps, checked = checkJob(job, printers);
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'leaf-print-')); let win = null;
  try {
    const names = []; for (let i = 0; i < checked.pages.length; i++) { const name = 'page-' + String(i + 1).padStart(3, '0') + '.' + checked.pages[i].extension; await fs.promises.writeFile(path.join(folder, name), checked.pages[i].buffer); names.push(name); }
    await fs.promises.writeFile(path.join(folder, 'print.html'), buildHtml(names, checked.landscape), 'utf8');
    win = createWindow(); await win.loadFile(path.join(folder, 'print.html'));
    await win.webContents.executeJavaScript('Promise.all([...document.images].map(image => image.decode().catch(() => {}))).then(() => true)');
    if (env.LEAF_PRINT_TO_PDF) {   // (tests: the same document, as a PDF file named after the printer, instead of paper)
      const pdf = await win.webContents.printToPDF({ landscape: checked.landscape, printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
      const target = path.join(env.LEAF_PRINT_TO_PDF, 'print-' + Date.now() + '-' + checked.printer.name.replace(/[^A-Za-z0-9._-]+/g, '_') + (checked.landscape ? '-landscape' : '-portrait') + '.pdf');
      await fs.promises.mkdir(env.LEAF_PRINT_TO_PDF, { recursive: true }); await fs.promises.writeFile(target, pdf); return { ok: true, printer: checked.printer.displayName, pages: checked.pages.length, file: target };
    }
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The printer did not answer. Check that it is on and has paper, then try again.')), PRINT_TIMEOUT_MS);
      win.webContents.print({ silent: true, printBackground: true, deviceName: checked.printer.name, landscape: checked.landscape, margins: { marginType: 'none' }, copies: 1 }, (success, reason) => {
        clearTimeout(timer); if (success) resolve(); else reject(new Error('The printer could not print this' + (reason ? ' (' + reason + ')' : '') + '.'));
      });
    });
    return { ok: true, printer: checked.printer.displayName, pages: checked.pages.length };
  } finally {
    try { if (win && !win.isDestroyed()) win.destroy(); } catch {}
    fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});   // (Windows may hold a file for a moment)
  }
}

// The folders of jobs that never finished cleaning up (Leaf was ended in the middle of one, or a file was held): removed when Leaf starts, once they are older than a few minutes (no job that is running is touched).
async function sweepLeftovers(fs, os, now = Date.now(), maxAgeMs = 10 * 60 * 1000) {
  const base = os.tmpdir(); let names = []; try { names = await fs.promises.readdir(base); } catch { return 0; }
  let removed = 0;
  for (const name of names) {
    if (!/^leaf-print-[A-Za-z0-9]{6}$/.test(name)) continue;
    const folder = path.join(base, name);
    try { const stat = await fs.promises.lstat(folder); if (!stat.isDirectory() || now - stat.mtimeMs < maxAgeMs) continue; await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); removed++; } catch {}
  }
  return removed;
}

module.exports = { MAX_PAGES, normalizePrinters, listPrinters, checkJob, buildHtml, runJob, sweepLeftovers };
