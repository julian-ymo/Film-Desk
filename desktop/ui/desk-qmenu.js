/* Lumora Film desktop — Q Menu: film simulations with live thumbnails, My Recipes,
   and the camera settings in collapsible sections (with the app-style White Balance box). */
'use strict';

D.qTab = 'film';
const thirds = t => {
  if (t === 0) return '±0';
  // Written "+2/3", "+1 1/3" (the ⅓ ⅔ characters are missing from the app's font and showed as "+%").
  const a = Math.abs(t), frac = ['', '1/3', '2/3'][a % 3], whole = Math.floor(a / 3) > 0 ? String(Math.floor(a / 3)) : '';
  return (t > 0 ? '+' : '−') + (whole && frac ? whole + ' ' + frac : whole || frac || '0');
};
const up = o => change(M.copy(S.params, o));

D.views.qmenu = () => editorView(qmLeft(), qmRight());

// ------------------------------------------------------------------ left: films and recipes
function qmLeft() {
  const tabs = h('div', { style: { padding: '12px 12px 8px' } }, seg([['film', 'Film Simulation'], ['recipes', 'My Recipes']], D.qTab, v => { D.qTab = v; render(); }));
  return h('div', { class: 'd-side' }, tabs, D.qTab === 'film' ? filmList() : recipeList());
}
function filmList() {
  const p = S.params;
  return h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '0 8px 12px', gap: '1px' }, 'data-keep': 'films', 'data-scrollto': '.d-film.on', role: 'radiogroup', 'aria-label': 'Film simulations' },
    M.FILM_SIMS.map((s, i) => {
      const cv = h('canvas', { 'data-simthumb': i });
      if (S.simThumbs[i]) paintThumb(cv, S.simThumbs[i]);
      const on = i === p.sim;
      return h('button', { class: 'd-film' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), title: s.description, onclick: () => { if (i !== S.params.sim) up({ sim: i }); } },
        h('div', { class: 'th', style: { background: s.swatch } }, cv),
        h('div', { class: 'nm' }, s.name),
        h('span', { class: 'cd' }, M.simCode(i)));
    }));
}
function recipeList() {
  const cur = M.withoutGeometry(S.params);
  return h('div', { class: 'd-col', style: { flex: '1', minHeight: 0 } },
    h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '0 8px 8px', gap: '2px' }, 'data-keep': 'recipes' },
      S.recipes.length ? S.recipes.map(r => {
        const on = M.equals(M.withoutGeometry(r.params), cur);
        const picked = D.recipeSel.has(r.id);
        return h('div', { class: 'd-row', style: { gap: '2px' } },
          h('button', { class: 'd-recipe' + (on ? ' on' : '') + (picked ? ' picked' : ''), title: 'Apply “' + r.name + '” · ' + MOD_KEY + 'click to select several for sharing',
            onclick: e => { if (e.ctrlKey || e.metaKey) { picked ? D.recipeSel.delete(r.id) : D.recipeSel.add(r.id); render(); return; } D.recipeSel = new Set([r.id]); applyRecipeHere(r); } },
            h('div', { style: { fontWeight: 600, color: on ? 'var(--d-amber-2)' : null } }, r.name),
            h('div', { class: 'sum' }, M.FILM_SIMS[r.params.sim].short.toUpperCase() + '  ' + M.summary(r.params))),
          // Rename and delete beside each recipe. The delete button used to be pushed past the panel's edge by the
          // long summary line, so it could not be seen, and there was no way to rename a recipe.
          h('button', { class: 'd-muted', style: { padding: '6px 4px', fontSize: '13px', flex: 'none' }, title: 'Rename “' + r.name + '”', 'aria-label': 'Rename ' + r.name, onclick: () => renameRecipeDesk(r) }, '✎'),
          h('button', { class: 'd-muted', style: { padding: '6px 6px', fontSize: '15px', flex: 'none' }, title: 'Delete “' + r.name + '”', 'aria-label': 'Delete ' + r.name, onclick: () => deleteRecipeUndo(r) }, '×'));
      }) : h('div', { class: 'd-note', style: { padding: '8px' } }, 'No recipes yet. Make a look you like, then save it as a recipe.')),
    h('div', { style: { padding: '10px 12px 6px' } },
      h('button', { class: 'd-btn', style: { width: '100%' }, disabled: !hasImage(), onclick: saveRecipeDesk }, '+ Save current as recipe')),
    h('div', { class: 'd-col', style: { padding: '10px 12px 14px', borderTop: '1px solid var(--d-line)', gap: '6px' } },
      h('div', { class: 'd-cap' }, 'Share recipes'),
      h('div', { class: 'd-row', style: { gap: '6px' } },
        h('button', { class: 'd-btn d-grow', onclick: importRecipeFiles }, 'Import…'),
        h('button', { class: 'd-btn d-grow' + (D.recipeSel.size ? ' amber' : ''), disabled: !D.recipeSel.size, onclick: shareSelectedRecipes }, D.recipeSel.size > 1 ? 'Share ' + D.recipeSel.size + ' selected' : 'Share selected')),
      h('div', { class: 'd-note' }, D.shareMsg || 'Recipes save as small .lumora files. They open in Lumora on Android and on other PCs and Macs.')));
}
// ------------------------------------------------------------------ share recipes (.lumora files, same text as the Android app's "Share recipe")
D.recipeSel = new Set();
const recipeShareText = r => 'Lumora Film recipe "' + r.name + '"\n' + JSON.stringify({ name: r.name, params: M.toJson(M.withoutGeometry(r.params)) });
function recipeFromText(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(text.slice(a, b + 1));
    if (!o || typeof o.params !== 'object') return null;
    const params = M.withoutGeometry(M.fromJson(o.params));
    return { name: String(o.name || 'Recipe').slice(0, 60), params };
  } catch (_) { return null; }
}
async function shareSelectedRecipes() {
  const list = S.recipes.filter(r => D.recipeSel.has(r.id));
  if (!list.length) { D.shareMsg = 'Pick a recipe first'; render(); return; }
  const safe = n => String(n).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Recipe';
  if (DESK && DESK.chooseDir) {
    const dir = await DESK.chooseDir('Save recipes to…');
    if (!dir) return;
    for (const r of list) await DESK.saveFile({ dir, subfolder: '', name: safe(r.name) + '.lumora', ifExists: 'new', bytes: new TextEncoder().encode(recipeShareText(r)) });
    D.shareMsg = (list.length === 1 ? 'Saved ' + safe(list[0].name) + '.lumora' : 'Saved ' + list.length + ' .lumora files') + ' — open on the Android app or send to a friend';
    if (DESK.openPath) toast(D.shareMsg, null);
  } else {
    list.forEach(r => download(new Blob([recipeShareText(r)], { type: 'text/plain' }), safe(r.name) + '.lumora'));
    D.shareMsg = 'Downloaded ' + list.length + ' .lumora file' + (list.length > 1 ? 's' : '');
  }
  render();
}
function importRecipeFiles() {
  const inp = h('input', { type: 'file', accept: '.lumora,.txt,.json', multiple: true, style: { display: 'none' } });
  inp.addEventListener('change', async () => {
    const added = [];
    for (const f of Array.from(inp.files || [])) {
      const r = recipeFromText(await f.text());
      if (r) { r.id = Date.now() + added.length; S.recipes.push(r); added.push(r); }
    }
    inp.remove();
    if (!added.length) { D.shareMsg = 'No recipe found in that file'; render(); return; }
    saveRecipes();
    D.recipeSel = new Set(added.map(r => r.id));
    D.shareMsg = (added.length === 1 ? 'Imported “' + added[0].name + '”' : 'Imported ' + added.length + ' recipes') + ' · added to My Recipes';
    render();
  });
  document.body.append(inp); inp.click();
}
function applyRecipeHere(r) {
  if (!hasImage()) return;
  change(M.withGeometryOf(r.params, S.params));
  toast('Applied “' + r.name + '”', () => undo());
}
function deleteRecipeUndo(r) {
  const at = S.recipes.indexOf(r);
  deleteRecipe(r);
  toast('Deleted “' + r.name + '”', () => { S.recipes.splice(Math.max(0, at), 0, r); saveRecipes(); render(); });
}
function renameRecipeDesk(r) {
  const inp = h('input', { class: 'field', maxlength: 60, value: r.name, 'aria-label': 'Recipe name' });
  const save = () => { const v = inp.value.trim(); if (!v || v === r.name) return; const old = r.name; r.name = v; saveRecipes(); render(); toast('Renamed “' + old + '” to “' + v + '”'); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { closeOverlays(); save(); } });
  dialog('Rename recipe', inp, [{ label: 'Cancel', color: C.muted, onclick: () => {} }, { label: 'Rename', onclick: save }]);
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}
function saveRecipeDesk() {
  if (!hasImage()) return;
  const inp = h('input', { class: 'field', maxlength: 60, placeholder: 'e.g. Street Chrome', 'aria-label': 'Recipe name' });
  const save = () => { commit(); saveRecipe(inp.value); D.qTab = 'recipes'; render(); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { closeOverlays(); save(); } });
  dialog('Save as recipe', inp, [{ label: 'Cancel', color: C.muted, onclick: () => {} }, { label: 'Save', onclick: save }]);
}

