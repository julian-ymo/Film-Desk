# Build step (GitHub Actions, Linux): the "scene" AI model for Select Sky, Select Subject and Subject Perspective.
# UperNet + ConvNeXt-small trained on ADE20K (150 kinds of things: sky, person, animal, building, wall, …),
# openmmlab/upernet-convnext-small on Hugging Face, MIT licence. Exported to ONNX with only what the app needs:
#   input  pixel_values [1, 3, 768, 768]  (RGB 0..1, ImageNet mean/std; the photo fitted in, centred, the rest 0 —
#                                          the pyramid pooling of UperNet only exports at a fixed size)
#   output probs        [1, K, 768, 768]  (probability of each class in CLASSES)
# and checked: ONNX ≈ PyTorch, people found in a portrait, sky found (and NOT on a white rocket) in a sky photo.
# Usage: python convert.py <output folder> <fixtures folder>
import hashlib, json, os, sys, time

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from transformers import AutoImageProcessor, UperNetForSemanticSegmentation

OUT, FIX = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
NAME = 'openmmlab/upernet-convnext-small'
ONNX_FILE = os.path.join(OUT, 'scene-upernet-convnext-small.onnx')
CLASSES = ['sky', 'person', 'animal', 'building', 'wall', 'tree', 'car']
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]

model = UperNetForSemanticSegmentation.from_pretrained(NAME).eval()
proc = AutoImageProcessor.from_pretrained(NAME)
labels = {v.lower(): int(k) for k, v in model.config.id2label.items()}
print('classes in the model:', len(labels))
idx = []
for c in CLASSES:
    hits = [i for n, i in labels.items() if n == c or n.split(';')[0].strip() == c or c in [x.strip() for x in n.split(',')]]
    assert hits, 'class not in the model: ' + c
    idx.append(hits[0])
print('using', dict(zip(CLASSES, idx)))
pm, ps = [x / 255 if x > 1 else x for x in proc.image_mean], [x / 255 if x > 1 else x for x in proc.image_std]
assert np.allclose(pm, MEAN, atol=1e-3) and np.allclose(ps, STD, atol=1e-3), (pm, ps)


class Scene(torch.nn.Module):
    def __init__(self, m, idx):
        super().__init__()
        self.m = m
        self.register_buffer('idx', torch.tensor(idx, dtype=torch.long))

    def forward(self, x):
        feats = self.m.backbone(x).feature_maps
        logits = self.m.decode_head(feats)
        p = torch.softmax(logits, dim=1).index_select(1, self.idx)
        return F.interpolate(p, size=x.shape[2:], mode='bilinear', align_corners=False)


net = Scene(model, idx).eval()


S = 768


def tensor(path):
    """The photo fitted into S×S, centred (as the app does) → (tensor, (x0, y0, w, h))."""
    im = Image.open(path).convert('RGB')
    k = S / max(im.size)
    w, h = max(8, round(im.size[0] * k)), max(8, round(im.size[1] * k))
    x0, y0 = (S - w) // 2, (S - h) // 2
    a = np.zeros((S, S, 3), np.float32)
    a[y0:y0 + h, x0:x0 + w] = (np.asarray(im.resize((w, h), Image.BILINEAR), dtype=np.float32) / 255 - MEAN) / STD
    return torch.from_numpy(a.transpose(2, 0, 1)[None].copy()), (x0, y0, w, h)


x, box = tensor(os.path.join(FIX, 'sky-nasa.jpg'))
with torch.no_grad():
    ref = net(x).numpy()
torch.onnx.export(net, x, ONNX_FILE, opset_version=17, input_names=['pixel_values'], output_names=['probs'],
                  do_constant_folding=True)

import onnxruntime as ort  # noqa: E402
s = ort.InferenceSession(ONNX_FILE, providers=['CPUExecutionProvider'])
rep = {'model': 'UperNet ConvNeXt-small (ADE20K)', 'source': 'huggingface.co/' + NAME, 'licence': 'MIT',
       'classes': CLASSES, 'ade_index': idx, 'mean': MEAN, 'std': STD, 'size': S, 'checks': {}}
t0 = time.time()
got = s.run(None, {'pixel_values': x.numpy()})[0]
rep['checks']['onnx_vs_torch_maxdiff'] = float(np.abs(got - ref).max())
rep['checks']['cpu_ms_768'] = round((time.time() - t0) * 1000)
assert rep['checks']['onnx_vs_torch_maxdiff'] < 1e-3, rep

# Sky photo: lots of sky; the white rocket in the middle is not sky.
x0, y0, bw, bh = box
sky = got[0, CLASSES.index('sky'), y0:y0 + bh, x0:x0 + bw]
H, W = sky.shape
rep['checks']['sky_top_half'] = float((sky[: H // 2] > 0.5).mean())
rocket = sky[int(H * 0.40):int(H * 0.85), int(W * 0.485):int(W * 0.515)]
rep['checks']['sky_on_rocket'] = float((rocket > 0.5).mean())
# Portrait: a person, little sky.
t2, (a0, b0, aw, ah) = tensor(os.path.join(FIX, 'face-exif.jpg'))
y = s.run(None, {'pixel_values': t2.numpy()})[0][:, :, b0:b0 + ah, a0:a0 + aw]
rep['checks']['person_in_portrait'] = float((y[0, CLASSES.index('person')] > 0.5).mean())
rep['checks']['sky_in_portrait'] = float((y[0, CLASSES.index('sky')] > 0.5).mean())
print(json.dumps(rep, indent=2))
assert rep['checks']['sky_top_half'] > 0.6, 'sky not found'
assert rep['checks']['sky_on_rocket'] < 0.2, 'white rocket taken for sky'
assert rep['checks']['person_in_portrait'] > 0.2, 'person not found'
assert rep['checks']['sky_in_portrait'] < 0.05, 'sky found in a portrait'
h = hashlib.sha256()
with open(ONNX_FILE, 'rb') as f:
    for b in iter(lambda: f.read(1 << 20), b''):
        h.update(b)
rep['sha256'], rep['size'] = h.hexdigest(), os.path.getsize(ONNX_FILE)
json.dump(rep, open(os.path.join(OUT, 'scene.json'), 'w'), indent=2)
print('OK', rep['size'], rep['sha256'])
