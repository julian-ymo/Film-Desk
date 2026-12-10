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
// ------------------------------------------------------------------ Scene AI (sky, people)
// UperNet ConvNeXt-small trained on ADE20K: what each pixel IS (sky, person, animal, building, wall…), unlike the
// "most eye-catching object" models. Select Sky uses its sky; Select Subject and Subject Perspective use its people
// and animals when there are any. Runs natively in the AI process; ~0.5 s on a graphics card.
const sceneCache = { key: null, res: null };
/** → { w, h, classes, probs: Float32Array (K × h × w) } for the picture (cached for the same picture). */
async function sceneProbs(pv) {
  if (sceneCache.key === pv && sceneCache.res) return sceneCache.res;
  const inf = await nativeAI();
  if (!inf.models || !inf.models.scene) throw { code: 'NOMODEL' };
  // The model takes 768×768: the photo is fitted in, centred (keeping its shape), and the answer cut back out.
  const S2 = 768, k = S2 / Math.max(pv.w, pv.h), w = Math.max(8, Math.round(pv.w * k)), h2 = Math.max(8, Math.round(pv.h * k));
  const x0 = (S2 - w) >> 1, y0 = (S2 - h2) >> 1;
  const px = pixelsOf(imgToCanvas(pv.buf ? pv : { w: pv.w, h: pv.h, buf: pv.data.buffer }), w, h2).data, n = S2 * S2, t = new Float32Array(3 * n);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, i = (y + y0) * S2 + x + x0;
    for (let c = 0; c < 3; c++) t[c * n + i] = (px[o + c] / 255 - IMAGENET_MEAN[c]) / IMAGENET_STD[c];
  }
  const r = await nativeRun('scene', [{ dims: [1, 3, S2, S2], data: t }]);
  const o = r.outputs[r.names[0]], K = o.dims[1], all = o.data, probs = new Float32Array(K * w * h2);
  for (let c = 0; c < K; c++) for (let y = 0; y < h2; y++) probs.set(all.subarray(c * n + (y + y0) * S2 + x0, c * n + (y + y0) * S2 + x0 + w), c * w * h2 + y * w);
  const classes = (typeof aiManifest !== 'undefined' && aiManifest && aiManifest.models && aiManifest.models.scene && aiManifest.models.scene.classes) || ['sky', 'person', 'animal', 'building', 'wall', 'tree', 'car'];
  const res = { w, h: h2, classes, probs };
  sceneCache.key = pv; sceneCache.res = res;
  return res;
}
/** Probability of the given classes (summed) as an 8-bit tw×th mask with a firm but soft edge. */
function sceneBits(sc, names, tw, th) {
  const n = sc.w * sc.h, m = new Uint8Array(n);
  const planes = names.map(c => sc.classes.indexOf(c)).filter(i => i >= 0);
  for (let i = 0; i < n; i++) {
    let p = 0; for (const c of planes) p += sc.probs[c * n + i];
    m[i] = Math.round(255 * Math.min(1, Math.max(0, (p - 0.3) / 0.4)));
  }
  return resampleU8(m, sc.w, sc.h, tw, th);
}
const share = bits => { let k = 0; for (let i = 0; i < bits.length; i++) if (bits[i] > 128) k++; return k / bits.length; };
/** The sky as an 8-bit tw×th mask, or null when the scene model is not in this build. */
async function aiSkyBits(pv, tw, th) {
  let sc;
  try { sc = await sceneProbs(pv); } catch (e) { if (e && e.code === 'NOMODEL') return null; throw e; }
  const bits = skyFromProbs(sc, tw, th);
  try { return skyGrowByColour(bits, pixelsOf(imgToCanvas({ w: pv.w, h: pv.h, buf: pv.buf }), tw, th).data, tw, th); } catch (_) { return bits; }
}
/** The scene model scores blown-out white sky low (it looks like a white wall), so bits of bright sky next to walls
 *  were missed. Grow the AI sky into joined pixels that look like it — near-white or the sky's own colour — and stop
 *  at any visible edge (a roofline or a window frame). If the growth is much larger than the AI sky it ran into a wall: keep the AI sky. */
function skyGrowByColour(bits, px, tw, th) {
  const n = tw * th, L = new Float32Array(n), cand = new Uint8Array(n);
  let sr = 0, sg = 0, sb = 0, sn = 0;
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255;
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    if (bits[i] > 200) { sr += r; sg += g; sb += b; sn++; }
  }
  if (sn < 8) return bits;
  sr /= sn; sg /= sn; sb /= sn;
  let vv = 0;
  for (let i = 0; i < n; i++) if (bits[i] > 200) { const dr = px[i * 4] / 255 - sr, dg = px[i * 4 + 1] / 255 - sg, db = px[i * 4 + 2] / 255 - sb; vv += dr * dr + dg * dg + db * db; }
  const tol = Math.max(0.08, Math.min(0.2, 2.5 * Math.sqrt(vv / sn)));
  for (let i = 0; i < n; i++) {
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const blown = mx >= 0.88 && mx - mn <= 0.1, like = Math.hypot(r - sr, g - sg, b - sb) <= tol;
    cand[i] = bits[i] <= 128 && (blown || like) ? 1 : 0;
  }
  const out = bits.slice(), stack = [];
  let base = 0, added = 0;
  let low = 0;
  for (let i = 0; i < n; i++) if (bits[i] > 128) { base++; stack.push(i); low = Math.max(low, (i / tw) | 0); }
  const maxRow = Math.min(th - 1, low + 1); // sky sits above the walls: no growth below the lowest AI sky
  // The AI sky's own border is coarse, so the first step out of it may cross a colour change; after that, any edge stops it.
  const step = (i, j) => { if (cand[j] && out[j] <= 128 && (j / tw | 0) <= maxRow && (bits[i] > 128 || Math.abs(L[i] - L[j]) <= 0.035)) { out[j] = 230; added++; stack.push(j); } };
  while (stack.length) {
    const i = stack.pop(), x = i % tw;
    if (x > 0) step(i, i - 1); if (x < tw - 1) step(i, i + 1); if (i >= tw) step(i, i - tw); if (i + tw < n) step(i, i + tw);
  }
  return added > base * 1.5 ? bits : out;
}
/** Sky with hysteresis: sure sky (p ≥ 0.5) plus less sure sky (p ≥ 0.12) that is joined to sure sky or to the top
 *  edge. A thin, blown-out strip of sky between buildings gets a low score from the model (it looks like a white
 *  wall), so the plain 0.3 cut-off found "no sky"; white walls score near 0 and are not joined to the sky. */
