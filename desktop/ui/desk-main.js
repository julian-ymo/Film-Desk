/* Lumora Film desktop — start-up: engine, saved Library, file input, drag & drop, paste,
   keyboard shortcuts (also reached from the app menu through deskMenu) and source polling. */
'use strict';

const typingIn = el => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

/** Commands from the keyboard and from the app menu (Edit › Copy, Paste, Select All, Undo, Redo).
    Returns true when the desktop handled it; the menu then skips the normal text command. */
let lastCmd = { name: '', at: 0, from: '' };
function deskMenu(name, from = 'menu') {
  if (typingIn(document.activeElement)) return false;
  if (document.querySelector('.scrim')) return false;
  // A key press can arrive both as a key event and as a menu command: do it once.
  const now = Date.now();
  if (lastCmd.name === name && lastCmd.from !== from && now - lastCmd.at < 200) return true;
  lastCmd = { name, at: now, from };
  const lib = D.module === 'import' && D.view === 'library';
  const editor = SCREEN_OF[D.module] === 'editor';
  switch (name) {
    case 'copy': if (lib) { libCopy(); return true; } if (editor && hasImage()) { copyCurrent(); return true; } return false;
    case 'paste': if (lib) { libPaste(); return true; } if (editor && S.clipboard && hasImage()) { pasteCurrent(new Set(D.pasteParts)); return true; } return false;
    case 'selectAll':
      if (lib) { selectAllLib(); return true; }
      if (D.module === 'import' && D.srcPhotos.length) { visibleSourcePhotos().forEach(p => D.srcSel.add(p.id)); render(); return true; }
      return false;
    case 'undo': if (editor) { undo(); return true; } return false;
    case 'redo': if (editor) { redo(); return true; } return false;
    case 'reset':
      if (lib) { libReset(); return true; }
      if (editor && hasImage()) { change(M.withGeometryOf(M.defaults(), S.params)); toast('Reset all edits', () => undo()); return true; }
      return false;
  }
  return false;
}

function onKey(e) {
  if (typingIn(e.target) || document.querySelector('.scrim')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === ',') { e.preventDefault(); return D.settingsPage != null ? closeSettings() : openSettings(); }
  if (D.settingsPage != null) { if (k === 'escape' && !(typeof keysRecording === 'function' && keysRecording())) { e.preventDefault(); closeSettings(); } return; }
  if (D.loupe && D.module === 'import' && !mod && !e.altKey && loupeOnKey(e)) return;
  const lib = D.module === 'import' && D.view === 'library';
  const editor = SCREEN_OF[D.module] === 'editor';
  const run = name => { if (deskMenu(name, 'key')) e.preventDefault(); };
  if (mod && !e.altKey) {
    if (k === 'a') return run('selectAll');
    if (k === 'c') return run('copy');
    if (k === 'v') return run('paste');
    if (k === 'r') { e.preventDefault(); return run('reset'); }
    if (k === 'z') return run(e.shiftKey ? 'redo' : 'undo');
    if (k === 'y') return run('redo');
    if (lib && e.shiftKey && (k === 'c' || k === 'v' || k === 'r')) { e.preventDefault(); return run(k === 'c' ? 'copy' : k === 'v' ? 'paste' : 'reset'); }
    if (k === 'g' && lib) { e.preventDefault(); return e.shiftKey ? unstackSelected() : stackSelected(); }
    if ((k === "'" || e.code === 'Quote') && (lib || editor)) { e.preventDefault(); return makeVirtualCopy(); }
    if (k === 'u' && editor && hasImage()) { e.preventDefault(); return e.shiftKey ? autoWB() : autoTone(); }
    if (k === 'e' && S.studio.length) { e.preventDefault(); return document.querySelector('.d-nav button:nth-child(4)').click(); }
    return;
  }
  // Rating, flags and colour labels (Library selection, or the photo open in the editor).
  if ((lib || editor) && !e.altKey && !e.target.closest('.d-sl')) {
    const lbl = { '6': 'red', '7': 'yellow', '8': 'green', '9': 'blue' }[k];
    if (/^[0-5]$/.test(k)) { setRating(+k); e.preventDefault(); return; }
    if (lbl) { setLabel(lbl); e.preventDefault(); return; }
    if (k === 'p' || k === 'x' || k === 'u') { setFlag(k === 'p' ? 1 : k === 'x' ? -1 : 0); e.preventDefault(); return; }
  }
  if (lib && !D.loupe && (k === 'e' || k === 'c') && !e.shiftKey) { openLoupe(k === 'e' ? 'view' : 'compare'); e.preventDefault(); return; }
  if (lib) {
    if (k === 'escape' && S.selection.size) { clearLibSelection(); e.preventDefault(); }
    else if ((k === 'delete' || k === 'backspace') && S.selection.size) { libRemove(); e.preventDefault(); }
    else if (k === 'enter' && S.selection.size) { openInEditor(firstSelectedOrFirst(), 'qmenu'); e.preventDefault(); }
    else if (k === 'arrowright' || k === 'arrowleft') {
      const list = libVisible(), i = list.findIndex(it => it.id === D.libAnchor), j = clamp(i + (k === 'arrowright' ? 1 : -1), 0, list.length - 1);
      if (list[j]) { S.selection = new Set([list[j].id]); D.libAnchor = list[j].id; render(); const c = document.querySelector('[data-cell="' + D.libAnchor + '"]'); if (c) c.scrollIntoView({ block: 'nearest' }); e.preventDefault(); }
    }
  } else if (editor) {
    if (k === '\\') { toggleBefore(); e.preventDefault(); }
    else if (k === 'y' && !e.shiftKey) { toggleSplit(); e.preventDefault(); }
    else if (k === 'z' && S.tab !== 'Crop') { zoomToggle(); e.preventDefault(); }
    else if (k === 'j') { toggleClip(); e.preventDefault(); }
    else if ((k === 'delete' || k === 'backspace') && healOpen() && D.healSel >= 0) { deleteSpot(D.healSel); e.preventDefault(); }
    else if (k === 'escape') { setModule('import'); e.preventDefault(); }
    else if ((k === 'arrowright' || k === 'arrowleft') && !e.target.closest('.d-sl, .d-right, .d-side')) {
      const i = S.studio.findIndex(it => it.id === S.currentId), n = S.studio[i + (k === 'arrowright' ? 1 : -1)];
      if (n) { openInEditor(n.id, D.module); e.preventDefault(); }
    }
  }
}

