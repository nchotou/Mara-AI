const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tandemDesktop', {
  isDesktop: true,
  toggleHud: () => ipcRenderer.invoke('tandem:toggle-hud'),
  triggerKillSwitch: (reason) => ipcRenderer.invoke('tandem:kill-switch', reason),
});
