import { applyEdit, selectedText, snapshot } from './editable'
import type { Editable } from './editable'
import { PanelDrag, panelDragStyles } from './panel-drag'
import { REWRITE_LIMIT, REWRITE_MODES } from './shared'
import type { RewriteEvent, RewriteMode, RewriteRequest } from './shared'

type Target = NonNullable<ReturnType<typeof selectedText>> & { field: Editable }

const css = `
  :host { all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important;
    width: 0 !important; height: 0 !important; z-index: 2147483646 !important; pointer-events: none !important; }
  *, *::before, *::after { box-sizing: border-box; }
  button { font: inherit; border: 1px solid var(--edge); border-radius: 6px; color: inherit;
    background: var(--quiet); padding: 5px 8px; cursor: pointer; }
  button:hover, button:focus-visible { background: var(--hover); outline: 2px solid var(--accent); }
  button.trigger, .panel { pointer-events: auto; position: fixed; font: 14px/1.4 system-ui, sans-serif;
    --ink:#171f37; --paper:#fff; --quiet:#eef0fa; --hover:#e3e5fa; --muted:#4f5977; --edge:#d5daf0;
    --accent:#4947cc; --ins:#ddf4e9; --ins-ink:#175e46; --del:#f9e2ed; --del-ink:#872b4c; }
  button.trigger { color:#fff; background:#4947cc; border-color:#4947cc; font-weight:650; box-shadow:0 4px 14px #171d4240; }
  .panel { width: min(340px, calc(100vw - 20px)); max-height: min(510px, calc(100vh - 20px)); overflow: auto;
    border:1px solid var(--edge); border-radius:11px; padding:10px;
    box-shadow:0 12px 32px #10173350; color:var(--ink); background:var(--paper); }
  [hidden] { display: none !important; }
  .heading { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  .heading strong { font-size: 14px; }
  .heading button { background: transparent; border-color: transparent; font-size: 18px; padding: 0 5px; }
  .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-top: 7px; }
  .choices button { text-align: left; }
  .message { font-size: 13px; color: var(--muted); margin: 8px 0; }
  .result { background: var(--quiet); padding: 8px; border-radius: 7px; margin-top: 6px; }
  .result p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 6px; }
  .result strong { display:block; margin-bottom:5px; }
  .result-actions { display:flex; gap:6px; }
  .version-tabs { display:flex; gap:5px; flex-wrap:wrap; margin-top:8px; }
  .version-tabs button[aria-pressed=true] { border-color:var(--accent); color:var(--accent); font-weight:650; }
  .preview { white-space:pre-wrap; overflow-wrap:anywhere; margin:8px 0; padding:8px;
    border:1px solid var(--edge); border-radius:7px; }
  ins { background:var(--ins); color:var(--ins-ink); text-decoration:none; }
  del { background:var(--del); color:var(--del-ink); }
  del + ins, ins + del { margin-inline-start:.18em; }
  @media (prefers-color-scheme: dark) {
    .panel { --ink:#f0f2ff; --paper:#151e38; --quiet:#202b4d; --hover:#2b3761; --muted:#bec7e4;
      --edge:#3d4973; --accent:#bbbaff; --ins:#254c46; --ins-ink:#a1ecd0; --del:#502a49; --del-ink:#ffc5df; }
  }
  @media (prefers-reduced-motion:no-preference) {
    .trigger, .panel, .result, .preview { animation:enter .17s ease-out both; }
    ins, del { animation:change-in .19s ease-out both; }
    @keyframes enter { from { opacity:0; transform:translateY(4px); } }
    @keyframes change-in { from { background:transparent; } }
  }
`

function changes(original: string, replacement: string) {
  const before = original.match(/\s+|[^\s]+/g) ?? []
  const after = replacement.match(/\s+|[^\s]+/g) ?? []
  const fragment = document.createDocumentFragment()
  let last: Element | undefined
  const append = (value: string, tag?: 'ins' | 'del') => {
    if (!tag) { fragment.append(value); last = undefined; return }
    if (last?.localName !== tag) { last = document.createElement(tag); fragment.append(last) }
    last.append(value)
  }
  if (before.length * after.length > 160_000) {
    append(original, 'del')
    append(replacement, 'ins')
    return fragment
  }
  const lengths = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1))
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lengths[i][j] = before[i] === after[j] ? 1 + lengths[i + 1][j + 1] : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) { append(before[i++]); j++ }
    else if (i < before.length && (j === after.length || lengths[i + 1][j] >= lengths[i][j + 1])) append(before[i++], 'del')
    else append(after[j++], 'ins')
  }
  return fragment
}

