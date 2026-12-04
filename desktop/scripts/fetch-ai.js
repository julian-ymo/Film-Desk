// Build step (GitHub Actions): copies the offline AI runtime (onnxruntime-web, WebAssembly only) into ai/
// and downloads the small models. The app works without them (AI buttons then say the model is missing),
// so a failed download never stops the build. Writes ai/manifest.json with what is available.
const fs = require('fs');
const path = require('path');

const AI = path.join(__dirname, '..', 'ai');
const ORT = path.join(__dirname, '..', 'node_modules', 'onnxruntime-web', 'dist');
const MODELS = [
  // U²-Net (small): fast subject preview while you work (Select Subject / Background, Subject Perspective).
  { id: 'subject', file: 'u2netp.onnx', min: 3e6, urls: ['https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'] },
  // Ultra-light face detector (RFB-320): kept as a fallback until YuNet is checked on every build.
  { id: 'face', file: 'face-rfb320.onnx', min: 5e5, urls: [
    'https://raw.githubusercontent.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/master/models/onnx/version-RFB-320.onnx',
    'https://github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/raw/master/models/onnx/version-RFB-320.onnx'] },
  // BiRefNet general (MIT): the final, precise subject mask (1024×1024).
  { id: 'birefnet', file: 'birefnet-general.onnx', min: 1e8, urls: [
    'https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-epoch_244.onnx',
    'https://huggingface.co/onnx-community/BiRefNet-ONNX/resolve/main/onnx/model.onnx'] },
  // big-LaMa (Apache 2.0): AI Erase, 512×512 image + mask.
  { id: 'lama', file: 'lama_fp32.onnx', min: 5e7, urls: ['https://huggingface.co/Carve/LaMa-ONNX/resolve/main/lama_fp32.onnx'] },
  // NAFNet SIDD width32 (MIT): AI Denoise "Fast". The "Best" model (width64) has no public ONNX; it is converted
  // from the official weights by the nafnet64 CI job (scripts/nafnet64/convert.py) and picked up below.
  { id: 'nafnet', file: 'nafnet-sidd-width32-fp16.onnx', min: 1e7, search: 'nafnet', urls: [
    'https://huggingface.co/mlboydaisuke/NAFNet-SIDD-width32-OpenVINO/resolve/main/nafnet_sidd_width32_fp16.onnx'] },
  // CLIP ViT-B/32 image encoder (MIT, 8-bit): keyword suggestions. Text embeddings are made at build time.
  { id: 'clip', file: 'clip-vit-b32-vision.onnx', min: 2e7, urls: [
    'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model_quantized.onnx',
    'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model.onnx'] },
  // YuNet (MIT, OpenCV Zoo): faces with eye / nose / mouth points (replaces RFB-320; eyes for AI Cull).
  { id: 'yunet', file: 'face_detection_yunet_2023mar.onnx', min: 1e5, urls: [
    'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx',
    'https://huggingface.co/opencv/face_detection_yunet/resolve/main/face_detection_yunet_2023mar.onnx',
    'https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx'] },
];
// SHA-256 of each model file once it is known (printed by the build). A different file is refused.
const SHA256 = {
  subject: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
  face: '34cd7e60aeff28744c657de7a3dc64e872d506741de66987f3426f2b79f88017',
  birefnet: '58f621f00f5d756097615970a88a791584600dcf7c45b18a0a6267535a1ebd3c',
  lama: '1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6',
  clip: '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
  yunet: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
  nafnet64: '004ef4d9b0af0c5489ce02d8e4ba185b835f6076a0f366ae5cf75101b6d490a5', // converted ONNX (float16 weights), same file on every build
  nafnet: 'a9ca266868fad47ce1d19ae2677809e8e69a3c131afbe54ba24c431fe0dc069a',
};
const crypto = require('crypto');
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
/** When no address works, list what Hugging Face has so the next build can use it. */
async function discover(term) {
  try {
    const r = await fetch('https://huggingface.co/api/models?search=' + encodeURIComponent(term) + '&limit=40&full=true');
    const list = await r.json();
    for (const m of list) {
      const onnx = (m.siblings || []).map(s => s.rfilename).filter(f => /\.onnx$/.test(f));
      if (onnx.length) console.log('  [discover ' + term + '] ' + m.id + ' (' + ((m.cardData && m.cardData.license) || (m.tags || []).find(t => t.startsWith('license:')) || '?') + '): ' + onnx.join(', '));
    }
  } catch (e) { console.log('  discover failed:', e.message); }
}

async function download(url, dest, min) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { redirect: 'follow' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < min) throw new Error('too small (' + buf.length + ' bytes)');
      fs.writeFileSync(dest, buf);
      return buf.length;
    } catch (e) {
      console.log(`  ${url} (try ${attempt}): ${e.message}`);
      await new Promise(res => setTimeout(res, 2000 * attempt));
    }
  }
  return 0;
}

