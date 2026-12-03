/* Lumora Film desktop — Import & Library: memory cards / drives / folders, the source grid with
   import options, and the Library (selection, copy/paste edits, reset/remove with Undo, recipes, quick export). */
'use strict';

const IMPORT_DEFAULTS = { copy: true, recipe: '', skipImported: true, rawOnly: false, eject: false };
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
  list.forEach(p => { if (!lib.has(srcKey(p))) D.srcSel.add(p.id); });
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
/** What would be imported with the current options. */
function importPlan() {
  const lib = libraryKeys();
  let list = visibleSourcePhotos().filter(p => D.srcSel.has(p.id));
  if (D.importOpts.skipImported) list = list.filter(p => !lib.has(srcKey(p)));
  if (D.importOpts.rawOnly) {
    const base = p => (p.folder || '') + '/' + p.name.replace(/\.[^.]+$/, '').toLowerCase();
    const raws = new Set(list.filter(p => p.raw).map(base));
    list = list.filter(p => p.raw || !raws.has(base(p)));
  }
  return list;
}

// ------------------------------------------------------------------ the Import module view
D.views.import = function () {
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
        h('span', { class: 'd-grow' }, 'All photos'), h('span', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, String(S.studio.length))),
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
  const list = visibleSourcePhotos(), lib = libraryKeys();
  const allSel = list.length > 0 && list.every(p => D.srcSel.has(p.id));
  const bar = h('div', { class: 'd-bar' },
    h('div', { style: { fontWeight: 600 } }, D.src ? D.src.name : ''),
    h('div', { class: 'd-muted d-mono', style: { fontSize: '12px' } }, D.srcLoading ? 'Reading…' : list.length + (list.length === 1 ? ' photo' : ' photos') + ' · ' + D.srcSel.size + ' selected'),
    h('div', { class: 'd-grow' }),
    h('button', { class: 'd-btn', disabled: !list.length, onclick: () => { if (allSel) list.forEach(p => D.srcSel.delete(p.id)); else list.forEach(p => D.srcSel.add(p.id)); render(); } }, allSel ? 'Select none' : 'Select all'),
    seg([['all', 'All'], ['raw', 'RAW only'], ['jpg', 'JPG only']], D.srcFilter, v => { D.srcFilter = v; render(); }, { label: 'Filter' }),
    seg([['new', 'Newest'], ['old', 'Oldest']], D.srcSort, v => { D.srcSort = v; render(); }, { label: 'Sort' }));
  const grid = h('div', { class: 'd-grid', 'data-keep': 'src:' + D.view },
    D.srcLoading ? h('div', { class: 'd-empty' }, 'Looking for photos…')
      : !list.length ? h('div', { class: 'd-empty' }, D.srcPhotos.length ? 'No photos match this filter.' : 'No photos found here.')
        : list.map((p, i) => sourceCell(p, i, list, lib.has(srcKey(p)))));
  return h('div', { class: 'd-center', style: { background: 'var(--d-bg)' } }, bar, grid);
}
/** One thumbnail element per photo, kept across re-renders so clicking or selecting never reloads
 *  pictures from the card. Small cached thumbnails come from the app; the full file is only a fallback. */
const srcThumbEls = new Map();
function sourceThumb(p) {
  let el = srcThumbEls.get(p.id);
  if (el) return el;
  const img = h('img', { src: '__preview/' + encodeURIComponent(p.id), alt: '', loading: 'lazy', decoding: 'async', draggable: false });
  let triedFull = false;
  img.addEventListener('error', () => {
    if (!p.raw && !triedFull) { triedFull = true; img.src = '__src/' + encodeURIComponent(p.id); return; }
    const ph = h('div', { class: 'd-placeholder', style: { position: 'absolute', inset: '0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--d-mono)', fontSize: '11px' } }, p.ext || 'RAW');
    srcThumbEls.set(p.id, ph);
    img.replaceWith(ph);
  });
  if (srcThumbEls.size > 6000) srcThumbEls.clear();
  srcThumbEls.set(p.id, img);
  return img;
}
function sourceCell(p, index, list, imported) {
  const sel = D.srcSel.has(p.id);
  const img = sourceThumb(p);
  const click = e => {
    if (e.shiftKey && D.srcAnchor != null) {
      const a = list.findIndex(x => x.id === D.srcAnchor);
      if (a >= 0) { const [lo, hi] = a < index ? [a, index] : [index, a]; for (let i = lo; i <= hi; i++) D.srcSel.add(list[i].id); }
    } else sel ? D.srcSel.delete(p.id) : D.srcSel.add(p.id);
    D.srcAnchor = p.id;
    render();
  };
  return h('div', { class: 'd-cell' + (sel ? ' sel' : '') + (imported ? ' dim' : ''), role: 'checkbox', 'aria-checked': String(sel), title: p.name, onclick: click },
    img,
    h('div', { class: 'd-check' }, sel ? ICONS.check() : null),
    imported ? h('div', { class: 'd-tag tr done' }, 'IMPORTED') : null,
    h('div', { class: 'd-tag br' }, p.ext),
    h('div', { class: 'd-name' }, p.name));
}

