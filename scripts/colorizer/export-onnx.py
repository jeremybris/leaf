#!/usr/bin/env python3
"""Converts the weights of manga-colorization-v2 (https://github.com/qweasdd/manga-colorization-v2) to the ONNX models Leaf's colorizer runs.

Usage:  python3 export-onnx.py --repo <path to a clone of manga-colorization-v2> --generator generator.zip [--denoiser net_rgb.pth] --out <folder>
Writes  <out>/manga-colorizer.onnx   (the generator: input "sketch" [1,5,H,W] — the grey page in 0..1, then four channels of colour hints
                                       (RGB in -1..1 times the hint mask, then the mask; zeros for none); output "color" [1,3,H,W] in -1..1;
                                       H and W multiples of 32)
        <out>/manga-denoiser.onnx    (FFDNet, optional: input "image" [1,3,H,W] in 0..1 with H and W even, and "sigma" [1] (25/255 for a scan);
                                       output "noise" [1,3,H,W], the noise to subtract)
Needs torch (CPU is fine) and onnx. The random-weights self-test (--selftest) checks the export without any weights.
"""
import argparse, os, sys, zipfile
import torch, torch.nn as nn, torch.nn.functional as F

def load_repo(repo):
    sys.path.insert(0, repo)
    from networks.models import Generator
    from denoising.models import FFDNet
    return Generator, FFDNet

class ExportableFFDNet(nn.Module):
    """FFDNet's forward with its custom autograd functions written as pixel (un)shuffles, which export to ONNX."""
    def __init__(self, ffdnet):
        super().__init__()
        self.dncnn = ffdnet.intermediate_dncnn
    def forward(self, image, sigma):
        n, c, h, w = image.shape
        down = F.pixel_unshuffle(image, 2)                                  # [n, 4c, h/2, w/2], channel c*4 + (dy*2+dx)
        noise_map = sigma.view(n, 1, 1, 1).expand(n, c, h // 2, w // 2)   # the noise level on every pixel
        return F.pixel_shuffle(self.dncnn(torch.cat((noise_map, down), 1)), 2)

def load_state(path):
    state = torch.load(path, map_location='cpu', weights_only=False)
    if isinstance(state, dict) and 'state_dict' in state: state = state['state_dict']
    return {k[7:] if k.startswith('module.') else k: v for k, v in state.items()}

def export_generator(Generator, weights, out, selftest):
    net = Generator()
    if not selftest: net.load_state_dict(load_state(weights))
    net.eval()
    sketch = torch.rand(1, 5, 288, 192); sketch[:, 1:] = 0   # (a small page for the tracing: the axes are dynamic)
    torch.onnx.export(net, sketch, out, input_names=['sketch'], output_names=['color', 'guide'], opset_version=17, dynamic_axes={'sketch': {2: 'height', 3: 'width'}, 'color': {2: 'height', 3: 'width'}, 'guide': {2: 'gh', 3: 'gw'}}, do_constant_folding=True, dynamo=False)
    return net

def export_denoiser(FFDNet, weights, out, selftest):
    net = FFDNet(num_input_channels=3)
    if not selftest: net.load_state_dict(load_state(weights))
    net.eval()
    wrapped = ExportableFFDNet(net).eval()
    image, sigma = torch.rand(1, 3, 320, 224), torch.tensor([25 / 255], dtype=torch.float32)
    with torch.no_grad():
        from denoising.functions import concatenate_input_noise_map, upsamplefeatures
        reference = upsamplefeatures(net.intermediate_dncnn(concatenate_input_noise_map(image, sigma)))
        ours = wrapped(image, sigma)
        assert torch.allclose(reference, ours, atol=1e-5), 'the exportable FFDNet differs from the original'
    torch.onnx.export(wrapped, (image, sigma), out, input_names=['image', 'sigma'], output_names=['noise'], opset_version=17, dynamic_axes={'image': {2: 'height', 3: 'width'}, 'noise': {2: 'height', 3: 'width'}}, do_constant_folding=True, dynamo=False)
    return wrapped

def check(path, feeds, reference):
    import onnx, onnxruntime as ort, numpy as np
    onnx.checker.check_model(path)
    session = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
    out = session.run(None, feeds)[0]
    diff = float(np.abs(out - reference).max())
    print(os.path.basename(path) + ': ' + ('%.1f' % (os.path.getsize(path) / 1e6)) + ' MB, output ' + str(out.shape) + ', max difference from torch %.5f' % diff)
    assert diff < 2e-3, 'the ONNX model differs from torch'

def main():
    p = argparse.ArgumentParser()
    p.add_argument('--repo', required=True); p.add_argument('--generator'); p.add_argument('--denoiser'); p.add_argument('--out', required=True); p.add_argument('--selftest', action='store_true')
    a = p.parse_args()
    Generator, FFDNet = load_repo(a.repo)
    os.makedirs(a.out, exist_ok=True)
    import numpy as np
    if a.generator or a.selftest:
        path = os.path.join(a.out, 'manga-colorizer.onnx')
        net = export_generator(Generator, a.generator, path, a.selftest and not a.generator)
        sketch = torch.rand(1, 5, 352, 256); sketch[:, 1:] = 0
        with torch.no_grad(): reference = net(sketch)[0].numpy()
        check(path, {'sketch': sketch.numpy()}, reference)
    if a.denoiser or a.selftest:
        path = os.path.join(a.out, 'manga-denoiser.onnx')
        net = export_denoiser(FFDNet, a.denoiser, path, a.selftest and not a.denoiser)
        image, sigma = torch.rand(1, 3, 400, 300), torch.tensor([25 / 255], dtype=torch.float32)
        with torch.no_grad(): reference = net(image, sigma).numpy()
        check(path, {'image': image.numpy(), 'sigma': sigma.numpy()}, reference)

if __name__ == '__main__': main()
