import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Gauge as GaugeIcon, MemoryStick, Moon, PanelLeft, Pause, Play, Power, RotateCw, Server, Square, Sun, Terminal } from 'lucide-react'
import { AnimatePresence, m } from 'framer-motion'
import { flushSync } from 'react-dom'
import { App } from './App'
import { Extensions } from './Extensions'
import { DesktopIntro } from './intro/DesktopIntro'
import { DesktopAbout } from './DesktopAbout'
import { DesktopGuide } from './DesktopGuide'
import { DesktopSettings, profiles } from './DesktopSettings'
import type { Preferences, Profile, Theme } from './DesktopSettings'
import { BrandLockup, BrandMark, Spinner, componentIcons, navigationIcons, serviceIcons, setupIcons, statusIcons } from './assets/icons'
import { AllSetArtwork, EmptyDictionaryArtwork, EmptyHistoryArtwork, LowDiskArtwork, NoInternetArtwork, WelcomeArtwork } from './assets/illustrations'
import { EmptyState, ProgressShimmer } from './assets/components'
import { loadDraft, storageKey } from './draft'
import { AnimatedNumber, DrawCheck, Gauge, MeterFill, MotionBox, MotionRoot, MotionToast, Skeleton, Sparkline, useListMotion } from './motion/components'
import { useMotionPrefs } from './motion/useMotionPrefs'
import type { AnimationSetting } from './motion/useMotionPrefs'
import { easing } from './motion/tokens'
import './desktop.css'
import './operations.css'

type Service = { state: string; retries: number; latency?: number; detail?: string; reused?: boolean }
type SetupRow = { id: string; label: string; detail: string; state: string; progress?: number;
  transfer?: { received: number; total: number; speed: number; eta: number | null } }
type Snapshot = { settings: Preferences & { installed: Profile | null; modelDirectory: string; paused: boolean; introSeen: boolean }; root: string; version: string;
  services: Record<string, Service>; progress: SetupRow[]; installing: boolean; installError: string; stackError: string;
  memory: { total: number; free: number }; updateConfigured: boolean; lastCheckMs?: number; introReplayRequest: number }
type System = { windows: string; x64: boolean; gpu: string | null; vram: number; vramUsed: number; ram: number; disk: number; runtimeDisk: number }
type Bridge = { snapshot: () => Promise<Snapshot>; system: () => Promise<System>;
  preferences: (value: Partial<Preferences>) => Promise<Snapshot>; action: (name: string, value?: unknown) => Promise<unknown>;
  startupTarget: (x: number, y: number) => void; effectiveMotion: (mode: AnimationSetting) => void;
  onWindowShow: (show: (duration: number) => void) => () => void; onWindowHide: (hide: (duration: number) => void) => () => void }

export const desktopBridge = (window as Window & { avidDesktop?: Bridge }).avidDesktop
type Page = keyof typeof navigationIcons
const gb = (size: number) => (size / 1024 ** 3).toFixed(1) + ' GB'
const serviceNames: Record<string, string> = { language: 'LanguageTool', backend: 'Avid API', ollama: 'Ollama' }
const serviceGlyphs = { language: componentIcons.LanguageTool, backend: Server, ollama: componentIcons.Ollama }
const serviceActions = [['start', Play], ['stop', Square], ['restart', RotateCw]] as const
const desktopThemeKey = 'avid.desktop.theme'

function initialDesktopTheme() {
  const saved = localStorage.getItem(desktopThemeKey)
  if (saved === 'light' || saved === 'dark') return saved
  return localStorage.getItem(storageKey) ? loadDraft().theme : 'dark'
}

async function dictionaryRequest(path: string, method = 'GET', word?: string) {
  const response = await fetch(new URL('/api/dictionary' + path, window.location.href), {
    method, headers: word ? { 'Content-Type': 'application/json' } : undefined,
    body: word ? JSON.stringify({ word }) : undefined,
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => null)
    throw new Error(typeof failure?.detail === 'string' ? failure.detail : 'Enter a single word or name.')
  }
  return response.status === 204 ? { words: [] } : await response.json() as { words: string[] }
}

