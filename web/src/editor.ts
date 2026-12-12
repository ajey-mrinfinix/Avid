import { Extension, getSchema } from '@tiptap/core'
import type { Editor, JSONContent } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment, Slice } from '@tiptap/pm/model'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import type { Mapping } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { TextAlign } from '@tiptap/extension-text-align'
import { TextStyleKit } from '@tiptap/extension-text-style'
import type { Issue } from './api'
import { sanitizeDocumentHtml } from './documentImport'

export const plainText = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\0/g, '')

export function toDocument(text: string): JSONContent {
  return {
    type: 'doc',
    content: plainText(text).split('\n').map(line => ({
      type: 'paragraph',
      content: line ? [{ type: 'text', text: line }] : [],
    })),
  }
}

export function project(doc: PMNode) {
  const paragraphs: { start: number; pos: number; length: number; text: string }[] = []
  let offset = 0
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const text = node.textBetween(0, node.content.size, '\n', '\n')
    paragraphs.push({ start: offset, pos: pos + 1, length: text.length, text })
    offset += text.length + 1
    return false
  })
  const text = paragraphs.map(paragraph => paragraph.text).join('\n')
  return {
    text,
    position(index: number): number {
      for (const block of paragraphs) {
        const relative = index - block.start
        if (relative <= block.length) return block.pos + Math.max(0, relative)
      }
      const last = paragraphs.at(-1)
      return last ? last.pos + last.length : 0
    },
    index(position: number): number {
      for (const block of paragraphs) {
        const relative = position - block.pos
        if (relative <= block.length) return block.start + Math.max(0, relative)
      }
      return text.length
    },
  }
}

function replaceInTransaction(tr: Transaction, from: number, to: number, text: string) {
  const lines = plainText(text).split('\n')
  if (lines.length === 1) return tr.insertText(lines[0], from, to)
  const { schema } = tr.doc.type
  const paragraphs = lines.map(line => schema.nodes.paragraph.create(null, line ? schema.text(line) : null))
  return tr.replaceRange(from, to, new Slice(Fragment.fromArray(paragraphs), 1, 1))
}

export function replaceText(editor: Editor, from: number, to: number, text: string, flash = false) {
  const tr = replaceInTransaction(editor.state.tr, from, to, text)
  if (flash) markAccepted(tr, [[from, to]])
  editor.view.dispatch(tr.scrollIntoView())
}

export const WritingClipboard = Extension.create({
  name: 'writingClipboard',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [new Plugin({
      props: {
        transformPastedHTML: sanitizeDocumentHtml,
        handlePaste(view, event, slice) {
          if (!event.clipboardData?.types.includes('text/plain') ||
            (event.clipboardData.types.includes('text/html') && slice.content.size)) return false
          const { from, to } = view.state.selection
          replaceText(editor, from, to, event.clipboardData.getData('text/plain'))
          return true
        },
        handleDrop: () => true,
      },
    })]
  },
})

export const WritingExtensions = [
  StarterKit.configure({ link: { openOnClick: false, autolink: false, linkOnPaste: false } }),
  TextStyleKit,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit,
]

export function restoreDocument(text: string, stored?: JSONContent): JSONContent {
  if (stored) {
    try {
      const document = getSchema(WritingExtensions).nodeFromJSON(stored)
      document.check()
      if (document.type.name === 'doc' && project(document).text === text) return stored
    } catch { /* Older or malformed rich drafts still have a plain-text copy. */ }
  }
  return toDocument(text)
}

export interface IssueRange {
  issue: Issue
  from: number
  to: number
  original: string
}

interface IssueState {
  visible: IssueRange[]
  dismissed: IssueRange[]
  decorations: DecorationSet
}

type IssueAction =
  | { kind: 'replace'; issues: Issue[] }
  | { kind: 'dismiss'; id: string }
  | { kind: 'reset' }

export const issueKey = new PluginKey<IssueState>('avidIssues')
type Position = [number, number]
const acceptedKey = new PluginKey<DecorationSet>('avidAccepted')

function markAccepted(tr: Transaction, replaced: Position[]) {
  const ranges = replaced.map(([from, to]): Position => [tr.mapping.map(from, -1), tr.mapping.map(to, 1)])
  tr.setMeta(acceptedKey, ranges)
}

export const AcceptedFlash = Extension.create({
  name: 'acceptedFlash',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: acceptedKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, previous) {
          const ranges = tr.getMeta(acceptedKey) as Position[] | undefined
          if (!ranges) return previous.map(tr.mapping, tr.doc)
          return DecorationSet.create(tr.doc, ranges.filter(([from, to]) => to > from)
            .map(([from, to]) => Decoration.inline(from, to, { class: 'motion-accepted' })))
        },
      },
      props: { decorations: state => acceptedKey.getState(state) ?? null },
      view() {
        let timer = 0
        return {
          update(view, previous) {
            const flash = acceptedKey.getState(view.state)
            if (!flash || flash === acceptedKey.getState(previous) || !flash.find().length || timer) return
            timer = window.setTimeout(() => {
              timer = 0
              view.dispatch(view.state.tr.setMeta(acceptedKey, []))
            }, 610)
          },
          destroy() { window.clearTimeout(timer) },
        }
      },
    })]
  },
})

