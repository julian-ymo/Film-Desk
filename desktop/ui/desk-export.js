/* Lumora Film desktop — Export (Lightroom-style): presets, photos, location, naming, file settings,
   sizing, sharpening, metadata, watermark & film border, after export. Files are written straight
   into the folder (no ZIP). The same pipeline serves the Library's quick export. */
'use strict';

const EXP_DESK_DEFAULTS = { dir: '', dated: false, ifExists: 'new', naming: 'original', custom: 'Lumora', start: 1, border: false, borderColor: 0, after: 'show' };
D.exp = Object.assign({}, EXP_DESK_DEFAULTS, LS.get('desk.export', {}));
D.exportDir = D.exp.dir;
const setExpD = o => { Object.assign(D.exp, o); D.exportDir = D.exp.dir; LS.set('desk.export', D.exp); };
const setExpS = o => setExport(Object.assign({}, S.exportSettings, o));
const POSITIONS9 = ['Top left', 'Top centre', 'Top right', 'Middle left', 'Centre', 'Middle right', 'Bottom left', 'Bottom centre', 'Bottom right'];
const pad3 = n => String(n).padStart(3, '0');
const dateOf = it => { const t = (it.blob && it.blob.lastModified) || it.added || Date.now(), d = new Date(t), z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const baseName = n => String(n || 'photo').replace(/\.[^.]+$/, '');
/** File name (without extension) for the i-th exported photo. */
function exportNameOf(it, i, e = D.exp) {
  const seq = pad3((Number(e.start) || 1) + i);
  if (e.naming === 'custom') return (String(e.custom || '').trim().replace(/[\\/:*?"<>|]+/g, '_') || 'Lumora') + '-' + seq;
  if (e.naming === 'date') return dateOf(it) + '-' + seq;
  return baseName(it.name);
}

// ------------------------------------------------------------------ the pipeline
/** The caption printed on the film border: film, DR, WB, grain… */
function borderCaption(p) {
  const t = M.effectiveTone(p), wb = M.WB_PRESETS[p.wb];
  const parts = [M.FILM_SIMS[p.sim].name.toUpperCase(), M.DR_OPTIONS[t.dr], 'WB ' + (wb.type === 'CUSTOM' ? p.kelvin + 'K' : wb.label.toUpperCase()) + (p.wbShiftR || p.wbShiftB ? ' R' + M.signed(p.wbShiftR) + ' B' + M.signed(p.wbShiftB) : '')];
  if (p.grain) parts.push('GRAIN ' + M.GRAIN_SHORT[p.grain]);
  if (p.colorChrome) parts.push('CC ' + M.CHROME_OPTIONS[p.colorChrome].toUpperCase());
  return parts.join('  ·  ');
}
function addFilmBorder(cv, p, colorIdx) {
  const short = Math.min(cv.width, cv.height), side = Math.round(short * 0.035), bottom = Math.round(short * 0.11);
  const out = document.createElement('canvas');
  out.width = cv.width + side * 2; out.height = cv.height + side + bottom;
  const g = out.getContext('2d');
  const dark = colorIdx === 1;
  g.fillStyle = dark ? '#111111' : '#F6F4EF'; g.fillRect(0, 0, out.width, out.height);
  g.drawImage(cv, side, side);
  const fs = Math.max(10, Math.round(short * 0.024)), font = getComputedStyle(document.body).fontFamily;
  g.textBaseline = 'middle';
  const y = cv.height + side + bottom / 2;
  g.font = '700 ' + fs + 'px ' + font; g.fillStyle = dark ? '#EDEDEA' : '#1A1A1A';
  g.fillText('LUMORA FILM', side, y);
  g.font = '400 ' + Math.round(fs * 0.85) + 'px ' + font; g.fillStyle = dark ? '#B5B5B0' : '#555350';
  if ('letterSpacing' in g) g.letterSpacing = (fs * 0.06) + 'px';
  const cap = borderCaption(p), w = g.measureText(cap).width;
  g.fillText(cap, Math.max(side + fs * 9, out.width - side - w), y);
  return out;
}
/** Like the web's exportOne, with the desktop's film border. */
async function deskExportOne(item, p, knownStats, s, name, border) {
  if (!border) return exportOne(item, p, knownStats, s, name);
  let bmp, rawDims = null;
  if (await isRawBlob(item.blob)) {
    let size = itemRawSize.get(item.id);
    if (!size && item.id === S.currentId && S.fullW) size = { fullW: S.fullW, fullH: S.fullH };
    if (!size) { const probe = await developRaw(item.blob, THUMB_EDGE, THUMB_EDGE); size = { fullW: probe.fullW, fullH: probe.fullH }; }
    itemRawSize.set(item.id, size);
    rawDims = [size.fullW, size.fullH];
  } else bmp = await bitmapOf(item.blob);
  const fullW = rawDims ? rawDims[0] : bmpW(bmp), fullH = rawDims ? rawDims[1] : bmpH(bmp);
  const [bw, bh] = p.rotation % 180 === 0 ? [fullW, fullH] : [fullH, fullW];
  const r = M.cropRect(p, bw, bh);
  const cw = Math.max(1, Math.round((r[2] - r[0]) * bw)), ch = Math.max(1, Math.round((r[3] - r[1]) * bh));
  const [tw, th] = M.targetSize(cw, ch, s, exportLimit(fullW, fullH, cw, ch));
  const k = Math.min(1, tw / cw);
  const sw = Math.max(1, Math.round(fullW * k)), sh = Math.max(1, Math.round(fullH * k));
  let src;
  if (rawDims) {
    const dev = await developRaw(item.blob, Math.max(sw, sh), 0);
    src = dev.img.w === sw && dev.img.h === sh ? dev.img : pixelsOf(imgToCanvas(packImg(dev.img)), sw, sh);
  } else { src = pixelsOf(bmp, sw, sh); if (bmp.close) bmp.close(); }
  const res = await W.run('export', { type: 'export', img: packImg(src), params: p, stats: knownStats, tw, th, sharpen: s.sharpen, sharpenLevel: s.sharpenLevel }, [src.data.buffer]);
  let cv = imgToCanvas(res.img);
  drawWatermark(cv, s);
  cv = addFilmBorder(cv, p, border.color);
  const enc = await encodeFitting(cv, s);
  let blob = enc.blob;
  const tags = await exifFor(item, s, p, cv.width, cv.height);
  if (tags && formatOf(s).id === 'JPEG') {
    try { blob = new Blob([F.insertApp1(new Uint8Array(await blob.arrayBuffer()), F.buildExif(tags))], { type: 'image/jpeg' }); } catch (_) { }
  }
  const w = cv.width, hh = cv.height;
  cv.width = cv.height = 0;
  return { blob, w, h: hh, fits: enc.fits, name: name + '.' + formatOf(s).ext };
}

/** Exports [items] with [s] into the export folder.
    opts: { dir, subfolder, ifExists, nameOf(item, i), border, after, onProgress(i, total), cancelled() } */
async function deskExportItems(items, s, opts = {}) {
  if (S.exporting || !items.length) return null;
  S.exporting = true;
  const total = items.length, saved = [];
  let failed = 0, lastError = null, skipped = 0, bytes = 0, stopped = false, overLimit = 0;
  try {
    const dir = opts.dir || D.exp.dir || (DESK ? await DESK.defaultExportDir() : '');
    for (let i = 0; i < total; i++) {
      if (opts.cancelled && opts.cancelled()) { stopped = true; break; }
      if (opts.onProgress) opts.onProgress(i, total);
      const it = items[i];
      try {
        const current = SCREEN_OF[D.module] !== 'studio' && it.id === S.currentId && hasImage();
        const p = current ? S.params : (it.params || M.defaults());
        const name = opts.nameOf ? opts.nameOf(it, i) : baseName(it.name);
        const res = await deskExportOne(it, p, current ? S.stats : null, s, name, opts.border);
        if (!res.fits) overLimit++;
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
    if (opts.onProgress && !stopped) opts.onProgress(total, total);
  } finally { S.exporting = false; S.batchProgress = null; }
  D.lastExport = saved.length ? saved[saved.length - 1] : null;
  render();
  let msg = (stopped ? 'Stopped · ' : '') + (saved.length === 1 ? 'Exported 1 photo' : 'Exported ' + saved.length + ' photos');
  if (saved.length) msg += ' (' + M.formatBytes(bytes) + ')';
  if (skipped) msg += ' · skipped ' + skipped + ' that already existed';
  if (overLimit) msg += ' · ' + overLimit + ' over the size limit even at the lowest quality';
  if (failed) msg += ' · ' + failed + ' failed' + (lastError ? ' — ' + lastError : '');
  if (saved.length && DESK) {
    if (opts.after === 'show') DESK.showItem(D.lastExport);
    deskToast(msg, 'Show in folder', () => DESK.showItem(D.lastExport));
  } else toast(msg);
  return { saved, failed, skipped };
}

// ------------------------------------------------------------------ the Export module
function exportItems() {
  if (S.exportTargets.length) return S.studio.filter(it => S.exportTargets.includes(it.id));
  const cur = itemById(S.currentId);
  return cur ? [cur] : [];
}
D.views.export = function () {
  const items = exportItems();
  if (!D.defaultDirAsked && DESK && !D.exp.dir) { D.defaultDirAsked = true; DESK.defaultExportDir().then(d => { D.defaultDir = d; if (D.module === 'export') render(); }).catch(() => {}); }
  return h('div', { class: 'd-body' }, exportLeft(items),
    h('div', { class: 'd-exp' }, exportCards(items), exportBar(items)));
};
function exportLeft(items) {
  const s = S.exportSettings;
  return h('div', { class: 'd-side' },
    h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '14px 10px', gap: '2px' } },
      h('div', { class: 'd-cap', style: { padding: '0 10px 6px' } }, 'Presets'),
      M.BUILT_IN_PRESETS.map(pr => h('button', { class: 'd-preset' + (M.presetMatches(pr, s) ? ' on' : ''), onclick: () => { setExport(M.presetApply(pr, S.exportSettings)); render(); scheduleEstimate(); } },
        h('span', null, pr.name), h('span', { class: 'dt' }, pr.detail))),
      h('div', { class: 'd-cap', style: { padding: '18px 10px 8px' } }, items.length === 1 ? 'Photo' : items.length + ' photos'),
      h('div', { style: { padding: '0 10px' } },
        items.length ? h('div', { class: 'd-thumbs' }, items.slice(0, 12).map(it => {
          ensureThumb(it.id);
          const url = S.thumbs.get(it.id);
          return url ? h('img', { src: url, alt: '', title: it.name, 'data-cell': it.id }) : h('span', { title: it.name, 'data-cell': it.id });
        })) : h('div', { class: 'd-note' }, 'Open a photo, or select photos in the Library, to export them.'),
        items.length > 12 ? h('div', { class: 'd-note', style: { marginTop: '6px' } }, '+ ' + (items.length - 12) + ' more') : null)));
}
function expCard(id, title, summary, body) {
  const open = !D.open.has('ex-closed:' + id);
  return h('div', { class: 'd-card' },
    h('button', { class: 'h', 'aria-expanded': String(open), onclick: () => { open ? D.open.add('ex-closed:' + id) : D.open.delete('ex-closed:' + id); saveOpen(); render(); } },
      h('span', { class: 'd-muted', style: { width: '10px' } }, open ? '▾' : '▸'), h('span', null, title), h('span', { class: 's' }, open ? '' : summary)),
    open ? body() : null);
}
const kv = (k, ...v) => h('div', { class: 'd-kv' }, h('div', { class: 'k' }, k), h('div', { class: 'd-grow d-row', style: { gap: '8px', minWidth: 0 } }, v));
function numInput(value, min, max, onSet, opts = {}) {
  const inp = h('input', { class: 'd-input d-mono', type: 'number', min, max, step: opts.step || 1, value: String(value), style: { width: (opts.width || 90) + 'px' }, 'aria-label': opts.label || null });
  inp.addEventListener('change', () => { let v = Number(inp.value); if (isNaN(v)) v = value; v = clamp(v, min, max); if (!opts.step || opts.step >= 1) v = Math.round(v); inp.value = String(v); onSet(v); });
  return inp;
}
function settingSlider(name, key, min, max, def, fmt) {
  return dSlider({ name, min, max, step: 1, def, origin: min, fmt: fmt || (v => String(Math.round(v))), get: () => S.exportSettings[key],
    onInput: v => { setExpS({ [key]: v }); runLive(); }, onSet: v => { setExpS({ [key]: v }); render(); scheduleEstimate(); } });
}
function exportCards(items) {
  const s = S.exportSettings, e = D.exp, f = formatOf(s);
  const dir = e.dir || D.defaultDir || 'Pictures/Lumora Film';
  const example = items.length ? exportNameOf(items[0], 0) + '.' + f.ext : exportNameOf({ name: 'DSCF0001.JPG', added: Date.now() }, 0) + '.' + f.ext;
  const sizeText = { Full: 'Full size', LongEdge: 'Long edge ' + s.longEdge + ' px', ShortEdge: 'Short edge ' + s.shortEdge + ' px', Megapixels: s.megapixels + ' MP', Percent: s.percent + '%' }[s.sizeMode];
  const up = o => { setExpS(o); render(); scheduleEstimate(); };
  const upD = o => { setExpD(o); render(); };
  const sizeValue = { LongEdge: ['longEdge', 64, 16000, 'px'], ShortEdge: ['shortEdge', 64, 16000, 'px'], Megapixels: ['megapixels', 1, 200, 'MP'], Percent: ['percent', 1, 100, '%'] }[s.sizeMode];
  const col1 = [
    expCard('loc', 'Export Location', dir + (e.dated ? ' / ' + todayStamp() : ''), () => [
      kv('Folder', h('div', { class: 'd-field d-grow', title: dir }, h('span', { class: 'v' }, dir)),
        h('button', { class: 'd-btn', disabled: !DESK, onclick: async () => { const d = await DESK.chooseExportDir(); if (d) upD({ dir: d }); } }, 'Choose…'),
        e.dir ? h('button', { class: 'd-btn', title: 'Back to Pictures/Lumora Film', onclick: () => upD({ dir: '' }) }, 'Default') : null),
      switchRow('Put in subfolder ' + todayStamp(), null, e.dated, v => upD({ dated: v })),
      kv('If file exists', seg([['new', 'New name'], ['overwrite', 'Overwrite'], ['skip', 'Skip']], e.ifExists, v => upD({ ifExists: v })))]),
    expCard('name', 'File Naming', example, () => [
      seg([['custom', 'Custom – sequence'], ['original', 'Original name'], ['date', 'Date – sequence']], e.naming, v => upD({ naming: v })),
      e.naming === 'custom' ? kv('Custom text', (() => { const t = h('input', { class: 'd-input d-grow', value: e.custom, maxlength: 60, 'aria-label': 'Custom text' }); t.addEventListener('input', () => { setExpD({ custom: t.value }); const ex = document.getElementById('nameex'); if (ex) ex.textContent = (items[0] ? exportNameOf(items[0], 0) : exportNameOf({ name: 'x', added: Date.now() }, 0)) + '.' + f.ext; }); return t; })()) : null,
      e.naming !== 'original' ? kv('Start number', numInput(e.start, 1, 99999, v => upD({ start: v }))) : null,
      kv('Example', h('span', { class: 'd-mono d-amber', id: 'nameex', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, example))]),
    expCard('file', 'File Settings', fileTypeSummary(s) + (s.limitSize && M.canLimitSize(s) ? ' · ≤ ' + s.limitMb + ' MB' : ''), () => [
      seg(M.EXPORT_FORMATS.map(x => [x.id, x.label]), s.format, v => up({ format: v })),
      M.isLossy(s) ? settingSlider('Quality', 'quality', 10, 100, 92) : h('div', { class: 'd-note' }, 'PNG is lossless — bigger files, no quality setting.'),
      M.canLimitSize(s) ? switchRow('Limit file size', null, s.limitSize, v => up({ limitSize: v })) : null,
      M.canLimitSize(s) && s.limitSize ? kv('Max size', numInput(s.limitMb, 0.1, 100, v => up({ limitMb: v }), { step: 0.1 }), h('span', { class: 'd-muted' }, 'MB')) : null,
      h('div', { class: 'd-note' }, 'Colour space: sRGB.')]),
    expCard('size', 'Image Sizing', sizeText, () => [
      pills(M.SIZE_MODES.map(([v, l]) => [v, l]), s.sizeMode, v => up({ sizeMode: v })),
      sizeValue ? kv(M.SIZE_MODES.find(m => m[0] === s.sizeMode)[1], numInput(s[sizeValue[0]], sizeValue[1], sizeValue[2], v => up({ [sizeValue[0]]: v })), h('span', { class: 'd-muted' }, sizeValue[3])) : null,
      h('div', { class: 'd-note' }, 'Photos are never enlarged.')]),
  ];
  const col2 = [
    expCard('sharp', 'Output Sharpening', s.sharpen === 'Off' ? 'Off' : s.sharpen + ' · ' + M.SHARPEN_LEVELS[s.sharpenLevel], () => [
      seg(M.SHARPEN.map(([v, l]) => [v, l]), s.sharpen, v => up({ sharpen: v })),
      s.sharpen !== 'Off' ? seg(M.SHARPEN_LEVELS.map((l, i) => [i, l]), s.sharpenLevel, v => up({ sharpenLevel: v })) : null]),
    expCard('meta', 'Metadata', M.METADATA.find(m => m[0] === s.metadata)[1], () => [
      seg(M.METADATA.map(([v, l]) => [v, l]), s.metadata, v => up({ metadata: v })),
      !M.canWriteMetadata(s) ? h('div', { class: 'd-note' }, 'Metadata is written into JPEG files only.') : null,
      s.metadata === 'All' ? [tick('Camera info (model, lens, exposure)', s.cameraInfo, v => up({ cameraInfo: v })),
        tick('Remove location', !s.keepLocation, v => up({ keepLocation: !v })),
        tick('Embed the Lumora recipe', s.embedRecipe, v => up({ embedRecipe: v }), 'So the look can be read back later')] : null,
      s.metadata !== 'None' ? kv('Copyright', (() => { const t = h('input', { class: 'd-input d-grow', value: s.copyright, maxlength: 120, placeholder: '© Your name', 'aria-label': 'Copyright' }); t.addEventListener('change', () => setExpS({ copyright: t.value.slice(0, 120) })); return t; })()) : null]),
    expCard('wm', 'Watermark & Film Border', [s.watermark ? 'Watermark' : null, e.border ? 'Film border' : null].filter(Boolean).join(' · ') || 'None', () => [
      switchRow('Watermark', null, s.watermark, v => up({ watermark: v })),
      s.watermark ? [
        kv('Text', (() => { const t = h('input', { class: 'd-input d-grow', value: s.wmText, maxlength: 80, placeholder: '© Your name', 'aria-label': 'Watermark text' }); t.addEventListener('change', () => setExpS({ wmText: t.value.slice(0, 80) })); return t; })()),
        kv('Position', h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 26px)', gap: '4px' } }, POSITIONS9.map((l, i) =>
          h('button', { title: l, 'aria-label': l, 'aria-pressed': String(s.wmPos === i), onclick: () => up({ wmPos: i }),
            style: { width: '26px', height: '18px', borderRadius: '4px', background: s.wmPos === i ? 'var(--d-amber)' : 'var(--d-field)' } })))),
        settingSlider('Size', 'wmSize', 1, 15, 4, v => Math.round(v) + '%'),
        settingSlider('Opacity', 'wmOpacity', 5, 100, 80, v => Math.round(v) + '%'),
        kv('Colour', seg(M.WATERMARK_COLORS.map((l, i) => [i, l]), s.wmColor, v => up({ wmColor: v })))] : null,
      h('div', { class: 'd-hr' }),
      switchRow('Film border', 'A frame with the film settings printed underneath', e.border, v => upD({ border: v })),
      e.border ? kv('Border', seg([[0, 'White'], [1, 'Black']], e.borderColor, v => upD({ borderColor: v }))) : null]),
    expCard('after', 'After Export', e.after === 'show' ? 'Show in folder' : 'Do nothing', () => [
      seg([['show', 'Show in folder'], ['none', 'Do nothing']], e.after, v => upD({ after: v }))]),
  ];
  return h('div', { class: 'd-expgrid', 'data-keep': 'expgrid' },
    h('div', { class: 'd-col', style: { gap: '14px' } }, col1), h('div', { class: 'd-col', style: { gap: '14px' } }, col2));
}
function exportBar(items) {
  const s = S.exportSettings, n = items.length, run = D.expRun;
  const est = !S.exportTargets.length && S.exportEstimate ? ' · ≈ ' + M.formatBytes(S.exportEstimate) : '';
  const sizeShort = { Full: 'full size', LongEdge: s.longEdge + ' px long edge', ShortEdge: s.shortEdge + ' px short edge', Megapixels: s.megapixels + ' MP', Percent: s.percent + '%' }[s.sizeMode];
  const summary = n + (n === 1 ? ' photo' : ' photos') + ' · ' + fileTypeSummary(s) + ' · ' + sizeShort;
  return h('div', { class: 'd-expbar' },
    h('div', { class: 'd-grow d-col', style: { gap: '6px', minWidth: 0 } },
      h('div', { class: 'd-row', style: { gap: '4px' } }, h('span', { id: 'expsum' }, run ? run.text : summary), run ? null : h('span', { class: 'd-muted', id: 'estimate' }, est)),
      run ? h('div', { class: 'd-progress', style: { maxWidth: '420px' } }, h('div', { id: 'expbar', style: { width: run.pct + '%' } })) : null,
      !run && D.lastExport && DESK ? h('button', { class: 'd-amber', style: { alignSelf: 'flex-start', fontSize: '12px' }, onclick: () => DESK.showItem(D.lastExport) }, 'Exported — Show in folder') : null),
    h('button', { class: 'd-btn outline', style: { padding: '9px 16px' }, onclick: () => { if (run) { D.expCancel = true; } else leaveExport(); } }, run ? 'Stop' : 'Cancel'),
    h('button', { class: 'd-btn amber', style: { padding: '9px 20px', fontSize: '13px' }, disabled: !n || !!run || S.exporting, onclick: () => runExport(items) },
      n > 1 ? 'Export ' + n + ' photos' : 'Export photo'));
}
const fileTypeSummary = s => s.format === 'PNG' ? 'PNG' : formatOf(s).label + ' ' + s.quality;
function leaveExport() {
  const back = S.exportTargets.length || S.currentId == null ? 'import' : 'qmenu';
  if (back === 'qmenu') { D.module = 'qmenu'; S.screen = 'editor'; deskEditorModes(); render(); } else setModule('import');
}
async function runExport(items) {
  if (!items.length || S.exporting) return;
  if (SCREEN_OF[D.module] === 'editor' || S.currentId != null) { commit(); flushSave(); }
  const e = Object.assign({}, D.exp), s = Object.assign({}, S.exportSettings);
  D.expCancel = false;
  D.expRun = { pct: 0, text: 'Preparing…' };
  render();
  await deskExportItems(items, s, {
    subfolder: e.dated ? todayStamp() : '', ifExists: e.ifExists, nameOf: (it, i) => exportNameOf(it, i, e),
    border: e.border ? { color: e.borderColor } : null, after: e.after, cancelled: () => D.expCancel,
    onProgress: (i, total) => {
      D.expRun = { pct: Math.round(i / total * 100), text: i >= total ? 'Finishing…' : 'Exporting ' + (i + 1) + ' of ' + total + '…' };
      S.batchProgress = D.expRun.text;
      const sum = document.getElementById('expsum'), bar = document.getElementById('expbar');
      if (sum && bar) { sum.textContent = D.expRun.text; bar.style.width = D.expRun.pct + '%'; } else if (D.module === 'export') render();
      updateHeadInfo();
    },
  });
  D.expRun = null;
  render();
}
