/* Lumora Film desktop — Export (Lightroom-style): presets, photos, location, naming, file settings,
   sizing, sharpening, metadata, watermark & film border, after export. Files are written straight
   into the folder (no ZIP). The same pipeline serves the Library's quick export. */
'use strict';

const EXP_DESK_DEFAULTS = { dir: '', dated: false, ifExists: 'new', naming: 'original', custom: 'Lumora', start: 1, border: false, borderColor: 0, after: 'show', tok: null, sep: '_', wmType: 'text', wmLogo: '', cs: 'srgb' };
D.exp = Object.assign({}, EXP_DESK_DEFAULTS, LS.get('desk.export', {}));
D.exportDir = D.exp.dir;
const setExpD = o => { Object.assign(D.exp, o); D.exportDir = D.exp.dir; LS.set('desk.export', D.exp); };
const setExpS = o => setExport(Object.assign({}, S.exportSettings, o));
const POSITIONS9 = ['Top left', 'Top centre', 'Top right', 'Middle left', 'Centre', 'Middle right', 'Bottom left', 'Bottom centre', 'Bottom right'];
const pad3 = n => String(n).padStart(3, '0');
const dateOf = it => { const t = (it.blob && it.blob.lastModified) || it.added || Date.now(), d = new Date(t), z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const baseName = n => String(n || 'photo').replace(/\.[^.]+$/, '');
/** Batch rename: the parts used, in this order, joined by the separator. */
const NAME_TOKENS = [['text', 'Custom text'], ['date', 'Date'], ['orig', 'Original name'], ['camera', 'Camera'], ['film', 'Film sim'], ['seq', 'Sequence']];
function nameTokens(e = D.exp) {
  if (e.tok) return e.tok;
  // Older settings: naming = original / custom / date.
  return e.naming === 'custom' ? { text: true, seq: true } : e.naming === 'date' ? { date: true, seq: true } : { orig: true };
}
const cleanPart = t => String(t || '').trim().replace(/[\\/:*?"<>|]+/g, '_');
/** File name (without extension) for the i-th exported photo. */
function exportNameOf(it, i, e = D.exp) {
  const t = nameTokens(e), sep = e.sep == null ? '_' : e.sep, parts = [];
  const ex = it.lib ? libOf(it).exif : null, p = it.params;
  if (t.text) parts.push(cleanPart(e.custom) || 'Photo');
  if (t.date) parts.push(ex && ex.time ? dateText(ex.time) : dateOf(it));
  if (t.orig) parts.push(baseName(it.name));
  if (t.camera) parts.push(cleanPart(ex && ex.model || ex && ex.make || 'Camera').replace(/\s+/g, ''));
  if (t.film) parts.push(M.FILM_SIMS[p ? p.sim : 0].short.replace(/[^A-Za-z0-9]+/g, ''));
  if (t.seq) parts.push(pad3((Number(e.start) || 1) + i));
  return parts.join(sep) || baseName(it.name);
}

// ------------------------------------------------------------------ the pipeline
// ------------------------------------------------------------------ Lumora border + camera logos
/** Camera logos the person added (brand → data URL), matched to each photo's EXIF make. */
D.logos = LS.get('desk.logos', {});
const brandKey = s => String(s || '').toLowerCase().replace(/corporation|corp\.?|imaging|company|co\.,?\s*ltd\.?|ltd\.?|inc\.?|optical|camera|electronics|photo/g, '').replace(/[^a-z0-9]+/g, '');
function logoFor(make) {
  const k = brandKey(make);
  if (!k) return null;
  for (const b of Object.keys(D.logos)) if (k.includes(b) || b.includes(k)) return D.logos[b];
  return null;
}
function addLogoFiles() {
  const inp = h('input', { type: 'file', accept: 'image/png,image/svg+xml,image/webp,image/jpeg', multiple: true, style: { display: 'none' } });
  inp.addEventListener('change', async () => {
    const added = [];
    for (const f of Array.from(inp.files || [])) {
      if (f.size > 600 * 1024) { toast(f.name + ' is too big for a logo (600 KB at most)'); continue; }
      const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
      const key = brandKey(f.name.replace(/\.[^.]+$/, '').replace(/[-_ ]?(logo|white|black|dark|light)$/i, ''));
      if (key) { D.logos[key] = url; added.push(key); }
    }
    inp.remove();
    try { LS.set('desk.logos', D.logos); } catch (_) { toast('Could not keep the logos — they are too big'); }
    if (added.length) toast('Added ' + added.length + (added.length === 1 ? ' logo' : ' logos') + ' · name each file after the brand, e.g. fujifilm.png');
    render();
  });
  document.body.append(inp); inp.click();
}
const imgCache = new Map();
function loadImg(src) {
  if (!src) return Promise.resolve(null);
  if (!imgCache.has(src)) imgCache.set(src, new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
  return imgCache.get(src);
}
/** The Lumora border: thin white edge, and a bar with the camera logo + model, the Lumora mark with
 *  "EDITED IN LUMORA", and Focal | Aperture | Shutter | ISO on the right — read from each photo. */
async function addLumoraBorder(cv, it) {
  let ex = it && it.lib ? libOf(it).exif : null;
  if (it && !ex && it.blob) { ex = await readItemExif(it); libOf(it).exif = ex; storeItem(it); }
  ex = ex || {};
  const short = Math.min(cv.width, cv.height), edge = Math.round(short * 0.022), bar = Math.round(short * 0.12);
  const out = document.createElement('canvas');
  out.width = cv.width + edge * 2; out.height = cv.height + edge + bar;
  const g = out.getContext('2d');
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, out.width, out.height);
  g.drawImage(cv, edge, edge);
  const font = getComputedStyle(document.body).fontFamily, mono = getComputedStyle(document.body).getPropertyValue('--d-mono') || 'monospace';
  const ink = '#141414', soft = '#8A8A86', line = '#D6D6D2';
  const top = cv.height + edge, mid = top + bar / 2, x0 = edge + bar * 0.08;
  const big = bar * 0.26, small = bar * 0.12;
  // Left: logo (or brand name) + model, then the Lumora mark and EDITED IN LUMORA.
  const logo = await loadImg(logoFor(ex.make));
  let x = x0;
  const y1 = mid - bar * 0.1;
  if (logo) {
    const lh = big * 0.95, lw = lh * (logo.naturalWidth || logo.width) / (logo.naturalHeight || logo.height || 1);
    g.drawImage(logo, x, y1 - lh * 0.8, lw, lh); x += lw + big * 0.35;
  } else if (ex.make) {
    g.font = '800 ' + big * 0.8 + 'px ' + font; g.fillStyle = ink; g.textBaseline = 'alphabetic';
    const brand = String(ex.make).split(/\s+/)[0].toUpperCase();
    g.fillText(brand, x, y1); x += g.measureText(brand).width + big * 0.35;
  }
  g.font = '700 ' + big + 'px ' + font; g.fillStyle = ink; g.textBaseline = 'alphabetic';
  g.fillText(ex.model || (ex.make ? '' : 'LUMORA FILM'), x, y1);
  const mark = await loadImg(LOGO);
  const y2 = mid + bar * 0.24, mh = small * 1.5;
  if (mark) g.drawImage(mark, x0, y2 - mh * 0.85, mh, mh);
  g.font = '500 ' + small + 'px ' + font; g.fillStyle = soft;
  if ('letterSpacing' in g) g.letterSpacing = (small * 0.18) + 'px';
  g.fillText('EDITED IN LUMORA', x0 + mh * 1.35, y2);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  // Right: Focal | Aperture | Shutter | ISO.
  const specs = [['FOCAL', ex.focal ? Math.round(ex.focal) + 'mm' : ''], ['APERTURE', ex.fn ? 'f/' + ex.fn : ''], ['SHUTTER', ex.exp ? exposureText(ex.exp).replace(' s', '') : ''], ['ISO', ex.iso ? String(ex.iso) : '']].filter(s => s[1]);
  let rx = out.width - edge - bar * 0.08;
  const colW = [];
  g.font = '700 ' + big * 0.72 + 'px ' + mono;
  specs.forEach(s => colW.push(Math.max(g.measureText(s[1]).width, small * 6)));
  for (let i = specs.length - 1; i >= 0; i--) {
    const w = colW[i], lx = rx - w;
    g.fillStyle = line; g.fillRect(lx - bar * 0.12, mid - bar * 0.22, Math.max(1, short * 0.0012), bar * 0.44);
    g.font = '500 ' + small + 'px ' + font; g.fillStyle = soft;
    if ('letterSpacing' in g) g.letterSpacing = (small * 0.16) + 'px';
    g.fillText(specs[i][0], lx, mid - bar * 0.04);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    g.font = '700 ' + big * 0.72 + 'px ' + mono; g.fillStyle = ink;
    g.fillText(specs[i][1], lx, mid + bar * 0.2);
    rx = lx - bar * 0.3;
  }
  return out;
}
/** Logo watermark (PNG/SVG with transparency) at the chosen place, size and opacity. */
async function drawLogoWatermark(cv, s, logoUrl) {
  const img = await loadImg(logoUrl);
  if (!img) return;
  const g = cv.getContext('2d'), short = Math.min(cv.width, cv.height), hh = short * clamp(s.wmSize, 1, 15) / 100 * 1.4;
  const w = hh * (img.naturalWidth || img.width) / (img.naturalHeight || img.height || 1), margin = short * 0.035;
  const col = s.wmPos % 3, row = Math.floor(s.wmPos / 3);
  const x = col === 0 ? margin : col === 1 ? (cv.width - w) / 2 : cv.width - w - margin;
  const y = row === 0 ? margin : row === 1 ? (cv.height - hh) / 2 : cv.height - hh - margin;
  g.save(); g.globalAlpha = clamp(s.wmOpacity, 5, 100) / 100; g.drawImage(img, x, y, w, hh); g.restore();
}
async function applyWatermark(cv, s) {
  if (!s.watermark) return;
  if (D.exp.wmType === 'logo') { if (D.exp.wmLogo) await drawLogoWatermark(cv, s, D.exp.wmLogo); }
  else drawWatermark(cv, s);
}
/** Renders [item] with edits [p] at the export size of settings [s] → canvas (no watermark / border). */
async function deskRenderCanvas(item, p, knownStats, s) {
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
  return imgToCanvas(res.img);
}
// The desktop also writes TIFF (16-bit keeps the RAW's full precision).
if (!M.EXPORT_FORMATS.some(f => f.id === 'TIFF16')) M.EXPORT_FORMATS.push({ id: 'TIFF16', label: 'TIFF 16-bit', mime: 'image/tiff', ext: 'tif' }, { id: 'TIFF8', label: 'TIFF 8-bit', mime: 'image/tiff', ext: 'tif' });
// Size estimate for TIFF: from a PNG of the preview (TIFF uses the same kind of compression; 16-bit ≈ twice).
const deskOrigEncodeCanvas = encodeCanvas;
// eslint-disable-next-line no-global-assign
encodeCanvas = async function (cv, s, q) {
  if (!/^TIFF/.test(s.format)) return deskOrigEncodeCanvas(cv, s, q);
  const png = await deskOrigEncodeCanvas(cv, Object.assign({}, s, { format: 'PNG' }), q);
  return { size: Math.round(png.size * (s.format === 'TIFF16' ? 2.3 : 1.15)) };
};
/** 16-bit render: RAW photos are developed at 16 bits (ai/libraw16.wasm) and rendered at 16-bit precision
    (see export16 in worker.js). Other photos — and RAWs with AI Denoise on — go through the 8-bit render.
    → { w, h, data: Uint16Array RGB, bits16: true when the source really had more than 8 bits } */
let raw16Missing = false;
async function deskRender16(item, p, knownStats, s, cs = 'srgb') {
  const raw = await isRawBlob(item.blob);
  const denoised = typeof dnFor === 'function' && dnFor(item.blob);
  if (raw && !denoised && !raw16Missing) {
    try {
      let size = itemRawSize.get(item.id);
      if (!size && item.id === S.currentId && S.fullW) size = { fullW: S.fullW, fullH: S.fullH };
      if (!size) { const probe = await developRaw(item.blob, THUMB_EDGE, THUMB_EDGE); size = { fullW: probe.fullW, fullH: probe.fullH }; itemRawSize.set(item.id, size); }
      const fullW = size.fullW, fullH = size.fullH;
      const [bw, bh] = p.rotation % 180 === 0 ? [fullW, fullH] : [fullH, fullW];
      const r = M.cropRect(p, bw, bh);
      const cw = Math.max(1, Math.round((r[2] - r[0]) * bw)), ch = Math.max(1, Math.round((r[3] - r[1]) * bh));
      const [tw, th] = M.targetSize(cw, ch, s, exportLimit(fullW, fullH, cw, ch));
      const k = Math.min(1, tw / cw), need = Math.max(Math.round(fullW * k), Math.round(fullH * k));
      const buf = await item.blob.arrayBuffer();
      // Wide output spaces: develop in Rec.2020 and keep what lies beyond sRGB (see export16 in worker.js).
      const wide = cs !== 'srgb' && D.set.wideRaw !== false;
      const dev = await W.run('raw', { type: 'raw16', buf, maxEdge: need, space: wide ? 8 : 1 }, [buf]);
      const res = await W.run('export', { type: 'export16', img16: dev.img16, params: p, stats: knownStats, tw, th, sharpen: s.sharpen, sharpenLevel: s.sharpenLevel, wide, to: cs }, [dev.img16.buf]);
      return { w: res.img16.w, h: res.img16.h, data: new Uint16Array(res.img16.buf), bits16: true, converted: !!res.converted };
    } catch (e) {
      if (/not in this build/.test(e.message || '')) raw16Missing = true;
      else if (/memory|allocation|Array buffer/i.test(String(e))) throw e;
    }
  }
  const cv = await deskRenderCanvas(item, p, knownStats, s);
  const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, n = cv.width * cv.height, out = new Uint16Array(n * 3);
  for (let i = 0, j = 0; i < n; i++, j += 4) { out[i * 3] = px[j] * 257; out[i * 3 + 1] = px[j + 1] * 257; out[i * 3 + 2] = px[j + 2] * 257; }
  const r = { w: cv.width, h: cv.height, data: out, bits16: false };
  cv.width = cv.height = 0;
  return r;
}
/** RGB16 → canvas (8-bit, for the border / watermark / JPEG paths). */
function rgb16ToCanvas(img) {
  const cv = document.createElement('canvas'); cv.width = img.w; cv.height = img.h;
  const g = cv.getContext('2d'), id = g.createImageData(img.w, img.h), d = id.data, s = img.data;
  for (let i = 0, j = 0; i < s.length; i += 3, j += 4) { d[j] = (s[i] + 128) / 257; d[j + 1] = (s[i + 1] + 128) / 257; d[j + 2] = (s[i + 2] + 128) / 257; d[j + 3] = 255; }
  g.putImageData(id, 0, 0);
  return cv;
}
/** Like the web's exportOne, with the desktop's film border. */
/** With the border on, the whole file keeps the chosen size: the photo was sized first and the border added on top,
 *  so "2048 px long edge" gave 2242 px. Percent and Full size keep the border's own extra pixels. */
function fitBorderToSize(cv, s) {
  if (!/^(LongEdge|ShortEdge|Megapixels)$/.test(s.sizeMode)) return cv;
  const [tw, th] = M.targetSize(cv.width, cv.height, s, Infinity);
  if (tw >= cv.width) return cv;
  let src = cv;
  // Halving steps keep the small border text sharp.
  while (src.width / 2 >= tw) { const c = document.createElement('canvas'); c.width = Math.round(src.width / 2); c.height = Math.round(src.height / 2); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); src = c; }
  const out = document.createElement('canvas'); out.width = tw; out.height = th;
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, tw, th);
  return out;
}
async function deskExportOne(item, p, knownStats, s, name, border) {
  const f = formatOf(s), tiff = f.id === 'TIFF16' || f.id === 'TIFF8';
  const cs = f.id === 'WEBP' ? 'srgb' : (D.exp.cs || 'srgb');
  let cv, img16 = null;
  if (tiff || cs !== 'srgb') {
    // 16-bit path: RAWs keep their 16-bit develop, the colour space is converted before rounding to 8 bits.
    img16 = await deskRender16(item, p, knownStats, s, cs);
    if (cs !== 'srgb' && !img16.converted) deskColor.convert16(img16, cs);
    cv = rgb16ToCanvas(img16);
    if (s.watermark || border) {
      const before = tiff && !border ? cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data : null;
      await applyWatermark(cv, s);
      if (border) cv = fitBorderToSize(await addLumoraBorder(cv, item), s);
      if (tiff) {
        const now = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        if (before) { for (let i = 0, j = 0; i < now.length; i += 4, j += 3) if (now[i] !== before[i] || now[i + 1] !== before[i + 1] || now[i + 2] !== before[i + 2]) { img16.data[j] = now[i] * 257; img16.data[j + 1] = now[i + 1] * 257; img16.data[j + 2] = now[i + 2] * 257; } }
        else { const n = cv.width * cv.height, d = new Uint16Array(n * 3); for (let i = 0; i < n; i++) { d[i * 3] = now[i * 4] * 257; d[i * 3 + 1] = now[i * 4 + 1] * 257; d[i * 3 + 2] = now[i * 4 + 2] * 257; } img16 = { w: cv.width, h: cv.height, data: d }; }
      }
    }
  } else {
    cv = await deskRenderCanvas(item, p, knownStats, s);
    await applyWatermark(cv, s);
    if (border) cv = fitBorderToSize(await addLumoraBorder(cv, item), s);
  }
  const w = cv.width, hh = cv.height;
  let blob, fits = true;
  if (tiff) {
    const bytes = await TIFF.encode(img16, { bits: f.id === 'TIFF16' ? 16 : 8, icc: deskColor.icc(cs), description: item.name, software: 'Lumora Film' });
    blob = new Blob([bytes], { type: 'image/tiff' });
  } else {
    const enc = await encodeFitting(cv, s);
    blob = enc.blob; fits = enc.fits;
    const tags = await exifFor(item, s, p, w, hh);
    if (tags && f.id === 'JPEG') {
      try { blob = new Blob([F.insertApp1(new Uint8Array(await blob.arrayBuffer()), F.buildExif(tags))], { type: 'image/jpeg' }); } catch (_) { }
    }
    if (cs !== 'srgb') {
      const prof = deskColor.icc(cs), b = new Uint8Array(await blob.arrayBuffer());
      blob = new Blob([f.id === 'PNG' ? await deskColor.pngWithIcc(b, prof, DESK_CS.find(c => c[0] === cs)[1]) : deskColor.jpegWithIcc(b, prof)], { type: f.mime });
    }
  }
  cv.width = cv.height = 0;
  return { blob, w, h: hh, fits, name: name + '.' + f.ext };
}

/** Exports [items] with [s] into the export folder.
    opts: { dir, subfolder, ifExists, nameOf(item, i), border, after, onProgress(i, total), cancelled() } */
async function deskExportItems(items, s, opts = {}) {
  if (S.exporting || !items.length) return null;
  S.exporting = true;
  if (DESK && DESK.setQuitGuard && (!D.set || D.set.quitAsk)) DESK.setQuitGuard('Lumora is exporting ' + items.length + (items.length === 1 ? ' photo.' : ' photos.'));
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
  } finally { S.exporting = false; S.batchProgress = null; if (DESK && DESK.setQuitGuard) DESK.setQuitGuard(''); }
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
      M.BUILT_IN_PRESETS.map(pr => h('button', { class: 'd-preset' + (M.presetMatches(pr, s) ? ' on' : ''), onclick: () => { setExport(M.presetApply(pr, S.exportSettings)); if (/instagram|small/i.test(pr.name)) setExpD({ cs: 'srgb' }); render(); scheduleEstimate(); } },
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
    expCard('name', 'File Naming', example, () => {
      const t = nameTokens(e), ex2 = () => [0, 1].map(i => (items[i] || items[0] ? exportNameOf(items[i] || items[0], i) : exportNameOf({ name: 'DSCF482' + (1 + i) + '.JPG', added: Date.now() }, i)) + '.' + f.ext).join(' · ') + ' · …';
      const txt = h('input', { class: 'd-input d-grow', value: e.custom, maxlength: 60, 'aria-label': 'Custom text' });
      txt.addEventListener('input', () => { setExpD({ custom: txt.value }); const el = document.getElementById('nameex'); if (el) el.textContent = 'Example: ' + ex2(); });
      return [
        h('div', { class: 'd-note' }, 'Batch rename — click parts to build the name'),
        h('div', { class: 'd-row', style: { gap: '6px', flexWrap: 'wrap' } }, NAME_TOKENS.map(([k, l]) => h('button', { class: 'd-tok' + (t[k] ? ' on' : ''), 'aria-pressed': String(!!t[k]),
          onclick: () => { const nt = Object.assign({}, t, { [k]: !t[k] }); if (!Object.values(nt).some(Boolean)) nt.orig = true; upD({ tok: nt }); } }, (t[k] ? '✓ ' : '+ ') + l))),
        t.text ? kv('Custom text', txt) : null,
        kv('Separator', seg([['_', '_ underscore'], ['-', '- dash'], [' ', 'space']], e.sep == null ? '_' : e.sep, v => upD({ sep: v }))),
        t.seq ? kv('Start at', numInput(e.start, 1, 99999, v => upD({ start: v }))) : null,
        h('div', { class: 'd-mono d-amber', id: 'nameex', style: { fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, 'Example: ' + ex2())];
    }),
    expCard('file', 'File Settings', fileTypeSummary(s) + (s.limitSize && M.canLimitSize(s) ? ' · ≤ ' + s.limitMb + ' MB' : ''), () => [
      seg(M.EXPORT_FORMATS.map(x => [x.id, x.label]), s.format, v => up({ format: v })),
      M.isLossy(s) ? settingSlider('Quality', 'quality', 10, 100, 92) : h('div', { class: 'd-note' }, /^TIFF/.test(s.format) ? (s.format === 'TIFF16' ? 'TIFF 16-bit keeps every tone of a RAW — for printing and other editors. Big files.' : 'TIFF 8-bit — lossless, opens everywhere.') : 'PNG is lossless — bigger files, no quality setting.'),
      M.canLimitSize(s) ? switchRow('Limit file size', null, s.limitSize, v => up({ limitSize: v })) : null,
      M.canLimitSize(s) && s.limitSize ? kv('Max size', numInput(s.limitMb, 0.1, 100, v => up({ limitMb: v }), { step: 0.1 }), h('span', { class: 'd-muted' }, 'MB')) : null,
      s.format === 'WEBP' ? h('div', { class: 'd-note' }, 'Colour space: sRGB (WebP).') : kv('Colour space', seg(DESK_CS, e.cs || 'srgb', v => upD({ cs: v }))),
      s.format !== 'WEBP' && e.cs && e.cs !== 'srgb' ? h('div', { class: 'd-note' }, 'The profile is embedded in the file. For the web and phones use sRGB.') : null]),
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
    expCard('wm', 'Border & Watermark', [e.border ? 'Border' : null, s.watermark ? 'Watermark' : null].filter(Boolean).join(' + ') || 'None', () => [
      h('div', { class: 'd-row', style: { gap: '14px' } }, tick('Border', e.border, v => upD({ border: v })), tick('Watermark', s.watermark, v => up({ watermark: v }))),
      e.border ? h('div', { class: 'd-row', style: { gap: '12px', alignItems: 'flex-start' } },
        h('div', { class: 'd-col d-grow', style: { gap: '8px', minWidth: 0 } },
          h('div', { class: 'd-note' }, 'Lumora border: thin white edge with the camera logo, model and settings underneath. Read from each photo.'),
          h('div', { class: 'd-pathrow' }, h('span', { style: { flex: '1', minWidth: 0, fontSize: '12px' } }, 'Camera logos ', h('span', { class: 'd-muted' }, '· ' + (Object.keys(D.logos).length ? Object.keys(D.logos).map(k => k[0].toUpperCase() + k.slice(1)).join(', ') + ' added · matched to each photo’s camera' : 'add each brand’s logo once · matched to each photo’s camera'))),
            h('button', { class: 'd-amber', onclick: addLogoFiles }, 'Add logo files…'),
            Object.keys(D.logos).length ? h('button', { class: 'd-muted', title: 'Remove all logos', onclick: () => { D.logos = {}; LS.set('desk.logos', {}); render(); } }, '×') : null)),
        borderPreview(items[0])) : null,
      s.watermark ? h('div', { class: 'd-row', style: { gap: '12px', alignItems: 'flex-start' } },
        h('div', { class: 'd-col d-grow', style: { gap: '8px', minWidth: 0 } },
          seg([['text', 'Text'], ['logo', 'Logo']], e.wmType || 'text', v => upD({ wmType: v })),
          (e.wmType || 'text') === 'text' ? kv('Text', (() => { const t = h('input', { class: 'd-input d-grow', value: s.wmText, maxlength: 80, placeholder: '© Your name', 'aria-label': 'Watermark text' });
            // The preview follows the typing (it used to wait until the field lost focus); the field keeps its focus.
            let wmTimer = 0;
            t.addEventListener('input', () => {
              clearTimeout(wmTimer);
              wmTimer = setTimeout(() => {
                setExpS({ wmText: t.value.slice(0, 80) });
                const old = document.querySelector('.d-exprev[data-wm]');
                if (old) { const nu = watermarkPreview(items[0]); nu.setAttribute('data-wm', '1'); old.replaceWith(nu); }
              }, 150);
            });
            // Redrawn a moment later: 'change' fires when the box loses focus, which is on the mouse-down of the next click,
            // and redrawing straight away replaced the Export button under the mouse, so that click did nothing.
            t.addEventListener('change', () => { clearTimeout(wmTimer); setExpS({ wmText: t.value.slice(0, 80) }); setTimeout(render, 350); });
            return t; })())
            : kv('Logo', h('span', { class: 'd-mono d-muted d-grow' }, e.wmLogo ? 'logo added' : 'none'), h('button', { class: 'd-btn', onclick: chooseWmLogo }, 'Choose…')),
          settingSlider('Size', 'wmSize', 1, 15, 4, v => Math.round(v) + '%'),
          settingSlider('Opacity', 'wmOpacity', 5, 100, 80, v => Math.round(v) + '%'),
          kv('Place', h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 26px)', gap: '4px' } }, POSITIONS9.map((l, i) =>
            h('button', { title: l, 'aria-label': l, 'aria-pressed': String(s.wmPos === i), onclick: () => up({ wmPos: i }),
              style: { width: '26px', height: '18px', borderRadius: '4px', background: s.wmPos === i ? 'var(--d-amber)' : 'var(--d-field)' } })))),
          (e.wmType || 'text') === 'text' ? kv('Colour', seg(M.WATERMARK_COLORS.map((l, i) => [i, l]), s.wmColor, v => up({ wmColor: v }))) : null),
        (() => { const c = watermarkPreview(items[0]); c.setAttribute('data-wm', '1'); return c; })()) : null]),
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
const fileTypeSummary = s => (s.format === 'PNG' || /^TIFF/.test(s.format) ? formatOf(s).label : formatOf(s).label + ' ' + s.quality) + (s.format !== 'WEBP' && D.exp.cs && D.exp.cs !== 'srgb' ? ' · ' + DESK_CS.find(c => c[0] === D.exp.cs)[1] : '');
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

function chooseWmLogo() {
  const inp = h('input', { type: 'file', accept: 'image/png,image/svg+xml,image/webp', style: { display: 'none' } });
  inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0]; inp.remove();
    if (!f) return;
    if (f.size > 600 * 1024) { toast('That logo is too big (600 KB at most)'); return; }
    const r = new FileReader(); r.onload = () => { try { setExpD({ wmLogo: r.result }); } catch (_) { toast('Could not keep that logo'); } render(); }; r.readAsDataURL(f);
  });
  document.body.append(inp); inp.click();
}
/** Small live previews drawn from the photo's thumbnail. */
function previewCanvas(it, draw) {
  const cv = h('canvas', { class: 'd-exprev', 'aria-label': 'Preview' });
  (async () => {
    let base = null;
    if (it) { ensureThumb(it.id); const url = S.thumbs.get(it.id); base = url ? await loadImg(url) : null; }
    const w = 360, hh = base ? Math.round(w * (base.naturalHeight || base.height) / (base.naturalWidth || base.width)) : 240;
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const g = c.getContext('2d');
    if (base) g.drawImage(base, 0, 0, w, hh); else { const gr = g.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#3E5566'); gr.addColorStop(0.64, '#C99A6A'); gr.addColorStop(0.65, '#2B2A27'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); }
    const out = await draw(c);
    cv.width = out.width; cv.height = out.height; cv.getContext('2d').drawImage(out, 0, 0);
  })();
  return cv;
}
const borderPreview = it => previewCanvas(it, c => addLumoraBorder(c, it || null));
const watermarkPreview = it => previewCanvas(it, async c => { const s = S.exportSettings; await applyWatermark(c, Object.assign({}, s, { watermark: true, wmText: s.wmText || '© Your name' })); return c; });
