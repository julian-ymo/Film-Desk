/* Lumora Film desktop — Import & Library: memory cards / drives / folders, the source grid with
   import options, and the Library (selection, copy/paste edits, reset/remove with Undo, recipes, quick export). */
'use strict';

const IMPORT_DEFAULTS = { copy: true, recipe: '', skipImported: true, pairs: true, eject: false, rename: 0, renameText: '', keywords: [], backup: false, backupDir: '', destDir: '' };
D.importOpts = Object.assign({}, IMPORT_DEFAULTS, LS.get('desk.import', {}));
const setImportOpt = (k, v) => { D.importOpts[k] = v; LS.set('desk.import', D.importOpts); render(); };

// ------------------------------------------------------------------ sources
let sourcesKey = '';
async function refreshSources(force) {
  if (!DESK) return;
  let s;
  try { s = await DESK.listSources(); } catch (_) { return; }
  const extra = D.extraFolders.filter(f => !s.folders.some(x => x.path === f.path));
  s.folders = s.folders.concat(extra);
  const key = JSON.stringify(s);
  if (key === sourcesKey && !force) return;
  sourcesKey = key;
  D.sources = s;
  // The card being shown was taken out: back to the Library.
  if (D.src && D.src.kind !== 'folder' && !s.devices.some(d => d.path === D.src.path) && !D.importing) {
    D.src = null; D.view = 'library'; D.srcPhotos = [];
    toast('The memory card was removed');
  }
  if (D.module === 'import' && !S.dragging) render();
}
async function openSource(src) {
  D.src = src; D.view = src.path; D.srcPhotos = []; D.srcSel = new Set(); D.srcLoading = true; D.srcAnchor = null;
  render();
  let list = [];
  try { list = DESK ? await DESK.scan(src.path) : []; } catch (e) { toast('Could not read ' + src.name); }
  if (D.src !== src) return;
  D.srcPhotos = list; D.srcLoading = false;
  // Select everything that isn't in the Library yet.
  const lib = libraryKeys();
  sourceGroups().forEach(g => { if (g.members.some(m => !lib.has(srcKey(m)))) setGroup(g, true); });
  render();
}
async function chooseFolder() {
  if (!DESK) return pickFiles();
  const f = await DESK.chooseFolder();
  if (!f) return;
  if (!D.extraFolders.some(x => x.path === f.path) && !D.sources.folders.some(x => x.path === f.path)) {
    D.extraFolders = D.extraFolders.concat([f]).slice(-8);
    LS.set('desk.folders', D.extraFolders);
    D.sources.folders = D.sources.folders.concat([f]);
  }
  openSource(f);
}
function showLibrary() { D.src = null; D.view = 'library'; D.srcPhotos = []; render(); }

/** "name|size" of every photo already in the Library, to spot photos imported before. */
const srcKey = p => String(p.name).toLowerCase() + '|' + p.size;
function libraryKeys() {
  const s = new Set();
  S.studio.forEach(it => { if (it.blob) s.add(String(it.name).toLowerCase() + '|' + it.blob.size); });
  return s;
}
function visibleSourcePhotos() {
  let list = D.srcPhotos;
  if (D.srcFilter === 'raw') list = list.filter(p => p.raw);
  else if (D.srcFilter === 'jpg') list = list.filter(p => !p.raw);
  return D.srcSort === 'old' ? list.slice().reverse() : list;
}
// RAW + JPG pairs (same name in the same folder, e.g. DSCF5690.RAF + DSCF5690.JPG) are one photo when "Keep RAW + JPG
// pairs together" is on and all file types are shown: one tile ("RAF+JPG"), counted once, selected and imported together.
// (They used to be separate tiles: counts were in files and a pair could be split, one half imported without the other.)
const pairKey = p => (String(p.path || p.name).replace(/\.[^.\\/]+$/, '')).toLowerCase();
const pairsOn = () => D.importOpts.pairs && D.srcFilter === 'all';
/** Visible photos as groups: [{ rep, members }] (rep = the tile shown; members = the files it stands for). */
function sourceGroups() {
  const list = visibleSourcePhotos();
  if (!pairsOn()) return list.map(p => ({ rep: p, members: [p] }));
  const by = new Map(), out = [];
  for (const p of list) {
    const k = pairKey(p);
    let g = by.get(k);
    if (!g) { g = { rep: p, members: [] }; by.set(k, g); out.push(g); }
    g.members.push(p);
    if (!p.raw) g.rep = p; // the JPG's thumbnail shows fastest
  }
  return out;
}
const groupSelected = g => g.members.every(m => D.srcSel.has(m.id));
const setGroup = (g, on) => g.members.forEach(m => on ? D.srcSel.add(m.id) : D.srcSel.delete(m.id));
/** What would be imported with the current options (files). */
function importPlan() {
  const lib = libraryKeys();
  let list = [];
  for (const g of sourceGroups()) if (groupSelected(g)) list.push(...g.members);
  if (D.importOpts.skipImported) list = list.filter(p => !lib.has(srcKey(p)));
  return list;
}
/** "12 photos" or, with pairs, "12 photos (20 files)". */
function photoCount(files) {
  const k = new Set(files.map(p => pairsOn() ? pairKey(p) : p.id)).size;
  return plural(k, 'photo', 'photos') + (k !== files.length ? ' (' + files.length + ' files)' : '');
}

// ------------------------------------------------------------------ the Import module view
D.views.import = function () {
  if (D.loupe && D.view === 'library') { requestAnimationFrame(drawLoupe); return loupeView(); }
  return h('div', { class: 'd-body' }, importSidebar(),
    D.view === 'library' ? libraryCenter() : sourceCenter(),
    D.view === 'library' ? libraryPanel() : importPanel());
};

function importSidebar() {
  const src = (s, ic, extra) => h('button', { class: 'd-src' + (D.view === s.path ? ' on' : ''), title: s.path, onclick: () => openSource(s) },
    ic(), h('span', { class: 'd-grow', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, s.name), extra || null);
  const devices = D.sources.devices || [];
  return h('div', { class: 'd-side' },
    h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '14px 10px', gap: '2px' } },
      h('div', { class: 'd-cap', style: { padding: '0 10px 6px' } }, 'Library'),
      h('button', { class: 'd-src' + (D.view === 'library' && !D.col ? ' on' : ''), onclick: () => { D.col = null; showLibrary(); } }, ICONS.photos(),
        h('span', { class: 'd-grow' }, 'All photos'), h('span', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, String(libPhotoN(S.studio)))),
      collectionGroups(),
      h('div', { class: 'd-cap', style: { padding: '18px 10px 6px' } }, 'Import from'),
      devices.length ? devices.map(d => src(d, d.kind === 'card' ? ICONS.card : ICONS.drive,
        h('span', { class: 'd-tag', style: { position: 'static', cursor: 'pointer' }, role: 'button', title: 'Eject ' + d.name,
          onclick: e => { e.stopPropagation(); ejectSource(d); } }, 'EJECT')))
        : h('div', { class: 'd-note', style: { padding: '4px 10px 8px' } }, DESK ? 'Insert a memory card or USB drive — it shows up here.' : 'Memory cards show up here in the desktop app.'),
      (D.sources.folders || []).map(f => src(f, ICONS.folder)),
      h('button', { class: 'd-src', onclick: chooseFolder }, ICONS.plus(), h('span', { class: 'd-grow' }, 'Choose folder…'))),
    h('div', { style: { padding: '0 14px 14px' } },
      h('div', { class: 'd-drop' }, 'Drop photos anywhere', h('br'), 'or ', h('button', { class: 'd-amber', onclick: pickFiles }, 'browse files'))));
}
async function ejectSource(d) {
  if (!DESK) return;
  const ok = await DESK.eject(d.path);
  toast(ok ? d.name + ' can be removed safely' : 'Could not eject ' + d.name + ' — close any files on it and try again');
  if (ok && D.view === d.path) showLibrary();
  refreshSources(true);
}

