import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, protocol, shell, Tray, type IpcMainInvokeEvent } from 'electron'
import { autoUpdater } from 'electron-updater'
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { createConnection } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import type { Server as HttpsServer } from 'node:https'
import { WordCatalog } from './catalog'
import { extensionVersion, syncBrowserExtension } from './browser-extension'
import { StartupWindow } from './startup'
import type { BootState } from './startup'
import { availablePort, ManagedService, ServiceLog, type ServiceId } from './services'
import { preferences, profiles, SettingsStore, type Profile, type Settings } from './settings'
import { chooseModelDirectory, exists, hasOllama, ollamaEnvironment, setup, systemInfo, toolchain, type SetupRow, type Toolchain } from './setup'

const origin = 'avid://app'
protocol.registerSchemesAsPrivileged([{
  scheme: 'avid', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}])

const devRoot = resolve(__dirname, '..', '..')
const resources = app.isPackaged ? process.resourcesPath : devRoot
const brand = app.isPackaged ? join(resources, 'brand') : join(devRoot, 'electron', 'resources')
const integrationAdmin = randomBytes(32).toString('base64url')
const requestedData = app.commandLine.getSwitchValue('user-data-dir')
const root = !app.isPackaged && process.env.AVID_DESKTOP_DATA ? resolve(process.env.AVID_DESKTOP_DATA)
  : requestedData && isAbsolute(requestedData) ? requestedData : join(app.getPath('appData'), 'WritingAssistant')
app.setPath('userData', root)
if (!app.requestSingleInstanceLock()) app.quit()
const store = new SettingsStore(root)
const log = new ServiceLog(join(root, 'logs'))
const services = new Map<ServiceId, ManagedService>()
const ids: ServiceId[] = ['language', 'backend', 'ollama']
const rows = new Map<string, SetupRow>()
let settings: Settings
let window: BrowserWindow | null = null
let tray: Tray | null = null
let trayAsset = ''
let activeChecks = 0
let startupWindow: StartupWindow | undefined
let bootFinished = false
let trayTimer: NodeJS.Timeout | undefined
let trayFrame = false
let effectiveMotion: 'full' | 'reduced' | 'off' | undefined
let hideTimer: NodeJS.Timeout | undefined
let install: AbortController | undefined
let installError = ''
let stackError = ''
let startingStack = false
let lifecycle = Promise.resolve()
let quitting = false
let quitReady = false
let wordServers: HttpsServer[] = []
let catalog: WordCatalog
let startingWord: Promise<void> | undefined
let introReplayRequest = 0
let nextIntroReplayRequest = 0
const bundledExtension = app.isPackaged ? join(resources, 'extension') : join(devRoot, 'extension', 'dist')
const stagedExtension = join(root, 'extension')
let extensionSync = Promise.resolve()
let extensionSyncError = ''
const wordOrigin = 'https://localhost:3010'
const projectUrl = 'https://github.com/ajey-mrinfinix/Avid'
const projectLinks = { source: projectUrl, releases: projectUrl + '/releases', issues: projectUrl + '/issues' }
const updateFeed = app.isPackaged ? process.env.AVID_UPDATE_URL || projectUrl + '/releases/latest/download' : null

const snapshot = () => ({
  settings: { ...settings, token: undefined }, root, version: app.getVersion(),
  services: Object.fromEntries(ids.map(id => [id, services.get(id)?.status ?? { state: 'stopped', retries: 0 }])),
  progress: [...rows.values()], installing: Boolean(install), installError, stackError,
  introReplayRequest,
  memory: process.getSystemMemoryInfo(), updateConfigured: Boolean(updateFeed),
  lastCheckMs: services.get('backend')?.lastCheckMs,
})
const configured = () => ({ root, resources, modelDir: settings.modelDirectory, profile: settings.profile })
const auth = () => ({ 'X-API-Key': settings.token })
const backendUrl = (path: string) => `http://127.0.0.1:${settings.apiPort}${path}`
const describe = (error: unknown) => error instanceof Error ? error.message : String(error)

function prepareExtension(mode?: Parameters<typeof syncBrowserExtension>[2]) {
  const work = extensionSync.then(() => syncBrowserExtension(bundledExtension, stagedExtension, mode))
  extensionSync = work.then(() => { extensionSyncError = '' }, error => { extensionSyncError = describe(error) })
  return work
}

