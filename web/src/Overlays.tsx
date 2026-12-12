import type { Editor } from '@tiptap/core'
import { ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import type { RewriteMode } from './api'
import { issueLabels, modes } from './draft'
import type { Selection } from './draft'
import type { IssueRange } from './editor'
import { EmptyState, IssueMarker } from './assets/components'
import { MissingModelArtwork } from './assets/illustrations'
import { Spinner, toolbarIcons } from './assets/icons'
import { MotionBox, MotionSection } from './motion/components'
import { useMotionPrefs } from './motion/useMotionPrefs'

const rewriteIcons = {
  fix: toolbarIcons.Rewrite, shorten: toolbarIcons.Shorten, expand: toolbarIcons.Expand,
  formal: toolbarIcons.Formal, casual: toolbarIcons.Casual, friendly: toolbarIcons.Friendly, confident: toolbarIcons.Confident,
}

function useAnchor(editor: Editor, from: number, to: number) {
  const [coords, setCoords] = useState<{ top: number; left: number }>()
  useEffect(() => {
    const move = () => {
      try {
        const start = editor.view.coordsAtPos(from)
        const end = editor.view.coordsAtPos(to)
        const middle = start.top === end.top ? (start.left + end.right) / 2 : start.left
        setCoords({
          left: Math.max(12, Math.min(middle - 18, window.innerWidth - 332)),
          top: Math.max(12, Math.min(start.bottom + 10, window.innerHeight - 208)),
        })
      } catch {
        setCoords(undefined)
      }
    }
    move()
    window.addEventListener('scroll', move, true)
    window.addEventListener('resize', move)
    return () => {
      window.removeEventListener('scroll', move, true)
      window.removeEventListener('resize', move)
    }
  }, [editor, from, to])
  return coords
}

const keepSelection = (event: MouseEvent) => event.preventDefault()

export function IssuePopover({ editor, range, close, accept, dismiss, dictionary, dictionaryBusy }: {
  editor: Editor; range: IssueRange; close: () => void; accept: (text: string) => void;
  dismiss: () => void; dictionary: (asName: boolean) => void; dictionaryBusy: boolean
}) {
  const anchor = useAnchor(editor, range.from, range.to)
  const { issue, original } = range
  if (!anchor) return null
  return (
    <MotionSection preset="popup" className="floating issue-popover" style={anchor} aria-label={issueLabels[issue.type] + ' suggestion'}>
      <div className="popover-head">
        <span className={'issue-tag issue-' + issue.type}><IssueMarker type={issue.type} />{issueLabels[issue.type]}</span>
        <button className="icon-button bare" aria-label="Close suggestion" onClick={close}><toolbarIcons.Dismiss size={17} /></button>
      </div>
      <p>{issue.message}</p>
      {issue.suggestions.length > 0 && <div className="suggestion-options">
        {issue.suggestions.map((value, index) => (
          <button key={index} onMouseDown={keepSelection} onClick={() => accept(value)}
            aria-label={value ? 'Accept ' + value : 'Accept deletion'}>
            <toolbarIcons.Accept size={15} /> {value || 'Delete text'}
          </button>
        ))}
      </div>}
      <div className="popover-actions">
        <button onClick={dismiss}><toolbarIcons.Dismiss size={15} /> Dismiss</button>
        {issue.type === 'spelling' && /^\p{L}+(?:['’]\p{L}+)*$/u.test(original) && (
          <>
            <button disabled={dictionaryBusy} onClick={() => dictionary(false)}>
              <toolbarIcons.Dictionary size={15} /> Add to dictionary
            </button>
            {/\p{Lu}/u.test(original) && (
              <button disabled={dictionaryBusy} onClick={() => dictionary(true)} title="Allow this exact spelling and capitalization">
                Allow name
              </button>
            )}
          </>
        )}
      </div>
    </MotionSection>
  )
}

export function RewriteBar({ editor, selection, open, setOpen, start }: {
  editor: Editor; selection: Selection; open: boolean; setOpen: (value: boolean) => void;
  start: (mode: RewriteMode, label: string) => void
}) {
  const anchor = useAnchor(editor, selection.from, selection.to)
  if (!anchor) return null
  return <div className="floating rewrite-bar" style={anchor}>
    <button className="button primary rewrite-trigger" onMouseDown={keepSelection}
      aria-expanded={open} onClick={() => setOpen(!open)}>
      <toolbarIcons.Rewrite size={16} /> Rewrite <ChevronDown size={15} aria-hidden />
    </button>
    {open && <MotionBox preset="slideUp" className="rewrite-menu motion-menu-items" aria-label="Rewrite options">
      {modes.map(([mode, title]) => {
        const Icon = rewriteIcons[mode]
        return <button className="asset-inline" key={mode} onMouseDown={keepSelection}
          onClick={() => start(mode, title)}><Icon size={15} /> {title}</button>
      })}
    </MotionBox>}
  </div>
}

export interface RewriteResult {
  title: string
  mode: RewriteMode
  requested: 1 | 3
  variants: string[]
  complete: number[]
  failed: number
  loading: boolean
  error?: string
}

export function RewriteDialog({ result, source, close, apply, compare }: {
  result: RewriteResult; source: string; close: () => void; apply: (text: string) => void; compare: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [chosen, setChosen] = useState<number>()
  const choiceTimer = useRef(0)
  const preference = useMotionPrefs()
  useEffect(() => {
    dialog.current?.showModal()
    return () => window.clearTimeout(choiceTimer.current)
  }, [])
  const seen = new Set<string>()
  const choices = result.variants.flatMap((variant, index) => {
    const complete = result.complete.includes(index)
    const comparable = variant.trim().replace(/\s+/g, ' ')
    if (!variant || (!complete && !result.loading) || (complete && seen.has(comparable))) return []
    if (complete) seen.add(comparable)
    return [{ variant, complete, index }]
  })
  return <dialog ref={dialog} className="rewrite-dialog" aria-labelledby="rewrite-title"
    onCancel={event => { event.preventDefault(); close() }}>
    <header className="dialog-head"><div><toolbarIcons.Rewrite size={20} /><h2 id="rewrite-title">{result.title}</h2></div>
      <button className="icon-button bare" onClick={close} aria-label="Close rewrite"><toolbarIcons.Dismiss size={20} /></button></header>
    <div className="dialog-content">
      {result.loading && <p className="status-message" role="status"><Spinner size={15} /> Generating with local Ollama…</p>}
      {result.error && (/rewrites are disabled|model.+(?:missing|not found|not installed|pull)/i.test(result.error)
        ? <div role="alert"><EmptyState artwork={MissingModelArtwork} title="Local rewrite model unavailable" description={result.error} /></div>
        : <p className="inline-error" role="alert">{result.error}</p>)}
      {!result.loading && !result.error && result.failed > 0 && <p className="inline-error" role="status">
        Ollama could not finish {result.failed === 1 ? 'one version' : result.failed + ' versions'} after retrying.
      </p>}
      {!result.loading && result.complete.length > choices.length && <p className="status-message">
        Showing distinct rewrites. Ollama repeated some versions.
      </p>}
      {choices.map(({ variant, complete, index }, choice) => <MotionBox preset="slideUp" key={index} className="variant"
        data-rewrite-choice={chosen === undefined ? 'normal' : chosen === index ? 'chosen' : 'other'}
        transition={{ duration: preference === 'off' ? 0 : .2, delay: preference === 'full' ? Math.min(4, choice) * .06 : 0 }}>
        <p className={!complete && result.loading ? 'motion-stream' : undefined}>{variant}</p>
        <button className="button secondary" disabled={!complete || chosen !== undefined} onClick={() => {
          const accept = () => variant === source ? close() : apply(variant)
          if (preference !== 'full') { accept(); return }
          setChosen(index)
          choiceTimer.current = window.setTimeout(accept, 140)
        }}>
          <toolbarIcons.Accept size={15} /> {variant === source ? 'Keep original' : 'Use version ' + (choice + 1)}
        </button>
      </MotionBox>)}
      {!result.loading && result.requested === 1 && choices.some(choice => choice.complete) &&
        <button className="button secondary" onClick={compare}>Compare 3 versions</button>}
    </div>
  </dialog>
}
