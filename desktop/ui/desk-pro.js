/* Lumora Film desktop — Pro Edit: histogram + EXIF, Crop & Straighten (on-photo frame),
   Light, Color, Color Mixer, Tone Curve (the web's curve widget), Effects, Detail.
   Perspective, Subject Perspective, Masking and Color Grading arrive in later stages. */
'use strict';

D.views.pro = () => editorView(qmLeft(), proRight());
D.onPreview = () => { drawHistogram(); placeGrid(); placeMaskOverlay(true); placeHealOverlay(); if (typeof placeEraseOverlay === 'function') placeEraseOverlay(); };

const Z8 = () => [0, 0, 0, 0, 0, 0, 0, 0];
const proUp = o => change(M.copy(S.params, o));
const anyChanged = (p, keys) => keys.some(k => JSON.stringify(p[k]) !== JSON.stringify(M.DEF[k]));
const resetKeys = keys => { const o = {}; keys.forEach(k => { o[k] = JSON.parse(JSON.stringify(M.DEF[k])); }); proUp(o); };
const toggleMode = () => deskEditorModes();

// ------------------------------------------------------------------ histogram + EXIF
let histCanvas = null;
D.histChan = 0;          // 0 RGB · 1 R · 2 G · 3 B
D.clipShow = false;      // J: show clipped highlights (red) and shadows (blue) on the photo
let clipStats = { hi: 0, lo: 0 };
function drawHistogram() {
  const cv = histCanvas;
  if (!cv || !cv.isConnected || !S.previewImg) return;
  const data = new Uint8Array(S.previewImg.buf), bins = 64, r = new Float32Array(bins), g = new Float32Array(bins), b = new Float32Array(bins), y = new Float32Array(bins);
  const n = data.length >> 2, stride = Math.max(1, Math.floor(n / 60000)) * 4;
  let hi = 0, lo = 0, cnt = 0;
  for (let i = 0; i < data.length; i += stride) {
    const R = data[i], G = data[i + 1], B = data[i + 2];
    r[R >> 2]++; g[G >> 2]++; b[B >> 2]++; y[(0.2126 * R + 0.7152 * G + 0.0722 * B) >> 2]++;
    if (R >= 254 || G >= 254 || B >= 254) hi++; if (R <= 1 && G <= 1 && B <= 1) lo++; cnt++;
  }
  clipStats = { hi: hi / Math.max(1, cnt), lo: lo / Math.max(1, cnt) };
  const sets = [[[r, 'rgba(224,57,60,.55)'], [g, 'rgba(63,191,106,.5)'], [b, 'rgba(63,111,224,.6)'], [y, 'rgba(200,200,195,.25)']], [[r, 'rgba(240,90,90,.85)']], [[g, 'rgba(90,210,120,.85)']], [[b, 'rgba(90,140,240,.9)']]][D.histChan];
  let max = 1;
  sets.forEach(([a]) => { for (let i = 1; i < bins - 1; i++) max = Math.max(max, a[i]); });
  const w = cv.clientWidth || 290, hh = cv.clientHeight || 64, ctx = dprCanvas(cv, w, hh);
  ctx.clearRect(0, 0, w, hh);
  ctx.globalCompositeOperation = 'lighter';
  sets.forEach(([a, col]) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, hh);
    for (let i = 0; i < bins; i++) ctx.lineTo(w * (i + 0.5) / bins, hh - Math.min(1, a[i] / max) * (hh - 4));
    ctx.lineTo(w, hh); ctx.closePath(); ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
  document.querySelectorAll('.d-cliptri').forEach(t => {
    const has = t.classList.contains('hi') ? clipStats.hi > 0.0005 : clipStats.lo > 0.0005;
    t.style.setProperty('--c', D.clipShow ? '#F2A33A' : has ? '#EDEDEA' : '#5A5A5E');
  });
  drawClipOverlay();
}
/** Red where any channel is pure white, blue where the photo is pure black (over the preview). */
let clipCv = null, clipFor = null;
function drawClipOverlay() {
  const st = document.getElementById('stage');
  const on = D.clipShow && st && EL.preview && EL.preview.isConnected && S.previewImg && !S.previewCrop && SCREEN_OF[D.module] === 'editor';
  if (!on) { if (clipCv && clipCv.isConnected) clipCv.remove(); return; }
  if (!clipCv) clipCv = h('canvas', { class: 'd-clipov', 'aria-hidden': 'true' });
  if (!clipCv.isConnected) st.insertBefore(clipCv, EL.orig.nextSibling);
  const pv = S.previewImg;
  if (clipFor !== pv) {
    clipFor = pv;
    clipCv.width = pv.w; clipCv.height = pv.h;
    const ctx = clipCv.getContext('2d'), out = ctx.createImageData(pv.w, pv.h), d = new Uint8Array(pv.buf), o = out.data;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      if (R >= 254 || G >= 254 || B >= 254) { o[i] = 255; o[i + 1] = 45; o[i + 2] = 45; o[i + 3] = 220; }
      else if (R <= 1 && G <= 1 && B <= 1) { o[i] = 45; o[i + 1] = 107; o[i + 2] = 255; o[i + 3] = 220; }
    }
    ctx.putImageData(out, 0, 0);
  }
  const c = EL.preview;
  Object.assign(clipCv.style, { left: c.style.left, top: c.style.top, width: c.style.width, height: c.style.height });
}
function toggleClip() { D.clipShow = !D.clipShow; drawHistogram(); if (!D.clipShow) drawClipOverlay(); }
/** The colour under the mouse (R G B 0–255) from the developed preview. */
function rgbAt(fx, fy) {
  const pv = S.previewImg; if (!pv || fx < 0 || fy < 0 || fx >= 1 || fy >= 1) return null;
  const x = Math.floor(fx * pv.w), y = Math.floor(fy * pv.h), d = new Uint8Array(pv.buf), i = (y * pv.w + x) * 4;
  return [d[i], d[i + 1], d[i + 2]];
}
function showRgbAt(fx, fy) {
  const el = document.getElementById('rgbread'), sw = document.getElementById('rgbswatch');
  if (!el) return;
  const c = fx == null ? null : rgbAt(fx, fy);
  el.textContent = c ? 'R ' + c[0] + '  G ' + c[1] + '  B ' + c[2] : 'R –  G –  B –';
  el.style.color = c ? 'var(--d-text)' : 'var(--d-muted)';
  if (sw) { sw.style.display = c ? 'block' : 'none'; if (c) sw.style.background = 'rgb(' + c.join(',') + ')'; }
}
const exifCache = new Map();
async function loadExif(id) {
  if (exifCache.has(id)) return exifCache.get(id);
  exifCache.set(id, null);
  const it = itemById(id);
  if (!it || !it.blob) return null;
  let info = null;
  try {
    const buf = await (it.raw ? it.blob : it.blob.slice(0, 512 * 1024)).arrayBuffer();
    const ex = F.readExif(buf);
    if (ex) {
      const e = ex.exif, rat = v => Array.isArray(v) && Array.isArray(v[0]) ? v[0][0] / (v[0][1] || 1) : Array.isArray(v) ? v[0] / (v[1] || 1) : v;
      const iso = e[0x8827] ? (Array.isArray(e[0x8827].val) ? e[0x8827].val[0] : e[0x8827].val) : null;
      const focal = e[0x920A] ? rat(e[0x920A].val) : null, fnum = e[0x829D] ? rat(e[0x829D].val) : null, t = e[0x829A] ? rat(e[0x829A].val) : null;
      info = {
        iso: iso ? 'ISO ' + iso : '–', focal: focal ? Math.round(focal) + ' mm' : '–', f: fnum ? 'f/' + (Math.round(fnum * 10) / 10) : '–',
        t: t ? (t >= 1 ? (Math.round(t * 10) / 10) + 's' : '1/' + Math.round(1 / t)) : '–',
        camera: ex.ifd0[0x0110] ? ex.ifd0[0x0110].val : '',
      };
    }
  } catch (_) { }
  exifCache.set(id, info);
  if (id === S.currentId && D.module === 'pro') render();
  return info;
}

