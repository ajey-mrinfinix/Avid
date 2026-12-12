import { autofillInputEvents, installAutofill } from './autofill-content'
import { applyBatch, applyEdit, canBatchEdit, findEditor, isFormField, minimizeEdit, snapshot, utf16Boundaries } from './editable'
import type { Edit, Editable, Snapshot } from './editable'
import { Overlay } from './overlay'
import type { Mark } from './overlay'
import { SelectionRewrite } from './selection-rewrite'
import { ReviewPanel } from './review-panel'
import { excluded, getSettings, siteEnabled, siteOf } from './shared'
import type { CheckReply, Message, NameReply, Settings } from './shared'

const DELAY = 500
const MAX_TEXT = 100_000
const NAME = /^\p{L}+(?:['’]\p{L}+)*$/u

function availableFixes(field: Editable, view: Snapshot, marks: Mark[]) {
  const candidates = marks.flatMap(({ issue, start, end }) => {
    const original = view.text.slice(start, end)
    // Respect protected ranges before narrowing a change to one formatted run.
    if (!isFormField(field) && !view.range(start, end)) return []
    for (const replacement of issue.suggestions) {
      if (original === replacement) continue
      const edit = { start, end, replacement }
      const narrowed = canBatchEdit(field, view, edit) ? edit : minimizeEdit(view.text, edit)
      if (canBatchEdit(field, view, narrowed)) return [narrowed]
    }
    return []
  }).sort((a, b) => a.start - b.start || a.end - b.end)
  const edits: Edit[] = []
  for (const edit of candidates) {
    const previous = edits.at(-1)
    const duplicateInsertion = previous && previous.start === previous.end && edit.start === edit.end && previous.start === edit.start
    if ((!previous || previous.end <= edit.start) && !duplicateInsertion) edits.push(edit)
  }
  return edits
}

function install() {
  const site = siteOf(location.href)
  if (!site || excluded(location.href)) return
  let topSite: string | null = null
  try {
    if (window.top && window.top !== window) {
      if (excluded(window.top.location.href)) return
      topSite = siteOf(window.top.location.href)
    }
  } catch { /* Cross-origin frames use the service worker's tab URL. */ }

  let options: Settings | undefined
  let field: Editable | null = null
  let overlay: Overlay | undefined
  let selectionRewrite: SelectionRewrite | undefined
  let fieldReview: ReviewPanel | undefined
  let marks: Mark[] = []
  let selected: string | null = null
  let tone: string | undefined
  let verifiedText = ''
  let dismissed = new Set<string>()
  let dismissedText = ''
  let sequence = 0
  let timer = 0
  let animation = 0
  let checking = false
  let composing = false
  let editingBatch = false
  let underlines = true

  const mutations = new MutationObserver(() => {
    if (!field) return
    if (!field.isConnected || snapshot(field).text !== verifiedText) schedule()
    else layout()
  })
  const resize = new ResizeObserver(layout)

  function enabled() {
    return !!options?.enabled && siteEnabled(options, site!) && (!topSite || siteEnabled(options, topSite))
  }

  function panelOpen() {
    return Boolean(overlay?.isOpen || selectionRewrite?.isOpen || fieldReview?.isOpen)
  }

  function followFocus() {
    const active = document.activeElement
    if (active === overlay?.host || active === selectionRewrite?.host || active === fieldReview?.host) return
    const target = findEditor(active)
    if (target || !panelOpen() || !field?.isConnected) focus(target)
  }

  function awake(target: Editable) {
    const active = document.activeElement
    return target.isConnected &&
      (active === target || target.contains(active) || active === overlay?.host || active === selectionRewrite?.host ||
        active === fieldReview?.host || (target === field && panelOpen()))
  }

  async function send<T>(message: Message): Promise<T | undefined> {
    try {
      return await chrome.runtime.sendMessage(message) as T
    } catch {
      return undefined
    }
  }

  function invalidate() {
    ++sequence
    window.clearTimeout(timer)
    if (checking) {
      checking = false
      void send({ kind: 'cancel' })
    }
    marks = []
    tone = undefined
    selected = null
    verifiedText = ''
    overlay?.clear()
  }

  function schedule(onDemand = false) {
    invalidate()
    if (selectionRewrite) selectionRewrite.update(field && enabled() && awake(field) && options?.policy?.preferences.browser.rewrite !== false ? field : null)
    if (!field || !enabled() || !awake(field)) { fieldReview?.hide(); return }
    fieldReview ??= new ReviewPanel(followFocus)
    const manual = !onDemand && options?.policy?.preferences.browser.auto_check === false
    renderReview(manual ? 'Press Ctrl+Enter to check this field.' : 'Checking this field…')
    if (composing || manual) return
    const target = field
    const generation = sequence
    timer = window.setTimeout(() => void review(target, generation), DELAY)
  }

  async function review(target: Editable, generation: number) {
    if (ticketChanged(target, generation)) return
    const { text } = snapshot(target)
    if (!text.trim()) { renderReview('Write something to check this field.'); return }
    const boundaries = utf16Boundaries(text)
    if (boundaries.length - 1 > MAX_TEXT) { renderReview('This field is too long to check.'); return }
    if (dismissedText !== text) {
      dismissed = new Set()
      dismissedText = text
    }
    checking = true
    const reply = await send<CheckReply>({ kind: 'check', text })
    if (ticketChanged(target, generation)) return
    checking = false
    if (!reply?.ok) { renderReview(reply?.message ?? 'Avid could not check this field.'); return }
    if (snapshot(target).text !== text) return

    marks = reply.issues.flatMap(issue => {
      const start = boundaries[issue.start]
      const end = boundaries[issue.end]
      if (start === undefined || end === undefined || start > end || dismissed.has(issue.id)) return []
      return [{ issue, start, end }]
    })
    verifiedText = text
    tone = reply.tone
    underlines = reply.underlines !== false
    renderReview(marks.length ? '' : 'No suggestions for this field.')
    if (!marks.length && !tone) return
    overlay ??= new Overlay()
    repaint()
  }

  function ticketChanged(target: Editable, generation: number) {
    return generation !== sequence || field !== target || !enabled() || !awake(target)
  }

  function repaint() {
    if ((!marks.length && !tone) || !field || !overlay || animation) return
    animation = requestAnimationFrame(() => {
      animation = 0
      if (!field || !overlay || !awake(field) || (!marks.length && !tone)) return
      const view = snapshot(field)
      if (view.text !== verifiedText) {
        schedule()
        return
      }
      overlay.paint(field, view, underlines ? marks : [], selected, open)
      overlay.tone(field, tone)
    })
  }

  function layout() {
    repaint()
    selectionRewrite?.reposition()
    if (field) fieldReview?.position(field)
  }

  function renderReview(status: string) {
    if (!field || !fieldReview) return
    const target = field
    const view = marks.length ? snapshot(target) : undefined
    const current = view?.text === verifiedText ? marks : []
    const fixes = view ? availableFixes(target, view, current) : []
    fieldReview.update({ text: view?.text ?? '', marks: current, eligible: fixes.length, status,
      apply: () => { if (view) acceptAll(target, view, fixes) }, open: mark => open(mark, true) })
    fieldReview.position(target)
  }

  function acceptAll(target: Editable, view: Snapshot, fixes: Edit[]) {
    if (target !== field || !enabled() || view.text !== verifiedText || snapshot(target).text !== view.text) { schedule(); return }
    editingBatch = true
    let result: ReturnType<typeof applyBatch>
    try { result = applyBatch(target, view, fixes) } finally { editingBatch = false }
    if (!result.undo.length) { fieldReview?.feedback('This editor could not apply the fixes.'); return }
    const count = result.applied
    schedule(true)
    const skipped = fixes.length - count
    const resultMessage = `${count} ${count === 1 ? 'fix' : 'fixes'} applied`
    fieldReview?.feedback(skipped ? `${resultMessage}. ${skipped} could not be applied in this field.` : resultMessage, () => {
      if (target !== field || !enabled() || snapshot(target).text !== result.expected) {
        fieldReview?.feedback('The field changed. Use the editor’s Undo to review recent edits.')
        return
      }
      editingBatch = true
      try {
        applyBatch(target, snapshot(target), result.undo)
        fieldReview?.feedback(snapshot(target).text === view.text ? 'Changes undone' : 'This editor could not undo every fix.')
      } finally { editingBatch = false }
      schedule(true)
    })
  }

  function refreshSelection() {
    if (!field || !enabled() || composing || !awake(field) || options?.policy?.preferences.browser.rewrite === false) {
      selectionRewrite?.reset()
      return
    }
    selectionRewrite ??= new SelectionRewrite(schedule, followFocus)
    selectionRewrite.update(field)
  }

  function close() {
    selected = null
    overlay?.close()
  }

  function open(mark: Mark, fromReview = false) {
    if (!field || !enabled() || !awake(field)) return
    const target = field
    const view = snapshot(target)
    if (view.text !== verifiedText) { schedule(); return }
    selectionRewrite?.reset()
    const original = view.text.slice(mark.start, mark.end)
    const allowName = mark.issue.type === 'spelling' && NAME.test(original) && /\p{Lu}/u.test(original)
    overlay ??= new Overlay()
    const moveFocus = fromReview && document.activeElement === fieldReview?.host
    fieldReview?.close()
    if (overlay.show(mark, {
      close() { close(); followFocus() },
      dismiss() {
        dismissed.add(mark.issue.id)
        marks = marks.filter(item => item.issue.id !== mark.issue.id)
        if (!marks.length) overlay?.clear()
        renderReview(marks.length ? '' : 'No suggestions for this field.')
        close()
        followFocus()
        repaint()
      },
      apply(value) {
        if (field !== target || !enabled() || snapshot(target).text !== view.text) { schedule(); return }
        const live = snapshot(target)
        fieldReview?.clearNotice()
        if (applyEdit(target, live, mark.start, mark.end, value)) schedule()
        else overlay?.error('This field could not apply the replacement.')
      },
      allowName: allowName ? async () => {
        if (field !== target || !enabled() || snapshot(target).text !== view.text) {
          return 'The field changed. Open the newest suggestion.'
        }
        const reply = await send<NameReply>({ kind: 'allow-name', word: original })
        if (!reply?.ok) return reply?.message ?? 'Avid could not save this name.'
        if (field === target) schedule()
        return undefined
      } : undefined,
    }, fromReview ? target.getBoundingClientRect() : undefined)) {
      selected = mark.issue.id
      if (moveFocus) overlay.focusSuggestion()
    }
  }

  function focus(target: Editable | null) {
    if (target === field) return
    mutations.disconnect()
    resize.disconnect()
    selectionRewrite?.reset()
    if (target && enabled()) fieldReview?.clearNotice()
    else fieldReview?.hide()
    field = target
    composing = false
    if (target) {
      resize.observe(target)
      if (!isFormField(target)) mutations.observe(target, { childList: true, subtree: true, characterData: true })
    }
    schedule()
  }

  document.addEventListener('focusin', followFocus, true)
  document.addEventListener('focusout', () => {
    queueMicrotask(followFocus)
  }, true)
  document.addEventListener('input', event => {
    const target = findEditor(event.target)
    if (!target) return
    if (autofillInputEvents.has(event)) {
      if (field === target) focus(null)
      return
    }
    if (field !== target) focus(target)
    if (!editingBatch && !(event instanceof InputEvent && event.isComposing)) {
      fieldReview?.clearNotice()
      schedule()
    }
  }, true)
  document.addEventListener('compositionstart', () => {
    composing = true
    invalidate()
    renderReview('Finish composing to check this field.')
    selectionRewrite?.reset()
  }, true)
  document.addEventListener('compositionend', () => {
    composing = false
    schedule()
  }, true)
  document.addEventListener('keydown', event => {
    if (!event.isComposing && !composing && field && enabled() && event.altKey && event.shiftKey && event.code === 'KeyA') {
      event.preventDefault()
      fieldReview?.toggle(true)
    }
    if (!event.isComposing && !composing && event.ctrlKey && event.key === 'Enter' && field && options?.policy?.preferences.browser.auto_check === false) schedule(true)
    if (event.key === 'Escape') {
      const active = document.activeElement
      const restore = active === overlay?.host || active === selectionRewrite?.host || active === fieldReview?.host
      close()
      selectionRewrite?.reset()
      fieldReview?.close()
      if (restore) field?.focus({ preventScroll: true })
      else followFocus()
    }
  }, true)
  document.addEventListener('selectionchange', refreshSelection)
  document.addEventListener('select', refreshSelection, true)
  document.addEventListener('pointerup', event => {
    if (event.target !== selectionRewrite?.host && event.target !== overlay?.host && event.target !== fieldReview?.host) refreshSelection()
  }, true)
  window.addEventListener('scroll', layout, { capture: true, passive: true })
  window.addEventListener('resize', layout, { passive: true })
  window.visualViewport?.addEventListener('scroll', layout, { passive: true })
  window.visualViewport?.addEventListener('resize', layout, { passive: true })
  window.addEventListener('blur', () => { if (!panelOpen()) focus(null) })
  window.addEventListener('focus', followFocus)
  window.addEventListener('pagehide', () => focus(null))
  window.addEventListener('pageshow', () => focus(findEditor(document.activeElement)))

  async function reloadOptions() {
    try {
      options = await getSettings()
      const previous = field
      followFocus()
      if (field === previous) schedule()
    } catch {
      invalidate()
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ('enabled' in changes || 'blocked' in changes || 'language' in changes || 'policy' in changes)) {
      selectionRewrite?.reset()
      void reloadOptions()
    }
  })
  void reloadOptions()
}

install()
installAutofill()
