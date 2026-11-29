// Leaf on Android: the stand-in for Electron, the bridge between page and program, what the embedded Node lacks, and the update of an .apk.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-android-test-'));
process.env.LEAF_ANDROID_DATA = data; process.env.LEAF_ANDROID_SHARED = data; process.env.LEAF_ANDROID_CACHE = path.join(data, 'cache');
const shim = require('../android/node/electron-shim.cjs'), { electron } = shim;
test.after(() => fs.rmSync(data, { recursive: true, force: true }));

test('the stand-in for Electron: the app\'s places, a window that is the web view, and quiet answers for what a phone does not have', async () => {
  assert.equal(electron.app.getPath('userData'), data); assert.equal(electron.app.getPath('temp'), path.join(data, 'cache')); assert.equal(electron.app.getPath('downloads'), path.join(data, 'Download'));
  assert.equal(electron.app.getVersion(), JSON.parse(read('../package.json')).version); assert.equal(electron.app.requestSingleInstanceLock(), true); await electron.app.whenReady();
  assert.equal(electron.app.somethingWindowsOnly(), undefined, 'anything not written out does nothing');
  const win = new electron.BrowserWindow({});
  await win.loadURL('http://127.0.0.1:47281');
  assert.equal(fs.readFileSync(path.join(data, 'leaf-url.txt'), 'utf8'), 'http://127.0.0.1:47281', 'the app reads the address of the page from here');
  assert.equal(win.webContents.getURL(), 'http://127.0.0.1:47281'); assert.equal(win.webContents.isLoadingMainFrame(), true, 'until the page says it has loaded');
  assert.equal(win.isFullScreen(), false); assert.equal(win.isDestroyed(), false); win.setTitleBarOverlay({}); win.setAccentColor('#000000');
  assert.equal(electron.BrowserWindow.getFocusedWindow(), win); assert.equal(electron.BrowserWindow.fromWebContents(win.webContents), win);
  const worker = new electron.BrowserWindow({ show: false }); await worker.loadURL('http://127.0.0.1:47281/?worker=1'); assert.equal(electron.BrowserWindow.getFocusedWindow(), win, 'the hidden worker window is not the page');
  assert.throws(() => new electron.Tray(), /no tray/); assert.equal(electron.safeStorage.isEncryptionAvailable(), false);
  const menu = electron.Menu.buildFromTemplate([{ label: 'File', submenu: [] }]); menu.append({}); menu.getMenuItemById('x').enabled = false; assert.deepEqual(menu.items, []);
  assert.deepEqual(electron.screen.getAllDisplays(), []);
});

test('Remove moves a file into Leaf\'s own Trash folder: Android has no Recycle Bin, and nothing is deleted outright', async () => {
  const file = path.join(data, 'Gone.pdf'); fs.writeFileSync(file, 'book');
  await electron.shell.trashItem(file);
  assert.equal(fs.existsSync(file), false); const kept = fs.readdirSync(path.join(data, 'Trash')); assert.equal(kept.length, 1); assert.match(kept[0], /-Gone\.pdf$/); assert.equal(fs.readFileSync(path.join(data, 'Trash', kept[0]), 'utf8'), 'book');
});

test('bytes cross the bridge as bytes: a piece of a book\'s file, a picture', () => {
  const bytes = Buffer.from([0, 1, 2, 250, 255]), packed = shim.pack({ ok: true, chunk: bytes, list: [new Uint8Array([7, 8]), 'text'], whole: new Uint8Array([9, 9]).buffer, when: new Date(0), skip: () => 1, none: undefined });
  assert.deepEqual(packed, { ok: true, chunk: { __leafBytes: 'AAEC+v8=' }, list: [{ __leafBytes: 'Bwg=' }, 'text'], whole: { __leafBytes: 'CQk=', whole: true }, when: '1970-01-01T00:00:00.000Z' });
  const back = shim.unpack(JSON.parse(JSON.stringify(packed)));
  assert.ok(back.chunk instanceof Uint8Array && Buffer.from(back.chunk).equals(bytes)); assert.deepEqual([...back.list[0]], [7, 8]); assert.ok(back.whole instanceof ArrayBuffer && back.whole.byteLength === 2);
  assert.equal(shim.pack(undefined), null);
});

