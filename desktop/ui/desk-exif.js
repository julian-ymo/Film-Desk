/* Lumora Film desktop — camera details (EXIF) from Canon CR3 files.
   The web engine's F.readExif reads JPEG, Fujifilm RAF and TIFF-based RAWs (DNG, NEF, CR2, ARW, ORF, PEF, RW2).
   Canon's CR3 is an ISO media file instead: its camera block (CMT1, with Make/Model) and exposure block (CMT2)
   are small TIFFs inside the moov › uuid box. This wraps F.readExif so CR3 gives the same result shape
   ({ ifd0, exif, gps }) — the border, metadata panel and Library filters then work for Canon mirrorless too.
   Panasonic RW2 keeps its ISO in its own tag (0x0017 in the first IFD) instead of the EXIF one: copied across.
   Loaded right after files.js (before app-core.js names it F), so it works on the engine's FDF object. */
'use strict';
(function () {
  const X = typeof FDF !== 'undefined' ? FDF : (typeof F !== 'undefined' ? F : null);
  if (!X || !X.readExif) return;
  const base = X.readExif;
  const CANON_UUID = '85c0b687820f11e08111f4ce462b6a48';
  const IFD0_TAGS = [0x010F, 0x0110, 0x0132];
  const EXIF_TAGS = [0x829A, 0x829D, 0x8827, 0x9003, 0x9004, 0x920A, 0xA405, 0xA433, 0xA434, 0x9201, 0x9202, 0x9204, 0x9207, 0x9209];

  function boxes(v, start, end) {
    const out = [];
    let o = start;
    while (o + 8 <= end) {
      let size = v.getUint32(o), hdr = 8;
      const type = String.fromCharCode(v.getUint8(o + 4), v.getUint8(o + 5), v.getUint8(o + 6), v.getUint8(o + 7));
      if (size === 1) { size = Number(v.getBigUint64(o + 8)); hdr = 16; } else if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      out.push({ type, start: o + hdr, end: o + size });
      o += size;
    }
    return out;
  }
  /** One IFD of a TIFF block at [t0] → { tag: { type, val } } (values as the web engine keeps them). */
  function ifd(v, t0, len, which) {
    const le = v.getUint16(t0) === 0x4949;
    const u16 = o => v.getUint16(t0 + o, le), u32 = o => v.getUint32(t0 + o, le);
    const out = {}, off = u32(4), n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4);
      if (!which.includes(tag)) continue;
      const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8][type] || 1, total = size * count;
      const vo = total <= 4 ? e + 8 : u32(e + 8);
      if (vo + total > len) continue;
      let val;
      if (type === 2) { let s = ''; for (let k = 0; k < count; k++) { const c = v.getUint8(t0 + vo + k); if (!c) break; s += String.fromCharCode(c); } val = s.trim(); }
      else if (type === 3) val = count === 1 ? u16(vo) : Array.from({ length: count }, (_, k) => u16(vo + k * 2));
      else if (type === 4) val = count === 1 ? u32(vo) : Array.from({ length: count }, (_, k) => u32(vo + k * 4));
      else if (type === 5 || type === 10) val = Array.from({ length: count }, (_, k) => [u32(vo + k * 8), u32(vo + k * 8 + 4)]);
      else continue;
      out[tag] = { type, val };
    }
    return out;
  }
  function cr3(buf) {
    const v = new DataView(buf);
    const top = boxes(v, 0, v.byteLength);
    if (!top.length || top[0].type !== 'ftyp') return undefined;
    const brand = String.fromCharCode(v.getUint8(8), v.getUint8(9), v.getUint8(10), v.getUint8(11));
    if (brand !== 'crx ') return undefined;
    const moov = top.find(b => b.type === 'moov');
    if (!moov) return null;
    for (const u of boxes(v, moov.start, moov.end)) {
      if (u.type !== 'uuid') continue;
      let id = '';
      for (let k = 0; k < 16; k++) id += v.getUint8(u.start + k).toString(16).padStart(2, '0');
      if (id !== CANON_UUID) continue;
      const inner = boxes(v, u.start + 16, u.end);
      const c1 = inner.find(b => b.type === 'CMT1'), c2 = inner.find(b => b.type === 'CMT2');
      const res = { ifd0: {}, exif: {}, gps: {} };
      try { if (c1) res.ifd0 = ifd(v, c1.start, c1.end - c1.start, IFD0_TAGS); } catch (_) { }
      try { if (c2) res.exif = ifd(v, c2.start, c2.end - c2.start, EXIF_TAGS); } catch (_) { }
      return res;
    }
    return null;
  }
  /** Panasonic RW2 ("IIU\0"): ISO from tag 0x0017 when the EXIF ISO is missing. */
  function rw2Iso(buf, res) {
    const v = new DataView(buf);
    if (v.byteLength < 16 || v.getUint32(0) !== 0x49495500) return res;
    if (res && res.exif && res.exif[0x8827]) return res;
    try {
      const t = ifd(v, 0, v.byteLength, [0x0017]);
      if (t[0x0017]) { res = res || { ifd0: {}, exif: {}, gps: {} }; res.exif = res.exif || {}; res.exif[0x8827] = { type: 3, val: t[0x0017].val }; }
    } catch (_) { }
    return res;
  }
  // ---------------------------------------------------------------- Fujifilm camera settings (film simulation)
  // The film simulation the photo was taken with, from Fujifilm's maker notes (in the RAF's embedded JPEG, or a JPG):
  // tag 0x1401 FilmMode for colour films, tag 0x1003 Saturation for the black-and-white ones (Acros, Monochrome, Sepia).
  // → index into M.FILM_SIMS, or null when the file is not a Fujifilm one / has no film simulation.
  const FILM_MODE = { 0x000: 0, 0x100: 0, 0x110: 0, 0x120: 2, 0x130: 0, 0x200: 1, 0x300: 0, 0x400: 1, 0x500: 6, 0x501: 5,
    0x600: 3, 0x700: 9, 0x800: 7, 0x900: 10, 0xa00: 8, 0xb00: 4 };
  const MONO = { 0x300: 15, 0x301: 17, 0x302: 16, 0x303: 18, 0x310: 19, 0x500: 11, 0x501: 13, 0x502: 12, 0x503: 14 };
  function jpegExif(v, start, end) { // → offset of the TIFF header inside the JPEG's APP1 Exif segment, or -1
    let o = start + 2;
    while (o + 4 <= end && v.getUint8(o) === 0xff) {
      const mk = v.getUint8(o + 1), len = v.getUint16(o + 2);
      if (mk === 0xda || mk === 0xd9) break;
      if (mk === 0xe1 && v.getUint32(o + 4) === 0x45786966) return o + 10;
      o += 2 + len;
    }
    return -1;
  }
  function makerNote(v, t0, end) { // TIFF at t0 → Fujifilm maker note offset, or -1
    const le = v.getUint16(t0) === 0x4949, u16 = o => v.getUint16(t0 + o, le), u32 = o => v.getUint32(t0 + o, le);
    const find = (ifdOff, tag) => { const n = u16(ifdOff); for (let i = 0; i < n; i++) { const e = ifdOff + 2 + i * 12; if (u16(e) === tag) return e; } return -1; };
    const ex = find(u32(4), 0x8769); if (ex < 0) return -1;
    const mn = find(u32(ex + 8), 0x927c); if (mn < 0) return -1;
    const at = t0 + u32(mn + 8);
    if (at + 12 > end) return -1;
    let sig = ''; for (let k = 0; k < 8; k++) sig += String.fromCharCode(v.getUint8(at + k));
    return sig === 'FUJIFILM' ? at : -1;
  }
  function fujiSettings(buf) {
    const v = new DataView(buf), end = v.byteLength;
    let jpg = 0, jend = end;
    let head = ''; for (let k = 0; k < Math.min(16, end); k++) head += String.fromCharCode(v.getUint8(k));
    if (head.startsWith('FUJIFILMCCD-RAW')) { jpg = v.getUint32(84); jend = Math.min(end, jpg + v.getUint32(88)); }
    if (jpg + 4 > end || v.getUint16(jpg) !== 0xffd8) return null;
    const t0 = jpegExif(v, jpg, jend); if (t0 < 0) return null;
    const mn = makerNote(v, t0, jend); if (mn < 0) return null;
    const u16 = o => v.getUint16(mn + o, true), u32 = o => v.getUint32(mn + o, true); // always little-endian, offsets from its start
    const ifd = u32(8), n = u16(ifd), tags = {};
    for (let i = 0; i < n && mn + ifd + 2 + i * 12 + 12 <= jend; i++) {
      const e = ifd + 2 + i * 12, tag = u16(e), type = u16(e + 2);
      if (type === 3) tags[tag] = u16(e + 8); else if (type === 4) tags[tag] = u32(e + 8);
    }
    let sim = null;
    if (tags[0x1003] != null && MONO[tags[0x1003]] != null) sim = MONO[tags[0x1003]];
    else if (tags[0x1401] != null && FILM_MODE[tags[0x1401]] != null) sim = FILM_MODE[tags[0x1401]];
    return { sim, filmMode: tags[0x1401], saturation: tags[0x1003] };
  }
  X.fujiSettings = function (buf) { try { return fujiSettings(buf); } catch (_) { return null; } };

  X.readExif = function (buf) {
    try { const r = cr3(buf); if (r !== undefined) return r; } catch (_) { }
    const res = base(buf);
    try { return rw2Iso(buf, res); } catch (_) { return res; }
  };
})();
