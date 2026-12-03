/* Lumora Film desktop — the big offline AI models through the app (native onnxruntime in the main process):
   BiRefNet final subject mask (U²-Net stays for the instant first version), CLIP keyword suggestions and search.
   AI Erase (LaMa) and AI Denoise (NAFNet) use the same path (desk-erase.js, desk-denoise.js). */
'use strict';

let nativeInfo = null;
async function nativeAI() {
  if (nativeInfo) return nativeInfo;
  try { nativeInfo = DESK && DESK.aiInfo ? await DESK.aiInfo() : { runtime: false, models: {} }; } catch (_) { nativeInfo = { runtime: false, models: {} }; }
  return nativeInfo;
}
async function nativeRun(id, feeds, opts) {
  const r = await DESK.aiRun(id, feeds, Object.assign({ gpu: !D.set || D.set.gpu }, opts || {}));
  if (!r || r.error) throw { code: r && r.error === 'NOMODEL' ? 'NOMODEL' : 'FAILED', message: r && r.error };
  return r;
}
const IMAGENET_MEAN = [0.485, 0.456, 0.406], IMAGENET_STD = [0.229, 0.224, 0.225];
/** RGBA picture → [1,3,S,S] float tensor data (stretched to S×S), optional ImageNet normalisation. */
function toTensor(img, S, norm) {
  const px = pixelsOf(imgToCanvas(img.buf ? img : { w: img.w, h: img.h, buf: img.data.buffer }), S, S).data, n = S * S, t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = px[i * 4 + c] / 255; t[c * n + i] = norm ? (v - norm[0][c]) / norm[1][c] : v; }
  return t;
}
/** BiRefNet (1024×1024) → 8-bit tw×th subject mask. */
async function birefnetBits(tw, th, pv) {
  const S2 = 1024, r = await nativeRun('birefnet', [{ dims: [1, 3, S2, S2], data: toTensor(pv, S2, [IMAGENET_MEAN, IMAGENET_STD]) }]);
  const o = r.outputs[r.names[0]].data, n = S2 * S2, m = new Uint8Array(n);
  let lo = Infinity, hi = -Infinity;
  const sig = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = 1 / (1 + Math.exp(-o[i])); sig[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = hi > lo ? 255 / (hi - lo) : 0;
  for (let i = 0; i < n; i++) m[i] = Math.round((sig[i] - lo) * k);
  return resampleU8(m, S2, S2, tw, th);
}
/** Replaces a quick U²-Net mask by the precise BiRefNet one when the photo is still the same. */
async function refineSubjectMask(apply) {
  const inf = await nativeAI();
  if (!inf.models || !inf.models.birefnet || !S.previewImg) return;
  const id = S.currentId, pv = S.previewImg;
  D.refining = true; const el = document.getElementById('aistatus'); if (el) el.textContent = 'Refining the edge (BiRefNet)…';
  toast('Refining the edge with BiRefNet…');
  try { const k = 192 / Math.max(pv.w, pv.h), bw = Math.max(8, Math.round(pv.w * k)), bh = Math.max(8, Math.round(pv.h * k)); const bits = await birefnetBits(bw, bh, pv); if (S.currentId === id) { apply(bits, bw, bh); toast('Subject edge refined'); } }
  catch (e) { console.warn('[birefnet]', e && e.message); }
  finally { D.refining = false; }
}

// ------------------------------------------------------------------ CLIP keywords
let clipWords = null;
async function clipKeywordsDb() {
  if (clipWords) return clipWords;
  try {
    const j = await (await fetch('ai/clip-keywords.json')).json();
    const bin = atob(j.emb), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    clipWords = { words: j.words, dim: j.dim, emb: new Float32Array(u8.buffer) };
  } catch (_) { clipWords = { words: [], dim: 512, emb: new Float32Array(0) }; }
  return clipWords;
}
const CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073], CLIP_STD = [0.26862954, 0.26130258, 0.27577711];
/** CLIP image embedding of a photo (from its thumbnail), kept in it.lib.clip (8-bit, 512 values). */
async function clipEmbedding(it) {
  const L = libOf(it);
  if (L.clip) return Float32Array.from(atob(L.clip), c => (c.charCodeAt(0) - 128) / 127);
  ensureThumb(it.id);
  let url = S.thumbs.get(it.id);
  for (let i = 0; !url && i < 40; i++) { await new Promise(r => setTimeout(r, 150)); url = S.thumbs.get(it.id); }
  if (!url) return null;
  const img = await loadImg(url);
  const c = document.createElement('canvas'); c.width = 224; c.height = 224;
  const sz = Math.min(img.naturalWidth, img.naturalHeight);
  c.getContext('2d').drawImage(img, (img.naturalWidth - sz) / 2, (img.naturalHeight - sz) / 2, sz, sz, 0, 0, 224, 224);
  const px = c.getContext('2d').getImageData(0, 0, 224, 224);
  const r = await nativeRun('clip', [{ dims: [1, 3, 224, 224], data: toTensor({ w: 224, h: 224, buf: px.data.buffer }, 224, [CLIP_MEAN, CLIP_STD]) }]);
  const e = r.outputs[r.names[0]].data;
  let n = 0; for (let i = 0; i < e.length; i++) n += e[i] * e[i]; n = Math.sqrt(n) || 1;
  const v = Float32Array.from(e, x => x / n);
  L.clip = btoa(Array.from(v, x => String.fromCharCode(clamp(Math.round(x * 127) + 128, 1, 255))).join(''));
  storeItem(it);
  return v;
}
/** The keywords CLIP finds most likely for this photo (not already on it). */
async function clipSuggest(it, n = 4) {
  const inf = await nativeAI();
  if (!inf.models || !inf.models.clip) return null;
  const db = await clipKeywordsDb(); if (!db.words.length) return null;
  const v = await clipEmbedding(it); if (!v) return null;
  const have = new Set(libOf(it).kw.map(k => k.toLowerCase()));
  const scores = db.words.map((w, i) => { let s = 0; for (let j = 0; j < db.dim; j++) s += v[j] * db.emb[i * db.dim + j]; return [w, s]; });
  return scores.filter(([w]) => !have.has(w.toLowerCase())).sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
}
/** For search: the built-in words that describe a photo (top 8), cached in it.lib.aiKw. */
async function clipTags(it) {
  const L = libOf(it); if (L.aiKw) return L.aiKw;
  const s = await clipSuggest(Object.assign({}, it, { lib: Object.assign({}, L, { kw: [] }) }), 8);
  if (s) { L.aiKw = s; storeItem(it); }
  return s;
}
/** Background: describe Library photos with CLIP so search finds “beach”, “dog”… without typed keywords. */
let clipBusy = false;
async function clipQueue() {
  if (clipBusy) return; clipBusy = true;
  try {
    const inf = await nativeAI(); if (!inf.models || !inf.models.clip) return;
    for (;;) {
      const it = S.studio.find(x => !libOf(x).aiKw && !x.__clipFail);
      if (!it) break;
      try { await clipTags(it); } catch (_) { it.__clipFail = true; }
      await new Promise(r => setTimeout(r, 30));
    }
  } finally { clipBusy = false; }
}
