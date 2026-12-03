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
  nafnet64: [[1, 3, 256, 256]],
  clip: [[1, 3, 224, 224]],
  yunet: [[1, 3, 640, 640]],
};
(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(AI, 'manifest.json'), 'utf8'));
  // The big models run natively (onnxruntime-node) in their own process: onnxruntime-web and -node share one
  // backend registry, so they must not be loaded together.
  const BIG = new Set(['birefnet', 'lama', 'nafnet', 'nafnet64', 'clip']);
  let nativeOk = false;
  try { require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'ai-smoke-native.js')], { stdio: 'inherit', timeout: 25 * 60000 }); nativeOk = true; }
  catch (e) { console.log('[native] smoke run failed:', e.message); }
  let failed = 0;
  Object.assign(manifest, JSON.parse(fs.readFileSync(path.join(AI, 'manifest.json'), 'utf8')));
  let ort;
  try { ort = require('onnxruntime-web'); } catch (e) { console.log('onnxruntime-web missing:', e.message); return; }
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  for (const [id, info] of Object.entries(manifest.models)) {
    if (nativeOk && BIG.has(id)) continue;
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
