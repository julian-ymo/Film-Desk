// Lumora Film desktop: tells the web app it is running inside the desktop shell.
// Kept tiny on purpose: the editor itself is the same code as the web version.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumoraDesktop', {
  platform: process.platform,
  version: () => ipcRenderer.invoke('app-version'),
  openExportsFolder: () => ipcRenderer.invoke('open-exports-folder'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
});
