const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deletedMessages', {
  get: () => ipcRenderer.invoke('get-deleted-messages'),
  clear: () => ipcRenderer.send('clear-deleted-messages'),
  onUpdate: (callback) => {
    const listener = (_event, messages) => callback(messages);
    ipcRenderer.on('deleted-messages-updated', listener);
    return () => ipcRenderer.removeListener('deleted-messages-updated', listener);
  },
});
