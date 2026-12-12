import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect } from '@playwright/test'

const project = fileURLToPath(new URL('../', import.meta.url))
const desktop = join(project, 'desktop')
const artifacts = join(project, 'artifacts')
const screenshots = join(artifacts, 'screenshots')
const videos = join(artifacts, 'videos')
await Promise.all([screenshots, videos].map(folder => mkdir(folder, { recursive: true })))
const root = await mkdtemp(join(artifacts, 'motion-test-'))
const require = createRequire(join(desktop, 'package.json'))
const sourceExe = require('electron')
const packagedExe = join(desktop, 'dist', 'win-unpacked', 'Avid Writing Assistant.exe')
const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => key !== 'ELECTRON_RUN_AS_NODE' && typeof value === 'string'))

async function profile(name, settings) {
  const folder = join(root, name)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'settings.json'), JSON.stringify({ introSeen: true, ...settings }))
  return folder
}

async function findWindow(app, path) {
  const current = app.windows().find(page => new URL(page.url()).pathname === path)
  return current ?? app.waitForEvent('window', {
    predicate: page => new URL(page.url()).pathname === path,
    timeout: 15000,
  })
}

async function launch(data, packaged, extra = {}) {
  return electron.launch({
    executablePath: packaged ? packagedExe : sourceExe,
    args: [`--user-data-dir=${data}`, '--no-sandbox', '--enable-logging=stderr', ...packaged ? [] : [desktop]],
    env: { ...env, ...extra },
    ...(packaged && env.AVID_STARTUP_PERF_ONLY !== '1' ? { recordVideo: { dir: videos, size: { width: 780, height: 540 } } } : {}),
  })
}

if (env.AVID_TEST_PACKAGED === '1') {
  const app = await launch(await profile('packaged', { animations: 'full', startupAnimation: 'full' }), true)
  let splash
  let main
  let measurement
  const frameTimes = []
  try {
    if (env.AVID_STARTUP_PERF_ONLY !== '1') await app.context().tracing.start({ screenshots: true, snapshots: true })
    splash = await findWindow(app, '/splash.html')
    await expect(splash.locator('.startup-scene')).toBeVisible()
    const timer = performance.now()
    const exposure = (async () => {
      const window = await findWindow(app, '/')
      await window.evaluate(() => window.avidDesktop.onStartupMeasurement(report => { window.startupMetrics = report }))
      return window
    })()
    main = await exposure
    await expect(main.getByRole('heading', { name: 'Set up Avid' })).toBeVisible()
    await expect.poll(() => splash.isClosed()).toBe(true)
    measurement = await main.evaluate(() => window.startupMetrics)
    assert.ok(measurement?.frames > 0)
    if (env.AVID_STARTUP_PERF_ONLY !== '1') {
      await main.screenshot({ path: join(screenshots, 'startup-handoff.png') })
      await app.context().tracing.stop({ path: join(videos, 'startup-trace.zip') })
      await main.goto('avid://app/dev/startup')
      const scrubber = main.getByRole('slider', { name: /Timeline/ })
      for (const [index, timestamp] of [150, 440, 850, 1170, 1480, 1820, 2250, 2780].entries()) {
        await scrubber.fill(String(timestamp))
        frameTimes.push(timestamp)
        await main.locator('.startup-preview').screenshot({ path: join(screenshots, `startup-keyframe-${index + 1}.png`) })
      }
    }
    measurement.elapsedAfterAttachment = Math.round(performance.now() - timer)
  } finally { await app.close() }
  await splash?.video()?.saveAs(join(videos, 'avid-startup.webm'))
  await main?.video()?.saveAs(join(videos, 'avid-startup-handoff.webm'))
  await writeFile(join(videos, env.AVID_STARTUP_PERF_ONLY === '1' ? 'startup-performance.json' : 'startup-metrics.json'),
    JSON.stringify({ ...measurement, keyframeTimelineMs: frameTimes }, null, 2))
  console.log('Packaged splash', JSON.stringify({ ...measurement, keyframeTimelineMs: frameTimes }))
}

if (env.AVID_TEST_TOOLCHAIN) {
  const app = await launch(await profile('installed', { apiPort: 18142, animations: 'full', startupAnimation: 'full' }), false,
    { AVID_DESKTOP_DEV_TOOLS: env.AVID_TEST_TOOLCHAIN })
  try {
    const splash = await findWindow(app, '/splash.html')
    await expect(splash.locator('.startup-scene')).toBeVisible()
    await splash.keyboard.press('Escape')
    const page = await findWindow(app, '/')
    await expect(page.getByText('Local API online')).toBeVisible({ timeout: 50_000 })
    await expect.poll(() => splash.isClosed(), { timeout: 30_000 }).toBe(true)
    const mainWindow = await app.browserWindow(page)
    assert.equal(await mainWindow.evaluate(win => win.isVisible()), true)
    const nav = page.getByRole('navigation', { name: 'Avid' })
    await nav.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Animations', exact: true }).getByRole('radio', { name: 'Full' })).toBeChecked()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
    await nav.getByRole('button', { name: 'Editor' }).click()
    await expect(page.getByRole('heading', { name: 'Writing desk' })).toBeVisible()
    await expect(page.locator('.desktop-content > div')).toHaveCSS('transform', 'none')
    const draft = page.getByRole('textbox', { name: 'Draft text' })
    await draft.fill('Teh cat arrived.')
    const issue = page.locator('.issue-marker').filter({ hasText: /^Teh$/ }).first()
    await issue.click({ timeout: 30000 })
    await expect(page.getByLabel('Spelling suggestion', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close suggestion' }).click()
    await expect(page.getByLabel('Spelling suggestion', { exact: true })).toHaveCount(0)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
    await app.context().tracing.start({ screenshots: true, snapshots: true })
    const sample = page.evaluate(async () => {
      const frames = []
      const start = performance.now()
      let previous = start
      await new Promise(resolve => {
        const tick = time => {
          frames.push(time - previous)
          previous = time
          if (time - start < 1150) requestAnimationFrame(tick)
          else resolve()
        }
        requestAnimationFrame(tick)
      })
      return frames.sort((first, second) => first - second)
    })
    await draft.fill('')
    await draft.pressSequentially('Avid keeps this local sample stable while characters are entered quickly. '.repeat(2), { delay: 4 })
    const frames = await sample
    assert.equal(await page.locator('.tiptap').evaluate(el => el.getAnimations({ subtree: true }).length), 0)
    const result = { frames: frames.length, p95: frames[Math.floor((frames.length - 1) * .95)], over25ms: frames.filter(frame => frame > 25).length }
    await writeFile(join(videos, 'editor-metrics.json'), JSON.stringify(result, null, 2))
    await app.context().tracing.stop({ path: join(videos, 'editor-typing-trace.zip') })
    await page.goto('avid://app/dev/motion')
    await expect(page.getByRole('heading', { name: 'Motion system' })).toBeVisible()
    await page.screenshot({ path: join(screenshots, 'motion-showcase.png'), fullPage: true, animations: 'disabled' })
    await page.goto('avid://app/dev/startup')
    await expect(page.getByRole('heading', { name: 'Startup timeline' })).toBeVisible()
    await page.getByRole('button', { name: /Slow motion/ }).click()
    await page.getByRole('slider', { name: /Timeline/ }).fill('1750')
    await expect(page.locator('.startup-preview .startup-scene')).toBeVisible()
    console.log('Motion preferences, startup skip/readiness, popup and lab routes passed.', JSON.stringify(result))
  } finally { await app.close() }
}
