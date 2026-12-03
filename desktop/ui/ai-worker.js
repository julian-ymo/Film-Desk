/* Lumora Film desktop — offline AI worker (onnxruntime-web, WebAssembly). Nothing leaves the computer.
   Messages: {type:'subject', job, img:{w,h,buf}} → {type:'result', job, mask:Uint8Array(w*h)}
             {type:'face', job, img:{w:320,h:240,buf}} → {type:'result', job, faces:[{x1,y1,x2,y2,score}]}  (0…1 coordinates) */
'use strict';
let manifest = null, rt = null; // rt = onnxruntime (its script declares the global `ort`)
const sessions = {};
const post = (o, t) => self.postMessage(o, t || []);

async function ready(job) {
  if (!manifest) {
    const r = await fetch('ai/manifest.json').catch(() => null);
    if (!r || !r.ok) throw new Error('NOAI');
    manifest = await r.json();
  }
  if (!manifest.runtime) throw new Error('NOAI');
  if (!rt) {
    post({ type: 'progress', job, text: 'Starting the AI…' });
    importScripts('ai/ort.wasm.min.js');
    rt = self.ort;
    rt.env.logLevel = 'error';
    rt.env.wasm.numThreads = 1;
    rt.env.wasm.proxy = false;
    rt.env.wasm.wasmPaths = new URL('ai/', self.location.href).href;
  }
}
async function sessionFor(id, job) {
  const info = manifest.models && manifest.models[id];
  if (!info) throw new Error('NOMODEL');
  if (!sessions[id]) {
    post({ type: 'progress', job, text: 'Loading the AI model (first time only)…' });
    const r = await fetch('ai/' + info.file);
    if (!r.ok) throw new Error('NOMODEL');
    sessions[id] = await rt.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  }
  return sessions[id];
}
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
async function subject(job, img) {
  await ready(job);
  const s = await sessionFor('subject', job);
  post({ type: 'progress', job, text: 'Finding the subject…' });
  const { w, h } = img, px = new Uint8ClampedArray(img.buf), n = w * h;
  let max = 1;
  for (let i = 0; i < n * 4; i++) if ((i & 3) !== 3 && px[i] > max) max = px[i];
  const t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) t[c * n + i] = (px[i * 4 + c] / max - MEAN[c]) / STD[c];
  const res = await s.run({ [s.inputNames[0]]: new rt.Tensor('float32', t, [1, 3, h, w]) });
  const out = res[s.outputNames[0]].data;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
  const mask = new Uint8Array(n), k = hi > lo ? 255 / (hi - lo) : 0;
  for (let i = 0; i < n; i++) mask[i] = Math.round((out[i] - lo) * k);
  return { mask };
}
async function face(job, img) {
  await ready(job);
  const s = await sessionFor('face', job);
  post({ type: 'progress', job, text: 'Finding faces…' });
  const { w, h } = img, px = new Uint8ClampedArray(img.buf), n = w * h, t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) t[c * n + i] = (px[i * 4 + c] - 127) / 128;
  const res = await s.run({ [s.inputNames[0]]: new rt.Tensor('float32', t, [1, 3, h, w]) });
  let scores = res.scores, boxes = res.boxes;
  if (!scores || !boxes) for (const v of Object.values(res)) { const last = v.dims[v.dims.length - 1]; if (last === 2) scores = v; else if (last === 4) boxes = v; }
  const S = scores.data, B = boxes.data, cand = [];
  for (let i = 0; i < S.length / 2; i++) if (S[i * 2 + 1] > 0.7) cand.push({ x1: B[i * 4], y1: B[i * 4 + 1], x2: B[i * 4 + 2], y2: B[i * 4 + 3], score: S[i * 2 + 1] });
  cand.sort((a, b) => b.score - a.score);
  const iou = (a, b) => { const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)), i = ix * iy; return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i || 1); };
  const faces = [];
  for (const c of cand) if (!faces.some(f => iou(f, c) > 0.3)) faces.push(c);
  return { faces: faces.slice(0, 20) };
}
/** YuNet (OpenCV Zoo, 2023mar): faces with 5 points (right eye, left eye, nose, mouth corners).
 *  img is letterboxed to 640×640 by the page; coordinates come back in that 640×640 space. */
async function yunet(job, img) {
  await ready(job);
  const s = await sessionFor('yunet', job);
  const { w, h } = img, px = new Uint8ClampedArray(img.buf), n = w * h, t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { t[i] = px[i * 4 + 2]; t[n + i] = px[i * 4 + 1]; t[2 * n + i] = px[i * 4]; } // BGR, 0–255
  const res = await s.run({ [s.inputNames[0]]: new rt.Tensor('float32', t, [1, 3, h, w]) });
  const cand = [];
  for (const st of [8, 16, 32]) {
    const cls = res['cls_' + st], obj = res['obj_' + st], bb = res['bbox_' + st], kp = res['kps_' + st];
    if (!cls || !obj || !bb || !kp) continue;
    const cols = Math.ceil(w / st), C = cls.data, O = obj.data, B = bb.data, K = kp.data;
    for (let i = 0; i < C.length; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, C[i])) * Math.min(1, Math.max(0, O[i])));
      if (score < 0.6) continue;
      const r = Math.floor(i / cols), c = i % cols;
      const cx = (c + B[i * 4]) * st, cy = (r + B[i * 4 + 1]) * st, bw = Math.exp(B[i * 4 + 2]) * st, bh = Math.exp(B[i * 4 + 3]) * st;
      const pts = []; for (let k = 0; k < 5; k++) pts.push([(K[i * 10 + k * 2] + c) * st, (K[i * 10 + k * 2 + 1] + r) * st]);
      cand.push({ x1: cx - bw / 2, y1: cy - bh / 2, x2: cx + bw / 2, y2: cy + bh / 2, score, pts });
    }
  }
  cand.sort((a, b) => b.score - a.score);
  const iou = (a, b) => { const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)), i = ix * iy; return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i || 1); };
  const faces = [];
  for (const c of cand) if (!faces.some(f => iou(f, c) > 0.3)) faces.push(c);
  return { faces: faces.slice(0, 30) };
}
self.onmessage = async e => {
  const m = e.data;
  try {
    const r = m.type === 'subject' ? await subject(m.job, m.img) : m.type === 'face' ? await face(m.job, m.img) : m.type === 'yunet' ? await yunet(m.job, m.img) : null;
    post(Object.assign({ type: 'result', job: m.job }, r), r && r.mask ? [r.mask.buffer] : []);
  } catch (err) {
    const msg = String(err && (err.message || err) || 'unknown');
    post({ type: 'error', job: m.job, code: /^(NOAI|NOMODEL)$/.test(msg) ? msg : 'FAILED', message: msg + (err && err.stack ? ' @ ' + String(err.stack).split('\n').slice(0, 3).join(' | ') : '') });
  }
};
