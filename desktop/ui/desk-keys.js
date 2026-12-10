/* Lumora Film desktop — keyboard shortcuts: every action with Lightroom Classic defaults or the Lumora classic set,
   your own map (record keys, clash warning within the same area), Windows / Mac names, import / export .lumorakeys.
   All key presses go through runShortcut(); the app menu's Copy / Paste / Select All / Undo / Redo too. */
'use strict';

const KEY_ACTIONS = [
  ['import', 'Import photos', 'App'], ['exportDlg', 'Export…', 'App'], ['undo', 'Undo', 'App'], ['redo', 'Redo', 'App'], ['settings', 'Preferences / Settings', 'App'], ['cheat', 'Shortcut cheat sheet', 'App'], ['full', 'Full screen', 'App'], ['panels', 'Hide / show side panels', 'App'], ['lights', 'Lights out (dim everything but the photo)', 'App'],
  ['goImport', 'Library (grid)', 'Modules'], ['goPro', 'Pro Edit (Develop)', 'Modules'], ['goQ', 'Q Menu', 'Modules'], ['view', 'Loupe — full view', 'Modules'], ['compare', 'Compare', 'Modules'], ['survey', 'Survey (several photos)', 'Modules'],
  ['r1', 'Rate 1 star', 'Library'], ['r2', 'Rate 2 stars', 'Library'], ['r3', 'Rate 3 stars', 'Library'], ['r4', 'Rate 4 stars', 'Library'], ['r5', 'Rate 5 stars', 'Library'], ['r0', 'Clear rating', 'Library'],
  ['pick', 'Flag as Pick', 'Library'], ['reject', 'Flag as Reject', 'Library'], ['unflag', 'Remove flag', 'Library'], ['red', 'Red label', 'Library'], ['yellow', 'Yellow label', 'Library'], ['green', 'Green label', 'Library'], ['blue', 'Blue label', 'Library'],
  ['vc', 'Create virtual copy', 'Library'], ['selAll', 'Select all', 'Library'], ['copyE', 'Copy settings (edits)', 'Library'], ['pasteE', 'Paste settings (edits)', 'Library'], ['sync', 'Sync settings to selected', 'Library'], ['resetE', 'Reset edits', 'Library'], ['del', 'Remove photo', 'Library'], ['filterBar', 'Show filter bar', 'Library'],
  ['stack', 'Stack selected', 'Library'], ['unstack', 'Unstack', 'Library'], ['editIn', 'Edit in other app (default editor)', 'Library'],
  ['zoom', 'Zoom to 100% / fit', 'View'], ['next', 'Next photo', 'View'], ['prev', 'Previous photo', 'View'], ['info', 'Cycle photo info overlay', 'View'],
  ['crop', 'Crop & Straighten', 'Pro Edit'], ['heal', 'Healing (spot removal)', 'Pro Edit'], ['mask', 'Masking panel', 'Pro Edit'], ['linear', 'Linear gradient mask', 'Pro Edit'], ['radial', 'Radial gradient mask', 'Pro Edit'], ['brush', 'Brush mask', 'Pro Edit'],
  ['wbPick', 'White balance picker', 'Pro Edit'], ['autoTone', 'Auto tone', 'Pro Edit'], ['autoWb', 'Auto white balance', 'Pro Edit'], ['bw', 'Black & white', 'Pro Edit'], ['ba', 'Before / After', 'Pro Edit'], ['baSide', 'Before / After side by side', 'Pro Edit'],
  ['clip', 'Show clipping', 'Pro Edit'], ['overlay', 'Show mask overlay', 'Pro Edit'], ['brushUp', 'Bigger brush', 'Pro Edit'], ['brushDn', 'Smaller brush', 'Pro Edit'], ['done', 'Confirm (Done)', 'Pro Edit'], ['cancel', 'Cancel', 'Pro Edit'], ['snap', 'New snapshot', 'Pro Edit'], ['saveRecipe', 'Save as recipe (new preset)', 'Pro Edit'],
  ['wb', 'White balance box', 'Q Menu'], ['qRecipe', 'Save as recipe', 'Q Menu']];
