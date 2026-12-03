/* Lumora Film desktop — the photo viewer used by Q Menu and Pro Edit: Before/After (off → split with a
   draggable divider → full Before), zoom (click, wheel, Fit/50/100/200 %, Z), panning (drag or Space+drag)
   and a navigator while zoomed in. */
'use strict';

D.ba = 'off';            // off · split · before
D.split = 50;            // divider position in % of the photo width
D.zoom = 'fit';          // 'fit' or a scale where 1 = 100 % (one photo pixel per screen pixel)
D.pan = { x: 0.5, y: 0.5 };
D.lastZoom = 1;
let spaceDown = false;
window.addEventListener('keydown', e => { if (e.code === 'Space' && !typingIn(e.target)) { spaceDown = true; const st = document.getElementById('stage'); if (st && D.zoom !== 'fit') { st.classList.add('grab'); e.preventDefault(); } } });
window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; const st = document.getElementById('stage'); if (st) st.classList.remove('grab'); } });

/** Full-size pixels per preview pixel (previews are developed at most PREVIEW_EDGE pixels long). */
function previewScale() {
  const full = Math.max(S.fullW || 0, S.fullH || 0);
  return full > PREVIEW_EDGE ? full / PREVIEW_EDGE : 1;
}
const zoomBlocked = () => typeof maskEditing === 'function' && maskEditing();
function stageGeometry() {
  const st = document.getElementById('stage'), pv = S.previewImg;
  if (!st || !pv) return null;
  const sw = st.clientWidth, sh = st.clientHeight, pad = 20;
  const fitW = Math.max(1, Math.min(sw - pad * 2, (sh - pad * 2) * pv.w / pv.h));
  let w = fitW;
  if (D.zoom !== 'fit' && !zoomBlocked()) w = pv.w * previewScale() * D.zoom / (window.devicePixelRatio || 1);
  const hh = w * pv.h / pv.w;
  const place = (size, room, c) => size <= room ? (room - size) / 2 : clamp(room / 2 - c * size, room - size, 0);
  return { st, sw, sh, w, h: hh, fitW, left: place(w, sw, D.pan.x), top: place(hh, sh, D.pan.y), zoomed: w > fitW + 1 };
}
/** Puts the photo (and the original underneath) where it belongs for the zoom / pan / Before-After mode. */
function layoutStage() {
  const g = stageGeometry();
  if (!g || !EL.preview) return;
  const box = { left: g.left + 'px', top: g.top + 'px', width: g.w + 'px', height: g.h + 'px' };
  Object.assign(EL.preview.style, box);
  Object.assign(EL.orig.style, box);
  const showOrig = D.ba !== 'off' && !!S.origImg;
  EL.orig.style.display = showOrig ? 'block' : 'none';
  EL.orig.style.clipPath = D.ba === 'split' ? 'inset(0 ' + (100 - D.split) + '% 0 0)' : 'none';
  const div = g.st.querySelector('.d-divider');
  if (div) { div.style.display = D.ba === 'split' && S.origImg ? 'block' : 'none'; div.style.left = (g.left + g.w * D.split / 100) + 'px'; div.style.top = Math.max(0, g.top) + 'px'; div.style.height = Math.min(g.sh, g.h) + 'px'; }
  g.st.classList.toggle('zoomed', g.zoomed);
  if (typeof drawClipOverlay === 'function') drawClipOverlay();
  if (typeof placeHealOverlay === 'function') placeHealOverlay();
  if (typeof placeEraseOverlay === 'function') placeEraseOverlay();
  drawNavigator(g);
  document.querySelectorAll('.d-zoomseg button').forEach(b => b.classList.toggle('on', b.dataset.z === String(D.zoom)));
}
const zoomText = () => D.zoom === 'fit' || zoomBlocked() ? 'Fit' : Math.round(D.zoom * 100) + '%';
function setZoom(z, at) {
  if (zoomBlocked() && z !== 'fit') { toast('Zoom is off while you edit a mask'); return; }
  const g = stageGeometry();
  if (g && at && z !== 'fit') {
    // Keep the point under the mouse where it is.
    const fx = clamp((at.x - g.left) / g.w, 0, 1), fy = clamp((at.y - g.top) / g.h, 0, 1);
    D.pan = { x: fx, y: fy };
    const pv = S.previewImg, nw = pv.w * previewScale() * z / (window.devicePixelRatio || 1), nh = nw * pv.h / pv.w;
    D.pan = { x: fx - (at.x - g.sw / 2) / nw, y: fy - (at.y - g.sh / 2) / nh };
  } else if (z === 'fit') D.pan = { x: 0.5, y: 0.5 };
  if (z !== 'fit') D.lastZoom = z;
  D.zoom = z;
  layoutStage();
  if (D.onPreview) D.onPreview();
}
function zoomToggle(at) { setZoom(D.zoom === 'fit' ? (D.lastZoom || 1) : 'fit', at); }
function zoomButtons() {
  const opts = [['fit', 'Fit'], [0.5, '50%'], [1, '100%'], [2, '200%']];
  const steps = [0.25, 0.5, 1, 2, 4];
  const cur = () => { if (D.zoom !== 'fit') return D.zoom; const g = stageGeometry(); return g && S.previewImg ? g.fitW / (S.previewImg.w * previewScale() / (window.devicePixelRatio || 1)) : 0; };
  return h('div', { class: 'd-seg d-zoomseg', role: 'group', 'aria-label': 'Zoom' },
    h('button', { 'aria-label': 'Zoom out', onclick: () => { const z = cur(); const g = stageGeometry(), fz = g && S.previewImg ? g.fitW / (S.previewImg.w * previewScale() / (window.devicePixelRatio || 1)) : 0; const n = steps.slice().reverse().find(s => s < z - 1e-3); setZoom(n && n > fz ? n : 'fit'); } }, '−'),
    opts.map(([v, l]) => h('button', { class: D.zoom === v ? 'on' : '', 'data-z': String(v), onclick: () => setZoom(v) }, l)),
    h('button', { 'aria-label': 'Zoom in', onclick: () => { const z = cur(); setZoom(steps.find(s => s > z + 1e-3) || 4); } }, '+'));
}
// ------------------------------------------------------------------ Before / After
function setBA(mode) { D.ba = mode; D.before = mode === 'before'; render(); }
function cycleBA() { setBA(D.ba === 'off' ? 'split' : D.ba === 'split' ? 'before' : 'off'); }
// Key \ = full Before on/off, Y = split on/off (Lightroom keys).
function toggleBefore() { setBA(D.ba === 'before' ? 'off' : 'before'); }
function toggleSplit() { setBA(D.ba === 'split' ? 'off' : 'split'); }
const baLabel = () => ({ off: 'Before / After', split: 'Split view', before: 'Before' })[D.ba];

