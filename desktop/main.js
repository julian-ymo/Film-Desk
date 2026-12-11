// Lumora Film for Windows and Mac.
// A desktop window around the Lumora web editor (bundled in ./web at build time),
// so the desktop, web and Android versions share one film engine.
const { app, BrowserWindow, Menu, protocol, shell, dialog, ipcMain, clipboard, nativeImage, utilityProcess } = require('electron');
const path = require('path');
const fs = require('fs');

const WEB_DIR = path.join(__dirname, 'web');   // the web editor's engine (gh-pages)
const UI_DIR = path.join(__dirname, 'ui');     // the desktop interface (Import · Q Menu · Pro Edit · Export)
const AI_DIR = path.join(__dirname, 'ai');     // offline AI: onnxruntime-web + small models (added by the build)
const SCHEME = 'app';
const ORIGIN = SCHEME + '://lumora';
const WEBSITE = 'https://julian-ymo.github.io/lumora-film';
// Desktop builds live on their own release (the repo's "latest" release is the Android APK).
const DESKTOP_RELEASE = 'https://github.com/julian-ymo/Film-Desk/releases/tag/desktop-preview';
const DESKTOP_DOWNLOADS = 'https://github.com/julian-ymo/Film-Desk/releases/download/desktop-preview';
const RELEASES = DESKTOP_RELEASE;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.onnx': 'application/octet-stream',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.hif', '.tif', '.tiff', '.raf', '.dng', '.cr2', '.cr3', '.crw',
  '.nef', '.nrw', '.arw', '.srf', '.sr2', '.orf', '.rw2', '.raw', '.pef', '.srw', '.3fr', '.fff', '.iiq', '.rwl', '.x3f', '.erf', '.kdc',
  '.dcr', '.mrw', '.mos', '.mef']);

// The web app's files are served from app://lumora/ (a secure origin) so its worker,
// WebAssembly RAW decoder and saved data (IndexedDB, localStorage) behave as on the web.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

let win = null;
let pendingOpen = [];      // photo paths waiting for the window to be ready
let quitGuard = '', forceClose = false; // "An export is running" while the page says so
const opened = new Map();  // id -> path, served to the page at app://lumora/__open/<id>
let openId = 0;

// ---------------------------------------------------------------- single instance + "Open with"
// A second copy (e.g. "Open with" while Lumora is open) hands its files to the first one and stops at once.
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// ---------------------------------------------------------------- graphics card
// Laptops with two graphics chips (Intel + NVIDIA / AMD) gave Lumora the slow built-in one: the editor's GPU pass and
// the AI ran on Intel UHD. Chromium is told to use the high-performance chip, and on Windows Lumora Film is given the
// "High performance" graphics preference (Settings › System › Display › Graphics) unless the user already chose
// one there — that also makes it the first card DirectML sees for the AI. Settings › Performance can turn it off.
function gpuPreference() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'desk-config.json'), 'utf8')); } catch (_) { }
  return cfg.gpuPower !== 'saving';
}
const HIGH_GPU = gpuPreference();
if (HIGH_GPU) app.commandLine.appendSwitch('force_high_performance_gpu');
function windowsGpuPreference(high) {
  if (process.platform !== 'win32' || !app.isPackaged) return null;
  const { execFileSync } = require('child_process');
  const KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences', exe = process.execPath;
  let current = '';
  try { current = (execFileSync('reg', ['query', KEY, '/v', exe], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).match(/GpuPreference=(\d)/) || [])[1] || ''; } catch (_) { }
  const want = high ? '2' : '1';
  // Only set it when it is not there, or when Lumora set it earlier (the user's own choice in Windows wins).
  let ours = false;
  try { ours = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'desk-config.json'), 'utf8')).gpuPrefSet === true; } catch (_) { }
  if (current && !ours) return current;
  if (current !== want) {
    try { execFileSync('reg', ['add', KEY, '/v', exe, '/t', 'REG_SZ', '/d', 'GpuPreference=' + want + ';', '/f'], { windowsHide: true, timeout: 5000 }); } catch (_) { return current; }
    try { const f = path.join(app.getPath('userData'), 'desk-config.json'); let c = {}; try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { } c.gpuPrefSet = true; fs.writeFileSync(f, JSON.stringify(c)); } catch (_) { }
  }
  return want;
}
let gpuPrefNow = null;
try { gpuPrefNow = windowsGpuPreference(HIGH_GPU); } catch (_) { }
app.on('second-instance', (_e, argv) => {
  queueOpen(photoArgs(argv));
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});
app.on('open-file', (e, file) => { e.preventDefault(); queueOpen([file]); }); // macOS
function photoArgs(argv) {
  return argv.slice(1).filter(a => !a.startsWith('-') && PHOTO_EXT.has(path.extname(a).toLowerCase()) && fs.existsSync(a));
}
function queueOpen(files) {
  if (!files.length) return;
  pendingOpen.push(...files);
  if (win && !win.webContents.isLoading()) flushOpen();
}
function flushOpen() {
  if (!pendingOpen.length || !win) return;
  const items = pendingOpen.splice(0).map(p => { const id = String(++openId); opened.set(id, p); return { id, name: path.basename(p) }; });
  // Same path the web app uses for drag-and-drop: switch to the Studio and import the files.
  // Wait until the app has finished loading the saved Studio (boot sets the RAW file filter right after),
  // otherwise the loaded Studio would replace the photos we add.
  const js = `(async () => {
    const items = ${JSON.stringify(items)};
    const ready = () => { const f = document.getElementById('file'); return !!(f && /\\.raf/i.test(f.accept) && typeof importFiles === 'function'); };
    for (let i = 0; i < 150 && !ready(); i++) await new Promise(r => setTimeout(r, 100));
    const files = [];
    for (const it of items) { const r = await fetch('${ORIGIN}/__open/' + it.id); if (r.ok) files.push(new File([await r.blob()], it.name)); }
    if (!files.length || typeof importFiles !== 'function') return;
    if (typeof importDropped === 'function') { importDropped(files); return; } // the desktop interface
    try { if (S.screen !== 'studio') { S.backStack = []; S.screen = 'studio'; } } catch (e) {}
    importFiles(files);
  })();`;
  win.webContents.executeJavaScript(js).catch(() => {});
}

// ---------------------------------------------------------------- serving the web app
// Content Security Policy for the app's pages: only the app's own files run (no scripts from the internet,
// no inline scripts); WebAssembly is allowed for the RAW decoder and the offline AI. Workers keep their own rules.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

// HEIC/HEIF photos (iPhone and many Android phones) are handed to the editor as high-quality JPEGs (heic.js).
let heicConv = null;
function heic() {
  if (heicConv) return heicConv;
  const { makeHeic } = require('./heic.js');
  const unpacked = p => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'); // the decoder runs from the unpacked copy
  heicConv = makeHeic({
    workerPath: unpacked(path.join(__dirname, 'heic-worker.js')),
    cacheDir: path.join(thumbsDir(), 'heic'),
    encode: ({ w, h, bgra, quality }) => {
      const im = nativeImage.createFromBitmap(bgra, { width: w, height: h });
      return im.isEmpty() ? null : im.toJPEG(quality);
    },
  });
  return heicConv;
}
const isHeicPath = p => /\.(heic|heif|hif)$/i.test(p);
async function readPhoto(p) {
  if (isHeicPath(p)) {
    const head = Buffer.alloc(64), fd = await fs.promises.open(p, 'r');
    try { await fd.read(head, 0, 64, 0); } finally { await fd.close(); }
    if (require('./heic.js').sniff(head)) return heic().fromPath(p);
  }
  return fs.promises.readFile(p);
}
ipcMain.handle('heic:toJpeg', async (_e, buf) => {
  try { return { jpg: await heic().toJpeg(Buffer.from(buf)) }; } catch (e) { return { error: String((e && e.message) || e) }; }
});

