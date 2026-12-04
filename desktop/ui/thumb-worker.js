/* Lumora Film desktop — makes grid thumbnails off every main thread.
   The app sends the picture (a RAW's own preview JPEG, or the photo itself); this worker decodes it, shrinks it to
   the thumbnail size and gives back a small JPEG, which the app caches. The EXIF orientation is NOT applied here:
   the app writes it into the small JPEG itself (some RAWs keep it outside their preview).
   in: { id, buf: ArrayBuffer, size }  →  out: { id, buf: ArrayBuffer JPEG | null, error? } */
'use strict';
async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'none' }); }
  catch (_) { return createImageBitmap(blob); }
}
self.onmessage = async e => {
  const { id, buf, size } = e.data;
  let bmp = null, small = null;
  try {
    bmp = await decode(new Blob([buf]));
    const k = Math.min(1, size / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    small = k < 1 ? await createImageBitmap(bmp, { resizeWidth: w, resizeHeight: h, resizeQuality: 'medium' }) : bmp;
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d').drawImage(small, 0, 0, w, h);
    const out = await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 })).arrayBuffer();
    self.postMessage({ id, buf: out }, [out]);
  } catch (err) {
    self.postMessage({ id, buf: null, error: String((err && err.message) || err) });
  } finally {
    if (small && small !== bmp) small.close();
    if (bmp) bmp.close();
  }
};