// ------------------------------------------------------------------ source grid
function sourceCenter() {
  const groups = sourceGroups(), lib = libraryKeys();
  const nSel = groups.filter(groupSelected).length, allSel = groups.length > 0 && nSel === groups.length;
  const files = groups.reduce((a, g) => a + g.members.length, 0);
  const bar = h('div', { class: 'd-bar' },
    h('div', { style: { fontWeight: 600 } }, D.src ? D.src.name : ''),
    h('div', { class: 'd-muted d-mono', style: { fontSize: '12px' } }, D.srcLoading ? 'Reading…' :
      plural(groups.length, 'photo', 'photos') + (files !== groups.length ? ' (' + files + ' files)' : '') + ' · ' + nSel + ' selected'),
    h('div', { class: 'd-grow' }),
    h('button', { class: 'd-btn', disabled: !groups.length, onclick: () => { groups.forEach(g => setGroup(g, !allSel)); render(); } }, allSel ? 'Select none' : 'Select all'),
    h('button', { class: 'd-btn', title: 'Sort', onclick: e => popupMenu(e.currentTarget, [['new', 'Newest first'], ['old', 'Oldest first']].map(([v, l]) => ({ label: (D.srcSort === v ? '✓ ' : '') + l, onclick: () => { D.srcSort = v; render(); } }))) },
      D.srcSort === 'old' ? 'Oldest first ▾' : 'Newest first ▾'),
    h('button', { class: 'd-btn', title: 'File types', onclick: e => popupMenu(e.currentTarget, [['all', 'All types'], ['raw', 'RAW only'], ['jpg', 'JPG only']].map(([v, l]) => ({ label: (D.srcFilter === v ? '✓ ' : '') + l, onclick: () => { D.srcFilter = v; render(); } }))) },
      { all: 'All types', raw: 'RAW only', jpg: 'JPG only' }[D.srcFilter] + ' ▾'));
  const grid = h('div', { class: 'd-grid', 'data-keep': 'src:' + D.view },
    D.srcLoading ? h('div', { class: 'd-empty' }, 'Looking for photos…')
      : !groups.length ? h('div', { class: 'd-empty' }, D.srcPhotos.length ? 'No photos match this filter.' : 'No photos found here.')
        : groups.map((g, i) => sourceCell(g, i, groups, g.members.every(m => lib.has(srcKey(m))))));
  return h('div', { class: 'd-center', style: { background: 'var(--d-bg)' } }, bar, grid);
}
// Thumbnails are shrunk here, in two workers, so neither the window nor the app's main thread ever waits on
// decoding big photos (that froze Windows with "Not Responding" on full memory cards).
(function thumbShrinker() {
  if (!DESK || !DESK.onThumbShrink) return;
  const workers = [0, 1].map(() => { const w = new Worker('thumb-worker.js'); w.busy = 0; return w; });
  const reply = m => DESK.thumbShrunk(m.id, m.buf || null);
  workers.forEach(w => { w.onmessage = e => { w.busy--; reply(e.data); }; w.onerror = () => { }; });
  DESK.onThumbShrink(m => {
    const w = workers[0].busy <= workers[1].busy ? workers[0] : workers[1];
    w.busy++;
    try { w.postMessage(m, [m.buf]); } catch (_) { w.busy--; reply({ id: m.id, buf: null }); }
  });
})();

/** One thumbnail element per photo, kept across re-renders so clicking or selecting never reloads
 *  pictures from the card. Small cached thumbnails come from the app; the full file is only a fallback. */