async function serve(request) {
  const url = new URL(request.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel.startsWith('/__open/')) {
    const p = opened.get(rel.slice(8));
    if (!p) return new Response('Not found', { status: 404 });
    try { return new Response(await readPhoto(p), { headers: { 'content-type': 'application/octet-stream' } }); }
    catch (e) { return new Response('Not found', { status: 404 }); }
  }
  if (rel.startsWith('/__src/')) return serveSource(rel.slice(7), false);
  if (rel.startsWith('/__preview/')) return serveSource(rel.slice(11), true);
  if (rel === '/' || rel === '') rel = '/index.html';
  // The desktop app ships its files with every version, so the offline service worker is not used.
  if (rel === '/sw.js' || rel === '/web/sw.js') return new Response('Not found', { status: 404 });
  // /web/… is always the web editor's own file; anything else is the desktop UI first, then the engine.
  const dirs = rel.startsWith('/web/') ? [[WEB_DIR, rel.slice(4)]] : rel.startsWith('/ai/') ? [[AI_DIR, rel.slice(3)]] : [[UI_DIR, rel], [WEB_DIR, rel]];
  for (const [dir, r] of dirs) {
    const file = path.normalize(path.join(dir, r));
    if (!file.startsWith(dir + path.sep)) continue;
    try {
      const data = await fs.promises.readFile(file);
      const ext = path.extname(file).toLowerCase(), type = MIME[ext] || 'application/octet-stream';
      const headers = { 'content-type': type, 'cache-control': 'no-cache' };
      if (ext === '.html') headers['content-security-policy'] = CSP;
      return new Response(data, { headers });
    } catch (e) { /* try the next folder */ }
  }
  return new Response('Not found', { status: 404 });
}

// ---------------------------------------------------------------- exports go to Pictures/Lumora Film
function exportsDir() {
  const dir = path.join(app.getPath('pictures'), 'Lumora Film');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function uniquePath(dir, name) {
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), n = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}

// ---------------------------------------------------------------- updates
let updater = null;
function getUpdater() {
  if (updater !== null) return updater;
  try { updater = require('electron-updater').autoUpdater; } catch (e) { updater = false; }
  return updater;
}
// Reads "1.4", "V-1.4", "Lumora Film V-1.4 build 70" or "1.4.0" as [1, 4, 0].
function parseVersion(v) { const m = String(v).match(/(\d+)\.(\d+)(?:\.(\d+))?/); return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null; }
function versionNewer(a, b) { // is a newer than b?
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return false;
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}
// Windows: download in the background and offer a restart.
// Mac: unsigned apps cannot replace themselves, so offer the download page instead.
// Both read the desktop release only (desktop-preview), never the APK releases.
let updateReady = '';
async function checkForUpdates(manual) {
  if (!app.isPackaged) { if (manual) dialog.showMessageBox(win, { message: 'Updates are checked in the installed app.' }); return; }
  if (process.platform === 'win32' && getUpdater()) {
    const u = getUpdater();
    u.autoDownload = true;
    // One plain download of the installer. The block-by-block "differential" download asks GitHub for many byte
    // ranges of a 1.8 GB file; on 1.4.89 → 1.4.90 it stalled with no error, while the full download takes ~3 min.
    u.disableDifferentialDownload = true;
    u.removeAllListeners('update-downloaded');
    u.removeAllListeners('download-progress');
    // Progress on the taskbar button and in the window title, so a long download is visibly working.
    u.on('download-progress', p => {
      if (!win || win.isDestroyed()) return;
      const pct = Math.max(0, Math.min(100, p.percent || 0));
      win.setProgressBar(pct / 100);
      win.setTitle(`Lumora Film — downloading update ${Math.round(pct)}%`);
    });
    u.once('update-downloaded', info => {
      updateReady = info.version;
      if (win && !win.isDestroyed()) { win.setProgressBar(-1); win.setTitle('Lumora Film'); }
      dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1,
        message: `Lumora Film ${info.version} is ready`, detail: 'Restart to finish updating. Your photos, recipes and settings are kept.' })
        // Silent install (no setup wizard) and start the new version afterwards. An install made "for all users"
        // in Program Files still needs one Windows admin prompt; a per-user install needs none.
        .then(r => { if (r.response === 0) u.quitAndInstall(true, true); });
    });
    u.autoInstallOnAppQuit = true;
    // A failed download used to be silent: "Downloading…" and then nothing. Now it says so, and the next check retries.
    u.removeAllListeners('error');
    u.on('error', e => {
      if (win && !win.isDestroyed()) { win.setProgressBar(-1); win.setTitle('Lumora Film'); }
      if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'The update could not be downloaded.', detail: 'Check the internet connection and choose Help › Check for Updates again.\n\n' + String((e && e.message) || e).slice(0, 300) });
    });
    try {
      const r = await u.checkForUpdates();
      if (manual && (!r || !r.updateInfo || !versionNewer(r.updateInfo.version, app.getVersion()))) {
        dialog.showMessageBox(win, { message: `You have the latest version (${app.getVersion()}).` });
      } else if (manual && updateReady !== r.updateInfo.version) {
        // Already downloaded: the "ready" question comes straight away, so no "Downloading…" note before it.
        dialog.showMessageBox(win, { message: `Downloading Lumora Film ${r.updateInfo.version}…`, detail: 'You will be asked to restart when it is ready.' });
      }
    } catch (e) { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates.', detail: String(e.message || e) }); }
    return;
  }
  // Mac: the Mac build uploads mac-version.json next to its .dmg files once they are ready.
  try {
    const res = await fetch(DESKTOP_DOWNLOADS + '/mac-version.json', { cache: 'no-store' });
    const rel = res.ok ? await res.json() : null;
    const latest = (rel && rel.version) || '';
    if (latest && versionNewer(latest, app.getVersion())) {
      const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1,
        message: `Lumora Film ${latest} is available`, detail: 'Download the new version and drag it into Applications. Your photos and recipes are kept.' });
      if (r.response === 0) shell.openExternal(RELEASES);
    } else if (manual) {
      dialog.showMessageBox(win, { message: res.ok ? `You have the latest version (${app.getVersion()}).` : 'Could not check for updates.', detail: res.ok ? '' : 'The download page could not be reached. Try again later.' });
    }
  } catch (e) { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates.', detail: String(e.message || e) }); }
}

// ---------------------------------------------------------------- import sources (SD cards, USB drives, folders)
// Files found on a card or folder get a short id; the page reads them at app://lumora/__src/<id>
// (or __preview/<id> for a fast thumbnail: the JPEG preview stored inside a RAW file).
const srcFiles = new Map(); // id -> { path, size }
let srcSeq = 0;
const RAW_EXT = new Set(['.raf', '.dng', '.cr2', '.cr3', '.crw', '.nef', '.nrw', '.arw', '.srf', '.sr2', '.orf', '.rw2', '.raw', '.pef', '.srw', '.3fr',
  '.fff', '.iiq', '.rwl', '.x3f', '.erf', '.kdc', '.dcr', '.mrw', '.mos', '.mef']);

