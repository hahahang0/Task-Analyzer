const { contextBridge, ipcRenderer } = require('electron');
const bridge = {
  openTeamDraft: (data) => ipcRenderer.invoke('taskbrief:open-team-draft', data),
  nativeOCR: (bytes) => ipcRenderer.invoke('taskbrief:native-ocr', bytes),
  converterPick: (tool) => ipcRenderer.invoke('taskbrief:converter-pick',tool),
  converterClear: () => ipcRenderer.invoke('taskbrief:converter-clear'),
  converterRun: (opts) => ipcRenderer.invoke('taskbrief:converter-run',opts),
  getState: () => ipcRenderer.invoke('taskbrief:get-state'),
  signIn: (options) => ipcRenderer.invoke('taskbrief:sign-in', options || {}),
  disconnect: () => ipcRenderer.invoke('taskbrief:disconnect'),
  setModel: (slug) => ipcRenderer.invoke('taskbrief:set-model', slug),
  generate: (input) => ipcRenderer.invoke('taskbrief:generate', input),
  cancel: (requestId) => ipcRenderer.invoke('taskbrief:cancel', requestId),
  saveDraftPdf: (sections) => ipcRenderer.invoke('taskbrief:save-draft-pdf', sections),
  openUsage: () => ipcRenderer.invoke('taskbrief:open-usage'),
  onProgress: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('taskbrief:progress', listener);
    return () => ipcRenderer.removeListener('taskbrief:progress', listener);
  },
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('taskbrief:state', listener);
    return () => ipcRenderer.removeListener('taskbrief:state', listener);
  },
};
contextBridge.exposeInMainWorld('taskBriefAI', bridge);