const srcThumbEls = new Map();
function sourceThumb(p) {
  let el = srcThumbEls.get(p.id);
  if (el) return el;
  const img = h('img', { src: '__preview/' + encodeURIComponent(p.id), alt: '', loading: 'lazy', decoding: 'async', draggable: false });
  // No thumbnail: a label with the file type. (Never the full-size file: hundreds of those at once froze the window.)
  img.addEventListener('error', () => {
    const ph = h('div', { class: 'd-placeholder', style: { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--d-mono)', fontSize: '11px' } }, p.ext || 'RAW');
    srcThumbEls.set(p.id, ph);
    img.replaceWith(ph);
  });
  if (srcThumbEls.size > 6000) srcThumbEls.clear();
  srcThumbEls.set(p.id, img);
  return img;
}
function sourceCell(g, index, groups, imported) {
  const p = g.rep, sel = groupSelected(g);
  const img = sourceThumb(p);
  const click = e => {
    if (e.shiftKey && D.srcAnchor != null) {
      const a = groups.findIndex(x => x.rep.id === D.srcAnchor);
      if (a >= 0) { const [lo, hi] = a < index ? [a, index] : [index, a]; for (let i = lo; i <= hi; i++) setGroup(groups[i], true); }
    } else setGroup(g, !sel);
    D.srcAnchor = p.id;
    render();
  };
  const exts = g.members.length > 1 ? g.members.slice().sort((a, b) => (b.raw ? 1 : 0) - (a.raw ? 1 : 0)).map(m => m.ext).join('+') : p.ext;
  return h('div', { class: 'd-cell' + (sel ? ' sel' : '') + (imported ? ' dim' : ''), role: 'checkbox', 'aria-checked': String(sel), title: g.members.map(m => m.name).join(' + '), onclick: click },
    img,
    h('div', { class: 'd-check' }, sel ? ICONS.check() : null),
    imported ? h('div', { class: 'd-tag tr done' }, 'IMPORTED') : null,
    h('div', { class: 'd-tag br' }, exts),
    h('div', { class: 'd-name' }, p.name.replace(/\.[^.]+$/, '') + (g.members.length > 1 ? '' : p.name.match(/\.[^.]+$/) ? p.name.match(/\.[^.]+$/)[0] : '')));
}

// ------------------------------------------------------------------ import options + run
const RENAMES = ['Keep camera names', 'Date + sequence', 'Custom name + sequence', 'Date + original name'];
/** New file name for the i-th photo of an import (Rename files). */
function renamedName(p, i, o) {
  const ext = (p.name.match(/\.[^.]+$/) || [''])[0], base = p.name.slice(0, p.name.length - ext.length);
  const date = dateText(p.mtime || Date.now()), seq = String(i + 1).padStart(3, '0');
  const custom = (o.renameText || '').trim().replace(/[\\/:*?"<>|]+/g, '_') || 'Photo';
  return [p.name, date + '_' + seq + ext, custom + '_' + seq + ext, date + '_' + base + ext][o.rename] || p.name;
}
const shortPath = p => { if (!p) return ''; const parts = p.split(/[\\/]/); return parts.length > 3 ? '…' + pathSep(p) + parts.slice(-3).join(pathSep(p)) : p; };
async function chooseImportDir(key, title) {
  if (!DESK || !DESK.chooseDir) return;
  const d = await DESK.chooseDir(title);
  if (d) { D.importOpts[key] = d; if (key === 'backupDir') D.importOpts.backup = true; LS.set('desk.import', D.importOpts); render(); }
}
function importPanel() {
  const o = D.importOpts, plan = importPlan(), n = plan.length;
  const isDevice = D.src && D.src.kind !== 'folder';
  const run = D.importing;
  if (DESK && DESK.originalsDir && D.originalsDir == null) { D.originalsDir = ''; DESK.originalsDir().then(d => { D.originalsDir = d || ''; render(); }); }
  const dest = (o.destDir || D.originalsDir || 'Pictures/Lumora Film/Originals') + pathSep(o.destDir || D.originalsDir || '/') + todayStamp();
  const ex = plan[0] || visibleSourcePhotos()[0] || { name: 'DSCF4821.RAF', mtime: Date.now() };
  const kwIn = h('input', { class: 'd-search', placeholder: 'Type a keyword, press Enter', 'aria-label': 'Add a keyword for this import', id: 'impkw' });
  kwIn.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const words = kwIn.value.split(',').map(w => w.trim()).filter(w => w && !o.keywords.includes(w));
    if (!words.length) return;
    setImportOpt('keywords', o.keywords.concat(words));
    const el = document.getElementById('impkw'); if (el) el.focus();
  });
  const renameText = h('input', { class: 'd-search', value: o.renameText || '', placeholder: 'e.g. Tokyo', 'aria-label': 'Name for renamed files' });
  renameText.addEventListener('change', () => setImportOpt('renameText', renameText.value));
  const sum = photoCount(plan) + (o.copy ? ' → ' + shortPath(o.destDir || D.originalsDir || 'Pictures/Lumora Film') : ' · used in place') +
    (o.backup && o.backupDir ? ' + backup copy' : '') + (o.keywords.length ? ' · ' + plural(o.keywords.length, 'keyword', 'keywords') : '');
  return h('div', { class: 'd-right' },
    h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '16px', gap: '14px' } },
      h('div', { class: 'd-cap' }, 'Import options'),
      seg([[true, 'Copy to library'], [false, 'Use in place']], o.copy, v => setImportOpt('copy', v)),
      o.copy ? h('div', { class: 'd-col', style: { gap: '6px' } }, h('div', { class: 'd-muted', style: { fontSize: '12px' } }, 'Destination'),
        h('div', { class: 'd-pathrow' }, h('span', { class: 'd-mono', title: dest }, shortPath(dest)), DESK ? h('button', { class: 'd-amber', onclick: () => chooseImportDir('destDir', 'Where should imported originals go?') }, 'Change') : null))
        : h('div', { class: 'd-note' }, 'Photos are added to the Library; the originals stay where they are.'),
      h('div', { class: 'd-col', style: { gap: '6px' } }, h('div', { class: 'd-muted', style: { fontSize: '12px' } }, 'Apply while importing'),
        selectBox([['', 'No recipe']].concat(S.recipes.map(r => [String(r.id), 'Recipe: ' + r.name])), o.recipe, v => setImportOpt('recipe', v), { label: 'Recipe' })),
      h('div', { class: 'd-hr' }),
      h('div', { class: 'd-col', style: { gap: '6px' } }, h('div', { class: 'd-muted', style: { fontSize: '12px' } }, 'Rename files'),
        selectBox(RENAMES.map((t, i) => [String(i), t]), String(o.rename || 0), v => setImportOpt('rename', +v), { label: 'Rename files', disabled: !o.copy }),
        o.rename === 2 && o.copy ? renameText : null,
        h('span', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, o.copy ? 'e.g. ' + renamedName(ex, 0, o) : 'Renaming needs “Copy to library”')),
      h('div', { class: 'd-col', style: { gap: '6px' } }, h('div', { class: 'd-muted', style: { fontSize: '12px' } }, 'Add keywords to every photo'),
        o.keywords.length ? h('div', { class: 'd-chips' }, o.keywords.map(k => h('span', { class: 'd-chip' }, k,
          h('button', { 'aria-label': 'Remove keyword ' + k, onclick: () => setImportOpt('keywords', o.keywords.filter(x => x !== k)) }, '✕')))) : null,
        kwIn),
      h('div', { class: 'd-hr' }),
      switchRow('Backup copy to a second drive', 'Your originals are in two places straight away', !!o.backup, v => { if (v && !o.backupDir) chooseImportDir('backupDir', 'Choose a folder for the backup copy'); else setImportOpt('backup', v); }),
      o.backup && o.backupDir ? h('div', { class: 'd-pathrow' }, h('span', { class: 'd-mono', title: o.backupDir }, shortPath(o.backupDir + pathSep(o.backupDir) + todayStamp())),
        h('button', { class: 'd-amber', onclick: () => chooseImportDir('backupDir', 'Choose a folder for the backup copy') }, 'Change')) : null,
      h('div', { class: 'd-hr' }),
      tick('Skip photos already imported', o.skipImported, v => setImportOpt('skipImported', v)),
      tick('Keep RAW + JPG pairs together', o.pairs, v => setImportOpt('pairs', v)),
      isDevice ? tick('Eject card when done', o.eject, v => setImportOpt('eject', v)) : null),
    h('div', { style: { padding: '12px 16px 16px', borderTop: '1px solid var(--d-line)', display: 'flex', flexDirection: 'column', gap: '10px' } },
      h('div', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, sum),
      run ? h('div', { class: 'd-progress' }, h('div', { id: 'impbar', style: { width: Math.round(run.done / Math.max(1, run.total) * 100) + '%' } })) : null,
      h('button', { class: 'd-primary', id: 'impbtn', disabled: !n || !!run, onclick: () => runImport(plan) },
        run ? run.text : n ? 'Import ' + photoCount(plan) : 'Select photos to import')));
}
const todayStamp = () => { const d = new Date(), z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
function importProgress(done, total) {
  D.importing = { done, total, text: 'Importing ' + Math.min(total, done + 1) + ' of ' + total + '…' };
  const bar = document.getElementById('impbar'), btn = document.getElementById('impbtn');
  if (bar) bar.style.width = Math.round(done / Math.max(1, total) * 100) + '%'; else render();
  if (btn) btn.textContent = D.importing.text;
  updateHeadInfo();
}
/** A Library id that is never used twice (ids are times in ms, as in the web app). */
let lastDeskId = 0;
function newItemId() {
  let max = lastDeskId;
  for (const it of S.studio) if (it.id > max) max = it.id;
  lastDeskId = Math.max(Date.now(), max + 1);
  return lastDeskId;
}

/** HEIC/HEIF (iPhone and many Android phones): the editor works on a high-quality JPEG made from it, with the camera
 *  details and colour profile kept (heic.js in the app). The original file is not changed. */
const HEIC_NAME = /\.(heic|heif|hif)$/i;
async function heicBytes(f) {
  const b = new Uint8Array(await f.slice(0, 64).arrayBuffer());
  if (b.length < 16 || String.fromCharCode(b[4], b[5], b[6], b[7]) !== 'ftyp') return false;
  const brands = [];
  const end = Math.min(b.length, ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
  for (let o = 8; o + 4 <= end; o += 4) if (o !== 12) brands.push(String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]));
  if (brands.includes('avif') || brands.includes('avis')) return false;
  return brands.some(x => /^(heic|heix|hevc|hevx|heim|heis|hevm|hevs)$/.test(x));
}
async function fromHeic(f) {
  const named = HEIC_NAME.test(f.name || ''), real = await heicBytes(f);
  if (!named && !real) return f;
  const name = (f.name || 'Photo').replace(HEIC_NAME, '') + '.jpg';
  if (!real) return new File([f], name, { type: 'image/jpeg', lastModified: f.lastModified }); // already converted by the app
  if (!DESK || !DESK.heicToJpeg) throw new Error('HEIC photos open in the desktop app');
  const r = await DESK.heicToJpeg(await f.arrayBuffer());
  if (!r || r.error) throw new Error((r && r.error) || 'Could not open this HEIC photo');
  return new File([r.jpg], name, { type: 'image/jpeg', lastModified: f.lastModified });
}

