// The graphics card for the heavy work (1.8.86): gpu.cjs decides from Chromium's view of the adapters; Settings > Application's first box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { describeGpu, adapterName } = require('../src/main/gpu.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('a hardware adapter on Windows is a graphics card the work can use, named as a person knows it; the software renderers are not', () => {
  const nvidia = describeGpu({ gpuDevice: [{ vendorId: 0x10de, deviceId: 0x2484, active: true }], auxAttributes: { glRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11-31.0.15.3623)' } }, { gpu_compositing: 'enabled' }, 'win32');
  assert.equal(nvidia.available, true); assert.equal(nvidia.name, 'NVIDIA GeForce RTX 3070'); assert.equal(nvidia.reason, '');
  const basic = describeGpu({ gpuDevice: [{ vendorId: 0x1414, deviceId: 0x8c, active: true }], auxAttributes: { glRenderer: 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)' } }, {}, 'win32');
  assert.equal(basic.available, false); assert.match(basic.reason, /No graphics card was found/);
  const integrated = describeGpu({ gpuDevice: [{ vendorId: 0x8086, deviceId: 0x9a49, active: true }, { vendorId: 0x1414, deviceId: 0x8c, active: false }], auxAttributes: {} }, {}, 'win32');
  assert.equal(integrated.available, true); assert.equal(integrated.name, 'Intel (8086:9a49)', 'no renderer string: the vendor and the ids');
  const linux = describeGpu({ gpuDevice: [{ vendorId: 0x10de, deviceId: 1 }], auxAttributes: { glRenderer: 'NVIDIA GeForce GTX 1060/PCIe/SSE2' } }, {}, 'linux');
  assert.equal(linux.available, false); assert.match(linux.reason, /DirectML/); assert.equal(linux.name, 'NVIDIA GeForce GTX 1060/PCIe/SSE2'.replace(/\s*\(.*$/, ''));
  const swiftshader = describeGpu({ gpuDevice: [{ vendorId: 0x1ae0, deviceId: 0xc0de, active: true }], auxAttributes: { glRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)' } }, {}, 'win32');
  assert.equal(swiftshader.available, true, 'the adapter list says hardware (Chromium may draw with SwiftShader all the same); the name is not taken from the software renderer'); assert.ok(!/SwiftShader/.test(swiftshader.name));
  assert.equal(describeGpu(null, null, 'win32').available, false); assert.equal(describeGpu({ gpuDevice: [] }, {}, 'win32').available, false);
  assert.equal(adapterName('ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11-31.0.12029.10015)'), 'AMD Radeon RX 6700 XT'); assert.equal(adapterName('', null), '');
});

test('wired: the box at the top of Settings > Application, greyed out with the reason when there is no card; the choice kept by the program; the painter and the canvases follow it', () => {
  const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), colorizer = read('../src/main/colorizer.cjs'), worker = read('../src/renderer/colorize-worker.js');
  assert.ok(/id="settings-panel-application"[^>]*hidden><div class="settings-row settings-tray-toggle settings-gpu-toggle" id="settings-gpu" hidden><label class="share-toggle"><input type="checkbox" id="use-gpu">/.test(html) && html.includes('data-help="help-use-gpu"') && html.includes('id="gpu-status"'), 'the first thing on the Application tab');
  assert.ok(src.includes("export const gpuPreferred=()=>state.useGpu!==false&&state.gpuAvailable!==false;") && src.includes("box.checked=gpu.available&&gpu.useGpu!==false;box.disabled=!gpu.available;") && src.includes("('The graphics card is not available for this computer. '+(gpu.reason||''))") && src.includes("$('use-gpu').onchange=event=>setUseGpu(event.target.checked);") && src.includes("await request('/api/settings/gpu',{method:'PUT',body:JSON.stringify({enabled:on})})"), 'greyed out with the reason; the choice sent');
  assert.ok(main.includes("web.get('/api/gpu', (req, res) => {") && main.includes("web.put('/api/settings/gpu', (req, res) => {") && main.includes("useGpu = true;") && main.includes("lastReading, minimizeToTray, useGpu") && main.includes("gpuInfo = describeGpu(info, features);") && main.includes("useGpu: () => useGpu && (!gpuInfo || gpuInfo.available),") && main.includes("if (was !== useGpu) { try { colorizer.unload(); } catch {} summaryService.gpuChanged().catch(() => {}); }"), 'kept, looked for at start, the painter and the language model told');
  assert.ok(colorizer.includes("const providers = platform === 'win32' && wantGpu() ? [['dml'], ['cpu']] : [['cpu']];") && colorizer.includes("gpuWanted: wantGpu() && platform === 'win32',"), 'DirectML only when wanted');
  assert.ok(reader.includes("import { toast, nextBookToRead, gpuPreferred, autoColorizePreferred } from './src.js';") && reader.includes("const context=canvas.getContext('2d',{willReadFrequently:!gpuPreferred()});context.fillStyle='#fff';") && reader.includes("const cropContext=crop.getContext('2d',{willReadFrequently:!gpuPreferred()});") && reader.includes("colorWorker.postMessage({id,gpu:gpuPreferred(),...message},transfer);"), 'the pages rasterized and decoded on the card for the finders and the colouring');
  assert.ok(worker.includes("ctx = canvas.getContext('2d', { willReadFrequently: !gpu });") && worker.includes("const { id, kind, gpu = false } = event.data || {};"), 'the colouring worker follows');
});
