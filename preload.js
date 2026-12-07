const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spaceAPI', {
  getSnapshot: () => ipcRenderer.invoke('app:get-snapshot'),
  getDisplays: () => ipcRenderer.invoke('app:get-displays'),
  addVideos: (kind) => ipcRenderer.invoke('app:add-videos', kind),
  setActiveVideo: (kind, relPath) => ipcRenderer.invoke('app:set-active-video', { kind, relPath }),
  removeVideo: (kind, relPath) => ipcRenderer.invoke('app:remove-video', { kind, relPath }),
  openMediaFolder: (kind) => ipcRenderer.invoke('app:open-media-folder', kind),
  saveThumb: (relPath, dataUrl) => ipcRenderer.invoke('app:save-thumb', { relPath, dataUrl }),
  updateConfig: (partial) => ipcRenderer.invoke('app:update-config', partial),

  listPorts: () => ipcRenderer.invoke('arduino:list-ports'),
  connectArduino: (portPath) => ipcRenderer.invoke('arduino:connect', portPath),
  disconnectArduino: () => ipcRenderer.invoke('arduino:disconnect'),

  sendControlCommand: (action, payload = {}) =>
    ipcRenderer.send('control:command', { action, ...payload }),

  sendProjectorEvent: (type, payload = {}) =>
    ipcRenderer.send('projector:event', { type, ...payload }),

  onStateUpdate: (callback) => {
    const handler = (_evt, data) => callback(data);
    ipcRenderer.on('app:state-update', handler);
    return () => ipcRenderer.removeListener('app:state-update', handler);
  },

  onPreviewFrame: (callback) => {
    const handler = (_evt, dataUrl) => callback(dataUrl);
    ipcRenderer.on('app:preview-frame', handler);
    return () => ipcRenderer.removeListener('app:preview-frame', handler);
  },

  onProjectorCommand: (callback) => {
    const handler = (_evt, cmd) => callback(cmd);
    ipcRenderer.on('projector:command', handler);
    return () => ipcRenderer.removeListener('projector:command', handler);
  },
});
