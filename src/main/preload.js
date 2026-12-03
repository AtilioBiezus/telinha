// Ponte segura entre a interface e o processo principal.
'use strict'
const { contextBridge, ipcRenderer } = require('electron')

const on = channel => cb => {
  const fn = (_e, ...args) => cb(...args)
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  getSources: () => ipcRenderer.invoke('get-sources'),
  selectSource: sel => ipcRenderer.invoke('select-source', sel),
  stopAppAudio: () => ipcRenderer.send('stop-app-audio'),
  onAppAudio: on('app-audio'),
  setLive: s => ipcRenderer.send('set-live', s),
  setPrefs: p => ipcRenderer.send('set-prefs', p),
  showWindow: () => ipcRenderer.send('show-window'),
  flash: () => ipcRenderer.send('flash'),
  notify: n => ipcRenderer.send('notify', n),
  setShortcuts: map => ipcRenderer.invoke('set-shortcuts', map),
  setAutostart: on => ipcRenderer.invoke('set-autostart', on),
  popoutOnTop: (name, on) => ipcRenderer.invoke('popout-on-top', name, on),
  appInfo: () => ipcRenderer.invoke('app-info'),
  installUpdate: () => ipcRenderer.send('install-update'),
  onTrayAction: on('tray-action'),
  onShortcut: on('shortcut'),
  onNotificationClick: on('notification-click'),
  onPopoutClosed: on('popout-closed'),
  onUpdateReady: on('update-ready')
})