// ------------------------------------------------------------------ right panel
function proRight() {
  const p = S.params;
  histCanvas = h('canvas', { class: 'd-hist', 'aria-label': 'Histogram' });
  const histBox = h('div', { class: 'd-histbox' }, histCanvas,
    h('button', { class: 'd-cliptri lo', 'aria-label': 'Show shadow clipping', title: 'Show pure-black areas (J)', onclick: toggleClip }),
    h('button', { class: 'd-cliptri hi', 'aria-label': 'Show highlight clipping', title: 'Show pure-white areas (J)', onclick: toggleClip }));
  const chanRow = h('div', { class: 'd-row', style: { gap: '6px', padding: '0 16px 6px', flex: 'none' } },
    h('div', { class: 'd-seg d-chanseg' }, ['RGB', 'R', 'G', 'B'].map((t, i) => h('button', { class: (D.histChan === i ? 'on ' : '') + 'd-mono', onclick: () => { D.histChan = i; render(); } }, t))),
    h('span', { class: 'd-mono d-grow', id: 'rgbread', style: { textAlign: 'right', fontSize: '11px', color: 'var(--d-muted)' } }, 'R –  G –  B –'),
    h('span', { id: 'rgbswatch', style: { width: '14px', height: '14px', borderRadius: '3px', border: '1px solid #3A3A3E', display: 'none' } }));
  requestAnimationFrame(drawHistogram);
  const ex = exifCache.get(S.currentId);
  if (!exifCache.has(S.currentId)) loadExif(S.currentId);
  const exif = h('div', { class: 'd-exif', title: ex && ex.camera ? ex.camera : '' }, ex ? [ex.iso, ex.focal, ex.f, ex.t].map(t => h('span', null, t)) : h('span', null, S.fullW ? S.fullW + ' × ' + S.fullH : ''));
  const soon = (id, title, text) => dSection({ id, title, summary: 'Coming soon', body: () => [h('div', { class: 'd-soon' }, text)] });
  const L = ['exposureThirds', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'];
  const CO = ['temp', 'tint', 'vibrance', 'saturation'];
  const HSL = ['hslHue', 'hslSat', 'hslLum'];
  const EF = ['glow', 'glowStyle', 'glowThreshold', 'glowSize', 'glowWarmth', 'vignette', 'grain', 'fade'];
  const DT = ['sharpness', 'noiseReduction', 'clarity'];
  const fx = M.desk(p).fx;
  const sections = [
    cropSection(),
    perspSection(),
    subjSection(),
    maskSection(),
    healSection(),
    lensSection(),
    dSection({ id: 'pro:light', title: 'Light', summary: proSummary(p, L), changed: anyChanged(p, L), onReset: () => resetKeys(L),
      body: () => [
        h('div', { class: 'd-row', style: { gap: '6px' } }, h('div', { class: 'd-grow' }),
          h('button', { class: 'd-btn', onclick: autoTone, title: 'Set exposure, whites and blacks from this photo (' + MOD_KEY + 'U)' }, '✦ Auto'),
          h('button', { class: 'd-btn', onclick: autoWB, title: 'Neutral white balance from this photo (' + MOD_KEY + 'Shift+U)' }, 'Auto WB')),
        paramSlider('Exposure', 'exposureThirds', -9, 9, { fmt: thirds }),
        proSlider('Contrast', 'contrast'), proSlider('Highlights', 'highlights'), proSlider('Shadows', 'shadows'),
        proSlider('Whites', 'whites'), proSlider('Blacks', 'blacks')] }),
    dSection({ id: 'pro:color', title: 'Color', summary: proSummary(p, CO), changed: anyChanged(p, CO), onReset: () => resetKeys(CO),
      body: () => [
        proSlider('Temp', 'temp', { trackBg: 'linear-gradient(90deg, #4C7DFF, #8E8E8A 50%, #FFC24C)' }),
        proSlider('Tint', 'tint', { trackBg: 'linear-gradient(90deg, #4CC46A, #8E8E8A 50%, #D85BD1)' }),
        proSlider('Vibrance', 'vibrance'), proSlider('Saturation', 'saturation')] }),
    hslSection(HSL),
    curveSection(),
    gradeSection(),
    dSection({ id: 'pro:effects', title: 'Effects', summary: proSummary(p, ['glow', 'vignette', 'fade']) + (fx.grain ? ' · Grain ' + fx.grain : p.grain ? ' · Grain ' + M.GRAIN_SHORT[p.grain] : '') + (fx.hal ? ' · Halation ' + fx.hal : '') + (fx.leak !== 'off' ? ' · Leak' : '') + (fx.dust ? ' · Dust' : ''),
      changed: anyChanged(p, EF) || !!(p.desk && p.desk.fx), onReset: () => { const o = {}; EF.forEach(k => { o[k] = JSON.parse(JSON.stringify(M.DEF[k])); }); change(M.withDesk(M.copy(S.params, o), 'fx', null)); },
      body: () => [
        h('div', { class: 'd-sub d-muted' }, 'Glow'),
        seg(M.GLOW_STYLES.map((l, i) => [i, l]), p.glowStyle, v => proUp({ glowStyle: v })),
        h('div', { class: 'd-note' }, ['Soft bloom around bright areas.', 'Red-orange glow around highlights, like CineStill film.', 'Soft haze over the whole photo, like a mist filter.'][p.glowStyle]),
        proSlider('Amount', 'glow', { min: 0, max: 100 }),
        M.GLOW_SLIDERS.map(s => proSlider(s.label, s.key, { min: s.min, max: s.max, def: M.DEF[s.key], origin: M.DEF[s.key], fmt: v => String(Math.round(v)) })),
        fxSlider('Halation', 'hal', 0),
        h('div', { class: 'd-hr' }),
        proSlider('Vignette', 'vignette'),
        proSlider('Fade', 'fade', { min: 0, max: 100 }),
        h('div', { class: 'd-hr' }),
        fxSlider('Grain', 'grain', 0), fxSlider('Grain size', 'gsize', 25), fxSlider('Roughness', 'grough', 50),
        !fx.grain && p.grain ? h('div', { class: 'd-note' }, 'Phone grain: ' + M.GRAIN_OPTIONS[p.grain] + ' — moving Grain replaces it.') : null,
        h('div', { class: 'd-hr' }),
        h('div', { class: 'd-sub d-muted' }, 'Light leak'),
        seg(M.LEAK_STYLES, fx.leak, v => setFx({ leak: v }, true), { label: 'Light leak style' }),
        fx.leak !== 'off' ? fxSlider('Amount', 'leakAmt', 50) : null,
        fxSlider('Dust & scratches', 'dust', 0)] }),
    dSection({ id: 'pro:detail', title: 'Detail', summary: 'Sharp ' + M.signed(p.sharpness) + ' · NR ' + M.signed(p.noiseReduction) + ' · Clarity ' + M.signed(p.clarity) + (M.desk(p).tex.amount ? ' · Texture ' + signedInt(M.desk(p).tex.amount) : ''),
      changed: anyChanged(p, DT) || !!M.desk(p).tex.amount, onReset: () => { const o = {}; DT.forEach(k => { o[k] = M.DEF[k]; }); change(M.withDesk(M.copy(S.params, o), 'tex', null)); },
      body: () => [paramSlider('Sharpening', 'sharpness', -4, 4), paramSlider('Noise reduction', 'noiseReduction', -4, 4), paramSlider('Clarity', 'clarity', -5, 5),
        dSlider({ name: 'Texture', min: -100, max: 100, step: 1, def: 0, get: () => M.desk(S.params).tex.amount,
          onInput: v => updateParams(M.withDesk(S.params, 'tex', { amount: v })), onSet: v => { updateParams(M.withDesk(S.params, 'tex', { amount: v })); commit(); refreshEditor(); } }),
        h('div', { class: 'd-hr' }), typeof denoiseRows === 'function' ? denoiseRows() : null] }),
  ];
  const tabs = h('div', { class: 'd-protabs' }, seg([['adjust', 'Adjust'], ['history', 'History & Snapshots']], D.proTab || 'adjust', v => { D.proTab = v; render(); }, { label: 'Panel' }));
  return h('div', { class: 'd-right' }, histBox, chanRow, exif, tabs,
    D.proTab === 'history' ? h('div', { class: 'd-scroll d-col', style: { flex: '1' }, 'data-keep': 'prohist' }, historyTab())
      : h('div', { class: 'd-scroll d-col', style: { flex: '1' }, 'data-keep': 'proright' }, sections, h('div', { class: 'd-sec' })));
}
/** Desktop effects (params.desk.fx). Grain also sets the nearest phone grain so the Android app shows grain too. */
function setFx(o, final) {
  const fx = Object.assign({}, M.desk(S.params).fx, o);
  let p = M.withDesk(S.params, 'fx', fx);
  if ('grain' in o || 'gsize' in o) p = M.copy(p, { grain: M.classicGrainOf(fx) || (fx.grain ? 1 : 0) });
  updateParams(p);
  if (final) { commit(); refreshEditor(); }
}
function fxSlider(name, key, def) {
  return dSlider({ name, min: 0, max: 100, step: 1, def, fmt: v => String(Math.round(v)), get: () => M.desk(S.params).fx[key], onInput: v => setFx({ [key]: v }), onSet: v => setFx({ [key]: v }, true) });
}
/** −100…+100 slider for a Pro field (shows the plain number). */
function proSlider(name, key, o = {}) {
  const def = o.def != null ? o.def : M.DEF[key];
  return paramSlider(name, key, o.min != null ? o.min : -100, o.max != null ? o.max : 100,
    Object.assign({ def, fmt: v => (o.min === 0 ? String(Math.round(v)) : signedInt(Math.round(v))) }, o));
}
function proSummary(p, keys) {
  const names = { exposureThirds: 'Exp', contrast: 'Con', highlights: 'Hi', shadows: 'Sh', whites: 'Wh', blacks: 'Bl', temp: 'Temp', tint: 'Tint', vibrance: 'Vib', saturation: 'Sat', glow: 'Glow', vignette: 'Vig', fade: 'Fade' };
  const ch = keys.filter(k => p[k] !== M.DEF[k] && names[k]).map(k => names[k] + ' ' + (k === 'exposureThirds' ? thirds(p[k]) : signedInt(p[k])));
  return ch.length ? ch.join(' · ') : 'No changes';
}
/** Auto: exposure from the middle grey of the original, whites and blacks from its ends. */
/** Auto white balance: grey-world on the mid-tones of the original, turned into Temp / Tint. */
function autoWB() {
  const img = S.origImg || S.previewImg;
  if (!img) return;
  const data = new Uint8Array(img.buf || img.data.buffer), lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  let R = 0, G = 0, B = 0, n = 0;
  const stride = Math.max(1, Math.floor((data.length >> 2) / 80000)) * 4;
  for (let i = 0; i < data.length; i += stride) {
    const r = data[i], g = data[i + 1], b = data[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 245 || mx < 20 || mx - mn > 120) continue; // skip clipped, very dark and very colourful pixels
    R += lin(r); G += lin(g); B += lin(b); n++;
  }
  if (n < 50) { toast('Not enough neutral areas for Auto WB'); return; }
  const t = clamp((B - R) / (0.3 * (R + B)), -1, 1);
  const r2 = R * (1 + 0.3 * t), b2 = B * (1 - 0.3 * t);
  const tn = clamp((1 - (r2 + b2) / 2 / G) / 0.2, -1, 1);
  proUp({ temp: Math.round(t * 100), tint: Math.round(tn * 100) });
  toast('Auto white balance: Temp ' + signedInt(Math.round(t * 100)) + ' · Tint ' + signedInt(Math.round(tn * 100)), () => undo());
}
function autoTone() {
  const img = S.origImg || S.previewImg;
  if (!img) return;
  const data = new Uint8Array(img.buf || img.data.buffer), hist = new Uint32Array(256);
  let n = 0;
  const stride = Math.max(1, Math.floor((data.length >> 2) / 80000)) * 4;
  for (let i = 0; i < data.length; i += stride) { hist[Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])]++; n++; }
  const pct = q => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= q * n) return i / 255; } return 1; };
  const lo = pct(0.005), mid = pct(0.5), hi = pct(0.995), bright = pct(0.98);
  // Middle grey towards 0.42, but never so far that the bright parts clip: a dark stage with a lit model (low key)
  // used to get +2 EV and a blown-out white dress. Brightening is capped where the 98th percentile reaches ~0.93.
  const evMid = Math.log2(0.42 / Math.max(0.02, mid)), evCap = Math.log2(0.93 / Math.max(0.05, bright));
  const evStops = evMid > 0 ? Math.max(0, Math.min(evMid, evCap)) : evMid;
  const ev = clamp(Math.round(evStops * 3), -6, 6), gain = Math.pow(2, ev / 3);
  // Whites and blacks from the ends as they will be after the exposure change; highlights pulled back a little when
  // the exposure goes up, so the brightest detail is kept.
  const hi2 = Math.min(1, hi * gain), lo2 = Math.min(1, lo * gain);
  proUp({ exposureThirds: ev, highlights: ev > 0 ? clamp(-Math.round(ev * 8), -40, 0) : 0, whites: clamp(Math.round((0.97 - hi2) * 150), -60, 60), blacks: clamp(Math.round((0.03 - lo2) * 150), -60, 60) });
  toast('Auto tone applied', () => undo());
}

