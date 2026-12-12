export const startup = {
  width: 520, height: 360,
  minimum: 2400, maximum: 20_000, short: 740, reduced: 360,
  background: { at: 0, duration: 350 },
  nib: { at: 250, duration: 850 },
  check: { at: 1000, duration: 500 },
  wordmark: { at: 1300, duration: 540, stagger: 40 },
  underline: { at: 1530, duration: 470 },
  status: { at: 1800, duration: 460, stagger: 120 },
  exit: { at: 2300, duration: 900, fast: 280 },
  particles: { count: 60, budget: 1.5, fps: 60, stop: 2000 },
  colors: { background: '#0a1026', glow: '#37358a', accent: '#9191ff', ink: '#f4f4ff', error: '#ff8795', success: '#8defb1', warning: '#ffd387' },
} as const

export type BootState = 'waiting' | 'ready' | 'disabled' | 'error'
export type BootUpdate = { stages: [BootState, BootState, BootState]; done: boolean; failed: boolean }

export interface SplashBridge {
  preferences: () => Promise<{ startup: 'full' | 'short'; reduced: boolean }>
  ready: (timing: { minimum: number; fast: number; duration: number }) => void
  onUpdate: (read: (state: BootUpdate) => void) => void
  onExit: (exit: (target: { x: number; y: number; duration: number }) => void) => void
  skip: () => void
  finished: (measurement: SplashMeasurement) => void
}

export interface SplashMeasurement {
  firstPaint: number
  frames: number
  frameP95: number
  particlesP95: number
  missedFrames: number
}
