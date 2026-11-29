// Leaf on Android (2.0.5): summaries by the local language model, run by the phone; and the app's files, unpacked again whenever the app changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('summaries on Android: the phone runs the language model (llama.cpp in the app); Leaf’s own summary code asks for node-llama-cpp and gets the part of it that it uses', async () => {
  const http = require('node:http'), llama = require('../android/node/llama-service.cjs'), before = process.env.LEAF_ANDROID_NATIVE, seen = [];
  const frame = (kind, bytes = Buffer.alloc(0)) => { const head = Buffer.alloc(5); head[0] = kind; head.writeInt32LE(bytes.length, 1); return Buffer.concat([head, Buffer.from(bytes)]); };
  let build = 'yes', hang = null;
  const server = http.createServer((req, res) => { const chunks = []; req.on('data', chunk => chunks.push(chunk)); req.on('end', () => {
    const body = Buffer.concat(chunks), url = new URL(req.url, 'http://x'); seen.push([url.pathname, req.headers['x-leaf-token']]);
    if (url.pathname === '/llm/available') return res.end(build);
    if (url.pathname === '/llm/load') return res.end('77');
    if (url.pathname === '/llm/generate') {
      const n = body.readInt32LE(0), system = body.toString('utf8', 4, 4 + n), user = body.toString('utf8', 4 + n);
      seen.push(['asked', url.searchParams.get('id'), url.searchParams.get('ctx'), url.searchParams.get('max'), url.searchParams.get('temp'), system, user]);
      res.writeHead(200, { Connection: 'close' });
      if (user === 'never') { res.write(frame(0)); res.write(frame(1, 'so far')); hang = res; req.socket.on('close', () => seen.push(['closed'])); return; }
      if (user === 'fail') return res.end(frame(3, 'There is not enough memory for the language model.'));
      if (user === 'cut') return res.end(frame(1, 'half'));
      const euro = Buffer.from('€'), all = Buffer.concat([frame(0), frame(1, 'A summ'), frame(1, Buffer.concat([Buffer.from('ary '), euro.subarray(0, 1)])), frame(1, euro.subarray(1)), frame(2)]);
      res.write(all.subarray(0, 12)); setTimeout(() => res.end(all.subarray(12)), 20); return;
    }
    res.end('ok');
  }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    process.env.LEAF_ANDROID_NATIVE = server.address().port + ':word';
    const runtime = await llama.getLlama({ build: 'never', gpu: 'auto' }); assert.equal(runtime.gpu, false, 'the processor');
    const model = await runtime.loadModel({ modelPath: '/data/models/qwen.gguf' });
    assert.equal(model.tokenize('abcdefgh').length, 3); assert.ok(model.tokenize('日本語の本').length >= 5, 'counted on the high side');
    const context = await model.createContext({ contextSize: 4096 }), session = new llama.LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: 'You are a careful reader.' }), pieces = [];
    assert.equal(await session.prompt('Summarize this.', { maxTokens: 450, temperature: 0.2, onTextChunk: piece => pieces.push(piece) }), 'A summary €', 'frames cut anywhere, and a letter cut in two, come out whole');
    assert.equal(pieces.join(''), 'A summary €');
    assert.deepEqual(seen.find(item => item[0] === 'asked'), ['asked', '77', '4096', '450', '0.2', 'You are a careful reader.', 'Summarize this.']);
    await assert.rejects(session.prompt('fail', {}), /not enough memory/);
    await assert.rejects(session.prompt('cut', {}), /stopped before it was done/, 'the app was ended while writing: said, not taken for a whole summary');
    const stop = new AbortController(), partial = session.prompt('never', { signal: stop.signal, stopOnAbortSignal: true });
    await new Promise(resolve => { const wait = () => (hang ? resolve() : setTimeout(wait, 5)); wait(); }); await new Promise(resolve => setTimeout(resolve, 40)); stop.abort();
    assert.equal(await partial, 'so far', 'stopped: what was written so far');
    await new Promise(resolve => setTimeout(resolve, 60)); assert.ok(seen.some(item => item[0] === 'closed'), 'and the connection is closed, which stops the phone');
    await session.dispose({ disposeSequence: true }); await context.dispose(); await model.dispose(); await runtime.dispose();
    assert.ok(seen.some(item => item[0] === '/llm/release')); assert.ok(seen.filter(item => String(item[0]).startsWith('/llm')).every(item => item[1] === 'word'), 'every question carries the word only the app and Node know');
    build = 'no'; await assert.rejects(llama.getLlama(), /not in this build/);
  } finally { server.close(); if (hang) hang.destroy(); if (before === undefined) delete process.env.LEAF_ANDROID_NATIVE; else process.env.LEAF_ANDROID_NATIVE = before; }
});

