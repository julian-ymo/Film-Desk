/* Lumora Film desktop — base: desktop state, header and module switching, render(), shared controls
   (sliders, sections, segmented, pills, switches, ticks), preview with before/after, filmstrip,
   and the globals the web engine (app-core / app-vm / app-curvecrop) calls. */
'use strict';

const DESK = window.lumoraDesktop || null;
const IS_MAC = DESK ? DESK.platform === 'darwin' : /Mac/.test(navigator.platform);
const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl+';

// ------------------------------------------------------------------ desktop state
const D = {
  module: 'import',          // import · qmenu · pro · export
  view: 'library',           // inside Import: 'library' or a source path
  version: '',
  sources: { devices: [], folders: [] }, extraFolders: LS.get('desk.folders', []),
  src: null, srcPhotos: [], srcLoading: false, srcSel: new Set(), srcSort: 'new', srcFilter: 'all', srcAnchor: null,
  importing: null,           // { done, total, text } while an import runs
  libAnchor: null,           // last clicked photo in the Library (shift = range)
  open: new Set(LS.get('desk.open', ['qm:film', 'qm:exp', 'qm:wb', 'pro:light'])),
  before: false,             // showing the original in the editor
  pasteParts: new Set(LS.get('desk.pasteParts', M.PASTE_PARTS.filter(p => p.on).map(p => p.id))),
  quickPreset: LS.get('desk.quickPreset', 'JPG Full'),
  exportDir: LS.get('desk.exportDir', ''),
  views: {},                 // module renderers registered by desk-*.js
};
const saveOpen = () => LS.set('desk.open', [...D.open]);

// ------------------------------------------------------------------ globals the web engine needs
const appEl = () => document.getElementById('app');
const EL = { preview: null, orig: null, cropPhoto: null, cropOverlay: null };
const PANEL_FRACTION = 0.44;
function sidePanelWidth() { return 330; }
function pickFiles() { const f = document.getElementById('file'); f.value = ''; f.click(); }

/** The engine's screen names, kept in step with the desktop modules. */
const SCREEN_OF = { import: 'studio', qmenu: 'editor', pro: 'editor', export: 'export' };
function setModule(m) {
  if (m === D.module) return render();
  const wasEditor = SCREEN_OF[D.module] === 'editor';
  if (wasEditor && SCREEN_OF[m] !== 'editor') {
    if (S.sheet) doneSheet(true);
    commit(); flushSave();
    if (S.currentId != null) refreshThumb(S.currentId);
  }
  D.module = m;
  S.screen = SCREEN_OF[m];
  S.backStack = [];
  deskEditorModes(); // crop overlay / curve mode only while their Pro sections are open
  render();
  if (m === 'export') { S.exportEstimate = null; scheduleEstimate(); }
}
/** Crop overlay and curve mode follow which Pro sections are open (crop wins when both are). */
function deskEditorModes() {
  const crop = D.module === 'pro' && D.open.has('pro:crop');
  const curve = D.module === 'pro' && D.open.has('pro:curve') && !crop;
  const changed = (S.tab === 'Crop') !== crop || S.curveMode !== curve;
  S.tab = crop ? 'Crop' : 'Film'; S.curveMode = curve;
  if (!curve) S.picker = false;
  if (changed) requestRender();
}

