// Lumora Film desktop — opening HEIC/HEIF photos (iPhone and many Android phones).
// The editor works on JPEG, PNG, TIFF and RAW, so a HEIC file is turned into a high-quality JPEG when it is opened,
// imported or shown as a thumbnail. The camera details (EXIF: camera, lens, exposure, date) and the colour profile
// (usually Display P3 on iPhones) are copied into the JPEG, so borders, metadata and colours stay right.
// The original .heic file is never changed. Decoding runs in heic-worker.js (libheif, LGPL-3.0) off the main thread.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HEIC_EXT = /\.(heic|heif|hif)$/i;
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs']);
const QUALITY = 95;

// ---------------------------------------------------------------- detecting HEIC
/** True when the bytes are a HEIC/HEIF still picture (not AVIF, which the editor opens itself). */
function sniff(b) {
  if (!b || b.length < 16) return false;
  if (b.toString('latin1', 4, 8) !== 'ftyp') return false;
  const size = Math.min(b.readUInt32BE(0), b.length, 256);
  const brands = [b.toString('latin1', 8, 12)];
  for (let o = 16; o + 4 <= size; o += 4) brands.push(b.toString('latin1', o, o + 4));
  if (brands.includes('avif') || brands.includes('avis')) return false;
  return brands.some(x => HEIC_BRANDS.has(x));
}
const isHeicName = name => HEIC_EXT.test(String(name || ''));

// ---------------------------------------------------------------- reading the HEIF container (ISO BMFF)
function boxes(b, start, end) {
  const out = [];
  let o = start;
  while (o + 8 <= end) {
    let size = b.readUInt32BE(o), hdr = 8;
    const type = b.toString('latin1', o + 4, o + 8);
    if (size === 1) { if (o + 16 > end) break; size = Number(b.readBigUInt64BE(o + 8)); hdr = 16; }
    else if (size === 0) size = end - o;
    if (size < hdr || o + size > end) break;
    out.push({ type, start: o + hdr, end: o + size });
    o += size;
  }
  return out;
}
const uint = (b, o, n) => (n === 0 ? 0 : n === 2 ? b.readUInt16BE(o) : n === 4 ? b.readUInt32BE(o) : n === 8 ? Number(b.readBigUInt64BE(o)) : 0);

