/* Lumora Film desktop — output colour spaces: sRGB, Display P3 and Adobe RGB (1998).
   Builds small ICC v2 matrix/TRC profiles, converts finished 16-bit pictures from the working space into the
   chosen output space, and embeds the profile in JPEG (APP2), PNG (iCCP) and TIFF files. */
'use strict';
const DESK_CS = [['srgb', 'sRGB'], ['p3', 'Display P3'], ['adobe', 'Adobe RGB']];
const deskColor = (() => {
  // ---------------------------------------------------------------- matrices (D65, linear RGB → XYZ)
  const TO_XYZ = {
    srgb: [0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.0721750, 0.0193339, 0.1191920, 0.9503041],
    p3: [0.4865709, 0.2656677, 0.1982173, 0.2289746, 0.6917385, 0.0792869, 0.0000000, 0.0451134, 1.0439444],
    adobe: [0.5767309, 0.1855540, 0.1881852, 0.2973769, 0.6273491, 0.0752741, 0.0270343, 0.0706872, 0.9911085],
    rec2020: [0.6369580, 0.1446169, 0.1688810, 0.2627002, 0.6779981, 0.0593017, 0.0000000, 0.0280727, 1.0609851],
  };
  const mul = (a, b) => { const r = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]; return r; };
  const inv = m => {
    const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
  };
  const matrix = (from, to) => mul(inv(TO_XYZ[to]), TO_XYZ[from]);
  // ---------------------------------------------------------------- transfer curves
  const srgbDec = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const srgbEnc = v => v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  const ADOBE_G = 563 / 256;
  const enc = { srgb: srgbEnc, p3: srgbEnc, adobe: v => Math.pow(v, 1 / ADOBE_G), rec2020: srgbEnc };
  const dec = { srgb: srgbDec, p3: srgbDec, adobe: v => Math.pow(v, ADOBE_G), rec2020: srgbDec };

  /** Converts an RGB16 picture { w, h, data: Uint16Array } in place from [from] to [to]. */
  function convert16(img, to, from = 'srgb') {
    if (to === from) return img;
    const M = matrix(from, to), d = img.data;
    const decL = new Float32Array(65536), de = dec[from];
    for (let i = 0; i < 65536; i++) decL[i] = de(i / 65535);
    const N = 16384, encL = new Uint16Array(N + 1), en = enc[to];
    for (let i = 0; i <= N; i++) encL[i] = Math.round(en(i / N) * 65535);
    const out = v => { if (!(v > 0)) return 0; if (v >= 1) return 65535; const x = v * N, k = x | 0, t = x - k; return Math.round(encL[k] + (encL[k + 1] - encL[k]) * t); };
    for (let i = 0; i < d.length; i += 3) {
      const r = decL[d[i]], g = decL[d[i + 1]], b = decL[d[i + 2]];
      d[i] = out(M[0] * r + M[1] * g + M[2] * b); d[i + 1] = out(M[3] * r + M[4] * g + M[5] * b); d[i + 2] = out(M[6] * r + M[7] * g + M[8] * b);
    }
    return img;
  }

  // ---------------------------------------------------------------- ICC v2 profiles
  // Primaries adapted to D50 (Bradford), as in the published profiles.
  const D50_PRIM = {
    srgb: [[0.4360747, 0.2225045, 0.0139322], [0.3850649, 0.7168786, 0.0971045], [0.1430804, 0.0606169, 0.7141733]],
    p3: [[0.515121, 0.241196, -0.001053], [0.291977, 0.692245, 0.041885], [0.157104, 0.066574, 0.784073]],
    adobe: [[0.6097559, 0.3111242, 0.0194811], [0.2052401, 0.6256560, 0.0608902], [0.1492240, 0.0632197, 0.7448387]],
  };
  const NAMES = { srgb: 'sRGB IEC61966-2.1 (Lumora Film)', p3: 'Display P3 (Lumora Film)', adobe: 'Adobe RGB (1998) compatible (Lumora Film)' };
  const cache = {};
  function icc(cs) {
    if (!D50_PRIM[cs]) return null;
    if (cache[cs]) return cache[cs];
    const tags = [];
    const s15 = v => { const b = new DataView(new ArrayBuffer(4)); b.setInt32(0, Math.round(v * 65536)); return new Uint8Array(b.buffer); };
    const cat = parts => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let k = 0; parts.forEach(p => { o.set(p, k); k += p.length; }); return o; };
    const sig = s => new TextEncoder().encode(s);
    const u32 = v => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v); return new Uint8Array(b.buffer); };
    const u16 = v => { const b = new DataView(new ArrayBuffer(2)); b.setUint16(0, v); return new Uint8Array(b.buffer); };
    const xyz = (x, y, z) => cat([sig('XYZ '), u32(0), s15(x), s15(y), s15(z)]);
    const desc = t => { const a = sig(t + '\0'); return cat([sig('desc'), u32(0), u32(a.length), a, u32(0), u32(0), u16(0), new Uint8Array(1), new Uint8Array(67)]); };
    const text = t => cat([sig('text'), u32(0), sig(t + '\0')]);
    let trc;
    if (cs === 'adobe') trc = cat([sig('curv'), u32(0), u32(1), u16(563)]);
    else { const n = 1024, parts = [sig('curv'), u32(0), u32(n)]; for (let i = 0; i < n; i++) parts.push(u16(Math.round(srgbDec(i / (n - 1)) * 65535))); trc = cat(parts); }
    const P = D50_PRIM[cs];
    tags.push(['desc', desc(NAMES[cs])], ['cprt', text('No copyright, use freely')], ['wtpt', xyz(0.9642, 1, 0.8249)],
      ['rXYZ', xyz(...P[0])], ['gXYZ', xyz(...P[1])], ['bXYZ', xyz(...P[2])], ['rTRC', trc], ['gTRC', trc], ['bTRC', trc]);
    // Layout (shared TRC data).
    let off = 128 + 4 + tags.length * 12;
    const table = [], placed = new Map();
    for (const [name, data] of tags) {
      if (!placed.has(data)) { placed.set(data, off); off += data.length; off += (4 - off % 4) % 4; }
      table.push([name, placed.get(data), data.length]);
    }
    const size = off, out = new Uint8Array(size), dv = new DataView(out.buffer);
    dv.setUint32(0, size); out.set(sig('lcms'), 4); dv.setUint32(8, 0x02100000); out.set(sig('mntrRGB XYZ '), 12);
    dv.setUint16(24, 2026); dv.setUint16(26, 1); dv.setUint16(28, 1);
    out.set(sig('acsp'), 36); out.set(sig('APPL'), 40); dv.setUint32(64, 0);
    dv.setInt32(68, Math.round(0.9642 * 65536)); dv.setInt32(72, 65536); dv.setInt32(76, Math.round(0.8249 * 65536));
    out.set(sig('lumo'), 80);
    dv.setUint32(128, table.length);
    table.forEach(([n, o, l], i) => { out.set(sig(n), 132 + i * 12); dv.setUint32(136 + i * 12, o); dv.setUint32(140 + i * 12, l); });
    for (const [data, o] of placed) out.set(data, o);
    return (cache[cs] = out);
  }

  // ---------------------------------------------------------------- embedding
  /** JPEG: ICC in APP2 "ICC_PROFILE" segments right after SOI (and after APP0/APP1 if present). */
  function jpegWithIcc(bytes, prof) {
    const MAX = 65519, n = Math.ceil(prof.length / MAX), segs = [];
    for (let i = 0; i < n; i++) {
      const part = prof.subarray(i * MAX, (i + 1) * MAX), seg = new Uint8Array(4 + 14 + part.length);
      seg[0] = 0xFF; seg[1] = 0xE2; seg[2] = (seg.length - 2) >> 8; seg[3] = (seg.length - 2) & 255;
      seg.set(new TextEncoder().encode('ICC_PROFILE\0'), 4); seg[16] = i + 1; seg[17] = n; seg.set(part, 18);
      segs.push(seg);
    }
    // Drop any profile the encoder put in (the browser tags its JPEGs as sRGB), keep APP0/APP1 first.
    const head = [bytes.subarray(0, 2)], rest = [];
    let p = 2;
    const isIcc = q => bytes[q + 1] === 0xE2 && String.fromCharCode(...bytes.subarray(q + 4, q + 15)) === 'ICC_PROFILE';
    while (p + 4 < bytes.length && bytes[p] === 0xFF && bytes[p + 1] !== 0xDA && bytes[p + 1] >= 0xE0 && bytes[p + 1] <= 0xEF) {
      const end = p + 2 + ((bytes[p + 2] << 8) | bytes[p + 3]);
      if (!isIcc(p)) (bytes[p + 1] <= 0xE1 ? head : rest).push(bytes.subarray(p, end));
      p = end;
    }
    const parts = head.concat(segs, rest, [bytes.subarray(p)]);
    const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let k = 0; parts.forEach(x => { out.set(x, k); k += x.length; });
    return out;
  }
  const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  /** PNG: an iCCP chunk after IHDR (any sRGB / gAMA chunk is dropped). */
  async function pngWithIcc(bytes, prof, name) {
    const z = new Uint8Array(await new Response(new Blob([prof]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const nm = new TextEncoder().encode((name || 'ICC').slice(0, 79));
    const body = new Uint8Array(4 + nm.length + 2 + z.length);
    body.set(new TextEncoder().encode('iCCP')); body.set(nm, 4); body[4 + nm.length] = 0; body[5 + nm.length] = 0; body.set(z, 6 + nm.length);
    const chunk = new Uint8Array(8 + body.length + 4 - 4), dv = new DataView(chunk.buffer);
    dv.setUint32(0, body.length - 4); chunk.set(body, 4); dv.setUint32(4 + body.length, crc32(body));
    const parts = [bytes.subarray(0, 8)];
    let p = 8;
    while (p + 8 <= bytes.length) {
      const len = new DataView(bytes.buffer, bytes.byteOffset + p).getUint32(0), type = String.fromCharCode(...bytes.subarray(p + 4, p + 8)), end = p + 12 + len;
      if (type !== 'sRGB' && type !== 'gAMA' && type !== 'iCCP') parts.push(bytes.subarray(p, end));
      if (type === 'IHDR') parts.push(chunk);
      p = end;
    }
    const total = parts.reduce((a, x) => a + x.length, 0), out = new Uint8Array(total); let k = 0; parts.forEach(x => { out.set(x, k); k += x.length; });
    return out;
  }
  return { convert16, icc, jpegWithIcc, pngWithIcc, matrix, TO_XYZ, enc, dec };
})();
/** For "Edit in": the profile of the chosen colour space. */
function deskIccProfile(cs) { return deskColor.icc(cs || 'srgb'); }
