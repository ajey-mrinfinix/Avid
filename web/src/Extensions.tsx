import { AutofillPresets } from './AutofillPresets'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BookOpen, Cable, Download, Globe2, Link2, LockKeyhole, Mail, Play, Puzzle, ScanLine, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { EmptyState } from './assets/components'
import { OfflineArtwork } from './assets/illustrations'
import { setupIcons } from './assets/icons'
import { Spinner } from './assets/icons'
import { AnimatedNumber, DrawCheck, Gauge, MeterFill, MotionBox, Skeleton, useListMotion } from './motion/components'
import { useMotionPrefs } from './motion/useMotionPrefs'
import type { Goals, Language } from './api'
import './extensions.css'

type Target = 'browser' | 'word'
type Browser = 'Chrome' | 'Edge' | 'Brave' | 'Vivaldi' | 'Firefox'
type Feature = 'underlines' | 'rewrite' | 'tone' | 'auto_check'
type ClientPreferences = Record<Feature, boolean> & { language: Language | null; goals: Goals | null }
type Linked = { integration: Target; version: string; browser: Browser | null; last_seen: number }
type State = { origins: string[]; clients: Record<string, Linked>; sites: Record<string, { enabled: boolean | null; last_used: number | null }>;
  allow_only: boolean; preferences: Record<Target, ClientPreferences> }
type BrowserInfo = { staged: string | null; bundled: string | null; folder: string; error: string }
type WordInfo = { staged: boolean; trusted: boolean; registered: boolean; expires: number | null }
type Pairing = { code: string; expires_at: number }
const browserURLs: Record<Browser, string> = {
  Chrome: 'chrome://extensions/', Edge: 'edge://extensions/', Brave: 'brave://extensions/',
  Vivaldi: 'vivaldi://extensions/', Firefox: 'about:addons',
}
const features: Record<Feature, string> = {
  underlines: 'Underlines or highlights', rewrite: 'Rewrite menu', tone: 'Tone badge', auto_check: 'Auto-check while typing',
}
const goalProfiles = {
  'General': { audience: 'general', formality: 'neutral', domain: 'general' },
  'Professional': { audience: 'knowledgeable', formality: 'formal', domain: 'business' },
  'Casual': { audience: 'general', formality: 'informal', domain: 'casual' },
}

async function integration<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
  const response = await fetch(`/api/integrations/${path}`, {
    method, headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail : 'Check the connection to Avid and try again.')
  }
  return response.json() as Promise<T>
}

function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const element = useRef<HTMLDialogElement>(null)
  useEffect(() => { element.current?.showModal() }, [])
  return <dialog className="extension-dialog" ref={element} aria-label={title} onCancel={event => { event.preventDefault(); close() }}>
    <div className="extension-heading"><h2>{title}</h2><button aria-label="Close dialog" onClick={close}>Close</button></div>{children}
  </dialog>
}

function Chip({ children, ready = false, seen, update }: { children: ReactNode; ready?: boolean; seen?: number; update?: boolean }) {
  return <span className="extension-chip motion-heartbeat" data-ready={ready} data-update={update}>
    {ready && seen && <span key={seen} aria-hidden />}{children}</span>
}

function ago(when: number, now: number) {
  const seconds = Math.max(0, Math.floor(now - when))
  return seconds < 5 ? 'just now' : seconds < 60 ? `${seconds}s ago` : seconds < 3600
    ? `${Math.floor(seconds / 60)}m ago` : `${Math.floor(seconds / 3600)}h ago`
}

function older(observed: string, bundled: string) {
  const left = observed.split('.').map(Number)
  const right = bundled.split('.').map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if ((left[i] ?? 0) !== (right[i] ?? 0)) return (left[i] ?? 0) < (right[i] ?? 0)
  }
  return false
}