/** Adds photo files to the Library (newest first), optionally with a recipe. Returns the new items. */
async function addToLibrary(files, recipe, onStep, addedAt) {
  const items = [], base = addedAt || Date.now();
  for (let i = 0; i < files.length; i++) {
    let f = files[i];
    try { f = await fromHeic(f); } catch (e) { toast((f.name || 'Photo') + ': ' + (e.message || 'could not be opened')); if (onStep) onStep(i + 1); continue; }
    const raw = await isRawBlob(f);
    let params = recipe ? M.withGeometryOf(recipe.params, M.defaults()) : null;
    // A Fujifilm RAW opens with the film simulation it was shot with (not always Provia), unless a recipe is applied.
    if (!params && raw) params = await cameraParams(f);
    const it = { id: newItemId(), name: f.name || 'Photo', added: base + files.length - i, params: params && !M.isDefault(params) ? params : null, blob: f, thumb: null, raw, camChecked: raw };
    items.push(it);
    S.studio.unshift(it);
    await storeItem(it);
    if (onStep) onStep(i + 1);
  }
  S.studio.sort((a, b) => b.added - a.added);
  return items;
}
async function runImport(plan) {
  if (D.importing || !plan.length) return;
  const o = Object.assign({}, D.importOpts), src = D.src, total = plan.length, base = Date.now();
  // Oldest first, so the newest shot ends up first in the Library.
  plan = plan.slice().sort((a, b) => (a.mtime || 0) - (b.mtime || 0));
  const recipe = o.recipe ? S.recipes.find(r => String(r.id) === o.recipe) : null;
  importProgress(0, total); render();
  let copied = null, failed = 0;
  const added = [];
  try {
    for (let i = 0; i < plan.length; i++) {
      importProgress(i, total);
      const p = plan[i];
      // Copy this original first (one at a time, so the progress bar moves and the card is read once).
      let origPath = p.path || null;
      // The two halves of a RAW + JPG pair get the same new name (same sequence number), so they stay a pair.
      if (!plan.seq) { plan.seq = new Map(); for (const q of plan) { const k = pairKey(q); if (!plan.seq.has(k)) plan.seq.set(k, plan.seq.size); } }
      const newName = o.copy ? renamedName(p, o.pairs ? plan.seq.get(pairKey(p)) : i, o) : p.name;
      const backupDir = o.backup && o.backupDir ? o.backupDir : '';
      if ((o.copy || backupDir) && DESK) {
        try {
          const c = await DESK.copyOriginals([p.id], { names: { [p.id]: newName }, destDir: o.destDir || '', backupDir, backupOnly: !o.copy });
          if (c) {
            copied = { copied: (copied ? copied.copied : 0) + (c.copied || 0), dir: c.dir, backedUp: (copied ? copied.backedUp : 0) + (c.backedUp || 0), backupError: c.backupError || (copied && copied.backupError) || '' };
            if (c.paths && c.paths[p.id]) origPath = c.paths[p.id];
          }
        } catch (_) { }
      }
      try {
        const r = await fetch('__src/' + encodeURIComponent(p.id));
        if (!r.ok) throw new Error('read');
        const file = new File([await r.blob()], newName, { lastModified: p.mtime || Date.now() });
        const items = await addToLibrary([file], recipe, null, base + i + 1);
        if (items[0]) { const L = libOf(items[0]); if (origPath) L.path = origPath; if (o.keywords && o.keywords.length) L.kw = Array.from(new Set(L.kw.concat(o.keywords))); storeItem(items[0]); }
        // Show the photo in the Library at once with the thumbnail already made for the card view: an unedited JPEG
        // looks exactly like it; a RAW shows its camera preview first and gets Lumora's own render later, when the
        // app is idle (upgradeThumbs) — 261 RAWs used to stay blank for about 10 minutes while each was developed.
        if (!recipe && items[0]) {
          try { const t = await fetch('__preview/' + encodeURIComponent(p.id)); if (t.ok) { items[0].thumb = await t.blob(); if (p.raw) items[0].thumbEmbedded = true; storeItem(items[0]); } } catch (_) { }
        }
        added.push(...items);
      } catch (_) { failed++; }
    }
  } finally { D.importing = null; }
  if (o.pairs && added.length > 1) autoStack(added, { pairs: true, bursts: false });
  upgradeThumbs();
  // Show the new photos in the Library, selected.
  S.selection = new Set(added.map(it => it.id));
  D.libAnchor = added.length ? added[0].id : null;
  D.view = 'library'; D.src = null; D.srcPhotos = [];
  // An old search, filter, folder or album could hide them: the new photos were imported but not shown.
  D.lf = Object.assign(D.lf, { min: 0, flag: 0, label: null, q: '', day: '' });
  if (typeof D.col !== 'undefined') D.col = null;
  render();
  let msg = 'Imported ' + photoCount(added.map(it => ({ id: it.id, name: it.name, path: it.name }))) + (recipe ? ' with “' + recipe.name + '”' : '');
  if (failed) msg += ' · ' + failed + ' could not be read';
  if (copied && copied.copied) msg += ' · originals copied';
  if (copied && copied.backedUp) msg += ' · backup copy made';
  if (copied && copied.backupError) msg += ' · backup failed: ' + copied.backupError;
  toast(msg);
  if (o.eject && src && src.kind !== 'folder' && DESK) {
    const ok = await DESK.eject(src.path);
    toast(msg + (ok ? ' · card ejected' : ' · the card could not be ejected'));
    refreshSources(true);
  }
}
/** The camera's own settings for a RAW (Fujifilm: film simulation) as edit params, or null. */
async function cameraParams(blob) {
  try {
    const st = FDF.fujiSettings && FDF.fujiSettings(await blob.slice(0, 16 * 1024 * 1024).arrayBuffer());
    if (!st || st.sim == null || st.sim === 0 || !M.FILM_SIMS[st.sim]) return null;
    return Object.assign(M.defaults(), { sim: st.sim });
  } catch (_) { return null; }
}
/** RAWs imported before this was read (they opened as Provia) get their camera film simulation, if still unedited. */
async function cameraSimPass() {
  for (const it of S.studio.slice()) {
    if (!it.raw || it.camChecked || it.params || S.missing.has(it.id)) continue;
    it.camChecked = true;
    const p = await cameraParams(it.blob);
    if (p && !it.params && it.id !== S.currentId) { it.params = p; if (!it.thumbEmbedded) refreshThumb(it.id); }
    storeItem(it);
    await new Promise(r => setTimeout(r, 0));
  }
}
setTimeout(() => { cameraSimPass().catch(() => { }); }, 4000);

