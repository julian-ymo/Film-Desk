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
    snaps: Array.isArray(x.snaps) ? x.snaps.filter(sn => sn && sn.params) : [],
    clip: typeof x.clip === 'string' ? x.clip : null,
    aiKw: Array.isArray(x.aiKw) ? x.aiKw.slice(0, 12) : null,
  };
}
const libOf = it => (it.lib && it.lib.v === LIB_VERSION ? it.lib : (it.lib = libNormalize(it.lib)));

// The web engine's storeItem/loadStudio know nothing about `lib`: replace them with versions that keep it.
// eslint-disable-next-line no-global-assign
storeItem = function (it) {
  return DB.put({ id: it.id, name: it.name, added: it.added, params: it.params ? M.toJson(it.params) : null, blob: it.blob, thumb: it.thumb || null, thumbEmbedded: !!it.thumbEmbedded, raw: !!it.raw, camChecked: !!it.camChecked, lib: libOf(it) })
    .catch(() => toast('Could not save to the Library storage — the disk may be full'));
};
// eslint-disable-next-line no-global-assign
loadStudio = async function () {
  try { await DB.open(); } catch (e) { toast('Storage is blocked, so photos are kept only until you close the app.'); }
  const all = (await DB.all().catch(() => null)) || [];
  all.sort((a, b) => b.added - a.added);
  let migrated = 0;
  S.studio = all.map(it => {
    const x = { id: it.id, name: it.name, added: it.added, params: it.params ? M.fromJson(it.params) : null, blob: it.blob, thumb: it.thumb || null, thumbEmbedded: !!it.thumbEmbedded, raw: !!it.raw, camChecked: !!it.camChecked, lib: it.lib || null };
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
  // Settings too, written the ways people type them: "18mm", "18 mm", "f/4", "f4", "iso 250", "iso250".
  const set = [e.focal ? e.focal + 'mm ' + e.focal + ' mm' : '', e.fn ? 'f/' + e.fn + ' f' + e.fn : '', e.iso ? 'iso ' + e.iso + ' iso' + e.iso : ''].join(' ');
  return [it.name, cameraText(e), e.lens, dateText(e.time), sim, set, L.kw.join(' '), (L.aiKw || []).join(' ')].join(' ').toLowerCase();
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
    list = list.filter(it => { const st = libOf(it).stack; return st == null || D.openStacks.has(st) || tops.get(st) === it.id; });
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
    h('button', { class: 'd-btn', title: 'Show every photo of a stack, or just the top one', onclick: stacksMenu }, D.stacksOpen ? 'Stacks: open ▾' : 'Stacks: closed ▾'),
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

// ------------------------------------------------------------------ folders, albums and smart albums (left sidebar)
D.col = null; // what the Library shows: null (all) · { t: 'f', path } · { t: 'a', id } · { t: 's', id }
const pathSep = p => (p.indexOf('\\') >= 0 ? '\\' : '/');
const dirOf = p => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));
/** Folders on disk holding the Library's originals, as an indented tree with photo counts. */
const NO_FOLDER = '\u0000none'; // the "Not in a folder" row: photos with no file location (so every photo is in some row)
function folderTree() {
  const root = { kids: new Map(), n: 0, own: 0 }, loose = [];
  S.studio.forEach(it => {
    const p = libOf(it).path;
    if (!p) { loose.push(it); return; }
    const sep = pathSep(p), parts = dirOf(p).split(/[\\/]/);
    let node = root, acc = '';
    parts.forEach((seg, i) => {
      acc = i === 0 ? seg : acc + sep + seg;
      if (!node.kids.has(seg)) node.kids.set(seg, { name: seg || sep, path: acc || sep, kids: new Map(), n: 0, own: 0, keys: new Set() });
      node = node.kids.get(seg); node.keys.add(photoKey(it)); node.n = node.keys.size;
    });
    node.own++;
  });
  const out = [];
  const walk = (node, depth) => { out.push({ name: node.name, path: node.path, n: node.n, depth }); [...node.kids.values()].sort((a, b) => a.name.localeCompare(b.name)).forEach(k => walk(k, depth + 1)); };
  [...root.kids.values()].forEach(top => {
    // Skip the long chain at the top (C:\Users\me\…): start one level above the first folder that matters.
    let node = top, parent = null;
    while (node.kids.size === 1 && !node.own) { parent = node; node = [...node.kids.values()][0]; }
    walk(parent || node, 0);
  });
  const res = out.slice(0, 80);
  if (loose.length && res.length) res.push({ name: 'Not in a folder', path: NO_FOLDER, n: libPhotoN(loose), depth: 0 });
  return res;
}
function libCollectionTest() {
  const c = D.col;
  if (!c) return null;
  if (c.t === 'f' && c.path === NO_FOLDER) return it => !libOf(it).path;
  if (c.t === 'f') { const pre = c.path + pathSep(c.path); return it => { const p = libOf(it).path; return !!p && p.startsWith(pre); }; }
  if (c.t === 'a') return it => libOf(it).al.includes(c.id);
  if (c.t === 's') { const sa = D.smart.find(x => x.id === c.id); return sa ? smartTest(sa.rule) : null; }
  return null;
}
function libCollectionTitle() {
  const c = D.col;
  if (!c) return null;
  const clear = () => { D.col = null; render(); };
  if (c.t === 'f' && c.path === NO_FOLDER) return { title: 'Not in a folder', sub: 'Photos with no saved file location (added by drag and drop or by an older version)', clear };
  if (c.t === 'f') return { title: c.path.split(/[\\/]/).pop() || c.path, sub: 'Folder on disk · ' + c.path, clear };
  if (c.t === 'a') { const a = D.albums.find(x => x.id === c.id); return a ? { title: a.name, sub: 'Album · drag photos here to add', clear } : null; }
  const s = D.smart.find(x => x.id === c.id);
  return s ? { title: s.name, sub: 'Smart album · updates itself', clear } : null;
}
function libClearCollection() { D.col = null; }
function showCollection(c) {
  D.col = c; D.lf.day = '';
  if (D.module !== 'import') setModule('import');
  D.src = null; D.view = 'library'; D.srcPhotos = [];
  render();
}
const newId = p => p + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
function newAlbumFromSelection() {
  const items = S.studio.filter(it => S.selection.has(it.id));
  const inp = h('input', { class: 'field', maxlength: 60, value: 'New album ' + (D.albums.length + 1), 'aria-label': 'Album name' });
  const make = () => {
    const a = { id: newId('a'), name: inp.value.trim() || 'New album ' + (D.albums.length + 1) };
    D.albums = D.albums.concat([a]); saveAlbums();
    items.forEach(it => { libOf(it).al.push(a.id); storeItem(it); });
    showCollection({ t: 'a', id: a.id });
    toast(items.length ? 'Album made from ' + plural(items.length, 'selected photo', 'selected photos') : 'Album made — drag photos onto it to add them');
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { closeOverlays(); make(); } });
  dialog(items.length ? 'New album from ' + plural(items.length, 'photo', 'photos') : 'New album', inp, [{ label: 'Cancel', color: C.muted, onclick: () => {} }, { label: 'Create', onclick: make }]);
}
function addToAlbum(albumId, items) {
  const a = D.albums.find(x => x.id === albumId);
  items = items.filter(it => !libOf(it).al.includes(albumId));
  if (!a) return;
  if (!items.length) { toast('Already in “' + a.name + '”'); return; }
  libChange(items, L => { L.al.push(albumId); }, 'Added ' + plural(items.length, 'photo', 'photos') + ' to “' + a.name + '”');
}
function removeFromAlbum(albumId, items) {
  const a = D.albums.find(x => x.id === albumId);
  if (a) libChange(items, L => { L.al = L.al.filter(x => x !== albumId); }, 'Removed ' + plural(items.length, 'photo', 'photos') + ' from “' + a.name + '” — they stay in the Library');
}
function collectionMenu(e, kind, x) {
  e.preventDefault();
  const rename = () => {
    const inp = h('input', { class: 'field', maxlength: 60, value: x.name, 'aria-label': 'Name' });
    const ok = () => { x.name = inp.value.trim() || x.name; saveAlbums(); render(); };
    inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { closeOverlays(); ok(); } });
    dialog('Rename', inp, [{ label: 'Cancel', color: C.muted, onclick: () => {} }, { label: 'Rename', onclick: ok }]);
  };
  const del = () => {
    const list = kind === 'a' ? D.albums : D.smart, at = list.indexOf(x);
    if (kind === 'a') D.albums = D.albums.filter(a => a !== x); else D.smart = D.smart.filter(a => a !== x);
    if (D.col && D.col.id === x.id) D.col = null;
    saveAlbums(); render();
    toast('Deleted “' + x.name + '” — the photos stay in the Library', () => { list.splice(at, 0, x); if (kind === 'a') D.albums = list.slice(); else D.smart = list.slice(); saveAlbums(); render(); });
  };
  const items = [{ label: 'Rename…', onclick: rename }];
  if (kind === 'a') items.unshift({ label: 'Add selected photos', disabled: !S.selection.size, onclick: () => addToAlbum(x.id, S.studio.filter(it => S.selection.has(it.id))) });
  if (kind === 's') items.unshift({ label: 'Edit rules…', onclick: () => smartAlbumDialog(x) });
  items.push({ label: 'Delete', onclick: del });
  popupMenu(e.currentTarget, items);
}
/** New / edit smart album: rating, film sim, flag, date — with a live count. */
function smartAlbumDialog(existing) {
  const r = Object.assign({ min: 4, film: '', flag: 0, date: 0 }, existing ? existing.rule : {});
  const name = h('input', { class: 'field', maxlength: 60, value: existing ? existing.name : 'My smart album', 'aria-label': 'Name' });
  const count = h('div', { class: 'd-mono d-amber', style: { fontSize: '12px' } });
  const stars = h('div', { class: 'd-row', style: { gap: '0' } });
  const upd = () => {
    count.textContent = plural(S.studio.filter(smartTest(r)).length, 'photo matches', 'photos match') + ' right now';
    stars.innerHTML = '';
    [1, 2, 3, 4, 5].forEach(n => stars.append(h('button', { type: 'button', class: 'd-star' + (n <= r.min ? ' on' : ''), 'aria-label': 'At least ' + n + ' stars', onclick: () => { r.min = r.min === n ? 0 : n; upd(); } }, '★')));
  };
  const sel = (opts, key) => { const s = selectBox(opts, String(r[key]), v => { r[key] = key === 'film' ? v : +v; upd(); }, { label: key }); return s; };
  const row = (label, ctl) => h('div', { class: 'd-row', style: { gap: '12px', justifyContent: 'space-between' } }, h('span', { class: 'd-muted', style: { fontSize: '12px' } }, label), ctl);
  const body = h('div', { class: 'd-col', style: { gap: '12px', minWidth: '320px' } },
    h('div', { class: 'd-note' }, 'Fills itself with every photo that matches — now and in the future.'),
    row('Name', name),
    row('Rating at least', stars),
    row('Film sim', sel([['', 'Any film sim']].concat(M.FILM_SIMS.map((f, i) => [String(i), f.name])), 'film')),
    row('Flag', sel(SMART_FLAGS.map((t, i) => [String(i), t]), 'flag')),
    row('Taken', sel(SMART_DATES.map((t, i) => [String(i), t]), 'date')),
    count);
  upd();
  dialog(existing ? 'Edit smart album' : 'New smart album', body, [{ label: 'Cancel', color: C.muted, onclick: () => {} }, { label: existing ? 'Save' : 'Create', onclick: () => {
    if (existing) { existing.name = name.value.trim() || existing.name; existing.rule = r; saveAlbums(); render(); return; }
    const sa = { id: newId('s'), name: name.value.trim() || 'Smart album', rule: r };
    D.smart = D.smart.concat([sa]); saveAlbums(); showCollection({ t: 's', id: sa.id });
  } }]);
}
/** FOLDERS · ALBUMS · SMART ALBUMS groups for the left sidebar. */
function collectionGroups() {
  const on = (t, id) => D.col && D.col.t === t && (D.col.id === id || D.col.path === id);
  const row = (t, id, name, icon, n, pad, extra) => h('button', Object.assign({ class: 'd-src d-colrow' + (on(t, id) ? ' on' : ''), style: { paddingLeft: (10 + (pad || 0)) + 'px' }, title: t === 'f' && id !== NO_FOLDER ? id : name,
    onclick: () => showCollection(t === 'f' ? { t, path: id } : { t, id }) }, extra || {}),
    h('span', { class: 'd-colicon' }, icon), h('span', { class: 'd-grow', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, name),
    h('span', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, String(n)));
  const head = (title, label, add) => h('div', { class: 'd-row d-cap', style: { padding: '16px 10px 4px' } }, h('span', { class: 'd-grow' }, title),
    h('button', { class: 'd-addbtn', 'aria-label': label, title: label, onclick: add }, '+'));
  const folders = folderTree();
  const dropTo = a => ({
    ondragover: e => { if ([...e.dataTransfer.types].includes('text/lumora-ids')) { e.preventDefault(); e.currentTarget.classList.add('drop'); } },
    ondragleave: e => e.currentTarget.classList.remove('drop'),
    ondrop: e => { const ids = (e.dataTransfer.getData('text/lumora-ids') || '').split(',').map(Number); if (!ids[0]) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.remove('drop'); addToAlbum(a.id, S.studio.filter(it => ids.includes(it.id))); },
    oncontextmenu: e => collectionMenu(e, 'a', a),
  });
  return [
    head('Folders', 'Add a folder', () => chooseFolder()),
    folders.length ? folders.map(f => row('f', f.path, f.name, '▸', f.n, f.depth * 12)) : h('div', { class: 'd-note', style: { padding: '2px 10px 4px' } }, 'Folders of imported originals show up here.'),
    head('Albums', 'New album from selected', newAlbumFromSelection),
    D.albums.map(a => row('a', a.id, a.name, '▤', libPhotoN(S.studio.filter(it => libOf(it).al.includes(a.id))), 0, dropTo(a))),
    head('Smart albums', 'New smart album', () => smartAlbumDialog(null)),
    D.smart.map(s => row('s', s.id, s.name, '⚙', libPhotoN(S.studio.filter(smartTest(s.rule))), 0, { oncontextmenu: e => collectionMenu(e, 's', s) })),
  ];
}

// ------------------------------------------------------------------ stacks
D.openStacks = new Set(); // stacks opened one by one (clicking their ▣ badge)
const stackMembers = id => S.studio.filter(it => libOf(it).stack === id);
/** One key per photo: a camera RAW + JPG pair in one stack counts once. Counts in the Library are in photos, the
 *  same as the grid and the card view ("140 photos"), not in files (275). */
const photoKey = it => { const L = libOf(it); return L.stack != null ? 'p' + L.stack + '|' + String(it.name || '').replace(/\.[^.]+$/, '').toLowerCase() : 'i' + it.id; };
const libPhotoN = list => new Set(list.map(photoKey)).size;
/** For export: a camera RAW + JPG pair in one stack is one photo, so only one file is exported — the edited one, else
 *  the RAW (Lumora's own render with the camera's film simulation). Other stacks and single photos are unchanged. */
function exportPick(items) {
  const base = it => String(it.name || '').replace(/\.[^.]+$/, '').toLowerCase(), isRaw = it => !!it.raw || /\.(raf|dng|cr2|cr3|nef|arw|orf|rw2|pef|srw)$/i.test(it.name || '');
  const groups = new Map(), out = [];
  for (const it of items) { const st = libOf(it).stack; const k = st != null ? st + '|' + base(it) : null; if (k == null) { out.push(it); continue; } if (!groups.has(k)) { groups.set(k, []); out.push(k); } groups.get(k).push(it); }
  return out.map(x => {
    if (typeof x !== 'string') return x;
    const g = groups.get(x); if (g.length < 2) return g[0];
    return g.find(it => it.params && !isRaw(it)) && !g.some(it => it.params && isRaw(it)) ? g.find(it => it.params && !isRaw(it)) : (g.find(isRaw) || g[0]);
  });
}
function stackSelected(items = libTargets()) {
  if (items.length < 2) { toast('Select two or more photos to stack'); return; }
  const id = newId('k'), top = items[0];
  const old = new Set(items.map(it => libOf(it).stack).filter(x => x != null));
  libChange(items, (L, it) => { L.stack = id; L.top = it === top; }, 'Stacked ' + plural(items.length, 'photo', 'photos'));
  old.forEach(k => { if (stackMembers(k).length < 2) stackMembers(k).forEach(it => { libOf(it).stack = null; libOf(it).top = false; storeItem(it); }); });
}
function unstackSelected(items = libTargets()) {
  const ids = new Set(items.map(it => libOf(it).stack).filter(x => x != null));
  const all = S.studio.filter(it => ids.has(libOf(it).stack));
  if (!all.length) { toast('The selected photos are not in a stack'); return; }
  libChange(all, L => { L.stack = null; L.top = false; }, 'Unstacked ' + plural(all.length, 'photo', 'photos'));
}
/** Makes stacks of bursts (shots less than 2 s apart from the same camera) and RAW + JPG pairs. */
function autoStack(items = S.studio, opts = { bursts: true, pairs: true }) {
  const free = items.filter(it => libOf(it).stack == null && libOf(it).vc == null);
  const groups = [];
  if (opts.pairs) {
    const byBase = new Map();
    free.forEach(it => { const k = it.name.replace(/\.[^.]+$/, '').toLowerCase() + '|' + Math.round(takenAt(it) / 1000); if (!byBase.has(k)) byBase.set(k, []); byBase.get(k).push(it); });
    byBase.forEach(g => { if (g.length > 1) groups.push(g.sort((a, b) => (b.raw ? 1 : 0) - (a.raw ? 1 : 0))); });
  }
  if (opts.bursts) {
    const used = new Set(groups.flat());
    const rest = free.filter(it => !used.has(it)).sort((a, b) => takenAt(a) - takenAt(b));
    let run = [];
    const flush = () => { if (run.length > 1) groups.push(run.slice()); run = []; };
    rest.forEach(it => {
      const prev = run[run.length - 1];
      const e = libOf(it).exif || {}, pe = prev ? libOf(prev).exif || {} : {};
      if (prev && takenAt(it) - takenAt(prev) <= 2000 && cameraText(e) === cameraText(pe)) run.push(it); else { flush(); run.push(it); }
    });
    flush();
  }
  groups.forEach(g => { const id = newId('k'); g.forEach((it, i) => { const L = libOf(it); L.stack = id; L.top = i === 0; storeItem(it); }); });
  return groups.length;
}
function stacksMenu(e) {
  const sel = S.studio.filter(it => S.selection.has(it.id));
  popupMenu(e.currentTarget, [
    { label: (D.stacksOpen ? '✓ ' : '') + 'Show stacks open', onclick: () => { D.stacksOpen = true; LS.set('desk.stacksOpen', true); render(); } },
    { label: (!D.stacksOpen ? '✓ ' : '') + 'Show stacks closed', onclick: () => { D.stacksOpen = false; D.openStacks.clear(); LS.set('desk.stacksOpen', false); render(); } },
    '-',
    { label: 'Stack selected  (' + MOD_KEY + 'G)', disabled: sel.length < 2, onclick: () => stackSelected(sel) },
    { label: 'Unstack selected  (' + MOD_KEY + 'Shift+G)', disabled: !sel.some(it => libOf(it).stack != null), onclick: () => unstackSelected(sel) },
    { label: 'Stack bursts and RAW + JPG pairs', onclick: () => { const n = autoStack(sel.length > 1 ? sel : S.studio); render(); toast(n ? 'Made ' + plural(n, 'stack', 'stacks') : 'No bursts or RAW + JPG pairs found'); } },
  ]);
}

// ------------------------------------------------------------------ virtual copies
/** A second edit of the same photo — no extra file on disk. Shown right after its original. */
function makeVirtualCopy(items = libTargets()) {
  if (!items.length) { toast('Select a photo first'); return null; }
  if (SCREEN_OF[D.module] === 'editor') { commit(); flushSave(); }
  const made = [];
  items.forEach(src => {
    const origId = libOf(src).vc != null ? libOf(src).vc : src.id;
    const orig = itemById(origId) || src;
    const L = libOf(src), n = S.studio.filter(x => libOf(x).vc === origId).length;
    const it = { id: newItemId(), name: orig.name, added: orig.added - (n + 1) / 1000, params: src.params ? M.copy(src.params) : null, blob: orig.blob, thumb: null, raw: !!orig.raw,
      lib: libNormalize({ vc: origId, kw: L.kw, al: L.al, path: L.path, exif: L.exif, stack: L.stack }) };
    S.studio.splice(S.studio.indexOf(src) + 1, 0, it);
    storeItem(it); made.push(it);
  });
  S.studio.sort((a, b) => b.added - a.added);
  if (SCREEN_OF[D.module] === 'editor') { openInEditor(made[0].id, D.module); }
  else { S.selection = new Set(made.map(it => it.id)); D.libAnchor = made[0].id; render(); }
  toast(made.length === 1 ? 'Virtual copy of ' + made[0].name + ' made — edit it separately' : 'Made ' + made.length + ' virtual copies', () => {
    S.studio = S.studio.filter(it => !made.includes(it)); made.forEach(it => DB.del(it.id)); S.selection.clear(); render();
  });
  return made;
}

// ------------------------------------------------------------------ missing originals + relink
D.missingIds = new Set();
let missingCheckAt = 0;
async function checkMissing(force) {
  if (!DESK || !DESK.filesExist || (!force && Date.now() - missingCheckAt < 30000)) return;
  missingCheckAt = Date.now();
  const items = S.studio.filter(it => libOf(it).path && libOf(it).vc == null);
  if (!items.length) return;
  let ok;
  try { ok = await DESK.filesExist(items.map(it => libOf(it).path)); } catch (_) { return; }
  const now = new Set(items.filter((it, i) => !ok[i]).map(it => it.id));
  // Virtual copies follow their original.
  S.studio.forEach(it => { if (libOf(it).vc != null && now.has(libOf(it).vc)) now.add(it.id); });
  const changed = now.size !== D.missingIds.size || [...now].some(id => !D.missingIds.has(id));
  D.missingIds = now;
  if (changed && D.module === 'import' && D.view === 'library' && !typingIn(document.activeElement)) render();
}
const isMissing = it => D.missingIds.has(it.id) || S.missing.has(it.id);
function setPath(it, p) {
  const id = libOf(it).vc != null ? libOf(it).vc : it.id;
  S.studio.forEach(x => { if (x.id === id || libOf(x).vc === id) { libOf(x).path = p; storeItem(x); D.missingIds.delete(x.id); } });
}
async function relinkOne(it) {
  if (!DESK) return;
  const p = await DESK.pickFile(it.name);
  if (!p) return;
  setPath(it, p); render();
  toast('Found it — ' + it.name + ' is linked again');
}
async function relinkSearch() {
  if (!DESK) return;
  const list = S.studio.filter(it => D.missingIds.has(it.id) && libOf(it).vc == null);
  if (!list.length) return;
  toast('Searching your drives for ' + plural(list.length, 'photo', 'photos') + '…');
  let found = [];
  try { found = await DESK.searchFiles(list.map(it => ({ name: (libOf(it).path || it.name).split(/[\\/]/).pop(), size: libOf(it).exif && libOf(it).exif.size }))); } catch (_) { }
  let n = 0, where = '';
  list.forEach((it, i) => { if (found[i]) { setPath(it, found[i]); n++; where = dirOf(found[i]); } });
  render();
  toast(n ? 'Searched your drives: found ' + (n === 1 ? list[found.findIndex(Boolean)].name : plural(n, 'photo', 'photos')) + ' in ' + where : 'Searched your drives: not found — use Find it… to point at the file');
}
function missingBox(it) {
  return h('div', { class: 'd-missbox' },
    h('span', null, h('b', null, 'This photo was moved or deleted.'), ' It was at ', h('span', { class: 'd-mono', style: { fontSize: '11px', wordBreak: 'break-all' } }, libOf(it).path || it.name)),
    h('div', { class: 'd-row', style: { gap: '8px' } },
      h('button', { class: 'd-btn d-grow', onclick: () => relinkOne(it) }, 'Find it… (Relink)'),
      h('button', { class: 'd-btn d-grow', onclick: relinkSearch }, 'Search my drives')));
}

// ------------------------------------------------------------------ right-click menu on photos
function menuAt(x, y, items) {
  closeOverlays();
  const scrim = h('div', { class: 'scrim clear', onclick: e => { if (e.target === scrim) scrim.remove(); }, oncontextmenu: e => { e.preventDefault(); scrim.remove(); } });
  const menu = h('div', { class: 'd-menu', role: 'menu' }, items.map(it => it === '-' ? h('hr') : it.cap ? h('div', { class: 'd-cap', style: { padding: '4px 10px' } }, it.cap) :
    h('button', { role: 'menuitem', disabled: !!it.disabled, class: it.danger ? 'danger' : '', onclick: () => { scrim.remove(); it.onclick(); } },
      h('span', { class: 'd-grow' }, it.label), it.key ? h('span', { class: 'd-mono d-muted', style: { fontSize: '11px' } }, it.key) : null)));
  scrim.append(menu); document.body.append(scrim);
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(innerWidth - mw - 8, x)) + 'px';
  menu.style.top = Math.max(8, Math.min(innerHeight - mh - 8, y)) + 'px';
  const first = menu.querySelector('button:not(:disabled)'); if (first) first.focus();
  menu.addEventListener('keydown', e => {
    const bs = [...menu.querySelectorAll('button:not(:disabled)')], i = bs.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]; if (n) n.focus(); }
    if (e.key === 'Escape') scrim.remove();
  });
}
/** Right-click a photo: it gets selected first (unless it already is), like Lightroom. */
function libContextMenu(e, it, index, list) {
  e.preventDefault();
  if (!S.selection.has(it.id)) { S.selection = new Set([it.id]); D.libAnchor = it.id; render(); }
  const sel = S.studio.filter(x => S.selection.has(x.id)), n = sel.length;
  const K = MOD_KEY, inStack = sel.some(x => libOf(x).stack != null);
  const albumItems = D.albums.slice(-4).map(a => ({ label: 'Add to album “' + a.name + '”', onclick: () => addToAlbum(a.id, sel) }));
  const inAlbum = D.col && D.col.t === 'a' ? [{ label: 'Remove from this album', onclick: () => removeFromAlbum(D.col.id, sel) }] : [];
  const p = libOf(it).path;
  const editors = typeof externalEditorItems === 'function' ? externalEditorItems(sel) : [];
  menuAt(e.clientX, e.clientY, [
    { label: 'Copy edits', key: K + 'Shift+C', disabled: n !== 1, onclick: libCopy },
    { label: n > 1 ? 'Paste edits to ' + n + ' photos' : 'Paste edits', key: K + 'Shift+V', disabled: !S.clipboard, onclick: libPaste },
    { label: 'Paste only some parts…', disabled: !S.clipboard, onclick: () => { const el = document.querySelector('[data-paste-parts]'); if (el) el.scrollIntoView({ block: 'center' }); toast('Pick the parts in “Copy & paste edits” on the right, then paste'); } },
    { label: 'Reset edits', key: K + 'Shift+R', disabled: !sel.some(x => x.params), onclick: libReset },
    '-',
    { label: 'Make virtual copy', key: IS_MAC ? "⌘'" : "Ctrl+'", onclick: () => makeVirtualCopy(sel) },
    ...albumItems,
    { label: D.albums.length ? 'New album from selected…' : 'Add to new album…', onclick: newAlbumFromSelection },
    ...inAlbum,
    inStack ? { label: 'Unstack', key: K + 'Shift+G', onclick: () => unstackSelected(sel) } : { label: 'Stack selected', key: K + 'G', disabled: n < 2, onclick: () => stackSelected(sel) },
    '-',
    ...editors,
    { label: 'Show in folder', disabled: !p || !DESK, onclick: () => DESK.showItem(p) },
    '-',
    { label: 'Remove from Library', key: IS_MAC ? '⌫' : 'Delete', danger: true, onclick: libRemove },
  ]);
}