// ------------------------------------------------------------------ render
function render() {
  const root = appEl();
  if (!root) return;
  // The engine may have navigated on its own (e.g. a photo failed to open → back()).
  if (S.screen === 'studio' && SCREEN_OF[D.module] !== 'studio') D.module = 'import';
  if (S.screen === 'editor' && SCREEN_OF[D.module] !== 'editor') D.module = 'qmenu';
  const keep = {};
  root.querySelectorAll('[data-keep]').forEach(el => { keep[el.dataset.keep] = [el.scrollLeft, el.scrollTop]; });
  liveHooks = [];
  const toastEl = root.querySelector('.toast');
  const view = D.settingsPage != null && typeof settingsView === 'function' ? settingsView : (D.views[D.module] || placeholderView);
  let body;
  try { body = view(); }
  catch (e) { console.error(e); body = h('div', { class: 'd-body' }, h('div', { class: 'd-placeholder', style: { margin: 'auto' } }, 'Something went wrong showing this view.', h('br'), String(e.message || e))); }
  root.innerHTML = '';
  root.append(h('div', { class: 'desk' }, header(), body));
  if (toastEl) root.append(toastEl);
  root.querySelectorAll('[data-keep]').forEach(el => {
    const k = keep[el.dataset.keep];
    if (k) { el.scrollLeft = k[0]; el.scrollTop = k[1]; }
    else if (el.dataset.scrollto) {
      const t = el.querySelector(el.dataset.scrollto);
      if (t) { el.scrollLeft = Math.max(0, t.offsetLeft - 80); el.scrollTop = Math.max(0, t.offsetTop - 80); }
    }
  });
  if (S.screen === 'editor') { if (D.onPreview) requestAnimationFrame(D.onPreview); drawPreview(); if (typeof drawCrop === 'function') drawCrop(); if (typeof drawGraph === 'function') drawGraph(); }
  if (D.afterRender) { const f = D.afterRender; D.afterRender = null; f(); }
}
function refreshEditor() { if (S.screen === 'editor') render(); }
function placeholderView() {
  return h('div', { class: 'd-body' }, h('div', { class: 'd-center' }, h('div', { class: 'd-stage' },
    h('div', { class: 'd-placeholder' }, h('div', { style: { fontSize: '15px', color: 'var(--d-text)', marginBottom: '6px' } }, 'Coming in the next update'),
      'This part of the desktop app is still being built.'))));
}

