// Build step (Linux, Node): the real camera files (scripts/fixtures/real) through the 16-bit RAW develop
// (ai/libraw16.wasm) and the camera-details reader (web/files.js + ui/desk-exif.js), with full error details.
// The installed app runs the same files again on Windows and Mac. Exit code 1 on any failure.
'use strict';
const fs = require('fs');
const path = require('path');
const REAL = path.join(__dirname, 'fixtures', 'real');
require('../ui/raw16.js');
const FDR16 = globalThis.FDR16;
const files = require('../web/files.js');
globalThis.FDF = files.FDF || globalThis.FDF; const F = globalThis.FDF;
require('../ui/desk-exif.js');

(async () => {
  await FDR16.load(new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'ai', 'libraw16.wasm'))));
  const samples = JSON.parse(fs.readFileSync(path.join(REAL, 'samples.json'), 'utf8'));
  let bad = 0;
  for (const s of samples) {
    const buf = fs.readFileSync(path.join(REAL, s.file)), r = { camera: s.camera, mb: +(buf.length / 1048576).toFixed(1) };
    try {
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const ex = F.readExif(ab);
      const g = (grp, tag) => ex && ex[grp] && ex[grp][tag] ? ex[grp][tag].val : null;
      if (/\.raf$/i.test(s.file)) { const fs2 = F.fujiSettings(ab); r.filmSim = fs2 ? fs2.sim : 'unread'; if (!fs2) r.exifError = 'film simulation not read'; }
      r.model = String(g('ifd0', 0x0110) || ''); r.iso = g('exif', 0x8827); r.shutter = !!g('exif', 0x829A); r.fnum = !!g('exif', 0x829D); r.focal = !!g('exif', 0x920A);
    } catch (e) { r.exifError = String(e.stack || e).slice(0, 400); }
    try {
      const t0 = Date.now();
      const d = await FDR16.develop(new Uint8Array(buf), { maxEdge: 1024, space: 1 });
      r.size16 = d.w + 'x' + d.h; r.full = d.fullW + 'x' + d.fullH; r.ms = Date.now() - t0;
    } catch (e) { r.error = String(e.stack || e).slice(0, 800); }
    r.ok = !r.error && !r.exifError && !!r.model && r.iso != null;
    if (!r.ok) bad++;
    console.log((r.ok ? 'OK  ' : 'BAD ') + JSON.stringify(r));
  }
  console.log(bad ? bad + ' real file(s) failed' : 'All real files passed');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
