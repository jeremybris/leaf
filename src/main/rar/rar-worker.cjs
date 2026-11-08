'use strict';
// The worker thread that runs the RAR reader, so that unpacking a page never holds up the rest of Leaf. Messages in: { id, op: 'list' | 'read', file, position }; out: { id, ok, result } or { id, ok: false, error }.
const { parentPort, workerData } = require('node:worker_threads');
const { createRarReader } = require('./rar-reader.cjs');

const reader = createRarReader({ unrar: require('node-unrar-js'), tmpRoot: workerData && workerData.tmpRoot || undefined });
parentPort.on('message', async ({ id, op, file, position }) => {
  try {
    if (op === 'list') { parentPort.postMessage({ id, ok: true, result: await reader.list(file) }); return; }
    if (op === 'read') {
      const { name, bytes } = await reader.read(file, position), copy = new Uint8Array(bytes);   // a copy of its own, so that handing it over does not take a shared buffer pool with it
      parentPort.postMessage({ id, ok: true, result: { name, bytes: copy } }, [copy.buffer]); return;
    }
    throw new Error('Unknown request: ' + op);
  } catch (error) { parentPort.postMessage({ id, ok: false, error: { message: error && error.message || 'The RAR reader failed.', code: error && error.code || 'failed', leaky: !!(error && error.leaky) } }); }
});
