/* Lumora Film desktop — AI Cull (offline): blur (variance of the Laplacian), eyes closed (YuNet eye points +
   a measure of the dark iris inside each eye crop), similar groups (perceptual hash + time) and the best of
   each group. Nothing changes until you choose “Reject blurry & eyes closed” or “Pick best of each group”. */
'use strict';

D.cull = null; // { running, done, total, tags: Map(id → { blur, eyes, group, best, n }), groups: [[ids]] }
const CULL_EDGE = 1024;
function grayOf(img) {
  const d = new Uint8ClampedArray(img.buf || img.data.buffer), n = img.w * img.h, g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return g;
}
/** Sharpness: variance of the Laplacian (on the faces if there are any, else the whole picture). */
function laplacianVar(g, w, h, box) {
  const x0 = Math.max(1, box ? box[0] | 0 : 1), y0 = Math.max(1, box ? box[1] | 0 : 1), x1 = Math.min(w - 2, box ? box[2] | 0 : w - 2), y1 = Math.min(h - 2, box ? box[3] | 0 : h - 2);
  let s = 0, s2 = 0, n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x, v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += v; s2 += v * v; n++;
  }
  return n ? s2 / n - (s / n) * (s / n) : 0;
}
/** 64-bit difference hash of a 9×8 grey picture. */
function dHash(g, w, h) {
  const out = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
    let s = 0, n = 0;
    const xa = Math.floor(x * w / 9), xb = Math.floor((x + 1) * w / 9), ya = Math.floor(y * h / 8), yb = Math.floor((y + 1) * h / 8);
    for (let yy = ya; yy < yb; yy += 2) for (let xx = xa; xx < xb; xx += 2) { s += g[yy * w + xx]; n++; }
    out.push(n ? s / n : 0);
  }
  const bits = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(out[y * 9 + x] > out[y * 9 + x + 1] ? 1 : 0);
  return bits;
}
const hamming = (a, b) => a.reduce((s, v, i) => s + (v !== b[i] ? 1 : 0), 0);
/** How open one eye looks (0 closed … 1 open): the iris/pupil is a compact dark blob; a closed eye is a thin dark line. */
function eyeOpenness(g, w, h, cx, cy, size) {
  const r = Math.max(4, size / 2), x0 = Math.max(0, Math.round(cx - r)), x1 = Math.min(w - 1, Math.round(cx + r)), y0 = Math.max(0, Math.round(cy - r * 0.7)), y1 = Math.min(h - 1, Math.round(cy + r * 0.7));
  let s = 0, s2 = 0, n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const v = g[y * w + x]; s += v; s2 += v * v; n++; }
  if (n < 16) return 1;
  const mean = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mean * mean)), thr = mean - 0.8 * sd;
  let minY = Infinity, maxY = -1, minX = Infinity, maxX = -1, dark = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g[y * w + x] < thr) { dark++; if (y < minY) minY = y; if (y > maxY) maxY = y; if (x < minX) minX = x; if (x > maxX) maxX = x; }
  if (!dark || sd < 6) return 0.5; // flat (no contrast): can't tell
  const hgt = maxY - minY + 1, wid = maxX - minX + 1, fill = dark / (hgt * wid);
  // Open: dark area is tall-ish and filled (round iris). Closed: wide, very thin line.
  return clamp((hgt / wid) * 2.2 * (0.5 + fill), 0, 1);
}
async function cullImage(it) {
  const { img } = await decodeBlob(it.blob, CULL_EDGE);
  const c = imgToCanvas(img), w = c.width, hh = c.height;
  const px = pixelsOf(c, w, hh);
  return { w, h: hh, data: px.data };
}
async function facesOf(px) {
  const k = Math.min(640 / px.w, 640 / px.h), tw = Math.round(px.w * k), th = Math.round(px.h * k);
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 640;
  const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 640, 640);
  g.drawImage(imgToCanvas({ w: px.w, h: px.h, buf: px.data.buffer }), 0, 0, tw, th);
  const d = g.getImageData(0, 0, 640, 640);
  try {
    const r = await aiRun('yunet', { w: 640, h: 640, buf: d.data.buffer });
    return (r.faces || []).map(f => ({ box: [f.x1 / k, f.y1 / k, f.x2 / k, f.y2 / k], eyes: [f.pts[0], f.pts[1]].map(p => [p[0] / k, p[1] / k]), score: f.score }));
  } catch (e) { if (e && e.code === 'NOMODEL' || e && e.code === 'NOAI') D.cullNoFaces = true; return []; }
}
async function runCull() {
  const list = libVisible().filter(it => it.blob);
  if (!list.length || (D.cull && D.cull.running)) return;
  const C = D.cull = { running: true, done: 0, total: list.length, tags: new Map(), groups: [] };
  D.cullNoFaces = false;
  render();
  const info = [];
  for (const it of list) {
    if (D.cull !== C) return;
    try {
      const px = await cullImage(it), g = grayOf(px);
      const faces = (await facesOf(px)).filter(f => (f.box[2] - f.box[0]) > px.w * 0.04);
      const sharp = faces.length ? Math.max(...faces.map(f => laplacianVar(g, px.w, px.h, f.box))) : laplacianVar(g, px.w, px.h);
      let eyesClosed = false;
      if (faces.length) {
        const shut = faces.map(f => { const fw = f.box[2] - f.box[0]; return f.eyes.map(e => eyeOpenness(g, px.w, px.h, e[0], e[1], fw * 0.22)).every(o => o < 0.28); });
        eyesClosed = shut.some(Boolean);
      }
      info.push({ it, sharp, eyesClosed, hash: dHash(g, px.w, px.h), t: takenAt(it), faces: faces.length });
    } catch (e) { console.warn('[cull]', it.name, e && e.message); }
    C.done++;
    const el = document.getElementById('cullprog'); if (el) el.textContent = 'Looking at ' + C.done + ' of ' + C.total + '…'; else render();
  }
  // Blurry: much softer than the others (and soft in absolute terms).
  const sh = info.map(x => x.sharp).sort((a, b) => a - b), median = sh[Math.floor(sh.length / 2)] || 0;
  info.forEach(x => { x.blur = x.sharp < Math.max(18, median * 0.3); });
  // Similar groups: shot within a minute of each other and look alike.
  const byTime = info.slice().sort((a, b) => a.t - b.t);
  let cur = [];
  const flush = () => { if (cur.length > 1) C.groups.push(cur.slice()); cur = []; };
  byTime.forEach(x => { const prev = cur[cur.length - 1]; if (prev && Math.abs(x.t - prev.t) <= 60000 && hamming(prev.hash, x.hash) <= 14) cur.push(x); else { flush(); cur.push(x); } });
  flush();
  info.forEach(x => C.tags.set(x.it.id, { blur: x.blur, eyes: x.eyesClosed }));
  C.groups.forEach(gr => {
    const best = gr.filter(x => !x.blur && !x.eyesClosed).sort((a, b) => b.sharp - a.sharp)[0] || gr.slice().sort((a, b) => b.sharp - a.sharp)[0];
    gr.forEach(x => { const t = C.tags.get(x.it.id); t.group = true; t.n = gr.length; t.best = x === best; });
  });
  C.groups = C.groups.map(gr => gr.map(x => x.it.id));
  C.running = false;
  render();
}
function cullSummary() {
  const C = D.cull; if (!C) return '';
  if (C.running) return 'Looking at ' + C.done + ' of ' + C.total + '…';
  let b = 0, e = 0; C.tags.forEach(t => { if (t.blur) b++; else if (t.eyes) e++; });
  return b + ' blurry · ' + e + ' eyes closed · ' + plural(C.groups.length, 'group', 'groups') + ' of similar shots — best of each marked ★. Nothing changes until you choose.' + (D.cullNoFaces ? ' (Face check not available in this build.)' : '');
}
function cullBanner() {
  const C = D.cull; if (!C) return null;
  return h('div', { class: 'd-cullbar', role: 'status' },
    h('span', { class: 'd-cap', style: { color: '#DCE6F5' } }, 'AI Cull'), h('span', { class: 'd-grow', id: 'cullprog' }, cullSummary()),
    C.running ? null : [
      h('button', { class: 'd-btn', onclick: () => { const ids = [...C.tags].filter(([, t]) => t.blur || t.eyes).map(([id]) => id); setFlag(-1, S.studio.filter(it => ids.includes(it.id))); } }, 'Reject blurry & eyes closed'),
      h('button', { class: 'd-btn', onclick: () => { const ids = [...C.tags].filter(([, t]) => t.best).map(([id]) => id); if (ids.length) setFlag(1, S.studio.filter(it => ids.includes(it.id))); else toast('No groups of similar shots'); } }, 'Pick best of each group')],
    h('button', { class: 'd-muted', 'aria-label': 'Close AI Cull', onclick: () => { D.cull = null; render(); } }, '✕'));
}
/** The tag shown on a cell after AI Cull. */
function cullTag(it) {
  const t = D.cull && !D.cull.running ? D.cull.tags.get(it.id) : null;
  if (!t) return null;
  const [text, col] = t.blur ? ['BLURRY', '#C2552B'] : t.eyes ? ['EYES CLOSED', '#C2552B'] : t.best ? ['★ BEST OF ' + t.n, '#2F7A45'] : t.group ? ['SIMILAR', '#4A5A73'] : [null];
  return text ? h('div', { class: 'd-culltag', style: { background: col } }, text) : null;
}