/** fs check that gives up after [ms] (an empty card-reader slot or a sleeping drive can hang). */
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(undefined), ms))]);
const exists = (p, ms = 1500) => within(fs.promises.stat(p).then(() => true, () => false), ms).then(v => v === true);
let volumesBusy = null;
function listVolumes() {
  if (!volumesBusy) volumesBusy = readVolumes().finally(() => { volumesBusy = null; });
  return volumesBusy;
}
async function readVolumes() {
  const out = [];
  if (process.platform === 'win32') {
    const sys = (process.env.SystemDrive || 'C:').toUpperCase();
    const letters = [];
    for (let c = 68; c <= 90; c++) { const l = String.fromCharCode(c) + ':'; if (l !== sys) letters.push(l); } // D: … Z:
    const found = await Promise.all(letters.map(async letter => {
      const root = letter + '\\';
      if (!(await exists(root))) return null;
      const dcim = await exists(path.join(root, 'DCIM'));
      return { path: root, name: (dcim ? 'Memory card' : 'Drive') + ' (' + letter + ')', kind: dcim ? 'card' : 'drive' };
    }));
    found.forEach(v => { if (v) out.push(v); });
  } else if (process.platform === 'darwin') {
    let names = [];
    try { names = await fs.promises.readdir('/Volumes'); } catch (e) { }
    const found = await Promise.all(names.map(async n => {
      const root = path.join('/Volumes', n);
      const real = await within(fs.promises.realpath(root).catch(() => null), 1500);
      if (!real || real === '/') return null;
      const dcim = await exists(path.join(root, 'DCIM'));
      return { path: root, name: n + (dcim ? ' (memory card)' : ''), kind: dcim ? 'card' : 'drive' };
    }));
    found.forEach(v => { if (v) out.push(v); });
  } else {
    for (const base of ['/media', '/run/media']) {
      let users = [];
      try { users = await fs.promises.readdir(base); } catch (e) { continue; }
      for (const u of users) {
        let vols = [];
        try { vols = await fs.promises.readdir(path.join(base, u)); } catch (e) { continue; }
        for (const v of vols) { const root = path.join(base, u, v); const dcim = await exists(path.join(root, 'DCIM')); out.push({ path: root, name: v, kind: dcim ? 'card' : 'drive' }); }
      }
    }
  }
  return out;
}
function listFolders() {
  const f = [];
  for (const [key, name] of [['pictures', 'Pictures'], ['downloads', 'Downloads'], ['desktop', 'Desktop']]) {
    try { f.push({ path: app.getPath(key), name, kind: 'folder' }); } catch (e) { }
  }
  return f;
}
/** Photos under [root]: a card's DCIM folder (or the folder itself), newest first, at most 5000.
 *  Re-opening the same place keeps the same ids, so thumbnails already shown are reused. */
const srcIdOf = new Map(); // path -> id
const SKIP_DIRS = new Set(['node_modules', '$recycle.bin', 'system volume information', 'lumora film']);
async function scanPhotos(root) {
  const start = (await exists(path.join(root, 'DCIM'))) ? path.join(root, 'DCIM') : root;
  const found = [], maxDepth = 4;
  async function walk(dir, depth) {
    if (found.length >= 5000) return;
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    const files = [], dirs = [];
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) { if (depth < maxDepth && !SKIP_DIRS.has(e.name.toLowerCase())) dirs.push(e.name); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (PHOTO_EXT.has(ext)) files.push(e.name);
    }
    // stat a folder's photos together instead of one by one (much faster on cards and network drives)
    for (let i = 0; i < files.length && found.length < 5000; i += 64) {
      const part = await Promise.all(files.slice(i, i + 64).map(async name => {
        const p = path.join(dir, name);
        try { const st = await fs.promises.stat(p); return { name, p, st }; } catch (e) { return null; }
      }));
      for (const x of part) {
        if (!x || found.length >= 5000) continue;
        const ext = path.extname(x.name).toLowerCase(), raw = RAW_EXT.has(ext);
        let id = srcIdOf.get(x.p);
        if (!id) { id = String(++srcSeq); srcIdOf.set(x.p, id); }
        srcFiles.set(id, { path: x.p, size: x.st.size, mtime: x.st.mtimeMs, raw });
        found.push({ id, name: x.name, size: x.st.size, mtime: x.st.mtimeMs, raw, ext: ext.slice(1).toUpperCase(), folder: path.relative(start, dir), path: x.p });
      }
    }
    for (const d of dirs) await walk(path.join(dir, d), depth + 1);
  }
  await walk(start, 0);
  found.sort((a, b) => b.mtime - a.mtime);
  return found;
}
// ---------------------------------------------------------------- Storage & Cache (Settings)
const configFile = () => path.join(app.getPath('userData'), 'desk-config.json');
function deskConfig() { try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch (_) { return {}; } }
function setDeskConfig(o) { try { fs.writeFileSync(configFile(), JSON.stringify(Object.assign(deskConfig(), o))); } catch (_) { } }
const thumbsDir = () => deskConfig().thumbsDir || path.join(app.getPath('userData'), 'Thumbnails');
const tempDir = () => path.join(app.getPath('temp'), 'Lumora Film');
let deskSettings = {};
function dirSize(dir) {
  let n = 0;
  try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) n += dirSize(p); else { try { n += fs.statSync(p).size; } catch (_) { } } } } catch (_) { }
  return n;
}
function emptyDir(dir, olderThanMs) {
  let freed = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      try {
        if (e.isDirectory()) { freed += emptyDir(p, olderThanMs); continue; }
        const st = fs.statSync(p);
        if (olderThanMs && Date.now() - st.atimeMs < olderThanMs && Date.now() - st.mtimeMs < olderThanMs) continue;
        fs.unlinkSync(p); freed += st.size;
      } catch (_) { }
    }
  } catch (_) { }
  return freed;
}
/** Keeps the import thumbnails under the size limit (oldest first) and removes old ones when asked. */
function cleanThumbs() {
  const dir = thumbsDir(), st = deskSettings;
  if (st.autoClear && st.clearAge) emptyDir(dir, st.clearAge * 864e5);
  const limit = (st.cacheLimit || 5) * 1e9;
  let files = [];
  try { files = fs.readdirSync(dir).map(f => { const p = path.join(dir, f); const s2 = fs.statSync(p); return { p, size: s2.size, t: Math.max(s2.atimeMs, s2.mtimeMs) }; }); } catch (_) { return; }
  let total = files.reduce((a, f) => a + f.size, 0);
  files.sort((a, b) => a.t - b.t);
  for (const f of files) { if (total <= limit) break; try { fs.unlinkSync(f.p); total -= f.size; } catch (_) { } }
}
ipcMain.on('settings:changed', (_e, o) => { deskSettings = o || {}; });
ipcMain.handle('cache:sizes', async () => ({ thumbs: dirSize(thumbsDir()), temp: dirSize(tempDir()), logs: dirSize(app.getPath('logs')), app: win ? await win.webContents.session.getCacheSize() : 0, thumbsDir: thumbsDir() }));
ipcMain.handle('cache:clear', async (_e, kind) => {
  let freed = 0;
  if (kind === 'thumbs' || kind === 'all') { freed += emptyDir(thumbsDir()); if (thumbs && thumbs.forget) thumbs.forget(); }
  if (kind === 'temp' || kind === 'all') freed += emptyDir(tempDir());
  if (kind === 'logs' || kind === 'all') freed += emptyDir(app.getPath('logs'));
  if ((kind === 'app' || kind === 'all') && win) { freed += await win.webContents.session.getCacheSize(); await win.webContents.session.clearCache(); }
  return freed;
});
ipcMain.handle('cache:open', () => shell.openPath(thumbsDir()));
ipcMain.handle('cache:move', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Move the cache to…' });
  if (r.canceled || !r.filePaths.length) return null;
  const to = path.join(r.filePaths[0], 'Lumora Film Cache'), from = thumbsDir();
  try { fs.mkdirSync(to, { recursive: true }); for (const f of fs.readdirSync(from)) { try { fs.renameSync(path.join(from, f), path.join(to, f)); } catch (_) { try { fs.copyFileSync(path.join(from, f), path.join(to, f)); fs.unlinkSync(path.join(from, f)); } catch (_) { } } } } catch (e) { return { error: e.message }; }
  setDeskConfig({ thumbsDir: to }); thumbs = null;
  return { dir: to };
});
app.on('will-quit', () => { if (deskSettings.quitClear) emptyDir(tempDir()); cleanThumbs(); });
setInterval(() => { try { cleanThumbs(); } catch (_) { } }, 3600 * 1000).unref();

