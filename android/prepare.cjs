'use strict';
// Gets the Android project ready to build:
//   1. app/libnode            the Node runtime of nodejs-mobile (bin/<abi>/libnode.so and include/node), copied from where it was unpacked;
//   2. app/src/main/assets/leaf.zip   Leaf's own files as the app unpacks them: package.json, src/main, src/preload, android/node, dist/renderer
//                             (run `npm run build` first), the packages the main program needs (and what they need), and the dictionary;
//   3. app/src/main/res/mipmap/ic_launcher.png   the icon.
// usage: node android/prepare.cjs --nodejs-mobile <folder of the unpacked nodejs-mobile android zip> --modules <a hoisted node_modules folder> [--dictionary <leaf-dictionary.dat>] [--models <folder with manga-colorizer.onnx>]
const fs = require('node:fs'), path = require('node:path');
const arg = name => { const at = process.argv.indexOf('--' + name); return at > 0 ? process.argv[at + 1] : ''; };
const root = path.join(__dirname, '..'), app = path.join(__dirname, 'app');
const nodeMobile = arg('nodejs-mobile'), modules = arg('modules') || path.join(root, 'node_modules'), dictionary = arg('dictionary');
if (!nodeMobile || !fs.existsSync(path.join(nodeMobile, 'include', 'node', 'node.h'))) { console.error('--nodejs-mobile <folder> is needed (the unpacked nodejs-mobile-v…-android.zip)'); process.exit(2); }
if (!fs.existsSync(path.join(root, 'dist', 'renderer', 'index.html'))) { console.error('dist/renderer is not there: run `npm run build` first'); process.exit(2); }

// 1. the runtime
const ABIS = ['arm64-v8a', 'x86_64'];
fs.rmSync(path.join(app, 'libnode'), { recursive: true, force: true });
for (const abi of ABIS) { fs.mkdirSync(path.join(app, 'libnode', 'bin', abi), { recursive: true }); fs.copyFileSync(path.join(nodeMobile, 'bin', abi, 'libnode.so'), path.join(app, 'libnode', 'bin', abi, 'libnode.so')); }
fs.cpSync(path.join(nodeMobile, 'include'), path.join(app, 'libnode', 'include'), { recursive: true });
console.log('runtime: ' + ABIS.join(', '));

// 2. the bundle
const NEEDED = ['express', 'adm-zip', '@cantoo/pdf-lib', 'music-metadata', 'node-unrar-js'];   // what src/main requires that Android can run (not onnxruntime-node and not node-llama-cpp: the phone does their work, see android/node)
const wanted = new Set();
(function take(name) {
  if (wanted.has(name)) return; const dir = path.join(modules, ...name.split('/')), manifest = path.join(dir, 'package.json');
  if (!fs.existsSync(manifest)) { console.warn('  (not found, left out: ' + name + ')'); return; }
  wanted.add(name); const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  for (const dep of Object.keys({ ...(pkg.dependencies || {}), ...(pkg.optionalDependencies || {}) })) take(dep);
})('__start__'), wanted.delete('__start__'); for (const name of NEEDED) (function take(name) { if (wanted.has(name)) return; const dir = path.join(modules, ...name.split('/')), manifest = path.join(dir, 'package.json'); if (!fs.existsSync(manifest)) { console.warn('  (not found, left out: ' + name + ')'); return; } wanted.add(name); const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8')); for (const dep of Object.keys({ ...(pkg.dependencies || {}), ...(pkg.optionalDependencies || {}) })) take(dep); })(name);

const AdmZip = require(path.join(modules, 'adm-zip'));
const zip = new AdmZip(); let files = 0, bytes = 0;
const SKIP = /(^|[\\/])(\.git|test|tests|__tests__|docs?|example|examples|\.github)([\\/]|$)|\.(md|markdown|map|ts|tsbuildinfo|orig)$|(^|[\\/])(LICENSE|CHANGELOG|README)[^\\/]*$/i;
function addDir(from, to, filter = () => true) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const full = path.join(from, entry.name), name = to + '/' + entry.name;
    if (entry.isDirectory()) { if (filter(full, true)) addDir(fs.realpathSync(full), name, filter); }
    else if (entry.isFile() && filter(full, false)) { const data = fs.readFileSync(full); zip.addFile(name, data); files++; bytes += data.length; }
  }
}
zip.addFile('package.json', fs.readFileSync(path.join(root, 'package.json')));
addDir(path.join(root, 'src', 'main'), 'src/main');
addDir(path.join(root, 'src', 'preload'), 'src/preload');
addDir(path.join(__dirname, 'node'), 'android/node');
addDir(path.join(root, 'dist', 'renderer'), 'dist/renderer');
for (const name of [...wanted].sort()) addDir(fs.realpathSync(path.join(modules, ...name.split('/'))), 'node_modules/' + name, (full, dir) => (dir ? !/[\\/](test|tests|__tests__|docs|example|examples|\.github)$/i.test(full) : !/\.(md|markdown|map|tsbuildinfo|orig)$/i.test(full) && !/\.d\.ts$/i.test(full)));
void SKIP;
// node-llama-cpp, as Leaf's summary code asks for it (import('node-llama-cpp')): on Android a package that is only android/node/llama-service.cjs (the phone runs the model).
zip.addFile('node_modules/node-llama-cpp/package.json', Buffer.from(JSON.stringify({ name: 'node-llama-cpp', version: '0.0.0-leaf-android', main: 'index.cjs' })));
zip.addFile('node_modules/node-llama-cpp/index.cjs', Buffer.from("'use strict';\nmodule.exports = require('../../android/node/llama-service.cjs');\n"));
const models = arg('models');   // the colorization model (manga-colorizer.onnx, and manga-denoiser.onnx when there is one): Leaf looks in <app>/models
if (models && fs.existsSync(path.join(models, 'manga-colorizer.onnx'))) { for (const name of ['manga-colorizer.onnx', 'manga-denoiser.onnx']) { const file = path.join(models, name); if (fs.existsSync(file)) { zip.addFile('models/' + name, fs.readFileSync(file)); files++; bytes += fs.statSync(file).size; } } console.log('models: included'); } else console.log('models: not given, colorization will ask for a model');
if (dictionary && fs.existsSync(dictionary)) { zip.addFile('dictionary/leaf-dictionary.dat', fs.readFileSync(dictionary)); console.log('dictionary: included'); } else console.log('dictionary: not given, word definitions will not be in the app');
const assets = path.join(app, 'src', 'main', 'assets'); fs.mkdirSync(assets, { recursive: true });
zip.writeZip(path.join(assets, 'leaf.zip'));
console.log('bundle: ' + files + ' files, ' + Math.round(bytes / 1048576) + ' MB, ' + wanted.size + ' packages -> ' + Math.round(fs.statSync(path.join(assets, 'leaf.zip')).size / 1048576) + ' MB zip');

// 3. the icon
const mipmap = path.join(app, 'src', 'main', 'res', 'mipmap'); fs.mkdirSync(mipmap, { recursive: true });
fs.copyFileSync(path.join(root, 'src', 'renderer', 'public', 'app-icon.png'), path.join(mipmap, 'ic_launcher.png'));
console.log('icon: copied');
