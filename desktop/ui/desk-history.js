/* Lumora Film desktop — edit confirmation per section (Cancel / ✓ Done), History (every change, click to go back)
   and Snapshots (named versions of a photo's edits, saved with the photo). */
'use strict';

// ------------------------------------------------------------------ what changed (names for History)
const PARAM_NAMES = {
  sim: 'Film simulation', simStrength: 'Film strength', exposureThirds: 'Exposure', grain: 'Grain', colorChrome: 'Color Chrome', colorChromeBlue: 'Color Chrome Blue',
  wb: 'White balance', kelvin: 'Kelvin', wbShiftR: 'WB shift', wbShiftB: 'WB shift', dynamicRange: 'Dynamic range', dRangePriority: 'D-Range priority',
  highlight: 'Highlight tone', shadow: 'Shadow tone', color: 'Color', sharpness: 'Sharpening', noiseReduction: 'Noise reduction', clarity: 'Clarity',
  monoWC: 'Mono warm/cool', monoMG: 'Mono magenta/green', smoothSkin: 'Smooth skin', contrast: 'Contrast', highlights: 'Highlights', shadows: 'Shadows',
  whites: 'Whites', blacks: 'Blacks', temp: 'Temp', tint: 'Tint', vibrance: 'Vibrance', saturation: 'Saturation', fade: 'Fade', vignette: 'Vignette',
  glow: 'Glow', glowStyle: 'Glow style', glowThreshold: 'Glow threshold', glowSize: 'Glow size', glowWarmth: 'Glow warmth',
  hslHue: 'Color Mixer hue', hslSat: 'Color Mixer saturation', hslLum: 'Color Mixer luminance',
  curveY: 'Tone curve', curveR: 'Tone curve red', curveG: 'Tone curve green', curveB: 'Tone curve blue', curveLinked: 'Tone curve', curveMix: 'Tone curve mix',
  softLow: 'Soft clip', softHigh: 'Soft clip', softLS: 'Soft clip', softHS: 'Soft clip', softLink: 'Soft clip', softRGB: 'Soft clip',
  aspect: 'Crop ratio', aspectFlip: 'Crop orientation', rotation: 'Rotate', flipH: 'Flip', straighten: 'Straighten', cropL: 'Crop', cropT: 'Crop', cropR: 'Crop', cropB: 'Crop',
  'desk.persp': 'Perspective', 'desk.grade': 'Color grading', 'desk.tex': 'Texture', 'desk.masks': 'Masks', 'desk.subj': 'Subject perspective',
  'desk.fx': 'Effects', 'desk.heal': 'Healing', 'desk.lens': 'Lens corrections', 'desk.point': 'Point color', 'desk.dn': 'AI Denoise',
};
const jsonEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Top-level keys (and params.desk parts as 'desk.<part>') that differ between two edits. */
function diffKeys(a, b) {
  const out = [];
  const keys = new Set(Object.keys(a || {}).concat(Object.keys(b || {})));
  keys.forEach(k => {
    if (k === 'desk') {
      const da = (a && a.desk) || {}, db = (b && b.desk) || {};
      new Set(Object.keys(da).concat(Object.keys(db))).forEach(part => { if (!jsonEq(da[part], db[part])) out.push('desk.' + part); });
    } else if (!jsonEq(a ? a[k] : undefined, b ? b[k] : undefined)) out.push(k);
  });
  return out;
}
function valueText(k, p) {
  const v = p[k];
  if (k === 'sim') return (M.FILM_SIMS[v] || {}).short || '';
  if (k === 'exposureThirds') return (v > 0 ? '+' : v < 0 ? '−' : '') + (Math.abs(v) / 3).toFixed(1).replace(/\.0$/, '');
  if (typeof v === 'number' && !/^crop|^aspect/.test(k)) return (v > 0 && k !== 'kelvin' ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 100) / 100);
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  return '';
}
function changeLabel(a, b) {
  const ks = diffKeys(a, b);
  if (!ks.length) return null;
  const names = Array.from(new Set(ks.map(k => PARAM_NAMES[k] || k)));
  if (M.isDefault(b) && !M.isDefault(a)) return { n: 'Reset all', v: '' };
  if (names.length === 1) return { n: names[0], v: ks.length === 1 ? valueText(ks[0], b) : '' };
  if (names.length <= 3) return { n: names.join(', '), v: '' };
  return { n: 'Pasted / changed ' + names.length + ' settings', v: '' };
}

