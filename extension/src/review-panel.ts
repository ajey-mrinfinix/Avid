import type { Editable } from './editable'
import { PanelDrag, panelDragStyles } from './panel-drag'
import { labels } from './shared'
import type { Mark } from './overlay'

const css = `
  :host { all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important;
    width: 0 !important; height: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;
    --paper:#fff; --raised:#eef0fa; --ink:#171f37; --muted:#4f5977; --edge:#d5daf0;
    --accent:#4947cc; --on-accent:#fff; --success:#17694e; }
  @media (prefers-color-scheme: dark) {
    :host { --paper:#151e38; --raised:#202b4d; --ink:#f0f2ff; --muted:#bec7e4; --edge:#3d4973;
      --accent:#bbbaff; --on-accent:#151742; --success:#78dfb4; }
  }
  * { box-sizing:border-box; }
  [hidden] { display:none !important; }
  button { font:inherit; color:var(--ink); background:var(--raised); border:1px solid var(--edge); border-radius:8px;
    padding:6px 9px; cursor:pointer; overflow-wrap:anywhere; }
  button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  button:disabled { opacity:.55; cursor:default; }
  .accent, .launcher { background:var(--accent); border-color:var(--accent); color:var(--on-accent); font-weight:650; }
  .launcher, .panel, .notice { position:fixed; pointer-events:auto; font:14px/1.4 system-ui,sans-serif; }
  .launcher { z-index:1; padding:4px 8px; font-size:12px; box-shadow:0 3px 12px #14194236; }
  .panel, .notice { color:var(--ink); background:var(--paper); border:1px solid var(--edge); border-radius:13px;
    box-shadow:0 12px 32px #10173338; }
  .panel { z-index:3; right:12px; top:12px; width:min(330px, calc(100vw - 24px)); max-height:76dvh;
    display:flex; flex-direction:column; padding:12px; gap:8px; }
  header, .notice { display:flex; align-items:center; justify-content:space-between; gap:8px; }
  strong { font-weight:700; }
  p { margin:0; color:var(--muted); overflow-wrap:anywhere; }
  .subtle { font-size:12px; }
  .list { overflow:auto; overscroll-behavior:contain; min-height:0; display:grid; gap:7px; margin:0; padding:0; list-style:none; }
  li { min-width:0; border:1px solid var(--edge); border-radius:8px; padding:8px; }
  li p { margin:4px 0; }
  .sample { display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .type { color:var(--accent); font-size:12px; }
  .notice { z-index:4; left:6px; top:6px; max-width:calc(100vw - 12px); padding:8px 10px; }
  .notice strong { color:var(--success); }
  .notice svg { width:16px; height:16px; flex:none; stroke:var(--success); fill:none; stroke-width:2.3; }
  @media (prefers-reduced-motion:no-preference) {
    .panel { animation:enter .18s ease-out both; }
    .notice { animation:appear .17s ease-out both; }
    .notice path { stroke-dasharray:16; animation:check .22s ease-out both; }
    @keyframes enter { from { opacity:0; transform:translateX(12px); } }
    @keyframes appear { from { opacity:0; transform:translateY(5px); } }
    @keyframes check { from { stroke-dashoffset:16; } to { stroke-dashoffset:0; } }
  }
`

function control(label: string, action: () => void, className = '') {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.textContent = label
  button.addEventListener('mousedown', event => event.preventDefault())
  button.addEventListener('click', action)
  return button
}

type Review = {
  text: string
  marks: Mark[]
  eligible: number
  status: string
  apply: () => void
  open: (mark: Mark) => void
}

export class ReviewPanel {
  readonly host = document.createElement('div')
  private readonly launcher = control('Review', () => this.toggle(this.launcher.matches(':focus-visible')), 'launcher')
  private readonly panel = document.createElement('section')
  private readonly drag = new PanelDrag(this.panel)
  private readonly title = document.createElement('strong')
  private readonly apply = control('Accept all', () => this.data?.apply(), 'accent')
  private readonly status = document.createElement('p')
  private readonly list = document.createElement('ul')
  private readonly notice = document.createElement('div')
  private data?: Review
  private field?: Editable

  constructor(private readonly closed: () => void) {
    this.host.dataset.avidReview = ''
    const root = this.host.attachShadow({ mode: 'closed' })
    const style = document.createElement('style')
    style.textContent = css + panelDragStyles
    this.launcher.hidden = true
    this.launcher.setAttribute('aria-expanded', 'false')
    this.panel.className = 'panel'
    this.panel.hidden = true
    this.panel.setAttribute('aria-label', 'Avid field review')
    const header = document.createElement('header')
    const close = control('×', () => { this.close(close.matches(':focus-visible')); this.closed() })
    close.setAttribute('aria-label', 'Close field review')
    this.title.textContent = 'Field review'
    header.append(this.title, close)
    this.drag.attach(header)
    this.status.className = 'subtle'
    this.status.setAttribute('role', 'status')
    this.list.className = 'list'
    this.notice.className = 'notice'
    this.notice.hidden = true
    this.panel.append(header, this.apply, this.status, this.list)
    root.append(style, this.launcher, this.panel, this.notice)
    document.documentElement.append(this.host)
  }

