// Summaries of a page, a section or a chapter, made on this computer. With the local language model downloaded
// (Settings > Application) the model writes the summary; without it, Leaf picks the sentences that carry the
// most of the text (extractive.cjs). The model is a GGUF file run with node-llama-cpp, kept in Leaf's data
// folder; downloading it is the only thing here that touches the internet, and only when asked.
//
// Summaries are jobs: a request starts one and gets an id, then asks after it until it is done, so the window
// can show the stage ("part 2 of 5") and the text as it is written. One summary runs at a time.
//
// Since 1.8.88 the model runs on the graphics card when the person wants it used (Settings > Application, `useGpu`): node-llama-cpp picks the best
// engine the computer has (CUDA, else Vulkan, else the processor), and a model that will not load on the card is loaded again on the processor. A
// summary the model wrote is remembered (`remember` / `recall`, keyed by the text) so that it is written once: on the computer that shares a library
// (the host) summaries are made for the connected computers (main.cjs), which keep what they were handed in their downloaded folder.

const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const { summarizeExtractively, formatExtractive } = require('./extractive.cjs');
const { splitIntoChunks } = require('./chunks.cjs');
const { downloadFile, defaultFreeSpace } = require('../downloads.cjs');

const MODEL = {
  id: 'qwen2.5-1.5b-instruct-q4_k_m',
  name: 'Qwen2.5 1.5B Instruct (Q4_K_M)',
  file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
  url: process.env.LEAF_MODEL_URL || 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',   // (the variable: a test's own server)
  page: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF',
  license: 'Apache 2.0',
  about: 'about 1.1 GB',
  memory: 'about 1.5 GB of memory while it works',
};
const CONTEXT_SIZE = 4096, PART_TOKENS = 2300, NOTES_TOKENS = 220, FINAL_TOKENS = 450, IDLE_UNLOAD_MS = 15 * 60 * 1000, KEEP_JOBS = 20;
const KIND_LABEL = { page: 'page', pages: 'pages', section: 'section', chapter: 'chapter' };

