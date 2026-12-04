/* Lumora Film desktop — fast grid thumbnails for photos on a memory card, drive or folder.
   Reads only the bytes it needs (a RAW file's own preview, not the whole 50 MB), shrinks it once,
   and keeps the small JPEG in memory and on disk so a card opens instantly the next time. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const THUMB = 480;                 // longest side of a grid thumbnail
const HEAD = 8 * 1024 * 1024;      // RAW previews almost always sit in the first few MB

/** End (exclusive) of the JPEG starting at [s], walking its segments so a thumbnail nested
 *  inside its EXIF block doesn't cut it short; -1 if it isn't a complete JPEG. */
function jpegEnd(buf, s) {
  let p = s + 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xFF) return -1;
    const m = buf[p + 1];
    if (m === 0xFF) { p++; continue; }                    // fill byte
    if (m === 0xD9) return p + 2;
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
    const len = buf.readUInt16BE(p + 2);
    if (len < 2) return -1;
    p += 2 + len;
    if (m === 0xDA) {                                     // scan data: the first real EOI ends it
      for (; p + 1 < buf.length; p++) {
        if (buf[p] !== 0xFF) continue;
        const n = buf[p + 1];
        if (n === 0x00 || (n >= 0xD0 && n <= 0xD7) || n === 0xFF) continue;
        if (n === 0xD9) return p + 2;
        break;                                            // another scan (progressive) or table
      }
    }
  }
  return -1;
}

/** The biggest complete JPEG inside [buf] (a RAW file's camera preview), or null. */
function biggestJpeg(buf) {
  if (buf.length > 100 && buf.toString('latin1', 0, 15) === 'FUJIFILMCCD-RAW') {
    const off = buf.readUInt32BE(84), len = buf.readUInt32BE(88);
    if (off > 0 && len > 0 && off + len <= buf.length) return buf.subarray(off, off + len);
  }
  let best = null, pos = 0;
  for (let n = 0; n < 200; n++) {
    const s = buf.indexOf(Buffer.from([0xFF, 0xD8, 0xFF]), pos);
    if (s < 0) break;
    const e = jpegEnd(buf, s);
    if (e > s && (!best || e - s > best.length)) best = buf.subarray(s, e);
    pos = e > s ? e : s + 3;
  }
  return best && best.length > 4096 ? best : null;
}

/** EXIF orientation (1–8) from a TIFF block starting at [t], or 0. */
function tiffOrientation(buf, t) {
  try {
    const le = buf[t] === 0x49;
    const r16 = o => le ? buf.readUInt16LE(o) : buf.readUInt16BE(o), r32 = o => le ? buf.readUInt32LE(o) : buf.readUInt32BE(o);
    const ifd = t + r32(t + 4), n = r16(ifd);
    for (let i = 0; i < n && i < 400; i++) {
      const e = ifd + 2 + i * 12;
      if (r16(e) === 0x0112) { const v = r16(e + 8); return v >= 1 && v <= 8 ? v : 0; }
    }
  } catch (e) { }
  return 0;
}
/** Orientation stored in a JPEG's own EXIF block, or 0. */
function jpegOrientation(jpg) {
  let p = 2;
  while (p + 4 <= jpg.length && jpg[p] === 0xFF) {
    const m = jpg[p + 1], len = jpg.readUInt16BE(p + 2);
    if (m === 0xDA || m === 0xD9) break;
    if (m === 0xE1 && jpg.toString('latin1', p + 4, p + 10) === 'Exif\0\0') return tiffOrientation(jpg, p + 10);
    p += 2 + len;
  }
  return 0;
}
/** Orientation in a TIFF-based RAW's header (ARW, NEF, CR2, DNG, ORF, RW2, PEF…), or 0. */
function rawOrientation(head) {
  const sig = head.toString('latin1', 0, 4);
  if (sig === 'II*\0' || sig === 'MM\0*' || sig === 'IIRO' || sig === 'IIRS' || sig === 'IIU\0') return tiffOrientation(head, 0);
  return 0;
}
/** Puts a tiny EXIF block with [o] into a JPEG so the grid shows it the right way up. */
function withOrientation(jpg, o) {
  if (!jpg || !(o >= 2 && o <= 8)) return jpg;
  const d = Buffer.alloc(32);
  d.write('Exif\0\0', 0, 'latin1'); d.write('MM\0*', 6, 'latin1');
  d.writeUInt32BE(8, 10); d.writeUInt16BE(1, 14);
  d.writeUInt16BE(0x0112, 16); d.writeUInt16BE(3, 18); d.writeUInt32BE(1, 20); d.writeUInt16BE(o, 24);
  const seg = Buffer.concat([Buffer.from([0xFF, 0xE1, 0, 34]), d]);
  return Buffer.concat([jpg.subarray(0, 2), seg, jpg.subarray(2)]);
}

