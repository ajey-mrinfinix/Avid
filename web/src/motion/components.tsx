import { AnimatePresence, LazyMotion, animate, domMax, m } from 'framer-motion'
import type { HTMLMotionProps } from 'framer-motion'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import autoAnimate from '@formkit/auto-animate'
import { duration, easing } from './tokens'
import { variants } from './variants'
import type { Preset } from './variants'
import { MotionPreference, useMotionPrefs } from './useMotionPrefs'
import type { AnimationSetting } from './useMotionPrefs'

export function MotionRoot({ setting, children }: { setting?: AnimationSetting; children: ReactNode }) {
  const preference = useMotionPrefs(setting)
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = preference
    return () => { delete document.documentElement.dataset.motion }
  }, [preference])
  return <MotionPreference.Provider value={preference}><LazyMotion features={domMax}>{children}</LazyMotion></MotionPreference.Provider>
}

function usePreset(preset: Preset) {
  const preference = useMotionPrefs()
  return {
    initial: preference === 'off' ? false as const : 'initial',
    animate: 'shown',
    exit: 'exit',
    variants: preference === 'full' ? variants[preset] : variants.fadeIn,
    transition: { duration: preference === 'off' ? 0 : preset === 'popup' ? 0.15 : duration.base, ease: easing.easeOut },
  }
}

export function MotionBox({ preset = 'fadeIn', ...props }: HTMLMotionProps<'div'> & { preset?: Preset }) {
  return <m.div {...usePreset(preset)} {...props} />
}

export function MotionSection({ preset = 'slideUp', ...props }: HTMLMotionProps<'section'> & { preset?: Preset }) {
  return <m.section {...usePreset(preset)} {...props} />
}

export function AnimatedNumber({ value, decimals = 0 }: { value: number | undefined; decimals?: number }) {
  const preference = useMotionPrefs()
  const [display, setDisplay] = useState(value)
  const current = useRef(value)
  useEffect(() => {
    if (preference !== 'full' || value === undefined || current.current === undefined) {
      current.current = value
      setDisplay(value)
      return
    }
    const animation = animate(current.current, value, {
      duration: duration.slow, ease: easing.easeOut, onUpdate: next => { current.current = next; setDisplay(next) },
    })
    return () => animation.stop()
  }, [preference, value])
  return <span aria-label={value?.toFixed(decimals)}>{(preference === 'full' ? display : value)?.toFixed(decimals) ?? '—'}</span>
}

export function useListMotion<T extends HTMLElement>(ref: RefObject<T | null>, track?: string) {
  const preference = useMotionPrefs()
  useEffect(() => {
    if (!ref.current || preference !== 'full') return
    const controller = autoAnimate(ref.current, { duration: 180, easing: 'ease-out' })
    return () => controller.destroy?.()
  }, [preference, ref, track])
}

export function Gauge({ value, label, size = 36 }: { value: number; label: string; size?: number }) {
  const preference = useMotionPrefs()
  const fraction = Math.min(1, Math.max(0, value))
  return <svg className="motion-gauge" viewBox="0 0 38 38" width={size} height={size} role="img" aria-label={label}>
    <circle cx="19" cy="19" r="15" />
    <m.circle cx="19" cy="19" r="15" transform="rotate(-90 19 19)" initial={false}
      animate={{ pathLength: fraction }} transition={{ duration: preference === 'full' ? duration.slow : 0 }} />
  </svg>
}

export function MeterFill({ fraction }: { fraction: number }) {
  const preference = useMotionPrefs()
  return <span className="motion-meter-track"><m.span initial={false}
    animate={{ scaleX: Math.min(1, Math.max(0, fraction)) }} transition={{ duration: preference === 'full' ? duration.slow : 0 }} /></span>
}

export function Sparkline({ samples, label }: { samples: number[]; label: string }) {
  const preference = useMotionPrefs()
  if (!samples.length) return null
  const points = [...Array<number>(8 - samples.length).fill(samples[0]), ...samples]
  const peak = Math.max(250, ...points)
  const path = points.map((value, index) => `${index ? 'L' : 'M'}${index * 14 + 1} ${Math.round(23 - 20 * value / peak)}`).join(' ')
  return <svg className="motion-sparkline" viewBox="0 0 100 25" role="img" aria-label={label}>
    <m.path initial={false} animate={{ d: path }} transition={{ duration: preference === 'full' ? duration.slow : 0, ease: easing.easeInOut }} />
  </svg>
}

export function DrawCheck() {
  const preference = useMotionPrefs()
  return <svg viewBox="0 0 24 24" width="20" height="20" className="motion-drawn-check" aria-hidden="true">
    <m.path d="m4 12 5 5L20 6" initial={preference === 'full' ? { pathLength: 0 } : false}
      animate={{ pathLength: 1 }} transition={{ duration: preference === 'full' ? duration.slow : 0 }} />
  </svg>
}

export function Skeleton({ count = 3 }: { count?: number }) {
  return <div className="motion-skeletons" role="status" aria-label="Loading">
    {Array.from({ length: count }, (_, index) => <span key={index} className="motion-skeleton" />)}
  </div>
}

export function MotionToast({ message, close, desktop = false }: { message: string; close: () => void; desktop?: boolean }) {
  const callback = useRef(close)
  useEffect(() => { callback.current = close }, [close])
  const pointer = useRef<number | null>(null)
  const [hovered, setHovered] = useState(false)
  useEffect(() => {
    if (!message || hovered) return
    const timer = window.setTimeout(() => callback.current(), 5000)
    return () => window.clearTimeout(timer)
  }, [message, hovered])
  return <AnimatePresence>{message && <MotionBox preset="slideUp" key={message} role="status"
    className={desktop ? 'desktop-toast' : 'toast'} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
    onFocus={() => setHovered(true)} onBlur={() => setHovered(false)}
    onPointerDown={event => { pointer.current = event.clientX }}
    onPointerUp={event => { if (pointer.current !== null && event.clientX - pointer.current > 70) close(); pointer.current = null }}>
    {message}<button aria-label={desktop ? 'Dismiss' : 'Close message'} onClick={close}>×</button>
    {!hovered && <span className="motion-toast-progress" aria-hidden="true" />}
  </MotionBox>}</AnimatePresence>
}
