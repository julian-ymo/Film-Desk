/* Lumora Film desktop — View & Compare (Library loupe): one photo large (Fit/100/200/400 %, click to zoom,
   navigator, info overlay, rating and flags, filmstrip), or Select vs Candidate side by side (zoom both
   together, Swap, Candidate wins, previous / next candidate). Opened from the Library with E / C. */
'use strict';

D.loupe = null; // { mode: 'view'|'compare', cur, cand, zoom: 'fit'|1|2|4, sync, info, focus: {x,y}, note }
// ------------------------------------------------------------------ developed pictures for the loupe
const loupeCache = new Map(); // id → { key, cv, full }
let loupeBusy = Promise.resolve();
const loupeKey = (it, full) => (full ? 'F' : 'P') + JSON.stringify(it.params || null);
/** Develops a photo with its edits: about 2048 px first, the full size when zoomed in. */
function loupeImage(it, full) {
  const c = loupeCache.get(it.id), key = loupeKey(it, full);
  if (c && (c.key === key || (!full && c.key === loupeKey(it, true)))) return c.cv;
  if (c && c.pending === key) return c.cv || null;
  const entry = Object.assign(c || {}, { pending: key });
  loupeCache.set(it.id, entry);
  loupeBusy = loupeBusy.then(async () => {
    try {
      const p = it.params || M.defaults();
      let src, k;
      if (it.raw || await isRawBlob(it.blob)) {
        const dev = await developRaw(it.blob, full ? 0 : 2048, 0);
        src = dev.img; k = src.w / (dev.fullW || src.w);
      } else {
        const bmp = await bitmapOf(it.blob), fullW = bmpW(bmp), fullH = bmpH(bmp);
        k = full ? 1 : Math.min(1, 2048 / Math.max(fullW, fullH));
        src = pixelsOf(bmp, Math.max(1, Math.round(fullW * k)), Math.max(1, Math.round(fullH * k)));
        if (bmp.close) bmp.close();
      }
      const sw = src.w, sh = src.h;
      const [bw, bh] = p.rotation % 180 === 0 ? [sw, sh] : [sh, sw], r = M.cropRect(p, bw, bh);
      const tw = Math.max(1, Math.round((r[2] - r[0]) * bw)), th = Math.max(1, Math.round((r[3] - r[1]) * bh));
      const res = await W.run('export', { type: 'export', img: packImg(src), params: p, stats: null, tw, th, sharpen: 'Off' }, [src.data.buffer]);
      const cv = imgToCanvas(res.img);
      cv._full = { w: Math.round(tw / k), h: Math.round(th / k) };
      Object.assign(entry, { key, cv, pending: null });
      if (loupeCache.size > 6) { const first = loupeCache.keys().next().value; if (first !== it.id) loupeCache.delete(first); }
      if (D.loupe) drawLoupe();
    } catch (e) { entry.pending = null; console.warn('[loupe]', e && e.message); }
  });
  return c && c.cv ? c.cv : null;
}

// ------------------------------------------------------------------ open / close
function openLoupe(mode) {
  const list = libVisible();
  if (!list.length) return;
  const sel = list.filter(it => S.selection.has(it.id));
  const cur = (sel[0] || list.find(it => it.id === D.libAnchor) || list[0]).id;
  let cand = sel[1] ? sel[1].id : null;
  if (!cand) { const i = list.findIndex(it => it.id === cur); cand = (list[i + 1] || list[i - 1] || list[i]).id; }
  D.loupe = { mode, cur, cand, zoom: 'fit', sync: true, info: true, focus: { x: 0.5, y: 0.5 }, note: '', survey: (sel.length > 1 ? sel : list.slice(list.findIndex(it => it.id === cur), list.findIndex(it => it.id === cur) + 4)).slice(0, 6).map(it => it.id) };
  render();
}
function closeLoupe() {
  if (!D.loupe) return;
  S.selection = new Set([D.loupe.cur]); D.libAnchor = D.loupe.cur;
  D.loupe = null; render();
  const c = document.querySelector('[data-cell="' + D.libAnchor + '"]'); if (c) c.scrollIntoView({ block: 'nearest' });
}
const loupeList = () => libVisible();
function loupeStep(d) {
  const L = D.loupe, list = loupeList(), key = L.mode === 'compare' ? 'cand' : 'cur';
  let i = list.findIndex(it => it.id === L[key]);
  for (let n = 0; n < list.length; n++) {
    i = (i + d + list.length) % list.length;
    if (L.mode !== 'compare' || list[i].id !== L.cur) break;
  }
  if (list[i]) { L[key] = list[i].id; L.note = ''; render(); }
}
/** The photo rating / flag keys act on: the candidate while comparing, else the one shown. */
const loupeTarget = () => itemById(D.loupe.mode === 'compare' ? D.loupe.cand : D.loupe.cur);
function loupeZoom(z, at, paneBox) {
  const L = D.loupe;
  if (z !== 'fit' && at && paneBox) L.focus = { x: clamp(at.x, 0, 1), y: clamp(at.y, 0, 1) };
  L.zoom = z; render();
}

