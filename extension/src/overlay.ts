import { isFormField } from './editable'
import type { Editable, FormField, Snapshot } from './editable'
import { PanelDrag, panelDragStyles } from './panel-drag'
import { labels } from './shared'
import type { Issue } from './shared'

export interface Mark {
  issue: Issue
  start: number
  end: number
}

interface Box { left: number; top: number; right: number; bottom: number }
const MARK_HEIGHT = 6
const WAVE_HEIGHT = 3

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string) {
  const value = document.createElement(tag)
  if (className) value.className = className
  return value
}

function intersect(a: Box, b: Box): Box {
  return {
    left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
  }
}

function clippingBox(field: Editable): Box {
  const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  const bounds = field.getBoundingClientRect()
  const content = {
    left: bounds.left + field.clientLeft, top: bounds.top + field.clientTop,
    right: bounds.left + field.clientLeft + field.clientWidth,
    bottom: bounds.top + field.clientTop + field.clientHeight,
  }
  let clip = intersect(content, viewport)
  for (let parent = field.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent)
    const x = style.overflowX !== 'visible'
    const y = style.overflowY !== 'visible'
    if (!x && !y) continue
    const bounds = parent.getBoundingClientRect()
    const left = bounds.left + parent.clientLeft
    const top = bounds.top + parent.clientTop
    clip = intersect(clip, {
      left: x ? left : clip.left, right: x ? left + parent.clientWidth : clip.right,
      top: y ? top : clip.top, bottom: y ? top + parent.clientHeight : clip.bottom,
    })
  }
  return clip
}

function underlineBoxes(rects: DOMRectList, clip: Box, scrollLeft: number, scrollTop: number, insertion: boolean) {
  const fragments: Box[] = []
  for (const rect of rects) {
    if (rect.height <= 0 || (!insertion && rect.width <= 0)) continue
    const left = rect.left - scrollLeft
    const bottom = rect.bottom - scrollTop
    // A clipped baseline must not leave a stray underline at the scrolling edge.
    if (bottom > clip.bottom || bottom - WAVE_HEIGHT < clip.top) continue
    const box = intersect({
      left: insertion ? left - 3.5 : left,
      right: insertion ? left + 3.5 : rect.right - scrollLeft,
      top: Math.max(rect.top - scrollTop, bottom - MARK_HEIGHT),
      bottom,
    }, clip)
    if (box.right > box.left && box.bottom - box.top >= WAVE_HEIGHT) fragments.push(box)
  }
  const lines: Box[] = []
  for (const fragment of fragments.sort((a, b) => a.bottom - b.bottom || a.left - b.left)) {
    const previous = lines.at(-1)
    if (previous && previous.bottom === fragment.bottom && fragment.left <= previous.right + 0.5) {
      previous.right = Math.max(previous.right, fragment.right)
    } else {
      lines.push(fragment)
    }
  }
  return lines
}

function wave(width: number) {
  const namespace = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(namespace, 'svg')
  const path = document.createElementNS(namespace, 'path')
  const cycles = Math.max(1, Math.round(width / 8))
  const quarter = width / (4 * cycles)
  const half = 2 * quarter
  svg.classList.add('wave')
  svg.setAttribute('viewBox', `0 0 ${width} ${WAVE_HEIGHT}`)
  svg.setAttribute('aria-hidden', 'true')
  path.setAttribute('d', 'M0 1.5' + ` q${quarter} -1.6 ${half} 0 t${half} 0`.repeat(cycles))
  svg.append(path)
  return svg
}

const mirrorProperties = [
  'direction', 'font-family', 'font-size', 'font-style', 'font-weight', 'font-stretch', 'font-variant',
  'font-kerning', 'font-feature-settings', 'font-variation-settings', 'line-height',
  'letter-spacing', 'word-spacing', 'text-indent', 'text-align', 'text-transform', 'tab-size',
  'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border-top-width', 'border-bottom-width', 'border-left-width', 'border-right-width',
] as const

