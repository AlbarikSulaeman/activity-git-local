'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('localActivity', {
  getState: () => ipcRenderer.invoke('activity:get-state'),
  refresh: () => ipcRenderer.invoke('activity:refresh'),
  hide: () => ipcRenderer.invoke('activity:hide'),
  pickFolder: () => ipcRenderer.invoke('activity:pick-folder'),
  saveSettings: (settings) => ipcRenderer.invoke('activity:save-settings', settings),
  setSettingsOpen: (open) => ipcRenderer.invoke('activity:set-settings-open', open),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('activity:state', listener);
    return () => ipcRenderer.removeListener('activity:state', listener);
  },
});
