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
  const SUBJ_DEF = { sel: 'subject', bits: '', bw: 0, bh: 0, dots: [], turn: 0, tilt: 0, lean: 0, width: 0, height: 0, soft: 40, protect: true };
  M.DESK = { persp: PERSP_DEF, grade: GRADE_DEF, tex: TEX_DEF, masks: MASKS_DEF, subj: SUBJ_DEF };
  M.MASK_TYPES = [['brush', 'Brush'], ['linear', 'Linear Gradient'], ['radial', 'Radial Gradient'], ['color', 'Color Range'], ['lum', 'Luminance Range']];
  M.AI_MASK_TYPES = [['subject', 'Subject'], ['sky', 'Sky'], ['background', 'Background']];
  M.MASK_ADJ = [['exp', 'Exposure'], ['con', 'Contrast'], ['hi', 'Highlights'], ['sh', 'Shadows'], ['temp', 'Temp'], ['sat', 'Saturation'], ['clar', 'Clarity']];
  if (M.PASTE_PARTS && !M.PASTE_PARTS.some(x => x.id === 'Masks')) M.PASTE_PARTS.push({ id: 'Masks', title: 'Masks', subtitle: 'Local adjustments (usually different for each photo)', on: false, keys: [] });
  M.UPRIGHT_MODES = [['off', 'Off'], ['auto', 'Auto'], ['level', 'Level'], ['vertical', 'Vertical'], ['full', 'Full'], ['subject', 'Subject']];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  /** The desktop part of [p], with defaults filled in. */
  M.desk = p => {
    const d = (p && p.desk) || {}, out = {};
    for (const k in M.DESK) out[k] = k === 'masks' ? { list: (d.masks && Array.isArray(d.masks.list)) ? d.masks.list : [] } : Object.assign({}, M.DESK[k], d[k] || {});
    return out;
  };
  /** Later desktop parts register a default and a sanitizer here (part → fn(raw) → clean value or null). */
  M.DESK_SANITIZE = {};
  M.addDeskPart = (part, def, sanitize) => { M.DESK[part] = def; if (sanitize) M.DESK_SANITIZE[part] = sanitize; };
  // Desktop-only crop ratios (the crop frame itself is stored as usual, so other apps show the same crop).
  M.DESK_RATIOS = [['6x7', '6×7', 69.5 / 56], ['6x45', '6×4.5', 4 / 3]];
  M.addDeskPart('crop', { ratio: '' }, o => ({ ratio: M.DESK_RATIOS.some(r => r[0] === o.ratio) ? o.ratio : '' }));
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
    const m = { id: Math.random().toString(36).slice(2, 9), type, name: (M.MASK_TYPES.concat(M.AI_MASK_TYPES).find(t => t[0] === type) || [0, 'Mask'])[1] + (n ? ' ' + n : ''), invert: false, hidden: false, adj: {} };
    M.MASK_ADJ.forEach(([k]) => { m.adj[k] = 0; });
    if (type === 'linear') { m.a = [0.5, 0.1]; m.b = [0.5, 0.55]; }
    if (type === 'radial') { m.c = [0.5, 0.5]; m.rx = 0.25; m.ry = 0.3; m.feather = 50; }
    if (type === 'brush') { m.dots = []; m.feather = 50; }
    if (type === 'color') { m.rgb = null; m.range = 30; }
    if (type === 'lum') { m.lo = 60; m.hi = 100; m.feather = 20; }
    if (M.AI_MASK_TYPES.some(t => t[0] === type)) { m.bits = ''; m.bw = 0; m.bh = 0; }
    return m;
  };
  const isBits = o => typeof o.bits === 'string' && o.bits.length < 200000 && /^[A-Za-z0-9+/=]*$/.test(o.bits);
  function sanitizeMask(o) {
    if (!o || typeof o !== 'object' || !M.MASK_TYPES.concat(M.AI_MASK_TYPES).some(t => t[0] === o.type)) return null;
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
    if ('bits' in m) { if (isBits(o)) { m.bits = o.bits; m.bw = num(o.bw, 0, 1024, 0) | 0; m.bh = num(o.bh, 0, 1024, 0) | 0; } }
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
      if (o.desk.subj && typeof o.desk.subj === 'object') {
        const q = o.desk.subj, sj = { sel: ['subject', 'face', 'brush'].includes(q.sel) ? q.sel : 'subject', soft: num(q.soft, 0, 100, 40), protect: q.protect !== false };
        ['turn', 'tilt', 'lean', 'width', 'height'].forEach(k => { sj[k] = num(q[k], -100, 100, 0); });
        if (isBits(q)) { sj.bits = q.bits; sj.bw = num(q.bw, 0, 1024, 0) | 0; sj.bh = num(q.bh, 0, 1024, 0) | 0; }
        sj.dots = (Array.isArray(q.dots) ? q.dots : []).slice(0, 6000).filter(d => Array.isArray(d)).map(d => [num(d[0], -1, 2, 0), num(d[1], -1, 2, 0), num(d[2], 0.002, 0.5, 0.05), d[3] ? 1 : 0]);
        p = M.withDesk(p, 'subj', sj);
      }
      for (const part in M.DESK_SANITIZE) {
        if (o.desk[part] && typeof o.desk[part] === 'object') { try { const v = M.DESK_SANITIZE[part](o.desk[part]); if (v) p = M.withDesk(p, part, v); } catch (_) { } }
      }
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
  M.withGeometryOf = (p, other) => {
    const d = M.desk(other), od = other.desk || {};
    return M.withDesk(M.withDesk(M.withDesk(M.withDesk(withGeometryOf(p, other), 'persp', d.persp), 'masks', d.masks.list.length ? d.masks : null), 'subj', od.subj ? d.subj : null), 'crop', d.crop.ratio ? d.crop : null);
  };
  M.subjActive = p => { const s = M.desk(p).subj; return !!(s.turn || s.tilt || s.lean || s.width || s.height) && (s.sel === 'brush' ? s.dots.length > 0 : !!s.bits); };
  M.withoutGeometry = p => M.withGeometryOf(p, M.DEF);
  const pasteFrom = M.pasteFrom;
  M.pasteFrom = (p, src, parts) => {
    let q = pasteFrom(p, src, parts);
    const ds = M.desk(src);
    if (parts.has('Crop')) q = M.withDesk(q, 'persp', ds.persp);
    if (parts.has('Color')) { q = M.withDesk(q, 'grade', ds.grade); q = M.withDesk(q, 'point', ds.point.list.length ? ds.point : null); }
    if (parts.has('Detail')) q = M.withDesk(q, 'tex', ds.tex);
    if (parts.has('Light')) q = M.withDesk(q, 'fx', (src.desk && src.desk.fx) ? ds.fx : null);
    if (parts.has('Masks')) q = M.withDesk(q, 'masks', ds.masks.list.length ? ds.masks : null);
    return q;
  };
  // Q Menu "Reset all" keeps the Pro work, including the desktop's grading and texture.
  const resetCamera = M.resetCamera;
  M.resetCamera = p => { const d = M.desk(p); return M.withDesk(M.withDesk(resetCamera(p), 'grade', d.grade), 'tex', d.tex); };
  M.gradeActive = p => !same(M.desk(p).grade, GRADE_DEF);
  const cropBase = M.cropBase;
  M.cropBase = p => { const q = cropBase(p); if (p.desk) { q.desk = JSON.parse(JSON.stringify(p.desk)); delete q.desk.crop; if (!Object.keys(q.desk).length) delete q.desk; } return q; };
  const lockRatio = M.lockRatio;
  M.lockRatio = (p, w, h) => {
    const r = p.aspect === M.ASPECT_FREE && p.desk && p.desk.crop ? M.DESK_RATIOS.find(x => x[0] === p.desk.crop.ratio) : null;
    if (r) return p.aspectFlip ? 1 / r[2] : r[2];
    return lockRatio(p, w, h);
  };
  M.perspActive = p => { const s = M.desk(p).persp; return !same(Object.assign({}, s, { constrain: false }), PERSP_DEF); };

  // ------------------------------------------------------------------ perspective warp
  const F = 1.3; // focal length in units of half the long edge (about a 35 mm-equivalent view)
  const DEG = Math.PI / 180;
  /** Output → source mapping for the settings [s] on a w×h picture. */
  // Vertical / Horizontal sliders: gentle around 0 (fine control for small leans), up to 18° at ±100:
  // 10 → 0.3°, 25 → 1.5°, 50 → 5°. (Was a straight 0.3° per step, then 24°·x^1.6 — both still too jumpy.)
  const sliderDeg = v => Math.sign(v) * 18 * Math.pow(Math.min(100, Math.abs(v)) / 100, 1.8);
  M.perspSliderDeg = sliderDeg;
  function perspMap(s, w, h) {
    const tv = clamp(s.uv + sliderDeg(s.v), -40, 40) * DEG, th = clamp(s.uh + sliderDeg(s.h), -40, 40) * DEG, tr = -(s.ur + s.rot / 10) * DEG;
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
  // ------------------------------------------------------------------ Lens corrections (Lensfun profile + manual)
  // c: profile coefficients resolved by the page for this photo's lens, focal length and aperture:
  //   d: ['p', a, b, c] (ptlens) or ['k', k1] (poly3) · t: [vr, vb] · v: [k1, k2, k3] (pa vignetting).
  M.addDeskPart('lens', { prof: false, ca: false, dist: 0, vig: 0, name: '', c: null }, o => {
    const c = o.c && typeof o.c === 'object' ? o.c : null, okArr = (a, n) => Array.isArray(a) && a.length >= n && a.slice(typeof a[0] === 'string' ? 1 : 0).every(v => typeof v === 'number' && isFinite(v));
    return { prof: o.prof === true, ca: o.ca === true, dist: num01(o.dist, -100, 100, 0), vig: num01(o.vig, -100, 100, 0), name: typeof o.name === 'string' ? o.name.slice(0, 80) : '',
      c: c ? { d: okArr(c.d, 2) ? c.d : null, t: okArr(c.t, 2) ? c.t : null, v: okArr(c.v, 3) ? c.v : null } : null };
  });
  // The "before" picture and colour samples depend on the desktop geometry too (lens, perspective).
  if (M.GEO_KEYS && !M.GEO_KEYS.includes('desk')) M.GEO_KEYS = M.GEO_KEYS.concat(['desk']);
  M.lensActive = p => { const l = M.desk(p).lens; return !!(l.dist || l.vig || (l.c && ((l.prof && (l.c.d || l.c.v)) || (l.ca && l.c.t)))); };
  E.lensCorrect = function (src, l) {
    const { w, h, data } = src, out = E.newImage(w, h), od = out.data;
    const c = l.c || {}, d = l.prof && c.d ? c.d : null, t = l.ca && c.t ? c.t : null, v = l.prof && c.v ? c.v : null;
    const cx = w / 2, cy = h / 2, rn = Math.min(w, h) / 2, rdiag = Math.hypot(cx, cy), km = -l.dist / 100 * 0.12;
    // Undistorted radius (normalised to half the short side) → where it lies in the photo.
    const rd = ru => {
      let f = 1;
      if (d && d[0] === 'p') f = d[1] * ru * ru * ru + d[2] * ru * ru + d[3] * ru + 1 - d[1] - d[2] - d[3];
      else if (d && d[0] === 'k') f = 1 - d[1] + d[1] * ru * ru;
      return f * (1 + km * ru * ru);
    };
    // Scale so the corners stay filled (no empty edges after straightening the lines).
    let sc = 1;
    if (d || km) {
      const pts = [[cx, cy], [cx, 0], [0, cy]].map(([x, y]) => Math.hypot(x, y) / rn);
      let lo = 0.5, hi = 1.5;
      for (let it = 0; it < 30; it++) { const mid = (lo + hi) / 2; if (pts.every(r => rd(r * mid) * r * mid <= r + 1e-6)) lo = mid; else hi = mid; }
      sc = lo;
    }
    const vr = t ? t[0] : 1, vb = t ? t[1] : 1;
    const gainOf = r2 => { let g = 1; if (v) g /= Math.max(0.2, 1 + v[0] * r2 + v[1] * r2 * r2 + v[2] * r2 * r2 * r2); if (l.vig) g *= 1 + l.vig / 100 * 0.8 * r2; return g; };
    const lin = new Float32Array(256); for (let i = 0; i < 256; i++) lin[i] = Math.pow(i / 255, 2.2);
    const samp = (x, y, k) => {
      const fx = clamp(x - 0.5, 0, w - 1), fy = clamp(y - 0.5, 0, h - 1), ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
      const ix1 = ix + 1 < w ? ix + 1 : ix, iy1 = iy + 1 < h ? iy + 1 : iy;
      const a = data[(iy * w + ix) * 4 + k], b = data[(iy * w + ix1) * 4 + k], cc = data[(iy1 * w + ix) * 4 + k], dd = data[(iy1 * w + ix1) * 4 + k];
      const top = a + (b - a) * tx, bot = cc + (dd - cc) * tx; return top + (bot - top) * ty;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx) * sc, dy = (y + 0.5 - cy) * sc, ru = Math.hypot(dx, dy) / rn, f = rd(ru);
      const sx = cx + dx * f, sy = cy + dy * f, o = (y * w + x) * 4;
      let R = t ? samp(cx + dx * f * vr, cy + dy * f * vr, 0) : samp(sx, sy, 0), G = samp(sx, sy, 1), B = t ? samp(cx + dx * f * vb, cy + dy * f * vb, 2) : samp(sx, sy, 2);
      if (v || l.vig) {
        const r2 = ((sx - cx) * (sx - cx) + (sy - cy) * (sy - cy)) / (rdiag * rdiag), g = gainOf(r2);
        R = Math.pow(Math.min(1, lin[R | 0] * g), 1 / 2.2) * 255; G = Math.pow(Math.min(1, lin[G | 0] * g), 1 / 2.2) * 255; B = Math.pow(Math.min(1, lin[B | 0] * g), 1 / 2.2) * 255;
      }
      od[o] = R; od[o + 1] = G; od[o + 2] = B; od[o + 3] = 255;
    }
    return out;
  };
  // Lens corrections come first (the lens is fixed to the sensor), then the 90° turns / flip.
  // Perspective goes after the 90° turns / flip and before straighten + crop; Subject Perspective after the crop.
  const applyGeometry = E.applyGeometry;
  E.applyGeometry = function (src, p) {
    let out;
    if (p.desk && p.desk.lens && M.lensActive(p)) src = E.lensCorrect(src, M.desk(p).lens);
    if (!p.desk || !p.desk.persp || !M.perspActive(p)) out = applyGeometry(src, p);
    else {
      const bmp = E.rotateFlip(src, p.rotation, p.flipH);
      const warped = E.perspWarp(bmp === src ? { w: src.w, h: src.h, data: src.data } : bmp, M.desk(p).persp);
      out = applyGeometry(warped, Object.assign({}, p, { rotation: 0, flipH: false }));
    }
    if (p.desk && p.desk.subj && M.subjActive(p)) out = E.subjectWarp(out, M.desk(p).subj);
    if (p.desk && p.desk.heal && Array.isArray(p.desk.heal.erase) && p.desk.heal.erase.length && p.cropL != null) {
      if (out === src) out = { w: src.w, h: src.h, data: new Uint8ClampedArray(src.data) };
      E.applyErase(out, p.desk.heal.erase.filter(e => !M.eraseStale(p, e)));
    }
    return out;
  };
  /** The selection of Subject Perspective as 0…1 weights on a w×h picture. */
  E.subjectWeights = function (s, w, h) {
    if (s.sel === 'brush') return E.maskWeights({ w, h, data: new Uint8ClampedArray(0) }, { type: 'brush', dots: s.dots, feather: 30, invert: false });
    const out = new Float32Array(w * h);
    if (s.bits && s.bw && s.bh) E.sampleBits(M.unpackBits(s.bits, s.bw * s.bh), s.bw, s.bh, w, h, out);
    return out;
  };
  /** Turns, tilts, leans or resizes the selected subject a little (mesh-free warp with a soft edge, no filling). */
  E.subjectWarp = function (img, s) {
    const { w, h, data } = img, n = w * h, raw = E.subjectWeights(s, w, h);
    let sum = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = raw[y * w + x];
      if (v > 0.5) { sum += v; sx += x * v; sy += y * v; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (sum < 16) return img;
    const cx = sx / sum, cy = sy / sum, bw = Math.max(8, x1 - x0), bh = Math.max(8, y1 - y0);
    // Soft edge: blur the selection (Edge softness), and keep the background still when protected.
    const r = Math.max(1, Math.round(Math.min(w, h) * (0.004 + s.soft / 100 * 0.06)));
    let W = blurL(blurL(raw, w, h, r), w, h, r);
    if (s.protect) for (let i = 0; i < n; i++) W[i] = W[i] * smooth(0.05, 0.6, raw[i] + W[i] * 0.5);
    const kt = Math.sin(s.turn / 100 * 15 * DEG) * 0.9, kv = Math.sin(s.tilt / 100 * 15 * DEG) * 0.9, kl = Math.tan(s.lean / 100 * 15 * DEG);
    const sw = 1 + s.width / 100 * 0.25, shh = 1 + s.height / 100 * 0.25;
    const out = E.newImage(w, h), od = out.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = i * 4, wt = W[i];
      if (wt < 0.002) { od[o] = data[o]; od[o + 1] = data[o + 1]; od[o + 2] = data[o + 2]; od[o + 3] = 255; continue; }
      // Where this pixel comes from: the inverse of the subject's move, scaled by how much it belongs to it.
      const u = (x - cx) / bw, v = (y - cy) / bh, persp = 1 + kt * u + kv * v;
      let tx = cx + (x - cx) / sw * persp - kl * (y - cy), ty = cy + (y - cy) / shh * persp;
      tx = x + (tx - x) * wt; ty = y + (ty - y) * wt;
      const fx = clamp(tx, 0, w - 1), fy = clamp(ty, 0, h - 1), ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy;
      const ix1 = ix + 1 < w ? ix + 1 : ix, iy1 = iy + 1 < h ? iy + 1 : iy;
      const a0 = (iy * w + ix) * 4, b0 = (iy * w + ix1) * 4, c0 = (iy1 * w + ix) * 4, d0 = (iy1 * w + ix1) * 4;
      for (let k = 0; k < 3; k++) {
        const top = data[a0 + k] + (data[b0 + k] - data[a0 + k]) * ax, bot = data[c0 + k] + (data[d0 + k] - data[c0 + k]) * ax;
        od[o + k] = top + (bot - top) * ay;
      }
      od[o + 3] = 255;
    }
    return out;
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
    if ('bits' in m && m.type !== 'brush') {
      if (m.bits && m.bw && m.bh) {
        const b = M.unpackBits(m.bits, m.bw * m.bh);
        E.sampleBits(b, m.bw, m.bh, w, h, out);
        for (let i = 0; i < out.length; i++) out[i] = smooth(0.25, 0.75, out[i]);
      }
    } else if (m.type === 'linear') {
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
  /** 8-bit mask ⇄ base64 (small masks from the AI are stored with the photo). */
  M.packBits = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); };
  const bitsCache = new Map();
  M.unpackBits = (b64, n) => {
    const hit = bitsCache.get(b64); if (hit) return hit;
    const s = atob(b64), u8 = new Uint8Array(n);
    for (let i = 0; i < Math.min(n, s.length); i++) u8[i] = s.charCodeAt(i);
    if (bitsCache.size > 24) bitsCache.clear();
    bitsCache.set(b64, u8);
    return u8;
  };
  /** Bilinear upscale of a bw×bh 8-bit mask into [out] (w×h, 0…1). */
  E.sampleBits = function (b, bw, bh, w, h, out) {
    for (let y = 0; y < h; y++) {
      const fy = clamp((y + 0.5) * bh / h - 0.5, 0, bh - 1), iy = fy | 0, iy1 = Math.min(bh - 1, iy + 1), ty = fy - iy;
      for (let x = 0; x < w; x++) {
        const fx = clamp((x + 0.5) * bw / w - 0.5, 0, bw - 1), ix = fx | 0, ix1 = Math.min(bw - 1, ix + 1), tx = fx - ix;
        const a = b[iy * bw + ix] + (b[iy * bw + ix1] - b[iy * bw + ix]) * tx, c = b[iy1 * bw + ix] + (b[iy1 * bw + ix1] - b[iy1 * bw + ix]) * tx;
        out[y * w + x] = (a + (c - a) * ty) / 255;
      }
    }
    return out;
  };
  /** Sky without a model: smooth, sky-coloured areas joined to the top edge. Returns 8-bit w×h. */
  E.skyMask = function (img, subject) {
    const { w, h, data } = img, n = w * h, L = new Float32Array(n), sky = new Uint8Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 4) L[i] = lumOf(data, o) / 255;
    const like = i => {
      const o = i * 4, r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
      const blue = b >= r && b >= g * 0.92 && mx > 0.25;
      const grey = sat < 0.18 && mx > 0.55;               // overcast / white sky
      const warm = r > b && mx > 0.6 && (i / w | 0) < h * 0.55; // sunset glow, upper half only
      return blue || grey || warm;
    };
    const grad = i => { const x = i % w, y = i / w | 0; const xl = x > 0 ? i - 1 : i, xr = x < w - 1 ? i + 1 : i, yu = y > 0 ? i - w : i, yd = y < h - 1 ? i + w : i; return Math.abs(L[xr] - L[xl]) + Math.abs(L[yd] - L[yu]); };
    const queue = new Int32Array(n); let qh = 0, qt = 0;
    for (let x = 0; x < w; x++) if (like(x) && grad(x) < 0.12) { sky[x] = 1; queue[qt++] = x; }
    while (qh < qt) {
      const i = queue[qh++], x = i % w, y = i / w | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0 || sky[j]) continue;
        if (Math.abs(L[j] - L[i]) < 0.06 && grad(j) < 0.14 && like(j) && !(subject && subject[j] > 128)) { sky[j] = 1; queue[qt++] = j; }
      }
    }
    // Soften the edge a little.
    const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = sky[i];
    const bl = blurL(f, w, h, 1), out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = Math.round(clamp(bl[i], 0, 1) * 255);
    return out;
  };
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

  // ------------------------------------------------------------------ Point Color
  const num01 = (v, a, b, d) => { v = Number(v); return isNaN(v) ? d : clamp(v, a, b); };
  M.addDeskPart('point', { list: [] }, o => {
    const list = (Array.isArray(o.list) ? o.list : []).slice(0, 8).filter(x => x && Array.isArray(x.c)).map(x => ({
      c: x.c.slice(0, 3).map(v => num01(v, 0, 255, 128) | 0), dh: num01(x.dh, -100, 100, 0), ds: num01(x.ds, -100, 100, 0), dl: num01(x.dl, -100, 100, 0), range: num01(x.range, 0, 100, 50) }));
    return list.length ? { list } : null;
  });
  function rgb2hsv(r, g, b, out) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let hh = 0;
    if (d > 1e-6) { if (mx === r) hh = ((g - b) / d) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360; }
    out[0] = hh; out[1] = mx > 1e-6 ? d / mx : 0; out[2] = mx;
  }
  M.rgb2hsv = (r, g, b) => { const o = [0, 0, 0]; rgb2hsv(r / 255, g / 255, b / 255, o); return o; };
  /** Shifts the hue / saturation / brightness of colours close to each picked colour. */
  E.pointColor = function (img, list) {
    const pts = list.filter(x => x.dh || x.ds || x.dl).map(x => {
      const hsv = M.rgb2hsv(x.c[0], x.c[1], x.c[2]), hw = 8 + x.range * 0.6, sw = 0.12 + x.range / 250;
      return { h: hsv[0], s: hsv[1], hw, sw, dh: x.dh * 0.6, ds: x.ds / 100, dl: x.dl / 100 * 0.5 };
    });
    if (!pts.length) return;
    const d = img.data, hsv = [0, 0, 0];
    for (let o = 0; o < d.length; o += 4) {
      const r = d[o] / 255, g = d[o + 1] / 255, b = d[o + 2] / 255;
      rgb2hsv(r, g, b, hsv);
      if (hsv[1] < 0.02) continue;
      let H = hsv[0], Sx = hsv[1], V = hsv[2], hit = false;
      for (const pt of pts) {
        let dist = Math.abs(hsv[0] - pt.h); if (dist > 180) dist = 360 - dist;
        if (dist >= pt.hw) continue;
        const w = (1 - smooth(pt.hw * 0.45, pt.hw, dist)) * smooth(0.02, 0.1, hsv[1]) * (1 - smooth(pt.sw, pt.sw * 2.2, Math.abs(hsv[1] - pt.s)));
        if (w <= 0.001) continue;
        H += pt.dh * w; Sx *= 1 + pt.ds * w; V *= 1 + pt.dl * w; hit = true;
      }
      if (!hit) continue;
      H = ((H % 360) + 360) % 360; Sx = clamp(Sx, 0, 1); V = Math.max(0, V);
      const c = V * Sx, x = c * (1 - Math.abs((H / 60) % 2 - 1)), m = V - c, k = (H / 60) | 0;
      const rr = [c, x, 0, 0, x, c][k], gg = [x, c, c, x, 0, 0][k], bb = [0, 0, x, c, c, x][k];
      d[o] = (rr + m) * 255; d[o + 1] = (gg + m) * 255; d[o + 2] = (bb + m) * 255;
    }
  };

  // ------------------------------------------------------------------ Effects: halation, grain size/roughness, light leak, dust & scratches
  M.LEAK_STYLES = [['off', 'Off'], ['warm', 'Warm'], ['edge', 'Edge'], ['rainbow', 'Prism']];
  M.addDeskPart('fx', { hal: 0, grain: 0, gsize: 25, grough: 50, leak: 'off', leakAmt: 50, dust: 0 }, o => ({
    hal: num01(o.hal, 0, 100, 0), grain: num01(o.grain, 0, 100, 0), gsize: num01(o.gsize, 0, 100, 25), grough: num01(o.grough, 0, 100, 50),
    leak: M.LEAK_STYLES.some(x => x[0] === o.leak) ? o.leak : 'off', leakAmt: num01(o.leakAmt, 0, 100, 50), dust: num01(o.dust, 0, 100, 0) }));
  /** Phone-compatible grain setting that comes closest to the desktop grain (for the Android/web apps). */
  M.classicGrainOf = fx => !fx.grain ? 0 : (fx.grain < 50 ? 1 : 3) + (fx.gsize >= 50 ? 1 : 0);
  const hash2 = (x, y) => { let n = (x * 374761393 + y * 668265263) | 0; n = (n ^ (n >>> 13)) * 1274126177 | 0; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  E.halation = function (img, amount) {
    const { w, h, data } = img, n = w * h, m = new Float32Array(n);
    for (let i = 0, o = 0; i < n; i++, o += 4) m[i] = smooth(185, 250, lumOf(data, o));
    const r = Math.max(2, Math.round(Math.max(w, h) / 110));
    const b = blurL(blurL(m, w, h, r), w, h, r), k = amount / 100 * 1.6;
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const v = Math.max(0, b[i] - m[i] * 0.6) * k;
      if (v <= 0.002) continue;
      data[o] += v * 255; data[o + 1] += v * 80; data[o + 2] += v * 30;
    }
  };
  E.deskGrain = function (img, fx) {
    const { w, h, data } = img, long = Math.max(w, h);
    const cs = Math.max(1, long / 2600 * (0.6 + fx.gsize / 30)), rough = fx.grough / 100, amp = fx.grain / 100 * 34;
    const gw = Math.ceil(w / cs) + 2, gh = Math.ceil(h / cs) + 2, grid = new Float32Array(gw * gh);
    // Grain cells are numbered in "6000 px" units so previews and full-size exports get the same pattern.
    const unit = 6000 / long;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) grid[y * gw + x] = hash2(Math.floor(x * cs * unit / 2), Math.floor(y * cs * unit / 2)) - 0.5;
    for (let y = 0, o = 0; y < h; y++) {
      const gy = y / cs, y0 = gy | 0, fy = gy - y0;
      for (let x = 0; x < w; x++, o += 4) {
        const gx = x / cs, x0 = gx | 0, fx2 = gx - x0, i0 = y0 * gw + x0;
        const smoothN = (grid[i0] * (1 - fx2) + grid[i0 + 1] * fx2) * (1 - fy) + (grid[i0 + gw] * (1 - fx2) + grid[i0 + gw + 1] * fx2) * fy;
        const fine = hash2(Math.floor(x * unit), Math.floor(y * unit)) - 0.5;
        const L = lumOf(data, o) / 255, wgt = 1 - Math.min(1, Math.abs(L - 0.5) * 1.5);
        const v = ((1 - rough) * smoothN * 1.6 + rough * fine) * amp * (0.35 + 0.65 * wgt);
        data[o] += v; data[o + 1] += v; data[o + 2] += v;
      }
    }
  };
  E.lightLeak = function (img, style, amount) {
    const { w, h, data } = img, k = amount / 100;
    for (let y = 0, o = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++, o += 4) {
        const u = x / w;
        let r = 0, g = 0, b = 0, a = 0;
        if (style === 'warm') { a = Math.pow(Math.max(0, 1 - u * 1.6 - Math.abs(v - 0.45) * 0.5), 1.6); r = 1; g = 0.42; b = 0.12; }
        else if (style === 'edge') { const d = Math.hypot(1 - u, v); a = Math.pow(Math.max(0, 1 - d * 1.35), 1.4); r = 1; g = 0.72; b = 0.3; }
        else { const t = u * 0.8 + v * 0.6 - 0.75; a = Math.exp(-t * t * 40) * 0.9; const hh = (t + 0.2) * 900; r = 0.5 + 0.5 * Math.cos(hh * Math.PI / 180); g = 0.5 + 0.5 * Math.cos((hh - 120) * Math.PI / 180); b = 0.5 + 0.5 * Math.cos((hh - 240) * Math.PI / 180); }
        a *= k;
        if (a < 0.003) continue;
        data[o] = 255 - (255 - data[o]) * (1 - a * r); data[o + 1] = 255 - (255 - data[o + 1]) * (1 - a * g); data[o + 2] = 255 - (255 - data[o + 2]) * (1 - a * b);
      }
    }
  };
  E.dust = function (img, amount) {
    const { w, h, data } = img, long = Math.max(w, h);
    let s = 1234567;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const specks = Math.round(amount * 0.9), scratches = Math.round(amount / 25);
    for (let i = 0; i < specks; i++) {
      const cx = rnd() * w, cy = rnd() * h, rr = Math.max(0.6, (0.4 + rnd() * 1.6) * long / 2000), light = rnd() < 0.6, op = 0.35 + rnd() * 0.5;
      for (let y = Math.max(0, Math.floor(cy - rr)); y <= Math.min(h - 1, Math.ceil(cy + rr)); y++)
        for (let x = Math.max(0, Math.floor(cx - rr)); x <= Math.min(w - 1, Math.ceil(cx + rr)); x++) {
          const d = Math.hypot(x - cx, y - cy) / rr; if (d > 1) continue;
          const a = op * (1 - d * d), o = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) data[o + c] = light ? data[o + c] + (245 - data[o + c]) * a : data[o + c] * (1 - a * 0.85);
        }
    }
    for (let i = 0; i < scratches; i++) {
      let x = rnd() * w; const y0 = rnd() * h * 0.5, len = h * (0.2 + rnd() * 0.6), drift = (rnd() - 0.5) * 0.002 * w, op = 0.25 + rnd() * 0.3;
      for (let y = Math.floor(y0); y < Math.min(h, y0 + len); y++) {
        x += drift / h * 4; const xi = Math.round(x); if (xi < 0 || xi >= w) continue;
        const o = (y * w + xi) * 4; for (let c = 0; c < 3; c++) data[o + c] += (235 - data[o + c]) * op;
      }
    }
  };

  // ------------------------------------------------------------------ Healing (spot removal): heal and clone
  // Spots live in output coordinates (like masks): x, y = where to fix, sx, sy = where to copy from (0…1),
  // r = radius as a share of the long edge, f = feather 0–100, o = opacity 0–100.
  M.addDeskPart('heal', { list: [] }, o => {
    const list = (Array.isArray(o.list) ? o.list : []).slice(0, 200).filter(x => x && typeof x === 'object').map(x => ({
      t: x.t === 'clone' ? 'clone' : 'heal', x: num01(x.x, 0, 1, 0.5), y: num01(x.y, 0, 1, 0.5), sx: num01(x.sx, 0, 1, 0.5), sy: num01(x.sy, 0, 1, 0.5),
      r: num01(x.r, 0.002, 0.2, 0.02), f: num01(x.f, 0, 100, 50), o: num01(x.o, 0, 100, 100) }));
    const erase = (Array.isArray(o.erase) ? o.erase : []).slice(0, 40).filter(x => x && typeof x.p === 'string' && typeof x.bits === 'string').map(x => ({
      id: String(x.id || '').slice(0, 24), x0: num01(x.x0, 0, 1, 0), y0: num01(x.y0, 0, 1, 0), x1: num01(x.x1, 0, 1, 1), y1: num01(x.y1, 0, 1, 1),
      p: x.p.slice(0, 600000), bits: x.bits.slice(0, 40000), bw: num01(x.bw, 1, 256, 1) | 0, bh: num01(x.bh, 1, 256, 1) | 0,
      ...(typeof x.g === 'string' ? { g: x.g.slice(0, 16) } : {}) }));
    return list.length || erase.length ? (erase.length ? { list, erase } : { list }) : null;
  });
  // An AI Erase patch is made for the picture as it was framed then (crop, straighten, turns, perspective, lens,
  // Subject Perspective): its "g" is a short fingerprint of that framing. When the framing changes afterwards the
  // patch would land on different content (the garbled square on a re-cropped, straightened photo), so it is not
  // pasted and the AI Erase section asks to redo it.
  M.geoSig = p => {
    const d = p.desk || {}, src = JSON.stringify([p.aspect, p.aspectFlip, p.rotation, p.flipH, +p.straighten.toFixed(3), +p.cropL.toFixed(4), +p.cropT.toFixed(4), +p.cropR.toFixed(4), +p.cropB.toFixed(4), d.persp || null, d.lens || null, d.subj || null, d.crop || null]);
    let h1 = 5381; for (let i = 0; i < src.length; i++) h1 = ((h1 * 33) ^ src.charCodeAt(i)) >>> 0;
    return h1.toString(36);
  };
  M.eraseStale = (p, e) => !!(e && e.g && e.g !== M.geoSig(p));
  // AI Erase patches: JPEG data decoded by the render worker before it renders (E.patches: id → {w, h, data}).
  E.patches = E.patches || new Map();
  /** Pastes the AI Erase results into the photo (after the geometry, before the edits). */
  E.applyErase = function (img, list) {
    const { w, h, data } = img;
    for (const e of list) {
      const pt = E.patches.get(e.id); if (!pt) continue;
      const X0 = Math.max(0, Math.floor(e.x0 * w)), Y0 = Math.max(0, Math.floor(e.y0 * h)), X1 = Math.min(w, Math.ceil(e.x1 * w)), Y1 = Math.min(h, Math.ceil(e.y1 * h));
      const rw = X1 - X0, rh = Y1 - Y0; if (rw < 2 || rh < 2) continue;
      const a = E.sampleBits(M.unpackBits(e.bits, e.bw * e.bh), e.bw, e.bh, rw, rh, new Float32Array(rw * rh));
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
        const al = a[y * rw + x]; if (al <= 0.002) continue;
        const sx = clamp((x + 0.5) * pt.w / rw - 0.5, 0, pt.w - 1), sy = clamp((y + 0.5) * pt.h / rh - 0.5, 0, pt.h - 1), ix = sx | 0, iy = sy | 0, ix1 = Math.min(pt.w - 1, ix + 1), iy1 = Math.min(pt.h - 1, iy + 1), tx = sx - ix, ty = sy - iy;
        const o = ((Y0 + y) * w + X0 + x) * 4;
        for (let c = 0; c < 3; c++) {
          const p00 = pt.data[(iy * pt.w + ix) * 4 + c], p10 = pt.data[(iy * pt.w + ix1) * 4 + c], p01 = pt.data[(iy1 * pt.w + ix) * 4 + c], p11 = pt.data[(iy1 * pt.w + ix1) * 4 + c];
          const v = (p00 + (p10 - p00) * tx) * (1 - ty) + (p01 + (p11 - p01) * tx) * ty;
          data[o + c] = data[o + c] * (1 - al) + v * al;
        }
      }
    }
    return img;
  };
  E.heal = function (img, list) {
    const { w, h, data } = img, long = Math.max(w, h);
    for (const sp of list) {
      const R = Math.max(1.5, sp.r * long), cx = sp.x * w, cy = sp.y * h, dx = Math.round(sp.sx * w - cx), dy = Math.round(sp.sy * h - cy);
      const x0 = Math.max(0, Math.floor(cx - R) - 1), x1 = Math.min(w - 1, Math.ceil(cx + R) + 1), y0 = Math.max(0, Math.floor(cy - R) - 1), y1 = Math.min(h - 1, Math.ceil(cy + R) + 1);
      const pw = x1 - x0 + 1, ph = y1 - y0 + 1;
      if (pw < 2 || ph < 2) continue;
      // Copy of the source patch and the target patch (3 channels).
      const src = new Float32Array(pw * ph * 3), tgt = new Float32Array(pw * ph * 3);
      for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
        const tx = x0 + x, ty = y0 + y, sxp = clamp(tx + dx, 0, w - 1), syp = clamp(ty + dy, 0, h - 1), i = (y * pw + x) * 3, to = (ty * w + tx) * 4, so = (syp * w + sxp) * 4;
        for (let c = 0; c < 3; c++) { src[i + c] = data[so + c]; tgt[i + c] = data[to + c]; }
      }
      let out = src;
      if (sp.t === 'heal') {
        // Keep the source's texture, take the target's colour and brightness (low frequencies from the edge of the spot).
        const rr = Math.max(1, Math.round(R * 0.5)), lpS = new Float32Array(pw * ph * 3), lpT = new Float32Array(pw * ph * 3);
        for (let c = 0; c < 3; c++) {
          const a = new Float32Array(pw * ph), b = new Float32Array(pw * ph);
          for (let i = 0; i < pw * ph; i++) {
            const x = i % pw, y = (i / pw) | 0, d = Math.hypot(x0 + x - cx, y0 + y - cy);
            // Inside the spot the target is unknown (the blemish): use its rim instead.
            a[i] = src[i * 3 + c];
            b[i] = d < R * 0.85 ? NaN : tgt[i * 3 + c];
          }
          // Fill the hole of b with the average of its rim before blurring.
          let sum = 0, n = 0; for (let i = 0; i < b.length; i++) if (!isNaN(b[i])) { sum += b[i]; n++; }
          const avg = n ? sum / n : 128; for (let i = 0; i < b.length; i++) if (isNaN(b[i])) b[i] = avg;
          const la = blurL(blurL(a, pw, ph, rr), pw, ph, rr), lb = blurL(blurL(b, pw, ph, rr), pw, ph, rr);
          for (let i = 0; i < pw * ph; i++) { lpS[i * 3 + c] = la[i]; lpT[i * 3 + c] = lb[i]; }
        }
        out = new Float32Array(pw * ph * 3);
        for (let i = 0; i < out.length; i++) out[i] = src[i] - lpS[i] + lpT[i];
      }
      const feather = Math.max(0.02, sp.f / 100), op = sp.o / 100;
      for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
        const d = Math.hypot(x0 + x - cx, y0 + y - cy) / R;
        if (d >= 1) continue;
        const a = op * (1 - smooth(1 - feather, 1, d)), i = (y * pw + x) * 3, o = ((y0 + y) * w + x0 + x) * 4;
        for (let c = 0; c < 3; c++) data[o + c] = data[o + c] * (1 - a) + out[i + c] * a;
      }
    }
  };

  const render = E.render;
  E.render = function (src, p, stats, detail = true) {
    const fx0 = p.desk && p.desk.fx ? M.desk(p).fx : null;
    // The desktop grain replaces the phone grain when it is used.
    const img = render(src, fx0 && fx0.grain ? Object.assign({}, p, { grain: 0 }) : p, stats, detail);
    if (p.desk) {
      const d = M.desk(p);
      if (p.desk.heal && d.heal.list.length) E.heal(img, d.heal.list);
      if (p.desk.point && d.point.list.length) E.pointColor(img, d.point.list);
      if (p.desk.grade && M.gradeActive(p)) E.colorGrade(img, d.grade);
      if (d.masks.list.length) E.applyMasks(img, d.masks.list);
      if (p.desk.tex && d.tex.amount && detail) E.texture(img, d.tex.amount);
      if (fx0) {
        if (fx0.hal) E.halation(img, fx0.hal);
        if (fx0.leak !== 'off' && fx0.leakAmt) E.lightLeak(img, fx0.leak, fx0.leakAmt);
        if (fx0.dust) E.dust(img, fx0.dust);
        if (fx0.grain && detail) E.deskGrain(img, fx0);
      }
    }
    return img;
  };

  // ------------------------------------------------------------------ Upright (line detection)
  /** Finds rotation / vertical / horizontal angles (degrees) that make the photo's lines straight. */
  E.detectUpright = function (src, mode, weightAt) {
    // 1. Small grey copy.
    // (Averaged over each block, not every n-th pixel: the jagged copy made leaning lines look more upright than they
    // are, so Auto under-corrected by 15 % even on clean lines.)
    const k = Math.min(1, 640 / Math.max(src.w, src.h)), w = Math.max(8, Math.round(src.w * k)), h = Math.max(8, Math.round(src.h * k));
    const g = new Float32Array(w * h), d = src.data, cnt = new Float32Array(w * h);
    for (let sy = 0; sy < src.h; sy++) { const y = Math.min(h - 1, (sy * k) | 0); for (let sx = 0; sx < src.w; sx++) {
      const x = Math.min(w - 1, (sx * k) | 0), o = (sy * src.w + sx) * 4, i = y * w + x;
      g[i] += 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]; cnt[i]++;
    } }
    for (let i = 0; i < w * h; i++) g[i] /= cnt[i] || 1;
    // 2. Gradients and structure tensor (only clear, straight edges count).
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      // Scharr kernel: measures edge angles evenly in every direction (Sobel leans small angles towards upright).
      gx[i] = (3 * g[i - w + 1] + 10 * g[i + 1] + 3 * g[i + w + 1]) - (3 * g[i - w - 1] + 10 * g[i - 1] + 3 * g[i + w - 1]);
      gy[i] = (3 * g[i + w - 1] + 10 * g[i + w] + 3 * g[i + w + 1]) - (3 * g[i - w - 1] + 10 * g[i - w] + 3 * g[i - w + 1]);
    }
    const pts = [], R = 3;
    const mags = [];
    for (let i = 0; i < w * h; i += 3) mags.push(Math.hypot(gx[i], gy[i]));
    mags.sort((a, b) => a - b);
    const thr = Math.max(160, mags[Math.floor(mags.length * 0.9)] || 0);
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
      const wa = weightAt ? weightAt((x + 0.5) / w, (y + 0.5) / h) : 1;
      if (wa < 0.3) continue;
      pts.push({ a: (x + 0.5 - w / 2) / u, b: (y + 0.5 - h / 2) / u, tx, ty, vert, wgt: Math.min(m, thr * 4) * wa });
    }
    if (pts.length < 30) return { r: 0, v: 0, h: 0, found: false };
    // Subject mode needs enough straight edges on the subject itself: a small person among palm trees gave
    // rotate +9° / vertical +36° and a wrecked photo.
    const subjectMode = mode === 'subject';
    if (subjectMode && pts.length < 80) return { r: 0, v: 0, h: 0, found: false };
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
      // Robust: an edge counts fully when it is close to straight and fades out when it is far off, so text, branches
      // and people (edges that never line up) cannot outvote the building's lines (they made Auto give up).
      const p1 = [0, 0], p2 = [0, 0], S0 = (3 * DEG) * (3 * DEG);
      let c = 0, n = 0;
      for (const q of pts) {
        if (q.vert ? !useV : !useH) continue;
        fwd(q.a, q.b, p1); fwd(q.a + q.tx * 0.01, q.b + q.ty * 0.01, p2);
        const dxv = p2[0] - p1[0], dyv = p2[1] - p1[1], l = Math.hypot(dxv, dyv) || 1;
        const s = q.vert ? dxv / l : dyv / l, dev = s * s;
        c += q.wgt * dev / (dev + S0); n += q.wgt;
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
    if (mode === 'subject') mode = 'vertical';
    const useV = true, useH = mode === 'full' || mode === 'auto' || mode === 'level';
    if (mode === 'level') {
      r = search(t => cost(t, 0, 0, true, true), -15, 15, 0.5);
    } else {
      // Rotation and vertical together on a grid (one at a time got stuck halfway on busy photos), then finer.
      const joint = (rLo, rHi, rStep, vLo, vHi, vStep) => {
        let bc = Infinity;
        for (let tr = rLo; tr <= rHi + 1e-9; tr += rStep) for (let tv = vLo; tv <= vHi + 1e-9; tv += vStep) {
          const c = cost(tr, tv, hh, true, useH); if (c < bc) { bc = c; r = tr; v = tv; }
        }
      };
      joint(-15, 15, 1, -35, 35, 1);
      joint(r - 1, r + 1, 0.25, v - 1, v + 1, 0.25);
      joint(r - 0.25, r + 0.25, 0.05, v - 0.25, v + 0.25, 0.05);
      if (mode === 'full' || mode === 'auto') {
        hh = search(t => cost(r, v, t, false, true), -30, 30, 1);
        joint(r - 0.5, r + 0.5, 0.1, v - 0.5, v + 0.5, 0.1);
      }
      // Only keep a correction that clearly helps (with the robust cost, a few percent better is already clear).
      const base = cost(r, 0, 0, true, false);
      if (cost(r, v, 0, true, false) > base * 0.97) v = 0;
      if (hh && cost(r, v, hh, false, true) > cost(r, v, 0, false, true) * 0.97) hh = 0;
      // Auto: buildings fully upright (it barely corrected before), sideways perspective only partly, as Lightroom.
      if (mode === 'auto') { hh *= 0.6; }
    }
    if (subjectMode) {
      // Keep it only when it clearly straightens the subject, and within what a lens can plausibly have tilted.
      const before = cost(0, 0, 0, true, false), after = cost(r, v, 0, true, false);
      if (Math.abs(r) > 10 || Math.abs(v) > 25 || after > before * 0.85) return { r: 0, v: 0, h: 0, found: false };
    }
    const round1 = x => Math.round(x * 10) / 10;
    return { r: round1(r), v: round1(v), h: round1(hh), found: true };
  };
})(typeof self !== 'undefined' ? self : this);
