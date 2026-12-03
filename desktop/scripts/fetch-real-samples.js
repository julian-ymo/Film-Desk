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
  ['Fujifilm GFX 100S (medium format, RAF)', /^fujifilm$/i, /^gfx ?100s$|^gfx ?50s ?ii$/i, 'raf'],
  ['Fujifilm X-A5 (Bayer, RAF)', /^fujifilm$/i, /^x-a5$/i, 'raf'],
  ['Fujifilm X-T4 (X-Trans 4, RAF)', /^fujifilm$/i, /^x-t4$/i, 'raf'],
  ['Fujifilm X-H2S (X-Trans 5 stacked, RAF)', /^fujifilm$/i, /^x-h2s$/i, 'raf'],
  ['Sony A7 IV (ARW)', /^sony$/i, /^ilce-7m4$/i, 'arw'],
  ['Sony A6400 (ARW)', /^sony$/i, /^ilce-6400$/i, 'arw'],
  ['Sony A7 III (ARW)', /^sony$/i, /^ilce-7m3$/i, 'arw'],
  ['Canon EOS R5 (CR3)', /^canon$/i, /^canon eos r5$|^eos r5$/i, 'cr3'],
  ['Canon EOS R6 (CR3)', /^canon$/i, /^canon eos r6$|^eos r6$/i, 'cr3'],
  ['Canon EOS 5D Mark IV (CR2)', /^canon$/i, /^canon eos 5d mark iv$|^eos 5d mark iv$/i, 'cr2'],
  ['Nikon Z 6 (NEF)', /^nikon/i, /^nikon z ?6$|^z ?6$/i, 'nef'],
  ['Nikon D850 (NEF)', /^nikon/i, /^nikon d850$|^d850$/i, 'nef'],
  ['Nikon Z fc (NEF)', /^nikon/i, /^nikon z fc$/i, 'nef'],
  ['Panasonic S5 (RW2)', /^panasonic$/i, /^dc-s5$/i, 'rw2'],
  ['Olympus E-M1 Mark III (ORF)', /^olympus/i, /^e-m1 ?mark ?iii$/i, 'orf'],
  ['OM System OM-1 (ORF)', /^(om digital|olympus|om system)/i, /^om-1$/i, 'orf'],
  ['Pentax K-1 (PEF)', /^(pentax|ricoh)/i, /^pentax k-1$|^k-1$/i, 'pef'],
  ['Leica Q2 (DNG)', /^leica/i, /^leica q2$|^q2$/i, 'dng'],
  ['Apple iPhone ProRAW (DNG)', /^apple$/i, /^iphone 1[2-6] pro/i, 'dng'],
];

async function text(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'LumoraFilm-CI (build self-test)' } });
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.text();
}
// Directory listing → [{ name, href (absolute URL), dir, size }]: the direct children of [url] only.
async function list(url) {
  const html = await text(url);
  const base = new URL(url), seen = new Set(), out = [];
  const re = /<a\s[^>]*href="([^"]+)"[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[1].startsWith('?') || m[1].startsWith('#')) continue;
    let u;
    try { u = new URL(m[1], base); } catch (_) { continue; }
    if (u.host !== base.host || !u.pathname.startsWith(base.pathname) || u.pathname === base.pathname) continue;
    const rest = u.pathname.slice(base.pathname.length);
    const dir = rest.endsWith('/'), name = decodeURIComponent(rest.replace(/\/$/, ''));
    if (!name || name.includes('/') || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, href: u.href, dir, size: NaN });
  }
  return out;
}
async function sizeOf(href) {
  try { const r = await fetch(href, { method: 'HEAD', headers: { 'user-agent': 'LumoraFilm-CI (build self-test)' } }); return Number(r.headers.get('content-length')) || NaN; } catch (_) { return NaN; }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // Samples the site marks as NOT public domain are skipped.
  let nonCc0 = '';
  try { nonCc0 = await text('https://raw.pixls.us/?noncc0'); } catch (e) { console.log('non-CC0 list not reachable:', e.message); }
  // The full file list: the site's git mirror (names only), made by the workflow:
  //   GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 --no-checkout https://raw.pixls.us/data.lfs.git && git ls-tree -r --name-only HEAD
  const tree = fs.readFileSync(process.env.REAL_TREE || 'tree.txt', 'utf8').split('\n').map(x => x.trim()).filter(Boolean)
    .map(p => p.split('/')).filter(x => x.length === 3);
  console.log(tree.length + ' files on the site');
  const got = [];
  for (const [label, makeRe, modelRe, ext] of WANT) {
    try {
      const cands = tree.filter(([mk, md, fn]) => makeRe.test(mk) && modelRe.test(md) && fn.toLowerCase().endsWith('.' + ext) && !nonCc0.includes(fn));
      if (!cands.length) {
        const models = [...new Set(tree.filter(([mk]) => makeRe.test(mk)).map(x => x[1]))];
        console.log(label + ': not on the site (' + models.join(', ').slice(0, 600) + ')'); continue;
      }
      const files = cands.slice(0, 12).map(([mk, md, fn]) => ({ name: fn, href: BASE + [mk, md, fn].map(encodeURIComponent).join('/'), size: NaN }));
      for (const x of files) x.size = await sizeOf(x.href);
      files.sort((a, b) => (a.size || 1e12) - (b.size || 1e12));
      const f = files.find(x => !(x.size > MAX_BYTES));
      if (!f) { console.log(label + ': no CC0 .' + ext + ' file under 90 MB'); continue; }
      const url = f.href;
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
