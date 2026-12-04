const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mascot', {
  setIgnore: (on) => ipcRenderer.send('mascot:ignore', !!on),
  onCursor: (fn) => ipcRenderer.on('mascot:cursor', (_e, c) => fn(c)),
  onJarvisMood: (fn) => ipcRenderer.on('mascot:jarvis-mood', (_e, m) => fn(m)),
  onCommand: (fn) => ipcRenderer.on('mascot:command', (_e, c) => fn(c)),
  openJarvis: () => ipcRenderer.send('mascot:open-jarvis'),
  talk: () => ipcRenderer.send('mascot:talk'),
  askMain: (q) => ipcRenderer.send('mascot:ask-main', q),
  focus: (on) => ipcRenderer.send('mascot:focus', !!on),
  menu: (state) => ipcRenderer.send('mascot:menu', state),
  synth: (req) => ipcRenderer.invoke('tts:synth', req),
  voicesChanged: () => ipcRenderer.send('voices:changed'),
  onVoicesChanged: (fn) => ipcRenderer.on('voices:changed', () => fn()),
});
