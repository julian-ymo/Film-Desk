/* Lumora Film desktop — AI Denoise (NAFNet, offline): the photo is cleaned once at full size in tiles (progress,
   cancel), kept in a cache per photo, and blended with the original by Amount wherever the photo is decoded
   (editor, export, loupe). The switch and amount live in params.desk.dn. */
'use strict';

if (FDM.addDeskPart) FDM.addDeskPart('dn', { on: false, amount: 60 }, o => ({ on: o.on === true, amount: Math.max(0, Math.min(100, Number(o.amount) || 0)) }));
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
  return d && d.on && d.amount > 0 ? { it, amount: d.amount / 100 } : null;
}
// Decoding goes through these two, so the editor, export and loupe all get the cleaned photo.
const dnOrigBitmapOf = bitmapOf, dnOrigDevelopRaw = developRaw;
// eslint-disable-next-line no-global-assign
bitmapOf = async function (blob) {
  const bmp = await dnOrigBitmapOf(blob), d = blob && dnFor(blob);
  if (!d) return bmp;
  const den = await dnGet(d.it.id); if (!den) return bmp;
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
  const den = await dnGet(d.it.id); if (!den) return r;
  const db = await dnOrigBitmapOf(den), c = imgToCanvas({ w: r.img.w, h: r.img.h, buf: r.img.data.buffer }), g = c.getContext('2d');
  g.globalAlpha = d.amount; g.drawImage(db, 0, 0, r.img.w, r.img.h); if (db.close) db.close();
  const px = g.getImageData(0, 0, r.img.w, r.img.h);
  return { img: { w: r.img.w, h: r.img.h, data: px.data }, fullW: r.fullW, fullH: r.fullH };
};

D.dn = null; // { id, done, total, cancel } while running
/** Cleans the whole photo at full size with NAFNet, 512 px tiles with a 32 px overlap. */
async function runDenoise() {
  const it = itemById(S.currentId); if (!it || D.dn) return;
  const inf = await nativeAI();
  if (!inf.models || !inf.models.nafnet) { toast('AI Denoise is not included in this build'); return false; }
  const raw = it.raw || await isRawBlob(it.blob);
  const full = raw ? (await dnOrigDevelopRaw(it.blob, 0, 0)).img : (() => null)();
  let src = full;
  if (!src) { const b = await dnOrigBitmapOf(it.blob); src = pixelsOf(b, bmpW(b), bmpH(b)); if (b.close) b.close(); src = { w: src.width || src.w, h: src.height || src.h, data: src.data }; }
  const W2 = src.w, H2 = src.h, T = 512, O = 32, step = T - O * 2;
  const tiles = []; for (let y = 0; y < H2; y += step) for (let x = 0; x < W2; x += step) tiles.push([x, y]);
  const out = new Float32Array(W2 * H2 * 3), wsum = new Float32Array(W2 * H2);
  const run = D.dn = { id: it.id, done: 0, total: tiles.length, cancel: false };
  render();
  try {
    for (const [tx, ty] of tiles) {
      if (run.cancel) { toast('AI Denoise stopped'); return false; }
      const x0 = Math.max(0, tx - O), y0 = Math.max(0, ty - O), x1 = Math.min(W2, tx + step + O), y1 = Math.min(H2, ty + step + O), tw = x1 - x0, th = y1 - y0, n = tw * th;
      const t = new Float32Array(3 * n);
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) { const o = ((y0 + y) * W2 + x0 + x) * 4, i = y * tw + x; t[i] = src.data[o] / 255; t[n + i] = src.data[o + 1] / 255; t[2 * n + i] = src.data[o + 2] / 255; }
      const r = await nativeRun('nafnet', [{ dims: [1, 3, th, tw], data: t }]);
      const o2 = r.outputs[r.names[0]].data;
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
        // Feather the tile edges so the seams disappear (weights are normalised afterwards).
        const wgt = Math.max(1e-3, Math.min(1, (x + 1) / O, (tw - x) / O) * Math.min(1, (y + 1) / O, (th - y) / O));
        const i = y * tw + x, p = (y0 + y) * W2 + x0 + x;
        out[p * 3] += o2[i] * wgt; out[p * 3 + 1] += o2[n + i] * wgt; out[p * 3 + 2] += o2[2 * n + i] * wgt; wsum[p] += wgt;
      }
      run.done++;
      const el = document.getElementById('dnprog'); if (el) el.textContent = 'Cleaning ' + run.done + ' of ' + run.total + '…';
    }
    const c = document.createElement('canvas'); c.width = W2; c.height = H2;
    const g = c.getContext('2d'), id2 = g.createImageData(W2, H2);
    for (let p = 0; p < W2 * H2; p++) { const k = 255 / (wsum[p] || 1); id2.data[p * 4] = out[p * 3] * k; id2.data[p * 4 + 1] = out[p * 3 + 1] * k; id2.data[p * 4 + 2] = out[p * 3 + 2] * k; id2.data[p * 4 + 3] = 255; }
    g.putImageData(id2, 0, 0);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.97));
    await dnPut(it.id, blob);
    return true;
  } catch (e) { toast(aiErrorText(e)); return false; }
  finally { D.dn = null; render(); }
}
/** Reopens the photo so the editor uses the (un)cleaned picture, keeping the edits. */
function dnReload() { if (S.currentId == null) return; commit(); flushSave(); const id = S.currentId, mod = D.module; openItem(id).then(() => { D.module = mod; S.screen = 'editor'; render(); }); }
async function setDenoise(o, final) {
  const cur = Object.assign({ on: false, amount: 60 }, (S.params.desk && S.params.desk.dn) || {}), next = Object.assign({}, cur, o);
  if (o.on && !(await dnGet(S.currentId))) { const ok = await runDenoise(); if (!ok) return; }
  updateParams(FDM.withDesk(S.params, 'dn', next.on ? next : null));
  if (final) { commit(); refreshEditor(); dnReload(); }
}
function denoiseRows() {
  const d = Object.assign({ on: false, amount: 60 }, (S.params.desk && S.params.desk.dn) || {});
  if (D.dn) return [h('div', { class: 'd-row', style: { gap: '8px' } }, h('span', { class: 'd-note d-amber d-grow', id: 'dnprog' }, 'Cleaning ' + D.dn.done + ' of ' + D.dn.total + '…'), h('button', { class: 'd-btn', onclick: () => { D.dn.cancel = true; } }, 'Stop'))];
  return [switchRow('AI Denoise', 'Offline NAFNet · cleans the whole photo once, then blends by Amount', d.on, v => setDenoise({ on: v }, true)),
    d.on ? dSlider({ name: 'AI Denoise', min: 0, max: 100, step: 1, def: 60, origin: 0, fmt: v => String(Math.round(v)), get: () => Object.assign({ amount: 60 }, (S.params.desk && S.params.desk.dn) || {}).amount,
      onInput: () => {}, onSet: v => setDenoise({ amount: v }, true) }) : null];
}
