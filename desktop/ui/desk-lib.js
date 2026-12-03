/* Lumora Film desktop — Library data: rating, flag, colour label, keywords, virtual copies, stacks, albums and
   smart albums. Each photo keeps its own Library data in `it.lib` (saved with the photo in IndexedDB); the
   album list and smart-album rules live in localStorage. Recipes/edits stay untouched (params), so photos
   remain compatible with the Android/web app. */
'use strict';

const LIB_VERSION = 1;
const LABELS = [['red', '#D9534F', 'Red'], ['yellow', '#E5C84A', 'Yellow'], ['green', '#5FB35F', 'Green'], ['blue', '#4F7FD9', 'Blue'], ['purple', '#8A5FD0', 'Purple']];
const LABEL_COLOR = Object.fromEntries(LABELS.map(l => [l[0], l[1]]));

/** A photo's Library data, always complete (older items are migrated the first time they are read).
 *  r: rating 0–5 · f: flag 1 pick / −1 reject / 0 none · l: colour label or null · kw: keywords ·
 *  vc: id of the original when this is a virtual copy · stack: stack id or null · top: shown on top of its stack ·
 *  al: album ids · path: where the original file is on disk (when known) · exif: camera info (when read). */
function libNormalize(x) {
  x = x && typeof x === 'object' ? x : {};
  const r = Math.round(Number(x.r) || 0);
  return {
    v: LIB_VERSION,
    r: r < 0 ? 0 : r > 5 ? 5 : r,
    f: x.f === 1 || x.f === -1 ? x.f : 0,
    l: LABEL_COLOR[x.l] ? x.l : null,
    kw: Array.isArray(x.kw) ? Array.from(new Set(x.kw.map(k => String(k).trim()).filter(Boolean))) : [],
    vc: x.vc != null ? x.vc : null,
    stack: x.stack != null ? x.stack : null,
    top: !!x.top,
    al: Array.isArray(x.al) ? x.al.slice() : [],
    path: typeof x.path === 'string' ? x.path : null,
    exif: x.exif && typeof x.exif === 'object' ? x.exif : null,
  };
}
const libOf = it => (it.lib && it.lib.v === LIB_VERSION ? it.lib : (it.lib = libNormalize(it.lib)));

// The web engine's storeItem/loadStudio know nothing about `lib`: replace them with versions that keep it.
// eslint-disable-next-line no-global-assign
storeItem = function (it) {
  return DB.put({ id: it.id, name: it.name, added: it.added, params: it.params ? M.toJson(it.params) : null, blob: it.blob, thumb: it.thumb || null, raw: !!it.raw, lib: libOf(it) })
    .catch(() => toast('Could not save to the Library storage — the disk may be full'));
};
// eslint-disable-next-line no-global-assign
loadStudio = async function () {
  try { await DB.open(); } catch (e) { toast('Storage is blocked, so photos are kept only until you close the app.'); }
  const all = (await DB.all().catch(() => null)) || [];
  all.sort((a, b) => b.added - a.added);
  let migrated = 0;
  S.studio = all.map(it => {
    const x = { id: it.id, name: it.name, added: it.added, params: it.params ? M.fromJson(it.params) : null, blob: it.blob, thumb: it.thumb || null, raw: !!it.raw, lib: it.lib || null };
    if (!x.lib || x.lib.v !== LIB_VERSION) { libOf(x); migrated++; x.migrate = true; }
    return x;
  });
  // Virtual copies whose original is gone become normal photos.
  const ids = new Set(S.studio.map(it => it.id));
  S.studio.forEach(it => { if (it.lib.vc != null && !ids.has(it.lib.vc)) { it.lib.vc = null; it.migrate = true; } });
  if (LS.get('thumbLooks', 1) !== THUMB_LOOK_VERSION) {
    S.studio.forEach(it => { if (it.thumb) { it.thumb = null; it.migrate = true; } });
    LS.set('thumbLooks', THUMB_LOOK_VERSION);
  }
  // Save migrated items one after another in the background (never blocks start-up).
  const todo = S.studio.filter(it => it.migrate);
  todo.forEach(it => { delete it.migrate; });
  (async () => { for (const it of todo) await storeItem(it); })();
  if (migrated) console.info('[library] migrated ' + migrated + ' photos to Library data v' + LIB_VERSION);
};

