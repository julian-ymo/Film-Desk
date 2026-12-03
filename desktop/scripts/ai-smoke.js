// Build step: runs each downloaded model once with onnxruntime-web (WebAssembly, in Node) and prints its
// inputs, outputs and time, so a broken runtime or model shows up in the build log before anyone installs it.
const fs = require('fs');
const path = require('path');
const AI = path.join(__dirname, '..', 'ai');

const FEEDS = {
  subject: [[1, 3, 320, 320]],
  face: [[1, 3, 240, 320]],
  birefnet: [[1, 3, 1024, 1024]],
  lama: [[1, 3, 512, 512], [1, 1, 512, 512]],
  nafnet: [[1, 3, 256, 256]],
  clip: [[1, 3, 224, 224]],
  yunet: [[1, 3, 640, 640]],
};
(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(AI, 'manifest.json'), 'utf8'));
  let ort;
  try { ort = require('onnxruntime-web'); } catch (e) { console.log('onnxruntime-web missing:', e.message); return; }
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  // Native runtime (onnxruntime-node): no 4 GB WebAssembly limit, all CPU cores — used for the big models.
  let ortn = null;
  try { ortn = require('onnxruntime-node'); } catch (e) { console.log('onnxruntime-node missing:', e.message); }
  const BIG = new Set(['birefnet', 'lama', 'nafnet', 'clip']);
  let failed = 0;
  if (ortn) for (const [id, info] of Object.entries(manifest.models)) {
    if (!info || !BIG.has(id)) continue;
    const t0 = Date.now();
    try {
      const s = await ortn.InferenceSession.create(path.join(AI, info.file), { executionProviders: ['cpu'], graphOptimizationLevel: 'all' });
      const shapes = FEEDS[id] || [[1, 3, 256, 256]];
      const run = async half => {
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
        Object.entries(out).map(([k, v]) => k + '[' + v.dims.join('x') + ']' + (v.type !== 'float32' ? ' ' + v.type : '')).join(' '), 'load ' + (t1 - t0) + ' ms, run ' + (Date.now() - t1) + ' ms');
      info.native = { inputs: s.inputNames, outputs: Object.keys(out), half, runMs: Date.now() - t1 };
    } catch (e) { failed++; console.log('[native] ' + id + ': FAILED', String(e.message || e).slice(0, 300)); }
  }
  for (const [id, info] of Object.entries(manifest.models)) {
    if (ortn && BIG.has(id)) continue;
    if (!info) { console.log(id + ': skipped (not downloaded)'); continue; }
    const t0 = Date.now();
    try {
      const s = await ort.InferenceSession.create(fs.readFileSync(path.join(AI, info.file)), { executionProviders: ['wasm'] });
      const shapes = FEEDS[id] || [[1, 3, 256, 256]], feeds = {};
      s.inputNames.forEach((name, i) => {
        const dims = shapes[Math.min(i, shapes.length - 1)], n = dims.reduce((a, b) => a * b, 1);
        feeds[name] = new ort.Tensor('float32', new Float32Array(n).map((_, k) => (k % 97) / 97 * (i ? 0 : 1) + (i && k % 7 === 0 ? 1 : 0)), dims);
      });
      const t1 = Date.now();
      const out = await s.run(feeds);
      console.log(id + ': inputs', s.inputNames.map((n, i) => n + '[' + (shapes[Math.min(i, shapes.length - 1)]).join('x') + ']').join(','), '→',
        Object.entries(out).map(([k, v]) => k + '[' + v.dims.join('x') + ']').join(' '), 'load ' + (t1 - t0) + ' ms, run ' + (Date.now() - t1) + ' ms');
      info.inputs = s.inputNames;
      info.outputs = Object.keys(out);
      info.input = s.inputNames[0];
      info.runMs = Date.now() - t1;
    } catch (e) { failed++; info.error = String(e.message || e).slice(0, 300); console.log(id + ': FAILED', info.error); }
  }
  fs.writeFileSync(path.join(AI, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(failed ? 'AI smoke test: ' + failed + ' model(s) failed' : 'AI smoke test passed');
})().catch(e => { console.error('AI smoke test FAILED:', e); process.exit(1); });
