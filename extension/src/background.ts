import { excluded, getSettings, REWRITE_LIMIT, REWRITE_MODES, siteEnabled, siteOf } from './shared'
import type { CheckReply, HealthReply, Issue, Message, NameReply, Policy, RewriteEvent, RewriteRequest, Settings } from './shared'
import type { Preset } from './autofill-types'

declare const AVID_API_ENDPOINT: string
const endpoint = AVID_API_ENDPOINT
const checks = new Map<string, AbortController>()
const rewrites = new Set<AbortController>()
const NAME = /^\p{L}+(?:['’]\p{L}+)*$/u
const MAX_TEXT = 100_000
const origin = chrome.runtime.getURL('').replace(/\/$/, '')
const visited = new Map<string, number>()

async function connection(path: string, options: RequestInit = {}) {
  const { apiPort, apiToken } = await chrome.storage.local.get({ apiPort: '', apiToken: '' })
  const port = Number(apiPort)
  const base = Number.isInteger(port) && port >= 1024 && port <= 65535 ? `http://localhost:${port}` : endpoint
  const headers = new Headers(options.headers)
  if (path !== '/integrations/pair/confirm' && typeof apiToken === 'string' && /^[A-Za-z0-9_-]{43}$/.test(apiToken)) {
    headers.set('X-API-Key', apiToken)
    headers.set('X-Avid-Origin', origin)
  }
  return fetch(base + path, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    ...options,
    headers,
  })
}

async function integration(path: string, body?: object, method = 'POST'): Promise<Response> {
  return connection('/integrations/' + path, {
    method: body ? method : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(3500),
  })
}

async function cachePolicy(data: Policy) {
  const sites = Object.fromEntries(Object.entries(data.sites).map(([domain, site]) => [domain, { enabled: site.enabled }]))
  const policy: Policy = { allow_only: data.allow_only, sites, preferences: data.preferences }
  const { policy: previous } = await chrome.storage.local.get('policy')
  if (JSON.stringify(previous) !== JSON.stringify(policy)) await chrome.storage.local.set({ policy })
  return policy
}

async function heartbeat() {
  const { apiToken } = await chrome.storage.local.get('apiToken')
  if (!apiToken) return { ok: false, message: 'Pair the extension from Avid’s Extensions tab.' }
  const brave = (navigator as Navigator & { brave?: { isBrave(): Promise<boolean> } }).brave
  const browser = await brave?.isBrave().catch(() => false) ? 'Brave' : /Edg\//.test(navigator.userAgent)
    ? 'Edge' : /Chrome\//.test(navigator.userAgent) ? 'Chrome' : 'Chromium'
  try {
    const response = await integration('heartbeat', { integration: 'browser', version: chrome.runtime.getManifest().version, browser })
    if (!response.ok) return { ok: false, message: 'Pair the extension again and check its API port.' }
    await cachePolicy(await response.json() as Policy)
    return { ok: true }
  } catch { return { ok: false, message: 'Avid’s local backend is unavailable.' } }
}

async function pair(code: string) {
  if (!/^[0-9]{6}$/.test(code)) return { ok: false, message: 'Enter the six-digit pairing code.' }
  try {
    const response = await integration('pair/confirm', { code })
    if (!response.ok) return { ok: false, message: 'This code is invalid, expired, or already used.' }
    const { token } = await response.json() as { token: string }
    await chrome.storage.local.set({ apiToken: token })
    return heartbeat()
  } catch { return { ok: false, message: 'Start Avid and confirm the API port in the popup.' } }
}

void chrome.alarms.create('avid-heartbeat', { periodInMinutes: 1 })
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'avid-heartbeat') void heartbeat() })
chrome.runtime.onStartup.addListener(() => void heartbeat())
chrome.runtime.onInstalled.addListener(() => void heartbeat())

async function liveSettings(): Promise<Settings> {
  const settings = await getSettings()
  const { apiToken } = await chrome.storage.local.get('apiToken')
  if (!apiToken) return settings
  const response = await integration('sites')
  if (response.status === 404) return settings // Standalone Avid without desktop integrations.
  if (!response.ok) throw new Error('Pair this extension from the Avid desktop app.')
  return { ...settings, policy: await cachePolicy(await response.json() as Policy) }
}