export function acceptAllSuggestions(editor: Editor): number {
  const { doc, tr } = editor.state
  const ranges = [...(issueKey.getState(editor.state)?.visible ?? [])]
    .sort((first, second) => second.from - first.from || second.to - first.to)
  const view = project(doc)
  const accepted: Position[] = []
  let count = 0
  let nextStart = Infinity
  let lastInsertion = -1
  for (const range of ranges) {
    const { from, to, original, issue } = range
    const suggestion = issue.suggestions[0]
    if (suggestion === undefined || plainText(suggestion) === original || to > nextStart ||
        (from === to && from === lastInsertion) || view.text.slice(view.index(from), view.index(to)) !== original) continue
    replaceInTransaction(tr, from, to, suggestion)
    accepted.push([from, to])
    nextStart = from
    if (from === to) lastInsertion = from
    count++
  }
  if (tr.docChanged) { markAccepted(tr, accepted); editor.view.dispatch(closeHistory(tr)) }
  return count
}

function issueRanges(doc: PMNode, issues: Issue[]): IssueRange[] {
  const view = project(doc)
  const utf16 = [0]
  for (const char of view.text) utf16.push(utf16[utf16.length - 1] + char.length)
  return issues.flatMap(issue => {
    const start = utf16[issue.start]
    const end = utf16[issue.end]
    if (start === undefined || end === undefined || end < start) return []
    return [{ issue, from: view.position(start), to: view.position(end), original: view.text.slice(start, end) }]
  })
}

function remap(ranges: IssueRange[], mapping: Mapping, view: ReturnType<typeof project>): IssueRange[] {
  return ranges.flatMap(range => {
    const start = mapping.mapResult(range.from, 1)
    if (range.from === range.to) {
      return start.deleted ? [] : [{ ...range, from: start.pos, to: start.pos }]
    }
    const end = mapping.mapResult(range.to, -1)
    if (start.pos >= end.pos || view.text.slice(view.index(start.pos), view.index(end.pos)) !== range.original) {
      return []
    }
    return [{ ...range, from: start.pos, to: end.pos }]
  })
}

function matches(first: IssueRange, second: IssueRange) {
  return first.issue.rule_id === second.issue.rule_id && first.from === second.from && first.to === second.to
}

function decorations(doc: PMNode, ranges: IssueRange[], fresh: Set<string>) {
  return DecorationSet.create(doc, ranges.map(({ from, to, issue }) => {
    const className = 'issue-marker issue-' + issue.type + (fresh.has(issue.id) ? ' motion-issue-fresh' : '')
    if (from === to) {
      return Decoration.widget(from, () => {
        const mark = document.createElement('span')
        mark.className = className + ' insertion-marker'
        mark.dataset.issueId = issue.id
        mark.setAttribute('contenteditable', 'false')
        mark.setAttribute('aria-hidden', 'true')
        return mark
      }, { key: issue.id, side: 1 })
    }
    return Decoration.inline(from, to, { class: className, 'data-issue-id': issue.id })
  }))
}

export const AvidIssues = Extension.create({
  name: 'avidIssues',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: issueKey,
      state: {
        init: (): IssueState => ({ visible: [], dismissed: [], decorations: DecorationSet.empty }),
        apply(tr, previous): IssueState {
          const action: IssueAction | undefined = tr.getMeta(issueKey)
          if (!action && !tr.docChanged) return previous
          if (action?.kind === 'reset') return { visible: [], dismissed: [], decorations: DecorationSet.empty }

          let { visible, dismissed } = previous
          const fresh = new Set<string>()
          if (tr.docChanged) {
            const view = project(tr.doc)
            visible = remap(visible, tr.mapping, view)
            dismissed = remap(dismissed, tr.mapping, view)
          }
          if (action?.kind === 'replace') {
            const old = new Set(visible.map(range => `${range.issue.rule_id}|${range.issue.type}|${range.from}|${range.to}`))
            visible = issueRanges(tr.doc, action.issues).filter(range =>
              !dismissed.some(other => matches(range, other)),
            )
            for (const range of visible) {
              if (!old.has(`${range.issue.rule_id}|${range.issue.type}|${range.from}|${range.to}`)) fresh.add(range.issue.id)
            }
          } else if (action?.kind === 'dismiss') {
            const target = visible.find(range => range.issue.id === action.id)
            if (target) dismissed = [...dismissed, target]
            visible = visible.filter(range => range.issue.id !== action.id)
          }
          return { visible, dismissed, decorations: decorations(tr.doc, visible, fresh) }
        },
      },
      props: { decorations: state => issueKey.getState(state)?.decorations ?? null },
    })]
  },
})
