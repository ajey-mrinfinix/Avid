import { startup } from './startup.config'
import type { BootState, BootUpdate, SplashMeasurement } from './startup.config'
import './startup.css'

type Mode = 'full' | 'short' | 'reduced'
const noop = () => {}
const icons: Record<BootState, string> = {
  waiting: '<path d="M20 12a8 8 0 1 1-8-8"/>',
  ready: '<path d="m4 12 5 5L20 6" pathLength="1" stroke-dasharray="1"/>',
  disabled: '<path d="M7 12h10"/>',
  error: '<path d="M12 5v8m0 4v1"/>',
}

export function mountStartup(container: HTMLElement, mode: Mode = 'full') {
  const scene = document.createElement('div')
  scene.className = 'startup-scene'
  scene.dataset.mode = mode
  for (const [name, value] of Object.entries(startup.colors)) scene.style.setProperty(`--boot-${name}`, value)
  scene.innerHTML = `
    <div class="startup-back"></div><canvas aria-hidden="true"></canvas><div class="startup-orbit" aria-hidden="true"></div>
    <div class="startup-brand">
      <svg viewBox="0 0 28 28" class="startup-nib" aria-hidden="true">
        <circle class="startup-ripple" cx="14" cy="16" r="7"/>
        <path class="startup-outline" d="M14 2 25 25H3L14 2v7m2 2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z" pathLength="1"/>
        <path class="startup-check" d="m8.6 17.7 3.6 3.6 6.9-6.9" pathLength="1"/>
      </svg>
      <div class="startup-name" aria-label="Avid">${[...'Avid'].map(letter => `<span aria-hidden="true">${letter}</span>`).join('')}</div>
      <svg viewBox="0 0 100 10" class="startup-word-line" aria-hidden="true">
        <path class="error" d="M2 5Q8 0 14 5T26 5 38 5 50 5 62 5 74 5 86 5 98 5" pathLength="1"/>
        <path class="fixed" d="M2 5Q8 0 14 5T26 5 38 5 50 5 62 5 74 5 86 5 98 5" pathLength="1"/>
      </svg>
    </div>
    <div class="startup-chips">${['Rules engine', 'Language models', 'Rewrite engine'].map(label =>
      `<span class="startup-chip"><svg viewBox="0 0 24 24" aria-hidden="true"></svg><span>${label}</span></span>`).join('')}</div>
    <div class="startup-line" aria-hidden="true"></div><p class="startup-message" role="status"></p>
  `
  container.replaceChildren(scene)
  const query = <T extends Element = HTMLElement>(selector: string) => scene.querySelector<T>(selector)!
  const brand = query('.startup-brand')
  const background = query('.startup-back')
  const canvas = query<HTMLCanvasElement>('canvas')
  const chips = [...scene.querySelectorAll<HTMLElement>('.startup-chip')]
  const message = query('.startup-message')
  const active: Animation[] = []
  const factor = mode === 'short' ? 0.30 : 1
  const timeline = (element: Element, frames: Keyframe[], at: number, duration: number, easing = 'ease-out') => {
    const animation = element.animate(frames, { delay: at * factor, duration: duration * factor, fill: 'both', easing })
    active.push(animation)
    return animation
  }
  const draw = (node: Element, at: number, duration: number) => timeline(node, [
    { strokeDasharray: '1', strokeDashoffset: '1' }, { strokeDasharray: '1', strokeDashoffset: '0' },
  ], at, duration)
  const fade = (node: Element, at: number, duration: number) => timeline(node, [{ opacity: 0 }, { opacity: 1 }], at, duration)
  const { background: intro, nib, check, wordmark, underline, status } = startup
  if (mode === 'reduced') {
    fade(background, 0, startup.reduced)
    fade(brand, 0, startup.reduced)
    fade(query('.startup-line'), 120, 240)
    query('.startup-ripple').style.opacity = '0'
  } else {
    fade(background, intro.at, intro.duration)
    draw(query('.startup-outline'), nib.at, nib.duration)
    draw(query('.startup-check'), check.at, check.duration)
    timeline(query('.startup-check'), [{ transform: 'scale(.92)' }, { transform: 'scale(1.10)', offset: .76 },
      { transform: 'scale(1)' }], check.at, check.duration)
    timeline(query('.startup-ripple'), [{ opacity: .55, transform: 'scale(.6)' }, { opacity: 0, transform: 'scale(2.2)' }], check.at + 110, 620)
    scene.querySelectorAll('.startup-name span').forEach((span, index) => timeline(span,
      [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
      wordmark.at + index * wordmark.stagger, wordmark.duration))
    draw(query('.startup-word-line .error'), underline.at, underline.duration - 70)
    fade(query('.startup-word-line .fixed'), underline.at + 250, 210)
    chips.forEach((chip, index) => fade(chip, status.at + index * status.stagger, status.duration))
  }

  const frames: number[] = []
  const costs: number[] = []
  const context = canvas.getContext('2d')
  let raf = 0, last = 0, previous = 0, playing = true
  const particles = Array.from({ length: startup.particles.count }, () =>
    ({ x: Math.random(), y: Math.random(), speed: .000015 + Math.random() * .00005, radius: .5 + Math.random() * 1.2 }))
  canvas.width = startup.width
  canvas.height = startup.height
  const start = performance.now()
  function particlesFrame(now: number) {
    const age = now - start
    if (!playing || !context || mode !== 'full' || age > startup.particles.stop + 450) return
    if (previous) frames.push(now - previous)
    previous = now
    if (!last || now - last >= 1000 / startup.particles.fps - 0.5) {
      const tick = performance.now()
      const elapsed = last ? now - last : 16
      last = now
      context.clearRect(0, 0, canvas.width, canvas.height)
      const opacity = .32 * Math.max(0, Math.min(1, (startup.particles.stop + 450 - age) / 450))
      context.fillStyle = `rgba(185,181,255,${opacity})`
      context.beginPath()
      for (const particle of particles) {
        particle.y -= elapsed * particle.speed
        if (particle.y < 0) particle.y += 1
        if (age >= nib.at && age < startup.particles.stop) particle.x += (.5 - particle.x) * .00022 * elapsed
        const x = particle.x * canvas.width, y = particle.y * canvas.height
        context.moveTo(x + particle.radius, y)
        context.arc(x, y, particle.radius, 0, Math.PI * 2)
      }
      context.fill()
      const cost = performance.now() - tick
      costs.push(cost)
      if (cost > startup.particles.budget && particles.length > 15) particles.length = Math.ceil(particles.length / 2)
    }
    raf = requestAnimationFrame(particlesFrame)
  }
  if (mode === 'full') raf = requestAnimationFrame(particlesFrame)
  function update({ stages, done, failed }: BootUpdate) {
    chips.forEach((chip, index) => {
      const state = stages[index]
      if (chip.dataset.state === state) return
      chip.dataset.state = state
      chip.querySelector('svg')!.innerHTML = icons[state]
      chip.setAttribute('aria-label', `${chip.textContent}: ${state}`)
    })
    scene.dataset.holding = String(!done && performance.now() - start >= startup.exit.at * factor)
    message.dataset.failed = String(failed)
    message.textContent = failed ? 'Some services need attention' : done ? 'Ready' : 'Starting Avid…'
  }
  const p95 = (data: number[]) => data.length ? [...data].sort((a, b) => a - b)[Math.floor((data.length - 1) * .95)] : 0
  return {
    update,
    rate(value: number) { active.forEach(animation => { animation.playbackRate = value }) },
    seek(ms: number) {
      active.forEach(animation => { animation.pause(); animation.currentTime = ms })
      playing = false
      if (mode !== 'reduced' && ms > startup.exit.at) {
        const progress = Math.min(1, (ms - startup.exit.at) / startup.exit.duration)
        background.getAnimations().forEach(animation => animation.cancel())
        background.style.opacity = String(1 - progress)
        brand.style.opacity = String(1 - .9 * progress)
        brand.style.transform = `translate(${-170 * progress}px,${-90 * progress}px) scale(${1 - .76 * progress})`
      }
    },
    async exit(target: { x: number; y: number; duration: number }) {
      const { x, y, duration } = target
      playing = false
      cancelAnimationFrame(raf)
      const animations = [
        background.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.82)' }], { duration, fill: 'forwards' }),
        brand.animate([{ opacity: 1, transform: 'translate(0,0) scale(1)' }, { opacity: .1, transform: `translate(${x}px,${y}px) scale(.24)` }], { duration, fill: 'forwards', easing: 'cubic-bezier(.25,.75,.25,1)' }),
        chips.map(chip => chip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Math.min(120, duration), fill: 'forwards' })),
        canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Math.min(180, duration), fill: 'forwards' }),
      ].flat()
      await Promise.all(animations.map(animation => animation.finished.catch(noop)))
    },
    measurement(): SplashMeasurement {
      return { firstPaint: performance.getEntriesByType('paint')[0]?.startTime ?? 0, frames: frames.length,
        frameP95: p95(frames), particlesP95: p95(costs), missedFrames: frames.filter(frame => frame > 25).length }
    },
    dispose() { playing = false; cancelAnimationFrame(raf); active.forEach(animation => animation.cancel()); scene.remove() },
  }
}
