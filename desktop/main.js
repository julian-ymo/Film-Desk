// Lumora Film for Windows and Mac.
// A desktop window around the Lumora web editor (bundled in ./web at build time),
// so the desktop, web and Android versions share one film engine.
const { app, BrowserWindow, Menu, protocol, shell, dialog, ipcMain, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');

const WEB_DIR = path.join(__dirname, 'web');   // the web editor's engine (gh-pages)
const UI_DIR = path.join(__dirname, 'ui');     // the desktop interface (Import · Q Menu · Pro Edit · Export)
const AI_DIR = path.join(__dirname, 'ai');     // offline AI: onnxruntime-web + small models (added by the build)
const SCHEME = 'app';
const ORIGIN = SCHEME + '://lumora';
const WEBSITE = 'https://julian-ymo.github.io/lumora-film';
const RELEASES = 'https://github.com/julian-ymo/Film-Desk/releases/latest';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.onnx': 'application/octet-stream',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};
const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.tif', '.tiff', '.raf', '.dng', '.cr2', '.cr3', '.crw',
  '.nef', '.nrw', '.arw', '.srf', '.sr2', '.orf', '.rw2', '.raw', '.pef', '.srw', '.3fr', '.fff', '.iiq', '.rwl', '.x3f', '.erf', '.kdc',
  '.dcr', '.mrw', '.mos', '.mef']);

// The web app's files are served from app://lumora/ (a secure origin) so its worker,
// WebAssembly RAW decoder and saved data (IndexedDB, localStorage) behave as on the web.
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

let win = null;
let classicUi = false;     // View › Classic Editor
let pendingOpen = [];      // photo paths waiting for the window to be ready
const opened = new Map();  // id -> path, served to the page at app://lumora/__open/<id>
let openId = 0;