// ------------------------------------------------------------------ crop
/** Crop ratios offered (mockup order): engine ratios by index, desktop-only ones by name. */
const CROP_CHOICES = [[8, 'Free'], [0, 'Orig'], [1, '1:1'], [2, '4:5'], [3, '3:2'], [5, '16:9'], ['6x7', '6×7'], ['6x45', '6×4.5'], [7, '65:24']];
const cropChoiceOf = p => (p.aspect === M.ASPECT_FREE && M.desk(p).crop.ratio) || p.aspect;
function cropChoiceLabel(v, l, p) {
  if (cropChoiceOf(p) !== v || !p.aspectFlip) return l;
  if (typeof v === 'number') return M.ratioLabel(v, true);
  const m = l.split('×'); return m.length === 2 ? m[1] + '×' + m[0] : l;
}
function setCropChoice(v) {
  if (typeof v === 'number') {
    if (M.desk(S.params).crop.ratio) {
      const p0 = M.withDesk(M.copy(S.params, { aspect: M.ASPECT_FREE, aspectFlip: false }), 'crop', null);
      if (v === M.ASPECT_FREE) return change(p0);
      updateParams(p0);
    }
    return setCropRatio(v);
  }
  const sz = cropBaseSize(); if (!sz) return;
  const [w, hh] = sz, p = S.params, cur = M.cropRect(p, w, hh);
  let next = M.withDesk(M.copy(p, { aspect: M.ASPECT_FREE, aspectFlip: false }), 'crop', { ratio: v });
  const ratio = M.lockRatio(next, w, hh);
  next = M.withCropRect(next, M.centeredRect(ratio * hh / w, (cur[0] + cur[2]) / 2, (cur[1] + cur[3]) / 2));
  change(next);
}
// W/H swap for the desktop-only ratios flips them like the built-in ones.
// eslint-disable-next-line no-global-assign
swapCropRatio = (function (orig) {
  return function () {
    if (!M.desk(S.params).crop.ratio) return orig();
    const sz = cropBaseSize(); if (!sz) return;
    const [w, hh] = sz, p = S.params, cur = M.cropRect(p, w, hh);
    const next = M.copy(p, { aspectFlip: !p.aspectFlip }), ratio = M.lockRatio(next, w, hh);
    change(M.withCropRect(next, M.centeredRect(ratio * hh / w, (cur[0] + cur[2]) / 2, (cur[1] + cur[3]) / 2)));
  };
})(swapCropRatio);
function cropSection() {
  const p = S.params;
  // Only crop, straighten, rotate and flip count here: masks and perspective travel with the geometry too, but a
  // new mask used to make this section say "Free".
  const own = M.withDesk(M.withDesk(M.withDesk(p, 'masks', null), 'subj', null), 'persp', null);
  const changed = !M.equals(M.withGeometryOf(own, M.DEF), own);
  return dSection({ id: 'pro:crop', title: 'Crop & Straighten', onToggle: toggleMode,
    summary: changed ? cropChoiceLabel(cropChoiceOf(p), (CROP_CHOICES.find(c => c[0] === cropChoiceOf(p)) || [, M.ratioLabel(p.aspect, p.aspectFlip)])[1], p) + (Math.abs(p.straighten) > 0.05 ? ' · ' + signedDeg(p.straighten) : '') + (p.rotation ? ' · ' + p.rotation + '°' : '') + (p.flipH ? ' · flipped' : '') : 'Original',
    changed, onReset: resetCrop,
    body: () => {
      const deg = h('span', { class: 'd-mono', style: { fontSize: '12px' } });
      const degUpd = () => { deg.textContent = signedDeg(S.params.straighten); deg.style.color = Math.abs(S.params.straighten) > 0.05 ? 'var(--d-amber)' : 'var(--d-muted)'; };
      degUpd(); live(degUpd);
      return [
        h('div', { class: 'd-sub d-muted' }, 'Aspect ratio'),
        pills(CROP_CHOICES.map(([v, l]) => [v, cropChoiceLabel(v, l, p)]), cropChoiceOf(p), v => setCropChoice(v)),
        h('div', { class: 'd-row' }, h('div', { class: 'd-sub d-muted d-grow' }, 'Straighten'), deg),
        h('div', { style: { height: '40px' } }, straightenRuler()),
        h('div', { class: 'd-row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'd-btn', onclick: () => change(M.copy(S.params, { straighten: 0 })), title: 'Back to 0°' }, 'Level'),
          h('button', { class: 'd-btn', onclick: () => rotateCrop(false) }, '⟲ 90°'),
          h('button', { class: 'd-btn', onclick: () => rotateCrop(true) }, '⟳ 90°'),
          h('button', { class: 'd-btn' + (p.flipH ? ' amber' : ''), onclick: flipCrop }, 'Flip'),
          h('button', { class: 'd-btn', onclick: swapCropRatio, title: 'Swap width and height' }, 'W/H')),
        h('div', { class: 'd-sub d-muted' }, 'Guide'),
        pills([['Thirds', 'Thirds'], ['Golden', 'Golden'], ['Diagonal', 'Diagonal'], ['Grid', 'Grid'], ['Off', 'None']], S.cropGuide, id => pickGuide(id)),
        h('div', { class: 'd-note' }, 'Drag the frame or its corners on the photo · scroll to zoom · close this section to see the result.'),
      ];
    } });
}

// ------------------------------------------------------------------ color mixer
D.hslBand = 0;
D.hslMode = 'mixer';   // mixer · point
D.pointSel = 0;
const pointsOf = () => M.desk(S.params).point.list;
function setPoints(list, final) {
  updateParams(M.withDesk(S.params, 'point', list.length ? { list } : null));
  if (final) { commit(); refreshEditor(); }
}
function startPointPick() {
  if (D.pointPick) { D.pointPick = null; render(); return; }
  D.pointPick = (fx, fy) => {
    const c = rgbAt(fx, fy);
    D.pointPick = null;
    if (!c) return render();
    const list = pointsOf().concat([{ c, dh: 0, ds: 0, dl: 0, range: 50 }]).slice(-8);
    D.pointSel = list.length - 1;
    setPoints(list, true); render();
  };
  render();
  toast('Click a colour in the photo');
}
function hslSection(keys) {
  const p = S.params, b = D.hslBand;
  const edited = i => p.hslHue[i] || p.hslSat[i] || p.hslLum[i];
  const setList = (key, v, final) => {
    const l = S.params[key].slice(); l[D.hslBand] = v;
    updateParams(M.copy(S.params, { [key]: l }));
    if (final) { commit(); refreshEditor(); }
  };
  const row = (name, key) => dSlider({ name, min: -100, max: 100, step: 1, def: 0, get: () => S.params[key][D.hslBand], onInput: v => setList(key, v), onSet: v => setList(key, v, true) });
  const pts = pointsOf();
  const prow = (name, key, def) => dSlider({ name, min: key === 'range' ? 0 : -100, max: 100, step: 1, def, fmt: key === 'range' ? v => String(Math.round(v)) : undefined,
    get: () => { const l = pointsOf(); return l[D.pointSel] ? l[D.pointSel][key] : def; },
    onInput: v => { const l = JSON.parse(JSON.stringify(pointsOf())); if (!l[D.pointSel]) return; l[D.pointSel][key] = v; setPoints(l); },
    onSet: v => { const l = JSON.parse(JSON.stringify(pointsOf())); if (!l[D.pointSel]) return; l[D.pointSel][key] = v; setPoints(l, true); } });
  const sel = pts[Math.min(D.pointSel, pts.length - 1)];
  if (pts.length && D.pointSel >= pts.length) D.pointSel = pts.length - 1;
  const pointBody = () => [
    h('div', { class: 'd-row', style: { gap: '8px', flexWrap: 'wrap' } },
      h('button', { class: 'd-btn' + (D.pointPick ? ' amber' : ''), onclick: startPointPick, title: 'Pick a colour from the photo' }, '⌖ ' + (D.pointPick ? 'Click the photo…' : 'Pick colour')),
      pts.map((x, i) => h('button', { class: 'd-pt' + (i === D.pointSel ? ' on' : ''), style: { background: 'rgb(' + x.c.join(',') + ')' }, 'aria-label': 'Point colour ' + (i + 1), onclick: () => { D.pointSel = i; render(); } }))),
    sel ? [prow('Hue', 'dh', 0), prow('Saturation', 'ds', 0), prow('Luminance', 'dl', 0), prow('Range', 'range', 50),
      h('button', { class: 'd-amber', style: { fontSize: '12px', alignSelf: 'flex-start' }, onclick: () => { const l = pointsOf().filter((_, i) => i !== D.pointSel); D.pointSel = Math.max(0, D.pointSel - 1); setPoints(l, true); render(); } }, 'Delete this colour')]
      : h('div', { class: 'd-note' }, 'Pick a colour in the photo, then shift its hue, saturation and brightness. Range sets how similar a colour must be to change.')];
  return dSection({ id: 'pro:hsl', title: 'Color Mixer', summary: [M.HSL_NAMES.filter((_, i) => edited(i)).join(', '), pts.length ? plural(pts.length, 'point colour', 'point colours') : ''].filter(Boolean).join(' · ') || 'No changes',
    changed: anyChanged(p, keys) || pts.length > 0,
    onReset: () => change(M.withDesk(M.copy(S.params, { hslHue: Z8(), hslSat: Z8(), hslLum: Z8() }), 'point', null)),
    body: () => [
      seg([['mixer', 'Mixer'], ['point', 'Point Color']], D.hslMode, v => { D.hslMode = v; if (v !== 'point') D.pointPick = null; render(); }, { label: 'Color Mixer mode' }),
      D.hslMode === 'point' ? pointBody() : [
        h('div', { class: 'd-dots', role: 'radiogroup', 'aria-label': 'Colour' }, M.HSL_SWATCHES.map((c, i) =>
          h('button', { class: b === i ? 'on' : '', role: 'radio', 'aria-checked': String(b === i), title: M.HSL_NAMES[i] + (edited(i) ? ' (changed)' : ''), style: { background: c, outline: edited(i) && b !== i ? '2px solid var(--d-amber)' : null, outlineOffset: '2px' },
            onclick: () => { D.hslBand = i; render(); } }))),
        h('div', { class: 'd-sub' }, M.HSL_NAMES[b]),
        row('Hue', 'hslHue'), row('Saturation', 'hslSat'), row('Luminance', 'hslLum')]] });
}

// ------------------------------------------------------------------ tone curve (the web editor's widget)
function curveSection() {
  const p = S.params;
  const changed = M.hasCurves(p) || M.hasSoftClip(p) || p.curveMix.some(v => v !== 100);
  return dSection({ id: 'pro:curve', title: 'Tone Curve', onToggle: toggleMode, summary: changed ? 'Edited' : 'Linear', changed,
    onReset: () => change(M.resetCurves(S.params)),
    body: () => {
      if (!S.curveMode) return [h('div', { class: 'd-note' }, 'Close Crop & Straighten to edit the curve.')];
      const box = h('div', { class: 'd-curve', style: { height: '230px', display: 'flex', margin: '0 -8px' } }, graph());
      requestAnimationFrame(drawGraph);
      return [box, h('div', { class: 'd-curvewrap', style: { margin: '0 -12px' } }, editSection(), softClipSection()),
        h('div', { class: 'd-note' }, 'Click the graph to add a point · drag to move · double-click a point to delete')];
    } });
}

// ------------------------------------------------------------------ perspective
const perspOf = () => M.desk(S.params).persp;
const withPersp = o => M.withDesk(S.params, 'persp', Object.assign(perspOf(), o));
function perspSet(o, final) {
  updateParams(withPersp(o));
  if (final) { S.origKey = null; commit(); refreshEditor(); }
}
function perspSlider(name, key, min, max, def, fmt, step) {
  return dSlider({ name, min, max, step: step || 1, def, origin: def, fmt: fmt || (v => signedInt(Math.round(v))), get: () => perspOf()[key],
    onInput: v => perspSet({ [key]: v }), onSet: v => perspSet({ [key]: v }, true) });
}
let uprightSeq = 0;
function runUpright(mode) {
  if (!hasImage()) return;
  if (mode === 'off') { perspSet({ upright: 'off', ur: 0, uv: 0, uh: 0 }, true); return; }
  if (mode === 'subject') return uprightSubject();
  D.uprightBusy = mode;
  W.main.postMessage({ type: 'upright', seq: ++uprightSeq, mode, rotation: S.params.rotation, flipH: S.params.flipH });
  render();
}
function onUpright(m) {
  if (m.seq !== uprightSeq) return;
  D.uprightBusy = null;
  const r = m.result || {};
  if (!r.found) { render(); toast(m.mode === 'subject' ? 'No clear straight lines on the subject — try Auto or Vertical' : 'No clear straight lines found in this photo'); return; }
  perspSet({ upright: m.mode, ur: r.r, uv: r.v, uh: r.h }, true);
}
function perspSection() {
  const p = S.params, s = perspOf(), active = M.perspActive(p);
  const label = (M.UPRIGHT_MODES.find(m => m[0] === s.upright) || [0, 'Off'])[1];
  const summary = active ? (s.upright !== 'off' ? 'Upright ' + label : 'Manual') + (s.v || s.h ? ' · V ' + signedInt(s.v) + ' H ' + signedInt(s.h) : '') : 'Off';
  return dSection({ id: 'pro:persp', title: 'Perspective', summary, changed: active,
    onReset: () => { S.origKey = null; change(M.withDesk(S.params, 'persp', null)); },
    body: () => [
      h('div', { class: 'd-sub d-muted' }, 'Upright'),
      pills(M.UPRIGHT_MODES, D.uprightBusy || s.upright, runUpright),
      D.uprightBusy ? h('div', { class: 'd-note d-amber' }, 'Looking for straight lines…')
        : s.upright !== 'off' ? h('div', { class: 'd-note' }, 'Found: rotate ' + signedDeg(s.ur) + ' · vertical ' + signedDeg(s.uv) + ' · horizontal ' + signedDeg(s.uh) + '. The sliders adjust on top.') 
        : h('div', { class: 'd-note' }, 'Auto balances level and perspective · Level straightens · Vertical fixes leaning buildings · Full does both directions · Subject uses the lines of the main subject only (AI).'),
      perspSlider('Vertical', 'v', -100, 100, 0), perspSlider('Horizontal', 'h', -100, 100, 0),
      perspSlider('Rotate', 'rot', -100, 100, 0, v => (v / 10).toFixed(1) + '°'),
      perspSlider('Aspect', 'aspect', -100, 100, 0), perspSlider('Scale', 'scale', 50, 150, 100, v => Math.round(v) + '%'),
      perspSlider('Offset X', 'x', -100, 100, 0), perspSlider('Offset Y', 'y', -100, 100, 0),
      h('div', { class: 'd-row', style: { gap: '16px' } },
        tick('Constrain crop', s.constrain, v => perspSet({ constrain: v }, true)),
        tick('Grid', !!D.perspGrid, v => { D.perspGrid = v; render(); })),
    ] });
}
/** A 10×10 grid over the photo while Grid is on (and Perspective is open). */
function placeGrid() {
  const st = document.getElementById('stage');
  if (!st) return;
  let g = st.querySelector('.d-grid-ov');
  const on = D.perspGrid && D.module === 'pro' && D.open.has('pro:persp') && EL.preview && EL.preview.isConnected;
  if (!on) { if (g) g.remove(); return; }
  if (!g) { g = h('div', { class: 'd-grid-ov' }); st.append(g); }
  const c = EL.preview;
  Object.assign(g.style, { left: c.offsetLeft + 'px', top: c.offsetTop + 'px', width: c.offsetWidth + 'px', height: c.offsetHeight + 'px' });
}

// ------------------------------------------------------------------ colour grading
const gradeOf = () => M.desk(S.params).grade;
function gradeSet(o, final) {
  updateParams(M.withDesk(S.params, 'grade', Object.assign(gradeOf(), o)));
  if (final) { commit(); refreshEditor(); }
}
const hueName = hue => ['Red', 'Orange', 'Yellow', 'Lime', 'Green', 'Teal', 'Cyan', 'Azure', 'Blue', 'Violet', 'Magenta', 'Pink'][Math.round(((hue % 360) + 360) % 360 / 30) % 12];
function gradeWheel(label, key) {
  const SIZE = 84, R = SIZE / 2;
  const dot = h('div', { class: 'dot' }), val = h('div', { class: 'd-mono d-muted', style: { fontSize: '10px', textAlign: 'center' } });
  const place = () => {
    const [hue, sat] = gradeOf()[key], a = hue * Math.PI / 180, r = sat / 100 * (R - 4);
    dot.style.left = (R + Math.cos(a) * r) + 'px'; dot.style.top = (R + Math.sin(a) * r) + 'px';
    val.textContent = sat ? hueName(hue) + ' ' + Math.round(sat) : '—';
    val.style.color = sat ? 'var(--d-amber)' : '';
  };
  const disc = h('div', { class: 'w', role: 'application', tabindex: 0, 'aria-label': label + ' colour: click or drag to choose, double-click to reset', style: { width: SIZE + 'px', height: SIZE + 'px' } }, dot);
  const at = e => {
    const rc = disc.getBoundingClientRect(), dx = e.clientX - rc.left - R, dy = e.clientY - rc.top - R;
    const hue = Math.round(((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360), sat = Math.round(clamp(Math.hypot(dx, dy) / (R - 4), 0, 1) * 100);
    return [hue, sat];
  };
  let down = false;
  disc.addEventListener('pointerdown', e => { if (e.button !== 0) return; down = true; S.dragging = true; try { disc.setPointerCapture(e.pointerId); } catch (_) { } gradeSet({ [key]: at(e) }); place(); });
  disc.addEventListener('pointermove', e => { if (down) { gradeSet({ [key]: at(e) }); place(); } });
  const end = () => { if (!down) return; down = false; dragEnded(); commit(); refreshEditor(); };
  disc.addEventListener('pointerup', end); disc.addEventListener('pointercancel', end);
  disc.addEventListener('dblclick', () => gradeSet({ [key]: [0, 0] }, true));
  place(); live(place);
  return h('div', { class: 'd-wheel' }, disc, h('div', { style: { fontSize: '12px', textAlign: 'center' } }, label), val);
}
function gradeSection() {
  const p = S.params, g = gradeOf(), on = M.gradeActive(p);
  const zone = (n, a) => a[1] ? n + ' ' + hueName(a[0]) : null;
  return dSection({ id: 'pro:grade', title: 'Color Grading', summary: on ? [zone('Sh', g.sh), zone('Mid', g.mid), zone('Hi', g.hi)].filter(Boolean).join(' · ') || 'Edited' : 'No changes',
    changed: on, onReset: () => change(M.withDesk(S.params, 'grade', null)),
    body: () => [
      h('div', { class: 'd-row', style: { justifyContent: 'space-between' } }, gradeWheel('Shadows', 'sh'), gradeWheel('Midtones', 'mid'), gradeWheel('Highlights', 'hi')),
      dSlider({ name: 'Blending', min: 0, max: 100, step: 1, def: 50, origin: 50, fmt: v => String(Math.round(v)), get: () => gradeOf().blend, onInput: v => gradeSet({ blend: v }), onSet: v => gradeSet({ blend: v }, true) }),
      dSlider({ name: 'Balance', min: -100, max: 100, step: 1, def: 0, get: () => gradeOf().bal, onInput: v => gradeSet({ bal: v }), onSet: v => gradeSet({ bal: v }, true) }),
      h('div', { class: 'd-note' }, 'Click or drag in a wheel to tint that part of the picture · double-click a wheel to clear it.')] });
}

// ------------------------------------------------------------------ masking
D.maskOverlay = true; D.brush = { size: 6, erase: false };
const masksOf = () => M.desk(S.params).masks.list;
const maskById = id => masksOf().find(m => m.id === id);
function setMasks(list, final) {
  updateParams(M.withDesk(S.params, 'masks', list.length ? { list } : null));
  if (final) { commit(); refreshEditor(); }
}
function updateMask(id, o, final) { setMasks(masksOf().map(m => m.id === id ? Object.assign(JSON.parse(JSON.stringify(m)), o) : m), final); placeMaskOverlay(true); }
function addMask(type) {
  if (!hasImage()) return;
  const n = masksOf().filter(m => m.type === type).length + 1, m = M.newMask(type, n);
  if (type === 'color') toast('Click the photo to pick the colour to select');
  if (type === 'brush') toast('Paint on the photo · hold Alt to erase');
  // A new mask starts with a visible change so you can see where it is.
  if (type === 'linear') m.adj.exp = -25;
  if (type === 'radial') m.adj.exp = 20;
  D.maskSel = m.id;
  setMasks(masksOf().concat([m]), true);
}
/** What the overlay on the photo edits: the Subject Perspective selection, or the selected mask. */
function editTarget() {
  if (D.module !== 'pro' || S.tab === 'Crop') return null;
  if (D.open.has('pro:subject')) {
    const sj = subjOf();
    if (sj.sel === 'brush') return { kind: 'subj', show: true, m: { id: 'subj', type: 'brush', dots: sj.dots, feather: 30, invert: false, adj: {} }, set: (o, final) => subjSet(o, final) };
    if (sj.bits) return { kind: 'subj', show: true, m: { id: 'subj', type: 'subject', bits: sj.bits, bw: sj.bw, bh: sj.bh, invert: false, adj: {} }, set: () => {} };
    return null;
  }
  const m = D.open.has('pro:mask') ? maskById(D.maskSel) : null;
  return m ? { kind: 'mask', show: D.maskOverlay, m, set: (o, final) => updateMask(m.id, o, final) } : null;
}
const maskEditing = () => !!editTarget();
function maskSection() {
  const list = masksOf(), sel = maskById(D.maskSel) || null;
  if (!sel && list.length && D.maskSel !== null) D.maskSel = list[list.length - 1].id;
  const cur = maskById(D.maskSel);
  return dSection({ id: 'pro:mask', title: 'Masking', summary: list.length ? list.length + (list.length === 1 ? ' mask' : ' masks') : 'No masks', changed: list.length > 0,
    onToggle: () => placeMaskOverlay(true), onReset: () => { D.maskSel = null; setMasks([], true); },
    body: () => [
      h('div', { class: 'd-sub d-muted' }, 'Create'),
      h('div', { class: 'd-pills' }, M.MASK_TYPES.map(([t, l]) => h('button', { onclick: () => addMask(t) }, '+ ' + l))),
      h('div', { class: 'd-sub d-muted' }, 'AI (works offline)'),
      h('div', { class: 'd-pills' }, M.AI_MASK_TYPES.map(([t, l]) => h('button', { disabled: !!D.aiBusy, onclick: () => createAiMask(t) }, (D.aiBusy === t ? '… ' : '+ ') + 'Select ' + l))),
      D.aiBusy ? h('div', { class: 'd-note d-amber', id: 'aistatus' }, D.aiStatus || 'Working…') : null,
      list.length ? h('div', { class: 'd-col', style: { gap: '2px' } }, list.map(m => h('div', { class: 'd-row d-maskrow' + (cur && cur.id === m.id ? ' on' : '') },
        h('button', { class: 'd-grow', style: { textAlign: 'left', padding: '6px 8px', opacity: m.hidden ? 0.5 : 1 }, onclick: () => { D.maskSel = m.id; render(); } }, m.name + (m.invert ? ' (inverted)' : '')),
        h('button', { class: 'ic', title: 'Invert', 'aria-label': 'Invert ' + m.name, style: m.invert ? { color: 'var(--d-amber)' } : null, onclick: () => updateMask(m.id, { invert: !m.invert }, true) }, '⇄'),
        h('button', { class: 'ic', title: m.hidden ? 'Show' : 'Hide', 'aria-label': (m.hidden ? 'Show ' : 'Hide ') + m.name, onclick: () => updateMask(m.id, { hidden: !m.hidden }, true) }, m.hidden ? '◌' : '●'),
        h('button', { class: 'ic', title: 'Delete', 'aria-label': 'Delete ' + m.name, onclick: () => { if (D.maskSel === m.id) D.maskSel = null; setMasks(masksOf().filter(x => x.id !== m.id), true); toast('Deleted ' + m.name, () => undo()); } }, '×')))) : null,
      list.length ? switchRow('Show overlay', 'Red shows where the selected mask works', D.maskOverlay, v => { D.maskOverlay = v; render(); }) : null,
      cur ? maskSettings(cur) : null,
    ] });
}
function maskSettings(m) {
  const sl = (name, key, min, max, def, fmt) => dSlider({ name, min, max, step: 1, def, origin: def, fmt: fmt || (v => String(Math.round(v))),
    get: () => (maskById(m.id) || m)[key], onInput: v => updateMask(m.id, { [key]: v }), onSet: v => updateMask(m.id, { [key]: v }, true) });
  const adj = (name, key) => dSlider({ name, min: -100, max: 100, step: 1, def: 0, get: () => ((maskById(m.id) || m).adj || {})[key] || 0,
    onInput: v => updateMask(m.id, { adj: Object.assign({}, maskById(m.id).adj, { [key]: v }) }), onSet: v => updateMask(m.id, { adj: Object.assign({}, maskById(m.id).adj, { [key]: v }) }, true) });
  const extra = [];
  if (m.type === 'linear') extra.push(h('div', { class: 'd-note' }, 'Drag the dots on the photo: full effect at the first line, none at the second. Drag empty space to draw a new gradient.'));
  if (m.type === 'radial') extra.push(sl('Feather', 'feather', 0, 100, 50), h('div', { class: 'd-note' }, 'Drag the centre to move, the edge dots to resize · drag empty space to draw a new one.'));
  if (m.type === 'brush') extra.push(
    dSlider({ name: 'Size', min: 1, max: 30, step: 1, def: 6, origin: 1, fmt: v => Math.round(v) + '%', get: () => D.brush.size, onInput: v => { D.brush.size = v; }, onSet: v => { D.brush.size = v; } }),
    sl('Feather', 'feather', 0, 100, 50),
    h('div', { class: 'd-row', style: { gap: '8px' } }, seg([[false, 'Paint'], [true, 'Erase']], D.brush.erase, v => { D.brush.erase = v; render(); }),
      h('button', { class: 'd-btn', disabled: !m.dots.length, onclick: () => updateMask(m.id, { dots: [] }, true) }, 'Clear')),
    h('div', { class: 'd-note' }, 'Paint on the photo · hold Alt to erase.'));
  if (m.type === 'color') extra.push(
    h('div', { class: 'd-row', style: { gap: '10px' } }, h('div', { style: { width: '26px', height: '26px', borderRadius: '6px', border: '1px solid var(--d-line)', background: m.rgb ? 'rgb(' + m.rgb.join(',') + ')' : 'transparent' } }),
      h('div', { class: 'd-note d-grow' }, m.rgb ? 'Click the photo to pick another colour.' : 'Click the photo to pick the colour to select.')),
    sl('Range', 'range', 0, 100, 30));
  if (m.type === 'lum') extra.push(sl('From', 'lo', 0, 100, 60), sl('To', 'hi', 0, 100, 100), sl('Feather', 'feather', 0, 100, 20));
  return h('div', { class: 'd-col', style: { gap: '9px', paddingTop: '6px', borderTop: '1px solid var(--d-line)' } },
    h('div', { class: 'd-sub', style: { fontWeight: 600 } }, m.name), extra,
    h('div', { class: 'd-sub d-muted' }, 'Adjust inside the mask'), M.MASK_ADJ.map(([k, l]) => adj(l, k)));
}

// --- the overlay on the photo: red mask + handles, and painting / dragging
let maskCv = null, maskImgCv = null, maskImgKey = '';
function placeMaskOverlay(recompute) {
  const st = document.getElementById('stage');
  if (!st) return;
  const on = maskEditing() && EL.preview && EL.preview.isConnected && S.previewImg && !S.previewCrop;
  if (!on) { if (maskCv && maskCv.isConnected) maskCv.remove(); return; }
  if (!maskCv) { maskCv = h('canvas', { class: 'd-maskov' }); bindMaskOverlay(maskCv); }
  if (!maskCv.isConnected) st.append(maskCv);
  const c = EL.preview;
  Object.assign(maskCv.style, { left: c.offsetLeft + 'px', top: c.offsetTop + 'px', width: c.offsetWidth + 'px', height: c.offsetHeight + 'px' });
  if (recompute) maskImgKey = '';
  drawMaskOverlay();
}
function drawMaskOverlay() {
  if (!maskCv || !maskCv.isConnected) return;
  const t = editTarget(); if (!t) return;
  const m = t.m;
  const w = maskCv.clientWidth, hh = maskCv.clientHeight;
  if (!w || !hh) return;
  const g = dprCanvas(maskCv, w, hh);
  g.clearRect(0, 0, w, hh);
  if (t.show) {
    const key = JSON.stringify(m) + '|' + (S.previewImg && S.previewImg.w);
    if (key !== maskImgKey) {
      const pv = S.previewImg, k = Math.min(1, 420 / Math.max(pv.w, pv.h)), sw = Math.max(1, Math.round(pv.w * k)), sh = Math.max(1, Math.round(pv.h * k));
      const small = pixelsOf(imgToCanvas({ w: pv.w, h: pv.h, buf: pv.buf }), sw, sh);
      const wt = FDE.maskWeights(small, Object.assign({}, m, { hidden: false }));
      maskImgCv = maskImgCv || document.createElement('canvas');
      maskImgCv.width = sw; maskImgCv.height = sh;
      const ctx = maskImgCv.getContext('2d'), id = ctx.createImageData(sw, sh);
      for (let i = 0; i < wt.length; i++) { id.data[i * 4] = 235; id.data[i * 4 + 1] = 40; id.data[i * 4 + 2] = 40; id.data[i * 4 + 3] = Math.round(wt[i] * 140); }
      ctx.putImageData(id, 0, 0);
      maskImgKey = key;
    }
    g.imageSmoothingEnabled = true; g.drawImage(maskImgCv, 0, 0, w, hh);
  }
  const P = (x, y) => [x * w, y * hh];
  const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r || 6, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#141415'; g.stroke(); };
  g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.9)';
  if (m.type === 'linear') {
    const [ax, ay] = P(...m.a), [bx, by] = P(...m.b), dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * 2000, ny = dx / l * 2000;
    g.setLineDash([6, 5]);
    [[ax, ay], [bx, by]].forEach(([x, y]) => { g.beginPath(); g.moveTo(x - nx, y - ny); g.lineTo(x + nx, y + ny); g.stroke(); });
    g.setLineDash([]); g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    dot(ax, ay); dot(bx, by, 5);
  } else if (m.type === 'radial') {
    const [cx, cy] = P(...m.c), rx = m.rx * w, ry = m.ry * hh;
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    const f = 1 - Math.max(0.02, m.feather / 100);
    g.setLineDash([5, 5]); g.beginPath(); g.ellipse(cx, cy, rx * f, ry * f, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    dot(cx, cy); dot(cx + rx, cy, 5); dot(cx, cy - ry, 5);
  } else if (m.type === 'brush' && D.brushPos) {
    const r = D.brush.size / 100 * Math.min(w, hh);
    g.beginPath(); g.arc(D.brushPos[0], D.brushPos[1], r, 0, Math.PI * 2); g.strokeStyle = D.brushErase ? 'rgba(255,120,120,.9)' : 'rgba(255,255,255,.9)'; g.stroke();
  }
}
function bindMaskOverlay(cv) {
  let drag = null;
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, e.clientX - r.left, e.clientY - r.top]; };
  const near = (px, py, x, y) => Math.hypot(px - x * cv.clientWidth, py - y * cv.clientHeight) < 12;
  cv.addEventListener('pointerdown', e => {
    const t = editTarget(), m = t && t.m; if (!m || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const [x, y, px, py] = pos(e);
    try { cv.setPointerCapture(e.pointerId); } catch (_) { }
    S.dragging = true;
    if (m.type === 'linear') {
      if (near(px, py, ...m.a)) drag = { kind: 'a' };
      else if (near(px, py, ...m.b)) drag = { kind: 'b' };
      else drag = { kind: 'new', from: [x, y] };
    } else if (m.type === 'radial') {
      if (near(px, py, m.c[0] + m.rx, m.c[1])) drag = { kind: 'rx' };
      else if (near(px, py, m.c[0], m.c[1] - m.ry)) drag = { kind: 'ry' };
      else if (Math.hypot((x - m.c[0]) / m.rx, (y - m.c[1]) / m.ry) < 1) drag = { kind: 'move', off: [x - m.c[0], y - m.c[1]] };
      else drag = { kind: 'new', from: [x, y] };
    } else if (m.type === 'brush') {
      drag = { kind: 'paint', erase: e.altKey || D.brush.erase, dots: m.dots.slice(), last: null };
      paintAt(drag, x, y);
    } else if (m.type === 'color') {
      const pv = S.previewImg, ix = clamp(Math.floor(x * pv.w), 0, pv.w - 1), iy = clamp(Math.floor(y * pv.h), 0, pv.h - 1), d = new Uint8Array(pv.buf), o = (iy * pv.w + ix) * 4;
      t.set({ rgb: [d[o], d[o + 1], d[o + 2]] });
      drag = { kind: 'pick' };
    } else drag = null;
  });
  cv.addEventListener('pointermove', e => {
    const [x, y, px, py] = pos(e), t = editTarget(), m = t && t.m;
    if (m && m.type === 'brush') { D.brushPos = [px, py]; D.brushErase = e.altKey || D.brush.erase; if (!drag) drawMaskOverlay(); }
    if (!drag || !m) return;
    if (drag.kind === 'a') t.set({ a: [x, y] });
    else if (drag.kind === 'b') t.set({ b: [x, y] });
    else if (drag.kind === 'new' && m.type === 'linear') { if (Math.hypot(x - drag.from[0], y - drag.from[1]) > 0.01) t.set({ a: drag.from, b: [x, y] }); }
    else if (drag.kind === 'new' && m.type === 'radial') t.set({ c: drag.from, rx: Math.max(0.02, Math.abs(x - drag.from[0])), ry: Math.max(0.02, Math.abs(y - drag.from[1])) });
    else if (drag.kind === 'move') t.set({ c: [x - drag.off[0], y - drag.off[1]] });
    else if (drag.kind === 'rx') t.set({ rx: Math.max(0.02, Math.abs(x - m.c[0])) });
    else if (drag.kind === 'ry') t.set({ ry: Math.max(0.02, Math.abs(m.c[1] - y)) });
    else if (drag.kind === 'paint') paintAt(drag, x, y);
  });
  const end = () => {
    if (!drag) { S.dragging = false; return; }
    const t = editTarget();
    if (drag.kind === 'paint' && t) t.set({ dots: drag.dots });
    drag = null; dragEnded(); commit(); refreshEditor();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('pointerleave', () => { D.brushPos = null; drawMaskOverlay(); });
}
/** Adds brush dots along the stroke (spaced a third of the brush apart). */
function paintAt(drag, x, y) {
  const t = editTarget(); if (!t) return;
  const pv = S.previewImg, short = Math.min(pv.w, pv.h), r = D.brush.size / 100, aspect = pv.w / pv.h;
  const step = r / 3, add = (px, py) => { if (drag.dots.length < 6000) drag.dots.push([Math.round(px * 1e4) / 1e4, Math.round(py * 1e4) / 1e4, r, drag.erase ? 1 : 0]); };
  if (!drag.last) add(x, y);
  else {
    // distance in "short edge" units
    const dx = (x - drag.last[0]) * (aspect >= 1 ? aspect : 1), dy = (y - drag.last[1]) * (aspect < 1 ? 1 / aspect : 1), d = Math.hypot(dx, dy);
    if (d < step) return;
    const n = Math.ceil(d / step);
    for (let i = 1; i <= n; i++) add(drag.last[0] + (x - drag.last[0]) * i / n, drag.last[1] + (y - drag.last[1]) * i / n);
  }
  drag.last = [x, y];
  void short;
  t.set({ dots: drag.dots.slice() });
}

// ------------------------------------------------------------------ offline AI (subject / face) — see ai-worker.js
const AIC = { w: null, seq: 0, jobs: new Map() };
function aiRun(type, img) {
  if (!AIC.w) {
    AIC.w = new Worker('ai-worker.js');
    AIC.w.onmessage = e => {
      const m = e.data, j = AIC.jobs.get(m.job);
      if (!j) return;
      if (m.type === 'progress') { D.aiStatus = m.text; const el = document.getElementById('aistatus'); if (el) el.textContent = m.text; return; }
      AIC.jobs.delete(m.job); D.aiStatus = null;
      m.type === 'result' ? j.resolve(m) : j.reject(m);
    };
    AIC.w.onerror = e => { e.preventDefault(); AIC.jobs.forEach(j => j.reject({ code: 'FAILED', message: e.message || 'the AI stopped' })); AIC.jobs.clear(); AIC.w.terminate(); AIC.w = null; };
  }
  const job = ++AIC.seq;
  return new Promise((resolve, reject) => { AIC.jobs.set(job, { resolve, reject }); AIC.w.postMessage({ type, job, img }, [img.buf]); });
}
const aiErrorText = e => e && e.code === 'NOAI' ? 'The offline AI is not included in this copy of the app yet — it comes with an update.'
  : e && e.code === 'NOMODEL' ? 'This AI model could not be included in this build of the app.'
  : 'The AI could not finish on this photo' + (e && e.message ? ' (' + e.message + ')' : '');
/** RGBA copy of a packed image at exactly tw×th. */
const scaledCopy = (pv, tw, th) => { const px = pixelsOf(imgToCanvas({ w: pv.w, h: pv.h, buf: pv.buf }), tw, th); return { w: tw, h: th, buf: px.data.buffer }; };
function resampleU8(src, sw, sh, tw, th) {
  const out = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const fx = clamp((x + 0.5) * sw / tw - 0.5, 0, sw - 1), fy = clamp((y + 0.5) * sh / th - 0.5, 0, sh - 1), ix = fx | 0, iy = fy | 0, ix1 = Math.min(sw - 1, ix + 1), iy1 = Math.min(sh - 1, iy + 1), ax = fx - ix, ay = fy - iy;
    const a = src[iy * sw + ix] + (src[iy * sw + ix1] - src[iy * sw + ix]) * ax, b = src[iy1 * sw + ix] + (src[iy1 * sw + ix1] - src[iy1 * sw + ix]) * ax;
    out[y * tw + x] = Math.round(a + (b - a) * ay);
  }
  return out;
}
/** Of all the people the scene AI found, only the main ones: where BiRefNet (the salient, in-focus subject) agrees.
 *  A runway model is picked without the audience behind her. Falls back to all people when BiRefNet is missing or
 *  finds no person (then the salient thing is not a person and the people mask is the better answer). */
async function mainPeople(people, tw, th, pv) {
  let sal = null;
  try { const inf = typeof nativeAI === 'function' ? await nativeAI() : null; if (inf && inf.models && inf.models.birefnet) { D.aiStatus = (typeof birefnetLast !== 'undefined' && birefnetLast && birefnetLast.pv === pv) ? 'Finding the main subject…' : 'Finding the main subject… (the first time on a photo can take 1–2 min)'; render(); sal = await birefnetBits(tw, th, pv); } } catch (_) { sal = null; }
  if (!sal) return people;
  // People grown by ~1.5 % of the width, so hair and loose clothes that BiRefNet traces are kept.
  const r = Math.max(1, Math.round(tw * 0.015)), grown = new Uint8Array(tw * th), tmp = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) { let q = []; const row = y * tw; for (let x = 0; x < tw + r; x++) { if (x < tw) { while (q.length && people[row + q[q.length - 1]] <= people[row + x]) q.pop(); q.push(x); } while (q.length && q[0] < x - 2 * r) q.shift(); const ox = x - r; if (ox >= 0 && ox < tw) tmp[row + ox] = q.length ? people[row + q[0]] : 0; } }
  for (let x = 0; x < tw; x++) { let q = []; for (let y = 0; y < th + r; y++) { if (y < th) { while (q.length && tmp[q[q.length - 1] * tw + x] <= tmp[y * tw + x]) q.pop(); q.push(y); } while (q.length && q[0] < y - 2 * r) q.shift(); const oy = y - r; if (oy >= 0 && oy < th) grown[oy * tw + x] = q.length ? tmp[q[0] * tw + x] : 0; } }
  const out = new Uint8Array(tw * th); let kept = 0, salN = 0;
  for (let i = 0; i < out.length; i++) { if (sal[i] > 128) salN++; if (grown[i] > 64) { out[i] = sal[i]; if (sal[i] > 128) kept++; } }
  // BiRefNet's subject is mostly not a person (a bouquet, a car): keep all the people.
  if (!salN || kept < salN * 0.35 || kept < tw * th * 0.002) return people;
  return out;
}
/** The main subject as an 8-bit tw×th mask (U²-Net on a 320×320 copy). */
async function subjectBits(tw, th, pv, opts) {
  D.subjectFinal = false;
  // People and animals first (what Lightroom's Select Subject picks too): the scene AI knows what is a person.
  if (typeof aiPeopleBits === 'function') {
    D.aiStatus = 'Finding people…'; render();
    const people = await aiPeopleBits(pv || S.previewImg, tw, th);
    if (people) {
      const img = pv || S.previewImg;
      if (opts && opts.quick) { D.subjectFinal = true; return people; }
      // BiRefNet (which picks the main person) can take 1–2 min without a GPU: when it has not run on this photo yet,
      // give the people mask now and let refineSubjectMask narrow it to the main person in the background.
      if (opts && opts.defer && !(typeof birefnetLast !== 'undefined' && birefnetLast && birefnetLast.pv === img)) { D.subjectFinal = false; D.refinePeople = { pv: img, people, tw, th }; return people; }
      D.subjectFinal = true; return mainPeople(people, tw, th, img);
    }
  }
  try {
    const r = await aiRun('subject', scaledCopy(pv || S.previewImg, 320, 320));
    return resampleU8(r.mask, 320, 320, tw, th);
  } catch (e) {
    // No quick model: go straight to the precise one when it is there.
    const inf = typeof nativeAI === 'function' ? await nativeAI() : null;
    if (!inf || !inf.models || !inf.models.birefnet) throw e;
    D.subjectFinal = true;
    return birefnetBits(tw, th, pv || S.previewImg);
  }
}
/** The largest face as a soft ellipse (head and a little neck), 8-bit tw×th. */
async function faceBits(tw, th) {
  // YuNet first (more accurate); the small RFB-320 detector if YuNet is missing from the build.
  let faces = null;
  try {
    const pv = S.previewImg, k = Math.min(640 / pv.w, 640 / pv.h), tw2 = Math.round(pv.w * k), th2 = Math.round(pv.h * k);
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 640;
    const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 640, 640); g.drawImage(imgToCanvas({ w: pv.w, h: pv.h, buf: pv.buf }), 0, 0, tw2, th2);
    const y = await aiRun('yunet', { w: 640, h: 640, buf: g.getImageData(0, 0, 640, 640).data.buffer });
    faces = (y.faces || []).map(f => ({ x1: f.x1 / tw2, y1: f.y1 / th2, x2: f.x2 / tw2, y2: f.y2 / th2 }));
  } catch (_) { faces = null; }
  const r = faces ? { faces } : await aiRun('face', scaledCopy(S.previewImg, 320, 240));
  if (!r.faces || !r.faces.length) return null;
  const f = r.faces.slice().sort((a, b) => (b.x2 - b.x1) * (b.y2 - b.y1) - (a.x2 - a.x1) * (a.y2 - a.y1))[0];
  const cx = (f.x1 + f.x2) / 2, cy = (f.y1 + f.y2) / 2 + (f.y2 - f.y1) * 0.08, rx = (f.x2 - f.x1) * 0.68, ry = (f.y2 - f.y1) * 0.78, out = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const d = Math.hypot(((x + 0.5) / tw - cx) / rx, ((y + 0.5) / th - cy) / ry);
    out[y * tw + x] = Math.round(255 * (1 - Math.min(1, Math.max(0, (d - 0.85) / 0.3))));
  }
  return out;
}
async function createAiMask(kind) {
  if (!hasImage() || !S.previewImg || D.aiBusy) return;
  D.aiBusy = kind; D.aiStatus = kind === 'sky' ? 'Looking for the sky…' : 'Starting the AI…'; render();
  try {
    const pv = S.previewImg, k = 192 / Math.max(pv.w, pv.h), bw = Math.max(8, Math.round(pv.w * k)), bh = Math.max(8, Math.round(pv.h * k));
    let bits;
    const aiSky = kind === 'sky' && typeof aiSkyBits === 'function' ? await aiSkyBits(pv, bw, bh) : null;
    if (aiSky) {
      bits = aiSky;
      if (!bits.some(v => v > 128)) { toast('No sky found in this photo'); return; }
    } else if (kind === 'sky') {
      let subj = null;
      try { subj = await subjectBits(bw, bh); } catch (_) { /* the sky works without the subject model too */ }
      const small = pixelsOf(imgToCanvas({ w: pv.w, h: pv.h, buf: pv.buf }), bw, bh);
      bits = FDE.skyMask(small, subj);
      if (!bits.some(v => v > 128)) { toast('No sky found in this photo'); return; }
    } else {
      D.refinePeople = null;
      const sub = await subjectBits(bw, bh, null, { defer: true });
      bits = kind === 'background' ? sub.map(v => 255 - v) : sub;
    }
    const n = masksOf().filter(m => m.type === kind).length + 1, m = M.newMask(kind, n);
    m.bits = M.packBits(bits); m.bw = bw; m.bh = bh;
    m.adj.exp = kind === 'sky' ? -20 : kind === 'subject' ? 15 : -15;
    D.maskSel = m.id;
    setMasks(masksOf().concat([m]), true);
    if (kind !== 'sky' && !D.subjectFinal) refineSubjectMask((b, w2, h2) => {
      const list = masksOf().map(x => x.id === m.id ? Object.assign({}, x, { bits: M.packBits(kind === 'background' ? b.map(v => 255 - v) : b), bw: w2, bh: h2 }) : x);
      setMasks(list, true); placeMaskOverlay(true);
    });
  } catch (e) { toast(aiErrorText(e)); }
  finally { D.aiBusy = null; D.aiStatus = null; render(); }
}

