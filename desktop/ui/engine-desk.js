/* Lumora Film desktop — engine additions (page and render worker): Perspective with Upright,
   kept in params.desk so recipes and photos stay readable by the Android and web apps.
   Loaded after model.js and engine.js. */
'use strict';
(function (G) {
  const M = G.FDM, E = G.FDE;
  if (!M || !E || M.DESK) return;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

  // ------------------------------------------------------------------ params.desk
  const PERSP_DEF = { upright: 'off', ur: 0, uv: 0, uh: 0, v: 0, h: 0, rot: 0, aspect: 0, scale: 100, x: 0, y: 0, constrain: false };
  const GRADE_DEF = { sh: [0, 0], mid: [0, 0], hi: [0, 0], blend: 50, bal: 0 };
  const TEX_DEF = { amount: 0 };
  const MASKS_DEF = { list: [] };
  M.DESK = { persp: PERSP_DEF, grade: GRADE_DEF, tex: TEX_DEF, masks: MASKS_DEF };
  M.MASK_TYPES = [['brush', 'Brush'], ['linear', 'Linear Gradient'], ['radial', 'Radial Gradient'], ['color', 'Color Range'], ['lum', 'Luminance Range']];
  M.MASK_ADJ = [['exp', 'Exposure'], ['con', 'Contrast'], ['hi', 'Highlights'], ['sh', 'Shadows'], ['temp', 'Temp'], ['sat', 'Saturation'], ['clar', 'Clarity']];
  if (M.PASTE_PARTS && !M.PASTE_PARTS.some(x => x.id === 'Masks')) M.PASTE_PARTS.push({ id: 'Masks', title: 'Masks', subtitle: 'Local adjustments (usually different for each photo)', on: false, keys: [] });
  M.UPRIGHT_MODES = [['off', 'Off'], ['auto', 'Auto'], ['level', 'Level'], ['vertical', 'Vertical'], ['full', 'Full']];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** The desktop part of [p], with defaults filled in. */
  M.desk = p => {
    const d = (p && p.desk) || {};
    return { persp: Object.assign({}, PERSP_DEF, d.persp || {}), grade: Object.assign({}, GRADE_DEF, d.grade || {}), tex: Object.assign({}, TEX_DEF, d.tex || {}),
      masks: { list: (d.masks && Array.isArray(d.masks.list)) ? d.masks.list : [] } };
  };
  /** Copy of [p] with one desktop part replaced; parts at their default are left out (and desk too when empty). */
  M.withDesk = (p, part, value) => {
    const q = M.copy(p), d = Object.assign({}, q.desk || {});
    if (value == null || same(Object.assign({}, M.DESK[part], value), M.DESK[part])) delete d[part];
    else d[part] = JSON.parse(JSON.stringify(Object.assign({}, M.DESK[part], value)));
    if (Object.keys(d).length) q.desk = d; else delete q.desk;
    return q;
  };
  const num = (v, a, b, d) => { v = Number(v); return isNaN(v) ? d : clamp(v, a, b); };
  function sanitizePersp(o) {
    if (!o || typeof o !== 'object') return null;
    const up = M.UPRIGHT_MODES.some(m => m[0] === o.upright) ? o.upright : 'off';
    return { upright: up, ur: num(o.ur, -45, 45, 0), uv: num(o.uv, -40, 40, 0), uh: num(o.uh, -40, 40, 0),
      v: num(o.v, -100, 100, 0), h: num(o.h, -100, 100, 0), rot: num(o.rot, -100, 100, 0), aspect: num(o.aspect, -100, 100, 0),
      scale: num(o.scale, 50, 150, 100), x: num(o.x, -100, 100, 0), y: num(o.y, -100, 100, 0), constrain: o.constrain === true };
  }
  function sanitizeGrade(o) {
    if (!o || typeof o !== 'object') return null;
    const hs = a => Array.isArray(a) ? [num(a[0], 0, 360, 0), num(a[1], 0, 100, 0)] : [0, 0];
    return { sh: hs(o.sh), mid: hs(o.mid), hi: hs(o.hi), blend: num(o.blend, 0, 100, 50), bal: num(o.bal, -100, 100, 0) };
  }
  const pt2 = (a, d) => Array.isArray(a) ? [num(a[0], -1, 2, d[0]), num(a[1], -1, 2, d[1])] : d.slice();
  M.newMask = (type, n) => {
    const m = { id: Math.random().toString(36).slice(2, 9), type, name: (M.MASK_TYPES.find(t => t[0] === type) || [0, 'Mask'])[1] + (n ? ' ' + n : ''), invert: false, hidden: false, adj: {} };
    M.MASK_ADJ.forEach(([k]) => { m.adj[k] = 0; });
    if (type === 'linear') { m.a = [0.5, 0.1]; m.b = [0.5, 0.55]; }
    if (type === 'radial') { m.c = [0.5, 0.5]; m.rx = 0.25; m.ry = 0.3; m.feather = 50; }
    if (type === 'brush') { m.dots = []; m.feather = 50; }
    if (type === 'color') { m.rgb = null; m.range = 30; }
    if (type === 'lum') { m.lo = 60; m.hi = 100; m.feather = 20; }
    return m;
  };
  function sanitizeMask(o) {
    if (!o || typeof o !== 'object' || !M.MASK_TYPES.some(t => t[0] === o.type)) return null;
    const m = M.newMask(o.type);
    m.id = String(o.id || m.id).slice(0, 12); m.name = String(o.name || m.name).slice(0, 40); m.invert = !!o.invert; m.hidden = !!o.hidden;
    M.MASK_ADJ.forEach(([k]) => { m.adj[k] = num(o.adj && o.adj[k], -100, 100, 0); });
    if (o.type === 'linear') { m.a = pt2(o.a, m.a); m.b = pt2(o.b, m.b); }
    if (o.type === 'radial') { m.c = pt2(o.c, m.c); m.rx = num(o.rx, 0.01, 2, 0.25); m.ry = num(o.ry, 0.01, 2, 0.3); m.feather = num(o.feather, 0, 100, 50); }
    if (o.type === 'brush') {
      m.feather = num(o.feather, 0, 100, 50);
      m.dots = (Array.isArray(o.dots) ? o.dots : []).slice(0, 6000).filter(d => Array.isArray(d)).map(d => [num(d[0], -1, 2, 0), num(d[1], -1, 2, 0), num(d[2], 0.002, 0.5, 0.05), d[3] ? 1 : 0]);
    }
    if (o.type === 'color') { m.rgb = Array.isArray(o.rgb) ? o.rgb.slice(0, 3).map(v => num(v, 0, 255, 128)) : null; m.range = num(o.range, 0, 100, 30); }
    if (o.type === 'lum') { m.lo = num(o.lo, 0, 100, 60); m.hi = num(o.hi, 0, 100, 100); m.feather = num(o.feather, 0, 100, 20); }
    return m;
  }
  // Keep params.desk when photos and recipes are saved and read back.
  const fromJson = M.fromJson;
  M.fromJson = function (o) {
    let p = fromJson(o);
    if (o && o.desk && typeof o.desk === 'object') {
      const pp = sanitizePersp(o.desk.persp);
      if (pp) p = M.withDesk(p, 'persp', pp);
      const gr = sanitizeGrade(o.desk.grade);
      if (gr) p = M.withDesk(p, 'grade', gr);
      if (o.desk.tex && typeof o.desk.tex === 'object') p = M.withDesk(p, 'tex', { amount: num(o.desk.tex.amount, -100, 100, 0) });
      if (o.desk.masks && Array.isArray(o.desk.masks.list)) {
        const list = o.desk.masks.list.slice(0, 20).map(sanitizeMask).filter(Boolean);
        if (list.length) p = M.withDesk(p, 'masks', { list });
      }
    }
    return p;
  };
  // Perspective belongs to the photo (like crop): it travels with the geometry, not with recipes.
  const withGeometryOf = M.withGeometryOf;
  // Masks too: they are drawn on this photo.
  M.withGeometryOf = (p, other) => { const d = M.desk(other); return M.withDesk(M.withDesk(withGeometryOf(p, other), 'persp', d.persp), 'masks', d.masks.list.length ? d.masks : null); };
  M.withoutGeometry = p => M.withGeometryOf(p, M.DEF);
  const pasteFrom = M.pasteFrom;
  M.pasteFrom = (p, src, parts) => {
    let q = pasteFrom(p, src, parts);
    const ds = M.desk(src);
    if (parts.has('Crop')) q = M.withDesk(q, 'persp', ds.persp);
    if (parts.has('Color')) q = M.withDesk(q, 'grade', ds.grade);
    if (parts.has('Detail')) q = M.withDesk(q, 'tex', ds.tex);
    if (parts.has('Masks')) q = M.withDesk(q, 'masks', ds.masks.list.length ? ds.masks : null);
    return q;
  };
  // Q Menu "Reset all" keeps the Pro work, including the desktop's grading and texture.
  const resetCamera = M.resetCamera;
  M.resetCamera = p => { const d = M.desk(p); return M.withDesk(M.withDesk(resetCamera(p), 'grade', d.grade), 'tex', d.tex); };
  M.gradeActive = p => !same(M.desk(p).grade, GRADE_DEF);
  const cropBase = M.cropBase;
  M.cropBase = p => { const q = cropBase(p); if (p.desk) q.desk = JSON.parse(JSON.stringify(p.desk)); return q; };
  M.perspActive = p => { const s = M.desk(p).persp; return !same(Object.assign({}, s, { constrain: false }), PERSP_DEF); };

  // ------------------------------------------------------------------ perspective warp
  const F = 1.3; // focal length in units of half the long edge (about a 35 mm-equivalent view)
  const DEG = Math.PI / 180;
  /** Output → source mapping for the settings [s] on a w×h picture. */
  function perspMap(s, w, h) {
    const tv = clamp(s.uv + s.v * 0.3, -40, 40) * DEG, th = clamp(s.uh + s.h * 0.3, -40, 40) * DEG, tr = -(s.ur + s.rot / 10) * DEG;
    const cx = Math.cos(tv), sx = Math.sin(tv), cy = Math.cos(th), sy = Math.sin(th), cr = Math.cos(tr), sr = Math.sin(tr);
    // R = Rx(tv) · Ry(th)
    const R = [cy, 0, sy, sx * sy, cx, -sx * cy, -cx * sy, sx, cx * cy];
    const ax = Math.pow(2, s.aspect / 200), ay = 1 / ax, sc = s.scale / 100, ox = s.x / 200, oy = s.y / 200;
    const u = Math.max(w, h) / 2, mx = w / 2, my = h / 2;
    let zoom = 1;
    const map = (X, Y, out) => {
      let a = (X - mx) / u, b = (Y - my) / u;
      a = (a / zoom - ox) / (sc * ax); b = (b / zoom - oy) / (sc * ay);
      const a1 = a * cr - b * sr, b1 = a * sr + b * cr;
      const dx = R[0] * a1 + R[1] * b1 + R[2] * F, dy = R[3] * a1 + R[4] * b1 + R[5] * F, dz = R[6] * a1 + R[7] * b1 + R[8] * F;
      if (dz <= 1e-6) { out[0] = -1e9; out[1] = -1e9; return; }
      out[0] = F * dx / dz * u + mx; out[1] = F * dy / dz * u + my;
    };
    if (s.constrain) {
      // Smallest zoom that leaves no empty corners (checked along the edges).
      const pt = [0, 0], inside = () => {
        for (let i = 0; i <= 16; i++) {
          const t = i / 16;
          for (const [X, Y] of [[t * w, 0], [t * w, h], [0, t * h], [w, t * h]]) {
            map(X, Y, pt);
            if (pt[0] < -0.5 || pt[1] < -0.5 || pt[0] > w + 0.5 || pt[1] > h + 0.5) return false;
          }
        }
        return true;
      };
      if (!inside()) {
        let lo = 1, hi = 6;
        zoom = hi; if (inside()) { for (let k = 0; k < 18; k++) { zoom = (lo + hi) / 2; if (inside()) hi = zoom; else lo = zoom; } zoom = hi; }
      }
    }
    return map;
  }
  /** Warps [src] (RGBA) with the perspective settings; empty areas are dark grey. */
  E.perspWarp = function (src, s) {
    const { w, h, data } = src, out = E.newImage(w, h), od = out.data, map = perspMap(s, w, h), pt = [0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      map(x + 0.5, y + 0.5, pt);
      const fx = pt[0] - 0.5, fy = pt[1] - 0.5, o = (y * w + x) * 4;
      if (fx < -1 || fy < -1 || fx > w || fy > h) { od[o] = od[o + 1] = od[o + 2] = 40; od[o + 3] = 255; continue; }
      const cxp = clamp(fx, 0, w - 1), cyp = clamp(fy, 0, h - 1), ix = cxp | 0, iy = cyp | 0, tx = cxp - ix, ty = cyp - iy;
      const ix1 = ix + 1 < w ? ix + 1 : ix, iy1 = iy + 1 < h ? iy + 1 : iy;
      const a0 = (iy * w + ix) * 4, b0 = (iy * w + ix1) * 4, c0 = (iy1 * w + ix) * 4, d0 = (iy1 * w + ix1) * 4;
      for (let k = 0; k < 3; k++) {
        const top = data[a0 + k] + (data[b0 + k] - data[a0 + k]) * tx, bot = data[c0 + k] + (data[d0 + k] - data[c0 + k]) * tx;
        od[o + k] = top + (bot - top) * ty;
      }
      od[o + 3] = 255;
    }
    return out;
  };
  // Perspective goes after the 90° turns / flip and before straighten + crop.
  const applyGeometry = E.applyGeometry;
  E.applyGeometry = function (src, p) {
    if (!p.desk || !p.desk.persp || !M.perspActive(p)) return applyGeometry(src, p);
    const bmp = E.rotateFlip(src, p.rotation, p.flipH);
    const warped = E.perspWarp(bmp === src ? { w: src.w, h: src.h, data: src.data } : bmp, M.desk(p).persp);
    return applyGeometry(warped, Object.assign({}, p, { rotation: 0, flipH: false }));
  };

  // ------------------------------------------------------------------ colour grading + texture (after the film look)
  const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  /** Hue (degrees) at full saturation → an RGB push with no brightness change. */
  function tintOf(hue, sat) {
    const hh = ((hue % 360) + 360) % 360 / 60, c = 1, x = c * (1 - Math.abs(hh % 2 - 1));
    let r = 0, g = 0, b = 0;
    if (hh < 1) { r = c; g = x; } else if (hh < 2) { r = x; g = c; } else if (hh < 3) { g = c; b = x; } else if (hh < 4) { g = x; b = c; } else if (hh < 5) { r = x; b = c; } else { r = c; b = x; }
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b, k = sat / 100 * 0.32;
    return [(r - y) * k, (g - y) * k, (b - y) * k];
  }
  E.colorGrade = function (img, gr) {
    const ts = tintOf(gr.sh[0], gr.sh[1]), tm = tintOf(gr.mid[0], gr.mid[1]), th = tintOf(gr.hi[0], gr.hi[1]);
    const width = 0.28 + 0.44 * gr.blend / 100, shift = gr.bal / 250;
    const lut = new Float32Array(256 * 3);
    for (let i = 0; i < 256; i++) {
      const L = clamp(i / 255 - shift, 0, 1);
      const ws = 1 - smooth(0, width, L), wh = smooth(1 - width, 1, L), wm = Math.max(0, 1 - ws - wh) * (1 - Math.abs(L - 0.5) * 0.6);
      for (let c = 0; c < 3; c++) lut[i * 3 + c] = (ts[c] * ws + tm[c] * wm + th[c] * wh) * 255;
    }
    const d = img.data;
    for (let o = 0; o < d.length; o += 4) {
      const y = (0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]) | 0, l = y * 3;
      d[o] += lut[l]; d[o + 1] += lut[l + 1]; d[o + 2] += lut[l + 2];
    }
  };
  function boxLine(src, dst, n, stride, r, off) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[off + clamp(i, 0, n - 1) * stride];
    for (let i = 0; i < n; i++) {
      dst[off + i * stride] = acc / (2 * r + 1);
      acc += src[off + clamp(i + r + 1, 0, n - 1) * stride] - src[off + clamp(i - r, 0, n - 1) * stride];
    }
  }
  function blurL(L, w, h, r) {
    const t = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) boxLine(L, t, w, 1, r, y * w);
    for (let x = 0; x < w; x++) boxLine(t, out, h, w, r, x);
    return out;
  }
  /** Texture: mid-size detail up (or smoothed down), leaving fine grain and big shapes alone. */
  E.texture = function (img, amount) {
    const { w, h, data } = img, n = w * h, L = new Float32Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 4) L[i] = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
    const r1 = Math.max(1, Math.round(Math.max(w, h) / 1400)), r2 = r1 * 5;
    const a = blurL(L, w, h, r1), b = blurL(L, w, h, r2), k = amount / 100 * (amount > 0 ? 1.4 : 0.9);
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const band = a[i] - b[i], dl = k * band * (1 - Math.abs(L[i] - 128) / 200);
      data[o] += dl; data[o + 1] += dl; data[o + 2] += dl;
    }
  };
  // ------------------------------------------------------------------ masks (local adjustments)
  const lumOf = (d, o) => 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
  /** How much each pixel belongs to mask [m] (0…1), on picture [img]. */
  E.maskWeights = function (img, m) {
    const { w, h, data } = img, out = new Float32Array(w * h);
    if (m.type === 'linear') {
      const ax = m.a[0] * w, ay = m.a[1] * h, dx = m.b[0] * w - ax, dy = m.b[1] * h - ay, l2 = dx * dx + dy * dy || 1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = 1 - smooth(0, 1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / l2);
    } else if (m.type === 'radial') {
      const cx = m.c[0] * w, cy = m.c[1] * h, rx = Math.max(1, m.rx * w), ry = Math.max(1, m.ry * h), f = Math.max(0.02, m.feather / 100);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry);
        out[y * w + x] = 1 - smooth(1 - f, 1, d);
      }
    } else if (m.type === 'brush') {
      // Paint at up to 1024 px, then scale up smoothly.
      const k = Math.min(1, 1024 / Math.max(w, h)), bw = Math.max(1, Math.round(w * k)), bh = Math.max(1, Math.round(h * k)), short = Math.min(bw, bh);
      const buf = new Float32Array(bw * bh), f = Math.max(0.05, m.feather / 100);
      for (const [x0, y0, r0, erase] of m.dots) {
        const r = Math.max(1, r0 * short), cx = x0 * bw, cy = y0 * bh;
        const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(bw - 1, Math.ceil(cx + r)), ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(bh - 1, Math.ceil(cy + r));
        for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
          const v = 1 - smooth(1 - f, 1, Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r), i = y * bw + x;
          if (erase) buf[i] = Math.min(buf[i], 1 - v); else if (v > buf[i]) buf[i] = v;
        }
      }
      for (let y = 0; y < h; y++) {
        const fy = clamp((y + 0.5) * k - 0.5, 0, bh - 1), iy = fy | 0, iy1 = Math.min(bh - 1, iy + 1), ty = fy - iy;
        for (let x = 0; x < w; x++) {
          const fx = clamp((x + 0.5) * k - 0.5, 0, bw - 1), ix = fx | 0, ix1 = Math.min(bw - 1, ix + 1), tx = fx - ix;
          const a = buf[iy * bw + ix] + (buf[iy * bw + ix1] - buf[iy * bw + ix]) * tx, b = buf[iy1 * bw + ix] + (buf[iy1 * bw + ix1] - buf[iy1 * bw + ix]) * tx;
          out[y * w + x] = a + (b - a) * ty;
        }
      }
    } else if (m.type === 'color') {
      if (!m.rgb) return out;
      const [tr, tg, tb] = m.rgb, tc1 = tr - tg, tc2 = (tr + tg) / 2 - tb, tl = (tr + tg + tb) / 3;
      const r0 = 0.04 + m.range / 100 * 0.4;
      for (let i = 0, o = 0; i < w * h; i++, o += 4) {
        const r = data[o], g = data[o + 1], b = data[o + 2];
        const d = Math.hypot(r - g - tc1, (r + g) / 2 - b - tc2, 0.35 * ((r + g + b) / 3 - tl)) / 255;
        out[i] = 1 - smooth(r0, r0 + 0.1, d);
      }
    } else if (m.type === 'lum') {
      const lo = Math.min(m.lo, m.hi) / 100, hi = Math.max(m.lo, m.hi) / 100, f = Math.max(0.005, m.feather / 100 * 0.25);
      for (let i = 0, o = 0; i < w * h; i++, o += 4) {
        const L = lumOf(data, o) / 255;
        out[i] = smooth(lo - f, lo + f, L) * (1 - smooth(hi - f, hi + f, L));
        if (lo <= 0.001) out[i] = 1 - smooth(hi - f, hi + f, L);
        if (hi >= 0.999) out[i] = lo <= 0.001 ? 1 : smooth(lo - f, lo + f, L);
      }
    }
    if (m.invert) for (let i = 0; i < out.length; i++) out[i] = 1 - out[i];
    return out;
  };
  const maskOn = m => !m.hidden && M.MASK_ADJ.some(([k]) => m.adj[k]);
  E.applyMasks = function (img, list) {
    const active = list.filter(maskOn);
    if (!active.length) return;
    const { w, h, data } = img, n = w * h;
    const weights = active.map(m => E.maskWeights(img, m));
    let blur = null;
    if (active.some(m => m.adj.clar)) {
      const L = new Float32Array(n);
      for (let i = 0, o = 0; i < n; i++, o += 4) L[i] = lumOf(data, o);
      blur = blurL(L, w, h, Math.max(2, Math.round(Math.max(w, h) / 90)));
    }
    for (let j = 0; j < active.length; j++) {
      const a = active[j].adj, W = weights[j];
      const ev = a.exp / 25, con = a.con / 100, hi = a.hi / 100, sh = a.sh / 100, temp = a.temp / 100, sat = a.sat / 100, clar = a.clar / 100;
      for (let i = 0, o = 0; i < n; i++, o += 4) {
        const wt = W[i];
        if (wt < 0.002) continue;
        let r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255;
        if (ev) { const k = Math.pow(2, ev * wt); r *= k; g *= k; b *= k; }
        let L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (hi || sh) {
          const dl = (hi * smooth(0.45, 1, L) * 0.35 + sh * (1 - smooth(0, 0.55, L)) * 0.35) * wt;
          r += dl; g += dl; b += dl; L += dl;
        }
        if (con) { const k = 1 + con * 0.8 * wt; r = 0.5 + (r - 0.5) * k; g = 0.5 + (g - 0.5) * k; b = 0.5 + (b - 0.5) * k; L = 0.5 + (L - 0.5) * k; }
        if (clar && blur) { const dl = (L - blur[i] / 255) * clar * 1.2 * wt; r += dl; g += dl; b += dl; }
        if (temp) { r += temp * 0.12 * wt; b -= temp * 0.12 * wt; }
        if (sat) { const y = 0.2126 * r + 0.7152 * g + 0.0722 * b, k = 1 + sat * wt; r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k; }
        data[o] = r * 255; data[o + 1] = g * 255; data[o + 2] = b * 255;
      }
    }
  };

  const render = E.render;
  E.render = function (src, p, stats, detail = true) {
    const img = render(src, p, stats, detail);
    if (p.desk) {
      const d = M.desk(p);
      if (p.desk.grade && M.gradeActive(p)) E.colorGrade(img, d.grade);
      if (d.masks.list.length) E.applyMasks(img, d.masks.list);
      if (p.desk.tex && d.tex.amount && detail) E.texture(img, d.tex.amount);
    }
    return img;
  };

  // ------------------------------------------------------------------ Upright (line detection)
  /** Finds rotation / vertical / horizontal angles (degrees) that make the photo's lines straight. */
  E.detectUpright = function (src, mode) {
    // 1. Small grey copy.
    const k = Math.min(1, 480 / Math.max(src.w, src.h)), w = Math.max(8, Math.round(src.w * k)), h = Math.max(8, Math.round(src.h * k));
    const g = new Float32Array(w * h), d = src.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(src.w - 1, (x / k) | 0), sy = Math.min(src.h - 1, (y / k) | 0), o = (sy * src.w + sx) * 4;
      g[y * w + x] = 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
    }
    // 2. Gradients and structure tensor (only clear, straight edges count).
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      gx[i] = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1]);
      gy[i] = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1]);
    }
    const pts = [], R = 2;
    const mags = [];
    for (let i = 0; i < w * h; i += 3) mags.push(Math.hypot(gx[i], gy[i]));
    mags.sort((a, b) => a - b);
    const thr = Math.max(40, mags[Math.floor(mags.length * 0.9)] || 0);
    const u = Math.max(w, h) / 2;
    for (let y = R + 1; y < h - R - 1; y += 1) for (let x = R + 1; x < w - R - 1; x += 1) {
      const i = y * w + x, m = Math.hypot(gx[i], gy[i]);
      if (m < thr) continue;
      let jxx = 0, jyy = 0, jxy = 0;
      for (let yy = -R; yy <= R; yy++) for (let xx = -R; xx <= R; xx++) { const j = i + yy * w + xx; jxx += gx[j] * gx[j]; jyy += gy[j] * gy[j]; jxy += gx[j] * gy[j]; }
      const tr = jxx + jyy, det = Math.sqrt((jxx - jyy) * (jxx - jyy) + 4 * jxy * jxy);
      if (tr <= 0 || det / tr < 0.75) continue; // not a straight edge
      // Edge direction = along the edge (perpendicular to the main gradient).
      const ang = 0.5 * Math.atan2(2 * jxy, jxx - jyy) + Math.PI / 2;
      const tx = Math.cos(ang), ty = Math.sin(ang);
      const vert = Math.abs(tx) < Math.sin(25 * DEG), horiz = Math.abs(ty) < Math.sin(25 * DEG);
      if (!vert && !horiz) continue;
      pts.push({ a: (x + 0.5 - w / 2) / u, b: (y + 0.5 - h / 2) / u, tx, ty, vert, wgt: Math.min(m, thr * 4) });
    }
    if (pts.length < 30) return { r: 0, v: 0, h: 0, found: false };
    // 3. Forward mapping (source → corrected) for given angles, and how far lines are from straight.
    const cost = (rDeg, vDeg, hDeg, useV, useH) => {
      const tv = vDeg * DEG, th = hDeg * DEG, tr = rDeg * DEG;
      const cx = Math.cos(tv), sx = Math.sin(tv), cy = Math.cos(th), sy = Math.sin(th), cr = Math.cos(tr), sr = Math.sin(tr);
      // Inverse of R = Rx·Ry is Rᵀ.
      const T = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
      const fwd = (a, b, out) => {
        const dx = T[0] * a + T[1] * b + T[2] * F, dy = T[3] * a + T[4] * b + T[5] * F, dz = T[6] * a + T[7] * b + T[8] * F;
        const pa = F * dx / dz, pb = F * dy / dz;
        out[0] = pa * cr - pb * sr; out[1] = pa * sr + pb * cr;
      };
      const p1 = [0, 0], p2 = [0, 0], LIM = (8 * DEG) * (8 * DEG);
      let c = 0, n = 0;
      for (const q of pts) {
        if (q.vert ? !useV : !useH) continue;
        fwd(q.a, q.b, p1); fwd(q.a + q.tx * 0.01, q.b + q.ty * 0.01, p2);
        const dxv = p2[0] - p1[0], dyv = p2[1] - p1[1], l = Math.hypot(dxv, dyv) || 1;
        const s = q.vert ? dxv / l : dyv / l, dev = s * s;
        c += q.wgt * Math.min(dev, LIM); n += q.wgt;
      }
      return n ? c / n : 0;
    };
    const search = (f, lo, hi, step) => {
      let best = 0, bc = Infinity;
      for (let t = lo; t <= hi + 1e-9; t += step) { const c = f(t); if (c < bc) { bc = c; best = t; } }
      const fine = step / 10;
      for (let t = best - step; t <= best + step + 1e-9; t += fine) { const c = f(t); if (c < bc) { bc = c; best = t; } }
      return best;
    };
    let r = 0, v = 0, hh = 0;
    const useV = true, useH = mode === 'full' || mode === 'auto' || mode === 'level';
    if (mode === 'level') {
      r = search(t => cost(t, 0, 0, true, true), -15, 15, 0.5);
    } else {
      for (let round = 0; round < 3; round++) {
        r = search(t => cost(t, v, hh, useV, useH), -15, 15, 0.5);
        v = search(t => cost(r, t, hh, true, false), -35, 35, 1);
        if (mode === 'full' || mode === 'auto') hh = search(t => cost(r, v, t, false, true), -30, 30, 1);
      }
      // Only keep a correction that clearly helps.
      const base = cost(r, 0, 0, true, false);
      if (cost(r, v, 0, true, false) > base * 0.85) v = 0;
      if (hh && cost(r, v, hh, false, true) > cost(r, v, 0, false, true) * 0.85) hh = 0;
      if (mode === 'auto') { v *= 0.85; hh *= 0.5; }
    }
    const round1 = x => Math.round(x * 10) / 10;
    return { r: round1(r), v: round1(v), h: round1(hh), found: true };
  };
})(typeof self !== 'undefined' ? self : this);
