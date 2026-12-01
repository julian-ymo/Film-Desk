// Lumora Film desktop: the bridge between the desktop interface and the computer
// (memory cards, USB drives, folders and saving exports). Nothing else is exposed to the page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumoraDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('app-version'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  // Import
  listSources: () => ipcRenderer.invoke('src:list'),
  scan: root => ipcRenderer.invoke('src:scan', root),
  chooseFolder: () => ipcRenderer.invoke('src:choose'),
  eject: root => ipcRenderer.invoke('src:eject', root),
  copyOriginals: ids => ipcRenderer.invoke('src:copy', ids),
  // Export
  defaultExportDir: () => ipcRenderer.invoke('exp:defaultDir'),
  chooseExportDir: () => ipcRenderer.invoke('exp:chooseDir'),
  saveFile: o => ipcRenderer.invoke('exp:save', o),
  showItem: p => ipcRenderer.invoke('shell:showItem', p),
  openPath: p => ipcRenderer.invoke('shell:openPath', p),
  openExportsFolder: () => ipcRenderer.invoke('open-exports-folder'),
});
