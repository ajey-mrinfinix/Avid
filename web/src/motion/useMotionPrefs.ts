import { createContext, useContext, useSyncExternalStore } from 'react'

export type AnimationSetting = 'full' | 'reduced' | 'off'
export type StartupSetting = 'full' | 'short' | 'off'
const query = '(prefers-reduced-motion: reduce)'
const read = () => window.matchMedia(query).matches
function subscribe(change: () => void) {
  const media = window.matchMedia(query)
  media.addEventListener('change', change)
  return () => media.removeEventListener('change', change)
}

export const MotionPreference = createContext<AnimationSetting>('full')
export function useMotionPrefs(setting?: AnimationSetting): AnimationSetting {
  const stored = useContext(MotionPreference)
  const reduce = useSyncExternalStore(subscribe, read)
  const value = setting ?? stored
  return value === 'off' ? 'off' : reduce ? 'reduced' : value
}
