// Build step (GitHub Actions): copies the offline AI runtime (onnxruntime-web, WebAssembly only) into ai/
// and downloads the small models. The app works without them (AI buttons then say the model is missing),
// so a failed download never stops the build. Writes ai/manifest.json with what is available.
const fs = require('fs');
const path = require('path');

const AI = path.join(__dirname, '..', 'ai');
const ORT = path.join(__dirname, '..', 'node_modules', 'onnxruntime-web', 'dist');
const MODELS = [
  // U²-Net (small): finds the main subject. Used for Select Subject / Background and Subject Perspective.
  { id: 'subject', file: 'u2netp.onnx', min: 3e6, urls: ['https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx'] },
  // Ultra-light face detector (RFB-320): finds faces for "Face (AI)".
  { id: 'face', file: 'face-rfb320.onnx', min: 5e5, urls: [
    'https://raw.githubusercontent.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/master/models/onnx/version-RFB-320.onnx',
    'https://github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/raw/master/models/onnx/version-RFB-320.onnx'] },
];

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
    let size = 0;
    for (const u of m.urls) { size = await download(u, dest, m.min); if (size) break; }
    manifest.models[m.id] = size ? { file: m.file, size } : null;
    console.log(m.id + ':', size ? m.file + ' ' + (size / 1e6).toFixed(1) + ' MB' : 'NOT AVAILABLE');
  }
  try { manifest.lensfun = await require('./fetch-lensfun.js')(); } catch (e) { console.log('lensfun failed:', e.message); manifest.lensfun = null; }
  fs.writeFileSync(path.join(AI, 'manifest.json'), JSON.stringify(manifest, null, 2));
})();
