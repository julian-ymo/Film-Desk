# Build step (GitHub Actions, Linux): makes the "Best" AI Denoise model, NAFNet SIDD width64 (MIT, megvii-research),
# as ONNX. No public ONNX of width64 exists, so:
#   1. download the official NAFNet-SIDD-width64.pth (Google Drive link from the official README, via gdown;
#      fallback: a Hugging Face mirror of the same file), check its SHA-256 when it is pinned,
#   2. rebuild the network from the official repo code (basicsr/models/archs/NAFNet_arch.py),
#   3. export to ONNX (opset 17, dynamic height / width; height and width must be multiples of 16 — the app pads),
#   4. store the weights as float16 with a Cast to float32 in front (half the size, float32 maths, runs on every
#      onnxruntime provider) when that stays > 45 dB PSNR from PyTorch on a test tile; otherwise plain float32,
#   5. write nafnet64.json with the checks.
# Usage: python convert.py <NAFNet repo checkout> <output folder>
import hashlib, json, logging, os, re, sys, time, types, urllib.request

import numpy as np
import torch
import torch.nn as nn

REPO, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
ONNX_FILE = os.path.join(OUT, 'nafnet-sidd-width64.onnx')
# SHA-256 of the official weights file (pinned from the first build that downloaded it; '' = not yet known).
PTH_SHA256 = 'cd685efaae01f7c4e9951f2deab05780079c8eb1e49ed664b72f6db04dabb445'
report = {'model': 'NAFNet SIDD width64', 'licence': 'MIT', 'source': 'github.com/megvii-research/NAFNet'}


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


# ---------------------------------------------------------------- 1. the official weights
def drive_ids():
    """Google Drive ids on the README lines that mention SIDD and width64."""
    ids = []
    for name in ('README.md', os.path.join('docs', 'SIDD.md')):
        p = os.path.join(REPO, name)
        if not os.path.exists(p):
            continue
        for line in open(p, encoding='utf8', errors='replace'):
            if 'SIDD' in line and re.search(r'width\s*-?64', line, re.I):
                ids += re.findall(r'drive\.google\.com/(?:file/d/|open\?id=|uc\?id=)([\w-]{20,})', line)
    return list(dict.fromkeys(ids))


def hf_candidates():
    """Hugging Face mirrors that hold a SIDD width64 .pth (searched, so a renamed mirror is still found)."""
    urls = []
    for term in ('NAFNet', 'nafnet-sidd', 'NAFNet-SIDD-width64'):
        try:
            with urllib.request.urlopen('https://huggingface.co/api/models?search=' + term + '&limit=50&full=true', timeout=60) as r:
                for m in json.load(r):
                    for s in m.get('siblings') or []:
                        f = s.get('rfilename', '')
                        if re.search(r'sidd', f, re.I) and re.search(r'width\s*-?_?64', f, re.I) and f.endswith('.pth'):
                            urls.append('https://huggingface.co/' + m['id'] + '/resolve/main/' + f)
        except Exception as e:  # noqa: BLE001
            print('  hf search', term, 'failed:', e)
    return list(dict.fromkeys(urls))


def good_pth(path):
    if not os.path.exists(path) or os.path.getsize(path) < 1e8:
        return False
    h = sha256(path)
    if PTH_SHA256 and h != PTH_SHA256:
        print('  SHA-256 mismatch', h, '(expected', PTH_SHA256 + ') — not used')
        return False
    return True


def fetch_weights():
    dest = os.path.join(OUT, 'NAFNet-SIDD-width64.pth')
    if good_pth(dest):
        return dest, 'cache'
    import gdown
    ids = drive_ids()
    print('Google Drive ids for SIDD width64 in the README:', ids)
    for i in ids:
        for attempt in range(2):
            try:
                gdown.download(id=i, output=dest, quiet=False)
                if good_pth(dest):
                    return dest, 'https://drive.google.com/file/d/' + i
            except Exception as e:  # noqa: BLE001
                print('  gdown', i, 'try', attempt + 1, 'failed:', e)
            time.sleep(5)
    for u in hf_candidates():
        print('  trying mirror', u)
        try:
            urllib.request.urlretrieve(u, dest)
            if good_pth(dest):
                return dest, u
        except Exception as e:  # noqa: BLE001
            print('  ', e)
    raise SystemExit('NAFNet SIDD width64 weights could not be downloaded')


