'use strict';
// Runs one conversion from bytes in a worker thread (worker.cjs) and answers with { data: Buffer, notes }. job.stop (set here) ends the thread: a cancelled conversion costs nothing but the time it already took.
const { Worker } = require('node:worker_threads');

function createWorkerRunner({ workerPath, WorkerClass = Worker, heapMb = 3072 } = {}) {
  return ({ id, file, job }) => new Promise((resolve, reject) => {
    let settled = false;
    const worker = new WorkerClass(workerPath, { workerData: { id, file }, resourceLimits: { maxOldGenerationSizeMb: heapMb } });
    const done = (fn, value) => { if (settled) return; settled = true; fn(value); };
    if (job) job.stop = () => { worker.terminate().catch(() => {}); done(reject, Object.assign(new Error('Stopped.'), { name: 'ServiceError', code: 'cancelled' })); };
    worker.once('message', message => {
      if (message && message.ok) done(resolve, { data: Buffer.from(message.data.buffer, message.data.byteOffset, message.data.length), notes: message.notes || [] });
      else done(reject, Object.assign(new Error((message && message.error) || 'The file could not be converted.'), { name: (message && message.name) || 'Error' }));
    });
    worker.once('error', error => done(reject, /memory/i.test(String(error && (error.code || error.message))) ? new Error('The file is too big to be converted (the computer ran out of memory).') : error));
    worker.once('exit', code => done(reject, new Error('The conversion stopped unexpectedly (' + code + ').')));
  });
}
const inProcessRunner = ({ id, file }) => { const { convertBytes } = require('./engine.cjs'); return Promise.resolve().then(() => convertBytes(id, require('node:fs').readFileSync(file))); };

module.exports = { createWorkerRunner, inProcessRunner };