// ------------------------------------------------------------------ albums + smart albums (localStorage)
D.albums = LS.get('desk.albums', []);   // [{ id, name }]
D.smart = LS.get('desk.smart', [        // [{ id, name, rule: { min, film, flag, date } }]
  { id: 's1', name: '5★ photos', rule: { min: 5, film: '', flag: 0, date: 0 } },
  { id: 's2', name: 'Picks', rule: { min: 0, film: '', flag: 1, date: 0 } },
]);
const saveAlbums = () => { LS.set('desk.albums', D.albums); LS.set('desk.smart', D.smart); };
const SMART_FLAGS = ['Any flag', 'Picks only', 'Not rejected'];
const SMART_DATES = ['Any time', 'Last 30 days', 'This year'];
/** When a photo was taken (EXIF), else when its file was made / it was added. */
const takenAt = it => { const e = libOf(it).exif; return (e && e.time) || it.added || 0; };
function smartTest(rule) {
  return it => {
    const L = libOf(it);
    if (L.r < (rule.min || 0)) return false;
    if (rule.film !== '' && rule.film != null && !(it.params && it.params.sim === +rule.film)) return false;
    if (rule.flag === 1 && L.f !== 1) return false;
    if (rule.flag === 2 && L.f === -1) return false;
    if (rule.date === 1 && takenAt(it) < Date.now() - 30 * 864e5) return false;
    if (rule.date === 2 && new Date(takenAt(it)).getFullYear() !== new Date().getFullYear()) return false;
    return true;
  };
}

// ------------------------------------------------------------------ changing Library data (with Undo)
/** Applies `fn(lib, item)` to items, saves them, redraws and offers Undo when more than one photo changed. */
function libChange(items, fn, text) {
  items = items.filter(Boolean);
  if (!items.length) return false;
  const before = items.map(it => [it, JSON.stringify(libOf(it))]);
  items.forEach(it => { fn(libOf(it), it); storeItem(it); });
  render();
  if (text) {
    toast(text, () => {
      before.forEach(([it, j]) => { it.lib = libNormalize(JSON.parse(j)); storeItem(it); });
      render();
    });
  }
  return true;
}
/** The photos Library commands act on: the selection in the Library, the open photo in the editors. */
function libTargets() {
  if (SCREEN_OF[D.module] === 'editor') { const it = itemById(S.currentId); return it ? [it] : []; }
  return S.studio.filter(it => S.selection.has(it.id));
}
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
function setRating(n, items = libTargets(), toggle = false) {
  if (!items.length) { toast('Select photos first'); return; }
  // Clicking the star a single photo already has clears it (like Lightroom).
  if (items.length === 1 && n > 0 && libOf(items[0]).r === n && toggle) n = 0;
  libChange(items, L => { L.r = n; }, items.length > 1 ? (n ? 'Rated ' + plural(items.length, 'photo', 'photos') + ' ' + n + '★' : 'Cleared the rating of ' + plural(items.length, 'photo', 'photos')) : null);
}
function setFlag(f, items = libTargets()) {
  if (!items.length) { toast('Select photos first'); return; }
  const word = f === 1 ? 'Picked' : f === -1 ? 'Rejected' : 'Unflagged';
  libChange(items, L => { L.f = f; }, items.length > 1 || f === -1 ? word + ' ' + plural(items.length, 'photo', 'photos') + (f === -1 ? ' — they stay in the Library, dimmed' : '') : null);
}
function setLabel(l, items = libTargets()) {
  if (!items.length) { toast('Select photos first'); return; }
  // The same label again takes it off (when every target already has it).
  if (l && items.every(it => libOf(it).l === l)) l = null;
  libChange(items, L => { L.l = l; }, items.length > 1 ? (l ? 'Labelled ' + plural(items.length, 'photo', 'photos') + ' ' + l : 'Took the label off ' + plural(items.length, 'photo', 'photos')) : null);
}
function addKeyword(word, items = libTargets()) {
  word = String(word || '').trim();
  if (!word || !items.length) return false;
  return libChange(items, L => { if (!L.kw.some(k => k.toLowerCase() === word.toLowerCase())) L.kw.push(word); });
}
function removeKeyword(word, items = libTargets()) {
  return libChange(items, L => { L.kw = L.kw.filter(k => k !== word); });
}

