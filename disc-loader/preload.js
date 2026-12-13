'use strict'

// The page never reads a drive itself: it asks the main process for the discs and for a start.

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('netshellDisc', {
  scan: () => ipcRenderer.invoke('disc:scan'),
  start: (disc) => ipcRenderer.invoke('disc:start', disc),
  onChanged: (handler) => ipcRenderer.on('disc:changed', () => handler()),
})
