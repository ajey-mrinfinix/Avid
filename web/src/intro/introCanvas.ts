import { ease, fadeIn, intro, mix, progress } from './introConfig'

export type Pointer = { x: number; y: number }
const { darkness, problem, order, labels, colors, particles } = intro
const words = [['teh', 'the'], ['recieve', 'receive'], ['definately', 'definitely'], ['seperate', 'separate']] as const
const lines = [
  ['We will ', 'recieve', ' your draft.'], ['Make ', 'teh', ' sentence clear.'], ['Keep each idea ', 'seperate', '.'],
] as const
const loop = Math.PI * 2
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}
const cloud = Array.from({ length: particles.count }, (_, index) => ({
  x: noise(index + 1), y: noise(index + 301), phase: noise(index + 701) * loop,
  depth: noise(index + 901), size: .6 + noise(index + 1101) * 1.6,
}))

function wave(ctx: CanvasRenderingContext2D, left: number, y: number, width: number) {
  ctx.beginPath()
  ctx.moveTo(left, y)
  for (let offset = 2; offset < width; offset += 2) ctx.lineTo(left + offset, y + Math.sin(offset * .6) * 1.7)
  ctx.stroke()
}

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, strength: number) {
  const fill = ctx.createRadialGradient(x, y, 0, x, y, radius)
  fill.addColorStop(0, `rgba(111, 93, 255, ${strength})`)
  fill.addColorStop(.42, `rgba(71, 52, 172, ${strength * .52})`)
  fill.addColorStop(1, 'rgba(34, 24, 108, 0)')
  ctx.fillStyle = fill
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}

function ink(ctx: CanvasRenderingContext2D, time: number, w: number, h: number) {
  const x = w / 2
  const landing = h * .57
  const fall = progress(time, darkness.drop)
  if (fall > 0 && fall < 1) {
    const radius = Math.max(5, Math.min(w, h) * .018)
    for (let i = 8; i >= 0; i--) {
      const p = Math.max(0, fall - i * .022)
      const y = mix(-radius * 3, landing, p * p)
      ctx.fillStyle = i ? `rgba(110,100,255,${.11 - i * .008})` : '#a29aff'
      ctx.beginPath()
      ctx.ellipse(x, y, radius * (1 - i * .055), radius * (1 + p * .42), 0, 0, loop)
      ctx.fill()
    }
  }
  const wave = progress(time, [darkness.impact, darkness.impact + darkness.ring])
  if (wave > 0 && wave < 1) {
    const radius = mix(8, Math.min(w, h) * .51, ease(wave))
    ctx.strokeStyle = `rgba(177,168,255,${(1 - wave) * .65})`
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(x, landing, radius, radius * .53, 0, 0, loop)
    ctx.stroke()
    const bloom = 1 - progress(time, [darkness.impact, darkness.impact + darkness.flash])
    if (bloom > 0) glow(ctx, x, landing, Math.min(w, h) * .37, bloom * .87)
  }
}

function drawCloud(ctx: CanvasRenderingContext2D, time: number, w: number, h: number, quality: number, pointer: Pointer) {
  const field = ease(progress(time, problem.spread))
  const repel = ease(progress(time, order.spiral))
  const vanish = 1 - fadeIn(time, order.dim[0], order.dim[1] - order.dim[0])
  const count = Math.round(mix(particles.darknessCount, particles.count, field) * quality)
  const age = time / 1000
  for (let index = 0; index < count; index++) {
    const point = cloud[index]
    // A rotating sinusoidal vector field gives the ink a curl without costly per-particle integration.
    const curlX = Math.sin(point.y * loop * 2 + age * .7 + point.phase)
    const curlY = -Math.cos(point.x * loop * 2 + age * .6 + point.phase)
    const offset = field * mix(5, 48, point.depth)
    const spread = index < particles.darknessCount ? mix(.88, 1, field) : field
    const rawX = mix(w * .5, point.x * w, spread) + curlX * (point.depth + offset) + pointer.x * point.depth * .55
    const rawY = mix(h * .57, point.y * h, spread) + curlY * (point.depth + offset) + pointer.y * point.depth * .55
    const dx = rawX - w / 2, dy = rawY - h / 2
    const angle = repel * 2.8
    const scale = 1 - repel * .92
    const x = w / 2 + (dx * Math.cos(angle) - dy * Math.sin(angle)) * scale
    const y = h / 2 + (dx * Math.sin(angle) + dy * Math.cos(angle)) * scale
    const alpha = vanish * fadeIn(time, darkness.glow[0], darkness.glow[1]) * (.18 + field * .51) * (.36 + point.depth * .64)
    ctx.fillStyle = `rgba(173,168,255,${alpha})`
    ctx.fillRect(x, y, point.size, point.size)
    if (repel > 0 && quality > .65) {
      ctx.strokeStyle = `rgba(161,154,255,${alpha * .32})`
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + dx * repel * .11, y + dy * repel * .11)
      ctx.stroke()
    }
  }
}

