/* Lumora Film desktop — "Edit in…" (external editors) and Settings › External editors.
   Lumora sends a copy with the edits (TIFF 16-bit / 8-bit or JPEG) — or the untouched RAW original — to
   Photoshop, Affinity Photo, GIMP, Pixelmator Pro or any app the user picks, watches for the save there, and adds the
   saved file to the Library as "<name>-Edit", stacked on top of the original. Saving again updates that photo. */
'use strict';

D.extFound = [];        // editors found on this computer: [{ id, name, path }]
D.extJobs = {};         // token → { src: item id, app: name, result: { path → item id } }
D.editInText = '';
const EXT_FORMATS = [['tiff16', 'TIFF 16-bit'], ['tiff8', 'TIFF 8-bit'], ['jpeg', 'JPEG']];
const EXT_CS = [['srgb', 'sRGB'], ['p3', 'Display P3'], ['adobe', 'Adobe RGB']];

function extDetect() {
  if (!DESK || !DESK.extDetect) return;
  DESK.extDetect().then(list => { D.extFound = Array.isArray(list) ? list : []; if (D.settingsPage === 'editors') render(); }).catch(() => {});
}
/** Found + added apps, the default first. */
function extApps() {
  const all = D.extFound.concat((D.set.extApps || []).filter(a => a && a.path && !D.extFound.some(f => f.path === a.path)).map(a => Object.assign({ added: true }, a)));
  const def = all.find(a => a.path === D.set.extDefault) || all[0];
  return def ? [def].concat(all.filter(a => a !== def)) : [];
}
const extDefaultApp = () => extApps()[0] || null;
const shortApp = n => String(n || '').replace(/^Adobe /, '').replace(/ 20\d\d$/, '');

async function extChooseApp(thenOpen) {
  if (!DESK || !DESK.extChoose) { toast('Choosing an app works in the desktop app'); return null; }
  const a = await DESK.extChoose();
  if (!a) return null;
  if (!extApps().some(x => x.path === a.path)) setSetting({ extApps: (D.set.extApps || []).concat([{ name: a.name, path: a.path }]).slice(-8) });
  if (D.settingsPage === 'editors') sayS('Added ' + a.name);
  if (thenOpen) editInApp(a);
  return a;
}

// ------------------------------------------------------------------ sending a photo
/** The photos "Edit in" works on: the photo being edited, or the Library selection. */
function extTargets() {
  if (SCREEN_OF[D.module] === 'editor') { const it = itemById(S.currentId); return it && hasImage() ? [it] : []; }
  return S.studio.filter(it => S.selection.has(it.id)).slice(0, 10);
}
const extRawOk = it => !!(it && it.raw && libOf(it).path);

async function extCopyBytes(it) {
  const current = SCREEN_OF[D.module] === 'editor' && it.id === S.currentId && hasImage();
  const p = current ? S.params : (it.params || M.defaults());
  const s = Object.assign(M.exportDefaults(), { sizeMode: 'Full', sharpen: 'Off', format: 'JPEG', quality: 95 });
  const fmt = D.set.extFmt, cs = D.set.extCs || 'srgb';
  // 16-bit render (RAWs keep their 16-bit develop), converted to the chosen colour space, profile embedded.
  const img = await deskRender16(it, p, current ? S.stats : null, s, cs);
  if (cs !== 'srgb' && !img.converted) deskColor.convert16(img, cs);
  if (fmt === 'jpeg') {
    const cv = rgb16ToCanvas(img);
    try {
      let b = new Uint8Array(await (await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.95))).arrayBuffer());
      try { const tags = await exifFor(it, s, p, cv.width, cv.height); if (tags) b = F.insertApp1(b, F.buildExif(tags)); } catch (_) { }
      if (cs !== 'srgb') b = deskColor.jpegWithIcc(b, deskColor.icc(cs));
      return { bytes: b, ext: 'jpg' };
    } finally { cv.width = cv.height = 0; }
  }
  const bytes = await TIFF.encode(img, { bits: fmt === 'tiff8' ? 8 : 16, icc: deskIccProfile(cs), description: it.name });
  return { bytes, ext: 'tif' };
}