async function health(): Promise<HealthReply> {
  try {
    const response = await connection('/health', { signal: AbortSignal.timeout(2500) })
    if (response.status === 401 || response.status === 403) return { status: 'unpaired' }
    if (!response.ok) return { status: 'offline' }
    const data = await response.json() as { status: string }
    const pairing = await integration('sites')
    if (pairing.status === 401 || pairing.status === 403) return { status: 'unpaired' }
    return { status: data.status === 'ok' ? 'ok' : 'degraded' }
  } catch {
    return { status: 'offline' }
  }
}

async function check(
  text: string, sender: chrome.runtime.MessageSender, key: string, demo = false,
): Promise<CheckReply> {
  cancel(key)
  if (typeof text !== 'string' || !text.trim() || [...text].length > (demo ? 500 : MAX_TEXT)) return { ok: false }

  const controller = new AbortController()
  checks.set(key, controller)
  try {
    const settings = await liveSettings()
    const policy = settings.policy?.preferences.browser
    if (controller.signal.aborted || (!demo && !allowed(sender, settings)) || !settings.enabled) return { ok: false }
    const response = await connection('/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language: policy?.language ?? settings.language, goals: policy?.goals ?? undefined }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
    })
    if (!response.ok) return { ok: false, message: 'Avid could not check this field.' }
    const data = await response.json() as { issues: Issue[] }
    const domain = demo ? null : siteOf(sender.tab?.url ?? sender.url)
    if (settings.policy && domain && Date.now() - (visited.get(domain) ?? 0) > 60_000) {
      if (visited.size >= 500) visited.clear()
      visited.set(domain, Date.now())
      void integration('sites', { domain, visit: true }, 'PUT').catch(() => {})
    }
    const tone = !demo && policy?.tone ? await connection('/tone', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]),
    }).then(async result => result.ok ? (await result.json() as { tones: { label: string }[] }).tones[0]?.label : undefined, () => undefined) : undefined
    return { ok: true, issues: data.issues, tone, underlines: policy?.underlines }
  } catch {
    return controller.signal.aborted ? { ok: false } : { ok: false, message: 'The local Avid backend is unavailable.' }
  } finally {
    if (checks.get(key) === controller) checks.delete(key)
  }
}

async function allowName(word: string, sender: chrome.runtime.MessageSender): Promise<NameReply> {
  if (typeof word !== 'string' || word.length > 100 || !NAME.test(word)) return { ok: false }
  const settings = await liveSettings()
  if (!settings.enabled || !allowed(sender, settings)) return { ok: false }
  try {
    const response = await connection('/dictionary/names', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ word }),
      signal: AbortSignal.timeout(5000),
    })
    return response.ok ? { ok: true } : { ok: false, message: 'Avid could not save this name.' }
  } catch {
    return { ok: false, message: 'The local Avid backend is unavailable.' }
  }
}

function cancel(key: string) {
  checks.get(key)?.abort()
  checks.delete(key)
}

function allowed(sender: chrome.runtime.MessageSender, settings: Settings) {
  const urls = [sender.url, sender.tab?.url].filter((url): url is string => !!url && !!siteOf(url))
  return urls.length > 0 && urls.every(url => !excluded(url) && siteEnabled(settings, siteOf(url)!))
}

chrome.runtime.onMessage.addListener((message: Message | { kind: 'autofill-presets' }, sender, reply) => {
  if (!message || sender.id !== chrome.runtime.id) return
  if (message.kind === 'autofill-presets') {
    if (sender.url !== chrome.runtime.getURL('popup.html')) return
    void (async () => {
      try {
        const response = await integration('autofill/browser')
        if (response.status === 401 || response.status === 403) return { error: 'Pair this browser with Avid to use Autofill.' }
        if (response.status === 404) return { error: 'Update the Avid desktop app to use Autofill.' }
        if (!response.ok) return { error: 'Avid could not open your Autofill presets.' }
        return { presets: await response.json() as Preset[] }
      } catch { return { error: 'Start Avid and its local backend to load presets.' } }
    })().then(reply)
    return true
  }
  if (message.kind === 'health' || message.kind === 'heartbeat' || message.kind === 'pair' || message.kind === 'site' || message.kind === 'demo') {
    if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return
    switch (message.kind) {
      case 'health': void health().then(reply); break
      case 'demo': void check(message.text, sender, `demo:${sender.documentId ?? 'popup'}`, true).then(reply); break
      case 'heartbeat': void heartbeat().then(reply); break
      case 'pair': void pair(message.code).then(reply); break
      case 'site': void integration('sites', { domain: message.domain, enabled: message.enabled }, 'PUT')
        .then(async response => { if (response.ok) await cachePolicy(await response.json() as Policy); reply({ ok: response.ok }) },
          () => reply({ ok: false })); break
    }
    return true
  }
  if (sender.tab?.id === undefined || !siteOf(sender.url)) return
  const key = sender.tab.id + ':' + (sender.frameId ?? 0)
  if (message.kind === 'cancel') {
    cancel(key)
    return
  }
  if (message.kind === 'check') {
    void check(message.text, sender, key).then(reply)
    return true
  }
  if (message.kind === 'allow-name') {
    void allowName(message.word, sender).then(reply, () => reply({ ok: false }))
    return true
  }
})