// ------------------------------------------------------------------ Subject Perspective
const subjOf = () => M.desk(S.params).subj;
function subjSet(o, final) {
  updateParams(M.withDesk(S.params, 'subj', Object.assign(subjOf(), o)));
  if (final) { S.origKey = null; commit(); refreshEditor(); }
  placeMaskOverlay(true);
}
async function findSubject(sel) {
  if (!hasImage() || !S.previewImg || D.aiBusy) return;
  if (sel === 'brush') { subjSet({ sel, bits: '', bw: 0, bh: 0 }, true); toast('Paint over the subject · hold Alt to erase'); return; }
  D.aiBusy = 'subj'; D.aiStatus = 'Starting the AI…'; render();
  try {
    const pv = S.previewImg, k = 192 / Math.max(pv.w, pv.h), bw = Math.max(8, Math.round(pv.w * k)), bh = Math.max(8, Math.round(pv.h * k));
    D.refinePeople = null;
    const bits = sel === 'face' ? await faceBits(bw, bh) : await subjectBits(bw, bh, null, { defer: true });
    if (!bits) { toast('No face found — try Subject or Brush'); subjSet({ sel, bits: '', bw: 0, bh: 0 }, true); return; }
    subjSet({ sel, bits: M.packBits(bits), bw, bh, dots: [] }, true);
    if (sel === 'subject' && !D.subjectFinal) refineSubjectMask((b, w2, h2) => { if (subjOf().sel === 'subject') { subjSet({ bits: M.packBits(b), bw: w2, bh: h2 }, true); placeMaskOverlay(true); } });
  } catch (e) { toast(aiErrorText(e)); }
  finally { D.aiBusy = null; D.aiStatus = null; render(); }
}
function subjSection() {
  const p = S.params, sj = subjOf(), has = !!(p.desk && p.desk.subj), active = M.subjActive(p);
  const ready = sj.sel === 'brush' ? sj.dots.length > 0 : !!sj.bits;
  const sl = (name, key, def = 0, min = -100, max = 100) => dSlider({ name, min, max, step: 1, def, origin: def, fmt: def ? (v => String(Math.round(v))) : null, get: () => subjOf()[key], onInput: v => subjSet({ [key]: v }), onSet: v => subjSet({ [key]: v }, true) });
  const labels = { subject: 'Subject', face: 'Face', brush: 'Brush' };
  return dSection({ id: 'pro:subject', title: 'Subject Perspective', summary: active ? labels[sj.sel] + ' · ' + ['turn', 'tilt', 'lean', 'width', 'height'].filter(k => sj[k]).map(k => k[0].toUpperCase() + k.slice(1) + ' ' + signedInt(sj[k])).join(' · ') : 'Off',
    changed: has, onReset: () => { S.origKey = null; change(M.withDesk(S.params, 'subj', null)); }, onToggle: () => placeMaskOverlay(true),
    body: () => [
      seg([['subject', 'Subject (AI)'], ['face', 'Face (AI)'], ['brush', 'Brush']], sj.sel, v => findSubject(v)),
      D.aiBusy === 'subj' ? h('div', { class: 'd-note d-amber', id: 'aistatus' }, D.aiStatus || 'Working…')
        : ready ? h('div', { class: 'd-row', style: { gap: '8px' } }, h('div', { class: 'd-note d-grow' }, sj.sel === 'brush' ? 'Painted — shown in red. Paint more or hold Alt to erase.' : 'Found — shown in red on the photo.'),
          sj.sel !== 'brush' ? h('button', { class: 'd-btn', onclick: () => findSubject(sj.sel) }, 'Find again') : h('button', { class: 'd-btn', onclick: () => subjSet({ dots: [] }, true) }, 'Clear'))
          : sj.sel === 'brush' ? h('div', { class: 'd-note' }, 'Paint over the subject on the photo.')
            : h('button', { class: 'd-btn', onclick: () => findSubject(sj.sel) }, sj.sel === 'face' ? 'Find the face' : 'Find the subject'),
      sj.sel === 'brush' ? dSlider({ name: 'Brush size', min: 1, max: 30, step: 1, def: 6, origin: 1, fmt: v => Math.round(v) + '%', get: () => D.brush.size, onInput: v => { D.brush.size = v; }, onSet: v => { D.brush.size = v; } }) : null,
      sl('Turn L / R', 'turn'), sl('Tilt', 'tilt'), sl('Lean', 'lean'), sl('Width', 'width'), sl('Height', 'height'),
      sl('Edge softness', 'soft', 40, 0, 100),
      tick('Protect background', sj.protect, v => subjSet({ protect: v }, true)),
      h('div', { class: 'd-note' }, 'Small amounts look natural (about 10–15°). Nothing is invented behind the subject.')] });
}

// ------------------------------------------------------------------ Upright: Subject (lines of the subject only)
let baseSeq = 0;
function uprightSubject() {
  D.uprightBusy = 'subject'; render();
  W.main.postMessage({ type: 'base', seq: ++baseSeq, rotation: S.params.rotation, flipH: S.params.flipH, max: 480 });
}
async function onBaseImage(m) {
  if (m.seq !== baseSeq || D.uprightBusy !== 'subject') return;
  try {
    const bw = 160, bh = Math.max(8, Math.round(160 * m.img.h / m.img.w));
    // Upright only needs where the subject is, not its exact outline: the quick people mask (no BiRefNet pass,
    // which took the Subject mode to ~110 s).
    const bits = await subjectBits(bw, bh, m.img, { quick: true });
    W.main.postMessage({ type: 'upright', seq: ++uprightSeq, mode: 'subject', rotation: S.params.rotation, flipH: S.params.flipH, bits: M.packBits(bits), bw, bh });
  } catch (e) { D.uprightBusy = null; render(); toast(aiErrorText(e)); }
}