function Dictionary({ notify }: { notify: (message: string) => void }) {
  const [names, setNames] = useState(false)
  const [words, setWords] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const list = useRef<HTMLUListElement>(null)
  useListMotion(list)
  const path = names ? '/names' : ''
  useEffect(() => {
    let current = true
    setWords([])
    setLoading(true)
    void dictionaryRequest(path).then(result => { if (current) setWords(result.words) }, error => {
      if (current) notify(error.message)
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [path, notify])

  async function edit(task: () => Promise<void>) {
    setBusy(true)
    try { await task(); setWords((await dictionaryRequest(path)).words) }
    catch (error) { notify((error as Error).message) }
    finally { setBusy(false) }
  }

  return <div className="desktop-page">
    <h1>Dictionary</h1>
    <div className="desktop-actions" data-guide-target="dictionary-lists" tabIndex={-1}>
      <button onClick={() => setNames(false)} aria-pressed={!names} disabled={busy}>Words</button>
      <button onClick={() => setNames(true)} aria-pressed={names} disabled={busy}>Exact names</button>
      <label className="desktop-file">Import .txt<input type="file" accept=".txt,text/plain" disabled={busy} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void edit(async () => {
          if (file.size > 64000) throw new Error('Choose a text file smaller than 64 KB.')
          const values = [...new Set((await file.text()).split(/\r?\n/).map(value => value.trim()).filter(Boolean))]
          if (values.length > 1000 || values.some(word => [...word].length > 100 || !/^\p{L}+(?:['’]\p{L}+)*$/u.test(word))) throw new Error('Use up to 1,000 entries, one word per line.')
          for (const word of values) await dictionaryRequest(path, 'POST', word)
          notify(`Imported ${values.length} entries.`)
        })
      }} /></label>
      <button disabled={!words.length} onClick={() => {
        const href = URL.createObjectURL(new Blob([words.join('\n') + '\n'], { type: 'text/plain' }))
        const anchor = document.createElement('a')
        anchor.href = href; anchor.download = names ? 'avid-names.txt' : 'avid-dictionary.txt'; anchor.click()
        window.setTimeout(() => URL.revokeObjectURL(href), 500)
      }}>Export .txt</button>
    </div>
    <form className="desktop-actions" data-guide-target="dictionary-form" tabIndex={-1} onSubmit={event => {
      event.preventDefault()
      if (draft.trim()) void edit(async () => { await dictionaryRequest(path, 'POST', draft.trim()); setDraft('') })
    }}>
      <input aria-label={names ? 'Name' : 'Custom word'} value={draft} onChange={event => setDraft(event.target.value)} placeholder={names ? 'Enter an exact name' : 'Enter a word'} maxLength={100} />
      <button type="submit" disabled={busy || !draft.trim()}>Add</button>
    </form>
    {loading ? <Skeleton /> : !words.length && (busy ? <p className="asset-inline"><Spinner size={16} /> Loading entries…</p> :
      <EmptyState artwork={EmptyDictionaryArtwork} title="No entries in this list yet." />)}
    <ul className="desktop-list" ref={list}>{words.map(word => <li key={word}>{word}<button disabled={busy} aria-label={`Remove ${word}`} onClick={() => void edit(async () => { await dictionaryRequest(path, 'DELETE', word) })}>Remove</button></li>)}</ul>
  </div>
}

export function Desktop() {
  const desktop = desktopBridge!
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [system, setSystem] = useState<System>()
  const [page, setPage] = useState<Page>(() => location.pathname === '/extensions' ? 'Extensions' : 'Editor')
  const [setupOpen, setSetupOpen] = useState(false)
  const [intro, setIntro] = useState<'first' | 'replay' | null>(null)
  const introStarted = useRef(false)
  const introAcknowledged = useRef(false)
  const [setupAttempt, setSetupAttempt] = useState(false)
  const [profile, setProfile] = useState<Profile>('light')
  const [consent, setConsent] = useState(false)
  const [toast, setToast] = useState('')
  const [theme, setTheme] = useState(initialDesktopTheme)
  const [logId, setLogId] = useState('backend')
  const [logs, setLogs] = useState('')
  const [hotkeyDraft, setHotkeyDraft] = useState<string>()
  const [narrow, setNarrow] = useState(false)
  const [latencies, setLatencies] = useState<number[]>([])
  const [guideReplay, setGuideReplay] = useState(0)
  const mark = useRef<HTMLDivElement>(null)
  const desktopView = useRef<HTMLDivElement>(null)
  const logView = useRef<HTMLPreElement>(null)
  const logPinned = useRef(true)
  const motion = useMotionPrefs(snapshot?.settings.animations ?? 'off')
  const preferenceVersion = useRef(0)
  const pendingPreferences = useRef(0)
  useEffect(() => desktop.onWindowShow(duration => {
    if (motion === 'off' || !duration) return
    desktopView.current?.animate(motion === 'full' ? [{ opacity: .35, transform: 'scale(.98)' }, { opacity: 1, transform: 'scale(1)' }]
      : [{ opacity: .5 }, { opacity: 1 }], { duration: Math.min(duration, 200), easing: 'ease-out' })
  }), [desktop, motion])
  useEffect(() => desktop.effectiveMotion(motion), [desktop, motion])
  useEffect(() => desktop.onWindowHide(duration => {
    if (motion === 'off') return
    desktopView.current?.animate(motion === 'full' ? [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.98)' }]
      : [{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-in' })
  }), [desktop, motion])
  useLayoutEffect(() => {
    const bounds = mark.current?.getBoundingClientRect()
    if (bounds) desktop.startupTarget(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  }, [snapshot?.settings.installed, narrow, desktop])
  useEffect(() => {
    if (logPinned.current) logView.current?.scrollTo({ top: logView.current.scrollHeight, behavior: motion === 'full' ? 'smooth' : 'instant' })
  }, [logs, motion])
  useEffect(() => {
    const sample = snapshot?.lastCheckMs
    if (sample !== undefined) setLatencies(current => [...current.slice(-7), sample])
  }, [snapshot?.lastCheckMs])

  function navigate(next: Page) {
    const route = next === 'Extensions' ? '/extensions' : '/'
    if (location.pathname !== route) history.pushState(null, '', route)
    if (next !== page) setGuideReplay(0)
    setPage(next)
  }

  useEffect(() => {
    const pop = () => { setGuideReplay(0); setPage(location.pathname === '/extensions' ? 'Extensions' : 'Editor') }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])

  useEffect(() => {
    let open = true
    const refresh = () => {
      if (pendingPreferences.current) return
      const version = preferenceVersion.current
      void desktop.snapshot().then(value => {
        if (open && version === preferenceVersion.current) setSnapshot(value)
      }, () => { if (open) setToast('Could not contact the desktop supervisor.') })
    }
    refresh()
    const timer = window.setInterval(refresh, 600)
    return () => { open = false; window.clearInterval(timer) }
  }, [desktop])
  useEffect(() => {
    if (!snapshot) return
    void desktop.system().then(setSystem, error => setToast(error.message))
  }, [desktop, snapshot?.settings.modelDirectory])
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(desktopThemeKey, theme)
  }, [theme])
  useEffect(() => {
    if (page !== 'Dashboard') return
    const refresh = () => { void desktop.action('logs', logId).then(value => setLogs(String(value))).catch(() => {}) }
    refresh()
    const timer = window.setInterval(refresh, 2200)
    const metrics = window.setInterval(() => { void desktop.system().then(setSystem).catch(() => {}) }, 10000)
    return () => { window.clearInterval(timer); window.clearInterval(metrics) }
  }, [desktop, logId, page])

  const action = async (name: string, value?: unknown) => {
    try { return await desktop.action(name, value) }
    catch (error) { setToast((error as Error).message); return undefined }
  }
  const save = (value: Partial<Preferences>) => {
    const version = ++preferenceVersion.current
    pendingPreferences.current++
    setSnapshot(current => current && { ...current, settings: { ...current.settings, ...value } })
    void desktop.preferences(value).then(result => {
      if (version === preferenceVersion.current) setSnapshot(result)
    }, error => setToast(error.message)).finally(() => { pendingPreferences.current-- })
  }
  const systemReady = Boolean(system?.x64)
  const diskLow = Boolean(system && (system.disk < (profile === 'full' ? 12 : 4) * 1024 ** 3 || system.runtimeDisk < 3 * 1024 ** 3))
  const needsSetup = !snapshot?.settings.installed || setupOpen || snapshot.installing
  const introSeen = snapshot?.settings.introSeen
  const introReplayRequest = snapshot?.introReplayRequest
  useEffect(() => {
    if (introSeen !== false || introStarted.current) return
    introStarted.current = true
    if (motion !== 'off') setIntro('first')
    else void desktop.action('finish-intro').catch(error => setToast(String(error)))
  }, [desktop, introSeen, motion])
  useEffect(() => {
    if (!introReplayRequest) return
    if (motion !== 'off') setIntro(current => current ?? 'replay')
    void desktop.action('ack-intro-replay', introReplayRequest).catch(error => setToast(String(error)))
  }, [desktop, introReplayRequest, motion])
  function acknowledgeIntro() {
    if (intro === 'first' && !introAcknowledged.current) {
      introAcknowledged.current = true
      void action('finish-intro')
    }
  }
  function finishIntro() {
    acknowledgeIntro()
    setIntro(null)
  }
  const installedNow = setupAttempt && snapshot?.progress.some(row => row.id === 'test' && row.state === 'ready') && !snapshot?.installing && !snapshot?.installError
  useEffect(() => {
    if (!installedNow || motion !== 'full') return
    let reset: (() => void) | undefined
    let live = true
    void import('canvas-confetti').then(({ default: confetti }) => {
      if (!live) return
      void confetti({ particleCount: 56, spread: 70, ticks: 72, origin: { x: .5, y: .45 }, disableForReducedMotion: true })
      reset = confetti.reset
    })
    return () => { live = false; reset?.() }
  }, [installedNow, motion])
  const setupStep = installedNow ? 5 : snapshot?.progress.some(row => row.id === 'test') ? 4 : snapshot?.installing ? 3 : system ? 2 : 1
  const projected = profile === 'full' ? 12 : 4
  const selectTheme = (next: Theme) => {
    if (next === theme) return
    const change = () => setTheme(next)
    if (motion !== 'full' || !document.startViewTransition) change()
    else document.startViewTransition(() => flushSync(change))
  }
  const title = <header className="desktop-title">
    <div><BrandLockup className="asset-title-mark" width={57} height={19} role="img" aria-label="Avid" aria-hidden={false} />{!needsSetup && <span>{page}</span>}</div>
    <details className="desktop-help-menu">
      <summary>Help</summary>
      <div className="desktop-help-popover">
        <button type="button" onClick={event => {
          event.currentTarget.closest('details')?.removeAttribute('open')
          setGuideReplay(value => value + 1)
          window.scrollTo({ top: 0, behavior: 'instant' })
        }}>Open section guide</button>
        <button type="button" disabled={motion === 'off'} onClick={event => {
          event.currentTarget.closest('details')?.removeAttribute('open')
          setIntro(current => current ?? 'replay')
        }}>Watch intro again</button>
      </div>
    </details>
    <button onClick={() => selectTheme(theme === 'dark' ? 'light' : 'dark')}>
      <span className="motion-theme-icon" key={theme}>{theme === 'dark' ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}</span>
      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
    </button>
  </header>
  const ramUsed = snapshot ? snapshot.memory.total - snapshot.memory.free : 0

  if (!snapshot) return <MotionRoot setting="off"><div className="desktop-app">{title}<Skeleton /></div></MotionRoot>

  const setupRows = snapshot.progress.filter(row => row.id !== 'test')
  const activeRow = snapshot.progress.find(row => row.state === 'active')
  const percentage = installedNow ? 100 : Math.floor(100 * setupRows.reduce((sum, row) => sum + (row.progress ?? 0), 0) / (setupRows.length + 1))

  return <MotionRoot setting={snapshot.settings.animations}><div className="desktop-app" ref={desktopView}>{title}
    {needsSetup ? <main className="desktop-wizard">
      <div className="desktop-page">
        <div className="asset-setup-hero"><h1>{installedNow ? 'Avid is ready' : 'Set up Avid'}</h1>
          <MotionBox key={installedNow ? 'ready' : 'welcome'} preset="scaleIn">{installedNow ? <AllSetArtwork /> : <WelcomeArtwork />}</MotionBox></div>
        <MeterFill fraction={setupStep / 5} />
        <ol className="desktop-steps" data-step={setupStep}>
          <li className={setupStep === 1 ? 'motion-step-active' : undefined}><setupIcons.System size={17} /> System check</li>
          <li className={setupStep === 2 ? 'motion-step-active' : undefined}><setupIcons.Download size={17} /> Download</li>
          <li className={setupStep === 3 ? 'motion-step-active' : undefined}><setupIcons.Install size={17} /> Install</li>
          <li className={setupStep === 4 ? 'motion-step-active' : undefined}><setupIcons.Verify size={17} /> Verify</li>
          {installedNow && <li><setupIcons.Done size={17} /> Done</li>}
        </ol>
        {!intro && <DesktopGuide key="setup" section="Setup" replay={guideReplay} />}
        <section className="desktop-card" data-guide-target="setup-device" tabIndex={-1}>
          <h2>This device</h2>
          <p>{system ? `${system.x64 ? 'Windows x64' : 'Unsupported Windows architecture'} · ${gb(system.ram)} RAM · ${gb(system.disk)} free at model location` : 'Checking your device…'}</p>
          {system && <p>{system.gpu ? `${system.gpu} · ${system.vram} MiB VRAM` : 'No NVIDIA GPU detected. Avid can use the CPU.'}</p>}
          <p>Package servers are contacted after you approve setup.</p>
          {!navigator.onLine && <EmptyState artwork={NoInternetArtwork} title="No network connection detected" description="Resume setup when online." />}
          {system?.x64 && diskLow && <EmptyState artwork={LowDiskArtwork} title="Available space may be limited" description="Setup checks existing files first and checks space before downloading missing components." />}
          {system && <div className="motion-disk" data-low={diskLow}><MeterFill fraction={projected * 1024 ** 3 / Math.max(1, system.disk)} /></div>}
          <p className="desktop-path">Models are stored in {snapshot.settings.modelDirectory}</p>
          <button disabled={snapshot.installing} onClick={() => void action('choose-models')}>Choose model location</button>
        </section>
        <fieldset className="desktop-card motion-setup-checklist" data-guide-target="setup-profile" tabIndex={-1}><legend>Choose components</legend>
          {profiles.map(([key, label, detail]) => <label className="desktop-option" key={key}>
            <input type="radio" name="profile" disabled={snapshot.installing} checked={profile === key} onChange={() => setProfile(key)} />
            <span><strong>{label}</strong><small>{detail}</small></span>
          </label>)}
          <label className="desktop-option"><input type="checkbox" checked disabled /> Python, Java, LanguageTool and spaCy</label>
          <div className="asset-component-row">
            <span><componentIcons.Python size={16} /> Python</span><span><componentIcons.Java size={16} /> Java</span>
            <span><componentIcons.LanguageTool size={16} /> LanguageTool</span><span><componentIcons.Dictionary size={16} /> Dictionary</span>
          </div>
          <label className="desktop-option"><input type="checkbox" checked={profile !== 'light'} disabled={snapshot.installing}
            onChange={event => setProfile(event.target.checked ? 'balanced' : 'light')} /> <componentIcons.LanguageModel size={16} /> Deep grammar and tone models</label>
          <label className="desktop-option"><input type="checkbox" checked={profile === 'full'} disabled={snapshot.installing}
            onChange={event => setProfile(event.target.checked ? 'full' : 'balanced')} /> <componentIcons.Ollama size={16} /> Ollama and Qwen rewriting model</label>
        </fieldset>
        {(snapshot.installing || !!snapshot.progress.length) && <section className="desktop-card" aria-labelledby="setup-progress-title">
          <div className="setup-progress-summary" data-complete={installedNow || undefined}>
            <div className="setup-progress-ring" role="progressbar" aria-labelledby="setup-progress-title" aria-valuenow={percentage}>
              <div aria-hidden="true"><Gauge value={percentage / 100} label="" size={78} /><strong><AnimatedNumber value={percentage} />%</strong></div>
            </div>
            <div>
              <h2 id="setup-progress-title">Installation progress</h2>
              <p>{installedNow ? 'All selected components verified' : snapshot.installError ? 'Setup paused or interrupted' : activeRow?.label ?? 'Checking installed components…'}</p>
              <MeterFill fraction={percentage / 100} />
            </div>
          </div>
          {snapshot.progress.map(row => <div className="desktop-progress" key={row.id}>
            <strong>{row.label}</strong><span className="asset-step-status" data-state={row.state}>
              {row.state === 'ready' ? <DrawCheck /> : row.state === 'error' ? <statusIcons.Error size={14} />
                : row.state === 'active' ? <Spinner size={14} /> : <statusIcons.Pending size={14} />}{row.state}
            </span><small>{row.detail}</small>
            {row.state === 'active' && !row.transfer?.total && <ProgressShimmer />}
            {!!row.transfer?.total && <><div className="motion-download" role="progressbar" aria-label={row.label}
              aria-valuenow={Math.floor(100 * row.transfer.received / row.transfer.total)}>
              <MeterFill fraction={row.transfer.received / row.transfer.total} />
              {row.state === 'active' && <ProgressShimmer />}</div>
              <small>{Math.floor(100 * row.transfer.received / row.transfer.total)}% downloaded
                {row.transfer.speed > 0 && <> · <AnimatedNumber value={row.transfer.speed / 1024 ** 2} decimals={1} /> MB/s</>}
                {row.transfer.eta !== null && <> · <AnimatedNumber value={Math.ceil(row.transfer.eta)} /> s remaining</>}</small></>}
          </div>)}
        </section>}
        {snapshot.installError && <p role="alert" className="desktop-error">{snapshot.installError}</p>}
        <div className="desktop-actions" data-guide-target="setup-install" tabIndex={-1}>
          {!snapshot.installing && !installedNow && <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Allow Avid to download the selected components</label>}
          {installedNow ? <button className="desktop-primary" onClick={() => { setSetupOpen(false); navigate('Editor') }}>Open editor</button> :
            snapshot.installing ? <button onClick={() => void action('pause-setup')}>Pause setup</button> :
            <button className="desktop-primary" disabled={!consent || !systemReady} onClick={() => {
              setSetupOpen(true)
              setSetupAttempt(true)
              void action('setup', profile)
            }}>{snapshot.installError ? 'Resume setup' : 'Download and install'}</button>}
          {!snapshot.installing && snapshot.settings.installed && <button onClick={() => setSetupOpen(false)}>Return to Avid</button>}
        </div>
      </div>
    </main> : <div className="desktop-layout" data-narrow={narrow}>
      <nav className="desktop-rail" aria-label="Avid">
        <div className="desktop-mark" ref={mark} aria-hidden><BrandMark width={24} height={24} /></div>
        <button className="motion-rail-toggle motion-tooltip-target" data-tooltip={narrow ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={narrow ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setNarrow(!narrow)}><PanelLeft size={15} aria-hidden /></button>
        {(Object.keys(navigationIcons) as Page[]).map(entry => {
          const Icon = navigationIcons[entry]
          return <button key={entry} aria-label={entry} aria-current={page === entry ? 'page' : undefined} onClick={() => navigate(entry)}>
            {page === entry && motion === 'full' && <m.span className="motion-indicator" layoutId="desktop-active" transition={easing.spring} />}
            <Icon size={19} />{!narrow && <span className="motion-nav-label">{entry}</span>}
          </button>
        })}
      </nav>
      <div className="desktop-content">
        {!intro && <DesktopGuide key={page} section={page} replay={guideReplay} />}
        <AnimatePresence mode="wait" initial={false}><MotionBox preset="page" key={page}>
        {page === 'Editor' && <App manageTheme={false} />}
        {page === 'Dashboard' && <main className="desktop-page desktop-dashboard">
          <div className="desktop-page-heading operations-heading">
            <h1>Dashboard</h1>
            <div className="desktop-actions operations-actions">
              <button className="desktop-primary" onClick={() => void action('start')}><Play size={15} aria-hidden /> Start services</button>
              <button onClick={() => void action('stop')}><Square size={15} aria-hidden /> Stop services</button>
              <button onClick={() => void action('toggle-pause')}>{snapshot.settings.paused ? <Play size={15} aria-hidden /> : <Pause size={15} aria-hidden />}
                {snapshot.settings.paused ? 'Resume checking' : 'Pause checking'}</button></div>
          </div>
          {snapshot.stackError && <p role="alert" className="desktop-error">{snapshot.stackError}</p>}
          <div className="desktop-grid desktop-metrics" data-guide-target="dashboard-metrics" tabIndex={-1}>
            <article className="desktop-card">
              <div className="motion-metric-heading"><h2><span className="operation-icon"><MemoryStick size={18} aria-hidden /></span> System memory</h2>
                <Gauge label="System memory gauge" value={ramUsed / Math.max(1, snapshot.memory.total)} /></div>
              <strong><AnimatedNumber value={ramUsed / 1024 ** 2} decimals={1} /> GB</strong><p>of {gb(snapshot.memory.total * 1024)} used</p>
              <meter aria-label="System memory used" max={snapshot.memory.total} value={ramUsed} />
            </article>
            <article className="desktop-card">
              <div className="motion-metric-heading"><h2><span className="operation-icon"><componentIcons.GPU size={18} /></span> GPU memory</h2>
                {system?.gpu && <Gauge label="GPU memory gauge" value={system.vramUsed / Math.max(1, system.vram)} />}</div>
              <strong>{system?.gpu ? <><AnimatedNumber value={system.vramUsed} /> MiB</> : '—'}</strong>
              <p>{system?.gpu ? `of ${system.vram} MiB used` : system ? 'No NVIDIA GPU detected' : 'Checking device…'}</p>
              {!!system?.vram && <meter aria-label="GPU memory used" max={system.vram} value={system.vramUsed} />}
            </article>
            <article className="desktop-card">
              <h2><span className="operation-icon"><GaugeIcon size={18} aria-hidden /></span> Proofreading latency</h2>
              <strong className="motion-latency" data-slow={(snapshot.lastCheckMs ?? 0) > 1200}><AnimatedNumber value={snapshot.lastCheckMs} />{snapshot.lastCheckMs !== undefined && ' ms'}</strong>
              <p>{snapshot.lastCheckMs === undefined ? 'Waiting for a check' : 'Last completed check'}</p>
              <Sparkline samples={latencies} label="Recent proofreading latency" />
            </article>
          </div>
          <div className="dashboard-columns">
            <section className="desktop-card dashboard-services" data-guide-target="dashboard-services" tabIndex={-1} aria-label="Local services">
              <header className="operation-header"><span className="operation-icon"><Power size={18} aria-hidden /></span><h2>Local services</h2></header>
            {Object.entries(snapshot.services).map(([id, state]) => {
              const Icon = serviceGlyphs[id as keyof typeof serviceGlyphs] ?? Server
              return <article className="service-card" key={id}>
            <div className="service-heading"><h3><Icon size={17} aria-hidden />{serviceNames[id]}</h3><p className="asset-service" data-status={state.state}>
              {state.state === 'ready' ? <serviceIcons.Running size={14} /> : state.state === 'error' ? <serviceIcons.Unreachable size={14} />
                : state.state === 'retrying' || state.state === 'starting' ? <serviceIcons.Restarting size={14} /> : <serviceIcons.Stopped size={14} />}
              {state.state}{state.reused ? ' · existing instance' : ''}
            </p></div>
            {state.latency !== undefined && <p>Health response {state.latency} ms</p>}
            {state.detail && <p>{state.detail} ({state.retries}/3 retries)</p>}
            <div className="desktop-actions operations-actions">{serviceActions.map(([command, CommandIcon]) => <button key={command} onClick={() => void action('service', `${command}:${id}`)}>
              {command === 'restart' && (state.state === 'retrying' || state.state === 'starting') ? <Spinner size={14} /> : <CommandIcon size={14} aria-hidden />}
              {command}</button>)}</div>
            </article>})}</section>
            <section className="desktop-card dashboard-log" data-guide-target="dashboard-log" tabIndex={-1}><header className="operation-header">
              <span className="operation-icon"><Terminal size={18} aria-hidden /></span><h2>Service log</h2><select aria-label="Service" value={logId} onChange={event => setLogId(event.target.value)}>
                {Object.entries(serviceNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select></header>
              {logs ? <pre ref={logView} onScroll={event => {
                const log = event.currentTarget
                logPinned.current = log.scrollHeight - log.clientHeight - log.scrollTop < 32
              }}>{logs.trimEnd().split('\n').map((line, index) => <span className="motion-log-line" key={line + index}>{line}</span>)}</pre>
                : <EmptyState artwork={EmptyHistoryArtwork} title="No events recorded for this service." />}
            </section>
          </div>
        </main>}
        {page === 'Dictionary' && <Dictionary notify={setToast} />}
        {page === 'Extensions' && <Extensions port={snapshot.settings.apiPort} savePort={apiPort => save({ apiPort })}
          action={desktop.action} notify={setToast} />}
        {page === 'Settings' && <DesktopSettings settings={snapshot.settings} theme={theme} selectTheme={selectTheme} save={save}
          selectProfile={selected => {
            if (profiles.findIndex(item => item[0] === selected) > profiles.findIndex(item => item[0] === snapshot.settings.installed)) {
              setProfile(selected); setSetupAttempt(false); setSetupOpen(true)
            } else save({ profile: selected })
          }}
          repair={() => {
            setProfile(snapshot.settings.profile); setConsent(false); setSetupAttempt(false); setSetupOpen(true)
          }} extensions={() => navigate('Extensions')} replayIntro={() => setIntro('replay')}
          hotkeyDraft={hotkeyDraft} changeHotkeyDraft={setHotkeyDraft} updateConfigured={snapshot.updateConfigured}
          openReleases={() => void action('open-project', 'releases')}
          checkForUpdates={() => void action('updates').then(value => {
            if (value !== undefined) setToast(value ? 'An update is available. Open GitHub Releases to get it.' : 'Avid is up to date.')
          })} />}
        {page === 'About' && <DesktopAbout version={snapshot.version} profile={snapshot.settings.profile}
          intro={motion === 'off' ? undefined : () => setIntro('replay')}
          guide={() => { setGuideReplay(value => value + 1); window.scrollTo({ top: 0, behavior: 'instant' }) }}
          open={link => void action('open-project', link)} />}
        </MotionBox></AnimatePresence>
      </div>
    </div>}
    {intro && motion !== 'off' && <DesktopIntro mode={motion} acknowledge={acknowledgeIntro} finish={finishIntro} />}
    <MotionToast message={toast} close={() => setToast('')} desktop />
  </div></MotionRoot>
}
