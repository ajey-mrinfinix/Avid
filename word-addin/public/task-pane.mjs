import { applyRewrite, issueBounds, readScope, releaseScope, updateScope, useRange, wordOffsets } from './word-ranges.mjs'

/** @template {HTMLElement} T @param {string} id @param {new () => T} type */
function byId(id, type) {
  const element = document.getElementById(id)
  if (!(element instanceof type)) throw new Error(`Missing Word pane element: ${id}`)
  return element
}
const language = byId('language', HTMLSelectElement)
const mode = byId('mode', HTMLSelectElement)
const compare = byId('compare', HTMLInputElement)
const documentButton = byId('document', HTMLButtonElement)
const selectionButton = byId('selection', HTMLButtonElement)
const rewriteButton = byId('rewrite', HTMLButtonElement)
const cancelButton = byId('cancel', HTMLButtonElement)
const status = byId('status', HTMLElement)
const results = byId('results', HTMLElement)
const connectionForm = byId('connection', HTMLFormElement)
const tokenInput = byId('api-token', HTMLInputElement)
const toneBadge = byId('tone', HTMLElement)
const tokenKey = 'avid.word.local-token'
let scope = null
let ready = false
let working = false
let generation = null
let managed = false
let token = localStorage.getItem(tokenKey) || ''
let preferences = { underlines: true, rewrite: true, tone: false, auto_check: false, language: null, goals: null }
let autoTimer = 0

const tell = message => { status.textContent = message }

