import type { Ref } from 'react'
import { BookOpenCheck, Puzzle, ShieldCheck, Volume2, VolumeX } from 'lucide-react'
import logo from '../assets/brand/favicon.svg?no-inline'
import geometry from '../assets/brand/geometry.json'
import type { IntroMode } from './introPlayer'
import { intro } from './introConfig'
import './intro.css'

// Temporary reveal layers use the existing nib outline. The completed tile is the original asset.
const outline = geometry.nib.slice(0, geometry.nib.indexOf('Zm.5') + 1)
const slit = 'M11.5 3v4.2a1.5 1.5 0 1 0 1 0V3h-1Z'
const checkStroke = 'M9.5 13.2 11.3 15 15 11.3'
const features = [
  [BookOpenCheck, 'Real-time grammar and style'],
  [Puzzle, 'Works in your browser and Word'],
  [ShieldCheck, '100% local. Your text never leaves your device.'],
] as const

export function IntroStage({ stageRef, mode, onSkip, soundOn, onSound }: {
  stageRef: Ref<HTMLDivElement>; mode: IntroMode; onSkip?: () => void; soundOn?: boolean; onSound?: () => void
}) {
  return <div ref={stageRef} className="cinema-scene" data-mode={mode}>
    <canvas className="cinema-ink" aria-hidden />
    <div className="cinema-brand">
      <div className="cinema-emblem">
        <div className="cinema-rays" aria-hidden />
        <div className="cinema-rings" aria-hidden><i /><i /></div>
        <img className="cinema-logo" src={logo} alt="Avid logo" draggable={false} />
        <svg className="cinema-assembly" viewBox="0 0 24 24" aria-hidden>
          <rect className="cinema-tile" x="1" y="1" width="22" height="22" rx="5.1" />
          <path className="cinema-trace" d={outline} pathLength={1} />
          <path className="cinema-lead" d={outline} pathLength={1} />
          <path className="cinema-fill" d={outline} />
          <path className="cinema-slit" d={slit} />
          <circle className="cinema-hole" cx="12" cy="8.62" r="1.5" />
          <path className="cinema-check" d={checkStroke} pathLength={1} />
          <path className="cinema-check-trail" d={checkStroke} pathLength={1} />
        </svg>
        <div className="cinema-shine" aria-hidden />
      </div>
      <div className="cinema-promise">
        <div className="cinema-name" aria-label="Avid">{[...'Avid'].map((letter, index) =>
          <span key={letter} aria-hidden style={{ opacity: `var(--cinema-letter${index}, 0)` }}>{letter}</span>)}</div>
        <ul>{features.map(([Icon, label], index) => <li key={label} style={{ opacity: `var(--cinema-feature${index}, 0)` }}>
          <Icon size={19} aria-hidden />{label}
        </li>)}</ul>
        <p className="cinema-tagline">Write better. Locally.</p>
      </div>
    </div>
    <div className="cinema-out" aria-hidden />
    <div className="cinema-progress" aria-hidden><i /></div>
    {onSkip && <button className="cinema-skip" type="button" onClick={event => {
      event.stopPropagation()
      onSkip()
    }}>{intro.controls.skipHint}</button>}
    {mode === 'full' && onSound && <button className="cinema-sound" type="button" onClick={event => {
      event.stopPropagation()
      onSound()
    }}>
      {soundOn ? <Volume2 size={16} aria-hidden /> : <VolumeX size={16} aria-hidden />}
      {soundOn ? 'Mute sound' : 'Enable sound'}
    </button>}
  </div>
}
