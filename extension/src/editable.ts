export type FormField = HTMLInputElement | HTMLTextAreaElement
export type Editable = FormField | HTMLElement
export interface Point { node: Node; offset: number }
interface Piece {
  start: number
  end: number
  text?: Text
  before: Point
  after: Point
  protected?: boolean
}

export interface Snapshot {
  text: string
  range(start: number, end: number): Range | null
  offset(node: Node, offset: number): number
}

export type Edit = { start: number; end: number; replacement: string }

export function minimizeEdit(text: string, edit: Edit): Edit {
  const original = [...text.slice(edit.start, edit.end)]
  const replacement = [...edit.replacement]
  let first = 0
  let start = edit.start
  let end = edit.end
  while (first < original.length && original[first] === replacement[first]) start += original[first++].length
  let last = original.length
  let replacementEnd = replacement.length
  while (last > first && replacementEnd > first && original[last - 1] === replacement[replacementEnd - 1]) {
    end -= original[--last].length
    replacementEnd--
  }
  return { start, end, replacement: replacement.slice(first, replacementEnd).join('') }
}

const PRIVATE_AUTOCOMPLETE = /(?:^|\s)(?:username|email|current-password|new-password|one-time-code|cc-[\w-]+|transaction-[\w-]+)(?=\s|$)/i
const PRIVATE_FIELD = /password|passcode|security.?code|card.?number|cvc|cvv|one.?time.?code|api.?key|access.?token/i
const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DIV', 'DL', 'DT', 'DD', 'FIGURE',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'MAIN', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'TR', 'UL'])

export function isFormField(field: Editable): field is FormField {
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
}

function privateField(field: HTMLElement): boolean {
  return PRIVATE_AUTOCOMPLETE.test(field.getAttribute('autocomplete') ?? '') ||
    PRIVATE_FIELD.test([field.id, field.getAttribute('name'), field.getAttribute('aria-label')].join(' ')) ||
    ['numeric', 'decimal', 'tel'].includes(field.inputMode)
}

export function findEditor(target: EventTarget | null): Editable | null {
  if (!(target instanceof HTMLElement)) return null
  if (target.closest('[data-avid-ignore], [inert], [aria-hidden="true"]')) return null
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    if (target instanceof HTMLInputElement && target.type !== 'text') return null
    if (target.readOnly || target.disabled || target.getAttribute('aria-readonly') === 'true' ||
      privateField(target)) return null
    return target
  }
  if (!target.isContentEditable) return null
  let root = target
  while (root.parentElement?.isContentEditable) root = root.parentElement
  return root.getAttribute('aria-readonly') === 'true' || root.getAttribute('aria-disabled') === 'true' ||
    privateField(root) ? null : root
}

function edge(node: Node, after: boolean): Point {
  const parent = node.parentNode!
  const index = Array.prototype.indexOf.call(parent.childNodes, node) as number
  return { node: parent, offset: index + Number(after) }
}

export function snapshot(field: Editable): Snapshot {
  if (isFormField(field)) return { text: field.value, range: () => null, offset: () => 0 }

  let text = ''
  const pieces: Piece[] = []
  let afterBlock: Point | null = null
  const gmail = field.ownerDocument.location?.hostname === 'mail.google.com'

  function add(value: string, before: Point, after: Point, node?: Text, protectedContent = false) {
    if (!value) return
    pieces.push({ start: text.length, end: text.length + value.length, before, after,
      text: node, protected: protectedContent })
    text += value
  }

  function blockBoundary(point: Point) {
    if (afterBlock && text && !text.endsWith('\n')) add('\n', afterBlock, point)
    afterBlock = null
  }

  function visit(node: Node) {
    if (node instanceof Text) {
      if (!node.data) return
      const before = { node, offset: 0 }
      blockBoundary(before)
      add(node.data, before, { node, offset: node.length }, node)
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.hidden || node.getAttribute('aria-hidden') === 'true' || node.matches('script,style,template,[data-avid-ignore]')) return
    if (node.getAttribute('contenteditable') === 'false' || node.matches('img,video,iframe,svg') ||
      (gmail && node.matches('.gmail_quote,.gmail_signature,[data-smartmail="gmail_signature"]'))) {
      blockBoundary(edge(node, false))
      add('\n', edge(node, false), edge(node, true), undefined, true)
      return
    }

    const block = BLOCK_TAGS.has(node.tagName)
    const before = edge(node, false)
    if (block && !afterBlock) afterBlock = before
    if (node.tagName === 'BR') {
      afterBlock = null
      add('\n', before, edge(node, true))
    } else {
      for (const child of node.childNodes) visit(child)
    }
    if (block) afterBlock = edge(node, true)
  }

  for (const child of field.childNodes) visit(child)

  function pointAt(index: number, end: boolean): Point | null {
    for (const piece of pieces) {
      if (index < piece.end || (end && index === piece.end)) {
        if (piece.text) return { node: piece.text, offset: index - piece.start }
        return index === piece.end ? piece.after : piece.before
      }
    }
    return index === text.length ? pieces.at(-1)?.after ?? { node: field, offset: 0 } : null
  }

  return {
    text,
    offset(node, position) {
      const cursor = document.createRange()
      cursor.setStart(node, position)
      cursor.collapse(true)
      for (const piece of pieces) {
        if (piece.text === node) return piece.start + position
        if (cursor.comparePoint(piece.before.node, piece.before.offset) >= 0) return piece.start
      }
      return text.length
    },
    range(start, end) {
      if (pieces.some(piece => piece.protected && start < piece.end && end > piece.start)) return null
      const before = pointAt(start, false)
      const after = start === end ? before : pointAt(end, true)
      if (!before || !after) return null
      const range = document.createRange()
      range.setStart(before.node, before.offset)
      range.setEnd(after.node, after.offset)
      return range
    },
  }
}