// ------------------------------------------------------------------ camera info (EXIF), read in the background
const EXIF_DATE = s => { const m = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d):(\d\d):(\d\d)/.exec(s || ''); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
const ratio = v => Array.isArray(v) && Array.isArray(v[0]) ? (v[0][1] ? v[0][0] / v[0][1] : 0) : Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' ? (v[1] ? v[0] / v[1] : 0) : +v || 0;
/** JPEG width × height from its SOF marker (no decoding). */
function jpegSize(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
  let o = 2;
  while (o + 9 < v.byteLength) {
    if (v.getUint8(o) !== 0xFF) return null;
    const m = v.getUint8(o + 1), len = v.getUint16(o + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { w: v.getUint16(o + 7), h: v.getUint16(o + 5) };
    o += 2 + len;
  }
  return null;
}
async function readItemExif(it) {
  const out = { size: it.blob ? it.blob.size : 0 };
  try {
    const buf = await it.blob.slice(0, 16 * 1024 * 1024).arrayBuffer();
    const x = F.readExif(buf);
    const g = (grp, tag) => x && x[grp] && x[grp][tag] ? x[grp][tag].val : null;
    if (x) {
      out.make = String(g('ifd0', 0x010F) || '').trim();
      out.model = String(g('ifd0', 0x0110) || '').trim();
      // "FUJIFILM X-T5" → don't repeat the make in the model.
      if (out.make && out.model.toLowerCase().startsWith(out.make.toLowerCase().split(' ')[0])) out.model = out.model.slice(out.make.split(' ')[0].length).trim();
      out.lens = String(g('exif', 0xA434) || '').trim();
      const exp = ratio(g('exif', 0x829A)); if (exp) out.exp = exp;
      const fn = ratio(g('exif', 0x829D)); if (fn) out.fn = Math.round(fn * 10) / 10;
      const iso = g('exif', 0x8827); if (iso) out.iso = Array.isArray(iso) ? iso[0] : iso;
      const fl = ratio(g('exif', 0x920A)); if (fl) out.focal = Math.round(fl * 10) / 10;
      out.time = EXIF_DATE(g('exif', 0x9003) || g('ifd0', 0x0132));
    }
    const sz = jpegSize(buf);
    if (sz) { out.w = sz.w; out.h = sz.h; }
  } catch (_) { }
  if (!out.time) out.time = (it.blob && it.blob.lastModified) || it.added || 0;
  return out;
}
let exifBusy = false, exifRedraw = 0;
/** Reads missing camera info one photo at a time, without slowing the app. */
async function libExifQueue() {
  if (exifBusy) return;
  exifBusy = true;
  try {
    for (;;) {
      const it = S.studio.find(x => x.blob && !libOf(x).exif);
      if (!it) break;
      libOf(it).exif = await readItemExif(it);
      storeItem(it);
      clearTimeout(exifRedraw);
      exifRedraw = setTimeout(() => { if (D.module === 'import' && D.view === 'library' && !S.dragging && !typingIn(document.activeElement)) render(); }, 400);
      await new Promise(r => setTimeout(r, 5));
    }
  } finally { exifBusy = false; }
}
/** Camera info as text for Photo Info and search. */
const exposureText = e => !e ? '' : e >= 1 ? (Math.round(e * 10) / 10) + ' s' : '1/' + Math.round(1 / e) + ' s';
const dateText = t => { if (!t) return ''; const d = new Date(t), z = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
const timeText = t => { if (!t) return ''; const d = new Date(t), z = x => String(x).padStart(2, '0'); return z(d.getHours()) + ':' + z(d.getMinutes()); };
const cameraText = e => e ? [e.make, e.model].filter(Boolean).join(' ') : '';

// ------------------------------------------------------------------ what the Library grid shows
D.lf = { min: 0, flag: 0, label: null, q: '', day: '' };   // filters (flag: 0 all, 1 picks, 2 hide rejects)
D.libView = 'grid';                                            // grid · calendar
D.stacksOpen = LS.get('desk.stacksOpen', false);
function searchText(it) {
  const L = libOf(it), e = L.exif || {};
  const sim = it.params ? (M.FILM_SIMS[it.params.sim] || {}).name + ' ' + M.simCode(it.params.sim) : '';
  return [it.name, cameraText(e), e.lens, dateText(e.time), sim, L.kw.join(' ')].join(' ').toLowerCase();
}
const libFiltered = () => !!(D.lf.min || D.lf.flag || D.lf.label || D.lf.q.trim());
/** Photos passing the filter bar and the chosen folder / album, with closed stacks showing only their top photo. */
function libVisible() {
  const f = D.lf, q = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const inCol = typeof libCollectionTest === 'function' ? libCollectionTest() : null;
  let list = S.studio.filter(it => {
    const L = libOf(it);
    if (L.r < f.min) return false;
    if (f.flag === 1 && L.f !== 1) return false;
    if (f.flag === 2 && L.f === -1) return false;
    if (f.label && L.l !== f.label) return false;
    if (inCol && !inCol(it)) return false;
    if (f.day && dateText(takenAt(it)) !== f.day) return false;
    if (q.length) { const t = searchText(it); if (!q.every(w => t.includes(w))) return false; }
    return true;
  });
  if (!D.stacksOpen) {
    const tops = libStackTops();
    list = list.filter(it => { const st = libOf(it).stack; return st == null || tops.get(st) === it.id; });
  }
  return list;
}
/** stack id → id of the photo shown on top (marked top, else the first one in the Library). */
function libStackTops() {
  const tops = new Map();
  S.studio.forEach(it => { const L = libOf(it); if (L.stack != null && (!tops.has(L.stack) || L.top)) tops.set(L.stack, it.id); });
  return tops;
}
function filterBar() {
  const f = D.lf, set = (k, v) => { f[k] = v; render(); };
  const search = h('input', { class: 'd-search', id: 'libq', type: 'search', placeholder: 'Search keyword, camera, lens, date…', value: f.q, 'aria-label': 'Search' });
  let t = 0;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.q = search.value; render(); const el = document.getElementById('libq'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 180); });
  search.addEventListener('keydown', e => { if (e.key === 'Escape') { search.value = ''; f.q = ''; render(); } });
  return h('div', { class: 'd-fbar' },
    h('span', { class: 'd-muted', style: { fontSize: '12px' } }, 'Filter'),
    h('div', { class: 'd-row', role: 'group', 'aria-label': 'Minimum rating', style: { gap: '0' } },
      [1, 2, 3, 4, 5].map(n => h('button', { class: 'd-star sm' + (n <= f.min ? ' on' : ''), 'aria-label': n + ' stars and up', onclick: () => set('min', f.min === n ? 0 : n) }, '★')),
      h('span', { class: 'd-muted', style: { fontSize: '11px', marginLeft: '5px', minWidth: '58px', whiteSpace: 'nowrap' } }, f.min ? f.min + '★ and up' : 'Any rating')),
    seg([[0, 'All'], [1, 'Picks'], [2, 'Hide rejects']], f.flag, v => set('flag', v), { label: 'Flag' }),
    h('div', { class: 'd-row', role: 'group', 'aria-label': 'Color label', style: { gap: '6px' } },
      LABELS.map(([id, col, name]) => h('button', { class: 'd-lbl sm' + (f.label === id ? ' on' : ''), style: { background: col }, 'aria-label': name + ' label', title: name, onclick: () => set('label', f.label === id ? null : id) }))),
    seg([['grid', 'Grid'], ['calendar', 'Calendar']], D.libView, v => { D.libView = v; render(); }, { label: 'View' }),
    h('button', { class: 'd-btn', title: 'Show every photo of a stack, or just the top one', onclick: () => { D.stacksOpen = !D.stacksOpen; LS.set('desk.stacksOpen', D.stacksOpen); render(); } }, D.stacksOpen ? 'Stacks: open ▾' : 'Stacks: closed ▾'),
    search,
    libFiltered() ? h('button', { class: 'd-amber', style: { fontSize: '12px' }, onclick: () => { D.lf = Object.assign(D.lf, { min: 0, flag: 0, label: null, q: '' }); render(); } }, 'Clear') : null);
}