function queue(job: () => Promise<void>): Promise<void> {
  const task = lifecycle.catch(() => {}).then(job)
  lifecycle = task.catch(error => { stackError = describe(error); updateTrayArtwork() })
  return task
}

function stopWord(): void {
  for (const server of wordServers) { server.close(); server.closeAllConnections() }
  wordServers = []
}

async function openWord(): Promise<void> {
  if (!wordServers.length) {
    if (await occupied(3010)) throw new Error('Port 3010 belongs to another Word pane. Stop that server before opening the desktop Word integration.')
    const entry = pathToFileURL(join(resources, 'word-addin', 'server.mjs')).href
    const { serve } = await import(entry) as { serve: (tls: Awaited<ReturnType<WordCatalog['tls']>>, options: { apiPort: number; managed: boolean }) => Promise<(HttpsServer | null)[]> }
    wordServers = (await serve(await catalog.tls(), { apiPort: settings.apiPort, managed: true }))
      .filter((server): server is HttpsServer => server !== null)
  }
}

async function prepareWord() {
  if (!startingWord) startingWord = openWord().finally(() => { startingWord = undefined })
  await startingWord
}

async function integrationRequest(path: string, method: 'POST' | 'PUT', body: object = {}) {
  const result = await fetch(backendUrl('/integrations/' + path), {
    method, headers: { ...auth(), 'X-Avid-Admin': integrationAdmin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
  })
  if (!result.ok) throw new Error('Could not reach the local integration settings. Check the backend connection.')
}

async function approved(title: string, message: string): Promise<boolean> {
  if (!window) return false
  const result = await dialog.showMessageBox(window, { type: 'warning', title, message, buttons: ['Cancel', 'Continue'],
    cancelId: 0, defaultId: 0, noLink: true })
  return result.response === 1
}

async function browserExtensions(browser: unknown): Promise<void> {
  const options: Record<string, [string, string]> = {
    Chrome: ['Google\\Chrome\\Application\\chrome.exe', 'chrome://extensions/'],
    Edge: ['Microsoft\\Edge\\Application\\msedge.exe', 'edge://extensions/'],
    Brave: ['BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'brave://extensions/'],
    Vivaldi: ['Vivaldi\\Application\\vivaldi.exe', 'vivaldi://extensions/'],
  }
  if (typeof browser !== 'string' || !Object.hasOwn(options, browser)) throw new Error('Select Chrome, Edge, Brave or Vivaldi.')
  const [binary, url] = options[browser]
  for (const folder of [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (!folder || !await exists(join(folder, binary))) continue
    await new Promise<void>((resolve, reject) => {
      const child = spawn(join(folder, binary), [url], { detached: true, stdio: 'ignore', windowsHide: true })
      child.once('error', reject)
      child.once('spawn', () => { child.unref(); resolve() })
    })
    return
  }
  throw new Error(`Could not find ${browser}. Copy the extensions URL and open it in the browser.`)
}

async function probe(port: number, path: string, headers?: HeadersInit): Promise<boolean> {
  try { return (await fetch(`http://127.0.0.1:${port}${path}`, { headers, redirect: 'error', signal: AbortSignal.timeout(1700) })).ok }
  catch { return false }
}

async function languageReady(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/v2/languages`, { redirect: 'error', signal: AbortSignal.timeout(1700) })
    const languages: unknown = response.ok ? await response.json() : null
    return Array.isArray(languages) && languages.some(language => language?.longCode === 'en-US')
  } catch { return false }
}

async function warmLanguage(port: number, signal: AbortSignal): Promise<boolean> {
  // English (India) uses the British LanguageTool rules. Each locale initializes separately.
  for (const language of ['en-US', 'en-GB']) {
    const started = performance.now()
    try {
      const response = await fetch(`http://127.0.0.1:${port}/v2/check`, {
        method: 'POST', body: new URLSearchParams({ text: 'She dont likes the apple.', language }),
        redirect: 'error', signal,
      })
      const body: unknown = response.ok ? await response.json() : null
      const ready = Boolean(body && typeof body === 'object' && 'matches' in body && Array.isArray(body.matches))
      log.write('language', `Warm-up ${language} HTTP ${response.status}, ${Math.round(performance.now() - started)} ms`)
      if (!ready) return false
    } catch {
      log.write('language', `Warm-up ${language} did not complete after ${Math.round(performance.now() - started)} ms`)
      return false
    }
  }
  return true
}

