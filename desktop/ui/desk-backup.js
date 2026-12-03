/* Lumora Film desktop — Settings › Backup: the Library (edits, ratings, keywords, albums, smart albums,
   snapshots), recipes, settings and shortcuts — not the photo files. Automatic (daily / weekly / on quit),
   keep the last N, Back up now, Restore (backs up the current Library first). */
'use strict';

function backupJson() {
  return JSON.stringify({ lumoraBackup: 1, at: Date.now(), version: D.version || '',
    items: S.studio.map(it => ({ id: it.id, name: it.name, added: it.added, raw: !!it.raw, params: it.params ? M.toJson(it.params) : null, lib: libOf(it) })),
    albums: D.albums, smart: D.smart, recipes: S.recipes.map(r => ({ id: r.id, name: r.name, params: M.toJson(r.params) })),
    settings: D.set, keys: D.keys, export: D.exp, logos: D.logos });
}
async function backupNow(quiet) {
  if (!DESK || !DESK.backupWrite) return null;
  const r = await DESK.backupWrite({ dir: D.set.backupDir || '', json: backupJson(), keep: D.set.backupKeep });
  if (r && !r.error) { LS.set('desk.lastBackup', { at: Date.now(), size: r.size, file: r.file }); if (!quiet) sayS('✓ Backed up just now — ' + fmtSize(r.size)); }
  else if (!quiet) sayS('Could not back up: ' + (r && r.error || 'unknown error'));
  return r;
}
/** Puts back edits, ratings, keywords, albums… for the photos that are still in the Library. */
async function restoreBackup(file) {
  const text = await DESK.backupRead(file);
  let o; try { o = JSON.parse(text); } catch (_) { o = null; }
  if (!o || !o.lumoraBackup) { sayS('That is not a Lumora backup.'); return; }
  await backupNow(true); // the current Library first, so a restore can be undone
  const byId = new Map(o.items.map(x => [x.id, x])), byName = new Map(o.items.map(x => [String(x.name).toLowerCase() + '|' + x.added, x]));
  let n = 0;
  S.studio.forEach(it => {
    const x = byId.get(it.id) || byName.get(String(it.name).toLowerCase() + '|' + it.added);
    if (!x) return;
    it.params = x.params ? M.fromJson(x.params) : null; it.lib = libNormalize(x.lib); it.thumb = null;
    storeItem(it); refreshThumb(it.id); n++;
  });
  if (Array.isArray(o.albums)) { D.albums = o.albums; }
  if (Array.isArray(o.smart)) { D.smart = o.smart; }
  saveAlbums();
  if (Array.isArray(o.recipes)) { S.recipes = o.recipes.map(r => ({ id: r.id, name: r.name, params: M.fromJson(r.params) })); saveRecipes(); }
  const missing = o.items.length - n;
  sayS('Restored ' + plural(n, 'photo', 'photos') + ' from ' + new Date(o.at).toLocaleString() + (missing ? ' · ' + missing + ' photos from the backup are no longer in the Library' : '') + '. Your Library before the restore was backed up.');
}
/** Automatic backups: once a day / week, checked at start and every hour; “When I quit” on closing. */
function backupDue() {
  if (!D.set.backup || !DESK || !DESK.backupWrite || D.set.backupFreq === 'quit') return false;
  const last = (LS.get('desk.lastBackup', null) || {}).at || 0;
  return Date.now() - last > (D.set.backupFreq === 'week' ? 7 : 1) * 864e5;
}
function scheduleBackups() {
  const check = () => { if (backupDue() && S.studio.length) backupNow(true); };
  setTimeout(check, 20000);
  setInterval(check, 3600 * 1000);
  window.addEventListener('beforeunload', () => {
    if (D.set.backup && D.set.backupFreq === 'quit' && DESK && DESK.backupWriteSync && S.studio.length) DESK.backupWriteSync({ dir: D.set.backupDir || '', json: backupJson(), keep: D.set.backupKeep });
  });
}
async function restoreDialog() {
  const list = await DESK.backupList(D.set.backupDir || '');
  if (!list.length) { sayS('No backups found in the backup folder yet.'); return; }
  const body = h('div', { class: 'd-col', style: { gap: '4px', maxHeight: '50vh', overflow: 'auto', minWidth: '420px' } },
    list.slice(0, 40).map(b => h('button', { class: 'd-snap', onclick: () => { closeOverlays(); restoreBackup(b.path); } },
      h('span', { class: 'd-grow' }, new Date(b.time).toLocaleString()), h('span', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, fmtSize(b.size)))));
  dialog('Restore which backup?', h('div', { class: 'd-col', style: { gap: '8px' } }, h('div', { class: 'd-note' }, 'Your current Library is backed up first.'), body), [{ label: 'Cancel', color: C.muted, onclick: () => {} }]);
}
D.settingsBuilders.backup = () => {
  const last = LS.get('desk.lastBackup', null);
  if (DESK && DESK.backupDefaultDir && !D.backupDefault) DESK.backupDefaultDir().then(d => { D.backupDefault = d; if (D.settingsPage === 'backup') render(); });
  const dir = D.set.backupDir || D.backupDefault || 'Documents/Lumora Backups';
  return ['Your Library, edits, albums, keywords and recipes — not the photo files themselves.', [
    setTog('Back up automatically', last ? 'Last backup: ' + new Date(last.at).toLocaleString() + ' · ' + fmtSize(last.size) : 'No backup yet', 'backup'),
    setSeg('How often', 'Runs in the background', 'backupFreq', [['day', 'Every day'], ['week', 'Every week'], ['quit', 'When I quit']]),
    setSeg('Keep', 'Older backups are deleted', 'backupKeep', [[5, 'Last 5'], [10, 'Last 10'], [30, 'Last 30']]),
    setBtns('Backup folder', dir, [['Change…', async () => { const d = DESK && await DESK.chooseDir('Choose a folder for backups — another drive or a cloud folder is safest'); if (d) setSetting({ backupDir: d }); }, false, !DESK]]),
    setBtns('Back up or restore now', 'Restore puts back your Library from an earlier backup', [['Restore…', restoreDialog, false, !DESK], ['Back up now', () => backupNow(false), true, !DESK]])]];
};
scheduleBackups();
