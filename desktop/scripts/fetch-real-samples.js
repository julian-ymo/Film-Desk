// Build step: real camera RAW files for the app's self-test, from raw.pixls.us (public-domain CC0 samples).
// For each camera below it picks the smallest CC0 file the site has, downloads it to scripts/fixtures/real/
// and writes samples.json (camera, file, size, SHA-256, source URL). Only used by the build; not in the installer.
// node scripts/fetch-real-samples.js
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OUT = path.join(__dirname, 'fixtures', 'real');
const BASE = 'https://raw.pixls.us/data/';
const MAX_BYTES = 90 * 1024 * 1024;
// [label, make folder (regex), model folder (regex), file extension]
const WANT = [
  ['Fujifilm X-T5 (X-Trans 5, RAF)', /^fujifilm$/i, /^x-t5$/i, 'raf'],
  ['Fujifilm X100V (X-Trans 4, RAF)', /^fujifilm$/i, /^x100v$/i, 'raf'],
  ['Fujifilm X-T30 (X-Trans 4, RAF)', /^fujifilm$/i, /^x-t30$/i, 'raf'],
  ['Fujifilm GFX 100S (medium format, RAF)', /^fujifilm$/i, /^gfx ?100s$/i, 'raf'],
  ['Fujifilm X-A5 (Bayer, RAF)', /^fujifilm$/i, /^x-a5$/i, 'raf'],
  ['Sony A7 IV (ARW)', /^sony$/i, /^ilce-7m4$/i, 'arw'],
  ['Sony A6400 (ARW)', /^sony$/i, /^ilce-6400$/i, 'arw'],
  ['Canon EOS R5 (CR3)', /^canon$/i, /^canon eos r5$|^eos r5$/i, 'cr3'],
  ['Canon EOS R6 (CR3)', /^canon$/i, /^canon eos r6$|^eos r6$/i, 'cr3'],
  ['Canon EOS 5D Mark IV (CR2)', /^canon$/i, /^canon eos 5d mark iv$|^eos 5d mark iv$/i, 'cr2'],
  ['Nikon Z 6 (NEF)', /^nikon/i, /^nikon z 6$|^z 6$/i, 'nef'],
  ['Nikon D850 (NEF)', /^nikon/i, /^nikon d850$|^d850$/i, 'nef'],
  ['Panasonic S5 (RW2)', /^panasonic$/i, /^dc-s5$/i, 'rw2'],
  ['Olympus E-M1 Mark III (ORF)', /^olympus/i, /^e-m1markiii$|^e-m1 mark iii$/i, 'orf'],
  ['Pentax K-1 (PEF)', /^(pentax|ricoh)/i, /^pentax k-1$|^k-1$/i, 'pef'],
  ['Leica Q2 (DNG)', /^leica/i, /^leica q2$|^q2$/i, 'dng'],
  ['Apple iPhone ProRAW (DNG)', /^apple$/i, /^iphone 1[2-6] pro/i, 'dng'],
];

async function text(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'LumoraFilm-CI (build self-test)' } });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.text();
}
// Directory listing → [{ name, dir, size }]
async function list(url) {
  const html = await text(url);
  const out = [];
  const re = /<a href="([^"?][^"]*)">[^<]*<\/a>\s*([^<\n]*)/g;
  let m;
  while ((m = re.exec(html))) {
    const href = m[1];
    if (href.startsWith('/') || href.startsWith('..') || href.startsWith('http')) continue;
    const name = decodeURIComponent(href.replace(/\/$/, ''));
    const sz = (m[2].trim().split(/\s+/).pop() || '').trim();
    let size = NaN;
    const k = sz.match(/^([\d.]+)([KMG])?$/i);
    if (k) size = parseFloat(k[1]) * ({ K: 1024, M: 1048576, G: 1073741824 }[(k[2] || '').toUpperCase()] || 1);
    out.push({ name, href, dir: href.endsWith('/'), size });
  }
  return out;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // Samples the site marks as NOT public domain are skipped.
  let nonCc0 = '';
  try { nonCc0 = await text('https://raw.pixls.us/?noncc0'); } catch (e) { console.log('non-CC0 list not reachable:', e.message); }
  const makes = await list(BASE);
  const got = [];
  for (const [label, makeRe, modelRe, ext] of WANT) {
    try {
      const make = makes.find(x => x.dir && makeRe.test(x.name));
      if (!make) { console.log(label + ': make not on the site'); continue; }
      const models = await list(BASE + make.href);
      const model = models.find(x => x.dir && modelRe.test(x.name));
      if (!model) { console.log(label + ': model not on the site (' + models.filter(x => x.dir).map(x => x.name).slice(0, 60).join(', ') + ')'); continue; }
      const files = (await list(BASE + make.href + model.href))
        .filter(x => !x.dir && x.name.toLowerCase().endsWith('.' + ext) && !nonCc0.includes(x.name))
        .sort((a, b) => (a.size || 1e12) - (b.size || 1e12));
      const f = files.find(x => !(x.size > MAX_BYTES));
      if (!f) { console.log(label + ': no CC0 .' + ext + ' file under 90 MB'); continue; }
      const url = BASE + make.href + model.href + f.href;
      const r = await fetch(url, { headers: { 'user-agent': 'LumoraFilm-CI (build self-test)' } });
      if (!r.ok) throw new Error(r.status + ' ' + url);
      const buf = Buffer.from(await r.arrayBuffer());
      const file = label.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.' + ext;
      fs.writeFileSync(path.join(OUT, file), buf);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      got.push({ camera: label, file, bytes: buf.length, sha256, from: url });
      console.log(label + ': ' + file + ' ' + (buf.length / 1048576).toFixed(1) + ' MB ' + sha256.slice(0, 12) + ' ← ' + url);
    } catch (e) { console.log(label + ': FAILED ' + e.message); }
  }
  fs.writeFileSync(path.join(OUT, 'samples.json'), JSON.stringify(got, null, 2));
  console.log(got.length + ' of ' + WANT.length + ' cameras downloaded');
  if (got.length < 8) { console.log('Too few real samples'); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