async function occupied(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const client = createConnection({ host: '127.0.0.1', port })
    client.once('connect', () => { client.destroy(); resolve(true) })
    client.once('error', () => resolve(false))
    client.setTimeout(500, () => { client.destroy(); resolve(false) })
  })
}

async function checkForUpdates(): Promise<boolean> {
  if (!settings.checkUpdates || !updateFeed || new URL(updateFeed).protocol !== 'https:') return false
  autoUpdater.autoDownload = false
  autoUpdater.setFeedURL({ provider: 'generic', url: updateFeed })
  return Boolean((await autoUpdater.checkForUpdates())?.isUpdateAvailable)
}

async function applyPause(): Promise<void> {
  const service = services.get('backend')
  if (service?.spec.env) service.spec.env.AVID_API_PAUSED = String(settings.paused)
  if (service?.status.state !== 'ready') return
  const result = await fetch(backendUrl('/control/pause'), { method: 'POST', redirect: 'error',
    headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ paused: settings.paused }),
    signal: AbortSignal.timeout(4000) })
  if (!result.ok) throw new Error('Could not update the local checking state.')
}

async function togglePause(): Promise<void> {
  settings.paused = !settings.paused
  await store.save(settings)
  await applyPause()
  syncTray()
}

function register(service: ConstructorParameters<typeof ManagedService>[0]): ManagedService {
  const managed = new ManagedService(service, log, syncTray)
  services.set(service.id, managed)
  return managed
}

async function useTools(): Promise<Toolchain> {
  const fixture = process.env.AVID_DESKTOP_DEV_TOOLS
  if (!app.isPackaged && fixture) return JSON.parse(await readFile(fixture, 'utf8')) as Toolchain
  return toolchain(configured())
}

async function stopServices(): Promise<void> {
  for (const id of ['backend', 'ollama', 'language'] as const) await services.get(id)?.stop()
  services.clear()
  syncTray()
}

async function startServices(restorePause = true): Promise<void> {
  if (quitting) return
  stackError = ''
  if (!settings.installed || profiles.indexOf(settings.profile) > profiles.indexOf(settings.installed)) return
  if (services.get('backend')?.status.state === 'ready') return
  startingStack = true
  try { await launchServices(restorePause) }
  finally { startingStack = false }
}

