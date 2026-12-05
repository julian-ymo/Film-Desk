// Lumora Film desktop — the big offline AI models (BiRefNet, LaMa, NAFNet width64 / width32, CLIP) run here, in the main process,
// with onnxruntime-node: native speed on all CPU cores (DirectML / CoreML when available) and no WebAssembly
// memory limit. The page prepares the tensors and reads the results; nothing leaves the computer.
const fs = require('fs');
const path = require('path');

// ONNX Runtime is native code and cannot read inside app.asar: the models are shipped unpacked (asarUnpack ai/**).
const AI_DIR = path.join(__dirname, 'ai').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
let ort = null, manifest = null, loadError = '';
const sessions = new Map(), usedBy = {};
function runtime() {
  if (ort || loadError) return ort;
  try { ort = require('onnxruntime-node'); } catch (e) { loadError = e.message; }
  return ort;
}
function readManifest() {
  if (!manifest) { try { manifest = JSON.parse(fs.readFileSync(path.join(AI_DIR, 'manifest.json'), 'utf8')); } catch (_) { manifest = { models: {} }; } }
  return manifest;
}
/** Which models can run natively. */
function info() {
  const m = readManifest(), r = runtime(), out = {};
  for (const id of ['birefnet', 'lama', 'nafnet', 'nafnet64', 'clip', 'scene']) out[id] = !!(r && m.models && m.models[id] && fs.existsSync(path.join(AI_DIR, m.models[id].file)));
  return { runtime: !!r, error: loadError, models: out, providers: Object.assign({}, usedBy) };
}
async function session(id, gpu) {
  const key = id + (gpu ? ':gpu' : '');
  if (sessions.has(key)) return sessions.get(key);
  const m = readManifest().models[id];
  if (!runtime() || !m) throw new Error('NOMODEL');
  const file = path.join(AI_DIR, m.file);
  const providers = gpu ? (process.platform === 'win32' ? [['dml', 'cpu']] : process.platform === 'darwin' ? [['coreml', 'cpu']] : []) : [];
  let s = null;
  // Windows: DirectML on adapter 0, which is the high-performance graphics card (NVIDIA / AMD) because main.js sets
  // Windows' per-app graphics preference for Lumora Film before this process starts. Mac: Core ML.
  for (const ep of providers.concat([['cpu']])) {
    try { s = await ort.InferenceSession.create(file, { executionProviders: ep, graphOptimizationLevel: 'all' }); usedBy[id] = ep[0]; break; } catch (_) { s = null; }
  }
  if (!s) throw new Error('could not load ' + id);
  sessions.set(key, s);
  return s;
}
/** feeds: { name: { type: 'float32', dims, data: Float32Array } } (or an array in input order). */
// Models the graphics card could load but not run (DirectML rejected one of their layers): CPU from then on.
const gpuBad = new Set();
async function run(id, feeds, opts = {}) {
  const gpu = !!opts.gpu && !gpuBad.has(id);
  try { return await runOn(id, feeds, gpu); } catch (e) {
    if (!gpu || /NOMODEL|missing input/.test(String(e && e.message))) throw e;
    // e.g. LaMa on DirectML: "Non-zero status code returned while running MatMul node … The parameter is incorrect".
    console.warn('[ai] ' + id + ' failed on the graphics card, using the processor: ' + (e && e.message));
    gpuBad.add(id); sessions.delete(id + ':gpu');
    const r = await runOn(id, feeds, false); usedBy[id] = 'cpu'; return r;
  }
}
async function runOn(id, feeds, gpu) {
  const s = await session(id, gpu);
  const t = {};
  const list = Array.isArray(feeds) ? feeds : null;
  s.inputNames.forEach((name, i) => {
    const f = list ? list[i] : feeds[name];
    if (!f) throw new Error('missing input ' + name);
    const data = f.data instanceof Float32Array ? f.data : new Float32Array(f.data.buffer || f.data);
    t[name] = new ort.Tensor('float32', data, f.dims);
  });
  const out = await s.run(t), res = {};
  for (const [k, v] of Object.entries(out)) res[k] = { dims: v.dims, data: v.data instanceof Float32Array ? v.data : Float32Array.from(v.data) };
  return { outputs: res, names: s.outputNames };
}
module.exports = { info, run };
