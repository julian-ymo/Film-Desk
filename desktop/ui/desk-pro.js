/* Lumora Film desktop — Pro Edit: histogram + EXIF, Crop & Straighten (on-photo frame),
   Light, Color, Color Mixer, Tone Curve (the web's curve widget), Effects, Detail.
   Perspective, Subject Perspective, Masking and Color Grading arrive in later stages. */
'use strict';

D.views.pro = () => editorView(qmLeft(), proRight());
D.onPreview = () => { drawHistogram(); placeGrid(); };

const Z8 = () => [0, 0, 0, 0, 0, 0, 0, 0];
const proUp = o => change(M.copy(S.params, o));
const anyChanged = (p, keys) => keys.some(k => JSON.stringify(p[k]) !== JSON.stringify(M.DEF[k]));
const resetKeys = keys => { const o = {}; keys.forEach(k => { o[k] = JSON.parse(JSON.stringify(M.DEF[k])); }); proUp(o); };
const toggleMode = () => deskEditorModes();

// ------------------------------------------------------------------ histogram + EXIF
let histCanvas = null;
function drawHistogram() {
  const cv = histCanvas;
  if (!cv || !cv.isConnected || !S.previewImg) return;
  const data = new Uint8Array(S.previewImg.buf), bins = 64, r = new Float32Array(bins), g = new Float32Array(bins), b = new Float32Array(bins), y = new Float32Array(bins);
  const n = data.length >> 2, stride = Math.max(1, Math.floor(n / 60000)) * 4;
  for (let i = 0; i < data.length; i += stride) {
    const R = data[i], G = data[i + 1], B = data[i + 2];
    r[R >> 2]++; g[G >> 2]++; b[B >> 2]++; y[(0.2126 * R + 0.7152 * G + 0.0722 * B) >> 2]++;
  }
  let max = 1;
  [r, g, b, y].forEach(a => { for (let i = 1; i < bins - 1; i++) max = Math.max(max, a[i]); });
  const w = cv.clientWidth || 290, hh = cv.clientHeight || 64, ctx = dprCanvas(cv, w, hh);
  ctx.clearRect(0, 0, w, hh);
  ctx.globalCompositeOperation = 'lighter';
  [[r, 'rgba(224,57,60,.55)'], [g, 'rgba(63,191,106,.5)'], [b, 'rgba(63,111,224,.6)'], [y, 'rgba(200,200,195,.25)']].forEach(([a, col]) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, hh);
    for (let i = 0; i < bins; i++) ctx.lineTo(w * (i + 0.5) / bins, hh - Math.min(1, a[i] / max) * (hh - 4));
    ctx.lineTo(w, hh); ctx.closePath(); ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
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
  const sections = [
    cropSection(),
    perspSection(),
    soon('pro:subject', 'Subject Perspective', 'Turn, tilt and lean a person or subject with AI selection — coming in a later update.'),
    soon('pro:mask', 'Masking', 'Brush, gradients, colour and luminance range masks (and AI Subject / Sky) are coming in a later update.'),
    dSection({ id: 'pro:light', title: 'Light', summary: proSummary(p, L), changed: anyChanged(p, L), onReset: () => resetKeys(L),
      body: () => [
        h('div', { class: 'd-row' }, h('div', { class: 'd-grow' }), h('button', { class: 'd-btn', onclick: autoTone, title: 'Set exposure, whites and blacks from this photo' }, 'Auto')),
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
    dSection({ id: 'pro:effects', title: 'Effects', summary: proSummary(p, ['glow', 'vignette', 'fade']) + (p.grain ? ' · Grain ' + M.GRAIN_SHORT[p.grain] : ''), changed: anyChanged(p, EF), onReset: () => resetKeys(EF),
      body: () => [
        h('div', { class: 'd-sub d-muted' }, 'Glow'),
        seg(M.GLOW_STYLES.map((l, i) => [i, l]), p.glowStyle, v => proUp({ glowStyle: v })),
        h('div', { class: 'd-note' }, ['Soft bloom around bright areas.', 'Red-orange glow around highlights, like CineStill film.', 'Soft haze over the whole photo, like a mist filter.'][p.glowStyle]),
        proSlider('Amount', 'glow', { min: 0, max: 100 }),
        M.GLOW_SLIDERS.map(s => proSlider(s.label, s.key, { min: s.min, max: s.max, def: M.DEF[s.key], origin: M.DEF[s.key], fmt: v => String(Math.round(v)) })),
        h('div', { class: 'd-hr' }),
        proSlider('Vignette', 'vignette'),
        proSlider('Fade', 'fade', { min: 0, max: 100 }),
        h('div', { class: 'd-sub d-muted' }, 'Grain'),
        seg(['Off', 'Weak·S', 'Weak·L', 'Strong·S', 'Strong·L'].map((l, i) => [i, l]), p.grain, v => proUp({ grain: v }))] }),
    dSection({ id: 'pro:detail', title: 'Detail', summary: 'Sharp ' + M.signed(p.sharpness) + ' · NR ' + M.signed(p.noiseReduction) + ' · Clarity ' + M.signed(p.clarity) + (M.desk(p).tex.amount ? ' · Texture ' + signedInt(M.desk(p).tex.amount) : ''),
      changed: anyChanged(p, DT) || !!M.desk(p).tex.amount, onReset: () => { const o = {}; DT.forEach(k => { o[k] = M.DEF[k]; }); change(M.withDesk(M.copy(S.params, o), 'tex', null)); },
      body: () => [paramSlider('Sharpening', 'sharpness', -4, 4), paramSlider('Noise reduction', 'noiseReduction', -4, 4), paramSlider('Clarity', 'clarity', -5, 5),
        dSlider({ name: 'Texture', min: -100, max: 100, step: 1, def: 0, get: () => M.desk(S.params).tex.amount,
          onInput: v => updateParams(M.withDesk(S.params, 'tex', { amount: v })), onSet: v => { updateParams(M.withDesk(S.params, 'tex', { amount: v })); commit(); refreshEditor(); } })] }),
  ];
  return h('div', { class: 'd-right' }, histCanvas, exif,
    h('div', { class: 'd-scroll d-col', style: { flex: '1' }, 'data-keep': 'proright' }, sections, h('div', { class: 'd-sec' })));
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
function autoTone() {
  const img = S.origImg || S.previewImg;
  if (!img) return;
  const data = new Uint8Array(img.buf || img.data.buffer), hist = new Uint32Array(256);
  let n = 0;
  const stride = Math.max(1, Math.floor((data.length >> 2) / 80000)) * 4;
  for (let i = 0; i < data.length; i += stride) { hist[Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])]++; n++; }
  const pct = q => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= q * n) return i / 255; } return 1; };
  const lo = pct(0.005), mid = pct(0.5), hi = pct(0.995);
  const ev = clamp(Math.round(Math.log2(0.42 / Math.max(0.02, mid)) * 3), -6, 6);
  proUp({ exposureThirds: ev, whites: clamp(Math.round((0.97 - hi) * 150), -60, 60), blacks: clamp(Math.round((0.03 - lo) * 150), -60, 60) });
  toast('Auto tone applied', () => undo());
}