test('the embedded Node has no Unicode library: \\p{…} is written out as ranges, inside a class and outside one', () => {
  const source = read('../android/node/polyfills.cjs');
  const body = source.slice(source.indexOf('const LETTERS ='), source.indexOf('let unicodeProperties'));
  const withoutUnicodeProperties = new Function(body + '\nreturn withoutUnicodeProperties;')();
  const made = withoutUnicodeProperties(String.raw`const a = /^[\p{Lu}][\p{L}'.-]*$/u, b = /\p{L}{2}/u, c = /[^\p{L}\p{N}\s]+/gu, d = /^[$_\p{ID_Start}]$/u, e = /\p{Script=Greek}/u;`);
  assert.ok(!/\\p\{(L|Lu|N|ID_Start)\}/.test(made), 'none of the known ones is left'); assert.ok(made.includes(String.raw`\p{Script=Greek}`), 'one that is not known is left as it is');
  const { a, b, c, d } = new Function(made + '\nreturn { a, b, c, d };')();
  assert.ok(a.test('Ostrowe') && a.test('Émile') && !a.test('ostrowe')); assert.ok(b.test('ab') && b.test('日本') && !b.test('a1')); assert.equal('Dune: Part 2!'.replace(c, ''), 'Dune Part 2'); assert.ok(d.test('x') && d.test('$') && !d.test('1'));
  assert.equal(withoutUnicodeProperties('no escapes here'), 'no escapes here');
  assert.ok(source.includes("globalThis.Intl = {") && source.includes("globalThis.TextDecoder = class TextDecoder {"), 'Intl and a TextDecoder that knows "fatal" are stood in for when they are missing');
  assert.ok(read('../android/app/src/main/java/io/github/jeremybris/leaf/MainActivity.java').includes('"-r", new File(home, "android/node/polyfills.cjs").getAbsolutePath(), script'), 'loaded with -r, so that the worker threads have it too');
});

test('Search for an Update on Android: the .apk of the newest release, never the Windows installer', async () => {
  const real = require('../src/main/updater.cjs'), asked = [];
  const updater = require('../android/node/updater-android.cjs').forAndroid(real, { askPage: async (kind, detail) => { asked.push([kind, detail]); return true; }, updatesDir: path.join(data, 'updates') });
  const at = name => 'https://github.com/jeremybris/leaf/releases/download/v9.9.9/' + name;
  const release = { tag_name: 'v9.9.9', assets: [{ name: 'Leaf.Book.Library.Setup.9.9.9.exe', browser_download_url: at('Leaf.Book.Library.Setup.9.9.9.exe'), size: 10 }, { name: 'Leaf-Book-Library-9.9.9.apk', browser_download_url: at('Leaf-Book-Library-9.9.9.apk'), size: 4, digest: 'sha256:' + require('node:crypto').createHash('sha256').update('PK12').digest('hex') }] };
  assert.equal(updater.pickInstaller(release, 'jeremybris/leaf').name, 'Leaf-Book-Library-9.9.9.apk'); assert.equal(real.pickInstaller(release, 'jeremybris/leaf').name, 'Leaf.Book.Library.Setup.9.9.9.exe', 'Windows still takes the Setup');
  assert.equal(updater.pickInstaller({ assets: [release.assets[0]] }, 'jeremybris/leaf'), null);
  const answer = body => async () => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
  const found = await updater.checkLatest({ repository: 'jeremybris/leaf', current: '2.0.4', fetch: answer(release) }); assert.equal(found.status, 'newer'); assert.equal(found.installer.name, 'Leaf-Book-Library-9.9.9.apk');
  assert.equal((await updater.checkLatest({ repository: 'jeremybris/leaf', current: '9.9.9', fetch: answer(release) })).status, 'current');
  assert.match((await updater.checkLatest({ repository: 'jeremybris/leaf', current: '2.0.4', fetch: answer({ tag_name: 'v9.9.9', assets: [release.assets[0]] }) })).message, /no Android app/);
  const download = bytes => async () => ({ ok: true, status: 200, url: 'https://release-assets.githubusercontent.com/x', headers: { get: () => null }, body: (async function* () { yield Buffer.from(bytes); })() });
  const file = path.join(data, 'dl', 'update.exe'); const done = await updater.downloadInstaller({ installer: found.installer, repository: 'jeremybris/leaf', file, fetch: download('PK12') }); assert.equal(done.verified, true); assert.equal(fs.readFileSync(file, 'utf8'), 'PK12');
  await assert.rejects(updater.downloadInstaller({ installer: found.installer, repository: 'jeremybris/leaf', file, fetch: download('PK13') }), /does not match/); assert.equal(fs.existsSync(file + '.part'), false, 'nothing half is left');
  await assert.rejects(updater.downloadInstaller({ installer: { ...found.installer, url: 'https://example.com/a.apk' }, repository: 'jeremybris/leaf', file, fetch: download('PK12') }), /not at a release address/);
  await updater.launchInstaller({ installer: file, version: '9.9.9' }); assert.deepEqual(asked, [['install', path.join(data, 'updates', 'Leaf-Book-Library-9.9.9.apk')]], 'the app is asked to hand it to Android'); assert.equal(fs.existsSync(path.join(data, 'updates', 'Leaf-Book-Library-9.9.9.apk')), true);
});

