const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('toastApi', {
  onToast: (cb) => ipcRenderer.on('toast', (_e, p) => cb(p)),
  size: (h) => ipcRenderer.send('toast-size', h),
  click: () => ipcRenderer.send('toast-click'),
});