// ------------------------------------------------------------------ header
const LOGO = 'icon-lumora.svg';
function header() {
  const hasPhotos = S.studio.length > 0;
  const nav = [['import', 'Import'], ['qmenu', 'Q Menu'], ['pro', 'Pro Edit'], ['export', 'Export']];
  const go = m => {
    // From the Library, Q Menu / Pro Edit (and D) open the photo selected there, not the one edited before.
    if ((m === 'qmenu' || m === 'pro') && (S.currentId == null || (D.module === 'import' && S.selection.size > 0 && firstSelectedOrFirst() !== S.currentId)))
      return openInEditor(firstSelectedOrFirst(), m);
    if (m === 'export' && D.module === 'import' && S.selection.size) S.exportTargets = exportPick(S.studio.filter(it => S.selection.has(it.id))).map(it => it.id);
    else if (m === 'export' && D.module !== 'import') S.exportTargets = [];
    setModule(m);
  };
  return h('div', { class: 'd-head' },
    h('div', { class: 'd-brand' }, h('img', { src: LOGO, alt: '' }), 'Lumora Film'),
    h('nav', { class: 'd-nav', role: 'tablist' }, nav.map(([id, label]) =>
      h('button', { class: D.module === id ? 'on' : '', role: 'tab', 'aria-selected': String(D.module === id),
        disabled: id !== 'import' && !hasPhotos, onclick: () => go(id) }, label))),
    h('div', { class: 'd-row', style: { gap: '14px', width: '260px', justifyContent: 'flex-end' } }, h('div', { class: 'd-headinfo' }, headInfo()),
      h('button', { class: 'd-gear' + (D.settingsPage != null ? ' on' : ''), 'aria-label': 'Settings and keyboard shortcuts', title: 'Settings · Keyboard shortcuts (' + MOD_KEY + ',)', onclick: () => (D.settingsPage != null ? closeSettings() : openSettings()),
        html: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="2"/></svg>' })));
}
function headInfo() {
  if (D.importing) return D.importing.text;
  if (S.batchProgress) return S.batchProgress;
  const n = typeof libPhotoN === 'function' ? libPhotoN(S.studio) : S.studio.length;
  return (n === 1 ? '1 photo' : n + ' photos') + (D.version ? ' · v' + D.version : '');
}
function updateHeadInfo() { const el = document.querySelector('.d-headinfo'); if (el) el.textContent = headInfo(); }
function firstSelectedOrFirst() {
  // The photo last clicked in the Library when it is selected (as Lightroom's "active" photo), else the first selected.
  if (D.libAnchor != null && S.selection.has(D.libAnchor) && itemById(D.libAnchor)) return D.libAnchor;
  const sel = S.studio.find(it => S.selection.has(it.id));
  return (sel || S.studio[0] || {}).id;
}
/** Opens a Library photo in Q Menu (or Pro Edit). */
function openInEditor(id, module = 'qmenu') {
  if (id != null) LS.set('desk.lastPhoto', id);
  if (id == null || !itemById(id)) return;
  if (SCREEN_OF[D.module] === 'editor' && S.currentId === id) return setModule(module);
  if (SCREEN_OF[D.module] === 'editor') { if (S.sheet) doneSheet(true); commit(); flushSave(); if (S.currentId != null) refreshThumb(S.currentId); }
  D.module = module; D.before = false; D.ba = 'off'; D.zoom = 'fit'; D.pan = { x: 0.5, y: 0.5 };
  openItem(id);          // sets S.screen = 'editor' and renders
  S.backStack = [];
  deskEditorModes();
}

// ------------------------------------------------------------------ small controls
const svg = (w, hh, inner) => h('span', { style: { display: 'inline-flex' }, html: `<svg width="${w}" height="${hh}" viewBox="0 0 ${w} ${hh}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>` });
const ICONS = {
  card: () => svg(18, 18, '<path d="M5 2.5h6l3.5 3.5v9a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5z"/><path d="M7.5 5v2M9.5 5v2M11.5 5.5v1.5"/>'),
  drive: () => svg(18, 18, '<rect x="2.5" y="6" width="13" height="7" rx="1.5"/><path d="M5 9.5h.01M13 9.5h-4"/>'),
  folder: () => svg(18, 18, '<path d="M2.5 5a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"/>'),
  plus: () => svg(18, 18, '<path d="M9 4v10M4 9h10"/>'),
  photos: () => svg(18, 18, '<rect x="2.5" y="3.5" width="13" height="11" rx="1.5"/><path d="M2.5 12l3.5-3.5 3 3 2-2 4 4"/><circle cx="12" cy="7" r="1.2"/>'),
  check: () => svg(12, 12, '<path d="M2.5 6.2l2.4 2.4 4.6-5" stroke-width="2"/>'),
  eject: () => svg(14, 14, '<path d="M3 8.5L7 4l4 4.5z"/><path d="M3 11h8"/>'),
};
function seg(options, selected, onSel, opts = {}) {
  return h('div', { class: 'd-seg', role: 'radiogroup', 'aria-label': opts.label || null },
    options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('button', { class: v === selected ? 'on' : '', role: 'radio', 'aria-checked': String(v === selected), disabled: !!opts.disabled, onclick: () => onSel(v) }, l); }));
}
function pills(options, selected, onSel) {
  return h('div', { class: 'd-pills' }, options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('button', { class: v === selected ? 'on' : '', 'aria-pressed': String(v === selected), onclick: () => onSel(v) }, l); }));
}
function switchRow(title, sub, on, onChange) {
  return h('button', { class: 'd-switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on), onclick: () => onChange(!on) },
    h('div', { class: 'd-grow' }, h('div', null, title), sub ? h('div', { class: 'd-note' }, sub) : null), h('span', { class: 't' }));
}
function tick(label, on, onChange, sub) {
  return h('button', { class: 'd-tick' + (on ? ' on' : ''), role: 'checkbox', 'aria-checked': String(!!on), onclick: () => onChange(!on) },
    h('span', { class: 'b' }, on ? ICONS.check() : null), h('span', { class: 'd-grow' }, h('div', null, label), sub ? h('div', { class: 'd-note' }, sub) : null));
}
function selectBox(options, value, onChange, opts = {}) {
  const sel = h('select', { class: 'd-input', 'aria-label': opts.label || null, disabled: !!opts.disabled, style: Object.assign({ width: '100%', background: 'var(--d-field)', border: '0' }, opts.style || {}) },
    options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: String(v), selected: String(v) === String(value) }, l); }));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

