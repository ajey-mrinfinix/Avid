import { useEffect, useRef, useState } from 'react'
import { acts, intro } from './introConfig'
import { createIntroPlayer } from './introPlayer'
import type { IntroPlayer, IntroTelemetry } from './introPlayer'
import { IntroStage } from './IntroStage'

export default function IntroLab() {
  const stage = useRef<HTMLDivElement>(null)
  const player = useRef<IntroPlayer>(null)
  const [reading, setReading] = useState<IntroTelemetry>({ time: 0, fps: 0, frameP95: 0, workP95: 0, quality: 1, frames: 0 })
  const [rate, setRate] = useState(1)
  const [soundOn, setSoundOn] = useState(false)
  const [showMetrics, setShowMetrics] = useState(true)
  useEffect(() => {
    const mounted = createIntroPlayer(stage.current!, 'full', { telemetry: setReading, soundtrack: true })
    player.current = mounted
    mounted.seek(0)
    return () => { mounted.dispose(); player.current = null }
  }, [])

  return <main className="cinema-lab">
    <h1>Intro timeline</h1>
    <div className="cinema-preview">
      <IntroStage stageRef={stage} mode="full" soundOn={soundOn} onSound={() => setSoundOn(player.current?.sound(!soundOn) ?? false)} />
      <output className="cinema-metrics" hidden={!showMetrics} aria-live="off" data-frames={reading.frames}
        data-work-p95={reading.workP95} data-frame-p95={reading.frameP95} data-fps={reading.fps} data-quality={reading.quality}>
        {reading.fps.toFixed(1)} fps · {reading.frameP95.toFixed(1)} ms frame p95 · {reading.workP95.toFixed(1)} ms work p95 · {Math.round(reading.quality * 100)}% effects
      </output>
    </div>
    <div className="cinema-lab-controls">
      <button onClick={() => player.current?.play(rate)}>Play</button>
      <button onClick={() => player.current?.seek(reading.time)}>Pause</button>
      <button aria-pressed={showMetrics} onClick={() => setShowMetrics(value => !value)}>Frame-time overlay</button>
      <button aria-pressed={rate === intro.controls.slow} onClick={() => {
        const speed = rate === 1 ? intro.controls.slow : 1
        setRate(speed)
        player.current?.play(speed)
      }}>0.25× slow motion</button>
      {acts.map(([name, time], index) => <button key={name} onClick={() => player.current?.seek(time)}>Act {index + 1} · {name}</button>)}
    </div>
    <label>Timeline <input type="range" min="0" max={intro.labels.end} step={intro.controls.seekStep}
      value={Math.round(reading.time)} onChange={event => player.current?.seek(Number(event.target.value))} />
      <span>{(reading.time / 1000).toFixed(2)} s</span></label>
  </main>
}
