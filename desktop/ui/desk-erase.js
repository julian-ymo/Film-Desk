/* Lumora Film desktop — AI Erase (big-LaMa, offline): brush over an object on the photo, press Erase, and LaMa
   fills it in. The result is a small JPEG patch kept in the edits (params.desk.heal.erase), pasted in after the
   geometry and before the other edits, so it is undoable, exportable and follows later colour changes. */
'use strict';

D.erase = { photo: null, cv: null, busy: false };
const eraseOpen = () => typeof healOpen === 'function' && healOpen() && D.healTool === 'erase';
function eraseCanvas() {
  const pv = S.previewImg; if (!pv) return null;
  const E2 = D.erase;
  if (E2.photo !== S.currentId || !E2.cv || E2.cv.width !== pv.w || E2.cv.height !== pv.h) { E2.photo = S.currentId; E2.cv = document.createElement('canvas'); E2.cv.width = pv.w; E2.cv.height = pv.h; E2.painted = false; }
  return E2.cv;
}
let eraseOv = null;
function placeEraseOverlay() {
  const st = document.getElementById('stage');
  if (!eraseOpen() || !st || !EL.preview || !EL.preview.isConnected || !S.previewImg) { if (eraseOv && eraseOv.isConnected) eraseOv.remove(); return; }
  if (!eraseOv) { eraseOv = h('canvas', { class: 'd-eraseov' }); bindErasePaint(eraseOv); }
  if (!eraseOv.isConnected) st.append(eraseOv);
  const c = EL.preview;
  Object.assign(eraseOv.style, { left: c.style.left, top: c.style.top, width: c.style.width, height: c.style.height });
  drawEraseOverlay();
}
function drawEraseOverlay() {
  const m = eraseCanvas(); if (!eraseOv || !m) return;
  eraseOv.width = m.width; eraseOv.height = m.height;
  const g = eraseOv.getContext('2d');
  g.clearRect(0, 0, m.width, m.height); g.drawImage(m, 0, 0);
  g.globalCompositeOperation = 'source-in'; g.fillStyle = 'rgba(255,60,60,.55)'; g.fillRect(0, 0, m.width, m.height); g.globalCompositeOperation = 'source-over';
}
function bindErasePaint(cv) {
  let down = false, last = null;
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; };
  const dab = (p) => {
    const m = eraseCanvas(), g = m.getContext('2d'), rad = Math.max(2, D.brush.size / 100 * Math.min(m.width, m.height));
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = rad * 2;
    g.globalCompositeOperation = down === 'erase' ? 'destination-out' : 'source-over';
    if (last) { g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); }
    g.beginPath(); g.arc(p[0], p[1], rad, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
    last = p; D.erase.painted = true; drawEraseOverlay();
  };
  cv.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.stopPropagation(); down = e.altKey ? 'erase' : 'paint'; last = null; try { cv.setPointerCapture(e.pointerId); } catch (_) { } dab(at(e)); });
  cv.addEventListener('pointermove', e => { if (down) dab(at(e)); });
  cv.addEventListener('pointerup', () => { down = false; last = null; render(); });
}
function eraseClear() { const m = eraseCanvas(); if (m) { m.getContext('2d').clearRect(0, 0, m.width, m.height); D.erase.painted = false; } render(); }
async function runErase() {
  const m = eraseCanvas(); if (!m || !D.erase.painted || D.erase.busy) return;
  const inf = await nativeAI();
  if (!inf.models || !inf.models.lama) { toast('AI Erase is not included in this build'); return; }
  const W2 = m.width, H2 = m.height, md = m.getContext('2d').getImageData(0, 0, W2, H2).data;
  let x0 = W2, y0 = H2, x1 = -1, y1 = -1;
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) if (md[(y * W2 + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return;
  // A square-ish area around the brush strokes, with room for LaMa to see the surroundings.
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, side = Math.min(Math.max(W2, H2), Math.max(96, Math.round(Math.max(bw, bh) * 2.2)));
  const rw = Math.min(W2, side), rh = Math.min(H2, side);
  const rx = clamp(Math.round((x0 + x1) / 2 - rw / 2), 0, W2 - rw), ry = clamp(Math.round((y0 + y1) / 2 - rh / 2), 0, H2 - rh);
  const base = S.origImg && S.origImg.w === W2 && S.origImg.h === H2 ? S.origImg : S.previewImg;
  const S5 = 512, src = imgToCanvas({ w: base.w, h: base.h, buf: base.buf || base.data.buffer });
  const ic = document.createElement('canvas'); ic.width = S5; ic.height = S5; const ig = ic.getContext('2d'); ig.drawImage(src, rx, ry, rw, rh, 0, 0, S5, S5);
  const mc = document.createElement('canvas'); mc.width = S5; mc.height = S5; const mg = mc.getContext('2d'); mg.filter = 'blur(3px)'; mg.drawImage(m, rx, ry, rw, rh, 0, 0, S5, S5);
  const ip = ig.getImageData(0, 0, S5, S5).data, mp = mg.getImageData(0, 0, S5, S5).data, n = S5 * S5;
  const img = new Float32Array(3 * n), mask = new Float32Array(n);
  for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) img[c * n + i] = ip[i * 4 + c] / 255; mask[i] = mp[i * 4 + 3] > 8 ? 1 : 0; }
  D.erase.busy = true; render();
  toast('AI Erase is filling it in…');
  try {
    const r = await nativeRun('lama', [{ dims: [1, 3, S5, S5], data: img }, { dims: [1, 1, S5, S5], data: mask }]);
    const o = r.outputs[r.names[0]].data;
    let mx = 0; for (let i = 0; i < o.length; i += 97) mx = Math.max(mx, o[i]);
    const k = mx > 2 ? 1 : 255, out = ig.createImageData(S5, S5);
    for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) out.data[i * 4 + c] = o[c * n + i] * k; out.data[i * 4 + 3] = 255; }
    ig.putImageData(out, 0, 0);
    const p = ic.toDataURL('image/jpeg', 0.92).split(',')[1];
    // Soft mask of where to paste, at most 128 px.
    const kk = Math.min(1, 128 / Math.max(rw, rh)), bw2 = Math.max(2, Math.round(rw * kk)), bh2 = Math.max(2, Math.round(rh * kk));
    const sc = document.createElement('canvas'); sc.width = bw2; sc.height = bh2; const sg = sc.getContext('2d'); sg.filter = 'blur(1.5px)'; sg.drawImage(m, rx, ry, rw, rh, 0, 0, bw2, bh2);
    const sd = sg.getImageData(0, 0, bw2, bh2).data, bits = new Uint8Array(bw2 * bh2);
    for (let i = 0; i < bits.length; i++) bits[i] = Math.min(255, sd[i * 4 + 3] * 1.6);
    const hl = M.desk(S.params).heal, entry = { id: 'e' + Date.now().toString(36), x0: rx / W2, y0: ry / H2, x1: (rx + rw) / W2, y1: (ry + rh) / H2, p, bits: M.packBits(bits), bw: bw2, bh: bh2, g: M.geoSig(S.params) };
    D.nextHistLabel = 'AI Erase';
    change(M.withDesk(S.params, 'heal', { list: hl.list, erase: (hl.erase || []).concat([entry]) }));
    D.nextHistLabel = null;
    eraseClear();
    toast('Erased', () => undo());
  } catch (e) { toast(aiErrorText(e)); }
  finally { D.erase.busy = false; render(); }
}
function deleteErase(i) {
  const hl = M.desk(S.params).heal, er = (hl.erase || []).filter((_, k) => k !== i);
  change(M.withDesk(S.params, 'heal', hl.list.length || er.length ? (er.length ? { list: hl.list, erase: er } : { list: hl.list }) : null));
}
function aiEraseBody() {
  const er = M.desk(S.params).heal.erase || [];
  return [
    dSlider({ name: 'Brush size', min: 1, max: 30, step: 1, def: 6, origin: 1, fmt: v => Math.round(v) + '%', get: () => D.brush.size, onInput: v => { D.brush.size = v; }, onSet: v => { D.brush.size = v; } }),
    h('div', { class: 'd-row', style: { gap: '8px' } },
      h('button', { class: 'd-btn amber d-grow', disabled: !D.erase.painted || D.erase.busy, onclick: runErase }, D.erase.busy ? 'Erasing…' : 'Erase'),
      h('button', { class: 'd-btn', disabled: !D.erase.painted || D.erase.busy, onclick: eraseClear }, 'Clear')),
    er.length ? h('div', { class: 'd-col', style: { gap: '2px' } }, er.map((x, i) => {
      const stale = M.eraseStale(S.params, x), old = !x.g;
      return h('div', { class: 'd-hstep', title: stale ? 'Made before the crop, straighten or perspective changed — not shown. Erase that spot again.' : old ? 'Made with an earlier version: if a wrong-looking patch appears after cropping or straightening, delete this and erase again.' : '' },
        h('span', { class: 'd-mono i' }, String(i + 1)),
        h('span', { class: 'd-grow' + (stale ? ' d-amber' : '') }, stale ? 'AI Erase · not shown (framing changed)' : old ? 'AI Erase (earlier version)' : 'AI Erase'),
        h('button', { class: 'd-muted', 'aria-label': 'Delete AI Erase ' + (i + 1), onclick: () => deleteErase(i) }, '×'));
    })) : null,
    er.some(x => M.eraseStale(S.params, x)) ? h('div', { class: 'd-note d-amber' }, 'The crop, straighten or perspective changed after erasing, so those patches are hidden. Paint over the spot and press Erase again.') : null];
}
