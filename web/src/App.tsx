import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Bold, ChevronDown, Download, FileUp, HardDrive, Italic, List, ListOrdered, Moon, Sun, Underline } from 'lucide-react'
import { AnimatePresence } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, MouseEvent } from 'react'
import { addToDictionary, check, health, rewrite, tone } from './api'
import type { RewriteMode, Stats, Tone } from './api'
import { loadDraft, storageKey } from './draft'
import type { Draft, Selection } from './draft'
import { acceptAllSuggestions, AcceptedFlash, AvidIssues, WritingClipboard, WritingExtensions, issueKey, project,
  replaceText, restoreDocument, toDocument } from './editor'
import type { IssueRange } from './editor'
import { IssuePopover, RewriteBar, RewriteDialog } from './Overlays'
import type { RewriteResult } from './Overlays'
import { Review } from './Review'
import { BrandMark, BrandWordmark, toolbarIcons } from './assets/icons'
import { Spinner } from './assets/icons'
import { MotionToast } from './motion/components'
import { documentTypes, readDraftFile } from './documentImport'
import './writing.css'

export function App({ manageTheme = true }: { manageTheme?: boolean }) {
  const [initial] = useState(loadDraft)
  const [initialContent] = useState(() => restoreDocument(initial.text, initial.document))
  const [draft, setDraft] = useState(initial)
  const [issues, setIssues] = useState<IssueRange[]>([])
  const [issueId, setIssueId] = useState<string>()
  const [selection, setSelection] = useState<Selection | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [panel, setPanel] = useState<'review' | 'goals'>('review')
  const [stats, setStats] = useState<Stats | null>(null)
  const [currentTone, setTone] = useState<Tone | null>(null)
  const [backend, setBackend] = useState<'connecting' | 'starting' | 'ready' | 'degraded' | 'offline'>('connecting')
  const [checking, setChecking] = useState(false)
  const [deepText, setDeepText] = useState<string>()
  const [checkError, setCheckError] = useState('')
  const [notice, setNotice] = useState('')
  const [dropping, setDropping] = useState(false)
  const [importing, setImporting] = useState(false)
  const [hoveredIssue, highlight] = useState<string>()
  const [saved, setSaved] = useState(true)
  const [dictionaryBusy, setDictionaryBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [rewriteResult, setRewriteResult] = useState<RewriteResult | null>(null)
  const [history, setHistory] = useState({ undo: false, redo: false })
  const input = useRef<HTMLInputElement>(null)
  const importPending = useRef(false)
  const rewriteRequest = useRef<AbortController | null>(null)
  const rewriteTarget = useRef<{ selection: Selection; doc: PMNode } | null>(null)

  function change(update: Partial<Draft>) {
    setDraft(current => ({ ...current, ...update }))
  }

  const editor = useEditor({
    extensions: [...WritingExtensions, WritingClipboard, AvidIssues, AcceptedFlash],
    content: initialContent,
    editorProps: {
      attributes: { 'aria-label': 'Draft text', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'false' },
    },
    onUpdate: ({ editor: current }) => {
      setDeepText(undefined)
      change({ text: project(current.state.doc).text, document: current.getJSON() })
    },
    onTransaction: ({ editor: current, transaction }) => {
      setIssues(issueKey.getState(current.state)?.visible ?? [])
      if (transaction.docChanged) setHistory({ undo: current.can().undo(), redo: current.can().redo() })
      if (transaction.selectionSet || transaction.docChanged) {
        const { from, to, empty } = current.state.selection
        const projection = project(current.state.doc)
        const text = projection.text.slice(projection.index(from), projection.index(to))
        setSelection(!empty && text.trim() ? { from, to, text } : null)
        setMenuOpen(false)
      }
    },
  })
  const formatting = useEditorState({ editor, selector: ({ editor: current }) => ({
    bold: current?.isActive('bold') ?? false,
    italic: current?.isActive('italic') ?? false,
    underline: current?.isActive('underline') ?? false,
    bullets: current?.isActive('bulletList') ?? false,
    numbers: current?.isActive('orderedList') ?? false,
    heading: [1, 2, 3, 4, 5, 6].find(level => current?.isActive('heading', { level })) ?? 0,
  }) })

  useEffect(() => {
    if (manageTheme) document.documentElement.dataset.theme = draft.theme
  }, [draft.theme, manageTheme])

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft))
      setSaved(true)
    } catch {
      setSaved(false)
    }
  }, [draft])

  useEffect(() => {
    const controller = new AbortController()
    let inFlight = false
    let timer = 0
    const poll = async () => {
      if (inFlight || document.hidden) return
      window.clearTimeout(timer)
      inFlight = true
      let delay = 15_000
      try {
        const result = await health(controller.signal)
        if (!controller.signal.aborted) {
          if (result.status === 'starting') delay = 750
          setBackend(result.status === 'starting' ? 'starting' : result.status === 'ok' ? 'ready' : 'degraded')
        }
      } catch {
        if (!controller.signal.aborted) setBackend('offline')
      } finally {
        inFlight = false
        if (!controller.signal.aborted) timer = window.setTimeout(poll, delay)
      }
    }
    void poll()
    document.addEventListener('visibilitychange', poll)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [])

  const { text, language, goals } = draft
  const characters = [...text].length
  const canCheck = backend === 'ready' || (backend === 'degraded' && location.protocol !== 'avid:')
  const deep = deepText === text
  const rewriting = rewriteResult?.loading === true
  useEffect(() => {
    if (!editor) return
    if (!text.trim() || !canCheck || characters > 100_000) {
      editor.view.dispatch(editor.state.tr.setMeta(issueKey, { kind: 'replace', issues: [] }))
      setChecking(false)
      setStats(null)
      setCheckError(characters > 100_000 ? 'Avid checks documents of up to 100,000 characters.' : '')
      return
    }
    const controller = new AbortController()
    setChecking(true)
    setCheckError('')
    const timer = window.setTimeout(async () => {
      try {
        const result = await check(text, language, goals, controller.signal, deep)
        if (controller.signal.aborted || project(editor.state.doc).text !== text) return
        editor.view.dispatch(editor.state.tr.setMeta(issueKey, { kind: 'replace', issues: result.issues }))
        setStats(result.stats)
      } catch (error) {
        if (!controller.signal.aborted) setCheckError((error as Error).message)
      } finally {
        if (!controller.signal.aborted) setChecking(false)
      }
    }, deep ? 0 : 500)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [editor, text, characters, language, goals, canCheck, refresh, deep])

  useEffect(() => {
    setTone(null)
    if (!text.trim() || !canCheck || characters > 100_000 || rewriting) return
    let controller: AbortController | undefined
    let timer: number | undefined
    const schedule = () => {
      controller?.abort()
      window.clearTimeout(timer)
      if (document.hidden) return
      const pending = new AbortController()
      controller = pending
      timer = window.setTimeout(async () => {
        try {
          const result = await tone(text, pending.signal)
          if (!pending.signal.aborted) setTone(result.tones[0] ?? null)
        } catch { /* Tone can be disabled independently in Avid. */ }
      }, 2000)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      controller?.abort()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [text, characters, canCheck, rewriting])

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setIssueId(undefined); setMenuOpen(false) }
    }
    window.addEventListener('keydown', close)
    return () => { window.removeEventListener('keydown', close); rewriteRequest.current?.abort() }
  }, [])

  const active = issues.find(range => range.issue.id === issueId)

  function openIssue(range: IssueRange, scroll = false) {
    if (scroll && editor) {
      const location = editor.view.domAtPos(range.from)
      const element = location.node instanceof HTMLElement ? location.node : location.node.parentElement
      element?.scrollIntoView({ block: 'nearest' })
    }
    setIssueId(range.issue.id)
    setMenuOpen(false)
  }

  function editorClick(event: MouseEvent) {
    const marker = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-issue-id]') : null
    const range = issues.find(item => item.issue.id === marker?.dataset.issueId)
    if (range && editor?.state.selection.empty) openIssue(range)
    else setIssueId(undefined)
  }

  function dismiss(id: string) {
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(issueKey, { kind: 'dismiss', id }))
    setIssueId(undefined)
  }

  function acceptAll() {
    if (!editor || checking || checkError) return
    const count = acceptAllSuggestions(editor)
    if (!count) return
    setIssueId(undefined)
    setMenuOpen(false)
    setNotice(`Accepted ${count} ${count === 1 ? 'suggestion' : 'suggestions'}.`)
  }

  async function saveWord(range: IssueRange, asName: boolean) {
    setDictionaryBusy(true)
    try {
      await addToDictionary(range.original, asName)
      dismiss(range.issue.id)
      setRefresh(value => value + 1)
      setNotice(asName
        ? 'Allowed “' + range.original + '” with this spelling and capitalization.'
        : 'Added “' + range.original + '” to the local dictionary.')
    } catch (error) {
      setNotice((error as Error).message)
    } finally {
      setDictionaryBusy(false)
    }
  }

  function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    void importDraft(file)
  }

  async function importDraft(file?: File) {
    if (!file || !editor || importPending.current) return
    const before = editor.state.doc
    if (project(before).text.trim() && !window.confirm('Replace the current draft with ' + file.name + '?')) return
    importPending.current = true
    setImporting(true)
    try {
      const imported = await readDraftFile(file)
      if (editor.isDestroyed) return
      if (!editor.state.doc.eq(before)) {
        setNotice('The draft changed while the file was loading. Try importing it again.')
        return
      }
      editor.commands.setContent(imported.format === 'html' ? imported.content : toDocument(imported.content))
      editor.view.dispatch(editor.state.tr.setMeta(issueKey, { kind: 'reset' }))
      change({ title: file.name.replace(/\.[^.]+$/, '').slice(0, 120), text: project(editor.state.doc).text, document: editor.getJSON() })
      setIssueId(undefined)
      setNotice('Imported ' + file.name + '.')
    } catch (error) {
      const detail = error instanceof Error ? error.message : ''
      setNotice(/^(Choose|Save this Word|This PDF has no selectable text)/.test(detail) ? detail : 'Could not read this document. Check that the file opens and try again.')
    } finally {
      importPending.current = false
      if (!editor.isDestroyed) setImporting(false)
    }
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = (draft.title.trim().replace(/[\\/:*?"<>|]/g, '-') || 'Avid draft') + '.txt'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function closeRewrite() {
    rewriteRequest.current?.abort()
    rewriteRequest.current = null
    rewriteTarget.current = null
    setRewriteResult(null)
  }

  async function startRewrite(mode: RewriteMode, title: string, target: Selection, wholeDraft = false, requested: 1 | 3 = 1) {
    if (!editor) return
    const controller = new AbortController()
    rewriteRequest.current?.abort()
    rewriteRequest.current = controller
    rewriteTarget.current = { selection: target, doc: editor.state.doc }
    setIssueId(undefined)
    setMenuOpen(false)
    setRewriteResult({ title, mode, requested, variants: [], complete: [], failed: 0, loading: true })
    if (new TextEncoder().encode(target.text).length > 2800) {
      const error = wholeDraft
        ? 'This draft exceeds the 2,800-byte rewrite limit. Try Deep grammar check or fix one section at a time.'
        : 'Select a shorter passage to rewrite.'
      setRewriteResult({ title, mode, requested, variants: [], complete: [], failed: 0, loading: false, error })
      return
    }
    try {
      await rewrite(target.text, mode, requested, controller.signal, event => {
        if (controller.signal.aborted) return
        setRewriteResult(current => {
          if (!current) return current
          const variants = [...current.variants]
          const { index, kind } = event
          if (kind === 'reset' || kind === 'variant_error') {
            variants[index] = ''
          } else {
            variants[index] = kind === 'variant' ? event.text : (variants[index] ?? '') + event.text
          }
          return {
            ...current, variants,
            complete: kind === 'variant' ? [...current.complete, index] : current.complete,
            failed: current.failed + (kind === 'variant_error' ? 1 : 0),
          }
        })
      })
      if (!controller.signal.aborted) {
        setRewriteResult(current => current && ({ ...current, loading: false }))
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setRewriteResult(current => current && ({ ...current, loading: false, error: (error as Error).message }))
      }
    }
  }

  function fixDraft() {
    if (!editor) return
    const view = project(editor.state.doc)
    if (!view.text.trim()) return
    void startRewrite('fix', 'Fix whole draft', {
      from: view.position(0), to: view.position(view.text.length), text: view.text,
    }, true)
  }

  function applyRewrite(value: string) {
    const target = rewriteTarget.current
    if (editor && target && editor.state.doc.eq(target.doc)) {
      replaceText(editor, target.selection.from, target.selection.to, value)
      editor.commands.focus()
    } else {
      setNotice('The draft changed. Run the rewrite again with the current text.')
    }
    closeRewrite()
  }

  const words = text.match(/\p{L}+(?:['’]\p{L}+)*/gu)?.length ?? 0
  const onlineLabel = { ready: 'Local API online', degraded: 'Local API limited', offline: 'Local API offline',
    connecting: 'Connecting', starting: 'Starting engines…' }[backend]

  return (
    <>
      {manageTheme && <header className="topbar">
        <div className="top-inner">
          <div className="brand" role="img" aria-label="Avid"><span className="brand-mark"><BrandMark width={22} height={22} /></span>
            <BrandWordmark width={44} height={26} /></div>
          <div className="header-actions">
            <span className={'connection ' + backend} role="status"><span />{onlineLabel}</span>
            <button className="icon-button theme-toggle" aria-label={draft.theme === 'dark' ? 'Use light mode' : 'Use dark mode'}
              title={draft.theme === 'dark' ? 'Use light mode' : 'Use dark mode'} onClick={() => change({ theme: draft.theme === 'dark' ? 'light' : 'dark' })}>
              {draft.theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
          </div>
        </div>
      </header>}
      <main className="workspace" onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        setDropping(true)
      }} onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropping(false)
      }} onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault(); setDropping(false)
        void importDraft(event.dataTransfer.files[0])
      }} onKeyDown={event => {
        if (!event.ctrlKey || !canCheck) return
        if (event.key === 'Enter') { event.preventDefault(); setDeepText(text); setRefresh(value => value + 1) }
        if (event.shiftKey && event.key.toLowerCase() === 'r') {
          event.preventDefault()
          if (selection) void startRewrite('fix', 'Rewrite selection', selection)
          else fixDraft()
        }
      }}>
        {hoveredIssue && <style>{`.workspace [data-issue-id="${CSS.escape(hoveredIssue)}"] { background: var(--issue-bg, var(--raised)); animation: motion-pulse 650ms ease-out 1; }`}</style>}
        <div className="workspace-heading">
          <div className="workspace-title">
            <h1>Writing desk</h1>
            {!manageTheme && <span className={'connection ' + backend} role="status"><span />{onlineLabel}</span>}
          </div>
          <div className="file-actions">
            <input type="file" aria-label="Upload document" accept={documentTypes} ref={input} hidden onChange={importFile} />
            <button className="button secondary document-upload" data-guide-target="editor-import" title="Upload a TXT, Word (.docx), or PDF file"
              disabled={!editor || importing} onClick={() => input.current?.click()}>
              {importing ? <Spinner size={17} /> : <FileUp size={17} aria-hidden />}{importing ? 'Reading file…' : 'Upload file'}
            </button>
            <button className="button secondary" onClick={exportFile}><Download size={17} aria-hidden /> Export .txt</button>
            <button className="button primary" data-guide-target="editor-rewrite" disabled={!editor || !text.trim()} onClick={fixDraft}>
              <toolbarIcons.Rewrite size={17} /> Fix it
            </button>
          </div>
        </div>
        <div className="desk">
          <section className={`document-card${dropping ? ' motion-drop-active' : ''}`} aria-label="Document">
            <div className="document-tools">
              <div className="tool-buttons">
                <button className="icon-button bare" title="Undo" aria-label="Undo" disabled={!history.undo}
                  onClick={() => editor?.chain().focus().undo().run()}><toolbarIcons.Undo size={17} /></button>
                <button className="icon-button bare" title="Redo" aria-label="Redo" disabled={!history.redo}
                  onClick={() => editor?.chain().focus().redo().run()}><toolbarIcons.Redo size={17} /></button>
              </div>
              <div className="document-format" role="group" aria-label="Text formatting">
                <label className="document-style">
                  <select aria-label="Paragraph style" value={formatting?.heading ?? 0} disabled={!editor}
                    onChange={event => {
                      const level = Number(event.target.value) as 0 | 1 | 2 | 3 | 4 | 5 | 6
                      const chain = editor?.chain().focus()
                      if (level) chain?.setHeading({ level }).run()
                      else chain?.setParagraph().run()
                    }}>
                    <option value={0}>Body text</option>
                    {[1, 2, 3, 4, 5, 6].map(level => <option key={level} value={level}>Heading {level}</option>)}
                  </select>
                  <ChevronDown size={13} aria-hidden />
                </label>
                <button className="icon-button bare" aria-label="Bold" title="Bold" aria-pressed={formatting?.bold ?? false}
                  disabled={!editor} onClick={() => editor?.chain().focus().toggleBold().run()}><Bold size={16} aria-hidden /></button>
                <button className="icon-button bare" aria-label="Italic" title="Italic" aria-pressed={formatting?.italic ?? false}
                  disabled={!editor} onClick={() => editor?.chain().focus().toggleItalic().run()}><Italic size={16} aria-hidden /></button>
                <button className="icon-button bare" aria-label="Underline" title="Underline" aria-pressed={formatting?.underline ?? false}
                  disabled={!editor} onClick={() => editor?.chain().focus().toggleUnderline().run()}><Underline size={16} aria-hidden /></button>
                <button className="icon-button bare" aria-label="Bulleted list" title="Bulleted list" aria-pressed={formatting?.bullets ?? false}
                  disabled={!editor} onClick={() => editor?.chain().focus().toggleBulletList().run()}><List size={16} aria-hidden /></button>
                <button className="icon-button bare" aria-label="Numbered list" title="Numbered list" aria-pressed={formatting?.numbers ?? false}
                  disabled={!editor} onClick={() => editor?.chain().focus().toggleOrderedList().run()}><ListOrdered size={16} aria-hidden /></button>
              </div>
              <span className="save-state">{checking ? <span className="motion-check-dot" aria-hidden /> : <HardDrive size={15} aria-hidden />}
                {checking ? 'Checking…' : saved ? 'Saved locally' : 'Local save unavailable'}</span>
            </div>
            {checking && <div className="motion-check-line" aria-hidden />}
            <div className="paper" onClick={editorClick} onMouseOver={event => {
              const source = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-issue-id]') : null
              highlight(source?.dataset.issueId)
            }} onMouseLeave={() => highlight(undefined)}>
              <input className="draft-title" aria-label="Draft title" placeholder="Untitled draft"
                value={draft.title} maxLength={120} onChange={event => change({ title: event.target.value })} />
              <div className={!text ? 'editor-wrap is-empty' : 'editor-wrap'}><EditorContent editor={editor} /></div>
            </div>
            <footer className="document-foot">
              <span>{words.toLocaleString()} {words === 1 ? 'word' : 'words'}</span>
              <span>{characters.toLocaleString()} characters</span>
            </footer>
          </section>
          <Review panel={panel} setPanel={setPanel} draft={draft} change={change} stats={stats}
            currentTone={currentTone} checking={checking} deep={deep} checkError={checkError} canCheck={canCheck}
            deepCheck={() => { setDeepText(text); setRefresh(value => value + 1) }}
            acceptAll={acceptAll}
            offline={backend === 'offline'} issues={issues} activeId={issueId} openIssue={range => openIssue(range, true)} highlight={highlight} />
        </div>
        <MotionToast message={notice} close={() => setNotice('')} />
      </main>
      <AnimatePresence>{editor && active && <IssuePopover key={active.issue.id} editor={editor} range={active} dictionaryBusy={dictionaryBusy}
        close={() => setIssueId(undefined)} dismiss={() => dismiss(active.issue.id)}
        dictionary={asName => void saveWord(active, asName)}
        accept={value => {
          replaceText(editor, active.from, active.to, value, true)
          dismiss(active.issue.id)
          editor.commands.focus()
        }} />}</AnimatePresence>
      {editor && !active && selection && !rewriteResult && <RewriteBar editor={editor} selection={selection}
        open={menuOpen} setOpen={setMenuOpen} start={(mode, title) => void startRewrite(mode, title, selection)} />}
      {rewriteResult && <RewriteDialog result={rewriteResult}
        source={rewriteTarget.current?.selection.text ?? ''} close={closeRewrite} apply={applyRewrite}
        compare={() => {
          const target = rewriteTarget.current
          if (editor && target?.doc.eq(editor.state.doc)) {
            void startRewrite(rewriteResult.mode, rewriteResult.title, target.selection, false, 3)
          }
        }} />}
    </>
  )
}