/** Opens the target photos in [app] (raw = the untouched RAW originals). */
async function editInApp(app, opts = {}) {
  if (!app) { toast('No photo editor found — add one in Settings › External editors'); return; }
  if (!DESK || !DESK.extOpen) { toast('“Edit in” works in the desktop app'); return; }
  const items = extTargets();
  if (!items.length) { toast('Select a photo first'); return; }
  if (SCREEN_OF[D.module] === 'editor') { commit(); flushSave(); }
  const raw = opts.raw || D.set.extRaw;
  const name = shortApp(app.name);
  let sent = 0, lastErr = '';
  D.editInText = 'Preparing ' + (items.length === 1 ? 'a copy' : items.length + ' copies') + '…'; render();
  for (const it of items) {
    const token = 'x' + it.id + '-' + Date.now().toString(36);
    let r;
    try {
      if (raw) {
        if (!extRawOk(it)) { lastErr = it.raw ? 'the RAW original of ' + it.name + ' is not on this computer' : it.name + ' is not a RAW photo'; continue; }
        r = await DESK.extOpen({ app: app.path, token, original: libOf(it).path });
      } else {
        const c = await extCopyBytes(it), path = libOf(it).path;
        const dir = path ? path.replace(/[\\/][^\\/]*$/, '') : '';
        r = await DESK.extOpen({ app: app.path, token, name: baseName(it.name).replace(/-Edit(-\d+)?$/, '') + '-Edit.' + c.ext, bytes: c.bytes, dir });
      }
    } catch (e) { r = { error: /memory|allocation/i.test(String(e)) ? 'not enough memory for this size' : (e.message || String(e)) }; }
    if (r && r.error) { lastErr = r.error; continue; }
    D.extJobs[token] = { src: it.id, app: name, result: {}, sent: r && r.path };
    sent++;
  }
  D.editInText = sent ? 'Editing in ' + name + '… save there to bring it back' : '';
  render();
  if (!sent) toast('Could not open ' + name + (lastErr ? ' — ' + lastErr : ''));
  else if (lastErr) toast('Opened ' + sent + ' in ' + name + ' · ' + lastErr);
  else toast((sent === 1 ? 'Opened in ' : 'Opened ' + sent + ' photos in ') + name + ' — save there and the result comes back to the Library');
}
function editInDefault() { const a = extDefaultApp(); if (a) editInApp(a); else extChooseApp(true); }

// ------------------------------------------------------------------ the saved result comes back
let extStatusTimer = 0;
/** The bottom bar's "Edit in" button shows how it went for a few seconds. */
function extStatus(t) { D.editInText = t; render(); clearTimeout(extStatusTimer); extStatusTimer = setTimeout(() => { if (D.editInText === t) { D.editInText = ''; render(); } }, 12000); }
async function extSaved(o) {
  const job = D.extJobs[o.token];
  if (!job || !o.bytes) return;
  const lower = o.name.toLowerCase(), type = /\.tiff?$/.test(lower) ? 'image/tiff' : /\.png$/.test(lower) ? 'image/png' : /\.webp$/.test(lower) ? 'image/webp' : 'image/jpeg';
  const file = new File([o.bytes], o.name, { type, lastModified: Date.now() });
  const known = job.result[o.path] != null ? itemById(job.result[o.path]) : null;
  if (known) {                                  // saved again: update that photo
    known.blob = file; known.thumb = null; S.missing.delete(known.id);
    await storeItem(known);
    const url = S.thumbs.get(known.id); if (url) { URL.revokeObjectURL(url); S.thumbs.delete(known.id); }
    refreshThumb(known.id);
    if (S.currentId === known.id && SCREEN_OF[D.module] === 'editor') await openItem(known.id);
    extStatus('✓ ' + o.name + ' updated');
    toast('Updated ' + o.name + ' from ' + job.app);
    return;
  }
  const src = itemById(job.src);
  const [it] = await addToLibrary([file], null);
  if (!it) return;
  job.result[o.path] = it.id;
  const L = libOf(it);
  L.path = o.path;
  let stacked = false;
  if (src) {
    const SL = libOf(src);
    L.kw = SL.kw.slice(); L.al = SL.al.slice(); L.r = SL.r; L.l = SL.l;
    if (D.set.extStack) {
      const k = SL.stack != null ? SL.stack : newId('k');
      stackMembers(k).forEach(m => { libOf(m).top = false; storeItem(m); });
      if (SL.stack == null) { SL.stack = k; SL.top = false; storeItem(src); }
      L.stack = k; L.top = true; stacked = true;
    }
    it.added = src.added + 0.5;
    S.studio.sort((a, b) => b.added - a.added);
  }
  await storeItem(it);
  extStatus('✓ ' + o.name + ' added' + (stacked ? ' · stacked' : ''));
  toast('✓ ' + o.name + ' from ' + job.app + ' is in the Library' + (stacked ? ', stacked with the original' : ''), () => {
    S.studio = S.studio.filter(x => x !== it); DB.del(it.id); render();
  });
}
if (DESK && DESK.onExtSaved) DESK.onExtSaved(o => { extSaved(o).catch(e => toast('Could not bring back ' + (o && o.name) + ': ' + (e.message || e))); });