// ------------------------------------------------------------------ section confirm: snapshot on open, Cancel restores
D.secSnap = {};   // section id → edits when it was opened
D.secKeys = {};   // section id → keys changed while working in it
D.secPhoto = null;
D.activeSec = null;
document.addEventListener('pointerdown', e => { const s = e.target.closest && e.target.closest('.d-sec[data-sec]'); D.activeSec = s ? s.dataset.sec : D.activeSec; }, true);
document.addEventListener('focusin', e => { const s = e.target.closest && e.target.closest('.d-sec[data-sec]'); if (s) D.activeSec = s.dataset.sec; }, true);
function secSync() {
  if (D.secPhoto !== S.currentId) { D.secSnap = {}; D.secKeys = {}; D.secPhoto = S.currentId; }
}
function secSnapshot(id) { secSync(); if (!D.secSnap[id]) { D.secSnap[id] = S.params; D.secKeys[id] = new Set(); } }
function secPending(id) {
  const snap = D.secSnap[id], keys = D.secKeys[id];
  if (!snap || !keys || !keys.size) return false;
  const d = new Set(diffKeys(snap, S.params));
  return [...keys].some(k => d.has(k));
}
function secClose(id, onToggle) {
  D.open.delete(id); saveOpen();
  delete D.secSnap[id]; delete D.secKeys[id];
  if (onToggle) onToggle(false);
  render();
}
function secCancel(id, onToggle) {
  const snap = D.secSnap[id], keys = D.secKeys[id];
  if (snap && keys && keys.size) {
    let p = M.copy(S.params);
    keys.forEach(k => {
      if (k.startsWith('desk.')) { const part = k.slice(5); p = M.withDesk(p, part, snap.desk && snap.desk[part] ? snap.desk[part] : null); }
      else if (snap[k] === undefined) delete p[k];
      else p[k] = JSON.parse(JSON.stringify(snap[k]));
    });
    if (!M.equals(p, S.params)) { D.nextHistLabel = 'Cancelled ' + ((document.querySelector('[data-sec="' + id + '"] .t') || {}).textContent || 'changes'); change(p); D.nextHistLabel = null; }
  }
  secClose(id, onToggle);
}
function confirmRow(id, onToggle) {
  const pending = secPending(id);
  return h('div', { class: 'd-confirm' },
    h('span', { class: 'd-grow', style: { fontSize: '11px', color: pending ? 'var(--d-amber)' : 'var(--d-muted)' } }, pending ? 'Not confirmed yet · closing cancels' : 'No new changes'),
    h('button', { class: 'd-btn', 'aria-label': 'Cancel changes', onclick: () => secCancel(id, onToggle) }, 'Cancel'),
    h('button', { class: 'd-btn' + (pending ? ' amber' : ''), 'aria-label': 'Confirm', onclick: () => secClose(id, onToggle) }, '✓ Done'));
}
// Remember which section each change belongs to (the one being worked in).
// eslint-disable-next-line no-global-assign
updateParams = (function (orig) {
  return function (p) {
    const prev = S.params;
    orig(p);
    if (S.params === prev || SCREEN_OF[D.module] !== 'editor') return;
    secSync();
    const id = D.activeSec;
    if (id && D.open.has(id) && D.secSnap[id]) diffKeys(prev, S.params).forEach(k => D.secKeys[id].add(k));
  };
})(updateParams);

// ------------------------------------------------------------------ History: every committed change of the open photo
const histByPhoto = new Map(); // id → { steps: [{ n, v, p }], at }
function histOf(id = S.currentId) {
  let h0 = histByPhoto.get(id);
  if (!h0) {
    const it = itemById(id);
    const start = (it && it.params) ? it.params : M.defaults();
    h0 = { steps: [{ n: M.isDefault(start) ? 'Original' : 'Opened', v: '', p: start }], at: 0 };
    histByPhoto.set(id, h0);
  }
  return h0;
}
let histJump = false;
// eslint-disable-next-line no-global-assign
commit = (function (orig) {
  return function () {
    const before = S.committed;
    orig();
    if (histJump || S.currentId == null || S.committed === before) return;
    const H = histOf(), last = H.steps[H.at];
    const lab = D.nextHistLabel ? { n: D.nextHistLabel, v: '' } : changeLabel(last ? last.p : before, S.committed);
    if (!lab) return;
    H.steps = H.steps.slice(0, H.at + 1);
    H.steps.push({ n: lab.n, v: lab.v, p: S.committed });
    if (H.steps.length > 300) H.steps.shift();
    H.at = H.steps.length - 1;
    if (D.module === 'pro' && D.proTab === 'history') requestAnimationFrame(() => { if (!S.dragging) render(); });
  };
})(commit);
// Undo / redo move through History too.
['undo', 'redo'].forEach(name => {
  const orig = window[name];
  window[name] = function () {
    histJump = true;
    try { orig(); } finally { histJump = false; }
    const H = histOf(), i = H.steps.map(s => s.p).lastIndexOf(S.params);
    if (i >= 0) H.at = i; else { const j = H.steps.findIndex(s => M.equals(s.p, S.params)); if (j >= 0) H.at = j; }
  };
});
function histGo(i) {
  const H = histOf(), s = H.steps[i];
  if (!s) return;
  histJump = true;
  try { updateParams(s.p); commit(); } finally { histJump = false; }
  H.at = i;
  refreshEditor(); render();
}

