// The voice reader's voices: Piper, a neural text-to-speech engine that runs on this computer, and its voices.
// "Download Voices" (Settings > Application) fetches the Piper runtime for this computer and two English voices,
// once; after that nothing goes online. The reader asks for one sentence at a time and gets a WAV back; Piper is
// kept running between sentences and let go after a while without one. Without the download, the window reads
// with the voices Windows itself provides (see the renderer).
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), { spawn } = require('node:child_process');
const { downloadFile, extractZip, extractTarGz } = require('../downloads.cjs');

const RELEASE = 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/';
const RUNTIMES = {
  win32: { file: 'piper_windows_amd64.zip', url: RELEASE + 'piper_windows_amd64.zip', exe: path.join('piper', 'piper.exe'), bytes: 22477236 },
  linux: { file: 'piper_linux_x86_64.tar.gz', url: RELEASE + 'piper_linux_x86_64.tar.gz', exe: path.join('piper', 'piper'), bytes: 26460462 },
  darwin: { file: 'piper_macos_x64.tar.gz', url: RELEASE + 'piper_macos_x64.tar.gz', exe: path.join('piper', 'piper'), bytes: 26000000 },
};
// Two voices: the first is the one used until another is chosen. Each comes from Hugging Face (two files), and
// failing that from Piper's own first release on GitHub (an older recording of the same voice, in one archive).
const VOICES = [
  { id: 'en_US-lessac-medium', name: 'Lessac', description: 'US English, a clear neutral voice', bytes: 63201294,
    files: ['https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx', 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json'],
    fallback: { url: 'https://github.com/rhasspy/piper/releases/download/v0.0.2/voice-en-us-lessac-medium.tar.gz', inner: 'en-us-lessac-medium', bytes: 58197843 } },
  { id: 'en_US-ryan-medium', name: 'Ryan', description: 'US English, a male voice', bytes: 63511038,
    files: ['https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/ryan/medium/en_US-ryan-medium.onnx', 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/ryan/medium/en_US-ryan-medium.onnx.json'],
    fallback: { url: 'https://github.com/rhasspy/piper/releases/download/v0.0.2/voice-en-us-ryan-medium.tar.gz', inner: 'en-us-ryan-medium', bytes: 58000000 } },
];
const RATES = [0.8, 0.9, 1, 1.1, 1.25, 1.5], DEFAULT_SETTINGS = { voice: VOICES[0].id, rate: 1 };
const IDLE_MS = 5 * 60 * 1000, SAY_TIMEOUT_MS = 90 * 1000, MAX_TEXT = 1200;

function normalizeSettings(value) {
  const voice = VOICES.some(item => item.id === value?.voice) ? value.voice : DEFAULT_SETTINGS.voice;
  const rate = RATES.includes(Number(value?.rate)) ? Number(value.rate) : DEFAULT_SETTINGS.rate;
  return { voice, rate };
}

function createVoiceService({ dir, log = () => {}, fetchImpl, platform = process.platform, exePath = null, getSettings = () => DEFAULT_SETTINGS, setSettings = () => {}, env = process.env } = {}) {
  const runtimeDir = path.join(dir, 'runtime'), voicesDir = path.join(dir, 'voices'), tmpDir = path.join(dir, 'tmp'), runtime = RUNTIMES[platform] || RUNTIMES.win32;
  const piperExe = () => exePath || path.join(runtimeDir, runtime.exe), espeakData = () => path.join(path.dirname(piperExe()), 'espeak-ng-data');
  const voiceFiles = voice => ({ model: path.join(voicesDir, voice.id + '.onnx'), config: path.join(voicesDir, voice.id + '.onnx.json') });
  const sizeOf = file => { try { return fs.statSync(file).size; } catch { return 0; } };
  const runtimeReady = () => sizeOf(piperExe()) > 0, voiceReady = voice => sizeOf(voiceFiles(voice).model) > 0 && sizeOf(voiceFiles(voice).config) > 0;
  let download = null, downloadError = null, child = null, childKey = '', idleTimer = null, stderrTail = '';

  function status() {
    const voices = VOICES.map(voice => ({ id: voice.id, name: voice.name, description: voice.description, downloaded: voiceReady(voice), bytes: sizeOf(voiceFiles(voice).model) + sizeOf(voiceFiles(voice).config) }));
    const settings = normalizeSettings(getSettings()), ready = runtimeReady() && voices.some(voice => voice.downloaded);
    return {
      engine: ready ? 'piper' : 'system', ready, settings, rates: RATES,
      runtime: { downloaded: runtimeReady(), bytes: runtimeReady() ? folderSize(runtimeDir) : 0, platform },
      voices, bytes: (runtimeReady() ? folderSize(runtimeDir) : 0) + voices.reduce((sum, voice) => sum + voice.bytes, 0),
      downloading: download ? { step: download.step, received: download.received, total: download.total, percent: download.total ? Math.min(100, Math.round(download.received / download.total * 100)) : null, done: download.done, of: download.of } : null,
      downloadError, speaking: Boolean(child),
    };
  }
  function folderSize(folder) { let total = 0; try { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const full = path.join(folder, entry.name); total += entry.isDirectory() ? folderSize(full) : sizeOf(full); } } catch {} return total; }

  // --- Download: the runtime, then each voice that is missing ----------------------------------------------

  async function startDownload() {
    if (download) return status();
    downloadError = null;
    const controller = new AbortController(), steps = [];
    if (!runtimeReady()) steps.push({ step: 'runtime', run: () => fetchRuntime(controller.signal) });
    for (const voice of VOICES) if (!voiceReady(voice)) steps.push({ step: voice.id, run: () => fetchVoice(voice, controller.signal) });
    if (!steps.length) return status();
    download = { controller, step: steps[0].step, received: 0, total: 0, done: 0, of: steps.length };
    (async () => {
      for (const [index, item] of steps.entries()) {
        download.step = item.step; download.done = index; download.received = 0; download.total = 0;
        await item.run();
      }
      download.done = steps.length;
      log('voices downloaded: ' + steps.map(item => item.step).join(', '));
    })().catch(error => {
      if (controller.signal.aborted) { log('voice download cancelled'); return; }
      downloadError = String(error?.message || error || 'The download failed.');
      log('voice download failed: ' + downloadError);
    }).finally(() => { download = null; });
    return status();
  }
  const progress = (received, total) => { if (download) { download.received = received; download.total = total; } };
  async function fetchRuntime(signal) {
    await fsp.mkdir(dir, { recursive: true });
    const archive = path.join(dir, runtime.file);
    await downloadFile(runtime.url, archive, { signal, fetchImpl, onProgress: progress });
    await fsp.rm(runtimeDir, { recursive: true, force: true });
    if (/\.zip$/i.test(runtime.file)) await extractZip(archive, runtimeDir); else await extractTarGz(archive, runtimeDir);
    await fsp.rm(archive, { force: true });
    if (!runtimeReady()) throw new Error('The voice engine did not unpack as expected (' + runtime.exe + ' is missing).');
    if (platform !== 'win32') { try { await fsp.chmod(piperExe(), 0o755); } catch {} }
  }
  async function fetchVoice(voice, signal) {
    await fsp.mkdir(voicesDir, { recursive: true });
    const { model, config } = voiceFiles(voice);
    try {
      await downloadFile(voice.files[1], config + '.download', { signal, fetchImpl, onProgress: () => {} });
      await downloadFile(voice.files[0], model + '.download', { signal, fetchImpl, onProgress: progress });
      await fsp.rename(config + '.download', config); await fsp.rename(model + '.download', model);
    } catch (error) {
      if (signal.aborted || !voice.fallback) throw error;
      log('voice ' + voice.id + ' could not be fetched from Hugging Face (' + (error?.message || error) + '); trying the GitHub release');
      const archive = path.join(dir, voice.id + '.tar.gz'), unpack = path.join(tmpDir, voice.id);
      await downloadFile(voice.fallback.url, archive, { signal, fetchImpl, onProgress: progress });
      await fsp.rm(unpack, { recursive: true, force: true }); await extractTarGz(archive, unpack); await fsp.rm(archive, { force: true });
      const found = await findFile(unpack, voice.fallback.inner + '.onnx');
      if (!found) throw new Error('The voice archive did not hold ' + voice.fallback.inner + '.onnx.');
      await fsp.copyFile(found, model); await fsp.copyFile(found + '.json', config); await fsp.rm(unpack, { recursive: true, force: true });
    }
  }
  async function findFile(folder, name) { for (const entry of await fsp.readdir(folder, { withFileTypes: true })) { const full = path.join(folder, entry.name); if (entry.isDirectory()) { const inner = await findFile(full, name); if (inner) return inner; } else if (entry.name === name) return full; } return null; }
  function cancelDownload() { if (download) download.controller.abort(); return status(); }
  async function deleteVoices() {
    cancelDownload(); await stopChild();
    await fsp.rm(dir, { recursive: true, force: true });
    downloadError = null;
    return status();
  }

  // --- Settings ----------------------------------------------------------------------------------------------

  function updateSettings(changes) {
    const current = normalizeSettings(getSettings()), next = normalizeSettings({ ...current, ...changes });
    setSettings(next);
    if (child && childKey !== keyFor(next)) stopChild().catch(() => {});
    return status();
  }

  // --- Speaking ----------------------------------------------------------------------------------------------

  const keyFor = settings => settings.voice + '@' + settings.rate;
  let starting = null;
  // One engine process at a time: sentences asked for while it starts wait for it rather than starting another.
  async function ensureChild() {
    if (starting) await starting.catch(() => {});
    const settings = normalizeSettings(getSettings()), voice = VOICES.find(item => item.id === settings.voice && voiceReady(item)) || VOICES.find(voiceReady);
    if (!runtimeReady() || !voice) throw Object.assign(new Error('The voices are not downloaded.'), { code: 'NO_VOICES' });
    const key = voice.id + '@' + settings.rate;
    if (child && childKey === key) return child;
    starting = startChild(voice, settings, key);
    try { return await starting; } finally { starting = null; }
  }
  async function startChild(voice, settings, key) {
    await stopChild();
    await fsp.mkdir(tmpDir, { recursive: true });
    const { model, config } = voiceFiles(voice);
    const args = ['--model', model, '--config', config, '--espeak_data', espeakData(), '--json-input', '--output_dir', tmpDir, '--length_scale', (1 / settings.rate).toFixed(3), '--sentence_silence', '0.2'];
    const process_ = spawn(piperExe(), args, { cwd: path.dirname(piperExe()), env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    process_.leafQueue = [];   // the sentences this process has been asked for and not yet answered, in order
    child = process_; childKey = key; stderrTail = '';
    let buffer = '';
    process_.stdout.on('data', chunk => { buffer += chunk.toString('utf8'); let at; while ((at = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, at).trim(); buffer = buffer.slice(at + 1); if (line) finish(process_, line); } });
    process_.stderr.on('data', chunk => { stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000); });
    process_.stdin.on('error', error => { failAll(process_, 'The voice engine could not be reached: ' + error.message + (stderrTail.trim() ? ' (' + lastLine(stderrTail) + ')' : '')); });
    process_.on('error', error => { log('piper could not start: ' + error.message); failAll(process_, 'The voice engine could not start: ' + error.message); if (child === process_) { child = null; childKey = ''; } });
    process_.on('exit', (code, signal) => { if (child === process_) { child = null; childKey = ''; } if (process_.leafQueue.length) failAll(process_, 'The voice engine stopped (' + (signal || 'code ' + code) + ').' + (stderrTail.trim() ? ' ' + lastLine(stderrTail) : '')); });
    return process_;
  }
  const lastLine = text => text.trim().split('\n').pop().replace(/^\[.*?\] \[piper\] \[\w+\] /, '');
  function finish(process_, outputPath) {
    const request = process_.leafQueue.shift(); if (!request) return;
    clearTimeout(request.timer);
    fsp.readFile(outputPath).then(wav => { request.resolve(wav); }, error => request.reject(new Error('The spoken sentence could not be read back: ' + error.message))).finally(() => fsp.rm(outputPath, { force: true }).catch(() => {}));
  }
  function failAll(process_, message) { const waiting = process_.leafQueue.splice(0); for (const request of waiting) { clearTimeout(request.timer); request.reject(new Error(message)); } }
  async function stopChild() {
    clearTimeout(idleTimer); idleTimer = null;
    const process_ = child; child = null; childKey = '';
    if (!process_) return;
    failAll(process_, 'The voice engine was stopped.');
    await new Promise(resolve => { const done = () => resolve(); process_.once('exit', done); try { process_.stdin.end(); } catch {} setTimeout(() => { try { process_.kill(); } catch {} setTimeout(done, 300); }, 400); });
  }
  function scheduleIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { stopChild().catch(() => {}); }, IDLE_MS); if (idleTimer.unref) idleTimer.unref(); }

  // One sentence (or a short run of them) as a WAV file's bytes.
  let sayCounter = 0;
  async function say(text) {
    const clean = String(text || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    if (!clean) throw Object.assign(new Error('There is nothing to say.'), { code: 'EMPTY' });
    const process_ = await ensureChild();
    const outputPath = path.join(tmpDir, 'say-' + (++sayCounter) + '-' + Date.now() + '.wav');
    const queue = process_.leafQueue;
    const wav = await new Promise((resolve, reject) => {
      const request = { resolve, reject, timer: setTimeout(() => { const at = queue.indexOf(request); if (at >= 0) queue.splice(at, 1); reject(new Error('The voice engine did not answer in time.')); stopChild().catch(() => {}); }, SAY_TIMEOUT_MS) };
      queue.push(request);
      process_.stdin.write(JSON.stringify({ text: clean, output_file: outputPath }) + '\n', error => { if (error) { const at = queue.indexOf(request); if (at >= 0) queue.splice(at, 1); clearTimeout(request.timer); reject(new Error('The voice engine could not be reached: ' + error.message)); } });
    });
    scheduleIdle();
    return wav;
  }

  async function dispose() { cancelDownload(); await stopChild(); }

  return { status, startDownload, cancelDownload, deleteVoices, updateSettings, say, dispose, VOICES, RATES, paths: { dir, runtimeDir, voicesDir, piperExe } };
}

module.exports = { createVoiceService, VOICES, RATES, RUNTIMES, DEFAULT_SETTINGS, normalizeSettings };
