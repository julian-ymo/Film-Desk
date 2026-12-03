/* Lumora Film desktop — TIFF reading and writing (no browser can decode TIFF).
   Writer: 8- or 16-bit RGB, Deflate + horizontal predictor, optional ICC profile and EXIF-like tags (used by
   "Edit in…" and the TIFF export). Reader: 8/16-bit and 32-bit float, gray/RGB/RGBA/palette, strips or tiles,
   no compression / LZW / Deflate / PackBits, predictor 2 and 3 — enough for files saved by Photoshop,
   Affinity Photo, GIMP and Pixelmator. The first image of the file is the flattened picture. */
'use strict';
const TIFF = (() => {
  // ---------------------------------------------------------------- zlib through the browser's streams
  async function streamThrough(bytes, ctor) {
    const s = new Blob([bytes]).stream().pipeThrough(ctor);
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const deflate = b => streamThrough(b, new CompressionStream('deflate'));
  async function inflate(b) {
    try { return await streamThrough(b, new DecompressionStream('deflate')); }
    catch (e) { return streamThrough(b.subarray(2), new DecompressionStream('deflate-raw')); } // some writers skip the checksum
  }

  // ---------------------------------------------------------------- writer
  /** img: { w, h, data } — data is RGBA Uint8ClampedArray (bits 8 or 16) or RGB Uint16Array (bits 16).
      o: { bits: 8|16, icc: Uint8Array, software, description, dpi } → Promise<Uint8Array> */
  async function encode(img, o = {}) {
    const w = img.w, h = img.h, bits = o.bits === 16 ? 16 : 8, bps = bits / 8, rowBytes = w * 3 * bps;
    const src = img.data, is16 = src instanceof Uint16Array, stride = is16 ? 3 : 4;
    const rowsPer = Math.max(1, Math.min(h, Math.floor((1 << 20) / rowBytes) || 1));
    const strips = [];
    for (let y0 = 0; y0 < h; y0 += rowsPer) {
      const n = Math.min(rowsPer, h - y0), buf = new Uint8Array(n * rowBytes), dv = new DataView(buf.buffer);
      for (let r = 0; r < n; r++) {
        let si = (y0 + r) * w * stride, o8 = r * rowBytes;
        if (bits === 8) {
          let pr = 0, pg = 0, pb = 0;
          for (let x = 0; x < w; x++, si += stride) {
            const R = is16 ? src[si] >> 8 : src[si], G = is16 ? src[si + 1] >> 8 : src[si + 1], B = is16 ? src[si + 2] >> 8 : src[si + 2];
            buf[o8++] = (R - pr) & 255; buf[o8++] = (G - pg) & 255; buf[o8++] = (B - pb) & 255; pr = R; pg = G; pb = B;
          }
        } else {
          let pr = 0, pg = 0, pb = 0;
          for (let x = 0; x < w; x++, si += stride) {
            const R = is16 ? src[si] : src[si] * 257, G = is16 ? src[si + 1] : src[si + 1] * 257, B = is16 ? src[si + 2] : src[si + 2] * 257;
            dv.setUint16(o8, (R - pr) & 65535, true); dv.setUint16(o8 + 2, (G - pg) & 65535, true); dv.setUint16(o8 + 4, (B - pb) & 65535, true);
            o8 += 6; pr = R; pg = G; pb = B;
          }
        }
      }
      strips.push(await deflate(buf));
    }
    const enc = new TextEncoder();
    const ascii = s => { const b = enc.encode(String(s).replace(/[^\x20-\x7e]/g, '?') + '\0'); return b; };
    // Tags: [tag, type, count, valueBytes | number]
    const SHORT = 3, LONG = 4, RATIONAL = 5, ASCII = 2, UNDEF = 7;
    const tags = [];
    const u16s = a => { const b = new Uint8Array(a.length * 2), d = new DataView(b.buffer); a.forEach((v, i) => d.setUint16(i * 2, v, true)); return b; };
    const u32s = a => { const b = new Uint8Array(a.length * 4), d = new DataView(b.buffer); a.forEach((v, i) => d.setUint32(i * 4, v, true)); return b; };
    const dpi = o.dpi || 300;
    tags.push([256, LONG, 1, u32s([w])], [257, LONG, 1, u32s([h])], [258, SHORT, 3, u16s([bits, bits, bits])], [259, SHORT, 1, u16s([8])],
      [262, SHORT, 1, u16s([2])]);
    if (o.description) { const b = ascii(o.description); tags.push([270, ASCII, b.length, b]); }
    tags.push([273, LONG, strips.length, null], [274, SHORT, 1, u16s([1])], [277, SHORT, 1, u16s([3])], [278, LONG, 1, u32s([rowsPer])],
      [279, LONG, strips.length, u32s(strips.map(s => s.length))], [282, RATIONAL, 1, u32s([dpi, 1])], [283, RATIONAL, 1, u32s([dpi, 1])],
      [284, SHORT, 1, u16s([1])], [296, SHORT, 1, u16s([2])]);
    { const b = ascii(o.software || 'Lumora Film'); tags.push([305, ASCII, b.length, b]); }
    tags.push([317, SHORT, 1, u16s([2])], [339, SHORT, 3, u16s([1, 1, 1])]);
    if (o.icc && o.icc.length) tags.push([34675, UNDEF, o.icc.length, o.icc]);
    tags.sort((a, b) => a[0] - b[0]);
    // Layout: header (8) · IFD · out-of-line values · strips.
    const ifdSize = 2 + tags.length * 12 + 4;
    let off = 8 + ifdSize;
    const extra = [];
    const pad = n => n + (n & 1);
    const stripsTag = tags.find(t => t[0] === 273);
    const valuesOff = new Map();
    for (const t of tags) if (t !== stripsTag && t[3].length > 4) { valuesOff.set(t, off); extra.push([off, t[3]]); off = pad(off + t[3].length); }
    let stripOffsetsAt = 0;
    if (strips.length > 1) { stripOffsetsAt = off; off = pad(off + strips.length * 4); }
    const stripOffs = [];
    for (const s of strips) { stripOffs.push(off); off = pad(off + s.length); }
    stripsTag[3] = u32s(stripOffs);
    if (strips.length > 1) { valuesOff.set(stripsTag, stripOffsetsAt); extra.push([stripOffsetsAt, stripsTag[3]]); }
    if (off > 0xFFFFFFF0) throw new Error('The picture is too big for a TIFF file');
    const out = new Uint8Array(off), dv = new DataView(out.buffer);
    out[0] = 0x49; out[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
    dv.setUint16(8, tags.length, true);
    tags.forEach((t, i) => {
      const p = 10 + i * 12;
      dv.setUint16(p, t[0], true); dv.setUint16(p + 2, t[1], true); dv.setUint32(p + 4, t[2], true);
      if (valuesOff.has(t)) dv.setUint32(p + 8, valuesOff.get(t), true); else out.set(t[3], p + 8);
    });
    dv.setUint32(10 + tags.length * 12, 0, true);
    for (const [o2, b] of extra) out.set(b, o2);
    strips.forEach((s, i) => out.set(s, stripOffs[i]));
    return out;
  }

  // ---------------------------------------------------------------- reader
  const isTiff = b => b.length >= 8 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 42));
  function lzw(input, expected) {
    const out = new Uint8Array(expected); let op = 0;
    let dict = [], bitPos = 0, codeLen = 9, prev = null;
    const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = dict[257] = null; codeLen = 9; };
    const read = () => {
      let v = 0;
      for (let i = 0; i < codeLen; i++) { const byte = input[(bitPos + i) >> 3]; v = (v << 1) | ((byte >> (7 - ((bitPos + i) & 7))) & 1); }
      bitPos += codeLen; return v;
    };
    reset();
    while ((bitPos + codeLen) <= input.length * 8 && op < expected) {
      const code = read();
      if (code === 257) break;
      if (code === 256) { reset(); prev = null; continue; }
      let entry;
      if (code < dict.length && dict[code]) entry = dict[code];
      else if (prev) entry = prev.concat(prev[0]);
      else break;
      for (let i = 0; i < entry.length && op < expected; i++) out[op++] = entry[i];
      if (prev) dict.push(prev.concat(entry[0]));
      prev = entry;
      const n = dict.length + 1; // early change
      codeLen = n >= 2048 ? 12 : n >= 1024 ? 11 : n >= 512 ? 10 : 9;
    }
    return out;
  }
  function packbits(input, expected) {
    const out = new Uint8Array(expected); let ip = 0, op = 0;
    while (ip < input.length && op < expected) {
      const n = (input[ip++] << 24) >> 24;
      if (n >= 0) { for (let i = 0; i <= n && op < expected; i++) out[op++] = input[ip++]; }
      else if (n !== -128) { const v = input[ip++]; for (let i = 0; i < 1 - n && op < expected; i++) out[op++] = v; }
    }
    return out;
  }

  /** bytes (Uint8Array) → { w, h, data: RGBA Uint8ClampedArray, orientation }. */
  async function decode(bytes) {
    if (!isTiff(bytes)) throw new Error('Not a TIFF file');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), le = bytes[0] === 0x49;
    const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
    const ifd = u32(4), n = u16(ifd), T = {};
    const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
    for (let i = 0; i < n; i++) {
      const p = ifd + 2 + i * 12, tag = u16(p), type = u16(p + 2), count = u32(p + 4), sz = (SIZE[type] || 1) * count;
      const at = sz <= 4 ? p + 8 : u32(p + 8), vals = [];
      if (type === 3 || type === 8) for (let k = 0; k < count; k++) vals.push(u16(at + k * 2));
      else if (type === 4 || type === 9 || type === 13 || type === 16) for (let k = 0; k < count; k++) vals.push(u32(at + k * 4));
      else if (type === 1 || type === 7 || type === 6) for (let k = 0; k < Math.min(count, 4); k++) vals.push(bytes[at + k]);
      T[tag] = vals;
    }
    const g = (t, d) => (T[t] && T[t].length ? T[t][0] : d);
    const w = g(256), h = g(257), spp = g(277, 1), bits = (T[258] || [1])[0], comp = g(259, 1), photo = g(262, 2), planar = g(284, 1), pred = g(317, 1), fmt = g(339, 1);
    if (!w || !h) throw new Error('This TIFF has no picture size');
    if (![8, 16, 32].includes(bits) || (bits === 32 && fmt !== 3)) throw new Error('This TIFF uses ' + bits + '-bit samples, which Lumora cannot read');
    if (![0, 1, 2, 3].includes(photo)) throw new Error(photo === 5 ? 'CMYK TIFF files are not supported — save as RGB' : 'This TIFF colour type is not supported');
    if (![1, 5, 8, 32946, 32773].includes(comp)) throw new Error('This TIFF compression is not supported — save with LZW, ZIP or no compression');
    const bps = bits / 8, tiled = !!T[322];
    const tw = tiled ? g(322) : w, th = tiled ? g(323) : g(278, h);
    const offs = tiled ? T[324] : T[273], counts = tiled ? T[325] : T[279];
    const chunkSpp = planar === 2 ? 1 : spp;
    const plane = new Uint8Array(w * h * spp * bps); // decoded samples, chunky, file byte order
    const across = Math.ceil(w / tw), down = Math.ceil(h / th), perPlane = tiled ? across * down : down;
    for (let c = 0; c < offs.length; c++) {
      const pl = planar === 2 ? Math.floor(c / perPlane) : 0, idx = c % perPlane;
      const tx = tiled ? (idx % across) * tw : 0, ty = tiled ? Math.floor(idx / across) * th : idx * th;
      const cw = tiled ? tw : w, chh = tiled ? th : Math.min(th, h - ty), rowB = cw * chunkSpp * bps, expected = rowB * chh;
      let data = bytes.subarray(offs[c], offs[c] + counts[c]);
      if (comp === 5) data = lzw(data, expected);
      else if (comp === 8 || comp === 32946) data = await inflate(data);
      else if (comp === 32773) data = packbits(data, expected);
      if (pred === 2) {
        const d2 = new DataView(data.buffer, data.byteOffset, data.byteLength);
        for (let r = 0; r < chh; r++) for (let x = chunkSpp; x < cw * chunkSpp; x++) {
          const i = r * rowB + x * bps, j = i - chunkSpp * bps;
          if (i + bps > data.length) break;
          if (bps === 1) data[i] = (data[i] + data[j]) & 255;
          else if (bps === 2) d2.setUint16(i, (d2.getUint16(i, le) + d2.getUint16(j, le)) & 65535, le);
        }
      } else if (pred === 3 && bps === 4) {
        // Floating-point predictor: byte-wise differencing, then the bytes of each value are stored by significance.
        const tmp = new Uint8Array(rowB);
        for (let r = 0; r < chh; r++) {
          const row = data.subarray(r * rowB, (r + 1) * rowB);
          for (let i = chunkSpp; i < rowB; i++) row[i] = (row[i] + row[i - chunkSpp]) & 255;
          const nv = cw * chunkSpp;
          for (let k = 0; k < nv; k++) for (let b = 0; b < 4; b++) tmp[k * 4 + (le ? 3 - b : b)] = row[b * nv + k];
          row.set(tmp);
        }
      }
      for (let r = 0; r < chh; r++) {
        const y = ty + r; if (y >= h) break;
        for (let x = 0; x < cw; x++) {
          const X = tx + x; if (X >= w) break;
          const si = r * rowB + x * chunkSpp * bps;
          if (planar === 2) plane.set(data.subarray(si, si + bps), ((y * w + X) * spp + pl) * bps);
          else plane.set(data.subarray(si, si + spp * bps), (y * w + X) * spp * bps);
        }
      }
    }
    // To 8-bit RGBA.
    const pdv = new DataView(plane.buffer), out = new Uint8ClampedArray(w * h * 4);
    const sample = i => bps === 1 ? plane[i] : bps === 2 ? pdv.getUint16(i * 2, le) / 257 : pdv.getFloat32(i * 4, le) * 255;
    const map = T[320];
    const hasAlpha = spp >= 4 && photo === 2 || spp >= 2 && photo < 2;
    for (let p = 0, q = 0; p < w * h; p++, q += 4) {
      const s0 = p * spp;
      if (photo === 3 && map) { const v = plane[s0] | 0, nC = map.length / 3; out[q] = map[v] >> 8; out[q + 1] = map[nC + v] >> 8; out[q + 2] = map[2 * nC + v] >> 8; out[q + 3] = 255; continue; }
      if (photo < 2) { let v = sample(s0); if (photo === 0) v = 255 - v; out[q] = out[q + 1] = out[q + 2] = v; out[q + 3] = hasAlpha ? sample(s0 + 1) : 255; continue; }
      out[q] = sample(s0); out[q + 1] = sample(s0 + 1); out[q + 2] = sample(s0 + 2); out[q + 3] = hasAlpha ? sample(s0 + 3) : 255;
    }
    if (hasAlpha) for (let q = 0; q < out.length; q += 4) if (out[q + 3] < 255) { // flatten over white, like the other apps' previews
      const a = out[q + 3] / 255; out[q] = out[q] * a + 255 * (1 - a); out[q + 1] = out[q + 1] * a + 255 * (1 - a); out[q + 2] = out[q + 2] * a + 255 * (1 - a); out[q + 3] = 255;
    }
    return { w, h, data: out, orientation: g(274, 1) };
  }

  /** A canvas with the TIFF's picture, turned upright. */
  async function toCanvas(bytes) {
    const im = await decode(bytes), o = im.orientation;
    const c0 = document.createElement('canvas'); c0.width = im.w; c0.height = im.h;
    c0.getContext('2d').putImageData(new ImageData(im.data, im.w, im.h), 0, 0);
    if (![3, 6, 8].includes(o)) return c0;
    const c = document.createElement('canvas'), turn = o !== 3;
    c.width = turn ? im.h : im.w; c.height = turn ? im.w : im.h;
    const x = c.getContext('2d');
    if (o === 3) { x.translate(c.width, c.height); x.rotate(Math.PI); }
    else if (o === 6) { x.translate(c.width, 0); x.rotate(Math.PI / 2); }
    else { x.translate(0, c.height); x.rotate(-Math.PI / 2); }
    x.drawImage(c0, 0, 0); c0.width = c0.height = 0;
    return c;
  }
  return { encode, decode, toCanvas, isTiff };
})();

// Every decode of a photo goes through bitmapOf (app-core): TIFFs get our reader.
const tiffOrigBitmapOf = bitmapOf;
bitmapOf = async function (blob) {
  if (blob && (/\.tiff?$/i.test(blob.name || '') || /tiff/i.test(blob.type || ''))) {
    const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
    if (TIFF.isTiff(head)) return TIFF.toCanvas(new Uint8Array(await blob.arrayBuffer()));
  }
  return tiffOrigBitmapOf(blob);
};
