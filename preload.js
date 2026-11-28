// Narrow bridge between the UI and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ghost', {
  getCfg: () => ipcRenderer.invoke('cfg:get'),
  setCfg: (patch) => ipcRenderer.invoke('cfg:set', patch),
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  capture: () => ipcRenderer.invoke('screen:capture'),
  transcribe: (buf) => ipcRenderer.invoke('stt:transcribe', buf),
  micPermission: () => ipcRenderer.invoke('perm:mic'),
  ask: (payload) => ipcRenderer.send('ai:ask', payload),
  cancel: (id) => ipcRenderer.send('ai:cancel', id),
  hide: () => ipcRenderer.send('win:hide'),
  quit: () => ipcRenderer.send('app:quit'),
  openScreenSettings: () => ipcRenderer.send('open:screen-settings'),
  onDelta: (fn) => ipcRenderer.on('ai:delta', (_e, d) => fn(d)),
  onDone: (fn) => ipcRenderer.on('ai:done', (_e, d) => fn(d)),
  onHotkey: (fn) => ipcRenderer.on('hotkey', (_e, name) => fn(name)),
  onClickThrough: (fn) => ipcRenderer.on('clickthrough', (_e, on) => fn(on)),
});