// ---------------------------------------------------------------- single instance + "Open with"
// A second copy (e.g. "Open with" while Lumora is open) hands its files to the first one and stops at once.
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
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
async function serve(request) {
  const url = new URL(request.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel.startsWith('/__open/')) {
    const p = opened.get(rel.slice(8));
    if (!p) return new Response('Not found', { status: 404 });
    try { return new Response(await fs.promises.readFile(p), { headers: { 'content-type': 'application/octet-stream' } }); }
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
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(data, { headers: { 'content-type': type, 'cache-control': 'no-cache' } });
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
async function checkForUpdates(manual) {
  if (!app.isPackaged) { if (manual) dialog.showMessageBox(win, { message: 'Updates are checked in the installed app.' }); return; }
  if (process.platform === 'win32' && getUpdater()) {
    const u = getUpdater();
    u.autoDownload = true;
    u.removeAllListeners('update-downloaded');
    u.once('update-downloaded', info => {
      dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1,
        message: `Lumora Film ${info.version} is ready`, detail: 'Restart to finish updating. Your photos, recipes and settings are kept.' })
        .then(r => { if (r.response === 0) u.quitAndInstall(); });
    });
    try {
      const r = await u.checkForUpdates();
      if (manual && (!r || !r.updateInfo || !versionNewer(r.updateInfo.version, app.getVersion()))) {
        dialog.showMessageBox(win, { message: `You have the latest version (${app.getVersion()}).` });
      } else if (manual) {
        dialog.showMessageBox(win, { message: `Downloading Lumora Film ${r.updateInfo.version}…`, detail: 'You will be asked to restart when it is ready.' });
      }
    } catch (e) { if (manual) dialog.showMessageBox(win, { type: 'warning', message: 'Could not check for updates.', detail: String(e.message || e) }); }
    return;
  }
  try {
    const res = await fetch('https://api.github.com/repos/julian-ymo/Film-Desk/releases/latest', { headers: { accept: 'application/vnd.github+json' } });
    const rel = await res.json();
    const latest = (rel && parseVersion(rel.name) ? rel.name : (rel && rel.tag_name)) || '';
    const hasMac = rel && Array.isArray(rel.assets) && rel.assets.some(a => /\.dmg$/i.test(a.name));
    if (hasMac && versionNewer(latest, app.getVersion())) {
      const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1,
        message: `Lumora Film ${parseVersion(latest).slice(0, 2).join('.')} is available`, detail: 'Download the new version and drag it into Applications. Your photos and recipes are kept.' });
      if (r.response === 0) shell.openExternal(RELEASES);
    } else if (manual) {
      dialog.showMessageBox(win, { message: `You have the latest version (${app.getVersion()}).` });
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

async function listVolumes() {
  const out = [];
  if (process.platform === 'win32') {
    const sys = (process.env.SystemDrive || 'C:').toUpperCase();
    for (let c = 68; c <= 90; c++) { // D: … Z:
      const letter = String.fromCharCode(c) + ':';
      if (letter === sys) continue;
      const root = letter + '\\';
      try { await fs.promises.access(root); } catch (e) { continue; }
      const dcim = fs.existsSync(path.join(root, 'DCIM'));
      out.push({ path: root, name: (dcim ? 'Memory card' : 'Drive') + ' (' + letter + ')', kind: dcim ? 'card' : 'drive' });
    }
  } else if (process.platform === 'darwin') {
    let names = [];
    try { names = await fs.promises.readdir('/Volumes'); } catch (e) { }
    for (const n of names) {
      const root = path.join('/Volumes', n);
      try { const real = await fs.promises.realpath(root); if (real === '/') continue; } catch (e) { continue; }
      const dcim = fs.existsSync(path.join(root, 'DCIM'));
      out.push({ path: root, name: n + (dcim ? ' (memory card)' : ''), kind: dcim ? 'card' : 'drive' });
    }
  } else {
    for (const base of ['/media', '/run/media']) {
      let users = [];
      try { users = await fs.promises.readdir(base); } catch (e) { continue; }
      for (const u of users) {
        let vols = [];
        try { vols = await fs.promises.readdir(path.join(base, u)); } catch (e) { continue; }
        for (const v of vols) { const root = path.join(base, u, v); const dcim = fs.existsSync(path.join(root, 'DCIM')); out.push({ path: root, name: v, kind: dcim ? 'card' : 'drive' }); }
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
/** Photos under [root]: a card's DCIM folder (or the folder itself), newest first, at most 5000. */
async function scanPhotos(root) {
  const start = fs.existsSync(path.join(root, 'DCIM')) ? path.join(root, 'DCIM') : root;
  const found = [], maxDepth = 4;
  async function walk(dir, depth) {
    if (found.length >= 5000) return;
    let entries = [];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < maxDepth) await walk(p, depth + 1); continue; }
      const ext = path.extname(e.name).toLowerCase();
      if (!PHOTO_EXT.has(ext)) continue;
      try {
        const st = await fs.promises.stat(p);
        const id = String(++srcSeq);
        srcFiles.set(id, { path: p, size: st.size });
        found.push({ id, name: e.name, size: st.size, mtime: st.mtimeMs, raw: RAW_EXT.has(ext), ext: ext.slice(1).toUpperCase(), folder: path.relative(start, dir) });
      } catch (err) { }
      if (found.length >= 5000) return;
    }
  }
  await walk(start, 0);
  found.sort((a, b) => b.mtime - a.mtime);
  return found;
}
/** The biggest JPEG stored inside a RAW file (its camera preview), or null. */
function embeddedJpeg(buf) {
  if (buf.length > 100 && buf.toString('latin1', 0, 15) === 'FUJIFILMCCD-RAW') {
    const off = buf.readUInt32BE(84), len = buf.readUInt32BE(88);
    if (off > 0 && off + len <= buf.length) return buf.subarray(off, off + len);
  }
  const SOI = Buffer.from([0xFF, 0xD8, 0xFF]), EOI = Buffer.from([0xFF, 0xD9]);
  let best = null, pos = 0;
  for (let n = 0; n < 64; n++) {
    const s = buf.indexOf(SOI, pos);
    if (s < 0) break;
    const e = buf.indexOf(EOI, s + 3);
    if (e < 0) break;
    if (!best || e + 2 - s > best.length) best = buf.subarray(s, e + 2);
    pos = s + 3;
  }
  return best && best.length > 4096 ? best : null;
}
const previewCache = new Map();
async function serveSource(id, preview) {
  const f = srcFiles.get(id);
  if (!f) return new Response('Not found', { status: 404 });
  try {
    const buf = await fs.promises.readFile(f.path);
    if (preview && RAW_EXT.has(path.extname(f.path).toLowerCase())) {
      let jpg = previewCache.get(id);
      if (jpg === undefined) { jpg = embeddedJpeg(buf); if (previewCache.size > 400) previewCache.clear(); previewCache.set(id, jpg); }
      if (!jpg) return new Response('No preview', { status: 404 });
      return new Response(jpg, { headers: { 'content-type': 'image/jpeg' } });
    }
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
/** Copies the originals into Pictures/Lumora Film/Originals/<date> (never overwrites). */
ipcMain.handle('src:copy', async (_e, ids) => {
  const dir = path.join(exportsDir(), 'Originals', today());
  await fs.promises.mkdir(dir, { recursive: true });
  let n = 0;
  for (const id of ids || []) {
    const f = srcFiles.get(String(id)); if (!f) continue;
    try { await fs.promises.copyFile(f.path, uniquePath(dir, path.basename(f.path)), fs.constants.COPYFILE_EXCL); n++; } catch (e) { }
  }
  return { copied: n, dir };
});

// ---------------------------------------------------------------- export: write files straight into a folder
ipcMain.handle('exp:defaultDir', () => exportsDir());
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
      // The previous (web) editor stays available for now; it uses the same Library.
      { label: 'Classic Editor', type: 'checkbox', checked: classicUi,
        click: item => { classicUi = item.checked; if (win) win.loadURL(ORIGIN + (classicUi ? '/web/index.html' : '/index.html')); } },
      { type: 'separator' },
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
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 960, minHeight: 640,
    backgroundColor: '#0B0B0C', title: 'Lumora Film', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (process.env.LUMORA_SMOKE) {
    win.webContents.on('console-message', (e, level, message) => {
      const lv = e && e.level !== undefined ? e.level : level, msg = e && e.message !== undefined ? e.message : message;
      if (/^(2|3|warning|error)$/.test(String(lv))) process.stdout.write('[page] ' + msg + '\n');
    });
    win.webContents.once('did-finish-load', () => setTimeout(smokeTest, 3000));
  } else win.once('ready-to-show', () => win.show());
  win.webContents.on('did-finish-load', flushOpen);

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
async function smokeTest() {
  const out = (msg) => process.stdout.write('[smoke] ' + msg + '\n');
  const timer = setTimeout(() => { out('TIMEOUT'); app.exit(2); }, 120000);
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
      try {
        const f = document.createElement('canvas'); f.width = 320; f.height = 240;
        const fd = f.getContext('2d').getImageData(0, 0, 320, 240).data;
        const r2 = await run('face', { w: 320, h: 240, buf: fd.slice().buffer });
        res.face = { found: r2.faces.length };
      } catch (e) { res.face = { error: (e.code || '') + ' ' + (e.message || String(e)) }; }
      w.terminate();
      return JSON.stringify(res);
    })()`, true);
    out(r);
    const o = JSON.parse(r);
    const ok = o.ui && o.engine && o.subject && !o.subject.error && o.subject.inside > o.subject.outside && o.face && !o.face.error;
    out(ok ? 'PASSED' : 'FAILED');
    clearTimeout(timer); app.exit(ok ? 0 : 1);
  } catch (e) { out('ERROR ' + (e && e.message || e)); clearTimeout(timer); app.exit(1); }
}

ipcMain.handle('app-version', () => app.getVersion());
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
