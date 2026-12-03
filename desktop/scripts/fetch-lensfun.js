// Build step (called by fetch-ai.js): downloads the Lensfun lens database (CC BY-SA 3.0 data) and turns its XML
// into one small JSON file (ai/lensfun.json) the app reads to correct distortion, chromatic aberration and
// vignetting from a lens profile. Never stops the build: without it the Lens profile switch says it is missing.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'ai');
const URLS = ['https://github.com/lensfun/lensfun/archive/refs/heads/master.tar.gz', 'https://github.com/lensfun/lensfun/archive/refs/tags/v0.3.4.tar.gz'];

const attr = (tag, name) => { const m = new RegExp('\\b' + name + '="([^"]*)"').exec(tag); return m ? m[1] : null; };
const num = (tag, name, d) => { const v = attr(tag, name); return v == null ? d : Number(v); };
const text = (block, tag) => { const m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([^<]*)</' + tag + '>').exec(block); return m ? m[1].trim() : ''; };
/** The plain (not translated) value of a tag such as <model> or <maker>. */
const plain = (block, tag) => { const re = new RegExp('<' + tag + '(\\s[^>]*)?>([^<]*)</' + tag + '>', 'g'); let m, first = ''; while ((m = re.exec(block))) { if (!m[1] || !/lang=/.test(m[1])) return m[2].trim(); if (!first) first = m[2].trim(); } return first; };

function parse(xml, lenses, cameras) {
  const lensRe = /<lens>([\s\S]*?)<\/lens>/g, camRe = /<camera>([\s\S]*?)<\/camera>/g;
  let m;
  while ((m = camRe.exec(xml))) {
    const b = m[1];
    cameras.push({ maker: plain(b, 'maker'), model: plain(b, 'model'), mount: text(b, 'mount'), crop: Number(text(b, 'cropfactor')) || 1 });
  }
  while ((m = lensRe.exec(xml))) {
    const b = m[1], L = { maker: plain(b, 'maker'), model: plain(b, 'model'), mounts: [], crop: Number(text(b, 'cropfactor')) || 1, dist: [], tca: [], vig: [] };
    const mr = /<mount>([^<]*)<\/mount>/g; let mm; while ((mm = mr.exec(b))) L.mounts.push(mm[1].trim());
    const tags = b.match(/<(distortion|tca|vignetting)\s[^>]*\/?>/g) || [];
    for (const t of tags) {
      const kind = t.slice(1, t.indexOf(' ')), model = attr(t, 'model'), focal = num(t, 'focal', 0);
      if (kind === 'distortion') {
        if (model === 'ptlens') L.dist.push([focal, 'p', num(t, 'a', 0), num(t, 'b', 0), num(t, 'c', 0)]);
        else if (model === 'poly3') L.dist.push([focal, 'k', num(t, 'k1', 0)]);
      } else if (kind === 'tca') {
        if (model === 'poly3' || model === 'linear') L.tca.push([focal, num(t, 'vr', num(t, 'kr', 1)), num(t, 'vb', num(t, 'kb', 1))]);
      } else if (kind === 'vignetting' && model === 'pa') {
        L.vig.push([focal, num(t, 'aperture', 0), num(t, 'distance', 1000), num(t, 'k1', 0), num(t, 'k2', 0), num(t, 'k3', 0)]);
      }
    }
    if (L.model && (L.dist.length || L.tca.length || L.vig.length)) lenses.push(L);
  }
}

module.exports = async function fetchLensfun() {
  fs.mkdirSync(OUT, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lensfun-'));
  for (const url of URLS) {
    try {
      const r = await fetch(url, { redirect: 'follow' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const tgz = path.join(tmp, 'lensfun.tar.gz');
      fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
      execFileSync('tar', ['-xzf', 'lensfun.tar.gz'], { cwd: tmp });
      const root = fs.readdirSync(tmp).find(d => d.startsWith('lensfun-'));
      const db = path.join(tmp, root, 'data', 'db');
      const lenses = [], cameras = [];
      for (const f of fs.readdirSync(db).filter(f => f.endsWith('.xml'))) parse(fs.readFileSync(path.join(db, f), 'utf8'), lenses, cameras);
      if (lenses.length < 100) throw new Error('only ' + lenses.length + ' lenses');
      fs.writeFileSync(path.join(OUT, 'lensfun.json'), JSON.stringify({ source: url, lenses, cameras }));
      for (const lic of ['data/db/README', 'docs/cc-by-sa-3.0.txt', 'docs/README.md']) {
        const p = path.join(tmp, root, lic);
        if (fs.existsSync(p) && /cc-by-sa/.test(lic)) fs.copyFileSync(p, path.join(OUT, 'lensfun-LICENSE.txt'));
      }
      console.log('lensfun:', lenses.length, 'lenses,', cameras.length, 'cameras from', url);
      return { lenses: lenses.length, cameras: cameras.length };
    } catch (e) { console.log('lensfun', url, e.message); }
  }
  console.log('lensfun: NOT AVAILABLE');
  return null;
};
if (require.main === module) module.exports();
