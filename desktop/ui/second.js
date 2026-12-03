/* Lumora Film desktop — the second screen's page (second.html): shows what desk-second.js sends. */
'use strict';
const ch = new BroadcastChannel('lumora-sec2'), photo = document.getElementById('photo'), grid = document.getElementById('grid'), empty = document.getElementById('empty');
let urls = [];
const url = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
ch.onmessage = e => {
  const m = e.data || {};
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  empty.style.display = 'none';
  if (m.mode === 'grid') {
    photo.style.display = 'none'; grid.style.display = 'grid'; grid.innerHTML = '';
    (m.items || []).forEach(it => { const d = document.createElement('div'); if (it.sel) d.className = 'sel'; if (it.thumb) { const i = document.createElement('img'); i.src = url(it.thumb); d.append(i); } grid.append(d); });
    return;
  }
  grid.style.display = 'none'; photo.style.display = 'flex'; photo.innerHTML = '';
  photo.className = m.before && m.after ? 'two' : '';
  const add = (b, label, side) => { if (!b) return; const i = document.createElement('img'); i.src = url(b); photo.append(i); if (label) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = label; t.style[side] = '18px'; photo.append(t); } };
  if (m.before && m.after) { add(m.before, 'BEFORE', 'left'); add(m.after, 'AFTER', 'right'); } else add(m.after || m.before, null);
  if (!m.after && !m.before) { empty.style.display = 'flex'; }
};
ch.postMessage({ hello: true });
