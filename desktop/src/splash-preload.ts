import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('avidSplash', {
  preferences: () => ipcRenderer.invoke('startup:preferences'),
  ready: (timing: unknown) => ipcRenderer.send('startup:ready', timing),
  skip: () => ipcRenderer.send('startup:skip'),
  finished: (measurement: unknown) => ipcRenderer.send('startup:finished', measurement),
  onUpdate: (handler: (state: unknown) => void) => { ipcRenderer.on('startup:update', (_event, state) => handler(state)) },
  onExit: (handler: (target: unknown) => void) => { ipcRenderer.on('startup:exit', (_event, target) => handler(target)) },
})
