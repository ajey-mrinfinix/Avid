import { useEffect, useRef, useState } from 'react'
import { mountStartup } from './startup'
import { startup } from './startup.config'
import './motion.css'

export default function StartupLab() {
  const target = useRef<HTMLDivElement>(null)
  const player = useRef<ReturnType<typeof mountStartup> | undefined>(undefined)
  const timers = useRef<number[]>([])
  const [scrub, setScrub] = useState(0)
  function replay(rate = 1) {
    timers.current.forEach(window.clearTimeout)
    player.current?.dispose()
    if (!target.current) return
    const current = mountStartup(target.current, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full')
    player.current = current
    current.rate(rate)
    current.update({ stages: ['waiting', 'waiting', 'waiting'], done: false, failed: false })
    timers.current = [window.setTimeout(() => current.update({ stages: ['ready', 'ready', 'disabled'], done: true, failed: false }), 2050 / rate),
      window.setTimeout(() => void current.exit({ x: -170, y: -90, duration: startup.exit.duration / rate }), startup.exit.at / rate)]
    setScrub(0)
  }
  useEffect(() => {
    replay()
    return () => { timers.current.forEach(window.clearTimeout); player.current?.dispose() }
  }, [])
  return <main className="motion-lab startup-lab">
    <h1>Startup timeline</h1>
    <div ref={target} className="startup-preview" />
    <div className="desktop-actions"><button onClick={() => replay()}>Replay</button><button onClick={() => replay(.25)}>Slow motion · 0.25×</button></div>
    <label>Timeline <input type="range" min="0" max="3200" step="10" value={scrub} onChange={event => {
      const time = Number(event.target.value)
      timers.current.forEach(window.clearTimeout)
      if (!target.current) return
      player.current?.dispose()
      const preview = mountStartup(target.current, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full')
      player.current = preview
      preview.seek(time)
      preview.update({ stages: time < 2200 ? ['waiting', 'waiting', 'waiting'] : ['ready', 'ready', 'disabled'], done: time >= 2200, failed: false })
      setScrub(time)
    }} /> {(scrub / 1000).toFixed(2)} s</label>
  </main>
}
