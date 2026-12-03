/* Lumora Film desktop — Settings › Storage & Cache: what each cache holds and its size, Clear / Clear all,
   size limit, automatic clean-up by age, clear temporary files on quit, open / move the cache folder.
   Caches only hold copies Lumora can make again — never photos, edits, albums or recipes. */
'use strict';

D.cacheSizes = null;
async function dnTotal() { try { const all = await dnTx('readonly', st => st.getAll()); return (all || []).reduce((a, b) => a + (b && b.size || 0), 0); } catch (_) { return 0; } }
async function loadCacheSizes() {
  const lib = S.studio.reduce((a, it) => a + (it.thumb && it.thumb.size || 0), 0);
  const native = DESK && DESK.cacheSizes ? await DESK.cacheSizes().catch(() => ({})) : {};
  D.cacheSizes = Object.assign({ lib, dn: await dnTotal() }, native);
  if (D.settingsPage === 'storage') render();
}
async function clearCache(kind) {
  const before = D.cacheSizes || {};
  let freed = 0;
  if (kind === 'lib' || kind === 'all') { S.studio.forEach(it => { if (it.thumb) { freed += it.thumb.size || 0; it.thumb = null; storeItem(it); } }); S.thumbs.clear(); }
  if (kind === 'dn' || kind === 'all') { freed += before.dn || 0; try { await dnTx('readwrite', st => st.clear()); dnHave.clear(); } catch (_) { } }
  if (DESK && DESK.cacheClear && ['thumbs', 'temp', 'logs', 'app', 'all'].includes(kind)) freed += await DESK.cacheClear(kind).catch(() => 0);
  await loadCacheSizes();
  sayS(freed ? '✓ Cleared — ' + fmtSize(freed) + ' freed. Nothing in your Library or edits was changed.' : 'That cache is already empty.');
}
D.settingsBuilders.storage = () => {
  if (!D.cacheSizes) loadCacheSizes();
  const z = D.cacheSizes || {}, sz = b => b == null ? '…' : b ? fmtSize(b) : 'Empty';
  const total = (z.lib || 0) + (z.dn || 0) + (z.thumbs || 0) + (z.temp || 0) + (z.logs || 0) + (z.app || 0);
  return ['Caches only hold copies Lumora can make again. Clearing them never touches your photos, edits, albums or recipes — previews simply rebuild when needed.', [
    setBtns('All caches · ' + sz(total), 'Previews, import thumbnails, cleaned photos, temporary files and logs', [['Clear all caches', () => clearCache('all'), true]]),
    setBtns('Editing previews · ' + sz(z.lib), 'Small edited pictures for the Library grid', [['Clear', () => clearCache('lib')]]),
    setBtns('Import thumbnails · ' + sz(z.thumbs), 'Small pictures of photos on cards and folders', [['Clear', () => clearCache('thumbs'), false, !DESK]]),
    setBtns('AI Denoise results · ' + sz(z.dn), 'Cleaned copies of photos with AI Denoise on (made again when needed)', [['Clear', () => clearCache('dn')]]),
    setBtns('Temporary files · ' + sz(z.temp), 'Left over from exports and “Edit in”', [['Clear', () => clearCache('temp'), false, !DESK]]),
    setBtns('App cache · ' + sz(z.app), 'Internal files of the app window', [['Clear', () => clearCache('app'), false, !DESK]]),
    setBtns('Logs · ' + sz(z.logs), 'Error reports for troubleshooting', [['Clear', () => clearCache('logs'), false, !DESK]]),
    setSeg('Cache size limit', 'Oldest import thumbnails are removed first when it is full', 'cacheLimit', [[2, '2 GB'], [5, '5 GB'], [10, '10 GB'], [20, '20 GB']]),
    setTog('Clean up automatically', 'Remove thumbnails of photos you have not looked at for a while', 'autoClear'),
    setSeg('Remove thumbnails older than', '', 'clearAge', [[7, '7 days'], [30, '30 days'], [90, '90 days']]),
    setTog('Clear temporary files when Lumora quits', '', 'quitClear'),
    setBtns('Cache folder', z.thumbsDir || '', [['Open', () => DESK.cacheOpen(), false, !DESK], ['Move…', async () => { const r = await DESK.cacheMove(); if (r && r.dir) { await loadCacheSizes(); sayS('Moved the cache to ' + r.dir); } else if (r && r.error) sayS('Could not move the cache: ' + r.error); }, false, !DESK]]),
    setBtns('AI models · built in', 'Not a cache: Subject, Erase, Denoise, faces and keywords are part of Lumora and updated with the app.', [['See models', () => openSettings('about')]])]];
};
if (DESK && DESK.settingsChanged) DESK.settingsChanged(JSON.parse(JSON.stringify(D.set)));
