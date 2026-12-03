/* Lumora Film desktop — second screen: the photo full size, Before / After side by side, or the Library grid on
   another monitor, following what you select. Talks to second.html over a BroadcastChannel (same app origin). */
'use strict';

const sec2Ch = 'BroadcastChannel' in window ? new BroadcastChannel('lumora-sec2') : null;
D.sec2On = false;
async function setSecondScreen(on) {
  if (!DESK || !DESK.secondScreen) return;
  const r = await DESK.secondScreen({ on, screen: D.set.sec2Screen || 0 });
  D.sec2On = !!(r && r.on);
  if (on && !D.sec2On) toast((r && r.error) || 'No second screen found — plug in a monitor and try again');
  if (D.sec2On) setTimeout(() => sec2Push(true), 600);
  render();
}
if (DESK && DESK.onSecondClosed) DESK.onSecondClosed(() => { D.sec2On = false; if (D.set.sec2) { D.set.sec2 = false; LS.set('desk.settings', D.set); } render(); });
const canvasBlob = (cv, q) => new Promise(res => { try { cv.toBlob(res, 'image/jpeg', q || 0.9); } catch (_) { res(null); } });
let sec2Timer = 0, sec2Last = '';
/** Sends what the second screen should show now (throttled). */
function sec2Push(force) {
  if (!sec2Ch || !D.sec2On) return;
  clearTimeout(sec2Timer);
  sec2Timer = setTimeout(async () => {
    const mode = D.set.sec2Show || 'photo';
    if (mode === 'grid') {
      const list = libVisible().slice(0, 80), key = 'g' + list.map(it => it.id + (S.selection.has(it.id) ? 's' : '')).join(',');
      if (key === sec2Last && !force) return; sec2Last = key;
      const items = [];
      for (const it of list) { const u = S.thumbs.get(it.id); let b = null; if (u) { try { b = await (await fetch(u)).blob(); } catch (_) { } } items.push({ thumb: b, sel: S.selection.has(it.id) }); }
      sec2Ch.postMessage({ mode: 'grid', items });
      return;
    }
    let after = null, before = null;
    if (SCREEN_OF[D.module] === 'editor' && EL.preview && S.previewImg) {
      if (!D.set.follow && !force && sec2Last) return;
      after = await canvasBlob(EL.preview);
      if (mode === 'ba' && EL.orig && S.origImg) before = await canvasBlob(EL.orig);
    } else if (D.set.follow || force) {
      const it = S.studio.find(x => S.selection.has(x.id)) || itemById(D.libAnchor);
      if (!it) return;
      const cv = typeof loupeImage === 'function' ? loupeImage(it, false) : null;
      if (cv) after = await canvasBlob(cv);
      else { const u = S.thumbs.get(it.id); if (u) after = await (await fetch(u)).blob(); if (!cv) setTimeout(() => sec2Push(true), 1500); }
    }
    sec2Last = 'p';
    sec2Ch.postMessage({ mode: 'photo', after, before });
  }, force ? 0 : 300);
}
if (sec2Ch) sec2Ch.onmessage = e => { if (e.data && e.data.hello) sec2Push(true); };
// Follow the work: after every render of the main window.
const sec2Render = render;
// eslint-disable-next-line no-global-assign
render = function () { sec2Render(); if (D.sec2On) sec2Push(false); };

D.settingsBuilders.display = () => {
  if (DESK && DESK.displays && !D.displays) DESK.displays().then(l => { D.displays = l || []; if (D.settingsPage === 'display') render(); }).catch(() => { D.displays = []; });
  const ds = D.displays || [], found = ds[D.set.sec2Screen || 0];
  return ['Use a second monitor: photo on one screen, tools on the other.', [
    setTog('Use second screen', found ? 'Found: ' + found.label + ' (' + found.w + ' × ' + found.h + ')' : DESK ? 'Plug in a monitor and turn this on' : 'Available in the desktop app', 'sec2', v => setSecondScreen(v)),
    setSeg('Show on second screen', 'Changes live as you work', 'sec2Show', [['photo', 'Photo, full size'], ['ba', 'Before / After'], ['grid', 'Library grid']]),
    ds.length > 1 ? setSeg('Which screen', 'If you have more than two', 'sec2Screen', ds.map((d, i) => [i, 'Screen ' + (i + 2)])) : null,
    setTog('Follow my selection', 'The second screen shows whatever photo you pick', 'follow')].filter(Boolean)];
};
// Turn it back on at start when it was on.
if (D.set.sec2 && DESK) setTimeout(() => setSecondScreen(true), 1500);
const sec2Draw = drawPreview;
// eslint-disable-next-line no-global-assign
drawPreview = function () { sec2Draw(); if (D.sec2On) sec2Push(false); };
