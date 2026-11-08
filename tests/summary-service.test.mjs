// Run with: node --test
// The summary service of the main process: the model's download (with resume and cancel) and removal, and summaries
// as jobs — from the key sentences without the model, from the model's parts and notes with it (a stand-in model here).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createSummaryService, MODEL, tidy } = require('../src/main/summary/model.cjs');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const settle = async (service, id) => { while (['queued', 'running'].includes(service.job(id).status)) await wait(10); return service.job(id); };
const PAGE = 'The library keeps books in folders on this computer. Each book is shown as a cover with its title and author. Readers open a book from its cover, and the reader remembers the page they were on. Books can be shared with other computers on the same network. The host keeps the library and the other computers stream the books from it. Covers come from the first page of a book, or from the internet when the first page is not a cover.';

// A stand-in for Hugging Face: a file served with Range support, slowly when asked.
function fakeServer(bytes, { slow = false } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.headers.range || 'full');
    const range = /bytes=(\d+)-/.exec(req.headers.range || ''), start = range ? Number(range[1]) : 0;
    res.writeHead(range ? 206 : 200, { 'content-length': bytes.length - start, ...(range ? { 'content-range': 'bytes ' + start + '-' + (bytes.length - 1) + '/' + bytes.length } : {}) });
    if (!slow) return res.end(bytes.subarray(start));
    let at = start; const tick = () => { if (at >= bytes.length) return res.end(); res.write(bytes.subarray(at, at + 4096)); at += 4096; setTimeout(tick, 2); }; tick();
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, requests, url: 'http://127.0.0.1:' + server.address().port + '/model.gguf' })));
}
// A stand-in for node-llama-cpp: a model whose tokens are words and whose answers are canned.
function fakeLlama(answers) {
  const calls = [];
  return {
    calls,
    lib: {
      getLlama: async () => ({ gpu: false, dispose: async () => {} }),
    },
  };
}
function stubLib(calls, { slow = 0 } = {}) {
  return {
    async getLlama() {
      return {
        gpu: false, dispose: async () => {},
        async loadModel() {
          return {
            tokenize: text => text.split(/\s+/).filter(Boolean),
            async createContext() { return { getSequence: () => ({}), dispose: async () => {} }; },
            dispose: async () => {},
          };
        },
      };
    },
    LlamaChatSession: class {
      constructor(options) { this.options = options; }
      async prompt(prompt, { onTextChunk, signal, maxTokens }) {
        calls.push({ prompt, maxTokens });
        const reply = /Write the key ideas/.test(prompt) ? '- note from part ' + (/part (\d+) of/.exec(prompt)?.[1] || '?') + '\n- another note' : 'General ideas of the text.\n\nImportant takeaways:\n- first point\n- second point';
        for (const piece of reply.split(/(?<=\s)/)) { if (slow) await wait(slow); if (signal?.aborted) return reply.slice(0, 5); onTextChunk?.(piece); }
        return reply;
      }
      async dispose() {}
    },
  };
}
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-summary-'));

test('status: no model, nothing downloading; the model’s name, size and licence are told', async () => {
  const service = createSummaryService({ dir: tempDir(), loadLlama: async () => stubLib([]) });
  const status = service.status();
  assert.equal(status.downloaded, false); assert.equal(status.downloading, null); assert.equal(status.loaded, false);
  assert.equal(status.model.name, MODEL.name); assert.match(status.model.about, /GB/); assert.equal(status.model.license, 'Apache 2.0');
  assert.match(MODEL.url, /^https:\/\/huggingface\.co\/Qwen\/Qwen2\.5-1\.5B-Instruct-GGUF\/resolve\/main\/qwen2\.5-1\.5b-instruct-q4_k_m\.gguf$/);
  await service.dispose();
});

test('without the model a summary is the key sentences, at once, and says it was not the model', async () => {
  const service = createSummaryService({ dir: tempDir(), loadLlama: async () => stubLib([]) });
  const job = await settle(service, service.summarize({ text: PAGE, kind: 'page', label: 'page 3', title: 'Leaf' }).id);
  assert.equal(job.status, 'done'); assert.equal(job.model, false); assert.match(job.text, /Important takeaways:/);
  const empty = await settle(service, service.summarize({ text: 'one two', kind: 'page' }).id);
  assert.equal(empty.status, 'error'); assert.match(empty.error, /not enough text/);
  await service.dispose();
});