export class SelectionRewrite {
  readonly host = document.createElement('div')
  private readonly trigger = document.createElement('button')
  private readonly panel = document.createElement('section')
  private readonly drag = new PanelDrag(this.panel)
  private target: Target | null = null
  private port: chrome.runtime.Port | null = null
  private heartbeat = 0

  constructor(private readonly applied: () => void, private readonly closed: () => void) {
    this.host.dataset.avidRewrite = ''
    const root = this.host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = css + panelDragStyles
    this.trigger.className = 'trigger'
    this.trigger.type = 'button'
    this.trigger.textContent = 'Rewrite'
    this.trigger.setAttribute('aria-label', 'Rewrite selection')
    this.trigger.hidden = true
    this.trigger.addEventListener('mousedown', event => event.preventDefault())
    this.trigger.addEventListener('click', () => this.offerModes())
    this.panel.className = 'panel'
    this.panel.setAttribute('aria-label', 'Avid rewrite')
    this.panel.hidden = true
    root.append(style, this.trigger, this.panel)
    document.documentElement.append(this.host)
  }

  update(field: Editable | null) {
    if (!field || !field.isConnected) { this.reset(); return }
    if (!this.panel.hidden && this.target?.field === field && this.valid(this.target)) {
      this.position()
      return
    }
    if (!this.panel.hidden) this.reset()
    const selection = selectedText(field)
    if (!selection) { this.reset(); return }
    this.target = { field, ...selection }
    this.trigger.hidden = false
    this.position()
  }

  reset() {
    this.stop()
    this.target = null
    this.trigger.hidden = true
    this.panel.hidden = true
    this.drag.reset()
    this.panel.replaceChildren()
  }

  get isOpen() { return !this.panel.hidden }

  reposition() {
    this.position()
  }

  private stop() {
    window.clearInterval(this.heartbeat)
    const port = this.port
    this.port = null
    port?.disconnect()
  }

