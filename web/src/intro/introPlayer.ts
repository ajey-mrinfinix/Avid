import { audioCues, clamp, ease, fadeIn, intro, mix, progress } from './introConfig'
import { drawIntroCanvas } from './introCanvas'
import type { Pointer } from './introCanvas'
import { createIntroSound } from './introSound'

export type IntroMode = 'full' | 'reduced'
export type IntroTelemetry = { time: number; frameP95: number; workP95: number; fps: number; quality: number; frames: number }
type Direction = 'logo' | 'end'
const { mark, promise, short, labels, controls, particles } = intro
const durationOf = (mode: IntroMode) => mode === 'full' ? labels.end : short.duration
const percent = (unit: number) => `${unit * 100}%`
export const actAt = (time: number) => time < labels.problem ? 1 : time < labels.order ? 2
  : time < labels.logo ? 3 : time < labels.promise ? 4 : 5

function stylesAt(time: number, mode: IntroMode, pointer: Pointer, curtain: number) {
  const full = mode === 'full'
  const part = (range: readonly [number, number]) => ease(progress(time, range))
  const pose = full ? part(promise.shift) : 1
  const trace = part(mark.trace)
  const slit = part(mark.slit)
  const hole = progress(time, mark.hole)
  const drawCheck = progress(time, mark.check)
  const lock = part(mark.lock)
  const tile = part(mark.tile)
  const ring = (offset: number) => progress(time, [mark.rings + offset, mark.rings + offset + mark.ringDuration])
  const ringA = ring(0), ringB = ring(mark.ringStagger)
  const rays = progress(time, mark.rays), shine = progress(time, mark.shine)
  const pulse = .42 + .45 * Math.sin((time - promise.tagline[0]) / promise.pulse * Math.PI) ** 2
  const overshoot = (p: number) => Math.sin(p * Math.PI) * .18 + ease(p)
  const letter = (index: number) => full ? fadeIn(time, promise.letters + index * promise.letterStagger, promise.letterIn) : part(short.name)
  const feature = (index: number) => full ? fadeIn(time, promise.features + index * promise.featureStagger, promise.featureIn)
    : fadeIn(time, short.features + index * short.featureStagger, short.featureIn)
  return {
    logo: full ? Number(time >= labels.logo) : part(short.logo), trace: 1 - trace, lead: -trace,
    'trace-alpha': Number(trace > 0) * (1 - lock), 'fill-edge': percent(1 - part(mark.fill)), slit, hole: overshoot(hole),
    check: 1 - ease(drawCheck), 'check-lead': -ease(drawCheck), 'check-glow': Math.sin(drawCheck * Math.PI) * .95,
    'check-scale': 1 + Math.sin(drawCheck * Math.PI) * .14, assembly: full ? 1 - lock : 0,
    exact: full ? lock : 1, tile, 'tile-scale': mix(.9, 1, tile),
    ringA: ringA > 0 ? (1 - ringA) * .65 : 0, ringB: ringB > 0 ? (1 - ringB) * .42 : 0,
    ringScaleA: mix(.9, 2, ringA), ringScaleB: mix(1, 2.35, ringB),
    rays: Math.sin(rays * Math.PI) * .7, rayAngle: `${mix(-28, 18, rays)}deg`,
    shine: Math.sin(shine * Math.PI) * .75, shineX: percent(mix(-100, 150, shine)),
    tileY: `${mix(0, -40, pose)}px`, tileZoom: mix(1, .85, pose),
    px: `${(full ? pointer.x : 0) * .8}px`, py: `${(full ? pointer.y : 0) * .8}px`,
    letter0: letter(0), letter1: letter(1), letter2: letter(2), letter3: letter(3),
    feature0: feature(0), feature1: feature(1), feature2: feature(2),
    tagline: full ? part(promise.tagline) : part(short.tagline), pulse: full ? pulse : 0,
    hint: full ? part(controls.hint) : 1, progress: time / durationOf(mode),
    fade: Math.max(curtain, part(full ? promise.fade : short.fade)),
  }
}