# ---------------------------------------------------------------- 2. the network from the official code
def load_official_arch():
    """Imports basicsr/models/archs/NAFNet_arch.py without basicsr's package __init__ (which needs OpenCV, lmdb…)."""
    base = os.path.join(REPO, 'basicsr')
    for name, sub in (('basicsr', ''), ('basicsr.models', 'models'), ('basicsr.models.archs', os.path.join('models', 'archs'))):
        m = types.ModuleType(name)
        m.__path__ = [os.path.join(base, sub)]
        sys.modules[name] = m
    utils = types.ModuleType('basicsr.utils')
    utils.get_root_logger = lambda *a, **k: logging.getLogger('basicsr')
    sys.modules['basicsr.utils'] = utils
    # Deformable-conv ops (not used by NAFNet) in case arch_util imports them.
    for name in ('basicsr.models.ops', 'basicsr.models.ops.dcn'):
        m = types.ModuleType(name)
        m.__path__ = []
        m.__getattr__ = lambda attr: type(attr, (nn.Module,), {})
        sys.modules[name] = m
    from basicsr.models.archs import NAFNet_arch, arch_util  # noqa: E402
    return NAFNet_arch, arch_util


NAFNet_arch, arch_util = load_official_arch()


# The official LayerNorm2d uses a custom autograd function; for export the same maths is written with plain ops.
def _ln_forward(self, x):
    mu = x.mean(1, keepdim=True)
    var = (x - mu).pow(2).mean(1, keepdim=True)
    y = (x - mu) / (var + self.eps).sqrt()
    return self.weight.view(1, -1, 1, 1) * y + self.bias.view(1, -1, 1, 1)


class Exportable(nn.Module):
    """The official NAFNet forward without the internal padding (the app pads tiles to multiples of 16)."""

    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, inp):
        n = self.net
        x = n.intro(inp)
        encs = []
        for encoder, down in zip(n.encoders, n.downs):
            x = encoder(x)
            encs.append(x)
            x = down(x)
        x = n.middle_blks(x)
        for decoder, up, enc_skip in zip(n.decoders, n.ups, encs[::-1]):
            x = up(x)
            x = x + enc_skip
            x = decoder(x)
        x = n.ending(x)
        return x + inp


def build(pth):
    # Official SIDD width64 config (options/test/SIDD/NAFNet-width64.yml).
    net = NAFNet_arch.NAFNet(img_channel=3, width=64, middle_blk_num=12, enc_blk_nums=[2, 2, 4, 8], dec_blk_nums=[2, 2, 2, 2])
    ck = torch.load(pth, map_location='cpu', weights_only=False)
    sd = ck.get('params', ck.get('params_ema', ck)) if isinstance(ck, dict) else ck
    net.load_state_dict(sd, strict=True)
    net.eval()
    return net


def psnr(a, b):
    mse = float(np.mean((np.asarray(a, np.float64) - np.asarray(b, np.float64)) ** 2))
    return 99.0 if mse == 0 else 10 * np.log10(1.0 / mse)


def test_tile():
    """A synthetic photo-like 256×256 tile (gradients, edges, texture) with camera-like noise, and its clean version."""
    rng = np.random.default_rng(7)
    yy, xx = np.mgrid[0:256, 0:256] / 255.0
    clean = np.stack([0.25 + 0.5 * xx, 0.3 + 0.4 * yy, 0.6 - 0.3 * xx * yy], 0)
    clean[:, 80:170, 60:200] = np.array([0.8, 0.35, 0.2])[:, None, None]
    clean[:, 100:150, 100:120] = 0.1
    clean += 0.04 * np.sin(xx * 40)[None] * np.cos(yy * 25)[None]
    clean = np.clip(clean, 0, 1).astype(np.float32)
    noisy = np.clip(clean + rng.normal(0, 0.06, clean.shape) * np.sqrt(clean + 0.05), 0, 1).astype(np.float32)
    return clean[None], noisy[None]


