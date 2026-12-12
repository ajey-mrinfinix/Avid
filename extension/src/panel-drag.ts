export const panelDragStyles = `
  .avid-drag-handle { position:relative; padding-inline-start:16px; cursor:grab; touch-action:none; user-select:none; }
  .avid-drag-handle::before { content:''; position:absolute; left:0; width:9px; height:14px; opacity:.5;
    background:radial-gradient(circle, currentColor 1px, transparent 1.4px) 0 0 / 4px 4px; }
  .avid-drag-handle:active { cursor:grabbing; }
  .avid-panel-moved { animation:none; }
`

export class PanelDrag {
  private position?: { left: number; top: number }

  constructor(private readonly panel: HTMLElement) {}

  attach(handle: HTMLElement) {
    handle.classList.add('avid-drag-handle')
    handle.title = 'Drag to move'
    let drag: { id: number; x: number; y: number; left: number; top: number } | undefined

    handle.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 ||
        (event.target instanceof Element && event.target.closest('button'))) return
      const { left, top } = this.panel.getBoundingClientRect()
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left, top }
      handle.setPointerCapture(event.pointerId)
      event.preventDefault()
    })
    handle.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return
      const x = event.clientX - drag.x
      const y = event.clientY - drag.y
      if (!this.position && Math.hypot(x, y) < 4) return
      this.position = { left: drag.left + x, top: drag.top + y }
      this.apply()
    })
    handle.addEventListener('lostpointercapture', event => {
      if (drag?.id === event.pointerId) drag = undefined
    })
  }

  apply() {
    if (!this.position || this.panel.hidden) return false
    const margin = 8
    const left = Math.max(margin, Math.min(this.position.left, innerWidth - this.panel.offsetWidth - margin))
    const top = Math.max(margin, Math.min(this.position.top, innerHeight - this.panel.offsetHeight - margin))
    this.panel.classList.add('avid-panel-moved')
    this.panel.style.right = 'auto'
    this.panel.style.left = `${left}px`
    this.panel.style.top = `${top}px`
    return true
  }

  reset() {
    this.position = undefined
    this.panel.classList.remove('avid-panel-moved')
    for (const property of ['left', 'top', 'right']) this.panel.style.removeProperty(property)
  }
}