const LUMORA_ONLY = { goQ: 1, wb: 1, qRecipe: 1 };
function keyDefaults(preset) {
  const d = { import: ['Ctrl+Shift+I'], exportDlg: ['Ctrl+Shift+E'], undo: ['Ctrl+Z'], redo: ['Ctrl+Y', 'Ctrl+Shift+Z'], settings: ['Ctrl+,'], cheat: ['Ctrl+/'], full: ['F'], panels: ['Tab'], lights: ['L'],
    goImport: ['G', 'Ctrl+Alt+1'], goPro: ['D', 'Ctrl+Alt+2'], goQ: ['Ctrl+Alt+3'], view: ['E'], compare: ['C'], survey: ['N'],
    r1: ['1'], r2: ['2'], r3: ['3'], r4: ['4'], r5: ['5'], r0: ['0'], pick: ['P'], reject: ['X'], unflag: ['U'], red: ['6'], yellow: ['7'], green: ['8'], blue: ['9'], vc: ["Ctrl+'"], selAll: ['Ctrl+A'],
    copyE: ['Ctrl+Shift+C'], pasteE: ['Ctrl+Shift+V'], sync: ['Ctrl+Shift+S'], resetE: ['Ctrl+Shift+R'], del: ['Delete', 'Backspace'], filterBar: ['\\'], stack: ['Ctrl+G'], unstack: ['Ctrl+Shift+G'], editIn: ['Ctrl+E'],
    zoom: ['Z', 'Space'], next: ['→'], prev: ['←'], info: ['I'],
    crop: ['R'], heal: ['Q'], mask: ['Shift+W'], linear: ['M'], radial: ['Shift+M'], brush: ['K'], wbPick: ['W'], autoTone: ['Ctrl+U'], autoWb: ['Ctrl+Shift+U'], bw: ['V'], ba: ['\\'], baSide: ['Y'],
    clip: ['J'], overlay: ['O'], brushUp: [']'], brushDn: ['['], done: ['Enter'], cancel: ['Esc'], snap: ['Ctrl+N'], saveRecipe: ['Ctrl+Shift+N'], wb: ['W'], qRecipe: ['Ctrl+Shift+N'] };
  if (preset === 'lumora') Object.assign(d, { goQ: ['Q'], heal: ['H'], mask: ['M'], linear: ['Shift+L'], radial: ['Shift+R'], brush: ['B'], copyE: ['Ctrl+C'], pasteE: ['Ctrl+V'], resetE: ['Ctrl+R'], saveRecipe: ['Ctrl+S'], qRecipe: ['Ctrl+S'] });
  return JSON.parse(JSON.stringify(d));
}
const KEY_SCOPE = { App: 'all', Modules: 'all', Library: 'lib', View: 'lib', 'Pro Edit': 'pro', 'Q Menu': 'q' };
D.keys = Object.assign({ preset: 'lightroom', map: null }, LS.get('desk.keys', {}));
if (!D.keys.map) D.keys.map = keyDefaults(D.keys.preset);
// Actions added after a map was saved get their default keys (unless a key is taken in the same area).
for (const [id, k] of Object.entries(keyDefaults(D.keys.preset))) if (!(id in D.keys.map)) D.keys.map[id] = k.filter(key => !KEY_ACTIONS.some(a => a[0] !== id && (D.keys.map[a[0]] || []).includes(key)));
const saveKeys = () => LS.set('desk.keys', D.keys);
const catOf = id => (KEY_ACTIONS.find(a => a[0] === id) || [])[2];

/** "Ctrl+Shift+C" for a key event (Cmd counts as Ctrl). */
function keyString(e) {
  const k = e.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return null;
  const names = { ' ': 'Space', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Backspace: 'Backspace', Delete: 'Delete', Enter: 'Enter', Tab: 'Tab' };
  let main = names[k] || (k.length === 1 ? k.toUpperCase() : k);
  if (e.code === 'Quote') main = "'"; else if (e.code === 'Backslash') main = '\\'; else if (/^Digit\d$/.test(e.code) && (e.shiftKey || e.altKey)) main = e.code.slice(5);
  const mods = [];
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey && (k.length > 1 || /[a-z]/i.test(k) || /^Digit/.test(e.code))) mods.push('Shift');
  return mods.concat([main]).join('+');
}
/** The first key of an action, for hints on buttons. */
const keyHint = id => keyLabel(((D.keys.map[id] || [])[0]) || '');
const keyLabel = t => IS_MAC ? t.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : t;
/** Which area the keys are working in right now. */
function keyArea() {
  if (D.module === 'import' && D.view === 'library') return 'lib';
  if (D.module === 'pro') return 'pro';
  if (D.module === 'qmenu') return 'q';
  return 'other';
}

