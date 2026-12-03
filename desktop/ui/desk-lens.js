/* Lumora Film desktop — Lens Corrections: Lensfun profile found from the photo's EXIF (lens, focal length,
   aperture), remove chromatic aberration, and manual distortion / vignetting. Stored in params.desk.lens. */
'use strict';

let lensDb = null, lensDbLoading = null;
function loadLensDb() {
  if (lensDb || lensDbLoading) return lensDbLoading;
  lensDbLoading = fetch('ai/lensfun.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => { lensDb = j || { lenses: [], cameras: [], missing: true }; render(); return lensDb; });
  return lensDbLoading;
}
const normLens = s => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, '');
/** The Lensfun lens for this photo: by lens name, else (compact cameras) the fixed lens on the camera's mount. */
function findLens(e) {
  if (!lensDb || !e) return null;
  const want = normLens(e.lens);
  if (want) {
    let best = null, bestScore = 0;
    for (const L of lensDb.lenses) {
      const n = normLens(L.model);
      let sc = n === want ? 100 : (n.length > 4 && (want.includes(n) || n.includes(want))) ? 60 + Math.min(n.length, want.length) / Math.max(n.length, want.length) * 30 : 0;
      if (sc && e.make && normLens(L.maker) && normLens(e.make).includes(normLens(L.maker).slice(0, 4))) sc += 5;
      if (sc > bestScore) { bestScore = sc; best = L; }
    }
    if (best) return best;
  }
  const cam = lensDb.cameras.find(c => normLens(c.model) === normLens(e.model) && (!e.make || normLens(e.make).includes(normLens(c.maker).slice(0, 4))));
  if (cam) return lensDb.lenses.find(L => L.mounts.includes(cam.mount) && /fixed|standard/i.test(L.model)) || lensDb.lenses.find(L => L.mounts.length === 1 && L.mounts[0] === cam.mount) || null;
  return null;
}
/** Coefficients for one focal length / aperture (nearest calibrated values, linear between two focal lengths). */
function lensCoefficients(L, focal, fn) {
  const near = (rows, f) => { if (!rows.length) return null; const s = rows.slice().sort((a, b) => Math.abs(a[0] - f) - Math.abs(b[0] - f)); return s[0]; };
  const f = focal || (L.dist[0] || L.tca[0] || L.vig[0] || [0])[0];
  const lerpRows = rows => {
    if (!rows.length) return null;
    const below = rows.filter(r => r[0] <= f).sort((a, b) => b[0] - a[0])[0], above = rows.filter(r => r[0] >= f).sort((a, b) => a[0] - b[0])[0];
    if (!below || !above || below[0] === above[0] || below[1] !== above[1]) return near(rows, f);
    const t = (f - below[0]) / (above[0] - below[0]);
    return below.map((v, i) => typeof v === 'number' ? v + (above[i] - v) * t : v);
  };
  const d = lerpRows(L.dist), t = lerpRows(L.tca);
  let v = null;
  if (L.vig.length) {
    const nf = near(L.vig, f)[0], atF = L.vig.filter(r => r[0] === nf);
    const a = fn || atF[0][1];
    v = atF.sort((x, y) => Math.abs(Math.log(x[1] / a)) - Math.abs(Math.log(y[1] / a)) || y[2] - x[2])[0];
  }
  return { d: d ? d.slice(1) : null, t: t ? [t[1], t[2]] : null, v: v ? [v[3], v[4], v[5]] : null };
}
function setLens(o, final) {
  const cur = M.desk(S.params).lens, next = Object.assign({}, cur, o);
  const off = !next.prof && !next.ca && !next.dist && !next.vig;
  updateParams(M.withDesk(S.params, 'lens', off ? null : next));
  if (final) { commit(); refreshEditor(); }
}
function lensSwitch(key, on) {
  const it = itemById(S.currentId), e = it ? libOf(it).exif : null;
  const cur = M.desk(S.params).lens;
  if (!on) return setLens({ [key]: false }, true);
  const L = findLens(e);
  if (!L) { setLens({ [key]: true }, true); toast(lensDb && lensDb.missing ? 'The lens database is not included in this build' : 'No lens profile found for ' + (e && (e.lens || cameraText(e)) || 'this photo')); return; }
  setLens({ [key]: true, name: L.maker + ' ' + L.model, c: cur.c || lensCoefficients(L, e.focal, e.fn) }, true);
}
function lensSection() {
  loadLensDb();
  const l = M.desk(S.params).lens, it = itemById(S.currentId), e = it ? libOf(it).exif : null;
  const found = lensDb ? findLens(e) : null;
  const sw = (title, sub, key) => switchRow(title, sub, !!l[key], on => lensSwitch(key, on));
  const sl = (name, key) => dSlider({ name, min: -100, max: 100, step: 1, def: 0, get: () => M.desk(S.params).lens[key], onInput: v => setLens({ [key]: v }), onSet: v => setLens({ [key]: v }, true) });
  const summary = [l.prof ? 'Profile' : '', l.ca ? 'CA' : '', l.dist ? 'Dist ' + signedInt(l.dist) : '', l.vig ? 'Vig ' + signedInt(l.vig) : ''].filter(Boolean).join(' · ') || 'Off';
  return dSection({ id: 'pro:lens', title: 'Lens Corrections', summary, changed: !!(S.params.desk && S.params.desk.lens),
    onReset: () => change(M.withDesk(S.params, 'lens', null)),
    body: () => [
      sw('Use lens profile', l.prof && l.name ? l.name : found ? found.maker + ' ' + found.model : lensDb ? (lensDb.missing ? 'Lens database not included' : 'No profile for ' + ((e && (e.lens || cameraText(e))) || 'this lens')) : 'Loading lens database…', 'prof'),
      sw('Remove chromatic aberration', 'Colour fringes along edges', 'ca'),
      sl('Distortion', 'dist'), sl('Vignetting', 'vig'),
      h('div', { class: 'd-note' }, 'Profiles from the Lensfun database (CC BY-SA 3.0), found from the lens in the photo’s camera info.')] });
}
