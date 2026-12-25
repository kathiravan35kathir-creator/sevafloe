const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  load: () => ipcRenderer.invoke('db:load'),
  save: (obj) => ipcRenderer.invoke('db:save', obj),
  info: () => ipcRenderer.invoke('db:info'),
  exportBackup: (obj) => ipcRenderer.invoke('db:export', obj),
  importBackup: () => ipcRenderer.invoke('db:import'),
  saveText: (name, text, ext) => ipcRenderer.invoke('file:saveText', { name, text, ext }),
  pickImage: () => ipcRenderer.invoke('file:pickImage'),
  encrypt: (t) => ipcRenderer.invoke('secret:encrypt', t),
  decrypt: (b) => ipcRenderer.invoke('secret:decrypt', b),
  open: (url) => ipcRenderer.invoke('shell:open', url),
  showData: () => ipcRenderer.invoke('shell:showData'),
  printPdf: (opts) => ipcRenderer.invoke('print:pdf', opts),
  print: () => ipcRenderer.invoke('print:dialog'),
  notify: (opts) => ipcRenderer.invoke('notify', opts),
  setReminderCount: (n) => ipcRenderer.invoke('reminder:count', n),
  setPrefs: (p) => ipcRenderer.invoke('prefs:set', p),
  onNav: (fn) => ipcRenderer.on('nav', (_e, route) => fn(route)),
});
