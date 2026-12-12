import { mountStartup } from './startup'
import { startup } from './startup.config'
import type { BootUpdate, SplashBridge } from './startup.config'

const bridge = (window as Window & { avidSplash?: SplashBridge }).avidSplash
const config = await bridge?.preferences()
const reduced = config?.reduced || matchMedia('(prefers-reduced-motion: reduce)').matches
const container = document.getElementById('splash')!
const animation = mountStartup(container, reduced ? 'reduced' : config?.startup ?? 'full')
let state: BootUpdate = { stages: ['waiting', 'waiting', 'waiting'], done: false, failed: false }
const refresh = () => animation.update(state)
refresh()
const timer = window.setInterval(refresh, 250)
bridge?.onUpdate(value => { state = value; refresh() })
bridge?.onExit(async ({ x, y, duration }) => {
  window.clearInterval(timer)
  delete container.dataset.opening
  if (!reduced) await animation.exit({ x, y, duration })
  bridge.finished(animation.measurement())
})
bridge?.ready({ minimum: reduced ? startup.reduced : config?.startup === 'short' ? startup.short : startup.minimum,
  fast: reduced ? 0 : startup.exit.fast, duration: startup.exit.duration })
function skip() {
  if (!reduced) animation.seek(startup.exit.at)
  bridge?.skip()
}
window.addEventListener('click', skip)
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' || event.code === 'Space') { event.preventDefault(); skip() }
})