export function selectedText(field: Editable) {
  const view = snapshot(field)
  let start: number
  let end: number
  if (isFormField(field)) {
    start = field.selectionStart ?? 0
    end = field.selectionEnd ?? 0
  } else {
    const selection = field.ownerDocument.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null
    const range = selection.getRangeAt(0)
    if (!field.contains(range.startContainer) || !field.contains(range.endContainer)) return null
    start = view.offset(range.startContainer, range.startOffset)
    end = view.offset(range.endContainer, range.endOffset)
  }
  const original = view.text.slice(start, end)
  const text = original.trim()
  if (!text) return null
  start += original.length - original.trimStart().length
  end = start + text.length
  if (!isFormField(field) && !view.range(start, end)) return null
  return { text, start, end, documentText: view.text }
}

export function utf16Boundaries(text: string) {
  const offsets = [0]
  for (const value of text) offsets.push(offsets[offsets.length - 1] + value.length)
  return offsets
}

export function applyEdit(
  field: Editable, view: Snapshot, start: number, end: number, replacement: string,
): boolean {
  if (!field.isConnected || start < 0 || start > end || end > view.text.length || (start === end && !replacement)) return false
  if (isFormField(field) ? field.disabled || field.readOnly : !field.isContentEditable) return false
  if (isFormField(field) && field instanceof HTMLInputElement && /[\r\n]/.test(replacement)) return false
  const range = isFormField(field) ? null : view.range(start, end)
  const selection = field.ownerDocument.getSelection()
  field.focus({ preventScroll: true })
  if (field.ownerDocument.activeElement !== field && !field.contains(field.ownerDocument.activeElement)) return false
  if (isFormField(field)) {
    field.setSelectionRange(start, end)
  } else {
    if (!range || !selection) return false
    selection.removeAllRanges()
    selection.addRange(range)
  }

  // Chromium's editing command preserves the site's native input and undo history.
  if (field.ownerDocument.execCommand(replacement ? 'insertText' : 'delete', false, replacement)) return true
  if (!isFormField(field) || field.value !== view.text) return false
  const inputType = replacement ? 'insertReplacementText' : 'deleteContentBackward'
  if (!field.dispatchEvent(new InputEvent('beforeinput', {
    bubbles: true, cancelable: true, composed: true, inputType, data: replacement,
  }))) return false
  field.setRangeText(replacement, start, end, 'end')
  field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType, data: replacement }))
  return true
}

export function canBatchEdit(field: Editable, view: Snapshot, edit: Edit) {
  if (isFormField(field)) return !(field instanceof HTMLInputElement && /[\r\n]/.test(edit.replacement))
  const range = view.range(edit.start, edit.end)
  return !!range && range.startContainer === range.endContainer && range.startContainer instanceof Text &&
    !/[\r\n]/.test(edit.replacement)
}

// Apply rich-text changes inside their original text nodes so links and formatting survive.
// Form controls can replace the entire affected span in one native undo operation.
export function applyBatch(field: Editable, before: Snapshot, edits: Edit[]) {
  const undo: Edit[] = []
  let expected = before.text
  if (snapshot(field).text !== expected || !edits.length) return { undo, expected, applied: 0 }
  if (isFormField(field)) {
    const start = edits[0].start
    const end = edits[edits.length - 1].end
    const original = expected.slice(start, end)
    let replacement = original
    for (const edit of [...edits].reverse()) {
      replacement = replacement.slice(0, edit.start - start) + edit.replacement + replacement.slice(edit.end - start)
    }
    const next = expected.slice(0, start) + replacement + expected.slice(end)
    if (applyEdit(field, before, start, end, replacement) && snapshot(field).text === next) {
      return { undo: [{ start, end: start + replacement.length, replacement: original }], expected: next, applied: edits.length }
    }
    return { undo, expected, applied: 0 }
  }
  for (const edit of [...edits].reverse()) {
    const view = snapshot(field)
    if (view.text !== expected) break
    if (!canBatchEdit(field, view, edit)) continue
    const { start, end, replacement } = edit
    const next = expected.slice(0, start) + replacement + expected.slice(end)
    applyEdit(field, view, start, end, replacement)
    const actual = snapshot(field).text
    if (actual === expected) continue
    if (actual !== next) break
    const delta = replacement.length - (end - start)
    for (const inverse of undo) { inverse.start += delta; inverse.end += delta }
    undo.unshift({ start, end: start + replacement.length, replacement: expected.slice(start, end) })
    expected = next
  }
  return { undo, expected, applied: undo.length }
}