// ------------------------------------------------------------------ crop
function cropSection() {
  const p = S.params;
  const changed = !M.equals(M.withGeometryOf(p, M.DEF), p);
  return dSection({ id: 'pro:crop', title: 'Crop & Straighten', onToggle: toggleMode,
    summary: changed ? M.ratioLabel(p.aspect, p.aspectFlip) + (Math.abs(p.straighten) > 0.05 ? ' · ' + signedDeg(p.straighten) : '') + (p.rotation ? ' · ' + p.rotation + '°' : '') + (p.flipH ? ' · flipped' : '') : 'Original',
    changed, onReset: resetCrop,
    body: () => {
      const deg = h('span', { class: 'd-mono', style: { fontSize: '12px' } });
      const degUpd = () => { deg.textContent = signedDeg(S.params.straighten); deg.style.color = Math.abs(S.params.straighten) > 0.05 ? 'var(--d-amber)' : 'var(--d-muted)'; };
      degUpd(); live(degUpd);
      return [
        h('div', { class: 'd-sub d-muted' }, 'Aspect ratio'),
        pills(M.CROP_RATIO_ORDER.map(i => [i, M.ratioLabel(i, p.aspect === i && p.aspectFlip)]), p.aspect, i => setCropRatio(i)),
        h('div', { class: 'd-row' }, h('div', { class: 'd-sub d-muted d-grow' }, 'Straighten'), deg),
        h('div', { style: { height: '40px' } }, straightenRuler()),
        h('div', { class: 'd-row', style: { gap: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'd-btn', onclick: () => change(M.copy(S.params, { straighten: 0 })), title: 'Back to 0°' }, 'Level'),
          h('button', { class: 'd-btn', onclick: () => rotateCrop(false) }, '⟲ 90°'),
          h('button', { class: 'd-btn', onclick: () => rotateCrop(true) }, '⟳ 90°'),
          h('button', { class: 'd-btn' + (p.flipH ? ' amber' : ''), onclick: flipCrop }, 'Flip'),
          h('button', { class: 'd-btn', onclick: swapCropRatio, title: 'Swap width and height' }, 'W/H')),
        h('div', { class: 'd-sub d-muted' }, 'Guide'),
        pills(M.CROP_GUIDES.map(g => [g.id, g.id]), S.cropGuide, id => pickGuide(id)),
        h('div', { class: 'd-note' }, 'Drag the frame or its corners on the photo · scroll to zoom · close this section to see the result.'),
      ];
    } });
}

