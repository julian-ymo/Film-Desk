// Build step (Node): Auto Upright on a drawn building tilted back by a known angle, clean and with clutter
// (signs, branches); it must find the angle that makes the walls upright again (within 1.2°).
// Synthetic building: vertical walls + windows, tilted back by a known angle with the app's own warp,
// then Auto Upright must find the angle that makes the walls vertical again.
globalThis.self = globalThis;
const D = require('path').join(__dirname, '..');
let bad = 0;
const check = (label, tilt, r) => { const ok = Math.abs(r.v + tilt) <= 1.2; if (!ok) bad++; console.log((ok ? 'OK  ' : 'BAD ') + label + ' tilt ' + tilt + '° → ' + JSON.stringify(r)); };
require(D + '/web/model.js'); require(D + '/web/engine.js'); require(D + '/ui/engine-desk.js');
const M = self.FDM, E = self.FDE;
const W = 1200, H = 800, img = { w: W, h: H, data: new Uint8ClampedArray(W * H * 4) };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const o = (y * W + x) * 4; let v = 170 + ((x * 7 + y * 13) % 11); // sky-ish wall
  if (x > 150 && x < 1050 && y > 120) { v = 120; if ((x % 90) > 30 && (x % 90) < 60 && (y % 100) > 40 && (y % 100) < 85) v = 40; } // building + windows
  if ([150, 151, 152, 1048, 1049, 1050, 600, 601].includes(x) && y > 120) v = 20; // strong vertical edges
  img.data[o] = img.data[o + 1] = img.data[o + 2] = v; img.data[o + 3] = 255;
}
const base = M.desk(M.defaults()).persp;
for (const tilt of [6, 12, 20]) {
  const warped = E.perspWarp(img, Object.assign({}, base, { uv: tilt, constrain: false }));
  check('clean auto', tilt, E.detectUpright(warped, 'auto'));
}
// Clutter: many short random near-vertical strokes (signs, branches, text) that do not follow the building.
const clut = { w: W, h: H, data: new Uint8ClampedArray(img.data) };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 900; k++) {
  const x0 = rnd() * W, y0 = rnd() * H, ang = (rnd() - 0.5) * 40 * Math.PI / 180, len = 15 + rnd() * 40, v = rnd() < 0.5 ? 10 : 250;
  for (let t = 0; t < len; t++) { const x = Math.round(x0 + Math.sin(ang) * t), y = Math.round(y0 + Math.cos(ang) * t); if (x >= 0 && y >= 0 && x < W && y < H) for (const dx of [0, 1]) { const o = (y * W + Math.min(W - 1, x + dx)) * 4; clut.data[o] = clut.data[o + 1] = clut.data[o + 2] = v; } }
}
for (const tilt of [6, 12, 20]) {
  const warped = E.perspWarp(clut, Object.assign({}, base, { uv: tilt, constrain: false }));
  check('busy auto', tilt, E.detectUpright(warped, 'auto'));
}
console.log(bad ? bad + ' Upright check(s) failed' : 'Upright checks passed');
process.exit(bad ? 1 : 0);