def half_weights(src, dst):
    """Float32 weights → float16 initializers + Cast to float32 (maths and inputs / outputs stay float32)."""
    import onnx
    from onnx import helper, numpy_helper, TensorProto
    m = onnx.load(src)
    g = m.graph
    casts, keep = [], []
    for init in g.initializer:
        if init.data_type == TensorProto.FLOAT and np.prod(init.dims) >= 16:
            arr = numpy_helper.to_array(init).astype(np.float16)
            name = init.name
            h16 = numpy_helper.from_array(arr, name + '__f16')
            keep.append(h16)
            casts.append(helper.make_node('Cast', [name + '__f16'], [name], to=TensorProto.FLOAT, name=name + '__cast'))
        else:
            keep.append(init)
    del g.initializer[:]
    g.initializer.extend(keep)
    nodes = list(g.node)
    del g.node[:]
    g.node.extend(casts + nodes)
    onnx.checker.check_model(m)
    onnx.save(m, dst)


def main():
    import onnxruntime as ort
    pth, src = fetch_weights()
    report['weights'] = {'file': os.path.basename(pth), 'from': src, 'sha256': sha256(pth), 'size': os.path.getsize(pth)}
    print('weights:', report['weights'])
    for cls in (arch_util.LayerNorm2d, getattr(NAFNet_arch, 'LayerNorm2d', arch_util.LayerNorm2d)):
        cls.forward = _ln_forward
    net = build(pth)
    model = Exportable(net).eval()
    report['params'] = int(sum(p.numel() for p in net.parameters()))
    clean, noisy = test_tile()
    with torch.no_grad():
        ref = model(torch.from_numpy(noisy)).numpy()
        ref_official = net(torch.from_numpy(noisy)).numpy()  # the untouched official forward (with its padding)
    report['pytorch'] = {'noisy_psnr': round(psnr(noisy, clean), 2), 'denoised_psnr': round(psnr(np.clip(ref, 0, 1), clean), 2),
                         'same_as_official_forward_psnr': round(psnr(ref, ref_official), 2)}
    print('pytorch:', report['pytorch'])
    f32 = os.path.join(OUT, 'nafnet-sidd-width64-fp32.onnx')
    t0 = time.time()
    torch.onnx.export(model, torch.from_numpy(noisy), f32, opset_version=17, input_names=['input'], output_names=['output'],
                      dynamic_axes={'input': {2: 'height', 3: 'width'}, 'output': {2: 'height', 3: 'width'}}, do_constant_folding=True,
                      dynamo=False)
    print('exported in', round(time.time() - t0, 1), 's,', os.path.getsize(f32) // 1000000, 'MB')

    def check(path):
        s = ort.InferenceSession(path, providers=['CPUExecutionProvider'])
        t = time.time()
        out = s.run(None, {'input': noisy})[0]
        ms = int((time.time() - t) * 1000)
        # Another size too (dynamic height / width): 128×192 crop.
        out2 = s.run(None, {'input': np.ascontiguousarray(noisy[:, :, :128, :192])})[0]
        with torch.no_grad():
            ref2 = model(torch.from_numpy(np.ascontiguousarray(noisy[:, :, :128, :192]))).numpy()
        return {'psnr_vs_pytorch': round(psnr(out, ref), 2), 'psnr_vs_pytorch_128x192': round(psnr(out2, ref2), 2),
                'ms_256': ms, 'size': os.path.getsize(path)}

    c32 = check(f32)
    print('onnx fp32:', c32)
    f16 = os.path.join(OUT, 'nafnet-sidd-width64-f16w.onnx')
    half_weights(f32, f16)
    c16 = check(f16)
    print('onnx fp16 weights:', c16)
    use16 = min(c16['psnr_vs_pytorch'], c16['psnr_vs_pytorch_128x192']) > 45
    if min(c32['psnr_vs_pytorch'], c32['psnr_vs_pytorch_128x192']) <= 45 and not use16:
        raise SystemExit('ONNX export does not match PyTorch')
    os.replace(f16 if use16 else f32, ONNX_FILE)
    for f in (f16, f32):
        if os.path.exists(f):
            os.remove(f)
    report['onnx'] = {'file': os.path.basename(ONNX_FILE), 'weights': 'float16 (Cast to float32)' if use16 else 'float32',
                      'opset': 17, 'input': 'input [1,3,H,W] float32 0–1, H and W multiples of 16', 'output': 'output [1,3,H,W]',
                      'sha256': sha256(ONNX_FILE), 'checks': {'fp32': c32, 'fp16_weights': c16}}
    print('RESULT', json.dumps(report, indent=1))
    json.dump(report, open(os.path.join(OUT, 'nafnet64.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()