const css = `
  :host { all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important;
    width: 0 !important; height: 0 !important; z-index: 2147483645 !important; pointer-events: none !important; }
  *, *::before, *::after { box-sizing: border-box; }
  .mirror { position: fixed; visibility: hidden; pointer-events: none; overflow: hidden; box-sizing: border-box; border-style: solid; border-color: transparent; }
  .mark { all: unset; position: fixed; box-sizing: border-box; z-index: 1; pointer-events: auto; cursor: pointer; }
  .wave { position: absolute; inset: auto 0 0; width: 100%; height: 3px; pointer-events: none;
    fill: none; stroke: var(--mark); stroke-width: 1.25; }
  @media (forced-colors: active) { .wave { stroke: LinkText; } }
  .mark:hover, .mark:focus-visible { background: color-mix(in srgb, var(--mark), transparent 80%); outline: 1px solid var(--mark); }
  .spelling { --mark: #bc3d50; --badge: #f9eaed; --badge-ink: #963149; }
  .grammar, .punctuation { --mark: #3274a9; --badge: #eaf2fa; --badge-ink: #235982; }
  .style { --mark: #4b8a54; --badge: #edf5ea; --badge-ink: #315e39; }
  .clarity { --mark: #805abb; --badge: #f2eafa; --badge-ink: #61398e; }
  .card { position: fixed; z-index: 2; width: min(292px, calc(100vw - 20px)); padding: 12px;
    max-height: min(330px, calc(100vh - 20px)); overflow: auto; background: #fff; color: #171f37;
    border: 1px solid #d5daf0; border-radius: 12px; box-shadow: 0 10px 32px #10173338;
    pointer-events: auto; text-align: left; font: 14px/1.4 system-ui, sans-serif; }
  .card[hidden], .mirror[hidden] { display: none; }
  .tone { position: fixed; pointer-events: none; padding: 3px 7px; border-radius: 10px; background: #282659;
    color: #f0efff; font: 12px/1.3 system-ui, sans-serif; white-space: nowrap; }
  .tone[hidden] { display: none; }
  .heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .badge { padding: 3px 7px; background: var(--badge); color: var(--badge-ink); border-radius: 5px; font-weight: 650; }
  .message { margin: 8px 0 10px; overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .actions + .actions { margin-top: 9px; }
  .card button { font: inherit; cursor: pointer; border: 1px solid #d5daf0; background: #eef0fa; color: inherit;
    border-radius: 6px; padding: 4px 7px; overflow-wrap: anywhere; max-width: 100%; }
  .card button:hover, .card button:focus-visible { background: #e3e5fa; outline: 2px solid #4947cc; }
  .card .close { background: transparent; border-color: transparent; font-size: 17px; padding: 0 4px; }
  .card button:disabled { cursor: default; opacity: .5; }
  .error { color: #9a283c; margin: 7px 0 0; }
  @media (prefers-color-scheme: dark) {
    .card { background: #151e38; color: #f0f2ff; border-color: #3d4973; }
    .card button { background: #202b4d; border-color: #3d4973; }
    .card button:hover, .card button:focus-visible { background: #2b3761; outline-color:#bbbaff; }
    .error { color: #ffadb8; }
  }
  @media (prefers-reduced-motion:no-preference) {
    .fresh { animation:mark-in .16s ease-out both; }
    .card { animation:card-in .17s ease-out both; }
    @keyframes mark-in { from { opacity:0; } }
    @keyframes card-in { from { opacity:0; transform:translateY(4px); } }
  }
`

export interface CardActions {
  apply: (value: string) => void
  dismiss: () => void
  close: () => void
  allowName?: () => Promise<string | undefined>
}

export class Overlay {
  readonly host = element('div')
  private readonly mirror = element('div', 'mirror')
  private readonly marks = element('div')
  private readonly card = element('section', 'card')
  private readonly drag = new PanelDrag(this.card)
  private readonly toneBadge = element('span', 'tone')
  private anchors = new Map<string, Box>()
  private lastMarks?: Mark[]
  private fallback?: Box

  constructor() {
    this.host.dataset.avidOverlay = ''
    const root = this.host.attachShadow({ mode: 'closed' })
    const style = element('style')
    style.textContent = css + panelDragStyles
    this.card.hidden = true
    this.card.setAttribute('aria-label', 'Avid suggestion')
    this.mirror.setAttribute('aria-hidden', 'true')
    this.toneBadge.hidden = true
    root.append(style, this.mirror, this.marks, this.card, this.toneBadge)
    document.documentElement.append(this.host)
  }

  clear() {
    this.toneBadge.hidden = true
    this.marks.replaceChildren()
    this.mirror.hidden = true
    this.mirror.replaceChildren()
    this.anchors.clear()
    this.lastMarks = undefined
    this.close()
  }

  tone(field: Editable, label: string | undefined) {
    this.toneBadge.hidden = !label
    if (!label) return
    const rect = field.getBoundingClientRect()
    this.toneBadge.textContent = `Tone: ${label}`
    this.toneBadge.style.top = `${Math.max(4, rect.top + 4)}px`
    this.toneBadge.style.left = `${Math.max(4, Math.min(window.innerWidth - 112, rect.right - 105))}px`
  }

  close() {
    this.fallback = undefined
    this.card.hidden = true
    this.drag.reset()
    this.card.replaceChildren()
  }

  get isOpen() { return !this.card.hidden }

