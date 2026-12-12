import { m, useAnimate } from 'framer-motion'
import { useRef, useState } from 'react'
import { AllSetArtwork, NoIssuesArtwork } from '../assets/illustrations'
import { Spinner } from '../assets/icons'
import { AnimatedNumber, DrawCheck, Gauge, MeterFill, MotionBox, MotionRoot, MotionToast, Skeleton, useListMotion } from './components'
import { duration, easing } from './tokens'
import { useMotionPrefs } from './useMotionPrefs'
import type { AnimationSetting } from './useMotionPrefs'
import { variants } from './variants'

function Gallery({ replay, theme }: { replay: number; theme: 'light' | 'dark' }) {
  const [scope, animate] = useAnimate()
  const preference = useMotionPrefs()
  const [rows, setRows] = useState(['spelling', 'grammar'])
  const list = useRef<HTMLUListElement>(null)
  const [message, setMessage] = useState('')
  const [value, setValue] = useState(40)
  useListMotion(list)
  return <section className="asset-palette" data-theme={theme}>
    <h2>{theme === 'light' ? 'Light' : 'Dark'} theme</h2>
    <h3>Transitions</h3>
    <div key={replay}>{Object.keys(variants).map(preset => <MotionBox key={preset} preset={preset as keyof typeof variants}>{preset}</MotionBox>)}</div>
    <div ref={scope}><m.span className="asset-inline" data-demo-nib>Motion timeline</m.span></div>
    <button onClick={() => {
      if (preference === 'off') return
      void animate([['[data-demo-nib]', preference === 'full' ? { opacity: [0, 1], x: [12, 0] } : { opacity: [0, 1] }, { duration: .2 }],
        ['[data-demo-nib]', { opacity: [.6, 1] }, { duration: .12 }]])
    }}>Run sequence</button>
    <h3>Proofreading</h3>
    <div key={replay + '-editor'}>
      <span className="issue-marker issue-spelling motion-issue-fresh">Teh</span>{' '}
      <span className="motion-accepted">The</span>{' '}<strong className="issue-count motion-count">2</strong>
      <p className="motion-stream">Streaming local rewrite</p><span className="tone-badge motion-tone">Friendly</span>
    </div>
    <ul ref={list}>{rows.map(row => <li key={row}>{row}</li>)}</ul>
    <button onClick={() => setRows(rows.length > 1 ? ['spelling'] : ['spelling', 'grammar'])}>Toggle issue row</button>
    <h3>Progress and status</h3>
    <div className="asset-inline"><Gauge label="Gauge sample" value={value / 100} /><AnimatedNumber value={value} />
      <DrawCheck /><Spinner size={18} /><span className="motion-check-dot" /><span className="motion-count">Ready</span></div>
    <MeterFill fraction={value / 100} /><button onClick={() => setValue(value === 40 ? 85 : 40)}>Change value</button>
    <Skeleton />
    <h3>Controls and feedback</h3>
    <div className="desktop-actions"><label><input className="motion-switch" type="checkbox" /> Toggle</label>
      <button className="motion-button motion-tooltip-target" data-tooltip="Tooltip after 400 ms" onClick={() => setMessage('Copied.')}>Copy</button>
      <span className="motion-latency" data-slow={value > 60}>{value} ms</span></div>
    <div key={replay + '-states'} className="asset-inline">
      <AllSetArtwork width={110} /><NoIssuesArtwork width={110} /><span className="motion-shake">Error</span>
      <span className="motion-pair-digit">6</span><span className="motion-heartbeat"><span />●</span>
    </div>
    <MotionToast message={message} close={() => setMessage('')} />
  </section>
}

export default function MotionLab() {
  const [mode, setMode] = useState<AnimationSetting>('full')
  const [replay, setReplay] = useState(0)
  return <MotionRoot setting={mode}><main className="motion-lab">
    <h1>Motion system</h1>
    <p>{Object.entries(duration).map(([name, time]) => `${name} ${time * 1000} ms`).join(' · ')}</p>
    <p>Spring {easing.spring.stiffness} stiffness · {easing.spring.damping} damping</p>
    <div className="desktop-actions">
      <label>Animations <select value={mode} onChange={event => { setMode(event.target.value as AnimationSetting); setReplay(replay + 1) }}>
        <option value="full">Full</option><option value="reduced">Reduced</option><option value="off">Off</option>
      </select></label><button onClick={() => setReplay(replay + 1)}>Replay</button>
    </div>
    <div className="motion-lab-grid"><Gallery theme="light" replay={replay} /><Gallery theme="dark" replay={replay} /></div>
  </main></MotionRoot>
}
