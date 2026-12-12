import { createRoot } from 'react-dom/client'
import { lazy, Suspense } from 'react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/lora'
import { App } from './App'
import { Desktop, desktopBridge } from './Desktop'
import { MotionRoot } from './motion/components'
import './assets/assets.css'
import './styles.css'
import './motion/motion.css'

if (desktopBridge) document.documentElement.dataset.desktop = ''
const AssetShowcase = lazy(() => import('./assets/AssetShowcase'))
const MotionLab = lazy(() => import('./motion/MotionLab'))
const StartupLab = lazy(() => import('./motion/StartupLab'))
const IntroLab = lazy(() => import('./intro/IntroLab'))
const demos = { '/dev/assets': AssetShowcase, '/dev/motion': MotionLab, '/dev/startup': StartupLab, '/dev/intro': IntroLab }
const Demo = demos[window.location.pathname as keyof typeof demos]
createRoot(document.getElementById('root')!).render(Demo
  ? <Suspense fallback={null}><Demo /></Suspense>
  : desktopBridge ? <Desktop /> : <MotionRoot><App /></MotionRoot>)
