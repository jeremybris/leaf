// Copies the OCR engine (tesseract.js worker + WebAssembly core) and the English model into the renderer's
// public folder, so the reader can recognise text on image-only pages without any network access.
import { cpSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url), root = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(root, '..', 'src', 'renderer', 'public', 'tesseract');
mkdirSync(target, { recursive: true });
const workerDir = path.dirname(require.resolve('tesseract.js/dist/worker.min.js'));
const coreDir = path.dirname(require.resolve('tesseract.js-core/package.json', { paths: [path.dirname(require.resolve('tesseract.js/package.json'))] }));
const langDir = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
const files = [
  [path.join(workerDir, 'worker.min.js'), 'worker.min.js'],
  [path.join(coreDir, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [path.join(coreDir, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [path.join(langDir, 'eng.traineddata.gz'), 'eng.traineddata.gz'],
];
for (const [from, name] of files) {
  if (!existsSync(from)) throw new Error('OCR asset missing: ' + from);
  cpSync(from, path.join(target, name));
}
console.log('OCR assets copied to ' + path.relative(process.cwd(), target));