function createSummaryService({ dir, log = () => {}, fetchImpl = (...args) => fetch(...args), loadLlama = () => import('node-llama-cpp'), freeSpace = defaultFreeSpace, useGpu = () => true, remember = async () => {}, recall = async () => null } = {}) {
  const modelPath = path.join(dir, MODEL.file), partPath = modelPath + '.part';
  let download = null, downloadError = null;
  let llama = null, model = null, loading = null, idleTimer = null, loadedWithGpu = null, engine = null;   // (engine: what the loaded runtime computes on — 'vulkan', 'cuda', 'metal' or 'cpu')
  const jobs = new Map(); let jobCounter = 0, running = null; const queue = [];
  const wantGpu = () => { try { return useGpu() !== false; } catch { return true; } };

  const modelBytes = () => { try { return fs.statSync(modelPath).size; } catch { return 0; } };
  const downloaded = () => modelBytes() > 0;

  function status() {
    const bytes = modelBytes();
    return {
      model: { id: MODEL.id, name: MODEL.name, about: MODEL.about, memory: MODEL.memory, license: MODEL.license, page: MODEL.page },
      downloaded: bytes > 0, bytes, path: bytes > 0 ? modelPath : null,
      downloading: download ? { received: download.received, total: download.total, percent: download.total ? Math.min(100, Math.round(download.received / download.total * 100)) : null } : null,
      downloadError, loaded: Boolean(model), busy: Boolean(running), queued: queue.length, gpuWanted: wantGpu(), engine: model ? engine : null,
    };
  }

  // --- Download ------------------------------------------------------------------------------------------

  async function startDownload() {
    if (download) return status();
    if (downloaded()) return status();
    downloadError = null;
    const controller = new AbortController();
    download = { controller, received: 0, total: 0 };
    runDownload(controller).then(() => { log('download finished: ' + modelPath); }).catch(error => {
      if (controller.signal.aborted) { log('download cancelled'); return; }
      downloadError = String(error?.message || error || 'The download failed.');
      log('download failed: ' + downloadError);
    }).finally(() => { download = null; });
    return status();
  }

  async function runDownload(controller) {
    await downloadFile(MODEL.url, modelPath, { signal: controller.signal, fetchImpl, freeSpace, onProgress: (received, total) => { if (download) { download.received = received; download.total = total; } } });
  }

  function cancelDownload() { if (download) download.controller.abort(); return status(); }

  async function deleteModel() {
    cancelDownload();
    for (const job of jobs.values()) if (job.status === 'running' || job.status === 'queued') cancelJob(job.id);
    await unload();
    await fsp.rm(modelPath, { force: true }); await fsp.rm(partPath, { force: true });
    downloadError = null;
    return status();
  }

  // --- The model -------------------------------------------------------------------------------------------

  // The runtime and the model, loaded once: on the graphics card when wanted (gpu 'auto': the best of CUDA and Vulkan the computer has, else the
  // processor — node-llama-cpp tries each in turn with the binaries that ship with Leaf), on the processor when not. A model that fails to load on the
  // card (too little memory on it, a driver that will not) is let go and loaded on the processor instead.
  async function load() {
    if (model) return model;
    if (loading) return loading;
    loading = (async () => {
      const lib = await loadLlama(), gpu = wantGpu();
      try { await loadWith(lib, gpu); }
      catch (error) {
        if (!gpu || !llama || llama.gpu === false) throw error;
        log('the model could not be loaded on the graphics card (' + (error?.message || error) + '); loading it on the processor');
        await releaseRuntime(); await loadWith(lib, false);
      }
      loadedWithGpu = gpu; engine = llama.gpu || 'cpu';
      log('model loaded: ' + MODEL.file + ' (engine: ' + engine + (gpu ? '' : ', the graphics card not wanted') + ')');
      return model;
    })().finally(() => { loading = null; });
    return loading;
  }
  async function loadWith(lib, gpu) {
    llama = llama || await lib.getLlama({ build: 'never', logLevel: 'error', gpu: gpu ? 'auto' : false });
    const loaded = await llama.loadModel({ modelPath }); loaded.__lib = lib; model = loaded;
  }
  async function releaseRuntime() { if (llama) { const lib = llama; llama = null; try { await lib.dispose(); } catch {} } }
  async function unload() {
    clearTimeout(idleTimer); idleTimer = null;
    const current = model; model = null; engine = null; loadedWithGpu = null;
    if (current) { try { await current.dispose(); } catch {} }
    await releaseRuntime();
  }
  function scheduleUnload() { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (running || queue.length) scheduleUnload(); else unload().catch(() => {}); }, IDLE_UNLOAD_MS);   /* (2.0.5: not under a summary that is being written: a long one, or one that waited its turn, lost its model midway) */ if (idleTimer.unref) idleTimer.unref(); }
  // The graphics-card choice changed (Settings > Application): a loaded model is let go when nothing is using it, so the next summary loads the model the new way; a busy one is let go after its job.
  async function gpuChanged() { if (model && !running && loadedWithGpu !== wantGpu()) await unload(); }

  // --- Jobs ----------------------------------------------------------------------------------------------

  // A summary asked for: a job, by its id. `bookId` names the book the text is from, so that a summary the model wrote can be remembered with the book and found again.
  function summarize({ text, kind = 'page', label = '', title = '', bookId = '' }) {
    const id = 'j' + (++jobCounter) + crypto.randomBytes(3).toString('hex');   // (not to be guessed: a connected computer sees only the jobs it asked for)
    const source = String(text || '');
    const job = { id, status: 'queued', stage: 'Waiting…', text: '', model: false, error: null, kind, label, title, source, bookId: String(bookId || ''), hash: summaryHash(kind, source), remembered: false, cancelled: false, startedAt: Date.now() };
    jobs.set(id, job);
    for (const old of [...jobs.keys()].slice(0, Math.max(0, jobs.size - KEEP_JOBS))) if (jobs.get(old).status !== 'running' && jobs.get(old).status !== 'queued') jobs.delete(old);
    queue.push(job); pump();
    return publicJob(job);
  }
  function publicJob(job) { return job ? { id: job.id, status: job.status, stage: job.stage, text: job.text, model: job.model, error: job.error, kind: job.kind, label: job.label, remembered: job.remembered, host: job.host === true, engine: job.status === 'done' && job.model ? (job.engine || null) : null } : null; }
  function job(id) { return publicJob(jobs.get(id)); }
  function cancelJob(id) {
    const job = jobs.get(id); if (!job) return null;
    if (job.status === 'queued') { queue.splice(queue.indexOf(job), 1); job.status = 'cancelled'; job.stage = 'Cancelled.'; }
    else if (job.status === 'running') { job.cancelled = true; job.abort?.abort(); }
    return publicJob(job);
  }
  function pump() {
    if (running || !queue.length) return;
    const job = queue.shift(); running = job; job.status = 'running';
    runJob(job).catch(error => { if (job.cancelled) return finishCancelled(job); if (job.status === 'running') { job.status = 'error'; job.error = String(error?.message || error || 'The summary failed.'); job.stage = 'Failed.'; } log('summary failed: ' + job.error); })
      .finally(() => { running = null; if (downloaded()) scheduleUnload(); if (!queue.length) gpuChanged().catch(() => {}); pump(); });
  }

  async function runJob(job) {
    const source = job.source.replace(/\r\n?/g, '\n').trim();
    if (!source || source.split(/\s+/).length < 8) { job.status = 'error'; job.error = 'There is not enough text here to summarize.'; job.stage = 'Nothing to summarize.'; return; }
    if (job.bookId) {   // written before (by the model, here or on the host): that summary, at once
      let kept = null; try { kept = await recall(job.bookId, job.hash); } catch {}
      if (kept && typeof kept.text === 'string' && kept.text.trim() && kept.model === true) { job.text = kept.text; job.model = true; job.engine = kept.engine || null; job.remembered = true; job.host = kept.host === true; job.status = 'done'; job.stage = 'Done.'; return; }   // (host: handed over by the host of the book's library)
    }
    if (!downloaded()) {
      const summary = summarizeExtractively(source, { kind: job.kind === 'pages' ? 'page' : job.kind });
      if (!summary) { job.status = 'error'; job.error = 'There is not enough text here to summarize.'; job.stage = 'Nothing to summarize.'; return; }
      job.text = formatExtractive(summary); job.model = false; job.status = 'done'; job.stage = 'Done.'; return;
    }
    job.stage = 'Loading the language model…';
    const loaded = await load();
    if (job.cancelled) return finishCancelled(job);
    const lib = loaded.__lib, measure = piece => loaded.tokenize(piece).length;
    job.model = true;
    const chunks = splitIntoChunks(source, measure, PART_TOKENS);
    if (!chunks.length) { job.status = 'error'; job.error = 'There is not enough text here to summarize.'; job.stage = 'Nothing to summarize.'; return; }
    const what = KIND_LABEL[job.kind] || 'text', where = job.label ? ' (' + job.label + ')' : '', book = job.title ? ' of the book “' + job.title + '”' : '';
    const context = await loaded.createContext({ contextSize: CONTEXT_SIZE });
    try {
      const ask = async (prompt, maxTokens, onText) => {
        const session = new lib.LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: 'You are a careful reader who writes clear, condensed summaries. You only use what the text says and never add anything to it.' });
        job.abort = new AbortController();
        try { return (await session.prompt(prompt, { maxTokens, temperature: 0.2, signal: job.abort.signal, stopOnAbortSignal: true, onTextChunk: onText })).trim(); }
        finally { job.abort = null; await session.dispose({ disposeSequence: true }); }
      };
      // Many parts: notes on each, then the summary from the notes (and from the notes of the notes while they are still too many).
      let notes = null;
      if (chunks.length > 1) {
        let parts = chunks, round = 0;
        while (true) {
          const written = [];
          for (let i = 0; i < parts.length; i++) {
            if (job.cancelled) return finishCancelled(job);
            job.stage = (round ? 'Condensing the notes… ' : 'Reading the ' + what + '… ') + 'part ' + (i + 1) + ' of ' + parts.length;
            written.push(await ask('This is part ' + (i + 1) + ' of ' + parts.length + ' of a ' + what + book + where + '. Write the key ideas and facts of this part as 3 to 6 short bullet points, keeping names, numbers and terms exact.\n\nText:\n' + parts[i], NOTES_TOKENS, () => {}));
          }
          const joined = written.map((note, i) => 'Part ' + (i + 1) + ':\n' + note).join('\n\n');
          if (measure(joined) <= PART_TOKENS || written.length === 1) { notes = joined; break; }
          parts = splitIntoChunks(joined, measure, PART_TOKENS); round++;
        }
      }
      if (job.cancelled) return finishCancelled(job);
      job.stage = 'Writing the summary…';
      const body = notes ? 'These are notes on every part of a ' + what + book + where + ':\n\n' + notes : 'This is a ' + what + book + where + ':\n\n' + chunks[0];
      const prompt = body + '\n\nWrite a condensed summary of this ' + what + '. First one short paragraph with its general ideas. Then the heading "Important takeaways:" followed by the 3 to 7 most important points, one per line, each starting with "- ". Be specific, keep names and facts exact, and do not add anything that is not in the text.';
      job.text = '';
      const text = await ask(prompt, FINAL_TOKENS, piece => { job.text += piece; });
      if (job.cancelled) return finishCancelled(job);
      job.text = tidy(text); job.engine = engine; job.status = 'done'; job.stage = 'Done.';
      if (job.bookId && job.text) { try { await remember(job.bookId, job.hash, { text: job.text, model: true, kind: job.kind, label: job.label, engine, at: Date.now() }); } catch (error) { log('the summary could not be remembered: ' + (error?.message || error)); } }
    } finally { try { await context.dispose(); } catch {} }
  }
  function finishCancelled(job) { job.status = 'cancelled'; job.stage = 'Cancelled.'; }

  async function dispose() { cancelDownload(); for (const job of jobs.values()) cancelJob(job.id); await unload(); }

  return { status, startDownload, cancelDownload, deleteModel, summarize, job, cancelJob, gpuChanged, unload, dispose, MODEL, modelPath, hash: summaryHash };
}

// What names a summary among the ones remembered: the kind and the text, digested (the same page asked for again finds its summary; a page whose text changed does not).
const summaryHash = (kind, text) => crypto.createHash('sha1').update(String(kind || 'page') + '\n' + String(text || '').replace(/\r\n?/g, '\n').trim()).digest('hex');

// The model's text as the reader shows it: the heading on its own line, every point on a line of its own starting "- ".
function tidy(text) {
  return String(text || '').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').replace(/\s*(Important takeaways:?)\s*/i, '\n\n$1\n').replace(/^\s*[•*]\s+/gm, '- ').replace(/\n{3,}/g, '\n\n').trim();
}

module.exports = { createSummaryService, MODEL, tidy, summaryHash };