function wordField(ctx: CanvasRenderingContext2D, time: number, w: number, h: number, pointer: Pointer) {
  const appear = fadeIn(time, labels.problem, problem.spread[1] - labels.problem)
  const align = ease(progress(time, order.align))
  const spiral = progress(time, order.spiral) ** 1.7
  const zoom = mix(1, 1.2, spiral)
  const vanish = 1 - fadeIn(time, order.dim[0], order.dim[1] - order.dim[0])
  const count = 12
  ctx.textAlign = 'center'
  for (let index = 0; index < count; index++) {
    const [wrong, right] = words[index % words.length]
    const row = Math.floor(index / 4)
    const phase = noise(index + 29) * loop
    const z = noise(index + 82)
    const xOrigin = w * (.08 + ((index % 4) + .5) / 4 * .84)
    const yOrigin = h * (.22 + row * .16)
    const dolly = 1 + .16 * progress(time, problem.drift) * z
    const floatingX = w / 2 + (xOrigin - w / 2 + (z - .5) * w * .12 + Math.cos(time / problem.driftX + phase) * w * .05) * dolly
    const floatingY = h / 2 + (yOrigin - h / 2 + (noise(index + 127) - .5) * h * .13 +
      Math.sin(time / problem.driftY + phase) * h * .043) * dolly
    const dx = mix(floatingX, xOrigin, align) - w / 2 + pointer.x * (.45 + z * .55)
    const dy = mix(floatingY, h * (.33 + row * .12), align) - h / 2 + pointer.y * (.45 + z * .55)
    const theta = spiral * 4.1
    const radius = 1 - spiral * .94
    const x = w / 2 + (dx * Math.cos(theta) - dy * Math.sin(theta)) * radius * zoom
    const y = h / 2 + (dx * Math.sin(theta) + dy * Math.cos(theta)) * radius * zoom
    const flipAt = order.corrections + index * order.stagger
    const correction = fadeIn(time, flipAt, order.morph)
    const pulse = progress(time, [flipAt, flipAt + order.check])
    const font = Math.max(12, Math.min(w * .042, h * .06, 38)) * mix(.65 + z * .55, .95, align) * zoom * mix(1, .32, spiral)
    ctx.font = `600 ${font}px "DM Sans Variable", system-ui`
    const flicker = .72 + .25 * (Math.sin(time / problem.flicker * loop + phase) + 1) / 2
    if (correction < 1) {
      ctx.globalAlpha = appear * vanish * (1 - correction) * flicker
      ctx.fillStyle = colors.error
      ctx.fillText(wrong, x, y - correction * 6)
      const width = ctx.measureText(wrong).width
      ctx.strokeStyle = colors.error
      ctx.lineWidth = 1
      wave(ctx, x - width / 2, y + 5, width)
    }
    if (correction > 0) {
      ctx.globalAlpha = appear * vanish * correction
      ctx.fillStyle = index % 3 === 0 ? colors.success : colors.lavender
      if (spiral > 0) {
        ctx.globalAlpha *= .15
        ctx.fillText(right, x + dx * spiral * .11, y + dy * spiral * .11)
        ctx.globalAlpha = appear * vanish * correction
      }
      ctx.fillText(right, x, y + (1 - correction) * 7)
      if (pulse > 0 && pulse < 1) {
        ctx.globalAlpha = (1 - pulse) * .83
        ctx.font = `600 ${font * .64}px system-ui`
        ctx.fillText('✓', x + (right.length + 1) * font * .31, y - 2 - pulse * 6)
      }
    }
  }
  ctx.globalAlpha = 1
  ctx.textAlign = 'left'
}

