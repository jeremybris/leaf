'use strict';
// The worker thread of the Convert tab: reads one file, converts it from its bytes (engine.cjs) and hands the result back. It runs in its own thread so that a big book never holds up the program's window and server.
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const { convertBytes } = require('./engine.cjs');

(async () => {
  try {
    const input = await fs.promises.readFile(workerData.file);
    const result = convertBytes(workerData.id, input);
    const data = new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.length).slice();
    parentPort.postMessage({ ok: true, data, notes: result.notes || [] }, [data.buffer]);
  } catch (error) {
    parentPort.postMessage({ ok: false, error: (error && error.message) || 'The file could not be converted.', name: (error && error.name) || 'Error' });
  }
})();