/**
 * Desktop slider row: name · track · value · ↺. Drag or click the track; double-click resets.
 * o: { name, min, max, step, get(), def, fmt(v), onInput(v) (while dragging), onSet(v) (final), locked, origin }
 */
function dSlider(o) {
  const step = o.step || 1, def = o.def != null ? o.def : 0;
  const origin = o.origin != null ? o.origin : clamp(def, o.min, o.max);
  const fmt = o.fmt || (v => signedInt(Math.round(v)));
  const snap = v => { const s = clamp(o.min + Math.round((v - o.min) / step) * step, o.min, o.max); return Math.round(s * 1000) / 1000; };
  const pct = v => (clamp(v, o.min, o.max) - o.min) / (o.max - o.min) * 100;
  const knob = h('div', { class: 'knob' }), zero = h('div', { class: 'zero', style: { left: pct(origin) + '%' } });
  const fill = h('div', { style: { position: 'absolute', top: '10px', height: '3px', borderRadius: '2px', background: 'var(--d-amber)' } });
  const track = h('div', { class: 'track', tabindex: o.locked ? -1 : 0, role: 'slider', 'aria-label': o.name, 'aria-valuemin': o.min, 'aria-valuemax': o.max },
    h('div', { class: 'bar', style: o.trackBg ? { background: o.trackBg } : null }), o.trackBg ? null : fill, zero, knob);
  const val = h('div', { class: 'v' }), rs = h('button', { class: 'rs', title: 'Reset ' + o.name, 'aria-label': 'Reset ' + o.name, onclick: () => set(def, true) }, '↺');
  const row = h('div', { class: 'd-sl' + (o.locked ? ' locked' : ''), title: o.locked && o.lockText ? o.lockText : null },
    h('div', { class: 'n', title: o.name }, o.name), track, val, rs);
  const upd = () => {
    const v = o.get(), changed = Math.abs(v - def) > step / 2;
    knob.style.left = pct(v) + '%';
    const a = Math.min(pct(v), pct(origin)), b = Math.max(pct(v), pct(origin));
    fill.style.left = a + '%'; fill.style.width = (b - a) + '%';
    val.textContent = fmt(v); val.classList.toggle('ch', changed); rs.classList.toggle('show', changed && !o.locked);
    track.setAttribute('aria-valuenow', v);
  };
  const set = (v, final) => {
    if (o.locked) return;
    v = snap(v);
    if (final) { o.onSet(v); } else if (v !== o.get()) { o.onInput ? o.onInput(v) : o.onSet(v); }
    upd();
  };
  const at = x => { const r = track.getBoundingClientRect(); return o.min + clamp((x - r.left) / Math.max(1, r.width), 0, 1) * (o.max - o.min); };
  let drag = null;
  // The panel is redrawn after each change, which used to drop the keyboard focus: the arrow keys then moved to the
  // next photo instead of nudging the slider just clicked. The last slider used gets its focus back after a redraw.
  if (D.slFocus === o.name && !o.locked) requestAnimationFrame(() => { const a = document.activeElement; if (track.isConnected && (!a || a === document.body)) track.focus({ preventScroll: true }); });
  track.addEventListener('focus', () => { D.slFocus = o.name; });
  track.addEventListener('pointerdown', e => {
    if (o.locked || e.button !== 0) return;
    D.slFocus = o.name; track.focus({ preventScroll: true });
    drag = { id: e.pointerId }; S.dragging = true;
    try { track.setPointerCapture(e.pointerId); } catch (_) { }
    set(at(e.clientX), false);
  });
  track.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) set(at(e.clientX), false); });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    const v = o.get();
    if (typeof dragEnded === 'function') dragEnded(); else S.dragging = false;
    o.onSet(v);
  };
  track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
  track.addEventListener('dblclick', () => set(def, true));
  track.addEventListener('keydown', e => {
    const k = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : 0;
    if (k) { e.preventDefault(); set(o.get() + k * step, true); }
  });
  upd(); live(upd);
  return row;
}
/** A slider bound to one numeric field of the editor params. */
function paramSlider(name, key, min, max, opts = {}) {
  const def = opts.def != null ? opts.def : M.DEF[key];
  return dSlider(Object.assign({
    name, min, max, step: opts.step || 1, def, get: () => S.params[key],
    onInput: v => updateParams(M.copy(S.params, { [key]: v })),
    onSet: v => { updateParams(M.copy(S.params, { [key]: v })); commit(); refreshEditor(); },
  }, opts));
}

