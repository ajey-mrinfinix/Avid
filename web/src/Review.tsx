import { AlignLeft, ChevronDown, ListChecks, SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { useRef } from 'react'
import { m } from 'framer-motion'
import type { Language, Stats, Tone } from './api'
import { issueLabels, languages } from './draft'
import type { Draft } from './draft'
import { plainText, type IssueRange } from './editor'
import { EmptyState, IssueMarker, ToneBadge } from './assets/components'
import { NoIssuesArtwork, OfflineArtwork } from './assets/illustrations'
import { Spinner, statusIcons, toolbarIcons } from './assets/icons'
import { AnimatedNumber, DrawCheck, Gauge, useListMotion } from './motion/components'
import { useMotionPrefs } from './motion/useMotionPrefs'
import { easing } from './motion/tokens'

function SelectField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>
    <span className="select-wrap">{children}<ChevronDown size={15} aria-hidden /></span>
  </label>
}

function GoalSettings({ draft, change }: { draft: Draft; change: (data: Partial<Draft>) => void }) {
  return (
    <div className="goal-settings">
      <h2>Writing goals</h2>
      <SelectField label="Language">
        <select value={draft.language} onChange={event => change({ language: event.target.value as Language })}>
          {languages.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </SelectField>
      {([
        ['audience', 'Audience', ['general', 'knowledgeable', 'expert']],
        ['formality', 'Formality', ['neutral', 'informal', 'formal']],
        ['domain', 'Domain', ['general', 'academic', 'business', 'creative', 'technical']],
      ] as const).map(([field, label, options]) => (
        <SelectField label={label} key={field}>
          <select value={draft.goals[field]} onChange={event => change({ goals: { ...draft.goals, [field]: event.target.value } })}>
            {options.map(option => <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>)}
          </select>
        </SelectField>
      ))}
    </div>
  )
}

function Readability({ stats, currentTone }: { stats: Stats | null; currentTone: Tone | null }) {
  const metrics = [
    ['Reading ease', stats?.flesch_reading_ease ?? undefined, 1],
    ['Grade level', stats?.flesch_kincaid_grade ?? undefined, 1],
    ['Avg. sentence', stats?.average_sentence_length ?? undefined, 1, ' words'],
    ['Reading time', stats ? Math.round(stats.reading_time_minutes * 60) : undefined, 0, ' sec'],
  ] as const
  return (
    <section className="readability" aria-label="Readability">
      <div className="section-heading"><h2>Readability</h2>{stats?.flesch_reading_ease != null
        ? <Gauge label="Reading ease gauge" value={stats.flesch_reading_ease / 100} size={25} /> : <AlignLeft size={17} aria-hidden />}</div>
      <div className="stat-grid">
        {metrics.map(([label, value, decimals, unit]) => <div className="metric" key={label}>
          <span>{label}</span><strong><AnimatedNumber value={value} decimals={decimals} />{value !== undefined && unit && <small>{unit}</small>}</strong>
        </div>)}
      </div>
      <div className="tone-row">
        <span><toolbarIcons.Rewrite size={16} /> Tone</span>
        {currentTone
          ? <span className="motion-tone" key={currentTone.label}><ToneBadge tone={currentTone.label} confidence={currentTone.confidence} /></span>
          : <span className="quiet">—</span>}
      </div>
    </section>
  )
}

interface ReviewProps {
  panel: 'review' | 'goals'
  setPanel: (panel: 'review' | 'goals') => void
  draft: Draft
  change: (draft: Partial<Draft>) => void
  stats: Stats | null
  currentTone: Tone | null
  checking: boolean
  deep: boolean
  deepCheck: () => void
  acceptAll: () => void
  checkError: string
  canCheck: boolean
  offline: boolean
  issues: IssueRange[]
  activeId?: string
  openIssue: (issue: IssueRange) => void
  highlight: (id?: string) => void
}

export function Review(props: ReviewProps) {
  const {
    panel, setPanel, draft, change, stats, currentTone, checking, deep, deepCheck, acceptAll, checkError,
    canCheck, offline, issues, activeId, openIssue, highlight,
  } = props
  const motion = useMotionPrefs()
  const list = useRef<HTMLUListElement>(null)
  useListMotion(list, panel)
  const hasReplacements = issues.some(({ issue, original }) =>
    issue.suggestions[0] !== undefined && plainText(issue.suggestions[0]) !== original)
  return <aside className="review-panel" aria-label="Writing review" data-guide-target="editor-review" tabIndex={-1}>
    <div className="panel-tabs" aria-label="Review sections">
      <button aria-pressed={panel === 'review'} onClick={() => setPanel('review')}><ListChecks size={18} aria-hidden /> Review
        {panel === 'review' && motion === 'full' && <m.span className="motion-panel-indicator" layoutId="review-tab" transition={easing.spring} />}</button>
      <button aria-pressed={panel === 'goals'} onClick={() => setPanel('goals')}><SlidersHorizontal size={17} aria-hidden /> Goals
        {panel === 'goals' && motion === 'full' && <m.span className="motion-panel-indicator" layoutId="review-tab" transition={easing.spring} />}</button>
    </div>
    {panel === 'goals' ? <GoalSettings draft={draft} change={change} /> : <>
      <Readability stats={stats} currentTone={currentTone} />
      <section className="suggestions" aria-label="Suggestions">
        <div className="section-heading">
          <h2>Suggestions</h2>
          <span className="issue-count motion-count" key={issues.length} aria-label={issues.length + ' suggestions'}>{issues.length}</span>
        </div>
        <button className="button primary deep-check" disabled={checking || !!checkError || !hasReplacements} onClick={acceptAll}>
          <toolbarIcons.Accept size={15} /> Accept all
        </button>
        {canCheck && draft.text.trim() && [...draft.text].length <= 100_000 && (
          <button className="button secondary deep-check" disabled={checking} onClick={deepCheck}>
            <toolbarIcons.Rewrite size={15} /> Deep grammar check
          </button>
        )}
        {checking && <div className="status-message" role="status"><Spinner size={15} />
          {deep ? 'Running local grammar model…' : 'Checking draft…'}
        </div>}
        {deep && !checking && !checkError && <p className="status-message" role="status">
          <statusIcons.Success size={15} /> Deep check complete
        </p>}
        {checkError && <p className="inline-error" role="alert">{checkError}</p>}
        {offline && <EmptyState artwork={OfflineArtwork} title="Local proofreading is offline" description="Start the Avid backend to review this draft." />}
        {canCheck && !checking && !checkError && issues.length === 0 && (
          <><EmptyState artwork={NoIssuesArtwork}
            title={draft.text.trim() ? 'No suggestions for this draft.' : 'Write or import a draft to get suggestions.'} />
            {draft.text.trim() && <figure className="motion-all-clear"><DrawCheck /></figure>}</>
        )}
        <ul className="issue-list" ref={list}>{issues.map(range => (
          <li key={range.issue.id}>
            <button className={'issue-card' + (range.issue.id === activeId ? ' active' : '')} data-issue-id={range.issue.id}
              onPointerEnter={() => highlight(range.issue.id)} onPointerLeave={() => highlight()} onClick={() => openIssue(range)}>
              <span className={'issue-tag issue-' + range.issue.type}><IssueMarker type={range.issue.type} />{issueLabels[range.issue.type]}</span>
              <span className="issue-sample">{range.original || 'Insertion'}</span>
              <span className="issue-description">{range.issue.message}</span>
            </button>
          </li>
        ))}</ul>
      </section>
    </>}
  </aside>
}
