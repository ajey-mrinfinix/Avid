import { BrowserWindow, ipcMain } from 'electron'
import type { IpcMainEvent } from 'electron'
import { join } from 'node:path'
import type { AnimationSetting, StartupSetting } from './settings'

type Stage = 'waiting' | 'ready' | 'disabled' | 'error'
export type BootState = { stages: [Stage, Stage, Stage]; done: boolean; failed: boolean }

export class StartupWindow {
  private splash?: BrowserWindow
  private main?: BrowserWindow
  private start = performance.now()
  private loaded = false
  private skipped = false
  private exiting = false
  private timer?: NodeJS.Timeout
  private guard?: NodeJS.Timeout
  private boot: BootState = { stages: ['waiting', 'waiting', 'waiting'], done: false, failed: false }
  private minimum = 2400
  private fast = 280
  private duration = 900
  private target = { x: 41, y: 73 }

  get active(): boolean { return Boolean(this.splash && !this.splash.isDestroyed()) }

  constructor(private readonly origin: string, private readonly mode: StartupSetting, private readonly animation: AnimationSetting) {}

  open(): void {
    if (this.mode === 'off' || this.animation === 'off') return
    const current = new BrowserWindow({
      width: 520, height: 360, center: true, show: false, frame: false, transparent: true,
      resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
      webPreferences: { preload: join(__dirname, 'splash-preload.js'), nodeIntegration: false, contextIsolation: true, sandbox: true },
    })
    this.splash = current
    current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    current.webContents.on('will-navigate', event => event.preventDefault())
    current.once('ready-to-show', () => { if (this.active) current.show() })
    current.on('closed', () => {
      this.splash = undefined
      clearTimeout(this.timer)
      clearTimeout(this.guard)
      if (!this.main?.isDestroyed()) this.main?.show()
    })
    void current.loadURL(this.origin + '/splash.html').catch(() => this.close())
    current.showInactive()
    this.guard = setTimeout(() => {
      this.update({ ...this.boot, failed: !this.boot.done || this.boot.failed, done: true })
      this.skipped = true
      this.consider()
      if (!this.main || !this.loaded) this.close()
    }, 20_000)

    ipcMain.handle('startup:preferences', event => {
      if (event.sender !== current.webContents) throw new Error('Invalid startup window.')
      return { startup: this.mode, reduced: this.animation === 'reduced' }
    })
    this.listen('startup:ready', (_event, value) => {
      if (value && typeof value === 'object') {
        const timing = value as Record<string, unknown>
        const number = (field: string, fallback: number, max: number) =>
          typeof timing[field] === 'number' ? Math.min(max, Math.max(0, timing[field])) : fallback
        this.minimum = number('minimum', this.minimum, 2400)
        this.fast = number('fast', this.fast, 280)
        this.duration = number('duration', this.duration, 900)
      }
      this.loaded = true
      this.start = performance.now()
      this.update(this.boot)
    })
    this.listen('startup:skip', () => { this.skipped = true; this.consider() })
    this.listen('startup:finished', (_event, value) => {
      this.main?.webContents.send('startup:measurement', value)
      this.close()
    })
  }

  private listen(channel: string, listener: (event: IpcMainEvent, value: unknown) => void) {
    ipcMain.on(channel, (event, value: unknown) => {
      if (this.active && event.sender === this.splash?.webContents) listener(event, value)
    })
  }

  setMain(window: BrowserWindow): void { this.main = window; this.consider() }
  setTarget(x: number, y: number): void {
    if (Number.isFinite(x) && Number.isFinite(y)) this.target = { x, y }
  }

  update(boot: BootState): void {
    this.boot = boot
    if (this.active && this.loaded) this.splash?.webContents.send('startup:update', boot)
    this.consider()
  }

  private consider(): void {
    if (!this.active || !this.loaded || !this.main || !this.boot.done || this.exiting) return
    clearTimeout(this.timer)
    const elapsed = performance.now() - this.start
    const fast = this.skipped || this.minimum < 2400 || elapsed < this.minimum
    const duration = this.skipped ? 0 : fast ? this.fast : this.duration
    const delay = this.skipped ? 0 : Math.max(0, this.minimum - elapsed - duration)
    this.timer = setTimeout(() => this.exit(duration), delay)
  }

  private exit(duration: number): void {
    const { splash, main } = this
    if (!this.active || !main || !splash || this.exiting) return
    this.exiting = true
    clearTimeout(this.guard)
    const start = splash.getContentBounds()
    const end = main.getContentBounds()
    const x = end.x + this.target.x - start.x - start.width / 2
    const y = end.y + this.target.y - start.y - start.height / 2 + 20
    main.webContents.send('startup:show', duration)
    main.showInactive()
    splash.webContents.send('startup:exit', { x, y, duration })
    this.guard = setTimeout(() => this.close(), duration + 500)
  }

  close(): void {
    clearTimeout(this.timer)
    clearTimeout(this.guard)
    if (this.active) this.splash?.destroy()
    if (this.main && !this.main.isDestroyed()) { this.main.show(); this.main.focus() }
  }
}