function skyFromProbs(sc, tw, th) {
  const W = sc.w, H = sc.h, n = W * H, c = sc.classes.indexOf('sky');
  if (c < 0) return new Uint8Array(tw * th);
  const p = sc.probs.subarray ? sc.probs.subarray(c * n, c * n + n) : Array.prototype.slice.call(sc.probs, c * n, c * n + n);
  const keep = new Uint8Array(n), stack = [];
  const seed = i => { if (!keep[i] && p[i] >= 0.12) { keep[i] = 1; stack.push(i); } };
  for (let i = 0; i < n; i++) if (p[i] >= 0.5) seed(i);
  for (let x = 0; x < W; x++) seed(x);
  while (stack.length) {
    const i = stack.pop(), x = i % W, y = (i - x) / W;
    if (x > 0) seed(i - 1); if (x < W - 1) seed(i + 1); if (y > 0) seed(i - W); if (y < H - 1) seed(i + W);
  }
  // Less sure sky joined only to the top edge must cover at least 0.2 % of the picture, so a stray light patch at
  // the top is not taken for sky.
  let sure = 0, all = 0; for (let i = 0; i < n; i++) if (keep[i]) { all++; if (p[i] >= 0.5) sure++; }
  const m = new Uint8Array(n);
  if (!sure && all < n * 0.002) return resampleU8(m, W, H, tw, th);
  for (let i = 0; i < n; i++) if (keep[i]) m[i] = Math.round(255 * Math.min(1, 0.55 + p[i] * 0.9));
  return resampleU8(m, W, H, tw, th);
}
/** People (and animals) as an 8-bit tw×th mask; null when there are none (≥ 0.3 % of the picture) or no model. */
async function aiPeopleBits(pv, tw, th) {
  let sc;
  try { sc = await sceneProbs(pv); } catch (e) { if (e && e.code === 'NOMODEL') return null; throw e; }
  const bits = sceneBits(sc, ['person', 'animal'], tw, th);
  return share(bits) >= 0.003 ? bits : null;
}

/** RGBA picture → [1,3,H,W] float tensor data (stretched to W×H), optional normalisation. */
function toTensorWH(img, W, H, norm) {
  const px = pixelsOf(imgToCanvas(img.buf ? img : { w: img.w, h: img.h, buf: img.data.buffer }), W, H).data, n = W * H, t = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = px[i * 4 + c] / 255; t[c * n + i] = norm ? (v - norm[0][c]) / norm[1][c] : v; }
  return t;
}

/** BiRefNet (1024×1024) → 8-bit tw×th subject mask. */
// The last BiRefNet result is kept for its preview image: Select Subject, Select Background and Upright Subject
// on the same photo then reuse it instead of running the big model again (1–2 min without a GPU).
let birefnetLast = null;
async function birefnetBits(tw, th, pv) {
  const S2 = 1024;
  if (birefnetLast && birefnetLast.pv === pv) return resampleU8(birefnetLast.m, S2, S2, tw, th);
  const r = await nativeRun('birefnet', [{ dims: [1, 3, S2, S2], data: toTensor(pv, S2, [IMAGENET_MEAN, IMAGENET_STD]) }]);
  const o = r.outputs[r.names[0]].data, n = S2 * S2, m = new Uint8Array(n);
  let lo = Infinity, hi = -Infinity;
  const sig = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = 1 / (1 + Math.exp(-o[i])); sig[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = hi > lo ? 255 / (hi - lo) : 0;
  for (let i = 0; i < n; i++) m[i] = Math.round((sig[i] - lo) * k);
  birefnetLast = { pv, m };
  return resampleU8(m, S2, S2, tw, th);
}
/** Replaces a quick U²-Net mask by the precise BiRefNet one when the photo is still the same. */
async function refineSubjectMask(apply) {
  const inf = await nativeAI();
  if (!inf.models || !inf.models.birefnet || !S.previewImg) return;
  const id = S.currentId, pv = S.previewImg;
  D.refining = true; const el = document.getElementById('aistatus'); if (el) el.textContent = 'Refining the edge (BiRefNet)…';
  toast('Mask ready — refining it in the background (can take a minute)…');
  try { const k = 192 / Math.max(pv.w, pv.h), bw = Math.max(8, Math.round(pv.w * k)), bh = Math.max(8, Math.round(pv.h * k)); const rp = D.refinePeople && D.refinePeople.pv === pv && D.refinePeople.tw === bw && D.refinePeople.th === bh ? D.refinePeople : null; D.refinePeople = null;
    const bits = rp ? await mainPeople(rp.people, bw, bh, pv) : await birefnetBits(bw, bh, pv); if (S.currentId === id) { apply(bits, bw, bh); toast(rp ? 'Main subject found' : 'Subject edge refined'); } }
  catch (e) { console.warn('[birefnet]', e && e.message); }
  finally { D.refining = false; if (!D.aiBusy && D.aiStatus) { D.aiStatus = null; render(); } }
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