// ------------------------------------------------------------------ menus
function extMenuItems(forLibrary) {
  const apps = extApps(), def = apps[0], items = extTargets();
  const rawOk = items.length && items.every(extRawOk);
  const K = keyHint('editIn');
  const appItems = apps.map((a, i) => ({ label: forLibrary ? 'Edit in ' + shortApp(a.name) + '…' : a.name, key: i === 0 ? K : '', onclick: () => editInApp(a) }));
  return { apps, def, rawOk, appItems };
}
function externalEditorMenu(anchor) {
  const { def, rawOk, appItems } = extMenuItems(false);
  const r = anchor.getBoundingClientRect();
  menuAt(r.left, r.top - 8 - 40 * (appItems.length + 3), [
    { cap: 'OPEN A COPY IN' },
    ...(appItems.length ? appItems : [{ label: 'No photo editor found', disabled: true, onclick: () => {} }]),
    '-',
    { label: 'Open RAW original in ' + (def ? shortApp(def.name) : 'another app'), disabled: !def || !rawOk, onclick: () => editInApp(def, { raw: true }) },
    { label: 'Choose another app…', onclick: () => extChooseApp(true) },
    { label: 'External editor settings…', onclick: () => openSettings('editors') },
  ]);
}
/** Right-click menu items in the Library. */
function externalEditorItems() {
  const { def, appItems } = extMenuItems(true);
  return [def ? appItems[0] : null, { label: 'Edit in other app…', onclick: () => extOtherAppMenu() }, '-'].filter(Boolean);
}
function extOtherAppMenu() {
  const { appItems, rawOk, def } = extMenuItems(false);
  menuAt(innerWidth / 2 - 120, innerHeight / 2 - 120, [{ cap: 'OPEN A COPY IN' }, ...appItems, '-',
    { label: 'Open RAW original in ' + (def ? shortApp(def.name) : 'another app'), disabled: !def || !rawOk, onclick: () => editInApp(def, { raw: true }) },
    { label: 'Choose another app…', onclick: () => extChooseApp(true) }]);
}

// ------------------------------------------------------------------ Settings › External editors
D.settingsBuilders.editors = () => {
  const apps = extApps();
  return ['Open a photo in another app from “Edit in”. Lumora sends a copy with your edits and brings the saved result back to the Library.', [
    apps.length ? null : setRow('No photo editor found', 'Photoshop, Affinity Photo, GIMP and Pixelmator Pro are found by themselves when installed', null),
    ...apps.map((a, i) => setBtns(a.name, (i === 0 ? 'Default · ' : '') + (a.added ? 'Added by you' : 'Found on this computer'),
      (i === 0 ? [['✓ Default', () => {}, true]] : [['Make default', () => setSetting({ extDefault: a.path })]]).concat(a.added ? [['Remove', () => setSetting({ extApps: (D.set.extApps || []).filter(x => x.path !== a.path), extDefault: D.set.extDefault === a.path ? '' : D.set.extDefault })]] : []))),
    setBtns('Another app', 'Any program that opens TIFF or JPEG files', [['Choose app…', () => extChooseApp(false), false, !DESK]]),
    setSeg('Send as', 'TIFF keeps the most detail; JPEG is smaller', 'extFmt', EXT_FORMATS),
    setSeg('Colour space', 'Use the same one as the other app', 'extCs', EXT_CS),
    setTog('Stack the result with the original', 'DSCF4821-Edit.tif sits on top of DSCF4821 in the Library', 'extStack'),
    setTog('Send RAW originals instead', 'The other app gets the untouched RAW — your Lumora edits are not included', 'extRaw')]];
};
extDetect();
