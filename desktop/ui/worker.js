/* Lumora Film desktop — render worker: the web worker plus the desktop engine additions.
   (Shadows the web's worker.js inside the desktop app; the Classic Editor still uses /web/worker.js.) */
'use strict';
importScripts('web/worker.js?v=12', 'engine-desk.js?v=3');
(function () {
  const base = self.onmessage;
  const fit = (img, max) => {
    const k = Math.min(1, max / Math.max(img.w, img.h));
    return k >= 1 ? { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) } : resize(img, Math.max(1, Math.round(img.w * k)), Math.max(1, Math.round(img.h * k)));
  };
  self.onmessage = e => {
    const m = e.data;
    // `src` is the web worker's current photo (shared global); `resize` is its downscaler.
    if (m && m.type === 'upright') {
      try {
        if (typeof src === 'undefined' || !src) return;
        const bmp = FDE.rotateFlip(src, m.rotation || 0, !!m.flipH);
        let weightAt = null;
        if (m.bits && m.bw && m.bh) {
          const b = FDM.unpackBits(m.bits, m.bw * m.bh);
          weightAt = (fx, fy) => b[Math.min(m.bh - 1, (fy * m.bh) | 0) * m.bw + Math.min(m.bw - 1, (fx * m.bw) | 0)] / 255;
        }
        const r = FDE.detectUpright(bmp, m.mode, weightAt);
        self.postMessage({ type: 'upright', seq: m.seq, mode: m.mode, result: r });
      } catch (err) { self.postMessage({ type: 'upright', seq: m.seq, mode: m.mode, result: { r: 0, v: 0, h: 0, found: false }, error: String(err && err.message || err) }); }
      return;
    }
    if (m && m.type === 'base') {
      // The photo turned / flipped but not warped or cropped, small (for finding the subject for Upright).
      if (typeof src === 'undefined' || !src) return;
      const out = fit(FDE.rotateFlip(src, m.rotation || 0, !!m.flipH), m.max || 320);
      self.postMessage({ type: 'base', seq: m.seq, img: { w: out.w, h: out.h, buf: out.data.buffer } }, [out.data.buffer]);
      return;
    }
    if (m && m.type === 'raw16') { raw16(m); return; }
    if (m && m.type === 'export16') {
      const run = () => { try { export16(m); } catch (err) { self.postMessage({ type: 'error', job: m.job, message: String(err && err.message || err) }); } };
      const want16 = []; const er = m.params && m.params.desk && m.params.desk.heal && m.params.desk.heal.erase;
      if (Array.isArray(er)) er.forEach(x => { if (x && x.id && !FDE.patches.has(x.id) && !failed.has(x.id)) want16.push(x); });
      if (want16.length) Promise.all(want16.map(decode)).then(run); else run();
      return;
    }
    // AI Erase patches are JPEG data in the edits: decode the new ones first, then render as usual.
    const want = [];
    const scan = p => { const er = p && p.desk && p.desk.heal && p.desk.heal.erase; if (Array.isArray(er)) er.forEach(x => { if (x && x.id && !FDE.patches.has(x.id) && !failed.has(x.id) && !want.some(w => w.id === x.id)) want.push(x); }); };
    if (m) { scan(m.params); if (Array.isArray(m.list)) m.list.forEach(scan); }
    if (!want.length && !pending) return base(e);
    queue.push(e);
    if (!pending) drain(want);
  };
  // ---------------------------------------------------------------- 16-bit develop and export
  function raw16(m) {
    try { if (typeof FDR16 === 'undefined') importScripts('raw16.js?v=1'); } catch (err) { self.postMessage({ type: 'error', job: m.job, message: '16-bit RAW support is not in this build' }); return; }
    FDR16.develop(new Uint8Array(m.buf), { maxEdge: m.maxEdge || 0, space: m.space || 1, linear: m.linear }).then(img => {
      self.postMessage({ type: 'rawDone', job: m.job, img16: { w: img.w, h: img.h, buf: img.data.buffer }, fullW: img.fullW, fullH: img.fullH }, [img.data.buffer]);
    }).catch(err => self.postMessage({ type: 'error', job: m.job, message: String(err && err.message || err) }));
  }
  /** Renders a 16-bit photo with the 8-bit engine at 16-bit precision: the photo is split into its lower 8-bit
      level (A), the next level up (B) and the fraction between them (F); A and B are rendered with the same
      settings, F only goes through the geometry, and each output value is A + (B − A) × F. Every tone and colour
      step keeps the in-between values, so gradients stay smooth; the error is never more than one 8-bit step. */
  function export16(m) {
    const w = m.img16.w, h = m.img16.h, s16 = new Uint16Array(m.img16.buf), n = w * h;
    const A = FDE.newImage(w, h), B = FDE.newImage(w, h), F = FDE.newImage(w, h);
    const a = A.data, b = B.data, f = F.data;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      for (let c = 0; c < 3; c++) {
        const x = s16[i * 3 + c] / 257, lo = x | 0, fr = x - lo;
        a[j + c] = lo; b[j + c] = lo < 255 ? lo + 1 : 255; f[j + c] = Math.round(fr * 255);
      }
      a[j + 3] = b[j + 3] = f[j + 3] = 255;
    }
    const st = m.stats || FDE.computeStats(A);
    const fin = img => { let o = img; if (o.w !== m.tw || o.h !== m.th) o = resize(o, m.tw, m.th); return o; };
    const oa = fin(FDE.render(A, m.params, st, true));
    const ob = fin(FDE.render(B, m.params, st, true));
    if (m.sharpen && m.sharpen !== 'Off') { FDE.outputSharpen(oa, m.sharpen, m.sharpenLevel); FDE.outputSharpen(ob, m.sharpen, m.sharpenLevel); }
    const of = fin(FDE.applyGeometry(F, m.params));
    const N = m.tw * m.th, out = new Uint16Array(N * 3), da = oa.data, db = ob.data, df = of.data;
    for (let i = 0, j = 0, k = 0; i < N; i++, j += 4, k += 3) {
      for (let c = 0; c < 3; c++) {
        const v = (da[j + c] + (db[j + c] - da[j + c]) * df[j + c] / 255) * 257;
        out[k + c] = v < 0 ? 0 : v > 65535 ? 65535 : Math.round(v);
      }
    }
    self.postMessage({ type: 'exported', job: m.job, img16: { w: m.tw, h: m.th, buf: out.buffer } }, [out.buffer]);
  }
  let pending = false;
  const failed = new Set();
  const queue = [];
  async function decode(x) {
    try {
      const bin = atob(x.p), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([u8], { type: 'image/jpeg' }));
      const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
      FDE.patches.set(x.id, { w: bmp.width, h: bmp.height, data: g.getImageData(0, 0, bmp.width, bmp.height).data });
      if (FDE.patches.size > 200) FDE.patches.delete(FDE.patches.keys().next().value);
    } catch (_) { failed.add(x.id); }
  }
  async function drain(want) {
    pending = true;
    try { for (const x of want) await decode(x); }
    finally {
      pending = false;
      const q = queue.splice(0);
      q.forEach(ev => self.onmessage(ev));
    }
  }
})();
