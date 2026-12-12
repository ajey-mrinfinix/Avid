import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  ArrowUpRight, Check, ChevronDown, Clock3, Cpu, Download, FolderOpen, Gauge, Keyboard, Leaf,
  Info, LogIn, Monitor, Moon, PanelBottom, Palette, Plug, RotateCcw, Settings2, Sparkles, Sun, Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { AnimationSetting, StartupSetting } from './motion/useMotionPrefs'
import './settings.css'

export type Profile = 'light' | 'balanced' | 'full'
export type Theme = 'light' | 'dark'
export type Preferences = {
  profile: Profile; apiPort: number; idleSeconds: number; login: boolean; minimized: boolean;
  closeToTray: boolean; background: boolean; checkUpdates: boolean; hotkey: string;
  animations: AnimationSetting; startupAnimation: StartupSetting;
}

export const profiles: [Profile, string, string][] = [
  ['light', 'Light', 'Proofreading, spelling and style · about 1–2 GB'],
  ['balanced', 'Balanced', 'Light plus deep grammar and tone · about 4–7 GB'],
  ['full', 'Full', 'Balanced plus Qwen rewrites · about 12 GB or more'],
]
const resources: Record<Profile, LucideIcon> = { light: Leaf, balanced: Gauge, full: Zap }

const general = [
  { key: 'login', label: 'Launch at login', icon: LogIn },
  { key: 'minimized', label: 'Start minimized', icon: Monitor },
  { key: 'closeToTray', label: 'Close to tray', icon: PanelBottom },
  { key: 'background', label: 'Keep services running in the tray', icon: Cpu },
  { key: 'checkUpdates', label: 'Allow update checks', icon: Download },
] as const

type Option<Value extends string> = { value: Value; label: string; icon?: LucideIcon }
const themes: Option<Theme>[] = [{ value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }]
const motions: Option<AnimationSetting>[] = [
  { value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }, { value: 'off', label: 'Off' },
]
const startup: Option<StartupSetting>[] = [
  { value: 'full', label: 'Full' }, { value: 'short', label: 'Short' }, { value: 'off', label: 'Off' },
]
const resourceOptions = profiles.map(([value, label]) => ({ value, label, icon: resources[value] }))
const idleTimes = [
  { seconds: 0, label: 'Keep warm' },
  { seconds: 30, label: '30 seconds' },
  { seconds: 60, label: '1 minute' },
  { seconds: 180, label: '3 minutes' },
  { seconds: 300, label: '5 minutes' },
]

function SettingsCard({ title, icon: Icon, children, target }: { title: string; icon: LucideIcon; children: ReactNode; target?: string }) {
  const id = useId()
  return <section className="settings-card" aria-labelledby={id} data-guide-target={target} tabIndex={target ? -1 : undefined}>
    <header className="settings-card-heading">
      <span className="settings-section-icon"><Icon size={19} strokeWidth={1.75} aria-hidden /></span>
      <h2 id={id}>{title}</h2>
    </header>
    {children}
  </section>
}

function Segmented<Value extends string>({ label, value, options, onChange }: {
  label: string; value: Value; options: Option<Value>[]; onChange: (value: Value) => void;
}) {
  const name = useId()
  const style = {
    '--settings-count': options.length,
    '--settings-index': options.findIndex(option => option.value === value),
  } as CSSProperties
  return <fieldset className="settings-choice">
    <legend>{label}</legend>
    <div className="settings-segments" style={style}>
      <span className="settings-segment-selected" aria-hidden />
      {options.map(({ value: option, label: title, icon: Icon }) => <label key={option}>
        <input className="settings-radio" type="radio" name={name} value={option}
          checked={value === option} onChange={() => onChange(option)} />
        <span>{Icon && <Icon size={15} strokeWidth={1.75} aria-hidden />}{title}</span>
      </label>)}
    </div>
  </fieldset>
}