// ------------------------------------------------------------------ import options + run
function importPanel() {
  const o = D.importOpts, plan = importPlan(), n = plan.length;
  const isDevice = D.src && D.src.kind !== 'folder';
  const run = D.importing;
  return h('div', { class: 'd-right' },
    h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '16px', gap: '14px' } },
      h('div', { class: 'd-cap' }, 'Import options'),
      seg([[true, 'Copy to library'], [false, 'Use in place']], o.copy, v => setImportOpt('copy', v)),
      h('div', { class: 'd-note' }, o.copy ? 'Originals are also copied to Pictures/Lumora Film/Originals/' + todayStamp() + '.'
        : 'Photos are added to the Library; the originals stay where they are.'),
      h('div', { class: 'd-hr' }),
      h('div', { class: 'd-col', style: { gap: '6px' } }, h('div', null, 'Apply recipe while importing'),
        selectBox([['', 'None']].concat(S.recipes.map(r => [String(r.id), r.name])), o.recipe, v => setImportOpt('recipe', v), { label: 'Recipe' })),
      h('div', { class: 'd-hr' }),
      tick('Skip photos already imported', o.skipImported, v => setImportOpt('skipImported', v)),
      tick('RAW + JPG pairs: import the RAW only', o.rawOnly, v => setImportOpt('rawOnly', v)),
      isDevice ? tick('Eject card when done', o.eject, v => setImportOpt('eject', v)) : null),
    h('div', { style: { padding: '14px 16px 16px', borderTop: '1px solid var(--d-line)', display: 'flex', flexDirection: 'column', gap: '10px' } },
      run ? h('div', { class: 'd-progress' }, h('div', { id: 'impbar', style: { width: Math.round(run.done / Math.max(1, run.total) * 100) + '%' } })) : null,
      h('button', { class: 'd-primary', id: 'impbtn', disabled: !n || !!run, onclick: () => runImport(plan) },
        run ? run.text : n ? 'Import ' + n + (n === 1 ? ' photo' : ' photos') : 'Select photos to import')));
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

