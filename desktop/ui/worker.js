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
    // AI Erase patches are JPEG data in the edits: decode the new ones first, then render as usual.
    const want = [];
    const scan = p => { const er = p && p.desk && p.desk.heal && p.desk.heal.erase; if (Array.isArray(er)) er.forEach(x => { if (x && x.id && !FDE.patches.has(x.id) && !failed.has(x.id) && !want.some(w => w.id === x.id)) want.push(x); }); };
    if (m) { scan(m.params); if (Array.isArray(m.list)) m.list.forEach(scan); }
    if (!want.length && !pending) return base(e);
    queue.push(e);
    if (!pending) drain(want);
  };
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
