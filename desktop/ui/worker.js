/* Lumora Film desktop — render worker: the web worker plus the desktop engine additions.
   (Shadows the web's worker.js inside the desktop app; the Classic Editor still uses /web/worker.js.) */
'use strict';
importScripts('web/worker.js?v=12', 'engine-desk.js?v=1');
(function () {
  const base = self.onmessage;
  self.onmessage = e => {
    const m = e.data;
    if (m && m.type === 'upright') {
      try {
        // `src` is the web worker's current photo (shared global).
        if (typeof src === 'undefined' || !src) return;
        const bmp = FDE.rotateFlip(src, m.rotation || 0, !!m.flipH);
        const r = FDE.detectUpright(bmp, m.mode);
        self.postMessage({ type: 'upright', seq: m.seq, mode: m.mode, result: r });
      } catch (err) { self.postMessage({ type: 'upright', seq: m.seq, mode: m.mode, result: { r: 0, v: 0, h: 0, found: false }, error: String(err && err.message || err) }); }
      return;
    }
    base(e);
  };
})();