// ------------------------------------------------------------------ Snapshots (saved with the photo)
function snapshotsOf(it) { const L = libOf(it); if (!Array.isArray(L.snaps)) L.snaps = []; return L.snaps; }
function saveSnapshot() {
  const it = itemById(S.currentId);
  if (!it) return;
  commit(); flushSave();
  const list = snapshotsOf(it);
  const inp = h('input', { class: 'field', maxlength: 60, value: 'Snapshot ' + (list.length + 1), 'aria-label': 'Snapshot name' });
  const ok = () => { list.push({ name: inp.value.trim() || 'Snapshot ' + (list.length + 1), at: Date.now(), params: M.toJson(S.params) }); storeItem(it); render(); toast('Snapshot saved'); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { closeOverlays(); ok(); } });
  dialog('Save snapshot', inp, [{ label: 'Cancel', color: C.muted, onclick: () => {} }, { label: 'Save', onclick: ok }]);
}
function useSnapshot(sn) {
  const p = M.fromJson(sn.params);
  if (!p) return;
  change(p);
  toast('Switched to “' + sn.name + '”', () => undo());
}
function snapshotMenu(e, it, sn) {
  e.preventDefault();
  const list = snapshotsOf(it);
  popupMenu(e.currentTarget, [
    { label: 'Update with current edits', onclick: () => { commit(); sn.params = M.toJson(S.params); sn.at = Date.now(); storeItem(it); render(); toast('Updated “' + sn.name + '”'); } },
    { label: 'Delete', onclick: () => { const i = list.indexOf(sn); list.splice(i, 1); storeItem(it); render(); toast('Deleted “' + sn.name + '”', () => { list.splice(i, 0, sn); storeItem(it); render(); }); } },
  ]);
}
const whenText = t => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? 'Today ' + timeText(t) : dateText(t); };
function historyTab() {
  const it = itemById(S.currentId);
  if (!it) return null;
  const H = histOf(), shots = snapshotsOf(it);
  const steps = H.steps.map((s, i) => h('button', { class: 'd-hstep' + (i === H.at ? ' on' : '') + (i > H.at ? ' future' : ''), onclick: () => histGo(i) },
    h('span', { class: 'd-mono i' }, String(i + 1)), h('span', { class: 'd-grow' }, s.n), h('span', { class: 'd-mono v' }, s.v))).reverse();
  return h('div', { class: 'd-col', style: { padding: '4px 16px 16px', gap: '6px' } },
    h('div', { class: 'd-row' }, h('span', { class: 'd-cap d-grow' }, 'Snapshots'), h('button', { class: 'd-amber', style: { fontSize: '12px' }, onclick: saveSnapshot }, '+ Save snapshot')),
    shots.length ? shots.map(sn => h('button', { class: 'd-snap', onclick: () => useSnapshot(sn), oncontextmenu: e => snapshotMenu(e, it, sn), title: 'Click to switch · right-click for more' },
      h('span', { class: 'th', style: S.thumbs.get(it.id) ? { backgroundImage: 'url(' + S.thumbs.get(it.id) + ')' } : null }),
      h('span', { class: 'd-grow' }, sn.name), h('span', { class: 'd-mono d-muted', style: { fontSize: '10px' } }, whenText(sn.at))))
      : h('div', { class: 'd-note' }, 'Save a version of this edit to come back to it later.'),
    h('div', { class: 'd-row', style: { marginTop: '10px' } }, h('span', { class: 'd-cap d-grow' }, 'History'), h('span', { class: 'd-mono d-muted', style: { fontSize: '10px' } }, 'click a step to go back')),
    h('div', { class: 'd-col' }, steps),
    h('div', { class: 'd-note' }, H.at < H.steps.length - 1 ? 'Showing step ' + (H.at + 1) + '. A new edit replaces the greyed steps — or click the top step to come back.'
      : 'Every change is listed here. ' + MOD_KEY + 'Z / ' + (IS_MAC ? '⇧⌘Z' : 'Ctrl+Y') + ' also step through it.'));
}
