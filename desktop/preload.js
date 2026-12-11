// Lumora Film desktop: the bridge between the desktop interface and the computer
// (memory cards, USB drives, folders and saving exports). Nothing else is exposed to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumoraDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('app-version'),
  aiInfo: () => ipcRenderer.invoke('ai:info'),
  settingsChanged: o => ipcRenderer.send('settings:changed', o),
  cacheSizes: () => ipcRenderer.invoke('cache:sizes'),
  displays: () => ipcRenderer.invoke('sec2:displays'),
  secondScreen: o => ipcRenderer.invoke('sec2:set', o),
  onSecondClosed: fn => ipcRenderer.on('sec2:closed', () => fn()),
  cacheClear: kind => ipcRenderer.invoke('cache:clear', kind),
  cacheOpen: () => ipcRenderer.invoke('cache:open'),
  cacheMove: () => ipcRenderer.invoke('cache:move'),
  aiRun: (id, feeds, opts) => ipcRenderer.invoke('ai:run', id, feeds, opts),
  setQuitGuard: text => ipcRenderer.send('quit-guard', text || ''),
  quitApp: () => ipcRenderer.send('app:quit'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  // Import
  listSources: () => ipcRenderer.invoke('src:list'),
  scan: root => ipcRenderer.invoke('src:scan', root),
  chooseFolder: () => ipcRenderer.invoke('src:choose'),
  eject: root => ipcRenderer.invoke('src:eject', root),
  copyOriginals: (ids, opts) => ipcRenderer.invoke('src:copy', ids, opts),
  heicToJpeg: buf => ipcRenderer.invoke('heic:toJpeg', buf),
  gpuPref: () => ipcRenderer.invoke('gpu:pref'),
  gpuSetPref: high => ipcRenderer.invoke('gpu:setPref', high),
  // Grid thumbnails are shrunk in a page worker (never on the app's main thread): the app asks, the page answers.
  onThumbShrink: cb => ipcRenderer.on('thumb:shrink', (_e, m) => cb(m)),
  thumbShrunk: (id, buf) => ipcRenderer.send('thumb:shrunk', id, buf),
  // Library
  filesExist: paths => ipcRenderer.invoke('lib:exists', paths),
  pickFile: name => ipcRenderer.invoke('lib:pickFile', name),
  searchFiles: wanted => ipcRenderer.invoke('lib:search', wanted),
  chooseDir: title => ipcRenderer.invoke('lib:chooseDir', title),
  originalsDir: () => ipcRenderer.invoke('lib:originalsDir'),
  // Library backup
  backupWrite: o => ipcRenderer.invoke('backup:write', o),
  backupWriteSync: o => ipcRenderer.sendSync('backup:writeSync', o),
  backupList: dir => ipcRenderer.invoke('backup:list', dir),
  backupRead: file => ipcRenderer.invoke('backup:read', file),
  backupDefaultDir: () => ipcRenderer.invoke('backup:defaultDir'),
  // Edit in… (external editors)
  extDetect: () => ipcRenderer.invoke('ext:detect'),
  extChoose: () => ipcRenderer.invoke('ext:choose'),
  extOpen: o => ipcRenderer.invoke('ext:open', o),
  extUnwatch: token => ipcRenderer.invoke('ext:unwatch', token),
  onExtSaved: fn => ipcRenderer.on('ext:saved', (_e, o) => fn(o)),
  // Export
  defaultExportDir: () => ipcRenderer.invoke('exp:defaultDir'),
  chooseExportDir: () => ipcRenderer.invoke('exp:chooseDir'),
  saveFile: o => ipcRenderer.invoke('exp:save', o),
  showItem: p => ipcRenderer.invoke('shell:showItem', p),
  openPath: p => ipcRenderer.invoke('shell:openPath', p),
  openExportsFolder: () => ipcRenderer.invoke('open-exports-folder'),
});
