// Lumora Film for Windows and Mac.
// A desktop window around the Lumora web editor (bundled in ./web at build time),
// so the desktop, web and Android versions share one film engine.
const { app, BrowserWindow, Menu, protocol, shell, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const WEB_DIR = path.join(__dirname, 'web');
const SCHEME = 'app';
const ORIGIN = SCHEME + '://lumora';
const WEBSITE = 'https://julian-ymo.github.io/lumora-film';
const RELEASES = 'https://github.com/julian-ymo/Film-Desk/releases/latest';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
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
  if (rel === '/' || rel === '') rel = '/index.html';
  // The desktop app ships its files with every version, so the offline service worker is not used.
  if (rel === '/sw.js') return new Response('Not found', { status: 404 });
  const file = path.normalize(path.join(WEB_DIR, rel));
  if (!file.startsWith(WEB_DIR + path.sep)) return new Response('Not found', { status: 404 });
  try {
    const data = await fs.promises.readFile(file);
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return new Response(data, { headers: { 'content-type': type, 'cache-control': 'no-cache' } });
  } catch (e) { return new Response('Not found', { status: 404 }); }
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

// ---------------------------------------------------------------- window + menu
function pickPhotos() { if (win) win.webContents.executeJavaScript("typeof pickFiles === 'function' && pickFiles()", true).catch(() => {}); }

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
    { label: 'Edit', submenu: [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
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
  win.once('ready-to-show', () => win.show());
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

ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('open-exports-folder', () => shell.openPath(exportsDir()));
ipcMain.handle('check-for-updates', () => checkForUpdates(true));

app.whenReady().then(() => {
  protocol.handle(SCHEME, serve);
  buildMenu();
  queueOpen(photoArgs(process.argv));
  createWindow();
  setTimeout(() => checkForUpdates(false), 8000);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
