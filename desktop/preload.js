const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('adminAPI', {
  getState: () => ipcRenderer.invoke('admin:state'),
  approve: (items) => ipcRenderer.invoke('admin:approve', items),
  upload: (keys) => ipcRenderer.invoke('admin:upload', keys),
  openInbox: () => ipcRenderer.invoke('admin:openInbox'),
  importFile: () => ipcRenderer.invoke('admin:importFile'),
  chooseRepo: () => ipcRenderer.invoke('admin:chooseRepo'),
});