/** RAW photos imported with their camera preview as thumbnail get Lumora's own render, one at a time, only when
 *  nothing else is happening (no import, no thumbnails waiting, the editor not busy), so the app stays quick. */
let upgrading = false;
async function upgradeThumbs() {
  if (upgrading) return;
  upgrading = true;
  try {
    for (;;) {
      await new Promise(r => setTimeout(r, 1500));
      if (D.importing || thumbBusy || thumbQueue.length || S.batchProgress) continue;
      const it = S.studio.find(x => x.thumbEmbedded && x.thumb && !S.missing.has(x.id));
      if (!it) break;
      try {
        const { img } = await decodeBlob(it.blob, STUDIO_THUMB_EDGE * 1.5);
        let cv = null;
        await W.run('thumbs', { type: 'thumbs', img: packImg(img), list: [it.params || M.defaults()], detail: true }, [img.data.buffer], m => { cv = imgToCanvas(m.img); });
        if (!cv || !itemById(it.id)) continue;
        const k = Math.min(1, STUDIO_THUMB_EDGE / Math.max(cv.width, cv.height)), out = document.createElement('canvas');
        out.width = Math.round(cv.width * k); out.height = Math.round(cv.height * k);
        const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cv, 0, 0, out.width, out.height);
        const blob = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.85));
        if (!it.thumbEmbedded) continue; // edited meanwhile: the editor made a fresh thumbnail already
        it.thumb = blob; it.thumbEmbedded = false; storeItem(it);
        const prev = S.thumbs.get(it.id);
        S.thumbs.set(it.id, URL.createObjectURL(blob));
        if (prev) URL.revokeObjectURL(prev);
        updateStudioCell(it.id);
      } catch (_) { it.thumbEmbedded = false; }
    }
  } finally { upgrading = false; }
}
setTimeout(upgradeThumbs, 8000); // also picks up photos left from the last session
// An edit makes a fresh thumbnail of its own: that photo needs no upgrade any more.
const refreshThumbEngine = refreshThumb;
refreshThumb = function (id) { const it = itemById(id); if (it) it.thumbEmbedded = false; return refreshThumbEngine(id); };

/** Files dropped, pasted or opened go straight into the Library (and get selected there). */
async function importDropped(files) {
  const list = [];
  for (const f of Array.from(files || [])) if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|hif|avif|gif|bmp|tiff?)$/i.test(f.name) || await isRawBlob(f)) list.push(f);
  if (!list.length) { toast('No photos found'); return; }
  const items = await addToLibrary(list, null);
  if (SCREEN_OF[D.module] === 'editor') { commit(); flushSave(); }
  D.module = 'import'; S.screen = 'studio'; D.view = 'library'; D.src = null;
  S.selection = new Set(items.map(it => it.id));
  render();
  toast(items.length === 1 ? 'Imported 1 photo' : 'Imported ' + items.length + ' photos');
}