function SettingsSwitch({ label, icon: Icon, checked, onChange }: {
  label: string; icon: LucideIcon; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return <button type="button" className="settings-row settings-toggle" role="switch" aria-checked={checked}
    onClick={() => onChange(!checked)}>
    <span className="settings-row-icon"><Icon size={17} strokeWidth={1.75} aria-hidden /></span>
    <span className="settings-row-label">{label}</span>
    <span className="settings-switch-track" aria-hidden>
      <span className="settings-switch-thumb"><Check size={12} strokeWidth={2.5} /></span>
    </span>
  </button>
}

type Props = {
  settings: Preferences & { modelDirectory: string };
  theme: Theme; selectTheme: (theme: Theme) => void; save: (values: Partial<Preferences>) => void;
  selectProfile: (profile: Profile) => void; repair: () => void; extensions: () => void;
  replayIntro: () => void;
  updateConfigured: boolean; checkForUpdates: () => void; openReleases: () => void;
  hotkeyDraft?: string; changeHotkeyDraft: (value: string | undefined) => void;
}

export function DesktopSettings({
  settings, theme, selectTheme, save, selectProfile, repair, extensions, replayIntro, updateConfigured, checkForUpdates, openReleases,
  hotkeyDraft, changeHotkeyDraft,
}: Props) {
  const idleChoices = idleTimes.some(option => option.seconds === settings.idleSeconds)
    ? idleTimes : [...idleTimes, { seconds: settings.idleSeconds, label: `${settings.idleSeconds} seconds` }]
  return <main className="desktop-page settings-page">
    <h1>Settings</h1>
    <div className="settings-layout">
      <div className="settings-column">
        <SettingsCard title="Appearance" icon={Palette} target="settings-appearance">
          <div className="settings-body settings-choices">
            <Segmented label="Color theme" value={theme} options={themes} onChange={selectTheme} />
            <Segmented label="Animations" value={settings.animations} options={motions} onChange={animations => save({ animations })} />
            <Segmented label="Startup animation" value={settings.startupAnimation} options={startup}
              onChange={startupAnimation => save({ startupAnimation })} />
          </div>
        </SettingsCard>
        <SettingsCard title="Resources" icon={Cpu} target="settings-resource">
          <div className="settings-body settings-choices">
            <div>
              <Segmented label="Resource profile" value={settings.profile} options={resourceOptions} onChange={selectProfile} />
              <p key={settings.profile} className="settings-profile-detail">{profiles.find(([id]) => id === settings.profile)?.[2]}</p>
            </div>
            <label className="settings-row settings-idle">
              <span className="settings-row-icon"><Clock3 size={17} strokeWidth={1.75} aria-hidden /></span>
              <span className="settings-row-label">Model idle time</span>
              <span className="settings-select">
                <select value={settings.idleSeconds} onChange={event => save({ idleSeconds: Number(event.target.value) })}>
                  {idleChoices.map(({ seconds, label }) => <option key={seconds} value={seconds}>{label}</option>)}
                </select>
                <ChevronDown size={15} aria-hidden />
              </span>
            </label>
            <div className="settings-location">
              <FolderOpen size={17} strokeWidth={1.75} aria-hidden />
              <div><strong>Model location</strong><p>{settings.modelDirectory}</p></div>
            </div>
            <button className="settings-action" onClick={repair}><RotateCcw size={15} aria-hidden /> Repair or re-download</button>
          </div>
        </SettingsCard>
      </div>
      <div className="settings-column">
        <SettingsCard title="General" icon={Settings2} target="settings-updates">
          <div className="settings-body">
            <div className="settings-toggles">
              {general.map(({ key, label, icon }) => <SettingsSwitch key={key} label={label} icon={icon}
                checked={settings[key]} onChange={checked => save({ [key]: checked })} />)}
            </div>
            <form className="settings-hotkey" onSubmit={event => {
              event.preventDefault()
              if (hotkeyDraft) save({ hotkey: hotkeyDraft })
              changeHotkeyDraft(undefined)
            }}>
              <label><Keyboard size={17} strokeWidth={1.75} aria-hidden /> Open Avid hotkey
                <input value={hotkeyDraft ?? settings.hotkey} onChange={event => changeHotkeyDraft(event.target.value)} />
              </label>
              <button type="submit">Save hotkey</button>
            </form>
            <div className="settings-update">
              <button className="settings-action" disabled={!settings.checkUpdates || !updateConfigured}
                onClick={checkForUpdates}><Download size={15} aria-hidden /> Check for updates</button>
              <button className="settings-action" onClick={openReleases}><ArrowUpRight size={15} aria-hidden /> GitHub Releases</button>
              {!updateConfigured && <small>Update checks are available in the Windows installer.</small>}
            </div>
          </div>
        </SettingsCard>
        <SettingsCard title="Browser and Word" icon={Plug}>
          <div className="settings-body settings-integration">
            <p>Pair the browser extension and set up the Word add-in.</p>
            <button className="settings-action" onClick={extensions}><Sparkles size={15} aria-hidden />
              Manage extensions <ArrowUpRight size={15} aria-hidden />
            </button>
          </div>
        </SettingsCard>
        <SettingsCard title="About" icon={Info}>
          <div className="settings-body">
            <button className="settings-action" disabled={settings.animations === 'off'} onClick={replayIntro}>
              <RotateCcw size={15} aria-hidden /> Watch intro again
            </button>
          </div>
        </SettingsCard>
      </div>
    </div>
  </main>
}
