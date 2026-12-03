// Lumora Film desktop — "Edit in…": finds photo editors on this computer (Photoshop, Affinity Photo, GIMP,
// Pixelmator Pro), opens a copy of a photo (TIFF 16/8-bit or JPEG with the Lumora edits, or the RAW original) in
// one of them, and watches for the user saving it there. Each save is read back and handed to the page, which
// adds it to the Library (stacked on top of the original as "<name>-Edit").
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const IS_MAC = process.platform === 'darwin', IS_WIN = process.platform === 'win32';
const RESULT_EXT = /\.(tiff?|jpe?g|png|webp)$/i;

function listDir(dir) { try { return fs.readdirSync(dir); } catch (_) { return []; } }
const exists = p => { try { fs.accessSync(p); return true; } catch (_) { return false; } };
const verOf = s => (String(s).match(/\d+(?:\.\d+)*/) || ['0'])[0].split('.').map(Number);
const newer = (a, b) => { const x = verOf(a), y = verOf(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

/** Known editors installed on this computer: [{ id, name, path }]. Newest Photoshop / GIMP only. */
function detect() {
  const found = [];
  const add = (id, name, p) => { if (p && exists(p) && !found.some(f => f.path === p)) found.push({ id, name, path: p }); };
  if (IS_WIN) {
    const roots = [process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs')];
    let ps = null;
    for (const r of roots) for (const d of listDir(path.join(r, 'Adobe'))) if (/^Adobe Photoshop/i.test(d) && exists(path.join(r, 'Adobe', d, 'Photoshop.exe')) && (!ps || newer(d, ps.d))) ps = { d, p: path.join(r, 'Adobe', d, 'Photoshop.exe') };
    if (ps) add('photoshop', ps.d.replace(/\s*\(.*\)$/, ''), ps.p);
    for (const r of roots) {
      add('affinity', 'Affinity Photo 2', path.join(r, 'Affinity', 'Photo 2', 'Photo.exe'));
      add('affinity', 'Affinity', path.join(r, 'Affinity', 'Affinity', 'Affinity.exe'));
      add('affinity', 'Affinity Photo', path.join(r, 'Affinity', 'Affinity Photo', 'Photo.exe'));
    }
    let gimp = null;
    for (const r of roots) for (const d of listDir(r)) if (/^GIMP/i.test(d)) for (const f of listDir(path.join(r, d, 'bin'))) if (/^gimp-\d[\d.]*\.exe$/i.test(f) && (!gimp || newer(f, gimp.f))) gimp = { f, p: path.join(r, d, 'bin', f) };
    if (gimp) add('gimp', 'GIMP ' + verOf(gimp.f).slice(0, 2).join('.'), gimp.p);
  } else if (IS_MAC) {
    const apps = ['/Applications', path.join(os.homedir(), 'Applications')];
    let ps = null;
    for (const a of apps) for (const d of listDir(a)) if (/^Adobe Photoshop/i.test(d)) {
      const inner = d.endsWith('.app') ? path.join(a, d) : listDir(path.join(a, d)).filter(x => /^Adobe Photoshop.*\.app$/i.test(x)).map(x => path.join(a, d, x))[0];
      if (inner && (!ps || newer(d, ps.d))) ps = { d, p: inner };
    }
    if (ps) add('photoshop', path.basename(ps.p, '.app'), ps.p);
    for (const a of apps) {
      add('affinity', 'Affinity Photo 2', path.join(a, 'Affinity Photo 2.app'));
      add('affinity', 'Affinity', path.join(a, 'Affinity.app'));
      add('affinity', 'Affinity Photo', path.join(a, 'Affinity Photo.app'));
      for (const d of listDir(a)) if (/^GIMP.*\.app$/i.test(d)) add('gimp', d.replace(/\.app$/, '').replace(/-/g, ' '), path.join(a, d));
      add('pixelmator', 'Pixelmator Pro', path.join(a, 'Pixelmator Pro.app'));
    }
  } else {
    for (const p of ['/usr/bin/gimp', '/usr/local/bin/gimp', '/snap/bin/gimp']) add('gimp', 'GIMP', p);
  }
  return found;
}

/** Opens [file] with the app at [appPath]. */
function launch(appPath, file) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = IS_MAC ? spawn('open', ['-a', appPath, file], { detached: true, stdio: 'ignore' })
        : spawn(appPath, [file], { detached: true, stdio: 'ignore', windowsHide: false });
    } catch (e) { reject(e); return; }
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// ---------------------------------------------------------------- watching for saves
const watches = new Map(); // token → { timer, files: Map(path → mtime), dir, base, since, single }
let onSaved = () => {};
function setListener(fn) { onSaved = fn; }

function statOf(p) { try { const s = fs.statSync(p); return s.isFile() ? s : null; } catch (_) { return null; } }
/** Polls every 1.5 s. A file counts as saved once its size and time stop changing for one round. */
function poll(token) {
  const w = watches.get(token);
  if (!w) return;
  const names = w.single ? [path.basename(w.single)] : listDir(w.dir).filter(n => RESULT_EXT.test(n) && n.toLowerCase().startsWith(w.base.toLowerCase()));
  for (const n of names) {
    const p = path.join(w.dir, n), s = statOf(p);
    if (!s || s.mtimeMs < w.since) continue;
    const key = s.size + ':' + s.mtimeMs, prev = w.files.get(p);
    if (!prev) { w.files.set(p, { key, sent: false }); continue; }
    if (prev.key !== key) { prev.key = key; prev.sent = false; continue; }
    if (!prev.sent && s.size > 0) {
      prev.sent = true;
      try { onSaved({ token, path: p, name: n, bytes: fs.readFileSync(p) }); } catch (_) { }
    }
  }
}
/** Watches [file] itself (copies Lumora made) or, for a RAW original, new photos named like it in its folder. */
function watch(token, o) {
  unwatch(token);
  const w = { files: new Map(), since: Date.now() - 1000 };
  if (o.single) { w.single = o.single; w.dir = path.dirname(o.single); w.since = 0; const s = statOf(o.single); if (s) w.files.set(o.single, { key: s.size + ':' + s.mtimeMs, sent: true }); }
  else { w.dir = path.dirname(o.original); w.base = path.basename(o.original, path.extname(o.original)); }
  w.timer = setInterval(() => poll(token), 1500);
  watches.set(token, w);
}
function unwatch(token) { const w = watches.get(token); if (w) { clearInterval(w.timer); watches.delete(token); } }
function unwatchAll() { for (const t of [...watches.keys()]) unwatch(t); }

function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), n = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base}-${n++}${ext}`);
  return p;
}
const safeName = s => String(s || 'Photo').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 180);
function writable(dir) { try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); return true; } catch (_) { return false; } }

/** o: { app, token, name, bytes, dir (folder of the original, if known), fallbackDir } or { app, token, original }. */
async function open(o) {
  if (!o || !o.app || !exists(String(o.app))) return { error: 'That app was not found on this computer' };
  let file;
  if (o.original) {
    file = String(o.original);
    if (!exists(file)) return { error: 'The original file is missing' };
    watch(o.token, { original: file });
  } else {
    const dir = o.dir && writable(String(o.dir)) ? String(o.dir) : String(o.fallbackDir);
    fs.mkdirSync(dir, { recursive: true });
    file = uniquePath(dir, safeName(o.name));
    await fs.promises.writeFile(file, Buffer.from(o.bytes));
    watch(o.token, { single: file });
  }
  try { await launch(String(o.app), file); } catch (e) { unwatch(o.token); return { error: 'Could not open the app: ' + e.message }; }
  return { path: file };
}

module.exports = { detect, open, watch, unwatch, unwatchAll, setListener, launch };
