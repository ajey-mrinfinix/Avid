import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

export type Profile = 'light' | 'balanced' | 'full'
export type AnimationSetting = 'full' | 'reduced' | 'off'
export type StartupSetting = 'full' | 'short' | 'off'
export type Settings = {
  apiPort: number; token: string; modelDirectory: string; profile: Profile;
  installed: Profile | null; login: boolean; minimized: boolean; closeToTray: boolean;
  background: boolean; paused: boolean; checkUpdates: boolean; hotkey: string; idleSeconds: number;
  animations: AnimationSetting; startupAnimation: StartupSetting; introSeen: boolean;
}
export type Preferences = Pick<Settings, 'apiPort' | 'profile' | 'login' | 'minimized' | 'closeToTray' |
  'background' | 'checkUpdates' | 'hotkey' | 'idleSeconds' | 'animations' | 'startupAnimation'>
export const profiles: readonly Profile[] = ['light', 'balanced', 'full']
export function defaults(root: string): Settings {
  return {
    apiPort: 8000, token: randomBytes(32).toString('base64url'), modelDirectory: join(root, 'models'),
    profile: 'light', installed: null, login: false, minimized: false, closeToTray: false,
    background: true, paused: false, checkUpdates: false, hotkey: 'CommandOrControl+Alt+A', idleSeconds: 30,
    animations: 'full', startupAnimation: 'full', introSeen: false,
  }
}
export function preferences(base: Settings, change: unknown): Settings {
  if (!change || typeof change !== 'object') throw new Error('Invalid desktop preferences.')
  const next = change as Partial<Preferences>
  const result = { ...base }
  for (const field of ['login', 'minimized', 'closeToTray', 'background', 'checkUpdates'] as const) {
    if (typeof next[field] === 'boolean') result[field] = next[field]
  }
  if (next.profile && profiles.includes(next.profile)) result.profile = next.profile
  if (typeof next.hotkey === 'string' && /^(?:(?:CommandOrControl|Ctrl|Alt|Shift)\+){1,3}[A-Z0-9]$/.test(next.hotkey)) result.hotkey = next.hotkey
  if (typeof next.apiPort === 'number' && Number.isInteger(next.apiPort) && next.apiPort >= 1024 && next.apiPort <= 65535) result.apiPort = next.apiPort
  if (typeof next.idleSeconds === 'number' && Number.isInteger(next.idleSeconds) && next.idleSeconds >= 0 && next.idleSeconds <= 3600) result.idleSeconds = next.idleSeconds
  if (next.animations === 'full' || next.animations === 'reduced' || next.animations === 'off') result.animations = next.animations
  if (next.startupAnimation === 'full' || next.startupAnimation === 'short' || next.startupAnimation === 'off') result.startupAnimation = next.startupAnimation
  return result
}

export class SettingsStore {
  private pending = Promise.resolve()
  constructor(readonly root: string) {}
  async read(): Promise<Settings> {
    const initial = defaults(this.root)
    try {
      const saved = JSON.parse(await readFile(join(this.root, 'settings.json'), 'utf8')) as Partial<Settings> & { introPending?: boolean }
      const next = preferences(initial, saved)
      if (typeof saved.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(saved.token)) next.token = saved.token
      if (typeof saved.modelDirectory === 'string' && isAbsolute(saved.modelDirectory)) next.modelDirectory = saved.modelDirectory
      if (saved.installed && profiles.includes(saved.installed)) next.installed = saved.installed
      next.introSeen = typeof saved.introSeen === 'boolean' ? saved.introSeen
        : typeof saved.introPending === 'boolean' ? !saved.introPending : Boolean(next.installed)
      next.paused = saved.paused === true
      return next
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
      return initial
    }
  }
  save(value: Settings): Promise<void> {
    const serialized = JSON.stringify(value, null, 2)
    const save = this.pending.catch(() => {}).then(async () => {
      await mkdir(this.root, { recursive: true })
      const path = join(this.root, 'settings.json')
      await writeFile(path + '.tmp', serialized)
      await rename(path + '.tmp', path)
    })
    this.pending = save
    return save
  }
}
