'use strict';
// Leaf on Android: the colorization worker. On Windows src/main/colorizer-worker.cjs is run in a process of its own (child_process.fork) and talks
// through process.send / process.on('message'). The app's Node cannot start another process, so here the same file runs in a worker thread:
// this wrapper gives it those two, and forkInThread (below) gives colorizer.cjs something that looks like the process it would have started.
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const { EventEmitter } = require('node:events');

if (!isMainThread && workerData && workerData.leafColorizerScript) {
  process.send = message => { parentPort.postMessage(message); return true; };
  parentPort.on('message', message => process.emit('message', message));
  require(workerData.leafColorizerScript);
}

// What colorizer.cjs gets from "fork": send, kill, and the events message, exit and error.
function forkInThread(script) {
  const child = new EventEmitter(), worker = new Worker(__filename, { workerData: { leafColorizerScript: script } });
  child.pid = undefined; child.stdout = null; child.stderr = null; child.connected = true;
  worker.on('message', message => child.emit('message', message));
  worker.on('error', error => child.emit('error', error));
  worker.on('exit', code => { child.connected = false; child.emit('exit', code, null); });
  child.send = message => { worker.postMessage(message); return true; };
  child.kill = () => { worker.terminate().catch(() => {}); return true; };
  return child;
}

module.exports = { forkInThread };
