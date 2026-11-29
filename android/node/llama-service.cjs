'use strict';
// Leaf on Android: the local language model (summaries). On Windows src/main/summary/model.cjs runs the model with node-llama-cpp, which has no
// Android build. Here the phone runs it (llama.cpp built into the app: LlamaBridge.java, asked through NativeService.java), and this file is the
// part of node-llama-cpp that Leaf uses, so that Leaf's own summary code is used as it is: getLlama → loadModel → tokenize / createContext →
// LlamaChatSession.prompt. android/prepare.cjs puts a package named node-llama-cpp in the bundle that is only this file.
const http = require('node:http'), { StringDecoder } = require('node:string_decoder');
const native = require('./native-service.cjs');

// How many tokens a text is, near enough to cut it into parts (the app does not ask the phone for every count: Leaf counts as it cuts, many times
// over). On the high side on purpose; when a part still turns out longer, the phone makes the room for it (llm-bridge.cpp).
function countTokens(text) {
  const value = String(text || ''); let latin = 0, near = 0, wide = 0;
  for (let i = 0; i < value.length; i++) { const code = value.charCodeAt(i); if (code < 0x250) latin++; else if (code < 0x590) near++; else wide++; }   // (near: Greek, Cyrillic, Armenian; wide: every other script — Hebrew, Arabic, the scripts of India, Thai, Chinese, Japanese, Korean — about a token a character, sometimes more)
  return Math.ceil(latin / 3.2 + near / 2 + wide * 1.5);
}

// One answer, written by the phone piece by piece. Stopped (the signal) answers with what was written so far, as node-llama-cpp does with stopOnAbortSignal.
function generate(model, systemPrompt, prompt, { maxTokens = 256, temperature = 0.2, signal, onTextChunk } = {}) {
  return new Promise((resolve, reject) => {
    const at = native.address(); if (!at) { reject(new Error('Summaries by the local language model are not available here.')); return; }
    const system = Buffer.from(String(systemPrompt || ''), 'utf8'), head = Buffer.alloc(4); head.writeInt32LE(system.length);
    const body = Buffer.concat([head, system, Buffer.from(String(prompt || ''), 'utf8')]);
    const decoder = new StringDecoder('utf8'); let text = '', pending = Buffer.alloc(0), settled = false, request = null;
    const finish = (error) => { if (settled) return; settled = true; if (signal) signal.removeEventListener('abort', stop); text += decoder.end(); if (error) reject(error); else resolve(text); };
    const stop = () => { if (request) request.destroy(); finish(null); };
    if (signal && signal.aborted) { finish(null); return; }
    if (signal) signal.addEventListener('abort', stop, { once: true });
    request = http.request({ host: '127.0.0.1', port: at.port, path: '/llm/generate?id=' + model.id + '&ctx=' + model.contextSize + '&max=' + Math.max(1, Math.round(maxTokens)) + '&temp=' + Number(temperature), method: 'POST', agent: false, headers: { 'Content-Length': body.length, 'X-Leaf-Token': at.word, 'Content-Type': 'application/octet-stream' } }, response => {
      if (response.statusCode !== 200) { const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => finish(new Error(Buffer.concat(chunks).toString('utf8').slice(0, 300) || 'The phone could not run the language model.'))); return; }
      response.on('data', chunk => {
        pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
        while (!settled && pending.length >= 5) {
          const kind = pending[0], length = pending.readInt32LE(1); if (pending.length < 5 + length) break;
          const bytes = pending.subarray(5, 5 + length); pending = pending.subarray(5 + length);
          if (kind === 1) { const piece = decoder.write(bytes); if (piece) { text += piece; try { if (onTextChunk) onTextChunk(piece); } catch {} } }
          else if (kind === 2) finish(null);
          else if (kind === 3) finish(new Error(bytes.toString('utf8') || 'The language model failed.'));
        }
      });
      response.on('end', () => finish(new Error('The language model stopped before it was done. The phone may have too little free memory.')));
      response.on('error', error => finish(error));
    });
    request.on('error', error => finish(signal && signal.aborted ? null : error));
    request.end(body);
  });
}

async function getLlama() {
  if (!native.available() || (await native.call('/llm/available')).toString('utf8') !== 'yes') throw new Error('Summaries by the local language model are not in this build of Leaf for Android.');
  return {
    gpu: false,   // (the processor)
    async loadModel({ modelPath }) {
      const model = { id: (await native.call('/llm/load?path=' + encodeURIComponent(String(modelPath)))).toString('utf8'), contextSize: 4096 };
      return {
        tokenize: text => ({ length: countTokens(text) }),
        async createContext({ contextSize = 4096 } = {}) { const context = { model: { ...model, contextSize } }; return { getSequence: () => context, async dispose() {} }; },
        async dispose() { await native.call('/llm/release?id=' + model.id).catch(() => {}); },
      };
    },
    async dispose() {},
  };
}

class LlamaChatSession {
  constructor({ contextSequence, systemPrompt = '' } = {}) { this.sequence = contextSequence; this.systemPrompt = systemPrompt; }
  prompt(text, options = {}) { return generate(this.sequence.model, this.systemPrompt, text, options); }
  async dispose() {}
}

module.exports = { getLlama, LlamaChatSession, countTokens };
