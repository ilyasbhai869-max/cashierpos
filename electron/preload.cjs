const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aghaDesktop', {
  getPrinters: () => ipcRenderer.invoke('agha:getPrinters'),
  printTicket: (job) => ipcRenderer.invoke('agha:printTicket', job),
  getConfig: () => ipcRenderer.invoke('agha:getConfig'),
  saveConfig: (cfg) => ipcRenderer.invoke('agha:saveConfig', cfg),
});
