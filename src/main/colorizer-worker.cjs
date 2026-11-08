'use strict';
// The colorization model, run in a process of its own (1.8.82): a Node process started from Leaf's main process (Electron run as plain Node), because
// ONNX Runtime's binding cannot run inside Electron's main process itself (it traps there; in Electron's Node mode it runs). The main process sends
// the page as pixels (RGB in 0..1), this process denoises it when the denoiser is there, turns it grey, pads it to multiples of 32, runs the
// generator with no colour hints, and sends the painting back as RGB bytes of the page's size. One message at a time; see colorizer.cjs.
const path = require('path');

const MULTIPLE = 32, SIGMA = 25 / 255;
let ort = null, session = null, denoiser = null, engine = null;

function runtime(modulePath) { if (!ort) ort = require(modulePath || 'onnxruntime-node'); return ort; }
async function load({ modulePath, modelPath, denoiserPath, providers }) {
  const rt = runtime(modulePath);
  let last = null; session = null; denoiser = null; engine = null;
  for (const list of providers) {
    try { session = await rt.InferenceSession.create(modelPath, { executionProviders: list, graphOptimizationLevel: 'all' }); engine = list[0] === 'dml' ? 'gpu' : 'cpu'; break; }
    catch (error) { last = error; process.send({ kind: 'log', message: 'the model could not be loaded with ' + list[0] + ': ' + (error?.message || error) }); }
  }
  if (!session) throw last || new Error('The colorization model could not be loaded.');
  if (denoiserPath) { try { denoiser = await rt.InferenceSession.create(denoiserPath, { executionProviders: engine === 'gpu' ? ['dml'] : ['cpu'] }); } catch (error) { process.send({ kind: 'log', message: 'the denoiser could not be loaded: ' + (error?.message || error) }); denoiser = null; } }
  return { engine, denoiser: Boolean(denoiser) };
}
async function denoise(rgb, width, height) {
  if (!denoiser) return rgb;
  const w = width - (width % 2), h = height - (height % 2), n = w * h, data = new Float32Array(3 * n);
  for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) data.set(rgb.subarray(c * width * height + y * width, c * width * height + y * width + w), c * n + y * w);
  const out = await denoiser.run({ image: new ort.Tensor('float32', data, [1, 3, h, w]), sigma: new ort.Tensor('float32', new Float32Array([SIGMA]), [1]) }), noise = out.noise.data, clean = new Float32Array(rgb);
  for (let c = 0; c < 3; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = c * width * height + y * width + x, v = rgb[i] - noise[c * n + y * w + x]; clean[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
  return clean;
}
async function paint({ width, height, rgb }) {
  if (!session) throw new Error('The colorization model is not loaded.');
  rgb = await denoise(rgb, width, height);
  const n = width * height, pw = Math.ceil(width / MULTIPLE) * MULTIPLE, ph = Math.ceil(height / MULTIPLE) * MULTIPLE, sketch = new Float32Array(5 * pw * ph);
  sketch.fill(1, 0, pw * ph);   // (paper beyond the page; the hint channels stay zero)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const p = y * width + x; sketch[y * pw + x] = 0.299 * rgb[p] + 0.587 * rgb[n + p] + 0.114 * rgb[2 * n + p]; }
  const out = await session.run({ sketch: new ort.Tensor('float32', sketch, [1, 5, ph, pw]) }), color = out.color.data, bytes = new Uint8Array(3 * n);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const q = y * pw + x, p = (y * width + x) * 3; for (let c = 0; c < 3; c++) { const v = Math.round((color[c * pw * ph + q] * 0.5 + 0.5) * 255); bytes[p + c] = v < 0 ? 0 : v > 255 ? 255 : v; } }
  return { width, height, rgb: bytes };
}

process.on('message', async message => {
  const { id, kind } = message || {};
  try {
    if (kind === 'load') process.send({ id, result: await load(message) });
    else if (kind === 'paint') process.send({ id, result: await paint(message) });
    else if (kind === 'unload') { try { await session?.release?.(); } catch {} try { await denoiser?.release?.(); } catch {} session = null; denoiser = null; engine = null; process.send({ id, result: true }); }
    else if (kind === 'exit') process.exit(0);
    else throw new Error('Unknown message: ' + kind);
  } catch (error) { process.send({ id, error: String(error?.message || error || 'The painting failed.') }); }
});
process.on('disconnect', () => process.exit(0));
