import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect } from '@playwright/test'

const project = fileURLToPath(new URL('../', import.meta.url))
const { version } = JSON.parse(await readFile(join(project, 'desktop', 'package.json'), 'utf8'))
const parent = join(project, 'artifacts')
const images = join(project, 'docs', 'images')
await mkdir(parent, { recursive: true })
await mkdir(images, { recursive: true })
const profile = await mkdtemp(join(parent, 'guide-'))
const executablePath = process.env.AVID_INTRO_PACKAGED || join(project, 'desktop', 'dist', 'win-unpacked', 'Avid Writing Assistant.exe')
const env = { ...process.env, AVID_DESKTOP_DATA: profile }
delete env.ELECTRON_RUN_AS_NODE
delete env.AVID_DESKTOP_DEV_TOOLS

await writeFile(join(profile, 'settings.json'), JSON.stringify({ animations: 'off', introSeen: true, startupAnimation: 'off' }))
const app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--no-sandbox', '--mute-audio'], env })
try {
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1280, height: 900 })
  const guide = name => page.getByRole('complementary', { name: name + ' guide', exact: true })
  const control = name => page.getByRole('button', { name, exact: true })
  await expect(page.getByRole('heading', { name: 'Set up Avid' })).toBeVisible()
  await guide('Setup').getByRole('button', { name: 'Show me' }).click()
  await expect(page.locator('[data-guide-target="setup-device"]')).toHaveClass(/avid-guide-target/)
  await guide('Setup').getByRole('button', { name: 'Dismiss guide' }).click()
  await expect(guide('Setup')).toHaveCount(0)
} finally {
  await app.close()
}

await writeFile(join(profile, 'settings.json'), JSON.stringify({ installed: 'light', animations: 'off', introSeen: true, startupAnimation: 'off' }))
const editor = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--no-sandbox', '--mute-audio'], env })
try {
  const page = await editor.firstWindow()
  await page.setViewportSize({ width: 1280, height: 900 })
  const regions = [
    ['Editor', 'Writing desk', 'editor-import'],
    ['Dashboard', 'Dashboard', 'dashboard-metrics'],
    ['Dictionary', 'Dictionary', 'dictionary-lists'],
    ['Extensions', 'Extensions', 'extensions-browser'],
    ['Settings', 'Settings', 'settings-appearance'],
    ['About', 'About Avid', 'about-version'],
  ]
  for (const [section, heading, target] of regions) {
    await page.getByRole('button', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    const guide = page.getByRole('complementary', { name: section + ' guide', exact: true })
    await expect(guide).toHaveCount(1)
    await guide.getByRole('button', { name: 'Next' }).click()
    await guide.getByRole('button', { name: 'Previous step' }).click()
    if (section === 'About') {
      await expect(page.getByText(`Version ${version} · Light profile`)).toBeVisible()
      await expect(page.getByRole('button', { name: 'Releases and updates' })).toBeVisible()
      await page.screenshot({ path: join(images, 'about.png') })
    }
    await guide.getByRole('button', { name: 'Show me' }).click()
    await expect(page.locator(`[data-guide-target="${target}"]`)).toHaveClass(/avid-guide-target/)
    await guide.getByRole('button', { name: 'Dismiss guide' }).click()
    await expect(guide).toHaveCount(0)
    if (['Editor', 'Dashboard', 'Extensions'].includes(section)) {
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: join(images, section.toLowerCase() + '.png'),
        mask: [page.locator('.dashboard-log pre, .desktop-path, .extension-controls input')] })
    }
  }
  await page.getByRole('button', { name: 'Editor', exact: true }).click()
  const guide = page.getByRole('complementary', { name: 'Editor guide' })
  await expect(guide).toHaveCount(0)
  await page.reload()
  await expect(guide).toHaveCount(0)
  await page.getByText('Help', { exact: true }).click()
  await page.getByRole('button', { name: 'Open section guide' }).click()
  await expect(guide).toBeVisible()
  await guide.getByRole('button', { name: 'Next' }).click()
  await guide.getByRole('button', { name: 'Next' }).click()
  await guide.getByRole('button', { name: 'Done' }).click()
  await expect(guide).toHaveCount(0)
  assert.equal(await page.evaluate(() => localStorage.getItem('avid.guide.v1.Editor')), 'seen')
  console.log('Setup and every desktop section guide, target highlighting, replay, and persistence passed.')
} finally {
  await editor.close()
}
