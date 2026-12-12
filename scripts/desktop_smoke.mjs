import { _electron as electron, chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const desktop = join(project, 'desktop')
const artifacts = join(project, 'artifacts', 'screenshots')
await mkdir(artifacts, { recursive: true })
const require = createRequire(join(desktop, 'package.json'))
const executablePath = require('electron')
const env = Object.fromEntries(Object.entries(process.env).filter(([, value]) => typeof value === 'string'))
const packaged = env.AVID_TEST_PACKAGED
if (packaged && (!env.AVID_TEST_RUNTIME || !env.AVID_TEST_TOOLCHAIN)) {
  throw new Error('Packaged smoke requires AVID_TEST_RUNTIME and AVID_TEST_TOOLCHAIN.')
}
const autofillOnly = process.argv.includes('--autofill')
if (autofillOnly && (!env.AVID_TEST_TOOLCHAIN || env.AVID_TEST_CHROMIUM !== '1')) {
  throw new Error('Autofill verification requires AVID_TEST_TOOLCHAIN and AVID_TEST_CHROMIUM=1.')
}
delete env.ELECTRON_RUN_AS_NODE
const root = await mkdtemp(join(project, 'artifacts', 'desktop-smoke-'))

async function launch(data, configure = {}) {
  await mkdir(data, { recursive: true })
  return electron.launch({ executablePath: packaged || executablePath,
    args: [`--user-data-dir=${data}`, '--no-sandbox', '--enable-logging=stderr', ...(packaged ? [] : ['--disable-gpu', desktop])],
    env: { ...env, AVID_DESKTOP_DATA: data, ...configure }, timeout: packaged ? 60_000 : 30_000 })
}

if (process.argv.includes('--intro')) {
  await import('./intro_smoke.mjs')
  process.exit(0)
}

async function checkTheme(page, theme) {
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await expect(page.locator('html')).toHaveCSS('color-scheme', theme)
  const paper = await page.locator('.document-card').evaluate(card => getComputedStyle(card).backgroundColor)
  await expect(page.getByRole('navigation', { name: 'Avid' }))
    .toHaveCSS('background-color', theme === 'dark' ? 'rgb(16, 24, 50)' : 'rgb(230, 233, 248)')
  for (const field of ['Draft text', 'Draft title']) {
    const input = page.getByRole('textbox', { name: field })
    const ink = await input.evaluate(element => getComputedStyle(element).color)
    await expect(input).toHaveCSS('caret-color', ink)
    const luminance = color => color.match(/\d+/g).map(value => Number(value) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
    const contrast = (luminance(ink) + 0.05) / (luminance(paper) + 0.05)
    assert.ok(theme === 'dark' ? contrast >= 4.5 : 1 / contrast >= 4.5, `${theme} ${field} contrast`)
  }
  await expect(page.getByRole('textbox', { name: 'Draft text' })).toHaveCSS('cursor', 'text')
  const primaryContrast = await page.getByRole('button', { name: 'Fix it', exact: true }).evaluate(button => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')
    const luminance = color => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
      return rgb.map(value => value / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
        .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
    }
    const style = getComputedStyle(button)
    const foreground = luminance(style.color)
    const background = luminance(style.backgroundColor)
    return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05)
  })
  assert.ok(primaryContrast >= 4.5, `${theme} primary button contrast ${primaryContrast}`)
  assert.equal(await page.locator('.theme-toggle').count(), 0)
}