/**
 * Collapsible section: ▾/▸ title, grey summary when closed, amber Reset when changed.
 * o: { id, title, summary, changed, onReset, body: () => [nodes], onToggle }
 */
function dSection(o) {
  const open = D.open.has(o.id);
  const confirm = SCREEN_OF[D.module] === 'editor' && typeof confirmRow === 'function' && !o.noConfirm;
  if (open && confirm) secSnapshot(o.id);
  const toggle = () => {
    // Closing by the title without pressing Done cancels this section's unconfirmed changes (Done keeps them).
    if (open && confirm) return secCancel(o.id, o.onToggle);
    open ? D.open.delete(o.id) : D.open.add(o.id); saveOpen();
    if (!open && confirm) { delete D.secSnap[o.id]; secSnapshot(o.id); }
    if (o.onToggle) o.onToggle(!open);
    render();
  };
  return h('div', { class: 'd-sec', 'data-sec': o.id },
    h('div', { class: 'd-sechead' },
      h('button', { onclick: toggle, 'aria-expanded': String(open) },
        h('span', { class: 'd-muted', style: { width: '10px' } }, open ? '▾' : '▸'),
        h('span', { class: 't' }, o.title),
        h('span', { class: 's' }, !open && o.summary ? o.summary : '')),
      o.changed && o.onReset ? h('button', { class: 'd-reset', onclick: o.onReset }, 'Reset') : null),
    open ? h('div', { class: 'd-secbody' }, o.body(), confirm ? confirmRow(o.id, o.onToggle) : null) : null);
}

// ------------------------------------------------------------------ editor preview (shared by Q Menu and Pro Edit)
function drawPreview() {
  if (!S.previewImg) return;
  if (S.previewCrop) { if (typeof drawCropPhoto === 'function') drawCropPhoto(); return; }
  if (EL.preview) imgToCanvas({ w: S.previewImg.w, h: S.previewImg.h, buf: S.previewImg.buf }, EL.preview);
  // Redrawn when the original picture itself changes: its geometry key alone is the same for two untouched photos,
  // so Before / After used to keep showing the previous photo.
  if (S.origImg && EL.orig && (EL.orig._key !== S.origKey || EL.orig._img !== S.origImg)) { imgToCanvas(S.origImg, EL.orig); EL.orig._key = S.origKey; EL.orig._img = S.origImg; }
  const c = document.querySelector('.d-stage .center'); if (c) c.remove();
  if (typeof layoutStage === 'function') layoutStage();
  updateBusy();
  if (D.onPreview) D.onPreview();
}
function updateBusy() {
  const b = document.getElementById('busy');
  if (b) b.innerHTML = S.rendering && !S.loading ? '<div class="spinner sm"></div>' : '';
}

