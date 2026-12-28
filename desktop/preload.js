const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('adminAPI', {
  getState: () => ipcRenderer.invoke('admin:state'),
  refreshRepo: () => ipcRenderer.invoke('admin:refreshRepo'),
  resolveSubmission: (payload) => ipcRenderer.invoke('admin:resolveSubmission', payload),
  openInbox: () => ipcRenderer.invoke('admin:openInbox'),
  importFile: () => ipcRenderer.invoke('admin:importFile'),
  chooseRepo: () => ipcRenderer.invoke('admin:chooseRepo'),
});
