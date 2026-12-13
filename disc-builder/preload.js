'use strict'

// The page asks for the job, the tools and a run; the tools themselves run in the main process.

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('netshellBuilder', {
  state: () => ipcRenderer.invoke('builder:state'),
  pickSource: (job) => ipcRenderer.invoke('builder:pick-source', job),
  pickOutput: () => ipcRenderer.invoke('builder:pick-output'),
  run: (payload) => ipcRenderer.invoke('builder:run', payload),
  plan: (source) => ipcRenderer.invoke('builder:plan', source),
  download: () => ipcRenderer.invoke('builder:download'),
  pickDolphin: () => ipcRenderer.invoke('builder:pick-dolphin'),
  onTools: (handler) => ipcRenderer.on('builder:tools', (_event, value) => handler(value)),
  openFolder: (folder) => ipcRenderer.invoke('builder:open-folder', folder),
  onLog: (handler) => ipcRenderer.on('builder:log', (_event, text) => handler(text)),
  onRunning: (handler) => ipcRenderer.on('builder:running', (_event, payload) => handler(payload)),
  onDone: (handler) => ipcRenderer.on('builder:done', (_event, payload) => handler(payload)),
})