test('download: progress, a cancel that keeps the part, a resume with a Range request, then the whole file', async () => {
  const bytes = Buffer.alloc(300 * 1024); for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  const { server, requests, url } = await fakeServer(bytes, { slow: true });
  const original = MODEL.url; MODEL.url = url;
  try {
    const dir = tempDir(), service = createSummaryService({ dir, loadLlama: async () => stubLib([]) });
    await service.startDownload();
    while (!(service.status().downloading?.received > 40 * 1024)) await wait(5);
    const progress = service.status().downloading;
    assert.equal(progress.total, bytes.length); assert.ok(progress.percent > 0 && progress.percent < 100);
    service.cancelDownload(); await wait(60);
    assert.equal(service.status().downloading, null); assert.equal(service.status().downloaded, false); assert.equal(service.status().downloadError, null, 'a cancel is not a failure');
    const part = fs.statSync(path.join(dir, MODEL.file + '.part')).size; assert.ok(part > 0 && part < bytes.length);
    await service.startDownload(); while (service.status().downloading) await wait(10);
    assert.equal(requests[1], 'bytes=' + part + '-', 'the second request asks for the rest');
    assert.equal(service.status().downloaded, true); assert.equal(service.status().bytes, bytes.length);
    assert.ok(fs.readFileSync(path.join(dir, MODEL.file)).equals(bytes), 'the file is whole and right');
    assert.equal(fs.existsSync(path.join(dir, MODEL.file + '.part')), false);
    await service.deleteModel();
    assert.equal(service.status().downloaded, false); assert.equal(fs.existsSync(path.join(dir, MODEL.file)), false);
    await service.dispose();
  } finally { MODEL.url = original; server.close(); }
});

