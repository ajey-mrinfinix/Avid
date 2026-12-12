export const duration = { fast: 0.12, base: 0.2, slow: 0.32, page: 0.4 } as const
export const easing = {
  easeOut: [0.16, 1, 0.3, 1],
  easeInOut: [0.65, 0, 0.35, 1],
  spring: { type: 'spring', stiffness: 300, damping: 26 },
} as const