// ---------------------------------------------------------------- second screen (Settings › Display & Screens)
let sec2 = null;
function displaysOther() { const { screen } = require('electron'); const main = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay(); return screen.getAllDisplays().filter(d => d.id !== main.id); }
ipcMain.handle('sec2:displays', () => displaysOther().map((d, i) => ({ i, label: d.label || ('Screen ' + (i + 2)), w: d.size.width, h: d.size.height, scale: d.scaleFactor })));
ipcMain.handle('sec2:set', (_e, o) => {
  o = o || {};
  if (!o.on) { if (sec2 && !sec2.isDestroyed()) sec2.close(); sec2 = null; return { on: false }; }
  const list = displaysOther(), d = list[Math.min(list.length - 1, o.screen || 0)];
  if (!d) return { on: false, error: 'No second screen found' };
  if (!sec2 || sec2.isDestroyed()) {
    sec2 = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, backgroundColor: '#000000', title: 'Lumora Film — second screen', autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    sec2.setMenuBarVisibility(false);
    sec2.loadURL(ORIGIN + '/second.html');
    sec2.once('ready-to-show', () => sec2.setFullScreen(true));
    sec2.on('closed', () => { sec2 = null; if (win && !win.isDestroyed()) win.webContents.send('sec2:closed'); });
  } else { sec2.setBounds(d.bounds); sec2.setFullScreen(true); }
  return { on: true, label: d.label };
});

// Thumbnails are decoded and shrunk in a worker in the page (thumb-worker.js), never on this thread: decoding a
// 24-megapixel photo here blocks the whole window. Without a window (start-up, self-test) the system decoder is used.
const shrinkJobs = new Map();
let shrinkSeq = 0;
ipcMain.on('thumb:shrunk', (_e, id, buf) => {
  const j = shrinkJobs.get(id);
  if (!j) return;
  shrinkJobs.delete(id); clearTimeout(j.timer);
  j.ok(buf && buf.byteLength ? Buffer.from(buf) : null);
});
function shrinkInPage(buf, size) {
  const wc = win && !win.isDestroyed() ? win.webContents : null;
  if (!wc || wc.isLoading()) {
    const im = nativeImage.createFromBuffer(buf);
    if (im.isEmpty()) return Promise.resolve(null);
    const { width, height } = im.getSize();
    const small = Math.max(width, height) <= size ? im : im.resize(width >= height ? { width: size, quality: 'good' } : { height: size, quality: 'good' });
    return Promise.resolve(small.toJPEG(82));
  }
  return new Promise(ok => {
    const id = ++shrinkSeq;
    const timer = setTimeout(() => { shrinkJobs.delete(id); ok(null); }, 60000);
    shrinkJobs.set(id, { ok, timer });
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    wc.send('thumb:shrink', { id, buf: ab, size });
  });
}

// Grid thumbnails: small JPEGs made once (from a RAW's own preview, or the system thumbnail) and cached.
let thumbs = null;
function thumbMaker() {
  if (thumbs) return thumbs;
  const { makeThumbs } = require('./thumbs');
  const toJpeg = im => (im && !im.isEmpty() ? im.toJPEG(82) : null);
  thumbs = makeThumbs({
    cacheDir: thumbsDir(),
    image: {
      // Mac: Quick Look makes system thumbnails on its own threads. Windows' shell thumbnail runs on the app's main
      // thread and froze the window ("Not Responding") on full memory cards, so Windows shrinks in the page instead.
      fromPath: process.platform !== 'darwin' ? null : (p, size) =>
        within(nativeImage.createThumbnailFromPath(p, { width: size, height: size }).then(toJpeg), 15000).then(b => b || null),
      heic: p => heic().fromPath(p),
      shrink: (buf, size) => shrinkInPage(buf, size),
    },
  });
  return thumbs;
}
async function serveSource(id, preview) {
  const f = srcFiles.get(id);
  if (!f) return new Response('Not found', { status: 404 });
  try {
    if (preview) {
      const jpg = await thumbMaker().get(f).catch(() => null);
      if (!jpg) return new Response('No preview', { status: 404 });
      return new Response(jpg, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=86400' } });
    }
    const buf = await readPhoto(f.path);
    return new Response(buf, { headers: { 'content-type': 'application/octet-stream' } });
  } catch (e) { return new Response('Not found', { status: 404 }); }
}
function today() { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
function ejectVolume(root) {
  const { execFile } = require('child_process');
  return new Promise(resolve => {
    if (process.platform === 'darwin') execFile('diskutil', ['eject', root], err => resolve(!err));
    else if (process.platform === 'win32') {
      const letter = root.replace(/\\$/, '');
      execFile('powershell.exe', ['-NoProfile', '-Command', `(New-Object -ComObject Shell.Application).Namespace(17).ParseName('${letter}').InvokeVerb('Eject')`], err => resolve(!err));
    } else execFile('udisksctl', ['unmount', '-b', root], err => resolve(!err));
  });
}
const safeName = s => String(s).replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '').slice(0, 120) || 'photo';

ipcMain.handle('src:list', async () => ({ devices: await listVolumes(), folders: listFolders() }));
ipcMain.handle('src:scan', async (_e, root) => scanPhotos(String(root)));
ipcMain.handle('src:choose', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], title: 'Import from folder' });
  return r.canceled || !r.filePaths.length ? null : { path: r.filePaths[0], name: path.basename(r.filePaths[0]) || r.filePaths[0], kind: 'folder' };
});
ipcMain.handle('src:eject', async (_e, root) => ejectVolume(String(root)));
/** Copies the originals into Pictures/Lumora Film/Originals/<date> (never overwrites).
 *  opts.names: { id: new file name } (Rename files) · opts.backupDir: a second copy goes there too.
 *  Returns where each original ended up ({ id: path }) so the Library can show its folder. */