function typeLines(ctx: CanvasRenderingContext2D, time: number, w: number, h: number) {
  const size = Math.max(11, Math.min(24, w * .034, h * .044))
  ctx.font = `500 ${size}px "DM Sans Variable", system-ui`
  ctx.globalAlpha = .83 * (1 - progress(time, order.align))
  lines.forEach(([before, wrong, after], index) => {
    const corrected = time >= order.corrections + index * order.stagger
    const target = corrected ? words.find(pair => pair[0] === wrong)![1] : wrong
    const amount = Math.floor((time - problem.typeStart - index * problem.typeStagger) / problem.character)
    if (amount <= 0) return
    const x = w * .19, y = h * .69 + index * size * 1.45
    const first = before.slice(0, amount)
    const issue = target.slice(0, Math.max(0, amount - before.length))
    ctx.fillStyle = colors.lavender
    ctx.fillText(first, x, y)
    const prefixWidth = ctx.measureText(first).width
    ctx.fillStyle = corrected ? colors.success : colors.error
    ctx.fillText(issue, x + prefixWidth, y)
    const issueWidth = ctx.measureText(issue).width
    if (!corrected && issue) {
      ctx.strokeStyle = colors.error
      wave(ctx, x + prefixWidth, y + 4, issueWidth)
    }
    ctx.fillStyle = colors.lavender
    ctx.fillText(after.slice(0, Math.max(0, amount - before.length - target.length)), x + prefixWidth + issueWidth, y)
  })
  ctx.globalAlpha = 1
}

export function drawIntroCanvas(ctx: CanvasRenderingContext2D, time: number, w: number, h: number, quality: number, pointer: Pointer) {
  ctx.clearRect(0, 0, w, h)
  const shake = 1 - progress(time, [darkness.impact, darkness.impact + darkness.shake])
  ctx.save()
  if (time >= darkness.impact && shake > 0) ctx.translate(Math.sin(shake * loop * 3) * 2 * shake, Math.cos(shake * loop * 2) * shake)
  const heartbeat = 1 + (.5 - Math.cos(time / darkness.heartbeat * loop) / 2) * .04
  const light = (time >= order.hold[0] && time < order.hold[1] ? .12 : .28) * fadeIn(time, darkness.glow[0], darkness.glow[1])
  glow(ctx, w / 2 + pointer.x * .16, h * .52 + pointer.y * .16, Math.max(12, Math.min(w, h) * .78 * heartbeat), light)
  if (time < labels.logo) drawCloud(ctx, time, w, h, quality, pointer)
  if (time < labels.problem) ink(ctx, time, w, h)
  if (time >= labels.problem && time < order.dim[1]) {
    wordField(ctx, time, w, h, pointer)
    typeLines(ctx, time, w, h)
    const beam = progress(time, order.sweep)
    if (beam > 0 && beam < 1) {
      const x = mix(-w * .3, w * 1.3, beam)
      const width = w * .19
      const sweep = ctx.createLinearGradient(x - width, 0, x + width, 0)
      sweep.addColorStop(0, 'transparent')
      sweep.addColorStop(.48, 'rgba(128,119,255,.64)')
      sweep.addColorStop(.55, 'rgba(235,231,255,.47)')
      sweep.addColorStop(1, 'transparent')
      ctx.fillStyle = sweep
      ctx.fillRect(x - width, 0, width * 2, h)
    }
  }
  if (time >= order.shockwave[0] && time < order.shockwave[1]) {
    const flash = progress(time, order.shockwave)
    ctx.fillStyle = `rgba(212,205,255,${(1 - flash) ** 2 * .48})`
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = `rgba(211,203,255,${(1 - flash) * .7})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(w / 2, h / 2, 10 + flash * Math.max(w, h) * .58, 0, loop)
    ctx.stroke()
  }
  ctx.restore()
}