// ------------------------------------------------------------------ right: camera settings
function qmRight() {
  const p = S.params, z = M.DEF, t = M.effectiveTone(p), drp = p.dRangePriority > 0;
  const lockTone = drp ? M.lockReason('dr', p) : null;
  const camChanged = !M.equals(M.resetCamera(p), p);
  const sections = [
    dSection({ id: 'qm:film', title: 'Film Simulation', summary: M.FILM_SIMS[p.sim].short + (p.simStrength < 1 ? ' · ' + Math.round(p.simStrength * 100) + '%' : ''),
      changed: p.sim !== z.sim || p.simStrength !== 1, onReset: () => up({ sim: z.sim, simStrength: 1 }),
      body: () => [
        h('div', null, h('div', { style: { fontWeight: 600 } }, M.FILM_SIMS[p.sim].name), h('div', { class: 'd-note' }, M.FILM_SIMS[p.sim].description)),
        dSlider({ name: 'Strength', min: 0, max: 100, step: 1, def: 100, origin: 100, fmt: v => Math.round(v) + '%', get: () => Math.round(S.params.simStrength * 100),
          onInput: v => updateParams(M.copy(S.params, { simStrength: v / 100 })), onSet: v => { updateParams(M.copy(S.params, { simStrength: v / 100 })); commit(); refreshEditor(); } }),
      ] }),
    dSection({ id: 'qm:exp', title: 'Exposure & Tone',
      summary: thirds(p.exposureThirds) + ' EV · ' + M.DR_OPTIONS[t.dr] + (drp ? ' · DRP ' + M.DRP_OPTIONS[p.dRangePriority] : '') + ' · H' + M.signed(t.highlight, 0.5) + ' S' + M.signed(t.shadow, 0.5),
      changed: ['exposureThirds', 'dynamicRange', 'dRangePriority', 'highlight', 'shadow'].some(k => p[k] !== z[k]),
      onReset: () => up({ exposureThirds: z.exposureThirds, dynamicRange: z.dynamicRange, dRangePriority: z.dRangePriority, highlight: z.highlight, shadow: z.shadow }),
      body: () => [
        paramSlider('Exposure', 'exposureThirds', -9, 9, { fmt: thirds }),
        h('div', { class: 'd-sub d-muted' }, 'Dynamic Range'),
        seg(M.DR_OPTIONS.map((l, i) => [i, l]), drp ? t.dr : p.dynamicRange, v => up({ dynamicRange: v }), { disabled: drp }),
        h('div', { class: 'd-sub d-muted' }, 'D-Range Priority'),
        seg(M.DRP_OPTIONS.map((l, i) => [i, l]), p.dRangePriority, v => up({ dRangePriority: v })),
        paramSlider('Highlight', 'highlight', -2, 4, { step: 0.5, fmt: v => M.signed(v, 0.5), locked: drp, lockText: lockTone, get: () => drp ? M.effectiveTone(S.params).highlight : S.params.highlight }),
        paramSlider('Shadow', 'shadow', -2, 4, { step: 0.5, fmt: v => M.signed(v, 0.5), locked: drp, lockText: lockTone, get: () => drp ? M.effectiveTone(S.params).shadow : S.params.shadow }),
        drp ? h('div', { class: 'd-note' }, 'Dynamic Range, Highlight and Shadow are set by D-Range Priority. Turn it off to change them.') : null,
      ] }),
    dSection({ id: 'qm:wb', title: 'White Balance', summary: wbLabel(p) + (p.wbShiftR || p.wbShiftB ? ' · ' + shiftWords(p) : ''),
      changed: p.wb !== z.wb || p.kelvin !== z.kelvin || p.wbShiftR || p.wbShiftB, onReset: resetWb, body: () => [wbBox()] }),
    dSection({ id: 'qm:color', title: 'Color', summary: 'Color ' + M.signed(p.color) + ' · CC ' + M.CHROME_OPTIONS[p.colorChrome] + ' · Blue ' + M.CHROME_OPTIONS[p.colorChromeBlue],
      changed: p.color !== z.color || p.colorChrome !== z.colorChrome || p.colorChromeBlue !== z.colorChromeBlue,
      onReset: () => up({ color: z.color, colorChrome: z.colorChrome, colorChromeBlue: z.colorChromeBlue }),
      body: () => [
        paramSlider('Color', 'color', -4, 4),
        h('div', { class: 'd-sub d-muted' }, 'Color Chrome'), seg(M.CHROME_OPTIONS.map((l, i) => [i, l]), p.colorChrome, v => up({ colorChrome: v })),
        h('div', { class: 'd-sub d-muted' }, 'Color Chrome FX Blue'), seg(M.CHROME_OPTIONS.map((l, i) => [i, l]), p.colorChromeBlue, v => up({ colorChromeBlue: v })),
      ] }),
    dSection({ id: 'qm:grain', title: 'Grain', summary: M.GRAIN_OPTIONS[p.grain], changed: p.grain !== z.grain, onReset: () => up({ grain: z.grain }),
      body: () => [seg(['Off', 'Weak·S', 'Weak·L', 'Strong·S', 'Strong·L'].map((l, i) => [i, l]), p.grain, v => up({ grain: v }))] }),
    dSection({ id: 'qm:detail', title: 'Detail', summary: 'Sharp ' + M.signed(p.sharpness) + ' · NR ' + M.signed(p.noiseReduction) + ' · Clarity ' + M.signed(p.clarity),
      changed: p.sharpness !== z.sharpness || p.noiseReduction !== z.noiseReduction || p.clarity !== z.clarity,
      onReset: () => up({ sharpness: z.sharpness, noiseReduction: z.noiseReduction, clarity: z.clarity }),
      body: () => [paramSlider('Sharpness', 'sharpness', -4, 4), paramSlider('High ISO NR', 'noiseReduction', -4, 4), paramSlider('Clarity', 'clarity', -5, 5)] }),
    dSection({ id: 'qm:mono', title: 'Monochrome', summary: M.isMono(p.sim) ? 'WC ' + M.signed(p.monoWC) + ' · MG ' + M.signed(p.monoMG) : 'B&W films only',
      changed: p.monoWC !== 0 || p.monoMG !== 0, onReset: () => up({ monoWC: 0, monoMG: 0 }),
      body: () => {
        const lock = M.lockReason('mwc', p);
        return [paramSlider('Warm / Cool', 'monoWC', -9, 9, { locked: !!lock, lockText: lock }), paramSlider('Magenta / Green', 'monoMG', -9, 9, { locked: !!lock, lockText: lock }),
          lock ? h('div', { class: 'd-note' }, lock) : null];
      } }),
    dSection({ id: 'qm:skin', title: 'Smooth Skin', summary: M.SKIN_OPTIONS[p.smoothSkin], changed: p.smoothSkin !== z.smoothSkin, onReset: () => up({ smoothSkin: z.smoothSkin }),
      body: () => [seg(M.SKIN_OPTIONS.map((l, i) => [i, l]), p.smoothSkin, v => up({ smoothSkin: v }))] }),
  ];
  return h('div', { class: 'd-right' },
    h('div', { class: 'd-row', style: { padding: '12px 16px', gap: '8px' } }, h('div', { class: 'd-cap d-grow' }, 'Q Menu'),
      h('button', { class: 'd-reset', style: camChanged ? null : { visibility: 'hidden' }, onclick: () => { change(M.resetCamera(S.params)); toast('Reset the Q Menu settings', () => undo()); } }, 'Reset all')),
    h('div', { class: 'd-scroll d-col', style: { flex: '1' }, 'data-keep': 'qmright' }, sections, h('div', { class: 'd-sec' })),
    h('div', { style: { padding: '12px 16px 14px', borderTop: '1px solid var(--d-line)' } },
      h('button', { class: 'd-btn', style: { width: '100%', padding: '9px' }, disabled: !hasImage(), onclick: saveRecipeDesk }, 'Save as recipe')));
}

