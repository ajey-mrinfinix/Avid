export const intro = {
  // All times are milliseconds on the same playhead.
  labels: { darkness: 0, problem: 5000, order: 11000, logo: 17000, promise: 23000, end: 30000 },
  darkness: { glow: [0, 1950], heartbeat: 1000, drop: [1100, 3400], impact: 3400, flash: 230, ring: 1500, shake: 150 },
  problem: { spread: [5000, 7350], drift: [5000, 11000], driftX: 1300, driftY: 1010, flicker: 770,
    typeStart: 6200, typeStagger: 780, character: 45 },
  order: { sweep: [11000, 12000], corrections: 11250, stagger: 60, morph: 360, check: 500,
    align: [12250, 14000], spiral: [14000, 16330], dim: [16330, 16550], hold: [16550, 16700], shockwave: [16700, 17090] },
  mark: { trace: [17060, 19150], fill: [18600, 20200], slit: [19400, 20550], hole: [20300, 20900],
    check: [20650, 21800], tile: [19500, 21200], lock: [21700, 22050], rings: 21220, ringDuration: 1700,
    ringStagger: 210, rays: [20750, 22950], shine: [21920, 22800] },
  promise: { shift: [23000, 23700], letters: 23350, letterStagger: 40, letterIn: 310,
    features: 23950, featureStagger: 600, featureIn: 330, tagline: [27650, 28000],
    pulse: 1000, fade: [29500, 30000] },
  short: { duration: 4000, logo: [0, 650], name: [430, 820], features: 880, featureStagger: 450,
    featureIn: 250, tagline: [2400, 2730], fade: [3500, 4000] },
  controls: { hint: [2000, 2370], jumpFade: 170, finishFade: 170, slow: .25, seekStep: 10,
    telemetryInterval: 160, skipHint: 'Press Space to skip' },
  particles: { count: 200, darknessCount: 23, floor: .35, dprCap: 1.6, budget: 12,
    targetFps: 60, frameSlack: .8, sampleLimit: 1500, assessEvery: 12, slowInterval: 24, pointerTravel: 8 },
  audio: { path: import.meta.env?.VITE_AVID_INTRO_SOUNDTRACK || '/audio/avid-intro.wav',
    volume: .62, enabled: true, fadeIn: 500, fadeOut: 1100 },
  score: {
    sampleRate: 32000, bpm: 128, rhythmFrom: 3, liftFrom: 9, resolveFrom: 13,
    chords: [
      [50, 57, 60, 64, 65], [46, 53, 57, 60, 62], [53, 60, 64, 67, 69], [48, 55, 62, 64, 67],
      [50, 57, 60, 65, 69], [46, 53, 57, 62, 65], [53, 60, 65, 69, 72], [48, 55, 64, 67, 72],
      [50, 57, 60, 64, 65], [53, 57, 64, 69, 72], [48, 55, 64, 67, 72], [45, 52, 59, 64, 67],
      [50, 57, 64, 66, 69], [46, 53, 62, 65, 69], [53, 60, 64, 69, 72], [50, 57, 62, 66, 69],
    ],
    melody: [
      [[2, 69, 1.7], [3.5, 72, 1.2]], [[.5, 74, 1.5], [2.5, 77, 1.2]],
      [[0, 76, 1.5], [1.5, 72, 1.4], [3, 69, 1.4]], [[0, 67, 1], [1, 72, 1.3], [2.5, 76, 1.5]],
      [[0, 77, 1.4], [1.5, 81, 1.3], [3, 84, 1.3]], [[.5, 79, 1.3], [2.5, 77, 1.2]],
      [[0, 81, 1.8], [2, 84, 1.8], [3.5, 88, 1.3]], [[0, 86, 1.5], [1.5, 84, 1.3], [3, 79, 1.5]],
      [[0, 79, 1.7], [2, 81, 1.6]], [[.25, 81, 1.6], [2.25, 84, 1.6]],
      [[0, 84, 1.9], [2.5, 76, 1.3]], [[.5, 71, 1.6], [2.5, 76, 1.4]],
      [[0, 78, 2.4], [2.7, 81, 1.2]], [[.5, 77, 1.5], [2.5, 74, 1.2]],
      [[0, 72, 1.5], [2, 69, 1.4]], [[0, 74, 3.4]],
    ],
  },
  effects: {
    volume: .55, silence: .0001, attack: 18, stopFade: 25, noiseLength: 900,
    ink: [
      { wave: 'sine', from: 138, to: 43, volume: .29, offset: 0, length: 280 },
      { wave: 'noise', from: 1900, to: 360, volume: .10, offset: 0, length: 105 },
    ],
    sweep: [
      { wave: 'noise', from: 390, to: 3450, volume: .13, offset: 0, length: 660 },
      { wave: 'sine', from: 225, to: 745, volume: .07, offset: 70, length: 560 },
    ],
    shock: [
      { wave: 'sine', from: 88, to: 33, volume: .34, offset: 0, length: 440 },
      { wave: 'noise', from: 2700, to: 200, volume: .13, offset: 0, length: 350 },
    ],
    lock: [
      { wave: 'triangle', from: 440, to: 440, volume: .18, offset: 0, length: 390 },
      { wave: 'triangle', from: 659, to: 659, volume: .14, offset: 55, length: 460 },
      { wave: 'sine', from: 880, to: 880, volume: .13, offset: 115, length: 530 },
    ],
    glow: [
      { wave: 'sine', from: 349, to: 349, volume: .14, offset: 0, length: 950 },
      { wave: 'sine', from: 523, to: 523, volume: .11, offset: 85, length: 930 },
      { wave: 'sine', from: 698, to: 698, volume: .08, offset: 160, length: 980 },
    ],
  },
  colors: { dark: '#03040c', end: '#0B1020', lavender: '#eeeeff', error: '#ff819e',
    success: '#9af1c3', indigo: '#9290ff' },
  keyframes: [1000, 7000, 13000, 18000, 22000, 27000, 30000],
} as const

export const acts = [
  ['Darkness and ink', intro.labels.darkness], ['The problem', intro.labels.problem],
  ['Order from chaos', intro.labels.order], ['The logo forms', intro.labels.logo],
  ['The promise', intro.labels.promise],
] as const

export const audioCues = [
  ['ink-drop', intro.darkness.impact], ['light-sweep', intro.order.sweep[0]],
  ['shockwave', intro.order.shockwave[0]], ['logo-lock-in', intro.mark.lock[1]],
  ['final-glow', intro.promise.tagline[1]],
] as const

export const clamp = (value: number) => Math.max(0, Math.min(1, value))
export const progress = (time: number, range: readonly [number, number]) => clamp((time - range[0]) / (range[1] - range[0]))
export const ease = (value: number) => value * value * (3 - 2 * value)
export const mix = (from: number, to: number, portion: number) => from + (to - from) * portion
export const fadeIn = (time: number, start: number, span: number) => ease(progress(time, [start, start + span]))
