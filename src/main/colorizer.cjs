'use strict';
// Colouring black-and-white comic pages (1.8.82) with the manga-colorization-v2 model (https://github.com/qweasdd/manga-colorization-v2, the model
// behind Manga-Colorizer, Evoars and ColorComic), run on this computer through ONNX Runtime: on the graphics card through DirectML on Windows when
// it can be, on the processor otherwise. The model runs in a process of its own (colorizer-worker.cjs: Electron run as plain Node — ONNX Runtime's
// binding traps inside the main process itself), fed the page's pixels. The window sends a page scaled to the model's working size (576 pixels wide
// for an upright page) as a JPEG; this decodes it, the worker pads it to a multiple of 32, denoises it when the denoiser model is there (FFDNet, as
// the original pipeline does for scans), turns it grey and gives it to the generator with no colour hints, and the painting comes back here to be
// made a PNG of the same size — the window lays its colour over the page at full size (colorize.js). A page painted once is kept on disk under the
// book — every page of a book, since 1.8.85 (ten a book before) — so that it is not painted again; Settings > Library tells how much is kept and
// lets it all go (cacheSize, forget). One page is painted at a time, in the order asked.
// The models ship with the program (resources/models: manga-colorizer.onnx, the generator converted by scripts/colorizer/export-onnx.py, and
// manga-denoiser.onnx); a file chosen in Settings > Application > Colorization (put under the user's data) stands in for the shipped one.
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const os = require('os');
const { fork } = require('child_process');

const MODEL_NAME = 'manga-colorizer.onnx', DENOISER_NAME = 'manga-denoiser.onnx', IDLE_MS = 5 * 60 * 1000;
const MULTIPLE = 32;   // the generator wants sides that are multiples of this (its encoder halves the page five times)

