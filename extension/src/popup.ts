import { installAutofillPopup } from './autofill-popup'
import { excluded, getSettings, LANGUAGES, siteEnabled, siteOf } from './shared'
import type { CheckReply, HealthReply, Language } from './shared'

const master = document.querySelector<HTMLInputElement>('#enabled')!
const siteControl = document.querySelector<HTMLInputElement>('#site-enabled')!
const language = document.querySelector<HTMLSelectElement>('#language')!
const siteName = document.querySelector<HTMLElement>('#site-name')!
const status = document.querySelector<HTMLElement>('#status')!
const statusDot = document.querySelector<HTMLElement>('#status-dot')!
const statusHelp = document.querySelector<HTMLElement>('#status-help')!
const retry = document.querySelector<HTMLButtonElement>('#refresh')!
const apiPort = document.querySelector<HTMLInputElement>('#api-port')!
const apiToken = document.querySelector<HTMLInputElement>('#api-token')!
const pairCode = document.querySelector<HTMLInputElement>('#pair-code')!
const stateHelp = document.querySelector<HTMLElement>('#state-help')!
const connectionDetails = document.querySelector<HTMLDetailsElement>('#connection')!
const pairButton = document.querySelector<HTMLButtonElement>('#pair-extension')!
const demo = document.querySelector<HTMLDetailsElement>('#demo')!
const demoText = document.querySelector<HTMLTextAreaElement>('#demo-text')!
const demoResult = document.querySelector<HTMLElement>('#demo-result')!
const demoCheck = document.querySelector<HTMLButtonElement>('#demo-check')!
let site: string | null = null
let separateEditor = false
let backend: HealthReply['status'] | 'checking' = 'checking'
let nextAction: (() => void) | undefined

function notice(message: string) {
  statusHelp.textContent = message
  statusHelp.hidden = !message
}

function renderStatus() {
  const state = separateEditor ? 'unsupported' : master.disabled ? 'checking' :
    !master.checked || (site && !siteControl.checked) ? 'paused' : backend
  const data = {
    checking: ['Checking Avid…', 'Connecting to your desktop app.'],
    ok: [site ? 'Ready on this site' : 'Ready to check', 'Use Review beside a writing field to see suggestions.'],
    degraded: ['Desktop services limited', 'Check service status in the Avid Dashboard.'],
    offline: ['Desktop app offline', 'Start local services in Avid, then check the connection.'],
    unpaired: ['Pair Avid', 'Connect this browser to your Avid desktop app.'],
    unsupported: ['Google Docs editor', 'Inline checking is unavailable here. Paste a passage into the Avid desktop editor to review it.'],
    paused: [master.checked ? 'Paused here' : 'Avid paused', master.checked ? 'Checking is disabled for this site.' : 'Checking is disabled in this browser.'],
  }[state]
  if (statusDot.dataset.status !== state) statusDot.dataset.status = state
  if (status.textContent !== data[0]) status.textContent = data[0]
  stateHelp.textContent = data[1]
  demo.hidden = backend !== 'ok' || !master.checked
  retry.hidden = !['offline', 'degraded', 'unpaired', 'paused'].includes(state)
  if (state === 'unpaired') {
    retry.textContent = 'Enter pairing code'
    nextAction = () => { connectionDetails.open = true; pairCode.focus() }
  } else if (state === 'paused') {
    retry.textContent = master.checked ? 'Enable on this site' : 'Enable Avid'
    nextAction = () => (master.checked ? siteControl : master).click()
  } else {
    retry.textContent = 'Check connection'
    nextAction = () => void connectivity()
  }
}

async function showSettings() {
  const settings = await getSettings()
  master.checked = settings.enabled
  master.disabled = false
  language.value = settings.policy?.preferences.browser.language ?? settings.language
  language.disabled = !!settings.policy?.preferences.browser.language
  siteControl.disabled = !site || !settings.enabled
  siteControl.checked = !!site && siteEnabled(settings, site)
  renderStatus()
}

async function connectivity() {
  backend = 'checking'
  renderStatus()
  try {
    const response = await chrome.runtime.sendMessage({ kind: 'health' }) as HealthReply | undefined
    backend = response?.status ?? 'offline'
  } catch { backend = 'offline' }
  renderStatus()
}

async function save(update: object) {
  try {
    await chrome.storage.local.set(update)
    await showSettings()
  } catch {
    statusHelp.hidden = false
    statusHelp.textContent = 'Avid could not save this setting.'
  }
}

