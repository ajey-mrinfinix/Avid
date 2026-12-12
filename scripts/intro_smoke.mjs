import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, expect, _electron as electron } from '@playwright/test'

const project = fileURLToPath(new URL('../', import.meta.url))
const desktop = join(project, 'desktop')
const output = join(project, 'artifacts', 'screenshots')
const root = await mkdtemp(join(project, 'artifacts', 'cinematic-intro-'))
await mkdir(output, { recursive: true })
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.AVID_DESKTOP_DEV_TOOLS
const packaged = env.AVID_INTRO_PACKAGED
const soundtrack = env.AVID_TEST_SOUNDTRACK || '/audio/avid-intro.wav'
const canonical = await readFile(join(project, 'web', 'src', 'assets', 'brand', 'favicon.svg'))

async function verifyLab() {
  const requireFromWeb = createRequire(join(project, 'web', 'package.json'))
  const { preview } = await import(pathToFileURL(requireFromWeb.resolve('vite')).href)
  const server = await preview({ root: join(project, 'web'), configFile: false,
    preview: { host: '127.0.0.1', port: 0 } })
  if (!server.httpServer.listening) await once(server.httpServer, 'listening')
  const browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--mute-audio'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/dev/intro`)
    await expect(page.getByRole('heading', { name: 'Intro timeline' })).toBeVisible()
    const stage = page.locator('.cinema-scene')
    const time = page.getByRole('slider', { name: /Timeline/ })
    const frameStats = page.locator('output')
    await expect(frameStats).toBeVisible()
    await page.getByRole('button', { name: 'Frame-time overlay' }).click()
    await expect(frameStats).toBeHidden()
    await expect(time).toHaveAttribute('max', '30000')
    for (const n of [1, 2, 3, 4, 5]) {
      await page.getByRole('button', { name: new RegExp('^Act ' + n + ' ·') }).click()
      await expect(stage).toHaveAttribute('data-act', String(n))
    }
    for (const second of [1, 7, 13, 18, 22, 27, 30]) {
      await time.fill(String(second * 1000))
      await expect(time).toHaveValue(String(second * 1000))
      await stage.screenshot({ path: join(output, `intro-${String(second).padStart(2, '0')}s.png`) })
    }
    await expect(stage.locator('.cinema-out')).toHaveCSS('opacity', '1')
    await expect(stage.locator('.cinema-out')).toHaveCSS('background-color', 'rgb(11, 16, 32)')
    await time.fill('27000')
    const logo = stage.getByRole('img', { name: 'Avid logo' })
    await expect(logo).toHaveCSS('opacity', '1')
    await expect(stage.locator('.cinema-assembly')).toHaveCSS('opacity', '0')
    const releaseBytes = await logo.evaluate(async actual => Array.from(new Uint8Array(await (await fetch(actual.src)).arrayBuffer())))
    assert.deepEqual(Buffer.from(releaseBytes), canonical, 'The completed tile must use the exact original Avid SVG.')
    await page.getByRole('button', { name: /^Act 1 ·/ }).click()
    const slow = page.getByRole('button', { name: '0.25× slow motion' })
    await slow.click()
    await expect(slow).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(25)
    assert(Number(await time.inputValue()) < 500, 'Slow motion should advance at a quarter of full speed.')
    // Reload so recording excludes screenshots, scrubbing and the slow-motion sample.
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Intro timeline' })).toBeVisible()
    const cues = []
    await page.exposeFunction('recordIntroCue', cue => cues.push(cue))
    await page.evaluate(() => document.addEventListener('avid:intro-audio', event => void window.recordIntroCue(event.detail.cue)))
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(time).toHaveValue('30000', { timeout: 40_000 })
    assert.deepEqual(cues, ['ink-drop', 'light-sweep', 'shockwave', 'logo-lock-in', 'final-glow'])
    const metrics = await frameStats.evaluate(element => ({
      frames: Number(element.dataset.frames), fps: Number(element.dataset.fps),
      frameP95: Number(element.dataset.frameP95), workP95: Number(element.dataset.workP95), quality: Number(element.dataset.quality),
    }))
    assert(metrics.frames > 0 && metrics.workP95 > 0)
    await writeFile(join(project, 'artifacts', 'intro-frame-times.json'), JSON.stringify(metrics, null, 2) + '\n')
    await page.evaluate(() => {
      window.cinemaOscillators = 0
      const createOscillator = AudioContext.prototype.createOscillator
      AudioContext.prototype.createOscillator = function () {
        window.cinemaOscillators++
        return createOscillator.call(this)
      }
    })
    await time.fill('3200')
    await page.getByRole('button', { name: 'Enable sound' }).click()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await expect.poll(() => page.evaluate(() => window.cinemaOscillators)).toBeGreaterThan(0)
    await page.getByRole('button', { name: 'Mute sound' }).click()
    await expect(page.getByRole('button', { name: 'Enable sound' })).toBeVisible()
    console.log('7 frames captured. Final artwork bytes, all five audio hooks, opt-in effects and lab controls passed.')
    console.log('Intro frame times ' + JSON.stringify(metrics))
  } finally {
    await browser.close()
    await new Promise(resolve => server.httpServer.close(resolve))
  }
}

