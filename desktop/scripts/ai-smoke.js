// Build step: runs each downloaded model once with onnxruntime-web (WebAssembly, in Node) and prints its
// inputs and outputs, so a broken runtime or model shows up in the build log before anyone installs it.
const fs = require('fs');
const path = require('path');
const AI = path.join(__dirname, '..', 'ai');

(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(AI, 'manifest.json'), 'utf8'));
  let ort;
  try { ort = require('onnxruntime-web'); } catch (e) { console.log('onnxruntime-web missing:', e.message); return; }
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const shapes = { subject: [1, 3, 320, 320], face: [1, 3, 240, 320] };
  for (const [id, info] of Object.entries(manifest.models)) {
    if (!info) { console.log(id + ': skipped (not downloaded)'); continue; }
    const t0 = Date.now();
    const s = await ort.InferenceSession.create(fs.readFileSync(path.join(AI, info.file)), { executionProviders: ['wasm'] });
    const dims = shapes[id], n = dims.reduce((a, b) => a * b, 1);
    const input = new ort.Tensor('float32', new Float32Array(n).map((_, i) => (i % 97) / 97), dims);
    const out = await s.run({ [s.inputNames[0]]: input });
    console.log(id + ': inputs', s.inputNames.join(','), '→', Object.entries(out).map(([k, v]) => k + '[' + v.dims.join('x') + ']').join(' '), (Date.now() - t0) + ' ms');
    manifest.models[id].input = s.inputNames[0];
    manifest.models[id].outputs = Object.keys(out);
  }
  fs.writeFileSync(path.join(AI, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('AI smoke test passed');
})().catch(e => { console.error('AI smoke test FAILED:', e); process.exit(1); });