export function Extensions({ port, savePort, action, notify }: {
  port: number; savePort: (port: number) => void; action: (name: string, value?: unknown) => Promise<unknown>; notify: (message: string) => void
}) {
  const [state, setState] = useState<State>()
  const [online, setOnline] = useState<boolean | null>(null)
  const [browserInfo, setBrowserInfo] = useState<BrowserInfo>()
  const [wordInfo, setWordInfo] = useState<WordInfo>()
  const [now, setNow] = useState(Date.now() / 1000)
  const [browser, setBrowser] = useState<Browser>('Chrome')
  const [modal, setModal] = useState<'browser' | 'word' | 'pair' | null>(null)
  const [step, setStep] = useState(0)
  const [share, setShare] = useState('')
  const [shareError, setShareError] = useState('')
  const [domain, setDomain] = useState('')
  const [portDraft, setPortDraft] = useState('')
  const [manualOrigin, setManualOrigin] = useState('')
  const [token, setToken] = useState('')
  const [pair, setPair] = useState<Pairing>()
  const [checked, setChecked] = useState<'idle' | 'waiting' | 'ok' | 'error'>('idle')
  const [latency, setLatency] = useState<number>()
  const [copied, setCopied] = useState('')
  const [reveal, setReveal] = useState(false)
  const copyTimer = useRef(0)
  const siteRows = useRef<HTMLTableSectionElement>(null)
  const motion = useMotionPrefs()
  useListMotion(siteRows)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  async function refresh() {
    try {
      const result = await integration<State>('status')
      if (!pending.current) setState(result)
      setOnline(true)
    } catch { setOnline(false) }
  }

  const readNative = async () => {
    const [extension, word] = await Promise.all([action('extension-info'), action('word-status')])
    setBrowserInfo(extension as BrowserInfo)
    setWordInfo(word as WordInfo)
  }

  useEffect(() => {
    void readNative().catch(error => notify(String(error.message)))
    void refresh()
    const polling = window.setInterval(() => void refresh(), 4000)
    const clock = window.setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => { window.clearInterval(polling); window.clearInterval(clock) }
  }, [port])

  async function run(task: () => Promise<unknown>, message?: string) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try { await task(); if (message) notify(message) }
    catch (error) { notify(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(error)) }
    finally { pending.current = false; setBusy(false) }
  }

  const mutate = (path: string, payload: unknown) => run(async () => setState(await integration<State>(path, 'PUT', payload)))
  const latest = (target: Target) => Object.values(state?.clients ?? {}).filter(client => client.integration === target)
    .sort((left, right) => right.last_seen - left.last_seen)[0]
  const seenBrowser = latest('browser')
  const seenWord = latest('word')
  const browserLive = !!(online && seenBrowser && now - seenBrowser.last_seen < 95)
  const wordLive = !!(online && seenWord && now - seenWord.last_seen < 95)
  const reloadNeeded = !!(seenBrowser && browserInfo?.staged && older(seenBrowser.version, browserInfo.staged))
  const browserStatus = reloadNeeded ? 'Ready to reload'
    : seenBrowser && browserInfo?.bundled && older(seenBrowser.version, browserInfo.bundled) ? 'Update available'
    : browserLive ? 'Connected' : seenBrowser ? 'Previously connected' : 'Not paired'
  const wordStatus = wordLive ? 'Connected' : !wordInfo?.staged ? 'Not set up' : !wordInfo.trusted ? 'Certificate missing'
    : seenWord ? 'Sideloaded' : wordInfo.registered ? 'Catalog registered' : 'Ready to sideload'
  const url = `http://127.0.0.1:${port}`
  const open = (name: typeof modal) => { setStep(0); setShareError(''); setModal(name) }
  const generatePairing = async () => {
    await action('prepare-pairing')
    setPair(await integration<Pairing>('pair/start', 'POST', {}))
    setOnline(true)
  }
  const pairUp = () => run(async () => {
    await generatePairing()
    open('pair')
  })
  const expiry = wordInfo?.expires
  const copy = (kind: string, command: () => Promise<unknown>) => run(async () => {
    await command()
    setCopied(kind)
    window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopied(''), 1500)
  })

  return <main className="desktop-page extensions-page">
    <h1>Extensions</h1>
    <AutofillPresets />
    <section className="desktop-card extension-heading extension-connection" aria-label="Connection summary">
      <div className="extension-endpoint"><span className="operation-icon"><Cable size={19} aria-hidden /></span>
        <div><strong>Local connection</strong><code>{url}</code></div></div>
      <Chip ready={browserLive && wordLive}>{online === null ? 'Checking backend' : !online ? 'Backend offline'
        : browserLive && wordLive ? 'All connected' : 'Partially connected'}</Chip>
      <button className="asset-inline" disabled={checked === 'waiting'} onClick={() => void run(async () => {
        setChecked('waiting')
        const started = performance.now()
        try {
          const ok = await action('test')
          setOnline(ok === true)
          if (!ok) throw new Error('The local backend is offline.')
          setLatency(performance.now() - started)
          setChecked('ok')
        } catch (error) { setChecked('error'); throw error }
      }, 'The local backend is online.')}>{checked === 'waiting' ? <Spinner size={15} /> : checked === 'ok' ? <DrawCheck /> : checked === 'error' ? <span className="motion-shake">×</span> : <ScanLine size={15} aria-hidden />} Test connection</button>
      {checked === 'ok' && <small><AnimatedNumber value={latency} /> ms</small>}
    </section>
    {online === false && <div className="extension-offline"><EmptyState artwork={OfflineArtwork} title="The local backend is offline" description="Start services now or choose Pair extension to start them and get a pairing code."
      action={<button className="extension-button" onClick={() => void run(() => action('start'))}><Play size={15} aria-hidden /> Start services</button>} /></div>}
    {online === null && <Skeleton />}
    <div className="extension-cards extension-overview motion-extension-cards">
      <section className="desktop-card extension-card" data-guide-target="extensions-browser" tabIndex={-1}>
        <div className="extension-heading"><span className="operation-icon"><Globe2 size={20} aria-hidden /></span><h2>Browser extension</h2><Chip ready={browserLive && !reloadNeeded} seen={seenBrowser?.last_seen} update={reloadNeeded || browserStatus === 'Update available'}>{browserStatus}</Chip></div>
        <p>{seenBrowser ? `${seenBrowser.browser ?? 'Chromium'} ${seenBrowser.version} · Seen ${ago(seenBrowser.last_seen, now)}` : 'Chrome, Edge, Brave and Vivaldi'}</p>
        <p>Bundled {browserInfo?.bundled ?? '—'} · Local folder {browserInfo?.staged ?? 'not prepared'}</p>
        {reloadNeeded && <p>The update is ready. Reload Avid on your browser’s extensions page, then refresh your writing tabs.</p>}
        {browserInfo?.error && <p role="alert" className="extension-warning">Could not refresh the extension files. {browserInfo.error}</p>}
        {!browserLive && browserInfo?.staged && <p>Already loaded in your browser? Select Pair extension and enter the code in the Avid popup.</p>}
        <div className="desktop-actions">
          <button className="extension-button" onClick={() => open('browser')}><Download size={15} aria-hidden /> Install extension</button>
          <button className="desktop-primary extension-button" disabled={busy} onClick={() => void pairUp()}>
            {busy ? <Spinner size={15} /> : <Link2 size={15} aria-hidden />} Pair extension</button>
          <details className="extension-menu"><summary aria-label="Browser extension actions">More</summary>
            <button onClick={() => void run(async () => { await action('repackage-extension'); await readNative() }, 'Extension files checked. Reload Avid in your browser.')}>Repair extension files</button>
            <details><summary>Reload extension</summary><p>Open the browser extensions page and click Reload on the Avid card.</p></details>
            <details><summary>Uninstall</summary><p>Choose Remove on the Avid card in the browser and confirm there. Remove its origin below to revoke access.</p></details>
          </details>
        </div>
      </section>
      <section className="desktop-card extension-card" data-guide-target="extensions-word" tabIndex={-1}>
        <div className="extension-heading"><span className="operation-icon"><BookOpen size={20} aria-hidden /></span><h2>Microsoft Word</h2><Chip ready={wordLive} seen={seenWord?.last_seen}>{wordStatus}</Chip></div>
        {seenWord && <p>Version {seenWord.version} · Seen {ago(seenWord.last_seen, now)}</p>}
        <p>{expiry ? `Certificate expires ${new Date(expiry).toLocaleDateString()}` : 'Local HTTPS certificate'}</p>
        {expiry && <div className="motion-disk" data-low={expiry - now * 1000 < 30 * 86400_000} role="img" aria-label="Certificate lifetime remaining">
          <MeterFill fraction={(expiry - now * 1000) / (90 * 86400_000)} /></div>}
        {expiry && expiry - now * 1000 < 30 * 86400_000 && <p className="extension-warning">Renew the local certificate in the setup wizard.</p>}
        <div className="desktop-actions">
          <button className="extension-button" onClick={() => open('word')}><Puzzle size={15} aria-hidden /> Set up add-in</button>
          <details className="extension-menu"><summary aria-label="Word add-in actions">More</summary>
            <button onClick={() => void run(async () => { await action('open-word'); await readNative() })}>Open manifest folder</button>
            <button onClick={() => void run(readNative, 'Certificate status refreshed.')}>Re-check certificate</button>
            <button onClick={() => void run(async () => { if (await action('word-remove')) { await readNative(); notify('Avid’s Word registration was removed.') } })}>Remove add-in registration</button>
          </details>
        </div>
      </section>
      <section className="desktop-card extension-card extension-outlook">
        <div className="extension-heading"><span className="operation-icon"><Mail size={19} aria-hidden /></span><h2>Microsoft Outlook</h2><Chip>Coming soon</Chip></div>
      </section>
    </div>

    <details className="desktop-card extension-advanced"><summary><LockKeyhole size={17} aria-hidden /> Connection and security</summary>
      <label>Backend URL <input readOnly value={url} /></label>
      <form className="desktop-actions" onSubmit={event => {
        event.preventDefault(); const value = Number(portDraft || port)
        if (value !== port) { savePort(value); setPortDraft(''); notify('Reload Avid in your browser and set the new port in its popup.') }
      }}>
        <label>API port <input type="number" required min={1024} max={65535} value={portDraft || port} onChange={event => setPortDraft(event.target.value)} /></label>
        <button>Save port</button>
      </form>
      <div className="desktop-actions"><label>API token <input className={token ? 'motion-token-reveal' : undefined} readOnly type={token ? 'text' : 'password'} value={token || '********************************'} /></label>
        <button onClick={() => void run(async () => {
          if (token) { setToken(''); return }
          const result = await action('show-token')
          setToken(String(result))
        })}>{token ? 'Hide' : 'Show'}</button>
        <button className="asset-inline" onClick={() => void copy('token', () => action('copy-token'))}>{copied === 'token' && <DrawCheck />}{copied === 'token' ? 'Copied' : 'Copy'}</button>
        <button disabled={busy} onClick={() => void run(async () => {
          if (await action('rotate-token')) {
            setToken(''); setPair(undefined); notify('Token regenerated. Pair the extension and update the Word token.')
            if (motion === 'full') setReveal(true)
          }
        })}>Regenerate</button>
        {reveal && <span className="motion-scramble" aria-hidden onAnimationEnd={() => setReveal(false)}>· ◆ · ◆ · ◆</span>}
      </div>
      <h3>Allowed origins</h3>
      <ul className="desktop-list">{state?.origins.map(origin => <li key={origin}><code>{origin}</code>
        <button aria-label={`Remove ${origin}`} disabled={busy || !online} onClick={() => {
          if (window.confirm(`Remove access for ${origin}?`)) void mutate('status', { remove_origin: origin })
        }}>Remove</button></li>)}</ul>
      <form className="desktop-actions" onSubmit={event => {
        event.preventDefault(); void mutate('status', { add_origin: `chrome-extension://${manualOrigin.trim()}` })
      }}>
        <label>Extension ID <input value={manualOrigin} onChange={event => setManualOrigin(event.target.value)} pattern="[a-p]{32}" required /></label>
        <button disabled={!online || busy}>Allow ID</button>
      </form>
    </details>

    <section className="desktop-card extension-controls" data-guide-target="extensions-sites" tabIndex={-1}><h2><ShieldCheck size={18} aria-hidden /> Per-site controls</h2>
      <label className="asset-inline"><input className="motion-switch extension-switch" type="checkbox" checked={state?.allow_only ?? false} disabled={!online || busy}
        onChange={event => void mutate('sites', { allow_only: event.target.checked })} /> Disable on all sites except those enabled below</label>
      <form className="desktop-actions" onSubmit={event => {
        event.preventDefault(); void run(async () => { setState(await integration<State>('sites', 'PUT', { domain, enabled: true })); setDomain('') })
      }}>
        <label>Domain <input required placeholder="example.com" value={domain} onChange={event => setDomain(event.target.value)} /></label>
        <button disabled={!online || busy}>Add site</button>
      </form>
      <table className="extension-sites"><thead><tr><th>Site</th><th>Status</th><th>Last used</th></tr></thead>
        <tbody ref={siteRows}>{Object.entries(state?.sites ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([name, site]) => {
          const enabled = site.enabled ?? !state?.allow_only
          return <tr key={name}><td>{name}</td><td><label className="extension-site-control"><input className="motion-switch extension-switch" type="checkbox" aria-label={`Enable ${name}`} checked={enabled} disabled={!online || busy}
            onChange={event => void mutate('sites', { domain: name, enabled: event.target.checked })} /> {enabled ? 'Enabled' : 'Disabled'}</label></td>
            <td>{site.last_used ? ago(site.last_used, now) : '—'}</td></tr>
        })}</tbody></table>
    </section>
    {state && <section className="desktop-card extension-controls"><h2><SlidersHorizontal size={18} aria-hidden /> Per-app controls</h2><div className="extension-cards">
      {(['browser', 'word'] as Target[]).map(target => {
        const values = state.preferences[target]
        const set = (update: Partial<ClientPreferences>) => void mutate('status', { integration: target, preferences: { ...values, ...update } })
        const profile = Object.entries(goalProfiles).find(([, goals]) => goals.audience === values.goals?.audience &&
          goals.formality === values.goals?.formality && goals.domain === values.goals?.domain)?.[0] ?? ''
        return <fieldset key={target} disabled={!online || busy}><legend>{target === 'browser' ? 'Browser' : 'Word'}</legend>
          {Object.entries(features).map(([key, caption]) => <label key={key} className="desktop-option">
            <input className="motion-switch extension-switch" type="checkbox" checked={values[key as Feature]} onChange={event => set({ [key]: event.target.checked })} /> {caption}</label>)}
          <label className="desktop-option">Language <select value={values.language ?? ''} onChange={event => set({ language: (event.target.value || null) as Language | null })}>
            <option value="">Use client setting</option><option value="en-US">English (US)</option><option value="en-GB">English (UK)</option><option value="en-IN">English (India)</option>
          </select></label>
          <label className="desktop-option">Goal profile <select value={profile} onChange={event => set({ goals: goalProfiles[event.target.value as keyof typeof goalProfiles] ?? null })}>
            <option value="">Use client setting</option>{Object.keys(goalProfiles).map(name => <option key={name}>{name}</option>)}
          </select></label>
        </fieldset>
      })}
    </div></section>}

    {modal === 'pair' && pair && <Dialog title="Pair extension" close={() => setModal(null)}>
      <p>Enter this one-time code under <strong>Desktop connection</strong> in the Avid browser popup.
        {port !== 8000 && <> First, open <strong>Advanced connection settings</strong> there and set the API port to {port}.</>}</p>
      <div className="asset-inline"><output className={`extension-code${now >= pair.expires_at ? ' motion-shake' : ''}`} aria-label="Pairing code">
        {now < pair.expires_at ? [...pair.code].map((digit, index) => <span className="motion-pair-digit" key={pair.code + index}
          style={{ animationDelay: `${index * 32}ms` }}>{digit}</span>) : 'Expired'}
      </output><Gauge label="Pairing time remaining" value={(pair.expires_at - now) / 120} /></div>
      {browserLive && <p className="asset-inline"><DrawCheck /> Browser connected</p>}
      <p>{Math.max(0, Math.ceil(pair.expires_at - now))} seconds left. A code can be used once.</p>
      <button onClick={() => void pairUp()}>Generate a new code</button>
    </Dialog>}
    {modal === 'browser' && <Dialog title="Install extension" close={() => setModal(null)}>
      <div className="desktop-actions" aria-label="Browser">{(Object.keys(browserURLs) as Browser[]).map(name =>
        <button key={name} aria-pressed={browser === name} onClick={() => { setBrowser(name); setStep(0) }}>{name}</button>)}</div>
      {browser === 'Firefox' ? <p>The bundled extension supports Chromium browsers. Firefox is not supported.</p> : <>
        <ol className="extension-steps">{['Open extensions', 'Developer mode', 'Load unpacked', 'Connect to Avid'].map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}>{label}</li>)}</ol>
        <MotionBox key={`${browser}-${step}`} preset={motion === 'full' ? 'slideRight' : 'fadeIn'}>
        {step === 0 && <div className="extension-instruction"><setupIcons.System size={34} /><h3>Open {browser}’s extensions page</h3>
          <p>Click <strong>Open in browser</strong>. If it doesn’t open, copy <code>{browserURLs[browser]}</code> and paste it into {browser}’s address bar.</p>
          <div className="desktop-actions"><button className="asset-inline" onClick={() => void copy('url', () => action('copy-extension-url', browserURLs[browser]))}>
            {copied === 'url' && <DrawCheck />}{copied === 'url' ? 'Copied' : 'Copy URL'}</button>
            <button onClick={() => void run(() => action('open-browser-extensions', browser))}>Open in browser</button></div></div>}
        {step === 1 && <div className="extension-instruction"><Puzzle size={34} aria-hidden /><h3>Turn on Developer mode</h3><p>Find the switch on the extensions page and turn it on. This makes the <strong>Load unpacked</strong> button available.</p>
          <div className="extension-example"><span>Developer mode</span><span className="extension-toggle-example" aria-hidden /></div></div>}
        {step === 2 && <div className="extension-instruction"><setupIcons.Install size={34} /><h3>Load the Avid folder</h3>
          <ol><li>Click <strong>Open extension folder</strong> below to prepare the files and show the folder.</li>
            <li>In {browser}, click <strong>Load unpacked</strong>.</li><li>Select the folder named <strong>extension</strong>, then click <strong>Select Folder</strong>.</li></ol>
          <p className="desktop-path">{browserInfo?.folder}</p>
          <button className="desktop-primary" onClick={() => void run(async () => { await action('open-extension'); await readNative() })}>Open extension folder</button></div>}
        {step === 3 && <div className="extension-instruction"><setupIcons.Download size={34} /><h3>Connect Avid in {browser}</h3>
          {browserLive ? <p className="asset-inline"><DrawCheck /> Your browser is connected.</p> : <>
            <ol><li>Open the puzzle menu in {browser} and select <strong>Avid</strong>.</li>
              <li>Expand <strong>Desktop connection</strong> and set the API port to <strong>{port}</strong>.</li>
              <li>Generate a code below, enter it in the popup, and choose <strong>Pair extension</strong>.</li></ol>
            <button className="desktop-primary" disabled={busy} onClick={() => void run(generatePairing)}>Generate pairing code</button>
            {pair && <div className="asset-inline"><output className="extension-code" aria-label="Setup pairing code">
              {now < pair.expires_at ? pair.code : 'Expired'}</output>
              {now < pair.expires_at && <><button onClick={() => void copy('code', () => action('copy-pair-code', pair.code))}>
                {copied === 'code' ? 'Copied' : 'Copy code'}</button><small>{Math.ceil(pair.expires_at - now)} s left</small></>}</div>}
          </>}</div>}
        </MotionBox>
        <MotionBox preset="slideRight" key={step} className="extension-guide-dots" aria-label={`Step ${step + 1} of 4`}>
          {[0, 1, 2, 3].map(index => <span key={index} data-current={index === step} />)}</MotionBox>
        <div className="desktop-actions extension-flow-footer"><button disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
          {step < 3 ? <button className="desktop-primary" onClick={() => setStep(step + 1)}>Next</button> : <button className="desktop-primary" onClick={() => setModal(null)}>Done</button>}</div>
      </>}
    </Dialog>}
    {modal === 'word' && <Dialog title="Set up the Word add-in" close={() => setModal(null)}>
      <ol className="extension-steps">{['Certificate', 'Manifest', 'Trusted catalog', 'Open Word'].map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}>{label}</li>)}</ol>
      <MotionBox key={step} preset="slideRight">
      {step === 0 && <div className="extension-instruction"><setupIcons.Verify size={34} /><h3>Allow Avid to connect to Word</h3>
        <p>Choose <strong>Generate and trust certificate</strong> and approve the Windows prompt. This enables the local connection between Word and Avid.</p>
        <button disabled={busy || !online} onClick={() => void run(async () => { if (await action('word-certificate')) { await readNative(); setStep(1) } })}>Generate and trust certificate</button></div>}
      {step === 1 && <div className="extension-instruction"><setupIcons.Download size={34} /><h3>Share the Avid folder with yourself</h3>
        <ol><li>Click <strong>Open manifest folder</strong>.</li><li>In Explorer, right-click the <strong>word-catalog</strong> folder and open <strong>Properties → Sharing → Share</strong>.</li>
          <li>Share it only with your Windows account. Copy <strong>Network Path</strong> from the folder’s Sharing tab.</li></ol>
        <button onClick={() => void run(async () => { await action('open-word'); await readNative() })}>Open manifest folder</button></div>}
      {step === 2 && <form className="extension-instruction" onSubmit={event => {
        event.preventDefault()
        void run(async () => {
          setShareError('')
          try {
            if (await action('word-register', share)) { await readNative(); setStep(3) }
          } catch (error) {
            setShareError(error instanceof Error
              ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(error))
          }
        })
      }}>
        <h3>Tell Word where to find Avid</h3>
        <p id="word-share-example">Close Word and paste what Windows copied from the Sharing tab. You can also enter a path such as <code>\\localhost\word-catalog</code>.</p>
        <label className="extension-catalog-path">Network Path
          <input required maxLength={1024} spellCheck={false} value={share} aria-invalid={Boolean(shareError)}
            aria-describedby={shareError ? 'word-share-example word-share-error' : 'word-share-example'}
            onChange={event => { setShare(event.target.value); setShareError('') }} />
        </label>
        {shareError && <p id="word-share-error" className="extension-warning" role="alert">{shareError}</p>}
        <button disabled={busy}>Register catalog</button>
      </form>}
      {step === 3 && <div className="extension-instruction"><setupIcons.Done size={34} /><h3>Add Avid in Word and connect</h3>
        <ol><li>Reopen Word and choose <strong>Home → Add-ins → Advanced → Shared Folder</strong>.</li><li>Select Avid and choose <strong>Add</strong>.</li>
          <li>Copy the token below, paste it in the Avid pane in Word, and click <strong>Connect</strong>.</li></ol>
        <button onClick={() => void run(() => action('copy-token'), 'API token copied.')}>Copy API token</button></div>}
      </MotionBox>
      <div className="desktop-actions extension-flow-footer"><button disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
        {step < 3 ? <button className="desktop-primary" disabled={step === 0 ? !wordInfo?.trusted :
          step === 1 ? !wordInfo?.staged : !wordInfo?.registered} onClick={() => setStep(step + 1)}>Next</button>
          : <button className="desktop-primary" onClick={() => setModal(null)}>Done</button>}</div>
    </Dialog>}
  </main>
}