ipcMain.handle('src:copy', async (_e, ids, opts) => {
  opts = opts || {};
  // opts.destDir: where originals go (a dated folder is made inside) · opts.backupOnly: "Use in place" + backup.
  const dir = path.join(opts.destDir ? String(opts.destDir) : path.join(exportsDir(), 'Originals'), today());
  if (!opts.backupOnly) await fs.promises.mkdir(dir, { recursive: true });
  let n = 0, backedUp = 0, backupError = '';
  const paths = {};
  const backupDir = opts.backupDir ? path.join(String(opts.backupDir), today()) : '';
  if (backupDir) { try { await fs.promises.mkdir(backupDir, { recursive: true }); } catch (e) { backupError = e.message; } }
  for (const id of ids || []) {
    const f = srcFiles.get(String(id)); if (!f) continue;
    const name = safeName((opts.names && opts.names[id]) || path.basename(f.path));
    if (!opts.backupOnly) { try { const to = uniquePath(dir, name); await fs.promises.copyFile(f.path, to, fs.constants.COPYFILE_EXCL); paths[id] = to; n++; } catch (e) { } }
    if (backupDir && !backupError) {
      try { await fs.promises.copyFile(f.path, uniquePath(backupDir, name), fs.constants.COPYFILE_EXCL); backedUp++; } catch (e) { backupError = e.message; }
    }
  }
  return { copied: n, dir, paths, backedUp, backupError };
});
/** Which of these files still exist (for "Photo missing"). */
ipcMain.handle('lib:exists', async (_e, list) => Promise.all((list || []).map(p => fs.promises.access(String(p)).then(() => true, () => false))));
/** Relink: the person points at the file. */
ipcMain.handle('lib:pickFile', async (_e, name) => {
  const r = await dialog.showOpenDialog(win, { title: 'Find ' + (name || 'the photo'), properties: ['openFile'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});
/** Relink: look for files with this name (and size) on the drives and in the usual folders. */
ipcMain.handle('lib:search', async (_e, wanted) => {
  wanted = (wanted || []).map(w => ({ name: String(w.name).toLowerCase(), size: +w.size || 0 }));
  const roots = (await listVolumes()).map(v => v.path).concat(listFolders().map(f => f.path), [app.getPath('home')]);
  const found = {}, seen = new Set(), deadline = Date.now() + 20000;
  async function walk(dir, depth) {
    if (depth > 6 || Date.now() > deadline || seen.has(dir) || Object.keys(found).length >= wanted.length) return;
    seen.add(dir);
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!/^(windows|program files.*|programdata|appdata|library|system|node_modules|system volume information)$/i.test(e.name)) await walk(p, depth + 1); continue; }
      const i = wanted.findIndex(w => w.name === e.name.toLowerCase());
      if (i < 0 || found[i]) continue;
      try { const st = await fs.promises.stat(p); if (!wanted[i].size || st.size === wanted[i].size) found[i] = p; } catch (_) { }
    }
  }
  for (const r of roots) await walk(r, 0);
  return wanted.map((_, i) => found[i] || null);
});
// ---------------------------------------------------------------- Library backup (Settings › Backup)
const backupDirDefault = () => path.join(app.getPath('documents'), 'Lumora Backups');
function writeBackup(dir, json, keep) {
  dir = dir || backupDirDefault();
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const name = `Lumora Backup ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.lumorabackup`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, json);
  // Keep the newest N.
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.lumorabackup')).sort().reverse();
  all.slice(Math.max(1, keep || 10)).forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch (_) { } });
  return { file, size: Buffer.byteLength(json) };
}
ipcMain.handle('backup:write', (_e, o) => { try { return writeBackup(o.dir, String(o.json), o.keep); } catch (e) { return { error: e.message }; } });
ipcMain.on('backup:writeSync', (e, o) => { try { e.returnValue = writeBackup(o.dir, String(o.json), o.keep); } catch (err) { e.returnValue = { error: err.message }; } });
ipcMain.handle('backup:list', async (_e, dir) => {
  dir = dir || backupDirDefault();
  try { return fs.readdirSync(dir).filter(f => f.endsWith('.lumorabackup')).sort().reverse().map(f => { const st = fs.statSync(path.join(dir, f)); return { name: f, path: path.join(dir, f), size: st.size, time: st.mtimeMs }; }); } catch (_) { return []; }
});
ipcMain.handle('backup:read', (_e, file) => { try { return fs.readFileSync(String(file), 'utf8'); } catch (_) { return null; } });
ipcMain.handle('backup:defaultDir', () => backupDirDefault());
/** A folder for the import backup copy. */
ipcMain.handle('lib:chooseDir', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: title || 'Choose a folder' });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// ---------------------------------------------------------------- export: write files straight into a folder
ipcMain.handle('exp:defaultDir', () => exportsDir());
ipcMain.handle('lib:originalsDir', () => path.join(exportsDir(), 'Originals'));
ipcMain.handle('exp:chooseDir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Export to folder' });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});
ipcMain.handle('exp:save', async (_e, o) => {
  let dir = String(o.dir || exportsDir());
  if (o.subfolder) dir = path.join(dir, safeName(o.subfolder));
  await fs.promises.mkdir(dir, { recursive: true });
  let p = path.join(dir, safeName(o.name));
  if (fs.existsSync(p)) {
    if (o.ifExists === 'skip') return { skipped: true, path: p };
    if (o.ifExists !== 'overwrite') p = uniquePath(dir, safeName(o.name));
  }
  await fs.promises.writeFile(p, Buffer.from(o.bytes));
  return { path: p };
});
ipcMain.handle('shell:showItem', (_e, p) => { shell.showItemInFolder(String(p)); });
ipcMain.handle('shell:openPath', (_e, p) => shell.openPath(String(p)));

// ---------------------------------------------------------------- window + menu
function pickPhotos() { if (win) win.webContents.executeJavaScript("typeof pickFiles === 'function' && pickFiles()", true).catch(() => {}); }

