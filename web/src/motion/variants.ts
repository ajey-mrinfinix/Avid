import type { Variants } from 'framer-motion'
import { duration, easing } from './tokens'

const fadeIn: Variants = { initial: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } }
export const variants = {
  fadeIn,
  slideUp: { initial: { opacity: 0, y: 8 }, shown: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 4 } },
  slideRight: { initial: { opacity: 0, x: -12 }, shown: { opacity: 1, x: 0 }, exit: { opacity: 0, x: 12 } },
  scaleIn: { initial: { opacity: 0, scale: 0.98 }, shown: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.98 } },
  stagger: { initial: {}, shown: { transition: { staggerChildren: 0.06 } }, exit: {} },
  collapse: { initial: { opacity: 0, scaleY: 0.94 }, shown: { opacity: 1, scaleY: 1 }, exit: { opacity: 0, scaleY: 0.94 } },
  popup: { initial: { opacity: 0, y: 8, scale: 0.98 }, shown: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: 4, scale: 0.99, transition: { duration: 0.1 } } },
  page: { initial: { opacity: 0, x: 12 }, shown: { opacity: 1, x: 0, transition: { duration: duration.page, ease: easing.easeOut } },
    exit: { opacity: 0, x: -8, transition: { duration: 0.1 } } },
} satisfies Record<string, Variants>
export type Preset = keyof typeof variants
