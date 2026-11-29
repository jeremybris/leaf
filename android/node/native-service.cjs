'use strict';
// Leaf on Android: what the phone does for Leaf's program (NativeService.java in the app): running the colorization model with ONNX Runtime for
// Android, and turning a picture into pixels and pixels into a PNG. The app tells Node where to ask in LEAF_ANDROID_NATIVE ("port:word").
// This file is both halves of what Windows has as native code: `onnxruntime-node` (InferenceSession, Tensor: the part colorizer-worker.cjs uses)
// and Electron's nativeImage (createFromBuffer, createFromBitmap: the part colorizer.cjs uses; here they answer with promises).
const http = require('node:http');

function address() { const [port, word] = String(process.env.LEAF_ANDROID_NATIVE || '').split(':'); return port && word ? { port: Number(port), word } : null; }
const available = () => Boolean(address());

function call(path, body = Buffer.alloc(0)) {
  return new Promise((resolve, reject) => {
    const at = address(); if (!at) { reject(new Error('This part of Leaf is not available here.')); return; }
    const req = http.request({ host: '127.0.0.1', port: at.port, path, method: 'POST', agent: false, headers: { 'Content-Length': body.length, 'X-Leaf-Token': at.word, 'Content-Type': 'application/octet-stream' } }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('error', reject);
      res.on('end', () => { const answer = Buffer.concat(chunks); if (res.statusCode === 200) resolve(answer); else reject(new Error(answer.toString('utf8').slice(0, 300) || 'The phone could not do it (' + res.statusCode + ').')); });
    });
    req.on('error', reject); req.end(body);
  });
}

// ---- onnxruntime-node, the part Leaf uses ----
class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
const floatsOf = data => (data instanceof Float32Array ? data : Float32Array.from(data));
const InferenceSession = {
  async create(modelPath) {
    const id = Number((await call('/load?path=' + encodeURIComponent(String(modelPath)))).toString('utf8'));
    return {
      async run(feeds) {
        const names = Object.keys(feeds), header = Buffer.from(JSON.stringify({ inputs: names.map(name => ({ name, dims: feeds[name].dims })) }), 'utf8'), length = Buffer.alloc(4); length.writeInt32LE(header.length);
        const parts = [length, header]; for (const name of names) { const floats = floatsOf(feeds[name].data); parts.push(Buffer.from(floats.buffer, floats.byteOffset, floats.byteLength)); }
        const answer = await call('/run?id=' + id, Buffer.concat(parts)), size = answer.readInt32LE(0), outputs = JSON.parse(answer.toString('utf8', 4, 4 + size)).outputs, result = {}; let at = 4 + size;
        for (const output of outputs) { const count = output.dims.reduce((a, b) => a * b, 1), floats = new Float32Array(count); Buffer.from(floats.buffer).set(answer.subarray(at, at + count * 4)); at += count * 4; result[output.name] = new Tensor('float32', floats, output.dims); }
        return result;
      },
      async release() { await call('/release?id=' + id).catch(() => {}); },
    };
  },
};

// ---- Electron's nativeImage, the part Leaf's colorizer uses (as promises: the phone is asked) ----
const nativeImage = {
  async createFromBuffer(buffer) {
    let answer = null; try { answer = await call('/decode', Buffer.from(buffer)); } catch { answer = null; }
    if (!answer || answer.length < 8) return { isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }), toBitmap: () => Buffer.alloc(0) };
    const width = answer.readInt32LE(0), height = answer.readInt32LE(4), pixels = answer.subarray(8);
    return { isEmpty: () => !(width > 0 && height > 0), getSize: () => ({ width, height }), toBitmap: () => pixels };
  },
  createFromBitmap(pixels, { width, height }) { return { toPNG: () => call('/encode?w=' + width + '&h=' + height, Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)) }; },
};

module.exports = { available, address, call, InferenceSession, Tensor, nativeImage };