  position(field: Editable) {
    this.field = field
    this.drag.apply()
    const rect = field.getBoundingClientRect()
    const onScreen = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth
    this.launcher.hidden = !onScreen
    this.launcher.style.left = `${Math.max(6, Math.min(rect.right - this.launcher.offsetWidth - 6, innerWidth - this.launcher.offsetWidth - 6))}px`
    const above = rect.top - this.launcher.offsetHeight - 4
    this.launcher.style.top = `${Math.max(6, Math.min(above >= 6 ? above : rect.bottom + 4, innerHeight - this.launcher.offsetHeight - 6))}px`
    if (!this.notice.hidden) {
      const anchor = this.launcher.getBoundingClientRect()
      const width = this.notice.offsetWidth
      const height = this.notice.offsetHeight
      const before = anchor.left - width - 6
      const left = onScreen ? (before >= 6 ? before : anchor.right - width) : innerWidth - width - 6
      const top = !onScreen ? 6 : before >= 6 ? anchor.top + (anchor.height - height) / 2 :
        anchor.top >= height + 12 ? anchor.top - height - 6 : anchor.bottom + 6
      this.notice.style.left = `${Math.max(6, Math.min(left, innerWidth - width - 6))}px`
      this.notice.style.top = `${Math.max(6, Math.min(top, innerHeight - height - 6))}px`
    }
  }

  close(returnFocus = false) {
    this.panel.hidden = true
    this.drag.reset()
    this.launcher.setAttribute('aria-expanded', 'false')
    if (returnFocus && !this.launcher.hidden) this.launcher.focus({ preventScroll: true })
  }

  get isOpen() { return !this.panel.hidden }

  hide() {
    this.close()
    this.launcher.hidden = true
    this.field = undefined
    this.clearNotice()
    this.data = undefined
    this.list.replaceChildren()
  }

  toggle(moveFocus = false) {
    if (this.launcher.hidden) return
    if (this.isOpen) { this.close(); this.closed(); return }
    this.panel.hidden = false
    this.launcher.setAttribute('aria-expanded', 'true')
    if (moveFocus) this.panel.querySelector('button')?.focus({ preventScroll: true })
  }

  update(data: Review) {
    this.data = data
    this.launcher.textContent = data.marks.length ? `Review · ${data.marks.length}` : 'Review'
    this.apply.disabled = data.eligible === 0
    this.apply.textContent = data.eligible ? `Accept all · ${data.eligible} ${data.eligible === 1 ? 'fix' : 'fixes'}` : 'Accept all'
    const remaining = data.marks.length - data.eligible
    this.status.textContent = data.status || (remaining
      ? `${remaining} ${remaining === 1 ? 'suggestion needs' : 'suggestions need'} individual review.`
      : 'Applies the first available fix for each suggestion.')
    const items = data.marks.map(mark => {
      const item = document.createElement('li')
      const type = document.createElement('span')
      type.className = 'type'
      type.textContent = labels[mark.issue.type]
      const sample = document.createElement('strong')
      sample.className = 'sample'
      sample.textContent = data.text.slice(mark.start, mark.end).trim() || 'Insertion'
      const description = document.createElement('p')
      description.textContent = mark.issue.message
      item.append(type, sample, description, control('View suggestion', () => this.data?.open(mark)))
      return item
    })
    const focus = (this.list.getRootNode() as ShadowRoot).activeElement
    if (focus && this.list.contains(focus)) this.panel.querySelector('button')?.focus({ preventScroll: true })
    const scroll = this.list.scrollTop
    this.list.replaceChildren(...items)
    this.list.scrollTop = scroll
  }

  feedback(message: string, undo?: () => void) {
    // Keep the drawing separate from the live text so assistive technology announces only the result.
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    svg.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(svg.namespaceURI!, 'path')
    path.setAttribute('d', 'M2.5 8l3.5 3.5 7.5-7.5')
    svg.append(path)
    const text = document.createElement('strong')
    text.setAttribute('role', 'status')
    text.textContent = message
    this.notice.replaceChildren(undo ? svg : document.createTextNode(''), text)
    if (undo) this.notice.append(control('Undo', undo))
    this.notice.hidden = false
    if (this.field) this.position(this.field)
  }

  clearNotice() {
    this.notice.hidden = true
    this.notice.replaceChildren()
  }
}