function percentile(data: readonly number[]) {
  if (!data.length) return 0
  const sorted = [...data].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) * .95)]
}

export function createIntroPlayer(root: HTMLElement, mode: IntroMode, hooks: {
  telemetry: (reading: IntroTelemetry) => void
  finish?: () => void
  soundtrack?: boolean
}) {
  const canvas = root.querySelector('canvas')!
  const ctx = canvas.getContext('2d')
  const duration = durationOf(mode)
  const intervals: number[] = [], costs: number[] = []
  const paintPeriod = 1000 / particles.targetFps
  const sound = createIntroSound()
  const audio = mode === 'full' && hooks.soundtrack && intro.audio.enabled && intro.audio.path
    ? new Audio(intro.audio.path) : null
  if (audio) audio.volume = 0
  let time = 0, rate = 1, quality = 1, workMean = 0, intervalMean = paintPeriod
  let raf = 0, last = 0, endReported = false, lastReport = -Infinity, frames = 0, soundOn = false
  let lastPaint = 0, nextPaint = 0
  let width = 1, height = 1, playing = false, sizeChanged = true, currentAct = 0
  let transition: { direction: Direction; start: number; moved: boolean } | undefined
  const pointerGoal: Pointer = { x: 0, y: 0 }
  const pointer: Pointer = { x: 0, y: 0 }
  const adaptive = mode === 'full'
  const syncAudio = () => {
    if (audio && Number.isFinite(audio.duration)) audio.currentTime = Math.min(time / 1000, audio.duration)
  }
  audio?.addEventListener('loadedmetadata', syncAudio)
  function playMusic() {
    if (!audio || !soundOn) return
    syncAudio()
    void audio.play().catch(() => {})
  }
  const telemetry = () => {
    const average = intervals.length ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length : 0
    hooks.telemetry({ time, frameP95: percentile(intervals), workP95: percentile(costs),
      fps: average ? 1000 / average : 0, quality, frames })
  }
  const resize = () => {
    const rect = root.getBoundingClientRect()
    width = Math.max(1, rect.width)
    height = Math.max(1, rect.height)
    sizeChanged = true
    if (!playing) paint()
  }
  function paint(curtain = 0) {
    const act = mode === 'reduced' ? time < short.name[0] ? 4 : 5 : actAt(time)
    if (currentAct !== act) { currentAct = act; root.dataset.act = String(act) }
    if (sizeChanged) {
      const dpr = Math.min(devicePixelRatio || 1, particles.dprCap) * Math.max(.65, quality)
      canvas.width = Math.ceil(width * dpr)
      canvas.height = Math.ceil(height * dpr)
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0)
      sizeChanged = false
    }
    if (mode === 'full' && ctx) drawIntroCanvas(ctx, time, width, height, quality, pointer)
    root.style.cssText = Object.entries(stylesAt(time, mode, pointer, curtain)).map(([key, value]) => `--cinema-${key}:${value}`).join(';')
    if (audio) {
      const fade = clamp(Math.min(time / intro.audio.fadeIn, (duration - time) / intro.audio.fadeOut))
      audio.volume = intro.audio.volume * fade * (1 - curtain)
    }
  }
  const observer = new ResizeObserver(resize)
  observer.observe(root)
  resize()

  function position(event: PointerEvent) {
    const bounds = root.getBoundingClientRect()
    pointerGoal.x = (clamp((event.clientX - bounds.left) / width) * 2 - 1) * particles.pointerTravel
    pointerGoal.y = (clamp((event.clientY - bounds.top) / height) * 2 - 1) * particles.pointerTravel
  }
  function center() { pointerGoal.x = 0; pointerGoal.y = 0 }
  if (adaptive) {
    root.addEventListener('pointermove', position)
    root.addEventListener('pointerleave', center)
  }

  function cues(from: number, to: number) {
    if (mode !== 'full') return
    for (const [cue, at] of audioCues) {
      if (from < at && to >= at) {
        sound.play(cue)
        root.dispatchEvent(new CustomEvent('avid:intro-audio', { bubbles: true, detail: { cue, time: at } }))
      }
    }
  }
  function calibrate(delta: number, work: number) {
    if (delta > 0) intervals.push(delta)
    costs.push(work)
    if (intervals.length > particles.sampleLimit) intervals.shift()
    if (costs.length > particles.sampleLimit) costs.shift()
    if (!adaptive || !delta) return
    workMean = mix(workMean, work, .1)
    intervalMean = mix(intervalMean, delta, .1)
    if (frames % particles.assessEvery !== 0) return
    const next = workMean > particles.budget || intervalMean > particles.slowInterval
      ? Math.max(particles.floor, quality * .82) : Math.min(1, quality + .035)
    if (Math.abs(next - quality) > .02) { quality = next; sizeChanged = true }
  }

  function complete() {
    playing = false
    audio?.pause()
    sound.stopVoices()
    telemetry()
    if (!endReported) { endReported = true; hooks.finish?.() }
  }
  function tick(now: number) {
    const started = performance.now()
    const delta = last ? now - last : 0
    last = now
    let curtain = 0
    if (transition) {
      const length = transition.direction === 'logo' ? controls.jumpFade : controls.finishFade
      const age = progress(now, [transition.start, transition.start + length])
      curtain = transition.direction === 'logo' ? 1 - Math.abs(age * 2 - 1) : age
      if (transition.direction === 'logo' && age >= .5 && !transition.moved) {
        time = labels.logo
        transition.moved = true
        sound.stopVoices()
        syncAudio()
      }
      if (age >= 1) {
        const finishing = transition.direction === 'end'
        transition = undefined
        if (finishing) { paint(1); complete(); return }
      }
    } else {
      const previous = time
      time = Math.min(duration, time + delta * rate)
      cues(previous, time)
    }
    const finished = time >= duration
    if (now + particles.frameSlack >= nextPaint || finished) {
      const frame = lastPaint ? now - lastPaint : 0
      lastPaint = now
      nextPaint = nextPaint ? nextPaint + paintPeriod * Math.max(1, Math.floor((now + particles.frameSlack - nextPaint) / paintPeriod) + 1)
        : now + paintPeriod
      pointer.x = mix(pointer.x, pointerGoal.x, .12)
      pointer.y = mix(pointer.y, pointerGoal.y, .12)
      paint(curtain)
      frames++
      calibrate(frame, performance.now() - started)
    }
    if (finished) { complete(); return }
    if (now - lastReport >= controls.telemetryInterval) { lastReport = now; telemetry() }
    if (playing) raf = requestAnimationFrame(tick)
  }
  const play = (speed = 1) => {
    rate = speed
    if (audio) audio.playbackRate = speed
    if (playing) return
    if (time >= duration) { time = 0; endReported = false }
    playMusic()
    last = 0
    lastPaint = 0
    nextPaint = 0
    playing = true
    raf = requestAnimationFrame(tick)
  }
  function pause() {
    playing = false
    cancelAnimationFrame(raf)
    audio?.pause()
    sound.stopVoices()
  }
  return {
    play,
    sound(enabled: boolean) {
      if (enabled && mode === 'full') {
        soundOn = sound.resume()
        if (playing) playMusic()
      } else {
        soundOn = false
        sound.mute()
        audio?.pause()
      }
      return soundOn
    },
    seek(ms: number) {
      pause()
      transition = undefined
      time = Math.max(0, Math.min(duration, ms))
      paint()
      telemetry()
    },
    skip(end = false) {
      const direction: Direction = end || mode === 'reduced' || time >= labels.logo ? 'end' : 'logo'
      if (transition && (transition.direction === 'end' || direction === 'logo')) return false
      transition = { direction, start: performance.now(), moved: false }
      play()
      return true
    },
    dispose() {
      pause()
      sound.dispose()
      audio?.removeEventListener('loadedmetadata', syncAudio)
      observer.disconnect()
      root.removeEventListener('pointermove', position)
      root.removeEventListener('pointerleave', center)
    },
  }
}

export type IntroPlayer = ReturnType<typeof createIntroPlayer>
