// Lumora Film desktop — HEIC/HEIF decoder (iPhone and many Android phones), run off the main thread.
// Uses libheif (LGPL-3.0, via the libheif-js WebAssembly build). It is shipped unpacked and unmodified
// in node_modules/libheif-js, so it can be replaced as the LGPL requires.
// Message in: { id, buf: ArrayBuffer of the .heic file }  →  out: { id, w, h, buf: ArrayBuffer BGRA } or { id, error }
'use strict';
const { parentPort } = require('worker_threads');

let lib = null;
async function load() {
  if (lib) return lib;
  let L = require('libheif-js/wasm-bundle');
  if (L instanceof Promise) L = await L; // (never `await` an Emscripten module itself: older ones have a `then` that loops)
  if (L && typeof L.HeifDecoder !== 'function' && L.ready && typeof L.ready.then === 'function') await L.ready;
  if (!L || typeof L.HeifDecoder !== 'function') throw new Error('HEIC decoder did not load');
  lib = L;
  return lib;
}

parentPort.on('message', async ({ id, buf }) => {
  let imgs = null;
  try {
    const L = await load();
    imgs = new L.HeifDecoder().decode(new Uint8Array(buf));
    if (!imgs || !imgs.length) throw new Error('No picture found in this HEIC file');
    const im = imgs.find(i => typeof i.is_primary === 'function' && i.is_primary()) || imgs[0];
    const w = im.get_width(), h = im.get_height();
    // libheif applies the file's rotation and mirroring here, so the result is already upright.
    const px = await new Promise((ok, no) => im.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h },
      r => (r ? ok(r.data) : no(new Error('Could not decode this HEIC file')))));
    for (let i = 0; i < px.length; i += 4) { const r = px[i]; px[i] = px[i + 2]; px[i + 2] = r; px[i + 3] = 255; } // RGBA → BGRA
    const out = px.buffer.byteLength === px.length ? px.buffer : px.slice().buffer;
    parentPort.postMessage({ id, w, h, buf: out }, [out]);
  } catch (e) {
    parentPort.postMessage({ id, error: String((e && e.message) || e) });
  } finally {
    if (imgs) for (const i of imgs) { try { if (typeof i.free === 'function') i.free(); } catch (_) { } }
  }
});
