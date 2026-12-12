import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('avidDesktop', {
  snapshot: () => ipcRenderer.invoke('avid:snapshot'),
  system: () => ipcRenderer.invoke('avid:system'),
  preferences: (value: unknown) => ipcRenderer.invoke('avid:preferences', value),
  action: (name: string, value?: unknown) => ipcRenderer.invoke('avid:action', name, value),
  startupTarget: (x: number, y: number) => ipcRenderer.send('startup:target', x, y),
  effectiveMotion: (mode: string) => ipcRenderer.send('startup:motion', mode),
  onWindowShow: (show: (duration: number) => void) => {
    const listener = (_event: unknown, duration: number) => show(duration)
    ipcRenderer.on('startup:show', listener)
    return () => { ipcRenderer.removeListener('startup:show', listener) }
  },
  onWindowHide: (hide: (duration: number) => void) => {
    const listener = (_event: unknown, duration: number) => hide(duration)
    ipcRenderer.on('startup:hide', listener)
    return () => { ipcRenderer.removeListener('startup:hide', listener) }
  },
  onStartupMeasurement: (report: (measurement: unknown) => void) => {
    ipcRenderer.on('startup:measurement', (_event, measurement: unknown) => report(measurement))
  },
})