// Edit menu commands go to the desktop interface first (copy/paste edits, select photos);
// in a text box, or in the older web interface, they do the normal text command.
function deskCommand(name, fallback) {
  return () => {
    if (!win) return;
    const wc = win.webContents;
    if (name === 'paste' && !clipboard.readImage().isEmpty()) return wc.paste(); // a picture: import it
    wc.executeJavaScript(`typeof deskMenu === 'function' && deskMenu(${JSON.stringify(name)})`, true)
      .then(done => { if (!done) fallback(wc); }).catch(() => fallback(wc));
  };
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  const template = [
    ...(mac ? [{ label: app.name, submenu: [{ role: 'about' }, { label: 'Check for Updates…', click: () => checkForUpdates(true) }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [
      { label: 'Open Photos…', accelerator: 'CmdOrCtrl+O', click: pickPhotos },
      { label: 'Open Exports Folder', click: () => shell.openPath(exportsDir()) },
      { type: 'separator' },
      mac ? { role: 'close' } : { role: 'quit', label: 'Exit' },
    ] },
    { label: 'Edit', submenu: [
      { role: 'cut' },
      { label: 'Copy', accelerator: 'CmdOrCtrl+C', click: deskCommand('copy', wc => wc.copy()) },
      { label: 'Paste', accelerator: 'CmdOrCtrl+V', click: deskCommand('paste', wc => wc.paste()) },
      { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: deskCommand('selectAll', wc => wc.selectAll()) },
    ] },
    { label: 'View', submenu: [
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [
      { label: 'Lumora Film Website', click: () => shell.openExternal(WEBSITE) },
      ...(mac ? [] : [{ label: 'Check for Updates…', click: () => checkForUpdates(true) }]),
      { label: `About Lumora Film (${app.getVersion()})`, click: () => dialog.showMessageBox(win, { message: `Lumora Film ${app.getVersion()}`, detail: 'Film-style photo editor for Windows and Mac.\n' + WEBSITE }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  // The window comes back as it was left: maximised (also the first time), or at its last size and place.
  const ws = windowState.read();
  win = new BrowserWindow({
    width: ws.width || 1400, height: ws.height || 900, x: ws.x, y: ws.y, minWidth: 960, minHeight: 640,
    backgroundColor: '#0B0B0C', title: 'Lumora Film', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (process.env.LUMORA_SMOKE) {
    win.webContents.on('console-message', (e, level, message) => {
      const lv = e && e.level !== undefined ? e.level : level, msg = e && e.message !== undefined ? e.message : message;
      if (/^(2|3|warning|error)$/.test(String(lv))) process.stdout.write('[page] ' + msg + '\n');
      if (/Content Security Policy|Content-Security-Policy/i.test(String(msg))) smokeCsp.push(String(msg).slice(0, 200));
    });
    win.webContents.once('did-finish-load', () => setTimeout(smokeTest, 3000));
  } else win.once('ready-to-show', () => { if (ws.maximized !== false) win.maximize(); if (ws.fullScreen) win.setFullScreen(true); win.show(); });
  windowState.track(win);
  win.webContents.on('did-finish-load', flushOpen);
  // Settings › Ask before quitting during an export: the page tells us while something must not be cut off.
  win.on('close', e => {
    if (!quitGuard || forceClose) return;
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Keep working', 'Quit anyway'], defaultId: 0, cancelId: 0, message: quitGuard, detail: 'Quitting now stops it.' });
    if (r === 0) e.preventDefault(); else forceClose = true;
  });

  // Links to other sites open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });

  // The editor's "Save" downloads go straight to Pictures/Lumora Film.
  win.webContents.session.on('will-download', (_e, item) => {
    item.setSavePath(uniquePath(exportsDir(), item.getFilename()));
  });

  win.loadURL(ORIGIN + '/index.html');
}

// ---------------------------------------------------------------- build self-test (LUMORA_SMOKE=1)
// Used by the build: opens the app hidden, runs the offline AI once on a test picture, prints the result and quits.
let smokeStage = 'start'; // which check was running (shown if the test times out)
const smokeCsp = []; // page messages about the Content Security Policy (blocked files or the "insecure" warning)
const FIXTURES = process.env.LUMORA_FIXTURES || path.join(__dirname, 'scripts', 'fixtures'); // the build's test pictures (not in the installer)
// ---------------------------------------------------------------- window size and place (userData/window.json)
const windowState = {
  file: () => path.join(app.getPath('userData'), 'window.json'),
  read() {
    let st = {};
    try { st = JSON.parse(fs.readFileSync(this.file(), 'utf8')) || {}; } catch (_) { }
    // Only a place that is still on one of the screens (a second monitor may be gone).
    if (st.x != null && st.y != null) {
      const { screen } = require('electron');
      const on = screen.getAllDisplays().some(d => { const b = d.workArea; return st.x + 100 > b.x && st.y + 50 > b.y && st.x + 100 < b.x + b.width && st.y + 50 < b.y + b.height; });
      if (!on) { delete st.x; delete st.y; }
    }
    return st;
  },
  track(w) {
    let timer = 0;
    const save = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!w || w.isDestroyed()) return;
        const b = w.getNormalBounds();
        try { fs.writeFileSync(this.file(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: w.isMaximized(), fullScreen: w.isFullScreen() })); } catch (_) { }
      }, 400);
    };
    ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'].forEach(ev => w.on(ev, save));
    w.on('close', () => { clearTimeout(timer); try { const b = w.getNormalBounds(); fs.writeFileSync(this.file(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: w.isMaximized(), fullScreen: w.isFullScreen() })); } catch (_) { } });
  },
};

async function smokeTest() {
  const out = (msg) => process.stdout.write('[smoke] ' + msg + '\n');
  const timer = setTimeout(() => { out('TIMEOUT at: ' + smokeStage); app.exit(2); }, process.env.LUMORA_SMOKE_REAL ? 1500000 : 600000);
  const smokeFace = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(FIXTURES, 'face-exif.jpg')).toString('base64');
  try {
    const r = await win.webContents.executeJavaScript(`(async () => {
      const res = { ui: typeof deskBoot === 'function', engine: typeof FDE === 'object' && typeof FDE.subjectWarp === 'function' };
      const c = document.createElement('canvas'); c.width = 320; c.height = 320;
      const g = c.getContext('2d'); g.fillStyle = '#6f8fb0'; g.fillRect(0, 0, 320, 320); g.fillStyle = '#c0442f'; g.beginPath(); g.arc(160, 180, 80, 0, 7); g.fill();
      const px = g.getImageData(0, 0, 320, 320).data;
      const w = new Worker('ai-worker.js');
      w.onerror = ev => { res.workerError = ev.message; };
      const run = (type, img) => new Promise((ok, no) => { w.onmessage = e => { if (e.data.type === 'result') ok(e.data); else if (e.data.type === 'error') no(e.data); }; w.postMessage({ type, job: 1, img }, [img.buf]); });
      try {
        const m = await run('subject', { w: 320, h: 320, buf: px.slice().buffer });
        let inside = 0, outside = 0;
        for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) { const v = m.mask[y * 320 + x]; if (Math.hypot(x - 160, y - 180) < 60) inside += v; else if (Math.hypot(x - 160, y - 180) > 110) outside += v; }
        res.subject = { inside: Math.round(inside / 11310), outside: Math.round(outside / (102400 - 38013)) };
      } catch (e) { res.subject = { error: (e.code || '') + ' ' + (e.message || String(e)) }; }
      // Faces: a real portrait (NASA, public domain) must give a face with both detectors.
      try {
        const bmp = await createImageBitmap(await (await fetch(${JSON.stringify(smokeFace)})).blob());
        const fit = (W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
          const k = Math.min(W / bmp.width, H / bmp.height), w = bmp.width * k, h = bmp.height * k; g.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h); return g.getImageData(0, 0, W, H).data; };
        const r2 = await run('face', { w: 320, h: 240, buf: fit(320, 240).slice().buffer });
        res.face = { found: r2.faces.length, score: r2.faces[0] ? +r2.faces[0].score.toFixed(2) : 0 };
        const r3 = await run('yunet', { w: 640, h: 640, buf: fit(640, 640).slice().buffer });
        res.face.yunet = r3.faces.length;
      } catch (e) { res.face = { error: (e.code || '') + ' ' + (e.message || String(e)) }; }
      w.terminate();
      // 16-bit RAW develop + 16-bit render (ai/libraw16.wasm) on a synthetic DNG.
      try {
        const dng = FDR16.testDng(384, 256);
        const dev = await W.run('raw', { type: 'raw16', buf: dng.buffer, maxEdge: 0 }, [dng.buffer]);
        const r16 = await W.run('export', { type: 'export16', img16: dev.img16, params: M.defaults(), stats: null, tw: dev.img16.w, th: dev.img16.h, sharpen: 'Off', sharpenLevel: 1 }, [dev.img16.buf]);
        const o16 = new Uint16Array(r16.img16.buf), lv = new Set(); for (let i = 1; i < o16.length; i += 3) lv.add(o16[i]);
        res.raw16 = { w: r16.img16.w, h: r16.img16.h, levels: lv.size };
        const tif = await TIFF.encode({ w: r16.img16.w, h: r16.img16.h, data: o16 }, { bits: 16, icc: deskColor.icc('p3') });
        res.raw16.tiff = (await TIFF.decode(tif)).w === r16.img16.w;
      } catch (e) { res.raw16 = { error: e.message || String(e) }; }
      try { const gi = await W.run('thumbs', { type: 'gpuInfo' }); res.gpu = gi.gpu; } catch (e) { res.gpu = { error: e.message || String(e) }; }
      return JSON.stringify(res);
    })()`, true);
    const o = JSON.parse(r);
    o.version = app.getVersion();
    smokeStage = 'HEIC'; out('stage: HEIC');
    // HEIC/HEIF: every sample the build made (scripts/fixtures/*.heic) must open upright, with its colours,
    // camera details and colour profile kept.
    o.heic = [];
    const heicFiles = fs.existsSync(FIXTURES) ? fs.readdirSync(FIXTURES).filter(f => /\.heic$/i.test(f)) : [];
    if (!heicFiles.length) o.heic.push({ error: 'no HEIC sample in this build' });
    const ref = nativeImage.createFromBuffer(fs.readFileSync(path.join(FIXTURES, 'face-exif.jpg')));
    const means = im => { const b = im.toBitmap(), n = b.length / 4, m = [0, 0, 0]; for (let i = 0; i < b.length; i += 4) { m[0] += b[i + 2]; m[1] += b[i + 1]; m[2] += b[i]; } return m.map(v => Math.round(v / n)); }; // toBitmap is BGRA
    const refMean = means(ref);
    for (const f of heicFiles) {
      const t = { file: f };
      try {
        const t0 = Date.now(), jpg = await heic().toJpeg(fs.readFileSync(path.join(FIXTURES, f)));
        const im = nativeImage.createFromBuffer(jpg), sz = im.getSize(), m = means(im);
        t.ms = Date.now() - t0; t.size = sz.width + 'x' + sz.height; t.rgb = m; t.ref = refMean;
        t.camera = /LumoraTest/.test(jpg.toString('latin1', 0, 4000));
        t.icc = jpg.includes(Buffer.from('ICC_PROFILE', 'latin1'));
        const orient = require('./thumbs.js').jpegOrientation(jpg);
        t.orientation = orient;
        t.ok = sz.width === 400 && sz.height === 400 && m.every((v, i) => Math.abs(v - refMean[i]) <= 14) && t.camera && orient <= 1;
      } catch (e) { t.error = String(e.message || e); }
      o.heic.push(t);
    }
    smokeStage = 'real camera files'; out('stage: real camera files');
    // Real camera files (scripts/fixtures/real, public-domain samples from raw.pixls.us), in the packed app:
    // each must give a grid thumbnail, develop (8-bit preview and 16-bit) to a real picture, and show its camera.
    if (process.env.LUMORA_SMOKE_REAL) {
      // The window must stay responsive while thumbnails are made: the app's main thread may never stall for long.
      let lagLast = Date.now(), lagMax = 0;
      const lagTimer = setInterval(() => { const now = Date.now(); lagMax = Math.max(lagMax, now - lagLast - 50); lagLast = now; }, 50);
      o.real = [];
      const REAL = path.join(FIXTURES, 'real');
      let samples = [];
      try { samples = JSON.parse(fs.readFileSync(path.join(REAL, 'samples.json'), 'utf8')); } catch (_) { }
      if (!samples.length) o.real.push({ error: 'no real camera files in this build' });
      for (const smp of samples) {
        const p = path.join(REAL, smp.file), t = { camera: smp.camera };
        try {
          const st = fs.statSync(p);
          const th = await thumbMaker().get({ path: p, size: st.size, mtime: st.mtimeMs, raw: true }).catch(() => null);
          t.thumb = th ? th.length : 0;
          const id = String(++openId); opened.set(id, p);
          const r = JSON.parse(await win.webContents.executeJavaScript(`(async () => {
            const r = {};
            try {
              const f = new File([await (await fetch('__open/${id}')).blob()], ${JSON.stringify(smp.file)});
              r.raw = await isRawBlob(f);
              let t0 = performance.now();
              const d = await developRaw(f, 1600, 1600);
              r.ms8 = Math.round(performance.now() - t0); r.size = d.img.w + 'x' + d.img.h; r.full = d.fullW + 'x' + d.fullH;
              let m = 0, q = 0, n = 0; const px = d.img.data;
              for (let i = 0; i < px.length; i += 4 * 97) { const y = (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114) / 255; m += y; q += y * y; n++; }
              m /= n; r.mean = +m.toFixed(3); r.sd = +Math.sqrt(Math.max(0, q / n - m * m)).toFixed(3);
              r.big = Math.max(d.img.w, d.img.h) >= 1000;
              const ex = F.readExif(await f.arrayBuffer());
              const g = (grp, tag) => ex && ex[grp] && ex[grp][tag] ? ex[grp][tag].val : null;
              r.model = String(g('ifd0', 0x0110) || '').trim(); r.iso = g('exif', 0x8827); r.shutter = !!g('exif', 0x829A); r.fnum = !!g('exif', 0x829D); r.focal = !!g('exif', 0x920A);
              const buf = await f.arrayBuffer(); t0 = performance.now();
              const dev = await W.run('raw', { type: 'raw16', buf, maxEdge: 1024, space: 1 }, [buf]);
              r.ms16 = Math.round(performance.now() - t0); r.size16 = dev.img16.w + 'x' + dev.img16.h;
            } catch (e) { r.error = String((e && e.message) || e).slice(0, 200); }
            return JSON.stringify(r);
          })()`, true));
          opened.delete(id);
          Object.assign(t, r);
          t.ok = !r.error && r.raw && r.big && r.mean > 0.03 && r.mean < 0.97 && r.sd > 0.02 && !!r.model && !!r.iso && t.thumb > 2000 && !!r.size16;
        } catch (e) { t.error = String(e.message || e).slice(0, 200); }
        o.real.push(t);
        out('real ' + JSON.stringify(t));
      }
      clearInterval(lagTimer);
      o.mainLagMs = lagMax;
    }
    smokeStage = 'scene AI'; out('stage: scene AI');
    // Scene AI in the app: sky found in a sky photo and not on its white rocket (the white walls taken for sky),
    // a person found in a portrait — through the same functions Select Sky / Select Subject use.
    try {
      const url = f => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(FIXTURES, f)).toString('base64');
      o.scene = JSON.parse(await win.webContents.executeJavaScript(`(async () => {
        const load = async u => { const b = await createImageBitmap(await (await fetch(u)).blob()); const c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
          const g = c.getContext('2d'); g.drawImage(b, 0, 0); return { w: c.width, h: c.height, buf: g.getImageData(0, 0, c.width, c.height).data.buffer }; };
        const t0 = performance.now();
        const sky = await aiSkyBits(await load(${JSON.stringify(url('sky-nasa.jpg'))}), 192, 128);
        const ms = Math.round(performance.now() - t0);
        const people = await aiPeopleBits(await load(${JSON.stringify(url('face-exif.jpg'))}), 160, 160);
        if (!sky) return JSON.stringify({ error: 'no scene model' });
        let top = 0, nTop = 0, rocket = 0, nR = 0;
        for (let y = 0; y < 128; y++) for (let x = 0; x < 192; x++) { const v = sky[y * 192 + x] > 128;
          if (y < 64) { top += v; nTop++; }
          if (y > 128 * 0.4 && y < 128 * 0.85 && x > 192 * 0.485 && x < 192 * 0.515) { rocket += v; nR++; } }
        let p = 0; if (people) for (const v of people) p += v > 128;
        return JSON.stringify({ skyTop: +(top / nTop).toFixed(2), skyOnRocket: +(rocket / Math.max(1, nR)).toFixed(2), people: people ? +(p / people.length).toFixed(2) : 0, ms });
      })()`, true));
    } catch (e) { o.scene = { error: String(e.message || e) }; }
    smokeStage = 'grid'; out('stage: grid');
    // Photo grids with more photos than fit must scroll, not squeeze the rows (photos piled up on a 267-photo card).
    o.grid = JSON.parse(await win.webContents.executeJavaScript(`(() => {
      const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:500px;display:flex;flex-direction:column;z-index:-1;visibility:hidden';
      const g = document.createElement('div'); g.className = 'd-grid';
      for (let i = 0; i < 300; i++) { const c = document.createElement('div'); c.className = 'd-cell'; g.appendChild(c); }
      box.appendChild(g); document.body.appendChild(box);
      const a = g.children[0].getBoundingClientRect(), cols = getComputedStyle(g).gridTemplateColumns.split(' ').length, b = g.children[cols].getBoundingClientRect();
      const r = { cell: Math.round(a.height), rowGap: Math.round(b.top - a.bottom), scroll: g.scrollHeight };
      box.remove(); return JSON.stringify(r);
    })()`, true));
    o.csp = smokeCsp.slice(0, 5);
    smokeStage = 'native AI'; out('stage: native AI');
    // The native AI (onnxruntime-node) inside the real app: the CLIP image encoder once.
    try {
      const inf = await aiNative.info();
      if (inf.models.clip) { const t0 = Date.now(); const c = await aiNative.run('clip', [{ dims: [1, 3, 224, 224], data: new Float32Array(3 * 224 * 224).fill(0.1) }]); o.native = { clip: c.outputs[c.names[0]].dims.join('x'), ms: Date.now() - t0 }; }
      else o.native = { skipped: inf.error || 'no model' };
      // AI Denoise "Best" (NAFNet width64) on a flat grey tile with noise: the result must be cleaner and keep the grey.
      if (inf.models.nafnet64) {
        const n = 256 * 256, t = new Float32Array(3 * n);
        let s = 12345; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
        for (let i = 0; i < 3 * n; i++) t[i] = Math.min(1, Math.max(0, 0.5 + (rnd() - 0.5) * 0.2));
        const sd = a => { let m = 0, v = 0; for (let i = 0; i < a.length; i++) m += a[i]; m /= a.length; for (let i = 0; i < a.length; i++) v += (a[i] - m) * (a[i] - m); return [m, Math.sqrt(v / a.length)]; };
        const t0 = Date.now(), d = await aiNative.run('nafnet64', [{ dims: [1, 3, 256, 256], data: t }]), od = d.outputs[d.names[0]].data;
        const [mi, si] = sd(t), [mo, so] = sd(od);
        o.native.nafnet64 = { dims: d.outputs[d.names[0]].dims.join('x'), ms: Date.now() - t0, noiseIn: +si.toFixed(4), noiseOut: +so.toFixed(4), meanOut: +mo.toFixed(3), ok: so < si * 0.5 && Math.abs(mo - mi) < 0.03 };
      } else o.native.nafnet64 = { skipped: 'not in this build' };
      // AI Denoise Fast: its model takes exactly the 256 px tiles the app now sends.
      try { const t0 = Date.now(), d = await aiNative.run('nafnet', [{ dims: [1, 3, 256, 256], data: new Float32Array(3 * 256 * 256).fill(0.5) }], { gpu: true });
        const v = d.outputs[d.names[0]]; o.native.nafnet = { dims: v.dims.join('x'), ms: Date.now() - t0, ok: v.dims.join('x') === '1x3x256x256' && Number.isFinite(v.data[1000]) }; }
      catch (e) { o.native.nafnet = { ok: false, error: String(e.message || e).slice(0, 200) }; }
      try { const i2 = await aiNative.info(); o.native.providers = i2.providers; o.native.gpuFallback = aiGpuBroken; } catch (_) { }
    } catch (e) { o.native = { error: String(e.message || e) }; }
    out(JSON.stringify(Object.assign({}, o, { real: o.real ? o.real.filter(t => t.ok).length + ' of ' + o.real.length + ' ok' : undefined })));
    const raw16ok = o.raw16 && !o.raw16.error && o.raw16.levels > 300 && o.raw16.tiff;
    const faceOk = o.face && !o.face.error && o.face.found >= 1 && o.face.yunet >= 1;
    const heicOk = o.heic.length > 0 && o.heic.every(t => t.ok);
    const sceneOk = o.scene && !o.scene.error && o.scene.skyTop > 0.6 && o.scene.skyOnRocket < 0.2 && o.scene.people > 0.2;
    const gridOk = o.grid && o.grid.cell > 50 && o.grid.rowGap >= 0 && o.grid.scroll > 3000;
    const realOk = !o.real || (o.real.length > 0 && o.real.every(t => t.ok) && o.mainLagMs < 1500);
    const native = o.native || {};
    const nativeOk = !native.error && !native.skipped && !!native.clip && !!(native.nafnet64 && native.nafnet64.ok) && !!(native.nafnet && native.nafnet.ok);
    const ok = o.ui && o.engine && o.subject && !o.subject.error && o.subject.inside > o.subject.outside && faceOk && nativeOk && raw16ok && heicOk && realOk && gridOk && sceneOk && !o.csp.length && /^\d+\.\d+\.\d+$/.test(o.version);
    if (!ok) {
      const why = Object.entries({ ui: o.ui && o.engine, subject: o.subject && !o.subject.error && o.subject.inside > o.subject.outside, face: faceOk, native: nativeOk, raw16: raw16ok,
        heic: heicOk, real: realOk, grid: gridOk, scene: sceneOk, csp: !o.csp.length, version: /^\d+\.\d+\.\d+$/.test(o.version) }).filter(([, v]) => !v).map(([k]) => k);
      out('failed checks: ' + why.join(', ') + ' · scene ' + JSON.stringify(o.scene) + ' · native ' + JSON.stringify(o.native) + ' · mainLagMs ' + o.mainLagMs + ' · grid ' + JSON.stringify(o.grid));
    }
    out(ok ? 'PASSED' : 'FAILED');
    clearTimeout(timer); app.exit(ok ? 0 : 1);
  } catch (e) { out('ERROR ' + (e && e.message || e)); clearTimeout(timer); app.exit(1); }
}

ipcMain.handle('app-version', () => app.getVersion());
// Offline AI, native (big models).
// The big AI runs in its own process (ai-host.js), so the window never waits on it.
let aiProc = null, aiSeq = 0;
const aiJobs = new Map();
function aiHost() {
  if (aiProc) return aiProc;
  const file = path.join(__dirname, 'ai-host.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  aiProc = utilityProcess.fork(file, [], { serviceName: 'Lumora Film AI', stdio: 'inherit' });
  aiProc.on('message', m => {
    const j = aiJobs.get(m && m.id);
    if (!j) return;
    aiJobs.delete(m.id);
    if (m.error) j.no(new Error(m.error)); else j.ok(m.r);
  });
  aiProc.on('exit', code => {
    for (const j of aiJobs.values()) j.no(new Error('The AI stopped unexpectedly (' + code + ')'));
    aiJobs.clear(); aiProc = null;
  });
  return aiProc;
}
const aiCall = (cmd, args) => new Promise((ok, no) => { const id = ++aiSeq; aiJobs.set(id, { ok, no }); aiHost().postMessage({ id, cmd, args }); });
// If the AI process stops while using the graphics card (a driver or Core ML problem), it is started again and the
// job is run once more on the processor; from then on this session keeps the AI on the processor.
let aiGpuBroken = false;
const aiNative = {
  info: () => aiCall('info', []),
  run: async (id, feeds, opts) => {
    const o = Object.assign({}, opts || {});
    if (aiGpuBroken) o.gpu = false;
    try { return await aiCall('run', [id, feeds, o]); }
    catch (e) {
      if (!/stopped unexpectedly/.test(String(e && e.message)) || o.gpu === false) throw e;
      aiGpuBroken = true;
      console.warn('[ai] the AI process stopped on the graphics card (' + id + '); running on the processor');
      return aiCall('run', [id, feeds, Object.assign(o, { gpu: false })]);
    }
  },
};
ipcMain.handle('gpu:pref', () => ({ high: HIGH_GPU, windows: gpuPrefNow }));
ipcMain.handle('gpu:setPref', (_e, high) => {
  setDeskConfig({ gpuPower: high ? 'high' : 'saving' });
  try { windowsGpuPreference(!!high); } catch (_) { }
  return { restart: true };
});
ipcMain.handle('ai:info', async () => Object.assign(await aiNative.info(), { gpuFallback: aiGpuBroken }));
ipcMain.handle('ai:run', async (_e, id, feeds, opts) => { try { return await aiNative.run(String(id), feeds, opts || {}); } catch (e) { return { error: String(e && e.message || e) }; } });
// "Edit in…" (external editors: Settings › External editors).
const extEdit = require('./ext-edit.js');
extEdit.setListener(o => { if (win && !win.isDestroyed()) win.webContents.send('ext:saved', o); });
ipcMain.handle('ext:detect', () => { try { return extEdit.detect(); } catch (_) { return []; } });
ipcMain.handle('ext:choose', async () => {
  const r = await dialog.showOpenDialog(win, process.platform === 'darwin' ? { title: 'Choose an app', defaultPath: '/Applications', properties: ['openFile'], filters: [{ name: 'Apps', extensions: ['app'] }] }
    : { title: 'Choose an app', defaultPath: process.env.ProgramFiles || undefined, properties: ['openFile'], filters: [{ name: 'Programs', extensions: process.platform === 'win32' ? ['exe'] : ['*'] }] });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  return { id: 'custom', name: path.basename(p).replace(/\.(app|exe)$/i, ''), path: p };
});
ipcMain.handle('ext:open', async (_e, o) => { try { return await extEdit.open(Object.assign({}, o, { fallbackDir: path.join(exportsDir(), 'Edit in') })); } catch (e) { return { error: String(e && e.message || e) }; } });
ipcMain.handle('ext:unwatch', (_e, token) => extEdit.unwatch(String(token)));
app.on('will-quit', () => extEdit.unwatchAll());
// First-launch terms: "Quit" closes Lumora on Mac too.
ipcMain.on('app:quit', () => app.quit());
ipcMain.on('quit-guard', (_e, text) => { quitGuard = text ? String(text).slice(0, 200) : ''; });
ipcMain.handle('open-exports-folder', () => shell.openPath(exportsDir()));
ipcMain.handle('check-for-updates', () => checkForUpdates(true));

app.whenReady().then(() => {
  protocol.handle(SCHEME, serve);
  buildMenu();
  queueOpen(photoArgs(process.argv));
  createWindow();
  if (!process.env.LUMORA_SMOKE) setTimeout(() => checkForUpdates(false), 8000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