async function start() {
  const connection = await chrome.storage.local.get({ apiPort: '', apiToken: '' })
  apiPort.value = typeof connection.apiPort === 'string' ? connection.apiPort : ''
  apiToken.value = typeof connection.apiToken === 'string' ? connection.apiToken : ''
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  site = siteOf(tab?.url)
  if (site && tab?.url && excluded(tab.url)) {
    separateEditor = site === 'docs.google.com'
    site = null
    siteName.textContent = 'This page uses a separate editor'
  } else if (site) siteName.textContent = site
  await showSettings()
}

master.addEventListener('change', () => void save({ enabled: master.checked }))
language.addEventListener('change', () => {
  const value = language.value as Language
  if (LANGUAGES.includes(value)) void save({ language: value })
})
siteControl.addEventListener('change', async () => {
  if (!site) return
  const settings = await getSettings()
  if (settings.policy) {
    const reply = await chrome.runtime.sendMessage({ kind: 'site', domain: site, enabled: siteControl.checked }).catch(() => undefined)
    if (!reply?.ok) {
      statusHelp.hidden = false
      statusHelp.textContent = 'Avid could not update the site rule. Test the desktop connection.'
      await showSettings()
    }
    await showSettings()
    return
  }
  const blocked = new Set(settings.blocked)
  if (siteControl.checked) blocked.delete(site)
  else blocked.add(site)
  await save({ blocked: [...blocked] })
})
retry.addEventListener('click', () => nextAction?.())
document.querySelector('#save-connection')!.addEventListener('click', () => void (async () => {
  const port = apiPort.value.trim()
  const token = apiToken.value.trim()
  if ((port && (!Number.isInteger(Number(port)) || Number(port) < 1024 || Number(port) > 65535)) ||
      (token && !/^[A-Za-z0-9_-]{43}$/.test(token))) {
    statusHelp.hidden = false
    statusHelp.textContent = 'Enter a valid port and the token copied from Avid Settings.'
    return
  }
  await save({ apiPort: port, apiToken: token })
  await connectivity()
  if (token) {
    const result = await chrome.runtime.sendMessage({ kind: 'heartbeat' })
    if (result && !result.ok) { statusHelp.hidden = false; statusHelp.textContent = result.message }
  }
})().catch(() => notice('Avid could not save the connection.')))
document.querySelector('#pair-form')!.addEventListener('submit', async event => {
  event.preventDefault()
  const port = apiPort.value.trim()
  if (port && (!Number.isInteger(Number(port)) || Number(port) < 1024 || Number(port) > 65535)) {
    statusHelp.hidden = false
    statusHelp.textContent = 'Enter the port shown in Avid’s Extensions tab.'
    return
  }
  pairButton.disabled = true
  notice('Pairing with Avid…')
  try {
    await chrome.storage.local.set({ apiPort: port })
    const result = await chrome.runtime.sendMessage({ kind: 'pair', code: pairCode.value.trim() })
    notice(result?.ok ? 'Paired with Avid.' : result?.message ?? 'Could not pair this extension.')
    if (result?.ok) {
      pairCode.value = ''
      const { apiToken: savedToken } = await chrome.storage.local.get('apiToken')
      apiToken.value = typeof savedToken === 'string' ? savedToken : ''
      connectionDetails.open = false
      await connectivity()
      if (!demo.hidden) { demo.open = true; demoText.focus() }
    }
  } catch { notice('Could not pair this extension.') }
  finally { pairButton.disabled = false }
})
document.querySelector('#demo-form')!.addEventListener('submit', async event => {
  event.preventDefault()
  const text = demoText.value.trim()
  if (!text || demoCheck.disabled) return
  demoCheck.disabled = true
  demoResult.textContent = 'Checking sample…'
  try {
    const result = await chrome.runtime.sendMessage({ kind: 'demo', text }) as CheckReply | undefined
    const issue = result?.ok ? result.issues.find(item => item.suggestions[0]) : undefined
    demoResult.textContent = issue ? `Try “${issue.suggestions[0]}”. ${issue.message}` :
      result?.ok ? 'No suggestions for this sample.' : result?.message ?? 'Could not check the sample.'
  } catch { demoResult.textContent = 'Could not check the sample.' }
  finally { demoCheck.disabled = false }
})
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') void showSettings()
})
void start().catch(() => {
  statusHelp.hidden = false
  statusHelp.textContent = 'Avid could not read the current site.'
})
void connectivity()
installAutofillPopup()
