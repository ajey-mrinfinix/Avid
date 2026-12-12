import { useEffect, useRef, useState } from 'react'
import { ArrowDownRight, ArrowLeft, ArrowRight, Compass, X } from 'lucide-react'
import { navigationIcons } from './assets/icons'
import './guide.css'

export type GuideSection = keyof typeof navigationIcons | 'Setup'

const guides: Record<GuideSection, readonly { name: string; text: string; target: string }[]> = {
  Setup: [
    { name: 'Check your device', text: 'Review free space and hardware. If space is limited, put the models on another drive.', target: 'setup-device' },
    { name: 'Choose a profile', text: 'Start with Light for proofreading. You can add grammar, tone, and rewrite models later.', target: 'setup-profile' },
    { name: 'Install on your device', text: 'Approve the download to start. Avid verifies each component and runs a local writing check.', target: 'setup-install' },
  ],
  Editor: [
    { name: 'Open a document', text: 'Upload TXT, DOCX, or a PDF with selectable text. You can also drop the file into the editor.', target: 'editor-import' },
    { name: 'Review suggestions', text: 'Click an underline to inspect a change, or work through the Review panel. Accept all applies eligible replacements.', target: 'editor-review' },
    { name: 'Rewrite your text', text: 'Use Fix it for the whole draft, or select a passage to rewrite just that part. Rewrites use the Full profile.', target: 'editor-rewrite' },
  ],
  Dashboard: [
    { name: 'Read the diagnostics', text: 'Check memory usage and see how long the most recent proofreading request took.', target: 'dashboard-metrics' },
    { name: 'Manage local services', text: 'See which engines are ready. Restart an individual engine here if it stops responding.', target: 'dashboard-services' },
    { name: 'Read the service log', text: 'Select an engine to view its recent startup and troubleshooting messages.', target: 'dashboard-log' },
  ],
  Dictionary: [
    { name: 'Choose a list', text: 'Use Words for custom vocabulary or Exact names for names with a specific spelling and capitalization.', target: 'dictionary-lists' },
    { name: 'Add an entry', text: 'Enter a word or name. The next writing check will use your custom list.', target: 'dictionary-form' },
  ],
  Extensions: [
    { name: 'Pair your browser', text: 'Start with Install extension, then use Pair extension and enter the code in the browser popup.', target: 'extensions-browser' },
    { name: 'Prepare Word', text: 'Follow the Microsoft Word card to prepare the local add-in and open its installation instructions.', target: 'extensions-word' },
    { name: 'Choose where Avid runs', text: 'Manage proofreading by site or client. Autofill presets are managed in Extensions as well.', target: 'extensions-sites' },
  ],
  Settings: [
    { name: 'Personalize the app', text: 'Set the theme, animation level, and later-launch splash.', target: 'settings-appearance' },
    { name: 'Manage models', text: 'Switch profiles and choose how quickly idle models release memory.', target: 'settings-resource' },
    { name: 'Choose update behavior', text: 'Turn on update checks to see new versions from GitHub Releases.', target: 'settings-updates' },
  ],
  About: [
    { name: 'See your version', text: 'Find the Avid version and replay the intro or any section guide.', target: 'about-version' },
    { name: 'Find help and releases', text: 'Open release notes, report a problem, or look up keyboard shortcuts.', target: 'about-help' },
  ],
}

export function DesktopGuide({ section, replay }: { section: GuideSection; replay: number }) {
  const key = 'avid.guide.v1.' + section
  const [step, setStep] = useState<number | null>(() => localStorage.getItem(key) ? null : 0)
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const focusTarget = useRef(false)
  const previousReplay = useRef(0)
  const steps = guides[section]
  const item = step === null ? null : steps[step]

  useEffect(() => {
    if (!replay || previousReplay.current === replay) return
    previousReplay.current = replay
    setStep(0)
  }, [replay])

  useEffect(() => {
    if (!target) return
    target.classList.add('avid-guide-target')
    if (focusTarget.current) {
      focusTarget.current = false
      target.scrollIntoView({ block: 'center', behavior: 'instant' })
      if (target.matches('button, a, input, select, [tabindex]')) target.focus({ preventScroll: true })
    }
    return () => target.classList.remove('avid-guide-target')
  }, [target])

  if (!item || step === null) return null
  const advance = (next: number) => { setTarget(null); setStep(next) }
  const finish = () => { localStorage.setItem(key, 'seen'); setTarget(null); setStep(null) }
  function reveal() {
    const element = document.querySelector<HTMLElement>(`[data-guide-target="${item!.target}"]`)
    if (!element) return
    if (element === target) element.scrollIntoView({ block: 'center', behavior: 'instant' })
    else { focusTarget.current = true; setTarget(element) }
  }
  return <aside className="avid-guide" aria-label={`${section} guide`} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); finish() }
  }}>
    <div className="avid-guide-label"><Compass size={19} aria-hidden /> <strong>{section} guide</strong><span>{step + 1} of {steps.length}</span></div>
    <div className="avid-guide-copy" aria-live="polite"><strong>{item.name}</strong><p>{item.text}</p></div>
    <div className="avid-guide-actions">
      <button type="button" onClick={reveal}><ArrowDownRight size={15} aria-hidden /> Show me</button>
      {step > 0 && <button type="button" onClick={() => advance(step - 1)} aria-label="Previous step"><ArrowLeft size={15} aria-hidden /></button>}
      {step === steps.length - 1 ? <button type="button" onClick={finish}>Done</button>
        : <button type="button" onClick={() => advance(step + 1)}>Next <ArrowRight size={15} aria-hidden /></button>}
      <button type="button" onClick={finish} aria-label="Dismiss guide"><X size={17} aria-hidden /></button>
    </div>
  </aside>
}
