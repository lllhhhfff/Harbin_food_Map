const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('harbinAPI', {
  listMarkers: () => ipcRenderer.invoke('markers:list'),
  addMarker: (payload) => ipcRenderer.invoke('markers:add', payload),
  updateMarker: (payload) => ipcRenderer.invoke('markers:update', payload),
  deleteMarker: (id) => ipcRenderer.invoke('markers:delete', id),
});
