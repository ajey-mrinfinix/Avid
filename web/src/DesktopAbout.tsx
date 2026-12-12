import { BookOpen, Compass, Download, FileCheck2, Github, Keyboard, Play, ShieldCheck } from 'lucide-react'
import { BrandMark } from './assets/icons'
import { profiles } from './DesktopSettings'
import type { Profile } from './DesktopSettings'

export type ProjectLink = 'source' | 'releases' | 'issues'

export function DesktopAbout({ version, profile, intro, guide, open }: {
  version: string; profile: Profile; intro?: () => void; guide: () => void; open: (link: ProjectLink) => void
}) {
  const profileName = profiles.find(([name]) => name === profile)?.[1]
  return <main className="desktop-page about-page">
    <section className="desktop-card about-hero" data-guide-target="about-version" tabIndex={-1}>
      <div className="desktop-mark" aria-hidden><BrandMark width={32} height={32} /></div>
      <div>
        <h1>About Avid</h1>
        <p>Writing assistance that runs on your Windows device.</p>
        <p className="about-version">Version {version} · {profileName} profile</p>
      </div>
      <div className="desktop-actions">
        <button type="button" disabled={!intro} onClick={intro}><Play size={15} aria-hidden /> Watch intro again</button>
        <button type="button" onClick={guide}><Compass size={15} aria-hidden /> Replay About guide</button>
      </div>
    </section>
    <div className="about-grid">
      <section className="desktop-card">
        <h2><FileCheck2 size={18} aria-hidden /> What Avid does</h2>
        <p>Proofread, revise, and format your writing in the editor. Connect the Chromium extension or Word add-in to use the same local writing engines.</p>
        <p>Light covers proofreading and style. Balanced adds deep grammar and tone. Full adds local AI rewrites.</p>
      </section>
      <section className="desktop-card">
        <h2><ShieldCheck size={18} aria-hidden /> Local by design</h2>
        <p>Draft checks and rewrites run on your device. The custom dictionary, models, and app settings stay in local storage. Setup downloads approved components. Update checks are opt-in.</p>
      </section>
      <section className="desktop-card" data-guide-target="about-help" tabIndex={-1}>
        <h2><BookOpen size={18} aria-hidden /> Project and help</h2>
        <div className="desktop-actions">
          <button type="button" onClick={() => open('source')}><Github size={15} aria-hidden /> Source on GitHub</button>
          <button type="button" onClick={() => open('releases')}><Download size={15} aria-hidden /> Releases and updates</button>
          <button type="button" onClick={() => open('issues')}>Report a problem</button>
        </div>
        <p>Use Help → Open section guide to revisit any guide.</p>
      </section>
      <section className="desktop-card">
        <h2><Keyboard size={18} aria-hidden /> Editor shortcuts</h2>
        <dl className="about-shortcuts">
          <div><dt>Deep grammar check</dt><dd><kbd>Ctrl+Enter</kbd></dd></div>
          <div><dt>Rewrite selected text</dt><dd><kbd>Ctrl+Shift+R</kbd></dd></div>
          <div><dt>Undo</dt><dd><kbd>Ctrl+Z</kbd></dd></div>
        </dl>
      </section>
    </div>
    <section className="desktop-card">
      <h2>Built with</h2>
      <p>LanguageTool, SymSpell, spaCy, T5, DistilBERT, and Ollama support the local writing engines. The desktop interface uses Electron and React.</p>
      {import.meta.env.VITE_AVID_INTRO_SOUNDTRACK === '/audio/three-note-bloom.wav' &&
        <p>Intro music <cite>Three-Note Bloom</cite>, generated with Suno.</p>}
    </section>
  </main>
}
