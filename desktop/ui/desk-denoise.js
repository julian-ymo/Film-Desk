/* Lumora Film desktop — AI Denoise (NAFNet, offline): the photo is cleaned once at full size in tiles (progress,
   cancel), kept in a cache per photo and quality, and blended with the original by Amount wherever the photo is
   decoded (editor, export, loupe). Quality "Best" = NAFNet SIDD width64 (converted in CI from the official weights),
   "Fast" = NAFNet SIDD width32. The switch, quality and amount live in params.desk.dn. */
'use strict';

if (FDM.addDeskPart) FDM.addDeskPart('dn', { on: false, amount: 60 }, o => {
  const r = { on: o.on === true, amount: Math.max(0, Math.min(100, Number(o.amount) || 0)) };
  if (o.q === 'fast' || o.q === 'best') r.q = o.q;
  return r;
});
const DN_MODEL = { best: 'nafnet64', fast: 'nafnet' };
// Fast's model (NAFNet width32 from the community ONNX export) only takes 256×256 tiles ("Got: 480 Expected: 256");
// Best's (exported in CI) takes any size that is a multiple of 16.
const DN_FIXED = { nafnet: 256 };
/** Cache key: "Fast" keeps the plain photo id (the cache made by earlier versions was width32). */
const dnKey = (id, q) => q === 'fast' ? id : id + ':best';
// Edits made before Best existed have no quality: they were cleaned with width32 (Fast).
const dnQ = d => d && d.q === 'best' ? 'best' : 'fast';
// The cleaned photos live in their own IndexedDB database (the Cache API does not work on app://).
let dnDbP = null;
const dnDb = () => dnDbP || (dnDbP = new Promise((res, rej) => { const r = indexedDB.open('lumora-denoise', 1); r.onupgradeneeded = () => r.result.createObjectStore('dn'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const dnTx = async (mode, fn) => { const db = await dnDb(); return new Promise((res, rej) => { const t = db.transaction('dn', mode), q = fn(t.objectStore('dn')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); };
const dnHave = new Map(); // id → true / false (known)
async function dnGet(id) { try { const b = await dnTx('readonly', st => st.get(id)); dnHave.set(id, !!b); return b || null; } catch (_) { return null; } }
async function dnPut(id, blob) { try { await dnTx('readwrite', st => st.put(blob, id)); dnHave.set(id, true); } catch (e) { toast('Could not keep the cleaned photo — the disk may be full'); } }
async function dnDelete(id) { try { await dnTx('readwrite', st => st.delete(id)); dnHave.set(id, false); } catch (_) { } }
/** The denoise setting for the photo this blob belongs to (the open photo uses the live edits). */
function dnFor(blob) {
  const it = S.studio.find(x => x.blob === blob); if (!it) return null;
  const p = it.id === S.currentId && S.params ? S.params : it.params;
  const d = p && p.desk && p.desk.dn;
  return d && d.on && d.amount > 0 ? { it, amount: d.amount / 100, key: dnKey(it.id, dnQ(d)) } : null;
}
// Decoding goes through these two, so the editor, export and loupe all get the cleaned photo.
const dnOrigBitmapOf = bitmapOf, dnOrigDevelopRaw = developRaw;
// eslint-disable-next-line no-global-assign
bitmapOf = async function (blob) {
  const bmp = await dnOrigBitmapOf(blob), d = blob && dnFor(blob);
  if (!d) return bmp;
  const den = await dnGet(d.key); if (!den) return bmp;
  const db = await dnOrigBitmapOf(den), w = bmpW(bmp), hh = bmpH(bmp);
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const g = c.getContext('2d'); g.drawImage(bmp, 0, 0); g.globalAlpha = d.amount; g.drawImage(db, 0, 0, w, hh);
  if (bmp.close) bmp.close(); if (db.close) db.close();
  return c;
};
// eslint-disable-next-line no-global-assign
developRaw = async function (blob, maxEdge, fit) {
  const r = await dnOrigDevelopRaw(blob, maxEdge, fit), d = dnFor(blob);
  if (!d) return r;
  const den = await dnGet(d.key); if (!den) return r;
  const db = await dnOrigBitmapOf(den), c = imgToCanvas({ w: r.img.w, h: r.img.h, buf: r.img.data.buffer }), g = c.getContext('2d');
  g.globalAlpha = d.amount; g.drawImage(db, 0, 0, r.img.w, r.img.h); if (db.close) db.close();
  const px = g.getImageData(0, 0, r.img.w, r.img.h);
  return { img: { w: r.img.w, h: r.img.h, data: px.data }, fullW: r.fullW, fullH: r.fullH };
};

D.dn = null; // { id, done, total, cancel, q } while running
D.dnQ = null; // quality picked while AI Denoise is off (used when it is switched on)

// ------------------------------------------------------------------ speed: estimates for Best / Fast
// Milliseconds per megapixel, measured on this computer after each run (per quality, GPU on / off). Until then the
// build's own measurement (CPU of the build machine) is used, a little faster with a graphics card.
const DN_SPEED_KEY = 'fd.desk.dnSpeed2'; // v2: speeds measured before the graphics-card fix are not used
let dnManifest = null;
function dnLoadManifest() { if (dnManifest) return; dnManifest = {}; fetch('ai/manifest.json').then(r => r.ok ? r.json() : {}).then(j => { dnManifest = j || {}; if (D.module === 'pro' || S.screen === 'editor') render(); }).catch(() => {}); }
function dnSpeeds() { try { return JSON.parse(localStorage.getItem(DN_SPEED_KEY) || '{}') || {}; } catch (_) { return {}; } }
/** True when the AI can use a real graphics card (GPU switch on and a hardware WebGL2 renderer). */
function dnHasGpu() {
  if (D.set && D.set.gpu === false) return false;
  const g = D.gpuInfo;
  if (!g) { if (typeof gpuRefresh === 'function' && !D.dnGpuAsked) { D.dnGpuAsked = true; gpuRefresh().then(() => { if (S.screen === 'editor') render(); }); } return null; }
  return !!(g.ok && !/swiftshader|llvmpipe|software|basic render/i.test(g.renderer || ''));
}
function dnMsPerMP(q) {
  const gpu = dnHasGpu() === true, sp = dnSpeeds(), key = g => (g ? ':gpu' : ':cpu');
  const mine = sp[q + key(gpu)], other = sp[(q === 'best' ? 'fast' : 'best') + key(gpu)];
  // Measured on a laptop RTX 3050: Fast ≈ 2.5 s/MP, Best ≈ 17 s/MP (about 7× slower: four times the work per pixel
  // in bigger tiles). Never shown slower than Best / faster than Fast.
  if (mine && other) return q === 'fast' ? Math.min(mine, other / 2) : Math.max(mine, other * 2);
  if (mine) return mine;
  if (other) return q === 'fast' ? other / 7 : other * 7;
  // Not measured on this computer yet: a typical laptop graphics card (Best on 40 MP ≈ 11 min), else the build's processor.
  if (gpu) return q === 'best' ? 17000 : 2500;
  dnLoadManifest();
  const m = dnManifest && dnManifest.models && dnManifest.models[DN_MODEL[q]], ms = m && m.native && m.native.runMs;
  return ms ? ms / (256 * 256 / 1e6) : q === 'best' ? 40000 : 13000; // the build measures one 256 px tile
}
const dnMP = () => S.fullW && S.fullH ? S.fullW * S.fullH / 1e6 : 24;
function dnTime(ms) {
  const s = ms / 1000;
  if (s < 50) return 'under a minute';
  if (s < 90) return 'about a minute';
  if (s < 3600) return 'about ' + Math.round(s / 60) + ' min';
  return 'about ' + (s / 3600).toFixed(1).replace(/\.0$/, '') + ' h';
}
const dnEstimate = q => dnTime(dnMsPerMP(q) * dnMP()); // measured speeds include the tile overlap

/** Cleans the whole photo at full size with NAFNet (q = 'best' | 'fast'), 512 px tiles with a 32 px overlap. */
async function runDenoise(q) {
  const it = itemById(S.currentId); if (!it || D.dn) return;
  const inf = await nativeAI();
  let model = DN_MODEL[q];
  if (!inf.models || !inf.models[model]) {
    if (q === 'best' && inf.models && inf.models.nafnet) { toast('AI Denoise Best is not included in this build — using Fast'); q = 'fast'; model = 'nafnet'; }
    else { toast('AI Denoise is not included in this build'); return false; }
  }
  const raw = it.raw || await isRawBlob(it.blob);
  const full = raw ? (await dnOrigDevelopRaw(it.blob, 0, 0)).img : (() => null)();
  let src = full;
  if (!src) { const b = await dnOrigBitmapOf(it.blob); src = pixelsOf(b, bmpW(b), bmpH(b)); if (b.close) b.close(); src = { w: src.width || src.w, h: src.height || src.h, data: src.data }; }
  const fixed = DN_FIXED[model] || 0, T = fixed || 512, O = fixed ? 24 : 32, step = T - O * 2, W2 = src.w, H2 = src.h;
  const tiles = []; for (let y = 0; y < H2; y += step) for (let x = 0; x < W2; x += step) tiles.push([x, y]);
  const out = new Float32Array(W2 * H2 * 3), wsum = new Float32Array(W2 * H2);
  const run = D.dn = { id: it.id, done: 0, total: tiles.length, cancel: false, q, t0: Date.now() };
  render();
  try {
    for (const [tx, ty] of tiles) {
      if (run.cancel) { toast('AI Denoise stopped'); return false; }
      const x0 = Math.max(0, tx - O), y0 = Math.max(0, ty - O), x1 = Math.min(W2, tx + step + O), y1 = Math.min(H2, ty + step + O), tw = x1 - x0, th = y1 - y0;
      // The network halves the size four times: the tile is padded (edge pixels repeated) to multiples of 16,
      // or to the model's fixed size.
      const pw = fixed || Math.ceil(tw / 16) * 16, ph = fixed || Math.ceil(th / 16) * 16, n = pw * ph;
      const t = new Float32Array(3 * n);
      for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const o = ((y0 + Math.min(y, th - 1)) * W2 + x0 + Math.min(x, tw - 1)) * 4, i = y * pw + x; t[i] = src.data[o] / 255; t[n + i] = src.data[o + 1] / 255; t[2 * n + i] = src.data[o + 2] / 255; }
      let o2 = (await nativeRun(model, [{ dims: [1, 3, ph, pw], data: t }])).outputs;
      o2 = o2[Object.keys(o2)[0]].data;
      // Every tile is checked: a broken result from the graphics card (not-a-number values, or a picture far from
      // the input) is made again on the processor; if that is wrong too, the tile keeps its original pixels.
      if (!dnTileOk(t, o2, tw, th, pw, n)) {
        let again = null;
        try { const r2 = (await nativeRun(model, [{ dims: [1, 3, ph, pw], data: t }], { gpu: false })).outputs; again = r2[Object.keys(r2)[0]].data; } catch (_) { }
        o2 = again && dnTileOk(t, again, tw, th, pw, n) ? again : t;
        run.redone = (run.redone || 0) + 1;
      }
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        // Feather the tile edges so the seams disappear (weights are normalised afterwards).
        const wgt = Math.max(1e-3, Math.min(1, (x + 1) / O, (tw - x) / O) * Math.min(1, (y + 1) / O, (th - y) / O));
        const i = y * pw + x, p = (y0 + y) * W2 + x0 + x;
        out[p * 3] += o2[i] * wgt; out[p * 3 + 1] += o2[n + i] * wgt; out[p * 3 + 2] += o2[2 * n + i] * wgt; wsum[p] += wgt;
      }
      run.done++;
      const el = document.getElementById('dnprog'); if (el) el.textContent = dnProgText(run);
    }
    const c = document.createElement('canvas'); c.width = W2; c.height = H2;
    const g = c.getContext('2d'), id2 = g.createImageData(W2, H2);
    for (let p = 0; p < W2 * H2; p++) { const k = 255 / (wsum[p] || 1); id2.data[p * 4] = out[p * 3] * k; id2.data[p * 4 + 1] = out[p * 3 + 1] * k; id2.data[p * 4 + 2] = out[p * 3 + 2] * k; id2.data[p * 4 + 3] = 255; }
    g.putImageData(id2, 0, 0);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.97));
    await dnPut(dnKey(it.id, q), blob);
    // Remember this computer's speed for the next estimate.
    // (Speed per megapixel including tile overlap; a run that had to redo tiles on the processor is not kept.)
    if (!run.redone) try { const sp = dnSpeeds(); sp[q + (dnHasGpu() === true ? ':gpu' : ':cpu')] = Math.round((Date.now() - run.t0) / (W2 * H2 / 1e6)); localStorage.setItem(DN_SPEED_KEY, JSON.stringify(sp)); } catch (_) { }
    if (run.redone) console.warn('[denoise] ' + run.redone + ' tile(s) redone on the processor');
    return q;
  } catch (e) { toast(aiErrorText(e)); return false; }
  finally { D.dn = null; render(); }
}
/** A cleaned tile is plausible: finite values and close to the input (denoising only removes small noise). */
function dnTileOk(inp, out, tw, th, pw, n) {
  if (!out || out.length < 3 * n) return false;
  let sum = 0, cnt = 0, far = 0;
  for (let y = 0; y < th; y += 2) for (let x = 0; x < tw; x += 2) {
    const i = y * pw + x;
    for (let c = 0; c < 3; c++) {
      const v = out[c * n + i];
      if (!Number.isFinite(v) || v < -0.25 || v > 1.25) return false;
      const d = Math.abs(v - inp[c * n + i]); sum += d; cnt++; if (d > 0.35) far++;
    }
  }
  return cnt === 0 || (sum / cnt < 0.08 && far / cnt < 0.02);
}
function dnProgText(run) {
  // The first tile also loads the model onto the graphics card, so the rate is measured from the second tile on.
  if (run.done === 1 && !run.t1) run.t1 = Date.now();
  const left = run.done > 1 && run.t1 ? (Date.now() - run.t1) / (run.done - 1) * (run.total - run.done) : run.done ? (Date.now() - run.t0) / run.done * (run.total - run.done) : 0;
  return 'Cleaning ' + run.done + ' of ' + run.total + (run.q === 'fast' ? ' (Fast)' : ' (Best)') + '…' + (run.done ? ' · ' + dnTime(left).replace('about ', '') + ' left' : '');
}
/** Reopens the photo so the editor uses the (un)cleaned picture, keeping the edits. */
function dnReload() { if (S.currentId == null) return; commit(); flushSave(); const id = S.currentId, mod = D.module; openItem(id).then(() => { D.module = mod; S.screen = 'editor'; render(); }); }
/** The quality shown: the photo's own choice, else Best — or Fast when this computer has no graphics card for the AI. */
function dnShownQ(d) { return d.q === 'fast' || d.q === 'best' ? d.q : d.on ? 'fast' : D.dnQ || (dnHasGpu() === false ? 'fast' : 'best'); }
async function setDenoise(o, final) {
  const cur = Object.assign({ on: false, amount: 60 }, (S.params.desk && S.params.desk.dn) || {}), next = Object.assign({}, cur, o);
  next.q = o.q || dnShownQ(cur);
  // One run at a time: developing the RAW takes a few seconds before the progress shows, and a second click in
  // that gap used to start a second run on top of the first.
  if (next.on && (o.on || o.q) && !(await dnGet(dnKey(S.currentId, next.q)))) {
    if (D.dn || D.dnBusy) return;
    D.dnBusy = { q: next.q }; render();
    let ok;
    try { ok = await runDenoise(next.q); } finally { D.dnBusy = null; render(); }
    if (!ok) return; next.q = ok;
  }
  updateParams(FDM.withDesk(S.params, 'dn', next.on ? next : null));
  if (final) { commit(); refreshEditor(); dnReload(); }
}
function denoiseRows() {
  const d = Object.assign({ on: false, amount: 60 }, (S.params.desk && S.params.desk.dn) || {}), q = dnShownQ(d), gpu = dnHasGpu();
  if (D.dn) return [h('div', { class: 'd-row', style: { gap: '8px' } }, h('span', { class: 'd-note d-amber d-grow', id: 'dnprog' }, dnProgText(D.dn)), h('button', { class: 'd-btn', onclick: () => { D.dn.cancel = true; } }, 'Stop'))];
  if (D.dnBusy) return [h('div', { class: 'd-row', style: { gap: '8px' } }, h('span', { class: 'd-note d-amber d-grow', id: 'dnprog' }, 'Preparing the full-size photo for AI Denoise (' + (D.dnBusy.q === 'fast' ? 'Fast' : 'Best') + ')…'))];
  const mp = Math.round(dnMP());
  const qNote = gpu === false && !d.q && !D.dnQ
    ? 'Fast suggested — no graphics card for the AI on this computer · Fast ' + dnEstimate('fast') + ', Best ' + dnEstimate('best') + ' for this ' + mp + ' MP photo'
    : (q === 'best' ? 'Best · NAFNet width64, the cleanest result · ' : 'Fast · NAFNet width32 · ') + dnEstimate(q) + ' for this ' + mp + ' MP photo' + (q === 'best' ? ' (Fast: ' + dnEstimate('fast') + ')' : '');
  return [switchRow('AI Denoise (RAW)', d.on ? 'Ready · ' + dnEstimate(q) + ' for a ' + mp + ' MP photo on this ' + (IS_MAC ? 'Mac' : 'PC') + ' · your original is kept' : 'Removes high-ISO noise far better than the slider. Built in (NAFNet), runs offline.', d.on, v => setDenoise({ on: v }, true)),
    h('div', { class: 'd-row', style: { gap: '10px', alignItems: 'center' } }, h('span', { class: 'd-note' }, 'Quality'),
      seg([['best', 'Best'], ['fast', 'Fast']], q, v => { D.dnQ = v; if (d.on) setDenoise({ q: v }, true); else render(); }, { label: 'AI Denoise quality' })),
    h('div', { class: 'd-note', id: 'dnqnote' }, qNote),
    d.on ? dSlider({ name: 'AI Denoise', min: 0, max: 100, step: 1, def: 60, origin: 0, fmt: v => String(Math.round(v)), get: () => Object.assign({ amount: 60 }, (S.params.desk && S.params.desk.dn) || {}).amount,
      onInput: () => {}, onSet: v => setDenoise({ amount: v }, true) }) : null];
}
