import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { IntroStage } from './IntroStage'
import { createIntroPlayer } from './introPlayer'
import type { IntroMode, IntroPlayer } from './introPlayer'

export function DesktopIntro({ mode, acknowledge, finish }: {
  mode: IntroMode
  acknowledge: () => void
  finish: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const player = useRef<IntroPlayer>(null)
  const soundPreference = useRef(true)
  const [soundOn, setSoundOn] = useState(mode === 'full')
  const onFinish = useEffectEvent(finish)

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    node.focus()
    return () => node.close()
  }, [])
  useEffect(() => {
    const scene = createIntroPlayer(stage.current!, mode, { telemetry: () => {}, finish: onFinish, soundtrack: true })
    player.current = scene
    setSoundOn(scene.sound(soundPreference.current))
    scene.play()
    return () => { scene.dispose(); player.current = null }
  }, [mode])

  function skip(end = false) {
    if (player.current?.skip(end)) acknowledge()
  }
  return <dialog className="cinema-dialog" aria-label="Avid introduction" tabIndex={-1} ref={dialog}
    onClick={() => skip()} onCancel={event => { event.preventDefault(); skip(true) }}
    onKeyDown={event => {
      if (event.code !== 'Space' || (event.target instanceof Element && event.target.closest('.cinema-sound'))) return
      event.preventDefault()
      if (!event.repeat) skip()
    }}>
    <IntroStage stageRef={stage} mode={mode} onSkip={() => skip()} soundOn={soundOn}
      onSound={() => {
        soundPreference.current = !soundOn
        setSoundOn(player.current?.sound(soundPreference.current) ?? false)
      }} />
  </dialog>
}