  private control(text: string, action: () => void) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = text
    button.addEventListener('mousedown', event => event.preventDefault())
    button.addEventListener('click', action)
    return button
  }

  private heading(title: string) {
    const heading = document.createElement('div')
    heading.className = 'heading'
    const label = document.createElement('strong')
    label.textContent = title
    const close = this.control('×', () => { this.reset(); this.closed() })
    close.setAttribute('aria-label', 'Close rewrite')
    heading.append(label, close)
    this.drag.attach(heading)
    this.panel.replaceChildren(heading)
    this.trigger.hidden = true
    this.panel.hidden = false
  }

  private offerModes() {
    if (!this.target || !this.valid(this.target)) { this.reset(); return }
    this.heading('Rewrite selection')
    const choices = document.createElement('div')
    choices.className = 'choices'
    for (const mode of Object.keys(REWRITE_MODES) as RewriteMode[]) {
      choices.append(this.control(REWRITE_MODES[mode], () => this.generate(mode)))
    }
    this.panel.append(choices)
    this.position()
  }

  private valid(target: Target) {
    return target.field.isConnected && snapshot(target.field).text === target.documentText
  }

  private generate(mode: RewriteMode, variants: 1 | 3 = 1, existing = new Set<string>(), saved?: HTMLElement) {
    const target = this.target
    if (!target || !this.valid(target)) { this.reset(); return }
    this.stop()
    this.heading(REWRITE_MODES[mode])
    const message = document.createElement('p')
    message.setAttribute('role', 'status')
    message.className = 'message'
    this.panel.append(message)
    const preview = document.createElement('p')
    preview.className = 'preview'
    preview.setAttribute('aria-label', 'Streaming preview')
    preview.hidden = true
    this.panel.append(preview)
    const results = saved ?? document.createElement('div')
    const tabs = results.querySelector<HTMLDivElement>('.version-tabs') ?? document.createElement('div')
    if (!saved) {
      tabs.className = 'version-tabs'
      tabs.setAttribute('role', 'group')
      tabs.setAttribute('aria-label', 'Rewrite versions')
      tabs.hidden = true
      results.append(tabs)
    }
    this.panel.append(results)
    let previewText = ''
    let frame = 0
    let incomplete = false
    const clearPreview = () => { previewText = ''; preview.textContent = ''; preview.hidden = true }
    const tell = (value: string) => {
      message.textContent = value
      message.hidden = !value
      this.position()
    }
    if (new TextEncoder().encode(target.text).length > REWRITE_LIMIT) {
      tell('Select a shorter passage to rewrite. The limit is 2,800 UTF-8 bytes.')
      return
    }
    tell('Generating with local Ollama…')

    let port: chrome.runtime.Port
    try {
      port = chrome.runtime.connect({ name: 'avid-rewrite' })
    } catch {
      tell('Reload this tab to reconnect to Avid.')
      return
    }
    this.port = port
    const seen = existing
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return
      this.stop()
      clearPreview()
      tell('The rewrite stopped early. Any completed versions are still available.')
    })
    port.onMessage.addListener((event: RewriteEvent) => {
      if (this.port !== port || this.target !== target) return
      if (!this.valid(target)) { this.reset(); return }
      if (event.kind === 'token') {
        previewText += event.text
        if (!frame) frame = requestAnimationFrame(() => {
          frame = 0
          if (this.port !== port || !previewText) return
          preview.hidden = false
          preview.textContent = previewText
          this.position()
        })
      } else if (event.kind === 'reset' || event.kind === 'variant_error') {
        clearPreview()
        if (event.kind === 'variant_error') {
          incomplete = true
          tell('A version could not finish. Completed versions are available below.')
        }
      } else if (event.kind === 'error') {
        this.stop()
        clearPreview()
        tell(event.detail)
      } else if (event.kind === 'done') {
        this.stop()
        clearPreview()
        if (variants === 1 && seen.size) {
          const compare = this.control('Compare 3 versions', () => this.generate(mode, 3, seen, results))
          this.panel.append(compare)
        }
        tell(seen.size ? (incomplete ? 'Some versions could not finish.' : '') : 'Avid did not return a completed rewrite.')
      } else {
        clearPreview()
        const comparable = event.text.trim().replace(/\s+/g, ' ')
        if (!comparable || seen.has(comparable) || seen.size >= variants) return
        seen.add(comparable)
        const item = document.createElement('article')
        item.className = 'result'
        const number = seen.size
        const title = document.createElement('strong')
        title.textContent = 'Version ' + number
        const diff = document.createElement('p')
        diff.append(changes(target.text, event.text))
        const same = event.text === target.text
        const apply = this.control(same ? 'Keep original' : 'Replace', () => {
          if (same) { this.reset(); return }
          if (!this.valid(target)) {
            tell('The field changed. Select the text again to rewrite it.')
            this.stop()
            return
          }
          if (applyEdit(target.field, snapshot(target.field), target.start, target.end, event.text)) {
            this.reset()
            this.applied()
          } else {
            tell('This field could not apply the replacement.')
          }
        })
        apply.setAttribute('aria-label', same ? 'Keep original' : 'Replace with version ' + number)
        const copy = this.control('Copy', () => {
          void this.copy(event.text).then(ok => { if (item.isConnected) tell(ok ? 'Version copied.' : 'Clipboard unavailable.') })
        })
        copy.setAttribute('aria-label', 'Copy version ' + number)
        const actions = document.createElement('div')
        actions.className = 'result-actions'
        actions.append(apply, copy)
        item.append(title, diff, actions)
        item.hidden = number !== 1
        const tab = this.control('Version ' + number, () => {
          for (const other of results.querySelectorAll<HTMLElement>('.result')) other.hidden = other !== item
          for (const other of tabs.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === tab))
          this.position()
        })
        tab.setAttribute('aria-pressed', String(number === 1))
        tabs.append(tab)
        tabs.hidden = seen.size < 2
        results.append(item)
        this.position()
      }
    })
    this.heartbeat = window.setInterval(() => {
      if (this.port === port) {
        try { port.postMessage({ kind: 'ping' }) } catch { this.stop() }
      }
    }, 15_000)
    const request: RewriteRequest = { kind: 'start', mode, text: target.text, variants }
    try {
      port.postMessage(request)
    } catch {
      this.stop()
      tell('Reload this tab to reconnect to Avid.')
    }
  }

  private async copy(value: string) {
    try {
      if (navigator.clipboard) { await navigator.clipboard.writeText(value); return true }
    } catch { /* Use Chromium's user-initiated copy command if the page denies clipboard access. */ }
    const field = document.createElement('textarea')
    field.value = value
    field.style.cssText = 'position:fixed;opacity:0;width:1px;height:1px'
    const restore = (this.panel.getRootNode() as ShadowRoot).activeElement ?? document.activeElement
    this.panel.append(field)
    field.select()
    try { return document.execCommand('copy') }
    finally {
      if (restore instanceof HTMLElement) restore.focus({ preventScroll: true })
      field.remove()
    }
  }

  private position() {
    const field = this.target?.field
    if (!field || this.drag.apply()) return
    const bounds = field.getBoundingClientRect()
    const node = this.panel.hidden ? this.trigger : this.panel
    const width = node.offsetWidth
    const height = node.offsetHeight
    const above = bounds.top - height - 7
    const top = above >= 10 ? above : bounds.bottom + 7
    node.style.left = Math.max(10, Math.min(bounds.right - width, innerWidth - width - 10)) + 'px'
    node.style.top = Math.max(10, Math.min(top, innerHeight - height - 10)) + 'px'
  }
}