test('import(\'node-llama-cpp\') on Android finds the package android/prepare.cjs makes, with the names Leaf uses', async () => {
  const prepare = read('../android/prepare.cjs');
  assert.ok(prepare.includes("zip.addFile('node_modules/node-llama-cpp/package.json'") && prepare.includes("module.exports = require('../../android/node/llama-service.cjs');"));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-android-llm-'));
  try {
    for (const dir of [['android', 'node'], ['node_modules', 'node-llama-cpp'], ['src']]) fs.mkdirSync(path.join(home, ...dir), { recursive: true });
    for (const name of ['llama-service.cjs', 'native-service.cjs']) fs.copyFileSync(new URL('../android/node/' + name, import.meta.url), path.join(home, 'android', 'node', name));
    fs.writeFileSync(path.join(home, 'node_modules', 'node-llama-cpp', 'package.json'), JSON.stringify({ name: 'node-llama-cpp', version: '0.0.0-leaf-android', main: 'index.cjs' }));
    fs.writeFileSync(path.join(home, 'node_modules', 'node-llama-cpp', 'index.cjs'), "'use strict';\nmodule.exports = require('../../android/node/llama-service.cjs');\n");
    fs.writeFileSync(path.join(home, 'src', 'ask.cjs'), "module.exports = () => import('node-llama-cpp');\n");
    const lib = await require(path.join(home, 'src', 'ask.cjs'))();
    assert.equal(typeof lib.getLlama, 'function'); assert.equal(typeof lib.LlamaChatSession, 'function');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
  assert.ok(!read('../android/node/main-android.cjs').includes("request === 'node-llama-cpp'"), 'node-llama-cpp is no longer turned away');
});

test('wired: llama.cpp is built into the app on the processor, a closed connection stops the writing, and the app unpacks its files again whenever the app itself changed', () => {
  const bridge = read('../android/app/src/main/cpp/llm-bridge.cpp'), cmake = read('../android/app/src/main/cpp/CMakeLists.txt'), service = read('../android/app/src/main/java/io/github/jeremybris/leaf/NativeService.java'), activity = read('../android/app/src/main/java/io/github/jeremybris/leaf/MainActivity.java');
  assert.ok(bridge.includes('params.n_gpu_layers = 0;') && bridge.includes('std::max<int32_t>(contextSize, count + limit + 16)'), 'with room made for a text that was counted short');
  assert.ok(cmake.includes('if(LEAF_LLAMA_DIR AND EXISTS "${LEAF_LLAMA_DIR}/CMakeLists.txt")') && cmake.includes('add_compile_options(-O3 -DNDEBUG)'));
  assert.ok(read('../android/app/build.gradle').includes("'-DLEAF_LLAMA_DIR=' + (System.getenv('LEAF_LLAMA_CPP') ?: '').replace('\\\\', '/')"));
  assert.ok(service.includes('if (path.equals("/llm/generate")) { generate(out, query, body); return; }') && service.includes('catch (Exception gone) { return false; }'));
  assert.ok(activity.includes('String stamp = installed.lastUpdateTime + ":" + installed.versionName + ":" + apk.length() + ":" + apk.lastModified();'), 'an update never runs the files of the build before it');
  assert.ok(activity.includes('!stamp.equals(prefs.getString("unpackedFrom", ""))') && activity.includes('prefs.edit().remove("unpackedFrom").apply();   // (cut short, it is done again)'));
});
