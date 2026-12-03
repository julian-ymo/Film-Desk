/* Lumora Film desktop — render worker: the web worker plus the desktop engine additions.
   (Shadows the web's worker.js inside the desktop app; the Classic Editor still uses /web/worker.js.) */
'use strict';
importScripts('web/worker.js?v=12', 'engine-gpu.js?v=1', 'engine-desk.js?v=3');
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
    if (m && m.type === 'gpu') { if (self.FDGPU) self.FDGPU.on = !!m.on; return; }
    if (m && m.type === 'gpuInfo') {
      const g = self.FDGPU || {}; if (g.on && g.selfCheck) g.selfCheck();
      self.postMessage({ type: 'exported', job: m.job, gpu: { on: !!g.on, ok: !!g.ok, why: g.why || '', renderer: g.renderer || '', check: g.check || null, ms: g.ms || 0 } });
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
  // Wide working space: the RAW comes in as Rec.2020. The part of each colour that sRGB can hold goes through the
  // engine (whose film looks are defined in sRGB); what lies beyond sRGB is kept aside in linear light (X) and added
  // back after the edits, scaled by how the edits changed that pixel's brightness and colourfulness — so Display P3 /
  // Adobe RGB exports keep the saturated colours of the RAW, and black & white looks stay neutral.
  const sDec = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const sEnc = v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  const R2020_TO_SRGB = [1.6604910, -0.5876411, -0.0728499, -0.1245505, 1.1328999, -0.0083494, -0.0181508, -0.1005789, 1.1187297];
  const SRGB_TO = { p3: [0.8224621, 0.1775380, 0, 0.0331941, 0.9668058, 0, 0.0170827, 0.0723974, 0.9105199], adobe: [0.7151256, 0.2848744, 0, 0, 1, 0, 0, 0.0411619, 0.9588381], srgb: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
  const xEnc = v => { const t = Math.sqrt(Math.min(1, Math.abs(v))) * 127; return Math.round(128 + (v < 0 ? -t : t)); };
  const xDec = e => { const t = (e - 128) / 127; return t < 0 ? -t * t : t * t; };
  function splitWide(s16, n) {
    const dec = new Float32Array(65536); for (let i = 0; i < 65536; i++) dec[i] = sDec(i / 65535);
    const X = new Uint8ClampedArray(n * 4), M = R2020_TO_SRGB;
    for (let i = 0, k = 0, j = 0; i < n; i++, k += 3, j += 4) {
      const r0 = dec[s16[k]], g0 = dec[s16[k + 1]], b0 = dec[s16[k + 2]];
      let r = M[0] * r0 + M[1] * g0 + M[2] * b0, g = M[3] * r0 + M[4] * g0 + M[5] * b0, b = M[6] * r0 + M[7] * g0 + M[8] * b0;
      let cr = r, cg = g, cb = b;
      if (r < 0 || g < 0 || b < 0 || r > 1 || g > 1 || b > 1) {
        // Bring it into sRGB by moving towards its own grey (keeps hue and brightness), then clip what is left.
        const y = Math.min(1, Math.max(0, 0.2126 * r + 0.7152 * g + 0.0722 * b));
        let t = 1;
        for (const v of [r, g, b]) { if (v < 0) t = Math.min(t, y / (y - v)); else if (v > 1) t = Math.min(t, (1 - y) / (v - y)); }
        t = Math.max(0, t);
        cr = Math.min(1, Math.max(0, y + (r - y) * t)); cg = Math.min(1, Math.max(0, y + (g - y) * t)); cb = Math.min(1, Math.max(0, y + (b - y) * t));
      }
      X[j] = xEnc(r - cr); X[j + 1] = xEnc(g - cg); X[j + 2] = xEnc(b - cb); X[j + 3] = 255;
      s16[k] = Math.round(sEnc(cr) * 65535); s16[k + 1] = Math.round(sEnc(cg) * 65535); s16[k + 2] = Math.round(sEnc(cb) * 65535);
    }
    return X;
  }
  function export16(m) {
    const w = m.img16.w, h = m.img16.h, s16 = new Uint16Array(m.img16.buf), n = w * h;
    const wide = m.wide ? splitWide(s16, n) : null;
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
    // The engine-ready input and the wide part, moved by the same geometry (rendering A changes it in place).
    const inGeo = wide ? fin(FDE.applyGeometry({ w, h, data: new Uint8ClampedArray(a) }, m.params)) : null;
    const xGeo = wide ? fin(FDE.applyGeometry({ w, h, data: wide }, m.params)) : null;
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
    if (wide) addWide(out, inGeo.data, xGeo.data, m.to || 'p3');
    self.postMessage({ type: 'exported', job: m.job, img16: { w: m.tw, h: m.th, buf: out.buffer }, converted: !!wide }, [out.buffer]);
  }
  /** Adds the wide part back and writes the result in the output space [to] (out: sRGB-encoded 16-bit, in place). */
  function addWide(out, inp, x, to) {
    const dec = new Float32Array(65536); for (let i = 0; i < 65536; i++) dec[i] = sDec(i / 65535);
    const dec8 = new Float32Array(256); for (let i = 0; i < 256; i++) dec8[i] = sDec(i / 255);
    const xd = new Float32Array(256); for (let i = 0; i < 256; i++) xd[i] = xDec(i);
    const T = SRGB_TO[to] || SRGB_TO.p3, ENCN = 16384, encL = new Uint16Array(ENCN + 1);
    const ADOBE = 563 / 256, encF = to === 'adobe' ? v => Math.pow(v, 1 / ADOBE) : sEnc;
    for (let i = 0; i <= ENCN; i++) encL[i] = Math.round(encF(i / ENCN) * 65535);
    const enc = v => { if (!(v > 0)) return 0; if (v >= 1) return 65535; const q = v * ENCN, k = q | 0; return Math.round(encL[k] + (encL[k + 1] - encL[k]) * (q - k)); };
    for (let i = 0, k = 0, j = 0; k < out.length; i++, k += 3, j += 4) {
      let r = dec[out[k]], g = dec[out[k + 1]], b = dec[out[k + 2]];
      const xr = xd[x[j]], xg = xd[x[j + 1]], xb = xd[x[j + 2]];
      if (xr || xg || xb) {
        const ir = dec8[inp[j]], ig = dec8[inp[j + 1]], ib = dec8[inp[j + 2]];
        const yi = 0.2126 * ir + 0.7152 * ig + 0.0722 * ib, yo = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const ci = Math.max(ir, ig, ib) - Math.min(ir, ig, ib), co = Math.max(r, g, b) - Math.min(r, g, b);
        const kl = yi > 1e-4 ? Math.min(4, yo / yi) : 1, kc = ci > 1e-4 ? Math.min(2, co / ci) : 0, kk = kl * kc;
        r += xr * kk; g += xg * kk; b += xb * kk;
      }
      out[k] = enc(T[0] * r + T[1] * g + T[2] * b); out[k + 1] = enc(T[3] * r + T[4] * g + T[5] * b); out[k + 2] = enc(T[6] * r + T[7] * g + T[8] * b);
    }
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