/** Caption under the photo: file · film · DR · WB. */
function captionText() {
  const it = itemById(S.currentId), p = S.params;
  if (!it) return '';
  // The white balance as it really is: preset, then any shift (R/B fine-tune) and Temp / Tint (it said "As Shot" after these).
  let wb = M.WB_PRESETS[p.wb] ? M.WB_PRESETS[p.wb].label + (M.WB_PRESETS[p.wb].type === 'CUSTOM' || M.WB_PRESETS[p.wb].label === 'Kelvin' ? ' ' + p.kelvin + 'K' : '') : '';
  const sh = [p.wbShiftR ? (p.wbShiftR > 0 ? 'R+' : 'C+') + Math.abs(p.wbShiftR) : '', p.wbShiftB ? (p.wbShiftB > 0 ? 'B+' : 'Y+') + Math.abs(p.wbShiftB) : '',
    p.temp ? 'Temp ' + (p.temp > 0 ? '+' : '−') + Math.abs(Math.round(p.temp)) : '', p.tint ? 'Tint ' + (p.tint > 0 ? '+' : '−') + Math.abs(Math.round(p.tint)) : ''].filter(Boolean);
  if (sh.length) wb += ' (' + sh.join(' ') + ')';
  return [it.name, M.FILM_SIMS[p.sim].name + (p.simStrength < 1 ? ' ' + Math.round(p.simStrength * 100) + '%' : ''), M.DR_OPTIONS[p.dynamicRange] || '', 'WB ' + wb].filter(Boolean).join('  ·  ');
}

// A click anywhere but on a slider ends the slider's claim on the arrow keys.
document.addEventListener('pointerdown', e => { if (!(e.target.closest && e.target.closest('.d-sl .track'))) D.slFocus = null; }, true);
/** The photos the filmstrip shows: the same as the Library (closed RAW+JPG stacks as one photo), plus the photo
 *  being edited. It used to list every file, so half the cells were the hidden JPG halves of pairs and many stayed
 *  blank while 270+ thumbnails were made one by one. */
function stripItems() {
  let list = typeof libVisible === 'function' ? libVisible() : S.studio;
  if (S.currentId != null && !list.some(it => it.id === S.currentId)) { const cur = S.studio.find(it => it.id === S.currentId); if (cur) list = list.concat([cur]).sort((a, b) => S.studio.indexOf(a) - S.studio.indexOf(b)); }
  return list;
}
/** Filmstrip of the Library at the bottom of the editor. */
function filmstrip() {
  const strip = h('div', { class: 'd-strip', 'data-keep': 'strip', 'data-scrollto': '.on' },
    stripItems().map(it => {
      ensureThumb(it.id);
      const url = S.thumbs.get(it.id);
      return h('button', { class: it.id === S.currentId ? 'on' : '', 'data-strip': it.id, title: it.name, onclick: () => openInEditor(it.id, D.module) },
        url ? h('img', { src: url, alt: '', loading: 'lazy', draggable: false }) : null);
    }));
  strip.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { strip.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  return strip;
}

/** Called by the engine when a photo's thumbnail is ready. */
function updateStudioCell(id) {
  const url = S.thumbs.get(id);
  document.querySelectorAll('[data-cell="' + id + '"], [data-strip="' + id + '"]').forEach(el => {
    if (!url) return;
    let img = el.querySelector('img.th');
    if (!img) img = el.querySelector('img');
    if (!img) { img = h('img', { class: 'th', alt: '', draggable: false }); el.prepend(img); }
    img.src = url;
  });
}

/** Injects the web editor's styles (needed by the reused crop and curve widgets), before desk.css. */
async function injectWebStyles() {
  try {
    const r = await fetch('web/index.html');
    if (!r.ok) return;
    const text = await r.text();
    const m = text.match(/<style>([\s\S]*?)<\/style>/);
    if (!m) return;
    const st = document.createElement('style');
    st.textContent = m[1];
    const link = document.querySelector('link[href^="desk.css"]');
    document.head.insertBefore(st, link);
  } catch (_) { /* the desktop styles still work on their own */ }
}

/** Toast with any action button (the engine's toast only offers Undo). */
function deskToast(text, actionLabel, action, ms) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = h('div', { class: 'toast', role: 'status' }, h('span', { class: 'grow' }, text),
    action ? h('button', { onclick: () => { t.remove(); action(); } }, actionLabel) : null);
  appEl().append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), ms || (action ? 9000 : 4000));
}
