const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('harbinAPI', {
  listMarkers: () => ipcRenderer.invoke('markers:list'),
  addMarker: (payload) => ipcRenderer.invoke('markers:add', payload),
  updateMarker: (payload) => ipcRenderer.invoke('markers:update', payload),
  deleteMarker: (id) => ipcRenderer.invoke('markers:delete', id),
  openAdmin: () => ipcRenderer.invoke('admin:open'),
  onMarkersChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('markers:changed', listener);
    return () => ipcRenderer.removeListener('markers:changed', listener);
  },
});

contextBridge.exposeInMainWorld('adminAPI', {
  getState: () => ipcRenderer.invoke('admin:state'),
  approve: (items) => ipcRenderer.invoke('admin:approve', items),
  upload: (keys) => ipcRenderer.invoke('admin:upload', keys),
  openInbox: () => ipcRenderer.invoke('admin:openInbox'),
  importFile: () => ipcRenderer.invoke('admin:importFile'),
  chooseRepo: () => ipcRenderer.invoke('admin:chooseRepo'),
});