test('a download that fails is reported and can be tried again; a model that is short is not kept', async () => {
  const server = http.createServer((_req, res) => { res.writeHead(503); res.end(); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const original = MODEL.url; MODEL.url = 'http://127.0.0.1:' + server.address().port + '/x';
  try {
    const service = createSummaryService({ dir: tempDir(), loadLlama: async () => stubLib([]) });
    await service.startDownload(); while (service.status().downloading) await wait(10);
    assert.match(service.status().downloadError, /HTTP 503/); assert.equal(service.status().downloaded, false);
    await service.dispose();
  } finally { MODEL.url = original; server.close(); }
});

test('with the model: one part is summarized straight; many parts get notes first, then the summary, and the stage says where it is', async () => {
  const dir = tempDir(); fs.writeFileSync(path.join(dir, MODEL.file), 'gguf');
  const calls = [], service = createSummaryService({ dir, loadLlama: async () => stubLib(calls, { slow: 1 }) });
  const short = await settle(service, service.summarize({ text: PAGE, kind: 'page', label: 'page 3', title: 'Leaf' }).id);
  assert.equal(short.status, 'done'); assert.equal(short.model, true);
  assert.equal(calls.length, 1); assert.match(calls[0].prompt, /This is a page of the book “Leaf” \(page 3\):/); assert.match(calls[0].prompt, /Important takeaways:/);
  assert.equal(short.text, 'General ideas of the text.\n\nImportant takeaways:\n- first point\n- second point');
  calls.length = 0;
  const long = Array.from({ length: 80 }, (_, i) => 'Paragraph ' + i + '. ' + PAGE).join('\n\n');   // about 5,800 words: three parts of 2,300
  const stages = new Set(); const started = service.summarize({ text: long, kind: 'chapter', label: 'Chapter 2', title: 'Leaf' });
  while (['queued', 'running'].includes(service.job(started.id).status)) { stages.add(service.job(started.id).stage); await wait(2); }
  const job = service.job(started.id);
  assert.equal(job.status, 'done');
  const notes = calls.filter(call => /Write the key ideas/.test(call.prompt)), final = calls.filter(call => /Write a condensed summary/.test(call.prompt));
  assert.ok(notes.length >= 2, 'notes on each part: ' + notes.length); assert.equal(final.length, 1);
  assert.match(final[0].prompt, /These are notes on every part of a chapter of the book “Leaf” \(Chapter 2\):/); assert.match(final[0].prompt, /Part 1:\n- note from part 1/);
  assert.ok([...stages].some(stage => /Reading the chapter… part 1 of \d/.test(stage)), [...stages].join(' | '));
  assert.ok(service.status().loaded, 'the model stays loaded for the next summary');
  await service.dispose(); assert.equal(service.status().loaded, false);
});

test('a summary under way can be cancelled, and deleting the model cancels it too', async () => {
  const dir = tempDir(); fs.writeFileSync(path.join(dir, MODEL.file), 'gguf');
  const service = createSummaryService({ dir, loadLlama: async () => stubLib([], { slow: 5 }) });
  const started = service.summarize({ text: PAGE, kind: 'page' });
  await wait(20); service.cancelJob(started.id);
  const job = await settle(service, started.id); assert.equal(job.status, 'cancelled');
  const second = service.summarize({ text: PAGE, kind: 'page' }); await wait(20);
  await service.deleteModel();
  assert.equal((await settle(service, second.id)).status, 'cancelled'); assert.equal(service.status().downloaded, false);
  const queued = service.summarize({ text: PAGE, kind: 'page' }), after = service.summarize({ text: PAGE, kind: 'page' });
  service.cancelJob(after.id); assert.equal(service.job(after.id).status, 'cancelled', 'a queued job is cancelled at once');
  assert.equal((await settle(service, queued.id)).status, 'done');
  await service.dispose();
});

test('the model’s text is tidied: no bold marks or heading marks, every point on a "- " line, the heading on its own line', () => {
  assert.equal(tidy('**General** ideas. Important takeaways: • one\n* two\n\n\n- three'), 'General ideas.\n\nImportant takeaways:\n- one\n- two\n\n- three');
  assert.equal(tidy('### Summary\nText.'), 'Summary\nText.');
});

// ---- 1.8.88: the graphics card, the fall back to the processor, and summaries remembered
// A stand-in runtime that notes the gpu option it was asked for, pretends to be on the card, and may refuse to load the model there.
function gpuLib(calls, { failOnGpu = false } = {}) {
  const base = stubLib(calls);
  return {
    ...base,
    async getLlama(options) {
      calls.push({ getLlama: options });
      const llama = await base.getLlama(options), onGpu = options.gpu !== false;
      return { ...llama, gpu: onGpu ? 'vulkan' : false, async loadModel(args) { if (onGpu && failOnGpu) throw new Error('vulkan: out of device memory'); return llama.loadModel(args); } };
    },
  };
}

test('the runtime is asked for the graphics card (gpu "auto") when wanted and for the processor (gpu false) when not; the status says which engine is at work', async () => {
  const dir = tempDir(); fs.writeFileSync(path.join(dir, MODEL.file), 'gguf');
  let wanted = true; const calls = [], service = createSummaryService({ dir, loadLlama: async () => gpuLib(calls), useGpu: () => wanted });
  assert.equal(service.status().gpuWanted, true); assert.equal(service.status().engine, null, 'nothing loaded yet');
  const job = await settle(service, service.summarize({ text: PAGE, kind: 'page' }).id);
  assert.equal(job.status, 'done'); assert.equal(job.engine, 'vulkan', 'the summary says where it was written');
  assert.deepEqual(calls.find(call => call.getLlama).getLlama, { build: 'never', logLevel: 'error', gpu: 'auto' });
  assert.equal(service.status().engine, 'vulkan');
  wanted = false; await service.gpuChanged();
  assert.equal(service.status().loaded, false, 'the model is let go when the choice changes, so it loads again the new way');
  calls.length = 0;
  const again = await settle(service, service.summarize({ text: PAGE, kind: 'page' }).id);
  assert.equal(again.engine, 'cpu'); assert.deepEqual(calls.find(call => call.getLlama).getLlama, { build: 'never', logLevel: 'error', gpu: false });
  assert.equal(service.status().gpuWanted, false); assert.equal(service.status().engine, 'cpu');
  await service.dispose();
});

test('a model that will not load on the graphics card is loaded on the processor instead, and the summary is still written', async () => {
  const dir = tempDir(); fs.writeFileSync(path.join(dir, MODEL.file), 'gguf');
  const calls = [], logs = [], service = createSummaryService({ dir, loadLlama: async () => gpuLib(calls, { failOnGpu: true }), log: line => logs.push(line) });
  const job = await settle(service, service.summarize({ text: PAGE, kind: 'page' }).id);
  assert.equal(job.status, 'done', job.error); assert.equal(job.model, true); assert.equal(job.engine, 'cpu');
  assert.deepEqual(calls.filter(call => call.getLlama).map(call => call.getLlama.gpu), ['auto', false], 'the card first, then the processor');
  assert.ok(logs.some(line => /could not be loaded on the graphics card .*out of device memory.*loading it on the processor/.test(line)), logs.join('\n'));
  await service.dispose();
});

test('a summary the model wrote is remembered with its book under the digest of its text, and the same text asked for again is answered from memory at once', async () => {
  const dir = tempDir(); fs.writeFileSync(path.join(dir, MODEL.file), 'gguf');
  const kept = new Map(), calls = [];
  const service = createSummaryService({ dir, loadLlama: async () => gpuLib(calls), remember: async (bookId, hash, record) => { kept.set(bookId + '/' + hash, record); }, recall: async (bookId, hash) => kept.get(bookId + '/' + hash) || null });
  const first = await settle(service, service.summarize({ text: PAGE, kind: 'page', label: 'page 3', bookId: 'abcdef1234' }).id);
  assert.equal(first.status, 'done'); assert.equal(first.remembered, false);
  const hash = service.hash('page', PAGE); assert.match(hash, /^[a-f0-9]{40}$/);
  assert.deepEqual([...kept.keys()], ['abcdef1234/' + hash]); assert.equal(kept.get('abcdef1234/' + hash).text, first.text); assert.equal(kept.get('abcdef1234/' + hash).model, true); assert.equal(kept.get('abcdef1234/' + hash).engine, 'vulkan');
  const prompts = calls.filter(call => call.prompt).length;
  const second = await settle(service, service.summarize({ text: PAGE + '\r\n', kind: 'page', label: 'page 3', bookId: 'abcdef1234' }).id);
  assert.equal(second.status, 'done'); assert.equal(second.remembered, true); assert.equal(second.text, first.text); assert.equal(second.model, true);
  assert.equal(calls.filter(call => call.prompt).length, prompts, 'the model was not asked again');
  const other = await settle(service, service.summarize({ text: PAGE, kind: 'chapter', bookId: 'abcdef1234' }).id);
  assert.equal(other.remembered, false, 'another kind of summary of the same text is its own');
  const noBook = await settle(service, service.summarize({ text: PAGE, kind: 'page' }).id);
  assert.equal(noBook.remembered, false); assert.equal(kept.size, 2, 'a summary without a book is not remembered');
  assert.ok(service.summarize({ text: PAGE, kind: 'page' }).id !== service.summarize({ text: PAGE, kind: 'page' }).id && /^j\d+[a-f0-9]{6}$/.test(first.id), 'job ids are not to be guessed');
  await service.dispose();
});

test('without the model, nothing is remembered and a remembered summary from the model is still given', async () => {
  const dir = tempDir(); const kept = new Map(); kept.set('abcdef1234/' + createSummaryService({ dir }).hash('page', PAGE), { text: 'From the host.', model: true, engine: 'vulkan', host: true });
  const service = createSummaryService({ dir, loadLlama: async () => stubLib([]), remember: async (bookId, hash, record) => { kept.set(bookId + '/' + hash, record); }, recall: async (bookId, hash) => kept.get(bookId + '/' + hash) || null });
  const job = await settle(service, service.summarize({ text: PAGE, kind: 'page', bookId: 'abcdef1234' }).id);
  assert.equal(job.text, 'From the host.'); assert.equal(job.model, true); assert.equal(job.remembered, true); assert.equal(job.engine, 'vulkan'); assert.equal(job.host, true, 'a summary the host handed over says so when found again');
  const plain = await settle(service, service.summarize({ text: PAGE, kind: 'chapter', bookId: 'abcdef1234' }).id);
  assert.equal(plain.model, false); assert.equal(kept.size, 1, 'the key sentences are not remembered: the model may be downloaded later');
  await service.dispose();
});
