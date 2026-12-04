const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jarvis', {
  info: () => ipcRenderer.invoke('app:info'),
  restartBackend: () => ipcRenderer.invoke('backend:restart'),
  readLog: () => ipcRenderer.invoke('backend:log'),
  openLog: () => ipcRenderer.invoke('backend:openLog'),
  onBackendState: (fn) => ipcRenderer.on('backend:state', (_e, s) => fn(s)),
  onVoiceToggle: (fn) => ipcRenderer.on('voice:toggle', () => fn()),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close'),
  pin: (on) => ipcRenderer.send('win:pin', on),
  mood: (m) => ipcRenderer.send('jarvis:mood', m),
  onAsk: (fn) => ipcRenderer.on('jarvis:ask', (_e, q) => fn(q)),
  synth: (req) => ipcRenderer.invoke('tts:synth', req),
  listVoices: () => ipcRenderer.invoke('tts:voices'),
  installVoices: () => ipcRenderer.invoke('tts:installVoices'),
  voicesChanged: () => ipcRenderer.send('voices:changed'),
  onVoicesChanged: (fn) => ipcRenderer.on('voices:changed', () => fn()),
  onOpenVoiceEditor: (fn) => ipcRenderer.on('voices:open-editor', () => fn()),
});