function samplePdf() {
  const text = 'BT /F1 12 Tf 55 740 Td (PDF sample) Tj 0 -18 Td (Second line remains separate.) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = []
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xref = pdf.length
  pdf += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  return Buffer.from(pdf + `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
}

async function sampleWord() {
  const JSZip = createRequire(join(project, 'web', 'package.json'))('jszip')
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/><w:u w:val="single"/></w:rPr><w:t>Word sample</w:t></w:r></w:p><w:p><w:r><w:rPr><w:i/></w:rPr><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>')
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function checkDocumentImports(page) {
  const storageKey = 'avid.writing-desk.v1'
  const original = await page.evaluate(key => localStorage.getItem(key), storageKey)
  const draft = page.getByRole('textbox', { name: 'Draft text' })
  const title = page.getByRole('textbox', { name: 'Draft title' })
  const input = page.getByLabel('Upload document')
  const upload = async (name, mimeType, buffer) => {
    page.once('dialog', dialog => dialog.accept())
    await input.setInputFiles({ name, mimeType, buffer })
    await expect(title).toHaveValue(name.split('.')[0], { timeout: 30_000 })
  }
  await upload('Plain.txt', 'text/plain', Buffer.from('Plain sample\n\nNext paragraph.'))
  await expect(draft.locator('p')).toHaveText(['Plain sample', '', 'Next paragraph.'])
  await upload('Portable.pdf', 'application/pdf', samplePdf())
  await expect(draft.locator('p')).toHaveText(['PDF sample', 'Second line remains separate.'])
  await upload('Report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', await sampleWord())
  await expect(draft.locator('strong')).toHaveText('Word sample')
  await expect(draft.locator('u')).toHaveText('Word sample')
  await expect(draft.locator('em')).toHaveText('Second paragraph')
  await draft.fill('')
  await draft.evaluate(element => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', 'Project report\nStyled text\nFirst item\nSecond item\nTeh table')
    clipboard.setData('text/html', '<h2>Project report</h2><p style="text-align:center"><strong>Styled</strong> <em>text</em></p><ul><li><p>First item</p></li><li><p>Second item</p></li></ul><table><tr><th><p>Label</p></th><td><p>Teh table</p></td></tr></table><script>throw 0</script>')
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true }))
  })
  await expect(draft.locator('h2')).toHaveText('Project report')
  await expect(draft.locator('p').filter({ hasText: 'Styled text' })).toHaveCSS('text-align', 'center')
  await expect(draft.locator('ul li')).toHaveCount(2)
  await expect(draft.locator('td').locator('.issue-marker').filter({ hasText: /^Teh$/ })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Accept all', exact: true }).click()
  await expect(draft.locator('td')).toHaveText('The table')
  await page.reload()
  await expect(draft.locator('h2')).toHaveText('Project report')
  await expect(draft.locator('strong')).toHaveText('Styled')
  await expect(draft.locator('td')).toHaveText('The table')
  await page.screenshot({ path: join(artifacts, 'desktop-editor-formatted.png') })
  await page.evaluate(({ key, value }) => {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  }, { key: storageKey, value: original })
  await page.reload()
  console.log('Uploads read TXT, DOCX and PDF. Formatted paste, reload persistence and correction offsets inside tables passed.')
}

async function checkSettings(page, window, data) {
  const saved = async () => JSON.parse(await readFile(join(data, 'settings.json'), 'utf8'))
  const settings = page.locator('.settings-page')
  await expect(settings.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
  const minimize = settings.getByRole('switch', { name: 'Start minimized' })
  await expect(minimize).toHaveAttribute('aria-checked', 'false')
  await minimize.press('Space')
  await expect(minimize).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await saved()).minimized).toBe(true)
  await minimize.click()
  await expect.poll(async () => (await saved()).minimized).toBe(false)
  await expect(settings.getByRole('switch', { name: 'Allow update checks' })).toHaveAttribute('aria-checked', 'false')

  const animations = settings.getByRole('group', { name: 'Animations', exact: true })
  const root = page.locator('html')
  const thumb = minimize.locator('.settings-switch-thumb')
  await expect(root).toHaveAttribute('data-motion', 'off')
  await expect(thumb).toHaveCSS('transition-duration', '0s')
  await animations.getByText('Full', { exact: true }).click()
  await expect(root).toHaveAttribute('data-motion', 'full')
  await expect(thumb).toHaveCSS('transition-duration', '0.195s, 0.14s')
  await expect(animations.locator('.settings-segment-selected')).toHaveCSS('transition-duration', '0.195s')
  const startup = settings.getByRole('group', { name: 'Startup animation' })
  await startup.getByRole('radio', { name: 'Full' }).press('ArrowRight')
  await expect(startup.getByRole('radio', { name: 'Short' })).toBeChecked()
  await expect.poll(async () => (await saved()).startupAnimation).toBe('short')
  const idle = settings.getByLabel('Model idle time')
  await idle.selectOption('60')
  await expect.poll(async () => (await saved()).idleSeconds).toBe(60)
  await idle.selectOption('30')
  await expect(settings.getByRole('group', { name: 'Resource profile' }).getByRole('radio', { name: 'Light' })).toBeChecked()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(root).toHaveAttribute('data-motion', 'reduced')
  await expect(thumb).toHaveCSS('transition-duration', '0s')

  const colorTheme = settings.getByRole('group', { name: 'Color theme' })
  for (const theme of ['Dark', 'Light']) {
    await colorTheme.getByText(theme, { exact: true }).click()
    await expect(colorTheme.getByRole('radio', { name: theme })).toBeChecked()
    await expect(root).toHaveAttribute('data-theme', theme.toLowerCase())
    if (env.AVID_SETTINGS_SCREENSHOTS !== '0') {
      await settings.screenshot({ path: join(artifacts, `desktop-settings-${theme.toLowerCase()}.png`), animations: 'disabled' })
    }
  }
  await window.evaluate(browserWindow => browserWindow.setSize(850, 700))
  await expect.poll(() => settings.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  await expect(settings.getByRole('button', { name: 'Manage extensions' })).toBeVisible()
  await window.evaluate(browserWindow => browserWindow.setSize(1420, 920))
  await animations.getByText('Off', { exact: true }).click()
  await expect.poll(async () => (await saved()).animations).toBe('off')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  console.log('Settings switches, segmented controls, saved preferences, themes and reduced motion passed.')
}

async function checkReviewWidth(page, window) {
  const longSentence = 'A technical sentence with a long span that should never widen the review panel '.repeat(24).trim()
  const longIdentifier = 'VLSI_'.repeat(100)
  await page.addInitScript(({ longSentence, longIdentifier }) => {
    const fetchOriginal = globalThis.fetch
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href)
      if (url.pathname === '/api/health') return Promise.resolve(Response.json({ status: 'ok' }))
      if (url.pathname === '/api/check' && typeof init?.body === 'string' && JSON.parse(init.body).text === longSentence) {
        return Promise.resolve(Response.json({
          issues: [{ id: 'long-style-span', start: 0, end: longSentence.length, type: 'style',
            message: 'Consider shortening this sentence. ' + longIdentifier, suggestions: ['A shorter sentence.'],
            rule_id: 'LONG_SPAN', severity: 'info' }],
          stats: { word_count: longSentence.split(' ').length, sentence_count: 1, reading_time_minutes: 2,
            average_sentence_length: 370, flesch_reading_ease: 55.5, flesch_kincaid_grade: 9 },
        }))
      }
      return fetchOriginal(input, init)
    }
  }, { longSentence, longIdentifier })
  await page.reload()
  await page.getByRole('textbox', { name: 'Draft text' }).fill(longSentence)
  const panel = page.getByRole('complementary', { name: 'Writing review' })
  const controlsFit = async () => {
    await expect(panel.getByRole('button', { name: 'Accept all' })).toBeEnabled()
    await expect.poll(() => panel.evaluate(element => {
      const left = element.getBoundingClientRect().left + element.clientLeft
      const right = left + element.clientWidth
      return element.scrollWidth <= element.clientWidth + 1 &&
        [...element.querySelectorAll('.panel-tabs button, .metric, .deep-check, .issue-card')].every(child => {
          const bounds = child.getBoundingClientRect()
          return bounds.left >= left - 1 && bounds.right <= right + 1
        })
    })).toBe(true)
  }
  await expect(panel.getByText(/^Consider shortening this sentence\./)).toBeVisible()
  await controlsFit()
  await panel.screenshot({ path: join(artifacts, 'desktop-long-text-review.png') })
  await panel.getByRole('button', { name: 'Goals', exact: true }).click()
  await expect(panel.getByText('Writing goals')).toBeVisible()
  await panel.getByRole('button', { name: 'Review', exact: true }).click()
  await window.evaluate(browserWindow => browserWindow.setSize(850, 700))
  await controlsFit()
  await window.evaluate(browserWindow => browserWindow.setSize(1420, 920))
  console.log('Review tabs, metrics and actions fit a long suggestion at wide and narrow window sizes.')
}

const wizardData = join(root, 'wizard')
await mkdir(wizardData, { recursive: true })
await writeFile(join(wizardData, 'settings.json'), JSON.stringify({ animations: 'off', startupAnimation: 'off', introSeen: true }))
const wizard = await launch(wizardData)
try {
  const page = await wizard.firstWindow()
  await expect(page.getByRole('heading', { name: 'Set up Avid' })).toBeVisible({ timeout: 15000 })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByText(/Windows x64/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download and install' })).toBeDisabled()
  await page.getByRole('radio', { name: /^Balanced/ }).check()
  await page.getByRole('checkbox', { name: /Allow Avid to download/ }).check()
  await expect(page.getByRole('button', { name: 'Download and install' })).toBeEnabled()
  await page.screenshot({ path: join(artifacts, 'desktop-wizard-dark.png'), fullPage: true })
  await page.getByRole('button', { name: 'Light theme', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.screenshot({ path: join(artifacts, 'desktop-wizard-light.png'), fullPage: true })
  await page.goto('avid://app/dev/assets')
  await expect(page.getByRole('heading', { name: 'Avid asset showcase' })).toBeVisible()
  await expect.poll(() => page.locator('.asset-gallery img').evaluateAll(images =>
    images.length >= 25 && images.every(image => image.complete && image.naturalWidth > 0))).toBe(true)
  for (const theme of ['light', 'dark']) {
    const palette = page.locator(`.asset-palette[data-theme="${theme}"]`)
    await expect(palette.locator('.asset-gallery figure')).toHaveCount(88)
    assert.equal(await palette.locator('figure').evaluateAll(cards => cards.every(card =>
      card.scrollWidth <= card.clientWidth + 1 && card.scrollHeight <= card.clientHeight + 1)), true)
    await palette.screenshot({ path: join(artifacts, `desktop-assets-${theme}.png`), animations: 'disabled' })
  }
  console.log('Wizard renders and requires explicit download consent.')
} finally { await wizard.close() }

if (env.AVID_TEST_SETUP_DATA && env.AVID_TEST_TOOLCHAIN) {
  const data = env.AVID_TEST_SETUP_DATA
  const tools = JSON.parse(await readFile(env.AVID_TEST_TOOLCHAIN, 'utf8'))
  await writeFile(join(data, 'settings.json'), JSON.stringify({
    apiPort: 18142, installed: null, introSeen: true, modelDirectory: tools.modelDir, animations: 'full', startupAnimation: 'off',
  }))
  const repair = await launch(data, { JAVA_HOME: join(tools.java, '..', '..') })
  try {
    const page = await repair.firstWindow()
    await page.getByRole('radio', { name: /^Balanced/ }).check()
    await page.getByRole('checkbox', { name: /Allow Avid to download/ }).check()
    await page.getByRole('button', { name: 'Download and install' }).click()
    const progress = page.getByRole('progressbar', { name: 'Installation progress' })
    await expect(progress).toBeVisible()
    await expect(progress).toHaveAttribute('aria-valuenow', '100', { timeout: 90_000 })
    await expect(page.getByText(/Reused\.$/)).toHaveCount(7)
    await expect(progress).toHaveText('100%')
    await page.getByRole('region', { name: 'Installation progress' }).screenshot({
      path: join(artifacts, 'desktop-setup-progress.png'),
    })
    await page.getByRole('button', { name: 'Open editor' }).click()
    await expect(page.getByText('Local API online')).toBeVisible({ timeout: 15_000 })
    const settings = JSON.parse(await readFile(join(data, 'settings.json'), 'utf8'))
    const modelCheck = async (endpoint, payload) => {
      const response = await fetch(`http://127.0.0.1:${settings.apiPort}${endpoint}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': settings.token },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(90_000),
      })
      const result = await response.json()
      assert.ok(response.ok, `${endpoint} returned ${response.status}: ${JSON.stringify(result)}`)
      return result
    }
    assert.ok(Array.isArray((await modelCheck('/check?deep=true', { text: 'She dont like the apple.' })).issues))
    assert.ok((await modelCheck('/tone', { text: 'I am delighted to hear the news!', top_k: 1 })).tones.length)
    console.log('Balanced setup reused all seven components, displayed 100% after its self-test, and ran real deep grammar and tone checks.')
  } finally { await repair.close() }
}