(async () => {
  fs.mkdirSync(AI, { recursive: true });
  const manifest = { runtime: false, models: {} };
  // The WebAssembly-only build of onnxruntime-web (no WebGPU), single file + its wasm.
  if (fs.existsSync(ORT)) {
    const files = fs.readdirSync(ORT);
    console.log('onnxruntime-web dist:', files.join(', '));
    const want = files.filter(f => /^ort\.wasm(\.bundle)?\.min\.m?js$/.test(f) || /^ort-wasm-simd-threaded\.(wasm|mjs)$/.test(f));
    for (const f of want) fs.copyFileSync(path.join(ORT, f), path.join(AI, f));
    manifest.runtime = want.includes('ort.wasm.min.js') && want.some(f => f.endsWith('.wasm'));
    console.log('copied:', want.join(', '));
  } else console.log('onnxruntime-web is not installed');
  for (const m of MODELS) {
    const dest = path.join(AI, m.file);
    let size = 0, from = '';
    for (const u of m.urls) { size = await download(u, dest, m.min); if (size) { from = u; break; } }
    let hash = size ? sha256(dest) : '';
    if (size && SHA256[m.id] && SHA256[m.id] !== hash) { console.log(m.id + ': SHA-256 MISMATCH ' + hash + ' (expected ' + SHA256[m.id] + ') — not used'); fs.unlinkSync(dest); size = 0; }
    manifest.models[m.id] = size ? { file: m.file, size, sha256: hash, from } : null;
    console.log(m.id + ':', size ? m.file + ' ' + (size / 1e6).toFixed(1) + ' MB sha256=' + hash + ' from ' + from : 'NOT AVAILABLE');
    if (!size && m.search) await discover(m.search);
  }
  // NAFNet SIDD width64 ("Best" AI Denoise), made by the nafnet64 job and downloaded into ai/ before this step.
  const n64 = path.join(AI, 'nafnet-sidd-width64.onnx');
  manifest.models.nafnet64 = null;
  if (fs.existsSync(n64)) {
    const hash = sha256(n64), size = fs.statSync(n64).size;
    let rep = {}; try { rep = JSON.parse(fs.readFileSync(path.join(AI, 'nafnet64.json'), 'utf8')); } catch (_) { }
    if (SHA256.nafnet64 && SHA256.nafnet64 !== hash) { console.log('nafnet64: SHA-256 MISMATCH ' + hash + ' (expected ' + SHA256.nafnet64 + ') — not used'); fs.unlinkSync(n64); }
    else {
      manifest.models.nafnet64 = { file: 'nafnet-sidd-width64.onnx', size, sha256: hash, from: 'converted in CI from ' + ((rep.weights && rep.weights.from) || 'the official NAFNet-SIDD-width64.pth'),
        weightsSha256: rep.weights && rep.weights.sha256, onnx: rep.onnx && { weights: rep.onnx.weights, checks: rep.onnx.checks }, pytorch: rep.pytorch };
      console.log('nafnet64: ' + (size / 1e6).toFixed(1) + ' MB sha256=' + hash + ' weights sha256=' + (rep.weights && rep.weights.sha256));
    }
  } else console.log('nafnet64: NOT AVAILABLE (the nafnet64 job made no model)');
  // Scene model (Select Sky / Subject, Subject Perspective): UperNet ConvNeXt-small ADE20K, made by the scene job.
  const sc = path.join(AI, 'scene-upernet-convnext-small.onnx');
  manifest.models.scene = null;
  if (fs.existsSync(sc)) {
    let rep = {}; try { rep = JSON.parse(fs.readFileSync(path.join(AI, 'scene.json'), 'utf8')); } catch (_) { }
    const hash = sha256(sc), size = fs.statSync(sc).size;
    if (rep.sha256 && rep.sha256 !== hash) { console.log('scene: SHA-256 differs from the export report — not used'); fs.unlinkSync(sc); }
    else {
      manifest.models.scene = { file: 'scene-upernet-convnext-small.onnx', size, sha256: hash, from: 'exported in CI from ' + (rep.source || 'openmmlab/upernet-convnext-small'),
        classes: rep.classes, mean: rep.mean, std: rep.std, checks: rep.checks };
      console.log('scene: ' + (size / 1e6).toFixed(1) + ' MB sha256=' + hash + ' ' + JSON.stringify(rep.checks || {}));
    }
  } else console.log('scene: NOT AVAILABLE (the scene job made no model)');
  try { manifest.clipText = await require('./clip-keywords.js')(AI); } catch (e) { console.log('clip keywords failed:', e.message); manifest.clipText = null; }
  try { manifest.lensfun = await require('./fetch-lensfun.js')(); } catch (e) { console.log('lensfun failed:', e.message); manifest.lensfun = null; }
  fs.writeFileSync(path.join(AI, 'manifest.json'), JSON.stringify(manifest, null, 2));
})();