// ------------------------------------------------------------------ what each action does
function openSec(id) { if (!D.open.has(id)) { D.open.add(id); saveOpen(); if (typeof secSnapshot === 'function') secSnapshot(id); } deskEditorModes(); render(); const el = document.querySelector('[data-sec="' + id + '"]'); if (el) el.scrollIntoView({ block: 'nearest' }); }
function activeSection() { const id = D.activeSec; return id && D.open.has(id) ? id : [...D.open].reverse().find(x => x.startsWith(D.module === 'pro' ? 'pro:' : 'qm:')); }
const ACTION_RUN = {
  import: () => { setModule('import'); chooseFolder(); }, exportDlg: () => document.querySelector('.d-nav button:nth-child(4)').click(),
  undo: () => { if (SCREEN_OF[D.module] === 'editor') undo(); }, redo: () => { if (SCREEN_OF[D.module] === 'editor') redo(); },
  settings: () => openSettings(), cheat: () => cheatSheet(),
  full: () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); },
  panels: () => { document.body.classList.toggle('d-nopanels'); requestAnimationFrame(() => { if (typeof layoutStage === 'function') layoutStage(); }); },
  lights: () => document.body.classList.toggle('d-lights'),
  goImport: () => { D.loupe = null; setModule('import'); showLibrary(); }, goPro: () => document.querySelector('.d-nav button:nth-child(3)').click(), goQ: () => document.querySelector('.d-nav button:nth-child(2)').click(),
  view: () => { if (D.module !== 'import') setModule('import'); openLoupe('view'); }, compare: () => { if (D.module !== 'import') setModule('import'); openLoupe('compare'); },
  survey: () => { if (D.module !== 'import') setModule('import'); openLoupe('survey'); },
  r0: () => setRating(0), r1: () => setRating(1), r2: () => setRating(2), r3: () => setRating(3), r4: () => setRating(4), r5: () => setRating(5),
  pick: () => setFlag(1), reject: () => setFlag(-1), unflag: () => setFlag(0), red: () => setLabel('red'), yellow: () => setLabel('yellow'), green: () => setLabel('green'), blue: () => setLabel('blue'),
  vc: () => makeVirtualCopy(), selAll: () => deskMenu('selectAll', 'key'),
  copyE: () => { if (keyArea() === 'lib') libCopy(); else if (hasImage()) copyCurrent(); },
  pasteE: () => { if (keyArea() === 'lib') libPaste(); else if (S.clipboard && hasImage()) pasteCurrent(new Set(D.pasteParts)); },
  sync: () => { if (keyArea() === 'lib') { if (!S.clipboard && S.selection.size > 1) { const f = S.studio.find(it => S.selection.has(it.id) && it.params); if (f) copyEdits(f.id); } libPaste(); } },
  resetE: () => deskMenu('reset', 'key'), del: () => { if (keyArea() === 'lib' && S.selection.size) libRemove(); else if (healOpen() && D.healSel >= 0) deleteSpot(D.healSel); },
  filterBar: () => { D.hideFilter = !D.hideFilter; render(); }, stack: () => stackSelected(), unstack: () => unstackSelected(), editIn: () => editInDefault(),
  zoom: () => (SCREEN_OF[D.module] === 'editor' ? zoomToggle() : null),
  next: () => stepPhoto(1), prev: () => stepPhoto(-1), info: () => { D.infoOpen = !D.infoOpen; LS.set('desk.infoOpen', D.infoOpen); render(); },
  crop: () => { gotoPro(); openSec('pro:crop'); }, heal: () => { gotoPro(); openSec('pro:heal'); }, mask: () => { gotoPro(); openSec('pro:mask'); },
  linear: () => { gotoPro(); openSec('pro:mask'); addMask('linear'); }, radial: () => { gotoPro(); openSec('pro:mask'); addMask('radial'); }, brush: () => { gotoPro(); openSec('pro:mask'); addMask('brush'); },
  wbPick: () => startWbPick(), autoTone: () => hasImage() && autoTone(), autoWb: () => hasImage() && autoWB(),
  bw: () => { if (!hasImage()) return; const mono = M.FILM_SIMS.findIndex(f => /^Monochrome$/i.test(f.name)); const p = S.params; if (M.isMono(p.sim)) change(M.copy(p, { sim: D.lastColorSim || 0 })); else { D.lastColorSim = p.sim; change(M.copy(p, { sim: mono >= 0 ? mono : 12 })); } },
  ba: () => toggleBefore(), baSide: () => toggleSplit(), clip: () => toggleClip(),
  overlay: () => { D.maskOverlay = !D.maskOverlay; placeMaskOverlay(true); render(); },
  brushUp: () => { D.brush.size = Math.min(30, D.brush.size + 1); toast('Brush ' + D.brush.size + '%'); }, brushDn: () => { D.brush.size = Math.max(1, D.brush.size - 1); toast('Brush ' + D.brush.size + '%'); },
  done: () => { const id = activeSection(); if (id) secClose(id); }, cancel: () => { const id = activeSection(); if (id && secPending(id)) secCancel(id); else if (id) secClose(id); else setModule('import'); },
  snap: () => saveSnapshot(), saveRecipe: () => saveRecipeDesk(), wb: () => openSec('qm:wb'), qRecipe: () => saveRecipeDesk(),
};
function gotoPro() { if (D.module !== 'pro') document.querySelector('.d-nav button:nth-child(3)').click(); }
function stepPhoto(d) {
  if (SCREEN_OF[D.module] === 'editor') {
    // Held or fast arrow keys: open only the photo the keys stop on (each open decodes a full RAW).
    const list = typeof stripItems === 'function' ? stripItems() : S.studio, i = list.findIndex(it => it.id === (D.stepTo || S.currentId)), n = list[i + d];
    if (!n) return;
    D.stepTo = n.id; clearTimeout(D.stepT);
    const cell = document.querySelector('.d-strip [data-strip="' + n.id + '"]');
    if (cell) { document.querySelectorAll('.d-strip .on').forEach(b => b.classList.remove('on')); cell.classList.add('on'); cell.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    if (Date.now() - (D.stepAt || 0) > 400) { D.stepAt = Date.now(); D.stepTo = null; openInEditor(n.id, D.module); return; }
    D.stepAt = Date.now(); toast((i + d + 1) + ' / ' + list.length + ' · ' + (n.name || ''));
    D.stepT = setTimeout(() => { const id = D.stepTo; D.stepTo = null; if (id && id !== S.currentId) openInEditor(id, D.module); }, 250);
    return;
  }
  const list = libVisible(), i = list.findIndex(it => it.id === D.libAnchor), j = clamp(i + d, 0, list.length - 1);
  if (list[j]) { S.selection = new Set([list[j].id]); D.libAnchor = list[j].id; render(); const c = document.querySelector('[data-cell="' + D.libAnchor + '"]'); if (c) c.scrollIntoView({ block: 'nearest' }); }
}
/** White balance picker: click something that should be neutral grey. */
function startWbPick() {
  if (!hasImage()) return;
  D.pointPick = (fx, fy) => {
    D.pointPick = null;
    const c = rgbAt(fx, fy); if (!c) return render();
    const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const R = lin(c[0]), G = lin(c[1]), B = lin(c[2]), p = S.params;
    // Undo the current Temp / Tint first, then make this pixel neutral.
    const t0 = p.temp / 100, n0 = p.tint / 100, r0 = R / (1 + 0.3 * t0), b0 = B / (1 - 0.3 * t0), g0 = G / (1 - 0.2 * n0);
    const t = clamp((b0 - r0) / (0.3 * (r0 + b0)), -1, 1), r2 = r0 * (1 + 0.3 * t), b2 = b0 * (1 - 0.3 * t), tn = clamp((1 - (r2 + b2) / 2 / g0) / 0.2, -1, 1);
    change(M.copy(p, { temp: Math.round(t * 100), tint: Math.round(tn * 100) }));
    toast('White balance set from that spot', () => undo());
  };
  render();
  toast('Click something that should be neutral grey or white');
}

// ------------------------------------------------------------------ dispatch
function actionsFor(key, area) {
  return KEY_ACTIONS.filter(([id, , cat]) => (D.keys.map[id] || []).includes(key) && (KEY_SCOPE[cat] === 'all' || KEY_SCOPE[cat] === area || (KEY_SCOPE[cat] === 'lib' && (area === 'pro' || area === 'q') && !/^(selAll|del|filterBar|stack|unstack|sync)$/.test(id)) || (KEY_SCOPE[cat] === 'pro' && area === 'q' && /^(autoTone|autoWb|bw|ba|baSide|clip|wbPick|done|cancel|snap)$/.test(id))));
}
/** Runs the action bound to this key here. Returns true when one ran. */
function runShortcut(key) {
  const area = keyArea(), list = actionsFor(key, area);
  if (!list.length) return false;
  // The more specific area wins (Pro Edit's \\ = Before/After over the Library's filter bar).
  const pick = list.find(a => KEY_SCOPE[a[2]] === area) || list[0];
  const fn = ACTION_RUN[pick[0]];
  if (!fn) return false;
  fn();
  return true;
}

// ------------------------------------------------------------------ cheat sheet
function cheatSheet() {
  const area = keyArea();
  const body = h('div', { class: 'd-cheat' }, ['App', 'Modules', 'Library', 'View', 'Pro Edit', 'Q Menu'].map(cat => h('div', { class: 'd-col', style: { gap: '3px' } },
    h('div', { class: 'd-cap' }, cat),
    KEY_ACTIONS.filter(a => a[2] === cat && (D.keys.map[a[0]] || []).length).map(([id, n]) => h('div', { class: 'd-row', style: { gap: '10px', fontSize: '12px' } }, h('span', { class: 'd-grow', style: { minWidth: 0 } }, n), h('span', { class: 'd-mono d-amber', style: { flex: 'none', whiteSpace: 'nowrap' } }, (D.keys.map[id] || []).map(keyLabel).join('  ')))))));
  dialog('Keyboard shortcuts' + (area !== 'other' ? '' : ''), body, [{ label: 'Change shortcuts…', color: C.muted, onclick: () => openSettings('keys') }, { label: 'Close', onclick: () => {} }]);
}

// ------------------------------------------------------------------ Settings › Keyboard Shortcuts
D.keyUi = { cat: 'All', q: '', rec: null, conflict: null, note: '', os: IS_MAC ? 'mac' : 'win' };
const keysRecording = () => !!D.keyUi.rec;
function keysPage() {
  const U = D.keyUi, def = keyDefaults(D.keys.preset), lr = keyDefaults('lightroom');
  const show = t => U.os === 'mac' ? t.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : t;
  const clash = (c1, c2) => { const a = KEY_SCOPE[c1], b = KEY_SCOPE[c2]; return a === 'all' || b === 'all' || a === b; };
  const owner = (key, id) => KEY_ACTIONS.find(a => a[0] !== id && clash(a[2], catOf(id)) && (D.keys.map[a[0]] || []).includes(key));
  const assign = (id, slot, key, force) => {
    const other = owner(key, id);
    if (other && !force) { U.conflict = { id, slot, key, other: other[0], otherN: other[1] }; render(); return; }
    if (other) D.keys.map[other[0]] = (D.keys.map[other[0]] || []).filter(k => k !== key);
    const arr = (D.keys.map[id] || []).slice(); arr[slot] = key; D.keys.map[id] = arr.filter(Boolean);
    U.rec = null; U.conflict = null; U.note = ''; saveKeys(); render();
  };
  const recBtn = (id, slot, text, cls) => {
    const recHere = U.rec && U.rec.id === id && U.rec.slot === slot;
    const b = h('button', { class: cls + (recHere ? ' rec' : ''), 'aria-label': 'Change shortcut', onclick: () => { U.rec = { id, slot }; U.conflict = null; U.note = ''; render(); const el = document.querySelector('.d-keybtn.rec, .d-keyadd.rec'); if (el) el.focus(); } }, recHere ? 'Press keys…' : text);
    b.addEventListener('keydown', e => {
      if (!U.rec || U.rec.id !== id || U.rec.slot !== slot) return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.shiftKey) { U.rec = null; U.conflict = null; render(); return; }
      const k = keyString(e); if (k) assign(id, slot, k);
    });
    return b;
  };
  const q = U.q.trim().toLowerCase(), cats = ['All', 'App', 'Modules', 'Library', 'View', 'Pro Edit', 'Q Menu'];
  const list = KEY_ACTIONS.filter(a => (U.cat === 'All' || a[2] === U.cat) && (!q || (a[1] + ' ' + (D.keys.map[a[0]] || []).join(' ')).toLowerCase().includes(q)));
  const search = h('input', { class: 'd-search', style: { marginLeft: 'auto' }, placeholder: 'Search actions or keys…', value: U.q, 'aria-label': 'Search shortcuts' });
  search.addEventListener('input', () => { U.q = search.value; render(); const el = document.querySelector('.d-keyspage .d-search'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  const c = U.conflict;
  const banner = c ? '“' + show(c.key) + '” is already used for ' + c.otherN + '.' : U.rec ? 'Press the new keys now (with Ctrl, Shift or Alt if you like). Esc cancels.' : U.note;
  return h('div', { class: 'd-setpage d-keyspage', style: { maxWidth: '980px' } },
    h('div', { class: 'd-row', style: { gap: '8px', marginBottom: '12px' } }, h('h1', { class: 'd-grow', style: { margin: 0 } }, 'Keyboard Shortcuts'),
      h('button', { class: 'd-btn', onclick: importKeyMap }, 'Import map…'), h('button', { class: 'd-btn', onclick: exportKeyMap }, 'Export map…'),
      h('button', { class: 'd-btn', onclick: () => { D.keys.map = keyDefaults(D.keys.preset); saveKeys(); U.note = 'All shortcuts are back to ' + (D.keys.preset === 'lumora' ? 'the Lumora classic set' : 'Lightroom Classic') + '.'; render(); } }, 'Reset all')),
    h('div', { class: 'd-row', style: { gap: '10px', flexWrap: 'wrap', marginBottom: '10px' } },
      h('span', { class: 'd-muted', style: { fontSize: '12px' } }, 'Start from'),
      seg([['lightroom', 'Lightroom Classic'], ['lumora', 'Lumora classic'], ['mine', 'My map']], D.keys.preset === 'mine' ? 'mine' : D.keys.preset, v => {
        if (v === 'mine') { D.keys.preset = 'mine'; saveKeys(); render(); return; }
        D.keys.preset = v; D.keys.map = keyDefaults(v); saveKeys(); U.note = v === 'lumora' ? 'Using the Lumora classic keys (as in earlier versions).' : 'Using Lightroom Classic keys.'; render(); }),
      h('span', { class: 'd-muted', style: { fontSize: '12px' } }, 'Show keys for'),
      seg([['win', 'Windows'], ['mac', 'Mac']], U.os, v => { U.os = v; render(); }),
      search),
    h('div', { class: 'd-row', style: { gap: '4px', flexWrap: 'wrap', marginBottom: '10px' } }, cats.map(ct => h('button', { class: 'd-tok' + (U.cat === ct ? ' on' : ''), onclick: () => { U.cat = ct; render(); } },
      ct + ' ', h('span', { class: 'd-mono', style: { fontSize: '10px', opacity: 0.7 } }, String(ct === 'All' ? KEY_ACTIONS.length : KEY_ACTIONS.filter(a => a[2] === ct).length))))),
    banner ? h('div', { class: 'd-setmsg', role: 'status', style: { marginTop: 0, marginBottom: '10px', display: 'flex', gap: '10px', alignItems: 'center' } }, h('span', { class: 'd-grow' }, banner),
      c ? [h('button', { class: 'd-btn amber', onclick: () => assign(c.id, c.slot, c.key, true) }, 'Use it here instead'), h('button', { class: 'd-btn', onclick: () => { U.rec = null; U.conflict = null; render(); } }, 'Keep the old one')] : null,
      !c && !U.rec ? h('button', { class: 'd-muted', 'aria-label': 'Dismiss', onclick: () => { U.note = ''; render(); } }, '✕') : null) : null,
    h('div', { class: 'd-keyhead' }, h('span', null, 'ACTION'), h('span', null, 'SHORTCUT — click to change'), h('span')),
    list.length ? list.map(([id, n, cat]) => {
      const keys = D.keys.map[id] || [], changed = JSON.stringify(keys) !== JSON.stringify(def[id] || []);
      const lumOnly = !!LUMORA_ONLY[id], same = !lumOnly && JSON.stringify(keys) === JSON.stringify(lr[id] || []);
      return h('div', { class: 'd-keyrow' + (U.rec && U.rec.id === id ? ' rec' : '') },
        h('div', { class: 'd-col', style: { gap: '2px' } }, h('span', null, n), h('span', { class: 'd-row', style: { gap: '6px', fontSize: '11px' } }, h('span', { class: 'd-muted' }, cat + (changed ? ' · changed' : '')),
          h('span', { class: 'd-keytag ' + (lumOnly ? 'lum' : same ? 'same' : 'diff') }, lumOnly ? 'Lumora only' : same ? 'Same as Lightroom' : 'Not Lightroom'))),
        h('div', { class: 'd-row', style: { gap: '6px', flexWrap: 'wrap' } }, keys.map((t, slot) => recBtn(id, slot, show(t), 'd-keybtn d-mono')),
          keys.length < 2 ? recBtn(id, keys.length, keys.length ? '+ second key' : '+ add shortcut', 'd-keyadd') : null),
        h('div', { class: 'd-row', style: { gap: '4px', justifyContent: 'flex-end' } },
          changed ? h('button', { class: 'd-muted', title: 'Back to default', 'aria-label': 'Reset ' + n, onclick: () => { D.keys.map[id] = (def[id] || []).slice(); saveKeys(); render(); } }, '↺') : null,
          keys.length ? h('button', { class: 'd-muted', title: 'Remove', 'aria-label': 'Remove shortcut for ' + n, onclick: () => { D.keys.map[id] = []; saveKeys(); render(); } }, '✕') : null));
    }) : h('div', { class: 'd-note', style: { padding: '20px 0' } }, 'No shortcut matches “' + U.q + '”.'));
}
function exportKeyMap() {
  const text = JSON.stringify({ lumorakeys: 1, preset: D.keys.preset, map: D.keys.map }, null, 1);
  if (DESK && DESK.chooseDir) DESK.chooseDir('Save the shortcut map to…').then(async dir => { if (!dir) return; await DESK.saveFile({ dir, subfolder: '', name: 'My shortcuts.lumorakeys', ifExists: 'new', bytes: new TextEncoder().encode(text) }); D.keyUi.note = 'Saved “My shortcuts.lumorakeys”.'; render(); });
  else download(new Blob([text], { type: 'application/json' }), 'My shortcuts.lumorakeys');
}
function importKeyMap() {
  const inp = h('input', { type: 'file', accept: '.lumorakeys,.json', style: { display: 'none' } });
  inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.remove();
    if (!f) return;
    try {
      const o = JSON.parse(await f.text());
      if (!o || typeof o.map !== 'object') throw new Error('bad');
      const map = keyDefaults('lightroom');
      KEY_ACTIONS.forEach(([id]) => { if (Array.isArray(o.map[id])) map[id] = o.map[id].filter(k => typeof k === 'string').slice(0, 2); });
      D.keys = { preset: 'mine', map }; saveKeys(); D.keyUi.note = 'Imported the shortcuts from “' + f.name + '”.';
    } catch (_) { D.keyUi.note = 'That file is not a Lumora shortcut map.'; }
    render();
  });
  document.body.append(inp); inp.click();
}