async function launchServices(restorePause: boolean): Promise<void> {
  await stopServices()
  const tools = await useTools()
  if (!await exists(tools.python) || !tools.java || !await exists(join(tools.tool, 'languagetool-server.jar'))) {
    throw new Error('The runtime is incomplete. Open Setup and choose Repair.')
  }
  if (await occupied(settings.apiPort)) throw new Error(`Port ${settings.apiPort} is already in use. Close the old Avid launcher or select another port in Settings.`)
  const existingLanguage = await languageReady(8081)
  const languagePort = existingLanguage ? 8081 : await availablePort()
  const existingOllama = settings.profile === 'full' && await hasOllama(11434)
  const ollamaPort = existingOllama ? 11434 : await availablePort()
  const language = register({ id: 'language', command: tools.java, args: ['-cp', 'languagetool-server.jar',
    'org.languagetool.server.HTTPServer', '--port', String(languagePort)], cwd: tools.tool, reused: existingLanguage,
    probe: () => languageReady(languagePort), prepare: signal => warmLanguage(languagePort, signal) })
  await language.start()
  if (language.status.state !== 'ready') throw new Error('LanguageTool could not start. Check Dashboard or repair the runtime.')
  if (settings.profile === 'full' && (existingOllama || tools.ollama)) {
    const llm = register({ id: 'ollama', command: tools.ollama, args: ['serve'], cwd: root, reused: existingOllama,
      env: ollamaEnvironment(tools.modelDir, ollamaPort, tools.ollamaModels), probe: () => hasOllama(ollamaPort) })
    await llm.start()
  }
  const advanced = settings.profile !== 'light'
  const backend = register({ id: 'backend', command: tools.python, cwd: root,
    args: ['-B', '-u', '-c', 'import runpy,sys; sys.path.insert(0,sys.argv[1]); runpy.run_module("app.main",run_name="__main__")', tools.backend],
    env: { AVID_API_PORT: String(settings.apiPort), AVID_API_TOKEN: settings.token, AVID_INTEGRATION_ADMIN_TOKEN: integrationAdmin,
      AVID_DATABASE_PATH: join(root, 'dictionary.sqlite3'),
      AVID_API_PAUSED: String(restorePause && settings.paused),
      AVID_LANGUAGETOOL_URL: `http://127.0.0.1:${languagePort}`, AVID_LANGUAGETOOL_ENABLED: 'true', AVID_SYMSPELL_ENABLED: 'true',
      AVID_STYLE_ENABLED: 'true', AVID_GEC_ENABLED: String(advanced), AVID_TONE_ENABLED: String(advanced),
      AVID_REWRITE_ENABLED: String(settings.profile === 'full'), AVID_OLLAMA_URL: `http://127.0.0.1:${ollamaPort}`,
      AVID_OLLAMA_MODEL: 'qwen2.5:7b-instruct-q4_K_M', AVID_OLLAMA_KEEP_ALIVE: String(settings.idleSeconds || 3600),
      AVID_MODEL_IDLE_SECONDS: String(settings.idleSeconds), AVID_GEC_MODEL_PATH: join(tools.modelDir, 't5-base-grammar-correction'),
      AVID_TONE_MODEL_PATH: join(tools.modelDir, 'distilbert-emotion'), HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
    probe: async () => {
      try {
        const result = await fetch(backendUrl('/health'), { headers: auth(), redirect: 'error', signal: AbortSignal.timeout(1700) })
        const health = result.ok ? await result.json() as Record<string, unknown> : null
        return health?.status === 'ok' && health.languagetool === 'ready' &&
          health.symspell === 'ready' && health.dictionary === 'ready'
      } catch { return false }
    } })
  await backend.start()
  if (backend.status.state !== 'ready') throw new Error('The Avid API could not start. See Dashboard for diagnostics.')
  if (restorePause) await applyPause()
}

function createWindow(force = false): BrowserWindow {
  if (window && !window.isDestroyed()) {
    if (force) {
      clearTimeout(hideTimer)
      const resume = !window.isVisible() && !settings.background && !install
      window.show(); window.restore(); window.focus()
      window.webContents.send('startup:show', (effectiveMotion ?? settings.animations) === 'off' ? 0 : 180)
      if (resume) void queue(startServices).catch(() => {})
    }
    return window
  }
  const current = new BrowserWindow({ width: 1420, height: 920, minWidth: 850, minHeight: 600, show: false,
    icon: join(brand, 'app-icon.png'),
    backgroundColor: '#0b1024', titleBarStyle: 'hidden', titleBarOverlay: { color: '#0b1024', symbolColor: '#eef0ff', height: 38 },
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
      sandbox: true, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' } })
  window = current
  current.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  current.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(origin + '/')) event.preventDefault() })
  current.once('ready-to-show', () => {
    if (startupWindow?.active) startupWindow.setMain(current)
    else if (!settings.minimized || force || !settings.installed) current.show()
  })
  current.on('close', event => {
    if (quitting || !settings.closeToTray) { if (!quitting) app.quit(); return }
    event.preventDefault()
    clearTimeout(hideTimer)
    const hide = () => {
      if (current.isDestroyed()) return
      current.hide()
      if (!settings.background) void queue(stopServices)
    }
    if ((effectiveMotion ?? settings.animations) === 'off') hide()
    else {
      current.webContents.send('startup:hide', 140)
      hideTimer = setTimeout(hide, 140)
    }
  })
  current.on('closed', () => { if (window === current) window = null })
  current.on('query-session-end', () => { quitting = true; install?.abort(); void stopServices() })
  current.on('session-end', () => { quitting = true; install?.abort(); void stopServices() })
  void current.loadURL(origin + '/')
  return current
}

function updateTrayArtwork(): void {
  if (!tray || !settings) return
  const state = settings.paused ? 'paused' : stackError || services.get('backend')?.status.state === 'error' ? 'error' : activeChecks ? 'checking' : 'idle'
  if (state === 'checking' && (effectiveMotion ?? settings.animations) === 'full') {
    trayTimer ??= setInterval(() => { trayFrame = !trayFrame; updateTrayArtwork() }, 500)
  } else {
    clearInterval(trayTimer); trayTimer = undefined; trayFrame = false
  }
  const file = join(brand, 'tray', `tray-${state}${state === 'checking' && trayFrame ? '-alt' : ''}-${nativeTheme.shouldUseDarkColors ? 'dark' : 'light'}-16.png`)
  if (file === trayAsset) return
  trayAsset = file
  const image = nativeImage.createFromPath(file)
  const retina = nativeImage.createFromPath(file.replace('-16.png', '-32.png'))
  if (!retina.isEmpty()) image.addRepresentation({ scaleFactor: 2, buffer: retina.toPNG() })
  tray.setImage(image)
}