// ------------------------------------------------------------------ the screen
function loupeView() {
  const L = D.loupe, compare = L.mode === 'compare';
  const zooms = [['fit', 'Fit'], [1, '100%'], [2, '200%'], [4, '400%']];
  const top = h('div', { class: 'd-bar d-loupebar' },
    h('button', { class: 'd-amber', style: { fontSize: '13px' }, onclick: closeLoupe }, '‹ Library'), h('span', { class: 'd-kbd' }, 'Esc'),
    h('div', { class: 'd-seg' }, [['view', 'View', 'E'], ['compare', 'Compare', 'C'], ['survey', 'Survey', 'N']].map(([m, t, k]) => h('button', { class: L.mode === m ? 'on' : '', onclick: () => { L.mode = m; render(); } }, t, ' ', h('span', { class: 'd-kbd' }, k)))),
    h('span', { class: 'd-muted', style: { fontSize: '12px' } }, 'Zoom'),
    h('div', { class: 'd-seg' }, zooms.map(([z, t]) => h('button', { class: L.zoom === z ? 'on' : '', onclick: () => loupeZoom(z) }, t))), h('span', { class: 'd-kbd' }, 'Z'),
    compare ? tick('Zoom both together', L.sync, v => { L.sync = v; render(); }) : null,
    h('div', { class: 'd-grow' }),
    h('button', { class: 'd-btn' + (L.info ? ' on' : ''), onclick: () => { L.info = !L.info; render(); } }, 'Info ', h('span', { class: 'd-kbd' }, 'I')),
    h('button', { class: 'd-btn', onclick: () => { const id = loupeTarget().id; D.loupe = null; openInEditor(id, 'pro'); } }, 'Edit ', h('span', { class: 'd-kbd' }, 'D')));
  const panes = L.mode === 'survey' ? (L.survey || [L.cur]).map(id => pane(id, '', false)) : compare ? [pane(L.cur, 'SELECT', L.sync), pane(L.cand, 'CANDIDATE', true)] : [pane(L.cur, '', true)];
  const cbar = compare ? h('div', { class: 'd-row d-comparebar' },
    h('button', { class: 'd-btn', onclick: () => loupeStep(-1) }, '← Previous candidate'),
    h('button', { class: 'd-btn', onclick: () => { [L.cur, L.cand] = [L.cand, L.cur]; L.note = 'Swapped'; render(); } }, '⇄ Swap'),
    h('button', { class: 'd-btn amber', onclick: () => { const was = itemById(L.cand); L.cur = L.cand; loupeStep(1); L.note = (was ? was.name : '') + ' is now the Select — keep comparing'; render(); } }, 'Candidate wins → make it the Select'),
    h('button', { class: 'd-btn', onclick: () => loupeStep(1) }, 'Next candidate →'),
    h('span', { class: 'd-muted', style: { fontSize: '12px' } }, L.note || 'Click a photo in the strip to compare it')) : null;
  return h('div', { class: 'd-body d-loupe' }, h('div', { class: 'd-center' }, top, h('div', { class: 'd-panes' + (compare ? ' two' : '') + (L.mode === 'survey' ? ' survey' : '') }, panes), cbar, loupeStrip()));
}
function pane(id, role, zoomOn) {
  const it = itemById(id), L = D.loupe;
  if (!it) return h('div', { class: 'd-pane' });
  const Lb = libOf(it), e = Lb.exif || {};
  const wrap = h('div', { class: 'd-panebox', 'data-pane': String(id), 'data-zoom': zoomOn ? '1' : '0' });
  const head = h('div', { class: 'd-panehead' },
    role ? h('span', { class: 'd-tag', style: { position: 'static', background: role === 'SELECT' ? '#EDEDEA' : '#F2A33A', color: '#141415', fontWeight: 700 } }, role) : null,
    h('span', { class: 'd-mono', style: { fontSize: '12px' } }, it.name + (Lb.vc != null ? ' (copy ' + virtualCopyNumber(it) + ')' : '')),
    h('div', { class: 'd-grow' }),
    [1, 2, 3, 4, 5].map(n => h('button', { class: 'd-star sm' + (n <= Lb.r ? ' on' : ''), 'aria-label': 'Rate ' + n, onclick: () => setRating(n, [it], true) }, '★')),
    h('button', { class: 'd-btn sm' + (Lb.f === 1 ? ' on' : ''), onclick: () => setFlag(Lb.f === 1 ? 0 : 1, [it]) }, '⚑ Pick'),
    h('button', { class: 'd-btn sm' + (Lb.f === -1 ? ' on rej' : ''), onclick: () => setFlag(Lb.f === -1 ? 0 : -1, [it]) }, '✕ Reject'));
  const info = L.info ? h('div', { class: 'd-paneinfo d-mono' },
    [cameraText(e), e.lens, [exposureText(e.exp), e.fn ? 'f/' + e.fn : '', e.iso ? 'ISO ' + e.iso : ''].filter(Boolean).join(' · ')].filter(Boolean).join(' · ') || it.name, h('br'),
    [e.time ? dateText(e.time) + ' ' + timeText(e.time) : '', (zoomOn && L.zoom !== 'fit' ? Math.round(L.zoom * 100) + '%' : 'Fit')].filter(Boolean).join(' · ')) : null;
  const nav = h('canvas', { class: 'd-loupenav' });
  const box = h('div', { class: 'd-pane' }, head, wrap, info, nav);
  bindPane(wrap, it, zoomOn);
  return box;
}
function bindPane(wrap, it, zoomOn) {
  let down = null;
  wrap.addEventListener('pointerdown', e => { if (e.button !== 0) return; down = { x: e.clientX, y: e.clientY, f: Object.assign({}, D.loupe.focus), moved: false }; try { wrap.setPointerCapture(e.pointerId); } catch (_) { } });
  wrap.addEventListener('pointermove', e => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) down.moved = true;
    const g = wrap._g;
    if (down.moved && g && g.zoomed) { D.loupe.focus = { x: clamp(down.f.x - dx / g.w, 0, 1), y: clamp(down.f.y - dy / g.h, 0, 1) }; drawLoupe(); }
  });
  wrap.addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!d || d.moved) return;
    const g = wrap._g; if (!g) return;
    const r = wrap.getBoundingClientRect(), fx = (e.clientX - r.left - g.left) / g.w, fy = (e.clientY - r.top - g.top) / g.h;
    if (D.loupe.zoom === 'fit') loupeZoom(1, { x: fx, y: fy }, true); else loupeZoom('fit');
  });
  wrap.addEventListener('wheel', e => {
    e.preventDefault();
    const steps = ['fit', 1, 2, 4], i = steps.indexOf(D.loupe.zoom), n = steps[clamp(i + (e.deltaY < 0 ? 1 : -1), 0, 3)];
    if (n !== D.loupe.zoom) { const g = wrap._g, r = wrap.getBoundingClientRect(); loupeZoom(n, g ? { x: (e.clientX - r.left - g.left) / g.w, y: (e.clientY - r.top - g.top) / g.h } : null, true); }
  }, { passive: false });
}
/** Draws each pane's picture at the zoom (asks for the full-size version when zoomed in). */
function drawLoupe() {
  const L = D.loupe; if (!L) return;
  document.querySelectorAll('.d-panebox').forEach(wrap => {
    const it = itemById(+wrap.dataset.pane); if (!it) return;
    const zoomOn = wrap.dataset.zoom === '1', z = zoomOn ? L.zoom : 'fit';
    const cv = loupeImage(it, z !== 'fit') || null;
    let img = wrap.querySelector('canvas.v');
    const thumb = S.thumbs.get(it.id);
    if (!cv && !img) {
      if (!wrap.querySelector('img') && thumb) wrap.append(h('img', { class: 'v', src: thumb, alt: '' }));
      ensureThumb(it.id);
    }
    const src = cv || wrap.querySelector('img.v');
    if (!src) return;
    if (cv && cv !== img) { if (img) img.remove(); const old = wrap.querySelector('img.v'); if (old) old.remove(); img = h('canvas', { class: 'v' }); img.width = cv.width; img.height = cv.height; img.getContext('2d').drawImage(cv, 0, 0); img._full = cv._full; wrap.append(img); }
    const el = img || src;
    const pw = el.width || el.naturalWidth || 1, ph = el.height || el.naturalHeight || 1;
    const full = (el._full) || { w: pw, h: ph };
    const W2 = wrap.clientWidth, H2 = wrap.clientHeight, fitW = Math.min(W2 - 20, (H2 - 20) * pw / ph);
    let w = fitW;
    if (z !== 'fit') w = full.w * z / (window.devicePixelRatio || 1);
    const hh = w * ph / pw, zoomed = w > fitW + 1;
    const place = (size, room, c) => size <= room ? (room - size) / 2 : clamp(room / 2 - c * size, room - size, 0);
    const left = place(w, W2, L.focus.x), top = place(hh, H2, L.focus.y);
    Object.assign(el.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: hh + 'px' });
    wrap._g = { left, top, w, h: hh, zoomed };
    wrap.classList.toggle('zoomed', zoomed);
    const nav = wrap.parentNode.querySelector('.d-loupenav');
    if (nav) {
      nav.style.display = zoomed ? 'block' : 'none';
      if (zoomed) {
        const NW = 120, NH = Math.round(NW * ph / pw), ctx = dprCanvas(nav, NW, NH);
        ctx.drawImage(el, 0, 0, NW, NH);
        ctx.strokeStyle = '#F2A33A'; ctx.lineWidth = 1.5; ctx.strokeRect(-left / w * NW, -top / hh * NH, W2 / w * NW, H2 / hh * NH);
      }
    }
  });
}
function loupeStrip() {
  const L = D.loupe, list = loupeList();
  return h('div', { class: 'd-strip d-loupestrip', 'data-keep': 'loupestrip' },
    list.map(it => {
      ensureThumb(it.id);
      const Lb = libOf(it), url = S.thumbs.get(it.id), cur = it.id === L.cur, cand = L.mode === 'compare' && it.id === L.cand;
      return h('button', { class: (cur ? 'cur ' : '') + (cand ? 'cand' : ''), style: { opacity: Lb.f === -1 ? 0.45 : 1 }, 'aria-label': it.name,
        onclick: () => { if (L.mode === 'compare') { if (it.id !== L.cur) { L.cand = it.id; L.note = ''; } } else L.cur = it.id; render(); } },
        url ? h('img', { src: url, alt: '' }) : null,
        Lb.r ? h('span', { class: 'st d-mono' }, '★'.repeat(Lb.r)) : null,
        Lb.f ? h('span', { class: 'fl d-mono ' + (Lb.f === 1 ? 'pick' : 'rej') }, Lb.f === 1 ? 'PICK' : 'REJ') : null);
    }),
    h('span', { class: 'd-mono d-muted d-loupehint' }, '← → next photo · 1–5 rate · P pick · X reject', h('br'), 'Space zoom · C compare · E view'));
}
function loupeOnKey(e) {
  const L = D.loupe; if (!L) return false;
  const k = e.key.toLowerCase();
  const t = loupeTarget();
  if (k === 'escape') closeLoupe();
  else if (k === 'arrowright' || k === 'arrowleft') loupeStep(k === 'arrowright' ? 1 : -1);
  else if (k === 'e') { L.mode = 'view'; render(); }
  else if (k === 'n') { L.mode = 'survey'; render(); }
  else if (k === 'c') { L.mode = 'compare'; if (L.cand === L.cur) loupeStep(1); render(); }
  else if (k === ' ' || k === 'z') loupeZoom(L.zoom === 'fit' ? 1 : 'fit');
  else if (k === 'i') { L.info = !L.info; render(); }
  else if (k === 'd') { D.loupe = null; openInEditor(t.id, 'pro'); }
  else if (/^[0-5]$/.test(k)) setRating(+k, [t]);
  else if (k === 'p' || k === 'x' || k === 'u') setFlag(k === 'p' ? 1 : k === 'x' ? -1 : 0, [t]);
  else if ({ '6': 1, '7': 1, '8': 1, '9': 1 }[k]) setLabel({ '6': 'red', '7': 'yellow', '8': 'green', '9': 'blue' }[k], [t]);
  else return false;
  e.preventDefault();
  return true;
}
window.addEventListener('resize', () => { if (D.loupe) requestAnimationFrame(drawLoupe); });
