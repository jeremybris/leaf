'use strict';
// Whether this computer has a graphics card the heavy work can use (1.8.86): the colouring model runs on it through DirectML (Windows), and the
// pages are decoded, scaled and rasterized on it for the panel finder and the text recognizer. Decided from what Chromium knows of the graphics
// adapters (app.getGPUInfo): a hardware adapter, not Windows' software renderer (the Microsoft Basic Render Driver, vendor 0x1414) nor Chromium's
// own (SwiftShader) or Mesa's (llvmpipe) — and Windows, because DirectML is part of Windows. Settings > Application shows the verdict and the name.
const VENDORS = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x1022: 'AMD', 0x8086: 'Intel', 0x8087: 'Intel', 0x1414: 'Microsoft', 0x5143: 'Qualcomm', 0x13b5: 'ARM', 0x106b: 'Apple' };
const SOFTWARE = /basic render|swiftshader|llvmpipe|softpipe|software|warp\b|microsoft basic/i;

// The name of the adapter as a person knows it, from Chromium's renderer string ("ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 Direct3D11 vs_5_0 ps_5_0, D3D11-31.0.15.3623)") or the vendor.
function adapterName(renderer, device) {
  const text = String(renderer || '');
  const angle = /^ANGLE \(([^,]*),\s*([^,]*?)(?:\s+Direct3D\d+|\s+OpenGL|\s+Vulkan|,)/i.exec(text); if (angle) return angle[2].trim() || angle[1].trim();
  if (text && !/^ANGLE/i.test(text)) return text.replace(/\s*\(.*$/, '').trim().slice(0, 80);
  if (device) { const vendor = VENDORS[Number(device.vendorId)] || ''; const id = Number(device.deviceId) ? ' (' + Number(device.vendorId).toString(16) + ':' + Number(device.deviceId).toString(16) + ')' : ''; return (vendor || 'Graphics adapter') + id; }
  return '';
}
// The verdict: {available, name, reason, hardware, platform}. `info` is app.getGPUInfo('complete') (or 'basic'), `features` app.getGPUFeatureStatus().
function describeGpu(info, features = {}, platform = process.platform) {
  const devices = Array.isArray(info?.gpuDevice) ? info.gpuDevice : [], renderer = String(info?.auxAttributes?.glRenderer || '');
  const hardware = devices.filter(device => device && Number(device.vendorId) > 0 && Number(device.vendorId) !== 0x1414 && !SOFTWARE.test(String(device.deviceString || '')));
  const softwareRenderer = SOFTWARE.test(renderer), active = hardware.find(device => device.active) || hardware[0] || null;
  const name = adapterName(softwareRenderer ? '' : renderer, active);
  if (platform !== 'win32') return { available: false, name, hardware: hardware.length > 0, platform, reason: hardware.length ? 'The colouring model runs on a graphics card through DirectML, which is part of Windows; on this system the processor does the work.' : 'No graphics card was found on this computer, so the processor does the work.' };
  if (!hardware.length) return { available: false, name: '', hardware: false, platform, reason: 'No graphics card was found on this computer (only Windows\' software renderer), so the processor does the work.' };
  return { available: true, name, hardware: true, platform, reason: '', compositing: features?.gpu_compositing || '' };
}

module.exports = { describeGpu, adapterName, VENDORS };