function reportBoot(): void {
  if (!startupWindow?.active) return
  const rules = services.get('language')?.status.state
  const backend = services.get('backend')?.status.state
  const rewrite = services.get('ollama')?.status.state
  const failed = Boolean(stackError) || rules === 'error' || backend === 'error' || rewrite === 'error'
  const stage = (status: string | undefined, enabled: boolean): BootState['stages'][number] =>
    !enabled ? 'disabled' : status === 'ready' ? 'ready' : status === 'error' || (bootFinished && failed) ? 'error' : 'waiting'
  startupWindow.update({ stages: [stage(rules, !!settings.installed), stage(backend, !!settings.installed && settings.profile !== 'light'),
    stage(rewrite, !!settings.installed && settings.profile === 'full')], done: bootFinished, failed })
}

function syncTray(): void {
  if (!tray || !settings) return
  reportBoot()
  updateTrayArtwork()
  const online = services.get('backend')?.status.state === 'ready'
  tray.setToolTip(`Avid · ${settings.paused ? 'Checking paused' : online ? 'Online' : 'Offline'}`)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Avid', click: () => createWindow(true) },
    { label: 'Watch intro again', enabled: settings.animations !== 'off', click: () => {
      introReplayRequest = ++nextIntroReplayRequest
      createWindow(true)
    } },
    { label: settings.paused ? 'Resume checking' : 'Pause checking', click: () => { void queue(togglePause).catch(() => {}) } },
    { label: online ? 'Stop services' : 'Start services', click: () => { void queue(online ? stopServices : startServices).catch(() => {}) } },
    { type: 'separator' },
    { label: 'Quit Avid', click: () => app.quit() },
  ]))
}

function applySystemSettings(): void {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.login })
  globalShortcut.unregisterAll()
  try { globalShortcut.register(settings.hotkey, () => createWindow(true)) } catch { /* Hotkey may be taken by another app. */ }
  syncTray()
}

const diskRoot = app.isPackaged ? join(resources, 'web') : join(devRoot, 'web', 'dist')
const contentTypes: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav' }
const endpoints: Record<string, string[]> = { '/health': ['GET'], '/check': ['POST'], '/tone': ['POST'], '/rewrite': ['POST'],
  '/dictionary': ['GET', 'POST', 'DELETE'], '/dictionary/names': ['GET', 'POST', 'DELETE'],
  '/integrations/status': ['GET', 'PUT'], '/integrations/sites': ['GET', 'PUT'], '/integrations/pair/start': ['POST'],
  '/integrations/autofill': ['GET', 'PUT', 'DELETE'] }