/** Adds photo files to the Library (newest first), optionally with a recipe. Returns the new items. */
async function addToLibrary(files, recipe, onStep, addedAt) {
  const items = [], base = addedAt || Date.now();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const raw = await isRawBlob(f);
    const params = recipe ? M.withGeometryOf(recipe.params, M.defaults()) : null;
    const it = { id: newItemId(), name: f.name || 'Photo', added: base + files.length - i, params: params && !M.isDefault(params) ? params : null, blob: f, thumb: null, raw };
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
      if (o.copy && DESK) {
        try {
          const c = await DESK.copyOriginals([p.id]);
          if (c) { copied = { copied: (copied ? copied.copied : 0) + (c.copied || 0), dir: c.dir }; if (c.paths && c.paths[p.id]) origPath = c.paths[p.id]; }
        } catch (_) { }
      }
      try {
        const r = await fetch('__src/' + encodeURIComponent(p.id));
        if (!r.ok) throw new Error('read');
        const file = new File([await r.blob()], p.name, { lastModified: p.mtime || Date.now() });
        const items = await addToLibrary([file], recipe, null, base + i + 1);
        if (items[0] && origPath) { libOf(items[0]).path = origPath; storeItem(items[0]); }
        // An unedited JPEG looks exactly like its grid thumbnail: reuse it so the Library shows it at once.
        if (!p.raw && !recipe && items[0]) {
          try { const t = await fetch('__preview/' + encodeURIComponent(p.id)); if (t.ok) { items[0].thumb = await t.blob(); storeItem(items[0]); } } catch (_) { }
        }
        added.push(...items);
      } catch (_) { failed++; }
    }
  } finally { D.importing = null; }
  // Show the new photos in the Library, selected.
  S.selection = new Set(added.map(it => it.id));
  D.libAnchor = added.length ? added[0].id : null;
  D.view = 'library'; D.src = null; D.srcPhotos = [];
  render();
  let msg = (added.length === 1 ? 'Imported 1 photo' : 'Imported ' + added.length + ' photos') + (recipe ? ' with “' + recipe.name + '”' : '');
  if (failed) msg += ' · ' + failed + ' could not be read';
  if (copied && copied.copied) msg += ' · originals copied';
  toast(msg);
  if (o.eject && src && src.kind !== 'folder' && DESK) {
    const ok = await DESK.eject(src.path);
    toast(msg + (ok ? ' · card ejected' : ' · the card could not be ejected'));
    refreshSources(true);
  }
}
/** Files dropped, pasted or opened go straight into the Library (and get selected there). */
async function importDropped(files) {
  const list = [];
  for (const f of Array.from(files || [])) if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif|gif|bmp|tiff?)$/i.test(f.name) || await isRawBlob(f)) list.push(f);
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
  libExifQueue(); checkMissing();
  const bar = h('div', { class: 'd-bar' },
    h('button', { class: 'd-selall', disabled: !list.length, onclick: () => (allOn ? clearLibSelection() : selectAllLib()), title: 'Select all (' + MOD_KEY + 'A)' },
      h('span', { class: 'd-check' + (allOn ? ' on' : '') }, allOn ? ICONS.check() : null), 'Select all'),
    h('div', { class: 'd-muted d-mono', style: { fontSize: '12px' } }, nVis + ' of ' + list.length + ' selected' + (list.length !== all.length ? ' · ' + all.length + ' in Library' : '')),
    h('div', { class: 'd-grow' }),
    h('button', { class: 'd-btn', disabled: n !== 1, onclick: libCopy, title: 'Copy edits (' + MOD_KEY + 'C)' }, 'Copy edits'),
    h('button', { class: 'd-btn', disabled: !(S.clipboard && n), onclick: libPaste, title: 'Paste edits (' + MOD_KEY + 'V)' }, 'Paste edits'),
    h('button', { class: 'd-btn', disabled: !n, onclick: libReset, title: 'Reset (' + MOD_KEY + 'R)' }, 'Reset'),
    h('button', { class: 'd-btn', disabled: n !== 1, onclick: () => openInEditor(firstSelectedOrFirst(), 'qmenu') }, 'Edit', h('span', { class: 'd-kbd' }, '↵')));
  const dayTitle = D.lf.day ? (() => { const [y, m, d] = D.lf.day.split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; })() : '';
  const colBar = (typeof libCollectionTitle === 'function' && libCollectionTitle()) || (dayTitle ? { title: dayTitle, sub: 'Photos taken that day', clear: () => { D.lf.day = ''; render(); } } : null);
  const grid = D.libView === 'calendar' && all.length ? calendarView(list) : h('div', { class: 'd-grid', 'data-keep': 'library' },
    list.length ? list.map((it, i) => libraryCell(it, i, list)) :
      all.length ? h('div', { class: 'd-empty' }, 'No photos match.', ' ', h('button', { class: 'd-amber', onclick: () => { D.lf = { min: 0, flag: 0, label: null, q: '', day: '' }; if (typeof libClearCollection === 'function') libClearCollection(); render(); } }, 'Show all photos'))
        : h('div', { class: 'd-empty' }, h('div', { style: { fontSize: '15px', color: 'var(--d-text)' } }, 'Your Library is empty'),
          'Choose a memory card or folder on the left, drop photos here, or ', h('button', { class: 'd-amber', onclick: pickFiles }, 'browse files'), '.'));
  return h('div', { class: 'd-center', style: { background: 'var(--d-bg)' } }, bar, all.length ? filterBar() : null,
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
  const mod = e.ctrlKey || e.metaKey;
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
        h('button', { class: 'd-btn', disabled: !n, onclick: () => makeVirtualCopy(sel) }, 'Make virtual copy', h('span', { class: 'd-kbd' }, IS_MAC ? "⌘'" : "Ctrl+'")),
        h('div', { class: 'd-note' }, 'A second edit of the same photo — no extra file on disk.'),
        one && D.missingIds.has(one.id) ? missingBox(one) : null),
      keywordsCard(sel),
      card('Copy & paste edits',
        h('div', { class: 'd-row', style: { gap: '8px' } },
          h('button', { class: 'd-btn d-grow', disabled: !(one && one.params), onclick: libCopy }, 'Copy edits', h('span', { class: 'd-kbd' }, MOD_KEY + 'C')),
          h('button', { class: 'd-btn d-grow', disabled: !(clip && n), onclick: libPaste }, 'Paste edits', h('span', { class: 'd-kbd' }, MOD_KEY + 'V'))),
        clip ? h('div', { class: 'd-note' }, 'Copied from ' + clip.fromName + ' · ' + M.copySummary(clip.params)) : null,
        clip ? h('div', { class: 'd-row', 'data-paste-parts': '1' }, h('div', { class: 'd-grow d-sub d-muted' }, 'What to paste'),
          h('button', { class: 'd-amber', style: { fontSize: '12px' }, onclick: () => { D.pasteParts = allParts ? new Set() : new Set(M.PASTE_PARTS.map(p => p.id)); LS.set('desk.pasteParts', [...D.pasteParts]); render(); } }, allParts ? 'Clear all' : 'Select all')) : null,
        clip ? M.PASTE_PARTS.map(p => tick(p.title, D.pasteParts.has(p.id), on => { on ? D.pasteParts.add(p.id) : D.pasteParts.delete(p.id); LS.set('desk.pasteParts', [...D.pasteParts]); render(); })) : null,
        h('div', { class: 'd-row', style: { gap: '8px' } },
          h('button', { class: 'd-btn d-grow', disabled: !sel.some(it => it.params), onclick: libReset }, 'Reset', h('span', { class: 'd-kbd' }, MOD_KEY + 'R')),
          h('button', { class: 'd-btn d-grow', disabled: !n, onclick: libRemove }, 'Remove', h('span', { class: 'd-kbd' }, IS_MAC ? '⌫' : 'Del')))),
      card('Recipe',
        S.recipes.length ? selectBox(S.recipes.map(r => [String(r.id), r.name]), recipePick, v => { D.libRecipe = v; }, { label: 'Recipe' }) : h('div', { class: 'd-note' }, 'No recipes yet — save one in Q Menu.'),
        h('button', { class: 'd-btn', disabled: !n || !S.recipes.length, onclick: () => libApplyRecipe(S.recipes.find(r => String(r.id) === (D.libRecipe || recipePick))) },
          n > 1 ? 'Apply to ' + n + ' photos' : 'Apply to selection')),
      card('Export selected',
        pills(M.BUILT_IN_PRESETS.map(p => [p.name, p.name]), D.quickPreset, v => { D.quickPreset = v; LS.set('desk.quickPreset', v); render(); }),
        h('div', { class: 'd-note' }, (M.BUILT_IN_PRESETS.find(p => p.name === D.quickPreset) || M.BUILT_IN_PRESETS[1]).detail + ' · saved to ' + (D.exportDir || 'Pictures/Lumora Film')),
        S.batchProgress ? h('div', { class: 'd-progress' }, h('div', { id: 'qexbar', style: { width: (D.quickPct || 0) + '%' } })) : null,
        h('button', { class: 'd-btn amber', id: 'qexbtn', disabled: !n || S.exporting, onclick: () => quickExport() },
          S.batchProgress || (n > 1 ? 'Export ' + n + ' photos' : 'Export photo')),
        h('button', { class: 'd-btn outline', disabled: !n, onclick: () => { S.exportTargets = sel.map(it => it.id); setModule('export'); } }, 'More export settings…'))));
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
    it ? h('div', { class: 'd-row', style: { gap: '6px', flexWrap: 'wrap' } }, h('span', { class: 'd-muted', style: { fontSize: '11px' } }, 'Suggested:'),
      keywordSuggestions(it).map(k => h('button', { class: 'd-chip add', onclick: () => addKeyword(k, sel) }, '+ ' + k))) : null);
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
  const items = selectedItems();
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