// ------------------------------------------------------------------ calendar view
D.calMonth = null; // 'YYYY-MM' shown in the calendar (null = month of the newest photo)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function calendarView(list) {
  const byDay = new Map();
  list.forEach(it => { const d = dateText(takenAt(it)); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(it); });
  if (!D.calMonth) { const newest = list.reduce((m, it) => Math.max(m, takenAt(it)), 0) || Date.now(); D.calMonth = dateText(newest).slice(0, 7); }
  const [y, m] = D.calMonth.split('-').map(Number);
  const first = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
  const move = k => { const d = new Date(y, m - 1 + k, 1); D.calMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); render(); };
  let nDays = 0, nPhotos = 0;
  const cells = [];
  const weeks = Math.ceil((first + days) / 7);
  for (let k = 0; k < weeks * 7; k++) {
    const d = k - first + 1;
    if (d < 1 || d > days) { cells.push(h('div', { class: 'd-calday out' })); continue; }
    const key = D.calMonth + '-' + String(d).padStart(2, '0'), shot = byDay.get(key) || [];
    if (shot.length) { nDays++; nPhotos += shot.length; ensureThumb(shot[0].id); }
    const url = shot.length ? S.thumbs.get(shot[0].id) : null;
    const today = key === dateText(Date.now());
    cells.push(h('button', { class: 'd-calday' + (shot.length ? ' has' : '') + (today ? ' today' : ''), disabled: !shot.length,
      'aria-label': shot.length ? d + ' — ' + plural(shot.length, 'photo', 'photos') : String(d),
      onclick: () => { D.lf.day = key; D.libView = 'grid'; render(); } },
      url ? h('img', { src: url, alt: '' }) : null,
      h('span', { class: 'd' }, String(d)),
      shot.length ? h('span', { class: 'n d-mono' }, plural(shot.length, 'photo', 'photos')) : null));
  }
  return h('div', { class: 'd-cal', 'data-keep': 'calendar' },
    h('div', { class: 'd-row', style: { gap: '10px', marginBottom: '12px' } },
      h('button', { class: 'd-btn', 'aria-label': 'Previous month', onclick: () => move(-1) }, '‹'),
      h('span', { style: { fontWeight: 600, fontSize: '15px', minWidth: '150px', textAlign: 'center' } }, MONTHS[m - 1] + ' ' + y),
      h('button', { class: 'd-btn', 'aria-label': 'Next month', onclick: () => move(1) }, '›'),
      h('span', { class: 'd-muted d-mono', style: { fontSize: '11px' } }, plural(nDays, 'day', 'days') + ' with photos · ' + plural(nPhotos, 'photo', 'photos'))),
    h('div', { class: 'd-calhead' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(t => h('span', null, t))),
    h('div', { class: 'd-calgrid' }, cells));
}
