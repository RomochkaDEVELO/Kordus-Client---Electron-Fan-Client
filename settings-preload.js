const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  get: () => ipcRenderer.invoke('get-settings'),
  set: (s) => ipcRenderer.invoke('set-settings', s),
  test: () => ipcRenderer.send('test-notification'),
});