async function profile(name, settings, verify) {
  const data = join(root, name)
  await mkdir(data)
  const saved = join(data, 'settings.json')
  await writeFile(saved, JSON.stringify({ animations: 'full', startupAnimation: 'off', introSeen: false, ...settings }))
  const requireFromDesktop = createRequire(join(desktop, 'package.json'))
  const executablePath = packaged || requireFromDesktop('electron')
  const app = await electron.launch({ executablePath,
    args: [`--user-data-dir=${data}`, '--no-sandbox', '--enable-logging=stderr', '--mute-audio', ...(packaged ? [] : [desktop])],
    env: { ...env, AVID_DESKTOP_DATA: data }, timeout: 60_000 })
  try {
    const page = await app.firstWindow()
    await verify(page, saved)
  } finally { await app.close() }
}

async function verifyDesktop() {
  const visibleIntro = page => page.getByRole('dialog', { name: 'Avid introduction' })
  const toAct = async (page, number, time) => {
    const stage = visibleIntro(page).locator('.cinema-scene')
    await expect(stage).toHaveAttribute('data-act', '1')
    await page.clock.runFor(50)
    if (time > 0) await page.clock.fastForward(time)
    await expect(stage).toHaveAttribute('data-act', String(number))
    return stage
  }
  const seen = saved => expect.poll(async () => JSON.parse(await readFile(saved, 'utf8')).introSeen).toBe(true)

  await profile('soundtrack', {}, async page => {
    const cdp = await page.context().newCDPSession(page)
    const inspectWithoutGesture = async expression => (await cdp.send('Runtime.evaluate', {
      expression, userGesture: false, returnByValue: true,
    })).result.value
    await page.addInitScript(expectedPath => {
      const oscillator = AudioContext.prototype.createOscillator
      AudioContext.prototype.createOscillator = function () {
        window.introEffectState = this.state
        return oscillator.call(this)
      }
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        if (!this.src.endsWith(expectedPath)) return play.call(this)
        window.introTrack = this
        window.introActivation = navigator.userActivation.hasBeenActive
        const started = play.call(this)
        started.catch(error => { window.introMusicError = error.message })
        return started
      }
    }, soundtrack)
    await page.reload()
    const dialog = visibleIntro(page)
    const currentTime = () => inspectWithoutGesture('window.introTrack?.currentTime ?? 0')
    const paused = () => page.evaluate(() => window.introTrack?.paused)
    try {
      await expect.poll(currentTime).toBeGreaterThan(.12)
    } catch (error) {
      const media = await page.evaluate(() => ({
        url: window.introTrack?.src, ready: window.introTrack?.readyState,
        mediaError: window.introTrack?.error?.message, playbackError: window.introMusicError,
      }))
      throw new Error(`Intro soundtrack did not autoplay. ${JSON.stringify(media)}`, { cause: error })
    }
    assert.equal(await inspectWithoutGesture('window.introActivation'), false, 'Music should start before a click or keypress.')
    assert.equal(await inspectWithoutGesture('window.introTrack?.duration'), 30)
    await expect.poll(() => inspectWithoutGesture('window.introEffectState')).toBe('running')
    await expect(dialog.getByRole('button', { name: 'Mute sound' })).toBeVisible()
    await dialog.getByRole('button', { name: 'Mute sound' }).click()
    await expect.poll(paused).toBe(true)
    await dialog.getByRole('button', { name: 'Enable sound' }).click()
    await expect.poll(paused).toBe(false)
    await dialog.focus()
    await page.keyboard.press('Space')
    await expect(dialog.locator('.cinema-scene')).toHaveAttribute('data-act', '4')
    await expect.poll(currentTime).toBeGreaterThanOrEqual(17)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect.poll(paused).toBe(true)
    console.log('Default soundtrack and cue playback, mute, resume, chapter seek and stop passed.')
  })

  await profile('first-wizard', {}, async (page, saved) => {
    await page.clock.install()
    await page.reload()
    await toAct(page, 1, 0)
    await page.keyboard.press('Space')
    await page.clock.runFor(220)
    await expect(visibleIntro(page).locator('.cinema-scene')).toHaveAttribute('data-act', '4')
    await seen(saved)
    const written = (await stat(saved)).mtimeMs
    await visibleIntro(page).click({ position: { x: 35, y: 64 } })
    await page.clock.runFor(220)
    await expect(visibleIntro(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Set up Avid' })).toBeVisible()
    assert.equal((await stat(saved)).mtimeMs, written, 'The second skip must not write introSeen again.')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Set up Avid' })).toBeVisible()
    await expect(visibleIntro(page)).toHaveCount(0)
  })

  await profile('editor', { installed: 'light', introSeen: true }, async page => {
    await page.clock.install()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Writing desk' })).toBeVisible()
    await page.getByRole('button', { name: 'About', exact: true }).click()
    await page.getByRole('button', { name: 'Watch intro again' }).click()
    await toAct(page, 2, 6900)
    await visibleIntro(page).click({ position: { x: 50, y: 50 } })
    await page.clock.runFor(220)
    await expect(visibleIntro(page).locator('.cinema-scene')).toHaveAttribute('data-act', '4')
    await page.keyboard.press('Escape')
    await page.clock.runFor(220)
    await expect(visibleIntro(page)).toHaveCount(0)

    await page.getByText('Help', { exact: true }).click()
    await page.locator('.desktop-help-menu').getByRole('button', { name: 'Watch intro again' }).click()
    await toAct(page, 3, 13500)
    await page.keyboard.press('Space')
    await page.clock.runFor(220)
    await expect(visibleIntro(page).locator('.cinema-scene')).toHaveAttribute('data-act', '4')
    await page.keyboard.press('Space')
    await page.clock.runFor(220)
    await expect(visibleIntro(page)).toHaveCount(0)

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Watch intro again' }).click()
    await toAct(page, 4, 19900)
    await page.keyboard.press('Space')
    await page.clock.runFor(220)
    await expect(visibleIntro(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Watch intro again' }).click()
    await toAct(page, 5, 26000)
    await visibleIntro(page).click({ position: { x: 35, y: 35 } })
    await page.clock.runFor(220)
    await expect(visibleIntro(page)).toHaveCount(0)
  })

  await profile('reduced', { animations: 'reduced' }, async (page, saved) => {
    await page.clock.install()
    await page.reload()
    await expect(visibleIntro(page).locator('.cinema-scene')).toHaveAttribute('data-mode', 'reduced')
    await expect(visibleIntro(page).getByRole('button', { name: 'Mute sound' })).toHaveCount(0)
    await page.clock.runFor(60)
    await page.clock.fastForward(4100)
    await expect(visibleIntro(page)).toHaveCount(0)
    await seen(saved)
  })

  await profile('off', { animations: 'off' }, async (page, saved) => {
    await expect(page.getByRole('heading', { name: 'Set up Avid' })).toBeVisible()
    await expect(visibleIntro(page)).toHaveCount(0)
    await seen(saved)
  })
  console.log('First-run and one-write persistence, skip in all five acts, Escape, About/Help/Settings replay, Reduced and Off passed.')
}

if (!process.argv.includes('--desktop-only')) await verifyLab()
if (!process.argv.includes('--lab-only')) await verifyDesktop()