// ------------------------------------------------------------------ navigator
let navCv = null;
function drawNavigator(g) {
  if (!navCv || !navCv.isConnected) return;
  navCv.style.display = g.zoomed ? 'block' : 'none';
  if (!g.zoomed || !EL.preview.width) return;
  const W = 160, H = Math.round(W * g.h / g.w);
  const ctx = dprCanvas(navCv, W, H);
  ctx.drawImage(EL.preview, 0, 0, W, H);
  const x = -g.left / g.w * W, y = -g.top / g.h * H, w = g.sw / g.w * W, hh = g.sh / g.h * H;
  ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(EL.preview, x / W * EL.preview.width, y / H * EL.preview.height, w / W * EL.preview.width, hh / H * EL.preview.height, x, y, w, hh);
  ctx.strokeStyle = '#F2A33A'; ctx.lineWidth = 1.5; ctx.strokeRect(Math.max(0.75, x), Math.max(0.75, y), Math.min(W - 1.5, w), Math.min(H - 1.5, hh));
}
function bindNavigator(cv) {
  let down = false;
  const go = e => { const r = cv.getBoundingClientRect(); D.pan = { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; layoutStage(); if (D.onPreview) D.onPreview(); };
  cv.addEventListener('pointerdown', e => { down = true; try { cv.setPointerCapture(e.pointerId); } catch (_) { } go(e); e.stopPropagation(); });
  cv.addEventListener('pointermove', e => { if (down) go(e); });
  cv.addEventListener('pointerup', () => { down = false; });
}

// ------------------------------------------------------------------ the stage
function previewArea() {
  if (!EL.preview) { EL.preview = h('canvas', { class: 'pv', 'aria-label': 'Photo preview', role: 'img' }); EL.orig = h('canvas', { class: 'orig', 'aria-hidden': 'true' }); }
  if (!navCv) { navCv = h('canvas', { class: 'd-nav-cv', 'aria-label': 'Navigator' }); bindNavigator(navCv); }
  const divider = h('div', { class: 'd-divider', role: 'slider', 'aria-label': 'Before / after divider' }, h('span', null, '⇔'));
  const stage = h('div', { class: 'd-stage d-view' + (S.picker || D.pointPick || (typeof healOpen === 'function' && healOpen() && D.healTool !== 'erase') ? ' picking' : ''), id: 'stage' }, EL.preview, EL.orig, divider,
    D.ba === 'before' ? h('div', { class: 'd-flag' }, 'BEFORE') : null,
    D.ba === 'split' ? [h('div', { class: 'd-flag l' }, 'BEFORE'), h('div', { class: 'd-flag r' }, 'AFTER')] : null,
    navCv,
    h('div', { id: 'busy', style: { position: 'absolute', right: '14px', top: '12px' } }),
    S.loading || !S.previewImg ? h('div', { class: 'd-placeholder center' }, S.loading && S.currentIsRaw ? 'Developing RAW…' : 'Loading…') : null);
  // Divider drag.
  let dd = false;
  divider.addEventListener('pointerdown', e => { dd = true; try { divider.setPointerCapture(e.pointerId); } catch (_) { } e.stopPropagation(); });
  divider.addEventListener('pointermove', e => { if (!dd) return; const g = stageGeometry(), r = stage.getBoundingClientRect(); if (!g) return; D.split = clamp((e.clientX - r.left - g.left) / g.w * 100, 2, 98); layoutStage(); });
  divider.addEventListener('pointerup', () => { dd = false; });
  // Click = zoom in/out at that point · drag = pan when zoomed · picker = sample the colour.
  let down = null;
  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || (e.target !== EL.preview && e.target !== EL.orig && e.target !== stage)) return;
    down = { x: e.clientX, y: e.clientY, pan: Object.assign({}, D.pan), moved: false, id: e.pointerId, onPhoto: e.target !== stage };
    try { stage.setPointerCapture(e.pointerId); } catch (_) { }
  });
  stage.addEventListener('pointermove', e => {
    if (typeof showRgbAt === 'function') { const g = stageGeometry(), r = stage.getBoundingClientRect(); if (g) showRgbAt((e.clientX - r.left - g.left) / g.w, (e.clientY - r.top - g.top) / g.h); }
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) down.moved = true;
    const g = stageGeometry();
    if (down.moved && g && g.zoomed) { D.pan = { x: down.pan.x - dx / g.w, y: down.pan.y - dy / g.h }; stage.classList.add('panning'); layoutStage(); }
  });
  const up = e => {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; stage.classList.remove('panning');
    if (d.moved) { if (D.onPreview) D.onPreview(); return; }
    const r = stage.getBoundingClientRect(), at = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (D.stageClick) { const g = stageGeometry(); if (g && D.stageClick((at.x - g.left) / g.w, (at.y - g.top) / g.h)) return; }
    if (S.picker || D.pointPick) {
      const g = stageGeometry(); if (!g) return;
      const fx = (at.x - g.left) / g.w, fy = (at.y - g.top) / g.h;
      if (fx < 0 || fy < 0 || fx > 1 || fy > 1) return;
      if (D.pointPick) D.pointPick(fx, fy); else sampleAt(fx, fy);
      return;
    }
    if (!d.onPhoto) return;
    zoomToggle(at);
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', () => { down = null; });
  stage.addEventListener('pointerleave', () => { if (typeof showRgbAt === 'function') showRgbAt(null); });
  stage.addEventListener('wheel', e => {
    if (!S.previewImg || e.target.closest('.d-nav-cv')) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect(), at = { x: e.clientX - r.left, y: e.clientY - r.top };
    const g = stageGeometry(); if (!g) return;
    const cur = D.zoom === 'fit' ? g.fitW / (S.previewImg.w * previewScale() / (window.devicePixelRatio || 1)) : D.zoom;
    let z = clamp(cur * Math.pow(1.0018, -e.deltaY), 0.05, 4);
    if (z * (S.previewImg.w * previewScale() / (window.devicePixelRatio || 1)) <= g.fitW) return setZoom('fit');
    setZoom(Math.round(z * 1000) / 1000, at);
  }, { passive: false });
  stage.addEventListener('contextmenu', e => e.preventDefault());
  requestAnimationFrame(layoutStage);
  return stage;
}
window.addEventListener('resize', () => requestAnimationFrame(layoutStage));
