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
    if (rule.film && !(it.params && it.params.sim === rule.film)) return false;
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
