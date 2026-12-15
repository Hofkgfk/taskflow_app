const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('taskflowDesktop', {
  getStartupState: () => ipcRenderer.invoke('taskflow:get-startup-state'),
  setStartupEnabled: enabled => ipcRenderer.invoke('taskflow:set-startup', enabled)
});
