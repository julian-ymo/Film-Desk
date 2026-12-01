/* Lumora Film desktop — render worker: the web worker plus the desktop engine additions.
   (Shadows the web's worker.js inside the desktop app; the Classic Editor still uses /web/worker.js.) */
'use strict';
importScripts('web/worker.js?v=12', 'engine-desk.js?v=2');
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
    base(e);
  };
})();
