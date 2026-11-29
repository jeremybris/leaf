'use strict';
// Leaf on Android: where the Node runtime inside the app starts. `electron` is the stand-in of electron-shim.cjs, express gets the bridge's
// routes in front of Leaf's own, the parts that need a program of Windows or a native library that Android does not have are answered by
// small stand-ins, and then Leaf's own program is run as it is.
const Module = require('node:module'), path = require('node:path'), fs = require('node:fs');
const shim = require('./electron-shim.cjs');
process.env.LEAF_ANDROID = '1';
if (process.env.LEAF_DICTIONARY_BUNDLE === undefined) process.env.LEAF_DICTIONARY_BUNDLE = path.join(__dirname, '..', '..', 'dictionary', 'leaf-dictionary.dat');
try { fs.rmSync(path.join(shim.dataDir, 'leaf-url.txt'), { force: true }); } catch {}

require('./polyfills.cjs');   // (what this Node runtime lacks; the app also loads it with -r, for the worker threads)

const absent = name => { const error = new Error('This part of Leaf (' + name + ') is not available on Android.'); error.code = 'MODULE_NOT_FOUND'; return error; };
const realLoad = Module._load;
let wrappedExpress = null, androidUpdater = null;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return shim.electron;
  if (request === 'express') { if (!wrappedExpress) wrappedExpress = shim.wrapExpress(realLoad.call(this, request, parent, isMain)); return wrappedExpress; }
  if (request === 'onnxruntime-node' || request === 'node-llama-cpp' || request.startsWith('@node-llama-cpp/')) throw absent(request);
  if (request === './updater.cjs' && parent && /[\/]src[\/]main[\/]main.cjs$/.test(String(parent.filename))) { if (!androidUpdater) androidUpdater = require('./updater-android.cjs').forAndroid(realLoad.call(this, request, parent, isMain), { askPage: shim.askPage, updatesDir: path.join(process.env.LEAF_ANDROID_CACHE || shim.dataDir, '..', 'updates') }); return androidUpdater; }
  return realLoad.call(this, request, parent, isMain);
};
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) { if (request === 'onnxruntime-node' || request === 'node-llama-cpp') throw absent(request); return realResolve.call(this, request, ...rest); };

process.on('uncaughtException', error => { console.error('[leaf-android] uncaught:', error && error.stack || error); });
process.on('unhandledRejection', error => { console.error('[leaf-android] unhandled:', error && error.stack || error); });

require(path.join(__dirname, '..', '..', 'src', 'main', 'main.cjs'));
