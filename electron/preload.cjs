const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aghaDesktop', {
  getPrinters: () => ipcRenderer.invoke('agha:getPrinters'),
  printTicket: (job) => ipcRenderer.invoke('agha:printTicket', job),
  getConfig: () => ipcRenderer.invoke('agha:getConfig'),
  saveConfig: (cfg) => ipcRenderer.invoke('agha:saveConfig', cfg),
  getPollerStatus: () => ipcRenderer.invoke('agha:getPollerStatus'),
  triggerPollNow: () => ipcRenderer.invoke('agha:triggerPollNow'),
  onPollerEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_ev, payload) => callback(payload);
    ipcRenderer.on('agha:poller-status', handler);
    return () => ipcRenderer.removeListener('agha:poller-status', handler);
  }
});
