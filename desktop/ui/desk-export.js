/* Lumora Film desktop — Export: the pipeline that writes finished photos straight into a folder
   (used by the Library's quick export and the Export module). */
'use strict';

const baseName = n => String(n || 'photo').replace(/\.[^.]+$/, '');
/** Exports [items] with [s] into the export folder. opts: { dir, subfolder, ifExists, nameOf(item, i), onProgress(i, total) } */
async function deskExportItems(items, s, opts = {}) {
  if (S.exporting || !items.length) return null;
  S.exporting = true;
  const total = items.length, saved = [];
  let failed = 0, lastError = null, skipped = 0, bytes = 0;
  try {
    const dir = opts.dir || D.exportDir || (DESK ? await DESK.defaultExportDir() : '');
    for (let i = 0; i < total; i++) {
      if (opts.onProgress) opts.onProgress(i, total);
      const it = items[i];
      try {
        const current = SCREEN_OF[D.module] === 'editor' && it.id === S.currentId;
        const p = current ? S.params : (it.params || M.defaults());
        const name = opts.nameOf ? opts.nameOf(it, i) : baseName(it.name);
        const res = await exportOne(it, p, current ? S.stats : null, s, name);
        bytes += res.blob.size;
        if (DESK) {
          const r = await DESK.saveFile({ dir, subfolder: opts.subfolder || '', name: res.name, ifExists: opts.ifExists || 'new', bytes: new Uint8Array(await res.blob.arrayBuffer()) });
          if (r && r.skipped) skipped++; else if (r && r.path) saved.push(r.path);
        } else { download(res.blob, res.name); saved.push(res.name); }
      } catch (e) {
        failed++;
        lastError = /memory|allocation|Array buffer/i.test(String(e)) ? 'not enough memory for this size' : (e.message || 'export failed');
      }
    }
    if (opts.onProgress) opts.onProgress(total, total);
  } finally { S.exporting = false; S.batchProgress = null; }
  render();
  let msg = saved.length === 1 ? 'Exported 1 photo' : 'Exported ' + saved.length + ' photos';
  if (saved.length) msg += ' (' + M.formatBytes(bytes) + ')';
  if (skipped) msg += ' · skipped ' + skipped + ' that already existed';
  if (failed) msg += ' · ' + failed + ' failed' + (lastError ? ' — ' + lastError : '');
  if (saved.length && DESK) deskToast(msg, 'Show in folder', () => DESK.showItem(saved[saved.length - 1]));
  else toast(msg);
  return { saved, failed, skipped };
}
