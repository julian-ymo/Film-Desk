// Build step (run by ai-smoke.js in its own process): runs the big models once with onnxruntime-node (native,
// all CPU cores, no WebAssembly memory limit) and stores their input / output names in ai/manifest.json.
const fs = require('fs');
const path = require('path');
const AI = path.join(__dirname, '..', 'ai');
const FEEDS = { birefnet: [[1, 3, 1024, 1024]], lama: [[1, 3, 512, 512], [1, 1, 512, 512]], nafnet: [[1, 3, 256, 256]], nafnet64: [[1, 3, 256, 256]], clip: [[1, 3, 224, 224]], scene: [[1, 3, 512, 768]] };
(async () => {
  const file = path.join(AI, 'manifest.json'), manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  let ortn;
  try { ortn = require('onnxruntime-node'); } catch (e) { console.log('[native] onnxruntime-node missing:', e.message); process.exit(1); }
  for (const id of Object.keys(FEEDS)) {
    const info = manifest.models[id];
    if (!info) { console.log('[native] ' + id + ': skipped (not downloaded)'); continue; }
    const t0 = Date.now();
    try {
      const s = await ortn.InferenceSession.create(path.join(AI, info.file), { executionProviders: ['cpu'], graphOptimizationLevel: 'all' });
      const shapes = FEEDS[id];
      const run = half => {
        const feeds = {};
        s.inputNames.forEach((name, i) => {
          const dims = shapes[Math.min(i, shapes.length - 1)], n = dims.reduce((a, b) => a * b, 1);
          feeds[name] = half ? new ortn.Tensor('float16', new Uint16Array(n).fill(0x3800), dims) : new ortn.Tensor('float32', new Float32Array(n).fill(0.5), dims);
        });
        return s.run(feeds);
      };
      const t1 = Date.now();
      let out, half = false;
      try { out = await run(false); } catch (e) { if (!/float16|type/i.test(String(e.message))) throw e; half = true; out = await run(true); }
      console.log('[native] ' + id + ': inputs', s.inputNames.join(','), half ? '(float16)' : '(float32)', '→',
        Object.entries(out).map(([k, v]) => k + '[' + v.dims.join('x') + '] ' + v.type).join(' '), 'load ' + (t1 - t0) + ' ms, run ' + (Date.now() - t1) + ' ms');
      info.native = { inputs: s.inputNames, outputs: Object.keys(out), half, runMs: Date.now() - t1 };
    } catch (e) { info.native = { error: String(e.message || e).slice(0, 300) }; console.log('[native] ' + id + ': FAILED', info.native.error); }
  }
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2));
})();