// ------------------------------------------------------------------ Library
function libraryCenter() {
  const all = S.studio, list = libVisible(), n = S.selection.size;
  const nVis = list.filter(it => S.selection.has(it.id)).length, allOn = list.length > 0 && nVis === list.length;
  libExifQueue(); checkMissing(); if (typeof clipQueue === 'function') clipQueue();
  const bar = h('div', { class: 'd-bar' },
    h('button', { class: 'd-selall', disabled: !list.length, onclick: () => (allOn ? clearLibSelection() : selectAllLib()), title: 'Select all (' + MOD_KEY + 'A)' },
      h('span', { class: 'd-check' + (allOn ? ' on' : '') }, allOn ? ICONS.check() : null), 'Select all'),
    h('div', { class: 'd-muted d-mono', style: { fontSize: '12px' } }, nVis + ' of ' + list.length + ' selected' + (list.length !== libPhotoN(all) ? ' · ' + libPhotoN(all) + ' in Library' : '')),
    h('div', { class: 'd-grow' }),
    h('button', { class: 'd-btn', disabled: n !== 1, onclick: libCopy, title: 'Copy edits (' + keyHint('copyE') + ')' }, 'Copy edits'),
    h('button', { class: 'd-btn', disabled: !(S.clipboard && n), onclick: libPaste, title: 'Paste edits (' + keyHint('pasteE') + ')' }, 'Paste edits'),
    h('button', { class: 'd-btn', disabled: !n, onclick: libReset, title: 'Reset (' + keyHint('resetE') + ')' }, 'Reset'),
    h('button', { class: 'd-btn' + (D.cull ? ' cull' : ''), disabled: !list.length || (D.cull && D.cull.running), title: 'Find blurry shots, closed eyes and the best of similar shots', onclick: runCull }, D.cull && !D.cull.running ? '✓ AI Cull' : 'AI Cull'),
    h('button', { class: 'd-btn', disabled: !list.length, title: 'Full view (E)', onclick: () => openLoupe('view') }, 'View'),
    h('button', { class: 'd-btn', disabled: list.length < 2, title: 'Compare (C)', onclick: () => openLoupe('compare') }, 'Compare'),
    h('button', { class: 'd-btn', disabled: n !== 1, onclick: () => openInEditor(firstSelectedOrFirst(), 'qmenu') }, 'Edit', h('span', { class: 'd-kbd' }, '↵')));
  const dayTitle = D.lf.day ? (() => { const [y, m, d] = D.lf.day.split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; })() : '';
  const colBar = (typeof libCollectionTitle === 'function' && libCollectionTitle()) || (dayTitle ? { title: dayTitle, sub: 'Photos taken that day', clear: () => { D.lf.day = ''; render(); } } : null);
  const grid = D.libView === 'calendar' && all.length ? calendarView(list) : h('div', { class: 'd-grid', 'data-keep': 'library' },
    list.length ? list.map((it, i) => libraryCell(it, i, list)) :
      all.length ? h('div', { class: 'd-empty' }, 'No photos match.', ' ', h('button', { class: 'd-amber', onclick: () => { D.lf = { min: 0, flag: 0, label: null, q: '', day: '' }; if (typeof libClearCollection === 'function') libClearCollection(); render(); } }, 'Show all photos'))
        : h('div', { class: 'd-empty' }, h('div', { style: { fontSize: '15px', color: 'var(--d-text)' } }, 'Your Library is empty'),
          'Choose a memory card or folder on the left, drop photos here, or ', h('button', { class: 'd-amber', onclick: pickFiles }, 'browse files'), '.'));
  return h('div', { class: 'd-center', style: { background: 'var(--d-bg)' } }, bar, all.length && !D.hideFilter ? filterBar() : null, cullBanner(),
    colBar ? h('div', { class: 'd-colbar' }, h('span', { style: { fontWeight: 600 } }, colBar.title), h('span', { class: 'd-muted', style: { fontSize: '12px' } }, colBar.sub), h('div', { class: 'd-grow' }),
      h('button', { class: 'd-amber', style: { fontSize: '12px' }, onclick: colBar.clear }, 'Show all photos')) : null,
    grid);
}
function libraryCell(it, index, list) {
  ensureThumb(it.id);
  const url = S.thumbs.get(it.id), sel = S.selection.has(it.id), p = it.params, L = libOf(it);
  const copied = S.clipboard && S.clipboard.fromId === it.id, pasted = S.justPasted.has(it.id);
  const ext = (String(it.name).match(/\.([a-z0-9]+)$/i) || [, it.raw ? 'RAW' : ''])[1].toUpperCase();
  const vcN = L.vc != null ? virtualCopyNumber(it) : 0;
  const stackN = libStackBadge(it);
  const missing = isMissing(it);
  const cell = h('div', { class: 'd-cell' + (sel ? ' sel' : '') + (L.f === -1 ? ' rej' : ''), 'data-cell': it.id, title: it.name, role: 'option', 'aria-selected': String(sel),
    onclick: e => libClick(it.id, index, e, list), ondblclick: () => openInEditor(it.id, 'qmenu'),
    oncontextmenu: e => { if (typeof libContextMenu === 'function') libContextMenu(e, it, index, list); },
    draggable: true, ondragstart: e => { if (!S.selection.has(it.id)) { S.selection = new Set([it.id]); D.libAnchor = it.id; } e.dataTransfer.setData('text/lumora-ids', [...S.selection].join(',')); e.dataTransfer.effectAllowed = 'copy'; } },
    url ? h('img', { class: 'th', src: url, alt: '', draggable: false }) : null,
    h('div', { class: 'd-check' }, sel ? ICONS.check() : null),
    vcN ? h('div', { class: 'd-tag vc' }, 'COPY ' + vcN) : null,
    stackN ? h('div', { class: 'd-tag stk', role: 'button', title: 'Stack of ' + stackN + ' photos — click to open', onclick: e => { e.stopPropagation(); D.openStacks.add(L.stack); render(); } }, '▣ ' + stackN) : null,
    copied ? h('div', { class: 'd-tag tr copied' }, 'COPIED') : pasted ? h('div', { class: 'd-tag tr done' }, 'PASTED') : null,
    L.f ? h('div', { class: 'd-tag flag ' + (L.f === 1 ? 'pick' : 'rej'), style: copied || pasted ? { top: '28px' } : null }, L.f === 1 ? '⚑ PICK' : '✕ REJ') : null,
    p ? h('div', { class: 'd-tag bl edit' }, M.simCode(p.sim)) : null,
    ext ? h('div', { class: 'd-tag br' }, ext) : null,
    L.r ? h('div', { class: 'd-stars', 'aria-label': L.r + ' stars' }, '★'.repeat(L.r)) : null,
    L.l ? h('div', { class: 'd-label', style: { background: LABEL_COLOR[L.l] } }) : null,
    cullTag(it),
    missing ? h('div', { class: 'd-missing' }, h('span', null, '!'), 'Photo missing') : null,
    h('div', { class: 'd-name' }, it.name));
  return cell;
}
/** "COPY 1", "COPY 2"… in the order the virtual copies of one original were made. */
function virtualCopyNumber(it) {
  const orig = libOf(it).vc;
  const copies = S.studio.filter(x => libOf(x).vc === orig).sort((a, b) => a.id - b.id);
  return copies.indexOf(it) + 1;
}
/** Number shown on the top photo of a closed stack (0 = no badge). */
function libStackBadge(it) {
  const L = libOf(it);
  if (L.stack == null || D.stacksOpen || D.openStacks.has(L.stack)) return 0;
  const n = S.studio.filter(x => libOf(x).stack === L.stack).length;
  return n > 1 ? n : 0;
}
function libClick(id, index, e, list = libVisible()) {
  // The tick box in a tile's corner adds or removes that photo, like on the card view; clicking the picture selects
  // only it. It used to replace the selection, so ticking several photos was impossible without Ctrl.
  const box = !!(e.target && e.target.closest && e.target.closest('.d-check'));
  const mod = e.ctrlKey || e.metaKey || box;
  if (e.shiftKey && D.libAnchor != null) {
    const a = list.findIndex(x => x.id === D.libAnchor);
    if (a >= 0) {
      if (!mod) S.selection.clear();
      const [lo, hi] = a < index ? [a, index] : [index, a];
      for (let i = lo; i <= hi; i++) S.selection.add(list[i].id);
    }
  } else if (mod) {
    S.selection.has(id) ? S.selection.delete(id) : S.selection.add(id);
    D.libAnchor = id;
  } else {
    S.selection = new Set([id]);
    D.libAnchor = id;
  }
  render();
}
function selectAllLib() { S.selection = new Set(libVisible().map(it => it.id)); render(); }
function clearLibSelection() { S.selection.clear(); render(); }
const selectedItems = () => S.studio.filter(it => S.selection.has(it.id));

// --- actions (shortcuts call these too)
function libCopy() {
  const sel = selectedItems();
  if (sel.length !== 1) { toast(sel.length ? 'Select just one photo to copy its edits' : 'Select a photo to copy its edits'); return; }
  if (!sel[0].params) { toast(sel[0].name + ' has no edits to copy'); return; }
  copyEdits(sel[0].id);
}
function libPaste() {
  if (!S.clipboard) return; // (an image on the clipboard is imported by the paste event instead)
  if (!S.selection.size) { toast('Select the photos to paste to'); return; }
  if (!D.pasteParts.size) { toast('Tick at least one part to paste'); return; }
  pasteToSelection(new Set(D.pasteParts));
}
function libReset() {
  const edited = selectedItems().filter(it => it.params);
  if (!edited.length) { toast(S.selection.size ? 'The selected photos have no edits' : 'Select photos to reset'); return; }
  resetSelection();
}
function libRemove() {
  if (!S.selection.size) return;
  removeSelection();
  // The web text says "Studio": the desktop calls it the Library.
  const t = document.querySelector('.toast .grow'); if (t) t.textContent = t.textContent.replace('Studio', 'Library');
}
function libApplyRecipe(r) {
  const targets = selectedItems();
  if (!r || !targets.length) return;
  const before = snapshot();
  targets.forEach(it => {
    const p = M.withGeometryOf(r.params, it.params || M.defaults());
    it.params = M.isDefault(p) ? null : p;
    storeItem(it); refreshThumb(it.id);
  });
  render();
  offerUndo(targets.length === 1 ? 'Applied “' + r.name + '” to 1 photo' : 'Applied “' + r.name + '” to ' + targets.length + ' photos', before);
}