async function verifyExtensions(page, installed, data) {
  await page.getByRole('button', { name: 'Extensions', exact: true }).click()
  await expect(page).toHaveURL('avid://app/extensions')
  await expect(page.getByRole('heading', { name: 'Extensions', exact: true })).toBeVisible()
  await expect(page.getByText('Partially connected')).toBeVisible()
  const manager = page.getByRole('region', { name: 'Autofill presets' })
  await manager.getByRole('button', { name: 'Manage presets' }).click()
  for (const [label, name] of [['Personal', 'Asha'], ['College', 'Priya']]) {
    await manager.getByRole('button', { name: 'New preset' }).click()
    await manager.getByLabel('Preset name').fill(label)
    await manager.getByLabel('First name').fill(name)
    await manager.getByLabel('Mobile or phone').fill('8001234567')
    await manager.getByLabel('Date of birth').fill('1999-04-26')
    await manager.getByLabel('Country code (two letters)').fill('IN')
    await manager.getByLabel('City or town').fill('Chennai')
    await manager.getByRole('button', { name: 'Save preset' }).click()
    await expect(manager.getByText('Preset saved.')).toBeVisible()
  }
  await manager.screenshot({ path: join(artifacts, 'desktop-autofill-presets.png'), animations: 'disabled' })
  await manager.getByRole('button', { name: 'Close presets' }).click()
  await page.screenshot({ path: join(artifacts, 'desktop-extensions-dark.png'), fullPage: true })
  await page.getByRole('button', { name: 'Light theme', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.screenshot({ path: join(artifacts, 'desktop-extensions-light.png'), fullPage: true })
  await page.getByRole('button', { name: 'Set up add-in', exact: true }).click()
  const word = page.getByRole('dialog', { name: 'Set up the Word add-in' })
  await expect(word.getByRole('button', { name: 'Generate and trust certificate' })).toBeVisible()
  await page.screenshot({ path: join(artifacts, 'desktop-extensions-word.png') })
  await word.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('button', { name: 'Install extension', exact: true }).click()
  const guide = page.getByRole('dialog', { name: 'Install extension' })
  await guide.getByRole('button', { name: 'Vivaldi', exact: true }).click()
  await expect(guide.getByText('vivaldi://extensions/', { exact: true })).toBeVisible()
  await guide.getByRole('button', { name: 'Edge', exact: true }).click()
  await expect(guide.getByText('edge://extensions/', { exact: true })).toBeVisible()
  await guide.getByRole('button', { name: 'Copy URL' }).click()
  await guide.getByRole('button', { name: 'Next' }).click()
  await expect(guide.getByText('Developer mode', { exact: true }).first()).toBeVisible()
  await guide.getByRole('button', { name: 'Next' }).click()
  await expect(guide.getByRole('button', { name: 'Open extension folder' })).toBeVisible()
  await guide.getByRole('button', { name: 'Next' }).click()
  await expect(guide.getByRole('button', { name: 'Generate pairing code' })).toBeVisible()
  await page.screenshot({ path: join(artifacts, 'desktop-extensions-install.png') })
  await guide.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Pair extension', exact: true }).click()
  const pairing = page.getByRole('dialog', { name: 'Pair extension' })
  const code = pairing.getByLabel('Pairing code')
  await expect(code).toHaveText(/^\d{6}$/)
  const pairingCode = await code.textContent()
  await page.screenshot({ path: join(artifacts, 'desktop-extensions-pair.png'), mask: [code] })
  await pairing.getByRole('button', { name: 'Close dialog' }).click()

  const domain = page.getByLabel('Domain', { exact: true })
  await domain.fill('127.0.0.1')
  await page.getByRole('button', { name: 'Add site', exact: true }).click()
  const rulesCheckbox = page.getByRole('checkbox', { name: 'Enable 127.0.0.1' })
  await expect(rulesCheckbox).toBeChecked()
  await rulesCheckbox.click()
  await expect(rulesCheckbox).not.toBeChecked()
  await rulesCheckbox.click()
  await expect(rulesCheckbox).toBeChecked()

  if (env.AVID_TEST_CHROMIUM === '1') {
    const fixture = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end(`<!doctype html><title>Avid local fixture</title><style>textarea{width:340px;height:90px}</style>
        <textarea aria-label="Draft"></textarea><form>
          <label>First name <input autocomplete="given-name"></label>
          <label>Mobile <input type="tel" autocomplete="tel"></label>
          <label>Age <input type="number" min="0"></label>
          <label>Date of birth <input type="date" autocomplete="bday"></label>
          <label>Country <select autocomplete="country"><option value="">Choose</option><option value="IN">India</option></select></label>
          <label>Email <input type="email" value="keep@example.test"></label>
          <label>PIN code <input name="pin-code"></label>
          <input name="given-name" type="hidden">
        </form><form><label>City <input id="other-city"></label></form>`)
    })
    await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve))
    const dist = join(data, 'extension')
    let browser
    try {
      browser = await chromium.launchPersistentContext(join(root, 'chromium'), {
        channel: 'chromium', headless: true, args: ['--disable-extensions-except=' + dist, '--load-extension=' + dist],
      })
      const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker')
      const popup = await browser.newPage()
      await popup.goto(new URL('/popup.html', worker.url()).href)
      await popup.getByText('Desktop connection', { exact: true }).click()
      await popup.getByText('Advanced connection settings', { exact: true }).click()
      await popup.getByLabel('API port').fill('18141')
      await popup.getByLabel('Pairing code').fill(pairingCode)
      await popup.getByRole('button', { name: 'Pair extension' }).click()
      await expect(popup.getByText('Paired with Avid.')).toBeVisible()
      await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 12_000 })
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: join(artifacts, 'desktop-extensions-connected.png'), fullPage: true })
      const previousTabIds = await popup.evaluate(async () => (await chrome.tabs.query({})).map(tab => tab.id))
      const sample = await browser.newPage()
      await sample.goto(`http://127.0.0.1:${fixture.address().port}`)
      // Playwright opens the action page as an extension tab. Point its active-tab lookup at the fixture.
      await popup.evaluate(async ({ url, previousTabIds }) => {
        const query = chrome.tabs.query.bind(chrome.tabs)
        const target = (await query({})).find(tab => !previousTabIds.includes(tab.id))
        if (!target) throw new Error('The fixture tab was not found.')
        chrome.tabs.query = info => info.active ? Promise.resolve([{ ...target, url }]) : query(info)
      }, { url: sample.url(), previousTabIds })
      const autofill = popup.locator('#autofill')
      await autofill.getByText('Autofill', { exact: true }).click()
      await expect(autofill.getByRole('status')).toHaveText('Choose the form you want to fill.', { timeout: 20_000 })
      await expect(autofill.getByRole('combobox', { name: 'Preset', exact: true })).toBeEnabled()
      await autofill.getByRole('combobox', { name: 'Form', exact: true }).selectOption('Form 1')
      await expect(autofill.getByText('Asha', { exact: true })).toBeVisible()
      await autofill.getByRole('combobox', { name: 'Preset', exact: true }).selectOption({ label: 'College' })
      await expect(autofill.getByText('Priya', { exact: true })).toBeVisible()
      await expect(sample.getByLabel('First name')).toBeEmpty()
      await autofill.getByRole('checkbox', { name: /Mobile/ }).uncheck()
      await autofill.screenshot({ path: join(artifacts, 'extension-autofill-preview.png'), animations: 'disabled' })
      await sample.getByLabel('Age', { exact: true }).fill('20')
      await autofill.getByRole('button', { name: 'Fill selected' }).click()
      await expect(autofill.getByRole('status')).toContainText('Filled 3 fields. Skipped 1')
      await expect(sample.getByLabel('First name')).toHaveValue('Priya')
      await expect(sample.getByLabel('Age', { exact: true })).toHaveValue('20')
      await expect(sample.getByLabel('Date of birth')).toHaveValue('1999-04-26')
      await expect(sample.locator('select[autocomplete=country]')).toHaveValue('IN')
      await expect(sample.getByLabel('Email')).toHaveValue('keep@example.test')
      await expect(sample.getByLabel('Mobile')).toBeEmpty()
      await expect(sample.getByLabel('PIN code')).toBeEmpty()
      await expect(sample.locator('input[type=hidden]')).toBeEmpty()
      await expect(sample.locator('#other-city')).toBeEmpty()
      await sample.getByLabel('First name').fill('Changed')
      await autofill.getByRole('button', { name: 'Undo fill' }).click()
      await expect(autofill.getByRole('status')).toHaveText('Undid 2 fields. Left 1 changed field alone.')
      await expect(sample.getByLabel('First name')).toHaveValue('Changed')
      await expect(sample.getByLabel('Date of birth')).toBeEmpty()
      await expect(sample.locator('select[autocomplete=country]')).toHaveValue('')
      console.log('Autofill passed desktop preset creation, paired extension switching, explicit field selection, safe fill and undo.')
      if (autofillOnly) return
      const cdp = await browser.newCDPSession(sample)
      function hasUnderline(node) {
        if (node.attributes?.some(value => value.startsWith('Spelling suggestion:'))) return true
        return [...(node.children ?? []), ...(node.shadowRoots ?? [])].some(hasUnderline)
      }
      const underline = async () => hasUnderline((await cdp.send('DOM.getDocument', { depth: -1, pierce: true })).root)
      const draft = sample.getByRole('textbox', { name: 'Draft' })
      await draft.fill('Teh dog arrived.')
      await expect.poll(underline, { timeout: 15_000 }).toBe(true)
      await rulesCheckbox.click()
      await expect(rulesCheckbox).not.toBeChecked()
      // Trigger the same authenticated refresh the minute alarm runs.
      await popup.evaluate(() => chrome.runtime.sendMessage({ kind: 'heartbeat' }))
      await expect.poll(underline).toBe(false)
      await draft.fill('Teh birds arrived.')
      await expect.poll(async () => (await worker.evaluate(() => chrome.storage.local.get('policy'))).policy.sites['127.0.0.1'].enabled).toBe(false)
      assert.equal(await underline(), false)
    } finally {
      await browser?.close()
      await new Promise(resolve => fixture.close(resolve))
    }
  }

  const previous = JSON.parse(await readFile(join(data, 'settings.json'), 'utf8')).token
  await installed.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
  })
  await page.getByText('Connection and security', { exact: true }).click()
  await page.getByRole('button', { name: 'Regenerate', exact: true }).click()
  await expect(page.getByText('Token regenerated.', { exact: false })).toBeVisible({ timeout: 75_000 })
  const updated = JSON.parse(await readFile(join(data, 'settings.json'), 'utf8')).token
  assert.notEqual(previous, updated)
  const api = 'http://127.0.0.1:18141/dictionary'
  assert.equal((await fetch(api, { headers: { 'X-API-Key': previous } })).status, 401)
  assert.equal((await fetch(api, { headers: { 'X-API-Key': updated } })).status, 200)
  await page.evaluate(() => window.avidDesktop.action('stop'))
  await expect(page.getByText('Backend offline', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: join(artifacts, 'desktop-extensions-offline.png'), fullPage: true })
  await page.getByRole('button', { name: 'Pair extension', exact: true }).click()
  const recoveredPairing = page.getByRole('dialog', { name: 'Pair extension' })
  // This action restarts the stopped stack. Time the pairing assertion after engine readiness.
  await expect.poll(() => page.evaluate(async () => (await fetch('/api/health')).json()), { timeout: 75_000 })
    .toMatchObject({ status: 'ok', languagetool: 'ready', symspell: 'ready', dictionary: 'ready' })
  await expect(recoveredPairing.getByLabel('Pairing code')).toHaveText(/^\d{6}$/, { timeout: 45_000 })
  await recoveredPairing.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByText('Partially connected', { exact: true })).toBeVisible({ timeout: 45_000 })
  console.log('Extensions route, install guide, pairing, site controls and token rotation passed.')
}