/** → { exif: Buffer (TIFF data, starting "II" or "MM") | null, icc: Buffer | null } */
function metadata(b) {
  const res = { exif: null, icc: null };
  try {
    const meta = boxes(b, 0, b.length).find(x => x.type === 'meta');
    if (!meta) return res;
    const inner = boxes(b, meta.start + 4, meta.end); // meta is a full box
    // Colour profile: iprp › ipco › colr ('prof' or 'rICC').
    const iprp = inner.find(x => x.type === 'iprp');
    if (iprp) {
      const ipco = boxes(b, iprp.start, iprp.end).find(x => x.type === 'ipco');
      if (ipco) for (const p of boxes(b, ipco.start, ipco.end)) {
        if (p.type !== 'colr') continue;
        const kind = b.toString('latin1', p.start, p.start + 4);
        if ((kind === 'prof' || kind === 'rICC') && p.end - p.start > 132) { res.icc = Buffer.from(b.subarray(p.start + 4, p.end)); break; }
      }
    }
    // EXIF: the item of type 'Exif' in iinf, its bytes from iloc.
    const iinf = inner.find(x => x.type === 'iinf'), iloc = inner.find(x => x.type === 'iloc');
    if (!iinf || !iloc) return res;
    const v = b[iinf.start];
    const entriesAt = iinf.start + 4 + (v === 0 ? 2 : 4);
    let exifId = null;
    for (const e of boxes(b, entriesAt, iinf.end)) {
      if (e.type !== 'infe') continue;
      const ev = b[e.start];
      if (ev < 2) continue;
      const idLen = ev === 3 ? 4 : 2, id = uint(b, e.start + 4, idLen);
      const type = b.toString('latin1', e.start + 4 + idLen + 2, e.start + 4 + idLen + 6);
      if (type === 'Exif') { exifId = id; break; }
    }
    if (exifId === null) return res;
    const lv = b[iloc.start];
    let o = iloc.start + 4;
    const offSize = b[o] >> 4, lenSize = b[o] & 15, baseSize = b[o + 1] >> 4, idxSize = lv === 1 || lv === 2 ? b[o + 1] & 15 : 0;
    o += 2;
    const count = lv < 2 ? b.readUInt16BE(o) : b.readUInt32BE(o);
    o += lv < 2 ? 2 : 4;
    for (let i = 0; i < count && o < iloc.end; i++) {
      const id = lv < 2 ? b.readUInt16BE(o) : b.readUInt32BE(o);
      o += lv < 2 ? 2 : 4;
      let method = 0;
      if (lv === 1 || lv === 2) { method = b.readUInt16BE(o) & 15; o += 2; }
      o += 2; // data_reference_index
      const base = uint(b, o, baseSize); o += baseSize;
      const extents = b.readUInt16BE(o); o += 2;
      const parts = [];
      for (let k = 0; k < extents; k++) {
        o += idxSize;
        const off = uint(b, o, offSize); o += offSize;
        const len = uint(b, o, lenSize); o += lenSize;
        parts.push([base + off, len]);
      }
      if (id !== exifId) continue;
      if (method !== 0) break; // stored inside the idat box: not used by phones
      const data = Buffer.concat(parts.map(([at, len]) => b.subarray(at, len ? at + len : b.length)));
      if (data.length < 12) break;
      let t = 4 + data.readUInt32BE(0); // exif_tiff_header_offset
      if (data.toString('latin1', t, t + 6) === 'Exif\0\0') t += 6;
      const bo = data.toString('latin1', t, t + 2);
      if (bo === 'II' || bo === 'MM') res.exif = Buffer.from(data.subarray(t));
      break;
    }
  } catch (_) { /* damaged or unusual file: the picture still opens, without the extra details */ }
  return res;
}

/** The picture comes out of the decoder already upright, so the EXIF orientation is set to 1 (normal). */
function uprightExif(tiff) {
  try {
    const le = tiff.toString('latin1', 0, 2) === 'II';
    const r16 = o => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o)), r32 = o => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
    const ifd = r32(4), n = r16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (r16(e) === 0x0112) { if (le) tiff.writeUInt16LE(1, e + 8); else tiff.writeUInt16BE(1, e + 8); break; }
    }
  } catch (_) { }
  return tiff;
}

/** Puts EXIF (APP1) and the ICC profile (APP2) into a JPEG, right after its JFIF header. */
function withMetadata(jpg, { exif, icc }) {
  const segs = [];
  if (exif) {
    const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), uprightExif(Buffer.from(exif))]);
    if (body.length + 2 <= 0xffff) { const h = Buffer.from([0xff, 0xe1, 0, 0]); h.writeUInt16BE(body.length + 2, 2); segs.push(h, body); }
  }
  if (icc) {
    const CH = 65519, count = Math.ceil(icc.length / CH);
    if (count <= 255) for (let k = 0; k < count; k++) {
      const part = icc.subarray(k * CH, (k + 1) * CH);
      const body = Buffer.concat([Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([k + 1, count]), part]);
      const h = Buffer.from([0xff, 0xe2, 0, 0]); h.writeUInt16BE(body.length + 2, 2); segs.push(h, body);
    }
  }
  if (!segs.length || jpg[0] !== 0xff || jpg[1] !== 0xd8) return jpg;
  let at = 2;
  // Keep the JFIF header first; drop an ICC/EXIF segment the encoder may have written, ours replaces it.
  const rest = [];
  let o = 2;
  while (o + 4 <= jpg.length && jpg[o] === 0xff && jpg[o + 1] >= 0xe0 && jpg[o + 1] <= 0xef) {
    const len = jpg.readUInt16BE(o + 2), seg = jpg.subarray(o, o + 2 + len);
    if (jpg[o + 1] === 0xe0) { if (!rest.length) at = o + 2 + len; rest.push(null); }
    else if (!((jpg[o + 1] === 0xe1 && exif) || (jpg[o + 1] === 0xe2 && icc && seg.toString('latin1', 4, 15) === 'ICC_PROFILE'))) rest.push(seg);
    o += 2 + len;
  }
  return Buffer.concat([jpg.subarray(0, at), ...segs, ...rest.filter(Boolean), jpg.subarray(o)]);
}