test('wired: the app answers only this phone, signs with a key that is not in the repository, and the bundle leaves out what Android cannot run', () => {
  const activity = read('../android/app/src/main/java/io/github/jeremybris/leaf/MainActivity.java'), gradle = read('../android/app/build.gradle'), prepare = read('../android/prepare.cjs'), shimSource = read('../android/node/electron-shim.cjs'), start = read('../android/node/main-android.cjs');
  assert.ok(shimSource.includes("if (!local(req)) { res.statusCode = 404; return res.end(); }"), 'the bridge is for 127.0.0.1 only');
  assert.ok(activity.includes('if ("127.0.0.1".equals(uri.getHost())) return false;') && activity.includes('openOutside(uri.toString());'), 'any other address opens in the phone\'s browser, not in Leaf\'s window');
  assert.ok(activity.includes('!file.getPath().startsWith(updates.getPath() + File.separator) || !file.getName().endsWith(".apk")'), 'only an .apk in the app\'s own updates folder is handed to Android');
  assert.ok(gradle.includes("System.getenv('LEAF_ANDROID_KEY_PROPERTIES')") && !/storePassword\s+['"]/.test(gradle), 'no key and no password in the build file');
  assert.ok(prepare.includes("const NEEDED = ['express', 'adm-zip', '@cantoo/pdf-lib', 'music-metadata', 'node-unrar-js'];") && start.includes("if (request === 'node-llama-cpp' || request.startsWith('@node-llama-cpp/')) throw absent(request);") && start.includes("if (request === 'onnxruntime-node') { if (!native.available()) throw absent(request); return native; }"));
  const ignore = read('../.gitignore'); for (const line of ['/android/app/libnode/', '/android/app/src/main/assets/leaf.zip', '/android/app/build/', '/android/local.properties', '*.jks', 'key.properties']) assert.ok(ignore.split(/\r?\n/).includes(line), line + ' is not in the repository');
});

test('the app\'s own start-up script is never taken for a book to open: with it on the command line Leaf said "cannot read .cjs files" and did not reopen the book that was being read', () => {
  const openFiles = require('../src/main/open-files.cjs'), supported = new Set(['.pdf', '.epub', '.cbz']);
  const asStarted = ['node', '--max-old-space-size=1024', '-r', require.resolve('../android/node/polyfills.cjs'), require.resolve('../android/node/main-android.cjs')];   // (files that are there: a name that is not is not taken for a book)
  assert.match(openFiles.pickFile(asStarted, { defaultApp: undefined, cwd: '/', supported })?.error || '', /cannot read ".cjs" files/, 'what went wrong');
  const start = read('../android/node/main-android.cjs');
  assert.ok(start.includes('process.argv.splice(1);'), 'the arguments are taken away');
  assert.ok(start.indexOf('process.argv.splice(1);') < start.indexOf("require(path.join(__dirname, '..', '..', 'src', 'main', 'main.cjs'));"), 'before Leaf\'s program is loaded');
  assert.equal(openFiles.pickFile(asStarted.slice(0, 1), { defaultApp: undefined, cwd: '/', supported }), null, 'with them gone nothing is asked for, and the last book is reopened as usual');
});

test('colorization on Android: the phone runs the model and handles the pictures; Leaf’s own colorizer and its worker are used as they are', async () => {
  const native = require('../android/node/native-service.cjs');
  const before = process.env.LEAF_ANDROID_NATIVE; delete process.env.LEAF_ANDROID_NATIVE;
  assert.equal(native.available(), false, 'without the app around there is no such service'); await assert.rejects(native.call('/decode'), /not available/);
  // a stand-in for the app's service: the same little protocol
  const http = require('node:http'), seen = [];
  const server = http.createServer((req, res) => { const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => { const body = Buffer.concat(chunks); seen.push([req.url, req.headers['x-leaf-token'], body.length]);
    if (req.headers['x-leaf-token'] !== 'word') { res.statusCode = 403; return res.end('no'); }
    if (req.url === '/decode') { const out = Buffer.alloc(8 + 8); out.writeInt32LE(2, 0); out.writeInt32LE(1, 4); out.set([10, 20, 30, 255, 40, 50, 60, 255], 8); return res.end(out); }
    if (req.url.startsWith('/encode')) return res.end(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), body]));
    if (req.url.startsWith('/load')) return res.end('7');
    if (req.url.startsWith('/run')) { const n = body.readInt32LE(0), header = JSON.parse(body.toString('utf8', 4, 4 + n)), values = new Float32Array(body.buffer.slice(body.byteOffset + 4 + n, body.byteOffset + body.length)); const reply = Buffer.from(JSON.stringify({ outputs: [{ name: 'color', dims: header.inputs[0].dims }] })), len = Buffer.alloc(4); len.writeInt32LE(reply.length); const doubled = Float32Array.from(values, v => v * 2); return res.end(Buffer.concat([len, reply, Buffer.from(doubled.buffer)])); }
    res.end('ok'); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    process.env.LEAF_ANDROID_NATIVE = server.address().port + ':word'; assert.equal(native.available(), true);
    const image = await native.nativeImage.createFromBuffer(Buffer.from('a picture')); assert.equal(image.isEmpty(), false); assert.deepEqual(image.getSize(), { width: 2, height: 1 }); assert.deepEqual([...image.toBitmap()], [10, 20, 30, 255, 40, 50, 60, 255], 'B, G, R, A as Electron gives them');
    const png = await native.nativeImage.createFromBitmap(Buffer.from([1, 2, 3, 255]), { width: 1, height: 1 }).toPNG(); assert.deepEqual([...png], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 255]);
    const session = await native.InferenceSession.create('/models/manga-colorizer.onnx'), out = await session.run({ sketch: new native.Tensor('float32', new Float32Array([0.5, 1, 1.5, 2]), [1, 1, 2, 2]) });
    assert.deepEqual([...out.color.data], [1, 2, 3, 4]); assert.deepEqual(out.color.dims, [1, 1, 2, 2]); await session.release();
    assert.deepEqual(seen.map(item => item[0].split('?')[0]), ['/decode', '/encode', '/load', '/run', '/release']); assert.ok(seen.every(item => item[1] === 'word'), 'every question carries the word only the app and Node know');
  } finally { server.close(); if (before === undefined) delete process.env.LEAF_ANDROID_NATIVE; else process.env.LEAF_ANDROID_NATIVE = before; }
  const colorizer = read('../src/main/colorizer.cjs'), service = read('../android/app/src/main/java/io/github/jeremybris/leaf/NativeService.java');
  assert.ok(colorizer.includes('const image = await nativeImage.createFromBuffer(buffer);') && colorizer.includes('return await nativeImage.createFromBitmap(pixels, { width, height }).toPNG();'), 'the two picture steps may be promises');
  assert.ok(service.includes('InetAddress.getByName("127.0.0.1")') && service.includes('!token.equals(word)'), 'the service listens on this phone only and wants the word');
  assert.ok(read('../android/node/colorizer-thread.cjs').includes("require(workerData.leafColorizerScript);") && start().includes("fork: script => require('./colorizer-thread.cjs').forkInThread(script)"), 'Leaf’s own worker file runs in a thread');
  function start() { return read('../android/node/main-android.cjs'); }
});