// A file written whole: under a name of its own, then put in its place; and a kept page that is whole (a painting is a PNG, the coloured page a WebP or JPEG): a file cut by the end of the program is not served.
async function writeWhole(file, data) { const temp = file + '.' + crypto.randomBytes(4).toString('hex') + '.part'; try { await fsp.writeFile(temp, data); await fsp.rename(temp, file); } catch (error) { await fsp.rm(temp, { force: true }).catch(() => {}); throw error; } }
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), PNG_END = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
function wholePicture(data) {
  if (!data || !data.length) return false;
  if (data.length >= 8 && data.subarray(0, 8).equals(PNG_HEAD)) return data.length >= 20 && data.subarray(data.length - 8).equals(PNG_END);
  if (data.length >= 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return data.readUInt32LE(4) + 8 <= data.length;
  if (data.length >= 4 && data[0] === 0xff && data[1] === 0xd8) { let end = data.length; while (end > 2 && data[end - 1] === 0) end--; return data[end - 2] === 0xff && data[end - 1] === 0xd9; }
  return true;   // (a kind this does not know is not judged: only a picture that is plainly cut short is let go)
}const safeName = value => String(value ?? '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120) || '_';
function paddedSize(width, height) { return { width: Math.ceil(width / MULTIPLE) * MULTIPLE, height: Math.ceil(height / MULTIPLE) * MULTIPLE }; }
// A path inside app.asar as the real file electron-builder unpacks beside it (the worker and the runtime are unpacked: a process of its own reads them from disk).
const unpacked = file => file.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

function createColorizer({ dir, cacheDir, nativeImage, builtinDirs = [], platform = process.platform, log = () => {}, execPath = process.execPath, workerPath = path.join(__dirname, 'colorizer-worker.cjs'), runtimePath = null, spawn = null, useGpu = () => true, holdBackground = () => false } = {}) {
  const wantGpu = () => { try { return typeof useGpu === 'function' ? useGpu() !== false : useGpu !== false; } catch { return true; } };   // (Settings > Application's graphics-card box, 1.8.86)
  const chosenPath = name => path.join(dir, name);
  // A model: the file chosen by the person when there is one, else the one that ships with the program (the first of `builtinDirs` that has it).
  const modelFile = name => { const chosen = chosenPath(name); if (fileSize(chosen)) return { path: chosen, builtin: false }; for (const folder of builtinDirs) { const file = path.join(folder, name); if (fileSize(file)) return { path: file, builtin: true }; } return { path: chosen, builtin: false }; };
  let child = null, childJobs = new Map(), childId = 0, loaded = null, engine = null, denoiser = false, loading = null, error = null, lanes = { foreground: [], background: [] }, running = false, recheckTimer = null, queued = 0, busy = false, painted = 0, idleTimer = null;
  const fileSize = file => { try { return fs.statSync(file).size; } catch { return 0; } };

  function status() {
    const model = modelFile(MODEL_NAME), bytes = fileSize(model.path);
    return { installed: bytes > 0, builtin: model.builtin, modelPath: model.path, modelBytes: bytes, denoiser: fileSize(modelFile(DENOISER_NAME).path) > 0, engine, gpuWanted: wantGpu() && platform === 'win32', loading: Boolean(loading), loaded: Boolean(loaded), busy, queued, waitingBackground: lanes.background.length, painted, error };
  }
  // The worker process: started when a page is to be painted, told to go after five minutes without one.
  function runtimeModule() { if (runtimePath) return runtimePath; try { return unpacked(require.resolve('onnxruntime-node')); } catch { return 'onnxruntime-node'; } }
  function start() {
    if (child) return child;
    child = spawn ? spawn() : fork(unpacked(workerPath), [], { execPath, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    const mine = child; try { if (mine.pid) os.setPriority(mine.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}   // (the painting does not take the processor from what the person is doing)
    mine.on('message', message => { if (message?.kind === 'log') { log(message.message); return; } const job = childJobs.get(message?.id); if (!job) return; childJobs.delete(message.id); if (message.error) job.reject(new Error(message.error)); else job.resolve(message.result); });
    const gone = why => { if (child !== mine) return; child = null; loaded = null; engine = null; for (const job of childJobs.values()) job.reject(new Error('The colorization process stopped' + (why ? ' (' + why + ')' : '') + '.')); childJobs.clear(); };
    mine.on('exit', (code, signal) => gone(signal || code)); mine.on('error', cause => { log('the colorization process failed: ' + (cause?.message || cause)); gone(cause?.message); });
    mine.stderr?.on('data', data => { const text = String(data).trim(); if (text) log('worker: ' + text.slice(0, 500)); });
    mine.stdout?.on('data', () => {});
    return mine;
  }
  function ask(message) { const worker = start(), id = ++childId; return new Promise((resolve, reject) => { childJobs.set(id, { resolve, reject }); try { worker.send({ id, ...message }); } catch (cause) { childJobs.delete(id); reject(cause); } }); }
  // (a page that was being painted when the process is told to go is let go of too: its promise would never be answered, and every page after it would wait for it)
  function stop() { clearTimeout(idleTimer); idleTimer = null; const mine = child; if (!mine) return; child = null; loaded = null; engine = null; for (const job of childJobs.values()) job.reject(new Error('The colorization process was stopped.')); childJobs.clear(); try { mine.send({ id: 0, kind: 'exit' }); } catch {} setTimeout(() => { try { mine.kill(); } catch {} }, 2000).unref?.(); }
  function restIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (!queued && !busy) stop(); }, IDLE_MS); idleTimer.unref?.(); }

  // The model, loaded in the worker once; on Windows the graphics card is tried first (DirectML) unless the person turned it off in Settings, and the processor is used when it cannot be.
  async function load() {
    if (loaded && child) return loaded;
    if (loading) return loading;
    loading = (async () => {
      const model = modelFile(MODEL_NAME).path, den = modelFile(DENOISER_NAME).path;
      if (!fileSize(model)) throw new Error('The colorization model is not installed.');
      const providers = platform === 'win32' && wantGpu() ? [['dml'], ['cpu']] : [['cpu']];
      const result = await ask({ kind: 'load', modulePath: runtimeModule(), modelPath: model, denoiserPath: fileSize(den) ? den : null, providers });
      engine = result.engine; denoiser = Boolean(result.denoiser); loaded = result; error = null;
      log('model loaded on the ' + (engine === 'gpu' ? 'graphics card (DirectML)' : 'processor') + (denoiser ? ', with the denoiser' : ''));
      return result;
    })();
    try { return await loading; } catch (cause) { error = String(cause?.message || cause); throw cause; } finally { loading = null; }
  }
  function unload() { stop(); }

  // The model files: put in place from a file the person chose (by its name: a denoiser when the name says so), or taken away.
  async function install(sourcePath) {
    if (!/\.onnx$/i.test(String(sourcePath))) throw new Error('Choose an .onnx model file.');
    const target = chosenPath(/denois/i.test(path.basename(sourcePath)) ? DENOISER_NAME : MODEL_NAME);
    await fsp.mkdir(dir, { recursive: true });
    const temp = target + '.part'; await fsp.copyFile(sourcePath, temp); await fsp.rename(temp, target);
    unload(); error = null; log('installed ' + path.basename(target) + ' from ' + sourcePath);
    return status();
  }
  // The chosen files taken away: the shipped models are used again.
  async function remove() { unload(); for (const name of [MODEL_NAME, DENOISER_NAME]) await fsp.rm(chosenPath(name), { force: true }); error = null; return status(); }

  // The page decoded (a JPEG or PNG), as RGB in 0..1, planar.
  async function decode(buffer) {
    const image = await nativeImage.createFromBuffer(buffer);   // (2.0.4: at once on Windows; on Android the phone decodes the picture and this is a promise)
    if (image.isEmpty()) throw new Error('The page could not be decoded.');
    const { width, height } = image.getSize(), bgra = image.toBitmap(), n = width * height, rgb = new Float32Array(3 * n);
    for (let p = 0; p < n; p++) { rgb[p] = bgra[p * 4 + 2] / 255; rgb[n + p] = bgra[p * 4 + 1] / 255; rgb[2 * n + p] = bgra[p * 4] / 255; }
    return { width, height, rgb };
  }
  async function paint(buffer) {
    const { width, height, rgb } = await decode(buffer), result = await ask({ kind: 'paint', width, height, rgb }), n = width * height, pixels = Buffer.alloc(n * 4), out = result.rgb;
    for (let p = 0; p < n; p++) { pixels[p * 4] = out[p * 3 + 2]; pixels[p * 4 + 1] = out[p * 3 + 1]; pixels[p * 4 + 2] = out[p * 3]; pixels[p * 4 + 3] = 255; }
    return await nativeImage.createFromBitmap(pixels, { width, height }).toPNG();
  }
  // The page as the window shows it — the painting laid over the page, with the balloons and the cover's colours (a WebP) — kept beside the painting (1.8.87), so that a book opened again shows
  // its coloured pages at once, and nothing of a book's colouring is lost when it closes: the cache stays until Settings > Library empties it.
  async function keepComposite(book, page, data, ext = 'webp') { const bookDir = path.join(cacheDir, safeName(book)); try { await fsp.mkdir(bookDir, { recursive: true }); await writeWhole(path.join(bookDir, safeName(page) + '.' + ext), data); return true; } catch (cause) { log('a coloured page could not be kept: ' + (cause?.message || cause)); return false; } }
  async function composite(book, page, ext = 'webp') { const file = path.join(cacheDir, safeName(book), safeName(page) + '.' + ext); try { const data = await fsp.readFile(file); if (wholePicture(data)) return data; await fsp.rm(file, { force: true }).catch(() => {}); return null; } catch { return null; } }
  // What the kept pages take (the paintings and the coloured pages): {bytes, files, books}.
  async function cacheSize() {
    let bytes = 0, files = 0, books = 0, names; try { names = await fsp.readdir(cacheDir, { withFileTypes: true }); } catch { return { bytes, files, books }; }
    for (const entry of names) { if (!entry.isDirectory()) continue; let pages; try { pages = await fsp.readdir(path.join(cacheDir, entry.name)); } catch { continue; } let any = false; for (const name of pages) { if (!/\.(png|webp|jpe?g)$/i.test(name)) continue; try { bytes += (await fsp.stat(path.join(cacheDir, entry.name, name))).size; files++; any = true; } catch {} } if (any) books++; }
    return { bytes, files, books };
  }
  // The painting of a page (`buffer`: the page as a JPEG or PNG at the working size), from the kept pages when it was painted before: a PNG.
  // The pages are painted one at a time. A page asked for by the book on screen (or by another computer) goes before every page of the background (a whole book being coloured for the favorites: `background`),
  // and a page of the background is not begun while the book on screen is working for itself (holdBackground, 1.9.19: reading-priority.cjs); the one being painted is never cut short.
  function pump() {
    if (running) return;
    let next = lanes.foreground.shift();
    if (!next && lanes.background.length) {
      if (holdBackground()) { if (!recheckTimer) recheckTimer = setTimeout(() => { recheckTimer = null; pump(); }, 600); return; }   // (a page of the background is waiting: the program is not ending, and the timer is let go as soon as it has run)
      next = lanes.background.shift();
    }
    if (!next) return;
    running = true; next.run().then(next.resolve, next.reject).finally(() => { running = false; pump(); });
  }
  function colorize(buffer, { book, page, background = false } = {}) {
    const bookDir = path.join(cacheDir, safeName(book)), file = path.join(bookDir, safeName(page) + '.png');
    queued++;
    const run = async () => {
      try { const kept = await fsp.readFile(file); if (wholePicture(kept)) return kept; await fsp.rm(file, { force: true }).catch(() => {}); } catch {}   // (a painting that was cut short is painted again)
      await load(); busy = true;
      try {
        const png = await paint(buffer); painted++;
        try { await fsp.mkdir(bookDir, { recursive: true }); await writeWhole(file, png); } catch (cause) { log('a painted page could not be kept: ' + (cause?.message || cause)); }
        return png;
      } finally { busy = false; restIdle(); }
    };
    return new Promise((resolve, reject) => { lanes[background ? 'background' : 'foreground'].push({ run, resolve, reject }); pump(); }).finally(() => { queued--; });
  }
  // What a start that was cut short left: pages being written (*.part) that no one will finish, older than ten minutes.
  async function sweepPartial() {
    let books; try { books = await fsp.readdir(cacheDir, { withFileTypes: true }); } catch { return 0; } let removed = 0;
    for (const entry of books) { if (!entry.isDirectory()) continue; let names; try { names = await fsp.readdir(path.join(cacheDir, entry.name)); } catch { continue; } for (const name of names) { if (!name.endsWith('.part')) continue; const file = path.join(cacheDir, entry.name, name); try { if (Date.now() - (await fsp.stat(file)).mtimeMs > 10 * 60 * 1000) { await fsp.rm(file, { force: true }); removed++; } } catch {} } }
    return removed;
  }
  async function forget(book) { if (book === undefined) { await fsp.rm(cacheDir, { recursive: true, force: true }); return; } await fsp.rm(path.join(cacheDir, safeName(book)), { recursive: true, force: true }); }
  async function kept(book) { try { return (await fsp.readdir(path.join(cacheDir, safeName(book)))).filter(name => name.endsWith('.png')).map(name => name.slice(0, -4)); } catch { return []; } }

  return { status, install, remove, colorize, forget, kept, keepComposite, composite, cacheSize, sweepPartial, load, unload, stop, MODEL_NAME, DENOISER_NAME };
}

module.exports = { createColorizer, paddedSize, safeName, unpacked, wholePicture, MODEL_NAME, DENOISER_NAME };