chrome.tabs.onRemoved.addListener(tab => {
  for (const key of checks.keys()) {
    if (key.startsWith(tab + ':')) cancel(key)
  }
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !('enabled' in changes || 'blocked' in changes || 'language' in changes)) return
  for (const key of checks.keys()) cancel(key)
  for (const rewrite of rewrites) rewrite.abort()
})

function readEvent(frame: string): RewriteEvent | undefined {
  const lines = frame.split(/\r?\n/)
  const kind = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
  if (kind === 'done') return { kind }
  if (kind !== 'variant' && kind !== 'error' && kind !== 'token' && kind !== 'reset' && kind !== 'variant_error') return
  const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
  if (!data) return
  const value = JSON.parse(data) as { index?: number; text?: string; detail?: string }
  if (kind === 'variant' && typeof value.text === 'string') return { kind, text: value.text }
  if (kind === 'error' && typeof value.detail === 'string') return { kind, detail: value.detail }
  if (typeof value.index !== 'number' || !Number.isInteger(value.index) || value.index < 0 || value.index >= 3) return
  if (kind === 'token' && typeof value.text === 'string') return { kind, index: value.index, text: value.text }
  if (kind === 'reset') return { kind, index: value.index }
  if (kind === 'variant_error' && typeof value.detail === 'string') return { kind, index: value.index, detail: value.detail }
}

async function streamRewrite(
  message: RewriteRequest, sender: chrome.runtime.MessageSender, signal: AbortSignal,
  publish: (event: RewriteEvent) => void,
) {
  const settings = await liveSettings()
  if (!settings.enabled || !allowed(sender, settings) || settings.policy?.preferences.browser.rewrite === false) {
    throw new Error('Avid is disabled for this site.')
  }
  const { text, mode, variants } = message
  if (typeof text !== 'string' || !text.trim() || !Object.hasOwn(REWRITE_MODES, mode) ||
    new TextEncoder().encode(text).length > REWRITE_LIMIT) {
    throw new Error('Select a shorter passage to rewrite.')
  }
  let response: Response
  try {
    response = await connection('/rewrite', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mode, variants: variants === 3 ? 3 : 1, stream: true }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]),
    })
  } catch {
    throw new Error('Could not connect to the local Avid backend.')
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: unknown } | null
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'Avid could not start this rewrite.')
  }
  if (!response.body) throw new Error('Avid did not return a rewrite stream.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw new Error('The rewrite stream stopped early.')
      const frames = (pending + value).split(/\r?\n\r?\n/)
      pending = frames.pop() ?? ''
      for (const frame of frames) {
        const event = readEvent(frame)
        if (!event) continue
        publish(event)
        if (event.kind === 'done' || event.kind === 'error') return
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

chrome.runtime.onConnect.addListener(port => {
  const sender = port.sender
  if (port.name !== 'avid-rewrite' || sender?.id !== chrome.runtime.id ||
    sender.tab?.id === undefined || !siteOf(sender.url)) {
    port.disconnect()
    return
  }
  const controller = new AbortController()
  let started = false
  port.onDisconnect.addListener(() => controller.abort())
  const publish = (event: RewriteEvent) => {
    if (!controller.signal.aborted) {
      try { port.postMessage(event) } catch { controller.abort() }
    }
  }
  port.onMessage.addListener((message: RewriteRequest | { kind: 'ping' }) => {
    if (!message || message.kind !== 'start' || started) return
    started = true
    rewrites.add(controller)
    void streamRewrite(message, sender, controller.signal, publish)
      .catch((error: unknown) => publish({
        kind: 'error', detail: error instanceof Error ? error.message : 'Avid could not complete the rewrite.',
      }))
      .finally(() => rewrites.delete(controller))
  })
})