async function deskBoot() {
  await injectWebStyles();
  W.init();
  // Desktop-only answers from the render worker (Upright line detection).
  const mainHandler = W.main.onmessage;
  W.main.onmessage = e => {
    const t = e.data && e.data.type;
    if (t === 'upright') onUpright(e.data); else if (t === 'base') onBaseImage(e.data); else mainHandler(e);
  };
  loadRecipes();
  loadExport();
  history.replaceState({ fd: 0 }, '');
  render();
  await loadStudio();
  S.screen = 'studio';
  render();
  // Settings › Open on start: the last photo edited.
  if (D.set && D.set.start === 'last') { const id = LS.get('desk.lastPhoto', null); if (id != null && itemById(id)) openInEditor(id, 'pro'); }
  const file = document.getElementById('file');
  file.accept = 'image/*,' + RAW_ACCEPT; // main.js waits for this before handing over "Open with" files
  file.addEventListener('change', () => { if (file.files && file.files.length) importDropped(file.files); });

  // Drag and drop photos anywhere.
  let depth = 0;
  const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', e => { if (hasFiles(e)) { depth++; appEl().classList.add('dragging-files'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) appEl().classList.remove('dragging-files'); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault(); depth = 0; appEl().classList.remove('dragging-files');
    if (e.dataTransfer && e.dataTransfer.files.length) importDropped(e.dataTransfer.files);
  });
  // Paste: an image from the clipboard is imported; otherwise Ctrl/Cmd+V pastes edits.
  window.addEventListener('paste', e => {
    if (typingIn(document.activeElement) || !e.clipboardData) return;
    const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); importDropped(files); }
  });
  window.addEventListener('keydown', onKey);
  // Mouse wheel scrolls sideways rows (WB presets, filmstrip).
  document.addEventListener('wheel', e => {
    const row = e.target.closest && e.target.closest('.d-wbrow, .scroll-x');
    if (!row || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const max = row.scrollWidth - row.clientWidth;
    if (max <= 1) return;
    e.preventDefault(); row.scrollLeft = clamp(row.scrollLeft + e.deltaY, 0, max);
  }, { passive: false });
  // Re-layout the editor when the window changes size.
  let rt = 0;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (SCREEN_OF[D.module] === 'editor' && !S.dragging && !typingIn(document.activeElement)) render(); }, 150); });

  if (DESK) {
    try { D.version = await DESK.version(); } catch (_) { }
    try { if (!D.exportDir) D.exportDir = ''; } catch (_) { }
    await refreshSources(true);
    // Memory cards and USB drives come and go: look every 4 seconds while Import is open.
    setInterval(() => { if (D.module === 'import' && !document.hidden) refreshSources(false); }, 4000);
    updateHeadInfo();
  }
}
deskBoot();
