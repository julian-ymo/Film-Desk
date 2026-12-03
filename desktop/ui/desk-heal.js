/* Lumora Film desktop — Healing (Spot Removal): Heal and Clone spots on the photo (size, feather, opacity,
   list / delete), with AI Erase added by the AI stage. Spots are stored in params.desk.heal. */
'use strict';

D.healTool = 'heal';     // heal · clone · erase
D.healSel = -1;
D.healOpts = LS.get('desk.heal', { size: 30, feather: 50, opacity: 100 });
const healOpen = () => D.module === 'pro' && D.open.has('pro:heal') && D.ba === 'off';
const spotsOf = () => M.desk(S.params).heal.list;
function setSpots(list, final) {
  updateParams(M.withDesk(S.params, 'heal', list.length ? { list } : null));
  if (final) { commit(); refreshEditor(); }
}
/** Size slider 5–100 → radius as a share of the long edge. */
const sizeToR = s => 0.004 + s / 100 * 0.06;
const rToSize = r => Math.round((r - 0.004) / 0.06 * 100);
/** Finds clean texture next to the spot: the ring around each candidate that looks most like the ring around the spot. */
function pickSource(fx, fy, r) {
  const pv = S.previewImg; if (!pv) return [clamp(fx + r * 2.5, 0, 1), fy];
  const d = new Uint8Array(pv.buf), W = pv.w, H = pv.h, long = Math.max(W, H), R = r * long;
  const ring = (cx, cy) => { const out = []; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, x = Math.round(cx + Math.cos(a) * R * 1.3), y = Math.round(cy + Math.sin(a) * R * 1.3); if (x < 0 || y < 0 || x >= W || y >= H) return null; const o = (y * W + x) * 4; out.push(d[o], d[o + 1], d[o + 2]); } return out; };
  const tx = fx * W, ty = fy * H, t = ring(tx, ty);
  let best = null, bestErr = Infinity;
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2, dist = R * 2.4, cx = tx + Math.cos(a) * dist, cy = ty + Math.sin(a) * dist;
    if (cx < R || cy < R || cx > W - R || cy > H - R) continue;
    const c = ring(cx, cy); if (!c || !t) continue;
    let e = 0; for (let i = 0; i < c.length; i++) e += (c[i] - t[i]) * (c[i] - t[i]);
    if (e < bestErr) { bestErr = e; best = [cx / W, cy / H]; }
  }
  return best || [clamp(fx + r * 2.5 * long / W, 0, 1), fy];
}
D.stageClick = (fx, fy) => {
  if (!healOpen() || D.healTool === 'erase') return false;
  if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return true;
  const o = D.healOpts, r = sizeToR(o.size);
  const src = D.healTool === 'heal' ? pickSource(fx, fy, r) : [clamp(fx + r * 3, 0, 1), clamp(fy - r * 1.5, 0, 1)];
  const list = spotsOf().concat([{ t: D.healTool, x: fx, y: fy, sx: src[0], sy: src[1], r, f: o.feather, o: o.opacity }]);
  D.healSel = list.length - 1;
  setSpots(list, true);
  render();
  return true;
};
function deleteSpot(i) {
  const list = spotsOf().filter((_, k) => k !== i);
  D.healSel = Math.min(D.healSel, list.length - 1);
  setSpots(list, true); render();
}
/** Circles on the photo: where each spot is fixed, and (for the selected one) where it copies from. Drag either. */
let healSvg = null;
function placeHealOverlay() {
  const st = document.getElementById('stage');
  const on = healOpen() && st && EL.preview && EL.preview.isConnected && S.previewImg && !S.previewCrop;
  if (!on) { if (healSvg && healSvg.isConnected) healSvg.remove(); return; }
  if (!healSvg) healSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  healSvg.setAttribute('class', 'd-healov');
  if (!healSvg.isConnected) st.append(healSvg);
  const c = EL.preview, W = parseFloat(c.style.width) || c.offsetWidth, H = parseFloat(c.style.height) || c.offsetHeight, long = Math.max(W, H);
  Object.assign(healSvg.style, { left: c.style.left, top: c.style.top, width: W + 'px', height: H + 'px' });
  healSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  const list = spotsOf();
  let html = '';
  list.forEach((sp, i) => {
    const x = sp.x * W, y = sp.y * H, r = sp.r * long, sel = i === D.healSel;
    if (sel) {
      const sx = sp.sx * W, sy = sp.sy * H;
      html += `<line x1="${x}" y1="${y}" x2="${sx}" y2="${sy}" stroke="#fff" stroke-width="1" stroke-dasharray="4 3" opacity=".8"/>`;
      html += `<circle data-src="${i}" cx="${sx}" cy="${sy}" r="${r}" fill="rgba(255,255,255,.08)" stroke="#F2A33A" stroke-width="2" style="cursor:move;pointer-events:all"/>`;
    }
    html += `<circle data-spot="${i}" cx="${x}" cy="${y}" r="${r}" fill="${sel ? 'rgba(242,163,58,.12)' : 'none'}" stroke="#fff" stroke-width="2" style="cursor:move;pointer-events:all" filter="drop-shadow(0 0 1px #000)"/>`;
  });
  healSvg.innerHTML = html;
}
function bindHealDrag() {
  document.addEventListener('pointerdown', e => {
    const t = e.target;
    if (!t || !t.closest || !t.closest('.d-healov') || e.button !== 0) return;
    const isSrc = t.hasAttribute('data-src'), i = +(t.getAttribute(isSrc ? 'data-src' : 'data-spot'));
    if (isNaN(i)) return;
    e.preventDefault(); e.stopPropagation();
    D.healSel = i;
    const box = healSvg.getBoundingClientRect(), start = JSON.parse(JSON.stringify(spotsOf()));
    let moved = false;
    const move = ev => {
      const fx = clamp((ev.clientX - box.left) / box.width, 0, 1), fy = clamp((ev.clientY - box.top) / box.height, 0, 1);
      const l = JSON.parse(JSON.stringify(start)); if (!l[i]) return;
      if (isSrc) { l[i].sx = fx; l[i].sy = fy; } else { const ddx = fx - l[i].x, ddy = fy - l[i].y; l[i].x = fx; l[i].y = fy; l[i].sx = clamp(l[i].sx + ddx, 0, 1); l[i].sy = clamp(l[i].sy + ddy, 0, 1); }
      moved = true; S.dragging = true; setSpots(l); placeHealOverlay();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); S.dragging = false; if (moved) { commit(); refreshEditor(); } render(); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }, true);
}
bindHealDrag();
function healSection() {
  const list = spotsOf(), sel = list[D.healSel];
  const optSlider = (name, key, min) => dSlider({ name, min, max: 100, step: 1, def: { size: 30, feather: 50, opacity: 100 }[key], fmt: v => String(Math.round(v)),
    get: () => { const sp = spotsOf()[D.healSel]; return sp ? (key === 'size' ? rToSize(sp.r) : key === 'feather' ? sp.f : sp.o) : D.healOpts[key]; },
    onInput: v => apply(key, v, false), onSet: v => apply(key, v, true) });
  const apply = (key, v, final) => {
    D.healOpts[key] = v; LS.set('desk.heal', D.healOpts);
    const l = JSON.parse(JSON.stringify(spotsOf()));
    if (l[D.healSel]) { if (key === 'size') l[D.healSel].r = sizeToR(v); else if (key === 'feather') l[D.healSel].f = v; else l[D.healSel].o = v; setSpots(l, final); placeHealOverlay(); }
  };
  const notes = { heal: 'Click a spot on the photo — Lumora picks clean skin or sky nearby to cover it.', clone: 'Click where to fix, then drag the second circle to choose what to copy from.',
    erase: 'Brush over an object (a person, a sign, a wire) and AI fills it in. Runs offline with the built-in LaMa model.' };
  const nErase = (M.desk(S.params).heal.erase || []).length;
  return dSection({ id: 'pro:heal', title: 'Healing (Spot Removal)', summary: [list.length ? plural(list.length, 'spot', 'spots') : '', nErase ? nErase + ' AI Erase' : ''].filter(Boolean).join(' · ') || 'None', changed: list.length > 0 || nErase > 0,
    onReset: () => { D.healSel = -1; change(M.withDesk(S.params, 'heal', null)); }, onToggle: () => requestAnimationFrame(() => { placeHealOverlay(); if (typeof placeEraseOverlay === 'function') placeEraseOverlay(); }),
    body: () => [
      h('div', { class: 'd-row', style: { gap: '8px' } }, h('span', { class: 'd-muted', style: { fontSize: '12px' } }, 'Tool'),
        seg([['heal', 'Heal'], ['clone', 'Clone'], ['erase', 'AI Erase']], D.healTool, v => { D.healTool = v; render(); }, { label: 'Healing tool' })),
      D.healTool === 'erase' && typeof aiEraseBody === 'function' ? aiEraseBody() : null,
      D.healTool === 'erase' ? null : [optSlider('Size', 'size', 5), optSlider('Feather', 'feather', 0), optSlider('Opacity', 'opacity', 0)],
      list.length && D.healTool !== 'erase' ? h('div', { class: 'd-col', style: { gap: '2px' } }, list.map((sp, i) => h('div', { class: 'd-hstep' + (i === D.healSel ? ' on' : ''), style: { cursor: 'pointer' }, onclick: () => { D.healSel = i; render(); } },
        h('span', { class: 'd-mono i' }, String(i + 1)), h('span', { class: 'd-grow' }, sp.t === 'clone' ? 'Clone' : 'Heal'),
        h('button', { class: 'd-muted', 'aria-label': 'Delete spot ' + (i + 1), title: 'Delete', onclick: e => { e.stopPropagation(); deleteSpot(i); } }, '×')))) : null,
      h('div', { class: 'd-note' }, notes[D.healTool] + (list.length ? '  ·  ' + list.length + ' fixed — Delete removes the selected one.' : '')),
    ] });
}