  paint(field: Editable, view: Snapshot, found: Mark[], selected: string | null, open: (mark: Mark) => void) {
    const fresh = this.lastMarks !== found
    this.lastMarks = found
    const mirror = isFormField(field) && found.length > 0 ? this.mirrorText(field, view.text) : null
    if (!mirror) {
      this.mirror.hidden = true
      this.mirror.replaceChildren()
    }
    const clip = clippingBox(field)
    const children = document.createDocumentFragment()
    this.anchors.clear()

    for (const mark of found) {
      let range: Range | null
      if (mirror) {
        range = document.createRange()
        range.setStart(mirror, mark.start)
        range.setEnd(mirror, mark.end)
      } else {
        range = view.range(mark.start, mark.end)
      }
      if (!range) continue
      const inset = isFormField(field) ? field.scrollLeft : 0
      const scrollTop = isFormField(field) ? field.scrollTop : 0
      for (const box of underlineBoxes(range.getClientRects(), clip, inset, scrollTop, mark.start === mark.end)) {
        if (!this.anchors.has(mark.issue.id)) this.anchors.set(mark.issue.id, box)
        const button = element('button', 'mark ' + mark.issue.type + (fresh ? ' fresh' : ''))
        button.type = 'button'
        button.setAttribute('aria-label', labels[mark.issue.type] + ' suggestion: ' + mark.issue.message)
        button.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.right - box.left}px;height:${box.bottom - box.top}px`
        button.append(wave(box.right - box.left))
        button.addEventListener('mousedown', event => event.preventDefault())
        button.addEventListener('click', () => open(mark))
        children.append(button)
      }
    }
    this.marks.replaceChildren(children)
    if (selected && !this.card.hidden) this.positionCard(selected)
  }

  show(mark: Mark, actions: CardActions, fallback?: Box) {
    if (!this.anchors.has(mark.issue.id) && !fallback) return false
    this.fallback = fallback
    this.card.replaceChildren()
    this.card.className = 'card ' + mark.issue.type
    const header = element('div', 'heading')
    const badge = element('span', 'badge')
    badge.textContent = labels[mark.issue.type]
    const close = this.button('×', actions.close)
    close.className = 'close'
    close.setAttribute('aria-label', 'Close suggestion')
    header.append(badge, close)
    this.drag.attach(header)
    const message = element('p', 'message')
    message.textContent = mark.issue.message
    this.card.append(header, message)

    if (mark.issue.suggestions.length) {
      const options = element('div', 'actions')
      for (const value of mark.issue.suggestions.slice(0, 7)) {
        const fix = this.button(value || 'Delete text', () => actions.apply(value))
        fix.setAttribute('aria-label', value ? 'Apply ' + value : 'Apply deletion')
        options.append(fix)
      }
      this.card.append(options)
    }
    const secondary = element('div', 'actions')
    secondary.append(this.button('Dismiss', actions.dismiss))
    if (actions.allowName) {
      const allow = actions.allowName
      const button = this.button('Allow name', () => {
        button.disabled = true
        void allow().then(error => {
          if (!error || !button.isConnected) return
          button.disabled = false
          this.error(error)
          this.positionCard(mark.issue.id)
        })
      })
      secondary.append(button)
    }
    this.card.append(secondary)
    this.card.hidden = false
    this.positionCard(mark.issue.id)
    return true
  }

  error(message: string) {
    this.card.querySelector('.error')?.remove()
    const error = element('p', 'error')
    error.setAttribute('role', 'status')
    error.textContent = message
    this.card.append(error)
  }

  focusSuggestion() {
    const first = this.card.querySelector<HTMLButtonElement>('.actions button') ??
      this.card.querySelector<HTMLButtonElement>('.close')
    first?.focus({ preventScroll: true })
  }

  private button(label: string, action: () => void) {
    const button = element('button')
    button.type = 'button'
    button.textContent = label
    button.addEventListener('mousedown', event => event.preventDefault())
    button.addEventListener('click', action)
    return button
  }

  private positionCard(id: string) {
    if (this.drag.apply()) return
    const box = this.anchors.get(id) ?? this.fallback
    if (!box) return
    const height = this.card.offsetHeight
    const width = this.card.offsetWidth
    const y = box.bottom + 7 + height <= window.innerHeight - 10 ? box.bottom + 7 : box.top - height - 8
    this.card.style.left = Math.max(10, Math.min(box.left, window.innerWidth - width - 10)) + 'px'
    this.card.style.top = Math.max(10, Math.min(y, window.innerHeight - height - 10)) + 'px'
  }

  private mirrorText(field: FormField, value: string) {
    const rect = field.getBoundingClientRect()
    const style = getComputedStyle(field)
    const input = field instanceof HTMLInputElement
    this.mirror.hidden = false
    const borders = ['border-left-width', 'border-right-width', 'border-top-width', 'border-bottom-width']
      .map(name => Number.parseFloat(style.getPropertyValue(name)) || 0)
    const [leftBorder, rightBorder, topBorder, bottomBorder] = borders
    this.mirror.style.cssText = `left:${rect.left}px;top:${rect.top}px;width:${field.clientWidth + leftBorder + rightBorder}px;height:${field.clientHeight + topBorder + bottomBorder}px`
    for (const property of mirrorProperties) {
      this.mirror.style.setProperty(property, style.getPropertyValue(property))
    }
    const nowrap = input || field.wrap === 'off'
    this.mirror.style.whiteSpace = nowrap ? 'pre' : 'pre-wrap'
    this.mirror.style.overflowWrap = nowrap ? 'normal' : 'break-word'
    if (input) {
      const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)
      this.mirror.style.lineHeight = Math.max(1, field.clientHeight - padding) + 'px'
    }
    const text = document.createTextNode(value + '\u200b')
    this.mirror.replaceChildren(text)
    return text
  }
}