// ------------------------------------------------------------------ White Balance box (as in the app)
const WB_SHORTS = ['SHOT', 'AUTO', '☀', 'SHD', 'F1', 'F2', 'F3', 'INC', 'UW', 'K'];
const WB_LABELS = ['As Shot', 'Auto', 'Daylight', 'Shade', 'Fluor. 1', 'Fluor. 2', 'Fluor. 3', 'Incand.', 'Underwater', 'Kelvin'];
const wbLabel = p => (WB_LABELS[p.wb] || M.WB_PRESETS[p.wb].label) + (M.WB_PRESETS[p.wb].type === 'CUSTOM' ? ' ' + p.kelvin + 'K' : '');
function shiftWords(p) {
  const r = p.wbShiftR, b = p.wbShiftB;
  if (!r && !b) return 'Centre';
  return [r ? (r > 0 ? 'Red ' : 'Cyan ') + Math.abs(r) : null, b ? (b > 0 ? 'Blue ' : 'Yellow ') + Math.abs(b) : null].filter(Boolean).join(' · ');
}
function resetWb() { const z = M.DEF; up({ wb: z.wb, kelvin: z.kelvin, wbShiftR: 0, wbShiftB: 0 }); }
function wbBox() {
  const p = S.params, custom = M.WB_PRESETS[p.wb].type === 'CUSTOM';
  const head = h('div', { class: 'd-row', style: { gap: '8px' } }, h('span', { style: { fontWeight: 700 } }, 'White Bal.'),
    h('span', { class: 'd-grow d-mono d-muted', style: { fontSize: '11px', textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }));
  const headUpd = () => { head.lastChild.textContent = [WB_LABELS[S.params.wb], M.WB_PRESETS[S.params.wb].type === 'CUSTOM' ? S.params.kelvin + 'K' : null, shiftWords(S.params)].filter(Boolean).join(' · '); };
  headUpd(); live(headUpd);
  const presets = h('div', { class: 'd-wbrow', 'data-keep': 'wbrow', 'data-scrollto': 'button.on' }, M.WB_PRESETS.map((w, i) =>
    h('button', { class: p.wb === i ? 'on' : '', 'aria-pressed': String(p.wb === i), title: w.label, onclick: () => up({ wb: i }) },
      h('div', { class: 'c' }, WB_SHORTS[i]), h('div', { class: 'l' }, WB_LABELS[i]))));
  const words = h('div', { class: 'd-note', style: { minHeight: '15px' } });
  const wordsUpd = () => { words.textContent = shiftWords(S.params); };
  wordsUpd(); live(wordsUpd);
  return h('div', { class: 'd-wb' }, head, presets,
    custom ? dSlider({ name: 'Kelvin', min: 2500, max: 10000, step: 100, def: M.DEF.kelvin, origin: 5500, fmt: v => Math.round(v) + 'K', get: () => S.params.kelvin,
      trackBg: 'linear-gradient(90deg, #FF9A3C, #FFF1D8 40%, #BFD8FF 70%, #6FA0FF)',
      onInput: v => updateParams(M.copy(S.params, { kelvin: v })), onSet: v => { updateParams(M.copy(S.params, { kelvin: v })); commit(); refreshEditor(); } }) : null,
    h('div', { class: 'd-row', style: { gap: '14px', alignItems: 'flex-start' } },
      shiftGrid(),
      h('div', { class: 'd-col', style: { gap: '7px', flex: '1', minWidth: 0 } }, h('div', { class: 'd-cap' }, 'WB Shift'),
        stepper('R', '#FF5A5A', 'wbShiftR'), stepper('B', '#5A8CFF', 'wbShiftB'), words)),
    h('div', { class: 'd-row', style: { height: '40px' } },
      h('button', { class: 'd-btn outline', onclick: resetWb }, 'Reset'), h('div', { class: 'd-grow' }),
      h('button', { class: 'd-btn amber', style: { padding: '6px 18px' }, onclick: () => { commit(); D.open.delete('qm:wb'); saveOpen(); render(); } }, 'Done')));
}
function stepper(label, color, key) {
  const val = h('div', { class: 'val' });
  const minus = h('button', { 'aria-label': label + ' shift down', onclick: () => up({ [key]: Math.max(-9, S.params[key] - 1) }) }, '−');
  const plus = h('button', { 'aria-label': label + ' shift up', onclick: () => up({ [key]: Math.min(9, S.params[key] + 1) }) }, '+');
  const upd = () => { const v = S.params[key]; val.textContent = M.signed(v); val.style.color = v ? 'var(--d-amber)' : ''; minus.disabled = v <= -9; plus.disabled = v >= 9; };
  upd(); live(upd);
  return h('div', { class: 'd-step' }, h('span', { class: 'k', style: { color } }, label), minus, val, plus);
}
/** Dotted B/Y/C/R grid: click or drag to place the dot (−9…+9 both ways). */
function shiftGrid() {
  const SIZE = 118, PAD = 8, cell = (SIZE - 2 * PAD) / 18;
  const dot = h('div', { class: 'dot' });
  const place = () => {
    const r = S.params.wbShiftR, b = S.params.wbShiftB;
    dot.style.left = (PAD + (r + 9) * cell) + 'px'; dot.style.top = (PAD + (9 - b) * cell) + 'px';
    dot.style.background = r || b ? 'var(--d-amber)' : '#fff';
  };
  const lb = (t, color, css) => h('div', { class: 'lb', style: Object.assign({ color }, css) }, t);
  const pad = h('div', { class: 'd-pad2', role: 'application', tabindex: 0, 'aria-label': 'White balance shift: click to place' },
    h('div', { class: 'ax', style: { left: '50%', top: PAD + 'px', bottom: PAD + 'px', width: '1px' } }),
    h('div', { class: 'ax', style: { top: '50%', left: PAD + 'px', right: PAD + 'px', height: '1px' } }),
    lb('B', '#5A8CFF', { top: '1px', left: '50%', transform: 'translateX(-50%)' }), lb('Y', '#FFD24D', { bottom: '1px', left: '50%', transform: 'translateX(-50%)' }),
    lb('C', '#4FD1D9', { left: '2px', top: '50%', transform: 'translateY(-50%)' }), lb('R', '#FF5A5A', { right: '2px', top: '50%', transform: 'translateY(-50%)' }),
    dot);
  const at = e => {
    const rc = pad.getBoundingClientRect();
    return [clamp(Math.round((e.clientX - rc.left - PAD) / cell - 9), -9, 9), clamp(Math.round(9 - (e.clientY - rc.top - PAD) / cell), -9, 9)];
  };
  let down = false;
  const setXY = (x, y) => { if (x !== S.params.wbShiftR || y !== S.params.wbShiftB) updateParams(M.copy(S.params, { wbShiftR: x, wbShiftB: y })); place(); };
  pad.addEventListener('pointerdown', e => { if (e.button !== 0) return; down = true; S.dragging = true; try { pad.setPointerCapture(e.pointerId); } catch (_) { } setXY(...at(e)); });
  pad.addEventListener('pointermove', e => { if (down) setXY(...at(e)); });
  const end = () => { if (!down) return; down = false; dragEnded(); commit(); refreshEditor(); };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end);
  pad.addEventListener('dblclick', () => up({ wbShiftR: 0, wbShiftB: 0 }));
  pad.addEventListener('keydown', e => {
    const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (m) { e.preventDefault(); up({ wbShiftR: clamp(S.params.wbShiftR + m[0], -9, 9), wbShiftB: clamp(S.params.wbShiftB + m[1], -9, 9) }); }
  });
  place(); live(place);
  return pad;
}
