// Checks ai/libraw16.wasm in Node: develops a small synthetic DNG (a smooth gradient on a Bayer sensor) and makes
// sure the result has far more than 256 levels — the point of the 16-bit develop. Exit code 1 on failure.
const fs = require('fs');
const path = require('path');
require('../ui/raw16.js');

/** A minimal uncompressed 16-bit CFA DNG (RGGB) whose camera colours are linear sRGB. */
function makeDng(w, h) {
  const px = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = x / (w - 1), r = 0.05 + 0.5 * t, g = 0.05 + 0.4 * t + 0.1 * y / h, b = 0.08 + 0.3 * t;
    const c = (y & 1) === 0 ? ((x & 1) === 0 ? r : g) : ((x & 1) === 0 ? g : b);
    px[y * w + x] = Math.round(c * 60000);
  }
  const tags = [];
  const T = (tag, type, vals) => tags.push({ tag, type, vals });
  const SHORT = 3, LONG = 4, RATIONAL = 5, SRATIONAL = 10, ASCII = 2, BYTE = 1;
  const xyz2srgb = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.2040, 1.0570];
  T(254, LONG, [0]); T(256, LONG, [w]); T(257, LONG, [h]); T(258, SHORT, [16]); T(259, SHORT, [1]); T(262, SHORT, [32803]);
  T(271, ASCII, 'Lumora'); T(272, ASCII, 'Test'); T(273, LONG, [0]); T(274, SHORT, [1]); T(277, SHORT, [1]); T(278, LONG, [h]);
  T(279, LONG, [w * h * 2]); T(284, SHORT, [1]); T(33421, SHORT, [2, 2]); T(33422, BYTE, [0, 1, 1, 2]);
  T(50706, BYTE, [1, 4, 0, 0]); T(50708, ASCII, 'Lumora Test'); T(50714, LONG, [0]); T(50717, LONG, [65535]);
  T(50721, SRATIONAL, xyz2srgb.flatMap(v => [Math.round(v * 10000), 10000])); T(50728, RATIONAL, [1, 1, 1, 1, 1, 1]); T(50778, SHORT, [21]);
  tags.sort((a, b) => a.tag - b.tag);
  const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8 };
  const enc = t => {
    if (t.type === ASCII) return Buffer.from(t.vals + '\0', 'latin1');
    const per = t.type === RATIONAL || t.type === SRATIONAL ? 4 : size[t.type];
    const b = Buffer.alloc(t.vals.length * per);
    t.vals.forEach((v, i) => { if (per === 1) b.writeUInt8(v, i); else if (per === 2) b.writeUInt16LE(v, i * 2); else if (t.type === SRATIONAL) b.writeInt32LE(v, i * 4); else b.writeUInt32LE(v, i * 4); });
    return b;
  };
  const ifdSize = 2 + tags.length * 12 + 4;
  let off = 8 + ifdSize;
  const blobs = tags.map(t => { const b = enc(t); t.count = t.type === ASCII ? b.length : (t.type === RATIONAL || t.type === SRATIONAL ? t.vals.length / 2 : t.vals.length); t.bytes = b; if (b.length > 4) { t.off = off; off += b.length + (b.length & 1); } return b; });
  const dataOff = off;
  tags.find(t => t.tag === 273).bytes = enc({ type: LONG, vals: [dataOff] });
  const out = Buffer.alloc(dataOff + px.length * 2);
  out.write('II', 0, 'latin1'); out.writeUInt16LE(42, 2); out.writeUInt32LE(8, 4); out.writeUInt16LE(tags.length, 8);
  tags.forEach((t, i) => {
    const p = 10 + i * 12;
    out.writeUInt16LE(t.tag, p); out.writeUInt16LE(t.type, p + 2); out.writeUInt32LE(t.count, p + 4);
    if (t.bytes.length > 4) { out.writeUInt32LE(t.off, p + 8); t.bytes.copy(out, t.off); } else t.bytes.copy(out, p + 8);
  });
  Buffer.from(px.buffer).copy(out, dataOff);
  void blobs;
  return new Uint8Array(out);
}

(async () => {
  const wasm = path.join(__dirname, '..', 'ai', 'libraw16.wasm');
  const dng = makeDng(384, 256), same = FDR16.testDng(384, 256);
  if (Buffer.compare(Buffer.from(dng), Buffer.from(same)) !== 0) { console.log('[raw16] FAILED: testDng differs from the Node DNG'); process.exit(1); }
  if (process.env.SAVE_DNG) fs.writeFileSync(process.env.SAVE_DNG, dng);
  await FDR16.load(new Uint8Array(fs.readFileSync(wasm)));
  const t0 = Date.now();
  const r = await FDR16.develop(dng, {});
  const levels = new Set();
  for (let i = 0; i < r.data.length; i += 3) levels.add(r.data[i + 1]);
  const mid = r.data.slice(((r.h >> 1) * r.w + (r.w >> 1)) * 3, ((r.h >> 1) * r.w + (r.w >> 1)) * 3 + 3);
  console.log(`[raw16] ${r.w}x${r.h} (full ${r.fullW}x${r.fullH}) in ${Date.now() - t0} ms · ${levels.size} green levels · centre ${Array.from(mid)}`);
  const rec = await FDR16.develop(dng, { space: 8 });
  console.log(`[raw16] Rec.2020: centre ${Array.from(rec.data.slice(((rec.h >> 1) * rec.w + (rec.w >> 1)) * 3, ((rec.h >> 1) * rec.w + (rec.w >> 1)) * 3 + 3))}`);
  const lin = await FDR16.develop(dng, { linear: 1 });
  console.log(`[raw16] linear: centre ${Array.from(lin.data.slice(((lin.h >> 1) * lin.w + (lin.w >> 1)) * 3, ((lin.h >> 1) * lin.w + (lin.w >> 1)) * 3 + 3))}`);
  if (r.w < 300 || levels.size < 600) { console.log('[raw16] FAILED: not enough levels'); process.exit(1); }
  console.log('[raw16] PASSED');
})().catch(e => { console.log('[raw16] ERROR ' + (e && e.stack || e)); process.exit(1); });