function controls() {
  for (const control of [documentButton, selectionButton, rewriteButton, mode, language, compare]) {
    control.disabled = !ready || working || Boolean(generation) || (managed && !token)
  }
  rewriteButton.disabled ||= !preferences.rewrite
  language.disabled ||= !!preferences.language
  cancelButton.hidden = !generation
  for (const button of results.querySelectorAll('button')) button.disabled = working
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

function button(label, action) {
  const node = element('button', label)
  node.type = 'button'
  node.addEventListener('click', action)
  return node
}

function message(error) {
  return error?.message || 'Avid could not complete the request.'
}

async function work(action) {
  if (working) return
  working = true
  controls()
  try {
    await action()
  } catch (error) {
    tell(message(error))
  } finally {
    working = false
    controls()
  }
}

async function replaceScope(selectionOnly) {
  results.replaceChildren()
  const previous = scope
  scope = null
  await releaseScope(previous)
  scope = await readScope(selectionOnly)
  if (!scope.text.trim()) {
    throw new Error(selectionOnly ? 'Select some text in Word first.' : 'Add some text to the Word document first.')
  }
  return scope
}

async function api(path, body, signal) {
  const response = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { 'X-API-Key': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    throw new Error(typeof error?.detail === 'string' ? error.detail : 'Avid could not process the request.')
  }
  return response
}

async function check(target, dialect) {
  const offsets = wordOffsets(target.text)
  if (offsets.length > 100_001) throw new Error('The check limit is 100,000 characters. Select a smaller part of the document.')
  const reply = await api('check', { text: target.text, language: preferences.language ?? dialect, goals: preferences.goals ?? undefined })
  const { issues } = await reply.json()
  results.replaceChildren()
  toneBadge.hidden = true
  if (preferences.tone) {
    await api('tone', { text: target.text, top_k: 1 }, AbortSignal.timeout(3000)).then(async response => {
      const { tones } = await response.json()
      if (tones?.[0]?.label) { toneBadge.textContent = `Tone: ${tones[0].label}`; toneBadge.hidden = false }
    }, () => {})
  }
  if (!issues.length) { tell('No issues found.'); return }
  tell(`${issues.length} ${issues.length === 1 ? 'suggestion' : 'suggestions'} found.`)
  const cards = document.createDocumentFragment()
  for (const issue of issues) {
    const bounds = issueBounds(offsets, issue)
    if (!bounds) continue
    const card = element('article')
    const exact = target.text.slice(bounds.start, bounds.end)
    card.append(element('p', issue.message))
    const highlight = button(exact ? `Show in Word · ${exact}` : 'Show in Word', () => work(async () => {
      await useRange(target, bounds)
      tell('Issue selected in Word.')
    }))
    highlight.className = 'target'
    if (preferences.underlines) card.append(highlight)
    const choices = element('div', undefined, 'suggestions')
    for (const replacement of [...new Set(issue.suggestions)].filter(value => value !== exact)) {
      choices.append(button(replacement ? `Use “${replacement}”` : 'Remove text', () => work(async () => {
        await useRange(target, bounds, replacement)
        results.replaceChildren()
        tell('Fix applied. Checking the updated text…')
        await updateScope(target)
        await check(target, dialect)
      })))
    }
    if (choices.childElementCount) card.append(choices)
    cards.append(card)
  }
  results.append(cards)
}

function runCheck(selectionOnly) {
  return work(async () => {
    tell(selectionOnly ? 'Checking the selection…' : 'Checking the document…')
    await check(await replaceScope(selectionOnly), language.value)
  })
}

async function readRewrite(text, rewriteMode, variants, signal, onVariant) {
  const response = await api('rewrite', { text, mode: rewriteMode, variants, stream: true }, signal)
  if (!response.body) throw new Error('Avid did not return a rewrite stream.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw new Error('The rewrite stopped before it finished.')
      const frames = (pending + value).split(/\r?\n\r?\n/)
      pending = frames.pop() ?? ''
      for (const frame of frames) {
        const type = /^event:\s*(.+)$/m.exec(frame)?.[1]?.trim()
        if (type === 'done') return
        if (type !== 'variant' && type !== 'error') continue
        const data = JSON.parse(/^data:\s*(.+)$/m.exec(frame)[1])
        if (type === 'error') throw new Error(data.detail)
        onVariant(data.text)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function generate(target, rewriteMode, variants, controller) {
  const seen = new Set()
  try {
    await readRewrite(target.text.trim(), rewriteMode, variants, controller.signal, value => {
      if (typeof value !== 'string' || controller.signal.aborted) return
      const text = value.trim()
      const key = text.replace(/\s+/g, ' ')
      if (!key || seen.has(key)) return
      seen.add(key)
      const card = element('article')
      const identical = text === target.text.trim()
      card.append(element('p', text), button(identical ? 'Keep original' : `Use version ${seen.size}`, () => work(async () => {
        if (generation) {
          generation.controller.abort()
          await generation.finished
        }
        if (!identical) await applyRewrite(target, text)
        results.replaceChildren()
        tell(identical ? 'Original kept.' : 'Rewrite applied to the original selection.')
      })))
      results.append(card)
      controls()
    })
    tell(seen.size ? 'Choose a version to use in Word.' : 'Avid did not return a completed version.')
  } catch (error) {
    tell(controller.signal.aborted
      ? (seen.size ? 'Generation stopped. Completed versions are available.' : 'Generation stopped.')
      : message(error))
  } finally {
    generation = null
    controls()
  }
}

documentButton.addEventListener('click', () => runCheck(false))
selectionButton.addEventListener('click', () => runCheck(true))
rewriteButton.addEventListener('click', () => work(async () => {
  tell('Reading the selection…')
  const target = await replaceScope(true)
  if (new TextEncoder().encode(target.text.trim()).length > 2800) {
    throw new Error('Select a shorter passage to rewrite. The limit is 2,800 UTF-8 bytes.')
  }
  tell('Generating with local Ollama…')
  const controller = new AbortController()
  generation = { controller, finished: generate(target, mode.value, compare.checked ? 3 : 1, controller) }
}))
cancelButton.addEventListener('click', () => generation?.controller.abort())

async function heartbeat() {
  if (!managed || !token) return false
  const response = await api('integrations/heartbeat', { integration: 'word', version: '1.1.0.0' }, AbortSignal.timeout(4500))
  const state = await response.json()
  preferences = state.preferences.word
  if (preferences.language) language.value = preferences.language
  if (!preferences.tone) toneBadge.hidden = true
  controls()
  return true
}

connectionForm.addEventListener('submit', event => {
  event.preventDefault()
  if (!/^[A-Za-z0-9_-]{43}$/.test(tokenInput.value.trim())) { tell('Paste the API token copied from Avid.'); return }
  void work(async () => {
    const old = token
    token = tokenInput.value.trim()
    try {
      await heartbeat()
      localStorage.setItem(tokenKey, token)
      tokenInput.value = ''
      tell('Connected to Avid.')
    } catch (error) { token = old; throw error }
  })
})

language.addEventListener('change', () => {
  if (ready && !preferences.language) {
    Office.context.document.settings.set('avid.language', language.value)
    Office.context.document.settings.saveAsync()
  }
})

if (!globalThis.Office) {
  tell('Microsoft Office.js could not load. Check your connection and reopen the Avid pane.')
} else {
  const officeTimer = window.setTimeout(() => {
    tell('Word opened the Avid page, but Office.js has not connected. Close the Avid pane and open it again from Home.')
  }, 12_000)
  Office.onReady(async ({ host }) => {
    window.clearTimeout(officeTimer)
    if (host !== Office.HostType.Word || !Office.context.requirements.isSetSupported('WordApi', '1.3')) {
      tell('Open this task pane in a supported Microsoft Word desktop app.')
      return
    }
    ready = true
    const savedLanguage = Office.context.document.settings.get('avid.language')
    if (['en-US', 'en-GB', 'en-IN'].includes(savedLanguage)) language.value = savedLanguage
    controls()
    try {
      const health = await api('health', undefined, AbortSignal.timeout(4500))
      managed = health.headers.get('X-Avid-Managed') === '1'
      connectionForm.hidden = !managed
      controls()
      if (managed && !token) { tell('Paste your desktop API token to connect.'); }
      else {
        await heartbeat()
        if (!working && !scope) tell('Ready to check your writing.')
      }
    } catch {
      if (!working && !scope) tell(managed ? 'Reconnect using the API token in Avid Extensions.' : 'Start Avid to connect the local writing service.')
    }
    window.setInterval(() => void heartbeat().catch(() => {}), 60_000)
    Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, () => {
      window.clearTimeout(autoTimer)
      if (!preferences.auto_check || !token || document.hidden) return
      autoTimer = window.setTimeout(() => { if (!working && !generation) void runCheck(false) }, 1600)
    })
  })
}