// ------------------------------------------------------------------ color mixer
D.hslBand = 0;
function hslSection(keys) {
  const p = S.params, b = D.hslBand;
  const edited = i => p.hslHue[i] || p.hslSat[i] || p.hslLum[i];
  const setList = (key, v, final) => {
    const l = S.params[key].slice(); l[D.hslBand] = v;
    updateParams(M.copy(S.params, { [key]: l }));
    if (final) { commit(); refreshEditor(); }
  };
  const row = (name, key) => dSlider({ name, min: -100, max: 100, step: 1, def: 0, get: () => S.params[key][D.hslBand], onInput: v => setList(key, v), onSet: v => setList(key, v, true) });
  return dSection({ id: 'pro:hsl', title: 'Color Mixer', summary: M.HSL_NAMES.filter((_, i) => edited(i)).join(', ') || 'No changes', changed: anyChanged(p, keys),
    onReset: () => proUp({ hslHue: Z8(), hslSat: Z8(), hslLum: Z8() }),
    body: () => [
      h('div', { class: 'd-dots', role: 'radiogroup', 'aria-label': 'Colour' }, M.HSL_SWATCHES.map((c, i) =>
        h('button', { class: b === i ? 'on' : '', role: 'radio', 'aria-checked': String(b === i), title: M.HSL_NAMES[i] + (edited(i) ? ' (changed)' : ''), style: { background: c, outline: edited(i) && b !== i ? '2px solid var(--d-amber)' : null, outlineOffset: '2px' },
          onclick: () => { D.hslBand = i; render(); } }))),
      h('div', { class: 'd-sub' }, M.HSL_NAMES[b]),
      row('Hue', 'hslHue'), row('Saturation', 'hslSat'), row('Luminance', 'hslLum')] });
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
  D.uprightBusy = mode;
  W.main.postMessage({ type: 'upright', seq: ++uprightSeq, mode, rotation: S.params.rotation, flipH: S.params.flipH });
  render();
}
function onUpright(m) {
  if (m.seq !== uprightSeq) return;
  D.uprightBusy = null;
  const r = m.result || {};
  if (!r.found) { render(); toast('No clear straight lines found in this photo'); return; }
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
        : h('div', { class: 'd-note' }, 'Auto balances level and perspective · Level straightens · Vertical fixes leaning buildings · Full does both directions.'),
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