// ---------------------------------------------------------------- the decoder
/**
 * makeHeic({ workerPath, encode, cacheDir }) →
 *   { toJpeg(buf) → Promise<Buffer>, fromPath(p) → Promise<Buffer>, sniff, isHeicName, metadata }
 *   encode({ w, h, bgra: Buffer }) → Buffer JPEG   (Electron's nativeImage in the app)
 */
function makeHeic({ workerPath, encode, cacheDir }) {
  const { Worker } = require('worker_threads');
  let worker = null, seq = 0;
  const jobs = new Map();
  const fail = err => { for (const j of jobs.values()) j.no(err); jobs.clear(); worker = null; };
  function getWorker() {
    if (worker) return worker;
    worker = new Worker(workerPath);
    worker.unref();
    worker.on('message', m => {
      const j = jobs.get(m.id);
      if (!j) return;
      jobs.delete(m.id);
      if (m.error) j.no(new Error(m.error)); else j.ok(m);
    });
    worker.on('error', e => fail(e));
    worker.on('exit', () => fail(new Error('HEIC decoder stopped')));
    return worker;
  }
  const decode = buf => new Promise((ok, no) => {
    const id = ++seq;
    jobs.set(id, { ok, no });
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    getWorker().postMessage({ id, buf: ab }, [ab]);
  });
  let chain = Promise.resolve(); // one at a time: a 48 MP photo needs ~200 MB while it is decoded
  async function toJpeg(buf) {
    buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    const meta = metadata(buf);
    const run = chain.then(() => decode(buf));
    chain = run.catch(() => { });
    const r = await run;
    const jpg = encode({ w: r.w, h: r.h, bgra: Buffer.from(r.buf), quality: QUALITY });
    if (!jpg || !jpg.length) throw new Error('Could not convert this HEIC file');
    return withMetadata(jpg, meta);
  }
  const mem = new Map();
  function fromPath(p) {
    let st;
    try { st = fs.statSync(p); } catch (e) { return Promise.reject(e); }
    const key = crypto.createHash('sha1').update(p + '|' + st.size + '|' + Math.round(st.mtimeMs)).digest('hex');
    if (mem.has(key)) return mem.get(key);
    const disk = cacheDir ? path.join(cacheDir, key + '.jpg') : null;
    const job = (async () => {
      if (disk) { try { return await fs.promises.readFile(disk); } catch (_) { } }
      const jpg = await toJpeg(await fs.promises.readFile(p));
      if (disk) { fs.promises.mkdir(cacheDir, { recursive: true }).then(() => fs.promises.writeFile(disk, jpg)).catch(() => { }); }
      return jpg;
    })();
    if (mem.size > 50) mem.clear();
    mem.set(key, job);
    job.catch(() => mem.delete(key));
    return job;
  }
  return { toJpeg, fromPath, sniff, isHeicName, metadata };
}

/** "IMG_0001.HEIC" → "IMG_0001.jpg" (the name the converted photo gets in Lumora). */
const jpegName = name => String(name || 'Photo').replace(HEIC_EXT, '') + '.jpg';

module.exports = { makeHeic, sniff, isHeicName, metadata, withMetadata, uprightExif, jpegName, HEIC_EXT };