if (env.AVID_TEST_TOOLCHAIN) {
  const data = join(root, 'installed')
  await mkdir(data, { recursive: true })
  const tools = JSON.parse(await readFile(env.AVID_TEST_TOOLCHAIN, 'utf8'))
  if (packaged) await symlink(resolve(env.AVID_TEST_RUNTIME), join(data, 'runtime'), 'junction')
  await writeFile(join(data, 'settings.json'), JSON.stringify({ apiPort: 18141, animations: 'off', startupAnimation: 'off', introSeen: true,
    ...(packaged ? { installed: 'balanced', modelDirectory: tools.modelDir } : {}) }))
  const staged = join(data, 'extension')
  const bundled = packaged ? resolve(packaged, '..', 'resources', 'extension') : join(project, 'extension', 'dist')
  await mkdir(staged)
  await writeFile(join(staged, 'manifest.json'), JSON.stringify({ version: '0.6.0' }))
  await writeFile(join(staged, 'content.js'), '// old extension file')
  const launchedAt = performance.now()
  const installed = await launch(data, { AVID_DESKTOP_DEV_TOOLS: env.AVID_TEST_TOOLCHAIN, JAVA_HOME: join(tools.java, '..', '..') })
  try {
    const page = await installed.firstWindow()
    console.log('Desktop smoke profile: ' + data)
    let lastHealth = ''
    page.on('response', async response => {
      const path = new URL(response.url()).pathname
      if (!['/api/health', '/api/check'].includes(path)) return
      const data = await response.json().catch(() => null)
      if (path === '/api/health') {
        const current = data?.status ?? String(response.status())
        if (current === lastHealth) return
        lastHealth = current
      }
      console.log(JSON.stringify({ time: new Date().toISOString(), path, status: response.status(),
        health: path === '/api/health' ? data?.status : undefined, issues: data?.issues?.length,
        unavailable: response.status() === 503 && String(data?.detail).includes('LanguageTool') }))
    })
    const bundleVersion = JSON.parse(await readFile(join(bundled, 'manifest.json'), 'utf8')).version
    await expect.poll(async () => JSON.parse(await readFile(join(staged, 'manifest.json'), 'utf8')).version).toBe(bundleVersion)
    assert.equal(await readFile(join(staged, 'content.js'), 'utf8'), await readFile(join(bundled, 'content.js'), 'utf8'))
    console.log('Avid automatically refreshed the old browser extension at startup.')
    if (autofillOnly) {
      await expect(page.getByText('Local API online')).toBeVisible({ timeout: 75_000 })
      await verifyExtensions(page, installed, data)
    } else {
      await expect(page.getByText('Starting engines…', { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
      await page.evaluate(() => {
        localStorage.setItem('avid.desktop.theme', 'light')
        const key = 'avid.writing-desk.v1'
        localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), theme: 'dark' }))
      })
      await page.reload()
      await checkTheme(page, 'light')
      await expect(page.getByText('Local API online')).toBeVisible({ timeout: 75000 })
      await expect(page.locator('.issue-marker').first()).toBeVisible({ timeout: 30000 })
      const firstUnderlineMs = Math.round(performance.now() - launchedAt)
      await expect.poll(() => page.evaluate(async () => (await fetch('/api/health')).json())).toMatchObject({
        status: 'ok', languagetool: 'ready', symspell: 'ready', dictionary: 'ready',
      })
      const sentence = 'She dont likes the apple.'
      const checked = page.waitForResponse(response => new URL(response.url()).pathname === '/api/check' &&
        response.request().method() === 'POST' && response.request().postDataJSON()?.text === sentence)
      const enteredAt = performance.now()
      await page.getByRole('textbox', { name: 'Draft text' }).fill(sentence)
      const reply = await checked
      assert.equal(reply.status(), 200)
      const issues = (await reply.json()).issues
      assert(issues.some(issue => issue.rule_id === 'EN_CONTRACTION_SPELLING' && sentence.slice(issue.start, issue.end) === 'dont'))
      await expect(page.locator('.issue-marker').filter({ hasText: /^dont$/ }).first()).toBeVisible({ timeout: 30_000 })
      console.log(JSON.stringify({ firstUnderlineMs, regressionUnderlineMs: Math.round(performance.now() - enteredAt) }))
      await page.screenshot({ path: join(artifacts, 'desktop-editor-light.png') })
      await page.getByRole('button', { name: 'Dark theme', exact: true }).click()
      await checkTheme(page, 'dark')
      assert.equal(await page.evaluate(() => localStorage.getItem('avid.desktop.theme')), 'dark')
      await expect(page.getByText('Local API online')).toBeVisible({ timeout: 75000 })
      await expect(page.locator('.issue-marker').first()).toBeVisible({ timeout: 30000 })
      await checkTheme(page, 'dark')
      await page.screenshot({ path: join(artifacts, 'desktop-editor-dark.png') })
      const window = await installed.browserWindow(page)
      await window.evaluate(browserWindow => browserWindow.setSize(850, 700))
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await window.evaluate(browserWindow => browserWindow.setSize(1420, 920))
      await page.reload()
      await checkTheme(page, 'dark')
      await page.getByRole('button', { name: 'Light theme', exact: true }).click()
      await checkTheme(page, 'light')
      console.log('Desktop themes, editor contrast and caret, and theme persistence passed.')
      await checkDocumentImports(page)
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      await checkSettings(page, window, data)
      await page.getByRole('button', { name: 'Dashboard', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Avid API' }).locator('..').getByText('ready', { exact: true })).toBeVisible({ timeout: 75000 })
      await expect(page.getByRole('meter', { name: 'System memory used' })).toBeVisible()
      await page.screenshot({ path: join(artifacts, 'desktop-dashboard-light.png') })
      await page.getByRole('button', { name: 'Dark theme', exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await page.screenshot({ path: join(artifacts, 'desktop-dashboard-dark.png') })
      await page.getByRole('button', { name: 'Editor', exact: true }).click()
      await expect(page.getByText('Local API online')).toBeVisible({ timeout: 45000 })
      const draft = page.getByRole('textbox', { name: 'Draft text' })
      await draft.fill('😀 Teh dog arrived.')
      await draft.press('End')
      await draft.press('Enter')
      await page.keyboard.insertText('The memebers left.')
      await expect(page.locator('.issue-marker').filter({ hasText: /^Teh$/ }).first()).toBeVisible({ timeout: 30000 })
      await expect(page.locator('.issue-marker').filter({ hasText: /^memebers$/ }).first()).toBeVisible()
      await page.getByRole('button', { name: 'Accept all', exact: true }).click()
      await expect(draft.locator('p')).toHaveText(['😀 The dog arrived.', 'The members left.'])
      await expect(page.getByText('Accepted 2 suggestions.')).toBeVisible()
      await page.getByRole('button', { name: 'Undo', exact: true }).click()
      await expect(draft.locator('p')).toHaveText(['😀 Teh dog arrived.', 'The memebers left.'])
      console.log('Accept all applied two fixes across paragraphs and one Undo restored both.')
      assert.equal((await fetch('http://127.0.0.1:18141/health')).status, 200)
      assert.equal((await fetch('http://127.0.0.1:18141/dictionary')).status, 401)
      await verifyExtensions(page, installed, data)
      await page.getByRole('button', { name: 'Editor', exact: true }).click()
      await checkReviewWidth(page, window)
      console.log('Settings persist. Desktop supervision and token-protected proofreading work end to end.')
    }
  } finally { await installed.close() }
  await expect.poll(async () => fetch('http://127.0.0.1:18141/health').then(() => true, () => false), { timeout: 20000 }).toBe(false)
  console.log('Managed backend stops when Electron quits.')
}