function libraryPanel() {
  const sel = selectedItems(), n = sel.length, clip = S.clipboard;
  const one = n === 1 ? sel[0] : null;
  const card = (title, ...kids) => h('div', { class: 'd-col', style: { gap: '9px', padding: '14px 16px', borderBottom: '1px solid var(--d-line)' } }, h('div', { class: 'd-cap' }, title), kids);
  let recipePick = D.libRecipe || (S.recipes[0] ? String(S.recipes[0].id) : '');
  const allParts = D.pasteParts.size === M.PASTE_PARTS.length;
  return h('div', { class: 'd-right' },
    h('div', { class: 'd-scroll d-col', style: { flex: '1' }, 'data-keep': 'libpanel' },
      photoInfoCard(sel),
      rateLabelCard(sel),
      h('div', { class: 'd-col', style: { gap: '6px', padding: '12px 16px', borderBottom: '1px solid var(--d-line)' } },
        h('button', { class: 'd-btn d-btnkey', disabled: !n, onclick: () => makeVirtualCopy(sel) }, h('span', null, 'Make virtual copy'), h('span', { class: 'd-kbd' }, IS_MAC ? "⌘'" : "Ctrl+'")),
        h('div', { class: 'd-note' }, 'A second edit of the same photo — no extra file on disk.'),
        one && D.missingIds.has(one.id) ? missingBox(one) : null),
      keywordsCard(sel),
      card('Copy & paste edits',
        // One button per line, the shortcut on the right (side by side they ran past the panel's edge).
        h('div', { class: 'd-col', style: { gap: '6px' } },
          h('button', { class: 'd-btn d-btnkey', disabled: !(one && one.params), onclick: libCopy }, h('span', null, 'Copy edits'), h('span', { class: 'd-kbd' }, keyHint('copyE'))),
          h('button', { class: 'd-btn d-btnkey', disabled: !(clip && n), onclick: libPaste }, h('span', null, 'Paste edits'), h('span', { class: 'd-kbd' }, keyHint('pasteE')))),
        clip ? h('div', { class: 'd-note' }, 'Copied from ' + clip.fromName + ' · ' + M.copySummary(clip.params)) : null,
        clip ? h('div', { class: 'd-row', 'data-paste-parts': '1' }, h('div', { class: 'd-grow d-sub d-muted' }, 'What to paste'),
          h('button', { class: 'd-amber', style: { fontSize: '12px' }, onclick: () => { D.pasteParts = allParts ? new Set() : new Set(M.PASTE_PARTS.map(p => p.id)); LS.set('desk.pasteParts', [...D.pasteParts]); render(); } }, allParts ? 'Clear all' : 'Select all')) : null,
        clip ? M.PASTE_PARTS.map(p => tick(p.title, D.pasteParts.has(p.id), on => { on ? D.pasteParts.add(p.id) : D.pasteParts.delete(p.id); LS.set('desk.pasteParts', [...D.pasteParts]); render(); })) : null,
        h('div', { class: 'd-row', style: { gap: '8px' } },
          h('button', { class: 'd-btn d-grow', disabled: !sel.some(it => it.params), onclick: libReset }, 'Reset', h('span', { class: 'd-kbd' }, keyHint('resetE'))),
          h('button', { class: 'd-btn d-grow', disabled: !n, onclick: libRemove }, 'Remove', h('span', { class: 'd-kbd' }, keyHint('del'))))),
      card('Recipe',
        S.recipes.length ? selectBox(S.recipes.map(r => [String(r.id), r.name]), recipePick, v => { D.libRecipe = v; }, { label: 'Recipe' }) : h('div', { class: 'd-note' }, 'No recipes yet — save one in Q Menu.'),
        h('button', { class: 'd-btn', disabled: !n || !S.recipes.length, onclick: () => libApplyRecipe(S.recipes.find(r => String(r.id) === (D.libRecipe || recipePick))) },
          n > 1 ? 'Apply to ' + n + ' photos' : 'Apply to selection')),
      card('Export selected',
        pills(M.BUILT_IN_PRESETS.map(p => [p.name, p.name]), D.quickPreset, v => { D.quickPreset = v; LS.set('desk.quickPreset', v); render(); }),
        h('div', { class: 'd-note' }, (M.BUILT_IN_PRESETS.find(p => p.name === D.quickPreset) || M.BUILT_IN_PRESETS[1]).detail + ' · saved to ' + (D.exportDir || 'Pictures/Lumora Film')),
        S.batchProgress ? h('div', { class: 'd-progress' }, h('div', { id: 'qexbar', style: { width: (D.quickPct || 0) + '%' } })) : null,
        h('button', { class: 'd-btn amber', id: 'qexbtn', disabled: !n || S.exporting, onclick: () => quickExport() },
          S.batchProgress || (exportPick(sel).length > 1 ? 'Export ' + exportPick(sel).length + ' photos' : 'Export photo')),
        h('button', { class: 'd-btn outline', disabled: !n, onclick: () => { S.exportTargets = exportPick(sel).map(it => it.id); setModule('export'); } }, 'More export settings…'))));
}
/** PHOTO INFO: file, camera, lens, settings, date and size of the first selected photo (can be hidden). */
D.infoOpen = LS.get('desk.infoOpen', true);
function photoInfoCard(sel) {
  const it = sel[0], L = it ? libOf(it) : null, e = (L && L.exif) || {};
  if (it && S.currentId === it.id && S.fullW && !e.w && L.exif) { L.exif.w = S.fullW; L.exif.h = S.fullH; storeItem(it); }
  const vcN = L && L.vc != null ? virtualCopyNumber(it) : 0;
  const mb = e.size ? (e.size >= 1048576 ? Math.round(e.size / 1048576) + ' MB' : Math.max(1, Math.round(e.size / 1024)) + ' KB') : '';
  const rows = it ? [
    ['File', it.name + (vcN ? ' (copy ' + vcN + ')' : '') + (sel.length > 1 ? ' + ' + (sel.length - 1) + ' more' : '')],
    ['Camera', cameraText(e) || '—'],
    ['Lens', e.lens || '—'],
    ['Settings', [exposureText(e.exp), e.fn ? 'f/' + e.fn : '', e.iso ? 'ISO ' + e.iso : '', e.focal ? e.focal + ' mm' : ''].filter(Boolean).join(' · ') || '—'],
    ['Taken', e.time ? dateText(e.time) + ' · ' + timeText(e.time) : '—'],
    ['Size', [e.w ? e.w + ' × ' + e.h : '', mb].filter(Boolean).join(' · ') || '—'],
  ] : [];
  return h('div', { class: 'd-col', style: { gap: '9px', padding: '14px 16px', borderBottom: '1px solid var(--d-line)' } },
    h('div', { class: 'd-row' }, h('div', { class: 'd-cap d-grow' }, 'Photo info'),
      h('button', { class: 'd-amber', style: { fontSize: '11px' }, onclick: () => { D.infoOpen = !D.infoOpen; LS.set('desk.infoOpen', D.infoOpen); render(); } }, D.infoOpen ? 'Hide' : 'Show')),
    D.infoOpen ? (it ? h('div', { class: 'd-info' }, rows.map(([k, v]) => [h('span', { class: 'd-muted' }, k), h('span', { class: 'd-mono', title: v }, v)]))
      : h('div', { class: 'd-note' }, 'Click a photo to select it · double-click to edit.')) : null);
}
/** KEYWORDS: chips of the first selected photo; a new keyword (Enter) goes onto every selected photo. */
const KEYWORD_LIST = ['street', 'portrait', 'landscape', 'night', 'travel', 'family', 'city', 'nature', 'architecture', 'food', 'beach', 'mountains', 'sunset', 'dusk', 'snow', 'friends', 'pets', 'flowers', 'black and white', 'film'];
function keywordSuggestions(it, n = 4) {
  const have = new Set(libOf(it).kw.map(k => k.toLowerCase()));
  // Keywords already used in the Library first (most used), then the built-in list.
  const count = new Map();
  S.studio.forEach(x => libOf(x).kw.forEach(k => count.set(k, (count.get(k) || 0) + 1)));
  const used = [...count.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  const out = [];
  for (const k of used.concat(KEYWORD_LIST)) { if (!have.has(k.toLowerCase()) && !out.some(o => o.toLowerCase() === k.toLowerCase())) out.push(k); if (out.length >= n) break; }
  return out;
}
function keywordsCard(sel) {
  const it = sel[0], kw = it ? libOf(it).kw : [];
  if (it && (!D.aiSuggest || D.aiSuggest.id !== it.id) && D.aiSuggestFor !== it.id && typeof clipSuggest === 'function') {
    D.aiSuggestFor = it.id;
    clipSuggest(it, 6).then(words => { if (words && words.length) { D.aiSuggest = { id: it.id, words }; if (D.module === 'import' && !typingIn(document.activeElement)) render(); } }).catch(() => {});
  }
  const input = h('input', { class: 'd-search', id: 'kwi', style: { maxWidth: 'none', marginLeft: '0' }, placeholder: 'Add keyword, press Enter', 'aria-label': 'Add keyword', disabled: !it });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const words = input.value.split(',').map(w => w.trim()).filter(Boolean);
    if (!words.length) return;
    words.forEach(w => addKeyword(w, sel));
    const el = document.getElementById('kwi'); if (el) el.focus();
  });
  return h('div', { class: 'd-col', style: { gap: '9px', padding: '14px 16px', borderBottom: '1px solid var(--d-line)' } },
    h('div', { class: 'd-cap' }, 'Keywords'),
    kw.length ? h('div', { class: 'd-chips' }, kw.map(k => h('span', { class: 'd-chip' }, k,
      h('button', { 'aria-label': 'Remove keyword ' + k, title: 'Remove from the selected photos', onclick: () => removeKeyword(k, sel) }, '✕')))) : null,
    input,
    it ? h('div', { class: 'd-row', style: { gap: '6px', flexWrap: 'wrap' } }, h('span', { class: 'd-muted', style: { fontSize: '11px' } }, D.aiSuggest && D.aiSuggest.id === it.id ? 'Suggested (AI):' : 'Suggested:'),
      (D.aiSuggest && D.aiSuggest.id === it.id ? D.aiSuggest.words.filter(w => !libOf(it).kw.some(k => k.toLowerCase() === w.toLowerCase())) : keywordSuggestions(it)).map(k => h('button', { class: 'd-chip add', onclick: () => addKeyword(k, sel) }, '+ ' + k))) : null);
}
/** RATE & LABEL: stars, Pick / Reject / Unflag and colour labels for the selected photos (keys 0–5, P, X, U, 6–9). */
function rateLabelCard(sel) {
  const n = sel.length, L = n ? libOf(sel[0]) : null;
  const same = f => n && sel.every(it => f(libOf(it)) === f(L));
  const r = same(x => x.r) ? L.r : 0, flag = same(x => x.f) ? L.f : null, label = same(x => x.l) ? L.l : null;
  return h('div', { class: 'd-col', style: { gap: '10px', padding: '14px 16px', borderBottom: '1px solid var(--d-line)' } },
    h('div', { class: 'd-cap' }, 'Rate & label ', h('span', { class: 'd-muted', style: { textTransform: 'none', letterSpacing: '0' } }, '· ' + (n ? n + ' selected' : 'select photos'))),
    h('div', { class: 'd-row', style: { gap: '2px' } },
      [1, 2, 3, 4, 5].map(k => h('button', { class: 'd-star' + (k <= r ? ' on' : ''), 'aria-label': 'Rate ' + k, title: 'Rate ' + k + ' (' + k + ')', disabled: !n, onclick: () => setRating(k, sel, true) }, '★')),
      h('div', { class: 'd-grow' }), h('span', { class: 'd-mono d-muted', style: { fontSize: '10px' } }, 'keys 1–5 · 0 clears')),
    h('div', { class: 'd-row', style: { gap: '6px' } },
      h('button', { class: 'd-btn d-grow' + (flag === 1 ? ' on' : ''), disabled: !n, onclick: () => setFlag(1, sel) }, '⚑ Pick', h('span', { class: 'd-kbd' }, 'P')),
      h('button', { class: 'd-btn d-grow' + (flag === -1 ? ' on rej' : ''), disabled: !n, onclick: () => setFlag(-1, sel) }, '✕ Reject', h('span', { class: 'd-kbd' }, 'X')),
      h('button', { class: 'd-btn d-grow', disabled: !n, onclick: () => setFlag(0, sel) }, 'Unflag', h('span', { class: 'd-kbd' }, 'U'))),
    h('div', { class: 'd-row', style: { gap: '8px' } },
      LABELS.map(([id, col, name], i) => h('button', { class: 'd-lbl' + (label === id ? ' on' : ''), style: { background: col }, disabled: !n,
        'aria-label': name + ' label', title: name + (i < 4 ? ' (' + (6 + i) + ')' : ''), onclick: () => setLabel(id, sel) })),
      h('div', { class: 'd-grow' }), h('span', { class: 'd-mono d-muted', style: { fontSize: '10px' } }, 'keys 6–9')));
}
/** Exports the selection with a quick preset straight into the export folder. */
async function quickExport() {
  const items = exportPick(selectedItems());
  if (!items.length || S.exporting) return;
  const pr = M.BUILT_IN_PRESETS.find(p => p.name === D.quickPreset) || M.BUILT_IN_PRESETS[1];
  const settings = M.presetApply(pr, S.exportSettings);
  const e = D.exp;
  await deskExportItems(items, settings, {
    subfolder: e.dated ? todayStamp() : '', ifExists: e.ifExists, nameOf: (it, i) => exportNameOf(it, i, e),
    border: e.border ? { color: e.borderColor } : null, after: e.after,
    onProgress: (i, total) => {
      D.quickPct = Math.round(i / total * 100);
      S.batchProgress = 'Exporting ' + Math.min(total, i + 1) + ' of ' + total + '…';
      const b = document.getElementById('qexbtn'), bar = document.getElementById('qexbar');
      if (b && bar) { b.textContent = S.batchProgress; bar.style.width = D.quickPct + '%'; } else render();
      updateHeadInfo();
    },
  });
}

// Undo after paste / recipe / reset: only the photos whose edits change get a new thumbnail. The shared version
// re-rendered every photo in the Library (275 here), so the few that changed waited minutes behind the rest.
if (typeof offerUndo === 'function') offerUndo = function (text, before) {
  toast(text, () => {
    const changed = new Set(before.filter(b => { const it = itemById(b.id); return !it || it.params !== b.params; }).map(b => b.id));
    const removed = before.filter(b => !S.studio.some(s => s.id === b.id));
    S.studio = before.map(b => Object.assign(itemById(b.id) || b, { params: b.params }));
    S.studio.forEach(it => { if (changed.has(it.id)) storeItem(it); });
    removed.forEach(it => storeItem(it));
    changed.forEach(id => refreshThumb(id));
    render();
  });
};