async function readRange(file, start, len) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const b = Buffer.alloc(len);
    const { bytesRead } = await fh.read(b, 0, len, start);
    return b.subarray(0, bytesRead);
  } finally { await fh.close(); }
}

/** A RAW file's embedded preview, reading as little of the file as possible. */
async function rawPreview(file, size) {
  const head = await readRange(file, 0, Math.min(size, HEAD));
  const pick = jpg => jpg ? { jpg, orient: jpegOrientation(jpg) || rawOrientation(head) } : null;
  if (head.toString('latin1', 0, 15) === 'FUJIFILMCCD-RAW') {
    const off = head.readUInt32BE(84), len = head.readUInt32BE(88);
    if (off > 0 && len > 0 && off + len <= size) return pick(off + len <= head.length ? head.subarray(off, off + len) : await readRange(file, off, len));
  }
  let jpg = biggestJpeg(head);
  if ((!jpg || jpg.length < 200 * 1024) && size > head.length) {
    const all = await fs.promises.readFile(file);
    const big = biggestJpeg(all);
    if (big && (!jpg || big.length > jpg.length)) jpg = big;
  }
  return pick(jpg);
}

/** Runs at most [n] jobs at once (memory cards are slow with many reads at the same time). */
function limiter(n) {
  let active = 0;
  const q = [];
  const next = () => {
    if (active >= n || !q.length) return;
    active++;
    const job = q.pop(); // newest first: what the user just scrolled to
    job.fn().then(job.res, job.rej).finally(() => { active--; next(); });
  };
  return fn => new Promise((res, rej) => { q.push({ fn, res, rej }); next(); });
}

/**
 * makeThumbs({ cacheDir, image }) → { get(f), forget() }
 *   image.fromPath(path, size) → Promise<Buffer|null>  (OS thumbnail, optional)
 *   image.shrink(buf, size)    → Promise<Buffer|null>  (decode + resize to a JPEG, off the main thread)
 *   image.heic(path)           → Promise<Buffer>       (HEIC/HEIF converted to a JPEG, optional)
 *   f = { path, size, mtime, raw }
 */
function makeThumbs({ cacheDir, image }) {
  const mem = new Map();           // key -> Promise<Buffer|null>
  const run = limiter(3);
  try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (e) { }
  const keyOf = f => crypto.createHash('sha1').update(f.path + '|' + f.size + '|' + Math.round(f.mtime || 0)).digest('hex');

  async function build(f, key) {
    const disk = path.join(cacheDir, key + '.jpg');
    try { return await fs.promises.readFile(disk); } catch (e) { }
    let out = null;
    if (f.raw) {
      try {
        const pv = await rawPreview(f.path, f.size);
        if (pv) { const small = await image.shrink(pv.jpg, THUMB); out = small ? withOrientation(small, pv.orient) : null; }
      } catch (e) { }
      if (!out && image.fromPath) out = await image.fromPath(f.path, THUMB).catch(() => null);
    } else {
      if (image.fromPath) out = await image.fromPath(f.path, THUMB).catch(() => null);
      if (!out && image.heic && /\.(heic|heif|hif)$/i.test(f.path)) {
        try { const full = await image.heic(f.path); const small = full && await image.shrink(full, THUMB); if (small) out = small; } catch (e) { }
      }
      if (!out && /\.(jpe?g|png|webp)$/i.test(f.path)) {
        try { const b = await fs.promises.readFile(f.path); const small = await image.shrink(b, THUMB); if (small) out = withOrientation(small, jpegOrientation(b)); } catch (e) { }
      }
    }
    if (out) fs.promises.writeFile(disk, out).catch(() => { });
    return out;
  }
  return {
    get(f) {
      const key = keyOf(f);
      if (!mem.has(key)) {
        if (mem.size > 3000) mem.clear();
        const p = run(() => build(f, key));
        mem.set(key, p);
        p.then(b => { if (!b) mem.delete(key); }, () => mem.delete(key));
      }
      return mem.get(key);
    },
  };
}

module.exports = { makeThumbs, biggestJpeg, jpegEnd, rawPreview, jpegOrientation, rawOrientation, withOrientation, THUMB };