function respondWithAudio(bytes: Uint8Array<ArrayBuffer>, range: string | null, headers: Headers): Response {
  headers.set('Accept-Ranges', 'bytes')
  if (!range) {
    headers.set('Content-Length', String(bytes.length))
    return new Response(bytes, { headers })
  }
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? []
  const start = first ? Number(first) : last ? Math.max(0, bytes.length - Number(last)) : bytes.length
  const end = first && last ? Math.min(Number(last), bytes.length - 1) : bytes.length - 1
  if (start > end) {
    headers.set('Content-Range', `bytes */${bytes.length}`)
    return new Response(null, { status: 416, headers })
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${bytes.length}`)
  headers.set('Content-Length', String(end - start + 1))
  return new Response(bytes.subarray(start, end + 1), { status: 206, headers })
}

async function installPortal(request: Request): Promise<Response> {
  const url = new URL(request.url)
  if (url.hostname !== 'app') return new Response(null, { status: 404 })
  if (url.pathname.startsWith('/api/')) {
    const path = url.pathname.slice(4)
    if (!endpoints[path]?.includes(request.method)) return new Response(null, { status: 405 })
    const starting = !bootFinished || startingStack || (['language', 'backend'] as const).some(id => {
      const state = services.get(id)?.status.state
      return state === 'starting' || state === 'retrying'
    })
    if (path === '/health' && starting) return Response.json({ status: 'starting' }, { headers: { 'Cache-Control': 'no-store' } })
    if (settings.paused && ['/check', '/tone', '/rewrite'].includes(path)) {
      return Response.json({ detail: 'Checking is paused. Resume it from the tray or Dashboard.' }, { status: 503 })
    }
    if (starting && ['/check', '/tone'].includes(path)) return Response.json({ detail: 'Starting engines…' }, { status: 503 })
    if (services.get('backend')?.status.state !== 'ready') return Response.json({ detail: 'Start Avid services first.' }, { status: 503 })
    const proofreading = path === '/check'
    if (proofreading) { activeChecks++; updateTrayArtwork() }
    try {
      const body = request.method === 'GET' ? undefined : await request.text()
      if (body && Buffer.byteLength(body) > 700_000) return Response.json({ detail: 'Request is too large.' }, { status: 413 })
      const upstream = await fetch(backendUrl(path + url.search), { method: request.method, body, redirect: 'error',
        signal: request.signal, headers: { ...auth(), ...(path.startsWith('/integrations/') ? { 'X-Avid-Admin': integrationAdmin } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}) } })
      return new Response(upstream.body, { status: upstream.status, headers: { 'Content-Type': upstream.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store' } })
    } catch { return Response.json({ detail: 'The local Avid API cannot be reached.' }, { status: 503 }) }
    finally { if (proofreading) { activeChecks--; updateTrayArtwork() } }
  }
  try {
    const page = ['/', '/dev/assets', '/dev/motion', '/dev/startup', '/dev/intro', '/extensions'].includes(url.pathname) ? '/index.html' : url.pathname
    const path = resolve(diskRoot, '.' + decodeURIComponent(page))
    const inside = relative(diskRoot, path)
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) return new Response(null, { status: 404 })
    const type = contentTypes[extname(path)]
    if (!type) return new Response(null, { status: 404 })
    const bytes = new Uint8Array(await readFile(path))
    const headers = new Headers({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" })
    return type.startsWith('audio/') ? respondWithAudio(bytes, request.headers.get('Range'), headers) : new Response(bytes, { headers })
  } catch { return new Response(null, { status: 404 }) }
}

function validateSender(event: IpcMainInvokeEvent): void {
  if (event.sender !== window?.webContents || !event.senderFrame?.url.startsWith(origin + '/')) throw new Error('This request is outside the Avid window.')
}

function registerIpc(): void {
  ipcMain.on('startup:target', (event, x: number, y: number) => { if (event.sender === window?.webContents) startupWindow?.setTarget(x, y) })
  ipcMain.on('startup:motion', (event, mode: unknown) => {
    if (event.sender !== window?.webContents || (mode !== 'off' && mode !== 'reduced' && mode !== 'full')) return
    effectiveMotion = mode
    updateTrayArtwork()
  })
  ipcMain.handle('avid:snapshot', event => { validateSender(event); return snapshot() })
  ipcMain.handle('avid:system', event => { validateSender(event); return systemInfo(root, settings.modelDirectory) })
  ipcMain.handle('avid:preferences', async (event, value: unknown) => {
    validateSender(event)
    const previous = settings
    settings = preferences(settings, value)
    if (settings.apiPort !== previous.apiPort) stopWord()
    await store.save(settings)
    applySystemSettings()
    const modelIdleChanged = settings.profile !== 'light' && settings.idleSeconds !== previous.idleSeconds
    if (services.size && (settings.profile !== previous.profile || settings.apiPort !== previous.apiPort || modelIdleChanged)) {
      void queue(async () => {
        await stopServices(); await startServices()
        if (settings.apiPort !== previous.apiPort && (await catalog.status()).trusted) await prepareWord()
      }).catch(() => {})
    }
    return snapshot()
  })
  ipcMain.handle('avid:action', async (event, name: string, value?: unknown) => {
    validateSender(event)
    switch (name) {
      case 'finish-intro': {
        if (settings.introSeen) break
        settings.introSeen = true
        try { await store.save(settings) }
        catch (error) { settings.introSeen = false; throw error }
        break
      }
      case 'ack-intro-replay': {
        if (value === introReplayRequest) introReplayRequest = 0
        break
      }
      case 'choose-models': {
        if (install || !window) return snapshot()
        const picked = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a drive or folder for Avid models' })
        if (!picked.canceled && picked.filePaths[0]) {
          const directory = await chooseModelDirectory(picked.filePaths[0])
          if (directory.toLowerCase() !== settings.modelDirectory.toLowerCase()) {
            settings.modelDirectory = directory
            settings.installed = null
            await store.save(settings)
          }
        }
        break
      }
      case 'setup': {
        if (install || !profiles.includes(value as Profile)) return snapshot()
        const controller = new AbortController()
        install = controller
        rows.clear()
        installError = ''
        const previousProfile = settings.profile
        const previousInstalled = settings.installed
        settings.profile = value as Profile
        void queue(async () => {
          try {
            await stopServices()
            await setup(configured(), controller.signal, row => {
              const fraction = row.transfer?.total ? Math.min(.98, row.transfer.received / row.transfer.total) : 0
              const progress = row.state === 'ready' ? 1 : Math.max(rows.get(row.id)?.progress ?? 0, fraction)
              rows.set(row.id, { ...row, progress })
            })
            rows.set('test', { id: 'test', label: 'Local proofreading', detail: 'Starting services and checking a sample…', state: 'active' })
            const previous = settings.installed
            settings.installed = previous && profiles.indexOf(previous) > profiles.indexOf(settings.profile) ? previous : settings.profile
            await startServices(false)
            const check = await fetch(backendUrl('/check'), { method: 'POST', redirect: 'error',
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
              headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Teh local service is ready.' }) })
            if (!check.ok || !Array.isArray((await check.json() as { issues?: unknown }).issues)) throw new Error('The local proofreading self-test failed.')
            await applyPause()
            controller.signal.throwIfAborted()
            await store.save(settings)
            rows.set('test', { id: 'test', label: 'Local proofreading', detail: 'Avid checked a sample using the running engines.', state: 'ready' })
          } catch (error) {
            installError = controller.signal.aborted ? 'Setup paused. Download progress is kept for the next run.' : describe(error)
            const selfTest = rows.get('test')
            if (selfTest?.state === 'active') rows.set('test', { ...selfTest, detail: installError, state: 'error' })
            await stopServices()
            settings.installed = previousInstalled
            settings.profile = previousProfile
            await store.save(settings)
          } finally { install = undefined }
        }).catch(error => { installError = describe(error); install = undefined })
        break
      }
      case 'pause-setup': install?.abort(); break
      case 'start': if (!install) void queue(startServices).catch(() => {}); break
      case 'prepare-pairing':
        if (install) throw new Error('Finish Avid setup before pairing the browser.')
        if (services.get('backend')?.status.state !== 'ready') await queue(startServices)
        if (services.get('backend')?.status.state !== 'ready') throw new Error('Start Avid’s local services before pairing the browser.')
        return true
      case 'stop': if (!install) void queue(stopServices).catch(() => {}); break
      case 'restart': if (!install) void queue(async () => { await stopServices(); await startServices() }).catch(() => {}); break
      case 'service':
        if (typeof value === 'string' && /^(start|stop|restart):(language|backend|ollama)$/.test(value)) {
          const [operation, id] = value.split(':') as ['start' | 'stop' | 'restart', ServiceId]
          if (!install) void queue(async () => {
            const service = services.get(id)
            if (service) await service[operation]()
            else if (operation !== 'stop') await startServices()
          }).catch(() => {})
        }
        break
      case 'toggle-pause': await queue(togglePause); break
      case 'test': return probe(settings.apiPort, '/health', auth())
      case 'copy-token': clipboard.writeText(settings.token); break
      case 'show-token': return settings.token
      case 'rotate-token':
        if (!await approved('Regenerate API token', 'The old token will stop working. Pair the browser extension again and enter the new token in Word.')) return false
        await queue(async () => {
          const running = services.size > 0
          const next = { ...settings, token: randomBytes(32).toString('base64url') }
          await store.save(next)
          settings = next
          if (running) { await stopServices(); await startServices() }
        })
        return true
      case 'extension-info': {
        await extensionSync
        return { staged: await extensionVersion(stagedExtension).catch(() => null), bundled: await extensionVersion(bundledExtension),
          folder: stagedExtension, error: extensionSyncError }
      }
      case 'repackage-extension': await prepareExtension('repair'); break
      case 'open-extension':
        await prepareExtension('prepare')
        shell.showItemInFolder(join(stagedExtension, 'manifest.json')); break
      case 'open-browser-extensions': await browserExtensions(value); break
      case 'copy-extension-url':
        if (typeof value === 'string' && ['chrome://extensions/', 'edge://extensions/', 'brave://extensions/', 'vivaldi://extensions/'].includes(value)) clipboard.writeText(value)
        break
      case 'copy-pair-code':
        if (typeof value === 'string' && /^[0-9]{6}$/.test(value)) clipboard.writeText(value)
        break
      case 'word-status': return catalog.status()
      case 'word-certificate':
        if (!await approved('Trust Avid’s localhost certificate', 'Windows may ask you to trust a certificate for the Avid Word pane. Avid uses it for local HTTPS and can remove it later.')) return false
        await catalog.installCertificate()
        stopWord()
        await prepareWord()
        await integrationRequest('status', 'PUT', { add_origin: wordOrigin })
        return true
      case 'open-word':
        shell.showItemInFolder(await catalog.stage())
        break
      case 'word-register':
        if (typeof value !== 'string' || value.length > 260) throw new Error('Enter the local shared folder path.')
        if (!await approved('Trust the local Word add-in catalog', 'This registers the specified local share in your current Windows account’s Office add-in catalog.')) return false
        await catalog.register(value)
        return true
      case 'word-remove':
        if (!await approved('Remove Avid’s Word registration', 'This removes the catalog entry, Avid’s staged manifest, its local certificate, and the API origin. Close Word first.')) return false
        await integrationRequest('status', 'PUT', { remove_origin: wordOrigin })
        stopWord()
        await catalog.remove()
        return true
      case 'logs': return log.tail(ids.includes(value as ServiceId) ? value as ServiceId : 'backend')
      case 'updates': return checkForUpdates()
      case 'open-project':
        if (typeof value !== 'string' || !Object.hasOwn(projectLinks, value)) throw new Error('Unknown project link.')
        await shell.openExternal(projectLinks[value as keyof typeof projectLinks])
        break
      default: throw new Error('Unknown desktop command.')
    }
    return snapshot()
  })
}

app.on('second-instance', () => { if (settings) createWindow(true) })
app.on('window-all-closed', () => { if (!settings?.closeToTray) app.quit() })
app.on('before-quit', event => {
  quitting = true
  if (quitReady) return
  event.preventDefault()
  install?.abort()
  clearInterval(trayTimer)
  clearTimeout(hideTimer)
  stopWord()
  globalShortcut.unregisterAll()
  void Promise.race([lifecycle.catch(() => {}), wait(10000)]).then(stopServices).finally(() => { quitReady = true; app.quit() })
})

void app.whenReady().then(async () => {
  settings = await store.read()
  const certificates = (app.isPackaged
    ? require(join(resources, 'app.asar.unpacked', 'node_modules', 'office-addin-dev-certs'))
    : require('office-addin-dev-certs')) as typeof import('office-addin-dev-certs')
  catalog = new WordCatalog(root, join(resources, 'word-addin', 'manifest.xml'), certificates)
  if (!app.isPackaged && process.env.AVID_DESKTOP_DEV_TOOLS) { settings.installed = 'balanced'; settings.profile = 'light' }
  await store.save(settings)
  void prepareExtension().catch(() => {})
  protocol.handle('avid', installPortal)
  registerIpc()
  if (settings.introSeen && (!settings.minimized || !settings.installed)) {
    startupWindow = new StartupWindow(origin, settings.startupAnimation, settings.animations)
    startupWindow.open()
  }
  tray = new Tray(nativeImage.createFromPath(join(brand, 'tray', 'tray-idle-light-16.png')))
  nativeTheme.on('updated', updateTrayArtwork)
  tray.on('double-click', () => createWindow(true))
  autoUpdater.on('error', () => {})
  applySystemSettings()
  createWindow()
  void checkForUpdates().catch(() => {})
  if (settings.background || !settings.minimized) {
    void queue(startServices).catch(() => {}).finally(() => { bootFinished = true; reportBoot() })
  } else { bootFinished = true; reportBoot() }
  void catalog.status().then(state => { if (state.trusted && !quitting) return prepareWord() }).catch(() => {})
}).catch(error => { dialog.showErrorBox('Avid could not open', describe(error)); app.quit() })
